// Pure Domain Layer — Pine Script v6 Liquidity Sweep + Rolling POC Strategies
// Zero I/O, Zero Framework Dependencies, Strict Causal Bar-by-Bar Evaluation (Zero Lookahead)
//
// Faithfully implements:
//  1. "Liquidity Sweep + Rolling POC Strategy" (STRAT_LIQUIDITY_SWEEP_ROLLING_POC)
//  2. "Sweep & ATR(100)x0.2 POC Magnet Strategy" (STRAT_SWEEP_ATR_POC_MAGNET)

import type { Candle } from '../types/atlas.ts';

export interface OhlcvBarLike {
  time?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiquiditySweepRollingPocParams {
  pivotLen: number;
  useVolSpike: boolean;
  volLen: number;
  volMult: number;
  profBars: number;
  numBins: number;
  targetPoc: boolean;
  atrLen: number;
  stopPadAtr: number;
  minTargetR: number;
  maxHoldBars: number;
  commissionPct: number;
}

export const DEFAULT_LIQUIDITY_SWEEP_ROLLING_POC_PARAMS: LiquiditySweepRollingPocParams = {
  pivotLen: 10,
  useVolSpike: true,
  volLen: 20,
  volMult: 1.3,
  profBars: 100,
  numBins: 40,
  targetPoc: true,
  atrLen: 14,
  stopPadAtr: 0.25,
  minTargetR: 1.5,
  maxHoldBars: 40,
  commissionPct: 0.05,
};

export interface SweepAtrPocMagnetParams {
  liqLen: number;
  useVolFilter: boolean;
  volLen: number;
  volMult: number;
  atrLen: number;
  binAtrMult: number;
  profLookback: number;
  maxBins: number;
  maxPocDistAtr: number;
  stopPadAtr: number;
  minRiskReward: number;
  maxHoldBars: number;
  commissionPct: number;
  slippageTicks: number;
}

export const DEFAULT_SWEEP_ATR_POC_MAGNET_PARAMS: SweepAtrPocMagnetParams = {
  liqLen: 100,
  useVolFilter: true,
  volLen: 20,
  volMult: 1.2,
  atrLen: 100,
  binAtrMult: 0.2,
  profLookback: 120,
  maxBins: 80,
  maxPocDistAtr: 5.0,
  stopPadAtr: 0.2,
  minRiskReward: 1.2,
  maxHoldBars: 50,
  commissionPct: 0.05,
  slippageTicks: 2,
};

export interface SweepPocSimulatedTrade {
  strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC' | 'STRAT_SWEEP_ATR_POC_MAGNET';
  side: 'BUY' | 'SELL';
  entryBarIndex: number;
  exitBarIndex: number;
  entryPrice: number;
  exitPrice: number;
  stopPrice: number;
  targetPrice: number;
  pocPriceAtEntry: number;
  sweptLevel: number;
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'TIME_STOP' | 'END_OF_SERIES';
  grossReturnPct: number;
  netReturnPct: number;
  rMultiple: number;
}

export interface SweepPocLiveSignalSnapshot {
  strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC' | 'STRAT_SWEEP_ATR_POC_MAGNET';
  barIndex: number;
  signal: 'BUY' | 'SELL' | 'NONE';
  entryPrice: number;
  stopPrice: number | null;
  targetPrice: number | null;
  pocPrice: number;
  activeHighLevel: number | null;
  activeLowLevel: number | null;
  atrValue: number;
  volumeOk: boolean;
  volumeRatio: number;
  pocWithinRange: boolean;
  invalidationReason: string;
  evidenceSummary: string;
}

export interface SweepPocSeriesSimulationResult {
  strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC' | 'STRAT_SWEEP_ATR_POC_MAGNET';
  latestSignal: SweepPocLiveSignalSnapshot;
  trades: SweepPocSimulatedTrade[];
  barNetReturns: number[];
  equityCurveNormalized: number[];
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
}

/**
 * Computes Wilder RMA-based ATR series matching Pine Script `ta.atr(len)`.
 */
export function computeWilderAtrSeries(bars: readonly OhlcvBarLike[], period: number): number[] {
  const n = bars.length;
  if (n === 0) return [];
  const len = Math.max(1, Math.floor(period));
  const tr: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const hl = Math.max(0, bars[i].high - bars[i].low);
    if (i === 0) {
      tr[i] = hl;
    } else {
      const prevC = bars[i - 1].close;
      tr[i] = Math.max(hl, Math.abs(bars[i].high - prevC), Math.abs(bars[i].low - prevC));
    }
  }

  const atr: number[] = new Array(n).fill(0);
  if (n < len) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += tr[i];
      atr[i] = sum / (i + 1);
    }
    return atr;
  }

  let initSum = 0;
  for (let i = 0; i < len; i++) {
    initSum += tr[i];
    atr[i] = initSum / (i + 1);
  }
  let prevRma = initSum / len;
  atr[len - 1] = prevRma;
  for (let i = len; i < n; i++) {
    prevRma = (prevRma * (len - 1) + tr[i]) / len;
    atr[i] = prevRma;
  }
  return atr;
}

/**
 * Simple Moving Average of volume at `endIdx` over `volLen` bars (null if insufficient bars).
 */
function computeSmaVolumeAt(bars: readonly OhlcvBarLike[], endIdx: number, volLen: number): number | null {
  const len = Math.max(1, Math.floor(volLen));
  if (endIdx + 1 < len) return null;
  let sum = 0;
  for (let i = endIdx - len + 1; i <= endIdx; i++) {
    sum += Math.max(0, Number.isFinite(bars[i].volume) ? bars[i].volume : 0);
  }
  return sum / len;
}

/**
 * Exact Pine Script `f_calc_poc(lookback, bins)` using hl2 midpoint binning.
 */
export function computeRollingVolumeProfilePoc(
  bars: readonly OhlcvBarLike[],
  endIdx: number,
  lookback: number,
  bins: number,
  mintick: number
): number {
  const n = Math.min(Math.max(1, lookback), endIdx + 1);
  const startIdx = endIdx - n + 1;
  let lo = bars[endIdx].low;
  let hi = bars[endIdx].high;
  for (let i = startIdx; i <= endIdx; i++) {
    if (bars[i].low < lo) lo = bars[i].low;
    if (bars[i].high > hi) hi = bars[i].high;
  }
  const safeBins = Math.max(2, Math.floor(bins));
  const rng = Math.max(hi - lo, Math.max(1e-9, mintick));
  const binH = rng / safeBins;
  const vols = new Array<number>(safeBins).fill(0);

  for (let i = startIdx; i <= endIdx; i++) {
    const barVol = Number.isFinite(bars[i].volume) ? Math.max(0, bars[i].volume) : 0;
    const midP = (bars[i].high + bars[i].low) / 2;
    let idx = Math.floor((midP - lo) / binH);
    idx = Math.max(0, Math.min(safeBins - 1, idx));
    vols[idx] += barVol;
  }

  let maxV = -1;
  let bestIdx = 0;
  for (let b = 0; b < safeBins; b++) {
    if (vols[b] > maxV) {
      maxV = vols[b];
      bestIdx = b;
    }
  }
  return lo + (bestIdx + 0.5) * binH;
}

/**
 * Exact Pine Script `f_calc_atr_poc(lookback, stepSize, capBins)` using ATR(100)*0.2 bin sizing.
 */
export function computeAtrBinRollingPoc(
  bars: readonly OhlcvBarLike[],
  endIdx: number,
  lookback: number,
  stepSize: number,
  capBins: number
): number {
  const n = Math.min(Math.max(1, lookback), endIdx + 1);
  const startIdx = endIdx - n + 1;
  let lo = bars[endIdx].low;
  let hi = bars[endIdx].high;
  for (let i = startIdx; i <= endIdx; i++) {
    if (bars[i].low < lo) lo = bars[i].low;
    if (bars[i].high > hi) hi = bars[i].high;
  }
  const safeStep = Math.max(1e-9, stepSize);
  const safeCap = Math.max(2, Math.floor(capBins));
  const bins = Math.max(2, Math.min(safeCap, Math.ceil(Math.max(hi - lo, safeStep) / safeStep)));
  const actualStep = Math.max(hi - lo, safeStep * bins) / bins;
  const volByBin = new Array<number>(bins).fill(0);

  for (let i = startIdx; i <= endIdx; i++) {
    const hl2 = (bars[i].high + bars[i].low) / 2;
    let bIdx = Math.floor((hl2 - lo) / actualStep);
    bIdx = Math.max(0, Math.min(bins - 1, bIdx));
    const v = Number.isFinite(bars[i].volume) && bars[i].volume > 0 ? bars[i].volume : 1.0;
    volByBin[bIdx] += v;
  }

  let bestBin = 0;
  let bestVol = -1;
  for (let b = 0; b < bins; b++) {
    if (volByBin[b] > bestVol) {
      bestVol = volByBin[b];
      bestBin = b;
    }
  }
  return lo + (bestBin + 0.5) * actualStep;
}

/**
 * Causal pivot high confirmed at `confirmedIdx` (center = confirmedIdx - pivotLen).
 * Matches `ta.pivothigh(high, pivotLen, pivotLen)` with zero future lookahead.
 */
export function detectCausalPinePivotHigh(
  bars: readonly OhlcvBarLike[],
  confirmedIdx: number,
  pivotLen: number
): number | null {
  const L = Math.max(1, Math.floor(pivotLen));
  const center = confirmedIdx - L;
  if (center < L || confirmedIdx >= bars.length) return null;
  const centerHigh = bars[center].high;
  for (let k = center - L; k < center; k++) {
    if (bars[k].high >= centerHigh) return null;
  }
  for (let k = center + 1; k <= center + L; k++) {
    if (bars[k].high > centerHigh) return null;
  }
  return centerHigh;
}

/**
 * Causal pivot low confirmed at `confirmedIdx` (center = confirmedIdx - pivotLen).
 * Matches `ta.pivotlow(low, pivotLen, pivotLen)` with zero future lookahead.
 */
export function detectCausalPinePivotLow(
  bars: readonly OhlcvBarLike[],
  confirmedIdx: number,
  pivotLen: number
): number | null {
  const L = Math.max(1, Math.floor(pivotLen));
  const center = confirmedIdx - L;
  if (center < L || confirmedIdx >= bars.length) return null;
  const centerLow = bars[center].low;
  for (let k = center - L; k < center; k++) {
    if (bars[k].low <= centerLow) return null;
  }
  for (let k = center + 1; k <= center + L; k++) {
    if (bars[k].low < centerLow) return null;
  }
  return centerLow;
}

function finalizeSeriesMetrics(
  strategyId: SweepPocSeriesSimulationResult['strategyId'],
  latestSignal: SweepPocLiveSignalSnapshot,
  trades: SweepPocSimulatedTrade[],
  barNetReturns: number[],
  equityCurveNormalized: number[],
  maxDrawdownPct: number
): SweepPocSeriesSimulationResult {
  const wins = trades.filter((t) => t.netReturnPct >= 0);
  const losses = trades.filter((t) => t.netReturnPct < 0);
  const grossWin = wins.reduce((s, t) => s + t.netReturnPct, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netReturnPct, 0));
  const winRatePct = trades.length > 0 ? Number(((wins.length / trades.length) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 1e-6 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 4.0 : 0;

  return {
    strategyId,
    latestSignal,
    trades,
    barNetReturns,
    equityCurveNormalized,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    winRatePct,
    profitFactor,
  };
}

/**
 * Strategy 1: Liquidity Sweep + Rolling POC Strategy (Pine Script v6)
 */
export function evaluateLiquiditySweepRollingPocSeries(
  bars: readonly OhlcvBarLike[],
  rawParams: Partial<LiquiditySweepRollingPocParams> = {},
  mintick: number = 0.01
): SweepPocSeriesSimulationResult {
  const p: LiquiditySweepRollingPocParams = {
    ...DEFAULT_LIQUIDITY_SWEEP_ROLLING_POC_PARAMS,
    ...rawParams,
  };
  const n = bars.length;
  if (n === 0) {
    return finalizeSeriesMetrics(
      'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
      {
        strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
        barIndex: -1,
        signal: 'NONE',
        entryPrice: 0,
        stopPrice: null,
        targetPrice: null,
        pocPrice: 0,
        activeHighLevel: null,
        activeLowLevel: null,
        atrValue: 0,
        volumeOk: false,
        volumeRatio: 0,
        pocWithinRange: false,
        invalidationReason: 'No bars supplied',
        evidenceSummary: 'EMPTY_SERIES',
      },
      [],
      [],
      [1],
      0
    );
  }

  const atrSeries = computeWilderAtrSeries(bars, p.atrLen);
  const safeMintick = Math.max(1e-8, mintick);
  const commissionRoundTripFrac = (Math.max(0, p.commissionPct) * 2) / 100;

  let lastSwingHigh: number | null = null;
  let lastSwingLow: number | null = null;

  let activePos: {
    side: 'BUY' | 'SELL';
    entryBar: number;
    entryPrice: number;
    stopPrice: number;
    targetPrice: number;
    pocAtEntry: number;
    sweptLevel: number;
    riskDist: number;
  } | null = null;

  const trades: SweepPocSimulatedTrade[] = [];
  const barNetReturns: number[] = [];
  const equityCurveNormalized: number[] = [1];
  let eq = 1;
  let peak = 1;
  let maxDrawdownPct = 0;

  let latestSignal: SweepPocLiveSignalSnapshot = {
    strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
    barIndex: 0,
    signal: 'NONE',
    entryPrice: bars[0].close,
    stopPrice: null,
    targetPrice: null,
    pocPrice: bars[0].close,
    activeHighLevel: null,
    activeLowLevel: null,
    atrValue: atrSeries[0],
    volumeOk: false,
    volumeRatio: 1,
    pocWithinRange: false,
    invalidationReason: 'Warmup',
    evidenceSummary: 'WARMUP',
  };

  for (let i = 0; i < n; i++) {
    const bar = bars[i];
    const atrVal = Math.max(atrSeries[i], safeMintick);
    let barRet = 0;

    // 1. Check exits on open position before new signal evaluation (SL/TP or time stop)
    if (activePos && i > activePos.entryBar) {
      let exitReason: SweepPocSimulatedTrade['exitReason'] | null = null;
      let exitPrice = bar.close;

      if (activePos.side === 'BUY') {
        if (bar.low <= activePos.stopPrice) {
          exitReason = 'STOP_LOSS';
          exitPrice = activePos.stopPrice;
        } else if (bar.high >= activePos.targetPrice) {
          exitReason = 'TAKE_PROFIT';
          exitPrice = activePos.targetPrice;
        }
      } else {
        if (bar.high >= activePos.stopPrice) {
          exitReason = 'STOP_LOSS';
          exitPrice = activePos.stopPrice;
        } else if (bar.low <= activePos.targetPrice) {
          exitReason = 'TAKE_PROFIT';
          exitPrice = activePos.targetPrice;
        }
      }

      if (!exitReason && p.maxHoldBars > 0 && i - activePos.entryBar >= p.maxHoldBars) {
        exitReason = 'TIME_STOP';
        exitPrice = bar.close;
      }

      if (exitReason) {
        const grossFrac =
          activePos.side === 'BUY'
            ? (exitPrice - activePos.entryPrice) / Math.max(1e-9, activePos.entryPrice)
            : (activePos.entryPrice - exitPrice) / Math.max(1e-9, activePos.entryPrice);
        const netFrac = grossFrac - commissionRoundTripFrac;
        const rMultiple =
          activePos.riskDist > 1e-9
            ? ((activePos.side === 'BUY' ? exitPrice - activePos.entryPrice : activePos.entryPrice - exitPrice) /
                activePos.riskDist)
            : 0;
        barRet = netFrac;
        trades.push({
          strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
          side: activePos.side,
          entryBarIndex: activePos.entryBar,
          exitBarIndex: i,
          entryPrice: activePos.entryPrice,
          exitPrice,
          stopPrice: activePos.stopPrice,
          targetPrice: activePos.targetPrice,
          pocPriceAtEntry: activePos.pocAtEntry,
          sweptLevel: activePos.sweptLevel,
          exitReason,
          grossReturnPct: Number((grossFrac * 100).toFixed(3)),
          netReturnPct: Number((netFrac * 100).toFixed(3)),
          rMultiple: Number(rMultiple.toFixed(2)),
        });
        activePos = null;
      }
    }

    // 2. Confirmed causal pivots (pivotLen bars after formation)
    const ph = detectCausalPinePivotHigh(bars, i, p.pivotLen);
    const pl = detectCausalPinePivotLow(bars, i, p.pivotLen);
    if (ph !== null) lastSwingHigh = ph;
    if (pl !== null) lastSwingLow = pl;

    // 3. Volume spike gate
    const volSma = computeSmaVolumeAt(bars, i, p.volLen);
    const volumeRatio = volSma && volSma > 0 ? bar.volume / volSma : 1;
    const volOk = !p.useVolSpike || (volSma !== null && bar.volume >= volSma * p.volMult);

    // 4. Rolling POC
    const pocPrice = computeRollingVolumeProfilePoc(bars, i, p.profBars, p.numBins, safeMintick);

    // 5. Sweep & Reclaim on confirmed close
    const bullSweep =
      lastSwingLow !== null &&
      bar.low < lastSwingLow &&
      bar.close > lastSwingLow &&
      bar.close > bar.open &&
      volOk;
    const bearSweep =
      lastSwingHigh !== null &&
      bar.high > lastSwingHigh &&
      bar.close < lastSwingHigh &&
      bar.close < bar.open &&
      volOk;

    let signalThisBar: 'BUY' | 'SELL' | 'NONE' = 'NONE';
    let candStop: number | null = null;
    let candTp: number | null = null;
    let invReason = 'No confirmed swing sweep + reclaim on bar close';

    const wasFlat = activePos === null;
    if (bullSweep) {
      const swept = lastSwingLow!;
      const sl = Math.min(bar.low, swept) - atrVal * p.stopPadAtr;
      const risk = bar.close - sl;
      if (risk > safeMintick * 2) {
        const fallbackTp = bar.close + risk * p.minTargetR;
        const tp =
          p.targetPoc && pocPrice > bar.close + risk * 0.5 ? Math.max(pocPrice, fallbackTp) : fallbackTp;
        signalThisBar = 'BUY';
        candStop = sl;
        candTp = tp;
        invReason = `Price breaks below swept swing low ${swept.toFixed(4)} and stop ${sl.toFixed(4)}`;
        if (wasFlat) {
          activePos = {
            side: 'BUY',
            entryBar: i,
            entryPrice: bar.close,
            stopPrice: sl,
            targetPrice: tp,
            pocAtEntry: pocPrice,
            sweptLevel: swept,
            riskDist: risk,
          };
          lastSwingLow = null; // Consume swept swing level
        }
      }
    } else if (bearSweep) {
      const swept = lastSwingHigh!;
      const sl = Math.max(bar.high, swept) + atrVal * p.stopPadAtr;
      const risk = sl - bar.close;
      if (risk > safeMintick * 2) {
        const fallbackTp = bar.close - risk * p.minTargetR;
        const tp =
          p.targetPoc && pocPrice < bar.close - risk * 0.5 ? Math.min(pocPrice, fallbackTp) : fallbackTp;
        signalThisBar = 'SELL';
        candStop = sl;
        candTp = tp;
        invReason = `Price accepts above swept swing high ${swept.toFixed(4)} and stop ${sl.toFixed(4)}`;
        if (wasFlat) {
          activePos = {
            side: 'SELL',
            entryBar: i,
            entryPrice: bar.close,
            stopPrice: sl,
            targetPrice: tp,
            pocAtEntry: pocPrice,
            sweptLevel: swept,
            riskDist: risk,
          };
          lastSwingHigh = null; // Consume swept swing level
        }
      }
    }

    eq = Math.max(0.05, eq * (1 + barRet));
    if (eq > peak) peak = eq;
    const dd = ((peak - eq) / peak) * 100;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;
    barNetReturns.push(barRet);
    equityCurveNormalized.push(Number(eq.toFixed(6)));

    latestSignal = {
      strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
      barIndex: i,
      signal: signalThisBar,
      entryPrice: bar.close,
      stopPrice: candStop,
      targetPrice: candTp,
      pocPrice,
      activeHighLevel: lastSwingHigh,
      activeLowLevel: lastSwingLow,
      atrValue: atrVal,
      volumeOk: volOk,
      volumeRatio: Number(volumeRatio.toFixed(2)),
      pocWithinRange: true,
      invalidationReason: invReason,
      evidenceSummary: `SWEEP_POC(piv=${p.pivotLen},poc=${pocPrice.toFixed(2)},volR=${volumeRatio.toFixed(2)})`,
    };
  }

  return finalizeSeriesMetrics(
    'STRAT_LIQUIDITY_SWEEP_ROLLING_POC',
    latestSignal,
    trades,
    barNetReturns,
    equityCurveNormalized,
    maxDrawdownPct
  );
}

/**
 * Strategy 2: Sweep & ATR(100)x0.2 POC Magnet Strategy (Pine Script v6)
 */
export function evaluateSweepAtrPocMagnetSeries(
  bars: readonly OhlcvBarLike[],
  rawParams: Partial<SweepAtrPocMagnetParams> = {},
  mintick: number = 0.01
): SweepPocSeriesSimulationResult {
  const p: SweepAtrPocMagnetParams = {
    ...DEFAULT_SWEEP_ATR_POC_MAGNET_PARAMS,
    ...rawParams,
  };
  const n = bars.length;
  if (n === 0) {
    return finalizeSeriesMetrics(
      'STRAT_SWEEP_ATR_POC_MAGNET',
      {
        strategyId: 'STRAT_SWEEP_ATR_POC_MAGNET',
        barIndex: -1,
        signal: 'NONE',
        entryPrice: 0,
        stopPrice: null,
        targetPrice: null,
        pocPrice: 0,
        activeHighLevel: null,
        activeLowLevel: null,
        atrValue: 0,
        volumeOk: false,
        volumeRatio: 0,
        pocWithinRange: false,
        invalidationReason: 'No bars supplied',
        evidenceSummary: 'EMPTY_SERIES',
      },
      [],
      [],
      [1],
      0
    );
  }

  const atr100Series = computeWilderAtrSeries(bars, p.atrLen);
  const safeMintick = Math.max(1e-8, mintick);
  const commissionRoundTripFrac = (Math.max(0, p.commissionPct) * 2) / 100;
  const slipOffset = Math.max(0, p.slippageTicks) * safeMintick;

  let activeHighPool: number | null = null;
  let activeLowPool: number | null = null;

  let activePos: {
    side: 'BUY' | 'SELL';
    entryIdx: number;
    entryPrice: number;
    stopPrice: number;
    targetPrice: number;
    pocAtEntry: number;
    sweptLevel: number;
    riskDist: number;
  } | null = null;

  const trades: SweepPocSimulatedTrade[] = [];
  const barNetReturns: number[] = [];
  const equityCurveNormalized: number[] = [1];
  let eq = 1;
  let peak = 1;
  let maxDrawdownPct = 0;

  let latestSignal: SweepPocLiveSignalSnapshot = {
    strategyId: 'STRAT_SWEEP_ATR_POC_MAGNET',
    barIndex: 0,
    signal: 'NONE',
    entryPrice: bars[0].close,
    stopPrice: null,
    targetPrice: null,
    pocPrice: bars[0].close,
    activeHighLevel: null,
    activeLowLevel: null,
    atrValue: atr100Series[0],
    volumeOk: false,
    volumeRatio: 1,
    pocWithinRange: false,
    invalidationReason: 'Warmup',
    evidenceSummary: 'WARMUP',
  };

  for (let i = 0; i < n; i++) {
    const bar = bars[i];
    const atr100 = Math.max(atr100Series[i], safeMintick);
    const binStep = Math.max(atr100 * p.binAtrMult, safeMintick);
    let barRet = 0;

    // 1. Check exits on open position
    if (activePos && i > activePos.entryIdx) {
      let exitReason: SweepPocSimulatedTrade['exitReason'] | null = null;
      let exitPrice = bar.close;

      if (activePos.side === 'BUY') {
        if (bar.low <= activePos.stopPrice) {
          exitReason = 'STOP_LOSS';
          exitPrice = activePos.stopPrice - slipOffset;
        } else if (bar.high >= activePos.targetPrice) {
          exitReason = 'TAKE_PROFIT';
          exitPrice = activePos.targetPrice;
        }
      } else {
        if (bar.high >= activePos.stopPrice) {
          exitReason = 'STOP_LOSS';
          exitPrice = activePos.stopPrice + slipOffset;
        } else if (bar.low <= activePos.targetPrice) {
          exitReason = 'TAKE_PROFIT';
          exitPrice = activePos.targetPrice;
        }
      }

      if (!exitReason && p.maxHoldBars > 0 && i - activePos.entryIdx >= p.maxHoldBars) {
        exitReason = 'TIME_STOP';
        exitPrice = activePos.side === 'BUY' ? bar.close - slipOffset : bar.close + slipOffset;
      }

      if (exitReason) {
        const grossFrac =
          activePos.side === 'BUY'
            ? (exitPrice - activePos.entryPrice) / Math.max(1e-9, activePos.entryPrice)
            : (activePos.entryPrice - exitPrice) / Math.max(1e-9, activePos.entryPrice);
        const netFrac = grossFrac - commissionRoundTripFrac;
        const rMultiple =
          activePos.riskDist > 1e-9
            ? ((activePos.side === 'BUY' ? exitPrice - activePos.entryPrice : activePos.entryPrice - exitPrice) /
                activePos.riskDist)
            : 0;
        barRet = netFrac;
        trades.push({
          strategyId: 'STRAT_SWEEP_ATR_POC_MAGNET',
          side: activePos.side,
          entryBarIndex: activePos.entryIdx,
          exitBarIndex: i,
          entryPrice: activePos.entryPrice,
          exitPrice,
          stopPrice: activePos.stopPrice,
          targetPrice: activePos.targetPrice,
          pocPriceAtEntry: activePos.pocAtEntry,
          sweptLevel: activePos.sweptLevel,
          exitReason,
          grossReturnPct: Number((grossFrac * 100).toFixed(3)),
          netReturnPct: Number((netFrac * 100).toFixed(3)),
          rMultiple: Number(rMultiple.toFixed(2)),
        });
        activePos = null;
      }
    }

    // 2. Prior structural liquidity pools: ta.highest(high[1], liqLen) / ta.lowest(low[1], liqLen)
    if (i >= p.liqLen) {
      let priorHigh = bars[i - p.liqLen].high;
      let priorLow = bars[i - p.liqLen].low;
      for (let k = i - p.liqLen; k < i; k++) {
        if (bars[k].high > priorHigh) priorHigh = bars[k].high;
        if (bars[k].low < priorLow) priorLow = bars[k].low;
      }
      activeHighPool = priorHigh;
      activeLowPool = priorLow;
    }

    // 3. Volume expansion gate
    const volSma = computeSmaVolumeAt(bars, i, p.volLen);
    const volumeRatio = volSma && volSma > 0 ? bar.volume / volSma : 1;
    const volOk = !p.useVolFilter || (volSma !== null && bar.volume >= volSma * p.volMult);

    // 4. Rolling ATR(100)x0.2 POC Magnet
    const pocLevel = computeAtrBinRollingPoc(bars, i, p.profLookback, binStep, p.maxBins);

    // 5. Sweep & Reclaim + POC Magnet Distance Filter
    const bullSweep =
      activeLowPool !== null &&
      bar.low < activeLowPool &&
      bar.close > activeLowPool &&
      bar.close > bar.open &&
      volOk;
    const bearSweep =
      activeHighPool !== null &&
      bar.high > activeHighPool &&
      bar.close < activeHighPool &&
      bar.close < bar.open &&
      volOk;

    const pocWithinRangeLong =
      pocLevel > bar.close && pocLevel - bar.close <= atr100 * p.maxPocDistAtr;
    const pocWithinRangeShort =
      pocLevel < bar.close && bar.close - pocLevel <= atr100 * p.maxPocDistAtr;

    let signalThisBar: 'BUY' | 'SELL' | 'NONE' = 'NONE';
    let candStop: number | null = null;
    let candTp: number | null = null;
    let invReason = 'Awaiting structural pool sweep + ATR(100)x0.2 POC magnet alignment';

    const isFlat = activePos === null;
    if (bullSweep && pocWithinRangeLong) {
      const swept = activeLowPool!;
      const sl = Math.min(bar.low, swept) - atr100 * p.stopPadAtr;
      const risk = bar.close - sl;
      if (risk > safeMintick * 2) {
        const minTp = bar.close + risk * p.minRiskReward;
        const tp = Math.max(pocLevel, minTp);
        signalThisBar = 'BUY';
        candStop = sl;
        candTp = tp;
        invReason = `Breaks below swept low pool ${swept.toFixed(4)} / stop ${sl.toFixed(4)}`;
        if (isFlat) {
          activePos = {
            side: 'BUY',
            entryIdx: i,
            entryPrice: bar.close + slipOffset,
            stopPrice: sl,
            targetPrice: tp,
            pocAtEntry: pocLevel,
            sweptLevel: swept,
            riskDist: risk,
          };
          activeLowPool = null;
        }
      }
    } else if (bearSweep && pocWithinRangeShort) {
      const swept = activeHighPool!;
      const sl = Math.max(bar.high, swept) + atr100 * p.stopPadAtr;
      const risk = sl - bar.close;
      if (risk > safeMintick * 2) {
        const minTp = bar.close - risk * p.minRiskReward;
        const tp = Math.min(pocLevel, minTp);
        signalThisBar = 'SELL';
        candStop = sl;
        candTp = tp;
        invReason = `Accepts above swept high pool ${swept.toFixed(4)} / stop ${sl.toFixed(4)}`;
        if (isFlat) {
          activePos = {
            side: 'SELL',
            entryIdx: i,
            entryPrice: bar.close - slipOffset,
            stopPrice: sl,
            targetPrice: tp,
            pocAtEntry: pocLevel,
            sweptLevel: swept,
            riskDist: risk,
          };
          activeHighPool = null;
        }
      }
    }

    eq = Math.max(0.05, eq * (1 + barRet));
    if (eq > peak) peak = eq;
    const dd = ((peak - eq) / peak) * 100;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;
    barNetReturns.push(barRet);
    equityCurveNormalized.push(Number(eq.toFixed(6)));

    latestSignal = {
      strategyId: 'STRAT_SWEEP_ATR_POC_MAGNET',
      barIndex: i,
      signal: signalThisBar,
      entryPrice: bar.close,
      stopPrice: candStop,
      targetPrice: candTp,
      pocPrice: pocLevel,
      activeHighLevel: activeHighPool,
      activeLowLevel: activeLowPool,
      atrValue: atr100,
      volumeOk: volOk,
      volumeRatio: Number(volumeRatio.toFixed(2)),
      pocWithinRange: pocWithinRangeLong || pocWithinRangeShort,
      invalidationReason: invReason,
      evidenceSummary: `ATR_POC_MAGNET(atr100=${atr100.toFixed(2)},poc=${pocLevel.toFixed(2)},bin=${binStep.toFixed(4)})`,
    };
  }

  return finalizeSeriesMetrics(
    'STRAT_SWEEP_ATR_POC_MAGNET',
    latestSignal,
    trades,
    barNetReturns,
    equityCurveNormalized,
    maxDrawdownPct
  );
}

/**
 * Helper to check whether a strategyId or strategyName corresponds to one of the two
 * Pine Script v6 Liquidity Sweep + POC strategies.
 */
export function resolvePineSweepPocStrategyKind(params: {
  strategyId?: string;
  strategyName?: string;
}): 'ROLLING_POC' | 'ATR_POC_MAGNET' | null {
  const id = (params.strategyId ?? '').toUpperCase();
  const name = (params.strategyName ?? '').toUpperCase();
  if (
    id === 'STRAT-06' ||
    id === 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC' ||
    (name.includes('LIQUIDITY SWEEP') && name.includes('ROLLING POC'))
  ) {
    return 'ROLLING_POC';
  }
  if (
    id === 'STRAT-07' ||
    id === 'STRAT_SWEEP_ATR_POC_MAGNET' ||
    name.includes('POC MAGNET') ||
    name.includes('ATR(100)')
  ) {
    return 'ATR_POC_MAGNET';
  }
  return null;
}

export function candlesToOhlcvBars(candles: readonly Candle[]): OhlcvBarLike[] {
  return candles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
  }));
}
