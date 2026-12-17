import { evaluateLiveTradingLock } from '../../../config/liveTradingLock.ts';
import {
  buildAaciSupervisorHealthSummary,
  type AaciSupervisorBriefing,
  type AaciSupervisorHealthSummary,
} from '../../../domain/intelligenceEngines/aaci/aaciEngine.ts';
import { getAiVerificationTelemetry } from '../../../infrastructure/ai/aiProviderService.ts';
import { generateAaciSupervisoryBriefing } from '../../../infrastructure/ai/inferenceGateway.ts';
import { runReadinessChecks } from '../../../bootstrap/readinessChecks.ts';
import { atlasMetrics, type AtlasMetricsSnapshot } from '../../../observability/metrics.ts';
import { evaluateAndSyncAaciState } from '../../../server/services/aaciService.ts';
import { buildPhase3ReadinessOverview } from '../../../server/services/productionService.ts';
import type { AtlasRuntime } from '../../../server/state/atlasRuntime.ts';

export interface AaciSupervisorReport {
  summary: AaciSupervisorHealthSummary;
  briefing: AaciSupervisorBriefing;
  metrics: AtlasMetricsSnapshot;
  probesHealthy: boolean;
  degradedProbes: string[];
  aaciSnapshotId: string;
  activeAlertsCount: number;
}

interface SupervisorMemory {
  lastSweepAtMs: number;
  lastBriefingAtMs: number;
  lastOverallStatus: string;
  lastAnomalySignature: string;
  latestReport: AaciSupervisorReport;
}

const supervisorMemoryByRuntime = new WeakMap<AtlasRuntime, SupervisorMemory>();

export function getLatestSupervisorReport(runtime: AtlasRuntime): AaciSupervisorReport | null {
  return supervisorMemoryByRuntime.get(runtime)?.latestReport ?? null;
}

export async function runAaciSupervisorSweep(
  runtime: AtlasRuntime,
  options: {
    symbol?: string;
    includeAiBriefing?: boolean;
    broadcast?: boolean;
    emitEvent?: boolean;
    nowMs?: number;
  } = {}
): Promise<AaciSupervisorReport> {
  const startedMs = performance.now();
  const nowMs = options.nowMs ?? Date.now();
  const symbol = options.symbol ?? 'BTC/USD';

  const synced = evaluateAndSyncAaciState(runtime, {
    symbol,
    timeframe: '15M',
  });
  const proj = synced.projection;
  const brokerOverview = runtime.getBrokerOverviewPayload();
  const paperPortfolio = runtime.getPaperPortfolioPayload();
  const phase3Overview = buildPhase3ReadinessOverview(runtime);
  const masState = runtime.getMasGovernanceState();
  const killSwitchState = runtime.getKillSwitchFsm().state;

  const liveLock = evaluateLiveTradingLock({
    autonomyLevel: masState.autonomyLevel,
    masLiveTradingEnabled: masState.liveTradingEnabled,
    killSwitchActive: runtime.systemState.killSwitchActive,
    killSwitchFsmState: killSwitchState,
    allReleaseGatesPassed: phase3Overview.allSixGatesPassed,
  });

  const probesResult = await runReadinessChecks(runtime);
  const degradedProbes = probesResult.probes.filter((p) => !p.healthy).map((p) => p.name);

  const outboxPendingCount = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
  const outboxDeadLetterCount = runtime.outboxEvents.filter((e) => e.status === 'DEAD_LETTER').length;
  const aiTelemetry = getAiVerificationTelemetry();
  const metricsSnap = atlasMetrics.snapshot();

  const summary = buildAaciSupervisorHealthSummary(
    {
      nowMs,
      symbol: proj.marketIntelligence.symbol,
      timeframe: proj.marketIntelligence.timeframe,
      operatingMode: proj.systemStrip.operatingMode,
      autopilotEnabled: proj.autopilot.enabled,
      autopilotCycles: proj.autopilot.cycleCount,
      autopilotBuysTotal: metricsSnap.autopilotBuysTotal,
      autopilotSellsTotal: metricsSnap.autopilotSellsTotal,
      autopilotSignalExitsTotal: metricsSnap.autopilotSignalExitsTotal,
      lastAutopilotCycleMs: metricsSnap.lastAutopilotCycleMs,
      workingOrdersCount: proj.strategyIntelligence.approvedWorkingOrders.length,
      openPositionsCount: proj.strategyIntelligence.openPositions.length,
      killSwitchActive: runtime.systemState.killSwitchActive,
      killSwitchState,
      gatesPassedCount: proj.riskGuardian.gates.filter((g) => g.passed).length,
      totalGatesCount: proj.riskGuardian.gates.length,
      liveTradingAllowed: liveLock.liveOrderSubmissionAllowed,
      liveTradingLockReason: liveLock.reason,
      auditChainValid: proj.eventIntelligence.integrity.chainValid,
      auditCheckedEventsCount: proj.eventIntelligence.integrity.checkedEventsCount,
      outboxPendingCount,
      outboxDeadLetterCount,
      connectedBrokersCount: brokerOverview.summary.connectedCount,
      totalBrokersCount: brokerOverview.adapters.length,
      openDriftCount: brokerOverview.summary.openDriftCount,
      unknownOrdersCount: proj.riskGuardian.orderFsms.filter((o) => o.state === 'UNKNOWN').length,
      equityUsd: proj.financialLedger.consolidated.equity.usd,
      equityUgx: proj.financialLedger.consolidated.equity.ugx,
      dailyPnlUsd: paperPortfolio.snapshot.dailyPnlUsd,
      drawdownPct: proj.financialLedger.consolidated.drawdownPct,
      calibrationPassed: proj.mathematicalIntelligence.calibration.calibrationGatePassed,
      ece: proj.mathematicalIntelligence.calibration.ece,
      volatilityShockGuardActive: proj.riskGuardian.macroAndShockGuard.volatilityShockGuardActive,
      aiConfigured: aiTelemetry.configured,
      aiLastExecutionStatus: aiTelemetry.lastExecutionStatus,
      probesHealthy: probesResult.overallHealthy,
      degradedProbes,
    },
    synced.context,
    synced.predictiveAlerts
  );

  const prev = supervisorMemoryByRuntime.get(runtime);
  const anomalySignature = summary.anomalies.map((a) => `${a.code}:${a.severity}`).join('|');
  const statusOrAnomalyChanged =
    !prev ||
    prev.lastOverallStatus !== summary.overallStatus ||
    prev.lastAnomalySignature !== anomalySignature;
  // Background workers pass includeAiBriefing: false and must stay deterministic so Free Tier
  // Gemini quota is reserved for explicit operator sweeps, live copilot queries, or major state transitions.
  const shouldUseLiveBriefing =
    options.includeAiBriefing === true ||
    (options.includeAiBriefing !== false && Boolean(prev) && statusOrAnomalyChanged);

  const briefing = await generateAaciSupervisoryBriefing({
    summary,
    recentAuditActions: runtime.auditLedger.slice(0, 6).map((a) => `${a.action}: ${a.details}`),
    forceDeterministic: !shouldUseLiveBriefing,
  });

  atlasMetrics.inc('aaciSupervisorSweepsTotal');
  if (shouldUseLiveBriefing) {
    atlasMetrics.inc('aaciAiBriefingsTotal');
  }
  if (summary.anomalies.length > 0 && statusOrAnomalyChanged) {
    atlasMetrics.inc('aaciAnomaliesDetectedTotal', summary.anomalies.length);
  }
  const elapsedMs = performance.now() - startedMs;
  atlasMetrics.observeDuration('lastSupervisorSweepMs', elapsedMs);

  const report: AaciSupervisorReport = {
    summary,
    briefing,
    metrics: atlasMetrics.snapshot(),
    probesHealthy: probesResult.overallHealthy,
    degradedProbes,
    aaciSnapshotId: synced.context.snapshotId,
    activeAlertsCount: synced.predictiveAlerts.filter(
      (a) => a.status === 'ACTIVE' || a.status === 'ESCALATED'
    ).length,
  };

  supervisorMemoryByRuntime.set(runtime, {
    lastSweepAtMs: nowMs,
    lastBriefingAtMs: shouldUseLiveBriefing ? nowMs : prev?.lastBriefingAtMs ?? nowMs,
    lastOverallStatus: summary.overallStatus,
    lastAnomalySignature: anomalySignature,
    latestReport: report,
  });

  if (options.emitEvent || statusOrAnomalyChanged) {
    runtime.recordEventAndOutbox(
      'AACI.SupervisorSwept',
      'AACI_SUPERVISOR',
      summary.reportId,
      {
        reportId: summary.reportId,
        postureScore: summary.postureScore,
        overallStatus: summary.overallStatus,
        anomaliesCount: summary.anomalies.length,
        briefingExecutionStatus: briefing.executionStatus,
      },
      {
        sourceModule: 'COMMAND_CENTRE',
        producerComponent: 'AACI_SUPERVISOR',
        severity: summary.overallStatus === 'CRITICAL' ? 'CRITICAL' : summary.overallStatus === 'DEGRADED' ? 'WARNING' : 'INFO',
      }
    );
  }

  if (options.broadcast !== false && runtime.wsClients.size > 0) {
    runtime.broadcastMarketMessage(
      {
        type: 'AACI_SUPERVISOR_UPDATE',
        supervisorReport: report,
        serverTime: new Date(nowMs).toISOString(),
      },
      'AUTHENTICATED_PRIVATE'
    );
  }

  return report;
}
