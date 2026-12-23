// Pure Domain Layer — Post-Trade Causal Attribution & 5-Pillar Decision Scorecard
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Grounds all five ATLAS intelligence questions in observed closed-bar and fill evidence only.

import type { AssetClassExposure, PaperFillRecord } from './paperTradingEngine.ts';
import type { AuthorizationStepId, RiskRejectionRecord } from './riskAuthorization.ts';

export type EpistemicBasis = 'OBSERVED_EVIDENCE' | 'PRICE_VOLUME_PROXY' | 'STATISTICAL_INFERENCE';

export interface ScorecardAssetSample {
  symbol: string;
  category: string;
  price: number;
  change24hPct: number;
}

export interface ScorecardMcdeSample {
  symbol: string;
  directionalState: string;
  netPressure: number;
  compositeConfidence: number;
  smcBias: string;
  exhaustionVetoActive: boolean;
  dataIntegrityPassed: boolean;
}

export interface CausalScorecardInput {
  fills: PaperFillRecord[];
  rejections: RiskRejectionRecord[];
  assets: ScorecardAssetSample[];
  mcdeSnapshots: ScorecardMcdeSample[];
  assetClassExposures: AssetClassExposure[];
  quantEvidence: {
    bestDsr: number;
    bestEce: number;
    costRatio: number;
    maxPsi: number;
    cscvPbo: number;
    shadowBarsCount: number;
    canaryTradesCount: number;
  };
  nowIso?: string;
}

export interface ClosedTradeAttribution {
  fillId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  strategyId: string;
  regime: string;
  exitReason: string;
  grossRealizedPnlUsd: number;
  feeUsd: number;
  estimatedSlippageUsd: number;
  netPnlAfterCostsUsd: number;
  realizedR: number | null;
  primaryDriver:
    | 'TREND_CAPTURE'
    | 'COST_DRAG_EROSION'
    | 'STOP_LOSS_DISCIPLINE'
    | 'ADVERSE_EXCURSION'
    | 'BREAKEVEN_SCRATCH';
  occurredAtIso: string;
}

export interface RegimeExpectancyRow {
  regime: string;
  tradesCount: number;
  winsCount: number;
  winRatePct: number;
  netPnlUsd: number;
  expectancyUsd: number;
  avgR: number | null;
}

export interface SymbolRegimeSliceRow {
  symbol: string;
  regime: string;
  tradesCount: number;
  winsCount: number;
  winRatePct: number;
  grossPnlUsd: number;
  totalCostsUsd: number;
  netPnlUsd: number;
  expectancyUsd: number;
  avgR: number | null;
  costDragPct: number;
  gateAction: 'ALLOW' | 'RESTRICT' | 'WAIT';
}

export interface VetoStepTallyRow {
  step: AuthorizationStepId;
  count: number;
  sharePct: number;
}

export interface CapitalFlowCategoryRow {
  category: string;
  instrumentCount: number;
  avgChange24hPct: number;
  portfolioSharePct: number;
  direction: 'INFLOW_LEAD' | 'OUTFLOW_LAG' | 'NEUTRAL';
}

export interface ParticipantInferenceRow {
  symbol: string;
  inference:
    | 'ACCUMULATION_PRESSURE'
    | 'DISTRIBUTION_PRESSURE'
    | 'EXHAUSTION_VETO'
    | 'BALANCED_AUCTION'
    | 'DATA_INTEGRITY_HOLD';
  netPressure: number;
  confidencePct: number;
  smcBias: string;
  epistemicBasis: EpistemicBasis;
  falsificationNote: string;
}

export interface CausalDecisionScorecard {
  evaluatedAtIso: string;
  epistemicDisclaimer: string;
  capitalFlow: {
    epistemicBasis: EpistemicBasis;
    regimeTone: 'RISK_ON_ROTATION' | 'RISK_OFF_DEFENSIVE' | 'MIXED_DISPERSION' | 'FLAT';
    leaderCategory: string | null;
    laggardCategory: string | null;
    categories: CapitalFlowCategoryRow[];
  };
  participants: {
    epistemicBasis: EpistemicBasis;
    observedCount: number;
    exhaustionVetoCount: number;
    integrityHoldCount: number;
    signals: ParticipantInferenceRow[];
  };
  attributions: ClosedTradeAttribution[];
  calibration: {
    status: 'CALIBRATED' | 'INSUFFICIENT_SAMPLE' | 'DRIFT_CAUTION' | 'DEGRADED';
    closedFillsCount: number;
    requiredOosSample: number;
    shadowBarsCount: number;
    requiredShadowBars: number;
    bestDsr: number;
    bestEce: number;
    cscvPbo: number;
    maxPsi: number;
    costRatio: number;
  };
  decisions: {
    closedTradesCount: number;
    winsCount: number;
    lossesCount: number;
    winRatePct: number;
    grossRealizedPnlUsd: number;
    totalFeesUsd: number;
    estimatedSlippageUsd: number;
    netRealizedPnlUsd: number;
    netExpectancyUsd: number;
    profitFactor: number | null;
    avgRealizedR: number | null;
    costDragPctOfGross: number;
    totalVetoes: number;
    vetoesByStep: VetoStepTallyRow[];
    regimeBreakdown: RegimeExpectancyRow[];
    symbolRegimeSlices: SymbolRegimeSliceRow[];
  };
  recommendations: string[];
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function classifyPrimaryDriver(params: {
  gross: number;
  net: number;
  feesPlusSlip: number;
  exitReason: string;
}): ClosedTradeAttribution['primaryDriver'] {
  if (params.gross > 0 && params.net <= 0) return 'COST_DRAG_EROSION';
  if (params.net > 0 && params.gross > 0) return 'TREND_CAPTURE';
  if (params.exitReason === 'STOP_LOSS' || params.exitReason === 'TRAILING_STOP') {
    return 'STOP_LOSS_DISCIPLINE';
  }
  if (Math.abs(params.net) <= Math.max(0.5, params.feesPlusSlip)) {
    return 'BREAKEVEN_SCRATCH';
  }
  return 'ADVERSE_EXCURSION';
}

export function buildCausalDecisionScorecardDomain(
  input: CausalScorecardInput
): CausalDecisionScorecard {
  const evaluatedAtIso = input.nowIso ?? new Date().toISOString();

  // 1. Capital movement (explicitly labeled as a price/exposure proxy, never hidden flow)
  const catBuckets = new Map<string, { sumChg: number; count: number; sharePct: number }>();
  for (const a of input.assets) {
    const key = a.category || 'Other';
    const cur = catBuckets.get(key) ?? { sumChg: 0, count: 0, sharePct: 0 };
    cur.sumChg += Number.isFinite(a.change24hPct) ? a.change24hPct : 0;
    cur.count += 1;
    catBuckets.set(key, cur);
  }
  for (const exp of input.assetClassExposures) {
    const cur = catBuckets.get(exp.category) ?? { sumChg: 0, count: 0, sharePct: 0 };
    cur.sharePct = exp.sharePct;
    catBuckets.set(exp.category, cur);
  }

  const categories: CapitalFlowCategoryRow[] = Array.from(catBuckets.entries())
    .map(([category, b]) => {
      const avg = b.count > 0 ? round2(b.sumChg / b.count) : 0;
      return {
        category,
        instrumentCount: b.count,
        avgChange24hPct: avg,
        portfolioSharePct: round2(b.sharePct),
        direction: (avg >= 0.35 ? 'INFLOW_LEAD' : avg <= -0.35 ? 'OUTFLOW_LAG' : 'NEUTRAL') as CapitalFlowCategoryRow['direction'],
      };
    })
    .sort((a, b) => b.avgChange24hPct - a.avgChange24hPct);

  const leaderCategory = categories[0]?.category ?? null;
  const laggardCategory = categories[categories.length - 1]?.category ?? null;
  const overallAvgChg =
    categories.length > 0
      ? categories.reduce((s, c) => s + c.avgChange24hPct, 0) / categories.length
      : 0;
  const spreadChg =
    categories.length >= 2
      ? categories[0].avgChange24hPct - categories[categories.length - 1].avgChange24hPct
      : 0;
  const regimeTone: CausalDecisionScorecard['capitalFlow']['regimeTone'] =
    categories.length === 0
      ? 'FLAT'
      : overallAvgChg >= 0.5 && spreadChg < 2.5
      ? 'RISK_ON_ROTATION'
      : overallAvgChg <= -0.5 && spreadChg < 2.5
      ? 'RISK_OFF_DEFENSIVE'
      : spreadChg >= 0.75
      ? 'MIXED_DISPERSION'
      : 'FLAT';

  // 2. Participant behaviour inferences (strictly labeled INFERRED_FROM_OBSERVED_BARS)
  const signals: ParticipantInferenceRow[] = input.mcdeSnapshots.map((s) => {
    let inference: ParticipantInferenceRow['inference'] = 'BALANCED_AUCTION';
    let falsificationNote = 'Invalidated if directional pressure crosses zero on a closed bar.';
    if (!s.dataIntegrityPassed) {
      inference = 'DATA_INTEGRITY_HOLD';
      falsificationNote = 'Hold cleared only after clean closed-bar feed passes MCDE integrity.';
    } else if (s.exhaustionVetoActive) {
      inference = 'EXHAUSTION_VETO';
      falsificationNote = 'Invalidated if price holds beyond swept extreme on rising volume.';
    } else if (s.netPressure >= 0.25) {
      inference = 'ACCUMULATION_PRESSURE';
      falsificationNote = 'Invalidated on closed breakdown below prior swing low / negative net pressure.';
    } else if (s.netPressure <= -0.25) {
      inference = 'DISTRIBUTION_PRESSURE';
      falsificationNote = 'Invalidated on closed reclaim above prior swing high / positive net pressure.';
    }
    return {
      symbol: s.symbol,
      inference,
      netPressure: Number(s.netPressure.toFixed(3)),
      confidencePct: Math.round(
        s.compositeConfidence <= 1 ? s.compositeConfidence * 100 : s.compositeConfidence
      ),
      smcBias: s.smcBias,
      epistemicBasis: s.dataIntegrityPassed ? 'STATISTICAL_INFERENCE' : 'OBSERVED_EVIDENCE',
      falsificationNote,
    };
  });

  // 3. Causal trade attribution for closed fills only
  const closedFills = input.fills.filter((f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6);
  const attributions: ClosedTradeAttribution[] = closedFills.map((f) => {
    const estimatedSlippageUsd = round2((f.notionalUsd * Math.max(0, f.slippageBps || 0)) / 10_000);
    const feeUsd = round2(Math.max(0, f.feeUsd || 0));
    const gross = round2(f.realizedPnlDeltaUsd);
    const net = round2(gross - feeUsd - estimatedSlippageUsd);
    const exitReason = f.exitReason ?? 'UNSPECIFIED';
    return {
      fillId: f.fillId,
      symbol: f.symbol,
      side: f.side,
      strategyId: f.strategyId ?? 'UNATTRIBUTED',
      regime: f.regime ?? 'UNKNOWN',
      exitReason,
      grossRealizedPnlUsd: gross,
      feeUsd,
      estimatedSlippageUsd,
      netPnlAfterCostsUsd: net,
      realizedR: typeof f.realizedR === 'number' && Number.isFinite(f.realizedR) ? f.realizedR : null,
      primaryDriver: classifyPrimaryDriver({
        gross,
        net,
        feesPlusSlip: feeUsd + estimatedSlippageUsd,
        exitReason,
      }),
      occurredAtIso: f.occurredAtIso ?? f.timestamp,
    };
  });

  // 4. Decision & veto scorecard
  const wins = attributions.filter((a) => a.netPnlAfterCostsUsd > 0);
  const losses = attributions.filter((a) => a.netPnlAfterCostsUsd < 0);
  const grossWinSum = wins.reduce((s, a) => s + a.netPnlAfterCostsUsd, 0);
  const grossLossAbs = Math.abs(losses.reduce((s, a) => s + a.netPnlAfterCostsUsd, 0));
  const grossRealizedPnlUsd = round2(attributions.reduce((s, a) => s + a.grossRealizedPnlUsd, 0));
  const totalFeesUsd = round2(attributions.reduce((s, a) => s + a.feeUsd, 0));
  const estimatedSlippageUsd = round2(attributions.reduce((s, a) => s + a.estimatedSlippageUsd, 0));
  const netRealizedPnlUsd = round2(attributions.reduce((s, a) => s + a.netPnlAfterCostsUsd, 0));
  const closedTradesCount = attributions.length;
  const winRatePct =
    closedTradesCount > 0 ? round2((wins.length / closedTradesCount) * 100) : 0;
  const netExpectancyUsd =
    closedTradesCount > 0 ? round2(netRealizedPnlUsd / closedTradesCount) : 0;
  const profitFactor =
    grossLossAbs > 1e-6 ? round2(grossWinSum / grossLossAbs) : grossWinSum > 0 ? null : 0;
  const rSamples = attributions.map((a) => a.realizedR).filter((r): r is number => r !== null);
  const avgRealizedR =
    rSamples.length > 0
      ? Number((rSamples.reduce((s, r) => s + r, 0) / rSamples.length).toFixed(2))
      : null;
  const absGrossTotal = attributions.reduce((s, a) => s + Math.abs(a.grossRealizedPnlUsd), 0);
  const costDragPctOfGross =
    absGrossTotal > 1e-6
      ? round2(((totalFeesUsd + estimatedSlippageUsd) / absGrossTotal) * 100)
      : 0;

  // Veto breakdown by failed Risk Guardian step
  const vetoCounts = new Map<AuthorizationStepId, number>();
  for (const r of input.rejections) {
    vetoCounts.set(r.failedStep, (vetoCounts.get(r.failedStep) ?? 0) + 1);
  }
  const totalVetoes = input.rejections.length;
  const vetoesByStep: VetoStepTallyRow[] = Array.from(vetoCounts.entries())
    .map(([step, count]) => ({
      step,
      count,
      sharePct: totalVetoes > 0 ? round2((count / totalVetoes) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // Regime expectancy breakdown
  const regimeMap = new Map<string, ClosedTradeAttribution[]>();
  for (const a of attributions) {
    const list = regimeMap.get(a.regime) ?? [];
    list.push(a);
    regimeMap.set(a.regime, list);
  }
  const regimeBreakdown: RegimeExpectancyRow[] = Array.from(regimeMap.entries())
    .map(([regime, list]) => {
      const regWins = list.filter((x) => x.netPnlAfterCostsUsd > 0).length;
      const regNet = round2(list.reduce((s, x) => s + x.netPnlAfterCostsUsd, 0));
      const regRs = list.map((x) => x.realizedR).filter((r): r is number => r !== null);
      return {
        regime,
        tradesCount: list.length,
        winsCount: regWins,
        winRatePct: round2((regWins / list.length) * 100),
        netPnlUsd: regNet,
        expectancyUsd: round2(regNet / list.length),
        avgR:
          regRs.length > 0
            ? Number((regRs.reduce((s, r) => s + r, 0) / regRs.length).toFixed(2))
            : null,
      };
    })
    .sort((a, b) => b.expectancyUsd - a.expectancyUsd);

  // Per-(symbol, regime) slice expectancy & automatic gate action (ALLOW | RESTRICT | WAIT)
  const sliceMap = new Map<string, ClosedTradeAttribution[]>();
  for (const a of attributions) {
    const key = `${a.symbol}::${a.regime}`;
    const list = sliceMap.get(key) ?? [];
    list.push(a);
    sliceMap.set(key, list);
  }
  const symbolRegimeSlices: SymbolRegimeSliceRow[] = Array.from(sliceMap.entries())
    .map(([, list]) => {
      const sample = list[0];
      const sliceWins = list.filter((x) => x.netPnlAfterCostsUsd > 0).length;
      const gross = round2(list.reduce((s, x) => s + x.grossRealizedPnlUsd, 0));
      const costs = round2(list.reduce((s, x) => s + x.feeUsd + x.estimatedSlippageUsd, 0));
      const net = round2(list.reduce((s, x) => s + x.netPnlAfterCostsUsd, 0));
      const expectancy = round2(net / list.length);
      const absGross = list.reduce((s, x) => s + Math.abs(x.grossRealizedPnlUsd), 0);
      const costDragPct = absGross > 1e-6 ? round2((costs / absGross) * 100) : 0;
      const rs = list.map((x) => x.realizedR).filter((r): r is number => r !== null);
      const gateAction: SymbolRegimeSliceRow['gateAction'] =
        list.length >= 3 && expectancy < 0
          ? 'WAIT'
          : list.length >= 2 && costDragPct > 35
          ? 'RESTRICT'
          : 'ALLOW';
      return {
        symbol: sample.symbol,
        regime: sample.regime,
        tradesCount: list.length,
        winsCount: sliceWins,
        winRatePct: round2((sliceWins / list.length) * 100),
        grossPnlUsd: gross,
        totalCostsUsd: costs,
        netPnlUsd: net,
        expectancyUsd: expectancy,
        avgR: rs.length > 0 ? Number((rs.reduce((s, r) => s + r, 0) / rs.length).toFixed(2)) : null,
        costDragPct,
        gateAction,
      };
    })
    .sort((a, b) => a.expectancyUsd - b.expectancyUsd);

  // 5. Calibration & sample adequacy status
  const q = input.quantEvidence;
  const requiredOosSample = 30;
  const requiredShadowBars = 250;
  let calibrationStatus: CausalDecisionScorecard['calibration']['status'] = 'CALIBRATED';
  if (q.maxPsi > 0.25 || q.bestEce > 0.08 || q.cscvPbo >= 0.5) {
    calibrationStatus = 'DEGRADED';
  } else if (closedTradesCount < requiredOosSample || q.shadowBarsCount < requiredShadowBars) {
    calibrationStatus = 'INSUFFICIENT_SAMPLE';
  } else if (q.bestEce > 0.05 || q.bestDsr < 0.95) {
    calibrationStatus = 'DRIFT_CAUTION';
  }

  // Deterministic adaptive guidance recommendations
  const recommendations: string[] = [];
  if (closedTradesCount < requiredOosSample) {
    recommendations.push(
      `Hold conservative sizing: ${closedTradesCount}/${requiredOosSample} closed OOS paper fills recorded so far.`
    );
  }
  if (q.shadowBarsCount < requiredShadowBars) {
    recommendations.push(
      `Accumulate closed-bar evidence: ${q.shadowBarsCount}/${requiredShadowBars} shadow bars collected.`
    );
  }
  if (costDragPctOfGross > 25 && closedTradesCount > 0) {
    recommendations.push(
      `Execution friction is high (${costDragPctOfGross}% of absolute gross move): favor post-only LIMIT entries over MARKET.`
    );
  }
  if (calibrationStatus === 'DEGRADED') {
    recommendations.push(
      `Model calibration degraded (ECE=${q.bestEce.toFixed(4)}, PSI=${q.maxPsi.toFixed(3)}, PBO=${q.cscvPbo.toFixed(2)}): shrink risk and recalibrate before expanding.`
    );
  }
  const worstRegime = regimeBreakdown.find((r) => r.tradesCount >= 3 && r.expectancyUsd < 0);
  if (worstRegime) {
    recommendations.push(
      `Abstain or reduce risk in regime ${worstRegime.regime}: negative net expectancy ($${worstRegime.expectancyUsd.toFixed(2)}/trade over ${worstRegime.tradesCount} trades).`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Observed paper expectancy, cost drag, and calibration bounds are healthy—continue L2 evidence accumulation.'
    );
  }

  return {
    evaluatedAtIso,
    epistemicDisclaimer:
      'Capital flow and participant reads derive solely from observed closed bars, prices, and Risk Guardian telemetry—never hidden dark-pool or OTC books.',
    capitalFlow: {
      epistemicBasis: 'PRICE_VOLUME_PROXY',
      regimeTone,
      leaderCategory,
      laggardCategory,
      categories,
    },
    participants: {
      epistemicBasis: 'STATISTICAL_INFERENCE',
      observedCount: signals.length,
      exhaustionVetoCount: signals.filter((s) => s.inference === 'EXHAUSTION_VETO').length,
      integrityHoldCount: signals.filter((s) => s.inference === 'DATA_INTEGRITY_HOLD').length,
      signals,
    },
    attributions: attributions.slice(0, 25),
    calibration: {
      status: calibrationStatus,
      closedFillsCount: closedTradesCount,
      requiredOosSample,
      shadowBarsCount: q.shadowBarsCount,
      requiredShadowBars,
      bestDsr: q.bestDsr,
      bestEce: q.bestEce,
      cscvPbo: q.cscvPbo,
      maxPsi: q.maxPsi,
      costRatio: q.costRatio,
    },
    decisions: {
      closedTradesCount,
      winsCount: wins.length,
      lossesCount: losses.length,
      winRatePct,
      grossRealizedPnlUsd,
      totalFeesUsd,
      estimatedSlippageUsd,
      netRealizedPnlUsd,
      netExpectancyUsd,
      profitFactor,
      avgRealizedR,
      costDragPctOfGross,
      totalVetoes,
      vetoesByStep,
      regimeBreakdown,
      symbolRegimeSlices,
    },
    recommendations,
  };
}

export interface CausalExecutionPolicyDecision {
  shouldAbstain: boolean;
  sizingMultiplier: number;
  preferPostOnlyLimit: boolean;
  reason: string | null;
}

/**
 * Pure closed-loop feedback rule translating the Causal Decision Scorecard into
 * concrete execution adjustments (regime abstention, calibration sizing throttle,
 * and maker-friendly LIMIT preference when cost drag erodes gross edge).
 */
export function evaluateCausalExecutionPolicy(
  scorecard: CausalDecisionScorecard,
  context: { regime: string; symbol?: string; orderType?: string }
): CausalExecutionPolicyDecision {
  // Check exact (symbol, regime) slice first for sharper execution gating
  if (context.symbol) {
    const slice = scorecard.decisions.symbolRegimeSlices.find(
      (s) => s.symbol === context.symbol && s.regime === context.regime
    );
    if (slice && slice.gateAction === 'WAIT') {
      return {
        shouldAbstain: true,
        sizingMultiplier: 0,
        preferPostOnlyLimit: true,
        reason: `Causal policy abstained on ${context.symbol} in ${context.regime}: negative net expectancy ($${slice.expectancyUsd.toFixed(2)}/trade over ${slice.tradesCount} closed fills).`,
      };
    }
    if (slice && slice.gateAction === 'RESTRICT') {
      return {
        shouldAbstain: false,
        sizingMultiplier: 0.5,
        preferPostOnlyLimit: true,
        reason: `Causal policy restricted ${context.symbol} in ${context.regime} to 0.50x LIMIT: cost drag ${slice.costDragPct.toFixed(1)}% of gross move.`,
      };
    }
  }

  const regimeRow = scorecard.decisions.regimeBreakdown.find(
    (r) => r.regime === context.regime
  );
  if (regimeRow && regimeRow.tradesCount >= 3 && regimeRow.expectancyUsd < 0) {
    return {
      shouldAbstain: true,
      sizingMultiplier: 0,
      preferPostOnlyLimit: true,
      reason: `Causal policy abstained in regime ${context.regime}: negative net expectancy ($${regimeRow.expectancyUsd.toFixed(2)}/trade over ${regimeRow.tradesCount} closed fills).`,
    };
  }

  let sizingMultiplier = 1.0;
  const notes: string[] = [];
  if (scorecard.calibration.status === 'DEGRADED') {
    sizingMultiplier = 0.5;
    notes.push(
      `sizing scaled to 0.50x (calibration DEGRADED: ECE=${scorecard.calibration.bestEce.toFixed(3)}, PSI=${scorecard.calibration.maxPsi.toFixed(3)}, PBO=${scorecard.calibration.cscvPbo.toFixed(2)})`
    );
  } else if (scorecard.calibration.status === 'DRIFT_CAUTION') {
    sizingMultiplier = 0.75;
    notes.push('sizing scaled to 0.75x (calibration DRIFT_CAUTION)');
  }

  const preferPostOnlyLimit =
    scorecard.decisions.closedTradesCount > 0 && scorecard.decisions.costDragPctOfGross > 25;
  if (preferPostOnlyLimit && context.orderType === 'MARKET') {
    notes.push(
      `upgraded MARKET -> LIMIT (cost drag ${scorecard.decisions.costDragPctOfGross.toFixed(1)}% of gross)`
    );
  }

  return {
    shouldAbstain: false,
    sizingMultiplier,
    preferPostOnlyLimit,
    reason: notes.length > 0 ? `Causal policy: ${notes.join(' · ')}` : null,
  };
}

