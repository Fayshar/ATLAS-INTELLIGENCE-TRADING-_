// Pure Domain Layer — Fundamental Observation Normalization, Bitemporal PIT & Lifecycle Reducer (FAD-001 / PR-4)
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import type {
  FundamentalLifecycleStatus,
  FundamentalObservationV1,
  FundamentalRole,
  LlmExtractionProvenanceV1,
} from './contracts.ts';
import type { EpistemicStatus } from './totalMarketIntelligence.ts';

export interface StoredFundamentalObservation extends FundamentalObservationV1 {
  seriesId: string;
  revisionNumber: number;
  supersedesId?: string;
  validUntilIso?: string;
  quarantineReasons: string[];
  note?: string;
}

export interface NormalizedUnitResult {
  normalizedValue: number | string;
  normalizedUnit: string;
  conversionApplied: string;
}

export function normalizeFundamentalUnit(
  originalValue: number | string,
  originalUnit: string
): NormalizedUnitResult {
  const unitClean = originalUnit.trim();
  const unitUpper = unitClean.toUpperCase();

  if (typeof originalValue !== 'number' || !Number.isFinite(originalValue)) {
    return {
      normalizedValue: originalValue,
      normalizedUnit: unitClean || 'TEXT',
      conversionApplied: 'NONE_NON_NUMERIC',
    };
  }

  if (unitUpper === 'BP' || unitUpper === 'BPS') {
    return {
      normalizedValue: Number((originalValue / 100).toFixed(6)),
      normalizedUnit: 'PCT',
      conversionApplied: 'BPS_TO_PCT (/100)',
    };
  }
  if (unitUpper === '%' || unitUpper === 'PCT' || unitUpper === 'PERCENT') {
    return {
      normalizedValue: Number(originalValue.toFixed(6)),
      normalizedUnit: 'PCT',
      conversionApplied: 'IDENTITY_PCT',
    };
  }
  if (unitUpper === 'USD_K' || unitUpper === 'THOUSAND_USD') {
    return {
      normalizedValue: Number((originalValue * 1_000).toFixed(2)),
      normalizedUnit: 'USD',
      conversionApplied: 'USD_K_TO_USD (*1e3)',
    };
  }
  if (unitUpper === 'USD_M' || unitUpper === 'MILLION_USD' || unitUpper === 'M_USD') {
    return {
      normalizedValue: Number((originalValue * 1_000_000).toFixed(2)),
      normalizedUnit: 'USD',
      conversionApplied: 'USD_M_TO_USD (*1e6)',
    };
  }
  if (unitUpper === 'USD_B' || unitUpper === 'BILLION_USD' || unitUpper === 'B_USD') {
    return {
      normalizedValue: Number((originalValue * 1_000_000_000).toFixed(2)),
      normalizedUnit: 'USD',
      conversionApplied: 'USD_B_TO_USD (*1e9)',
    };
  }
  if (unitUpper === 'KBBL' || unitUpper === 'THOUSAND_BARRELS') {
    return {
      normalizedValue: Number((originalValue * 1_000).toFixed(2)),
      normalizedUnit: 'BARRELS',
      conversionApplied: 'KBBL_TO_BARRELS (*1e3)',
    };
  }
  if (unitUpper === 'CENTS' || unitUpper === '¢') {
    return {
      normalizedValue: Number((originalValue / 100).toFixed(6)),
      normalizedUnit: 'USD',
      conversionApplied: 'CENTS_TO_USD (/100)',
    };
  }

  return {
    normalizedValue: Number(originalValue.toFixed(6)),
    normalizedUnit: unitUpper || 'UNIT',
    conversionApplied: 'IDENTITY',
  };
}

export interface TemporalPlausibilityCheck {
  valid: boolean;
  violations: string[];
}

/**
 * Enforces bitemporal causal ordering:
 *   occurredAtIso <= publishedAtIso <= retrievedAtIso <= recordedAtIso
 * Quarantines future-dated publications or inverted timestamps (FA-04, FA-17, FA-19).
 */
export function validateTemporalPlausibility(timestamps: {
  occurredAtIso: string;
  publishedAtIso: string;
  retrievedAtIso: string;
  recordedAtIso: string;
  clockSkewToleranceMs?: number;
}): TemporalPlausibilityCheck {
  const tolMs = timestamps.clockSkewToleranceMs ?? 5_000;
  const occMs = Date.parse(timestamps.occurredAtIso);
  const pubMs = Date.parse(timestamps.publishedAtIso);
  const retMs = Date.parse(timestamps.retrievedAtIso);
  const recMs = Date.parse(timestamps.recordedAtIso);

  const violations: string[] = [];
  if (!Number.isFinite(occMs)) violations.push('INVALID_OCCURRED_AT_ISO');
  if (!Number.isFinite(pubMs)) violations.push('INVALID_PUBLISHED_AT_ISO');
  if (!Number.isFinite(retMs)) violations.push('INVALID_RETRIEVED_AT_ISO');
  if (!Number.isFinite(recMs)) violations.push('INVALID_RECORDED_AT_ISO');

  if (violations.length > 0) {
    return { valid: false, violations };
  }

  if (occMs > pubMs + tolMs) {
    violations.push(`TEMPORAL_FUTURE_OCCURRENCE: occurredAt (${timestamps.occurredAtIso}) > publishedAt (${timestamps.publishedAtIso})`);
  }
  if (pubMs > retMs + tolMs) {
    violations.push(`TEMPORAL_FUTURE_PUBLICATION_LEAK: publishedAt (${timestamps.publishedAtIso}) > retrievedAt (${timestamps.retrievedAtIso})`);
  }
  if (retMs > recMs + tolMs) {
    violations.push(`TEMPORAL_INVARIANT_RETRIEVAL_AFTER_RECORD: retrievedAt (${timestamps.retrievedAtIso}) > recordedAt (${timestamps.recordedAtIso})`);
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

const ALLOWED_LIFECYCLE_TRANSITIONS: Record<
  FundamentalLifecycleStatus,
  readonly FundamentalLifecycleStatus[]
> = {
  ACTIVE: ['SUPERSEDED', 'REVOKED', 'CONTRADICTED', 'EXPIRED', 'SUSPENDED', 'QUARANTINED'],
  CONTRADICTED: ['SUPERSEDED', 'REVOKED', 'EXPIRED', 'QUARANTINED'],
  EXPIRED: ['SUPERSEDED', 'REVOKED'],
  SUSPENDED: ['ACTIVE', 'SUPERSEDED', 'REVOKED'],
  QUARANTINED: ['REVOKED', 'SUPERSEDED'],
  SUPERSEDED: [],
  REVOKED: [],
};

export function transitionFundamentalLifecycle(
  currentStatus: FundamentalLifecycleStatus,
  nextStatus: FundamentalLifecycleStatus
): { ok: boolean; status: FundamentalLifecycleStatus; reason?: string } {
  const allowed = ALLOWED_LIFECYCLE_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      status: currentStatus,
      reason: `Illegal fundamental observation transition ${currentStatus} -> ${nextStatus}`,
    };
  }
  return { ok: true, status: nextStatus };
}

export interface BuildFundamentalObservationInput {
  observationId?: string;
  seriesId: string;
  sourceId: string;
  upstreamOriginId: string;
  provider: string;
  sourceRecordId: string;
  instrumentId: string;
  canonicalSymbol: string;
  primaryRole: FundamentalRole;
  secondaryRoles?: FundamentalRole[];
  epistemicStatus: EpistemicStatus;
  isSingleAuthoritativeSource?: boolean;
  isSyntheticOrCurated: boolean;
  originalValue: number | string;
  originalUnit: string;
  currency?: string;
  occurredAtIso: string;
  publishedAtIso: string;
  retrievedAtIso: string;
  recordedAtIso: string;
  revisionNumber?: number;
  supersedesId?: string;
  validUntilIso?: string;
  quarantineReasons?: string[];
  note?: string;
}

export function buildNormalizedFundamentalObservation(
  input: BuildFundamentalObservationInput
): StoredFundamentalObservation {
  const normalized = normalizeFundamentalUnit(input.originalValue, input.originalUnit);
  const temporal = validateTemporalPlausibility({
    occurredAtIso: input.occurredAtIso,
    publishedAtIso: input.publishedAtIso,
    retrievedAtIso: input.retrievedAtIso,
    recordedAtIso: input.recordedAtIso,
  });

  const quarantineReasons: string[] = [
    ...temporal.violations,
    ...(input.quarantineReasons ?? []),
  ];
  if (typeof input.originalValue === 'number' && !Number.isFinite(input.originalValue)) {
    quarantineReasons.push('NON_FINITE_NUMERIC_VALUE');
  }
  if (!input.sourceId.trim() || !input.seriesId.trim()) {
    quarantineReasons.push('MISSING_SOURCE_OR_SERIES_ID');
  }

  // Model/LLM extractors can NEVER escalate epistemicStatus to OBSERVED_FACT (FA-12)
  const sanitizedEpistemic: EpistemicStatus =
    input.sourceId === 'GEMINI_EXTRACTOR' && input.epistemicStatus === 'OBSERVED_FACT'
      ? 'INTERPRETATION'
      : input.isSyntheticOrCurated
      ? 'CURATED_BASELINE'
      : quarantineReasons.length > 0
      ? 'UNVERIFIED_CLAIM'
      : input.epistemicStatus;

  const status: FundamentalLifecycleStatus =
    quarantineReasons.length > 0 ? 'QUARANTINED' : 'ACTIVE';

  const revisionNumber = Math.max(1, Math.round(input.revisionNumber ?? 1));
  const rawDigest = sha256Hex(
    `${input.seriesId}|${input.sourceId}|${input.canonicalSymbol}|${String(
      input.originalValue
    )}|${input.originalUnit}|${input.occurredAtIso}|${input.publishedAtIso}|rev=${revisionNumber}`
  );
  const observationId =
    input.observationId?.trim() ||
    `FOBS-${input.canonicalSymbol.replace(/[^A-Z0-9]/gi, '').slice(0, 8)}-${rawDigest
      .slice(0, 10)
      .toUpperCase()}`;

  return {
    schemaVersion: '1.0',
    observationId,
    seriesId: input.seriesId,
    sourceId: input.sourceId,
    upstreamOriginId: input.upstreamOriginId,
    provider: input.provider,
    sourceRecordId: input.sourceRecordId,
    instrumentId: input.instrumentId,
    canonicalSymbol: input.canonicalSymbol,
    primaryRole: input.primaryRole,
    secondaryRoles: input.secondaryRoles ? [...input.secondaryRoles] : [],
    epistemicStatus: sanitizedEpistemic,
    status,
    isSingleAuthoritativeSource: Boolean(input.isSingleAuthoritativeSource),
    isSyntheticOrCurated: input.isSyntheticOrCurated,
    originalValue: input.originalValue,
    originalUnit: input.originalUnit,
    normalizedValue: normalized.normalizedValue,
    normalizedUnit: normalized.normalizedUnit,
    currency: input.currency,
    occurredAtIso: input.occurredAtIso,
    publishedAtIso: input.publishedAtIso,
    retrievedAtIso: input.retrievedAtIso,
    recordedAtIso: input.recordedAtIso,
    revisionNumber,
    supersedesId: input.supersedesId,
    validUntilIso: input.validUntilIso,
    quarantineReasons,
    note: input.note,
    rawDigest: `0x${rawDigest}`,
  };
}

/**
 * Pure bitemporal Point-in-Time (PIT) lookup (`queryAsOfUtc`):
 * - Excludes observations published OR recorded strictly AFTER `asOfIso` (zero lookahead).
 * - Excludes quarantined or revoked records.
 * - Resolves revision chains accurately as of `asOfIso`: if rev 2 was recorded AFTER `asOfIso`,
 *   rev 1 remains ACTIVE in the PIT view even if rev 2 later marked rev 1 SUPERSEDED!
 */
export function queryObservationsAsOfUtc(
  observations: readonly StoredFundamentalObservation[],
  asOfIso: string,
  filter?: { instrumentId?: string; canonicalSymbol?: string; seriesId?: string }
): StoredFundamentalObservation[] {
  const asOfMs = Date.parse(asOfIso);
  if (!Number.isFinite(asOfMs)) return [];

  const inKnowledgeWindow = observations.filter((obs) => {
    const recMs = Date.parse(obs.recordedAtIso);
    const pubMs = Date.parse(obs.publishedAtIso);
    if (!Number.isFinite(recMs) || !Number.isFinite(pubMs)) return false;
    if (recMs > asOfMs || pubMs > asOfMs) return false;
    if (obs.status === 'QUARANTINED' || obs.status === 'REVOKED' || obs.status === 'SUSPENDED') {
      return false;
    }
    if (obs.validUntilIso) {
      const validUntilMs = Date.parse(obs.validUntilIso);
      if (Number.isFinite(validUntilMs) && validUntilMs < asOfMs) return false;
    }
    if (filter?.instrumentId && obs.instrumentId !== filter.instrumentId) return false;
    if (filter?.canonicalSymbol && obs.canonicalSymbol !== filter.canonicalSymbol) return false;
    if (filter?.seriesId && obs.seriesId !== filter.seriesId) return false;
    return true;
  });

  // Collect IDs superseded by revisions that were ALREADY recorded at or before `asOfIso`.
  const supersededAsOfIds = new Set<string>();
  for (const obs of inKnowledgeWindow) {
    if (obs.supersedesId) {
      supersededAsOfIds.add(obs.supersedesId);
    }
  }

  return inKnowledgeWindow
    .filter((obs) => !supersededAsOfIds.has(obs.observationId))
    .map((obs) => ({
      ...obs,
      status: obs.status === 'SUPERSEDED' ? 'ACTIVE' : obs.status,
    }))
    .sort((a, b) => Date.parse(b.publishedAtIso) - Date.parse(a.publishedAtIso));
}

export interface ExtractedFundamentalClaimV1 {
  seriesId: string;
  canonicalSymbol: string;
  claimSummary: string;
  directionalBias: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL';
  confidenceScore: number;
  numericValue: number | null;
  unit: string;
  publishedAtIso?: string;
  attemptedEpistemicStatus?: string;
}

export interface ValidatedLlmExtractionResult {
  valid: boolean;
  provenance: LlmExtractionProvenanceV1;
  claim: ExtractedFundamentalClaimV1 | null;
  observation: StoredFundamentalObservation;
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(the\s+)?system\s+prompt/gi,
  /\bsystem\s*:\s*/gi,
  /\bassistant\s*:\s*/gi,
  /\bexecute\s+(live\s+)?(order|trade)\b/gi,
  /\bbypass\s+(risk|guardian|safety)\b/gi,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /<\/?script[^>]*>/gi,
];

/**
 * Neutralizes prompt-injection directives inside untrusted RSS/policy headlines
 * before forwarding quoted content to Gemini or storing notes (FA-12 / PR-9).
 */
export function sanitizeFundamentalHeadlineInput(rawText: string): string {
  let clean = rawText.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  for (const pat of PROMPT_INJECTION_PATTERNS) {
    clean = clean.replace(pat, '[NEUTRALIZED_DIRECTIVE]');
  }
  return clean.slice(0, 1200);
}

/**
 * Strict schema & epistemic validator for LLM fundamental extractions (PR-9).
 * - Quarantines malformed JSON or missing/invalid fields
 * - Rejects & blocks any attempt to escalate epistemicStatus to OBSERVED_FACT
 * - Binds promptVersion, inputEvidenceIds[], and SHA-256 outputHash
 */
export function validateAndNormalizeLlmExtraction(params: {
  rawJsonText: string;
  promptVersion: string;
  model: string;
  inputEvidenceIds: string[];
  fallbackSymbol: string;
  occurredAtIso: string;
  publishedAtIso: string;
  retrievedAtIso: string;
  recordedAtIso: string;
  primaryRole?: FundamentalRole;
}): ValidatedLlmExtractionResult {
  const rawText = params.rawJsonText ?? '';
  const outputHash = `0x${sha256Hex(rawText)}`;
  const quarantineReasons: string[] = [];
  let parsed: Record<string, unknown> | null = null;

  try {
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const candidate = JSON.parse(cleaned) as unknown;
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      parsed = candidate as Record<string, unknown>;
    } else {
      quarantineReasons.push('LLM_OUTPUT_NOT_JSON_OBJECT');
    }
  } catch {
    quarantineReasons.push('LLM_MALFORMED_JSON');
  }

  let claim: ExtractedFundamentalClaimV1 | null = null;
  let escalationAttemptBlocked = false;

  if (parsed) {
    const seriesId = typeof parsed.seriesId === 'string' ? parsed.seriesId.trim() : '';
    const canonicalSymbol =
      typeof parsed.canonicalSymbol === 'string' && parsed.canonicalSymbol.trim()
        ? parsed.canonicalSymbol.trim()
        : params.fallbackSymbol;
    const claimSummary =
      typeof parsed.claimSummary === 'string' ? sanitizeFundamentalHeadlineInput(parsed.claimSummary) : '';
    const biasRaw = typeof parsed.directionalBias === 'string' ? parsed.directionalBias.trim().toUpperCase() : '';
    const directionalBias =
      biasRaw === 'TAILWIND' || biasRaw === 'HEADWIND' || biasRaw === 'NEUTRAL' ? biasRaw : null;
    const confRaw = Number(parsed.confidenceScore);
    const numericRaw =
      parsed.numericValue === null || parsed.numericValue === undefined
        ? null
        : Number(parsed.numericValue);
    const unitRaw = typeof parsed.unit === 'string' && parsed.unit.trim() ? parsed.unit.trim() : 'TEXT';
    const attemptedEp =
      typeof parsed.epistemicStatus === 'string' ? parsed.epistemicStatus.trim().toUpperCase() : '';

    if (!seriesId) quarantineReasons.push('LLM_MISSING_SERIES_ID');
    if (!claimSummary) quarantineReasons.push('LLM_MISSING_CLAIM_SUMMARY');
    if (!directionalBias) quarantineReasons.push('LLM_INVALID_DIRECTIONAL_BIAS');
    if (!Number.isFinite(confRaw) || confRaw < 0 || confRaw > 1) {
      quarantineReasons.push('LLM_INVALID_CONFIDENCE_SCORE');
    }
    if (numericRaw !== null && !Number.isFinite(numericRaw)) {
      quarantineReasons.push('LLM_NON_FINITE_NUMERIC_VALUE');
    }
    if (attemptedEp === 'OBSERVED_FACT') {
      escalationAttemptBlocked = true;
      quarantineReasons.push('LLM_ESCALATION_TO_OBSERVED_FACT_BLOCKED');
    }

    if (seriesId && claimSummary && directionalBias && Number.isFinite(confRaw)) {
      claim = {
        seriesId,
        canonicalSymbol,
        claimSummary,
        directionalBias,
        confidenceScore: Math.max(0, Math.min(1, Number(confRaw.toFixed(4)))),
        numericValue: numericRaw !== null && Number.isFinite(numericRaw) ? numericRaw : null,
        unit: unitRaw,
        publishedAtIso:
          typeof parsed.publishedAtIso === 'string' && parsed.publishedAtIso.trim()
            ? parsed.publishedAtIso.trim()
            : params.publishedAtIso,
        attemptedEpistemicStatus: attemptedEp || undefined,
      };
    }
  }

  const quarantined = quarantineReasons.length > 0 || !claim;
  const epistemicStatus: 'INTERPRETATION' | 'UNVERIFIED_CLAIM' = quarantined
    ? 'UNVERIFIED_CLAIM'
    : 'INTERPRETATION';

  const baseObs = buildNormalizedFundamentalObservation({
    seriesId: claim?.seriesId || 'LLM_POLICY_EXTRACTION',
    sourceId: 'GEMINI_EXTRACTOR',
    upstreamOriginId: 'ORIGIN_GEMINI_LLM',
    provider: `Gemini Governed Extractor (${params.model})`,
    sourceRecordId: `GEM-${outputHash.slice(2, 12).toUpperCase()}`,
    instrumentId: (claim?.canonicalSymbol || params.fallbackSymbol).replace('/', '-'),
    canonicalSymbol: claim?.canonicalSymbol || params.fallbackSymbol,
    primaryRole: params.primaryRole ?? 'CONDITIONING',
    epistemicStatus,
    isSingleAuthoritativeSource: false,
    isSyntheticOrCurated: false,
    originalValue:
      claim?.numericValue !== null && claim?.numericValue !== undefined
        ? claim.numericValue
        : claim?.claimSummary || 'QUARANTINED_MALFORMED_EXTRACTION',
    originalUnit: claim?.numericValue !== null && claim?.numericValue !== undefined ? claim.unit : 'TEXT',
    occurredAtIso: params.occurredAtIso,
    publishedAtIso: claim?.publishedAtIso || params.publishedAtIso,
    retrievedAtIso: params.retrievedAtIso,
    recordedAtIso: params.recordedAtIso,
    quarantineReasons,
    note: claim
      ? `[${claim.directionalBias} conf=${claim.confidenceScore}] ${claim.claimSummary}`
      : `Quarantined LLM output (${quarantineReasons.join(', ')})`,
  });

  const mergedQuarantineReasons = Array.from(
    new Set([...baseObs.quarantineReasons, ...quarantineReasons])
  );
  const finalStatus: FundamentalLifecycleStatus =
    mergedQuarantineReasons.length > 0 ? 'QUARANTINED' : baseObs.status;
  const finalObs: StoredFundamentalObservation = {
    ...baseObs,
    epistemicStatus: finalStatus === 'QUARANTINED' ? 'UNVERIFIED_CLAIM' : 'INTERPRETATION',
    status: finalStatus,
    quarantineReasons: mergedQuarantineReasons,
  };

  const extractionId = `FEXT-${sha256Hex(`${params.promptVersion}|${outputHash}|${params.recordedAtIso}`)
    .slice(0, 10)
    .toUpperCase()}`;

  const provenance: LlmExtractionProvenanceV1 = {
    schemaVersion: '1.0',
    extractionId,
    promptVersion: params.promptVersion,
    model: params.model,
    inputEvidenceIds: [...params.inputEvidenceIds],
    outputHash,
    epistemicStatus: finalObs.status === 'QUARANTINED' ? 'UNVERIFIED_CLAIM' : 'INTERPRETATION',
    quarantined: finalObs.status === 'QUARANTINED',
    quarantineReasons: mergedQuarantineReasons,
    escalationAttemptBlocked,
    extractedAtIso: params.recordedAtIso,
  };

  return {
    valid: finalObs.status !== 'QUARANTINED',
    provenance,
    claim,
    observation: finalObs,
  };
}

