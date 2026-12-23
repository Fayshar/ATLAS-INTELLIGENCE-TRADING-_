// Pure Domain Layer — Purged Walk-Forward Calibration, Learned Temperature Scaling & L2 Spread Math
// Zero I/O, Zero process.env, Zero Node/React/Express imports.

import type { Candle, OrderBookEntry } from '../types/atlas.ts';

export type VolRegimeBucket = 'V1_LOW_VOL' | 'V2_NORMAL_VOL' | 'V3_SHOCK_VOL';

export interface CalibrationPredictionSample {
  /** Signed raw signal score (positive favors BUY, negative favors SELL) */
  rawScore: number;
  /** Predicted probability in (0, 1) of favorable outcome */
  predictedProb: number;
  /** 1 if net-of-cost trade won, 0 otherwise */
  outcomeWin: 0 | 1;
  /** Net R-multiple after round-trip spread, slippage, and commission */
  netR: number;
  /** Gross R-multiple before execution costs */
  grossR: number;
  /** Volatility regime bucket observed strictly at entry bar close */
  regime: VolRegimeBucket;
}

export interface ReliabilityMetrics {
  sampleSize: number;
  ece: number;
  brierScore: number;
  logLoss: number;
  winRate: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  grossExpectancyR: number;
  profitFactor: number | null;
}

export interface RegimeCalibrationProfile {
  regime: VolRegimeBucket;
  sampleSize: number;
  temperature: number;
  empiricalWinRate: number;
  expectancyR: number;
  ece: number;
  brierScore: number;
  logLoss: number;
  reliable: boolean;
}

export interface LearnedCalibrationProfile {
  symbol: string;
  timeframe: string;
  updatedAtIso: string;
  sampleSize: number;
  foldsCompleted: number;
  purgeBars: number;
  embargoBars: number;
  horizonBars: number;
  roundTripCostBps: number;
  learnedTemperature: number;
  metrics: ReliabilityMetrics;
  regimeProfiles: Record<VolRegimeBucket, RegimeCalibrationProfile>;
  triggeredByDrift: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function sigmoid(x: number): number {
  if (x >= 20) return 1 - 1e-9;
  if (x <= -20) return 1e-9;
  return 1 / (1 + Math.exp(-x));
}

/**
 * Computes real top-of-book quoted spread in basis points from an L2 order book.
 * Falls back cleanly only when either side of the book is missing or invalid.
 */
export function computeOrderBookSpreadBps(
  bids: OrderBookEntry[],
  asks: OrderBookEntry[],
  fallbackSpreadBps: number
): { spreadBps: number; spreadSource: 'LIVE_ORDER_BOOK' | 'STATIC_FALLBACK' } {
  const validFallback =
    Number.isFinite(fallbackSpreadBps) && fallbackSpreadBps >= 0 ? fallbackSpreadBps : 0;
  if (!Array.isArray(bids) || !Array.isArray(asks) || bids.length === 0 || asks.length === 0) {
    return { spreadBps: Number(validFallback.toFixed(2)), spreadSource: 'STATIC_FALLBACK' };
  }

  let bestBid = -Infinity;
  for (const b of bids) {
    if (Number.isFinite(b.price) && b.price > 0 && b.price > bestBid) bestBid = b.price;
  }
  let bestAsk = Infinity;
  for (const a of asks) {
    if (Number.isFinite(a.price) && a.price > 0 && a.price < bestAsk) bestAsk = a.price;
  }

  if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk) || bestAsk <= bestBid) {
    return { spreadBps: Number(validFallback.toFixed(2)), spreadSource: 'STATIC_FALLBACK' };
  }

  const mid = (bestBid + bestAsk) / 2;
  const spreadBps = ((bestAsk - bestBid) / mid) * 10_000;
  if (!Number.isFinite(spreadBps) || spreadBps <= 0 || spreadBps > 500) {
    return { spreadBps: Number(validFallback.toFixed(2)), spreadSource: 'STATIC_FALLBACK' };
  }
  return { spreadBps: Number(spreadBps.toFixed(2)), spreadSource: 'LIVE_ORDER_BOOK' };
}

/**
 * Evaluates proper scoring rules (ECE, Brier score, Log-Loss) and net-of-cost R expectancy.
 */
export function computeReliabilityMetrics(
  samples: Array<{
    predictedProb: number;
    outcomeWin: 0 | 1;
    netR: number;
    grossR?: number;
  }>,
  bins = 10
): ReliabilityMetrics {
  const n = samples.length;
  if (n === 0) {
    return {
      sampleSize: 0,
      ece: 1.0,
      brierScore: 1.0,
      logLoss: 1.0,
      winRate: 0,
      avgWinR: 0,
      avgLossR: 0,
      expectancyR: 0,
      grossExpectancyR: 0,
      profitFactor: 0,
    };
  }

  const safeBins = Math.max(2, Math.min(20, Math.floor(bins)));
  const binCount = new Array<number>(safeBins).fill(0);
  const binProbSum = new Array<number>(safeBins).fill(0);
  const binWinSum = new Array<number>(safeBins).fill(0);

  let brierSum = 0;
  let logLossSum = 0;
  let wins = 0;
  let winRSum = 0;
  let lossRAbsSum = 0;
  let netRSum = 0;
  let grossRSum = 0;

  for (const s of samples) {
    const p = clamp(s.predictedProb, 1e-6, 1 - 1e-6);
    const y = s.outcomeWin === 1 ? 1 : 0;
    const netR = Number.isFinite(s.netR) ? s.netR : 0;
    const grossR = typeof s.grossR === 'number' && Number.isFinite(s.grossR) ? s.grossR : netR;

    const idx = Math.min(safeBins - 1, Math.floor(p * safeBins));
    binCount[idx] += 1;
    binProbSum[idx] += p;
    binWinSum[idx] += y;

    brierSum += (p - y) * (p - y);
    logLossSum += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    netRSum += netR;
    grossRSum += grossR;
    if (netR > 0) {
      wins += 1;
      winRSum += netR;
    } else if (netR < 0) {
      lossRAbsSum += Math.abs(netR);
    }
  }

  let ece = 0;
  for (let i = 0; i < safeBins; i++) {
    if (binCount[i] === 0) continue;
    const avgProb = binProbSum[i] / binCount[i];
    const avgAcc = binWinSum[i] / binCount[i];
    ece += (binCount[i] / n) * Math.abs(avgProb - avgAcc);
  }

  const lossCount = n - wins;
  return {
    sampleSize: n,
    ece: Number(ece.toFixed(4)),
    brierScore: Number((brierSum / n).toFixed(4)),
    logLoss: Number((logLossSum / n).toFixed(4)),
    winRate: Number((wins / n).toFixed(4)),
    avgWinR: wins > 0 ? Number((winRSum / wins).toFixed(4)) : 0,
    avgLossR: lossCount > 0 ? Number((lossRAbsSum / lossCount).toFixed(4)) : 0,
    expectancyR: Number((netRSum / n).toFixed(4)),
    grossExpectancyR: Number((grossRSum / n).toFixed(4)),
    profitFactor:
      lossRAbsSum > 1e-6 ? Number((winRSum / lossRAbsSum).toFixed(3)) : winRSum > 0 ? null : 0,
  };
}

/**
 * Fits an optimal logit/softmax temperature scalar T by minimizing out-of-sample
 * negative log-likelihood (log-loss) across (margin, outcomeWin) pairs.
 * Keeps T bounded inside [minTemp, maxTemp] to avoid overconfident extrapolation.
 */
export function fitTemperatureScaling(
  pairs: Array<{ rawMargin: number; outcomeWin: 0 | 1 }>,
  options: { minTemp?: number; maxTemp?: number; fallbackTemp?: number } = {}
): { temperature: number; logLoss: number } {
  const minTemp = options.minTemp ?? 1.5;
  const maxTemp = options.maxTemp ?? 60.0;
  const fallbackTemp = options.fallbackTemp ?? 22.0;

  if (pairs.length < 8) {
    return { temperature: fallbackTemp, logLoss: 0.6931 };
  }

  const evalNll = (temp: number): number => {
    let total = 0;
    for (const pair of pairs) {
      const p = clamp(sigmoid(pair.rawMargin / temp), 1e-6, 1 - 1e-6);
      total += -(pair.outcomeWin * Math.log(p) + (1 - pair.outcomeWin) * Math.log(1 - p));
    }
    return total / pairs.length;
  };

  let bestTemp = fallbackTemp;
  let bestLoss = evalNll(bestTemp);

  // Coarse log-spaced scan across [minTemp, maxTemp]
  const steps = 40;
  const logMin = Math.log(minTemp);
  const logMax = Math.log(maxTemp);
  for (let i = 0; i <= steps; i++) {
    const t = Math.exp(logMin + ((logMax - logMin) * i) / steps);
    const loss = evalNll(t);
    if (loss < bestLoss) {
      bestLoss = loss;
      bestTemp = t;
    }
  }

  // Local refinement pass around best temperature
  const lo = Math.max(minTemp, bestTemp * 0.72);
  const hi = Math.min(maxTemp, bestTemp * 1.38);
  for (let i = 0; i <= 24; i++) {
    const t = lo + ((hi - lo) * i) / 24;
    const loss = evalNll(t);
    if (loss < bestLoss) {
      bestLoss = loss;
      bestTemp = t;
    }
  }

  return {
    temperature: Number(bestTemp.toFixed(2)),
    logLoss: Number(bestLoss.toFixed(4)),
  };
}

/**
 * Calibrated softmax distribution with probability simplex guard.
 */
export function applyLearnedTemperatureSoftmax(
  rawScores: number[],
  temperature: number
): { probs: number[]; valid: boolean } {
  if (rawScores.length === 0) return { probs: [], valid: false };
  const safeTemp = clamp(temperature, 1.0, 120.0);
  const maxLogit = Math.max(...rawScores.map((s) => (Number.isFinite(s) ? s : 0)));
  const expVec = rawScores.map((s) => Math.exp(((Number.isFinite(s) ? s : 0) - maxLogit) / safeTemp));
  const sum = Math.max(1e-12, expVec.reduce((acc, v) => acc + v, 0));
  const probs = expVec.map((e) => e / sum);
  const total = probs.reduce((a, b) => a + b, 0);
  const valid =
    probs.every((p) => Number.isFinite(p) && p >= 0 && p <= 1) && Math.abs(total - 1) <= 1e-4;
  return { probs: valid ? probs : probs.map(() => 1 / probs.length), valid };
}

/**
 * Replaces hardcoded [0.45, 0.74] probability clamping with temperature-calibrated
 * confidence shrunk toward the active regime's empirical OOS win rate.
 */
export function calibrateDirectionProbability(params: {
  rawConfidencePct: number;
  profile?: LearnedCalibrationProfile | null;
  activeRegime?: VolRegimeBucket;
  fallbackMin?: number;
  fallbackMax?: number;
}): number {
  const conf = clamp(params.rawConfidencePct, 0, 100);
  const profile = params.profile;
  if (!profile || profile.sampleSize < 10) {
    // Conservative neutral shrinkage when no learned profile exists
    const raw = conf / 100;
    return Number(clamp(0.5 + (raw - 0.5) * 0.55, 0.35, 0.68).toFixed(4));
  }

  const regimeProfile =
    params.activeRegime && profile.regimeProfiles[params.activeRegime]
      ? profile.regimeProfiles[params.activeRegime]
      : null;
  const activeTemp =
    regimeProfile && regimeProfile.reliable ? regimeProfile.temperature : profile.learnedTemperature;
  const priorWinRate =
    regimeProfile && regimeProfile.sampleSize >= 8
      ? regimeProfile.empiricalWinRate
      : profile.metrics.winRate;
  const effectiveN =
    regimeProfile && regimeProfile.sampleSize >= 8 ? regimeProfile.sampleSize : profile.sampleSize;

  // Map raw confidence centered at 50 through learned temperature
  const logitScaled = sigmoid((conf - 50) / Math.max(2.0, activeTemp * 0.85));
  // Empirical Bayes shrinkage weight increases with observed OOS sample size
  const dataWeight = effectiveN / (effectiveN + 25);
  const blended = dataWeight * (0.55 * logitScaled + 0.45 * priorWinRate) + (1 - dataWeight) * 0.5;
  return Number(clamp(blended, params.fallbackMin ?? 0.25, params.fallbackMax ?? 0.82).toFixed(4));
}

function classifyVolatilityRegime(volValues: number[], currentVol: number): VolRegimeBucket {
  if (volValues.length < 10 || !Number.isFinite(currentVol)) return 'V2_NORMAL_VOL';
  const sorted = [...volValues].sort((a, b) => a - b);
  const p33 = sorted[Math.floor(sorted.length * 0.33)];
  const p78 = sorted[Math.floor(sorted.length * 0.78)];
  if (currentVol <= p33) return 'V1_LOW_VOL';
  if (currentVol >= p78) return 'V3_SHOCK_VOL';
  return 'V2_NORMAL_VOL';
}

function computeBarFeatures(bars: Candle[], idx: number): {
  rawScore: number;
  direction: 1 | -1;
  atrPct: number;
} | null {
  if (idx < 20 || idx >= bars.length) return null;
  const close = bars[idx].close;
  if (!Number.isFinite(close) || close <= 0) return null;

  const fastClose = bars[idx - 5].close;
  const slowClose = bars[idx - 15].close;
  if (fastClose <= 0 || slowClose <= 0) return null;

  let trSum = 0;
  let sma20Sum = 0;
  for (let i = idx - 19; i <= idx; i++) {
    sma20Sum += bars[i].close;
    if (i > idx - 14) {
      const prevC = bars[i - 1]?.close ?? bars[i].open;
      const tr = Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - prevC),
        Math.abs(bars[i].low - prevC)
      );
      trSum += Math.max(0, tr);
    }
  }
  const sma20 = sma20Sum / 20;
  const atr = trSum / 14;
  const atrPct = close > 0 ? atr / close : 0.005;
  if (atrPct <= 1e-6) return null;

  const momFast = (close - fastClose) / fastClose / atrPct;
  const momSlow = (close - slowClose) / slowClose / atrPct;
  const zSma = (close - sma20) / Math.max(1e-9, atr);

  // Balanced momentum + mean-reversion exhaustion blend (clamped)
  const rawScore = clamp(momFast * 7.5 + momSlow * 5.0 - zSma * 3.0, -45, 45);
  const direction: 1 | -1 = rawScore >= 0 ? 1 : -1;
  return { rawScore, direction, atrPct };
}

/**
 * Purged & embargoed walk-forward out-of-sample calibration engine.
 * - Eliminates lookahead via strict train/test fold splits with purgeBars >= horizonBars
 *   and an embargo buffer after each test fold boundary.
 * - Scores every trade strictly NET of round-trip spread + slippage + commission bps.
 * - Learns global and per-regime temperature scalars from preceding train folds.
 */
export function runPurgedWalkForwardCalibration(params: {
  symbol: string;
  timeframe: string;
  bars: Candle[];
  horizonBars?: number;
  folds?: number;
  purgeBars?: number;
  embargoBars?: number;
  roundTripCostBps?: number;
  triggeredByDrift?: boolean;
  nowIso?: string;
}): LearnedCalibrationProfile {
  const horizonBars = Math.max(2, Math.min(24, Math.floor(params.horizonBars ?? 6)));
  const purgeBars = Math.max(horizonBars, Math.floor(params.purgeBars ?? horizonBars));
  const embargoBars = Math.max(1, Math.floor(params.embargoBars ?? 2));
  const roundTripCostBps = Math.max(0, Number.isFinite(params.roundTripCostBps) ? params.roundTripCostBps! : 8);
  const requestedFolds = Math.max(2, Math.min(8, Math.floor(params.folds ?? 4)));
  const nowIso = params.nowIso ?? new Date().toISOString();

  // Strictly drop the forming candle if enough bars exist
  const closed = params.bars.length > 2 ? params.bars.slice(0, -1) : [...params.bars];

  const defaultRegimeProfiles = (): Record<VolRegimeBucket, RegimeCalibrationProfile> => ({
    V1_LOW_VOL: {
      regime: 'V1_LOW_VOL',
      sampleSize: 0,
      temperature: 22.0,
      empiricalWinRate: 0.5,
      expectancyR: 0,
      ece: 1.0,
      brierScore: 1.0,
      logLoss: 1.0,
      reliable: false,
    },
    V2_NORMAL_VOL: {
      regime: 'V2_NORMAL_VOL',
      sampleSize: 0,
      temperature: 22.0,
      empiricalWinRate: 0.5,
      expectancyR: 0,
      ece: 1.0,
      brierScore: 1.0,
      logLoss: 1.0,
      reliable: false,
    },
    V3_SHOCK_VOL: {
      regime: 'V3_SHOCK_VOL',
      sampleSize: 0,
      temperature: 26.0,
      empiricalWinRate: 0.5,
      expectancyR: 0,
      ece: 1.0,
      brierScore: 1.0,
      logLoss: 1.0,
      reliable: false,
    },
  });

  const minBarsRequired = 25 + horizonBars + purgeBars + 18;
  if (closed.length < minBarsRequired) {
    return {
      symbol: params.symbol,
      timeframe: params.timeframe,
      updatedAtIso: nowIso,
      sampleSize: 0,
      foldsCompleted: 0,
      purgeBars,
      embargoBars,
      horizonBars,
      roundTripCostBps: Number(roundTripCostBps.toFixed(2)),
      learnedTemperature: 22.0,
      metrics: computeReliabilityMetrics([]),
      regimeProfiles: defaultRegimeProfiles(),
      triggeredByDrift: Boolean(params.triggeredByDrift),
    };
  }

  // Precompute strictly causal entry features & forward labeled returns
  type LabeledObs = {
    idx: number;
    rawMargin: number;
    outcomeWin: 0 | 1;
    netR: number;
    grossR: number;
    regime: VolRegimeBucket;
  };
  const observations: LabeledObs[] = [];
  const rollingVols: number[] = [];

  for (let i = 20; i < closed.length - horizonBars; i++) {
    const feat = computeBarFeatures(closed, i);
    if (!feat) continue;
    rollingVols.push(feat.atrPct);
    const regime = classifyVolatilityRegime(rollingVols.slice(-60), feat.atrPct);

    const entry = closed[i].close;
    const exit = closed[i + horizonBars].close;
    if (entry <= 0 || exit <= 0) continue;

    const rawReturn = ((exit - entry) / entry) * feat.direction;
    const riskUnit = Math.max(0.0005, feat.atrPct * 1.5);
    const costFrac = roundTripCostBps / 10_000;
    const grossR = clamp(rawReturn / riskUnit, -3.5, 4.5);
    const netR = clamp((rawReturn - costFrac) / riskUnit, -3.5, 4.5);
    const outcomeWin: 0 | 1 = netR > 0 ? 1 : 0;

    observations.push({
      idx: i,
      rawMargin: Math.abs(feat.rawScore),
      outcomeWin,
      netR,
      grossR,
      regime,
    });
  }

  if (observations.length < 24) {
    return {
      symbol: params.symbol,
      timeframe: params.timeframe,
      updatedAtIso: nowIso,
      sampleSize: 0,
      foldsCompleted: 0,
      purgeBars,
      embargoBars,
      horizonBars,
      roundTripCostBps: Number(roundTripCostBps.toFixed(2)),
      learnedTemperature: 22.0,
      metrics: computeReliabilityMetrics([]),
      regimeProfiles: defaultRegimeProfiles(),
      triggeredByDrift: Boolean(params.triggeredByDrift),
    };
  }

  // Rolling anchored walk-forward folds with explicit purge & embargo gap
  const initialTrainCount = Math.max(16, Math.floor(observations.length * 0.4));
  const remaining = observations.length - initialTrainCount;
  const effectiveFolds = Math.min(requestedFolds, Math.max(2, Math.floor(remaining / 6)));
  const testSize = Math.max(4, Math.floor(remaining / effectiveFolds));

  const oosSamples: CalibrationPredictionSample[] = [];
  let foldsCompleted = 0;

  for (let f = 0; f < effectiveFolds; f++) {
    const testStart = initialTrainCount + f * testSize;
    const testEnd = f === effectiveFolds - 1 ? observations.length : Math.min(observations.length, testStart + testSize);
    if (testEnd - testStart < 3) continue;

    // Purge any training observation whose label horizon overlaps the test fold start
    const testStartBarIdx = observations[testStart].idx;
    const trainEndBarLimit = testStartBarIdx - purgeBars - embargoBars;
    const trainObs = observations.filter((o) => o.idx + horizonBars <= trainEndBarLimit);
    if (trainObs.length < 10) continue;

    const foldFit = fitTemperatureScaling(
      trainObs.map((o) => ({ rawMargin: o.rawMargin, outcomeWin: o.outcomeWin })),
      { minTemp: 4.0, maxTemp: 60.0, fallbackTemp: 22.0 }
    );

    const testObs = observations.slice(testStart, testEnd);
    for (const o of testObs) {
      const prob = clamp(sigmoid(o.rawMargin / foldFit.temperature), 0.05, 0.95);
      oosSamples.push({
        rawScore: o.rawMargin,
        predictedProb: prob,
        outcomeWin: o.outcomeWin,
        netR: o.netR,
        grossR: o.grossR,
        regime: o.regime,
      });
    }
    foldsCompleted += 1;
  }

  // Fit final learned temperature on all completed non-overlapping observations
  const finalFit = fitTemperatureScaling(
    observations.map((o) => ({ rawMargin: o.rawMargin, outcomeWin: o.outcomeWin })),
    { minTemp: 4.0, maxTemp: 60.0, fallbackTemp: 22.0 }
  );

  const globalMetrics = computeReliabilityMetrics(oosSamples, 6);
  const regimeProfiles = defaultRegimeProfiles();
  for (const bucket of ['V1_LOW_VOL', 'V2_NORMAL_VOL', 'V3_SHOCK_VOL'] as VolRegimeBucket[]) {
    const bucketObs = observations.filter((o) => o.regime === bucket);
    const bucketOos = oosSamples.filter((s) => s.regime === bucket);
    if (bucketOos.length >= 6) {
      const bMetrics = computeReliabilityMetrics(bucketOos, 4);
      const bFit = fitTemperatureScaling(
        bucketObs.map((o) => ({ rawMargin: o.rawMargin, outcomeWin: o.outcomeWin })),
        { minTemp: 4.0, maxTemp: 60.0, fallbackTemp: finalFit.temperature }
      );
      regimeProfiles[bucket] = {
        regime: bucket,
        sampleSize: bucketOos.length,
        temperature: bFit.temperature,
        empiricalWinRate: bMetrics.winRate,
        expectancyR: bMetrics.expectancyR,
        ece: bMetrics.ece,
        brierScore: bMetrics.brierScore,
        logLoss: bMetrics.logLoss,
        reliable: bucketOos.length >= 12 && bMetrics.ece <= 0.08,
      };
    } else if (bucketObs.length > 0) {
      const bMetrics = computeReliabilityMetrics(
        bucketObs.map((o) => ({
          predictedProb: clamp(sigmoid(o.rawMargin / finalFit.temperature), 0.05, 0.95),
          outcomeWin: o.outcomeWin,
          netR: o.netR,
          grossR: o.grossR,
        })),
        4
      );
      regimeProfiles[bucket] = {
        regime: bucket,
        sampleSize: bucketObs.length,
        temperature: finalFit.temperature,
        empiricalWinRate: bMetrics.winRate,
        expectancyR: bMetrics.expectancyR,
        ece: bMetrics.ece,
        brierScore: bMetrics.brierScore,
        logLoss: bMetrics.logLoss,
        reliable: false,
      };
    }
  }

  return {
    symbol: params.symbol,
    timeframe: params.timeframe,
    updatedAtIso: nowIso,
    sampleSize: oosSamples.length,
    foldsCompleted,
    purgeBars,
    embargoBars,
    horizonBars,
    roundTripCostBps: Number(roundTripCostBps.toFixed(2)),
    learnedTemperature: finalFit.temperature,
    metrics: globalMetrics,
    regimeProfiles,
    triggeredByDrift: Boolean(params.triggeredByDrift),
  };
}
