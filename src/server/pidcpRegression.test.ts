import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasRuntime } from './state/atlasRuntime.ts';
import { buildMccProjectionSnapshot } from './services/telemetryProjectionService.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';
import { evaluateOpenPaperBrackets } from './workers/marketLoopWorker.ts';
import {
  getOrBuildCandles,
  rebaseSyntheticCandlesForSymbol,
} from './services/marketEngineService.ts';
import { readLedgerArchiveSummary, resolveLedgerArchivePath } from './services/ledgerArchiveService.ts';
import { syncExternalMarketsOnce } from './services/marketEngineService.ts';
import { evaluateAndSyncAaciState } from './services/aaciService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-pidcp-reg-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('PIDCP Phase 2 Server & Runtime Regressions', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('boots cleanly into flat $10,000,000 paper portfolio with live trading hard-locked off', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    expect(process.env.ATLAS_LIVE_TRADING_ENABLED).not.toBe('true');
    expect(runtime.paperTradingState.lots).toHaveLength(0);
    expect(runtime.paperTradingState.fills).toHaveLength(0);
    expect(runtime.systemState.ordersCount).toBe(0);
    expect(runtime.systemState.killSwitchActive).toBe(false);
    expect(runtime.marketInfraState.totalTicksNormalized).toBe(0);
    expect(runtime.marketInfraState.totalTicksQuarantined).toBe(0);

    const portfolio = runtime.getPaperPortfolioPayload();
    expect(portfolio.snapshot.equityUsd).toBe(10_000_000);
    expect(portfolio.snapshot.dailyPnlUsd).toBe(0);
  });

  it('enforces pessimistic SL-first OCO bracket exits with realizedR and archives fills', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });
    const btc = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD')!;

    runtime.recordPaperFill({
      orderId: 'ORD-OPEN-SL',
      asset: btc,
      side: 'BUY',
      type: 'MARKET',
      quantity: 1,
      executedPrice: btc.price,
      feeBps: 3.5,
      feeUsd: btc.price * 0.00035,
      slippageBps: 0.5,
      venue: 'BINANCE_INST',
      executionMode: 'AUTO',
      strategyId: 'STRAT_TEST_BRACKET',
      regime: 'TRENDING_UP',
      stopPrice: btc.price - 1000,
      takeProfitPrice: btc.price + 2000,
    });

    // Price drops past stop-loss -> must auto-close with exitReason STOP_LOSS & realizedR < 0
    btc.price = btc.price - 1200;
    const exits = evaluateOpenPaperBrackets(runtime, Date.now());
    expect(exits).toBe(1);
    expect(runtime.paperTradingState.lots.every((l) => Math.abs(l.quantity) === 0)).toBe(true);

    const exitFill = runtime.paperTradingState.fills[0];
    expect(exitFill.exitReason).toBe('STOP_LOSS');
    expect(exitFill.strategyId).toBe('STRAT_TEST_BRACKET');
    expect(exitFill.regime).toBe('TRENDING_UP');
    expect(typeof exitFill.realizedR).toBe('number');
    expect(exitFill.realizedR!).toBeLessThan(0);

    const archiveSummary = readLedgerArchiveSummary(stateFilePath);
    expect(archiveSummary.totalRecords).toBeGreaterThanOrEqual(2);
    expect(archiveSummary.countsByKind['FILL']).toBeGreaterThanOrEqual(2);
  });

  it('rebases synthetic warmup candles cleanly on first LIVE_PUBLIC_API price handoff', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    const candlesBefore = getOrBuildCandles(runtime, 'BTC/USD', '15M');
    expect(candlesBefore.length).toBeGreaterThanOrEqual(30);
    const synthLastClose = candlesBefore[candlesBefore.length - 1].close;

    const targetLivePrice = Number((synthLastClose * 1.15).toFixed(2));
    rebaseSyntheticCandlesForSymbol(runtime, 'BTC/USD', targetLivePrice, 2);

    const candlesAfter = runtime.marketInfraState.candlesCache.get('BTC/USD::15M')!;
    const rebasedClose = candlesAfter[candlesAfter.length - 1].close;
    const deltaPct = Math.abs(rebasedClose - targetLivePrice) / targetLivePrice;
    expect(deltaPct).toBeLessThan(0.005);
    expect(runtime.marketInfraState.candlesSourceByKey.get('BTC/USD::15M')).toBe('LIVE');
  });

  it('fails closed in telemetry and autopilot when calibration sample is N=0 (no fake 0.036 / 1.84 / 0.58)', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    const mcc = buildMccProjectionSnapshot(runtime, { symbol: 'BTC/USD', timeframe: '15M' });
    expect(mcc.mathematicalIntelligence.calibration.calibrationGatePassed).toBe(false);
    expect(mcc.mathematicalIntelligence.calibration.sampleSize).toBe(0);
    expect(mcc.mathematicalIntelligence.hypotheses.every((h) => h.calibratedPosterior === null)).toBe(true);
    expect(mcc.riskGuardian.kellyComparison.theoreticalFractionalKellyPct).toBe(0);
    expect(mcc.mathematicalIntelligence.quantumResearchComparison.classicalBaseline.sharpeEstimate).not.toBe(1.84);

    const cycle = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD', forceMaintenance: true });
    expect(cycle.executed).toBe(true);
    expect(cycle.orderSubmittedId).toBeNull();
    expect(cycle.pipelineRun?.transitions.find((s) => s.stage === 'VALIDATE')?.outcome).toBe('ABSTAINED');
  });

  it('archives daily equity snapshot on UTC date rollover and isolates deposits from daily P&L', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    // Deposit must adjust baseline so daily P&L stays $0
    runtime.executeCashTransaction({
      type: 'DEPOSIT',
      currency: 'USD',
      amount: 500_000,
      actorId: 'TEST',
      actorRole: 'ADMIN',
    });
    const afterDeposit = runtime.getPaperPortfolioPayload();
    expect(afterDeposit.snapshot.equityUsd).toBe(10_500_000);
    expect(afterDeposit.snapshot.dailyPnlUsd).toBe(0);

    // Simulate prior UTC date baseline to trigger rollover snapshot archival
    runtime.paperTradingState.dailyBaselineDateUtc = '2026-01-01';
    runtime.syncPaperRiskToSystemState();

    const archivePath = resolveLedgerArchivePath(stateFilePath);
    expect(fs.existsSync(archivePath)).toBe(true);
    const summary = readLedgerArchiveSummary(stateFilePath);
    expect(summary.countsByKind['DAILY_EQUITY_SNAPSHOT']).toBeGreaterThanOrEqual(1);
  });

  it('reconciles ALL_TIME consolidated netPnl and AACI dailyPnlUsd exactly without lot-vs-fill fee drift', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    // Inject disjoint lots ($449.10 fees) and fills ($732.10 fees + $129.50 slippage = $861.60)
    runtime.paperTradingState.lots.push({
      symbol: 'BTC/USD',
      category: 'Crypto',
      quantity: 1,
      avgEntryPrice: runtime.marketInfraState.assets[0].price - 500,
      realizedPnlUsd: 11_410.5,
      totalFeesUsd: 449.1,
    });
    runtime.paperTradingState.fills.push({
      fillId: 'FILL-MISMATCH-1',
      orderId: 'ORD-MISMATCH-1',
      symbol: 'BTC/USD',
      side: 'BUY',
      type: 'LIMIT',
      quantity: 10,
      executedPrice: 80_000,
      notionalUsd: 800_000,
      feeBps: 9.15,
      feeUsd: 732.1,
      slippageBps: 1.61875,
      realizedPnlDeltaUsd: 11_430.5,
      venue: 'BINANCE_INST',
      executionMode: 'MANUAL',
      timestamp: '2026-11-28T09:42:12Z',
    });

    const portfolio = runtime.getPaperPortfolioPayload();
    const mcc = buildMccProjectionSnapshot(runtime, { symbol: 'BTC/USD', timeframe: '15M', period: 'ALL_TIME' });
    evaluateAndSyncAaciState(runtime, { symbol: 'BTC/USD', timeframe: '15M' });
    const aaciDaily = runtime.aaciState.contextSnapshots[0]?.sections.FINANCIAL.metrics.dailyPnlUsd;

    expect(mcc.financialLedger.consolidated.netPnl.usd).toBeCloseTo(
      portfolio.snapshot.equityUsd - runtime.paperTradingState.initialCapitalUsd,
      2
    );
    expect(aaciDaily).toBeCloseTo(portfolio.snapshot.dailyPnlUsd, 2);
  });

  it('isolates per-symbol sequence tracking across shared venues in syncExternalMarketsOnce without false quarantines', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    // Active Thursday trading session (14:00 UTC)
    const openSessionMs = Date.UTC(2026, 10, 26, 14, 0, 0);
    const fetchedAtIso = new Date(openSessionMs).toISOString();

    await syncExternalMarketsOnce(runtime, {
      nowMs: openSessionMs,
      pollOverride: {
        attemptedAtIso: fetchedAtIso,
        liveCount: 4,
        failuresCount: 0,
        snapshots: [
          {
            symbol: 'BTC/USD',
            price: 60000,
            spreadBps: 1.0,
            sequence: 140440123058,
            latencyMs: 40,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Coinbase/Kraken',
            endpoint: 'https://test',
            fetchedAtIso,
          },
          {
            symbol: 'ETH/USD',
            price: 1700,
            spreadBps: 1.2,
            sequence: 105950777009, // Smaller sequence than BTC on same BINANCE_INST venue
            latencyMs: 40,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Coinbase/Kraken',
            endpoint: 'https://test',
            fetchedAtIso,
          },
          {
            symbol: 'EUR/USD',
            price: 1.095,
            spreadBps: 0.8,
            sequence: 1795857675889,
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Frankfurter ECB',
            endpoint: 'https://test',
            fetchedAtIso,
          },
          {
            symbol: 'USD/JPY',
            price: 159.5,
            spreadBps: 1.0,
            sequence: 1795857675889, // Identical millisecond sequence on same LMAX_DIGITAL venue
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Frankfurter ECB',
            endpoint: 'https://test',
            fetchedAtIso,
          },
        ],
      },
    });

    // Second tick advances each symbol independently
    const nextMs = openSessionMs + 5000;
    const nextIso = new Date(nextMs).toISOString();
    await syncExternalMarketsOnce(runtime, {
      nowMs: nextMs,
      pollOverride: {
        attemptedAtIso: nextIso,
        liveCount: 4,
        failuresCount: 0,
        snapshots: [
          {
            symbol: 'BTC/USD',
            price: 60010,
            spreadBps: 1.0,
            sequence: 140440123060,
            latencyMs: 40,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Coinbase/Kraken',
            endpoint: 'https://test',
            fetchedAtIso: nextIso,
          },
          {
            symbol: 'ETH/USD',
            price: 1701,
            spreadBps: 1.2,
            sequence: 105950777012,
            latencyMs: 40,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Coinbase/Kraken',
            endpoint: 'https://test',
            fetchedAtIso: nextIso,
          },
          {
            symbol: 'EUR/USD',
            price: 1.0951,
            spreadBps: 0.8,
            sequence: 1795857680889,
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Frankfurter ECB',
            endpoint: 'https://test',
            fetchedAtIso: nextIso,
          },
          {
            symbol: 'USD/JPY',
            price: 159.52,
            spreadBps: 1.0,
            sequence: 1795857680889,
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Frankfurter ECB',
            endpoint: 'https://test',
            fetchedAtIso: nextIso,
          },
        ],
      },
    });

    expect(runtime.marketInfraState.totalTicksQuarantined).toBe(0);
    expect(runtime.marketInfraState.lastSequenceBySymbol.get('BINANCE_INST:BTC/USD')).toBe(140440123060);
    expect(runtime.marketInfraState.lastSequenceBySymbol.get('BINANCE_INST:ETH/USD')).toBe(105950777012);
    expect(runtime.marketInfraState.lastSequenceBySymbol.get('LMAX_DIGITAL:EUR/USD')).toBe(1795857680889);
    expect(runtime.marketInfraState.lastSequenceBySymbol.get('LMAX_DIGITAL:USD/JPY')).toBe(1795857680889);
  });

  it('isolates Saturday closed-session quotes from persistedHistory and abstains in Autopilot', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    // Saturday 2026-11-28 11:00 UTC
    const saturdayMs = Date.UTC(2026, 10, 28, 11, 0, 0);
    const fetchedAtIso = new Date(saturdayMs).toISOString();
    const eurCountBefore = (runtime.marketInfraState.persistedHistory['EUR/USD'] ?? []).length;
    const btcCountBefore = (runtime.marketInfraState.persistedHistory['BTC/USD'] ?? []).length;

    await syncExternalMarketsOnce(runtime, {
      nowMs: saturdayMs,
      pollOverride: {
        attemptedAtIso: fetchedAtIso,
        liveCount: 2,
        failuresCount: 0,
        snapshots: [
          {
            symbol: 'BTC/USD',
            price: 59200,
            spreadBps: 1.0,
            sequence: 2001,
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Coinbase/Kraken',
            endpoint: 'https://test',
            fetchedAtIso,
          },
          {
            symbol: 'EUR/USD',
            price: 1.0957,
            spreadBps: 0.8,
            sequence: saturdayMs,
            latencyMs: 35,
            source: 'LIVE_PUBLIC_API',
            venueName: 'Frankfurter ECB',
            endpoint: 'https://test',
            fetchedAtIso,
          },
        ],
      },
    });

    const eurAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'EUR/USD')!;
    const btcAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD')!;
    expect(eurAsset.feedSource).toBe('SESSION_CLOSED');
    expect(eurAsset.sessionClosed).toBe(true);
    expect(btcAsset.feedSource).toBe('LIVE_PUBLIC_API');
    expect(btcAsset.sessionClosed).toBe(false);
    expect((runtime.marketInfraState.persistedHistory['EUR/USD'] ?? []).length).toBe(eurCountBefore);
    expect((runtime.marketInfraState.persistedHistory['BTC/USD'] ?? []).length).toBeGreaterThanOrEqual(
      Math.min(240, btcCountBefore)
    );

    const cycle = runAutopilotCycle(runtime, { targetSymbol: 'EUR/USD' });
    expect(cycle.orderSubmittedId).toBeNull();
    expect(cycle.skippedReason).toContain('Market session closed');
    expect(cycle.pipelineRun?.transitions.find((s) => s.stage === 'VALIDATE')?.outcome).toBe('ABSTAINED');
  });

  it('archives oldest eventBusLog envelopes to ledger-archive.jsonl before FIFO eviction at 400', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const runtime = createAtlasRuntime({ rootDir: dir, stateFilePath });

    for (let i = 0; i < 405; i++) {
      runtime.recordEventAndOutbox('StressScenarioCompleted', 'STRESS_DRILL', `EVT-${i}`, {
        scenarioId: 'CRYPTO_CRASH_15',
        drawdownImpactPct: -1.5,
      });
    }

    expect(runtime.eventBusLog.length).toBe(400);
    expect(runtime.outboxEvents.length).toBe(400);
    const summary = readLedgerArchiveSummary(stateFilePath);
    expect(summary.countsByKind['EVENT']).toBe(5);
  });
});
