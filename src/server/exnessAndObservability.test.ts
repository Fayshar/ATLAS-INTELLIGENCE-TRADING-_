import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';
import {
  EXNESS_MT5_INSTRUMENT_SPECS,
  classifyExnessMt5Retcode,
  evaluateExnessMt5Readiness,
} from '../domain/brokerCapabilityRegistry.ts';
import { evaluateAtlasCei } from '../domain/atlasCeiIntelligence.ts';
import { DEFAULT_PAPER_RISK_LIMITS, type PortfolioRiskSnapshot } from '../domain/paperTradingEngine.ts';
import { hashPassword, signAtlasJwt } from '../lib/serverAuth.ts';

const tempDirs: string[] = [];

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-step5-'));
  tempDirs.push(dir);
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function startTestServer(app: ReturnType<typeof createAtlasApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function mintToken(
  runtime: ReturnType<typeof createAtlasApp>['runtime'],
  role: OperatorRole,
  email: string
): string {
  const uid = `usr-${role.toLowerCase()}-${Date.now()}`;
  const nowSec = Math.floor(Date.now() / 1000);
  runtime.authAccessors.setUser({
    uid,
    orgId: 'atlas-test-org',
    email,
    displayName: ROLE_DISPLAY_LABELS[role],
    role,
    passwordHash: hashPassword('Step5Verify123!@#'),
    emailVerified: true,
    mfaEnabled: false,
    mfaSecret: null,
    mfaPendingSecret: null,
    mfaBackupCodeHashes: [],
    createdAtIso: new Date().toISOString(),
    lastLoginIso: new Date().toISOString(),
  });
  return signAtlasJwt(
    {
      kind: 'session',
      sub: uid,
      orgId: 'atlas-test-org',
      email,
      displayName: ROLE_DISPLAY_LABELS[role],
      role,
      emailVerified: true,
      mfaEnabled: false,
      mfaVerified: false,
      jti: `jti-${uid}`,
      iat: nowSec,
      exp: nowSec + 3600,
    },
    runtime.authAccessors.getSigningSecret()
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup failures
    }
  }
});

describe('Step 5: Exness Readiness, Portfolio CVaR & End-to-End Observability', () => {
  it('classifies MT5 retcodes deterministically with zero blind retry on requotes', () => {
    const filled = classifyExnessMt5Retcode(10009, 'TRADE_RETCODE_DONE');
    expect(filled.accepted).toBe(true);
    expect(filled.status).toBe('FILLED');

    const partial = classifyExnessMt5Retcode(10010, 'TRADE_RETCODE_DONE_PARTIAL');
    expect(partial.accepted).toBe(true);
    expect(partial.status).toBe('PARTIALLY_FILLED');
    expect(partial.category).toBe('PARTIAL_FILL');

    const requote = classifyExnessMt5Retcode(10004, 'TRADE_RETCODE_REQUOTE');
    expect(requote.accepted).toBe(false);
    expect(requote.status).toBe('REJECTED');
    expect(requote.retryable).toBe(false);
    expect(requote.category).toBe('REQUOTE_NO_BLIND_RETRY');

    const priceChanged = classifyExnessMt5Retcode(10020);
    expect(priceChanged.accepted).toBe(false);
    expect(priceChanged.retryable).toBe(false);
    expect(priceChanged.category).toBe('REQUOTE_NO_BLIND_RETRY');

    const noMoney = classifyExnessMt5Retcode(10019, 'TRADE_RETCODE_NO_MONEY');
    expect(noMoney.accepted).toBe(false);
    expect(noMoney.category).toBe('EXCHANGE_REJECTED');
  });

  it('evaluates Exness MT5 readiness across servers, weekend/rollover windows, specs & margin stop-out', () => {
    const saturdayMs = Date.UTC(2026, 11, 12, 12, 0, 0); // Saturday
    const wedNightMs = Date.UTC(2026, 11, 9, 22, 0, 0); // Wednesday 22:00 UTC rollover

    const trialWeekend = evaluateExnessMt5Readiness({
      serverName: 'Exness-MT5Trial6',
      configured: true,
      tradeAllowed: false,
      equityUsd: 100_000,
      marginUsedUsd: 10_000,
      freeMarginUsd: 90_000,
      liveTradingEnabled: false,
      nowMs: saturdayMs,
    });
    expect(trialWeekend.liveExecutionLocked).toBe(true);
    expect(trialWeekend.readOnlyTelemetryActive).toBe(true);
    expect(trialWeekend.serverCompatibility.accountMode).toBe('DEMO_TRIAL');
    expect(trialWeekend.serverCompatibility.compatible).toBe(true);
    expect(trialWeekend.sessionWindow.statusLabel).toBe('WEEKEND_FX_CLOSED');
    expect(trialWeekend.sessionWindow.fxMetalsOpen).toBe(false);
    expect(trialWeekend.marginAndStopOut.health).toBe('HEALTHY');
    expect(trialWeekend.instrumentSpecsCount).toBe(EXNESS_MT5_INSTRUMENT_SPECS.length);

    const realBlocked = evaluateExnessMt5Readiness({
      serverName: 'Exness-MT5Real2',
      configured: true,
      tradeAllowed: true,
      equityUsd: 10_000,
      marginUsedUsd: 55_000,
      freeMarginUsd: 0,
      liveTradingEnabled: false,
      nowMs: wedNightMs,
    });
    expect(realBlocked.serverCompatibility.accountMode).toBe('LIVE_BLOCKED');
    expect(realBlocked.serverCompatibility.compatible).toBe(false);
    expect(realBlocked.sessionWindow.tripleSwapActive).toBe(true);
    expect(realBlocked.sessionWindow.statusLabel).toBe('TRIPLE_SWAP_ROLLOVER');
    expect(realBlocked.marginAndStopOut.health).toBe('STOP_OUT_CRITICAL');
  });

  it('computes portfolio CVaR 99%, liquidity reserve %, and margin utilization health in ATLAS-CEI', () => {
    const snapshot: PortfolioRiskSnapshot = {
      initialCapitalUsd: 1_000_000,
      cashBalanceUsd: 800_000,
      equityUsd: 1_000_000,
      grossNotionalUsd: 600_000,
      netNotionalUsd: 400_000,
      marginUsedUsd: 500_000,
      freeMarginUsd: 500_000,
      grossLeverage: 0.6,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 0,
      totalFeesUsd: 120,
      dailyPnlUsd: 0,
      var99Usd: 20_000,
      expectedShortfall99Usd: 28_500,
      varUtilizationPct: 26.6,
      leverageUtilizationPct: 6,
      dailyDrawdownPct: 0,
      dailyLossBreached: false,
      exposuresByClass: [],
    };
    const cei = evaluateAtlasCei({
      equityUsd: 1_000_000,
      snapshot,
      positions: [],
      limits: DEFAULT_PAPER_RISK_LIMITS,
      assetClassCapsUsd: {},
    });
    expect(cei.totalPortfolioRiskBudget.cvar99Usd).toBe(28_500);
    expect(cei.totalPortfolioRiskBudget.cvar99Pct).toBe(2.85);
    expect(cei.totalPortfolioRiskBudget.liquidityReserveUsd).toBe(500_000);
    expect(cei.totalPortfolioRiskBudget.liquidityReservePct).toBe(50);
    expect(cei.totalPortfolioRiskBudget.marginUtilizationHealth).toBe('ELEVATED');
  });

  it('exposes exnessReadiness on /api/brokers/architecture and observabilitySummary on /api/mcc/projection', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: dir, stateFilePath });
    const srv = await startTestServer(app);
    try {
      const token = mintToken(runtime, 'ADMIN', 'admin-step5@atlas.local');

      const archRes = await fetch(`${srv.baseUrl}/api/brokers/architecture`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(archRes.status).toBe(200);
      const archJson = (await archRes.json()) as {
        exnessReadiness?: {
          connectorId: string;
          liveExecutionLocked: boolean;
          retcodeHandlingReady: boolean;
        };
      };
      expect(archJson.exnessReadiness?.connectorId).toBe('EXNESS');
      expect(archJson.exnessReadiness?.liveExecutionLocked).toBe(true);
      expect(archJson.exnessReadiness?.retcodeHandlingReady).toBe(true);

      const statusRes = await fetch(`${srv.baseUrl}/api/brokers/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        exnessReadiness?: { connectorId: string };
      };
      expect(statusJson.exnessReadiness?.connectorId).toBe('EXNESS');

      const mccRes = await fetch(`${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(mccRes.status).toBe(200);
      const mccJson = (await mccRes.json()) as {
        projection?: {
          observabilitySummary?: {
            correlatedJoinPct: number;
            outboxPendingCount: number;
            maxFeatureDriftPsi: number;
            auditChainValid: boolean;
            killSwitchState: string;
          };
          riskGuardian?: {
            cvar99Usd: number;
            liquidityReservePct: number;
          };
        };
      };
      expect(mccJson.projection?.observabilitySummary).toBeDefined();
      expect(typeof mccJson.projection?.observabilitySummary?.correlatedJoinPct).toBe('number');
      expect(typeof mccJson.projection?.observabilitySummary?.maxFeatureDriftPsi).toBe('number');
      expect(mccJson.projection?.observabilitySummary?.auditChainValid).toBe(true);
      expect(typeof mccJson.projection?.riskGuardian?.cvar99Usd).toBe('number');
      expect(typeof mccJson.projection?.riskGuardian?.liquidityReservePct).toBe('number');
    } finally {
      await srv.close();
    }
  });
});
