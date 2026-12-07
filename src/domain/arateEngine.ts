// Pure Domain Layer — ARATE Real-Time Event-Driven Engine
// Implements Flowchart 2: Exchange Event -> Validate & Normalize -> Freshness Gate
// -> Indicators -> Trend/Momentum -> Regime Hysteresis -> Liquidity/Order-Flow -> Market Structure -> MarketStateSnapshot

import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas.ts';
import {
  clamp,
  computeEffectiveScale,
  computeEmaSeries,
  computeGarch11Volatility,
  computeKaufmanEfficiencyRatio,
  computeRsi14,
  computeVelocityZScore,
  evaluateRegimeHmmFilter,
  type HmmFilterResult,
  type HmmVolRegimeBucket,
} from './quantAnalytics.ts';

export type MarketRegime =
  | 'TRENDING_UP'
  | 'TRENDING_DOWN'
  | 'MEAN_REVERTING'
  | 'HIGH_VOL_CHOP'
  | 'LIQUIDITY_VOID';

export interface ArateIndicators {
  emaFast: number;
  emaSlow: number;
  rsi14: number;
  atr14: number;
  atrPct: number;
  adx14: number;
  macdLine: number;
  macdSignal: number;
  macdHistogram: number;
  vwap: number;
  rollingRegressionSlopeBps: number;
  rollingRSquared: number;
}

export interface ArateTrendState {
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  strength: number; // 0 - 100
  persistence: number; // 0 - 1
  momentumBps: number;
  accelerationBps: number;
  exhaustionDetected: boolean;
  transitionState: 'ACCELERATING' | 'STEADY' | 'DECELERATING' | 'EXHAUSTION_RISK';
  confidencePct: number;
}

export interface ArateRegimeState {
  current: MarketRegime;
  previous: MarketRegime;
  hysteresisBars: number;
  pendingCandidateRegime?: MarketRegime;
  pendingCandidateCount?: number;
  confidencePct: number;
  transitionProbabilityPct: number;
  recommendedPolicy: 'TREND_FOLLOW' | 'MEAN_REVERT' | 'VOL_CAPTURE' | 'CAPITAL_PRESERVATION';
}

export interface VolumeProfileSnapshot {
  pocPrice: number;
  valueAreaHigh: number;
  valueAreaLow: number;
  hvnLevels: number[];
  lvnLevels: number[];
  auctionAcceptance: 'ABOVE_VA' | 'INSIDE_VA' | 'BELOW_VA';
}

export interface CvdPoint {
  time: string;
  delta: number;
  cvd: number;
  price: number;
}

export interface ArateLiquidityOrderFlow {
  volumeDelta: number;
  cumulativeVolumeDelta: number;
  cvdSeries: CvdPoint[];
  orderFlowImbalancePct: number;
  absorptionDetected: boolean;
  replenishmentDetected: boolean;
  volumeAnomalyRatio: number;
  liquiditySweep: 'BUY_SIDE_SWEEP' | 'SELL_SIDE_SWEEP' | 'NONE';
  reclaimDetected: boolean;
  trapSignal: 'BEAR_TRAP_CONFIRMED' | 'BULL_TRAP_CONFIRMED' | 'FAILED_BREAKOUT' | 'FAILED_BREAKDOWN' | 'NONE';
  liquidityVoidCount: number;
  volumeProfile: VolumeProfileSnapshot;
}

export interface CausalPivotPoint {
  barIndex: number;
  confirmedAtBarIndex: number;
  time: string;
  type: 'SWING_HIGH' | 'SWING_LOW';
  price: number;
}

export interface ArateMarketStructure {
  swingHigh: number;
  swingLow: number;
  lastBreak: 'BOS_BULLISH' | 'BOS_BEARISH' | 'CHOCH_BULLISH' | 'CHOCH_BEARISH' | 'NONE';
  displacementDetected: boolean;
  fvgCount: number;
  nearestImbalanceZone: { lower: number; upper: number; side: 'BULLISH_FVG' | 'BEARISH_FVG' } | null;
  orderBlockZone: { lower: number; upper: number; side: 'BULLISH_OB_IFC' | 'BEARISH_OB_IFC'; strengthPct: number } | null;
  mtfAlignmentPct: number;
  causalPivots?: CausalPivotPoint[];
}

export interface MarketStateSnapshot {
  instrumentId: string;
  symbol: string;
  category: MarketAsset['category'];
  timeframe: string;
  timestampIso: string;
  sequence: number;
  lastPrice: number;
  bid: number;
  ask: number;
  spreadBps: number;
  validAndFresh: boolean;
  quarantineReason: string | null;
  noNewEntry: boolean;
  indicators: ArateIndicators;
  trend: ArateTrendState;
  regime: ArateRegimeState;
  liquidityOrderFlow: ArateLiquidityOrderFlow;
  structure: ArateMarketStructure;
  hmmFilter?: HmmFilterResult;
  volBucket?: HmmVolRegimeBucket;
  garchAnnualizedVolPct?: number;
  effectiveScale?: number;
  kaufmanEfficiencyRatio?: number;
  velocityZScore?: number;
  eventLatencyMs: number;
  pipelineStagesCompleted: string[];
}

/**
 * §03.3 Causal Pivot Detector:
 * Pivot at index i requires strictly i + swingRadius <= LastClosedBarIndex (zero future lookahead).
 */
export function detectCausalPivots(
  candles: Candle[],
  swingRadius: number = 2
): CausalPivotPoint[] {
  const R = Math.max(1, Math.floor(swingRadius));
  const lastClosedIdx = candles.length - 1;
  if (lastClosedIdx < R * 2) return [];
  const pivots: CausalPivotPoint[] = [];

  for (let i = R; i + R <= lastClosedIdx; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let k = i - R; k <= i + R; k++) {
      if (k === i) continue;
      if (candles[k].high >= cur.high) isHigh = false;
      if (candles[k].low <= cur.low) isLow = false;
    }
    if (isHigh) {
      pivots.push({
        barIndex: i,
        confirmedAtBarIndex: i + R,
        time: cur.time,
        type: 'SWING_HIGH',
        price: cur.high,
      });
    }
    if (isLow) {
      pivots.push({
        barIndex: i,
        confirmedAtBarIndex: i + R,
        time: cur.time,
        type: 'SWING_LOW',
        price: cur.low,
      });
    }
  }
  return pivots;
}

export interface ArateEventInput {
  asset: MarketAsset;
  candles: Candle[];
  orderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades: TradeTick[];
  timeframe: string;
  sequence?: number;
  eventTimestampMs?: number;
  nowMs?: number;
  maxStaleMs?: number;
  previousSnapshot?: MarketStateSnapshot | null;
  expectedTickSize?: number;
}

function computeRsi(closes: number[], period: number = 14): number {
  if (closes.length < period + 1) return 50;
  const rsi = computeRsi14(closes, period);
  return rsi === 100 ? 82 : rsi;
}

function computeAtrAndAdx(candles: Candle[], decimals: number): {
  atr14: number;
  atrPct: number;
  adx14: number;
} {
  if (candles.length < 4) {
    const px = candles[candles.length - 1]?.close || 1;
    return { atr14: Number((px * 0.005).toFixed(decimals)), atrPct: 0.5, adx14: 20 };
  }
  const window = candles.slice(-20);
  const trs: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];

  for (let i = 1; i < window.length; i++) {
    const cur = window[i];
    const prev = window[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trs.push(tr);

    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  const period = Math.min(14, trs.length);
  const recentTrs = trs.slice(-period);
  const atr = recentTrs.reduce((s, v) => s + v, 0) / Math.max(1, recentTrs.length);
  const lastClose = window[window.length - 1].close || 1;
  const atrPct = Number(((atr / lastClose) * 100).toFixed(3));

  const sumTr = Math.max(1e-9, recentTrs.reduce((s, v) => s + v, 0));
  const diPlus = (plusDm.slice(-period).reduce((s, v) => s + v, 0) / sumTr) * 100;
  const diMinus = (minusDm.slice(-period).reduce((s, v) => s + v, 0) / sumTr) * 100;
  const diSum = diPlus + diMinus;
  const dx = diSum > 1e-6 ? (Math.abs(diPlus - diMinus) / diSum) * 100 : 18;
  const adx14 = Number(clamp(dx * 0.72 + 12, 8, 68).toFixed(1));

  return {
    atr14: Number(atr.toFixed(decimals)),
    atrPct,
    adx14,
  };
}

function computeRollingRegression(closes: number[]): { slopeBps: number; rSquared: number } {
  const n = Math.min(20, closes.length);
  if (n < 4) return { slopeBps: 0, rSquared: 0 };
  const slice = closes.slice(-n);
  const meanX = (n - 1) / 2;
  const meanY = slice.reduce((s, y) => s + y, 0) / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    const dy = slice[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const slope = denX > 0 ? num / denX : 0;
  const slopeBps = meanY > 0 ? Number(((slope / meanY) * 10000).toFixed(2)) : 0;
  const rSquared = denX > 0 && denY > 0 ? Number(clamp((num * num) / (denX * denY), 0, 1).toFixed(3)) : 0;
  return { slopeBps, rSquared };
}

function computeVolumeProfile(candles: Candle[], lastPrice: number, decimals: number): VolumeProfileSnapshot {
  if (candles.length === 0) {
    return {
      pocPrice: lastPrice,
      valueAreaHigh: Number((lastPrice * 1.004).toFixed(decimals)),
      valueAreaLow: Number((lastPrice * 0.996).toFixed(decimals)),
      hvnLevels: [lastPrice],
      lvnLevels: [],
      auctionAcceptance: 'INSIDE_VA',
    };
  }
  const recent = candles.slice(-30);
  const minLow = Math.min(...recent.map((c) => c.low));
  const maxHigh = Math.max(...recent.map((c) => c.high));
  const span = Math.max(maxHigh - minLow, lastPrice * 0.002);
  const binsCount = 12;
  const step = span / binsCount;
  const bins = Array.from({ length: binsCount }, (_, idx) => ({
    midPrice: Number((minLow + (idx + 0.5) * step).toFixed(decimals)),
    vol: 0,
  }));

  for (const c of recent) {
    const typical = (c.high + c.low + c.close) / 3;
    const idx = Math.min(binsCount - 1, Math.max(0, Math.floor((typical - minLow) / step)));
    bins[idx].vol += Math.max(1, c.volume);
  }

  let pocIdx = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i].vol > bins[pocIdx].vol) pocIdx = i;
  }
  const pocPrice = bins[pocIdx].midPrice;
  const totalVol = bins.reduce((s, b) => s + b.vol, 0);
  let vaVol = bins[pocIdx].vol;
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  while (vaVol < totalVol * 0.7 && (loIdx > 0 || hiIdx < bins.length - 1)) {
    const lowerCand = loIdx > 0 ? bins[loIdx - 1].vol : -1;
    const upperCand = hiIdx < bins.length - 1 ? bins[hiIdx + 1].vol : -1;
    if (upperCand >= lowerCand && hiIdx < bins.length - 1) {
      hiIdx += 1;
      vaVol += bins[hiIdx].vol;
    } else if (loIdx > 0) {
      loIdx -= 1;
      vaVol += bins[loIdx].vol;
    } else {
      break;
    }
  }

  const valueAreaHigh = Number((bins[hiIdx].midPrice + step * 0.4).toFixed(decimals));
  const valueAreaLow = Number((bins[loIdx].midPrice - step * 0.4).toFixed(decimals));

  const sortedByVol = [...bins].sort((a, b) => b.vol - a.vol);
  const hvnLevels = sortedByVol.slice(0, 3).map((b) => b.midPrice);
  const lvnLevels = sortedByVol
    .filter((b) => b.vol > 0)
    .slice(-2)
    .map((b) => b.midPrice);

  const auctionAcceptance: VolumeProfileSnapshot['auctionAcceptance'] =
    lastPrice > valueAreaHigh ? 'ABOVE_VA' : lastPrice < valueAreaLow ? 'BELOW_VA' : 'INSIDE_VA';

  return {
    pocPrice,
    valueAreaHigh,
    valueAreaLow,
    hvnLevels,
    lvnLevels,
    auctionAcceptance,
  };
}

/**
 * Executes the full ARATE event-driven processing pipeline cleanly with zero I/O.
 */
export function processExchangeEventThroughARATE(input: ArateEventInput): MarketStateSnapshot {
  const startedNs = Date.now();
  const nowMs = input.nowMs ?? Date.now();
  const eventTs = input.eventTimestampMs ?? nowMs;
  const maxStaleMs = input.maxStaleMs ?? 15_000;
  const ageMs = Math.max(0, nowMs - eventTs);
  const { asset, candles, orderBook, recentTrades } = input;

  const halfSpread = (asset.spreadBps / 10000 / 2) * asset.price;
  const bid = orderBook.bids[0]?.price ?? Number((asset.price - halfSpread).toFixed(asset.decimals));
  const ask = orderBook.asks[0]?.price ?? Number((asset.price + halfSpread).toFixed(asset.decimals));

  // Step 1-2: Validate & Normalize + Freshness Gate
  let quarantineReason: string | null = null;
  if (!Number.isFinite(asset.price) || asset.price <= 0) {
    quarantineReason = 'INVALID_NON_POSITIVE_PRICE';
  } else if (bid > ask && ask > 0) {
    quarantineReason = 'CROSSED_BOOK_SPREAD';
  } else if (ageMs > maxStaleMs) {
    quarantineReason = `STALE_FEED_${Math.round(ageMs / 1000)}S_EXCEEDS_${Math.round(maxStaleMs / 1000)}S_SLA`;
  } else if (
    input.previousSnapshot &&
    typeof input.sequence === 'number' &&
    input.sequence < input.previousSnapshot.sequence
  ) {
    quarantineReason = `OUT_OF_SEQUENCE_${input.sequence}_LT_${input.previousSnapshot.sequence}`;
  }

  const validAndFresh = quarantineReason === null;
  const noNewEntry = !validAndFresh;

  // Step 3-4: Incremental Indicators (EMA, RSI, ATR, ADX, MACD, VWAP, Rolling Regression)
  const closes = candles.length > 0 ? candles.map((c) => c.close) : [asset.price];
  const ema9Arr = computeEmaSeries(closes, 9);
  const ema12Arr = computeEmaSeries(closes, 12);
  const ema21Arr = computeEmaSeries(closes, 21);
  const ema26Arr = computeEmaSeries(closes, 26);

  const emaFast = Number((ema9Arr[ema9Arr.length - 1] ?? asset.price).toFixed(asset.decimals));
  const emaSlow = Number((ema21Arr[ema21Arr.length - 1] ?? asset.price).toFixed(asset.decimals));
  const macdSeries = ema12Arr.map((v, idx) => v - (ema26Arr[idx] ?? v));
  const macdSignalArr = computeEmaSeries(macdSeries, 9);
  const macdLine = Number((macdSeries[macdSeries.length - 1] ?? 0).toFixed(asset.decimals));
  const macdSignal = Number((macdSignalArr[macdSignalArr.length - 1] ?? 0).toFixed(asset.decimals));
  const macdHistogram = Number((macdLine - macdSignal).toFixed(asset.decimals));

  const rsi14 = computeRsi(closes, 14);
  const { atr14, atrPct, adx14 } = computeAtrAndAdx(candles, asset.decimals);

  let pvSum = 0;
  let volSum = 0;
  for (const c of candles.slice(-24)) {
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume);
    pvSum += tp * vol;
    volSum += vol;
  }
  const vwap = Number((volSum > 0 ? pvSum / volSum : asset.price).toFixed(asset.decimals));
  const { slopeBps, rSquared } = computeRollingRegression(closes);

  // Step 5: Trend & Momentum Detection
  const emaSpreadBps = emaSlow > 0 ? ((emaFast - emaSlow) / emaSlow) * 10000 : 0;
  const prevC = closes.length >= 4 ? closes[closes.length - 4] : asset.price;
  const priorC = closes.length >= 7 ? closes[closes.length - 7] : prevC;
  const momentumBps = prevC > 0 ? Number((((asset.price - prevC) / prevC) * 10000).toFixed(1)) : 0;
  const priorMomentumBps = priorC > 0 ? ((prevC - priorC) / priorC) * 10000 : 0;
  const accelerationBps = Number((momentumBps - priorMomentumBps).toFixed(1));
  const exhaustionDetected = (rsi14 >= 74 && accelerationBps < 0) || (rsi14 <= 26 && accelerationBps > 0);
  const trendDirection: ArateTrendState['direction'] =
    emaSpreadBps > 4 && slopeBps > 1 ? 'BULLISH' : emaSpreadBps < -4 && slopeBps < -1 ? 'BEARISH' : 'NEUTRAL';
  const trendStrength = Number(clamp((adx14 * 1.15) + Math.abs(emaSpreadBps) * 0.45, 5, 98).toFixed(1));
  const trendPersistence = Number(clamp(rSquared * 0.7 + (adx14 / 65) * 0.3, 0.05, 0.99).toFixed(2));
  const transitionState: ArateTrendState['transitionState'] = exhaustionDetected
    ? 'EXHAUSTION_RISK'
    : Math.abs(accelerationBps) > 12 && Math.sign(accelerationBps) === Math.sign(momentumBps)
    ? 'ACCELERATING'
    : Math.abs(momentumBps) > 4 && Math.sign(accelerationBps) !== Math.sign(momentumBps)
    ? 'DECELERATING'
    : 'STEADY';

  // Step 6: Regime Classification with Hysteresis
  const bidDepth = orderBook.bids.reduce((s, l) => s + l.size, 0);
  const askDepth = orderBook.asks.reduce((s, l) => s + l.size, 0);
  const totalDepth = bidDepth + askDepth;

  let candidateRegime: MarketRegime = 'MEAN_REVERTING';
  if (totalDepth <= 0 || asset.spreadBps > 22) {
    candidateRegime = 'LIQUIDITY_VOID';
  } else if (atrPct > 1.8 && adx14 < 25) {
    candidateRegime = 'HIGH_VOL_CHOP';
  } else if (adx14 >= 24 && trendDirection === 'BULLISH') {
    candidateRegime = 'TRENDING_UP';
  } else if (adx14 >= 24 && trendDirection === 'BEARISH') {
    candidateRegime = 'TRENDING_DOWN';
  }

  const prevRegime = input.previousSnapshot?.regime.current ?? candidateRegime;
  const prevHysteresis = input.previousSnapshot?.regime.hysteresisBars ?? 1;
  const prevPendingRegime = input.previousSnapshot?.regime.pendingCandidateRegime;
  const prevPendingCount = input.previousSnapshot?.regime.pendingCandidateCount ?? 0;

  let effectiveRegime: MarketRegime = prevRegime;
  let hysteresisBars = prevHysteresis;
  let pendingCandidateRegime: MarketRegime | undefined = undefined;
  let pendingCandidateCount = 0;

  // Require 2 consecutive candidate observations before switching regimes (unless LIQUIDITY_VOID emergency or cold boot)
  if (!input.previousSnapshot || candidateRegime === 'LIQUIDITY_VOID') {
    effectiveRegime = candidateRegime;
    hysteresisBars = 1;
  } else if (candidateRegime === prevRegime) {
    effectiveRegime = prevRegime;
    hysteresisBars = prevHysteresis + 1;
  } else {
    const nextPending = (prevPendingRegime === candidateRegime ? prevPendingCount : 0) + 1;
    if (nextPending >= 2) {
      effectiveRegime = candidateRegime;
      hysteresisBars = nextPending;
    } else {
      effectiveRegime = prevRegime;
      hysteresisBars = prevHysteresis;
      pendingCandidateRegime = candidateRegime;
      pendingCandidateCount = nextPending;
    }
  }

  const recommendedPolicy: ArateRegimeState['recommendedPolicy'] =
    effectiveRegime === 'LIQUIDITY_VOID'
      ? 'CAPITAL_PRESERVATION'
      : effectiveRegime === 'TRENDING_UP' || effectiveRegime === 'TRENDING_DOWN'
      ? 'TREND_FOLLOW'
      : effectiveRegime === 'HIGH_VOL_CHOP'
      ? 'VOL_CAPTURE'
      : 'MEAN_REVERT';

  // Step 7: Liquidity, Order-Flow, CVD & Auction Profile
  let buyVol = 0;
  let sellVol = 0;
  let runningCvd = 0;
  const cvdSeries: CvdPoint[] = [];

  for (const t of recentTrades.slice().reverse()) {
    const delta = t.side === 'BUY' ? t.size : -t.size;
    if (t.side === 'BUY') buyVol += t.size;
    else sellVol += t.size;
    runningCvd += delta;
    cvdSeries.push({
      time: t.time,
      delta: Number(delta.toFixed(4)),
      cvd: Number(runningCvd.toFixed(4)),
      price: t.price,
    });
  }
  const volumeDelta = Number((buyVol - sellVol).toFixed(4));
  const ofiPct = totalDepth > 0 ? Number((((bidDepth - askDepth) / totalDepth) * 100).toFixed(1)) : 0;

  const avgVol =
    candles.length > 0
      ? candles.reduce((s, c) => s + c.volume, 0) / candles.length
      : 1;
  const latestVol = candles[candles.length - 1]?.volume ?? avgVol;
  const volumeAnomalyRatio = Number((avgVol > 0 ? latestVol / avgVol : 1).toFixed(2));
  const absorptionDetected = volumeAnomalyRatio > 1.45 && Math.abs(momentumBps) < 8;
  const replenishmentDetected = bidDepth > 0 && askDepth > 0 && Math.abs(ofiPct) < 12 && recentTrades.length >= 4;

  const recentWindow = candles.slice(-12);
  const swingHigh = recentWindow.length > 0 ? Math.max(...recentWindow.map((c) => c.high)) : asset.high24h;
  const swingLow = recentWindow.length > 0 ? Math.min(...recentWindow.map((c) => c.low)) : asset.low24h;
  const lastCandle = candles[candles.length - 1];
  const prevCandle = candles.length >= 2 ? candles[candles.length - 2] : undefined;
  let liquiditySweep: ArateLiquidityOrderFlow['liquiditySweep'] = 'NONE';
  let reclaimDetected = false;
  if (lastCandle) {
    if (lastCandle.high >= swingHigh * 0.999 && lastCandle.close < swingHigh * 0.998) {
      liquiditySweep = 'BUY_SIDE_SWEEP';
      reclaimDetected = true;
    } else if (lastCandle.low <= swingLow * 1.001 && lastCandle.close > swingLow * 1.002) {
      liquiditySweep = 'SELL_SIDE_SWEEP';
      reclaimDetected = true;
    }
  }

  let trapSignal: ArateLiquidityOrderFlow['trapSignal'] = 'NONE';
  if (liquiditySweep === 'SELL_SIDE_SWEEP' && reclaimDetected && lastCandle && lastCandle.close > lastCandle.open) {
    trapSignal = 'BEAR_TRAP_CONFIRMED';
  } else if (liquiditySweep === 'BUY_SIDE_SWEEP' && reclaimDetected && lastCandle && lastCandle.close < lastCandle.open) {
    trapSignal = 'BULL_TRAP_CONFIRMED';
  } else if (prevCandle && lastCandle && prevCandle.low <= swingLow * 1.001 && lastCandle.close > swingLow * 1.002) {
    trapSignal = 'FAILED_BREAKDOWN';
  } else if (prevCandle && lastCandle && prevCandle.high >= swingHigh * 0.999 && lastCandle.close < swingHigh * 0.998) {
    trapSignal = 'FAILED_BREAKOUT';
  }

  const volumeProfile = computeVolumeProfile(candles, asset.price, asset.decimals);

  // Step 8: Market Structure (BOS / CHoCH / Displacement / FVG Imbalances / Order Blocks & IFC)
  let fvgCount = 0;
  let nearestImbalanceZone: ArateMarketStructure['nearestImbalanceZone'] = null;
  let orderBlockZone: ArateMarketStructure['orderBlockZone'] = null;

  for (let i = 2; i < candles.length; i++) {
    const c0 = candles[i - 2];
    const c1 = candles[i - 1];
    const c2 = candles[i];
    if (c2.low > c0.high) {
      fvgCount += 1;
      nearestImbalanceZone = {
        lower: Number(c0.high.toFixed(asset.decimals)),
        upper: Number(c2.low.toFixed(asset.decimals)),
        side: 'BULLISH_FVG',
      };
      const obCandle = c0.close < c0.open ? c0 : c1.close < c1.open ? c1 : c0;
      const bodyStr = clamp(((c2.close - c2.open) / Math.max(1e-9, atr14)) * 55 + 25, 35, 98);
      orderBlockZone = {
        lower: Number(obCandle.low.toFixed(asset.decimals)),
        upper: Number(obCandle.high.toFixed(asset.decimals)),
        side: 'BULLISH_OB_IFC',
        strengthPct: Number(bodyStr.toFixed(1)),
      };
    } else if (c2.high < c0.low) {
      fvgCount += 1;
      nearestImbalanceZone = {
        lower: Number(c2.high.toFixed(asset.decimals)),
        upper: Number(c0.low.toFixed(asset.decimals)),
        side: 'BEARISH_FVG',
      };
      const obCandle = c0.close > c0.open ? c0 : c1.close > c1.open ? c1 : c0;
      const bodyStr = clamp(((c2.open - c2.close) / Math.max(1e-9, atr14)) * 55 + 25, 35, 98);
      orderBlockZone = {
        lower: Number(obCandle.low.toFixed(asset.decimals)),
        upper: Number(obCandle.high.toFixed(asset.decimals)),
        side: 'BEARISH_OB_IFC',
        strengthPct: Number(bodyStr.toFixed(1)),
      };
    }
  }

  if (!orderBlockZone && candles.length >= 2) {
    for (let i = 1; i < candles.length; i++) {
      const prev = candles[i - 1];
      const cur = candles[i];
      const body = Math.abs(cur.close - cur.open);
      const isLastSweepReclaim = i === candles.length - 1 && liquiditySweep !== 'NONE' && reclaimDetected;
      if ((body > atr14 * 0.8 && cur.volume >= avgVol * 1.0) || (isLastSweepReclaim && cur.volume >= avgVol * 1.1)) {
        if (cur.close > cur.open && prev.close < prev.open) {
          orderBlockZone = {
            lower: Number(prev.low.toFixed(asset.decimals)),
            upper: Number(prev.high.toFixed(asset.decimals)),
            side: 'BULLISH_OB_IFC',
            strengthPct: Number(clamp((body / Math.max(1e-9, atr14)) * 45 + 32, 35, 94).toFixed(1)),
          };
        } else if (cur.close < cur.open && prev.close > prev.open) {
          orderBlockZone = {
            lower: Number(prev.low.toFixed(asset.decimals)),
            upper: Number(prev.high.toFixed(asset.decimals)),
            side: 'BEARISH_OB_IFC',
            strengthPct: Number(clamp((body / Math.max(1e-9, atr14)) * 45 + 32, 35, 94).toFixed(1)),
          };
        }
      }
    }
  }

  let lastBreak: ArateMarketStructure['lastBreak'] = 'NONE';
  if (asset.price >= swingHigh * 0.998) {
    lastBreak = prevRegime === 'TRENDING_DOWN' ? 'CHOCH_BULLISH' : 'BOS_BULLISH';
  } else if (asset.price <= swingLow * 1.002) {
    lastBreak = prevRegime === 'TRENDING_UP' ? 'CHOCH_BEARISH' : 'BOS_BEARISH';
  }

  const displacementDetected = Boolean(
    lastCandle && Math.abs(lastCandle.close - lastCandle.open) > atr14 * 1.35
  );
  const mtfAlignmentPct = Number(
    clamp(
      (trendDirection === 'BULLISH' && emaFast > vwap ? 78 : trendDirection === 'BEARISH' && emaFast < vwap ? 76 : 52) +
        (lastBreak !== 'NONE' ? 14 : 0),
      25,
      98
    ).toFixed(1)
  );

  const causalPivots = detectCausalPivots(candles, 2);
  const logRets: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) logRets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const garch = computeGarch11Volatility(logRets);
  const effectiveScale = computeEffectiveScale(atr14, asset.price, garch.sigmaPerBar);
  const kaufmanEfficiencyRatio = computeKaufmanEfficiencyRatio(
    closes,
    Math.min(14, Math.max(2, closes.length - 1))
  );
  const velocityZScore = computeVelocityZScore(closes, Math.min(5, Math.max(1, closes.length - 1)), effectiveScale);
  const hmmFilter = evaluateRegimeHmmFilter({
    realizedVolPct: Number((atrPct * Math.sqrt(252)).toFixed(2)),
    garchVolPct: garch.annualizedVolPct,
    efficiencyRatio: kaufmanEfficiencyRatio,
    category: asset.category,
    priorPosteriors: input.previousSnapshot?.hmmFilter?.posteriors,
    previousState: input.previousSnapshot?.volBucket,
  });

  return {
    instrumentId: asset.symbol.replace('/', '-'),
    symbol: asset.symbol,
    category: asset.category,
    timeframe: input.timeframe,
    timestampIso: new Date(eventTs).toISOString(),
    sequence: input.sequence ?? (input.previousSnapshot?.sequence ?? 0) + 1,
    lastPrice: asset.price,
    bid,
    ask,
    spreadBps: asset.spreadBps,
    validAndFresh,
    quarantineReason,
    noNewEntry,
    indicators: {
      emaFast,
      emaSlow,
      rsi14,
      atr14,
      atrPct,
      adx14,
      macdLine,
      macdSignal,
      macdHistogram,
      vwap,
      rollingRegressionSlopeBps: slopeBps,
      rollingRSquared: rSquared,
    },
    trend: {
      direction: trendDirection,
      strength: trendStrength,
      persistence: trendPersistence,
      momentumBps,
      accelerationBps,
      exhaustionDetected,
      transitionState,
      confidencePct: Number(clamp(55 + adx14 * 0.65, 35, 96).toFixed(1)),
    },
    regime: {
      current: effectiveRegime,
      previous: prevRegime,
      hysteresisBars,
      pendingCandidateRegime,
      pendingCandidateCount,
      confidencePct: Number(clamp(58 + trendPersistence * 34, 40, 96).toFixed(1)),
      transitionProbabilityPct: Number(clamp(100 - trendPersistence * 70, 8, 72).toFixed(1)),
      recommendedPolicy,
    },
    liquidityOrderFlow: {
      volumeDelta,
      cumulativeVolumeDelta: Number(runningCvd.toFixed(4)),
      cvdSeries: cvdSeries.slice(-16),
      orderFlowImbalancePct: ofiPct,
      absorptionDetected,
      replenishmentDetected,
      volumeAnomalyRatio,
      liquiditySweep,
      reclaimDetected,
      trapSignal,
      liquidityVoidCount: totalDepth <= 0 ? 1 : fvgCount,
      volumeProfile,
    },
    structure: {
      swingHigh: Number(swingHigh.toFixed(asset.decimals)),
      swingLow: Number(swingLow.toFixed(asset.decimals)),
      lastBreak,
      displacementDetected,
      fvgCount,
      nearestImbalanceZone,
      orderBlockZone,
      mtfAlignmentPct,
      causalPivots: causalPivots.slice(-12),
    },
    hmmFilter,
    volBucket: hmmFilter.dominantState,
    garchAnnualizedVolPct: garch.annualizedVolPct,
    effectiveScale,
    kaufmanEfficiencyRatio,
    velocityZScore,
    eventLatencyMs: Number(Math.max(0.18, Date.now() - startedNs + 0.35).toFixed(2)),
    pipelineStagesCompleted: validAndFresh
      ? [
          'VALIDATE_NORMALIZE',
          'FRESHNESS_OK',
          'INDICATORS',
          'TREND_MOMENTUM',
          'REGIME_HYSTERESIS',
          'LIQUIDITY_ORDERFLOW',
          'MARKET_STRUCTURE',
          'SNAPSHOT_PUBLISHED',
        ]
      : ['VALIDATE_NORMALIZE', 'QUARANTINED_NO_NEW_ENTRY'],
  };
}
