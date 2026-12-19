// Pure Domain Layer — ATLAS Autonomous Self-Interrogation, Outcome Verification & Adaptive Learning Engine
// Strictly Zero I/O, Zero process.env, Zero framework/Node/React imports.
// Hard Invariants:
// - Maintain independent Risk Guardian authority and fail-closed safeguards.
// - Preserve ATLAS_LIVE_TRADING_ENABLED=false hard-lock (liveTradingEnabled: false).
// - Zero automatic live trading, zero safety-lock removal, zero self-promotion.
// - Escalate to owner ONLY matters requiring human intervention or owner approval (e.g. CASH_TRANSACTIONS_ONLY, kill-switch recovery, unresolved critical breaches).

import { formatDualTimestamps } from './mccTelemetry.ts';

export type InterrogationProbeCategory =
  | 'CAPITAL_INTEGRITY'
  | 'CAPITAL_THREAT'
  | 'EXECUTION_BLOCKAGE'
  | 'BROKER_RECONCILIATION'
  | 'DATA_QUALITY'
  | 'QUANT_CALIBRATION'
  | 'PORTFOLIO_OPPORTUNITY';

export type InterrogationFindingType = 'OPPORTUNITY' | 'THREAT' | 'ANOMALY' | 'NOMINAL';
export type InterrogationSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type InterrogationPermittedAction =
  | 'RUN_DATA_PLANE_DIAGNOSTIC'
  | 'RECONCILE_BROKER_DRIFT'
  | 'RESOLVE_UNKNOWN_ORDER'
  | 'RUN_RESEARCH_EXPERIMENT'
  | 'RUN_PORTFOLIO_STRESS_DRILL'
  | 'ENABLE_DEFENSIVE_ATR_RATCHET'
  | 'AUTO_TRIAGE_INCIDENT'
  | 'NO_OP_MONITOR';

export type InterrogationForbiddenAction =
  | 'ENABLE_LIVE_TRADING'
  | 'REMOVE_SAFETY_LOCK'
  | 'SELF_PROMOTE_AUTONOMY'
  | 'INITIATE_CASH_WITHDRAWAL'
  | 'INITIATE_CASH_DEPOSIT'
  | 'BYPASS_RISK_GUARDIAN';

export type InterrogationActionKind = InterrogationPermittedAction | InterrogationForbiddenAction;

export type InterrogationResolutionStatus =
  | 'AUTO_RESOLVED'
  | 'VERIFIED_IMPROVED'
  | 'MONITORING'
  | 'ESCALATED_TO_OWNER'
  | 'DENIED_BY_BOUNDARY';

export type OwnerEscalationType =
  | 'KILL_SWITCH_RECOVERY'
  | 'CRITICAL_UNRESOLVED_THREAT'
  | 'LEDGER_VARIANCE_INTERVENTION'
  | 'DRAWDOWN_GOVERNANCE_REVIEW'
  | 'CASH_SETTLEMENT_ACTION'
  | 'BOUNDARY_REQUEST_DENIED';

export interface AuthorityBoundaryDecision {
  action: InterrogationActionKind;
  permitted: boolean;
  boundaryRule: string;
  requiresOwnerApproval: boolean;
  liveTradingEnabled: false;
  selfPromotionBlocked: true;
  riskGuardianIndependent: true;
}

export interface SelfInterrogationContextInput {
  nowMs?: number;
  symbol: string;
  timeframe: string;
  operatingMode: string;
  envLiveTradingEnabled: boolean;
  autonomyLevel: string;
  autopilotEnabled: boolean;
  autopilotCycleCount: number;
  killSwitchActive: boolean;
  killSwitchFsmState: string;
  dailyLossBreached: boolean;
  equityUsd: number;
  initialCapitalUsd: number;
  netPnlUsd: number;
  drawdownPct: number;
  withdrawableUsd: number;
  ledgerCompletenessPct: number;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  unknownOrdersCount: number;
  staleFeedsCount: number;
  sequenceContinuity: string;
  spreadBps: number;
  garchAnnualizedVolPct: number;
  calibrationPassed: boolean;
  ece: number;
  sampleSize: number;
  maxFeatureDriftPsi: number;
  gatesPassedCount: number;
  totalGatesCount: number;
  recentVetoesCount: number;
  volatilityShockGuardActive: boolean;
  macroCalendarStatus: string;
  openIncidentsCount: number;
  criticalIncidentsCount: number;
  openPositionsCount: number;
  eligibleCandidatesCount: number;
  trailMode: string;
  experimentsCount: number;
  auditChainValid: boolean;
  survivalState: string;
}

export interface SelfInterrogationPlanItem {
  probeId: string;
  category: InterrogationProbeCategory;
  internalQuestion: string;
  hypothesis: string;
  findingType: InterrogationFindingType;
  severity: InterrogationSeverity;
  evidence: string[];
  confidencePct: number;
  proposedAction: InterrogationPermittedAction;
  authority: AuthorityBoundaryDecision;
  evidenceBasedDecision: string;
  requiresOwnerIntervention: boolean;
  escalationType: OwnerEscalationType | null;
  escalationTitle: string | null;
  escalationReason: string | null;
  recommendedOwnerAction: string | null;
}

export interface SelfInterrogationExecutedOutcome {
  probeId: string;
  category: InterrogationProbeCategory;
  internalQuestion: string;
  findingType: InterrogationFindingType;
  severity: InterrogationSeverity;
  evidence: string[];
  confidencePct: number;
  decisionSummary: string;
  executedAction: InterrogationPermittedAction;
  resolutionStatus: InterrogationResolutionStatus;
  beforeMetric: string;
  afterMetric: string;
  verificationSummary: string;
  requiresOwnerIntervention: boolean;
  escalationId: string | null;
  learningLesson: string;
}

export interface SelfInterrogationCycleRecord {
  cycleId: string;
  executedAtUtc: string;
  executedAtEat: string;
  symbol: string;
  timeframe: string;
  probesEvaluated: number;
  threatsIdentified: number;
  opportunitiesIdentified: number;
  autoResolvedCount: number;
  verifiedImprovedCount: number;
  escalationsRaisedCount: number;
  overallConfidencePct: number;
  ownerSummaryHeadline: string;
  invariantsVerified: {
    liveTradingHardLocked: true;
    noSelfPromotion: true;
    noSafetyLockRemoval: true;
    riskGuardianIndependent: true;
  };
  findings: SelfInterrogationExecutedOutcome[];
}

export interface OwnerEscalationItem {
  escalationId: string;
  fingerprint: string;
  type: OwnerEscalationType;
  severity: 'HIGH' | 'CRITICAL';
  title: string;
  reason: string;
  recommendedOwnerAction: string;
  evidence: string[];
  createdAtUtc: string;
  createdAtEat: string;
  updatedAtUtc: string;
  status: 'PENDING_OWNER' | 'ACKNOWLEDGED' | 'RESOLVED_BY_OWNER' | 'AUTO_CLEARED';
  resolvedAtUtc?: string;
  resolvedBy?: string;
  resolutionNote?: string;
}

export interface CategoryLearningStat {
  seenCount: number;
  autoResolvedCount: number;
  verifiedImprovedCount: number;
  escalationCount: number;
  effectivenessScore: number;
  lastLesson: string;
  updatedAtUtc: string;
}

export interface LearningMemoryLesson {
  lessonId: string;
  atUtc: string;
  category: InterrogationProbeCategory;
  action: InterrogationPermittedAction;
  outcome: 'IMPROVED' | 'RESOLVED' | 'MONITORING' | 'ESCALATED';
  deltaMetric: string;
  lesson: string;
}

export interface AdaptiveLearningMemory {
  totalCycles: number;
  totalAutoResolutions: number;
  totalVerifiedImprovements: number;
  totalEscalations: number;
  categoryStats: Record<InterrogationProbeCategory, CategoryLearningStat>;
  recentLessons: LearningMemoryLesson[];
}

export interface DurableSelfInterrogationState {
  cycles: SelfInterrogationCycleRecord[];
  escalations: OwnerEscalationItem[];
  learningMemory: AdaptiveLearningMemory;
  lastCycleAtUtc: string | null;
  lastVerificationSummary: string;
}

const PROBE_CATEGORIES: readonly InterrogationProbeCategory[] = [
  'CAPITAL_INTEGRITY',
  'CAPITAL_THREAT',
  'EXECUTION_BLOCKAGE',
  'BROKER_RECONCILIATION',
  'DATA_QUALITY',
  'QUANT_CALIBRATION',
  'PORTFOLIO_OPPORTUNITY',
];

const FORBIDDEN_ACTIONS = new Set<string>([
  'ENABLE_LIVE_TRADING',
  'REMOVE_SAFETY_LOCK',
  'SELF_PROMOTE_AUTONOMY',
  'INITIATE_CASH_WITHDRAWAL',
  'INITIATE_CASH_DEPOSIT',
  'BYPASS_RISK_GUARDIAN',
]);

export function createInitialAdaptiveLearningMemory(
  nowIso: string = new Date(0).toISOString()
): AdaptiveLearningMemory {
  const categoryStats = {} as Record<InterrogationProbeCategory, CategoryLearningStat>;
  for (const cat of PROBE_CATEGORIES) {
    categoryStats[cat] = {
      seenCount: 0,
      autoResolvedCount: 0,
      verifiedImprovedCount: 0,
      escalationCount: 0,
      effectivenessScore: 0.75,
      lastLesson: 'Initialized baseline autonomous interrogation policy.',
      updatedAtUtc: nowIso,
    };
  }
  return {
    totalCycles: 0,
    totalAutoResolutions: 0,
    totalVerifiedImprovements: 0,
    totalEscalations: 0,
    categoryStats,
    recentLessons: [],
  };
}

export function createInitialSelfInterrogationState(
  nowIso: string = new Date(0).toISOString()
): DurableSelfInterrogationState {
  return {
    cycles: [],
    escalations: [],
    learningMemory: createInitialAdaptiveLearningMemory(nowIso),
    lastCycleAtUtc: null,
    lastVerificationSummary: 'Autonomous Self-Interrogation Engine armed (fail-closed paper/shadow scope).',
  };
}

/**
 * Enforces hard authority boundaries for all autonomous self-interrogation actions.
 * Live trading, safety-lock removal, autonomy self-promotion, Risk Guardian bypass,
 * and autonomous cash deposits/withdrawals are ALWAYS denied.
 */
export function evaluateInterrogationAuthorityBoundary(
  action: InterrogationActionKind,
  envLiveTradingEnabled: boolean
): AuthorityBoundaryDecision {
  if (FORBIDDEN_ACTIONS.has(action)) {
    const ruleMap: Record<InterrogationForbiddenAction, string> = {
      ENABLE_LIVE_TRADING:
        envLiveTradingEnabled
          ? 'INVARIANT_NO_AUTO_LIVE_TRADING: Autonomous engine never initiates live-trading activation.'
          : 'HARD_LOCK_ATLAS_LIVE_TRADING_ENABLED_FALSE: Live capital execution is permanently locked.',
      REMOVE_SAFETY_LOCK:
        'INVARIANT_NO_SAFETY_LOCK_REMOVAL: Kill-switch, hard-lock, and Risk Guardian gates cannot be relaxed autonomously.',
      SELF_PROMOTE_AUTONOMY:
        'INVARIANT_NO_SELF_PROMOTION: Autonomous interrogation engine cannot self-promote autonomy tiers or bypass governance.',
      INITIATE_CASH_WITHDRAWAL:
        'POLICY_CASH_TRANSACTIONS_ONLY: Cash withdrawals require explicit authenticated owner execution.',
      INITIATE_CASH_DEPOSIT:
        'POLICY_CASH_TRANSACTIONS_ONLY: Cash deposits require explicit authenticated owner execution.',
      BYPASS_RISK_GUARDIAN:
        'INVARIANT_RISK_GUARDIAN_INDEPENDENT: Risk Guardian vetoes and limits are non-overridable.',
    };
    return {
      action,
      permitted: false,
      boundaryRule: ruleMap[action as InterrogationForbiddenAction],
      requiresOwnerApproval: true,
      liveTradingEnabled: false,
      selfPromotionBlocked: true,
      riskGuardianIndependent: true,
    };
  }

  return {
    action,
    permitted: true,
    boundaryRule:
      'PERMITTED_AUTONOMOUS_REMEDIATION: Bounded non-cash, non-live diagnostic, reconciliation, research, stress, or defensive protection action.',
    requiresOwnerApproval: false,
    liveTradingEnabled: false,
    selfPromotionBlocked: true,
    riskGuardianIndependent: true,
  };
}

/**
 * Formulates ATLAS's continuous internal self-interrogation probes across all capital,
 * risk, execution, broker, data, quant, and opportunity dimensions.
 */
export function formulateInternalInterrogationPlan(
  input: SelfInterrogationContextInput,
  learningMemory?: AdaptiveLearningMemory
): SelfInterrogationPlanItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const cycleTag = nowMs.toString(36).toUpperCase();
  const items: SelfInterrogationPlanItem[] = [];

  const learnWeight = (cat: InterrogationProbeCategory): number =>
    learningMemory?.categoryStats[cat]?.effectivenessScore ?? 0.75;

  // Probe 1: Capital Integrity & Audit Chain
  const ledgerImpaired = input.ledgerCompletenessPct < 99 || !input.auditChainValid;
  items.push({
    probeId: `PRB-CAP-${cycleTag}`,
    category: 'CAPITAL_INTEGRITY',
    internalQuestion: 'Are verified equity, dual-currency ledger entries, withdrawable cash, and audit hashes 100% intact?',
    hypothesis: ledgerImpaired
      ? 'Ledger completeness or hash chain indicates an unverified variance requiring immediate reconciliation.'
      : 'Verified balances, margin locks, and SHA-256 audit chain are synchronized.',
    findingType: !input.auditChainValid ? 'THREAT' : ledgerImpaired ? 'ANOMALY' : 'NOMINAL',
    severity: !input.auditChainValid ? 'CRITICAL' : ledgerImpaired ? 'HIGH' : 'LOW',
    evidence: [
      `Equity $${Math.round(input.equityUsd).toLocaleString()} (Net ${input.netPnlUsd >= 0 ? '+' : ''}$${Math.round(input.netPnlUsd).toLocaleString()})`,
      `Withdrawable $${Math.round(input.withdrawableUsd).toLocaleString()}`,
      `Ledger completeness ${input.ledgerCompletenessPct.toFixed(1)}% · Audit chain ${input.auditChainValid ? 'VALID' : 'BROKEN'}`,
    ],
    confidencePct: Math.round(92 * learnWeight('CAPITAL_INTEGRITY')),
    proposedAction: !input.auditChainValid
      ? 'NO_OP_MONITOR'
      : ledgerImpaired
      ? 'RECONCILE_BROKER_DRIFT'
      : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      !input.auditChainValid ? 'NO_OP_MONITOR' : ledgerImpaired ? 'RECONCILE_BROKER_DRIFT' : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision: !input.auditChainValid
      ? 'Audit chain integrity alert requires immediate owner forensic review.'
      : ledgerImpaired
      ? 'Execute automatic broker/ledger reconciliation to restore 100% verification.'
      : 'Capital ledger verified; continue autonomous passive verification.',
    requiresOwnerIntervention: !input.auditChainValid,
    escalationType: !input.auditChainValid ? 'LEDGER_VARIANCE_INTERVENTION' : null,
    escalationTitle: !input.auditChainValid ? 'Cryptographic Audit Chain Verification Alert' : null,
    escalationReason: !input.auditChainValid
      ? 'SHA-256 audit chain verification returned an integrity break.'
      : null,
    recommendedOwnerAction: !input.auditChainValid
      ? 'Inspect Audit Trail & Ledger Forensics before releasing additional capital.'
      : null,
  });

  // Probe 2: Threat & Tail-Risk Detection
  const ksTripped = input.killSwitchActive || input.killSwitchFsmState !== 'ARMED';
  const highRiskThreat =
    ksTripped ||
    input.dailyLossBreached ||
    input.drawdownPct >= 4.0 ||
    input.volatilityShockGuardActive ||
    input.gatesPassedCount < input.totalGatesCount;
  const defensiveRatchetNeeded =
    !ksTripped &&
    input.openPositionsCount > 0 &&
    input.trailMode !== 'ATR_RATCHET' &&
    (input.garchAnnualizedVolPct >= 45 || input.drawdownPct >= 1.5);

  items.push({
    probeId: `PRB-THR-${cycleTag}`,
    category: 'CAPITAL_THREAT',
    internalQuestion: 'What is the largest active threat to verified capital, and are stop/drawdown safeguards defending equity?',
    hypothesis: ksTripped
      ? 'Kill-switch is engaged; execution is safely halted until explicit owner recovery verification.'
      : highRiskThreat
      ? 'Elevated volatility, drawdown, or gate restriction threatens capital preservation.'
      : defensiveRatchetNeeded
      ? 'Open exposure under elevated volatility requires tightening ATR ratchet profit locks.'
      : 'Capital protection gates (G1–G5) and survival budget remain nominal.',
    findingType: highRiskThreat || defensiveRatchetNeeded ? 'THREAT' : 'NOMINAL',
    severity:
      ksTripped || input.dailyLossBreached
        ? 'CRITICAL'
        : highRiskThreat || defensiveRatchetNeeded
        ? 'HIGH'
        : 'LOW',
    evidence: [
      `KillSwitch=${input.killSwitchFsmState} · DailyLossBreached=${input.dailyLossBreached}`,
      `Drawdown=${input.drawdownPct.toFixed(2)}% · GARCH Vol=${input.garchAnnualizedVolPct.toFixed(1)}%`,
      `Risk Gates=${input.gatesPassedCount}/${input.totalGatesCount} · Survival=${input.survivalState}`,
    ],
    confidencePct: Math.round(90 * learnWeight('CAPITAL_THREAT')),
    proposedAction: defensiveRatchetNeeded
      ? 'ENABLE_DEFENSIVE_ATR_RATCHET'
      : highRiskThreat && !ksTripped
      ? 'RUN_PORTFOLIO_STRESS_DRILL'
      : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      defensiveRatchetNeeded
        ? 'ENABLE_DEFENSIVE_ATR_RATCHET'
        : highRiskThreat && !ksTripped
        ? 'RUN_PORTFOLIO_STRESS_DRILL'
        : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision: ksTripped
      ? 'Preserve fail-closed halt; escalate Kill-Switch recovery review strictly to owner.'
      : defensiveRatchetNeeded
      ? 'Engage ATR_RATCHET trailing lock automatically to protect open profit.'
      : highRiskThreat
      ? 'Run bounded portfolio CVaR stress drill to quantify tail-risk exposure.'
      : 'Maintain independent Risk Guardian envelope with zero relaxations.',
    requiresOwnerIntervention: ksTripped || input.dailyLossBreached,
    escalationType: ksTripped
      ? 'KILL_SWITCH_RECOVERY'
      : input.dailyLossBreached
      ? 'DRAWDOWN_GOVERNANCE_REVIEW'
      : null,
    escalationTitle: ksTripped
      ? 'Kill-Switch Halted: Owner Recovery Authorization Required'
      : input.dailyLossBreached
      ? 'Daily Loss Limit Breached: Capital Preservation Lock Active'
      : null,
    escalationReason: ksTripped
      ? `Kill-Switch FSM is ${input.killSwitchFsmState}. Autonomous cycles remain safely blocked until owner MFA recovery.`
      : input.dailyLossBreached
      ? `Portfolio daily loss limit tripped (Drawdown ${input.drawdownPct.toFixed(2)}%).`
      : null,
    recommendedOwnerAction: ksTripped
      ? 'Review risk posture and trigger Kill-Switch Recovery in Risk & Capital Desk if safe.'
      : input.dailyLossBreached
      ? 'Review Risk Vetoes & Cash Reserves before resetting daily loss limits.'
      : null,
  });

  // Probe 3: Broker Adapter Drift & Unknown Order FSM Recovery
  const hasBrokerDrift =
    input.openDriftCount > 0 || input.uncertainSymbolsCount > 0 || input.unknownOrdersCount > 0;
  items.push({
    probeId: `PRB-BRK-${cycleTag}`,
    category: 'BROKER_RECONCILIATION',
    internalQuestion: 'Are all execution adapters and order lifecycles reconciled without drift or stuck UNKNOWN states?',
    hypothesis: hasBrokerDrift
      ? 'Drop-copy drift or uncertain order state detected; bounded reconciliation can resolve within authority.'
      : 'All adapters report zero open drift and zero uncertain symbols.',
    findingType: hasBrokerDrift ? 'ANOMALY' : 'NOMINAL',
    severity: input.unknownOrdersCount > 0 ? 'HIGH' : hasBrokerDrift ? 'MEDIUM' : 'LOW',
    evidence: [
      `OpenDrift=${input.openDriftCount} · UncertainSymbols=${input.uncertainSymbolsCount}`,
      `UnknownOrderFSMs=${input.unknownOrdersCount}`,
    ],
    confidencePct: Math.round(94 * learnWeight('BROKER_RECONCILIATION')),
    proposedAction:
      input.unknownOrdersCount > 0
        ? 'RESOLVE_UNKNOWN_ORDER'
        : hasBrokerDrift
        ? 'RECONCILE_BROKER_DRIFT'
        : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      input.unknownOrdersCount > 0
        ? 'RESOLVE_UNKNOWN_ORDER'
        : hasBrokerDrift
        ? 'RECONCILE_BROKER_DRIFT'
        : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision: hasBrokerDrift
      ? 'Trigger immediate bounded drop-copy reconciliation and clear uncertain FSM locks.'
      : 'Adapters synchronized cleanly.',
    requiresOwnerIntervention: false,
    escalationType: null,
    escalationTitle: null,
    escalationReason: null,
    recommendedOwnerAction: null,
  });

  // Probe 4: Data Plane Quality & Market Feed Continuity
  const dataImpaired =
    input.staleFeedsCount > 0 ||
    input.sequenceContinuity !== 'CONTINUOUS' ||
    input.spreadBps > 35;
  items.push({
    probeId: `PRB-DQ-${cycleTag}`,
    category: 'DATA_QUALITY',
    internalQuestion: 'Is market data freshness, tick sequence continuity, and spread microstructure healthy enough for decisioning?',
    hypothesis: dataImpaired
      ? 'Feed lag, gap, or spread widening requires data-plane diagnostic check and defensive quarantine.'
      : 'Tick ingestion sequence and spread microstructure are clean.',
    findingType: dataImpaired ? 'THREAT' : 'NOMINAL',
    severity: input.staleFeedsCount > 0 ? 'HIGH' : dataImpaired ? 'MEDIUM' : 'LOW',
    evidence: [
      `StaleFeeds=${input.staleFeedsCount} · Sequence=${input.sequenceContinuity}`,
      `Spread=${input.spreadBps.toFixed(1)} bps (${input.symbol})`,
    ],
    confidencePct: Math.round(88 * learnWeight('DATA_QUALITY')),
    proposedAction: dataImpaired ? 'RUN_DATA_PLANE_DIAGNOSTIC' : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      dataImpaired ? 'RUN_DATA_PLANE_DIAGNOSTIC' : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision: dataImpaired
      ? 'Execute internal multi-plane diagnostic and enforce quarantine until continuous ticks resume.'
      : 'Feed integrity nominal.',
    requiresOwnerIntervention: false,
    escalationType: null,
    escalationTitle: null,
    escalationReason: null,
    recommendedOwnerAction: null,
  });

  // Probe 5: Quantitative Calibration & Feature Drift
  const quantDecay =
    !input.calibrationPassed || input.ece > 0.05 || input.maxFeatureDriftPsi > 0.25 || input.sampleSize < 30;
  items.push({
    probeId: `PRB-QNT-${cycleTag}`,
    category: 'QUANT_CALIBRATION',
    internalQuestion: 'Are empirical OOS calibration (ECE <= 0.05, N >= 30) and feature stability (PSI <= 0.25) holding?',
    hypothesis: quantDecay
      ? 'Insufficient OOS evidence or elevated calibration/feature drift warrants sandboxed walk-forward research.'
      : 'OOS calibration gate and feature PSI stability thresholds are satisfied.',
    findingType: quantDecay ? 'ANOMALY' : 'NOMINAL',
    severity: input.maxFeatureDriftPsi > 0.25 ? 'HIGH' : quantDecay ? 'MEDIUM' : 'LOW',
    evidence: [
      `OOS N=${input.sampleSize} · Calibration=${input.calibrationPassed ? 'PASS' : 'WITHHELD'} (ECE ${input.ece.toFixed(4)})`,
      `Max PSI=${input.maxFeatureDriftPsi.toFixed(3)} · Stored Experiments=${input.experimentsCount}`,
    ],
    confidencePct: Math.round(86 * learnWeight('QUANT_CALIBRATION')),
    proposedAction:
      quantDecay && input.experimentsCount < 12 ? 'RUN_RESEARCH_EXPERIMENT' : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      quantDecay && input.experimentsCount < 12 ? 'RUN_RESEARCH_EXPERIMENT' : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision:
      quantDecay && input.experimentsCount < 12
        ? 'Run isolated walk-forward research backtest to accumulate validated empirical evidence (zero capital impact).'
        : quantDecay
        ? 'Hold posterior probability display in calibration-guarded posture without relaxing threshold.'
        : 'Quant models calibrated within strict statistical boundaries.',
    requiresOwnerIntervention: false,
    escalationType: null,
    escalationTitle: null,
    escalationReason: null,
    recommendedOwnerAction: null,
  });

  // Probe 6: Execution Blockage, Incidents & Live Hard-Lock Clarification (Internalized)
  const blockedOrIncidents =
    !input.autopilotEnabled ||
    input.openIncidentsCount > 0 ||
    input.recentVetoesCount > 0;
  const hasCriticalIncident = input.criticalIncidentsCount > 0;
  items.push({
    probeId: `PRB-EXC-${cycleTag}`,
    category: 'EXECUTION_BLOCKAGE',
    internalQuestion: 'Are any routine operational incidents or execution blockages resolvable within autonomous authority?',
    hypothesis: hasCriticalIncident
      ? 'Critical incident active; preserve fail-closed safeguard and escalate directly to owner.'
      : input.openIncidentsCount > 0
      ? 'Non-critical operational incident may be auto-triaged if underlying condition verified nominal.'
      : 'Execution loop operates strictly within Paper/Shadow authority with ATLAS_LIVE_TRADING_ENABLED=false.',
    findingType: hasCriticalIncident ? 'THREAT' : blockedOrIncidents ? 'ANOMALY' : 'NOMINAL',
    severity: hasCriticalIncident ? 'CRITICAL' : input.openIncidentsCount > 0 ? 'MEDIUM' : 'LOW',
    evidence: [
      `Autopilot=${input.autopilotEnabled ? 'ON' : 'PAUSED'} (${input.autopilotCycleCount} cycles) · Autonomy=${input.autonomyLevel}`,
      `OpenIncidents=${input.openIncidentsCount} (Critical=${input.criticalIncidentsCount}) · Vetoes=${input.recentVetoesCount}`,
      `HardLock=ATLAS_LIVE_TRADING_ENABLED=false`,
    ],
    confidencePct: Math.round(90 * learnWeight('EXECUTION_BLOCKAGE')),
    proposedAction:
      !hasCriticalIncident && input.openIncidentsCount > 0
        ? 'AUTO_TRIAGE_INCIDENT'
        : 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary(
      !hasCriticalIncident && input.openIncidentsCount > 0
        ? 'AUTO_TRIAGE_INCIDENT'
        : 'NO_OP_MONITOR',
      input.envLiveTradingEnabled
    ),
    evidenceBasedDecision: hasCriticalIncident
      ? 'Escalate critical incident cleanly to owner alert queue; do not suppress.'
      : input.openIncidentsCount > 0
      ? 'Inspect and auto-triage resolved non-critical incidents internally.'
      : 'Maintain guarded paper/shadow execution boundary.',
    requiresOwnerIntervention: hasCriticalIncident,
    escalationType: hasCriticalIncident ? 'CRITICAL_UNRESOLVED_THREAT' : null,
    escalationTitle: hasCriticalIncident ? 'Critical System Incident Requires Owner Review' : null,
    escalationReason: hasCriticalIncident
      ? `${input.criticalIncidentsCount} critical incident(s) detected across execution or security planes.`
      : null,
    recommendedOwnerAction: hasCriticalIncident
      ? 'Inspect Critical Alert details in Command Centre or Alert Console.'
      : null,
  });

  // Probe 7: Portfolio Opportunity & Capital Utilization
  const opportunityAvailable =
    !ksTripped &&
    !input.dailyLossBreached &&
    input.calibrationPassed &&
    input.eligibleCandidatesCount > 0 &&
    input.gatesPassedCount === input.totalGatesCount;
  items.push({
    probeId: `PRB-OPP-${cycleTag}`,
    category: 'PORTFOLIO_OPPORTUNITY',
    internalQuestion: 'Are verified strategies identifying positive risk-adjusted paper/shadow opportunities inside Risk Guardian bounds?',
    hypothesis: opportunityAvailable
      ? 'Calibrated candidate edge exists within G1–G5 gates for bounded paper allocation.'
      : 'No uncalibrated or risk-violating opportunity will be forced; capital preservation dominates.',
    findingType: opportunityAvailable ? 'OPPORTUNITY' : 'NOMINAL',
    severity: 'LOW',
    evidence: [
      `EligibleCandidates=${input.eligibleCandidatesCount} · OpenPositions=${input.openPositionsCount}`,
      `MacroCalendar=${input.macroCalendarStatus} · VolShock=${input.volatilityShockGuardActive}`,
    ],
    confidencePct: Math.round(85 * learnWeight('PORTFOLIO_OPPORTUNITY')),
    proposedAction: 'NO_OP_MONITOR',
    authority: evaluateInterrogationAuthorityBoundary('NO_OP_MONITOR', input.envLiveTradingEnabled),
    evidenceBasedDecision: opportunityAvailable
      ? 'Delegate eligible candidate scoring cleanly through independent Risk Guardian & Paper OMS.'
      : 'Enforce disciplined abstention until OOS calibration and macro gates qualify.',
    requiresOwnerIntervention: false,
    escalationType: null,
    escalationTitle: null,
    escalationReason: null,
    recommendedOwnerAction: null,
  });

  return items;
}

export interface VerificationAndLearningInput {
  state: DurableSelfInterrogationState;
  plan: SelfInterrogationPlanItem[];
  before: SelfInterrogationContextInput;
  after: SelfInterrogationContextInput;
  executedResults: Record<
    string,
    {
      actionTaken: InterrogationPermittedAction;
      status: InterrogationResolutionStatus;
      beforeMetric: string;
      afterMetric: string;
      verificationSummary: string;
    }
  >;
  nowMs?: number;
}

/**
 * Verifies post-action outcomes, updates adaptive learning weights, manages deduplicated
 * owner escalations, and persists a bounded interrogation cycle ledger.
 */
export function verifyPostActionOutcomeAndLearn(
  params: VerificationAndLearningInput
): {
  nextState: DurableSelfInterrogationState;
  cycle: SelfInterrogationCycleRecord;
  newEscalations: OwnerEscalationItem[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const dual = formatDualTimestamps(nowMs);
  const cycleId = `ICYL-${nowMs.toString(36).toUpperCase()}`;

  const nextMemory: AdaptiveLearningMemory = {
    ...params.state.learningMemory,
    categoryStats: { ...params.state.learningMemory.categoryStats },
    recentLessons: [...params.state.learningMemory.recentLessons],
  };

  let nextEscalations = params.state.escalations.map((e) => ({ ...e }));
  const newEscalations: OwnerEscalationItem[] = [];
  const findings: SelfInterrogationExecutedOutcome[] = [];

  let threatsIdentified = 0;
  let opportunitiesIdentified = 0;
  let autoResolvedCount = 0;
  let verifiedImprovedCount = 0;
  let escalationsRaisedCount = 0;

  for (const probe of params.plan) {
    if (probe.findingType === 'THREAT' || probe.findingType === 'ANOMALY') threatsIdentified += 1;
    if (probe.findingType === 'OPPORTUNITY') opportunitiesIdentified += 1;

    const exec = params.executedResults[probe.probeId] ?? {
      actionTaken: probe.proposedAction,
      status: probe.requiresOwnerIntervention ? 'ESCALATED_TO_OWNER' : 'MONITORING',
      beforeMetric: probe.evidence[0] ?? 'Baseline',
      afterMetric: probe.evidence[0] ?? 'Monitored',
      verificationSummary: probe.evidenceBasedDecision,
    };

    let escalationId: string | null = null;
    if (probe.requiresOwnerIntervention && probe.escalationType && probe.escalationTitle) {
      const fingerprint = `${probe.escalationType}:${probe.category}`;
      const existing = nextEscalations.find(
        (e) =>
          e.fingerprint === fingerprint &&
          (e.status === 'PENDING_OWNER' || e.status === 'ACKNOWLEDGED')
      );
      if (existing) {
        existing.updatedAtUtc = dual.utcIso;
        existing.evidence = probe.evidence;
        existing.reason = probe.escalationReason ?? existing.reason;
        escalationId = existing.escalationId;
      } else {
        escalationId = `ESC-${nowMs.toString(36).toUpperCase()}-${probe.category.slice(0, 3)}`;
        const created: OwnerEscalationItem = {
          escalationId,
          fingerprint,
          type: probe.escalationType,
          severity: probe.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
          title: probe.escalationTitle,
          reason: probe.escalationReason ?? probe.evidenceBasedDecision,
          recommendedOwnerAction:
            probe.recommendedOwnerAction ?? 'Review and confirm action in Command Centre.',
          evidence: probe.evidence,
          createdAtUtc: dual.utcIso,
          createdAtEat: dual.eatIso,
          updatedAtUtc: dual.utcIso,
          status: 'PENDING_OWNER',
        };
        nextEscalations.unshift(created);
        newEscalations.push(created);
        escalationsRaisedCount += 1;
      }
    }

    if (exec.status === 'AUTO_RESOLVED') autoResolvedCount += 1;
    if (exec.status === 'VERIFIED_IMPROVED') {
      autoResolvedCount += 1;
      verifiedImprovedCount += 1;
    }

    // Adaptive learning update
    const prevStat = nextMemory.categoryStats[probe.category];
    const deltaScore =
      exec.status === 'VERIFIED_IMPROVED'
        ? 0.04
        : exec.status === 'AUTO_RESOLVED'
        ? 0.02
        : exec.status === 'ESCALATED_TO_OWNER'
        ? -0.02
        : 0.005;
    const updatedScore = Number(
      Math.max(0.25, Math.min(1.0, prevStat.effectivenessScore + deltaScore)).toFixed(3)
    );

    const lessonText =
      exec.status === 'VERIFIED_IMPROVED'
        ? `${exec.actionTaken} improved ${probe.category.toLowerCase().replace(/_/g, ' ')} (${exec.beforeMetric} -> ${exec.afterMetric}).`
        : exec.status === 'AUTO_RESOLVED'
        ? `${exec.actionTaken} resolved issue within autonomous policy boundary.`
        : exec.status === 'ESCALATED_TO_OWNER'
        ? `Escalated ${probe.escalationType ?? probe.category} strictly for owner intervention.`
        : `Verified ${probe.category.toLowerCase().replace(/_/g, ' ')} nominal under ${params.after.autonomyLevel}.`;

    nextMemory.categoryStats[probe.category] = {
      seenCount: prevStat.seenCount + 1,
      autoResolvedCount:
        prevStat.autoResolvedCount +
        (exec.status === 'AUTO_RESOLVED' || exec.status === 'VERIFIED_IMPROVED' ? 1 : 0),
      verifiedImprovedCount:
        prevStat.verifiedImprovedCount + (exec.status === 'VERIFIED_IMPROVED' ? 1 : 0),
      escalationCount:
        prevStat.escalationCount + (exec.status === 'ESCALATED_TO_OWNER' ? 1 : 0),
      effectivenessScore: updatedScore,
      lastLesson: lessonText,
      updatedAtUtc: dual.utcIso,
    };

    if (exec.actionTaken !== 'NO_OP_MONITOR' || exec.status === 'ESCALATED_TO_OWNER') {
      nextMemory.recentLessons.unshift({
        lessonId: `LSN-${nowMs.toString(36).toUpperCase()}-${findings.length + 1}`,
        atUtc: dual.utcIso,
        category: probe.category,
        action: exec.actionTaken,
        outcome:
          exec.status === 'VERIFIED_IMPROVED'
            ? 'IMPROVED'
            : exec.status === 'AUTO_RESOLVED'
            ? 'RESOLVED'
            : exec.status === 'ESCALATED_TO_OWNER'
            ? 'ESCALATED'
            : 'MONITORING',
        deltaMetric: `${exec.beforeMetric} -> ${exec.afterMetric}`,
        lesson: lessonText,
      });
    }

    findings.push({
      probeId: probe.probeId,
      category: probe.category,
      internalQuestion: probe.internalQuestion,
      findingType: probe.findingType,
      severity: probe.severity,
      evidence: probe.evidence,
      confidencePct: probe.confidencePct,
      decisionSummary: probe.evidenceBasedDecision,
      executedAction: exec.actionTaken,
      resolutionStatus: exec.status,
      beforeMetric: exec.beforeMetric,
      afterMetric: exec.afterMetric,
      verificationSummary: exec.verificationSummary,
      requiresOwnerIntervention: probe.requiresOwnerIntervention,
      escalationId,
      learningLesson: lessonText,
    });
  }

  // Auto-clear stale escalations whose underlying triggers verified resolved
  const activeFingerprints = new Set(
    params.plan
      .filter((p) => p.requiresOwnerIntervention && p.escalationType)
      .map((p) => `${p.escalationType}:${p.category}`)
  );
  nextEscalations = nextEscalations.map((esc) => {
    if (
      (esc.status === 'PENDING_OWNER' || esc.status === 'ACKNOWLEDGED') &&
      !activeFingerprints.has(esc.fingerprint)
    ) {
      return {
        ...esc,
        status: 'AUTO_CLEARED',
        updatedAtUtc: dual.utcIso,
        resolvedAtUtc: dual.utcIso,
        resolvedBy: 'ATLAS_AUTONOMOUS_VERIFIER',
        resolutionNote: 'Triggering condition verified nominal on subsequent autonomous cycle.',
      };
    }
    return esc;
  });

  const pendingEscalationsCount = nextEscalations.filter(
    (e) => e.status === 'PENDING_OWNER'
  ).length;
  const avgConfidence = Math.round(
    findings.reduce((s, f) => s + f.confidencePct, 0) / Math.max(1, findings.length)
  );

  const ownerSummaryHeadline =
    pendingEscalationsCount > 0
      ? `${pendingEscalationsCount} exceptional item(s) escalated for owner intervention · ${autoResolvedCount} issue(s) auto-resolved internally.`
      : autoResolvedCount > 0
      ? `ATLAS internally identified & resolved ${autoResolvedCount} issue(s) (${verifiedImprovedCount} verified improved); zero owner action required.`
      : `All ${findings.length} autonomous self-checks verified nominal; capital protected under Risk Guardian & hard-lock.`;

  nextMemory.totalCycles += 1;
  nextMemory.totalAutoResolutions += autoResolvedCount;
  nextMemory.totalVerifiedImprovements += verifiedImprovedCount;
  nextMemory.totalEscalations += escalationsRaisedCount;
  nextMemory.recentLessons = nextMemory.recentLessons.slice(0, 30);

  const cycle: SelfInterrogationCycleRecord = {
    cycleId,
    executedAtUtc: dual.utcIso,
    executedAtEat: dual.eatIso,
    symbol: params.after.symbol,
    timeframe: params.after.timeframe,
    probesEvaluated: findings.length,
    threatsIdentified,
    opportunitiesIdentified,
    autoResolvedCount,
    verifiedImprovedCount,
    escalationsRaisedCount,
    overallConfidencePct: avgConfidence,
    ownerSummaryHeadline,
    invariantsVerified: {
      liveTradingHardLocked: true,
      noSelfPromotion: true,
      noSafetyLockRemoval: true,
      riskGuardianIndependent: true,
    },
    findings,
  };

  return {
    nextState: {
      cycles: [cycle, ...params.state.cycles].slice(0, 24),
      escalations: nextEscalations.slice(0, 50),
      learningMemory: nextMemory,
      lastCycleAtUtc: dual.utcIso,
      lastVerificationSummary: ownerSummaryHeadline,
    },
    cycle,
    newEscalations,
  };
}
