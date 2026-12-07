import { describe, expect, it } from 'vitest';
import {
  QRL_USD_TO_UGX_RATE,
  auditMarketDataQuality,
  buildMultiYearMacroStudySeries,
  buildSyntheticXauUsd5mSeries,
  computeMovingAverageSeries,
  evaluateMovingAverageResearch,
  evaluateMultiYearEventPredictionEngine,
  nyClockToUtcAndEat,
  runXauUsdNyBreakoutHypothesis,
  simulateHedgingBasketModels,
  transitionQrlExperimentStatus,
} from './qrlResearchEngine.ts';

describe('ATLAS QRL v1.0 Quantitative Research Laboratory Engine', () => {
  it('computes causal SMA, EMA, WMA, and HMA without lookahead leakage', () => {
    const closes = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
    const sma3 = computeMovingAverageSeries(closes, 3, 'SMA');
    expect(sma3[0]).toBeNull();
    expect(sma3[1]).toBeNull();
    expect(sma3[2]).toBe(11); // (10+11+12)/3
    expect(sma3[9]).toBe(18); // (17+18+19)/3

    const ema3 = computeMovingAverageSeries(closes, 3, 'EMA');
    expect(ema3[2]).toBe(11);
    expect(ema3[3]).toBeCloseTo(12, 5); // 13*0.5 + 11*0.5

    const wma3 = computeMovingAverageSeries(closes, 3, 'WMA');
    // (10*1 + 11*2 + 12*3)/6 = 68/6 = 11.3333
    expect(wma3[2]).toBeCloseTo(11.3333, 3);

    const hma4 = computeMovingAverageSeries(closes, 4, 'HMA');
    expect(hma4[9]).not.toBeNull();
  });

  it('audits market data provenance, gaps, duplicates, and contract specs', () => {
    const bars = buildSyntheticXauUsd5mSeries({ days: 7, seed: 101 });
    const qa = auditMarketDataQuality({
      datasetId: 'TEST-XAU-5M',
      symbol: 'XAUUSD',
      timeframeLabel: '5M',
      timeframeDurationMs: 300_000,
      source: 'SYNTHETIC_5M_CONTROL_GENERATOR',
      dataOrigin: 'SYNTHETIC_CONTROL_BENCHMARK',
      bars,
    });
    expect(qa.totalBars).toBe(bars.length);
    expect(qa.causalClosedBarsCount).toBe(bars.length);
    expect(qa.duplicateTimestampCount).toBe(0);
    expect(qa.invalidOhlcCount).toBe(0);
    expect(qa.contractSpec.contractSizeUnits).toBe(100);
  });

  it('executes MA44/MA332 research with QRL-001 Regime separation, 10k Randomized Benchmark, and 6-stage Cost Waterfall', () => {
    const bars = buildSyntheticXauUsd5mSeries({ days: 14, seed: 20261127 });
    const report = evaluateMovingAverageResearch({
      symbol: 'XAUUSD',
      timeframeLabel: '5M',
      timeframeDurationMs: 300_000,
      bars,
      dataOrigin: 'SYNTHETIC_CONTROL_BENCHMARK',
      source: 'SYNTHETIC_5M_CONTROL_GENERATOR',
      datasetId: 'SYN-XAU-14D',
      fastPeriod: 44,
      slowPeriod: 332,
      maVariant: 'SMA',
      numRandomSimulations: 10_000,
      seed: 4201,
    });

    expect(report.liveTradingEnabled).toBe(false);
    expect(report.randomizedBenchmark.numSimulations).toBe(10_000);
    expect(report.randomizedBenchmark.empiricalPValueNetProfit).toBeGreaterThan(0);
    expect(report.randomizedBenchmark.empiricalPValueNetProfit).toBeLessThanOrEqual(1);
    expect(report.costWaterfall.stage1GrossPnlUsd - report.costWaterfall.totalCostDragUsd).toBeCloseTo(
      report.costWaterfall.stage6NetAllCostsUsd,
      1
    );
    expect(report.costWaterfall.stage6NetAllCostsUgx).toBe(
      Math.round(report.costWaterfall.stage6NetAllCostsUsd * QRL_USD_TO_UGX_RATE)
    );
    expect(report.latestRegime.regimeClassification).toBeDefined();
    expect(report.latestRegime.evidence.length).toBeGreaterThan(0);
    expect(report.parameterSweep.length).toBe(4);
  });

  it('simulates all 6 QRL-002 Adaptive Hedging Models A-F with hard exposure bounds and zero martingale', () => {
    const bars = buildSyntheticXauUsd5mSeries({ days: 10, seed: 77 });
    const suite = simulateHedgingBasketModels({
      symbol: 'XAUUSD',
      bars,
      baseLotSize: 0.1,
      maxPositionsPerBasket: 4,
      maxGrossExposureLots: 0.6,
    });
    expect(suite.liveTradingEnabled).toBe(false);
    expect(suite.models).toHaveLength(6);
    for (const model of suite.models) {
      expect(model.martingaleForbiddenVerified).toBe(true);
      expect(model.maxPositionsUsed).toBeLessThanOrEqual(4);
      expect(model.maxGrossExposureLots).toBeLessThanOrEqual(0.61);
    }
  });

  it('maps NY 08:20 across EDT/EST accurately to UTC & Africa/Kampala EAT and runs XAUUSD NY Breakout cohorts', () => {
    const summer = nyClockToUtcAndEat(2026, 9, 5, 8, 20); // Oct 5 -> EDT (UTC-4) -> 12:20 UTC -> 15:20 EAT
    expect(summer.isEdt).toBe(true);
    expect(summer.utcIso).toContain('T12:20:00');
    expect(summer.eatFormatted).toContain('15:20 EAT');

    const winter = nyClockToUtcAndEat(2026, 0, 15, 8, 20); // Jan 15 -> EST (UTC-5) -> 13:20 UTC -> 16:20 EAT
    expect(winter.isEdt).toBe(false);
    expect(winter.utcIso).toContain('T13:20:00');
    expect(winter.eatFormatted).toContain('16:20 EAT');

    const bars = buildSyntheticXauUsd5mSeries({ days: 14, seed: 20261127 });
    const ny = runXauUsdNyBreakoutHypothesis({
      bars,
      symbol: 'XAUUSD',
      bracketOffsetPct: 0.1,
    });
    expect(ny.sessionsAnalyzed).toBeGreaterThanOrEqual(10);
    expect(ny.cohorts.spreadStress3x.totalCostsUsd).toBeGreaterThanOrEqual(
      ny.cohorts.spreadStress1x.totalCostsUsd
    );
    expect(ny.liveTradingEnabled).toBe(false);
  });

  it('enforces the 9-state QRL Experiment Registry lifecycle and blocks promotion when costs flip PnL negative', () => {
    const negativeAfterCostExp = {
      experimentId: 'EXP-COST-FAIL',
      title: 'Cost-Inverted Scalp',
      hypothesis: 'Test',
      symbol: 'XAUUSD',
      timeframe: '5M',
      category: 'MA_RESEARCH' as const,
      status: 'FORWARD_TESTING' as const,
      createdAtUtc: '2026-11-27T00:00:00Z',
      updatedAtUtc: '2026-11-27T00:00:00Z',
      evidenceSummary: {
        netProfitUsd: -120,
        sharpeRatio: -0.4,
        profitFactor: 0.85,
        maxDrawdownPct: 4.5,
        empiricalPValue: 0.42,
        profitabilityFlippedAfterCosts: true,
        sampleTrades: 22,
      },
      transitionHistory: [],
      autoPromotionBlocked: true as const,
    };

    const blocked = transitionQrlExperimentStatus({
      record: negativeAfterCostExp,
      toStatus: 'APPROVED_FOR_SIMULATION',
      actor: 'ADMIN',
      reason: 'Approve',
    });
    expect(blocked.ok).toBe(false);

    const healthyExp = {
      ...negativeAfterCostExp,
      evidenceSummary: {
        ...negativeAfterCostExp.evidenceSummary,
        netProfitUsd: 1200,
        profitabilityFlippedAfterCosts: false,
      },
    };
    const approved = transitionQrlExperimentStatus({
      record: healthyExp,
      toStatus: 'APPROVED_FOR_SIMULATION',
      actor: 'ADMIN',
      reason: 'Empirical p < 0.05 & survived 6-stage cost waterfall',
    });
    expect(approved.ok).toBe(true);
    if (approved.ok) {
      expect(approved.record.status).toBe('APPROVED_FOR_SIMULATION');
      expect(approved.record.autoPromotionBlocked).toBe(true);
    }
  });

  it('studies 2006–present historical bars and computes causal Markov transitions, declustered analogs, and OOS Brier calibration', () => {
    const evalEpochMs = Date.UTC(2026, 10, 30, 0, 0, 0);
    const bars = buildMultiYearMacroStudySeries({
      symbol: 'XAUUSD',
      startYear: 2006,
      endDateUtc: '2026-11-30T00:00:00Z',
      seed: 20060102,
    });
    expect(bars[0]?.dateUtc.startsWith('2006-')).toBe(true);
    expect(bars.length).toBeGreaterThan(5000);

    const report = evaluateMultiYearEventPredictionEngine({
      symbol: 'XAUUSD',
      bars,
      dataOrigin: 'SYNTHETIC_2006_PRESENT_REGIME_CALIBRATION',
      source: 'MACRO_EPOCH_CALIBRATED_DAILY_SERIES_2006_PRESENT',
      datasetId: 'CAL-XAUUSD-2006-PRESENT',
      evalEpochMs,
    });

    expect(report.coversFrom2006).toBe(true);
    expect(report.yearsStudiedCount).toBeGreaterThanOrEqual(21);
    expect(report.studiedYears[0]).toBe(2006);
    expect(report.advisoryOnly).toBe(true);
    expect(report.autoPromotionBlocked).toBe(true);
    expect(report.liveTradingEnabled).toBe(false);

    // Markov 5x5 row probabilities sum to ~100%
    expect(report.markovTransition.transitionMatrix1StepPct).toHaveLength(5);
    for (const row of report.markovTransition.transitionMatrix1StepPct) {
      const sum = row.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(100, 0);
    }

    // Horizon forecasts for 5D, 21D, 63D bounded in [0, 100]
    expect(report.horizonForecasts.map((h) => h.horizonDays)).toEqual([5, 21, 63]);
    for (const h of report.horizonForecasts) {
      expect(h.upwardProbabilityPct).toBeGreaterThanOrEqual(0);
      expect(h.upwardProbabilityPct).toBeLessThanOrEqual(100);
      expect(h.tailDrawdownEvent5PctProb).toBeGreaterThanOrEqual(0);
      expect(h.tailDrawdownEvent5PctProb).toBeLessThanOrEqual(100);
      expect(h.p10ReturnPct).toBeLessThanOrEqual(h.p50ReturnPct);
      expect(h.p50ReturnPct).toBeLessThanOrEqual(h.p90ReturnPct);
    }

    // Declustered historical analogs strictly non-adjacent (>= 21 days apart)
    expect(report.topHistoricalAnalogs.length).toBeGreaterThan(5);
    for (let i = 0; i < report.topHistoricalAnalogs.length; i++) {
      for (let j = i + 1; j < report.topHistoricalAnalogs.length; j++) {
        const diffDays = Math.abs(
          Date.parse(report.topHistoricalAnalogs[i].dateUtc) -
            Date.parse(report.topHistoricalAnalogs[j].dateUtc)
        ) / 86_400_000;
        expect(diffDays).toBeGreaterThanOrEqual(21);
      }
    }

    // Monthly seasonality (12 months) & Walk-forward OOS Brier calibration
    expect(report.monthlySeasonality).toHaveLength(12);
    expect(report.walkForwardValidation.calibrationStatus).toBe('CALIBRATED_EMPIRICAL');
    expect(report.walkForwardValidation.oosSamplesEvaluated).toBeGreaterThan(50);
    expect(report.walkForwardValidation.brierScoreDirection21d).toBeGreaterThanOrEqual(0);
    expect(report.walkForwardValidation.brierScoreDirection21d).toBeLessThanOrEqual(1);
  });
});

