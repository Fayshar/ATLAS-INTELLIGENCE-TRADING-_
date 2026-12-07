// Pure Microstructure, Footprint, Order Book Depth, DOM & Tick Analytics Domain Layer
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas';
import type { NormalizedTickRecord } from './marketInfrastructure';

export type FootprintProvenance = 'ESTIMATED_FROM_OHLCV' | 'TICK_RECONSTRUCTED';

export interface FootprintPriceLevel {
  price: number;
  bidVolume: number;
  askVolume: number;
  delta: number;
  totalVolume: number;
  isPoc: boolean;
  isImbalanceBid: boolean;
  isImbalanceAsk: boolean;
}

export interface FootprintCandle {
  index: number;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  totalBidVolume: number;
  totalAskVolume: number;
  delta: number;
  cumulativeDelta: number;
  pocPrice: number;
  levels: FootprintPriceLevel[];
  provenance: FootprintProvenance;
}

export interface SessionVolumeProfileBin {
  price: number;
  bidVolume: number;
  askVolume: number;
  totalVolume: number;
  delta: number;
  pctOfMax: number;
  isSessionPoc: boolean;
}

export interface CumulativeDepthPoint {
  price: number;
  side: 'BID' | 'ASK';
  levelSize: number;
  cumulativeSize: number;
  isThickWall: boolean;
}

export interface VerticalDomRow {
  price: number;
  bidSize: number;
  askSize: number;
  bidTotal: number;
  askTotal: number;
  isBestBid: boolean;
  isBestAsk: boolean;
  isInsideSpread: boolean;
  passiveRole: 'PASSIVE_SELLER' | 'PASSIVE_BUYER' | 'INSIDE_SPREAD';
  isThickWall: boolean;
  wallRatio: number;
}

export interface BookWalkLevelStep {
  levelIndex: number;
  price: number;
  availableSize: number;
  consumedSize: number;
  remainingBefore: number;
  remainingAfter: number;
  stepNotionalUsd: number;
}

export interface OrderBookWalkResult {
  side: 'BUY' | 'SELL';
  requestedQty: number;
  filledQty: number;
  unfilledQty: number;
  vwapPrice: number;
  midPrice: number;
  slippageBps: number;
  levelsConsumed: number;
  steps: BookWalkLevelStep[];
}

export interface TickQuotePoint {
  seq: number;
  tsLabel: string;
  tsEpochMs: number;
  bid: number;
  ask: number;
  mid: number;
  spreadBps: number;
  venue: string;
  isSyntheticFallback: boolean;
}

export interface MicrostructureSuiteSnapshot {
  symbol: string;
  decimals: number;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  microprice: number;
  spreadAbs: number;
  spreadBps: number;
  totalBidDepth: number;
  totalAskDepth: number;
  ofiPct: number;
  aggressiveBuySharePct: number;
  aggressiveSellSharePct: number;
  thickBidWallPrice: number | null;
  thickAskWallPrice: number | null;
  sessionPocPrice: number;
  sessionNetDelta: number;
  footprintProvenance: FootprintProvenance;
  bookProvenance: 'LIVE_PUBLIC_L2' | 'SYNTHETIC_DEPTH_MODEL';
  footprintCandles: FootprintCandle[];
  sessionVolumeProfile: SessionVolumeProfileBin[];
  cumulativeDepthCurve: CumulativeDepthPoint[];
  verticalDomRows: VerticalDomRow[];
  tickSeries: TickQuotePoint[];
}

function roundTo(value: number, decimals: number): number {
  const safeDec = Math.min(8, Math.max(0, Math.round(decimals)));
  const factor = Math.pow(10, safeDec);
  return Math.round(value * factor) / factor;
}

function sanitizePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Reconstructs deterministic intra-candle Bid x Ask Footprint levels and a Session Volume Profile
 * from OHLCV bars while conserving exact candle volume (sum(bidVolume + askVolume) === candle.volume).
 * Explicitly tagged ESTIMATED_FROM_OHLCV unless true L3 exchange tick prints are supplied.
 */
export function buildFootprintCandlesAndProfile(
  candles: readonly Candle[],
  decimals: number = 2,
  binsPerCandle: number = 6
): {
  footprintCandles: FootprintCandle[];
  sessionVolumeProfile: SessionVolumeProfileBin[];
  sessionPocPrice: number;
  sessionNetDelta: number;
} {
  if (!candles || candles.length === 0) {
    return {
      footprintCandles: [],
      sessionVolumeProfile: [],
      sessionPocPrice: 0,
      sessionNetDelta: 0,
    };
  }

  const safeBins = Math.max(3, Math.min(10, Math.round(binsPerCandle)));
  const footprintCandles: FootprintCandle[] = [];
  let cumulativeDelta = 0;

  let globalMin = Infinity;
  let globalMax = -Infinity;
  for (const c of candles) {
    if (Number.isFinite(c.low) && c.low < globalMin) globalMin = c.low;
    if (Number.isFinite(c.high) && c.high > globalMax) globalMax = c.high;
  }
  if (!Number.isFinite(globalMin) || !Number.isFinite(globalMax) || globalMax <= globalMin) {
    const base = sanitizePositive(candles[0]?.close ?? 100, 100);
    globalMin = base * 0.995;
    globalMax = base * 1.005;
  }

  candles.forEach((c, idx) => {
    const high = Math.max(c.high, c.open, c.close);
    const low = Math.min(c.low, c.open, c.close);
    const range = Math.max(high - low, Math.pow(10, -Math.max(0, decimals)) * safeBins);
    const totalVol = Math.max(1, Math.round(sanitizePositive(c.volume, 1)));
    const closePos = Math.max(0, Math.min(1, (c.close - low) / range));
    const isBull = c.close >= c.open;

    // Distribute candle volume across bins peaked around body midpoint + close bias
    const center = ((c.open + c.close) / 2 - low) / range;
    const rawWeights: number[] = [];
    for (let b = 0; b < safeBins; b++) {
      const binPos = (b + 0.5) / safeBins;
      const dist = Math.abs(binPos - center);
      const bell = Math.exp(-dist * dist * 4.5);
      const closeTilt = 0.75 + 0.5 * (1 - Math.abs(binPos - closePos));
      rawWeights.push(bell * closeTilt);
    }
    const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;

    // Allocate integer volumes summing strictly to totalVol
    const binTotals: number[] = [];
    let allocated = 0;
    for (let b = 0; b < safeBins; b++) {
      if (b === safeBins - 1) {
        binTotals.push(Math.max(0, totalVol - allocated));
      } else {
        const portion = Math.round((rawWeights[b] / weightSum) * totalVol);
        const clamped = Math.min(totalVol - allocated, Math.max(0, portion));
        binTotals.push(clamped);
        allocated += clamped;
      }
    }

    const levels: FootprintPriceLevel[] = [];
    let candleBidSum = 0;
    let candleAskSum = 0;
    let maxLvlVol = -1;
    let pocPrice = roundTo((high + low) / 2, decimals);

    // Order from high down to low like institutional footprint charts
    for (let b = safeBins - 1; b >= 0; b--) {
      const binRatio = (b + 0.5) / safeBins;
      const levelPrice = roundTo(low + binRatio * (high - low), decimals);
      const lvlVol = binTotals[b];

      // Directional buy/ask share depends on bar polarity + relative level location
      const polarityBias = isBull ? 0.58 : 0.42;
      const upperSkew = (binRatio - 0.5) * (isBull ? 0.22 : -0.18);
      const waveOffset = Math.sin((idx + 1) * 1.3 + b * 0.9) * 0.08;
      const askShare = Math.max(0.18, Math.min(0.82, polarityBias + upperSkew + waveOffset));

      const askVolume = Math.round(lvlVol * askShare);
      const bidVolume = Math.max(0, lvlVol - askVolume);
      const delta = askVolume - bidVolume;

      candleBidSum += bidVolume;
      candleAskSum += askVolume;

      if (lvlVol > maxLvlVol) {
        maxLvlVol = lvlVol;
        pocPrice = levelPrice;
      }

      levels.push({
        price: levelPrice,
        bidVolume,
        askVolume,
        delta,
        totalVolume: bidVolume + askVolume,
        isPoc: false,
        isImbalanceAsk: askVolume >= Math.max(2, bidVolume * 2.1),
        isImbalanceBid: bidVolume >= Math.max(2, askVolume * 2.1),
      });
    }

    for (const lvl of levels) {
      if (lvl.price === pocPrice) {
        lvl.isPoc = true;
        break;
      }
    }

    const candleDelta = candleAskSum - candleBidSum;
    cumulativeDelta += candleDelta;

    footprintCandles.push({
      index: idx,
      time: c.time,
      open: roundTo(c.open, decimals),
      high: roundTo(high, decimals),
      low: roundTo(low, decimals),
      close: roundTo(c.close, decimals),
      volume: candleBidSum + candleAskSum,
      totalBidVolume: candleBidSum,
      totalAskVolume: candleAskSum,
      delta: candleDelta,
      cumulativeDelta,
      pocPrice,
      levels,
      provenance: 'ESTIMATED_FROM_OHLCV',
    });
  });

  // Aggregate Session Volume Profile across 16 horizontal price buckets
  const profileBuckets = 16;
  const span = Math.max(globalMax - globalMin, Math.pow(10, -Math.max(0, decimals)) * profileBuckets);
  const binAccumulator = Array.from({ length: profileBuckets }, (_, i) => ({
    price: roundTo(globalMin + ((i + 0.5) / profileBuckets) * span, decimals),
    bidVolume: 0,
    askVolume: 0,
  }));

  for (const fc of footprintCandles) {
    for (const lvl of fc.levels) {
      const normalized = (lvl.price - globalMin) / span;
      const bucketIdx = Math.min(profileBuckets - 1, Math.max(0, Math.floor(normalized * profileBuckets)));
      binAccumulator[bucketIdx].bidVolume += lvl.bidVolume;
      binAccumulator[bucketIdx].askVolume += lvl.askVolume;
    }
  }

  let maxProfileVol = 1;
  let sessionPocPrice = binAccumulator[0]?.price ?? 0;
  let maxBucketSeen = -1;
  for (const b of binAccumulator) {
    const tot = b.bidVolume + b.askVolume;
    if (tot > maxProfileVol) maxProfileVol = tot;
    if (tot > maxBucketSeen) {
      maxBucketSeen = tot;
      sessionPocPrice = b.price;
    }
  }

  // Descending order (high price on top, low on bottom)
  const sessionVolumeProfile: SessionVolumeProfileBin[] = binAccumulator
    .map((b) => {
      const totalVolume = b.bidVolume + b.askVolume;
      return {
        price: b.price,
        bidVolume: b.bidVolume,
        askVolume: b.askVolume,
        totalVolume,
        delta: b.askVolume - b.bidVolume,
        pctOfMax: Number(((totalVolume / maxProfileVol) * 100).toFixed(1)),
        isSessionPoc: b.price === sessionPocPrice,
      };
    })
    .reverse();

  return {
    footprintCandles,
    sessionVolumeProfile,
    sessionPocPrice,
    sessionNetDelta: cumulativeDelta,
  };
}

/**
 * Builds the stepped Cumulative L2 Depth Curve and Vertical DOM Price Ladder
 * with Thick Liquidity Wall detection and Passive/Aggressive flow roles.
 */
export function buildVerticalDomAndDepthCurve(
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] },
  midPrice: number,
  decimals: number = 2
): {
  cumulativeDepthCurve: CumulativeDepthPoint[];
  verticalDomRows: VerticalDomRow[];
  thickBidWallPrice: number | null;
  thickAskWallPrice: number | null;
  totalBidDepth: number;
  totalAskDepth: number;
  bestBid: number;
  bestAsk: number;
  microprice: number;
} {
  const sortedBids = [...orderBook.bids]
    .filter((b) => Number.isFinite(b.price) && b.price > 0 && Number.isFinite(b.size) && b.size > 0)
    .sort((a, b) => b.price - a.price);
  const sortedAsks = [...orderBook.asks]
    .filter((a) => Number.isFinite(a.price) && a.price > 0 && Number.isFinite(a.size) && a.size > 0)
    .sort((a, b) => a.price - b.price);

  const totalBidDepth = sortedBids.reduce((acc, b) => acc + b.size, 0);
  const totalAskDepth = sortedAsks.reduce((acc, a) => acc + a.size, 0);
  const allSizes = [...sortedBids.map((b) => b.size), ...sortedAsks.map((a) => a.size)];
  const avgLevelSize =
    allSizes.length > 0 ? allSizes.reduce((acc, s) => acc + s, 0) / allSizes.length : 1;

  // Cumulative Bid curve sorted ascending by price (outer bid -> best bid) for left-to-right SVG plotting
  let runningBid = 0;
  const bidPointsDesc = sortedBids.map((b) => {
    runningBid += b.size;
    const wallRatio = avgLevelSize > 0 ? b.size / avgLevelSize : 1;
    return {
      price: roundTo(b.price, decimals),
      side: 'BID' as const,
      levelSize: roundTo(b.size, 4),
      cumulativeSize: roundTo(runningBid, 4),
      isThickWall: wallRatio >= 1.45,
      wallRatio: Number(wallRatio.toFixed(2)),
    };
  });

  let runningAsk = 0;
  const askPointsAsc = sortedAsks.map((a) => {
    runningAsk += a.size;
    const wallRatio = avgLevelSize > 0 ? a.size / avgLevelSize : 1;
    return {
      price: roundTo(a.price, decimals),
      side: 'ASK' as const,
      levelSize: roundTo(a.size, 4),
      cumulativeSize: roundTo(runningAsk, 4),
      isThickWall: wallRatio >= 1.45,
      wallRatio: Number(wallRatio.toFixed(2)),
    };
  });

  const cumulativeDepthCurve: CumulativeDepthPoint[] = [
    ...[...bidPointsDesc].reverse().map(({ wallRatio: _w, ...pt }) => pt),
    ...askPointsAsc.map(({ wallRatio: _w, ...pt }) => pt),
  ];

  const bestBidEntry = sortedBids[0];
  const bestAskEntry = sortedAsks[0];
  const bestBid = bestBidEntry?.price ?? roundTo(midPrice * 0.9997, decimals);
  const bestAsk = bestAskEntry?.price ?? roundTo(midPrice * 1.0003, decimals);
  const denom = (bestBidEntry?.size ?? 0) + (bestAskEntry?.size ?? 0);
  const microprice =
    denom > 0 && bestBidEntry && bestAskEntry
      ? roundTo(
          (bestBidEntry.price * bestAskEntry.size + bestAskEntry.price * bestBidEntry.size) /
            denom,
          Math.min(8, decimals + 2)
        )
      : roundTo((bestBid + bestAsk) / 2, Math.min(8, decimals + 2));

  const thickBid = bidPointsDesc.reduce<(typeof bidPointsDesc)[number] | null>(
    (best, cur) => (cur.isThickWall && (!best || cur.levelSize > best.levelSize) ? cur : best),
    null
  );
  const thickAsk = askPointsAsc.reduce<(typeof askPointsAsc)[number] | null>(
    (best, cur) => (cur.isThickWall && (!best || cur.levelSize > best.levelSize) ? cur : best),
    null
  );

  // Build Vertical DOM ladder: High Asks down to Best Ask -> Inside Spread Mid -> Best Bid down to Low Bids
  const askDomRows: VerticalDomRow[] = [...askPointsAsc].reverse().map((a, idx, arr) => ({
    price: a.price,
    bidSize: 0,
    askSize: a.levelSize,
    bidTotal: 0,
    askTotal: a.cumulativeSize,
    isBestBid: false,
    isBestAsk: idx === arr.length - 1,
    isInsideSpread: false,
    passiveRole: 'PASSIVE_SELLER',
    isThickWall: a.isThickWall,
    wallRatio: a.wallRatio,
  }));

  const spreadMidRow: VerticalDomRow = {
    price: roundTo((bestBid + bestAsk) / 2, decimals),
    bidSize: 0,
    askSize: 0,
    bidTotal: 0,
    askTotal: 0,
    isBestBid: false,
    isBestAsk: false,
    isInsideSpread: true,
    passiveRole: 'INSIDE_SPREAD',
    isThickWall: false,
    wallRatio: 0,
  };

  const bidDomRows: VerticalDomRow[] = bidPointsDesc.map((b, idx) => ({
    price: b.price,
    bidSize: b.levelSize,
    askSize: 0,
    bidTotal: b.cumulativeSize,
    askTotal: 0,
    isBestBid: idx === 0,
    isBestAsk: false,
    isInsideSpread: false,
    passiveRole: 'PASSIVE_BUYER',
    isThickWall: b.isThickWall,
    wallRatio: b.wallRatio,
  }));

  return {
    cumulativeDepthCurve,
    verticalDomRows: [...askDomRows, spreadMidRow, ...bidDomRows],
    thickBidWallPrice: thickBid?.price ?? null,
    thickAskWallPrice: thickAsk?.price ?? null,
    totalBidDepth: roundTo(totalBidDepth, 4),
    totalAskDepth: roundTo(totalAskDepth, 4),
    bestBid: roundTo(bestBid, decimals),
    bestAsk: roundTo(bestAsk, decimals),
    microprice,
  };
}

/**
 * Exact discrete Order Book Walk calculator:
 * BUY sweeps ascending ask levels; SELL sweeps descending bid levels.
 */
export function simulateOrderBookWalk(
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] },
  side: 'BUY' | 'SELL',
  targetQty: number,
  midPrice: number
): OrderBookWalkResult {
  const safeTarget = Number.isFinite(targetQty) && targetQty > 0 ? targetQty : 0;
  const levels =
    side === 'BUY'
      ? [...orderBook.asks].sort((a, b) => a.price - b.price)
      : [...orderBook.bids].sort((a, b) => b.price - a.price);

  let remaining = safeTarget;
  let filledQty = 0;
  let notionalSum = 0;
  const steps: BookWalkLevelStep[] = [];

  levels.forEach((lvl, idx) => {
    if (remaining <= 1e-12) return;
    if (!Number.isFinite(lvl.price) || lvl.price <= 0 || !Number.isFinite(lvl.size) || lvl.size <= 0) {
      return;
    }
    const consumed = Math.min(remaining, lvl.size);
    const remainingBefore = remaining;
    remaining = Math.max(0, remaining - consumed);
    const stepNotional = consumed * lvl.price;
    filledQty += consumed;
    notionalSum += stepNotional;

    steps.push({
      levelIndex: idx + 1,
      price: lvl.price,
      availableSize: lvl.size,
      consumedSize: Number(consumed.toFixed(6)),
      remainingBefore: Number(remainingBefore.toFixed(6)),
      remainingAfter: Number(remaining.toFixed(6)),
      stepNotionalUsd: Number(stepNotional.toFixed(2)),
    });
  });

  const safeMid = sanitizePositive(midPrice, levels[0]?.price ?? 1);
  const vwapPrice = filledQty > 0 ? notionalSum / filledQty : safeMid;
  const signedImpact =
    side === 'BUY' ? (vwapPrice - safeMid) / safeMid : (safeMid - vwapPrice) / safeMid;
  const slippageBps = Number(Math.max(0, signedImpact * 10000).toFixed(2));

  return {
    side,
    requestedQty: Number(safeTarget.toFixed(6)),
    filledQty: Number(filledQty.toFixed(6)),
    unfilledQty: Number(remaining.toFixed(6)),
    vwapPrice: Number(vwapPrice.toFixed(6)),
    midPrice: safeMid,
    slippageBps,
    levelsConsumed: steps.length,
    steps,
  };
}

/**
 * Builds an L1 Bid / Ask / Mid step-quote series from normalized ticks for a symbol,
 * or deterministically derives a labeled fallback trace from recent asset spread when tick buffer is empty.
 */
export function buildTickQuoteSeries(
  recentTicks: readonly NormalizedTickRecord[],
  asset: MarketAsset,
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] }
): TickQuotePoint[] {
  const canonical = asset.symbol.replace('/', '-');
  const matching = recentTicks
    .filter((t) => t.canonicalSymbol === canonical && Number.isFinite(t.priceUsd) && t.priceUsd > 0)
    .slice()
    .sort((a, b) => a.seq - b.seq);

  const dec = Math.min(8, Math.max(2, asset.decimals));

  if (matching.length >= 2) {
    return matching.slice(-40).map((t) => {
      const halfSpread = t.priceUsd * ((Math.max(0.1, t.spreadBps) / 10000) / 2);
      const bid = roundTo(t.priceUsd - halfSpread, dec);
      const ask = roundTo(t.priceUsd + halfSpread, dec);
      const mid = roundTo((bid + ask) / 2, dec);
      const parsedMs = Date.parse(t.observedAtIso ?? t.tsUtc);
      const tsEpochMs = Number.isFinite(parsedMs) ? parsedMs : 0;
      const iso = t.observedAtIso ?? t.tsUtc;
      const tsLabel = iso.includes('T') ? iso.slice(11, 23) : iso;
      return {
        seq: t.seq,
        tsLabel,
        tsEpochMs,
        bid,
        ask,
        mid,
        spreadBps: Number(t.spreadBps.toFixed(2)),
        venue: t.venueId,
        isSyntheticFallback: false,
      };
    });
  }

  // Deterministic book-derived micro-step fallback when live ticks for the selected symbol haven't accrued >= 2 samples
  const topBid = orderBook.bids[0]?.price ?? roundTo(asset.price * 0.9997, dec);
  const topAsk = orderBook.asks[0]?.price ?? roundTo(asset.price * 1.0003, dec);
  const baseMid = (topBid + topAsk) / 2;
  const baseHalfSpread = Math.max((topAsk - topBid) / 2, asset.price * 0.00015);
  const fallbackCount = 18;
  const pts: TickQuotePoint[] = [];

  for (let i = 0; i < fallbackCount; i++) {
    const stepShift = Math.sin(i * 0.85 + asset.price * 0.01) * baseHalfSpread * 0.65;
    const spreadMod = 0.85 + Math.abs(Math.cos(i * 1.15)) * 0.45;
    const mid = roundTo(baseMid + stepShift, dec);
    const half = baseHalfSpread * spreadMod;
    const bid = roundTo(mid - half, dec);
    const ask = roundTo(mid + half, dec);
    const spreadBps = Number((((ask - bid) / (mid || 1)) * 10000).toFixed(2));
    const sec = String(i * 2).padStart(2, '0');
    const ms = String((i * 137) % 1000).padStart(3, '0');
    pts.push({
      seq: i + 1,
      tsLabel: `00:00:${sec}.${ms}`,
      tsEpochMs: i * 2137,
      bid,
      ask,
      mid,
      spreadBps,
      venue: asset.externalVenue ?? 'BOOK_FALLBACK',
      isSyntheticFallback: true,
    });
  }

  return pts;
}

export function buildMicrostructureSuiteSnapshot(params: {
  asset: MarketAsset;
  candles: readonly Candle[];
  orderBook: { bids: readonly OrderBookEntry[]; asks: readonly OrderBookEntry[] };
  recentTrades: readonly TradeTick[];
  recentTicks?: readonly NormalizedTickRecord[];
}): MicrostructureSuiteSnapshot {
  const { asset, candles, orderBook, recentTrades, recentTicks = [] } = params;
  const footprint = buildFootprintCandlesAndProfile(candles, asset.decimals, 6);
  const depth = buildVerticalDomAndDepthCurve(orderBook, asset.price, asset.decimals);
  const tickSeries = buildTickQuoteSeries(recentTicks, asset, orderBook);

  const totalDepth = depth.totalBidDepth + depth.totalAskDepth;
  const ofiPct =
    totalDepth > 0
      ? Number((((depth.totalBidDepth - depth.totalAskDepth) / totalDepth) * 100).toFixed(2))
      : 0;

  const buyTradeVol = recentTrades
    .filter((t) => t.side === 'BUY')
    .reduce((acc, t) => acc + t.size, 0);
  const sellTradeVol = recentTrades
    .filter((t) => t.side === 'SELL')
    .reduce((acc, t) => acc + t.size, 0);
  const totalTape = buyTradeVol + sellTradeVol;
  const aggressiveBuySharePct =
    totalTape > 0 ? Number(((buyTradeVol / totalTape) * 100).toFixed(1)) : 50;
  const aggressiveSellSharePct = Number((100 - aggressiveBuySharePct).toFixed(1));

  const spreadAbs = roundTo(Math.max(0, depth.bestAsk - depth.bestBid), asset.decimals);
  const midPrice = roundTo((depth.bestBid + depth.bestAsk) / 2, asset.decimals);
  const spreadBps =
    midPrice > 0 ? Number(((spreadAbs / midPrice) * 10000).toFixed(2)) : asset.spreadBps;

  return {
    symbol: asset.symbol,
    decimals: asset.decimals,
    bestBid: depth.bestBid,
    bestAsk: depth.bestAsk,
    midPrice,
    microprice: depth.microprice,
    spreadAbs,
    spreadBps,
    totalBidDepth: depth.totalBidDepth,
    totalAskDepth: depth.totalAskDepth,
    ofiPct,
    aggressiveBuySharePct,
    aggressiveSellSharePct,
    thickBidWallPrice: depth.thickBidWallPrice,
    thickAskWallPrice: depth.thickAskWallPrice,
    sessionPocPrice: footprint.sessionPocPrice,
    sessionNetDelta: footprint.sessionNetDelta,
    footprintProvenance: 'ESTIMATED_FROM_OHLCV',
    bookProvenance:
      asset.feedSource === 'LIVE_PUBLIC_API' ? 'LIVE_PUBLIC_L2' : 'SYNTHETIC_DEPTH_MODEL',
    footprintCandles: footprint.footprintCandles,
    sessionVolumeProfile: footprint.sessionVolumeProfile,
    cumulativeDepthCurve: depth.cumulativeDepthCurve,
    verticalDomRows: depth.verticalDomRows,
    tickSeries,
  };
}
