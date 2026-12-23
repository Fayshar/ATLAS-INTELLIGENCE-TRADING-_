// Pure Domain Layer — Core Neutral Matrix (CNM) Eight Internal Modules (CNM-01..CNM-08)
// Strictly Zero I/O, Zero process.env, Zero Node/React/Express imports.
//
// Modules:
//   CNM-01: Neutral Representation Engine
//   CNM-02: Structural Deconstructor
//   CNM-03: Relationship Intelligence (distinguishes correlation from causation)
//   CNM-04: Dependency Intelligence (DFS cycle detection + propagation sensitivity)
//   CNM-05: Temporal Intelligence (strict point-in-time reconstruction, zero look-ahead)
//   CNM-06: Structural Discovery (recurring patterns, anomalies, redundancy)
//   CNM-07: Reconstruction Intelligence (never auto-modifies production models)
//   CNM-08: Validation & Governance (provenance, schema, PIT, hard-lock verification)

import { sha256Hex } from '../auditChain.ts';
import {
  CNM_HARD_LOCKS,
  CNM_SCHEMA_VERSION,
  CNM_SUBSYSTEM_ID,
  type CnmAnalysisInput,
  type CnmArtifactProvenance,
  type CnmDependencyNode,
  type CnmDimensionVector,
  type CnmEpistemicKind,
  type CnmRelationshipEdge,
  type DecompositionNode,
  type DecompositionResult,
  type DependencyGraph,
  type MarketMemoryRecord,
  type ReconstructionProposal,
  type RelationshipMap,
  type StructuralRepresentation,
  type StructuralValidationReport,
  type TemporalStateEntry,
  type TemporalStructure,
  type TemporalTransitionEvent,
  type ValidationIssue,
} from './cnmContracts.ts';

// ---------------------------------------------------------------------------
// Deterministic Mathematical Utilities (Pure)
// ---------------------------------------------------------------------------

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function clampRange(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10000) / 10000;
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function stdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  const variance = xs.reduce((acc, x) => acc + (x - m) ** 2, 0) / (xs.length - 1);
  return Math.sqrt(Math.max(0, variance));
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const x = xs.slice(0, n);
  const y = ys.slice(0, n);
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom < 1e-12) return 0;
  return round4(clampRange(num / denom, -1, 1));
}

function rankValues(xs: number[]): number[] {
  const indexed = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(xs.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

export function computeSpearmanRankCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  return computePearsonCorrelation(rankValues(xs.slice(0, n)), rankValues(ys.slice(0, n)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < n; i++) {
    const av = Number.isFinite(a[i]) ? a[i] : 0;
    const bv = Number.isFinite(b[i]) ? b[i] : 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-12) return 0;
  return round4(clamp01((dot / denom + 1) / 2));
}

export function euclideanDistance(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = (Number.isFinite(a[i]) ? a[i] : 0) - (Number.isFinite(b[i]) ? b[i] : 0);
    sum += d * d;
  }
  return round4(Math.sqrt(sum));
}

function makeProvenance(params: {
  prefix: string;
  sourceId: string;
  sourceTimestampIso: string;
  processingTimestampIso: string;
  historicalAvailabilityTimestampIso: string;
  instrument: string;
  venue: string;
  timeframe: string;
  epistemicKind: CnmEpistemicKind;
  featureLineage: string[];
  confidence: number;
  uncertainty: number;
  validationStatus?: CnmArtifactProvenance['validationStatus'];
  payloadForHash: unknown;
}): CnmArtifactProvenance {
  const hash = sha256Hex(JSON.stringify(params.payloadForHash));
  return {
    artifactId: `${params.prefix}-${hash.slice(0, 12).toUpperCase()}`,
    sourceId: params.sourceId,
    sourceTimestampIso: params.sourceTimestampIso,
    processingTimestampIso: params.processingTimestampIso,
    historicalAvailabilityTimestampIso: params.historicalAvailabilityTimestampIso,
    instrument: params.instrument,
    venue: params.venue,
    timeframe: params.timeframe,
    schemaVersion: CNM_SCHEMA_VERSION,
    structuralVersion: 'cnm-1.0',
    epistemicKind: params.epistemicKind,
    featureLineage: params.featureLineage,
    confidence: round4(clamp01(params.confidence)),
    uncertainty: round4(clamp01(params.uncertainty)),
    validationStatus: params.validationStatus ?? 'VALID',
    contentHash: hash,
  };
}

// ---------------------------------------------------------------------------
// CNM-01: Neutral Representation Engine
// ---------------------------------------------------------------------------

export function buildNeutralRepresentation(input: CnmAnalysisInput): StructuralRepresentation {
  const candles = input.candles.filter(
    (c) => Number.isFinite(c.close) && Number.isFinite(c.high) && Number.isFinite(c.low) && c.close > 0
  );
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles[candles.length - 2];
  const firstCandle = candles[0];

  const returns: number[] = [];
  const ranges: number[] = [];
  const volumes: number[] = [];
  const clvs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const range = Math.max(c.high - c.low, 1e-9);
    ranges.push(range / Math.max(c.close, 1e-9));
    volumes.push(Math.max(0, Number.isFinite(c.volume) ? c.volume : 0));
    clvs.push(((c.close - c.low) - (c.high - c.close)) / range);
    if (i > 0 && candles[i - 1].close > 0) {
      returns.push((c.close - candles[i - 1].close) / candles[i - 1].close);
    }
  }

  const periodReturnPct =
    firstCandle && lastCandle && firstCandle.close > 0
      ? ((lastCandle.close - firstCandle.close) / firstCandle.close) * 100
      : 0;
  const lastReturnPct =
    prevCandle && lastCandle && prevCandle.close > 0
      ? ((lastCandle.close - prevCandle.close) / prevCandle.close) * 100
      : 0;
  const realizedVolPct = stdDev(returns) * Math.sqrt(252) * 100;
  const avgRangePct = mean(ranges) * 100;
  const recentVolMean = mean(volumes.slice(-5));
  const baselineVolMean = Math.max(mean(volumes), 1e-9);
  const volumeRatio = recentVolMean / baselineVolMean;
  const avgClv = mean(clvs.slice(-5));

  const bidDepth = (input.orderBookBids ?? []).reduce((s, b) => s + Math.max(0, b.size), 0);
  const askDepth = (input.orderBookAsks ?? []).reduce((s, a) => s + Math.max(0, a.size), 0);
  const totalDepth = bidDepth + askDepth;
  const bookImbalance = totalDepth > 0 ? (bidDepth - askDepth) / totalDepth : 0;

  const spreadBps = Number.isFinite(input.spreadBps) ? Math.max(0, input.spreadBps) : 0;
  const liquidityScore = clamp01(1 - Math.min(spreadBps / 50, 0.85) + (totalDepth > 0 ? 0.1 : -0.15));
  const dataQualityPenalty = candles.length < 15 ? 0.35 : candles.length < 30 ? 0.15 : 0;
  const uncertainty = clamp01(0.15 + dataQualityPenalty + (input.featureDriftPsi ?? 0) * 0.4);
  const confidence = clamp01(1 - uncertainty);

  const crossAssets = (input.crossMarketAssets ?? []).filter(
    (a) => !a.availableAtIso || a.availableAtIso <= input.asOfTimestampIso
  );
  const crossMarketAvgChange = crossAssets.length > 0 ? mean(crossAssets.map((a) => a.changePct24h)) : 0;

  const dimensions: CnmDimensionVector[] = [
    {
      dimension: 'PRICE',
      epistemicKind: 'RAW_OBSERVATION',
      sourceRef: `candles:${input.symbol}:${input.timeframe}`,
      uncertainty: candles.length < 10 ? 0.45 : 0.08,
      values: {
        lastClose: lastCandle?.close ?? null,
        periodReturnPct: round4(periodReturnPct),
        lastReturnPct: round4(lastReturnPct),
        smcBias: input.smcBias ?? 'UNSPECIFIED',
        barCount: candles.length,
      },
    },
    {
      dimension: 'LIQUIDITY',
      epistemicKind: totalDepth > 0 ? 'RAW_OBSERVATION' : 'DERIVED_FEATURE',
      sourceRef: `orderbook:${input.venue}:${input.symbol}`,
      uncertainty: totalDepth > 0 ? 0.12 : 0.42,
      values: {
        spreadBps: round4(spreadBps),
        observedBidDepth: round4(bidDepth),
        observedAskDepth: round4(askDepth),
        orderBookImbalance: round4(bookImbalance),
        liquidityScore: round4(liquidityScore),
        hiddenLiquidityInferred: false,
      },
    },
    {
      dimension: 'ORDER_FLOW',
      epistemicKind: 'DERIVED_FEATURE',
      sourceRef: `mcde:${input.symbol}`,
      uncertainty: 0.24,
      values: {
        volumeRatio: round4(volumeRatio),
        avgClv5: round4(avgClv),
        mcdeDirectionalState: input.mcdeDirectionalState ?? 'UNAVAILABLE',
        mcdeNetPressure: round4(input.mcdeNetPressure ?? avgClv),
        absorptionScore: round4(input.mcdeAbsorptionScore ?? 0),
        sweepDetected: Boolean(input.liquiditySweepDetected),
      },
    },
    {
      dimension: 'VOLATILITY',
      epistemicKind: 'DERIVED_FEATURE',
      sourceRef: `vol:${input.symbol}`,
      uncertainty: 0.18,
      values: {
        realizedVolAnnualizedPct: round4(realizedVolPct),
        inputVolAnnualizedPct: round4(input.volatilityAnnualizedPct ?? realizedVolPct),
        avgBarRangePct: round4(avgRangePct),
        rangeToSpreadRatio: round4((avgRangePct * 100) / Math.max(spreadBps, 0.25)),
      },
    },
    {
      dimension: 'PARTICIPANT_BEHAVIOUR',
      epistemicKind: 'HYPOTHESIS',
      sourceRef: `behaviour-inference:${input.symbol}`,
      uncertainty: 0.58,
      values: {
        aggressiveFlowProxy: round4(clamp01(Math.abs(avgClv))),
        passiveAbsorptionProxy: round4(clamp01(input.mcdeAbsorptionScore ?? 0)),
        identityClaimed: false,
      },
    },
    {
      dimension: 'TEMPORAL',
      epistemicKind: 'DERIVED_FEATURE',
      sourceRef: `temporal:${input.symbol}`,
      uncertainty: 0.14,
      values: {
        currentRegime: input.currentRegime ?? 'UNKNOWN',
        previousRegime: input.previousRegime ?? 'UNKNOWN',
        regimeChanged: Boolean(input.previousRegime && input.currentRegime && input.previousRegime !== input.currentRegime),
        asOfTimestampIso: input.asOfTimestampIso,
      },
    },
    {
      dimension: 'CROSS_MARKET',
      epistemicKind: 'OBSERVED_RELATIONSHIP',
      sourceRef: 'cross-market:reference-basket',
      uncertainty: crossAssets.length >= 3 ? 0.22 : 0.5,
      values: {
        assetsObserved: crossAssets.length,
        basketAvgChangePct24h: round4(crossMarketAvgChange),
        divergenceVsBasketPct: round4(lastReturnPct - crossMarketAvgChange),
      },
    },
    {
      dimension: 'EVENT',
      epistemicKind: 'RAW_OBSERVATION',
      sourceRef: 'economic-calendar:fundamental-events',
      uncertainty: 0.15,
      values: {
        macroEventActive: Boolean(input.macroEventActive),
        macroEventCount: input.macroEventCount ?? 0,
      },
    },
  ];

  const featureNames = [
    'period_return_norm',
    'realized_vol_norm',
    'spread_bps_norm',
    'liquidity_score',
    'volume_ratio_norm',
    'avg_clv5',
    'book_imbalance',
    'absorption_score',
    'cross_market_div_norm',
    'macro_event_flag',
  ];

  const featureVector = [
    round4(clampRange(periodReturnPct / 10, -1, 1)),
    round4(clamp01((input.volatilityAnnualizedPct ?? realizedVolPct) / 100)),
    round4(clamp01(spreadBps / 50)),
    round4(liquidityScore),
    round4(clamp01(volumeRatio / 4)),
    round4(clampRange(avgClv, -1, 1)),
    round4(clampRange(bookImbalance, -1, 1)),
    round4(clamp01(input.mcdeAbsorptionScore ?? 0)),
    round4(clampRange((lastReturnPct - crossMarketAvgChange) / 10, -1, 1)),
    input.macroEventActive ? 1 : 0,
  ];

  // Compact matrix2d of last up to 12 normalized bars [ret, rangePct, volNorm, clv]
  const matrix2d = candles.slice(-12).map((c, idx, arr) => {
    const prev = idx > 0 ? arr[idx - 1].close : c.open;
    const ret = prev > 0 ? (c.close - prev) / prev : 0;
    const rng = Math.max(c.high - c.low, 1e-9);
    const clv = ((c.close - c.low) - (c.high - c.close)) / rng;
    return [
      round4(clampRange(ret * 100, -10, 10)),
      round4((rng / Math.max(c.close, 1e-9)) * 100),
      round4(c.volume / baselineVolMean),
      round4(clv),
    ];
  });

  const eventNodes: StructuralRepresentation['eventNodes'] = [];
  if (input.liquiditySweepDetected) {
    eventNodes.push({
      eventId: `EVT-SWEEP-${input.symbol}`,
      label: 'Liquidity sweep observed',
      timestampIso: input.asOfTimestampIso,
      category: 'LIQUIDITY',
      epistemicKind: 'DERIVED_FEATURE',
    });
  }
  if (input.macroEventActive) {
    eventNodes.push({
      eventId: `EVT-MACRO-${input.symbol}`,
      label: 'Active macro event window',
      timestampIso: input.asOfTimestampIso,
      category: 'MACRO_EVENT',
      epistemicKind: 'RAW_OBSERVATION',
    });
  }
  if (input.previousRegime && input.currentRegime && input.previousRegime !== input.currentRegime) {
    eventNodes.push({
      eventId: `EVT-REGIME-${input.symbol}`,
      label: `Regime transition ${input.previousRegime} -> ${input.currentRegime}`,
      timestampIso: input.asOfTimestampIso,
      category: 'REGIME_TRANSITION',
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  const sourceTs = lastCandle?.time || input.asOfTimestampIso;
  const provenance = makeProvenance({
    prefix: 'CNM-REP',
    sourceId: CNM_SUBSYSTEM_ID,
    sourceTimestampIso: sourceTs,
    processingTimestampIso: input.asOfTimestampIso,
    historicalAvailabilityTimestampIso: input.asOfTimestampIso,
    instrument: input.symbol,
    venue: input.venue,
    timeframe: input.timeframe,
    epistemicKind: 'DERIVED_FEATURE',
    featureLineage: ['candles', 'orderbook', 'mcde', 'smc', 'arate', 'macro-events'],
    confidence,
    uncertainty,
    validationStatus: candles.length < 5 ? 'DEGRADED' : 'VALID',
    payloadForHash: { symbol: input.symbol, asOf: input.asOfTimestampIso, featureVector },
  });

  return {
    contractType: 'StructuralRepresentation',
    provenance,
    operatingMode: input.operatingMode,
    forms: ['MATRIX', 'FEATURE_VECTOR', 'GRAPH', 'TEMPORAL_GRAPH', 'EVENT_STRUCTURE', 'HIERARCHY'],
    dimensions,
    featureVector,
    featureNames,
    matrix2d,
    eventNodes,
    metadata: {
      barCount: candles.length,
      crossMarketAssetsCount: crossAssets.length,
      hasOrderBook: totalDepth > 0,
      liveTradingEnabled: false,
    },
  };
}

// ---------------------------------------------------------------------------
// CNM-02: Structural Deconstructor (Recursive Hierarchical Decomposition)
// ---------------------------------------------------------------------------

export function deconstructStructure(
  representation: StructuralRepresentation,
  maxDepth = 2
): DecompositionResult {
  const effectiveMaxDepth = Math.max(1, Math.min(4, maxDepth));
  const rootNodeId = `${representation.provenance.artifactId}:ROOT`;
  const nodes: DecompositionNode[] = [];
  const parentChildEdges: Array<{ parentId: string; childId: string }> = [];

  const rootNode: DecompositionNode = {
    nodeId: rootNodeId,
    parentId: null,
    level: 0,
    label: `Market Structure Root (${representation.provenance.instrument})`,
    dimension: 'PRICE',
    boundaryNote: 'Full multi-dimensional structural state boundary',
    metricSummary: {
      dimensionsCount: representation.dimensions.length,
      eventsCount: representation.eventNodes.length,
      operatingMode: representation.operatingMode,
    },
    epistemicKind: representation.provenance.epistemicKind,
    childIds: [],
    stoppedReason: null,
  };
  nodes.push(rootNode);

  for (const dim of representation.dimensions) {
    const dimNodeId = `${rootNodeId}:${dim.dimension}`;
    rootNode.childIds.push(dimNodeId);
    parentChildEdges.push({ parentId: rootNodeId, childId: dimNodeId });

    const entries = Object.entries(dim.values);
    const dimNode: DecompositionNode = {
      nodeId: dimNodeId,
      parentId: rootNodeId,
      level: 1,
      label: `${dim.dimension} Dimension`,
      dimension: dim.dimension,
      boundaryNote: `Source boundary: ${dim.sourceRef}`,
      metricSummary: dim.values,
      epistemicKind: dim.epistemicKind,
      childIds: [],
      stoppedReason: effectiveMaxDepth <= 1 ? 'MAX_DEPTH' : entries.length === 0 ? 'INSUFFICIENT_EVIDENCE' : null,
    };
    nodes.push(dimNode);

    if (effectiveMaxDepth >= 2 && entries.length > 0) {
      for (const [k, v] of entries) {
        const leafId = `${dimNodeId}:${k}`;
        dimNode.childIds.push(leafId);
        parentChildEdges.push({ parentId: dimNodeId, childId: leafId });
        nodes.push({
          nodeId: leafId,
          parentId: dimNodeId,
          level: 2,
          label: k,
          dimension: dim.dimension,
          boundaryNote: 'Atomic structural attribute',
          metricSummary: { [k]: v },
          epistemicKind: dim.epistemicKind,
          childIds: [],
          stoppedReason: 'ATOMIC_COMPONENT',
        });
      }
    }
  }

  const provenance = makeProvenance({
    prefix: 'CNM-DEC',
    sourceId: 'CNM-02-DECONSTRUCTOR',
    sourceTimestampIso: representation.provenance.sourceTimestampIso,
    processingTimestampIso: representation.provenance.processingTimestampIso,
    historicalAvailabilityTimestampIso: representation.provenance.historicalAvailabilityTimestampIso,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    epistemicKind: 'DERIVED_FEATURE',
    featureLineage: [representation.provenance.artifactId],
    confidence: representation.provenance.confidence,
    uncertainty: representation.provenance.uncertainty,
    payloadForHash: { rootNodeId, constituentCount: nodes.length },
  });

  return {
    contractType: 'DecompositionResult',
    provenance,
    rootNodeId,
    maxDepthReached: Math.min(effectiveMaxDepth, 2),
    stoppingCondition: `maxDepth=${effectiveMaxDepth} or ATOMIC_COMPONENT`,
    nodes,
    parentChildEdges,
    constituentCount: nodes.length,
  };
}

// ---------------------------------------------------------------------------
// CNM-03: Relationship Intelligence
// ---------------------------------------------------------------------------

export function discoverRelationships(
  input: CnmAnalysisInput,
  representation: StructuralRepresentation
): RelationshipMap {
  const candles = input.candles.filter((c) => Number.isFinite(c.close) && c.close > 0);
  const returns: number[] = [];
  const absReturns: number[] = [];
  const ranges: number[] = [];
  const volumes: number[] = [];
  const clvs: number[] = [];
  const nextReturns: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const curr = candles[i];
    const ret = (curr.close - prev.close) / Math.max(prev.close, 1e-9);
    const rng = Math.max(curr.high - curr.low, 1e-9);
    const clv = ((curr.close - curr.low) - (curr.high - curr.close)) / rng;
    returns.push(ret);
    absReturns.push(Math.abs(ret));
    ranges.push(rng / Math.max(curr.close, 1e-9));
    volumes.push(Math.max(0, curr.volume));
    clvs.push(clv);
    if (i + 1 < candles.length) {
      nextReturns.push((candles[i + 1].close - curr.close) / Math.max(curr.close, 1e-9));
    }
  }

  const pairs: Array<{
    id: string;
    sourceVar: string;
    targetVar: string;
    xs: number[];
    ys: number[];
    baseKind: CnmRelationshipEdge['kind'];
    lagBars: number;
    conditionalRegime?: string;
  }> = [
    {
      id: 'REL-PRICE-VOL',
      sourceVar: 'price_abs_return',
      targetVar: 'volume',
      xs: absReturns,
      ys: volumes,
      baseKind: 'DIRECT',
      lagBars: 0,
    },
    {
      id: 'REL-RANGE-VOL',
      sourceVar: 'bar_range_pct',
      targetVar: 'volume',
      xs: ranges,
      ys: volumes,
      baseKind: 'DIRECT',
      lagBars: 0,
    },
    {
      id: 'REL-ORDERFLOW-PRICE',
      sourceVar: 'clv_orderflow_proxy',
      targetVar: 'price_return',
      xs: clvs,
      ys: returns,
      baseKind: 'CONDITIONAL',
      lagBars: 0,
      conditionalRegime: input.currentRegime ?? 'ALL_REGIMES',
    },
    {
      id: 'REL-VOL-NEXTRET',
      sourceVar: 'volume',
      targetVar: 'next_bar_return',
      xs: volumes.slice(0, nextReturns.length),
      ys: nextReturns,
      baseKind: 'TEMPORAL',
      lagBars: 1,
    },
    {
      id: 'REL-CLV-NEXTRET',
      sourceVar: 'clv_orderflow_proxy',
      targetVar: 'next_bar_return',
      xs: clvs.slice(0, nextReturns.length),
      ys: nextReturns,
      baseKind: 'TEMPORAL',
      lagBars: 1,
    },
  ];

  const edges: CnmRelationshipEdge[] = pairs.map((p) => {
    const pearson = computePearsonCorrelation(p.xs, p.ys);
    const spearman = computeSpearmanRankCorrelation(p.xs, p.ys);
    const nonlinearityGap = round4(Math.abs(spearman - pearson));
    const kind: CnmRelationshipEdge['kind'] =
      nonlinearityGap >= 0.22 && p.baseKind !== 'TEMPORAL' ? 'NONLINEAR' : p.baseKind;

    // Stability check comparing first half vs second half correlation
    const mid = Math.floor(Math.min(p.xs.length, p.ys.length) / 2);
    let stabilityScore = 0.5;
    let changeDetected = false;
    if (mid >= 5) {
      const c1 = computePearsonCorrelation(p.xs.slice(0, mid), p.ys.slice(0, mid));
      const c2 = computePearsonCorrelation(p.xs.slice(mid), p.ys.slice(mid));
      const shift = Math.abs(c2 - c1);
      stabilityScore = round4(clamp01(1 - shift / 1.5));
      changeDetected = shift >= 0.45;
    }

    return {
      relationshipId: p.id,
      sourceVar: p.sourceVar,
      targetVar: p.targetVar,
      kind,
      pearsonCorr: pearson,
      spearmanRankCorr: spearman,
      nonlinearityGap,
      strength: round4(Math.max(Math.abs(pearson), Math.abs(spearman))),
      lagBars: p.lagBars,
      sampleSize: Math.min(p.xs.length, p.ys.length),
      stabilityScore,
      changeDetected,
      conditionalRegime: p.conditionalRegime,
      epistemicKind: p.lagBars > 0 || kind === 'NONLINEAR' ? 'INFERRED_RELATIONSHIP' : 'OBSERVED_RELATIONSHIP',
      correlationOnly: true,
      causationDisclaimer:
        'Statistical association/precedence only — NOT proof of causal mechanism without controlled falsification.',
    };
  });

  const provenance = makeProvenance({
    prefix: 'CNM-REL',
    sourceId: 'CNM-03-RELATIONSHIPS',
    sourceTimestampIso: representation.provenance.sourceTimestampIso,
    processingTimestampIso: representation.provenance.processingTimestampIso,
    historicalAvailabilityTimestampIso: representation.provenance.historicalAvailabilityTimestampIso,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    epistemicKind: 'OBSERVED_RELATIONSHIP',
    featureLineage: [representation.provenance.artifactId, 'candles'],
    confidence: representation.provenance.confidence,
    uncertainty: clamp01(representation.provenance.uncertainty + 0.08),
    payloadForHash: edges.map((e) => ({ id: e.relationshipId, p: e.pearsonCorr, s: e.spearmanRankCorr })),
  });

  return {
    contractType: 'RelationshipMap',
    provenance,
    edges,
    stableCount: edges.filter((e) => e.stabilityScore >= 0.65).length,
    changedCount: edges.filter((e) => e.changeDetected).length,
    nonlinearCount: edges.filter((e) => e.kind === 'NONLINEAR').length,
    temporalCount: edges.filter((e) => e.kind === 'TEMPORAL').length,
    globalCausationGuardNote:
      'All CNM relationships preserve strict separation between correlation, temporal precedence, and causal evidence.',
  };
}

// ---------------------------------------------------------------------------
// CNM-04: Dependency Intelligence
// ---------------------------------------------------------------------------

export function buildDependencyGraph(
  representation: StructuralRepresentation,
  relationshipMap: RelationshipMap
): DependencyGraph {
  const defaultEdges: DependencyGraph['edges'] = [
    { fromId: 'MARKET_DATA', toId: 'CNM_REPRESENTATION', weight: 1.0, kind: 'DATA_FLOW' },
    { fromId: 'CNM_REPRESENTATION', toId: 'MARKET_FLOW_MODULE', weight: 0.85, kind: 'STRUCTURAL' },
    { fromId: 'CNM_REPRESENTATION', toId: 'LIQUIDITY_MODULE', weight: 0.9, kind: 'STRUCTURAL' },
    { fromId: 'CNM_REPRESENTATION', toId: 'REGIME_MODULE', weight: 0.85, kind: 'REGIME_CONDITION' },
    { fromId: 'MARKET_FLOW_MODULE', toId: 'MARKET_STRUCTURE_MEMORY', weight: 0.75, kind: 'EVIDENCE' },
    { fromId: 'LIQUIDITY_MODULE', toId: 'MARKET_STRUCTURE_MEMORY', weight: 0.85, kind: 'EVIDENCE' },
    { fromId: 'REGIME_MODULE', toId: 'MARKET_STRUCTURE_MEMORY', weight: 0.8, kind: 'REGIME_CONDITION' },
    { fromId: 'CMIRE_REPI_EVENTS', toId: 'MARKET_STRUCTURE_MEMORY', weight: 0.7, kind: 'EVIDENCE' },
    { fromId: 'MARKET_STRUCTURE_MEMORY', toId: 'EADI_PREDICTIVE', weight: 0.85, kind: 'EVIDENCE' },
    { fromId: 'LIQUIDITY_MODULE', toId: 'EADI_PREDICTIVE', weight: 0.75, kind: 'STRUCTURAL' },
    { fromId: 'REGIME_MODULE', toId: 'EADI_PREDICTIVE', weight: 0.9, kind: 'REGIME_CONDITION' },
    { fromId: 'EADI_PREDICTIVE', toId: 'DECISION_INTELLIGENCE', weight: 0.8, kind: 'EVIDENCE' },
    { fromId: 'VALIDATION_INTELLIGENCE', toId: 'EADI_PREDICTIVE', weight: 0.95, kind: 'EVIDENCE' },
    { fromId: 'DECISION_INTELLIGENCE', toId: 'RISK_GUARDIAN', weight: 1.0, kind: 'EVIDENCE' },
  ];

  const domainMap: Record<string, string> = {
    MARKET_DATA: 'Data Plane',
    CNM_REPRESENTATION: 'CNM Core',
    MARKET_FLOW_MODULE: 'Market Flow',
    LIQUIDITY_MODULE: 'Liquidity Intel',
    REGIME_MODULE: 'Regime Intel',
    CMIRE_REPI_EVENTS: 'Event Intel (CMIRE/REPI)',
    MARKET_STRUCTURE_MEMORY: 'Shared MSM',
    EADI_PREDICTIVE: 'EADI Predictive',
    DECISION_INTELLIGENCE: 'Decision Intel',
    VALIDATION_INTELLIGENCE: 'Validation Intel',
    RISK_GUARDIAN: 'Risk Guardian (Independent)',
  };

  const nodeIds = Object.keys(domainMap);
  const adj = new Map<string, string[]>();
  const revAdj = new Map<string, string[]>();
  for (const id of nodeIds) {
    adj.set(id, []);
    revAdj.set(id, []);
  }
  for (const e of defaultEdges) {
    adj.get(e.fromId)?.push(e.toId);
    revAdj.get(e.toId)?.push(e.fromId);
  }

  // DFS cycle detection
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const stack: string[] = [];
  const circularCycles: string[][] = [];

  const dfs = (u: string) => {
    visited.add(u);
    inStack.add(u);
    stack.push(u);
    for (const v of adj.get(u) ?? []) {
      if (!visited.has(v)) {
        dfs(v);
      } else if (inStack.has(v)) {
        const idx = stack.indexOf(v);
        if (idx >= 0) circularCycles.push([...stack.slice(idx), v]);
      }
    }
    stack.pop();
    inStack.delete(u);
  };
  for (const id of nodeIds) {
    if (!visited.has(id)) dfs(id);
  }

  const avgRelStrength =
    relationshipMap.edges.length > 0
      ? mean(relationshipMap.edges.map((e) => e.strength))
      : 0.35;

  const propagationEstimates: Record<string, number> = {};
  const nodes: CnmDependencyNode[] = nodeIds.map((id) => {
    const up = revAdj.get(id) ?? [];
    const down = adj.get(id) ?? [];
    const criticality = clamp01((up.length * 0.15 + down.length * 0.25) + (id === 'RISK_GUARDIAN' || id === 'CNM_REPRESENTATION' ? 0.25 : 0));
    const propagation = clamp01(0.2 + down.length * 0.18 + avgRelStrength * 0.2);
    propagationEstimates[id] = round4(propagation);
    return {
      id,
      domain: domainMap[id],
      upstreamIds: up,
      downstreamIds: down,
      criticalityScore: round4(criticality),
      propagationSensitivity: round4(propagation),
    };
  });

  const criticalNodeIds = nodes
    .filter((n) => n.criticalityScore >= 0.55)
    .sort((a, b) => b.criticalityScore - a.criticalityScore)
    .map((n) => n.id);

  const provenance = makeProvenance({
    prefix: 'CNM-DEP',
    sourceId: 'CNM-04-DEPENDENCY',
    sourceTimestampIso: representation.provenance.sourceTimestampIso,
    processingTimestampIso: representation.provenance.processingTimestampIso,
    historicalAvailabilityTimestampIso: representation.provenance.historicalAvailabilityTimestampIso,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    epistemicKind: 'DERIVED_FEATURE',
    featureLineage: [representation.provenance.artifactId, relationshipMap.provenance.artifactId],
    confidence: 0.9,
    uncertainty: 0.1,
    payloadForHash: { edgesCount: defaultEdges.length, cycles: circularCycles.length, criticalNodeIds },
  });

  return {
    contractType: 'DependencyGraph',
    provenance,
    nodes,
    edges: defaultEdges,
    hasCircularDependencies: circularCycles.length > 0,
    circularCycles,
    criticalNodeIds,
    propagationEstimates,
  };
}

// ---------------------------------------------------------------------------
// CNM-05: Temporal Intelligence (Strict Point-in-Time Reconstruction)
// ---------------------------------------------------------------------------

export function buildTemporalStructure(params: {
  representation: StructuralRepresentation;
  asOfTimestampIso: string;
  memoryRecords: MarketMemoryRecord[];
}): TemporalStructure {
  const asOfMs = Date.parse(params.asOfTimestampIso);
  const safeAsOf = Number.isFinite(asOfMs) ? asOfMs : Date.now();

  let excludedFutureRecordsCount = 0;
  const eligible = params.memoryRecords
    .filter((rec) => {
      const availMs = Date.parse(rec.availableAtIso);
      if (Number.isFinite(availMs) && availMs > safeAsOf) {
        excludedFutureRecordsCount += 1;
        return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(a.availableAtIso) - Date.parse(b.availableAtIso));

  const history: TemporalStateEntry[] = eligible.slice(-24).map((rec) => ({
    stateId: rec.memoryRecordId,
    timestampIso: rec.observedAtIso,
    availableAtIso: rec.availableAtIso,
    regime: rec.regime,
    structuralVector: rec.structuralVector,
    volatilityPct: rec.volatilityPct,
    liquidityScore: rec.liquidityCondition === 'STRESSED' ? 0.25 : rec.liquidityCondition === 'TIGHT' ? 0.8 : 0.55,
    dominantDriver: rec.relationshipsSummary[0] ?? 'balanced-flow',
    epistemicKind: 'DERIVED_FEATURE',
  }));

  const transitions: TemporalTransitionEvent[] = [];
  let sameRegimeSteps = 0;
  for (let i = 1; i < history.length; i++) {
    const prev = history[i - 1];
    const curr = history[i];
    const dist = euclideanDistance(prev.structuralVector, curr.structuralVector);
    if (prev.regime !== curr.regime || dist >= 0.65) {
      transitions.push({
        transitionId: `TR-${prev.stateId.slice(0, 6)}-${curr.stateId.slice(0, 6)}`,
        fromStateId: prev.stateId,
        toStateId: curr.stateId,
        fromRegime: prev.regime,
        toRegime: curr.regime,
        transitionAtIso: curr.availableAtIso,
        structuralShiftDistance: dist,
        persistenceBars: i,
      });
    } else {
      sameRegimeSteps += 1;
    }
  }

  const persistence =
    history.length > 1 ? round4(sameRegimeSteps / (history.length - 1)) : 0.5;
  const maxDist = transitions.reduce((m, t) => Math.max(m, t.structuralShiftDistance), 0);
  const evolutionDirection: TemporalStructure['evolutionDirection'] =
    maxDist >= 1.2
      ? 'DISCONTINUOUS'
      : transitions.length >= 2
      ? 'TRANSITIONING'
      : persistence >= 0.75
      ? 'STABILIZING'
      : 'DRIFTING';

  const provenance = makeProvenance({
    prefix: 'CNM-TMP',
    sourceId: 'CNM-05-TEMPORAL',
    sourceTimestampIso: params.representation.provenance.sourceTimestampIso,
    processingTimestampIso: params.asOfTimestampIso,
    historicalAvailabilityTimestampIso: params.asOfTimestampIso,
    instrument: params.representation.provenance.instrument,
    venue: params.representation.provenance.venue,
    timeframe: params.representation.provenance.timeframe,
    epistemicKind: 'DERIVED_FEATURE',
    featureLineage: [params.representation.provenance.artifactId, 'market-structure-memory'],
    confidence: history.length >= 5 ? 0.82 : 0.55,
    uncertainty: history.length >= 5 ? 0.18 : 0.45,
    payloadForHash: { asOf: params.asOfTimestampIso, historyCount: history.length, excludedFutureRecordsCount },
  });

  return {
    contractType: 'TemporalStructure',
    provenance,
    asOfTimestampIso: params.asOfTimestampIso,
    pointInTimeStrict: true,
    excludedFutureRecordsCount,
    history,
    transitions,
    relationshipPersistenceScore: persistence,
    evolutionDirection,
  };
}

// ---------------------------------------------------------------------------
// CNM-06: Structural Discovery (Anomalies, Recurring Clusters, Redundancy)
// ---------------------------------------------------------------------------

export interface StructuralAnomalyItem {
  anomalyId: string;
  code:
    | 'PRICE_STABLE_LIQUIDITY_DETERIORATING'
    | 'ABNORMAL_SPREAD_TO_RANGE'
    | 'ORDERFLOW_PRICE_DIVERGENCE'
    | 'CROSS_MARKET_DISLOCATION'
    | 'RELATIONSHIP_REGIME_SHIFT'
    | 'STRUCTURAL_DISCONTINUITY';
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  description: string;
  evidenceMetric: string;
  epistemicKind: 'DERIVED_FEATURE' | 'HYPOTHESIS';
}

export interface StructuralDiscoveryResult {
  anomalies: StructuralAnomalyItem[];
  redundantFeaturePairs: Array<{ featureA: string; featureB: string; absCorr: number }>;
  recurringPatternScore: number; // [0, 1]
  clusterLabel: string;
  hiddenRelationshipCandidates: string[];
}

export function discoverStructuralPatterns(params: {
  input: CnmAnalysisInput;
  representation: StructuralRepresentation;
  relationshipMap: RelationshipMap;
  temporal: TemporalStructure;
}): StructuralDiscoveryResult {
  const { input, representation, relationshipMap, temporal } = params;
  const anomalies: StructuralAnomalyItem[] = [];

  const priceDim = representation.dimensions.find((d) => d.dimension === 'PRICE');
  const liqDim = representation.dimensions.find((d) => d.dimension === 'LIQUIDITY');
  const volDim = representation.dimensions.find((d) => d.dimension === 'VOLATILITY');
  const flowDim = representation.dimensions.find((d) => d.dimension === 'ORDER_FLOW');
  const xDim = representation.dimensions.find((d) => d.dimension === 'CROSS_MARKET');

  const lastRet = Math.abs(Number(priceDim?.values.lastReturnPct ?? 0));
  const liqScore = Number(liqDim?.values.liquidityScore ?? 0.6);
  const spreadBps = Number(liqDim?.values.spreadBps ?? 0);
  const avgRangePct = Number(volDim?.values.avgBarRangePct ?? 0.5);
  const clv = Number(flowDim?.values.avgClv5 ?? 0);
  const periodRet = Number(priceDim?.values.periodReturnPct ?? 0);
  const xDiv = Math.abs(Number(xDim?.values.divergenceVsBasketPct ?? 0));

  if (lastRet < 0.25 && liqScore < 0.45) {
    anomalies.push({
      anomalyId: 'ANOM-LIQ-PRICE-FLAT',
      code: 'PRICE_STABLE_LIQUIDITY_DETERIORATING',
      severity: 'HIGH',
      description: 'Price appears calm while observed liquidity score has deteriorated below 0.45.',
      evidenceMetric: `|ret|=${lastRet.toFixed(2)}%, liquidityScore=${liqScore.toFixed(2)}`,
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  if (spreadBps > 15 && avgRangePct > 0 && spreadBps / (avgRangePct * 100) > 0.35) {
    anomalies.push({
      anomalyId: 'ANOM-SPREAD-RANGE',
      code: 'ABNORMAL_SPREAD_TO_RANGE',
      severity: 'MEDIUM',
      description: 'Spread consumes an unusually high share of average bar range.',
      evidenceMetric: `spread=${spreadBps.toFixed(1)}bps, avgRange=${(avgRangePct * 100).toFixed(1)}bps`,
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  if (Math.sign(clv) !== 0 && Math.sign(periodRet) !== 0 && Math.sign(clv) !== Math.sign(periodRet) && Math.abs(clv) > 0.3) {
    anomalies.push({
      anomalyId: 'ANOM-FLOW-DIV',
      code: 'ORDERFLOW_PRICE_DIVERGENCE',
      severity: 'MEDIUM',
      description: 'Close-location order-flow proxy diverges from net period price displacement (possible absorption/distribution hypothesis).',
      evidenceMetric: `clv5=${clv.toFixed(2)}, periodRet=${periodRet.toFixed(2)}%`,
      epistemicKind: 'HYPOTHESIS',
    });
  }

  if (xDiv >= 3.5) {
    anomalies.push({
      anomalyId: 'ANOM-XMARKET-DIV',
      code: 'CROSS_MARKET_DISLOCATION',
      severity: 'MEDIUM',
      description: 'Instrument diverged sharply from reference cross-market basket.',
      evidenceMetric: `divergence=${xDiv.toFixed(2)}%`,
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  if (relationshipMap.changedCount > 0) {
    anomalies.push({
      anomalyId: 'ANOM-REL-SHIFT',
      code: 'RELATIONSHIP_REGIME_SHIFT',
      severity: relationshipMap.changedCount >= 2 ? 'HIGH' : 'MEDIUM',
      description: `${relationshipMap.changedCount} tracked structural relationship(s) shifted across sample halves.`,
      evidenceMetric: `changedCount=${relationshipMap.changedCount}`,
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  if (temporal.evolutionDirection === 'DISCONTINUOUS') {
    anomalies.push({
      anomalyId: 'ANOM-DISCONT',
      code: 'STRUCTURAL_DISCONTINUITY',
      severity: 'HIGH',
      description: 'Large structural state jump detected in point-in-time historical sequence.',
      evidenceMetric: `transitions=${temporal.transitions.length}`,
      epistemicKind: 'DERIVED_FEATURE',
    });
  }

  // Redundant relationship pairs check
  const redundantFeaturePairs: Array<{ featureA: string; featureB: string; absCorr: number }> = [];
  for (const edge of relationshipMap.edges) {
    if (Math.abs(edge.pearsonCorr) >= 0.88 && edge.lagBars === 0) {
      redundantFeaturePairs.push({
        featureA: edge.sourceVar,
        featureB: edge.targetVar,
        absCorr: round4(Math.abs(edge.pearsonCorr)),
      });
    }
  }

  const hiddenRelationshipCandidates = relationshipMap.edges
    .filter((e) => e.nonlinearityGap >= 0.2)
    .map((e) => `${e.sourceVar} -> ${e.targetVar} (nonlinear gap ${e.nonlinearityGap.toFixed(2)})`);

  const vol = Number(volDim?.values.inputVolAnnualizedPct ?? 20);
  const clusterLabel =
    liqScore < 0.4
      ? 'STRESSED_THIN_LIQUIDITY'
      : vol >= 45
      ? 'HIGH_VOL_DISCOVERY'
      : Math.abs(periodRet) >= 2
      ? 'DIRECTIONAL_EXPANSION'
      : 'EQUILIBRIUM_BALANCE';

  return {
    anomalies,
    redundantFeaturePairs,
    recurringPatternScore: round4(clamp01(temporal.relationshipPersistenceScore * 0.7 + (anomalies.length === 0 ? 0.3 : 0.1))),
    clusterLabel,
    hiddenRelationshipCandidates,
  };
}

// ---------------------------------------------------------------------------
// CNM-07: Reconstruction Intelligence (Proposals Only — Never Auto-Applied)
// ---------------------------------------------------------------------------

export function proposeStructuralReconstruction(params: {
  representation: StructuralRepresentation;
  decomposition: DecompositionResult;
  discovery: StructuralDiscoveryResult;
}): ReconstructionProposal {
  const { representation, decomposition, discovery } = params;
  const missingComponents: string[] = [];
  const reassembledComponents: string[] = [];

  for (const dim of representation.dimensions) {
    if (dim.uncertainty >= 0.45) {
      missingComponents.push(`${dim.dimension} (high uncertainty ${dim.uncertainty.toFixed(2)})`);
    } else {
      reassembledComponents.push(dim.dimension);
    }
  }

  const alternativeHypotheses: ReconstructionProposal['alternativeHypotheses'] = [
    {
      hypothesisId: `HYP-BASE-${representation.provenance.artifactId.slice(-6)}`,
      description: `State remains in ${discovery.clusterLabel} with current relationship weights.`,
      expectedFitScore: round4(clamp01(1 - representation.provenance.uncertainty * 0.8)),
      uncertainty: representation.provenance.uncertainty,
      epistemicKind: 'RECONSTRUCTED_STRUCTURE',
    },
    {
      hypothesisId: `HYP-SHIFT-${representation.provenance.artifactId.slice(-6)}`,
      description:
        discovery.anomalies.length > 0
          ? `Observed ${discovery.anomalies[0].code} may precede transitional regime change.`
          : 'Hidden liquidity or cross-market lag shift could alter baseline structure.',
      expectedFitScore: round4(clamp01(0.45 + discovery.anomalies.length * 0.08)),
      uncertainty: round4(clamp01(representation.provenance.uncertainty + 0.15)),
      epistemicKind: 'HYPOTHESIS',
    },
  ];

  const proposedImprovements: string[] = [];
  if (missingComponents.some((m) => m.startsWith('LIQUIDITY'))) {
    proposedImprovements.push('Attach L2 order-book depth snapshot to reduce liquidity dimension uncertainty.');
  }
  if (missingComponents.some((m) => m.startsWith('CROSS_MARKET'))) {
    proposedImprovements.push('Expand reference cross-market basket (>= 3 synchronized instruments).');
  }
  if (discovery.redundantFeaturePairs.length > 0) {
    proposedImprovements.push(`Consider pruning redundant collinear feature pair(s): ${discovery.redundantFeaturePairs.map((p) => `${p.featureA}/${p.featureB}`).join(', ')}.`);
  }
  if (proposedImprovements.length === 0) {
    proposedImprovements.push('Current structural coverage meets research completeness criteria; continue shadow monitoring.');
  }

  const provenance = makeProvenance({
    prefix: 'CNM-REC',
    sourceId: 'CNM-07-RECONSTRUCTION',
    sourceTimestampIso: representation.provenance.sourceTimestampIso,
    processingTimestampIso: representation.provenance.processingTimestampIso,
    historicalAvailabilityTimestampIso: representation.provenance.historicalAvailabilityTimestampIso,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    epistemicKind: 'RECONSTRUCTED_STRUCTURE',
    featureLineage: [representation.provenance.artifactId, decomposition.provenance.artifactId],
    confidence: clamp01(1 - representation.provenance.uncertainty - 0.1),
    uncertainty: clamp01(representation.provenance.uncertainty + 0.1),
    payloadForHash: { missingComponents, reassembledComponents, cluster: discovery.clusterLabel },
  });

  return {
    contractType: 'ReconstructionProposal',
    provenance,
    targetStructureId: representation.provenance.artifactId,
    missingComponents,
    reassembledComponents,
    alternativeHypotheses,
    proposedImprovements,
    reconstructionUncertainty: provenance.uncertainty,
    requiresHumanApproval: true,
    autoApplied: false,
    governanceNote:
      'Reconstruction proposals are advisory research artifacts only and NEVER automatically modify production models or governance configurations.',
  };
}

// ---------------------------------------------------------------------------
// CNM-08: Validation and Governance
// ---------------------------------------------------------------------------

export function validateStructuralArtifact(params: {
  representation: StructuralRepresentation;
  relationshipMap: RelationshipMap;
  temporal: TemporalStructure;
  reconstruction: ReconstructionProposal;
  asOfTimestampIso: string;
}): StructuralValidationReport {
  const { representation, relationshipMap, temporal, reconstruction, asOfTimestampIso } = params;
  const issues: ValidationIssue[] = [];

  const schemaCompatible =
    representation.provenance.schemaVersion === CNM_SCHEMA_VERSION &&
    relationshipMap.provenance.schemaVersion === CNM_SCHEMA_VERSION &&
    temporal.provenance.schemaVersion === CNM_SCHEMA_VERSION &&
    reconstruction.provenance.schemaVersion === CNM_SCHEMA_VERSION;
  if (!schemaCompatible) {
    issues.push({
      code: 'SCHEMA_VERSION_MISMATCH',
      severity: 'ERROR',
      field: 'schemaVersion',
      message: `One or more CNM artifacts do not match schema ${CNM_SCHEMA_VERSION}.`,
    });
  }

  const provenanceIntegrityValid =
    representation.provenance.contentHash.length === 64 &&
    relationshipMap.provenance.contentHash.length === 64 &&
    representation.provenance.confidence >= 0 &&
    representation.provenance.confidence <= 1 &&
    representation.provenance.uncertainty >= 0 &&
    representation.provenance.uncertainty <= 1;
  if (!provenanceIntegrityValid) {
    issues.push({
      code: 'PROVENANCE_INTEGRITY_FAILED',
      severity: 'CRITICAL',
      field: 'provenance',
      message: 'Artifact content hash or confidence/uncertainty bounds check failed.',
    });
  }

  const asOfMs = Date.parse(asOfTimestampIso);
  const pointInTimeIntegrityValid =
    temporal.pointInTimeStrict &&
    temporal.history.every((h) => Date.parse(h.availableAtIso) <= asOfMs);
  if (!pointInTimeIntegrityValid) {
    issues.push({
      code: 'PIT_LOOKAHEAD_VIOLATION',
      severity: 'CRITICAL',
      field: 'temporal.history',
      message: 'Future data detected beyond decision timestamp (look-ahead leakage).',
    });
  }

  const governanceLocksIntact =
    CNM_HARD_LOCKS.liveTradingEnabled === false &&
    CNM_HARD_LOCKS.cnmCanAuthorizeCapital === false &&
    CNM_HARD_LOCKS.riskGuardianExclusiveAuthority === true &&
    reconstruction.autoApplied === false &&
    reconstruction.requiresHumanApproval === true;
  if (!governanceLocksIntact) {
    issues.push({
      code: 'GOVERNANCE_LOCK_VIOLATION',
      severity: 'CRITICAL',
      field: 'governance',
      message: 'Non-negotiable ATLAS governance lock or human approval requirement violated.',
    });
  }

  const epistemicSeparationValid = relationshipMap.edges.every(
    (e) => e.correlationOnly === true && e.causationDisclaimer.length > 0
  );
  if (!epistemicSeparationValid) {
    issues.push({
      code: 'CAUSATION_GUARD_MISSING',
      severity: 'ERROR',
      field: 'relationshipMap.edges',
      message: 'Relationship edge missing correlation-vs-causation safeguard.',
    });
  }

  if (Number(representation.metadata.barCount ?? 0) < 15) {
    issues.push({
      code: 'INSUFFICIENT_BAR_HISTORY',
      severity: 'WARNING',
      field: 'candles',
      message: 'Fewer than 15 bars supplied; relationship stability metrics carry elevated uncertainty.',
    });
  }

  const hasCriticalOrError = issues.some((i) => i.severity === 'CRITICAL' || i.severity === 'ERROR');
  const warningCount = issues.filter((i) => i.severity === 'WARNING').length;
  const overallScore = hasCriticalOrError ? Math.max(0, 40 - warningCount * 10) : Math.max(50, 100 - warningCount * 10);

  const provenance = makeProvenance({
    prefix: 'CNM-VAL',
    sourceId: 'CNM-08-VALIDATION',
    sourceTimestampIso: representation.provenance.sourceTimestampIso,
    processingTimestampIso: asOfTimestampIso,
    historicalAvailabilityTimestampIso: asOfTimestampIso,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    epistemicKind: 'VALIDATED_FINDING',
    featureLineage: [
      representation.provenance.artifactId,
      relationshipMap.provenance.artifactId,
      temporal.provenance.artifactId,
      reconstruction.provenance.artifactId,
    ],
    confidence: hasCriticalOrError ? 0.2 : 0.92,
    uncertainty: hasCriticalOrError ? 0.8 : 0.08,
    validationStatus: hasCriticalOrError ? 'INVALID' : warningCount > 0 ? 'DEGRADED' : 'VALID',
    payloadForHash: { overallScore, isValid: !hasCriticalOrError, issueCodes: issues.map((i) => i.code) },
  });

  return {
    contractType: 'StructuralValidationReport',
    provenance,
    targetArtifactId: representation.provenance.artifactId,
    targetContractType: representation.contractType,
    isValid: !hasCriticalOrError,
    schemaCompatible,
    provenanceIntegrityValid,
    pointInTimeIntegrityValid,
    governanceLocksIntact,
    epistemicSeparationValid,
    issues,
    overallScore,
  };
}

// ---------------------------------------------------------------------------
// Complete CNM Pipeline Runner with Failure Isolation
// ---------------------------------------------------------------------------

export interface CnmPipelineResult {
  availability: 'AVAILABLE' | 'DEGRADED' | 'UNAVAILABLE';
  failureReason: string | null;
  representation: StructuralRepresentation | null;
  decomposition: DecompositionResult | null;
  relationshipMap: RelationshipMap | null;
  dependencyGraph: DependencyGraph | null;
  temporal: TemporalStructure | null;
  discovery: StructuralDiscoveryResult | null;
  reconstruction: ReconstructionProposal | null;
  validation: StructuralValidationReport | null;
  hardLocks: typeof CNM_HARD_LOCKS;
  processingDurationMs: number;
}

export function runCnmPipeline(input: CnmAnalysisInput): CnmPipelineResult {
  const start = Date.now();
  if (input.simulateUnavailable) {
    return {
      availability: 'UNAVAILABLE',
      failureReason: 'CNM subsystem explicitly unavailable (failure-isolation guard active; zero fabricated results emitted).',
      representation: null,
      decomposition: null,
      relationshipMap: null,
      dependencyGraph: null,
      temporal: null,
      discovery: null,
      reconstruction: null,
      validation: null,
      hardLocks: CNM_HARD_LOCKS,
      processingDurationMs: Math.max(0, Date.now() - start),
    };
  }

  try {
    const representation = buildNeutralRepresentation(input);
    const decomposition = deconstructStructure(representation, 2);
    const relationshipMap = discoverRelationships(input, representation);
    const dependencyGraph = buildDependencyGraph(representation, relationshipMap);
    const temporal = buildTemporalStructure({
      representation,
      asOfTimestampIso: input.asOfTimestampIso,
      memoryRecords: input.memoryRecords ?? [],
    });
    const discovery = discoverStructuralPatterns({
      input,
      representation,
      relationshipMap,
      temporal,
    });
    const reconstruction = proposeStructuralReconstruction({
      representation,
      decomposition,
      discovery,
    });
    const validation = validateStructuralArtifact({
      representation,
      relationshipMap,
      temporal,
      reconstruction,
      asOfTimestampIso: input.asOfTimestampIso,
    });

    const availability: CnmPipelineResult['availability'] =
      !validation.isValid
        ? 'DEGRADED'
        : validation.issues.some((i) => i.severity === 'WARNING')
        ? 'DEGRADED'
        : 'AVAILABLE';

    return {
      availability,
      failureReason: null,
      representation,
      decomposition,
      relationshipMap,
      dependencyGraph,
      temporal,
      discovery,
      reconstruction,
      validation,
      hardLocks: CNM_HARD_LOCKS,
      processingDurationMs: Math.max(0, Date.now() - start),
    };
  } catch (err) {
    return {
      availability: 'UNAVAILABLE',
      failureReason: err instanceof Error ? err.message : 'Unexpected CNM pipeline failure',
      representation: null,
      decomposition: null,
      relationshipMap: null,
      dependencyGraph: null,
      temporal: null,
      discovery: null,
      reconstruction: null,
      validation: null,
      hardLocks: CNM_HARD_LOCKS,
      processingDurationMs: Math.max(0, Date.now() - start),
    };
  }
}
