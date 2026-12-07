// Division 03 — Relationship Intelligence (Canonical Facade)
// Owns: Cross-market correlations, lead-lag signals, session-to-session statistical relations.

export {
  computeIntermarketSignals,
  type IntermarketPairSignal,
  type IntermarketSummary,
} from '../../../src/domain/adaptiveIntelligence.ts';
export {
  type SoiSessionRelationStat,
  type SoiSessionRelationType,
} from '../../../src/domain/soiContracts.ts';
export {
  type KnowledgeGraphEdge,
  type RelationshipValidationStatus,
} from '../../intelligence/knowledge_graph/knowledgeGraph.ts';

export const DIVISION_ID = '03_RELATIONSHIP_INTELLIGENCE' as const;
