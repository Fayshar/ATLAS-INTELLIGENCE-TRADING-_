// Pure Domain Layer — Spec V1 §04.3 5-State Order Block & Breaker FSM

import type { Candle } from '../../types/atlas.ts';
import { sha256Hex } from '../auditChain.ts';
import { clamp } from '../quantAnalytics.ts';

export type OrderBlockFsmState =
  | 'FRESH_UNMITIGATED'
  | 'PARTIALLY_MITIGATED'
  | 'BREAKER_HYPOTHESIS'
  | 'BREAKER_CONVERTED'
  | 'EXHAUSTED_INVALIDATED';

export type OrderBlockDirection = 'BULLISH' | 'BEARISH';

export interface FiveBoxObChecklist {
  strongDisplacement: boolean;
  priorLiquiditySweep: boolean;
  breakOfStructure: boolean;
  engineeredLiquidityOnReturn: boolean;
  higherTimeframeAlignment: boolean;
  score: number;
  qualified: boolean;
  summary: string;
}

export interface OrderBlockZoneRecord {
  obId: string;
  symbol: string;
  timeframe: string;
  direction: OrderBlockDirection;
  state: OrderBlockFsmState;
  zoneLow: number;
  zoneHigh: number;
  zoneMid: number;
  originBarIndex: number;
  originTime: string;
  displacementBarIndex: number;
  displacementAtrMultiple: number;
  relativeVolume: number;
  fvgOverlap: boolean;
  qualityQ: number;
  maxPenetrationRatio: number;
  retestTouches: number;
  breakerWaitBars: number;
  lastUpdatedBarIndex: number;
  stateHistory: Array<{ barIndex: number; from: OrderBlockFsmState | 'CREATED'; to: OrderBlockFsmState; reason: string }>;
  inputHash: string;
  fiveBoxChecklist?: FiveBoxObChecklist;
}

export const OB_FSM_PARAMS = {
  minDisplacementAtr: 1.5,
  minRelativeVolume: 1.2,
  maxPenetrationRatio: 0.85,
  maxRetestTouches: 2,
  confirmationWindowBars: 4,
  retestToleranceAtr: 0.15,
} as const;

function computeAtrAt(candles: Candle[], idx: number, period = 14): number {
  const start = Math.max(1, idx - period + 1);
  if (idx < 1) return Math.max(1e-9, candles[0]?.high - candles[0]?.low || 1);
  let sumTr = 0;
  let count = 0;
  for (let i = start; i <= idx; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    sumTr += tr;
    count += 1;
  }
  return Math.max(1e-9, sumTr / Math.max(1, count));
}

function computeAvgVolumeAt(candles: Candle[], idx: number, period = 14): number {
  const start = Math.max(0, idx - period);
  const end = Math.max(0, idx - 1);
  if (end < start) return Math.max(1, candles[idx]?.volume ?? 1);
  let sum = 0;
  let cnt = 0;
  for (let i = start; i <= end; i++) {
    sum += candles[i].volume;
    cnt += 1;
  }
  return Math.max(1e-9, sum / Math.max(1, cnt));
}

/**
 * Transitions an existing Order Block zone strictly on bar `barIdx` using closed OHLC data.
 */
export function stepOrderBlockFsm(
  zone: OrderBlockZoneRecord,
  bar: Candle,
  barIdx: number,
  atr: number
): OrderBlockZoneRecord {
  if (zone.state === 'EXHAUSTED_INVALIDATED') return zone;
  if (barIdx <= zone.displacementBarIndex) return zone;

  const next = {
    ...zone,
    stateHistory: [...zone.stateHistory],
    lastUpdatedBarIndex: barIdx,
  };
  const tol = OB_FSM_PARAMS.retestToleranceAtr * atr;
  const height = Math.max(1e-9, zone.zoneHigh - zone.zoneLow);

  if (zone.state === 'FRESH_UNMITIGATED' || zone.state === 'PARTIALLY_MITIGATED') {
    if (zone.direction === 'BULLISH') {
      const brokenThroughClose = bar.close < zone.zoneLow;
      const touched = bar.low <= zone.zoneHigh + tol && bar.high >= zone.zoneLow - tol;
      if (brokenThroughClose) {
        next.state = 'BREAKER_HYPOTHESIS';
        next.breakerWaitBars = 1;
        next.stateHistory.push({
          barIndex: barIdx,
          from: zone.state,
          to: 'BREAKER_HYPOTHESIS',
          reason: `Close ${bar.close} broke below bullish OB low ${zone.zoneLow}.`,
        });
        return next;
      }
      if (touched) {
        const pen = clamp((zone.zoneHigh - Math.max(zone.zoneLow, bar.low)) / height, 0, 1);
        next.maxPenetrationRatio = Number(Math.max(next.maxPenetrationRatio, pen).toFixed(3));
        next.retestTouches += 1;
        if (
          next.maxPenetrationRatio > OB_FSM_PARAMS.maxPenetrationRatio ||
          next.retestTouches > OB_FSM_PARAMS.maxRetestTouches
        ) {
          next.state = 'EXHAUSTED_INVALIDATED';
          next.stateHistory.push({
            barIndex: barIdx,
            from: zone.state,
            to: 'EXHAUSTED_INVALIDATED',
            reason: `Mitigation limits exceeded (pen=${next.maxPenetrationRatio}, touches=${next.retestTouches}).`,
          });
        } else if (zone.state === 'FRESH_UNMITIGATED') {
          next.state = 'PARTIALLY_MITIGATED';
          next.stateHistory.push({
            barIndex: barIdx,
            from: 'FRESH_UNMITIGATED',
            to: 'PARTIALLY_MITIGATED',
            reason: `First causal retest touch (pen=${next.maxPenetrationRatio}).`,
          });
        }
      }
    } else {
      const brokenThroughClose = bar.close > zone.zoneHigh;
      const touched = bar.high >= zone.zoneLow - tol && bar.low <= zone.zoneHigh + tol;
      if (brokenThroughClose) {
        next.state = 'BREAKER_HYPOTHESIS';
        next.breakerWaitBars = 1;
        next.stateHistory.push({
          barIndex: barIdx,
          from: zone.state,
          to: 'BREAKER_HYPOTHESIS',
          reason: `Close ${bar.close} broke above bearish OB high ${zone.zoneHigh}.`,
        });
        return next;
      }
      if (touched) {
        const pen = clamp((Math.min(zone.zoneHigh, bar.high) - zone.zoneLow) / height, 0, 1);
        next.maxPenetrationRatio = Number(Math.max(next.maxPenetrationRatio, pen).toFixed(3));
        next.retestTouches += 1;
        if (
          next.maxPenetrationRatio > OB_FSM_PARAMS.maxPenetrationRatio ||
          next.retestTouches > OB_FSM_PARAMS.maxRetestTouches
        ) {
          next.state = 'EXHAUSTED_INVALIDATED';
          next.stateHistory.push({
            barIndex: barIdx,
            from: zone.state,
            to: 'EXHAUSTED_INVALIDATED',
            reason: `Mitigation limits exceeded (pen=${next.maxPenetrationRatio}, touches=${next.retestTouches}).`,
          });
        } else if (zone.state === 'FRESH_UNMITIGATED') {
          next.state = 'PARTIALLY_MITIGATED';
          next.stateHistory.push({
            barIndex: barIdx,
            from: 'FRESH_UNMITIGATED',
            to: 'PARTIALLY_MITIGATED',
            reason: `First causal retest touch (pen=${next.maxPenetrationRatio}).`,
          });
        }
      }
    }
    return next;
  }

  if (zone.state === 'BREAKER_HYPOTHESIS') {
    const flippedSideHolds =
      zone.direction === 'BULLISH'
        ? bar.high <= zone.zoneHigh + tol && bar.close < zone.zoneLow
        : bar.low >= zone.zoneLow - tol && bar.close > zone.zoneHigh;
    const failedBreaker =
      zone.direction === 'BULLISH'
        ? bar.close > zone.zoneHigh
        : bar.close < zone.zoneLow;

    if (failedBreaker) {
      next.state = 'EXHAUSTED_INVALIDATED';
      next.stateHistory.push({
        barIndex: barIdx,
        from: 'BREAKER_HYPOTHESIS',
        to: 'EXHAUSTED_INVALIDATED',
        reason: 'Price reclaimed back across violated OB zone without breaker confirmation.',
      });
      return next;
    }

    const retestedZone =
      bar.high >= zone.zoneLow - tol && bar.low <= zone.zoneHigh + tol;
    if (retestedZone && flippedSideHolds) {
      const invertedDir: OrderBlockDirection = zone.direction === 'BULLISH' ? 'BEARISH' : 'BULLISH';
      next.direction = invertedDir;
      next.state = 'BREAKER_CONVERTED';
      next.retestTouches = 1;
      next.stateHistory.push({
        barIndex: barIdx,
        from: 'BREAKER_HYPOTHESIS',
        to: 'BREAKER_CONVERTED',
        reason: `Inverted to ${invertedDir} Breaker on flipped retest within ${next.breakerWaitBars} bars.`,
      });
      return next;
    }

    next.breakerWaitBars += 1;
    if (next.breakerWaitBars > OB_FSM_PARAMS.confirmationWindowBars) {
      next.state = 'EXHAUSTED_INVALIDATED';
      next.stateHistory.push({
        barIndex: barIdx,
        from: 'BREAKER_HYPOTHESIS',
        to: 'EXHAUSTED_INVALIDATED',
        reason: `Breaker confirmation window (${OB_FSM_PARAMS.confirmationWindowBars} bars) expired.`,
      });
    }
    return next;
  }

  if (zone.state === 'BREAKER_CONVERTED') {
    const invalidClose =
      zone.direction === 'BULLISH' ? bar.close < zone.zoneLow : bar.close > zone.zoneHigh;
    if (invalidClose || next.retestTouches > OB_FSM_PARAMS.maxRetestTouches + 1) {
      next.state = 'EXHAUSTED_INVALIDATED';
      next.stateHistory.push({
        barIndex: barIdx,
        from: 'BREAKER_CONVERTED',
        to: 'EXHAUSTED_INVALIDATED',
        reason: 'Converted breaker zone invalidated by adverse close.',
      });
      return next;
    }
    const touched = bar.high >= zone.zoneLow - tol && bar.low <= zone.zoneHigh + tol;
    if (touched) next.retestTouches += 1;
  }

  return next;
}

/**
 * Causal bar-by-bar 5-State Order Block & Breaker FSM detector.
 * Processes strictly candles[0..last] so no future bar alters prior creation/transitions.
 */
export function detectOrderBlocksCausal(
  candles: Candle[],
  symbol: string,
  timeframe: string
): OrderBlockZoneRecord[] {
  if (candles.length < 3) return [];
  const zones: OrderBlockZoneRecord[] = [];

  for (let i = 1; i < candles.length; i++) {
    const atr = computeAtrAt(candles, i, 14);
    const avgVol = computeAvgVolumeAt(candles, i, 14);
    const prev = candles[i - 1];
    const cur = candles[i];

    // Step existing active zones strictly up to closed bar i
    for (let z = 0; z < zones.length; z++) {
      if (zones[z].state !== 'EXHAUSTED_INVALIDATED') {
        zones[z] = stepOrderBlockFsm(zones[z], cur, i, atr);
      }
    }

    const bodySize = Math.abs(cur.close - cur.open);
    const displacementAtr = bodySize / atr;
    const rvol = cur.volume / avgVol;
    if (
      displacementAtr < OB_FSM_PARAMS.minDisplacementAtr ||
      rvol < OB_FSM_PARAMS.minRelativeVolume
    ) {
      continue;
    }

    const prevTwo = i >= 2 ? candles[i - 2] : undefined;
    const isBullishDisp = cur.close > cur.open && prev.close < prev.open;
    const isBearishDisp = cur.close < cur.open && prev.close > prev.open;
    if (!isBullishDisp && !isBearishDisp) continue;

    const fvgOverlap = Boolean(
      prevTwo &&
        ((isBullishDisp && cur.low > prevTwo.high) || (isBearishDisp && cur.high < prevTwo.low))
    );

    const normDisp = clamp((displacementAtr - 1.5) / 2.0, 0, 1);
    const normVol = clamp((rvol - 1.2) / 2.0, 0, 1);
    const qualityQ = Number((0.45 * normDisp + 0.30 * normVol + 0.25 * (fvgOverlap ? 1 : 0)).toFixed(4));
    const direction: OrderBlockDirection = isBullishDisp ? 'BULLISH' : 'BEARISH';
    const zoneLow = prev.low;
    const zoneHigh = prev.high;
    const zoneMid = Number(((zoneLow + zoneHigh) / 2).toFixed(6));
    const obId = `OB-${symbol.replace(/[^A-Z0-9]/gi, '')}-${timeframe}-${i}-${direction[0]}`;
    const inputHash = sha256Hex(`${obId}:${prev.time}:${zoneLow}:${zoneHigh}:${cur.close}:${qualityQ}`).slice(0, 16);

    zones.push({
      obId,
      symbol,
      timeframe,
      direction,
      state: 'FRESH_UNMITIGATED',
      zoneLow,
      zoneHigh,
      zoneMid,
      originBarIndex: i - 1,
      originTime: prev.time,
      displacementBarIndex: i,
      displacementAtrMultiple: Number(displacementAtr.toFixed(2)),
      relativeVolume: Number(rvol.toFixed(2)),
      fvgOverlap,
      qualityQ,
      maxPenetrationRatio: 0,
      retestTouches: 0,
      breakerWaitBars: 0,
      lastUpdatedBarIndex: i,
      stateHistory: [
        {
          barIndex: i,
          from: 'CREATED',
          to: 'FRESH_UNMITIGATED',
          reason: `Origin ${prev.close < prev.open ? 'bearish' : 'bullish'} candle followed by ${displacementAtr.toFixed(2)}x ATR (${rvol.toFixed(2)}x RVOL) displacement.`,
        },
      ],
      inputHash,
    });
  }

  return zones;
}
