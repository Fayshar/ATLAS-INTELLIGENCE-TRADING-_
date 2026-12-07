import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { PERMISSION_MATRIX } from '../domain/authSecurity.ts';
import type { Candle } from '../types/atlas.ts';
import { createAtlasApp } from './app.ts';
import { autoApproveNonCashAaciQueue, buildCommandProposal } from './services/aaciService.ts';
import { stepAutonomousProgression } from './services/autonomousProgressionService.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';
import { applyAtrRatchetTrailingStops } from './workers/marketLoopWorker.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-247-cash-firewall-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildBullTrendCandles(startPrice: number, count: number): Candle[] {
  const candles: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    const open = Number(px.toFixed(2));
    const pct = i % 3 === 1 ? -0.0012 : 0.0026;
    const close = Number((open * (1 + pct)).toFixed(2));
    candles.push({
      time: `Bar-${i}`,
      open,
      high: Number((Math.max(open, close) + startPrice * 0.005).toFixed(2)),
      low: Number((Math.min(open, close) - startPrice * 0.004).toFixed(2)),
      close,
      volume: 1500 + i * 20,
    });
    px = close;
  }
  return candles;
}

describe('ATLAS 24/7 Logged-Out Autonomy, ATR Ratchet & CASH_TRANSACTIONS_ONLY Firewall', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('operates continuously while wsClients.size === 0, ratchets trailing stops, auto-approves non-cash AACI queue, and persists across restart', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const { runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    expect(runtime.wsClients.size).toBe(0);

    // Seed bullish trend on BTC/USD so L1 Co-Pilot finds a valid candidate automatically
    const candles = buildBullTrendCandles(65000, 140);
    const lastClose = candles[candles.length - 1].close;
    const btcAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD');
    expect(btcAsset).toBeDefined();
    if (btcAsset) {
      btcAsset.price = lastClose;
      btcAsset.spreadBps = 0.6;
      btcAsset.lastExternalSyncIso = new Date().toISOString();
    }
    runtime.marketInfraState.candlesCache.set('BTC/USD::15M', candles);
    runtime.marketInfraState.candlesCache.set('BTC/USD::1H', candles);

    // 1. Offline stepAutonomousProgression verifies 7 runbooks, promotes L0->L1, auto-approves L1 Copilot & promotes L1->L2
    const stepRes = await stepAutonomousProgression(runtime, { runAllAvailableSteps: true });
    expect(stepRes.haltedBySafety).toBe(false);
    expect(stepRes.actionsTaken.some((a) => a.includes('Verified runbook RB-01'))).toBe(true);
    expect(runtime.getMasGovernanceState().autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
    expect(runtime.getMasGovernanceState().liveTradingEnabled).toBe(false);
    expect(runtime.paperTradingState.fills.length).toBeGreaterThanOrEqual(1);

    // 2. At L2_GUARDED_PAPER_AUTO, closed-loop autopilot executes trades automatically when clients are offline
    runtime.autopilotState.lastActionSummary = 'Offline loop';
    const l2Cycle = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD' });
    expect(l2Cycle.executed).toBe(true);

    // 3. Non-cash AACI command proposal is auto-approved cleanly offline
    const humanPrincipal = {
      uid: 'usr-owner-1',
      orgId: 'ORG-ATLAS-DEFAULT',
      email: 'owner@atlas.local',
      displayName: 'Owner',
      role: 'OWNER' as const,
      roleLabel: 'Owner',
      emailVerified: true,
      mfaEnabled: true,
      mfaVerified: true,
      authProvider: 'atlas_local' as const,
      jti: 'jti-1',
      exp: Math.floor(Date.now() / 1000) + 600,
      permissions: PERMISSION_MATRIX.OWNER,
    };
    const stagedCmd = buildCommandProposal(runtime, humanPrincipal, {
      commandType: 'RunDiagnostic',
      parameters: { symbol: 'BTC/USD' },
    });
    expect(stagedCmd.ok).toBe(true);
    const aaciResult = autoApproveNonCashAaciQueue(runtime, Date.now());
    expect(aaciResult.approvedCommands).toBeGreaterThanOrEqual(1);

    // 4. ATR Ratchet tightens stopPrice when favorable move >= 0.75 * ATR14
    runtime.masterScreenConfig.trailMode = 'ATR_RATCHET';
    const openLot = runtime.paperTradingState.lots.find((l) => l.symbol === 'BTC/USD' && l.quantity > 0);
    expect(openLot).toBeDefined();
    if (openLot && btcAsset) {
      const initialStop = Number((openLot.avgEntryPrice - 1200).toFixed(btcAsset.decimals));
      openLot.stopPrice = initialStop;
      btcAsset.price = Number((openLot.avgEntryPrice + 1800).toFixed(btcAsset.decimals));
      const ratcheted = applyAtrRatchetTrailingStops(runtime, Date.now());
      expect(ratcheted).toBeGreaterThanOrEqual(1);
      expect(openLot.stopPrice).toBeGreaterThan(initialStop);
      expect(openLot.stopPrice).toBeGreaterThan(openLot.avgEntryPrice);
    }

    // 5. Persistence preserves L2_GUARDED_PAPER_AUTO and autonomy flags on reboot (no reset to L0)
    runtime.persistServerState();
    const restarted = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    expect(restarted.runtime.getMasGovernanceState().autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
    expect(restarted.runtime.cloudAutonomyState.autoProgressLevelsAndPhases).toBe(true);
    expect(restarted.runtime.cloudAutonomyState.autoExecuteL1Copilot).toBe(true);
  });

  it('strictly blocks autonomous or synthetic deposits and withdrawals while allowing authenticated human cash settlements', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };

      // 1. Direct runtime invocation by synthetic actor fails closed with 403
      const synthDep = runtime.executeCashTransaction({
        type: 'DEPOSIT',
        currency: 'USD',
        amount: 5000,
        actorId: 'sys:atlas.autonomous',
        actorRole: 'OWNER',
      });
      expect(synthDep.ok).toBe(false);
      if (!synthDep.ok) {
        expect(synthDep.errorCode).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');
      }

      // 2. HTTP deposit marked with requestOrigin=AUTONOMOUS_AGENT is rejected with 403
      const autoOriginDep = await fetch(`${baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          type: 'DEPOSIT',
          currency: 'USD',
          amount: 1000,
          requestOrigin: 'AUTONOMOUS_AGENT',
        }),
      });
      expect(autoOriginDep.status).toBe(403);
      const autoOriginJson = (await autoOriginDep.json()) as { error: string };
      expect(autoOriginJson.error).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');

      // 3. HTTP withdrawal with autonomousApproval=true or autonomous header is rejected with 403
      const autoWdr = await fetch(`${baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-atlas-autonomous-actor': 'true',
        },
        body: JSON.stringify({
          type: 'WITHDRAWAL',
          currency: 'USD',
          amount: 500,
          autonomousApproval: true,
        }),
      });
      expect(autoWdr.status).toBe(403);
      const autoWdrJson = (await autoWdr.json()) as { error: string };
      expect(autoWdrJson.error).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');

      // 4. Genuine human deposit & withdrawal succeed cleanly
      const humanDep = await fetch(`${baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          type: 'DEPOSIT',
          currency: 'USD',
          amount: 2500,
          referenceNote: 'Verified human deposit',
        }),
      });
      expect(humanDep.status).toBe(200);

      const humanWdr = await fetch(`${baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          type: 'WITHDRAWAL',
          currency: 'USD',
          amount: 500,
          referenceNote: 'Verified human withdrawal',
        }),
      });
      expect(humanWdr.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
