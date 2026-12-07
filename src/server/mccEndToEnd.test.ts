import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { signAtlasJwt, hashPassword } from '../lib/serverAuth.ts';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';
import { flushOutboxPending } from './workers/outboxRelayWorker.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-mcc-e2e-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function startTestServer(app: ReturnType<typeof createAtlasApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function mintTestSessionToken(
  runtime: ReturnType<typeof createAtlasApp>['runtime'],
  role: OperatorRole,
  email: string
): string {
  const uid = `usr-${role.toLowerCase()}`;
  const nowSec = Math.floor(Date.now() / 1000);
  runtime.authAccessors.setUser({
    uid,
    orgId: 'atlas-test-org',
    email,
    displayName: ROLE_DISPLAY_LABELS[role],
    role,
    passwordHash: hashPassword('TestPass123!@#'),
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
      jti: `jti-${role}-${Date.now()}`,
      iat: nowSec,
      exp: nowSec + 3600,
    },
    runtime.authAccessors.getSigningSecret()
  );
}

describe('ATLAS-MCC-EDT-001 End-to-End Integration & Benchmark Suite', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0)) {
      await fn();
    }
  });

  it('retains DEAD_LETTERED outcomes and honestly surfaces elevated errorRatePct when outbox transport fails', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanups.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const traderToken = mintTestSessionToken(runtime, 'TRADER', 'trader@atlas.local');

    runtime.recordEventAndOutbox('OrderSubmitted', 'ORDER', 'ORD-DLQ-1', {
      orderId: 'ORD-DLQ-1',
      venue: 'BINANCE_INST',
    });
    for (let i = 0; i < 3; i++) {
      await flushOutboxPending(
        runtime,
        () => {
          throw new Error('Simulated relay failure');
        },
        { respectBackoff: false }
      );
    }
    const dlqEnvelope = runtime.eventBusLog.find((e) => e.aggregateId === 'ORD-DLQ-1');
    expect(dlqEnvelope?.outcome).toBe('DEAD_LETTERED');

    const projRes = await fetch(`${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M`, {
      headers: { Authorization: `Bearer ${traderToken}` },
    });
    expect(projRes.status).toBe(200);
    const projJson = (await projRes.json()) as { projection: any };
    expect(projJson.projection.benchmarks.errorRatePct).toBeGreaterThan(0);
    const g14 = projJson.projection.readinessGates.find((g: { gateId: string }) => g.gateId === 'MCC-G14');
    expect(g14?.status).toBe('UNVERIFIED');
  });

  it('enforces live-trading lock, auth gates, SoD RBAC, idempotency, unknown outcomes, replay isolation, and meets MCC-G1..MCC-G15 latency SLAs', async () => {
    const prevLive = process.env.ATLAS_LIVE_TRADING_ENABLED;
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';

    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanups.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
      if (prevLive === undefined) delete process.env.ATLAS_LIVE_TRADING_ENABLED;
      else process.env.ATLAS_LIVE_TRADING_ENABLED = prevLive;
    });

    const traderToken = mintTestSessionToken(runtime, 'TRADER', 'trader@atlas.local');
    const riskOfficerToken = mintTestSessionToken(runtime, 'RISK_OFFICER', 'risk@atlas.local');

    // 1. Public telemetry leaks zero private balances / audit and preserves liveTradingEnabled = false
    const pubRes = await fetch(`${srv.baseUrl}/api/mcc/public-telemetry?symbol=BTC/USD&timeframe=15M`);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as Record<string, any>;
    expect(pubJson.systemStrip.liveTradingEnabled).toBe(false);
    expect(pubJson.financialLedger).toBeUndefined();

    // 2. Private endpoints require authentication
    const unauthProj = await fetch(`${srv.baseUrl}/api/mcc/projection`);
    expect(unauthProj.status).toBe(401);

    // 3. Idempotent event suppression & negative outcome retention (duplicate suppressed & RBAC rejection)
    const firstEv = runtime.recordEventAndOutbox(
      'TickNormalized',
      'MARKET',
      'BTC/USD',
      { symbol: 'BTC/USD', priceUsd: 88500 },
      { explicitEventId: 'EXT-DEDUP-1001', sourceModule: 'MARKET_DATA_PIPELINE' }
    );
    expect(firstEv.duplicateSuppressed).toBe(false);
    const dupEv = runtime.recordEventAndOutbox(
      'TickNormalized',
      'MARKET',
      'BTC/USD',
      { symbol: 'BTC/USD', priceUsd: 88500 },
      { explicitEventId: 'EXT-DEDUP-1001', sourceModule: 'MARKET_DATA_PIPELINE' }
    );
    expect(dupEv.duplicateSuppressed).toBe(true);
    expect(dupEv.envelope.outcome).toBe('DUPLICATE_SUPPRESSED');
    await flushOutboxPending(runtime);

    // 4. Outbound Command Bus: RBAC/SoD, Idempotency, Rejected & Unknown Outcome
    const deniedPolicyRes = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'ProposeRiskPolicyUpdate',
        idempotencyKey: 'cmd-sod-deny-1',
        payload: { dailyLossLimitUsd: 900000 },
      }),
    });
    expect(deniedPolicyRes.status).toBe(403);
    const deniedJson = (await deniedPolicyRes.json()) as { command: { state: string } };
    expect(deniedJson.command.state).toBe('COMMAND_REJECTED');

    // Risk Officer allowed to update policy & idempotency prevents double execution
    const okPolicyRes = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${riskOfficerToken}`,
      },
      body: JSON.stringify({
        commandType: 'ProposeRiskPolicyUpdate',
        idempotencyKey: 'cmd-policy-allow-1',
        payload: { dailyLossLimitUsd: 175000 },
      }),
    });
    expect(okPolicyRes.status).toBe(200);
    const okPolicyJson = (await okPolicyRes.json()) as { command: { state: string } };
    expect(okPolicyJson.command.state).toBe('COMMAND_COMPLETED');

    const dedupPolicyRes = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${riskOfficerToken}`,
      },
      body: JSON.stringify({
        commandType: 'ProposeRiskPolicyUpdate',
        idempotencyKey: 'cmd-policy-allow-1',
        payload: { dailyLossLimitUsd: 999999 },
      }),
    });
    const dedupJson = (await dedupPolicyRes.json()) as { deduplicated?: boolean };
    expect(dedupJson.deduplicated).toBe(true);
    expect(runtime.paperTradingState.limits.dailyLossLimitUsd).toBe(175000);

    // Explicit COMMAND_OUTCOME_UNKNOWN when venue reconciliation times out
    const unknownRes = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'RequestOrderReconciliation',
        idempotencyKey: 'cmd-recon-unknown-1',
        payload: { simulateUnknownOutcome: true },
      }),
    });
    expect(unknownRes.status).toBe(202);
    const unknownJson = (await unknownRes.json()) as { command: { state: string } };
    expect(unknownJson.command.state).toBe('COMMAND_OUTCOME_UNKNOWN');

    // 5. Isolated Replay (100x) leaves live/paper operational balances completely untouched
    const baselineEquityBeforeReplay = runtime.getPaperPortfolioPayload().snapshot.equityUsd;
    const baselineAssetPriceBeforeReplay = runtime.marketInfraState.assets[0].price;

    await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'StartReplay',
        idempotencyKey: 'cmd-replay-start-1',
        payload: { symbol: 'BTC/USD', timeframe: '15M', speedMultiplier: 100 },
      }),
    });

    await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'StepReplay',
        idempotencyKey: 'cmd-replay-step-1',
        payload: { steps: 15 },
      }),
    });

    expect(runtime.getPaperPortfolioPayload().snapshot.equityUsd).toBe(baselineEquityBeforeReplay);
    expect(runtime.marketInfraState.assets[0].price).toBe(baselineAssetPriceBeforeReplay);

    // 6. Measure real projection latency (30 sequential projection requests) & 250-event replay throughput
    for (let i = 0; i < 30; i++) {
      const pRes = await fetch(
        `${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M&period=DAY&accountScope=ALL_ACCOUNTS`,
        { headers: { Authorization: `Bearer ${traderToken}` } }
      );
      expect(pRes.status).toBe(200);
    }

    const benchRes = await fetch(`${srv.baseUrl}/api/mcc/benchmarks?measureReplay=1`, {
      headers: { Authorization: `Bearer ${traderToken}` },
    });
    expect(benchRes.status).toBe(200);
    const benchJson = (await benchRes.json()) as {
      benchmarks: {
        sampleCount: number;
        eventToProjectionLatencyMs: { p50: number; p95: number; p99: number; max: number };
        errorRatePct: number;
        droppedEventsCount: number;
      };
      replayBenchmark: { eventsPerSec: number; durationMs: number; eventsProcessed: number };
    };

    expect(benchJson.benchmarks.sampleCount).toBeGreaterThanOrEqual(30);
    expect(benchJson.benchmarks.eventToProjectionLatencyMs.p95).toBeLessThanOrEqual(50);
    expect(benchJson.benchmarks.droppedEventsCount).toBe(0);
    expect(benchJson.replayBenchmark.eventsPerSec).toBeGreaterThanOrEqual(500);

    // 7. Verify final projection structure, candidate/order separation, event integrity, and all MCC-G1..G15 gates
    const finalRes = await fetch(`${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M`, {
      headers: { Authorization: `Bearer ${traderToken}` },
    });
    const finalJson = (await finalRes.json()) as { projection: any };
    const p = finalJson.projection;

    expect(p.financialLedger.consolidated.equity.usd).toBeGreaterThan(0);
    expect(p.financialLedger.consolidated.equity.ugx).toBeGreaterThan(0);
    expect(p.mathematicalIntelligence.quantumResearchComparison.researchOnly).toBe(true);
    expect(p.mathematicalIntelligence.quantumResearchComparison.liveExecutionAllowed).toBe(false);
    expect(p.eventIntelligence.integrity.chainValid).toBe(true);
    expect(p.eventIntelligence.integrity.verifiedCheckpointsCount).toBeGreaterThanOrEqual(1);
    for (const c of p.strategyIntelligence.candidates) {
      expect(c.isApprovedOrder).toBe(false);
    }

    // Verify all MCC-G1..MCC-G15 gates cleanly
    const failedGates = (p.readinessGates as Array<{ gateId: string; status: string }>).filter(
      (g) => g.status !== 'VERIFIED'
    );
    expect(failedGates).toEqual([]);

    // Log observed metrics cleanly for audit trace
    console.info(
      '[MCC BENCHMARK OBSERVED]',
      JSON.stringify({
        projectionLatencyMs: benchJson.benchmarks.eventToProjectionLatencyMs,
        replayThroughput: benchJson.replayBenchmark,
        gatesVerified: p.readinessGates.length - failedGates.length,
        totalGates: p.readinessGates.length,
      })
    );
  });

  it('runs autonomous autopilot loop automatically and restricts human actions to authenticated cash deposits and withdrawals', async () => {
    const prevLive = process.env.ATLAS_LIVE_TRADING_ENABLED;
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';

    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanups.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
      if (prevLive === undefined) delete process.env.ATLAS_LIVE_TRADING_ENABLED;
      else process.env.ATLAS_LIVE_TRADING_ENABLED = prevLive;
    });

    const ownerToken = mintTestSessionToken(runtime, 'OWNER', 'owner@atlas.local');
    const viewerToken = mintTestSessionToken(runtime, 'VIEWER', 'viewer@atlas.local');

    // 1. Default runtime posture is FULL AUTO with CASH_TRANSACTIONS_ONLY human intervention policy
    expect(runtime.systemState.activeTradingMode).toBe('AUTO');
    expect(runtime.autopilotState.enabled).toBe(true);
    expect(runtime.autopilotState.interventionPolicy).toBe('CASH_TRANSACTIONS_ONLY');

    // 2. Unauthenticated & read-only VIEWER cash transactions are rejected
    const unauthCash = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'DEPOSIT', currency: 'USD', amount: 1000 }),
    });
    expect(unauthCash.status).toBe(401);

    const viewerCash = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${viewerToken}`,
      },
      body: JSON.stringify({ type: 'DEPOSIT', currency: 'USD', amount: 1000 }),
    });
    expect(viewerCash.status).toBe(403);

    // 3. Idempotent Cash Deposit (USD) updates balance cleanly without distorting trading Realized P&L
    const beforeProjRes = await fetch(`${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const beforeProj = ((await beforeProjRes.json()) as { projection: any }).projection;
    const initialBalanceUsd = beforeProj.financialLedger.consolidated.balance.usd;
    const initialRealizedPnlUsd = beforeProj.financialLedger.consolidated.realizedPnl.usd;

    const depRes1 = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        type: 'DEPOSIT',
        currency: 'USD',
        amount: 50000,
        channel: 'BANK_WIRE',
        referenceNote: 'Owner top-up',
        idempotencyKey: 'cash-dep-idem-1',
      }),
    });
    expect(depRes1.status).toBe(200);
    const depJson1 = (await depRes1.json()) as {
      transaction: { amountUsd: number; balanceAfterUsd: number };
      cashLedger: { totalDeposited: { usd: number }; transactionsCount: number };
      financialLedger: { consolidated: { balance: { usd: number }; realizedPnl: { usd: number } } };
    };
    expect(depJson1.transaction.amountUsd).toBe(50000);
    expect(depJson1.financialLedger.consolidated.balance.usd).toBeCloseTo(initialBalanceUsd + 50000, 2);
    expect(depJson1.financialLedger.consolidated.realizedPnl.usd).toBe(initialRealizedPnlUsd);

    // Replay same idempotencyKey -> deduplicated cleanly
    const depResDup = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        type: 'DEPOSIT',
        currency: 'USD',
        amount: 50000,
        idempotencyKey: 'cash-dep-idem-1',
      }),
    });
    const depDupJson = (await depResDup.json()) as { deduplicated?: boolean; cashLedger: { transactionsCount: number } };
    expect(depDupJson.deduplicated).toBe(true);
    expect(depDupJson.cashLedger.transactionsCount).toBe(1);

    // 4. Withdrawal exceeding withdrawable cash is rejected cleanly; valid withdrawal succeeds
    const overWithdrawRes = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        type: 'WITHDRAWAL',
        currency: 'USD',
        amount: 99_000_000,
        idempotencyKey: 'cash-wdr-over-1',
      }),
    });
    expect(overWithdrawRes.status).toBe(400);

    const wdrRes = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        type: 'WITHDRAWAL',
        currency: 'USD',
        amount: 20000,
        channel: 'INSTANT_SETTLEMENT',
        referenceNote: 'Owner cash out',
        idempotencyKey: 'cash-wdr-ok-1',
      }),
    });
    expect(wdrRes.status).toBe(200);
    const wdrJson = (await wdrRes.json()) as {
      cashLedger: { totalDeposited: { usd: number }; totalWithdrawn: { usd: number }; netCashFlow: { usd: number } };
      financialLedger: { consolidated: { balance: { usd: number } } };
    };
    expect(wdrJson.cashLedger.totalDeposited.usd).toBe(50000);
    expect(wdrJson.cashLedger.totalWithdrawn.usd).toBe(20000);
    expect(wdrJson.cashLedger.netCashFlow.usd).toBe(30000);
    expect(wdrJson.financialLedger.consolidated.balance.usd).toBeCloseTo(initialBalanceUsd + 30000, 2);

    // 5. Autopilot cycle runs automatically (reconciliation, maintenance, risk/strategy evaluation) with live lock preserved
    const auto1 = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD', forceMaintenance: true });
    expect(auto1.executed).toBe(true);
    expect(runtime.autopilotState.cycleCount).toBe(1);
    expect(runtime.autopilotState.autoMaintenanceRuns).toBeGreaterThanOrEqual(1);
    expect(process.env.ATLAS_LIVE_TRADING_ENABLED).toBe('false');

    // 6. Restart recovery preserves settled cash transactions and autopilot counters
    const { runtime: restarted } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    expect(restarted.cashTransactions.length).toBe(2);
    expect(restarted.autopilotState.cycleCount).toBe(1);
    expect(restarted.paperTradingState.initialCapitalUsd).toBe(runtime.paperTradingState.initialCapitalUsd);
  });

  it('governs UpdateAnnualProfitTarget ($0.01/min default), UpdateTrailLockMode, SetActiveResearchExperiment, and 7D PnL Forensics API', async () => {
    const prevLive = process.env.ATLAS_LIVE_TRADING_ENABLED;
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';

    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanups.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
      if (prevLive === undefined) delete process.env.ATLAS_LIVE_TRADING_ENABLED;
      else process.env.ATLAS_LIVE_TRADING_ENABLED = prevLive;
    });

    const traderToken = mintTestSessionToken(runtime, 'TRADER', 'trader@atlas.local');
    const ownerToken = mintTestSessionToken(runtime, 'OWNER', 'owner@atlas.local');

    // Public telemetry exposes default $0.01/min ($5,256/yr) objective & ATR_RATCHET mode
    const pubRes = await fetch(`${srv.baseUrl}/api/mcc/public-telemetry?symbol=BTC/USD&timeframe=15M`);
    const pubJson = (await pubRes.json()) as {
      masterScreenConfig: {
        minTargetUsdPerMinute: number;
        stretchTargetUsdPerMinute: number;
        minAnnualTargetUsd: number;
        stretchAnnualTargetUsd: number;
        trailMode: string;
      };
      annualProfitObjectiveMeta: {
        minTargetUsdPerMinute: number;
        minDailyTargetUsd: number;
        minAnnualTargetUsd: number;
        stretchAnnualTargetUsd: number;
        martingaleBlocked: boolean;
      };
      atrRatchetLock: { mode: string };
    };
    expect(pubJson.masterScreenConfig.minTargetUsdPerMinute).toBe(0.01);
    expect(pubJson.masterScreenConfig.stretchTargetUsdPerMinute).toBe(0.02);
    expect(pubJson.masterScreenConfig.minAnnualTargetUsd).toBe(5256);
    expect(pubJson.masterScreenConfig.stretchAnnualTargetUsd).toBe(10512);
    expect(pubJson.masterScreenConfig.trailMode).toBe('ATR_RATCHET');
    expect(pubJson.annualProfitObjectiveMeta.minDailyTargetUsd).toBe(14.4);
    expect(pubJson.annualProfitObjectiveMeta.martingaleBlocked).toBe(true);
    expect(pubJson.atrRatchetLock.mode).toBe('ATR_RATCHET');

    // SoD: TRADER cannot update annual target or trail mode; OWNER can
    const traderDenyTarget = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'UpdateAnnualProfitTarget',
        idempotencyKey: 'cmd-target-deny-1',
        payload: { minTargetUsdPerMinute: 0.02, stretchTargetUsdPerMinute: 0.03 },
      }),
    });
    expect(traderDenyTarget.status).toBe(403);

    // Out-of-bounds target rejected cleanly with 400
    const badTarget = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        commandType: 'UpdateAnnualProfitTarget',
        idempotencyKey: 'cmd-target-bad-1',
        payload: { minAnnualTargetUsd: 0.25, stretchAnnualTargetUsd: 10 },
      }),
    });
    expect(badTarget.status).toBe(400);

    // Valid per-minute target update, trail mode switch, and research experiment selection succeed
    const okTarget = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        commandType: 'UpdateAnnualProfitTarget',
        idempotencyKey: 'cmd-target-ok-1',
        payload: { minTargetUsdPerMinute: 0.02, stretchTargetUsdPerMinute: 0.04 },
      }),
    });
    expect(okTarget.status).toBe(200);

    const okTrail = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        commandType: 'UpdateTrailLockMode',
        idempotencyKey: 'cmd-trail-ok-1',
        payload: { trailMode: 'FIXED_STOP', confirmationBufferSeconds: 2.5 },
      }),
    });
    expect(okTrail.status).toBe(200);

    const okResearch = await fetch(`${srv.baseUrl}/api/mcc/commands`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({
        commandType: 'SetActiveResearchExperiment',
        idempotencyKey: 'cmd-research-ok-1',
        payload: { researchComparisonMode: 'CLASSICAL_ONLY' },
      }),
    });
    expect(okResearch.status).toBe(200);

    const projRes = await fetch(`${srv.baseUrl}/api/mcc/projection?symbol=BTC/USD&timeframe=15M`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const projJson = (await projRes.json()) as {
      projection: {
        annualProfitObjective: {
          minTargetUsdPerMinute: number;
          minAnnualTargetUsd: number;
          stretchAnnualTargetUsd: number;
          liveTradingEnabled: boolean;
        };
        atrRatchetLock: { mode: string; confirmationBufferSeconds: number };
        masterScreenConfig: { researchComparisonMode: string };
      };
    };
    expect(projJson.projection.annualProfitObjective.minTargetUsdPerMinute).toBe(0.02);
    expect(projJson.projection.annualProfitObjective.minAnnualTargetUsd).toBe(10512);
    expect(projJson.projection.annualProfitObjective.stretchAnnualTargetUsd).toBe(21024);
    expect(projJson.projection.annualProfitObjective.liveTradingEnabled).toBe(false);
    expect(projJson.projection.atrRatchetLock.mode).toBe('FIXED_STOP');
    expect(projJson.projection.atrRatchetLock.confirmationBufferSeconds).toBe(2.5);
    expect(projJson.projection.masterScreenConfig.researchComparisonMode).toBe('CLASSICAL_ONLY');

    // Analytical Intelligence 7-Day PnL Forensics endpoint returns PF01-PF16 matrix
    const forensicsRes = await fetch(`${srv.baseUrl}/api/analytical/pnl-forensics`, {
      headers: { Authorization: `Bearer ${traderToken}` },
    });
    expect(forensicsRes.status).toBe(200);
    const forensicsJson = (await forensicsRes.json()) as {
      success: boolean;
      report: {
        failureFrequencyTable: Array<{ code: string }>;
        reconciliation: { targetUsdPerMinuteBenchmark: number };
      };
    };
    expect(forensicsJson.success).toBe(true);
    expect(forensicsJson.report.failureFrequencyTable).toHaveLength(16);
    expect(forensicsJson.report.reconciliation.targetUsdPerMinuteBenchmark).toBe(0.02);

    // Persists across restart (commands automatically invoke persistServerState via appendServerAudit)
    const { runtime: restarted } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    expect(restarted.masterScreenConfig.minTargetUsdPerMinute).toBe(0.02);
    expect(restarted.masterScreenConfig.minAnnualTargetUsd).toBe(10512);
    expect(restarted.masterScreenConfig.stretchAnnualTargetUsd).toBe(21024);
    expect(restarted.masterScreenConfig.trailMode).toBe('FIXED_STOP');
    expect(restarted.masterScreenConfig.researchComparisonMode).toBe('CLASSICAL_ONLY');
  });
});
