// Isolated Deterministic Replay Engine Service (1x - 100x)
// Strictly isolated from live/paper operational balances, assets, and order books.
import crypto from 'crypto';
import type { Candle } from '../../types/atlas.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { processExchangeEventThroughARATE } from '../../domain/arateEngine.ts';
import { markPositionsAndComputeRisk } from '../../domain/paperTradingEngine.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { getOrBuildCandles } from './marketEngineService.ts';

export type ReplaySpeedMultiplier = 1 | 2 | 5 | 10 | 25 | 50 | 100;

export interface IsolatedReplaySession {
  replaySessionId: string;
  symbol: string;
  timeframe: MarketTimeframe;
  status: 'IDLE' | 'RUNNING' | 'PAUSED' | 'COMPLETED';
  speedMultiplier: ReplaySpeedMultiplier;
  cursorIndex: number;
  totalBars: number;
  startedAtUtc: string | null;
  updatedAtUtc: string;
  isolatedInitialEquityUsd: number;
  isolatedEquityUsd: number;
  isolatedRealizedPnlUsd: number;
  isolatedCandles: Candle[];
  currentBar: Candle | null;
  lastRegime: string | null;
  processedEventsCount: number;
  throughputEventsPerSec: number;
  reproducibilityDigest: string | null;
}

const VALID_SPEEDS = new Set<ReplaySpeedMultiplier>([1, 2, 5, 10, 25, 50, 100]);
const replaySessionByRuntime = new WeakMap<AtlasRuntime, IsolatedReplaySession>();

function cloneCandles(candles: Candle[]): Candle[] {
  return candles.map((c) => ({ ...c }));
}

export function getOrCreateIsolatedReplaySession(
  runtime: AtlasRuntime,
  symbol: string = 'BTC/USD',
  timeframe: MarketTimeframe = '15M'
): IsolatedReplaySession {
  const existing = replaySessionByRuntime.get(runtime);
  if (existing) return existing;

  const sourceCandles = getOrBuildCandles(runtime, symbol, timeframe);
  const isolated: IsolatedReplaySession = {
    replaySessionId: 'RPL-IDLE',
    symbol,
    timeframe,
    status: 'IDLE',
    speedMultiplier: 1,
    cursorIndex: 0,
    totalBars: sourceCandles.length,
    startedAtUtc: null,
    updatedAtUtc: new Date().toISOString(),
    isolatedInitialEquityUsd: runtime.paperTradingState.initialCapitalUsd,
    isolatedEquityUsd: runtime.paperTradingState.initialCapitalUsd,
    isolatedRealizedPnlUsd: 0,
    isolatedCandles: cloneCandles(sourceCandles),
    currentBar: sourceCandles[0] ? { ...sourceCandles[0] } : null,
    lastRegime: null,
    processedEventsCount: 0,
    throughputEventsPerSec: 0,
    reproducibilityDigest: null,
  };
  replaySessionByRuntime.set(runtime, isolated);
  return isolated;
}

export function startIsolatedReplay(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    speedMultiplier?: number;
    correlationId?: string;
    actorId?: string;
  }
): IsolatedReplaySession {
  const symbol = params.symbol || 'BTC/USD';
  const timeframe: MarketTimeframe = params.timeframe || '15M';
  const speed = VALID_SPEEDS.has(params.speedMultiplier as ReplaySpeedMultiplier)
    ? (params.speedMultiplier as ReplaySpeedMultiplier)
    : 1;

  // Deep-clone historical bars and paper initial snapshot without mutating live operational state
  const sourceCandles = getOrBuildCandles(runtime, symbol, timeframe);
  const isolatedBaseline = markPositionsAndComputeRisk(
    runtime.paperTradingState.lots.map((l) => ({ ...l })),
    runtime.marketInfraState.assets.map((a) => ({ ...a })),
    { ...runtime.paperTradingState.limits },
    runtime.paperTradingState.initialCapitalUsd
  );

  const nowIso = new Date().toISOString();
  const replaySessionId = `RPL-${Date.now().toString(36).toUpperCase()}`;
  const session: IsolatedReplaySession = {
    replaySessionId,
    symbol,
    timeframe,
    status: 'RUNNING',
    speedMultiplier: speed,
    cursorIndex: Math.min(10, Math.max(0, sourceCandles.length - 1)),
    totalBars: sourceCandles.length,
    startedAtUtc: nowIso,
    updatedAtUtc: nowIso,
    isolatedInitialEquityUsd: isolatedBaseline.snapshot.equityUsd,
    isolatedEquityUsd: isolatedBaseline.snapshot.equityUsd,
    isolatedRealizedPnlUsd: 0,
    isolatedCandles: cloneCandles(sourceCandles),
    currentBar: sourceCandles[Math.min(10, Math.max(0, sourceCandles.length - 1))] ?? null,
    lastRegime: 'MEAN_REVERTING',
    processedEventsCount: 1,
    throughputEventsPerSec: 0,
    reproducibilityDigest: null,
  };
  replaySessionByRuntime.set(runtime, session);

  runtime.recordEventAndOutbox(
    'ReplayStarted',
    'REPLAY_SESSION',
    replaySessionId,
    {
      replaySessionId,
      symbol,
      timeframe,
      speedMultiplier: speed,
      isolatedInitialEquityUsd: session.isolatedInitialEquityUsd,
      totalBars: session.totalBars,
    },
    {
      sourceModule: 'QUANT_ANALYTICS',
      producerComponent: 'IsolatedReplayEngine',
      correlationId: params.correlationId,
      actorId: params.actorId,
      canonicalSymbol: symbol,
      operatingMode: 'REPLAY',
      datasetManifestId: `REPLAY-${symbol}-${timeframe}`,
    }
  );

  return session;
}

export function setIsolatedReplaySpeed(
  runtime: AtlasRuntime,
  speedMultiplier: number
): IsolatedReplaySession {
  const session = getOrCreateIsolatedReplaySession(runtime);
  const speed = VALID_SPEEDS.has(speedMultiplier as ReplaySpeedMultiplier)
    ? (speedMultiplier as ReplaySpeedMultiplier)
    : session.speedMultiplier;
  session.speedMultiplier = speed;
  session.updatedAtUtc = new Date().toISOString();
  return session;
}

export function pauseIsolatedReplay(
  runtime: AtlasRuntime,
  params?: { correlationId?: string; actorId?: string }
): IsolatedReplaySession {
  const session = getOrCreateIsolatedReplaySession(runtime);
  session.status = 'PAUSED';
  session.updatedAtUtc = new Date().toISOString();
  runtime.recordEventAndOutbox(
    'ReplayPaused',
    'REPLAY_SESSION',
    session.replaySessionId,
    {
      replaySessionId: session.replaySessionId,
      cursorIndex: session.cursorIndex,
    },
    {
      sourceModule: 'QUANT_ANALYTICS',
      producerComponent: 'IsolatedReplayEngine',
      correlationId: params?.correlationId,
      actorId: params?.actorId,
      canonicalSymbol: session.symbol,
      operatingMode: 'REPLAY',
    }
  );
  return session;
}

export function stepIsolatedReplay(
  runtime: AtlasRuntime,
  params?: { steps?: number; correlationId?: string; actorId?: string; emitEvent?: boolean }
): IsolatedReplaySession {
  const session = getOrCreateIsolatedReplaySession(runtime);
  if (session.isolatedCandles.length === 0) return session;
  if (session.status === 'IDLE') {
    session.status = 'PAUSED';
    session.replaySessionId = `RPL-${Date.now().toString(36).toUpperCase()}`;
    session.startedAtUtc = session.updatedAtUtc;
  }

  const steps = Math.max(1, Math.min(100, Math.floor(params?.steps ?? 1)));
  const startNs = process.hrtime.bigint();
  const baseAsset =
    runtime.marketInfraState.assets.find((a) => a.symbol === session.symbol) ??
    runtime.marketInfraState.assets[0];

  let processedThisCall = 0;
  for (let s = 0; s < steps; s++) {
    if (session.cursorIndex >= session.isolatedCandles.length - 1) {
      session.status = 'COMPLETED';
      break;
    }
    session.cursorIndex += 1;
    const windowCandles = session.isolatedCandles.slice(0, session.cursorIndex + 1);
    const bar = windowCandles[windowCandles.length - 1];
    session.currentBar = { ...bar };

    // Synthetic counterfactual valuation strictly inside isolated replay state
    const firstClose = session.isolatedCandles[0]?.close || bar.close;
    const pctMove = firstClose > 0 ? (bar.close - firstClose) / firstClose : 0;
    const simPnl = Number((session.isolatedInitialEquityUsd * 0.04 * pctMove).toFixed(2));
    session.isolatedRealizedPnlUsd = simPnl;
    session.isolatedEquityUsd = Number((session.isolatedInitialEquityUsd + simPnl).toFixed(2));

    const snap = processExchangeEventThroughARATE({
      asset: { ...baseAsset, price: bar.close },
      candles: windowCandles,
      orderBook: {
        bids: [{ price: bar.close * 0.9998, size: 5, total: 5 }],
        asks: [{ price: bar.close * 1.0002, size: 5, total: 5 }],
      },
      recentTrades: [],
      timeframe: session.timeframe,
      sequence: session.cursorIndex + 1,
      eventTimestampMs: Date.now(),
      maxStaleMs: 60_000,
    });
    session.lastRegime = snap.regime.current;
    processedThisCall += 1;
    session.processedEventsCount += 1;
  }

  const elapsedSec = Math.max(1e-6, Number(process.hrtime.bigint() - startNs) / 1e9);
  if (processedThisCall > 0) {
    session.throughputEventsPerSec = Number((processedThisCall / elapsedSec).toFixed(1));
  }
  session.updatedAtUtc = new Date().toISOString();

  if (session.cursorIndex >= session.isolatedCandles.length - 1) {
    session.status = 'COMPLETED';
    session.reproducibilityDigest = crypto
      .createHash('sha256')
      .update(`${session.symbol}|${session.timeframe}|${session.cursorIndex}|${session.isolatedEquityUsd}`)
      .digest('hex');
  }

  if (params?.emitEvent !== false) {
    runtime.recordEventAndOutbox(
      session.status === 'COMPLETED' ? 'ReplayCompleted' : 'ReplayTickAdvanced',
      'REPLAY_SESSION',
      session.replaySessionId,
      {
        replaySessionId: session.replaySessionId,
        cursorIndex: session.cursorIndex,
        totalBars: session.totalBars,
        isolatedEquityUsd: session.isolatedEquityUsd,
        lastRegime: session.lastRegime,
        digest: session.reproducibilityDigest ?? 'IN_PROGRESS',
      },
      {
        sourceModule: 'QUANT_ANALYTICS',
        producerComponent: 'IsolatedReplayEngine',
        correlationId: params?.correlationId,
        actorId: params?.actorId,
        canonicalSymbol: session.symbol,
        operatingMode: 'REPLAY',
      }
    );
  }

  return session;
}

export function resetIsolatedReplay(
  runtime: AtlasRuntime,
  params?: { symbol?: string; timeframe?: MarketTimeframe }
): IsolatedReplaySession {
  replaySessionByRuntime.delete(runtime);
  return getOrCreateIsolatedReplaySession(runtime, params?.symbol ?? 'BTC/USD', params?.timeframe ?? '15M');
}

export function runReplayThroughputBenchmark(
  runtime: AtlasRuntime,
  eventCount: number = 250
): {
  eventsProcessed: number;
  durationMs: number;
  eventsPerSec: number;
} {
  const session = getOrCreateIsolatedReplaySession(runtime, 'BTC/USD', '15M');
  const bars = session.isolatedCandles;
  const asset = runtime.marketInfraState.assets[0];
  const start = process.hrtime.bigint();
  for (let i = 0; i < eventCount; i++) {
    const idx = Math.max(12, i % Math.max(13, bars.length));
    const slice = bars.slice(0, idx);
    const bar = slice[slice.length - 1] ?? { time: '00:00', open: asset.price, high: asset.price, low: asset.price, close: asset.price, volume: 10 };
    processExchangeEventThroughARATE({
      asset: { ...asset, price: bar.close },
      candles: slice,
      orderBook: {
        bids: [{ price: bar.close * 0.9998, size: 5, total: 5 }],
        asks: [{ price: bar.close * 1.0002, size: 5, total: 5 }],
      },
      recentTrades: [],
      timeframe: '15M',
      sequence: i + 1,
      eventTimestampMs: Date.now(),
      maxStaleMs: 60_000,
    });
  }
  const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
  const eventsPerSec = Number(((eventCount / Math.max(0.05, durationMs)) * 1000).toFixed(1));
  runtime.mccMetrics.lastReplayThroughputEventsPerSec = eventsPerSec;
  return {
    eventsProcessed: eventCount,
    durationMs: Number(durationMs.toFixed(3)),
    eventsPerSec,
  };
}
