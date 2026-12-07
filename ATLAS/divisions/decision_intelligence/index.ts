// Division 06 — Decision Intelligence (Canonical Facade)
// Owns: Adaptive Arbitration, CIEE 4-Way Utility & Dossier, Total Market Intelligence, TradeDecisionV1 Builder.

export {
  evaluateAdaptiveArbitration,
  evaluateConceptRegistry,
  type AdaptiveArbitrationDecision,
  type ConceptEvaluation,
  type ConceptLifecycleStage,
  type HypothesisScore,
} from '../../../src/domain/adaptiveIntelligence.ts';
export * from '../../../src/domain/ciee/decisionLifecycle.ts';
export * from '../../../src/domain/ciee/dossierBuilder.ts';
export * from '../../../src/domain/totalMarketIntelligence.ts';
export {
  buildMarketSnapshotRef,
  buildTradeDecisionV1,
  canonicalJsonStringify,
  canonicalPayloadDigest,
  domainEvidenceToV1,
  replayDecisionCorrelationChain,
  type DecisionReplayReport,
  type DecisionRiskStatus,
  type TradeDecisionV1,
  type TradeDirection,
  type TradeEconomicsV1,
} from '../../../src/domain/contracts.ts';
export { arbitrationToIntelligenceResult } from '../../intelligence/contracts/intelligenceResult.ts';

export const DIVISION_ID = '06_DECISION_INTELLIGENCE' as const;
