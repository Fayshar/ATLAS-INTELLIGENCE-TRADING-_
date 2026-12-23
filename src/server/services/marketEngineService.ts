import type { Candle, MarketAsset, OrderBookEntry } from '../../types/atlas.ts';
import {
  MarketTimeframe,
  buildServerCandles,
  buildServerOrderBook,
  evaluateTickIngestion,
} from '../../domain/marketInfrastructure.ts';
import {
  type PersistedMarketBar,
  pollExternalPublicMarkets,
  savePersistedMarketHistory,
} from '../../lib/marketDataConnectors.ts';
import {
  fetchPublicHistoricalCandles,
  saveHistoricalDatasets,
} from '../../lib/historicalDataStore.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import { computeOrderBookSpreadBps } from '../../domain/accuracyCalibration.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

export function pruneLegacyFlatBars(bars: PersistedMarketBar[]): PersistedMarketBar[] {
  return bars.filter((b) => {
    if (!b || !Number.isFinite(b.close) || b.close <= 0) return false;
    const isZeroRangeFlatTick =
      b.high <= b.low && b.open === b.close && (b.volume ?? 0) <= 10;
    return !isZeroRangeFlatTick;
  });
}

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

  // Prefer persisted real historical daily dataset when >= 30 bars exist on 1D timeframe
  const dsBars = runtime.strategyResearchState.datasets[symbol]?.bars ?? [];
  if (timeframe === '1D' && dsBars.length >= 30) {
    const mapped: Candle[] = dsBars.slice(-180).map((b) => ({
      time: b.date,
      open: Number(b.open.toFixed(asset.decimals)),
      high: Number(b.high.toFixed(asset.decimals)),
      low: Number(b.low.toFixed(asset.decimals)),
      close: Number(b.close.toFixed(asset.decimals)),
      volume: Math.max(1, Math.round(b.volume)),
    }));
    const last = mapped[mapped.length - 1];
    if (last && Number.isFinite(asset.price) && asset.price > 0) {
      const px = Number(asset.price.toFixed(asset.decimals));
      if (Math.abs(px - last.close) / Math.max(1e-9, last.close) < 0.25) {
        last.close = px;
        last.high = Math.max(last.high, px);
        last.low = Math.min(last.low, px);
      }
    }
    const sliced = mapped.slice(-160);
    runtime.marketInfraState.candlesCache.set(key, sliced);
    runtime.marketInfraState.candlesSourceByKey.set(key, 'HIST');
    runtime.marketInfraState.candlesProvenanceByKey.set(key, 'HISTORICAL_DATASET');
    return sliced;
  }

  // Synthetic warmup bars MUST remain explicitly tagged SYNTH (never LIVE)
  const built = buildServerCandles(asset.price, asset.decimals, timeframe, 160);
  runtime.marketInfraState.candlesCache.set(key, built);
  runtime.marketInfraState.candlesSourceByKey.set(key, 'SYNTH');
  runtime.marketInfraState.candlesProvenanceByKey.set(key, 'SYNTHETIC_WARMUP');
  return built;
}

export type CandleProvenanceDetail =
  | 'VENUE_OHLCV'
  | 'HISTORICAL_DATASET'
  | 'REBASED_SYNTHETIC'
  | 'SYNTHETIC_WARMUP';

export function getCandleProvenance(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: MarketTimeframe
): {
  source: 'LIVE' | 'HIST' | 'SYNTH';
  provenance: CandleProvenanceDetail;
  isSyntheticOhlcv: boolean;
} {
  const key = `${symbol}::${timeframe}`;
  const source = runtime.marketInfraState.candlesSourceByKey.get(key) ?? 'SYNTH';
  const provenance =
    runtime.marketInfraState.candlesProvenanceByKey.get(key) ??
    (source === 'HIST'
      ? 'HISTORICAL_DATASET'
      : source === 'LIVE'
      ? 'REBASED_SYNTHETIC'
      : 'SYNTHETIC_WARMUP');
  return {
    source,
    provenance,
    isSyntheticOhlcv: provenance === 'SYNTHETIC_WARMUP' || provenance === 'REBASED_SYNTHETIC',
  };
}

export function getEffectiveSpreadBps(
  runtime: AtlasRuntime,
  asset: Pick<MarketAsset, 'symbol' | 'spreadBps'>
): { spreadBps: number; spreadSource: 'LIVE_ORDER_BOOK' | 'STATIC_FALLBACK' } {
  const ext = runtime.marketInfraState.externalOrderBooks.get(asset.symbol);
  if (ext && ext.bids.length > 0 && ext.asks.length > 0) {
    const ageMs = Date.now() - Date.parse(ext.fetchedAtIso);
    if (ageMs < 60_000) {
      return computeOrderBookSpreadBps(ext.bids, ext.asks, asset.spreadBps);
    }
  }
  return {
    spreadBps: Number.isFinite(asset.spreadBps) ? Number(asset.spreadBps.toFixed(2)) : 0,
    spreadSource: 'STATIC_FALLBACK',
  };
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
    const [, tfRaw] = key.split('::');
    const tf = (tfRaw as MarketTimeframe) || '15M';
    const prevClose = series[series.length - 1]?.close ?? livePrice;
    if (prevClose <= 0) continue;
    const ratio = livePrice / prevClose;
    let rebased = series;
    if (Math.abs(ratio - 1) > 0.015) {
      rebased = series.map((bar) => ({
        ...bar,
        open: Number((bar.open * ratio).toFixed(decimals)),
        high: Number((bar.high * ratio).toFixed(decimals)),
        low: Number((bar.low * ratio).toFixed(decimals)),
        close: Number((bar.close * ratio).toFixed(decimals)),
      }));
    }
    // Verify no bar-to-bar startup seam exceeds 3% (which distorts GARCH vol)
    let hasDiscontinuity = false;
    for (let i = 1; i < rebased.length; i++) {
      const p0 = rebased[i - 1].close;
      const p1 = rebased[i].close;
      if (p0 > 0 && Math.abs(p1 - p0) / p0 > 0.03) {
        hasDiscontinuity = true;
        break;
      }
    }
    if (hasDiscontinuity) {
      rebased = buildServerCandles(livePrice, decimals, tf, Math.max(60, rebased.length));
    }
    runtime.marketInfraState.candlesCache.set(key, rebased);
    runtime.marketInfraState.candlesSourceByKey.set(key, 'LIVE');
    runtime.marketInfraState.candlesProvenanceByKey.set(key, 'REBASED_SYNTHETIC');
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

      const liveBookSpread =
        snap.orderBook && snap.orderBook.bids.length > 0 && snap.orderBook.asks.length > 0
          ? computeOrderBookSpreadBps(snap.orderBook.bids, snap.orderBook.asks, snap.spreadBps)
          : null;

      runtime.marketInfraState.assets[idx] = {
        ...cur,
        price: snap.price,
        spreadBps: liveBookSpread ? liveBookSpread.spreadBps : snap.spreadBps,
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
      for (const sym of Object.keys(runtime.marketInfraState.persistedHistory)) {
        const cleaned = pruneLegacyFlatBars(runtime.marketInfraState.persistedHistory[sym] ?? []);
        if (cleaned.length > 0) {
          runtime.marketInfraState.persistedHistory[sym] = cleaned;
        }
      }
      savePersistedMarketHistory(runtime.marketInfraState.persistedHistory, runtime.marketHistoryFilePath);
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

const HYDRATION_SYMBOLS = [
  'BTC/USD',
  'ETH/USD',
  'SOL/USD',
  'GOLD',
  'SPY',
  'EUR/USD',
  'USD/JPY',
  'CRUDE-WTI',
] as const;

const hydrationInFlightRuntimes = new WeakSet<AtlasRuntime>();

export async function hydrateLiveCandlesForRuntime(
  runtime: AtlasRuntime,
  options?: { fromDate?: string; forceRefresh?: boolean }
): Promise<{ hydratedDatasets: number; symbols: string[] }> {
  if (hydrationInFlightRuntimes.has(runtime)) {
    return { hydratedDatasets: 0, symbols: [] };
  }
  hydrationInFlightRuntimes.add(runtime);
  try {
    const fromDate = options?.fromDate ?? '2022-01-01';
    const symbolsToFetch = HYDRATION_SYMBOLS.filter((sym) => {
      if (options?.forceRefresh) return true;
      const ds = runtime.strategyResearchState.datasets[sym];
      return !ds || !Array.isArray(ds.bars) || ds.bars.length < 180;
    });
    if (symbolsToFetch.length === 0) {
      return { hydratedDatasets: 0, symbols: [] };
    }

    const fetchedList = await Promise.all(
      symbolsToFetch.map((sym) =>
        fetchPublicHistoricalCandles(sym, { fromDate }).catch(() => null)
      )
    );
    const updatedSymbols: string[] = [];
    for (const ds of fetchedList) {
      if (ds && Array.isArray(ds.bars) && ds.bars.length >= 30) {
        runtime.strategyResearchState.datasets[ds.symbol] = ds;
        updatedSymbols.push(ds.symbol);
        // Clear stale 1D candle cache so real historical daily bars take effect immediately
        runtime.marketInfraState.candlesCache.delete(`${ds.symbol}::1D`);
      }
    }
    if (updatedSymbols.length > 0) {
      for (const sym of Object.keys(runtime.marketInfraState.persistedHistory)) {
        runtime.marketInfraState.persistedHistory[sym] = pruneLegacyFlatBars(
          runtime.marketInfraState.persistedHistory[sym] ?? []
        );
      }
      saveHistoricalDatasets(runtime.strategyResearchState.datasets, runtime.historicalDatasetsFilePath);
      savePersistedMarketHistory(runtime.marketInfraState.persistedHistory, runtime.marketHistoryFilePath);
    }
    return {
      hydratedDatasets: updatedSymbols.length,
      symbols: updatedSymbols,
    };
  } finally {
    hydrationInFlightRuntimes.delete(runtime);
  }
}
