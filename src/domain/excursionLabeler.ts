// Pure Domain Layer — Spec V1 §05 Non-Leaky Forward Excursion Labeler
// Strictly evaluates ONLY bars strictly after entry index: bars[entryIndex + 1 ... entryIndex + horizonBars].

import type { Candle } from '../types/atlas.ts';

export type ForwardOutcomeClass =
  | 'WIN_TARGET'
  | 'LOSS_STOP'
  | 'HORIZON_EXIT'
  | 'INSUFFICIENT_FUTURE_BARS';

export interface ForwardExcursionLabel {
  entryIndex: number;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  horizonBars: number;
  evaluatedEndIndex: number;
  outcome: ForwardOutcomeClass;
  realizedR: number;
  mfeR: number;
  maeR: number;
  barsToResolution: number;
}

/**
 * Computes realized R-multiple, Maximum Favorable Excursion (MFE_R), and Maximum Adverse Excursion (MAE_R)
 * strictly from future closed bars bars[entryIndex + 1 ... min(len-1, entryIndex + horizonBars)].
 * Conservative tie-break: if both stop and target breach inside the same bar, stop-first is assumed.
 */
export function labelForwardExcursion(params: {
  bars: Candle[];
  entryIndex: number;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  horizonBars?: number;
}): ForwardExcursionLabel {
  const { bars, entryIndex, side, entryPrice, stopPrice, targetPrice } = params;
  const horizonBars = Math.max(1, Math.floor(params.horizonBars ?? 12));
  const riskPerUnit = Math.max(1e-9, Math.abs(entryPrice - stopPrice));
  const maxFutureIdx = Math.min(bars.length - 1, entryIndex + horizonBars);

  if (entryIndex < 0 || entryIndex + 1 > maxFutureIdx) {
    return {
      entryIndex,
      side,
      entryPrice,
      stopPrice,
      targetPrice,
      horizonBars,
      evaluatedEndIndex: entryIndex,
      outcome: 'INSUFFICIENT_FUTURE_BARS',
      realizedR: 0,
      mfeR: 0,
      maeR: 0,
      barsToResolution: 0,
    };
  }

  let mfeR = 0;
  let maeR = 0;

  for (let i = entryIndex + 1; i <= maxFutureIdx; i++) {
    const b = bars[i];
    const barsElapsed = i - entryIndex;

    if (side === 'BUY') {
      const favR = (b.high - entryPrice) / riskPerUnit;
      const advR = (entryPrice - b.low) / riskPerUnit;
      mfeR = Math.max(mfeR, favR);
      maeR = Math.max(maeR, advR);

      if (b.low <= stopPrice) {
        return {
          entryIndex,
          side,
          entryPrice,
          stopPrice,
          targetPrice,
          horizonBars,
          evaluatedEndIndex: i,
          outcome: 'LOSS_STOP',
          realizedR: -1.0,
          mfeR: Number(mfeR.toFixed(3)),
          maeR: Number(Math.max(1.0, maeR).toFixed(3)),
          barsToResolution: barsElapsed,
        };
      }
      if (b.high >= targetPrice) {
        const winR = (targetPrice - entryPrice) / riskPerUnit;
        return {
          entryIndex,
          side,
          entryPrice,
          stopPrice,
          targetPrice,
          horizonBars,
          evaluatedEndIndex: i,
          outcome: 'WIN_TARGET',
          realizedR: Number(winR.toFixed(3)),
          mfeR: Number(Math.max(winR, mfeR).toFixed(3)),
          maeR: Number(maeR.toFixed(3)),
          barsToResolution: barsElapsed,
        };
      }
    } else {
      const favR = (entryPrice - b.low) / riskPerUnit;
      const advR = (b.high - entryPrice) / riskPerUnit;
      mfeR = Math.max(mfeR, favR);
      maeR = Math.max(maeR, advR);

      if (b.high >= stopPrice) {
        return {
          entryIndex,
          side,
          entryPrice,
          stopPrice,
          targetPrice,
          horizonBars,
          evaluatedEndIndex: i,
          outcome: 'LOSS_STOP',
          realizedR: -1.0,
          mfeR: Number(mfeR.toFixed(3)),
          maeR: Number(Math.max(1.0, maeR).toFixed(3)),
          barsToResolution: barsElapsed,
        };
      }
      if (b.low <= targetPrice) {
        const winR = (entryPrice - targetPrice) / riskPerUnit;
        return {
          entryIndex,
          side,
          entryPrice,
          stopPrice,
          targetPrice,
          horizonBars,
          evaluatedEndIndex: i,
          outcome: 'WIN_TARGET',
          realizedR: Number(winR.toFixed(3)),
          mfeR: Number(Math.max(winR, mfeR).toFixed(3)),
          maeR: Number(maeR.toFixed(3)),
          barsToResolution: barsElapsed,
        };
      }
    }
  }

  const exitBar = bars[maxFutureIdx];
  const rawExitR =
    side === 'BUY'
      ? (exitBar.close - entryPrice) / riskPerUnit
      : (entryPrice - exitBar.close) / riskPerUnit;

  return {
    entryIndex,
    side,
    entryPrice,
    stopPrice,
    targetPrice,
    horizonBars,
    evaluatedEndIndex: maxFutureIdx,
    outcome: 'HORIZON_EXIT',
    realizedR: Number(rawExitR.toFixed(3)),
    mfeR: Number(Math.max(0, mfeR).toFixed(3)),
    maeR: Number(Math.max(0, maeR).toFixed(3)),
    barsToResolution: maxFutureIdx - entryIndex,
  };
}
