import { describe, it, expect } from 'vitest';
import {
  computeAtrBinRollingPoc,
  computeRollingVolumeProfilePoc,
  computeWilderAtrSeries,
  detectCausalPinePivotHigh,
  detectCausalPinePivotLow,
  evaluateLiquiditySweepRollingPocSeries,
  evaluateSweepAtrPocMagnetSeries,
  type OhlcvBarLike,
} from './liquiditySweepPocStrategies';
import { runDeterministicBacktest, type HistoricalOhlcvBar } from './strategyBacktester';
import {
  LiquiditySweepRollingPocStrategy,
  REGISTERED_ORCHESTRATOR_STRATEGIES,
  SweepAtrPocMagnetStrategy,
  evaluateStrategyOrchestrator,
} from './strategyOrchestrator';
import { processExchangeEventThroughARATE } from './arateEngine';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import { buildServerOrderBook } from './marketInfrastructure';

function makeFlatBar(close: number, volume = 100, spread = 0.5): OhlcvBarLike {
  return {
    open: close - spread * 0.2,
    high: close + spread,
    low: close - spread,
    close,
    volume,
  };
}

describe('Pine Script v6 Liquidity Sweep + Rolling POC & ATR(100)x0.2 POC Magnet', () => {
  it('detects causal pivots strictly pivotLen bars after center without future lookahead', () => {
    const bars: OhlcvBarLike[] = [];
    for (let i = 0; i < 30; i++) {
      // Create clear swing low at index 12 (price 90), confirmed at index 12 + 10 = 22
      const dist = Math.abs(i - 12);
      const base = 100 + dist * 0.4;
      const px = i === 12 ? 90 : base;
      bars.push({
        open: px + 0.1,
        high: px + 0.6,
        low: px - 0.5,
        close: px,
        volume: 150,
      });
    }

    // Before index 22, pivot at 12 is NOT confirmed
    for (let idx = 0; idx < 22; idx++) {
      expect(detectCausalPinePivotLow(bars, idx, 10)).toBeNull();
    }
    // Exactly at index 22, pivot low at index 12 is confirmed
    expect(detectCausalPinePivotLow(bars, 22, 10)).toBeCloseTo(89.5, 4);

    // Build swing high at index 14 (price 125)
    const highBars = bars.map((b, i) =>
      i === 14 ? { ...b, high: 125, close: 124 } : { ...b, high: 108 }
    );
    expect(detectCausalPinePivotHigh(highBars, 23, 10)).toBeNull();
    expect(detectCausalPinePivotHigh(highBars, 24, 10)).toBe(125);
  });

  it('computes Rolling Volume Profile POC and ATR-adaptive POC on highest-volume hl2 bin', () => {
    const bars: OhlcvBarLike[] = [];
    for (let i = 0; i < 120; i++) {
      const isHeavyCluster = i >= 40 && i < 65;
      const mid = isHeavyCluster ? 105 : 100 + (i % 10);
      bars.push({
        open: mid - 0.2,
        high: mid + 0.4,
        low: mid - 0.4,
        close: mid + 0.2,
        volume: isHeavyCluster ? 5000 : 100,
      });
    }
    const poc = computeRollingVolumeProfilePoc(bars, 119, 100, 40, 0.01);
    expect(poc).toBeGreaterThan(104.2);
    expect(poc).toBeLessThan(105.8);

    const atr = computeWilderAtrSeries(bars, 100);
    const atrPoc = computeAtrBinRollingPoc(bars, 119, 120, Math.max(0.01, atr[119] * 0.2), 80);
    expect(atrPoc).toBeGreaterThan(104.0);
    expect(atrPoc).toBeLessThan(106.0);
  });

  it('triggers Liquidity Sweep + Rolling POC bullish entry, consumes swept level, and enforces time stop', () => {
    const bars: OhlcvBarLike[] = [];
    // Bars 0..29: form swing low at index 10 (low=95.0), confirmed at bar 20, POC concentrated around 104
    for (let i = 0; i < 30; i++) {
      if (i === 10) {
        bars.push({ open: 97, high: 98, low: 95.0, close: 97.5, volume: 200 });
      } else {
        const px = 104 + Math.sin(i) * 0.4;
        bars.push({ open: px - 0.2, high: px + 0.5, low: px - 0.5, close: px, volume: i >= 12 && i <= 25 ? 1200 : 180 });
      }
    }
    // Bar 30: sweep below 95.0 (low=94.2), reclaim close=96.2 > 95.0, bullish close > open, strong volume spike
    bars.push({ open: 95.2, high: 96.5, low: 94.2, close: 96.2, volume: 2400 });

    // Bar 31: same low area would NOT re-trigger because lastSwingLow was consumed (and position is open)
    bars.push({ open: 95.5, high: 96.0, low: 94.4, close: 95.8, volume: 2200 });

    // Add 42 quiet bars below TP / above SL to trigger maxHoldBars=40 time stop
    for (let k = 0; k < 42; k++) {
      bars.push(makeFlatBar(96.5, 150, 0.2));
    }

    const res = evaluateLiquiditySweepRollingPocSeries(bars, {}, 0.01);
    expect(res.trades.length).toBe(1);
    expect(res.trades[0].side).toBe('BUY');
    expect(res.trades[0].entryBarIndex).toBe(30);
    expect(res.trades[0].sweptLevel).toBe(95.0);
    expect(res.trades[0].pocPriceAtEntry).toBeGreaterThan(102);
    expect(res.trades[0].exitReason).toBe('TIME_STOP');
    expect(res.trades[0].exitBarIndex - res.trades[0].entryBarIndex).toBe(40);
  });

  it('triggers Sweep & ATR(100)x0.2 POC Magnet bearish sweep when POC magnet is within 5x ATR(100)', () => {
    const bars: OhlcvBarLike[] = [];
    // Build 115 bars establishing prior high pool ~110 and heavy POC cluster around 104
    for (let i = 0; i < 115; i++) {
      const isPoolPeak = i === 60;
      const isCluster = i >= 20 && i <= 95;
      const base = isPoolPeak ? 109.5 : isCluster ? 104.0 : 106.5;
      bars.push({
        open: base - 0.3,
        high: isPoolPeak ? 110.0 : base + 0.8,
        low: base - 0.8,
        close: base + 0.1,
        volume: isCluster ? 1800 : 200,
      });
    }
    // Bar 115: Bearish sweep above prior high pool (110.0), close back below 110.0 (108.5 < 109.8 open), high volume
    bars.push({
      open: 109.8,
      high: 111.2,
      low: 108.3,
      close: 108.5,
      volume: 3500,
    });
    // Bar 116: Price drops directly through POC magnet TP (~104.0)
    bars.push({
      open: 108.5,
      high: 108.6,
      low: 102.5,
      close: 103.0,
      volume: 1200,
    });

    const res = evaluateSweepAtrPocMagnetSeries(bars, {}, 0.01);
    expect(res.trades.length).toBe(1);
    expect(res.trades[0].side).toBe('SELL');
    expect(res.trades[0].entryBarIndex).toBe(115);
    expect(res.trades[0].sweptLevel).toBe(110.0);
    expect(res.trades[0].exitReason).toBe('TAKE_PROFIT');
    expect(res.trades[0].netReturnPct).toBeGreaterThan(0);
  });

  it('registers both Pine strategies in StrategyOrchestrator and runs causal historical backtests', () => {
    const ids = REGISTERED_ORCHESTRATOR_STRATEGIES.map((s) => s.id);
    expect(ids).toContain('STRAT_LIQUIDITY_SWEEP_ROLLING_POC');
    expect(ids).toContain('STRAT_SWEEP_ATR_POC_MAGNET');
    expect(new LiquiditySweepRollingPocStrategy().id).toBe('STRAT_LIQUIDITY_SWEEP_ROLLING_POC');
    expect(new SweepAtrPocMagnetStrategy().id).toBe('STRAT_SWEEP_ATR_POC_MAGNET');

    const asset = INITIAL_ASSETS[0];
    const candles = Array.from({ length: 130 }, (_, i) => {
      const base = 88000 + Math.sin(i * 0.25) * 450;
      return {
        time: `10:${String(i % 60).padStart(2, '0')}`,
        open: base - 25,
        high: base + 80,
        low: base - 80,
        close: base + 20,
        volume: 500 + (i % 7) * 90,
      };
    });
    const orderBook = buildServerOrderBook(asset.price, asset.decimals);
    const arateSnap = processExchangeEventThroughARATE({
      asset,
      candles,
      orderBook,
      recentTrades: [],
      timeframe: '15M',
      sequence: 1,
      eventTimestampMs: Date.now() - 50,
    });

    const evalRes = evaluateStrategyOrchestrator({
      asset,
      marketState: arateSnap,
      portfolioSnapshot: {
        equityUsd: 100000,
        cashBalanceUsd: 100000,
        marginUsedUsd: 0,
        freeMarginUsd: 100000,
        grossNotionalUsd: 0,
        netNotionalUsd: 0,
        grossLeverage: 0,
        unrealizedPnlUsd: 0,
        realizedPnlUsd: 0,
        dailyPnlUsd: 0,
        var99Usd: 0,
        maxDrawdownPct: 0,
        exposuresByClass: [],
      } as never,
      venue: 'BINANCE_INST',
      candles,
    });
    expect(evalRes.traces.some((t) => t.strategyId === 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC')).toBe(true);
    expect(evalRes.traces.some((t) => t.strategyId === 'STRAT_SWEEP_ATR_POC_MAGNET')).toBe(true);

    // Causal historical backtest check for STRAT-06 and STRAT-07
    const histBars: HistoricalOhlcvBar[] = candles.map((c, idx) => ({
      ...c,
      timestampMs: 1_700_000_000_000 + idx * 86_400_000,
      date: `2026-01-${String((idx % 28) + 1).padStart(2, '0')}`,
    }));
    const bt6 = runDeterministicBacktest({
      strategyId: 'STRAT-06',
      strategyName: 'Liquidity Sweep + Rolling POC',
      strategyType: 'STAT_ARB',
      asset: 'BTC/USD',
      lookbackDays: 120,
      stopLossBps: 50,
      takeProfitBps: 75,
      maxLeverage: 1.0,
      kellyMultiplier: 1.0,
      feeBps: 5.0,
      slippageBps: 2.0,
      historicalBars: histBars,
    });
    expect(bt6.provenance.dataSource).toBe('PERSISTED_HISTORICAL_OHLCV');
    expect(bt6.equityCurve.length).toBeGreaterThan(100);

    const bt7 = runDeterministicBacktest({
      strategyId: 'STRAT-07',
      strategyName: 'Sweep & ATR(100)x0.2 POC Magnet',
      strategyType: 'VOL_ARB',
      asset: 'ETH/USD',
      lookbackDays: 120,
      stopLossBps: 50,
      takeProfitBps: 60,
      maxLeverage: 1.0,
      kellyMultiplier: 1.0,
      feeBps: 5.0,
      slippageBps: 2.0,
      historicalBars: histBars,
    });
    expect(bt7.provenance.dataSource).toBe('PERSISTED_HISTORICAL_OHLCV');
    expect(bt7.equityCurve.length).toBeGreaterThan(100);
  });
});
