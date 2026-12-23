// Pure Domain Layer — CNM (Core Neutral Matrix) Versioned Data Contracts & XMIE-Derived Types
// Implements:
//   - ATLAS CNM-EADI-XMIE Structural Intelligence Integration Programme (8 CNM Contracts, EADI-01..08, XMIE-01..10)
//   - ATLAS Existing Intelligence Architecture Enhancement Directive v1.0 (11 Data Contracts, XM-001..XM-110 Crosswalk)
//
// Strictly Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Governance Hard-Locks:
//   - ATLAS_LIVE_TRADING_ENABLED=false remains hard-locked.
//   - Risk Guardian retains exclusive capital-authorization authority.
//   - CNM, EADI, XMIE enhancements, and MSM CANNOT authorize capital or execute orders.
//   - Reconstruction proposals NEVER auto-modify production models or governance.

export const CNM_SCHEMA_VERSION = '1.0.0' as const;
export const CNM_SUBSYSTEM_ID = 'ATLAS-CNM-CORE' as const;

// ---------------------------------------------------------------------------
// 1. Safe Operating Modes & Non-Negotiable Governance Hard-Locks
// ---------------------------------------------------------------------------

export type CnmOperatingMode = 'RESEARCH' | 'REPLAY' | 'SHADOW' | 'PAPER' | 'DEMO';

export interface CnmGovernanceHardLocks {
  readonly liveTradingEnabled: false;
  readonly lockLabel: 'ATLAS_LIVE_TRADING_ENABLED=false';
  readonly riskGuardianExclusiveAuthority: true;
  readonly cnmCanAuthorizeCapital: false;
  readonly eadiCanAuthorizeCapital: false;
  readonly xmieCanAuthorizeCapital: false;
  readonly msmCanAuthorizeCapital: false;
  readonly decisionIntelCanAuthorizeCapital: false;
  readonly autoModifyProductionModels: false;
  readonly autoPromoteResearchToLive: false;
  readonly bypassKillSwitch: false;
  readonly failClosedOnUnavailable: true;
  readonly permittedModes: readonly CnmOperatingMode[];
}

export const CNM_HARD_LOCKS: CnmGovernanceHardLocks = {
  liveTradingEnabled: false,
  lockLabel: 'ATLAS_LIVE_TRADING_ENABLED=false',
  riskGuardianExclusiveAuthority: true,
  cnmCanAuthorizeCapital: false,
  eadiCanAuthorizeCapital: false,
  xmieCanAuthorizeCapital: false,
  msmCanAuthorizeCapital: false,
  decisionIntelCanAuthorizeCapital: false,
  autoModifyProductionModels: false,
  autoPromoteResearchToLive: false,
  bypassKillSwitch: false,
  failClosedOnUnavailable: true,
  permittedModes: ['RESEARCH', 'REPLAY', 'SHADOW', 'PAPER', 'DEMO'],
};

// ---------------------------------------------------------------------------
// 2. Validation Doctrine Thresholds (Shared by Both Specifications)
// ---------------------------------------------------------------------------

export const VALIDATION_DOCTRINE_THRESHOLDS = {
  minIndependentOosObservations: 30,
  maxExpectedCalibrationError: 0.05,
  psiNominalMax: 0.10,
  psiWatchMax: 0.25,
  minDeflatedSharpeRatio: 0.95,
  wilsonConfidenceZ95: 1.95996398454,
  martingaleProhibited: true,
} as const;

export type ValidationGateStatus =
  | 'VALIDATED'
  | 'UNVERIFIED'
  | 'WATCH'
  | 'QUARANTINED'
  | 'REJECTED';

export type PsiBucket = 'NOMINAL' | 'WATCH' | 'QUARANTINE';

// ---------------------------------------------------------------------------
// 3. Epistemic Distinction & Provenance Envelope
// ---------------------------------------------------------------------------

/**
 * CNM must never silently convert an inference, hypothesis, or reconstruction
 * into an established raw observation or validated fact.
 */
export type CnmEpistemicKind =
  | 'RAW_OBSERVATION'
  | 'DERIVED_FEATURE'
  | 'OBSERVED_RELATIONSHIP'
  | 'INFERRED_RELATIONSHIP'
  | 'HYPOTHESIS'
  | 'VALIDATED_FINDING'
  | 'RECONSTRUCTED_STRUCTURE';

export type CnmRepresentationForm =
  | 'MATRIX'
  | 'TENSOR'
  | 'GRAPH'
  | 'TEMPORAL_GRAPH'
  | 'FEATURE_VECTOR'
  | 'EVENT_STRUCTURE'
  | 'HIERARCHY';

export type CnmValidationStatus =
  | 'VALID'
  | 'DEGRADED'
  | 'INVALID'
  | 'UNVERIFIED'
  | 'STALE'
  | 'QUARANTINED';

export type CnmAvailabilityStatus = 'AVAILABLE' | 'DEGRADED' | 'UNAVAILABLE';

export interface CnmArtifactProvenance {
  artifactId: string;
  sourceId: string;
  sourceTimestampIso: string;
  processingTimestampIso: string;
  historicalAvailabilityTimestampIso: string;
  instrument: string;
  venue: string;
  timeframe: string;
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  structuralVersion: string;
  epistemicKind: CnmEpistemicKind;
  featureLineage: string[];
  confidence: number; // [0, 1]
  uncertainty: number; // [0, 1]
  validationStatus: CnmValidationStatus;
  contentHash: string;
}

// ---------------------------------------------------------------------------
// 4. The 8 Required CNM Versioned Data Contracts (Doc 1 Sec 6.1)
// ---------------------------------------------------------------------------

export interface CnmDimensionVector {
  dimension:
    | 'PRICE'
    | 'LIQUIDITY'
    | 'ORDER_FLOW'
    | 'VOLATILITY'
    | 'PARTICIPANT_BEHAVIOUR'
    | 'TEMPORAL'
    | 'CROSS_MARKET'
    | 'EVENT';
  values: Record<string, number | string | boolean | null>;
  epistemicKind: CnmEpistemicKind;
  sourceRef: string;
  uncertainty: number;
}

export interface StructuralRepresentation {
  contractType: 'StructuralRepresentation';
  provenance: CnmArtifactProvenance;
  operatingMode: CnmOperatingMode;
  forms: CnmRepresentationForm[];
  dimensions: CnmDimensionVector[];
  featureVector: number[];
  featureNames: string[];
  matrix2d?: number[][];
  eventNodes: Array<{
    eventId: string;
    label: string;
    timestampIso: string;
    category: string;
    epistemicKind: CnmEpistemicKind;
  }>;
  metadata: Record<string, string | number | boolean | null>;
}

export interface DecompositionNode {
  nodeId: string;
  parentId: string | null;
  level: number;
  label: string;
  dimension: CnmDimensionVector['dimension'];
  boundaryNote: string;
  metricSummary: Record<string, number | string | boolean | null>;
  epistemicKind: CnmEpistemicKind;
  childIds: string[];
  stoppedReason: 'MAX_DEPTH' | 'ATOMIC_COMPONENT' | 'INSUFFICIENT_EVIDENCE' | null;
}

export interface DecompositionResult {
  contractType: 'DecompositionResult';
  provenance: CnmArtifactProvenance;
  rootNodeId: string;
  maxDepthReached: number;
  stoppingCondition: string;
  nodes: DecompositionNode[];
  parentChildEdges: Array<{ parentId: string; childId: string }>;
  constituentCount: number;
}

export type CnmRelationshipKind =
  | 'DIRECT'
  | 'INDIRECT'
  | 'CONDITIONAL'
  | 'NONLINEAR'
  | 'TEMPORAL';

export interface CnmRelationshipEdge {
  relationshipId: string;
  sourceVar: string;
  targetVar: string;
  kind: CnmRelationshipKind;
  pearsonCorr: number; // [-1, 1]
  spearmanRankCorr: number; // [-1, 1] nonlinear monotonic proxy
  nonlinearityGap: number; // |spearman - pearson|
  strength: number; // [0, 1]
  lagBars: number;
  sampleSize: number;
  stabilityScore: number; // [0, 1]
  changeDetected: boolean;
  conditionalRegime?: string;
  epistemicKind: 'OBSERVED_RELATIONSHIP' | 'INFERRED_RELATIONSHIP';
  correlationOnly: true; // Explicit guard: never silently assert causation
  causationDisclaimer: string;
}

export interface RelationshipMap {
  contractType: 'RelationshipMap';
  provenance: CnmArtifactProvenance;
  edges: CnmRelationshipEdge[];
  stableCount: number;
  changedCount: number;
  nonlinearCount: number;
  temporalCount: number;
  globalCausationGuardNote: string;
}

export interface CnmDependencyNode {
  id: string;
  domain: string;
  upstreamIds: string[];
  downstreamIds: string[];
  criticalityScore: number; // [0, 1]
  propagationSensitivity: number; // [0, 1]
}

export interface DependencyGraph {
  contractType: 'DependencyGraph';
  provenance: CnmArtifactProvenance;
  nodes: CnmDependencyNode[];
  edges: Array<{
    fromId: string;
    toId: string;
    weight: number;
    kind: 'STRUCTURAL' | 'DATA_FLOW' | 'REGIME_CONDITION' | 'EVIDENCE';
  }>;
  hasCircularDependencies: boolean;
  circularCycles: string[][];
  criticalNodeIds: string[];
  propagationEstimates: Record<string, number>;
}

export interface TemporalStateEntry {
  stateId: string;
  timestampIso: string;
  availableAtIso: string;
  regime: string;
  structuralVector: number[];
  volatilityPct: number;
  liquidityScore: number;
  dominantDriver: string;
  epistemicKind: CnmEpistemicKind;
}

export interface TemporalTransitionEvent {
  transitionId: string;
  fromStateId: string;
  toStateId: string;
  fromRegime: string;
  toRegime: string;
  transitionAtIso: string;
  structuralShiftDistance: number;
  persistenceBars: number;
}

export interface TemporalStructure {
  contractType: 'TemporalStructure';
  provenance: CnmArtifactProvenance;
  asOfTimestampIso: string;
  pointInTimeStrict: true;
  excludedFutureRecordsCount: number;
  history: TemporalStateEntry[];
  transitions: TemporalTransitionEvent[];
  relationshipPersistenceScore: number; // [0, 1]
  evolutionDirection: 'STABILIZING' | 'DRIFTING' | 'TRANSITIONING' | 'DISCONTINUOUS';
}

export interface StructuralSimilarityMatch {
  memoryRecordId: string;
  episodeId: string;
  timestampIso: string;
  availableAtIso: string;
  similarityScore: number; // [0, 1]
  regime: string;
  outcomeSummary: string;
  outcomeDirection: 'CONTINUATION' | 'REVERSAL' | 'RANGE' | 'ADVERSE' | 'UNRESOLVED';
  isSameEpisodeDuplicate: boolean;
  effectiveWeight: number; // Decayed & episode-adjusted weight
  adverseRecordPreserved: boolean;
}

export interface StructuralSimilarityResult {
  contractType: 'StructuralSimilarityResult';
  provenance: CnmArtifactProvenance;
  asOfTimestampIso: string;
  queryVector: number[];
  matches: StructuralSimilarityMatch[];
  independentEpisodeCount: number;
  excludedOverlappingWindows: number;
  excludedFutureRecords: number;
  caveat: string;
}

export interface ReconstructionProposal {
  contractType: 'ReconstructionProposal';
  provenance: CnmArtifactProvenance;
  targetStructureId: string;
  missingComponents: string[];
  reassembledComponents: string[];
  alternativeHypotheses: Array<{
    hypothesisId: string;
    description: string;
    expectedFitScore: number;
    uncertainty: number;
    epistemicKind: 'HYPOTHESIS' | 'RECONSTRUCTED_STRUCTURE';
  }>;
  proposedImprovements: string[];
  reconstructionUncertainty: number; // [0, 1]
  requiresHumanApproval: true;
  autoApplied: false;
  governanceNote: string;
}

export interface ValidationIssue {
  code: string;
  severity: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  field: string;
  message: string;
}

export interface StructuralValidationReport {
  contractType: 'StructuralValidationReport';
  provenance: CnmArtifactProvenance;
  targetArtifactId: string;
  targetContractType: string;
  isValid: boolean;
  schemaCompatible: boolean;
  provenanceIntegrityValid: boolean;
  pointInTimeIntegrityValid: boolean;
  governanceLocksIntact: boolean;
  epistemicSeparationValid: boolean;
  issues: ValidationIssue[];
  overallScore: number; // [0, 100]
}

// ---------------------------------------------------------------------------
// 5. Doc 2 Section 9 — 11 Typed & Versioned Enhancement Data Contracts
// ---------------------------------------------------------------------------

export interface MarketStructureObservation {
  contractType: 'MarketStructureObservation';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  observationId: string;
  instrument: string;
  venue: string;
  timeframe: string;
  observedAtIso: string;
  availableAtIso: string;
  freshnessMs: number;
  dataQualityScore: number;
  provenance: string;
  epistemicKind: 'RAW_OBSERVATION' | 'DERIVED_FEATURE';
  metrics: Record<string, number | string | boolean | null>;
}

export interface MarketStructureContext {
  contractType: 'MarketStructureContext';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  contextId: string;
  instrument: string;
  timeframe: string;
  asOfIso: string;
  regime: string;
  liquidityStress: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  flowBias: 'ACCUMULATION_LIKE' | 'DISTRIBUTION_LIKE' | 'BALANCED' | 'INDETERMINATE';
  anomalyActive: boolean;
  crossMarketAlignment: 'ALIGNED' | 'DIVERGENT' | 'MIXED' | 'INSUFFICIENT_DATA';
  uncertainty: number;
  cnmAvailability: CnmAvailabilityStatus;
}

export interface MarketRelationship {
  contractType: 'MarketRelationship';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  edge: CnmRelationshipEdge;
  instrument: string;
  timeframe: string;
  observedAtIso: string;
}

export interface MarketBehaviour {
  contractType: 'MarketBehaviour';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  behaviourId: string;
  instrument: string;
  asOfIso: string;
  aggressiveActivityRatio: number; // [0, 1]
  passiveAbsorptionScore: number; // [0, 1]
  liquidityProvisionScore: number; // [0, 1]
  liquidityWithdrawalScore: number; // [0, 1]
  orderFlowConcentration: number; // [0, 1]
  distributionHypothesisScore: number; // [0, 1]
  accumulationHypothesisScore: number; // [0, 1]
  epistemicKind: 'HYPOTHESIS';
  identityDisclaimer: 'Probabilistic market-behaviour hypothesis only; participant identity/intent cannot be established from market data alone.';
}

export interface MarketRegimeRecord {
  contractType: 'MarketRegimeRecord';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  regimeId: string;
  instrument: string;
  asOfIso: string;
  currentRegime: string;
  previousRegime: string;
  transitionProbability: number; // [0, 1]
  persistenceScore: number; // [0, 1]
  instabilityScore: number; // [0, 1]
  volatilityLiquidityInteraction: 'BENIGN' | 'COMPRESSED' | 'STRESS_AMPLIFYING' | 'DISLOCATED';
  regimeAnomalyDetected: boolean;
  uncertainty: number;
  lagNotice: string;
}

export interface HistoricalAnalogy {
  contractType: 'HistoricalAnalogy';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  match: StructuralSimilarityMatch;
  provenance: string;
  reliabilityNote: string;
}

export interface MarketMemoryRecord {
  contractType: 'MarketMemoryRecord';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  memoryRecordId: string;
  episodeId: string;
  instrument: string;
  venue: string;
  timeframe: string;
  observedAtIso: string;
  availableAtIso: string;
  structuralVector: number[];
  featureNames: string[];
  regime: string;
  liquidityCondition: string;
  volatilityPct: number;
  spreadBps: number;
  orderFlowSummary: string;
  crossMarketSummary: string;
  eventSequence: string[];
  relationshipsSummary: string[];
  behavioursSummary: string[];
  historicalOutcome: {
    resolved: boolean;
    direction: 'CONTINUATION' | 'REVERSAL' | 'RANGE' | 'ADVERSE' | 'UNRESOLVED';
    forwardReturnBps: number | null;
    maxAdverseExcursionBps: number | null;
    outcomeTimestampIso: string | null;
  };
  previousForecast?: {
    predictedDirection: 'UP' | 'DOWN' | 'NEUTRAL';
    predictedProbability: number;
    wasCorrect: boolean | null;
    modelVersion: string;
  };
  contradictoryEvidence: string[];
  adverseRecord: boolean; // Never erased by consolidation/decay
  modelVersion: string;
  provenanceHash: string;
  confidence: number;
  uncertainty: number;
  decayWeight: number; // (0, 1] reduces stale relevance without deletion
}

export interface PredictiveContext {
  contractType: 'PredictiveContext';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  contextId: string;
  instrument: string;
  asOfIso: string;
  regime: string;
  selectedFeatures: string[];
  prunedRedundantFeatures: string[];
  featureStabilityPsi: number;
  continuationProbability: number;
  reversalProbability: number;
  volExpansionProbability: number;
  liquidityDeteriorationProbability: number;
  uncertaintyDecomposition: {
    totalUncertainty: number;
    aleatoricUncertainty: number;
    epistemicUncertainty: number;
    outOfDistributionScore: number;
  };
  predictionIntervalBps: { low: number; high: number; confidencePct: 95 };
  performanceSeparation: 'MODEL_FORECAST_NOT_VALIDATED_PERFORMANCE';
  validationStatus: ValidationGateStatus;
}

export interface ScenarioEvidence {
  contractType: 'ScenarioEvidence';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  scenarioId: string;
  label: string;
  shockDescription: string;
  isSimulatedCounterfactual: true;
  baselineContinuationProb: number;
  scenarioContinuationProb: number;
  deltaProb: number;
  baselineUncertainty: number;
  scenarioUncertainty: number;
  decisionSensitivity: 'LOW' | 'MODERATE' | 'HIGH';
  caveat: string;
}

export interface IntelligenceExplanation {
  contractType: 'IntelligenceExplanation';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  explanationId: string;
  targetId: string;
  asOfIso: string;
  featureAttributions: Array<{
    feature: string;
    contribution: number; // signed
    absSharePct: number;
    sensitivity: number;
  }>;
  attributionIsNotCausation: true;
  stabilityNote: string;
  agreementSummary: {
    cnmView: string;
    xmieView: string;
    eadiView: string;
    agreements: string[];
    disagreements: string[];
    consensusForced: false;
  };
}

export interface IntelligenceValidation {
  contractType: 'IntelligenceValidation';
  schemaVersion: typeof CNM_SCHEMA_VERSION;
  validationId: string;
  asOfIso: string;
  independentOosCount: number;
  ece: number;
  psi: number;
  psiBucket: 'NOMINAL' | 'WATCH' | 'QUARANTINE';
  dsr: number | null;
  wilsonCi95: { lower: number; upper: number; center: number };
  winRatePct: number;
  purgedWalkForwardPassed: boolean;
  cscvPboScore: number | null;
  noMartingaleConfirmed: true;
  status: ValidationGateStatus;
  eligibleDeploymentSizeScalar: number; // 0 when UNVERIFIED/QUARANTINED/REJECTED; never > 1.0
  gateReasons: string[];
}

// ---------------------------------------------------------------------------
// 6. Cross-Engine Telemetry & Pipeline Output Contract
// ---------------------------------------------------------------------------

export interface CnmTelemetryMetrics {
  representationsProcessed: number;
  decompositionOperations: number;
  relationshipDiscoveries: number;
  dependencyChanges: number;
  structuralAnomalies: number;
  reconstructionProposals: number;
  validationFailures: number;
  processingLatencyMs: number;
  dataQualityFailures: number;
  eadiPredictionsGenerated: number;
  eadiFailuresDiagnosed: number;
  xmieStructuresProcessed: number;
  msmRecordsRetained: number;
  msmAnaloguesRetrieved: number;
  regimeTransitionsDetected: number;
  liquidityAnomalies: number;
  contractFailures: number;
  crossEngineDisagreements: number;
  availability: CnmAvailabilityStatus;
}

export interface CnmEngineCrosswalkRecord {
  xmRange: string;
  capabilityDomain: string;
  atlasOwnerModule: string;
  repositoryPath: string;
  classification:
    | 'EXISTING_EFFECTIVE'
    | 'EXISTING_INCOMPLETE'
    | 'MISSING'
    | 'DUPLICATED'
    | 'POORLY_INTEGRATED'
    | 'UNVALIDATED'
    | 'CONFLICTING';
  treatment:
    | 'PRESERVE'
    | 'ENHANCE'
    | 'INTRODUCE'
    | 'EVALUATE_AND_CONSOLIDATE'
    | 'IMPROVE_INTEGRATION'
    | 'ESTABLISH_VALIDATION'
    | 'RESOLVE_SAFELY';
  consumers: string[];
  notes: string;
}

export interface CnmAnalysisInput {
  symbol: string;
  venue: string;
  timeframe: string;
  operatingMode: CnmOperatingMode;
  asOfTimestampIso: string;
  candles: Array<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  spreadBps: number;
  orderBookBids?: Array<{ price: number; size: number }>;
  orderBookAsks?: Array<{ price: number; size: number }>;
  currentRegime?: string;
  previousRegime?: string;
  regimeConfidencePct?: number;
  volatilityAnnualizedPct?: number;
  mcdeDirectionalState?: string;
  mcdeNetPressure?: number;
  mcdeAbsorptionScore?: number;
  smcBias?: string;
  liquiditySweepDetected?: boolean;
  crossMarketAssets?: Array<{
    symbol: string;
    changePct24h: number;
    volatilityPct?: number;
    spreadBps?: number;
    availableAtIso?: string;
  }>;
  macroEventActive?: boolean;
  macroEventCount?: number;
  featureDriftPsi?: number;
  oosObservationsCount?: number;
  oosWinsCount?: number;
  predictionSamples?: Array<{ predictedProb: number; outcome: 0 | 1 }>;
  returnsSeries?: number[];
  memoryRecords?: MarketMemoryRecord[];
  priorRepresentationHash?: string;
  simulateUnavailable?: boolean;
}
