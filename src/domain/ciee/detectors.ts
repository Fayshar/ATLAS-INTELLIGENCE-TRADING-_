// Pure Domain Layer — Spec V1 §04.4 Five Priority Causal Detectors
// Reads strictly closed bars bars[0..t_eval] (zero future lookahead).

import type { Candle } from '../../types/atlas.ts';
import { sha256Hex } from '../auditChain.ts';
import { clamp, computeKaufmanEfficiencyRatio, type HmmVolRegimeBucket } from '../quantAnalytics.ts';
import { CIEE_CONCEPT_FAMILIES, getCieeProbabilityIfCalibrated, type CieeConceptFamilySpec } from './families.ts';
import { detectOrderBlocksCausal, type OrderBlockZoneRecord } from './orderBlockFsm.ts';

export type PriorityDetectorId =
  | 'ciee.liquidity_sweep_fvg'
  | 'ciee.sweep_reclaim'
  | 'ciee.breakout_reversal_measured_move'
  | 'ciee.order_block_displacement'
  | 'strat.cross_asset_tsmom_vrp';

export interface CieeConceptDetection {
  detectionId: string;
  detectorId: PriorityDetectorId;
  familyId: string;
  familyCode: string;
  symbol: string;
  timeframe: string;
  side: 'BUY' | 'SELL';
  syncBarIndex: number;
  zoneLower: number;
  zoneUpper: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  qualityQ: number; // [0..1]
  liquidityScoreL: number; // [0..1]
  confluenceScoreC: number; // [0..1]
  regimeAlignmentR: number; // [0..1]
  priorityScore: number; // 0.35*Q + 0.25*L + 0.20*C + 0.20*R
  calibratedProbability: number | null;
  expectedGainR: number;
  expectedLossR: number;
  evidenceSummary: string;
  inputHash: string;
}

export const SWEEP_RECLAIM_DEFAULTS = {
  minSweepOvershootAtr: 0.15,
  minReclaimBufferAtr: 0.05,
  lookbackSwingBars: 10,
} as const;

function computeCausalAtr14(candles: Candle[]): number {
  if (candles.length < 2) {
    const c = candles[0];
    const span = c && Number.isFinite(c.high) && Number.isFinite(c.low) ? c.high - c.low : 1;
    return Math.max(1e-9, Number.isFinite(span) ? span : 1);
  }
  const start = Math.max(1, candles.length - 14);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    if (
      !Number.isFinite(cur.high) ||
      !Number.isFinite(cur.low) ||
      !Number.isFinite(prev.close)
    ) {
      continue;
    }
    sum += Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    count += 1;
  }
  return Math.max(1e-9, count > 0 ? sum / count : 1);
}

function findFamily(
  families: CieeConceptFamilySpec[],
  detectorId: PriorityDetectorId
): CieeConceptFamilySpec | undefined {
  return families.find((f) => f.detectorId === detectorId);
}

function buildScore(Q: number, L: number, C: number, R: number): number {
  return Number(clamp(0.35 * Q + 0.25 * L + 0.20 * C + 0.20 * R, 0, 1).toFixed(4));
}

/**
 * Evaluates all 5 Spec V1 §04.4 priority causal detectors strictly on candles[0..last].
 */
export function runFivePriorityDetectors(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  volBucket: HmmVolRegimeBucket;
  families?: CieeConceptFamilySpec[];
  orderBlocks?: OrderBlockZoneRecord[];
  vrpBps?: number;
  decimals?: number;
}): CieeConceptDetection[] {
  const candles = params.candles;
  if (candles.length < 12) return [];

  const decimals = params.decimals ?? 4;
  const families = params.families ?? CIEE_CONCEPT_FAMILIES;
  const lastIdx = candles.length - 1;
  const lastBar = candles[lastIdx];
  const prevBar = candles[lastIdx - 1];
  if (
    !Number.isFinite(lastBar.open) ||
    !Number.isFinite(lastBar.high) ||
    !Number.isFinite(lastBar.low) ||
    !Number.isFinite(lastBar.close)
  ) {
    return [];
  }
  const atr = computeCausalAtr14(candles);
  const stopDist = 1.2 * atr; // Spec §03.3 Stop = 1.2 * ATR14
  const volSlice = candles.slice(-15, -1).map((c) => (Number.isFinite(c.volume) ? Math.max(0, c.volume) : 0));
  const avgVol = volSlice.reduce((s, v) => s + v, 0) / Math.max(1, volSlice.length);
  const lastVol = Number.isFinite(lastBar.volume) ? Math.max(0, lastBar.volume) : 0;
  const rvol = clamp(lastVol / Math.max(1e-9, avgVol), 0, 5);
  const er = computeKaufmanEfficiencyRatio(
    candles.map((c) => c.close),
    Math.min(14, candles.length - 1)
  );
  const orderBlocks =
    params.orderBlocks ?? detectOrderBlocksCausal(candles, params.symbol, params.timeframe);

  const detections: CieeConceptDetection[] = [];

  // 1. ciee.sweep_reclaim (Spec constants: 0.15 ATR overshoot, 0.05 ATR reclaim, 10 bars lookback)
  {
    const lb = SWEEP_RECLAIM_DEFAULTS.lookbackSwingBars;
    const lookbackWindow = candles.slice(Math.max(0, lastIdx - lb), lastIdx);
    const finiteHighs = lookbackWindow.map((c) => c.high).filter(Number.isFinite);
    const finiteLows = lookbackWindow.map((c) => c.low).filter(Number.isFinite);
    const priorSwingHigh = finiteHighs.length > 0 ? Math.max(...finiteHighs) : lastBar.high;
    const priorSwingLow = finiteLows.length > 0 ? Math.min(...finiteLows) : lastBar.low;
    const fam = findFamily(families, 'ciee.sweep_reclaim');
    const prob = fam ? getCieeProbabilityIfCalibrated(fam) : 0.59;

    const bullOvershootAtr = (priorSwingLow - lastBar.low) / atr;
    const bullReclaimAtr = (lastBar.close - priorSwingLow) / atr;
    const bearOvershootAtr = (lastBar.high - priorSwingHigh) / atr;
    const bearReclaimAtr = (priorSwingHigh - lastBar.close) / atr;

    if (
      bullOvershootAtr >= SWEEP_RECLAIM_DEFAULTS.minSweepOvershootAtr &&
      bullReclaimAtr >= SWEEP_RECLAIM_DEFAULTS.minReclaimBufferAtr
    ) {
      const Q = clamp(0.45 + bullOvershootAtr * 0.25 + bullReclaimAtr * 0.2, 0, 1);
      const L = clamp(0.5 + (rvol - 1) * 0.25, 0.25, 1);
      const C = orderBlocks.some((ob) => ob.direction === 'BULLISH' && ob.state !== 'EXHAUSTED_INVALIDATED') ? 0.85 : 0.55;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.45 : 0.85;
      const entry = lastBar.close;
      const stop = Math.min(lastBar.low - 0.15 * atr, entry - stopDist);
      const target = Number((entry + Math.abs(entry - stop) * 2.1).toFixed(decimals));
      const inputHash = sha256Hex(`sweep_reclaim:${params.symbol}:${lastIdx}:${lastBar.low}:${lastBar.close}`).slice(0, 16);

      detections.push({
        detectionId: `DET-SR-${lastIdx}`,
        detectorId: 'ciee.sweep_reclaim',
        familyId: fam?.familyId ?? 'CIEE.F01',
        familyCode: fam?.code ?? 'SWEEP_RECLAIM',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side: 'BUY',
        syncBarIndex: lastIdx,
        zoneLower: Number(lastBar.low.toFixed(decimals)),
        zoneUpper: Number(priorSwingLow.toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: Number(stop.toFixed(decimals)),
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: Number(C.toFixed(3)),
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.1,
        expectedLossR: 1.0,
        evidenceSummary: `Sell-side liquidity sweep ${bullOvershootAtr.toFixed(2)} ATR below ${lb}-bar swing low + ${bullReclaimAtr.toFixed(2)} ATR reclaim.`,
        inputHash,
      });
    } else if (
      bearOvershootAtr >= SWEEP_RECLAIM_DEFAULTS.minSweepOvershootAtr &&
      bearReclaimAtr >= SWEEP_RECLAIM_DEFAULTS.minReclaimBufferAtr
    ) {
      const Q = clamp(0.45 + bearOvershootAtr * 0.25 + bearReclaimAtr * 0.2, 0, 1);
      const L = clamp(0.5 + (rvol - 1) * 0.25, 0.25, 1);
      const C = orderBlocks.some((ob) => ob.direction === 'BEARISH' && ob.state !== 'EXHAUSTED_INVALIDATED') ? 0.85 : 0.55;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.45 : 0.85;
      const entry = lastBar.close;
      const stop = Math.max(lastBar.high + 0.15 * atr, entry + stopDist);
      const target = Number((entry - Math.abs(stop - entry) * 2.1).toFixed(decimals));
      const inputHash = sha256Hex(`sweep_reclaim:${params.symbol}:${lastIdx}:${lastBar.high}:${lastBar.close}`).slice(0, 16);

      detections.push({
        detectionId: `DET-SR-${lastIdx}`,
        detectorId: 'ciee.sweep_reclaim',
        familyId: fam?.familyId ?? 'CIEE.F01',
        familyCode: fam?.code ?? 'SWEEP_RECLAIM',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side: 'SELL',
        syncBarIndex: lastIdx,
        zoneLower: Number(priorSwingHigh.toFixed(decimals)),
        zoneUpper: Number(lastBar.high.toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: Number(stop.toFixed(decimals)),
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: Number(C.toFixed(3)),
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.1,
        expectedLossR: 1.0,
        evidenceSummary: `Buy-side liquidity sweep ${bearOvershootAtr.toFixed(2)} ATR above ${lb}-bar swing high + ${bearReclaimAtr.toFixed(2)} ATR reclaim.`,
        inputHash,
      });
    }
  }

  // 2. ciee.liquidity_sweep_fvg (FVG imbalance inside latest 3 closed bars)
  if (candles.length >= 4) {
    const c0 = candles[lastIdx - 2];
    const c2 = candles[lastIdx];
    const fam = findFamily(families, 'ciee.liquidity_sweep_fvg');
    const prob = fam ? getCieeProbabilityIfCalibrated(fam) : 0.61;
    const hasRecentBullSweep = detections.some((d) => d.detectorId === 'ciee.sweep_reclaim' && d.side === 'BUY');
    const hasRecentBearSweep = detections.some((d) => d.detectorId === 'ciee.sweep_reclaim' && d.side === 'SELL');

    if (c2.low > c0.high) {
      const gapAtr = (c2.low - c0.high) / atr;
      const Q = clamp(0.45 + gapAtr * 0.35 + (hasRecentBullSweep ? 0.2 : 0), 0, 1);
      const L = clamp(0.55 + (rvol - 1) * 0.2, 0.3, 1);
      const C = hasRecentBullSweep ? 0.92 : 0.62;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.5 : 0.85;
      const entry = c2.close;
      const stop = Number((entry - stopDist).toFixed(decimals));
      const target = Number((entry + stopDist * 2.0).toFixed(decimals));

      detections.push({
        detectionId: `DET-FVG-${lastIdx}`,
        detectorId: 'ciee.liquidity_sweep_fvg',
        familyId: fam?.familyId ?? 'CIEE.F03',
        familyCode: fam?.code ?? 'LIQUIDITY_SWEEP_FVG',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side: 'BUY',
        syncBarIndex: lastIdx,
        zoneLower: Number(c0.high.toFixed(decimals)),
        zoneUpper: Number(c2.low.toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: stop,
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: C,
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.0,
        expectedLossR: 1.0,
        evidenceSummary: `Bullish FVG [${c0.high.toFixed(decimals)}..${c2.low.toFixed(decimals)}] (${gapAtr.toFixed(2)} ATR)${hasRecentBullSweep ? ' + sweep confluence' : ''}.`,
        inputHash: sha256Hex(`fvg_bull:${params.symbol}:${lastIdx}:${c0.high}:${c2.low}`).slice(0, 16),
      });
    } else if (c2.high < c0.low) {
      const gapAtr = (c0.low - c2.high) / atr;
      const Q = clamp(0.45 + gapAtr * 0.35 + (hasRecentBearSweep ? 0.2 : 0), 0, 1);
      const L = clamp(0.55 + (rvol - 1) * 0.2, 0.3, 1);
      const C = hasRecentBearSweep ? 0.92 : 0.62;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.5 : 0.85;
      const entry = c2.close;
      const stop = Number((entry + stopDist).toFixed(decimals));
      const target = Number((entry - stopDist * 2.0).toFixed(decimals));

      detections.push({
        detectionId: `DET-FVG-${lastIdx}`,
        detectorId: 'ciee.liquidity_sweep_fvg',
        familyId: fam?.familyId ?? 'CIEE.F03',
        familyCode: fam?.code ?? 'LIQUIDITY_SWEEP_FVG',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side: 'SELL',
        syncBarIndex: lastIdx,
        zoneLower: Number(c2.high.toFixed(decimals)),
        zoneUpper: Number(c0.low.toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: stop,
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: C,
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.0,
        expectedLossR: 1.0,
        evidenceSummary: `Bearish FVG [${c2.high.toFixed(decimals)}..${c0.low.toFixed(decimals)}] (${gapAtr.toFixed(2)} ATR)${hasRecentBearSweep ? ' + sweep confluence' : ''}.`,
        inputHash: sha256Hex(`fvg_bear:${params.symbol}:${lastIdx}:${c2.high}:${c0.low}`).slice(0, 16),
      });
    }
  }

  // 3. ciee.order_block_displacement (active non-exhausted OB or converted breaker near price)
  {
    const fam = findFamily(families, 'ciee.order_block_displacement');
    const prob = fam ? getCieeProbabilityIfCalibrated(fam) : 0.58;
    const activeObs = orderBlocks.filter(
      (ob) =>
        ob.state === 'FRESH_UNMITIGATED' ||
        ob.state === 'PARTIALLY_MITIGATED' ||
        ob.state === 'BREAKER_CONVERTED'
    );
    const relevantOb = activeObs
      .filter((ob) => Math.abs(lastBar.close - ob.zoneMid) <= atr * 3.5)
      .sort((a, b) => b.qualityQ - a.qualityQ)[0];

    if (relevantOb) {
      const side: 'BUY' | 'SELL' = relevantOb.direction === 'BULLISH' ? 'BUY' : 'SELL';
      const Q = Math.max(0.45, relevantOb.qualityQ);
      const L = clamp(0.5 + (relevantOb.relativeVolume - 1.2) * 0.25, 0.35, 1);
      const C = relevantOb.fvgOverlap ? 0.85 : 0.6;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.48 : 0.86;
      const entry = lastBar.close;
      const stop =
        side === 'BUY'
          ? Number(Math.min(relevantOb.zoneLow - 0.1 * atr, entry - stopDist).toFixed(decimals))
          : Number(Math.max(relevantOb.zoneHigh + 0.1 * atr, entry + stopDist).toFixed(decimals));
      const risk = Math.abs(entry - stop);
      const target =
        side === 'BUY'
          ? Number((entry + risk * 2.0).toFixed(decimals))
          : Number((entry - risk * 2.0).toFixed(decimals));

      detections.push({
        detectionId: `DET-OB-${relevantOb.obId}`,
        detectorId: 'ciee.order_block_displacement',
        familyId: fam?.familyId ?? 'CIEE.F02',
        familyCode: fam?.code ?? 'ORDER_BLOCK_DISPLACEMENT',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side,
        syncBarIndex: relevantOb.lastUpdatedBarIndex,
        zoneLower: Number(relevantOb.zoneLow.toFixed(decimals)),
        zoneUpper: Number(relevantOb.zoneHigh.toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: stop,
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: C,
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.0,
        expectedLossR: 1.0,
        evidenceSummary: `${relevantOb.state} ${relevantOb.direction} OB (${relevantOb.displacementAtrMultiple}x ATR, Q=${relevantOb.qualityQ.toFixed(2)}).`,
        inputHash: relevantOb.inputHash,
      });
    }
  }

  // 4. ciee.breakout_reversal_measured_move
  {
    const fam = findFamily(families, 'ciee.breakout_reversal_measured_move');
    const prob = fam ? getCieeProbabilityIfCalibrated(fam) : 0.59;
    const rangeBars = candles.slice(Math.max(0, lastIdx - 12), lastIdx - 1);
    if (rangeBars.length >= 4) {
      const rangeHigh = Math.max(...rangeBars.map((c) => c.high));
      const rangeLow = Math.min(...rangeBars.map((c) => c.low));
      const rangeHeight = Math.max(atr, rangeHigh - rangeLow);

      const failedUpperBreakout = prevBar.high > rangeHigh && lastBar.close < rangeHigh && lastBar.close < lastBar.open;
      const failedLowerBreakout = prevBar.low < rangeLow && lastBar.close > rangeLow && lastBar.close > lastBar.open;
      const strongBreakoutUp = lastBar.close > rangeHigh + 0.25 * atr && (lastBar.close - lastBar.open) > 0.8 * atr;
      const strongBreakoutDown = lastBar.close < rangeLow - 0.25 * atr && (lastBar.open - lastBar.close) > 0.8 * atr;

      let side: 'BUY' | 'SELL' | null = null;
      let summary = '';
      if (failedUpperBreakout || strongBreakoutDown) {
        side = 'SELL';
        summary = failedUpperBreakout
          ? `Failed breakout above ${rangeHigh.toFixed(decimals)} targeting measured range reversion.`
          : `Impulse breakdown below ${rangeLow.toFixed(decimals)} targeting measured move expansion.`;
      } else if (failedLowerBreakout || strongBreakoutUp) {
        side = 'BUY';
        summary = failedLowerBreakout
          ? `Failed breakdown below ${rangeLow.toFixed(decimals)} targeting measured range reversion.`
          : `Impulse breakout above ${rangeHigh.toFixed(decimals)} targeting measured move expansion.`;
      }

      if (side) {
        const Q = clamp(0.5 + er * 0.35, 0.35, 0.95);
        const L = clamp(0.48 + (rvol - 1) * 0.22, 0.3, 0.95);
        const C = 0.65;
        const R = params.volBucket === 'V2_NORMAL_VOL' ? 0.88 : params.volBucket === 'V1_LOW_VOL' ? 0.72 : 0.48;
        const entry = lastBar.close;
        const stop =
          side === 'BUY'
            ? Number((entry - stopDist).toFixed(decimals))
            : Number((entry + stopDist).toFixed(decimals));
        const mmTarget =
          side === 'BUY'
            ? Number((entry + Math.max(stopDist * 1.8, rangeHeight * 0.65)).toFixed(decimals))
            : Number((entry - Math.max(stopDist * 1.8, rangeHeight * 0.65)).toFixed(decimals));

        detections.push({
          detectionId: `DET-MM-${lastIdx}`,
          detectorId: 'ciee.breakout_reversal_measured_move',
          familyId: fam?.familyId ?? 'CIEE.F06',
          familyCode: fam?.code ?? 'BREAKOUT_REVERSAL_MEASURED_MOVE',
          symbol: params.symbol,
          timeframe: params.timeframe,
          side,
          syncBarIndex: lastIdx,
          zoneLower: Number((entry - 0.35 * atr).toFixed(decimals)),
          zoneUpper: Number((entry + 0.35 * atr).toFixed(decimals)),
          entryPrice: Number(entry.toFixed(decimals)),
          stopPrice: stop,
          targetPrice: mmTarget,
          qualityQ: Number(Q.toFixed(3)),
          liquidityScoreL: Number(L.toFixed(3)),
          confluenceScoreC: C,
          regimeAlignmentR: R,
          priorityScore: buildScore(Q, L, C, R),
          calibratedProbability: prob,
          expectedGainR: 1.9,
          expectedLossR: 1.0,
          evidenceSummary: summary,
          inputHash: sha256Hex(`mm:${params.symbol}:${lastIdx}:${entry}:${side}`).slice(0, 16),
        });
      }
    }
  }

  // 5. strat.cross_asset_tsmom_vrp
  {
    const fam = findFamily(families, 'strat.cross_asset_tsmom_vrp');
    const prob = fam ? getCieeProbabilityIfCalibrated(fam) : 0.6;
    const lookbackIdx = Math.max(0, lastIdx - 10);
    const tsMomRet =
      candles[lookbackIdx].close > 0
        ? (lastBar.close - candles[lookbackIdx].close) / candles[lookbackIdx].close
        : 0;
    const vrpBps = params.vrpBps ?? 110;
    if (Math.abs(tsMomRet) >= 0.0025 && er >= 0.28) {
      const side: 'BUY' | 'SELL' = tsMomRet >= 0 ? 'BUY' : 'SELL';
      const Q = clamp(0.45 + er * 0.45, 0.35, 0.95);
      const L = clamp(0.52 + (vrpBps > 0 ? 0.2 : 0), 0.3, 0.92);
      const C = 0.68;
      const R = params.volBucket === 'V3_SHOCK_VOL' ? 0.42 : 0.88;
      const entry = lastBar.close;
      const stop =
        side === 'BUY'
          ? Number((entry - stopDist).toFixed(decimals))
          : Number((entry + stopDist).toFixed(decimals));
      const target =
        side === 'BUY'
          ? Number((entry + stopDist * 2.2).toFixed(decimals))
          : Number((entry - stopDist * 2.2).toFixed(decimals));

      detections.push({
        detectionId: `DET-TSMOM-${lastIdx}`,
        detectorId: 'strat.cross_asset_tsmom_vrp',
        familyId: fam?.familyId ?? 'CIEE.F11',
        familyCode: fam?.code ?? 'CROSS_ASSET_TSMOM_VRP',
        symbol: params.symbol,
        timeframe: params.timeframe,
        side,
        syncBarIndex: lastIdx,
        zoneLower: Number((entry - 0.25 * atr).toFixed(decimals)),
        zoneUpper: Number((entry + 0.25 * atr).toFixed(decimals)),
        entryPrice: Number(entry.toFixed(decimals)),
        stopPrice: stop,
        targetPrice: target,
        qualityQ: Number(Q.toFixed(3)),
        liquidityScoreL: Number(L.toFixed(3)),
        confluenceScoreC: C,
        regimeAlignmentR: R,
        priorityScore: buildScore(Q, L, C, R),
        calibratedProbability: prob,
        expectedGainR: 2.2,
        expectedLossR: 1.0,
        evidenceSummary: `10-bar TSMOM ${(tsMomRet * 100).toFixed(2)}% (Kaufman ER=${er.toFixed(2)}, VRP=${vrpBps} bps).`,
        inputHash: sha256Hex(`tsmom:${params.symbol}:${lastIdx}:${tsMomRet.toFixed(5)}:${er}`).slice(0, 16),
      });
    }
  }

  return detections.sort((a, b) => b.priorityScore - a.priorityScore);
}
