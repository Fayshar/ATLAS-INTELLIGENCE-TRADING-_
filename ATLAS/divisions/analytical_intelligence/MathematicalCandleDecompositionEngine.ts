// Pure Domain Layer — Division 04: Analytical Intelligence
// ATLAS Mathematical Candle Decomposition Engine (MCDE v1.1.0)
// Strictly causal over closed bars[0..t] (zero future look-ahead, zero I/O, zero process.env).
//
// Formal Equations Implemented:
// 1. Structural Candle Decomposition:
//      R_t = H_t - L_t = B_t + U_t + W_t,  where B_t = |C_t - O_t|,
//      U_t = H_t - max(O_t, C_t),  W_t = min(O_t, C_t) - L_t,
//      beta_t = B_t / R_t, upsilon_t = U_t / R_t, lambda_t = W_t / R_t,
//      CLV_t = ((C_t - L_t) - (H_t - C_t)) / R_t in [-1, 1],
//      M_range = (H_t + L_t)/2, M_body = (O_t + C_t)/2,
//      alpha_wick = lambda_t - upsilon_t in [-1, 1],
//      z_R = R_t / ATR_14(t), z_B = B_t / ATR_14(t), EVR_t = z_B / (RVOL_t + 0.1).
//
// 2. Fair Value Gap (FVG) Causal Imbalance Engine:
//      Bullish FVG (BISI) at 3-bar window [i-2, i-1, i]:
//        H_{i-2} < L_i and C_{i-1} > O_{i-1} and z_B(i-1) >= tau_disp
//        zone = [H_{i-2}, L_i], CE = (lower + upper) / 2, omega_ATR = (upper - lower) / ATR_14(i)
//      Bearish FVG (SIBI) at 3-bar window [i-2, i-1, i]:
//        L_{i-2} > H_i and C_{i-1} < O_{i-1} and z_B(i-1) >= tau_disp
//        zone = [H_i, L_{i-2}], CE = (lower + upper) / 2, omega_ATR = (upper - lower) / ATR_14(i)
//      Causal Mitigation Lifecycle over k in [i+1 .. t]:
//        UNMITIGATED -> PARTIALLY_FILLED -> CE_TESTED (phi >= 0.5) -> INVALIDATED_FILLED.
//
// 3. Liquidity Sweep Analysis Engine:
//      Causal pools over prior L bars [t-L .. t-1] (short L=5, structural L=20):
//        BSL_t = max(H_{t-L..t-1}), SSL_t = min(L_{t-L..t-1})
//      SSL Bullish Sweep: L_t < SSL_t and C_t > SSL_t
//        delta_SSL = (SSL_t - L_t) / ATR_14(t), rho_rec = (C_t - L_t) / R_t
//      BSL Bearish Sweep: H_t > BSL_t and C_t < BSL_t
//        delta_BSL = (H_t - BSL_t) / ATR_14(t), rho_rec = (H_t - C_t) / R_t
//      Conviction Score S_sweep in [0, 1] combining breach depth, reclamation, wick dominance & RVOL.

import type { Candle } from '../../../src/types/atlas.ts';
import type { SmcMarketStructureSnapshot } from '../../../src/domain/smcStructureEngine.ts';
import {
  MCDE_EPSILON,
  buildMcdeRiskGuardianEnvelope,
  decomposeCandleSeriesCausal,
  integrateMcdeWithPurePriceAction,
  runMathematicalCandleDecomposition,
  type McdeBarInput,
  type McdeDecompositionSnapshot,
  type McdeEngineOptions,
  type McdePurePriceActionBridge,
  type McdeRiskGuardianEnvelope,
  type McdeSingleCandleDecomposition,
} from '../../../src/domain/mcdeEngine.ts';

export const MCDE_ANALYTICAL_SPEC_VERSION = '1.1.0' as const;

export interface StructuralCandleDecomposition extends McdeSingleCandleDecomposition {
  rangeMidpoint: number;
  bodyMidpoint: number;
  wickRejectionAsymmetry: number; // alpha_wick = lambda_t - upsilon_t in [-1, 1]
  conservationResidual: number; // |(B_t + U_t + W_t) - R_t| <= 1e-6
  structuralDisplacement: boolean; // z_B >= 1.15 && beta >= 0.55
}

export type FvgDirection = 'BULLISH_FVG' | 'BEARISH_FVG';

export type FvgMitigationStatus =
  | 'UNMITIGATED'
  | 'PARTIALLY_FILLED'
  | 'CE_TESTED'
  | 'INVALIDATED_FILLED';

export interface FairValueGapRecord {
  fvgId: string;
  direction: FvgDirection;
  formedAtBarIndex: number;
  impulseBarIndex: number;
  formedAtTime: string;
  lower: number;
  upper: number;
  midpointCe: number; // Consequent Encroachment = (lower + upper) / 2
  width: number;
  widthAtr: number;
  impulseBodyAtr: number;
  fillFraction: number; // phi_fill in [0, 1]
  status: FvgMitigationStatus;
  mitigatedAtBarIndex: number | null;
  distanceFromLatestCloseAtr: number;
  priceInsideZone: boolean;
}

export interface FairValueGapAnalysis {
  totalDetected: number;
  activeCount: number;
  activeBullishCount: number;
  activeBearishCount: number;
  activeBullishFvgs: FairValueGapRecord[];
  activeBearishFvgs: FairValueGapRecord[];
  allFvgs: FairValueGapRecord[];
  latestFormedFvg: FairValueGapRecord | null;
  nearestActiveBullishFvg: FairValueGapRecord | null;
  nearestActiveBearishFvg: FairValueGapRecord | null;
  nearestZoneType:
    | 'BULLISH_FVG_SUPPORT'
    | 'BEARISH_FVG_RESISTANCE'
    | 'IN_FVG_IMBALANCE'
    | 'NONE';
}

export type LiquiditySweepDirection =
  | 'SSL_BULLISH_SWEEP'
  | 'BSL_BEARISH_SWEEP'
  | 'NONE';

export interface LiquidityPoolLevels {
  shortLookbackBars: number;
  structuralLookbackBars: number;
  shortBslHigh: number | null;
  shortSslLow: number | null;
  structuralBslHigh: number | null;
  structuralSslLow: number | null;
}

export interface LiquiditySweepEvent {
  barIndex: number;
  time: string;
  direction: Exclude<LiquiditySweepDirection, 'NONE'>;
  poolScope: 'SHORT_TERM' | 'STRUCTURAL';
  poolPrice: number;
  breachPrice: number;
  closePrice: number;
  breachDepth: number;
  breachDepthAtr: number;
  reclaimFraction: number; // rho_rec in [0, 1]
  wickDominanceRatio: number; // lambda_t (SSL) or upsilon_t (BSL)
  relativeVolume: number;
  sweepScore: number; // S_sweep in [0, 1]
}

export interface LiquiditySweepAnalysis {
  pools: LiquidityPoolLevels;
  latestSweep: LiquiditySweepEvent | null;
  recentSweeps: LiquiditySweepEvent[];
  trapRiskDirection: 'BULLISH_LOWER_SWEEP' | 'BEARISH_UPPER_SWEEP' | 'NONE';
  trapRiskScore: number; // [0, 1]
  liquidityPressureBias: 'BULLISH_RECLAIM' | 'BEARISH_RECLAIM' | 'NEUTRAL';
}

export interface AnalyticalMcdeOptions extends McdeEngineOptions {
  fvgMinImpulseBodyAtr?: number;
  shortSweepLookback?: number;
  structuralSweepLookback?: number;
}

export interface AnalyticalMcdeReport {
  specVersion: typeof MCDE_ANALYTICAL_SPEC_VERSION;
  symbol: string;
  timeframe: string;
  barsAnalyzed: number;
  baseSnapshot: McdeDecompositionSnapshot;
  structuralSeries: StructuralCandleDecomposition[];
  latestStructural: StructuralCandleDecomposition;
  fvgAnalysis: FairValueGapAnalysis;
  liquiditySweepAnalysis: LiquiditySweepAnalysis;
  purePriceActionBridge: McdePurePriceActionBridge;
  riskGuardianEnvelope: McdeRiskGuardianEnvelope;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round4(v: number): number {
  return Number((Number.isFinite(v) ? v : 0).toFixed(4));
}

function round6(v: number): number {
  return Number((Number.isFinite(v) ? v : 0).toFixed(6));
}

/**
 * 1. Structural Candle Decomposition Equation Suite
 * Strictly causal over bars[0..n-1]. Guarantees R_t = B_t + U_t + W_t within 1e-6.
 */
export function computeStructuralDecomposition(
  bars: readonly Candle[] | readonly McdeBarInput[],
  options: { atrPeriod?: number; rvolPeriod?: number } = {}
): StructuralCandleDecomposition[] {
  const baseSeries = decomposeCandleSeriesCausal(bars, options);
  return baseSeries.map((bar) => {
    const conservationResidual = Math.abs(
      bar.bodyMagnitude + bar.upperWick + bar.lowerWick - bar.range
    );
    const rangeMidpoint = bar.validity.valid ? round6((bar.high + bar.low) * 0.5) : 0;
    const bodyMidpoint = bar.validity.valid ? round6((bar.open + bar.close) * 0.5) : 0;
    const wickRejectionAsymmetry = bar.validity.valid
      ? round4(clamp(bar.lowerWickRatio - bar.upperWickRatio, -1, 1))
      : 0;
    const structuralDisplacement =
      bar.validity.valid && bar.normalizedBodyAtr >= 1.15 && bar.bodyRatio >= 0.55;

    return {
      ...bar,
      rangeMidpoint,
      bodyMidpoint,
      wickRejectionAsymmetry,
      conservationResidual: round6(conservationResidual),
      structuralDisplacement,
    };
  });
}

/**
 * 2. Fair Value Gap (FVG) Causal Imbalance & Mitigation Lifecycle Engine
 * Detects 3-bar Bullish (H_{i-2} < L_i) and Bearish (L_{i-2} > H_i) imbalances
 * gated by displacement z_B(i-1) >= tau_disp, then traces causal mitigation over k in [i+1..t].
 */
export function analyzeFairValueGaps(
  series: readonly McdeSingleCandleDecomposition[],
  options: { minImpulseBodyAtr?: number } = {}
): FairValueGapAnalysis {
  const minImpulseBodyAtr = Math.max(0.25, options.minImpulseBodyAtr ?? 0.8);
  if (series.length < 3) {
    return {
      totalDetected: 0,
      activeCount: 0,
      activeBullishCount: 0,
      activeBearishCount: 0,
      activeBullishFvgs: [],
      activeBearishFvgs: [],
      allFvgs: [],
      latestFormedFvg: null,
      nearestActiveBullishFvg: null,
      nearestActiveBearishFvg: null,
      nearestZoneType: 'NONE',
    };
  }

  const latest = series[series.length - 1];
  const latestAtr = Math.max(latest.atr14, MCDE_EPSILON);
  const allFvgs: FairValueGapRecord[] = [];

  for (let i = 2; i < series.length; i++) {
    const b0 = series[i - 2];
    const b1 = series[i - 1];
    const b2 = series[i];
    if (!b0.validity.valid || !b1.validity.valid || !b2.validity.valid) continue;
    if (b1.normalizedBodyAtr < minImpulseBodyAtr) continue;

    let direction: FvgDirection | null = null;
    let lower = 0;
    let upper = 0;

    if (b0.high < b2.low && b1.directionSign > 0) {
      direction = 'BULLISH_FVG';
      lower = b0.high;
      upper = b2.low;
    } else if (b0.low > b2.high && b1.directionSign < 0) {
      direction = 'BEARISH_FVG';
      lower = b2.high;
      upper = b0.low;
    }

    if (!direction) continue;
    const width = upper - lower;
    if (width <= MCDE_EPSILON) continue;

    const midpointCe = (lower + upper) * 0.5;
    const widthAtr = width / Math.max(b2.atr14, MCDE_EPSILON);

    // Trace causal mitigation exclusively across subsequent closed bars [i+1 .. series.length - 1]
    let status: FvgMitigationStatus = 'UNMITIGATED';
    let fillFraction = 0;
    let mitigatedAtBarIndex: number | null = null;

    if (direction === 'BULLISH_FVG') {
      let minLowSince = upper;
      for (let k = i + 1; k < series.length; k++) {
        const bk = series[k];
        if (!bk.validity.valid) continue;
        if (bk.low < minLowSince) {
          minLowSince = bk.low;
        }
        const frac = clamp((upper - minLowSince) / width, 0, 1);
        if (frac > fillFraction) fillFraction = frac;
        if (bk.close < lower - MCDE_EPSILON || fillFraction >= 0.99) {
          status = 'INVALIDATED_FILLED';
          fillFraction = 1;
          mitigatedAtBarIndex = bk.barIndex;
          break;
        } else if (minLowSince <= midpointCe) {
          status = 'CE_TESTED';
          if (mitigatedAtBarIndex === null) mitigatedAtBarIndex = bk.barIndex;
        } else if (minLowSince < upper) {
          if (status === 'UNMITIGATED') status = 'PARTIALLY_FILLED';
          if (mitigatedAtBarIndex === null) mitigatedAtBarIndex = bk.barIndex;
        }
      }
    } else {
      let maxHighSince = lower;
      for (let k = i + 1; k < series.length; k++) {
        const bk = series[k];
        if (!bk.validity.valid) continue;
        if (bk.high > maxHighSince) {
          maxHighSince = bk.high;
        }
        const frac = clamp((maxHighSince - lower) / width, 0, 1);
        if (frac > fillFraction) fillFraction = frac;
        if (bk.close > upper + MCDE_EPSILON || fillFraction >= 0.99) {
          status = 'INVALIDATED_FILLED';
          fillFraction = 1;
          mitigatedAtBarIndex = bk.barIndex;
          break;
        } else if (maxHighSince >= midpointCe) {
          status = 'CE_TESTED';
          if (mitigatedAtBarIndex === null) mitigatedAtBarIndex = bk.barIndex;
        } else if (maxHighSince > lower) {
          if (status === 'UNMITIGATED') status = 'PARTIALLY_FILLED';
          if (mitigatedAtBarIndex === null) mitigatedAtBarIndex = bk.barIndex;
        }
      }
    }

    const priceInsideZone =
      latest.validity.valid && latest.close >= lower && latest.close <= upper;
    const distPrice = priceInsideZone
      ? 0
      : latest.close < lower
      ? lower - latest.close
      : latest.close - upper;
    const distanceFromLatestCloseAtr = round4(distPrice / latestAtr);

    allFvgs.push({
      fvgId: `FVG-${direction === 'BULLISH_FVG' ? 'B' : 'S'}-${b2.barIndex}`,
      direction,
      formedAtBarIndex: b2.barIndex,
      impulseBarIndex: b1.barIndex,
      formedAtTime: b2.time,
      lower: round6(lower),
      upper: round6(upper),
      midpointCe: round6(midpointCe),
      width: round6(width),
      widthAtr: round4(widthAtr),
      impulseBodyAtr: round4(b1.normalizedBodyAtr),
      fillFraction: round4(fillFraction),
      status,
      mitigatedAtBarIndex,
      distanceFromLatestCloseAtr,
      priceInsideZone,
    });
  }

  const active = allFvgs.filter((f) => f.status !== 'INVALIDATED_FILLED');
  const activeBullishFvgs = active.filter((f) => f.direction === 'BULLISH_FVG');
  const activeBearishFvgs = active.filter((f) => f.direction === 'BEARISH_FVG');

  const sortNearest = (a: FairValueGapRecord, b: FairValueGapRecord) =>
    a.distanceFromLatestCloseAtr - b.distanceFromLatestCloseAtr ||
    b.formedAtBarIndex - a.formedAtBarIndex;

  const nearestActiveBullishFvg =
    activeBullishFvgs.length > 0 ? [...activeBullishFvgs].sort(sortNearest)[0] : null;
  const nearestActiveBearishFvg =
    activeBearishFvgs.length > 0 ? [...activeBearishFvgs].sort(sortNearest)[0] : null;
  const latestFormedFvg = allFvgs.length > 0 ? allFvgs[allFvgs.length - 1] : null;

  let nearestZoneType: FairValueGapAnalysis['nearestZoneType'] = 'NONE';
  if (active.some((f) => f.priceInsideZone)) {
    nearestZoneType = 'IN_FVG_IMBALANCE';
  } else if (nearestActiveBullishFvg && nearestActiveBearishFvg) {
    nearestZoneType =
      nearestActiveBullishFvg.distanceFromLatestCloseAtr <=
      nearestActiveBearishFvg.distanceFromLatestCloseAtr
        ? 'BULLISH_FVG_SUPPORT'
        : 'BEARISH_FVG_RESISTANCE';
  } else if (nearestActiveBullishFvg) {
    nearestZoneType = 'BULLISH_FVG_SUPPORT';
  } else if (nearestActiveBearishFvg) {
    nearestZoneType = 'BEARISH_FVG_RESISTANCE';
  }

  return {
    totalDetected: allFvgs.length,
    activeCount: active.length,
    activeBullishCount: activeBullishFvgs.length,
    activeBearishCount: activeBearishFvgs.length,
    activeBullishFvgs,
    activeBearishFvgs,
    allFvgs,
    latestFormedFvg,
    nearestActiveBullishFvg,
    nearestActiveBearishFvg,
    nearestZoneType,
  };
}

/**
 * 3. Liquidity Sweep Analysis Engine
 * Identifies causal Buy-Side Liquidity (BSL) and Sell-Side Liquidity (SSL) stop-runs &
 * price reclamations across prior lookback pools [t-L .. t-1].
 */
export function analyzeLiquiditySweeps(
  series: readonly McdeSingleCandleDecomposition[],
  options: { shortLookbackBars?: number; structuralLookbackBars?: number } = {}
): LiquiditySweepAnalysis {
  const shortL = Math.max(3, Math.min(20, Math.round(options.shortLookbackBars ?? 5)));
  const structL = Math.max(shortL + 2, Math.min(60, Math.round(options.structuralLookbackBars ?? 20)));

  if (series.length === 0) {
    return {
      pools: {
        shortLookbackBars: shortL,
        structuralLookbackBars: structL,
        shortBslHigh: null,
        shortSslLow: null,
        structuralBslHigh: null,
        structuralSslLow: null,
      },
      latestSweep: null,
      recentSweeps: [],
      trapRiskDirection: 'NONE',
      trapRiskScore: 0,
      liquidityPressureBias: 'NEUTRAL',
    };
  }

  const events: LiquiditySweepEvent[] = [];

  for (let t = shortL; t < series.length; t++) {
    const bar = series[t];
    if (!bar.validity.valid || bar.validity.zeroRange) continue;
    const atr = Math.max(bar.atr14, MCDE_EPSILON);
    const range = Math.max(bar.range, MCDE_EPSILON);

    const priorShort = series.slice(t - shortL, t).filter((b) => b.validity.valid);
    if (priorShort.length < 3) continue;
    const shortBsl = Math.max(...priorShort.map((b) => b.high));
    const shortSsl = Math.min(...priorShort.map((b) => b.low));

    const hasStruct = t >= structL;
    const priorStruct = hasStruct
      ? series.slice(t - structL, t).filter((b) => b.validity.valid)
      : [];
    const structBsl =
      priorStruct.length >= structL - 2 ? Math.max(...priorStruct.map((b) => b.high)) : null;
    const structSsl =
      priorStruct.length >= structL - 2 ? Math.min(...priorStruct.map((b) => b.low)) : null;

    // Evaluate structural sweep first if breached & reclaimed, else short-term pool
    const sslTarget = structSsl !== null && bar.low < structSsl && bar.close > structSsl
      ? { scope: 'STRUCTURAL' as const, level: structSsl }
      : bar.low < shortSsl && bar.close > shortSsl
      ? { scope: 'SHORT_TERM' as const, level: shortSsl }
      : null;

    const bslTarget = structBsl !== null && bar.high > structBsl && bar.close < structBsl
      ? { scope: 'STRUCTURAL' as const, level: structBsl }
      : bar.high > shortBsl && bar.close < shortBsl
      ? { scope: 'SHORT_TERM' as const, level: shortBsl }
      : null;

    const scoreSweep = (
      breachDepthAtr: number,
      reclaimFraction: number,
      wickRatio: number,
      rvol: number,
      scope: 'SHORT_TERM' | 'STRUCTURAL'
    ): number => {
      const base =
        0.35 * clamp(breachDepthAtr / 0.8, 0, 1) +
        0.30 * clamp(reclaimFraction, 0, 1) +
        0.20 * clamp(wickRatio / 0.65, 0, 1) +
        0.15 * clamp(rvol / 1.5, 0, 1) +
        (scope === 'STRUCTURAL' ? 0.1 : 0);
      return round4(clamp(base, 0, 1));
    };

    const candidates: LiquiditySweepEvent[] = [];

    if (sslTarget && bar.lowerWickRatio >= 0.3) {
      const breachDepth = sslTarget.level - bar.low;
      const breachDepthAtr = breachDepth / atr;
      const reclaimFraction = (bar.close - bar.low) / range;
      const sweepScore = scoreSweep(
        breachDepthAtr,
        reclaimFraction,
        bar.lowerWickRatio,
        bar.relativeVolume,
        sslTarget.scope
      );
      candidates.push({
        barIndex: bar.barIndex,
        time: bar.time,
        direction: 'SSL_BULLISH_SWEEP',
        poolScope: sslTarget.scope,
        poolPrice: round6(sslTarget.level),
        breachPrice: round6(bar.low),
        closePrice: round6(bar.close),
        breachDepth: round6(breachDepth),
        breachDepthAtr: round4(breachDepthAtr),
        reclaimFraction: round4(reclaimFraction),
        wickDominanceRatio: bar.lowerWickRatio,
        relativeVolume: bar.relativeVolume,
        sweepScore,
      });
    }

    if (bslTarget && bar.upperWickRatio >= 0.3) {
      const breachDepth = bar.high - bslTarget.level;
      const breachDepthAtr = breachDepth / atr;
      const reclaimFraction = (bar.high - bar.close) / range;
      const sweepScore = scoreSweep(
        breachDepthAtr,
        reclaimFraction,
        bar.upperWickRatio,
        bar.relativeVolume,
        bslTarget.scope
      );
      candidates.push({
        barIndex: bar.barIndex,
        time: bar.time,
        direction: 'BSL_BEARISH_SWEEP',
        poolScope: bslTarget.scope,
        poolPrice: round6(bslTarget.level),
        breachPrice: round6(bar.high),
        closePrice: round6(bar.close),
        breachDepth: round6(breachDepth),
        breachDepthAtr: round4(breachDepthAtr),
        reclaimFraction: round4(reclaimFraction),
        wickDominanceRatio: bar.upperWickRatio,
        relativeVolume: bar.relativeVolume,
        sweepScore,
      });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.sweepScore - a.sweepScore);
      events.push(candidates[0]);
    }
  }

  // Latest pools prior to the final closed bar
  const n = series.length;
  const lastShortPrior = series.slice(Math.max(0, n - 1 - shortL), Math.max(0, n - 1)).filter((b) => b.validity.valid);
  const lastStructPrior = series.slice(Math.max(0, n - 1 - structL), Math.max(0, n - 1)).filter((b) => b.validity.valid);

  const pools: LiquidityPoolLevels = {
    shortLookbackBars: shortL,
    structuralLookbackBars: structL,
    shortBslHigh: lastShortPrior.length > 0 ? round6(Math.max(...lastShortPrior.map((b) => b.high))) : null,
    shortSslLow: lastShortPrior.length > 0 ? round6(Math.min(...lastShortPrior.map((b) => b.low))) : null,
    structuralBslHigh: lastStructPrior.length >= shortL ? round6(Math.max(...lastStructPrior.map((b) => b.high))) : null,
    structuralSslLow: lastStructPrior.length >= shortL ? round6(Math.min(...lastStructPrior.map((b) => b.low))) : null,
  };

  const recentSweeps = events.slice(-10);
  const latestBarIndex = series[n - 1].barIndex;
  const latestSweep =
    events.length > 0 && latestBarIndex - events[events.length - 1].barIndex <= 1
      ? events[events.length - 1]
      : null;

  let trapRiskDirection: LiquiditySweepAnalysis['trapRiskDirection'] = 'NONE';
  let trapRiskScore = 0;
  let liquidityPressureBias: LiquiditySweepAnalysis['liquidityPressureBias'] = 'NEUTRAL';

  if (latestSweep) {
    // Only treat same-bar or 1-bar-prior sweep as active trap risk
    const decay = latestSweep.barIndex === latestBarIndex ? 1.0 : 0.85;
    trapRiskScore = round4(clamp(latestSweep.sweepScore * decay, 0, 1));
    trapRiskDirection =
      latestSweep.direction === 'SSL_BULLISH_SWEEP'
        ? 'BULLISH_LOWER_SWEEP'
        : 'BEARISH_UPPER_SWEEP';
    liquidityPressureBias =
      latestSweep.direction === 'SSL_BULLISH_SWEEP'
        ? 'BULLISH_RECLAIM'
        : 'BEARISH_RECLAIM';
  }

  return {
    pools,
    latestSweep,
    recentSweeps,
    trapRiskDirection,
    trapRiskScore,
    liquidityPressureBias,
  };
}

/**
 * Complete Division 04 MCDE Analytical Pipeline:
 * Executes Structural Decomposition + Fair Value Gaps + Liquidity Sweep Analysis +
 * Pure Price Action Bridge + Enriched Risk Guardian Envelope.
 */
export function runAnalyticalMcdePipeline(
  candles: readonly Candle[] | readonly McdeBarInput[],
  options: AnalyticalMcdeOptions = {}
): AnalyticalMcdeReport {
  const symbol = options.symbol ?? 'BTC/USD';
  const timeframe = options.timeframe ?? '15M';

  const baseSnapshot = runMathematicalCandleDecomposition(candles, options);
  const structuralSeries = computeStructuralDecomposition(candles, {
    atrPeriod: options.atrPeriod,
    rvolPeriod: options.rvolPeriod,
  });
  const latestStructural = structuralSeries[structuralSeries.length - 1];

  const fvgAnalysis = analyzeFairValueGaps(structuralSeries, {
    minImpulseBodyAtr: options.fvgMinImpulseBodyAtr,
  });
  const liquiditySweepAnalysis = analyzeLiquiditySweeps(structuralSeries, {
    shortLookbackBars: options.shortSweepLookback,
    structuralLookbackBars: options.structuralSweepLookback,
  });

  const smcSnapshot: SmcMarketStructureSnapshot | null = options.smcSnapshot ?? null;
  const purePriceActionBridge = integrateMcdeWithPurePriceAction({
    latest: latestStructural,
    multiBar: baseSnapshot.multiBarContext,
    smcSnapshot,
  });

  const riskGuardianEnvelope = buildMcdeRiskGuardianEnvelope({
    symbol,
    timeframe,
    latest: latestStructural,
    minAtrStopMultiplier: options.minAtrStopMultiplier,
    recommendedAtrStopMultiplier: options.recommendedAtrStopMultiplier,
    activeBullishFvgCount: fvgAnalysis.activeBullishCount,
    activeBearishFvgCount: fvgAnalysis.activeBearishCount,
    nearestFvgZoneType: fvgAnalysis.nearestZoneType,
    sweepTrapDirection: liquiditySweepAnalysis.trapRiskDirection,
    sweepTrapScore: liquiditySweepAnalysis.trapRiskScore,
    structuralDisplacement: latestStructural.structuralDisplacement,
  });

  const enrichedBaseSnapshot: McdeDecompositionSnapshot = {
    ...baseSnapshot,
    purePriceActionBridge,
    riskGuardianEnvelope,
  };

  return {
    specVersion: MCDE_ANALYTICAL_SPEC_VERSION,
    symbol,
    timeframe,
    barsAnalyzed: structuralSeries.length,
    baseSnapshot: enrichedBaseSnapshot,
    structuralSeries,
    latestStructural,
    fvgAnalysis,
    liquiditySweepAnalysis,
    purePriceActionBridge,
    riskGuardianEnvelope,
  };
}
