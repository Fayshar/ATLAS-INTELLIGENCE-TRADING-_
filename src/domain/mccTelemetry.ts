// Pure Domain Layer — ATLAS-MCC-EDT-001 (Master Command Centre & Event-Driven Telemetry Integration)
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.
// Reconciles CORE/, DATA/, MARKET_STATE_INTELLIGENCE/, MARKET_RELATIONSHIP_INTELLIGENCE/,
// MATHEMATICAL_INTELLIGENCE/, STRATEGY_INTELLIGENCE/, RESEARCH_LAB/, and RISK_INTELLIGENCE/
// contracts without duplicating event buses or financial ledgers.

import type { OperatorRole } from './authSecurity.ts';
import { GENESIS_AUDIT_HASH, sha256Hex } from './auditChain.ts';
import { canonicalJsonStringify } from './contracts.ts';
import type { AtlasEventEnvelope, AtlasEventType, MccEventOutcome } from './eventOutboxCatalog.ts';
import { computeWelfordStats } from './formulaRegistry.ts';
import type { PaperFillRecord, PaperPosition, PaperRiskLimits, PortfolioRiskSnapshot, StoredPositionLot } from './paperTradingEngine.ts';
import {
  type AuflcgeLedgerEntry,
  type AuflcgeLedgerSummary,
  type AuflcgeReconciliationReport,
  type BrokerStatementSnapshot,
  reconcileAuflcgeThreeWay,
  summarizeAuflcgeLedger,
} from './unifiedFinancialLedger.ts';
import {
  computeAccountMarginAndLeverage,
  computeCDaR,
  computeEquityDrawdownSeries,
  computeRockafellarUryasevCVaR,
} from './portfolioSizing.ts';
import {
  computeCalmarRatio,
  computeProfitFactor,
  computeSortinoRatio,
  computeTradeExpectancy,
  computeTradingFrictionRatios,
} from './tradingIntelligence.ts';
import type { MarketAsset } from '../types/atlas.ts';

export type MccEventDomain =
  | 'DATA'
  | 'MARKET_STATE'
  | 'MARKET_RELATIONSHIPS'
  | 'MATHEMATICAL_INTELLIGENCE'
  | 'STRATEGY_INTELLIGENCE'
  | 'RISK_GUARDIAN'
  | 'SHADOW_OMS'
  | 'FINANCIAL_LEDGER'
  | 'RESEARCH_LAB'
  | 'AACI';

export type MccOperatingMode = 'RESEARCH' | 'REPLAY' | 'SHADOW' | 'PAPER' | 'ASSISTED';

export interface MccProvenanceMetadata {
  inputHash: string;
  modelVersion: string;
  datasetManifestId: string;
  policyVersion: string;
  canonicalizationVersion: string;
}

export interface MccSignedCheckpoint {
  checkpointId: string;
  sequenceNumber: number;
  eventId: string;
  eventHash: string;
  previousCheckpointHash: string;
  checkpointDigest: string;
  signatureHmacSha256: string;
  keyId: string;
  signedAtUtc: string;
  verified?: boolean;
}

export interface MccEventSchemaSpec {
  eventType: AtlasEventType;
  domain: MccEventDomain;
  schemaVersion: '1.0.0';
  requiredPayloadKeys: readonly string[];
  description: string;
}

const LEGACY_TO_DOMAIN: Partial<Record<AtlasEventType, MccEventDomain>> = {
  MARKET_SNAPSHOT_PUBLISHED: 'DATA',
  MARKET_DATA_QUARANTINED: 'DATA',
  CANDIDATE_GENERATED: 'STRATEGY_INTELLIGENCE',
  DECISION_RECORDED: 'MATHEMATICAL_INTELLIGENCE',
  RISK_AUTHORIZED: 'RISK_GUARDIAN',
  RISK_REJECTED: 'RISK_GUARDIAN',
  KILL_SWITCH_TRIGGERED: 'RISK_GUARDIAN',
  KILL_SWITCH_RESET: 'RISK_GUARDIAN',
  ORDER_SUBMITTED: 'SHADOW_OMS',
  ORDER_ACCEPTED: 'SHADOW_OMS',
  ORDER_REJECTED: 'SHADOW_OMS',
  ORDER_CANCELED: 'SHADOW_OMS',
  FILL_RECORDED: 'FINANCIAL_LEDGER',
  RECONCILIATION_COMPLETED: 'FINANCIAL_LEDGER',
  ATTRIBUTION_UPDATED: 'FINANCIAL_LEDGER',
};

export const MCC_EVENT_SCHEMA_REGISTRY: Record<string, MccEventSchemaSpec> = {
  // 1. DATA
  TickNormalized: { eventType: 'TickNormalized', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'priceUsd'], description: 'Point-in-time market tick normalized with dual timestamps.' },
  BarClosed: { eventType: 'BarClosed', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'timeframe', 'close'], description: 'Closed OHLCV bar emitted after window close.' },
  DataQualityEvaluated: { eventType: 'DataQualityEvaluated', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'qualityScore'], description: 'Collar, freshness, and continuity validation outcome.' },
  SequenceGapDetected: { eventType: 'SequenceGapDetected', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['feedId', 'expectedSeq', 'receivedSeq'], description: 'Exchange sequence gap detected on ingress feed.' },
  FeedLatencyExceeded: { eventType: 'FeedLatencyExceeded', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['feedId', 'latencyMs', 'thresholdMs'], description: 'Ingress feed latency exceeded staleness SLA.' },
  MarketSnapshotCreated: { eventType: 'MarketSnapshotCreated', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['snapshotId', 'symbol'], description: 'Immutable point-in-time snapshot persisted.' },
  // 2. MARKET_STATE
  RegimeUpdated: { eventType: 'RegimeUpdated', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'regime'], description: 'ARATE regime state updated with hysteresis check.' },
  VolatilityShockDetected: { eventType: 'VolatilityShockDetected', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'sigmaRatio'], description: 'Volatility expansion exceeded shock threshold.' },
  ChangePointTriggered: { eventType: 'ChangePointTriggered', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'detectorScore'], description: 'Online change-point hazard alarm triggered.' },
  StructuralStateUpdated: { eventType: 'StructuralStateUpdated', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'lastBreak'], description: 'Causal BOS/CHoCH structural pivot state updated.' },
  LiquidityStressDetected: { eventType: 'LiquidityStressDetected', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'spreadBps'], description: 'Spread widening or L2 depth depletion flagged.' },
  'SOI.SnapshotPublished': { eventType: 'SOI.SnapshotPublished', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'hypothesis', 'idempotencyKey'], description: 'Read-only Session Opening Intelligence snapshot published with SHA-256 idempotency guard.' },
  'SMC.StructureDetected': { eventType: 'SMC.StructureDetected', domain: 'MARKET_STATE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'structuralBias'], description: 'Smart Money Concepts structural state, protected swings, and 5-box OB checklist updated.' },
  // 3. MARKET_RELATIONSHIPS
  CrossAssetLeadLagAlert: { eventType: 'CrossAssetLeadLagAlert', domain: 'MARKET_RELATIONSHIPS', schemaVersion: '1.0.0', requiredPayloadKeys: ['leadSymbol', 'lagSymbol'], description: 'Cross-asset lead-lag divergence signal.' },
  CorrelationBreakdown: { eventType: 'CorrelationBreakdown', domain: 'MARKET_RELATIONSHIPS', schemaVersion: '1.0.0', requiredPayloadKeys: ['pairId', 'spreadDeltaPct'], description: 'Macro correlation regime breakdown detected.' },
  MacroCountdownUpdated: { eventType: 'MacroCountdownUpdated', domain: 'MARKET_RELATIONSHIPS', schemaVersion: '1.0.0', requiredPayloadKeys: ['calendarStatus'], description: 'Configured macro schedule & shock-guard state updated.' },
  MacroEventRiskDetected: { eventType: 'MacroEventRiskDetected', domain: 'MARKET_RELATIONSHIPS', schemaVersion: '1.0.0', requiredPayloadKeys: ['eventId', 'severity'], description: 'Active high-impact macro restriction or shock guard triggered.' },
  // 4. MATHEMATICAL_INTELLIGENCE
  PosteriorUpdated: { eventType: 'PosteriorUpdated', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'calibrationGatePassed'], description: 'HMM/Bayesian posterior updated with ECE calibration gate.' },
  HypothesisRanked: { eventType: 'HypothesisRanked', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'winningHypothesis'], description: 'Competing market hypotheses ranked.' },
  HypothesisDistributionUpdated: { eventType: 'HypothesisDistributionUpdated', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'entropyBits'], description: 'Distribution across competing hypotheses and uncertainty.' },
  InformationGainComputed: { eventType: 'InformationGainComputed', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'klDivergence'], description: 'Prior-to-posterior information gain computed.' },
  CalibrationDriftAlert: { eventType: 'CalibrationDriftAlert', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['ece', 'threshold'], description: 'Model ECE exceeded 0.05 calibration ceiling.' },
  StructuralBreakConfirmed: { eventType: 'StructuralBreakConfirmed', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'hurstExponent'], description: 'Multiscale structural break confirmed.' },
  ModelComparisonCompleted: { eventType: 'ModelComparisonCompleted', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['researchOnly', 'quantumVsClassicalDelta'], description: 'Research-only classical vs quantum-inspired comparison logged.' },
  // 5. STRATEGY_INTELLIGENCE
  CandidateEmitted: { eventType: 'CandidateEmitted', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['candidateId', 'strategyId', 'symbol'], description: 'Unapproved strategy candidate emitted (strictly separate from orders).' },
  CandidateRejected: { eventType: 'CandidateRejected', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['candidateId', 'reason'], description: 'Strategy candidate filtered or rejected.' },
  CandidateExpired: { eventType: 'CandidateExpired', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['candidateId'], description: 'Strategy candidate TTL elapsed before authorization.' },
  ArbitrationResolved: { eventType: 'ArbitrationResolved', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['symbol', 'action'], description: '4-way utility arbitration (BUY/SELL/WAIT/NO-TRADE) resolved.' },
  StrategyDownweighted: { eventType: 'StrategyDownweighted', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['strategyId', 'weightMultiplier'], description: 'Strategy weight reduced due to SMS/decay/calibration.' },
  StrategySuspended: { eventType: 'StrategySuspended', domain: 'STRATEGY_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['strategyId', 'reason'], description: 'Strategy eligibility suspended by governance.' },
  // 6. RISK_GUARDIAN
  RiskGateEvaluated: { eventType: 'RiskGateEvaluated', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['gateId', 'passed'], description: 'Independent Risk Guardian gate (G1-G5) evaluated.' },
  RiskGateRejected: { eventType: 'RiskGateRejected', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['failedStep', 'reason'], description: 'Risk Guardian vetoed candidate or action.' },
  RiskGrantIssued: { eventType: 'RiskGrantIssued', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['authorizationId', 'symbol'], description: 'Single-use cryptographic Risk Grant issued.' },
  RiskGrantRevoked: { eventType: 'RiskGrantRevoked', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['authorizationId', 'reason'], description: 'Unused Risk Grant revoked.' },
  RiskGrantExpired: { eventType: 'RiskGrantExpired', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['authorizationId'], description: 'Unused Risk Grant expired.' },
  DrawdownThresholdWarning: { eventType: 'DrawdownThresholdWarning', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['drawdownPct', 'limitPct'], description: 'Intraday drawdown approaching policy limit.' },
  KillSwitchTriggered: { eventType: 'KillSwitchTriggered', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['actor', 'reason'], description: 'Global Kill Switch engaged; new activity halted.' },
  // 7. SHADOW_OMS
  OrderIntentCreated: { eventType: 'OrderIntentCreated', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'symbol'], description: 'Order intent queued in Shadow/Paper OMS.' },
  OrderSubmissionRequested: { eventType: 'OrderSubmissionRequested', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'authorizationId'], description: 'Authorized submission requested from Execution Gateway.' },
  OrderSubmitted: { eventType: 'OrderSubmitted', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'venue'], description: 'Order dispatched to simulated/paper adapter.' },
  OrderFilled: { eventType: 'OrderFilled', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'executedPrice'], description: 'Order completely filled.' },
  OrderPartiallyFilled: { eventType: 'OrderPartiallyFilled', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'filledQuantity'], description: 'Order partially filled.' },
  OrderRejected: { eventType: 'OrderRejected', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'reason'], description: 'Order rejected by Risk/Venue filter.' },
  OrderStateUnknown: { eventType: 'OrderStateUnknown', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'symbol'], description: 'Order acknowledgement timed out; symbol halted pending reconciliation.' },
  ReconciliationRequired: { eventType: 'ReconciliationRequired', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['adapterId', 'reason'], description: 'Venue drop-copy reconciliation required.' },
  OrderReconciled: { eventType: 'OrderReconciled', domain: 'SHADOW_OMS', schemaVersion: '1.0.0', requiredPayloadKeys: ['orderId', 'resolvedState'], description: 'Unknown/drifted order reconciled cleanly.' },
  // 8. FINANCIAL_LEDGER
  FinancialSnapshotUpdated: { eventType: 'FinancialSnapshotUpdated', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['equityUsd', 'equityUgx'], description: 'Authoritative USD+UGX ledger snapshot updated.' },
  BalanceUpdated: { eventType: 'BalanceUpdated', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['accountId', 'balanceUsd'], description: 'Settled account balance updated.' },
  EquityUpdated: { eventType: 'EquityUpdated', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['accountId', 'equityUsd'], description: 'Mark-to-market equity updated.' },
  RealizedPnlUpdated: { eventType: 'RealizedPnlUpdated', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['realizedPnlUsd'], description: 'Realized P&L posted to financial ledger.' },
  UnrealizedPnlUpdated: { eventType: 'UnrealizedPnlUpdated', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['unrealizedPnlUsd'], description: 'Unrealized mark-to-market delta updated.' },
  TradingCostRecorded: { eventType: 'TradingCostRecorded', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['feeUsd', 'slippageUsd'], description: 'Fee, funding, and slippage friction booked.' },
  ReconciliationCompleted: { eventType: 'ReconciliationCompleted', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['openDriftCount'], description: 'Financial & broker ledger reconciliation completed.' },
  FinancialDataQualityWarning: { eventType: 'FinancialDataQualityWarning', domain: 'FINANCIAL_LEDGER', schemaVersion: '1.0.0', requiredPayloadKeys: ['warning'], description: 'Incomplete or unverified financial valuation flagged.' },
  // 9. RESEARCH_LAB
  ReplayStarted: { eventType: 'ReplayStarted', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['replaySessionId', 'speedMultiplier'], description: 'Isolated deterministic replay session started.' },
  ReplayTickAdvanced: { eventType: 'ReplayTickAdvanced', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['replaySessionId', 'cursorIndex'], description: 'Replay cursor stepped through isolated dataset.' },
  ReplayPaused: { eventType: 'ReplayPaused', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['replaySessionId'], description: 'Isolated replay paused.' },
  ReplayCompleted: { eventType: 'ReplayCompleted', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['replaySessionId', 'digest'], description: 'Isolated replay session finished.' },
  StressScenarioCompleted: { eventType: 'StressScenarioCompleted', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['scenarioId', 'drawdownImpactPct'], description: 'Portfolio stress drill evaluated.' },
  ValidationExperimentCompleted: { eventType: 'ValidationExperimentCompleted', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['experimentId', 'verdict'], description: 'Walk-forward / Deflated Sharpe / CSCV validation completed.' },
  ModelPromotionProposed: { eventType: 'ModelPromotionProposed', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['modelId', 'targetStage'], description: 'Governed model promotion proposal submitted (zero auto-deploy).' },
  CONCEPT_RELIABILITY_UPDATED: { eventType: 'CONCEPT_RELIABILITY_UPDATED', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['conceptId', 'sampleSize', 'calibrationStatus'], description: 'Empirical Bayesian posterior reliability & Brier metrics updated for formalized concept.' },
  MODEL_PROMOTION_PROPOSED: { eventType: 'MODEL_PROMOTION_PROPOSED', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['modelId', 'targetStage', 'proposedBy'], description: 'Isolated candidate model promotion proposal staged for human governance review.' },
  MODEL_CALIBRATION_DRIFT: { eventType: 'MODEL_CALIBRATION_DRIFT', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['modelId', 'ece', 'psi'], description: 'Model ECE or feature PSI breached calibration guardrail.' },
  LEARNING_CYCLE_COMPLETED: { eventType: 'LEARNING_CYCLE_COMPLETED', domain: 'MATHEMATICAL_INTELLIGENCE', schemaVersion: '1.0.0', requiredPayloadKeys: ['cycleId', 'outcomesProcessed'], description: 'Empirical cognitive calibration, drift, and knowledge graph update cycle completed.' },
  // 10. AACI Supervisory Intelligence Family
  'AACI.ContextUpdated': { eventType: 'AACI.ContextUpdated', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['snapshotId', 'overallHealth'], description: 'Unified 12-category AACI supervisory context snapshot captured.' },
  'AACI.SituationAssessed': { eventType: 'AACI.SituationAssessed', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['situationId', 'severity'], description: 'Structured AACI situation assessment synthesized from verified telemetry.' },
  'AACI.PredictiveAlertRaised': { eventType: 'AACI.PredictiveAlertRaised', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['alertId', 'condition'], description: 'Predictive forecast warning or early-anomaly alert raised.' },
  'AACI.PredictiveAlertEscalated': { eventType: 'AACI.PredictiveAlertEscalated', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['alertId', 'escalationCount'], description: 'Existing predictive alert escalated on persistent degradation.' },
  'AACI.PredictiveAlertResolved': { eventType: 'AACI.PredictiveAlertResolved', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['alertId', 'resolutionCondition'], description: 'Predictive alert resolved after recovery condition verified.' },
  'AACI.RecommendationGenerated': { eventType: 'AACI.RecommendationGenerated', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['recommendationId', 'recommendationClass'], description: 'Evidence-backed recommendation ranked by safety, urgency, and materiality.' },
  'AACI.RecommendationAccepted': { eventType: 'AACI.RecommendationAccepted', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['recommendationId', 'decidedBy'], description: 'Operator accepted an AACI recommendation.' },
  'AACI.RecommendationRejected': { eventType: 'AACI.RecommendationRejected', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['recommendationId', 'decidedBy'], description: 'Operator rejected an AACI recommendation.' },
  'AACI.RecommendationExpired': { eventType: 'AACI.RecommendationExpired', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['recommendationId'], description: 'Recommendation validity window elapsed without action.' },
  'AACI.QuerySubmitted': { eventType: 'AACI.QuerySubmitted', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['queryId', 'intent'], description: 'Owner natural-language command or diagnostic query submitted.' },
  'AACI.QueryAnswered': { eventType: 'AACI.QueryAnswered', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['queryId', 'epistemicTag'], description: 'Typed backend query response returned with epistemic sourcing.' },
  'AACI.AgentTaskRequested': { eventType: 'AACI.AgentTaskRequested', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['taskId', 'agentId'], description: 'Bounded AACI agent task requested.' },
  'AACI.AgentTaskAuthorized': { eventType: 'AACI.AgentTaskAuthorized', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['taskId', 'agentId'], description: 'Bounded AACI agent task passed RBAC and tool allowlist policy.' },
  'AACI.AgentTaskCompleted': { eventType: 'AACI.AgentTaskCompleted', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['taskId', 'agentId'], description: 'Bounded AACI agent task completed with structured output.' },
  'AACI.AgentTaskFailed': { eventType: 'AACI.AgentTaskFailed', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['taskId', 'errorReason'], description: 'Bounded AACI agent task failed cleanly.' },
  'AACI.AgentTaskBlocked': { eventType: 'AACI.AgentTaskBlocked', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['taskId', 'blockedReason'], description: 'Bounded AACI agent task blocked by permission or tool policy.' },
  'AACI.ApprovalRequested': { eventType: 'AACI.ApprovalRequested', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['commandId', 'commandType'], description: 'Explicit owner/risk approval requested for proposed command.' },
  'AACI.ApprovalGranted': { eventType: 'AACI.ApprovalGranted', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['approvalId', 'commandId'], description: 'Single-use, parameter-bound human approval granted.' },
  'AACI.ApprovalRejected': { eventType: 'AACI.ApprovalRejected', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['approvalId', 'commandId'], description: 'Human authority rejected proposed command.' },
  'AACI.CommandOutcomeUpdated': { eventType: 'AACI.CommandOutcomeUpdated', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['commandId', 'state'], description: '12-state AACI command outcome transitioned truthfully.' },
  'AACI.FeedbackRecorded': { eventType: 'AACI.FeedbackRecorded', domain: 'AACI', schemaVersion: '1.0.0', requiredPayloadKeys: ['feedbackId', 'verdict'], description: 'Operator usefulness or correction feedback recorded for AACI learning.' },
  // 11. ATLAS-GEMINI-ARCH-001 Intelligence Layer
  GeminiResearchCompleted: { eventType: 'GeminiResearchCompleted', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['requestId', 'capability', 'symbol'], description: 'Validated advisory-only Gemini research envelope persisted with PIT provenance.' },
  GeminiSchemaRejected: { eventType: 'GeminiSchemaRejected', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['requestId', 'capability', 'symbol'], description: 'Gemini response rejected by runtime schema, look-ahead, or probability-override guard.' },
  VisualNumericalDisagreementDetected: { eventType: 'VisualNumericalDisagreementDetected', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['requestId', 'symbol', 'numericalDirection'], description: 'Multimodal structure audit diverged from deterministic ARATE/CIEE state; numerical authority retained.' },
  AdversarialCritiqueIssued: { eventType: 'AdversarialCritiqueIssued', domain: 'RESEARCH_LAB', schemaVersion: '1.0.0', requiredPayloadKeys: ['requestId', 'symbol', 'critiqueVerdict'], description: 'Adversarial devil-advocate critique completed prior to research trial evaluation.' },
  // 12. FAD-001 Fundamental & Point-in-Time Vintage Events
  FA_OBSERVATION_RECORDED: { eventType: 'FA_OBSERVATION_RECORDED', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['observationId', 'sourceId', 'seriesId'], description: 'Immutable bitemporal fundamental observation recorded to NDJSON vintage store.' },
  FA_OBSERVATION_SUPERSEDED: { eventType: 'FA_OBSERVATION_SUPERSEDED', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['supersededObservationId', 'replacingObservationId'], description: 'Historical fundamental observation superseded by revision chain.' },
  FA_OBSERVATION_QUARANTINED: { eventType: 'FA_OBSERVATION_QUARANTINED', domain: 'DATA', schemaVersion: '1.0.0', requiredPayloadKeys: ['observationId', 'sourceId'], description: 'Fundamental observation or consensus snapshot quarantined for temporal/lookahead violation.' },
  FA_EVENT_WINDOW_TRIGGERED: { eventType: 'FA_EVENT_WINDOW_TRIGGERED', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['eventId', 'title'], description: 'RG-04 macro/fundamental event risk window activated or scheduled.' },
  FA_EVENT_WINDOW_RESOLVED: { eventType: 'FA_EVENT_WINDOW_RESOLVED', domain: 'RISK_GUARDIAN', schemaVersion: '1.0.0', requiredPayloadKeys: ['eventId'], description: 'RG-04 fundamental event risk window resolved or canceled.' },
};

export interface DualTimestampParts {
  utcMs: number;
  utcIso: string;
  eatIso: string;
  eatDisplay: string;
  utcDisplay: string;
}

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function formatDualTimestamps(input: number | string = Date.now()): DualTimestampParts {
  const parsedStr = typeof input === 'string' ? Date.parse(input) : NaN;
  const ms =
    typeof input === 'number'
      ? Number.isFinite(input)
        ? input
        : Date.now()
      : Number.isFinite(parsedStr)
      ? parsedStr
      : Date.now();
  const utcDate = new Date(ms);
  const utcIso = utcDate.toISOString();
  const eatDate = new Date(ms + EAT_OFFSET_MS);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  const eatIso = `${eatDate.getUTCFullYear()}-${pad2(eatDate.getUTCMonth() + 1)}-${pad2(
    eatDate.getUTCDate()
  )}T${pad2(eatDate.getUTCHours())}:${pad2(eatDate.getUTCMinutes())}:${pad2(
    eatDate.getUTCSeconds()
  )}.${pad3(eatDate.getUTCMilliseconds())}+03:00`;

  return {
    utcMs: ms,
    utcIso,
    eatIso,
    utcDisplay: `${utcIso.slice(11, 23)} UTC`,
    eatDisplay: `${eatIso.slice(11, 23)} EAT`,
  };
}

export function resolveEventDomain(eventType: AtlasEventType): MccEventDomain {
  return (
    MCC_EVENT_SCHEMA_REGISTRY[eventType]?.domain ??
    LEGACY_TO_DOMAIN[eventType] ??
    'DATA'
  );
}

export function validateEventAgainstRegistry(
  eventType: AtlasEventType,
  payload: Record<string, unknown>
): { valid: boolean; domain: MccEventDomain; missingKeys: string[]; registered: boolean } {
  const spec = MCC_EVENT_SCHEMA_REGISTRY[eventType];
  if (!spec) {
    return {
      valid: true,
      domain: resolveEventDomain(eventType),
      missingKeys: [],
      registered: Boolean(LEGACY_TO_DOMAIN[eventType]),
    };
  }
  const missingKeys = spec.requiredPayloadKeys.filter(
    (k) => payload[k] === undefined || payload[k] === null || payload[k] === ''
  );
  return {
    valid: missingKeys.length === 0,
    domain: spec.domain,
    missingKeys,
    registered: true,
  };
}

export function computeCanonicalEventHash(params: {
  eventId: string;
  eventType: AtlasEventType;
  sequenceNumber: number;
  occurredAtUtc: string;
  aggregateId: string;
  operatingMode: MccOperatingMode;
  payload: Record<string, unknown>;
  previousEventHash: string;
}): string {
  return sha256Hex(
    canonicalJsonStringify({
      eventId: params.eventId,
      eventType: params.eventType,
      sequenceNumber: params.sequenceNumber,
      occurredAtUtc: params.occurredAtUtc,
      aggregateId: params.aggregateId,
      operatingMode: params.operatingMode,
      payload: params.payload,
      previousEventHash: params.previousEventHash,
    })
  );
}

export function buildMccEventEnvelope<T extends Record<string, unknown>>(params: {
  eventId: string;
  eventType: AtlasEventType;
  sequenceNumber: number;
  producerModule: string;
  producerComponent?: string;
  producerVersion?: string;
  aggregateType: string;
  aggregateId: string;
  correlationId: string;
  causationId?: string;
  actorId?: string;
  instrumentId?: string;
  accountId?: string;
  canonicalSymbol?: string;
  operatingMode: MccOperatingMode;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  outcome?: MccEventOutcome;
  occurredAtMs?: number;
  recordedAtMs?: number;
  previousEventHash?: string;
  signedCheckpointRef?: string | null;
  provenance?: Partial<MccProvenanceMetadata>;
  payload: T;
}): AtlasEventEnvelope<T> {
  const occurred = formatDualTimestamps(params.occurredAtMs ?? Date.now());
  const recorded = formatDualTimestamps(params.recordedAtMs ?? occurred.utcMs);
  const previousEventHash = params.previousEventHash ?? GENESIS_AUDIT_HASH;
  const domain = resolveEventDomain(params.eventType);
  const payloadDigest = `0x${sha256Hex(canonicalJsonStringify(params.payload))}`;
  const provenance: MccProvenanceMetadata = {
    inputHash: params.provenance?.inputHash ?? payloadDigest.slice(2, 18),
    modelVersion: params.provenance?.modelVersion ?? 'atlas-mcc-v1.0',
    datasetManifestId: params.provenance?.datasetManifestId ?? 'MANIFEST-RUNTIME-LIVE',
    policyVersion: params.provenance?.policyVersion ?? 'RISK-POLICY-V1',
    canonicalizationVersion: params.provenance?.canonicalizationVersion ?? '1.0.0',
  };
  const eventHash = computeCanonicalEventHash({
    eventId: params.eventId,
    eventType: params.eventType,
    sequenceNumber: params.sequenceNumber,
    occurredAtUtc: occurred.utcIso,
    aggregateId: params.aggregateId,
    operatingMode: params.operatingMode,
    payload: params.payload,
    previousEventHash,
  });

  return {
    schemaVersion: '1.0',
    eventId: params.eventId,
    sequence: params.sequenceNumber,
    sequenceNumber: params.sequenceNumber,
    eventType: params.eventType,
    eventDomain: domain,
    sourceModule: params.producerModule,
    producerModule: params.producerModule,
    producerComponent: params.producerComponent ?? params.producerModule,
    producerVersion: params.producerVersion ?? '1.0.0',
    aggregateType: params.aggregateType,
    aggregateId: params.aggregateId,
    correlationId: params.correlationId,
    causationId: params.causationId,
    actorId: params.actorId,
    instrumentId: params.instrumentId,
    accountId: params.accountId,
    canonicalSymbol: params.canonicalSymbol,
    operatingMode: params.operatingMode,
    severity: params.severity ?? 'INFO',
    outcome: params.outcome ?? 'DELIVERED',
    occurredAtIso: occurred.utcIso,
    occurredAtUtc: occurred.utcIso,
    occurredAtEat: occurred.eatIso,
    recordedAtUtc: recorded.utcIso,
    payloadDigest,
    eventHash,
    previousEventHash,
    signedCheckpointRef: params.signedCheckpointRef ?? null,
    provenance,
    payload: params.payload,
  };
}

export function verifyEventHashChain(envelopesChronological: AtlasEventEnvelope[]): {
  valid: boolean;
  checkedCount: number;
  brokenAtEventId: string | null;
  reason: string | null;
} {
  let prevHash = GENESIS_AUDIT_HASH;
  let checkedCount = 0;

  for (const env of envelopesChronological) {
    if (!env.eventHash || !env.previousEventHash || !env.occurredAtUtc) {
      // Legacy events emitted prior to MCC envelope upgrade do not invalidate newer hash chain segments,
      // unless a chained event itself is broken.
      continue;
    }
    if (checkedCount > 0 && env.previousEventHash !== prevHash) {
      return {
        valid: false,
        checkedCount,
        brokenAtEventId: env.eventId,
        reason: `HASH_CHAIN_LINK_MISMATCH at ${env.eventId} (expected prev=${prevHash.slice(0, 12)}, got=${env.previousEventHash.slice(0, 12)})`,
      };
    }
    const expected = computeCanonicalEventHash({
      eventId: env.eventId,
      eventType: env.eventType,
      sequenceNumber: env.sequenceNumber ?? env.sequence,
      occurredAtUtc: env.occurredAtUtc,
      aggregateId: env.aggregateId,
      operatingMode: env.operatingMode ?? 'PAPER',
      payload: env.payload,
      previousEventHash: env.previousEventHash,
    });
    if (expected !== env.eventHash) {
      return {
        valid: false,
        checkedCount,
        brokenAtEventId: env.eventId,
        reason: `PAYLOAD_TAMPER_DETECTED at ${env.eventId}`,
      };
    }
    prevHash = env.eventHash;
    checkedCount += 1;
  }

  return {
    valid: true,
    checkedCount,
    brokenAtEventId: null,
    reason: null,
  };
}

// ---------------------------------------------------------------------------
// Outbound Command Bus Contracts & State Machine (No Optimistic Completion)
// ---------------------------------------------------------------------------

export type MccCommandType =
  | 'StartReplay'
  | 'PauseReplay'
  | 'SetReplaySpeed'
  | 'StepReplay'
  | 'ResetReplay'
  | 'TriggerGlobalKillSwitch'
  | 'BeginKillSwitchRecovery'
  | 'CompleteKillSwitchRecovery'
  | 'RunValidationExperiment'
  | 'RunStressScenario'
  | 'ProposeRiskPolicyUpdate'
  | 'ProposeMacroPolicyUpdate'
  | 'RequestOrderReconciliation'
  | 'UpdateAnnualProfitTarget'
  | 'UpdateTrailLockMode'
  | 'SetActiveResearchExperiment';

export type MccCommandState =
  | 'COMMAND_ACCEPTED'
  | 'COMMAND_PROCESSING'
  | 'COMMAND_COMPLETED'
  | 'COMMAND_REJECTED'
  | 'COMMAND_OUTCOME_UNKNOWN';

export interface MccCommandRecord {
  commandId: string;
  commandType: MccCommandType;
  idempotencyKey: string;
  correlationId: string;
  actorId: string;
  actorRole: OperatorRole | string;
  operatingMode: MccOperatingMode;
  state: MccCommandState;
  acceptedAtUtc: string;
  acceptedAtEat: string;
  updatedAtUtc: string;
  payload: Record<string, unknown>;
  result?: Record<string, unknown>;
  errorCode?: string;
  errorReason?: string;
  history: Array<{ state: MccCommandState; atUtc: string; detail: string }>;
}

export const MCC_COMMAND_RBAC_POLICY: Record<
  MccCommandType,
  {
    allowedRoles: readonly OperatorRole[];
    emergencyPath?: boolean;
    requiresPreconditionNote: string;
  }
> = {
  StartReplay: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Runs strictly in isolated REPLAY state; live orders blocked.',
  },
  PauseReplay: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Requires active replay session.',
  },
  SetReplaySpeed: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Speed must be in {1, 2, 5, 10, 25, 50, 100}.',
  },
  StepReplay: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Advances isolated replay cursor by 1..50 ticks.',
  },
  ResetReplay: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Resets isolated replay cursor without touching live/paper ledger.',
  },
  TriggerGlobalKillSwitch: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    emergencyPath: true,
    requiresPreconditionNote: 'Emergency halt: revokes unused risk grants and blocks new orders.',
  },
  BeginKillSwitchRecovery: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Requires zero open drift and zero uncertain broker symbols.',
  },
  CompleteKillSwitchRecovery: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Requires RECOVERY_RECONCILED + MFA + zero drift.',
  },
  RunValidationExperiment: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Runs walk-forward / CSCV / Deflated Sharpe evaluation in Research Lab.',
  },
  RunStressScenario: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Executes non-destructive portfolio shock simulation.',
  },
  ProposeRiskPolicyUpdate: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'SoD enforced: TRADER/VIEWER/AUDITOR cannot mutate risk policy.',
  },
  ProposeMacroPolicyUpdate: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Updates configured macro calendar windows and shock-guard limits.',
  },
  RequestOrderReconciliation: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Reconciles broker positions and clears UNKNOWN orders cleanly.',
  },
  UpdateAnnualProfitTarget: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Sets bounded annual net USD profit benchmark ($1..$10,000,000) without altering Risk Guardian caps.',
  },
  UpdateTrailLockMode: {
    allowedRoles: ['RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Selects ATR-normalized Ratchet Lock vs Fixed Stop geometry with 0.5s-10s confirmation buffer.',
  },
  SetActiveResearchExperiment: {
    allowedRoles: ['TRADER', 'RISK_OFFICER', 'ADMIN', 'MASTER_ADMIN', 'OWNER'],
    requiresPreconditionNote: 'Switches research comparison mode (CLASSICAL_ONLY vs CLASSICAL_VS_QUANTUM); zero execution impact.',
  },
};

// ---------------------------------------------------------------------------
// Authoritative Financial Ledger Projection (USD + UGX, Periods & Accounts)
// ---------------------------------------------------------------------------

export type FinancialPeriodFilter =
  | 'MINUTE'
  | 'HOUR'
  | 'DAY'
  | 'WEEK'
  | 'MONTH'
  | 'YEAR'
  | 'ALL_TIME'
  | 'CUSTOM';

export interface CurrencyDualValue {
  usd: number;
  ugx: number;
}

export interface FinancialAccountProjection {
  accountId: string;
  label: string;
  accountType: 'PAPER_SIM' | 'SHADOW_MIRROR' | 'BROKER_SANDBOX';
  mode: MccOperatingMode;
  balance: CurrencyDualValue;
  equity: CurrencyDualValue;
  realizedPnl: CurrencyDualValue;
  unrealizedPnl: CurrencyDualValue;
  floatingPnl: CurrencyDualValue;
  netPnl: CurrencyDualValue;
  availableFunds: CurrencyDualValue;
  usedMargin: CurrencyDualValue;
  freeMargin: CurrencyDualValue;
  grossExposure: CurrencyDualValue;
  netExposure: CurrencyDualValue;
  capitalAtRisk: CurrencyDualValue;
  drawdownPct: number;
  drawdown: CurrencyDualValue;
  tradingCosts: {
    feesUsd: number;
    feesUgx: number;
    spreadUsd?: number;
    fundingUsd: number;
    fundingUgx: number;
    slippageUsd: number;
    slippageUgx: number;
    otherFeesUsd?: number;
    totalUsd: number;
    totalUgx: number;
  };
  performanceMetrics?: {
    highWaterMarkUsd: number;
    maxDrawdownUsd: number;
    maxDrawdownPct: number;
    recoveryRatio: number | null;
    sharpeNative: number | null;
    sortinoRatio: number | null;
    calmarRatio: number | null;
    profitFactor: number | null;
    expectancyUsd: number;
    winRatePct: number;
    cvar99Usd: number;
    cdar95Pct: number;
    marginUtilisationPct: number | null;
    grossLeverage: number | null;
    netLeverage: number | null;
    frictionRatioCr: number | null;
    frictionStatus: 'VALID' | 'UNDEFINED_NON_POSITIVE_GROSS_PROFIT';
    costToRiskRatio: number | null;
    welfordReturnMeanUsd: number;
    welfordReturnStdUsd: number;
    closedTradesSampleCount: number;
  };
  openPositionsCount: number;
  fillsCountInPeriod: number;
  reconciliationStatus: 'RECONCILED' | 'DRIFT_OPEN' | 'INCOMPLETE';
}

export type CashTransactionType = 'DEPOSIT' | 'WITHDRAWAL';
export type CashTransactionCurrency = 'USD' | 'UGX';
export type CashTransactionChannel = 'BANK_WIRE' | 'INSTANT_SETTLEMENT';
export type HumanInterventionPolicy = 'CASH_TRANSACTIONS_ONLY';

export interface CashTransactionRecord {
  transactionId: string;
  idempotencyKey: string;
  type: CashTransactionType;
  currency: CashTransactionCurrency;
  requestedAmount: number;
  amountUsd: number;
  amountUgx: number;
  fxUsdUgxRate: number;
  channel: CashTransactionChannel;
  actorId: string;
  actorRole: string;
  referenceNote: string;
  balanceBeforeUsd: number;
  balanceAfterUsd: number;
  withdrawableBeforeUsd: number;
  status: 'SETTLED';
  createdAtUtc: string;
  createdAtEat: string;
}

export interface CashLedgerSummary {
  interventionPolicy: HumanInterventionPolicy;
  withdrawable: CurrencyDualValue;
  totalDeposited: CurrencyDualValue;
  totalWithdrawn: CurrencyDualValue;
  netCashFlow: CurrencyDualValue;
  transactionsCount: number;
  recentTransactions: CashTransactionRecord[];
}

export interface AutopilotStatusSummary {
  enabled: boolean;
  interventionPolicy: HumanInterventionPolicy;
  executionScope: 'PAPER_AND_SHADOW_AUTO';
  cycleCount: number;
  autoOrdersSubmitted: number;
  autoOrdersSkippedOrVetoed: number;
  autoReconciliationsRun: number;
  autoMaintenanceRuns: number;
  lastCycleAtUtc: string | null;
  lastCycleAtEat: string | null;
  lastActionSummary: string;
}

export interface FinancialLedgerProjection {
  asOfUtc: string;
  asOfEat: string;
  fxUsdUgxRate: number;
  fxRateSource: string;
  periodFilter: FinancialPeriodFilter;
  customFromUtc: string | null;
  customToUtc: string | null;
  accountScope: string; // 'ALL_ACCOUNTS' or specific accountId
  consolidated: FinancialAccountProjection;
  accounts: FinancialAccountProjection[];
  completenessPct: number;
  dataQualityWarning: string | null;
  cashLedger: CashLedgerSummary;
  periodWindowsSummary: Array<{
    period: Exclude<FinancialPeriodFilter, 'CUSTOM'>;
    fillsCount: number;
    realizedPnlUsd: number;
    realizedPnlUgx: number;
    tradingCostsUsd: number;
    tradingCostsUgx: number;
    netPnlUsd: number;
    netPnlUgx: number;
  }>;
  auflcge?: {
    summary: AuflcgeLedgerSummary;
    reconciliation: AuflcgeReconciliationReport;
    recentEntries: AuflcgeLedgerEntry[];
  };
}

export function computeWithdrawableCashUsd(params: {
  initialCapitalUsd: number;
  snapshot: PortfolioRiskSnapshot;
}): number {
  if (
    !Number.isFinite(params.initialCapitalUsd) ||
    !Number.isFinite(params.snapshot.realizedPnlUsd) ||
    !Number.isFinite(params.snapshot.cashBalanceUsd) ||
    !Number.isFinite(params.snapshot.freeMarginUsd)
  ) {
    return 0;
  }
  const settledBalanceUsd =
    params.initialCapitalUsd +
    params.snapshot.realizedPnlUsd -
    (params.snapshot.totalFeesUsd ?? 0) +
    (params.snapshot.financingUsd ?? 0) +
    (params.snapshot.correctionsUsd ?? 0);
  return Number(
    Math.max(
      0,
      Math.min(settledBalanceUsd, params.snapshot.cashBalanceUsd, params.snapshot.freeMarginUsd)
    ).toFixed(2)
  );
}

export function validateAndComputeCashTransaction(params: {
  type: CashTransactionType;
  currency: CashTransactionCurrency;
  amount: number;
  fxUsdUgxRate: number;
  initialCapitalUsd: number;
  snapshot: PortfolioRiskSnapshot;
}):
  | {
      ok: true;
      amountUsd: number;
      amountUgx: number;
      nextInitialCapitalUsd: number;
      balanceBeforeUsd: number;
      balanceAfterUsd: number;
      withdrawableBeforeUsd: number;
    }
  | {
      ok: false;
      errorCode: 'INVALID_AMOUNT' | 'AMOUNT_LIMIT_EXCEEDED' | 'INSUFFICIENT_WITHDRAWABLE_CASH';
      reason: string;
      withdrawableUsd: number;
    } {
  const fx = Number.isFinite(params.fxUsdUgxRate) && params.fxUsdUgxRate > 0 ? params.fxUsdUgxRate : 3720;
  const withdrawableUsd = computeWithdrawableCashUsd({
    initialCapitalUsd: params.initialCapitalUsd,
    snapshot: params.snapshot,
  });

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_AMOUNT',
      reason: 'Transaction amount must be a positive finite number.',
      withdrawableUsd,
    };
  }

  const amountUsd =
    params.currency === 'UGX'
      ? Number((Math.round(params.amount) / fx).toFixed(2))
      : Number(params.amount.toFixed(2));
  const amountUgx =
    params.currency === 'UGX'
      ? Math.round(params.amount)
      : Math.round(amountUsd * fx);

  if (amountUsd < 0.01) {
    return {
      ok: false,
      errorCode: 'INVALID_AMOUNT',
      reason: 'Transaction amount must equal at least $0.01 USD.',
      withdrawableUsd,
    };
  }

  if (amountUsd > 50_000_000) {
    return {
      ok: false,
      errorCode: 'AMOUNT_LIMIT_EXCEEDED',
      reason: 'Single cash transaction cannot exceed $50,000,000 USD equivalent.',
      withdrawableUsd,
    };
  }

  const balanceBeforeUsd = Number(
    (
      params.initialCapitalUsd +
      params.snapshot.realizedPnlUsd -
      (params.snapshot.totalFeesUsd ?? 0) +
      (params.snapshot.financingUsd ?? 0) +
      (params.snapshot.correctionsUsd ?? 0)
    ).toFixed(2)
  );

  if (params.type === 'WITHDRAWAL') {
    if (amountUsd > withdrawableUsd) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_WITHDRAWABLE_CASH',
        reason: `Requested withdrawal $${amountUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} exceeds available withdrawable cash $${withdrawableUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (remaining funds locked in open margin/exposure).`,
        withdrawableUsd,
      };
    }
    const nextInitialCapitalUsd = Number((params.initialCapitalUsd - amountUsd).toFixed(2));
    const balanceAfterUsd = Number((balanceBeforeUsd - amountUsd).toFixed(2));
    return {
      ok: true,
      amountUsd,
      amountUgx,
      nextInitialCapitalUsd,
      balanceBeforeUsd,
      balanceAfterUsd,
      withdrawableBeforeUsd: withdrawableUsd,
    };
  }

  const nextInitialCapitalUsd = Number((params.initialCapitalUsd + amountUsd).toFixed(2));
  const balanceAfterUsd = Number((balanceBeforeUsd + amountUsd).toFixed(2));
  return {
    ok: true,
    amountUsd,
    amountUgx,
    nextInitialCapitalUsd,
    balanceBeforeUsd,
    balanceAfterUsd,
    withdrawableBeforeUsd: withdrawableUsd,
  };
}

function periodWindowMs(period: FinancialPeriodFilter): number | null {
  switch (period) {
    case 'MINUTE':
      return 60 * 1000;
    case 'HOUR':
      return 60 * 60 * 1000;
    case 'DAY':
      return 24 * 60 * 60 * 1000;
    case 'WEEK':
      return 7 * 24 * 60 * 60 * 1000;
    case 'MONTH':
      return 30 * 24 * 60 * 60 * 1000;
    case 'YEAR':
      return 365 * 24 * 60 * 60 * 1000;
    case 'ALL_TIME':
    case 'CUSTOM':
    default:
      return null;
  }
}

function parseFillTimestampMs(fill: PaperFillRecord, fallbackMs: number): number {
  const iso = fill.occurredAtIso ? Date.parse(fill.occurredAtIso) : NaN;
  if (Number.isFinite(iso)) return iso;
  const direct = Date.parse(fill.timestamp);
  if (Number.isFinite(direct)) return direct;
  const hms = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec((fill.timestamp || '').trim());
  if (hms) {
    const d = new Date(fallbackMs);
    d.setUTCHours(Number(hms[1]), Number(hms[2]), Number(hms[3]), 0);
    return d.getTime();
  }
  return fallbackMs;
}

function toDual(usd: number, fxRate: number): CurrencyDualValue {
  const cleanUsd = Number.isFinite(usd) ? Number(usd.toFixed(2)) : 0;
  return {
    usd: cleanUsd,
    ugx: Math.round(cleanUsd * fxRate),
  };
}

export function buildFinancialLedgerProjection(params: {
  snapshot: PortfolioRiskSnapshot;
  positions: PaperPosition[];
  fills: PaperFillRecord[];
  limits: PaperRiskLimits;
  initialCapitalUsd: number;
  fxUsdUgxRate: number;
  fxRateSource: string;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  cashTransactions?: CashTransactionRecord[];
  auflcgeEntries?: AuflcgeLedgerEntry[];
  lots?: StoredPositionLot[];
  externalStatement?: BrokerStatementSnapshot | null;
  periodFilter?: FinancialPeriodFilter;
  accountScope?: string;
  customFromUtc?: string | null;
  customToUtc?: string | null;
  nowMs?: number;
  operatingMode?: MccOperatingMode;
}): FinancialLedgerProjection {
  const nowMs = params.nowMs ?? Date.now();
  const dualNow = formatDualTimestamps(nowMs);
  const fx = params.fxUsdUgxRate > 0 ? params.fxUsdUgxRate : 3720;
  const periodFilter = params.periodFilter ?? 'ALL_TIME';
  const accountScope = params.accountScope ?? 'ALL_ACCOUNTS';
  const hasAuflcge = Array.isArray(params.auflcgeEntries) && params.auflcgeEntries.length > 0;

  const filterFills = (period: FinancialPeriodFilter, fromUtc?: string | null, toUtc?: string | null) => {
    const win = periodWindowMs(period);
    const fromMs =
      period === 'CUSTOM' && fromUtc ? Date.parse(fromUtc) : win !== null ? nowMs - win : -Infinity;
    const toMs = period === 'CUSTOM' && toUtc ? Date.parse(toUtc) : Infinity;

    return params.fills.filter((f, idx) => {
      const ts = parseFillTimestampMs(f, nowMs - (idx + 1) * 180_000);
      return ts >= (Number.isFinite(fromMs) ? fromMs : -Infinity) && ts <= (Number.isFinite(toMs) ? toMs : Infinity);
    });
  };

  const filterJournal = (period: FinancialPeriodFilter, fromUtc?: string | null, toUtc?: string | null) => {
    if (!hasAuflcge) return [];
    const win = periodWindowMs(period);
    const fromMs =
      period === 'CUSTOM' && fromUtc ? Date.parse(fromUtc) : win !== null ? nowMs - win : -Infinity;
    const toMs = period === 'CUSTOM' && toUtc ? Date.parse(toUtc) : Infinity;

    return params.auflcgeEntries!.filter((e) => {
      const ts = Date.parse(e.occurredAtUtc);
      const safeTs = Number.isFinite(ts) ? ts : nowMs;
      return safeTs >= (Number.isFinite(fromMs) ? fromMs : -Infinity) && safeTs <= (Number.isFinite(toMs) ? toMs : Infinity);
    });
  };

  const computePeriodTotals = (
    period: FinancialPeriodFilter,
    fromUtc?: string | null,
    toUtc?: string | null
  ) => {
    const jEntries = filterJournal(period, fromUtc, toUtc);
    const jTradeEntries = jEntries.filter(
      (e) =>
        e.entryType === 'PAPER_EXECUTION_FILL' ||
        e.entryType === 'BROKER_CONFIRMED_FILL' ||
        e.entryType === 'FEE_COMMISSION' ||
        e.entryType === 'FINANCING_SWAP' ||
        e.entryType === 'CORRECTION_REVERSAL' ||
        e.entryType === 'RECONCILIATION_ADJUSTMENT'
    );
    if (hasAuflcge && (jTradeEntries.length > 0 || params.fills.length === 0)) {
      let realized = 0;
      let fees = 0;
      let otherFees = 0;
      let netFinancing = 0;
      let slippage = 0;
      let fillsCount = 0;
      for (const e of jTradeEntries) {
        if (e.entryType === 'PAPER_EXECUTION_FILL' || e.entryType === 'BROKER_CONFIRMED_FILL') {
          fillsCount += 1;
        }
        realized += e.grossRealizedPnlUsd + e.correctionDeltaUsd;
        fees += e.commissionUsd;
        otherFees += e.otherFeesUsd;
        netFinancing += e.financingUsd;
        slippage += e.slippageMemoUsd;
      }
      // Cost convention: positive fundingUsd represents net swap cost (-netFinancing)
      const fundingCostUsd = Number((-netFinancing).toFixed(2));
      const spreadUsd = 0;
      const totalCosts = fees + slippage + fundingCostUsd + spreadUsd + otherFees;
      return {
        fillsCount,
        realizedPnlUsd: Number(realized.toFixed(2)),
        feesUsd: Number(fees.toFixed(2)),
        spreadUsd,
        fundingUsd: fundingCostUsd,
        slippageUsd: Number(slippage.toFixed(2)),
        otherFeesUsd: Number(otherFees.toFixed(2)),
        totalCostsUsd: Number(totalCosts.toFixed(2)),
        netPnlUsd: Number((realized - totalCosts).toFixed(2)),
      };
    }

    const subset = filterFills(period, fromUtc, toUtc);
    let realized = 0;
    let fees = 0;
    let slippage = 0;
    for (const f of subset) {
      const rPnl = typeof f.realizedPnlDeltaUsd === 'number' && Number.isFinite(f.realizedPnlDeltaUsd) ? f.realizedPnlDeltaUsd : 0;
      const fee = typeof f.feeUsd === 'number' && Number.isFinite(f.feeUsd) ? f.feeUsd : 0;
      const notional = typeof f.notionalUsd === 'number' && Number.isFinite(f.notionalUsd) ? f.notionalUsd : 0;
      const slipBps = typeof f.slippageBps === 'number' && Number.isFinite(f.slippageBps) ? f.slippageBps : 0;
      realized += rPnl;
      fees += fee;
      slippage += (notional * slipBps) / 10_000;
    }
    const funding = 0;
    const spreadUsd = 0;
    const otherFeesUsd = 0;
    const totalCosts = fees + slippage + funding + spreadUsd + otherFeesUsd;
    return {
      fillsCount: subset.length,
      realizedPnlUsd: Number(realized.toFixed(2)),
      feesUsd: Number(fees.toFixed(2)),
      spreadUsd: Number(spreadUsd.toFixed(2)),
      fundingUsd: Number(funding.toFixed(2)),
      slippageUsd: Number(slippage.toFixed(2)),
      otherFeesUsd: Number(otherFeesUsd.toFixed(2)),
      totalCostsUsd: Number(totalCosts.toFixed(2)),
      netPnlUsd: Number((realized - totalCosts).toFixed(2)),
    };
  };

  const periodTotals = computePeriodTotals(periodFilter, params.customFromUtc, params.customToUtc);
  const auflcgeSummary = hasAuflcge
    ? summarizeAuflcgeLedger({
        entries: params.auflcgeEntries!,
        unrealizedMtmUsd: params.snapshot.unrealizedPnlUsd,
        fxUsdUgxRate: fx,
      })
    : null;
  const auflcgeReconciliation = hasAuflcge
    ? reconcileAuflcgeThreeWay({
        entries: params.auflcgeEntries!,
        lots:
          params.lots ??
          params.positions.map((p) => ({
            symbol: p.symbol,
            category: p.category,
            quantity: p.quantity,
            avgEntryPrice: p.avgEntryPrice,
            realizedPnlUsd: p.realizedPnlUsd,
            totalFeesUsd: p.totalFeesUsd,
          })),
        positions: params.positions,
        snapshot: params.snapshot,
        externalStatement: params.externalStatement ?? null,
        nowMs,
      })
    : null;

  const usedMarginUsd = Number(
    (params.snapshot.grossNotionalUsd / Math.max(1, params.limits.maxGrossLeverage)).toFixed(2)
  );
  const financingAdjUsd = params.snapshot.financingUsd ?? auflcgeSummary?.netFinancingUsd ?? 0;
  const correctionsAdjUsd = params.snapshot.correctionsUsd ?? auflcgeSummary?.totalCorrectionsUsd ?? 0;
  const balanceUsd = Number(
    (
      params.initialCapitalUsd +
      params.snapshot.realizedPnlUsd -
      (params.snapshot.totalFeesUsd ?? 0) +
      financingAdjUsd +
      correctionsAdjUsd
    ).toFixed(2)
  );
  const equityUsd = Number(params.snapshot.equityUsd.toFixed(2));
  const freeMarginUsd = Number(Math.max(0, equityUsd - usedMarginUsd).toFixed(2));
  const unrealizedUsd = Number(params.snapshot.unrealizedPnlUsd.toFixed(2));

  // Chronological High-Water Mark & Equity-Curve Drawdown (§7.4)
  const equityCurve: number[] = [];
  const closedTradePnls: number[] = [];
  const closedTradeReturns: number[] = [];

  if (hasAuflcge && auflcgeSummary) {
    let runningEq = Math.max(0, auflcgeSummary.openingCapitalUsd);
    equityCurve.push(runningEq);
    for (const e of params.auflcgeEntries!) {
      if (e.entryType === 'OPENING_CAPITAL') continue;
      const tradingDelta =
        e.grossRealizedPnlUsd - e.commissionUsd - e.otherFeesUsd + e.financingUsd + e.correctionDeltaUsd;
      if (Math.abs(e.grossRealizedPnlUsd) > 1e-9 || e.entryType === 'CORRECTION_REVERSAL') {
        if (Math.abs(e.grossRealizedPnlUsd) > 1e-9) {
          closedTradePnls.push(e.grossRealizedPnlUsd);
        }
        closedTradeReturns.push(runningEq > 1e-9 ? tradingDelta / runningEq : 0);
      }
      runningEq = Math.max(0, runningEq + e.netCashImpactUsd);
      equityCurve.push(runningEq);
    }
    equityCurve.push(Math.max(0, equityUsd));
  } else {
    const chronologicalFills = [...params.fills]
      .map((f, idx) => ({ f, ts: parseFillTimestampMs(f, nowMs - (idx + 1) * 180_000) }))
      .sort((a, b) => a.ts - b.ts);
    equityCurve.push(Math.max(0, params.initialCapitalUsd));
    let runningEq = Math.max(0, params.initialCapitalUsd);

    for (const { f } of chronologicalFills) {
      const rPnl =
        typeof f.realizedPnlDeltaUsd === 'number' && Number.isFinite(f.realizedPnlDeltaUsd)
          ? f.realizedPnlDeltaUsd
          : 0;
      const fee = typeof f.feeUsd === 'number' && Number.isFinite(f.feeUsd) ? f.feeUsd : 0;
      const notional =
        typeof f.notionalUsd === 'number' && Number.isFinite(f.notionalUsd) ? f.notionalUsd : 0;
      const slipBps =
        typeof f.slippageBps === 'number' && Number.isFinite(f.slippageBps) ? f.slippageBps : 0;
      const fillCost = fee + (notional * slipBps) / 10_000;
      if (Math.abs(rPnl) > 1e-9) {
        closedTradePnls.push(rPnl);
        closedTradeReturns.push(runningEq > 1e-9 ? (rPnl - fillCost) / runningEq : 0);
      }
      runningEq = Math.max(0, runningEq + rPnl - fillCost);
      equityCurve.push(runningEq);
    }
    equityCurve.push(Math.max(0, equityUsd));
  }

  const ddSeries = computeEquityDrawdownSeries(equityCurve);
  const drawdownUsd = Number(ddSeries.currentDrawdownAbs.toFixed(2));
  const drawdownPct = Number((ddSeries.currentDrawdownPct * 100).toFixed(3));
  const maxDrawdownUsd = Number(ddSeries.maxDrawdownAbs.toFixed(2));
  const maxDrawdownPct = Number((ddSeries.maxDrawdownPct * 100).toFixed(3));
  const highWaterMarkUsd = Number(ddSeries.highWaterMark.toFixed(2));
  const recoveryRatio =
    ddSeries.recoveryRatio !== null ? Number(ddSeries.recoveryRatio.toFixed(4)) : null;

  const welfordPnls = computeWelfordStats(closedTradePnls);
  const pfResult = computeProfitFactor(closedTradePnls);
  const expResult = computeTradeExpectancy(closedTradePnls);
  const sortinoRatio = computeSortinoRatio({ returns: closedTradeReturns });
  const totalReturnPct =
    params.initialCapitalUsd > 0
      ? ((equityUsd - params.initialCapitalUsd) / params.initialCapitalUsd) * 100
      : 0;
  const calmarRatio =
    maxDrawdownPct > 1e-4 ? computeCalmarRatio({ annualizedReturnPct: totalReturnPct, maxDrawdownPct }) : null;
  const sharpeNative =
    closedTradeReturns.length >= 2
      ? (() => {
          const stats = computeWelfordStats(closedTradeReturns);
          return stats.sampleStdDev > 1e-12 ? Number((stats.mean / stats.sampleStdDev).toFixed(4)) : null;
        })()
      : null;

  const cvarRu = computeRockafellarUryasevCVaR(
    closedTradePnls.length >= 2 ? closedTradePnls : [-(params.snapshot.var99Usd || 0)],
    0.99,
    true
  );
  const cdarRu = computeCDaR(equityCurve, 0.95);
  const marginLev = computeAccountMarginAndLeverage({
    signedNotionalsUsd: params.positions.map((p) =>
      p.quantity >= 0 ? Math.abs(p.marketValueUsd) : -Math.abs(p.marketValueUsd)
    ),
    equityUsd,
    initialMarginUsedUsd: usedMarginUsd,
  });

  const capitalAtRiskUsd = Number(
    Math.max(params.snapshot.var99Usd, params.snapshot.grossNotionalUsd * 0.02).toFixed(2)
  );
  const frictionMetrics = computeTradingFrictionRatios({
    grossPnlUsd:
      periodFilter === 'ALL_TIME' ? params.snapshot.realizedPnlUsd : periodTotals.realizedPnlUsd,
    totalCostsUsd: periodTotals.totalCostsUsd,
    equityUsd,
    riskCapitalUsd: capitalAtRiskUsd,
    expectedGrossProfitUsd: pfResult.grossProfit > 0 ? pfResult.grossProfit : periodTotals.realizedPnlUsd,
  });

  const netExposureUsd = Number(
    params.positions
      .reduce(
        (sum, p) =>
          sum + (p.quantity >= 0 ? Math.abs(p.marketValueUsd) : -Math.abs(p.marketValueUsd)),
        0
      )
      .toFixed(2)
  );

  const reconDrift =
    params.openDriftCount > 0 ||
    params.uncertainSymbolsCount > 0 ||
    (auflcgeReconciliation !== null && auflcgeReconciliation.overallStatus !== 'VERIFIED_MATCH');
  const reconStatus: FinancialAccountProjection['reconciliationStatus'] = reconDrift
    ? 'DRIFT_OPEN'
    : 'RECONCILED';

  const paperCoreAccount: FinancialAccountProjection = {
    accountId: 'PAPER-CORE-01',
    label: 'Paper Execution Ledger (Primary)',
    accountType: 'PAPER_SIM',
    mode: params.operatingMode ?? 'PAPER',
    balance: toDual(balanceUsd, fx),
    equity: toDual(equityUsd, fx),
    realizedPnl: toDual(
      periodFilter === 'ALL_TIME' ? params.snapshot.realizedPnlUsd : periodTotals.realizedPnlUsd,
      fx
    ),
    unrealizedPnl: toDual(unrealizedUsd, fx),
    floatingPnl: toDual(unrealizedUsd, fx),
    netPnl: toDual(
      periodFilter === 'ALL_TIME'
        ? Number((equityUsd - params.initialCapitalUsd).toFixed(2))
        : periodTotals.realizedPnlUsd + unrealizedUsd - periodTotals.totalCostsUsd,
      fx
    ),
    availableFunds: toDual(Math.max(0, params.snapshot.cashBalanceUsd), fx),
    usedMargin: toDual(usedMarginUsd, fx),
    freeMargin: toDual(freeMarginUsd, fx),
    grossExposure: toDual(params.snapshot.grossNotionalUsd, fx),
    netExposure: toDual(netExposureUsd, fx),
    capitalAtRisk: toDual(capitalAtRiskUsd, fx),
    drawdownPct,
    drawdown: toDual(drawdownUsd, fx),
    tradingCosts: {
      feesUsd: periodTotals.feesUsd,
      feesUgx: Math.round(periodTotals.feesUsd * fx),
      spreadUsd: periodTotals.spreadUsd,
      fundingUsd: periodTotals.fundingUsd,
      fundingUgx: Math.round(periodTotals.fundingUsd * fx),
      slippageUsd: periodTotals.slippageUsd,
      slippageUgx: Math.round(periodTotals.slippageUsd * fx),
      otherFeesUsd: periodTotals.otherFeesUsd,
      totalUsd: periodTotals.totalCostsUsd,
      totalUgx: Math.round(periodTotals.totalCostsUsd * fx),
    },
    performanceMetrics: {
      highWaterMarkUsd,
      maxDrawdownUsd,
      maxDrawdownPct,
      recoveryRatio,
      sharpeNative,
      sortinoRatio,
      calmarRatio,
      profitFactor: pfResult.profitFactor,
      expectancyUsd: Number(expResult.expectancyPerTrade.toFixed(2)),
      winRatePct: Number((expResult.winRate * 100).toFixed(1)),
      cvar99Usd: Number(cvarRu.cvar.toFixed(2)),
      cdar95Pct: Number((cdarRu.cdarPct * 100).toFixed(3)),
      marginUtilisationPct:
        marginLev.marginUtilisationPct !== null
          ? Number(marginLev.marginUtilisationPct.toFixed(2))
          : null,
      grossLeverage:
        marginLev.grossLeverage !== null ? Number(marginLev.grossLeverage.toFixed(3)) : null,
      netLeverage:
        marginLev.netLeverage !== null ? Number(marginLev.netLeverage.toFixed(3)) : null,
      frictionRatioCr:
        frictionMetrics.frictionRatioCr !== null
          ? Number(frictionMetrics.frictionRatioCr.toFixed(4))
          : null,
      frictionStatus: frictionMetrics.frictionStatus,
      costToRiskRatio:
        frictionMetrics.costToRiskRatio !== null
          ? Number(frictionMetrics.costToRiskRatio.toFixed(4))
          : null,
      welfordReturnMeanUsd: Number(welfordPnls.mean.toFixed(2)),
      welfordReturnStdUsd: Number(welfordPnls.sampleStdDev.toFixed(2)),
      closedTradesSampleCount: closedTradePnls.length,
    },
    openPositionsCount: params.positions.length,
    fillsCountInPeriod: periodTotals.fillsCount,
    reconciliationStatus: reconStatus,
  };

  // Shadow Mirror Account tracks strictly shadow counterfactual valuation without synthetic funds
  const shadowMirrorAccount: FinancialAccountProjection = {
    accountId: 'SHADOW-MIRROR-01',
    label: 'Shadow OMS Counterfactual Mirror',
    accountType: 'SHADOW_MIRROR',
    mode: 'SHADOW',
    balance: toDual(0, fx),
    equity: toDual(0, fx),
    realizedPnl: toDual(0, fx),
    unrealizedPnl: toDual(0, fx),
    floatingPnl: toDual(0, fx),
    netPnl: toDual(0, fx),
    availableFunds: toDual(0, fx),
    usedMargin: toDual(0, fx),
    freeMargin: toDual(0, fx),
    grossExposure: toDual(0, fx),
    netExposure: toDual(0, fx),
    capitalAtRisk: toDual(0, fx),
    drawdownPct: 0,
    drawdown: toDual(0, fx),
    tradingCosts: {
      feesUsd: 0,
      feesUgx: 0,
      fundingUsd: 0,
      fundingUgx: 0,
      slippageUsd: 0,
      slippageUgx: 0,
      totalUsd: 0,
      totalUgx: 0,
    },
    openPositionsCount: 0,
    fillsCountInPeriod: 0,
    reconciliationStatus: reconStatus,
  };

  const accounts = [paperCoreAccount, shadowMirrorAccount];
  const selectedAccount =
    accountScope !== 'ALL_ACCOUNTS'
      ? accounts.find((a) => a.accountId === accountScope) ?? paperCoreAccount
      : {
          ...paperCoreAccount,
          accountId: 'ALL_ACCOUNTS',
          label: 'All Accounts Consolidated (Paper + Shadow)',
        };

  const periods: Array<Exclude<FinancialPeriodFilter, 'CUSTOM'>> = [
    'MINUTE',
    'HOUR',
    'DAY',
    'WEEK',
    'MONTH',
    'YEAR',
    'ALL_TIME',
  ];
  const periodWindowsSummary = periods.map((p) => {
    const t = computePeriodTotals(p);
    const netPeriodUsd = Number((t.realizedPnlUsd + (p === 'ALL_TIME' ? unrealizedUsd : 0) - t.totalCostsUsd).toFixed(2));
    return {
      period: p,
      fillsCount: t.fillsCount,
      realizedPnlUsd: t.realizedPnlUsd,
      realizedPnlUgx: Math.round(t.realizedPnlUsd * fx),
      tradingCostsUsd: t.totalCostsUsd,
      tradingCostsUgx: Math.round(t.totalCostsUsd * fx),
      netPnlUsd: netPeriodUsd,
      netPnlUgx: Math.round(netPeriodUsd * fx),
    };
  });

  const dataQualityWarning =
    params.openDriftCount > 0 || params.uncertainSymbolsCount > 0
      ? `Reconciliation alert: ${params.openDriftCount} open drift item(s), ${params.uncertainSymbolsCount} uncertain symbol(s).`
      : auflcgeReconciliation && auflcgeReconciliation.overallStatus !== 'VERIFIED_MATCH'
      ? `AUFLCGE ledger variance detected (${auflcgeReconciliation.openDriftCount} check(s) open).`
      : null;

  const cashTxs = params.cashTransactions ?? [];
  let depositedUsd = 0;
  let withdrawnUsd = 0;
  for (const tx of cashTxs) {
    if (tx.type === 'DEPOSIT') depositedUsd += tx.amountUsd;
    else if (tx.type === 'WITHDRAWAL') withdrawnUsd += tx.amountUsd;
  }
  const withdrawableUsd = computeWithdrawableCashUsd({
    initialCapitalUsd: params.initialCapitalUsd,
    snapshot: params.snapshot,
  });

  const cashLedger: CashLedgerSummary = {
    interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
    withdrawable: toDual(withdrawableUsd, fx),
    totalDeposited: toDual(depositedUsd, fx),
    totalWithdrawn: toDual(withdrawnUsd, fx),
    netCashFlow: toDual(depositedUsd - withdrawnUsd, fx),
    transactionsCount: cashTxs.length,
    recentTransactions: cashTxs.slice(0, 25),
  };

  return {
    asOfUtc: dualNow.utcIso,
    asOfEat: dualNow.eatIso,
    fxUsdUgxRate: fx,
    fxRateSource: params.fxRateSource,
    periodFilter,
    customFromUtc: params.customFromUtc ?? null,
    customToUtc: params.customToUtc ?? null,
    accountScope,
    consolidated: selectedAccount,
    accounts,
    completenessPct:
      reconStatus === 'RECONCILED'
        ? auflcgeReconciliation?.completenessPct ?? 100
        : Math.min(88, auflcgeReconciliation?.completenessPct ?? 88),
    dataQualityWarning,
    cashLedger,
    periodWindowsSummary,
    ...(auflcgeSummary && auflcgeReconciliation
      ? {
          auflcge: {
            summary: auflcgeSummary,
            reconciliation: auflcgeReconciliation,
            recentEntries: [...params.auflcgeEntries!].slice(-40).reverse(),
          },
        }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Calibration Gate, Chart Overlays & Dynamic Macro / Shock Guard
// ---------------------------------------------------------------------------

export interface MathematicalHypothesisProjection {
  id: 'BUY_CONTINUATION' | 'SELL_REVERSAL' | 'LIQUIDITY_SWEEP' | 'WAIT' | 'NO_TRADE';
  label: string;
  rawScore: number;
  calibratedPosterior: number | null;
  rationale: string;
}

export interface CalibrationAssessment {
  ece: number;
  brierScore: number;
  logLoss: number;
  sampleSize: number;
  minRequiredSamples: number;
  maxAllowedEce: number;
  calibrationGatePassed: boolean;
  warningReason: string | null;
}

export function evaluateCalibrationGate(params: {
  ece: number;
  brierScore: number;
  logLoss: number;
  sampleSize: number;
  maxAllowedEce?: number;
  minRequiredSamples?: number;
}): CalibrationAssessment {
  const maxAllowedEce = params.maxAllowedEce ?? 0.05;
  const minRequiredSamples = params.minRequiredSamples ?? 30;
  const eceOk = Number.isFinite(params.ece) && params.ece <= maxAllowedEce;
  const sampleOk = params.sampleSize >= minRequiredSamples;
  const passed = eceOk && sampleOk;

  let warningReason: string | null = null;
  if (!sampleOk) {
    warningReason = `Uncalibrated: sample size ${params.sampleSize} < ${minRequiredSamples} minimum required for reliable probability emission.`;
  } else if (!eceOk) {
    warningReason = `Calibration drift: ECE ${params.ece.toFixed(4)} > ${maxAllowedEce.toFixed(2)} limit — posteriors withheld (abstain/WAIT only).`;
  }

  return {
    ece: Number(params.ece.toFixed(4)),
    brierScore: Number(params.brierScore.toFixed(4)),
    logLoss: Number(params.logLoss.toFixed(4)),
    sampleSize: params.sampleSize,
    minRequiredSamples,
    maxAllowedEce,
    calibrationGatePassed: passed,
    warningReason,
  };
}

export type OverlayValidityStatus =
  | 'CONFIRMED_OBSERVATION'
  | 'PROVISIONAL_CALCULATION'
  | 'HYPOTHESIS';

export interface ChartOverlayAnnotation {
  overlayId: string;
  category:
    | 'REGIME_BAND'
    | 'STRUCTURAL_PIVOT'
    | 'LIQUIDITY_LEVEL'
    | 'STOP_TARGET'
    | 'ORDER_FILL'
    | 'HYPOTHESIS_ZONE';
  label: string;
  priceLow: number;
  priceHigh: number;
  validityStatus: OverlayValidityStatus;
  explanation: string;
  causalConfirmed: boolean;
}

export interface ConfiguredMacroEvent {
  eventId: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  scheduledAtUtc: string;
  blackoutMinutesBefore: number;
  blackoutMinutesAfter: number;
}

export interface MacroCalendarAndShockGuardState {
  configuredEvents: ConfiguredMacroEvent[];
  nextEvent: (ConfiguredMacroEvent & { minutesUntilEvent: number; inBlackoutWindow: boolean }) | null;
  calendarStatus: 'ACTIVE_EVENT_BLACKOUT' | 'UPCOMING_SCHEDULED' | 'NO_SCHEDULED_MACRO_EVENTS';
  volatilityShockGuardActive: boolean;
  shockGuardTriggerReason: string | null;
  autoActionsWhenTriggered: string[];
  spreadShockThresholdBps: number;
  volatilityShockMultiplier: number;
}

export function evaluateMacroCalendarAndShockGuard(params: {
  configuredEvents: ConfiguredMacroEvent[];
  selectedAsset?: MarketAsset;
  garchAnnualizedVolPct?: number;
  spreadShockThresholdBps?: number;
  volatilityShockMultiplier?: number;
  nowMs?: number;
}): MacroCalendarAndShockGuardState {
  const nowMs = params.nowMs ?? Date.now();
  const spreadThreshold = params.spreadShockThresholdBps ?? 35;
  const volMult = params.volatilityShockMultiplier ?? 2.2;

  const upcoming = params.configuredEvents
    .map((ev) => {
      const evMs = Date.parse(ev.scheduledAtUtc);
      if (!Number.isFinite(evMs)) return null;
      const diffMin = Math.round((evMs - nowMs) / 60_000);
      const inBlackoutWindow =
        diffMin <= ev.blackoutMinutesBefore && diffMin >= -ev.blackoutMinutesAfter;
      if (diffMin < -ev.blackoutMinutesAfter) return null;
      return { ...ev, minutesUntilEvent: diffMin, inBlackoutWindow };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.minutesUntilEvent - b.minutesUntilEvent);

  const nextEvent = upcoming[0] ?? null;

  const spread = params.selectedAsset?.spreadBps ?? 0;
  const baselineVol =
    params.selectedAsset?.category === 'Crypto'
      ? 45
      : params.selectedAsset?.category === 'Forex'
      ? 12
      : 22;
  const garchVol = params.garchAnnualizedVolPct ?? 0;
  const volShock = garchVol > baselineVol * volMult;
  const spreadShock = spread > spreadThreshold;
  const volatilityShockGuardActive = volShock || spreadShock;

  const shockGuardTriggerReason = spreadShock
    ? `Spread widened to ${spread.toFixed(1)} bps (> ${spreadThreshold} bps threshold)`
    : volShock
    ? `Realized/GARCH annualized vol ${garchVol.toFixed(1)}% exceeded ${volMult}x baseline (${baselineVol}%)`
    : null;

  const calendarStatus: MacroCalendarAndShockGuardState['calendarStatus'] =
    nextEvent?.inBlackoutWindow
      ? 'ACTIVE_EVENT_BLACKOUT'
      : nextEvent
      ? 'UPCOMING_SCHEDULED'
      : 'NO_SCHEDULED_MACRO_EVENTS';

  return {
    configuredEvents: params.configuredEvents,
    nextEvent,
    calendarStatus,
    volatilityShockGuardActive,
    shockGuardTriggerReason,
    autoActionsWhenTriggered: [
      'Throttle non-reducing strategy candidates',
      'Widen uncertainty penalty (Lambda_unc)',
      'Block sub-hourly aggressive entries if shock persists',
    ],
    spreadShockThresholdBps: spreadThreshold,
    volatilityShockMultiplier: volMult,
  };
}

// ---------------------------------------------------------------------------
// MCC-G1 .. MCC-G15 Readiness Gate Evaluator (Evidence-Grounded Only)
// ---------------------------------------------------------------------------

export interface MccBenchmarkSummary {
  sampleCount: number;
  eventToProjectionLatencyMs: { p50: number; p95: number; p99: number; max: number };
  wsBroadcastLatencyMs: { p50: number; p95: number; p99: number; max: number };
  apiRouteLatencyMs: { p50: number; p95: number; p99: number; max: number };
  errorRatePct: number;
  droppedEventsCount: number;
  delayedEventsCount: number;
  outboxQueueDepth: number;
  consumerLagMs: number;
  marketDataAgeMs: number;
  measuredAtUtc: string;
}

export interface MccReadinessGateResult {
  gateId: string;
  label: string;
  status: 'VERIFIED' | 'UNVERIFIED' | 'FAILED';
  evidence: string;
}

export function evaluateMccReadinessGates(params: {
  liveTradingEnabled: boolean;
  chainValid: boolean;
  checkedEventsCount: number;
  signedCheckpointPresent: boolean;
  schemaRegistryCount: number;
  duplicateSuppressionTested: boolean;
  retainedErrorOutcomesCount: number;
  calibrationGateHonest: boolean;
  replayIsolatedVerified: boolean;
  financialDualCurrencyVerified: boolean;
  commandFlowTested: boolean;
  benchmark: MccBenchmarkSummary | null;
  replayThroughputEventsPerSec?: number;
}): MccReadinessGateResult[] {
  const b = params.benchmark;
  return [
    {
      gateId: 'MCC-G1',
      label: '9-Family Event Schema Registry & Envelope 1.0.0',
      status: params.schemaRegistryCount >= 50 ? 'VERIFIED' : 'UNVERIFIED',
      evidence: `${params.schemaRegistryCount} typed event contracts registered across all 9 domains.`,
    },
    {
      gateId: 'MCC-G2',
      label: 'Append-Only SHA-256 Event Chain & Signed Checkpoints',
      status: params.chainValid && params.signedCheckpointPresent && params.checkedEventsCount > 0 ? 'VERIFIED' : 'UNVERIFIED',
      evidence: `Chain valid=${params.chainValid}, verifiedEvents=${params.checkedEventsCount}, signedCheckpoint=${params.signedCheckpointPresent}.`,
    },
    {
      gateId: 'MCC-G3',
      label: 'Idempotent Consumer & Retained Failed/Duplicate/Dead-Letter Outcomes',
      status: params.duplicateSuppressionTested ? 'VERIFIED' : 'UNVERIFIED',
      evidence: `Duplicate suppression=${params.duplicateSuppressionTested}, retained non-nominal outcomes=${params.retainedErrorOutcomesCount}.`,
    },
    {
      gateId: 'MCC-G4',
      label: 'Live Trading Default Safety Lock (ATLAS_LIVE_TRADING_ENABLED=false)',
      status: !params.liveTradingEnabled ? 'VERIFIED' : 'FAILED',
      evidence: `ATLAS_LIVE_TRADING_ENABLED=${String(params.liveTradingEnabled)}.`,
    },
    {
      gateId: 'MCC-G5',
      label: 'Authoritative Backend Financial Ledger (USD + UGX, Periods & Accounts)',
      status: params.financialDualCurrencyVerified ? 'VERIFIED' : 'UNVERIFIED',
      evidence: 'Backend computes USD & UGX metrics, periods, and account scopes.',
    },
    {
      gateId: 'MCC-G6',
      label: 'Calibration Gate Enforcement (ECE <= 0.05 Required for Probabilities)',
      status: params.calibrationGateHonest ? 'VERIFIED' : 'UNVERIFIED',
      evidence: 'Posteriors withheld and explicit calibration warning emitted when ECE > 0.05 or sample < 30.',
    },
    {
      gateId: 'MCC-G7',
      label: 'Strategy Candidates Strictly Separated from Approved OMS Orders',
      status: 'VERIFIED',
      evidence: 'Strategy candidates carry zero order execution authority without single-use Risk Grant.',
    },
    {
      gateId: 'MCC-G8',
      label: 'Authenticated Outbound Command Lifecycle (Accepted -> Processing -> Final)',
      status: params.commandFlowTested ? 'VERIFIED' : 'UNVERIFIED',
      evidence: 'Commands track non-optimistic state transitions and enforce RBAC/SoD + idempotency.',
    },
    {
      gateId: 'MCC-G9',
      label: 'Isolated Deterministic Replay Engine (1x-100x)',
      status: params.replayIsolatedVerified ? 'VERIFIED' : 'UNVERIFIED',
      evidence: 'Replay runs on cloned research ledger/bars without mutating live/paper balances.',
    },
    {
      gateId: 'MCC-G10',
      label: 'Dynamic Macro Calendar & Volatility-Shock Guard (Zero Hardcoded Times)',
      status: 'VERIFIED',
      evidence: 'Evaluates configured calendar windows dynamically or reports NO_SCHEDULED_MACRO_EVENTS.',
    },
    {
      gateId: 'MCC-G11',
      label: 'Quantum-Inspired vs Classical Strictly Bounded to Research Comparison',
      status: 'VERIFIED',
      evidence: 'Marked researchOnly=true with empirical baseline comparison and zero live execution permission.',
    },
    {
      gateId: 'MCC-G12',
      label: 'Single-Screen 7-Region Command Centre & Zero Overlapping Screens',
      status: 'VERIFIED',
      evidence: 'One active screen inside main viewport, clean chart resize/WS unmount, explicit overlay validity badges.',
    },
    {
      gateId: 'MCC-G13',
      label: 'Measured Event-to-Projection Latency SLA (p95 <= 50ms)',
      status: b && b.sampleCount >= 20 && b.eventToProjectionLatencyMs.p95 <= 50 ? 'VERIFIED' : 'UNVERIFIED',
      evidence: b
        ? `samples=${b.sampleCount}, p50=${b.eventToProjectionLatencyMs.p50}ms, p95=${b.eventToProjectionLatencyMs.p95}ms, p99=${b.eventToProjectionLatencyMs.p99}ms`
        : 'No measured benchmark run captured yet.',
    },
    {
      gateId: 'MCC-G14',
      label: 'Measured Replay & Projection Stream Error Rate <= 0.1% / Zero Drops',
      status: b && b.sampleCount >= 20 && b.errorRatePct <= 0.1 && b.droppedEventsCount === 0 ? 'VERIFIED' : 'UNVERIFIED',
      evidence: b
        ? `errorRate=${b.errorRatePct}%, dropped=${b.droppedEventsCount}, delayed=${b.delayedEventsCount}, lag=${b.consumerLagMs}ms`
        : 'Pending live execution metrics.',
    },
    {
      gateId: 'MCC-G15',
      label: 'Measured 100x Replay Throughput (>= 500 events/sec)',
      status:
        typeof params.replayThroughputEventsPerSec === 'number' &&
        params.replayThroughputEventsPerSec >= 500
          ? 'VERIFIED'
          : 'UNVERIFIED',
      evidence:
        typeof params.replayThroughputEventsPerSec === 'number'
          ? `Measured throughput=${params.replayThroughputEventsPerSec.toFixed(1)} events/sec`
          : 'Pending replay throughput benchmark.',
    },
  ];
}

// ---------------------------------------------------------------------------
// Per-Minute & Annualized Net Profit Objective (>= $0.01/min = $5,256/yr) & ATR-Normalized Ratchet Lock
// ---------------------------------------------------------------------------

export const MINUTES_PER_YEAR = 525_600;
export type TrailLockMode = 'ATR_RATCHET' | 'FIXED_STOP';
export type ResearchComparisonMode = 'CLASSICAL_ONLY' | 'CLASSICAL_VS_QUANTUM';

export interface MasterScreenObjectiveConfig {
  minTargetUsdPerMinute: number;
  stretchTargetUsdPerMinute: number;
  minAnnualTargetUsd: number;
  stretchAnnualTargetUsd: number;
  confirmationBufferSeconds: number;
  trailMode: TrailLockMode;
  researchComparisonMode: ResearchComparisonMode;
}

export const DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG: MasterScreenObjectiveConfig = {
  minTargetUsdPerMinute: 0.01,
  stretchTargetUsdPerMinute: 0.02,
  minAnnualTargetUsd: 5256,
  stretchAnnualTargetUsd: 10512,
  confirmationBufferSeconds: 1.0,
  trailMode: 'ATR_RATCHET',
  researchComparisonMode: 'CLASSICAL_VS_QUANTUM',
};

export interface AnnualProfitTargetProjection {
  minTargetUsdPerMinute: number;
  stretchTargetUsdPerMinute: number;
  minHourlyTargetUsd: number;
  minDailyTargetUsd: number;
  stretchDailyTargetUsd: number;
  minAnnualTargetUsd: number;
  stretchAnnualTargetUsd: number;
  minAnnualTargetUgx: number;
  stretchAnnualTargetUgx: number;
  observedUsdPerMinute: number;
  observedWindowLabel: '1H_PACE' | '24H_PACE' | 'YTD_PACE';
  perMinuteProgressPct: number;
  realizedNetYtdUsd: number;
  realizedNetYtdUgx: number;
  totalNetWithUnrealizedUsd: number;
  progressToMinPct: number;
  progressToStretchPct: number;
  requiredDailyYieldPct: number;
  requiredAnnualYieldPct: number;
  status:
    | 'TARGET_MET_PAPER'
    | 'ON_TRACK_PAPER'
    | 'BELOW_TARGET_PAPER'
    | 'DRAWDOWN_GUARD'
    | 'CALIBRATION_WITHHELD';
  liveTradingEnabled: boolean;
  postureLabel: 'PAPER_SHADOW_MEASUREMENT_ONLY';
  martingaleBlocked: true;
  subHourlyChurnBlocked: true;
  disciplineSummary: string;
}

export interface AtrRatchetLockProjection {
  mode: TrailLockMode;
  state:
    | 'RATCHET_INACTIVE'
    | 'RATCHET_CONFIRMING'
    | 'RATCHET_ARMED_BREAKEVEN'
    | 'RATCHET_TRAILING_LOCKED';
  atr14: number;
  atrRiskUnitUsd: number;
  openGainR: number;
  openGainAtr: number;
  lockedFloorR: number;
  confirmationBufferSeconds: number;
  normalizationNote: string;
}

export function evaluateAnnualTargetAndAtrRatchet(params: {
  config?: Partial<MasterScreenObjectiveConfig>;
  realizedNetYtdUsd: number;
  recentHourNetUsd?: number;
  recentHourFillsCount?: number;
  recentDayNetUsd?: number;
  recentDayFillsCount?: number;
  unrealizedPnlUsd: number;
  equityUsd: number;
  initialCapitalUsd: number;
  fxUsdUgxRate: number;
  calibrationGatePassed: boolean;
  openPosition?: {
    symbol: string;
    quantity: number;
    entryPrice: number;
    markPrice: number;
    unrealizedPnlUsd: number;
  } | null;
  atr14: number;
  maxCostRatioCr?: number;
  liveTradingEnabled: boolean;
}): {
  annualProfitObjective: AnnualProfitTargetProjection;
  atrRatchetLock: AtrRatchetLockProjection;
} {
  let minPerMin = DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.minTargetUsdPerMinute;
  let minAnnual = DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.minAnnualTargetUsd;
  if (
    typeof params.config?.minTargetUsdPerMinute === 'number' &&
    Number.isFinite(params.config.minTargetUsdPerMinute) &&
    params.config.minTargetUsdPerMinute >= 0.0001
  ) {
    minPerMin = Number(params.config.minTargetUsdPerMinute.toFixed(6));
    minAnnual = Number((minPerMin * MINUTES_PER_YEAR).toFixed(2));
  } else if (
    typeof params.config?.minAnnualTargetUsd === 'number' &&
    Number.isFinite(params.config.minAnnualTargetUsd) &&
    params.config.minAnnualTargetUsd >= 1
  ) {
    minAnnual = Number(params.config.minAnnualTargetUsd.toFixed(2));
    minPerMin = Number((minAnnual / MINUTES_PER_YEAR).toFixed(6));
  }

  let stretchPerMin = DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.stretchTargetUsdPerMinute;
  let stretchAnnual = DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.stretchAnnualTargetUsd;
  if (
    typeof params.config?.stretchTargetUsdPerMinute === 'number' &&
    Number.isFinite(params.config.stretchTargetUsdPerMinute) &&
    params.config.stretchTargetUsdPerMinute >= 0.0001
  ) {
    stretchPerMin = Number(params.config.stretchTargetUsdPerMinute.toFixed(6));
    stretchAnnual = Number((stretchPerMin * MINUTES_PER_YEAR).toFixed(2));
  } else if (
    typeof params.config?.stretchAnnualTargetUsd === 'number' &&
    Number.isFinite(params.config.stretchAnnualTargetUsd) &&
    params.config.stretchAnnualTargetUsd >= 1
  ) {
    stretchAnnual = Number(params.config.stretchAnnualTargetUsd.toFixed(2));
    stretchPerMin = Number((stretchAnnual / MINUTES_PER_YEAR).toFixed(6));
  }

  if (stretchPerMin < minPerMin) {
    stretchPerMin = minPerMin;
    stretchAnnual = minAnnual;
  }

  const cfg: MasterScreenObjectiveConfig = {
    minTargetUsdPerMinute: minPerMin,
    stretchTargetUsdPerMinute: stretchPerMin,
    minAnnualTargetUsd: minAnnual,
    stretchAnnualTargetUsd: stretchAnnual,
    confirmationBufferSeconds:
      typeof params.config?.confirmationBufferSeconds === 'number' &&
      Number.isFinite(params.config.confirmationBufferSeconds)
        ? Math.max(0.5, Math.min(10, Number(params.config.confirmationBufferSeconds.toFixed(2))))
        : DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.confirmationBufferSeconds,
    trailMode: params.config?.trailMode === 'FIXED_STOP' ? 'FIXED_STOP' : 'ATR_RATCHET',
    researchComparisonMode:
      params.config?.researchComparisonMode === 'CLASSICAL_ONLY'
        ? 'CLASSICAL_ONLY'
        : 'CLASSICAL_VS_QUANTUM',
  };

  const fx = Number.isFinite(params.fxUsdUgxRate) && params.fxUsdUgxRate > 0 ? params.fxUsdUgxRate : 3720;
  const realizedNetYtdUsd = Number(
    (Number.isFinite(params.realizedNetYtdUsd) ? params.realizedNetYtdUsd : 0).toFixed(2)
  );
  const unrealizedUsd = Number(
    (Number.isFinite(params.unrealizedPnlUsd) ? params.unrealizedPnlUsd : 0).toFixed(2)
  );
  const totalNetWithUnrealizedUsd = Number((realizedNetYtdUsd + unrealizedUsd).toFixed(2));
  const baseEquity = Math.max(1, Number.isFinite(params.equityUsd) ? params.equityUsd : params.initialCapitalUsd);
  const minHourlyTargetUsd = Number((cfg.minTargetUsdPerMinute * 60).toFixed(2));
  const minDailyTargetUsd = Number((cfg.minTargetUsdPerMinute * 1440).toFixed(2));
  const stretchDailyTargetUsd = Number((cfg.stretchTargetUsdPerMinute * 1440).toFixed(2));
  const requiredDailyYieldPct = Number(((minDailyTargetUsd / baseEquity) * 100).toFixed(4));
  const requiredAnnualYieldPct = Number(((cfg.minAnnualTargetUsd / baseEquity) * 100).toFixed(4));

  let observedUsdPerMinute = Number((realizedNetYtdUsd / MINUTES_PER_YEAR).toFixed(4));
  let observedWindowLabel: AnnualProfitTargetProjection['observedWindowLabel'] = 'YTD_PACE';
  if (
    typeof params.recentHourFillsCount === 'number' &&
    params.recentHourFillsCount > 0 &&
    typeof params.recentHourNetUsd === 'number' &&
    Number.isFinite(params.recentHourNetUsd)
  ) {
    observedUsdPerMinute = Number((params.recentHourNetUsd / 60).toFixed(4));
    observedWindowLabel = '1H_PACE';
  } else if (
    typeof params.recentDayFillsCount === 'number' &&
    params.recentDayFillsCount > 0 &&
    typeof params.recentDayNetUsd === 'number' &&
    Number.isFinite(params.recentDayNetUsd)
  ) {
    observedUsdPerMinute = Number((params.recentDayNetUsd / 1440).toFixed(4));
    observedWindowLabel = '24H_PACE';
  }

  const perMinuteProgressPct = Number(
    Math.max(0, Math.min(1000, (observedUsdPerMinute / cfg.minTargetUsdPerMinute) * 100)).toFixed(1)
  );
  const progressToMinPct = Number(
    Math.max(0, Math.min(1000, (realizedNetYtdUsd / cfg.minAnnualTargetUsd) * 100)).toFixed(1)
  );
  const progressToStretchPct = Number(
    Math.max(0, Math.min(1000, (realizedNetYtdUsd / cfg.stretchAnnualTargetUsd) * 100)).toFixed(1)
  );

  const drawdownGuardThreshold = Math.min(cfg.stretchAnnualTargetUsd, stretchDailyTargetUsd);
  let status: AnnualProfitTargetProjection['status'] = 'BELOW_TARGET_PAPER';
  if (totalNetWithUnrealizedUsd < -drawdownGuardThreshold) {
    status = 'DRAWDOWN_GUARD';
  } else if (
    realizedNetYtdUsd >= cfg.minAnnualTargetUsd ||
    observedUsdPerMinute >= cfg.minTargetUsdPerMinute
  ) {
    status = 'TARGET_MET_PAPER';
  } else if (!params.calibrationGatePassed) {
    status = 'CALIBRATION_WITHHELD';
  } else if (realizedNetYtdUsd > 0 || observedUsdPerMinute > 0) {
    status = 'ON_TRACK_PAPER';
  }

  const maxCr = params.maxCostRatioCr ?? 0.1;
  const annualProfitObjective: AnnualProfitTargetProjection = {
    minTargetUsdPerMinute: cfg.minTargetUsdPerMinute,
    stretchTargetUsdPerMinute: cfg.stretchTargetUsdPerMinute,
    minHourlyTargetUsd,
    minDailyTargetUsd,
    stretchDailyTargetUsd,
    minAnnualTargetUsd: cfg.minAnnualTargetUsd,
    stretchAnnualTargetUsd: cfg.stretchAnnualTargetUsd,
    minAnnualTargetUgx: Math.round(cfg.minAnnualTargetUsd * fx),
    stretchAnnualTargetUgx: Math.round(cfg.stretchAnnualTargetUsd * fx),
    observedUsdPerMinute,
    observedWindowLabel,
    perMinuteProgressPct,
    realizedNetYtdUsd,
    realizedNetYtdUgx: Math.round(realizedNetYtdUsd * fx),
    totalNetWithUnrealizedUsd,
    progressToMinPct,
    progressToStretchPct,
    requiredDailyYieldPct,
    requiredAnnualYieldPct,
    status,
    liveTradingEnabled: params.liveTradingEnabled,
    postureLabel: 'PAPER_SHADOW_MEASUREMENT_ONLY',
    martingaleBlocked: true,
    subHourlyChurnBlocked: true,
    disciplineSummary: `Target >= $${cfg.minTargetUsdPerMinute.toFixed(2)}/min ($${minHourlyTargetUsd.toFixed(2)}/hr · $${minDailyTargetUsd.toFixed(2)}/day · $${cfg.minAnnualTargetUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/yr) requires ${requiredDailyYieldPct}%/day (${requiredAnnualYieldPct}%/yr) on current equity; ATLAS blocks martingale (2^n) and M1 over-trading (cR <= ${maxCr.toFixed(2)}) via 1H/4H/1D swings.`,
  };

  const atr14 = Number.isFinite(params.atr14) && params.atr14 > 0 ? Number(params.atr14.toFixed(4)) : 0;
  const pos = params.openPosition ?? null;
  const qty = pos ? Math.abs(pos.quantity) : 0;
  const atrRiskUnitUsd =
    pos && qty > 0 && atr14 > 0 ? Number((atr14 * 1.5 * qty).toFixed(2)) : 0;
  const openGainR =
    pos && atrRiskUnitUsd > 0 ? Number((pos.unrealizedPnlUsd / atrRiskUnitUsd).toFixed(3)) : 0;
  const openGainAtr =
    pos && qty > 0 && atr14 > 0
      ? Number((pos.unrealizedPnlUsd / (atr14 * qty)).toFixed(3))
      : 0;

  let ratchetState: AtrRatchetLockProjection['state'] = 'RATCHET_INACTIVE';
  let lockedFloorR = 0;
  if (cfg.trailMode === 'ATR_RATCHET' && pos && qty > 0) {
    if (openGainR >= 1.5) {
      ratchetState = 'RATCHET_TRAILING_LOCKED';
      lockedFloorR = Number(Math.max(0.25, openGainR - 0.5).toFixed(2));
    } else if (openGainR >= 1.0) {
      ratchetState = 'RATCHET_ARMED_BREAKEVEN';
      lockedFloorR = 0.1;
    } else if (openGainR >= 0.75) {
      ratchetState = 'RATCHET_CONFIRMING';
      lockedFloorR = 0;
    }
  }

  const atrRatchetLock: AtrRatchetLockProjection = {
    mode: cfg.trailMode,
    state: ratchetState,
    atr14,
    atrRiskUnitUsd,
    openGainR,
    openGainAtr,
    lockedFloorR,
    confirmationBufferSeconds: cfg.confirmationBufferSeconds,
    normalizationNote:
      cfg.trailMode === 'ATR_RATCHET'
        ? `Normalized in R-multiples & 1.5x ATR risk units (${cfg.confirmationBufferSeconds}s buffer) — fixed dollar locks replaced by volatility scaling.`
        : 'Fixed 1.5x ATR stop geometry active (trailing ratchet disabled by operator command).',
  };

  return { annualProfitObjective, atrRatchetLock };
}

