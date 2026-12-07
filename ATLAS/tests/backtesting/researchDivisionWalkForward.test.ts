import { describe, expect, it } from 'vitest';
import {
  DIVISION_ID as RESEARCH_DIVISION_ID,
  runStrategyResearchExperiment,
} from '../../divisions/research_discovery/index.ts';

describe('Division 02 (Research & Discovery): Causal Backtest & Promotion Gates', () => {
  it('exposes Division 02 deterministic backtester & walk-forward evaluation', () => {
    expect(RESEARCH_DIVISION_ID).toBe('02_RESEARCH_DISCOVERY');
    const exp = runStrategyResearchExperiment({
      strategyId: 'STRAT-LIQ-SWEEP-POC',
      strategyName: 'Liquidity Sweep Rolling POC',
      strategyType: 'MOMENTUM',
      asset: 'BTC/USD',
      spotPrice: 88_640,
      initialCapital: 100_000,
      lookbackDays: 90,
      stopLossBps: 45,
      takeProfitBps: 90,
      maxLeverage: 2,
      kellyMultiplier: 0.25,
      feeBps: 5,
      slippageBps: 2,
      forceSynthetic: true,
    });
    expect(exp.params.initialCapital).toBe(100_000);
    expect(exp.equityCurve.length).toBeGreaterThan(10);
    expect(exp.promotionReadiness.checks.length).toBeGreaterThan(0);
    expect(exp.provenance.lookAheadGuardVerified).toBe(true);
  });
});
