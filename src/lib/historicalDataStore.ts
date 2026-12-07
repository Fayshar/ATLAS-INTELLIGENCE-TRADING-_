import fs from 'fs';
import path from 'path';
import { sha256Hex } from '../domain/auditChain.ts';
import type { HistoricalOhlcvBar } from '../domain/strategyBacktester.ts';

export interface PersistedHistoricalDataset {
  datasetId: string;
  symbol: string;
  source:
    | 'COINBASE_PUBLIC_CANDLES'
    | 'FRANKFURTER_FX_HISTORY'
    | 'YAHOO_PUBLIC_CHART'
    | 'CUSTOM_VERIFIED';
  fetchedAtIso: string;
  checksum: string;
  barCount: number;
  startDate: string;
  endDate: string;
  bars: HistoricalOhlcvBar[];
}

interface HistoricalDatasetsDiskFile {
  version: 1;
  savedAtIso: string;
  datasets: Record<string, PersistedHistoricalDataset>;
}

function resolveHistoricalFilePath(customPath?: string): string {
  if (customPath) return customPath;
  const baseState = process.env.ATLAS_STATE_PATH?.trim();
  if (baseState) {
    return path.join(path.dirname(path.resolve(baseState)), 'historical-datasets.json');
  }
  return path.resolve(process.cwd(), '.atlas-data', 'historical-datasets.json');
}

export function computeBarsChecksum(bars: HistoricalOhlcvBar[]): string {
  const canonical = bars
    .map((b) => `${b.date}:${b.open}:${b.high}:${b.low}:${b.close}:${b.volume}`)
    .join('|');
  return `0x${sha256Hex(canonical)}`;
}

export function loadHistoricalDatasets(
  customPath?: string
): Record<string, PersistedHistoricalDataset> {
  const filePath = resolveHistoricalFilePath(customPath);
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<HistoricalDatasetsDiskFile>;
    if (parsed && parsed.version === 1 && parsed.datasets && typeof parsed.datasets === 'object') {
      return parsed.datasets;
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

export function saveHistoricalDatasets(
  datasets: Record<string, PersistedHistoricalDataset>,
  customPath?: string
): void {
  const filePath = resolveHistoricalFilePath(customPath);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const payload: HistoricalDatasetsDiskFile = {
    version: 1,
    savedAtIso: new Date().toISOString(),
    datasets,
  };
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function summarizeHistoricalDatasets(
  datasets: Record<string, PersistedHistoricalDataset>
) {
  return Object.values(datasets).map((ds) => {
    const startYear = Number(ds.startDate?.slice(0, 4));
    const endYear = Number(ds.endDate?.slice(0, 4));
    const yearsCovered =
      Number.isFinite(startYear) && Number.isFinite(endYear) && endYear >= startYear
        ? endYear - startYear + 1
        : 0;
    return {
      datasetId: ds.datasetId,
      symbol: ds.symbol,
      source: ds.source,
      fetchedAtIso: ds.fetchedAtIso,
      checksum: ds.checksum,
      barCount: ds.barCount,
      startDate: ds.startDate,
      endDate: ds.endDate,
      yearsCovered,
      coversFrom2006: Number.isFinite(startYear) && startYear <= 2006,
    };
  });
}

async function fetchJson<T>(url: string, timeoutMs: number = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ATLAS-Historical-Loader/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicHistoricalCandles(
  symbol: string,
  options?: { fromDate?: string }
): Promise<PersistedHistoricalDataset | null> {
  const normalizedSym = symbol.trim().toUpperCase();
  const fetchedAtIso = new Date().toISOString();
  const fromDateStr = options?.fromDate ?? '2006-01-01';
  const period1Sec = Math.floor(Date.parse(`${fromDateStr}T00:00:00Z`) / 1000) || 1136073600;
  const period2Sec = Math.floor(Date.now() / 1000);

  // 1. Equities, Commodities, FX & Crypto via Yahoo Finance chart v8 (supports 2006-01-01 -> present)
  const yahooMap: Record<string, string> = {
    NVDA: 'NVDA',
    SPY: 'SPY',
    GOLD: 'GC=F',
    XAUUSD: 'GC=F',
    'CRUDE-WTI': 'CL=F',
    'EUR/USD': 'EURUSD=X',
    'USD/JPY': 'USDJPY=X',
    'GBP/USD': 'GBPUSD=X',
    'BTC/USD': 'BTC-USD',
    'ETH/USD': 'ETH-USD',
    'SOL/USD': 'SOL-USD',
  };
  if (yahooMap[normalizedSym]) {
    try {
      const ticker = yahooMap[normalizedSym];
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        ticker
      )}?interval=1d&period1=${period1Sec}&period2=${period2Sec}`;
      const data = await fetchJson<{
        chart?: {
          result?: Array<{
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      }>(url);
      const res = data.chart?.result?.[0];
      const timestamps = res?.timestamp ?? [];
      const quote = res?.indicators?.quote?.[0];
      const seen = new Set<string>();
      const bars: HistoricalOhlcvBar[] = [];

      if (quote) {
        for (let i = 0; i < timestamps.length; i++) {
          const tsMs = timestamps[i] * 1000;
          const open = quote.open?.[i];
          const high = quote.high?.[i];
          const low = quote.low?.[i];
          const close = quote.close?.[i];
          const vol = quote.volume?.[i] ?? 0;
          if (
            typeof open !== 'number' ||
            typeof high !== 'number' ||
            typeof low !== 'number' ||
            typeof close !== 'number' ||
            !Number.isFinite(open) ||
            !Number.isFinite(close) ||
            open <= 0 ||
            close <= 0
          ) {
            continue;
          }
          const date = new Date(tsMs).toISOString().slice(0, 10);
          if (seen.has(date)) continue;
          seen.add(date);
          bars.push({
            timestampMs: tsMs,
            date,
            open: Number(open.toFixed(4)),
            high: Number(high.toFixed(4)),
            low: Number(low.toFixed(4)),
            close: Number(close.toFixed(4)),
            volume: Math.max(0, Math.round(vol)),
          });
        }
      }

      if (bars.length >= 20) {
        return {
          datasetId: `HIST-${normalizedSym.replace(/[^A-Z0-9]/g, '')}-${bars.length}D`,
          symbol: normalizedSym,
          source: 'YAHOO_PUBLIC_CHART',
          fetchedAtIso,
          checksum: computeBarsChecksum(bars),
          barCount: bars.length,
          startDate: bars[0].date,
          endDate: bars[bars.length - 1].date,
          bars,
        };
      }
    } catch {
      // Fall through to secondary providers
    }
  }

  // 2. Forex via Frankfurter historical ECB time-series (chunked back to 2006-01-01)
  if (normalizedSym === 'EUR/USD' || normalizedSym === 'USD/JPY' || normalizedSym === 'GBP/USD') {
    try {
      const endYear = new Date().getUTCFullYear();
      const startYear = Math.max(2006, Number(fromDateStr.slice(0, 4)) || 2006);
      const targetCcy =
        normalizedSym === 'EUR/USD' ? 'EUR' : normalizedSym === 'GBP/USD' ? 'GBP' : 'JPY';
      const todayStr = new Date().toISOString().slice(0, 10);
      const allEntries: Array<[string, Record<string, number>]> = [];

      for (let chunkStart = startYear; chunkStart <= endYear; chunkStart += 5) {
        const chunkEnd = Math.min(endYear, chunkStart + 4);
        const startStr = `${chunkStart}-01-01`;
        const endStr = chunkEnd === endYear ? todayStr : `${chunkEnd}-12-31`;
        const url = `https://api.frankfurter.app/${startStr}..${endStr}?from=USD&to=${targetCcy}`;
        const json = await fetchJson<{
          rates?: Record<string, Record<string, number>>;
        }>(url);
        allEntries.push(...Object.entries(json.rates ?? {}));
      }

      allEntries.sort(([d1], [d2]) => d1.localeCompare(d2));
      const seen = new Set<string>();
      const bars: HistoricalOhlcvBar[] = [];
      let prevClose: number | null = null;
      for (const [date, rateObj] of allEntries) {
        if (seen.has(date)) continue;
        const rawRate = rateObj?.[targetCcy];
        if (typeof rawRate !== 'number' || rawRate <= 0) continue;
        seen.add(date);
        const close =
          normalizedSym === 'USD/JPY'
            ? Number(rawRate.toFixed(3))
            : Number((1 / rawRate).toFixed(5));
        const open = prevClose ?? close;
        const high = Math.max(open, close);
        const low = Math.min(open, close);
        bars.push({
          timestampMs: Date.parse(`${date}T00:00:00Z`),
          date,
          open,
          high,
          low,
          close,
          volume: 1000,
        });
        prevClose = close;
      }

      if (bars.length >= 20) {
        return {
          datasetId: `HIST-${normalizedSym.replace(/[^A-Z0-9]/g, '')}-${bars.length}D`,
          symbol: normalizedSym,
          source: 'FRANKFURTER_FX_HISTORY',
          fetchedAtIso,
          checksum: computeBarsChecksum(bars),
          barCount: bars.length,
          startDate: bars[0].date,
          endDate: bars[bars.length - 1].date,
          bars,
        };
      }
    } catch {
      // Fail cleanly
    }
  }

  // 3. Crypto fallback via Coinbase Exchange public daily candles
  const coinbaseMap: Record<string, string> = {
    'BTC/USD': 'BTC-USD',
    'ETH/USD': 'ETH-USD',
    'SOL/USD': 'SOL-USD',
  };
  if (coinbaseMap[normalizedSym]) {
    try {
      const pair = coinbaseMap[normalizedSym];
      const url = `https://api.exchange.coinbase.com/products/${pair}/candles?granularity=86400`;
      const raw = await fetchJson<Array<[number, number, number, number, number, number]>>(url);
      const seen = new Set<string>();
      const bars: HistoricalOhlcvBar[] = raw
        .slice()
        .sort((a, b) => a[0] - b[0])
        .map((c) => {
          const tsMs = c[0] * 1000;
          const date = new Date(tsMs).toISOString().slice(0, 10);
          return {
            timestampMs: tsMs,
            date,
            low: Number(c[1]),
            high: Number(c[2]),
            open: Number(c[3]),
            close: Number(c[4]),
            volume: Number(c[5]),
          };
        })
        .filter((b) => {
          if (seen.has(b.date)) return false;
          if (!Number.isFinite(b.open) || !Number.isFinite(b.close) || b.open <= 0 || b.close <= 0) {
            return false;
          }
          seen.add(b.date);
          return true;
        });

      if (bars.length >= 20) {
        return {
          datasetId: `HIST-${normalizedSym.replace(/[^A-Z0-9]/g, '')}-${bars.length}D`,
          symbol: normalizedSym,
          source: 'COINBASE_PUBLIC_CANDLES',
          fetchedAtIso,
          checksum: computeBarsChecksum(bars),
          barCount: bars.length,
          startDate: bars[0].date,
          endDate: bars[bars.length - 1].date,
          bars,
        };
      }
    } catch {
      // Fail cleanly
    }
  }

  return null;
}
