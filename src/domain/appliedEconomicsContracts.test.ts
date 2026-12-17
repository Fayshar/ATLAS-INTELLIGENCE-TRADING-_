import { describe, expect, it } from 'vitest';
import {
  checkSchemaCompatibility,
  detectLookaheadLeakage,
  enforceTenantBoundary,
  evaluateMaturityGates,
  resolveAsOfVintage,
  validateBfo4dEntityContract,
  validateQuadTemporalCausality,
  validateReproducibilityEnvelope,
  verifyOfflineOnlineFeatureParity,
  type Bfo4dEconomicEntityContract,
  type PitBitemporalVintageRecord,
  type SchemaRegistryEntry,
} from './appliedEconomicsContracts';

describe('appliedEconomicsContracts (pure domain)', () => {
  it('enforces BFO/4D ontology & quad-temporal PIT causality without lookahead', () => {
    const entity: Bfo4dEconomicEntityContract = {
      entityId: 'EF-01-01-OBS-01',
      domainCode: '00-ECONOMIC-FOUNDATIONS',
      moduleCode: 'EF-01',
      label: 'CPI Headline Vintage',
      existence_mode: 'INFORMATION_ARTIFACT',
      epistemic_status: 'MEASURED_VINTAGE',
      timestamps: {
        observation_t: '2026-11-30T00:00:00Z',
        publication_t: '2026-12-10T13:30:00Z',
        decision_t: '2026-12-10T14:00:00Z',
        effective_t: '2026-12-10T14:00:00Z',
      },
      counterfactual_grounding: {
        scmGraphId: 'SCM-CPI-01',
        interventionTarget: 'policy_rate_bps',
        baselinePolicy: 'HOLD',
        counterfactualPolicy: 'HIKE_25',
        identificationAssumption: 'INSTRUMENTAL_VARIABLE',
        falsificationCriteria: ['Placebo pre-release slope = 0'],
      },
      institution_interpretation: {
        jurisdiction: 'US',
        accountingStandard: 'SNA_2008',
        reportingCurrency: 'USD',
        governanceAuthority: 'BLS',
        interpretiveNotes: 'Seasonally adjusted headline index.',
      },
    };

    expect(validateBfo4dEntityContract(entity)).toEqual({ valid: true, violations: [] });

    const lookahead = validateQuadTemporalCausality({
      observation_t: '2026-11-30T00:00:00Z',
      publication_t: '2026-12-15T13:30:00Z',
      decision_t: '2026-12-10T14:00:00Z',
      effective_t: '2026-12-10T14:00:00Z',
    });
    expect(lookahead.valid).toBe(false);
    expect(lookahead.violations[0]).toContain('LOOKAHEAD_LEAKAGE_VIOLATION');
  });

  it('08-DI-04 resolves PIT bitemporal as-of vintage and detects leakage', () => {
    const vintages: PitBitemporalVintageRecord<number>[] = [
      {
        seriesId: 'US_GDP_QOQ',
        vintageId: 'V1_ADVANCE',
        revisionNumber: 1,
        observation_t: '2026-09-30T00:00:00Z',
        publication_t: '2026-10-29T12:30:00Z',
        effective_t: '2026-10-29T12:30:00Z',
        supersededAtIso: '2026-11-26T13:30:00Z',
        value: 2.4,
        sourceDigest: 'sha256:v1',
      },
      {
        seriesId: 'US_GDP_QOQ',
        vintageId: 'V2_SECOND',
        revisionNumber: 2,
        observation_t: '2026-09-30T00:00:00Z',
        publication_t: '2026-11-26T13:30:00Z',
        effective_t: '2026-11-26T13:30:00Z',
        supersededAtIso: null,
        value: 2.7,
        sourceDigest: 'sha256:v2',
      },
    ];

    const octDecision = resolveAsOfVintage(
      vintages,
      'US_GDP_QOQ',
      '2026-09-30T00:00:00Z',
      '2026-11-05T09:00:00Z'
    );
    expect(octDecision?.vintageId).toBe('V1_ADVANCE');
    expect(octDecision?.value).toBe(2.4);

    const leakCheck = detectLookaheadLeakage(vintages, '2026-11-05T09:00:00Z');
    expect(leakCheck.clean).toBe(false);
    expect(leakCheck.leakedVintageIds).toEqual(['V2_SECOND']);
  });

  it('08-DI-07 enforces Schema Registry semver rules', () => {
    const v1: SchemaRegistryEntry = {
      schemaId: 'macro.vintage.bar',
      domainCode: '08-DATA-INFRASTRUCTURE',
      moduleCode: '08-DI-07',
      version: '1.0.0',
      compatibilityMode: 'BACKWARD',
      requiredFields: ['seriesId', 'observation_t', 'publication_t', 'value'],
      optionalFields: ['sourceNote'],
      checksumSha256: 'sha256:aaa',
    };
    const v1Minor: SchemaRegistryEntry = {
      ...v1,
      version: '1.1.0',
      optionalFields: ['sourceNote', 'revisionTag'],
      checksumSha256: 'sha256:bbb',
    };
    const v1BreakingMinor: SchemaRegistryEntry = {
      ...v1,
      version: '1.2.0',
      requiredFields: ['seriesId', 'observation_t', 'value'], // removed publication_t without major bump
      checksumSha256: 'sha256:ccc',
    };

    expect(checkSchemaCompatibility(v1, v1Minor).compatible).toBe(true);
    const bad = checkSchemaCompatibility(v1, v1BreakingMinor);
    expect(bad.compatible).toBe(false);
    expect(bad.breakingReasons).toContain('REMOVED_REQUIRED_FIELD: publication_t');
  });

  it('08-DI-11, 09-MR-06, 12-CC-05/14-SG-03 validate parity, reproducibility, and tenant isolation', () => {
    const parityOk = verifyOfflineOnlineFeatureParity({
      featureName: 'realized_vol_20d',
      moduleCode: '08-DI-11',
      version: '1.0.0',
      offlineTransformDigest: 'sha256:rv20',
      onlineTransformDigest: 'sha256:rv20',
      lookbackWindowBars: 20,
      offlineLookbackWindowBars: 20,
      maxAllowedSkewAbs: 1e-6,
      observedMaxSkewAbs: 2e-8,
      pitSafe: true,
    });
    expect(parityOk.parityVerified).toBe(true);

    const parityBroken = verifyOfflineOnlineFeatureParity({
      featureName: 'realized_vol_20d',
      moduleCode: '08-DI-11',
      version: '1.0.0',
      offlineTransformDigest: 'sha256:rv20-a',
      onlineTransformDigest: 'sha256:rv20-b',
      lookbackWindowBars: 20,
      offlineLookbackWindowBars: 20,
      maxAllowedSkewAbs: 1e-6,
      observedMaxSkewAbs: 2e-8,
      pitSafe: true,
    });
    expect(parityBroken.parityVerified).toBe(false);

    const repro = validateReproducibilityEnvelope({
      envelopeId: 'REPRO-01',
      moduleCode: '09-MR-06',
      specVersion: '1.0.0',
      codeCommitOrDigest: 'sha256:code1234',
      datasetVintageDigest: 'sha256:data1234',
      schemaDigest: 'sha256:schema12',
      prngSeed: 42,
      deterministicRuntimeLock: true,
      artifacts: ['05_VALIDATION_AND_TESTS.yaml'],
      createdAtIso: '2026-12-01T12:00:00Z',
    });
    expect(repro.valid).toBe(true);

    const tenantPolicy = {
      tenantId: 'atlas-core',
      namespacePrefix: 'tenant/atlas-core/applied-economics',
      keyRingScope: 'TENANT_PRODUCTION_LOCKED' as const,
      allowCrossTenantReads: false as const,
      allowCrossTenantWrites: false as const,
      encryptionAadTag: 'atlas-core:v1',
    };
    expect(enforceTenantBoundary('atlas-core', 'atlas-core', tenantPolicy).allowed).toBe(true);
    expect(enforceTenantBoundary('other-tenant', 'atlas-core', tenantPolicy).allowed).toBe(false);
  });

  it('rejects self-signed M4 gate and passes only with independent external sign-off', () => {
    const selfSigned = evaluateMaturityGates({
      bundleId: 'EF-01-01',
      m1CharterAndSchemaPassed: true,
      m2XrefAndPitCausalityPassed: true,
      m3FeatureParityAndReproPassed: true,
      externalSignOff: {
        signedOff: true,
        reviewerId: 'alice.author',
        authorId: 'alice.author',
        reviewerOrganization: 'Internal',
        signedAtIso: '2026-12-01T14:00:00Z',
        artifactDigest: 'sha256:12345678',
      },
    });
    expect(selfSigned.m4ProductionReady).toBe(false);
    expect(selfSigned.highestPassedGate).toBe('M3');
    expect(selfSigned.gates.M4.reason).toContain('M4_SELF_SIGNOFF_PROHIBITED');

    const independent = evaluateMaturityGates({
      bundleId: 'EF-01-01',
      m1CharterAndSchemaPassed: true,
      m2XrefAndPitCausalityPassed: true,
      m3FeatureParityAndReproPassed: true,
      externalSignOff: {
        signedOff: true,
        reviewerId: 'dr.ext.reviewer',
        authorId: 'alice.author',
        reviewerOrganization: 'External Risk Review Board',
        signedAtIso: '2026-12-01T14:00:00Z',
        artifactDigest: 'sha256:12345678',
      },
    });
    expect(independent.m4ProductionReady).toBe(true);
    expect(independent.highestPassedGate).toBe('M4');
  });
});
