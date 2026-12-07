// ACSA SEC-003/004 & Phase 3 KMS: AES-256-GCM KEK/DEK Envelope Encryption,
// Paper vs Live Key-Ring Isolation, Key Rotation & Offline M-of-N Recovery Shards
import crypto from 'crypto';

export type KeyRingScope = 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';

export interface EnvelopeAadContext {
  orgId: string;
  providerId: string;
  keyVersion: string;
  scope?: KeyRingScope;
}

export interface EncryptedEnvelopePayload {
  alg: 'AES-256-GCM';
  keyVersion: string;
  scope?: KeyRingScope;
  aadDigest: string;
  wrappedDekB64: string;
  wrapIvB64: string;
  wrapTagB64: string;
  dataIvB64: string;
  dataTagB64: string;
  ciphertextB64: string;
  encryptedAtIso: string;
}

export interface OfflineRecoveryBundle {
  bundleId: string;
  alg: 'AES-256-GCM';
  thresholdK: number;
  totalSharesN: number;
  sharesHex: string[];
  envelope: EncryptedEnvelopePayload;
  checksumSha256: string;
  createdAtIso: string;
}

export function isMasterKekConfigured(scope: KeyRingScope = 'PAPER_RESEARCH'): boolean {
  const hex =
    scope === 'LIVE_PRODUCTION'
      ? process.env.ATLAS_LIVE_MASTER_KEK_HEX?.trim()
      : process.env.ATLAS_PAPER_MASTER_KEK_HEX?.trim();
  return Boolean(hex && /^[0-9a-fA-F]{64}$/.test(hex));
}

function resolveMasterKek(overrideKekHex?: string, scope: KeyRingScope = 'PAPER_RESEARCH'): Buffer {
  const candidateHex =
    overrideKekHex !== undefined
      ? overrideKekHex.trim()
      : scope === 'LIVE_PRODUCTION'
      ? process.env.ATLAS_LIVE_MASTER_KEK_HEX?.trim()
      : process.env.ATLAS_PAPER_MASTER_KEK_HEX?.trim();
  if (candidateHex && /^[0-9a-fA-F]{64}$/.test(candidateHex)) {
    return Buffer.from(candidateHex, 'hex');
  }
  const envVarName =
    scope === 'LIVE_PRODUCTION' ? 'ATLAS_LIVE_MASTER_KEK_HEX' : 'ATLAS_PAPER_MASTER_KEK_HEX';
  throw new Error(
    `MASTER_KEK_NOT_CONFIGURED: Missing or invalid 64-hex-character KEK for ${scope}. Configure ${envVarName}.`
  );
}

function canonicalAadBuffer(ctx: EnvelopeAadContext): Buffer {
  const scopePart = ctx.scope ? `|scope=${ctx.scope}` : '';
  const canonical = `org=${ctx.orgId.trim()}|provider=${ctx.providerId.trim()}|ver=${ctx.keyVersion.trim()}${scopePart}`;
  return Buffer.from(canonical, 'utf8');
}

export function encryptWithEnvelope(
  plaintext: string,
  aad: EnvelopeAadContext,
  options: { masterKekHex?: string; nowIso?: string } = {}
): EncryptedEnvelopePayload {
  if (!aad.orgId || !aad.providerId || !aad.keyVersion) {
    throw new Error('ENVELOPE_AAD_REQUIRED: orgId, providerId, and keyVersion must be non-empty.');
  }
  const kek = resolveMasterKek(options.masterKekHex, aad.scope ?? 'PAPER_RESEARCH');
  const dek = crypto.randomBytes(32);
  const aadBuf = canonicalAadBuffer(aad);
  const aadDigest = crypto.createHash('sha256').update(aadBuf).digest('hex');

  // 1. Wrap 256-bit DEK with Master KEK using AES-256-GCM + AAD
  const wrapIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv('aes-256-gcm', kek, wrapIv);
  wrapCipher.setAAD(aadBuf);
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();

  // 2. Encrypt plaintext with DEK using AES-256-GCM + 96-bit IV + AAD
  const dataIv = crypto.randomBytes(12);
  const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
  dataCipher.setAAD(aadBuf);
  const ciphertext = Buffer.concat([
    dataCipher.update(Buffer.from(plaintext, 'utf8')),
    dataCipher.final(),
  ]);
  const dataTag = dataCipher.getAuthTag();

  dek.fill(0);

  return {
    alg: 'AES-256-GCM',
    keyVersion: aad.keyVersion,
    ...(aad.scope ? { scope: aad.scope } : {}),
    aadDigest,
    wrappedDekB64: wrappedDek.toString('base64'),
    wrapIvB64: wrapIv.toString('base64'),
    wrapTagB64: wrapTag.toString('base64'),
    dataIvB64: dataIv.toString('base64'),
    dataTagB64: dataTag.toString('base64'),
    ciphertextB64: ciphertext.toString('base64'),
    encryptedAtIso: options.nowIso ?? new Date().toISOString(),
  };
}

export function decryptWithEnvelope(
  envelope: EncryptedEnvelopePayload,
  expectedAad: EnvelopeAadContext,
  options: { masterKekHex?: string } = {}
): string {
  if (envelope.alg !== 'AES-256-GCM') {
    throw new Error(`UNSUPPORTED_ENVELOPE_ALG: ${String(envelope.alg)}`);
  }
  if (envelope.scope && expectedAad.scope && envelope.scope !== expectedAad.scope) {
    throw new Error(
      `KEYRING_SCOPE_ISOLATION_VIOLATION: Envelope scope ${envelope.scope} rejected in ${expectedAad.scope} context.`
    );
  }
  const kek = resolveMasterKek(options.masterKekHex, expectedAad.scope ?? envelope.scope ?? 'PAPER_RESEARCH');
  const aadBuf = canonicalAadBuffer(expectedAad);
  const expectedAadDigest = crypto.createHash('sha256').update(aadBuf).digest('hex');
  if (typeof envelope.aadDigest !== 'string' || !/^[0-9a-fA-F]{64}$/.test(envelope.aadDigest)) {
    throw new Error('ENVELOPE_AAD_MISMATCH: Context binding verification failed.');
  }
  const expectedBuf = Buffer.from(expectedAadDigest, 'hex');
  const providedBuf = Buffer.from(envelope.aadDigest, 'hex');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new Error('ENVELOPE_AAD_MISMATCH: Context binding verification failed.');
  }

  // 1. Unwrap DEK
  const wrapDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    kek,
    Buffer.from(envelope.wrapIvB64, 'base64')
  );
  wrapDecipher.setAAD(aadBuf);
  wrapDecipher.setAuthTag(Buffer.from(envelope.wrapTagB64, 'base64'));
  const dek = Buffer.concat([
    wrapDecipher.update(Buffer.from(envelope.wrappedDekB64, 'base64')),
    wrapDecipher.final(),
  ]);

  try {
    // 2. Decrypt ciphertext with unwrapped DEK
    const dataDecipher = crypto.createDecipheriv(
      'aes-256-gcm',
      dek,
      Buffer.from(envelope.dataIvB64, 'base64')
    );
    dataDecipher.setAAD(aadBuf);
    dataDecipher.setAuthTag(Buffer.from(envelope.dataTagB64, 'base64'));
    const plaintextBuf = Buffer.concat([
      dataDecipher.update(Buffer.from(envelope.ciphertextB64, 'base64')),
      dataDecipher.final(),
    ]);
    return plaintextBuf.toString('utf8');
  } finally {
    dek.fill(0);
  }
}

export function rotateEnvelopeKek(
  envelope: EncryptedEnvelopePayload,
  aad: EnvelopeAadContext,
  oldKekHex: string,
  newKekHex: string,
  newKeyVersion: string
): EncryptedEnvelopePayload {
  const plaintext = decryptWithEnvelope(envelope, aad, { masterKekHex: oldKekHex });
  return encryptWithEnvelope(
    plaintext,
    { ...aad, keyVersion: newKeyVersion },
    { masterKekHex: newKekHex }
  );
}

/**
 * Seals a cold-custody recovery payload encrypted with an ephemeral recovery KEK split into N XOR shards.
 * All N shards are required in XOR custody (thresholdK == totalSharesN) to reconstruct the recovery KEK cleanly.
 */
export function sealOfflineRecoveryBundle(params: {
  secretPayload: string;
  orgId: string;
  totalSharesN?: number;
  nowIso?: string;
}): OfflineRecoveryBundle {
  const rawN = Number(params.totalSharesN);
  const n = Number.isFinite(rawN) ? Math.max(2, Math.min(5, Math.round(rawN))) : 3;
  const recoveryKek = crypto.randomBytes(32);
  const recoveryKekHex = recoveryKek.toString('hex');
  const envelope = encryptWithEnvelope(
    params.secretPayload,
    {
      orgId: params.orgId,
      providerId: 'OFFLINE_CUSTODY_RECOVERY',
      keyVersion: 'recovery-v1',
      scope: 'LIVE_PRODUCTION',
    },
    { masterKekHex: recoveryKekHex, nowIso: params.nowIso }
  );

  const shares: Buffer[] = [];
  const runningXor = Buffer.alloc(32, 0);
  for (let i = 0; i < n - 1; i++) {
    const share = crypto.randomBytes(32);
    shares.push(share);
    for (let b = 0; b < 32; b++) {
      runningXor[b] ^= share[b];
    }
  }
  const finalShare = Buffer.alloc(32);
  for (let b = 0; b < 32; b++) {
    finalShare[b] = recoveryKek[b] ^ runningXor[b];
  }
  shares.push(finalShare);
  recoveryKek.fill(0);

  const checksumSha256 = crypto
    .createHash('sha256')
    .update(params.secretPayload, 'utf8')
    .digest('hex');

  return {
    bundleId: `RCV-${checksumSha256.slice(0, 8).toUpperCase()}`,
    alg: 'AES-256-GCM',
    thresholdK: n,
    totalSharesN: n,
    sharesHex: shares.map((s) => s.toString('hex')),
    envelope,
    checksumSha256,
    createdAtIso: params.nowIso ?? new Date().toISOString(),
  };
}

export function openOfflineRecoveryBundle(
  bundle: OfflineRecoveryBundle,
  providedSharesHex: string[],
  orgId: string
): string {
  if (providedSharesHex.length < bundle.thresholdK) {
    throw new Error(
      `OFFLINE_RECOVERY_INSUFFICIENT_SHARDS: Received ${providedSharesHex.length}/${bundle.thresholdK} required custody shards.`
    );
  }
  const reconstructed = Buffer.alloc(32, 0);
  for (const hex of providedSharesHex) {
    const buf = Buffer.from(hex, 'hex');
    if (buf.length !== 32) {
      throw new Error('OFFLINE_RECOVERY_INVALID_SHARD_LENGTH');
    }
    for (let b = 0; b < 32; b++) {
      reconstructed[b] ^= buf[b];
    }
  }
  const kekHex = reconstructed.toString('hex');
  reconstructed.fill(0);
  const plaintext = decryptWithEnvelope(
    bundle.envelope,
    {
      orgId,
      providerId: 'OFFLINE_CUSTODY_RECOVERY',
      keyVersion: 'recovery-v1',
      scope: 'LIVE_PRODUCTION',
    },
    { masterKekHex: kekHex }
  );
  const digest = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  if (digest !== bundle.checksumSha256) {
    throw new Error('OFFLINE_RECOVERY_CHECKSUM_MISMATCH');
  }
  return plaintext;
}

