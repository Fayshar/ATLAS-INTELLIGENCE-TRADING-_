// Pure Domain Layer — ATLAS–Gemini Collaborative Research Intelligence Port & Contracts
// Implements ATLAS-GEMINI-ARCH-001 v1.0 Hexagonal Domain Port:
//   - All Gemini outputs carry literal `advisoryOnly: true` and are structurally incompatible
//     with TradeIntent, OrderCommand, or signed RiskGrant execution types.
//   - Arm A (Deterministic Baseline) / Arm B (Gemini Research) / Arm C (Gemini + Adversarial Critic)
//     benchmark contracts and Deflated Sharpe Ratio (DSR) / PBO trial tracking.
// Zero I/O, Zero process.env, Zero @google/genai imports.

export type GeminiCapability =
  | 'MACRO_PROVENANCE_SYNTHESIS'
  | 'MULTIMODAL_STRUCTURE_AUDIT'
  | 'HYPOTHESIS_FORMULATION'
  | 'ADVERSARIAL_CRITIQUE'
  | 'CIEE_DOSSIER_NARRATIVE'
  | 'SMS_DRIFT_TRIAGE';

export type GeminiEnvelopeStatus = 'VALID' | 'SCHEMA_REJECTED' | 'UNAVAILABLE';

export interface GeminiTokenUsageMetrics {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface GeminiResearchRequest<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  requestId: string;
  capability: GeminiCapability;
  symbol: string;
  timeframe: string;
  asOfUtc: string;
  asOfEat: string;
  datasetManifestId: string;
  inputHash: string;
  promptHash: string;
  correlationId: string;
  payload: TPayload;
}

/**
 * Compile-time safety boundary:
 * Notice the `advisoryOnly: true` discriminant and total absence of order side, quantity,
 * broker account IDs, or execution risk grants. Downstream execution & risk layers cannot accept this type.
 */
export interface GeminiResearchEnvelope<TResult = unknown> {
  envelopeId: string;
  requestId: string;
  capability: GeminiCapability;
  symbol: string;
  timeframe: string;
  asOfUtc: string;
  asOfEat: string;
  status: GeminiEnvelopeStatus;
  advisoryOnly: true;
  model: string;
  provider: 'google-genai' | 'atlas-fail-closed-unavailable';
  promptHash: string;
  inputHash: string;
  datasetManifestId: string;
  latencyMs: number;
  tokenUsage: GeminiTokenUsageMetrics | null;
  validationErrors: string[];
  fallbackNote: string | null;
  data: TResult | null;
}

export interface MacroProvenanceSynthesisResult {
  macroRegimeSummary: string;
  dominantDrivers: string[];
  conflictingSignals: string[];
  uncertaintyNote: string;
  groundedCitationIds: string[];
  observedAsOfUtc: string;
}

export interface MultimodalStructureAuditResult {
  structuralNarrative: string;
  keyLiquidityZones: string[];
  invalidationWarnings: string[];
  trapRiskAssessment: string;
  observedAsOfUtc: string;
}

export interface HypothesisFormulationResult {
  hypothesisId: string;
  title: string;
  proposedFamily: 'micro_harvest' | 'long_term_hold' | 'STAT_ARB' | 'MEAN_REVERSION' | 'MOMENTUM';
  mechanismExplanation: string;
  falsifiableAssumptions: string[];
  requiredEvidenceFields: string[];
  recommendedBacktestLookbackDays: number;
  recommendedStopLossBps: number;
  recommendedTakeProfitBps: number;
  observedAsOfUtc: string;
}

export interface AdversarialCritiqueResult {
  critiqueVerdict: 'SURVIVES_CRITIQUE' | 'NEEDS_REVISION' | 'REJECT_OVERFIT';
  overfittingRisks: string[];
  lookAheadOrLeakageChecks: string[];
  regimeFailureModes: string[];
  mitigationAdjustments: string[];
  observedAsOfUtc: string;
}

export interface CieeDossierNarrativeResult {
  executiveBrief: string;
  conceptAlignmentSummary: string;
  abstentionOrCautionTriggers: string[];
  operatorChecklist: string[];
  observedAsOfUtc: string;
}

export interface SmsDriftTriageResult {
  triageSeverity: 'STABLE' | 'WATCH' | 'RECALIBRATE';
  suspectedDecayCause: string;
  psiAndCalibratedDiagnostics: string[];
  recommendedValidationExperiment: string;
  observedAsOfUtc: string;
}

export type ResearchArmId = 'ARM_A_BASELINE' | 'ARM_B_GEMINI_RESEARCH' | 'ARM_C_GEMINI_CRITIC';

export interface ResearchExperimentArmRecord {
  experimentId: string;
  armId: ResearchArmId;
  symbol: string;
  hypothesisTitle: string;
  strategyFamily: string;
  status: 'PROPOSED' | 'VALIDATED' | 'REJECTED';
  trialCountN: number;
  sharpeOos: number;
  deflatedSharpeRatio: number;
  pboEstimatePct: number;
  brierScore: number;
  maxDrawdownPct: number;
  netReturnAfterCostsBps: number;
  critiqueVerdict?: AdversarialCritiqueResult['critiqueVerdict'];
  datasetManifestId: string;
  manifestSha256: string;
  promptHash?: string;
  inputHash?: string;
  createdAtUtc: string;
  createdAtEat: string;
}

export interface GeminiTelemetrySummary {
  integrationEnabled: boolean;
  configured: boolean;
  model: string;
  circuitState: 'CLOSED' | 'OPEN_COOLDOWN';
  circuitFailuresConsecutive: number;
  requestsPerMinuteLimit: number;
  maxPromptTokensCap: number;
  totalCalls: number;
  validCalls: number;
  schemaRejectedCalls: number;
  unavailableCalls: number;
  cumulativeTokens: number;
  cumulativeTrialsTracked: number;
  avgLatencyMs: number;
  lastCallAtUtc: string | null;
  lastCapability: GeminiCapability | null;
  lastStatus: GeminiEnvelopeStatus | null;
}

export interface IntelligenceGatewayPort {
  executeResearch<TResult>(
    request: GeminiResearchRequest,
    options?: { allowLiveProvider?: boolean }
  ): Promise<GeminiResearchEnvelope<TResult>>;
  getTelemetry(): GeminiTelemetrySummary;
}

/**
 * Computes an analytical Deflated Sharpe Ratio (DSR) adjustment penalizing multiple-testing
 * trial inflation `trialCountN` per Bailey & Lopez de Prado (2014).
 */
export function computeDeflatedSharpeRatio(
  observedSharpe: number,
  trialCountN: number,
  numObservations: number = 252
): number {
  const nTrials = Math.max(1, Math.round(trialCountN));
  const obs = Math.max(10, Math.round(numObservations));
  const eulerGamma = 0.5772156649;
  const expectedMaxNoiseSharpe =
    nTrials > 1
      ? Math.sqrt(2 * Math.log(nTrials)) -
        (Math.log(Math.log(nTrials)) + Math.log(4 * Math.PI) - 2 * eulerGamma) /
          (2 * Math.sqrt(2 * Math.log(nTrials)))
      : 0;
  // Cross-trial annualized Sharpe dispersion benchmark (~0.65) scales E[max(SR_0)] in Sharpe units
  const srZeroThreshold = expectedMaxNoiseSharpe * 0.65;
  const seSharpe = Math.sqrt((1 + 0.5 * observedSharpe * observedSharpe) / obs);
  const z = (observedSharpe - srZeroThreshold) / Math.max(1e-6, seSharpe);
  const prob = 1 / (1 + Math.exp(-1.702 * z));
  return Number(Math.max(0, Math.min(1, prob)).toFixed(4));
}

export function estimateProbabilityOfBacktestOverfittingPct(
  isSharpe: number,
  oosSharpe: number,
  trialCountN: number
): number {
  if (isSharpe <= 0) return 50;
  const degradation = Math.max(0, 1 - oosSharpe / Math.max(0.05, isSharpe));
  const multiTrialPenalty = Math.min(35, Math.log2(Math.max(1, trialCountN)) * 6.5);
  return Number(Math.max(2, Math.min(98, degradation * 62 + multiTrialPenalty)).toFixed(2));
}
