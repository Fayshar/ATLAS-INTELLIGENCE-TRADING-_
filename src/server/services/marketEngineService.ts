import type { Candle, MarketAsset, OrderBookEntry } from '../../types/atlas.ts';
import {
  MarketTimeframe,
  buildServerCandles,
  buildServerOrderBook,
  evaluateTickIngestion,
} from '../../domain/marketInfrastructure.ts';
import {
  pollExternalPublicMarkets,
  savePersistedMarketHistory,
} from '../../lib/marketDataConnectors.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

export function getOrBuildCandles(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: MarketTimeframe
): Candle[] {
  const key = `${symbol}::${timeframe}`;
  const existing = runtime.marketInfraState.candlesCache.get(key);
  if (existing && existing.length > 0) return existing;

  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];

  // Prefer persisted real historical dataset + persisted live bars when >= 30 bars exist
  const dsBars = runtime.strategyResearchState.datasets[symbol]?.bars ?? [];
  const histBars = runtime.marketInfraState.persistedHistory[symbol] ?? [];
  if (dsBars.length >= 30) {
    const mapped: Candle[] = dsBars.slice(-180).map((b) => ({
      time: b.date,
      open: Number(b.open.toFixed(asset.decimals)),
      high: Number(b.high.toFixed(asset.decimals)),
      low: Number(b.low.toFixed(asset.decimals)),
      close: Number(b.close.toFixed(asset.decimals)),
      volume: Math.max(1, Math.round(b.volume)),
    }));
    for (const hb of histBars.slice(-30)) {
      const ts = new Date(hb.tsIso);
      mapped.push({
        time:
          timeframe === '1D'
            ? ts.toLocaleDateString([], { month: 'short', day: 'numeric' })
            : ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        open: Number(hb.open.toFixed(asset.decimals)),
        high: Number(hb.high.toFixed(asset.decimals)),
        low: Number(hb.low.toFixed(asset.decimals)),
        close: Number(hb.close.toFixed(asset.decimals)),
        volume: Math.max(1, Math.round(hb.volume)),
      });
    }
    const sliced = mapped.slice(-160);
    runtime.marketInfraState.candlesCache.set(key, sliced);
    runtime.marketInfraState.candlesSourceByKey.set(key, 'HIST');
    return sliced;
  }

  const built = buildServerCandles(asset.price, asset.decimals, timeframe, 160);
  runtime.marketInfraState.candlesCache.set(key, built);
  runtime.marketInfraState.candlesSourceByKey.set(
    key,
    asset.feedSource === 'LIVE_PUBLIC_API' ? 'LIVE' : 'SYNTH'
  );
  return built;
}

export function getAssetOrderBook(
  runtime: AtlasRuntime,
  symbol: string,
  assetPrice: number,
  decimals: number
): { bids: OrderBookEntry[]; asks: OrderBookEntry[] } {
  const ext = runtime.marketInfraState.externalOrderBooks.get(symbol);
  if (ext && ext.bids.length > 0 && ext.asks.length > 0) {
    const ageMs = Date.now() - Date.parse(ext.fetchedAtIso);
    if (ageMs < 60_000) {
      return { bids: ext.bids, asks: ext.asks };
    }
  }
  return buildServerOrderBook(assetPrice, decimals);
}

export function getVenueForAsset(asset: MarketAsset): string {
  if (asset.category === 'Crypto') return 'BINANCE_INST';
  if (asset.category === 'Forex') return 'LMAX_DIGITAL';
  if (asset.category === 'Equities') return 'NASDAQ_INET';
  if (asset.category === 'Commodities') return 'CME_GLOBEX';
  return 'KALSHI_EVENT';
}

export function isFeedActiveForAsset(runtime: AtlasRuntime, asset: MarketAsset): boolean {
  const feedId = getVenueForAsset(asset);
  const feed = runtime.marketInfraState.feeds.find((f) => f.feedId === feedId);
  return Boolean(feed && feed.enabled && feed.status !== 'DISCONNECTED');
}

export function computeAggregateIngestionStats(runtime: AtlasRuntime) {
  const activeFeeds = runtime.marketInfraState.feeds.filter(
    (f) => f.enabled && f.status !== 'DISCONNECTED'
  );
  const ingestionRateMsgSec = activeFeeds.reduce((acc, f) => acc + f.msgPerSec, 0);
  const avgQuality =
    runtime.marketInfraState.feeds.reduce((acc, f) => acc + f.qualityScorePct, 0) /
    Math.max(1, runtime.marketInfraState.feeds.length);
  return {
    connectedVenues: activeFeeds.length,
    totalVenues: runtime.marketInfraState.feeds.length,
    ingestionRateMsgSec,
    dataQualityScore: Number(avgQuality.toFixed(2)),
    liveExternalAssets: runtime.marketInfraState.assets.filter(
      (a) => a.feedSource === 'LIVE_PUBLIC_API'
    ).length,
    lastExternalPollIso: runtime.marketInfraState.externalSyncStats.lastPollIso,
  };
}

export function rebaseSyntheticCandlesForSymbol(
  runtime: AtlasRuntime,
  symbol: string,
  livePrice: number,
  decimals: number
): void {
  if (!Number.isFinite(livePrice) || livePrice <= 0) return;
  for (const [key, series] of runtime.marketInfraState.candlesCache.entries()) {
    if (!key.startsWith(`${symbol}::`)) continue;
    const source = runtime.marketInfraState.candlesSourceByKey.get(key) ?? 'SYNTH';
    if (source !== 'SYNTH' || series.length === 0) continue;
    const prevClose = series[series.length - 1]?.close ?? livePrice;
    if (prevClose <= 0) continue;
    const ratio = livePrice / prevClose;
    if (Math.abs(ratio - 1) > 0.015) {
      const rebased = series.map((bar) => ({
        ...bar,
        open: Number((bar.open * ratio).toFixed(decimals)),
        high: Number((bar.high * ratio).toFixed(decimals)),
        low: Number((bar.low * ratio).toFixed(decimals)),
        close: Number((bar.close * ratio).toFixed(decimals)),
      }));
      runtime.marketInfraState.candlesCache.set(key, rebased);
    }
    runtime.marketInfraState.candlesSourceByKey.set(key, 'LIVE');
  }
}

export async function syncExternalMarketsOnce(
  runtime: AtlasRuntime,
  options?: {
    pollOverride?: Awaited<ReturnType<typeof pollExternalPublicMarkets>>;
    nowMs?: number;
  }
) {
  if (runtime.metrics.externalSyncInFlight) {
    return { liveCount: 0, failuresCount: 0, attemptedAtIso: new Date().toISOString() };
  }
  runtime.metrics.externalSyncInFlight = true;
  try {
    const nowMs = options?.nowMs ?? Date.now();
    const poll = options?.pollOverride ?? (await pollExternalPublicMarkets());
    runtime.marketInfraState.externalSyncStats = {
      lastPollIso: poll.attemptedAtIso,
      liveCount: poll.liveCount,
      failuresCount: poll.failuresCount,
    };

    const syncedSymbols = new Set<string>();
    for (const snap of poll.snapshots) {
      const idx = runtime.marketInfraState.assets.findIndex((a) => a.symbol === snap.symbol);
      if (idx === -1) continue;
      const cur = runtime.marketInfraState.assets[idx];
      const feedId = getVenueForAsset(cur);
      const feed = runtime.marketInfraState.feeds.find((f) => f.feedId === feedId);
      const seqKey = `${feedId}:${cur.symbol}`;
      const lastSeqForSymbol = runtime.marketInfraState.lastSequenceBySymbol.get(seqKey) ?? 0;

      const gmos = evaluateGmosSessionWindow({
        utcMs: nowMs,
        assetClass: cur.category,
        symbol: cur.symbol,
      });

      if (cur.feedSource === 'LIVE_PUBLIC_API' && cur.price > 0) {
        const evalRes = evaluateTickIngestion({
          feedId,
          venueSymbol: snap.symbol.replace('/', ''),
          rawPrice: snap.price,
          rawQuantity: 1.0,
          referencePrice: cur.price,
          collarBps: Math.max(runtime.marketInfraState.collarBps, 600),
          sequence: snap.sequence,
          lastSequence: lastSeqForSymbol,
          latencyMs: Math.min(snap.latencyMs, runtime.marketInfraState.maxStaleMs),
          maxStaleMs: Math.max(runtime.marketInfraState.maxStaleMs, 3500),
        });
        if (!evalRes.accepted && evalRes.qualityEvent) {
          runtime.marketInfraState.totalTicksQuarantined += 1;
          runtime.marketInfraState.qualityEvents = [
            evalRes.qualityEvent,
            ...runtime.marketInfraState.qualityEvents.slice(0, 29),
          ];
          continue;
        }
      }

      runtime.marketInfraState.lastSequenceBySymbol.set(seqKey, snap.sequence);
      syncedSymbols.add(cur.symbol);

      if (gmos.equityOrCmeMarketClosed) {
        runtime.marketInfraState.assets[idx] = {
          ...cur,
          price: snap.price,
          spreadBps: snap.spreadBps,
          high24h: snap.high24h ?? Math.max(cur.high24h, snap.price),
          low24h: snap.low24h ?? Math.min(cur.low24h, snap.price),
          change24h: snap.change24h ?? cur.change24h,
          volume24h: snap.volume24h ?? cur.volume24h,
          feedSource: 'SESSION_CLOSED',
          sessionClosed: true,
          externalVenue: snap.venueName,
          lastExternalSyncIso: snap.fetchedAtIso,
        };
        if (feed && feed.enabled && feed.status !== 'DISCONNECTED') {
          feed.feedSource = 'SESSION_CLOSED';
          feed.externalEndpoint = snap.endpoint;
          feed.latencyMs = snap.latencyMs;
          feed.lastHeartbeatIso = snap.fetchedAtIso;
          feed.lastSeq = Math.max(feed.lastSeq, snap.sequence);
        }
        continue;
      }

      const wasSimulated = cur.feedSource !== 'LIVE_PUBLIC_API';
      if (wasSimulated) {
        rebaseSyntheticCandlesForSymbol(runtime, cur.symbol, snap.price, cur.decimals);
        delete runtime.arateSnapshotsBySymbol[cur.symbol];
        runtime.quantIntelState.priceHistoryMap[cur.symbol] = [snap.price];
      }

      runtime.marketInfraState.assets[idx] = {
        ...cur,
        price: snap.price,
        spreadBps: snap.spreadBps,
        high24h: snap.high24h ?? Math.max(cur.high24h, snap.price),
        low24h: snap.low24h ?? Math.min(cur.low24h, snap.price),
        change24h: snap.change24h ?? cur.change24h,
        volume24h: snap.volume24h ?? cur.volume24h,
        feedSource: 'LIVE_PUBLIC_API',
        sessionClosed: false,
        externalVenue: snap.venueName,
        lastExternalSyncIso: snap.fetchedAtIso,
      };

      if (snap.orderBook && snap.orderBook.bids.length > 0 && snap.orderBook.asks.length > 0) {
        runtime.marketInfraState.externalOrderBooks.set(cur.symbol, {
          bids: snap.orderBook.bids,
          asks: snap.orderBook.asks,
          venue: snap.venueName,
          fetchedAtIso: snap.fetchedAtIso,
        });
      }

      if (feed && feed.enabled && feed.status !== 'DISCONNECTED') {
        feed.feedSource = 'LIVE_PUBLIC_API';
        feed.externalEndpoint = snap.endpoint;
        feed.latencyMs = snap.latencyMs;
        feed.lastHeartbeatIso = snap.fetchedAtIso;
        feed.lastSeq = Math.max(feed.lastSeq, snap.sequence);
      }

      const histArr = runtime.marketInfraState.persistedHistory[cur.symbol] ?? [];
      const prevBar = histArr[histArr.length - 1];
      histArr.push({
        tsIso: snap.fetchedAtIso,
        open: prevBar ? prevBar.close : snap.price,
        high: Math.max(prevBar?.close ?? snap.price, snap.price),
        low: Math.min(prevBar?.close ?? snap.price, snap.price),
        close: snap.price,
        volume: 1,
        source: 'LIVE_PUBLIC_API',
      });
      if (histArr.length > 400) histArr.shift();
      runtime.marketInfraState.persistedHistory[cur.symbol] = histArr;
    }

    runtime.marketInfraState.assets = runtime.marketInfraState.assets.map((asset) => {
      if (syncedSymbols.has(asset.symbol)) return asset;
      const gmos = evaluateGmosSessionWindow({
        utcMs: nowMs,
        assetClass: asset.category,
        symbol: asset.symbol,
      });
      if (gmos.equityOrCmeMarketClosed) {
        return { ...asset, feedSource: 'SESSION_CLOSED' as const, sessionClosed: true };
      }
      if (asset.feedSource === 'LIVE_PUBLIC_API') {
        const age = asset.lastExternalSyncIso ? nowMs - Date.parse(asset.lastExternalSyncIso) : Infinity;
        if (age > 45_000) {
          return { ...asset, feedSource: 'SIMULATED_RANDOM_WALK' as const, sessionClosed: false };
        }
      }
      return asset;
    });

    if (poll.liveCount > 0 && !options?.pollOverride) {
      savePersistedMarketHistory(runtime.marketInfraState.persistedHistory);
    }

    return {
      liveCount: poll.liveCount,
      failuresCount: poll.failuresCount,
      attemptedAtIso: poll.attemptedAtIso,
    };
  } finally {
    runtime.metrics.externalSyncInFlight = false;
  }
}
