// Pure Domain Layer — Economic Surprise PIT Engine & Event-Risk Window Evaluation (FAD-001 / PR-6 + PR-7 + RG-04)
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import type { FundamentalEventRiskWindowV1 } from './contracts.ts';
import { inferEconomicCategory } from './economicCalendar.ts';
import type { StoredFundamentalObservation } from './fundamentalNormalization.ts';
import type { ConfiguredMacroEvent } from './mccTelemetry.ts';
import { resolveCanonicalAssetSymbol } from './riskInvariants.ts';

export interface ConsensusSnapshotV1 {
  schemaVersion: '1.0';
  consensusId: string;
  seriesId: string;
  instrumentId: string;
  canonicalSymbol: string;
  consensusValue: number;
  unit: string;
  consensusCapturedAtIso: string;
  sourceId: string;
  upstreamOriginId: string;
}

export interface EconomicSurpriseEvaluation {
  surpriseId: string;
  observationId: string;
  consensusId: string;
  status: 'VALID_SURPRISE' | 'QUARANTINED_POST_HOC_LEAK' | 'NON_NUMERIC_OR_INVALID';
  actualValue: number | null;
  consensusValue: number;
  surpriseDelta: number | null;
  surpriseZScore: number | null;
  surpriseDirection: 'BEAT' | 'MISS' | 'INLINE' | 'QUARANTINED';
  reason: string;
}

/**
 * Computes Point-in-Time economic surprise strictly enforcing
 * `consensusSnapshot.consensusCapturedAtIso < actualObs.publishedAtIso`.
 * Rejects/quarantines post-hoc leaked consensus prints (FA-05 / FA-17 / FA-19 / PR-6).
 */
export function computeEconomicSurprise(params: {
  actualObs: StoredFundamentalObservation;
  consensusSnapshot: ConsensusSnapshotV1;
  historicalStdDev?: number;
}): EconomicSurpriseEvaluation {
  const { actualObs, consensusSnapshot } = params;
  const consensusMs = Date.parse(consensusSnapshot.consensusCapturedAtIso);
  const pubMs = Date.parse(actualObs.publishedAtIso);
  const surpriseId = `SURP-${sha256Hex(
    `${actualObs.observationId}|${consensusSnapshot.consensusId}`
  )
    .slice(0, 10)
    .toUpperCase()}`;

  if (
    !Number.isFinite(consensusMs) ||
    !Number.isFinite(pubMs) ||
    typeof actualObs.normalizedValue !== 'number' ||
    !Number.isFinite(actualObs.normalizedValue) ||
    !Number.isFinite(consensusSnapshot.consensusValue)
  ) {
    return {
      surpriseId,
      observationId: actualObs.observationId,
      consensusId: consensusSnapshot.consensusId,
      status: 'NON_NUMERIC_OR_INVALID',
      actualValue:
        typeof actualObs.normalizedValue === 'number' ? actualObs.normalizedValue : null,
      consensusValue: consensusSnapshot.consensusValue,
      surpriseDelta: null,
      surpriseZScore: null,
      surpriseDirection: 'QUARANTINED',
      reason: 'Non-numeric value or malformed release/consensus timestamp.',
    };
  }

  if (consensusMs >= pubMs) {
    return {
      surpriseId,
      observationId: actualObs.observationId,
      consensusId: consensusSnapshot.consensusId,
      status: 'QUARANTINED_POST_HOC_LEAK',
      actualValue: actualObs.normalizedValue,
      consensusValue: consensusSnapshot.consensusValue,
      surpriseDelta: null,
      surpriseZScore: null,
      surpriseDirection: 'QUARANTINED',
      reason: `PIT violation: consensusCapturedAt (${consensusSnapshot.consensusCapturedAtIso}) >= publishedAt (${actualObs.publishedAtIso}).`,
    };
  }

  const delta = Number(
    (actualObs.normalizedValue - consensusSnapshot.consensusValue).toFixed(6)
  );
  const scale =
    typeof params.historicalStdDev === 'number' &&
    Number.isFinite(params.historicalStdDev) &&
    params.historicalStdDev > 1e-9
      ? params.historicalStdDev
      : Math.max(1e-4, Math.abs(consensusSnapshot.consensusValue) * 0.05);
  const zScore = Number((delta / scale).toFixed(4));
  const surpriseDirection: 'BEAT' | 'MISS' | 'INLINE' =
    Math.abs(zScore) < 0.15 ? 'INLINE' : delta > 0 ? 'BEAT' : 'MISS';

  return {
    surpriseId,
    observationId: actualObs.observationId,
    consensusId: consensusSnapshot.consensusId,
    status: 'VALID_SURPRISE',
    actualValue: actualObs.normalizedValue,
    consensusValue: consensusSnapshot.consensusValue,
    surpriseDelta: delta,
    surpriseZScore: zScore,
    surpriseDirection,
    reason: `Verified PIT surprise delta=${delta} (Z=${zScore}σ, captured before publication).`,
  };
}

export function inferAffectedInstrumentsForMacroEvent(
  currency: string,
  title: string
): string[] {
  const c = currency.toUpperCase();
  const t = title.toUpperCase();
  const targets = new Set<string>();

  if (c === 'USD' || t.includes('FOMC') || t.includes('US ') || t.includes('CPI') || t.includes('NFP')) {
    targets.add('EUR/USD');
    targets.add('USD/JPY');
    targets.add('GOLD');
    targets.add('BTC/USD');
    targets.add('SPY');
    targets.add('NVDA');
    targets.add('FED-RATE-CUT');
  }
  if (c === 'EUR' || t.includes('ECB')) {
    targets.add('EUR/USD');
  }
  if (c === 'JPY' || t.includes('BOJ')) {
    targets.add('USD/JPY');
  }
  if (c === 'UGX' || t.includes('BOU') || t.includes('UGANDA')) {
    targets.add('USD/UGX');
  }
  if (t.includes('EIA') || t.includes('CRUDE') || t.includes('OPEC')) {
    targets.add('CRUDE-WTI');
  }
  if (t.includes('GOLD') || t.includes('XAU')) {
    targets.add('GOLD');
  }
  if (t.includes('NVDA') || t.includes('EARNINGS')) {
    targets.add('NVDA');
    targets.add('SPY');
  }

  return Array.from(targets);
}

/**
 * Converts a configured macro event into a canonical `FundamentalEventRiskWindowV1`
 * with explicit PRE_EVENT, ACTIVE_WINDOW, and POST_EVENT bounds (RG-04 / PR-7).
 */
export function buildEventRiskWindowFromMacroEvent(
  ev: ConfiguredMacroEvent,
  options?: { preWindowLeadMin?: number; postWindowBufferMin?: number; clusterId?: string }
): FundamentalEventRiskWindowV1 {
  const schedMs = Date.parse(ev.scheduledAtUtc);
  const safeSchedMs = Number.isFinite(schedMs) ? schedMs : Date.now();
  const leadExtraMs = Math.max(15, options?.preWindowLeadMin ?? 45) * 60_000;
  const beforeMs = Math.max(1, ev.blackoutMinutesBefore) * 60_000;
  const afterMs = Math.max(1, ev.blackoutMinutesAfter) * 60_000;
  const postBufferMs = Math.max(10, options?.postWindowBufferMin ?? 30) * 60_000;

  return {
    schemaVersion: '1.0',
    eventId: ev.eventId,
    eventPath: 'SCHEDULED',
    category: inferEconomicCategory(ev.title, ev.currency),
    title: ev.title,
    importance: ev.impact,
    affectedInstrumentIds: inferAffectedInstrumentsForMacroEvent(ev.currency, ev.title),
    preEventStartIso: new Date(safeSchedMs - beforeMs - leadExtraMs).toISOString(),
    activeStartIso: new Date(safeSchedMs - beforeMs).toISOString(),
    activeEndIso: new Date(safeSchedMs + afterMs).toISOString(),
    postEventEndIso: new Date(safeSchedMs + afterMs + postBufferMs).toISOString(),
    status: 'SCHEDULED',
    clusterId: options?.clusterId,
    sourceObservationIds: [],
  };
}

export type EventRiskPhase = 'ACTIVE_WINDOW' | 'PRE_EVENT' | 'POST_EVENT' | 'CLEAR';

export interface EventRiskWindowEvaluation {
  phase: EventRiskPhase;
  matchedWindows: Array<{
    window: FundamentalEventRiskWindowV1;
    phase: Exclude<EventRiskPhase, 'CLEAR'>;
  }>;
  activeWindows: FundamentalEventRiskWindowV1[];
  preEventWindows: FundamentalEventRiskWindowV1[];
  postEventWindows: FundamentalEventRiskWindowV1[];
  clusterEscalated: boolean;
  clusterIds: string[];
  blockNewRiskIncreasingEntries: boolean;
  maxNotionalScalar: number;
  reasons: string[];
}

function doesWindowAffectSymbol(
  win: FundamentalEventRiskWindowV1,
  canonicalSymbol: string,
  assetClass?: string
): boolean {
  if (win.affectedInstrumentIds.length === 0 || win.affectedInstrumentIds.includes('ALL')) {
    return true;
  }
  const upperTarget = canonicalSymbol.toUpperCase();
  if (
    win.affectedInstrumentIds.some(
      (id) =>
        id.toUpperCase() === upperTarget ||
        resolveCanonicalAssetSymbol(id).toUpperCase() === upperTarget
    )
  ) {
    return true;
  }
  if (assetClass && win.affectedInstrumentIds.some((id) => id.toUpperCase() === assetClass.toUpperCase())) {
    return true;
  }
  return false;
}

export function evaluateEventRiskWindows(params: {
  windows: readonly FundamentalEventRiskWindowV1[];
  symbol: string;
  assetClass?: string;
  nowIso: string;
}): EventRiskWindowEvaluation {
  const nowMs = Date.parse(params.nowIso);
  const canonicalSym = resolveCanonicalAssetSymbol(params.symbol);
  const matched: EventRiskWindowEvaluation['matchedWindows'] = [];
  const activeWindows: FundamentalEventRiskWindowV1[] = [];
  const preEventWindows: FundamentalEventRiskWindowV1[] = [];
  const postEventWindows: FundamentalEventRiskWindowV1[] = [];

  if (!Number.isFinite(nowMs)) {
    return {
      phase: 'CLEAR',
      matchedWindows: [],
      activeWindows: [],
      preEventWindows: [],
      postEventWindows: [],
      clusterEscalated: false,
      clusterIds: [],
      blockNewRiskIncreasingEntries: false,
      maxNotionalScalar: 1,
      reasons: ['Invalid evaluation clock timestamp; defaulting event risk to non-blocking'],
    };
  }

  for (const win of params.windows) {
    if (win.status === 'CANCELED' || win.status === 'RESOLVED') continue;
    if (!doesWindowAffectSymbol(win, canonicalSym, params.assetClass)) continue;

    const preMs = Date.parse(win.preEventStartIso);
    const actStartMs = Date.parse(win.activeStartIso);
    const actEndMs = Date.parse(win.activeEndIso);
    const postEndMs = Date.parse(win.postEventEndIso);

    if (
      win.status === 'ACTIVE' ||
      (Number.isFinite(actStartMs) && Number.isFinite(actEndMs) && nowMs >= actStartMs && nowMs <= actEndMs)
    ) {
      activeWindows.push(win);
      matched.push({ window: win, phase: 'ACTIVE_WINDOW' });
    } else if (
      Number.isFinite(preMs) &&
      Number.isFinite(actStartMs) &&
      nowMs >= preMs &&
      nowMs < actStartMs
    ) {
      preEventWindows.push(win);
      matched.push({ window: win, phase: 'PRE_EVENT' });
    } else if (
      Number.isFinite(actEndMs) &&
      Number.isFinite(postEndMs) &&
      nowMs > actEndMs &&
      nowMs <= postEndMs
    ) {
      postEventWindows.push(win);
      matched.push({ window: win, phase: 'POST_EVENT' });
    }
  }

  const clusterIds = Array.from(
    new Set(
      matched
        .map((m) => m.window.clusterId)
        .filter((id): id is string => Boolean(id && id.trim()))
    )
  );
  const clusterEscalated = matched.length >= 2 || clusterIds.length > 0;

  let phase: EventRiskPhase = 'CLEAR';
  if (activeWindows.length > 0) {
    phase = 'ACTIVE_WINDOW';
  } else if (preEventWindows.length > 0) {
    phase = 'PRE_EVENT';
  } else if (postEventWindows.length > 0) {
    phase = 'POST_EVENT';
  }

  // HIGH/UNSCHEDULED active events block new risk-increasing entries cleanly; MEDIUM/LOW tighten unless clustered.
  const highOrUnscheduledActive = activeWindows.some(
    (w) => w.importance === 'HIGH' || w.eventPath === 'UNSCHEDULED' || clusterEscalated
  );
  const blockNewRiskIncreasingEntries =
    activeWindows.length > 0 && (highOrUnscheduledActive || activeWindows.length >= 1);

  let maxNotionalScalar = 1;
  if (blockNewRiskIncreasingEntries) {
    maxNotionalScalar = 0;
  } else if (phase === 'PRE_EVENT') {
    maxNotionalScalar = clusterEscalated ? 0.25 : 0.5;
  } else if (phase === 'POST_EVENT') {
    maxNotionalScalar = clusterEscalated ? 0.35 : 0.65;
  }

  const reasons: string[] = [];
  if (phase === 'ACTIVE_WINDOW') {
    reasons.push(
      `RG-04 ACTIVE_WINDOW: ${activeWindows.map((w) => `${w.title} (${w.importance})`).join(', ')}${
        clusterEscalated ? ' [CLUSTER ESCALATED]' : ''
      }`
    );
  } else if (phase === 'PRE_EVENT') {
    reasons.push(
      `RG-04 PRE_EVENT throttle (${Math.round(maxNotionalScalar * 100)}% notional cap): ${preEventWindows
        .map((w) => w.title)
        .join(', ')}${clusterEscalated ? ' [CLUSTER ESCALATED]' : ''}`
    );
  } else if (phase === 'POST_EVENT') {
    reasons.push(
      `RG-04 POST_EVENT stabilization throttle (${Math.round(maxNotionalScalar * 100)}% notional cap): ${postEventWindows
        .map((w) => w.title)
        .join(', ')}`
    );
  } else {
    reasons.push('RG-04 event risk windows clear');
  }

  return {
    phase,
    matchedWindows: matched,
    activeWindows,
    preEventWindows,
    postEventWindows,
    clusterEscalated,
    clusterIds,
    blockNewRiskIncreasingEntries,
    maxNotionalScalar,
    reasons,
  };
}
