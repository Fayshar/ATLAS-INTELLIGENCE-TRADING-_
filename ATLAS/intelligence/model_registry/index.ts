// ATLAS Intelligence — Model Registry & Concept Validation Versioning
export * from '../../../src/server/services/quantIntelService.ts';
export {
  CANONICAL_PIPELINE_STAGES,
  ATLAS_DIVISION_REGISTRY,
} from '../../core/orchestrator/centralOrchestrator.ts';
export {
  evaluateConceptRegistry,
  computeEmpiricalConceptPosteriors,
  computeEmpiricalCalibrationLedger,
  deriveConceptOutcomesFromExcursions,
  type ConceptEvaluation,
  type ConceptLifecycleStage,
  type ConceptCalibrationStatus,
  type ConceptOutcomeRecord,
  type EmpiricalConceptPosterior,
  type CalibrationLedgerSummary,
} from '../../../src/domain/adaptiveIntelligence.ts';
export {
  compareCandidateVsChampion,
  computeEmpiricalFeatureDrift,
  type IsolatedCandidateModelRecord,
  type CandidateVsChampionComparison,
} from '../../../src/domain/quantAnalytics.ts';
