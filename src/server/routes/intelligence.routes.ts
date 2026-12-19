import express from 'express';
import {
  computeEmpiricalCalibrationLedger,
  computeIntermarketSignals,
  evaluateAdaptiveArbitration,
  evaluateConceptRegistry,
  evaluateMultiAssetMtfIntelligence,
} from '../../domain/adaptiveIntelligence.ts';
import { hasPermission } from '../../domain/authSecurity.ts';
import { resolveAdapterIdForSymbol } from '../../domain/brokerIntegration.ts';
import { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import { TradeCandidate, evaluateStrategyOrchestrator } from '../../domain/strategyOrchestrator.ts';
import { TradingHorizon } from '../../domain/totalMarketIntelligence.ts';
import {
  buildTradeDecisionV1,
  replayDecisionCorrelationChain,
} from '../../domain/contracts.ts';
import {
  ALL_TRADING_ASSET_CLASSES,
  type CrossMarketRegimeFilter,
  DEFAULT_INSTRUMENT_REGISTRY,
  type ShadowPromotionProposal,
  type StatisticalValidationReport,
  type TradingAssetClass,
  buildInstrumentStrategyPortfolios,
  computeStatisticalValidationTS,
  evaluateAssetClassIntelligence,
  evaluateContinuousResearchLedger,
  evaluateCrossMarketIntelligence,
  evaluateGlobalOrchestrator,
  evaluatePortfolioRiskAndCorrelation,
  registerCustomInstrument,
} from '../../domain/tradingIntelligence.ts';
import { sha256Hex } from '../../domain/auditChain.ts';
import type { Strategy } from '../../types/atlas.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  buildProvenancePayload,
  buildServerDossierForSymbol,
} from '../services/intelligenceDossierService.ts';
import { computeLiveArateSnapshot } from '../services/quantIntelService.ts';
import { runAlaiLiquidityAuctionAnalysis } from '../../domain/alaiIntelligence.ts';
import { runIbfiAnalysis } from '../../domain/ibfiIntelligence.ts';
import { evaluateMacroCalendarAndShockGuard } from '../../domain/mccTelemetry.ts';
import { buildServerCandles } from '../../domain/marketInfrastructure.ts';
import { getAssetOrderBook, getOrBuildCandles } from '../services/marketEngineService.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { SoiMarketSessionId, SoiSessionConvention } from '../../domain/soiContracts.ts';
import {
  getSmcAnalysisForSymbol,
  getSoiAndSmcAnalysis,
  runSoiWalkForwardReplayService,
} from '../services/soiService.ts';
import {
  queryKnowledgeGraphLineage,
  readKnowledgeGraphArchiveMeta,
  runEmpiricalCalibrationCycle,
} from '../services/cognitiveCalibrationService.ts';
import {
  buildGlobalIntelligenceOverview,
  executeControlledPipelineRunService,
  ingestMacroOrGeoEventService,
} from '../services/globalIntelligenceService.ts';

const FASTAPI_INTEL_BASE = (process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

async function tryFastApiPost<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
  if (process.env.VITEST) return null;
  try {
    const res = await fetch(`${FASTAPI_INTEL_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function getCombinedRegistry(runtime: AtlasRuntime) {
  return [...DEFAULT_INSTRUMENT_REGISTRY, ...runtime.customInstruments];
}

function normalizeRegimeFilter(raw: unknown): CrossMarketRegimeFilter {
  const upper = typeof raw === 'string' ? raw.trim().toUpperCase() : 'ALL';
  if (upper === 'RISK_ON' || upper === 'RISK_OFF' || upper === 'VOL_SHOCK') {
    return upper;
  }
  return 'ALL';
}

export function registerIntelligenceRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get('/api/intelligence/dossier', (req, res) => {
    const symbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';
    const rawHorizon = typeof req.query.horizon === 'string' ? req.query.horizon : 'INTRADAY';
    const horizon: TradingHorizon =
      rawHorizon === 'INTRADAY' ||
      rawHorizon === 'SWING' ||
      rawHorizon === 'POSITION' ||
      rawHorizon === 'STRUCTURAL'
        ? rawHorizon
        : 'INTRADAY';
    const rawSide = typeof req.query.side === 'string' ? req.query.side : 'AUTO_BEST';
    const proposedSide: 'BUY' | 'SELL' | 'AUTO_BEST' =
      rawSide === 'BUY' || rawSide === 'SELL' ? rawSide : 'AUTO_BEST';
    const simulateMissingEvidence =
      req.query.simulateMissing === '1' || req.query.simulateMissing === 'true';

    const dossier = buildServerDossierForSymbol(runtime, {
      symbol,
      timeframe,
      horizon,
      proposedSide,
      simulateMissingEvidence,
    });

    return res.json({
      success: true,
      dossier,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/intelligence/provenance', (_req, res) => {
    const payload = buildProvenancePayload(runtime);
    return res.json({
      success: true,
      ...payload,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/intelligence/provenance', (req, res) => {
    const strategies = Array.isArray(req.body?.strategies)
      ? (req.body.strategies as Strategy[])
      : undefined;
    const payload = buildProvenancePayload(runtime, strategies);
    return res.json({
      success: true,
      ...payload,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/intelligence/check-abstention', (req, res) => {
    const body = req.body ?? {};
    const symbol =
      typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
    const rawHorizon = typeof body.horizon === 'string' ? body.horizon : 'INTRADAY';
    const horizon: TradingHorizon =
      rawHorizon === 'INTRADAY' ||
      rawHorizon === 'SWING' ||
      rawHorizon === 'POSITION' ||
      rawHorizon === 'STRUCTURAL'
        ? rawHorizon
        : 'INTRADAY';
    const rawSide = typeof body.side === 'string' ? body.side : 'AUTO_BEST';
    const proposedSide: 'BUY' | 'SELL' | 'AUTO_BEST' =
      rawSide === 'BUY' || rawSide === 'SELL' ? rawSide : 'AUTO_BEST';
    const rawTf = typeof body.timeframe === 'string' ? body.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';

    const dossier = buildServerDossierForSymbol(runtime, {
      symbol,
      timeframe,
      horizon,
      proposedSide,
      simulateMissingEvidence: Boolean(body.simulateMissing),
    });

    return res.json({
      success: true,
      recommendation: dossier.recommendation,
      abstentionReasons: dossier.abstentionReasons,
      riskAuthorityClear: dossier.riskAuthorityClear,
      coveragePct: dossier.coveragePct,
      dossier,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/realtime/arate', (req, res) => {
    const symbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';

    const asset =
      runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
      runtime.marketInfraState.assets[0];
    const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
    const { snapshot: portfolioSnapshot } = runtime.syncPaperRiskToSystemState();
    const venue = resolveAdapterIdForSymbol(asset.symbol);
    const orch = evaluateStrategyOrchestrator({
      asset,
      marketState: snapshot,
      portfolioSnapshot,
      venue,
      cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
    });
    runtime.setLatestTradeCandidates(orch.candidates);

    const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets);
    const concepts = evaluateConceptRegistry(snapshot, runtime.cognitiveState.conceptPosteriors);
    const arbitration = evaluateAdaptiveArbitration({
      marketState: snapshot,
      candidates: orch.candidates,
      intermarketSignals: intermarket,
      posteriorsById: runtime.cognitiveState.conceptPosteriors,
      previousDecision: runtime.previousArbitrationBySymbol[asset.symbol] ?? null,
    });
    runtime.previousArbitrationBySymbol[asset.symbol] = arbitration;

    return res.json({
      success: true,
      snapshot,
      candidates: orch.candidates,
      traces: orch.traces,
      arbitration,
      concepts,
      intermarket,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/intelligence/arbitration', (req, res) => {
    const symbol =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';
    const asset =
      runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
      runtime.marketInfraState.assets[0];
    const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
    const { snapshot: portfolioSnapshot } = runtime.syncPaperRiskToSystemState();
    const venue = resolveAdapterIdForSymbol(asset.symbol);
    const orch = evaluateStrategyOrchestrator({
      asset,
      marketState: snapshot,
      portfolioSnapshot,
      venue,
      cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
    });
    const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets);
    const concepts = evaluateConceptRegistry(snapshot, runtime.cognitiveState.conceptPosteriors);
    const arbitration = evaluateAdaptiveArbitration({
      marketState: snapshot,
      candidates: orch.candidates,
      intermarketSignals: intermarket,
      posteriorsById: runtime.cognitiveState.conceptPosteriors,
      previousDecision: runtime.previousArbitrationBySymbol[asset.symbol] ?? null,
    });
    runtime.previousArbitrationBySymbol[asset.symbol] = arbitration;
    return res.json({
      success: true,
      arbitration,
      concepts,
      intermarket,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/strategy/evaluate-candidates',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const rawTf = typeof body.timeframe === 'string' ? body.timeframe : '15M';
      const timeframe: MarketTimeframe =
        rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
          ? rawTf
          : '15M';
      const asset =
        runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
        runtime.marketInfraState.assets[0];
      const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
      const { snapshot: portfolioSnapshot } = runtime.syncPaperRiskToSystemState();
      const venue = resolveAdapterIdForSymbol(asset.symbol);
      const orch = evaluateStrategyOrchestrator({
        asset,
        marketState: snapshot,
        portfolioSnapshot,
        venue,
        cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
      });
      runtime.setLatestTradeCandidates(orch.candidates);

      const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets);
      const concepts = evaluateConceptRegistry(snapshot, runtime.cognitiveState.conceptPosteriors);
      const arbitration = evaluateAdaptiveArbitration({
        marketState: snapshot,
        candidates: orch.candidates,
        intermarketSignals: intermarket,
        posteriorsById: runtime.cognitiveState.conceptPosteriors,
        previousDecision: runtime.previousArbitrationBySymbol[asset.symbol] ?? null,
      });
      runtime.previousArbitrationBySymbol[asset.symbol] = arbitration;

      for (const c of orch.candidates) {
        runtime.recordEventAndOutbox(
          'CANDIDATE_GENERATED',
          'STRATEGY_SIGNAL',
          c.candidateId,
          {
            strategyId: c.strategyId,
            symbol: asset.symbol,
            side: c.side,
            expectedNetEdge: c.expectedNetEdge,
          },
          {
            sourceModule: 'STRATEGY_ORCHESTRATOR',
            canonicalSymbol: asset.symbol,
          }
        );
      }

      const dossier = buildServerDossierForSymbol(runtime, {
        symbol: asset.symbol,
        timeframe,
        horizon: 'INTRADAY',
        proposedSide: orch.candidates[0]?.side ?? 'AUTO_BEST',
      });
      const canonicalInstrumentId = asset.symbol.replace('/', '-');
      const decision = runtime.recordTradeDecision(
        buildTradeDecisionV1({
          instrumentId: canonicalInstrumentId,
          canonicalSymbol: asset.symbol,
          marketState: snapshot,
          candidate: orch.candidates[0] ?? null,
          arbitration,
          dossier,
          horizon: 'INTRADAY',
        })
      );

      runtime.persistServerState();

      return res.json({
        success: true,
        snapshot,
        candidates: orch.candidates,
        traces: orch.traces,
        arbitration,
        concepts,
        intermarket,
        decision,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/risk/authorize-candidate',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const side: 'BUY' | 'SELL' = body.side === 'SELL' ? 'SELL' : 'BUY';
      const orderType: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG' =
        body.orderType === 'LIMIT' || body.orderType === 'TWAP' || body.orderType === 'ICEBERG'
          ? body.orderType
          : 'MARKET';

      const asset =
        runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
        runtime.marketInfraState.assets[0];
      const quantity =
        Number(body.quantity) > 0
          ? Number(body.quantity)
          : Number((25000 / Math.max(1, asset.price)).toFixed(4));
      const price = Number(body.price) > 0 ? Number(body.price) : asset.price;
      const stopPrice = Number(body.stopPrice) > 0 ? Number(body.stopPrice) : undefined;
      const candidate =
        typeof body.candidate === 'object' && body.candidate
          ? (body.candidate as TradeCandidate)
          : undefined;

      const marketState = computeLiveArateSnapshot(runtime, asset.symbol, '15M');
      const { snapshot } = runtime.syncPaperRiskToSystemState();
      const existingLot = runtime.paperTradingState.lots.find((l) => l.symbol === asset.symbol);
      const adapterId = resolveAdapterIdForSymbol(asset.symbol);
      const adapter =
        runtime.brokerIntegrationState.adapters.find((a) => a.adapterId === adapterId) ??
        runtime.brokerIntegrationState.adapters[0];

      const decisionId =
        typeof body.decisionId === 'string' && body.decisionId.trim()
          ? body.decisionId.trim()
          : undefined;
      const dossierId =
        typeof body.dossierId === 'string' && body.dossierId.trim()
          ? body.dossierId.trim()
          : undefined;
      const correlationId =
        typeof body.correlationId === 'string' && body.correlationId.trim()
          ? body.correlationId.trim()
          : undefined;

      const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
      const mcdeReport =
        candles.length > 0
          ? runAnalyticalMcdePipeline(candles, { symbol: asset.symbol, timeframe: '15M' })
          : null;
      if (mcdeReport) {
        runtime.mcdeSnapshotsBySymbol[asset.symbol] = mcdeReport.baseSnapshot;
      }

      const decision = runtime.authorizeRiskPipeline({
        orgId: principal.orgId,
        actorId: principal.uid,
        actorRole: principal.role,
        actorHasExecutePermission: hasPermission(principal.role, 'ORDER_EXECUTE'),
        decisionId,
        dossierId,
        correlationId,
        symbol: asset.symbol,
        side,
        orderType,
        quantity,
        price,
        stopPrice,
        candidate,
        marketState,
        mcdeEnvelope: mcdeReport?.riskGuardianEnvelope ?? null,
        portfolioSnapshot: snapshot,
        limits: runtime.paperTradingState.limits,
        existingPositionQty: existingLot?.quantity ?? 0,
        brokerAdapter: adapter,
      });

      const linkedDecision = decisionId
        ? runtime.decisionsHistory.find((d) => d.decisionId === decisionId)
        : candidate?.candidateId
        ? runtime.decisionsHistory.find((d) => d.candidateId === candidate.candidateId)
        : undefined;

      if (decision.authorized && decision.authorization) {
        if (linkedDecision) {
          linkedDecision.riskAuthorizationStatus = 'AUTHORIZED';
          linkedDecision.riskAuthorizationId = decision.authorization.authorizationId;
          decision.authorization.decisionId = linkedDecision.decisionId;
          decision.authorization.correlationId = linkedDecision.correlationId;
        }
        runtime.issuedAuthorizationsMap.set(
          decision.authorization.authorizationId,
          decision.authorization
        );
        runtime.riskAuthorizationHistory.unshift(decision.authorization);
        if (runtime.riskAuthorizationHistory.length > 40) runtime.riskAuthorizationHistory.length = 40;
        runtime.recordEventAndOutbox(
          'RISK_AUTHORIZED',
          'RISK_AUTHORIZATION',
          decision.authorization.authorizationId,
          {
            symbol: asset.symbol,
            side,
            quantity,
            ttlSec: decision.authorization.ttlSec,
            decisionId: decision.authorization.decisionId,
          },
          {
            sourceModule: 'RISK_GUARDIAN',
            correlationId: decision.authorization.correlationId,
            canonicalSymbol: asset.symbol,
          }
        );
        runtime.persistServerState();
      } else if (decision.rejection) {
        if (linkedDecision) {
          linkedDecision.riskAuthorizationStatus = 'REJECTED';
          decision.rejection.decisionId = linkedDecision.decisionId;
          decision.rejection.correlationId = linkedDecision.correlationId;
        }
        runtime.riskRejectionHistory.unshift(decision.rejection);
        if (runtime.riskRejectionHistory.length > 40) runtime.riskRejectionHistory.length = 40;
        runtime.recordEventAndOutbox(
          'RISK_REJECTED',
          'RISK_REJECTION',
          decision.rejection.rejectionId,
          {
            symbol: asset.symbol,
            failedStep: decision.failedStep ?? 'UNKNOWN',
            reason: decision.reason,
            decisionId: decision.rejection.decisionId,
          },
          {
            sourceModule: 'RISK_GUARDIAN',
            correlationId: decision.rejection.correlationId,
            canonicalSymbol: asset.symbol,
          }
        );
        runtime.persistServerState();
      }

      return res.status(decision.authorized ? 200 : 422).json({
        success: decision.authorized,
        ...decision,
      });
    }
  );

  app.get(
    '/api/risk/authorizations',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const pending = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
      const published = runtime.outboxEvents.filter((e) => e.status === 'PUBLISHED').length;
      const deadLetter = runtime.outboxEvents.filter((e) => e.status === 'DEAD_LETTER').length;
      return res.json({
        success: true,
        authorizations: runtime.riskAuthorizationHistory,
        rejections: runtime.riskRejectionHistory,
        eventBusLog: runtime.eventBusLog.slice(0, 30),
        outboxEvents: runtime.outboxEvents.slice(0, 30),
        outboxStats: {
          pending,
          published,
          deadLetter,
          dispatchedTotal: runtime.metrics.outboxDispatchedCount,
          deadLetterTotal: runtime.metrics.outboxDeadLetterCount,
        },
        latestCandidates: runtime.getLatestTradeCandidates(),
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/intelligence/decisions',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const symbolFilter =
        typeof req.query.symbol === 'string' && req.query.symbol.trim()
          ? req.query.symbol.trim()
          : undefined;
      const decisions = symbolFilter
        ? runtime.decisionsHistory.filter((d) => d.canonicalSymbol === symbolFilter)
        : runtime.decisionsHistory;
      return res.json({
        success: true,
        decisions: decisions.slice(0, 60),
        executionEvents: runtime.executionEvents.slice(0, 60),
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/intelligence/decisions/:decisionId/replay',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const report = replayDecisionCorrelationChain({
        decisionId: req.params.decisionId,
        decisions: runtime.decisionsHistory,
        authorizations: runtime.riskAuthorizationHistory,
        rejections: runtime.riskRejectionHistory,
        executionEvents: runtime.executionEvents,
        outboxEvents: runtime.outboxEvents,
      });
      if (!report.decision) {
        return res.status(404).json({
          success: false,
          error: `TradeDecisionV1 ${req.params.decisionId} not found.`,
          report,
        });
      }
      return res.json({
        success: true,
        report,
        serverTime: new Date().toISOString(),
      });
    }
  );

  // -------------------------------------------------------------------------
  // 7-Pillar ATLAS Trading Intelligence Endpoints (/api/intel/*)
  // -------------------------------------------------------------------------

  app.get('/api/intel/pillars/overview', (req, res) => {
    const regime = normalizeRegimeFilter(req.query.regime);
    const registry = getCombinedRegistry(runtime);
    const { positions, snapshot } = runtime.syncPaperRiskToSystemState();

    const assetClassIntel = registry.map((inst) => {
      const arateSnap =
        runtime.arateSnapshotsBySymbol[inst.feedSymbol] ??
        runtime.arateSnapshotsBySymbol[inst.symbol] ??
        null;
      return evaluateAssetClassIntelligence(inst, runtime.marketInfraState.assets, arateSnap);
    });

    const portfolios = buildInstrumentStrategyPortfolios({
      registry,
      assets: runtime.marketInfraState.assets,
      approvedProposals: runtime.shadowPromotionProposals,
    });

    const crossMarket = evaluateCrossMarketIntelligence({
      assets: runtime.marketInfraState.assets,
      regimeFilter: regime,
    });

    const orchestratorDecisions = evaluateGlobalOrchestrator({
      registry,
      assets: runtime.marketInfraState.assets,
      assetClassIntel,
      portfolios,
      crossMarket,
      arateBySymbol: runtime.arateSnapshotsBySymbol,
    });

    const riskAllocation = evaluatePortfolioRiskAndCorrelation({
      positions,
      assetClassCaps: runtime.assetClassCapsUsd,
      registry,
      equityUsd: snapshot.equityUsd,
    });

    const researchLedger = evaluateContinuousResearchLedger({
      proposals: runtime.shadowPromotionProposals,
    });

    const focusSymRaw =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'BTC/USD';
    const focusAsset =
      runtime.marketInfraState.assets.find((a) => a.symbol === focusSymRaw) ??
      runtime.marketInfraState.assets[0];
    const focusArate = computeLiveArateSnapshot(runtime, focusAsset.symbol, '15M');
    const focusMacro = evaluateMacroCalendarAndShockGuard({
      configuredEvents: runtime.configuredMacroEvents,
      selectedAsset: focusAsset,
      garchAnnualizedVolPct: focusArate.garchAnnualizedVolPct,
      nowMs: Date.now(),
    });
    const multiAssetMtfIntelligence = evaluateMultiAssetMtfIntelligence({
      assets: runtime.marketInfraState.assets,
      focusSymbol: focusAsset.symbol,
      marketState: focusArate,
      candlesByTimeframe: {
        '5M': getOrBuildCandles(runtime, focusAsset.symbol, '5M'),
        '15M': getOrBuildCandles(runtime, focusAsset.symbol, '15M'),
        '1H': getOrBuildCandles(runtime, focusAsset.symbol, '1H'),
        '1D': getOrBuildCandles(runtime, focusAsset.symbol, '1D'),
      },
      macroEventPhase: focusMacro.calendarStatus,
    });

    return res.json({
      success: true,
      assetClasses: ALL_TRADING_ASSET_CLASSES,
      registry,
      assetClassIntel,
      portfolios,
      crossMarket,
      orchestratorDecisions,
      riskAllocation,
      assetClassCapsUsd: runtime.assetClassCapsUsd,
      researchLedger,
      multiAssetMtfIntelligence,
      validationReports: runtime.validationReports.slice(0, 20),
      proposals: runtime.shadowPromotionProposals.slice(0, 30),
      liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/intelligence/multi-asset', (req, res) => {
    const focusSymRaw =
      typeof req.query.symbol === 'string' && req.query.symbol.trim()
        ? req.query.symbol.trim()
        : 'BTC/USD';
    const focusAsset =
      runtime.marketInfraState.assets.find(
        (a) => a.symbol.toUpperCase() === focusSymRaw.toUpperCase()
      ) ?? runtime.marketInfraState.assets[0];
    const focusArate = computeLiveArateSnapshot(runtime, focusAsset.symbol, '15M');
    const focusMacro = evaluateMacroCalendarAndShockGuard({
      configuredEvents: runtime.configuredMacroEvents,
      selectedAsset: focusAsset,
      garchAnnualizedVolPct: focusArate.garchAnnualizedVolPct,
      nowMs: Date.now(),
    });
    const report = evaluateMultiAssetMtfIntelligence({
      assets: runtime.marketInfraState.assets,
      focusSymbol: focusAsset.symbol,
      marketState: focusArate,
      candlesByTimeframe: {
        '5M': getOrBuildCandles(runtime, focusAsset.symbol, '5M'),
        '15M': getOrBuildCandles(runtime, focusAsset.symbol, '15M'),
        '1H': getOrBuildCandles(runtime, focusAsset.symbol, '1H'),
        '1D': getOrBuildCandles(runtime, focusAsset.symbol, '1D'),
      },
      macroEventPhase: focusMacro.calendarStatus,
    });
    return res.json({
      success: true,
      report,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/intel/registry', (_req, res) => {
    return res.json({
      success: true,
      assetClasses: ALL_TRADING_ASSET_CLASSES,
      instruments: getCombinedRegistry(runtime),
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intel/registry',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = typeof body.symbol === 'string' ? body.symbol : '';
      const displayName =
        typeof body.displayName === 'string'
          ? body.displayName
          : typeof body.display_name === 'string'
          ? body.display_name
          : symbol;
      const assetClassRaw =
        typeof body.assetClass === 'string'
          ? body.assetClass
          : typeof body.asset_class === 'string'
          ? body.asset_class
          : '';
      const assetClass = assetClassRaw.trim().toUpperCase() as TradingAssetClass;
      const feedSymbol =
        typeof body.feedSymbol === 'string'
          ? body.feedSymbol
          : typeof body.feed_symbol === 'string'
          ? body.feed_symbol
          : undefined;
      const aliasSymbols = Array.isArray(body.aliasSymbols)
        ? body.aliasSymbols.filter((x): x is string => typeof x === 'string')
        : [];
      const rawTickSize = Number(body.tickSize ?? body.tick_size);
      const rawLotSize = Number(body.lotSize ?? body.lot_size);
      const tickSize = Number.isFinite(rawTickSize) ? rawTickSize : 0.01;
      const lotSize = Number.isFinite(rawLotSize) ? rawLotSize : 1;

      const combined = getCombinedRegistry(runtime);
      const result = registerCustomInstrument(combined, {
        symbol,
        displayName,
        assetClass,
        feedSymbol,
        aliasSymbols,
        tickSize,
        lotSize,
      });

      if (!result.ok) {
        return res.status(400).json({
          success: false,
          error: result.error,
        });
      }

      runtime.customInstruments.push(result.record);
      void tryFastApiPost('/api/intel/registry', {
        symbol: result.record.symbol,
        display_name: result.record.displayName,
        asset_class: result.record.assetClass,
        feed_symbol: result.record.feedSymbol,
        alias_symbols: result.record.aliasSymbols,
        tick_size: result.record.tickSize,
        lot_size: result.record.lotSize,
      });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'INTEL_REGISTER_INSTRUMENT',
        details: `Registered custom instrument ${result.record.symbol} (${result.record.assetClass}) in extensible registry`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(201).json({
        success: true,
        instrument: result.record,
        instruments: getCombinedRegistry(runtime),
      });
    }) as express.RequestHandler
  );

  app.get('/api/intel/cross-market', (req, res) => {
    const regime = normalizeRegimeFilter(req.query.regime);
    const crossMarket = evaluateCrossMarketIntelligence({
      assets: runtime.marketInfraState.assets,
      regimeFilter: regime,
    });
    return res.json({
      success: true,
      ...crossMarket,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intel/validate',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const strategyId =
        typeof body.strategyId === 'string' && body.strategyId.trim()
          ? body.strategyId.trim()
          : typeof body.strategy_id === 'string' && body.strategy_id.trim()
          ? body.strategy_id.trim()
          : 'STRAT-XAU-REALYIELD';
      const instrumentSymbol =
        typeof body.instrumentSymbol === 'string' && body.instrumentSymbol.trim()
          ? body.instrumentSymbol.trim().toUpperCase()
          : typeof body.instrument_symbol === 'string' && body.instrument_symbol.trim()
          ? body.instrument_symbol.trim().toUpperCase()
          : 'XAUUSD';
      const rawTrials = Number(body.numTrials ?? body.num_trials);
      const numTrials = Number.isFinite(rawTrials) ? Math.max(1, Math.min(200, Math.round(rawTrials))) : 6;
      const allowSyntheticFixture = false;
      let returnsSeries = Array.isArray(body.returnsSeries)
        ? (body.returnsSeries as number[]).filter((x) => typeof x === 'number' && Number.isFinite(x))
        : Array.isArray(body.returns_series)
        ? (body.returns_series as number[]).filter((x) => typeof x === 'number' && Number.isFinite(x))
        : undefined;

      if ((!returnsSeries || returnsSeries.length < 20) && !allowSyntheticFixture) {
        const dsKey = Object.keys(runtime.strategyResearchState.datasets).find(
          (k) => k.replace(/[^A-Z0-9]/gi, '').toUpperCase() === instrumentSymbol.replace(/[^A-Z0-9]/gi, '').toUpperCase()
        );
        const ds = dsKey ? runtime.strategyResearchState.datasets[dsKey] : undefined;
        if (ds && ds.bars.length >= 21) {
          const derived: number[] = [];
          for (let i = 1; i < ds.bars.length; i += 1) {
            const prev = ds.bars[i - 1].close;
            if (prev > 0) derived.push((ds.bars[i].close - prev) / prev);
          }
          if (derived.length >= 20) {
            returnsSeries = derived;
          }
        }
      }

      const predictedProbs = Array.isArray(body.predictedProbs)
        ? (body.predictedProbs as number[]).filter((x) => typeof x === 'number' && Number.isFinite(x))
        : undefined;
      const observedOutcomes = Array.isArray(body.observedOutcomes)
        ? (body.observedOutcomes as number[]).filter((x) => typeof x === 'number' && Number.isFinite(x))
        : undefined;

      const fastApiResp = await tryFastApiPost<{ success?: boolean; report?: StatisticalValidationReport }>(
        '/api/intel/validate',
        {
          strategy_id: strategyId,
          instrument_symbol: instrumentSymbol,
          num_trials: numTrials,
          returns_series: returnsSeries,
          predicted_probs: predictedProbs,
          observed_outcomes: observedOutcomes,
          allow_synthetic_fixture: allowSyntheticFixture,
        }
      );

      const report =
        fastApiResp?.success && fastApiResp.report
          ? fastApiResp.report
          : computeStatisticalValidationTS({
              strategyId,
              instrumentSymbol,
              numTrials,
              returnsSeries,
              predictedProbs,
              observedOutcomes,
              allowSyntheticFixture,
            });

      runtime.validationReports.unshift(report);
      if (runtime.validationReports.length > 60) runtime.validationReports.length = 60;

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'STATISTICAL_VALIDATION_RUN',
        details: `${strategyId} (${instrumentSymbol}): t=${report.tStatistic}, p=${report.pValue}, DSR=${report.deflatedSharpe}, Brier=${report.brierScore} (${report.passedStatisticalGate ? 'PASSED' : 'REVIEW'})`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        report,
        serverTime: new Date().toISOString(),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/intel/discovery/propose',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const strategyId =
        typeof body.strategyId === 'string' && body.strategyId.trim()
          ? body.strategyId.trim()
          : typeof body.strategy_id === 'string' && body.strategy_id.trim()
          ? body.strategy_id.trim()
          : `STRAT-DISC-${Date.now().toString(36).toUpperCase()}`;
      const strategyName =
        typeof body.strategyName === 'string' && body.strategyName.trim()
          ? body.strategyName.trim()
          : typeof body.strategy_name === 'string' && body.strategy_name.trim()
          ? body.strategy_name.trim()
          : `${strategyId} Shadow Adaptation`;
      const instrumentSymbol =
        typeof body.instrumentSymbol === 'string' && body.instrumentSymbol.trim()
          ? body.instrumentSymbol.trim().toUpperCase()
          : typeof body.instrument_symbol === 'string' && body.instrument_symbol.trim()
          ? body.instrument_symbol.trim().toUpperCase()
          : 'USOIL';
      const assetClassRaw =
        typeof body.assetClass === 'string'
          ? body.assetClass
          : typeof body.asset_class === 'string'
          ? body.asset_class
          : 'ENERGY';
      const assetClass = assetClassRaw.trim().toUpperCase() as TradingAssetClass;
      if (!ALL_TRADING_ASSET_CLASSES.includes(assetClass)) {
        return res.status(400).json({
          success: false,
          error: `Unsupported assetClass '${assetClassRaw}'.`,
        });
      }
      const rationale =
        typeof body.rationale === 'string' && body.rationale.trim().length >= 5
          ? body.rationale.trim()
          : 'Shadow candidate generated by Pillar VII continuous research; awaiting Risk Guardian manual Paper review.';

      let validationReportId =
        typeof body.validationReportId === 'string' && body.validationReportId.trim()
          ? body.validationReportId.trim()
          : null;

      if (!validationReportId) {
        const cleanedReturns = Array.isArray(body.returnsSeries)
          ? (body.returnsSeries as unknown[]).filter(
              (x): x is number => typeof x === 'number' && Number.isFinite(x)
            )
          : undefined;
        const rep = computeStatisticalValidationTS({
          strategyId,
          instrumentSymbol,
          returnsSeries: cleanedReturns,
          allowSyntheticFixture: false,
        });
        runtime.validationReports.unshift(rep);
        validationReportId = rep.reportId;
      }

      const nowIso = new Date().toISOString();
      const proposalId = `PROP-${sha256Hex(`${strategyId}:${instrumentSymbol}:${nowIso}`)
        .slice(0, 10)
        .toUpperCase()}`;

      // Governance invariant: always enter SHADOW queue strictly as PENDING_GUARDIAN_REVIEW
      const proposal: ShadowPromotionProposal = {
        proposalId,
        strategyId,
        strategyName,
        instrumentSymbol,
        assetClass,
        proposalType:
          typeof body.proposalType === 'string' && body.proposalType.trim()
            ? body.proposalType.trim().toUpperCase()
            : 'NEW_DISCOVERY',
        rationale,
        validationReportId,
        status: 'PENDING_GUARDIAN_REVIEW',
        proposedBy: `${principal.role} (${principal.email})`,
        createdAtIso: nowIso,
      };

      runtime.shadowPromotionProposals.unshift(proposal);
      if (runtime.shadowPromotionProposals.length > 80) {
        runtime.shadowPromotionProposals.length = 80;
      }

      void tryFastApiPost('/api/intel/discovery/propose', {
        strategy_id: strategyId,
        strategy_name: strategyName,
        instrument_symbol: instrumentSymbol,
        asset_class: assetClass,
        proposal_type: proposal.proposalType,
        rationale,
        proposed_by: proposal.proposedBy,
      });

      runtime.recordEventAndOutbox(
        'CANDIDATE_GENERATED',
        'SHADOW_PROMOTION_PROPOSAL',
        proposal.proposalId,
        {
          proposalId: proposal.proposalId,
          strategyId: proposal.strategyId,
          instrumentSymbol: proposal.instrumentSymbol,
          status: proposal.status,
        },
        {
          sourceModule: 'STRATEGY_ORCHESTRATOR',
          canonicalSymbol: proposal.instrumentSymbol,
        }
      );

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'SHADOW_DISCOVERY_PROPOSED',
        details: `${proposal.proposalId}: ${proposal.strategyName} (${proposal.instrumentSymbol}) queued PENDING_GUARDIAN_REVIEW`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(201).json({
        success: true,
        proposal,
        serverTime: nowIso,
      });
    }) as express.RequestHandler
  );

  app.get('/api/intel/proposals', (_req, res) => {
    return res.json({
      success: true,
      proposals: runtime.shadowPromotionProposals,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intel/proposals/:proposalId/review',
    runtime.requirePermission('RISK_KILL_SWITCH_RESET') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const proposalId = req.params.proposalId;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decision = typeof body.decision === 'string' ? body.decision.trim().toUpperCase() : '';

      if (decision === 'APPROVE_LIVE') {
        return res.status(403).json({
          success: false,
          code: 'LIVE_TRADING_DISABLED',
          error:
            'Shadow proposals cannot be promoted directly to LIVE trading while ATLAS_LIVE_TRADING_ENABLED !== "true".',
        });
      }

      if (decision !== 'APPROVE_PAPER' && decision !== 'REJECT') {
        return res.status(400).json({
          success: false,
          error: 'Decision must be APPROVE_PAPER or REJECT.',
        });
      }

      const proposal = runtime.shadowPromotionProposals.find((p) => p.proposalId === proposalId);
      if (!proposal) {
        return res.status(404).json({
          success: false,
          error: `Shadow promotion proposal '${proposalId}' not found.`,
        });
      }
      if (proposal.status !== 'PENDING_GUARDIAN_REVIEW') {
        return res.status(409).json({
          success: false,
          error: `Proposal '${proposalId}' already finalized as ${proposal.status}.`,
        });
      }

      const nowIso = new Date().toISOString();
      proposal.status = decision === 'APPROVE_PAPER' ? 'APPROVED_PAPER' : 'REJECTED';
      proposal.reviewedBy = `${principal.role} (${principal.email})`;
      proposal.reviewNote =
        typeof body.reviewNote === 'string' && body.reviewNote.trim()
          ? body.reviewNote.trim()
          : decision === 'APPROVE_PAPER'
          ? 'Approved for Paper Trading portfolio by Risk Guardian.'
          : 'Rejected by Risk Guardian.';
      proposal.reviewedAtIso = nowIso;

      void tryFastApiPost(`/api/intel/proposals/${encodeURIComponent(proposalId)}/review`, {
        decision,
        reviewer_id: proposal.reviewedBy,
        review_note: proposal.reviewNote,
      });

      runtime.recordEventAndOutbox(
        decision === 'APPROVE_PAPER' ? 'RISK_AUTHORIZED' : 'RISK_REJECTED',
        'SHADOW_PROMOTION_PROPOSAL',
        proposal.proposalId,
        {
          proposalId: proposal.proposalId,
          strategyId: proposal.strategyId,
          status: proposal.status,
          reviewedBy: proposal.reviewedBy,
        },
        {
          sourceModule: 'RISK_GUARDIAN',
          canonicalSymbol: proposal.instrumentSymbol,
        }
      );

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `SHADOW_PROPOSAL_${proposal.status}`,
        details: `${proposal.proposalId} (${proposal.strategyId} / ${proposal.instrumentSymbol}) -> ${proposal.status}: ${proposal.reviewNote}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        proposal,
        serverTime: nowIso,
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/intel/risk-budgets',
    runtime.requirePermission('RISK_LIMITS_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const origin = typeof body.requestOrigin === 'string' ? body.requestOrigin.trim().toUpperCase() : '';
      if (
        principal.uid.toLowerCase().startsWith('sys:') ||
        principal.email.toLowerCase().startsWith('sys:') ||
        principal.uid.toLowerCase().includes('@atlas.autonomous') ||
        principal.email.toLowerCase().includes('@atlas.autonomous') ||
        req.headers['x-atlas-autonomous-actor'] !== undefined ||
        origin === 'AUTONOMOUS_AGENT' ||
        origin === 'AI_ADVISOR'
      ) {
        return res.status(403).json({
          success: false,
          error: 'AUTONOMOUS_RISK_MUTATION_FORBIDDEN',
          reason: 'Autonomous agents and AI advisors cannot modify Risk Guardian asset-class budgets.',
        });
      }
      const rawCaps =
        typeof body.caps === 'object' && body.caps !== null
          ? (body.caps as Record<string, unknown>)
          : body;

      let updatedCount = 0;
      for (const cls of ALL_TRADING_ASSET_CLASSES) {
        if (rawCaps[cls] !== undefined) {
          const val = Number(rawCaps[cls]);
          if (!Number.isFinite(val) || val < 50_000 || val > 50_000_000) {
            return res.status(400).json({
              success: false,
              error: `Asset-class cap for ${cls} must be between $50,000 and $50,000,000.`,
            });
          }
          runtime.assetClassCapsUsd[cls] = Math.round(val);
          updatedCount += 1;
        }
      }

      if (updatedCount === 0) {
        return res.status(400).json({
          success: false,
          error: 'Provide at least one valid asset-class capital budget cap to update.',
        });
      }

      const { positions, snapshot } = runtime.syncPaperRiskToSystemState();
      const riskAllocation = evaluatePortfolioRiskAndCorrelation({
        positions,
        assetClassCaps: runtime.assetClassCapsUsd,
        registry: getCombinedRegistry(runtime),
        equityUsd: snapshot.equityUsd,
      });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'ASSET_CLASS_BUDGETS_UPDATED',
        details: `Updated ${updatedCount} asset-class risk capital caps via Risk Guardian console.`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        assetClassCapsUsd: runtime.assetClassCapsUsd,
        riskAllocation,
        serverTime: new Date().toISOString(),
      });
    }
  );

  // -------------------------------------------------------------------------
  // ALAI (Liquidity & Auction Intelligence) + IBFI (Institutional Behaviour)
  // -------------------------------------------------------------------------

  const resolveIntelSymbolAndTf = (rawSym: unknown, rawTf: unknown) => {
    const symInput = typeof rawSym === 'string' && rawSym.trim() ? rawSym.trim() : 'BTC/USD';
    const asset =
      runtime.marketInfraState.assets.find(
        (a) => a.symbol.toUpperCase() === symInput.toUpperCase()
      ) ?? runtime.marketInfraState.assets[0];
    const tfStr = typeof rawTf === 'string' ? rawTf.trim().toUpperCase() : '15M';
    const timeframe: MarketTimeframe =
      tfStr === '1M' || tfStr === '5M' || tfStr === '15M' || tfStr === '1H' || tfStr === '1D'
        ? tfStr
        : '15M';
    return { asset, timeframe };
  };

  app.get('/api/intel/liquidity-auction', (req, res) => {
    const { asset, timeframe } = resolveIntelSymbolAndTf(req.query.symbol, req.query.timeframe);
    const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
    const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
    const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
    const macroShock = evaluateMacroCalendarAndShockGuard({
      configuredEvents: runtime.configuredMacroEvents,
      selectedAsset: asset,
      garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct,
      nowMs: Date.now(),
    });
    const mintick = Math.pow(10, -Math.min(6, Math.max(1, asset.decimals)));
    const alai = runAlaiLiquidityAuctionAnalysis({
      symbol: asset.symbol,
      timeframe,
      candles,
      orderBook,
      marketState: arateSnap,
      spreadBps: asset.spreadBps,
      mintick,
    });
    const ibfi = runIbfiAnalysis({
      symbol: asset.symbol,
      timeframe,
      candles,
      orderBook,
      marketState: arateSnap,
      alaiAnalysis: alai,
      macroShockState: macroShock,
      spreadBps: asset.spreadBps,
    });

    const smc = getSmcAnalysisForSymbol(runtime, {
      symbol: asset.symbol,
      timeframe,
    });

    return res.json({
      success: true,
      alai,
      ibfi,
      smc,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intel/liquidity-auction/experiment',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { asset, timeframe } = resolveIntelSymbolAndTf(body.symbol, body.timeframe);
      const rawLookback = Number(body.lookbackBars);
      const requestedBars = Number.isFinite(rawLookback)
        ? Math.max(160, Math.min(800, Math.round(rawLookback)))
        : 360;

      // Prefer real stored historical dataset if available; else deterministic extended causal series
      const dsKey = Object.keys(runtime.strategyResearchState.datasets).find(
        (k) =>
          k.replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
          asset.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase()
      );
      const ds = dsKey ? runtime.strategyResearchState.datasets[dsKey] : undefined;
      const candles =
        ds && ds.bars.length >= 120
          ? ds.bars.slice(-requestedBars).map((b) => ({
              time: b.date,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume,
            }))
          : buildServerCandles(asset.price, asset.decimals, timeframe, requestedBars);

      const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
      const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
      const macroShock = evaluateMacroCalendarAndShockGuard({
        configuredEvents: runtime.configuredMacroEvents,
        selectedAsset: asset,
        garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct,
        nowMs: Date.now(),
      });
      const mintick = Math.pow(10, -Math.min(6, Math.max(1, asset.decimals)));
      const alai = runAlaiLiquidityAuctionAnalysis({
        symbol: asset.symbol,
        timeframe,
        candles,
        orderBook,
        marketState: arateSnap,
        spreadBps: asset.spreadBps,
        mintick,
      });
      const ibfi = runIbfiAnalysis({
        symbol: asset.symbol,
        timeframe,
        candles,
        orderBook,
        marketState: arateSnap,
        alaiAnalysis: alai,
        macroShockState: macroShock,
        spreadBps: asset.spreadBps,
      });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'ALAI_EMPIRICAL_EXPERIMENT',
        details: `${asset.symbol} (${timeframe}, ${candles.length} bars): ${alai.empiricalAcceptance.status} · trades=${alai.empiricalAcceptance.totalSampleTrades}/${alai.empiricalAcceptance.minRequiredTrades}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        alai,
        ibfi,
        barsEvaluated: candles.length,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get('/api/intel/ibfi', (req, res) => {
    const { asset, timeframe } = resolveIntelSymbolAndTf(req.query.symbol, req.query.timeframe);
    const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
    const orderBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
    const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
    const macroShock = evaluateMacroCalendarAndShockGuard({
      configuredEvents: runtime.configuredMacroEvents,
      selectedAsset: asset,
      garchAnnualizedVolPct: arateSnap.garchAnnualizedVolPct,
      nowMs: Date.now(),
    });
    const mintick = Math.pow(10, -Math.min(6, Math.max(1, asset.decimals)));
    const alai = runAlaiLiquidityAuctionAnalysis({
      symbol: asset.symbol,
      timeframe,
      candles,
      orderBook,
      marketState: arateSnap,
      spreadBps: asset.spreadBps,
      mintick,
    });
    const ibfi = runIbfiAnalysis({
      symbol: asset.symbol,
      timeframe,
      candles,
      orderBook,
      marketState: arateSnap,
      alaiAnalysis: alai,
      macroShockState: macroShock,
      spreadBps: asset.spreadBps,
    });

    return res.json({
      success: true,
      ibfi,
      serverTime: new Date().toISOString(),
    });
  });

  // -------------------------------------------------------------------------
  // ATLAS Session Opening Intelligence (SOI) v1.0 & SMC Structure Routes
  // Strictly read-only intelligence (executionPermission: NONE_READ_ONLY_INTELLIGENCE)
  // -------------------------------------------------------------------------

  app.get('/api/intel/soi', (req, res) => {
    const { asset, timeframe } = resolveIntelSymbolAndTf(req.query.symbol, req.query.timeframe);
    const rawConv = typeof req.query.convention === 'string' ? req.query.convention.trim().toUpperCase() : '';
    const convention: SoiSessionConvention | undefined =
      rawConv === 'FX_OTC_SESSION' || rawConv === 'EXCHANGE_CASH_HOURS' ? rawConv : undefined;
    const rawSession = typeof req.query.primarySession === 'string' ? req.query.primarySession.trim().toUpperCase() : '';
    const primarySession: SoiMarketSessionId | undefined =
      rawSession === 'SYDNEY' || rawSession === 'TOKYO' || rawSession === 'LONDON' || rawSession === 'NEW_YORK'
        ? rawSession
        : undefined;
    const orMinutesRaw = Number(req.query.orMinutes);
    const openingRangeMinutes =
      Number.isFinite(orMinutesRaw) && orMinutesRaw >= 5 && orMinutesRaw <= 120
        ? Math.round(orMinutesRaw)
        : 30;
    const publishEvent = req.query.publish === '1' || req.query.publish === 'true';

    const result = getSoiAndSmcAnalysis(runtime, {
      symbol: asset.symbol,
      timeframe,
      convention,
      primarySession,
      openingRangeMinutes,
      publishEvent,
    });

    return res.json({
      success: true,
      executionPermission: 'NONE_READ_ONLY_INTELLIGENCE',
      liveTradingEnabled: false,
      soi: result.soi,
      smc: result.smc,
      viewModel: result.viewModel,
      eventPublication: result.eventPublication,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/intel/smc', (req, res) => {
    const { asset, timeframe } = resolveIntelSymbolAndTf(req.query.symbol, req.query.timeframe);
    const rawHtf = typeof req.query.htfBias === 'string' ? req.query.htfBias.trim().toUpperCase() : '';
    const higherTimeframeBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | undefined =
      rawHtf === 'BULLISH' || rawHtf === 'BEARISH' || rawHtf === 'NEUTRAL' ? rawHtf : undefined;

    const smc = getSmcAnalysisForSymbol(runtime, {
      symbol: asset.symbol,
      timeframe,
      higherTimeframeBias,
    });

    return res.json({
      success: true,
      executionPermission: 'NONE_READ_ONLY_INTELLIGENCE',
      liveTradingEnabled: false,
      smc,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intel/soi/replay',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { asset, timeframe } = resolveIntelSymbolAndTf(body.symbol, body.timeframe);
      const rawConv = typeof body.convention === 'string' ? body.convention.trim().toUpperCase() : '';
      const convention: SoiSessionConvention | undefined =
        rawConv === 'FX_OTC_SESSION' || rawConv === 'EXCHANGE_CASH_HOURS' ? rawConv : undefined;
      const rawSession = typeof body.primarySession === 'string' ? body.primarySession.trim().toUpperCase() : '';
      const primarySession: SoiMarketSessionId | undefined =
        rawSession === 'SYDNEY' || rawSession === 'TOKYO' || rawSession === 'LONDON' || rawSession === 'NEW_YORK'
          ? rawSession
          : undefined;
      const orMinutesRaw = Number(body.orMinutes ?? 30);
      const openingRangeMinutes =
        Number.isFinite(orMinutesRaw) && orMinutesRaw >= 5 && orMinutesRaw <= 120
          ? Math.round(orMinutesRaw)
          : 30;
      const lookbackBars = Number.isFinite(Number(body.lookbackBars))
        ? Math.max(40, Math.min(260, Math.round(Number(body.lookbackBars))))
        : 120;

      const replay = runSoiWalkForwardReplayService(runtime, {
        symbol: asset.symbol,
        timeframe,
        convention,
        primarySession,
        openingRangeMinutes,
        lookbackBars,
      });

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'SOI_WALK_FORWARD_REPLAY',
        details: `${asset.symbol} (${timeframe}, ${replay.convention}): ${replay.barsEvaluated} bars, ${replay.stepsRecorded} causal steps, digest=${replay.replayDigest.slice(0, 16)}, dedupSuppressed=${replay.duplicateEventsSuppressed}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        executionPermission: 'NONE_READ_ONLY_INTELLIGENCE',
        liveTradingEnabled: false,
        replay,
        serverTime: new Date().toISOString(),
      });
    }
  );

  // CIDE-02: Empirical Concept Calibration, Learning Cycle & Persistent Knowledge Graph Lineage
  app.get('/api/intelligence/concepts/calibration', (req, res) => {
    const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim() ? req.query.symbol.trim() : 'BTC/USD';
    const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe : '15M';
    const timeframe: MarketTimeframe =
      rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
        ? rawTf
        : '15M';
    const asset =
      runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
      runtime.marketInfraState.assets[0];
    const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
    const concepts = evaluateConceptRegistry(snapshot, runtime.cognitiveState.conceptPosteriors);
    const ledger = computeEmpiricalCalibrationLedger(runtime.cognitiveState.conceptOutcomes);

    return res.json({
      success: true,
      symbol: asset.symbol,
      timeframe,
      advisoryOnly: true,
      riskMutationProhibited: true,
      concepts,
      posteriors: runtime.cognitiveState.conceptPosteriors,
      ledger,
      recentCycles: runtime.cognitiveState.learningCycles.slice(0, 12),
      archiveMeta: readKnowledgeGraphArchiveMeta(runtime.stateFilePath),
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/intelligence/learning-cycle/run',
    runtime.requirePermission('QUANT_CALIBRATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol = typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const rawTf = typeof body.timeframe === 'string' ? body.timeframe : '15M';
      const timeframe: MarketTimeframe =
        rawTf === '1M' || rawTf === '5M' || rawTf === '15M' || rawTf === '1H' || rawTf === '1D'
          ? rawTf
          : '15M';

      const result = runEmpiricalCalibrationCycle(runtime, { symbol, timeframe });
      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'COGNITIVE_LEARNING_CYCLE_RUN',
        details: `Cycle ${result.cycle.cycleId} on ${symbol}: ${result.cycle.outcomesProcessed} outcomes, ECE=${result.cycle.ece}, KG=${result.knowledgeGraph.graphId}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        advisoryOnly: true,
        riskMutationProhibited: true,
        ...result,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.get('/api/intelligence/knowledge-graph/lineage', (req, res) => {
    const startNodeId = typeof req.query.nodeId === 'string' && req.query.nodeId.trim() ? req.query.nodeId.trim() : undefined;
    const maxDepthRaw = Number(req.query.maxDepth ?? 8);
    const maxDepth = Number.isFinite(maxDepthRaw) ? Math.max(1, Math.min(20, Math.round(maxDepthRaw))) : 8;
    const symbol = typeof req.query.symbol === 'string' && req.query.symbol.trim() ? req.query.symbol.trim() : undefined;

    const lineageReport = queryKnowledgeGraphLineage(runtime, { startNodeId, maxDepth, symbol });
    return res.json({
      success: true,
      ...lineageReport,
      serverTime: new Date().toISOString(),
    });
  });

  // -------------------------------------------------------------------------
  // Global Intelligence, 6-Layer Architecture & 11-Stage Event Pipeline
  // -------------------------------------------------------------------------

  app.get('/api/global-intelligence/overview', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      ...overview,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/architecture', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      architecture: overview.architecture,
      pipelineStages: overview.pipelineStages,
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/macro', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      centralBanks: overview.centralBanks,
      macroEvents: overview.macroEvents,
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/divergence', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      divergence: overview.divergence,
      executionAuthority: 'NONE_RESEARCH_ONLY',
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/cross-asset', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      crossAsset: overview.crossAsset,
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/geopolitical', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      geopoliticalEvents: overview.geopoliticalEvents,
      unverifiedHeadlinesBlockExecution: true,
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/global-intelligence/exness', (_req, res) => {
    const overview = buildGlobalIntelligenceOverview(runtime);
    return res.json({
      success: true,
      exnessIntelligence: overview.exnessIntelligence,
      executionMode: 'READ_ONLY_SHADOW_ONLY',
      governance: overview.governance,
      serverTime: new Date().toISOString(),
    });
  });

  app.post(
    '/api/global-intelligence/pipeline/run',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '';
      const sourceId = typeof body.sourceId === 'string' && body.sourceId.trim() ? body.sourceId.trim() : 'SRC-ATLAS-RESEARCH';
      const sourceName = typeof body.sourceName === 'string' && body.sourceName.trim() ? body.sourceName.trim() : 'ATLAS Research Desk';
      const summary = typeof body.summary === 'string' ? body.summary.trim() : title;
      if (!title) {
        return res.status(400).json({ success: false, error: 'Event title is required.' });
      }
      const eventTimeIso =
        typeof body.eventTimeIso === 'string' && body.eventTimeIso.trim()
          ? body.eventTimeIso.trim()
          : new Date().toISOString();
      const rawOrigin = String(body.originKind ?? 'OFFICIAL').toUpperCase();
      const originKind =
        rawOrigin === 'CORROBORATED' || rawOrigin === 'UNVERIFIED' || rawOrigin === 'AI_HYPOTHESIS'
          ? rawOrigin
          : 'OFFICIAL';
      const rawDomain = String(body.domain ?? 'MACRO').toUpperCase();
      const domain =
        rawDomain === 'CENTRAL_BANK' ||
        rawDomain === 'GEOPOLITICAL' ||
        rawDomain === 'COMMODITY' ||
        rawDomain === 'BROKER_EXNESS'
          ? rawDomain
          : 'MACRO';
      const rawAction = String(body.requestedAction ?? 'RESEARCH_ONLY').toUpperCase();
      const requestedAction =
        rawAction === 'EXECUTE_ORDER' || rawAction === 'UNLOCK_LIVE' || rawAction === 'APPROVE_SELF'
          ? rawAction
          : 'RESEARCH_ONLY';
      const affectedInstruments = Array.isArray(body.affectedInstruments)
        ? body.affectedInstruments.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : ['EUR/USD'];

      const result = executeControlledPipelineRunService(
        runtime,
        {
          sourceId,
          sourceName,
          title,
          summary,
          eventTimeIso,
          publicationTimeIso:
            typeof body.publicationTimeIso === 'string' ? body.publicationTimeIso : undefined,
          originKind,
          domain,
          affectedInstruments,
          requestedAction,
          quantitativeEvidence:
            body.quantitativeEvidence && typeof body.quantitativeEvidence === 'object'
              ? (body.quantitativeEvidence as Record<string, boolean>)
              : undefined,
        },
        `${principal.role} (${principal.email})`
      );

      return res.status(result.statusCode).json({
        success: !result.blocked,
        blocked: result.blocked,
        run: result.run,
        canExecuteOrder: false,
        liveTradingEnabled: false,
        riskGuardianBypassBlocked: true,
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/global-intelligence/events/ingest',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const kind = String(body.kind ?? '').toUpperCase();
      const actor = `${principal.role} (${principal.email})`;

      if (kind === 'EXNESS_OBSERVATION' && body.observation && typeof body.observation === 'object') {
        const obs = body.observation as Record<string, unknown>;
        const ingested = ingestMacroOrGeoEventService(
          runtime,
          {
            kind: 'EXNESS_OBSERVATION',
            observation: {
              brokerId: 'EXNESS',
              symbol: String(obs.symbol ?? 'EUR/USD'),
              advertisedSpreadPips: Number(obs.advertisedSpreadPips ?? 0.2),
              observedAvgSpreadPips: Number(obs.observedAvgSpreadPips ?? 0.3),
              observedP95SpreadPips: Number(obs.observedP95SpreadPips ?? 0.5),
              commissionPerLotUsd: Number(obs.commissionPerLotUsd ?? 7),
              swapLongPoints: Number(obs.swapLongPoints ?? -5.4),
              swapShortPoints: Number(obs.swapShortPoints ?? 1.8),
              marginRequirementPct: Number(obs.marginRequirementPct ?? 0.5),
              medianLatencyMs: Number(obs.medianLatencyMs ?? 48),
              requoteRatePct: Number(obs.requoteRatePct ?? 0.2),
              rejectionRatePct: Number(obs.rejectionRatePct ?? 0.1),
              partialFillRatePct: Number(obs.partialFillRatePct ?? 1.0),
              platformUptimePct: Number(obs.platformUptimePct ?? 99.85),
              apiChangeDetected: Boolean(obs.apiChangeDetected),
              observedAtIso:
                typeof obs.observedAtIso === 'string' ? obs.observedAtIso : new Date().toISOString(),
            },
          },
          actor
        );
        return res.status(201).json({ success: true, ...ingested, executionMode: 'READ_ONLY_SHADOW_ONLY' });
      }

      if (kind === 'MACRO') {
        const title = String(body.title ?? '').trim();
        if (!title) return res.status(400).json({ success: false, error: 'Macro event title required.' });
        const ingested = ingestMacroOrGeoEventService(
          runtime,
          {
            kind: 'MACRO',
            centralBankCode: String(body.centralBankCode ?? 'FED').toUpperCase() as any,
            category: String(body.category ?? 'INTEREST_RATE_DECISION').toUpperCase() as any,
            title,
            sourceId: String(body.sourceId ?? 'SRC-OFFICIAL'),
            sourceName: String(body.sourceName ?? 'Official Source'),
            publicationTimeIso: String(body.publicationTimeIso ?? new Date().toISOString()),
            eventTimeIso: String(body.eventTimeIso ?? new Date().toISOString()),
            region: String(body.region ?? 'Global'),
            currency: String(body.currency ?? 'USD'),
            importance: String(body.importance ?? 'HIGH').toUpperCase() as any,
            verificationStatus: String(body.verificationStatus ?? 'OFFICIAL_ANNOUNCEMENT').toUpperCase() as any,
            actualValue: typeof body.actualValue === 'number' ? body.actualValue : null,
            forecastValue: typeof body.forecastValue === 'number' ? body.forecastValue : null,
            previousValue: typeof body.previousValue === 'number' ? body.previousValue : null,
            unit: String(body.unit ?? '%'),
            historicalBaseline: String(body.historicalBaseline ?? 'Historical baseline recorded'),
            affectedInstruments: Array.isArray(body.affectedInstruments)
              ? body.affectedInstruments.filter((x): x is string => typeof x === 'string')
              : ['EUR/USD'],
          },
          actor
        );
        return res.status(ingested.duplicateSuppressed ? 200 : 201).json({
          success: true,
          ...ingested,
          canTriggerAutonomousExecution: false,
        });
      }

      if (kind === 'GEOPOLITICAL') {
        const title = String(body.title ?? '').trim();
        if (!title) return res.status(400).json({ success: false, error: 'Geopolitical title required.' });
        const ingested = ingestMacroOrGeoEventService(
          runtime,
          {
            kind: 'GEOPOLITICAL',
            domain: String(body.domain ?? 'OIL_GAS_SUPPLY').toUpperCase() as any,
            title,
            region: String(body.region ?? 'Global'),
            verificationTier: String(body.verificationTier ?? 'UNVERIFIED_REPORT').toUpperCase() as any,
            sourceName: String(body.sourceName ?? 'Wire Feed'),
            publicationTimeIso: String(body.publicationTimeIso ?? new Date().toISOString()),
            severity: String(body.severity ?? 'MEDIUM').toUpperCase() as any,
            transmissionChannels: Array.isArray(body.transmissionChannels)
              ? body.transmissionChannels.filter((x): x is string => typeof x === 'string')
              : ['Market risk sentiment'],
            affectedCommodities: Array.isArray(body.affectedCommodities)
              ? body.affectedCommodities.filter((x): x is string => typeof x === 'string')
              : [],
            affectedInstruments: Array.isArray(body.affectedInstruments)
              ? body.affectedInstruments.filter((x): x is string => typeof x === 'string')
              : ['CRUDE-WTI'],
          },
          actor
        );
        return res.status(ingested.duplicateSuppressed ? 200 : 201).json({
          success: true,
          ...ingested,
          canTriggerAutonomousExecution: false,
        });
      }

      return res.status(400).json({
        success: false,
        error: 'Unsupported event kind. Expected MACRO, GEOPOLITICAL, or EXNESS_OBSERVATION.',
      });
    }
  );
}
