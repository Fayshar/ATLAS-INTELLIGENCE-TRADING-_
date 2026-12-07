import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { Candle } from '../../../src/types/atlas.ts';
import {
  MCDE_ANALYTICAL_SPEC_VERSION,
  analyzeFairValueGaps,
  analyzeLiquiditySweeps,
  computeStructuralDecomposition,
  runAnalyticalMcdePipeline,
} from '../../divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  type PortfolioRiskSnapshot,
} from '../../../src/domain/paperTradingEngine.ts';
import {
  classifyRiskGuardianDecision8,
  evaluateRiskAuthorizationPipeline,
} from '../../../src/domain/riskAuthorization.ts';
import { createAtlasRuntime } from '../../../src/server/state/atlasRuntime.ts';

function makeHealthyPortfolio(): PortfolioRiskSnapshot {
  return {
    initialCapitalUsd: 1_000_000,
    cashBalanceUsd: 960_000,
    equityUsd: 1_000_000,
    grossNotionalUsd: 40_000,
    netNotionalUsd: 40_000,
    marginUsedUsd: 10_000,
    freeMarginUsd: 990_000,
    grossLeverage: 0.04,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: 0,
    totalFeesUsd: 0,
    dailyPnlUsd: 0,
    var99Usd: 4_000,
    expectedShortfall99Usd: 6_000,
    varUtilizationPct: 5.3,
    leverageUtilizationPct: 0.4,
    dailyDrawdownPct: 0,
    dailyLossBreached: false,
    exposuresByClass: [],
  };
}

function makeWarmupCandles(count: number, basePrice = 100): Candle[] {
  const bars: Candle[] = [];
  const startMs = Date.UTC(2026, 5, 1, 0, 0, 0);
  let px = basePrice;
  for (let i = 0; i < count; i++) {
    const open = Number(px.toFixed(4));
    const close = Number((open + (i % 2 === 0 ? 0.25 : -0.15)).toFixed(4));
    const high = Number((Math.max(open, close) + 0.3).toFixed(4));
    const low = Number((Math.min(open, close) - 0.3).toFixed(4));
    px = close;
    bars.push({
      time: new Date(startMs + i * 900_000).toISOString(),
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 3) * 120,
    });
  }
  return bars;
}

describe('Division 04 — MathematicalCandleDecompositionEngine (MCDE v1.1.0)', () => {
  it('verifies structural decomposition conservation residual, midpoints, and displacement', () => {
    const bars = makeWarmupCandles(16, 100);
    const last = bars[bars.length - 1];
    bars.push({
      time: '2026-06-01T04:00:00.000Z',
      open: last.close,
      high: last.close + 3.2,
      low: last.close - 0.1,
      close: last.close + 3.05,
      volume: 2800,
    });

    const series = computeStructuralDecomposition(bars);
    expect(series).toHaveLength(bars.length);
    for (const s of series) {
      expect(s.conservationResidual).toBeLessThanOrEqual(1e-5);
      expect(s.rangeMidpoint).toBeCloseTo((s.high + s.low) / 2, 5);
      expect(s.bodyMidpoint).toBeCloseTo((s.open + s.close) / 2, 5);
      expect(s.wickRejectionAsymmetry).toBeCloseTo(s.lowerWickRatio - s.upperWickRatio, 3);
    }
    const latest = series[series.length - 1];
    expect(latest.structuralDisplacement).toBe(true);
    expect(latest.effortVsResult).toBeGreaterThan(0);
  });

  it('detects Bullish & Bearish Fair Value Gaps with causal CE & full mitigation lifecycle', () => {
    const base = makeWarmupCandles(14, 100);
    const anchor = base[base.length - 1];
    // 3-bar Bullish FVG: bar i-2 high = anchor.high, bar i-1 big bullish impulse, bar i low > anchor.high
    const b0 = anchor;
    const fvgLow = Number(b0.high.toFixed(4));
    const fvgHigh = Number((fvgLow + 2.0).toFixed(4));
    const ce = Number(((fvgLow + fvgHigh) / 2).toFixed(4));

    const impulse: Candle = {
      time: '2026-06-01T04:00:00.000Z',
      open: b0.close,
      high: fvgHigh + 1.5,
      low: b0.close - 0.05,
      close: fvgHigh + 1.4,
      volume: 2500,
    };
    const bar2: Candle = {
      time: '2026-06-01T04:15:00.000Z',
      open: fvgHigh + 0.5,
      high: fvgHigh + 2.2,
      low: fvgHigh,
      close: fvgHigh + 2.0,
      volume: 1900,
    };

    const unmitigatedSeries = computeStructuralDecomposition([...base, impulse, bar2]);
    const fvg1 = analyzeFairValueGaps(unmitigatedSeries);
    expect(fvg1.activeBullishCount).toBeGreaterThanOrEqual(1);
    const bullGap = fvg1.activeBullishFvgs[fvg1.activeBullishFvgs.length - 1];
    expect(bullGap.lower).toBeCloseTo(fvgLow, 4);
    expect(bullGap.upper).toBeCloseTo(fvgHigh, 4);
    expect(bullGap.midpointCe).toBeCloseTo(ce, 4);
    expect(bullGap.status).toBe('UNMITIGATED');

    // Dip into CE midpoint without closing below lower -> CE_TESTED
    const ceTouch: Candle = {
      time: '2026-06-01T04:30:00.000Z',
      open: fvgHigh + 1.0,
      high: fvgHigh + 1.2,
      low: ce - 0.1,
      close: fvgHigh + 0.4,
      volume: 1500,
    };
    const ceSeries = computeStructuralDecomposition([...base, impulse, bar2, ceTouch]);
    const fvg2 = analyzeFairValueGaps(ceSeries);
    const bullGap2 = fvg2.allFvgs.find((f) => f.fvgId === bullGap.fvgId);
    expect(bullGap2?.status).toBe('CE_TESTED');
    expect(bullGap2?.fillFraction).toBeGreaterThanOrEqual(0.5);

    // Full close below FVG lower -> INVALIDATED_FILLED
    const invalidateBar: Candle = {
      time: '2026-06-01T04:45:00.000Z',
      open: ce,
      high: ce + 0.2,
      low: fvgLow - 1.2,
      close: fvgLow - 0.8,
      volume: 2600,
    };
    const invalidatedSeries = computeStructuralDecomposition([...base, impulse, bar2, ceTouch, invalidateBar]);
    const fvg3 = analyzeFairValueGaps(invalidatedSeries);
    const bullGap3 = fvg3.allFvgs.find((f) => f.fvgId === bullGap.fvgId);
    expect(bullGap3?.status).toBe('INVALIDATED_FILLED');
    expect(bullGap3?.fillFraction).toBe(1);
  });

  it('detects BSL Bearish & SSL Bullish Liquidity Sweeps and gates opposing Risk Guardian entries', () => {
    const base = makeWarmupCandles(22, 100);
    const priorHigh = Math.max(...base.slice(-20).map((b) => b.high));
    const prevClose = base[base.length - 1].close;

    // Upper stop-run above 20-bar BSL high with strong upper wick & close back below BSL (non-climactic volume/range so exhaustionVeto stays false)
    const bslSweepBar: Candle = {
      time: '2026-06-01T06:00:00.000Z',
      open: prevClose,
      high: Number((priorHigh + 0.65).toFixed(4)),
      low: Number((prevClose - 0.2).toFixed(4)),
      close: Number((prevClose - 0.15).toFixed(4)),
      volume: 1650,
    };

    const report = runAnalyticalMcdePipeline([...base, bslSweepBar], {
      symbol: 'EUR/USD',
      timeframe: '15M',
    });

    expect(report.specVersion).toBe(MCDE_ANALYTICAL_SPEC_VERSION);
    expect(report.liquiditySweepAnalysis.latestSweep?.direction).toBe('BSL_BEARISH_SWEEP');
    expect(report.liquiditySweepAnalysis.trapRiskDirection).toBe('BEARISH_UPPER_SWEEP');
    expect(report.liquiditySweepAnalysis.trapRiskScore).toBeGreaterThanOrEqual(0.7);
    expect(report.riskGuardianEnvelope.sweepTrapDirection).toBe('BEARISH_UPPER_SWEEP');
    expect(report.riskGuardianEnvelope.sweepTrapScore).toBeGreaterThanOrEqual(0.7);

    // Chasing BUY right after high-conviction BEARISH_UPPER_SWEEP fails closed in Risk Guardian Step 5
    const blockedBuy = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 1000,
      price: report.latestStructural.close,
      stopPrice: report.riskGuardianEnvelope.recommendedLongStopPrice,
      timeframe: '15M',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 30,
      estimatedFeeBps: 1,
      estimatedSlippageBps: 1,
      portfolioSnapshot: makeHealthyPortfolio(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: report.riskGuardianEnvelope,
    });
    expect(blockedBuy.authorized).toBe(false);
    expect(blockedBuy.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');
    expect(blockedBuy.reason).toContain('MCDE liquidity sweep trap veto');

    // Aligned SELL with proper ATR stop passes Risk Guardian pipeline & surfaces FVG/sweep telemetry in Step 2
    const alignedSell = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'EUR/USD',
      side: 'SELL',
      orderType: 'LIMIT',
      quantity: 1000,
      price: report.latestStructural.close,
      stopPrice: report.riskGuardianEnvelope.recommendedShortStopPrice,
      timeframe: '15M',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 30,
      estimatedFeeBps: 1,
      estimatedSlippageBps: 1,
      portfolioSnapshot: makeHealthyPortfolio(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: report.riskGuardianEnvelope,
    });
    expect(alignedSell.authorized).toBe(true);
    expect(alignedSell.steps[1].detail).toContain('ATR14=');
    expect(alignedSell.steps[1].detail).toContain('sweep=');

    const classified = classifyRiskGuardianDecision8({
      authorized: alignedSell.authorized,
      killSwitchActive: false,
      dailyLossBreached: false,
      executionMode: 'PAPER',
      mcdeEnvelope: report.riskGuardianEnvelope,
    });
    expect(classified.outcome).toBe('APPROVE_WITH_RESTRICTIONS');
    expect(classified.restrictions.some((r) => r.includes('trap caution'))).toBe(true);
  });

  it('auto-resolves MCDE inside atlasRuntime.authorizeRiskPipeline from cached candles', () => {
    const tmpStatePath = path.join(os.tmpdir(), `atlas-mcde-test-${Date.now()}.json`);
    const runtime = createAtlasRuntime({
      rootDir: process.cwd(),
      stateFilePath: tmpStatePath,
    });
    const bars = makeWarmupCandles(24, 150);
    runtime.marketInfraState.candlesCache.set('BTC/USD::15M', bars);

    const decision = runtime.authorizeRiskPipeline({
      actorId: 'operator-1',
      actorRole: 'ADMIN',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 1,
      price: bars[bars.length - 1].close,
      timeframe: '15M',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 25,
      portfolioSnapshot: makeHealthyPortfolio(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      existingPositionQty: 0,
    });

    expect(decision.authorized).toBe(true);
    expect(decision.steps[1].detail).toContain('MCDE candle integrity verified');
    expect(runtime.mcdeSnapshotsBySymbol['BTC/USD']).toBeDefined();
  });

  it('exposes clean SSL Bullish Sweep when lower liquidity pool is pierced and reclaimed', () => {
    const base = makeWarmupCandles(16, 200);
    const priorLow = Math.min(...base.slice(-5).map((b) => b.low));
    const prevClose = base[base.length - 1].close;
    const sslBar: Candle = {
      time: '2026-06-01T07:00:00.000Z',
      open: prevClose,
      high: Number((prevClose + 0.1).toFixed(4)),
      low: Number((priorLow - 2.0).toFixed(4)),
      close: Number((priorLow + 0.4).toFixed(4)),
      volume: 3000,
    };

    const series = computeStructuralDecomposition([...base, sslBar]);
    const sweeps = analyzeLiquiditySweeps(series);
    expect(sweeps.latestSweep?.direction).toBe('SSL_BULLISH_SWEEP');
    expect(sweeps.trapRiskDirection).toBe('BULLISH_LOWER_SWEEP');
    expect(sweeps.liquidityPressureBias).toBe('BULLISH_RECLAIM');
    expect(sweeps.latestSweep?.breachDepth).toBeGreaterThan(1.5);
  });
});
