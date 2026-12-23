// Pure Domain Layer — XMIE-Derived Enhancement Adapters (XMIE-01..XMIE-10)
// & Complete ATLAS Capability Inventory + XM-001..XM-110 Functional Crosswalk.
//
// Design Alignment (Doc 2 Directive):
//   XMIE is NOT built as a separate competing trading engine. It functions as an
//   architectural intelligence enhancement framework integrated directly into
//   existing ATLAS modules through CNM and Shared Market Structure Memory.
//
// Strictly Zero I/O, Zero process.env, Zero Node/React/Express imports.

import { sha256Hex } from '../auditChain.ts';
import {
  CNM_SCHEMA_VERSION,
  type CnmAnalysisInput,
  type CnmEngineCrosswalkRecord,
  type MarketBehaviour,
  type MarketMemoryRecord,
  type MarketRegimeRecord,
  type MarketStructureContext,
  type MarketStructureObservation,
  type StructuralRepresentation,
  type StructuralSimilarityResult,
  type TemporalStructure,
} from './cnmContracts.ts';
import { clamp01, type StructuralDiscoveryResult } from './cnmModules.ts';

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// XMIE-05: Liquidity Topology (explicitly distinguishes observed L2 vs inferred hidden)
// ---------------------------------------------------------------------------

export interface LiquidityTopologySnapshot {
  concentrationScore: number; // [0, 1]
  fragmentationScore: number; // [0, 1]
  withdrawalDetected: boolean;
  stressLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  observedBidDepth: number;
  observedAskDepth: number;
  hiddenLiquidityStatus: 'NOT_OBSERVED_INFERRED_ONLY';
  priceSensitivityToLiquidity: number;
}

// XMIE-04: Structural Event Reconstruction
export interface StructuralEventReconstruction {
  eventId: string;
  initialConditions: string;
  observableChanges: string[];
  intermediateState: string;
  resultingCondition: string;
  uncertainty: number;
}

// XMIE-07: Cross-Market Structural Intelligence
export interface CrossMarketStructuralSnapshot {
  assetsCompared: number;
  alignment: 'ALIGNED' | 'DIVERGENT' | 'MIXED' | 'INSUFFICIENT_DATA';
  timestampAlignmentStrict: true;
  excludedUnalignedCount: number;
  spreadDivergenceNote: string;
}

// XMIE-10: Market Structure Genealogy
export interface StructureGenealogyNode {
  sequenceIndex: number;
  stateId: string;
  timestampIso: string;
  regime: string;
  transitionNote: string;
}

export interface XmieEnhancementResult {
  observation: MarketStructureObservation; // XMIE-01
  context: MarketStructureContext; // XMIE-01/03/06/09
  liquidityTopology: LiquidityTopologySnapshot; // XMIE-05
  regimeEvolution: MarketRegimeRecord; // XMIE-06
  crossMarket: CrossMarketStructuralSnapshot; // XMIE-07
  participantBehaviour: MarketBehaviour; // XMIE-08
  eventReconstructions: StructuralEventReconstruction[]; // XMIE-04
  genealogy: StructureGenealogyNode[]; // XMIE-10
  summaryLine: string;
}

export function evaluateXmieEnhancements(params: {
  input: CnmAnalysisInput;
  representation: StructuralRepresentation;
  temporal: TemporalStructure;
  discovery: StructuralDiscoveryResult;
  similarity: StructuralSimilarityResult;
  memoryRecords: MarketMemoryRecord[];
}): XmieEnhancementResult {
  const { input, representation, temporal, discovery, similarity } = params;
  const liqDim = representation.dimensions.find((d) => d.dimension === 'LIQUIDITY');
  const flowDim = representation.dimensions.find((d) => d.dimension === 'ORDER_FLOW');
  const volDim = representation.dimensions.find((d) => d.dimension === 'VOLATILITY');

  const spreadBps = Number(liqDim?.values.spreadBps ?? 0);
  const bidDepth = Number(liqDim?.values.observedBidDepth ?? 0);
  const askDepth = Number(liqDim?.values.observedAskDepth ?? 0);
  const liqScore = Number(liqDim?.values.liquidityScore ?? 0.6);
  const clv = Number(flowDim?.values.avgClv5 ?? 0);
  const absorption = Number(flowDim?.values.absorptionScore ?? 0);
  const volPct = Number(volDim?.values.inputVolAnnualizedPct ?? 20);

  // XMIE-05: Liquidity Topology
  const totalDepth = bidDepth + askDepth;
  const concentrationScore = round4(
    totalDepth > 0 ? clamp01(Math.max(bidDepth, askDepth) / totalDepth) : 0.5
  );
  const fragmentationScore = round4(clamp01(spreadBps / 35));
  const withdrawalDetected = liqScore < 0.42 || spreadBps >= 18;
  const stressLevel: LiquidityTopologySnapshot['stressLevel'] =
    liqScore < 0.3 || spreadBps >= 25
      ? 'CRITICAL'
      : liqScore < 0.45 || spreadBps >= 15
      ? 'HIGH'
      : liqScore < 0.65 || spreadBps >= 8
      ? 'MODERATE'
      : 'LOW';

  const liquidityTopology: LiquidityTopologySnapshot = {
    concentrationScore,
    fragmentationScore,
    withdrawalDetected,
    stressLevel,
    observedBidDepth: round4(bidDepth),
    observedAskDepth: round4(askDepth),
    hiddenLiquidityStatus: 'NOT_OBSERVED_INFERRED_ONLY',
    priceSensitivityToLiquidity: round4(clamp01((1 - liqScore) * 0.8 + fragmentationScore * 0.2)),
  };

  // XMIE-07: Cross-Market Structural Intelligence (strict timestamp alignment)
  const allCross = input.crossMarketAssets ?? [];
  const alignedCross = allCross.filter(
    (a) => !a.availableAtIso || Date.parse(a.availableAtIso) <= Date.parse(input.asOfTimestampIso)
  );
  const excludedUnalignedCount = allCross.length - alignedCross.length;
  let alignment: CrossMarketStructuralSnapshot['alignment'] = 'INSUFFICIENT_DATA';
  if (alignedCross.length >= 2) {
    const pos = alignedCross.filter((a) => a.changePct24h > 0.1).length;
    const neg = alignedCross.filter((a) => a.changePct24h < -0.1).length;
    alignment = pos === alignedCross.length || neg === alignedCross.length
      ? 'ALIGNED'
      : pos > 0 && neg > 0
      ? 'DIVERGENT'
      : 'MIXED';
  }
  const crossMarket: CrossMarketStructuralSnapshot = {
    assetsCompared: alignedCross.length,
    alignment,
    timestampAlignmentStrict: true,
    excludedUnalignedCount,
    spreadDivergenceNote:
      alignedCross.length > 0
        ? `Mean cross-asset spread ${round4(alignedCross.reduce((s, a) => s + (a.spreadBps ?? 3), 0) / alignedCross.length).toFixed(2)} bps.`
        : 'Insufficient aligned cross-market instruments for spread comparison.',
  };

  // XMIE-06: Market Regime Evolution
  const currentRegime = input.currentRegime ?? 'UNKNOWN';
  const previousRegime = input.previousRegime ?? currentRegime;
  const volLiqInteraction: MarketRegimeRecord['volatilityLiquidityInteraction'] =
    stressLevel === 'CRITICAL' && volPct >= 40
      ? 'DISLOCATED'
      : stressLevel === 'HIGH' && volPct >= 30
      ? 'STRESS_AMPLIFYING'
      : volPct < 18 && stressLevel === 'LOW'
      ? 'COMPRESSED'
      : 'BENIGN';

  const regimeEvolution: MarketRegimeRecord = {
    contractType: 'MarketRegimeRecord',
    schemaVersion: CNM_SCHEMA_VERSION,
    regimeId: `REG-${sha256Hex(input.symbol + currentRegime + input.asOfTimestampIso).slice(0, 10).toUpperCase()}`,
    instrument: input.symbol,
    asOfIso: input.asOfTimestampIso,
    currentRegime,
    previousRegime,
    transitionProbability: round4(
      clamp01((1 - temporal.relationshipPersistenceScore) * 0.7 + (currentRegime !== previousRegime ? 0.25 : 0))
    ),
    persistenceScore: temporal.relationshipPersistenceScore,
    instabilityScore: round4(clamp01(discovery.anomalies.length * 0.18 + (1 - temporal.relationshipPersistenceScore) * 0.4)),
    volatilityLiquidityInteraction: volLiqInteraction,
    regimeAnomalyDetected: discovery.anomalies.some((a) => a.code === 'RELATIONSHIP_REGIME_SHIFT' || a.code === 'STRUCTURAL_DISCONTINUITY'),
    uncertainty: round4(clamp01(1 - (input.regimeConfidencePct ?? 65) / 100)),
    lagNotice: 'Regime transitions may exhibit confirmation lag; not assumed instantaneously identifiable.',
  };

  // XMIE-08: Market Participant Behaviour (probabilistic hypotheses only — zero identity claim)
  const participantBehaviour: MarketBehaviour = {
    contractType: 'MarketBehaviour',
    schemaVersion: CNM_SCHEMA_VERSION,
    behaviourId: `BEH-${representation.provenance.artifactId.slice(-8)}`,
    instrument: input.symbol,
    asOfIso: input.asOfTimestampIso,
    aggressiveActivityRatio: round4(clamp01(Math.abs(clv))),
    passiveAbsorptionScore: round4(clamp01(absorption)),
    liquidityProvisionScore: round4(clamp01(liqScore)),
    liquidityWithdrawalScore: round4(clamp01(withdrawalDetected ? 0.78 : 1 - liqScore)),
    orderFlowConcentration: round4(clamp01(Math.abs(clv) * 0.6 + concentrationScore * 0.4)),
    distributionHypothesisScore: round4(clamp01(clv < -0.2 ? Math.abs(clv) * 0.65 + absorption * 0.35 : absorption * 0.25)),
    accumulationHypothesisScore: round4(clamp01(clv > 0.2 ? clv * 0.65 + absorption * 0.35 : absorption * 0.25)),
    epistemicKind: 'HYPOTHESIS',
    identityDisclaimer:
      'Probabilistic market-behaviour hypothesis only; participant identity/intent cannot be established from market data alone.',
  };

  // XMIE-04: Structural Event Reconstruction
  const eventReconstructions: StructuralEventReconstruction[] = representation.eventNodes.map((ev) => ({
    eventId: ev.eventId,
    initialConditions: `Regime=${previousRegime}, Liquidity=${stressLevel}, Vol=${volPct.toFixed(1)}%`,
    observableChanges: [ev.label, `Observed spread ${spreadBps.toFixed(1)} bps`],
    intermediateState: discovery.clusterLabel,
    resultingCondition: `Current regime=${currentRegime}, ${discovery.anomalies.length} structural anomaly(ies)`,
    uncertainty: representation.provenance.uncertainty,
  }));

  // XMIE-10: Market Structure Genealogy
  const genealogy: StructureGenealogyNode[] = temporal.history.slice(-8).map((h, idx, arr) => ({
    sequenceIndex: idx,
    stateId: h.stateId,
    timestampIso: h.availableAtIso,
    regime: h.regime,
    transitionNote:
      idx === 0
        ? 'Sequence baseline'
        : arr[idx - 1].regime !== h.regime
        ? `Transitioned from ${arr[idx - 1].regime} -> ${h.regime}`
        : `Persisted in ${h.regime}`,
  }));

  const flowBias: MarketStructureContext['flowBias'] =
    participantBehaviour.accumulationHypothesisScore >= 0.55
      ? 'ACCUMULATION_LIKE'
      : participantBehaviour.distributionHypothesisScore >= 0.55
      ? 'DISTRIBUTION_LIKE'
      : 'BALANCED';

  const observation: MarketStructureObservation = {
    contractType: 'MarketStructureObservation',
    schemaVersion: CNM_SCHEMA_VERSION,
    observationId: `OBS-${representation.provenance.artifactId.slice(-8)}`,
    instrument: input.symbol,
    venue: input.venue,
    timeframe: input.timeframe,
    observedAtIso: representation.provenance.sourceTimestampIso,
    availableAtIso: input.asOfTimestampIso,
    freshnessMs: Math.max(0, Date.parse(input.asOfTimestampIso) - Date.parse(representation.provenance.sourceTimestampIso)),
    dataQualityScore: round4(representation.provenance.confidence * 100),
    provenance: representation.provenance.sourceId,
    epistemicKind: 'DERIVED_FEATURE',
    metrics: {
      spreadBps: round4(spreadBps),
      liquidityScore: round4(liqScore),
      volatilityPct: round4(volPct),
      anomalyCount: discovery.anomalies.length,
      independentAnalogues: similarity.independentEpisodeCount,
    },
  };

  const context: MarketStructureContext = {
    contractType: 'MarketStructureContext',
    schemaVersion: CNM_SCHEMA_VERSION,
    contextId: `CTX-${representation.provenance.artifactId.slice(-8)}`,
    instrument: input.symbol,
    timeframe: input.timeframe,
    asOfIso: input.asOfTimestampIso,
    regime: currentRegime,
    liquidityStress: stressLevel,
    flowBias,
    anomalyActive: discovery.anomalies.length > 0,
    crossMarketAlignment: alignment,
    uncertainty: representation.provenance.uncertainty,
    cnmAvailability: 'AVAILABLE',
  };

  const summaryLine = `Regime=${currentRegime} | Liquidity=${stressLevel} | Flow=${flowBias} | Anomalies=${discovery.anomalies.length} | Analogues=${similarity.independentEpisodeCount} ep.`;

  return {
    observation,
    context,
    liquidityTopology,
    regimeEvolution,
    crossMarket,
    participantBehaviour,
    eventReconstructions,
    genealogy,
    summaryLine,
  };
}

// ---------------------------------------------------------------------------
// Doc 1 Sec 2.1 + Doc 2 Sec 2 & Sec 7: Capability Audit Inventory & XM-001..XM-110 Crosswalk
// ---------------------------------------------------------------------------

export const XMIE_TO_ATLAS_CAPABILITY_INVENTORY: readonly CnmEngineCrosswalkRecord[] = [
  {
    xmRange: 'XM-001..XM-012',
    capabilityDomain: 'Market Structure & Flow Deconstruction (XMIE-01)',
    atlasOwnerModule: 'MCDE + SMC + SOI Engines',
    repositoryPath: 'src/domain/mcdeEngine.ts, src/domain/smcStructureEngine.ts, src/domain/soiEngine.ts',
    classification: 'EXISTING_INCOMPLETE',
    treatment: 'ENHANCE',
    consumers: ['CNM-01/02', 'EADI-01', 'Decision Intelligence'],
    notes: 'Candle decomposition, SMC swings, and sessions already exist; enhanced with CNM-01/02 8-dimension canonical decomposition and epistemic separation.',
  },
  {
    xmRange: 'XM-013..XM-024',
    capabilityDomain: 'Shared Market Structure Memory (XMIE-02)',
    atlasOwnerModule: 'Shared MSM (CNM Subsystem)',
    repositoryPath: 'src/domain/cnm/marketStructureMemory.ts',
    classification: 'MISSING',
    treatment: 'INTRODUCE',
    consumers: ['CNM-05', 'EADI-08', 'Validation Intel', 'UI Research'],
    notes: 'VSIE graph & audit chain existed, but point-in-time structural analogue memory with episode deduplication and adverse-preserving decay was missing.',
  },
  {
    xmRange: 'XM-025..XM-036',
    capabilityDomain: 'Relationship & Cross-Market Intelligence (XMIE-03 / XMIE-07)',
    atlasOwnerModule: 'Global Intelligence + CNM-03',
    repositoryPath: 'src/domain/globalIntelligenceEngine.ts, src/domain/cnm/cnmModules.ts',
    classification: 'POORLY_INTEGRATED',
    treatment: 'IMPROVE_INTEGRATION',
    consumers: ['EADI-02', 'Decision Intelligence', 'Unified Attendance'],
    notes: 'Macro divergence and cross-asset checks existed; enhanced with Pearson/Spearman nonlinear gap, lag-1 temporal precedence, and causation disclaimers.',
  },
  {
    xmRange: 'XM-037..XM-048',
    capabilityDomain: 'Event Interpretation & Reconstruction (CMIRE / REPI / XMIE-04)',
    atlasOwnerModule: 'Fundamental Events + CIEE + CNM-05/07',
    repositoryPath: 'src/domain/fundamentalEvents.ts, src/domain/ciee/, src/domain/cnm/xmieEnhancements.ts',
    classification: 'EXISTING_INCOMPLETE',
    treatment: 'ENHANCE',
    consumers: ['MSM', 'EADI-02', 'Unified Attendance'],
    notes: 'Economic calendar & CIEE event detectors existed; enhanced with initial-to-resulting structural event reconstruction and uncertainty preservation.',
  },
  {
    xmRange: 'XM-049..XM-060',
    capabilityDomain: 'Liquidity Topology & Sweep Intelligence (XMIE-05)',
    atlasOwnerModule: 'SOI Liquidity + Liquidity Sweep POC',
    repositoryPath: 'src/domain/liquiditySweepPocStrategies.ts, src/domain/cnm/xmieEnhancements.ts',
    classification: 'EXISTING_INCOMPLETE',
    treatment: 'ENHANCE',
    consumers: ['EADI-02', 'CNM-06 Anomaly Detection', 'Decision Intel'],
    notes: 'Spread z-score & sweep strategies existed; enhanced with concentration, fragmentation, withdrawal detection, and explicit observed-vs-inferred hidden liquidity guard.',
  },
  {
    xmRange: 'XM-061..XM-072',
    capabilityDomain: 'Market Regime Evolution & Genealogy (XMIE-06 / XMIE-10)',
    atlasOwnerModule: 'ARATE Engine + Quant Analytics',
    repositoryPath: 'src/domain/arateEngine.ts, src/domain/quantAnalytics.ts',
    classification: 'EXISTING_EFFECTIVE',
    treatment: 'PRESERVE',
    consumers: ['CNM-05', 'EADI-02', 'Risk Guardian Context'],
    notes: 'ARATE HMM filter & hysteresis preserved verbatim; enriched via CNM-05 point-in-time transition tracking, instability score, and genealogy chain.',
  },
  {
    xmRange: 'XM-073..XM-084',
    capabilityDomain: 'Participant Behaviour Hypotheses (XMIE-08)',
    atlasOwnerModule: 'MCDE + Order Flow Analytics',
    repositoryPath: 'src/domain/cnm/xmieEnhancements.ts',
    classification: 'MISSING',
    treatment: 'INTRODUCE',
    consumers: ['CNM-01', 'XMIE Anomaly Detection', 'Research Views'],
    notes: 'Added strictly probabilistic accumulation/distribution/absorption hypotheses with explicit non-identity disclaimer.',
  },
  {
    xmRange: 'XM-085..XM-096',
    capabilityDomain: 'Structural Anomaly & Dependency Discovery (CNM-04/06 / XMIE-09)',
    atlasOwnerModule: 'CNM Core Subsystem',
    repositoryPath: 'src/domain/cnm/cnmModules.ts',
    classification: 'MISSING',
    treatment: 'INTRODUCE',
    consumers: ['Unified Attendance', 'AACI Alerts', 'Validation Intel'],
    notes: 'Detects flat-price liquidity deterioration, abnormal spread-to-range, flow/price divergence, cross-market dislocation, and circular dependency cycles via DFS.',
  },
  {
    xmRange: 'XM-097..XM-104',
    capabilityDomain: 'EADI Predictive Uncertainty, Counterfactuals & Failure Intel (EADI-01..08)',
    atlasOwnerModule: 'EADI Enhancement Layer',
    repositoryPath: 'src/domain/cnm/eadiEnhancements.ts',
    classification: 'UNVALIDATED',
    treatment: 'ESTABLISH_VALIDATION',
    consumers: ['Decision Intelligence', 'MLOps Registry', 'QRL Lab'],
    notes: 'Adds Wilson 95% CI, ECE <= 0.05, PSI nominal/watch/quarantine, DSR >= 0.95, <30 OOS UNVERIFIED gate (zero size), what-if counterfactuals, and failure diagnostics.',
  },
  {
    xmRange: 'XM-105..XM-110',
    capabilityDomain: 'Governance, Risk Independence & Failure Isolation (CNM-08)',
    atlasOwnerModule: 'Risk Guardian + Unified Attendance + CNM-08',
    repositoryPath: 'src/domain/riskAuthorization.ts, src/domain/intelligenceUtilization.ts, src/domain/cnm/cnmModules.ts',
    classification: 'EXISTING_EFFECTIVE',
    treatment: 'PRESERVE',
    consumers: ['All ATLAS Modules'],
    notes: 'Risk Guardian remains independent sole capital authorizer; ATLAS_LIVE_TRADING_ENABLED=false hard-locked; CNM failure degrades safely without fabricated results.',
  },
];

export const CNM_CAPABILITY_SUMMARY = {
  totalXmFunctionsMapped: 110,
  totalCrosswalkGroups: XMIE_TO_ATLAS_CAPABILITY_INVENTORY.length,
  separateXmEngineCreated: false,
  separateCnmSubsystemEstablished: true,
  cnmInternalModulesCount: 8,
  eadiEnhancementModulesCount: 8,
  xmieCapabilitiesCount: 10,
  riskGuardianIndependent: true,
  liveTradingHardLocked: true,
} as const;
