import express from 'express';
import {
  classifyWickVsBodyAcceptance,
  computeDealingRangeQuadrants,
  computeFrictionCalibration,
  evaluateFvgConsequentEncroachment,
  evaluateThreeBinaryGates,
  gradeProcessAdherence,
} from '../../domain/executionStructureFramework.ts';
import {
  type MaVariant,
  type QrlExperimentLifecycleStatus,
  type QrlExperimentRecord,
  type QrlMultiYearDataOrigin,
  type QrlOhlcvBar,
  TEN_STAGE_ORDER,
  type TenStageEvidenceSnapshot,
  type TenStageResearchPhase,
  buildMultiYearMacroStudySeries,
  buildSyntheticXauUsd5mSeries,
  createTenStageLifecycleRecord,
  evaluateMovingAverageResearch,
  evaluateMultiYearEventPredictionEngine,
  evaluateStrategyDegradation,
  runXauUsdNyBreakoutHypothesis,
  simulateHedgingBasketModels,
  transitionQrlExperimentStatus,
  transitionTenStageLifecycle,
} from '../../domain/qrlResearchEngine.ts';
import {
  fetchPublicHistoricalCandles,
  saveHistoricalDatasets,
  summarizeHistoricalDatasets,
} from '../../lib/historicalDataStore.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

const ALLOWED_MA_VARIANTS: MaVariant[] = ['SMA', 'EMA', 'WMA', 'HMA'];
const ALLOWED_QRL_STATUSES: QrlExperimentLifecycleStatus[] = [
  'PROPOSED',
  'RESEARCHING',
  'BACKTESTED',
  'VALIDATING',
  'OUT_OF_SAMPLE_TESTED',
  'FORWARD_TESTING',
  'APPROVED_FOR_SIMULATION',
  'REJECTED',
  'ARCHIVED',
];

function resolveBarsForQrl(
  runtime: AtlasRuntime,
  symbol: string,
  timeframe: string,
  days = 14,
  seed = 20261127
): {
  bars: QrlOhlcvBar[];
  dataOrigin: 'REAL_HISTORICAL_DATASET' | 'SYNTHETIC_CONTROL_BENCHMARK';
  source: string;
  datasetId: string;
  timeframeLabel: string;
  timeframeDurationMs: number;
} {
  const norm = symbol.trim().toUpperCase();
  const lookupKey = norm === 'XAUUSD' ? 'GOLD' : norm;
  const persisted =
    runtime.strategyResearchState.datasets[norm] ??
    runtime.strategyResearchState.datasets[lookupKey];

  // Use real historical dataset when 1D or when caller didn't force 5M intraday bars
  if (
    persisted &&
    persisted.bars.length >= 60 &&
    timeframe.toUpperCase() !== '5M'
  ) {
    return {
      bars: persisted.bars.map((b) => ({
        timestampMs: b.timestampMs,
        timeframeDurationMs: 86_400_000,
        dateUtc: new Date(b.timestampMs).toISOString(),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      })),
      dataOrigin: 'REAL_HISTORICAL_DATASET',
      source: persisted.source,
      datasetId: persisted.datasetId,
      timeframeLabel: '1D',
      timeframeDurationMs: 86_400_000,
    };
  }

  const assetMatch = runtime.marketInfraState.assets.find(
    (a) => a.symbol.toUpperCase() === norm || a.symbol.toUpperCase() === lookupKey
  );
  const basePrice = assetMatch?.price ?? 2645.0;
  const bars = buildSyntheticXauUsd5mSeries({
    days,
    seed,
    basePrice,
  });

  return {
    bars,
    dataOrigin: 'SYNTHETIC_CONTROL_BENCHMARK',
    source: 'SYNTHETIC_5M_CONTROL_GENERATOR',
    datasetId: `SYN-${norm.replace(/[^A-Z0-9]/g, '')}-5M-${days}D-${seed}`,
    timeframeLabel: '5M',
    timeframeDurationMs: 300_000,
  };
}

export function registerQrlRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/qrl/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        liveTradingEnabled: false,
        datasets: summarizeHistoricalDatasets(runtime.strategyResearchState.datasets),
        maReports: runtime.qrlMaReports.slice(0, 10),
        hedgingSuites: runtime.qrlHedgingSuites.slice(0, 10),
        nyBreakoutReports: runtime.qrlNyBreakoutReports.slice(0, 10),
        historicalForecasts: runtime.qrlHistoricalForecasts.slice(0, 10),
        experiments: runtime.qrlExperiments.slice(0, 40),
        tenStageLifecycles: runtime.qrlTenStageRecords.slice(0, 40),
      });
    }
  );

  app.post(
    '/api/qrl/ma-research',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim().toUpperCase()
          : 'XAUUSD';
      const timeframe =
        typeof body.timeframe === 'string' && body.timeframe.trim()
          ? body.timeframe.trim().toUpperCase()
          : '5M';
      const maVariant: MaVariant = ALLOWED_MA_VARIANTS.includes(body.maVariant as MaVariant)
        ? (body.maVariant as MaVariant)
        : 'SMA';
      const fastPeriod = Math.max(2, Math.min(200, Math.floor(Number(body.fastPeriod ?? 44))));
      const slowPeriod = Math.max(
        fastPeriod + 1,
        Math.min(600, Math.floor(Number(body.slowPeriod ?? 332)))
      );
      const days = Math.max(7, Math.min(35, Math.floor(Number(body.days ?? 14))));
      const lotSize = Math.max(0.01, Math.min(5, Number(body.lotSize ?? 0.25)));
      const initialCapitalUsd = Math.max(
        1000,
        Math.min(10_000_000, Number(body.initialCapitalUsd ?? 100_000))
      );
      const numRandomSimulations = Math.max(
        100,
        Math.min(10_000, Math.floor(Number(body.numRandomSimulations ?? 10_000)))
      );
      const seed = Number.isFinite(Number(body.seed)) ? Math.floor(Number(body.seed)) : 4201;

      const dataset = resolveBarsForQrl(runtime, symbol, timeframe, days, seed);
      const report = evaluateMovingAverageResearch({
        symbol,
        timeframeLabel: dataset.timeframeLabel,
        timeframeDurationMs: dataset.timeframeDurationMs,
        bars: dataset.bars,
        dataOrigin: dataset.dataOrigin,
        source: dataset.source,
        datasetId: dataset.datasetId,
        fastPeriod,
        slowPeriod,
        maVariant,
        initialCapitalUsd,
        lotSize,
        numRandomSimulations,
        seed,
      });

      runtime.qrlMaReports.unshift(report);
      if (runtime.qrlMaReports.length > 20) runtime.qrlMaReports.length = 20;

      const nowUtc = new Date().toISOString();
      const expRecord: QrlExperimentRecord = {
        experimentId: report.reportId,
        title: `${symbol} ${maVariant}(${fastPeriod}/${slowPeriod}) · ${dataset.timeframeLabel}`,
        hypothesis: `Causal ${maVariant}(${fastPeriod}) vs ${maVariant}(${slowPeriod}) trend crossover vs ${numRandomSimulations.toLocaleString()} random-direction baseline`,
        symbol,
        timeframe: dataset.timeframeLabel,
        category: 'MA_RESEARCH',
        status: report.randomizedBenchmark.beatsRandomAtAlpha05 ? 'VALIDATING' : 'BACKTESTED',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        evidenceSummary: {
          netProfitUsd: report.metrics.netProfitUsd,
          sharpeRatio: report.metrics.sharpeRatio,
          profitFactor: report.metrics.profitFactor,
          maxDrawdownPct: report.metrics.maxDrawdownPct,
          empiricalPValue: report.randomizedBenchmark.empiricalPValueNetProfit,
          profitabilityFlippedAfterCosts: report.costWaterfall.profitabilityFlippedNegative,
          sampleTrades: report.metrics.totalTrades,
        },
        transitionHistory: [
          {
            fromStatus: null,
            toStatus: report.randomizedBenchmark.beatsRandomAtAlpha05 ? 'VALIDATING' : 'BACKTESTED',
            actor: `${principal.role} (${principal.email})`,
            reason: `Executed ${numRandomSimulations.toLocaleString()}-run randomized benchmark (p=${report.randomizedBenchmark.empiricalPValueNetProfit}).`,
            timestampUtc: nowUtc,
          },
        ],
        autoPromotionBlocked: true,
      };
      runtime.qrlExperiments.unshift(expRecord);
      if (runtime.qrlExperiments.length > 60) runtime.qrlExperiments.length = 60;

      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_MA_RESEARCH_EXECUTED',
        details: `${report.reportId} ${symbol} ${maVariant}(${fastPeriod}/${slowPeriod}): Net $${report.metrics.netProfitUsd}, p=${report.randomizedBenchmark.empiricalPValueNetProfit}, CostDrag=$${report.costWaterfall.totalCostDragUsd}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        report,
        experiment: expRecord,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/qrl/hedging-sim',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim().toUpperCase()
          : 'XAUUSD';
      const baseLotSize = Math.max(0.01, Math.min(0.5, Number(body.baseLotSize ?? 0.1)));
      const maxPositionsPerBasket = Math.max(
        1,
        Math.min(5, Math.floor(Number(body.maxPositionsPerBasket ?? 4)))
      );
      const maxGrossExposureLots = Math.max(
        baseLotSize,
        Math.min(2.0, Number(body.maxGrossExposureLots ?? 0.6))
      );
      const initialCapitalUsd = Math.max(
        5000,
        Math.min(10_000_000, Number(body.initialCapitalUsd ?? 100_000))
      );

      const dataset = resolveBarsForQrl(runtime, symbol, '5M', 14, 20261127);
      const suite = simulateHedgingBasketModels({
        symbol,
        bars: dataset.bars,
        initialCapitalUsd,
        baseLotSize,
        maxPositionsPerBasket,
        maxGrossExposureLots,
        basketStopLossUsd: initialCapitalUsd * 0.04,
      });

      runtime.qrlHedgingSuites.unshift(suite);
      if (runtime.qrlHedgingSuites.length > 20) runtime.qrlHedgingSuites.length = 20;
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_HEDGING_MODELS_AF_SIMULATED',
        details: `${suite.suiteId} ${symbol}: Models A-F bounded stress evaluated · Recommended baseline=${suite.recommendedResearchBaseline}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        suite,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/qrl/ny-breakout',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim().toUpperCase()
          : 'XAUUSD';
      const bracketOffsetPct = Math.max(
        0.02,
        Math.min(1.0, Number(body.bracketOffsetPct ?? 0.1))
      );
      const days = Math.max(7, Math.min(35, Math.floor(Number(body.days ?? 14))));
      const lotSize = Math.max(0.01, Math.min(5, Number(body.lotSize ?? 0.25)));

      const dataset = resolveBarsForQrl(runtime, symbol, '5M', days, 20261127);
      const report = runXauUsdNyBreakoutHypothesis({
        bars: dataset.bars,
        symbol,
        bracketOffsetPct,
        lotSize,
      });

      runtime.qrlNyBreakoutReports.unshift(report);
      if (runtime.qrlNyBreakoutReports.length > 20) runtime.qrlNyBreakoutReports.length = 20;

      const nowUtc = new Date().toISOString();
      const expRecord: QrlExperimentRecord = {
        experimentId: report.reportId,
        title: `${symbol} 08:20 NY Breakout (±${bracketOffsetPct}%)`,
        hypothesis: `Pre-frozen 08:20 NY reference ±${bracketOffsetPct}% stop bracket with forced 13:30 NY exit & news/spread stress cohorts`,
        symbol,
        timeframe: '5M',
        category: 'NY_BREAKOUT',
        status: 'BACKTESTED',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        evidenceSummary: {
          netProfitUsd: report.overallMetrics.netProfitUsd,
          sharpeRatio: report.overallMetrics.sharpeRatio,
          profitFactor: report.overallMetrics.profitFactor,
          maxDrawdownPct: report.overallMetrics.maxDrawdownPct,
          empiricalPValue: null,
          profitabilityFlippedAfterCosts: report.costWaterfall.profitabilityFlippedNegative,
          sampleTrades: report.overallMetrics.totalTrades,
        },
        transitionHistory: [
          {
            fromStatus: null,
            toStatus: 'BACKTESTED',
            actor: `${principal.role} (${principal.email})`,
            reason: `NY 08:20 Breakout evaluated across ${report.sessionsAnalyzed} sessions.`,
            timestampUtc: nowUtc,
          },
        ],
        autoPromotionBlocked: true,
      };
      runtime.qrlExperiments.unshift(expRecord);
      if (runtime.qrlExperiments.length > 60) runtime.qrlExperiments.length = 60;
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_NY_BREAKOUT_EXECUTED',
        details: `${report.reportId} ${symbol} 08:20 NY ±${bracketOffsetPct}%: Sessions=${report.sessionsAnalyzed}, Net=$${report.overallMetrics.netProfitUsd} (UGX ${report.overallMetrics.netProfitUgx.toLocaleString()})`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        report,
        experiment: expRecord,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/qrl/registry/transition',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const experimentId = typeof body.experimentId === 'string' ? body.experimentId.trim() : '';
      const toStatus = body.toStatus as QrlExperimentLifecycleStatus;
      const reason = typeof body.reason === 'string' ? body.reason : '';

      if (!experimentId || !ALLOWED_QRL_STATUSES.includes(toStatus)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_QRL_TRANSITION_REQUEST',
          reason: 'Valid experimentId and target QRL lifecycle status are required.',
        });
      }

      const idx = runtime.qrlExperiments.findIndex((e) => e.experimentId === experimentId);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          error: 'EXPERIMENT_NOT_FOUND',
          reason: `Experiment ${experimentId} not found in QRL Registry.`,
        });
      }

      const outcome = transitionQrlExperimentStatus({
        record: runtime.qrlExperiments[idx],
        toStatus,
        actor: `${principal.role} (${principal.email})`,
        reason,
      });

      if (!outcome.ok) {
        return res.status(400).json({
          success: false,
          error: 'TRANSITION_REJECTED',
          reason: outcome.reason,
        });
      }

      runtime.qrlExperiments[idx] = outcome.record;
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_EXPERIMENT_STATUS_TRANSITION',
        details: `${experimentId} -> ${toStatus}: ${reason || 'Manual research review'}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        experiment: outcome.record,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/qrl/pretrade-check',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = req.body ?? {};
      const side = body.side === 'SELL' ? 'SELL' : 'BUY';
      const entryPrice = Math.max(0.0001, Number(body.entryPrice ?? 2645));
      const stopLossPrice = Math.max(0.0001, Number(body.stopLossPrice ?? (side === 'BUY' ? 2635 : 2655)));
      const takeProfitPrice = Math.max(
        0.0001,
        Number(body.takeProfitPrice ?? (side === 'BUY' ? 2670 : 2620))
      );
      const quantityUnits = Math.max(0.01, Number(body.quantityUnits ?? 25));
      const spreadPrice = Math.max(0, Number(body.spreadPrice ?? 0.3));
      const commissionRoundTripUsd = Math.max(0, Number(body.commissionRoundTripUsd ?? 1.75));
      const expectedHoldNights = Math.max(0, Math.floor(Number(body.expectedHoldNights ?? 0)));
      const swingLow = Number(body.swingLow ?? Math.min(entryPrice, stopLossPrice) * 0.995);
      const swingHigh = Number(body.swingHigh ?? Math.max(entryPrice, takeProfitPrice) * 1.005);

      const friction = computeFrictionCalibration({
        entryPrice,
        stopLossPrice,
        takeProfitPrice,
        side,
        quantityUnits,
        spreadPrice,
        commissionRoundTripUsd,
        expectedHoldNights,
        dailySwapUsdPerNight: Number(body.dailySwapUsdPerNight ?? 4.5),
        includesWednesdayRollover: Boolean(body.includesWednesdayRollover),
        estimatedWinRate: Number(body.estimatedWinRate ?? 0.45),
      });

      const dealingRange = computeDealingRangeQuadrants({
        swingLow,
        swingHigh,
        currentPrice: entryPrice,
      });

      const gates = evaluateThreeBinaryGates({
        side,
        entryPrice,
        stopLossPrice,
        takeProfitPrice,
        hasStructuralThesis: body.hasStructuralThesis !== false,
        opposingLiquidityTargetPrice:
          body.opposingLiquidityTargetPrice !== undefined
            ? Number(body.opposingLiquidityTargetPrice)
            : takeProfitPrice,
        entryType:
          body.entryType === 'BLIND_ZONE_TOUCH_LIMIT'
            ? 'BLIND_ZONE_TOUCH_LIMIT'
            : 'CONFIRMATION_LTF',
        hasLtfShiftOrBodyConfirmation: body.hasLtfShiftOrBodyConfirmation !== false,
        hasObjectiveInvalidationBoundary: body.hasObjectiveInvalidationBoundary !== false,
        widenStopAttempted: Boolean(body.widenStopAttempted),
      });

      const fvgLow = Number(body.fvgLow ?? entryPrice * 0.9985);
      const fvgHigh = Number(body.fvgHigh ?? entryPrice * 1.0015);
      const sampleCandles = [
        {
          time: new Date().toISOString(),
          open: entryPrice,
          high: entryPrice * 1.001,
          low: entryPrice * 0.999,
          close: entryPrice,
          volume: 100,
        },
      ];
      const ceAssessment = evaluateFvgConsequentEncroachment({
        direction: side === 'BUY' ? 'BULLISH' : 'BEARISH',
        zoneLow: fvgLow,
        zoneHigh: fvgHigh,
        candles: sampleCandles,
      });
      const wickClassification = classifyWickVsBodyAcceptance({
        levelPrice: side === 'BUY' ? swingLow : swingHigh,
        direction: side === 'BUY' ? 'BELOW_SUPPORT' : 'ABOVE_RESISTANCE',
        candles: sampleCandles,
      });

      const processGrade = gradeProcessAdherence({
        gates,
        dealingRange,
        ceAssessment,
        friction,
        side,
      });

      return res.json({
        success: true,
        gates,
        dealingRange,
        ceAssessment,
        wickClassification,
        friction,
        processGrade,
      });
    }
  );

  app.post(
    '/api/qrl/historical-forecast',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const symbol =
        typeof body.symbol === 'string' && body.symbol.trim()
          ? body.symbol.trim().toUpperCase()
          : 'XAUUSD';
      const fromDate =
        typeof body.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.fromDate.trim())
          ? body.fromDate.trim()
          : '2006-01-01';
      const syncRemote = body.syncRemote === true;
      const lookupKey = symbol === 'XAUUSD' ? 'GOLD' : symbol;

      let persisted =
        runtime.strategyResearchState.datasets[symbol] ??
        runtime.strategyResearchState.datasets[lookupKey];

      const needsMultiYearSync =
        syncRemote ||
        !persisted ||
        persisted.bars.length < 252 ||
        Number(persisted.startDate?.slice(0, 4)) > 2006;

      if (needsMultiYearSync && body.preferOfflineCalibration !== true) {
        const fetched = await fetchPublicHistoricalCandles(symbol, { fromDate });
        if (fetched && fetched.bars.length >= 120) {
          runtime.strategyResearchState.datasets[fetched.symbol] = fetched;
          saveHistoricalDatasets(runtime.strategyResearchState.datasets, runtime.historicalDatasetsFilePath);
          persisted = fetched;
        }
      }

      let bars: QrlOhlcvBar[];
      let dataOrigin: QrlMultiYearDataOrigin;
      let source: string;
      let datasetId: string;

      if (
        persisted &&
        persisted.bars.length >= 252 &&
        (body.preferOfflineCalibration !== true || Number(persisted.startDate?.slice(0, 4)) <= 2006)
      ) {
        bars = persisted.bars.map((b) => ({
          timestampMs: b.timestampMs,
          timeframeDurationMs: 86_400_000,
          dateUtc: new Date(b.timestampMs).toISOString(),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        }));
        dataOrigin = 'REAL_HISTORICAL_DATASET';
        source = persisted.source;
        datasetId = persisted.datasetId;
      } else {
        const startYear = Math.max(2006, Number(fromDate.slice(0, 4)) || 2006);
        bars = buildMultiYearMacroStudySeries({
          symbol,
          startYear,
          seed: Number.isFinite(Number(body.seed)) ? Math.floor(Number(body.seed)) : 20060102,
        });
        dataOrigin = 'SYNTHETIC_2006_PRESENT_REGIME_CALIBRATION';
        source = 'MACRO_EPOCH_CALIBRATED_DAILY_SERIES_2006_PRESENT';
        datasetId = `CAL-${symbol.replace(/[^A-Z0-9]/g, '')}-${startYear}-PRESENT`;
      }

      const report = evaluateMultiYearEventPredictionEngine({
        symbol,
        bars,
        dataOrigin,
        source,
        datasetId,
      });

      runtime.qrlHistoricalForecasts.unshift(report);
      if (runtime.qrlHistoricalForecasts.length > 20) {
        runtime.qrlHistoricalForecasts.length = 20;
      }

      const monthForecast = report.horizonForecasts[1];
      const nowUtc = new Date().toISOString();
      const expRecord: QrlExperimentRecord = {
        experimentId: report.reportId,
        title: `${symbol} 2006–Date Event Forecast (${report.yearsStudiedCount} yrs · ${report.spanStartDate}→${report.spanEndDate})`,
        hypothesis: `Causal Markov + k-NN Historical Analog Forecast across ${report.totalClosedBarsStudied.toLocaleString()} daily bars from ${report.spanStartDate} (${report.dataOrigin})`,
        symbol,
        timeframe: '1D',
        category: 'HISTORICAL_EVENT_FORECAST',
        status:
          report.walkForwardValidation.calibrationStatus === 'CALIBRATED_EMPIRICAL'
            ? 'VALIDATING'
            : 'BACKTESTED',
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        evidenceSummary: {
          netProfitUsd: Number((monthForecast.expectedValuePct * 100).toFixed(2)),
          sharpeRatio:
            report.annualStudyLedger[report.annualStudyLedger.length - 1]?.sharpeRatio ?? 0,
          profitFactor: Number(
            (monthForecast.upwardProbabilityPct / Math.max(1, 100 - monthForecast.upwardProbabilityPct)).toFixed(2)
          ),
          maxDrawdownPct: Math.max(
            ...report.annualStudyLedger.map((y) => y.maxDrawdownPct),
            0
          ),
          empiricalPValue: report.walkForwardValidation.brierScoreDirection21d,
          profitabilityFlippedAfterCosts: false,
          sampleTrades: report.walkForwardValidation.oosSamplesEvaluated,
        },
        transitionHistory: [
          {
            fromStatus: null,
            toStatus:
              report.walkForwardValidation.calibrationStatus === 'CALIBRATED_EMPIRICAL'
                ? 'VALIDATING'
                : 'BACKTESTED',
            actor: `${principal.role} (${principal.email})`,
            reason: `Evaluated ${report.yearsStudiedCount} years (${report.spanStartDate}..${report.spanEndDate}), OOS Brier=${report.walkForwardValidation.brierScoreDirection21d ?? 'N/A'}.`,
            timestampUtc: nowUtc,
          },
        ],
        autoPromotionBlocked: true,
      };

      runtime.qrlExperiments.unshift(expRecord);
      if (runtime.qrlExperiments.length > 60) runtime.qrlExperiments.length = 60;

      runtime.recordEventAndOutbox(
        'ValidationExperimentCompleted',
        'QRL_HISTORICAL_FORECAST',
        report.reportId,
        {
          experimentId: report.reportId,
          verdict: report.predictedEventOutlook.primaryDirectionalBias,
          symbol,
          yearsStudiedCount: report.yearsStudiedCount,
          spanStartDate: report.spanStartDate,
          spanEndDate: report.spanEndDate,
          upwardProb21dPct: monthForecast.upwardProbabilityPct,
          tailDrawdown5PctProb21d: monthForecast.tailDrawdownEvent5PctProb,
          brierScoreDirection21d: report.walkForwardValidation.brierScoreDirection21d,
        },
        {
          sourceModule: 'QUANT_ANALYTICS',
          producerComponent: 'QrlMultiYearEventPredictionEngine',
          canonicalSymbol: symbol,
          datasetManifestId: report.datasetId,
        }
      );

      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_2006_EVENT_FORECAST_EXECUTED',
        details: `${report.reportId} ${symbol} (${report.spanStartDate}→${report.spanEndDate}, ${report.yearsStudiedCount} yrs, ${report.dataOrigin}): 21D Up=${monthForecast.upwardProbabilityPct}%, TailDD5%=${monthForecast.tailDrawdownEvent5PctProb}%, Brier=${report.walkForwardValidation.brierScoreDirection21d ?? 'N/A'}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        report,
        experiment: expRecord,
        auditRecord,
        datasets: summarizeHistoricalDatasets(runtime.strategyResearchState.datasets),
      });
    })
  );

  // Prompt 4: 10-Stage Controlled Strategy Research & Learning Lifecycle API
  app.get(
    '/api/qrl/research-lifecycle',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        stagesOrder: TEN_STAGE_ORDER,
        liveTradingAuthority: false,
        records: runtime.qrlTenStageRecords.slice(0, 80),
        serverTime: new Date().toISOString(),
      });
    }
  );

  app.post(
    '/api/qrl/research-lifecycle',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const strategyName = typeof body.strategyName === 'string' ? body.strategyName.trim() : '';
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const patternObservationId =
        typeof body.patternObservationId === 'string' ? body.patternObservationId.trim() : '';

      if (!strategyName || !symbol || !patternObservationId) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_LIFECYCLE_CREATE_REQUEST',
          reason: 'strategyName, symbol, and patternObservationId are required.',
        });
      }

      const proposedBy: 'HUMAN' | 'AI_ADVISOR' =
        body.proposedBy === 'AI_ADVISOR' ? 'AI_ADVISOR' : 'HUMAN';
      const cumulativeTrials =
        Number.isFinite(Number(body.cumulativeTrials)) && Number(body.cumulativeTrials) >= 1
          ? Math.floor(Number(body.cumulativeTrials))
          : 1;

      const record = createTenStageLifecycleRecord({
        strategyName,
        symbol,
        proposedBy,
        patternObservationId,
        actor: `${principal.role} (${principal.email})`,
        cumulativeTrials,
      });

      runtime.qrlTenStageRecords.unshift(record);
      if (runtime.qrlTenStageRecords.length > 80) runtime.qrlTenStageRecords.length = 80;
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'QRL_TEN_STAGE_CREATED',
        details: `${record.lifecycleId} ${record.strategyName} (${record.symbol}) initialized at Stage 1 (${record.currentStage})`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.status(201).json({
        success: true,
        lifecycle: record,
        auditRecord,
      });
    }
  );

  app.post(
    '/api/qrl/research-lifecycle/:lifecycleId/transition',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const lifecycleId = req.params.lifecycleId;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const toStage = typeof body.toStage === 'string' ? (body.toStage.trim() as TenStageResearchPhase) : null;

      if (!toStage || !TEN_STAGE_ORDER.includes(toStage)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_TEN_STAGE_TARGET',
          reason: `toStage must be one of: ${TEN_STAGE_ORDER.join(', ')}`,
        });
      }

      const idx = runtime.qrlTenStageRecords.findIndex((r) => r.lifecycleId === lifecycleId);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          error: 'LIFECYCLE_RECORD_NOT_FOUND',
          reason: `10-stage lifecycle record '${lifecycleId}' not found.`,
        });
      }

      const isAutonomousSyntheticCaller =
        principal.uid.startsWith('sys:') ||
        principal.email.endsWith('@atlas.autonomous') ||
        req.headers['x-atlas-autonomous-actor'] !== undefined ||
        body.requestOrigin === 'AUTONOMOUS_AGENT' ||
        body.requestOrigin === 'AI_ADVISOR';

      const requestedActorType =
        body.actorType === 'AI_ADVISOR'
          ? 'AI_ADVISOR'
          : body.actorType === 'SYSTEM_MONITOR'
          ? 'SYSTEM_MONITOR'
          : 'HUMAN';

      const effectiveActorType: 'HUMAN' | 'SYSTEM_MONITOR' | 'AI_ADVISOR' =
        isAutonomousSyntheticCaller ? 'AI_ADVISOR' : requestedActorType;

      if (toStage === 'SHADOW_EVALUATION' && isAutonomousSyntheticCaller) {
        return res.status(403).json({
          success: false,
          code: 'AI_GOVERNANCE_PROMOTION_FORBIDDEN',
          error: 'Autonomous or AI advisor callers cannot approve Shadow Evaluation promotion.',
        });
      }

      const rawEvidence =
        typeof body.evidenceUpdates === 'object' && body.evidenceUpdates !== null
          ? (body.evidenceUpdates as Partial<TenStageEvidenceSnapshot>)
          : {};

      const evidenceUpdates: Partial<TenStageEvidenceSnapshot> = {
        ...rawEvidence,
        ...(toStage === 'SHADOW_EVALUATION' && rawEvidence.humanApprovedForShadow === true
          ? { humanApproverId: principal.uid }
          : {}),
      };

      const outcome = transitionTenStageLifecycle({
        record: runtime.qrlTenStageRecords[idx],
        toStage,
        actor: `${principal.role} (${principal.email})`,
        actorType: effectiveActorType,
        reason: typeof body.reason === 'string' ? body.reason : '',
        evidenceUpdates,
      });

      if (!outcome.ok) {
        const statusCode =
          outcome.code === 'AI_GOVERNANCE_PROMOTION_FORBIDDEN' ||
          outcome.code === 'HUMAN_APPROVAL_REQUIRED'
            ? 403
            : 400;
        return res.status(statusCode).json({
          success: false,
          code: outcome.code,
          error: outcome.reason,
        });
      }

      let updatedRecord = outcome.record;
      let degradationAssessment: ReturnType<typeof evaluateStrategyDegradation> | null = null;
      if (
        Number.isFinite(Number(body.psi)) &&
        Number.isFinite(Number(body.rollingSharpe)) &&
        Number.isFinite(Number(body.drawdownPct))
      ) {
        degradationAssessment = evaluateStrategyDegradation({
          record: updatedRecord,
          psi: Number(body.psi),
          rollingSharpe: Number(body.rollingSharpe),
          drawdownPct: Number(body.drawdownPct),
        });
        if (
          degradationAssessment.degraded &&
          updatedRecord.currentStage === 'PERFORMANCE_DEGRADATION_DETECTION'
        ) {
          const retired = transitionTenStageLifecycle({
            record: updatedRecord,
            toStage: 'SUSPENDED_RETIRED',
            actor: 'SYSTEM_MONITOR',
            actorType: 'SYSTEM_MONITOR',
            reason: `Auto-retired by degradation detector: ${degradationAssessment.triggers.join(', ')}`,
            evidenceUpdates: {
              liveShadowPsi: Number(body.psi),
              rollingShadowSharpe: Number(body.rollingSharpe),
              degradationReason: degradationAssessment.triggers.join('; '),
            },
          });
          if (retired.ok) {
            updatedRecord = retired.record;
          }
        }
      }

      runtime.qrlTenStageRecords[idx] = updatedRecord;
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: `QRL_TEN_STAGE_${updatedRecord.currentStage}`,
        details: `${lifecycleId} -> Stage ${updatedRecord.stageNumber} (${updatedRecord.currentStage})`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        lifecycle: updatedRecord,
        degradationAssessment,
        auditRecord,
      });
    }
  );
}
