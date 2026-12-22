// Pure Market Infrastructure Domain Layer — Shared between Server Engine, Client UI, and Tests

import { sha256Hex } from './auditChain.ts';
import { normalizeMarketTick } from './riskInvariants.ts';

export type MarketTimeframe = '1M' | '5M' | '15M' | '1H' | '1D';

export interface VenueFeedConnector {
  feedId: string;
  venueName: string;
  assetClasses: string[];
  protocol: 'WS_BINARY' | 'FIX_FAST' | 'REST_POLL';
  status: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED';
  enabled: boolean;
  latencyMs: number;
  msgPerSec: number;
  lastSeq: number;
  lastHeartbeatIso: string;
  droppedPackets: number;
  qualityScorePct: number;
  feedSource?: 'LIVE_PUBLIC_API' | 'SIMULATED_RANDOM_WALK' | 'SESSION_CLOSED';
  externalEndpoint?: string;
}

export interface DataQualityEvent {
  id: string;
  timestamp: string;
  feedId: string;
  venueSymbol: string;
  canonicalSymbol: string;
  ruleViolated: 'PRICE_COLLAR' | 'SEQUENCE_GAP' | 'STALE_FEED' | 'INVALID_VALUE';
  rawPrice: number;
  referencePrice: number;
  severity: 'CRITICAL' | 'WARNING';
  actionTaken: 'QUARANTINED' | 'DROPPED' | 'FLAGGED';
  details: string;
}

export interface NormalizedTickRecord {
  seq: number;
  tsUtc: string;
  observedAtIso?: string;
  receivedAtIso?: string;
  ingestionSkewMs?: number;
  canonicalSymbol: string;
  venueId: string;
  priceUsd: number;
  quantity: number;
  notionalUsd: number;
  spreadBps: number;
  qualityScore: number;
}

export interface TimestampedBarCandidate {
  barStartEpochMs: number;
  observedAtIso?: string;
  receivedAtIso?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TimescalePartitionStat {
  partitionName: string;
  hypertable: string;
  chunkRange: string;
  rowCount: number;
  uncompressedMb: number;
  compressedMb: number;
  compressionRatio: string;
  status: 'ACTIVE_HOT' | 'COMPRESSED_WARM';
}

export const INITIAL_VENUE_FEEDS: VenueFeedConnector[] = [
  {
    feedId: 'BINANCE_INST',
    venueName: 'Binance Institutional',
    assetClasses: ['CRYPTO'],
    protocol: 'WS_BINARY',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 11.4,
    msgPerSec: 12450,
    lastSeq: 489201,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 99.99,
  },
  {
    feedId: 'COINBASE_PRIME',
    venueName: 'Coinbase Prime',
    assetClasses: ['CRYPTO'],
    protocol: 'WS_BINARY',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 16.8,
    msgPerSec: 4820,
    lastSeq: 312044,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 99.98,
  },
  {
    feedId: 'LMAX_DIGITAL',
    venueName: 'LMAX Digital FX',
    assetClasses: ['FOREX'],
    protocol: 'FIX_FAST',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 7.2,
    msgPerSec: 5190,
    lastSeq: 804112,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 100.0,
  },
  {
    feedId: 'NASDAQ_INET',
    venueName: 'Nasdaq INET (ITCH)',
    assetClasses: ['EQUITY', 'INDEX'],
    protocol: 'FIX_FAST',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 2.4,
    msgPerSec: 4610,
    lastSeq: 992104,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 99.99,
  },
  {
    feedId: 'CME_GLOBEX',
    venueName: 'CME Globex MDP 3.0',
    assetClasses: ['COMMODITY', 'INDEX'],
    protocol: 'FIX_FAST',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 6.1,
    msgPerSec: 1240,
    lastSeq: 220145,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 99.97,
  },
  {
    feedId: 'KALSHI_EVENT',
    venueName: 'Kalshi Regulated Event Feed',
    assetClasses: ['PREDICTION'],
    protocol: 'REST_POLL',
    status: 'CONNECTED',
    enabled: true,
    latencyMs: 24.5,
    msgPerSec: 140,
    lastSeq: 41082,
    lastHeartbeatIso: '2026-11-16T09:00:00.000Z',
    droppedPackets: 0,
    qualityScorePct: 99.95,
  },
];

export const TIMESCALE_PARTITIONS: TimescalePartitionStat[] = [
  {
    partitionName: '_hyper_1_2026_w46_chunk',
    hypertable: 'market_data.point_in_time_ticks',
    chunkRange: '2026-11-09 → 2026-11-16',
    rowCount: 148920410,
    uncompressedMb: 18420,
    compressedMb: 18420,
    compressionRatio: '1.0x (HOT)',
    status: 'ACTIVE_HOT',
  },
  {
    partitionName: '_hyper_1_2026_w45_chunk',
    hypertable: 'market_data.point_in_time_ticks',
    chunkRange: '2026-11-02 → 2026-11-09',
    rowCount: 412804120,
    uncompressedMb: 51200,
    compressedMb: 4480,
    compressionRatio: '11.4x (ZSTD)',
    status: 'COMPRESSED_WARM',
  },
  {
    partitionName: '_hyper_2_2026_m11_ohlcv',
    hypertable: 'market_data.ohlcv_1m_agg',
    chunkRange: '2026-11-01 → 2026-12-01',
    rowCount: 28410200,
    uncompressedMb: 4120,
    compressedMb: 495,
    compressionRatio: '8.3x (ZSTD)',
    status: 'COMPRESSED_WARM',
  },
];

export const TIMEFRAME_INTERVAL_MS: Record<MarketTimeframe, number> = {
  '1M': 60 * 1000,
  '5M': 5 * 60 * 1000,
  '15M': 15 * 60 * 1000,
  '1H': 60 * 60 * 1000,
  '1D': 24 * 60 * 60 * 1000,
};

export function isClosedBar(
  barStartEpochMs: number,
  timeframe: MarketTimeframe,
  nowEpochMs: number
): boolean {
  const durationMs = TIMEFRAME_INTERVAL_MS[timeframe];
  return Number.isFinite(barStartEpochMs) && barStartEpochMs + durationMs <= nowEpochMs;
}

export function filterClosedMarketBars<T extends TimestampedBarCandidate>(
  bars: readonly T[],
  timeframe: MarketTimeframe,
  nowEpochMs: number
): { closedBars: T[]; droppedOpenBarsCount: number } {
  const closedBars: T[] = [];
  let droppedOpenBarsCount = 0;
  for (const bar of bars) {
    if (isClosedBar(bar.barStartEpochMs, timeframe, nowEpochMs)) {
      closedBars.push(bar);
    } else {
      droppedOpenBarsCount += 1;
    }
  }
  return { closedBars, droppedOpenBarsCount };
}

export function evaluateTickIngestion(params: {
  feedId: string;
  venueSymbol: string;
  rawPrice: number;
  rawQuantity: number;
  referencePrice: number;
  collarBps: number;
  sequence: number;
  lastSequence: number;
  latencyMs: number;
  maxStaleMs?: number;
  currencyQuote?: string;
  observedAtIso?: string;
  receivedAtIso?: string;
  nowIso?: string;
}): {
  accepted: boolean;
  observedAtIso: string;
  receivedAtIso: string;
  ingestionSkewMs: number;
  normalized: ReturnType<typeof normalizeMarketTick>;
  qualityEvent?: DataQualityEvent;
} {
  const maxStaleMs = params.maxStaleMs ?? 500;
  const receivedAtIso = params.receivedAtIso ?? params.nowIso ?? new Date().toISOString();
  const receivedMs = Date.parse(receivedAtIso);
  const observedAtIso =
    params.observedAtIso ??
    new Date((Number.isFinite(receivedMs) ? receivedMs : Date.now()) - Math.max(0, params.latencyMs)).toISOString();
  const observedMs = Date.parse(observedAtIso);
  const ingestionSkewMs =
    Number.isFinite(receivedMs) && Number.isFinite(observedMs)
      ? Math.max(0, Math.round(receivedMs - observedMs))
      : Math.max(0, Math.round(params.latencyMs));

  const normalized = normalizeMarketTick({
    venue: params.feedId,
    venue_symbol: params.venueSymbol,
    raw_price: params.rawPrice,
    raw_quantity: params.rawQuantity,
    reference_price: params.referencePrice,
    collar_bps: params.collarBps,
    sequence: params.sequence,
    last_sequence: params.lastSequence,
    latency_ms: params.latencyMs,
    max_stale_ms: maxStaleMs,
    currency_quote: params.currencyQuote,
    timestamp_exchange_us: Number.isFinite(observedMs) ? observedMs * 1000 : undefined,
    now_iso: receivedAtIso,
  });

  if (normalized.s4.quality_score === 1.0) {
    return {
      accepted: true,
      observedAtIso,
      receivedAtIso,
      ingestionSkewMs,
      normalized,
    };
  }

  let ruleViolated: DataQualityEvent['ruleViolated'] = 'INVALID_VALUE';
  let details = normalized.s4.price_collar_check;

  if (!Number.isFinite(params.rawPrice) || params.rawPrice <= 0 || !Number.isFinite(params.rawQuantity) || params.rawQuantity <= 0) {
    ruleViolated = 'INVALID_VALUE';
    details = `Non-positive or NaN tick value (px=${params.rawPrice}, qty=${params.rawQuantity})`;
  } else if (normalized.s4.price_collar_check.startsWith('FAIL')) {
    ruleViolated = 'PRICE_COLLAR';
    details = normalized.s4.price_collar_check;
  } else if (normalized.s4.monotonic_sequence_check.startsWith('FAIL')) {
    ruleViolated = 'SEQUENCE_GAP';
    details = normalized.s4.monotonic_sequence_check;
  } else if (normalized.s4.stale_feed_check.startsWith('FAIL')) {
    ruleViolated = 'STALE_FEED';
    details = normalized.s4.stale_feed_check;
  }

  const eventHash = sha256Hex(
    `${params.feedId}|${params.venueSymbol}|${params.sequence}|${observedAtIso}|${receivedAtIso}|${ruleViolated}`
  )
    .slice(0, 8)
    .toUpperCase();

  return {
    accepted: false,
    observedAtIso,
    receivedAtIso,
    ingestionSkewMs,
    normalized,
    qualityEvent: {
      id: `DQ-${eventHash}`,
      timestamp: receivedAtIso,
      feedId: params.feedId,
      venueSymbol: params.venueSymbol,
      canonicalSymbol: normalized.s1.canonical_symbol,
      ruleViolated,
      rawPrice: Number.isFinite(params.rawPrice) ? params.rawPrice : 0,
      referencePrice: params.referencePrice,
      severity: ruleViolated === 'PRICE_COLLAR' || ruleViolated === 'STALE_FEED' ? 'CRITICAL' : 'WARNING',
      actionTaken: 'QUARANTINED',
      details,
    },
  };
}

export function buildServerCandles(
  currentPrice: number,
  decimals: number,
  timeframe: MarketTimeframe,
  count: number = 36,
  nowMs: number = Date.now()
) {
  const intervalMs = TIMEFRAME_INTERVAL_MS[timeframe];
  const tfMultiplier =
    timeframe === '1M'
      ? 0.0012
      : timeframe === '5M'
      ? 0.0022
      : timeframe === '15M'
      ? 0.0035
      : timeframe === '1H'
      ? 0.0065
      : 0.014;

  const candles: {
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }[] = [];

  // Deterministic seeded pseudo-walk ending cleanly near currentPrice
  let px = currentPrice * (1 - tfMultiplier * 4);
  const now = nowMs;

  for (let i = count; i >= 0; i--) {
    const ts = new Date(now - i * intervalMs);
    const time =
      timeframe === '1D'
        ? ts.toLocaleDateString([], { month: 'short', day: 'numeric' })
        : ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const wave = Math.sin(i * 0.7 + currentPrice * 0.01) * 0.45 + Math.cos(i * 1.3) * 0.35;
    const open = px;
    const close = i === 0 ? currentPrice : open * (1 + wave * tfMultiplier * 0.65 + tfMultiplier * 0.12);
    const wick = Math.abs(open * tfMultiplier * 0.45);
    const high = Math.max(open, close) + wick;
    const low = Math.min(open, close) - wick;
    const volume = Math.floor(240 + Math.abs(Math.sin(i * 1.9)) * 780);

    candles.push({
      time,
      open: Number(open.toFixed(decimals)),
      high: Number(high.toFixed(decimals)),
      low: Number(low.toFixed(decimals)),
      close: Number(close.toFixed(decimals)),
      volume,
    });
    px = close;
  }

  return candles;
}

export function buildServerOrderBook(midPrice: number, decimals: number = 2) {
  const bids: { price: number; size: number; total: number }[] = [];
  const asks: { price: number; size: number; total: number }[] = [];
  const step = midPrice * 0.0003;
  // Scale unit depth for low-unit-price instruments (e.g. FX pairs around ~1.08) so a single micro-lot does not sweep the entire book.
  const depthMultiplier =
    midPrice > 0 && midPrice < 20 ? Math.max(1, Math.round(25_000 / midPrice)) : 1;

  let cumBid = 0;
  let cumAsk = 0;
  for (let i = 1; i <= 8; i++) {
    const bidSize = Number(
      ((0.45 + ((i * 7 + Math.floor(midPrice)) % 23) * 0.1) * depthMultiplier).toFixed(3)
    );
    cumBid += bidSize;
    bids.push({
      price: Number((midPrice - i * step).toFixed(decimals)),
      size: bidSize,
      total: Number(cumBid.toFixed(3)),
    });

    const askSize = Number(
      ((0.42 + ((i * 11 + Math.floor(midPrice)) % 21) * 0.1) * depthMultiplier).toFixed(3)
    );
    cumAsk += askSize;
    asks.push({
      price: Number((midPrice + i * step).toFixed(decimals)),
      size: askSize,
      total: Number(cumAsk.toFixed(3)),
    });
  }

  return { bids, asks };
}
