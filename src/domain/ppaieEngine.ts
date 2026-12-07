// Pure Domain Core — PPAIE v1.0 (Pure Price Action Intelligence Engine)
// Implements Modules PPA-01 through PPA-12 strictly deterministically.
// Zero I/O, zero network, zero process.env, zero broker/execution/risk-grant authority.

import type { Candle } from '../types/atlas.ts';

export const PPAIE_SCHEMA_VERSION = '1.0.0' as const;
export const PPAIE_MIN_QUANT_SAMPLE_SIZE = 30;
export const PPAIE_DEFAULT_Z_95 = 1.959963984540054; // 95% two-sided normal quantile

export type PpaieModuleId =
  | 'PPA-01'
  | 'PPA-02'
  | 'PPA-03'
  | 'PPA-04'
  | 'PPA-05'
  | 'PPA-06'
  | 'PPA-07'
  | 'PPA-08'
  | 'PPA-09'
  | 'PPA-10'
  | 'PPA-11'
  | 'PPA-12';

export type PpaieDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type PpaieTradeBias = 'BUY' | 'SELL' | 'ABSTAIN';

// PPA-01: Normalized Candle Anatomy & True Range
export interface PpaieCandleAnatomy {
  barIndex: number;
  timeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  range: number;
  trueRange: number;
  body: number;
  bodyRatio: number;
  upperWickRatio: number;
  lowerWickRatio: number;
  clv: number; // Close Location Value in [-1, +1]
  direction: 'BULL' | 'BEAR' | 'DOJI';
}

// PPA-02: Causal Swing Point (Strict separation of formation vs confirmation)
export interface PpaieSwingPoint {
  id: string;
  kind: 'SWING_HIGH' | 'SWING_LOW';
  price: number;
  formedBarIndex: number;
  formedAtUtc: string;
  confirmedBarIndex: number; // formedBarIndex + rightShoulderBars
  confirmedAtUtc: string;
  leftShoulderBars: number;
  rightShoulderBars: number;
}

// PPA-03: Close-Based Structural Break (BOS vs CHoCH)
export type PpaieStructureEventType = 'BOS' | 'CHOCH';

export interface PpaieStructureBreak {
  id: string;
  eventType: PpaieStructureEventType;
  direction: 'BULLISH' | 'BEARISH';
  brokenSwingId: string;
  brokenLevel: number;
  breakBarIndex: number;
  confirmedAtUtc: string;
  closePrice: number;
  scope: 'EXTERNAL' | 'INTERNAL';
}

// PPA-04: Structural Efficiency Metrics
export interface PpaieEfficiencyMetrics {
  swingEfficiencyRatio: number; // |P_end - P_start| / sum(TR_i) in [0, 1]
  netDisplacement: number;
  cumulativeTrueRange: number;
  atr14: number;
  barCount: number;
}

// PPA-05: 3-Candle Fair Value Gap (FVG) & Consequent Encroachment
export type PpaieZoneMitigationStatus = 'FRESH' | 'MITIGATED' | 'INVALIDATED';

export interface PpaieFairValueGap {
  id: string;
  direction: 'BULLISH' | 'BEARISH';
  gapLow: number;
  gapHigh: number;
  consequentEncroachment: number; // 50% midpoint: (gapLow + gapHigh) / 2
  gapHeight: number;
  displacementBodyToAtr: number;
  formedAtUtc: string; // Center displacement candle time
  confirmedAtUtc: string; // Right candle (t) close time
  status: PpaieZoneMitigationStatus;
  mitigationDepthPct: number; // [0, 100]
}

// PPA-06: Liquidity Pool & Sweep Event
export interface PpaieLiquidityPool {
  id: string;
  kind: 'EQUAL_HIGHS' | 'EQUAL_LOWS' | 'SWING_HIGH_POOL' | 'SWING_LOW_POOL';
  level: number;
  touchCount: number;
  swept: boolean;
  reclaimed: boolean;
  confirmedAtUtc: string;
}

// PPA-07: Institutional Order Block & Premium/Discount Equilibrium
export interface PpaieOrderBlock {
  id: string;
  direction: 'BULLISH' | 'BEARISH';
  zoneLow: number;
  zoneHigh: number;
  meanThreshold: number;
  originAtUtc: string;
  confirmedAtUtc: string;
  status: PpaieZoneMitigationStatus;
}

export interface PpaieDealingRange {
  rangeHigh: number;
  rangeLow: number;
  equilibrium: number; // 50%
  currentZone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  relativePositionPct: number; // 0 = rangeLow, 100 = rangeHigh
}

// PPA-10: Strict Separation Confidence vs Quantitative Edge
export interface QuantitativeEdgeMetrics {
  sampleSize: number;
  winCount: number;
  rawWinRate: number;
  probabilityCiLow: number; // 95% Wilson score lower bound
  probabilityCiHigh: number; // 95% Wilson score upper bound
  netExpectancyR: number;
  deflatedSharpeRatio: number;
  pboEstimate: number;
  frictionCostRatio: number;
  passesFrictionGate: boolean;
  passesDsrCriterion: boolean;
}

export interface ConfidenceAssessment {
  analyticalConfidence: number; // [0, 1] deterministic confluence ONLY
  confluencesMatched: string[];
  quantitativeEdge: QuantitativeEdgeMetrics | null; // Strictly null when sampleSize < 30
  quantStatus: 'VERIFIED_EDGE' | 'UNVERIFIED_LOW_SAMPLE' | 'REJECTED_QUANT';
}

// PPA-09 + PPA-11: Immutable Setup Candidate & Objective Invalidation
export type SetupCandidateStatus =
  | 'CANDIDATE'
  | 'VALIDATED'
  | 'REJECTED_QUANT'
  | 'INVALIDATED'
  | 'EXPIRED';

export interface SetupCandidate {
  schemaVersion: typeof PPAIE_SCHEMA_VERSION;
  candidateId: string;
  symbol: string;
  timeframe: string;
  side: PpaieTradeBias;
  status: SetupCandidateStatus;
  entryReferencePrice: number;
  invalidationPrice: number;
  targetPrice: number;
  expectedRewardRisk: number;
  invalidationConditions: string[];
  confidence: ConfidenceAssessment;
  generatedAtUtc: string;
  advisoryOnly: true;
}

// PPA-12: Execution Isolation Authority Lock
export interface PpaieAuthorityLock {
  readonly advisoryOnly: true;
  readonly canSubmitOrders: false;
  readonly canMintRiskGrant: false;
  readonly canAccessBrokerVault: false;
  readonly canMutateRiskLimits: false;
}

export interface PpaieQuantitativeInput {
  sampleSize: number;
  winCount: number;
  avgWinR: number;
  avgLossR: number; // positive magnitude in R
  deflatedSharpeRatio: number;
  pboEstimate: number;
  frictionCostRatio: number;
  dsrThreshold?: number;
  maxFrictionRatio?: number;
}

export interface PpaieEvaluationInput {
  symbol: string;
  timeframe: string;
  candles: Candle[];
  swingWindowBars?: number; // Default 2 (2 left + 2 right shoulders = 5-bar fractal)
  fvgMinDisplacementAtr?: number; // Default 0.65
  htfTrendBias?: PpaieDirection;
  sessionLabel?: string;
  quantitativeSample?: PpaieQuantitativeInput | null;
}

export interface PpaieSnapshot {
  schemaVersion: typeof PPAIE_SCHEMA_VERSION;
  symbol: string;
  timeframe: string;
  evaluatedAtUtc: string;
  barCount: number;
  structuralBias: PpaieDirection;
  mtfAligned: boolean;
  sessionLabel: string;
  latestAnatomy: PpaieCandleAnatomy | null;
  confirmedSwings: PpaieSwingPoint[];
  protectedHigh: PpaieSwingPoint | null;
  protectedLow: PpaieSwingPoint | null;
  structureBreaks: PpaieStructureBreak[];
  efficiency: PpaieEfficiencyMetrics;
  fairValueGaps: PpaieFairValueGap[];
  freshFvgCount: number;
  liquidityPools: PpaieLiquidityPool[];
  orderBlocks: PpaieOrderBlock[];
  dealingRange: PpaieDealingRange | null;
  setupCandidate: SetupCandidate;
  authorityLock: PpaieAuthorityLock;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function roundSafe(v: number, decimals = 6): number {
  if (!Number.isFinite(v)) return 0;
  const p = Math.pow(10, decimals);
  return Math.round(v * p) / p;
}

// PPA-01: Candle Anatomy & True Range
export function computeCandleAnatomy(
  candle: Candle,
  barIndex: number,
  prevClose: number | null
): PpaieCandleAnatomy {
  const high = Math.max(candle.high, candle.open, candle.close);
  const low = Math.min(candle.low, candle.open, candle.close);
  const range = Math.max(0, high - low);
  const tr =
    prevClose !== null && Number.isFinite(prevClose)
      ? Math.max(range, Math.abs(high - prevClose), Math.abs(low - prevClose))
      : range;

  const body = Math.abs(candle.close - candle.open);
  const upperWick = Math.max(0, high - Math.max(candle.open, candle.close));
  const lowerWick = Math.max(0, Math.min(candle.open, candle.close) - low);

  let bodyRatio = 0;
  let upperWickRatio = 0;
  let lowerWickRatio = 0;
  let clv = 0;

  if (range > 1e-12) {
    bodyRatio = clamp(body / range, 0, 1);
    upperWickRatio = clamp(upperWick / range, 0, 1);
    lowerWickRatio = clamp(lowerWick / range, 0, 1);
    clv = clamp((candle.close - low - (high - candle.close)) / range, -1, 1);
  }

  const direction =
    candle.close > candle.open ? 'BULL' : candle.close < candle.open ? 'BEAR' : 'DOJI';

  return {
    barIndex,
    timeUtc: candle.time,
    open: candle.open,
    high,
    low,
    close: candle.close,
    volume: Number.isFinite(candle.volume) ? candle.volume : 0,
    range: roundSafe(range, 8),
    trueRange: roundSafe(tr, 8),
    body: roundSafe(body, 8),
    bodyRatio: roundSafe(bodyRatio, 6),
    upperWickRatio: roundSafe(upperWickRatio, 6),
    lowerWickRatio: roundSafe(lowerWickRatio, 6),
    clv: roundSafe(clv, 6),
    direction,
  };
}

export function computeAtr14(anatomies: readonly PpaieCandleAnatomy[]): number {
  if (anatomies.length === 0) return 0;
  const slice = anatomies.slice(-14);
  const sum = slice.reduce((acc, a) => acc + a.trueRange, 0);
  return sum / slice.length;
}

// PPA-02: Causal Swing Detection (Strictly requires t + N right-shoulder close)
export function detectCausalSwings(
  candles: readonly Candle[],
  windowBars: number = 2
): PpaieSwingPoint[] {
  const n = Math.max(1, Math.floor(windowBars));
  if (candles.length < n * 2 + 1) return [];

  const swings: PpaieSwingPoint[] = [];
  // Last index eligible for confirmation is candles.length - 1 - n (because bar i+n must already be closed in candles[])
  for (let i = n; i <= candles.length - 1 - n; i++) {
    const center = candles[i];
    let isSwingHigh = true;
    let isSwingLow = true;

    for (let k = i - n; k <= i + n; k++) {
      if (k === i) continue;
      if (candles[k].high >= center.high) isSwingHigh = false;
      if (candles[k].low <= center.low) isSwingLow = false;
    }

    const confirmIdx = i + n;
    const confirmedAtUtc = candles[confirmIdx].time;

    if (isSwingHigh) {
      swings.push({
        id: `SH-${i}-${confirmedAtUtc}`,
        kind: 'SWING_HIGH',
        price: center.high,
        formedBarIndex: i,
        formedAtUtc: center.time,
        confirmedBarIndex: confirmIdx,
        confirmedAtUtc,
        leftShoulderBars: n,
        rightShoulderBars: n,
      });
    }
    if (isSwingLow) {
      swings.push({
        id: `SL-${i}-${confirmedAtUtc}`,
        kind: 'SWING_LOW',
        price: center.low,
        formedBarIndex: i,
        formedAtUtc: center.time,
        confirmedBarIndex: confirmIdx,
        confirmedAtUtc,
        leftShoulderBars: n,
        rightShoulderBars: n,
      });
    }
  }

  return swings.sort((a, b) => a.confirmedBarIndex - b.confirmedBarIndex);
}

// PPA-03: Close-Based BOS vs CHoCH Structure Engine
export function evaluateStructureBreaks(
  candles: readonly Candle[],
  confirmedSwings: readonly PpaieSwingPoint[]
): {
  breaks: PpaieStructureBreak[];
  structuralBias: PpaieDirection;
  protectedHigh: PpaieSwingPoint | null;
  protectedLow: PpaieSwingPoint | null;
} {
  const breaks: PpaieStructureBreak[] = [];
  let structuralBias: PpaieDirection = 'NEUTRAL';
  let activeHigh: PpaieSwingPoint | null = null;
  let activeLow: PpaieSwingPoint | null = null;
  const brokenHighIds = new Set<string>();
  const brokenLowIds = new Set<string>();

  for (let t = 0; t < candles.length; t++) {
    for (const sw of confirmedSwings) {
      if (sw.confirmedBarIndex === t) {
        if (sw.kind === 'SWING_HIGH') {
          activeHigh = sw;
        } else {
          activeLow = sw;
        }
      }
    }

    const close = candles[t].close;
    const closeUtc = candles[t].time;

    if (activeHigh && !brokenHighIds.has(activeHigh.id) && close > activeHigh.price) {
      brokenHighIds.add(activeHigh.id);
      const eventType: PpaieStructureEventType =
        structuralBias === 'BEARISH' ? 'CHOCH' : 'BOS';
      structuralBias = 'BULLISH';
      breaks.push({
        id: `SB-${t}-BULL-${activeHigh.id}`,
        eventType,
        direction: 'BULLISH',
        brokenSwingId: activeHigh.id,
        brokenLevel: activeHigh.price,
        breakBarIndex: t,
        confirmedAtUtc: closeUtc,
        closePrice: close,
        scope: 'EXTERNAL',
      });
    }

    if (activeLow && !brokenLowIds.has(activeLow.id) && close < activeLow.price) {
      brokenLowIds.add(activeLow.id);
      const eventType: PpaieStructureEventType =
        structuralBias === 'BULLISH' ? 'CHOCH' : 'BOS';
      structuralBias = 'BEARISH';
      breaks.push({
        id: `SB-${t}-BEAR-${activeLow.id}`,
        eventType,
        direction: 'BEARISH',
        brokenSwingId: activeLow.id,
        brokenLevel: activeLow.price,
        breakBarIndex: t,
        confirmedAtUtc: closeUtc,
        closePrice: close,
        scope: 'EXTERNAL',
      });
    }
  }

  return {
    breaks,
    structuralBias,
    protectedHigh: activeHigh,
    protectedLow: activeLow,
  };
}

// PPA-04: Structural Swing Efficiency Ratio
export function computeStructuralEfficiency(
  anatomies: readonly PpaieCandleAnatomy[],
  lookbackBars: number = 20
): PpaieEfficiencyMetrics {
  if (anatomies.length === 0) {
    return {
      swingEfficiencyRatio: 0,
      netDisplacement: 0,
      cumulativeTrueRange: 0,
      atr14: 0,
      barCount: 0,
    };
  }
  const slice = anatomies.slice(-Math.max(2, lookbackBars));
  const netDisplacement = Math.abs(slice[slice.length - 1].close - slice[0].open);
  const cumulativeTrueRange = slice.reduce((acc, a) => acc + a.trueRange, 0);
  const ratio =
    cumulativeTrueRange > 1e-12 ? clamp(netDisplacement / cumulativeTrueRange, 0, 1) : 0;

  return {
    swingEfficiencyRatio: roundSafe(ratio, 6),
    netDisplacement: roundSafe(netDisplacement, 8),
    cumulativeTrueRange: roundSafe(cumulativeTrueRange, 8),
    atr14: roundSafe(computeAtr14(anatomies), 8),
    barCount: slice.length,
  };
}

// PPA-05: 3-Candle FVG & Consequent Encroachment + Cumulative Mitigation
export function detectAndTrackFairValueGaps(
  candles: readonly Candle[],
  anatomies: readonly PpaieCandleAnatomy[],
  atr14: number,
  minDisplacementAtr: number = 0.5
): PpaieFairValueGap[] {
  if (candles.length < 3) return [];
  const gaps: PpaieFairValueGap[] = [];
  const effectiveAtr = atr14 > 1e-12 ? atr14 : 0;

  for (let t = 2; t < candles.length; t++) {
    const left = candles[t - 2];
    const mid = candles[t - 1];
    const right = candles[t];
    const midAnatomy = anatomies[t - 1];
    const dispRatio = effectiveAtr > 0 ? midAnatomy.body / effectiveAtr : midAnatomy.body > 0 ? 1 : 0;

    if (dispRatio < minDisplacementAtr) continue;

    // Bullish FVG: L_t > H_{t-2}
    if (right.low > left.high && mid.close > mid.open) {
      const gapLow = left.high;
      const gapHigh = right.low;
      const ce = (gapLow + gapHigh) / 2;
      const height = Math.max(1e-12, gapHigh - gapLow);

      let deepestTouch = gapHigh;
      let status: PpaieZoneMitigationStatus = 'FRESH';
      for (let f = t + 1; f < candles.length; f++) {
        const bar = candles[f];
        if (bar.close < gapLow) {
          status = 'INVALIDATED';
          deepestTouch = gapLow;
          break;
        }
        if (bar.low <= gapHigh) {
          deepestTouch = Math.min(deepestTouch, Math.max(gapLow, bar.low));
          if (bar.low <= ce) {
            status = 'MITIGATED';
          }
        }
      }
      const mitigationDepthPct =
        status === 'INVALIDATED'
          ? 100
          : clamp(((gapHigh - deepestTouch) / height) * 100, 0, 100);

      gaps.push({
        id: `FVG-BULL-${t}-${right.time}`,
        direction: 'BULLISH',
        gapLow: roundSafe(gapLow, 8),
        gapHigh: roundSafe(gapHigh, 8),
        consequentEncroachment: roundSafe(ce, 8),
        gapHeight: roundSafe(height, 8),
        displacementBodyToAtr: roundSafe(dispRatio, 4),
        formedAtUtc: mid.time,
        confirmedAtUtc: right.time,
        status,
        mitigationDepthPct: roundSafe(mitigationDepthPct, 2),
      });
    }

    // Bearish FVG: H_t < L_{t-2}
    if (right.high < left.low && mid.close < mid.open) {
      const gapLow = right.high;
      const gapHigh = left.low;
      const ce = (gapLow + gapHigh) / 2;
      const height = Math.max(1e-12, gapHigh - gapLow);

      let highestTouch = gapLow;
      let status: PpaieZoneMitigationStatus = 'FRESH';
      for (let f = t + 1; f < candles.length; f++) {
        const bar = candles[f];
        if (bar.close > gapHigh) {
          status = 'INVALIDATED';
          highestTouch = gapHigh;
          break;
        }
        if (bar.high >= gapLow) {
          highestTouch = Math.max(highestTouch, Math.min(gapHigh, bar.high));
          if (bar.high >= ce) {
            status = 'MITIGATED';
          }
        }
      }
      const mitigationDepthPct =
        status === 'INVALIDATED'
          ? 100
          : clamp(((highestTouch - gapLow) / height) * 100, 0, 100);

      gaps.push({
        id: `FVG-BEAR-${t}-${right.time}`,
        direction: 'BEARISH',
        gapLow: roundSafe(gapLow, 8),
        gapHigh: roundSafe(gapHigh, 8),
        consequentEncroachment: roundSafe(ce, 8),
        gapHeight: roundSafe(height, 8),
        displacementBodyToAtr: roundSafe(dispRatio, 4),
        formedAtUtc: mid.time,
        confirmedAtUtc: right.time,
        status,
        mitigationDepthPct: roundSafe(mitigationDepthPct, 2),
      });
    }
  }

  return gaps;
}

// PPA-06: Liquidity Pool & Sweep Detection
export function detectLiquidityPools(
  candles: readonly Candle[],
  confirmedSwings: readonly PpaieSwingPoint[],
  atr14: number
): PpaieLiquidityPool[] {
  if (confirmedSwings.length === 0 || candles.length === 0) return [];
  const tol = Math.max(1e-8, atr14 * 0.25);
  const pools: PpaieLiquidityPool[] = [];
  const highs = confirmedSwings.filter((s) => s.kind === 'SWING_HIGH');
  const lows = confirmedSwings.filter((s) => s.kind === 'SWING_LOW');
  const lastIdx = candles.length - 1;

  for (let i = 0; i < highs.length; i++) {
    const sw = highs[i];
    const eqMatches = highs.filter((o, idx) => idx !== i && Math.abs(o.price - sw.price) <= tol);
    let swept = false;
    let reclaimed = false;
    for (let k = sw.confirmedBarIndex + 1; k <= lastIdx; k++) {
      if (candles[k].high > sw.price) {
        swept = true;
        if (candles[k].close < sw.price) reclaimed = true;
      }
    }
    pools.push({
      id: `LQ-H-${sw.formedBarIndex}`,
      kind: eqMatches.length > 0 ? 'EQUAL_HIGHS' : 'SWING_HIGH_POOL',
      level: sw.price,
      touchCount: 1 + eqMatches.length,
      swept,
      reclaimed,
      confirmedAtUtc: sw.confirmedAtUtc,
    });
  }

  for (let i = 0; i < lows.length; i++) {
    const sw = lows[i];
    const eqMatches = lows.filter((o, idx) => idx !== i && Math.abs(o.price - sw.price) <= tol);
    let swept = false;
    let reclaimed = false;
    for (let k = sw.confirmedBarIndex + 1; k <= lastIdx; k++) {
      if (candles[k].low < sw.price) {
        swept = true;
        if (candles[k].close > sw.price) reclaimed = true;
      }
    }
    pools.push({
      id: `LQ-L-${sw.formedBarIndex}`,
      kind: eqMatches.length > 0 ? 'EQUAL_LOWS' : 'SWING_LOW_POOL',
      level: sw.price,
      touchCount: 1 + eqMatches.length,
      swept,
      reclaimed,
      confirmedAtUtc: sw.confirmedAtUtc,
    });
  }

  return pools.slice(-16);
}

// PPA-07: Institutional Order Blocks & Dealing Range
export function detectOrderBlocksAndDealingRange(
  candles: readonly Candle[],
  breaks: readonly PpaieStructureBreak[],
  confirmedSwings: readonly PpaieSwingPoint[]
): {
  orderBlocks: PpaieOrderBlock[];
  dealingRange: PpaieDealingRange | null;
} {
  const orderBlocks: PpaieOrderBlock[] = [];
  for (const br of breaks) {
    // Look back up to 6 bars prior to break for last opposite candle
    const startSearch = Math.max(0, br.breakBarIndex - 6);
    for (let idx = br.breakBarIndex - 1; idx >= startSearch; idx--) {
      const c = candles[idx];
      const isOpposite =
        br.direction === 'BULLISH' ? c.close < c.open : c.close > c.open;
      if (!isOpposite) continue;

      const zoneLow = Math.min(c.open, c.close, c.low);
      const zoneHigh = Math.max(c.open, c.close, c.high);
      const meanThreshold = (zoneLow + zoneHigh) / 2;

      let status: PpaieZoneMitigationStatus = 'FRESH';
      for (let f = br.breakBarIndex + 1; f < candles.length; f++) {
        const fc = candles[f];
        if (br.direction === 'BULLISH') {
          if (fc.close < zoneLow) {
            status = 'INVALIDATED';
            break;
          }
          if (fc.low <= zoneHigh) status = 'MITIGATED';
        } else {
          if (fc.close > zoneHigh) {
            status = 'INVALIDATED';
            break;
          }
          if (fc.high >= zoneLow) status = 'MITIGATED';
        }
      }

      orderBlocks.push({
        id: `OB-${br.direction}-${idx}`,
        direction: br.direction,
        zoneLow: roundSafe(zoneLow, 8),
        zoneHigh: roundSafe(zoneHigh, 8),
        meanThreshold: roundSafe(meanThreshold, 8),
        originAtUtc: c.time,
        confirmedAtUtc: br.confirmedAtUtc,
        status,
      });
      break;
    }
  }

  let dealingRange: PpaieDealingRange | null = null;
  if (candles.length > 0) {
    const highs = confirmedSwings.filter((s) => s.kind === 'SWING_HIGH');
    const lows = confirmedSwings.filter((s) => s.kind === 'SWING_LOW');
    const rangeHigh =
      highs.length > 0
        ? highs[highs.length - 1].price
        : Math.max(...candles.slice(-20).map((c) => c.high));
    const rangeLow =
      lows.length > 0
        ? lows[lows.length - 1].price
        : Math.min(...candles.slice(-20).map((c) => c.low));
    const equilibrium = (rangeHigh + rangeLow) / 2;
    const lastClose = candles[candles.length - 1].close;
    const span = Math.max(1e-12, rangeHigh - rangeLow);
    const relPct = clamp(((lastClose - rangeLow) / span) * 100, 0, 100);
    const currentZone =
      relPct > 55 ? 'PREMIUM' : relPct < 45 ? 'DISCOUNT' : 'EQUILIBRIUM';
    dealingRange = {
      rangeHigh: roundSafe(rangeHigh, 8),
      rangeLow: roundSafe(rangeLow, 8),
      equilibrium: roundSafe(equilibrium, 8),
      currentZone,
      relativePositionPct: roundSafe(relPct, 2),
    };
  }

  return { orderBlocks: orderBlocks.slice(-12), dealingRange };
}

// PPA-10: 95% Wilson Score Interval & Quantitative Edge Separation
export function computeWilsonScoreInterval95(
  winCount: number,
  sampleSize: number
): { low: number; high: number; rate: number } {
  if (!Number.isFinite(sampleSize) || sampleSize <= 0) {
    return { low: 0, high: 0, rate: 0 };
  }
  const n = Math.floor(sampleSize);
  const k = clamp(winCount, 0, n);
  const p = k / n;
  const z = PPAIE_DEFAULT_Z_95;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return {
    rate: roundSafe(p, 6),
    low: roundSafe(clamp(center - margin, 0, 1), 6),
    high: roundSafe(clamp(center + margin, 0, 1), 6),
  };
}

export function evaluateConfidenceAndQuantEdge(params: {
  analyticalConfluences: string[];
  analyticalConfidenceRaw: number;
  quantInput?: PpaieQuantitativeInput | null;
}): ConfidenceAssessment {
  const analyticalConfidence = roundSafe(clamp(params.analyticalConfidenceRaw, 0, 1), 4);
  const qi = params.quantInput;

  // Fail closed when sampleSize < 30: quantitativeEdge MUST remain strictly null
  if (!qi || !Number.isFinite(qi.sampleSize) || qi.sampleSize < PPAIE_MIN_QUANT_SAMPLE_SIZE) {
    return {
      analyticalConfidence,
      confluencesMatched: params.analyticalConfluences,
      quantitativeEdge: null,
      quantStatus: 'UNVERIFIED_LOW_SAMPLE',
    };
  }

  const ci = computeWilsonScoreInterval95(qi.winCount, qi.sampleSize);
  const netExpectancyR = roundSafe(
    ci.rate * Math.max(0, qi.avgWinR) - (1 - ci.rate) * Math.max(0, qi.avgLossR) - Math.max(0, qi.frictionCostRatio),
    4
  );
  const dsrMin = qi.dsrThreshold ?? 0.95;
  const maxFriction = qi.maxFrictionRatio ?? 0.1;
  const passesFrictionGate = qi.frictionCostRatio <= maxFriction;
  const passesDsrCriterion = qi.deflatedSharpeRatio >= dsrMin;
  const edgeVerified = passesFrictionGate && passesDsrCriterion && netExpectancyR > 0 && ci.low > 0.35;

  return {
    analyticalConfidence,
    confluencesMatched: params.analyticalConfluences,
    quantitativeEdge: {
      sampleSize: Math.floor(qi.sampleSize),
      winCount: Math.floor(clamp(qi.winCount, 0, qi.sampleSize)),
      rawWinRate: ci.rate,
      probabilityCiLow: ci.low,
      probabilityCiHigh: ci.high,
      netExpectancyR,
      deflatedSharpeRatio: roundSafe(qi.deflatedSharpeRatio, 4),
      pboEstimate: roundSafe(clamp(qi.pboEstimate, 0, 1), 4),
      frictionCostRatio: roundSafe(qi.frictionCostRatio, 4),
      passesFrictionGate,
      passesDsrCriterion,
    },
    quantStatus: edgeVerified ? 'VERIFIED_EDGE' : 'REJECTED_QUANT',
  };
}

// PPA-08..PPA-12 Complete Deterministic Evaluation Pipeline
export function evaluatePpaieSnapshot(input: PpaieEvaluationInput): PpaieSnapshot {
  const candles = input.candles ?? [];
  const evaluatedAtUtc =
    candles.length > 0 ? candles[candles.length - 1].time : new Date(0).toISOString();

  const anatomies: PpaieCandleAnatomy[] = candles.map((c, idx) =>
    computeCandleAnatomy(c, idx, idx > 0 ? candles[idx - 1].close : null)
  );
  const latestAnatomy = anatomies.length > 0 ? anatomies[anatomies.length - 1] : null;
  const efficiency = computeStructuralEfficiency(anatomies, 20);
  const confirmedSwings = detectCausalSwings(candles, input.swingWindowBars ?? 2);
  const structure = evaluateStructureBreaks(candles, confirmedSwings);
  const fairValueGaps = detectAndTrackFairValueGaps(
    candles,
    anatomies,
    efficiency.atr14,
    input.fvgMinDisplacementAtr ?? 0.5
  );
  const freshFvgs = fairValueGaps.filter((g) => g.status === 'FRESH');
  const liquidityPools = detectLiquidityPools(candles, confirmedSwings, efficiency.atr14);
  const { orderBlocks, dealingRange } = detectOrderBlocksAndDealingRange(
    candles,
    structure.breaks,
    confirmedSwings
  );

  const mtfAligned =
    !input.htfTrendBias ||
    input.htfTrendBias === 'NEUTRAL' ||
    structure.structuralBias === 'NEUTRAL' ||
    input.htfTrendBias === structure.structuralBias;

  // Deterministic confluence assembly (no LLM / no random / no side effects)
  const confluences: string[] = [];
  let rawScore = 0.25;
  if (structure.structuralBias !== 'NEUTRAL') {
    confluences.push(`Close-based structural bias ${structure.structuralBias}`);
    rawScore += 0.2;
  }
  if (efficiency.swingEfficiencyRatio >= 0.35) {
    confluences.push(`Directional ER ${efficiency.swingEfficiencyRatio.toFixed(2)}`);
    rawScore += 0.15;
  }
  const alignedFvgs = freshFvgs.filter((g) => g.direction === structure.structuralBias);
  if (alignedFvgs.length > 0) {
    confluences.push(`${alignedFvgs.length} fresh ${structure.structuralBias} FVG(s)`);
    rawScore += 0.15;
  }
  const reclaimedSweeps = liquidityPools.filter((p) => p.swept && p.reclaimed);
  if (reclaimedSweeps.length > 0) {
    confluences.push(`${reclaimedSweeps.length} reclaimed liquidity sweep(s)`);
    rawScore += 0.12;
  }
  if (
    dealingRange &&
    ((structure.structuralBias === 'BULLISH' && dealingRange.currentZone === 'DISCOUNT') ||
      (structure.structuralBias === 'BEARISH' && dealingRange.currentZone === 'PREMIUM'))
  ) {
    confluences.push(`Price in ${dealingRange.currentZone} equilibrium alignment`);
    rawScore += 0.08;
  }
  if (mtfAligned && input.htfTrendBias && input.htfTrendBias !== 'NEUTRAL') {
    confluences.push(`MTF aligned (${input.htfTrendBias})`);
    rawScore += 0.05;
  }

  const confidence = evaluateConfidenceAndQuantEdge({
    analyticalConfluences: confluences,
    analyticalConfidenceRaw: rawScore,
    quantInput: input.quantitativeSample,
  });

  const lastClose = latestAnatomy?.close ?? 0;
  const atr = Math.max(1e-6, efficiency.atr14 || (latestAnatomy?.range ?? 1e-4));
  let side: PpaieTradeBias = 'ABSTAIN';
  if (structure.structuralBias === 'BULLISH' && mtfAligned) {
    side = 'BUY';
  } else if (structure.structuralBias === 'BEARISH' && mtfAligned) {
    side = 'SELL';
  }

  const stopDist = Math.max(atr * 1.25, 1e-6);
  const invalidationPrice =
    side === 'BUY'
      ? roundSafe(
          structure.protectedLow && structure.protectedLow.price < lastClose
            ? Math.min(structure.protectedLow.price, lastClose - stopDist)
            : Math.max(1e-6, lastClose - stopDist),
          6
        )
      : side === 'SELL'
      ? roundSafe(
          structure.protectedHigh && structure.protectedHigh.price > lastClose
            ? Math.max(structure.protectedHigh.price, lastClose + stopDist)
            : lastClose + stopDist,
          6
        )
      : roundSafe(lastClose, 6);

  const riskDist = Math.max(1e-6, Math.abs(lastClose - invalidationPrice));
  const targetPrice =
    side === 'BUY'
      ? roundSafe(lastClose + riskDist * 2.2, 6)
      : side === 'SELL'
      ? roundSafe(Math.max(1e-6, lastClose - riskDist * 2.2), 6)
      : roundSafe(lastClose, 6);

  const invalidationConditions: string[] = [];
  if (side === 'BUY') {
    invalidationConditions.push(`Close below invalidation boundary ${invalidationPrice}`);
    if (structure.protectedLow) {
      invalidationConditions.push(`Bearish CHoCH below protected swing low ${structure.protectedLow.price}`);
    }
  } else if (side === 'SELL') {
    invalidationConditions.push(`Close above invalidation boundary ${invalidationPrice}`);
    if (structure.protectedHigh) {
      invalidationConditions.push(`Bullish CHoCH above protected swing high ${structure.protectedHigh.price}`);
    }
  } else {
    invalidationConditions.push('No confirmed directional close-based BOS/CHoCH alignment');
  }

  let candidateStatus: SetupCandidateStatus = 'CANDIDATE';
  if (side === 'ABSTAIN') {
    candidateStatus = 'INVALIDATED';
  } else if (confidence.quantStatus === 'VERIFIED_EDGE') {
    candidateStatus = 'VALIDATED';
  } else if (confidence.quantStatus === 'REJECTED_QUANT') {
    candidateStatus = 'REJECTED_QUANT';
  }

  const authorityLock: PpaieAuthorityLock = {
    advisoryOnly: true,
    canSubmitOrders: false,
    canMintRiskGrant: false,
    canAccessBrokerVault: false,
    canMutateRiskLimits: false,
  };

  return {
    schemaVersion: PPAIE_SCHEMA_VERSION,
    symbol: input.symbol,
    timeframe: input.timeframe,
    evaluatedAtUtc,
    barCount: candles.length,
    structuralBias: structure.structuralBias,
    mtfAligned,
    sessionLabel: input.sessionLabel ?? 'CONTINUOUS',
    latestAnatomy,
    confirmedSwings,
    protectedHigh: structure.protectedHigh,
    protectedLow: structure.protectedLow,
    structureBreaks: structure.breaks,
    efficiency,
    fairValueGaps,
    freshFvgCount: freshFvgs.length,
    liquidityPools,
    orderBlocks,
    dealingRange,
    setupCandidate: {
      schemaVersion: PPAIE_SCHEMA_VERSION,
      candidateId: `PPAIE-${input.symbol.replace(/[^A-Z0-9]/g, '')}-${input.timeframe}-${candles.length}`,
      symbol: input.symbol,
      timeframe: input.timeframe,
      side,
      status: candidateStatus,
      entryReferencePrice: roundSafe(lastClose, 6),
      invalidationPrice,
      targetPrice,
      expectedRewardRisk: side === 'ABSTAIN' ? 0 : roundSafe(Math.abs(targetPrice - lastClose) / riskDist, 3),
      invalidationConditions,
      confidence,
      generatedAtUtc: evaluatedAtUtc,
      advisoryOnly: true,
    },
    authorityLock,
  };
}
