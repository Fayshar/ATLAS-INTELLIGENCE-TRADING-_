// Server Application Layer — ATLAS Session Opening Intelligence (SOI) & SMC Service
// Enforces SHA-256 idempotency key deduplication on event bus publication and
// strictly read-only execution boundaries (executionPermission: NONE_READ_ONLY_INTELLIGENCE).

import { buildServerCandles, type MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import {
  evaluateSmcMarketStructure,
  type SmcMarketStructureSnapshot,
} from '../../domain/smcStructureEngine.ts';
import type {
  SoiCommandCentreViewModel,
  SoiMarketSessionId,
  SoiOutputContract,
  SoiSessionConvention,
  SoiWalkForwardReplayResult,
} from '../../domain/soiContracts.ts';
import {
  analyzeSessionOpeningIntelligence,
  runSoiWalkForwardReplay,
} from '../../domain/soiEngine.ts';
import { buildSoiCommandCentreViewModel } from '../../domain/soiPresenter.ts';
import type { Candle } from '../../types/atlas.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { getAssetOrderBook, getOrBuildCandles } from './marketEngineService.ts';

// Track published SHA-256 SOI keys per runtime instance via WeakMap to keep AtlasRuntime cleanly decoupled
const publishedSoiKeysByRuntime = new WeakMap<AtlasRuntime, Set<string>>();

function getPublishedKeysSet(runtime: AtlasRuntime): Set<string> {
  let set = publishedSoiKeysByRuntime.get(runtime);
  if (!set) {
    set = new Set<string>();
    publishedSoiKeysByRuntime.set(runtime, set);
  }
  return set;
}

export function resolvePrimarySessionForSymbol(
  symbol: string,
  assetClass: string,
  override?: string
): { primarySession: SoiMarketSessionId; defaultConvention: SoiSessionConvention } {
  const upperOverride = override?.trim().toUpperCase();
  const validSessions: SoiMarketSessionId[] = ['SYDNEY', 'TOKYO', 'LONDON', 'NEW_YORK'];
  const mappedOverride = validSessions.includes(upperOverride as SoiMarketSessionId)
    ? (upperOverride as SoiMarketSessionId)
    : null;

  const upperSym = symbol.toUpperCase();
  const inferredSession: SoiMarketSessionId =
    mappedOverride ??
    (upperSym.includes('JPY')
      ? 'TOKYO'
      : upperSym.includes('AUD') || upperSym.includes('NZD')
      ? 'SYDNEY'
      : upperSym.includes('EUR') || upperSym.includes('GBP') || upperSym.includes('CHF')
      ? 'LONDON'
      : 'NEW_YORK');

  const defaultConvention: SoiSessionConvention =
    assetClass === 'Equities' || assetClass === 'Futures' || assetClass === 'Bonds'
      ? 'EXCHANGE_CASH_HOURS'
      : 'FX_OTC_SESSION';

  return { primarySession: inferredSession, defaultConvention };
}

export function resolveCandlesForSoi(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: MarketTimeframe,
  minBars = 90
): Candle[] {
  const dsKey = Object.keys(runtime.strategyResearchState.datasets).find(
    (k) =>
      k.replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
      symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase()
  );
  const ds = dsKey ? runtime.strategyResearchState.datasets[dsKey] : undefined;
  if (ds && ds.bars.length >= minBars) {
    return ds.bars.slice(-240).map((b) => ({
      time: b.date,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
  }
  const existing = getOrBuildCandles(runtime, symbol, timeframe);
  if (existing.length >= minBars) return existing;
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];
  return buildServerCandles(asset.price, asset.decimals, timeframe, Math.max(minBars, 120));
}

export function publishIdempotentSoiSnapshot(
  runtime: AtlasRuntime,
  soi: SoiOutputContract
): { published: boolean; duplicateSuppressed: boolean; idempotencyKey: string } {
  const keys = getPublishedKeysSet(runtime);
  if (keys.has(soi.idempotencyKey)) {
    return {
      published: false,
      duplicateSuppressed: true,
      idempotencyKey: soi.idempotencyKey,
    };
  }
  keys.add(soi.idempotencyKey);
  if (keys.size > 1000) {
    const first = keys.values().next().value;
    if (first) keys.delete(first);
  }

  runtime.recordEventAndOutbox(
    'SOI.SnapshotPublished',
    'SOI_SNAPSHOT',
    `${soi.symbol}:${soi.timeframe}`,
    {
      symbol: soi.symbol,
      timeframe: soi.timeframe,
      hypothesis: soi.hypothesis,
      uncertainty: soi.uncertainty,
      fsmState: soi.sessionStateMachine.state,
      idempotencyKey: soi.idempotencyKey,
      executionPermission: soi.executionPermission,
    },
    {
      sourceModule: SOI_MODULE_SOURCE,
      producerComponent: 'SOI_ENGINE_V1',
      canonicalSymbol: soi.symbol,
    }
  );

  return {
    published: true,
    duplicateSuppressed: false,
    idempotencyKey: soi.idempotencyKey,
  };
}

const SOI_MODULE_SOURCE = 'ARATE_ENGINE' as const;

export function getSoiAndSmcAnalysis(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    convention?: SoiSessionConvention;
    primarySession?: SoiMarketSessionId;
    openingRangeMinutes?: number;
    publishEvent?: boolean;
    utcMs?: number;
  }
): {
  soi: SoiOutputContract;
  smc: SmcMarketStructureSnapshot;
  viewModel: SoiCommandCentreViewModel;
  eventPublication: { published: boolean; duplicateSuppressed: boolean; idempotencyKey: string } | null;
} {
  const symInput = (params.symbol || 'BTC/USD').trim();
  const asset =
    runtime.marketInfraState.assets.find(
      (a) => a.symbol.toUpperCase() === symInput.toUpperCase()
    ) ?? runtime.marketInfraState.assets[0];
  const timeframe: MarketTimeframe = params.timeframe ?? '15M';
  const candles = resolveCandlesForSoi(runtime, asset.symbol, timeframe, 96);
  const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const { primarySession, defaultConvention } = resolvePrimarySessionForSymbol(
    asset.symbol,
    asset.category,
    params.primarySession
  );

  const utcMs = params.utcMs ?? Date.now();
  const soi = analyzeSessionOpeningIntelligence({
    symbol: asset.symbol,
    assetClass: asset.category,
    timeframe,
    candles,
    utcMs,
    lastCandleServerTimeMs: utcMs,
    currentSpreadBps: asset.spreadBps,
    orderBook,
    centralizedVolumeAvailable: false,
    convention: params.convention ?? defaultConvention,
    primarySession,
    openingRangeMinutes: params.openingRangeMinutes ?? 30,
  });

  const viewModel = buildSoiCommandCentreViewModel(soi);
  const eventPublication = params.publishEvent ? publishIdempotentSoiSnapshot(runtime, soi) : null;

  return {
    soi,
    smc: soi.smcStructure,
    viewModel,
    eventPublication,
  };
}

export function getSmcAnalysisForSymbol(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    higherTimeframeBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  }
): SmcMarketStructureSnapshot {
  const symInput = (params.symbol || 'BTC/USD').trim();
  const asset =
    runtime.marketInfraState.assets.find(
      (a) => a.symbol.toUpperCase() === symInput.toUpperCase()
    ) ?? runtime.marketInfraState.assets[0];
  const timeframe: MarketTimeframe = params.timeframe ?? '15M';
  const candles = resolveCandlesForSoi(runtime, asset.symbol, timeframe, 96);

  return evaluateSmcMarketStructure({
    symbol: asset.symbol,
    timeframe,
    candles,
    higherTimeframeBias: params.higherTimeframeBias,
  });
}

export function runSoiWalkForwardReplayService(
  runtime: AtlasRuntime,
  params: {
    symbol?: string;
    timeframe?: MarketTimeframe;
    convention?: SoiSessionConvention;
    primarySession?: SoiMarketSessionId;
    openingRangeMinutes?: number;
    lookbackBars?: number;
  }
): SoiWalkForwardReplayResult {
  const symInput = (params.symbol || 'BTC/USD').trim();
  const asset =
    runtime.marketInfraState.assets.find(
      (a) => a.symbol.toUpperCase() === symInput.toUpperCase()
    ) ?? runtime.marketInfraState.assets[0];
  const timeframe: MarketTimeframe = params.timeframe ?? '15M';
  const lookback = Math.max(40, Math.min(260, params.lookbackBars ?? 120));
  const candles = resolveCandlesForSoi(runtime, asset.symbol, timeframe, lookback).slice(-lookback);
  const { primarySession, defaultConvention } = resolvePrimarySessionForSymbol(
    asset.symbol,
    asset.category,
    params.primarySession
  );

  return runSoiWalkForwardReplay({
    symbol: asset.symbol,
    assetClass: asset.category,
    timeframe,
    candles,
    convention: params.convention ?? defaultConvention,
    primarySession,
    openingRangeMinutes: params.openingRangeMinutes ?? 30,
  });
}
