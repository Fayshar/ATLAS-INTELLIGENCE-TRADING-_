// Pure Domain Layer — ATLAS Mathematical Candle Decomposition Engine (MCDE v1.0.0)
// Zero I/O, Zero process.env, Zero framework/Node imports.
// Strictly causal over closed candles bars[0..t] (zero future look-ahead).

import type { Candle } from '../types/atlas.ts';
import { sha256Hex } from './auditChain.ts';
import { canonicalJsonStringify } from './contracts.ts';
import type { SmcMarketStructureSnapshot } from './smcStructureEngine.ts';

export const MCDE_SCHEMA_VERSION = '1.0.0' as const;
export const MCDE_EPSILON = 1e-9;

export type McdeCandleArchetype =
  | 'BULL_MARUBOZU'
  | 'BEAR_MARUBOZU'
  | 'BULL_HAMMER_REJECTION'
  | 'BEAR_SHOOTING_STAR'
  | 'DOJI_INDECISION'
  | 'SPINNING_TOP'
  | 'HIGH_WAVE_ABSORPTION'
  | 'BULL_EXPANSION'
  | 'BEAR_EXPANSION'
  | 'NEUTRAL_BALANCED'
  | 'DEGENERATE_INVALID';

export type McdeDirectionalState =
  | 'STRONG_BULLISH_IMPULSE'
  | 'BULLISH_CONTROL'
  | 'BALANCED_EQUILIBRIUM'
  | 'BEARISH_CONTROL'
  | 'STRONG_BEARISH_IMPULSE'
  | 'ABSORPTION_REVERSAL_RISK'
  | 'DEGENERATE_QUARANTINE';

export interface McdeBarInput {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  observedAtIso?: string;
}

export interface McdeOhlcvValidity {
  valid: boolean;
  zeroRange: boolean;
  reasons: string[];
}

export interface McdeSingleCandleDecomposition {
  barIndex: number;
  time: string;
  validity: McdeOhlcvValidity;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  // Geometric Decomposition (Conservation: bodyMagnitude + upperWick + lowerWick === range)
  range: number;
  signedBody: number;
  bodyMagnitude: number;
  upperWick: number;
  lowerWick: number;
  // Normalized Ratios in [0, 1] and CLV in [-1, 1]
  bodyRatio: number; // beta_t = B_t / R_t
  upperWickRatio: number; // upsilon_t = U_t / R_t
  lowerWickRatio: number; // lambda_t = W_t / R_t
  closeLocationValue: number; // CLV_t = ((C - L) - (H - C)) / R_t in [-1, 1]
  directionSign: -1 | 0 | 1;
  // Volatility & Microstructure Normalization
  trueRange: number;
  atr14: number;
  gapRatio: number; // |O_t - C_{t-1}| / TR_t
  normalizedRangeAtr: number; // z_R(t) = R_t / ATR14
  normalizedBodyAtr: number; // z_B(t) = B_t / ATR14
  relativeVolume: number; // RVOL_t = V_t / SMA_20(V)
  effortVsResult: number; // EVR_t = z_B(t) / (RVOL_t + eps)
  signedVolumeDeltaProxy: number; // V_t * CLV_t
  absorptionScore: number; // A_t in [0, 1]
  exhaustionScore: number; // E_t in [0, 1]
  archetype: McdeCandleArchetype;
  directionalPressure: number; // [-1, +1]
}

export interface McdeMultiBarContext {
  windowBars: number;
  impulseContinuationScore: number; // [-1, +1] weighted causal 3-bar decay
  compressionRatio: number; // R_t / max(R_{t-5..t})
  insideBarCompression: boolean;
  engulfingSignal: 'BULLISH_ENGULFING' | 'BEARISH_ENGULFING' | 'NONE';
  imbalanceFvgDetected: 'BULLISH_FVG' | 'BEARISH_FVG' | 'NONE';
  imbalanceZone: { lower: number; upper: number; widthAtr: number } | null;
  sweepWickRejection: 'BULLISH_LOWER_SWEEP' | 'BEARISH_UPPER_SWEEP' | 'NONE';
  cumulativeDelta3Bar: number;
  cumulativeDelta10Bar: number;
}

export interface McdePurePriceActionBridge {
  alignedWithSmcBias: boolean;
  smcStructuralBias: SmcMarketStructureSnapshot['structuralBias'] | 'UNLINKED';
  priceActionConfluenceScore: number; // [0, 1]
  twoCloseConfirmationCompatible: boolean;
  rejectionBlockConfirmedByWick: boolean;
  displacementConfirmedByMcde: boolean;
  compositeDirection: 'BUY' | 'SELL' | 'ABSTAIN';
  rationale: string;
}

export interface McdeRiskGuardianEnvelope {
  schemaVersion: typeof MCDE_SCHEMA_VERSION;
  symbol: string;
  timeframe: string;
  dataIntegrityPassed: boolean;
  quarantineReasons: string[];
  atr14: number;
  minAtrStopMultiplier: number; // 1.2x ATR minimum protective distance
  recommendedAtrStopMultiplier: number; // 1.5x ATR standard Risk Guardian distance
  minAtrStopDistance: number;
  recommendedLongStopPrice: number;
  recommendedShortStopPrice: number;
  recommendedLongTargetPrice: number;
  recommendedShortTargetPrice: number;
  exhaustionVetoActive: boolean;
  exhaustionVetoReason: string | null;
  absorptionReversalAlert: boolean;
  volatilityExpansionRatio: number;
  maxAllowedSpreadPlusSlippageForCr010: number; // 0.10 * recommendedAtrStopDistance
  activeBullishFvgCount?: number;
  activeBearishFvgCount?: number;
  nearestFvgZoneType?: 'BULLISH_FVG_SUPPORT' | 'BEARISH_FVG_RESISTANCE' | 'IN_FVG_IMBALANCE' | 'NONE';
  sweepTrapDirection?: 'BULLISH_LOWER_SWEEP' | 'BEARISH_UPPER_SWEEP' | 'NONE';
  sweepTrapScore?: number;
  structuralDisplacement?: boolean;
  snapshotHash: string;
}

export interface McdeDecompositionSnapshot {
  schemaVersion: typeof MCDE_SCHEMA_VERSION;
  symbol: string;
  timeframe: string;
  barsAnalyzed: number;
  causalEndBarIndex: number;
  causalEndTime: string;
  latestCandle: McdeSingleCandleDecomposition;
  recentSeries: McdeSingleCandleDecomposition[];
  multiBarContext: McdeMultiBarContext;
  directionalState: McdeDirectionalState;
  netPressure: number; // [-1, +1]
  compositeConfidence: number; // [0, 1] heuristic quality (requires external calibration gate)
  purePriceActionBridge: McdePurePriceActionBridge;
  riskGuardianEnvelope: McdeRiskGuardianEnvelope;
  snapshotHash: string;
}

export interface McdeEngineOptions {
  symbol?: string;
  timeframe?: string;
  atrPeriod?: number;
  rvolPeriod?: number;
  minAtrStopMultiplier?: number;
  recommendedAtrStopMultiplier?: number;
  smcSnapshot?: SmcMarketStructureSnapshot | null;
  seriesWindow?: number;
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

export function validateOhlcvBar(bar: McdeBarInput): McdeOhlcvValidity {
  const reasons: string[] = [];
  if (
    !Number.isFinite(bar.open) ||
    !Number.isFinite(bar.high) ||
    !Number.isFinite(bar.low) ||
    !Number.isFinite(bar.close)
  ) {
    reasons.push('NON_FINITE_OHLC');
  }
  if (bar.open <= 0 || bar.high <= 0 || bar.low <= 0 || bar.close <= 0) {
    reasons.push('NON_POSITIVE_PRICE');
  }
  if (!Number.isFinite(bar.volume) || bar.volume < 0) {
    reasons.push('INVALID_VOLUME');
  }
  if (bar.high < Math.max(bar.open, bar.close) - MCDE_EPSILON) {
    reasons.push('HIGH_BELOW_BODY');
  }
  if (bar.low > Math.min(bar.open, bar.close) + MCDE_EPSILON) {
    reasons.push('LOW_ABOVE_BODY');
  }
  if (bar.high < bar.low) {
    reasons.push('INVERTED_HIGH_LOW');
  }
  const zeroRange = Number.isFinite(bar.high) && Number.isFinite(bar.low) && bar.high - bar.low <= MCDE_EPSILON;
  return {
    valid: reasons.length === 0,
    zeroRange,
    reasons,
  };
}

function classifyArchetype(params: {
  valid: boolean;
  zeroRange: boolean;
  directionSign: -1 | 0 | 1;
  bodyRatio: number;
  upperWickRatio: number;
  lowerWickRatio: number;
  normalizedRangeAtr: number;
  absorptionScore: number;
}): McdeCandleArchetype {
  if (!params.valid) return 'DEGENERATE_INVALID';
  if (params.zeroRange) return 'DOJI_INDECISION';
  if (params.bodyRatio >= 0.8 && params.upperWickRatio <= 0.1 && params.lowerWickRatio <= 0.1) {
    return params.directionSign >= 0 ? 'BULL_MARUBOZU' : 'BEAR_MARUBOZU';
  }
  if (params.lowerWickRatio >= 0.6 && params.upperWickRatio <= 0.15 && params.bodyRatio <= 0.35) {
    return 'BULL_HAMMER_REJECTION';
  }
  if (params.upperWickRatio >= 0.6 && params.lowerWickRatio <= 0.15 && params.bodyRatio <= 0.35) {
    return 'BEAR_SHOOTING_STAR';
  }
  if (params.absorptionScore >= 0.55) {
    return 'HIGH_WAVE_ABSORPTION';
  }
  if (params.bodyRatio <= 0.1) {
    return 'DOJI_INDECISION';
  }
  if (params.bodyRatio >= 0.55 && params.normalizedRangeAtr >= 1.15) {
    return params.directionSign >= 0 ? 'BULL_EXPANSION' : 'BEAR_EXPANSION';
  }
  if (params.bodyRatio <= 0.28) {
    return 'SPINNING_TOP';
  }
  return 'NEUTRAL_BALANCED';
}

/**
 * Strictly causal decomposition over bars[0..t].
 * Every value at index t depends exclusively on bars[0..t].
 */
export function decomposeCandleSeriesCausal(
  bars: readonly McdeBarInput[],
  options: { atrPeriod?: number; rvolPeriod?: number } = {}
): McdeSingleCandleDecomposition[] {
  if (bars.length === 0) return [];
  const atrPeriod = Math.max(2, Math.min(50, Math.round(options.atrPeriod ?? 14)));
  const rvolPeriod = Math.max(2, Math.min(60, Math.round(options.rvolPeriod ?? 20)));

  const trueRanges: number[] = [];
  const results: McdeSingleCandleDecomposition[] = [];
  let rmaAtr = 0;

  for (let t = 0; t < bars.length; t++) {
    const raw = bars[t];
    const validity = validateOhlcvBar(raw);
    const prev = t > 0 ? bars[t - 1] : null;
    const prevValid = prev ? validateOhlcvBar(prev).valid : false;

    const o = Number.isFinite(raw.open) ? raw.open : 0;
    const h = Number.isFinite(raw.high) ? raw.high : 0;
    const l = Number.isFinite(raw.low) ? raw.low : 0;
    const c = Number.isFinite(raw.close) ? raw.close : 0;
    const v = Number.isFinite(raw.volume) && raw.volume >= 0 ? raw.volume : 0;

    // Exact geometric partition: bodyMagnitude + upperWick + lowerWick === range
    const rawRange = Math.max(0, h - l);
    const signedBody = c - o;
    const bodyMagnitude = Math.abs(signedBody);
    const bodyTop = Math.max(o, c);
    const bodyBottom = Math.min(o, c);
    const upperWick = Math.max(0, h - bodyTop);
    const lowerWick = Math.max(0, bodyBottom - l);

    // True Range & Causal Wilder RMA ATR_14
    const tr =
      t > 0 && prev && prevValid && validity.valid
        ? Math.max(rawRange, Math.abs(h - prev.close), Math.abs(l - prev.close))
        : rawRange;
    trueRanges.push(tr);

    if (t === 0) {
      rmaAtr = Math.max(MCDE_EPSILON, tr);
    } else if (t < atrPeriod) {
      const slice = trueRanges.slice(0, t + 1);
      rmaAtr = Math.max(MCDE_EPSILON, slice.reduce((s, x) => s + x, 0) / slice.length);
    } else {
      rmaAtr = Math.max(MCDE_EPSILON, (rmaAtr * (atrPeriod - 1) + tr) / atrPeriod);
    }

    const safeRange = Math.max(rawRange, MCDE_EPSILON);
    const bodyRatio = validity.zeroRange || !validity.valid ? 0 : clamp(bodyMagnitude / safeRange, 0, 1);
    const upperWickRatio = validity.zeroRange || !validity.valid ? 0 : clamp(upperWick / safeRange, 0, 1);
    const lowerWickRatio = validity.zeroRange || !validity.valid ? 0 : clamp(lowerWick / safeRange, 0, 1);

    const clvRaw = validity.zeroRange || !validity.valid ? 0 : (c - l - (h - c)) / safeRange;
    const closeLocationValue = clamp(clvRaw, -1, 1);

    const directionSign: -1 | 0 | 1 =
      !validity.valid || Math.abs(signedBody) <= MCDE_EPSILON
        ? 0
        : signedBody > 0
        ? 1
        : -1;

    const gapRatio =
      t > 0 && prev && prevValid && validity.valid && tr > MCDE_EPSILON
        ? clamp(Math.abs(o - prev.close) / tr, 0, 1)
        : 0;

    const normalizedRangeAtr = validity.valid ? rawRange / rmaAtr : 0;
    const normalizedBodyAtr = validity.valid ? bodyMagnitude / rmaAtr : 0;

    // Causal RVOL strictly over prior [max(0, t - rvolPeriod) .. t - 1] (or including t if t===0)
    const volStart = Math.max(0, t - rvolPeriod);
    const priorVolSlice: number[] = [];
    for (let k = volStart; k < t; k++) {
      const vk = bars[k].volume;
      if (Number.isFinite(vk) && vk >= 0) priorVolSlice.push(vk);
    }
    const baselineVol =
      priorVolSlice.length > 0
        ? priorVolSlice.reduce((s, x) => s + x, 0) / priorVolSlice.length
        : Math.max(v, 1);
    const relativeVolume = baselineVol > MCDE_EPSILON ? v / baselineVol : v > 0 ? 1 : 0;

    // Wyckoff Effort-vs-Result: EVR = z_B / (RVOL + 0.1)
    const effortVsResult = normalizedBodyAtr / (relativeVolume + 0.1);
    const signedVolumeDeltaProxy = v * closeLocationValue;

    // Absorption score: high volume + prominent opposing wicks + small body
    const wickSum = upperWickRatio + lowerWickRatio;
    const volFactor = clamp((relativeVolume - 1.0) / 1.5, 0, 1);
    const absorptionScore = validity.valid
      ? clamp(wickSum * (0.5 + 0.5 * volFactor) - bodyRatio * 0.5, 0, 1)
      : 0;

    // Exhaustion score: climactic range (> 1.8x ATR) + climactic volume (> 1.8x) or strong wick rejection
    const rangeClimax = clamp((normalizedRangeAtr - 1.6) / 1.4, 0, 1);
    const volClimax = clamp((relativeVolume - 1.5) / 1.5, 0, 1);
    const wickRejClimax = clamp(Math.max(upperWickRatio, lowerWickRatio) - 0.4, 0, 0.6) / 0.6;
    const exhaustionScore = validity.valid
      ? clamp(0.45 * rangeClimax + 0.35 * volClimax + 0.2 * wickRejClimax, 0, 1)
      : 0;

    const archetype = classifyArchetype({
      valid: validity.valid,
      zeroRange: validity.zeroRange,
      directionSign,
      bodyRatio,
      upperWickRatio,
      lowerWickRatio,
      normalizedRangeAtr,
      absorptionScore,
    });

    // Net candle directional pressure in [-1, 1]
    // Combines signed CLV (close control), signed body dominance, and wick rejection asymmetry
    const bodyVector = directionSign * bodyRatio;
    const wickAsymmetry = lowerWickRatio - upperWickRatio; // long lower wick = bullish rejection
    const volWeight = clamp(0.75 + 0.25 * Math.min(relativeVolume, 2), 0.75, 1.25);
    const directionalPressure = validity.valid
      ? clamp((0.5 * closeLocationValue + 0.35 * bodyVector + 0.15 * wickAsymmetry) * volWeight, -1, 1)
      : 0;

    results.push({
      barIndex: t,
      time: raw.time,
      validity,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v,
      range: round6(rawRange),
      signedBody: round6(signedBody),
      bodyMagnitude: round6(bodyMagnitude),
      upperWick: round6(upperWick),
      lowerWick: round6(lowerWick),
      bodyRatio: round4(bodyRatio),
      upperWickRatio: round4(upperWickRatio),
      lowerWickRatio: round4(lowerWickRatio),
      closeLocationValue: round4(closeLocationValue),
      directionSign,
      trueRange: round6(tr),
      atr14: round6(rmaAtr),
      gapRatio: round4(gapRatio),
      normalizedRangeAtr: round4(normalizedRangeAtr),
      normalizedBodyAtr: round4(normalizedBodyAtr),
      relativeVolume: round4(relativeVolume),
      effortVsResult: round4(effortVsResult),
      signedVolumeDeltaProxy: round4(signedVolumeDeltaProxy),
      absorptionScore: round4(absorptionScore),
      exhaustionScore: round4(exhaustionScore),
      archetype,
      directionalPressure: round4(directionalPressure),
    });
  }

  return results;
}

function buildMultiBarContext(series: readonly McdeSingleCandleDecomposition[]): McdeMultiBarContext {
  const n = series.length;
  const latest = series[n - 1];
  const prev = n >= 2 ? series[n - 2] : null;
  const prev2 = n >= 3 ? series[n - 3] : null;

  // Exponential decay weighted 3-bar impulse continuation score
  const weights = [0.55, 0.3, 0.15];
  let weightedSum = 0;
  let weightNorm = 0;
  for (let k = 0; k < 3 && n - 1 - k >= 0; k++) {
    weightedSum += series[n - 1 - k].directionalPressure * weights[k];
    weightNorm += weights[k];
  }
  const impulseContinuationScore = weightNorm > 0 ? clamp(weightedSum / weightNorm, -1, 1) : 0;

  // Compression ratio over last 6 bars
  const lookback6 = series.slice(Math.max(0, n - 6));
  const maxRange6 = Math.max(MCDE_EPSILON, ...lookback6.map((b) => b.range));
  const compressionRatio = clamp(latest.range / maxRange6, 0, 1);

  const insideBarCompression =
    prev !== null &&
    latest.validity.valid &&
    prev.validity.valid &&
    latest.high <= prev.high &&
    latest.low >= prev.low;

  let engulfingSignal: McdeMultiBarContext['engulfingSignal'] = 'NONE';
  if (prev && latest.validity.valid && prev.validity.valid) {
    const latestBottom = Math.min(latest.open, latest.close);
    const latestTop = Math.max(latest.open, latest.close);
    const prevBottom = Math.min(prev.open, prev.close);
    const prevTop = Math.max(prev.open, prev.close);
    if (
      latest.directionSign > 0 &&
      prev.directionSign < 0 &&
      latestBottom <= prevBottom &&
      latestTop >= prevTop &&
      latest.bodyMagnitude > prev.bodyMagnitude
    ) {
      engulfingSignal = 'BULLISH_ENGULFING';
    } else if (
      latest.directionSign < 0 &&
      prev.directionSign > 0 &&
      latestBottom <= prevBottom &&
      latestTop >= prevTop &&
      latest.bodyMagnitude > prev.bodyMagnitude
    ) {
      engulfingSignal = 'BEARISH_ENGULFING';
    }
  }

  // Causal 3-bar Fair Value Gap (Imbalance) evaluated at bar t using bars [t-2, t-1, t]
  let imbalanceFvgDetected: McdeMultiBarContext['imbalanceFvgDetected'] = 'NONE';
  let imbalanceZone: McdeMultiBarContext['imbalanceZone'] = null;
  if (prev && prev2 && latest.validity.valid && prev2.validity.valid && prev.normalizedBodyAtr >= 0.8) {
    if (prev2.high < latest.low && prev.directionSign > 0) {
      const width = latest.low - prev2.high;
      imbalanceFvgDetected = 'BULLISH_FVG';
      imbalanceZone = {
        lower: round6(prev2.high),
        upper: round6(latest.low),
        widthAtr: round4(width / Math.max(latest.atr14, MCDE_EPSILON)),
      };
    } else if (prev2.low > latest.high && prev.directionSign < 0) {
      const width = prev2.low - latest.high;
      imbalanceFvgDetected = 'BEARISH_FVG';
      imbalanceZone = {
        lower: round6(latest.high),
        upper: round6(prev2.low),
        widthAtr: round4(width / Math.max(latest.atr14, MCDE_EPSILON)),
      };
    }
  }

  // Causal sweep wick rejection: pierces prior 5-bar extreme but closes back inside
  let sweepWickRejection: McdeMultiBarContext['sweepWickRejection'] = 'NONE';
  if (n >= 6 && latest.validity.valid) {
    const prior5 = series.slice(n - 6, n - 1);
    const prior5Low = Math.min(...prior5.map((b) => b.low));
    const prior5High = Math.max(...prior5.map((b) => b.high));
    if (latest.low < prior5Low && latest.close > prior5Low && latest.lowerWickRatio >= 0.4) {
      sweepWickRejection = 'BULLISH_LOWER_SWEEP';
    } else if (latest.high > prior5High && latest.close < prior5High && latest.upperWickRatio >= 0.4) {
      sweepWickRejection = 'BEARISH_UPPER_SWEEP';
    }
  }

  const cumulativeDelta3Bar = series
    .slice(Math.max(0, n - 3))
    .reduce((s, b) => s + b.signedVolumeDeltaProxy, 0);
  const cumulativeDelta10Bar = series
    .slice(Math.max(0, n - 10))
    .reduce((s, b) => s + b.signedVolumeDeltaProxy, 0);

  return {
    windowBars: n,
    impulseContinuationScore: round4(impulseContinuationScore),
    compressionRatio: round4(compressionRatio),
    insideBarCompression,
    engulfingSignal,
    imbalanceFvgDetected,
    imbalanceZone,
    sweepWickRejection,
    cumulativeDelta3Bar: round4(cumulativeDelta3Bar),
    cumulativeDelta10Bar: round4(cumulativeDelta10Bar),
  };
}

export function integrateMcdeWithPurePriceAction(params: {
  latest: McdeSingleCandleDecomposition;
  multiBar: McdeMultiBarContext;
  smcSnapshot?: SmcMarketStructureSnapshot | null;
}): McdePurePriceActionBridge {
  const { latest, multiBar, smcSnapshot } = params;
  if (!latest.validity.valid) {
    return {
      alignedWithSmcBias: false,
      smcStructuralBias: smcSnapshot?.structuralBias ?? 'UNLINKED',
      priceActionConfluenceScore: 0,
      twoCloseConfirmationCompatible: false,
      rejectionBlockConfirmedByWick: false,
      displacementConfirmedByMcde: false,
      compositeDirection: 'ABSTAIN',
      rationale: 'Degenerate OHLCV bar quarantined; Pure Price Action synthesis abstained.',
    };
  }

  const mcdeBull = multiBar.impulseContinuationScore >= 0.25;
  const mcdeBear = multiBar.impulseContinuationScore <= -0.25;
  const displacementConfirmedByMcde =
    latest.normalizedBodyAtr >= 1.15 && latest.bodyRatio >= 0.55;
  const rejectionBlockConfirmedByWick =
    multiBar.sweepWickRejection !== 'NONE' ||
    latest.archetype === 'BULL_HAMMER_REJECTION' ||
    latest.archetype === 'BEAR_SHOOTING_STAR';

  const smcBias = smcSnapshot?.structuralBias ?? 'UNLINKED';
  const smcBull = smcBias === 'BULLISH';
  const smcBear = smcBias === 'BEARISH';

  const alignedWithSmcBias =
    smcBias === 'UNLINKED' ||
    (smcBull && multiBar.impulseContinuationScore > 0) ||
    (smcBear && multiBar.impulseContinuationScore < 0);

  const twoCloseOk =
    !smcSnapshot ||
    smcSnapshot.twoCloseBreakouts.length === 0 ||
    smcSnapshot.twoCloseBreakouts.every((b) => b.status !== 'TRAP_STOP_RUN');

  let score = Math.abs(multiBar.impulseContinuationScore) * 0.45;
  if (displacementConfirmedByMcde) score += 0.2;
  if (rejectionBlockConfirmedByWick) score += 0.15;
  if (multiBar.imbalanceFvgDetected !== 'NONE' || multiBar.engulfingSignal !== 'NONE') score += 0.1;
  if (alignedWithSmcBias && smcBias !== 'UNLINKED') score += 0.15;
  if (!twoCloseOk) score -= 0.25;
  score = clamp(score, 0, 1);

  let compositeDirection: McdePurePriceActionBridge['compositeDirection'] = 'ABSTAIN';
  if (twoCloseOk && alignedWithSmcBias && score >= 0.35) {
    if (mcdeBull && !smcBear) compositeDirection = 'BUY';
    else if (mcdeBear && !smcBull) compositeDirection = 'SELL';
  }

  return {
    alignedWithSmcBias,
    smcStructuralBias: smcBias,
    priceActionConfluenceScore: round4(score),
    twoCloseConfirmationCompatible: twoCloseOk,
    rejectionBlockConfirmedByWick,
    displacementConfirmedByMcde,
    compositeDirection,
    rationale: `MCDE impulse=${multiBar.impulseContinuationScore.toFixed(2)} (${latest.archetype}) · SMC=${smcBias} · twoCloseSafe=${twoCloseOk} · confluence=${score.toFixed(2)}.`,
  };
}

export function buildMcdeRiskGuardianEnvelope(params: {
  symbol: string;
  timeframe: string;
  latest: McdeSingleCandleDecomposition;
  minAtrStopMultiplier?: number;
  recommendedAtrStopMultiplier?: number;
  activeBullishFvgCount?: number;
  activeBearishFvgCount?: number;
  nearestFvgZoneType?: McdeRiskGuardianEnvelope['nearestFvgZoneType'];
  sweepTrapDirection?: McdeRiskGuardianEnvelope['sweepTrapDirection'];
  sweepTrapScore?: number;
  structuralDisplacement?: boolean;
}): McdeRiskGuardianEnvelope {
  const minMult = Math.max(0.8, params.minAtrStopMultiplier ?? 1.2);
  const recMult = Math.max(minMult, params.recommendedAtrStopMultiplier ?? 1.5);
  const { latest } = params;
  const atr = Math.max(MCDE_EPSILON, latest.atr14);

  const minAtrStopDistance = round6(atr * minMult);
  const recAtrStopDistance = round6(atr * recMult);

  const quarantineReasons: string[] = [...latest.validity.reasons];
  if (latest.validity.zeroRange) quarantineReasons.push('ZERO_RANGE_BAR');
  const dataIntegrityPassed = latest.validity.valid && !latest.validity.zeroRange;

  // Veto trading *with* a climactic exhaustion candle when opposing absorption/wick rejection fires
  const exhaustionVetoActive =
    latest.exhaustionScore >= 0.85 &&
    latest.absorptionScore >= 0.45;
  const exhaustionVetoReason = exhaustionVetoActive
    ? `Climactic exhaustion (${latest.exhaustionScore.toFixed(2)}) + absorption (${latest.absorptionScore.toFixed(2)}) detected on ${latest.archetype}`
    : null;

  const volatilityExpansionRatio = round4(latest.normalizedRangeAtr);
  const maxAllowedSpreadPlusSlippageForCr010 = round6(0.1 * recAtrStopDistance);
  const activeBullishFvgCount = params.activeBullishFvgCount ?? 0;
  const activeBearishFvgCount = params.activeBearishFvgCount ?? 0;
  const nearestFvgZoneType = params.nearestFvgZoneType ?? 'NONE';
  const sweepTrapDirection = params.sweepTrapDirection ?? 'NONE';
  const sweepTrapScore = round4(params.sweepTrapScore ?? 0);
  const structuralDisplacement =
    params.structuralDisplacement ??
    (latest.normalizedBodyAtr >= 1.15 && latest.bodyRatio >= 0.55);

  const payloadForHash = {
    symbol: params.symbol,
    timeframe: params.timeframe,
    time: latest.time,
    dataIntegrityPassed,
    atr,
    minAtrStopDistance,
    recAtrStopDistance,
    exhaustionVetoActive,
    activeBullishFvgCount,
    activeBearishFvgCount,
    nearestFvgZoneType,
    sweepTrapDirection,
    sweepTrapScore,
    structuralDisplacement,
  };

  return {
    schemaVersion: MCDE_SCHEMA_VERSION,
    symbol: params.symbol,
    timeframe: params.timeframe,
    dataIntegrityPassed,
    quarantineReasons,
    atr14: round6(atr),
    minAtrStopMultiplier: minMult,
    recommendedAtrStopMultiplier: recMult,
    minAtrStopDistance,
    recommendedLongStopPrice: round6(Math.max(MCDE_EPSILON, latest.close - recAtrStopDistance)),
    recommendedShortStopPrice: round6(latest.close + recAtrStopDistance),
    recommendedLongTargetPrice: round6(latest.close + 2.0 * recAtrStopDistance),
    recommendedShortTargetPrice: round6(Math.max(MCDE_EPSILON, latest.close - 2.0 * recAtrStopDistance)),
    exhaustionVetoActive,
    exhaustionVetoReason,
    absorptionReversalAlert: latest.absorptionScore >= 0.55,
    volatilityExpansionRatio,
    maxAllowedSpreadPlusSlippageForCr010,
    activeBullishFvgCount,
    activeBearishFvgCount,
    nearestFvgZoneType,
    sweepTrapDirection,
    sweepTrapScore,
    structuralDisplacement,
    snapshotHash: sha256Hex(canonicalJsonStringify(payloadForHash)),
  };
}

/**
 * Primary Entrypoint: ATLAS Mathematical Candle Decomposition Engine (MCDE v1.0.0)
 * Evaluates full causal candle decomposition, multi-bar structure, Pure Price Action bridge,
 * and Risk Guardian pre-authorization envelope over bars[0..n-1].
 */
export function runMathematicalCandleDecomposition(
  candles: readonly Candle[] | readonly McdeBarInput[],
  options: McdeEngineOptions = {}
): McdeDecompositionSnapshot {
  const symbol = options.symbol ?? 'BTC/USD';
  const timeframe = options.timeframe ?? '1H';
  const seriesWindow = Math.max(1, Math.min(100, Math.round(options.seriesWindow ?? 24)));

  if (candles.length === 0) {
    throw new Error('MCDE_EMPTY_INPUT: At least 1 OHLCV candle bar is required.');
  }

  const series = decomposeCandleSeriesCausal(candles, {
    atrPeriod: options.atrPeriod,
    rvolPeriod: options.rvolPeriod,
  });
  const latestCandle = series[series.length - 1];
  const multiBarContext = buildMultiBarContext(series);
  const purePriceActionBridge = integrateMcdeWithPurePriceAction({
    latest: latestCandle,
    multiBar: multiBarContext,
    smcSnapshot: options.smcSnapshot ?? null,
  });
  const riskGuardianEnvelope = buildMcdeRiskGuardianEnvelope({
    symbol,
    timeframe,
    latest: latestCandle,
    minAtrStopMultiplier: options.minAtrStopMultiplier,
    recommendedAtrStopMultiplier: options.recommendedAtrStopMultiplier,
  });

  const netPressure = round4(
    clamp(
      0.55 * latestCandle.directionalPressure + 0.45 * multiBarContext.impulseContinuationScore,
      -1,
      1
    )
  );

  let directionalState: McdeDirectionalState = 'BALANCED_EQUILIBRIUM';
  if (!latestCandle.validity.valid) {
    directionalState = 'DEGENERATE_QUARANTINE';
  } else if (riskGuardianEnvelope.exhaustionVetoActive) {
    directionalState = 'ABSORPTION_REVERSAL_RISK';
  } else if (netPressure >= 0.6) {
    directionalState = 'STRONG_BULLISH_IMPULSE';
  } else if (netPressure >= 0.2) {
    directionalState = 'BULLISH_CONTROL';
  } else if (netPressure <= -0.6) {
    directionalState = 'STRONG_BEARISH_IMPULSE';
  } else if (netPressure <= -0.2) {
    directionalState = 'BEARISH_CONTROL';
  }

  const compositeConfidence = round4(
    latestCandle.validity.valid
      ? clamp(
          0.5 * Math.abs(netPressure) + 0.5 * purePriceActionBridge.priceActionConfluenceScore,
          0,
          1
        )
      : 0
  );

  const snapshotPayload = {
    schemaVersion: MCDE_SCHEMA_VERSION,
    symbol,
    timeframe,
    barsAnalyzed: series.length,
    causalEndBarIndex: latestCandle.barIndex,
    causalEndTime: latestCandle.time,
    directionalState,
    netPressure,
    riskHash: riskGuardianEnvelope.snapshotHash,
  };

  return {
    schemaVersion: MCDE_SCHEMA_VERSION,
    symbol,
    timeframe,
    barsAnalyzed: series.length,
    causalEndBarIndex: latestCandle.barIndex,
    causalEndTime: latestCandle.time,
    latestCandle,
    recentSeries: series.slice(-seriesWindow),
    multiBarContext,
    directionalState,
    netPressure,
    compositeConfidence,
    purePriceActionBridge,
    riskGuardianEnvelope,
    snapshotHash: sha256Hex(canonicalJsonStringify(snapshotPayload)),
  };
}

export function computeSessionVwapAndProvenance(
  bars: Array<{ high: number; low: number; close: number; volume: number }>,
  provenance: 'EXCHANGE_REPORTED' | 'TICK_VOLUME' | 'ESTIMATED' | 'UNAVAILABLE' = 'TICK_VOLUME'
): {
  vwapSession: number | null;
  cumulativeVolume: number;
  volumeProvenance: 'EXCHANGE_REPORTED' | 'TICK_VOLUME' | 'ESTIMATED' | 'UNAVAILABLE';
} {
  if (provenance === 'UNAVAILABLE' || bars.length === 0) {
    return { vwapSession: null, cumulativeVolume: 0, volumeProvenance: 'UNAVAILABLE' };
  }
  let pvSum = 0;
  let volSum = 0;
  for (const bar of bars) {
    const v = Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : 0;
    const tp = (bar.high + bar.low + bar.close) / 3;
    if (v > 0 && Number.isFinite(tp)) {
      pvSum += tp * v;
      volSum += v;
    }
  }
  if (volSum <= 1e-12) {
    return { vwapSession: null, cumulativeVolume: 0, volumeProvenance: 'UNAVAILABLE' };
  }
  return {
    vwapSession: Number((pvSum / volSum).toFixed(6)),
    cumulativeVolume: Number(volSum.toFixed(4)),
    volumeProvenance: provenance,
  };
}

