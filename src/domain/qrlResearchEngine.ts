// Pure Domain Layer — ATLAS Quantitative Research Laboratory (QRL v1.0) & Master V1 Test Specs
// Read-only / isolated simulation & validation engine (`ATLAS_LIVE_TRADING_ENABLED="false"` enforced).
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import {
  computeKaufmanEfficiencyRatio,
  computeMicroprice,
} from './executionStructureFramework.ts';
import {
  computeSafeProfitFactorKernel as computeSafeProfitFactor,
  isBarClosedCausalKernel as isBarClosedCausal,
  resolveExecutableQuoteKernel as resolveExecutableQuote,
} from './unifiedBacktestKernel.ts';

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

export interface QrlOhlcvBar {
  timestampMs: number;
  timeframeDurationMs: number;
  dateUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  spreadPrice?: number;
  isNewsWindow?: boolean;
}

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
 * Deterministic seeded PRNG (Mulberry32) for reproducible Monte Carlo & 10k Randomized Benchmarks.
 */
function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a reproducible synthetic 5m XAUUSD control benchmark series spanning multi-week
 * NY & London sessions when no live external 5m feed is loaded. Strictly labeled SYNTHETIC_CONTROL_BENCHMARK.
 */
export function buildSyntheticXauUsd5mSeries(params?: {
  days?: number;
  seed?: number;
  startEpochMs?: number;
  basePrice?: number;
}): QrlOhlcvBar[] {
  const days = Math.max(5, Math.min(45, params?.days ?? 14));
  const barsPerDay = 288; // 24 * 12 (5-minute bars)
  const totalBars = days * barsPerDay;
  const timeframeDurationMs = 300_000;
  const startMs = params?.startEpochMs ?? Date.UTC(2026, 9, 5, 0, 0, 0); // Oct 5, 2026 (EDT active)
  const rng = createSeededRng(params?.seed ?? 20261127);

  let price = params?.basePrice ?? 2645.0;
  let trendDrift = 0.02;
  const bars: QrlOhlcvBar[] = [];

  for (let i = 0; i < totalBars; i++) {
    const ts = startMs + i * timeframeDurationMs;
    const d = new Date(ts);
    const utcHour = d.getUTCHours();
    const utcMin = d.getUTCMinutes();

    // Switch macro regime drift smoothly every ~180 bars (~15h)
    if (i % 180 === 0) {
      trendDrift = (rng() - 0.48) * 0.22;
    }

    // NY 08:20 EDT (= 12:20 UTC) & 08:30 news volatility window
    const isNyOpenWindow = utcHour === 12 && utcMin >= 20 && utcMin <= 55;
    const isNewsShock = isNyOpenWindow && (Math.floor(i / barsPerDay) % 3 === 0);
    const volScale = isNewsShock ? 3.2 : isNyOpenWindow ? 1.8 : utcHour >= 7 && utcHour <= 16 ? 1.25 : 0.7;

    const shock = (rng() - 0.5) * 2.2 * volScale + trendDrift;
    const open = Number(price.toFixed(2));
    const close = Number(Math.max(1200, open + shock).toFixed(2));
    const upperWick = Math.abs((rng() * 0.9 + 0.15) * volScale);
    const lowerWick = Math.abs((rng() * 0.9 + 0.15) * volScale);
    const high = Number((Math.max(open, close) + upperWick).toFixed(2));
    const low = Number((Math.min(open, close) - lowerWick).toFixed(2));
    const spreadPrice = isNewsShock ? 0.85 : isNyOpenWindow ? 0.42 : 0.30;

    bars.push({
      timestampMs: ts,
      timeframeDurationMs,
      dateUtc: d.toISOString(),
      open,
      high,
      low,
      close,
      volume: Math.round(120 + rng() * 600 * volScale),
      spreadPrice,
      isNewsWindow: isNewsShock,
    });

    price = close;
  }

  return bars;
}

/**
 * Engine 1: Market Data Intelligence — Provenance, Gap, Duplicate, Outlier & Integrity Audit.
 */
export function auditMarketDataQuality(params: {
  datasetId: string;
  symbol: string;
  timeframeLabel: string;
  timeframeDurationMs: number;
  source: string;
  dataOrigin: 'REAL_HISTORICAL_DATASET' | 'SYNTHETIC_CONTROL_BENCHMARK';
  collectedAtUtc?: string;
  bars: QrlOhlcvBar[];
  evaluationClockEpochMs?: number;
}): MarketDataQualityReport {
  const bars = params.bars;
  const spec = resolveContractSpec(params.symbol);
  const evalClock =
    params.evaluationClockEpochMs ??
    (bars.length > 0 ? bars[bars.length - 1].timestampMs + params.timeframeDurationMs : Date.now());

  const seenTimestamps = new Set<number>();
  let duplicateTimestampCount = 0;
  let missingGapCount = 0;
  let invalidOhlcCount = 0;
  let causalClosedBarsCount = 0;
  const returns: number[] = [];

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (seenTimestamps.has(b.timestampMs)) duplicateTimestampCount += 1;
    seenTimestamps.add(b.timestampMs);

    if (
      b.high < Math.max(b.open, b.close) ||
      b.low > Math.min(b.open, b.close) ||
      b.open <= 0 ||
      b.close <= 0
    ) {
      invalidOhlcCount += 1;
    }

    if (isBarClosedCausal(b.timestampMs, b.timeframeDurationMs || params.timeframeDurationMs, evalClock)) {
      causalClosedBarsCount += 1;
    }

    if (i > 0) {
      const diff = b.timestampMs - bars[i - 1].timestampMs;
      if (diff > params.timeframeDurationMs * 1.5 && params.timeframeDurationMs < 86_400_000) {
        missingGapCount += 1;
      }
      if (bars[i - 1].close > 0 && b.close > 0) {
        returns.push((b.close - bars[i - 1].close) / bars[i - 1].close);
      }
    }
  }

  let outlierBarCount = 0;
  if (returns.length >= 10) {
    const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
    const variance =
      returns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / Math.max(1, returns.length - 1);
    const std = Math.sqrt(variance);
    if (std > 1e-12) {
      for (const r of returns) {
        if (Math.abs((r - mean) / std) > 4.5) outlierBarCount += 1;
      }
    }
  }

  const penalty =
    duplicateTimestampCount * 10 +
    invalidOhlcCount * 15 +
    missingGapCount * 2 +
    outlierBarCount * 1;
  const integrityScorePct = Number(Math.max(0, Math.min(100, 100 - penalty)).toFixed(1));
  const integrityStatus: MarketDataQualityReport['integrityStatus'] =
    invalidOhlcCount > 0 || duplicateTimestampCount > 2 || integrityScorePct < 75
      ? 'CONTAMINATED'
      : missingGapCount > 0 || outlierBarCount > 2
      ? 'MINOR_GAPS'
      : 'VERIFIED_INSTITUTIONAL';

  const findings: string[] = [];
  if (params.dataOrigin === 'SYNTHETIC_CONTROL_BENCHMARK') {
    findings.push('Dataset is explicitly tagged SYNTHETIC_CONTROL_BENCHMARK (non-live test sample).');
  }
  if (missingGapCount > 0) findings.push(`${missingGapCount} timestamp gap(s) detected.`);
  if (duplicateTimestampCount > 0) findings.push(`${duplicateTimestampCount} duplicate timestamp(s) detected.`);
  if (outlierBarCount > 0) findings.push(`${outlierBarCount} return outlier(s) > 4.5σ detected.`);
  if (invalidOhlcCount > 0) findings.push(`${invalidOhlcCount} OHLC boundary anomalies found.`);
  if (findings.length === 0) findings.push('Zero timestamp duplicates, zero OHLC anomalies, causal clock verified.');

  const datasetSha256 = sha256Hex(
    bars.map((b) => `${b.timestampMs}:${b.open}:${b.high}:${b.low}:${b.close}`).join('|')
  );

  return {
    datasetId: params.datasetId,
    symbol: params.symbol,
    timeframeLabel: params.timeframeLabel,
    timeframeDurationMs: params.timeframeDurationMs,
    source: params.source,
    dataOrigin: params.dataOrigin,
    collectedAtUtc: params.collectedAtUtc ?? new Date().toISOString(),
    startUtc: bars[0]?.dateUtc ?? 'N/A',
    endUtc: bars[bars.length - 1]?.dateUtc ?? 'N/A',
    totalBars: bars.length,
    missingGapCount,
    duplicateTimestampCount,
    outlierBarCount,
    invalidOhlcCount,
    causalClosedBarsCount,
    integrityStatus,
    integrityScorePct,
    contractSpec: spec,
    findings,
    datasetSha256,
  };
}

/**
 * Causal Moving Average Calculation (SMA, EMA, WMA, HMA) using only closed bars <= index t.
 */
export function computeMovingAverageSeries(
  closes: number[],
  period: number,
  variant: MaVariant
): Array<number | null> {
  const n = Math.max(1, Math.floor(period));
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < n) return out;

  if (variant === 'SMA') {
    let rolling = 0;
    for (let i = 0; i < closes.length; i++) {
      rolling += closes[i];
      if (i >= n) rolling -= closes[i - n];
      if (i >= n - 1) out[i] = rolling / n;
    }
    return out;
  }

  if (variant === 'EMA') {
    const k = 2 / (n + 1);
    let seedSum = 0;
    for (let i = 0; i < n; i++) seedSum += closes[i];
    let ema = seedSum / n;
    out[n - 1] = ema;
    for (let i = n; i < closes.length; i++) {
      ema = closes[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  if (variant === 'WMA') {
    const denom = (n * (n + 1)) / 2;
    for (let i = n - 1; i < closes.length; i++) {
      let weighted = 0;
      for (let j = 0; j < n; j++) {
        weighted += closes[i - (n - 1 - j)] * (j + 1);
      }
      out[i] = weighted / denom;
    }
    return out;
  }

  // HMA(n) = WMA(2 * WMA(n/2) - WMA(n), sqrt(n))
  const half = Math.max(1, Math.floor(n / 2));
  const sqrtN = Math.max(1, Math.round(Math.sqrt(n)));
  const wmaHalf = computeMovingAverageSeries(closes, half, 'WMA');
  const wmaFull = computeMovingAverageSeries(closes, n, 'WMA');
  const diffSeries: number[] = [];
  const validStart = n - 1;
  for (let i = validStart; i < closes.length; i++) {
    const hVal = wmaHalf[i];
    const fVal = wmaFull[i];
    diffSeries.push(hVal !== null && fVal !== null ? 2 * hVal - fVal : closes[i]);
  }
  const hmaRaw = computeMovingAverageSeries(diffSeries, sqrtN, 'WMA');
  for (let i = 0; i < hmaRaw.length; i++) {
    if (hmaRaw[i] !== null) {
      out[validStart + i] = hmaRaw[i];
    }
  }
  return out;
}

export function computeAtrSeries(bars: QrlOhlcvBar[], period = 14): number[] {
  const atr: number[] = new Array(bars.length).fill(0);
  if (bars.length === 0) return atr;
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
    trs.push(tr);
  }
  let rolling = 0;
  for (let i = 0; i < trs.length; i++) {
    rolling += trs[i];
    if (i >= period) rolling -= trs[i - period];
    atr[i] = rolling / Math.min(i + 1, period);
  }
  return atr;
}

/**
 * QRL-001: Market Regime Intelligence — separates Directional Bias, Confirmed Entry Signal,
 * and 8 Market Condition Classifications with transparent evidence & invalidating conditions.
 */
export function classifyQrlMarketRegime(params: {
  symbol: string;
  bars: QrlOhlcvBar[];
  maFastSeries: Array<number | null>;
  maSlowSeries: Array<number | null>;
  atrSeries: number[];
  barIndex: number;
}): QrlRegimeAssessment {
  const { symbol, bars, maFastSeries, maSlowSeries, atrSeries, barIndex } = params;
  const b = bars[barIndex];
  const maFast = maFastSeries[barIndex] ?? b.close;
  const maSlow = maSlowSeries[barIndex] ?? b.close;
  const prevFast = barIndex > 0 ? maFastSeries[barIndex - 1] ?? maFast : maFast;
  const prevSlow = barIndex > 0 ? maSlowSeries[barIndex - 1] ?? maSlow : maSlow;
  const atr14 = Math.max(1e-9, atrSeries[barIndex] ?? (b.high - b.low));

  const lookback = Math.min(5, barIndex);
  const slopeFast =
    lookback > 0 && maFastSeries[barIndex - lookback] !== null
      ? (maFast - (maFastSeries[barIndex - lookback] ?? maFast)) / lookback
      : 0;
  const slopeSlow =
    lookback > 0 && maSlowSeries[barIndex - lookback] !== null
      ? (maSlow - (maSlowSeries[barIndex - lookback] ?? maSlow)) / lookback
      : 0;

  const dt = maFast - maSlow;
  const prevDt = prevFast - prevSlow;
  const separationAtr = Number((dt / atr14).toFixed(4));

  const recentAtrSlice = atrSeries.slice(Math.max(0, barIndex - 30), barIndex + 1);
  const avgAtr =
    recentAtrSlice.reduce((s, v) => s + v, 0) / Math.max(1, recentAtrSlice.length);
  const atrRatio = avgAtr > 1e-9 ? atr14 / avgAtr : 1;

  const closesSlice = bars.slice(Math.max(0, barIndex - 20), barIndex + 1).map((x) => x.close);
  const er = computeKaufmanEfficiencyRatio(closesSlice, Math.min(14, Math.max(2, closesSlice.length - 1)));

  const directionalBias: QrlRegimeAssessment['directionalBias'] =
    dt > atr14 * 0.05 ? 'BULLISH' : dt < -atr14 * 0.05 ? 'BEARISH' : 'NEUTRAL';

  let confirmedEntrySignal: QrlRegimeAssessment['confirmedEntrySignal'] = 'NONE';
  if (prevDt <= 0 && dt > 0) confirmedEntrySignal = 'BUY_CONFIRMED';
  else if (prevDt >= 0 && dt < 0) confirmedEntrySignal = 'SELL_CONFIRMED';

  let regimeClassification: QrlMarketRegimeClass;
  const barRange = b.high - b.low;
  if (atrRatio > 2.25 || barRange > atr14 * 3.0) {
    regimeClassification = 'ABNORMAL_UNSTABLE';
  } else if (atrRatio >= 1.45) {
    regimeClassification = 'VOLATILITY_EXPANSION';
  } else if (atrRatio <= 0.65) {
    regimeClassification = 'VOLATILITY_CONTRACTION';
  } else if (Math.abs(separationAtr) < 0.35 || er < 0.22) {
    regimeClassification = 'SIDEWAYS';
  } else if (dt > 0) {
    regimeClassification = separationAtr >= 1.1 && slopeFast > 0 ? 'STRONG_BULLISH' : 'WEAK_BULLISH';
  } else {
    regimeClassification = separationAtr <= -1.1 && slopeFast < 0 ? 'STRONG_BEARISH' : 'WEAK_BEARISH';
  }

  const confidencePct = Number(
    Math.min(
      95,
      Math.max(
        35,
        45 + Math.min(35, Math.abs(separationAtr) * 18) + er * 20 - (regimeClassification === 'ABNORMAL_UNSTABLE' ? 25 : 0)
      )
    ).toFixed(1)
  );

  const evidence = [
    `D(t) = MA_fast (${maFast.toFixed(2)}) - MA_slow (${maSlow.toFixed(2)}) = ${dt >= 0 ? '+' : ''}${dt.toFixed(2)}`,
    `ATR(14)-normalized MA separation = ${separationAtr.toFixed(2)} ATR · Kaufman ER = ${er.toFixed(2)}`,
    `ATR ratio vs 30-bar baseline = ${atrRatio.toFixed(2)}x`,
  ];

  const supportingMeasurements: string[] = [];
  const conflictingMeasurements: string[] = [];

  if ((directionalBias === 'BULLISH' && slopeFast > 0) || (directionalBias === 'BEARISH' && slopeFast < 0)) {
    supportingMeasurements.push(`Fast MA slope (${slopeFast.toFixed(3)}/bar) aligns with ${directionalBias} bias.`);
  } else if (directionalBias !== 'NEUTRAL') {
    conflictingMeasurements.push(`Fast MA slope (${slopeFast.toFixed(3)}/bar) is decelerating against ${directionalBias} bias.`);
  }

  if (er >= 0.4) {
    supportingMeasurements.push(`Directional efficiency ER=${er.toFixed(2)} supports trend persistence.`);
  } else {
    conflictingMeasurements.push(`Low efficiency ER=${er.toFixed(2)} indicates chop / mean-reversion noise.`);
  }

  const invalidatingConditions = [
    directionalBias === 'BULLISH'
      ? `Close below slow MA (${maSlow.toFixed(2)}) or bearish D(t) <= 0 crossover invalidates bullish bias.`
      : directionalBias === 'BEARISH'
      ? `Close above slow MA (${maSlow.toFixed(2)}) or bullish D(t) >= 0 crossover invalidates bearish bias.`
      : 'Range breakout > 1.5x ATR with sustained separation ends sideways regime.',
    `ATR spike > ${(avgAtr * 2.25).toFixed(2)} transitions classification to ABNORMAL_UNSTABLE.`,
  ];

  return {
    timestampUtc: b.dateUtc,
    symbol,
    directionalBias,
    confirmedEntrySignal,
    regimeClassification,
    confidencePct,
    maFastValue: Number(maFast.toFixed(4)),
    maSlowValue: Number(maSlow.toFixed(4)),
    spreadDifferenceDt: Number(dt.toFixed(4)),
    separationAtr,
    atr14: Number(atr14.toFixed(4)),
    slopeFast: Number(slopeFast.toFixed(4)),
    slopeSlow: Number(slopeSlow.toFixed(4)),
    kaufmanEfficiencyRatio: er,
    evidence,
    supportingMeasurements,
    conflictingMeasurements,
    invalidatingConditions,
  };
}

function computeFullStatisticalMetrics(params: {
  trades: Array<{
    netPnlUsd: number;
    grossPnlUsd: number;
    holdBars: number;
    riskUsd: number;
  }>;
  equityCurveUsd: number[];
  initialCapitalUsd: number;
  totalBarsInSeries: number;
}): QrlFullStatisticalMetrics {
  const { trades, equityCurveUsd, initialCapitalUsd, totalBarsInSeries } = params;
  const totalTrades = trades.length;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let wins = 0;
  let losses = 0;
  let winSum = 0;
  let lossSumAbs = 0;
  let totalHoldBars = 0;
  let totalRiskUsd = 0;
  let curWinStreak = 0;
  let curLossStreak = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;

  for (const t of trades) {
    totalHoldBars += t.holdBars;
    totalRiskUsd += Math.max(1e-6, t.riskUsd);
    if (t.netPnlUsd > 0) {
      wins += 1;
      grossProfitUsd += t.netPnlUsd;
      winSum += t.netPnlUsd;
      curWinStreak += 1;
      curLossStreak = 0;
      if (curWinStreak > maxConsecutiveWins) maxConsecutiveWins = curWinStreak;
    } else {
      losses += 1;
      const lossAbs = Math.abs(t.netPnlUsd);
      grossLossUsd += lossAbs;
      lossSumAbs += lossAbs;
      curLossStreak += 1;
      curWinStreak = 0;
      if (curLossStreak > maxConsecutiveLosses) maxConsecutiveLosses = curLossStreak;
    }
  }

  const netProfitUsd = Number((grossProfitUsd - grossLossUsd).toFixed(2));
  const winRatePct = totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(2)) : 0;
  const averageWinUsd = wins > 0 ? Number((winSum / wins).toFixed(2)) : 0;
  const averageLossUsd = losses > 0 ? Number((lossSumAbs / losses).toFixed(2)) : 0;
  const profitFactor = computeSafeProfitFactor(grossProfitUsd, grossLossUsd);
  const expectancyUsd = totalTrades > 0 ? Number((netProfitUsd / totalTrades).toFixed(2)) : 0;
  const avgRiskUsd = totalTrades > 0 ? totalRiskUsd / totalTrades : 1;
  const expectancyR = totalTrades > 0 ? Number((expectancyUsd / avgRiskUsd).toFixed(4)) : 0;

  let peak = initialCapitalUsd;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  const periodReturns: number[] = [];

  for (let i = 0; i < equityCurveUsd.length; i++) {
    const eq = equityCurveUsd[i];
    if (eq > peak) peak = eq;
    const dd = Math.max(0, peak - eq);
    if (dd > maxDrawdownUsd) maxDrawdownUsd = dd;
    const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    if (i > 0 && equityCurveUsd[i - 1] > 0) {
      periodReturns.push((eq - equityCurveUsd[i - 1]) / equityCurveUsd[i - 1]);
    }
  }

  const meanRet =
    periodReturns.length > 0
      ? periodReturns.reduce((s, r) => s + r, 0) / periodReturns.length
      : 0;
  const stdRet =
    periodReturns.length > 1
      ? Math.sqrt(
          periodReturns.reduce((s, r) => s + Math.pow(r - meanRet, 2), 0) /
            (periodReturns.length - 1)
        )
      : 0;
  const downside = periodReturns.filter((r) => r < 0);
  const downsideDev =
    downside.length > 1
      ? Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length)
      : stdRet;

  const annFactor = Math.sqrt(Math.max(1, Math.min(252, periodReturns.length || 1)));
  const sharpeRatio = stdRet > 1e-12 ? Number(((meanRet / stdRet) * annFactor).toFixed(3)) : 0;
  const sortinoRatio =
    downsideDev > 1e-12 ? Number(((meanRet / downsideDev) * annFactor).toFixed(3)) : 0;
  const totalReturnPct = initialCapitalUsd > 0 ? (netProfitUsd / initialCapitalUsd) * 100 : 0;
  const calmarRatio =
    maxDrawdownPct > 1e-6 ? Number((totalReturnPct / maxDrawdownPct).toFixed(3)) : 0;
  const recoveryFactor =
    maxDrawdownUsd > 1e-6 ? Number((netProfitUsd / maxDrawdownUsd).toFixed(3)) : 0;
  const averageHoldBars =
    totalTrades > 0 ? Number((totalHoldBars / totalTrades).toFixed(2)) : 0;
  const exposureTimePct =
    totalBarsInSeries > 0
      ? Number(Math.min(100, (totalHoldBars / totalBarsInSeries) * 100).toFixed(2))
      : 0;
  const returnOnRiskPct =
    totalRiskUsd > 1e-6 ? Number(((netProfitUsd / totalRiskUsd) * 100).toFixed(2)) : 0;

  // Risk of ruin approximation via binomial edge factor
  const p = totalTrades > 0 ? wins / totalTrades : 0;
  const q = 1 - p;
  const payoffRatio = averageLossUsd > 0 ? averageWinUsd / averageLossUsd : 1;
  const edge = p * payoffRatio - q;
  const riskOfRuinPct =
    totalTrades === 0
      ? 0
      : edge <= 0
      ? 99.9
      : Number((Math.pow(Math.max(0, (1 - edge) / (1 + edge)), 10) * 100).toFixed(2));

  return {
    netProfitUsd,
    netProfitUgx: Math.round(netProfitUsd * QRL_USD_TO_UGX_RATE),
    grossProfitUsd: Number(grossProfitUsd.toFixed(2)),
    grossLossUsd: Number(grossLossUsd.toFixed(2)),
    totalTrades,
    winningTrades: wins,
    losingTrades: losses,
    winRatePct,
    averageWinUsd,
    averageLossUsd,
    profitFactor,
    expectancyUsd,
    expectancyR,
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    maxDrawdownUsd: Number(maxDrawdownUsd.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    recoveryFactor,
    maxConsecutiveWins,
    maxConsecutiveLosses,
    averageHoldBars,
    exposureTimePct,
    returnOnRiskPct,
    riskOfRuinPct,
  };
}

function buildCostWaterfall(params: {
  trades: Array<{
    grossPnlUsd: number;
    commissionUsd: number;
    spreadCostUsd: number;
    slippageUsd: number;
    swapCarryUsd: number;
  }>;
  spreadAssumption: string;
  commissionAssumption: string;
  slippageAssumption: string;
  swapAssumption: string;
}): QrlCostAttributionWaterfall {
  let stage1Gross = 0;
  let totalComm = 0;
  let totalSpread = 0;
  let totalSlip = 0;
  let totalSwap = 0;

  for (const t of params.trades) {
    stage1Gross += t.grossPnlUsd;
    totalComm += t.commissionUsd;
    totalSpread += t.spreadCostUsd;
    totalSlip += t.slippageUsd;
    totalSwap += t.swapCarryUsd;
  }

  const stage2 = stage1Gross - totalComm;
  const stage3 = stage2 - totalSpread;
  const stage4 = stage3 - totalSlip;
  const stage5 = stage4 - totalSwap;
  const totalCostDragUsd = totalComm + totalSpread + totalSlip + totalSwap;
  const denom = Math.abs(stage1Gross) > 1e-6 ? Math.abs(stage1Gross) : 1;

  return {
    totalTrades: params.trades.length,
    stage1GrossPnlUsd: Number(stage1Gross.toFixed(2)),
    stage2AfterCommissionsUsd: Number(stage2.toFixed(2)),
    stage3AfterSpreadsUsd: Number(stage3.toFixed(2)),
    stage4AfterSlippageUsd: Number(stage4.toFixed(2)),
    stage5AfterSwapCarryUsd: Number(stage5.toFixed(2)),
    stage6NetAllCostsUsd: Number(stage5.toFixed(2)),
    totalCommissionsUsd: Number(totalComm.toFixed(2)),
    totalSpreadCostUsd: Number(totalSpread.toFixed(2)),
    totalSlippageCostUsd: Number(totalSlip.toFixed(2)),
    totalSwapCarryUsd: Number(totalSwap.toFixed(2)),
    totalCostDragUsd: Number(totalCostDragUsd.toFixed(2)),
    totalCostDragUgx: Math.round(totalCostDragUsd * QRL_USD_TO_UGX_RATE),
    stage6NetAllCostsUgx: Math.round(stage5 * QRL_USD_TO_UGX_RATE),
    costDragPctOfGross: Number(((totalCostDragUsd / denom) * 100).toFixed(2)),
    profitabilityFlippedNegative: stage1Gross > 0 && stage5 <= 0,
    explicitCostAssumptions: {
      spreadAssumption: params.spreadAssumption,
      commissionAssumption: params.commissionAssumption,
      slippageAssumption: params.slippageAssumption,
      swapAssumption: params.swapAssumption,
    },
  };
}

/**
 * QRL-003: Randomized Directional Benchmark (>= 10,000 simulations default)
 * Preserves exact entry bar indices, hold exit / SL / TP rules, sizing, and friction schedule,
 * randomizing only trade direction (50/50 BUY vs SELL) across N runs.
 */
export function runRandomizedDirectionalBenchmark(params: {
  bars: QrlOhlcvBar[];
  entryWindows: Array<{
    entryBarIndex: number;
    exitBarIndex: number;
    slDistancePrice: number;
    tpDistancePrice: number;
    totalCostUsd: number;
    units: number;
  }>;
  observedNetProfitUsd: number;
  observedSharpe: number;
  observedProfitFactor: number;
  numSimulations?: number;
  seed?: number;
}): QrlRandomizedBenchmarkResult {
  const N = Math.max(100, Math.min(10_000, Math.floor(params.numSimulations ?? 10_000)));
  const seed = params.seed ?? 4201;
  const rng = createSeededRng(seed);

  // Precompute exact Long & Short payoff for every entry window so 10,000 sims execute in < 40ms
  const precomputedWindows = params.entryWindows.map((w) => {
    const entryBar = params.bars[w.entryBarIndex];
    const entryMid = entryBar.close;

    const evalSide = (isBuy: boolean): number => {
      const stopPrice = isBuy ? entryMid - w.slDistancePrice : entryMid + w.slDistancePrice;
      const tpPrice = isBuy ? entryMid + w.tpDistancePrice : entryMid - w.tpDistancePrice;
      let rawExit = params.bars[w.exitBarIndex].close;
      for (let i = w.entryBarIndex + 1; i <= w.exitBarIndex; i++) {
        const b = params.bars[i];
        if (isBuy) {
          if (b.low <= stopPrice) {
            rawExit = Math.min(b.open, stopPrice);
            break;
          }
          if (b.high >= tpPrice) {
            rawExit = tpPrice;
            break;
          }
        } else {
          if (b.high >= stopPrice) {
            rawExit = Math.max(b.open, stopPrice);
            break;
          }
          if (b.low <= tpPrice) {
            rawExit = tpPrice;
            break;
          }
        }
      }
      const gross = (isBuy ? rawExit - entryMid : entryMid - rawExit) * w.units;
      return gross - w.totalCostUsd;
    };

    return {
      buyNet: evalSide(true),
      sellNet: evalSide(false),
    };
  });

  const simNets: number[] = new Array(N);
  const simSharpes: number[] = new Array(N);
  let countNetGeObserved = 0;
  let countSharpeGeObserved = 0;
  const m = precomputedWindows.length;

  for (let s = 0; s < N; s++) {
    let sum = 0;
    let sumSq = 0;
    for (let j = 0; j < m; j++) {
      const pnl = rng() >= 0.5 ? precomputedWindows[j].buyNet : precomputedWindows[j].sellNet;
      sum += pnl;
      sumSq += pnl * pnl;
    }
    simNets[s] = sum;
    const mean = m > 0 ? sum / m : 0;
    const varP = m > 1 ? Math.max(0, (sumSq - m * mean * mean) / (m - 1)) : 0;
    const std = Math.sqrt(varP);
    const sharpe = std > 1e-9 ? (mean / std) * Math.sqrt(Math.max(1, m)) : 0;
    simSharpes[s] = sharpe;
    if (sum >= params.observedNetProfitUsd) countNetGeObserved += 1;
    if (sharpe >= params.observedSharpe) countSharpeGeObserved += 1;
  }

  const sorted = [...simNets].sort((a, b) => a - b);
  const pctAt = (q: number) => Number((sorted[Math.min(N - 1, Math.floor(q * (N - 1)))] ?? 0).toFixed(2));
  const randomMean = simNets.reduce((a, b) => a + b, 0) / N;
  const randomVar =
    simNets.reduce((a, b) => a + Math.pow(b - randomMean, 2), 0) / Math.max(1, N - 1);
  const randomStd = Math.sqrt(randomVar);
  const randomMeanSharpe = simSharpes.reduce((a, b) => a + b, 0) / N;

  const pNet = Number(((1 + countNetGeObserved) / (1 + N)).toFixed(4));
  const pSharpe = Number(((1 + countSharpeGeObserved) / (1 + N)).toFixed(4));
  const zScore =
    randomStd > 1e-9
      ? Number(((params.observedNetProfitUsd - randomMean) / randomStd).toFixed(3))
      : 0;
  const beatsRandomAtAlpha05 = pNet < 0.05 && params.observedNetProfitUsd > 0;

  return {
    benchmarkId: `RND-${N}-${seed}`,
    numSimulations: N,
    seed,
    observedNetProfitUsd: params.observedNetProfitUsd,
    observedSharpe: params.observedSharpe,
    observedProfitFactor: params.observedProfitFactor,
    randomMeanNetProfitUsd: Number(randomMean.toFixed(2)),
    randomStdNetProfitUsd: Number(randomStd.toFixed(2)),
    randomMeanSharpe: Number(randomMeanSharpe.toFixed(3)),
    randomPercentilesNetProfitUsd: {
      p05: pctAt(0.05),
      p25: pctAt(0.25),
      p50: pctAt(0.5),
      p75: pctAt(0.75),
      p95: pctAt(0.95),
    },
    empiricalPValueNetProfit: pNet,
    empiricalPValueSharpe: pSharpe,
    zScoreVsRandomNull: zScore,
    beatsRandomAtAlpha05,
    conclusion: beatsRandomAtAlpha05
      ? `Observed net profit ($${params.observedNetProfitUsd.toFixed(2)}) outperforms ${((1 - pNet) * 100).toFixed(1)}% of ${N.toLocaleString()} matched random-direction runs (p=${pNet}).`
      : `Null hypothesis NOT rejected: observed strategy does not statistically beat random directional guessing at alpha=0.05 (p=${pNet}).`,
  };
}

function runBootstrapMonteCarlo(params: {
  tradePnlsUsd: number[];
  initialCapitalUsd: number;
  iterations?: number;
  seed?: number;
}): QrlMonteCarloSummary {
  const iterations = Math.max(100, Math.min(2000, params.iterations ?? 1000));
  const seed = params.seed ?? 9911;
  const rng = createSeededRng(seed);
  const n = params.tradePnlsUsd.length;
  if (n === 0) {
    return {
      iterations,
      seed,
      p05NetProfitUsd: 0,
      p50NetProfitUsd: 0,
      p95NetProfitUsd: 0,
      p95MaxDrawdownPct: 0,
      probabilityOfProfitPct: 0,
      riskOfRuin20PctDdPct: 0,
    };
  }

  const nets: number[] = [];
  const maxDds: number[] = [];
  let profitableCount = 0;
  let ruinCount = 0;

  for (let i = 0; i < iterations; i++) {
    let equity = params.initialCapitalUsd;
    let peak = equity;
    let maxDdPct = 0;
    for (let k = 0; k < n; k++) {
      const idx = Math.floor(rng() * n);
      equity += params.tradePnlsUsd[idx];
      if (equity > peak) peak = equity;
      const ddPct = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (ddPct > maxDdPct) maxDdPct = ddPct;
    }
    const net = equity - params.initialCapitalUsd;
    nets.push(net);
    maxDds.push(maxDdPct);
    if (net > 0) profitableCount += 1;
    if (maxDdPct >= 20) ruinCount += 1;
  }

  nets.sort((a, b) => a - b);
  maxDds.sort((a, b) => a - b);

  return {
    iterations,
    seed,
    p05NetProfitUsd: Number(nets[Math.floor(0.05 * (iterations - 1))].toFixed(2)),
    p50NetProfitUsd: Number(nets[Math.floor(0.50 * (iterations - 1))].toFixed(2)),
    p95NetProfitUsd: Number(nets[Math.floor(0.95 * (iterations - 1))].toFixed(2)),
    p95MaxDrawdownPct: Number(maxDds[Math.floor(0.95 * (iterations - 1))].toFixed(2)),
    probabilityOfProfitPct: Number(((profitableCount / iterations) * 100).toFixed(1)),
    riskOfRuin20PctDdPct: Number(((ruinCount / iterations) * 100).toFixed(1)),
  };
}

/**
 * Engine 2 + QRL-001 + QRL-003 + Execution Cost Waterfall + Test Spec 1 (`MA44 / MA332`)
 */
export function evaluateMovingAverageResearch(params: {
  symbol: string;
  timeframeLabel?: string;
  timeframeDurationMs?: number;
  bars: QrlOhlcvBar[];
  dataOrigin: 'REAL_HISTORICAL_DATASET' | 'SYNTHETIC_CONTROL_BENCHMARK';
  source: string;
  datasetId: string;
  fastPeriod?: number;
  slowPeriod?: number;
  maVariant?: MaVariant;
  initialCapitalUsd?: number;
  lotSize?: number;
  slippageBps?: number;
  numRandomSimulations?: number;
  seed?: number;
}): QrlMaResearchReport {
  const fastPeriod = Math.max(2, Math.floor(params.fastPeriod ?? 44));
  const slowPeriod = Math.max(fastPeriod + 1, Math.floor(params.slowPeriod ?? 332));
  const maVariant: MaVariant = params.maVariant ?? 'SMA';
  const initialCapitalUsd = params.initialCapitalUsd ?? 100_000;
  const lotSize = Math.max(0.01, params.lotSize ?? 0.25);
  const timeframeDurationMs =
    params.timeframeDurationMs ?? params.bars[0]?.timeframeDurationMs ?? 300_000;
  const timeframeLabel = params.timeframeLabel ?? (timeframeDurationMs === 300_000 ? '5M' : '1D');
  const slippageBps = params.slippageBps ?? 1.2;

  const spec = resolveContractSpec(params.symbol);
  const units = lotSize * spec.contractSizeUnits;
  const dataQuality = auditMarketDataQuality({
    datasetId: params.datasetId,
    symbol: params.symbol,
    timeframeLabel,
    timeframeDurationMs,
    source: params.source,
    dataOrigin: params.dataOrigin,
    bars: params.bars,
  });

  const runMaBacktestPass = (fPeriod: number, sPeriod: number, variant: MaVariant) => {
    const closes = params.bars.map((b) => b.close);
    const maFast = computeMovingAverageSeries(closes, fPeriod, variant);
    const maSlow = computeMovingAverageSeries(closes, sPeriod, variant);
    const atr = computeAtrSeries(params.bars, 14);

    let buyCrosses = 0;
    let sellCrosses = 0;
    const rawTrades: Array<{
      tradeId: string;
      side: 'BUY' | 'SELL';
      entryBarIndex: number;
      exitBarIndex: number;
      entryTimeUtc: string;
      exitTimeUtc: string;
      entryPrice: number;
      exitPrice: number;
      holdBars: number;
      riskUsd: number;
      grossPnlUsd: number;
      commissionUsd: number;
      spreadCostUsd: number;
      slippageUsd: number;
      swapCarryUsd: number;
      totalCostUsd: number;
      netPnlUsd: number;
      maeUsd: number;
      mfeUsd: number;
    }> = [];

    let openTrade: {
      side: 'BUY' | 'SELL';
      entryBarIndex: number;
      entryPrice: number;
      stopPrice: number;
      slDistance: number;
      spreadCostUsd: number;
    } | null = null;

    const equityCurveUsd: number[] = [initialCapitalUsd];
    let runningEquity = initialCapitalUsd;

    for (let t = sPeriod; t < params.bars.length; t++) {
      const fCur = maFast[t];
      const sCur = maSlow[t];
      const fPrev = maFast[t - 1];
      const sPrev = maSlow[t - 1];
      if (fCur === null || sCur === null || fPrev === null || sPrev === null) continue;

      const dt = fCur - sCur;
      const prevDt = fPrev - sPrev;
      const isBuyCross = prevDt <= 0 && dt > 0;
      const isSellCross = prevDt >= 0 && dt < 0;

      if (isBuyCross) buyCrosses += 1;
      if (isSellCross) sellCrosses += 1;

      const bar = params.bars[t];
      const spreadPx = bar.spreadPrice ?? spec.baseSpreadPrice;

      let shouldClose = false;
      let rawExitMid = bar.close;

      if (openTrade) {
        if (openTrade.side === 'BUY') {
          if (bar.low <= openTrade.stopPrice) {
            shouldClose = true;
            rawExitMid = Math.min(bar.open, openTrade.stopPrice);
          } else if (isSellCross || t === params.bars.length - 1) {
            shouldClose = true;
            rawExitMid = bar.close;
          }
        } else {
          if (bar.high >= openTrade.stopPrice) {
            shouldClose = true;
            rawExitMid = Math.max(bar.open, openTrade.stopPrice);
          } else if (isBuyCross || t === params.bars.length - 1) {
            shouldClose = true;
            rawExitMid = bar.close;
          }
        }
      }

      if (openTrade && shouldClose) {
        const entryBar = params.bars[openTrade.entryBarIndex];
        const execEntry = resolveExecutableQuote(
          openTrade.entryPrice,
          entryBar.spreadPrice ?? spec.baseSpreadPrice,
          openTrade.side
        );
        const execExit = resolveExecutableQuote(
          rawExitMid,
          spreadPx,
          openTrade.side === 'BUY' ? 'SELL' : 'BUY'
        );

        const grossPnlUsd =
          (openTrade.side === 'BUY'
            ? rawExitMid - openTrade.entryPrice
            : openTrade.entryPrice - rawExitMid) * units;
        const spreadCostUsd =
          Math.abs((execEntry - openTrade.entryPrice) * units) +
          Math.abs((rawExitMid - execExit) * units);
        const commissionUsd = spec.commissionPerLotRoundTripUsd * lotSize;
        const slippageUsd =
          (openTrade.entryPrice * (slippageBps / 10_000) * units) / Math.max(1, spec.contractSizeUnits / 10) * 0.25;

        // Rollover carry across held nights (incl. Wednesday 3x swap rollover)
        const startDay = Math.floor(entryBar.timestampMs / 86_400_000);
        const endDay = Math.floor(bar.timestampMs / 86_400_000);
        let swapCarryUsd = 0;
        for (let d = startDay + 1; d <= endDay; d++) {
          const dayMs = d * 86_400_000;
          const wedMult = new Date(dayMs).getUTCDay() === 3 ? 3 : 1;
          const baseDaily =
            (openTrade.side === 'BUY' ? spec.dailySwapLongUsdPerLot : spec.dailySwapShortUsdPerLot) *
            lotSize;
          swapCarryUsd += baseDaily * wedMult;
        }
        const swapCostAbs = Math.abs(swapCarryUsd);
        const totalCostUsd = commissionUsd + spreadCostUsd + slippageUsd + swapCostAbs;
        const netPnlUsd = grossPnlUsd - totalCostUsd;

        let maeUsd = 0;
        let mfeUsd = 0;
        for (let k = openTrade.entryBarIndex; k <= t; k++) {
          const kb = params.bars[k];
          const fav =
            openTrade.side === 'BUY'
              ? (kb.high - openTrade.entryPrice) * units
              : (openTrade.entryPrice - kb.low) * units;
          const adv =
            openTrade.side === 'BUY'
              ? (openTrade.entryPrice - kb.low) * units
              : (kb.high - openTrade.entryPrice) * units;
          if (fav > mfeUsd) mfeUsd = fav;
          if (adv > maeUsd) maeUsd = adv;
        }

        runningEquity += netPnlUsd;
        equityCurveUsd.push(Number(runningEquity.toFixed(2)));

        rawTrades.push({
          tradeId: `QRL-MA-${rawTrades.length + 1}`,
          side: openTrade.side,
          entryBarIndex: openTrade.entryBarIndex,
          exitBarIndex: t,
          entryTimeUtc: entryBar.dateUtc,
          exitTimeUtc: bar.dateUtc,
          entryPrice: openTrade.entryPrice,
          exitPrice: rawExitMid,
          holdBars: Math.max(1, t - openTrade.entryBarIndex),
          riskUsd: Math.max(1, openTrade.slDistance * units),
          grossPnlUsd: Number(grossPnlUsd.toFixed(2)),
          commissionUsd: Number(commissionUsd.toFixed(2)),
          spreadCostUsd: Number(spreadCostUsd.toFixed(2)),
          slippageUsd: Number(slippageUsd.toFixed(2)),
          swapCarryUsd: Number(swapCostAbs.toFixed(2)),
          totalCostUsd: Number(totalCostUsd.toFixed(2)),
          netPnlUsd: Number(netPnlUsd.toFixed(2)),
          maeUsd: Number(maeUsd.toFixed(2)),
          mfeUsd: Number(mfeUsd.toFixed(2)),
        });
        openTrade = null;
      }

      if (!openTrade && (isBuyCross || isSellCross) && t < params.bars.length - 1) {
        const slDistance = Math.max(spec.tickSize * 20, atr[t] * 2.2);
        const side: 'BUY' | 'SELL' = isBuyCross ? 'BUY' : 'SELL';
        openTrade = {
          side,
          entryBarIndex: t,
          entryPrice: bar.close,
          stopPrice: side === 'BUY' ? bar.close - slDistance : bar.close + slDistance,
          slDistance,
          spreadCostUsd: spreadPx * units,
        };
      }
    }

    const metrics = computeFullStatisticalMetrics({
      trades: rawTrades,
      equityCurveUsd,
      initialCapitalUsd,
      totalBarsInSeries: params.bars.length,
    });

    return { maFast, maSlow, atr, rawTrades, equityCurveUsd, metrics, buyCrosses, sellCrosses };
  };

  const primary = runMaBacktestPass(fastPeriod, slowPeriod, maVariant);
  const costWaterfall = buildCostWaterfall({
    trades: primary.rawTrades,
    spreadAssumption: `${spec.baseSpreadPrice} price units base spread (${lotSize} lot)`,
    commissionAssumption: `$${spec.commissionPerLotRoundTripUsd}/lot round-trip`,
    slippageAssumption: `${slippageBps} bps baseline market impact`,
    swapAssumption: `Long $${spec.dailySwapLongUsdPerLot}/lot · Short $${spec.dailySwapShortUsdPerLot}/lot · Wed 3x rollover`,
  });

  const lastIdx = Math.max(0, params.bars.length - 1);
  const latestRegime = classifyQrlMarketRegime({
    symbol: params.symbol,
    bars: params.bars,
    maFastSeries: primary.maFast,
    maSlowSeries: primary.maSlow,
    atrSeries: primary.atr,
    barIndex: lastIdx,
  });

  const randomizedBenchmark = runRandomizedDirectionalBenchmark({
    bars: params.bars,
    entryWindows: primary.rawTrades.map((tr) => ({
      entryBarIndex: tr.entryBarIndex,
      exitBarIndex: tr.exitBarIndex,
      slDistancePrice: Math.max(spec.tickSize * 20, primary.atr[tr.entryBarIndex] * 2.2),
      tpDistancePrice: Math.max(spec.tickSize * 40, primary.atr[tr.entryBarIndex] * 4.4),
      totalCostUsd: tr.totalCostUsd,
      units,
    })),
    observedNetProfitUsd: primary.metrics.netProfitUsd,
    observedSharpe: primary.metrics.sharpeRatio,
    observedProfitFactor: primary.metrics.profitFactor,
    numSimulations: params.numRandomSimulations ?? 10_000,
    seed: params.seed ?? 4201,
  });

  const monteCarlo = runBootstrapMonteCarlo({
    tradePnlsUsd: primary.rawTrades.map((t) => t.netPnlUsd),
    initialCapitalUsd,
    iterations: 1000,
    seed: (params.seed ?? 4201) + 7,
  });

  const sweepCandidates: Array<[number, number]> = [
    [22, 200],
    [34, 260],
    [44, 332],
    [55, 400],
  ];
  const parameterSweep: QrlMaSweepPoint[] = sweepCandidates
    .filter(([, s]) => s < params.bars.length)
    .map(([f, s]) => {
      const res = runMaBacktestPass(f, s, maVariant);
      return {
        fastPeriod: f,
        slowPeriod: s,
        variant: maVariant,
        trades: res.metrics.totalTrades,
        winRatePct: res.metrics.winRatePct,
        netProfitUsd: res.metrics.netProfitUsd,
        profitFactor: res.metrics.profitFactor,
        sharpeRatio: res.metrics.sharpeRatio,
        maxDrawdownPct: res.metrics.maxDrawdownPct,
      };
    });

  const lastBar = params.bars[lastIdx];
  const halfSp = (lastBar?.spreadPrice ?? spec.baseSpreadPrice) / 2;
  const micropriceSnapshot = lastBar
    ? computeMicroprice(lastBar.close - halfSp, lastBar.close + halfSp, 12, 10)
    : 0;

  const manifestSha256 = sha256Hex(
    JSON.stringify({
      datasetSha256: dataQuality.datasetSha256,
      fastPeriod,
      slowPeriod,
      maVariant,
      netProfitUsd: primary.metrics.netProfitUsd,
      pVal: randomizedBenchmark.empiricalPValueNetProfit,
    })
  );

  return {
    reportId: `QRL-MA-${manifestSha256.slice(0, 10).toUpperCase()}`,
    symbol: params.symbol,
    timeframeLabel,
    maVariant,
    fastPeriod,
    slowPeriod,
    initialCapitalUsd,
    lotSize,
    dataQuality,
    latestRegime,
    metrics: primary.metrics,
    costWaterfall,
    randomizedBenchmark,
    monteCarlo,
    parameterSweep,
    signalsSummary: {
      totalBuyCrosses: primary.buyCrosses,
      totalSellCrosses: primary.sellCrosses,
      micropriceSnapshot,
      kaufmanEr: latestRegime.kaufmanEfficiencyRatio,
    },
    tradesSample: primary.rawTrades.slice(-30).map((t) => ({
      tradeId: t.tradeId,
      side: t.side,
      entryTimeUtc: t.entryTimeUtc,
      exitTimeUtc: t.exitTimeUtc,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      holdBars: t.holdBars,
      grossPnlUsd: t.grossPnlUsd,
      totalCostUsd: t.totalCostUsd,
      netPnlUsd: t.netPnlUsd,
      maeUsd: t.maeUsd,
      mfeUsd: t.mfeUsd,
    })),
    equityCurveUsd: primary.equityCurveUsd,
    liveTradingEnabled: false,
    manifestSha256,
  };
}

/**
 * QRL-002: Adaptive Hedging & Basket Risk Research Simulator (Models A–F).
 * Strictly enforces max positions, max gross exposure, basket stop-loss, cooldown,
 * and forbids unbounded martingale lot escalation.
 */
export function simulateHedgingBasketModels(params: {
  symbol: string;
  bars: QrlOhlcvBar[];
  initialCapitalUsd?: number;
  baseLotSize?: number;
  leverage?: number;
  maxPositionsPerBasket?: number;
  maxGrossExposureLots?: number;
  basketStopLossUsd?: number;
  cooldownBarsAfterClose?: number;
}): QrlHedgingSuiteReport {
  const spec = resolveContractSpec(params.symbol);
  const initialCapitalUsd = params.initialCapitalUsd ?? 100_000;
  const baseLot = Math.max(0.01, Math.min(0.5, params.baseLotSize ?? 0.1));
  const leverage = Math.max(1, Math.min(spec.leverageCap, params.leverage ?? 20));
  const maxPositionsPerBasket = Math.max(1, Math.min(5, params.maxPositionsPerBasket ?? 4));
  const maxGrossExposureLots = Math.max(baseLot, Math.min(2.0, params.maxGrossExposureLots ?? 0.6));
  const basketStopLossUsd = Math.max(250, params.basketStopLossUsd ?? initialCapitalUsd * 0.04);
  const cooldownBarsAfterClose = Math.max(1, params.cooldownBarsAfterClose ?? 6);
  const maxSpreadPrice = spec.baseSpreadPrice * 4;

  const closes = params.bars.map((b) => b.close);
  const maFast = computeMovingAverageSeries(closes, 20, 'EMA');
  const maSlow = computeMovingAverageSeries(closes, 60, 'EMA');
  const atr = computeAtrSeries(params.bars, 14);

  const modelsMeta: Array<{ id: QrlHedgingModelId; label: string }> = [
    { id: 'MODEL_A_SINGLE_POSITION', label: 'Model A · Single-Position Baseline' },
    { id: 'MODEL_B_MULTI_LAYER', label: 'Model B · Capped Multi-Layer Grid' },
    { id: 'MODEL_C_OPPOSITE_HEDGE', label: 'Model C · Opposite-Direction Hedge' },
    { id: 'MODEL_D_BASKET_PROFIT', label: 'Model D · Net Basket Target Closure' },
    { id: 'MODEL_E_ADAPTIVE_STOP', label: 'Model E · Adaptive ATR Stop & Trailing' },
    { id: 'MODEL_F_COMBINED_HEDGE_LAYER', label: 'Model F · Combined Hedging & Bounded Layering' },
  ];

  const simulateOneModel = (modelId: QrlHedgingModelId, modelLabel: string): QrlHedgingBasketModelResult => {
    interface BasketLeg {
      side: 'BUY' | 'SELL';
      lots: number;
      entryPrice: number;
      entryBarIndex: number;
      stopPrice: number;
    }

    let legs: BasketLeg[] = [];
    let equity = initialCapitalUsd;
    let peakEquity = equity;
    let maxDdUsd = 0;
    let maxDdPct = 0;
    let peakMaeUsd = 0;
    let peakMfeUsd = 0;
    let maxPositionsUsed = 0;
    let maxGrossLots = 0;
    let maxNetLots = 0;
    let peakBuyLots = 0;
    let peakSellLots = 0;
    let marginPeakPct = 0;
    let basketClosesCount = 0;
    let basketStopTriggersCount = 0;
    let cooldownRemaining = 0;
    let recoveryTotalBars = 0;
    let drawdownStartBar: number | null = null;
    let recoveryCount = 0;
    let lastBuyWeightedAvg: number | null = null;
    let lastSellWeightedAvg: number | null = null;

    for (let i = 60; i < params.bars.length; i++) {
      const b = params.bars[i];
      const f = maFast[i] ?? b.close;
      const s = maSlow[i] ?? b.close;
      const curAtr = Math.max(spec.tickSize * 10, atr[i] ?? 1.0);
      const spreadPx = b.spreadPrice ?? spec.baseSpreadPrice;

      if (cooldownRemaining > 0) cooldownRemaining -= 1;

      // Compute live floating basket PnL & exposure
      let floatingPnlUsd = 0;
      let buyLots = 0;
      let sellLots = 0;
      let buyNotionalPx = 0;
      let sellNotionalPx = 0;

      for (const leg of legs) {
        const units = leg.lots * spec.contractSizeUnits;
        const delta = leg.side === 'BUY' ? b.close - leg.entryPrice : leg.entryPrice - b.close;
        floatingPnlUsd += delta * units;
        if (leg.side === 'BUY') {
          buyLots += leg.lots;
          buyNotionalPx += leg.lots * leg.entryPrice;
        } else {
          sellLots += leg.lots;
          sellNotionalPx += leg.lots * leg.entryPrice;
        }
      }

      if (buyLots > 0) lastBuyWeightedAvg = Number((buyNotionalPx / buyLots).toFixed(2));
      if (sellLots > 0) lastSellWeightedAvg = Number((sellNotionalPx / sellLots).toFixed(2));

      const grossLots = buyLots + sellLots;
      const netLots = Math.abs(buyLots - sellLots);
      if (legs.length > maxPositionsUsed) maxPositionsUsed = legs.length;
      if (grossLots > maxGrossLots) maxGrossLots = grossLots;
      if (netLots > maxNetLots) maxNetLots = netLots;
      if (buyLots > peakBuyLots) peakBuyLots = buyLots;
      if (sellLots > peakSellLots) peakSellLots = sellLots;

      if (floatingPnlUsd < -peakMaeUsd) peakMaeUsd = Math.abs(floatingPnlUsd);
      if (floatingPnlUsd > peakMfeUsd) peakMfeUsd = floatingPnlUsd;

      const curMtmEquity = equity + floatingPnlUsd;
      const marginReqUsd = (grossLots * spec.contractSizeUnits * b.close) / leverage;
      const marginPct = curMtmEquity > 1 ? (marginReqUsd / curMtmEquity) * 100 : 100;
      if (marginPct > marginPeakPct) marginPeakPct = marginPct;

      if (curMtmEquity > peakEquity) {
        peakEquity = curMtmEquity;
        if (drawdownStartBar !== null) {
          recoveryTotalBars += i - drawdownStartBar;
          recoveryCount += 1;
          drawdownStartBar = null;
        }
      } else {
        const dd = peakEquity - curMtmEquity;
        if (dd > 0 && drawdownStartBar === null) drawdownStartBar = i;
        if (dd > maxDdUsd) maxDdUsd = dd;
        const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : 0;
        if (ddPct > maxDdPct) maxDdPct = ddPct;
      }

      const basketTpUsd =
        modelId === 'MODEL_D_BASKET_PROFIT' || modelId === 'MODEL_F_COMBINED_HEDGE_LAYER'
          ? 220
          : 180;

      // Adaptive trailing stop update for Model E & F
      if (
        (modelId === 'MODEL_E_ADAPTIVE_STOP' || modelId === 'MODEL_F_COMBINED_HEDGE_LAYER') &&
        legs.length > 0
      ) {
        for (const leg of legs) {
          if (leg.side === 'BUY') {
            const candidate = b.close - curAtr * 1.8;
            if (candidate > leg.stopPrice) leg.stopPrice = candidate;
          } else {
            const candidate = b.close + curAtr * 1.8;
            if (candidate < leg.stopPrice) leg.stopPrice = candidate;
          }
        }
      }

      // Check individual stop hits (Models A & E)
      if (modelId === 'MODEL_A_SINGLE_POSITION' || modelId === 'MODEL_E_ADAPTIVE_STOP') {
        const surviving: BasketLeg[] = [];
        for (const leg of legs) {
          const hitStop = leg.side === 'BUY' ? b.low <= leg.stopPrice : b.high >= leg.stopPrice;
          if (hitStop) {
            const fillPx = leg.stopPrice;
            const units = leg.lots * spec.contractSizeUnits;
            const gross = (leg.side === 'BUY' ? fillPx - leg.entryPrice : leg.entryPrice - fillPx) * units;
            const cost = (spec.commissionPerLotRoundTripUsd + spreadPx * spec.contractSizeUnits) * leg.lots;
            equity += gross - cost;
            basketStopTriggersCount += 1;
          } else {
            surviving.push(leg);
          }
        }
        legs = surviving;
      }

      // Check basket TP / basket SL closure
      if (legs.length > 0 && (floatingPnlUsd >= basketTpUsd || floatingPnlUsd <= -basketStopLossUsd || i === params.bars.length - 1)) {
        const totalCost = legs.reduce(
          (acc, leg) =>
            acc + (spec.commissionPerLotRoundTripUsd + spreadPx * spec.contractSizeUnits) * leg.lots,
          0
        );
        equity += floatingPnlUsd - totalCost;
        if (floatingPnlUsd <= -basketStopLossUsd) basketStopTriggersCount += 1;
        else basketClosesCount += 1;
        legs = [];
        cooldownRemaining = cooldownBarsAfterClose;
        continue;
      }

      // Entry / Layering / Hedging rules strictly obeying guardrails & zero martingale
      if (cooldownRemaining === 0 && spreadPx <= maxSpreadPrice) {
        const signalSide: 'BUY' | 'SELL' = f >= s ? 'BUY' : 'SELL';
        const capLots =
          modelId === 'MODEL_A_SINGLE_POSITION' ? 1 : maxPositionsPerBasket;

        if (legs.length === 0) {
          legs.push({
            side: signalSide,
            lots: baseLot,
            entryPrice: b.close,
            entryBarIndex: i,
            stopPrice: signalSide === 'BUY' ? b.close - curAtr * 2.0 : b.close + curAtr * 2.0,
          });
        } else if (
          legs.length < capLots &&
          grossLots + baseLot <= maxGrossExposureLots + 1e-9
        ) {
          const lead = legs[0];
          const adverseMove =
            lead.side === 'BUY' ? lead.entryPrice - b.close : b.close - lead.entryPrice;

          // Opposite-direction hedge for Model C & F when drawdown reaches 1.4x ATR
          if (
            (modelId === 'MODEL_C_OPPOSITE_HEDGE' || modelId === 'MODEL_F_COMBINED_HEDGE_LAYER') &&
            adverseMove >= curAtr * 1.4 &&
            (buyLots === 0 || sellLots === 0)
          ) {
            const hedgeSide: 'BUY' | 'SELL' = lead.side === 'BUY' ? 'SELL' : 'BUY';
            legs.push({
              side: hedgeSide,
              lots: baseLot, // Strictly bounded (no martingale escalation)
              entryPrice: b.close,
              entryBarIndex: i,
              stopPrice: hedgeSide === 'BUY' ? b.close - curAtr * 2.0 : b.close + curAtr * 2.0,
            });
          } else if (
            (modelId === 'MODEL_B_MULTI_LAYER' ||
              modelId === 'MODEL_D_BASKET_PROFIT' ||
              modelId === 'MODEL_F_COMBINED_HEDGE_LAYER') &&
            adverseMove >= curAtr * 1.6 * legs.length
          ) {
            legs.push({
              side: lead.side,
              lots: baseLot, // Strictly bounded flat lot (no martingale escalation)
              entryPrice: b.close,
              entryBarIndex: i,
              stopPrice: lead.side === 'BUY' ? b.close - curAtr * 2.2 : b.close + curAtr * 2.2,
            });
          }
        }
      }
    }

    const netProfitUsd = Number((equity - initialCapitalUsd).toFixed(2));
    const marginExhaustionStressPassed = marginPeakPct < 60 && maxDdPct < 15;

    return {
      modelId,
      modelLabel,
      martingaleForbiddenVerified: true,
      maxPositionsUsed,
      maxGrossExposureLots: Number(maxGrossLots.toFixed(2)),
      maxNetExposureLots: Number(maxNetLots.toFixed(2)),
      peakBuyExposureLots: Number(peakBuyLots.toFixed(2)),
      peakSellExposureLots: Number(peakSellLots.toFixed(2)),
      finalBasketAvgBuyPrice: lastBuyWeightedAvg,
      finalBasketAvgSellPrice: lastSellWeightedAvg,
      netProfitUsd,
      maxDrawdownUsd: Number(maxDdUsd.toFixed(2)),
      maxDrawdownPct: Number(maxDdPct.toFixed(2)),
      maeUsd: Number(peakMaeUsd.toFixed(2)),
      mfeUsd: Number(peakMfeUsd.toFixed(2)),
      averageRecoveryBars:
        recoveryCount > 0 ? Number((recoveryTotalBars / recoveryCount).toFixed(1)) : 0,
      basketClosesCount,
      basketStopTriggersCount,
      marginUtilizationPeakPct: Number(marginPeakPct.toFixed(2)),
      marginExhaustionStressPassed,
      verdict: marginExhaustionStressPassed
        ? `Bounded exposure (${maxGrossLots.toFixed(2)} lots max) survived stress with ${maxDdPct.toFixed(2)}% max DD.`
        : `Elevated margin/drawdown stress (${maxDdPct.toFixed(2)}% DD, ${marginPeakPct.toFixed(1)}% margin peak).`,
    };
  };

  const models = modelsMeta.map((m) => simulateOneModel(m.id, m.label));
  const passing = models.filter((m) => m.marginExhaustionStressPassed);
  const ranked = [...(passing.length > 0 ? passing : models)].sort(
    (a, b) => b.netProfitUsd - a.netProfitUsd
  );

  return {
    suiteId: `QRL-HEDGE-${sha256Hex(`${params.symbol}-${params.bars.length}`).slice(0, 8).toUpperCase()}`,
    symbol: params.symbol,
    initialCapitalUsd,
    leverage,
    guardrails: {
      maxPositionsPerBasket,
      maxGrossExposureLots,
      maxSpreadPrice,
      basketStopLossUsd,
      cooldownBarsAfterClose,
      martingaleMultiplierMax: 1.5,
    },
    models,
    recommendedResearchBaseline: ranked[0]?.modelId ?? 'MODEL_E_ADAPTIVE_STOP',
    liveTradingEnabled: false,
  };
}

/**
 * DST-aware America/New_York offset helper (UTC-4 EDT vs UTC-5 EST).
 * US EDT runs from 2nd Sunday of March to 1st Sunday of November.
 */
export function isUsEasternDaylightTime(year: number, monthZeroIdx: number, day: number): boolean {
  if (monthZeroIdx > 2 && monthZeroIdx < 10) return true; // Apr..Oct
  if (monthZeroIdx < 2 || monthZeroIdx > 10) return false; // Jan, Feb, Dec
  if (monthZeroIdx === 2) {
    // Second Sunday in March
    const mar1Day = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    const secondSunday = 1 + ((7 - mar1Day) % 7) + 7;
    return day >= secondSunday;
  }
  // First Sunday in November
  const nov1Day = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSunday = 1 + ((7 - nov1Day) % 7);
  return day < firstSunday;
}

export function nyClockToUtcAndEat(
  year: number,
  monthZeroIdx: number,
  day: number,
  nyHour: number,
  nyMinute: number
): {
  isEdt: boolean;
  utcEpochMs: number;
  utcIso: string;
  eatFormatted: string;
} {
  const isEdt = isUsEasternDaylightTime(year, monthZeroIdx, day);
  const offsetHours = isEdt ? 4 : 5;
  const utcEpochMs = Date.UTC(year, monthZeroIdx, day, nyHour + offsetHours, nyMinute, 0);
  const eatMs = utcEpochMs + 3 * 3600 * 1000; // Africa/Kampala is fixed UTC+3
  const eatD = new Date(eatMs);
  const eatFormatted = `${eatD.toISOString().slice(0, 16).replace('T', ' ')} EAT`;
  return {
    isEdt,
    utcEpochMs,
    utcIso: new Date(utcEpochMs).toISOString(),
    eatFormatted,
  };
}

/**
 * Master V1 Test Specification 2: XAUUSD 08:20 New York Breakout Hypothesis
 * - Freezes reference price strictly before 08:20 NY time
 * - Places Buy Stop (+bracketOffsetPct) and Sell Stop (-bracketOffsetPct)
 * - Activates first triggered stop, places protective SL at opposite bracket boundary
 * - Forces flat exit at 13:30 NY time (DST-aware UTC & Africa/Kampala EAT)
 * - Compares News vs Non-News, 1x/2x/3x spread stress, and Intra-bar vs Gap-Through fills
 */
export function runXauUsdNyBreakoutHypothesis(params: {
  bars: QrlOhlcvBar[];
  symbol?: string;
  bracketOffsetPct?: number;
  lotSize?: number;
  initialCapitalUsd?: number;
}): QrlNyBreakoutReport {
  const symbol = params.symbol ?? 'XAUUSD';
  const spec = resolveContractSpec(symbol);
  const bracketOffsetPct = Math.max(0.02, Math.min(1.0, params.bracketOffsetPct ?? 0.1));
  const lotSize = Math.max(0.01, params.lotSize ?? 0.25);
  const units = lotSize * spec.contractSizeUnits;
  const initialCapitalUsd = params.initialCapitalUsd ?? 100_000;

  // Group bars by UTC calendar day
  const byDay = new Map<string, QrlOhlcvBar[]>();
  for (const b of params.bars) {
    const key = b.dateUtc.slice(0, 10);
    const list = byDay.get(key) ?? [];
    list.push(b);
    byDay.set(key, list);
  }

  interface BreakoutTradeRecord {
    isNews: boolean;
    grossPnlUsd: number;
    commissionUsd: number;
    spreadCostUsd: number;
    slippageUsd: number;
    swapCarryUsd: number;
    netPnlUsd: number;
    holdBars: number;
    riskUsd: number;
    wasGapStop: boolean;
  }

  const runVariant = (spreadMultiplier: number, useGapThrough: boolean) => {
    const trades: BreakoutTradeRecord[] = [];
    const equityCurve: number[] = [initialCapitalUsd];
    let equity = initialCapitalUsd;
    const timezoneExamples: QrlNyBreakoutReport['timezoneExamples'] = [];

    for (const [dateStr, dayBars] of byDay.entries()) {
      const [y, m, d] = dateStr.split('-').map(Number);
      const triggerMap = nyClockToUtcAndEat(y, m - 1, d, 8, 20);
      const exitMap = nyClockToUtcAndEat(y, m - 1, d, 13, 30);

      if (timezoneExamples.length < 5) {
        timezoneExamples.push({
          dateStr,
          isEdt: triggerMap.isEdt,
          triggerUtcIso: triggerMap.utcIso,
          triggerEatKampala: triggerMap.eatFormatted,
          exitUtcIso: exitMap.utcIso,
          exitEatKampala: exitMap.eatFormatted,
        });
      }

      // Causal pre-frozen reference price: last completed bar strictly before 08:20 NY
      let refBar: QrlOhlcvBar | null = null;
      for (const b of dayBars) {
        if (b.timestampMs + b.timeframeDurationMs <= triggerMap.utcEpochMs) {
          refBar = b;
        }
      }
      if (!refBar) continue;

      const refPrice = refBar.close;
      const buyTrigger = refPrice * (1 + bracketOffsetPct / 100);
      const sellTrigger = refPrice * (1 - bracketOffsetPct / 100);
      const riskDistance = buyTrigger - sellTrigger;

      const windowBars = dayBars.filter(
        (b) => b.timestampMs >= triggerMap.utcEpochMs && b.timestampMs <= exitMap.utcEpochMs
      );
      if (windowBars.length < 2) continue;

      const isNews = windowBars.some((b) => Boolean(b.isNewsWindow));
      let activeSide: 'BUY' | 'SELL' | null = null;
      let entryIdx = -1;
      let entryPx = 0;
      let stopPx = 0;
      let exitPx = 0;
      let exitIdx = windowBars.length - 1;
      let wasGapStop = false;

      for (let i = 0; i < windowBars.length; i++) {
        const b = windowBars[i];
        if (!activeSide) {
          if (b.high >= buyTrigger) {
            activeSide = 'BUY';
            entryIdx = i;
            entryPx = useGapThrough && b.open > buyTrigger ? b.open : buyTrigger;
            stopPx = sellTrigger;
          } else if (b.low <= sellTrigger) {
            activeSide = 'SELL';
            entryIdx = i;
            entryPx = useGapThrough && b.open < sellTrigger ? b.open : sellTrigger;
            stopPx = buyTrigger;
          }
        } else {
          if (activeSide === 'BUY' && b.low <= stopPx) {
            wasGapStop = useGapThrough && b.open < stopPx;
            exitPx = wasGapStop ? b.open : stopPx;
            exitIdx = i;
            break;
          }
          if (activeSide === 'SELL' && b.high >= stopPx) {
            wasGapStop = useGapThrough && b.open > stopPx;
            exitPx = wasGapStop ? b.open : stopPx;
            exitIdx = i;
            break;
          }
          if (i === windowBars.length - 1) {
            exitPx = b.close;
            exitIdx = i;
          }
        }
      }

      if (!activeSide) continue;
      if (exitPx === 0) exitPx = windowBars[windowBars.length - 1].close;

      const spreadPx = (windowBars[entryIdx]?.spreadPrice ?? spec.baseSpreadPrice) * spreadMultiplier;
      const grossPnlUsd =
        (activeSide === 'BUY' ? exitPx - entryPx : entryPx - exitPx) * units;
      const spreadCostUsd = spreadPx * units;
      const commissionUsd = spec.commissionPerLotRoundTripUsd * lotSize;
      const slippageUsd = (isNews ? 2.5 : 0.8) * lotSize * spreadMultiplier;
      const swapCarryUsd = 0; // Forced exit at 13:30 NY avoids 17:00 NY overnight rollover
      const netPnlUsd = grossPnlUsd - spreadCostUsd - commissionUsd - slippageUsd;

      equity += netPnlUsd;
      equityCurve.push(Number(equity.toFixed(2)));

      trades.push({
        isNews,
        grossPnlUsd,
        commissionUsd,
        spreadCostUsd,
        slippageUsd,
        swapCarryUsd,
        netPnlUsd,
        holdBars: Math.max(1, exitIdx - entryIdx),
        riskUsd: Math.max(1, riskDistance * units),
        wasGapStop,
      });
    }

    return { trades, equityCurve, timezoneExamples };
  };

  const baseline = runVariant(1, true);
  const stress2x = runVariant(2, true);
  const stress3x = runVariant(3, true);
  const intrabar = runVariant(1, false);

  const summarizeCohort = (
    name: string,
    list: BreakoutTradeRecord[],
    sessions: number
  ): QrlNyBreakoutCohortStats => {
    let grossProfitUsd = 0;
    let totalCostsUsd = 0;
    let netProfitUsd = 0;
    let wins = 0;
    let posSum = 0;
    let negAbs = 0;
    let gapStopCount = 0;

    for (const t of list) {
      grossProfitUsd += t.grossPnlUsd;
      totalCostsUsd += t.commissionUsd + t.spreadCostUsd + t.slippageUsd + t.swapCarryUsd;
      netProfitUsd += t.netPnlUsd;
      if (t.netPnlUsd > 0) {
        wins += 1;
        posSum += t.netPnlUsd;
      } else {
        negAbs += Math.abs(t.netPnlUsd);
      }
      if (t.wasGapStop) gapStopCount += 1;
    }

    return {
      cohortName: name,
      sessionCount: sessions,
      triggeredTrades: list.length,
      winRatePct: list.length > 0 ? Number(((wins / list.length) * 100).toFixed(2)) : 0,
      grossProfitUsd: Number(grossProfitUsd.toFixed(2)),
      totalCostsUsd: Number(totalCostsUsd.toFixed(2)),
      netProfitUsd: Number(netProfitUsd.toFixed(2)),
      netProfitUgx: Math.round(netProfitUsd * QRL_USD_TO_UGX_RATE),
      expectancyUsd: list.length > 0 ? Number((netProfitUsd / list.length).toFixed(2)) : 0,
      profitFactor: computeSafeProfitFactor(posSum, negAbs),
      gapStopCount,
    };
  };

  const overallMetrics = computeFullStatisticalMetrics({
    trades: baseline.trades,
    equityCurveUsd: baseline.equityCurve,
    initialCapitalUsd,
    totalBarsInSeries: params.bars.length,
  });

  const costWaterfall = buildCostWaterfall({
    trades: baseline.trades,
    spreadAssumption: `1x base spread (${spec.baseSpreadPrice}), stress-tested at 2x and 3x`,
    commissionAssumption: `$${spec.commissionPerLotRoundTripUsd}/lot round-trip`,
    slippageAssumption: `$0.80/lot normal · $2.50/lot during 08:30 news bursts`,
    swapAssumption: '$0.00 overnight carry (mandatory flat exit by 13:30 NY prior to 17:00 rollover)',
  });

  const manifestSha256 = sha256Hex(
    JSON.stringify({
      symbol,
      bracketOffsetPct,
      sessions: byDay.size,
      netProfitUsd: overallMetrics.netProfitUsd,
    })
  );

  return {
    reportId: `QRL-NYB-${manifestSha256.slice(0, 10).toUpperCase()}`,
    symbol,
    triggerTimeNy: '08:20',
    forcedExitTimeNy: '13:30',
    bracketOffsetPct,
    sessionsAnalyzed: byDay.size,
    timezoneExamples: baseline.timezoneExamples,
    overallMetrics,
    costWaterfall,
    cohorts: {
      allSessions: summarizeCohort('All NY 08:20 Sessions', baseline.trades, byDay.size),
      newsSessions: summarizeCohort(
        'News Volatility Days',
        baseline.trades.filter((t) => t.isNews),
        baseline.trades.filter((t) => t.isNews).length
      ),
      nonNewsSessions: summarizeCohort(
        'Non-News Standard Days',
        baseline.trades.filter((t) => !t.isNews),
        baseline.trades.filter((t) => !t.isNews).length
      ),
      spreadStress1x: summarizeCohort('Spread 1x Baseline', baseline.trades, byDay.size),
      spreadStress2x: summarizeCohort('Spread 2x Stress', stress2x.trades, byDay.size),
      spreadStress3x: summarizeCohort('Spread 3x Extreme Stress', stress3x.trades, byDay.size),
      intrabarStopFill: summarizeCohort('Intra-Bar Nominal Stop Fill', intrabar.trades, byDay.size),
      gapThroughStopFill: summarizeCohort('Gap-Through Open Stop Fill', baseline.trades, byDay.size),
    },
    liveTradingEnabled: false,
    manifestSha256,
  };
}

const VALID_QRL_TRANSITIONS: Record<
  QrlExperimentLifecycleStatus,
  QrlExperimentLifecycleStatus[]
> = {
  PROPOSED: ['RESEARCHING', 'REJECTED', 'ARCHIVED'],
  RESEARCHING: ['BACKTESTED', 'REJECTED', 'ARCHIVED'],
  BACKTESTED: ['VALIDATING', 'REJECTED', 'ARCHIVED'],
  VALIDATING: ['OUT_OF_SAMPLE_TESTED', 'REJECTED', 'ARCHIVED'],
  OUT_OF_SAMPLE_TESTED: ['FORWARD_TESTING', 'REJECTED', 'ARCHIVED'],
  FORWARD_TESTING: ['APPROVED_FOR_SIMULATION', 'REJECTED', 'ARCHIVED'],
  APPROVED_FOR_SIMULATION: ['ARCHIVED', 'REJECTED'],
  REJECTED: ['RESEARCHING', 'ARCHIVED'],
  ARCHIVED: ['RESEARCHING'],
};

/**
 * Transitions a QRL Experiment Registry item through the 9-state research lifecycle.
 * Strictly prohibits auto-promotion and enforces empirical evidence before approval for simulation.
 */
export function transitionQrlExperimentStatus(params: {
  record: QrlExperimentRecord;
  toStatus: QrlExperimentLifecycleStatus;
  actor: string;
  reason: string;
  nowUtc?: string;
}): { ok: true; record: QrlExperimentRecord } | { ok: false; reason: string } {
  const { record, toStatus, actor, reason } = params;
  const allowed = VALID_QRL_TRANSITIONS[record.status] ?? [];
  if (!allowed.includes(toStatus)) {
    return {
      ok: false,
      reason: `INVALID_TRANSITION: Cannot move from ${record.status} to ${toStatus}. Allowed: ${allowed.join(', ')}`,
    };
  }

  if (toStatus === 'APPROVED_FOR_SIMULATION') {
    if (record.evidenceSummary.sampleTrades < 5) {
      return {
        ok: false,
        reason: 'EVIDENCE_GATE_FAILED: Minimum 5 sample trades required before simulation approval.',
      };
    }
    if (record.evidenceSummary.profitabilityFlippedAfterCosts) {
      return {
        ok: false,
        reason: 'COST_GATE_FAILED: Strategy turns negative after execution costs and cannot be approved.',
      };
    }
  }

  const nowUtc = params.nowUtc ?? new Date().toISOString();
  const next: QrlExperimentRecord = {
    ...record,
    status: toStatus,
    updatedAtUtc: nowUtc,
    transitionHistory: [
      {
        fromStatus: record.status,
        toStatus,
        actor,
        reason: reason.trim() || `Transitioned to ${toStatus}`,
        timestampUtc: nowUtc,
      },
      ...record.transitionHistory,
    ].slice(0, 30),
  };
  return { ok: true, record: next };
}

// ---------------------------------------------------------------------------
// QRL-004: Multi-Decade Historical Study (2006–Present) & Mathematical Event Prediction
// ---------------------------------------------------------------------------

export type QrlMarkovStateClass =
  | 'STRONG_BULL'
  | 'MILD_BULL'
  | 'BALANCED_RANGE'
  | 'HIGH_VOL_STRESS'
  | 'STRONG_BEAR';

export type QrlMultiYearDataOrigin =
  | 'REAL_HISTORICAL_DATASET'
  | 'SYNTHETIC_2006_PRESENT_REGIME_CALIBRATION'
  | 'SYNTHETIC_CONTROL_BENCHMARK';

export interface QrlHistoricalEpochProfile {
  year: number;
  macroEpochLabel: string;
  tradingDays: number;
  annualReturnPct: number;
  annualizedVolPct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  tailShockDaysCount: number;
  dominantState: QrlMarkovStateClass;
}

export interface QrlHistoricalAnalogMatch {
  analogIndex: number;
  dateUtc: string;
  year: number;
  macroEpochLabel: string;
  similarityPct: number;
  euclideanDistance: number;
  kernelWeight: number;
  matchedPrice: number;
  zScore20AtMatch: number;
  rsi14AtMatch: number;
  volRatioAtMatch: number;
  forwardReturn5dPct: number | null;
  forwardReturn21dPct: number | null;
  forwardReturn63dPct: number | null;
  forwardMaxDrawdown21dPct: number | null;
}

export interface QrlHorizonEventForecast {
  horizonDays: 5 | 21 | 63;
  horizonLabel: string;
  kernelAnalogCount: number;
  upwardProbabilityPct: number;
  upwardWilsonCi95: { lowerPct: number; upperPct: number };
  tailDrawdownEvent5PctProb: number;
  volExpansionEventProb: number;
  p10ReturnPct: number;
  p50ReturnPct: number;
  p90ReturnPct: number;
  expectedValuePct: number;
  markovContinuationBullPct: number;
}

export interface QrlMonthlySeasonalityStat {
  monthIndex: number; // 1..12
  monthLabel: string;
  yearsObserved: number;
  positiveWinRatePct: number;
  meanMonthlyReturnPct: number;
  meanAnnualizedVolPct: number;
}

export interface QrlMultiYearForecastReport {
  reportId: string;
  symbol: string;
  timeframeLabel: '1D';
  dataOrigin: QrlMultiYearDataOrigin;
  source: string;
  datasetId: string;
  evaluatedAtUtc: string;
  spanStartDate: string;
  spanEndDate: string;
  yearsStudiedCount: number;
  studiedYears: number[];
  coversFrom2006: boolean;
  totalClosedBarsStudied: number;
  currentSignature: {
    asOfDateUtc: string;
    latestClose: number;
    currentState: QrlMarkovStateClass;
    zScore20: number;
    rsi14: number;
    realizedVol21Pct: number;
    realizedVol252Pct: number;
    volRegimeRatio: number;
    kaufmanEr20: number;
    momentum60dPct: number;
    drawdownFrom252dHighPct: number;
  };
  markovTransition: {
    states: readonly QrlMarkovStateClass[];
    transitionMatrix1StepPct: number[][];
    currentStateRowPct: Record<QrlMarkovStateClass, number>;
    stateSampleCounts: Record<QrlMarkovStateClass, number>;
  };
  horizonForecasts: QrlHorizonEventForecast[];
  predictedEventOutlook: {
    primaryDirectionalBias: 'BULLISH_EXPANSION' | 'DEFENSIVE_DOWNSIDE_RISK' | 'RANGE_NEUTRAL';
    dominantEventRisk: 'TAIL_DRAWDOWN_ALERT' | 'VOLATILITY_EXPANSION_WATCH' | 'TREND_CONTINUATION' | 'MEAN_REVERSION_BALANCE';
    currentMonthSeasonalWinRatePct: number;
    currentMonthMeanReturnPct: number;
    synthesisStatement: string;
  };
  annualStudyLedger: QrlHistoricalEpochProfile[];
  topHistoricalAnalogs: QrlHistoricalAnalogMatch[];
  monthlySeasonality: QrlMonthlySeasonalityStat[];
  walkForwardValidation: {
    oosSamplesEvaluated: number;
    oosHitRate21dPct: number | null;
    brierScoreDirection21d: number | null;
    brierScoreTailShock21d: number | null;
    calibrationStatus: 'CALIBRATED_EMPIRICAL' | 'INSUFFICIENT_HISTORY';
    honestCaveat: string;
  };
  advisoryOnly: true;
  autoPromotionBlocked: true;
  liveTradingEnabled: false;
  manifestSha256: string;
}

const MARKOV_STATE_ORDER: readonly QrlMarkovStateClass[] = [
  'STRONG_BULL',
  'MILD_BULL',
  'BALANCED_RANGE',
  'HIGH_VOL_STRESS',
  'STRONG_BEAR',
];

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function resolveMacroEpochLabel(year: number): string {
  if (year <= 2007) return '2006–2007 Pre-GFC Credit Expansion';
  if (year <= 2009) return '2008–2009 Global Financial Crisis';
  if (year <= 2012) return '2010–2012 QE & Eurozone Debt Stress';
  if (year <= 2019) return '2013–2019 Low-Rate Secular Cycle';
  if (year <= 2021) return '2020–2021 Pandemic Liquidity Shock';
  if (year <= 2023) return '2022–2023 Inflation & Rate-Hike Shock';
  return '2024–Present AI & Multi-Polar Regime';
}

function computeWilsonInterval95(successes: number, total: number): { lowerPct: number; upperPct: number } {
  if (total <= 0) return { lowerPct: 0, upperPct: 100 };
  const z = 1.96;
  const p = successes / total;
  const denom = 1 + (z * z) / total;
  const center = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  const lower = Math.max(0, (center - margin) / denom);
  const upper = Math.min(1, (center + margin) / denom);
  return {
    lowerPct: Number((lower * 100).toFixed(2)),
    upperPct: Number((upper * 100).toFixed(2)),
  };
}

function weightedQuantile(pairs: Array<{ value: number; weight: number }>, q: number): number {
  if (pairs.length === 0) return 0;
  const sorted = [...pairs].sort((a, b) => a.value - b.value);
  const totalW = sorted.reduce((acc, p) => acc + Math.max(0, p.weight), 0);
  if (totalW <= 0) return sorted[Math.floor(sorted.length * q)]?.value ?? 0;
  const target = totalW * Math.max(0, Math.min(1, q));
  let cum = 0;
  for (const item of sorted) {
    cum += Math.max(0, item.weight);
    if (cum >= target) return item.value;
  }
  return sorted[sorted.length - 1].value;
}

function classifyDailyMarkovState(
  ret21Pct: number,
  volRatio: number
): QrlMarkovStateClass {
  if (volRatio >= 1.55 && ret21Pct > -4.5) return 'HIGH_VOL_STRESS';
  if (ret21Pct >= 4.0) return 'STRONG_BULL';
  if (ret21Pct >= 0.9) return 'MILD_BULL';
  if (ret21Pct <= -4.0) return 'STRONG_BEAR';
  if (ret21Pct <= -1.2 && volRatio >= 1.25) return 'HIGH_VOL_STRESS';
  return 'BALANCED_RANGE';
}

/**
 * Generates a deterministic multi-decade daily OHLCV calibration benchmark spanning 2006–present
 * modeled on empirical historical volatility & regime epochs for offline/fallback research calibration.
 */
export function buildMultiYearMacroStudySeries(params: {
  symbol: string;
  startYear?: number;
  endDateUtc?: string;
  basePrice?: number;
  seed?: number;
}): QrlOhlcvBar[] {
  const startYear = Math.max(2006, Math.min(2025, Math.floor(params.startYear ?? 2006)));
  const endMs = params.endDateUtc ? Date.parse(params.endDateUtc) : Date.now();
  const safeEndMs = Number.isFinite(endMs) ? endMs : Date.now();
  const norm = params.symbol.trim().toUpperCase();
  const basePrice =
    params.basePrice && params.basePrice > 0
      ? params.basePrice
      : norm === 'EUR/USD'
      ? 1.18
      : norm === 'USD/JPY'
      ? 116.5
      : norm === 'BTC/USD'
      ? 120.0
      : norm === 'SPY'
      ? 127.0
      : norm === 'NVDA'
      ? 1.65
      : 540.0; // XAUUSD / GOLD 2006 anchor

  const rng = createSeededRng((params.seed ?? 20060102) + norm.length * 131);
  const bars: QrlOhlcvBar[] = [];
  let cursorMs = Date.UTC(startYear, 0, 2, 0, 0, 0);
  let price = basePrice;

  const isCrypto = norm === 'BTC/USD' || norm === 'ETH/USD' || norm === 'SOL/USD';

  while (cursorMs + 86_400_000 <= safeEndMs) {
    const dt = new Date(cursorMs);
    const dow = dt.getUTCDay();
    if (!isCrypto && (dow === 0 || dow === 6)) {
      cursorMs += 86_400_000;
      continue;
    }

    const year = dt.getUTCFullYear();
    const month = dt.getUTCMonth();

    let annualDrift = 0.065;
    let dailyVol = norm === 'EUR/USD' || norm === 'USD/JPY' ? 0.0055 : 0.011;

    if (year <= 2007) {
      annualDrift = norm === 'XAUUSD' || norm === 'GOLD' ? 0.16 : 0.09;
      dailyVol *= 0.9;
    } else if (year === 2008) {
      annualDrift = norm === 'XAUUSD' || norm === 'GOLD' ? 0.05 : -0.28;
      dailyVol *= 2.15;
    } else if (year === 2009) {
      annualDrift = 0.22;
      dailyVol *= 1.55;
    } else if (year >= 2010 && year <= 2012) {
      annualDrift = norm === 'XAUUSD' || norm === 'GOLD' ? 0.14 : 0.08;
      dailyVol *= 1.2;
    } else if (year >= 2013 && year <= 2019) {
      annualDrift = isCrypto ? 0.35 : 0.095;
      dailyVol *= isCrypto ? 2.8 : 0.85;
    } else if (year === 2020) {
      annualDrift = month === 2 ? -0.32 : 0.24;
      dailyVol *= month === 2 || month === 3 ? 2.4 : 1.35;
    } else if (year === 2021) {
      annualDrift = isCrypto ? 0.38 : 0.14;
      dailyVol *= isCrypto ? 2.6 : 1.05;
    } else if (year === 2022) {
      annualDrift = norm === 'USD/JPY' ? 0.14 : -0.16;
      dailyVol *= 1.45;
    } else if (year === 2023) {
      annualDrift = 0.14;
      dailyVol *= 1.1;
    } else {
      annualDrift = norm === 'NVDA' || isCrypto ? 0.28 : 0.11;
      dailyVol *= isCrypto ? 2.1 : 1.05;
    }

    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const stepRet =
      annualDrift / 252 +
      Math.sin((bars.length / 42) * Math.PI) * (dailyVol * 0.12) +
      z * dailyVol;

    const open = price;
    const close = Math.max(basePrice * 0.05, open * Math.exp(stepRet));
    const intrabarRange = Math.max(open, close) * (0.0035 + Math.abs(z) * dailyVol * 0.55);
    const high = Math.max(open, close) + intrabarRange * (0.3 + rng() * 0.7);
    const low = Math.max(basePrice * 0.02, Math.min(open, close) - intrabarRange * (0.3 + rng() * 0.7));

    const precision = norm === 'EUR/USD' ? 5 : norm === 'USD/JPY' ? 3 : 2;
    bars.push({
      timestampMs: cursorMs,
      timeframeDurationMs: 86_400_000,
      dateUtc: dt.toISOString(),
      open: Number(open.toFixed(precision)),
      high: Number(high.toFixed(precision)),
      low: Number(low.toFixed(precision)),
      close: Number(close.toFixed(precision)),
      volume: Math.round(18_000 + Math.abs(z) * 24_000 + rng() * 9_000),
    });

    price = close;
    cursorMs += 86_400_000;
  }

  return bars;
}

/**
 * Evaluates all closed historical bars (ideally spanning 2006–present) using causal regime
 * segmentation, 1st-order Markov state transition estimation, Gaussian-kernel k-NN feature-space
 * analog matching, calendar seasonality, and walk-forward out-of-sample Brier score calibration.
 */
export function evaluateMultiYearEventPredictionEngine(params: {
  symbol: string;
  bars: QrlOhlcvBar[];
  dataOrigin: QrlMultiYearDataOrigin;
  source: string;
  datasetId: string;
  evalEpochMs?: number;
}): QrlMultiYearForecastReport {
  const evalClock = params.evalEpochMs ?? Date.now();
  const closedBars = params.bars
    .filter((b) => isBarClosedCausal(b.timestampMs, b.timeframeDurationMs, evalClock))
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs);

  if (closedBars.length < 120) {
    throw new Error(
      `INSUFFICIENT_HISTORICAL_BARS: At least 120 closed daily bars required for multi-year event prediction (received ${closedBars.length}).`
    );
  }

  const closes = closedBars.map((b) => b.close);
  const dailyReturns: number[] = [0];
  for (let i = 1; i < closes.length; i++) {
    dailyReturns.push((closes[i] - closes[i - 1]) / Math.max(1e-9, closes[i - 1]));
  }

  // Precompute causal feature vectors at each bar t >= 63
  interface CausalFeaturePoint {
    barIndex: number;
    dateUtc: string;
    year: number;
    month: number; // 0..11
    close: number;
    z20: number;
    rsi14: number;
    rv21Pct: number;
    rv252Pct: number;
    volRatio: number;
    er20: number;
    mom60Pct: number;
    dd252Pct: number;
    ret21Pct: number;
    state: QrlMarkovStateClass;
  }

  const features: CausalFeaturePoint[] = [];
  const featureByIndex = new Map<number, CausalFeaturePoint>();
  let runningMax252 = closes[0];

  for (let i = 63; i < closedBars.length; i++) {
    // 20-bar mean & std
    let sum20 = 0;
    for (let k = i - 19; k <= i; k++) sum20 += closes[k];
    const mean20 = sum20 / 20;
    let var20 = 0;
    for (let k = i - 19; k <= i; k++) var20 += (closes[k] - mean20) ** 2;
    const std20 = Math.sqrt(var20 / 20);
    const z20 = std20 > 1e-9 ? (closes[i] - mean20) / std20 : 0;

    // 14-bar RSI
    let gainSum = 0;
    let lossSum = 0;
    for (let k = i - 13; k <= i; k++) {
      const diff = closes[k] - closes[k - 1];
      if (diff >= 0) gainSum += diff;
      else lossSum += Math.abs(diff);
    }
    const rs = lossSum > 1e-12 ? gainSum / lossSum : gainSum > 0 ? 10 : 1;
    const rsi14 = 100 - 100 / (1 + rs);

    // 21-bar realized volatility & 252-bar baseline realized vol
    let rv21Var = 0;
    for (let k = i - 20; k <= i; k++) rv21Var += dailyReturns[k] * dailyReturns[k];
    const rv21Pct = Math.sqrt((rv21Var / 21) * 252) * 100;

    const lb252 = Math.min(i, 252);
    let rv252Var = 0;
    for (let k = i - lb252 + 1; k <= i; k++) rv252Var += dailyReturns[k] * dailyReturns[k];
    const rv252Pct = Math.max(0.5, Math.sqrt((rv252Var / Math.max(1, lb252)) * 252) * 100);
    const volRatio = rv21Pct / Math.max(0.5, rv252Pct);

    // Kaufman ER (20)
    const netChg = Math.abs(closes[i] - closes[i - 20]);
    let pathLen = 0;
    for (let k = i - 19; k <= i; k++) pathLen += Math.abs(closes[k] - closes[k - 1]);
    const er20 = pathLen > 1e-12 ? netChg / pathLen : 0;

    // 60-day momentum & 21-day return
    const mom60Pct = ((closes[i] - closes[i - 60]) / Math.max(1e-9, closes[i - 60])) * 100;
    const ret21Pct = ((closes[i] - closes[i - 21]) / Math.max(1e-9, closes[i - 21])) * 100;

    // Rolling 252-day high drawdown
    const highStart = Math.max(0, i - 251);
    runningMax252 = closes[highStart];
    for (let k = highStart + 1; k <= i; k++) {
      if (closes[k] > runningMax252) runningMax252 = closes[k];
    }
    const dd252Pct = ((closes[i] - runningMax252) / Math.max(1e-9, runningMax252)) * 100;

    const dt = new Date(closedBars[i].timestampMs);
    const state = classifyDailyMarkovState(ret21Pct, volRatio);

    const pt: CausalFeaturePoint = {
      barIndex: i,
      dateUtc: closedBars[i].dateUtc.slice(0, 10),
      year: dt.getUTCFullYear(),
      month: dt.getUTCMonth(),
      close: closes[i],
      z20: Number(z20.toFixed(3)),
      rsi14: Number(rsi14.toFixed(2)),
      rv21Pct: Number(rv21Pct.toFixed(2)),
      rv252Pct: Number(rv252Pct.toFixed(2)),
      volRatio: Number(volRatio.toFixed(3)),
      er20: Number(er20.toFixed(3)),
      mom60Pct: Number(mom60Pct.toFixed(2)),
      dd252Pct: Number(dd252Pct.toFixed(2)),
      ret21Pct: Number(ret21Pct.toFixed(2)),
      state,
    };
    features.push(pt);
    featureByIndex.set(i, pt);
  }

  // 1. Annual Study Ledger (2006 .. latest year)
  const barsByYear = new Map<number, number[]>();
  for (let i = 0; i < closedBars.length; i++) {
    const y = new Date(closedBars[i].timestampMs).getUTCFullYear();
    const list = barsByYear.get(y) ?? [];
    list.push(i);
    barsByYear.set(y, list);
  }

  const studiedYears = Array.from(barsByYear.keys()).sort((a, b) => a - b);
  const annualStudyLedger: QrlHistoricalEpochProfile[] = [];
  for (const year of studiedYears) {
    const idxs = barsByYear.get(year)!;
    if (idxs.length < 2) continue;
    const firstIdx = idxs[0];
    const lastIdx = idxs[idxs.length - 1];
    const basePx = firstIdx > 0 ? closes[firstIdx - 1] : closes[firstIdx];
    const annRetPct = ((closes[lastIdx] - basePx) / Math.max(1e-9, basePx)) * 100;

    let sumRet = 0;
    let sumSq = 0;
    let peak = closes[firstIdx];
    let maxDd = 0;
    const stateTallies: Record<QrlMarkovStateClass, number> = {
      STRONG_BULL: 0,
      MILD_BULL: 0,
      BALANCED_RANGE: 0,
      HIGH_VOL_STRESS: 0,
      STRONG_BEAR: 0,
    };

    for (const idx of idxs) {
      const r = dailyReturns[idx];
      sumRet += r;
      sumSq += r * r;
      if (closes[idx] > peak) peak = closes[idx];
      const dd = ((peak - closes[idx]) / Math.max(1e-9, peak)) * 100;
      if (dd > maxDd) maxDd = dd;
      const fp = featureByIndex.get(idx);
      if (fp) stateTallies[fp.state] += 1;
    }

    const meanR = sumRet / idxs.length;
    const varR = Math.max(1e-12, sumSq / idxs.length - meanR * meanR);
    const stdR = Math.sqrt(varR);
    const annVolPct = stdR * Math.sqrt(252) * 100;
    const sharpe = stdR > 1e-9 ? (meanR / stdR) * Math.sqrt(252) : 0;

    let tailShockDaysCount = 0;
    for (const idx of idxs) {
      if (Math.abs(dailyReturns[idx] - meanR) > 2.5 * stdR) {
        tailShockDaysCount += 1;
      }
    }

    let dominantState: QrlMarkovStateClass = 'BALANCED_RANGE';
    let bestTally = -1;
    for (const st of MARKOV_STATE_ORDER) {
      if (stateTallies[st] > bestTally) {
        bestTally = stateTallies[st];
        dominantState = st;
      }
    }

    annualStudyLedger.push({
      year,
      macroEpochLabel: resolveMacroEpochLabel(year),
      tradingDays: idxs.length,
      annualReturnPct: Number(annRetPct.toFixed(2)),
      annualizedVolPct: Number(annVolPct.toFixed(2)),
      maxDrawdownPct: Number(maxDd.toFixed(2)),
      sharpeRatio: Number(sharpe.toFixed(2)),
      tailShockDaysCount,
      dominantState,
    });
  }

  // 2. Empirical 5x5 Markov Transition Matrix (21-day horizon step between non-overlapping states)
  const transitionCounts: number[][] = Array.from({ length: 5 }, () => Array(5).fill(1)); // Laplace smoothing (+1)
  const stateSampleCounts: Record<QrlMarkovStateClass, number> = {
    STRONG_BULL: 0,
    MILD_BULL: 0,
    BALANCED_RANGE: 0,
    HIGH_VOL_STRESS: 0,
    STRONG_BEAR: 0,
  };

  for (const fp of features) {
    stateSampleCounts[fp.state] += 1;
    const nextFp = featureByIndex.get(fp.barIndex + 21);
    if (!nextFp) continue;
    const r = MARKOV_STATE_ORDER.indexOf(fp.state);
    const c = MARKOV_STATE_ORDER.indexOf(nextFp.state);
    if (r >= 0 && c >= 0) transitionCounts[r][c] += 1;
  }

  const transitionMatrix1StepPct = transitionCounts.map((row) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return row.map((cell) => Number(((cell / Math.max(1, sum)) * 100).toFixed(2)));
  });

  const currentPt = features[features.length - 1];
  const currStateIdx = MARKOV_STATE_ORDER.indexOf(currentPt.state);
  const currentStateRowPct = Object.fromEntries(
    MARKOV_STATE_ORDER.map((st, idx) => [st, transitionMatrix1StepPct[currStateIdx][idx]])
  ) as Record<QrlMarkovStateClass, number>;

  // 3. Causal Feature-Space Distance Matching (Top declustered analogs from 2006..T-63)
  const encodeNorm = (pt: CausalFeaturePoint): [number, number, number, number, number, number] => [
    Math.max(-3, Math.min(3, pt.z20)) / 1.5,
    (pt.rsi14 - 50) / 15,
    Math.max(0.3, Math.min(2.8, pt.volRatio)) - 1.0,
    (pt.er20 - 0.35) / 0.25,
    Math.max(-35, Math.min(35, pt.mom60Pct)) / 12,
    Math.max(-40, Math.min(0, pt.dd252Pct)) / 10,
  ];

  const currVec = encodeNorm(currentPt);
  const maxAnalogBar = closedBars.length - 1 - 63;

  interface ScoredCandidate {
    pt: CausalFeaturePoint;
    distance: number;
  }
  const scored: ScoredCandidate[] = [];
  for (const pt of features) {
    if (pt.barIndex > maxAnalogBar) break;
    const v = encodeNorm(pt);
    let sq = 0;
    for (let d = 0; d < 6; d++) {
      const diff = currVec[d] - v[d];
      sq += diff * diff;
    }
    scored.push({ pt, distance: Math.sqrt(sq) });
  }
  scored.sort((a, b) => a.distance - b.distance);

  // Decluster so selected analog dates are separated by at least 21 trading bars
  const declustered: ScoredCandidate[] = [];
  for (const cand of scored) {
    if (
      declustered.every((chosen) => Math.abs(chosen.pt.barIndex - cand.pt.barIndex) >= 21)
    ) {
      declustered.push(cand);
      if (declustered.length >= 25) break;
    }
  }

  const bandwidth = Math.max(0.65, declustered[Math.min(9, declustered.length - 1)]?.distance ?? 1.2);
  const rawWeights = declustered.map((c) => Math.exp(-(c.distance * c.distance) / (2 * bandwidth * bandwidth)));
  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;

  const computeFwdRetPct = (barIndex: number, h: number): number | null => {
    if (barIndex + h >= closedBars.length) return null;
    return Number(
      (((closes[barIndex + h] - closes[barIndex]) / Math.max(1e-9, closes[barIndex])) * 100).toFixed(2)
    );
  };

  const computeFwdMaxDdPct = (barIndex: number, h: number): number | null => {
    if (barIndex + h >= closedBars.length) return null;
    const entry = closes[barIndex];
    let minRet = 0;
    for (let k = barIndex + 1; k <= barIndex + h; k++) {
      const r = ((closes[k] - entry) / Math.max(1e-9, entry)) * 100;
      if (r < minRet) minRet = r;
    }
    return Number(minRet.toFixed(2));
  };

  const computeFwdVolPct = (barIndex: number, h: number): number | null => {
    if (barIndex + h >= closedBars.length) return null;
    let sumSq = 0;
    for (let k = barIndex + 1; k <= barIndex + h; k++) {
      sumSq += dailyReturns[k] * dailyReturns[k];
    }
    return Math.sqrt((sumSq / h) * 252) * 100;
  };

  const topHistoricalAnalogs: QrlHistoricalAnalogMatch[] = declustered.slice(0, 12).map((c, idx) => {
    const similarityPct = Number((Math.exp(-c.distance / 2.6) * 100).toFixed(1));
    return {
      analogIndex: idx + 1,
      dateUtc: c.pt.dateUtc,
      year: c.pt.year,
      macroEpochLabel: resolveMacroEpochLabel(c.pt.year),
      similarityPct,
      euclideanDistance: Number(c.distance.toFixed(3)),
      kernelWeight: Number((rawWeights[idx] / weightSum).toFixed(4)),
      matchedPrice: c.pt.close,
      zScore20AtMatch: c.pt.z20,
      rsi14AtMatch: c.pt.rsi14,
      volRatioAtMatch: c.pt.volRatio,
      forwardReturn5dPct: computeFwdRetPct(c.pt.barIndex, 5),
      forwardReturn21dPct: computeFwdRetPct(c.pt.barIndex, 21),
      forwardReturn63dPct: computeFwdRetPct(c.pt.barIndex, 63),
      forwardMaxDrawdown21dPct: computeFwdMaxDdPct(c.pt.barIndex, 21),
    };
  });

  // 4. Multi-Horizon Kernel Forecast (5D, 21D, 63D)
  const horizons: Array<{ days: 5 | 21 | 63; label: string }> = [
    { days: 5, label: '5D (1 Week)' },
    { days: 21, label: '21D (1 Month)' },
    { days: 63, label: '63D (1 Quarter)' },
  ];

  const markovBullProb = Number(
    (currentStateRowPct.STRONG_BULL + currentStateRowPct.MILD_BULL).toFixed(2)
  );

  const horizonForecasts: QrlHorizonEventForecast[] = horizons.map(({ days, label }) => {
    const retPairs: Array<{ value: number; weight: number }> = [];
    let upWeighted = 0;
    let upCount = 0;
    let tailDdWeighted = 0;
    let volExpWeighted = 0;
    let validN = 0;
    let sumWeightedRet = 0;
    let activeWeightSum = 0;

    for (let idx = 0; idx < declustered.length; idx++) {
      const bIdx = declustered[idx].pt.barIndex;
      const fwdRet = computeFwdRetPct(bIdx, days);
      const fwdDd = computeFwdMaxDdPct(bIdx, days);
      const fwdVol = computeFwdVolPct(bIdx, days);
      if (fwdRet === null || fwdDd === null || fwdVol === null) continue;
      const w = rawWeights[idx];
      validN += 1;
      activeWeightSum += w;
      retPairs.push({ value: fwdRet, weight: w });
      sumWeightedRet += fwdRet * w;
      if (fwdRet > 0) {
        upWeighted += w;
        upCount += 1;
      }
      if (fwdDd <= -5.0) {
        tailDdWeighted += w;
      }
      if (fwdVol >= declustered[idx].pt.rv21Pct * 1.35) {
        volExpWeighted += w;
      }
    }

    const denom = Math.max(1e-9, activeWeightSum);
    return {
      horizonDays: days,
      horizonLabel: label,
      kernelAnalogCount: validN,
      upwardProbabilityPct: validN > 0 ? Number(((upWeighted / denom) * 100).toFixed(2)) : 50,
      upwardWilsonCi95: computeWilsonInterval95(upCount, validN),
      tailDrawdownEvent5PctProb: validN > 0 ? Number(((tailDdWeighted / denom) * 100).toFixed(2)) : 0,
      volExpansionEventProb: validN > 0 ? Number(((volExpWeighted / denom) * 100).toFixed(2)) : 0,
      p10ReturnPct: Number(weightedQuantile(retPairs, 0.1).toFixed(2)),
      p50ReturnPct: Number(weightedQuantile(retPairs, 0.5).toFixed(2)),
      p90ReturnPct: Number(weightedQuantile(retPairs, 0.9).toFixed(2)),
      expectedValuePct: validN > 0 ? Number((sumWeightedRet / denom).toFixed(2)) : 0,
      markovContinuationBullPct: markovBullProb,
    };
  });

  // 5. Calendar Month Seasonality (2006..Present)
  const monthlyReturnsByYm = new Map<string, { year: number; month: number; indices: number[] }>();
  for (let i = 0; i < closedBars.length; i++) {
    const dt = new Date(closedBars[i].timestampMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const key = `${y}-${m}`;
    const entry = monthlyReturnsByYm.get(key) ?? { year: y, month: m, indices: [] };
    entry.indices.push(i);
    monthlyReturnsByYm.set(key, entry);
  }

  const monthlyBuckets: Array<{ rets: number[]; vols: number[] }> = Array.from(
    { length: 12 },
    () => ({ rets: [], vols: [] })
  );
  for (const item of monthlyReturnsByYm.values()) {
    if (item.indices.length < 5) continue;
    const firstIdx = item.indices[0];
    const lastIdx = item.indices[item.indices.length - 1];
    const basePx = firstIdx > 0 ? closes[firstIdx - 1] : closes[firstIdx];
    const mRet = ((closes[lastIdx] - basePx) / Math.max(1e-9, basePx)) * 100;
    let sumSq = 0;
    for (const idx of item.indices) sumSq += dailyReturns[idx] * dailyReturns[idx];
    const mVol = Math.sqrt((sumSq / item.indices.length) * 252) * 100;
    monthlyBuckets[item.month].rets.push(mRet);
    monthlyBuckets[item.month].vols.push(mVol);
  }

  const monthlySeasonality: QrlMonthlySeasonalityStat[] = MONTH_LABELS.map((label, idx) => {
    const b = monthlyBuckets[idx];
    const n = b.rets.length;
    const pos = b.rets.filter((r) => r > 0).length;
    const meanRet = n > 0 ? b.rets.reduce((a, c) => a + c, 0) / n : 0;
    const meanVol = n > 0 ? b.vols.reduce((a, c) => a + c, 0) / n : 0;
    return {
      monthIndex: idx + 1,
      monthLabel: label,
      yearsObserved: n,
      positiveWinRatePct: n > 0 ? Number(((pos / n) * 100).toFixed(2)) : 50,
      meanMonthlyReturnPct: Number(meanRet.toFixed(2)),
      meanAnnualizedVolPct: Number(meanVol.toFixed(2)),
    };
  });

  // 6. Causal Walk-Forward Out-of-Sample Brier Score Evaluation
  // Evaluates historical checkpoints every 21 trading bars using strictly earlier bars only.
  let oosSamples = 0;
  let oosCorrect = 0;
  let brierDirSum = 0;
  let brierTailSum = 0;
  const startWfIdx = Math.min(features.length - 1, Math.max(0, Math.floor(features.length * 0.45)));

  for (let fi = startWfIdx; fi < features.length; fi += 21) {
    const probe = features[fi];
    if (probe.barIndex + 21 >= closedBars.length) break;
    const pVec = encodeNorm(probe);

    const priorMatches: Array<{ pt: CausalFeaturePoint; dist: number }> = [];
    for (let pj = 0; pj < fi; pj++) {
      const priorPt = features[pj];
      if (priorPt.barIndex + 21 > probe.barIndex) break; // strict causal boundary
      const pv = encodeNorm(priorPt);
      let sq = 0;
      for (let d = 0; d < 6; d++) {
        const diff = pVec[d] - pv[d];
        sq += diff * diff;
      }
      priorMatches.push({ pt: priorPt, dist: Math.sqrt(sq) });
    }
    if (priorMatches.length < 15) continue;
    priorMatches.sort((a, b) => a.dist - b.dist);
    const kSubset = priorMatches.slice(0, 15);

    let predUp = 0;
    let predTail = 0;
    for (const m of kSubset) {
      const r21 = computeFwdRetPct(m.pt.barIndex, 21) ?? 0;
      const dd21 = computeFwdMaxDdPct(m.pt.barIndex, 21) ?? 0;
      if (r21 > 0) predUp += 1;
      if (dd21 <= -5.0) predTail += 1;
    }
    const pUp = predUp / kSubset.length;
    const pTail = predTail / kSubset.length;

    const actualRet21 = computeFwdRetPct(probe.barIndex, 21) ?? 0;
    const actualDd21 = computeFwdMaxDdPct(probe.barIndex, 21) ?? 0;
    const yUp = actualRet21 > 0 ? 1 : 0;
    const yTail = actualDd21 <= -5.0 ? 1 : 0;

    oosSamples += 1;
    if ((pUp >= 0.5 && yUp === 1) || (pUp < 0.5 && yUp === 0)) {
      oosCorrect += 1;
    }
    brierDirSum += (pUp - yUp) ** 2;
    brierTailSum += (pTail - yTail) ** 2;
  }

  const walkForwardValidation = {
    oosSamplesEvaluated: oosSamples,
    oosHitRate21dPct: oosSamples > 0 ? Number(((oosCorrect / oosSamples) * 100).toFixed(2)) : null,
    brierScoreDirection21d: oosSamples > 0 ? Number((brierDirSum / oosSamples).toFixed(4)) : null,
    brierScoreTailShock21d: oosSamples > 0 ? Number((brierTailSum / oosSamples).toFixed(4)) : null,
    calibrationStatus:
      oosSamples >= 20 && closedBars.length >= 252
        ? ('CALIBRATED_EMPIRICAL' as const)
        : ('INSUFFICIENT_HISTORY' as const),
    honestCaveat:
      params.dataOrigin === 'REAL_HISTORICAL_DATASET'
        ? 'Strictly causal out-of-sample kernel & Markov evaluation on persisted real exchange bars. Advisory research output only.'
        : 'Evaluated on synthetic 2006–present macro-epoch calibration series. Sync real multi-year exchange datasets before relying on empirical posteriors.',
  };

  const monthForecast = horizonForecasts[1]; // 21D horizon
  const primaryDirectionalBias =
    monthForecast.upwardProbabilityPct >= 58 && monthForecast.p50ReturnPct > 0
      ? ('BULLISH_EXPANSION' as const)
      : monthForecast.upwardProbabilityPct <= 42 || monthForecast.p50ReturnPct < -1.0
      ? ('DEFENSIVE_DOWNSIDE_RISK' as const)
      : ('RANGE_NEUTRAL' as const);

  const dominantEventRisk =
    monthForecast.tailDrawdownEvent5PctProb >= 35
      ? ('TAIL_DRAWDOWN_ALERT' as const)
      : monthForecast.volExpansionEventProb >= 40
      ? ('VOLATILITY_EXPANSION_WATCH' as const)
      : currentPt.volRatio <= 0.9 && monthForecast.upwardProbabilityPct >= 55
      ? ('TREND_CONTINUATION' as const)
      : ('MEAN_REVERSION_BALANCE' as const);

  const curMonthStat = monthlySeasonality[currentPt.month] ?? monthlySeasonality[0];
  const spanStartDate = closedBars[0].dateUtc.slice(0, 10);
  const spanEndDate = closedBars[closedBars.length - 1].dateUtc.slice(0, 10);
  const coversFrom2006 = studiedYears.length > 0 && studiedYears[0] <= 2006;

  const synthesisStatement = `Studied ${closedBars.length.toLocaleString()} closed bars across ${studiedYears.length} years (${spanStartDate} → ${spanEndDate}). Current ${currentPt.state} signature matches ${monthForecast.kernelAnalogCount} declustered historical twins (21D Up Prob=${monthForecast.upwardProbabilityPct}% [95% CI ${monthForecast.upwardWilsonCi95.lowerPct}%–${monthForecast.upwardWilsonCi95.upperPct}%], Median=${monthForecast.p50ReturnPct}%, >=5% Drawdown Event Risk=${monthForecast.tailDrawdownEvent5PctProb}%).`;

  const manifestSha256 = sha256Hex(
    JSON.stringify({
      symbol: params.symbol,
      datasetId: params.datasetId,
      spanStartDate,
      spanEndDate,
      bars: closedBars.length,
      p50_21d: monthForecast.p50ReturnPct,
    })
  );

  return {
    reportId: `QRL-2006F-${manifestSha256.slice(0, 10).toUpperCase()}`,
    symbol: params.symbol,
    timeframeLabel: '1D',
    dataOrigin: params.dataOrigin,
    source: params.source,
    datasetId: params.datasetId,
    evaluatedAtUtc: new Date(evalClock).toISOString(),
    spanStartDate,
    spanEndDate,
    yearsStudiedCount: studiedYears.length,
    studiedYears,
    coversFrom2006,
    totalClosedBarsStudied: closedBars.length,
    currentSignature: {
      asOfDateUtc: currentPt.dateUtc,
      latestClose: currentPt.close,
      currentState: currentPt.state,
      zScore20: currentPt.z20,
      rsi14: currentPt.rsi14,
      realizedVol21Pct: currentPt.rv21Pct,
      realizedVol252Pct: currentPt.rv252Pct,
      volRegimeRatio: currentPt.volRatio,
      kaufmanEr20: currentPt.er20,
      momentum60dPct: currentPt.mom60Pct,
      drawdownFrom252dHighPct: currentPt.dd252Pct,
    },
    markovTransition: {
      states: MARKOV_STATE_ORDER,
      transitionMatrix1StepPct,
      currentStateRowPct,
      stateSampleCounts,
    },
    horizonForecasts,
    predictedEventOutlook: {
      primaryDirectionalBias,
      dominantEventRisk,
      currentMonthSeasonalWinRatePct: curMonthStat.positiveWinRatePct,
      currentMonthMeanReturnPct: curMonthStat.meanMonthlyReturnPct,
      synthesisStatement,
    },
    annualStudyLedger,
    topHistoricalAnalogs,
    monthlySeasonality,
    walkForwardValidation,
    advisoryOnly: true,
    autoPromotionBlocked: true,
    liveTradingEnabled: false,
    manifestSha256,
  };
}

// ---------------------------------------------------------------------------
// Prompt 4: 10-Stage Controlled Strategy Research & Learning Lifecycle
// ---------------------------------------------------------------------------

export type TenStageResearchPhase =
  | 'MARKET_PATTERN_DISCOVERY'
  | 'HYPOTHESIS_GENERATION'
  | 'FEATURE_SELECTION'
  | 'EXPERIMENT_REGISTRATION'
  | 'BACKTESTING'
  | 'STATISTICAL_VALIDATION'
  | 'OUT_OF_SAMPLE_TESTING'
  | 'SHADOW_EVALUATION'
  | 'PERFORMANCE_DEGRADATION_DETECTION'
  | 'SUSPENDED_RETIRED';

export const TEN_STAGE_ORDER: readonly TenStageResearchPhase[] = [
  'MARKET_PATTERN_DISCOVERY',
  'HYPOTHESIS_GENERATION',
  'FEATURE_SELECTION',
  'EXPERIMENT_REGISTRATION',
  'BACKTESTING',
  'STATISTICAL_VALIDATION',
  'OUT_OF_SAMPLE_TESTING',
  'SHADOW_EVALUATION',
  'PERFORMANCE_DEGRADATION_DETECTION',
  'SUSPENDED_RETIRED',
] as const;

export interface TenStageEvidenceSnapshot {
  patternObservationId?: string;
  falsifiableHypothesis?: string;
  selectedFeaturesCount?: number;
  leakageVerified: boolean;
  cumulativeTrials: number;
  backtestTradesCount: number;
  netCostAdjustedSharpe?: number;
  deflatedSharpeProb?: number;
  pboPct?: number;
  oosRetentionRatio?: number;
  oosTradesCount?: number;
  humanApprovedForShadow: boolean;
  humanApproverId?: string;
  shadowEvaluatedTrades?: number;
  liveShadowPsi?: number;
  rollingShadowSharpe?: number;
  degradationReason?: string;
}

export interface TenStageTransitionEntry {
  fromStage: TenStageResearchPhase | null;
  toStage: TenStageResearchPhase;
  actor: string;
  actorType: 'HUMAN' | 'SYSTEM_MONITOR' | 'AI_ADVISOR';
  reason: string;
  atUtc: string;
}

export interface TenStageLifecycleRecord {
  lifecycleId: string;
  strategyName: string;
  symbol: string;
  proposedBy: 'HUMAN' | 'AI_ADVISOR';
  currentStage: TenStageResearchPhase;
  stageNumber: number;
  evidence: TenStageEvidenceSnapshot;
  liveTradingAuthority: false;
  autoPromotionBlocked: true;
  createdAtUtc: string;
  updatedAtUtc: string;
  history: TenStageTransitionEntry[];
}

export function getTenStageNumber(stage: TenStageResearchPhase): number {
  return TEN_STAGE_ORDER.indexOf(stage) + 1;
}

export function createTenStageLifecycleRecord(params: {
  lifecycleId?: string;
  strategyName: string;
  symbol: string;
  proposedBy: 'HUMAN' | 'AI_ADVISOR';
  patternObservationId: string;
  actor: string;
  cumulativeTrials?: number;
  nowUtc?: string;
}): TenStageLifecycleRecord {
  const nowUtc = params.nowUtc ?? new Date().toISOString();
  const id =
    params.lifecycleId?.trim() ||
    `RES10-${sha256Hex(`${params.strategyName}:${params.symbol}:${nowUtc}`).slice(0, 10).toUpperCase()}`;

  return {
    lifecycleId: id,
    strategyName: params.strategyName.trim() || 'Unnamed Strategy Hypothesis',
    symbol: params.symbol.trim().toUpperCase(),
    proposedBy: params.proposedBy,
    currentStage: 'MARKET_PATTERN_DISCOVERY',
    stageNumber: 1,
    evidence: {
      patternObservationId: params.patternObservationId.trim(),
      leakageVerified: false,
      cumulativeTrials: Math.max(1, Math.floor(params.cumulativeTrials ?? 1)),
      backtestTradesCount: 0,
      humanApprovedForShadow: false,
    },
    liveTradingAuthority: false,
    autoPromotionBlocked: true,
    createdAtUtc: nowUtc,
    updatedAtUtc: nowUtc,
    history: [
      {
        fromStage: null,
        toStage: 'MARKET_PATTERN_DISCOVERY',
        actor: params.actor,
        actorType: params.proposedBy === 'AI_ADVISOR' ? 'AI_ADVISOR' : 'HUMAN',
        reason: `Stage 1 pattern discovery initialized (${params.patternObservationId})`,
        atUtc: nowUtc,
      },
    ],
  };
}

export function transitionTenStageLifecycle(params: {
  record: TenStageLifecycleRecord;
  toStage: TenStageResearchPhase;
  actor: string;
  actorType: 'HUMAN' | 'SYSTEM_MONITOR' | 'AI_ADVISOR';
  reason: string;
  evidenceUpdates?: Partial<TenStageEvidenceSnapshot>;
  nowUtc?: string;
}): { ok: true; record: TenStageLifecycleRecord } | { ok: false; code: string; reason: string } {
  const nowUtc = params.nowUtc ?? new Date().toISOString();
  const fromIdx = TEN_STAGE_ORDER.indexOf(params.record.currentStage);
  const toIdx = TEN_STAGE_ORDER.indexOf(params.toStage);
  const mergedEvidence: TenStageEvidenceSnapshot = {
    ...params.record.evidence,
    ...(params.evidenceUpdates ?? {}),
  };

  if (params.record.currentStage === 'SUSPENDED_RETIRED') {
    return {
      ok: false,
      code: 'RETIRED_IMMUTABLE',
      reason: 'Strategy is permanently SUSPENDED_RETIRED (Stage 10). Register a new experiment to re-test.',
    };
  }

  // Any stage may retire immediately to Stage 10 (SUSPENDED_RETIRED), provided actor is not autonomous live promoter
  const isSequentialAdvance = toIdx === fromIdx + 1;
  const isRetirement = params.toStage === 'SUSPENDED_RETIRED';
  if (!isSequentialAdvance && !isRetirement) {
    return {
      ok: false,
      code: 'STAGE_SKIP_FORBIDDEN',
      reason: `Cannot transition from Stage ${fromIdx + 1} (${params.record.currentStage}) directly to Stage ${toIdx + 1} (${params.toStage}). Must follow sequential gated progression.`,
    };
  }

  // AI/Advisor cannot approve Shadow promotion (Stage 8), and cannot bypass statistical/OOS gates
  if (params.toStage === 'HYPOTHESIS_GENERATION') {
    if (!mergedEvidence.falsifiableHypothesis || mergedEvidence.falsifiableHypothesis.trim().length < 12) {
      return {
        ok: false,
        code: 'HYPOTHESIS_UNSPECIFIED',
        reason: 'Stage 2 requires a concrete falsifiableHypothesis (>= 12 chars).',
      };
    }
  } else if (params.toStage === 'FEATURE_SELECTION') {
    if (!mergedEvidence.selectedFeaturesCount || mergedEvidence.selectedFeaturesCount <= 0) {
      return {
        ok: false,
        code: 'NO_FEATURES_SELECTED',
        reason: 'Stage 3 requires positive selectedFeaturesCount.',
      };
    }
  } else if (params.toStage === 'EXPERIMENT_REGISTRATION') {
    if (!mergedEvidence.leakageVerified) {
      return {
        ok: false,
        code: 'DATA_LEAKAGE_UNVERIFIED',
        reason: 'Stage 4 Experiment Registration requires causal leakageVerified=true before backtesting.',
      };
    }
    mergedEvidence.cumulativeTrials = Math.max(1, mergedEvidence.cumulativeTrials);
  } else if (params.toStage === 'BACKTESTING') {
    if (mergedEvidence.backtestTradesCount < 30 || mergedEvidence.netCostAdjustedSharpe === undefined) {
      return {
        ok: false,
        code: 'INSUFFICIENT_BACKTEST_EVIDENCE',
        reason: 'Stage 5 Backtesting completion requires >= 30 cost-adjusted trades and netCostAdjustedSharpe.',
      };
    }
  } else if (params.toStage === 'STATISTICAL_VALIDATION') {
    // Anti-p-hacking / multiple-testing penalty: higher trial count requires higher deflated Sharpe
    const dsr = mergedEvidence.deflatedSharpeProb ?? 0;
    const pbo = mergedEvidence.pboPct ?? 100;
    const trialPenaltyMinDsr = mergedEvidence.cumulativeTrials >= 25 ? 0.95 : 0.90;
    if (dsr < trialPenaltyMinDsr || pbo >= 50 || !mergedEvidence.leakageVerified) {
      return {
        ok: false,
        code: 'STATISTICAL_VALIDATION_FAILED',
        reason: `Stage 6 rejected (anti-overfit gate): DSR=${dsr.toFixed(2)} (req >=${trialPenaltyMinDsr} for ${mergedEvidence.cumulativeTrials} trials), PBO=${pbo}% (<50% req), leakageVerified=${mergedEvidence.leakageVerified}.`,
      };
    }
  } else if (params.toStage === 'OUT_OF_SAMPLE_TESTING') {
    const oosRet = mergedEvidence.oosRetentionRatio ?? 0;
    const oosTrades = mergedEvidence.oosTradesCount ?? 0;
    if (oosTrades < 15 || oosRet < 0.5) {
      return {
        ok: false,
        code: 'OOS_VALIDATION_FAILED',
        reason: `Stage 7 OOS Testing rejected: oosTrades=${oosTrades} (>=15 req), oosRetentionRatio=${oosRet} (>=0.5 req).`,
      };
    }
  } else if (params.toStage === 'SHADOW_EVALUATION') {
    if (params.actorType === 'AI_ADVISOR') {
      return {
        ok: false,
        code: 'AI_GOVERNANCE_PROMOTION_FORBIDDEN',
        reason: 'AI/GPT advisors cannot approve promotion to Shadow Evaluation; human governance sign-off required.',
      };
    }
    if (!mergedEvidence.humanApprovedForShadow || !mergedEvidence.humanApproverId?.trim()) {
      return {
        ok: false,
        code: 'HUMAN_APPROVAL_REQUIRED',
        reason: 'Stage 8 Shadow Evaluation requires explicit humanApprovedForShadow=true and humanApproverId.',
      };
    }
  } else if (params.toStage === 'PERFORMANCE_DEGRADATION_DETECTION') {
    if ((mergedEvidence.shadowEvaluatedTrades ?? 0) < 10) {
      return {
        ok: false,
        code: 'SHADOW_SAMPLE_INSUFFICIENT',
        reason: 'Stage 9 degradation monitoring requires >= 10 shadow-evaluated trades.',
      };
    }
  }

  const next: TenStageLifecycleRecord = {
    ...params.record,
    currentStage: params.toStage,
    stageNumber: toIdx + 1,
    evidence: mergedEvidence,
    liveTradingAuthority: false,
    autoPromotionBlocked: true,
    updatedAtUtc: nowUtc,
    history: [
      {
        fromStage: params.record.currentStage,
        toStage: params.toStage,
        actor: params.actor,
        actorType: params.actorType,
        reason: params.reason.trim() || `Transitioned to Stage ${toIdx + 1}: ${params.toStage}`,
        atUtc: nowUtc,
      },
      ...params.record.history,
    ].slice(0, 40),
  };

  return { ok: true, record: next };
}

export function evaluateStrategyDegradation(params: {
  record: TenStageLifecycleRecord;
  psi: number;
  rollingSharpe: number;
  drawdownPct: number;
  maxAllowedDrawdownPct?: number;
}): {
  degraded: boolean;
  triggers: string[];
  recommendedStage: TenStageResearchPhase;
} {
  const maxDd = params.maxAllowedDrawdownPct ?? 8.0;
  const triggers: string[] = [];
  if (params.psi > 0.25) triggers.push(`FEATURE_DRIFT_PSI=${params.psi.toFixed(3)}>0.25`);
  if (params.rollingSharpe < 0) triggers.push(`NEGATIVE_ROLLING_SHARPE=${params.rollingSharpe.toFixed(2)}`);
  if (params.drawdownPct >= maxDd) triggers.push(`DRAWDOWN_BREACH=${params.drawdownPct.toFixed(2)}%>=${maxDd}%`);

  return {
    degraded: triggers.length > 0,
    triggers,
    recommendedStage: triggers.length > 0 ? 'SUSPENDED_RETIRED' : params.record.currentStage,
  };
}
