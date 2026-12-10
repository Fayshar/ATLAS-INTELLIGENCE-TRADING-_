// Server Application Layer — Cloud Autonomy Watchdog & Control Plane Service
// Bridges pure domain Cloud Autonomy evaluation with MAS Governance, Phase 3 Release Gates,
// MCDE candle decomposition snapshots, and continuous autopilot supervision.

import {
  evaluateCloudAutonomyPosture,
  isLiveAutonomyLevel,
  type CloudAutonomyPostureEvaluation,
} from '../../domain/cloudAutonomyEngine.ts';
import { toEatTimeParts } from '../../domain/gmosCalendar.ts';
import { appendSystemConfigVersion } from '../../domain/masGovernance.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { listL1CopilotProposals } from './l1CopilotService.ts';
import {
  buildLiveDynamicRoadmapProgress,
  buildPhase3ReadinessOverview,
  computeSloSnapshot,
} from './productionService.ts';

export interface CloudWatchdogExecutionResult {
  posture: CloudAutonomyPostureEvaluation;
  demoted: boolean;
  demotedFrom: string | null;
  demotedTo: string | null;
  reasons: string[];
}

export function evaluateAndEnforceCloudWatchdog(
  runtime: AtlasRuntime,
  options: {
    nowMs?: number;
    fastApiConfiguredAndReachable?: boolean;
    postgresConnected?: boolean;
    redisConnected?: boolean;
  } = {}
): CloudWatchdogExecutionResult {
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const phase3Overview = buildPhase3ReadinessOverview(runtime);
  const masState = runtime.getMasGovernanceState();
  const { snapshot } = runtime.syncPaperRiskToSystemState();
  const envLiveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';

  const latestReport = runtime.validationReports[0];
  const closedFillsCount = runtime.paperTradingState.fills.filter(
    (f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6
  ).length;
  const calibrationSampleSize = latestReport?.sampleSize ?? closedFillsCount;

  const posture = evaluateCloudAutonomyPosture({
    currentLevel: masState.autonomyLevel,
    autopilotEnabled: runtime.autopilotState.enabled,
    activeTradingMode: runtime.systemState.activeTradingMode,
    killSwitchActive: runtime.systemState.killSwitchActive,
    killSwitchFsmState: runtime.getKillSwitchFsm().state,
    dailyLossBreached: snapshot.dailyLossBreached,
    envLiveTradingEnabled,
    isCloudRunService: Boolean(process.env.K_SERVICE),
    isStandaloneCloudMode: process.env.ATLAS_CLOUD_STANDALONE === 'true',
    isProductionNodeEnv: process.env.NODE_ENV === 'production',
    fastApiConfiguredAndReachable: Boolean(options.fastApiConfiguredAndReachable),
    postgresConnected: Boolean(options.postgresConnected),
    redisConnected: Boolean(options.redisConnected),
    lastHeartbeatUtc: runtime.cloudAutonomyState.lastHeartbeatUtc ?? runtime.autopilotState.lastCycleAtUtc,
    nowMs,
    measuredEce: phase3Overview.quantEvidence.bestEce,
    calibrationSampleSize,
    maxFeaturePsi: phase3Overview.quantEvidence.maxPsi,
    outboxDeadLetterCount: runtime.metrics.outboxDeadLetterCount,
    gatesAThroughEPassed: phase3Overview.gatesAThroughEPassed,
    shadowBarsCount: phase3Overview.quantEvidence.shadowBarsCount,
    canaryTradesCount: phase3Overview.quantEvidence.canaryTradesCount,
    bestDsr: phase3Overview.quantEvidence.bestDsr,
  });

  runtime.cloudAutonomyState.lastWatchdogCheckUtc = nowIso;

  let demoted = false;
  let demotedFrom: string | null = null;
  let demotedTo: string | null = null;

  if (
    runtime.cloudAutonomyState.autoDemoteOnBreach &&
    posture.autoDemotionCheck.triggered &&
    posture.autoDemotionCheck.targetLevel
  ) {
    const prevLevel = masState.autonomyLevel;
    const nextLevel = posture.autoDemotionCheck.targetLevel;
    const reasonText = posture.autoDemotionCheck.reasons.join('; ');
    const { state: updatedMas, version } = appendSystemConfigVersion(masState, {
      authoredBy: 'ATLAS_CLOUD_WATCHDOG',
      approvedBy: 'FAIL_CLOSED_WATCHDOG',
      summary: `Auto-demotion ${prevLevel} -> ${nextLevel}: ${reasonText}`,
      patch: { autonomyLevel: nextLevel },
      allowPhase3LivePromotion: false,
    });

    runtime.setMasGovernanceState({
      ...updatedMas,
      liveTradingEnabled: isLiveAutonomyLevel(nextLevel) && envLiveTradingEnabled,
      liveLockReason: !isLiveAutonomyLevel(nextLevel)
        ? `Auto-demoted to ${nextLevel}: ${reasonText}`
        : updatedMas.liveLockReason,
    });
    if (nextLevel === 'L1_ASSISTED_COPILOT') {
      runtime.systemState.activeTradingMode = 'ASSISTED';
    } else if (nextLevel === 'L0_SHADOW_PAPER') {
      runtime.systemState.activeTradingMode = 'MANUAL';
    }

    runtime.cloudAutonomyState.totalAutoDemotions += 1;
    runtime.cloudAutonomyState.consecutiveHealthyCycles = 0;
    runtime.cloudAutonomyState.lastWatchdogAction = `Auto-demoted ${prevLevel} -> ${nextLevel} (${reasonText})`;

    runtime.appendServerAudit({
      actor: 'ATLAS_CLOUD_WATCHDOG',
      action: 'CLOUD_AUTONOMY_AUTO_DEMOTED',
      details: `${prevLevel} -> ${nextLevel} (Config v${version.versionNumber}): ${reasonText}`,
      plane: 'P2_CONTROL_PLANE',
    });

    runtime.persistServerState();
    demoted = true;
    demotedFrom = prevLevel;
    demotedTo = nextLevel;
  }

  return {
    posture,
    demoted,
    demotedFrom,
    demotedTo,
    reasons: posture.autoDemotionCheck.reasons,
  };
}

export interface AlwaysOnHostingTelemetry {
  cloudStandaloneMode: boolean;
  kServiceConfigured: boolean;
  kServiceName: string | null;
  minScaleRecommended: number;
  cpuThrottlingDisabled: boolean;
  startupCpuBoost: boolean;
  livenessEndpoint: string;
  readinessEndpoint: string;
  cloudRunManifest: string;
  schedulerKeepaliveManifest: string;
  keepaliveIntervalSeconds: number;
}

export function getAlwaysOnHostingTelemetry(): AlwaysOnHostingTelemetry {
  return {
    cloudStandaloneMode: process.env.ATLAS_CLOUD_STANDALONE === 'true',
    kServiceConfigured: Boolean(process.env.K_SERVICE),
    kServiceName: process.env.K_SERVICE || null,
    minScaleRecommended: 1,
    cpuThrottlingDisabled: true,
    startupCpuBoost: true,
    livenessEndpoint: '/api/cloud/autonomy/heartbeat',
    readinessEndpoint: '/api/ready',
    cloudRunManifest: 'deploy/cloudrun-service.yaml',
    schedulerKeepaliveManifest: 'deploy/cloud-scheduler-keepalive.yaml',
    keepaliveIntervalSeconds: 300,
  };
}

export function buildCloudAutonomyOverview(
  runtime: AtlasRuntime,
  infraProbe?: {
    fastApiConfiguredAndReachable?: boolean;
    postgresConnected?: boolean;
    redisConnected?: boolean;
  }
) {
  const watchdog = evaluateAndEnforceCloudWatchdog(runtime, {
    fastApiConfiguredAndReachable: infraProbe?.fastApiConfiguredAndReachable,
    postgresConnected: infraProbe?.postgresConnected,
    redisConnected: infraProbe?.redisConnected,
  });
  const masState = runtime.getMasGovernanceState();
  const { snapshot } = runtime.syncPaperRiskToSystemState();
  const sloTelemetry = computeSloSnapshot(runtime);
  const mcdeSnapshots = Object.values(runtime.mcdeSnapshotsBySymbol).map((s) => ({
    symbol: s.symbol,
    timeframe: s.timeframe,
    directionalState: s.directionalState,
    netPressure: s.netPressure,
    compositeConfidence: s.compositeConfidence,
    archetype: s.latestCandle.archetype,
    atr14: s.riskGuardianEnvelope.atr14,
    exhaustionVetoActive: s.riskGuardianEnvelope.exhaustionVetoActive,
    dataIntegrityPassed: s.riskGuardianEnvelope.dataIntegrityPassed,
    smcBias: s.purePriceActionBridge.smcStructuralBias,
    compositeDirection: s.purePriceActionBridge.compositeDirection,
    confluenceScore: s.purePriceActionBridge.priceActionConfluenceScore,
    causalEndTime: s.causalEndTime,
    snapshotHash: s.snapshotHash,
  }));

  const phase3Overview = buildPhase3ReadinessOverview(runtime);
  const dynamicRoadmapProgress =
    phase3Overview.dynamicRoadmapProgress ?? buildLiveDynamicRoadmapProgress(runtime);

  const openLots = runtime.paperTradingState.lots.filter(
    (lot) => Math.abs(lot.quantity) > 1e-10
  );
  const protectedLotsCount = openLots.filter(
    (lot) => typeof lot.stopPrice === 'number' || typeof lot.takeProfitPrice === 'number'
  ).length;
  const ratchetsTightenedCount = runtime.auditLedger.filter(
    (a) => a.action === 'ATR_RATCHET_STOP_TIGHTENED'
  ).length;
  const stopLossTriggersCount = runtime.auditLedger.filter(
    (a) => a.action === 'PAPER_STOP_LOSS_TRIGGERED'
  ).length;
  const takeProfitTriggersCount = runtime.auditLedger.filter(
    (a) => a.action === 'PAPER_TAKE_PROFIT_TRIGGERED'
  ).length;
  const recentProtectionEvents = runtime.auditLedger
    .filter(
      (a) =>
        a.action === 'ATR_RATCHET_STOP_TIGHTENED' ||
        a.action === 'PAPER_STOP_LOSS_TRIGGERED' ||
        a.action === 'PAPER_TAKE_PROFIT_TRIGGERED'
    )
    .slice(0, 8)
    .map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      occurredAtIso: a.occurredAtIso ?? a.timestamp,
      action: a.action,
      details: a.details,
    }));

  const dualReport = runtime.dualLaneState.lastEvaluationReport;
  const dualExitActionsTriggered = dualReport
    ? dualReport.microDecisions.filter((d) => d.shouldExit).length +
      dualReport.longTermUpdates.filter((u) => u.decision.shouldExit).length
    : 0;

  return {
    autonomyLevel: masState.autonomyLevel,
    liveTradingEnabled: masState.liveTradingEnabled && process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
    envLiveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
    activeTradingMode: runtime.systemState.activeTradingMode,
    killSwitchActive: runtime.systemState.killSwitchActive,
    killSwitchState: runtime.getKillSwitchFsm().state,
    firebaseConfigured: runtime.firebaseConfigured,
    autopilotState: runtime.autopilotState,
    cloudAutonomyState: runtime.cloudAutonomyState,
    alwaysOnConfig: getAlwaysOnHostingTelemetry(),
    backgroundDaemon: {
      active: runtime.autopilotState.enabled && runtime.systemState.activeTradingMode !== 'MANUAL',
      keepRunningWhenClientOffline: runtime.cloudAutonomyState.keepRunningWhenClientOffline,
      connectedClientsCount: runtime.wsClients.size,
      runningWhileClientsOffline:
        runtime.autopilotState.enabled && runtime.wsClients.size === 0,
      noRestartPersistence: true,
      lastBootResumedAtUtc: runtime.cloudAutonomyState.lastBootResumedAtUtc,
      uptimeSec: sloTelemetry.uptimeSec,
    },
    profitProtectionSummary: {
      trailMode: runtime.masterScreenConfig.trailMode,
      confirmationBufferSeconds: runtime.masterScreenConfig.confirmationBufferSeconds,
      openLotsCount: openLots.length,
      protectedLotsCount,
      ratchetsTightenedCount,
      stopLossTriggersCount,
      takeProfitTriggersCount,
      realizedPnlUsd: snapshot.realizedPnlUsd,
      unrealizedPnlUsd: snapshot.unrealizedPnlUsd,
      dailyPnlUsd: snapshot.dailyPnlUsd,
      recentProtectionEvents,
    },
    dualLaneSummary: {
      microPositionsCount: runtime.dualLaneState.microPositions.length,
      longTermPositionsCount: runtime.dualLaneState.longTermStates.length,
      microMinNetProfitQuote: runtime.dualLaneState.microConfig.minNetProfitQuote,
      microMaxLossQuote: runtime.dualLaneState.microConfig.maxLossQuote,
      microNetFloatingPnlQuote: dualReport?.crossLaneRisk.microNetFloatingPnlQuote ?? 0,
      longTermNetFloatingPnlQuote: dualReport?.crossLaneRisk.longTermNetFloatingPnlQuote ?? 0,
      combinedFloatingPnlQuote: dualReport?.crossLaneRisk.combinedFloatingPnlQuote ?? 0,
      exitActionsTriggered: dualExitActionsTriggered,
      isolationVerified: dualReport?.isolationVerified ?? true,
      evaluatedAtUtc: dualReport?.evaluatedAtUtc ?? null,
    },
    posture: watchdog.posture,
    dynamicRoadmapProgress,
    releaseGatesSummary: {
      gates: phase3Overview.releaseGates,
      gatesAThroughEPassed: phase3Overview.gatesAThroughEPassed,
      allSixGatesPassed: phase3Overview.allSixGatesPassed,
      quantEvidence: phase3Overview.quantEvidence,
      complianceStatus: phase3Overview.complianceStatus,
      verifiedRunbooksCount: Object.values(phase3Overview.verifiedRunbooks).filter((r) => r?.passed)
        .length,
      totalRunbooksCount: phase3Overview.runbookCatalog.length,
    },
    l1CopilotSummary: listL1CopilotProposals(runtime),
    paperSnapshot: snapshot,
    sloTelemetry,
    mcdeSnapshots,
    recentPipelineRuns: runtime.orchestratorPipelineRuns.slice(0, 8),
    recentDecisions: runtime.decisionsHistory.slice(0, 8),
    recentAudits: runtime.auditLedger.slice(0, 12),
    serverTimeUtcIso: new Date().toISOString(),
    serverTimeEatIso: toEatTimeParts().eatTimestampIso,
  };
}
