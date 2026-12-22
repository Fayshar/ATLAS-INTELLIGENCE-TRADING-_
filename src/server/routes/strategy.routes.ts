import express from 'express';
import {
  runParameterSensitivitySweep,
  runStrategyResearchExperiment,
} from '../../domain/strategyBacktester.ts';
import { computePerformanceAttribution } from '../../domain/strategyOrchestrator.ts';
import { applyDailyRolloverSwapCarry } from '../../domain/dualLaneStrategies.ts';
import {
  fetchPublicHistoricalCandles,
  saveHistoricalDatasets,
  summarizeHistoricalDatasets,
} from '../../lib/historicalDataStore.ts';
import type { Strategy } from '../../types/atlas.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { computeLiveArateSnapshot } from '../services/quantIntelService.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import { generatePidcpForensicReport } from '../../../ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.ts';
import {
  getDnaEvolutionLabState,
  resetDnaEvolutionLab,
  stepDnaEvolutionLab,
} from '../services/dnaEvolutionService.ts';

export function registerStrategyRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/strategy/datasets',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        datasets: summarizeHistoricalDatasets(runtime.strategyResearchState.datasets),
      });
    }
  );

  app.post(
    '/api/strategy/datasets/sync',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const requestedSymbols =
        Array.isArray(req.body?.symbols) && req.body.symbols.length > 0
          ? (req.body.symbols as string[])
          : ['BTC/USD', 'ETH/USD', 'SOL/USD', 'EUR/USD', 'USD/JPY', 'NVDA', 'SPY', 'GOLD'];

      const fromDate =
        typeof req.body?.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.fromDate.trim())
          ? req.body.fromDate.trim()
          : '2006-01-01';

      const results = await Promise.all(
        requestedSymbols.slice(0, 10).map((sym) => fetchPublicHistoricalCandles(sym, { fromDate }))
      );
      const updatedSymbols: string[] = [];
      for (const ds of results) {
        if (ds) {
          runtime.strategyResearchState.datasets[ds.symbol] = ds;
          updatedSymbols.push(ds.symbol);
        }
      }
      if (updatedSymbols.length > 0) {
        saveHistoricalDatasets(runtime.strategyResearchState.datasets, runtime.historicalDatasetsFilePath);
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'HISTORICAL_DATASETS_SYNCED',
        details:
          updatedSymbols.length > 0
            ? `Synced & verified historical OHLCV datasets for ${updatedSymbols.join(', ')}`
            : 'Historical OHLCV dataset sync completed with 0 upstream updates (existing persisted datasets preserved)',
        plane: 'P5_DATA_PLANE',
      });

      return res.json({
        success: true,
        syncedSymbols: updatedSymbols,
        datasets: summarizeHistoricalDatasets(runtime.strategyResearchState.datasets),
        auditRecord,
      });
    })
  );

  app.post(
    '/api/strategy/backtest',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const strategyId = typeof body.strategyId === 'string' ? body.strategyId : undefined;
      const strategyName =
        typeof body.strategyName === 'string' && body.strategyName.trim()
          ? body.strategyName.trim()
          : 'Research Hypothesis';
      const rawType = typeof body.strategyType === 'string' ? body.strategyType : 'STAT_ARB';
      const validTypes: Strategy['type'][] = [
        'STAT_ARB',
        'MARKET_MAKING',
        'VOL_ARB',
        'MOMENTUM',
        'PREDICTION_ARB',
      ];
      const strategyType: Strategy['type'] = validTypes.includes(rawType as Strategy['type'])
        ? (rawType as Strategy['type'])
        : 'STAT_ARB';

      const asset = typeof body.asset === 'string' && body.asset.trim() ? body.asset.trim() : 'BTC/USD';
      const matchingAsset = runtime.marketInfraState.assets.find((a) => a.symbol === asset);
      const forceSynthetic = Boolean(body.forceSynthetic);
      const persistedDs = !forceSynthetic
        ? runtime.strategyResearchState.datasets[asset.toUpperCase()] ??
          runtime.strategyResearchState.datasets[asset]
        : undefined;

      const experiment = runStrategyResearchExperiment({
        strategyId,
        strategyName,
        strategyType,
        asset,
        spotPrice: matchingAsset?.price,
        initialCapital: Number(body.initialCapital ?? 1000000),
        lookbackDays: Number(body.lookbackDays ?? 90),
        stopLossBps: Number(body.stopLossBps ?? 45),
        takeProfitBps: Number(body.takeProfitBps ?? 90),
        maxLeverage: Number(body.maxLeverage ?? 2.0),
        kellyMultiplier: Number(body.kellyMultiplier ?? 0.35),
        feeBps: Number(body.feeBps ?? 3.5),
        slippageBps: Number(body.slippageBps ?? 2.0),
        walkForwardSplitPct:
          body.walkForwardSplitPct !== undefined ? Number(body.walkForwardSplitPct) : undefined,
        seed: typeof body.seed === 'number' ? body.seed : undefined,
        historicalBars: persistedDs?.bars,
        datasetId: persistedDs?.datasetId,
        datasetSource: persistedDs?.source,
        datasetChecksum: persistedDs?.checksum,
        forceSynthetic,
      });

      runtime.strategyResearchState.experiments = [
        experiment,
        ...runtime.strategyResearchState.experiments.slice(0, 24),
      ];

      runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'STRATEGY_BACKTEST_RUN',
        details: `${strategyName} (${asset}, ${experiment.provenance.dataSource}): Sharpe ${experiment.metrics.sharpeRatio}, WF OOS Ratio ${experiment.walkForward.oosRetentionRatio}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        ...experiment,
      });
    }
  );

  app.get(
    '/api/strategy/experiments',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const summaries = runtime.strategyResearchState.experiments.map((exp) => ({
        experimentId: exp.experimentId,
        timestamp: exp.timestamp,
        strategyId: exp.strategyId,
        strategyName: exp.strategyName,
        strategyType: exp.strategyType,
        asset: exp.asset,
        provenance: exp.provenance,
        params: exp.params,
        metrics: exp.metrics,
        walkForward: exp.walkForward,
        monteCarlo: {
          p05ReturnPct: exp.monteCarlo.p05ReturnPct,
          p50ReturnPct: exp.monteCarlo.p50ReturnPct,
          p95ReturnPct: exp.monteCarlo.p95ReturnPct,
          ruinProbabilityPct: exp.monteCarlo.ruinProbabilityPct,
        },
        promotionReadiness: exp.promotionReadiness,
      }));

      return res.json({
        success: true,
        experiments: summaries,
      });
    }
  );

  app.post(
    '/api/strategy/sweep',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req, res) => {
      const body = req.body ?? {};
      const asset = typeof body.asset === 'string' ? body.asset : 'BTC/USD';
      const forceSynthetic = Boolean(body.forceSynthetic);
      const persistedDs = !forceSynthetic
        ? runtime.strategyResearchState.datasets[asset.toUpperCase()] ??
          runtime.strategyResearchState.datasets[asset]
        : undefined;

      const sweep = runParameterSensitivitySweep({
        strategyId: typeof body.strategyId === 'string' ? body.strategyId : undefined,
        strategyName: typeof body.strategyName === 'string' ? body.strategyName : 'Research Sweep',
        strategyType: (body.strategyType as Strategy['type']) || 'STAT_ARB',
        asset,
        lookbackDays: Number(body.lookbackDays ?? 90),
        stopLossBps: Number(body.stopLossBps ?? 45),
        takeProfitBps: Number(body.takeProfitBps ?? 90),
        maxLeverage: Number(body.maxLeverage ?? 2.0),
        kellyMultiplier: Number(body.kellyMultiplier ?? 0.35),
        feeBps: Number(body.feeBps ?? 3.5),
        slippageBps: Number(body.slippageBps ?? 2.0),
        historicalBars: persistedDs?.bars,
        datasetId: persistedDs?.datasetId,
        datasetSource: persistedDs?.source,
        datasetChecksum: persistedDs?.checksum,
        forceSynthetic,
      });

      return res.json({
        success: true,
        ...sweep,
      });
    }
  );

  app.get(
    '/api/portfolio/attribution',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const { positions } = runtime.syncPaperRiskToSystemState();
      for (const a of runtime.marketInfraState.assets.slice(0, 4)) {
        if (!runtime.arateSnapshotsBySymbol[a.symbol]) {
          computeLiveArateSnapshot(runtime, a.symbol, '15M');
        }
      }
      const attribution = computePerformanceAttribution({
        fills: runtime.paperTradingState.fills,
        positions,
        snapshotsBySymbol: runtime.arateSnapshotsBySymbol,
      });
      return res.json({
        success: true,
        attribution,
      });
    }
  );

  app.get(
    '/api/strategy/lanes/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const report = runtime.evaluateAndPersistDualLanes();
      return res.json({
        success: true,
        microConfig: runtime.dualLaneState.microConfig,
        microPositions: runtime.dualLaneState.microPositions,
        longTermStates: runtime.dualLaneState.longTermStates,
        cooldownsByKey: runtime.dualLaneState.cooldownsByKey,
        report,
      });
    }
  );

  app.post(
    '/api/strategy/lanes/evaluate',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};

      if (body.microConfig && typeof body.microConfig === 'object') {
        const mc = body.microConfig as Record<string, unknown>;
        if (typeof mc.minNetProfitQuote === 'number' && Number.isFinite(mc.minNetProfitQuote)) {
          runtime.dualLaneState.microConfig.minNetProfitQuote = Math.max(0.5, mc.minNetProfitQuote);
        }
        if (typeof mc.maxLossQuote === 'number' && Number.isFinite(mc.maxLossQuote)) {
          runtime.dualLaneState.microConfig.maxLossQuote = Math.max(1, mc.maxLossQuote);
        }
        if (typeof mc.maxHoldMs === 'number' && Number.isFinite(mc.maxHoldMs)) {
          runtime.dualLaneState.microConfig.maxHoldMs = Math.max(5_000, mc.maxHoldMs);
        }
        if (typeof mc.cooldownMs === 'number' && Number.isFinite(mc.cooldownMs)) {
          runtime.dualLaneState.microConfig.cooldownMs = Math.max(5_000, mc.cooldownMs);
        }
      }

      if (typeof body.rolloverUtcIso === 'string' && body.rolloverUtcIso.trim()) {
        runtime.dualLaneState.longTermStates = runtime.dualLaneState.longTermStates.map((lt) => {
          const cfg = runtime.dualLaneState.longTermConfigsByPositionId[lt.positionId] ?? {
            initialStopPrice: lt.activeStopPrice,
            trailDistancePrice: Math.max(0.005, lt.entryPrice * 0.025),
            lockBreakevenAtGainPrice: Math.max(0.006, lt.entryPrice * 0.03),
          };
          return applyDailyRolloverSwapCarry(lt, cfg, body.rolloverUtcIso).nextState;
        });
      }

      if (typeof body.toggleThesisPositionId === 'string') {
        runtime.dualLaneState.longTermStates = runtime.dualLaneState.longTermStates.map((lt) =>
          lt.positionId === body.toggleThesisPositionId
            ? { ...lt, thesisInvalidated: !lt.thesisInvalidated }
            : lt
        );
      }

      const markOverrides =
        body.markOverridesBySymbol && typeof body.markOverridesBySymbol === 'object'
          ? (body.markOverridesBySymbol as Record<string, number>)
          : undefined;

      const report = runtime.evaluateAndPersistDualLanes(markOverrides);

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'DUAL_LANE_STRATEGY_EVALUATED',
        details: `System A (${report.microDecisions.length} pos) & System B (${report.longTermUpdates.length} pos) · MarginUtil ${report.crossLaneRisk.marginUtilizationPct}% · ${report.crossLaneRisk.riskGuardianReason}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        microConfig: runtime.dualLaneState.microConfig,
        microPositions: runtime.dualLaneState.microPositions,
        longTermStates: runtime.dualLaneState.longTermStates,
        cooldownsByKey: runtime.dualLaneState.cooldownsByKey,
        report,
        auditRecord,
      });
    }
  );

  app.get(
    '/api/strategy/forensic-audit',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const latest =
        runtime.forensicAuditReports[0] ?? runtime.runAndPersistForensicAudit();
      return res.json({
        success: true,
        latest,
        historyCount: runtime.forensicAuditReports.length,
        history: runtime.forensicAuditReports.slice(0, 10),
      });
    }
  );

  app.post(
    '/api/strategy/forensic-audit/run',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const latest = runtime.runAndPersistForensicAudit();
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'FORENSIC_15_SCENARIO_AUDIT_RUN',
        details: `${latest.suiteVersion}: ${latest.passedCount}/${latest.totalScenarios} passed · Defects closed: ${latest.defectRegister.filter((d) => d.status === 'CLOSED').length}/${latest.defectRegister.length}`,
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        latest,
        historyCount: runtime.forensicAuditReports.length,
        auditRecord,
      });
    }
  );

  app.get(
    '/api/analytical/pnl-forensics',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const lookbackDaysRaw = Number(req.query.lookbackDays);
      const lookbackDays =
        Number.isFinite(lookbackDaysRaw) && lookbackDaysRaw >= 1 && lookbackDaysRaw <= 30
          ? Math.round(lookbackDaysRaw)
          : 7;
      const portfolio = runtime.getPaperPortfolioPayload();
      const closedCount = runtime.paperTradingState.fills.filter(
        (f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6
      ).length;
      const report = generatePidcpForensicReport({
        lookbackDays,
        fills: runtime.paperTradingState.fills,
        orders: runtime.paperTradingState.workingOrders,
        positions: portfolio.positions,
        portfolioSnapshot: portfolio.snapshot,
        riskLimits: portfolio.limits,
        riskRejections: runtime.riskRejectionHistory,
        qualityEvents: runtime.marketInfraState.qualityEvents,
        assets: runtime.marketInfraState.assets,
        arateSnapshotsBySymbol: runtime.arateSnapshotsBySymbol,
        calibrationSampleCount: closedCount,
        dailyBaselineEquityUsd: runtime.paperTradingState.dailyBaselineEquityUsd,
        dailyBaselineDateUtc: runtime.paperTradingState.dailyBaselineDateUtc,
        minTargetUsdPerMinute: runtime.masterScreenConfig.minTargetUsdPerMinute,
      });
      return res.json({
        success: true,
        report,
      });
    }
  );

  app.post(
    '/api/analytical/pnl-forensics/run',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const lookbackDaysRaw = Number(body.lookbackDays);
      const lookbackDays =
        Number.isFinite(lookbackDaysRaw) && lookbackDaysRaw >= 1 && lookbackDaysRaw <= 30
          ? Math.round(lookbackDaysRaw)
          : 7;
      const portfolio = runtime.getPaperPortfolioPayload();
      const closedCount = runtime.paperTradingState.fills.filter(
        (f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6
      ).length;
      const report = generatePidcpForensicReport({
        lookbackDays,
        fills: runtime.paperTradingState.fills,
        orders: runtime.paperTradingState.workingOrders,
        positions: portfolio.positions,
        portfolioSnapshot: portfolio.snapshot,
        riskLimits: portfolio.limits,
        riskRejections: runtime.riskRejectionHistory,
        qualityEvents: runtime.marketInfraState.qualityEvents,
        assets: runtime.marketInfraState.assets,
        arateSnapshotsBySymbol: runtime.arateSnapshotsBySymbol,
        calibrationSampleCount: closedCount,
        dailyBaselineEquityUsd: runtime.paperTradingState.dailyBaselineEquityUsd,
        dailyBaselineDateUtc: runtime.paperTradingState.dailyBaselineDateUtc,
        minTargetUsdPerMinute: runtime.masterScreenConfig.minTargetUsdPerMinute,
      });
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PIDCP_7D_PNL_FORENSICS_RUN',
        details: `${report.reportId}: ${report.activeFailureModesCount}/16 active failure modes (${report.totalFailureInstances} instances) · Net7D $${report.reconciliation.netRealizedPnlUsd}`,
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        report,
        auditRecord,
      });
    }
  );

  // Shadow-Only Probabilistic DNA Evolution Lab (zero live strategy mutation or order authority)
  app.get('/api/strategy/evolution', (_req, res) => {
    const payload = getDnaEvolutionLabState(runtime);
    return res.json({
      success: true,
      ...payload,
    });
  });

  app.post(
    '/api/strategy/evolution/step',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = stepDnaEvolutionLab(runtime, {
        steps: typeof body.steps === 'number' ? body.steps : 1,
        asset: typeof body.asset === 'string' ? body.asset : undefined,
        strategyType: typeof body.strategyType === 'string' ? (body.strategyType as Strategy['type']) : undefined,
        populationSize: typeof body.populationSize === 'number' ? body.populationSize : undefined,
        mutationRate: typeof body.mutationRate === 'number' ? body.mutationRate : undefined,
        dsrMinThreshold: typeof body.dsrMinThreshold === 'number' ? body.dsrMinThreshold : undefined,
        pboMaxThreshold: typeof body.pboMaxThreshold === 'number' ? body.pboMaxThreshold : undefined,
        seed: typeof body.seed === 'number' ? body.seed : undefined,
        resetIfConfigChanged: Boolean(body.resetIfConfigChanged),
      });

      const latestGen = result.state.generations[result.state.generations.length - 1];
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'DNA_EVOLUTION_SHADOW_STEP',
        details: `SHADOW_ONLY Gen ${latestGen.generation} (${result.state.config.asset} ${result.state.config.strategyType}): K=${result.state.cumulativeTrialsK}, SR*₀=${latestGen.srStar0Benchmark.toFixed(3)}, Best DSR ${(latestGen.bestDsr * 100).toFixed(1)}%, PBO ${(latestGen.bestPbo * 100).toFixed(1)}%, Passed ${latestGen.passedCount}/${latestGen.populationSize}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        shadowOnlyLocked: true,
        liveTradingLocked: true,
        ...result,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/strategy/evolution/reset',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      resetDnaEvolutionLab(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'DNA_EVOLUTION_SHADOW_RESET',
        details: 'Reset shadow-only Probabilistic DNA Evolution Lab to generation 0.',
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        shadowOnlyLocked: true,
        auditRecord,
      });
    }
  );
}
