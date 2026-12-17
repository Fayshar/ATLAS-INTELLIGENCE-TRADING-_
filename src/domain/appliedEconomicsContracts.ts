// Pure Domain Layer — ATLAS Advanced Applied Economics Contracts
// BFO/4D Ontology, Quad-Temporal PIT Causality, Schema Registry Semver,
// Offline===Online Feature Store Parity, Reproducibility Envelope, Multi-Tenancy, & M1-M4 Gates
// Zero I/O, Zero process.env, Zero framework dependencies.

export type BfoExistenceMode =
  | 'ENDURANT'
  | 'PERDURANT'
  | 'DISPOSITION'
  | 'ROLE'
  | 'QUALITY'
  | 'INFORMATION_ARTIFACT';

export type EpistemicStatus =
  | 'OBSERVED_FACT'
  | 'MEASURED_VINTAGE'
  | 'ESTIMATED_POSTERIOR'
  | 'COUNTERFACTUAL_SYNTHETIC'
  | 'POLICY_NORMATIVE';

export interface QuadTemporalCoordinate {
  decision_t: string;
  observation_t: string;
  publication_t: string;
  effective_t: string;
}

export interface CounterfactualGrounding {
  scmGraphId: string;
  interventionTarget: string;
  baselinePolicy: string;
  counterfactualPolicy: string;
  identificationAssumption: 'UNCONFOUNDEDNESS' | 'INSTRUMENTAL_VARIABLE' | 'DIFF_IN_DIFF' | 'RDD' | 'SYNTHETIC_CONTROL';
  falsificationCriteria: string[];
}

export interface InstitutionInterpretation {
  jurisdiction: string;
  accountingStandard: 'IFRS' | 'US_GAAP' | 'SNA_2008' | 'BPM6' | 'BASEL_III';
  reportingCurrency: string;
  governanceAuthority: string;
  interpretiveNotes: string;
}

export interface Bfo4dEconomicEntityContract {
  entityId: string;
  domainCode: string;
  moduleCode: string;
  label: string;
  existence_mode: BfoExistenceMode;
  epistemic_status: EpistemicStatus;
  timestamps: QuadTemporalCoordinate;
  counterfactual_grounding: CounterfactualGrounding;
  institution_interpretation: InstitutionInterpretation;
}

export interface CausalityAuditResult {
  valid: boolean;
  violations: string[];
}

function parseIsoMs(iso: string): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Enforces ex-ante point-in-time causality across the 4-timestamp tuple:
 * - observation_t <= publication_t (cannot publish a measurement before it is observed)
 * - publication_t <= decision_t (cannot use unpublished future revisions at decision_t)
 * - effective_t must be a valid ISO timestamp
 */
export function validateQuadTemporalCausality(coords: QuadTemporalCoordinate): CausalityAuditResult {
  const violations: string[] = [];
  const obsMs = parseIsoMs(coords.observation_t);
  const pubMs = parseIsoMs(coords.publication_t);
  const decMs = parseIsoMs(coords.decision_t);
  const effMs = parseIsoMs(coords.effective_t);

  if (obsMs === null) violations.push('INVALID_OBSERVATION_T');
  if (pubMs === null) violations.push('INVALID_PUBLICATION_T');
  if (decMs === null) violations.push('INVALID_DECISION_T');
  if (effMs === null) violations.push('INVALID_EFFECTIVE_T');

  if (obsMs !== null && pubMs !== null && obsMs > pubMs) {
    violations.push(`CAUSAL_ORDER_VIOLATION: observation_t (${coords.observation_t}) > publication_t (${coords.publication_t})`);
  }
  if (pubMs !== null && decMs !== null && pubMs > decMs) {
    violations.push(`LOOKAHEAD_LEAKAGE_VIOLATION: publication_t (${coords.publication_t}) > decision_t (${coords.decision_t})`);
  }

  return { valid: violations.length === 0, violations };
}

export function validateBfo4dEntityContract(entity: Bfo4dEconomicEntityContract): CausalityAuditResult {
  const causal = validateQuadTemporalCausality(entity.timestamps);
  const violations = [...causal.violations];
  if (!entity.entityId.trim()) violations.push('MISSING_ENTITY_ID');
  if (!entity.counterfactual_grounding.scmGraphId.trim()) violations.push('MISSING_COUNTERFACTUAL_SCM');
  if (entity.counterfactual_grounding.falsificationCriteria.length === 0) {
    violations.push('MISSING_FALSIFICATION_CRITERIA');
  }
  if (!entity.institution_interpretation.jurisdiction.trim()) {
    violations.push('MISSING_INSTITUTION_JURISDICTION');
  }
  return { valid: violations.length === 0, violations };
}

// ---------------------------------------------------------------------------
// 08-DI-04: Point-in-Time (PIT) Bitemporal Vintage Data Store Contract
// ---------------------------------------------------------------------------

export interface PitBitemporalVintageRecord<T = number> {
  seriesId: string;
  vintageId: string;
  revisionNumber: number;
  observation_t: string;
  publication_t: string;
  effective_t: string;
  supersededAtIso: string | null;
  value: T;
  sourceDigest: string;
}

export function resolveAsOfVintage<T>(
  records: readonly PitBitemporalVintageRecord<T>[],
  seriesId: string,
  observation_t: string,
  decision_t: string
): PitBitemporalVintageRecord<T> | null {
  const decisionMs = parseIsoMs(decision_t);
  const targetObsMs = parseIsoMs(observation_t);
  if (decisionMs === null || targetObsMs === null) return null;

  const eligible = records.filter((r) => {
    if (r.seriesId !== seriesId) return false;
    const obsMs = parseIsoMs(r.observation_t);
    const pubMs = parseIsoMs(r.publication_t);
    if (obsMs === null || pubMs === null) return false;
    return obsMs === targetObsMs && pubMs <= decisionMs;
  });

  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const pubDiff = (parseIsoMs(b.publication_t) ?? 0) - (parseIsoMs(a.publication_t) ?? 0);
    if (pubDiff !== 0) return pubDiff;
    return b.revisionNumber - a.revisionNumber;
  });
  return eligible[0];
}

export function detectLookaheadLeakage<T>(
  usedRecords: readonly PitBitemporalVintageRecord<T>[],
  decision_t: string
): { clean: boolean; leakedVintageIds: string[] } {
  const decisionMs = parseIsoMs(decision_t);
  if (decisionMs === null) {
    return { clean: false, leakedVintageIds: usedRecords.map((r) => r.vintageId) };
  }
  const leaked = usedRecords
    .filter((r) => {
      const pubMs = parseIsoMs(r.publication_t);
      return pubMs === null || pubMs > decisionMs;
    })
    .map((r) => r.vintageId);
  return { clean: leaked.length === 0, leakedVintageIds: leaked };
}

// ---------------------------------------------------------------------------
// 08-DI-07: Schema Registry & Semantic Versioning (Semver)
// ---------------------------------------------------------------------------

export interface SemverTuple {
  major: number;
  minor: number;
  patch: number;
}

export interface SchemaRegistryEntry {
  schemaId: string;
  domainCode: string;
  moduleCode: string; // e.g. '08-DI-07'
  version: string;
  compatibilityMode: 'BACKWARD' | 'FORWARD' | 'FULL';
  requiredFields: readonly string[];
  optionalFields: readonly string[];
  checksumSha256: string;
}

export function parseSemver(version: string): SemverTuple | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function checkSchemaCompatibility(
  previous: SchemaRegistryEntry,
  next: SchemaRegistryEntry
): { compatible: boolean; breakingReasons: string[] } {
  const prevVer = parseSemver(previous.version);
  const nextVer = parseSemver(next.version);
  const breakingReasons: string[] = [];

  if (!prevVer || !nextVer) {
    return { compatible: false, breakingReasons: ['INVALID_SEMVER_FORMAT'] };
  }
  if (
    nextVer.major < prevVer.major ||
    (nextVer.major === prevVer.major && nextVer.minor < prevVer.minor) ||
    (nextVer.major === prevVer.major && nextVer.minor === prevVer.minor && nextVer.patch < prevVer.patch)
  ) {
    breakingReasons.push(`VERSION_REGRESSION: ${next.version} < ${previous.version}`);
  }

  const prevRequired = new Set(previous.requiredFields);
  const nextAll = new Set([...next.requiredFields, ...next.optionalFields]);
  for (const field of prevRequired) {
    if (!nextAll.has(field)) {
      breakingReasons.push(`REMOVED_REQUIRED_FIELD: ${field}`);
    }
  }
  for (const field of next.requiredFields) {
    if (!prevRequired.has(field)) {
      breakingReasons.push(`NEW_REQUIRED_FIELD_ADDED: ${field}`);
    }
  }

  if (breakingReasons.length > 0 && nextVer.major === prevVer.major) {
    breakingReasons.push('BREAKING_CHANGE_REQUIRES_MAJOR_VERSION_BUMP');
  }

  return {
    compatible: breakingReasons.length === 0 || nextVer.major > prevVer.major,
    breakingReasons,
  };
}

// ---------------------------------------------------------------------------
// 08-DI-11: Offline === Online Feature Store Parity Contract
// ---------------------------------------------------------------------------

export interface FeatureParityContract {
  featureName: string;
  moduleCode: '08-DI-11';
  version: string;
  offlineTransformDigest: string;
  onlineTransformDigest: string;
  lookbackWindowBars: number;
  offlineLookbackWindowBars: number;
  maxAllowedSkewAbs: number;
  observedMaxSkewAbs: number;
  pitSafe: boolean;
}

export function verifyOfflineOnlineFeatureParity(contract: FeatureParityContract): {
  parityVerified: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (contract.offlineTransformDigest !== contract.onlineTransformDigest) {
    reasons.push('TRANSFORM_DIGEST_MISMATCH: offline !== online transform hash');
  }
  if (contract.lookbackWindowBars !== contract.offlineLookbackWindowBars) {
    reasons.push('LOOKBACK_WINDOW_MISMATCH');
  }
  if (contract.observedMaxSkewAbs > contract.maxAllowedSkewAbs) {
    reasons.push(
      `TRAIN_SERVE_SKEW_EXCEEDED: ${contract.observedMaxSkewAbs} > ${contract.maxAllowedSkewAbs}`
    );
  }
  if (!contract.pitSafe) {
    reasons.push('PIT_SAFETY_NOT_CERTIFIED');
  }
  return { parityVerified: reasons.length === 0, reasons };
}

// ---------------------------------------------------------------------------
// 09-MR-06: Reproducibility Envelope Contract
// ---------------------------------------------------------------------------

export interface ReproducibilityEnvelope {
  envelopeId: string;
  moduleCode: '09-MR-06';
  specVersion: string;
  codeCommitOrDigest: string;
  datasetVintageDigest: string;
  schemaDigest: string;
  prngSeed: number;
  deterministicRuntimeLock: boolean;
  artifacts: readonly string[];
  createdAtIso: string;
}

export function validateReproducibilityEnvelope(env: ReproducibilityEnvelope): {
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (!env.codeCommitOrDigest.trim()) reasons.push('MISSING_CODE_DIGEST');
  if (!env.datasetVintageDigest.trim()) reasons.push('MISSING_DATASET_VINTAGE_DIGEST');
  if (!env.schemaDigest.trim()) reasons.push('MISSING_SCHEMA_DIGEST');
  if (!Number.isInteger(env.prngSeed)) reasons.push('INVALID_PRNG_SEED');
  if (!env.deterministicRuntimeLock) reasons.push('DETERMINISTIC_RUNTIME_LOCK_REQUIRED');
  if (env.artifacts.length === 0) reasons.push('EMPTY_ARTIFACT_MANIFEST');
  if (parseIsoMs(env.createdAtIso) === null) reasons.push('INVALID_CREATED_AT_ISO');
  return { valid: reasons.length === 0, reasons };
}

// ---------------------------------------------------------------------------
// 12-CC-05 / 14-SG-03: Multi-Tenancy Isolation Policy
// ---------------------------------------------------------------------------

export interface TenantIsolationPolicy {
  tenantId: string;
  namespacePrefix: string;
  keyRingScope: 'TENANT_SANDBOX' | 'TENANT_PRODUCTION_LOCKED';
  allowCrossTenantReads: false;
  allowCrossTenantWrites: false;
  encryptionAadTag: string;
}

export function enforceTenantBoundary(
  actorTenantId: string,
  targetTenantId: string,
  policy: TenantIsolationPolicy
): { allowed: boolean; reason: string } {
  if (!actorTenantId.trim() || !targetTenantId.trim()) {
    return { allowed: false, reason: 'TENANT_ID_REQUIRED' };
  }
  if (actorTenantId !== policy.tenantId || targetTenantId !== policy.tenantId) {
    return {
      allowed: false,
      reason: `CROSS_TENANT_ACCESS_DENIED: actor=${actorTenantId} target=${targetTenantId} policy=${policy.tenantId}`,
    };
  }
  if (!policy.namespacePrefix.startsWith(`tenant/${policy.tenantId}`)) {
    return { allowed: false, reason: 'INVALID_TENANT_NAMESPACE_PREFIX' };
  }
  return { allowed: true, reason: 'TENANT_BOUNDARY_VERIFIED' };
}

// ---------------------------------------------------------------------------
// Maturity Gates M1-M4 (External Sign-Off Strictly Required at M4)
// ---------------------------------------------------------------------------

export type MaturityGateId = 'M1' | 'M2' | 'M3' | 'M4';

export interface ExternalM4SignOff {
  signedOff: boolean;
  reviewerId: string;
  authorId: string;
  reviewerOrganization: string;
  signedAtIso: string;
  artifactDigest: string;
}

export interface MaturityGateEvidence {
  bundleId: string;
  m1CharterAndSchemaPassed: boolean;
  m2XrefAndPitCausalityPassed: boolean;
  m3FeatureParityAndReproPassed: boolean;
  externalSignOff: ExternalM4SignOff | null;
}

export interface MaturityGateEvaluation {
  bundleId: string;
  highestPassedGate: MaturityGateId | 'NONE';
  gates: {
    M1: { passed: boolean; label: string; reason: string };
    M2: { passed: boolean; label: string; reason: string };
    M3: { passed: boolean; label: string; reason: string };
    M4: { passed: boolean; label: string; reason: string };
  };
  m4ProductionReady: boolean;
}

export function evaluateMaturityGates(evidence: MaturityGateEvidence): MaturityGateEvaluation {
  const m1 = Boolean(evidence.m1CharterAndSchemaPassed);
  const m2 = m1 && Boolean(evidence.m2XrefAndPitCausalityPassed);
  const m3 = m2 && Boolean(evidence.m3FeatureParityAndReproPassed);

  let m4 = false;
  let m4Reason = 'External M4 sign-off missing.';
  if (!m3) {
    m4Reason = 'Prerequisite M1-M3 gates must pass before M4 external sign-off.';
  } else if (evidence.externalSignOff) {
    const ext = evidence.externalSignOff;
    const isDistinctReviewer =
      ext.reviewerId.trim().length > 0 &&
      ext.authorId.trim().length > 0 &&
      ext.reviewerId.trim().toLowerCase() !== ext.authorId.trim().toLowerCase();
    const validTime = parseIsoMs(ext.signedAtIso) !== null;
    const validDigest = ext.artifactDigest.trim().length >= 8;
    if (ext.signedOff && isDistinctReviewer && validTime && validDigest && ext.reviewerOrganization.trim().length > 0) {
      m4 = true;
      m4Reason = `M4 external sign-off verified by ${ext.reviewerId} (${ext.reviewerOrganization}) at ${ext.signedAtIso}.`;
    } else if (!isDistinctReviewer) {
      m4Reason = 'M4_SELF_SIGNOFF_PROHIBITED: external reviewerId must differ from authorId.';
    } else {
      m4Reason = 'M4 external sign-off metadata incomplete or unsigned.';
    }
  }

  const highestPassedGate: MaturityGateId | 'NONE' = m4
    ? 'M4'
    : m3
    ? 'M3'
    : m2
    ? 'M2'
    : m1
    ? 'M1'
    : 'NONE';

  return {
    bundleId: evidence.bundleId,
    highestPassedGate,
    gates: {
      M1: {
        passed: m1,
        label: 'M1 · Charter, Taxonomy & Schema Compliance',
        reason: m1 ? 'Charter and BFO/4D schema checks passed.' : 'M1 schema or charter incomplete.',
      },
      M2: {
        passed: m2,
        label: 'M2 · Cross-Reference DAG & PIT Bitemporal Causality',
        reason: m2 ? 'Cross-domain DAG and PIT causal ordering verified.' : 'M2 DAG or PIT causality failed.',
      },
      M3: {
        passed: m3,
        label: 'M3 · Offline===Online Parity & Reproducibility Envelope',
        reason: m3 ? 'Feature parity and reproducibility envelope certified.' : 'M3 parity or reproducibility missing.',
      },
      M4: {
        passed: m4,
        label: 'M4 · Independent External Sign-Off Gate',
        reason: m4Reason,
      },
    },
    m4ProductionReady: m4,
  };
}
