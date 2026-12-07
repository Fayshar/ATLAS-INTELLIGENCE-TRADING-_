import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas';
import {
  PPAIE_MIN_QUANT_SAMPLE_SIZE,
  computeCandleAnatomy,
  computeStructuralEfficiency,
  computeWilsonScoreInterval95,
  detectAndTrackFairValueGaps,
  detectCausalSwings,
  evaluateConfidenceAndQuantEdge,
  evaluatePpaieSnapshot,
} from './ppaieEngine';

function makeCandles(rows: Array<[number, number, number, number]>, startMs = Date.UTC(2026, 0, 1)): Candle[] {
  return rows.map(([o, h, l, c], idx) => ({
    time: new Date(startMs + idx * 15 * 60_000).toISOString(),
    open: o,
    high: h,
    low: l,
    close: c,
    volume: 1000 + idx * 25,
  }));
}

describe('ppaieEngine — PPAIE v1.0 Pure Domain Verification (PPA-01..PPA-12)', () => {
  it('PPA-01: computes exact BodyRatio, WickRatios, CLV [-1,+1], and zero-range safety without NaN/Infinity', () => {
    const flatCandle: Candle = {
      time: '2026-01-01T00:00:00.000Z',
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 10,
    };
    const flat = computeCandleAnatomy(flatCandle, 0, 99);
    expect(flat.range).toBe(0);
    expect(flat.trueRange).toBe(1);
    expect(flat.bodyRatio).toBe(0);
    expect(flat.upperWickRatio).toBe(0);
    expect(flat.lowerWickRatio).toBe(0);
    expect(flat.clv).toBe(0);
    expect(Number.isFinite(flat.clv)).toBe(true);

    const bullPin: Candle = {
      time: '2026-01-01T00:15:00.000Z',
      open: 108,
      high: 110,
      low: 100,
      close: 110,
      volume: 200,
    };
    const bull = computeCandleAnatomy(bullPin, 1, 100);
    expect(bull.range).toBe(10);
    expect(bull.bodyRatio).toBeCloseTo(0.2, 6);
    expect(bull.upperWickRatio).toBeCloseTo(0, 6);
    expect(bull.lowerWickRatio).toBeCloseTo(0.8, 6);
    expect(bull.clv).toBeCloseTo(1, 6);
  });

  it('PPA-02: enforces causal t + N right-shoulder swing confirmation with zero future lookahead', () => {
    // Bar 2 is peak high (115), needs window N=2 -> bars 3 and 4 must close before bar 2 peak confirms at index 4
    const candles = makeCandles([
      [100, 105, 99, 104],
      [104, 110, 103, 109],
      [109, 115, 108, 112], // idx 2 potential swing high
      [112, 113, 107, 108], // idx 3 (only 1 right shoulder bar)
      [108, 110, 105, 106], // idx 4 (2nd right shoulder bar -> confirms idx 2!)
    ]);

    // Truncated at bar 3 (only 4 bars total): peak at idx 2 MUST NOT emit yet
    const truncated = detectCausalSwings(candles.slice(0, 4), 2);
    expect(truncated.find((s) => s.formedBarIndex === 2)).toBeUndefined();

    // Full 5 bars: peak at idx 2 confirms strictly with confirmedBarIndex=4 and confirmedAtUtc=bar[4].time
    const full = detectCausalSwings(candles, 2);
    const sh = full.find((s) => s.formedBarIndex === 2 && s.kind === 'SWING_HIGH');
    expect(sh).toBeDefined();
    expect(sh?.formedAtUtc).toBe(candles[2].time);
    expect(sh?.confirmedBarIndex).toBe(4);
    expect(sh?.confirmedAtUtc).toBe(candles[4].time);
  });

  it('PPA-05: detects 3-candle Bullish FVG, computes 50% CE midpoint, and transitions FRESH -> MITIGATED -> INVALIDATED', () => {
    const base = makeCandles([
      [100, 102, 99, 101], // t-2: H=102
      [101, 112, 101, 111], // t-1: displacement body=10
      [111, 115, 106, 114], // t: L=106 > 102 -> Bullish FVG [102, 106], CE=104
    ]);
    const anatBase = base.map((c, idx) => computeCandleAnatomy(c, idx, idx > 0 ? base[idx - 1].close : null));
    const freshGaps = detectAndTrackFairValueGaps(base, anatBase, 4, 0.5);
    expect(freshGaps).toHaveLength(1);
    expect(freshGaps[0].direction).toBe('BULLISH');
    expect(freshGaps[0].gapLow).toBe(102);
    expect(freshGaps[0].gapHigh).toBe(106);
    expect(freshGaps[0].consequentEncroachment).toBe(104);
    expect(freshGaps[0].status).toBe('FRESH');

    // Mitigate past 50% CE (wick to 103.5, close above 102)
    const mitigatedCandles = [
      ...base,
      ...makeCandles([[114, 114, 103.5, 107]], Date.parse(base[2].time) + 15 * 60_000),
    ];
    const anatMit = mitigatedCandles.map((c, idx) =>
      computeCandleAnatomy(c, idx, idx > 0 ? mitigatedCandles[idx - 1].close : null)
    );
    const mitigatedGaps = detectAndTrackFairValueGaps(mitigatedCandles, anatMit, 4, 0.5);
    expect(mitigatedGaps[0].status).toBe('MITIGATED');
    expect(mitigatedGaps[0].mitigationDepthPct).toBeGreaterThan(50);

    // Invalidate (close strictly below gapLow 102)
    const invalidatedCandles = [
      ...mitigatedCandles,
      ...makeCandles([[107, 107, 100, 101]], Date.parse(mitigatedCandles[3].time) + 15 * 60_000),
    ];
    const anatInv = invalidatedCandles.map((c, idx) =>
      computeCandleAnatomy(c, idx, idx > 0 ? invalidatedCandles[idx - 1].close : null)
    );
    const invGaps = detectAndTrackFairValueGaps(invalidatedCandles, anatInv, 4, 0.5);
    expect(invGaps[0].status).toBe('INVALIDATED');
  });

  it('PPA-04 & PPA-10 & PPA-12: computes bounded ER, holds quantitativeEdge strictly null for N < 30, computes Wilson 95% CI for N >= 30, and enforces advisoryOnly lock', () => {
    const lowSample = evaluateConfidenceAndQuantEdge({
      analyticalConfluences: ['Close-based BOS'],
      analyticalConfidenceRaw: 0.72,
      quantInput: {
        sampleSize: PPAIE_MIN_QUANT_SAMPLE_SIZE - 1,
        winCount: 20,
        avgWinR: 2.0,
        avgLossR: 1.0,
        deflatedSharpeRatio: 1.4,
        pboEstimate: 0.08,
        frictionCostRatio: 0.04,
      },
    });
    expect(lowSample.analyticalConfidence).toBe(0.72);
    expect(lowSample.quantitativeEdge).toBeNull();
    expect(lowSample.quantStatus).toBe('UNVERIFIED_LOW_SAMPLE');

    const wilson = computeWilsonScoreInterval95(36, 60);
    expect(wilson.rate).toBeCloseTo(0.6, 4);
    expect(wilson.low).toBeGreaterThan(0.46);
    expect(wilson.high).toBeLessThan(0.73);

    const highSample = evaluateConfidenceAndQuantEdge({
      analyticalConfluences: ['Close-based BOS', 'Fresh Bullish FVG'],
      analyticalConfidenceRaw: 0.85,
      quantInput: {
        sampleSize: 60,
        winCount: 36,
        avgWinR: 2.1,
        avgLossR: 1.0,
        deflatedSharpeRatio: 1.32,
        pboEstimate: 0.09,
        frictionCostRatio: 0.05,
      },
    });
    expect(highSample.quantitativeEdge).not.toBeNull();
    expect(highSample.quantitativeEdge?.passesDsrCriterion).toBe(true);
    expect(highSample.quantitativeEdge?.passesFrictionGate).toBe(true);
    expect(highSample.quantStatus).toBe('VERIFIED_EDGE');

    const series = makeCandles([
      [100, 102, 99, 101],
      [101, 105, 100, 104],
      [104, 109, 103, 108],
      [108, 109, 105, 106],
      [106, 107, 104, 105],
      [105, 111, 104, 110],
      [110, 116, 109, 115],
      [115, 119, 113, 118],
    ]);
    const snap = evaluatePpaieSnapshot({
      symbol: 'BTC/USD',
      timeframe: '15M',
      candles: series,
      htfTrendBias: 'BULLISH',
      sessionLabel: 'NY_OPEN',
    });
    expect(snap.efficiency.swingEfficiencyRatio).toBeGreaterThanOrEqual(0);
    expect(snap.efficiency.swingEfficiencyRatio).toBeLessThanOrEqual(1);
    expect(snap.authorityLock.advisoryOnly).toBe(true);
    expect(snap.authorityLock.canSubmitOrders).toBe(false);
    expect(snap.authorityLock.canMintRiskGrant).toBe(false);
    expect(snap.authorityLock.canAccessBrokerVault).toBe(false);
  });
});
