// Pure Domain Layer — Institutional Candle Anatomy, Visual Modes & Overlay Engine
// Zero I/O, Zero process.env, Zero React/Node imports.
// Reuses MCDE v1.1.0 (strictly causal over closed bars) to enrich candlesticks with
// structural roles, Heikin-Ashi transforms, EMA/VWAP overlays, FVG zones, and liquidity sweeps.

import type { Candle } from '../types/atlas.ts';
import {
  runAnalyticalMcdePipeline,
  type FairValueGapRecord,
  type LiquidityPoolLevels,
  type LiquiditySweepEvent,
} from '../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';

export type CandleStyleMode = 'STANDARD' | 'HOLLOW' | 'HEIKIN_ASHI';

export type CandlePurposeColorMode = 'DIRECTION' | 'CONVICTION' | 'FLOW_REJECTION';

export type CandleStructuralRole =
  | 'DISPLACEMENT_BULL'
  | 'DISPLACEMENT_BEAR'
  | 'LIQUIDITY_SWEEP_SSL'
  | 'LIQUIDITY_SWEEP_BSL'
  | 'REJECTION_PIN_BULL'
  | 'REJECTION_PIN_BEAR'
  | 'EXHAUSTION_DOJI'
  | 'STANDARD';

export interface AnalyzedCandleBar {
  index: number;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  // Display OHLC (equals raw OHLC for STANDARD/HOLLOW; HA-transformed for HEIKIN_ASHI)
  displayOpen: number;
  displayHigh: number;
  displayLow: number;
  displayClose: number;
  // Hollow candle state (true if close >= prior close)
  closeAbovePriorClose: boolean;
  isBullishBody: boolean;
  // Anatomy percentages summing to ~100 when range > 0
  bodyPct: number;
  upperWickPct: number;
  lowerWickPct: number;
  clv: number; // [-1, 1]
  rangeAtr: number;
  bodyAtr: number;
  rvol: number;
  evr: number;
  role: CandleStructuralRole;
  sweepEvent: LiquiditySweepEvent | null;
  purposeSummary: string;
  ema9: number | null;
  ema21: number | null;
  vwap: number | null;
  // Conviction intensity [0.28..1.0] for visual weighting
  convictionOpacity: number;
}

export interface CandleVisualAnalysisResult {
  style: CandleStyleMode;
  bars: AnalyzedCandleBar[];
  activeFvgs: FairValueGapRecord[];
  liquidityPools: LiquidityPoolLevels | null;
  recentSweeps: LiquiditySweepEvent[];
  atr14: number;
  latestRole: CandleStructuralRole;
  displacementCount: number;
  sweepCount: number;
  epistemicNote: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round(v: number, decimals = 2): number {
  if (!Number.isFinite(v)) return 0;
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
}

export function computeEmaSeries(values: readonly number[], period: number): Array<number | null> {
  if (values.length === 0 || period <= 0) return [];
  const k = 2 / (period + 1);
  const out: Array<number | null> = [];
  let ema: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      out.push(ema);
      continue;
    }
    if (ema === null) {
      ema = v;
    } else {
      ema = v * k + ema * (1 - k);
    }
    out.push(i + 1 >= Math.min(period, 3) ? ema : null);
  }
  return out;
}

export function computeCumulativeVwapSeries(candles: readonly Candle[]): Array<number | null> {
  let cumPv = 0;
  let cumV = 0;
  return candles.map((c) => {
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 1;
    if (Number.isFinite(tp)) {
      cumPv += tp * vol;
      cumV += vol;
    }
    return cumV > 0 ? cumPv / cumV : null;
  });
}

export function buildHeikinAshiSeries(
  candles: readonly Candle[]
): Array<{ open: number; high: number; low: number; close: number }> {
  const out: Array<{ open: number; high: number; low: number; close: number }> = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const prev = out[i - 1];
    const haOpen = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({ open: haOpen, high: haHigh, low: haLow, close: haClose });
  }
  return out;
}

function describeBarRole(params: {
  role: CandleStructuralRole;
  bodyPct: number;
  upperWickPct: number;
  lowerWickPct: number;
  bodyAtr: number;
  rangeAtr: number;
  clv: number;
  sweep: LiquiditySweepEvent | null;
}): string {
  const { role, bodyPct, upperWickPct, lowerWickPct, bodyAtr, rangeAtr, clv, sweep } = params;
  switch (role) {
    case 'LIQUIDITY_SWEEP_SSL':
      return `Sell-side sweep & reclaim (depth ${sweep?.breachDepthAtr.toFixed(2) ?? '0.00'}x ATR, lower wick ${lowerWickPct.toFixed(0)}%, conviction ${((sweep?.sweepScore ?? 0) * 100).toFixed(0)}%).`;
    case 'LIQUIDITY_SWEEP_BSL':
      return `Buy-side sweep & rejection (depth ${sweep?.breachDepthAtr.toFixed(2) ?? '0.00'}x ATR, upper wick ${upperWickPct.toFixed(0)}%, conviction ${((sweep?.sweepScore ?? 0) * 100).toFixed(0)}%).`;
    case 'DISPLACEMENT_BULL':
      return `Bullish displacement impulse (${bodyAtr.toFixed(2)}x ATR body, ${bodyPct.toFixed(0)}% body share, CLV ${clv >= 0 ? '+' : ''}${clv.toFixed(2)}).`;
    case 'DISPLACEMENT_BEAR':
      return `Bearish displacement impulse (${bodyAtr.toFixed(2)}x ATR body, ${bodyPct.toFixed(0)}% body share, CLV ${clv >= 0 ? '+' : ''}${clv.toFixed(2)}).`;
    case 'REJECTION_PIN_BULL':
      return `Lower-wick demand rejection (${lowerWickPct.toFixed(0)}% lower wick, buyers defended lows).`;
    case 'REJECTION_PIN_BEAR':
      return `Upper-wick supply rejection (${upperWickPct.toFixed(0)}% upper wick, sellers capped highs).`;
    case 'EXHAUSTION_DOJI':
      return `Indecision / exhaustion doji (${bodyPct.toFixed(0)}% body, ${rangeAtr.toFixed(2)}x ATR range).`;
    default:
      return `Balanced auction bar (${bodyPct.toFixed(0)}% body, ${rangeAtr.toFixed(2)}x ATR range, CLV ${clv >= 0 ? '+' : ''}${clv.toFixed(2)}).`;
  }
}

export function analyzeCandlesForChart(
  candles: readonly Candle[],
  options: {
    symbol?: string;
    timeframe?: string;
    style?: CandleStyleMode;
  } = {}
): CandleVisualAnalysisResult {
  const style: CandleStyleMode = options.style ?? 'STANDARD';
  if (candles.length === 0) {
    return {
      style,
      bars: [],
      activeFvgs: [],
      liquidityPools: null,
      recentSweeps: [],
      atr14: 0,
      latestRole: 'STANDARD',
      displacementCount: 0,
      sweepCount: 0,
      epistemicNote: 'No closed OHLCV bars loaded.',
    };
  }

  const closes = candles.map((c) => c.close);
  const ema9Series = computeEmaSeries(closes, 9);
  const ema21Series = computeEmaSeries(closes, 21);
  const vwapSeries = computeCumulativeVwapSeries(candles);
  const haSeries = style === 'HEIKIN_ASHI' ? buildHeikinAshiSeries(candles) : null;

  const mcdeReport =
    candles.length >= 6
      ? runAnalyticalMcdePipeline(candles as Candle[], {
          symbol: options.symbol ?? 'CHART',
          timeframe: options.timeframe ?? '15M',
        })
      : null;

  const sweepByIdx = new Map<number, LiquiditySweepEvent>();
  if (mcdeReport) {
    for (const sw of mcdeReport.liquiditySweepAnalysis.recentSweeps) {
      sweepByIdx.set(sw.barIndex, sw);
    }
  }

  let displacementCount = 0;
  let sweepCount = 0;

  const bars: AnalyzedCandleBar[] = candles.map((c, idx) => {
    const struct = mcdeReport?.structuralSeries[idx] ?? null;
    const range = Math.max(0, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    const upperWick = Math.max(0, c.high - Math.max(c.open, c.close));
    const lowerWick = Math.max(0, Math.min(c.open, c.close) - c.low);

    const bodyPct = range > 1e-12 ? round((body / range) * 100, 1) : 0;
    const upperWickPct = range > 1e-12 ? round((upperWick / range) * 100, 1) : 0;
    const lowerWickPct = range > 1e-12 ? round((lowerWick / range) * 100, 1) : 0;
    const clv =
      struct?.closeLocationValue ??
      (range > 1e-12 ? round((c.close - c.low - (c.high - c.close)) / range, 3) : 0);
    const rangeAtr = struct?.normalizedRangeAtr ?? 0;
    const bodyAtr = struct?.normalizedBodyAtr ?? 0;
    const rvol = struct?.relativeVolume ?? 1;
    const evr = struct?.effortVsResult ?? 0;

    const isBullishBody = c.close >= c.open;
    const prevClose = idx > 0 ? candles[idx - 1].close : c.open;
    const closeAbovePriorClose = c.close >= prevClose;

    const sweep = sweepByIdx.get(idx) ?? null;
    let role: CandleStructuralRole = 'STANDARD';
    if (sweep?.direction === 'SSL_BULLISH_SWEEP') {
      role = 'LIQUIDITY_SWEEP_SSL';
      sweepCount += 1;
    } else if (sweep?.direction === 'BSL_BEARISH_SWEEP') {
      role = 'LIQUIDITY_SWEEP_BSL';
      sweepCount += 1;
    } else if (struct?.structuralDisplacement) {
      role = isBullishBody ? 'DISPLACEMENT_BULL' : 'DISPLACEMENT_BEAR';
      displacementCount += 1;
    } else if (lowerWickPct >= 55 && bodyPct <= 35 && rangeAtr >= 0.6) {
      role = 'REJECTION_PIN_BULL';
    } else if (upperWickPct >= 55 && bodyPct <= 35 && rangeAtr >= 0.6) {
      role = 'REJECTION_PIN_BEAR';
    } else if (bodyPct <= 14 && range > 1e-12) {
      role = 'EXHAUSTION_DOJI';
    }

    const convictionOpacity = clamp(
      0.3 + (bodyPct / 100) * 0.45 + Math.min(0.25, rangeAtr * 0.14),
      0.3,
      1.0
    );

    const disp = haSeries ? haSeries[idx] : c;

    return {
      index: idx,
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: Number.isFinite(c.volume) ? c.volume : 0,
      displayOpen: disp.open,
      displayHigh: disp.high,
      displayLow: disp.low,
      displayClose: disp.close,
      closeAbovePriorClose,
      isBullishBody,
      bodyPct,
      upperWickPct,
      lowerWickPct,
      clv,
      rangeAtr: round(rangeAtr, 2),
      bodyAtr: round(bodyAtr, 2),
      rvol: round(rvol, 2),
      evr: round(evr, 2),
      role,
      sweepEvent: sweep,
      purposeSummary: describeBarRole({
        role,
        bodyPct,
        upperWickPct,
        lowerWickPct,
        bodyAtr,
        rangeAtr,
        clv,
        sweep,
      }),
      ema9: ema9Series[idx] ?? null,
      ema21: ema21Series[idx] ?? null,
      vwap: vwapSeries[idx] ?? null,
      convictionOpacity: Number(convictionOpacity.toFixed(2)),
    };
  });

  const activeFvgs = mcdeReport
    ? [
        ...mcdeReport.fvgAnalysis.activeBullishFvgs,
        ...mcdeReport.fvgAnalysis.activeBearishFvgs,
      ].slice(-6)
    : [];

  return {
    style,
    bars,
    activeFvgs,
    liquidityPools: mcdeReport?.liquiditySweepAnalysis.pools ?? null,
    recentSweeps: mcdeReport?.liquiditySweepAnalysis.recentSweeps ?? [],
    atr14: mcdeReport?.baseSnapshot.riskGuardianEnvelope.atr14 ?? 0,
    latestRole: bars[bars.length - 1]?.role ?? 'STANDARD',
    displacementCount,
    sweepCount,
    epistemicNote:
      'Anatomy, FVG zones, and sweep markers derive strictly from observed closed OHLCV bars (zero future look-ahead).',
  };
}
