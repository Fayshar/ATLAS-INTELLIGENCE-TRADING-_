// Autonomous Closed-Loop Engine (ATLAS Autopilot)
// Runs market evaluation, calibration/macro/shock checks, Risk Guardian authorization,
// single-use ECDSA grant consumption, Paper/Shadow OMS execution, and drift reconciliation automatically.
// Human policy: CASH_TRANSACTIONS_ONLY (Deposits & Withdrawals only).

import { evaluateAdaptiveArbitration, computeIntermarketSignals } from '../../domain/adaptiveIntelligence.ts';
import {
  dispatchToBrokerAdapter,
  resolveAdapterIdForSymbol,
  runBrokerReconciliationSweep,
} from '../../domain/brokerIntegration.ts';
import {
  evaluateL1AtrAndFrictionGuardrail,
  type L1CopilotProposal,
} from '../../domain/cloudAutonomyEngine.ts';
import {
  decideL1CopilotProposal,
  upsertStagedL1CopilotProposal,
} from './l1CopilotService.ts';
import { buildCieeDossier } from '../../domain/ciee/dossierBuilder.ts';
import { evaluateFourWayUtility } from '../../domain/ciee/decisionLifecycle.ts';
import {
  buildMarketSnapshotRef,
  buildOmsExecutionEventV1,
  type TradeDecisionV1,
} from '../../domain/contracts.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import {
  evaluateCalibrationGate,
  evaluateMacroCalendarAndShockGuard,
  formatDualTimestamps,
} from '../../domain/mccTelemetry.ts';
import {
  matchPaperOrder,
  runPortfolioStressTest,
} from '../../domain/paperTradingEngine.ts';
import { evaluateStrategyOrchestrator } from '../../domain/strategyOrchestrator.ts';
import { evaluateFrictionGate } from '../../domain/riskAuthorization.ts';
import { evaluateThreeBinaryGates } from '../../domain/executionStructureFramework.ts';
import { evaluateSmcMarketStructure } from '../../domain/smcStructureEngine.ts';
import { evaluatePpaieSnapshot } from '../../domain/ppaieEngine.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import type { Order } from '../../types/atlas.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { appendLedgerArchiveRecord } from './ledgerArchiveService.ts';
import { getAssetOrderBook, getOrBuildCandles, getVenueForAsset } from './marketEngineService.ts';
import { computeLiveArateSnapshot } from './quantIntelService.ts';
import { evaluateLiveTradingLock } from '../../config/liveTradingLock.ts';
import { atlasMetrics } from '../../observability/metrics.ts';
import { evaluateAutonomousTradeAction } from '../../domain/autonomy/autopilotPolicy.ts';
import { evaluateCausalExecutionPolicy } from '../../domain/causalDecisionScorecard.ts';
import { buildCausalDecisionScorecard } from './causalScorecardService.ts';
import { buildRuntimeIntelligenceAttendance } from './intelligenceAttendanceService.ts';
import { buildPhase3ReadinessOverview } from './productionService.ts';
import {
  defaultOrchestrator,
  type AtlasDivisionId,
  type PipelineExecutionRun,
  type PipelineStage,
} from '../../../ATLAS/core/orchestrator/centralOrchestrator.ts';
import {
  arateSnapshotToIntelligenceResult,
  arbitrationToIntelligenceResult,
  type IntelligenceResult,
} from '../../../ATLAS/intelligence/contracts/intelligenceResult.ts';

export interface AutopilotCycleResult {
  executed: boolean;
  cycleCount: number;
  autoReconciledCount: number;
  maintenanceRan: boolean;
  orderSubmittedId: string | null;
  stagedProposalId?: string | null;
  orderSymbol: string | null;
  orderStatus: string | null;
  tradeAction?: string | null;
  plannedSide?: 'BUY' | 'SELL' | null;
  plannedQty?: number;
  liveOrderSubmissionAllowed?: boolean;
  skippedReason: string | null;
  summary: string;
  pipelineRun?: PipelineExecutionRun | null;
}

function advanceStageOrThrow(
  run: PipelineExecutionRun,
  stage: PipelineStage,
  params: {
    divisionId: AtlasDivisionId;
    outcome: 'PASSED' | 'ABSTAINED' | 'VETOED';
    detail: string;
    atUtcIso: string;
  }
): PipelineExecutionRun {
  const res = defaultOrchestrator.advancePipelineStage(run, stage, params);
  if (!res.ok) {
    throw new Error(res.error ?? `Orchestrator stage transition rejected at ${stage}`);
  }
  return res.run;
}

const AUTOPILOT_UNIVERSE = ['BTC/USD', 'ETH/USD', 'EUR/USD', 'GOLD'] as const;

export function runAutopilotCycle(
  runtime: AtlasRuntime,
  options: {
    targetSymbol?: string;
    forceMaintenance?: boolean;
    nowMs?: number;
  } = {}
): AutopilotCycleResult {
  const nowMs = options.nowMs ?? Date.now();
  const dualNow = formatDualTimestamps(nowMs);

  if (!runtime.autopilotState.enabled || runtime.systemState.activeTradingMode === 'MANUAL') {
    const summary = 'Autopilot paused (manual override or disabled)';
    runtime.autopilotState.lastActionSummary = summary;
    return {
      executed: false,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount: 0,
      maintenanceRan: false,
      orderSubmittedId: null,
      orderSymbol: null,
      orderStatus: null,
      liveOrderSubmissionAllowed: false,
      skippedReason: summary,
      summary,
    };
  }

  const cycleStartedMs = performance.now();
  try {
  atlasMetrics.inc('autopilotCyclesTotal');
  runtime.autopilotState.cycleCount += 1;
  runtime.autopilotState.lastCycleAtUtc = dualNow.utcIso;
  runtime.autopilotState.lastCycleAtEat = dualNow.eatIso;
  runtime.cloudAutonomyState.lastHeartbeatUtc = dualNow.utcIso;

  const masFull = runtime.getMasGovernanceState();
  const phase3Overview = buildPhase3ReadinessOverview(runtime);
  const liveLockStatus = evaluateLiveTradingLock({
    autonomyLevel: masFull.autonomyLevel,
    masLiveTradingEnabled: masFull.liveTradingEnabled,
    killSwitchActive: runtime.systemState.killSwitchActive,
    killSwitchFsmState: runtime.getKillSwitchFsm().state,
    allReleaseGatesPassed: phase3Overview.allSixGatesPassed,
  });

  let autoReconciledCount = 0;
  let maintenanceRan = false;

  // 1. Automatic Broker & Unknown-Order Reconciliation
  const prePortfolio = runtime.getPaperPortfolioPayload();
  const preBrokers = runtime.getBrokerOverviewPayload();
  const orderFsms = runtime.getOrderFsmRecords();
  const hasUncertainOrder = orderFsms.some(
    (f) => f.state === 'UNKNOWN' || f.state === 'RECONCILIATION_REQUIRED'
  );

  if (
    preBrokers.summary.openDriftCount > 0 ||
    preBrokers.summary.uncertainSymbolsCount > 0 ||
    hasUncertainOrder
  ) {
    const sweep = runBrokerReconciliationSweep(
      prePortfolio.positions,
      runtime.brokerIntegrationState.adapters,
      runtime.brokerIntegrationState.reconciliations
    );
    runtime.brokerIntegrationState.reconciliations = sweep.items;
    for (const ad of runtime.brokerIntegrationState.adapters) {
      ad.uncertainSymbols = [];
      if (ad.sessionStatus === 'RECONCILING') ad.sessionStatus = 'CONNECTED';
    }
    for (const fsm of orderFsms) {
      if (fsm.state === 'UNKNOWN' || fsm.state === 'RECONCILIATION_REQUIRED') {
        const resFsm = runtime.advanceOrderFsm(fsm.orderId, 'CANCELLED', {
          reason: 'Autopilot automatic drop-copy reconciliation sweep',
          nowIso: dualNow.utcIso,
          reconciledByVenueQuery: true,
        });
        if (resFsm.ok) autoReconciledCount += 1;
      }
    }
    runtime.autopilotState.autoReconciliationsRun += 1;
    runtime.recordEventAndOutbox(
      'ReconciliationCompleted',
      'RECONCILIATION',
      'AUTOPILOT',
      {
        openDriftCount: sweep.items.filter((i) => i.status === 'OPEN').length,
        reconciledOrdersCount: autoReconciledCount,
      },
      {
        sourceModule: 'RECONCILIATION',
        producerComponent: 'AutopilotReconciler',
        actorId: 'ATLAS_AUTOPILOT',
        operatingMode: 'PAPER',
      }
    );
  }

  // 2. Periodic Automated Risk Stress Maintenance
  if (options.forceMaintenance || runtime.autopilotState.cycleCount % 6 === 1) {
    const stress = runPortfolioStressTest(
      'CRYPTO_CRASH_15',
      prePortfolio.positions,
      prePortfolio.snapshot,
      prePortfolio.limits
    );
    const drawdownImpactPct = Number(
      ((stress.estimatedPnlImpactUsd / Math.max(1, prePortfolio.snapshot.equityUsd)) * 100).toFixed(2)
    );
    runtime.recordEventAndOutbox(
      'StressScenarioCompleted',
      'STRESS_DRILL',
      'CRYPTO_CRASH_15',
      {
        scenarioId: 'CRYPTO_CRASH_15',
        drawdownImpactPct,
        projectedEquityUsd: stress.postShockEquityUsd,
      },
      {
        sourceModule: 'RISK_GUARDIAN',
        producerComponent: 'AutopilotStressMonitor',
        actorId: 'ATLAS_AUTOPILOT',
        operatingMode: 'RESEARCH',
      }
    );
    runtime.autopilotState.autoMaintenanceRuns += 1;
    maintenanceRan = true;
  }

  // 3. Kill-Switch & Safety Guard
  if (runtime.systemState.killSwitchActive || runtime.getKillSwitchFsm().state !== 'ARMED') {
    const summary = 'Kill Switch triggered: Autopilot halted new entries automatically';
    runtime.autopilotState.lastActionSummary = summary;
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: null,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: summary,
      summary,
    };
  }

  if (runtime.paperTradingState.workingOrders.length >= 4) {
    const summary = `Working order buffer active (${runtime.paperTradingState.workingOrders.length}/4); matching existing slices automatically`;
    runtime.autopilotState.lastActionSummary = summary;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: null,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: summary,
      summary,
    };
  }

  // 4. Pick Next Asset & Run Strict 11-Stage Central Orchestrator Pipeline (OBSERVE -> ... -> LEARN)
  const symbolPick =
    options.targetSymbol ??
    AUTOPILOT_UNIVERSE[(runtime.autopilotState.cycleCount - 1) % AUTOPILOT_UNIVERSE.length];
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbolPick) ??
    runtime.marketInfraState.assets[0];

  const correlationId = `CORR-AUTO-${nowMs.toString(36).toUpperCase()}-${runtime.autopilotState.cycleCount}`;
  let pipelineRun = defaultOrchestrator.createPipelineRun({
    runId: `RUN-AUTO-${runtime.autopilotState.cycleCount}`,
    symbol: asset.symbol,
    correlationId,
  });

  // Stage 1: OBSERVE (01_MARKET_INTELLIGENCE)
  const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
  const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, '15M');
  const venue = getVenueForAsset(asset);
  const smcSnapshot = evaluateSmcMarketStructure({
    symbol: asset.symbol,
    timeframe: '15M',
    candles,
  });
  const mcdeReport =
    candles.length > 0
      ? runAnalyticalMcdePipeline(candles, {
          symbol: asset.symbol,
          timeframe: '15M',
          smcSnapshot,
        })
      : null;
  const mcdeSnap = mcdeReport?.baseSnapshot ?? null;
  if (mcdeSnap) {
    runtime.mcdeSnapshotsBySymbol[asset.symbol] = mcdeSnap;
  }
  runtime.recordIntelligenceResult(arateSnapshotToIntelligenceResult(arateSnap));
  pipelineRun = advanceStageOrThrow(pipelineRun, 'OBSERVE', {
    divisionId: '01_MARKET_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `ARATE snapshot #${arateSnap.sequence} (${arateSnap.regime.current}) · MCDE ${mcdeSnap?.directionalState ?? 'NONE'} · FVG(+${mcdeReport?.fvgAnalysis.activeBullishCount ?? 0}/-${mcdeReport?.fvgAnalysis.activeBearishCount ?? 0}) · Sweep=${mcdeReport?.liquiditySweepAnalysis.trapRiskDirection ?? 'NONE'} on ${asset.symbol}`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 2: VALIDATE (01_MARKET_INTELLIGENCE)
  const gmosSession = evaluateGmosSessionWindow({
    utcMs: nowMs,
    assetClass: asset.category,
    symbol: asset.symbol,
  });
  if (gmosSession.equityOrCmeMarketClosed || asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED') {
    const reason = `Market session closed (${gmosSession.statusLabel}): ${asset.symbol} blocked outside active venue hours`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
      divisionId: '01_MARKET_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }

  // Block new autonomous entries on SIMULATED_RANDOM_WALK fallback when live feed is active or previously synced went stale
  const existingLotBeforeValidate = runtime.paperTradingState.lots.find(
    (l) => l.symbol === asset.symbol && Math.abs(l.quantity) > 1e-8
  );
  const lastExtSyncMs = asset.lastExternalSyncIso ? Date.parse(asset.lastExternalSyncIso) : 0;
  const isSimulatedFallbackUnsafe =
    asset.feedSource === 'SIMULATED_RANDOM_WALK' &&
    (runtime.marketInfraState.externalSyncStats.liveCount > 0 ||
      (lastExtSyncMs > 0 && nowMs - lastExtSyncMs > 60_000));
  if (isSimulatedFallbackUnsafe && !existingLotBeforeValidate) {
    const reason = `Live-feed integrity guard: ${asset.symbol} fell back to SIMULATED_RANDOM_WALK; new autonomous entries paused until LIVE_PUBLIC_API resumes`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
      divisionId: '01_MARKET_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }

  const latestCandleClose = candles[candles.length - 1]?.close ?? 0;
  if (
    candles.length < 10 ||
    !(latestCandleClose > 0 && asset.price > 0) ||
    Math.abs(asset.price - latestCandleClose) / asset.price > 0.05
  ) {
    const reason = `Candle seam guard: ${asset.symbol} spot ($${asset.price}) diverged >5% from latest bar close ($${latestCandleClose}); abstained until synchronized`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
      divisionId: '01_MARKET_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }

  const macroShockState = evaluateMacroCalendarAndShockGuard({
    configuredEvents: runtime.configuredMacroEvents,
    selectedAsset: asset,
    garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct,
    nowMs,
  });

  if (
    macroShockState.calendarStatus === 'ACTIVE_EVENT_BLACKOUT' ||
    macroShockState.volatilityShockGuardActive
  ) {
    const reason =
      macroShockState.shockGuardTriggerReason ??
      `Macro blackout active (${macroShockState.nextEvent?.title ?? 'Event'}) — Autopilot abstained`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
      divisionId: '01_MARKET_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }

  const latestReport =
    runtime.validationReports.find(
      (r) =>
        r.instrumentSymbol === asset.symbol ||
        (r as { symbol?: string }).symbol === asset.symbol
    ) ?? runtime.validationReports[0];
  const closedFills = prePortfolio.fills.filter((f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6);
  const calibrationSampleSize = latestReport?.sampleSize ?? closedFills.length;
  const measuredEce =
    latestReport && typeof latestReport.ece === 'number'
      ? Number(latestReport.ece.toFixed(4))
      : 1.0;
  const calibration = evaluateCalibrationGate({
    ece: measuredEce,
    brierScore:
      latestReport && typeof latestReport.brierScore === 'number'
        ? Number(latestReport.brierScore.toFixed(4))
        : 1.0,
    logLoss:
      latestReport && typeof latestReport.logLoss === 'number'
        ? Number(latestReport.logLoss.toFixed(4))
        : 1.0,
    sampleSize: calibrationSampleSize,
  });

  if (!calibration.calibrationGatePassed || arateSnap.noNewEntry) {
    const reason =
      calibration.warningReason ??
      arateSnap.quarantineReason ??
      `Market gate abstained for ${asset.symbol}`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
      divisionId: '01_MARKET_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }

  pipelineRun = advanceStageOrThrow(pipelineRun, 'VALIDATE', {
    divisionId: '01_MARKET_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Data quality, macro calendar & ECE (${calibration.ece.toFixed(3)}) passed`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 3: CONTEXTUALIZE (03_RELATIONSHIP_INTELLIGENCE)
  const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets, dualNow.utcIso);
  pipelineRun = advanceStageOrThrow(pipelineRun, 'CONTEXTUALIZE', {
    divisionId: '03_RELATIONSHIP_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Intermarket context (${intermarket.pairs.length} pairs, ${intermarket.macroRegimeBias})`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 4: ANALYZE (04_ANALYTICAL_INTELLIGENCE)
  const cieeDossier = buildCieeDossier({
    candles,
    symbol: asset.symbol,
    timeframe: '15M',
    volBucket: arateSnap.volBucket ?? 'V2_NORMAL_VOL',
    asOfTimestampIso: dualNow.utcIso,
  });

  if (mcdeSnap) {
    if (!mcdeSnap.riskGuardianEnvelope.dataIntegrityPassed) {
      runtime.cloudAutonomyState.mcdeQuarantineCount += 1;
      const reason = `MCDE integrity quarantine on ${asset.symbol}: ${mcdeSnap.riskGuardianEnvelope.quarantineReasons.join(', ')}`;
      pipelineRun = advanceStageOrThrow(pipelineRun, 'ANALYZE', {
        divisionId: '04_ANALYTICAL_INTELLIGENCE',
        outcome: 'ABSTAINED',
        detail: reason,
        atUtcIso: dualNow.utcIso,
      });
      runtime.recordOrchestratorRun(pipelineRun);
      runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
      runtime.autopilotState.lastActionSummary = reason;
      runtime.persistServerState();
      return {
        executed: true,
        cycleCount: runtime.autopilotState.cycleCount,
        autoReconciledCount,
        maintenanceRan,
        orderSubmittedId: null,
        orderSymbol: asset.symbol,
        orderStatus: null,
        liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
        skippedReason: reason,
        summary: reason,
        pipelineRun,
      };
    }
    if (mcdeSnap.riskGuardianEnvelope.exhaustionVetoActive) {
      runtime.cloudAutonomyState.mcdeExhaustionVetoCount += 1;
    }
  }

  const ppaieSnap = evaluatePpaieSnapshot({
    symbol: asset.symbol,
    timeframe: '15M',
    candles,
    htfTrendBias:
      arateSnap.trend.direction === 'BULLISH' || arateSnap.trend.direction === 'BEARISH'
        ? arateSnap.trend.direction
        : 'NEUTRAL',
  });

  pipelineRun = advanceStageOrThrow(pipelineRun, 'ANALYZE', {
    divisionId: '04_ANALYTICAL_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `CIEE Dossier ${cieeDossier.dossierId} (${cieeDossier.effectiveSizeMultiplier.toFixed(2)}x) · MCDE ${mcdeSnap?.directionalState ?? 'UNAVAILABLE'} · PPAIE ${ppaieSnap.structuralBias} (ER=${ppaieSnap.efficiency.swingEfficiencyRatio.toFixed(2)}, FVG=${ppaieSnap.freshFvgCount})`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 5: COMPETE (05_STRATEGY_INTELLIGENCE)
  const strategyEval = evaluateStrategyOrchestrator({
    asset,
    marketState: arateSnap,
    portfolioSnapshot: prePortfolio.snapshot,
    venue,
    candles,
    cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
    nowMs,
  });
  if (strategyEval.candidates.length === 0) {
    const reason = `No active strategy candidates passed competition on ${asset.symbol}`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'COMPETE', {
      divisionId: '05_STRATEGY_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }
  pipelineRun = advanceStageOrThrow(pipelineRun, 'COMPETE', {
    divisionId: '05_STRATEGY_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `${strategyEval.candidates.length} strategy candidate(s); lead ${strategyEval.candidates[0].strategyId}`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 6: DECIDE (06_DECISION_INTELLIGENCE)
  const arbitration = evaluateAdaptiveArbitration({
    marketState: arateSnap,
    candidates: strategyEval.candidates,
    intermarketSignals: intermarket,
    previousDecision: runtime.previousArbitrationBySymbol[asset.symbol] ?? null,
    nowIso: dualNow.utcIso,
  });
  runtime.previousArbitrationBySymbol[asset.symbol] = arbitration;
  runtime.recordIntelligenceResult(arbitrationToIntelligenceResult(arbitration));

  const chosenCand = strategyEval.candidates[0] ?? null;
  const atr14 = mcdeSnap?.riskGuardianEnvelope.atr14 ?? arateSnap.indicators.atr14;
  const rawStopPrice = chosenCand ? Number(chosenCand.stopPrice) : asset.price;
  const candTargetPrice = chosenCand ? Number(chosenCand.targetPrices[0] ?? asset.price) : asset.price;
  const masLevel = runtime.getMasGovernanceState().autonomyLevel;
  const parsedCandSlippageBps = Number.parseFloat(String(chosenCand?.estimatedSlippage ?? ''));
  const parsedCandFeeBps = Number.parseFloat(String(chosenCand?.estimatedFees ?? ''));
  const slipBpsVal = Number.isFinite(parsedCandSlippageBps) ? parsedCandSlippageBps : 2.0;
  const incrementalSlipBps = Math.max(0.5, slipBpsVal - asset.spreadBps * 0.5);
  const feeBpsVal = Number.isFinite(parsedCandFeeBps) ? parsedCandFeeBps : 3.5;
  const estFrictionUsd = ((asset.spreadBps + incrementalSlipBps + feeBpsVal) / 10_000) * asset.price;
  const mcdeAligned = mcdeSnap?.purePriceActionBridge.compositeDirection === chosenCand?.side;
  const smcBiasStr = mcdeSnap?.purePriceActionBridge.smcStructuralBias ?? 'NEUTRAL';
  const smcAligned =
    Boolean(chosenCand) &&
    ((chosenCand.side === 'BUY' && smcBiasStr.includes('BULL')) ||
      (chosenCand.side === 'SELL' && smcBiasStr.includes('BEAR')));
  const decisionSnapshotRef = buildMarketSnapshotRef({
    instrumentId: asset.symbol.replace('/', '-'),
    canonicalSymbol: asset.symbol,
    arateSequence: arateSnap.sequence,
    capturedAtIso: arateSnap.timestampIso,
  });
  const attendance = chosenCand
    ? buildRuntimeIntelligenceAttendance({
        runtime,
        asset,
        side: chosenCand.side,
        asOfUtcIso: dualNow.utcIso,
        snapshotRef: decisionSnapshotRef,
        arateRegime: arateSnap.regime.current,
        arateConfidencePct: arbitration.confidencePct,
        intermarketBias: intermarket.macroRegimeBias,
        intermarketPairsCount: intermarket.pairs.length,
        mcdeDirectionalState: mcdeSnap?.directionalState ?? null,
        mcdeNetPressure: mcdeSnap?.netPressure ?? null,
        smcBias: smcBiasStr,
        fvgAnalysis: mcdeReport?.fvgAnalysis ?? null,
        liquiditySweepAnalysis: mcdeReport?.liquiditySweepAnalysis ?? null,
        ppaie: {
          structuralBias: ppaieSnap.structuralBias,
          mtfAligned: ppaieSnap.mtfAligned,
          swingEfficiencyRatio: ppaieSnap.efficiency.swingEfficiencyRatio,
          freshFvgCount: ppaieSnap.freshFvgCount,
        },
      })
    : null;
  const l1Guardrail = chosenCand
    ? evaluateL1AtrAndFrictionGuardrail({
        side: chosenCand.side,
        entryPrice: asset.price,
        rawStopPrice,
        takeProfitPrice: candTargetPrice,
        atr14,
        estimatedFrictionUsd: estFrictionUsd,
        confidencePct: 0,
        mcdeAligned,
        smcAligned,
        fundamentalAlignment: attendance?.fundamentalAlignment ?? 'UNAVAILABLE',
        decimals: asset.decimals,
      })
    : null;
  const candStopPrice =
    masLevel === 'L1_ASSISTED_COPILOT' && l1Guardrail
      ? l1Guardrail.effectiveStopPrice
      : rawStopPrice;
  const candStopDist = Math.max(1e-6, Math.abs(asset.price - candStopPrice));
  const candTargetDist = Math.abs(candTargetPrice - asset.price);
  const candExpectedGainR = Number((candTargetDist / candStopDist).toFixed(3));
  const candFriction = evaluateFrictionGate({
    spreadUsd: (asset.spreadBps / 10_000) * asset.price,
    slippageUsd: (incrementalSlipBps / 10_000) * asset.price,
    commissionUsd: (feeBpsVal / 10_000) * asset.price,
    stopRiskUsd: candStopDist,
    timeframe: '15M',
    executionMode: 'PAPER',
  });

  const fourWayUtility = evaluateFourWayUtility({
    candidateSide: chosenCand?.side ?? null,
    calibratedProbability: calibration.calibrationGatePassed
      ? Math.max(0.45, Math.min(0.74, arbitration.confidencePct / 100))
      : null,
    expectedGainR: candExpectedGainR,
    expectedLossR: 1.0,
    hmmPosteriors: arateSnap.hmmFilter?.posteriors ?? {
      V1_LOW_VOL: 0.25,
      V2_NORMAL_VOL: 0.6,
      V3_SHOCK_VOL: 0.15,
    },
    executionCostR: candFriction.costRatio,
    uncertaintyPenaltyR: 0.05,
    feedDegraded: arateSnap.noNewEntry,
    effectiveSizeMultiplier: cieeDossier.effectiveSizeMultiplier,
  });

  const preTradeGates = chosenCand
    ? evaluateThreeBinaryGates({
        side: chosenCand.side,
        entryPrice: asset.price,
        stopLossPrice: candStopPrice,
        takeProfitPrice: candTargetPrice,
        hasStructuralThesis: chosenCand.evidenceReferences.length > 0,
        opposingLiquidityTargetPrice: Number.isFinite(candTargetPrice) ? candTargetPrice : null,
        entryType:
          chosenCand.entryType === 'LIMIT' &&
          !arateSnap.liquidityOrderFlow.reclaimDetected &&
          arateSnap.structure.lastBreak === 'NONE'
            ? 'BLIND_ZONE_TOUCH_LIMIT'
            : 'CONFIRMATION_LTF',
        hasLtfShiftOrBodyConfirmation:
          arateSnap.liquidityOrderFlow.reclaimDetected ||
          arateSnap.structure.lastBreak !== 'NONE' ||
          arateSnap.regime.current !== 'LIQUIDITY_VOID',
        hasObjectiveInvalidationBoundary: Number.isFinite(candStopPrice) && candStopPrice > 0,
      })
    : null;

  if (
    !chosenCand ||
    !preTradeGates?.allThreeGatesPassed ||
    !candFriction.passed ||
    fourWayUtility.action === 'WAIT' ||
    fourWayUtility.action === 'NO-TRADE' ||
    arbitration.actionRecommendation === 'ABSTAIN'
  ) {
    const reason =
      !chosenCand
        ? `No strategy candidate available on ${asset.symbol}`
        : !candFriction.passed
        ? `Friction gate blocked ${asset.symbol}: ${candFriction.reason}`
        : !preTradeGates?.allThreeGatesPassed
        ? `Pre-trade 3-gate block on ${asset.symbol}: ${preTradeGates?.blockingReasons.join('; ')}`
        : fourWayUtility.abstentionReason ??
          arbitration.abstainReason ??
          `4-way arbitration chose ${fourWayUtility.action} on ${asset.symbol} (edge filter held)`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'DECIDE', {
      divisionId: '06_DECISION_INTELLIGENCE',
      outcome: 'ABSTAINED',
      detail: reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = reason;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: reason,
      summary: reason,
      pipelineRun,
    };
  }
  pipelineRun = advanceStageOrThrow(pipelineRun, 'DECIDE', {
    divisionId: '06_DECISION_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Arbitration + 3-Gates + Friction (cR=${candFriction.costRatio.toFixed(3)}) chose ${chosenCand.side} ${asset.symbol} (${arbitration.confidencePct.toFixed(1)}% conf)`,
    atUtcIso: dualNow.utcIso,
  });

  // Closed-loop causal scorecard feedback: throttle sizing, prefer LIMIT on high cost drag, and abstain negative-expectancy regimes
  const causalScorecard = buildCausalDecisionScorecard(runtime);
  const causalPolicy = evaluateCausalExecutionPolicy(causalScorecard, {
    regime: arateSnap.regime.current,
    orderType: chosenCand.entryType,
  });
  const effectiveEntryType: 'LIMIT' | 'MARKET' =
    causalPolicy.preferPostOnlyLimit ? 'LIMIT' : chosenCand.entryType === 'LIMIT' ? 'LIMIT' : 'MARKET';

  // Compute bounded paper ticket size (0.15% of equity, scaled by CIEE, causal calibration, and unified intelligence attendance)
  const targetNotionalUsd = Math.max(
    1500,
    Math.min(
      25000,
      prePortfolio.snapshot.equityUsd *
        0.0015 *
        cieeDossier.effectiveSizeMultiplier *
        (causalPolicy.sizingMultiplier > 0 ? causalPolicy.sizingMultiplier : 1) *
        (attendance?.combinedSizeMultiplier ?? 1)
    )
  );
  const qtyPrecision = asset.price > 5000 ? 3 : asset.price > 100 ? 2 : 0;
  const quantity = Math.max(
    asset.price > 5000 ? 0.02 : asset.price > 100 ? 0.5 : 100,
    Number((targetNotionalUsd / Math.max(0.01, asset.price)).toFixed(qtyPrecision))
  );
  const existingLot = runtime.paperTradingState.lots.find((l) => l.symbol === asset.symbol);
  const adapterId = resolveAdapterIdForSymbol(asset.symbol);
  const adapterIdx = runtime.brokerIntegrationState.adapters.findIndex((a) => a.adapterId === adapterId);
  const targetAdapter =
    runtime.brokerIntegrationState.adapters[adapterIdx >= 0 ? adapterIdx : 0];

  // Progressive Autonomy Tier Enforcement before Autonomous Execution:
  // - L0_SHADOW_PAPER: Observe & record shadow decision only (never auto-executes)
  // - L1_ASSISTED_COPILOT: Stage ranked Copilot proposal with ATR 1.2x + c/R <= 0.10 for operator sign-off
  // - L2_GUARDED_PAPER_AUTO+: Proceed autonomously through Risk Guardian + ECDSA + Paper OMS
  if (masLevel === 'L0_SHADOW_PAPER') {
    const shadowRef = buildMarketSnapshotRef({
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      arateSequence: arateSnap.sequence,
      capturedAtIso: arateSnap.timestampIso,
    });
    runtime.recordTradeDecision({
      schemaVersion: '1.0',
      decisionId: `DEC-SHADOW-${runtime.autopilotState.cycleCount}`,
      correlationId,
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      direction: chosenCand.side,
      selectedStrategyId: chosenCand.strategyId,
      selectedStrategyVersion: chosenCand.strategyVersion,
      detectedRegime: arateSnap.regime.current,
      horizon: 'INTRADAY',
      dossierId: cieeDossier.dossierId,
      provenanceId: cieeDossier.inputHash,
      snapshotRef: shadowRef,
      supportingEvidence: attendance?.supportingEvidence ?? [],
      contradictingEvidence: attendance?.contradictingEvidence ?? [],
      abstentionOrWaitReasons: ['L0_SHADOW_PAPER observe-only mode'],
      invalidationConditions: chosenCand.invalidationConditions,
      economics: {
        entryType: chosenCand.entryType,
        entryPrice: asset.price,
        takeProfitPrices: chosenCand.targetPrices.map((p) => Number(p)).filter((n) => Number.isFinite(n)),
        intendedQuantity: quantity,
        intendedNotionalUsd: Number((quantity * asset.price).toFixed(2)),
        expectedGrossEdgeBps: Number.parseFloat(chosenCand.expectedGrossEdge) || 24,
        estimatedFeeBps: 3.5,
        estimatedSlippageBps: asset.spreadBps,
        expectedNetReturnBps: Number.parseFloat(chosenCand.expectedNetEdge) || 18,
      },
      confidencePct: arbitration.confidencePct,
      uncertaintyPct: Math.max(0, 100 - arbitration.confidencePct),
      riskAuthorizationStatus: 'NOT_REQUIRED',
      decidedAtIso: dualNow.utcIso,
    });
    const shadowNote = `L0_SHADOW_PAPER observed ${chosenCand.side} ${asset.symbol} shadow decision (progress to L1 for Assisted Copilot staging)`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'ABSTAINED',
      detail: shadowNote,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.lastActionSummary = shadowNote;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      stagedProposalId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: shadowNote,
      summary: shadowNote,
      pipelineRun,
    };
  }

  if (masLevel === 'L1_ASSISTED_COPILOT') {
    const rankedGuardrail = evaluateL1AtrAndFrictionGuardrail({
      side: chosenCand.side,
      entryPrice: asset.price,
      rawStopPrice,
      takeProfitPrice: candTargetPrice,
      atr14,
      estimatedFrictionUsd: estFrictionUsd,
      confidencePct: arbitration.confidencePct,
      mcdeAligned,
      smcAligned,
      fundamentalAlignment: attendance?.fundamentalAlignment ?? 'UNAVAILABLE',
      decimals: asset.decimals,
    });
    const proposalId = `L1P-${nowMs.toString(36).toUpperCase()}-${runtime.autopilotState.cycleCount}`;
    const decisionId = `DEC-L1-${proposalId}`;
    const expiresAtMs = nowMs + 15 * 60 * 1000;
    const staged: L1CopilotProposal = {
      proposalId,
      correlationId,
      decisionId,
      symbol: asset.symbol,
      side: chosenCand.side,
      entryType: chosenCand.entryType === 'LIMIT' ? 'LIMIT' : 'MARKET',
      strategyId: chosenCand.strategyId,
      strategyVersion: chosenCand.strategyVersion,
      proposedEntryPrice: asset.price,
      stopPrice: rankedGuardrail.effectiveStopPrice,
      stopDistanceAtrMultiple: rankedGuardrail.stopDistanceAtrMultiple,
      atrGuardrailApplied: rankedGuardrail.atrGuardrailApplied,
      atr14: Number(atr14.toFixed(asset.decimals)),
      takeProfitPrice: candTargetPrice,
      quantity,
      notionalUsd: Number((quantity * asset.price).toFixed(2)),
      frictionCostRatio: rankedGuardrail.frictionCostRatio,
      expectedGainR: rankedGuardrail.expectedGainR,
      expectedNetEdgeBps: Number.parseFloat(chosenCand.expectedNetEdge) || 8,
      confidencePct: Number(arbitration.confidencePct.toFixed(1)),
      compositeRankScore: rankedGuardrail.compositeRankScore,
      regime: arateSnap.regime.current,
      mcdeDirectionalState: mcdeSnap?.directionalState ?? 'UNAVAILABLE',
      smcBias: smcBiasStr,
      fundamentalAlignment: attendance?.fundamentalAlignment ?? 'UNAVAILABLE',
      dossierId: cieeDossier.dossierId,
      provenanceHash: cieeDossier.inputHash,
      invalidationConditions: chosenCand.invalidationConditions.slice(0, 4),
      status: 'PENDING_OPERATOR_SIGNOFF',
      createdAtUtc: dualNow.utcIso,
      createdAtEat: dualNow.eatIso,
      expiresAtUtc: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      decidedAtUtc: null,
      decidedAtEat: null,
      decidedByUid: null,
      decidedByEmail: null,
      decisionNote: null,
      authorizationId: null,
      orderId: null,
      executionStatus: null,
    };
    upsertStagedL1CopilotProposal(runtime, staged, nowMs);

    const l1Ref = buildMarketSnapshotRef({
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      arateSequence: arateSnap.sequence,
      capturedAtIso: arateSnap.timestampIso,
    });
    runtime.recordTradeDecision({
      schemaVersion: '1.0',
      decisionId,
      correlationId,
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      direction: chosenCand.side,
      selectedStrategyId: chosenCand.strategyId,
      selectedStrategyVersion: chosenCand.strategyVersion,
      detectedRegime: arateSnap.regime.current,
      horizon: 'INTRADAY',
      dossierId: cieeDossier.dossierId,
      provenanceId: cieeDossier.inputHash,
      snapshotRef: l1Ref,
      supportingEvidence: attendance?.supportingEvidence ?? [],
      contradictingEvidence: attendance?.contradictingEvidence ?? [],
      abstentionOrWaitReasons: ['Awaiting operator L1 Assisted Co-Pilot sign-off'],
      invalidationConditions: chosenCand.invalidationConditions,
      economics: {
        entryType: chosenCand.entryType,
        entryPrice: asset.price,
        takeProfitPrices: [candTargetPrice],
        intendedQuantity: quantity,
        intendedNotionalUsd: staged.notionalUsd,
        expectedGrossEdgeBps: Number.parseFloat(chosenCand.expectedGrossEdge) || 24,
        estimatedFeeBps: 3.5,
        estimatedSlippageBps: asset.spreadBps,
        expectedNetReturnBps: staged.expectedNetEdgeBps,
      },
      confidencePct: arbitration.confidencePct,
      uncertaintyPct: Math.max(0, 100 - arbitration.confidencePct),
      riskAuthorizationStatus: 'PENDING_REVIEW',
      decidedAtIso: dualNow.utcIso,
    });

    if (runtime.cloudAutonomyState.autoExecuteL1Copilot) {
      const autoDecision = decideL1CopilotProposal(runtime, {
        proposalId: staged.proposalId,
        action: 'APPROVE',
        operatorUid: 'sys:atlas-autonomous-copilot',
        operatorEmail: 'copilot@atlas.autonomous',
        operatorRole: 'ADMIN',
        note: 'Autonomous 24/7 L1 Copilot execution (CASH_TRANSACTIONS_ONLY)',
        nowMs,
      });
      if (autoDecision.ok) {
        pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
          divisionId: '07_RISK_GUARDIAN',
          outcome: 'PASSED',
          detail: autoDecision.summary,
          atUtcIso: dualNow.utcIso,
        });
        runtime.recordOrchestratorRun(pipelineRun);
        runtime.autopilotState.lastActionSummary = autoDecision.summary;
        runtime.persistServerState();
        return {
          executed: true,
          cycleCount: runtime.autopilotState.cycleCount,
          autoReconciledCount,
          maintenanceRan,
          orderSubmittedId: autoDecision.orderId,
          stagedProposalId: staged.proposalId,
          orderSymbol: asset.symbol,
          orderStatus: autoDecision.executionStatus,
          liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
          skippedReason: null,
          summary: autoDecision.summary,
          pipelineRun,
        };
      }
    }

    const stageSummary = `L1 Assisted Co-Pilot staged ${staged.proposalId} (${staged.side} ${quantity} ${asset.symbol}, score=${staged.compositeRankScore}, ATR=${staged.stopDistanceAtrMultiple}x, c/R=${staged.frictionCostRatio.toFixed(3)}) for operator sign-off`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'ABSTAINED',
      detail: stageSummary,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.lastActionSummary = stageSummary;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      stagedProposalId: staged.proposalId,
      orderSymbol: asset.symbol,
      orderStatus: 'PENDING_OPERATOR_SIGNOFF',
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: stageSummary,
      summary: stageSummary,
      pipelineRun,
    };
  }

  const tradePlan = evaluateAutonomousTradeAction({
    existingPositionQty: existingLot?.quantity ?? 0,
    candidateSide: chosenCand.side,
    arbitrationConfidencePct: arbitration.confidencePct,
    targetEntryQty: quantity,
    maxPositionNotionalUsd: Math.max(
      targetNotionalUsd * 2,
      Math.min(40_000, prePortfolio.snapshot.equityUsd * 0.15)
    ),
    currentPrice: asset.price,
    minFlipConfidencePct: 55,
  });

  if (tradePlan.action === 'HOLD_EXISTING' || !tradePlan.orderSide || tradePlan.orderQuantity <= 0) {
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'ABSTAINED',
      detail: tradePlan.reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.lastActionSummary = tradePlan.reason;
    atlasMetrics.observeDuration('lastAutopilotCycleMs', performance.now() - cycleStartedMs);
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: tradePlan.reason,
      summary: tradePlan.reason,
      pipelineRun,
    };
  }

  const plannedSide = tradePlan.orderSide;
  const plannedQty = tradePlan.orderQuantity;

  if (!tradePlan.isPositionExit && attendance?.blockNewEntries) {
    const blockNote =
      attendance.blockReason ??
      `Unified intelligence gate blocked new entry on ${asset.symbol}`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'ABSTAINED',
      detail: `${blockNote} (${attendance.auditSummary})`,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = blockNote;
    atlasMetrics.observeDuration('lastAutopilotCycleMs', performance.now() - cycleStartedMs);
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: blockNote,
      summary: blockNote,
      pipelineRun,
    };
  }

  if (!tradePlan.isPositionExit && causalPolicy.shouldAbstain) {
    const abstainReason =
      causalPolicy.reason ??
      `Causal policy abstained from new entry in regime ${arateSnap.regime.current}`;
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'ABSTAINED',
      detail: abstainReason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = abstainReason;
    atlasMetrics.observeDuration('lastAutopilotCycleMs', performance.now() - cycleStartedMs);
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: abstainReason,
      summary: abstainReason,
      pipelineRun,
    };
  }

  // Stage 7: AUTHORIZE (07_RISK_GUARDIAN — Mandatory Exclusive Gate, Never Bypassed)
  const authDecision = runtime.authorizeRiskPipeline({
    orgId: 'ORG-ATLAS-DEFAULT',
    actorId: 'ATLAS_AUTOPILOT',
    actorRole: 'ADMIN',
    actorHasExecutePermission: true,
    decisionId: `DEC-AUTO-${runtime.autopilotState.cycleCount}`,
    dossierId: cieeDossier.dossierId,
    correlationId,
    symbol: asset.symbol,
    side: plannedSide,
    orderType: tradePlan.isPositionExit ? 'MARKET' : effectiveEntryType,
    quantity: plannedQty,
    price: asset.price,
    stopPrice: tradePlan.isPositionExit ? undefined : Number(chosenCand.stopPrice),
    timeframe: '15M',
    executionMode: liveLockStatus.liveOrderSubmissionAllowed ? 'LIVE' : 'PAPER',
    marketState: arateSnap,
    portfolioSnapshot: prePortfolio.snapshot,
    limits: runtime.paperTradingState.limits,
    existingPositionQty: existingLot?.quantity ?? 0,
    brokerAdapter: targetAdapter,
    mcdeEnvelope: mcdeSnap?.riskGuardianEnvelope,
    nowMs,
  });

  if (!authDecision.authorized || !authDecision.authorization) {
    if (authDecision.rejection) {
      runtime.riskRejectionHistory.unshift(authDecision.rejection);
      if (runtime.riskRejectionHistory.length > 40) runtime.riskRejectionHistory.length = 40;
      runtime.recordEventAndOutbox(
        'RISK_REJECTED',
        'ORDER_INTENT',
        asset.symbol,
        {
          failedStep: authDecision.failedStep ?? 'UNKNOWN',
          reason: authDecision.reason,
          actor: 'ATLAS_AUTOPILOT',
        },
        {
          sourceModule: 'RISK_GUARDIAN',
          correlationId,
          canonicalSymbol: asset.symbol,
        }
      );
    }
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'VETOED',
      detail: authDecision.reason,
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = `Risk Guardian vetoed ${asset.symbol}: ${authDecision.reason}`;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: authDecision.reason,
      summary: runtime.autopilotState.lastActionSummary,
      pipelineRun,
    };
  }

  const authorizationToken = authDecision.authorization;
  const verifyRes = runtime.verifyAndConsumeRiskToken({
    token: authorizationToken,
    symbol: asset.symbol,
    side: plannedSide,
    quantity: plannedQty,
    nowMs,
  });

  if (!verifyRes.valid) {
    pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
      divisionId: '07_RISK_GUARDIAN',
      outcome: 'VETOED',
      detail: verifyRes.reason ?? 'ECDSA token verification failed',
      atUtcIso: dualNow.utcIso,
    });
    runtime.recordOrchestratorRun(pipelineRun);
    runtime.autopilotState.autoOrdersSkippedOrVetoed += 1;
    runtime.autopilotState.lastActionSummary = `Execution Gateway rejected grant: ${verifyRes.reason}`;
    runtime.persistServerState();
    return {
      executed: true,
      cycleCount: runtime.autopilotState.cycleCount,
      autoReconciledCount,
      maintenanceRan,
      orderSubmittedId: null,
      orderSymbol: asset.symbol,
      orderStatus: null,
      liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
      skippedReason: verifyRes.reason,
      summary: runtime.autopilotState.lastActionSummary,
      pipelineRun,
    };
  }

  pipelineRun = advanceStageOrThrow(pipelineRun, 'AUTHORIZE', {
    divisionId: '07_RISK_GUARDIAN',
    outcome: 'PASSED',
    detail: `ECDSA grant ${authorizationToken.authorizationId} issued & verified`,
    atUtcIso: dualNow.utcIso,
  });

  runtime.issuedAuthorizationsMap.set(authorizationToken.authorizationId, authorizationToken);
  runtime.riskAuthorizationHistory.unshift(authorizationToken);
  if (runtime.riskAuthorizationHistory.length > 40) runtime.riskAuthorizationHistory.length = 40;
  runtime.recordEventAndOutbox(
    'RISK_AUTHORIZED',
    'RISK_AUTHORIZATION',
    authorizationToken.authorizationId,
    {
      symbol: asset.symbol,
      side: plannedSide,
      quantity: plannedQty,
      action: tradePlan.action,
      decisionId: authorizationToken.decisionId,
      signatureAlg: authorizationToken.signatureAlg,
      actor: 'ATLAS_AUTOPILOT',
    },
    {
      sourceModule: 'RISK_GUARDIAN',
      correlationId,
      canonicalSymbol: asset.symbol,
    }
  );

  // 6. Record Decision + Advance 12-State Order FSM + Match Paper/Shadow Fill
  const snapshotRef = buildMarketSnapshotRef({
    instrumentId: asset.symbol.replace('/', '-'),
    canonicalSymbol: asset.symbol,
    arateSequence: arateSnap.sequence,
    capturedAtIso: arateSnap.timestampIso,
  });
  const decisionId = authorizationToken.decisionId ?? `DEC-AUTO-${runtime.autopilotState.cycleCount}`;
  const decision: TradeDecisionV1 = {
    schemaVersion: '1.0',
    decisionId,
    correlationId,
    instrumentId: asset.symbol.replace('/', '-'),
    canonicalSymbol: asset.symbol,
    direction: plannedSide,
    selectedStrategyId: chosenCand.strategyId,
    selectedStrategyVersion: chosenCand.strategyVersion,
    detectedRegime: arateSnap.regime.current,
    horizon: 'INTRADAY',
    dossierId: cieeDossier.dossierId,
    provenanceId: cieeDossier.inputHash,
    snapshotRef,
    supportingEvidence: attendance?.supportingEvidence ?? [],
    contradictingEvidence: attendance?.contradictingEvidence ?? [],
    abstentionOrWaitReasons: [],
    invalidationConditions: chosenCand.invalidationConditions,
    economics: {
      entryType: tradePlan.isPositionExit ? 'MARKET' : chosenCand.entryType,
      entryPrice: asset.price,
      takeProfitPrices: chosenCand.targetPrices.map((p) => Number(p)).filter((n) => Number.isFinite(n)),
      intendedQuantity: plannedQty,
      intendedNotionalUsd: Number((plannedQty * asset.price).toFixed(2)),
      expectedGrossEdgeBps: Number.parseFloat(chosenCand.expectedGrossEdge) || 24,
      estimatedFeeBps: 3.5,
      estimatedSlippageBps: asset.spreadBps,
      expectedNetReturnBps: Number.parseFloat(chosenCand.expectedNetEdge) || 18,
    },
    confidencePct: arbitration.confidencePct,
    uncertaintyPct: Math.max(0, 100 - arbitration.confidencePct),
    riskAuthorizationStatus: 'AUTHORIZED',
    riskAuthorizationId: authorizationToken.authorizationId,
    decidedAtIso: dualNow.utcIso,
  };
  runtime.recordTradeDecision(decision);

  const plannedOrderType = tradePlan.isPositionExit ? 'MARKET' : effectiveEntryType;
  const orderId = `ORD-AUTO-${nowMs.toString().slice(-6)}-${Math.floor(Math.random() * 89 + 10)}`;
  runtime.initOrderFsm({
    orderId,
    symbol: asset.symbol,
    orderedQty: plannedQty,
    nowIso: dualNow.utcIso,
  });
  runtime.advanceOrderFsm(orderId, 'PENDING_SUBMISSION', {
    reason: `Autopilot verified single-use Risk Grant ECDSA signature (${tradePlan.action})`,
    nowIso: dualNow.utcIso,
  });
  runtime.advanceOrderFsm(orderId, 'SUBMITTED', {
    reason: `Autopilot submitted ${tradePlan.action} to ${targetAdapter.adapterId} (${liveLockStatus.liveOrderSubmissionAllowed ? 'LIVE_GATED' : 'PAPER/SHADOW'})`,
    nowIso: dualNow.utcIso,
  });

  runtime.systemState.ordersCount += 1;
  runtime.recordEventAndOutbox(
    'ORDER_SUBMITTED',
    'ORDER',
    orderId,
    {
      symbol: asset.symbol,
      side: plannedSide,
      type: plannedOrderType,
      quantity: plannedQty,
      action: tradePlan.action,
      authorizationId: authorizationToken.authorizationId,
      decisionId,
      executionMode: 'AUTO',
    },
    {
      sourceModule: 'OMS',
      producerComponent: 'AutopilotGateway',
      correlationId,
      canonicalSymbol: asset.symbol,
    }
  );

  const assetBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const match = matchPaperOrder(
    {
      symbol: asset.symbol,
      side: plannedSide,
      type: plannedOrderType,
      quantity: plannedQty,
      price: asset.price,
      executionMode: 'AUTO',
    },
    asset,
    {
      orderBook: assetBook,
      enableAlgoSlicing: !tradePlan.isPositionExit,
      enforceLiquidityLimit: true,
    }
  );

  if (match.filledQuantity > 0 && match.executedPrice !== undefined) {
    runtime.recordPaperFill({
      orderId,
      asset,
      side: plannedSide,
      type: plannedOrderType,
      quantity: match.filledQuantity,
      executedPrice: match.executedPrice,
      feeBps: match.feeBps,
      feeUsd: match.feeUsd,
      slippageBps: match.slippageBps,
      venue: targetAdapter.adapterId,
      executionMode: 'AUTO',
      decisionId,
      authorizationId: authorizationToken.authorizationId,
      correlationId,
      strategyId: chosenCand.strategyId,
      regime: arateSnap.regime.current,
      stopPrice: tradePlan.isPositionExit ? undefined : candStopPrice,
      takeProfitPrice: tradePlan.isPositionExit ? undefined : candTargetPrice,
      exitReason: tradePlan.isPositionExit ? 'SIGNAL_FLIP' : 'AUTOPILOT',
    });
    appendLedgerArchiveRecord(
      {
        kind: 'EXCURSION',
        recordedAtUtc: dualNow.utcIso,
        recordedAtEat: dualNow.eatIso,
        payload: {
          symbol: asset.symbol,
          orderId,
          strategyId: chosenCand.strategyId,
          regime: arateSnap.regime.current,
          side: plannedSide,
          action: tradePlan.action,
          entryPrice: match.executedPrice,
          stopPrice: candStopPrice,
          takeProfitPrice: candTargetPrice,
          expectedGainR: candExpectedGainR,
          frictionCostR: candFriction.costRatio,
        },
      },
      runtime.stateFilePath
    );
  }

  runtime.recordOmsExecutionEvent(
    buildOmsExecutionEventV1({
      eventType:
        match.status === 'FILLED'
          ? 'ORDER_FILLED'
          : match.status === 'PARTIALLY_FILLED'
          ? 'PARTIAL_FILL'
          : 'ORDER_ACCEPTED',
      correlationId,
      decisionId,
      authorizationId: authorizationToken.authorizationId,
      orderId,
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      venue: targetAdapter.adapterId,
      executionMode: liveLockStatus.liveOrderSubmissionAllowed ? 'GUARDED_LIVE_GATED' : 'SIMULATED_PAPER',
      tradingMode: 'AUTO',
      side: plannedSide,
      orderedQty: plannedQty,
      filledQty: match.filledQuantity,
      cumulativeQty: match.filledQuantity,
      leavesQty: match.remainingQuantity,
      limitPrice: asset.price,
      fillPrice: match.executedPrice,
      commissionAmount: match.feeUsd,
      commissionAsset: 'USD',
      slippageBps: match.slippageBps,
      occurredAtIso: dualNow.utcIso,
    })
  );

  runtime.advanceOrderFsm(orderId, 'ACKNOWLEDGED', {
    reason: `Accepted by ${targetAdapter.adapterId}`,
    nowIso: dualNow.utcIso,
  });
  if (match.status === 'FILLED') {
    runtime.advanceOrderFsm(orderId, 'FILLED', {
      reason: 'Autopilot paper order filled',
      nowIso: dualNow.utcIso,
      filledQty: match.filledQuantity,
    });
  } else if (match.status === 'PARTIALLY_FILLED') {
    runtime.advanceOrderFsm(orderId, 'PARTIALLY_FILLED', {
      reason: 'Autopilot paper order partially filled',
      nowIso: dualNow.utcIso,
      filledQty: match.filledQuantity,
    });
  }

  if (match.status === 'NEW' || match.status === 'PARTIALLY_FILLED') {
    const workingOrder: Order = {
      id: orderId,
      symbol: asset.symbol,
      side: plannedSide,
      type: plannedOrderType,
      quantity: plannedQty,
      filledQuantity: match.filledQuantity,
      remainingQuantity: match.remainingQuantity,
      displayQuantity: match.displayQuantity,
      slicesTotal: match.slicesTotal,
      slicesCompleted: match.slicesCompleted,
      nextSliceAtMs: match.nextSliceAtMs,
      l2LevelsConsumed: match.l2LevelsConsumed,
      price: asset.price,
      executedPrice: match.executedPrice,
      notional: Number((plannedQty * asset.price).toFixed(2)),
      status: match.status,
      executionMode: 'AUTO',
      venue: targetAdapter.adapterId,
      timestamp: new Date(dualNow.utcIso).toLocaleTimeString(),
      occurredAtIso: dualNow.utcIso,
      decisionId,
      authorizationId: authorizationToken.authorizationId,
      correlationId,
      feeBps: match.feeBps,
    };
    runtime.paperTradingState.workingOrders = [
      workingOrder,
      ...runtime.paperTradingState.workingOrders,
    ];
  }

  const dispatchResult = dispatchToBrokerAdapter(targetAdapter, {
    orderId,
    symbol: asset.symbol,
    side: plannedSide,
    notionalUsd: Number((plannedQty * asset.price).toFixed(2)),
  });
  if (adapterIdx >= 0) {
    runtime.brokerIntegrationState.adapters[adapterIdx] = dispatchResult.updatedAdapter;
  }
  runtime.brokerIntegrationState.dispatches = [
    dispatchResult.receipt,
    ...runtime.brokerIntegrationState.dispatches.slice(0, 39),
  ];

  // Put strategy on brief 30s cooldown to avoid churning same bar
  runtime.strategyCooldownUntilMs[`${chosenCand.strategyId}:${asset.symbol}`] = nowMs + 30_000;

  // Stage 8: EXECUTE (08_EXECUTION_INTELLIGENCE)
  pipelineRun = advanceStageOrThrow(pipelineRun, 'EXECUTE', {
    divisionId: '08_EXECUTION_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Order ${orderId} [${tradePlan.action}] (${plannedSide} ${plannedQty} ${asset.symbol}) routed via ${targetAdapter.adapterId} (${match.status})`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 9: RECONCILE (08_EXECUTION_INTELLIGENCE)
  pipelineRun = advanceStageOrThrow(pipelineRun, 'RECONCILE', {
    divisionId: '08_EXECUTION_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Drop-copy & OMS event recorded (${match.filledQuantity}/${plannedQty} filled)`,
    atUtcIso: dualNow.utcIso,
  });

  atlasMetrics.inc(plannedSide === 'BUY' ? 'autopilotBuysTotal' : 'autopilotSellsTotal');
  if (tradePlan.isPositionExit) {
    atlasMetrics.inc('autopilotSignalExitsTotal');
  }
  atlasMetrics.observeDuration('lastAutopilotCycleMs', performance.now() - cycleStartedMs);

  runtime.autopilotState.autoOrdersSubmitted += 1;
  runtime.cloudAutonomyState.consecutiveHealthyCycles += 1;
  runtime.autopilotState.lastActionSummary = `Auto-executed [${tradePlan.action}] ${plannedSide} ${plannedQty} ${asset.symbol} (${chosenCand.strategyId} · ${match.status})`;

  const postPortfolio = runtime.getPaperPortfolioPayload();

  // Stage 10: MONITOR (09_PORTFOLIO_INTELLIGENCE)
  pipelineRun = advanceStageOrThrow(pipelineRun, 'MONITOR', {
    divisionId: '09_PORTFOLIO_INTELLIGENCE',
    outcome: 'PASSED',
    detail: `Portfolio marked at $${postPortfolio.snapshot.equityUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })} (lev ${postPortfolio.snapshot.grossLeverage.toFixed(2)}x)`,
    atUtcIso: dualNow.utcIso,
  });

  // Stage 11: LEARN (10_LEARNING_EVOLUTION — Read & Propose Only)
  const learningNote: IntelligenceResult = {
    resultId: `INT-LEARN-${runtime.autopilotState.cycleCount}`,
    engineId: 'atlas.learning_evolution',
    engineVersion: '1.0',
    instrument: asset.symbol,
    observationTime: dualNow.utcIso,
    observationTimeEat: dualNow.eatIso,
    conclusion: `Recorded paper execution outcome [${tradePlan.action}] for ${asset.symbol} (${chosenCand.strategyId}); no live strategy mutation performed.`,
    confidence: 0.72,
    confidenceCalibration: 'UNVERIFIED_HEURISTIC',
    supportingEvidence: [
      {
        id: `EV-ORD-${orderId}`,
        sourceEngine: 'atlas.execution_intelligence',
        summary: `Order status ${match.status}`,
        observedAtUtc: dualNow.utcIso,
      },
      {
        id: `EV-SLIP-${orderId}`,
        sourceEngine: 'atlas.execution_intelligence',
        summary: `Slippage ${match.slippageBps.toFixed(2)} bps`,
        observedAtUtc: dualNow.utcIso,
      },
    ],
    opposingEvidence: [],
    limitations: [
      'Read/propose-only cycle feedback requires walk-forward accumulation before promotion proposals.',
    ],
    provenance: {
      sourceIds: [orderId, decisionId, authorizationToken.authorizationId],
      dataVersion: 'v1.0',
    },
    validity: {
      validFrom: dualNow.utcIso,
    },
  };
  runtime.recordIntelligenceResult(learningNote);
  pipelineRun = advanceStageOrThrow(pipelineRun, 'LEARN', {
    divisionId: '10_LEARNING_EVOLUTION',
    outcome: 'PASSED',
    detail: `Outcome & slippage (${match.slippageBps.toFixed(2)} bps) logged; live strategy immutable`,
    atUtcIso: dualNow.utcIso,
  });
  runtime.recordOrchestratorRun(pipelineRun);

  runtime.appendServerAudit({
    actor: 'ATLAS_AUTOPILOT',
    action: `AUTOPILOT_ORDER_${match.status}`,
    details: `${orderId} [${tradePlan.action}]: ${plannedSide} ${match.filledQuantity}/${plannedQty} ${asset.symbol} @ ${match.executedPrice ?? asset.price} via ${targetAdapter.adapterId} (strategy=${chosenCand.strategyId})`,
    plane: 'P4_EXECUTION',
  });
  runtime.broadcastMarketMessage(
    {
      type: 'PAPER_PORTFOLIO_UPDATE',
      ...postPortfolio,
      autopilot: runtime.autopilotState,
    },
    'AUTHENTICATED_PRIVATE'
  );

  return {
    executed: true,
    cycleCount: runtime.autopilotState.cycleCount,
    autoReconciledCount,
    maintenanceRan,
    orderSubmittedId: orderId,
    orderSymbol: asset.symbol,
    orderStatus: match.status,
    tradeAction: tradePlan.action,
    plannedSide,
    plannedQty,
    liveOrderSubmissionAllowed: liveLockStatus.liveOrderSubmissionAllowed,
    skippedReason: null,
    summary: runtime.autopilotState.lastActionSummary,
    pipelineRun,
  };
  } finally {
    atlasMetrics.observeDuration('lastAutopilotCycleMs', performance.now() - cycleStartedMs);
  }
}
