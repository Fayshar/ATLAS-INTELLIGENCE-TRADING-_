// Pure Domain Layer — Spec V1 §03.4 Portfolio Risk Sizing, Ledoit-Wolf Shrinkage & CVaR

import { clamp } from './quantAnalytics.ts';
import { projectCovariancePsd, strictClip, validateCovariancePsd } from './formulaRegistry.ts';

export interface FractionalKellyResult {
  rawKellyFraction: number;
  authorizedRiskFraction: number; // clamped to <= 1.5% equity per trade
  kellyMultiplier: number;
  positiveEdge: boolean;
}

export interface VolTargetWeightsResult {
  symbols: string[];
  rawWeights: number[];
  normalizedWeights: number[];
  portfolioScale: number;
}

export interface LedoitWolfCovarianceResult {
  symbols: string[];
  sampleCovariance: number[][];
  shrinkageTarget: number[][];
  shrunkCovariance: number[][];
  shrinkageIntensityDelta: number;
  psdVerified: boolean;
  minEigenvalue: number;
}

export interface CvarRiskResult {
  alpha: number;
  varThreshold: number;
  cvarExpectedShortfall: number;
  tailSampleCount: number;
}

/**
 * §03.4 Fractional Kelly Criterion:
 * f* = p/L - (1-p)/W, f_auth = γ_kelly * f* (γ_kelly <= 0.25, capped 0.5% - 1.5% equity per trade)
 */
export function computeFractionalKelly(params: {
  winProbability: number;
  winPayoffR: number;
  lossPayoffR?: number;
  kellyMultiplier?: number;
  maxRiskPerTradePct?: number;
}): FractionalKellyResult {
  const p = clamp(params.winProbability, 0.01, 0.99);
  const W = Math.max(1e-6, params.winPayoffR);
  const L = Math.max(1e-6, params.lossPayoffR ?? 1.0);
  const gamma = clamp(params.kellyMultiplier ?? 0.25, 0.01, 0.25);
  const maxCap = clamp((params.maxRiskPerTradePct ?? 1.5) / 100, 0.005, 0.015);

  const rawKelly = p / L - (1 - p) / W;
  if (rawKelly <= 0) {
    return {
      rawKellyFraction: Number(rawKelly.toFixed(6)),
      authorizedRiskFraction: 0,
      kellyMultiplier: gamma,
      positiveEdge: false,
    };
  }
  const authorized = clamp(gamma * rawKelly, 0.005, maxCap);
  return {
    rawKellyFraction: Number(rawKelly.toFixed(6)),
    authorizedRiskFraction: Number(authorized.toFixed(6)),
    kellyMultiplier: gamma,
    positiveEdge: true,
  };
}

/**
 * §03.4 Volatility-Targeted Asset Weights:
 * w_{i,t} ∝ (σ_target / σ_realized,i) * w_base,i
 */
export function computeVolTargetedWeights(params: {
  symbols: string[];
  targetAnnualVolPct: number;
  realizedVolsPct: number[];
  baseWeights?: number[];
}): VolTargetWeightsResult {
  const n = Math.min(params.symbols.length, params.realizedVolsPct.length);
  if (n === 0) {
    return { symbols: [], rawWeights: [], normalizedWeights: [], portfolioScale: 0 };
  }
  const base = params.baseWeights && params.baseWeights.length === n
    ? params.baseWeights
    : Array.from({ length: n }, () => 1 / n);

  const rawWeights = [];
  for (let i = 0; i < n; i++) {
    const vol = Math.max(0.5, params.realizedVolsPct[i]);
    rawWeights.push(Math.max(0, (params.targetAnnualVolPct / vol) * base[i]));
  }
  const sum = rawWeights.reduce((s, w) => s + w, 0);
  const normalizedWeights = sum > 1e-12
    ? rawWeights.map((w) => Number((w / sum).toFixed(6)))
    : Array.from({ length: n }, () => Number((1 / n).toFixed(6)));

  return {
    symbols: params.symbols.slice(0, n),
    rawWeights: rawWeights.map((w) => Number(w.toFixed(6))),
    normalizedWeights,
    portfolioScale: Number(sum.toFixed(6)),
  };
}

/**
 * §03.4 Ledoit-Wolf Shrinkage Covariance:
 * Σ_LW = (1 - δ) S_sample + δ F_target
 * Uses diagonal variance shrinkage target F_ij = S_ii (i=j) else 0, with data-driven δ ∈ [0.05, 0.95].
 */
export function computeLedoitWolfShrinkageCovariance(params: {
  symbols: string[];
  returnsMatrix: number[][]; // shape: [assets][periods]
}): LedoitWolfCovarianceResult {
  const nAssets = Math.min(params.symbols.length, params.returnsMatrix.length);
  if (nAssets === 0) {
    return {
      symbols: [],
      sampleCovariance: [],
      shrinkageTarget: [],
      shrunkCovariance: [],
      shrinkageIntensityDelta: 0,
      psdVerified: true,
      minEigenvalue: 0,
    };
  }
  const tPeriods = Math.min(...params.returnsMatrix.slice(0, nAssets).map((r) => r.length));
  if (tPeriods < 2) {
    const id = Array.from({ length: nAssets }, (_, i) =>
      Array.from({ length: nAssets }, (__, j) => (i === j ? 0.0001 : 0))
    );
    return {
      symbols: params.symbols.slice(0, nAssets),
      sampleCovariance: id,
      shrinkageTarget: id,
      shrunkCovariance: id,
      shrinkageIntensityDelta: 1,
      psdVerified: true,
      minEigenvalue: 0.0001,
    };
  }

  const aligned = params.returnsMatrix.slice(0, nAssets).map((row) => row.slice(-tPeriods));
  const means = aligned.map((row) => row.reduce((s, v) => s + v, 0) / tPeriods);
  const centered = aligned.map((row, i) => row.map((v) => v - means[i]));

  const sampleCov: number[][] = Array.from({ length: nAssets }, () => Array(nAssets).fill(0));
  for (let i = 0; i < nAssets; i++) {
    for (let j = i; j < nAssets; j++) {
      let s = 0;
      for (let t = 0; t < tPeriods; t++) {
        s += centered[i][t] * centered[j][t];
      }
      const val = s / (tPeriods - 1);
      sampleCov[i][j] = val;
      sampleCov[j][i] = val;
    }
  }

  // Constant-diagonal average variance target F = mu_var * I
  const avgVar =
    Array.from({ length: nAssets }, (_, i) => sampleCov[i][i]).reduce((s, v) => s + v, 0) /
    nAssets;
  const target: number[][] = Array.from({ length: nAssets }, (_, i) =>
    Array.from({ length: nAssets }, (__, j) => (i === j ? avgVar : 0))
  );

  // Oracle-approximating Ledoit-Wolf shrinkage intensity δ
  let piHat = 0;
  let gammaHat = 0;
  for (let i = 0; i < nAssets; i++) {
    for (let j = 0; j < nAssets; j++) {
      let sumSqDev = 0;
      for (let t = 0; t < tPeriods; t++) {
        const outer = centered[i][t] * centered[j][t];
        sumSqDev += Math.pow(outer - sampleCov[i][j], 2);
      }
      piHat += sumSqDev / tPeriods;
      gammaHat += Math.pow(target[i][j] - sampleCov[i][j], 2);
    }
  }
  const delta = clamp(gammaHat > 1e-18 ? (piHat / tPeriods) / gammaHat : 0.35, 0.05, 0.95);

  const shrunk: number[][] = Array.from({ length: nAssets }, (_, i) =>
    Array.from({ length: nAssets }, (__, j) =>
      Number(((1 - delta) * sampleCov[i][j] + delta * target[i][j]).toExponential(6))
    )
  );

  const psdCheck = validateCovariancePsd(shrunk);
  const finalCov = psdCheck.valid ? shrunk : projectCovariancePsd(shrunk).projected;
  const finalCheck = validateCovariancePsd(finalCov);

  return {
    symbols: params.symbols.slice(0, nAssets),
    sampleCovariance: sampleCov.map((r) => r.map((v) => Number(v.toExponential(6)))),
    shrinkageTarget: target.map((r) => r.map((v) => Number(v.toExponential(6)))),
    shrunkCovariance: finalCov,
    shrinkageIntensityDelta: Number(delta.toFixed(4)),
    psdVerified: finalCheck.valid,
    minEigenvalue: finalCheck.minEigenvalue,
  };
}

/**
 * §03.4 Empirical Conditional Value at Risk (CVaR_α(L) = E[L | L >= VaR_α(L)]).
 * Positive values represent expected tail loss magnitude.
 */
export function computeCVaR(
  series: number[],
  alpha: number = 0.99,
  inputIsReturns: boolean = true
): CvarRiskResult {
  const valid = series.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return { alpha, varThreshold: 0, cvarExpectedShortfall: 0, tailSampleCount: 0 };
  }
  const losses = (inputIsReturns ? valid.map((r) => -r) : [...valid]).sort((a, b) => a - b);
  const clampedAlpha = clamp(alpha, 0.5, 0.999);
  const varIdx = Math.min(losses.length - 1, Math.max(0, Math.floor(clampedAlpha * (losses.length - 1))));
  const varThreshold = losses[varIdx];
  const tail = losses.filter((l) => l >= varThreshold);
  const cvar = tail.reduce((s, l) => s + l, 0) / Math.max(1, tail.length);

  return {
    alpha: clampedAlpha,
    varThreshold: Number(Math.max(0, varThreshold).toFixed(6)),
    cvarExpectedShortfall: Number(Math.max(0, cvar).toFixed(6)),
    tailSampleCount: tail.length,
  };
}

/**
 * Computes unit quantity from equity, ATR stop distance (1.2*ATR14), fractional Kelly, and HTF multiplier.
 */
export function computeAratePositionSize(params: {
  equityUsd: number;
  entryPrice: number;
  atr14: number;
  stopAtrMult?: number;
  winProbability: number;
  rewardToRisk: number;
  kellyMultiplier?: number;
  htfMultiplier?: number;
}): {
  quantity: number;
  riskDollars: number;
  stopDistance: number;
  kellyResult: FractionalKellyResult;
} {
  const stopMult = params.stopAtrMult ?? 1.2;
  const stopDistance = Math.max(1e-9, params.atr14 * stopMult);
  const kellyResult = computeFractionalKelly({
    winProbability: params.winProbability,
    winPayoffR: params.rewardToRisk,
    lossPayoffR: 1.0,
    kellyMultiplier: params.kellyMultiplier ?? 0.25,
  });
  const htfMult = clamp(params.htfMultiplier ?? 1.0, 0, 1.5);
  const riskDollars = params.equityUsd * kellyResult.authorizedRiskFraction * htfMult;
  const quantity = riskDollars > 0 ? Number((riskDollars / stopDistance).toFixed(4)) : 0;

  return {
    quantity,
    riskDollars: Number(riskDollars.toFixed(2)),
    stopDistance: Number(stopDistance.toFixed(6)),
    kellyResult,
  };
}

// ============================================================================
// MASTER MATHEMATICAL FORMULA REGISTER — SECTIONS 7 & 8
// ============================================================================

export function computePortfolioReturnAndRisk(params: {
  weights: number[];
  expectedReturns?: number[];
  covarianceMatrix: number[][];
}): {
  portfolioExpectedReturn: number | null;
  portfolioVariance: number;
  portfolioVolatility: number;
} {
  const n = Math.min(params.weights.length, params.covarianceMatrix.length);
  if (n === 0) {
    return { portfolioExpectedReturn: null, portfolioVariance: 0, portfolioVolatility: 0 };
  }
  const w = params.weights.slice(0, n);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      variance += w[i] * (params.covarianceMatrix[i]?.[j] ?? 0) * w[j];
    }
  }
  const safeVar = Math.max(0, variance);
  let expRet: number | null = null;
  if (params.expectedReturns && params.expectedReturns.length >= n) {
    expRet = 0;
    for (let i = 0; i < n; i++) expRet += w[i] * params.expectedReturns[i];
  }
  return {
    portfolioExpectedReturn: expRet,
    portfolioVariance: safeVar,
    portfolioVolatility: Math.sqrt(safeVar),
  };
}

/**
 * §7.2 Risk Contribution & Euler Decomposition + §7.3 Effective N_eff and HHI.
 * Property verified: sum_i RC_i === sigma_p, and sum_i PCR_i === 1.
 */
export function computePortfolioRiskContributions(params: {
  weights: number[];
  covarianceMatrix: number[][];
}): {
  portfolioVolatility: number;
  marginalRiskContributions: number[];
  riskContributions: number[];
  percentageRiskContributions: number[];
  sumRiskContributions: number;
  hhiWeightConcentration: number;
  hhiRiskConcentration: number;
  effectiveAssetCount: number;
  effectiveRiskSourceCount: number;
} {
  const n = Math.min(params.weights.length, params.covarianceMatrix.length);
  if (n === 0) {
    return {
      portfolioVolatility: 0,
      marginalRiskContributions: [],
      riskContributions: [],
      percentageRiskContributions: [],
      sumRiskContributions: 0,
      hhiWeightConcentration: 0,
      hhiRiskConcentration: 0,
      effectiveAssetCount: 0,
      effectiveRiskSourceCount: 0,
    };
  }
  const w = params.weights.slice(0, n);
  const sigmaW: number[] = Array(n).fill(0);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    let rowDot = 0;
    for (let j = 0; j < n; j++) {
      rowDot += (params.covarianceMatrix[i]?.[j] ?? 0) * w[j];
    }
    sigmaW[i] = rowDot;
    variance += w[i] * rowDot;
  }
  const vol = Math.sqrt(Math.max(0, variance));
  if (vol <= 1e-12) {
    return {
      portfolioVolatility: 0,
      marginalRiskContributions: Array(n).fill(0),
      riskContributions: Array(n).fill(0),
      percentageRiskContributions: Array(n).fill(0),
      sumRiskContributions: 0,
      hhiWeightConcentration: 1,
      hhiRiskConcentration: 1,
      effectiveAssetCount: 1,
      effectiveRiskSourceCount: 1,
    };
  }
  const mrc = sigmaW.map((sw) => sw / vol);
  const rc = mrc.map((m, i) => w[i] * m);
  const sumRc = rc.reduce((s, v) => s + v, 0);
  const pcr = rc.map((r) => r / vol);

  const absSumW = w.reduce((s, v) => s + Math.abs(v), 0);
  const hhiW =
    absSumW > 1e-12
      ? w.reduce((s, v) => s + Math.pow(Math.abs(v) / absSumW, 2), 0)
      : 0;
  const hhiR = pcr.reduce((s, v) => s + v * v, 0);
  return {
    portfolioVolatility: vol,
    marginalRiskContributions: mrc,
    riskContributions: rc,
    percentageRiskContributions: pcr,
    sumRiskContributions: sumRc,
    hhiWeightConcentration: hhiW,
    hhiRiskConcentration: hhiR,
    effectiveAssetCount: hhiW > 1e-12 ? 1 / hhiW : 0,
    effectiveRiskSourceCount: hhiR > 1e-12 ? 1 / hhiR : 0,
  };
}

/**
 * §7.4 Chronological High-Water Mark (Peak_t), Drawdown, Max Drawdown & Recovery Ratio.
 */
export function computeEquityDrawdownSeries(equityCurve: number[]): {
  points: Array<{
    index: number;
    equity: number;
    highWaterMark: number;
    drawdownAbs: number;
    drawdownPct: number;
    recoveryRatio: number | null;
  }>;
  highWaterMark: number;
  currentDrawdownAbs: number;
  currentDrawdownPct: number;
  maxDrawdownAbs: number;
  maxDrawdownPct: number;
  maxDrawdownDurationBars: number;
  recoveryRatio: number | null;
} {
  if (equityCurve.length === 0) {
    return {
      points: [],
      highWaterMark: 0,
      currentDrawdownAbs: 0,
      currentDrawdownPct: 0,
      maxDrawdownAbs: 0,
      maxDrawdownPct: 0,
      maxDrawdownDurationBars: 0,
      recoveryRatio: null,
    };
  }
  let peak = -Infinity;
  let maxDdAbs = 0;
  let maxDdPct = 0;
  let curUnderWaterBars = 0;
  let maxDdDurBars = 0;
  const points = [];

  for (let i = 0; i < equityCurve.length; i++) {
    const eq = Number.isFinite(equityCurve[i]) ? equityCurve[i] : peak > 0 ? peak : 0;
    if (eq > peak) {
      peak = eq;
      curUnderWaterBars = 0;
    } else if (eq < peak) {
      curUnderWaterBars += 1;
      if (curUnderWaterBars > maxDdDurBars) maxDdDurBars = curUnderWaterBars;
    }
    const ddAbs = Math.max(0, peak - eq);
    const ddPct = peak > 1e-9 ? ddAbs / peak : 0;
    const recRatio = peak > 1e-9 ? eq / peak : null;
    if (ddAbs > maxDdAbs) maxDdAbs = ddAbs;
    if (ddPct > maxDdPct) maxDdPct = ddPct;
    points.push({
      index: i,
      equity: eq,
      highWaterMark: peak,
      drawdownAbs: ddAbs,
      drawdownPct: ddPct,
      recoveryRatio: recRatio,
    });
  }

  const last = points[points.length - 1];
  return {
    points,
    highWaterMark: last.highWaterMark,
    currentDrawdownAbs: last.drawdownAbs,
    currentDrawdownPct: last.drawdownPct,
    maxDrawdownAbs: maxDdAbs,
    maxDrawdownPct: maxDdPct,
    maxDrawdownDurationBars: maxDdDurBars,
    recoveryRatio: last.recoveryRatio,
  };
}

/**
 * §7.5 Rockafellar-Uryasev Discrete CVaR formulation + CDaR_alpha (Conditional Drawdown at Risk).
 */
export function computeRockafellarUryasevCVaR(
  lossesOrReturns: number[],
  alpha: number = 0.99,
  inputIsReturns: boolean = true
): {
  alpha: number;
  varThreshold: number;
  cvar: number;
  tailSampleCount: number;
} {
  const valid = lossesOrReturns.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return { alpha, varThreshold: 0, cvar: 0, tailSampleCount: 0 };
  }
  const a = strictClip(alpha, 0.5, 0.999);
  const losses = inputIsReturns ? valid.map((r) => -r) : [...valid];
  const sorted = [...losses].sort((x, y) => x - y);
  const candidates = sorted;
  let bestObj = Infinity;
  let bestZeta = sorted[0];

  for (const zeta of candidates) {
    let excessSum = 0;
    for (const l of losses) {
      if (l > zeta) excessSum += l - zeta;
    }
    const obj = zeta + excessSum / ((1 - a) * losses.length);
    if (obj < bestObj) {
      bestObj = obj;
      bestZeta = zeta;
    }
  }
  const tailCount = losses.filter((l) => l >= bestZeta).length;
  return {
    alpha: a,
    varThreshold: Math.max(0, bestZeta),
    cvar: Math.max(0, bestObj),
    tailSampleCount: tailCount,
  };
}

export function computeCDaR(
  equityCurve: number[],
  alpha: number = 0.95
): { alpha: number; drawdownsPct: number[]; cdarPct: number; daRThresholdPct: number } {
  const dd = computeEquityDrawdownSeries(equityCurve);
  const ddVals = dd.points.map((p) => p.drawdownPct);
  if (ddVals.length === 0) {
    return { alpha, drawdownsPct: [], cdarPct: 0, daRThresholdPct: 0 };
  }
  const ru = computeRockafellarUryasevCVaR(ddVals, alpha, false);
  return {
    alpha: ru.alpha,
    drawdownsPct: ddVals,
    cdarPct: ru.cvar,
    daRThresholdPct: ru.varThreshold,
  };
}

/**
 * §7.7 Multi-horizon variance scaling under stated IID vs AR(1) autocorrelation check.
 */
export function computeMultiHorizonPortfolioRisk(params: {
  returns: number[];
  horizonBars: number;
}): {
  sigma1Bar: number;
  sigmaHorizonIid: number;
  lag1Autocorr: number;
  sigmaHorizonAutocorrAdjusted: number;
} {
  const h = Math.max(1, Math.floor(params.horizonBars));
  const valid = params.returns.filter((r) => Number.isFinite(r));
  if (valid.length < 3) {
    return {
      sigma1Bar: 0,
      sigmaHorizonIid: 0,
      lag1Autocorr: 0,
      sigmaHorizonAutocorrAdjusted: 0,
    };
  }
  const mean = valid.reduce((s, r) => s + r, 0) / valid.length;
  const variance = valid.reduce((s, r) => s + (r - mean) ** 2, 0) / (valid.length - 1);
  const sigma1 = Math.sqrt(Math.max(0, variance));
  let cov1 = 0;
  for (let t = 1; t < valid.length; t++) {
    cov1 += (valid[t] - mean) * (valid[t - 1] - mean);
  }
  const rho1 = variance > 1e-15 ? strictClip((cov1 / (valid.length - 1)) / variance, -0.95, 0.95) : 0;
  // Lo (2002) AR(1) variance-ratio scaling factor for horizon h:
  const correction =
    h + 2 * (rho1 / Math.max(1e-6, 1 - rho1)) * (h - (1 - Math.pow(rho1, h)) / Math.max(1e-6, 1 - rho1));
  return {
    sigma1Bar: sigma1,
    sigmaHorizonIid: sigma1 * Math.sqrt(h),
    lag1Autocorr: rho1,
    sigmaHorizonAutocorrAdjusted: sigma1 * Math.sqrt(Math.max(0, correction)),
  };
}

/**
 * §8.1 Risk-Budget & Stop-Distance Contract Sizing (Linear payoff; warns for non-linear FX/inverse quote).
 */
export function computeContractPositionSize(params: {
  equity: number;
  riskFractionR: number;
  entryPrice: number;
  stopPrice: number;
  contractMultiplier?: number;
  payoffModel?: 'LINEAR' | 'INVERSE_PERP' | 'NONLINEAR_QUOTE';
}): {
  contracts: number | null;
  riskCapital: number;
  stopDistance: number;
  unitRiskDollar: number;
  warningNote: string | null;
} {
  if (
    !Number.isFinite(params.equity) ||
    !Number.isFinite(params.entryPrice) ||
    !Number.isFinite(params.stopPrice) ||
    params.equity <= 0
  ) {
    return {
      contracts: null,
      riskCapital: 0,
      stopDistance: 0,
      unitRiskDollar: 0,
      warningNote: 'INVALID_EQUITY_OR_PRICES',
    };
  }
  const m = Math.max(1e-9, params.contractMultiplier ?? 1);
  const stopDistance = Math.abs(params.entryPrice - params.stopPrice);
  const riskFraction = strictClip(params.riskFractionR, 0, 0.25);
  const riskCapital = params.equity * riskFraction;
  if (stopDistance <= 1e-12) {
    return {
      contracts: 0,
      riskCapital,
      stopDistance: 0,
      unitRiskDollar: 0,
      warningNote: 'ZERO_STOP_DISTANCE_REFUSED',
    };
  }
  const unitRiskDollar = stopDistance * m;
  const contracts = riskCapital / unitRiskDollar;
  const warningNote =
    params.payoffModel && params.payoffModel !== 'LINEAR'
      ? `NONLINEAR_PAYOFF_APPROXIMATION (${params.payoffModel}): adjust for quote-currency conversion`
      : null;
  return { contracts, riskCapital, stopDistance, unitRiskDollar, warningNote };
}

/**
 * §8.3 Leverage & Margin Utilisation with Margin-to-Equity ratio guard.
 */
export function computeAccountMarginAndLeverage(params: {
  signedNotionalsUsd: number[];
  equityUsd: number;
  initialMarginUsedUsd: number;
}): {
  grossExposureUsd: number;
  netExposureUsd: number;
  grossLeverage: number | null;
  netLeverage: number | null;
  marginUtilisationPct: number | null;
  marginToEquityRatio: number | null;
} {
  const grossExposureUsd = params.signedNotionalsUsd.reduce(
    (s, n) => s + (Number.isFinite(n) ? Math.abs(n) : 0),
    0
  );
  const netExposureUsd = params.signedNotionalsUsd.reduce(
    (s, n) => s + (Number.isFinite(n) ? n : 0),
    0
  );
  if (!Number.isFinite(params.equityUsd) || params.equityUsd <= 1e-9) {
    return {
      grossExposureUsd,
      netExposureUsd,
      grossLeverage: null,
      netLeverage: null,
      marginUtilisationPct: null,
      marginToEquityRatio: null,
    };
  }
  const marginRatio = Math.max(0, params.initialMarginUsedUsd) / params.equityUsd;
  return {
    grossExposureUsd,
    netExposureUsd,
    grossLeverage: grossExposureUsd / params.equityUsd,
    netLeverage: netExposureUsd / params.equityUsd,
    marginUtilisationPct: marginRatio * 100,
    marginToEquityRatio: marginRatio,
  };
}

/**
 * §8.4 Volatility-Scaled Weight: w_i = clip(σ_target / σ_realized_i, 0, w_max).
 */
export function computeVolatilityScaledWeight(params: {
  targetVol: number;
  realizedVol: number;
  maxWeightCap?: number;
}): number | null {
  if (
    !Number.isFinite(params.targetVol) ||
    !Number.isFinite(params.realizedVol) ||
    params.realizedVol <= 1e-12
  ) {
    return null;
  }
  const wMax = Math.max(0.01, params.maxWeightCap ?? 1.0);
  return strictClip(Math.max(0, params.targetVol) / params.realizedVol, 0, wMax);
}

/**
 * §8.5 Fixed-Fractional Ruin / Losing-Streak Trajectory: E_n = E_0 * (1 - r)^n.
 */
export function computeLosingStreakEquity(params: {
  initialEquity: number;
  riskFractionR: number;
  consecutiveLossesN: number;
}): {
  remainingEquity: number;
  cumulativeDrawdownPct: number;
  remainingRatio: number;
} {
  const r = strictClip(params.riskFractionR, 0, 0.99);
  const n = Math.max(0, Math.floor(params.consecutiveLossesN));
  const remainingRatio = Math.pow(1 - r, n);
  return {
    remainingEquity: Math.max(0, params.initialEquity) * remainingRatio,
    cumulativeDrawdownPct: (1 - remainingRatio) * 100,
    remainingRatio,
  };
}

