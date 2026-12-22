// Pure Domain Layer — Statistical Validation Metrics (PSR, DSR, Sortino, Calmar, PF, Brier, LogLoss, ECE, Entropy, Purged WF, Bootstrap, Friction)
// Zero I/O, Zero Framework Dependencies.

import { strictClip } from '../formulaRegistry.ts';

export interface CalibrationBinPoint {
  binLabel: string;
  meanPredictedProb: number;
  observedWinFreq: number;
  count: number;
}

export function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

export function normalCdf(z: number): number {
  return 0.5 * erfcApprox(-z / Math.SQRT2);
}

export function normalInvApprox(p: number): number {
  const clamped = Math.max(1e-6, Math.min(1 - 1e-6, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (clamped < plow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (clamped > phigh) {
    const q = Math.sqrt(-2 * Math.log(1 - clamped));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = clamped - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * §9.1–9.2 Probabilistic Sharpe Ratio (PSR) & Deflated Sharpe Ratio (DSR).
 */
export function computeProbabilisticSharpeRatio(params: {
  nativeSharpeHat: number;
  benchmarkSharpe0: number;
  sampleCountT: number;
  skewness: number;
  pearsonKurtosis: number;
}): number {
  const T = Math.max(2, Math.floor(params.sampleCountT));
  const kurt = Math.max(1.0, params.pearsonKurtosis);
  const srHat = params.nativeSharpeHat;
  const denomSquared = Math.max(
    1e-9,
    1 - params.skewness * srHat + ((kurt - 1) / 4) * srHat * srHat
  );
  const z = ((srHat - params.benchmarkSharpe0) * Math.sqrt(T - 1)) / Math.sqrt(denomSquared);
  return Number(strictClip(normalCdf(z), 0, 1).toFixed(6));
}

export function computeDeflatedSharpeRatio(params: {
  nativeSharpeHat: number;
  sampleCountT: number;
  skewness: number;
  pearsonKurtosis: number;
  trialSharpeVariance: number;
  effectiveIndependentTrialsK: number;
}): { srStar0: number; dsr: number } {
  const K = Math.max(1, params.effectiveIndependentTrialsK);
  const eulerGamma = 0.5772156649;
  const srStar0 =
    K > 1
      ? Math.sqrt(Math.max(1e-8, params.trialSharpeVariance)) *
        ((1 - eulerGamma) * normalInvApprox(1 - 1 / K) +
          eulerGamma * normalInvApprox(1 - 1 / (K * Math.E)))
      : 0;
  const dsr = computeProbabilisticSharpeRatio({
    nativeSharpeHat: params.nativeSharpeHat,
    benchmarkSharpe0: srStar0,
    sampleCountT: params.sampleCountT,
    skewness: params.skewness,
    pearsonKurtosis: params.pearsonKurtosis,
  });
  return { srStar0, dsr };
}

export function computeSortinoRatio(params: {
  returns: number[];
  targetMar?: number;
  barsPerYear?: number;
}): number | null {
  const valid = params.returns.filter((r) => Number.isFinite(r));
  if (valid.length < 2) return null;
  const mar = params.targetMar ?? 0;
  const meanExcess = valid.reduce((s, r) => s + (r - mar), 0) / valid.length;
  const downsideSqSum = valid.reduce((s, r) => s + Math.min(0, r - mar) ** 2, 0);
  const downsideDev = Math.sqrt(downsideSqSum / valid.length);
  if (downsideDev <= 1e-12) return meanExcess > 0 ? 10 : 0;
  const ann = Math.sqrt(Math.max(1, params.barsPerYear ?? 1));
  return Number(((meanExcess / downsideDev) * ann).toFixed(4));
}

export function computeCalmarRatio(params: {
  annualizedReturnPct: number;
  maxDrawdownPct: number;
}): number | null {
  if (!Number.isFinite(params.annualizedReturnPct) || !Number.isFinite(params.maxDrawdownPct)) {
    return null;
  }
  if (params.maxDrawdownPct <= 1e-6) return null;
  return Number((params.annualizedReturnPct / params.maxDrawdownPct).toFixed(4));
}

export function computeProfitFactor(tradePnls: number[]): {
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
} {
  let grossProfit = 0;
  let grossLoss = 0;
  for (const pnl of tradePnls) {
    if (!Number.isFinite(pnl)) continue;
    if (pnl > 0) grossProfit += pnl;
    else if (pnl < 0) grossLoss += Math.abs(pnl);
  }
  return {
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 1e-9 ? Number((grossProfit / grossLoss).toFixed(4)) : grossProfit > 0 ? null : 0,
  };
}

export function computeTradeExpectancy(tradePnls: number[]): {
  sampleCount: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancyPerTrade: number;
} {
  const valid = tradePnls.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return { sampleCount: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancyPerTrade: 0 };
  }
  const wins = valid.filter((v) => v > 0);
  const losses = valid.filter((v) => v < 0).map((v) => Math.abs(v));
  const winRate = wins.length / valid.length;
  const avgWin = wins.length > 0 ? wins.reduce((s, v) => s + v, 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? losses.reduce((s, v) => s + v, 0) / losses.length : 0;
  const expectancyPerTrade = winRate * avgWin - (1 - winRate) * avgLoss;
  return { sampleCount: valid.length, winRate, avgWin, avgLoss, expectancyPerTrade };
}

export function computeMfeMae(params: {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  pathHighs: number[];
  pathLows: number[];
  initialRiskDistance?: number;
}): {
  mfePrice: number;
  maePrice: number;
  mfeR: number | null;
  maeR: number | null;
} {
  if (params.pathHighs.length === 0 || params.pathLows.length === 0) {
    return { mfePrice: 0, maePrice: 0, mfeR: null, maeR: null };
  }
  const maxHigh = Math.max(...params.pathHighs);
  const minLow = Math.min(...params.pathLows);
  const mfePrice =
    params.side === 'BUY'
      ? Math.max(0, maxHigh - params.entryPrice)
      : Math.max(0, params.entryPrice - minLow);
  const maePrice =
    params.side === 'BUY'
      ? Math.max(0, params.entryPrice - minLow)
      : Math.max(0, maxHigh - params.entryPrice);
  const riskDist = params.initialRiskDistance && params.initialRiskDistance > 1e-12 ? params.initialRiskDistance : null;
  return {
    mfePrice,
    maePrice,
    mfeR: riskDist ? Number((mfePrice / riskDist).toFixed(4)) : null,
    maeR: riskDist ? Number((maePrice / riskDist).toFixed(4)) : null,
  };
}

export function computeBinaryBrier(probs: number[], outcomes: number[]): number {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (probs[i] - outcomes[i]) ** 2;
  return sum / n;
}

export function computeMulticlassBrier(probRows: number[][], trueClassIndices: number[]): number {
  const n = Math.min(probRows.length, trueClassIndices.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const row = probRows[i];
    const target = trueClassIndices[i];
    for (let c = 0; c < row.length; c++) {
      const y = c === target ? 1 : 0;
      sum += (row[c] - y) ** 2;
    }
  }
  return sum / n;
}

export function computeBinaryLogLoss(probs: number[], outcomes: number[], eps = 1e-15): number {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = strictClip(probs[i], eps, 1 - eps);
    const y = outcomes[i];
    sum -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
  }
  return sum / n;
}

export function computeMulticlassLogLoss(
  probRows: number[][],
  trueClassIndices: number[],
  eps = 1e-15
): number {
  const n = Math.min(probRows.length, trueClassIndices.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const cls = trueClassIndices[i];
    const p = strictClip(probRows[i]?.[cls] ?? 0, eps, 1 - eps);
    sum -= Math.log(p);
  }
  return sum / n;
}

export function computeEceReliability(
  probs: number[],
  outcomes: number[],
  bins = 10
): { ece: number; binDetails: CalibrationBinPoint[] } {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return { ece: 0, binDetails: [] };
  const binCount = Math.max(2, Math.floor(bins));
  const step = 1 / binCount;
  let ece = 0;
  const binDetails: CalibrationBinPoint[] = [];
  for (let b = 0; b < binCount; b++) {
    const lo = b * step;
    const hi = b === binCount - 1 ? 1.0001 : (b + 1) * step;
    const items: Array<{ p: number; y: number }> = [];
    for (let i = 0; i < n; i++) {
      if (probs[i] >= lo && probs[i] < hi) items.push({ p: probs[i], y: outcomes[i] });
    }
    const conf = items.length > 0 ? items.reduce((s, it) => s + it.p, 0) / items.length : (lo + Math.min(1, hi)) / 2;
    const acc = items.length > 0 ? items.reduce((s, it) => s + it.y, 0) / items.length : conf;
    if (items.length > 0) ece += (items.length / n) * Math.abs(acc - conf);
    binDetails.push({
      binLabel: `${Math.round(lo * 100)}-${Math.min(100, Math.round(hi * 100))}%`,
      meanPredictedProb: Number(conf.toFixed(4)),
      observedWinFreq: Number(acc.toFixed(4)),
      count: items.length,
    });
  }
  return { ece: Number(ece.toFixed(6)), binDetails };
}

export function computeEntropyBits(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (Number.isFinite(p) && p > 1e-12) {
      h -= p * Math.log2(p);
    }
  }
  return Math.max(0, h);
}

export function computeInformationGainAndMi(
  priorProbs: number[],
  posteriorProbs: number[],
  jointProbs?: number[][]
): {
  klDivergenceBits: number;
  entropyReductionBits: number;
  mutualInformationBits: number | null;
} {
  const k = Math.min(priorProbs.length, posteriorProbs.length);
  let kl = 0;
  for (let i = 0; i < k; i++) {
    const q = Math.max(1e-12, posteriorProbs[i]);
    const p = Math.max(1e-12, priorProbs[i]);
    kl += q * Math.log2(q / p);
  }
  const entropyReductionBits = computeEntropyBits(priorProbs) - computeEntropyBits(posteriorProbs);
  let mutualInformationBits: number | null = null;
  if (jointProbs && jointProbs.length > 0) {
    const rows = jointProbs.length;
    const cols = jointProbs[0].length;
    const px = Array.from({ length: rows }, (_, i) => jointProbs[i].reduce((s, v) => s + v, 0));
    const py = Array.from({ length: cols }, (_, j) => jointProbs.reduce((s, row) => s + row[j], 0));
    let mi = 0;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const pxy = jointProbs[i][j];
        if (pxy > 1e-12 && px[i] > 1e-12 && py[j] > 1e-12) {
          mi += pxy * Math.log2(pxy / (px[i] * py[j]));
        }
      }
    }
    mutualInformationBits = Math.max(0, mi);
  }
  return { klDivergenceBits: Math.max(0, kl), entropyReductionBits, mutualInformationBits };
}

export function applyPurgedWalkForwardSplit(params: {
  totalBars: number;
  trainEndIndex: number;
  testEndIndex: number;
  purgeBars: number;
  embargoBars: number;
}): {
  trainIndices: number[];
  purgedIndices: number[];
  testIndices: number[];
  embargoedIndices: number[];
  zeroOverlapVerified: boolean;
} {
  const purge = Math.max(0, Math.floor(params.purgeBars));
  const embargo = Math.max(0, Math.floor(params.embargoBars));
  const trainStop = Math.max(0, params.trainEndIndex - purge);
  const testStart = Math.min(params.totalBars, params.trainEndIndex + embargo);
  const testStop = Math.min(params.totalBars, Math.max(testStart, params.testEndIndex));

  const trainIndices: number[] = [];
  for (let i = 0; i < trainStop; i++) trainIndices.push(i);
  const purgedIndices: number[] = [];
  for (let i = trainStop; i < Math.min(params.totalBars, params.trainEndIndex); i++) purgedIndices.push(i);
  const embargoedIndices: number[] = [];
  for (let i = params.trainEndIndex; i < testStart; i++) embargoedIndices.push(i);
  const testIndices: number[] = [];
  for (let i = testStart; i < testStop; i++) testIndices.push(i);

  const trainSet = new Set(trainIndices);
  const zeroOverlapVerified = testIndices.every((idx) => !trainSet.has(idx));
  return { trainIndices, purgedIndices, testIndices, embargoedIndices, zeroOverlapVerified };
}

export function computeStationaryBlockBootstrapCi(params: {
  returns: number[];
  expectedBlockLength: number;
  resamplesB?: number;
  seed?: number;
}): {
  meanReturn: number;
  ciLower95: number;
  ciUpper95: number;
  blockProbQ: number;
} {
  const valid = params.returns.filter((r) => Number.isFinite(r));
  const n = valid.length;
  if (n === 0) return { meanReturn: 0, ciLower95: 0, ciUpper95: 0, blockProbQ: 1 };
  const L = Math.max(1, params.expectedBlockLength);
  const q = strictClip(1 / L, 0.01, 1);
  const B = Math.max(50, Math.min(1000, params.resamplesB ?? 300));
  let s = (params.seed ?? 42) >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let idx = Math.floor(nextRand() * n);
    let sum = 0;
    for (let t = 0; t < n; t++) {
      sum += valid[idx];
      idx = nextRand() < q ? Math.floor(nextRand() * n) : (idx + 1) % n;
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return {
    meanReturn: valid.reduce((a, b) => a + b, 0) / n,
    ciLower95: means[Math.floor(0.025 * (B - 1))],
    ciUpper95: means[Math.floor(0.975 * (B - 1))],
    blockProbQ: q,
  };
}

export function computeTradingFrictionRatios(params: {
  grossPnlUsd: number;
  totalCostsUsd: number;
  equityUsd: number;
  riskCapitalUsd: number;
  expectedGrossProfitUsd?: number;
}): {
  netPnlUsd: number;
  netReturnRatio: number | null;
  frictionRatioCr: number | null;
  frictionStatus: 'VALID' | 'UNDEFINED_NON_POSITIVE_GROSS_PROFIT';
  costToRiskRatio: number | null;
} {
  const netPnlUsd = params.grossPnlUsd - params.totalCostsUsd;
  const netReturnRatio = params.equityUsd > 1e-9 ? netPnlUsd / params.equityUsd : null;
  const denomProfit = params.expectedGrossProfitUsd ?? params.grossPnlUsd;
  const validGross = Number.isFinite(denomProfit) && denomProfit > 1e-9;
  const frictionRatioCr = validGross ? params.totalCostsUsd / denomProfit : null;
  const costToRiskRatio =
    params.riskCapitalUsd > 1e-9 ? params.totalCostsUsd / params.riskCapitalUsd : null;

  return {
    netPnlUsd,
    netReturnRatio,
    frictionRatioCr,
    frictionStatus: validGross ? 'VALID' : 'UNDEFINED_NON_POSITIVE_GROSS_PROFIT',
    costToRiskRatio,
  };
}
