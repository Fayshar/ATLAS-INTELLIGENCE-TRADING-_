import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas.ts';
import {
  analyzeCandlesForChart,
  buildHeikinAshiSeries,
  computeCumulativeVwapSeries,
  computeEmaSeries,
} from './candleVisualAnalysis.ts';

function makeTrendCandles(count = 36): Candle[] {
  const out: Candle[] = [];
  let px = 100;
  for (let i = 0; i < count; i++) {
    const isDisplacement = i === 22;
    const isLowerPin = i === 28;
    const open = px;
    const close = isDisplacement ? px + 6.5 : isLowerPin ? px + 0.4 : px + (i % 3 === 0 ? -0.4 : 0.8);
    const high = Math.max(open, close) + (isDisplacement ? 0.3 : 0.5);
    const low = isLowerPin
      ? Math.min(open, close) - 3.6
      : Math.min(open, close) - (isDisplacement ? 0.2 : 0.4);
    out.push({
      time: `T${i}`,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: isDisplacement ? 4200 : 1000 + i * 15,
    });
    px = close;
  }
  return out;
}

describe('candleVisualAnalysis pure domain engine', () => {
  it('handles empty series cleanly', () => {
    const res = analyzeCandlesForChart([]);
    expect(res.bars).toEqual([]);
    expect(res.activeFvgs).toEqual([]);
    expect(res.atr14).toBe(0);
  });

  it('conserves anatomy percentages and detects bullish displacement and lower-wick rejection', () => {
    const candles = makeTrendCandles(36);
    const res = analyzeCandlesForChart(candles, { symbol: 'BTC/USD', timeframe: '15M' });
    expect(res.bars.length).toBe(36);

    for (const bar of res.bars) {
      const sum = bar.bodyPct + bar.upperWickPct + bar.lowerWickPct;
      expect(sum).toBeGreaterThanOrEqual(99.5);
      expect(sum).toBeLessThanOrEqual(100.5);
      expect(bar.clv).toBeGreaterThanOrEqual(-1.01);
      expect(bar.clv).toBeLessThanOrEqual(1.01);
    }

    expect(res.bars[22].role).toBe('DISPLACEMENT_BULL');
    expect(res.displacementCount).toBeGreaterThanOrEqual(1);
    expect(['REJECTION_PIN_BULL', 'LIQUIDITY_SWEEP_SSL']).toContain(res.bars[28].role);
    expect(res.bars[22].purposeSummary).toContain('displacement');
  });

  it('computes accurate Heikin-Ashi bounds, EMA, and cumulative VWAP', () => {
    const candles = makeTrendCandles(20);
    const ha = buildHeikinAshiSeries(candles);
    expect(ha.length).toBe(20);
    for (let i = 0; i < ha.length; i++) {
      expect(ha[i].high).toBeGreaterThanOrEqual(Math.max(ha[i].open, ha[i].close));
      expect(ha[i].low).toBeLessThanOrEqual(Math.min(ha[i].open, ha[i].close));
    }

    const ema9 = computeEmaSeries(candles.map((c) => c.close), 9);
    const vwap = computeCumulativeVwapSeries(candles);
    expect(ema9[ema9.length - 1]).not.toBeNull();
    expect(vwap[vwap.length - 1]).not.toBeNull();
    expect(vwap[vwap.length - 1]!).toBeGreaterThan(candles[0].low);
    expect(vwap[vwap.length - 1]!).toBeLessThan(candles[candles.length - 1].high);
  });
});
