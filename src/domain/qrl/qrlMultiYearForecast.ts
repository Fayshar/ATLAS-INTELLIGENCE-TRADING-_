// Pure Domain Layer — QRL-004 Multi-Decade Historical Study (2006–Present) & Event Prediction Engine
// Read-only / isolated simulation & validation engine (`ATLAS_LIVE_TRADING_ENABLED="false"` enforced).
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from '../auditChain.ts';
import { isBarClosedCausalKernel as isBarClosedCausal } from '../unifiedBacktestKernel.ts';
import { type QrlOhlcvBar, createSeededRng } from './qrlPrimitives.ts';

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
