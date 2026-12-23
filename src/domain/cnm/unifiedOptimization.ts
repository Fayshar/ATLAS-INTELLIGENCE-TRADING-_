// Pure Domain Layer — Unified Cross-System Intelligence Optimization Architecture (ATLAS-OPT v1.0)
//
// Unifies four coupled capabilities as ONE cross-system optimization capability
// (NOT a separate isolated intelligence engine):
//   1. Selective Attention    — ranks dimensions & modules by salience, novelty, stress & reliability
//   2. Dynamic Pruning        — safely attenuates, compresses, defers, or skips low-value work (reversible)
//   3. Adaptive Computation   — allocates compute tier & depth proportional to market stress & uncertainty
//   4. Conditional Execution  — gates which analytical paths execute, lightweight-run, defer, or skip
//
// Non-Negotiable Governance Invariants:
//   - Protected safety targets (Risk Guardian, Kill Switch, Live Hard Lock, Audit Chain,
//     Data Quality Gate, Adverse Memory Records, Active Stress/Macro Sentinels) can NEVER
//     be pruned, attenuated, deferred, or skipped under ANY budget or latency pressure.
//   - Pruning is non-destructive and immediately reversible via explicit re-entry wake triggers.
//   - On optimizer failure/unavailability, ATLAS fails safe to EXHAUSTIVE / RETAIN_FULL.
//   - ATLAS_LIVE_TRADING_ENABLED=false remains hard-locked.
//
// Strictly Zero I/O, Zero process.env, Zero Node/React/Express imports.

import { sha256Hex } from '../auditChain.ts';
import type {
  DependencyGraph,
  MarketMemoryRecord,
  RelationshipMap,
  StructuralRepresentation,
} from './cnmContracts.ts';
import { clamp01, type StructuralDiscoveryResult } from './cnmModules.ts';

export const OPTIMIZATION_SCHEMA_VERSION = '1.0.0' as const;

// ---------------------------------------------------------------------------
// 1. Governance Locks & Immutable Protected Safety Floor
// ---------------------------------------------------------------------------

export const PROTECTED_SAFETY_TARGETS = [
  'RISK_GUARDIAN',
  'KILL_SWITCH',
  'LIVE_TRADING_HARD_LOCK',
  'AUDIT_CHAIN',
  'DATA_QUALITY_AND_FRESHNESS_GATE',
  'ADVERSE_MEMORY_RECORDS',
] as const;

export type ProtectedSafetyTargetId = (typeof PROTECTED_SAFETY_TARGETS)[number];

export interface OptimizationHardLocks {
  readonly liveTradingEnabled: false;
  readonly riskGuardianPrunable: false;
  readonly killSwitchPrunable: false;
  readonly auditChainPrunable: false;
  readonly adverseMemoryDeletable: false;
  readonly destructivePruningPermitted: false;
  readonly failSafeFallbackTier: 'EXHAUSTIVE';
  readonly protectedTargets: readonly ProtectedSafetyTargetId[];
}

export const OPTIMIZATION_HARD_LOCKS: OptimizationHardLocks = {
  liveTradingEnabled: false,
  riskGuardianPrunable: false,
  killSwitchPrunable: false,
  auditChainPrunable: false,
  adverseMemoryDeletable: false,
  destructivePruningPermitted: false,
  failSafeFallbackTier: 'EXHAUSTIVE',
  protectedTargets: PROTECTED_SAFETY_TARGETS,
};

// ---------------------------------------------------------------------------
// 2. Unified Optimization Contracts
// ---------------------------------------------------------------------------

export type ComputeTier = 'MINIMAL' | 'STANDARD' | 'ELEVATED' | 'EXHAUSTIVE';

export type OptimizationTargetKind =
  | 'SAFETY_GATE'
  | 'FEATURE'
  | 'RELATIONSHIP_EDGE'
  | 'MODULE_PATH'
  | 'MEMORY_ANALOGUE'
  | 'ATTENDANCE_SIGNAL';

export type PruningAction =
  | 'RETAIN_FULL'
  | 'COMPRESS'
  | 'ATTENUATE'
  | 'DEFER'
  | 'PRUNE_COMPUTE';

export type ConditionalExecutionGate =
  | 'RUN_IMMEDIATELY'
  | 'RUN_LIGHTWEIGHT'
  | 'DEFER_NEXT_CYCLE'
  | 'SKIP_SAFE';

export type AttentionBand =
  | 'PRIMARY_FOCUS'
  | 'SECONDARY_MONITOR'
  | 'PERIPHERAL_CANDIDATE';

export interface AttentionAllocationItem {
  targetId: string;
  targetKind: OptimizationTargetKind;
  domain: string;
  salienceScore: number; // [0, 1]
  regimeRelevance: number; // [0, 1]
  uncertaintyValue: number; // [0, 1]
  freshnessScore: number; // [0, 1]
  attentionWeight: number; // normalized share across scored targets
  band: AttentionBand;
}

export interface UnifiedOptimizationDecision {
  targetId: string;
  label: string;
  targetKind: OptimizationTargetKind;
  ownerModule: string;
  safetyProtected: boolean;
  attentionScore: number; // [0, 1]
  attentionBand: AttentionBand;
  pruningAction: PruningAction;
  executionGate: ConditionalExecutionGate;
  estimatedComputeCost: number; // relative units
  retainedComputeCost: number; // relative units after action
  estimatedSavingsPct: number; // [0, 100]
  expectedInformationLoss: number; // [0, 1]
  reversibility: 'IMMUTABLE_PROTECTED' | 'IMMEDIATELY_REVERSIBLE';
  reEntryTrigger: string;
  reason: string;
}

export interface AdaptiveComputationBudget {
  tier: ComputeTier;
  requestedTier: ComputeTier | 'AUTO';
  autoEscalatedReason: string | null;
  totalBudgetUnits: number;
  allocatedUnits: number;
  savedUnits: number;
  savingsPct: number;
  cnmDecompositionDepth: 1 | 2 | 3;
  msmRetrievalTopK: number;
  runCounterfactuals: boolean;
  runLagRelationshipScan: boolean;
  runDeepEventReconstruction: boolean;
  moduleDepthByDomain: Record<string, 'SHALLOW' | 'BALANCED' | 'DEEP'>;
}

export interface OptimizationArchitecturePillar {
  id: 'SELECTIVE_ATTENTION' | 'DYNAMIC_PRUNING' | 'ADAPTIVE_COMPUTATION' | 'CONDITIONAL_EXECUTION';
  title: string;
  role: string;
  sharedInputs: string[];
  outputs: string[];
  atlasIntegrationPoints: string[];
  safetyBoundary: string;
}

export interface UnifiedOptimizationInput {
  asOfTimestampIso: string;
  symbol: string;
  timeframe: string;
  representation: StructuralRepresentation;
  relationshipMap: RelationshipMap;
  dependencyGraph: DependencyGraph;
  discovery: StructuralDiscoveryResult;
  memoryRecords?: MarketMemoryRecord[];
  featureDriftPsi?: number;
  volatilityAnnualizedPct?: number;
  liquidityStress?: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  macroEventActive?: boolean;
  regimeChanged?: boolean;
  latencyPressure?: number; // [0, 1] 0=idle, 1=saturated
  requestedTier?: ComputeTier | 'AUTO';
  simulateOptimizerFailure?: boolean;
}

export interface UnifiedOptimizationPlan {
  contractType: 'UnifiedOptimizationPlan';
  schemaVersion: typeof OPTIMIZATION_SCHEMA_VERSION;
  planId: string;
  asOfTimestampIso: string;
  symbol: string;
  availability: 'ACTIVE' | 'FAIL_SAFE_EXHAUSTIVE';
  failureReason: string | null;
  hardLocks: OptimizationHardLocks;
  budget: AdaptiveComputationBudget;
  attentionAllocations: AttentionAllocationItem[];
  decisions: UnifiedOptimizationDecision[];
  summary: {
    totalTargets: number;
    retainedFullCount: number;
    compressedOrAttenuatedCount: number;
    deferredCount: number;
    prunedComputeCount: number;
    protectedSafetyCount: number;
    protectedSafetyViolations: 0;
    adverseMemoryPreservedCount: number;
    estimatedComputeSavingsPct: number;
    meanInformationLoss: number;
    efficiencyScore: number; // [0, 100] balances savings vs low info loss
  };
  contentHash: string;
}

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10000) / 10000;
}

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

// ---------------------------------------------------------------------------
// 3. Architecture Reference Spec (Single Unified Design, Zero Silos)
// ---------------------------------------------------------------------------

export const UNIFIED_OPTIMIZATION_PILLARS: readonly OptimizationArchitecturePillar[] = [
  {
    id: 'SELECTIVE_ATTENTION',
    title: 'Selective Attention',
    role: 'Scores and ranks intelligence dimensions, features, and analytical modules by salience, regime relevance, freshness, and uncertainty-reduction value.',
    sharedInputs: ['CNM-01 representation', 'CNM-03 relationship stability', 'CNM-06 anomalies', 'ARATE regime', 'Macro event state'],
    outputs: ['Normalized attention weights', 'Primary / Secondary / Peripheral focus bands'],
    atlasIntegrationPoints: ['src/domain/cnm/unifiedOptimization.ts', 'src/domain/intelligenceUtilization.ts'],
    safetyBoundary: 'Never reduces safety gate weight below mandatory floor.',
  },
  {
    id: 'DYNAMIC_PRUNING',
    title: 'Dynamic Pruning (Cross-System)',
    role: 'Reversibly attenuates, compresses, defers, or skips redundant features, weak/collinear edges, overlapping memory windows, and low-salience analytical compute.',
    sharedInputs: ['Attention scores', 'Redundant collinear pairs', 'PSI drift status', 'Episode duplicate flags', 'Latency pressure'],
    outputs: ['Reversible pruning decisions', 'Explicit re-entry wake triggers', 'Zero-loss adverse record preservation'],
    atlasIntegrationPoints: ['src/domain/cnm/cnmModules.ts', 'src/domain/cnm/marketStructureMemory.ts', 'src/domain/cnm/eadiEnhancements.ts'],
    safetyBoundary: 'Never prunes Risk Guardian, Kill Switch, Live Lock, Audit Chain, Data Quality Gate, or adverse MSM history.',
  },
  {
    id: 'ADAPTIVE_COMPUTATION',
    title: 'Adaptive Computation',
    role: 'Selects compute tier (MINIMAL / STANDARD / ELEVATED / EXHAUSTIVE) and allocates per-module depth proportional to market stress, uncertainty, and regime novelty.',
    sharedInputs: ['Liquidity stress', 'Anomaly count', 'Volatility regime', 'PSI quarantine state', 'Epistemic uncertainty'],
    outputs: ['Compute unit budget', 'CNM decomposition depth', 'MSM topK', 'Counterfactual / lag-scan flags'],
    atlasIntegrationPoints: ['src/domain/cnm/cnmModules.ts', 'src/server/services/cnmService.ts'],
    safetyBoundary: 'Auto-escalates to EXHAUSTIVE on stress, discontinuities, or optimizer errors.',
  },
  {
    id: 'CONDITIONAL_EXECUTION',
    title: 'Conditional Execution',
    role: 'Translates attention, pruning, and compute budget into explicit execution gates per analytical path (RUN_IMMEDIATELY / RUN_LIGHTWEIGHT / DEFER_NEXT_CYCLE / SKIP_SAFE).',
    sharedInputs: ['Pruning action', 'Compute tier', 'Dependency criticality (CNM-04)', 'Protected safety flags'],
    outputs: ['Deterministic per-path execution schedule', 'Auditable skip/defer reasons & wake conditions'],
    atlasIntegrationPoints: ['src/server/services/cnmService.ts', 'src/server/routes/cnm.routes.ts'],
    safetyBoundary: 'Fail-safe defaults to RUN_IMMEDIATELY on any missing or degraded optimizer signal.',
  },
] as const;

// ---------------------------------------------------------------------------
// 4. Unified 4-Pillar Optimization Planner
// ---------------------------------------------------------------------------

function resolveComputeTier(params: {
  requestedTier: ComputeTier | 'AUTO';
  liquidityStress: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  anomalyCount: number;
  psi: number;
  regimeChanged: boolean;
  macroEventActive: boolean;
  uncertainty: number;
  volatilityPct: number;
  latencyPressure: number;
}): { tier: ComputeTier; autoEscalatedReason: string | null } {
  const {
    requestedTier,
    liquidityStress,
    anomalyCount,
    psi,
    regimeChanged,
    macroEventActive,
    uncertainty,
    volatilityPct,
    latencyPressure,
  } = params;

  // Non-negotiable safety escalation overrides any requested MINIMAL/STANDARD tier
  if (liquidityStress === 'CRITICAL' || psi > 0.25 || anomalyCount >= 3) {
    return {
      tier: 'EXHAUSTIVE',
      autoEscalatedReason:
        liquidityStress === 'CRITICAL'
          ? 'Auto-escalated to EXHAUSTIVE due to CRITICAL liquidity stress.'
          : psi > 0.25
          ? `Auto-escalated to EXHAUSTIVE due to PSI drift quarantine (${psi.toFixed(3)} > 0.25).`
          : `Auto-escalated to EXHAUSTIVE due to ${anomalyCount} concurrent structural anomalies.`,
    };
  }

  if (requestedTier !== 'AUTO') {
    return { tier: requestedTier, autoEscalatedReason: null };
  }

  if (
    liquidityStress === 'HIGH' ||
    regimeChanged ||
    macroEventActive ||
    psi >= 0.1 ||
    anomalyCount >= 1 ||
    uncertainty >= 0.45 ||
    volatilityPct >= 42
  ) {
    return {
      tier: 'ELEVATED',
      autoEscalatedReason:
        'Elevated compute allocated for active anomaly, regime transition, macro window, or drift watch.',
    };
  }

  if (latencyPressure >= 0.72 && uncertainty < 0.28 && anomalyCount === 0 && !macroEventActive) {
    return {
      tier: 'MINIMAL',
      autoEscalatedReason: 'Latency pressure elevated in calm equilibrium — safe minimal tier active.',
    };
  }

  return { tier: 'STANDARD', autoEscalatedReason: null };
}

function costMultiplierForAction(action: PruningAction): number {
  switch (action) {
    case 'RETAIN_FULL':
      return 1.0;
    case 'COMPRESS':
      return 0.55;
    case 'ATTENUATE':
      return 0.4;
    case 'DEFER':
      return 0.15;
    case 'PRUNE_COMPUTE':
      return 0.0;
  }
}

function gateForAction(action: PruningAction, protectedFlag: boolean): ConditionalExecutionGate {
  if (protectedFlag) return 'RUN_IMMEDIATELY';
  switch (action) {
    case 'RETAIN_FULL':
      return 'RUN_IMMEDIATELY';
    case 'COMPRESS':
    case 'ATTENUATE':
      return 'RUN_LIGHTWEIGHT';
    case 'DEFER':
      return 'DEFER_NEXT_CYCLE';
    case 'PRUNE_COMPUTE':
      return 'SKIP_SAFE';
  }
}

export function buildUnifiedOptimizationPlan(
  input: UnifiedOptimizationInput
): UnifiedOptimizationPlan {
  const requestedTier: ComputeTier | 'AUTO' = input.requestedTier ?? 'AUTO';
  const psi = Number.isFinite(input.featureDriftPsi) ? Math.max(0, input.featureDriftPsi!) : 0.06;
  const volPct = Number.isFinite(input.volatilityAnnualizedPct) ? Math.max(0, input.volatilityAnnualizedPct!) : 24;
  const latencyPressure = clamp01(input.latencyPressure ?? 0.2);
  const liqStress = input.liquidityStress ?? 'LOW';
  const anomalyCount = input.discovery.anomalies.length;
  const regimeChanged = Boolean(input.regimeChanged);
  const macroActive = Boolean(input.macroEventActive);
  const uncertainty = clamp01(input.representation.provenance.uncertainty);

  // Failure Isolation: optimizer error NEVER suppresses intelligence or safety checks!
  if (input.simulateOptimizerFailure) {
    const safeTargets: UnifiedOptimizationDecision[] = PROTECTED_SAFETY_TARGETS.map((id) => ({
      targetId: id,
      label: id.replace(/_/g, ' '),
      targetKind: 'SAFETY_GATE',
      ownerModule: 'ATLAS_GOVERNANCE_CORE',
      safetyProtected: true,
      attentionScore: 1,
      attentionBand: 'PRIMARY_FOCUS',
      pruningAction: 'RETAIN_FULL',
      executionGate: 'RUN_IMMEDIATELY',
      estimatedComputeCost: 5,
      retainedComputeCost: 5,
      estimatedSavingsPct: 0,
      expectedInformationLoss: 0,
      reversibility: 'IMMUTABLE_PROTECTED',
      reEntryTrigger: 'Always active (cannot be pruned)',
      reason: 'Optimizer unavailable — fail-safe EXHAUSTIVE posture enforces full execution.',
    }));
    const hash = sha256Hex(JSON.stringify({ failSafe: true, asOf: input.asOfTimestampIso, symbol: input.symbol }));
    return {
      contractType: 'UnifiedOptimizationPlan',
      schemaVersion: OPTIMIZATION_SCHEMA_VERSION,
      planId: `OPT-FS-${hash.slice(0, 10).toUpperCase()}`,
      asOfTimestampIso: input.asOfTimestampIso,
      symbol: input.symbol,
      availability: 'FAIL_SAFE_EXHAUSTIVE',
      failureReason: 'Optimizer unavailable — defaulted safely to EXHAUSTIVE / RETAIN_FULL with zero pruned evidence.',
      hardLocks: OPTIMIZATION_HARD_LOCKS,
      budget: {
        tier: 'EXHAUSTIVE',
        requestedTier,
        autoEscalatedReason: 'Fail-safe fallback on optimizer failure.',
        totalBudgetUnits: 100,
        allocatedUnits: 100,
        savedUnits: 0,
        savingsPct: 0,
        cnmDecompositionDepth: 3,
        msmRetrievalTopK: 15,
        runCounterfactuals: true,
        runLagRelationshipScan: true,
        runDeepEventReconstruction: true,
        moduleDepthByDomain: {
          CNM: 'DEEP',
          EADI: 'DEEP',
          XMIE: 'DEEP',
          MSM: 'DEEP',
          RISK_GUARDIAN: 'DEEP',
        },
      },
      attentionAllocations: [],
      decisions: safeTargets,
      summary: {
        totalTargets: safeTargets.length,
        retainedFullCount: safeTargets.length,
        compressedOrAttenuatedCount: 0,
        deferredCount: 0,
        prunedComputeCount: 0,
        protectedSafetyCount: safeTargets.length,
        protectedSafetyViolations: 0,
        adverseMemoryPreservedCount: (input.memoryRecords ?? []).filter((r) => r.adverseRecord).length,
        estimatedComputeSavingsPct: 0,
        meanInformationLoss: 0,
        efficiencyScore: 100,
      },
      contentHash: hash,
    };
  }

  const { tier, autoEscalatedReason } = resolveComputeTier({
    requestedTier,
    liquidityStress: liqStress,
    anomalyCount,
    psi,
    regimeChanged,
    macroEventActive: macroActive,
    uncertainty,
    volatilityPct: volPct,
    latencyPressure,
  });

  const decisions: UnifiedOptimizationDecision[] = [];
  const rawAttention: Array<Omit<AttentionAllocationItem, 'attentionWeight' | 'band'>> = [];

  const registerTarget = (spec: {
    targetId: string;
    label: string;
    targetKind: OptimizationTargetKind;
    ownerModule: string;
    domain: string;
    safetyProtected: boolean;
    salience: number;
    regimeRelevance: number;
    uncertaintyValue: number;
    freshness: number;
    computeCost: number;
    pruningAction: PruningAction;
    infoLoss: number;
    reEntryTrigger: string;
    reason: string;
  }) => {
    const action: PruningAction = spec.safetyProtected ? 'RETAIN_FULL' : spec.pruningAction;
    const costMult = costMultiplierForAction(action);
    const retainedCost = round4(spec.computeCost * costMult);
    const savingsPct = spec.computeCost > 0 ? round1(((spec.computeCost - retainedCost) / spec.computeCost) * 100) : 0;
    const attScore = spec.safetyProtected
      ? 1.0
      : round4(clamp01(spec.salience * 0.4 + spec.regimeRelevance * 0.25 + spec.uncertaintyValue * 0.2 + spec.freshness * 0.15));
    const band: AttentionBand =
      spec.safetyProtected || attScore >= 0.65
        ? 'PRIMARY_FOCUS'
        : attScore >= 0.38
        ? 'SECONDARY_MONITOR'
        : 'PERIPHERAL_CANDIDATE';

    rawAttention.push({
      targetId: spec.targetId,
      targetKind: spec.targetKind,
      domain: spec.domain,
      salienceScore: round4(clamp01(spec.salience)),
      regimeRelevance: round4(clamp01(spec.regimeRelevance)),
      uncertaintyValue: round4(clamp01(spec.uncertaintyValue)),
      freshnessScore: round4(clamp01(spec.freshness)),
    });

    decisions.push({
      targetId: spec.targetId,
      label: spec.label,
      targetKind: spec.targetKind,
      ownerModule: spec.ownerModule,
      safetyProtected: spec.safetyProtected,
      attentionScore: attScore,
      attentionBand: band,
      pruningAction: action,
      executionGate: gateForAction(action, spec.safetyProtected),
      estimatedComputeCost: spec.computeCost,
      retainedComputeCost: retainedCost,
      estimatedSavingsPct: savingsPct,
      expectedInformationLoss: spec.safetyProtected || action === 'RETAIN_FULL' ? 0 : round4(clamp01(spec.infoLoss)),
      reversibility: spec.safetyProtected ? 'IMMUTABLE_PROTECTED' : 'IMMEDIATELY_REVERSIBLE',
      reEntryTrigger: spec.safetyProtected ? 'Always active (immutable safety floor)' : spec.reEntryTrigger,
      reason: spec.safetyProtected ? `Protected safety target — ${spec.reason}` : spec.reason,
    });
  };

  // A. Immutable Protected Safety Gates (NEVER PRUNABLE)
  for (const id of PROTECTED_SAFETY_TARGETS) {
    registerTarget({
      targetId: id,
      label: id.replace(/_/g, ' '),
      targetKind: 'SAFETY_GATE',
      ownerModule: 'ATLAS_GOVERNANCE_CORE',
      domain: 'GOVERNANCE',
      safetyProtected: true,
      salience: 1,
      regimeRelevance: 1,
      uncertaintyValue: 1,
      freshness: 1,
      computeCost: 4,
      pruningAction: 'RETAIN_FULL',
      infoLoss: 0,
      reEntryTrigger: 'Always active',
      reason: 'Mandatory independent safety/governance invariant.',
    });
  }

  // B. Conditional Module Paths (CNM / XMIE / EADI / MSM)
  const isCalm = tier === 'MINIMAL' || (tier === 'STANDARD' && anomalyCount === 0 && !macroActive && liqStress === 'LOW');
  const isExhaustive = tier === 'EXHAUSTIVE';

  registerTarget({
    targetId: 'MOD_LIQUIDITY_TOPOLOGY',
    label: 'Liquidity Topology & Withdrawal Sentinel',
    targetKind: 'MODULE_PATH',
    ownerModule: 'XMIE-05 / SOI',
    domain: 'LIQUIDITY',
    safetyProtected: liqStress === 'HIGH' || liqStress === 'CRITICAL',
    salience: liqStress === 'CRITICAL' ? 1 : liqStress === 'HIGH' ? 0.92 : liqStress === 'MODERATE' ? 0.65 : 0.45,
    regimeRelevance: 0.85,
    uncertaintyValue: 0.6,
    freshness: 0.95,
    computeCost: 10,
    pruningAction: tier === 'MINIMAL' ? 'COMPRESS' : 'RETAIN_FULL',
    infoLoss: tier === 'MINIMAL' ? 0.08 : 0,
    reEntryTrigger: 'Spread > 8 bps or liquidityScore < 0.60',
    reason: liqStress === 'LOW' && tier === 'MINIMAL' ? 'Compressed depth scan in calm deep-liquidity conditions.' : 'Full topology evaluation active.',
  });

  registerTarget({
    targetId: 'MOD_CNM_DEEP_DECONSTRUCTION',
    label: 'CNM-02 Deep Recursive Decomposition',
    targetKind: 'MODULE_PATH',
    ownerModule: 'CNM-02',
    domain: 'CNM',
    safetyProtected: false,
    salience: anomalyCount > 0 ? 0.85 : uncertainty >= 0.4 ? 0.72 : 0.34,
    regimeRelevance: regimeChanged ? 0.9 : 0.45,
    uncertaintyValue: uncertainty,
    freshness: 0.9,
    computeCost: 14,
    pruningAction: isExhaustive || anomalyCount > 0 || regimeChanged ? 'RETAIN_FULL' : tier === 'MINIMAL' ? 'DEFER' : tier === 'STANDARD' ? 'COMPRESS' : 'RETAIN_FULL',
    infoLoss: tier === 'MINIMAL' ? 0.14 : tier === 'STANDARD' ? 0.06 : 0,
    reEntryTrigger: 'Structural anomaly detected, uncertainty >= 0.40, or regime transition',
    reason: isCalm ? 'Top-level dimensions stable; deep leaf recursion compressed/deferred.' : 'Full hierarchical deconstruction required.',
  });

  registerTarget({
    targetId: 'MOD_RELATIONSHIP_LAG_SCAN',
    label: 'CNM-03 Nonlinear & Lag-1 Relationship Scan',
    targetKind: 'MODULE_PATH',
    ownerModule: 'CNM-03',
    domain: 'CNM',
    safetyProtected: false,
    salience: input.relationshipMap.changedCount > 0 ? 0.88 : 0.42,
    regimeRelevance: regimeChanged ? 0.85 : 0.5,
    uncertaintyValue: 0.5,
    freshness: 0.85,
    computeCost: 12,
    pruningAction:
      isExhaustive || input.relationshipMap.changedCount > 0 || tier === 'ELEVATED'
        ? 'RETAIN_FULL'
        : tier === 'MINIMAL'
        ? 'DEFER'
        : 'ATTENUATE',
    infoLoss: tier === 'MINIMAL' ? 0.12 : 0.05,
    reEntryTrigger: 'Any correlation shift >= 0.25 or volatility spike >= 35%',
    reason: input.relationshipMap.changedCount > 0 ? 'Relationship shift active — full scan retained.' : 'Stable correlations allow lighter lag sampling.',
  });

  registerTarget({
    targetId: 'MOD_EADI_COUNTERFACTUALS',
    label: 'EADI-05 Counterfactual Scenario Suite',
    targetKind: 'MODULE_PATH',
    ownerModule: 'EADI-05',
    domain: 'EADI',
    safetyProtected: false,
    salience: macroActive || anomalyCount > 0 || regimeChanged ? 0.82 : 0.28,
    regimeRelevance: regimeChanged ? 0.8 : 0.35,
    uncertaintyValue: uncertainty,
    freshness: 0.8,
    computeCost: 16,
    pruningAction:
      isExhaustive || macroActive || anomalyCount > 0 || regimeChanged
        ? 'RETAIN_FULL'
        : tier === 'MINIMAL'
        ? 'PRUNE_COMPUTE'
        : tier === 'STANDARD'
        ? 'DEFER'
        : 'RETAIN_FULL',
    infoLoss: tier === 'MINIMAL' ? 0.11 : tier === 'STANDARD' ? 0.06 : 0,
    reEntryTrigger: 'Macro event window active, regime transition, or operator request',
    reason: isCalm ? 'Skipped/deferred speculative what-if suite during calm equilibrium.' : 'Active scenario stress testing enabled.',
  });

  registerTarget({
    targetId: 'MOD_XMIE_EVENT_RECONSTRUCTION',
    label: 'XMIE-04 Structural Event Reconstruction',
    targetKind: 'MODULE_PATH',
    ownerModule: 'XMIE-04',
    domain: 'XMIE',
    safetyProtected: macroActive,
    salience: macroActive || input.representation.eventNodes.length > 0 ? 0.88 : 0.22,
    regimeRelevance: 0.55,
    uncertaintyValue: 0.45,
    freshness: 0.9,
    computeCost: 11,
    pruningAction:
      isExhaustive || macroActive || input.representation.eventNodes.length > 0
        ? 'RETAIN_FULL'
        : tier === 'MINIMAL' || tier === 'STANDARD'
        ? 'PRUNE_COMPUTE'
        : 'COMPRESS',
    infoLoss: input.representation.eventNodes.length === 0 ? 0.01 : 0.08,
    reEntryTrigger: 'Any new liquidity sweep, macro event, or regime transition node',
    reason: input.representation.eventNodes.length === 0 ? 'Zero active structural events in window — zero information loss.' : 'Active events require reconstruction.',
  });

  registerTarget({
    targetId: 'MOD_PARTICIPANT_BEHAVIOUR',
    label: 'XMIE-08 Participant Behaviour Hypotheses',
    targetKind: 'MODULE_PATH',
    ownerModule: 'XMIE-08',
    domain: 'XMIE',
    safetyProtected: false,
    salience: anomalyCount > 0 ? 0.72 : 0.3,
    regimeRelevance: 0.45,
    uncertaintyValue: 0.58,
    freshness: 0.75,
    computeCost: 9,
    pruningAction: isExhaustive || anomalyCount > 0 ? 'RETAIN_FULL' : tier === 'MINIMAL' ? 'PRUNE_COMPUTE' : 'ATTENUATE',
    infoLoss: tier === 'MINIMAL' ? 0.07 : 0.04,
    reEntryTrigger: 'Order-flow/price divergence anomaly or absorption score >= 0.55',
    reason: anomalyCount > 0 ? 'Flow anomalies warrant behavioural hypotheses.' : 'Secondary hypothesis stream attenuated in calm conditions.',
  });

  // C. Dynamic Feature Pruning (from CNM-06 collinear redundancy pairs)
  for (const pair of input.discovery.redundantFeaturePairs.slice(0, 4)) {
    registerTarget({
      targetId: `FEAT_REDUNDANT_${pair.featureB.toUpperCase()}`,
      label: `Redundant feature: ${pair.featureB} (~${pair.featureA})`,
      targetKind: 'FEATURE',
      ownerModule: 'EADI-01 / CNM-06',
      domain: 'EADI',
      safetyProtected: false,
      salience: 0.18,
      regimeRelevance: 0.25,
      uncertaintyValue: 0.15,
      freshness: 0.9,
      computeCost: 4,
      pruningAction: isExhaustive ? 'ATTENUATE' : 'PRUNE_COMPUTE',
      infoLoss: round4(Math.max(0.01, 1 - pair.absCorr)),
      reEntryTrigger: `|corr(${pair.featureA}, ${pair.featureB})| drops below 0.75`,
      reason: `Collinear redundancy detected (|r|=${pair.absCorr.toFixed(2)} >= 0.88); retained ${pair.featureA} as representative.`,
    });
  }

  // D. Relationship Edge Pruning (weak stable edges, never shifted/anomalous!)
  for (const edge of input.relationshipMap.edges) {
    if (!edge.changeDetected && edge.strength < 0.18 && edge.lagBars === 0) {
      registerTarget({
        targetId: `EDGE_${edge.relationshipId}`,
        label: `Weak edge: ${edge.sourceVar} → ${edge.targetVar}`,
        targetKind: 'RELATIONSHIP_EDGE',
        ownerModule: 'CNM-03',
        domain: 'CNM',
        safetyProtected: false,
        salience: round4(edge.strength),
        regimeRelevance: 0.2,
        uncertaintyValue: 0.25,
        freshness: 0.85,
        computeCost: 3,
        pruningAction: isExhaustive ? 'RETAIN_FULL' : tier === 'MINIMAL' ? 'PRUNE_COMPUTE' : 'ATTENUATE',
        infoLoss: 0.03,
        reEntryTrigger: 'Edge strength >= 0.28 or regime shift detected',
        reason: `Weak unlagged correlation (strength=${edge.strength.toFixed(2)}) with stable regime.`,
      });
    }
  }

  // E. Memory Analogue Compute Pruning (non-destructive; adverse records NEVER pruned)
  const memRecords = input.memoryRecords ?? [];
  const adverseCount = memRecords.filter((r) => r.adverseRecord).length;
  const seenEpisodes = new Set<string>();
  let dupCount = 0;
  for (const rec of memRecords) {
    if (seenEpisodes.has(rec.episodeId)) dupCount += 1;
    else seenEpisodes.add(rec.episodeId);
  }
  if (dupCount > 0) {
    registerTarget({
      targetId: 'MSM_OVERLAPPING_DUPLICATES',
      label: `${dupCount} overlapping same-episode MSM window(s)`,
      targetKind: 'MEMORY_ANALOGUE',
      ownerModule: 'Shared MSM',
      domain: 'MSM',
      safetyProtected: false,
      salience: 0.12,
      regimeRelevance: 0.15,
      uncertaintyValue: 0.05,
      freshness: 0.7,
      computeCost: Math.min(12, dupCount * 2),
      pruningAction: 'PRUNE_COMPUTE',
      infoLoss: 0,
      reEntryTrigger: 'Distinct episode ID assigned or forensic replay requested',
      reason: 'Same-episode overlapping windows pruned from active weighting (stored records untouched; adverse records preserved).',
    });
  }

  // Normalize attention weights
  const rawWeightSum =
    rawAttention.reduce(
      (s, a) => s + (a.salienceScore * 0.4 + a.regimeRelevance * 0.25 + a.uncertaintyValue * 0.2 + a.freshnessScore * 0.15),
      0
    ) || 1;
  const attentionAllocations: AttentionAllocationItem[] = rawAttention.map((a, idx) => {
    const score = a.salienceScore * 0.4 + a.regimeRelevance * 0.25 + a.uncertaintyValue * 0.2 + a.freshnessScore * 0.15;
    return {
      ...a,
      attentionWeight: round4(score / rawWeightSum),
      band: decisions[idx].attentionBand,
    };
  });

  // Compute Budget Rollup
  const totalBudgetUnits = round1(decisions.reduce((s, d) => s + d.estimatedComputeCost, 0));
  const allocatedUnits = round1(decisions.reduce((s, d) => s + d.retainedComputeCost, 0));
  const savedUnits = round1(Math.max(0, totalBudgetUnits - allocatedUnits));
  const savingsPct = totalBudgetUnits > 0 ? round1((savedUnits / totalBudgetUnits) * 100) : 0;

  const retainedFullCount = decisions.filter((d) => d.pruningAction === 'RETAIN_FULL').length;
  const compressedOrAttenuatedCount = decisions.filter((d) => d.pruningAction === 'COMPRESS' || d.pruningAction === 'ATTENUATE').length;
  const deferredCount = decisions.filter((d) => d.pruningAction === 'DEFER').length;
  const prunedComputeCount = decisions.filter((d) => d.pruningAction === 'PRUNE_COMPUTE').length;
  const protectedSafetyCount = decisions.filter((d) => d.safetyProtected).length;
  const meanInfoLoss =
    decisions.length > 0
      ? round4(decisions.reduce((s, d) => s + d.expectedInformationLoss, 0) / decisions.length)
      : 0;
  // Efficiency score rewards safe savings while penalizing expected info loss
  const efficiencyScore = round1(
    Math.max(0, Math.min(100, 72 + savingsPct * 0.45 - meanInfoLoss * 95))
  );

  const budget: AdaptiveComputationBudget = {
    tier,
    requestedTier,
    autoEscalatedReason,
    totalBudgetUnits,
    allocatedUnits,
    savedUnits,
    savingsPct,
    cnmDecompositionDepth: tier === 'MINIMAL' ? 1 : tier === 'EXHAUSTIVE' ? 3 : 2,
    msmRetrievalTopK: tier === 'MINIMAL' ? 4 : tier === 'STANDARD' ? 8 : tier === 'ELEVATED' ? 12 : 20,
    runCounterfactuals: tier === 'ELEVATED' || tier === 'EXHAUSTIVE' || macroActive || anomalyCount > 0,
    runLagRelationshipScan: tier !== 'MINIMAL' || input.relationshipMap.changedCount > 0,
    runDeepEventReconstruction: tier === 'EXHAUSTIVE' || macroActive || input.representation.eventNodes.length > 0,
    moduleDepthByDomain: {
      CNM: tier === 'MINIMAL' ? 'SHALLOW' : tier === 'EXHAUSTIVE' ? 'DEEP' : 'BALANCED',
      EADI: tier === 'MINIMAL' ? 'SHALLOW' : tier === 'ELEVATED' || tier === 'EXHAUSTIVE' ? 'DEEP' : 'BALANCED',
      XMIE: liqStress === 'CRITICAL' || tier === 'EXHAUSTIVE' ? 'DEEP' : tier === 'MINIMAL' ? 'SHALLOW' : 'BALANCED',
      MSM: tier === 'MINIMAL' ? 'SHALLOW' : tier === 'EXHAUSTIVE' ? 'DEEP' : 'BALANCED',
      RISK_GUARDIAN: 'DEEP',
    },
  };

  const contentHash = sha256Hex(
    JSON.stringify({
      symbol: input.symbol,
      tier,
      savingsPct,
      decisions: decisions.map((d) => ({ id: d.targetId, action: d.pruningAction, gate: d.executionGate })),
    })
  );

  return {
    contractType: 'UnifiedOptimizationPlan',
    schemaVersion: OPTIMIZATION_SCHEMA_VERSION,
    planId: `OPT-${contentHash.slice(0, 12).toUpperCase()}`,
    asOfTimestampIso: input.asOfTimestampIso,
    symbol: input.symbol,
    availability: 'ACTIVE',
    failureReason: null,
    hardLocks: OPTIMIZATION_HARD_LOCKS,
    budget,
    attentionAllocations,
    decisions,
    summary: {
      totalTargets: decisions.length,
      retainedFullCount,
      compressedOrAttenuatedCount,
      deferredCount,
      prunedComputeCount,
      protectedSafetyCount,
      protectedSafetyViolations: 0,
      adverseMemoryPreservedCount: adverseCount,
      estimatedComputeSavingsPct: savingsPct,
      meanInformationLoss: meanInfoLoss,
      efficiencyScore,
    },
    contentHash,
  };
}
