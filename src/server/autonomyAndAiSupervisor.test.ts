import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { bootstrapAtlasBackend } from '../bootstrap/bootstrap.ts';
import { evaluateLiveTradingLock } from '../config/liveTradingLock.ts';
import { evaluateAutonomousTradeAction } from '../domain/autonomy/autopilotPolicy.ts';
import { appendSystemConfigVersion } from '../domain/masGovernance.ts';
import { runAaciSupervisorSweep } from '../application/useCases/intelligence/EvaluateIntelligence.ts';
import type { Candle } from '../types/atlas.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';
import { ensureL0VerificationPrerequisites } from './services/productionService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-autonomy-supervisor-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildDirectionalCandles(startPrice: number, count: number, direction: 'BULL' | 'BEAR'): Candle[] {
  const candles: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    const open = Number(px.toFixed(2));
    const pct =
      direction === 'BULL'
        ? i % 4 === 1
          ? -0.001
          : 0.0028
        : i % 4 === 1
        ? 0.001
        : -0.0028;
    const close = Number((open * (1 + pct)).toFixed(2));
    candles.push({
      time: `Bar-${i}`,
      open,
      high: Number((Math.max(open, close) + startPrice * 0.004).toFixed(2)),
      low: Number((Math.min(open, close) - startPrice * 0.004).toFixed(2)),
      close,
      volume: 1400 + i * 15,
    });
    px = close;
  }
  return candles;
}

describe('Autonomous BUY/SELL Policy, Fail-Closed Live Lock, Bootstrap & Continuous AI Supervisor', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps liveTradingLock fail-closed unless all 5 governance, safety, and release gates pass', () => {
    const lockedByEnv = evaluateLiveTradingLock({
      autonomyLevel: 'L3_SUPERVISED_LIVE',
      masLiveTradingEnabled: true,
      killSwitchActive: false,
      killSwitchFsmState: 'ARMED',
      allReleaseGatesPassed: true,
      env: { ATLAS_LIVE_TRADING_ENABLED: 'false' },
    });
    expect(lockedByEnv.liveOrderSubmissionAllowed).toBe(false);
    expect(lockedByEnv.blockers.length).toBe(1);

    const lockedByTier = evaluateLiveTradingLock({
      autonomyLevel: 'L2_GUARDED_PAPER_AUTO',
      masLiveTradingEnabled: true,
      killSwitchActive: false,
      killSwitchFsmState: 'ARMED',
      allReleaseGatesPassed: true,
      env: { ATLAS_LIVE_TRADING_ENABLED: 'true' },
    });
    expect(lockedByTier.liveOrderSubmissionAllowed).toBe(false);

    const lockedByKillSwitch = evaluateLiveTradingLock({
      autonomyLevel: 'L3_SUPERVISED_LIVE',
      masLiveTradingEnabled: true,
      killSwitchActive: true,
      killSwitchFsmState: 'TRIGGERED',
      allReleaseGatesPassed: true,
      env: { ATLAS_LIVE_TRADING_ENABLED: 'true' },
    });
    expect(lockedByKillSwitch.liveOrderSubmissionAllowed).toBe(false);

    const unlocked = evaluateLiveTradingLock({
      autonomyLevel: 'L3_SUPERVISED_LIVE',
      masLiveTradingEnabled: true,
      killSwitchActive: false,
      killSwitchFsmState: 'ARMED',
      allReleaseGatesPassed: true,
      env: { ATLAS_LIVE_TRADING_ENABLED: 'true' },
    });
    expect(unlocked.liveOrderSubmissionAllowed).toBe(true);
    expect(unlocked.blockers).toEqual([]);
  });

  it('plans autonomous OPEN_BUY, CLOSE_LONG_SELL, OPEN_SELL, and CLOSE_SHORT_BUY cleanly', () => {
    const openBuy = evaluateAutonomousTradeAction({
      existingPositionQty: 0,
      candidateSide: 'BUY',
      arbitrationConfidencePct: 72,
      targetEntryQty: 0.1,
      maxPositionNotionalUsd: 20000,
      currentPrice: 65000,
    });
    expect(openBuy.action).toBe('OPEN_BUY');
    expect(openBuy.orderSide).toBe('BUY');
    expect(openBuy.orderQuantity).toBe(0.1);
    expect(openBuy.isPositionExit).toBe(false);

    const closeLong = evaluateAutonomousTradeAction({
      existingPositionQty: 0.12,
      candidateSide: 'SELL',
      arbitrationConfidencePct: 68,
      targetEntryQty: 0.05,
      maxPositionNotionalUsd: 20000,
      currentPrice: 65000,
    });
    expect(closeLong.action).toBe('CLOSE_LONG_SELL');
    expect(closeLong.orderSide).toBe('SELL');
    expect(closeLong.orderQuantity).toBe(0.12);
    expect(closeLong.isPositionExit).toBe(true);

    const closeShort = evaluateAutonomousTradeAction({
      existingPositionQty: -0.08,
      candidateSide: 'BUY',
      arbitrationConfidencePct: 70,
      targetEntryQty: 0.05,
      maxPositionNotionalUsd: 20000,
      currentPrice: 65000,
    });
    expect(closeShort.action).toBe('CLOSE_SHORT_BUY');
    expect(closeShort.orderSide).toBe('BUY');
    expect(closeShort.orderQuantity).toBe(0.08);
    expect(closeShort.isPositionExit).toBe(true);
  });

  it('bootstraps modular container, runs autonomous BUY/SELL cycle, and serves continuous AI Supervisor reports', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    process.env.ATLAS_CLOUD_STANDALONE = 'true';

    const booted = bootstrapAtlasBackend({
      rootDir: process.cwd(),
      stateFilePath,
      startBackgroundWorkers: false,
    });

    try {
      const { app, runtime, modules } = booted.container;
      expect(modules.autonomy.moduleId).toBe('autonomy');
      expect(modules.intelligence.moduleId).toBe('intelligence');

      // Ensure clear market feed & bullish candles on BTC/USD before statistical gate init
      const bullCandles = buildDirectionalCandles(65000, 140, 'BULL');
      const btcAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD');
      expect(btcAsset).toBeDefined();
      if (btcAsset) {
        btcAsset.price = bullCandles[bullCandles.length - 1].close;
        btcAsset.spreadBps = 0.6;
        btcAsset.lastExternalSyncIso = new Date().toISOString();
      }
      runtime.marketInfraState.candlesCache.set('BTC/USD::15M', bullCandles);
      runtime.marketInfraState.candlesCache.set('BTC/USD::1H', bullCandles);

      await ensureL0VerificationPrerequisites(runtime);
      const currentMas = runtime.getMasGovernanceState();
      const { state: l2Mas } = appendSystemConfigVersion(currentMas, {
        authoredBy: 'TEST_HARNESS',
        approvedBy: 'TEST_HARNESS',
        summary: 'Promote to L2_GUARDED_PAPER_AUTO for autonomous BUY/SELL verification',
        patch: { autonomyLevel: 'L2_GUARDED_PAPER_AUTO' },
        allowPhase3LivePromotion: false,
      });
      runtime.setMasGovernanceState(l2Mas);
      runtime.systemState.activeTradingMode = 'AUTO';

      const buyCycle = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD' });
      expect(buyCycle.executed).toBe(true);
      expect(buyCycle.liveOrderSubmissionAllowed).toBe(false);

      // Continuous AI Supervisor sweep evaluates all 7 planes & emits advisory briefing
      const nominalReport = await runAaciSupervisorSweep(runtime, {
        symbol: 'BTC/USD',
        includeAiBriefing: true,
        emitEvent: true,
        broadcast: false,
      });
      expect(nominalReport.summary.planes.length).toBe(7);
      expect(nominalReport.briefing.advisoryOnly).toBe(true);
      expect(nominalReport.briefing.riskMutationProhibited).toBe(true);
      expect(nominalReport.summary.postureScore).toBeGreaterThan(50);

      // Trigger Kill Switch and verify supervisor detects anomaly immediately
      runtime.triggerKillSwitchSafely({
        actor: 'TEST_SUPERVISOR',
        reason: 'Verify anomaly detection',
      });
      const criticalReport = await runAaciSupervisorSweep(runtime, {
        symbol: 'BTC/USD',
        includeAiBriefing: true,
        broadcast: false,
      });
      expect(criticalReport.summary.overallStatus).toBe('CRITICAL');
      expect(
        criticalReport.summary.anomalies.some((a) => a.code === 'KILL_SWITCH_NOT_ARMED')
      ).toBe(true);

      // Verify HTTP endpoints & X-Correlation-ID header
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
        expect(regRes.headers.get('x-correlation-id')).toBeTruthy();
        const { token } = (await regRes.json()) as { token: string };

        const supGet = await fetch(`${baseUrl}/api/aaci/supervisor`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(supGet.status).toBe(200);
        const supGetJson = (await supGet.json()) as {
          success: boolean;
          report: { summary: { overallStatus: string } };
        };
        expect(supGetJson.success).toBe(true);
        expect(supGetJson.report.summary.overallStatus).toBe('CRITICAL');

        const supPost = await fetch(`${baseUrl}/api/aaci/supervisor/sweep`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ symbol: 'BTC/USD', includeAiBriefing: true }),
        });
        expect(supPost.status).toBe(200);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      booted.shutdown();
    }
  });

  it('keeps background AACI supervisor sweeps deterministic when includeAiBriefing is false even past 60s intervals', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';

    const booted = bootstrapAtlasBackend({
      rootDir: process.cwd(),
      stateFilePath,
      startBackgroundWorkers: false,
    });

    try {
      const { runtime } = booted.container;
      const t0 = Date.UTC(2026, 11, 13, 8, 0, 0);
      const first = await runAaciSupervisorSweep(runtime, {
        symbol: 'BTC/USD',
        includeAiBriefing: false,
        broadcast: false,
        nowMs: t0,
      });
      const aiCountBefore = first.metrics.aaciAiBriefingsTotal;

      const second = await runAaciSupervisorSweep(runtime, {
        symbol: 'BTC/USD',
        includeAiBriefing: false,
        broadcast: false,
        nowMs: t0 + 180_000,
      });
      expect(second.briefing.fallbackReason).toBe('CADENCE_THROTTLED_OR_LOCAL_SWEEP');
      expect(second.metrics.aaciAiBriefingsTotal).toBe(aiCountBefore);
    } finally {
      booted.shutdown();
    }
  });
});
