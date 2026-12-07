// ATLAS Intelligence — Feature Store & Causal Indicators
// Enforces causal point-in-time evaluation and PSI/KS feature drift monitoring.

export {
  INITIAL_FEATURE_DRIFT,
  computeKaufmanEfficiencyRatio,
  computeGarch11Volatility,
  computeVelocityZScore,
  evaluateRegimeHmmFilter,
  type FeatureDriftMetric,
} from '../../../src/domain/quantAnalytics.ts';
export { labelForwardExcursion } from '../../../src/domain/excursionLabeler.ts';
export {
  loadHistoricalDatasets,
  saveHistoricalDatasets,
  summarizeHistoricalDatasets,
} from '../../../src/lib/historicalDataStore.ts';
