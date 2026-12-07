// Pure Domain Layer — ALAI (ATLAS Liquidity & Auction Intelligence)
// Zero I/O, Zero Framework Dependencies, Strict Causal Bar-by-Bar Evaluation (Zero Lookahead)
//
// Pipeline (ALAI Closed-Loop Architecture):
//   Market Data & Quality Gate
//     -> Liquidity Pool Engine (equal highs/lows, confirmed pivots, session/daily levels, consolidation, retests)
//     -> Sweep Detection Engine (depth/ATR, duration, wick/body, CLV, relVol, spread-adj magnitude, reclaim speed, A–G taxonomy)
//     -> Reclaim & Confirmation Engine + Market Regime Engine
//     -> Multi-Method Volume Profile & Auction Engine (Methods A–D, VAH/VAL/POC/HVN/LVN, EST vs AUTH labeling)
//     -> Context Fusion Engine
//     -> 6-Way Hypothesis Competition (H1..H6 -> BUY | SELL | WAIT | NO-TRADE)
//     -> Quantitative Validation & Empirical Acceptance Gate (RESEARCH-INCOMPLETE when sample < threshold)
//     -> Signal Candidate -> Risk Guardian -> Traceable Event Telemetry Ledger

import type { Candle, OrderBookEntry } from '../types/atlas.ts';
export interface OrderBookDepthLike {
  bids: OrderBookEntry[];
  asks: OrderBookEntry[];
}
import type { MarketStateSnapshot } from './arateEngine.ts';
import {
  type OhlcvBarLike,
  type SweepPocSimulatedTrade,
  candlesToOhlcvBars,
  computeAtrBinRollingPoc,
  computeRollingVolumeProfilePoc,
  computeWilderAtrSeries,
  detectCausalPinePivotHigh,
  detectCausalPinePivotLow,
  evaluateLiquiditySweepRollingPocSeries,
  evaluateSweepAtrPocMagnetSeries,
} from './liquiditySweepPocStrategies.ts';

export type AlaiEpistemicClassification =
  | 'ESTIMATED_OHLCV_POC'
  | 'AUTHORITATIVE_VOLUME_AT_PRICE_POC';

export type AlaiPoolType =
  | 'CONFIRMED_SWING_HIGH'
  | 'CONFIRMED_SWING_LOW'
  | 'EQUAL_HIGHS_CLUSTER'
  | 'EQUAL_LOWS_CLUSTER'
  | 'SESSION_HIGH'
  | 'SESSION_LOW'
  | 'CONSOLIDATION_BOUNDARY'
  | 'REPEATEDLY_TESTED_LEVEL';

export interface AlaiLiquidityPool {
  poolId: string;
  poolType: AlaiPoolType;
  side: 'BUY_SIDE_ABOVE' | 'SELL_SIDE_BELOW';
  price: number;
  toleranceBand: number;
  formationBarIndex: number;
  formationTimeIso: string;
  retestCount: number;
  clusterDensityScore: number; // 0..100
  structuralSignificanceScore: number; // 0..100
  ageBars: number;
  distanceAbs: number;
  distanceAtr: number;
  qualityScorePct: number; // 0..100
  status: 'UNSWEPT' | 'SWEPT_RECLAIMED' | 'SWEPT_BROKEN';
  epistemicNote: string;
}

export type AlaiSweepCategory =
  | 'A_SHALLOW_SWEEP'
  | 'B_DEEP_SWEEP'
  | 'C_FAILED_SWEEP'
  | 'D_REPEATED_SWEEP'
  | 'E_SWEEP_WITH_CONTINUATION'
  | 'F_SWEEP_WITH_REVERSAL'
  | 'G_INSUFFICIENT_EVIDENCE';

export type AlaiReclaimType =
  | 'IMMEDIATE_SINGLE_BAR'
  | 'DELAYED_2_3_BARS'
  | 'MULTI_BAR_GRIND'
  | 'STRONG_DISPLACEMENT'
  | 'WEAK_DISPLACEMENT'
  | 'NO_RECLAIM';

export interface AlaiSweepEvent {
  sweepId: string;
  poolId: string;
  poolType: AlaiPoolType;
  direction: 'BULLISH_LOW_SWEEP' | 'BEARISH_HIGH_SWEEP';
  sweepBarIndex: number;
  sweepTimeIso: string;
  poolPrice: number;
  sweepExtreme: number;
  closePrice: number;
  sweepDepthAtr: number;
  durationBars: number;
  wickToBodyRatio: number;
  closeLocationInRange: number; // 0..1
  volumePercentile: number; // 0..100
  relativeVolume: number;
  spreadAdjustedMagnitudeBps: number;
  reclaimDetected: boolean;
  reclaimType: AlaiReclaimType;
  reclaimSpeedBars: number | null;
  postSweepDisplacementAtr: number;
  opposingLiquidityDistanceAtr: number;
  volumeConfirmed: boolean;
  category: AlaiSweepCategory;
  outcomeNext3BarsR: number | null;
}

export interface AlaiReclaimExpectancyBucket {
  bucketId: string;
  label: string;
  sampleCount: number;
  winRatePct: number | null;
  avgExpectancyR: number | null;
  empiricalStatus: 'MEASURED' | 'RESEARCH-INCOMPLETE';
}

export type VolumeProfileMethodId =
  | 'METHOD_A_MIDPOINT_HL2'
  | 'METHOD_B_UNIFORM_RANGE'
  | 'METHOD_C_OHLCV_WEIGHTED'
  | 'METHOD_D_DEVELOPING_ATR_BIN';

export interface VolumeProfileMethodEstimate {
  methodId: VolumeProfileMethodId;
  label: string;
  methodologyClass: AlaiEpistemicClassification;
  lookbackBars: number;
  binCount: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  hvnLevels: number[];
  lvnLevels: number[];
  pocDistanceAtr: number;
  description: string;
}

export type AlaiAuctionState =
  | 'ACCEPTANCE_IN_VALUE'
  | 'REJECTION_OUTSIDE_VALUE'
  | 'INITIATIVE_EXPANSION'
  | 'ROTATIONAL_BALANCE';

export interface AlaiVolumeProfileComparison {
  methodologyClass: AlaiEpistemicClassification;
  epistemicWarning: string;
  consensusPocPrice: number;
  consensusVahPrice: number;
  consensusValPrice: number;
  valueAreaWidthPct: number;
  valueAreaRegime: 'EXPANDING' | 'CONTRACTING' | 'STABLE';
  pocMigrationDirection: 'UP' | 'DOWN' | 'STABLE';
  pocMigrationDeltaPct: number;
  auctionState: AlaiAuctionState;
  crossMethodSpreadAbs: number;
  crossMethodDivergenceAtr: number;
  methods: VolumeProfileMethodEstimate[];
  histogramBins: Array<{
    priceMid: number;
    midpointVol: number;
    uniformRangeVol: number;
    ohlcvWeightedVol: number;
    isHvn: boolean;
    isLvn: boolean;
    inValueArea: boolean;
  }>;
}

export type AlaiHypothesisId =
  | 'H1_BULLISH_SWEEP_REVERSAL'
  | 'H2_BEARISH_SWEEP_REVERSAL'
  | 'H3_BREAKOUT_CONTINUATION'
  | 'H4_MEAN_REVERSION_TO_POC'
  | 'H5_TREND_CONTINUATION'
  | 'H6_NO_TRADE_INSUFFICIENT_EVIDENCE';

export interface AlaiHypothesisEvaluation {
  hypothesisId: AlaiHypothesisId;
  title: string;
  proposedAction: 'BUY' | 'SELL' | 'WAIT' | 'NO-TRADE';
  rawScore: number; // 0..100
  posteriorProbability: number; // 0..1
  whyGenerated: string;
  supportingEvidence: string[];
  contradictingEvidence: string[];
  unknownFactors: string[];
}

export interface AlaiEmpiricalAcceptanceGate {
  gateId: string;
  label: string;
  thresholdText: string;
  measuredText: string;
  passed: boolean | null;
}

export interface AlaiEmpiricalAcceptanceReport {
  status: 'RESEARCH-INCOMPLETE' | 'REJECTED_BY_GATE' | 'PAPER_ELIGIBLE';
  minRequiredTrades: number;
  totalSampleTrades: number;
  rollingPocTradesCount: number;
  atrMagnetTradesCount: number;
  winRatePct: number | null;
  profitFactor: number | null;
  expectancyR: number | null;
  maxDrawdownPct: number;
  gates: AlaiEmpiricalAcceptanceGate[];
  honestConclusion: string;
}

export interface AlaiTelemetryEventRecord {
  eventId: string;
  strategyId: 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC' | 'STRAT_SWEEP_ATR_POC_MAGNET';
  poolId: string;
  side: 'BUY' | 'SELL';
  formationTimeIso: string;
  sweepTimeIso: string;
  sweepDepthAtr: number;
  reclaimTimeIso: string;
  reclaimSpeedBars: number;
  pocEstimateAtEntry: number;
  pocMethodology: AlaiEpistemicClassification;
  entryPrice: number;
  exitPrice: number;
  mfeR: number;
  maeR: number;
  netReturnPct: number;
  rMultiple: number;
  exitReason: SweepPocSimulatedTrade['exitReason'];
}

export interface AlaiLiquidityAuctionAnalysis {
  version: 'ALAI-v1.0';
  symbol: string;
  timeframe: string;
  evaluatedAtIso: string;
  currentPrice: number;
  atr14: number;
  spreadBps: number;
  regime: string;
  qualityGate: {
    barsAnalyzed: number;
    validAndFresh: boolean;
    orderBookAvailable: boolean;
    pocMethodologyClass: AlaiEpistemicClassification;
    gateVerdict: 'PASS_RESEARCH_ELIGIBLE' | 'DEGRADED_SAMPLE_WARNING';
    notes: string[];
  };
  pools: AlaiLiquidityPool[];
  recentSweeps: AlaiSweepEvent[];
  reclaimBreakdown: AlaiReclaimExpectancyBucket[];
  volumeProfile: AlaiVolumeProfileComparison;
  competingHypotheses: AlaiHypothesisEvaluation[];
  signalCandidate: {
    verdict: 'BUY' | 'SELL' | 'WAIT' | 'NO-TRADE';
    winningHypothesisId: AlaiHypothesisId;
    confidencePct: number;
    uncertaintyPct: number;
    entryReference: number;
    invalidationLevel: number | null;
    targetPocOrLiquidity: number | null;
    riskGuardianAuthorityNote: string;
  };
  empiricalAcceptance: AlaiEmpiricalAcceptanceReport;
  telemetryLedger: AlaiTelemetryEventRecord[];
  feedbackLoopSummary: {
    closedLoopActive: boolean;
    rollingPocSignal: 'BUY' | 'SELL' | 'NONE';
    atrMagnetSignal: 'BUY' | 'SELL' | 'NONE';
    parameterAdjustmentsBlockedWithoutSample: boolean;
    summary: string;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function round(v: number, decimals = 4): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

function computeOrderStatisticsPercentile(arr: readonly number[], value: number): number {
  if (arr.length === 0) return 50;
  let lessOrEqual = 0;
  for (const x of arr) {
    if (x <= value) lessOrEqual += 1;
  }
  return round((lessOrEqual / arr.length) * 100, 1);
}

interface ProfileBinCalc {
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  hvnLevels: number[];
  lvnLevels: number[];
  binMids: number[];
  binVols: number[];
}

function buildHistogramMetrics(
  lo: number,
  binH: number,
  vols: number[]
): ProfileBinCalc {
  const bins = vols.length;
  const binMids = vols.map((_, b) => lo + (b + 0.5) * binH);
  const totalVol = vols.reduce((s, v) => s + v, 0);

  let bestIdx = 0;
  let maxVol = -1;
  for (let b = 0; b < bins; b++) {
    if (vols[b] > maxVol) {
      maxVol = vols[b];
      bestIdx = b;
    }
  }
  const pocPrice = binMids[bestIdx];

  // Expand outward from POC until 70% of profile volume captured (VAH / VAL)
  let vaVol = vols[bestIdx];
  let loIdx = bestIdx;
  let hiIdx = bestIdx;
  const targetVa = totalVol * 0.7;
  while (vaVol < targetVa && (loIdx > 0 || hiIdx < bins - 1)) {
    const upVol = hiIdx + 1 < bins ? vols[hiIdx + 1] : -1;
    const dnVol = loIdx - 1 >= 0 ? vols[loIdx - 1] : -1;
    if (upVol >= dnVol && hiIdx + 1 < bins) {
      hiIdx += 1;
      vaVol += vols[hiIdx];
    } else if (loIdx - 1 >= 0) {
      loIdx -= 1;
      vaVol += vols[loIdx];
    } else {
      break;
    }
  }

  const avgVol = totalVol / Math.max(1, bins);
  const hvnLevels: number[] = [];
  const lvnLevels: number[] = [];
  for (let b = 0; b < bins; b++) {
    if (vols[b] >= avgVol * 1.45) {
      hvnLevels.push(round(binMids[b], 4));
    } else if (vols[b] <= avgVol * 0.45 && vols[b] > 0) {
      lvnLevels.push(round(binMids[b], 4));
    }
  }

  return {
    pocPrice: round(pocPrice, 4),
    vahPrice: round(lo + (hiIdx + 1) * binH, 4),
    valPrice: round(lo + loIdx * binH, 4),
    hvnLevels: hvnLevels.slice(0, 5),
    lvnLevels: lvnLevels.slice(0, 5),
    binMids: binMids.map((m) => round(m, 4)),
    binVols: vols.map((v) => round(v, 2)),
  };
}

function computeMethodVolumeProfiles(
  bars: readonly OhlcvBarLike[],
  currentPrice: number,
  atrVal: number,
  mintick: number
): AlaiVolumeProfileComparison {
  const n = bars.length;
  const lookback = Math.min(100, n);
  const startIdx = Math.max(0, n - lookback);
  const bins = 24;

  let lo = bars[startIdx].low;
  let hi = bars[startIdx].high;
  for (let i = startIdx; i < n; i++) {
    if (bars[i].low < lo) lo = bars[i].low;
    if (bars[i].high > hi) hi = bars[i].high;
  }
  const rng = Math.max(hi - lo, mintick * bins, 1e-6);
  const binH = rng / bins;

  const volsA = new Array<number>(bins).fill(0); // Midpoint hl2
  const volsB = new Array<number>(bins).fill(0); // Uniform range [low, high]
  const volsC = new Array<number>(bins).fill(0); // OHLCV weighted (body + close tilt)

  for (let i = startIdx; i < n; i++) {
    const b = bars[i];
    const barVol = Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 1;

    // Method A: hl2 midpoint
    const midP = (b.high + b.low) / 2;
    const idxA = clamp(Math.floor((midP - lo) / binH), 0, bins - 1);
    volsA[idxA] += barVol;

    // Method B: Uniform spread across [low, high]
    const lowBin = clamp(Math.floor((b.low - lo) / binH), 0, bins - 1);
    const highBin = clamp(Math.floor((b.high - lo) / binH), 0, bins - 1);
    const span = Math.max(1, highBin - lowBin + 1);
    for (let k = lowBin; k <= highBin; k++) {
      volsB[k] += barVol / span;
    }

    // Method C: Body + Close weighted allocation (60% body bins, 25% close bin, 15% wicks)
    const bodyLo = Math.min(b.open, b.close);
    const bodyHi = Math.max(b.open, b.close);
    const bLowBin = clamp(Math.floor((bodyLo - lo) / binH), 0, bins - 1);
    const bHighBin = clamp(Math.floor((bodyHi - lo) / binH), 0, bins - 1);
    const cBin = clamp(Math.floor((b.close - lo) / binH), 0, bins - 1);
    const bSpan = Math.max(1, bHighBin - bLowBin + 1);
    for (let k = bLowBin; k <= bHighBin; k++) {
      volsC[k] += (barVol * 0.6) / bSpan;
    }
    volsC[cBin] += barVol * 0.25;
    for (let k = lowBin; k <= highBin; k++) {
      volsC[k] += (barVol * 0.15) / span;
    }
  }

  const calcA = buildHistogramMetrics(lo, binH, volsA);
  // Cross-check exact Pine midpoint POC for Method A consistency
  const pinePocA = round(computeRollingVolumeProfilePoc(bars, n - 1, lookback, 40, mintick), 4);
  calcA.pocPrice = pinePocA;

  const calcB = buildHistogramMetrics(lo, binH, volsB);
  const calcC = buildHistogramMetrics(lo, binH, volsC);

  // Method D: Developing ATR(100)*0.2 stepped profile on recent bars
  const devLookback = Math.min(48, n);
  const binStep = Math.max(atrVal * 0.2, mintick);
  const devPoc = round(computeAtrBinRollingPoc(bars, n - 1, devLookback, binStep, 80), 4);
  const devStart = Math.max(0, n - devLookback);
  let dLo = bars[devStart].low;
  let dHi = bars[devStart].high;
  for (let i = devStart; i < n; i++) {
    if (bars[i].low < dLo) dLo = bars[i].low;
    if (bars[i].high > dHi) dHi = bars[i].high;
  }
  const dSpan = Math.max(dHi - dLo, mintick);
  const devVah = round(Math.min(dHi, devPoc + dSpan * 0.35), 4);
  const devVal = round(Math.max(dLo, devPoc - dSpan * 0.35), 4);

  // Early-window POC vs current POC for migration + VA expansion check
  const prevEndIdx = Math.max(10, n - Math.min(20, Math.floor(n / 3)));
  const prevPoc = computeRollingVolumeProfilePoc(bars, prevEndIdx, Math.min(80, prevEndIdx + 1), 40, mintick);
  const migrationPct = prevPoc > 0 ? ((calcC.pocPrice - prevPoc) / prevPoc) * 100 : 0;
  const pocMigrationDirection: AlaiVolumeProfileComparison['pocMigrationDirection'] =
    migrationPct > 0.15 ? 'UP' : migrationPct < -0.15 ? 'DOWN' : 'STABLE';

  // Earlier sub-range width check for VA expansion vs contraction
  const earlyBars = bars.slice(Math.max(0, n - 60), Math.max(0, n - 25));
  let earlyRange = rng;
  if (earlyBars.length >= 10) {
    let eLo = earlyBars[0].low;
    let eHi = earlyBars[0].high;
    for (const eb of earlyBars) {
      if (eb.low < eLo) eLo = eb.low;
      if (eb.high > eHi) eHi = eb.high;
    }
    earlyRange = Math.max(1e-6, eHi - eLo);
  }
  const recentBars = bars.slice(Math.max(0, n - 25));
  let recLo = recentBars[0].low;
  let recHi = recentBars[0].high;
  for (const rb of recentBars) {
    if (rb.low < recLo) recLo = rb.low;
    if (rb.high > recHi) recHi = rb.high;
  }
  const recRange = Math.max(1e-6, recHi - recLo);
  const valueAreaRegime: AlaiVolumeProfileComparison['valueAreaRegime'] =
    recRange > earlyRange * 1.18 ? 'EXPANDING' : recRange < earlyRange * 0.82 ? 'CONTRACTING' : 'STABLE';

  const consensusPocPrice = round((calcA.pocPrice + calcB.pocPrice + calcC.pocPrice + devPoc) / 4, 4);
  const consensusVahPrice = round((calcA.vahPrice + calcB.vahPrice + calcC.vahPrice) / 3, 4);
  const consensusValPrice = round((calcA.valPrice + calcB.valPrice + calcC.valPrice) / 3, 4);
  const valueAreaWidthPct = round(((consensusVahPrice - consensusValPrice) / Math.max(1e-6, currentPrice)) * 100, 2);

  const pocs = [calcA.pocPrice, calcB.pocPrice, calcC.pocPrice, devPoc];
  const crossMethodSpreadAbs = round(Math.max(...pocs) - Math.min(...pocs), 4);
  const crossMethodDivergenceAtr = round(crossMethodSpreadAbs / Math.max(1e-6, atrVal), 3);

  const inValue = currentPrice >= consensusValPrice && currentPrice <= consensusVahPrice;
  const lastBar = bars[n - 1];
  const prevBar = bars[Math.max(0, n - 2)];
  let auctionState: AlaiAuctionState = 'ROTATIONAL_BALANCE';
  if (inValue && Math.abs(currentPrice - consensusPocPrice) <= atrVal * 0.45) {
    auctionState = 'ACCEPTANCE_IN_VALUE';
  } else if (!inValue && ((prevBar.close > consensusVahPrice && lastBar.close <= consensusVahPrice) || (prevBar.close < consensusValPrice && lastBar.close >= consensusValPrice))) {
    auctionState = 'REJECTION_OUTSIDE_VALUE';
  } else if (!inValue) {
    auctionState = 'INITIATIVE_EXPANSION';
  }

  const methods: VolumeProfileMethodEstimate[] = [
    {
      methodId: 'METHOD_A_MIDPOINT_HL2',
      label: 'Method A · Midpoint (hl2) Allocation',
      methodologyClass: 'ESTIMATED_OHLCV_POC',
      lookbackBars: lookback,
      binCount: 40,
      pocPrice: calcA.pocPrice,
      vahPrice: calcA.vahPrice,
      valPrice: calcA.valPrice,
      hvnLevels: calcA.hvnLevels,
      lvnLevels: calcA.lvnLevels,
      pocDistanceAtr: round((currentPrice - calcA.pocPrice) / Math.max(1e-6, atrVal), 2),
      description: 'Assigns full bar volume to bar midpoint (hl2); fast baseline matching Pine v6 Rolling POC.',
    },
    {
      methodId: 'METHOD_B_UNIFORM_RANGE',
      label: 'Method B · Uniform Candle-Range Allocation',
      methodologyClass: 'ESTIMATED_OHLCV_POC',
      lookbackBars: lookback,
      binCount: bins,
      pocPrice: calcB.pocPrice,
      vahPrice: calcB.vahPrice,
      valPrice: calcB.valPrice,
      hvnLevels: calcB.hvnLevels,
      lvnLevels: calcB.lvnLevels,
      pocDistanceAtr: round((currentPrice - calcB.pocPrice) / Math.max(1e-6, atrVal), 2),
      description: 'Distributes each candle volume uniformly across all price bins touched from low to high.',
    },
    {
      methodId: 'METHOD_C_OHLCV_WEIGHTED',
      label: 'Method C · OHLCV Body & Close Weighted',
      methodologyClass: 'ESTIMATED_OHLCV_POC',
      lookbackBars: lookback,
      binCount: bins,
      pocPrice: calcC.pocPrice,
      vahPrice: calcC.vahPrice,
      valPrice: calcC.valPrice,
      hvnLevels: calcC.hvnLevels,
      lvnLevels: calcC.lvnLevels,
      pocDistanceAtr: round((currentPrice - calcC.pocPrice) / Math.max(1e-6, atrVal), 2),
      description: 'Concentrates 60% inside [open, close] body, 25% near settlement close, 15% across wicks.',
    },
    {
      methodId: 'METHOD_D_DEVELOPING_ATR_BIN',
      label: 'Method D · Developing ATR-Normalized POC',
      methodologyClass: 'ESTIMATED_OHLCV_POC',
      lookbackBars: devLookback,
      binCount: Math.min(80, Math.max(8, Math.round(rng / binStep))),
      pocPrice: devPoc,
      vahPrice: devVah,
      valPrice: devVal,
      hvnLevels: [devPoc],
      lvnLevels: calcC.lvnLevels.slice(0, 2),
      pocDistanceAtr: round((currentPrice - devPoc) / Math.max(1e-6, atrVal), 2),
      description: 'Adaptive ATR(100)x0.2 bin grid on recent developing auction window.',
    },
  ];

  const histogramBins = calcC.binMids.map((mid, b) => ({
    priceMid: mid,
    midpointVol: calcA.binVols[b] ?? 0,
    uniformRangeVol: calcB.binVols[b] ?? 0,
    ohlcvWeightedVol: calcC.binVols[b] ?? 0,
    isHvn: calcC.hvnLevels.includes(mid),
    isLvn: calcC.lvnLevels.includes(mid),
    inValueArea: mid >= calcC.valPrice && mid <= calcC.vahPrice,
  }));

  return {
    methodologyClass: 'ESTIMATED_OHLCV_POC',
    epistemicWarning:
      'All 4 profiles above are ESTIMATED_OHLCV_POC approximations derived from OHLCV bars; true tick-level AUTHORITATIVE_VOLUME_AT_PRICE_POC requires exchange trade-print footprint data.',
    consensusPocPrice,
    consensusVahPrice,
    consensusValPrice,
    valueAreaWidthPct,
    valueAreaRegime,
    pocMigrationDirection,
    pocMigrationDeltaPct: round(migrationPct, 2),
    auctionState,
    crossMethodSpreadAbs,
    crossMethodDivergenceAtr,
    methods,
    histogramBins,
  };
}

function buildLiquidityPools(
  bars: readonly OhlcvBarLike[],
  atrSeries: number[],
  currentPrice: number,
  mintick: number
): AlaiLiquidityPool[] {
  const n = bars.length;
  const lastAtr = Math.max(atrSeries[n - 1] || 0, mintick);
  const eqTol = lastAtr * 0.16;
  const rawLevels: Array<{
    poolType: AlaiPoolType;
    side: 'BUY_SIDE_ABOVE' | 'SELL_SIDE_BELOW';
    price: number;
    formationIdx: number;
    retests: number;
    significance: number;
  }> = [];

  // 1. Causal confirmed swing pivots (lookback = 5 and 10)
  for (let i = 10; i < n; i++) {
    const ph5 = detectCausalPinePivotHigh(bars, i, 5);
    if (ph5 !== null) {
      rawLevels.push({
        poolType: 'CONFIRMED_SWING_HIGH',
        side: 'BUY_SIDE_ABOVE',
        price: ph5,
        formationIdx: i - 5,
        retests: 1,
        significance: 72,
      });
    }
    const pl5 = detectCausalPinePivotLow(bars, i, 5);
    if (pl5 !== null) {
      rawLevels.push({
        poolType: 'CONFIRMED_SWING_LOW',
        side: 'SELL_SIDE_BELOW',
        price: pl5,
        formationIdx: i - 5,
        retests: 1,
        significance: 72,
      });
    }
  }

  // 2. Prior session / range extremes & consolidation bounds (24-bar & 64-bar)
  if (n >= 24) {
    const sStart = Math.max(0, n - 48);
    const sEnd = n - 24;
    let sessHi = -Infinity;
    let sessHiIdx = sStart;
    let sessLo = Infinity;
    let sessLoIdx = sStart;
    for (let i = sStart; i < sEnd; i++) {
      if (bars[i].high > sessHi) {
        sessHi = bars[i].high;
        sessHiIdx = i;
      }
      if (bars[i].low < sessLo) {
        sessLo = bars[i].low;
        sessLoIdx = i;
      }
    }
    rawLevels.push({
      poolType: 'SESSION_HIGH',
      side: 'BUY_SIDE_ABOVE',
      price: sessHi,
      formationIdx: sessHiIdx,
      retests: 1,
      significance: 82,
    });
    rawLevels.push({
      poolType: 'SESSION_LOW',
      side: 'SELL_SIDE_BELOW',
      price: sessLo,
      formationIdx: sessLoIdx,
      retests: 1,
      significance: 82,
    });
  }

  // Consolidation box boundary over bars [n-30 .. n-5]
  if (n >= 32) {
    let boxHi = -Infinity;
    let boxLo = Infinity;
    let hiIdx = n - 30;
    let loIdx = n - 30;
    for (let i = n - 30; i < n - 5; i++) {
      if (bars[i].high > boxHi) {
        boxHi = bars[i].high;
        hiIdx = i;
      }
      if (bars[i].low < boxLo) {
        boxLo = bars[i].low;
        loIdx = i;
      }
    }
    rawLevels.push({
      poolType: 'CONSOLIDATION_BOUNDARY',
      side: 'BUY_SIDE_ABOVE',
      price: boxHi,
      formationIdx: hiIdx,
      retests: 2,
      significance: 76,
    });
    rawLevels.push({
      poolType: 'CONSOLIDATION_BOUNDARY',
      side: 'SELL_SIDE_BELOW',
      price: boxLo,
      formationIdx: loIdx,
      retests: 2,
      significance: 76,
    });
  }

  // 3. Cluster nearby highs/lows into Equal Highs / Equal Lows / Repeatedly Tested Zones
  const clustered: typeof rawLevels = [];
  for (const cand of rawLevels) {
    const match = clustered.find(
      (c) => c.side === cand.side && Math.abs(c.price - cand.price) <= eqTol
    );
    if (match) {
      match.retests += 1;
      match.price = (match.price + cand.price) / 2;
      match.significance = Math.min(98, match.significance + 8);
      if (cand.side === 'BUY_SIDE_ABOVE' && match.retests >= 2) {
        match.poolType = match.retests >= 3 ? 'REPEATEDLY_TESTED_LEVEL' : 'EQUAL_HIGHS_CLUSTER';
      } else if (cand.side === 'SELL_SIDE_BELOW' && match.retests >= 2) {
        match.poolType = match.retests >= 3 ? 'REPEATEDLY_TESTED_LEVEL' : 'EQUAL_LOWS_CLUSTER';
      }
    } else {
      clustered.push({ ...cand });
    }
  }

  // Count additional price touches between formation and current bar & determine status
  const pools: AlaiLiquidityPool[] = clustered.map((c, idx) => {
    let touches = 0;
    let sweptAndReclaimed = false;
    let sweptAndBroken = false;
    for (let k = c.formationIdx + 2; k < n; k++) {
      if (c.side === 'BUY_SIDE_ABOVE') {
        if (bars[k].high >= c.price - eqTol * 0.5 && bars[k].high <= c.price + eqTol * 0.5) {
          touches += 1;
        }
        if (bars[k].high > c.price && bars[k].close < c.price) {
          sweptAndReclaimed = true;
        } else if (bars[k].close > c.price + lastAtr * 0.25) {
          sweptAndBroken = true;
        }
      } else {
        if (bars[k].low <= c.price + eqTol * 0.5 && bars[k].low >= c.price - eqTol * 0.5) {
          touches += 1;
        }
        if (bars[k].low < c.price && bars[k].close > c.price) {
          sweptAndReclaimed = true;
        } else if (bars[k].close < c.price - lastAtr * 0.25) {
          sweptAndBroken = true;
        }
      }
    }

    const retestCount = c.retests + touches;
    const ageBars = Math.max(1, n - 1 - c.formationIdx);
    const distanceAbs = Math.abs(currentPrice - c.price);
    const distanceAtr = round(distanceAbs / lastAtr, 2);
    const clusterDensityScore = clamp(Math.round(35 + retestCount * 16), 20, 100);
    const proximityScore = clamp(Math.round(100 - distanceAtr * 18), 10, 100);
    const freshnessBonus = ageBars <= 45 ? 10 : ageBars <= 90 ? 4 : -8;
    const qualityScorePct = clamp(
      Math.round(
        clusterDensityScore * 0.35 +
          c.significance * 0.4 +
          proximityScore * 0.25 +
          freshnessBonus
      ),
      15,
      99
    );

    const status: AlaiLiquidityPool['status'] = sweptAndBroken
      ? 'SWEPT_BROKEN'
      : sweptAndReclaimed
      ? 'SWEPT_RECLAIMED'
      : 'UNSWEPT';

    return {
      poolId: `POOL-${String(idx + 1).padStart(2, '0')}-${c.side === 'BUY_SIDE_ABOVE' ? 'BSL' : 'SSL'}`,
      poolType: c.poolType,
      side: c.side,
      price: round(c.price, 4),
      toleranceBand: round(eqTol, 4),
      formationBarIndex: c.formationIdx,
      formationTimeIso: bars[c.formationIdx]?.time ?? new Date().toISOString(),
      retestCount,
      clusterDensityScore,
      structuralSignificanceScore: c.significance,
      ageBars,
      distanceAbs: round(distanceAbs, 4),
      distanceAtr,
      qualityScorePct,
      status,
      epistemicNote:
        'Structural price-action zone inferred from OHLCV highs/lows & retests; actual resting stop order density is unobservable private order-book state.',
    };
  });

  // Sort active nearest/highest-quality first
  return pools
    .sort((a, b) => {
      if (a.status === 'UNSWEPT' && b.status !== 'UNSWEPT') return -1;
      if (b.status === 'UNSWEPT' && a.status !== 'UNSWEPT') return 1;
      return b.qualityScorePct - a.qualityScorePct;
    })
    .slice(0, 14);
}

function analyzeSweepsAndReclaims(
  bars: readonly OhlcvBarLike[],
  pools: readonly AlaiLiquidityPool[],
  atrSeries: number[],
  spreadBps: number,
  mintick: number
): {
  sweeps: AlaiSweepEvent[];
  reclaimBreakdown: AlaiReclaimExpectancyBucket[];
} {
  const n = bars.length;
  const volumes = bars.map((b) => Math.max(0, b.volume || 0));
  const sweeps: AlaiSweepEvent[] = [];

  for (const pool of pools) {
    const startSearch = Math.max(20, pool.formationBarIndex + 2);
    let poolSweepCount = 0;

    for (let i = startSearch; i < n; i++) {
      const b = bars[i];
      const atr = Math.max(atrSeries[i] || mintick, mintick);
      const isHighBreak = pool.side === 'BUY_SIDE_ABOVE' && b.high > pool.price;
      const isLowBreak = pool.side === 'SELL_SIDE_BELOW' && b.low < pool.price;
      if (!isHighBreak && !isLowBreak) continue;

      poolSweepCount += 1;
      const direction: AlaiSweepEvent['direction'] = isLowBreak
        ? 'BULLISH_LOW_SWEEP'
        : 'BEARISH_HIGH_SWEEP';
      const sweepExtreme = isLowBreak ? b.low : b.high;
      const sweepDepthAtr = round(Math.abs(sweepExtreme - pool.price) / atr, 3);
      const range = Math.max(mintick, b.high - b.low);
      const body = Math.max(mintick * 0.25, Math.abs(b.close - b.open));
      const wickSize = isLowBreak
        ? Math.min(b.open, b.close) - b.low
        : b.high - Math.max(b.open, b.close);
      const wickToBodyRatio = round(Math.max(0, wickSize) / body, 2);
      const clv = round((b.close - b.low) / range, 3);

      // Volume stats causal window [i-20..i-1]
      let avgVol = 0;
      for (let v = i - 20; v < i; v++) avgVol += volumes[v];
      avgVol = Math.max(1e-6, avgVol / 20);
      const relVol = round(volumes[i] / avgVol, 2);
      const volPct = computeOrderStatisticsPercentile(volumes.slice(Math.max(0, i - 60), i + 1), volumes[i]);
      const volumeConfirmed = relVol >= 1.2;

      // Reclaim speed search across [i..min(n-1, i+4)]
      let reclaimSpeedBars: number | null = null;
      let reclaimIdx = -1;
      for (let r = i; r <= Math.min(n - 1, i + 4); r++) {
        const reclaimed =
          isLowBreak ? bars[r].close > pool.price : bars[r].close < pool.price;
        if (reclaimed) {
          reclaimSpeedBars = r - i + 1;
          reclaimIdx = r;
          break;
        }
      }

      const reclaimDetected = reclaimSpeedBars !== null;
      const postDispAtr =
        reclaimIdx >= 0 && reclaimIdx + 1 < n
          ? round(
              Math.abs(bars[Math.min(n - 1, reclaimIdx + 2)].close - b.close) / atr,
              2
            )
          : round(Math.abs(b.close - sweepExtreme) / atr, 2);

      let reclaimType: AlaiReclaimType = 'NO_RECLAIM';
      if (reclaimDetected) {
        if (reclaimSpeedBars === 1 && postDispAtr >= 0.75) {
          reclaimType = 'STRONG_DISPLACEMENT';
        } else if (reclaimSpeedBars === 1) {
          reclaimType = 'IMMEDIATE_SINGLE_BAR';
        } else if (reclaimSpeedBars !== null && reclaimSpeedBars <= 3) {
          reclaimType = 'DELAYED_2_3_BARS';
        } else {
          reclaimType = 'MULTI_BAR_GRIND';
        }
      }

      let category: AlaiSweepCategory = 'G_INSUFFICIENT_EVIDENCE';
      if (!volumeConfirmed && sweepDepthAtr < 0.15) {
        category = 'G_INSUFFICIENT_EVIDENCE';
      } else if (poolSweepCount >= 2 && reclaimDetected) {
        category = 'D_REPEATED_SWEEP';
      } else if (!reclaimDetected) {
        // Check continuation
        const continuedBeyond =
          i + 2 < n &&
          (isLowBreak
            ? bars[i + 2].close < pool.price - atr * 0.4
            : bars[i + 2].close > pool.price + atr * 0.4);
        category = continuedBeyond ? 'E_SWEEP_WITH_CONTINUATION' : 'C_FAILED_SWEEP';
      } else if (postDispAtr >= 0.65) {
        category = 'F_SWEEP_WITH_REVERSAL';
      } else if (sweepDepthAtr >= 0.35) {
        category = 'B_DEEP_SWEEP';
      } else {
        category = 'A_SHALLOW_SWEEP';
      }

      // Opposing pool distance
      const opposing = pools.find((op) => op.side !== pool.side);
      const opposingDistAtr = opposing
        ? round(Math.abs(opposing.price - b.close) / atr, 2)
        : 2.5;

      // Forward 3-bar outcome in R units (purely historical diagnostic)
      let outcomeNext3BarsR: number | null = null;
      if (i + 3 < n) {
        const stopDist = Math.max(atr * 0.5, Math.abs(b.close - sweepExtreme));
        const forwardClose = bars[i + 3].close;
        const directionalMove =
          direction === 'BULLISH_LOW_SWEEP'
            ? forwardClose - b.close
            : b.close - forwardClose;
        outcomeNext3BarsR = round(directionalMove / Math.max(1e-6, stopDist), 2);
      }

      const spreadAdjustedMagnitudeBps = round(
        Math.max(0, (Math.abs(sweepExtreme - pool.price) / Math.max(1e-6, pool.price)) * 10_000 - spreadBps),
        1
      );

      sweeps.push({
        sweepId: `SWP-${pool.poolId}-${i}`,
        poolId: pool.poolId,
        poolType: pool.poolType,
        direction,
        sweepBarIndex: i,
        sweepTimeIso: b.time ?? new Date().toISOString(),
        poolPrice: pool.price,
        sweepExtreme: round(sweepExtreme, 4),
        closePrice: round(b.close, 4),
        sweepDepthAtr,
        durationBars: reclaimSpeedBars ?? 1,
        wickToBodyRatio,
        closeLocationInRange: clv,
        volumePercentile: volPct,
        relativeVolume: relVol,
        spreadAdjustedMagnitudeBps,
        reclaimDetected,
        reclaimType,
        reclaimSpeedBars,
        postSweepDisplacementAtr: postDispAtr,
        opposingLiquidityDistanceAtr: opposingDistAtr,
        volumeConfirmed,
        category,
        outcomeNext3BarsR,
      });

      // Avoid logging adjacent duplicate sweeps on the exact same cluster
      i += 3;
    }
  }

  const orderedSweeps = sweeps
    .sort((a, b) => b.sweepBarIndex - a.sweepBarIndex)
    .slice(0, 24);

  const summarizeBucket = (
    bucketId: string,
    label: string,
    items: AlaiSweepEvent[]
  ): AlaiReclaimExpectancyBucket => {
    const measured = items.filter((s) => s.outcomeNext3BarsR !== null);
    if (measured.length < 5) {
      return {
        bucketId,
        label,
        sampleCount: measured.length,
        winRatePct: null,
        avgExpectancyR: null,
        empiricalStatus: 'RESEARCH-INCOMPLETE',
      };
    }
    const wins = measured.filter((s) => (s.outcomeNext3BarsR ?? 0) > 0).length;
    const avgR =
      measured.reduce((sum, s) => sum + (s.outcomeNext3BarsR ?? 0), 0) /
      measured.length;
    return {
      bucketId,
      label,
      sampleCount: measured.length,
      winRatePct: round((wins / measured.length) * 100, 1),
      avgExpectancyR: round(avgR, 2),
      empiricalStatus: 'MEASURED',
    };
  };

  const reclaimBreakdown: AlaiReclaimExpectancyBucket[] = [
    summarizeBucket(
      'IMMEDIATE_RECLAIM',
      'Immediate Reclaim (1 Bar)',
      orderedSweeps.filter((s) => s.reclaimSpeedBars === 1)
    ),
    summarizeBucket(
      'DELAYED_RECLAIM',
      'Delayed Reclaim (2–3 Bars)',
      orderedSweeps.filter((s) => s.reclaimSpeedBars !== null && s.reclaimSpeedBars >= 2 && s.reclaimSpeedBars <= 3)
    ),
    summarizeBucket(
      'VOLUME_CONFIRMED',
      'Abnormal Volume Confirmation (>= 1.2x SMA)',
      orderedSweeps.filter((s) => s.reclaimDetected && s.volumeConfirmed)
    ),
    summarizeBucket(
      'NO_VOLUME_CONF',
      'No Volume Confirmation (< 1.2x SMA)',
      orderedSweeps.filter((s) => s.reclaimDetected && !s.volumeConfirmed)
    ),
    summarizeBucket(
      'NO_RECLAIM_CONT',
      'Failed Reclaim / Continuation',
      orderedSweeps.filter((s) => !s.reclaimDetected)
    ),
  ];

  return { sweeps: orderedSweeps, reclaimBreakdown };
}

export function runAlaiLiquidityAuctionAnalysis(params: {
  symbol: string;
  timeframe: string;
  candles: readonly Candle[];
  orderBook?: OrderBookDepthLike | null;
  marketState?: MarketStateSnapshot | null;
  spreadBps?: number;
  mintick?: number;
  nowIso?: string;
}): AlaiLiquidityAuctionAnalysis {
  const evaluatedAtIso = params.nowIso ?? new Date().toISOString();
  const bars = candlesToOhlcvBars(params.candles);
  const n = bars.length;
  const spreadBps = params.spreadBps ?? 6.5;
  const mintick = Math.max(1e-6, params.mintick ?? (bars[n - 1]?.close > 100 ? 0.01 : 0.0001));

  if (n < 25) {
    const fallbackPrice = bars[n - 1]?.close ?? params.marketState?.lastPrice ?? 0;
    return {
      version: 'ALAI-v1.0',
      symbol: params.symbol,
      timeframe: params.timeframe,
      evaluatedAtIso,
      currentPrice: fallbackPrice,
      atr14: 0,
      spreadBps,
      regime: params.marketState?.regime.current ?? 'UNKNOWN',
      qualityGate: {
        barsAnalyzed: n,
        validAndFresh: false,
        orderBookAvailable: Boolean(params.orderBook),
        pocMethodologyClass: 'ESTIMATED_OHLCV_POC',
        gateVerdict: 'DEGRADED_SAMPLE_WARNING',
        notes: [`Only ${n} bars available (minimum 25 required for structural pool discovery).`],
      },
      pools: [],
      recentSweeps: [],
      reclaimBreakdown: [],
      volumeProfile: {
        methodologyClass: 'ESTIMATED_OHLCV_POC',
        epistemicWarning: 'Insufficient bars for OHLCV Volume Profile estimation.',
        consensusPocPrice: fallbackPrice,
        consensusVahPrice: fallbackPrice,
        consensusValPrice: fallbackPrice,
        valueAreaWidthPct: 0,
        valueAreaRegime: 'STABLE',
        pocMigrationDirection: 'STABLE',
        pocMigrationDeltaPct: 0,
        auctionState: 'ROTATIONAL_BALANCE',
        crossMethodSpreadAbs: 0,
        crossMethodDivergenceAtr: 0,
        methods: [],
        histogramBins: [],
      },
      competingHypotheses: [
        {
          hypothesisId: 'H6_NO_TRADE_INSUFFICIENT_EVIDENCE',
          title: 'H6 · No-Trade / Insufficient Evidence',
          proposedAction: 'NO-TRADE',
          rawScore: 100,
          posteriorProbability: 1,
          whyGenerated: `Insufficient candle depth (${n} bars).`,
          supportingEvidence: ['Data quality gate requires >= 25 bars before structural signals.'],
          contradictingEvidence: [],
          unknownFactors: ['Structural swing pivots', 'Rolling volume profile distribution'],
        },
      ],
      signalCandidate: {
        verdict: 'NO-TRADE',
        winningHypothesisId: 'H6_NO_TRADE_INSUFFICIENT_EVIDENCE',
        confidencePct: 0,
        uncertaintyPct: 100,
        entryReference: fallbackPrice,
        invalidationLevel: null,
        targetPocOrLiquidity: null,
        riskGuardianAuthorityNote: 'Abstaining — insufficient bar history.',
      },
      empiricalAcceptance: {
        status: 'RESEARCH-INCOMPLETE',
        minRequiredTrades: 30,
        totalSampleTrades: 0,
        rollingPocTradesCount: 0,
        atrMagnetTradesCount: 0,
        winRatePct: null,
        profitFactor: null,
        expectancyR: null,
        maxDrawdownPct: 0,
        gates: [],
        honestConclusion: 'RESEARCH-INCOMPLETE: Insufficient historical bars to populate 30-trade minimum.',
      },
      telemetryLedger: [],
      feedbackLoopSummary: {
        closedLoopActive: false,
        rollingPocSignal: 'NONE',
        atrMagnetSignal: 'NONE',
        parameterAdjustmentsBlockedWithoutSample: true,
        summary: 'Research loop standing by for minimum warmup depth.',
      },
    };
  }

  const currentPrice = bars[n - 1].close;
  const atrSeries = computeWilderAtrSeries(bars, 14);
  const atr14 = round(Math.max(atrSeries[n - 1] || mintick, mintick), 4);
  const validAndFresh = params.marketState ? params.marketState.validAndFresh && !params.marketState.noNewEntry : true;
  const regime = params.marketState?.regime.current ?? 'MEAN_REVERTING';

  // 1. Liquidity Pool Engine
  const pools = buildLiquidityPools(bars, atrSeries, currentPrice, mintick);

  // 2. Sweep Detection & Reclaim Engine
  const { sweeps, reclaimBreakdown } = analyzeSweepsAndReclaims(
    bars,
    pools,
    atrSeries,
    spreadBps,
    mintick
  );

  // 3. Multi-Method Volume Profile & Auction Engine
  const volumeProfile = computeMethodVolumeProfiles(bars, currentPrice, atr14, mintick);

  // 4. Execute Pine Sweep + POC research strategies causally over full series for real trade telemetry
  const rollingPocSim = evaluateLiquiditySweepRollingPocSeries(bars, {}, mintick);
  const atrMagnetSim = evaluateSweepAtrPocMagnetSeries(bars, {}, mintick);

  const combinedTrades = [...rollingPocSim.trades, ...atrMagnetSim.trades].sort(
    (a, b) => b.exitBarIndex - a.exitBarIndex
  );

  // Traceable Telemetry Event Ledger with MFE & MAE computed causally over [entry..exit]
  const telemetryLedger: AlaiTelemetryEventRecord[] = combinedTrades.slice(0, 30).map((tr, idx) => {
    let bestFav = 0;
    let worstAdv = 0;
    const stopDist = Math.max(mintick, Math.abs(tr.entryPrice - tr.stopPrice));
    for (let k = tr.entryBarIndex; k <= Math.min(n - 1, tr.exitBarIndex); k++) {
      const fav =
        tr.side === 'BUY' ? bars[k].high - tr.entryPrice : tr.entryPrice - bars[k].low;
      const adv =
        tr.side === 'BUY' ? tr.entryPrice - bars[k].low : bars[k].high - tr.entryPrice;
      if (fav > bestFav) bestFav = fav;
      if (adv > worstAdv) worstAdv = adv;
    }

    const matchingSweep = sweeps.find(
      (s) => Math.abs(s.sweepBarIndex - tr.entryBarIndex) <= 3
    );

    return {
      eventId: `ALAI-EVT-${String(idx + 1).padStart(3, '0')}`,
      strategyId: tr.strategyId,
      poolId: matchingSweep?.poolId ?? `POOL-STRUCT-${tr.entryBarIndex}`,
      side: tr.side,
      formationTimeIso: bars[Math.max(0, tr.entryBarIndex - 10)]?.time ?? evaluatedAtIso,
      sweepTimeIso: bars[tr.entryBarIndex]?.time ?? evaluatedAtIso,
      sweepDepthAtr: matchingSweep?.sweepDepthAtr ?? round(Math.abs(bars[tr.entryBarIndex].low - tr.sweptLevel) / atr14, 2),
      reclaimTimeIso: bars[tr.entryBarIndex]?.time ?? evaluatedAtIso,
      reclaimSpeedBars: matchingSweep?.reclaimSpeedBars ?? 1,
      pocEstimateAtEntry: round(tr.pocPriceAtEntry, 4),
      pocMethodology: 'ESTIMATED_OHLCV_POC',
      entryPrice: round(tr.entryPrice, 4),
      exitPrice: round(tr.exitPrice, 4),
      mfeR: round(bestFav / stopDist, 2),
      maeR: round(worstAdv / stopDist, 2),
      netReturnPct: tr.netReturnPct,
      rMultiple: tr.rMultiple,
      exitReason: tr.exitReason,
    };
  });

  // 5. Empirical Acceptance Gate Evaluation (Scientific honesty rule: never fabricate stats!)
  const minRequiredTrades = 30;
  const totalTrades = combinedTrades.length;
  const winsCount = combinedTrades.filter((t) => t.netReturnPct > 0).length;
  const grossWinPct = combinedTrades.filter((t) => t.netReturnPct > 0).reduce((s, t) => s + t.netReturnPct, 0);
  const grossLossPct = Math.abs(combinedTrades.filter((t) => t.netReturnPct <= 0).reduce((s, t) => s + t.netReturnPct, 0));
  const winRatePct = totalTrades > 0 ? round((winsCount / totalTrades) * 100, 1) : null;
  const profitFactor = totalTrades > 0 ? (grossLossPct > 1e-6 ? round(grossWinPct / grossLossPct, 2) : grossWinPct > 0 ? 3.5 : 0) : null;
  const expectancyR = totalTrades > 0 ? round(combinedTrades.reduce((s, t) => s + t.rMultiple, 0) / totalTrades, 3) : null;
  const maxDrawdownPct = round(Math.max(rollingPocSim.maxDrawdownPct, atrMagnetSim.maxDrawdownPct), 2);

  const sampleSufficient = totalTrades >= minRequiredTrades;
  const pfPass = sampleSufficient && (profitFactor ?? 0) >= 1.15;
  const expPass = sampleSufficient && (expectancyR ?? -1) > 0.05;
  const ddPass = sampleSufficient && maxDrawdownPct <= 15.0;

  let acceptStatus: AlaiEmpiricalAcceptanceReport['status'] = 'RESEARCH-INCOMPLETE';
  let honestConclusion = `RESEARCH-INCOMPLETE: Observed ${totalTrades}/${minRequiredTrades} sweep+POC trades on current ${n}-bar series; parameter tuning & promotion blocked until minimum empirical sample is reached.`;
  if (sampleSufficient) {
    if (pfPass && expPass && ddPass) {
      acceptStatus = 'PAPER_ELIGIBLE';
      honestConclusion = `Empirical sample (${totalTrades} trades) passes expectancy (${expectancyR}R), PF (${profitFactor}), and DD (${maxDrawdownPct}%) gates for Paper evaluation only.`;
    } else {
      acceptStatus = 'REJECTED_BY_GATE';
      honestConclusion = `Empirical sample (${totalTrades} trades) failed acceptance gates (Expectancy=${expectancyR}R, PF=${profitFactor}, MaxDD=${maxDrawdownPct}%); remains blocked from deployment.`;
    }
  }

  const empiricalAcceptance: AlaiEmpiricalAcceptanceReport = {
    status: acceptStatus,
    minRequiredTrades,
    totalSampleTrades: totalTrades,
    rollingPocTradesCount: rollingPocSim.trades.length,
    atrMagnetTradesCount: atrMagnetSim.trades.length,
    winRatePct,
    profitFactor,
    expectancyR,
    maxDrawdownPct,
    gates: [
      {
        gateId: 'GATE_SAMPLE_SIZE',
        label: 'Minimum Empirical Trade Sample',
        thresholdText: `>= ${minRequiredTrades} unique sweep events`,
        measuredText: `${totalTrades} trades`,
        passed: sampleSufficient,
      },
      {
        gateId: 'GATE_EXPECTANCY',
        label: 'Net Cost-Adjusted Expectancy (R)',
        thresholdText: '> +0.05R',
        measuredText: expectancyR !== null ? `${expectancyR >= 0 ? '+' : ''}${expectancyR}R` : 'INSUFFICIENT_SAMPLE',
        passed: sampleSufficient ? expPass : null,
      },
      {
        gateId: 'GATE_PROFIT_FACTOR',
        label: 'Cost-Adjusted Profit Factor',
        thresholdText: '>= 1.15',
        measuredText: profitFactor !== null ? `${profitFactor}` : 'INSUFFICIENT_SAMPLE',
        passed: sampleSufficient ? pfPass : null,
      },
      {
        gateId: 'GATE_MAX_DD',
        label: 'Simulated Peak-to-Trough Drawdown',
        thresholdText: '<= 15.0%',
        measuredText: `${maxDrawdownPct}%`,
        passed: sampleSufficient ? ddPass : null,
      },
    ],
    honestConclusion,
  };

  // 6. 6-Way Hypothesis Competition (Context Fusion -> Competing Hypotheses)
  const latestSweep = sweeps[0];
  const recentSweepAge = latestSweep ? n - 1 - latestSweep.sweepBarIndex : 999;
  const pocDistAtr = (currentPrice - volumeProfile.consensusPocPrice) / Math.max(1e-6, atr14);
  const nearestLowPool = pools.find((p) => p.side === 'SELL_SIDE_BELOW' && p.status === 'UNSWEPT');
  const nearestHighPool = pools.find((p) => p.side === 'BUY_SIDE_ABOVE' && p.status === 'UNSWEPT');
  const isBullSweepSignal =
    rollingPocSim.latestSignal.signal === 'BUY' ||
    atrMagnetSim.latestSignal.signal === 'BUY' ||
    (latestSweep?.direction === 'BULLISH_LOW_SWEEP' && latestSweep.reclaimDetected && recentSweepAge <= 4);
  const isBearSweepSignal =
    rollingPocSim.latestSignal.signal === 'SELL' ||
    atrMagnetSim.latestSignal.signal === 'SELL' ||
    (latestSweep?.direction === 'BEARISH_HIGH_SWEEP' && latestSweep.reclaimDetected && recentSweepAge <= 4);

  const isTrendingRegime = regime === 'TRENDING_UP' || regime === 'TRENDING_DOWN';

  const h1Score = clamp(
    18 +
      (isBullSweepSignal ? 44 : 0) +
      (pocDistAtr < -0.5 ? 16 : 0) +
      (latestSweep?.volumeConfirmed && latestSweep.direction === 'BULLISH_LOW_SWEEP' ? 12 : 0) -
      (isTrendingRegime && pocDistAtr < -2 ? 12 : 0),
    5,
    92
  );
  const h2Score = clamp(
    18 +
      (isBearSweepSignal ? 44 : 0) +
      (pocDistAtr > 0.5 ? 16 : 0) +
      (latestSweep?.volumeConfirmed && latestSweep.direction === 'BEARISH_HIGH_SWEEP' ? 12 : 0) -
      (isTrendingRegime && pocDistAtr > 2 ? 12 : 0),
    5,
    92
  );
  const h3Score = clamp(
    16 +
      (latestSweep && !latestSweep.reclaimDetected && recentSweepAge <= 4 ? 42 : 0) +
      (volumeProfile.auctionState === 'INITIATIVE_EXPANSION' ? 18 : 0) +
      (volumeProfile.valueAreaRegime === 'EXPANDING' ? 10 : 0),
    5,
    88
  );
  const h4Score = clamp(
    22 +
      (Math.abs(pocDistAtr) >= 0.8 && Math.abs(pocDistAtr) <= 3.5 ? 28 : 0) +
      (regime === 'MEAN_REVERTING' ? 20 : 0) +
      (volumeProfile.auctionState === 'REJECTION_OUTSIDE_VALUE' ? 14 : 0),
    8,
    88
  );
  const h5Score = clamp(
    15 +
      (isTrendingRegime ? 30 : 0) +
      (volumeProfile.pocMigrationDirection !== 'STABLE' ? 18 : 0) +
      (volumeProfile.auctionState === 'INITIATIVE_EXPANSION' ? 15 : 0),
    5,
    86
  );
  const h6Score = clamp(
    25 +
      (!validAndFresh ? 60 : 0) +
      (volumeProfile.crossMethodDivergenceAtr > 0.8 ? 16 : 0) +
      (!sampleSufficient ? 15 : 0) +
      (!isBullSweepSignal && !isBearSweepSignal && Math.abs(pocDistAtr) < 0.4 ? 22 : 0),
    15,
    96
  );

  const scoreSum = Math.max(1, h1Score + h2Score + h3Score + h4Score + h5Score + h6Score);
  const h4Side: 'BUY' | 'SELL' | 'WAIT' = pocDistAtr < -0.5 ? 'BUY' : pocDistAtr > 0.5 ? 'SELL' : 'WAIT';
  const h5Side: 'BUY' | 'SELL' | 'WAIT' =
    volumeProfile.pocMigrationDirection === 'UP'
      ? 'BUY'
      : volumeProfile.pocMigrationDirection === 'DOWN'
      ? 'SELL'
      : 'WAIT';

  const competingHypotheses: AlaiHypothesisEvaluation[] = [
    {
      hypothesisId: 'H1_BULLISH_SWEEP_REVERSAL',
      title: 'H1 · Bullish Sweep Reversal',
      proposedAction: isBullSweepSignal ? 'BUY' : 'WAIT',
      rawScore: h1Score,
      posteriorProbability: round(h1Score / scoreSum, 3),
      whyGenerated: isBullSweepSignal
        ? `Sell-side pool sweep + close reclaim detected within last ${recentSweepAge} bars with ${pocDistAtr < 0 ? 'above-spot' : 'nearby'} consensus POC $${volumeProfile.consensusPocPrice}.`
        : 'Evaluated continuously against nearest sell-side structural pool below market.',
      supportingEvidence: [
        isBullSweepSignal ? 'Confirmed wick below prior low & reclaim on close' : 'Baseline structural pool tracked below market',
        pocDistAtr < -0.4 ? `Consensus POC $${volumeProfile.consensusPocPrice} sits ${Math.abs(pocDistAtr).toFixed(2)} ATR above spot` : 'POC within local rotation',
      ],
      contradictingEvidence: [
        !isBullSweepSignal ? 'No active bullish sweep + volume reclaim on latest close' : 'OHLCV POC only (non-tick footprint)',
      ],
      unknownFactors: ['Actual resting sell-stop book depth below pool', 'Hidden iceberg absorption'],
    },
    {
      hypothesisId: 'H2_BEARISH_SWEEP_REVERSAL',
      title: 'H2 · Bearish Sweep Reversal',
      proposedAction: isBearSweepSignal ? 'SELL' : 'WAIT',
      rawScore: h2Score,
      posteriorProbability: round(h2Score / scoreSum, 3),
      whyGenerated: isBearSweepSignal
        ? `Buy-side pool sweep + rejection below pool within ${recentSweepAge} bars targeting value area / POC.`
        : 'Evaluated continuously against nearest buy-side structural pool above market.',
      supportingEvidence: [
        isBearSweepSignal ? 'Wick above prior high + bearish close back inside pool' : 'Active buy-side liquidity pool tracked above market',
        pocDistAtr > 0.4 ? `Consensus POC $${volumeProfile.consensusPocPrice} lies ${pocDistAtr.toFixed(2)} ATR below spot` : 'No stretched premium vs POC',
      ],
      contradictingEvidence: [
        !isBearSweepSignal ? 'No confirmed bearish sweep + reclaim on current close' : 'Potential trend continuation risk',
      ],
      unknownFactors: ['Resting buy-stop / short-cover cluster density above high'],
    },
    {
      hypothesisId: 'H3_BREAKOUT_CONTINUATION',
      title: 'H3 · Breakout Continuation (Failed Reclaim)',
      proposedAction:
        latestSweep && !latestSweep.reclaimDetected && recentSweepAge <= 4
          ? latestSweep.direction === 'BEARISH_HIGH_SWEEP'
            ? 'BUY'
            : 'SELL'
          : 'WAIT',
      rawScore: h3Score,
      posteriorProbability: round(h3Score / scoreSum, 3),
      whyGenerated: 'Guards against fading genuine breakouts by testing acceptance outside swept liquidity.',
      supportingEvidence: [
        `Auction state: ${volumeProfile.auctionState}`,
        `Value Area regime: ${volumeProfile.valueAreaRegime}`,
      ],
      contradictingEvidence: [
        latestSweep?.reclaimDetected ? 'Latest sweep already reclaimed back inside prior range' : 'Monitoring breakout acceptance follow-through',
      ],
      unknownFactors: ['Institutional initiative volume persistence across sessions'],
    },
    {
      hypothesisId: 'H4_MEAN_REVERSION_TO_POC',
      title: 'H4 · Mean Reversion Toward Consensus POC',
      proposedAction: h4Side,
      rawScore: h4Score,
      posteriorProbability: round(h4Score / scoreSum, 3),
      whyGenerated: `Evaluates price dislocation (${pocDistAtr.toFixed(2)} ATR from consensus POC $${volumeProfile.consensusPocPrice}) conditioned on auction regime.`,
      supportingEvidence: [
        `Regime ${regime} · Distance from consensus POC: ${pocDistAtr.toFixed(2)} ATR`,
        `Cross-method POC spread: ${volumeProfile.crossMethodDivergenceAtr} ATR`,
      ],
      contradictingEvidence: [
        volumeProfile.crossMethodDivergenceAtr > 0.75
          ? `High POC uncertainty across Methods A–D (${volumeProfile.crossMethodDivergenceAtr} ATR divergence)`
          : 'Requires sweep or rejection trigger for precision timing',
      ],
      unknownFactors: ['Authoritative tick-level volume-at-price node thickness'],
    },
    {
      hypothesisId: 'H5_TREND_CONTINUATION',
      title: 'H5 · Trend & POC Migration Continuation',
      proposedAction: h5Side,
      rawScore: h5Score,
      posteriorProbability: round(h5Score / scoreSum, 3),
      whyGenerated: `Tracks rolling POC migration (${volumeProfile.pocMigrationDirection} ${volumeProfile.pocMigrationDeltaPct}%) and initiative value expansion.`,
      supportingEvidence: [
        `POC Migration: ${volumeProfile.pocMigrationDirection} (${volumeProfile.pocMigrationDeltaPct}%)`,
        `HMM/ARATE Regime: ${regime}`,
      ],
      contradictingEvidence: [
        regime === 'MEAN_REVERTING' ? 'Current regime favors balance rotation over trend extension' : 'Stretch risk near opposing pool',
      ],
      unknownFactors: ['Higher-timeframe institutional rebalancing schedule'],
    },
    {
      hypothesisId: 'H6_NO_TRADE_INSUFFICIENT_EVIDENCE',
      title: 'H6 · No-Trade / Insufficient Evidence Abstention',
      proposedAction: 'NO-TRADE',
      rawScore: h6Score,
      posteriorProbability: round(h6Score / scoreSum, 3),
      whyGenerated: 'Mandatory epistemic baseline blocking forced trades when evidence, calibration, or sample depth is weak.',
      supportingEvidence: [
        !sampleSufficient ? `Empirical gate status: RESEARCH-INCOMPLETE (${totalTrades}/${minRequiredTrades} trades)` : 'Sample threshold met',
        !validAndFresh ? 'Feed freshness / quarantine flag active' : 'Data quality gate nominal',
        `POC methodology: ${volumeProfile.methodologyClass}`,
      ],
      contradictingEvidence: [
        isBullSweepSignal || isBearSweepSignal ? 'Active sweep signal observed in Pine v6 engine' : 'None',
      ],
      unknownFactors: ['Private broker/dealer inventory books', 'True stop-cluster size'],
    },
  ];

  const sortedH = [...competingHypotheses].sort((a, b) => b.rawScore - a.rawScore);
  const winner = sortedH[0];
  const confidencePct = round(winner.posteriorProbability * 100, 1);

  return {
    version: 'ALAI-v1.0',
    symbol: params.symbol,
    timeframe: params.timeframe,
    evaluatedAtIso,
    currentPrice: round(currentPrice, 4),
    atr14,
    spreadBps,
    regime,
    qualityGate: {
      barsAnalyzed: n,
      validAndFresh,
      orderBookAvailable: Boolean(params.orderBook),
      pocMethodologyClass: 'ESTIMATED_OHLCV_POC',
      gateVerdict: validAndFresh && n >= 60 ? 'PASS_RESEARCH_ELIGIBLE' : 'DEGRADED_SAMPLE_WARNING',
      notes: [
        `${n} historical bars processed strictly causally (zero future lookahead).`,
        'Volume Profile uses ESTIMATED_OHLCV_POC across Methods A–D (not exchange tick footprint).',
        !sampleSufficient
          ? `Empirical sample ${totalTrades}/${minRequiredTrades} trades -> status locked at RESEARCH-INCOMPLETE.`
          : `Empirical sample (${totalTrades} trades) evaluated cleanly.`,
      ],
    },
    pools,
    recentSweeps: sweeps,
    reclaimBreakdown,
    volumeProfile,
    competingHypotheses,
    signalCandidate: {
      verdict: !validAndFresh ? 'NO-TRADE' : winner.proposedAction,
      winningHypothesisId: winner.hypothesisId,
      confidencePct,
      uncertaintyPct: round(100 - confidencePct, 1),
      entryReference: round(currentPrice, 4),
      invalidationLevel:
        winner.proposedAction === 'BUY'
          ? nearestLowPool?.price ?? round(currentPrice - atr14 * 1.25, 4)
          : winner.proposedAction === 'SELL'
          ? nearestHighPool?.price ?? round(currentPrice + atr14 * 1.25, 4)
          : null,
      targetPocOrLiquidity:
        winner.proposedAction === 'BUY' || winner.proposedAction === 'SELL'
          ? volumeProfile.consensusPocPrice
          : null,
      riskGuardianAuthorityNote:
        'Candidate Signal Only — ALAI cannot authorize orders; Independent Risk Guardian holds sole execution veto.',
    },
    empiricalAcceptance,
    telemetryLedger,
    feedbackLoopSummary: {
      closedLoopActive: true,
      rollingPocSignal: rollingPocSim.latestSignal.signal,
      atrMagnetSignal: atrMagnetSim.latestSignal.signal,
      parameterAdjustmentsBlockedWithoutSample: !sampleSufficient,
      summary: sampleSufficient
        ? `Closed-loop empirical audit complete (${totalTrades} trades, PF=${profitFactor}, Expectancy=${expectancyR}R).`
        : `Feedback loop active in observation mode — optimization blocked until >= ${minRequiredTrades} unique sweep events accumulate.`,
    },
  };
}
