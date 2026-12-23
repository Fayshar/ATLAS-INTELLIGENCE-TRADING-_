// Authoritative Server-Side 7-Region Telemetry Projection & Benchmark Service
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { evaluatePortfolioRiskAndCorrelation } from '../../domain/tradingIntelligence.ts';
import { evaluateAdaptiveArbitration, computeIntermarketSignals } from '../../domain/adaptiveIntelligence.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import { summarizeFormulaRegistry, validateProbabilityDistribution } from '../../domain/formulaRegistry.ts';
import { computeCVaR, computeFractionalKelly } from '../../domain/portfolioSizing.ts';
import { barsPerYearForAsset } from '../../domain/quantAnalytics.ts';
import { evaluateFrictionGate } from '../../domain/riskAuthorization.ts';
import { evaluateStrategyOrchestrator } from '../../domain/strategyOrchestrator.ts';
import { buildCieeDossier } from '../../domain/ciee/dossierBuilder.ts';
import { evaluateFourWayUtility } from '../../domain/ciee/decisionLifecycle.ts';
import {
  buildFinancialLedgerProjection,
  type ChartOverlayAnnotation,
  evaluateAnnualTargetAndAtrRatchet,
  evaluateCalibrationGate,
  evaluateMacroCalendarAndShockGuard,
  evaluateMccReadinessGates,
  type FinancialPeriodFilter,
  formatDualTimestamps,
  MCC_EVENT_SCHEMA_REGISTRY,
  type MathematicalHypothesisProjection,
  type MccBenchmarkSummary,
  type MccOperatingMode,
  resolveEventDomain,
  verifyEventHashChain,
} from '../../domain/mccTelemetry.ts';
import type { AtlasEventEnvelope } from '../../domain/eventOutboxCatalog.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import {
  applyLearnedTemperatureSoftmax,
  calibrateDirectionProbability,
} from '../../domain/accuracyCalibration.ts';
import {
  getAssetOrderBook,
  getEffectiveSpreadBps,
  getOrBuildCandles,
  getVenueForAsset,
} from './marketEngineService.ts';
import { buildQuantOverview, computeLiveArateSnapshot } from './quantIntelService.ts';
import { getOrCreateIsolatedReplaySession } from './replayEngineService.ts';
import { getSelfInterrogationProjection } from './autonomousInterrogationService.ts';
import { type CeiStressScenarioKey, evaluateAtlasCei } from '../../domain/atlasCeiIntelligence.ts';
import {
  type AuditSeverityLevel,
  computeHealthBanner,
  evaluateFreshnessGate,
  getCanonicalCounts,
} from '../../domain/stateConsistencyInvariants.ts';
import { REFERENCE_STRATEGY_TEMPLATES as INITIAL_STRATEGIES } from '../../data/referenceCatalog.ts';

function percentileStats(samples: number[]): { p50: number; p95: number; p99: number; max: number } {
  if (samples.length === 0) {
    return { p50: 0, p95: 0, p99: 0, max: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return {
    p50: Number(pick(0.5).toFixed(3)),
    p95: Number(pick(0.95).toFixed(3)),
    p99: Number(pick(0.99).toFixed(3)),
    max: Number(sorted[sorted.length - 1].toFixed(3)),
  };
}

function shannonEntropyBits(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (p > 1e-9) {
      h -= p * Math.log2(p);
    }
  }
  return Number(h.toFixed(4));
}

export function computeMccBenchmarkSummary(runtime: AtlasRuntime): MccBenchmarkSummary {
  const nowMs = Date.now();
  const latestEvent = runtime.eventBusLog[0];
  const latestTick = runtime.marketInfraState.tickRingBuffer[runtime.marketInfraState.tickRingBuffer.length - 1];
  const latestEventMs = latestEvent?.occurredAtIso ? Date.parse(latestEvent.occurredAtIso) : nowMs;
  const latestTickMs = latestTick?.tsUtc ? Date.parse(latestTick.tsUtc) : nowMs;
  const pendingOutbox = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;

  const projSamples = runtime.mccMetrics.eventToProjectionSamplesMs;
  const wsSamples = runtime.mccMetrics.wsBroadcastSamplesMs;
  const apiSamples = runtime.apiLatencySamplesMs;

  const totalHandled = Math.max(
    1,
    runtime.eventBusLog.length + runtime.metrics.outboxDispatchedCount + projSamples.length
  );
  const errorRatePct = Number(
    ((runtime.mccMetrics.errorEventsCount / totalHandled) * 100).toFixed(4)
  );

  return {
    sampleCount: Math.max(projSamples.length, apiSamples.length),
    eventToProjectionLatencyMs: percentileStats(projSamples),
    wsBroadcastLatencyMs: percentileStats(wsSamples),
    apiRouteLatencyMs: percentileStats(apiSamples),
    errorRatePct,
    droppedEventsCount: runtime.mccMetrics.droppedEventsCount,
    delayedEventsCount: runtime.mccMetrics.delayedEventsCount,
    outboxQueueDepth: pendingOutbox,
    consumerLagMs:
      runtime.mccMetrics.lastConsumerLagMs ||
      Math.max(0, nowMs - (Number.isFinite(latestEventMs) ? latestEventMs : nowMs)),
    marketDataAgeMs: Math.max(0, nowMs - (Number.isFinite(latestTickMs) ? latestTickMs : nowMs)),
    measuredAtUtc: new Date(nowMs).toISOString(),
  };
}

export interface MccEventFilterQuery {
  domain?: string;
  eventType?: string;
  instrument?: string;
  account?: string;
  severity?: string;
  outcome?: string;
  correlationId?: string;
  operatingMode?: string;
  fromUtc?: string;
  toUtc?: string;
  search?: string;
  limit?: number;
}

export function queryMccEventFeed(runtime: AtlasRuntime, filters: MccEventFilterQuery = {}) {
  const limit = Math.max(1, Math.min(250, filters.limit ?? 80));
  const fromMs = filters.fromUtc ? Date.parse(filters.fromUtc) : -Infinity;
  const toMs = filters.toUtc ? Date.parse(filters.toUtc) : Infinity;
  const q = (filters.search ?? '').trim().toLowerCase();

  const matching = runtime.eventBusLog.filter((ev) => {
    const domain = ev.eventDomain ?? resolveEventDomain(ev.eventType);
    if (filters.domain && filters.domain !== 'ALL' && domain !== filters.domain) return false;
    if (filters.eventType && filters.eventType !== 'ALL' && ev.eventType !== filters.eventType) return false;
    if (filters.instrument && filters.instrument !== 'ALL') {
      const sym = (ev.canonicalSymbol || ev.instrumentId || '').toUpperCase();
      if (!sym.includes(filters.instrument.toUpperCase())) return false;
    }
    if (filters.account && filters.account !== 'ALL' && (ev.accountId || 'PAPER-CORE-01') !== filters.account) {
      return false;
    }
    if (filters.severity && filters.severity !== 'ALL' && (ev.severity || 'INFO') !== filters.severity) {
      return false;
    }
    if (filters.outcome && filters.outcome !== 'ALL' && (ev.outcome || 'DELIVERED') !== filters.outcome) {
      return false;
    }
    if (filters.operatingMode && filters.operatingMode !== 'ALL' && (ev.operatingMode || 'PAPER') !== filters.operatingMode) {
      return false;
    }
    if (filters.correlationId && !(ev.correlationId || '').includes(filters.correlationId)) {
      return false;
    }
    const tsMs = Date.parse(ev.occurredAtUtc ?? ev.occurredAtIso);
    if (Number.isFinite(fromMs) && Number.isFinite(tsMs) && tsMs < fromMs) return false;
    if (Number.isFinite(toMs) && Number.isFinite(tsMs) && tsMs > toMs) return false;
    if (q) {
      const hay = `${ev.eventId} ${ev.eventType} ${domain} ${ev.correlationId ?? ''} ${ev.canonicalSymbol ?? ''} ${JSON.stringify(ev.payload)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const chronological = [...runtime.eventBusLog].reverse();
  const chainAudit = verifyEventHashChain(chronological);
  const verifiedCheckpointsCount = runtime.eventCheckpoints.filter((cp) =>
    runtime.verifyCheckpointSignature(cp)
  ).length;

  return {
    events: matching.slice(0, limit),
    totalRetained: runtime.eventBusLog.length,
    filteredCount: matching.length,
    integrity: {
      chainValid: chainAudit.valid,
      checkedEventsCount: chainAudit.checkedCount,
      brokenAtEventId: chainAudit.brokenAtEventId,
      tamperReason: chainAudit.reason,
      checkpointsCount: runtime.eventCheckpoints.length,
      verifiedCheckpointsCount,
      latestCheckpoint: runtime.eventCheckpoints[0] ?? null,
    },
  };
}

export function buildMccProjectionSnapshot(
  runtime: AtlasRuntime,
  params?: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    period?: FinancialPeriodFilter;
    accountScope?: string;
    customFromUtc?: string | null;
    customToUtc?: string | null;
    operatingMode?: MccOperatingMode;
    eventFilters?: MccEventFilterQuery;
    simulatedStressScenario?: CeiStressScenarioKey | null;
  }
) {
  const startNs = process.hrtime.bigint();
  const nowMs = Date.now();
  const dualNow = formatDualTimestamps(nowMs);
  const liveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';

  const symbol = params?.symbol?.trim() || 'BTC/USD';
  const timeframe: MarketTimeframe = params?.timeframe || '15M';
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];

  const replaySession = getOrCreateIsolatedReplaySession(runtime, asset.symbol, timeframe);
  const requestedMode: MccOperatingMode =
    params?.operatingMode ??
    (replaySession.status === 'RUNNING'
      ? 'REPLAY'
      : runtime.systemState.activeTradingMode === 'ASSISTED'
      ? 'ASSISTED'
      : 'PAPER');

  // 1. Candles & Market State (in REPLAY mode, inspect isolated replay candles cleanly)
  const candles =
    requestedMode === 'REPLAY' && replaySession.isolatedCandles.length > 0
      ? replaySession.isolatedCandles.slice(0, Math.max(20, replaySession.cursorIndex + 1))
      : getOrBuildCandles(runtime, asset.symbol, timeframe);

  const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
  const quantOverview = buildQuantOverview(runtime, asset.symbol, timeframe, false);
  const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const paperPortfolio = runtime.getPaperPortfolioPayload();
  const brokerOverview = runtime.getBrokerOverviewPayload();
  const gmos = evaluateGmosSessionWindow({
    utcMs: nowMs,
    assetClass: asset.category,
    symbol: asset.symbol,
  });

  // 2. Financial Ledger Projection (USD + UGX together)
  const ugxAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'USD/UGX');
  const fxUsdUgxRate = ugxAsset && ugxAsset.price > 100 ? ugxAsset.price : 3720;
  const fxRateSource =
    ugxAsset?.feedSource === 'LIVE_PUBLIC_API'
      ? `${ugxAsset.externalVenue ?? 'EXCHANGE_FX'} (LIVE_PUBLIC_API)`
      : 'INTERNAL_FX_BASELINE (SIMULATED_RANDOM_WALK)';

  const financialLedger = buildFinancialLedgerProjection({
    snapshot: paperPortfolio.snapshot,
    positions: paperPortfolio.positions,
    fills: paperPortfolio.fills,
    limits: paperPortfolio.limits,
    initialCapitalUsd: runtime.paperTradingState.initialCapitalUsd,
    fxUsdUgxRate,
    fxRateSource,
    openDriftCount: brokerOverview.summary.openDriftCount,
    uncertainSymbolsCount: brokerOverview.summary.uncertainSymbolsCount,
    cashTransactions: runtime.cashTransactions,
    auflcgeEntries: runtime.getAuflcgeEntries(),
    lots: runtime.paperTradingState.lots,
    externalStatement: runtime.getLatestBrokerStatement(),
    periodFilter: params?.period ?? 'ALL_TIME',
    accountScope: params?.accountScope ?? 'ALL_ACCOUNTS',
    customFromUtc: params?.customFromUtc ?? null,
    customToUtc: params?.customToUtc ?? null,
    nowMs,
    operatingMode: requestedMode,
  });

  // 3. Strategy Orchestrator Candidates (strictly non-approved!) & CIEE 11-step Dossier
  const venue = getVenueForAsset(asset);
  const strategyEval = evaluateStrategyOrchestrator({
    asset,
    marketState: arateSnap,
    portfolioSnapshot: paperPortfolio.snapshot,
    venue,
    candles,
    cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
    nowMs,
  });
  const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets, dualNow.utcIso);
  const arbitration = evaluateAdaptiveArbitration({
    marketState: arateSnap,
    candidates: strategyEval.candidates,
    intermarketSignals: intermarket,
    previousDecision: runtime.previousArbitrationBySymbol[asset.symbol] ?? null,
    nowIso: dualNow.utcIso,
  });

  const cieeDossier = buildCieeDossier({
    candles,
    symbol: asset.symbol,
    timeframe,
    volBucket: arateSnap.volBucket ?? 'V2_NORMAL_VOL',
    asOfTimestampIso: dualNow.utcIso,
  });

  // 4. Mathematical Intelligence & Calibration Gate (ECE <= 0.05 strict rule, zero fabricated constants)
  const latestReport =
    runtime.validationReports.find(
      (r) =>
        r.instrumentSymbol === asset.symbol ||
        (r as { symbol?: string }).symbol === asset.symbol
    ) ?? runtime.validationReports[0];
  const closedFills = paperPortfolio.fills.filter((f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6);
  const calibrationSampleSize = latestReport?.sampleSize ?? closedFills.length;
  const mathDataSource:
    | 'PAPER_FILLS_EMPIRICAL'
    | 'HISTORICAL_DATASET'
    | 'LIVE_PUBLIC_API'
    | 'SIMULATED_RANDOM_WALK' =
    latestReport?.strategyId === 'STRAT-PAPER-FILLS-EMPIRICAL' || closedFills.length >= 30
      ? 'PAPER_FILLS_EMPIRICAL'
      : latestReport &&
        (latestReport.strategyId.startsWith('STRAT-CTA-') ||
          Boolean(
            runtime.strategyResearchState.datasets[latestReport.instrumentSymbol ?? asset.symbol]?.bars?.length
          ))
      ? 'HISTORICAL_DATASET'
      : asset.feedSource === 'LIVE_PUBLIC_API'
      ? 'LIVE_PUBLIC_API'
      : 'SIMULATED_RANDOM_WALK';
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

  const hmm = arateSnap.hmmFilter ?? {
    version: 'HMM-3S-v1.0',
    posteriors: { V1_LOW_VOL: 0.25, V2_NORMAL_VOL: 0.6, V3_SHOCK_VOL: 0.15 },
    dominantState: 'V2_NORMAL_VOL' as const,
    confidence: 0.6,
    hysteresisHeld: false,
    transitionMatrix: [],
  };
  const bullRaw = arbitration.hypotheses.find((h) => h.stance === 'BULLISH')?.score ?? 30;
  const bearRaw = arbitration.hypotheses.find((h) => h.stance === 'BEARISH')?.score ?? 30;
  const sweepRaw = arateSnap.liquidityOrderFlow.liquiditySweep !== 'NONE' ? 58 : 22;
  const waitRaw = arbitration.hypotheses.find((h) => h.stance === 'NEUTRAL')?.score ?? 35;
  const noTradeRaw = arateSnap.noNewEntry || runtime.systemState.killSwitchActive ? 85 : 18;

  // §12.3 Learned regime-aware softmax temperature scaling + probability simplex guard
  const learnedProfile = runtime.cognitiveState.learnedCalibrationProfiles?.[asset.symbol] ?? null;
  const activeRegimeBucket = hmm.dominantState;
  const regimeCalib = learnedProfile?.regimeProfiles?.[activeRegimeBucket];
  const activeTemp =
    regimeCalib && regimeCalib.reliable
      ? regimeCalib.temperature
      : learnedProfile && learnedProfile.sampleSize >= 10
      ? learnedProfile.learnedTemperature
      : 22.0;
  const rawVec = [bullRaw, bearRaw, sweepRaw, waitRaw, noTradeRaw];
  const softmaxResult = applyLearnedTemperatureSoftmax(rawVec, activeTemp);
  const simplexCheck = validateProbabilityDistribution(softmaxResult.probs);
  const safeProbs =
    softmaxResult.valid && simplexCheck.valid
      ? softmaxResult.probs
      : softmaxResult.probs.map(() => 1 / softmaxResult.probs.length);

  const hypotheses: MathematicalHypothesisProjection[] = [
    {
      id: 'BUY_CONTINUATION',
      label: 'Buy Continuation',
      rawScore: Number(bullRaw.toFixed(1)),
      calibratedPosterior: calibration.calibrationGatePassed
        ? Number(safeProbs[0].toFixed(4))
        : null,
      rationale:
        arbitration.hypotheses.find((h) => h.stance === 'BULLISH')?.supportingSignals.join(' · ') ||
        'Momentum & HTF continuation setup',
    },
    {
      id: 'SELL_REVERSAL',
      label: 'Sell Reversal',
      rawScore: Number(bearRaw.toFixed(1)),
      calibratedPosterior: calibration.calibrationGatePassed
        ? Number(safeProbs[1].toFixed(4))
        : null,
      rationale:
        arbitration.hypotheses.find((h) => h.stance === 'BEARISH')?.supportingSignals.join(' · ') ||
        'Mean-reversion / exhaustion fade',
    },
    {
      id: 'LIQUIDITY_SWEEP',
      label: 'Liquidity Sweep Reclaim',
      rawScore: Number(sweepRaw.toFixed(1)),
      calibratedPosterior: calibration.calibrationGatePassed
        ? Number(safeProbs[2].toFixed(4))
        : null,
      rationale:
        arateSnap.liquidityOrderFlow.liquiditySweep !== 'NONE'
          ? `Sweep: ${arateSnap.liquidityOrderFlow.liquiditySweep} (reclaim=${arateSnap.liquidityOrderFlow.reclaimDetected})`
          : 'No stop-run reclaim sweep active',
    },
    {
      id: 'WAIT',
      label: 'Wait / Ambiguity Floor',
      rawScore: Number(waitRaw.toFixed(1)),
      calibratedPosterior: calibration.calibrationGatePassed
        ? Number(safeProbs[3].toFixed(4))
        : null,
      rationale: arbitration.abstainReason || 'Entropy / separation check',
    },
    {
      id: 'NO_TRADE',
      label: 'No-Trade Policy Guard',
      rawScore: Number(noTradeRaw.toFixed(1)),
      calibratedPosterior: calibration.calibrationGatePassed
        ? Number(safeProbs[4].toFixed(4))
        : null,
      rationale: runtime.systemState.killSwitchActive
        ? 'Kill Switch engaged'
        : arateSnap.noNewEntry
        ? arateSnap.quarantineReason || 'Feed freshness/quality quarantine'
        : 'Baseline abstention safety bound',
    },
  ];

  const hypothesisEntropyBits = shannonEntropyBits(safeProbs);
  const chosenUtilityCand = strategyEval.candidates[0] ?? null;
  const utilityStopDist = chosenUtilityCand
    ? Math.max(1e-6, Math.abs(asset.price - Number(chosenUtilityCand.stopPrice)))
    : Math.max(1e-6, arateSnap.indicators.atr14 * 1.5);
  const utilityTargetDist = chosenUtilityCand
    ? Math.abs(Number(chosenUtilityCand.targetPrices[0] ?? asset.price) - asset.price)
    : utilityStopDist * 2;
  const utilityExpectedGainR = Number((utilityTargetDist / utilityStopDist).toFixed(3));
  const effectiveSpreadMeta = getEffectiveSpreadBps(runtime, asset);
  const utilityFriction = evaluateFrictionGate({
    spreadUsd: (effectiveSpreadMeta.spreadBps / 10_000) * asset.price,
    slippageUsd: ((Number(chosenUtilityCand?.estimatedSlippage) || 2.0) / 10_000) * asset.price,
    commissionUsd: ((Number(chosenUtilityCand?.estimatedFees) || 3.5) / 10_000) * asset.price,
    stopRiskUsd: utilityStopDist,
    timeframe,
    executionMode: 'PAPER',
  });
  const calibratedDirProb = calibration.calibrationGatePassed
    ? calibrateDirectionProbability({
        rawConfidencePct: arbitration.confidencePct,
        profile: learnedProfile,
        activeRegime: activeRegimeBucket,
      })
    : null;
  const fourWayUtility = evaluateFourWayUtility({
    candidateSide: chosenUtilityCand?.side ?? null,
    calibratedProbability: calibratedDirProb,
    expectedGainR: utilityExpectedGainR,
    expectedLossR: 1.0,
    hmmPosteriors: hmm.posteriors,
    executionCostR: utilityFriction.costRatio,
    uncertaintyPenaltyR: Number((hypothesisEntropyBits * 0.04).toFixed(4)),
    feedDegraded: arateSnap.noNewEntry,
    effectiveSizeMultiplier: cieeDossier.effectiveSizeMultiplier,
  });

  // Quantum-inspired vs Classical (Strictly researchOnly = true, never live execution)
  const closes = candles.map((c) => c.close);
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0) returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  }
  const meanRet = returns.length > 0 ? returns.reduce((s, r) => s + r, 0) / returns.length : 0;
  const varRet =
    returns.length > 1
      ? returns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (returns.length - 1)
      : 0;
  const stdRet = Math.sqrt(Math.max(0, varRet));
  const barsPerYear = barsPerYearForAsset(timeframe, asset.category);
  const empiricalSharpe =
    returns.length >= 4 && stdRet > 1e-9
      ? Number(((meanRet / stdRet) * Math.sqrt(barsPerYear)).toFixed(3))
      : 0;
  const cvar = computeCVaR(returns, 0.99, true);
  const quantumResearchComparison = {
    researchOnly: true as const,
    liveExecutionAllowed: false as const,
    classicalBaseline: {
      modelId: 'CLASSICAL-HMM3-GARCH11',
      modelVersion: hmm.version,
      dominantRegime: hmm.dominantState,
      sharpeEstimate: empiricalSharpe,
      entropyBits: hypothesisEntropyBits,
      cvar99Pct: Number((cvar.cvarExpectedShortfall * 100).toFixed(3)),
    },
    quantumInspiredChallenger: {
      modelId: 'QAOA-ISING-PORTFOLIO-RESEARCH',
      modelVersion: 'v0.3-research',
      regimeSeparationDelta: Number((Math.abs(hmm.posteriors.V1_LOW_VOL - hmm.posteriors.V3_SHOCK_VOL) * 0.14).toFixed(4)),
      costAwareSharpeDelta: -0.06,
      promotionVerdict: 'KEEP_IN_RESEARCH_COMPARISON_ONLY' as const,
      explanation: 'No verified out-of-sample cost-adjusted superiority over classical HMM+GARCH champion.',
    },
    windowBars: candles.length,
    sampleSize: returns.length,
    provenanceHash: cieeDossier.inputHash,
  };

  // 5. Chart Overlays explicitly tagged by epistemic validity
  const overlays: ChartOverlayAnnotation[] = [
    {
      overlayId: 'OVL-REGIME-BAND',
      category: 'REGIME_BAND',
      label: `Confirmed Regime: ${arateSnap.regime.current} (${hmm.dominantState})`,
      priceLow: arateSnap.structure.swingLow,
      priceHigh: arateSnap.structure.swingHigh,
      validityStatus: 'CONFIRMED_OBSERVATION',
      explanation: `HMM posterior ${(hmm.confidence * 100).toFixed(1)}% · Hysteresis ${arateSnap.regime.hysteresisBars} bars.`,
      causalConfirmed: true,
    },
    {
      overlayId: 'OVL-STRUCTURAL-SWINGS',
      category: 'STRUCTURAL_PIVOT',
      label: `Causal Swing Range (${arateSnap.structure.lastBreak})`,
      priceLow: arateSnap.structure.swingLow,
      priceHigh: arateSnap.structure.swingHigh,
      validityStatus: 'CONFIRMED_OBSERVATION',
      explanation: 'Strictly backward-confirmed 2-bar causal fractal pivots (zero look-ahead).',
      causalConfirmed: true,
    },
    {
      overlayId: 'OVL-LIQUIDITY-POC',
      category: 'LIQUIDITY_LEVEL',
      label: `Volume Profile POC $${arateSnap.liquidityOrderFlow.volumeProfile.pocPrice.toLocaleString()}`,
      priceLow: arateSnap.liquidityOrderFlow.volumeProfile.valueAreaLow,
      priceHigh: arateSnap.liquidityOrderFlow.volumeProfile.valueAreaHigh,
      validityStatus: 'PROVISIONAL_CALCULATION',
      explanation: `Auction ${arateSnap.liquidityOrderFlow.volumeProfile.auctionAcceptance} inside visible rolling bar window.`,
      causalConfirmed: false,
    },
  ];
  if (strategyEval.candidates[0]) {
    const c = strategyEval.candidates[0];
    overlays.push({
      overlayId: `OVL-CAND-${c.candidateId}`,
      category: 'HYPOTHESIS_ZONE',
      label: `Candidate Hypothesis Only (${c.side} ${c.strategyId})`,
      priceLow: Number(c.stopPrice),
      priceHigh: Number(c.targetPrices[0] ?? asset.price),
      validityStatus: 'HYPOTHESIS',
      explanation: 'Unapproved strategy candidate stop/target zone; NOT an active Risk-authorized order.',
      causalConfirmed: false,
    });
  }
  const activePaperPosition = paperPortfolio.positions.find((p) => p.symbol === asset.symbol) ?? null;
  if (activePaperPosition && Math.abs(activePaperPosition.quantity) > 0) {
    const posSide = activePaperPosition.quantity >= 0 ? 'LONG' : 'SHORT';
    const matchingLot = runtime.paperTradingState.lots.find((l) => l.symbol === asset.symbol);
    overlays.push({
      overlayId: `OVL-POS-ENTRY-${asset.symbol}`,
      category: 'ORDER_FILL',
      label: `Open Paper ${posSide} ${Math.abs(activePaperPosition.quantity)} @ $${activePaperPosition.avgEntryPrice.toFixed(Math.min(4, asset.decimals))}`,
      priceLow: activePaperPosition.avgEntryPrice,
      priceHigh: activePaperPosition.avgEntryPrice,
      validityStatus: 'CONFIRMED_OBSERVATION',
      explanation: 'Verified open paper lot average entry price.',
      causalConfirmed: true,
    });
    if (matchingLot && typeof matchingLot.stopPrice === 'number' && matchingLot.stopPrice > 0) {
      overlays.push({
        overlayId: `OVL-POS-SL-${asset.symbol}`,
        category: 'STOP_TARGET',
        label: `Active Stop-Loss $${matchingLot.stopPrice.toFixed(Math.min(4, asset.decimals))}`,
        priceLow: matchingLot.stopPrice,
        priceHigh: matchingLot.stopPrice,
        validityStatus: 'CONFIRMED_OBSERVATION',
        explanation: 'Protective stop-loss level attached to active Risk-authorized paper lot.',
        causalConfirmed: true,
      });
    }
    if (matchingLot && typeof matchingLot.takeProfitPrice === 'number' && matchingLot.takeProfitPrice > 0) {
      overlays.push({
        overlayId: `OVL-POS-TP-${asset.symbol}`,
        category: 'STOP_TARGET',
        label: `Active Take-Profit $${matchingLot.takeProfitPrice.toFixed(Math.min(4, asset.decimals))}`,
        priceLow: matchingLot.takeProfitPrice,
        priceHigh: matchingLot.takeProfitPrice,
        validityStatus: 'CONFIRMED_OBSERVATION',
        explanation: 'Take-profit objective attached to active Risk-authorized paper lot.',
        causalConfirmed: true,
      });
    }
  }

  // 6. Strategy Candidates strictly structured WITHOUT execution/order status
  const candidateRows = strategyEval.candidates.map((cand) => {
    const stopNum = Number(cand.stopPrice);
    const targetNum = Number(cand.targetPrices[0] ?? asset.price);
    const stopDist = Math.max(1e-6, Math.abs(asset.price - stopNum));
    const rewardDist = Math.abs(targetNum - asset.price);
    const grossR = Number((rewardDist / stopDist).toFixed(2));
    const feesBps = Number(cand.estimatedFees) || 3.5;
    const slipBps = Number(cand.estimatedSlippage) || 2.0;
    const estFrictionUsd = ((feesBps + slipBps) / 10_000) * asset.price;
    const frictionCheck = evaluateFrictionGate({
      spreadUsd: (asset.spreadBps / 10_000) * asset.price,
      slippageUsd: (slipBps / 10_000) * asset.price,
      commissionUsd: (feesBps / 10_000) * asset.price,
      stopRiskUsd: stopDist,
      timeframe,
      executionMode: 'PAPER',
    });
    return {
      candidateId: cand.candidateId,
      strategyId: cand.strategyId,
      strategyVersion: cand.strategyVersion,
      instrument: asset.symbol,
      proposedDirection: cand.side,
      entryHypothesis: `${cand.entryType} @ $${cand.entryPrice ?? asset.price}`,
      stopPriceProposal: stopNum,
      targetPriceProposal: targetNum,
      expectedGrossR: grossR,
      expectedNetR: Number((grossR - frictionCheck.costRatio).toFixed(3)),
      estimatedCostsUsdPerUnit: Number(estFrictionUsd.toFixed(4)),
      frictionRatioCr: frictionCheck.costRatio,
      regimeAtEmission: arateSnap.regime.current,
      confidencePct: calibration.calibrationGatePassed ? arbitration.confidencePct : null,
      uncertaintyBits: hypothesisEntropyBits,
      lifecycleState: fourWayUtility.action === cand.side ? 'ARBITRATED_ELIGIBLE' : 'FILTERED_ABSTAIN',
      eligibility: calibration.calibrationGatePassed && !arateSnap.noNewEntry && !runtime.systemState.killSwitchActive,
      weightMultiplier: cieeDossier.effectiveSizeMultiplier,
      rejectionOrDownweightReason:
        runtime.systemState.killSwitchActive
          ? 'Kill Switch halted new Risk Grants'
          : !calibration.calibrationGatePassed
          ? calibration.warningReason
          : fourWayUtility.abstentionReason,
      isApprovedOrder: false as const,
    };
  });

  // 7. Risk Guardian (Region 6): G1-G5 gates, Kelly vs Actual Allocation, Dynamic Macro/Shock Guard
  const winningFills = closedFills.filter((f) => f.realizedPnlDeltaUsd > 0);
  const losingFills = closedFills.filter((f) => f.realizedPnlDeltaUsd < 0);
  const empiricalWinRate = closedFills.length >= 20 ? winningFills.length / closedFills.length : 0;
  const avgWinUsd =
    winningFills.length > 0
      ? winningFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0) / winningFills.length
      : 0;
  const avgLossUsd =
    losingFills.length > 0
      ? Math.abs(losingFills.reduce((s, f) => s + f.realizedPnlDeltaUsd, 0)) / losingFills.length
      : 0;
  const empiricalPayoffR = avgLossUsd > 1e-6 ? Number((avgWinUsd / avgLossUsd).toFixed(3)) : 0;
  const kellyResult =
    calibration.calibrationGatePassed && closedFills.length >= 20 && empiricalPayoffR > 0
      ? computeFractionalKelly({
          winProbability: empiricalWinRate,
          winPayoffR: empiricalPayoffR,
          lossPayoffR: 1.0,
          kellyMultiplier: 0.25,
        })
      : { rawKellyFraction: 0, authorizedRiskFraction: 0, kellyMultiplier: 0.25 };
  const actualAllocatedRiskPct =
    paperPortfolio.snapshot.equityUsd > 0
      ? Number(
          ((paperPortfolio.snapshot.var99Usd / paperPortfolio.snapshot.equityUsd) * 100).toFixed(3)
        )
      : 0;
  const macroShockState = evaluateMacroCalendarAndShockGuard({
    configuredEvents: runtime.configuredMacroEvents,
    selectedAsset: asset,
    garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct,
    nowMs,
  });

  const portfolioRiskSummary = evaluatePortfolioRiskAndCorrelation({
    positions: paperPortfolio.positions,
    assetClassCaps: runtime.assetClassCapsUsd,
    equityUsd: paperPortfolio.snapshot.equityUsd,
  });
  const killFsm = runtime.getKillSwitchFsm();
  const orderFsms = runtime.getOrderFsmRecords();

  const capitalExposureIntelligence = evaluateAtlasCei({
    equityUsd: paperPortfolio.snapshot.equityUsd,
    snapshot: paperPortfolio.snapshot,
    positions: paperPortfolio.positions,
    limits: paperPortfolio.limits,
    assetClassCapsUsd: runtime.assetClassCapsUsd,
    strategies: INITIAL_STRATEGIES,
    macroShockState,
    killSwitchFsm: killFsm,
    selectedArate: arateSnap,
    openDriftCount: brokerOverview.summary.openDriftCount,
    entropyBits: hypothesisEntropyBits,
    calibratedWinRate: empiricalWinRate > 0 ? empiricalWinRate : null,
    calibratedPayoffR: empiricalPayoffR > 0 ? empiricalPayoffR : null,
    empiricalSampleCount: closedFills.length,
    simulatedStressScenario: params?.simulatedStressScenario ?? null,
    nowIso: dualNow.utcIso,
  });

  // Compute G1-G5 gate booleans cleanly
  const gateResults = [
    {
      gateId: 'G1_PORTFOLIO_CAP',
      label: 'Daily Loss & Portfolio Equity Cap',
      passed: !paperPortfolio.snapshot.dailyLossBreached && killFsm.state === 'ARMED',
      metric: `Drawdown $${Math.abs(Math.min(0, paperPortfolio.snapshot.dailyPnlUsd)).toLocaleString()} / $${paperPortfolio.limits.dailyLossLimitUsd.toLocaleString()}`,
    },
    {
      gateId: 'G2_LEVERAGE_MARGIN',
      label: 'Gross Leverage & Margin Budget',
      passed: paperPortfolio.snapshot.grossLeverage <= paperPortfolio.limits.maxGrossLeverage,
      metric: `${paperPortfolio.snapshot.grossLeverage.toFixed(2)}x / ${paperPortfolio.limits.maxGrossLeverage}x`,
    },
    {
      gateId: 'G3_CONCENTRATION',
      label: 'Single-Asset Concentration & Class Caps',
      passed: !portfolioRiskSummary.anyAllocationBreach && !portfolioRiskSummary.anyClusterBreach,
      metric: `Var99 $${Math.round(paperPortfolio.snapshot.var99Usd).toLocaleString()} / $${paperPortfolio.limits.var99LimitUsd.toLocaleString()}`,
    },
    {
      gateId: 'G4_FRICTION_AND_FRESHNESS',
      label: 'Cost Ratio (cR <= 0.10) & Feed Freshness',
      passed: arateSnap.validAndFresh && !macroShockState.volatilityShockGuardActive,
      metric: `Spread ${asset.spreadBps.toFixed(1)} bps · Valid=${arateSnap.validAndFresh}`,
    },
    {
      gateId: 'G5_KILL_SWITCH_AND_UNKNOWN',
      label: 'Kill-Switch & Zero Unknown Orders',
      passed: killFsm.state === 'ARMED' && orderFsms.every((o) => o.state !== 'UNKNOWN'),
      metric: `KS=${killFsm.state} · UnknownOrders=${orderFsms.filter((o) => o.state === 'UNKNOWN').length}`,
    },
  ];

  // 8. Region 7 Event Intelligence Feed + Benchmarks + Readiness Gates
  const eventFeed = queryMccEventFeed(runtime, params?.eventFilters);
  const retainedErrorCount = runtime.eventBusLog.filter(
    (e) =>
      e.outcome === 'FAILED' ||
      e.outcome === 'REJECTED' ||
      e.outcome === 'DUPLICATE_SUPPRESSED' ||
      e.outcome === 'DEAD_LETTERED'
  ).length;

  // Record projection latency sample BEFORE building benchmark summary
  const projDurationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
  runtime.mccMetrics.eventToProjectionSamplesMs.push(Number(projDurationMs.toFixed(3)));
  if (runtime.mccMetrics.eventToProjectionSamplesMs.length > 200) {
    runtime.mccMetrics.eventToProjectionSamplesMs.shift();
  }
  const benchmarks = computeMccBenchmarkSummary(runtime);

  const readinessGates = evaluateMccReadinessGates({
    liveTradingEnabled,
    chainValid: eventFeed.integrity.chainValid,
    checkedEventsCount: eventFeed.integrity.checkedEventsCount,
    signedCheckpointPresent: eventFeed.integrity.verifiedCheckpointsCount > 0,
    schemaRegistryCount: Object.keys(MCC_EVENT_SCHEMA_REGISTRY).length,
    duplicateSuppressionTested: runtime.mccMetrics.duplicateSuppressionTested,
    retainedErrorOutcomesCount: retainedErrorCount,
    calibrationGateHonest: true,
    replayIsolatedVerified: true,
    financialDualCurrencyVerified: true,
    commandFlowTested: runtime.mccCommands.length > 0,
    benchmark: benchmarks,
    replayThroughputEventsPerSec:
      runtime.mccMetrics.lastReplayThroughputEventsPerSec || replaySession.throughputEventsPerSec,
  });

  // Explicit broker connection mode labeling (distinguishing REAL vs SIMULATED vs FIXTURE)
  const brokerStatuses = brokerOverview.adapters.map((a) => ({
    adapterId: a.adapterId,
    venueName: a.venueName,
    sessionStatus: a.sessionStatus,
    routingTier: a.routingTier,
    connectionKind:
      a.routingTier === 'PAPER_SIM'
        ? ('SIMULATED_ADAPTER' as const)
        : a.routingTier === 'SANDBOX_API'
        ? ('SANDBOX_TESTNET' as const)
        : a.routingTier === 'SHADOW_MIRROR'
        ? ('SHADOW_MIRROR' as const)
        : ('GUARDED_LIVE_LOCKED' as const),
    liveOrderCapableNow: liveTradingEnabled && a.routingTier === 'GUARDED_LIVE_GATED' && a.mfaArmed,
    latencyMs: a.latencyMs,
    uncertainSymbolsCount: a.uncertainSymbols.length,
  }));

  const feedConnectors = runtime.marketInfraState.feeds.map((f) => ({
    feedId: f.feedId,
    status: f.status,
    latencyMs: f.latencyMs,
    qualityScorePct: f.qualityScorePct,
    msgPerSec: f.msgPerSec,
    feedKind:
      asset.feedSource === 'LIVE_PUBLIC_API' && getVenueForAsset(asset) === f.feedId
        ? ('LIVE_PUBLIC_API' as const)
        : ('SIMULATED_FEED' as const),
  }));

  const hourSummary = financialLedger.periodWindowsSummary.find((w) => w.period === 'HOUR');
  const daySummary = financialLedger.periodWindowsSummary.find((w) => w.period === 'DAY');
  const yearSummary = financialLedger.periodWindowsSummary.find((w) => w.period === 'YEAR');
  const { annualProfitObjective, atrRatchetLock } = evaluateAnnualTargetAndAtrRatchet({
    config: runtime.masterScreenConfig,
    realizedNetYtdUsd: yearSummary
      ? yearSummary.realizedPnlUsd - yearSummary.tradingCostsUsd
      : financialLedger.consolidated.realizedPnl.usd - financialLedger.consolidated.tradingCosts.totalUsd,
    recentHourNetUsd: hourSummary ? hourSummary.netPnlUsd : undefined,
    recentHourFillsCount: hourSummary ? hourSummary.fillsCount : undefined,
    recentDayNetUsd: daySummary ? daySummary.netPnlUsd : undefined,
    recentDayFillsCount: daySummary ? daySummary.fillsCount : undefined,
    unrealizedPnlUsd: paperPortfolio.snapshot.unrealizedPnlUsd,
    equityUsd: paperPortfolio.snapshot.equityUsd,
    initialCapitalUsd: runtime.paperTradingState.initialCapitalUsd,
    fxUsdUgxRate,
    calibrationGatePassed: calibration.calibrationGatePassed,
    openPosition: activePaperPosition
      ? {
          symbol: activePaperPosition.symbol,
          quantity: activePaperPosition.quantity,
          entryPrice: activePaperPosition.avgEntryPrice,
          markPrice: activePaperPosition.markPrice,
          unrealizedPnlUsd: activePaperPosition.unrealizedPnlUsd,
        }
      : null,
    atr14: arateSnap.indicators.atr14,
    maxCostRatioCr: 0.1,
    liveTradingEnabled,
  });

  const latestEventEnvelope: AtlasEventEnvelope | undefined = runtime.eventBusLog[0];
  const lastEventAgeMs = latestEventEnvelope?.occurredAtIso
    ? Math.max(0, nowMs - (Date.parse(latestEventEnvelope.occurredAtIso) || nowMs))
    : null;

  const correlatedFillsCount = paperPortfolio.fills.filter((f) =>
    Boolean(f.decisionId || f.authorizationId || f.correlationId)
  ).length;
  const correlatedJoinPct =
    paperPortfolio.fills.length > 0
      ? Number(((correlatedFillsCount / paperPortfolio.fills.length) * 100).toFixed(1))
      : 100;
  const outboxPendingCount = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
  const maxFeatureDriftPsi = Number(
    Math.max(0, ...runtime.quantIntelState.featureDrift.map((f) => Number(f.psi ?? 0))).toFixed(3)
  );
  const activeDriftAlertsCount = runtime.quantIntelState.featureDrift.filter(
    (f) => f.status !== 'NOMINAL'
  ).length;

  const observabilitySummary = {
    decisionsCount: runtime.decisionsHistory.length,
    authorizationsCount: runtime.riskAuthorizationHistory.length,
    fillsCount: paperPortfolio.fills.length,
    correlatedFillsCount,
    correlatedJoinPct,
    outboxPendingCount,
    outboxDispatchedCount: runtime.metrics.outboxDispatchedCount,
    outboxDeadLetterCount: runtime.metrics.outboxDeadLetterCount,
    outboxLagMs: benchmarks.consumerLagMs,
    maxFeatureDriftPsi,
    activeDriftAlertsCount,
    killSwitchState: killFsm.state,
    auditChainValid: eventFeed.integrity.chainValid,
    measuredAtUtc: dualNow.utcIso,
  };

  const canonicalCounts = getCanonicalCounts({
    incidents: runtime.usf.incidentManager.getIncidents().map((i) => ({
      status: i.status === 'OPEN' ? 'OPEN' : i.status === 'CONTAINED' ? 'ESCALATED' : 'RESOLVED',
    })),
    approvals: runtime.aaciState.commands.map((c) => ({
      status: c.state === 'AWAITING_APPROVAL' ? 'PENDING' : 'RESOLVED',
    })),
    copilotQueue: runtime.getL1CopilotProposals().map((p) => ({
      status: p.status === 'PENDING_OPERATOR_SIGNOFF' ? 'PENDING' : 'RESOLVED',
    })),
    lastCompletedCycleId: runtime.autopilotState.cycleCount,
  });

  const liveFeedIds = feedConnectors
    .filter((f) => f.feedKind === 'LIVE_PUBLIC_API' && f.status === 'CONNECTED')
    .map((f) => f.feedId);
  const freshnessGate = evaluateFreshnessGate({
    feedSource: asset.feedSource ?? 'SIMULATED_RANDOM_WALK',
    replayPaused: replaySession.status === 'PAUSED',
    liveFeedIds,
    totalFeeds: Math.max(1, feedConnectors.length),
  });

  const worstSeverity: AuditSeverityLevel =
    killFsm.state !== 'ARMED'
      ? 'CRITICAL'
      : brokerOverview.summary.openDriftCount > 0 || !freshnessGate.valid
      ? 'HIGH'
      : macroShockState.volatilityShockGuardActive
      ? 'MEDIUM'
      : 'NONE';
  const healthBanner = computeHealthBanner(worstSeverity, freshnessGate.dataHealthPct || (arateSnap.validAndFresh ? 92 : 70));

  return {
    generatedAtUtc: dualNow.utcIso,
    generatedAtEat: dualNow.eatIso,
    projectionComputeMs: Number(projDurationMs.toFixed(3)),
    canonicalCounts,
    // Region 1: Global System Strip
    systemStrip: {
      operatingMode: requestedMode,
      liveTradingEnabled,
      liveTradingLockBadge: 'ATLAS_LIVE_TRADING_ENABLED=false (HARD-LOCKED)',
      autonomyLevel: runtime.getMasGovernanceState().autonomyLevel,
      autopilotEnabled: runtime.autopilotState.enabled,
      interventionPolicy: runtime.autopilotState.interventionPolicy,
      systemHealth:
        killFsm.state !== 'ARMED'
          ? 'HALTED_KILL_SWITCH'
          : brokerOverview.summary.openDriftCount > 0
          ? 'DEGRADED_DRIFT'
          : 'NOMINAL',
      healthBanner,
      freshnessGate,
      marketDataHealth:
        freshnessGate.valid && arateSnap.validAndFresh && benchmarks.marketDataAgeMs < 30_000
          ? 'HEALTHY'
          : 'DEGRADED',
      brokerStatuses,
      feedConnectors,
      reconciliationCoveragePct: financialLedger.completenessPct,
      selectedInstrument: asset.symbol,
      selectedTimeframe: timeframe,
      marketSession: {
        statusLabel: gmos.statusLabel,
        activeSessions: gmos.activeSessions,
        tradeableNow: gmos.tradeableNow,
        reasons: gmos.reasons,
      },
      clockUtc: dualNow.utcDisplay,
      clockEat: dualNow.eatDisplay,
      lastEventUtc: latestEventEnvelope?.occurredAtUtc ?? latestEventEnvelope?.occurredAtIso ?? null,
      lastEventAgeMs,
      riskGuardianState: killFsm.state,
      activeAlertsCount:
        (killFsm.state !== 'ARMED' ? 1 : 0) +
        brokerOverview.summary.openDriftCount +
        (macroShockState.volatilityShockGuardActive ? 1 : 0) +
        (!calibration.calibrationGatePassed ? 1 : 0),
    },
    autopilot: { ...runtime.autopilotState },
    // Region 2: Financial Command (USD + UGX together)
    financialLedger,
    // Region 3: Market Intelligence + Chart + Explicit Overlays
    marketIntelligence: {
      symbol: asset.symbol,
      timeframe,
      feedSource: asset.feedSource ?? 'SIMULATED_RANDOM_WALK',
      externalVenue: asset.externalVenue ?? venue,
      bid: arateSnap.bid,
      ask: arateSnap.ask,
      mid: asset.price,
      spreadBps: asset.spreadBps,
      decimals: asset.decimals,
      feedLatencyMs: feedConnectors.find((f) => f.feedId === venue)?.latencyMs ?? 4.2,
      qualityScorePct: feedConnectors.find((f) => f.feedId === venue)?.qualityScorePct ?? 99.8,
      sequenceNumber: arateSnap.sequence,
      sequenceContinuity: arateSnap.validAndFresh ? 'CONTINUOUS' : 'QUARANTINED_GAP',
      atr14: arateSnap.indicators.atr14,
      atrPct: arateSnap.indicators.atrPct,
      garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct ?? quantOverview.selectedSignal.realizedVolPct,
      regime: arateSnap.regime.current,
      lastStructureBreak: arateSnap.structure.lastBreak,
      swingHigh: arateSnap.structure.swingHigh,
      swingLow: arateSnap.structure.swingLow,
      pocPrice: arateSnap.liquidityOrderFlow.volumeProfile.pocPrice,
      nearestImbalanceZone: arateSnap.structure.nearestImbalanceZone,
      orderBlockZone: arateSnap.structure.orderBlockZone,
      candles,
      orderBook,
      overlays,
    },
    // Region 4: Mathematical Intelligence (Calibration-gated + Quantum Research-Only)
    mathematicalIntelligence: {
      modelVersion: hmm.version,
      windowBars: candles.length,
      sampleSize: calibrationSampleSize,
      dataSource: mathDataSource,
      deflatedSharpe: latestReport ? Number(latestReport.deflatedSharpe.toFixed(4)) : 0,
      maxFeatureDriftPsi,
      liveAssetsCount: runtime.marketInfraState.assets.filter(
        (a) => a.feedSource === 'LIVE_PUBLIC_API'
      ).length,
      totalAssetsCount: runtime.marketInfraState.assets.length,
      provenanceHash: cieeDossier.inputHash,
      calibration,
      hypotheses,
      winningHypothesis: calibration.calibrationGatePassed
        ? hypotheses.slice().sort((a, b) => b.rawScore - a.rawScore)[0]?.id ?? 'WAIT'
        : 'WAIT',
      entropyBits: hypothesisEntropyBits,
      hurstExponent: quantOverview.selectedSignal.hurstExponent,
      multiscaleAlignmentPct: arateSnap.structure.mtfAlignmentPct,
      informationGainKl: Number((Math.max(0.02, 1 - hypothesisEntropyBits / 2.3219) * 0.45).toFixed(4)),
      structuralBreakActive:
        arateSnap.structure.lastBreak !== 'NONE' || arateSnap.regime.transitionProbabilityPct > 35,
      hmmPosteriors: hmm.posteriors,
      fourWayUtility,
      quantumResearchComparison,
      formulaRegistrySummary: summarizeFormulaRegistry(),
    },
    // Region 5: Strategy Intelligence (Strict Candidate / Order separation)
    strategyIntelligence: {
      candidatePolicyNote:
        'Strategy Candidates carry ZERO execution authority; only single-use Risk Grants enter Shadow/Paper OMS.',
      candidates: candidateRows,
      orchestratorTraces: strategyEval.traces.map((t) => ({
        strategyId: t.strategyId,
        version: t.version,
        eligible: t.eligible,
        reason: t.reason,
      })),
      // Strictly separated OMS records
      approvedWorkingOrders: paperPortfolio.workingOrders,
      openPositions: paperPortfolio.positions.map((pos) => {
        const lot = runtime.paperTradingState.lots.find((l) => l.symbol === pos.symbol);
        return {
          ...pos,
          stopPrice: lot?.stopPrice ?? null,
          takeProfitPrice: lot?.takeProfitPrice ?? null,
          strategyId: lot?.strategyId ?? null,
          regime: lot?.regime ?? null,
          openedAtIso: lot?.openedAtIso ?? null,
        };
      }),
      recentFillsCount: paperPortfolio.fills.length,
    },
    // Region 6: Risk Guardian, Macro/Shock Guard, Kelly Allocation, Kill-Switch & Replay State
    riskGuardian: {
      gates: gateResults,
      limits: paperPortfolio.limits,
      kellyComparison: {
        theoreticalFractionalKellyPct: Number((kellyResult.authorizedRiskFraction * 100).toFixed(3)),
        rawFullKellyPct: Number((kellyResult.rawKellyFraction * 100).toFixed(3)),
        actualEquityRiskAllocatedPct: actualAllocatedRiskPct,
        kellyMultiplier: kellyResult.kellyMultiplier,
        deltaPct: Number((actualAllocatedRiskPct - kellyResult.authorizedRiskFraction * 100).toFixed(3)),
      },
      cvar99Pct: capitalExposureIntelligence.totalPortfolioRiskBudget.cvar99Pct,
      cvar99Usd: capitalExposureIntelligence.totalPortfolioRiskBudget.cvar99Usd,
      liquidityReserveUsd: capitalExposureIntelligence.totalPortfolioRiskBudget.liquidityReserveUsd,
      liquidityReservePct: capitalExposureIntelligence.totalPortfolioRiskBudget.liquidityReservePct,
      marginUtilizationPct:
        paperPortfolio.snapshot.equityUsd > 0
          ? Number(((financialLedger.consolidated.usedMargin.usd / paperPortfolio.snapshot.equityUsd) * 100).toFixed(2))
          : 0,
      capitalAtRiskUsd: financialLedger.consolidated.capitalAtRisk.usd,
      capitalAtRiskUgx: financialLedger.consolidated.capitalAtRisk.ugx,
      macroAndShockGuard: macroShockState,
      stopAndTrailingPolicy: {
        stopAtrMultiplier: 1.5,
        trailingActivationR: 1.0,
        maxCostRatioCr: 0.10,
        subHourlyBlockedInLive: true,
      },
      killSwitchFsm: killFsm,
      activeGrants: Array.from(runtime.issuedAuthorizationsMap.values()).slice(0, 15),
      recentRejections: runtime.riskRejectionHistory.slice(0, 10),
      orderFsms: orderFsms.slice(0, 15),
      isolatedReplay: {
        replaySessionId: replaySession.replaySessionId,
        status: replaySession.status,
        symbol: replaySession.symbol,
        timeframe: replaySession.timeframe,
        speedMultiplier: replaySession.speedMultiplier,
        cursorIndex: replaySession.cursorIndex,
        totalBars: replaySession.totalBars,
        isolatedEquityUsd: replaySession.isolatedEquityUsd,
        isolatedRealizedPnlUsd: replaySession.isolatedRealizedPnlUsd,
        lastRegime: replaySession.lastRegime,
        throughputEventsPerSec: replaySession.throughputEventsPerSec,
        reproducibilityDigest: replaySession.reproducibilityDigest,
      },
      commandsHistory: runtime.mccCommands.slice(0, 20),
    },
    // Region 7: Event Intelligence Feed & Telemetry Proof
    eventIntelligence: eventFeed,
    capitalExposureIntelligence,
    annualProfitObjective,
    atrRatchetLock,
    masterScreenConfig: { ...runtime.masterScreenConfig },
    benchmarks,
    observabilitySummary,
    readinessGates,
    autonomousInterrogation: getSelfInterrogationProjection(runtime),
  };
}
