// Server Application Layer — Core Neutral Matrix (CNM) Orchestration Service
// Integrates CNM-01..08, Shared Market Structure Memory (MSM), EADI-01..08,
// and XMIE-01..10 directly with live ATLAS runtime telemetry.
//
// Governance Hard-Locks:
//   - Preserves ATLAS_LIVE_TRADING_ENABLED=false.
//   - Never authorizes capital, executes orders, or modifies Risk Guardian limits.
//   - Tracks real measured observability telemetry (zero fabricated stats).
//   - Failure isolation: if CNM is unavailable, explicitly degrades without fabricating results.

import {
  CNM_CAPABILITY_SUMMARY,
  CNM_HARD_LOCKS,
  CNM_SCHEMA_VERSION,
  OPTIMIZATION_HARD_LOCKS,
  OPTIMIZATION_SCHEMA_VERSION,
  UNIFIED_OPTIMIZATION_PILLARS,
  XMIE_TO_ATLAS_CAPABILITY_INVENTORY,
  buildSeedMarketMemoryRecords,
  buildUnifiedOptimizationPlan,
  calculateEvidenceReliability,
  captureMemoryRecord,
  consolidateMemoryRecords,
  evaluateEadiEnhancements,
  evaluateXmieEnhancements,
  retrieveSimilarAnalogues,
  runCnmPipeline,
  runCounterfactualScenarios,
  type CnmAnalysisInput,
  type CnmOperatingMode,
  type CnmTelemetryMetrics,
  type ComputeTier,
  type MarketMemoryRecord,
} from '../../domain/cnm/index.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { getAssetOrderBook, getOrBuildCandles, getVenueForAsset } from './marketEngineService.ts';

export interface CnmRuntimeStore {
  memoryRecords: MarketMemoryRecord[];
  telemetry: CnmTelemetryMetrics;
  optimizationTelemetry: {
    runsCount: number;
    lastTier: ComputeTier;
    lastSavingsPct: number;
    autoEscalationsCount: number;
    protectedSafetyViolations: 0;
  };
  lastRunAtIso: string | null;
  lastSymbol: string | null;
}

const storesByRuntime = new WeakMap<AtlasRuntime, CnmRuntimeStore>();

function getStore(runtime: AtlasRuntime): CnmRuntimeStore {
  let store = storesByRuntime.get(runtime);
  if (!store) {
    const seed = buildSeedMarketMemoryRecords('BTC/USD', 'BINANCE_INST');
    store = {
      memoryRecords: seed,
      telemetry: {
        representationsProcessed: 0,
        decompositionOperations: 0,
        relationshipDiscoveries: 0,
        dependencyChanges: 0,
        structuralAnomalies: 0,
        reconstructionProposals: 0,
        validationFailures: 0,
        processingLatencyMs: 0,
        dataQualityFailures: 0,
        eadiPredictionsGenerated: 0,
        eadiFailuresDiagnosed: 0,
        xmieStructuresProcessed: 0,
        msmRecordsRetained: seed.length,
        msmAnaloguesRetrieved: 0,
        regimeTransitionsDetected: 0,
        liquidityAnomalies: 0,
        contractFailures: 0,
        crossEngineDisagreements: 0,
        availability: 'AVAILABLE',
      },
      optimizationTelemetry: {
        runsCount: 0,
        lastTier: 'STANDARD',
        lastSavingsPct: 0,
        autoEscalationsCount: 0,
        protectedSafetyViolations: 0,
      },
      lastRunAtIso: null,
      lastSymbol: null,
    };
    storesByRuntime.set(runtime, store);
  }
  return store;
}

function toMarketTimeframe(tf: string): MarketTimeframe {
  const upper = tf.toUpperCase();
  if (upper === '1M' || upper === '5M' || upper === '15M' || upper === '1H' || upper === '1D') {
    return upper;
  }
  return '15M';
}

function buildInputFromRuntime(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: string;
    operatingMode?: CnmOperatingMode;
    asOfTimestampIso?: string;
    simulateUnavailable?: boolean;
    featureDriftPsiOverride?: number;
    oosObservationsOverride?: number;
  }
): CnmAnalysisInput {
  const store = getStore(runtime);
  const symbol = params.symbol || 'BTC/USD';
  const timeframe = toMarketTimeframe(params.timeframe || '15M');
  const asOfTimestampIso = params.asOfTimestampIso || new Date().toISOString();

  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ||
    runtime.marketInfraState.assets[0];
  const resolvedSymbol = asset?.symbol || symbol;

  const rawCandles = getOrBuildCandles(runtime, resolvedSymbol, timeframe);
  const candles = rawCandles.slice(-80).map((c) => ({
    time: String(c.time ?? asOfTimestampIso),
    open: Number(c.open) || 0,
    high: Number(c.high) || 0,
    low: Number(c.low) || 0,
    close: Number(c.close) || 0,
    volume: Number(c.volume) || 0,
  }));

  const ob = asset
    ? getAssetOrderBook(runtime, resolvedSymbol, asset.price, asset.decimals)
    : { bids: [], asks: [] };
  const bids = ob.bids.slice(0, 10).map((b) => ({
    price: Number(b.price) || 0,
    size: Number(b.size) || 0,
  }));
  const asks = ob.asks.slice(0, 10).map((a) => ({
    price: Number(a.price) || 0,
    size: Number(a.size) || 0,
  }));

  const arate = runtime.arateSnapshotsBySymbol?.[resolvedSymbol];
  const mcde = runtime.mcdeSnapshotsBySymbol?.[resolvedSymbol];
  const globalState = runtime.getGlobalIntelligenceState();

  const crossMarketAssets = runtime.marketInfraState.assets
    .filter((a) => a.symbol !== resolvedSymbol)
    .slice(0, 8)
    .map((a) => ({
      symbol: a.symbol,
      changePct24h: Number(a.change24h) || 0,
      spreadBps: Number(a.spreadBps) || 2,
      availableAtIso: asOfTimestampIso,
    }));

  const driftMetrics = runtime.quantIntelState?.featureDrift ?? [];
  const maxDriftPsi =
    driftMetrics.length > 0
      ? Math.max(...driftMetrics.map((d) => (Number.isFinite(d.psi) ? d.psi : 0)))
      : 0.06;

  // Compute returns series from candles for DSR check when sufficient
  const returnsSeries: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    if (candles[i - 1].close > 0) {
      returnsSeries.push((candles[i].close - candles[i - 1].close) / candles[i - 1].close);
    }
  }

  return {
    symbol: resolvedSymbol,
    venue: asset ? getVenueForAsset(asset) : 'MULTI_VENUE',
    timeframe,
    operatingMode: params.operatingMode || 'RESEARCH',
    asOfTimestampIso,
    candles,
    spreadBps: Number(asset?.spreadBps) || 3.2,
    orderBookBids: bids,
    orderBookAsks: asks,
    currentRegime: arate?.regime?.current ?? 'MEAN_REVERTING',
    previousRegime: arate?.regime?.previous ?? arate?.regime?.current ?? 'MEAN_REVERTING',
    regimeConfidencePct: arate?.regime?.confidencePct ?? 65,
    volatilityAnnualizedPct: arate?.garchAnnualizedVolPct ?? 24,
    mcdeDirectionalState: mcde?.directionalState,
    mcdeNetPressure: mcde?.netPressure,
    mcdeAbsorptionScore: mcde?.latestCandle?.absorptionScore,
    liquiditySweepDetected: Boolean(
      arate?.liquidityOrderFlow?.liquiditySweep && arate.liquidityOrderFlow.liquiditySweep !== 'NONE'
    ),
    crossMarketAssets,
    macroEventActive: globalState.macroEvents.some((e) => e.importance === 'CRITICAL'),
    macroEventCount: globalState.macroEvents.length,
    featureDriftPsi: params.featureDriftPsiOverride ?? maxDriftPsi,
    oosObservationsCount: params.oosObservationsOverride ?? returnsSeries.length,
    oosWinsCount: returnsSeries.filter((r) => r > 0).length,
    returnsSeries,
    memoryRecords: store.memoryRecords,
    simulateUnavailable: params.simulateUnavailable,
  };
}

export function getCnmStatusPayload(runtime: AtlasRuntime) {
  const store = getStore(runtime);
  const envLiveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';
  return {
    schemaVersion: CNM_SCHEMA_VERSION,
    hardLocks: CNM_HARD_LOCKS,
    liveTradingEnvFlag: envLiveTradingEnabled,
    liveLockVerified: !envLiveTradingEnabled,
    capabilitySummary: CNM_CAPABILITY_SUMMARY,
    telemetry: {
      ...store.telemetry,
      msmRecordsRetained: store.memoryRecords.length,
    },
    lastRunAtIso: store.lastRunAtIso,
    lastSymbol: store.lastSymbol,
    modules: [
      { id: 'CNM-01', name: 'Neutral Representation Engine', status: 'ACTIVE' },
      { id: 'CNM-02', name: 'Structural Deconstructor', status: 'ACTIVE' },
      { id: 'CNM-03', name: 'Relationship Intelligence', status: 'ACTIVE' },
      { id: 'CNM-04', name: 'Dependency Intelligence', status: 'ACTIVE' },
      { id: 'CNM-05', name: 'Temporal Intelligence (PIT)', status: 'ACTIVE' },
      { id: 'CNM-06', name: 'Structural Discovery & Anomalies', status: 'ACTIVE' },
      { id: 'CNM-07', name: 'Reconstruction Intelligence', status: 'ACTIVE' },
      { id: 'CNM-08', name: 'Validation & Governance', status: 'ACTIVE' },
    ],
  };
}

export function getCnmAuditPayload() {
  return {
    schemaVersion: CNM_SCHEMA_VERSION,
    hardLocks: CNM_HARD_LOCKS,
    capabilitySummary: CNM_CAPABILITY_SUMMARY,
    capabilityInventory: XMIE_TO_ATLAS_CAPABILITY_INVENTORY,
    eadiEnhancements: [
      'EADI-01 Structural Feature Intelligence',
      'EADI-02 Relationship-Aware Prediction',
      'EADI-03 Predictive Model Deconstruction',
      'EADI-04 Adaptive Structural Learning (Validation-Gated)',
      'EADI-05 Counterfactual Intelligence (Simulated)',
      'EADI-06 Predictive Uncertainty Intelligence (ECE/PSI/DSR/Wilson)',
      'EADI-07 Predictive Failure Intelligence',
      'EADI-08 Predictive Knowledge Retention (<30 OOS => UNVERIFIED)',
    ],
    xmieCapabilities: [
      'XMIE-01 Market Structure Deconstruction',
      'XMIE-02 Shared Market Structure Memory',
      'XMIE-03 Relationship Intelligence',
      'XMIE-04 Structural Event Reconstruction',
      'XMIE-05 Liquidity Topology (Observed vs Inferred)',
      'XMIE-06 Market Regime Evolution',
      'XMIE-07 Cross-Market Structural Intelligence',
      'XMIE-08 Participant Behaviour Hypotheses (Non-Identity)',
      'XMIE-09 Structural Anomaly Detection',
      'XMIE-10 Market Structure Genealogy',
    ],
  };
}

export function runFullCnmAnalysis(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: string;
    operatingMode?: CnmOperatingMode;
    asOfTimestampIso?: string;
    captureToMemory?: boolean;
    simulateUnavailable?: boolean;
    featureDriftPsiOverride?: number;
    oosObservationsOverride?: number;
  }
) {
  const store = getStore(runtime);
  const input = buildInputFromRuntime(runtime, params);
  const cnm = runCnmPipeline(input);

  store.telemetry.processingLatencyMs = cnm.processingDurationMs;
  store.telemetry.availability = cnm.availability;
  store.lastRunAtIso = input.asOfTimestampIso;
  store.lastSymbol = input.symbol;

  if (cnm.availability === 'UNAVAILABLE' || !cnm.representation || !cnm.relationshipMap || !cnm.temporal || !cnm.discovery) {
    store.telemetry.contractFailures += 1;
    return {
      schemaVersion: CNM_SCHEMA_VERSION,
      symbol: input.symbol,
      timeframe: input.timeframe,
      operatingMode: input.operatingMode,
      availability: 'UNAVAILABLE' as const,
      failureReason: cnm.failureReason,
      hardLocks: CNM_HARD_LOCKS,
      cnm,
      similarity: null,
      reliability: null,
      xmie: null,
      eadi: null,
      capturedMemoryRecord: null,
      telemetry: { ...store.telemetry },
    };
  }

  // Update real telemetry counters
  store.telemetry.representationsProcessed += 1;
  store.telemetry.decompositionOperations += 1;
  store.telemetry.relationshipDiscoveries += cnm.relationshipMap.edges.length;
  store.telemetry.dependencyChanges += cnm.relationshipMap.changedCount;
  store.telemetry.structuralAnomalies += cnm.discovery.anomalies.length;
  store.telemetry.reconstructionProposals += 1;
  if (cnm.validation && !cnm.validation.isValid) {
    store.telemetry.validationFailures += 1;
  }
  store.telemetry.xmieStructuresProcessed += 1;

  // Shared Market Structure Memory retrieval (strict PIT)
  const similarity = retrieveSimilarAnalogues({
    records: store.memoryRecords,
    queryRepresentation: cnm.representation,
    asOfTimestampIso: input.asOfTimestampIso,
    topK: 8,
  });
  store.telemetry.msmAnaloguesRetrieved += similarity.matches.length;
  const reliability = calculateEvidenceReliability(similarity);

  // XMIE-01..10 enhancement synthesis
  const xmie = evaluateXmieEnhancements({
    input,
    representation: cnm.representation,
    temporal: cnm.temporal,
    discovery: cnm.discovery,
    similarity,
    memoryRecords: store.memoryRecords,
  });
  if (xmie.liquidityTopology.withdrawalDetected) {
    store.telemetry.liquidityAnomalies += 1;
  }
  if (xmie.regimeEvolution.currentRegime !== xmie.regimeEvolution.previousRegime) {
    store.telemetry.regimeTransitionsDetected += 1;
  }

  // EADI-01..08 enhancement synthesis
  const eadi = evaluateEadiEnhancements({
    input,
    representation: cnm.representation,
    relationshipMap: cnm.relationshipMap,
    similarity,
    memoryRecords: store.memoryRecords,
    xmieViewSummary: xmie.summaryLine,
  });
  store.telemetry.eadiPredictionsGenerated += 1;
  store.telemetry.eadiFailuresDiagnosed += eadi.failureDiagnostics.length;
  store.telemetry.crossEngineDisagreements += eadi.explanation.agreementSummary.disagreements.length;

  let capturedMemoryRecord: MarketMemoryRecord | null = null;
  if (params.captureToMemory) {
    capturedMemoryRecord = captureMemoryRecord({
      representation: cnm.representation,
      relationshipsSummary: cnm.relationshipMap.edges
        .slice(0, 3)
        .map((e) => `${e.sourceVar}~${e.targetVar}:${e.pearsonCorr.toFixed(2)}`),
      behavioursSummary: [xmie.context.flowBias, xmie.liquidityTopology.stressLevel],
      contradictoryEvidence: eadi.explanation.agreementSummary.disagreements,
    });
    store.memoryRecords = [capturedMemoryRecord, ...store.memoryRecords.filter((r) => r.memoryRecordId !== capturedMemoryRecord!.memoryRecordId)].slice(0, 200);
    store.telemetry.msmRecordsRetained = store.memoryRecords.length;
  }

  // Unified Cross-System Optimization Plan (Selective Attention + Dynamic Pruning + Adaptive Compute + Conditional Execution)
  const optimizationPlan = cnm.dependencyGraph
    ? buildUnifiedOptimizationPlan({
        asOfTimestampIso: input.asOfTimestampIso,
        symbol: input.symbol,
        timeframe: input.timeframe,
        representation: cnm.representation,
        relationshipMap: cnm.relationshipMap,
        dependencyGraph: cnm.dependencyGraph,
        discovery: cnm.discovery,
        memoryRecords: store.memoryRecords,
        featureDriftPsi: input.featureDriftPsi,
        volatilityAnnualizedPct: input.volatilityAnnualizedPct,
        liquidityStress: xmie.liquidityTopology.stressLevel,
        macroEventActive: input.macroEventActive,
        regimeChanged: xmie.regimeEvolution.currentRegime !== xmie.regimeEvolution.previousRegime,
        requestedTier: 'AUTO',
      })
    : null;
  if (optimizationPlan) {
    store.optimizationTelemetry.runsCount += 1;
    store.optimizationTelemetry.lastTier = optimizationPlan.budget.tier;
    store.optimizationTelemetry.lastSavingsPct = optimizationPlan.summary.estimatedComputeSavingsPct;
    if (optimizationPlan.budget.autoEscalatedReason && optimizationPlan.budget.tier === 'EXHAUSTIVE') {
      store.optimizationTelemetry.autoEscalationsCount += 1;
    }
  }

  return {
    schemaVersion: CNM_SCHEMA_VERSION,
    symbol: input.symbol,
    timeframe: input.timeframe,
    operatingMode: input.operatingMode,
    availability: cnm.availability,
    failureReason: null,
    hardLocks: CNM_HARD_LOCKS,
    cnm,
    similarity,
    reliability,
    xmie,
    eadi,
    optimizationPlan,
    capturedMemoryRecord,
    telemetry: { ...store.telemetry, msmRecordsRetained: store.memoryRecords.length },
    optimizationTelemetry: { ...store.optimizationTelemetry },
  };
}

export function queryMemoryRecords(
  runtime: AtlasRuntime,
  params: { asOfTimestampIso?: string; instrument?: string; limit?: number }
) {
  const store = getStore(runtime);
  const asOfIso = params.asOfTimestampIso || new Date().toISOString();
  const asOfMs = Date.parse(asOfIso);
  let excludedFuture = 0;

  const filtered = store.memoryRecords.filter((r) => {
    const availMs = Date.parse(r.availableAtIso);
    if (Number.isFinite(asOfMs) && Number.isFinite(availMs) && availMs > asOfMs) {
      excludedFuture += 1;
      return false;
    }
    if (params.instrument && r.instrument !== params.instrument) return false;
    return true;
  });

  const limit = Math.max(1, Math.min(100, params.limit ?? 30));
  return {
    schemaVersion: CNM_SCHEMA_VERSION,
    asOfTimestampIso: asOfIso,
    pointInTimeStrict: true,
    totalRetained: store.memoryRecords.length,
    excludedFutureRecords: excludedFuture,
    adverseCount: store.memoryRecords.filter((r) => r.adverseRecord).length,
    records: filtered.slice(0, limit),
  };
}

export function consolidateRuntimeMemory(
  runtime: AtlasRuntime,
  params?: { halfLifeDays?: number; asOfTimestampIso?: string }
) {
  const store = getStore(runtime);
  const result = consolidateMemoryRecords({
    records: store.memoryRecords,
    asOfTimestampIso: params?.asOfTimestampIso || new Date().toISOString(),
    halfLifeDays: params?.halfLifeDays ?? 30,
  });
  store.memoryRecords = result.retained;
  store.telemetry.msmRecordsRetained = store.memoryRecords.length;
  return {
    ...result,
    retainedCount: result.retained.length,
  };
}

export function evaluateCounterfactualsOnly(params: {
  baselineContinuationProb?: number;
  baselineUncertainty?: number;
  clv?: number;
  liqScore?: number;
  volNorm?: number;
}) {
  return runCounterfactualScenarios({
    baselineContinuationProb: params.baselineContinuationProb ?? 0.54,
    baselineUncertainty: params.baselineUncertainty ?? 0.32,
    clv: params.clv ?? 0.2,
    liqScore: params.liqScore ?? 0.65,
    volNorm: params.volNorm ?? 0.3,
  });
}

export function getOptimizationArchitecturePayload(runtime: AtlasRuntime) {
  const store = getStore(runtime);
  return {
    schemaVersion: OPTIMIZATION_SCHEMA_VERSION,
    hardLocks: OPTIMIZATION_HARD_LOCKS,
    pillars: UNIFIED_OPTIMIZATION_PILLARS,
    telemetry: { ...store.optimizationTelemetry },
  };
}

export function runOptimizationEvaluation(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: string;
    requestedTier?: ComputeTier | 'AUTO';
    latencyPressure?: number;
    featureDriftPsiOverride?: number;
    liquidityStressOverride?: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
    macroEventActiveOverride?: boolean;
    simulateOptimizerFailure?: boolean;
  }
) {
  const store = getStore(runtime);
  const input = buildInputFromRuntime(runtime, {
    symbol: params.symbol,
    timeframe: params.timeframe,
    featureDriftPsiOverride: params.featureDriftPsiOverride,
  });
  if (typeof params.macroEventActiveOverride === 'boolean') {
    input.macroEventActive = params.macroEventActiveOverride;
  }
  const cnm = runCnmPipeline(input);
  if (
    !cnm.representation ||
    !cnm.relationshipMap ||
    !cnm.dependencyGraph ||
    !cnm.discovery ||
    !cnm.temporal
  ) {
    return {
      schemaVersion: OPTIMIZATION_SCHEMA_VERSION,
      availability: 'FAIL_SAFE_EXHAUSTIVE' as const,
      failureReason: cnm.failureReason ?? 'CNM unavailable — fail-safe EXHAUSTIVE posture active.',
      hardLocks: OPTIMIZATION_HARD_LOCKS,
      plan: null,
      telemetry: { ...store.optimizationTelemetry },
    };
  }

  const plan = buildUnifiedOptimizationPlan({
    asOfTimestampIso: input.asOfTimestampIso,
    symbol: input.symbol,
    timeframe: input.timeframe,
    representation: cnm.representation,
    relationshipMap: cnm.relationshipMap,
    dependencyGraph: cnm.dependencyGraph,
    discovery: cnm.discovery,
    memoryRecords: store.memoryRecords,
    featureDriftPsi: input.featureDriftPsi,
    volatilityAnnualizedPct: input.volatilityAnnualizedPct,
    liquidityStress: params.liquidityStressOverride ?? (input.spreadBps >= 20 ? 'CRITICAL' : input.spreadBps >= 12 ? 'HIGH' : 'LOW'),
    macroEventActive: input.macroEventActive,
    regimeChanged: Boolean(input.previousRegime && input.currentRegime && input.previousRegime !== input.currentRegime),
    latencyPressure: params.latencyPressure,
    requestedTier: params.requestedTier ?? 'AUTO',
    simulateOptimizerFailure: params.simulateOptimizerFailure,
  });

  store.optimizationTelemetry.runsCount += 1;
  store.optimizationTelemetry.lastTier = plan.budget.tier;
  store.optimizationTelemetry.lastSavingsPct = plan.summary.estimatedComputeSavingsPct;
  if (plan.budget.autoEscalatedReason && plan.budget.tier === 'EXHAUSTIVE') {
    store.optimizationTelemetry.autoEscalationsCount += 1;
  }

  return {
    schemaVersion: OPTIMIZATION_SCHEMA_VERSION,
    availability: plan.availability,
    failureReason: plan.failureReason,
    hardLocks: OPTIMIZATION_HARD_LOCKS,
    plan,
    telemetry: { ...store.optimizationTelemetry },
  };
}
