import { describe, it, expect } from 'vitest';
import {
  normalizeEnsembleWeights,
  computeRsi14,
  computeRollingZScore,
  computeAnnualizedRealizedVolPct,
  estimateOuHalfLifeBars,
  buildVolatilitySurface,
  analyzeMicrostructure,
  clamp,
  computeCrossAssetCorrelationMatrix,
  computeAssetAlphaSignal,
} from './quantAnalytics';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import { buildServerOrderBook } from './marketInfrastructure';

describe('Stage 3 Quantitative & Analytical Intelligence Invariants', () => {
  it('normalizes ensemble weights strictly to 100%', () => {
    const w1 = normalizeEnsembleWeights({
      statArb: 10,
      microstructureMm: 20,
      macroTrend: 30,
      volSurfaceArb: 40,
    });
    expect(w1.statArb + w1.microstructureMm + w1.macroTrend + w1.volSurfaceArb).toBe(100);

    const w2 = normalizeEnsembleWeights({
      statArb: 7,
      microstructureMm: 3,
      macroTrend: 1,
      volSurfaceArb: 2,
    });
    expect(w2.statArb + w2.microstructureMm + w2.macroTrend + w2.volSurfaceArb).toBe(100);

    const wZero = normalizeEnsembleWeights({
      statArb: -5,
      microstructureMm: 0,
      macroTrend: 0,
      volSurfaceArb: 0,
    });
    expect(wZero.statArb + wZero.microstructureMm + wZero.macroTrend + wZero.volSurfaceArb).toBe(100);
  });

  it('bounds RSI(14) strictly within [0, 100] across monotone and flat series', () => {
    const flat = Array.from({ length: 20 }, () => 100);
    expect(computeRsi14(flat)).toBe(50);

    const rising = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
    expect(computeRsi14(rising)).toBe(100);

    const falling = Array.from({ length: 20 }, (_, i) => 200 - i * 3);
    expect(computeRsi14(falling)).toBe(0);

    const mixed = [100, 102, 101, 103, 100, 99, 104, 103, 105, 104, 106, 105, 107, 106, 108];
    const rsi = computeRsi14(mixed);
    expect(rsi).toBeGreaterThan(50);
    expect(rsi).toBeLessThanOrEqual(100);
  });

  it('computes rolling Z-Score accurately on oscillating series with breakout', () => {
    const baseline = [100, 101, 99, 100, 101, 99, 100, 101, 99, 100, 108];
    const z = computeRollingZScore(baseline, 20);
    expect(z).toBeGreaterThan(2.0);

    const flat = [50, 50, 50, 50];
    expect(computeRollingZScore(flat, 20)).toBe(0);
  });

  it('computes positive bounded realized volatility & OU half-life', () => {
    const oscillating = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i * 0.9) * 2.5);
    const rv = computeAnnualizedRealizedVolPct(oscillating, 252 * 24);
    expect(rv).toBeGreaterThan(1.5);
    expect(rv).toBeLessThanOrEqual(220);

    const halfLife = estimateOuHalfLifeBars(oscillating);
    expect(Number.isFinite(halfLife)).toBe(true);
    expect(halfLife).toBeGreaterThanOrEqual(2);
    expect(halfLife).toBeLessThanOrEqual(120);
  });

  it('computes volatility term structure with positive VRP spread', () => {
    const surface = buildVolatilitySurface(42.5, -1.2, 'Crypto');
    expect(surface).toHaveLength(5);
    for (const pt of surface) {
      expect(pt.impliedVolPct).toBeGreaterThan(pt.realizedVolPct);
      expect(pt.vrpBps).toBeGreaterThan(0);
    }
  });

  it('computes bounded L2 OFI and VPIN microstructure metrics', () => {
    const book = buildServerOrderBook(88640, 2);
    const micro = analyzeMicrostructure({
      orderBook: book,
      recentTrades: [
        { id: '1', time: '10:00:01', price: 88640, size: 3.5, side: 'BUY' },
        { id: '2', time: '10:00:02', price: 88641, size: 2.1, side: 'BUY' },
        { id: '3', time: '10:00:03', price: 88639, size: 0.4, side: 'SELL' },
      ],
      spreadBps: 0.4,
      priceDecimals: 2,
    });

    expect(micro.orderFlowImbalancePct).toBeGreaterThanOrEqual(-100);
    expect(micro.orderFlowImbalancePct).toBeLessThanOrEqual(100);
    expect(micro.vpinToxicity).toBeGreaterThanOrEqual(0);
    expect(micro.vpinToxicity).toBeLessThanOrEqual(1);
    expect(micro.detectedPatterns.length).toBe(3);
  });

  it('produces symmetric cross-asset return correlation matrix with unit diagonal', () => {
    const history: Record<string, number[]> = {
      'BTC/USD': [100, 102, 101, 104, 103, 107, 106, 110],
      'ETH/USD': [50, 51.2, 50.4, 52.3, 51.9, 54.0, 53.6, 55.8],
      'GOLD': [2000, 1990, 2002, 1985, 1995, 1978, 1988, 1972],
    };
    const corr = computeCrossAssetCorrelationMatrix(history, ['BTC/USD', 'ETH/USD', 'GOLD']);
    expect(corr.matrix[0][0]).toBe(1);
    expect(corr.matrix[1][1]).toBe(1);
    expect(corr.matrix[2][2]).toBe(1);
    expect(corr.matrix[0][1]).toBe(corr.matrix[1][0]);
    expect(corr.matrix[0][1]).toBeGreaterThan(0.8);
    expect(corr.matrix[0][2]).toBeLessThan(-0.7);
  });

  it('computes valid composite expected edge signal across assets', () => {
    const asset = INITIAL_ASSETS[0];
    const closes = Array.from({ length: 24 }, (_, i) => asset.price * (0.98 + i * 0.001));
    const sig = computeAssetAlphaSignal({
      asset,
      closes,
      barsPerYear: 252 * 24,
      ofiPct: 18,
      weights: { statArb: 40, microstructureMm: 30, macroTrend: 20, volSurfaceArb: 10 },
    });
    expect(sig.symbol).toBe('BTC/USD');
    expect(Number.isFinite(sig.expectedEdgeBps)).toBe(true);
    expect(['LONG', 'SHORT', 'NEUTRAL']).toContain(sig.directionalBias);
    expect(clamp(Number.NaN, 10, 20)).toBe(10);
  });
});
