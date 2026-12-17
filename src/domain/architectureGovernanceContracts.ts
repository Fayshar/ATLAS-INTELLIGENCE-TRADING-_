// Pure Domain Layer — Unified Governance, Audit, Control Tower & ARATE Contracts
// Zero I/O, zero framework dependencies, zero fabricated telemetry.
// Reconciles:
//   - Unified Architecture v2.0 (Layers A–C, 9 Decomposed Health Domains, Capability Registry)
//   - ARATE Complete Command Centre Specification v1.0 (17 Views, 9-Stage Pipeline, Guardrails)
//   - EADI-10 Repository Architecture & Governance Command Centre v1.1 (13 Views, E-01..E-30)
//   - EADI-10 Seven-Plane Architecture Topology & Control Tower v1.1 (7 Planes, S3.2 KPIs, T-01..T-28)

import type { DeskTab, PlaneId } from '../types/atlas.ts';
import type { AutonomyLevel } from './masGovernance.ts';

// ── 1. Strictly Separated Epistemic & Implementation Taxonomies (D.3) ───────

export type EvidenceClassification =
  | 'RUNTIME_VERIFIED'
  | 'TEST_VERIFIED'
  | 'SOURCE_VERIFIED'
  | 'INFERRED'
  | 'DOCUMENTED_ONLY'
  | 'UNVERIFIED';

export type ImplementationState =
  | 'FUNCTIONAL'
  | 'PARTIAL'
  | 'UI_ONLY'
  | 'MOCKED'
  | 'DISCONNECTED'
  | 'DUPLICATED'
  | 'DEPRECATED'
  | 'NOT_IMPLEMENTED'
  | 'UNVERIFIED';

export type HealthDomainState =
  | 'NOMINAL'
  | 'DEGRADED'
  | 'WARNING'
  | 'CRITICAL'
  | 'HALTED'
  | 'UNKNOWN';

export type NodeHealthState =
  | 'NOMINAL'
  | 'DEGRADED'
  | 'WARNING'
  | 'CRITICAL'
  | 'CIRCUIT_TRIPPED'
  | 'HALTED'
  | 'MAINTENANCE'
  | 'UNKNOWN';

export type VenueConnectivityState =
  | 'CONNECTED'
  | 'CONNECTING'
  | 'DEGRADED'
  | 'DISCONNECTED'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'UNKNOWN';

export type KillSwitchControlState = 'NORMAL' | 'DEGRADED' | 'HALTED' | 'FROZEN';

export type ImportRuleState =
  | 'DEFINED'
  | 'RUNNING'
  | 'VERIFIED'
  | 'FAILED'
  | 'NOT_RUN'
  | 'STALE';

export type AdrLifecycleState =
  | 'PROPOSED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'DEPRECATED'
  | 'SUPERSEDED';

export type PipelineStageOutcome =
  | 'PASSED'
  | 'FAILED'
  | 'ABSTAINED'
  | 'BLOCKED'
  | 'SKIPPED_BY_POLICY'
  | 'UNKNOWN'
  | 'NOT_REACHED';

export type GrantLifecycleState =
  | 'REQUESTED'
  | 'VALIDATING'
  | 'AUTHORIZED'
  | 'REJECTED'
  | 'CONSUMED'
  | 'EXPIRED';

export type OperationalLayerId = 'LAYER_A_EXECUTIVE' | 'LAYER_B_WORKSPACES' | 'LAYER_C_FORENSIC';

export type FocusProfileId =
  | 'EXECUTIVE'
  | 'TRADING_ARATE'
  | 'RISK_CAPITAL'
  | 'ENG_GOVERNANCE'
  | 'TOPOLOGY'
  | 'AUDIT_FORENSIC';

export type CapabilityRegistryState =
  | 'DISCOVERED'
  | 'IMPLEMENTED'
  | 'INTEGRATED'
  | 'VERIFIED'
  | 'BLOCKED'
  | 'DEPRECATED_WITH_APPROVAL';

export type RunbookCategoryId =
  | 'RB_KILL_SWITCH_TRIGGER_RECOVERY'
  | 'RB_UNKNOWN_ORDER_RECONCILIATION'
  | 'RB_RISK_GRANT_REVOCATION'
  | 'RB_SMS_SUSPENSION_REVALIDATION'
  | 'RB_KMS_OUTAGE_FAIL_CLOSED'
  | 'RB_BACKUP_RESTORE_DR'
  | 'RB_URA_TAX_EXPORT'
  | 'RB_FEED_STALENESS_FAILOVER'
  | 'RB_BROKER_DISCONNECT_QUARANTINE'
  | 'RB_MODEL_DRIFT_ROLLBACK'
  | 'RB_DATABASE_MIGRATION_ROLLBACK'
  | 'RB_OUTBOX_DEAD_LETTER_RECOVERY';

export type ControlTowerAggregateColor = 'GREEN' | 'AMBER' | 'RED' | 'UNKNOWN';

export type InvestigationSubjectKind =
  | 'EVENT_TRACE'
  | 'PIPELINE_RUN'
  | 'ENTITY'
  | 'CONTRACT'
  | 'ADR'
  | 'RUNBOOK'
  | 'REPO_FILE'
  | 'TOPOLOGY_NODE'
  | 'DEPENDENCY_EDGE';

export interface InvestigationRequest {
  kind: InvestigationSubjectKind;
  id: string;
  label?: string;
  correlationId?: string;
}

export interface FocusProfileDescriptor {
  id: FocusProfileId;
  label: string;
  shortLabel: string;
  layer: OperationalLayerId;
  defaultTab: DeskTab;
  description: string;
  tabs: readonly DeskTab[];
}

export const FOCUS_PROFILES: readonly FocusProfileDescriptor[] = [
  {
    id: 'EXECUTIVE',
    label: 'Layer A · Executive Command',
    shortLabel: 'Executive',
    layer: 'LAYER_A_EXECUTIVE',
    defaultTab: 'COMMAND_CENTRE',
    description: 'Global posture, decomposed health domains, What Matters Now, capital integrity & staged actions.',
    tabs: ['COMMAND_CENTRE', 'ALERT_CONSOLE', 'URA_LEDGER', 'SHARED_COLLAB'],
  },
  {
    id: 'TRADING_ARATE',
    label: 'Layer B · Trading & ARATE',
    shortLabel: 'Trading & ARATE',
    layer: 'LAYER_B_WORKSPACES',
    defaultTab: 'ARATE_ENGINE',
    description: '17-view ARATE analytical engine, 9-stage pipeline, observatory, strategy lab & execution OMS.',
    tabs: ['ARATE_ENGINE', 'MARKET_OBSERVATORY', 'MARKET_HEATMAP', 'INSTRUMENT_MASTER', 'STRATEGY_LAB', 'EXECUTION_DESK', 'BROKER_DASHBOARD'],
  },
  {
    id: 'RISK_CAPITAL',
    label: 'Layer B · Risk & Capital',
    shortLabel: 'Risk & Capital',
    layer: 'LAYER_B_WORKSPACES',
    defaultTab: 'RISK_CAPITAL',
    description: 'Independent Risk Guardian, ECDSA P-256 grants, kill switch FSM, VaR/CVaR & CEI buckets.',
    tabs: ['RISK_CAPITAL', 'PNL_FORENSICS', 'QUANTITATIVE_RESEARCH', 'AI_INTELLIGENCE', 'SMS_MONITOR', 'URA_LEDGER'],
  },
  {
    id: 'ENG_GOVERNANCE',
    label: 'Layer C · Repo Governance',
    shortLabel: 'Governance',
    layer: 'LAYER_C_FORENSIC',
    defaultTab: 'CODEBASE_DDD',
    description: '13-view repository architecture, entity discovery, import rules, ADRs, runbooks & pipeline traces.',
    tabs: ['CODEBASE_DDD', 'SYSTEM_ADMIN', 'VERIFICATION_CENTER', 'CLOUD_AUTONOMY'],
  },
  {
    id: 'TOPOLOGY',
    label: 'Layer B · 7-Plane Control Tower',
    shortLabel: 'Control Tower',
    layer: 'LAYER_B_WORKSPACES',
    defaultTab: 'TOPOLOGY',
    description: 'Seven-plane live topology, S3.2 KPI provenance, MD/EX venue matrix, failure simulation & traces.',
    tabs: ['TOPOLOGY', 'SAGA_SEQUENCE', 'CLOUD_AUTONOMY', 'ALERT_CONSOLE'],
  },
  {
    id: 'AUDIT_FORENSIC',
    label: 'Layer C · Full Audit & Compliance',
    shortLabel: 'Full Audit',
    layer: 'LAYER_C_FORENSIC',
    defaultTab: 'AUDIT_GOVERNANCE',
    description: 'Read-only evidence-classified repository & architecture audit across E-01..E-30, T-01..T-28 & EADI-11.',
    tabs: ['AUDIT_GOVERNANCE', 'SHARED_COLLAB', 'CODEBASE_DDD', 'TOPOLOGY', 'VERIFICATION_CENTER'],
  },
];

// ── 2. Unified v2.0 Decomposed Health Domains & Safety Controls ──────────────

export interface DecomposedHealthDomainItem {
  domainId:
    | 'SYSTEM_CORE'
    | 'MARKET_DATA_FEED'
    | 'WEBSOCKET_STREAM'
    | 'BROKER_ADAPTER'
    | 'FINANCIAL_LEDGER'
    | 'RECONCILIATION'
    | 'AACI_SUPERVISORY'
    | 'RISK_GUARDIAN'
    | 'GOVERNANCE_COMPLIANCE';
  label: string;
  state: HealthDomainState;
  detail: string;
  evidenceClassification: EvidenceClassification;
  criticalPath: boolean;
}

export interface DecomposedSafetySummary {
  killSwitchControlState: KillSwitchControlState;
  killSwitchRuntimeState: 'ARMED' | 'TRIGGERED' | 'RECOVERY_REQUIRED';
  liveTradingLocked: true;
  liveTradingEnvFlag: 'ATLAS_LIVE_TRADING_ENABLED=false';
  operatingModeLabel: 'L0 Shadow / Paper';
  autonomyCeiling: 'L2 Max';
  riskGuardianAuthority: 'INDEPENDENT_FAIL_CLOSED';
  overallSystemState: HealthDomainState;
  domains: DecomposedHealthDomainItem[];
  degradedCriticalReasons: string[];
}

export function mapRuntimeKillSwitchToControlState(params: {
  runtimeState: 'ARMED' | 'TRIGGERED' | 'RECOVERY_REQUIRED';
  uncertainOrdersCount: number;
  degradedCriticalCount: number;
}): KillSwitchControlState {
  if (params.runtimeState === 'TRIGGERED') {
    return params.uncertainOrdersCount > 0 ? 'FROZEN' : 'HALTED';
  }
  if (params.runtimeState === 'RECOVERY_REQUIRED') {
    return 'FROZEN';
  }
  if (params.uncertainOrdersCount > 0) {
    return 'FROZEN';
  }
  if (params.degradedCriticalCount > 0) {
    return 'DEGRADED';
  }
  return 'NORMAL';
}

export function evaluateDecomposedHealthDomains(input: {
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  staleFeedsCount: number;
  disconnectedFeedsCount: number;
  totalFeedsCount: number;
  brokerDisconnectedCount: number;
  brokerSimulatedCount: number;
  auditChainValid: boolean | null;
  reconDivergedCount: number;
  reconPendingCount: number;
  aaciStatus: 'NOMINAL' | 'LIMITED' | 'DEGRADED' | 'CRITICAL' | 'UNKNOWN';
  killSwitchState: 'ARMED' | 'TRIGGERED' | 'RECOVERY_REQUIRED';
  uncertainOrdersCount: number;
  governanceViolationsCount: number;
}): DecomposedSafetySummary {
  const mdState: HealthDomainState =
    input.totalFeedsCount === 0
      ? 'UNKNOWN'
      : input.disconnectedFeedsCount === input.totalFeedsCount
      ? 'CRITICAL'
      : input.staleFeedsCount > 0 || input.disconnectedFeedsCount > 0
      ? 'DEGRADED'
      : 'NOMINAL';

  const wsState: HealthDomainState =
    input.streamStatus === 'CONNECTED'
      ? 'NOMINAL'
      : input.streamStatus === 'RECONNECTING'
      ? 'DEGRADED'
      : 'CRITICAL';

  const brokerState: HealthDomainState =
    input.brokerDisconnectedCount > 0 ? 'DEGRADED' : 'NOMINAL';

  const ledgerState: HealthDomainState =
    input.auditChainValid === false
      ? 'CRITICAL'
      : input.auditChainValid === null
      ? 'UNKNOWN'
      : 'NOMINAL';

  const reconState: HealthDomainState =
    input.reconDivergedCount > 0
      ? 'CRITICAL'
      : input.reconPendingCount > 0
      ? 'WARNING'
      : 'NOMINAL';

  const aaciHealth: HealthDomainState =
    input.aaciStatus === 'CRITICAL'
      ? 'CRITICAL'
      : input.aaciStatus === 'DEGRADED' || input.aaciStatus === 'LIMITED'
      ? 'DEGRADED'
      : input.aaciStatus === 'UNKNOWN'
      ? 'UNKNOWN'
      : 'NOMINAL';

  const rgState: HealthDomainState =
    input.killSwitchState === 'TRIGGERED' || input.uncertainOrdersCount > 0
      ? 'HALTED'
      : input.killSwitchState === 'RECOVERY_REQUIRED'
      ? 'CRITICAL'
      : 'NOMINAL';

  const govState: HealthDomainState =
    input.governanceViolationsCount > 0 ? 'WARNING' : 'NOMINAL';

  const criticalDomains = [mdState, wsState, ledgerState, reconState, rgState];
  const degradedCriticalReasons: string[] = [];

  if (mdState !== 'NOMINAL') degradedCriticalReasons.push(`Market Data is ${mdState}`);
  if (wsState !== 'NOMINAL') degradedCriticalReasons.push(`WebSocket Stream is ${wsState}`);
  if (ledgerState !== 'NOMINAL') degradedCriticalReasons.push(`Financial Ledger hash check is ${ledgerState}`);
  if (reconState !== 'NOMINAL') degradedCriticalReasons.push(`3-Way Reconciliation is ${reconState}`);
  if (rgState !== 'NOMINAL') degradedCriticalReasons.push(`Risk Guardian / Kill Switch is ${rgState}`);
  if (aaciHealth !== 'NOMINAL') degradedCriticalReasons.push(`AACI Supervisory Context is ${aaciHealth}`);

  let overallSystemState: HealthDomainState = 'NOMINAL';
  if (rgState === 'HALTED' || criticalDomains.includes('HALTED')) {
    overallSystemState = 'HALTED';
  } else if (criticalDomains.includes('CRITICAL') || aaciHealth === 'CRITICAL') {
    overallSystemState = 'CRITICAL';
  } else if (criticalDomains.includes('UNKNOWN')) {
    overallSystemState = 'UNKNOWN';
  } else if (
    criticalDomains.includes('DEGRADED') ||
    brokerState === 'DEGRADED' ||
    aaciHealth === 'DEGRADED'
  ) {
    overallSystemState = 'DEGRADED';
  } else if (criticalDomains.includes('WARNING') || govState === 'WARNING') {
    overallSystemState = 'WARNING';
  }

  const domains: DecomposedHealthDomainItem[] = [
    {
      domainId: 'SYSTEM_CORE',
      label: 'System Critical Path',
      state: overallSystemState,
      detail:
        degradedCriticalReasons.length === 0
          ? 'All critical-path domains nominal'
          : degradedCriticalReasons[0],
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'MARKET_DATA_FEED',
      label: 'Market Data Feed',
      state: mdState,
      detail: `${input.totalFeedsCount - input.disconnectedFeedsCount}/${input.totalFeedsCount} feeds online · ${input.staleFeedsCount} stale`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'WEBSOCKET_STREAM',
      label: 'WebSocket Stream',
      state: wsState,
      detail: `Transport ${input.streamStatus}`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'BROKER_ADAPTER',
      label: 'Broker Adapters',
      state: brokerState,
      detail: `${input.brokerSimulatedCount} simulated/mirror adapters · ${input.brokerDisconnectedCount} disconnected`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: false,
    },
    {
      domainId: 'FINANCIAL_LEDGER',
      label: 'Financial Ledger',
      state: ledgerState,
      detail:
        input.auditChainValid === true
          ? 'SHA-256 hash chain INTACT'
          : input.auditChainValid === false
          ? 'Hash chain verification FAILED'
          : 'Awaiting hash chain probe',
      evidenceClassification: input.auditChainValid === null ? 'UNVERIFIED' : 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'RECONCILIATION',
      label: '3-Way Reconciliation',
      state: reconState,
      detail: `${input.reconDivergedCount} diverged · ${input.reconPendingCount} pending`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'AACI_SUPERVISORY',
      label: 'AACI Context',
      state: aaciHealth,
      detail: `Supervisory plane ${input.aaciStatus}`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: false,
    },
    {
      domainId: 'RISK_GUARDIAN',
      label: 'Risk Guardian',
      state: rgState,
      detail: `Kill Switch ${input.killSwitchState} · ${input.uncertainOrdersCount} unknown orders`,
      evidenceClassification: 'RUNTIME_VERIFIED',
      criticalPath: true,
    },
    {
      domainId: 'GOVERNANCE_COMPLIANCE',
      label: 'Governance Lock',
      state: govState,
      detail: `ATLAS_LIVE_TRADING_ENABLED=false · ${input.governanceViolationsCount} warnings`,
      evidenceClassification: 'SOURCE_VERIFIED',
      criticalPath: true,
    },
  ];

  const killSwitchControlState = mapRuntimeKillSwitchToControlState({
    runtimeState: input.killSwitchState,
    uncertainOrdersCount: input.uncertainOrdersCount,
    degradedCriticalCount: degradedCriticalReasons.length,
  });

  return {
    killSwitchControlState,
    killSwitchRuntimeState: input.killSwitchState,
    liveTradingLocked: true,
    liveTradingEnvFlag: 'ATLAS_LIVE_TRADING_ENABLED=false',
    operatingModeLabel: 'L0 Shadow / Paper',
    autonomyCeiling: 'L2 Max',
    riskGuardianAuthority: 'INDEPENDENT_FAIL_CLOSED',
    overallSystemState,
    domains,
    degradedCriticalReasons,
  };
}

// ── 3. Seven-Plane Architecture Topology & Control Tower Contracts ───────────

export interface ScopedKpiMetric {
  id: string;
  label: string;
  value: number | string | null;
  unit: string;
  sourceServiceId: string;
  measurementScope:
    | 'LOCAL_PROCESS_SIMULATED'
    | 'LIVE_PUBLIC_MARKET_API'
    | 'IN_MEMORY_RUNTIME'
    | 'INTERNAL_EVENT_LOOP'
    | 'NOT_PROBED';
  measurementWindow: string;
  windowStart: string;
  windowEnd: string;
  sampleCount: number;
  freshnessAgeMs: number | null;
  correlationId: string;
  classification: EvidenceClassification;
  status: NodeHealthState;
  detail: string;
}

export interface ServiceHealthSnapshot {
  nodeId: string;
  name: string;
  planeId: PlaneId;
  planeNumber: number;
  planeLabel: string;
  healthState: NodeHealthState;
  latencyMs: number | null;
  throughputLabel: string;
  freshnessAgeMs: number | null;
  errorRatePct: number | null;
  sourcePath: string;
  upstreamIds: string[];
  downstreamIds: string[];
  associatedDesk: DeskTab;
  classification: EvidenceClassification;
  lastCheckedAtUtc: string;
  details: string;
}

export interface ArchitecturePlaneHealth {
  planeId: PlaneId;
  planeNumber: number;
  title: string;
  shortTitle: string;
  state: NodeHealthState;
  nodeCount: number;
  healthyCount: number;
  degradedCount: number;
  unknownCount: number;
  criticalCount: number;
  summary: string;
  evidenceClassification: EvidenceClassification;
}

export interface ServiceDependency {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  protocol: string;
  criticality: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'ADVISORY';
  fallbackBehavior: string;
  healthState: NodeHealthState;
  classification: EvidenceClassification;
}

export interface VenueMatrixEntry {
  venueId: string;
  name: string;
  assetClasses: string[];
  marketDataState: VenueConnectivityState;
  executionState: VenueConnectivityState;
  executionAuthorityLabel: 'HARD_LOCKED_L0' | 'PAPER_SIM_ONLY' | 'READ_ONLY_BRIDGE';
  mdLatencyMs: number | null;
  exLatencyMs: number | null;
  sequenceOk: boolean;
  lastTickAtUtc: string | null;
  classification: EvidenceClassification;
}

export interface ExecutionLoopStage {
  stageNumber: number;
  stageKey: string;
  label: string;
  ownerDivision: string;
  healthState: NodeHealthState;
  latencyMs: number | null;
  lastEventType: string | null;
  lastCorrelationId: string | null;
  detail: string;
}

export interface ExecutionLoopStatus {
  loopId: string;
  asOfUtc: string;
  asOfEat: string;
  cycleCount: number;
  activeStageNumber: number;
  stalled: boolean;
  stages: ExecutionLoopStage[];
}

export interface ControlTowerDimensionScore {
  dimensionId: string;
  label: string;
  weightPct: number;
  score: number;
  state: ControlTowerAggregateColor;
  evidenceClassification: EvidenceClassification;
  reason: string;
}

export interface ControlTowerHealthSummary {
  overallColor: ControlTowerAggregateColor;
  weightedScorePct: number;
  overrideTriggered: boolean;
  overrideReason: string | null;
  otelProbeAvailable: boolean;
  dimensions: ControlTowerDimensionScore[];
}

export interface EventTraceHop {
  step: 'OUTBOX_APPENDED' | 'DISPATCHED' | 'DELIVERED' | 'CONSUMED' | 'PROCESSED';
  present: boolean;
  timestampUtc: string | null;
  serviceId: string | null;
  eventId: string | null;
  detail: string;
}

export interface EventTrace {
  correlationId: string;
  found: boolean;
  eventCount: number;
  completeChain: boolean;
  gaps: string[];
  hops: EventTraceHop[];
  events: Array<{
    eventId: string;
    eventType: string;
    domain: string;
    sequence: number;
    occurredAtUtc: string;
    occurredAtEat: string;
    sourceModule: string;
    outcome: string;
    chainHash: string;
  }>;
}

export interface FailureSimulationResult {
  simulationId: string;
  isolatedNonProd: true;
  targetNodeId: string;
  simulatedFaultState: NodeHealthState;
  impactedNodes: Array<{
    nodeId: string;
    name: string;
    planeId: PlaneId;
    resultingState: NodeHealthState;
    impactReason: string;
  }>;
  safetyInvariantPreserved: boolean;
  killSwitchTriggeredInSimulation: boolean;
  executionLockedAtL0: true;
  summary: string;
}

export interface InterventionAuditRecord {
  interventionId: string;
  actionType: string;
  targetId: string;
  actor: string;
  role: string;
  status: 'APPLIED' | 'REJECTED_PROHIBITED' | 'REJECTED_UNAUTHORIZED' | 'REJECTED_INVALID';
  reason: string;
  occurredAtUtc: string;
  occurredAtEat: string;
  isolated: boolean;
}

export const PROHIBITED_INTERVENTION_ACTIONS = [
  'SUBMIT_LIVE_ORDER',
  'MINT_RISK_GRANT',
  'MODIFY_RISK_POLICY',
  'UNLOCK_LIVE_TRADING',
  'BYPASS_KILL_SWITCH',
  'BYPASS_RISK_GUARDIAN',
] as const;

export function isProhibitedInterventionAction(actionType: string): boolean {
  const normalized = actionType.trim().toUpperCase();
  return (PROHIBITED_INTERVENTION_ACTIONS as readonly string[]).includes(normalized);
}

// S17.2 + S10.3: Eight-dimension Control Tower Health Scoring with strict overrides
export function evaluateSevenPlaneAggregateHealth(params: {
  dimensions: Array<{
    dimensionId: string;
    label: string;
    weightPct: number;
    score: number;
    state: ControlTowerAggregateColor;
    evidenceClassification: EvidenceClassification;
    reason: string;
  }>;
  otelProbeAvailable: boolean;
  securityInvariantFailed: boolean;
  riskGuardianUnavailable: boolean;
  reconciliationDiverged: boolean;
}): ControlTowerHealthSummary {
  const weightedScorePct = Math.round(
    params.dimensions.reduce((acc, d) => acc + (d.score * d.weightPct) / 100, 0)
  );

  // Rule S17.2: Critical overrides come first
  if (params.securityInvariantFailed) {
    return {
      overallColor: 'RED',
      weightedScorePct,
      overrideTriggered: true,
      overrideReason: 'Security invariant failure overrides overall score to RED.',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }
  if (params.riskGuardianUnavailable) {
    return {
      overallColor: 'RED',
      weightedScorePct,
      overrideTriggered: true,
      overrideReason: 'Risk Guardian unavailable overrides overall score to RED (fail-closed).',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }
  if (params.reconciliationDiverged) {
    return {
      overallColor: 'RED',
      weightedScorePct,
      overrideTriggered: true,
      overrideReason: 'Reconciliation divergence overrides overall score to RED.',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }

  // Rule S10.3: Missing telemetry / OTEL probe DOWN cannot report GREEN
  if (!params.otelProbeAvailable || params.dimensions.some((d) => d.state === 'UNKNOWN')) {
    return {
      overallColor: 'UNKNOWN',
      weightedScorePct,
      overrideTriggered: true,
      overrideReason: !params.otelProbeAvailable
        ? 'OTEL collector/probe not instrumented or offline; cannot assert GREEN across telemetry planes.'
        : 'One or more health dimensions are UNKNOWN; failing closed to UNKNOWN rather than GREEN.',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }

  if (params.dimensions.some((d) => d.state === 'RED')) {
    return {
      overallColor: 'RED',
      weightedScorePct,
      overrideTriggered: true,
      overrideReason: 'Critical dimension in RED state.',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }

  if (params.dimensions.some((d) => d.state === 'AMBER')) {
    return {
      overallColor: 'AMBER',
      weightedScorePct,
      overrideTriggered: false,
      overrideReason: 'Non-fatal degraded or warning dimension present.',
      otelProbeAvailable: params.otelProbeAvailable,
      dimensions: params.dimensions,
    };
  }

  return {
    overallColor: 'GREEN',
    weightedScorePct,
    overrideTriggered: false,
    overrideReason: null,
    otelProbeAvailable: params.otelProbeAvailable,
    dimensions: params.dimensions,
  };
}

// S15.2: Grant Lifecycle FSM validator
const ALLOWED_GRANT_TRANSITIONS: Record<GrantLifecycleState, readonly GrantLifecycleState[]> = {
  REQUESTED: ['VALIDATING', 'REJECTED', 'EXPIRED'],
  VALIDATING: ['AUTHORIZED', 'REJECTED', 'EXPIRED'],
  AUTHORIZED: ['CONSUMED', 'EXPIRED', 'REJECTED'],
  REJECTED: [],
  CONSUMED: [],
  EXPIRED: [],
};

export function validateGrantLifecycleTransition(
  fromState: GrantLifecycleState,
  toState: GrantLifecycleState,
  context?: { ttlElapsed?: boolean; revokedByAuthority?: boolean }
): { allowed: boolean; reason: string } {
  const allowedTargets = ALLOWED_GRANT_TRANSITIONS[fromState] ?? [];
  if (!allowedTargets.includes(toState)) {
    return {
      allowed: false,
      reason: `Illegal Grant FSM transition: ${fromState} -> ${toState}`,
    };
  }
  if (fromState === 'AUTHORIZED' && toState === 'EXPIRED' && context?.ttlElapsed === false && !context?.revokedByAuthority) {
    return {
      allowed: false,
      reason: 'AUTHORIZED grant may only expire after TTL elapses or explicit revocation.',
    };
  }
  return {
    allowed: true,
    reason: `Grant transition ${fromState} -> ${toState} permitted.`,
  };
}

// S7.2 / E-12: Pipeline Stage Semantic Validator
export function validatePipelineStageSemantics(
  stages: Array<{ stageIndex: number; outcome: PipelineStageOutcome }>,
  totalExpectedStages: number = 11
): {
  valid: boolean;
  reachedDepth: number;
  completedFullPipeline: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  let haltedAt: number | null = null;
  let reachedDepth = 0;

  for (const s of stages) {
    if (s.outcome !== 'NOT_REACHED') {
      reachedDepth = Math.max(reachedDepth, s.stageIndex + 1);
    }
    if (haltedAt !== null && (s.outcome === 'PASSED' || s.outcome === 'ABSTAINED')) {
      violations.push(`Stage ${s.stageIndex + 1} recorded ${s.outcome} after terminal stop at stage ${haltedAt + 1}.`);
    }
    if (s.outcome === 'ABSTAINED' || s.outcome === 'BLOCKED' || s.outcome === 'FAILED') {
      haltedAt = s.stageIndex;
    }
  }

  const completedFullPipeline =
    reachedDepth >= totalExpectedStages &&
    stages.length >= totalExpectedStages &&
    stages.every((s) => s.outcome === 'PASSED');

  return {
    valid: violations.length === 0,
    reachedDepth,
    completedFullPipeline,
    violations,
  };
}

// S6.3 / D.4: Import rule freshness check
export function resolveImportRuleFreshness(params: {
  ruleState: ImportRuleState;
  lastVerifiedFingerprint: string | null;
  currentWorkspaceFingerprint: string;
}): ImportRuleState {
  if (params.ruleState === 'NOT_RUN' || !params.lastVerifiedFingerprint) {
    return 'NOT_RUN';
  }
  if (params.lastVerifiedFingerprint !== params.currentWorkspaceFingerprint) {
    return 'STALE';
  }
  return params.ruleState;
}

// Internal Capability Registry UI sanitizer (Unified v2.0 Part II §4):
// Never expose a "100 Dashboards" count label in UI chrome.
export function sanitizeCapabilityUiLabel(rawLabel: string): string {
  return rawLabel
    .replace(/100\s*Dashboards/gi, 'Capability Registry')
    .replace(/DASHBOARDS_100/gi, 'CAPABILITY_REGISTRY');
}

// ── 4. Repository Governance & Read-Only Full Audit Contracts ────────────────

export interface RepositoryTreeNode {
  path: string;
  name: string;
  kind: 'DIR' | 'FILE';
  division: string;
  dddLayer: 'PRESENTATION' | 'APPLICATION' | 'DOMAIN' | 'INFRASTRUCTURE' | 'BACKEND_PY' | 'BRIDGE' | 'DOCS_TESTS' | 'ROOT';
  sizeBytes?: number;
  imports?: string[];
  importedByCount?: number;
  hasUnitTests?: boolean;
  classification: EvidenceClassification;
  children?: RepositoryTreeNode[];
}

export interface ImportRuleEvaluation {
  ruleId: string;
  title: string;
  sourceLayer: string;
  forbiddenTarget: string;
  state: ImportRuleState;
  violationCount: number;
  violations: Array<{
    file: string;
    line: number;
    importSpecifier: string;
    detail: string;
  }>;
  verifiedAtUtc: string;
  verifiedAgainstFingerprint: string;
  evidenceClassification: EvidenceClassification;
}

export interface DiscoveredEntityRecord {
  entityName: string;
  domainGroup: string;
  ownerDivision: string;
  sourceLocations: string[];
  hasTypeScriptDefinition: boolean;
  hasSqlOrAlembicModel: boolean;
  runtimeActive: boolean;
  multipleWritersDetected: boolean;
  classification: EvidenceClassification;
  implementationState: ImplementationState;
}

export interface EntityOwnershipAuditResult {
  targetEntityCount: number;
  declaredCatalogCount: number;
  discoveredSourceCount: number;
  missingFromTargetCount: number;
  missingEntityNames: string[];
  duplicateOrMultiWriterEntities: string[];
  unownedEntities: string[];
  entities: DiscoveredEntityRecord[];
  honestGapNote: string;
}

export interface IntelligenceContractAuditRecord {
  contractId: string;
  name: string;
  schemaValid: boolean;
  semanticStatus: 'VERIFIED_EMPIRICAL' | 'UNVERIFIED_HEURISTIC' | 'REJECTED';
  sampleCount: number | null;
  calibrationStatus: string;
  sourcePath: string;
  evidenceClassification: EvidenceClassification;
  notes: string;
}

export interface GovernanceAdrAuditRecord {
  adrId: string;
  title: string;
  state: AdrLifecycleState;
  hasSourceSpec: boolean;
  hasDiskMarkdownFile: boolean;
  filePath: string | null;
  summary: string;
  evidenceClassification: EvidenceClassification;
  implementationState: ImplementationState;
  gapFlag: 'OK' | 'MISSING_DISK_ADR' | 'DOCUMENTED_ONLY';
}

export interface GovernanceRunbookAuditRecord {
  runbookId: string;
  category: RunbookCategoryId;
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  requiresSafetyBypass: boolean;
  executableStepsCount: number;
  dryRunVerified: boolean;
  sourcePath: string;
  blockerFlag: string | null;
  implementationState: ImplementationState;
}

export interface AuditMatrixItem {
  id: string;
  category:
    | 'ACCEPTANCE_E'
    | 'ACCEPTANCE_T'
    | 'SECURITY_INVARIANT'
    | 'ARATE_SECTION_22'
    | 'UNIFIED_V2_WORKSPACE'
    | 'PHASE3_VERIFICATION'
    | 'SUBSYSTEM_INVENTORY'
    | 'EADI_11_COLLABORATION';
  title: string;
  sourceRef: string;
  evidenceClassification: EvidenceClassification;
  implementationState: ImplementationState;
  owner: string;
  verifiedPaths: string[];
  finding: string;
  recommendation?: string;
}

export interface DefectRegisterItem {
  defectId: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  component: string;
  status: 'REMEDIATED' | 'PARTIAL_OPEN' | 'OPEN_EXTERNAL_INFRA';
  evidenceClassification: EvidenceClassification;
  evidenceAndRootCause: string;
  remediationApplied: string;
  acceptanceTestRef: string;
}

export interface DiscoveredTestInventory {
  totalTestFiles: number;
  domainTestFiles: number;
  serverTestFiles: number;
  componentTestFiles: number;
  pythonTestFiles: number;
  sampleFiles: string[];
  liveRunnerNote: string;
}

export interface Eadi11ScopeAuditItem {
  scopeId: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  title: string;
  evidenceClassification: EvidenceClassification;
  implementationState: ImplementationState;
  verifiedPaths: string[];
  finding: string;
}

export interface FullRepositoryAuditReport {
  auditId: string;
  generatedAtUtc: string;
  generatedAtEat: string;
  readOnlyVerified: true;
  gitRepositoryPresent: boolean;
  gitHeadSha: string | null;
  workspaceTreeFingerprintSha256: string;
  reportSha256: string;
  acceptanceDecision: 'CONDITIONAL_SHADOW_PAPER_PASS' | 'REQUIRES_INFRA_PROVISIONING' | 'UNVERIFIABLE';
  posture: {
    operatingMode: 'L0_SHADOW_PAPER';
    liveTradingEnabled: false;
    liveLockEnv: 'ATLAS_LIVE_TRADING_ENABLED=false';
    riskGuardianIndependent: true;
    frontendBrokerSubmissionBlocked: true;
  };
  decomposedHealth: DecomposedSafetySummary;
  controlTowerSummary: ControlTowerHealthSummary;
  importRulesSummary: {
    totalRules: number;
    verifiedCount: number;
    failedCount: number;
    staleCount: number;
    rules: ImportRuleEvaluation[];
  };
  entityAudit: EntityOwnershipAuditResult;
  intelligenceContracts: IntelligenceContractAuditRecord[];
  adrs: GovernanceAdrAuditRecord[];
  runbooks: GovernanceRunbookAuditRecord[];
  summaryCounts: {
    totalAuditedItems: number;
    byEvidence: Record<EvidenceClassification, number>;
    byImplementationState: Record<ImplementationState, number>;
    criticalGapsCount: number;
    partialCount: number;
    functionalCount: number;
  };
  defectRegister: DefectRegisterItem[];
  eadi11CollaborationAudit: Eadi11ScopeAuditItem[];
  testInventory: DiscoveredTestInventory;
  items: AuditMatrixItem[];
}

export interface ControlTowerSnapshotPayload {
  snapshotId: string;
  generatedAtUtc: string;
  generatedAtEat: string;
  safetyControls: {
    killSwitchState: 'ARMED' | 'TRIGGERED' | 'RECOVERY_REQUIRED';
    liveTradingEnabled: boolean;
    liveLockFlag: 'ATLAS_LIVE_TRADING_ENABLED=false' | 'ATLAS_LIVE_TRADING_ENABLED=true';
    operatingMode: AutonomyLevel;
    riskGuardianStatus: NodeHealthState;
    executionGatewayStatus: NodeHealthState;
    reconciliationStatus: NodeHealthState;
    uncertainOrdersCount: number;
  };
  kpis: ScopedKpiMetric[];
  planes: ArchitecturePlaneHealth[];
  nodes: ServiceHealthSnapshot[];
  dependencies: ServiceDependency[];
  venues: VenueMatrixEntry[];
  executionLoop: ExecutionLoopStatus;
  healthSummary: ControlTowerHealthSummary;
  grantFsmSummary: {
    issuedTotal: number;
    unconsumedCount: number;
    consumedNoncesCount: number;
    keyScope: 'PAPER_RESEARCH';
    keyId: string;
  };
  recentInterventions: InterventionAuditRecord[];
}

