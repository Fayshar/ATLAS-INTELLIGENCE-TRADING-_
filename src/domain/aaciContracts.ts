// Pure Domain Layer — ATLAS-AACI-001 (ATLAS Adaptive Command Intelligence) Contracts
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import type { OperatorRole } from './authSecurity.ts';
import type { MccOperatingMode } from './mccTelemetry.ts';

export const AACI_SCHEMA_VERSION = '1.0.0' as const;

export type AaciEpistemicSourceTag = 'CURRENT' | 'HISTORICAL' | 'ESTIMATED' | 'UNAVAILABLE';

export type AaciContextCategory =
  | 'SYSTEM'
  | 'MARKET'
  | 'INSTRUMENT'
  | 'STRATEGY'
  | 'MATHEMATICAL'
  | 'RISK'
  | 'PORTFOLIO'
  | 'FINANCIAL'
  | 'EXECUTION'
  | 'RESEARCH'
  | 'LIFECYCLE'
  | 'SECURITY';

export type AaciSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export type AaciInterfaceContextState =
  | 'NORMAL'
  | 'ATTENTION'
  | 'CRITICAL'
  | 'INVESTIGATION'
  | 'RECOVERY'
  | 'DEGRADED';

export type AaciDensityMode = 'COMPACT' | 'STANDARD' | 'DETAILED' | 'INVESTIGATION';

export type AaciComponentVerificationStatus =
  | 'PLANNED'
  | 'EXISTS_UNVERIFIED'
  | 'IMPLEMENTED_UNVERIFIED'
  | 'VERIFIED'
  | 'DEPRECATED';

export interface AaciContextSection {
  category: AaciContextCategory;
  sourceTag: AaciEpistemicSourceTag;
  freshnessMs: number | null;
  stale: boolean;
  summary: string;
  metrics: Record<string, string | number | boolean | null>;
}

export interface AaciSourceConflict {
  conflictId: string;
  category: AaciContextCategory;
  sourceA: string;
  sourceB: string;
  description: string;
  severity: AaciSeverity;
}

export interface AaciContextSnapshot {
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  snapshotId: string;
  capturedAtUtc: string;
  capturedAtEat: string;
  operatingMode: MccOperatingMode;
  liveTradingEnabled: false;
  overallHealth: 'NOMINAL' | 'DEGRADED' | 'CRITICAL';
  contextIncomplete: boolean;
  dataStale: boolean;
  sourceConflict: boolean;
  incompleteCategories: AaciContextCategory[];
  staleCategories: AaciContextCategory[];
  conflicts: AaciSourceConflict[];
  sections: Record<AaciContextCategory, AaciContextSection>;
  provenanceHash: string;
}

export interface AaciSituationAssessment {
  situationId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  category: AaciContextCategory;
  title: string;
  severity: AaciSeverity;
  detectedAtUtc: string;
  detectedAtEat: string;
  affectedComponents: string[];
  evidenceRefs: string[];
  confidencePct: number | null;
  uncertaintyNote: string;
  potentialConsequences: string;
  recommendedNextAction: string;
  status: 'ACTIVE' | 'MONITORING' | 'RESOLVED';
  sourceTag: AaciEpistemicSourceTag;
}

export type AaciMonitoredCondition =
  | 'FEED_DEGRADATION'
  | 'STALE_MARKET_DATA'
  | 'SPREAD_ANOMALY'
  | 'LIQUIDITY_DETERIORATION'
  | 'REGIME_TRANSITION'
  | 'VOLATILITY_SHOCK'
  | 'CORRELATION_BREAKDOWN'
  | 'EXPECTANCY_DETERIORATION'
  | 'FEATURE_DRIFT'
  | 'CALIBRATION_DETERIORATION'
  | 'EXPOSURE_CONCENTRATION'
  | 'EXPOSURE_GROWTH'
  | 'DRAWDOWN_APPROACH'
  | 'MARGIN_UTILIZATION'
  | 'BROKER_DISCONNECTION'
  | 'RECONCILIATION_ANOMALY'
  | 'EXECUTION_ERROR_BURST'
  | 'INFRASTRUCTURE_DEGRADATION'
  | 'SECURITY_INCIDENT'
  | 'LIFECYCLE_GATE_VIOLATION';

export interface AaciPredictiveAlert {
  alertId: string;
  fingerprint: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  condition: AaciMonitoredCondition;
  title: string;
  triggeringCondition: string;
  supportingEvidence: string[];
  severity: AaciSeverity;
  confidencePct: number;
  isForecast: boolean;
  kindLabel: 'FORECAST_WARNING' | 'ACTIVE_INCIDENT';
  detectedAtUtc: string;
  detectedAtEat: string;
  lastUpdatedAtUtc: string;
  cooldownUntilUtc: string;
  expiresAtUtc: string;
  escalationCount: number;
  affectedComponents: string[];
  recommendedInvestigation: string;
  resolutionCondition: string;
  status: 'ACTIVE' | 'ESCALATED' | 'ACKNOWLEDGED' | 'RESOLVED' | 'EXPIRED';
}

export type AaciRecommendationClass =
  | 'INFORMATIONAL'
  | 'INVESTIGATION'
  | 'RESEARCH'
  | 'OPERATIONAL'
  | 'CONFIGURATION'
  | 'FINANCIAL'
  | 'RISK'
  | 'TRADING';

export type AaciRecommendationDecisionState =
  | 'PENDING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED';

export interface AaciRecommendation {
  recommendationId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  recommendationClass: AaciRecommendationClass;
  title: string;
  proposedAction: string;
  mappedCommandType: AaciProposalCommandType | null;
  mappedParams: Record<string, unknown>;
  reason: string;
  supportingEvidence: string[];
  expectedBenefit: string;
  potentialDownside: string;
  uncertainty: string;
  confidencePct: number | null;
  confidenceMethodology: string;
  requiredPermissions: string[];
  affectedComponents: string[];
  approvalRequirement: 'NONE' | 'OPERATOR_CONFIRMATION' | 'OWNER_OR_RISK_APPROVAL';
  safetyPriorityScore: number;
  urgencyScore: number;
  materialityScore: number;
  evidenceQualityScore: number;
  compositeRankScore: number;
  createdAtUtc: string;
  createdAtEat: string;
  expiresAtUtc: string;
  verificationCriteria: string;
  decisionState: AaciRecommendationDecisionState;
  decidedBy?: string;
  decidedAtUtc?: string;
  decisionNote?: string;
  linkedCommandId?: string;
}

export type AaciAgentId =
  | 'SYSTEM_HEALTH_AGENT'
  | 'MARKET_INVESTIGATION_AGENT'
  | 'MATHEMATICAL_RESEARCH_AGENT'
  | 'STRATEGY_EVALUATION_AGENT'
  | 'RISK_INVESTIGATION_AGENT'
  | 'FINANCIAL_RECONCILIATION_AGENT'
  | 'BROKER_CONNECTIVITY_AGENT'
  | 'DATA_QUALITY_AGENT'
  | 'SECURITY_MONITORING_AGENT'
  | 'RESEARCH_COORDINATION_AGENT'
  | 'DEPLOYMENT_LIFECYCLE_AGENT'
  | 'LEARNING_MODEL_GOVERNANCE_AGENT';

export type AaciAgentTaskState =
  | 'REQUESTED'
  | 'POLICY_CHECK'
  | 'AUTHORIZED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REQUIRES_OWNER_APPROVAL'
  | 'BLOCKED';

export interface AaciAgentDefinition {
  agentId: AaciAgentId;
  displayName: string;
  purpose: string;
  allowedTools: readonly string[];
  allowedQueries: readonly string[];
  allowedCommands: readonly string[];
  permissionScope: readonly string[];
  dataAccessScope: readonly AaciContextCategory[];
  maxDurationMs: number;
  resourceLimits: { maxQueriesPerTask: number; maxOutputItems: number };
  modelPromptVersion: string;
  outputSchema: string;
  auditRequired: true;
  failurePolicy: 'FAIL_CLOSED_AND_AUDIT';
}

export interface AaciAgentTaskRecord {
  taskId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  agentId: AaciAgentId;
  requestedBy: string;
  requestedRole: OperatorRole;
  objective: string;
  parameters: Record<string, unknown>;
  state: AaciAgentTaskState;
  createdAtUtc: string;
  createdAtEat: string;
  startedAtUtc?: string;
  completedAtUtc?: string;
  durationMs?: number;
  allowedToolsSnapshot: readonly string[];
  structuredOutput: {
    summary: string;
    findings: string[];
    evidenceRefs: string[];
    metrics: Record<string, string | number | boolean | null>;
    recommendedNextAction: string;
    sourceTags: AaciEpistemicSourceTag[];
  } | null;
  errorReason?: string;
  blockedReason?: string;
  auditRef: string;
}

export type AaciProposalCommandType =
  | 'RunDiagnostic'
  | 'PrepareResearchExperiment'
  | 'RunPortfolioStressDrill'
  | 'RequestBrokerReconciliation'
  | 'StepIsolatedReplay'
  | 'TriggerEmergencyHalt'
  | 'ProposeRiskPostureReview';

export type AaciCommandOutcomeState =
  | 'CREATED'
  | 'VALIDATING'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'DISPATCHED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'FAILED'
  | 'UNKNOWN_PENDING_RECONCILIATION'
  | 'CANCELLED'
  | 'EXPIRED';

export interface AaciCommandTransitionEntry {
  state: AaciCommandOutcomeState;
  atUtc: string;
  atEat: string;
  actor: string;
  detail: string;
}

export interface AaciCommandOutcomeRecord {
  commandId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  idempotencyKey: string;
  correlationId: string;
  commandType: AaciProposalCommandType;
  targetScope: string;
  intendedOperation: string;
  expectedEffects: string[];
  requiredPermission: string;
  approvalRequirement: 'OPERATOR_CONFIRMATION' | 'OWNER_OR_RISK_APPROVAL';
  parameters: Record<string, unknown>;
  operationDigest: string;
  requestedBy: string;
  requestedRole: OperatorRole;
  sourceRecommendationId?: string;
  sourceNaturalLanguageQuery?: string;
  state: AaciCommandOutcomeState;
  createdAtUtc: string;
  createdAtEat: string;
  updatedAtUtc: string;
  expiresAtUtc: string;
  approvalId?: string;
  resultSummary?: string;
  resultPayload?: Record<string, unknown>;
  errorCode?: string;
  errorReason?: string;
  reconciliationRequired?: boolean;
  history: AaciCommandTransitionEntry[];
}

export interface AaciHumanApprovalRecord {
  approvalId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  commandId: string;
  commandType: AaciProposalCommandType;
  operationDigest: string;
  decision: 'APPROVED' | 'REJECTED';
  approvedBy: string;
  approverRole: OperatorRole;
  reason: string;
  approvedAtUtc: string;
  approvedAtEat: string;
  expiresAtUtc: string;
  consumed: boolean;
  consumedAtUtc?: string;
}

export type AaciNlQueryIntent =
  | 'WHAT_MATTERS_NOW'
  | 'WHY_NOT_TRADING'
  | 'CAPITAL_THREAT'
  | 'STRATEGY_DETERIORATION'
  | 'ENGINE_HEALTH'
  | 'MARKET_REGIME'
  | 'RISK_REJECTION_REASON'
  | 'STRATEGY_VS_BASELINE'
  | 'INVESTIGATE_BROKER'
  | 'MARKET_DATA_DIAGNOSTIC'
  | 'PREPARE_RESEARCH'
  | 'SHOW_INCIDENTS'
  | 'EXPLAIN_LEDGER'
  | 'PROPOSE_COMMAND'
  | 'AMBIGUOUS_NEEDS_CLARIFICATION'
  | 'PROMPT_INJECTION_BLOCKED';

export interface AaciPromptInjectionCheck {
  detected: boolean;
  matchedPatterns: string[];
  sanitizedText: string;
}

export interface AaciNaturalLanguageParseResult {
  intent: AaciNlQueryIntent;
  sanitizedQuery: string;
  injectionCheck: AaciPromptInjectionCheck;
  needsClarification: boolean;
  clarificationPrompt: string | null;
  clarificationOptions: string[];
  proposedCommandType: AaciProposalCommandType | null;
  proposedParams: Record<string, unknown>;
  extractedSymbol: string | null;
}

export interface AaciNaturalLanguageResponse {
  queryId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  queryText: string;
  sanitizedQuery: string;
  intent: AaciNlQueryIntent;
  answeredAtUtc: string;
  answeredAtEat: string;
  needsClarification: boolean;
  clarificationPrompt: string | null;
  clarificationOptions: string[];
  injectionBlocked: boolean;
  headline: string;
  answerLines: string[];
  epistemicTag: AaciEpistemicSourceTag;
  unavailableFacts: string[];
  evidenceRefs: string[];
  backedByQueryServices: string[];
  proposedCommand: AaciCommandOutcomeRecord | null;
  suggestedAgentId: AaciAgentId | null;
}

export interface AaciFeedbackRecord {
  feedbackId: string;
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  targetType: 'ALERT' | 'RECOMMENDATION' | 'DIAGNOSTIC' | 'NL_RESPONSE' | 'AGENT_TASK';
  targetId: string;
  verdict: 'USEFUL' | 'NOT_USEFUL' | 'FALSE_POSITIVE' | 'MISSED_INCIDENT' | 'USER_CORRECTED';
  note: string;
  actorId: string;
  recordedAtUtc: string;
  recordedAtEat: string;
  versions: {
    aaciVersion: string;
    modelVersion: string;
    policyVersion: string;
    promptVersion: string;
  };
}

export interface AaciFeedbackMetrics {
  totalFeedbackCount: number;
  alertPrecisionPct: number | null;
  falsePositiveRatePct: number | null;
  missedIncidentCount: number;
  recommendationAcceptanceRatePct: number | null;
  recommendationRejectionRatePct: number | null;
  diagnosticSuccessRatePct: number | null;
  agentTaskCompletionRatePct: number | null;
  userCorrectionCount: number;
  meanRecoveryTimeSec: number | null;
  epistemicNote: string;
}

export interface AaciComponentRegistryEntry {
  componentId: string;
  name: string;
  category: 'ENGINE' | 'UI_REGION' | 'BACKEND_API' | 'SECURITY_CONTROL';
  status: AaciComponentVerificationStatus;
  evidence: string;
}

export interface AaciUserPreferences {
  densityOverride: AaciDensityMode | null;
  pinnedCategories: AaciContextCategory[];
  updatedAtUtc: string;
}

export interface DurableAaciState {
  schemaVersion: typeof AACI_SCHEMA_VERSION;
  contextSnapshots: AaciContextSnapshot[];
  situations: AaciSituationAssessment[];
  predictiveAlerts: AaciPredictiveAlert[];
  recommendations: AaciRecommendation[];
  agentTasks: AaciAgentTaskRecord[];
  commands: AaciCommandOutcomeRecord[];
  approvals: AaciHumanApprovalRecord[];
  feedbackRecords: AaciFeedbackRecord[];
  preferencesByUser: Record<string, AaciUserPreferences>;
}
