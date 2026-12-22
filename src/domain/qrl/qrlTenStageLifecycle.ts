// Pure Domain Layer — 10-Stage Controlled Strategy Research & Learning Lifecycle
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from '../auditChain.ts';

export type TenStageResearchPhase =
  | 'MARKET_PATTERN_DISCOVERY'
  | 'HYPOTHESIS_GENERATION'
  | 'FEATURE_SELECTION'
  | 'EXPERIMENT_REGISTRATION'
  | 'BACKTESTING'
  | 'STATISTICAL_VALIDATION'
  | 'OUT_OF_SAMPLE_TESTING'
  | 'SHADOW_EVALUATION'
  | 'PERFORMANCE_DEGRADATION_DETECTION'
  | 'SUSPENDED_RETIRED';

export const TEN_STAGE_ORDER: readonly TenStageResearchPhase[] = [
  'MARKET_PATTERN_DISCOVERY',
  'HYPOTHESIS_GENERATION',
  'FEATURE_SELECTION',
  'EXPERIMENT_REGISTRATION',
  'BACKTESTING',
  'STATISTICAL_VALIDATION',
  'OUT_OF_SAMPLE_TESTING',
  'SHADOW_EVALUATION',
  'PERFORMANCE_DEGRADATION_DETECTION',
  'SUSPENDED_RETIRED',
] as const;

export interface TenStageEvidenceSnapshot {
  patternObservationId?: string;
  falsifiableHypothesis?: string;
  selectedFeaturesCount?: number;
  leakageVerified: boolean;
  cumulativeTrials: number;
  backtestTradesCount: number;
  netCostAdjustedSharpe?: number;
  deflatedSharpeProb?: number;
  pboPct?: number;
  oosRetentionRatio?: number;
  oosTradesCount?: number;
  humanApprovedForShadow: boolean;
  humanApproverId?: string;
  shadowEvaluatedTrades?: number;
  liveShadowPsi?: number;
  rollingShadowSharpe?: number;
  degradationReason?: string;
}

export interface TenStageTransitionEntry {
  fromStage: TenStageResearchPhase | null;
  toStage: TenStageResearchPhase;
  actor: string;
  actorType: 'HUMAN' | 'SYSTEM_MONITOR' | 'AI_ADVISOR';
  reason: string;
  atUtc: string;
}

export interface TenStageLifecycleRecord {
  lifecycleId: string;
  strategyName: string;
  symbol: string;
  proposedBy: 'HUMAN' | 'AI_ADVISOR';
  currentStage: TenStageResearchPhase;
  stageNumber: number;
  evidence: TenStageEvidenceSnapshot;
  liveTradingAuthority: false;
  autoPromotionBlocked: true;
  createdAtUtc: string;
  updatedAtUtc: string;
  history: TenStageTransitionEntry[];
}

export function getTenStageNumber(stage: TenStageResearchPhase): number {
  return TEN_STAGE_ORDER.indexOf(stage) + 1;
}

export function createTenStageLifecycleRecord(params: {
  lifecycleId?: string;
  strategyName: string;
  symbol: string;
  proposedBy: 'HUMAN' | 'AI_ADVISOR';
  patternObservationId: string;
  actor: string;
  cumulativeTrials?: number;
  nowUtc?: string;
}): TenStageLifecycleRecord {
  const nowUtc = params.nowUtc ?? new Date().toISOString();
  const id =
    params.lifecycleId?.trim() ||
    `RES10-${sha256Hex(`${params.strategyName}:${params.symbol}:${nowUtc}`).slice(0, 10).toUpperCase()}`;

  return {
    lifecycleId: id,
    strategyName: params.strategyName.trim() || 'Unnamed Strategy Hypothesis',
    symbol: params.symbol.trim().toUpperCase(),
    proposedBy: params.proposedBy,
    currentStage: 'MARKET_PATTERN_DISCOVERY',
    stageNumber: 1,
    evidence: {
      patternObservationId: params.patternObservationId.trim(),
      leakageVerified: false,
      cumulativeTrials: Math.max(1, Math.floor(params.cumulativeTrials ?? 1)),
      backtestTradesCount: 0,
      humanApprovedForShadow: false,
    },
    liveTradingAuthority: false,
    autoPromotionBlocked: true,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
    history: [
      {
        fromStage: null,
        toStage: 'MARKET_PATTERN_DISCOVERY',
        actor: params.actor,
        actorType: params.proposedBy === 'AI_ADVISOR' ? 'AI_ADVISOR' : 'HUMAN',
        reason: `Stage 1 pattern discovery initialized (${params.patternObservationId})`,
        atUtc: nowUtc,
      },
    ],
  };
}

export function transitionTenStageLifecycle(params: {
  record: TenStageLifecycleRecord;
  toStage: TenStageResearchPhase;
  actor: string;
  actorType: 'HUMAN' | 'SYSTEM_MONITOR' | 'AI_ADVISOR';
  reason: string;
  evidenceUpdates?: Partial<TenStageEvidenceSnapshot>;
  nowUtc?: string;
}): { ok: true; record: TenStageLifecycleRecord } | { ok: false; code: string; reason: string } {
  const nowUtc = params.nowUtc ?? new Date().toISOString();
  const fromIdx = TEN_STAGE_ORDER.indexOf(params.record.currentStage);
  const toIdx = TEN_STAGE_ORDER.indexOf(params.toStage);
  const mergedEvidence: TenStageEvidenceSnapshot = {
    ...params.record.evidence,
    ...(params.evidenceUpdates ?? {}),
  };

  if (params.record.currentStage === 'SUSPENDED_RETIRED') {
    return {
      ok: false,
      code: 'RETIRED_IMMUTABLE',
      reason: 'Strategy is permanently SUSPENDED_RETIRED (Stage 10). Register a new experiment to re-test.',
    };
  }

  const isSequentialAdvance = toIdx === fromIdx + 1;
  const isRetirement = params.toStage === 'SUSPENDED_RETIRED';
  if (!isSequentialAdvance && !isRetirement) {
    return {
      ok: false,
      code: 'STAGE_SKIP_FORBIDDEN',
      reason: `Cannot transition from Stage ${fromIdx + 1} (${params.record.currentStage}) directly to Stage ${toIdx + 1} (${params.toStage}). Must follow sequential gated progression.`,
    };
  }

  if (params.toStage === 'HYPOTHESIS_GENERATION') {
    if (!mergedEvidence.falsifiableHypothesis || mergedEvidence.falsifiableHypothesis.trim().length < 12) {
      return {
        ok: false,
        code: 'HYPOTHESIS_UNSPECIFIED',
        reason: 'Stage 2 requires a concrete falsifiableHypothesis (>= 12 chars).',
      };
    }
  } else if (params.toStage === 'FEATURE_SELECTION') {
    if (!mergedEvidence.selectedFeaturesCount || mergedEvidence.selectedFeaturesCount <= 0) {
      return {
        ok: false,
        code: 'NO_FEATURES_SELECTED',
        reason: 'Stage 3 requires positive selectedFeaturesCount.',
      };
    }
  } else if (params.toStage === 'EXPERIMENT_REGISTRATION') {
    if (!mergedEvidence.leakageVerified) {
      return {
        ok: false,
        code: 'DATA_LEAKAGE_UNVERIFIED',
        reason: 'Stage 4 Experiment Registration requires causal leakageVerified=true before backtesting.',
      };
    }
    mergedEvidence.cumulativeTrials = Math.max(1, mergedEvidence.cumulativeTrials);
  } else if (params.toStage === 'BACKTESTING') {
    if (mergedEvidence.backtestTradesCount < 30 || mergedEvidence.netCostAdjustedSharpe === undefined) {
      return {
        ok: false,
        code: 'INSUFFICIENT_BACKTEST_EVIDENCE',
        reason: 'Stage 5 Backtesting completion requires >= 30 cost-adjusted trades and netCostAdjustedSharpe.',
      };
    }
  } else if (params.toStage === 'STATISTICAL_VALIDATION') {
    const dsr = mergedEvidence.deflatedSharpeProb ?? 0;
    const pbo = mergedEvidence.pboPct ?? 100;
    const trialPenaltyMinDsr = mergedEvidence.cumulativeTrials >= 25 ? 0.95 : 0.90;
    if (dsr < trialPenaltyMinDsr || pbo >= 50 || !mergedEvidence.leakageVerified) {
      return {
        ok: false,
        code: 'STATISTICAL_VALIDATION_FAILED',
        reason: `Stage 6 rejected (anti-overfit gate): DSR=${dsr.toFixed(2)} (req >=${trialPenaltyMinDsr} for ${mergedEvidence.cumulativeTrials} trials), PBO=${pbo}% (<50% req), leakageVerified=${mergedEvidence.leakageVerified}.`,
      };
    }
  } else if (params.toStage === 'OUT_OF_SAMPLE_TESTING') {
    const oosRet = mergedEvidence.oosRetentionRatio ?? 0;
    const oosTrades = mergedEvidence.oosTradesCount ?? 0;
    if (oosTrades < 15 || oosRet < 0.5) {
      return {
        ok: false,
        code: 'OOS_VALIDATION_FAILED',
        reason: `Stage 7 OOS Testing rejected: oosTrades=${oosTrades} (>=15 req), oosRetentionRatio=${oosRet} (>=0.5 req).`,
      };
    }
  } else if (params.toStage === 'SHADOW_EVALUATION') {
    if (params.actorType === 'AI_ADVISOR') {
      return {
        ok: false,
        code: 'AI_GOVERNANCE_PROMOTION_FORBIDDEN',
        reason: 'AI/GPT advisors cannot approve promotion to Shadow Evaluation; human governance sign-off required.',
      };
    }
    if (!mergedEvidence.humanApprovedForShadow || !mergedEvidence.humanApproverId?.trim()) {
      return {
        ok: false,
        code: 'HUMAN_APPROVAL_REQUIRED',
        reason: 'Stage 8 Shadow Evaluation requires explicit humanApprovedForShadow=true and humanApproverId.',
      };
    }
  } else if (params.toStage === 'PERFORMANCE_DEGRADATION_DETECTION') {
    if ((mergedEvidence.shadowEvaluatedTrades ?? 0) < 10) {
      return {
        ok: false,
        code: 'SHADOW_SAMPLE_INSUFFICIENT',
        reason: 'Stage 9 degradation monitoring requires >= 10 shadow-evaluated trades.',
      };
    }
  }

  const next: TenStageLifecycleRecord = {
    ...params.record,
    currentStage: params.toStage,
    stageNumber: toIdx + 1,
    evidence: mergedEvidence,
    liveTradingAuthority: false,
    autoPromotionBlocked: true,
    updatedAtUtc: nowUtc,
    history: [
      {
        fromStage: params.record.currentStage,
        toStage: params.toStage,
        actor: params.actor,
        actorType: params.actorType,
        reason: params.reason.trim() || `Transitioned to Stage ${toIdx + 1}: ${params.toStage}`,
        atUtc: nowUtc,
      },
      ...params.record.history,
    ].slice(0, 40),
  };

  return { ok: true, record: next };
}

export function evaluateStrategyDegradation(params: {
  record: TenStageLifecycleRecord;
  psi: number;
  rollingSharpe: number;
  drawdownPct: number;
  maxAllowedDrawdownPct?: number;
}): {
  degraded: boolean;
  triggers: string[];
  recommendedStage: TenStageResearchPhase;
} {
  const maxDd = params.maxAllowedDrawdownPct ?? 8.0;
  const triggers: string[] = [];
  if (params.psi > 0.25) triggers.push(`FEATURE_DRIFT_PSI=${params.psi.toFixed(3)}>0.25`);
  if (params.rollingSharpe < 0) triggers.push(`NEGATIVE_ROLLING_SHARPE=${params.rollingSharpe.toFixed(2)}`);
  if (params.drawdownPct >= maxDd) triggers.push(`DRAWDOWN_BREACH=${params.drawdownPct.toFixed(2)}%>=${maxDd}%`);

  return {
    degraded: triggers.length > 0,
    triggers,
    recommendedStage: triggers.length > 0 ? 'SUSPENDED_RETIRED' : params.record.currentStage,
  };
}
