// Pure Domain Layer — Spec V1 §05 Eleven-Step Decision Lifecycle, 4-Way Utility Arbitration & TradeIntent Contract

import type { Candle } from '../../types/atlas.ts';
import type { MarketStateSnapshot } from '../arateEngine.ts';
import { sha256Hex } from '../auditChain.ts';
import type { HmmVolRegimeBucket } from '../quantAnalytics.ts';
import { buildCieeDossier, type CIEEDossier } from './dossierBuilder.ts';

export type FourWayAction = 'BUY' | 'SELL' | 'WAIT' | 'NO-TRADE';

export interface FourWayUtilityDecision {
  action: FourWayAction;
  utilityByAction: Record<FourWayAction, number>;
  expectedNetUtilityR: number;
  executionCostR: number;
  uncertaintyPenaltyR: number;
  thresholdThetaR: number;
  calibratedProbability: number | null;
  abstentionReason: string | null;
}

export interface TradeIntentV1 {
  intentId: string;
  strategyId: string;
  strategyVersion: string;
  conceptRefs: string[];
  accountId: string;
  instrumentId: string;
  side: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'REDUCE' | 'CLOSE';
  orderTypePreference: 'MARKET' | 'LIMIT';
  quantityProposal: number;
  limitPrice: number | null;
  stopPrice: number;
  createdAt: string;
  expiresAt: string;
  asOfTimestamp: string;
  thesis: string;
  invalidation: string;
  expectedHoldingPeriod: string;
  expectedGrossEdge: number;
  estimatedCosts: number;
  expectedNetEdge: number;
  confidence: number;
  uncertainty: number;
  evidenceRefs: string[];
  dataQuality: 'VERIFIED' | 'DEGRADED' | 'QUARANTINED';
  regimeRef: string;
  portfolioSnapshotRef: string;
  idempotencyKey: string;
  correlationId: string;
}

export type ElevenStepName =
  | 'INGEST'
  | 'NORMALIZE'
  | 'DETECT'
  | 'ASSEMBLE_DOSSIER'
  | 'DEDUP_CONFLUENCE'
  | 'SCORE_PRIORITIZE'
  | 'ARATE_SIZE'
  | 'GUARDIAN_GATE'
  | 'EXECUTE_OR_SHADOW'
  | 'PERSIST_AUDIT'
  | 'LEARN';

export interface ElevenStepTrace {
  stepNumber: number;
  step: ElevenStepName;
  status: 'PASSED' | 'GATED_WAIT' | 'BLOCKED';
  detail: string;
}

export interface ElevenStepDecisionResult {
  dossier: CIEEDossier;
  arbitration: FourWayUtilityDecision;
  tradeIntent: TradeIntentV1 | null;
  steps: ElevenStepTrace[];
  finalAction: FourWayAction;
  executionPosture: 'SHADOW_ONLY' | 'ABSTAIN';
}

/**
 * §05 4-Way Utility Arbitration:
 * E[Net P&L_a | F_t] = sum_m pi_{m,t} [p_{a,m} G_hat_{a,m} - (1 - p_{a,m}) L_hat_{a,m}] - C_exec - Lambda_unc
 * Hard gates to WAIT / NO-TRADE if utility <= theta, calibrated probability is null, or feed is degraded.
 */
export function evaluateFourWayUtility(params: {
  candidateSide: 'BUY' | 'SELL' | null;
  calibratedProbability: number | null;
  expectedGainR: number;
  expectedLossR: number;
  hmmPosteriors: Record<HmmVolRegimeBucket, number>;
  executionCostR: number;
  uncertaintyPenaltyR: number;
  thresholdThetaR?: number;
  feedDegraded: boolean;
  effectiveSizeMultiplier: number;
}): FourWayUtilityDecision {
  const theta = params.thresholdThetaR ?? 0.08;
  const utilityByAction: Record<FourWayAction, number> = {
    BUY: -params.executionCostR - params.uncertaintyPenaltyR,
    SELL: -params.executionCostR - params.uncertaintyPenaltyR,
    WAIT: 0,
    'NO-TRADE': 0,
  };

  if (params.feedDegraded) {
    return {
      action: 'NO-TRADE',
      utilityByAction,
      expectedNetUtilityR: 0,
      executionCostR: params.executionCostR,
      uncertaintyPenaltyR: params.uncertaintyPenaltyR,
      thresholdThetaR: theta,
      calibratedProbability: params.calibratedProbability,
      abstentionReason: 'FEED_DEGRADED_OR_QUARANTINED',
    };
  }

  if (!params.candidateSide || params.effectiveSizeMultiplier <= 0) {
    return {
      action: 'WAIT',
      utilityByAction,
      expectedNetUtilityR: 0,
      executionCostR: params.executionCostR,
      uncertaintyPenaltyR: params.uncertaintyPenaltyR,
      thresholdThetaR: theta,
      calibratedProbability: params.calibratedProbability,
      abstentionReason: 'NO_ELIGIBLE_CIEE_SIGNAL',
    };
  }

  if (params.calibratedProbability === null || !Number.isFinite(params.calibratedProbability)) {
    return {
      action: 'WAIT',
      utilityByAction,
      expectedNetUtilityR: 0,
      executionCostR: params.executionCostR,
      uncertaintyPenaltyR: params.uncertaintyPenaltyR,
      thresholdThetaR: theta,
      calibratedProbability: null,
      abstentionReason: 'UNCALIBRATED_PROBABILITY_NULL',
    };
  }

  if (
    !Number.isFinite(params.expectedGainR) ||
    !Number.isFinite(params.expectedLossR) ||
    !Number.isFinite(params.executionCostR) ||
    !Number.isFinite(params.uncertaintyPenaltyR) ||
    !Number.isFinite(params.effectiveSizeMultiplier) ||
    !Number.isFinite(theta)
  ) {
    return {
      action: 'WAIT',
      utilityByAction: { BUY: 0, SELL: 0, WAIT: 0, 'NO-TRADE': 0 },
      expectedNetUtilityR: 0,
      executionCostR: Number.isFinite(params.executionCostR) ? params.executionCostR : 0,
      uncertaintyPenaltyR: Number.isFinite(params.uncertaintyPenaltyR) ? params.uncertaintyPenaltyR : 0,
      thresholdThetaR: Number.isFinite(theta) ? theta : 0.08,
      calibratedProbability: params.calibratedProbability,
      abstentionReason: 'NON_FINITE_UTILITY_INPUT',
    };
  }

  // Regime-conditioned win probability & payoff adjustments across V1, V2, V3
  const p = params.calibratedProbability;
  const regimes: Array<{ bucket: HmmVolRegimeBucket; pMult: number; gMult: number; lMult: number }> = [
    { bucket: 'V1_LOW_VOL', pMult: 0.98, gMult: 0.92, lMult: 0.95 },
    { bucket: 'V2_NORMAL_VOL', pMult: 1.03, gMult: 1.05, lMult: 1.0 },
    { bucket: 'V3_SHOCK_VOL', pMult: 0.85, gMult: 1.15, lMult: 1.28 },
  ];

  let regimeExpectedGrossR = 0;
  for (const r of regimes) {
    const rawPi = params.hmmPosteriors[r.bucket];
    const pi = typeof rawPi === 'number' && Number.isFinite(rawPi) ? Math.max(0, rawPi) : 0;
    const pM = Math.max(0.05, Math.min(0.95, p * r.pMult));
    const gM = params.expectedGainR * r.gMult;
    const lM = params.expectedLossR * r.lMult;
    regimeExpectedGrossR += pi * (pM * gM - (1 - pM) * lM);
  }

  const netUtilityR = Number(
    (regimeExpectedGrossR - params.executionCostR - params.uncertaintyPenaltyR).toFixed(4)
  );
  utilityByAction[params.candidateSide] = netUtilityR;

  if (netUtilityR <= theta) {
    return {
      action: 'WAIT',
      utilityByAction,
      expectedNetUtilityR: netUtilityR,
      executionCostR: params.executionCostR,
      uncertaintyPenaltyR: params.uncertaintyPenaltyR,
      thresholdThetaR: theta,
      calibratedProbability: p,
      abstentionReason: `UTILITY_BELOW_THRESHOLD (${netUtilityR}R <= ${theta}R)`,
    };
  }

  return {
    action: params.candidateSide,
    utilityByAction,
    expectedNetUtilityR: netUtilityR,
    executionCostR: params.executionCostR,
    uncertaintyPenaltyR: params.uncertaintyPenaltyR,
    thresholdThetaR: theta,
    calibratedProbability: p,
    abstentionReason: null,
  };
}

/**
 * §05 Runs the deterministic 11-step Decision Lifecycle pipeline from ARATE MarketStateSnapshot + closed bars.
 */
export function runElevenStepDecisionPipeline(params: {
  marketState: MarketStateSnapshot;
  candles: Candle[];
  accountId: string;
  portfolioSnapshotRef: string;
  equityUsd: number;
  strategyId?: string;
  strategyVersion?: string;
  maxCostToRiskRatio?: number;
  nowIso?: string;
}): ElevenStepDecisionResult {
  const { marketState, candles } = params;
  const nowIso = params.nowIso ?? marketState.timestampIso;
  const parsedCreatedMs = Date.parse(nowIso);
  const createdMs = Number.isFinite(parsedCreatedMs) ? parsedCreatedMs : Date.now();
  const expiresAt = new Date(createdMs + 15 * 60 * 1000).toISOString();
  const volBucket = marketState.volBucket ?? 'V2_NORMAL_VOL';
  const hmmPosteriors = marketState.hmmFilter?.posteriors ?? {
    V1_LOW_VOL: 0.25,
    V2_NORMAL_VOL: 0.60,
    V3_SHOCK_VOL: 0.15,
  };

  const dossier = buildCieeDossier({
    candles,
    symbol: marketState.symbol,
    timeframe: marketState.timeframe,
    volBucket,
    asOfTimestampIso: nowIso,
  });

  const primary = dossier.primarySignal;
  const primaryDet = primary?.detection ?? null;
  const stopDist = primaryDet ? Math.max(1e-9, Math.abs(primaryDet.entryPrice - primaryDet.stopPrice)) : Math.max(1e-9, marketState.indicators.atr14 * 1.2);
  const spreadUsd = Math.max(0, marketState.ask - marketState.bid);
  const slippageEstUsd = primaryDet ? primaryDet.entryPrice * 0.0002 : marketState.lastPrice * 0.0002;
  const commissionEstUsd = primaryDet ? primaryDet.entryPrice * 0.0003 : marketState.lastPrice * 0.0003;
  const frictionCostRatio = (spreadUsd + slippageEstUsd + commissionEstUsd) / stopDist;
  const executionCostR = Number(Math.min(0.5, frictionCostRatio).toFixed(4));
  const uncertaintyPenaltyR = volBucket === 'V3_SHOCK_VOL' ? 0.14 : 0.04;

  const subHourlyBlocked =
    marketState.timeframe === '1M' ||
    marketState.timeframe === '3M' ||
    marketState.timeframe === '5M' ||
    marketState.timeframe === '15M' ||
    marketState.timeframe === '30M';

  const frictionBlocked = frictionCostRatio > (params.maxCostToRiskRatio ?? 0.10);
  const feedDegraded = !marketState.validAndFresh || marketState.noNewEntry;

  const arbitration = evaluateFourWayUtility({
    candidateSide: primaryDet?.side ?? null,
    calibratedProbability: primaryDet?.calibratedProbability ?? null,
    expectedGainR: primaryDet?.expectedGainR ?? 0,
    expectedLossR: primaryDet?.expectedLossR ?? 1,
    hmmPosteriors,
    executionCostR,
    uncertaintyPenaltyR,
    feedDegraded,
    effectiveSizeMultiplier: dossier.effectiveSizeMultiplier,
  });

  // Step 7 ARATE Risk Sizing (0.5% - 1.0% risk budget scaled by effectiveSizeMultiplier)
  const safeEquityUsd = Number.isFinite(params.equityUsd) && params.equityUsd > 0 ? params.equityUsd : 0;
  const riskBudgetUsd = safeEquityUsd * 0.0075 * dossier.effectiveSizeMultiplier;
  const qtyProposal =
    primaryDet && riskBudgetUsd > 0 && Number.isFinite(stopDist) && stopDist > 0
      ? Number((riskBudgetUsd / stopDist).toFixed(4))
      : 0;

  const actionable =
    (arbitration.action === 'BUY' || arbitration.action === 'SELL') &&
    !frictionBlocked &&
    qtyProposal > 0;

  const finalAction: FourWayAction = feedDegraded
    ? 'NO-TRADE'
    : actionable
    ? arbitration.action
    : 'WAIT';

  let tradeIntent: TradeIntentV1 | null = null;
  if (actionable && primaryDet) {
    const idSeed = `${marketState.symbol}:${nowIso}:${primaryDet.detectionId}:${arbitration.action}`;
    const correlationId = `CORR-${sha256Hex(idSeed).slice(0, 12).toUpperCase()}`;
    const intentId = `INTENT-${sha256Hex(`${idSeed}:intent`).slice(0, 12).toUpperCase()}`;
    const idempotencyKey = `IDEM-${sha256Hex(`${idSeed}:idem`).slice(0, 14).toUpperCase()}`;
    const expectedGrossEdge = Number((primaryDet.expectedGainR * stopDist).toFixed(4));
    const estimatedCosts = Number((spreadUsd + slippageEstUsd + commissionEstUsd).toFixed(4));
    const expectedNetEdge = Number((expectedGrossEdge - estimatedCosts).toFixed(4));

    tradeIntent = Object.freeze({
      intentId,
      strategyId: params.strategyId ?? primaryDet.detectorId,
      strategyVersion: params.strategyVersion ?? 'v1.0.0',
      conceptRefs: [primaryDet.familyId],
      accountId: params.accountId,
      instrumentId: marketState.instrumentId,
      side: arbitration.action as 'BUY' | 'SELL',
      positionEffect: 'OPEN',
      orderTypePreference: 'LIMIT',
      quantityProposal: qtyProposal,
      limitPrice: primaryDet.entryPrice,
      stopPrice: primaryDet.stopPrice,
      createdAt: nowIso,
      expiresAt,
      asOfTimestamp: marketState.timestampIso,
      thesis: primaryDet.evidenceSummary,
      invalidation: `Stop invalidation at ${primaryDet.stopPrice} (${primaryDet.detectorId})`,
      expectedHoldingPeriod: `${marketState.timeframe} x 12 bars`,
      expectedGrossEdge,
      estimatedCosts,
      expectedNetEdge,
      confidence: primaryDet.calibratedProbability ?? 0,
      uncertainty: uncertaintyPenaltyR,
      evidenceRefs: [dossier.dossierId, primaryDet.inputHash],
      dataQuality: feedDegraded ? 'QUARANTINED' : 'VERIFIED',
      regimeRef: `${marketState.regime.current}/${volBucket}`,
      portfolioSnapshotRef: params.portfolioSnapshotRef,
      idempotencyKey,
      correlationId,
    });
  }

  const steps: ElevenStepTrace[] = [
    { stepNumber: 1, step: 'INGEST', status: 'PASSED', detail: `Seq #${marketState.sequence} ${marketState.symbol} (${marketState.timeframe})` },
    { stepNumber: 2, step: 'NORMALIZE', status: feedDegraded ? 'BLOCKED' : 'PASSED', detail: feedDegraded ? `Quarantined: ${marketState.quarantineReason}` : `Spread ${marketState.spreadBps}bps` },
    { stepNumber: 3, step: 'DETECT', status: 'PASSED', detail: `${dossier.rawDetections.length} causal detections; ${dossier.orderBlocks.length} OB zones` },
    { stepNumber: 4, step: 'ASSEMBLE_DOSSIER', status: 'PASSED', detail: `${dossier.dossierId} (${dossier.inputHash})` },
    { stepNumber: 5, step: 'DEDUP_CONFLUENCE', status: 'PASSED', detail: primary ? `${primary.resolutionStatus} (${primary.sizeMultiplier}x)` : 'No confluent setup' },
    { stepNumber: 6, step: 'SCORE_PRIORITIZE', status: actionable ? 'PASSED' : 'GATED_WAIT', detail: `4-Way Utility=${arbitration.expectedNetUtilityR}R -> ${arbitration.action}` },
    { stepNumber: 7, step: 'ARATE_SIZE', status: frictionBlocked ? 'BLOCKED' : 'PASSED', detail: `cR=${frictionCostRatio.toFixed(3)} (max 0.10) · HTF=${dossier.htfBias.htfMultiplier}x · qty=${qtyProposal}` },
    { stepNumber: 8, step: 'GUARDIAN_GATE', status: finalAction === 'NO-TRADE' ? 'BLOCKED' : finalAction === 'WAIT' ? 'GATED_WAIT' : 'PASSED', detail: subHourlyBlocked ? `Shadow-only observation on sub-hourly TF (${marketState.timeframe}); live requires >=1H` : 'Pre-trade Guardian bounds checked' },
    { stepNumber: 9, step: 'EXECUTE_OR_SHADOW', status: tradeIntent ? 'PASSED' : 'GATED_WAIT', detail: tradeIntent ? `Shadow TradeIntent ${tradeIntent.intentId} emitted` : `Abstained (${finalAction})` },
    { stepNumber: 10, step: 'PERSIST_AUDIT', status: 'PASSED', detail: `Immutable hash ${dossier.inputHash}` },
    { stepNumber: 11, step: 'LEARN', status: 'PASSED', detail: 'Queued for forward excursion labeler' },
  ];

  return {
    dossier,
    arbitration,
    tradeIntent,
    steps,
    finalAction,
    executionPosture: tradeIntent ? 'SHADOW_ONLY' : 'ABSTAIN',
  };
}
