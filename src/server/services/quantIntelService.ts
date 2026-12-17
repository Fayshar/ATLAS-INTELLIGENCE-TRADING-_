import type { Candle } from '../../types/atlas.ts';
import { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import {
  analyzeMicrostructure,
  buildQuantIndicatorSeries,
  buildVolatilitySurface,
  computeAssetAlphaSignal,
  computeCrossAssetCorrelationMatrix,
  computeEmpiricalFeatureDrift,
} from '../../domain/quantAnalytics.ts';
import {
  MarketStateSnapshot,
  processExchangeEventThroughARATE,
} from '../../domain/arateEngine.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { getAssetOrderBook, getOrBuildCandles } from './marketEngineService.ts';

export function ensureQuantPriceHistoryWarm(runtime: AtlasRuntime) {
  for (const asset of runtime.marketInfraState.assets) {
    const cur = runtime.quantIntelState.priceHistoryMap[asset.symbol];
    if (!cur || cur.length < 4) {
      const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
      runtime.quantIntelState.priceHistoryMap[asset.symbol] = candles.map((c) => c.close);
    }
  }
}

export function buildQuantOverview(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: MarketTimeframe = '15M',
  includeScanner: boolean = true
) {
  ensureQuantPriceHistoryWarm(runtime);

  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];
  const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
  const barsPerYear =
    timeframe === '1M'
      ? 252 * 390
      : timeframe === '5M'
      ? 252 * 78
      : timeframe === '15M'
      ? 252 * 26
      : timeframe === '1H'
      ? 252 * 24
      : 252;

  const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const microstructure = analyzeMicrostructure({
    orderBook,
    recentTrades: runtime.marketInfraState.recentTrades,
    spreadBps: asset.spreadBps,
    priceDecimals: asset.decimals,
  });

  const indicatorSeries = includeScanner ? buildQuantIndicatorSeries(candles) : [];
  const selectedSignal = computeAssetAlphaSignal({
    asset,
    closes: candles.map((c) => c.close),
    barsPerYear,
    ofiPct: microstructure.orderFlowImbalancePct,
    weights: runtime.quantIntelState.weights,
  });

  const volSurface = buildVolatilitySurface(
    selectedSignal.realizedVolPct,
    selectedSignal.zScore,
    asset.category
  );

  const alphaScanner = includeScanner
    ? runtime.marketInfraState.assets.map((a) => {
        const aCandles = getOrBuildCandles(runtime, a.symbol, timeframe);
        const aBook = getAssetOrderBook(runtime, a.symbol, a.price, a.decimals);
        const bidTot = aBook.bids.reduce((s, b) => s + b.size, 0);
        const askTot = aBook.asks.reduce((s, x) => s + x.size, 0);
        const aOfi = bidTot + askTot > 0 ? ((bidTot - askTot) / (bidTot + askTot)) * 100 : 0;
        return computeAssetAlphaSignal({
          asset: a,
          closes: aCandles.map((c) => c.close),
          barsPerYear,
          ofiPct: aOfi,
          weights: runtime.quantIntelState.weights,
        });
      })
    : [];

  const corrSymbols = runtime.marketInfraState.assets.slice(0, 6).map((a) => a.symbol);
  const correlations = computeCrossAssetCorrelationMatrix(
    runtime.quantIntelState.priceHistoryMap,
    corrSymbols
  );

  // Preserve manually simulated drift spikes during operator/test assertions unless recalibrated explicitly
  const manualDriftSimulationActive = Boolean(runtime.quantIntelState.manualDriftSimulationActive);
  if (!manualDriftSimulationActive) {
    const dsBars = runtime.strategyResearchState.datasets[asset.symbol]?.bars ?? [];
    const driftCandles: Candle[] =
      dsBars.length >= 120
        ? dsBars.slice(-504).map((b) => ({
            time: b.date,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
          }))
        : candles;
    if (driftCandles.length >= 24) {
      const seriesForDrift =
        driftCandles === candles && indicatorSeries.length >= 24
          ? indicatorSeries
          : buildQuantIndicatorSeries(driftCandles);
      const warmupOffset = seriesForDrift.length >= 60 ? 20 : 0;
      const warmedSeries = seriesForDrift.slice(warmupOffset);
      const zScores = warmedSeries.map((p) => p.zScore);
      const rsiVals = warmedSeries.map((p) => p.rsi14);
      const rsiDeltas = rsiVals.slice(1).map((r, idx) => r - rsiVals[idx]);
      const retPct = driftCandles.slice(1).map((c, idx) => {
        const prev = driftCandles[idx].close;
        return prev > 0 ? ((c.close - prev) / prev) * 100 : 0;
      });
      const rangePct = driftCandles.map((c) => (c.close > 0 ? ((c.high - c.low) / c.close) * 100 : 0));
      const halfSplit = (arr: number[]) => ({
        ref: arr.slice(0, Math.floor(arr.length / 2)),
        cur: arr.slice(Math.floor(arr.length / 2)),
      });
      const zS = halfSplit(zScores);
      const rS = halfSplit(rsiDeltas.length >= 16 ? rsiDeltas : rsiVals);
      const retS = halfSplit(retPct);
      const rngS = halfSplit(rangePct);
      runtime.quantIntelState.featureDrift = computeEmpiricalFeatureDrift([
        { featureName: 'ou_spread_zscore_20b', plane: 'P3_QUANT', referenceValues: zS.ref, currentValues: zS.cur },
        { featureName: 'rsi14_momentum_state', plane: 'P3_PATTERN', referenceValues: rS.ref, currentValues: rS.cur },
        { featureName: 'bar_return_distribution', plane: 'P3_QUANT', referenceValues: retS.ref, currentValues: retS.cur },
        { featureName: 'range_volatility_ratio', plane: 'P5_DATA', referenceValues: rngS.ref, currentValues: rngS.cur },
      ]);
    }
  }

  return {
    symbol: asset.symbol,
    timeframe,
    selectedSignal,
    indicatorSeries,
    volSurface,
    microstructure,
    alphaScanner,
    correlations,
    weights: runtime.quantIntelState.weights,
    models: runtime.quantIntelState.models,
    featureDrift: runtime.quantIntelState.featureDrift,
    serverTime: new Date().toISOString(),
  };
}

export function computeLiveArateSnapshot(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: MarketTimeframe = '15M'
): MarketStateSnapshot {
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];
  const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
  const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const feed =
    runtime.marketInfraState.feeds.find((f) =>
      f.assetClasses.includes(asset.category.toUpperCase())
    ) ?? runtime.marketInfraState.feeds[0];
  const lastExtMs = asset.lastExternalSyncIso ? Date.parse(asset.lastExternalSyncIso) : 0;
  const feedTsMs = feed?.lastHeartbeatIso ? Date.parse(feed.lastHeartbeatIso) : Date.now();
  const isFeedUp = !feed || (feed.enabled && feed.status !== 'DISCONNECTED');
  const effectiveTsMs = isFeedUp
    ? Math.max(lastExtMs, feedTsMs, Date.now() - 200)
    : Date.now() - 45_000;

  const snap = processExchangeEventThroughARATE({
    asset,
    candles,
    orderBook,
    recentTrades: runtime.marketInfraState.recentTrades,
    timeframe,
    sequence: feed?.lastSeq ?? 1,
    eventTimestampMs: effectiveTsMs,
    maxStaleMs: Math.max(runtime.marketInfraState.maxStaleMs, 15_000),
    previousSnapshot: runtime.arateSnapshotsBySymbol[asset.symbol] ?? null,
  });
  runtime.arateSnapshotsBySymbol[asset.symbol] = snap;
  return snap;
}
