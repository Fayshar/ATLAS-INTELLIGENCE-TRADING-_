// Pure Domain Layer — Spec V1 §04.5 Correlation De-Duplication, Tiered HTF Bias Matrix & CIEEDossier Builder

import type { Candle } from '../../types/atlas.ts';
import { sha256Hex } from '../auditChain.ts';
import { clamp, type HmmVolRegimeBucket } from '../quantAnalytics.ts';
import { CIEE_CONCEPT_FAMILIES, type CieeConceptFamilySpec } from './families.ts';
import { detectOrderBlocksCausal, type OrderBlockFsmState, type OrderBlockZoneRecord } from './orderBlockFsm.ts';
import { runFivePriorityDetectors, type CieeConceptDetection } from './detectors.ts';

export type ConflictResolutionStatus =
  | 'SELECTED_PRIMARY'
  | 'SELECTED_CONFLUENT'
  | 'SELECTED_CONFLICT_OVERRIDE'
  | 'SUPPRESSED_CONFLICT'
  | 'DEDUPLICATED_OVERLAP';

export interface DedupResolvedDetection {
  detection: CieeConceptDetection;
  resolutionStatus: ConflictResolutionStatus;
  sizeMultiplier: number;
  reason: string;
}

export interface HtfBiasAssessment {
  htfTimeframe: '4H' | '1D';
  htfTrendSide: 'BULLISH' | 'BEARISH' | 'NEUTRAL_RANGE';
  htfOrderBlockState: OrderBlockFsmState | 'NONE';
  priceInHtfZone: boolean;
  midRange: boolean;
  htfMultiplier: number;
  rationale: string;
}

export interface CIEEDossier {
  dossierId: string;
  symbol: string;
  timeframe: string;
  asOfTimestampIso: string;
  volBucket: HmmVolRegimeBucket;
  familiesTrackedCount: number;
  orderBlocks: OrderBlockZoneRecord[];
  rawDetections: CieeConceptDetection[];
  resolvedDetections: DedupResolvedDetection[];
  primarySignal: DedupResolvedDetection | null;
  htfBias: HtfBiasAssessment;
  effectiveSizeMultiplier: number;
  inputHash: string;
}

export type CieeDossier = CIEEDossier;

export const DEDUP_PARAMS = {
  syncWindowBars: 2,
  minZoneOverlapRatio: 0.50,
  overrideLeadThreshold: 0.20,
} as const;

function computeZoneOverlapRatio(a: CieeConceptDetection, b: CieeConceptDetection): number {
  const minA = Math.min(a.zoneLower, a.zoneUpper);
  const maxA = Math.max(a.zoneLower, a.zoneUpper);
  const minB = Math.min(b.zoneLower, b.zoneUpper);
  const maxB = Math.max(b.zoneLower, b.zoneUpper);
  const inter = Math.max(0, Math.min(maxA, maxB) - Math.max(minA, minB));
  const minSpan = Math.max(1e-9, Math.min(maxA - minA, maxB - minB));
  return inter / minSpan;
}

/**
 * §04.5 Correlation De-Duplication & Directional Conflict Resolution.
 */
export function deduplicateAndResolveConflicts(
  detections: CieeConceptDetection[],
  volBucket: HmmVolRegimeBucket,
  options?: { syncWindowBars?: number; minZoneOverlapRatio?: number }
): DedupResolvedDetection[] {
  if (detections.length === 0) return [];
  const syncWindow = options?.syncWindowBars ?? DEDUP_PARAMS.syncWindowBars;
  const minOverlap = options?.minZoneOverlapRatio ?? DEDUP_PARAMS.minZoneOverlapRatio;

  const sorted = [...detections].sort((a, b) => b.priorityScore - a.priorityScore);
  const top = sorted[0];
  const opposingTop = sorted.find((d) => d.side !== top.side);
  const hasConflict = Boolean(opposingTop);
  const scoreLead = opposingTop ? top.priorityScore - opposingTop.priorityScore : 1;

  const resolved: DedupResolvedDetection[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const det = sorted[i];
    if (det.side !== top.side) {
      resolved.push({
        detection: det,
        resolutionStatus: 'SUPPRESSED_CONFLICT',
        sizeMultiplier: 0,
        reason: `Suppressed conflicting ${det.side} (${det.detectorId}, P=${det.priorityScore}) against higher-priority ${top.side} (${top.detectorId}, P=${top.priorityScore}).`,
      });
      continue;
    }

    if (i === 0) {
      if (hasConflict) {
        if (volBucket === 'V3_SHOCK_VOL' || scoreLead < DEDUP_PARAMS.overrideLeadThreshold) {
          resolved.push({
            detection: det,
            resolutionStatus: 'SUPPRESSED_CONFLICT',
            sizeMultiplier: 0,
            reason:
              volBucket === 'V3_SHOCK_VOL'
                ? 'Directional conflict suppressed unconditionally during V3_SHOCK_VOL.'
                : `Directional conflict suppressed: priority lead ${scoreLead.toFixed(3)} < ${DEDUP_PARAMS.overrideLeadThreshold}.`,
          });
        } else {
          resolved.push({
            detection: det,
            resolutionStatus: 'SELECTED_CONFLICT_OVERRIDE',
            sizeMultiplier: 0.50,
            reason: `Selected over opposing conflict with 0.50x size cap (lead=${scoreLead.toFixed(3)} >= 0.20 in ${volBucket}).`,
          });
        }
        continue;
      }

      // Check same-side confluence within syncWindowBars & zone overlap >= 0.50 (or complementary detector confluence)
      const confluentMate = sorted.find(
        (other, j) =>
          j !== 0 &&
          other.side === det.side &&
          Math.abs(other.syncBarIndex - det.syncBarIndex) <= syncWindow &&
          (computeZoneOverlapRatio(det, other) >= minOverlap ||
            det.detectorId !== other.detectorId)
      );

      if (confluentMate) {
        resolved.push({
          detection: det,
          resolutionStatus: 'SELECTED_CONFLUENT',
          sizeMultiplier: 1.25,
          reason: `Confluent with ${confluentMate.detectorId} within ${syncWindow} bars (1.25x boost).`,
        });
      } else {
        resolved.push({
          detection: det,
          resolutionStatus: 'SELECTED_PRIMARY',
          sizeMultiplier: 1.0,
          reason: `Primary selected detection (${det.detectorId}, P=${det.priorityScore}).`,
        });
      }
      continue;
    }

    const overlapsTop =
      Math.abs(det.syncBarIndex - top.syncBarIndex) <= syncWindow &&
      computeZoneOverlapRatio(det, top) >= minOverlap;

    resolved.push({
      detection: det,
      resolutionStatus: 'DEDUPLICATED_OVERLAP',
      sizeMultiplier: 0,
      reason: overlapsTop
        ? `Collapsed overlapping same-side zone with ${top.detectorId} (confluent boost applied to primary).`
        : `Merged as supporting same-side signal under primary ${top.detectorId}.`,
    });
  }

  return resolved;
}

/**
 * §04.5 Tiered HTF (4H/1D) Bias Matrix.
 */
export function evaluateTieredHtfBias(params: {
  signalSide: 'BUY' | 'SELL' | null;
  htfTimeframe?: '4H' | '1D';
  htfTrendSide: 'BULLISH' | 'BEARISH' | 'NEUTRAL_RANGE';
  htfOrderBlockState: OrderBlockFsmState | 'NONE';
  priceInHtfZone: boolean;
  midRange?: boolean;
  confluent?: boolean;
  volBucket: HmmVolRegimeBucket;
}): HtfBiasAssessment {
  const tf = params.htfTimeframe ?? '4H';
  if (!params.signalSide) {
    return {
      htfTimeframe: tf,
      htfTrendSide: params.htfTrendSide,
      htfOrderBlockState: params.htfOrderBlockState,
      priceInHtfZone: params.priceInHtfZone,
      midRange: Boolean(params.midRange),
      htfMultiplier: 0,
      rationale: 'No active primary signal; HTF multiplier 0.00x.',
    };
  }

  if (params.htfTrendSide === 'NEUTRAL_RANGE') {
    const mult = params.midRange ? 0.65 : 0.85;
    return {
      htfTimeframe: tf,
      htfTrendSide: 'NEUTRAL_RANGE',
      htfOrderBlockState: params.htfOrderBlockState,
      priceInHtfZone: params.priceInHtfZone,
      midRange: Boolean(params.midRange),
      htfMultiplier: mult,
      rationale: params.midRange
        ? `${tf} neutral mid-range posture applies 0.65x sizing multiplier.`
        : `${tf} neutral range edge applies 0.85x sizing multiplier.`,
    };
  }

  const aligned =
    (params.signalSide === 'BUY' && params.htfTrendSide === 'BULLISH') ||
    (params.signalSide === 'SELL' && params.htfTrendSide === 'BEARISH');

  if (aligned) {
    if (params.htfOrderBlockState === 'FRESH_UNMITIGATED') {
      const mult = params.confluent ? 1.25 : 1.0;
      return {
        htfTimeframe: tf,
        htfTrendSide: params.htfTrendSide,
        htfOrderBlockState: params.htfOrderBlockState,
        priceInHtfZone: params.priceInHtfZone,
        midRange: false,
        htfMultiplier: mult,
        rationale: params.confluent
          ? `HTF-aligned FRESH_UNMITIGATED + confluence -> 1.25x.`
          : `HTF-aligned FRESH_UNMITIGATED -> 1.00x.`,
      };
    }
    if (params.htfOrderBlockState === 'BREAKER_CONVERTED') {
      return {
        htfTimeframe: tf,
        htfTrendSide: params.htfTrendSide,
        htfOrderBlockState: params.htfOrderBlockState,
        priceInHtfZone: params.priceInHtfZone,
        midRange: false,
        htfMultiplier: 1.0,
        rationale: `HTF-aligned BREAKER_CONVERTED -> 1.00x.`,
      };
    }
    if (params.htfOrderBlockState === 'PARTIALLY_MITIGATED') {
      return {
        htfTimeframe: tf,
        htfTrendSide: params.htfTrendSide,
        htfOrderBlockState: params.htfOrderBlockState,
        priceInHtfZone: params.priceInHtfZone,
        midRange: false,
        htfMultiplier: 0.85,
        rationale: `HTF-aligned PARTIALLY_MITIGATED -> 0.85x.`,
      };
    }
    return {
      htfTimeframe: tf,
      htfTrendSide: params.htfTrendSide,
      htfOrderBlockState: params.htfOrderBlockState,
      priceInHtfZone: params.priceInHtfZone,
      midRange: false,
      htfMultiplier: params.confluent ? 1.15 : 1.0,
      rationale: `HTF trend aligned (${params.htfTrendSide}) -> ${params.confluent ? '1.15x' : '1.00x'}.`,
    };
  }

  // Counter-HTF posture
  if (
    params.priceInHtfZone &&
    params.htfOrderBlockState === 'FRESH_UNMITIGATED' &&
    params.volBucket !== 'V3_SHOCK_VOL'
  ) {
    return {
      htfTimeframe: tf,
      htfTrendSide: params.htfTrendSide,
      htfOrderBlockState: params.htfOrderBlockState,
      priceInHtfZone: true,
      midRange: false,
      htfMultiplier: 0.35,
      rationale: `Counter-HTF inside FRESH_UNMITIGATED ${tf} zone outside V3_SHOCK_VOL -> 0.35x cap.`,
    };
  }

  return {
    htfTimeframe: tf,
    htfTrendSide: params.htfTrendSide,
    htfOrderBlockState: params.htfOrderBlockState,
    priceInHtfZone: params.priceInHtfZone,
    midRange: false,
    htfMultiplier: 0.0,
    rationale: `Counter-HTF trade blocked (0.00x) vs ${params.htfTrendSide} ${tf} structure.`,
  };
}

/**
 * Full CIEE Dossier assembly combining causal OB FSM, 5 priority detectors, conflict dedup, and HTF bias matrix.
 */
export function buildCieeDossier(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  volBucket: HmmVolRegimeBucket;
  htfTrendSide?: 'BULLISH' | 'BEARISH' | 'NEUTRAL_RANGE';
  vrpBps?: number;
  decimals?: number;
  families?: CieeConceptFamilySpec[];
  asOfTimestampIso?: string;
}): CIEEDossier {
  const families = params.families ?? CIEE_CONCEPT_FAMILIES;
  const orderBlocks = detectOrderBlocksCausal(params.candles, params.symbol, params.timeframe);
  const rawDetections = runFivePriorityDetectors({
    candles: params.candles,
    symbol: params.symbol,
    timeframe: params.timeframe,
    volBucket: params.volBucket,
    families,
    orderBlocks,
    vrpBps: params.vrpBps,
    decimals: params.decimals,
  });

  const resolvedDetections = deduplicateAndResolveConflicts(rawDetections, params.volBucket);
  const primarySignal =
    resolvedDetections.find(
      (r) =>
        r.resolutionStatus === 'SELECTED_PRIMARY' ||
        r.resolutionStatus === 'SELECTED_CONFLUENT' ||
        r.resolutionStatus === 'SELECTED_CONFLICT_OVERRIDE'
    ) ?? null;

  const htfTrend =
    params.htfTrendSide ??
    (params.candles.length >= 12
      ? params.candles[params.candles.length - 1].close > params.candles[0].close * 1.003
        ? 'BULLISH'
        : params.candles[params.candles.length - 1].close < params.candles[0].close * 0.997
        ? 'BEARISH'
        : 'NEUTRAL_RANGE'
      : 'NEUTRAL_RANGE');

  const bestOb = orderBlocks.find((o) => o.state !== 'EXHAUSTED_INVALIDATED');
  const lastPx = params.candles[params.candles.length - 1]?.close ?? 0;
  const priceInHtfZone = Boolean(
    bestOb && lastPx >= bestOb.zoneLow && lastPx <= bestOb.zoneHigh
  );

  const htfBias = evaluateTieredHtfBias({
    signalSide: primarySignal?.detection.side ?? null,
    htfTimeframe: '4H',
    htfTrendSide: htfTrend,
    htfOrderBlockState: bestOb?.state ?? 'NONE',
    priceInHtfZone,
    confluent: primarySignal?.resolutionStatus === 'SELECTED_CONFLUENT',
    volBucket: params.volBucket,
  });

  const effectiveSizeMultiplier = primarySignal
    ? Number(clamp(primarySignal.sizeMultiplier * htfBias.htfMultiplier, 0, 1.5).toFixed(3))
    : 0;

  const asOfTimestampIso = params.asOfTimestampIso ?? new Date().toISOString();
  const inputHash = sha256Hex(
    `${params.symbol}:${params.timeframe}:${params.candles.length}:${lastPx}:${primarySignal?.detection.inputHash ?? 'NONE'}:${effectiveSizeMultiplier}`
  ).slice(0, 20);

  return {
    dossierId: `CIEE-${params.symbol.replace(/[^A-Z0-9]/gi, '')}-${inputHash.slice(0, 8).toUpperCase()}`,
    symbol: params.symbol,
    timeframe: params.timeframe,
    asOfTimestampIso,
    volBucket: params.volBucket,
    familiesTrackedCount: families.length,
    orderBlocks: orderBlocks.slice(-8),
    rawDetections,
    resolvedDetections,
    primarySignal,
    htfBias,
    effectiveSizeMultiplier,
    inputHash,
  };
}
