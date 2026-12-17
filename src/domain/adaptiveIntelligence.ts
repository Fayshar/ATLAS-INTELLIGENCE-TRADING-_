// Pure Domain Layer — Intermarket Intelligence, Concept Lifecycle & Adaptive Arbitration
// Implements zero-I/O cross-asset lead-lag analysis, formalized concept decay monitoring,
// and competing Bullish/Bearish/Neutral hypothesis arbitration with switching hysteresis & abstention.

import type { Candle, MarketAsset } from '../types/atlas.ts';
import type { MarketStateSnapshot } from './arateEngine.ts';
import { labelForwardExcursion } from './excursionLabeler.ts';
import type { TradeCandidate } from './strategyOrchestrator.ts';

export type ConceptLifecycleStage = 'DISCOVERED' | 'FORMALIZED' | 'VALIDATED' | 'ADAPTIVE';

export type ConceptCalibrationStatus =
  | 'UNCALIBRATED'
  | 'PROVISIONAL_CALIBRATED'
  | 'EMPIRICALLY_CALIBRATED'
  | 'DEGRADED_DECAY';

export type CanonicalConceptId =
  | 'CONCEPT_LIQUIDITY_SWEEP'
  | 'CONCEPT_FAILED_MOVE_TRAP'
  | 'CONCEPT_FVG_IMBALANCE'
  | 'CONCEPT_ORDER_BLOCK_IFC'
  | 'CONCEPT_POC_REVERSION'
  | 'CONCEPT_TREND_CONTINUATION';

export interface IntermarketPairSignal {
  pairId: string;
  leadSymbol: string;
  lagSymbol: string;
  relationship: 'POSITIVE_BETA' | 'INVERSE_MACRO' | 'RISK_SENTIMENT';
  leadChangePct: number;
  lagChangePct: number;
  spreadDeltaPct: number;
  correlationState: 'ALIGNED' | 'DIVERGENT' | 'BREAKDOWN';
  interpretation: string;
}

export interface IntermarketSummary {
  macroRegimeBias: 'RISK_ON' | 'RISK_OFF' | 'ROTATION';
  crossAssetCoherencePct: number;
  divergenceAlertsCount: number;
  pairs: IntermarketPairSignal[];
  generatedAtIso: string;
}

export interface ConceptOutcomeRecord {
  outcomeId: string;
  conceptId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  predictedProb: number; // [0, 1] probability assigned prior to outcome
  outcomeWin: boolean;
  realizedR: number;
  mfeR: number;
  maeR: number;
  resolvedAtIso: string;
  source: 'EXCURSION_LABELER' | 'PAPER_FILL';
}

export interface EmpiricalConceptPosterior {
  conceptId: string;
  wins: number;
  losses: number;
  sampleSize: number;
  /** Beta-Binomial posterior mean win probability in percentage [0, 100], or null when sampleSize === 0. */
  posteriorMeanPct: number | null;
  /** Recent trailing window empirical win rate (%) used for decay estimation. */
  recentRollingWinPct: number | null;
  brierScore: number | null;
  decayScore: number;
  calibrationStatus: ConceptCalibrationStatus;
  lastUpdatedIso: string | null;
}

export interface CalibrationBucketMetric {
  bucketLabel: string;
  binLower: number;
  binUpper: number;
  count: number;
  meanPredictedProb: number;
  empiricalWinRate: number;
  absCalibrationError: number;
}

export interface CalibrationLedgerSummary {
  sampleSize: number;
  calibrationStatus: ConceptCalibrationStatus;
  ece: number | null;
  brierScore: number | null;
  empiricalWinRatePct: number | null;
  meanRealizedR: number | null;
  buckets: CalibrationBucketMetric[];
  computedAtIso: string;
}

export interface ConceptEvaluation {
  conceptId: string;
  name: string;
  lifecycleStage: ConceptLifecycleStage;
  historicalReliabilityPct: number | null;
  calibrationStatus: ConceptCalibrationStatus;
  sampleSize: number;
  brierScore: number | null;
  decayScore: number; // 0 = zero decay, 1 = full alpha decay
  activeNow: boolean;
  evidenceDetail: string;
}

export interface HypothesisScore {
  stance: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  score: number;
  supportingSignals: string[];
}

export interface AdaptiveArbitrationDecision {
  symbol: string;
  winningStance: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  actionRecommendation: 'ACT_BULLISH' | 'ACT_BEARISH' | 'ABSTAIN';
  confidencePct: number;
  hysteresisLocked: boolean;
  hypotheses: HypothesisScore[];
  contradictions: string[];
  abstainReason: string | null;
  dominantConceptIds: string[];
  evaluatedAtIso: string;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function computeIntermarketSignals(
  assets: MarketAsset[],
  nowIso: string = new Date().toISOString()
): IntermarketSummary {
  const bySymbol = new Map(assets.map((a) => [a.symbol, a]));
  const pairs: IntermarketPairSignal[] = [];

  const definitions: Array<{
    pairId: string;
    lead: string;
    lag: string;
    relationship: IntermarketPairSignal['relationship'];
    label: string;
  }> = [
    {
      pairId: 'CRYPTO_BETA_BTC_ETH',
      lead: 'BTC/USD',
      lag: 'ETH/USD',
      relationship: 'POSITIVE_BETA',
      label: 'Digital asset beta transmission',
    },
    {
      pairId: 'MACRO_SPX_BTC',
      lead: 'SPY',
      lag: 'BTC/USD',
      relationship: 'RISK_SENTIMENT',
      label: 'Equity risk appetite vs high-beta liquidity',
    },
    {
      pairId: 'TECH_SPX_NVDA',
      lead: 'SPY',
      lag: 'NVDA',
      relationship: 'POSITIVE_BETA',
      label: 'Index breadth vs semiconductor momentum',
    },
    {
      pairId: 'FX_DOLLAR_GOLD',
      lead: 'EUR/USD',
      lag: 'GOLD',
      relationship: 'INVERSE_MACRO',
      label: 'G10 dollar cycle vs sovereign store of value',
    },
    {
      pairId: 'ENERGY_PRECIOUS_INFLATION',
      lead: 'CRUDE-WTI',
      lag: 'GOLD',
      relationship: 'RISK_SENTIMENT',
      label: 'Energy supply pulse vs precious-metals inflation hedge',
    },
    {
      pairId: 'CRYPTO_L1_SOL_ETH',
      lead: 'ETH/USD',
      lag: 'SOL/USD',
      relationship: 'POSITIVE_BETA',
      label: 'High-beta Layer-1 digital asset dispersion',
    },
  ];

  for (const def of definitions) {
    const leadAsset = bySymbol.get(def.lead);
    const lagAsset =
      def.pairId === 'FX_DOLLAR_GOLD'
        ? bySymbol.get('GOLD') ?? bySymbol.get('XAU/USD')
        : bySymbol.get(def.lag);
    if (!leadAsset || !lagAsset) continue;

    const lagDisplaySymbol = lagAsset.symbol;
    const leadChg = leadAsset.change24h;
    const lagChg = lagAsset.change24h;
    const spreadDelta = Number((leadChg - lagChg).toFixed(2));

    let correlationState: IntermarketPairSignal['correlationState'] = 'ALIGNED';
    if (def.relationship === 'INVERSE_MACRO') {
      // EUR/USD and XAU/USD (or GOLD) typically co-move against USD; sharp decoupling warns macro regime rotation
      correlationState =
        Math.abs(spreadDelta) > 3.2
          ? 'BREAKDOWN'
          : Math.sign(leadChg) !== Math.sign(lagChg) && Math.abs(spreadDelta) > 1.2
          ? 'DIVERGENT'
          : 'ALIGNED';
    } else {
      const sameSign = leadChg === 0 || lagChg === 0 || Math.sign(leadChg) === Math.sign(lagChg);
      correlationState =
        !sameSign && Math.abs(spreadDelta) > 3.5
          ? 'BREAKDOWN'
          : !sameSign || Math.abs(spreadDelta) > 2.4
          ? 'DIVERGENT'
          : 'ALIGNED';
    }

    pairs.push({
      pairId: def.pairId,
      leadSymbol: def.lead,
      lagSymbol: lagDisplaySymbol,
      relationship: def.relationship,
      leadChangePct: Number(leadChg.toFixed(2)),
      lagChangePct: Number(lagChg.toFixed(2)),
      spreadDeltaPct: spreadDelta,
      correlationState,
      interpretation: `${def.label}: ${def.lead} (${leadChg >= 0 ? '+' : ''}${leadChg.toFixed(2)}%) vs ${lagDisplaySymbol} (${lagChg >= 0 ? '+' : ''}${lagChg.toFixed(2)}%) → ${correlationState}`,
    });
  }

  const spyChg = bySymbol.get('SPY')?.change24h ?? 0;
  const btcChg = bySymbol.get('BTC/USD')?.change24h ?? 0;
  const xauChg = (bySymbol.get('GOLD') ?? bySymbol.get('XAU/USD'))?.change24h ?? 0;

  const macroRegimeBias: IntermarketSummary['macroRegimeBias'] =
    spyChg > 0.3 && btcChg > 0.5
      ? 'RISK_ON'
      : spyChg < -0.5 && xauChg > 0.2
      ? 'RISK_OFF'
      : 'ROTATION';

  const divergenceAlertsCount = pairs.filter((p) => p.correlationState !== 'ALIGNED').length;
  const coherenceRaw = pairs.length > 0 ? ((pairs.length - divergenceAlertsCount * 0.65) / pairs.length) * 100 : 75;

  return {
    macroRegimeBias,
    crossAssetCoherencePct: Number(clamp(coherenceRaw, 18, 99).toFixed(1)),
    divergenceAlertsCount,
    pairs,
    generatedAtIso: nowIso,
  };
}

export function computeEmpiricalConceptPosteriors(
  outcomes: ConceptOutcomeRecord[],
  nowIso: string = new Date().toISOString()
): Record<string, EmpiricalConceptPosterior> {
  const byConcept = new Map<string, ConceptOutcomeRecord[]>();
  for (const item of outcomes) {
    const arr = byConcept.get(item.conceptId) ?? [];
    arr.push(item);
    byConcept.set(item.conceptId, arr);
  }

  const out: Record<string, EmpiricalConceptPosterior> = {};
  for (const [conceptId, records] of byConcept.entries()) {
    const sorted = [...records].sort((a, b) => a.resolvedAtIso.localeCompare(b.resolvedAtIso));
    const sampleSize = sorted.length;
    if (sampleSize === 0) {
      out[conceptId] = {
        conceptId,
        wins: 0,
        losses: 0,
        sampleSize: 0,
        posteriorMeanPct: null,
        recentRollingWinPct: null,
        brierScore: null,
        decayScore: 0,
        calibrationStatus: 'UNCALIBRATED',
        lastUpdatedIso: null,
      };
      continue;
    }

    const wins = sorted.filter((r) => r.outcomeWin).length;
    const losses = sampleSize - wins;
    // Uniform Beta(1, 1) conjugate posterior update from empirical observations only
    const alphaPost = 1 + wins;
    const betaPost = 1 + losses;
    const posteriorMeanPct = Number(((alphaPost / (alphaPost + betaPost)) * 100).toFixed(1));

    const brierSum = sorted.reduce((sum, rec) => {
      const p = clamp(rec.predictedProb, 0.001, 0.999);
      const y = rec.outcomeWin ? 1 : 0;
      return sum + (p - y) * (p - y);
    }, 0);
    const brierScore = Number((brierSum / sampleSize).toFixed(4));

    const recentSlice = sorted.slice(-Math.min(10, Math.max(3, Math.floor(sampleSize / 3))));
    const recentWins = recentSlice.filter((r) => r.outcomeWin).length;
    const recentRollingWinPct = Number(((recentWins / recentSlice.length) * 100).toFixed(1));

    const baselinePct = (wins / sampleSize) * 100;
    const dropRatio = baselinePct > 0 ? Math.max(0, (baselinePct - recentRollingWinPct) / Math.max(25, baselinePct)) : 0;
    const decayScore = Number(clamp(dropRatio, 0, 1).toFixed(3));

    const calibrationStatus: ConceptCalibrationStatus =
      decayScore >= 0.35
        ? 'DEGRADED_DECAY'
        : sampleSize >= 15
        ? 'EMPIRICALLY_CALIBRATED'
        : 'PROVISIONAL_CALIBRATED';

    out[conceptId] = {
      conceptId,
      wins,
      losses,
      sampleSize,
      posteriorMeanPct,
      recentRollingWinPct,
      brierScore,
      decayScore,
      calibrationStatus,
      lastUpdatedIso: sorted[sorted.length - 1]?.resolvedAtIso ?? nowIso,
    };
  }
  return out;
}

export function computeEmpiricalCalibrationLedger(
  outcomes: ConceptOutcomeRecord[],
  binsCount = 5,
  nowIso: string = new Date().toISOString()
): CalibrationLedgerSummary {
  const sampleSize = outcomes.length;
  if (sampleSize === 0) {
    return {
      sampleSize: 0,
      calibrationStatus: 'UNCALIBRATED',
      ece: null,
      brierScore: null,
      empiricalWinRatePct: null,
      meanRealizedR: null,
      buckets: [],
      computedAtIso: nowIso,
    };
  }

  const bins = Math.max(2, Math.min(10, Math.floor(binsCount)));
  const grouped: Array<ConceptOutcomeRecord[]> = Array.from({ length: bins }, () => []);
  let brierSum = 0;
  let wins = 0;
  let realizedRSum = 0;

  for (const item of outcomes) {
    const p = clamp(item.predictedProb, 0, 1);
    const y = item.outcomeWin ? 1 : 0;
    brierSum += (p - y) * (p - y);
    wins += y;
    realizedRSum += Number.isFinite(item.realizedR) ? item.realizedR : 0;
    const idx = Math.min(bins - 1, Math.max(0, Math.floor(p * bins)));
    grouped[idx].push(item);
  }

  const buckets: CalibrationBucketMetric[] = [];
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const list = grouped[b];
    if (list.length === 0) continue;
    const meanPred = list.reduce((s, r) => s + clamp(r.predictedProb, 0, 1), 0) / list.length;
    const empRate = list.filter((r) => r.outcomeWin).length / list.length;
    const absErr = Math.abs(meanPred - empRate);
    ece += (list.length / sampleSize) * absErr;
    buckets.push({
      bucketLabel: `${(b / bins).toFixed(2)}-${((b + 1) / bins).toFixed(2)}`,
      binLower: Number((b / bins).toFixed(2)),
      binUpper: Number(((b + 1) / bins).toFixed(2)),
      count: list.length,
      meanPredictedProb: Number(meanPred.toFixed(4)),
      empiricalWinRate: Number(empRate.toFixed(4)),
      absCalibrationError: Number(absErr.toFixed(4)),
    });
  }

  const roundedEce = Number(ece.toFixed(4));
  const brierScore = Number((brierSum / sampleSize).toFixed(4));
  const calibrationStatus: ConceptCalibrationStatus =
    sampleSize < 15
      ? 'PROVISIONAL_CALIBRATED'
      : roundedEce > 0.12
      ? 'DEGRADED_DECAY'
      : 'EMPIRICALLY_CALIBRATED';

  return {
    sampleSize,
    calibrationStatus,
    ece: roundedEce,
    brierScore,
    empiricalWinRatePct: Number(((wins / sampleSize) * 100).toFixed(1)),
    meanRealizedR: Number((realizedRSum / sampleSize).toFixed(3)),
    buckets,
    computedAtIso: nowIso,
  };
}

/**
 * Non-leaky walk-forward excursion evaluator for active concept triggers on closed historical bars.
 * Evaluates strictly future bars [entryIndex + 1 ... entryIndex + horizonBars] via Spec V1 excursionLabeler.
 */
export function deriveConceptOutcomesFromExcursions(params: {
  symbol: string;
  bars: Candle[];
  conceptIds?: string[];
  horizonBars?: number;
  nowIso?: string;
}): ConceptOutcomeRecord[] {
  const { symbol, bars } = params;
  const horizonBars = Math.max(4, Math.min(24, Math.floor(params.horizonBars ?? 10)));
  if (!Array.isArray(bars) || bars.length < horizonBars + 18) return [];
  const nowIso = params.nowIso ?? new Date().toISOString();
  const allowedConcepts = new Set(
    params.conceptIds ?? [
      'CONCEPT_LIQUIDITY_SWEEP',
      'CONCEPT_FAILED_MOVE_TRAP',
      'CONCEPT_FVG_IMBALANCE',
      'CONCEPT_ORDER_BLOCK_IFC',
      'CONCEPT_POC_REVERSION',
      'CONCEPT_TREND_CONTINUATION',
    ]
  );
  const outcomes: ConceptOutcomeRecord[] = [];
  const maxEntryIndex = bars.length - horizonBars - 1;

  for (let i = 14; i <= maxEntryIndex; i++) {
    const prev = bars[i - 1];
    const curr = bars[i];
    const range = Math.max(1e-8, curr.high - curr.low);
    const atrApprox =
      bars.slice(i - 10, i + 1).reduce((s, b) => s + Math.max(1e-8, b.high - b.low), 0) / 11;

    const triggered: Array<{ conceptId: string; side: 'BUY' | 'SELL'; predictedProb: number }> = [];

    // Causal price-action / structure pattern checks up to bar `i` only
    const windowLow = Math.min(...bars.slice(i - 8, i).map((b) => b.low));
    const windowHigh = Math.max(...bars.slice(i - 8, i).map((b) => b.high));
    if (allowedConcepts.has('CONCEPT_LIQUIDITY_SWEEP')) {
      if (curr.low < windowLow && curr.close > windowLow) {
        triggered.push({ conceptId: 'CONCEPT_LIQUIDITY_SWEEP', side: 'BUY', predictedProb: 0.56 });
      } else if (curr.high > windowHigh && curr.close < windowHigh) {
        triggered.push({ conceptId: 'CONCEPT_LIQUIDITY_SWEEP', side: 'SELL', predictedProb: 0.56 });
      }
    }

    if (allowedConcepts.has('CONCEPT_FAILED_MOVE_TRAP')) {
      if (prev.close < windowLow && curr.close > prev.high) {
        triggered.push({ conceptId: 'CONCEPT_FAILED_MOVE_TRAP', side: 'BUY', predictedProb: 0.58 });
      } else if (prev.close > windowHigh && curr.close < prev.low) {
        triggered.push({ conceptId: 'CONCEPT_FAILED_MOVE_TRAP', side: 'SELL', predictedProb: 0.58 });
      }
    }

    if (allowedConcepts.has('CONCEPT_FVG_IMBALANCE') && i >= 2) {
      const b2 = bars[i - 2];
      if (curr.low > b2.high) {
        triggered.push({ conceptId: 'CONCEPT_FVG_IMBALANCE', side: 'BUY', predictedProb: 0.54 });
      } else if (curr.high < b2.low) {
        triggered.push({ conceptId: 'CONCEPT_FVG_IMBALANCE', side: 'SELL', predictedProb: 0.54 });
      }
    }

    if (allowedConcepts.has('CONCEPT_ORDER_BLOCK_IFC')) {
      const bodyRatio = Math.abs(curr.close - curr.open) / range;
      if (bodyRatio > 0.65 && curr.close > prev.high) {
        triggered.push({ conceptId: 'CONCEPT_ORDER_BLOCK_IFC', side: 'BUY', predictedProb: 0.53 });
      } else if (bodyRatio > 0.65 && curr.close < prev.low) {
        triggered.push({ conceptId: 'CONCEPT_ORDER_BLOCK_IFC', side: 'SELL', predictedProb: 0.53 });
      }
    }

    if (allowedConcepts.has('CONCEPT_POC_REVERSION')) {
      const meanClose = bars.slice(i - 10, i + 1).reduce((s, b) => s + b.close, 0) / 11;
      const distAtr = (curr.close - meanClose) / Math.max(1e-8, atrApprox);
      if (distAtr <= -1.25) {
        triggered.push({ conceptId: 'CONCEPT_POC_REVERSION', side: 'BUY', predictedProb: 0.55 });
      } else if (distAtr >= 1.25) {
        triggered.push({ conceptId: 'CONCEPT_POC_REVERSION', side: 'SELL', predictedProb: 0.55 });
      }
    }

    if (allowedConcepts.has('CONCEPT_TREND_CONTINUATION')) {
      const smaFast = bars.slice(i - 3, i + 1).reduce((s, b) => s + b.close, 0) / 4;
      const smaSlow = bars.slice(i - 10, i + 1).reduce((s, b) => s + b.close, 0) / 11;
      if (smaFast > smaSlow && curr.close > smaFast && prev.close <= smaFast) {
        triggered.push({ conceptId: 'CONCEPT_TREND_CONTINUATION', side: 'BUY', predictedProb: 0.55 });
      } else if (smaFast < smaSlow && curr.close < smaFast && prev.close >= smaFast) {
        triggered.push({ conceptId: 'CONCEPT_TREND_CONTINUATION', side: 'SELL', predictedProb: 0.55 });
      }
    }

    for (const trig of triggered) {
      const stopDist = Math.max(curr.close * 0.002, atrApprox * 1.35);
      const targetDist = stopDist * 1.5;
      const stopPrice = trig.side === 'BUY' ? curr.close - stopDist : curr.close + stopDist;
      const targetPrice = trig.side === 'BUY' ? curr.close + targetDist : curr.close - targetDist;

      const label = labelForwardExcursion({
        bars,
        entryIndex: i,
        side: trig.side,
        entryPrice: curr.close,
        stopPrice,
        targetPrice,
        horizonBars,
      });
      if (label.outcome === 'INSUFFICIENT_FUTURE_BARS') continue;
      outcomes.push({
        outcomeId: `EXC-${symbol.replace(/[^A-Z0-9]/gi, '')}-${trig.conceptId}-${i}`,
        conceptId: trig.conceptId,
        symbol,
        side: trig.side,
        predictedProb: trig.predictedProb,
        outcomeWin: label.realizedR > 0,
        realizedR: label.realizedR,
        mfeR: label.mfeR,
        maeR: label.maeR,
        resolvedAtIso: nowIso,
        source: 'EXCURSION_LABELER',
      });
    }
  }

  return outcomes;
}

function resolveConceptLifecycleStage(
  posterior: EmpiricalConceptPosterior | undefined
): ConceptLifecycleStage {
  if (!posterior || posterior.sampleSize === 0) return 'DISCOVERED';
  if (posterior.sampleSize < 10) return 'FORMALIZED';
  if (posterior.sampleSize < 25 || posterior.decayScore >= 0.25) return 'VALIDATED';
  return 'ADAPTIVE';
}

export function evaluateConceptRegistry(
  snapshot: MarketStateSnapshot,
  posteriorsById?: Record<string, EmpiricalConceptPosterior>
): ConceptEvaluation[] {
  const { liquidityOrderFlow, structure, regime, indicators, trend } = snapshot;

  const definitions: Array<{
    conceptId: CanonicalConceptId;
    name: string;
    activeNow: boolean;
    evidenceDetail: string;
  }> = [
    {
      conceptId: 'CONCEPT_LIQUIDITY_SWEEP',
      name: 'Stop-Run Liquidity Sweep & Reclaim',
      activeNow: liquidityOrderFlow.liquiditySweep !== 'NONE' && liquidityOrderFlow.reclaimDetected,
      evidenceDetail:
        liquidityOrderFlow.liquiditySweep !== 'NONE'
          ? `${liquidityOrderFlow.liquiditySweep} (reclaim=${liquidityOrderFlow.reclaimDetected})`
          : 'No active swing sweep in current bar window',
    },
    {
      conceptId: 'CONCEPT_FAILED_MOVE_TRAP',
      name: 'Failed Breakout / Bear & Bull Trap',
      activeNow: liquidityOrderFlow.trapSignal !== 'NONE',
      evidenceDetail:
        liquidityOrderFlow.trapSignal !== 'NONE'
          ? `Detected ${liquidityOrderFlow.trapSignal} against auction bounds`
          : 'No failed move trap triggered',
    },
    {
      conceptId: 'CONCEPT_FVG_IMBALANCE',
      name: 'Fair Value Gap (3-Candle Displacement)',
      activeNow: structure.nearestImbalanceZone !== null,
      evidenceDetail: structure.nearestImbalanceZone
        ? `${structure.nearestImbalanceZone.side} [${structure.nearestImbalanceZone.lower} – ${structure.nearestImbalanceZone.upper}] (${structure.fvgCount} zones)`
        : 'Auction balanced — zero open FVG pockets',
    },
    {
      conceptId: 'CONCEPT_ORDER_BLOCK_IFC',
      name: 'Institutional Funding Candle / Order Block',
      activeNow: structure.orderBlockZone !== null,
      evidenceDetail: structure.orderBlockZone
        ? `${structure.orderBlockZone.side} [${structure.orderBlockZone.lower} – ${structure.orderBlockZone.upper}] (${structure.orderBlockZone.strengthPct}% str)`
        : 'No unmitigated funding candle near price',
    },
    {
      conceptId: 'CONCEPT_POC_REVERSION',
      name: 'Volume Profile POC Mean-Reversion',
      activeNow: regime.current === 'MEAN_REVERTING' && Math.abs(indicators.rsi14 - 50) >= 8,
      evidenceDetail: `POC $${liquidityOrderFlow.volumeProfile.pocPrice} · Auction ${liquidityOrderFlow.volumeProfile.auctionAcceptance}`,
    },
    {
      conceptId: 'CONCEPT_TREND_CONTINUATION',
      name: 'Hysteresis-Gated Trend Acceleration',
      activeNow:
        (regime.current === 'TRENDING_UP' || regime.current === 'TRENDING_DOWN') &&
        !trend.exhaustionDetected,
      evidenceDetail: `${trend.direction} str ${trend.strength}/100 · state ${trend.transitionState}`,
    },
  ];

  return definitions.map((def) => {
    const post = posteriorsById?.[def.conceptId];
    const sampleSize = post?.sampleSize ?? 0;
    const isUncalibrated = sampleSize === 0 || post?.posteriorMeanPct === null || post?.posteriorMeanPct === undefined;

    return {
      conceptId: def.conceptId,
      name: def.name,
      lifecycleStage: resolveConceptLifecycleStage(post),
      historicalReliabilityPct: isUncalibrated ? null : post.posteriorMeanPct,
      calibrationStatus: isUncalibrated ? 'UNCALIBRATED' : post.calibrationStatus,
      sampleSize,
      brierScore: post?.brierScore ?? null,
      decayScore: post ? post.decayScore : 0,
      activeNow: def.activeNow,
      evidenceDetail:
        isUncalibrated
          ? `${def.evidenceDetail} · UNCALIBRATED (0 empirical observations)`
          : `${def.evidenceDetail} · n=${sampleSize}, Brier=${post.brierScore ?? 'n/a'}`,
    };
  });
}

export function evaluateAdaptiveArbitration(params: {
  marketState: MarketStateSnapshot;
  candidates: TradeCandidate[];
  intermarketSignals: IntermarketSummary;
  previousDecision?: AdaptiveArbitrationDecision | null;
  posteriorsById?: Record<string, EmpiricalConceptPosterior>;
  nowIso?: string;
}): AdaptiveArbitrationDecision {
  const { marketState, candidates, intermarketSignals, previousDecision, posteriorsById } = params;
  const concepts = evaluateConceptRegistry(marketState, posteriorsById);

  let bullScore = 20;
  let bearScore = 20;
  let neutralScore = 25;

  const bullReasons: string[] = [];
  const bearReasons: string[] = [];
  const neutralReasons: string[] = [];
  const contradictions: string[] = [];

  if (marketState.trend.direction === 'BULLISH') {
    bullScore += 22 + marketState.trend.persistence * 12;
    bullReasons.push(`ARATE trend BULLISH (str ${marketState.trend.strength}, R² ${marketState.indicators.rollingRSquared})`);
  } else if (marketState.trend.direction === 'BEARISH') {
    bearScore += 22 + marketState.trend.persistence * 12;
    bearReasons.push(`ARATE trend BEARISH (str ${marketState.trend.strength}, R² ${marketState.indicators.rollingRSquared})`);
  } else {
    neutralScore += 24;
    neutralReasons.push(`Trend NEUTRAL in ${marketState.regime.current} regime`);
  }

  if (marketState.liquidityOrderFlow.orderFlowImbalancePct > 10) {
    bullScore += 14;
    bullReasons.push(`Bid OFI +${marketState.liquidityOrderFlow.orderFlowImbalancePct}%`);
  } else if (marketState.liquidityOrderFlow.orderFlowImbalancePct < -10) {
    bearScore += 14;
    bearReasons.push(`Ask OFI ${marketState.liquidityOrderFlow.orderFlowImbalancePct}%`);
  }

  if (marketState.liquidityOrderFlow.trapSignal === 'BEAR_TRAP_CONFIRMED' || marketState.liquidityOrderFlow.trapSignal === 'FAILED_BREAKDOWN') {
    bullScore += 18;
    bullReasons.push(`Liquidity trap reversal: ${marketState.liquidityOrderFlow.trapSignal}`);
  } else if (marketState.liquidityOrderFlow.trapSignal === 'BULL_TRAP_CONFIRMED' || marketState.liquidityOrderFlow.trapSignal === 'FAILED_BREAKOUT') {
    bearScore += 18;
    bearReasons.push(`Liquidity trap reversal: ${marketState.liquidityOrderFlow.trapSignal}`);
  }

  if (marketState.structure.lastBreak === 'BOS_BULLISH' || marketState.structure.lastBreak === 'CHOCH_BULLISH') {
    bullScore += 14;
    bullReasons.push(`Structure break ${marketState.structure.lastBreak}`);
  } else if (marketState.structure.lastBreak === 'BOS_BEARISH' || marketState.structure.lastBreak === 'CHOCH_BEARISH') {
    bearScore += 14;
    bearReasons.push(`Structure break ${marketState.structure.lastBreak}`);
  }

  if (intermarketSignals.macroRegimeBias === 'RISK_ON' && marketState.category !== 'Forex') {
    bullScore += 8;
    bullReasons.push(`Intermarket macro bias RISK_ON (${intermarketSignals.crossAssetCoherencePct}% coherent)`);
  } else if (intermarketSignals.macroRegimeBias === 'RISK_OFF' && marketState.category !== 'Commodities') {
    bearScore += 8;
    bearReasons.push(`Intermarket macro bias RISK_OFF`);
  }

  // Contradiction extraction
  if (marketState.trend.direction === 'BULLISH' && marketState.liquidityOrderFlow.cumulativeVolumeDelta < 0) {
    contradictions.push('Bullish price trend diverges from negative Cumulative Volume Delta (CVD)');
    neutralScore += 14;
  }
  if (marketState.trend.direction === 'BEARISH' && marketState.liquidityOrderFlow.cumulativeVolumeDelta > 0) {
    contradictions.push('Bearish price trend diverges from positive Cumulative Volume Delta (CVD)');
    neutralScore += 14;
  }
  if (marketState.trend.exhaustionDetected) {
    contradictions.push(`Momentum exhaustion detected at RSI(14)=${marketState.indicators.rsi14}`);
    neutralScore += 16;
  }
  if (intermarketSignals.divergenceAlertsCount >= 2) {
    contradictions.push(`${intermarketSignals.divergenceAlertsCount} cross-asset correlation divergences active`);
    neutralScore += 10;
  }
  if (marketState.noNewEntry) {
    contradictions.push(`Freshness quarantine active: ${marketState.quarantineReason ?? 'NO_NEW_ENTRY'}`);
    neutralScore += 45;
  }

  const buyCandidates = candidates.filter((c) => c.side === 'BUY');
  const sellCandidates = candidates.filter((c) => c.side === 'SELL');
  if (buyCandidates.length > 0 && sellCandidates.length > 0) {
    contradictions.push(`Conflicting simultaneous signals: ${buyCandidates.length} BUY vs ${sellCandidates.length} SELL`);
    neutralScore += 12;
  }

  const unsortedHypotheses: HypothesisScore[] = [
    { stance: 'BULLISH', score: Number(clamp(bullScore, 0, 100).toFixed(1)), supportingSignals: bullReasons },
    { stance: 'BEARISH', score: Number(clamp(bearScore, 0, 100).toFixed(1)), supportingSignals: bearReasons },
    { stance: 'NEUTRAL', score: Number(clamp(neutralScore, 0, 100).toFixed(1)), supportingSignals: neutralReasons },
  ];
  const hypotheses: HypothesisScore[] = unsortedHypotheses.sort((a, b) => b.score - a.score);

  const top = hypotheses[0];
  const runnerUp = hypotheses[1];
  const scoreMargin = Number((top.score - runnerUp.score).toFixed(1));

  // Switching hysteresis: if previous non-neutral stance is within 8 pts of opposite direction, lock or abstain
  let winningStance = top.stance;
  let hysteresisLocked = false;
  if (
    previousDecision &&
    previousDecision.winningStance !== top.stance &&
    scoreMargin < 8 &&
    !marketState.noNewEntry
  ) {
    winningStance = previousDecision.winningStance;
    hysteresisLocked = true;
  }

  let actionRecommendation: AdaptiveArbitrationDecision['actionRecommendation'] = 'ABSTAIN';
  let abstainReason: string | null = null;

  if (marketState.noNewEntry) {
    actionRecommendation = 'ABSTAIN';
    abstainReason = `ARATE quarantine blocks entry (${marketState.quarantineReason})`;
  } else if (winningStance === 'NEUTRAL' || scoreMargin < 10) {
    actionRecommendation = 'ABSTAIN';
    abstainReason = `Insufficient hypothesis separation (margin ${scoreMargin} pts < 10 pt threshold)`;
  } else if (contradictions.length >= 2 && candidates.length === 0) {
    actionRecommendation = 'ABSTAIN';
    abstainReason = `${contradictions.length} unresolved regime/order-flow contradictions`;
  } else {
    actionRecommendation = winningStance === 'BULLISH' ? 'ACT_BULLISH' : 'ACT_BEARISH';
  }

  const confidencePct = Number(clamp(45 + scoreMargin * 1.35 - contradictions.length * 6, 20, 96).toFixed(1));

  return {
    symbol: marketState.symbol,
    winningStance,
    actionRecommendation,
    confidencePct,
    hysteresisLocked,
    hypotheses,
    contradictions,
    abstainReason,
    dominantConceptIds: concepts.filter((c) => c.activeNow).map((c) => c.conceptId),
    evaluatedAtIso: params.nowIso ?? new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Prompt 2: Unified Multi-Asset, Multi-Timeframe Intelligence & Epistemic Separation
// ---------------------------------------------------------------------------

export type Prompt2AssetClass =
  | 'FOREX'
  | 'PRECIOUS_METALS'
  | 'INDICES'
  | 'EQUITIES'
  | 'ENERGY'
  | 'COMMODITIES'
  | 'CRYPTOCURRENCIES';

export const ALL_PROMPT2_ASSET_CLASSES: readonly Prompt2AssetClass[] = [
  'FOREX',
  'PRECIOUS_METALS',
  'INDICES',
  'EQUITIES',
  'ENERGY',
  'COMMODITIES',
  'CRYPTOCURRENCIES',
] as const;

export type VolatilityStressState = 'COMPRESSED' | 'NORMAL' | 'EXPANDING' | 'ABNORMAL_STRESS';

export interface AssetClassCoverageEntry {
  assetClass: Prompt2AssetClass;
  instrumentsCount: number;
  symbols: string[];
  coverageStatus: 'LIVE_VERIFIED' | 'BASELINE_DERIVED' | 'STALE_OR_MISSING';
  avgSpreadBps: number | null;
  avgVolatilityPct: number | null;
}

export interface EpistemicRecordItem {
  id: string;
  label: string;
  value: string;
  source: string;
  observedAtIso: string;
  epistemicStatus: 'OBSERVED_FACT' | 'CALCULATED_FEATURE' | 'MODEL_INTERPRETATION' | 'HYPOTHESIS';
}

export interface TimeframeCausalAlignment {
  timeframe: '5M' | '15M' | '1H' | '1D';
  barsEvaluated: number;
  lastClosedBarTime: string | null;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  atrPct: number;
  rsi14: number;
  causalClosedOnly: true;
}

export interface MultiAssetMtfIntelligenceReport {
  reportId: string;
  focusSymbol: string;
  generatedAtIso: string;
  advisoryOnly: true;
  autonomousExecutionAuthority: false;
  sevenClassCoverage: AssetClassCoverageEntry[];
  coveredClassesCount: number;
  mtfSync: {
    alignmentPct: number;
    dominantBias: 'BULLISH' | 'BEARISH' | 'MIXED';
    timeframes: TimeframeCausalAlignment[];
  };
  volatilityStress: {
    state: VolatilityStressState;
    abnormalConditionDetected: boolean;
    abnormalFlags: string[];
    regimeTransitionRiskPct: number;
  };
  intermarketCorrelation: {
    summary: IntermarketSummary;
    breakdownPairs: string[];
    divergencePairs: string[];
    correlationBreakdownDetected: boolean;
  };
  epistemicBuckets: {
    observedFacts: EpistemicRecordItem[];
    calculatedFeatures: EpistemicRecordItem[];
    modelInterpretations: EpistemicRecordItem[];
    hypotheses: EpistemicRecordItem[];
  };
}

export function mapMarketAssetToPrompt2Class(asset: Pick<MarketAsset, 'symbol' | 'category'>): Prompt2AssetClass {
  const sym = asset.symbol.toUpperCase();
  if (sym.includes('XAU') || sym.includes('GOLD') || sym.includes('XAG') || sym.includes('SILVER')) {
    return 'PRECIOUS_METALS';
  }
  if (sym.includes('CRUDE') || sym.includes('WTI') || sym.includes('BRENT') || sym.includes('USOIL') || sym.includes('NATGAS')) {
    return 'ENERGY';
  }
  if (sym === 'SPY' || sym === 'QQQ' || sym.includes('NASDAQ') || sym.includes('SPX') || sym.includes('US100') || sym.includes('US500')) {
    return 'INDICES';
  }
  if (asset.category === 'Forex') return 'FOREX';
  if (asset.category === 'Crypto') return 'CRYPTOCURRENCIES';
  if (asset.category === 'Commodities') return 'COMMODITIES';
  return 'EQUITIES';
}

function summarizeCausalTimeframe(
  tf: '5M' | '15M' | '1H' | '1D',
  candles: Candle[]
): TimeframeCausalAlignment {
  // Strictly exclude any trailing unclosed bar assumption by evaluating closed bars [0..length-1]
  const usable = candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.high >= c.low
  );
  if (usable.length < 4) {
    return {
      timeframe: tf,
      barsEvaluated: usable.length,
      lastClosedBarTime: usable.length > 0 ? usable[usable.length - 1].time : null,
      direction: 'NEUTRAL',
      atrPct: 0,
      rsi14: 50,
      causalClosedOnly: true,
    };
  }

  const last = usable[usable.length - 1];
  const fastWindow = usable.slice(-5);
  const slowWindow = usable.slice(-Math.min(20, usable.length));
  const emaFast = fastWindow.reduce((s, b) => s + b.close, 0) / fastWindow.length;
  const emaSlow = slowWindow.reduce((s, b) => s + b.close, 0) / slowWindow.length;

  let trSum = 0;
  let trCount = 0;
  let gains = 0;
  let losses = 0;
  const startIdx = Math.max(1, usable.length - 14);
  for (let i = startIdx; i < usable.length; i++) {
    const cur = usable[i];
    const prev = usable[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trSum += tr;
    trCount += 1;
    const diff = cur.close - prev.close;
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const atr = trCount > 0 ? trSum / trCount : 0;
  const atrPct = last.close > 0 ? Number(((atr / last.close) * 100).toFixed(3)) : 0;
  const rs = losses === 0 ? 100 : gains / losses;
  const rsi14 = losses === 0 ? (gains > 0 ? 100 : 50) : Number((100 - 100 / (1 + rs)).toFixed(1));

  const relDiffPct = emaSlow > 0 ? ((emaFast - emaSlow) / emaSlow) * 100 : 0;
  const direction: TimeframeCausalAlignment['direction'] =
    relDiffPct > 0.08 && rsi14 >= 52
      ? 'BULLISH'
      : relDiffPct < -0.08 && rsi14 <= 48
      ? 'BEARISH'
      : 'NEUTRAL';

  return {
    timeframe: tf,
    barsEvaluated: usable.length,
    lastClosedBarTime: last.time,
    direction,
    atrPct,
    rsi14,
    causalClosedOnly: true,
  };
}

export function evaluateMultiAssetMtfIntelligence(params: {
  assets: MarketAsset[];
  focusSymbol: string;
  marketState: MarketStateSnapshot;
  candlesByTimeframe: Partial<Record<'5M' | '15M' | '1H' | '1D', Candle[]>>;
  macroEventPhase?: string;
  nowIso?: string;
}): MultiAssetMtfIntelligenceReport {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const focusAsset =
    params.assets.find((a) => a.symbol === params.focusSymbol) ?? params.assets[0];

  // 1. 7-Asset-Class Coverage Matrix
  const grouped = new Map<Prompt2AssetClass, MarketAsset[]>();
  for (const cls of ALL_PROMPT2_ASSET_CLASSES) grouped.set(cls, []);
  for (const asset of params.assets) {
    const cls = mapMarketAssetToPrompt2Class(asset);
    grouped.get(cls)!.push(asset);
  }

  const sevenClassCoverage: AssetClassCoverageEntry[] = ALL_PROMPT2_ASSET_CLASSES.map((cls) => {
    const list = grouped.get(cls) ?? [];
    if (list.length === 0) {
      return {
        assetClass: cls,
        instrumentsCount: 0,
        symbols: [],
        coverageStatus: 'STALE_OR_MISSING',
        avgSpreadBps: null,
        avgVolatilityPct: null,
      };
    }
    const hasLive = list.some((a) => a.feedSource === 'LIVE_PUBLIC_API');
    const avgSpreadBps = Number(
      (list.reduce((s, a) => s + (Number.isFinite(a.spreadBps) ? a.spreadBps : 0), 0) / list.length).toFixed(2)
    );
    const avgVol = Number(
      (list.reduce((s, a) => s + Math.abs(Number.isFinite(a.change24h) ? a.change24h : 0), 0) / list.length).toFixed(2)
    );
    return {
      assetClass: cls,
      instrumentsCount: list.length,
      symbols: list.map((a) => a.symbol),
      coverageStatus: hasLive ? 'LIVE_VERIFIED' : 'BASELINE_DERIVED',
      avgSpreadBps,
      avgVolatilityPct: avgVol,
    };
  });

  // 2. Causal Multi-Timeframe Synchronization
  const tfOrder: Array<'5M' | '15M' | '1H' | '1D'> = ['5M', '15M', '1H', '1D'];
  const timeframes = tfOrder.map((tf) =>
    summarizeCausalTimeframe(tf, params.candlesByTimeframe[tf] ?? [])
  );
  const nonNeutral = timeframes.filter((t) => t.direction !== 'NEUTRAL');
  const bullCount = timeframes.filter((t) => t.direction === 'BULLISH').length;
  const bearCount = timeframes.filter((t) => t.direction === 'BEARISH').length;
  const dominantBias: 'BULLISH' | 'BEARISH' | 'MIXED' =
    bullCount > bearCount && bullCount >= 2
      ? 'BULLISH'
      : bearCount > bullCount && bearCount >= 2
      ? 'BEARISH'
      : 'MIXED';
  const maxDirCount = Math.max(bullCount, bearCount);
  const alignmentPct =
    nonNeutral.length === 0
      ? 50
      : Number(clamp((maxDirCount / timeframes.length) * 100, 25, 100).toFixed(1));

  // 3. Volatility & Abnormal Stress Detection
  const abnormalFlags: string[] = [];
  const ms = params.marketState;
  const garchVol = ms.garchAnnualizedVolPct ?? ms.indicators.atrPct * 16;
  if (!ms.validAndFresh || ms.noNewEntry) {
    abnormalFlags.push(`FEED_QUARANTINED:${ms.quarantineReason ?? 'STALE_OR_OOS'}`);
  }
  if (ms.regime.current === 'LIQUIDITY_VOID') {
    abnormalFlags.push('LIQUIDITY_VOID_REGIME');
  }
  if (focusAsset && ms.spreadBps > Math.max(8, focusAsset.spreadBps * 3.0)) {
    abnormalFlags.push(`SPREAD_BLOWOUT:${ms.spreadBps}bps`);
  }
  if (ms.indicators.atrPct >= 3.5 || garchVol >= 75) {
    abnormalFlags.push(`VOLATILITY_SPIKE:ATR=${ms.indicators.atrPct}%`);
  }
  if (Math.abs(ms.velocityZScore ?? 0) >= 3.0) {
    abnormalFlags.push(`VELOCITY_SHOCK:Z=${(ms.velocityZScore ?? 0).toFixed(2)}`);
  }

  const volState: VolatilityStressState =
    abnormalFlags.length > 0
      ? 'ABNORMAL_STRESS'
      : ms.regime.current === 'HIGH_VOL_CHOP' || ms.indicators.atrPct >= 1.8
      ? 'EXPANDING'
      : ms.indicators.atrPct <= 0.35
      ? 'COMPRESSED'
      : 'NORMAL';

  const regimeTransitionRiskPct = Number(
    clamp(
      ms.regime.transitionProbabilityPct + abnormalFlags.length * 14 + (dominantBias === 'MIXED' ? 10 : 0),
      5,
      98
    ).toFixed(1)
  );

  // 4. Cross-Asset Intermarket Correlation Breakdown
  const intermarketSummary = computeIntermarketSignals(params.assets, nowIso);
  const breakdownPairs = intermarketSummary.pairs
    .filter((p) => p.correlationState === 'BREAKDOWN')
    .map((p) => p.pairId);
  const divergencePairs = intermarketSummary.pairs
    .filter((p) => p.correlationState === 'DIVERGENT')
    .map((p) => p.pairId);

  // 5. Strict 4-Bucket Epistemic Separation with Provenance
  const observedAtIso = ms.timestampIso || nowIso;
  const sourceLabel = focusAsset?.feedSource === 'LIVE_PUBLIC_API' ? 'LIVE_EXCHANGE_FEED' : 'ATLAS_MARKET_SNAPSHOT';

  const observedFacts: EpistemicRecordItem[] = [
    {
      id: 'OBS-PRICE-SPREAD',
      label: `${ms.symbol} Last / Bid / Ask / Spread`,
      value: `${ms.lastPrice} (bid ${ms.bid} / ask ${ms.ask}, ${ms.spreadBps} bps)`,
      source: sourceLabel,
      observedAtIso,
      epistemicStatus: 'OBSERVED_FACT',
    },
    {
      id: 'OBS-FRESHNESS',
      label: 'Feed Integrity & Macro Event Window',
      value: `seq=${ms.sequence} fresh=${ms.validAndFresh} · eventPhase=${params.macroEventPhase ?? 'NORMAL'}`,
      source: 'ARATE_FRESHNESS_GATE',
      observedAtIso,
      epistemicStatus: 'OBSERVED_FACT',
    },
  ];

  const calculatedFeatures: EpistemicRecordItem[] = [
    {
      id: 'FEAT-INDICATORS',
      label: 'Momentum & Volatility Features',
      value: `RSI14=${ms.indicators.rsi14} · ATR14=${ms.indicators.atr14} (${ms.indicators.atrPct}%) · EMA_fast=${ms.indicators.emaFast} vs EMA_slow=${ms.indicators.emaSlow}`,
      source: 'ARATE_INDICATOR_ENGINE',
      observedAtIso,
      epistemicStatus: 'CALCULATED_FEATURE',
    },
    {
      id: 'FEAT-MTF-CORR',
      label: 'MTF Alignment & Cross-Asset Coherence',
      value: `MTF=${alignmentPct}% (${dominantBias}) · IntermarketCoherence=${intermarketSummary.crossAssetCoherencePct}% · OFI=${ms.liquidityOrderFlow.orderFlowImbalancePct}%`,
      source: 'ADAPTIVE_MTF_CORRELATOR',
      observedAtIso,
      epistemicStatus: 'CALCULATED_FEATURE',
    },
  ];

  const modelInterpretations: EpistemicRecordItem[] = [
    {
      id: 'INTERP-REGIME',
      label: 'Regime & Volatility Stress Classification',
      value: `Regime=${ms.regime.current} (${ms.regime.confidencePct}% conf) · VolState=${volState} · TransitionRisk=${regimeTransitionRiskPct}%`,
      source: 'HMM_HYSTERESIS_CLASSIFIER',
      observedAtIso,
      epistemicStatus: 'MODEL_INTERPRETATION',
    },
    {
      id: 'INTERP-INTERMARKET',
      label: 'Macro & Correlation Structure',
      value: `MacroBias=${intermarketSummary.macroRegimeBias} · Breakdowns=${breakdownPairs.length} (${breakdownPairs.join(',') || 'NONE'})`,
      source: 'INTERMARKET_MODEL',
      observedAtIso,
      epistemicStatus: 'MODEL_INTERPRETATION',
    },
  ];

  const hypotheses: EpistemicRecordItem[] = [
    {
      id: 'HYP-ADVISORY-1',
      label: 'Falsifiable Research Hypothesis (Advisory Only)',
      value:
        abnormalFlags.length > 0
          ? `Abstain / stand aside on ${ms.symbol} due to abnormal conditions (${abnormalFlags.join(', ')}). Invalidation: spread & volatility normalize below thresholds for 3 closed bars.`
          : `Monitor ${dominantBias} continuation on ${ms.symbol} only if lower/higher timeframe alignment holds above 65%. Invalidation: opposite structure BOS/CHoCH or spread >3x baseline.`,
      source: 'DOCTRINE_HYPOTHESIS_SYNTHESIZER',
      observedAtIso,
      epistemicStatus: 'HYPOTHESIS',
    },
  ];

  return {
    reportId: `MMTF-${ms.symbol.replace(/[^A-Z0-9]/gi, '')}-${ms.sequence}`,
    focusSymbol: ms.symbol,
    generatedAtIso: nowIso,
    advisoryOnly: true,
    autonomousExecutionAuthority: false,
    sevenClassCoverage,
    coveredClassesCount: sevenClassCoverage.filter((c) => c.instrumentsCount > 0).length,
    mtfSync: {
      alignmentPct,
      dominantBias,
      timeframes,
    },
    volatilityStress: {
      state: volState,
      abnormalConditionDetected: abnormalFlags.length > 0,
      abnormalFlags,
      regimeTransitionRiskPct,
    },
    intermarketCorrelation: {
      summary: intermarketSummary,
      breakdownPairs,
      divergencePairs,
      correlationBreakdownDetected: breakdownPairs.length > 0,
    },
    epistemicBuckets: {
      observedFacts,
      calculatedFeatures,
      modelInterpretations,
      hypotheses,
    },
  };
}

export interface BaselineVsModelOosResult {
  sampleCount: number;
  baselineBrierScore: number;
  modelBrierScore: number;
  brierSkillScore: number;
  baselineOosSharpe: number;
  modelOosSharpe: number;
  sharpeDelta: number;
  beatsBaselineOos: boolean;
  promotionEligible: boolean;
  rejectionReason: string | null;
}

/**
 * Compares an ML/adaptive model's out-of-sample directional probability & return stream
 * against a simple causal statistical baseline. Blocks promotion unless the model outperforms
 * the statistical baseline out-of-sample.
 */
export function compareModelAgainstBaselineOos(params: {
  oosSamples: Array<{
    baselineProbUp: number;
    modelProbUp: number;
    actualOutcomeUp: 0 | 1;
    baselineReturnPct: number;
    modelReturnPct: number;
  }>;
  minOosSamples?: number;
}): BaselineVsModelOosResult {
  const minSamples = params.minOosSamples ?? 20;
  const rows = params.oosSamples;
  const n = rows.length;
  if (n < minSamples) {
    return {
      sampleCount: n,
      baselineBrierScore: 1,
      modelBrierScore: 1,
      brierSkillScore: 0,
      baselineOosSharpe: 0,
      modelOosSharpe: 0,
      sharpeDelta: 0,
      beatsBaselineOos: false,
      promotionEligible: false,
      rejectionReason: `INSUFFICIENT_OOS_SAMPLES: Need at least ${minSamples} OOS observations (got ${n}).`,
    };
  }

  let baseBrierSum = 0;
  let modelBrierSum = 0;
  const baseRets: number[] = [];
  const modelRets: number[] = [];

  for (const r of rows) {
    const bp = clamp(r.baselineProbUp, 0, 1);
    const mp = clamp(r.modelProbUp, 0, 1);
    baseBrierSum += (bp - r.actualOutcomeUp) ** 2;
    modelBrierSum += (mp - r.actualOutcomeUp) ** 2;
    baseRets.push(Number.isFinite(r.baselineReturnPct) ? r.baselineReturnPct : 0);
    modelRets.push(Number.isFinite(r.modelReturnPct) ? r.modelReturnPct : 0);
  }

  const computeSharpe = (arr: number[]) => {
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const varSum = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, arr.length - 1);
    const sd = Math.sqrt(varSum);
    return sd > 1e-9 ? (mean / sd) * Math.sqrt(252) : 0;
  };

  const baselineBrierScore = Number((baseBrierSum / n).toFixed(5));
  const modelBrierScore = Number((modelBrierSum / n).toFixed(5));
  const brierSkillScore =
    baselineBrierScore > 1e-9
      ? Number(((1 - modelBrierScore / baselineBrierScore)).toFixed(4))
      : 0;
  const baselineOosSharpe = Number(computeSharpe(baseRets).toFixed(3));
  const modelOosSharpe = Number(computeSharpe(modelRets).toFixed(3));
  const sharpeDelta = Number((modelOosSharpe - baselineOosSharpe).toFixed(3));

  const beatsBaselineOos = brierSkillScore > 0 && sharpeDelta > 0;
  return {
    sampleCount: n,
    baselineBrierScore,
    modelBrierScore,
    brierSkillScore,
    baselineOosSharpe,
    modelOosSharpe,
    sharpeDelta,
    beatsBaselineOos,
    promotionEligible: beatsBaselineOos,
    rejectionReason: beatsBaselineOos
      ? null
      : `BASELINE_DOMINANCE: Model failed to outperform causal statistical baseline OOS (BrierSkill=${brierSkillScore}, SharpeDelta=${sharpeDelta}).`,
  };
}
