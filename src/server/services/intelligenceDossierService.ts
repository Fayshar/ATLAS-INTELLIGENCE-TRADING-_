import { REFERENCE_STRATEGY_TEMPLATES as INITIAL_STRATEGIES } from '../../data/referenceCatalog.ts';
import type { Strategy } from '../../types/atlas.ts';
import { resolveAdapterIdForSymbol } from '../../domain/brokerIntegration.ts';
import { buildMarketSnapshotRef } from '../../domain/contracts.ts';
import { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { computeAssetAlphaSignal } from '../../domain/quantAnalytics.ts';
import crypto from 'crypto';
import { analyzeAssetFundamentals } from '../../domain/fundamentalAnalyzers.ts';
import {
  INTELLIGENCE_TAXONOMY,
  ProvenanceRecord,
  TradeIntelligenceDossier,
  TradingHorizon,
  buildTradeIntelligenceDossier,
  evaluateStrategyDependencies,
} from '../../domain/totalMarketIntelligence.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import {
  computeAggregateIngestionStats,
  getOrBuildCandles,
  getVenueForAsset,
} from './marketEngineService.ts';
import { buildQuantOverview } from './quantIntelService.ts';

const MAX_PROVENANCE_LEDGER = 60;

export function appendProvenanceRecord(runtime: AtlasRuntime, record: ProvenanceRecord) {
  const latest = runtime.intelligenceProvenanceLedger[0];
  if (
    latest &&
    latest.reproducibilityHash === record.reproducibilityHash &&
    latest.symbol === record.symbol &&
    latest.horizon === record.horizon
  ) {
    return;
  }
  runtime.intelligenceProvenanceLedger.unshift(record);
  if (runtime.intelligenceProvenanceLedger.length > MAX_PROVENANCE_LEDGER) {
    runtime.intelligenceProvenanceLedger.length = MAX_PROVENANCE_LEDGER;
  }
  runtime.persistServerState();
}

export function buildServerDossierForSymbol(
  runtime: AtlasRuntime,
  params: {
    symbol: string;
    timeframe?: MarketTimeframe;
    horizon?: TradingHorizon;
    proposedSide?: 'BUY' | 'SELL' | 'AUTO_BEST';
    simulateMissingEvidence?: boolean;
  }
): TradeIntelligenceDossier {
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === params.symbol) ??
    runtime.marketInfraState.assets[0];
  const tf: MarketTimeframe = params.timeframe ?? '15M';
  const horizon: TradingHorizon = params.horizon ?? 'INTRADAY';
  const overview = buildQuantOverview(runtime, asset.symbol, tf, false);
  const feedId = getVenueForAsset(asset);
  const feed = runtime.marketInfraState.feeds.find((f) => f.feedId === feedId);
  const infraStats = computeAggregateIngestionStats(runtime);
  const dataQualityScore = feed ? feed.qualityScorePct : infraStats.dataQualityScore;
  const { positions, snapshot } = runtime.syncPaperRiskToSystemState();
  const pos = positions.find((p) => p.symbol === asset.symbol);
  const resolvedAdapterId = resolveAdapterIdForSymbol(asset.symbol);
  const brokerAdapter = runtime.brokerIntegrationState.adapters.find(
    (a) => a.adapterId === resolvedAdapterId
  );

  const mtfList: MarketTimeframe[] = ['5M', '15M', '1H', '1D'];
  const multiTimeframeSignals = mtfList.map((mtf) => {
    const mCandles = getOrBuildCandles(runtime, asset.symbol, mtf);
    const barsPerYr =
      mtf === '5M' ? 252 * 78 : mtf === '15M' ? 252 * 26 : mtf === '1H' ? 24 * 252 : 252;
    const mSig = computeAssetAlphaSignal({
      asset,
      closes: mCandles.map((c) => c.close),
      barsPerYear: barsPerYr,
      ofiPct: overview.microstructure.orderFlowImbalancePct,
      weights: runtime.quantIntelState.weights,
    });
    return {
      timeframe: mtf,
      regime: mSig.regime,
      zScore: mSig.zScore,
      rsi14: mSig.rsi14,
      directionalBias: mSig.directionalBias,
    };
  });

  const championModel =
    runtime.quantIntelState.models.find((m) => m.stage === 'CHAMPION') ??
    runtime.quantIntelState.models[0];

  const nowIso = new Date().toISOString();
  const fundamentalAssembly = analyzeAssetFundamentals({
    asset,
    observations: runtime.fundamentalStore.getObservations({ includeQuarantined: false }),
    regime: overview.selectedSignal.regime,
    eventWindows: runtime.fundamentalStore.getEventWindows(),
    configuredMacroEvents: runtime.configuredMacroEvents,
    snapshotRef: buildMarketSnapshotRef({
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      arateSequence: feed?.lastSeq ?? 0,
      capturedAtIso: nowIso,
    }),
    nowIso,
    registry: runtime.fundamentalStore.getSources(),
  });

  const dossier = buildTradeIntelligenceDossier({
    asset,
    timeframe: tf,
    horizon,
    proposedSide: params.proposedSide ?? 'AUTO_BEST',
    nowIso,
    signal: overview.selectedSignal,
    microstructure: overview.microstructure,
    volSurface: overview.volSurface,
    correlations: overview.correlations,
    featureDrift: overview.featureDrift,
    feed,
    dataQualityScore,
    brokerAdapter,
    killSwitchActive: runtime.systemState.killSwitchActive,
    dailyLossBreached: snapshot.dailyLossBreached,
    var99Usd: snapshot.var99Usd,
    var99LimitUsd: runtime.paperTradingState.limits.var99LimitUsd,
    grossLeverage: snapshot.grossLeverage,
    maxGrossLeverage: runtime.paperTradingState.limits.maxGrossLeverage,
    simulateMissingEvidence: Boolean(params.simulateMissingEvidence),
    multiTimeframeSignals,
    portfolioPositionWeightPct: pos?.concentrationPct ?? 0,
    portfolioEquityUsd: snapshot.equityUsd,
    ensembleWeights: runtime.quantIntelState.weights,
    championModel: championModel
      ? {
          modelId: championModel.modelId,
          name: championModel.name,
          sharpeOos: championModel.sharpeOos,
          informationCoefficient: championModel.informationCoefficient,
          maxPsiDrift: championModel.maxPsiDrift,
          stage: championModel.stage,
        }
      : undefined,
    liveFundamentalObservations: fundamentalAssembly.liveDomainObservations,
    fundamentalSection: fundamentalAssembly.section,
  });

  if (!params.simulateMissingEvidence) {
    appendProvenanceRecord(runtime, dossier.provenance);
  }
  return dossier;
}

export function buildProvenancePayload(runtime: AtlasRuntime, strategiesInput?: Strategy[]) {
  const strategyList =
    Array.isArray(strategiesInput) && strategiesInput.length > 0
      ? strategiesInput
      : INITIAL_STRATEGIES;

  const symbolsToBuild = new Set<string>();
  for (const s of strategyList) {
    for (const sym of s.targetAsset.split(',')) {
      const trimmed = sym.trim();
      if (trimmed) symbolsToBuild.add(trimmed);
    }
  }
  const dossiersBySymbol: Record<string, TradeIntelligenceDossier> = {};
  for (const sym of symbolsToBuild) {
    const matched = runtime.marketInfraState.assets.find((a) => a.symbol === sym);
    if (matched) {
      dossiersBySymbol[sym] = buildServerDossierForSymbol(runtime, {
        symbol: sym,
        timeframe: '15M',
        horizon: 'INTRADAY',
      });
    }
  }

  const maxPsi = runtime.quantIntelState.featureDrift.reduce((m, f) => Math.max(m, f.psi), 0);
  const strategyDependencies = evaluateStrategyDependencies(
    strategyList,
    dossiersBySymbol,
    maxPsi
  );

  return {
    taxonomy: INTELLIGENCE_TAXONOMY,
    provenanceLedger: runtime.intelligenceProvenanceLedger,
    strategyDependencies,
  };
}
