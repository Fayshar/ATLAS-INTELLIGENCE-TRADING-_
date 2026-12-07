// Pure Domain Layer — Smart Money Concepts (SMC) & Market Structure Engine
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import type { Candle } from '../types/atlas.ts';
import { sha256Hex } from './auditChain.ts';
import { canonicalJsonStringify } from './contracts.ts';
import {
  type FiveBoxObChecklist,
  type OrderBlockZoneRecord,
  detectOrderBlocksCausal,
} from './ciee/orderBlockFsm.ts';

export type SmcLiquidityPoolType =
  | 'BULLISH_TRENDLINE_LIQUIDITY'
  | 'BEARISH_TRENDLINE_LIQUIDITY'
  | 'EQUAL_HIGHS_BSL'
  | 'EQUAL_LOWS_SSL';

export interface SmcLiquidityPool {
  poolId: string;
  poolType: SmcLiquidityPoolType;
  side: 'BUY_SIDE_ABOVE' | 'SELL_SIDE_BELOW';
  anchorPrice: number;
  slopePerBar: number;
  touchCount: number;
  barIndices: number[];
  swept: boolean;
  sweptBarIndex: number | null;
  status: 'INTACT' | 'SWEPT_TRAP' | 'BROKEN_TWO_CLOSE';
}

export interface SmcProtectedSwing {
  swingType: 'PROTECTED_LOW' | 'PROTECTED_HIGH';
  price: number;
  originBarIndex: number;
  originTime: string;
  confirmedByBosBarIndex: number;
  confirmedByBosPrice: number;
  broken: boolean;
  brokenBarIndex: number | null;
}

export type TwoCloseBreakoutStatus =
  | 'CONFIRMED_TWO_CLOSE_BREAKOUT'
  | 'TRAP_STOP_RUN'
  | 'UNRESOLVED_INTRABAR'
  | 'NO_BREAKOUT_ATTEMPT';

export interface TwoCloseBreakoutAssessment {
  levelLabel: string;
  boundaryPrice: number;
  directionAttempt: 'BULLISH_ABOVE' | 'BEARISH_BELOW' | 'NONE';
  status: TwoCloseBreakoutStatus;
  consecutiveClosesBeyond: number;
  wickPierced: boolean;
  evaluatedBarIndex: number;
  explanation: string;
}

export interface SmcFairValueGap {
  fvgId: string;
  direction: 'BULLISH' | 'BEARISH';
  zoneLow: number;
  zoneHigh: number;
  midPrice: number;
  barIndex: number;
  time: string;
  mitigated: boolean;
}

export interface SmcRejectionBlock {
  rjbId: string;
  direction: 'BULLISH_REJECT_LOW' | 'BEARISH_REJECT_HIGH';
  wickExtremePrice: number;
  bodyBoundaryPrice: number;
  wickToBodyRatio: number;
  barIndex: number;
  time: string;
  piercedLevelLabel: string | null;
}

export interface SmcStructureEvent {
  eventId: string;
  eventType: 'BOS_BULLISH' | 'BOS_BEARISH' | 'CHOCH_BULLISH' | 'CHOCH_BEARISH';
  barIndex: number;
  time: string;
  brokenPrice: number;
  closePrice: number;
  priorProtectedLevel: number | null;
}

export interface SmcPreTradeWorkflowStep {
  stepNumber: 1 | 2 | 3 | 4 | 5;
  title: string;
  status: 'COMPLETE' | 'PENDING' | 'WARNING' | 'ABSTAIN';
  finding: string;
}

export interface SmcMarketStructureSnapshot {
  schemaVersion: '1.0.0';
  symbol: string;
  timeframe: string;
  barsAnalyzed: number;
  structuralBias: 'BULLISH' | 'BEARISH' | 'RANGE_NEUTRAL' | 'INSUFFICIENT_DATA';
  higherTimeframeBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  protectedLow: SmcProtectedSwing | null;
  protectedHigh: SmcProtectedSwing | null;
  activeInvalidationPrice: number | null;
  liquidityPools: SmcLiquidityPool[];
  twoCloseBreakouts: TwoCloseBreakoutAssessment[];
  structureEvents: SmcStructureEvent[];
  fairValueGaps: SmcFairValueGap[];
  rejectionBlocks: SmcRejectionBlock[];
  orderBlocks: OrderBlockZoneRecord[];
  qualifiedFiveBoxObs: Array<{
    obId: string;
    direction: 'BULLISH' | 'BEARISH';
    state: OrderBlockZoneRecord['state'];
    zoneLow: number;
    zoneHigh: number;
    checklist: FiveBoxObChecklist;
  }>;
  preTradeWorkflow: SmcPreTradeWorkflowStep[];
  criticalFactCheckNotes: string[];
  snapshotHash: string;
}

function computeSmcAtr(candles: Candle[], period = 14): number {
  if (candles.length < 2) {
    return Math.max(1e-9, (candles[0]?.high ?? 1) - (candles[0]?.low ?? 0));
  }
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let cnt = 0;
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
    cnt += 1;
  }
  return Math.max(1e-9, sum / Math.max(1, cnt));
}

function computeSmaClose(candles: Candle[], period: number): number | null {
  if (candles.length < period) return null;
  let sum = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    sum += candles[i].close;
  }
  return sum / period;
}

/**
 * Evaluates the Two-Close Breakout vs Liquidity Trap rule strictly causally over closed candles [0..n-1].
 */
export function evaluateTwoCloseBreakout(params: {
  candles: Candle[];
  boundaryPrice: number;
  direction: 'ABOVE' | 'BELOW';
  levelLabel: string;
}): TwoCloseBreakoutAssessment {
  const { candles, boundaryPrice, direction, levelLabel } = params;
  if (candles.length === 0) {
    return {
      levelLabel,
      boundaryPrice,
      directionAttempt: 'NONE',
      status: 'NO_BREAKOUT_ATTEMPT',
      consecutiveClosesBeyond: 0,
      wickPierced: false,
      evaluatedBarIndex: -1,
      explanation: 'No candles available for two-close evaluation.',
    };
  }

  const lastIdx = candles.length - 1;
  const last = candles[lastIdx];
  const prev = lastIdx > 0 ? candles[lastIdx - 1] : null;

  if (direction === 'ABOVE') {
    const lastCloseAbove = last.close > boundaryPrice;
    const prevCloseAbove = prev ? prev.close > boundaryPrice : false;
    const lastWickAbove = last.high > boundaryPrice && last.close <= boundaryPrice;
    const prevTrap = prev ? prev.high > boundaryPrice && prev.close <= boundaryPrice : false;
    const failedFollowThrough = prev && prev.close > boundaryPrice && last.close <= boundaryPrice;

    if (prevCloseAbove && lastCloseAbove) {
      return {
        levelLabel,
        boundaryPrice,
        directionAttempt: 'BULLISH_ABOVE',
        status: 'CONFIRMED_TWO_CLOSE_BREAKOUT',
        consecutiveClosesBeyond: 2,
        wickPierced: true,
        evaluatedBarIndex: lastIdx,
        explanation: `Two consecutive confirmed closes above ${levelLabel} (${boundaryPrice}). Structural acceptance confirmed.`,
      };
    }
    if (failedFollowThrough || lastWickAbove || (prevTrap && !lastCloseAbove)) {
      return {
        levelLabel,
        boundaryPrice,
        directionAttempt: 'BULLISH_ABOVE',
        status: 'TRAP_STOP_RUN',
        consecutiveClosesBeyond: 0,
        wickPierced: true,
        evaluatedBarIndex: lastIdx,
        explanation: `Price pierced above ${levelLabel} (${boundaryPrice}) but closed back inside; classified as TRAP_STOP_RUN (buy-side sweep).`,
      };
    }
    if (lastCloseAbove) {
      return {
        levelLabel,
        boundaryPrice,
        directionAttempt: 'BULLISH_ABOVE',
        status: 'UNRESOLVED_INTRABAR',
        consecutiveClosesBeyond: 1,
        wickPierced: true,
        evaluatedBarIndex: lastIdx,
        explanation: `Single close above ${levelLabel} (${boundaryPrice}); awaiting second consecutive close before confirming breakout.`,
      };
    }
    return {
      levelLabel,
      boundaryPrice,
      directionAttempt: 'NONE',
      status: 'NO_BREAKOUT_ATTEMPT',
      consecutiveClosesBeyond: 0,
      wickPierced: false,
      evaluatedBarIndex: lastIdx,
      explanation: `Price remains below ${levelLabel} (${boundaryPrice}).`,
    };
  }

  // BELOW
  const lastCloseBelow = last.close < boundaryPrice;
  const prevCloseBelow = prev ? prev.close < boundaryPrice : false;
  const lastWickBelow = last.low < boundaryPrice && last.close >= boundaryPrice;
  const prevTrap = prev ? prev.low < boundaryPrice && prev.close >= boundaryPrice : false;
  const failedFollowThrough = prev && prev.close < boundaryPrice && last.close >= boundaryPrice;

  if (prevCloseBelow && lastCloseBelow) {
    return {
      levelLabel,
      boundaryPrice,
      directionAttempt: 'BEARISH_BELOW',
      status: 'CONFIRMED_TWO_CLOSE_BREAKOUT',
      consecutiveClosesBeyond: 2,
      wickPierced: true,
      evaluatedBarIndex: lastIdx,
      explanation: `Two consecutive confirmed closes below ${levelLabel} (${boundaryPrice}). Bearish structural acceptance confirmed.`,
    };
  }
  if (failedFollowThrough || lastWickBelow || (prevTrap && !lastCloseBelow)) {
    return {
      levelLabel,
      boundaryPrice,
      directionAttempt: 'BEARISH_BELOW',
      status: 'TRAP_STOP_RUN',
      consecutiveClosesBeyond: 0,
      wickPierced: true,
      evaluatedBarIndex: lastIdx,
      explanation: `Price pierced below ${levelLabel} (${boundaryPrice}) but closed back inside; classified as TRAP_STOP_RUN (sell-side sweep).`,
    };
  }
  if (lastCloseBelow) {
    return {
      levelLabel,
      boundaryPrice,
      directionAttempt: 'BEARISH_BELOW',
      status: 'UNRESOLVED_INTRABAR',
      consecutiveClosesBeyond: 1,
      wickPierced: true,
      evaluatedBarIndex: lastIdx,
      explanation: `Single close below ${levelLabel} (${boundaryPrice}); awaiting second consecutive close before confirming breakdown.`,
    };
  }
  return {
    levelLabel,
    boundaryPrice,
    directionAttempt: 'NONE',
    status: 'NO_BREAKOUT_ATTEMPT',
    consecutiveClosesBeyond: 0,
    wickPierced: false,
    evaluatedBarIndex: lastIdx,
    explanation: `Price remains above ${levelLabel} (${boundaryPrice}).`,
  };
}

/**
 * Pure causal SMC Market Structure evaluator incorporating:
 * - Four primary liquidity pools (Bullish/Bearish trendline liquidity, EQH, EQL)
 * - Protected Low & Protected High structural swing filtering (ignores internal noise)
 * - Two-Close Breakout vs Liquidity Trap rule
 * - Rejection Blocks (RJB), Fair Value Gaps (FVG), BOS/CHOCH
 * - Five-Box Order Block Qualification Checklist
 * - 5-Step Pre-Trade Workflow & Critical Fact-Check Epistemic Notes
 */
export function evaluateSmcMarketStructure(params: {
  symbol: string;
  timeframe: string;
  candles: Candle[];
  higherTimeframeBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  referenceLevels?: Array<{ label: string; price: number; direction: 'ABOVE' | 'BELOW' }>;
}): SmcMarketStructureSnapshot {
  const { symbol, timeframe, candles } = params;
  const criticalFactCheckNotes = [
    'OHLCV candle data cannot verify institutional intent ("big seller trap" or exact retail stop-cluster size) without L2/L3 orderbook or exchange positioning telemetry.',
    'Two-Close Breakout confirmation and Protected Low/High boundaries are timeframe-relative structural filters, not stand-alone guarantees of profit.',
    'Rejection Blocks (RJB) and Order Blocks require higher-timeframe alignment and Risk Guardian sizing authorization prior to paper execution.',
  ];

  if (candles.length < 12) {
    const emptyCore = { symbol, timeframe, bars: candles.length, status: 'INSUFFICIENT_DATA' };
    return {
      schemaVersion: '1.0.0',
      symbol,
      timeframe,
      barsAnalyzed: candles.length,
      structuralBias: 'INSUFFICIENT_DATA',
      higherTimeframeBias: params.higherTimeframeBias ?? 'NEUTRAL',
      protectedLow: null,
      protectedHigh: null,
      activeInvalidationPrice: null,
      liquidityPools: [],
      twoCloseBreakouts: [],
      structureEvents: [],
      fairValueGaps: [],
      rejectionBlocks: [],
      orderBlocks: [],
      qualifiedFiveBoxObs: [],
      preTradeWorkflow: [
        { stepNumber: 1, title: 'HTF Bias & Zones', status: 'ABSTAIN', finding: `Insufficient candles (${candles.length} < 12).` },
        { stepNumber: 2, title: 'Liquidity Pools', status: 'PENDING', finding: 'Awaiting minimum lookback depth.' },
        { stepNumber: 3, title: 'Event Resolution (Two-Close Rule)', status: 'PENDING', finding: 'Awaiting breakout or sweep.' },
        { stepNumber: 4, title: '5-Box OB / FVG / RJB Confluence', status: 'PENDING', finding: 'Awaiting structural confirmation.' },
        { stepNumber: 5, title: 'Hard Invalidation', status: 'ABSTAIN', finding: 'Protected swing not established.' },
      ],
      criticalFactCheckNotes,
      snapshotHash: sha256Hex(canonicalJsonStringify(emptyCore)).slice(0, 16),
    };
  }

  const atr = computeSmcAtr(candles, 14);
  const swingRadius = 2;
  const swingHighs: Array<{ barIndex: number; price: number; time: string }> = [];
  const swingLows: Array<{ barIndex: number; price: number; time: string }> = [];

  for (let i = swingRadius; i < candles.length - swingRadius; i++) {
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= swingRadius; k++) {
      if (candles[i].high <= candles[i - k].high || candles[i].high < candles[i + k].high) {
        isHigh = false;
      }
      if (candles[i].low >= candles[i - k].low || candles[i].low > candles[i + k].low) {
        isLow = false;
      }
    }
    if (isHigh) swingHighs.push({ barIndex: i, price: candles[i].high, time: candles[i].time });
    if (isLow) swingLows.push({ barIndex: i, price: candles[i].low, time: candles[i].time });
  }

  // Causal Protected Low / Protected High & BOS / CHOCH state machine
  let structuralBias: 'BULLISH' | 'BEARISH' | 'RANGE_NEUTRAL' = 'RANGE_NEUTRAL';
  let majorSwingHigh = swingHighs[0] ?? {
    barIndex: 0,
    price: candles[0].high,
    time: candles[0].time,
  };
  let majorSwingLow = swingLows[0] ?? {
    barIndex: 0,
    price: candles[0].low,
    time: candles[0].time,
  };
  let protectedLow = null as SmcProtectedSwing | null;
  let protectedHigh = null as SmcProtectedSwing | null;
  const structureEvents: SmcStructureEvent[] = [];

  // Track lowest low since last majorSwingHigh and highest high since last majorSwingLow
  let pendingLowOrigin = {
    barIndex: majorSwingLow.barIndex,
    price: majorSwingLow.price,
    time: majorSwingLow.time,
  };
  let pendingHighOrigin = {
    barIndex: majorSwingHigh.barIndex,
    price: majorSwingHigh.price,
    time: majorSwingHigh.time,
  };

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];

    // Update running extreme origins
    if (bar.low <= pendingLowOrigin.price) {
      pendingLowOrigin = { barIndex: i, price: bar.low, time: bar.time };
    }
    if (bar.high >= pendingHighOrigin.price) {
      pendingHighOrigin = { barIndex: i, price: bar.high, time: bar.time };
    }

    // Confirmed close above prior major swing high -> BOS / CHOCH Bullish & promotes Protected Low!
    if (bar.close > majorSwingHigh.price && i > majorSwingHigh.barIndex) {
      const isChoch = structuralBias === 'BEARISH' || Boolean(protectedHigh && !protectedHigh.broken);
      if (protectedHigh && !protectedHigh.broken && bar.close > protectedHigh.price) {
        protectedHigh = { ...protectedHigh, broken: true, brokenBarIndex: i };
      }
      structureEvents.push({
        eventId: `STR-B-${i}`,
        eventType: isChoch ? 'CHOCH_BULLISH' : 'BOS_BULLISH',
        barIndex: i,
        time: bar.time,
        brokenPrice: majorSwingHigh.price,
        closePrice: bar.close,
        priorProtectedLevel: protectedHigh?.price ?? null,
      });
      protectedLow = {
        swingType: 'PROTECTED_LOW',
        price: pendingLowOrigin.price,
        originBarIndex: pendingLowOrigin.barIndex,
        originTime: pendingLowOrigin.time,
        confirmedByBosBarIndex: i,
        confirmedByBosPrice: majorSwingHigh.price,
        broken: false,
        brokenBarIndex: null,
      };
      structuralBias = 'BULLISH';
      // New major swing high becomes next confirmed pivot or bar high
      majorSwingHigh = { barIndex: i, price: bar.high, time: bar.time };
      pendingHighOrigin = { barIndex: i, price: bar.high, time: bar.time };
    }

    // Confirmed close below prior major swing low -> BOS / CHOCH Bearish & promotes Protected High!
    if (bar.close < majorSwingLow.price && i > majorSwingLow.barIndex) {
      const isChoch = structuralBias === 'BULLISH' || Boolean(protectedLow && !protectedLow.broken);
      if (protectedLow && !protectedLow.broken && bar.close < protectedLow.price) {
        protectedLow = { ...protectedLow, broken: true, brokenBarIndex: i };
      }
      structureEvents.push({
        eventId: `STR-S-${i}`,
        eventType: isChoch ? 'CHOCH_BEARISH' : 'BOS_BEARISH',
        barIndex: i,
        time: bar.time,
        brokenPrice: majorSwingLow.price,
        closePrice: bar.close,
        priorProtectedLevel: protectedLow?.price ?? null,
      });
      protectedHigh = {
        swingType: 'PROTECTED_HIGH',
        price: pendingHighOrigin.price,
        originBarIndex: pendingHighOrigin.barIndex,
        originTime: pendingHighOrigin.time,
        confirmedByBosBarIndex: i,
        confirmedByBosPrice: majorSwingLow.price,
        broken: false,
        brokenBarIndex: null,
      };
      structuralBias = 'BEARISH';
      majorSwingLow = { barIndex: i, price: bar.low, time: bar.time };
      pendingLowOrigin = { barIndex: i, price: bar.low, time: bar.time };
    }

    // Also update broken status if current Protected Low / Protected High is closed through
    if (protectedLow && !protectedLow.broken && i > protectedLow.confirmedByBosBarIndex && bar.close < protectedLow.price) {
      protectedLow = { ...protectedLow, broken: true, brokenBarIndex: i };
      structuralBias = 'BEARISH';
    }
    if (protectedHigh && !protectedHigh.broken && i > protectedHigh.confirmedByBosBarIndex && bar.close > protectedHigh.price) {
      protectedHigh = { ...protectedHigh, broken: true, brokenBarIndex: i };
      structuralBias = 'BULLISH';
    }
  }

  // Build Four Primary Liquidity Pools
  const liquidityPools: SmcLiquidityPool[] = [];
  const eqTol = atr * 0.25;

  // 1. Equal Highs (BSL)
  for (let a = 0; a < swingHighs.length; a++) {
    for (let b = a + 1; b < swingHighs.length; b++) {
      if (Math.abs(swingHighs[a].price - swingHighs[b].price) <= eqTol && swingHighs[b].barIndex - swingHighs[a].barIndex >= 3) {
        const anchor = Number(Math.max(swingHighs[a].price, swingHighs[b].price).toFixed(6));
        const evalRes = evaluateTwoCloseBreakout({
          candles: candles.slice(swingHighs[b].barIndex),
          boundaryPrice: anchor,
          direction: 'ABOVE',
          levelLabel: `EQH@${anchor}`,
        });
        const sweptIdx = candles.findIndex(
          (c, idx) => idx > swingHighs[b].barIndex && c.high > anchor
        );
        liquidityPools.push({
          poolId: `EQH-${swingHighs[a].barIndex}-${swingHighs[b].barIndex}`,
          poolType: 'EQUAL_HIGHS_BSL',
          side: 'BUY_SIDE_ABOVE',
          anchorPrice: anchor,
          slopePerBar: 0,
          touchCount: 2,
          barIndices: [swingHighs[a].barIndex, swingHighs[b].barIndex],
          swept: sweptIdx >= 0,
          sweptBarIndex: sweptIdx >= 0 ? sweptIdx : null,
          status:
            evalRes.status === 'CONFIRMED_TWO_CLOSE_BREAKOUT'
              ? 'BROKEN_TWO_CLOSE'
              : sweptIdx >= 0
              ? 'SWEPT_TRAP'
              : 'INTACT',
        });
        break;
      }
    }
  }

  // 2. Equal Lows (SSL)
  for (let a = 0; a < swingLows.length; a++) {
    for (let b = a + 1; b < swingLows.length; b++) {
      if (Math.abs(swingLows[a].price - swingLows[b].price) <= eqTol && swingLows[b].barIndex - swingLows[a].barIndex >= 3) {
        const anchor = Number(Math.min(swingLows[a].price, swingLows[b].price).toFixed(6));
        const evalRes = evaluateTwoCloseBreakout({
          candles: candles.slice(swingLows[b].barIndex),
          boundaryPrice: anchor,
          direction: 'BELOW',
          levelLabel: `EQL@${anchor}`,
        });
        const sweptIdx = candles.findIndex(
          (c, idx) => idx > swingLows[b].barIndex && c.low < anchor
        );
        liquidityPools.push({
          poolId: `EQL-${swingLows[a].barIndex}-${swingLows[b].barIndex}`,
          poolType: 'EQUAL_LOWS_SSL',
          side: 'SELL_SIDE_BELOW',
          anchorPrice: anchor,
          slopePerBar: 0,
          touchCount: 2,
          barIndices: [swingLows[a].barIndex, swingLows[b].barIndex],
          swept: sweptIdx >= 0,
          sweptBarIndex: sweptIdx >= 0 ? sweptIdx : null,
          status:
            evalRes.status === 'CONFIRMED_TWO_CLOSE_BREAKOUT'
              ? 'BROKEN_TWO_CLOSE'
              : sweptIdx >= 0
              ? 'SWEPT_TRAP'
              : 'INTACT',
        });
        break;
      }
    }
  }

  // 3. Bullish Trendline Liquidity (higher lows holding slope > 0)
  if (swingLows.length >= 2) {
    const l1 = swingLows[Math.max(0, swingLows.length - 3)];
    const l2 = swingLows[swingLows.length - 1];
    if (l2.barIndex > l1.barIndex && l2.price > l1.price) {
      const slope = (l2.price - l1.price) / (l2.barIndex - l1.barIndex);
      const projectedEnd = Number((l2.price + slope * (candles.length - 1 - l2.barIndex)).toFixed(6));
      const sweptIdx = candles.findIndex((c, idx) => {
        if (idx <= l2.barIndex) return false;
        const linePrice = l1.price + slope * (idx - l1.barIndex);
        return c.low < linePrice;
      });
      liquidityPools.push({
        poolId: `BTL-${l1.barIndex}-${l2.barIndex}`,
        poolType: 'BULLISH_TRENDLINE_LIQUIDITY',
        side: 'SELL_SIDE_BELOW',
        anchorPrice: projectedEnd,
        slopePerBar: Number(slope.toFixed(6)),
        touchCount: 2,
        barIndices: [l1.barIndex, l2.barIndex],
        swept: sweptIdx >= 0,
        sweptBarIndex: sweptIdx >= 0 ? sweptIdx : null,
        status: sweptIdx >= 0 ? 'SWEPT_TRAP' : 'INTACT',
      });
    }
  }

  // 4. Bearish Trendline Liquidity (lower highs holding slope < 0)
  if (swingHighs.length >= 2) {
    const h1 = swingHighs[Math.max(0, swingHighs.length - 3)];
    const h2 = swingHighs[swingHighs.length - 1];
    if (h2.barIndex > h1.barIndex && h2.price < h1.price) {
      const slope = (h2.price - h1.price) / (h2.barIndex - h1.barIndex);
      const projectedEnd = Number((h2.price + slope * (candles.length - 1 - h2.barIndex)).toFixed(6));
      const sweptIdx = candles.findIndex((c, idx) => {
        if (idx <= h2.barIndex) return false;
        const linePrice = h1.price + slope * (idx - h1.barIndex);
        return c.high > linePrice;
      });
      liquidityPools.push({
        poolId: `STL-${h1.barIndex}-${h2.barIndex}`,
        poolType: 'BEARISH_TRENDLINE_LIQUIDITY',
        side: 'BUY_SIDE_ABOVE',
        anchorPrice: projectedEnd,
        slopePerBar: Number(slope.toFixed(6)),
        touchCount: 2,
        barIndices: [h1.barIndex, h2.barIndex],
        swept: sweptIdx >= 0,
        sweptBarIndex: sweptIdx >= 0 ? sweptIdx : null,
        status: sweptIdx >= 0 ? 'SWEPT_TRAP' : 'INTACT',
      });
    }
  }

  // Fair Value Gaps (FVG)
  const fairValueGaps: SmcFairValueGap[] = [];
  for (let i = 2; i < candles.length; i++) {
    const a = candles[i - 2];
    const c = candles[i];
    if (c.low > a.high) {
      const mid = Number(((a.high + c.low) / 2).toFixed(6));
      const mitigated = candles.slice(i + 1).some((f) => f.low <= a.high);
      fairValueGaps.push({
        fvgId: `FVG-B-${i}`,
        direction: 'BULLISH',
        zoneLow: a.high,
        zoneHigh: c.low,
        midPrice: mid,
        barIndex: i,
        time: c.time,
        mitigated,
      });
    } else if (c.high < a.low) {
      const mid = Number(((c.high + a.low) / 2).toFixed(6));
      const mitigated = candles.slice(i + 1).some((f) => f.high >= a.low);
      fairValueGaps.push({
        fvgId: `FVG-S-${i}`,
        direction: 'BEARISH',
        zoneLow: c.high,
        zoneHigh: a.low,
        midPrice: mid,
        barIndex: i,
        time: c.time,
        mitigated,
      });
    }
  }

  // Rejection Blocks (RJB): elongated wicks piercing level while bodies stay bounded inside
  const rejectionBlocks: SmcRejectionBlock[] = [];
  for (let i = Math.max(1, candles.length - 30); i < candles.length; i++) {
    const c = candles[i];
    const range = Math.max(1e-9, c.high - c.low);
    const body = Math.max(1e-9, Math.abs(c.close - c.open));
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;

    if (upperWick >= range * 0.5 && upperWick / body >= 1.35) {
      const piercedPool = liquidityPools.find(
        (p) => p.side === 'BUY_SIDE_ABOVE' && c.high > p.anchorPrice && Math.max(c.open, c.close) <= p.anchorPrice
      );
      rejectionBlocks.push({
        rjbId: `RJB-H-${i}`,
        direction: 'BEARISH_REJECT_HIGH',
        wickExtremePrice: c.high,
        bodyBoundaryPrice: Math.max(c.open, c.close),
        wickToBodyRatio: Number((upperWick / body).toFixed(2)),
        barIndex: i,
        time: c.time,
        piercedLevelLabel: piercedPool ? piercedPool.poolId : null,
      });
    }
    if (lowerWick >= range * 0.5 && lowerWick / body >= 1.35) {
      const piercedPool = liquidityPools.find(
        (p) => p.side === 'SELL_SIDE_BELOW' && c.low < p.anchorPrice && Math.min(c.open, c.close) >= p.anchorPrice
      );
      rejectionBlocks.push({
        rjbId: `RJB-L-${i}`,
        direction: 'BULLISH_REJECT_LOW',
        wickExtremePrice: c.low,
        bodyBoundaryPrice: Math.min(c.open, c.close),
        wickToBodyRatio: Number((lowerWick / body).toFixed(2)),
        barIndex: i,
        time: c.time,
        piercedLevelLabel: piercedPool ? piercedPool.poolId : null,
      });
    }
  }

  // Higher-Timeframe Bias (explicit override or SMA50 trend fallback)
  const sma50 = computeSmaClose(candles, Math.min(50, candles.length));
  const lastClose = candles[candles.length - 1].close;
  const derivedHtf: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    sma50 === null
      ? structuralBias === 'BULLISH' || structuralBias === 'BEARISH'
        ? structuralBias
        : 'NEUTRAL'
      : lastClose > sma50 * 1.001
      ? 'BULLISH'
      : lastClose < sma50 * 0.999
      ? 'BEARISH'
      : 'NEUTRAL';
  const higherTimeframeBias = params.higherTimeframeBias ?? derivedHtf;

  // Evaluate Two-Close Breakouts against reference levels + most recent EQH/EQL
  const twoCloseBreakouts: TwoCloseBreakoutAssessment[] = [];
  for (const ref of params.referenceLevels ?? []) {
    twoCloseBreakouts.push(
      evaluateTwoCloseBreakout({
        candles,
        boundaryPrice: ref.price,
        direction: ref.direction,
        levelLabel: ref.label,
      })
    );
  }
  const latestEqh = [...liquidityPools].reverse().find((p) => p.poolType === 'EQUAL_HIGHS_BSL');
  if (latestEqh) {
    twoCloseBreakouts.push(
      evaluateTwoCloseBreakout({
        candles,
        boundaryPrice: latestEqh.anchorPrice,
        direction: 'ABOVE',
        levelLabel: latestEqh.poolId,
      })
    );
  }
  const latestEql = [...liquidityPools].reverse().find((p) => p.poolType === 'EQUAL_LOWS_SSL');
  if (latestEql) {
    twoCloseBreakouts.push(
      evaluateTwoCloseBreakout({
        candles,
        boundaryPrice: latestEql.anchorPrice,
        direction: 'BELOW',
        levelLabel: latestEql.poolId,
      })
    );
  }

  // Five-Box Order Block Qualification Checklist
  const orderBlocks = detectOrderBlocksCausal(candles, symbol, timeframe);
  const qualifiedFiveBoxObs = orderBlocks
    .filter((ob) => ob.state !== 'EXHAUSTED_INVALIDATED')
    .map((ob) => {
      const strongDisplacement = ob.displacementAtrMultiple >= 1.5;
      const priorLiquiditySweep =
        liquidityPools.some(
          (p) =>
            p.swept &&
            p.sweptBarIndex !== null &&
            p.sweptBarIndex <= ob.displacementBarIndex &&
            p.sweptBarIndex >= Math.max(0, ob.originBarIndex - 12)
        ) ||
        rejectionBlocks.some(
          (r) =>
            r.barIndex <= ob.originBarIndex &&
            r.barIndex >= Math.max(0, ob.originBarIndex - 6) &&
            ((ob.direction === 'BULLISH' && r.direction === 'BULLISH_REJECT_LOW') ||
              (ob.direction === 'BEARISH' && r.direction === 'BEARISH_REJECT_HIGH'))
        );
      const breakOfStructure = structureEvents.some(
        (ev) =>
          ev.barIndex >= ob.displacementBarIndex &&
          ev.barIndex <= ob.displacementBarIndex + 6 &&
          ((ob.direction === 'BULLISH' && (ev.eventType === 'BOS_BULLISH' || ev.eventType === 'CHOCH_BULLISH')) ||
            (ob.direction === 'BEARISH' && (ev.eventType === 'BOS_BEARISH' || ev.eventType === 'CHOCH_BEARISH')))
      );
      const engineeredLiquidityOnReturn = liquidityPools.some((p) => {
        const latestTouch = p.barIndices[p.barIndices.length - 1] ?? 0;
        if (latestTouch < ob.originBarIndex) return false;
        return ob.direction === 'BULLISH' ? p.anchorPrice > ob.zoneHigh : p.anchorPrice < ob.zoneLow;
      });
      const higherTimeframeAlignment =
        higherTimeframeBias === 'NEUTRAL'
          ? false
          : ob.direction === higherTimeframeBias;

      const boxes = [
        strongDisplacement,
        priorLiquiditySweep,
        breakOfStructure,
        engineeredLiquidityOnReturn,
        higherTimeframeAlignment,
      ];
      const score = boxes.filter(Boolean).length;
      const checklist: FiveBoxObChecklist = {
        strongDisplacement,
        priorLiquiditySweep,
        breakOfStructure,
        engineeredLiquidityOnReturn,
        higherTimeframeAlignment,
        score,
        qualified: score >= 4,
        summary: `${score}/5 boxes (${[
          strongDisplacement ? 'Displacement' : null,
          priorLiquiditySweep ? 'Sweep' : null,
          breakOfStructure ? 'BOS/CHOCH' : null,
          engineeredLiquidityOnReturn ? 'Inducement' : null,
          higherTimeframeAlignment ? 'HTF-Aligned' : null,
        ]
          .filter(Boolean)
          .join(', ') || 'None'})`,
      };
      return {
        obId: ob.obId,
        direction: ob.direction,
        state: ob.state,
        zoneLow: ob.zoneLow,
        zoneHigh: ob.zoneHigh,
        checklist,
      };
    });

  const activeInvalidationPrice =
    structuralBias === 'BULLISH' && protectedLow && !protectedLow.broken
      ? protectedLow.price
      : structuralBias === 'BEARISH' && protectedHigh && !protectedHigh.broken
      ? protectedHigh.price
      : protectedLow?.price ?? protectedHigh?.price ?? null;

  const hasConfirmedBreak = twoCloseBreakouts.some((b) => b.status === 'CONFIRMED_TWO_CLOSE_BREAKOUT');
  const hasTrap = twoCloseBreakouts.some((b) => b.status === 'TRAP_STOP_RUN');
  const topQualifiedOb = [...qualifiedFiveBoxObs].sort((a, b) => b.checklist.score - a.checklist.score)[0];

  const preTradeWorkflow: SmcPreTradeWorkflowStep[] = [
    {
      stepNumber: 1,
      title: 'HTF Bias & Structural Zones',
      status: higherTimeframeBias !== 'NEUTRAL' ? 'COMPLETE' : 'WARNING',
      finding: `HTF=${higherTimeframeBias}, LTF Structure=${structuralBias} (${structureEvents.length} BOS/CHOCH events).`,
    },
    {
      stepNumber: 2,
      title: 'Liquidity Pools',
      status: liquidityPools.length > 0 ? 'COMPLETE' : 'WARNING',
      finding:
        liquidityPools.length > 0
          ? `${liquidityPools.length} pool(s) mapped (${liquidityPools.map((p) => p.poolType).slice(0, 3).join(', ')}).`
          : 'No multi-touch Equal Highs/Lows or trendline pools identified.',
    },
    {
      stepNumber: 3,
      title: 'Event Resolution (Two-Close vs Trap)',
      status: hasConfirmedBreak || hasTrap ? 'COMPLETE' : 'PENDING',
      finding: hasConfirmedBreak
        ? 'Two-close breakout confirmed on active boundary.'
        : hasTrap
        ? 'Liquidity trap stop-run detected (wick sweep back inside range).'
        : 'No confirmed two-close breakout or sweep trap yet.',
    },
    {
      stepNumber: 4,
      title: '5-Box OB, FVG & RJB Confluence',
      status: topQualifiedOb && topQualifiedOb.checklist.qualified ? 'COMPLETE' : 'WARNING',
      finding: topQualifiedOb
        ? `${topQualifiedOb.obId} (${topQualifiedOb.direction}): ${topQualifiedOb.checklist.summary} · ${fairValueGaps.filter((g) => !g.mitigated).length} open FVG · ${rejectionBlocks.length} RJB.`
        : `No active 5-box qualified Order Block yet (${fairValueGaps.filter((g) => !g.mitigated).length} open FVG, ${rejectionBlocks.length} RJB).`,
    },
    {
      stepNumber: 5,
      title: 'Hard Invalidation',
      status: activeInvalidationPrice !== null ? 'COMPLETE' : 'ABSTAIN',
      finding:
        activeInvalidationPrice !== null
          ? `Hard structural invalidation anchored at ${activeInvalidationPrice} (${structuralBias === 'BULLISH' ? 'Protected Low' : 'Protected High'}).`
          : 'No unviolated Protected Low/High established; hold WAIT/NO-TRADE.',
    },
  ];

  const snapshotCore = {
    symbol,
    timeframe,
    barsAnalyzed: candles.length,
    structuralBias,
    higherTimeframeBias,
    protectedLowPrice: protectedLow?.price ?? null,
    protectedHighPrice: protectedHigh?.price ?? null,
    poolsCount: liquidityPools.length,
    eventsCount: structureEvents.length,
    obTopScore: topQualifiedOb?.checklist.score ?? 0,
  };

  return {
    schemaVersion: '1.0.0',
    symbol,
    timeframe,
    barsAnalyzed: candles.length,
    structuralBias,
    higherTimeframeBias,
    protectedLow,
    protectedHigh,
    activeInvalidationPrice,
    liquidityPools: liquidityPools.slice(-16),
    twoCloseBreakouts,
    structureEvents: structureEvents.slice(-16),
    fairValueGaps: fairValueGaps.slice(-16),
    rejectionBlocks: rejectionBlocks.slice(-12),
    orderBlocks: orderBlocks.slice(-12),
    qualifiedFiveBoxObs: qualifiedFiveBoxObs.slice(-8),
    preTradeWorkflow,
    criticalFactCheckNotes,
    snapshotHash: sha256Hex(canonicalJsonStringify(snapshotCore)).slice(0, 16),
  };
}

// ============================================================================
// MASTER MATHEMATICAL FORMULA REGISTER — SECTION 2.1–2.8 (CAUSAL SMC & LIQUIDITY)
// ============================================================================

export type VolumeProvenanceTag = 'EXCHANGE_REPORTED' | 'TICK_VOLUME' | 'ESTIMATED' | 'UNAVAILABLE';

export interface CausalSwingPointRecord {
  kind: 'SWING_HIGH' | 'SWING_LOW';
  originBarIndex: number;
  confirmedAtBarIndex: number; // strictly causal: t + k
  price: number;
  originTime: string;
  confirmedTime: string;
}

/**
 * §2.1 Strictly causal swing point detection: records BOTH originBarIndex (t)
 * AND causal confirmedAtBarIndex (t + k) so backtests cannot leak future confirmation.
 */
export function detectSwingPointsStrict(
  candles: Candle[],
  lookbackK: number = 2
): {
  swings: CausalSwingPointRecord[];
  rollingHigh20: number | null;
  rollingLow20: number | null;
} {
  const k = Math.max(1, Math.floor(lookbackK));
  const swings: CausalSwingPointRecord[] = [];
  for (let t = k; t < candles.length - k; t++) {
    let isHigh = true;
    let isLow = true;
    for (let i = 1; i <= k; i++) {
      if (candles[t].high <= candles[t - i].high || candles[t].high < candles[t + i].high) {
        isHigh = false;
      }
      if (candles[t].low >= candles[t - i].low || candles[t].low > candles[t + i].low) {
        isLow = false;
      }
    }
    const confirmedIdx = t + k;
    if (isHigh) {
      swings.push({
        kind: 'SWING_HIGH',
        originBarIndex: t,
        confirmedAtBarIndex: confirmedIdx,
        price: candles[t].high,
        originTime: candles[t].time,
        confirmedTime: candles[confirmedIdx].time,
      });
    }
    if (isLow) {
      swings.push({
        kind: 'SWING_LOW',
        originBarIndex: t,
        confirmedAtBarIndex: confirmedIdx,
        price: candles[t].low,
        originTime: candles[t].time,
        confirmedTime: candles[confirmedIdx].time,
      });
    }
  }
  const win = candles.slice(-20);
  return {
    swings,
    rollingHigh20: win.length > 0 ? Math.max(...win.map((c) => c.high)) : null,
    rollingLow20: win.length > 0 ? Math.min(...win.map((c) => c.low)) : null,
  };
}

/**
 * §2.2 Break distance (signed close vs broken structure level) + operational strength heuristic.
 */
export function computeBreakDistanceAndStrength(params: {
  closePrice: number;
  brokenLevelPrice: number;
  direction: 'BULLISH' | 'BEARISH';
  atr: number;
  bodyMagnitude: number;
  volume?: number;
  volumeMa20?: number;
}): {
  breakDistanceAtr: number | null;
  displacementRatio: number | null;
  heuristicScore: number;
  verificationNote: string;
} {
  if (!Number.isFinite(params.atr) || params.atr <= 1e-12) {
    return {
      breakDistanceAtr: null,
      displacementRatio: null,
      heuristicScore: 0,
      verificationNote: 'HEURISTIC_UNFIT_ZERO_ATR',
    };
  }
  const signedMove =
    params.direction === 'BULLISH'
      ? params.closePrice - params.brokenLevelPrice
      : params.brokenLevelPrice - params.closePrice;
  const breakDistanceAtr = signedMove / params.atr;
  const displacementRatio = params.bodyMagnitude / params.atr;
  const rvol =
    params.volume !== undefined &&
    params.volumeMa20 !== undefined &&
    params.volumeMa20 > 1e-12
      ? params.volume / params.volumeMa20
      : 1;
  // Operational heuristic: equal weights pending empirical walk-forward fitting
  const score = Math.max(
    0,
    Math.min(1, 0.4 * Math.min(1, Math.max(0, breakDistanceAtr / 1.5)) + 0.4 * Math.min(1, displacementRatio / 1.5) + 0.2 * Math.min(1, rvol / 2))
  );
  return {
    breakDistanceAtr: Number(breakDistanceAtr.toFixed(4)),
    displacementRatio: Number(displacementRatio.toFixed(4)),
    heuristicScore: Number(score.toFixed(4)),
    verificationNote: 'OPERATIONAL_HEURISTIC_PENDING_OUT_OF_SAMPLE_FIT',
  };
}

/**
 * §2.5 FVG Fill Fraction: clip((b - P_t) / (b - a), 0, 1) for bullish gap [a, b],
 * or clip((P_t - a) / (b - a), 0, 1) for bearish gap [a, b].
 */
export function computeFvgFillFraction(params: {
  gapLowA: number;
  gapHighB: number;
  currentPrice: number;
  direction: 'BULLISH' | 'BEARISH';
}): number | null {
  const width = params.gapHighB - params.gapLowA;
  if (!Number.isFinite(width) || width <= 1e-12) return null;
  const raw =
    params.direction === 'BULLISH'
      ? (params.gapHighB - params.currentPrice) / width
      : (params.currentPrice - params.gapLowA) / width;
  return Number(Math.max(0, Math.min(1, raw)).toFixed(4));
}

/**
 * §2.6 Order Block Distance, Penetration & Five-Box Heuristic Qualification.
 */
export function evaluateOrderBlockDistanceAndPenetration(params: {
  zoneLow: number;
  zoneHigh: number;
  currentPrice: number;
  direction: 'BULLISH' | 'BEARISH';
  atr: number;
  freshTouchCount: number;
  hasImbalance?: boolean;
  hasStructureBreak?: boolean;
}): {
  signedDistanceAtr: number | null;
  penetrationDepth: number | null;
  isMitigated: boolean;
  heuristicScore: number;
} {
  const width = params.zoneHigh - params.zoneLow;
  const signedDist =
    params.direction === 'BULLISH'
      ? params.currentPrice - params.zoneHigh
      : params.zoneLow - params.currentPrice;
  const signedDistanceAtr =
    Number.isFinite(params.atr) && params.atr > 1e-12
      ? Number((signedDist / params.atr).toFixed(4))
      : null;
  const penetrationDepth =
    Number.isFinite(width) && width > 1e-12
      ? Number(
          Math.max(
            0,
            Math.min(
              1,
              params.direction === 'BULLISH'
                ? (params.zoneHigh - params.currentPrice) / width
                : (params.currentPrice - params.zoneLow) / width
            )
          ).toFixed(4)
        )
      : null;
  const isMitigated =
    params.direction === 'BULLISH'
      ? params.currentPrice < params.zoneLow
      : params.currentPrice > params.zoneHigh;
  const freshTerm = params.freshTouchCount <= 1 ? 1 : Math.max(0, 1 - (params.freshTouchCount - 1) * 0.35);
  const heuristicScore = Number(
    (
      0.35 * freshTerm +
      0.35 * (params.hasStructureBreak ? 1 : 0) +
      0.3 * (params.hasImbalance ? 1 : 0)
    ).toFixed(4)
  );
  return {
    signedDistanceAtr,
    penetrationDepth,
    isMitigated,
    heuristicScore,
  };
}

/**
 * §2.7 Liquidity Sweep Depth & Equal-Highs/Lows Cluster Tolerance.
 */
export function computeSweepDepthAndLiquidityClusters(params: {
  candleHigh: number;
  candleLow: number;
  candleClose: number;
  levelPrice: number;
  side: 'BSL_ABOVE' | 'SSL_BELOW';
  atr: number;
}): {
  sweepDepthAtr: number | null;
  reclaimedInside: boolean;
  eqTolerancePrice: number | null;
} {
  if (!Number.isFinite(params.atr) || params.atr <= 1e-12) {
    return { sweepDepthAtr: null, reclaimedInside: false, eqTolerancePrice: null };
  }
  if (params.side === 'BSL_ABOVE') {
    const depth = Math.max(0, params.candleHigh - params.levelPrice) / params.atr;
    return {
      sweepDepthAtr: Number(depth.toFixed(4)),
      reclaimedInside: params.candleHigh > params.levelPrice && params.candleClose <= params.levelPrice,
      eqTolerancePrice: Number((params.atr * 0.25).toFixed(6)),
    };
  }
  const depth = Math.max(0, params.levelPrice - params.candleLow) / params.atr;
  return {
    sweepDepthAtr: Number(depth.toFixed(4)),
    reclaimedInside: params.candleLow < params.levelPrice && params.candleClose >= params.levelPrice,
    eqTolerancePrice: Number((params.atr * 0.25).toFixed(6)),
  };
}

/**
 * §2.8 Volume Profile / Absorption Ratio with Explicit Volume Provenance Tagging.
 */
export function computeSupplyDemandAbsorption(params: {
  volume: number;
  volumeMa20: number;
  candleRange: number;
  atr: number;
  volumeProvenance?: VolumeProvenanceTag;
}): {
  absorptionRatio: number | null;
  volumeProvenance: VolumeProvenanceTag;
} {
  const provenance = params.volumeProvenance ?? (params.volume > 0 ? 'TICK_VOLUME' : 'UNAVAILABLE');
  if (
    provenance === 'UNAVAILABLE' ||
    !Number.isFinite(params.volumeMa20) ||
    params.volumeMa20 <= 1e-12 ||
    !Number.isFinite(params.atr) ||
    params.atr <= 1e-12
  ) {
    return { absorptionRatio: null, volumeProvenance: provenance };
  }
  const relVol = Math.max(0, params.volume) / params.volumeMa20;
  const relRange = Math.max(1e-6, params.candleRange / params.atr);
  return {
    absorptionRatio: Number((relVol / relRange).toFixed(4)),
    volumeProvenance: provenance,
  };
}

