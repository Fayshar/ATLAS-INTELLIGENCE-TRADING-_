// Pure Domain Layer — Event Bus, Transactional Outbox & 44 Canonical Entities Blueprint

export type AtlasEventType =
  // Legacy canonical ATLAS event types (preserved for full backward compatibility)
  | 'MARKET_SNAPSHOT_PUBLISHED'
  | 'MARKET_DATA_QUARANTINED'
  | 'CANDIDATE_GENERATED'
  | 'DECISION_RECORDED'
  | 'RISK_AUTHORIZED'
  | 'RISK_REJECTED'
  | 'KILL_SWITCH_TRIGGERED'
  | 'KILL_SWITCH_RESET'
  | 'ORDER_SUBMITTED'
  | 'ORDER_ACCEPTED'
  | 'ORDER_REJECTED'
  | 'ORDER_CANCELED'
  | 'FILL_RECORDED'
  | 'RECONCILIATION_COMPLETED'
  | 'ATTRIBUTION_UPDATED'
  // DATA family
  | 'TickNormalized'
  | 'BarClosed'
  | 'DataQualityEvaluated'
  | 'SequenceGapDetected'
  | 'FeedLatencyExceeded'
  | 'MarketSnapshotCreated'
  // MARKET_STATE family
  | 'RegimeUpdated'
  | 'VolatilityShockDetected'
  | 'ChangePointTriggered'
  | 'StructuralStateUpdated'
  | 'LiquidityStressDetected'
  | 'SOI.SnapshotPublished'
  | 'SMC.StructureDetected'
  // MARKET_RELATIONSHIPS family
  | 'CrossAssetLeadLagAlert'
  | 'CorrelationBreakdown'
  | 'MacroCountdownUpdated'
  | 'MacroEventRiskDetected'
  // FUNDAMENTAL_ANALYSIS (FAD-001) family
  | 'FA_OBSERVATION_RECORDED'
  | 'FA_OBSERVATION_SUPERSEDED'
  | 'FA_OBSERVATION_QUARANTINED'
  | 'FA_EVENT_WINDOW_TRIGGERED'
  | 'FA_EVENT_WINDOW_RESOLVED'
  // MATHEMATICAL_INTELLIGENCE family
  | 'PosteriorUpdated'
  | 'HypothesisRanked'
  | 'HypothesisDistributionUpdated'
  | 'InformationGainComputed'
  | 'CalibrationDriftAlert'
  | 'StructuralBreakConfirmed'
  | 'ModelComparisonCompleted'
  // STRATEGY_INTELLIGENCE family
  | 'CandidateEmitted'
  | 'CandidateRejected'
  | 'CandidateExpired'
  | 'ArbitrationResolved'
  | 'StrategyDownweighted'
  | 'StrategySuspended'
  // RISK_GUARDIAN family
  | 'RiskGateEvaluated'
  | 'RiskGateRejected'
  | 'RiskGrantIssued'
  | 'RiskGrantRevoked'
  | 'RiskGrantExpired'
  | 'DrawdownThresholdWarning'
  | 'KillSwitchTriggered'
  // SHADOW_OMS family
  | 'OrderIntentCreated'
  | 'OrderSubmissionRequested'
  | 'OrderSubmitted'
  | 'OrderFilled'
  | 'OrderPartiallyFilled'
  | 'OrderRejected'
  | 'OrderStateUnknown'
  | 'ReconciliationRequired'
  | 'OrderReconciled'
  // FINANCIAL_LEDGER family
  | 'FinancialSnapshotUpdated'
  | 'BalanceUpdated'
  | 'EquityUpdated'
  | 'RealizedPnlUpdated'
  | 'UnrealizedPnlUpdated'
  | 'TradingCostRecorded'
  | 'ReconciliationCompleted'
  | 'FinancialDataQualityWarning'
  // RESEARCH_LAB family
  | 'ReplayStarted'
  | 'ReplayTickAdvanced'
  | 'ReplayPaused'
  | 'ReplayCompleted'
  | 'StressScenarioCompleted'
  | 'ValidationExperimentCompleted'
  | 'ModelPromotionProposed'
  // AACI (ATLAS Adaptive Command Intelligence) supervisory family
  | 'AACI.ContextUpdated'
  | 'AACI.SituationAssessed'
  | 'AACI.PredictiveAlertRaised'
  | 'AACI.PredictiveAlertEscalated'
  | 'AACI.PredictiveAlertResolved'
  | 'AACI.RecommendationGenerated'
  | 'AACI.RecommendationAccepted'
  | 'AACI.RecommendationRejected'
  | 'AACI.RecommendationExpired'
  | 'AACI.QuerySubmitted'
  | 'AACI.QueryAnswered'
  | 'AACI.AgentTaskRequested'
  | 'AACI.AgentTaskAuthorized'
  | 'AACI.AgentTaskCompleted'
  | 'AACI.AgentTaskFailed'
  | 'AACI.AgentTaskBlocked'
  | 'AACI.ApprovalRequested'
  | 'AACI.ApprovalGranted'
  | 'AACI.ApprovalRejected'
  | 'AACI.CommandOutcomeUpdated'
  | 'AACI.FeedbackRecorded'
  | 'AACI.SupervisorSwept'
  // ATLAS-GEMINI-ARCH-001 Intelligence Layer family
  | 'GeminiResearchCompleted'
  | 'GeminiSchemaRejected'
  | 'VisualNumericalDisagreementDetected'
  | 'AdversarialCritiqueIssued'
  // L1_ASSISTED_COPILOT lifecycle family
  | 'CopilotProposalStaged'
  | 'CopilotProposalApproved'
  | 'CopilotProposalRejected'
  | 'CopilotProposalExpired'
  // CIDE-02 Cognitive Intelligence & Empirical Calibration family
  | 'CONCEPT_RELIABILITY_UPDATED'
  | 'MODEL_PROMOTION_PROPOSED'
  | 'MODEL_CALIBRATION_DRIFT'
  | 'LEARNING_CYCLE_COMPLETED';

export type MccEventOutcome =
  | 'DELIVERED'
  | 'FAILED'
  | 'REJECTED'
  | 'DELAYED'
  | 'DUPLICATE_SUPPRESSED'
  | 'DEAD_LETTERED';

export interface AtlasEventEnvelope<T = Record<string, unknown>> {
  schemaVersion?: '1.0' | '1.0.0';
  eventId: string;
  sequence: number;
  sequenceNumber?: number;
  eventType: AtlasEventType;
  eventDomain?:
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
  sourceModule?: string;
  producerModule?: string;
  producerComponent?: string;
  producerVersion?: string;
  aggregateType: string;
  aggregateId: string;
  correlationId?: string;
  causationId?: string;
  traceId?: string;
  actorId?: string;
  instrumentId?: string;
  accountId?: string;
  canonicalSymbol?: string;
  operatingMode?: 'RESEARCH' | 'REPLAY' | 'SHADOW' | 'PAPER' | 'ASSISTED';
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  outcome?: MccEventOutcome;
  occurredAtIso: string;
  occurredAtUtc?: string;
  occurredAtEat?: string;
  recordedAtUtc?: string;
  payloadDigest?: string;
  eventHash?: string;
  previousEventHash?: string;
  signedCheckpointRef?: string | null;
  provenance?: {
    inputHash: string;
    modelVersion: string;
    datasetManifestId: string;
    policyVersion: string;
    canonicalizationVersion: string;
  };
  payload: T;
}

export interface OutboxEventRecord {
  schemaVersion?: '1.0' | '1.0.0';
  outboxId: string;
  eventId?: string;
  correlationId?: string;
  idempotencyKey?: string;
  eventType: AtlasEventType;
  aggregateType: string;
  aggregateId: string;
  status: 'PUBLISHED' | 'PENDING' | 'DEAD_LETTER';
  attempts: number;
  lastError?: string;
  nextRetryAtIso?: string;
  deadLetteredAtIso?: string;
  createdAtIso: string;
  publishedAtIso?: string;
  consumerLagMs?: number;
  envelope?: AtlasEventEnvelope;
}

export interface CanonicalEntityGroup {
  domain: string;
  tableRange: string;
  entities: string[];
}

export const CANONICAL_44_ENTITIES: CanonicalEntityGroup[] = [
  {
    domain: 'Market Data & Quality',
    tableRange: '001_instruments.sql – 004_orderbook_snapshots.sql',
    entities: [
      'INSTRUMENTS',
      'EXCHANGE_METADATA',
      'MARKET_TRADES',
      'MARKET_CANDLES',
      'ORDERBOOK_SNAPSHOTS',
      'MARKET_DATA_QUALITY_EVENTS',
    ],
  },
  {
    domain: 'ARATE Real-Time Engine',
    tableRange: 'In-Memory State + Redis Coordination',
    entities: [
      'MARKET_REGIMES',
      'TREND_OBSERVATIONS',
      'LIQUIDITY_OBSERVATIONS',
      'ORDERFLOW_OBSERVATIONS',
      'MARKET_STATE_SNAPSHOTS',
    ],
  },
  {
    domain: 'Strategy Orchestrator',
    tableRange: '005_strategy_registry.sql – 006_strategy_signals.sql',
    entities: [
      'STRATEGIES',
      'STRATEGY_VERSIONS',
      'STRATEGY_CONFIGURATIONS',
      'STRATEGY_SIGNALS',
      'STRATEGY_ALLOCATIONS',
      'PROMOTION_PROPOSALS',
    ],
  },
  {
    domain: 'Trade Intelligence Dossier',
    tableRange: '015_trade_dossiers.sql',
    entities: ['TRADE_DOSSIERS', 'TRADE_EVIDENCE', 'TRADE_SCENARIOS'],
  },
  {
    domain: 'Independent Risk Authority',
    tableRange: '007_risk_configuration.sql – 008_risk_authorizations.sql',
    entities: [
      'RISK_POLICIES',
      'RISK_LIMITS',
      'RISK_AUTHORIZATIONS',
      'RISK_REJECTIONS',
      'KILL_SWITCH_EVENTS',
    ],
  },
  {
    domain: 'Order Management & Portfolio',
    tableRange: '009_orders.sql – 012_balances.sql',
    entities: [
      'ORDERS',
      'ORDER_EVENTS',
      'FILLS',
      'POSITIONS',
      'POSITION_LOTS',
      'ACCOUNT_BALANCES',
      'PORTFOLIO_SNAPSHOTS',
    ],
  },
  {
    domain: 'Execution Gateway & Reconciliation',
    tableRange: '013_execution_events.sql',
    entities: ['EXECUTION_REPORTS', 'EXCHANGE_RECONCILIATIONS', 'IDEMPOTENCY_RECORDS'],
  },
  {
    domain: 'Research & Model Validation',
    tableRange: '016_backtests.sql – 017_model_registry.sql',
    entities: [
      'MODEL_REGISTRY',
      'MODEL_VERSIONS',
      'MODEL_EVALUATIONS',
      'MODEL_DRIFT_EVENTS',
      'CONCEPT_DEFINITIONS',
    ],
  },
  {
    domain: 'Audit, Incidents & Outbox',
    tableRange: '014_audit_ledger.sql, 018_incidents.sql – 019_outbox.sql',
    entities: ['AUDIT_LEDGER', 'INCIDENTS', 'SYSTEM_EVENTS', 'OUTBOX_EVENTS'],
  },
];

export const TS_MONOREPO_ADRS = [
  {
    id: 'ADR-001',
    title: 'Modular Monolith in TypeScript',
    status: 'ACCEPTED',
    summary:
      'ATLAS runs as a TypeScript modular monolith across src/, server/, backend/, and workers/ with explicit domain boundaries.',
    tradeoffs: 'Sub-millisecond local function calls between ARATE, Strategy Orchestrator, and Risk Guardian.',
  },
  {
    id: 'ADR-002',
    title: 'TypeScript Hot Path (ARATE + Risk)',
    status: 'ACCEPTED',
    summary:
      'Incremental indicator updates, regime hysteresis, CVD/order-flow, and 8-gate pre-trade authorization execute synchronously on the TypeScript hot path.',
    tradeoffs: 'Eliminates cross-language serialization overhead during tick bursts.',
  },
  {
    id: 'ADR-003',
    title: 'PostgreSQL / Disk State + Redis + Firestore Split',
    status: 'ACCEPTED',
    summary:
      'Canonical transactional ledger (orders, fills, authorizations, outbox), Redis low-latency coordination, and Firestore control-plane/RBAC persistence.',
    tradeoffs: 'Requires outbox synchronization across storage tiers.',
  },
  {
    id: 'ADR-004',
    title: 'Independent Risk Authority & Short-Lived Authorizations',
    status: 'ACCEPTED',
    summary:
      'No strategy or AI model can submit an order directly; Execution Gateway enforces a single-use cryptographic AuthorizationToken issued only after all 8 checks pass.',
    tradeoffs: 'Adds explicit authorization handshake before OMS submission.',
  },
  {
    id: 'ADR-005',
    title: 'Binance Spot First Adapter Pattern',
    status: 'ACCEPTED',
    summary:
      'Exchange adapters implement a uniform exchangeAdapter interface with Binance Spot filters (LOT_SIZE, PRICE_FILTER, MIN_NOTIONAL), clock sync, and drop-copy reconciliation.',
    tradeoffs: 'Clean separation between simulated venues and guarded live/sandbox exchange APIs.',
  },
  {
    id: 'ADR-006',
    title: 'Event-Driven Execution & Outbox Spine',
    status: 'ACCEPTED',
    summary:
      'Every state transition emits a sequenced AtlasEventEnvelope backed by OUTBOX_EVENTS for replay, deduplication, and dead-letter handling.',
    tradeoffs: 'At-least-once event semantics require idempotent fill/ledger consumers.',
  },
];
