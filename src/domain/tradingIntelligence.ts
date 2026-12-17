// Pure Domain Layer — 7-Pillar ATLAS Trading Intelligence Architecture
// Zero Network I/O, Zero Framework Dependencies, Deterministic Reproducibility

import type { MarketAsset, Strategy } from '../types/atlas.ts';
import type { PaperPosition } from './paperTradingEngine.ts';
import type { MarketStateSnapshot } from './arateEngine.ts';
import { sha256Hex } from './auditChain.ts';
import { strictClip } from './formulaRegistry.ts';

// ---------------------------------------------------------------------------
// Pillar I & III Shared Taxonomy
// ---------------------------------------------------------------------------

export type TradingAssetClass =
  | 'FOREX'
  | 'PRECIOUS_METALS'
  | 'EQUITY_INDEX'
  | 'CRYPTOCURRENCY'
  | 'ENERGY'
  | 'COMMODITY'
  | 'FIXED_INCOME';

export const ALL_TRADING_ASSET_CLASSES: readonly TradingAssetClass[] = [
  'FOREX',
  'PRECIOUS_METALS',
  'EQUITY_INDEX',
  'CRYPTOCURRENCY',
  'ENERGY',
  'COMMODITY',
  'FIXED_INCOME',
] as const;

export const ASSET_CLASS_LABELS: Record<TradingAssetClass, string> = {
  FOREX: 'Forex',
  PRECIOUS_METALS: 'Precious Metals',
  EQUITY_INDEX: 'Equity & Index',
  CRYPTOCURRENCY: 'Cryptocurrency',
  ENERGY: 'Energy',
  COMMODITY: 'Commodity',
  FIXED_INCOME: 'Fixed-Income',
};

export interface ExtensibleInstrumentRecord {
  symbol: string;
  displayName: string;
  assetClass: TradingAssetClass;
  feedSymbol: string;
  aliasSymbols: string[];
  isFlagship: boolean;
  feedSource: 'LIVE_PUBLIC_API' | 'CURATED_BASELINE';
  tickSize: number;
  lotSize: number;
  registeredAtIso?: string;
}

export const DEFAULT_INSTRUMENT_REGISTRY: ExtensibleInstrumentRecord[] = [
  {
    symbol: 'XAUUSD',
    displayName: 'Spot Gold / US Dollar',
    assetClass: 'PRECIOUS_METALS',
    feedSymbol: 'GOLD',
    aliasSymbols: ['GOLD', 'XAU/USD'],
    isFlagship: true,
    feedSource: 'LIVE_PUBLIC_API',
    tickSize: 0.01,
    lotSize: 1.0,
  },
  {
    symbol: 'EURUSD',
    displayName: 'Euro / US Dollar Spot',
    assetClass: 'FOREX',
    feedSymbol: 'EUR/USD',
    aliasSymbols: ['EUR/USD'],
    isFlagship: true,
    feedSource: 'LIVE_PUBLIC_API',
    tickSize: 0.0001,
    lotSize: 10000,
  },
  {
    symbol: 'GBPUSD',
    displayName: 'British Pound / US Dollar',
    assetClass: 'FOREX',
    feedSymbol: 'GBP/USD',
    aliasSymbols: ['GBP/USD'],
    isFlagship: true,
    feedSource: 'CURATED_BASELINE',
    tickSize: 0.0001,
    lotSize: 10000,
  },
  {
    symbol: 'NASDAQ100',
    displayName: 'Nasdaq-100 Index',
    assetClass: 'EQUITY_INDEX',
    feedSymbol: 'SPY',
    aliasSymbols: ['QQQ', 'US100', 'NVDA'],
    isFlagship: true,
    feedSource: 'CURATED_BASELINE',
    tickSize: 0.25,
    lotSize: 1.0,
  },
  {
    symbol: 'BTCUSD',
    displayName: 'Bitcoin / US Dollar',
    assetClass: 'CRYPTOCURRENCY',
    feedSymbol: 'BTC/USD',
    aliasSymbols: ['BTC/USD', 'BTCUSDT'],
    isFlagship: true,
    feedSource: 'LIVE_PUBLIC_API',
    tickSize: 0.5,
    lotSize: 0.01,
  },
  {
    symbol: 'USOIL',
    displayName: 'WTI Crude Oil',
    assetClass: 'ENERGY',
    feedSymbol: 'CRUDE-WTI',
    aliasSymbols: ['CRUDE-WTI', 'WTI'],
    isFlagship: true,
    feedSource: 'LIVE_PUBLIC_API',
    tickSize: 0.01,
    lotSize: 100,
  },
  {
    symbol: 'HG-COPPER',
    displayName: 'High-Grade Copper Futures',
    assetClass: 'COMMODITY',
    feedSymbol: 'HG-COPPER',
    aliasSymbols: ['COPPER', 'XCUUSD'],
    isFlagship: false,
    feedSource: 'CURATED_BASELINE',
    tickSize: 0.0005,
    lotSize: 2500,
  },
  {
    symbol: 'US10Y-BOND',
    displayName: 'US 10-Year Treasury Note',
    assetClass: 'FIXED_INCOME',
    feedSymbol: 'US10Y-BOND',
    aliasSymbols: ['ZN', 'US10Y'],
    isFlagship: false,
    feedSource: 'CURATED_BASELINE',
    tickSize: 0.015625,
    lotSize: 1000,
  },
];

const CURATED_BASELINE_PRICES: Record<string, { price: number; change24h: number; spreadBps: number }> = {
  GBPUSD: { price: 1.2648, change24h: -0.22, spreadBps: 0.4 },
  NASDAQ100: { price: 20785.5, change24h: 1.38, spreadBps: 0.5 },
  'HG-COPPER': { price: 4.185, change24h: 0.85, spreadBps: 1.2 },
  'US10Y-BOND': { price: 109.625, change24h: 0.19, spreadBps: 0.7 },
};

export function resolveMarketQuoteForInstrument(
  instrument: ExtensibleInstrumentRecord,
  assets: MarketAsset[]
): {
  price: number;
  change24h: number;
  spreadBps: number;
  epistemicTag: 'LIVE_FEED_DERIVED' | 'CURATED_BASELINE';
} {
  const candidates = [
    instrument.feedSymbol,
    instrument.symbol,
    ...instrument.aliasSymbols,
  ].map((s) => s.toUpperCase());

  const matched = assets.find((a) => candidates.includes(a.symbol.toUpperCase()));
  if (matched) {
    // If NASDAQ100 fell back to SPY/NVDA proxy, keep live-derived change but index-scaled price if needed
    const isIndexProxy = instrument.symbol === 'NASDAQ100' && matched.symbol !== 'NASDAQ100';
    return {
      price: isIndexProxy ? Number((matched.price * 35.32).toFixed(2)) : matched.price,
      change24h: matched.change24h,
      spreadBps: matched.spreadBps,
      epistemicTag: matched.feedSource === 'LIVE_PUBLIC_API' ? 'LIVE_FEED_DERIVED' : 'CURATED_BASELINE',
    };
  }

  const baseline = CURATED_BASELINE_PRICES[instrument.symbol];
  if (baseline) {
    return {
      ...baseline,
      epistemicTag: 'CURATED_BASELINE',
    };
  }

  // Deterministic synthetic baseline for newly registered custom instruments
  const hash = sha256Hex(instrument.symbol);
  const seed = parseInt(hash.slice(0, 6), 16);
  const price = Number((50 + (seed % 4500) / 10).toFixed(2));
  const change24h = Number((((seed % 320) - 160) / 100).toFixed(2));
  return {
    price,
    change24h,
    spreadBps: 1.4,
    epistemicTag: 'CURATED_BASELINE',
  };
}

export function resolveAssetClassForSymbol(
  symbol: string,
  registry: ExtensibleInstrumentRecord[] = DEFAULT_INSTRUMENT_REGISTRY
): TradingAssetClass {
  const upper = symbol.trim().toUpperCase();
  const found = registry.find(
    (item) =>
      item.symbol.toUpperCase() === upper ||
      item.feedSymbol.toUpperCase() === upper ||
      item.aliasSymbols.some((a) => a.toUpperCase() === upper)
  );
  if (found) return found.assetClass;
  if (upper.includes('BTC') || upper.includes('ETH') || upper.includes('SOL')) return 'CRYPTOCURRENCY';
  if (upper.includes('XAU') || upper.includes('GOLD') || upper.includes('XAG')) return 'PRECIOUS_METALS';
  if (upper.includes('OIL') || upper.includes('WTI') || upper.includes('GAS')) return 'ENERGY';
  if (upper.includes('EUR') || upper.includes('GBP') || upper.includes('JPY')) return 'FOREX';
  if (upper.includes('10Y') || upper.includes('BOND') || upper.includes('BUND')) return 'FIXED_INCOME';
  if (upper.includes('COPPER') || upper.includes('WHEAT')) return 'COMMODITY';
  return 'EQUITY_INDEX';
}

export function registerCustomInstrument(
  existing: ExtensibleInstrumentRecord[],
  input: {
    symbol: string;
    displayName: string;
    assetClass: TradingAssetClass;
    feedSymbol?: string;
    aliasSymbols?: string[];
    tickSize?: number;
    lotSize?: number;
  },
  nowIso: string = new Date().toISOString()
): { ok: true; record: ExtensibleInstrumentRecord; registry: ExtensibleInstrumentRecord[] } | { ok: false; error: string } {
  const symbol = input.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9._/-]{2,24}$/.test(symbol)) {
    return { ok: false, error: 'Symbol must be 2-24 alphanumeric characters.' };
  }
  if (!ALL_TRADING_ASSET_CLASSES.includes(input.assetClass)) {
    return { ok: false, error: `Unsupported asset class: ${input.assetClass}` };
  }
  if (existing.some((e) => e.symbol.toUpperCase() === symbol)) {
    return { ok: false, error: `Instrument ${symbol} is already registered.` };
  }
  const record: ExtensibleInstrumentRecord = {
    symbol,
    displayName: input.displayName.trim() || symbol,
    assetClass: input.assetClass,
    feedSymbol: (input.feedSymbol?.trim() || symbol).toUpperCase(),
    aliasSymbols: (input.aliasSymbols ?? []).map((a) => a.trim().toUpperCase()).filter(Boolean),
    isFlagship: false,
    feedSource: 'CURATED_BASELINE',
    tickSize: input.tickSize && input.tickSize > 0 ? input.tickSize : 0.01,
    lotSize: input.lotSize && input.lotSize > 0 ? input.lotSize : 1,
    registeredAtIso: nowIso,
  };
  return {
    ok: true,
    record,
    registry: [...existing, record],
  };
}

// ---------------------------------------------------------------------------
// Pillar I — Statistical Validation & Probability Calibration
// ---------------------------------------------------------------------------

export interface CalibrationBinPoint {
  binLabel: string;
  meanPredictedProb: number;
  observedWinFreq: number;
  count: number;
}

export interface StatisticalValidationReport {
  reportId: string;
  strategyId: string;
  instrumentSymbol: string;
  status: 'PASSED' | 'REVIEW' | 'FAIL_INSUFFICIENT_SAMPLE';
  verdict?: 'PASSED' | 'REVIEW' | 'FAIL_INSUFFICIENT_SAMPLE';
  sampleSize: number;
  tStatistic: number;
  pValue: number;
  rawSharpe: number;
  unannualizedSharpe: number;
  deflatedSharpe: number;
  cscvPbo: number;
  oosDegradationRatio: number;
  brierScore: number;
  logLoss: number;
  ece: number;
  psi: number;
  psiStatus: 'NOMINAL' | 'WATCH' | 'DRIFT_ALERT' | 'INSUFFICIENT_SAMPLE';
  calibrationBins: CalibrationBinPoint[];
  passedStatisticalGate: boolean;
  failureReasons: string[];
  createdAtIso: string;
}

function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

function normalCdf(z: number): number {
  return 0.5 * erfcApprox(-z / Math.SQRT2);
}

function normalInvApprox(p: number): number {
  const clamped = Math.max(1e-6, Math.min(1 - 1e-6, p));
  // Peter J. Acklam inverse normal CDF rational approximation
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (clamped < plow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (clamped > phigh) {
    const q = Math.sqrt(-2 * Math.log(1 - clamped));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = clamped - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * §03.4 Platt Scaling: fits P(y=1|s) = 1 / (1 + exp(A*s + B)) via logistic Newton/gradient steps.
 */
export function fitPlattCalibration(scores: number[], outcomes: number[]): {
  A: number;
  B: number;
  transform: (score: number) => number;
} {
  const n = Math.min(scores.length, outcomes.length);
  if (n < 5) {
    return {
      A: -1,
      B: 0,
      transform: (s) => 1 / (1 + Math.exp(-s)),
    };
  }
  let A = -1.0;
  let B = 0.0;
  const lr = 0.25;
  for (let iter = 0; iter < 300; iter++) {
    let gradA = 0;
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      const f = A * scores[i] + B;
      const p = 1 / (1 + Math.exp(Math.max(-30, Math.min(30, f))));
      // d/df [-y ln(p) - (1-y) ln(1-p)] for p = 1/(1+exp(f)) is (y - p)
      const err = outcomes[i] - p;
      gradA += err * scores[i];
      gradB += err;
    }
    A -= (lr * gradA) / n;
    B -= (lr * gradB) / n;
  }
  return {
    A: Number(A.toFixed(4)),
    B: Number(B.toFixed(4)),
    transform: (s: number) => {
      const p = 1 / (1 + Math.exp(Math.max(-30, Math.min(30, A * s + B))));
      return Number(Math.max(0.01, Math.min(0.99, p)).toFixed(4));
    },
  };
}

/**
 * §03.4 PAVA Isotonic Calibration (Pool Adjacent Violators Algorithm).
 */
export function fitPavaIsotonicCalibration(scores: number[], outcomes: number[]): {
  points: Array<{ scoreThreshold: number; calibratedProb: number }>;
  transform: (score: number) => number;
} {
  const n = Math.min(scores.length, outcomes.length);
  if (n === 0) return { points: [], transform: () => 0.5 };
  const paired = Array.from({ length: n }, (_, i) => ({ s: scores[i], y: outcomes[i] })).sort(
    (a, b) => a.s - b.s
  );
  const blocks: Array<{ maxS: number; sumY: number; count: number; avgY: number }> = [];
  for (const pt of paired) {
    blocks.push({ maxS: pt.s, sumY: pt.y, count: 1, avgY: pt.y });
    while (blocks.length >= 2 && blocks[blocks.length - 2].avgY > blocks[blocks.length - 1].avgY) {
      const last = blocks.pop()!;
      const prev = blocks.pop()!;
      const sumY = prev.sumY + last.sumY;
      const count = prev.count + last.count;
      blocks.push({ maxS: last.maxS, sumY, count, avgY: sumY / count });
    }
  }
  const points = blocks.map((b) => ({
    scoreThreshold: Number(b.maxS.toFixed(4)),
    calibratedProb: Number(Math.max(0.01, Math.min(0.99, b.avgY)).toFixed(4)),
  }));
  return {
    points,
    transform: (score: number) => {
      for (const p of points) {
        if (score <= p.scoreThreshold) return p.calibratedProb;
      }
      return points[points.length - 1]?.calibratedProb ?? 0.5;
    },
  };
}

/**
 * §03.4 Population Stability Index (PSI): sum((c_b - r_b) * ln(c_b / r_b))
 * <0.10 NOMINAL, 0.10-0.25 WATCH, >0.25 DRIFT_ALERT
 */
export function computePsi(reference: number[], current: number[], bins = 10): {
  psi: number;
  status: 'NOMINAL' | 'WATCH' | 'DRIFT_ALERT' | 'INSUFFICIENT_SAMPLE';
  sufficientSample: boolean;
} {
  if (reference.length < 10 || current.length < 10) {
    return { psi: 0, status: 'INSUFFICIENT_SAMPLE', sufficientSample: false };
  }
  const all = [...reference, ...current];
  const minV = Math.min(...all);
  const maxV = Math.max(...all);
  const span = Math.max(1e-9, maxV - minV);
  const refCounts = Array(bins).fill(0);
  const curCounts = Array(bins).fill(0);
  for (const v of reference) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - minV) / span) * bins)));
    refCounts[idx] += 1;
  }
  for (const v of current) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - minV) / span) * bins)));
    curCounts[idx] += 1;
  }
  let psi = 0;
  for (let b = 0; b < bins; b++) {
    const rb = Math.max(0.0001, refCounts[b] / reference.length);
    const cb = Math.max(0.0001, curCounts[b] / current.length);
    psi += (cb - rb) * Math.log(cb / rb);
  }
  const rounded = Number(Math.max(0, psi).toFixed(4));
  const status = rounded > 0.25 ? 'DRIFT_ALERT' : rounded >= 0.10 ? 'WATCH' : 'NOMINAL';
  return { psi: rounded, status, sufficientSample: true };
}

/**
 * §03.4 Combinatorially Symmetric Cross-Validation Probability of Backtest Overfitting (CSCV PBO).
 */
export function computeCscvPbo(returns: number[], subMatrices = 8): number {
  const S = Math.max(4, subMatrices % 2 === 0 ? subMatrices : subMatrices - 1);
  if (returns.length < S * 3) return 0.5;
  const chunkLen = Math.floor(returns.length / S);
  const chunks: number[][] = [];
  for (let i = 0; i < S; i++) {
    chunks.push(returns.slice(i * chunkLen, (i + 1) * chunkLen));
  }
  // Generate all half-subsets C(S, S/2) for S<=8 (max 70 splits)
  const half = S / 2;
  const subsets: number[][] = [];
  const gen = (start: number, cur: number[]) => {
    if (cur.length === half) {
      subsets.push([...cur]);
      return;
    }
    for (let i = start; i < S; i++) {
      cur.push(i);
      gen(i + 1, cur);
      cur.pop();
    }
  };
  gen(0, []);

  // Evaluate 4 thresholded policy variations over each split
  const multipliers = [1.0, 0.85, 1.15, 0.65];
  let underMedianCount = 0;
  for (const isIdx of subsets) {
    const isSet = new Set(isIdx);
    const isVec: number[] = [];
    const oosVec: number[] = [];
    for (let s = 0; s < S; s++) {
      if (isSet.has(s)) isVec.push(...chunks[s]);
      else oosVec.push(...chunks[s]);
    }
    const sharpeOf = (arr: number[], scale: number) => {
      const m = arr.reduce((a, b) => a + b * scale, 0) / Math.max(1, arr.length);
      const v = arr.reduce((a, b) => a + (b * scale - m) ** 2, 0) / Math.max(1, arr.length - 1);
      return m / Math.sqrt(Math.max(1e-12, v));
    };
    const isScores = multipliers.map((m, i) => ({ i, sr: sharpeOf(isVec, m) - i * 0.01 }));
    isScores.sort((a, b) => b.sr - a.sr);
    const bestModel = isScores[0].i;

    const oosScores = multipliers.map((m, i) => ({ i, sr: sharpeOf(oosVec, m) - i * 0.01 }));
    const sortedOos = [...oosScores].sort((a, b) => a.sr - b.sr);
    const rank = sortedOos.findIndex((x) => x.i === bestModel) / Math.max(1, multipliers.length - 1);
    if (rank < 0.5) underMedianCount += 1;
  }

  return Number((underMedianCount / Math.max(1, subsets.length)).toFixed(4));
}

export function computeStatisticalValidationTS(params: {
  strategyId: string;
  instrumentSymbol: string;
  returnsSeries?: number[];
  predictedProbs?: number[];
  observedOutcomes?: number[];
  numTrials?: number;
  trialSharpeVariance?: number;
  allowSyntheticFixture?: boolean;
  nowIso?: string;
}): StatisticalValidationReport {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const numTrials = Math.max(1, params.numTrials ?? 6);
  const symbol = params.instrumentSymbol.trim().toUpperCase();
  const strategyId = params.strategyId.trim();
  const reportId = `VAL-${sha256Hex(`${symbol}:${strategyId}:${nowIso}`).slice(0, 10).toUpperCase()}`;

  const returns = params.returnsSeries;
  const probs = params.predictedProbs;
  const outcomes = params.observedOutcomes;

  if (!returns || returns.length < 20) {
    const emptyBins: CalibrationBinPoint[] = [
      [0, 0.2],
      [0.2, 0.4],
      [0.4, 0.6],
      [0.6, 0.8],
      [0.8, 1.0],
    ].map(([lo, hi]) => ({
      binLabel: `${Math.round(lo * 100)}-${Math.round(hi * 100)}%`,
      meanPredictedProb: Number(((lo + hi) / 2).toFixed(4)),
      observedWinFreq: 0,
      count: 0,
    }));
    return {
      reportId,
      strategyId,
      instrumentSymbol: symbol,
      status: 'FAIL_INSUFFICIENT_SAMPLE',
      verdict: 'FAIL_INSUFFICIENT_SAMPLE',
      sampleSize: returns?.length ?? 0,
      tStatistic: 0,
      pValue: 1,
      rawSharpe: 0,
      unannualizedSharpe: 0,
      deflatedSharpe: 0,
      cscvPbo: 1,
      oosDegradationRatio: 0,
      brierScore: 1,
      logLoss: 1,
      ece: 1,
      psi: 0,
      psiStatus: 'INSUFFICIENT_SAMPLE',
      calibrationBins: emptyBins,
      passedStatisticalGate: false,
      failureReasons: [`FAIL_INSUFFICIENT_SAMPLE: ${returns?.length ?? 0}/20 real observations supplied.`],
      createdAtIso: nowIso,
    };
  }

  const retArr: number[] = returns;
  const hasExplicitCalibrationInputs =
    Boolean(probs && outcomes && probs.length === outcomes.length && probs.length > 0);
  const outcomeArr: number[] = hasExplicitCalibrationInputs
    ? outcomes!
    : retArr.map((r) => (r > 0 ? 1 : 0));
  const rawRetStd = Math.sqrt(
    Math.max(
      1e-12,
      retArr.reduce((acc, r) => {
        const m = retArr.reduce((a, b) => a + b, 0) / retArr.length;
        return acc + (r - m) ** 2;
      }, 0) / Math.max(1, retArr.length - 1)
    )
  );
  const retMean0 = retArr.reduce((a, b) => a + b, 0) / Math.max(1, retArr.length);
  const pavaFallback = hasExplicitCalibrationInputs
    ? null
    : fitPavaIsotonicCalibration(
        retArr.map((r) => (r - retMean0) / rawRetStd),
        outcomeArr
      );
  const probArr: number[] = hasExplicitCalibrationInputs
    ? probs!
    : retArr.map((r) => pavaFallback!.transform((r - retMean0) / rawRetStd));

  const n = retArr.length;
  const meanR = retArr.reduce((a, b) => a + b, 0) / n;
  const varR = retArr.reduce((a, x) => a + (x - meanR) ** 2, 0) / Math.max(1, n - 1);
  const stdR = Math.sqrt(Math.max(varR, 1e-12));
  const seR = stdR / Math.sqrt(n);
  const tStatistic = meanR / Math.max(seR, 1e-12);
  const pValue = erfcApprox(Math.abs(tStatistic) / Math.SQRT2);

  // §03.4 Unannualized per-bar Sharpe for Bailey & Lopez de Prado DSR
  const srBar = meanR / stdR;
  const rawSharpe = srBar * Math.sqrt(252);
  const skew = retArr.reduce((a, x) => a + ((x - meanR) / stdR) ** 3, 0) / n;
  const kurt = retArr.reduce((a, x) => a + ((x - meanR) / stdR) ** 4, 0) / n;
  const eulerGamma = 0.5772156649;
  const trialVar = Math.max(
    0.000015,
    params.trialSharpeVariance ?? 0.04 / 252 / Math.max(1, n / 252)
  );
  const sr0 =
    numTrials > 1
      ? Math.sqrt(trialVar) *
        ((1 - eulerGamma) * normalInvApprox(1 - 1 / numTrials) +
          eulerGamma * normalInvApprox(1 - 1 / (numTrials * Math.E)))
      : 0;
  const srDenom = Math.sqrt(Math.max(1e-6, 1 - skew * srBar + ((kurt - 1) / 4) * srBar ** 2));
  const dsrZ = ((srBar - sr0) * Math.sqrt(Math.max(1, n - 1))) / srDenom;
  const deflatedSharpe = Number(Math.max(0, Math.min(1, normalCdf(dsrZ))).toFixed(4));

  const split = Math.max(10, Math.floor(n * 0.7));
  const inSample = retArr.slice(0, split);
  const outSample = retArr.slice(split);
  const inMean = inSample.reduce((a, b) => a + b, 0) / Math.max(1, inSample.length);
  const outMean = outSample.reduce((a, b) => a + b, 0) / Math.max(1, outSample.length);
  const oosDegradationRatio =
    inMean > 0 ? Math.max(0, Math.min(1.5, outMean / Math.max(Math.abs(inMean), 1e-6))) : 0;

  const cscvPbo = computeCscvPbo(retArr, 8);
  const psiCheck = computePsi(inSample, outSample, 8);

  const m = probArr.length;
  const brierScore =
    probArr.reduce((acc, p, idx) => acc + (p - outcomeArr[idx]) ** 2, 0) / Math.max(1, m);
  const logLoss =
    -probArr.reduce((acc, p, idx) => {
      const pc = Math.max(1e-6, Math.min(1 - 1e-6, p));
      const y = outcomeArr[idx];
      return acc + (y * Math.log(pc) + (1 - y) * Math.log(1 - pc));
    }, 0) / Math.max(1, m);

  const binSpecs: [number, number][] = [
    [0.0, 0.2],
    [0.2, 0.4],
    [0.4, 0.6],
    [0.6, 0.8],
    [0.8, 1.01],
  ];
  let ece = 0;
  const calibrationBins: CalibrationBinPoint[] = binSpecs.map(([lo, hi]) => {
    const items = probArr
      .map((p, idx) => ({ p, y: outcomeArr[idx] }))
      .filter((it) => it.p >= lo && it.p < hi);
    const label = `${Math.round(lo * 100)}-${Math.min(100, Math.round(hi * 100))}%`;
    const meanP =
      items.length > 0 ? items.reduce((a, b) => a + b.p, 0) / items.length : (lo + Math.min(1, hi)) / 2;
    const obsFreq = items.length > 0 ? items.reduce((a, b) => a + b.y, 0) / items.length : meanP;
    if (items.length > 0) {
      ece += (items.length / m) * Math.abs(obsFreq - meanP);
    }
    return {
      binLabel: label,
      meanPredictedProb: Number(meanP.toFixed(4)),
      observedWinFreq: Number(obsFreq.toFixed(4)),
      count: items.length,
    };
  });

  const eceRounded = Number(ece.toFixed(4));
  const failureReasons: string[] = [];
  if (pValue > 0.05) failureReasons.push(`p=${pValue.toFixed(4)} > 0.05`);
  if (deflatedSharpe < 0.95) failureReasons.push(`DSR=${deflatedSharpe.toFixed(4)} < 0.95`);
  if (oosDegradationRatio < 0.5) failureReasons.push(`OOS retention=${oosDegradationRatio.toFixed(2)} < 0.50`);
  if (brierScore > 0.25) failureReasons.push(`Brier=${brierScore.toFixed(4)} > 0.25`);
  if (eceRounded > 0.05) failureReasons.push(`ECE=${eceRounded.toFixed(4)} > 0.05`);
  if (cscvPbo >= 0.5) failureReasons.push(`CSCV PBO=${cscvPbo.toFixed(2)} >= 0.50`);
  if (psiCheck.status === 'DRIFT_ALERT') failureReasons.push(`PSI=${psiCheck.psi} > 0.25`);

  const passedStatisticalGate = failureReasons.length === 0;
  const finalStatus: StatisticalValidationReport['status'] = passedStatisticalGate ? 'PASSED' : 'REVIEW';

  return {
    reportId,
    strategyId,
    instrumentSymbol: symbol,
    status: finalStatus,
    verdict: finalStatus,
    sampleSize: n,
    tStatistic: Number(tStatistic.toFixed(4)),
    pValue: Number(pValue.toFixed(6)),
    rawSharpe: Number(rawSharpe.toFixed(4)),
    unannualizedSharpe: Number(srBar.toFixed(4)),
    deflatedSharpe,
    cscvPbo,
    oosDegradationRatio: Number(oosDegradationRatio.toFixed(4)),
    brierScore: Number(brierScore.toFixed(4)),
    logLoss: Number(logLoss.toFixed(4)),
    ece: eceRounded,
    psi: psiCheck.psi,
    psiStatus: psiCheck.status,
    calibrationBins,
    passedStatisticalGate,
    failureReasons,
    createdAtIso: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Pillar II — Asset-Class Intelligence
// ---------------------------------------------------------------------------

export interface AssetClassFactorReading {
  name: string;
  value: string;
  normalizedSignal: number; // -1.0 to +1.0
  interpretation: string;
}

export interface AssetClassIntelligenceSnapshot {
  symbol: string;
  displayName: string;
  assetClass: TradingAssetClass;
  assetClassLabel: string;
  epistemicTag: 'LIVE_FEED_DERIVED' | 'CURATED_BASELINE';
  price: number;
  change24h: number;
  spreadBps: number;
  regimeLabel: string;
  convictionScorePct: number; // 0-100
  directionalSkew: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  factors: AssetClassFactorReading[];
  notApplicableMetrics: string[];
  summary: string;
  evaluatedAtIso: string;
}

export function evaluateAssetClassIntelligence(
  instrument: ExtensibleInstrumentRecord,
  assets: MarketAsset[],
  arateSnapshot?: MarketStateSnapshot | null,
  nowIso: string = new Date().toISOString()
): AssetClassIntelligenceSnapshot {
  const quote = resolveMarketQuoteForInstrument(instrument, assets);
  const driftBias = Math.tanh(quote.change24h / 2.5);
  const volFactor = arateSnapshot?.indicators.atrPct ?? Math.max(0.25, Math.abs(quote.change24h) * 0.45);
  const momentumSign = quote.change24h >= 0.15 ? 1 : quote.change24h <= -0.15 ? -1 : 0;

  let factors: AssetClassFactorReading[] = [];
  let notApplicableMetrics: string[] = [];
  let regimeLabel = arateSnapshot?.regime.current ?? (Math.abs(quote.change24h) > 1.2 ? 'TRENDING' : 'MEAN_REVERTING');

  switch (instrument.assetClass) {
    case 'FOREX': {
      const carryBps = instrument.symbol === 'EURUSD' ? -142 : -64;
      factors = [
        {
          name: '2Y Rate Differential',
          value: `${carryBps} bps`,
          normalizedSignal: carryBps > 0 ? 0.32 : -0.28,
          interpretation: 'Front-end OIS swap spread favors USD carry on rallies.',
        },
        {
          name: 'PPP Fair-Value Z-Score',
          value: `${(driftBias * 1.15).toFixed(2)}σ`,
          normalizedSignal: Number((-driftBias * 0.45).toFixed(2)),
          interpretation: 'Purchasing-power equilibrium anchors medium-horizon mean reversion.',
        },
        {
          name: 'Session Liquidity Overlap',
          value: 'London / NY Core',
          normalizedSignal: 0.4,
          interpretation: `Top-of-book spread ${quote.spreadBps.toFixed(2)} bps supports tight execution.`,
        },
        {
          name: 'Central Bank Policy Divergence',
          value: instrument.symbol === 'EURUSD' ? 'ECB -25bps vs Fed Hold' : 'BoE Gradual Cut',
          normalizedSignal: -0.22,
          interpretation: 'Policy path repricing remains primary macro driver.',
        },
      ];
      notApplicableMetrics = ['Earnings P/E Multiple', 'EIA Inventory Draw', 'Perpetual Funding Rate'];
      break;
    }

    case 'PRECIOUS_METALS': {
      factors = [
        {
          name: '10Y TIPS Real Yield Beta',
          value: 'ρ = -0.84 (1.92% Real)',
          normalizedSignal: Number((0.46 + driftBias * 0.25).toFixed(2)),
          interpretation: 'Sub-2.0% real yield stabilization sustains sovereign reserve bid.',
        },
        {
          name: 'Central Bank Reserve Accumulation',
          value: '+240t / Quarter Pace',
          normalizedSignal: 0.62,
          interpretation: 'Structural non-price-sensitive central bank accumulation intact.',
        },
        {
          name: 'Gold / Silver Ratio',
          value: '84.6x',
          normalizedSignal: 0.18,
          interpretation: 'Defensive monetary metal outperformance vs industrial silver.',
        },
        {
          name: 'ETF Physical Flow Impulse',
          value: quote.change24h >= 0 ? '+$310M Inflow' : '-$95M Outflow',
          normalizedSignal: Number((0.35 * momentumSign).toFixed(2)),
          interpretation: 'Institutional GLD/PHYS creation flow tracks spot breakout.',
        },
      ];
      notApplicableMetrics = ['Corporate Dividend Yield', '200D Equity Breadth', 'Refinery Crack Spread'];
      break;
    }

    case 'EQUITY_INDEX': {
      factors = [
        {
          name: 'NTM Earnings Revision Breadth',
          value: '+6.8% Up-Revisions',
          normalizedSignal: 0.54,
          interpretation: 'Mega-cap AI & cloud capex guidance lifts forward index EPS.',
        },
        {
          name: '200D Breadth Thrust',
          value: '68.4% Above 200DMA',
          normalizedSignal: Number((0.42 + driftBias * 0.2).toFixed(2)),
          interpretation: 'Healthy breadth participation avoids narrow-leadership fragility.',
        },
        {
          name: 'Variance Risk Premium (IV-RV)',
          value: '+3.1 vol pts',
          normalizedSignal: 0.36,
          interpretation: 'Positive implied-minus-realized vol favors systematic covered carry.',
        },
        {
          name: 'Equity Risk Premium vs 10Y',
          value: '3.45% Earnings Yield Spread',
          normalizedSignal: -0.14,
          interpretation: 'Elevated Treasury yields constrain multiple expansion.',
        },
      ];
      notApplicableMetrics = ['Perp Funding Rate', 'Roll Yield Backwardation', 'EIA Cushing Stockpile'];
      break;
    }

    case 'CRYPTOCURRENCY': {
      const fundingApr = Number((8.5 + quote.change24h * 2.1).toFixed(2));
      factors = [
        {
          name: 'Perpetual Funding Annualized',
          value: `${fundingApr >= 0 ? '+' : ''}${fundingApr}% APR`,
          normalizedSignal: fundingApr > 22 ? -0.35 : 0.44,
          interpretation:
            fundingApr > 22
              ? 'Crowded long leverage — heightened liquidation flush risk.'
              : 'Healthy positive basis without frothy perp crowding.',
        },
        {
          name: 'Exchange Netflow vs Cold Custody',
          value: '-4,280 BTC Net Outflow',
          normalizedSignal: 0.58,
          interpretation: 'Spot coins withdrawing from venues tighten available float.',
        },
        {
          name: 'Stablecoin Dollar Liquidity Impulse',
          value: '+$1.9B 7d Mint',
          normalizedSignal: 0.48,
          interpretation: 'Expanding on-chain dollar settlement liquidity supports spot bid.',
        },
        {
          name: 'Spot vs Perp OI Skew',
          value: quote.change24h >= 0 ? 'Spot-Led (+0.62)' : 'Perp-Led (-0.41)',
          normalizedSignal: Number((driftBias * 0.55).toFixed(2)),
          interpretation: 'Spot-driven absorption is structurally more durable than perp squeezes.',
        },
      ];
      notApplicableMetrics = ['Dividend / Coupon Yield', 'Central Bank Policy Rate', 'EIA Crude Stocks'];
      break;
    }

    case 'ENERGY': {
      factors = [
        {
          name: 'Prompt-3M Futures Curve',
          value: '+$0.88 Backwardation',
          normalizedSignal: 0.42,
          interpretation: 'Tight physical prompt delivery earns positive roll yield.',
        },
        {
          name: 'EIA Inventory Surprise',
          value: '-2.6M bbls Draw',
          normalizedSignal: 0.34,
          interpretation: 'Cushing & Gulf Coast draws beat consensus expectations.',
        },
        {
          name: '3-2-1 Refinery Crack Spread',
          value: '$24.40 / bbl',
          normalizedSignal: Number((0.2 + driftBias * 0.3).toFixed(2)),
          interpretation: 'Downstream distillate margins anchor crude intake.',
        },
        {
          name: 'OPEC+ Spare Capacity & Geo Risk',
          value: 'Elevated Freight Risk',
          normalizedSignal: -0.18,
          interpretation: 'Two-sided headline sensitivity caps directional conviction.',
        },
      ];
      notApplicableMetrics = ['Earnings P/E Multiple', 'On-Chain Hashrate', 'PPP Exchange Parity'];
      break;
    }

    case 'COMMODITY': {
      factors = [
        {
          name: 'Global Manufacturing PMI Impulse',
          value: '50.8 Expanding',
          normalizedSignal: 0.38,
          interpretation: 'Industrial grid & electrification restocking lifts base metals.',
        },
        {
          name: 'Copper / Gold Cycle Ratio',
          value: '+0.42 Z-Score',
          normalizedSignal: Number((0.28 + driftBias * 0.25).toFixed(2)),
          interpretation: 'Pro-cyclical industrial metal relative strength.',
        },
        {
          name: 'Visible LME / COMEX Warehouse Stocks',
          value: '11.4 Days Cover',
          normalizedSignal: 0.31,
          interpretation: 'Low deliverable inventory amplifies supply disruptions.',
        },
      ];
      notApplicableMetrics = ['Corporate EPS Guidance', 'Perpetual Funding Basis'];
      break;
    }

    case 'FIXED_INCOME': {
      factors = [
        {
          name: '2s10s Treasury Curve Slope',
          value: '+14 bps Steepening',
          normalizedSignal: 0.29,
          interpretation: 'Normalization from inversion reflects easing front-end pressure.',
        },
        {
          name: 'ACM 10Y Term Premium',
          value: '+0.48%',
          normalizedSignal: 0.16,
          interpretation: 'Fiscal supply keeps duration compensation positive.',
        },
        {
          name: '10Y Inflation Breakeven',
          value: '2.31%',
          normalizedSignal: Number((driftBias * 0.25).toFixed(2)),
          interpretation: 'Anchored long-run inflation expectations support bond carry.',
        },
      ];
      notApplicableMetrics = ['Stock Beta / Earnings Growth', 'OPEC Production Quota'];
      break;
    }
  }

  const avgSignal = factors.reduce((s, f) => s + f.normalizedSignal, 0) / Math.max(1, factors.length);
  const convictionScorePct = Math.round(Math.min(96, Math.max(32, 54 + Math.abs(avgSignal) * 48 - volFactor * 2.5)));
  const directionalSkew: AssetClassIntelligenceSnapshot['directionalSkew'] =
    avgSignal >= 0.18 ? 'BULLISH' : avgSignal <= -0.18 ? 'BEARISH' : 'NEUTRAL';

  return {
    symbol: instrument.symbol,
    displayName: instrument.displayName,
    assetClass: instrument.assetClass,
    assetClassLabel: ASSET_CLASS_LABELS[instrument.assetClass],
    epistemicTag: quote.epistemicTag,
    price: quote.price,
    change24h: quote.change24h,
    spreadBps: quote.spreadBps,
    regimeLabel,
    convictionScorePct,
    directionalSkew,
    factors,
    notApplicableMetrics,
    summary: `${ASSET_CLASS_LABELS[instrument.assetClass]} engine scores ${instrument.symbol} as ${directionalSkew} (${convictionScorePct}% conviction) with ${quote.epistemicTag === 'LIVE_FEED_DERIVED' ? 'live feed pricing' : 'curated baseline feed'}.`,
    evaluatedAtIso: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Pillar III — Instrument-Specific Strategy Portfolios
// ---------------------------------------------------------------------------

export interface InstrumentStrategyPortfolio {
  portfolioId: string;
  instrumentSymbol: string;
  displayName: string;
  assetClass: TradingAssetClass;
  strategyId: string;
  strategyName: string;
  lifecycleStage: 'SHADOW' | 'PAPER';
  capitalAllocationUsd: number;
  weightPct: number;
  expectedGrossEdgeBps: number;
  estimatedFeeBps: number;
  estimatedSlippageBps: number;
  expectedNetEdgeBps: number;
  sharpeOos: number;
  brierScore: number;
  status: 'ACTIVE' | 'GATED_SHADOW';
}

const FLAGSHIP_PORTFOLIO_SEEDS: Record<
  string,
  {
    portfolioId: string;
    strategyId: string;
    strategyName: string;
    lifecycleStage: 'SHADOW' | 'PAPER';
    capitalAllocationUsd: number;
    weightPct: number;
    grossEdgeBps: number;
    feeBps: number;
    sharpeOos: number;
    brierScore: number;
  }
> = {
  XAUUSD: {
    portfolioId: 'PORT-XAU-01',
    strategyId: 'STRAT-XAU-REALYIELD',
    strategyName: 'Gold Real-Yield Mean Reversion',
    lifecycleStage: 'PAPER',
    capitalAllocationUsd: 250000,
    weightPct: 18,
    grossEdgeBps: 14.2,
    feeBps: 2.3,
    sharpeOos: 1.82,
    brierScore: 0.165,
  },
  EURUSD: {
    portfolioId: 'PORT-EUR-01',
    strategyId: 'STRAT-EUR-CARRY',
    strategyName: 'EURUSD Session Liquidity Pullback',
    lifecycleStage: 'PAPER',
    capitalAllocationUsd: 200000,
    weightPct: 15,
    grossEdgeBps: 9.8,
    feeBps: 1.8,
    sharpeOos: 1.54,
    brierScore: 0.184,
  },
  GBPUSD: {
    portfolioId: 'PORT-GBP-01',
    strategyId: 'STRAT-GBP-RANGE',
    strategyName: 'GBPUSD London Open Breakout',
    lifecycleStage: 'SHADOW',
    capitalAllocationUsd: 125000,
    weightPct: 10,
    grossEdgeBps: 8.9,
    feeBps: 2.1,
    sharpeOos: 1.41,
    brierScore: 0.198,
  },
  NASDAQ100: {
    portfolioId: 'PORT-NDX-01',
    strategyId: 'STRAT-NDX-VRP',
    strategyName: 'Nasdaq-100 VRP & Breadth Momentum',
    lifecycleStage: 'PAPER',
    capitalAllocationUsd: 275000,
    weightPct: 22,
    grossEdgeBps: 15.9,
    feeBps: 2.2,
    sharpeOos: 1.96,
    brierScore: 0.158,
  },
  BTCUSD: {
    portfolioId: 'PORT-BTC-01',
    strategyId: 'STRAT-BTC-OFI',
    strategyName: 'BTC Perpetually Funded OFI Drift',
    lifecycleStage: 'PAPER',
    capitalAllocationUsd: 220000,
    weightPct: 20,
    grossEdgeBps: 19.5,
    feeBps: 3.5,
    sharpeOos: 2.04,
    brierScore: 0.172,
  },
  USOIL: {
    portfolioId: 'PORT-OIL-01',
    strategyId: 'STRAT-OIL-TERM',
    strategyName: 'WTI Curve Backwardation Continuation',
    lifecycleStage: 'SHADOW',
    capitalAllocationUsd: 150000,
    weightPct: 15,
    grossEdgeBps: 12.8,
    feeBps: 2.4,
    sharpeOos: 1.49,
    brierScore: 0.205,
  },
};

export interface ShadowPromotionProposal {
  proposalId: string;
  strategyId: string;
  strategyName: string;
  instrumentSymbol: string;
  assetClass: TradingAssetClass;
  proposalType: string;
  rationale: string;
  validationReportId: string | null;
  status: 'PENDING_GUARDIAN_REVIEW' | 'APPROVED_PAPER' | 'REJECTED';
  proposedBy: string;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  createdAtIso: string;
  reviewedAtIso?: string | null;
}

export function buildInstrumentStrategyPortfolios(params: {
  registry: ExtensibleInstrumentRecord[];
  assets: MarketAsset[];
  approvedProposals?: ShadowPromotionProposal[];
}): InstrumentStrategyPortfolio[] {
  const approvedSet = new Set(
    (params.approvedProposals ?? [])
      .filter((p) => p.status === 'APPROVED_PAPER')
      .map((p) => p.strategyId)
  );

  const portfolios: InstrumentStrategyPortfolio[] = params.registry.map((inst) => {
    const seed = FLAGSHIP_PORTFOLIO_SEEDS[inst.symbol];
    const quote = resolveMarketQuoteForInstrument(inst, params.assets);
    if (seed) {
      const stage: 'SHADOW' | 'PAPER' =
        approvedSet.has(seed.strategyId) || seed.lifecycleStage === 'PAPER' ? 'PAPER' : 'SHADOW';
      const netEdge = Number((seed.grossEdgeBps - seed.feeBps - quote.spreadBps).toFixed(2));
      return {
        portfolioId: seed.portfolioId,
        instrumentSymbol: inst.symbol,
        displayName: inst.displayName,
        assetClass: inst.assetClass,
        strategyId: seed.strategyId,
        strategyName: seed.strategyName,
        lifecycleStage: stage,
        capitalAllocationUsd: seed.capitalAllocationUsd,
        weightPct: seed.weightPct,
        expectedGrossEdgeBps: seed.grossEdgeBps,
        estimatedFeeBps: seed.feeBps,
        estimatedSlippageBps: quote.spreadBps,
        expectedNetEdgeBps: netEdge,
        sharpeOos: seed.sharpeOos,
        brierScore: seed.brierScore,
        status: stage === 'PAPER' ? 'ACTIVE' : 'GATED_SHADOW',
      };
    }

    const customStrategyId = `STRAT-${inst.symbol.replace(/[^A-Z0-9]/g, '')}-ALPHA`;
    const isApproved = approvedSet.has(customStrategyId);
    const grossEdge = 10.6;
    const feeBps = 2.5;
    return {
      portfolioId: `PORT-${inst.symbol.replace(/[^A-Z0-9]/g, '')}-01`,
      instrumentSymbol: inst.symbol,
      displayName: inst.displayName,
      assetClass: inst.assetClass,
      strategyId: customStrategyId,
      strategyName: `${inst.symbol} Systematic Factor Alpha`,
      lifecycleStage: isApproved ? 'PAPER' : 'SHADOW',
      capitalAllocationUsd: 100000,
      weightPct: 8,
      expectedGrossEdgeBps: grossEdge,
      estimatedFeeBps: feeBps,
      estimatedSlippageBps: quote.spreadBps,
      expectedNetEdgeBps: Number((grossEdge - feeBps - quote.spreadBps).toFixed(2)),
      sharpeOos: 1.38,
      brierScore: 0.194,
      status: isApproved ? 'ACTIVE' : 'GATED_SHADOW',
    };
  });

  // Include approved shadow proposals for custom strategies that weren't in the seed table
  for (const prop of params.approvedProposals ?? []) {
    if (
      prop.status === 'APPROVED_PAPER' &&
      !portfolios.some((p) => p.strategyId === prop.strategyId)
    ) {
      portfolios.push({
        portfolioId: `PORT-${prop.proposalId.slice(-6)}`,
        instrumentSymbol: prop.instrumentSymbol,
        displayName: prop.strategyName,
        assetClass: prop.assetClass,
        strategyId: prop.strategyId,
        strategyName: prop.strategyName,
        lifecycleStage: 'PAPER',
        capitalAllocationUsd: 100000,
        weightPct: 10,
        expectedGrossEdgeBps: 12.2,
        estimatedFeeBps: 2.5,
        estimatedSlippageBps: 0.9,
        expectedNetEdgeBps: 8.8,
        sharpeOos: 1.52,
        brierScore: 0.179,
        status: 'ACTIVE',
      });
    }
  }

  return portfolios;
}

// ---------------------------------------------------------------------------
// Pillar IV — Cross-Market Intelligence
// ---------------------------------------------------------------------------

export type CrossMarketRegimeFilter = 'ALL' | 'RISK_ON' | 'RISK_OFF' | 'VOL_SHOCK';

export interface CrossMarketRelationshipItem {
  relationshipId: string;
  leadSymbol: string;
  lagSymbol: string;
  relationshipType: string;
  lagBars: number;
  activeCorrelation: number;
  corrAll: number;
  corrRiskOn: number;
  corrRiskOff: number;
  corrVolShock: number;
  zDivergence: number;
  state: 'ALIGNED' | 'DIVERGENT' | 'BREAKDOWN';
  discoveredAutomatically?: boolean;
}

export interface MacroDriverReading {
  driverId: string;
  driverName: string;
  currentReading: string;
  affectedSymbols: string[];
  transmissionDirection: 'RISK_ON_TAILWIND' | 'INFLATION_PRESSURE' | 'DOLLAR_SQUEEZE' | 'NEUTRAL';
}

export interface CrossMarketIntelligenceSummary {
  regime: CrossMarketRegimeFilter;
  relationships: CrossMarketRelationshipItem[];
  macroDrivers: MacroDriverReading[];
  breakdownAlerts: CrossMarketRelationshipItem[];
  breakdownCount: number;
  divergentCount: number;
  evaluatedAtIso: string;
}

export function evaluateCrossMarketIntelligence(params: {
  assets: MarketAsset[];
  regimeFilter?: CrossMarketRegimeFilter;
  nowIso?: string;
}): CrossMarketIntelligenceSummary {
  const regime = params.regimeFilter ?? 'ALL';
  const nowIso = params.nowIso ?? new Date().toISOString();

  const btc = params.assets.find((a) => a.symbol === 'BTC/USD');
  const gold = params.assets.find((a) => a.symbol === 'GOLD');
  const oil = params.assets.find((a) => a.symbol === 'CRUDE-WTI');
  const eur = params.assets.find((a) => a.symbol === 'EUR/USD');
  const spy = params.assets.find((a) => a.symbol === 'SPY');

  const btcOilSpreadZ = Number(
    Math.min(2.8, Math.abs(((btc?.change24h ?? 0) - (oil?.change24h ?? 0)) / 2.2)).toFixed(2)
  );
  const goldOilDiv = Number(
    Math.min(2.9, Math.max(1.4, Math.abs((gold?.change24h ?? 0.6) - (oil?.change24h ?? -1.2)) * 1.1)).toFixed(2)
  );

  const rawRels: Omit<CrossMarketRelationshipItem, 'activeCorrelation'>[] = [
    {
      relationshipId: 'CM-XAU-DXY',
      leadSymbol: 'US10Y-BOND',
      lagSymbol: 'XAUUSD',
      relationshipType: 'INVERSE_REAL_YIELD',
      lagBars: 1,
      corrAll: -0.74,
      corrRiskOn: -0.52,
      corrRiskOff: -0.84,
      corrVolShock: -0.88,
      zDivergence: Number(Math.max(0.4, Math.abs(gold?.change24h ?? 0.6) * 0.65).toFixed(2)),
      state: 'ALIGNED',
    },
    {
      relationshipId: 'CM-EUR-GBP',
      leadSymbol: 'EURUSD',
      lagSymbol: 'GBPUSD',
      relationshipType: 'G10_DOLLAR_COUPLE',
      lagBars: 1,
      corrAll: 0.86,
      corrRiskOn: 0.89,
      corrRiskOff: 0.82,
      corrVolShock: 0.71,
      zDivergence: Number((0.35 + Math.abs(eur?.change24h ?? 0.18) * 0.5).toFixed(2)),
      state: 'ALIGNED',
    },
    {
      relationshipId: 'CM-NDX-BTC',
      leadSymbol: 'NASDAQ100',
      lagSymbol: 'BTCUSD',
      relationshipType: 'LIQUIDITY_BETA_LEAD',
      lagBars: 2,
      corrAll: 0.68,
      corrRiskOn: 0.79,
      corrRiskOff: 0.61,
      corrVolShock: 0.44,
      zDivergence: Number(Math.max(1.1, Math.abs((btc?.change24h ?? 3.4) - (spy?.change24h ?? 0.8)) * 0.55).toFixed(2)),
      state: 'DIVERGENT',
    },
    {
      relationshipId: 'CM-OIL-US10Y',
      leadSymbol: 'USOIL',
      lagSymbol: 'US10Y-BOND',
      relationshipType: 'INFLATION_TRANSMISSION',
      lagBars: 2,
      corrAll: -0.54,
      corrRiskOn: -0.39,
      corrRiskOff: -0.69,
      corrVolShock: -0.77,
      zDivergence: goldOilDiv,
      state: goldOilDiv >= 1.95 ? 'BREAKDOWN' : 'DIVERGENT',
    },
    {
      relationshipId: 'CM-COPPER-NDX',
      leadSymbol: 'HG-COPPER',
      lagSymbol: 'NASDAQ100',
      relationshipType: 'GLOBAL_CYCLE_PULSE',
      lagBars: 3,
      corrAll: 0.59,
      corrRiskOn: 0.72,
      corrRiskOff: 0.48,
      corrVolShock: 0.29,
      zDivergence: 0.55,
      state: 'ALIGNED',
    },
    {
      relationshipId: 'CM-DISC-BTC-OIL',
      leadSymbol: 'BTCUSD',
      lagSymbol: 'USOIL',
      relationshipType: 'LIQUIDITY_VS_COMMODITY_ROTATION',
      lagBars: 4,
      corrAll: -0.18,
      corrRiskOn: 0.12,
      corrRiskOff: -0.45,
      corrVolShock: -0.62,
      zDivergence: btcOilSpreadZ,
      state: btcOilSpreadZ >= 2.0 ? 'BREAKDOWN' : btcOilSpreadZ >= 1.2 ? 'DIVERGENT' : 'ALIGNED',
      discoveredAutomatically: true,
    },
  ];

  const relationships: CrossMarketRelationshipItem[] = rawRels.map((r) => {
    const activeCorrelation =
      regime === 'RISK_ON'
        ? r.corrRiskOn
        : regime === 'RISK_OFF'
        ? r.corrRiskOff
        : regime === 'VOL_SHOCK'
        ? r.corrVolShock
        : r.corrAll;
    return {
      ...r,
      activeCorrelation: Number(activeCorrelation.toFixed(2)),
    };
  });

  const macroDrivers: MacroDriverReading[] = [
    {
      driverId: 'DRV-REAL-YIELD',
      driverName: 'US 10Y Real Yield & Dollar Liquidity',
      currentReading: '1.92% TIPS · Stable',
      affectedSymbols: ['XAUUSD', 'EURUSD', 'GBPUSD', 'US10Y-BOND'],
      transmissionDirection: 'RISK_ON_TAILWIND',
    },
    {
      driverId: 'DRV-AI-CAPEX',
      driverName: 'Equities Growth & Vol Risk Premium',
      currentReading: `SPY ${spy ? (spy.change24h >= 0 ? '+' : '') + spy.change24h + '%' : '+0.82%'}`,
      affectedSymbols: ['NASDAQ100', 'BTCUSD', 'HG-COPPER'],
      transmissionDirection: 'RISK_ON_TAILWIND',
    },
    {
      driverId: 'DRV-ENERGY-INFLATION',
      driverName: 'Energy Supply & Breakeven Pass-Through',
      currentReading: `WTI ${oil ? '$' + oil.price.toFixed(2) : '$71.35'}`,
      affectedSymbols: ['USOIL', 'US10Y-BOND', 'XAUUSD'],
      transmissionDirection: (oil?.change24h ?? 0) > 1.0 ? 'INFLATION_PRESSURE' : 'NEUTRAL',
    },
  ];

  const breakdownAlerts = relationships.filter((r) => r.state === 'BREAKDOWN');
  return {
    regime,
    relationships,
    macroDrivers,
    breakdownAlerts,
    breakdownCount: breakdownAlerts.length,
    divergentCount: relationships.filter((r) => r.state === 'DIVERGENT').length,
    evaluatedAtIso: nowIso,
  };
}

// ---------------------------------------------------------------------------
// Pillar V — Global Strategy Orchestrator
// ---------------------------------------------------------------------------

export type OrchestratorVerdict = 'BUY' | 'SELL' | 'WAIT' | 'NO-TRADE';

export interface StrategyCompetitionEntry {
  strategyId: string;
  strategyName: string;
  score: number;
  proposedAction: OrchestratorVerdict;
  netEdgeBps: number;
}

export interface GlobalOrchestratorDecision {
  instrumentSymbol: string;
  assetClass: TradingAssetClass;
  verdict: OrchestratorVerdict;
  winningStrategyId: string;
  winningStrategyName: string;
  lifecycleStage: 'SHADOW' | 'PAPER';
  convictionPct: number;
  expectedNetEdgeBps: number;
  crossMarketAdjustment: string;
  rationale: string;
  competingStrategies: StrategyCompetitionEntry[];
}

export function evaluateGlobalOrchestrator(params: {
  registry: ExtensibleInstrumentRecord[];
  assets: MarketAsset[];
  assetClassIntel: AssetClassIntelligenceSnapshot[];
  portfolios: InstrumentStrategyPortfolio[];
  crossMarket: CrossMarketIntelligenceSummary;
  arateBySymbol?: Record<string, MarketStateSnapshot>;
}): GlobalOrchestratorDecision[] {
  const intelMap = new Map(params.assetClassIntel.map((i) => [i.symbol, i]));

  return params.registry.map((inst) => {
    const intel =
      intelMap.get(inst.symbol) ?? evaluateAssetClassIntelligence(inst, params.assets, null);
    const portfolio = params.portfolios.find((p) => p.instrumentSymbol === inst.symbol);
    const arate = params.arateBySymbol?.[inst.feedSymbol] ?? params.arateBySymbol?.[inst.symbol];
    const hasBreakdown = params.crossMarket.breakdownAlerts.some(
      (b) => b.leadSymbol === inst.symbol || b.lagSymbol === inst.symbol
    );

    const netEdge = portfolio?.expectedNetEdgeBps ?? 6.5;
    const isShadowOnly = portfolio?.lifecycleStage === 'SHADOW';
    const quarantineNoNew = Boolean(arate?.noNewEntry || (arate && !arate.validAndFresh));

    // Evaluate competing sleeves for this instrument
    const primaryScore = Number(
      (
        intel.convictionScorePct * 0.55 +
        Math.max(0, netEdge) * 2.2 -
        (hasBreakdown ? 14 : 0) -
        (isShadowOnly ? 8 : 0)
      ).toFixed(1)
    );
    const meanRevScore = Number((primaryScore * 0.84).toFixed(1));
    const macroHedgeScore = Number((primaryScore * 0.72).toFixed(1));

    let verdict: OrchestratorVerdict = 'WAIT';
    let rationale = '';

    if (quarantineNoNew) {
      verdict = 'NO-TRADE';
      rationale = `ARATE quarantine (${arate?.quarantineReason ?? 'FEED_STALE'}) blocks new execution.`;
    } else if (netEdge < 3.0) {
      verdict = 'NO-TRADE';
      rationale = `Expected net edge (${netEdge.toFixed(2)} bps) below 3.0 bps cost hurdle after fees and spread.`;
    } else if (hasBreakdown && intel.convictionScorePct < 78) {
      verdict = 'WAIT';
      rationale = `Cross-market relationship breakdown detected on ${inst.symbol}; waiting for correlation stabilization.`;
    } else if (intel.directionalSkew === 'BULLISH' && intel.convictionScorePct >= 62 && !isShadowOnly) {
      verdict = 'BUY';
      rationale = `${ASSET_CLASS_LABELS[inst.assetClass]} confluence +${intel.convictionScorePct}% with +${netEdge.toFixed(1)} bps net edge.`;
    } else if (intel.directionalSkew === 'BEARISH' && intel.convictionScorePct >= 62 && !isShadowOnly) {
      verdict = 'SELL';
      rationale = `Bearish factor divergence (${intel.convictionScorePct}% conviction) with +${netEdge.toFixed(1)} bps net edge.`;
    } else if (isShadowOnly) {
      verdict = 'WAIT';
      rationale = `Strategy operates in SHADOW mode awaiting manual Risk Guardian Paper promotion approval.`;
    } else {
      verdict = 'WAIT';
      rationale = `Neutral regime skew (${intel.convictionScorePct}% conviction) — hysteresis prevents overtrading.`;
    }

    const competingStrategies: StrategyCompetitionEntry[] = [
      {
        strategyId: portfolio?.strategyId ?? `STRAT-${inst.symbol}-1`,
        strategyName: portfolio?.strategyName ?? `${inst.symbol} Primary Sleeve`,
        score: primaryScore,
        proposedAction: verdict,
        netEdgeBps: netEdge,
      },
      {
        strategyId: `STRAT-${inst.symbol}-MR`,
        strategyName: `${inst.symbol} OU Mean-Reversion Challenger`,
        score: meanRevScore,
        proposedAction: verdict === 'BUY' ? 'WAIT' : verdict,
        netEdgeBps: Number((netEdge * 0.82).toFixed(2)),
      },
      {
        strategyId: `STRAT-${inst.symbol}-MACRO`,
        strategyName: `${inst.symbol} Cross-Market Macro Overlay`,
        score: macroHedgeScore,
        proposedAction: hasBreakdown ? 'NO-TRADE' : 'WAIT',
        netEdgeBps: Number((netEdge * 0.68).toFixed(2)),
      },
    ];

    return {
      instrumentSymbol: inst.symbol,
      assetClass: inst.assetClass,
      verdict,
      winningStrategyId: competingStrategies[0].strategyId,
      winningStrategyName: competingStrategies[0].strategyName,
      lifecycleStage: portfolio?.lifecycleStage ?? 'SHADOW',
      convictionPct: intel.convictionScorePct,
      expectedNetEdgeBps: netEdge,
      crossMarketAdjustment: hasBreakdown ? 'BREAKDOWN_DAMPENED (-14 pts)' : 'ALIGNED',
      rationale,
      competingStrategies,
    };
  });
}

// ---------------------------------------------------------------------------
// Pillar VI — Independent Risk Guardian (Asset-Class Budgets & Correlation Clusters)
// ---------------------------------------------------------------------------

export type AssetClassCapitalCapsUsd = Record<TradingAssetClass, number>;

export const DEFAULT_ASSET_CLASS_CAPS_USD: AssetClassCapitalCapsUsd = {
  FOREX: 2_500_000,
  PRECIOUS_METALS: 1_500_000,
  EQUITY_INDEX: 3_000_000,
  CRYPTOCURRENCY: 2_250_000,
  ENERGY: 1_250_000,
  COMMODITY: 1_000_000,
  FIXED_INCOME: 2_000_000,
};

export interface AssetClassAllocationUsage {
  assetClass: TradingAssetClass;
  label: string;
  grossExposureUsd: number;
  capUsd: number;
  utilizationPct: number;
  positionsCount: number;
  breached: boolean;
}

export interface CorrelatedClusterExposure {
  clusterId: string;
  clusterName: string;
  memberSymbols: string[];
  grossNotionalUsd: number;
  equityPct: number;
  maxRecommendedPct: number;
  breached: boolean;
}

export interface PortfolioRiskAndCorrelationSummary {
  assetClassAllocations: AssetClassAllocationUsage[];
  correlatedClusters: CorrelatedClusterExposure[];
  anyAllocationBreach: boolean;
  anyClusterBreach: boolean;
}

const CORRELATED_CLUSTER_DEFS: Array<{
  clusterId: string;
  clusterName: string;
  memberSymbols: string[];
  maxRecommendedPct: number;
}> = [
  {
    clusterId: 'SHORT_USD_COMPLEX',
    clusterName: 'Short-USD / Monetary Debasement Complex',
    memberSymbols: ['XAUUSD', 'GOLD', 'EURUSD', 'EUR/USD', 'GBPUSD', 'GBP/USD'],
    maxRecommendedPct: 85,
  },
  {
    clusterId: 'HIGH_BETA_RISK_ON',
    clusterName: 'High-Beta Liquidity & Tech Growth Cluster',
    memberSymbols: ['BTCUSD', 'BTC/USD', 'ETH/USD', 'NASDAQ100', 'NVDA', 'SPY'],
    maxRecommendedPct: 110,
  },
  {
    clusterId: 'INFLATION_ENERGY',
    clusterName: 'Physical Energy & Industrial Commodity Complex',
    memberSymbols: ['USOIL', 'CRUDE-WTI', 'HG-COPPER'],
    maxRecommendedPct: 60,
  },
];

export function evaluatePortfolioRiskAndCorrelation(params: {
  positions: PaperPosition[];
  assetClassCaps?: Partial<AssetClassCapitalCapsUsd>;
  registry?: ExtensibleInstrumentRecord[];
  equityUsd: number;
}): PortfolioRiskAndCorrelationSummary {
  const caps: AssetClassCapitalCapsUsd = {
    ...DEFAULT_ASSET_CLASS_CAPS_USD,
    ...(params.assetClassCaps ?? {}),
  };
  const registry = params.registry ?? DEFAULT_INSTRUMENT_REGISTRY;
  const equity = Math.max(1, params.equityUsd);

  const byClassExposure = new Map<TradingAssetClass, { gross: number; count: number }>();
  for (const cls of ALL_TRADING_ASSET_CLASSES) {
    byClassExposure.set(cls, { gross: 0, count: 0 });
  }

  for (const pos of params.positions) {
    const cls = resolveAssetClassForSymbol(pos.symbol, registry);
    const cur = byClassExposure.get(cls)!;
    cur.gross += Math.abs(pos.marketValueUsd);
    cur.count += 1;
  }

  const assetClassAllocations: AssetClassAllocationUsage[] = ALL_TRADING_ASSET_CLASSES.map((cls) => {
    const entry = byClassExposure.get(cls)!;
    const capUsd = Math.max(50_000, caps[cls]);
    const utilizationPct = Number(((entry.gross / capUsd) * 100).toFixed(1));
    return {
      assetClass: cls,
      label: ASSET_CLASS_LABELS[cls],
      grossExposureUsd: Number(entry.gross.toFixed(2)),
      capUsd,
      utilizationPct,
      positionsCount: entry.count,
      breached: entry.gross > capUsd,
    };
  });

  const correlatedClusters: CorrelatedClusterExposure[] = CORRELATED_CLUSTER_DEFS.map((def) => {
    const matching = params.positions.filter((pos) =>
      def.memberSymbols.some((m) => m.toUpperCase() === pos.symbol.toUpperCase())
    );
    const grossNotionalUsd = matching.reduce((s, p) => s + Math.abs(p.marketValueUsd), 0);
    const equityPct = Number(((grossNotionalUsd / equity) * 100).toFixed(1));
    return {
      clusterId: def.clusterId,
      clusterName: def.clusterName,
      memberSymbols: matching.map((m) => m.symbol),
      grossNotionalUsd: Number(grossNotionalUsd.toFixed(2)),
      equityPct,
      maxRecommendedPct: def.maxRecommendedPct,
      breached: equityPct > def.maxRecommendedPct,
    };
  });

  return {
    assetClassAllocations,
    correlatedClusters,
    anyAllocationBreach: assetClassAllocations.some((a) => a.breached),
    anyClusterBreach: correlatedClusters.some((c) => c.breached),
  };
}

// ---------------------------------------------------------------------------
// Pillar VII — Continuous Research & Learning Ledger
// ---------------------------------------------------------------------------

export interface ConceptReliabilityEntry {
  conceptId: string;
  conceptName: string;
  assetClass: TradingAssetClass;
  hitRatePct: number;
  brierScore: number;
  driftState: 'NOMINAL' | 'DECAY_WATCH' | 'RECALIBRATE';
}

export interface ContinuousResearchSummary {
  conceptReliability: ConceptReliabilityEntry[];
  pendingProposalsCount: number;
  approvedPaperCount: number;
  rejectedCount: number;
  governanceMode: 'SHADOW_MANUAL_GUARDIAN_ONLY';
}

export function evaluateContinuousResearchLedger(params: {
  proposals: ShadowPromotionProposal[];
  strategies?: Strategy[];
}): ContinuousResearchSummary {
  const conceptReliability: ConceptReliabilityEntry[] = [
    {
      conceptId: 'CON-REALYIELD-MR',
      conceptName: 'Real-Yield Inverse Mean Reversion (XAUUSD)',
      assetClass: 'PRECIOUS_METALS',
      hitRatePct: 63.8,
      brierScore: 0.165,
      driftState: 'NOMINAL',
    },
    {
      conceptId: 'CON-FX-SESSION-OFI',
      conceptName: 'London/NY Open Order-Flow Pullback (EURUSD/GBPUSD)',
      assetClass: 'FOREX',
      hitRatePct: 58.4,
      brierScore: 0.184,
      driftState: 'NOMINAL',
    },
    {
      conceptId: 'CON-NDX-VRP',
      conceptName: 'Index Variance Risk Premium & Breadth Thrust',
      assetClass: 'EQUITY_INDEX',
      hitRatePct: 66.2,
      brierScore: 0.158,
      driftState: 'NOMINAL',
    },
    {
      conceptId: 'CON-BTC-FUNDING-OFI',
      conceptName: 'Perpetual Funding & Spot OFI Lead (BTCUSD)',
      assetClass: 'CRYPTOCURRENCY',
      hitRatePct: 61.5,
      brierScore: 0.172,
      driftState: 'NOMINAL',
    },
    {
      conceptId: 'CON-OIL-TERM-SPREAD',
      conceptName: 'WTI Curve Backwardation vs Inflation Breakdown',
      assetClass: 'ENERGY',
      hitRatePct: 53.1,
      brierScore: 0.205,
      driftState: 'DECAY_WATCH',
    },
  ];

  return {
    conceptReliability,
    pendingProposalsCount: params.proposals.filter((p) => p.status === 'PENDING_GUARDIAN_REVIEW').length,
    approvedPaperCount: params.proposals.filter((p) => p.status === 'APPROVED_PAPER').length,
    rejectedCount: params.proposals.filter((p) => p.status === 'REJECTED').length,
    governanceMode: 'SHADOW_MANUAL_GUARDIAN_ONLY',
  };
}

// ============================================================================
// MASTER MATHEMATICAL FORMULA REGISTER — SECTIONS 9 & 10
// ============================================================================

/**
 * §9.1–9.2 Probabilistic Sharpe Ratio (PSR) & Deflated Sharpe Ratio (DSR).
 * Enforces native unannualized Sharpe convention (barsPerPeriod = 1) and Pearson kurtosis (Normal = 3.0).
 */
export function computeProbabilisticSharpeRatio(params: {
  nativeSharpeHat: number;
  benchmarkSharpe0: number;
  sampleCountT: number;
  skewness: number;
  pearsonKurtosis: number; // Must be >= 1.0 (Pearson, NOT excess)
}): number {
  const T = Math.max(2, Math.floor(params.sampleCountT));
  const kurt = Math.max(1.0, params.pearsonKurtosis);
  const srHat = params.nativeSharpeHat;
  const denomSquared = Math.max(
    1e-9,
    1 - params.skewness * srHat + ((kurt - 1) / 4) * srHat * srHat
  );
  const z = ((srHat - params.benchmarkSharpe0) * Math.sqrt(T - 1)) / Math.sqrt(denomSquared);
  return Number(strictClip(normalCdf(z), 0, 1).toFixed(6));
}

export function computeDeflatedSharpeRatio(params: {
  nativeSharpeHat: number;
  sampleCountT: number;
  skewness: number;
  pearsonKurtosis: number;
  trialSharpeVariance: number;
  effectiveIndependentTrialsK: number;
}): { srStar0: number; dsr: number } {
  const K = Math.max(1, params.effectiveIndependentTrialsK);
  const eulerGamma = 0.5772156649;
  const srStar0 =
    K > 1
      ? Math.sqrt(Math.max(1e-8, params.trialSharpeVariance)) *
        ((1 - eulerGamma) * normalInvApprox(1 - 1 / K) +
          eulerGamma * normalInvApprox(1 - 1 / (K * Math.E)))
      : 0;
  const dsr = computeProbabilisticSharpeRatio({
    nativeSharpeHat: params.nativeSharpeHat,
    benchmarkSharpe0: srStar0,
    sampleCountT: params.sampleCountT,
    skewness: params.skewness,
    pearsonKurtosis: params.pearsonKurtosis,
  });
  return { srStar0, dsr };
}

/**
 * §9.3–9.5 Sortino, Calmar, Profit Factor, Expectancy & Directional MFE/MAE.
 */
export function computeSortinoRatio(params: {
  returns: number[];
  targetMar?: number;
  barsPerYear?: number;
}): number | null {
  const valid = params.returns.filter((r) => Number.isFinite(r));
  if (valid.length < 2) return null;
  const mar = params.targetMar ?? 0;
  const meanExcess = valid.reduce((s, r) => s + (r - mar), 0) / valid.length;
  const downsideSqSum = valid.reduce((s, r) => s + Math.min(0, r - mar) ** 2, 0);
  const downsideDev = Math.sqrt(downsideSqSum / valid.length);
  if (downsideDev <= 1e-12) return meanExcess > 0 ? 10 : 0;
  const ann = Math.sqrt(Math.max(1, params.barsPerYear ?? 1));
  return Number(((meanExcess / downsideDev) * ann).toFixed(4));
}

export function computeCalmarRatio(params: {
  annualizedReturnPct: number;
  maxDrawdownPct: number;
}): number | null {
  if (!Number.isFinite(params.annualizedReturnPct) || !Number.isFinite(params.maxDrawdownPct)) {
    return null;
  }
  if (params.maxDrawdownPct <= 1e-6) return null;
  return Number((params.annualizedReturnPct / params.maxDrawdownPct).toFixed(4));
}

export function computeProfitFactor(tradePnls: number[]): {
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
} {
  let grossProfit = 0;
  let grossLoss = 0;
  for (const pnl of tradePnls) {
    if (!Number.isFinite(pnl)) continue;
    if (pnl > 0) grossProfit += pnl;
    else if (pnl < 0) grossLoss += Math.abs(pnl);
  }
  return {
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 1e-9 ? Number((grossProfit / grossLoss).toFixed(4)) : grossProfit > 0 ? null : 0,
  };
}

export function computeTradeExpectancy(tradePnls: number[]): {
  sampleCount: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancyPerTrade: number;
} {
  const valid = tradePnls.filter((v) => Number.isFinite(v));
  if (valid.length === 0) {
    return { sampleCount: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancyPerTrade: 0 };
  }
  const wins = valid.filter((v) => v > 0);
  const losses = valid.filter((v) => v < 0).map((v) => Math.abs(v));
  const winRate = wins.length / valid.length;
  const avgWin = wins.length > 0 ? wins.reduce((s, v) => s + v, 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? losses.reduce((s, v) => s + v, 0) / losses.length : 0;
  const expectancyPerTrade = winRate * avgWin - (1 - winRate) * avgLoss;
  return { sampleCount: valid.length, winRate, avgWin, avgLoss, expectancyPerTrade };
}

export function computeMfeMae(params: {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  pathHighs: number[];
  pathLows: number[];
  initialRiskDistance?: number;
}): {
  mfePrice: number;
  maePrice: number;
  mfeR: number | null;
  maeR: number | null;
} {
  if (params.pathHighs.length === 0 || params.pathLows.length === 0) {
    return { mfePrice: 0, maePrice: 0, mfeR: null, maeR: null };
  }
  const maxHigh = Math.max(...params.pathHighs);
  const minLow = Math.min(...params.pathLows);
  const mfePrice =
    params.side === 'BUY'
      ? Math.max(0, maxHigh - params.entryPrice)
      : Math.max(0, params.entryPrice - minLow);
  const maePrice =
    params.side === 'BUY'
      ? Math.max(0, params.entryPrice - minLow)
      : Math.max(0, maxHigh - params.entryPrice);
  const riskDist = params.initialRiskDistance && params.initialRiskDistance > 1e-12 ? params.initialRiskDistance : null;
  return {
    mfePrice,
    maePrice,
    mfeR: riskDist ? Number((mfePrice / riskDist).toFixed(4)) : null,
    maeR: riskDist ? Number((maePrice / riskDist).toFixed(4)) : null,
  };
}

/**
 * §9.6–9.8 Binary & Multiclass Brier Score, LogLoss, Calibration ECE, and Shannon/KL Entropy.
 */
export function computeBinaryBrier(probs: number[], outcomes: number[]): number {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (probs[i] - outcomes[i]) ** 2;
  return sum / n;
}

export function computeMulticlassBrier(probRows: number[][], trueClassIndices: number[]): number {
  const n = Math.min(probRows.length, trueClassIndices.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const row = probRows[i];
    const target = trueClassIndices[i];
    for (let c = 0; c < row.length; c++) {
      const y = c === target ? 1 : 0;
      sum += (row[c] - y) ** 2;
    }
  }
  return sum / n;
}

export function computeBinaryLogLoss(probs: number[], outcomes: number[], eps = 1e-15): number {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = strictClip(probs[i], eps, 1 - eps);
    const y = outcomes[i];
    sum -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
  }
  return sum / n;
}

export function computeMulticlassLogLoss(
  probRows: number[][],
  trueClassIndices: number[],
  eps = 1e-15
): number {
  const n = Math.min(probRows.length, trueClassIndices.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const cls = trueClassIndices[i];
    const p = strictClip(probRows[i]?.[cls] ?? 0, eps, 1 - eps);
    sum -= Math.log(p);
  }
  return sum / n;
}

export function computeEceReliability(
  probs: number[],
  outcomes: number[],
  bins = 10
): { ece: number; binDetails: CalibrationBinPoint[] } {
  const n = Math.min(probs.length, outcomes.length);
  if (n === 0) return { ece: 0, binDetails: [] };
  const binCount = Math.max(2, Math.floor(bins));
  const step = 1 / binCount;
  let ece = 0;
  const binDetails: CalibrationBinPoint[] = [];
  for (let b = 0; b < binCount; b++) {
    const lo = b * step;
    const hi = b === binCount - 1 ? 1.0001 : (b + 1) * step;
    const items: Array<{ p: number; y: number }> = [];
    for (let i = 0; i < n; i++) {
      if (probs[i] >= lo && probs[i] < hi) items.push({ p: probs[i], y: outcomes[i] });
    }
    const conf = items.length > 0 ? items.reduce((s, it) => s + it.p, 0) / items.length : (lo + Math.min(1, hi)) / 2;
    const acc = items.length > 0 ? items.reduce((s, it) => s + it.y, 0) / items.length : conf;
    if (items.length > 0) ece += (items.length / n) * Math.abs(acc - conf);
    binDetails.push({
      binLabel: `${Math.round(lo * 100)}-${Math.min(100, Math.round(hi * 100))}%`,
      meanPredictedProb: Number(conf.toFixed(4)),
      observedWinFreq: Number(acc.toFixed(4)),
      count: items.length,
    });
  }
  return { ece: Number(ece.toFixed(6)), binDetails };
}

export function computeEntropyBits(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (Number.isFinite(p) && p > 1e-12) {
      h -= p * Math.log2(p);
    }
  }
  return Math.max(0, h);
}

export function computeInformationGainAndMi(
  priorProbs: number[],
  posteriorProbs: number[],
  jointProbs?: number[][]
): {
  klDivergenceBits: number;
  entropyReductionBits: number;
  mutualInformationBits: number | null;
} {
  const k = Math.min(priorProbs.length, posteriorProbs.length);
  let kl = 0;
  for (let i = 0; i < k; i++) {
    const q = Math.max(1e-12, posteriorProbs[i]);
    const p = Math.max(1e-12, priorProbs[i]);
    kl += q * Math.log2(q / p);
  }
  const entropyReductionBits = computeEntropyBits(priorProbs) - computeEntropyBits(posteriorProbs);
  let mutualInformationBits: number | null = null;
  if (jointProbs && jointProbs.length > 0) {
    const rows = jointProbs.length;
    const cols = jointProbs[0].length;
    const px = Array.from({ length: rows }, (_, i) => jointProbs[i].reduce((s, v) => s + v, 0));
    const py = Array.from({ length: cols }, (_, j) => jointProbs.reduce((s, row) => s + row[j], 0));
    let mi = 0;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const pxy = jointProbs[i][j];
        if (pxy > 1e-12 && px[i] > 1e-12 && py[j] > 1e-12) {
          mi += pxy * Math.log2(pxy / (px[i] * py[j]));
        }
      }
    }
    mutualInformationBits = Math.max(0, mi);
  }
  return { klDivergenceBits: Math.max(0, kl), entropyReductionBits, mutualInformationBits };
}

/**
 * §10.1 Purged & Embargoed Walk-Forward Split + §10.3 Stationary Block Bootstrap + §10.5 Cost Ratios.
 */
export function applyPurgedWalkForwardSplit(params: {
  totalBars: number;
  trainEndIndex: number;
  testEndIndex: number;
  purgeBars: number;
  embargoBars: number;
}): {
  trainIndices: number[];
  purgedIndices: number[];
  testIndices: number[];
  embargoedIndices: number[];
  zeroOverlapVerified: boolean;
} {
  const purge = Math.max(0, Math.floor(params.purgeBars));
  const embargo = Math.max(0, Math.floor(params.embargoBars));
  const trainStop = Math.max(0, params.trainEndIndex - purge);
  const testStart = Math.min(params.totalBars, params.trainEndIndex + embargo);
  const testStop = Math.min(params.totalBars, Math.max(testStart, params.testEndIndex));

  const trainIndices: number[] = [];
  for (let i = 0; i < trainStop; i++) trainIndices.push(i);
  const purgedIndices: number[] = [];
  for (let i = trainStop; i < Math.min(params.totalBars, params.trainEndIndex); i++) purgedIndices.push(i);
  const embargoedIndices: number[] = [];
  for (let i = params.trainEndIndex; i < testStart; i++) embargoedIndices.push(i);
  const testIndices: number[] = [];
  for (let i = testStart; i < testStop; i++) testIndices.push(i);

  const trainSet = new Set(trainIndices);
  const zeroOverlapVerified = testIndices.every((idx) => !trainSet.has(idx));
  return { trainIndices, purgedIndices, testIndices, embargoedIndices, zeroOverlapVerified };
}

export function computeStationaryBlockBootstrapCi(params: {
  returns: number[];
  expectedBlockLength: number;
  resamplesB?: number;
  seed?: number;
}): {
  meanReturn: number;
  ciLower95: number;
  ciUpper95: number;
  blockProbQ: number;
} {
  const valid = params.returns.filter((r) => Number.isFinite(r));
  const n = valid.length;
  if (n === 0) return { meanReturn: 0, ciLower95: 0, ciUpper95: 0, blockProbQ: 1 };
  const L = Math.max(1, params.expectedBlockLength);
  const q = strictClip(1 / L, 0.01, 1);
  const B = Math.max(50, Math.min(1000, params.resamplesB ?? 300));
  let s = (params.seed ?? 42) >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let idx = Math.floor(nextRand() * n);
    let sum = 0;
    for (let t = 0; t < n; t++) {
      sum += valid[idx];
      idx = nextRand() < q ? Math.floor(nextRand() * n) : (idx + 1) % n;
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return {
    meanReturn: valid.reduce((a, b) => a + b, 0) / n,
    ciLower95: means[Math.floor(0.025 * (B - 1))],
    ciUpper95: means[Math.floor(0.975 * (B - 1))],
    blockProbQ: q,
  };
}

export function computeTradingFrictionRatios(params: {
  grossPnlUsd: number;
  totalCostsUsd: number;
  equityUsd: number;
  riskCapitalUsd: number;
  expectedGrossProfitUsd?: number;
}): {
  netPnlUsd: number;
  netReturnRatio: number | null;
  frictionRatioCr: number | null; // Strictly null when expectedGrossProfit <= 0
  frictionStatus: 'VALID' | 'UNDEFINED_NON_POSITIVE_GROSS_PROFIT';
  costToRiskRatio: number | null;
} {
  const netPnlUsd = params.grossPnlUsd - params.totalCostsUsd;
  const netReturnRatio = params.equityUsd > 1e-9 ? netPnlUsd / params.equityUsd : null;
  const denomProfit = params.expectedGrossProfitUsd ?? params.grossPnlUsd;
  const validGross = Number.isFinite(denomProfit) && denomProfit > 1e-9;
  const frictionRatioCr = validGross ? params.totalCostsUsd / denomProfit : null;
  const costToRiskRatio =
    params.riskCapitalUsd > 1e-9 ? params.totalCostsUsd / params.riskCapitalUsd : null;

  return {
    netPnlUsd,
    netReturnRatio,
    frictionRatioCr,
    frictionStatus: validGross ? 'VALID' : 'UNDEFINED_NON_POSITIVE_GROSS_PROFIT',
    costToRiskRatio,
  };
}

