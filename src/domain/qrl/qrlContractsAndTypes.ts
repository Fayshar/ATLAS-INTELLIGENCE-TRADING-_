// Pure Domain Layer — QRL Contracts, Constants & Type Definitions
// Zero I/O, Zero process.env, Zero framework/Node imports.

import type { QrlOhlcvBar } from './qrlPrimitives.ts';

export const QRL_USD_TO_UGX_RATE = 3700;

export type MaVariant = 'SMA' | 'EMA' | 'WMA' | 'HMA';

export type QrlMarketRegimeClass =
  | 'STRONG_BULLISH'
  | 'WEAK_BULLISH'
  | 'STRONG_BEARISH'
  | 'WEAK_BEARISH'
  | 'SIDEWAYS'
  | 'VOLATILITY_EXPANSION'
  | 'VOLATILITY_CONTRACTION'
  | 'ABNORMAL_UNSTABLE';

export type QrlExperimentLifecycleStatus =
  | 'PROPOSED'
  | 'RESEARCHING'
  | 'BACKTESTED'
  | 'VALIDATING'
  | 'OUT_OF_SAMPLE_TESTED'
  | 'FORWARD_TESTING'
  | 'APPROVED_FOR_SIMULATION'
  | 'REJECTED'
  | 'ARCHIVED';

export type QrlHedgingModelId =
  | 'MODEL_A_SINGLE_POSITION'
  | 'MODEL_B_MULTI_LAYER'
  | 'MODEL_C_OPPOSITE_HEDGE'
  | 'MODEL_D_BASKET_PROFIT'
  | 'MODEL_E_ADAPTIVE_STOP'
  | 'MODEL_F_COMBINED_HEDGE_LAYER';

export interface InstrumentContractSpec {
  symbol: string;
  contractSizeUnits: number;
  tickSize: number;
  pipSize: number;
  baseSpreadPrice: number;
  commissionPerLotRoundTripUsd: number;
  dailySwapLongUsdPerLot: number;
  dailySwapShortUsdPerLot: number;
  leverageCap: number;
}

export interface MarketDataQualityReport {
  datasetId: string;
  symbol: string;
  timeframeLabel: string;
  timeframeDurationMs: number;
  source: string;
  dataOrigin: 'REAL_HISTORICAL_DATASET' | 'SYNTHETIC_CONTROL_BENCHMARK';
  collectedAtUtc: string;
  startUtc: string;
  endUtc: string;
  totalBars: number;
  missingGapCount: number;
  duplicateTimestampCount: number;
  outlierBarCount: number;
  invalidOhlcCount: number;
  causalClosedBarsCount: number;
  integrityStatus: 'VERIFIED_INSTITUTIONAL' | 'MINOR_GAPS' | 'CONTAMINATED';
  integrityScorePct: number;
  contractSpec: InstrumentContractSpec;
  findings: string[];
  datasetSha256: string;
}

export interface QrlRegimeAssessment {
  timestampUtc: string;
  symbol: string;
  directionalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confirmedEntrySignal: 'BUY_CONFIRMED' | 'SELL_CONFIRMED' | 'NONE';
  regimeClassification: QrlMarketRegimeClass;
  confidencePct: number;
  maFastValue: number;
  maSlowValue: number;
  spreadDifferenceDt: number;
  separationAtr: number;
  atr14: number;
  slopeFast: number;
  slopeSlow: number;
  kaufmanEfficiencyRatio: number;
  evidence: string[];
  supportingMeasurements: string[];
  conflictingMeasurements: string[];
  invalidatingConditions: string[];
}

export interface QrlCostAttributionWaterfall {
  totalTrades: number;
  stage1GrossPnlUsd: number;
  stage2AfterCommissionsUsd: number;
  stage3AfterSpreadsUsd: number;
  stage4AfterSlippageUsd: number;
  stage5AfterSwapCarryUsd: number;
  stage6NetAllCostsUsd: number;
  totalCommissionsUsd: number;
  totalSpreadCostUsd: number;
  totalSlippageCostUsd: number;
  totalSwapCarryUsd: number;
  totalCostDragUsd: number;
  totalCostDragUgx: number;
  stage6NetAllCostsUgx: number;
  costDragPctOfGross: number;
  profitabilityFlippedNegative: boolean;
  explicitCostAssumptions: {
    spreadAssumption: string;
    commissionAssumption: string;
    slippageAssumption: string;
    swapAssumption: string;
  };
}

export interface QrlFullStatisticalMetrics {
  netProfitUsd: number;
  netProfitUgx: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  averageWinUsd: number;
  averageLossUsd: number;
  profitFactor: number;
  expectancyUsd: number;
  expectancyR: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  recoveryFactor: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  averageHoldBars: number;
  exposureTimePct: number;
  returnOnRiskPct: number;
  riskOfRuinPct: number;
}

export interface QrlRandomizedBenchmarkResult {
  benchmarkId: string;
  numSimulations: number;
  seed: number;
  observedNetProfitUsd: number;
  observedSharpe: number;
  observedProfitFactor: number;
  randomMeanNetProfitUsd: number;
  randomStdNetProfitUsd: number;
  randomMeanSharpe: number;
  randomPercentilesNetProfitUsd: {
    p05: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  };
  empiricalPValueNetProfit: number;
  empiricalPValueSharpe: number;
  zScoreVsRandomNull: number;
  beatsRandomAtAlpha05: boolean;
  conclusion: string;
}

export interface QrlMonteCarloSummary {
  iterations: number;
  seed: number;
  p05NetProfitUsd: number;
  p50NetProfitUsd: number;
  p95NetProfitUsd: number;
  p95MaxDrawdownPct: number;
  probabilityOfProfitPct: number;
  riskOfRuin20PctDdPct: number;
}

export interface QrlMaSweepPoint {
  fastPeriod: number;
  slowPeriod: number;
  variant: MaVariant;
  trades: number;
  winRatePct: number;
  netProfitUsd: number;
  profitFactor: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
}

export interface QrlMaResearchReport {
  reportId: string;
  symbol: string;
  timeframeLabel: string;
  maVariant: MaVariant;
  fastPeriod: number;
  slowPeriod: number;
  initialCapitalUsd: number;
  lotSize: number;
  dataQuality: MarketDataQualityReport;
  latestRegime: QrlRegimeAssessment;
  metrics: QrlFullStatisticalMetrics;
  costWaterfall: QrlCostAttributionWaterfall;
  randomizedBenchmark: QrlRandomizedBenchmarkResult;
  monteCarlo: QrlMonteCarloSummary;
  parameterSweep: QrlMaSweepPoint[];
  signalsSummary: {
    totalBuyCrosses: number;
    totalSellCrosses: number;
    micropriceSnapshot: number;
    kaufmanEr: number;
  };
  tradesSample: Array<{
    tradeId: string;
    side: 'BUY' | 'SELL';
    entryTimeUtc: string;
    exitTimeUtc: string;
    entryPrice: number;
    exitPrice: number;
    holdBars: number;
    grossPnlUsd: number;
    totalCostUsd: number;
    netPnlUsd: number;
    maeUsd: number;
    mfeUsd: number;
  }>;
  equityCurveUsd: number[];
  liveTradingEnabled: false;
  manifestSha256: string;
}

export interface QrlHedgingBasketModelResult {
  modelId: QrlHedgingModelId;
  modelLabel: string;
  martingaleForbiddenVerified: true;
  maxPositionsUsed: number;
  maxGrossExposureLots: number;
  maxNetExposureLots: number;
  peakBuyExposureLots: number;
  peakSellExposureLots: number;
  finalBasketAvgBuyPrice: number | null;
  finalBasketAvgSellPrice: number | null;
  netProfitUsd: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  maeUsd: number;
  mfeUsd: number;
  averageRecoveryBars: number;
  basketClosesCount: number;
  basketStopTriggersCount: number;
  marginUtilizationPeakPct: number;
  marginExhaustionStressPassed: boolean;
  verdict: string;
}

export interface QrlHedgingSuiteReport {
  suiteId: string;
  symbol: string;
  initialCapitalUsd: number;
  leverage: number;
  guardrails: {
    maxPositionsPerBasket: number;
    maxGrossExposureLots: number;
    maxSpreadPrice: number;
    basketStopLossUsd: number;
    cooldownBarsAfterClose: number;
    martingaleMultiplierMax: 1.5;
  };
  models: QrlHedgingBasketModelResult[];
  recommendedResearchBaseline: QrlHedgingModelId;
  liveTradingEnabled: false;
}

export interface QrlNyBreakoutCohortStats {
  cohortName: string;
  sessionCount: number;
  triggeredTrades: number;
  winRatePct: number;
  grossProfitUsd: number;
  totalCostsUsd: number;
  netProfitUsd: number;
  netProfitUgx: number;
  expectancyUsd: number;
  profitFactor: number;
  gapStopCount: number;
}

export interface QrlNyBreakoutReport {
  reportId: string;
  symbol: string;
  triggerTimeNy: '08:20';
  forcedExitTimeNy: '13:30';
  bracketOffsetPct: number;
  sessionsAnalyzed: number;
  timezoneExamples: Array<{
    dateStr: string;
    isEdt: boolean;
    triggerUtcIso: string;
    triggerEatKampala: string;
    exitUtcIso: string;
    exitEatKampala: string;
  }>;
  overallMetrics: QrlFullStatisticalMetrics;
  costWaterfall: QrlCostAttributionWaterfall;
  cohorts: {
    allSessions: QrlNyBreakoutCohortStats;
    newsSessions: QrlNyBreakoutCohortStats;
    nonNewsSessions: QrlNyBreakoutCohortStats;
    spreadStress1x: QrlNyBreakoutCohortStats;
    spreadStress2x: QrlNyBreakoutCohortStats;
    spreadStress3x: QrlNyBreakoutCohortStats;
    intrabarStopFill: QrlNyBreakoutCohortStats;
    gapThroughStopFill: QrlNyBreakoutCohortStats;
  };
  liveTradingEnabled: false;
  manifestSha256: string;
}

export interface QrlExperimentRecord {
  experimentId: string;
  title: string;
  hypothesis: string;
  symbol: string;
  timeframe: string;
  category:
    | 'MA_RESEARCH'
    | 'NY_BREAKOUT'
    | 'HEDGING_BASKET'
    | 'EXECUTION_STRUCTURE'
    | 'HISTORICAL_EVENT_FORECAST';
  status: QrlExperimentLifecycleStatus;
  createdAtUtc: string;
  updatedAtUtc: string;
  evidenceSummary: {
    netProfitUsd: number;
    sharpeRatio: number;
    profitFactor: number;
    maxDrawdownPct: number;
    empiricalPValue: number | null;
    profitabilityFlippedAfterCosts: boolean;
    sampleTrades: number;
  };
  transitionHistory: Array<{
    fromStatus: QrlExperimentLifecycleStatus | null;
    toStatus: QrlExperimentLifecycleStatus;
    actor: string;
    reason: string;
    timestampUtc: string;
  }>;
  autoPromotionBlocked: true;
}

const CONTRACT_SPECS: Record<string, InstrumentContractSpec> = {
  XAUUSD: {
    symbol: 'XAUUSD',
    contractSizeUnits: 100, // 1.00 standard lot = 100 troy oz
    tickSize: 0.01,
    pipSize: 0.1,
    baseSpreadPrice: 0.30,
    commissionPerLotRoundTripUsd: 7.0,
    dailySwapLongUsdPerLot: 18.5,
    dailySwapShortUsdPerLot: 6.5,
    leverageCap: 100,
  },
  GOLD: {
    symbol: 'GOLD',
    contractSizeUnits: 100,
    tickSize: 0.01,
    pipSize: 0.1,
    baseSpreadPrice: 0.30,
    commissionPerLotRoundTripUsd: 7.0,
    dailySwapLongUsdPerLot: 18.5,
    dailySwapShortUsdPerLot: 6.5,
    leverageCap: 100,
  },
  'EUR/USD': {
    symbol: 'EUR/USD',
    contractSizeUnits: 100_000,
    tickSize: 0.00001,
    pipSize: 0.0001,
    baseSpreadPrice: 0.00012,
    commissionPerLotRoundTripUsd: 6.0,
    dailySwapLongUsdPerLot: 6.8,
    dailySwapShortUsdPerLot: 2.1,
    leverageCap: 50,
  },
  'BTC/USD': {
    symbol: 'BTC/USD',
    contractSizeUnits: 1,
    tickSize: 0.5,
    pipSize: 1.0,
    baseSpreadPrice: 14.0,
    commissionPerLotRoundTripUsd: 24.0,
    dailySwapLongUsdPerLot: 14.0,
    dailySwapShortUsdPerLot: 11.0,
    leverageCap: 10,
  },
};

export function resolveContractSpec(symbol: string): InstrumentContractSpec {
  const norm = symbol.trim().toUpperCase();
  if (CONTRACT_SPECS[norm]) return CONTRACT_SPECS[norm];
  if (norm.includes('XAU') || norm.includes('GOLD')) return CONTRACT_SPECS.XAUUSD;
  if (norm.includes('EUR')) return CONTRACT_SPECS['EUR/USD'];
  if (norm.includes('BTC')) return CONTRACT_SPECS['BTC/USD'];
  return {
    symbol: norm,
    contractSizeUnits: 1,
    tickSize: 0.01,
    pipSize: 0.01,
    baseSpreadPrice: 0.05,
    commissionPerLotRoundTripUsd: 4.0,
    dailySwapLongUsdPerLot: 2.0,
    dailySwapShortUsdPerLot: 1.5,
    leverageCap: 20,
  };
}

/**
 * Generates a reproducible synthetic 5m XAUUSD control benchmark series spanning multi-week
 * NY & London sessions when no live external 5m feed is loaded. Strictly labeled SYNTHETIC_CONTROL_BENCHMARK.
 */
