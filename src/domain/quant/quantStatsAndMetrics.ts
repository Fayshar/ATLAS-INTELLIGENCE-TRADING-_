// Pure Domain Layer — Canonical Math Register (Returns, Geometry, Robust Stats, OLS/Ridge, PCA, Microstructure & Execution Quality)
// Zero I/O, Zero Framework Dependencies.

import type { Candle, MarketAsset, OrderBookEntry } from '../../types/atlas';
import { computeSymmetricJacobiEigen, strictClip } from '../formulaRegistry.ts';

const QUANT_EPSILON = 1e-9;

/**
 * Wilder smoothing series (§2.3): first value is arithmetic mean of initial period samples,
 * subsequent values apply ((n - 1) * prev + x_t) / n.
 */
export function computeWilderAverageSeries(values: number[], period: number): number[] {
  const n = Math.max(1, Math.floor(period));
  if (values.length < n) return [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Number.isFinite(values[i]) ? values[i] : 0;
  }
  const out: number[] = [sum / n];
  for (let i = n; i < values.length; i++) {
    const val = Number.isFinite(values[i]) ? values[i] : out[out.length - 1];
    out.push(((n - 1) * out[out.length - 1] + val) / n);
  }
  return out;
}

// --- Section 1.1: Returns & Price Changes ---

export function computeSimpleReturn(priceCurr: number, pricePrev: number): number | null {
  if (!Number.isFinite(priceCurr) || !Number.isFinite(pricePrev) || pricePrev <= 0) return null;
  return priceCurr / pricePrev - 1;
}

export function computeLogReturn(priceCurr: number, pricePrev: number): number | null {
  if (!Number.isFinite(priceCurr) || !Number.isFinite(pricePrev) || pricePrev <= 0 || priceCurr <= 0) {
    return null;
  }
  return Math.log(priceCurr / pricePrev);
}

export function computeCompoundPrice(basePrice: number, simpleReturns: number[]): number | null {
  if (!Number.isFinite(basePrice) || basePrice <= 0) return null;
  let p = basePrice;
  for (const r of simpleReturns) {
    if (!Number.isFinite(r) || 1 + r <= 0) return null;
    p *= 1 + r;
  }
  return p;
}

export function computeCumulativeLogReturn(logReturns: number[]): number {
  let sum = 0;
  for (const lr of logReturns) {
    if (Number.isFinite(lr)) sum += lr;
  }
  return sum;
}

export function computePeriodReturn(priceT: number, priceTMinusK: number): number | null {
  return computeSimpleReturn(priceT, priceTMinusK);
}

export function computePriceDelta(priceCurr: number, pricePrev: number): number | null {
  if (!Number.isFinite(priceCurr) || !Number.isFinite(pricePrev)) return null;
  return priceCurr - pricePrev;
}

// --- Section 1.2: OHLCV Bar Geometry & Candle Ratios ---

export interface CanonicalCandleGeometry {
  range: number;
  signedBody: number;
  bodyMagnitude: number;
  upperWick: number;
  lowerWick: number;
  bodyFraction: number | null;
  upperWickFraction: number | null;
  lowerWickFraction: number | null;
  clv: number | null;
  barMidpoint: number;
  typicalPrice: number;
  ohlc4: number;
  zeroRange: boolean;
}

export function computeCandleGeometry(candle: {
  open: number;
  high: number;
  low: number;
  close: number;
}): CanonicalCandleGeometry {
  const { open: O, high: H, low: L, close: C } = candle;
  const R = H - L;
  const signedBody = C - O;
  const bodyMagnitude = Math.abs(signedBody);
  const upperWick = H - Math.max(O, C);
  const lowerWick = Math.min(O, C) - L;
  const zeroRange = !Number.isFinite(R) || R <= QUANT_EPSILON;

  return {
    range: Number.isFinite(R) ? Math.max(0, R) : 0,
    signedBody,
    bodyMagnitude,
    upperWick: Math.max(0, upperWick),
    lowerWick: Math.max(0, lowerWick),
    bodyFraction: zeroRange ? null : strictClip(bodyMagnitude / R, 0, 1),
    upperWickFraction: zeroRange ? null : strictClip(upperWick / R, 0, 1),
    lowerWickFraction: zeroRange ? null : strictClip(lowerWick / R, 0, 1),
    clv: zeroRange ? null : strictClip((2 * C - H - L) / R, -1, 1),
    barMidpoint: (H + L) / 2,
    typicalPrice: (H + L + C) / 3,
    ohlc4: (O + H + L + C) / 4,
    zeroRange,
  };
}

// --- Section 1.3: Cross-Sectional & Rolling Normalization ---

export function computeStandardZScore(values: number[], targetValue?: number): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return null;
  const x = targetValue ?? valid[valid.length - 1];
  if (!Number.isFinite(x)) return null;
  const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
  const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / (valid.length - 1);
  const std = Math.sqrt(Math.max(0, variance));
  if (std <= 1e-12) return 0;
  return (x - mean) / std;
}

export function computeMedian(values: number[]): number | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeMad(values: number[]): number | null {
  const med = computeMedian(values);
  if (med === null) return null;
  const absDevs = values.filter((v) => Number.isFinite(v)).map((v) => Math.abs(v - med));
  return computeMedian(absDevs);
}

export function computeRobustZScore(values: number[], targetValue?: number): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return null;
  const med = computeMedian(valid);
  const mad = computeMad(valid);
  if (med === null || mad === null) return null;
  const x = targetValue ?? valid[valid.length - 1];
  if (!Number.isFinite(x)) return null;
  const denom = 1.4826 * mad;
  if (denom <= 1e-12) return 0;
  return (x - med) / denom;
}

export function computeMinMaxNormalized(values: number[], targetValue?: number): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  const minV = Math.min(...valid);
  const maxV = Math.max(...valid);
  const x = targetValue ?? valid[valid.length - 1];
  if (!Number.isFinite(x)) return null;
  const span = maxV - minV;
  if (span <= 1e-12) return 0.5;
  return strictClip((x - minV) / span, 0, 1);
}

export function computeFractionalRank(values: number[], targetValue?: number): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length === 0) return null;
  const x = targetValue ?? valid[valid.length - 1];
  if (!Number.isFinite(x)) return null;
  let lessCount = 0;
  let equalCount = 0;
  for (const v of valid) {
    if (v < x) lessCount += 1;
    else if (v === x) equalCount += 1;
  }
  return (lessCount + 0.5 * equalCount) / valid.length;
}

// --- Section 2.3 & 2.4: Momentum, Trend, & Directional Movement / Realised Volatility ---

export function computeSma(values: number[], period: number): number | null {
  const n = Math.max(1, Math.floor(period));
  const valid = values.slice(-n).filter((v) => Number.isFinite(v));
  if (valid.length < n) return null;
  return valid.reduce((s, v) => s + v, 0) / n;
}

export function computeRoc(closes: number[], period: number): number | null {
  const n = Math.max(1, Math.floor(period));
  if (closes.length <= n) return null;
  const curr = closes[closes.length - 1];
  const prev = closes[closes.length - 1 - n];
  return computeSimpleReturn(curr, prev);
}

export function computeMomentum(closes: number[], period: number): number | null {
  const n = Math.max(1, Math.floor(period));
  if (closes.length <= n) return null;
  return computePriceDelta(closes[closes.length - 1], closes[closes.length - 1 - n]);
}

export function computeLinearRegressionSlope(values: number[], window: number): number | null {
  const n = Math.max(2, Math.floor(window));
  const slice = values.slice(-n).filter((v) => Number.isFinite(v));
  if (slice.length < n) return null;
  const xBar = (n - 1) / 2;
  const yBar = slice.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xBar;
    num += dx * (slice[i] - yBar);
    den += dx * dx;
  }
  if (den <= 1e-12) return 0;
  return num / den;
}

export interface DirectionalMovementResult {
  tr: number;
  plusDm: number;
  minusDm: number;
  atr: number;
  atrPct: number | null;
  plusDi: number;
  minusDi: number;
  dx: number;
  adx: number;
}

export function computeDirectionalMovementSeries(
  candles: Candle[],
  period: number = 14
): DirectionalMovementResult | null {
  const n = Math.max(2, Math.floor(period));
  if (candles.length < n + 1) return null;

  const trArr: number[] = [];
  const plusDmArr: number[] = [];
  const minusDmArr: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;
    const plusDm = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDm = downMove > upMove && downMove > 0 ? downMove : 0;
    trArr.push(tr);
    plusDmArr.push(plusDm);
    minusDmArr.push(minusDm);
  }

  const atrSeries = computeWilderAverageSeries(trArr, n);
  const plusDmSmooth = computeWilderAverageSeries(plusDmArr, n);
  const minusDmSmooth = computeWilderAverageSeries(minusDmArr, n);
  if (atrSeries.length === 0) return null;

  const dxSeries: number[] = [];
  let lastPlusDi = 0;
  let lastMinusDi = 0;
  for (let i = 0; i < atrSeries.length; i++) {
    const atrVal = atrSeries[i];
    const pDi = atrVal > 1e-12 ? (100 * plusDmSmooth[i]) / atrVal : 0;
    const mDi = atrVal > 1e-12 ? (100 * minusDmSmooth[i]) / atrVal : 0;
    lastPlusDi = pDi;
    lastMinusDi = mDi;
    const denom = pDi + mDi;
    dxSeries.push(denom > 1e-12 ? (100 * Math.abs(pDi - mDi)) / denom : 0);
  }

  const adxSeries =
    dxSeries.length >= n ? computeWilderAverageSeries(dxSeries, n) : [dxSeries[dxSeries.length - 1] ?? 0];
  const latestAtr = atrSeries[atrSeries.length - 1];
  const latestClose = candles[candles.length - 1].close;

  return {
    tr: Number(trArr[trArr.length - 1].toFixed(6)),
    plusDm: Number(plusDmArr[plusDmArr.length - 1].toFixed(6)),
    minusDm: Number(minusDmArr[minusDmArr.length - 1].toFixed(6)),
    atr: Number(latestAtr.toFixed(6)),
    atrPct: latestClose > 0 ? Number((latestAtr / latestClose).toFixed(6)) : null,
    plusDi: Number(lastPlusDi.toFixed(2)),
    minusDi: Number(lastMinusDi.toFixed(2)),
    dx: Number((dxSeries[dxSeries.length - 1] ?? 0).toFixed(2)),
    adx: Number((adxSeries[adxSeries.length - 1] ?? 0).toFixed(2)),
  };
}

export function computeRangeExpansion(candle: Candle, atr: number): number | null {
  if (!Number.isFinite(atr) || atr <= 1e-12) return null;
  return (candle.high - candle.low) / atr;
}

export function computeRealisedVarianceAndVol(
  logReturns: number[],
  window?: number
): { realisedVariance: number; realisedVolatility: number } {
  const slice = (window ? logReturns.slice(-window) : logReturns).filter((r) => Number.isFinite(r));
  let rv = 0;
  for (const r of slice) rv += r * r;
  return {
    realisedVariance: rv,
    realisedVolatility: Math.sqrt(Math.max(0, rv)),
  };
}

// --- Section 5.1–5.8: Moments, EWMA, Asset-Class Calendar, Bayes, OLS/Ridge, PCA ---

export interface DescriptiveMomentsResult {
  count: number;
  mean: number;
  sampleVariance: number;
  sampleStd: number;
  skewness: number;
  pearsonKurtosis: number; // Normal = 3.0
  excessKurtosis: number; // Normal = 0.0
}

export function computeDescriptiveStats(values: number[]): DescriptiveMomentsResult | null {
  const valid = values.filter((v) => Number.isFinite(v));
  const n = valid.length;
  if (n < 2) return null;
  const mean = valid.reduce((s, v) => s + v, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const x of valid) {
    const d = x - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const sampleVariance = m2 / (n - 1);
  const sampleStd = Math.sqrt(Math.max(0, sampleVariance));
  const popVar = m2 / n;
  const popStd = Math.sqrt(Math.max(1e-15, popVar));
  const skewness = popVar > 1e-15 ? (m3 / n) / Math.pow(popStd, 3) : 0;
  const pearsonKurtosis = popVar > 1e-15 ? (m4 / n) / Math.pow(popStd, 4) : 3;
  const excessKurtosis = pearsonKurtosis - 3;
  return {
    count: n,
    mean,
    sampleVariance,
    sampleStd,
    skewness,
    pearsonKurtosis,
    excessKurtosis,
  };
}

export interface EwmaStatsResult {
  ewmaMean: number;
  ewmaVariance: number;
  ewmaStd: number;
  effectiveSampleSize: number;
  lambda: number;
  weights: number[];
}

export function computeEwmaStats(values: number[], lambda: number = 0.94): EwmaStatsResult | null {
  const valid = values.filter((v) => Number.isFinite(v));
  const n = valid.length;
  if (n < 1) return null;
  const lam = strictClip(lambda, 0.01, 0.999);
  const rawWeights: number[] = [];
  let weightSum = 0;
  for (let i = 0; i < n; i++) {
    const age = n - 1 - i;
    const w = Math.pow(lam, age);
    rawWeights.push(w);
    weightSum += w;
  }
  const weights = rawWeights.map((w) => w / weightSum);
  let ewmaMean = 0;
  for (let i = 0; i < n; i++) ewmaMean += weights[i] * valid[i];

  let ewmaVariance = 0;
  let sumSqWeights = 0;
  for (let i = 0; i < n; i++) {
    const diff = valid[i] - ewmaMean;
    ewmaVariance += weights[i] * diff * diff;
    sumSqWeights += weights[i] * weights[i];
  }
  const effectiveSampleSize = sumSqWeights > 1e-12 ? 1 / sumSqWeights : n;

  return {
    ewmaMean,
    ewmaVariance,
    ewmaStd: Math.sqrt(Math.max(0, ewmaVariance)),
    effectiveSampleSize,
    lambda: lam,
    weights,
  };
}

export function barsPerYearForAsset(
  timeframe: string,
  category: MarketAsset['category'] | string
): number {
  const tf = timeframe.trim().toUpperCase();
  const cat = category.trim().toUpperCase();
  const isCrypto = cat === 'CRYPTO' || cat === 'CRYPTOCURRENCY';
  const tradingDays = isCrypto ? 365 : 252;

  if (tf === '1D' || tf === 'D1') return tradingDays;
  if (tf === '1W' || tf === 'W1') return isCrypto ? 52 : 52;
  const match = tf.match(/^(\d+)([MH])$/);
  if (!match) return tradingDays;
  const count = Math.max(1, Number(match[1]));
  const unit = match[2];
  const barMinutes = unit === 'H' ? count * 60 : count;
  const sessionMinutesPerDay = isCrypto ? 1440 : 1440;
  const effectiveHoursPerDay =
    isCrypto
      ? 24
      : cat === 'EQUITIES' || cat === 'STOCKS'
      ? 6.5
      : cat === 'FOREX' || cat === 'FX'
      ? 24
      : 23;
  void sessionMinutesPerDay;
  return (tradingDays * effectiveHoursPerDay * 60) / barMinutes;
}

export function updateBayesianOdds(params: {
  priorP: number;
  likelihoodsGivenH: number[];
  likelihoodsGivenNotH: number[];
}): {
  posteriorP: number;
  priorOdds: number;
  posteriorOdds: number;
  logLikelihoodRatioSum: number;
  independenceAssumptionNote: string;
} {
  const prior = strictClip(params.priorP, 1e-6, 1 - 1e-6);
  const k = Math.min(params.likelihoodsGivenH.length, params.likelihoodsGivenNotH.length);
  const priorOdds = prior / (1 - prior);
  let logLr = Math.log(priorOdds);
  for (let i = 0; i < k; i++) {
    const pEH = Math.max(1e-12, params.likelihoodsGivenH[i]);
    const pENotH = Math.max(1e-12, params.likelihoodsGivenNotH[i]);
    logLr += Math.log(pEH / pENotH);
  }
  const boundedLogOdds = strictClip(logLr, -35, 35);
  const posteriorOdds = Math.exp(boundedLogOdds);
  const posteriorP = posteriorOdds / (1 + posteriorOdds);
  return {
    posteriorP,
    priorOdds,
    posteriorOdds,
    logLikelihoodRatioSum: logLr - Math.log(priorOdds),
    independenceAssumptionNote:
      'Assumes conditionally independent evidence likelihoods; correlated multi-timeframe signals inflate log-odds if used unadjusted.',
  };
}

function solveLinearSystem(matrixA: number[][], vecB: number[]): number[] | null {
  const n = vecB.length;
  const A = matrixA.map((row) => [...row]);
  const b = [...vecB];
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivotRow][col])) pivotRow = row;
    }
    if (Math.abs(A[pivotRow][col]) < 1e-12) return null;
    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }
    const diag = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= diag;
    b[col] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
      b[row] -= factor * b[col];
    }
  }
  return b;
}

export function fitOlsAndRidgeRegression(params: {
  X: number[][];
  y: number[];
  ridgeLambda?: number;
  includeIntercept?: boolean;
}): {
  coefficients: number[];
  intercept: number;
  rSquared: number;
  residuals: number[];
  singular: boolean;
} {
  const n = Math.min(params.X.length, params.y.length);
  const p = params.X[0]?.length ?? 0;
  const lambda = Math.max(0, params.ridgeLambda ?? 0);
  const addIntercept = params.includeIntercept !== false;
  const d = addIntercept ? p + 1 : p;

  if (n === 0 || p === 0) {
    return { coefficients: [], intercept: 0, rSquared: 0, residuals: [], singular: true };
  }

  const design: number[][] = params.X.slice(0, n).map((row) =>
    addIntercept ? [1, ...row] : [...row]
  );
  const XtX: number[][] = Array.from({ length: d }, () => Array(d).fill(0));
  const Xty: number[] = Array(d).fill(0);

  for (let i = 0; i < n; i++) {
    for (let r = 0; r < d; r++) {
      Xty[r] += design[i][r] * params.y[i];
      for (let c = r; c < d; c++) {
        XtX[r][c] += design[i][r] * design[i][c];
      }
    }
  }
  for (let r = 0; r < d; r++) {
    for (let c = 0; c < r; c++) XtX[r][c] = XtX[c][r];
    if (lambda > 0 && (!addIntercept || r > 0)) {
      XtX[r][r] += lambda;
    }
  }

  const beta = solveLinearSystem(XtX, Xty);
  if (!beta) {
    return {
      coefficients: Array(p).fill(0),
      intercept: 0,
      rSquared: 0,
      residuals: [...params.y.slice(0, n)],
      singular: true,
    };
  }

  const intercept = addIntercept ? beta[0] : 0;
  const coefficients = addIntercept ? beta.slice(1) : beta;
  const meanY = params.y.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  const residuals: number[] = [];
  for (let i = 0; i < n; i++) {
    let pred = intercept;
    for (let j = 0; j < p; j++) pred += coefficients[j] * params.X[i][j];
    const err = params.y[i] - pred;
    residuals.push(err);
    ssRes += err * err;
    ssTot += (params.y[i] - meanY) ** 2;
  }
  const rSquared = ssTot > 1e-12 ? strictClip(1 - ssRes / ssTot, -10, 1) : 0;
  return { coefficients, intercept, rSquared, residuals, singular: false };
}

export function computePcaDecomposition(
  X: number[][]
): {
  eigenvalues: number[];
  explainedVarianceRatio: number[];
  principalComponents: number[][];
  projectedScores: number[][];
} {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n < 2 || p === 0) {
    return { eigenvalues: [], explainedVarianceRatio: [], principalComponents: [], projectedScores: [] };
  }
  const means = Array.from({ length: p }, (_, j) => X.reduce((s, row) => s + row[j], 0) / n);
  const centered = X.map((row) => row.map((v, j) => v - means[j]));
  const cov: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  for (let j = 0; j < p; j++) {
    for (let k = j; k < p; k++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += centered[i][j] * centered[i][k];
      const val = s / (n - 1);
      cov[j][k] = val;
      cov[k][j] = val;
    }
  }
  const eigen = computeSymmetricJacobiEigen(cov);
  const nonNeg = eigen.eigenvalues.map((v) => Math.max(0, v));
  const totalVar = nonNeg.reduce((s, v) => s + v, 0);
  const explainedVarianceRatio =
    totalVar > 1e-15 ? nonNeg.map((v) => v / totalVar) : nonNeg.map(() => 0);

  const projectedScores = centered.map((row) =>
    Array.from({ length: p }, (_, compIdx) =>
      row.reduce((s, val, featIdx) => s + val * eigen.eigenvectors[featIdx][compIdx], 0)
    )
  );
  return {
    eigenvalues: nonNeg,
    explainedVarianceRatio,
    principalComponents: eigen.eigenvectors,
    projectedScores,
  };
}

// --- Section 3.1–3.5: Market Microstructure, L2 Depth & Execution Cost Accounting ---

export interface QuoteMetricsResult {
  midPrice: number;
  spread: number;
  spreadBps: number;
  microprice: number | null;
  micropriceAlpha: number | null;
}

export function computeQuoteMetrics(params: {
  bidPrice: number;
  askPrice: number;
  bidSize?: number;
  askSize?: number;
}): QuoteMetricsResult | null {
  const { bidPrice, askPrice, bidSize, askSize } = params;
  if (!Number.isFinite(bidPrice) || !Number.isFinite(askPrice) || bidPrice <= 0 || askPrice < bidPrice) {
    return null;
  }
  const midPrice = (bidPrice + askPrice) / 2;
  const spread = askPrice - bidPrice;
  const spreadBps = midPrice > 0 ? (spread / midPrice) * 10_000 : 0;
  let microprice: number | null = null;
  let micropriceAlpha: number | null = null;
  if (
    typeof bidSize === 'number' &&
    typeof askSize === 'number' &&
    Number.isFinite(bidSize) &&
    Number.isFinite(askSize) &&
    bidSize + askSize > 1e-12
  ) {
    micropriceAlpha = bidSize / (bidSize + askSize);
    microprice = (askPrice * bidSize + bidPrice * askSize) / (bidSize + askSize);
  }
  return { midPrice, spread, spreadBps, microprice, micropriceAlpha };
}

export function computeWeightedOrderBookImbalance(
  bids: OrderBookEntry[],
  asks: OrderBookEntry[],
  levelsK: number = 10,
  decayRate: number = 0.25
): { obi: number; totalBidDepth: number; totalAskDepth: number; missingL2: boolean } {
  const k = Math.max(1, Math.min(levelsK, bids.length, asks.length));
  if (bids.length === 0 || asks.length === 0) {
    return { obi: 0, totalBidDepth: 0, totalAskDepth: 0, missingL2: true };
  }
  let bidWeighted = 0;
  let askWeighted = 0;
  for (let i = 0; i < k; i++) {
    const weight = Math.exp(-decayRate * i);
    bidWeighted += weight * Math.max(0, bids[i]?.size ?? 0);
    askWeighted += weight * Math.max(0, asks[i]?.size ?? 0);
  }
  const total = bidWeighted + askWeighted;
  return {
    obi: total > 1e-12 ? strictClip((bidWeighted - askWeighted) / total, -1, 1) : 0,
    totalBidDepth: bidWeighted,
    totalAskDepth: askWeighted,
    missingL2: false,
  };
}

export function computeSignedVolumeAndCvd(
  ticks: Array<{ price: number; size: number; aggressorSide?: 'BUY' | 'SELL' }>
): {
  cvd: number;
  buyVolume: number;
  sellVolume: number;
  totalVolume: number;
  buyRatio: number;
  provenance: 'EXCHANGE_REPORTED_AGGRESSOR' | 'ESTIMATED_TICK_RULE' | 'MIXED';
} {
  let cvd = 0;
  let buyVolume = 0;
  let sellVolume = 0;
  let reportedCount = 0;
  let estimatedCount = 0;
  let prevDir: 1 | -1 = 1;

  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i];
    const sz = Number.isFinite(t.size) && t.size > 0 ? t.size : 0;
    let dir: 1 | -1 = prevDir;
    if (t.aggressorSide === 'BUY') {
      dir = 1;
      reportedCount += 1;
    } else if (t.aggressorSide === 'SELL') {
      dir = -1;
      reportedCount += 1;
    } else {
      estimatedCount += 1;
      if (i > 0) {
        if (t.price > ticks[i - 1].price) dir = 1;
        else if (t.price < ticks[i - 1].price) dir = -1;
      }
    }
    prevDir = dir;
    if (dir === 1) buyVolume += sz;
    else sellVolume += sz;
    cvd += dir * sz;
  }

  const totalVolume = buyVolume + sellVolume;
  return {
    cvd,
    buyVolume,
    sellVolume,
    totalVolume,
    buyRatio: totalVolume > 1e-12 ? buyVolume / totalVolume : 0.5,
    provenance:
      reportedCount > 0 && estimatedCount === 0
        ? 'EXCHANGE_REPORTED_AGGRESSOR'
        : reportedCount > 0
        ? 'MIXED'
        : 'ESTIMATED_TICK_RULE',
  };
}

export function computeExecutionQualityMetrics(params: {
  side: 'BUY' | 'SELL';
  arrivalPrice: number;
  fillPrice: number;
  submittedQty: number;
  filledQty: number;
  commissionUsd?: number;
  slippageUsd?: number;
  financingUsd?: number;
  otherFeesUsd?: number;
  quotedSpreadCostUsd?: number;
  benchmarkVwap?: number;
  intervalVolume?: number;
  midAtFill?: number;
  dailyVolatility?: number;
  adv?: number;
  impactCoeffY?: number;
}): {
  sideSign: 1 | -1;
  implementationShortfallPerUnit: number;
  slippageBps: number | null;
  totalTradingCostUsd: number;
  fillRatio: number | null;
  participationRate: number | null;
  vwapSlippageBps: number | null;
  effectiveSpread: number | null;
  estimatedImpactBps: number | null;
} {
  const s = params.side === 'BUY' ? 1 : -1;
  const arrival = Math.max(1e-12, params.arrivalPrice);
  const implementationShortfallPerUnit = s * (params.fillPrice - arrival);
  const slippageBps = arrival > 0 ? (implementationShortfallPerUnit / arrival) * 10_000 : null;
  const spreadUsd = Math.max(0, params.quotedSpreadCostUsd ?? 0);
  const commissionUsd = Math.max(0, params.commissionUsd ?? 0);
  const financingUsd = Math.max(0, params.financingUsd ?? 0);
  const otherFeesUsd = Math.max(0, params.otherFeesUsd ?? 0);
  const explicitSlipUsd =
    params.slippageUsd ?? Math.max(0, implementationShortfallPerUnit * Math.max(0, params.filledQty));
  const totalTradingCostUsd = spreadUsd + commissionUsd + explicitSlipUsd + financingUsd + otherFeesUsd;

  const fillRatio =
    params.submittedQty > 0 ? strictClip(params.filledQty / params.submittedQty, 0, 1) : null;
  const participationRate =
    params.intervalVolume && params.intervalVolume > 0
      ? params.filledQty / params.intervalVolume
      : null;
  const vwapSlippageBps =
    params.benchmarkVwap && params.benchmarkVwap > 0
      ? ((s * (params.fillPrice - params.benchmarkVwap)) / params.benchmarkVwap) * 10_000
      : null;
  const effectiveSpread =
    params.midAtFill && params.midAtFill > 0 ? 2 * Math.abs(params.fillPrice - params.midAtFill) : null;
  const estimatedImpactBps =
    params.adv && params.adv > 0 && params.dailyVolatility && params.dailyVolatility > 0
      ? (params.impactCoeffY ?? 0.7) *
        params.dailyVolatility *
        Math.sqrt(Math.max(0, params.filledQty) / params.adv) *
        10_000
      : null;

  return {
    sideSign: s,
    implementationShortfallPerUnit,
    slippageBps,
    totalTradingCostUsd,
    fillRatio,
    participationRate,
    vwapSlippageBps,
    effectiveSpread,
    estimatedImpactBps,
  };
}
