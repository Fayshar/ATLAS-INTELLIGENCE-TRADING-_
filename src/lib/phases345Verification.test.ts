import fs from 'fs';
import os from 'os';
import path from 'path';
import type express from 'express';
import { describe, it, expect } from 'vitest';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import type { Order, OrderBookEntry } from '../types/atlas';
import {
  activateGeminiQuotaCooldown,
  getAiVerificationTelemetry,
  parseQuotaRetryDelayMs,
  probeGeminiProvider,
  resetGeminiQuotaCooldownForTest,
  runGeminiCopilotAnalysis,
  runVerifiedGeminiSynthesis,
} from './aiProviderService';
import { checkIpAuthRateLimit } from './serverAuth';
import { evaluateProductionReadiness } from '../domain/productionValidation';
import {
  loadPersistedMarketHistory,
  savePersistedMarketHistory,
  type PersistedMarketBar,
} from './marketDataConnectors';
import {
  advanceWorkingOrderSlice,
  executeAgainstOrderBook,
  matchPaperOrder,
} from '../domain/paperTradingEngine';
import {
  computeBarsChecksum,
  loadHistoricalDatasets,
  saveHistoricalDatasets,
  type PersistedHistoricalDataset,
} from './historicalDataStore';
import {
  runHistoricalCausalBacktest,
  runStrategyResearchExperiment,
  type HistoricalOhlcvBar,
} from '../domain/strategyBacktester';

function makeMockRequest(ip: string): express.Request {
  return {
    ip,
    headers: { 'x-forwarded-for': ip },
  } as unknown as express.Request;
}

function makeOrderBook(mid: number): { bids: OrderBookEntry[]; asks: OrderBookEntry[] } {
  const bids: OrderBookEntry[] = [
    { price: Number((mid - 5).toFixed(2)), size: 1.5, total: 1.5 },
    { price: Number((mid - 15).toFixed(2)), size: 2.0, total: 3.5 },
    { price: Number((mid - 30).toFixed(2)), size: 3.0, total: 6.5 },
  ];
  const asks: OrderBookEntry[] = [
    { price: Number((mid + 5).toFixed(2)), size: 1.5, total: 1.5 },
    { price: Number((mid + 15).toFixed(2)), size: 2.0, total: 3.5 },
    { price: Number((mid + 30).toFixed(2)), size: 3.0, total: 6.5 },
  ];
  return { bids, asks };
}

function makeSyntheticChronologicalBars(count: number, basePrice = 85000): HistoricalOhlcvBar[] {
  const startMs = Date.UTC(2026, 0, 1);
  const bars: HistoricalOhlcvBar[] = [];
  let px = basePrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.35) * 0.012 + (i % 5 === 0 ? 0.008 : -0.003);
    const open = Number(px.toFixed(2));
    const close = Number((open * (1 + wave)).toFixed(2));
    const high = Number((Math.max(open, close) * 1.006).toFixed(2));
    const low = Number((Math.min(open, close) * 0.994).toFixed(2));
    const tsMs = startMs + i * 86_400_000;
    bars.push({
      timestampMs: tsMs,
      date: new Date(tsMs).toISOString().slice(0, 10),
      open,
      high,
      low,
      close,
      volume: 1200 + i * 25,
    });
    px = close;
  }
  return bars;
}

describe('Phase 5: AI Provider Provenance, Auth Rate Limit & Readiness Gates', () => {
  it('exposes explicit executionStatus, fallback provenance, and telemetry updates', async () => {
    const before = getAiVerificationTelemetry();
    const res = await runVerifiedGeminiSynthesis({
      systemInstruction: 'Provide concise quantitative output.',
      userPrompt: 'Summarize BTC/USD risk.',
      sourceSnapshotId: 'snap-phase5-test-1',
      fallbackText: 'Deterministic test synthesis fallback.',
      fallbackModelName: 'quant-deterministic-test',
    });

    expect(res.sourceSnapshotId).toBe('snap-phase5-test-1');
    expect(typeof res.latencyMs).toBe('number');
    expect(['LIVE_GEMINI_VERIFIED', 'DETERMINISTIC_FALLBACK']).toContain(res.executionStatus);
    if (res.executionStatus === 'DETERMINISTIC_FALLBACK') {
      expect(res.isFallback).toBe(true);
      expect(res.provider).toBe('atlas-deterministic-fallback');
      expect(res.modelUsed).toBe('quant-deterministic-test');
      expect(res.fallbackReason).toBeTruthy();
    } else {
      expect(res.isFallback).toBe(false);
      expect(res.provider).toBe('google-genai');
    }

    const probe = await probeGeminiProvider('snap-phase5-probe');
    expect(probe.sourceSnapshotId).toBe('snap-phase5-probe');

    const after = getAiVerificationTelemetry();
    expect(after.liveCallCount + after.fallbackCallCount).toBe(
      before.liveCallCount + before.fallbackCallCount + 2
    );
    expect(after.lastSourceSnapshotId).toBe('snap-phase5-probe');
  });

  it('parses RetryInfo delay on 429 RESOURCE_EXHAUSTED and enforces cooldown fallback telemetry', async () => {
    resetGeminiQuotaCooldownForTest();
    try {
      expect(
        parseQuotaRetryDelayMs('{"error":{"code":429,"details":[{"retryDelay":"84103s"}]}}')
      ).toBe(84_103_000);
      expect(
        parseQuotaRetryDelayMs('Please retry in 23h21m43.323s.')
      ).toBe(Math.ceil((23 * 3600 + 21 * 60 + 43.323) * 1000));

      const nowMs = Date.now();
      const cooldown = activateGeminiQuotaCooldown(
        new Error('429 RESOURCE_EXHAUSTED retryDelay: "120s"'),
        nowMs
      );
      expect(cooldown.reason).toBe('GEMINI_QUOTA_EXHAUSTED');
      expect(cooldown.retryAfterSec).toBe(120);

      const telemetry = getAiVerificationTelemetry();
      expect(telemetry.quotaCooldownActive).toBe(true);
      expect(telemetry.quotaCooldownUntilIso).toBe(cooldown.cooldownUntilIso);

      const synth = await runVerifiedGeminiSynthesis({
        systemInstruction: 'Test',
        userPrompt: 'Test',
        sourceSnapshotId: 'snap-quota-1',
        fallbackText: 'Deterministic fallback active',
      });
      expect(synth.isFallback).toBe(true);
      expect(synth.fallbackReason).toBe('GEMINI_QUOTA_EXHAUSTED');
      expect(synth.quotaCooldownUntilIso).toBe(cooldown.cooldownUntilIso);

      const copilot = await runGeminiCopilotAnalysis({
        mode: 'SYSTEM_BRIEF',
        symbol: 'BTC/USD',
        sourceSnapshotId: 'snap-quota-2',
        contextDigest: 'BTC/USD nominal',
        telemetryFacts: ['Nominal'],
        telemetryHeadline: 'Nominal',
      });
      expect(copilot.aiAvailable).toBe(false);
      expect(copilot.unavailableReason).toBe('GEMINI_QUOTA_EXHAUSTED');
      expect(copilot.quotaCooldownUntilIso).toBe(cooldown.cooldownUntilIso);
    } finally {
      resetGeminiQuotaCooldownForTest();
    }
  });

  it('enforces per-IP sliding-window rate limits with retryAfterSec', () => {
    const req = makeMockRequest('198.51.100.77');
    const bucket = `test-auth-bucket-${Date.now()}`;
    expect(checkIpAuthRateLimit(req, bucket, 3, 60_000).allowed).toBe(true);
    expect(checkIpAuthRateLimit(req, bucket, 3, 60_000).allowed).toBe(true);
    expect(checkIpAuthRateLimit(req, bucket, 3, 60_000).allowed).toBe(true);

    const blocked = checkIpAuthRateLimit(req, bucket, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it('drops production readiness gates to FAIL when persistence, audit chain, or auth are disabled', () => {
    const report = evaluateProductionReadiness({
      firebaseConfigured: true,
      geminiConfigured: false,
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 25000,
      var99LimitUsd: 75000,
      grossLeverage: 0.4,
      maxGrossLeverage: 4.0,
      connectedFeedsCount: 6,
      totalFeedsCount: 6,
      dataQualityScore: 99.9,
      maxFeaturePsiDrift: 0.1,
      weightsSum: 100,
      connectedBrokersCount: 6,
      totalBrokersCount: 6,
      uncertainSymbolsCount: 0,
      openDriftCount: 0,
      unlockedLiveAdaptersCount: 0,
      slo: {
        uptimeSec: 120,
        gatewayP99Ms: 1.5,
        kafkaLagMs: 1.1,
        riskGateMs: 0.25,
        orderFillRatePct: 100,
        wsClientsCount: 1,
        http5xxCount: 0,
        rateLimitTokens: 1000,
        rateLimitCapacity: 1000,
        throttledRequests: 0,
      },
      chaosDrills: [],
      durablePersistenceActive: false,
      auditChainValid: false,
      authEnforced: false,
      liveExternalFeedsCount: 3,
      historicalDatasetsCount: 2,
    });

    expect(report.overallStatus).toBe('BLOCKED');
    expect(report.checks.find((c) => c.id === 'RUNTIME_HEALTH')?.status).toBe('FAIL');
    expect(report.checks.find((c) => c.id === 'SECURITY_HEADERS_AND_RULES')?.status).toBe('FAIL');
  });
});

describe('Phase 3: L2 Book Depth Execution, Algo Slicing & Market History Disk Store', () => {
  it('walks multi-level L2 depth for VWAP and caps oversized MARKET orders when liquidity limit enabled', () => {
    const book = makeOrderBook(88000);
    // Total ask depth = 1.5 + 2.0 + 3.0 = 6.5 units
    const vwapExec = executeAgainstOrderBook({
      side: 'BUY',
      desiredQuantity: 4.5,
      orderBook: book,
      enforceLiquidityLimit: true,
      decimals: 2,
    });
    expect(vwapExec.filledQty).toBe(4.5);
    expect(vwapExec.remainingQty).toBe(0);
    expect(vwapExec.levelsConsumed).toBe(3);
    const expectedVwap = Number(((1.5 * 88005 + 2.0 * 88015 + 1.0 * 88030) / 4.5).toFixed(2));
    expect(vwapExec.vwapPrice).toBe(expectedVwap);

    const btc = INITIAL_ASSETS.find((a) => a.symbol === 'BTC/USD')!;
    const cappedMatch = matchPaperOrder(
      {
        symbol: btc.symbol,
        side: 'BUY',
        type: 'MARKET',
        quantity: 10,
        price: 88000,
      },
      { ...btc, price: 88000 },
      { orderBook: book, enforceLiquidityLimit: true }
    );
    expect(cappedMatch.status).toBe('PARTIALLY_FILLED');
    expect(cappedMatch.filledQuantity).toBe(6.5);
    expect(cappedMatch.remainingQuantity).toBe(3.5);
    expect(cappedMatch.l2LevelsConsumed).toBe(3);
  });

  it('slices TWAP and ICEBERG orders progressively and advances to completion', () => {
    const btc = INITIAL_ASSETS.find((a) => a.symbol === 'BTC/USD')!;
    const asset = { ...btc, price: 88000 };
    const book = makeOrderBook(88000);
    const t0 = 1_700_000_000_000;

    const twapInitial = matchPaperOrder(
      { symbol: asset.symbol, side: 'BUY', type: 'TWAP', quantity: 4.0, price: 88000 },
      asset,
      { orderBook: book, enableAlgoSlicing: true, enforceLiquidityLimit: true, nowMs: t0 }
    );
    expect(twapInitial.status).toBe('PARTIALLY_FILLED');
    expect(twapInitial.filledQuantity).toBe(1.0);
    expect(twapInitial.remainingQuantity).toBe(3.0);
    expect(twapInitial.slicesTotal).toBe(4);
    expect(twapInitial.slicesCompleted).toBe(1);
    expect(twapInitial.nextSliceAtMs).toBeGreaterThan(t0);

    const initialWorking: Order = {
      id: 'ord-twap-1',
      symbol: asset.symbol,
      side: 'BUY',
      type: 'TWAP',
      quantity: 4.0,
      filledQuantity: twapInitial.filledQuantity,
      remainingQuantity: twapInitial.remainingQuantity,
      slicesTotal: twapInitial.slicesTotal,
      slicesCompleted: twapInitial.slicesCompleted,
      nextSliceAtMs: twapInitial.nextSliceAtMs,
      price: 88000,
      executedPrice: twapInitial.executedPrice,
      status: 'PARTIALLY_FILLED',
      venue: twapInitial.venue,
      timestamp: new Date(t0).toISOString(),
      executionMode: 'AUTO',
      notional: 4.0 * 88000,
      feeBps: twapInitial.feeBps,
    };

    // Before nextSliceAtMs, slice does not advance
    expect(
      advanceWorkingOrderSlice({ workingOrder: initialWorking, asset, orderBook: book, nowMs: t0 + 100 })
    ).toBeNull();

    let working: Order | null = initialWorking;
    let tickCount = 0;
    let cursorMs = (initialWorking.nextSliceAtMs ?? t0) + 1;
    while (working !== null && tickCount < 10) {
      const adv = advanceWorkingOrderSlice({
        workingOrder: working,
        asset,
        orderBook: book,
        nowMs: cursorMs,
      });
      expect(adv).not.toBeNull();
      expect(adv!.filledThisTickQty).toBeGreaterThan(0);
      working = adv!.updatedOrder;
      cursorMs += 4000;
      tickCount += 1;
    }
    expect(working).toBeNull();
    expect(tickCount).toBeGreaterThanOrEqual(2);

    const icebergInitial = matchPaperOrder(
      { symbol: asset.symbol, side: 'SELL', type: 'ICEBERG', quantity: 4.0, price: 88000 },
      asset,
      { orderBook: book, enableAlgoSlicing: true, enforceLiquidityLimit: true, nowMs: t0 }
    );
    expect(icebergInitial.status).toBe('PARTIALLY_FILLED');
    expect(icebergInitial.displayQuantity).toBe(1.0);
    expect(icebergInitial.remainingQuantity).toBe(3.0);
  });

  it('persists and reloads market-history.json cleanly using ATLAS_STATE_PATH', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-mkt-hist-'));
    const prevEnv = process.env.ATLAS_STATE_PATH;
    process.env.ATLAS_STATE_PATH = path.join(tmpDir, 'atlas-state.json');
    try {
      const sample: Record<string, PersistedMarketBar[]> = {
        'BTC/USD': [
          {
            tsIso: '2026-11-15T00:00:00.000Z',
            open: 88000,
            high: 88200,
            low: 87900,
            close: 88120,
            volume: 42.5,
            source: 'LIVE_PUBLIC_API',
          },
        ],
      };
      savePersistedMarketHistory(sample);
      const reloaded = loadPersistedMarketHistory();
      expect(reloaded['BTC/USD']).toHaveLength(1);
      expect(reloaded['BTC/USD'][0].close).toBe(88120);
      expect(reloaded['BTC/USD'][0].source).toBe('LIVE_PUBLIC_API');
    } finally {
      if (prevEnv === undefined) {
        delete process.env.ATLAS_STATE_PATH;
      } else {
        process.env.ATLAS_STATE_PATH = prevEnv;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Phase 4: Historical Dataset Store & Look-Ahead-Free Causal Backtester', () => {
  it('enforces strict causal look-ahead invariance when future bars are mutated', () => {
    const barsOriginal = makeSyntheticChronologicalBars(60, 82000);
    const barsMutatedFuture = barsOriginal.map((bar, idx) =>
      idx >= 45
        ? {
            ...bar,
            open: Number((bar.open * 1.45).toFixed(2)),
            high: Number((bar.high * 1.65).toFixed(2)),
            low: Number((bar.low * 0.72).toFixed(2)),
            close: Number((bar.close * 0.68).toFixed(2)),
          }
        : { ...bar }
    );

    const commonParams = {
      strategyName: 'Causal Check Momentum',
      strategyType: 'MOMENTUM' as const,
      asset: 'BTC/USD',
      lookbackDays: 60,
      stopLossBps: 45,
      takeProfitBps: 90,
      maxLeverage: 2.0,
      kellyMultiplier: 0.35,
      feeBps: 3.5,
      slippageBps: 2.0,
      initialCapital: 1_000_000,
      datasetId: 'test-ds-btc',
      datasetSource: 'COINBASE_PUBLIC_CANDLES',
      datasetChecksum: computeBarsChecksum(barsOriginal),
    };

    const resA = runHistoricalCausalBacktest(commonParams, barsOriginal);
    const resB = runHistoricalCausalBacktest(commonParams, barsMutatedFuture);

    expect(resA.provenance.dataSource).toBe('PERSISTED_HISTORICAL_OHLCV');
    expect(resA.provenance.lookAheadGuardVerified).toBe(true);
    expect(resA.equityCurve.slice(0, 45)).toEqual(resB.equityCurve.slice(0, 45));
    expect(resA.equityCurve[45]).not.toEqual(resB.equityCurve[45]);
  });

  it('clearly distinguishes PERSISTED_HISTORICAL_OHLCV from SYNTHETIC_RANDOM_SERIES provenance', () => {
    const bars = makeSyntheticChronologicalBars(50, 3200);
    const checksum = computeBarsChecksum(bars);

    const historicalExp = runStrategyResearchExperiment({
      strategyName: 'ETH Real Candle Test',
      strategyType: 'STAT_ARB',
      asset: 'ETH/USD',
      lookbackDays: 50,
      stopLossBps: 40,
      takeProfitBps: 85,
      maxLeverage: 2.0,
      kellyMultiplier: 0.35,
      feeBps: 3.5,
      slippageBps: 2.0,
      historicalBars: bars,
      datasetId: 'ETH-COINBASE-1D',
      datasetSource: 'COINBASE_PUBLIC_CANDLES',
      datasetChecksum: checksum,
    });
    expect(historicalExp.provenance.dataSource).toBe('PERSISTED_HISTORICAL_OHLCV');
    expect(historicalExp.provenance.datasetChecksum).toBe(checksum);
    expect(historicalExp.provenance.lookAheadGuardVerified).toBe(true);

    const forcedSyntheticExp = runStrategyResearchExperiment({
      strategyName: 'ETH Forced Synthetic Test',
      strategyType: 'STAT_ARB',
      asset: 'ETH/USD',
      lookbackDays: 50,
      stopLossBps: 40,
      takeProfitBps: 85,
      maxLeverage: 2.0,
      kellyMultiplier: 0.35,
      feeBps: 3.5,
      slippageBps: 2.0,
      historicalBars: bars,
      forceSynthetic: true,
    });
    expect(forcedSyntheticExp.provenance.dataSource).toBe('SYNTHETIC_RANDOM_SERIES');
    expect(forcedSyntheticExp.provenance.datasetId).toBe('SYNTHETIC-PRNG');
  });

  it('persists historical datasets with deterministic SHA-256 checksums', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-hist-ds-'));
    const targetFile = path.join(tmpDir, 'historical-datasets.json');
    try {
      const bars = makeSyntheticChronologicalBars(30, 100);
      const checksumA = computeBarsChecksum(bars);
      const checksumB = computeBarsChecksum(bars);
      expect(checksumA).toBe(checksumB);
      expect(checksumA.startsWith('0x')).toBe(true);

      const ds: PersistedHistoricalDataset = {
        datasetId: 'NVDA-YAHOO-1D',
        symbol: 'NVDA',
        source: 'YAHOO_PUBLIC_CHART',
        fetchedAtIso: '2026-11-15T00:00:00.000Z',
        checksum: checksumA,
        barCount: bars.length,
        startDate: bars[0].date,
        endDate: bars[bars.length - 1].date,
        bars,
      };
      saveHistoricalDatasets({ NVDA: ds }, targetFile);
      const loaded = loadHistoricalDatasets(targetFile);
      expect(loaded.NVDA.checksum).toBe(checksumA);
      expect(loaded.NVDA.barCount).toBe(30);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
