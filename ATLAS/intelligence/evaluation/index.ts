// ATLAS Intelligence — Model Evaluation, Calibration & Replay Verification
export * from '../contracts/intelligenceResult.ts';
export {
  evaluateCalibrationGate,
  type CalibrationAssessment,
} from '../../../src/domain/mccTelemetry.ts';
export {
  runHistoricalCausalBacktest,
  runDeterministicBacktest,
  runMonteCarloResampling,
  evaluatePromotionReadiness,
  runStrategyResearchExperiment,
} from '../../../src/domain/strategyBacktester.ts';
export {
  replayDecisionCorrelationChain,
  type DecisionReplayReport,
} from '../../../src/domain/contracts.ts';
export * from '../../../src/domain/productionValidation.ts';
