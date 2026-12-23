// Pure Domain Layer — Shared Market Structure Memory (MSM)
// Harmonizes Doc 1 (XMIE-02) & Doc 2 (Section 5: Shared Market Structure Memory).
// Strictly Zero I/O, Zero process.env, Zero Node/React/Express imports.
//
// Core Safeguards:
//   - Strict point-in-time retrieval (availableAtIso <= asOfTimestampIso) — zero look-ahead bias.
//   - Episode deduplication: overlapping windows from the same episode are NOT counted as independent evidence.
//   - Memory decay reduces stale relevance weight WITHOUT ever erasing adverse/failed historical records.
//   - Historical similarity is NEVER framed as a guaranteed future outcome.

import { sha256Hex } from '../auditChain.ts';
import {
  CNM_SCHEMA_VERSION,
  type MarketMemoryRecord,
  type StructuralRepresentation,
  type StructuralSimilarityMatch,
  type StructuralSimilarityResult,
} from './cnmContracts.ts';
import { clamp01, clampRange, cosineSimilarity } from './cnmModules.ts';

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10000) / 10000;
}

export interface MsmEvidenceReliability {
  totalRecordsConsidered: number;
  independentEpisodesCount: number;
  overlappingDuplicatesCount: number;
  adverseRecordsCount: number;
  meanSimilarity: number;
  weightedHitRatePct: number | null;
  reliabilityTier: 'INSUFFICIENT_EVIDENCE' | 'EMERGING' | 'MODERATE' | 'HIGH';
  caveat: string;
}

/**
 * Normalize & encode a raw numeric vector into bounded [-1, 1] scale for stable similarity comparison.
 */
export function normalizeStructuralVector(rawVector: number[]): number[] {
  return rawVector.map((v) => round4(clampRange(Number.isFinite(v) ? v : 0, -1, 1)));
}

/**
 * Capture a StructuralRepresentation into an immutable-provenance MarketMemoryRecord.
 */
export function captureMemoryRecord(params: {
  representation: StructuralRepresentation;
  episodeId?: string;
  modelVersion?: string;
  eventSequence?: string[];
  relationshipsSummary?: string[];
  behavioursSummary?: string[];
  contradictoryEvidence?: string[];
  previousForecast?: MarketMemoryRecord['previousForecast'];
  historicalOutcome?: Partial<MarketMemoryRecord['historicalOutcome']>;
  adverseRecord?: boolean;
}): MarketMemoryRecord {
  const { representation } = params;
  const normalizedVector = normalizeStructuralVector(representation.featureVector);
  const liqDim = representation.dimensions.find((d) => d.dimension === 'LIQUIDITY');
  const volDim = representation.dimensions.find((d) => d.dimension === 'VOLATILITY');
  const tempDim = representation.dimensions.find((d) => d.dimension === 'TEMPORAL');
  const flowDim = representation.dimensions.find((d) => d.dimension === 'ORDER_FLOW');
  const xDim = representation.dimensions.find((d) => d.dimension === 'CROSS_MARKET');

  const liqScore = Number(liqDim?.values.liquidityScore ?? 0.6);
  const liquidityCondition = liqScore < 0.4 ? 'STRESSED' : liqScore >= 0.72 ? 'DEEP' : 'NORMAL';
  const spreadBps = Number(liqDim?.values.spreadBps ?? 0);
  const volatilityPct = Number(volDim?.values.inputVolAnnualizedPct ?? volDim?.values.realizedVolAnnualizedPct ?? 0);
  const regime = String(tempDim?.values.currentRegime ?? 'UNKNOWN');

  // Group snapshots from the same 4-hour UTC bucket + instrument + regime as one episode if episodeId omitted
  const dayBucket = representation.provenance.historicalAvailabilityTimestampIso.slice(0, 13);
  const derivedEpisodeId =
    params.episodeId ??
    `EP-${representation.provenance.instrument.replace(/[^A-Z0-9]/gi, '')}-${regime.slice(0, 8)}-${dayBucket}`;

  const hash = sha256Hex(
    JSON.stringify({
      instrument: representation.provenance.instrument,
      avail: representation.provenance.historicalAvailabilityTimestampIso,
      vector: normalizedVector,
      regime,
    })
  );

  const outcomeDir = params.historicalOutcome?.direction ?? 'UNRESOLVED';
  const isAdverse =
    Boolean(params.adverseRecord) ||
    outcomeDir === 'ADVERSE' ||
    (params.historicalOutcome?.maxAdverseExcursionBps !== null &&
      params.historicalOutcome?.maxAdverseExcursionBps !== undefined &&
      params.historicalOutcome.maxAdverseExcursionBps <= -100) ||
    params.previousForecast?.wasCorrect === false;

  return {
    contractType: 'MarketMemoryRecord',
    schemaVersion: CNM_SCHEMA_VERSION,
    memoryRecordId: `MSM-${hash.slice(0, 12).toUpperCase()}`,
    episodeId: derivedEpisodeId,
    instrument: representation.provenance.instrument,
    venue: representation.provenance.venue,
    timeframe: representation.provenance.timeframe,
    observedAtIso: representation.provenance.sourceTimestampIso,
    availableAtIso: representation.provenance.historicalAvailabilityTimestampIso,
    structuralVector: normalizedVector,
    featureNames: [...representation.featureNames],
    regime,
    liquidityCondition,
    volatilityPct: round4(volatilityPct),
    spreadBps: round4(spreadBps),
    orderFlowSummary: `clv5=${Number(flowDim?.values.avgClv5 ?? 0).toFixed(2)}, volRatio=${Number(flowDim?.values.volumeRatio ?? 1).toFixed(2)}`,
    crossMarketSummary: `div=${Number(xDim?.values.divergenceVsBasketPct ?? 0).toFixed(2)}%, assets=${Number(xDim?.values.assetsObserved ?? 0)}`,
    eventSequence: params.eventSequence ?? representation.eventNodes.map((e) => e.label),
    relationshipsSummary: params.relationshipsSummary ?? [],
    behavioursSummary: params.behavioursSummary ?? [],
    historicalOutcome: {
      resolved: Boolean(params.historicalOutcome?.resolved),
      direction: outcomeDir,
      forwardReturnBps: params.historicalOutcome?.forwardReturnBps ?? null,
      maxAdverseExcursionBps: params.historicalOutcome?.maxAdverseExcursionBps ?? null,
      outcomeTimestampIso: params.historicalOutcome?.outcomeTimestampIso ?? null,
    },
    previousForecast: params.previousForecast,
    contradictoryEvidence: params.contradictoryEvidence ?? [],
    adverseRecord: isAdverse,
    modelVersion: params.modelVersion ?? 'cnm-1.0',
    provenanceHash: hash,
    confidence: representation.provenance.confidence,
    uncertainty: representation.provenance.uncertainty,
    decayWeight: 1.0,
  };
}

/**
 * Associate a realized outcome with an existing stored memory record (immutable provenance clone).
 */
export function associateMemoryOutcome(
  record: MarketMemoryRecord,
  outcome: {
    direction: MarketMemoryRecord['historicalOutcome']['direction'];
    forwardReturnBps: number;
    maxAdverseExcursionBps: number;
    outcomeTimestampIso: string;
    forecastWasCorrect?: boolean;
  }
): MarketMemoryRecord {
  const adverse =
    record.adverseRecord ||
    outcome.direction === 'ADVERSE' ||
    outcome.maxAdverseExcursionBps <= -100 ||
    outcome.forecastWasCorrect === false;

  return {
    ...record,
    historicalOutcome: {
      resolved: true,
      direction: outcome.direction,
      forwardReturnBps: round4(outcome.forwardReturnBps),
      maxAdverseExcursionBps: round4(outcome.maxAdverseExcursionBps),
      outcomeTimestampIso: outcome.outcomeTimestampIso,
    },
    previousForecast: record.previousForecast
      ? {
          ...record.previousForecast,
          wasCorrect: outcome.forecastWasCorrect ?? record.previousForecast.wasCorrect,
        }
      : undefined,
    adverseRecord: adverse,
  };
}

/**
 * Point-in-time retrieval & structural similarity comparison with episode deduplication.
 */
export function retrieveSimilarAnalogues(params: {
  records: MarketMemoryRecord[];
  queryRepresentation: StructuralRepresentation;
  asOfTimestampIso: string;
  topK?: number;
  instrumentFilter?: string;
}): StructuralSimilarityResult {
  const asOfMs = Date.parse(params.asOfTimestampIso);
  const safeAsOf = Number.isFinite(asOfMs) ? asOfMs : Date.now();
  const queryVec = normalizeStructuralVector(params.queryRepresentation.featureVector);
  const topK = Math.max(1, Math.min(25, params.topK ?? 8));

  let excludedFutureRecords = 0;
  const scored: Array<{ record: MarketMemoryRecord; similarity: number }> = [];

  for (const rec of params.records) {
    const availMs = Date.parse(rec.availableAtIso);
    if (Number.isFinite(availMs) && availMs > safeAsOf) {
      excludedFutureRecords += 1;
      continue;
    }
    if (params.instrumentFilter && rec.instrument !== params.instrumentFilter) {
      continue;
    }
    const sim = cosineSimilarity(queryVec, rec.structuralVector);
    scored.push({ record: rec, similarity: sim });
  }

  scored.sort((a, b) => b.similarity - a.similarity);

  const seenEpisodes = new Set<string>();
  let excludedOverlappingWindows = 0;
  const matches: StructuralSimilarityMatch[] = [];

  for (const { record, similarity } of scored) {
    const isDuplicate = seenEpisodes.has(record.episodeId);
    if (isDuplicate) {
      excludedOverlappingWindows += 1;
    } else {
      seenEpisodes.add(record.episodeId);
    }

    if (matches.length < topK) {
      matches.push({
        memoryRecordId: record.memoryRecordId,
        episodeId: record.episodeId,
        timestampIso: record.observedAtIso,
        availableAtIso: record.availableAtIso,
        similarityScore: round4(similarity),
        regime: record.regime,
        outcomeSummary: record.historicalOutcome.resolved
          ? `${record.historicalOutcome.direction} (${record.historicalOutcome.forwardReturnBps ?? 0} bps)`
          : 'UNRESOLVED (awaiting realized outcome)',
        outcomeDirection: record.historicalOutcome.direction,
        isSameEpisodeDuplicate: isDuplicate,
        effectiveWeight: round4(isDuplicate ? 0 : clamp01(similarity * record.decayWeight)),
        adverseRecordPreserved: record.adverseRecord,
      });
    }
  }

  return {
    contractType: 'StructuralSimilarityResult',
    provenance: {
      artifactId: `CNM-SIM-${sha256Hex(params.asOfTimestampIso + queryVec.join(',')).slice(0, 12).toUpperCase()}`,
      sourceId: 'MARKET-STRUCTURE-MEMORY',
      sourceTimestampIso: params.queryRepresentation.provenance.sourceTimestampIso,
      processingTimestampIso: params.asOfTimestampIso,
      historicalAvailabilityTimestampIso: params.asOfTimestampIso,
      instrument: params.queryRepresentation.provenance.instrument,
      venue: params.queryRepresentation.provenance.venue,
      timeframe: params.queryRepresentation.provenance.timeframe,
      schemaVersion: CNM_SCHEMA_VERSION,
      structuralVersion: 'msm-1.0',
      epistemicKind: 'OBSERVED_RELATIONSHIP',
      featureLineage: [params.queryRepresentation.provenance.artifactId, 'market-structure-memory'],
      confidence: seenEpisodes.size >= 5 ? 0.78 : seenEpisodes.size >= 2 ? 0.55 : 0.3,
      uncertainty: seenEpisodes.size >= 5 ? 0.22 : 0.55,
      validationStatus: 'VALID',
      contentHash: sha256Hex(JSON.stringify({ asOf: params.asOfTimestampIso, matchCount: matches.length })),
    },
    asOfTimestampIso: params.asOfTimestampIso,
    queryVector: queryVec,
    matches,
    independentEpisodeCount: seenEpisodes.size,
    excludedOverlappingWindows,
    excludedFutureRecords,
    caveat:
      'Historical structural similarity is NOT a guaranteed future outcome. Overlapping windows from the same episode carry zero duplicate independent weight.',
  };
}

/**
 * Calculate evidence reliability strictly using independent episodes (no double-counting).
 */
export function calculateEvidenceReliability(simResult: StructuralSimilarityResult): MsmEvidenceReliability {
  const independent = simResult.matches.filter((m) => !m.isSameEpisodeDuplicate);
  const resolved = independent.filter((m) => m.outcomeDirection !== 'UNRESOLVED');
  const adverseCount = independent.filter((m) => m.adverseRecordPreserved).length;

  let weightedSum = 0;
  let totalWeight = 0;
  for (const m of resolved) {
    const isHit = m.outcomeDirection === 'CONTINUATION';
    const w = Math.max(0.01, m.effectiveWeight);
    weightedSum += isHit ? w : 0;
    totalWeight += w;
  }

  const weightedHitRatePct = totalWeight > 0 ? round4((weightedSum / totalWeight) * 100) : null;
  const meanSimilarity =
    independent.length > 0
      ? round4(independent.reduce((s, m) => s + m.similarityScore, 0) / independent.length)
      : 0;

  const reliabilityTier: MsmEvidenceReliability['reliabilityTier'] =
    simResult.independentEpisodeCount >= 30 && meanSimilarity >= 0.65
      ? 'HIGH'
      : simResult.independentEpisodeCount >= 10 && meanSimilarity >= 0.55
      ? 'MODERATE'
      : simResult.independentEpisodeCount >= 3
      ? 'EMERGING'
      : 'INSUFFICIENT_EVIDENCE';

  return {
    totalRecordsConsidered: simResult.matches.length,
    independentEpisodesCount: simResult.independentEpisodeCount,
    overlappingDuplicatesCount: simResult.excludedOverlappingWindows,
    adverseRecordsCount: adverseCount,
    meanSimilarity,
    weightedHitRatePct,
    reliabilityTier,
    caveat: 'Reliability reflects independent non-overlapping episodes only; adverse historical records remain preserved.',
  };
}

/**
 * Consolidate & apply exponential memory decay WITHOUT erasing adverse or failed records.
 */
export function consolidateMemoryRecords(params: {
  records: MarketMemoryRecord[];
  asOfTimestampIso: string;
  halfLifeDays?: number;
  maxNonAdverseRecords?: number;
}): {
  retained: MarketMemoryRecord[];
  archivedNonAdverseCount: number;
  adversePreservedCount: number;
  meanDecayWeight: number;
} {
  const halfLifeMs = Math.max(1, params.halfLifeDays ?? 30) * 86_400_000;
  const asOfMs = Date.parse(params.asOfTimestampIso);
  const safeAsOf = Number.isFinite(asOfMs) ? asOfMs : Date.now();
  const maxNonAdverse = Math.max(10, params.maxNonAdverseRecords ?? 150);

  const decayed = params.records.map((rec) => {
    const ageMs = Math.max(0, safeAsOf - Date.parse(rec.availableAtIso));
    const rawDecay = Math.pow(0.5, ageMs / halfLifeMs);
    // Floor adverse records at 0.25 weight so risk lessons never fade to zero
    const decayWeight = round4(rec.adverseRecord ? Math.max(0.25, rawDecay) : Math.max(0.05, rawDecay));
    return { ...rec, decayWeight };
  });

  // Always preserve every adverse / failed prediction record!
  const adverse = decayed.filter((r) => r.adverseRecord);
  const nonAdverse = decayed
    .filter((r) => !r.adverseRecord)
    .sort((a, b) => Date.parse(b.availableAtIso) - Date.parse(a.availableAtIso));

  const keptNonAdverse = nonAdverse.slice(0, maxNonAdverse);
  const archivedNonAdverseCount = Math.max(0, nonAdverse.length - keptNonAdverse.length);
  const retained = [...adverse, ...keptNonAdverse].sort(
    (a, b) => Date.parse(b.availableAtIso) - Date.parse(a.availableAtIso)
  );

  const meanDecayWeight =
    retained.length > 0
      ? round4(retained.reduce((s, r) => s + r.decayWeight, 0) / retained.length)
      : 1.0;

  return {
    retained,
    archivedNonAdverseCount,
    adversePreservedCount: adverse.length,
    meanDecayWeight,
  };
}

/**
 * Deterministic seed records spanning distinct historical regimes (including adverse failure cases!)
 * tagged clearly as synthetic research baselines until replaced by real captured market snapshots.
 */
export function buildSeedMarketMemoryRecords(symbol = 'BTC/USD', venue = 'BINANCE'): MarketMemoryRecord[] {
  const seedSpecs: Array<{
    id: string;
    ep: string;
    ts: string;
    regime: string;
    liq: string;
    vol: number;
    spread: number;
    vec: number[];
    dir: MarketMemoryRecord['historicalOutcome']['direction'];
    retBps: number;
    maeBps: number;
    adverse: boolean;
    forecastCorrect: boolean;
    contra: string[];
    seq: string[];
  }> = [
    {
      id: 'MSM-SEED-001',
      ep: 'EP-SEED-TREND-202610',
      ts: '2026-10-12T10:00:00.000Z',
      regime: 'TRENDING_UP',
      liq: 'DEEP',
      vol: 28,
      spread: 2.1,
      vec: [0.45, 0.28, 0.04, 0.85, 0.42, 0.55, 0.35, 0.15, 0.18, 0],
      dir: 'CONTINUATION',
      retBps: 145,
      maeBps: -28,
      adverse: false,
      forecastCorrect: true,
      contra: [],
      seq: ['Range compression', 'Volume breakout', 'Higher-low hold'],
    },
    {
      id: 'MSM-SEED-002',
      ep: 'EP-SEED-LIQVOID-202610',
      ts: '2026-10-28T15:30:00.000Z',
      regime: 'LIQUIDITY_VOID',
      liq: 'STRESSED',
      vol: 62,
      spread: 19.5,
      vec: [-0.62, 0.62, 0.39, 0.28, 0.78, -0.68, -0.45, 0.65, -0.42, 1],
      dir: 'ADVERSE',
      retBps: -260,
      maeBps: -310,
      adverse: true,
      forecastCorrect: false,
      contra: ['Flat headline price masked rapid bid withdrawal before drop'],
      seq: ['Macro shock window', 'Bid depth withdrawal', 'Spread widening 4x', 'Cascade liquidation'],
    },
    {
      id: 'MSM-SEED-003',
      ep: 'EP-SEED-CHOP-202611',
      ts: '2026-11-05T08:15:00.000Z',
      regime: 'HIGH_VOL_CHOP',
      liq: 'NORMAL',
      vol: 48,
      spread: 7.4,
      vec: [0.05, 0.48, 0.15, 0.58, 0.55, -0.32, 0.08, 0.72, 0.04, 0],
      dir: 'REVERSAL',
      retBps: -92,
      maeBps: -135,
      adverse: true,
      forecastCorrect: false,
      contra: ['Order-flow CLV diverged from breakout attempt (failed auction)'],
      seq: ['False range break', 'High-wave absorption', 'Rapid mean reversion'],
    },
    {
      id: 'MSM-SEED-004',
      ep: 'EP-SEED-MEANREV-202611',
      ts: '2026-11-19T14:00:00.000Z',
      regime: 'MEAN_REVERTING',
      liq: 'DEEP',
      vol: 21,
      spread: 1.8,
      vec: [-0.12, 0.21, 0.04, 0.88, 0.29, 0.18, 0.12, 0.22, -0.05, 0],
      dir: 'RANGE',
      retBps: 18,
      maeBps: -22,
      adverse: false,
      forecastCorrect: true,
      contra: [],
      seq: ['Low vol equilibrium', 'Symmetric book replenishment', 'POC reversion'],
    },
    {
      id: 'MSM-SEED-005',
      ep: 'EP-SEED-TRENDDN-202612',
      ts: '2026-12-03T18:45:00.000Z',
      regime: 'TRENDING_DOWN',
      liq: 'NORMAL',
      vol: 39,
      spread: 4.5,
      vec: [-0.38, 0.39, 0.09, 0.64, 0.48, -0.49, -0.28, 0.31, -0.24, 0],
      dir: 'CONTINUATION',
      retBps: -112,
      maeBps: -35,
      adverse: false,
      forecastCorrect: true,
      contra: [],
      seq: ['Resistance rejection', 'Negative delta drift', 'Lower-high sequence'],
    },
  ];

  const featureNames = [
    'period_return_norm',
    'realized_vol_norm',
    'spread_bps_norm',
    'liquidity_score',
    'volume_ratio_norm',
    'avg_clv5',
    'book_imbalance',
    'absorption_score',
    'cross_market_div_norm',
    'macro_event_flag',
  ];

  return seedSpecs.map((s) => ({
    contractType: 'MarketMemoryRecord',
    schemaVersion: CNM_SCHEMA_VERSION,
    memoryRecordId: s.id,
    episodeId: s.ep,
    instrument: symbol,
    venue,
    timeframe: '15M',
    observedAtIso: s.ts,
    availableAtIso: s.ts,
    structuralVector: s.vec,
    featureNames,
    regime: s.regime,
    liquidityCondition: s.liq,
    volatilityPct: s.vol,
    spreadBps: s.spread,
    orderFlowSummary: `clv5=${s.vec[5].toFixed(2)}, volRatio=${(s.vec[4] * 4).toFixed(2)}`,
    crossMarketSummary: `div=${(s.vec[8] * 10).toFixed(2)}%`,
    eventSequence: s.seq,
    relationshipsSummary: [`regime=${s.regime}`, `liq=${s.liq}`],
    behavioursSummary: s.adverse ? ['absorption/withdrawal stress'] : ['balanced participation'],
    historicalOutcome: {
      resolved: true,
      direction: s.dir,
      forwardReturnBps: s.retBps,
      maxAdverseExcursionBps: s.maeBps,
      outcomeTimestampIso: s.ts,
    },
    previousForecast: {
      predictedDirection: s.vec[0] >= 0 ? 'UP' : 'DOWN',
      predictedProbability: s.forecastCorrect ? 0.64 : 0.61,
      wasCorrect: s.forecastCorrect,
      modelVersion: 'cnm-seed-baseline-1.0',
    },
    contradictoryEvidence: s.contra,
    adverseRecord: s.adverse,
    modelVersion: 'cnm-seed-baseline-1.0',
    provenanceHash: sha256Hex(JSON.stringify({ id: s.id, ts: s.ts, vec: s.vec })),
    confidence: 0.72,
    uncertainty: 0.28,
    decayWeight: 0.85,
  }));
}
