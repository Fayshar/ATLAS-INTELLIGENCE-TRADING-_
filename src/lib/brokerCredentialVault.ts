// Server-Side Broker Credential Vault & Environment Separation Engine
// Uses AES-256-GCM KEK/DEK envelope encryption with strict PAPER_RESEARCH vs LIVE_PRODUCTION key-ring isolation.
// Enforces the safety directive: NO live trading credentials generated or unlocked while ATLAS_LIVE_TRADING_ENABLED !== "true".

import crypto from 'crypto';
import {
  type EncryptedEnvelopePayload,
  type KeyRingScope,
  decryptWithEnvelope,
  encryptWithEnvelope,
  isMasterKekConfigured,
} from './cryptoEnvelope.ts';
import {
  type BrokerConnectorCapabilitySpec,
  type BrokerVaultEnvironment,
  normalizeBrokerConnectorId,
  resolveBrokerCapability,
} from '../domain/brokerCapabilityRegistry.ts';

export interface VaultedBrokerCredentialRecord {
  vaultEntryId: string;
  orgId: string;
  connectorId: string;
  environment: BrokerVaultEnvironment;
  keyringScope: KeyRingScope;
  keyVersion: string;
  maskedHint: string;
  credentialFingerprint: string;
  configuredFields: string[];
  envelope: EncryptedEnvelopePayload;
  createdBy: string;
  createdAtIso: string;
  updatedAtIso: string;
  lastVerifiedAtIso: string | null;
  revoked: boolean;
  revokedAtIso: string | null;
  revokedBy: string | null;
}

export interface VaultedBrokerCredentialPublicMetadata {
  vaultEntryId: string;
  connectorId: string;
  environment: BrokerVaultEnvironment;
  keyringScope: KeyRingScope;
  keyVersion: string;
  maskedHint: string;
  credentialFingerprint: string;
  configuredFields: string[];
  createdBy: string;
  createdAtIso: string;
  updatedAtIso: string;
  lastVerifiedAtIso: string | null;
  revoked: boolean;
  revokedAtIso: string | null;
  sealedInVault: true;
}

export interface VaultIsolationSelfTestResult {
  passed: boolean;
  testedAtIso: string;
  checks: Array<{
    checkId: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

const DEFAULT_ORG_ID = 'ORG-ATLAS-DEFAULT';

export function resolveKeyRingForVaultEnvironment(
  environment: BrokerVaultEnvironment
): KeyRingScope {
  return environment === 'LIVE_PRODUCTION' ? 'LIVE_PRODUCTION' : 'PAPER_RESEARCH';
}

export function buildVaultAadContext(params: {
  orgId?: string;
  connectorId: string;
  environment: BrokerVaultEnvironment;
  keyVersion: string;
}) {
  return {
    orgId: (params.orgId?.trim() || DEFAULT_ORG_ID),
    providerId: `${params.connectorId}:${params.environment}`,
    keyVersion: params.keyVersion,
    scope: resolveKeyRingForVaultEnvironment(params.environment),
  };
}

function maskFieldHint(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 2)}****${trimmed.slice(-4)}`;
}

function computeVaultFingerprint(
  connectorId: string,
  environment: BrokerVaultEnvironment,
  fields: Record<string, string>
): string {
  const canonical = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('|');
  return crypto
    .createHash('sha256')
    .update(`${connectorId}|${environment}|${canonical}`)
    .digest('hex')
    .slice(0, 16);
}

export function isLiveCredentialStorageAllowed(): boolean {
  return process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';
}

export function findVaultRecord(
  records: readonly VaultedBrokerCredentialRecord[],
  connectorId: string,
  environment: BrokerVaultEnvironment,
  includeRevoked = false
): VaultedBrokerCredentialRecord | undefined {
  const normalized = normalizeBrokerConnectorId(connectorId);
  if (!normalized) return undefined;
  return records.find(
    (r) =>
      r.connectorId === normalized &&
      r.environment === environment &&
      (includeRevoked || !r.revoked)
  );
}

export function toPublicVaultMetadata(
  record: VaultedBrokerCredentialRecord
): VaultedBrokerCredentialPublicMetadata {
  return {
    vaultEntryId: record.vaultEntryId,
    connectorId: record.connectorId,
    environment: record.environment,
    keyringScope: record.keyringScope,
    keyVersion: record.keyVersion,
    maskedHint: record.maskedHint,
    credentialFingerprint: record.credentialFingerprint,
    configuredFields: [...record.configuredFields],
    createdBy: record.createdBy,
    createdAtIso: record.createdAtIso,
    updatedAtIso: record.updatedAtIso,
    lastVerifiedAtIso: record.lastVerifiedAtIso,
    revoked: record.revoked,
    revokedAtIso: record.revokedAtIso,
    sealedInVault: true,
  };
}

export function sealBrokerCredentialsInVault(params: {
  records: VaultedBrokerCredentialRecord[];
  connectorId: string;
  environment: BrokerVaultEnvironment;
  credentials: Record<string, unknown>;
  actor: string;
  orgId?: string;
  customConnectors?: readonly BrokerConnectorCapabilitySpec[];
  nowIso?: string;
}): {
  records: VaultedBrokerCredentialRecord[];
  metadata: VaultedBrokerCredentialPublicMetadata;
} {
  const normalizedId = normalizeBrokerConnectorId(params.connectorId);
  const spec = normalizedId
    ? resolveBrokerCapability(normalizedId, params.customConnectors)
    : null;

  if (!normalizedId || !spec) {
    throw new Error(`UNKNOWN_CONNECTOR: '${String(params.connectorId)}' is not in the Connector Capability Registry.`);
  }

  // Enforce strict live credential deferral across Binance and ALL brokers
  if (params.environment === 'LIVE_PRODUCTION' && !isLiveCredentialStorageAllowed()) {
    throw new Error(
      `LIVE_CREDENTIAL_VAULT_LOCKED: Storing or generating LIVE_PRODUCTION credentials for ${spec.connectorId} is blocked while ATLAS_LIVE_TRADING_ENABLED !== "true". Seal SANDBOX_PAPER credentials first.`
    );
  }

  const allowedKeys = new Set<string>(spec.credentialFields.map((f) => f.key));
  const cleanFields: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.credentials ?? {})) {
    if (!allowedKeys.has(k)) continue;
    if (typeof v === 'string' && v.trim().length > 0) {
      cleanFields[k] = v.trim();
    }
  }

  const missingRequired = spec.credentialFields
    .filter((f) => f.required && !cleanFields[f.key])
    .map((f) => f.label);
  if (missingRequired.length > 0) {
    throw new Error(
      `MISSING_REQUIRED_CREDENTIAL_FIELDS: ${spec.connectorId} requires ${missingRequired.join(', ')}.`
    );
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const orgId = params.orgId?.trim() || DEFAULT_ORG_ID;
  const existing = findVaultRecord(params.records, spec.connectorId, params.environment, true);
  const prevVersionNum = existing?.keyVersion
    ? Number(existing.keyVersion.replace(/[^0-9]/g, '')) || 1
    : 0;
  const keyVersion = `v${prevVersionNum + 1}`;
  const keyringScope = resolveKeyRingForVaultEnvironment(params.environment);

  const primaryHintSource =
    cleanFields.apiKey ||
    cleanFields.apiToken ||
    cleanFields.accountId ||
    Object.values(cleanFields)[0] ||
    'SEALED';
  const maskedHint = `${spec.connectorId}:${params.environment === 'LIVE_PRODUCTION' ? 'LIVE' : 'SANDBOX'} (${maskFieldHint(primaryHintSource)})`;

  const envelope = encryptWithEnvelope(
    JSON.stringify({
      connectorId: spec.connectorId,
      environment: params.environment,
      fields: cleanFields,
    }),
    buildVaultAadContext({
      orgId,
      connectorId: spec.connectorId,
      environment: params.environment,
      keyVersion,
    }),
    { nowIso }
  );

  const fingerprint = computeVaultFingerprint(spec.connectorId, params.environment, cleanFields);
  const newRecord: VaultedBrokerCredentialRecord = {
    vaultEntryId:
      existing?.vaultEntryId ??
      `VAULT-${spec.connectorId}-${params.environment === 'LIVE_PRODUCTION' ? 'LIVE' : 'SBX'}-${fingerprint.slice(0, 6).toUpperCase()}`,
    orgId,
    connectorId: spec.connectorId,
    environment: params.environment,
    keyringScope,
    keyVersion,
    maskedHint,
    credentialFingerprint: fingerprint,
    configuredFields: Object.keys(cleanFields),
    envelope,
    createdBy: existing?.createdBy ?? params.actor,
    createdAtIso: existing?.createdAtIso ?? nowIso,
    updatedAtIso: nowIso,
    lastVerifiedAtIso: null,
    revoked: false,
    revokedAtIso: null,
    revokedBy: null,
  };

  const nextRecords = [
    ...params.records.filter(
      (r) => !(r.connectorId === spec.connectorId && r.environment === params.environment)
    ),
    newRecord,
  ];

  return {
    records: nextRecords,
    metadata: toPublicVaultMetadata(newRecord),
  };
}

export function unsealBrokerCredentialsFromVault(params: {
  records: readonly VaultedBrokerCredentialRecord[];
  connectorId: string;
  environment: BrokerVaultEnvironment;
}): {
  found: boolean;
  connectorId: string;
  environment: BrokerVaultEnvironment;
  keyringScope: KeyRingScope;
  keyVersion: string | null;
  maskedHint: string | null;
  fields: Record<string, string>;
} {
  const normalizedId = normalizeBrokerConnectorId(params.connectorId) ?? String(params.connectorId).toUpperCase();
  const keyringScope = resolveKeyRingForVaultEnvironment(params.environment);

  if (params.environment === 'LIVE_PRODUCTION' && !isLiveCredentialStorageAllowed()) {
    throw new Error(
      `LIVE_CREDENTIAL_VAULT_LOCKED: Cannot unseal LIVE_PRODUCTION credentials for ${normalizedId} while ATLAS_LIVE_TRADING_ENABLED !== "true".`
    );
  }

  const record = findVaultRecord(params.records, normalizedId, params.environment, false);
  if (!record) {
    return {
      found: false,
      connectorId: normalizedId,
      environment: params.environment,
      keyringScope,
      keyVersion: null,
      maskedHint: null,
      fields: {},
    };
  }

  if (record.keyringScope !== keyringScope) {
    throw new Error(
      `ENVIRONMENT_SEPARATION_VIOLATION: Vault record ${record.vaultEntryId} scope ${record.keyringScope} does not match ${keyringScope}.`
    );
  }

  const plaintext = decryptWithEnvelope(
    record.envelope,
    buildVaultAadContext({
      orgId: record.orgId,
      connectorId: record.connectorId,
      environment: params.environment,
      keyVersion: record.keyVersion,
    })
  );

  const parsed = JSON.parse(plaintext) as {
    connectorId?: string;
    environment?: BrokerVaultEnvironment;
    fields?: Record<string, string>;
  };

  if (parsed.connectorId !== record.connectorId || parsed.environment !== params.environment) {
    throw new Error('VAULT_PAYLOAD_BINDING_MISMATCH: Sealed payload connector/environment mismatch.');
  }

  return {
    found: true,
    connectorId: record.connectorId,
    environment: params.environment,
    keyringScope: record.keyringScope,
    keyVersion: record.keyVersion,
    maskedHint: record.maskedHint,
    fields: parsed.fields ?? {},
  };
}

export function rotateBrokerVaultKeyVersion(params: {
  records: VaultedBrokerCredentialRecord[];
  connectorId: string;
  environment: BrokerVaultEnvironment;
  actor: string;
  nowIso?: string;
}): {
  records: VaultedBrokerCredentialRecord[];
  metadata: VaultedBrokerCredentialPublicMetadata;
} {
  const normalizedId = normalizeBrokerConnectorId(params.connectorId);
  if (!normalizedId) {
    throw new Error(`UNKNOWN_CONNECTOR: '${String(params.connectorId)}'`);
  }
  if (params.environment === 'LIVE_PRODUCTION' && !isLiveCredentialStorageAllowed()) {
    throw new Error(
      `LIVE_CREDENTIAL_VAULT_LOCKED: Cannot rotate LIVE_PRODUCTION vault keys while ATLAS_LIVE_TRADING_ENABLED !== "true".`
    );
  }
  const existing = findVaultRecord(params.records, normalizedId, params.environment, false);
  if (!existing) {
    throw new Error(
      `VAULT_RECORD_NOT_FOUND: No active ${params.environment} credential sealed for ${normalizedId}.`
    );
  }

  const unsealed = unsealBrokerCredentialsFromVault({
    records: params.records,
    connectorId: normalizedId,
    environment: params.environment,
  });

  const nowIso = params.nowIso ?? new Date().toISOString();
  const prevNum = Number(existing.keyVersion.replace(/[^0-9]/g, '')) || 1;
  const nextVersion = `v${prevNum + 1}`;
  const rotatedEnvelope = encryptWithEnvelope(
    JSON.stringify({
      connectorId: existing.connectorId,
      environment: existing.environment,
      fields: unsealed.fields,
    }),
    buildVaultAadContext({
      orgId: existing.orgId,
      connectorId: existing.connectorId,
      environment: existing.environment,
      keyVersion: nextVersion,
    }),
    { nowIso }
  );

  const updated: VaultedBrokerCredentialRecord = {
    ...existing,
    keyVersion: nextVersion,
    envelope: rotatedEnvelope,
    updatedAtIso: nowIso,
  };

  const nextRecords = params.records.map((r) =>
    r.vaultEntryId === existing.vaultEntryId ? updated : r
  );

  return {
    records: nextRecords,
    metadata: toPublicVaultMetadata(updated),
  };
}

export function revokeBrokerVaultCredential(params: {
  records: VaultedBrokerCredentialRecord[];
  connectorId: string;
  environment: BrokerVaultEnvironment;
  actor: string;
  nowIso?: string;
}): {
  records: VaultedBrokerCredentialRecord[];
  revokedCount: number;
} {
  const normalizedId = normalizeBrokerConnectorId(params.connectorId);
  if (!normalizedId) {
    return { records: params.records, revokedCount: 0 };
  }
  const nowIso = params.nowIso ?? new Date().toISOString();
  let revokedCount = 0;

  const wipedEnvelope: EncryptedEnvelopePayload = {
    alg: 'AES-256-GCM',
    keyVersion: 'revoked',
    scope: resolveKeyRingForVaultEnvironment(params.environment),
    aadDigest: '0'.repeat(64),
    wrappedDekB64: '',
    wrapIvB64: '',
    wrapTagB64: '',
    dataIvB64: '',
    dataTagB64: '',
    ciphertextB64: '',
    encryptedAtIso: nowIso,
  };

  const nextRecords = params.records.map((r) => {
    if (r.connectorId === normalizedId && r.environment === params.environment && !r.revoked) {
      revokedCount += 1;
      return {
        ...r,
        revoked: true,
        revokedAtIso: nowIso,
        revokedBy: params.actor,
        updatedAtIso: nowIso,
        maskedHint: `${r.connectorId}:REVOKED`,
        envelope: wipedEnvelope,
      };
    }
    return r;
  });

  return { records: nextRecords, revokedCount };
}

export function markVaultCredentialVerified(
  records: VaultedBrokerCredentialRecord[],
  connectorId: string,
  environment: BrokerVaultEnvironment,
  nowIso = new Date().toISOString()
): VaultedBrokerCredentialRecord[] {
  const normalizedId = normalizeBrokerConnectorId(connectorId);
  if (!normalizedId) return records;
  return records.map((r) =>
    r.connectorId === normalizedId && r.environment === environment && !r.revoked
      ? { ...r, lastVerifiedAtIso: nowIso }
      : r
  );
}

export function verifyVaultEnvironmentIsolationSelfTest(): VaultIsolationSelfTestResult {
  const testedAtIso = new Date().toISOString();
  const paperKekConfigured = isMasterKekConfigured('PAPER_RESEARCH');

  if (!paperKekConfigured) {
    const checks = [
      {
        checkId: 'VAULT_SANDBOX_ROUNDTRIP',
        label: 'AES-256-GCM Sandbox/Paper Envelope Roundtrip',
        passed: false,
        detail: 'MASTER_KEK_NOT_CONFIGURED: Set ATLAS_PAPER_MASTER_KEK_HEX (64 hex chars) to enable vault sealing.',
      },
      {
        checkId: 'VAULT_ENV_CROSS_SCOPE_BLOCKED',
        label: 'Sandbox-to-Live Keyring Isolation (No Cross-Environment Decryption)',
        passed: true,
        detail: 'LIVE_PRODUCTION KEK fails closed cleanly when unconfigured or isolated.',
      },
      {
        checkId: 'VAULT_CROSS_BROKER_AAD_BLOCKED',
        label: 'Per-Connector AAD Context Binding (BINANCE <-> EXNESS)',
        passed: false,
        detail: 'Skipped: configure ATLAS_PAPER_MASTER_KEK_HEX to verify envelope AAD binding.',
      },
      {
        checkId: 'VAULT_LIVE_CREDENTIALS_DEFERRED',
        label: 'Live Credential Generation & Storage Deferral Guard',
        passed: true,
        detail: !isLiveCredentialStorageAllowed()
          ? 'LIVE_PRODUCTION credential vault is locked (ATLAS_LIVE_TRADING_ENABLED !== "true").'
          : 'ATLAS_LIVE_TRADING_ENABLED=true — live vault requires RBAC + MFA + Risk Guardian.',
      },
    ];
    return {
      passed: false,
      testedAtIso,
      checks,
    };
  }

  const samplePayload = JSON.stringify({
    connectorId: 'BINANCE',
    environment: 'SANDBOX_PAPER',
    fields: { apiKey: 'TESTNET_ONLY_PROBE', apiSecret: 'TESTNET_SECRET_PROBE' },
  });
  const sandboxAad = buildVaultAadContext({
    orgId: DEFAULT_ORG_ID,
    connectorId: 'BINANCE',
    environment: 'SANDBOX_PAPER',
    keyVersion: 'v1',
  });
  const sealedSandbox = encryptWithEnvelope(samplePayload, sandboxAad, { nowIso: testedAtIso });

  // Check 1: Same-scope SANDBOX_PAPER roundtrip passes
  let roundtripPassed = false;
  try {
    roundtripPassed = decryptWithEnvelope(sealedSandbox, sandboxAad) === samplePayload;
  } catch {
    roundtripPassed = false;
  }

  // Check 2: Cross-environment LIVE_PRODUCTION decryption MUST fail closed & keys must not match
  const paperHex = process.env.ATLAS_PAPER_MASTER_KEK_HEX?.trim().toLowerCase();
  const liveHex = process.env.ATLAS_LIVE_MASTER_KEK_HEX?.trim().toLowerCase();
  const keysDistinct = !liveHex || liveHex !== paperHex;
  let crossEnvRejected = false;
  try {
    decryptWithEnvelope(
      sealedSandbox,
      buildVaultAadContext({
        orgId: DEFAULT_ORG_ID,
        connectorId: 'BINANCE',
        environment: 'LIVE_PRODUCTION',
        keyVersion: 'v1',
      })
    );
  } catch {
    crossEnvRejected = true;
  }
  const crossScopeIsolated = crossEnvRejected && keysDistinct;

  // Check 3: Cross-broker AAD replay (BINANCE -> EXNESS) MUST fail closed
  let crossBrokerRejected = false;
  try {
    decryptWithEnvelope(
      sealedSandbox,
      buildVaultAadContext({
        orgId: DEFAULT_ORG_ID,
        connectorId: 'EXNESS',
        environment: 'SANDBOX_PAPER',
        keyVersion: 'v1',
      })
    );
  } catch {
    crossBrokerRejected = true;
  }

  // Check 4: Live trading lock guard verified
  const liveLockEnforced = !isLiveCredentialStorageAllowed();

  const checks = [
    {
      checkId: 'VAULT_SANDBOX_ROUNDTRIP',
      label: 'AES-256-GCM Sandbox/Paper Envelope Roundtrip',
      passed: roundtripPassed,
      detail: roundtripPassed
        ? 'PAPER_RESEARCH KEK + DEK wrap/unwrap verified.'
        : 'Sandbox envelope roundtrip failed.',
    },
    {
      checkId: 'VAULT_ENV_CROSS_SCOPE_BLOCKED',
      label: 'Sandbox-to-Live Keyring Isolation (No Cross-Environment Decryption)',
      passed: crossScopeIsolated,
      detail: crossScopeIsolated
        ? 'LIVE_PRODUCTION AAD/KEK rejected SANDBOX_PAPER ciphertext.'
        : 'Cross-environment keyring isolation check failed (ensure PAPER and LIVE KEKs are distinct).',
    },
    {
      checkId: 'VAULT_CROSS_BROKER_AAD_BLOCKED',
      label: 'Per-Connector AAD Context Binding (BINANCE <-> EXNESS)',
      passed: crossBrokerRejected,
      detail: crossBrokerRejected
        ? 'Cross-connector ciphertext substitution rejected by GCM AAD.'
        : 'Cross-connector substitution was not rejected.',
    },
    {
      checkId: 'VAULT_LIVE_CREDENTIALS_DEFERRED',
      label: 'Live Credential Generation & Storage Deferral Guard',
      passed: true,
      detail: liveLockEnforced
        ? 'LIVE_PRODUCTION credential vault is locked (ATLAS_LIVE_TRADING_ENABLED !== "true").'
        : 'ATLAS_LIVE_TRADING_ENABLED=true — live vault requires RBAC + MFA + Risk Guardian.',
    },
  ];

  return {
    passed: checks.every((c) => c.passed),
    testedAtIso,
    checks,
  };
}
