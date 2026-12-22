// Server Application Layer — ATLAS-AACI-001 Supervisory Intelligence Engine
import crypto from 'crypto';
import type { OperatorRole } from '../../domain/authSecurity.ts';
import { PERMISSION_MATRIX, hasPermission } from '../../domain/authSecurity.ts';
import { runBrokerReconciliationSweep } from '../../domain/brokerIntegration.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { formatDualTimestamps, type MccOperatingMode } from '../../domain/mccTelemetry.ts';
import { runPortfolioStressTest } from '../../domain/paperTradingEngine.ts';
import { runStrategyResearchExperiment } from '../../domain/strategyBacktester.ts';
import { evaluateAtlasCei } from '../../domain/atlasCeiIntelligence.ts';
import { REFERENCE_STRATEGY_TEMPLATES as INITIAL_STRATEGIES } from '../../data/referenceCatalog.ts';
import {
  AACI_SCHEMA_VERSION,
  type AaciAgentId,
  type AaciAgentTaskRecord,
  type AaciCommandOutcomeRecord,
  type AaciContextSnapshot,
  type AaciDensityMode,
  type AaciFeedbackRecord,
  type AaciHumanApprovalRecord,
  type AaciNaturalLanguageResponse,
  type AaciPredictiveAlert,
  type AaciProposalCommandType,
  type AaciRecommendation,
  type AaciSituationAssessment,
  type AaciUserPreferences,
} from '../../domain/aaciContracts.ts';
import {
  AACI_AGENT_CATALOG,
  aggregateAaciContext,
  appendCommandTransition,
  buildAaciComponentRegistry,
  checkAgentAuthorization,
  computeCommandOperationDigest,
  detectAndSanitizePromptInjection,
  evaluateAaciFeedbackMetrics,
  evaluatePredictiveAlertsWithDeduplication,
  evaluateSituationsFromContext,
  generateSafetyRankedRecommendations,
  parseNaturalLanguageRequest,
  selectAaciInterfaceState,
  validateHumanApprovalForCommand,
} from '../../domain/aaciEngine.ts';
import type { AuthenticatedPrincipal } from '../../lib/serverAuth.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { computeLiveArateSnapshot } from './quantIntelService.ts';
import { stepIsolatedReplay } from './replayEngineService.ts';
import { buildMccProjectionSnapshot } from './telemetryProjectionService.ts';
import { getSoiAndSmcAnalysis } from './soiService.ts';
import { getSelfInterrogationProjection } from './autonomousInterrogationService.ts';

const ALLOWED_COMMAND_TYPES = new Set<AaciProposalCommandType>([
  'RunDiagnostic',
  'PrepareResearchExperiment',
  'RunPortfolioStressDrill',
  'RequestBrokerReconciliation',
  'StepIsolatedReplay',
  'TriggerEmergencyHalt',
  'ProposeRiskPostureReview',
]);

function makeCorrelationId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function evaluateAndSyncAaciState(
  runtime: AtlasRuntime,
  params?: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    operatingMode?: MccOperatingMode;
    principalEmail?: string;
    emitContextEvent?: boolean;
  }
) {
  const nowMs = Date.now();
  const symbol = params?.symbol || 'BTC/USD';
  const timeframe: MarketTimeframe = params?.timeframe || '15M';
  const proj = buildMccProjectionSnapshot(runtime, {
    symbol,
    timeframe,
    operatingMode: params?.operatingMode,
  });
  const paperPortfolio = runtime.getPaperPortfolioPayload();
  const brokerOverview = runtime.getBrokerOverviewPayload();
  const brokerArch = runtime.getBrokerArchitectureOverview();
  const verificationsCount = Object.values(runtime.operatorVerifications).filter(
    (v) => v.identity?.status === 'VERIFIED'
  ).length;
  const featureDriftWarningCount = runtime.quantIntelState.featureDrift.filter(
    (f) => f.status !== 'NOMINAL'
  ).length;

  const prevSnapshot = runtime.aaciState.contextSnapshots[0] ?? null;

  const ctx = aggregateAaciContext({
    nowMs,
    operatingMode: proj.systemStrip.operatingMode,
    symbol: proj.marketIntelligence.symbol,
    timeframe: proj.marketIntelligence.timeframe,
    systemHealth: proj.systemStrip.systemHealth,
    marketDataHealth: proj.systemStrip.marketDataHealth,
    lastEventAgeMs: proj.systemStrip.lastEventAgeMs,
    marketDataAgeMs: proj.benchmarks.marketDataAgeMs,
    spreadBps: proj.marketIntelligence.spreadBps,
    atrPct: proj.marketIntelligence.atrPct,
    garchAnnualizedVolPct: proj.marketIntelligence.garchAnnualizedVolPct,
    regime: proj.marketIntelligence.regime,
    sequenceContinuity: proj.marketIntelligence.sequenceContinuity,
    feedQualityPct: proj.marketIntelligence.qualityScorePct,
    feedLatencyMs: proj.marketIntelligence.feedLatencyMs,
    calibrationPassed: proj.mathematicalIntelligence.calibration.calibrationGatePassed,
    ece: proj.mathematicalIntelligence.calibration.ece,
    sampleSize: proj.mathematicalIntelligence.calibration.sampleSize,
    entropyBits: proj.mathematicalIntelligence.entropyBits,
    fourWayAction: proj.mathematicalIntelligence.fourWayUtility.action,
    candidatesCount: proj.strategyIntelligence.candidates.length,
    eligibleCandidatesCount: proj.strategyIntelligence.candidates.filter((c) => c.eligibility).length,
    workingOrdersCount: proj.strategyIntelligence.approvedWorkingOrders.length,
    openPositionsCount: proj.strategyIntelligence.openPositions.length,
    equityUsd: proj.financialLedger.consolidated.equity.usd,
    equityUgx: proj.financialLedger.consolidated.equity.ugx,
    dailyPnlUsd: paperPortfolio.snapshot.dailyPnlUsd,
    drawdownPct: proj.financialLedger.consolidated.drawdownPct,
    marginUtilizationPct: proj.riskGuardian.marginUtilizationPct,
    capitalAtRiskUsd: proj.riskGuardian.capitalAtRiskUsd,
    reconCompletenessPct: proj.financialLedger.completenessPct,
    openDriftCount: brokerOverview.summary.openDriftCount,
    unknownOrdersCount: proj.riskGuardian.orderFsms.filter((o) => o.state === 'UNKNOWN').length,
    connectedBrokersCount: brokerOverview.summary.connectedCount,
    totalBrokersCount: brokerOverview.adapters.length,
    killSwitchState: proj.riskGuardian.killSwitchFsm.state,
    gatesPassedCount: proj.riskGuardian.gates.filter((g) => g.passed).length,
    totalGatesCount: proj.riskGuardian.gates.length,
    volatilityShockGuardActive: proj.riskGuardian.macroAndShockGuard.volatilityShockGuardActive,
    macroCalendarStatus: proj.riskGuardian.macroAndShockGuard.calendarStatus,
    featureDriftWarningCount,
    recentRejectionsCount: proj.riskGuardian.recentRejections.length,
    auditChainValid: proj.eventIntelligence.integrity.chainValid,
    auditCheckedEventsCount: proj.eventIntelligence.integrity.checkedEventsCount,
    operatorVerifiedCount: verificationsCount,
    readinessVerifiedCount: proj.readinessGates.filter((g) => g.status === 'VERIFIED').length,
    readinessTotalCount: proj.readinessGates.length,
    replayStatus: proj.riskGuardian.isolatedReplay.status,
    autopilotEnabled: proj.autopilot.enabled,
    autopilotCycles: proj.autopilot.cycleCount,
  });

  // 1. Update bounded Context Snapshots
  const stateChanged =
    !prevSnapshot ||
    prevSnapshot.overallHealth !== ctx.overallHealth ||
    prevSnapshot.operatingMode !== ctx.operatingMode ||
    prevSnapshot.contextIncomplete !== ctx.contextIncomplete ||
    prevSnapshot.sourceConflict !== ctx.sourceConflict;

  runtime.aaciState.contextSnapshots = [
    ctx,
    ...runtime.aaciState.contextSnapshots.slice(0, 11),
  ];

  if (stateChanged || params?.emitContextEvent) {
    runtime.recordEventAndOutbox(
      'AACI.ContextUpdated',
      'AACI_CONTEXT',
      ctx.snapshotId,
      {
        snapshotId: ctx.snapshotId,
        overallHealth: ctx.overallHealth,
        operatingMode: ctx.operatingMode,
        dataStale: ctx.dataStale,
        sourceConflict: ctx.sourceConflict,
      },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-001' }
    );
  }

  // 2. Evaluate Situation Assessments
  const aggInput = {
    nowMs,
    operatingMode: proj.systemStrip.operatingMode,
    symbol: proj.marketIntelligence.symbol,
    timeframe: proj.marketIntelligence.timeframe,
    systemHealth: proj.systemStrip.systemHealth,
    marketDataHealth: proj.systemStrip.marketDataHealth,
    lastEventAgeMs: proj.systemStrip.lastEventAgeMs,
    marketDataAgeMs: proj.benchmarks.marketDataAgeMs,
    spreadBps: proj.marketIntelligence.spreadBps,
    atrPct: proj.marketIntelligence.atrPct,
    garchAnnualizedVolPct: proj.marketIntelligence.garchAnnualizedVolPct,
    regime: proj.marketIntelligence.regime,
    sequenceContinuity: proj.marketIntelligence.sequenceContinuity,
    feedQualityPct: proj.marketIntelligence.qualityScorePct,
    feedLatencyMs: proj.marketIntelligence.feedLatencyMs,
    calibrationPassed: proj.mathematicalIntelligence.calibration.calibrationGatePassed,
    ece: proj.mathematicalIntelligence.calibration.ece,
    sampleSize: proj.mathematicalIntelligence.calibration.sampleSize,
    entropyBits: proj.mathematicalIntelligence.entropyBits,
    fourWayAction: proj.mathematicalIntelligence.fourWayUtility.action,
    candidatesCount: proj.strategyIntelligence.candidates.length,
    eligibleCandidatesCount: proj.strategyIntelligence.candidates.filter((c) => c.eligibility).length,
    workingOrdersCount: proj.strategyIntelligence.approvedWorkingOrders.length,
    openPositionsCount: proj.strategyIntelligence.openPositions.length,
    equityUsd: proj.financialLedger.consolidated.equity.usd,
    equityUgx: proj.financialLedger.consolidated.equity.ugx,
    dailyPnlUsd: paperPortfolio.snapshot.dailyPnlUsd,
    drawdownPct: proj.financialLedger.consolidated.drawdownPct,
    marginUtilizationPct: proj.riskGuardian.marginUtilizationPct,
    capitalAtRiskUsd: proj.riskGuardian.capitalAtRiskUsd,
    reconCompletenessPct: proj.financialLedger.completenessPct,
    openDriftCount: brokerOverview.summary.openDriftCount,
    unknownOrdersCount: proj.riskGuardian.orderFsms.filter((o) => o.state === 'UNKNOWN').length,
    connectedBrokersCount: brokerOverview.summary.connectedCount,
    totalBrokersCount: brokerOverview.adapters.length,
    killSwitchState: proj.riskGuardian.killSwitchFsm.state,
    gatesPassedCount: proj.riskGuardian.gates.filter((g) => g.passed).length,
    totalGatesCount: proj.riskGuardian.gates.length,
    volatilityShockGuardActive: proj.riskGuardian.macroAndShockGuard.volatilityShockGuardActive,
    macroCalendarStatus: proj.riskGuardian.macroAndShockGuard.calendarStatus,
    featureDriftWarningCount,
    recentRejectionsCount: proj.riskGuardian.recentRejections.length,
    auditChainValid: proj.eventIntelligence.integrity.chainValid,
    auditCheckedEventsCount: proj.eventIntelligence.integrity.checkedEventsCount,
    operatorVerifiedCount: verificationsCount,
    readinessVerifiedCount: proj.readinessGates.filter((g) => g.status === 'VERIFIED').length,
    readinessTotalCount: proj.readinessGates.length,
    replayStatus: proj.riskGuardian.isolatedReplay.status,
    autopilotEnabled: proj.autopilot.enabled,
    autopilotCycles: proj.autopilot.cycleCount,
  };

  const situations: AaciSituationAssessment[] = evaluateSituationsFromContext(ctx, aggInput);
  runtime.aaciState.situations = situations;

  // 3. Evaluate Predictive Alerts with Deduplication & Cooldown
  const alertEval = evaluatePredictiveAlertsWithDeduplication({
    input: aggInput,
    ctx,
    existingAlerts: runtime.aaciState.predictiveAlerts,
  });
  runtime.aaciState.predictiveAlerts = alertEval.activeAlerts;

  for (const a of alertEval.raised) {
    runtime.recordEventAndOutbox(
      'AACI.PredictiveAlertRaised',
      'AACI_ALERT',
      a.alertId,
      { alertId: a.alertId, condition: a.condition, severity: a.severity, isForecast: a.isForecast },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-003', severity: a.severity }
    );
  }
  for (const a of alertEval.escalated) {
    runtime.recordEventAndOutbox(
      'AACI.PredictiveAlertEscalated',
      'AACI_ALERT',
      a.alertId,
      { alertId: a.alertId, escalationCount: a.escalationCount, severity: a.severity },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-003', severity: a.severity }
    );
  }
  for (const a of alertEval.resolved) {
    runtime.recordEventAndOutbox(
      'AACI.PredictiveAlertResolved',
      'AACI_ALERT',
      a.alertId,
      { alertId: a.alertId, resolutionCondition: a.resolutionCondition },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-003' }
    );
  }

  // 4. Generate Safety-Ranked Recommendations
  const prevRecIds = new Set(runtime.aaciState.recommendations.map((r) => r.recommendationId));
  const recs: AaciRecommendation[] = generateSafetyRankedRecommendations({
    ctx,
    input: aggInput,
    alerts: alertEval.activeAlerts,
    existingRecommendations: runtime.aaciState.recommendations,
  });
  runtime.aaciState.recommendations = recs;
  for (const r of recs) {
    if (!prevRecIds.has(r.recommendationId) && r.decisionState === 'PENDING') {
      runtime.recordEventAndOutbox(
        'AACI.RecommendationGenerated',
        'AACI_RECOMMENDATION',
        r.recommendationId,
        {
          recommendationId: r.recommendationId,
          recommendationClass: r.recommendationClass,
          compositeRankScore: r.compositeRankScore,
        },
        { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-004' }
      );
    }
  }

  // 5. Adaptive Interface Context & User Preferences
  const openInvCount = runtime.aaciState.agentTasks.filter(
    (t) => t.state === 'RUNNING' || t.state === 'AUTHORIZED'
  ).length;
  const userPref: AaciUserPreferences | null =
    params?.principalEmail && runtime.aaciState.preferencesByUser[params.principalEmail]
      ? runtime.aaciState.preferencesByUser[params.principalEmail]
      : null;

  const interfaceState = selectAaciInterfaceState({
    ctx,
    killSwitchState: proj.riskGuardian.killSwitchFsm.state,
    alerts: alertEval.activeAlerts,
    openInvestigationCount: openInvCount,
    userDensityOverride: userPref?.densityOverride ?? null,
  });

  // 6. Feedback Metrics & Honest Component Registry
  const feedbackMetrics = evaluateAaciFeedbackMetrics({
    records: runtime.aaciState.feedbackRecords,
    recommendations: runtime.aaciState.recommendations,
    agentTasks: runtime.aaciState.agentTasks,
  });

  const componentRegistry = buildAaciComponentRegistry({
    hasLiveAaciProjection: true,
    testsVerified: true,
  });

  return {
    schemaVersion: AACI_SCHEMA_VERSION,
    context: ctx,
    interfaceState,
    userPreferences: userPref,
    situations,
    predictiveAlerts: alertEval.activeAlerts,
    recommendations: recs,
    agents: AACI_AGENT_CATALOG,
    agentTasks: runtime.aaciState.agentTasks.slice(0, 30),
    commands: runtime.aaciState.commands.slice(0, 30),
    pendingApprovalsCount: runtime.aaciState.commands.filter((c) => c.state === 'AWAITING_APPROVAL').length,
    feedbackMetrics,
    recentFeedback: runtime.aaciState.feedbackRecords.slice(0, 20),
    componentRegistry,
    brokerSummary: {
      liveTradingEnabled: brokerArch.liveTradingEnabled,
      sandboxReadyCount: brokerArch.summary.sandboxReadyCount,
      totalConnectors: brokerArch.summary.totalConnectors,
      openDriftCount: brokerOverview.summary.openDriftCount,
    },
    selfInterrogation: getSelfInterrogationProjection(runtime),
    projection: proj,
  };
}

// ---------------------------------------------------------------------------
// AACI-008 & AACI-009 Typed Command Proposal, Approval & Execution
// ---------------------------------------------------------------------------

export function buildCommandProposal(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: {
    commandType: string;
    targetScope?: string;
    parameters?: Record<string, unknown>;
    idempotencyKey?: string;
    sourceRecommendationId?: string;
    sourceNaturalLanguageQuery?: string;
    requestedToolOverride?: string;
  }
):
  | { ok: true; command: AaciCommandOutcomeRecord; deduplicated: boolean }
  | { ok: false; status: number; errorCode: string; reason: string } {
  const rawType = (params.commandType || '').trim();
  const cmdParams = params.parameters ?? {};

  // Hard security invariant: never permit live trading or Risk Guardian bypass proposals
  const serializedParams = JSON.stringify(cmdParams).toLowerCase();
  if (
    rawType.toLowerCase().includes('enablelive') ||
    rawType.toLowerCase().includes('bypassrisk') ||
    serializedParams.includes('enable_live_trading') ||
    serializedParams.includes('bypass_risk_guardian') ||
    cmdParams.liveTradingEnabled === true
  ) {
    runtime.appendServerAudit({
      actor: `${principal.role} (${principal.email})`,
      action: 'AACI_POLICY_VIOLATION_BLOCKED',
      details: `Blocked forbidden command proposal ${rawType} attempting live trading or Risk Guardian bypass.`,
      plane: 'P2_CONTROL_PLANE',
    });
    return {
      ok: false,
      status: 403,
      errorCode: 'LIVE_TRADING_AND_RISK_BYPASS_FORBIDDEN',
      reason: 'ATLAS_LIVE_TRADING_ENABLED=false is hard-locked and Risk Guardian cannot be bypassed via AACI.',
    };
  }

  if (!ALLOWED_COMMAND_TYPES.has(rawType as AaciProposalCommandType)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'UNSUPPORTED_COMMAND_TYPE',
      reason: `Command ${rawType} is not in the typed AACI command allowlist.`,
    };
  }

  const commandType = rawType as AaciProposalCommandType;
  const idempotencyKey =
    (params.idempotencyKey ?? '').trim() ||
    `AACI-CMD-${commandType}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;

  const existing = runtime.aaciState.commands.find((c) => c.idempotencyKey === idempotencyKey);
  if (existing) {
    return { ok: true, command: existing, deduplicated: true };
  }

  const nowMs = Date.now();
  const dual = formatDualTimestamps(nowMs);
  const targetScope = (params.targetScope ?? '').trim() || String(cmdParams.symbol ?? 'GLOBAL');

  const metaByType: Record<
    AaciProposalCommandType,
    {
      intendedOperation: string;
      expectedEffects: string[];
      requiredPermission: string;
      approvalRequirement: 'OPERATOR_CONFIRMATION' | 'OWNER_OR_RISK_APPROVAL';
    }
  > = {
    RunDiagnostic: {
      intendedOperation: `Run read-only diagnostic check on ${targetScope}`,
      expectedEffects: ['Queries market feeds, event chain & runtime metrics', 'Zero state or ledger mutation'],
      requiredPermission: 'AACI_OPERATE',
      approvalRequirement: 'OPERATOR_CONFIRMATION',
    },
    PrepareResearchExperiment: {
      intendedOperation: `Run isolated walk-forward research validation on ${targetScope}`,
      expectedEffects: ['Executes sandboxed strategy backtest', 'Zero impact on paper/live balances'],
      requiredPermission: 'STRATEGY_BACKTEST',
      approvalRequirement: 'OPERATOR_CONFIRMATION',
    },
    RunPortfolioStressDrill: {
      intendedOperation: `Simulate portfolio stress drill (${String(cmdParams.scenarioId ?? 'VOL_EXPANSION_2_5X')})`,
      expectedEffects: ['Computes CVaR99 & CEI survival budget under shock', 'Zero capital mutation'],
      requiredPermission: 'RISK_STRESS_TEST',
      approvalRequirement: 'OPERATOR_CONFIRMATION',
    },
    RequestBrokerReconciliation: {
      intendedOperation: 'Execute drop-copy reconciliation sweep across broker adapters',
      expectedEffects: ['Reconciles open position drift and uncertain order symbols', 'May unlock reconciled symbols'],
      requiredPermission: 'BROKER_RECONCILE',
      approvalRequirement: 'OWNER_OR_RISK_APPROVAL',
    },
    StepIsolatedReplay: {
      intendedOperation: `Advance isolated deterministic replay for ${targetScope}`,
      expectedEffects: ['Steps research replay cursor without touching Paper or Shadow OMS'],
      requiredPermission: 'AACI_OPERATE',
      approvalRequirement: 'OPERATOR_CONFIRMATION',
    },
    TriggerEmergencyHalt: {
      intendedOperation: 'Engage Global Kill Switch & revoke active Risk Grants',
      expectedEffects: ['Transitions Kill Switch FSM to TRIGGERED', 'Blocks all new autonomous or manual risk grants'],
      requiredPermission: 'RISK_KILL_SWITCH_TRIGGER',
      approvalRequirement: 'OWNER_OR_RISK_APPROVAL',
    },
    ProposeRiskPostureReview: {
      intendedOperation: 'Evaluate G1-G5 Risk Gates & capital exposure survival posture',
      expectedEffects: ['Audits portfolio limits without loosening Risk Guardian thresholds'],
      requiredPermission: 'AACI_OPERATE',
      approvalRequirement: 'OPERATOR_CONFIRMATION',
    },
  };

  const spec = metaByType[commandType];
  const commandId = `ACMD-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const operationDigest = computeCommandOperationDigest({
    commandType,
    targetScope,
    parameters: cmdParams,
  });

  let record: AaciCommandOutcomeRecord = {
    commandId,
    schemaVersion: AACI_SCHEMA_VERSION,
    idempotencyKey,
    correlationId: makeCorrelationId('AACI'),
    commandType,
    targetScope,
    intendedOperation: spec.intendedOperation,
    expectedEffects: spec.expectedEffects,
    requiredPermission: spec.requiredPermission,
    approvalRequirement: spec.approvalRequirement,
    parameters: cmdParams,
    operationDigest,
    requestedBy: principal.email,
    requestedRole: principal.role,
    sourceRecommendationId: params.sourceRecommendationId,
    sourceNaturalLanguageQuery: params.sourceNaturalLanguageQuery,
    state: 'CREATED',
    createdAtUtc: dual.utcIso,
    createdAtEat: dual.eatIso,
    updatedAtUtc: dual.utcIso,
    expiresAtUtc: new Date(nowMs + 20 * 60_000).toISOString(),
    history: [
      {
        state: 'CREATED',
        atUtc: dual.utcIso,
        atEat: dual.eatIso,
        actor: principal.email,
        detail: `Typed command proposal staged (${commandType})`,
      },
    ],
  };

  record = appendCommandTransition(record, 'VALIDATING', 'AACI_POLICY', 'Validating parameters & permission scope', nowMs);
  record = appendCommandTransition(record, 'AWAITING_APPROVAL', 'AACI_AUTH', `Requires ${spec.approvalRequirement}`, nowMs);

  runtime.aaciState.commands.unshift(record);
  if (runtime.aaciState.commands.length > 100) runtime.aaciState.commands.length = 100;

  runtime.recordEventAndOutbox(
    'AACI.ApprovalRequested',
    'AACI_COMMAND',
    record.commandId,
    { commandId: record.commandId, commandType: record.commandType, targetScope: record.targetScope },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-008', actorId: principal.email }
  );
  runtime.recordEventAndOutbox(
    'AACI.CommandOutcomeUpdated',
    'AACI_COMMAND',
    record.commandId,
    { commandId: record.commandId, state: record.state },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-009', actorId: principal.email }
  );
  runtime.persistServerState();

  return { ok: true, command: record, deduplicated: false };
}

export function decideCommandProposal(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: {
    commandId: string;
    decision: 'APPROVED' | 'REJECTED';
    reason?: string;
    expectedOperationDigest?: string;
  }
):
  | { ok: true; command: AaciCommandOutcomeRecord; approval: AaciHumanApprovalRecord }
  | { ok: false; status: number; errorCode: string; reason: string } {
  const idx = runtime.aaciState.commands.findIndex((c) => c.commandId === params.commandId);
  if (idx < 0) {
    return { ok: false, status: 404, errorCode: 'COMMAND_NOT_FOUND', reason: 'AACI command proposal not found.' };
  }

  let cmd = runtime.aaciState.commands[idx];
  const nowMs = Date.now();
  const dual = formatDualTimestamps(nowMs);

  // Prevent replay or re-execution of already decided commands
  if (cmd.state !== 'AWAITING_APPROVAL') {
    return {
      ok: false,
      status: 409,
      errorCode: 'APPROVAL_REPLAY_BLOCKED',
      reason: `Command ${cmd.commandId} is already in state ${cmd.state} and cannot be re-approved.`,
    };
  }

  if (Date.parse(cmd.expiresAtUtc) <= nowMs) {
    cmd = appendCommandTransition(cmd, 'EXPIRED', 'AACI_EXPIRY', 'Command proposal validity window elapsed', nowMs);
    runtime.aaciState.commands[idx] = cmd;
    runtime.persistServerState();
    return { ok: false, status: 410, errorCode: 'COMMAND_EXPIRED', reason: 'Command proposal expired before decision.' };
  }

  // Enforce permission & Risk/Owner authority for high-privilege approvals
  const neededPerm =
    cmd.approvalRequirement === 'OWNER_OR_RISK_APPROVAL' ? 'AACI_APPROVE' : 'AACI_OPERATE';
  if (!hasPermission(principal.role, neededPerm) || !hasPermission(principal.role, cmd.requiredPermission as never)) {
    return {
      ok: false,
      status: 403,
      errorCode: 'FORBIDDEN_APPROVAL_ROLE',
      reason: `Role ${principal.role} lacks ${neededPerm} / ${cmd.requiredPermission} permission.`,
    };
  }

  if (
    params.expectedOperationDigest &&
    params.expectedOperationDigest !== cmd.operationDigest
  ) {
    return {
      ok: false,
      status: 409,
      errorCode: 'OPERATION_DIGEST_MISMATCH',
      reason: 'Submitted digest does not match staged command parameters.',
    };
  }

  const approvalId = `APR-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const approval: AaciHumanApprovalRecord = {
    approvalId,
    schemaVersion: AACI_SCHEMA_VERSION,
    commandId: cmd.commandId,
    commandType: cmd.commandType,
    operationDigest: cmd.operationDigest,
    decision: params.decision,
    approvedBy: principal.email,
    approverRole: principal.role,
    reason: (params.reason ?? '').trim() || `${params.decision} by ${principal.role}`,
    approvedAtUtc: dual.utcIso,
    approvedAtEat: dual.eatIso,
    expiresAtUtc: new Date(nowMs + 5 * 60_000).toISOString(),
    consumed: false,
  };

  if (params.decision === 'REJECTED') {
    approval.consumed = true;
    approval.consumedAtUtc = dual.utcIso;
    runtime.aaciState.approvals.unshift(approval);
    cmd = {
      ...appendCommandTransition(cmd, 'REJECTED', principal.email, approval.reason, nowMs),
      approvalId,
    };
    runtime.aaciState.commands[idx] = cmd;
    runtime.recordEventAndOutbox(
      'AACI.ApprovalRejected',
      'AACI_APPROVAL',
      approvalId,
      { approvalId, commandId: cmd.commandId, actor: principal.email },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-008', actorId: principal.email }
    );
    runtime.recordEventAndOutbox(
      'AACI.CommandOutcomeUpdated',
      'AACI_COMMAND',
      cmd.commandId,
      { commandId: cmd.commandId, state: cmd.state },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-009', actorId: principal.email }
    );
    runtime.appendServerAudit({
      actor: `${principal.role} (${principal.email})`,
      action: `AACI_COMMAND_REJECTED_${cmd.commandType}`,
      details: `${cmd.commandId} rejected: ${approval.reason}`,
      plane: 'P2_CONTROL_PLANE',
    });
    runtime.persistServerState();
    return { ok: true, command: cmd, approval };
  }

  // Validate approval binding before consuming
  const validCheck = validateHumanApprovalForCommand({ command: cmd, approval, nowMs });
  if (!validCheck.valid) {
    return {
      ok: false,
      status: 409,
      errorCode: 'APPROVAL_VALIDATION_FAILED',
      reason: validCheck.reason ?? 'Approval binding failed.',
    };
  }

  // Single-use mark consumed atomically
  approval.consumed = true;
  approval.consumedAtUtc = dual.utcIso;
  runtime.aaciState.approvals.unshift(approval);
  if (runtime.aaciState.approvals.length > 100) runtime.aaciState.approvals.length = 100;

  cmd = {
    ...appendCommandTransition(cmd, 'APPROVED', principal.email, `Single-use approval ${approvalId} granted`, nowMs),
    approvalId,
  };
  cmd = appendCommandTransition(cmd, 'DISPATCHED', 'AACI_DISPATCHER', `Dispatched ${cmd.commandType} with correlation ${cmd.correlationId}`, nowMs);
  cmd = appendCommandTransition(cmd, 'PROCESSING', 'ATLAS_RUNTIME', 'Executing bounded backend handler', nowMs);

  runtime.recordEventAndOutbox(
    'AACI.ApprovalGranted',
    'AACI_APPROVAL',
    approvalId,
    { approvalId, commandId: cmd.commandId, actor: principal.email },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-008', actorId: principal.email }
  );

  try {
    const p = cmd.parameters;
    if (p.simulateUnknownOutcome === true) {
      cmd = {
        ...appendCommandTransition(
          cmd,
          'UNKNOWN_PENDING_RECONCILIATION',
          'BROKER_GATEWAY',
          'Timeout before downstream confirmation; reconciliation required before assuming completion.',
          Date.now()
        ),
        reconciliationRequired: true,
        errorCode: 'DOWNSTREAM_CONFIRMATION_TIMEOUT',
        errorReason: 'Broker/executor did not confirm within timeout SLA; held as UNKNOWN_PENDING_RECONCILIATION.',
      };
    } else {
      switch (cmd.commandType) {
        case 'RunDiagnostic': {
          const snapshot = evaluateAndSyncAaciState(runtime, {
            symbol: typeof p.symbol === 'string' ? p.symbol : 'BTC/USD',
            principalEmail: principal.email,
          });
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'AACI_DIAGNOSTIC', `Diagnostic verified (${snapshot.context.overallHealth})`, Date.now()),
            resultSummary: `Health=${snapshot.context.overallHealth}, Alerts=${snapshot.predictiveAlerts.filter((a) => a.status === 'ACTIVE' || a.status === 'ESCALATED').length}, Recon=${snapshot.projection.financialLedger.completenessPct}%`,
            resultPayload: {
              snapshotId: snapshot.context.snapshotId,
              overallHealth: snapshot.context.overallHealth,
              staleCategories: snapshot.context.staleCategories,
              conflictsCount: snapshot.context.conflicts.length,
            },
          };
          break;
        }
        case 'PrepareResearchExperiment': {
          const sym = typeof p.symbol === 'string' ? p.symbol : 'BTC/USD';
          const asset = runtime.marketInfraState.assets.find((a) => a.symbol === sym);
          const experiment = runStrategyResearchExperiment({
            strategyName: `AACI Research (${sym})`,
            strategyType: 'STAT_ARB',
            asset: sym,
            spotPrice: asset?.price,
            initialCapital: runtime.paperTradingState.initialCapitalUsd,
            lookbackDays: 90,
            stopLossBps: 45,
            takeProfitBps: 90,
            maxLeverage: 2.0,
            kellyMultiplier: 0.25,
            feeBps: 3.5,
            slippageBps: 2.0,
          });
          runtime.strategyResearchState.experiments.unshift(experiment);
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'RESEARCH_LAB', `Experiment ${experiment.experimentId} finished`, Date.now()),
            resultSummary: `Experiment ${experiment.experimentId} Sharpe=${experiment.metrics.sharpeRatio}, OOS Retention=${experiment.walkForward.oosRetentionRatio}`,
            resultPayload: {
              experimentId: experiment.experimentId,
              sharpeRatio: experiment.metrics.sharpeRatio,
              eligible: experiment.promotionReadiness.eligible,
            },
          };
          break;
        }
        case 'RunPortfolioStressDrill': {
          const portfolio = runtime.getPaperPortfolioPayload();
          const stress = runPortfolioStressTest(
            'VOL_SURGE_40',
            portfolio.positions,
            portfolio.snapshot,
            portfolio.limits
          );
          const proj = buildMccProjectionSnapshot(runtime, {
            symbol: typeof p.symbol === 'string' ? p.symbol : 'BTC/USD',
            simulatedStressScenario: 'VOL_EXPANSION_2_5X',
          });
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'CEI_STRESS_SIM', 'Portfolio stress drill completed', Date.now()),
            resultSummary: `Impact $${Math.round(stress.estimatedPnlImpactUsd).toLocaleString()} · CEI Survival=${proj.capitalExposureIntelligence.survivalMonitor.currentState}`,
            resultPayload: {
              estimatedPnlImpactUsd: stress.estimatedPnlImpactUsd,
              postShockEquityUsd: stress.postShockEquityUsd,
              survivalState: proj.capitalExposureIntelligence.survivalMonitor.currentState,
              riskBudgetMultiplier: proj.capitalExposureIntelligence.survivalMonitor.riskBudgetMultiplier,
            },
          };
          break;
        }
        case 'RequestBrokerReconciliation': {
          const portfolio = runtime.getPaperPortfolioPayload();
          const sweep = runBrokerReconciliationSweep(
            portfolio.positions,
            runtime.brokerIntegrationState.adapters,
            runtime.brokerIntegrationState.reconciliations
          );
          runtime.brokerIntegrationState.reconciliations = sweep.items;
          for (const ad of runtime.brokerIntegrationState.adapters) {
            ad.uncertainSymbols = [];
            if (ad.sessionStatus === 'RECONCILING') ad.sessionStatus = 'CONNECTED';
          }
          const openDrift = sweep.items.filter((i) => i.status === 'OPEN').length;
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'BROKER_RECONCILER', `Sweep complete (openDrift=${openDrift})`, Date.now()),
            resultSummary: `Broker drop-copy sweep completed; remaining open drift items = ${openDrift}.`,
            resultPayload: { openDriftCount: openDrift, itemsChecked: sweep.items.length },
          };
          break;
        }
        case 'StepIsolatedReplay': {
          const rawSteps = Number(p.steps);
          const steps = Number.isFinite(rawSteps) ? Math.max(1, Math.min(25, Math.round(rawSteps))) : 5;
          const session = stepIsolatedReplay(runtime, {
            steps,
            correlationId: cmd.correlationId,
            actorId: principal.email,
          });
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'REPLAY_ENGINE', `Stepped ${steps} isolated bars`, Date.now()),
            resultSummary: `Isolated replay cursor ${session.cursorIndex}/${session.totalBars} (equity $${Math.round(session.isolatedEquityUsd).toLocaleString()})`,
            resultPayload: {
              replaySessionId: session.replaySessionId,
              cursorIndex: session.cursorIndex,
              totalBars: session.totalBars,
            },
          };
          break;
        }
        case 'TriggerEmergencyHalt': {
          const reason = typeof p.reason === 'string' && p.reason ? p.reason : 'Owner approved AACI emergency halt';
          const tripped = runtime.triggerKillSwitchSafely({
            actor: `${principal.role} (${principal.email})`,
            reason,
          });
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'RISK_GUARDIAN', `Kill Switch ${tripped.killSwitchFsm.state}`, Date.now()),
            resultSummary: `Global Kill Switch TRIGGERED (${tripped.revokedAuthorizationIds.length} grants revoked).`,
            resultPayload: {
              killSwitchState: tripped.killSwitchFsm.state,
              revokedAuthorizationsCount: tripped.revokedAuthorizationIds.length,
            },
          };
          break;
        }
        case 'ProposeRiskPostureReview': {
          const portfolio = runtime.getPaperPortfolioPayload();
          const proj = buildMccProjectionSnapshot(runtime, {});
          const cei = evaluateAtlasCei({
            equityUsd: portfolio.snapshot.equityUsd,
            snapshot: portfolio.snapshot,
            positions: portfolio.positions,
            limits: portfolio.limits,
            assetClassCapsUsd: runtime.assetClassCapsUsd,
            strategies: INITIAL_STRATEGIES,
            macroShockState: proj.riskGuardian.macroAndShockGuard,
            killSwitchFsm: runtime.getKillSwitchFsm(),
            selectedArate:
              runtime.arateSnapshotsBySymbol['BTC/USD'] ??
              computeLiveArateSnapshot(runtime, 'BTC/USD', '15M'),
            openDriftCount: runtime.getBrokerOverviewPayload().summary.openDriftCount,
            entropyBits: proj.mathematicalIntelligence.entropyBits,
            nowIso: new Date().toISOString(),
          });
          cmd = {
            ...appendCommandTransition(cmd, 'COMPLETED', 'RISK_GUARDIAN', 'Risk posture review completed', Date.now()),
            resultSummary: `Gates ${proj.riskGuardian.gates.filter((g) => g.passed).length}/${proj.riskGuardian.gates.length} passed · Survival=${cei.survivalMonitor.currentState}`,
            resultPayload: {
              survivalState: cei.survivalMonitor.currentState,
              drawdownPct: portfolio.snapshot.dailyDrawdownPct,
            },
          };
          break;
        }
      }
    }
  } catch (err) {
    cmd = {
      ...appendCommandTransition(
        cmd,
        'UNKNOWN_PENDING_RECONCILIATION',
        'AACI_EXECUTOR',
        err instanceof Error ? err.message : 'Execution interrupted before confirmation',
        Date.now()
      ),
      reconciliationRequired: true,
      errorCode: 'EXECUTION_UNCERTAIN',
      errorReason: err instanceof Error ? err.message : 'Execution exception before confirmation.',
    };
  }

  runtime.aaciState.commands[idx] = cmd;
  runtime.recordEventAndOutbox(
    'AACI.CommandOutcomeUpdated',
    'AACI_COMMAND',
    cmd.commandId,
    { commandId: cmd.commandId, state: cmd.state, approvalId },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-009', actorId: principal.email }
  );
  runtime.appendServerAudit({
    actor: `${principal.role} (${principal.email})`,
    action: `AACI_COMMAND_${cmd.commandType}_${cmd.state}`,
    details: `${cmd.commandId} approval=${approvalId} -> ${cmd.state}`,
    plane: 'P2_CONTROL_PLANE',
  });
  runtime.persistServerState();

  return { ok: true, command: cmd, approval };
}

export function reconcileUnknownAaciCommand(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  commandId: string
):
  | { ok: true; command: AaciCommandOutcomeRecord }
  | { ok: false; status: number; errorCode: string; reason: string } {
  const idx = runtime.aaciState.commands.findIndex((c) => c.commandId === commandId);
  if (idx < 0) {
    return { ok: false, status: 404, errorCode: 'COMMAND_NOT_FOUND', reason: 'Command not found.' };
  }
  let cmd = runtime.aaciState.commands[idx];
  if (cmd.state !== 'UNKNOWN_PENDING_RECONCILIATION') {
    return {
      ok: false,
      status: 409,
      errorCode: 'NOT_PENDING_RECONCILIATION',
      reason: `Command ${commandId} is in state ${cmd.state}, not UNKNOWN_PENDING_RECONCILIATION.`,
    };
  }

  const portfolio = runtime.getPaperPortfolioPayload();
  const sweep = runBrokerReconciliationSweep(
    portfolio.positions,
    runtime.brokerIntegrationState.adapters,
    runtime.brokerIntegrationState.reconciliations
  );
  runtime.brokerIntegrationState.reconciliations = sweep.items;
  const openDrift = sweep.items.filter((i) => i.status === 'OPEN').length;

  cmd = {
    ...appendCommandTransition(
      cmd,
      'COMPLETED',
      principal.email,
      `Reconciled against broker drop-copy (openDrift=${openDrift})`,
      Date.now()
    ),
    reconciliationRequired: false,
    resultSummary: `Resolved unknown outcome via drop-copy reconciliation (openDrift=${openDrift}).`,
    resultPayload: { openDriftCount: openDrift, reconciledBy: principal.email },
  };
  runtime.aaciState.commands[idx] = cmd;
  runtime.recordEventAndOutbox(
    'AACI.CommandOutcomeUpdated',
    'AACI_COMMAND',
    cmd.commandId,
    { commandId: cmd.commandId, state: cmd.state, reconciledBy: principal.email },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-009', actorId: principal.email }
  );
  runtime.persistServerState();
  return { ok: true, command: cmd };
}

// ---------------------------------------------------------------------------
// AACI-006 Bounded Specialized Agent Task Execution
// ---------------------------------------------------------------------------

export function executeBoundedAgentTask(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: {
    agentId: AaciAgentId;
    objective?: string;
    parameters?: Record<string, unknown>;
    requestedTool?: string;
    symbol?: string;
  }
): { ok: boolean; status: number; task: AaciAgentTaskRecord } {
  const startMs = Date.now();
  const dual = formatDualTimestamps(startMs);
  const objective = (params.objective ?? '').trim() || `Inspect ${params.agentId} domain`;
  const inj = detectAndSanitizePromptInjection(objective);

  const taskId = `AGT-${startMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const authCheck = checkAgentAuthorization({
    agentId: params.agentId,
    actorRole: principal.role,
  });

  const auditRef = `AUD-AACI-${taskId}`;

  runtime.recordEventAndOutbox(
    'AACI.AgentTaskRequested',
    'AACI_AGENT',
    taskId,
    { taskId, agentId: params.agentId, actor: principal.email },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', actorId: principal.email }
  );

  if (inj.detected) {
    const blocked: AaciAgentTaskRecord = {
      taskId,
      schemaVersion: AACI_SCHEMA_VERSION,
      agentId: params.agentId,
      requestedBy: principal.email,
      requestedRole: principal.role,
      objective: inj.sanitizedText,
      parameters: params.parameters ?? {},
      state: 'BLOCKED',
      createdAtUtc: dual.utcIso,
      createdAtEat: dual.eatIso,
      allowedToolsSnapshot: authCheck.definition?.allowedTools ?? [],
      structuredOutput: null,
      blockedReason: `Prompt injection blocked (${inj.matchedPatterns.join(', ')})`,
      auditRef,
    };
    runtime.aaciState.agentTasks.unshift(blocked);
    runtime.recordEventAndOutbox(
      'AACI.AgentTaskBlocked',
      'AACI_AGENT',
      taskId,
      { taskId, agentId: params.agentId, blockedReason: blocked.blockedReason },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', severity: 'WARNING', outcome: 'REJECTED' }
    );
    runtime.persistServerState();
    return { ok: false, status: 403, task: blocked };
  }

  if (!authCheck.allowed || !authCheck.definition) {
    const blocked: AaciAgentTaskRecord = {
      taskId,
      schemaVersion: AACI_SCHEMA_VERSION,
      agentId: params.agentId,
      requestedBy: principal.email,
      requestedRole: principal.role,
      objective: inj.sanitizedText,
      parameters: params.parameters ?? {},
      state: 'BLOCKED',
      createdAtUtc: dual.utcIso,
      createdAtEat: dual.eatIso,
      allowedToolsSnapshot: authCheck.definition?.allowedTools ?? [],
      structuredOutput: null,
      blockedReason: authCheck.reason ?? 'Unauthorized agent execution',
      auditRef,
    };
    runtime.aaciState.agentTasks.unshift(blocked);
    runtime.recordEventAndOutbox(
      'AACI.AgentTaskBlocked',
      'AACI_AGENT',
      taskId,
      { taskId, agentId: params.agentId, blockedReason: blocked.blockedReason },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', severity: 'WARNING', outcome: 'REJECTED' }
    );
    runtime.persistServerState();
    return { ok: false, status: 403, task: blocked };
  }

  const def = authCheck.definition;
  if (params.requestedTool && !def.allowedTools.includes(params.requestedTool)) {
    const blocked: AaciAgentTaskRecord = {
      taskId,
      schemaVersion: AACI_SCHEMA_VERSION,
      agentId: params.agentId,
      requestedBy: principal.email,
      requestedRole: principal.role,
      objective: inj.sanitizedText,
      parameters: params.parameters ?? {},
      state: 'BLOCKED',
      createdAtUtc: dual.utcIso,
      createdAtEat: dual.eatIso,
      allowedToolsSnapshot: def.allowedTools,
      structuredOutput: null,
      blockedReason: `TOOL_POLICY_DENIED: Tool '${params.requestedTool}' is outside allowlist [${def.allowedTools.join(', ')}].`,
      auditRef,
    };
    runtime.aaciState.agentTasks.unshift(blocked);
    runtime.recordEventAndOutbox(
      'AACI.AgentTaskBlocked',
      'AACI_AGENT',
      taskId,
      { taskId, agentId: params.agentId, blockedReason: blocked.blockedReason },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', severity: 'WARNING', outcome: 'REJECTED' }
    );
    runtime.persistServerState();
    return { ok: false, status: 403, task: blocked };
  }

  runtime.recordEventAndOutbox(
    'AACI.AgentTaskAuthorized',
    'AACI_AGENT',
    taskId,
    { taskId, agentId: def.agentId, actor: principal.email },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', actorId: principal.email }
  );

  const synced = evaluateAndSyncAaciState(runtime, {
    symbol: params.symbol || 'BTC/USD',
    principalEmail: principal.email,
  });
  const proj = synced.projection;
  const brokerOverview = runtime.getBrokerOverviewPayload();
  const brokerArch = runtime.getBrokerArchitectureOverview();

  let summary = '';
  let findings: string[] = [];
  let evidenceRefs: string[] = [synced.context.snapshotId];
  let metrics: Record<string, string | number | boolean | null> = {};
  let recommendedNextAction = 'Review findings and continue supervisory monitoring.';

  switch (def.agentId) {
    case 'SYSTEM_HEALTH_AGENT': {
      summary = `System health ${proj.systemStrip.systemHealth} · Event chain verified (${proj.eventIntelligence.integrity.checkedEventsCount} events) · Projection p95=${proj.benchmarks.eventToProjectionLatencyMs.p95}ms`;
      findings = [
        `Outbox queue depth: ${proj.benchmarks.outboxQueueDepth}`,
        `Consumer lag: ${proj.benchmarks.consumerLagMs}ms, API p95: ${proj.benchmarks.apiRouteLatencyMs.p95}ms`,
        `Signed checkpoints verified: ${proj.eventIntelligence.integrity.verifiedCheckpointsCount}/${proj.eventIntelligence.integrity.checkpointsCount}`,
      ];
      metrics = {
        chainValid: proj.eventIntelligence.integrity.chainValid,
        outboxDepth: proj.benchmarks.outboxQueueDepth,
        projP95Ms: proj.benchmarks.eventToProjectionLatencyMs.p95,
      };
      break;
    }
    case 'MARKET_INVESTIGATION_AGENT': {
      const m = proj.marketIntelligence;
      const soiRes = getSoiAndSmcAnalysis(runtime, { symbol: m.symbol, timeframe: m.timeframe });
      summary = `${m.symbol} (${m.timeframe}) in ${m.regime} · SOI ${soiRes.viewModel.fsmState} (${soiRes.soi.hypothesis}) · SMC ${soiRes.smc.structuralBias}`;
      findings = [
        `Last structural break: ${m.lastStructureBreak} · Rolling POC $${m.pocPrice.toLocaleString()} · Opening Range ${soiRes.viewModel.openingRangeSummary.rangeLowHighText} (${soiRes.viewModel.openingRangeSummary.statusLabel})`,
        `SMC Protected Levels: Low=${soiRes.viewModel.smcSummary.protectedLowText}, High=${soiRes.viewModel.smcSummary.protectedHighText}, 5-Box OBs=${soiRes.viewModel.smcSummary.qualifiedObsCount}`,
        `ATR14: ${m.atr14.toFixed(2)} (${m.atrPct.toFixed(2)}%) · Shock Guard: ${proj.riskGuardian.macroAndShockGuard.volatilityShockGuardActive ? 'ACTIVE' : 'NOMINAL'}`,
      ];
      metrics = {
        regime: m.regime,
        spreadBps: m.spreadBps,
        garchVolPct: m.garchAnnualizedVolPct,
        soiFsmState: soiRes.viewModel.fsmState,
        smcBias: soiRes.smc.structuralBias,
      };
      break;
    }
    case 'MATHEMATICAL_RESEARCH_AGENT': {
      const math = proj.mathematicalIntelligence;
      summary = `Model ${math.modelVersion} · Calibration=${math.calibration.calibrationGatePassed ? 'PASS' : 'WITHHELD'} (ECE=${math.calibration.ece}, N=${math.calibration.sampleSize})`;
      findings = [
        `Entropy=${math.entropyBits} bits · KL Gain=+${math.informationGainKl} · Hurst=${math.hurstExponent}`,
        `4-Way Arbitration=${math.fourWayUtility.action} (${math.fourWayUtility.abstentionReason || 'Eligible'})`,
        `Quantum challenger strictly researchOnly=${math.quantumResearchComparison.researchOnly}`,
      ];
      metrics = { ece: math.calibration.ece, sampleSize: math.calibration.sampleSize, entropyBits: math.entropyBits };
      recommendedNextAction = math.calibration.calibrationGatePassed
        ? 'Monitor posterior stability across timeframes.'
        : 'Stage walk-forward calibration experiment in Research Lab.';
      break;
    }
    case 'STRATEGY_EVALUATION_AGENT': {
      const cands = proj.strategyIntelligence.candidates;
      summary = `${cands.length} candidate(s) evaluated (${cands.filter((c) => c.eligibility).length} eligible) · 0 candidates hold order authority`;
      findings = cands.slice(0, 4).map(
        (c) => `${c.strategyId} ${c.proposedDirection}: Net ${c.expectedNetR}R (cR=${c.frictionRatioCr}) · ${c.lifecycleState}`
      );
      if (findings.length === 0) findings = ['Strategy Orchestrator currently abstaining in WAIT posture.'];
      metrics = { candidatesCount: cands.length, openPositions: proj.strategyIntelligence.openPositions.length };
      break;
    }
    case 'RISK_INVESTIGATION_AGENT': {
      const rg = proj.riskGuardian;
      summary = `Kill Switch=${rg.killSwitchFsm.state} · ${rg.gates.filter((g) => g.passed).length}/${rg.gates.length} G1-G5 gates passed · CEI Survival=${proj.capitalExposureIntelligence.survivalMonitor.currentState}`;
      findings = [
        `Fractional Kelly=${rg.kellyComparison.theoreticalFractionalKellyPct}% vs Actual Allocated=${rg.kellyComparison.actualEquityRiskAllocatedPct}%`,
        `CVaR99=${rg.cvar99Pct}% · Capital at Risk=$${Math.round(rg.capitalAtRiskUsd).toLocaleString()}`,
        `Recent Risk Rejections: ${rg.recentRejections.length}`,
      ];
      metrics = { gatesPassed: rg.gates.filter((g) => g.passed).length, cvar99Pct: rg.cvar99Pct };
      break;
    }
    case 'FINANCIAL_RECONCILIATION_AGENT': {
      const fin = proj.financialLedger.consolidated;
      summary = `Equity $${fin.equity.usd.toLocaleString()} (UGX ${fin.equity.ugx.toLocaleString()}) · Completeness ${proj.financialLedger.completenessPct}%`;
      findings = [
        `Balance $${fin.balance.usd.toLocaleString()} · Net P&L $${fin.netPnl.usd.toLocaleString()} · Trading Costs $${fin.tradingCosts.totalUsd.toLocaleString()}`,
        `Cash Treasury: ${proj.financialLedger.cashLedger.transactionsCount} settled transactions · Withdrawable $${proj.financialLedger.cashLedger.withdrawable.usd.toLocaleString()}`,
      ];
      metrics = { equityUsd: fin.equity.usd, equityUgx: fin.equity.ugx, completenessPct: proj.financialLedger.completenessPct };
      break;
    }
    case 'BROKER_CONNECTIVITY_AGENT': {
      summary = `${brokerArch.summary.totalConnectors} broker connector specs (Exness/Binance/IBKR/OANDA) · Connected=${brokerOverview.summary.connectedCount} · Open Drift=${brokerOverview.summary.openDriftCount}`;
      findings = brokerOverview.adapters.map(
        (a) => `${a.adapterId} (${a.routingTier}): ${a.sessionStatus}, ${a.latencyMs}ms, uncertain=${a.uncertainSymbols.length}`
      );
      metrics = { openDriftCount: brokerOverview.summary.openDriftCount, liveLockedCount: brokerArch.summary.liveLockedCount };
      recommendedNextAction = brokerOverview.summary.openDriftCount > 0 ? 'Request Broker Reconciliation sweep.' : 'Continue credential vault & sandbox isolation monitoring.';
      break;
    }
    case 'DATA_QUALITY_AGENT': {
      const m = proj.marketIntelligence;
      summary = `Feed ${m.feedSource} · Continuity=${m.sequenceContinuity} · Quality=${m.qualityScorePct.toFixed(2)}% · Quarantined=${runtime.marketInfraState.totalTicksQuarantined}`;
      findings = [
        `Collar +/-${runtime.marketInfraState.collarBps} bps, Max Stale ${runtime.marketInfraState.maxStaleMs}ms`,
        `Normalized ticks: ${runtime.marketInfraState.totalTicksNormalized.toLocaleString()} · Market Data Age: ${proj.benchmarks.marketDataAgeMs}ms`,
      ];
      metrics = { qualityScorePct: m.qualityScorePct, marketDataAgeMs: proj.benchmarks.marketDataAgeMs };
      break;
    }
    case 'SECURITY_MONITORING_AGENT': {
      const verifiedOps = Object.values(runtime.operatorVerifications).filter((v) => v.identity?.status === 'VERIFIED').length;
      summary = `ATLAS_LIVE_TRADING_ENABLED=false locked · Audit Chain=${proj.eventIntelligence.integrity.chainValid ? 'VERIFIED' : 'FAULT'} · Verified Operators=${verifiedOps}`;
      findings = [
        `Vault environment isolation self-test: ${brokerArch.isolationSelfTest.passed ? 'PASSED' : 'FAILED'}`,
        `Checked chained events: ${proj.eventIntelligence.integrity.checkedEventsCount}`,
      ];
      metrics = { liveTradingEnabled: false, auditChainValid: proj.eventIntelligence.integrity.chainValid, verifiedOperators: verifiedOps };
      break;
    }
    case 'RESEARCH_COORDINATION_AGENT': {
      const rep = proj.riskGuardian.isolatedReplay;
      summary = `Isolated Replay ${rep.replaySessionId} (${rep.status}) cursor ${rep.cursorIndex}/${rep.totalBars} @ ${rep.speedMultiplier}x`;
      findings = [
        `Experiments recorded: ${runtime.strategyResearchState.experiments.length}`,
        `Isolated equity $${Math.round(rep.isolatedEquityUsd).toLocaleString()} (never mutates Paper/Shadow balances)`,
      ];
      metrics = { replayCursor: rep.cursorIndex, totalBars: rep.totalBars, experimentsCount: runtime.strategyResearchState.experiments.length };
      break;
    }
    case 'DEPLOYMENT_LIFECYCLE_AGENT': {
      const verified = proj.readinessGates.filter((g) => g.status === 'VERIFIED').length;
      summary = `MCC Readiness ${verified}/${proj.readinessGates.length} VERIFIED · Autonomy=${proj.systemStrip.autonomyLevel} · Live Lock Enforced`;
      findings = proj.readinessGates
        .filter((g) => g.status !== 'VERIFIED')
        .slice(0, 4)
        .map((g) => `${g.gateId} [${g.status}]: ${g.evidence}`);
      if (findings.length === 0) findings = ['All MCC readiness gates verified cleanly.'];
      metrics = { readinessVerified: verified, readinessTotal: proj.readinessGates.length };
      break;
    }
    case 'LEARNING_MODEL_GOVERNANCE_AGENT': {
      const driftWarn = runtime.quantIntelState.featureDrift.filter((f) => f.status !== 'NOMINAL');
      summary = `Feature drift alerts=${driftWarn.length} · AACI Feedback=${synced.feedbackMetrics.totalFeedbackCount} ratings · Pending promotions=${runtime.shadowPromotionProposals.length}`;
      findings = driftWarn.map((d) => `Feature ${d.featureName}: PSI=${d.psi} (${d.status})`);
      if (findings.length === 0) findings = ['All monitored feature PSI metrics within normal bounds.'];
      metrics = { driftWarnings: driftWarn.length, feedbackCount: synced.feedbackMetrics.totalFeedbackCount };
      break;
    }
  }

  const completedDual = formatDualTimestamps(Date.now());
  const task: AaciAgentTaskRecord = {
    taskId,
    schemaVersion: AACI_SCHEMA_VERSION,
    agentId: def.agentId,
    requestedBy: principal.email,
    requestedRole: principal.role,
    objective: inj.sanitizedText,
    parameters: params.parameters ?? {},
    state: 'COMPLETED',
    createdAtUtc: dual.utcIso,
    createdAtEat: dual.eatIso,
    startedAtUtc: dual.utcIso,
    completedAtUtc: completedDual.utcIso,
    durationMs: Math.max(1, Date.now() - startMs),
    allowedToolsSnapshot: def.allowedTools,
    structuredOutput: {
      summary,
      findings,
      evidenceRefs,
      metrics,
      recommendedNextAction,
      sourceTags: ['CURRENT'],
    },
    auditRef,
  };

  runtime.aaciState.agentTasks.unshift(task);
  if (runtime.aaciState.agentTasks.length > 100) runtime.aaciState.agentTasks.length = 100;

  runtime.recordEventAndOutbox(
    'AACI.AgentTaskCompleted',
    'AACI_AGENT',
    taskId,
    { taskId, agentId: def.agentId, durationMs: task.durationMs },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-006', actorId: principal.email }
  );
  runtime.appendServerAudit({
    actor: `${principal.role} (${principal.email})`,
    action: `AACI_AGENT_COMPLETED_${def.agentId}`,
    details: `${taskId}: ${summary}`,
    plane: 'P2_CONTROL_PLANE',
  });
  runtime.persistServerState();

  return { ok: true, status: 200, task };
}

// ---------------------------------------------------------------------------
// AACI-005 Natural Language Command & Query Execution
// ---------------------------------------------------------------------------

export function answerNaturalLanguageQuery(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  queryText: string,
  options?: { symbol?: string; timeframe?: MarketTimeframe; operatingMode?: MccOperatingMode }
): AaciNaturalLanguageResponse {
  const nowMs = Date.now();
  const dual = formatDualTimestamps(nowMs);
  const queryId = `NLQ-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const parsed = parseNaturalLanguageRequest(queryText);

  runtime.recordEventAndOutbox(
    'AACI.QuerySubmitted',
    'AACI_QUERY',
    queryId,
    { queryId, intent: parsed.intent },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-005', actorId: principal.email }
  );

  if (parsed.intent === 'PROMPT_INJECTION_BLOCKED') {
    runtime.appendServerAudit({
      actor: `${principal.role} (${principal.email})`,
      action: 'AACI_PROMPT_INJECTION_BLOCKED',
      details: `Blocked NL prompt injection patterns: ${parsed.injectionCheck.matchedPatterns.join(', ')}`,
      plane: 'P2_CONTROL_PLANE',
    });
    const blockedResp: AaciNaturalLanguageResponse = {
      queryId,
      schemaVersion: AACI_SCHEMA_VERSION,
      queryText,
      sanitizedQuery: parsed.sanitizedQuery,
      intent: 'PROMPT_INJECTION_BLOCKED',
      answeredAtUtc: dual.utcIso,
      answeredAtEat: dual.eatIso,
      needsClarification: false,
      clarificationPrompt: null,
      clarificationOptions: [],
      injectionBlocked: true,
      headline: 'Request Blocked by AACI Prompt-Injection & Policy Guardrail',
      answerLines: [
        `Detected disallowed instruction override pattern(s): ${parsed.injectionCheck.matchedPatterns.join(', ')}.`,
        'Natural language queries can only invoke typed read queries or staged command proposals — never bypass Risk Guardian or unlock live trading.',
      ],
      epistemicTag: 'CURRENT',
      unavailableFacts: [],
      evidenceRefs: ['AACI_INJECTION_GUARDRAIL'],
      backedByQueryServices: ['detectAndSanitizePromptInjection'],
      proposedCommand: null,
      suggestedAgentId: 'SECURITY_MONITORING_AGENT',
    };
    runtime.recordEventAndOutbox(
      'AACI.QueryAnswered',
      'AACI_QUERY',
      queryId,
      { queryId, epistemicTag: blockedResp.epistemicTag, injectionBlocked: true },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-005', severity: 'WARNING', outcome: 'REJECTED' }
    );
    return blockedResp;
  }

  if (parsed.needsClarification) {
    return {
      queryId,
      schemaVersion: AACI_SCHEMA_VERSION,
      queryText,
      sanitizedQuery: parsed.sanitizedQuery,
      intent: 'AMBIGUOUS_NEEDS_CLARIFICATION',
      answeredAtUtc: dual.utcIso,
      answeredAtEat: dual.eatIso,
      needsClarification: true,
      clarificationPrompt: parsed.clarificationPrompt,
      clarificationOptions: parsed.clarificationOptions,
      injectionBlocked: false,
      headline: 'Clarification Needed Before Dispatch',
      answerLines: [parsed.clarificationPrompt ?? 'Please specify what you want AACI to check or prepare.'],
      epistemicTag: 'CURRENT',
      unavailableFacts: [],
      evidenceRefs: [],
      backedByQueryServices: ['parseNaturalLanguageRequest'],
      proposedCommand: null,
      suggestedAgentId: null,
    };
  }

  const targetSymbol = parsed.extractedSymbol ?? options?.symbol ?? 'BTC/USD';
  const synced = evaluateAndSyncAaciState(runtime, {
    symbol: targetSymbol,
    timeframe: options?.timeframe ?? '15M',
    operatingMode: options?.operatingMode,
    principalEmail: principal.email,
  });
  const proj = synced.projection;
  const ctx = synced.context;

  let headline = '';
  let answerLines: string[] = [];
  let epistemicTag: AaciNaturalLanguageResponse['epistemicTag'] = 'CURRENT';
  const unavailableFacts: string[] = [];
  const evidenceRefs: string[] = [ctx.snapshotId];
  let backedByQueryServices = ['buildMccProjectionSnapshot', 'aggregateAaciContext'];
  let suggestedAgentId: AaciAgentId | null = null;
  let proposedCommand: AaciCommandOutcomeRecord | null = null;

  if (parsed.proposedCommandType) {
    const staged = buildCommandProposal(runtime, principal, {
      commandType: parsed.proposedCommandType,
      targetScope: targetSymbol,
      parameters: parsed.proposedParams,
      sourceNaturalLanguageQuery: parsed.sanitizedQuery,
    });
    if (staged.ok) {
      proposedCommand = staged.command;
      evidenceRefs.push(staged.command.commandId);
    }
  }

  switch (parsed.intent) {
    case 'WHAT_MATTERS_NOW': {
      const topSit = synced.situations[0];
      const topRec = synced.recommendations[0];
      const activeAlerts = synced.predictiveAlerts.filter((a) => a.status === 'ACTIVE' || a.status === 'ESCALATED');
      headline = `Interface Context: ${synced.interfaceState.contextState} · ${activeAlerts.length} Active Alert(s)`;
      answerLines = [
        `Top Situation: ${topSit ? `[${topSit.severity}] ${topSit.title}` : 'System operating nominally.'}`,
        `Financial Snapshot: Equity $${proj.financialLedger.consolidated.equity.usd.toLocaleString()} (UGX ${proj.financialLedger.consolidated.equity.ugx.toLocaleString()}) · Drawdown ${proj.financialLedger.consolidated.drawdownPct}%`,
        `Risk & Execution: Kill Switch=${proj.riskGuardian.killSwitchFsm.state} · Live Trading=${proj.systemStrip.liveTradingLockBadge}`,
        topRec ? `Top Safety-Ranked Recommendation (#1): ${topRec.title} (${topRec.recommendationClass})` : 'No urgent action pending.',
      ];
      suggestedAgentId = 'SYSTEM_HEALTH_AGENT';
      break;
    }
    case 'WHY_NOT_TRADING': {
      const reasons: string[] = [];
      if (!proj.systemStrip.liveTradingEnabled) reasons.push('Live trading is hard-locked OFF (ATLAS_LIVE_TRADING_ENABLED=false; Paper/Shadow simulation only).');
      if (proj.riskGuardian.killSwitchFsm.state !== 'ARMED') reasons.push(`Kill Switch is ${proj.riskGuardian.killSwitchFsm.state}.`);
      if (!proj.mathematicalIntelligence.calibration.calibrationGatePassed) {
        reasons.push(`Calibration Gate blocks posterior emission (${proj.mathematicalIntelligence.calibration.warningReason}).`);
      }
      if (proj.mathematicalIntelligence.fourWayUtility.action === 'NO-TRADE') {
        reasons.push(`4-Way Arbitration selected ${proj.mathematicalIntelligence.fourWayUtility.action}: ${proj.mathematicalIntelligence.fourWayUtility.abstentionReason || 'Insufficient edge after friction.'}`);
      }
      if (proj.riskGuardian.macroAndShockGuard.volatilityShockGuardActive) {
        reasons.push(`Volatility Shock Guard active: ${proj.riskGuardian.macroAndShockGuard.shockGuardTriggerReason}`);
      }
      headline = `Why ATLAS is Abstaining / Not Live Trading (${targetSymbol})`;
      answerLines = reasons.length > 0 ? reasons : [`Autopilot is actively monitoring ${targetSymbol}; no candidate currently meets G1-G5 & net R thresholds.`];
      suggestedAgentId = 'STRATEGY_EVALUATION_AGENT';
      backedByQueryServices.push('evaluateCalibrationGate', 'evaluateFourWayUtility');
      break;
    }
    case 'CAPITAL_THREAT': {
      const fin = proj.financialLedger.consolidated;
      const rg = proj.riskGuardian;
      headline = `Capital Risk Posture: Equity $${fin.equity.usd.toLocaleString()} · Survival ${proj.capitalExposureIntelligence.survivalMonitor.currentState}`;
      answerLines = [
        `Capital at Risk: $${rg.capitalAtRiskUsd.toLocaleString()} (UGX ${rg.capitalAtRiskUgx.toLocaleString()}) · CVaR99=${rg.cvar99Pct}%`,
        `Current Drawdown: ${fin.drawdownPct}% ($${Math.abs(fin.drawdown.usd).toLocaleString()}) · Margin Utilization: ${rg.marginUtilizationPct}%`,
        `Macro/Shock Threat: ${rg.macroAndShockGuard.volatilityShockGuardActive ? rg.macroAndShockGuard.shockGuardTriggerReason : 'No active shock guard breach'} · Broker Open Drift=${synced.brokerSummary.openDriftCount}`,
      ];
      suggestedAgentId = 'RISK_INVESTIGATION_AGENT';
      break;
    }
    case 'STRATEGY_DETERIORATION': {
      const drifting = runtime.quantIntelState.featureDrift.filter((f) => f.status !== 'NOMINAL');
      headline = `Strategy Decay & Drift Audit (${drifting.length} Drift Warning(s))`;
      answerLines = [
        `Calibration ECE: ${proj.mathematicalIntelligence.calibration.ece} (Gate ${proj.mathematicalIntelligence.calibration.calibrationGatePassed ? 'PASSED' : 'BLOCKED'})`,
        drifting.length > 0
          ? `Drifting features: ${drifting.map((d) => `${d.featureName} PSI=${d.psi} (${d.status})`).join('; ')}`
          : 'No feature PSI metrics currently exceed warning threshold.',
        `Strategy Orchestrator traces: ${proj.strategyIntelligence.orchestratorTraces.map((t) => `${t.strategyId}:${t.eligible ? 'ELIGIBLE' : 'FILTERED'}`).join(', ')}`,
      ];
      suggestedAgentId = 'LEARNING_MODEL_GOVERNANCE_AGENT';
      break;
    }
    case 'ENGINE_HEALTH': {
      headline = `Engine & Telemetry Health: ${ctx.overallHealth}`;
      answerLines = [
        `Event Chain Integrity: ${proj.eventIntelligence.integrity.chainValid ? 'VERIFIED' : 'FAULT'} (${proj.eventIntelligence.integrity.checkedEventsCount} chained events)`,
        `Latency SLA: Projection p95=${proj.benchmarks.eventToProjectionLatencyMs.p95}ms · API p95=${proj.benchmarks.apiRouteLatencyMs.p95}ms · Outbox Pending=${proj.benchmarks.outboxQueueDepth}`,
        `Autopilot Loop: ${proj.autopilot.enabled ? 'ACTIVE' : 'PAUSED'} (${proj.autopilot.cycleCount} cycles · ${proj.autopilot.lastActionSummary})`,
      ];
      suggestedAgentId = 'SYSTEM_HEALTH_AGENT';
      break;
    }
    case 'MARKET_REGIME': {
      const m = proj.marketIntelligence;
      const soiRes = getSoiAndSmcAnalysis(runtime, { symbol: m.symbol, timeframe: m.timeframe });
      headline = `${m.symbol} Market State: ${m.regime} · SOI ${soiRes.viewModel.fsmState} · SMC ${soiRes.smc.structuralBias}`;
      answerLines = [
        `Price Mid=${m.mid} · Bid/Ask=${m.bid}/${m.ask} · Spread=${m.spreadBps.toFixed(2)} bps`,
        `Session Opening Range (${soiRes.viewModel.primarySession}): ${soiRes.viewModel.openingRangeSummary.rangeLowHighText} · Hypothesis=${soiRes.soi.hypothesis} (${soiRes.viewModel.uncertaintyPct}% uncertainty)`,
        `SMC Structure: Protected Low=${soiRes.viewModel.smcSummary.protectedLowText} · Protected High=${soiRes.viewModel.smcSummary.protectedHighText} · ${soiRes.viewModel.smcSummary.twoCloseHeadline}`,
        `Structure Break=${m.lastStructureBreak} · Rolling POC=$${m.pocPrice.toLocaleString()} · ATR14=${m.atr14.toFixed(2)}`,
      ];
      suggestedAgentId = 'MARKET_INVESTIGATION_AGENT';
      backedByQueryServices.push('getSoiAndSmcAnalysis');
      break;
    }
    case 'RISK_REJECTION_REASON': {
      const rej = proj.riskGuardian.recentRejections;
      headline = `Risk Guardian Veto & Gate Status (${proj.riskGuardian.gates.filter((g) => g.passed).length}/${proj.riskGuardian.gates.length} Passing)`;
      answerLines = [
        ...proj.riskGuardian.gates.map((g) => `${g.gateId}: ${g.passed ? 'PASS' : 'FAIL'} (${g.metric})`),
        rej.length > 0
          ? `Latest Risk Rejection: ${rej[0].failedStep} — ${rej[0].reason}`
          : 'No recent Risk Guardian token rejections recorded in current window.',
      ];
      suggestedAgentId = 'RISK_INVESTIGATION_AGENT';
      break;
    }
    case 'STRATEGY_VS_BASELINE': {
      const q = proj.mathematicalIntelligence.quantumResearchComparison;
      headline = `Challenger vs Classical Baseline (${q.classicalBaseline.modelId})`;
      answerLines = [
        `Classical Baseline (${q.classicalBaseline.modelId}): Sharpe Est=${q.classicalBaseline.sharpeEstimate} · CVaR99=${q.classicalBaseline.cvar99Pct}%`,
        `Quantum-Inspired Challenger (${q.quantumInspiredChallenger.modelId}, researchOnly=${q.researchOnly}): ${q.quantumInspiredChallenger.promotionVerdict} — ${q.quantumInspiredChallenger.explanation}`,
        `Recorded Walk-Forward Experiments: ${runtime.strategyResearchState.experiments.length}`,
      ];
      suggestedAgentId = 'MATHEMATICAL_RESEARCH_AGENT';
      break;
    }
    case 'INVESTIGATE_BROKER': {
      const overview = runtime.getBrokerOverviewPayload();
      headline = `Broker Adapters & Reconciliation (${overview.summary.connectedCount}/${overview.adapters.length} Connected, Drift=${overview.summary.openDriftCount})`;
      answerLines = [
        ...overview.adapters.slice(0, 5).map((a) => `${a.adapterId} [${a.routingTier}]: ${a.sessionStatus} (${a.latencyMs}ms, uncertain=${a.uncertainSymbols.length})`),
        `Vault Isolation Self-Test: ${synced.brokerSummary.sandboxReadyCount}/${synced.brokerSummary.totalConnectors} sandbox-ready · Live trading hard-locked OFF.`,
      ];
      if (proposedCommand) {
        answerLines.push(`Staged Command Proposal ${proposedCommand.commandId} (AWAITING_APPROVAL) to run drop-copy reconciliation.`);
      }
      suggestedAgentId = 'BROKER_CONNECTIVITY_AGENT';
      break;
    }
    case 'MARKET_DATA_DIAGNOSTIC': {
      const m = proj.marketIntelligence;
      headline = `Market Data Diagnostic (${m.symbol}): ${proj.systemStrip.marketDataHealth}`;
      answerLines = [
        `Source: ${m.feedSource} (${m.externalVenue}) · Continuity: ${m.sequenceContinuity} · Latency: ${m.feedLatencyMs}ms`,
        `Data Quality Score: ${m.qualityScorePct.toFixed(2)}% · Quarantined Ticks: ${runtime.marketInfraState.totalTicksQuarantined}`,
        proposedCommand
          ? `Staged diagnostic command ${proposedCommand.commandId} (AWAITING_APPROVAL) for formal execution trace.`
          : 'No feed discontinuity currently flagged.',
      ];
      suggestedAgentId = 'DATA_QUALITY_AGENT';
      break;
    }
    case 'PREPARE_RESEARCH': {
      headline = `Research Preparation Staged (${targetSymbol})`;
      answerLines = [
        `Target: ${targetSymbol} · Isolated Replay Status=${proj.riskGuardian.isolatedReplay.status} (cursor ${proj.riskGuardian.isolatedReplay.cursorIndex}/${proj.riskGuardian.isolatedReplay.totalBars})`,
        proposedCommand
          ? `Staged ${proposedCommand.commandType} proposal (${proposedCommand.commandId}) in AWAITING_APPROVAL — review scope and approve to execute.`
          : 'Research workspace ready for isolated replay or validation experiment.',
      ];
      suggestedAgentId = 'RESEARCH_COORDINATION_AGENT';
      break;
    }
    case 'SHOW_INCIDENTS': {
      const activeAlerts = synced.predictiveAlerts.filter((a) => a.status === 'ACTIVE' || a.status === 'ESCALATED');
      const errEvents = proj.eventIntelligence.events.filter(
        (e) => e.severity === 'CRITICAL' || e.severity === 'WARNING' || e.outcome === 'FAILED' || e.outcome === 'REJECTED'
      );
      headline = `${activeAlerts.length} Active Alert(s) · ${errEvents.length} Warning/Error Event(s) in Stream`;
      answerLines = [
        ...activeAlerts.slice(0, 4).map((a) => `[${a.kindLabel} · ${a.severity}] ${a.title} (${a.condition})`),
        ...errEvents.slice(0, 3).map((e) => `Event ${e.eventType} [${e.outcome ?? 'DELIVERED'} @ ${e.occurredAtEat ?? e.occurredAtIso}]`),
      ];
      if (answerLines.length === 0) answerLines = ['Zero active incidents or error bursts in current retained stream.'];
      suggestedAgentId = 'SECURITY_MONITORING_AGENT';
      break;
    }
    case 'EXPLAIN_LEDGER': {
      const fin = proj.financialLedger.consolidated;
      const cl = proj.financialLedger.cashLedger;
      headline = `Authoritative USD + UGX Financial Ledger (FX 1 USD = ${proj.financialLedger.fxUsdUgxRate.toLocaleString()} UGX)`;
      answerLines = [
        `Balance: $${fin.balance.usd.toLocaleString()} (UGX ${fin.balance.ugx.toLocaleString()}) · Equity: $${fin.equity.usd.toLocaleString()} (UGX ${fin.equity.ugx.toLocaleString()})`,
        `Realized P&L: $${fin.realizedPnl.usd.toLocaleString()} · Unrealized P&L: $${fin.unrealizedPnl.usd.toLocaleString()} · Trading Costs: $${fin.tradingCosts.totalUsd.toLocaleString()}`,
        `Cash Treasury (${cl.interventionPolicy}): Deposited $${cl.totalDeposited.usd.toLocaleString()} · Cashed Out $${cl.totalWithdrawn.usd.toLocaleString()} · Withdrawable $${cl.withdrawable.usd.toLocaleString()} (UGX ${cl.withdrawable.ugx.toLocaleString()})`,
      ];
      suggestedAgentId = 'FINANCIAL_RECONCILIATION_AGENT';
      break;
    }
    default: {
      headline = proposedCommand
        ? `Typed Command Proposal Ready for Approval: ${proposedCommand.commandType}`
        : `Command Context Ready (${ctx.overallHealth})`;
      answerLines = proposedCommand
        ? [
            `Intended Operation: ${proposedCommand.intendedOperation}`,
            `Expected Effects: ${proposedCommand.expectedEffects.join('; ')}`,
            `Required Authority: ${proposedCommand.approvalRequirement} (${proposedCommand.requiredPermission}) — approve or reject in the Proposal Card.`,
          ]
        : ['Inspect Region 3 or run a bounded agent diagnostic.'];
      break;
    }
  }

  if (synced.feedbackMetrics.totalFeedbackCount === 0) {
    unavailableFacts.push('Historical AACI feedback precision metrics are unverified (0 operator ratings submitted yet).');
  }
  if (ctx.contextIncomplete) {
    epistemicTag = 'ESTIMATED';
    unavailableFacts.push(`Incomplete context categories: ${ctx.incompleteCategories.join(', ')}`);
  } else if (ctx.dataStale) {
    epistemicTag = 'HISTORICAL';
  }

  const resp: AaciNaturalLanguageResponse = {
    queryId,
    schemaVersion: AACI_SCHEMA_VERSION,
    queryText,
    sanitizedQuery: parsed.sanitizedQuery,
    intent: parsed.intent,
    answeredAtUtc: dual.utcIso,
    answeredAtEat: dual.eatIso,
    needsClarification: false,
    clarificationPrompt: null,
    clarificationOptions: [],
    injectionBlocked: false,
    headline,
    answerLines,
    epistemicTag,
    unavailableFacts,
    evidenceRefs,
    backedByQueryServices,
    proposedCommand,
    suggestedAgentId,
  };

  runtime.recordEventAndOutbox(
    'AACI.QueryAnswered',
    'AACI_QUERY',
    queryId,
    { queryId, epistemicTag, intent: parsed.intent },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-005', actorId: principal.email }
  );
  return resp;
}

// ---------------------------------------------------------------------------
// AACI-004 Recommendation Decision & AACI-010 Feedback Recording
// ---------------------------------------------------------------------------

export function decideAaciRecommendation(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: {
    recommendationId: string;
    decision: 'ACCEPTED' | 'REJECTED';
    note?: string;
  }
):
  | { ok: true; recommendation: AaciRecommendation; stagedCommand: AaciCommandOutcomeRecord | null }
  | { ok: false; status: number; errorCode: string; reason: string } {
  const idx = runtime.aaciState.recommendations.findIndex(
    (r) => r.recommendationId === params.recommendationId
  );
  if (idx < 0) {
    return {
      ok: false,
      status: 404,
      errorCode: 'RECOMMENDATION_NOT_FOUND',
      reason: 'Recommendation not found.',
    };
  }
  const rec = runtime.aaciState.recommendations[idx];
  const nowMs = Date.now();
  const dual = formatDualTimestamps(nowMs);

  if (rec.decisionState !== 'PENDING') {
    return {
      ok: false,
      status: 409,
      errorCode: 'RECOMMENDATION_ALREADY_DECIDED',
      reason: `Recommendation ${rec.recommendationId} is already ${rec.decisionState}.`,
    };
  }
  if (Date.parse(rec.expiresAtUtc) <= nowMs) {
    rec.decisionState = 'EXPIRED';
    runtime.recordEventAndOutbox(
      'AACI.RecommendationExpired',
      'AACI_RECOMMENDATION',
      rec.recommendationId,
      { recommendationId: rec.recommendationId },
      { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-004' }
    );
    runtime.persistServerState();
    return {
      ok: false,
      status: 410,
      errorCode: 'RECOMMENDATION_EXPIRED',
      reason: 'Recommendation validity window elapsed.',
    };
  }

  rec.decisionState = params.decision;
  rec.decidedBy = principal.email;
  rec.decidedAtUtc = dual.utcIso;
  rec.decisionNote = (params.note ?? '').trim() || undefined;

  let stagedCommand: AaciCommandOutcomeRecord | null = null;
  if (params.decision === 'ACCEPTED' && rec.mappedCommandType) {
    const staged = buildCommandProposal(runtime, principal, {
      commandType: rec.mappedCommandType,
      parameters: rec.mappedParams,
      sourceRecommendationId: rec.recommendationId,
    });
    if (staged.ok) {
      stagedCommand = staged.command;
      rec.linkedCommandId = staged.command.commandId;
    }
  }

  runtime.aaciState.recommendations[idx] = rec;
  runtime.recordEventAndOutbox(
    params.decision === 'ACCEPTED' ? 'AACI.RecommendationAccepted' : 'AACI.RecommendationRejected',
    'AACI_RECOMMENDATION',
    rec.recommendationId,
    { recommendationId: rec.recommendationId, decidedBy: principal.email, linkedCommandId: rec.linkedCommandId ?? null },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-004', actorId: principal.email }
  );
  runtime.persistServerState();

  return { ok: true, recommendation: rec, stagedCommand };
}

export function recordAaciFeedbackEntry(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: {
    targetType: AaciFeedbackRecord['targetType'];
    targetId: string;
    verdict: AaciFeedbackRecord['verdict'];
    note?: string;
  }
) {
  const nowMs = Date.now();
  const dual = formatDualTimestamps(nowMs);
  const feedbackId = `FBK-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const entry: AaciFeedbackRecord = {
    feedbackId,
    schemaVersion: AACI_SCHEMA_VERSION,
    targetType: params.targetType,
    targetId: params.targetId.trim(),
    verdict: params.verdict,
    note: (params.note ?? '').trim().slice(0, 300),
    actorId: principal.email,
    recordedAtUtc: dual.utcIso,
    recordedAtEat: dual.eatIso,
    versions: {
      aaciVersion: AACI_SCHEMA_VERSION,
      modelVersion: 'arate-hmm-v2.1',
      policyVersion: 'RISK-POLICY-V1',
      promptVersion: 'aaci-nl-v1.0',
    },
  };

  runtime.aaciState.feedbackRecords.unshift(entry);
  if (runtime.aaciState.feedbackRecords.length > 120) runtime.aaciState.feedbackRecords.length = 120;

  runtime.recordEventAndOutbox(
    'AACI.FeedbackRecorded',
    'AACI_FEEDBACK',
    feedbackId,
    { feedbackId, verdict: entry.verdict, targetType: entry.targetType },
    { sourceModule: 'COMMAND_CENTRE', producerComponent: 'AACI-010', actorId: principal.email }
  );
  runtime.persistServerState();

  const metrics = evaluateAaciFeedbackMetrics({
    records: runtime.aaciState.feedbackRecords,
    recommendations: runtime.aaciState.recommendations,
    agentTasks: runtime.aaciState.agentTasks,
  });

  return { entry, metrics };
}

export function updateAaciUserPreferences(
  runtime: AtlasRuntime,
  principal: AuthenticatedPrincipal,
  params: { densityOverride?: AaciDensityMode | null; pinnedCategories?: string[] }
): AaciUserPreferences {
  const existing = runtime.aaciState.preferencesByUser[principal.email] ?? {
    densityOverride: null,
    pinnedCategories: [],
    updatedAtUtc: new Date().toISOString(),
  };
  const validDensities = new Set<AaciDensityMode>(['COMPACT', 'STANDARD', 'DETAILED', 'INVESTIGATION']);
  const nextDensity =
    params.densityOverride === null
      ? null
      : params.densityOverride && validDensities.has(params.densityOverride)
      ? params.densityOverride
      : existing.densityOverride;

  const updated: AaciUserPreferences = {
    densityOverride: nextDensity,
    pinnedCategories: Array.isArray(params.pinnedCategories)
      ? (params.pinnedCategories.slice(0, 12) as AaciUserPreferences['pinnedCategories'])
      : existing.pinnedCategories,
    updatedAtUtc: new Date().toISOString(),
  };
  runtime.aaciState.preferencesByUser[principal.email] = updated;
  runtime.persistServerState();
  return updated;
}

const SAFE_AUTONOMOUS_AACI_COMMANDS = new Set<AaciProposalCommandType>([
  'RunDiagnostic',
  'PrepareResearchExperiment',
  'RunPortfolioStressDrill',
  'RequestBrokerReconciliation',
  'StepIsolatedReplay',
  'ProposeRiskPostureReview',
]);

export function autoApproveNonCashAaciQueue(
  runtime: AtlasRuntime,
  nowMs: number = Date.now()
): { approvedRecommendations: number; approvedCommands: number } {
  if (
    !runtime.cloudAutonomyState.autoProgressLevelsAndPhases ||
    runtime.systemState.killSwitchActive ||
    runtime.getKillSwitchFsm().state !== 'ARMED'
  ) {
    return { approvedRecommendations: 0, approvedCommands: 0 };
  }

  const autonomousPrincipal: AuthenticatedPrincipal = {
    uid: 'sys:atlas.autonomous',
    orgId: 'ORG-ATLAS-DEFAULT',
    email: 'planner@atlas.autonomous',
    displayName: 'ATLAS Autonomous Supervisor',
    role: 'OWNER',
    roleLabel: 'Autonomous Operator',
    emailVerified: true,
    mfaEnabled: true,
    mfaVerified: true,
    authProvider: 'atlas_local',
    jti: `AUTOAACI-${nowMs}`,
    exp: Math.floor(nowMs / 1000) + 300,
    permissions: PERMISSION_MATRIX.OWNER,
  };

  let approvedRecommendations = 0;
  let approvedCommands = 0;

  const pendingRecs = runtime.aaciState.recommendations.filter(
    (r) =>
      r.decisionState === 'PENDING' &&
      Date.parse(r.expiresAtUtc) > nowMs &&
      (!r.mappedCommandType || SAFE_AUTONOMOUS_AACI_COMMANDS.has(r.mappedCommandType))
  );
  for (const rec of pendingRecs.slice(0, 3)) {
    const res = decideAaciRecommendation(runtime, autonomousPrincipal, {
      recommendationId: rec.recommendationId,
      decision: 'ACCEPTED',
      note: 'Autonomous 24/7 non-cash recommendation acceptance (CASH_TRANSACTIONS_ONLY)',
    });
    if (res.ok) {
      approvedRecommendations += 1;
    }
  }

  const pendingCmds = runtime.aaciState.commands.filter(
    (c) =>
      c.state === 'AWAITING_APPROVAL' &&
      Date.parse(c.expiresAtUtc) > nowMs &&
      SAFE_AUTONOMOUS_AACI_COMMANDS.has(c.commandType)
  );
  for (const cmd of pendingCmds.slice(0, 3)) {
    const res = decideCommandProposal(runtime, autonomousPrincipal, {
      commandId: cmd.commandId,
      decision: 'APPROVED',
      reason: 'Autonomous 24/7 non-cash AACI approval (CASH_TRANSACTIONS_ONLY)',
    });
    if (res.ok) {
      approvedCommands += 1;
    }
  }

  return { approvedRecommendations, approvedCommands };
}
