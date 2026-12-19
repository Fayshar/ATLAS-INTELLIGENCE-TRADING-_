import { describe, it, expect } from 'vitest';
import {
  runDeterministicBacktest,
  runMonteCarloResampling,
  runParameterSensitivitySweep,
  evaluatePromotionReadiness,
  runStrategyResearchExperiment,
  computeBacktestAnalytics,
  compareBacktestExperiments,
  formatBacktestTradesCsv,
  formatEquityCurveCsv,
} from './strategyBacktester';

describe('Stage 4 Strategy Research & Backtesting Invariants', () => {
  const baseParams = {
    strategyId: 'STRAT-1',
    strategyName: 'OU Stat-Arb BTC/ETH',
    strategyType: 'STAT_ARB' as const,
    asset: 'BTC/USD',
    lookbackDays: 90,
    stopLossBps: 45,
    takeProfitBps: 90,
    maxLeverage: 2.0,
    kellyMultiplier: 0.35,
    feeBps: 3.5,
    slippageBps: 2.0,
    forceSynthetic: true,
  };

  it('fails closed with INSUFFICIENT_SAMPLE when historicalBars are absent and forceSynthetic is false', () => {
    const { forceSynthetic: _ignored, ...noBarsParams } = baseParams;
    const bt = runDeterministicBacktest(noBarsParams);
    expect(bt.provenance.dataSource).toBe('INSUFFICIENT_SAMPLE');
    expect(bt.metrics.totalTrades).toBe(0);
    expect(bt.trades).toEqual([]);

    const exp = runStrategyResearchExperiment(noBarsParams);
    expect(exp.provenance.dataSource).toBe('INSUFFICIENT_SAMPLE');
    expect(exp.promotionReadiness.eligible).toBe(false);
  });

  it('produces identical deterministic equity curve & metrics for identical inputs', () => {
    const a = runDeterministicBacktest(baseParams);
    const b = runDeterministicBacktest(baseParams);

    expect(a.equityCurve).toEqual(b.equityCurve);
    expect(a.metrics).toEqual(b.metrics);
    expect(a.walkForward).toEqual(b.walkForward);
    expect(a.trades).toEqual(b.trades);
  });

  it('strictly reduces final equity when fees or slippage increase', () => {
    const lowCost = runDeterministicBacktest({
      ...baseParams,
      feeBps: 1.0,
      slippageBps: 0.5,
    });
    const highCost = runDeterministicBacktest({
      ...baseParams,
      feeBps: 15.0,
      slippageBps: 12.0,
    });

    expect(highCost.metrics.finalEquity).toBeLessThan(lowCost.metrics.finalEquity);
    expect(highCost.metrics.grossFeesUsd).toBeGreaterThan(lowCost.metrics.grossFeesUsd);
    expect(highCost.metrics.slippageCostUsd).toBeGreaterThan(lowCost.metrics.slippageCostUsd);
  });

  it('maintains exact walk-forward split and curve length invariants', () => {
    const res = runDeterministicBacktest({ ...baseParams, lookbackDays: 100 });
    expect(res.equityCurve.length).toBe(101);
    expect(res.walkForward.inSampleDays + res.walkForward.outOfSampleDays).toBe(100);
    expect(res.equityCurve.filter((p) => p.phase === 'OOS').length).toBe(
      res.walkForward.outOfSampleDays
    );

    const customSplit = runDeterministicBacktest({
      ...baseParams,
      lookbackDays: 100,
      walkForwardSplitPct: 60,
    });
    expect(customSplit.walkForward.splitPct).toBe(60);
    expect(customSplit.walkForward.inSampleDays).toBe(60);
    expect(customSplit.walkForward.outOfSampleDays).toBe(40);
  });

  it('orders Monte Carlo return percentiles monotonically and bounds ruin probability', () => {
    const bt = runDeterministicBacktest(baseParams);
    const mc = runMonteCarloResampling(bt.dailyReturns, 90, 500, 12345);

    expect(mc.p05ReturnPct).toBeLessThanOrEqual(mc.p25ReturnPct);
    expect(mc.p25ReturnPct).toBeLessThanOrEqual(mc.p50ReturnPct);
    expect(mc.p50ReturnPct).toBeLessThanOrEqual(mc.p75ReturnPct);
    expect(mc.p75ReturnPct).toBeLessThanOrEqual(mc.p95ReturnPct);
    expect(mc.ruinProbabilityPct).toBeGreaterThanOrEqual(0);
    expect(mc.ruinProbabilityPct).toBeLessThanOrEqual(100);
    expect(mc.histogram.length).toBe(8);
  });

  it('builds a complete 5x5 parameter sensitivity grid with extended profit factor metrics', () => {
    const grid = runParameterSensitivitySweep(baseParams);
    expect(grid.stopLosses.length).toBe(5);
    expect(grid.takeProfits.length).toBe(5);
    expect(grid.cells.length).toBe(25);
    expect(grid.cells[0].profitFactor).toBeGreaterThanOrEqual(0);
  });

  it('enforces institutional promotion readiness gate cleanly', () => {
    const passGate = evaluatePromotionReadiness({
      sharpeRatio: 2.1,
      outOfSampleSharpe: 1.65,
      maxDrawdownPct: 7.5,
      totalTrades: 140,
      ruinProbabilityPct: 0.4,
      oosRetentionRatio: 0.78,
    });
    expect(passGate.eligible).toBe(true);

    const failGate = evaluatePromotionReadiness({
      sharpeRatio: 1.9,
      outOfSampleSharpe: 0.35,
      maxDrawdownPct: 24.5,
      totalTrades: 18,
      ruinProbabilityPct: 12.0,
      oosRetentionRatio: 0.18,
    });
    expect(failGate.eligible).toBe(false);
    expect(failGate.checks.filter((c) => !c.passed).length).toBe(5);
  });

  it('assembles a complete strategy research experiment bundle with simulated trades, analytics, comparison, and CSV exports', () => {
    const exp = runStrategyResearchExperiment(baseParams);
    expect(exp.experimentId.startsWith('EXP-')).toBe(true);
    expect(exp.sensitivityGrid.cells.length).toBe(25);
    expect(exp.monteCarlo.iterations).toBe(1000);
    expect(exp.promotionReadiness.checks.length).toBe(6);
    expect((exp.trades ?? []).length).toBeGreaterThan(0);

    const analytics = computeBacktestAnalytics(exp);
    expect(analytics.rollingSeries.length).toBe(exp.equityCurve.length);
    expect(analytics.monthlyReturns.length).toBeGreaterThan(0);
    expect(analytics.phaseSplit.isTrades + analytics.phaseSplit.oosTrades).toBe(
      (exp.trades ?? []).length
    );

    const altExp = runStrategyResearchExperiment({
      ...baseParams,
      feeBps: 12.0,
      slippageBps: 8.0,
    });
    const cmp = compareBacktestExperiments(exp, altExp);
    expect(cmp.deltas.costDragUsd).toBeGreaterThan(0);
    expect(cmp.alignedCurve.length).toBe(exp.equityCurve.length);

    const tradesCsv = formatBacktestTradesCsv(exp.trades ?? []);
    expect(tradesCsv.split('\n')[0]).toContain('tradeId,phase,barIndex');
    const curveCsv = formatEquityCurveCsv(exp.equityCurve);
    expect(curveCsv.split('\n')[0]).toContain('day,date,phase,equity');
  });
});

