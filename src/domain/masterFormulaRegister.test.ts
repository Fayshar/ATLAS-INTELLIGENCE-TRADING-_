import { describe, expect, it } from 'vitest';
import {
  MASTER_FORMULA_REGISTRY,
  computeWelfordStats,
  isApproximatelyEqual,
  projectCovariancePsd,
  strictClip,
  summarizeFormulaRegistry,
  validateCovariancePsd,
  validateProbabilityDistribution,
} from './formulaRegistry.ts';
import {
  evaluateGmosSessionWindow,
  getIanaTimezoneOffsetMinutes,
} from './gmosCalendar.ts';
import {
  buildFinancialLedgerProjection,
} from './mccTelemetry.ts';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from './paperTradingEngine.ts';
import {
  computeAccountMarginAndLeverage,
  computeCDaR,
  computeContractPositionSize,
  computeEquityDrawdownSeries,
  computePortfolioRiskContributions,
  computeRockafellarUryasevCVaR,
} from './portfolioSizing.ts';
import {
  barsPerYearForAsset,
  computeCandleGeometry,
  computeCumulativeLogReturn,
  computeDescriptiveStats,
  computeEwmaStats,
  computeExecutionQualityMetrics,
  computeLogReturn,
  computeCompoundPrice,
  computePcaDecomposition,
  computeQuoteMetrics,
  computeRsi14,
  computeSignedVolumeAndCvd,
  computeSimpleReturn,
  computeWeightedOrderBookImbalance,
  fitOlsAndRidgeRegression,
} from './quantAnalytics.ts';
import type { Candle } from '../types/atlas.ts';
import {
  computeFvgFillFraction,
  detectSwingPointsStrict,
} from './smcStructureEngine.ts';
import { evaluateSoiVolatility } from './soiEngine.ts';
import {
  applyPurgedWalkForwardSplit,
  computeBinaryBrier,
  computeBinaryLogLoss,
  computeDeflatedSharpeRatio,
  computeEceReliability,
  computeEntropyBits,
  computeProbabilisticSharpeRatio,
  computePsi,
  computeTradingFrictionRatios,
} from './tradingIntelligence.ts';

function makeCandles(count: number, startPrice = 100): Candle[] {
  const out: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.45) * 1.4 + 0.25;
    const open = price;
    const close = Number((price + wave).toFixed(4));
    const high = Number((Math.max(open, close) + 0.6).toFixed(4));
    const low = Number((Math.min(open, close) - 0.55).toFixed(4));
    out.push({
      time: new Date(Date.UTC(2026, 0, 1, i, 0, 0)).toISOString(),
      open,
      high,
      low,
      close,
      volume: 1000 + i * 25,
    });
    price = close;
  }
  return out;
}

describe('ATLAS Master Mathematical Formula Register (Sections 0-17)', () => {
  it('maintains complete formula registry metadata and blocks self-approval of operational heuristics', () => {
    expect(MASTER_FORMULA_REGISTRY.length).toBeGreaterThanOrEqual(12);
    const summary = summarizeFormulaRegistry('2026-12-01T12:00:00.000Z');
    expect(summary.totalRegistered).toBe(MASTER_FORMULA_REGISTRY.length);
    expect(summary.allRequiredFieldsPresent).toBe(true);
    expect(summary.byLifecycleStatus.APPROVED).toBe(0);
    expect(summary.unapprovedHeuristicsCount).toBeGreaterThanOrEqual(1);

    const heuristicEntries = MASTER_FORMULA_REGISTRY.filter(
      (f) => f.formula_id === 'ATLAS-F-0205' || f.known_limitations.toLowerCase().includes('heuristic')
    );
    expect(heuristicEntries.length).toBeGreaterThanOrEqual(1);
    for (const entry of heuristicEntries) {
      expect(entry.lifecycle_status).not.toBe('APPROVED');
    }
  });

  it('verifies Section 12 numerical integrity (Welford, scale tolerances, simplex, Jacobi PSD repair, strictClip)', () => {
    // High-offset single-pass Welford accuracy (avoids catastrophic cancellation)
    const offsetStats = computeWelfordStats([1e9 + 1, 1e9 + 2, 1e9 + 3]);
    expect(offsetStats.count).toBe(3);
    expect(offsetStats.mean).toBeCloseTo(1e9 + 2, 6);
    expect(offsetStats.sampleVariance).toBeCloseTo(1, 6);
    expect(offsetStats.sampleStdDev).toBeCloseTo(1, 6);

    // Scale-dependent equality across units
    expect(isApproximatelyEqual(1.085000001, 1.085, 'PRICE', 1.085)).toBe(true);
    expect(isApproximatelyEqual(0.5000001, 0.5, 'PROBABILITY')).toBe(true);
    expect(isApproximatelyEqual(372000.2, 372000, 'MONETARY_UGX', 372000)).toBe(true);

    // Probability simplex validation
    expect(validateProbabilityDistribution([0.25, 0.55, 0.20]).valid).toBe(true);
    expect(validateProbabilityDistribution([0.5, 0.6]).valid).toBe(false);
    expect(validateProbabilityDistribution([-0.1, 1.1]).valid).toBe(false);

    // Non-PSD matrix check and Jacobi eigen-projection repair
    const nonPsd = [
      [1, 1.2],
      [1.2, 1],
    ];
    const checkBefore = validateCovariancePsd(nonPsd);
    expect(checkBefore.valid).toBe(false);
    expect(checkBefore.minEigenvalue).toBeLessThan(0);

    const repaired = projectCovariancePsd(nonPsd, 1e-8);
    expect(repaired.repaired).toBe(true);
    expect(repaired.minEigenvalueAfter).toBeGreaterThanOrEqual(1e-8 - 1e-12);
    expect(validateCovariancePsd(repaired.projected).valid).toBe(true);

    // strictClip refuses non-finite inputs
    expect(() => strictClip(Number.NaN, 0, 1, 'test')).toThrow(RangeError);
    expect(() => strictClip(Number.POSITIVE_INFINITY, 0, 1, 'test')).toThrow(RangeError);
  });

  it('verifies Sections 1-2 formulas: returns, candle partition, Wilder RSI/ATR, causal swings & FVG fill', () => {
    const r = computeSimpleReturn(105, 100);
    const lr = computeLogReturn(105, 100);
    expect(r).toBeCloseTo(0.05, 10);
    expect(lr).toBeCloseTo(Math.log(1.05), 10);
    expect(computeCompoundPrice(100, [0.1, -0.1])).toBeCloseTo(99, 10);
    expect(computeCumulativeLogReturn([Math.log(1.1), Math.log(0.9)])).toBeCloseTo(Math.log(0.99), 10);

    // Canonical candle geometry conservation & zero-range guard
    const geom = computeCandleGeometry({ open: 100, high: 110, low: 95, close: 106 });
    expect(geom.bodyMagnitude + geom.upperWick + geom.lowerWick).toBeCloseTo(geom.range, 8);
    expect(geom.clv).toBeCloseTo((2 * 106 - 110 - 95) / 15, 8);

    const flat = computeCandleGeometry({ open: 100, high: 100, low: 100, close: 100 });
    expect(flat.zeroRange).toBe(true);
    expect(flat.clv).toBeNull();
    expect(flat.bodyFraction).toBeNull();

    // Wilder RSI and SOI Wilder ATR
    const series = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i * 0.35) * 4 + i * 0.2);
    const rsi = computeRsi14(series, 14);
    expect(rsi).toBeGreaterThan(0);
    expect(rsi).toBeLessThan(100);

    const candles = makeCandles(40, 1.08);
    const soiVol = evaluateSoiVolatility({
      timeframe: '1H',
      candles,
      orSize: null,
      assetCategory: 'FOREX',
    });
    expect(soiVol.atr14).toBeGreaterThan(0);
    expect(soiVol.realizedAnnualizedVolPct).toBeGreaterThan(0);

    // Causal swings strictly confirmed at origin + k
    const swingRes = detectSwingPointsStrict(candles, 2);
    expect(swingRes.swings.length).toBeGreaterThan(0);
    for (const sw of swingRes.swings) {
      expect(sw.confirmedAtBarIndex).toBe(sw.originBarIndex + 2);
    }

    // FVG fill bounded [0, 1]
    expect(
      computeFvgFillFraction({ gapLowA: 100, gapHighB: 110, currentPrice: 105, direction: 'BULLISH' })
    ).toBeCloseTo(0.5, 4);
    expect(
      computeFvgFillFraction({ gapLowA: 100, gapHighB: 110, currentPrice: 90, direction: 'BULLISH' })
    ).toBe(1);
  });

  it('verifies Sections 3 & 5 formulas: microstructure, kurtosis separation, EWMA N_eff, calendar, OLS & PCA', () => {
    const quote = computeQuoteMetrics({ bidPrice: 99.95, askPrice: 100.05, bidSize: 300, askSize: 100 });
    expect(quote).not.toBeNull();
    expect(quote!.microprice).toBeCloseTo(100.025, 6);
    expect(quote!.spreadBps).toBeCloseTo(10, 6);

    const obi = computeWeightedOrderBookImbalance(
      [{ price: 99.95, size: 500, total: 500 }],
      [{ price: 100.05, size: 100, total: 100 }],
      5
    );
    expect(obi.obi).toBeGreaterThan(0);
    expect(obi.obi).toBeLessThanOrEqual(1);

    const flow = computeSignedVolumeAndCvd([
      { price: 100, size: 10, aggressorSide: 'BUY' },
      { price: 100.1, size: 4, aggressorSide: 'SELL' },
    ]);
    expect(flow.cvd).toBe(6);
    expect(flow.provenance).toBe('EXCHANGE_REPORTED_AGGRESSOR');

    const buyExec = computeExecutionQualityMetrics({
      side: 'BUY',
      arrivalPrice: 100,
      fillPrice: 100.2,
      submittedQty: 10,
      filledQty: 10,
      commissionUsd: 2.5,
      quotedSpreadCostUsd: 1.0,
    });
    expect(buyExec.sideSign).toBe(1);
    expect(buyExec.slippageBps).toBeCloseTo(20, 6);
    expect(buyExec.totalTradingCostUsd).toBeCloseTo(5.5, 6);

    // Pearson kurtosis vs Excess kurtosis identity
    const moments = computeDescriptiveStats([1, 2, 2.5, 3, 3.2, 3.5, 4, 5.2, 6, 7.1]);
    expect(moments).not.toBeNull();
    expect(moments!.pearsonKurtosis - 3).toBeCloseTo(moments!.excessKurtosis, 8);

    const ewma = computeEwmaStats(Array.from({ length: 30 }, (_, i) => i * 0.01), 0.94);
    expect(ewma).not.toBeNull();
    expect(ewma!.effectiveSampleSize).toBeGreaterThan(10);

    expect(barsPerYearForAsset('1D', 'CRYPTO')).toBe(365);
    expect(barsPerYearForAsset('1D', 'FOREX')).toBe(252);

    const ols = fitOlsAndRidgeRegression({
      X: [[1], [2], [3], [4], [5]],
      y: [5, 8, 11, 14, 17],
    });
    expect(ols.singular).toBe(false);
    expect(ols.intercept).toBeCloseTo(2, 6);
    expect(ols.coefficients[0]).toBeCloseTo(3, 6);
    expect(ols.rSquared).toBeCloseTo(1, 6);

    const pca = computePcaDecomposition([
      [1, 2],
      [2, 4],
      [3, 6],
      [4, 8],
    ]);
    expect(pca.explainedVarianceRatio[0]).toBeCloseTo(1, 6);
  });

  it('verifies Sections 7-8 portfolio Euler risk contributions, HWM drawdown, CVaR/CDaR & contract sizing', () => {
    const rc = computePortfolioRiskContributions({
      weights: [0.6, 0.4],
      covarianceMatrix: [
        [0.04, 0.01],
        [0.01, 0.09],
      ],
    });
    expect(rc.sumRiskContributions).toBeCloseTo(rc.portfolioVolatility, 8);
    expect(
      rc.percentageRiskContributions.reduce((s, v) => s + v, 0)
    ).toBeCloseTo(1, 8);

    const dd = computeEquityDrawdownSeries([100_000, 110_000, 99_000, 105_000]);
    expect(dd.highWaterMark).toBe(110_000);
    expect(dd.maxDrawdownPct).toBeCloseTo((110_000 - 99_000) / 110_000, 6);
    expect(dd.recoveryRatio).toBeCloseTo(105_000 / 110_000, 6);

    const cvar = computeRockafellarUryasevCVaR([-0.05, -0.02, 0.01, 0.02, 0.03, -0.04], 0.95, true);
    expect(cvar.cvar).toBeGreaterThanOrEqual(cvar.varThreshold);

    const cdar = computeCDaR([100, 110, 95, 90, 105, 98], 0.95);
    expect(cdar.cdarPct).toBeGreaterThanOrEqual(0);

    const sizing = computeContractPositionSize({
      equity: 100_000,
      riskFractionR: 0.01,
      entryPrice: 2000,
      stopPrice: 1980,
      contractMultiplier: 10,
    });
    expect(sizing.contracts).toBeCloseTo(5, 6); // 1000 risk / (20 * 10)

    const lev = computeAccountMarginAndLeverage({
      signedNotionalsUsd: [150_000, -50_000],
      equityUsd: 100_000,
      initialMarginUsedUsd: 10_000,
    });
    expect(lev.grossLeverage).toBeCloseTo(2.0, 6);
    expect(lev.netLeverage).toBeCloseTo(1.0, 6);
    expect(lev.marginUtilisationPct).toBeCloseTo(10, 6);
  });

  it('verifies Sections 9-11 & Financial Command: PSR/DSR, PSI guard, friction c_R, DST shift & HWM projection', () => {
    // PSI rejects tiny samples instead of returning fake NOMINAL
    const smallPsi = computePsi([0.01, -0.02, 0.03], [0.02, -0.01]);
    expect(smallPsi.status).toBe('INSUFFICIENT_SAMPLE');
    expect(smallPsi.sufficientSample).toBe(false);

    // PSR / DSR native frequency and multiple-testing penalty
    const psr = computeProbabilisticSharpeRatio({
      nativeSharpeHat: 0.25,
      benchmarkSharpe0: 0,
      sampleCountT: 120,
      skewness: 0,
      pearsonKurtosis: 3,
    });
    expect(psr).toBeGreaterThan(0.95);

    const dsrSingle = computeDeflatedSharpeRatio({
      nativeSharpeHat: 0.25,
      sampleCountT: 120,
      skewness: 0,
      pearsonKurtosis: 3,
      trialSharpeVariance: 0.04,
      effectiveIndependentTrialsK: 1,
    });
    const dsrMany = computeDeflatedSharpeRatio({
      nativeSharpeHat: 0.25,
      sampleCountT: 120,
      skewness: 0,
      pearsonKurtosis: 3,
      trialSharpeVariance: 0.04,
      effectiveIndependentTrialsK: 25,
    });
    expect(dsrMany.dsr).toBeLessThan(dsrSingle.dsr);

    // Trading friction ratio rejects <= 0 gross profit
    const zeroProfitFriction = computeTradingFrictionRatios({
      grossPnlUsd: -120,
      totalCostsUsd: 24,
      equityUsd: 100_000,
      riskCapitalUsd: 2_000,
    });
    expect(zeroProfitFriction.frictionRatioCr).toBeNull();
    expect(zeroProfitFriction.frictionStatus).toBe('UNDEFINED_NON_POSITIVE_GROSS_PROFIT');
    expect(zeroProfitFriction.costToRiskRatio).toBeCloseTo(0.012, 6);

    // Purged & Embargoed split guarantees zero overlap
    const split = applyPurgedWalkForwardSplit({
      totalBars: 200,
      trainEndIndex: 120,
      testEndIndex: 190,
      purgeBars: 5,
      embargoBars: 4,
    });
    expect(split.zeroOverlapVerified).toBe(true);
    expect(split.purgedIndices).toHaveLength(5);
    expect(split.embargoedIndices).toHaveLength(4);

    // ML proper scoring rules
    expect(computeBinaryBrier([0.9, 0.1], [1, 0])).toBeCloseTo(0.01, 6);
    expect(computeBinaryLogLoss([0.9, 0.1], [1, 0])).toBeLessThan(0.15);
    expect(computeEceReliability([0.8, 0.2, 0.8, 0.2], [1, 0, 1, 0]).ece).toBeCloseTo(0.2, 4);
    expect(computeEntropyBits([0.5, 0.5])).toBeCloseTo(1, 6);

    // DST-aware calendar checks winter EST/GMT vs summer EDT/BST
    const janUtc = Date.UTC(2026, 0, 15, 13, 30, 0); // 16:30 EAT (NY open overlap in EST)
    const julUtc = Date.UTC(2026, 6, 15, 13, 30, 0); // 16:30 EAT (EDT + BST)
    expect(getIanaTimezoneOffsetMinutes(janUtc, 'America/New_York')).toBe(-300);
    expect(getIanaTimezoneOffsetMinutes(julUtc, 'America/New_York')).toBe(-240);
    expect(getIanaTimezoneOffsetMinutes(janUtc, 'Europe/London')).toBe(0);
    expect(getIanaTimezoneOffsetMinutes(julUtc, 'Europe/London')).toBe(60);

    const gmosOverlap = evaluateGmosSessionWindow({
      utcMs: julUtc,
      assetClass: 'FOREX',
      symbol: 'EURUSD',
    });
    expect(gmosOverlap.overlapPrimeWindow).toBe(true);
    expect(gmosOverlap.tradeableNow).toBe(true);

    // Calibrated Financial Command Ledger Projection
    const nowMs = Date.UTC(2026, 10, 20, 14, 0, 0);
    const snapshot: PortfolioRiskSnapshot = {
      initialCapitalUsd: 100_000,
      cashBalanceUsd: 101_400,
      equityUsd: 101_850,
      grossNotionalUsd: 65_000,
      netNotionalUsd: 40_000,
      marginUsedUsd: 13_000,
      freeMarginUsd: 88_850,
      grossLeverage: 0.638,
      unrealizedPnlUsd: 450,
      realizedPnlUsd: 1_400,
      totalFeesUsd: 20,
      dailyPnlUsd: 600,
      var99Usd: 1_350,
      expectedShortfall99Usd: 1_550,
      varUtilizationPct: 1.8,
      leverageUtilizationPct: 6.38,
      dailyDrawdownPct: 0.2,
      dailyLossBreached: false,
      exposuresByClass: [
        {
          category: 'Forex',
          grossNotionalUsd: 65_000,
          netNotionalUsd: 65_000,
          sharePct: 100,
          unrealizedPnlUsd: 450,
        },
      ],
    };
    const positions: PaperPosition[] = [
      {
        symbol: 'EUR/USD',
        category: 'Forex',
        quantity: 60_000,
        avgEntryPrice: 1.075,
        markPrice: 1.0825,
        marketValueUsd: 65_000,
        unrealizedPnlUsd: 450,
        unrealizedPnlPct: 0.7,
        realizedPnlUsd: 1_400,
        totalFeesUsd: 20,
        concentrationPct: 63.8,
      },
    ];
    const fills: PaperFillRecord[] = [
      {
        fillId: 'F1',
        orderId: 'O1',
        symbol: 'EUR/USD',
        side: 'SELL',
        type: 'MARKET',
        quantity: 50_000,
        executedPrice: 1.081,
        notionalUsd: 54_050,
        feeBps: 2.2,
        feeUsd: 12,
        slippageBps: 0.4,
        realizedPnlDeltaUsd: 1_900,
        venue: 'FXPRO_MT5',
        executionMode: 'ASSISTED',
        timestamp: '10:00:00',
        occurredAtIso: new Date(nowMs - 3_600_000).toISOString(),
      },
      {
        fillId: 'F2',
        orderId: 'O2',
        symbol: 'XAU/USD',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 10,
        executedPrice: 2_650,
        notionalUsd: 26_500,
        feeBps: 3.0,
        feeUsd: 8,
        slippageBps: 0.5,
        realizedPnlDeltaUsd: -500,
        venue: 'OANDA',
        executionMode: 'ASSISTED',
        timestamp: '12:00:00',
        occurredAtIso: new Date(nowMs - 1_800_000).toISOString(),
      },
    ];
    const limits: PaperRiskLimits = {
      singleTicketLimitUsd: 250_000,
      maxGrossLeverage: 5,
      var99LimitUsd: 15_000,
      dailyLossLimitUsd: 3_000,
      maxConcentrationPct: 45,
    };
    const projection = buildFinancialLedgerProjection({
      snapshot,
      positions,
      fills,
      limits,
      initialCapitalUsd: 100_000,
      fxUsdUgxRate: 3720,
      fxRateSource: 'BOU_REFERENCE',
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      nowMs,
    });
    const pm = projection.consolidated.performanceMetrics!;
    expect(pm.closedTradesSampleCount).toBe(2);
    expect(pm.profitFactor).toBeCloseTo(3.8, 4);
    expect(pm.expectancyUsd).toBe(700);
    expect(pm.highWaterMarkUsd).toBeGreaterThanOrEqual(101_850);
    expect(pm.frictionStatus).toBe('VALID');
    expect(pm.welfordReturnMeanUsd).toBe(700);
  });
});
