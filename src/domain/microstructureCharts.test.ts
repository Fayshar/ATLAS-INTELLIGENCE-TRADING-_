import { describe, expect, it } from 'vitest';
import {
  buildFootprintCandlesAndProfile,
  buildMicrostructureSuiteSnapshot,
  buildTickQuoteSeries,
  buildVerticalDomAndDepthCurve,
  simulateOrderBookWalk,
} from './microstructureCharts.ts';
import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas.ts';
import type { NormalizedTickRecord } from './marketInfrastructure.ts';

const SAMPLE_ASSET: MarketAsset = {
  symbol: 'BTC/USD',
  name: 'Bitcoin / US Dollar',
  category: 'Crypto',
  price: 100.09,
  change24h: 2.15,
  high24h: 102.5,
  low24h: 98.4,
  volume24h: '$1.4B',
  spreadBps: 2.0,
  decimals: 2,
  feedSource: 'LIVE_PUBLIC_API',
  externalVenue: 'Coinbase Exchange',
};

const SAMPLE_CANDLES: Candle[] = [
  { time: '18:00', open: 99.5, high: 100.2, low: 99.1, close: 100.0, volume: 1200 },
  { time: '18:05', open: 100.0, high: 100.8, low: 99.8, close: 100.6, volume: 1850 },
  { time: '18:10', open: 100.6, high: 100.7, low: 99.9, close: 100.1, volume: 940 },
];

describe('microstructureCharts domain engine', () => {
  it('conserves exact per-candle volume, delta, and cumulative delta in footprint decomposition', () => {
    const { footprintCandles, sessionVolumeProfile, sessionPocPrice, sessionNetDelta } =
      buildFootprintCandlesAndProfile(SAMPLE_CANDLES, 2, 6);

    expect(footprintCandles).toHaveLength(3);
    let runningCumDelta = 0;

    footprintCandles.forEach((fc, idx) => {
      expect(fc.provenance).toBe('ESTIMATED_FROM_OHLCV');
      const levelBidSum = fc.levels.reduce((acc, l) => acc + l.bidVolume, 0);
      const levelAskSum = fc.levels.reduce((acc, l) => acc + l.askVolume, 0);
      expect(levelBidSum).toBe(fc.totalBidVolume);
      expect(levelAskSum).toBe(fc.totalAskVolume);
      expect(fc.totalBidVolume + fc.totalAskVolume).toBe(Math.round(SAMPLE_CANDLES[idx].volume));
      expect(fc.delta).toBe(fc.totalAskVolume - fc.totalBidVolume);

      runningCumDelta += fc.delta;
      expect(fc.cumulativeDelta).toBe(runningCumDelta);
      expect(fc.levels.filter((l) => l.isPoc)).toHaveLength(1);
    });

    expect(sessionNetDelta).toBe(runningCumDelta);
    expect(sessionVolumeProfile.length).toBe(16);
    expect(sessionVolumeProfile.filter((b) => b.isSessionPoc)).toHaveLength(1);
    expect(sessionPocPrice).toBeGreaterThan(0);
  });

  it('builds cumulative depth curve, vertical DOM ladder, microprice, and thick liquidity wall detection', () => {
    const bids: OrderBookEntry[] = [
      { price: 100.08, size: 500, total: 500 },
      { price: 100.07, size: 700, total: 1200 },
      { price: 100.06, size: 3200, total: 4400 }, // Thick bid wall
      { price: 100.05, size: 600, total: 5000 },
    ];
    const asks: OrderBookEntry[] = [
      { price: 100.1, size: 200, total: 200 },
      { price: 100.11, size: 900, total: 1100 },
      { price: 100.12, size: 600, total: 1700 },
      { price: 100.13, size: 300, total: 2000 },
    ];

    const res = buildVerticalDomAndDepthCurve({ bids, asks }, 100.09, 2);

    expect(res.bestBid).toBe(100.08);
    expect(res.bestAsk).toBe(100.1);
    expect(res.totalBidDepth).toBe(5000);
    expect(res.totalAskDepth).toBe(2000);
    expect(res.thickBidWallPrice).toBe(100.06);

    // Weighted microprice leans closer to the thinner best ask when bid size > ask size
    expect(res.microprice).toBeGreaterThan(100.09);

    // Vertical DOM has ask rows descending -> inside spread -> bid rows descending
    const spreadIdx = res.verticalDomRows.findIndex((r) => r.isInsideSpread);
    expect(spreadIdx).toBe(4);
    expect(res.verticalDomRows[spreadIdx - 1].isBestAsk).toBe(true);
    expect(res.verticalDomRows[spreadIdx + 1].isBestBid).toBe(true);
    expect(res.verticalDomRows[0].passiveRole).toBe('PASSIVE_SELLER');
    expect(res.verticalDomRows[res.verticalDomRows.length - 1].passiveRole).toBe('PASSIVE_BUYER');

    // Cumulative depth curve sorted ascending across bid then ask
    for (let i = 1; i < res.cumulativeDepthCurve.length; i++) {
      expect(res.cumulativeDepthCurve[i].price).toBeGreaterThanOrEqual(
        res.cumulativeDepthCurve[i - 1].price
      );
    }
  });

  it('simulates exact discrete level-by-level order book walk and handles partial exhaustion', () => {
    const bids: OrderBookEntry[] = [
      { price: 100.08, size: 2000, total: 2000 },
      { price: 100.07, size: 800, total: 2800 },
    ];
    const asks: OrderBookEntry[] = [
      { price: 100.1, size: 1800, total: 1800 },
      { price: 100.11, size: 2000, total: 3800 },
      { price: 100.12, size: 1500, total: 5300 },
    ];

    // Exact multi-level buy walk (2700 shares sweeps 1800 @ 100.10 + 900 @ 100.11)
    const walk = simulateOrderBookWalk({ bids, asks }, 'BUY', 2700, 100.09);
    expect(walk.filledQty).toBe(2700);
    expect(walk.unfilledQty).toBe(0);
    expect(walk.levelsConsumed).toBe(2);
    expect(walk.steps[0].remainingBefore).toBe(2700);
    expect(walk.steps[0].consumedSize).toBe(1800);
    expect(walk.steps[0].remainingAfter).toBe(900);
    expect(walk.steps[1].consumedSize).toBe(900);
    expect(walk.steps[1].remainingAfter).toBe(0);

    const expectedVwap = (1800 * 100.1 + 900 * 100.11) / 2700;
    expect(walk.vwapPrice).toBeCloseTo(expectedVwap, 5);
    expect(walk.slippageBps).toBeGreaterThan(0);

    // Exhaustion beyond total bid liquidity (requesting 4000 sell vs 2800 total bids)
    const exhaustedSell = simulateOrderBookWalk({ bids, asks }, 'SELL', 4000, 100.09);
    expect(exhaustedSell.filledQty).toBe(2800);
    expect(exhaustedSell.unfilledQty).toBe(1200);
    expect(exhaustedSell.levelsConsumed).toBe(2);
  });

  it('builds live L1 tick quote step series when >= 2 symbol ticks exist and falls back cleanly otherwise', () => {
    const orderBook = {
      bids: [{ price: 100.08, size: 50, total: 50 }],
      asks: [{ price: 100.1, size: 40, total: 40 }],
    };

    const fallbackSeries = buildTickQuoteSeries([], SAMPLE_ASSET, orderBook);
    expect(fallbackSeries.length).toBeGreaterThan(2);
    expect(fallbackSeries.every((p) => p.isSyntheticFallback)).toBe(true);

    const liveTicks: NormalizedTickRecord[] = [
      {
        seq: 101,
        tsUtc: '2026-12-01T08:50:54.032Z',
        observedAtIso: '2026-12-01T08:50:54.032Z',
        venueId: 'COINBASE',
        canonicalSymbol: 'BTC-USD',
        priceUsd: 100.09,
        quantity: 2.5,
        notionalUsd: 250.23,
        spreadBps: 2.0,
        qualityScore: 99.9,
      },
      {
        seq: 102,
        tsUtc: '2026-12-01T08:50:54.052Z',
        observedAtIso: '2026-12-01T08:50:54.052Z',
        venueId: 'COINBASE',
        canonicalSymbol: 'BTC-USD',
        priceUsd: 100.12,
        quantity: 1.8,
        notionalUsd: 180.22,
        spreadBps: 2.5,
        qualityScore: 99.9,
      },
    ];

    const liveSeries = buildTickQuoteSeries(liveTicks, SAMPLE_ASSET, orderBook);
    expect(liveSeries).toHaveLength(2);
    expect(liveSeries.every((p) => !p.isSyntheticFallback)).toBe(true);
    expect(liveSeries[0].bid).toBeLessThan(liveSeries[0].mid);
    expect(liveSeries[0].ask).toBeGreaterThan(liveSeries[0].mid);
  });

  it('assembles complete MicrostructureSuiteSnapshot with aggressive tape breakdown and provenance', () => {
    const trades: TradeTick[] = [
      { id: 't1', price: 100.1, size: 3, side: 'BUY', time: '18:10:01' },
      { id: 't2', price: 100.08, size: 1, side: 'SELL', time: '18:10:02' },
    ];
    const snap = buildMicrostructureSuiteSnapshot({
      asset: SAMPLE_ASSET,
      candles: SAMPLE_CANDLES,
      orderBook: {
        bids: [{ price: 100.08, size: 5, total: 5 }],
        asks: [{ price: 100.1, size: 3, total: 3 }],
      },
      recentTrades: trades,
    });

    expect(snap.bookProvenance).toBe('LIVE_PUBLIC_L2');
    expect(snap.footprintProvenance).toBe('ESTIMATED_FROM_OHLCV');
    expect(snap.aggressiveBuySharePct).toBe(75);
    expect(snap.aggressiveSellSharePct).toBe(25);
    expect(snap.ofiPct).toBe(25);
  });
});
