import fs from 'fs';
import path from 'path';
import type { OrderBookEntry } from '../types/atlas.ts';

export interface ExternalQuoteSnapshot {
  symbol: string;
  price: number;
  spreadBps: number;
  high24h?: number;
  low24h?: number;
  change24h?: number;
  volume24h?: string;
  source: 'LIVE_PUBLIC_API';
  venueName: string;
  endpoint: string;
  sequence: number;
  fetchedAtIso: string;
  latencyMs: number;
  orderBook?: {
    bids: OrderBookEntry[];
    asks: OrderBookEntry[];
  };
}

export interface PersistedMarketBar {
  tsIso: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  source: 'LIVE_PUBLIC_API' | 'SIMULATED_RANDOM_WALK';
}

export interface MarketHistoryDiskState {
  version: 1;
  savedAtIso: string;
  seriesBySymbol: Record<string, PersistedMarketBar[]>;
}

const COINBASE_PRODUCTS: Array<{ symbol: string; productId: string; decimals: number }> = [
  { symbol: 'BTC/USD', productId: 'BTC-USD', decimals: 2 },
  { symbol: 'ETH/USD', productId: 'ETH-USD', decimals: 2 },
  { symbol: 'SOL/USD', productId: 'SOL-USD', decimals: 2 },
];

const KRAKEN_PAIRS: Array<{ symbol: string; pair: string; key: string; decimals: number }> = [
  { symbol: 'BTC/USD', pair: 'XBTUSD', key: 'XXBTZUSD', decimals: 2 },
  { symbol: 'ETH/USD', pair: 'ETHUSD', key: 'XETHZUSD', decimals: 2 },
  { symbol: 'SOL/USD', pair: 'SOLUSD', key: 'SOLUSD', decimals: 2 },
];

const YAHOO_SYMBOLS: Array<{ symbol: string; yahooTicker: string; decimals: number }> = [
  { symbol: 'NVDA', yahooTicker: 'NVDA', decimals: 2 },
  { symbol: 'SPY', yahooTicker: 'SPY', decimals: 2 },
  { symbol: 'GOLD', yahooTicker: 'GC=F', decimals: 2 },
  { symbol: 'CRUDE-WTI', yahooTicker: 'CL=F', decimals: 2 },
];

function resolveMarketHistoryPath(customPath?: string): string {
  if (customPath) return customPath;
  const baseState = process.env.ATLAS_STATE_PATH?.trim();
  if (baseState) {
    return path.join(path.dirname(path.resolve(baseState)), 'market-history.json');
  }
  return path.resolve(process.cwd(), '.atlas-data', 'market-history.json');
}

export function loadPersistedMarketHistory(
  customPath?: string
): Record<string, PersistedMarketBar[]> {
  const filePath = resolveMarketHistoryPath(customPath);
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<MarketHistoryDiskState>;
    if (parsed && parsed.version === 1 && parsed.seriesBySymbol && typeof parsed.seriesBySymbol === 'object') {
      return parsed.seriesBySymbol;
    }
  } catch {
    // Ignore corrupt history file and regenerate cleanly
  }
  return {};
}

export function savePersistedMarketHistory(
  seriesBySymbol: Record<string, PersistedMarketBar[]>,
  customPath?: string
): void {
  const filePath = resolveMarketHistoryPath(customPath);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const payload: MarketHistoryDiskState = {
    version: 1,
    savedAtIso: new Date().toISOString(),
    seriesBySymbol,
  };
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number = 3200): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ATLAS-Market-Connector/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function buildDepthLevels(
  rawLevels: Array<[string | number, string | number, ...unknown[]]>,
  decimals: number
): OrderBookEntry[] {
  let cumulative = 0;
  const levels: OrderBookEntry[] = [];
  for (const lvl of rawLevels.slice(0, 8)) {
    const px = Number(lvl[0]);
    const sz = Number(lvl[1]);
    if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(sz) || sz <= 0) continue;
    cumulative += sz;
    levels.push({
      price: Number(px.toFixed(decimals)),
      size: Number(sz.toFixed(4)),
      total: Number(cumulative.toFixed(4)),
    });
  }
  return levels;
}

async function fetchCoinbaseSnapshot(cfg: {
  symbol: string;
  productId: string;
  decimals: number;
}): Promise<ExternalQuoteSnapshot | null> {
  const start = performance.now();
  try {
    const bookUrl = `https://api.exchange.coinbase.com/products/${cfg.productId}/book?level=2`;
    const statsUrl = `https://api.exchange.coinbase.com/products/${cfg.productId}/stats`;
    const [book, stats] = await Promise.all([
      fetchJsonWithTimeout<{
        sequence?: number;
        bids?: Array<[string, string, number]>;
        asks?: Array<[string, string, number]>;
      }>(bookUrl),
      fetchJsonWithTimeout<{
        open?: string;
        high?: string;
        low?: string;
        last?: string;
        volume?: string;
      }>(statsUrl).catch(() => null),
    ]);

    const bids = buildDepthLevels(book.bids ?? [], cfg.decimals);
    const asks = buildDepthLevels(book.asks ?? [], cfg.decimals);
    if (bids.length === 0 || asks.length === 0) return null;

    const bestBid = bids[0].price;
    const bestAsk = asks[0].price;
    if (bestAsk <= bestBid) return null;
    const mid = Number(((bestBid + bestAsk) / 2).toFixed(cfg.decimals));
    const spreadBps = Number((((bestAsk - bestBid) / mid) * 10000).toFixed(2));
    const openPx = stats?.open ? Number(stats.open) : NaN;
    const change24h =
      Number.isFinite(openPx) && openPx > 0
        ? Number((((mid - openPx) / openPx) * 100).toFixed(2))
        : undefined;
    const volUsd = stats?.volume ? Number(stats.volume) * mid : NaN;
    const volume24h =
      Number.isFinite(volUsd) && volUsd > 0
        ? volUsd >= 1e9
          ? `$${(volUsd / 1e9).toFixed(2)}B`
          : `$${(volUsd / 1e6).toFixed(1)}M`
        : undefined;

    return {
      symbol: cfg.symbol,
      price: mid,
      spreadBps: Math.max(0.1, spreadBps),
      high24h: stats?.high && Number.isFinite(Number(stats.high)) ? Number(stats.high) : undefined,
      low24h: stats?.low && Number.isFinite(Number(stats.low)) ? Number(stats.low) : undefined,
      change24h,
      volume24h,
      source: 'LIVE_PUBLIC_API',
      venueName: 'Coinbase Exchange Public',
      endpoint: bookUrl,
      sequence: typeof book.sequence === 'number' ? book.sequence : Date.now(),
      fetchedAtIso: new Date().toISOString(),
      latencyMs: Number((performance.now() - start).toFixed(1)),
      orderBook: { bids, asks },
    };
  } catch {
    return null;
  }
}

async function fetchKrakenSnapshot(cfg: {
  symbol: string;
  pair: string;
  key: string;
  decimals: number;
}): Promise<ExternalQuoteSnapshot | null> {
  const start = performance.now();
  try {
    const depthUrl = `https://api.kraken.com/0/public/Depth?pair=${cfg.pair}&count=8`;
    const json = await fetchJsonWithTimeout<{
      error?: string[];
      result?: Record<
        string,
        {
          bids?: Array<[string, string, number]>;
          asks?: Array<[string, string, number]>;
        }
      >;
    }>(depthUrl);
    if (!json.result || (json.error && json.error.length > 0)) return null;
    const book = json.result[cfg.key] ?? Object.values(json.result)[0];
    if (!book) return null;
    const bids = buildDepthLevels(book.bids ?? [], cfg.decimals);
    const asks = buildDepthLevels(book.asks ?? [], cfg.decimals);
    if (bids.length === 0 || asks.length === 0 || asks[0].price <= bids[0].price) return null;
    const mid = Number(((bids[0].price + asks[0].price) / 2).toFixed(cfg.decimals));
    const spreadBps = Number((((asks[0].price - bids[0].price) / mid) * 10000).toFixed(2));
    return {
      symbol: cfg.symbol,
      price: mid,
      spreadBps: Math.max(0.1, spreadBps),
      source: 'LIVE_PUBLIC_API',
      venueName: 'Kraken Public REST',
      endpoint: depthUrl,
      sequence: Date.now(),
      fetchedAtIso: new Date().toISOString(),
      latencyMs: Number((performance.now() - start).toFixed(1)),
      orderBook: { bids, asks },
    };
  } catch {
    return null;
  }
}

async function fetchFrankfurterFx(): Promise<ExternalQuoteSnapshot[]> {
  const start = performance.now();
  const url = 'https://api.frankfurter.app/latest?from=USD&to=EUR,JPY';
  try {
    const data = await fetchJsonWithTimeout<{
      date?: string;
      rates?: { EUR?: number; JPY?: number };
    }>(url);
    const latencyMs = Number((performance.now() - start).toFixed(1));
    const fetchedAtIso = new Date().toISOString();
    const out: ExternalQuoteSnapshot[] = [];
    if (typeof data.rates?.EUR === 'number' && data.rates.EUR > 0) {
      out.push({
        symbol: 'EUR/USD',
        price: Number((1 / data.rates.EUR).toFixed(4)),
        spreadBps: 0.6,
        source: 'LIVE_PUBLIC_API',
        venueName: 'ECB / Frankfurter Public',
        endpoint: url,
        sequence: Date.now(),
        fetchedAtIso,
        latencyMs,
      });
    }
    if (typeof data.rates?.JPY === 'number' && data.rates.JPY > 0) {
      out.push({
        symbol: 'USD/JPY',
        price: Number(data.rates.JPY.toFixed(2)),
        spreadBps: 0.7,
        source: 'LIVE_PUBLIC_API',
        venueName: 'ECB / Frankfurter Public',
        endpoint: url,
        sequence: Date.now(),
        fetchedAtIso,
        latencyMs,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYahooQuote(cfg: {
  symbol: string;
  yahooTicker: string;
  decimals: number;
}): Promise<ExternalQuoteSnapshot | null> {
  const start = performance.now();
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    cfg.yahooTicker
  )}?interval=1d&range=5d`;
  try {
    const data = await fetchJsonWithTimeout<{
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
          };
        }>;
      };
    }>(url);
    const meta = data.chart?.result?.[0]?.meta;
    const px = meta?.regularMarketPrice;
    if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) return null;
    const prevClose = meta?.chartPreviousClose;
    const change24h =
      typeof prevClose === 'number' && prevClose > 0
        ? Number((((px - prevClose) / prevClose) * 100).toFixed(2))
        : undefined;
    return {
      symbol: cfg.symbol,
      price: Number(px.toFixed(cfg.decimals)),
      spreadBps: cfg.symbol === 'SPY' ? 0.8 : 2.2,
      high24h:
        typeof meta?.regularMarketDayHigh === 'number'
          ? Number(meta.regularMarketDayHigh.toFixed(cfg.decimals))
          : undefined,
      low24h:
        typeof meta?.regularMarketDayLow === 'number'
          ? Number(meta.regularMarketDayLow.toFixed(cfg.decimals))
          : undefined,
      change24h,
      source: 'LIVE_PUBLIC_API',
      venueName: 'Yahoo Finance Public Chart',
      endpoint: url,
      sequence: Date.now(),
      fetchedAtIso: new Date().toISOString(),
      latencyMs: Number((performance.now() - start).toFixed(1)),
    };
  } catch {
    return null;
  }
}

const BINANCE_PUBLIC_PAIRS: Array<{ symbol: string; pair: string; decimals: number }> = [
  { symbol: 'BTC/USD', pair: 'BTCUSDT', decimals: 2 },
  { symbol: 'ETH/USD', pair: 'ETHUSDT', decimals: 2 },
  { symbol: 'SOL/USD', pair: 'SOLUSDT', decimals: 2 },
];

async function fetchBinancePublicSnapshot(cfg: {
  symbol: string;
  pair: string;
  decimals: number;
}): Promise<ExternalQuoteSnapshot | null> {
  const start = performance.now();
  try {
    const depthUrl = `https://api.binance.com/api/v3/depth?symbol=${cfg.pair}&limit=10`;
    const tickerUrl = `https://api.binance.com/api/v3/ticker/24hr?symbol=${cfg.pair}`;
    const [book, ticker] = await Promise.all([
      fetchJsonWithTimeout<{
        lastUpdateId?: number;
        bids?: Array<[string, string]>;
        asks?: Array<[string, string]>;
      }>(depthUrl),
      fetchJsonWithTimeout<{
        highPrice?: string;
        lowPrice?: string;
        priceChangePercent?: string;
        quoteVolume?: string;
      }>(tickerUrl).catch(() => null),
    ]);
    const bids = buildDepthLevels(book.bids ?? [], cfg.decimals);
    const asks = buildDepthLevels(book.asks ?? [], cfg.decimals);
    if (bids.length === 0 || asks.length === 0 || asks[0].price <= bids[0].price) return null;

    const mid = Number(((bids[0].price + asks[0].price) / 2).toFixed(cfg.decimals));
    const spreadBps = Number((((asks[0].price - bids[0].price) / mid) * 10000).toFixed(2));
    const qVol = ticker?.quoteVolume ? Number(ticker.quoteVolume) : NaN;
    const volume24h =
      Number.isFinite(qVol) && qVol > 0
        ? qVol >= 1e9
          ? `$${(qVol / 1e9).toFixed(2)}B`
          : `$${(qVol / 1e6).toFixed(1)}M`
        : undefined;

    return {
      symbol: cfg.symbol,
      price: mid,
      spreadBps: Math.max(0.1, spreadBps),
      high24h: ticker?.highPrice && Number.isFinite(Number(ticker.highPrice)) ? Number(ticker.highPrice) : undefined,
      low24h: ticker?.lowPrice && Number.isFinite(Number(ticker.lowPrice)) ? Number(ticker.lowPrice) : undefined,
      change24h:
        ticker?.priceChangePercent && Number.isFinite(Number(ticker.priceChangePercent))
          ? Number(Number(ticker.priceChangePercent).toFixed(2))
          : undefined,
      volume24h,
      source: 'LIVE_PUBLIC_API',
      venueName: 'Binance Global Public',
      endpoint: depthUrl,
      sequence: typeof book.lastUpdateId === 'number' ? book.lastUpdateId : Date.now(),
      fetchedAtIso: new Date().toISOString(),
      latencyMs: Number((performance.now() - start).toFixed(1)),
      orderBook: { bids, asks },
    };
  } catch {
    return null;
  }
}

export async function pollExternalPublicMarkets(): Promise<{
  snapshots: ExternalQuoteSnapshot[];
  attemptedAtIso: string;
  liveCount: number;
  failuresCount: number;
}> {
  const attemptedAtIso = new Date().toISOString();
  const snapshots: ExternalQuoteSnapshot[] = [];
  let failuresCount = 0;

  // Crypto: Coinbase primary, Kraken secondary, Binance Global Public tertiary
  const cryptoResults = await Promise.all(
    COINBASE_PRODUCTS.map(async (cb) => {
      const primary = await fetchCoinbaseSnapshot(cb);
      if (primary) return primary;
      const krakenCfg = KRAKEN_PAIRS.find((k) => k.symbol === cb.symbol);
      if (krakenCfg) {
        const secondary = await fetchKrakenSnapshot(krakenCfg);
        if (secondary) return secondary;
      }
      const binanceCfg = BINANCE_PUBLIC_PAIRS.find((b) => b.symbol === cb.symbol);
      if (binanceCfg) {
        const tertiary = await fetchBinancePublicSnapshot(binanceCfg);
        if (tertiary) return tertiary;
      }
      return null;
    })
  );
  for (const res of cryptoResults) {
    if (res) snapshots.push(res);
    else failuresCount += 1;
  }

  // Forex: ECB / Frankfurter
  const fxResults = await fetchFrankfurterFx();
  if (fxResults.length > 0) {
    snapshots.push(...fxResults);
  } else {
    failuresCount += 2;
  }

  // Equities / Commodities: Yahoo Finance Public Chart
  const yahooResults = await Promise.all(YAHOO_SYMBOLS.map((y) => fetchYahooQuote(y)));
  for (const res of yahooResults) {
    if (res) snapshots.push(res);
    else failuresCount += 1;
  }

  return {
    snapshots,
    attemptedAtIso,
    liveCount: snapshots.length,
    failuresCount,
  };
}
