// Division 02 — Research & Discovery (Canonical Facade)
// Owns: Hypotheses, Backtester, Walk-Forward, Monte Carlo, CSCV/Deflated Sharpe Validation.

export * from '../../../src/domain/strategyBacktester.ts';
export {
  computeEffectiveScale,
  computeEmaSeries,
  computeGarch11Volatility,
  computeKaufmanEfficiencyRatio,
  computeRsi14,
  computeVelocityZScore,
  evaluateRegimeHmmFilter,
  type HmmFilterResult,
  type HmmVolRegimeBucket,
} from '../../../src/domain/quantAnalytics.ts';

export * from '../../../src/domain/qrlResearchEngine.ts';

export const DIVISION_ID = '02_RESEARCH_DISCOVERY' as const;
