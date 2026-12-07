// Server-Side Operator Identity (KYC) & WebAuthn Biometric (Fingerprint/Passkey) Verification Engine
import crypto from 'crypto';
import {
  type GovernmentIdType,
  type IdentityVerificationCheck,
  type OperatorCountryCode,
  type OperatorIdentitySubmission,
  validateOperatorIdentity,
} from '../domain/operatorVerification.ts';
import {
  type EncryptedEnvelopePayload,
  decryptWithEnvelope,
  encryptWithEnvelope,
} from './cryptoEnvelope.ts';

export interface StoredOperatorIdentityRecord {
  status: 'VERIFIED';
  fullName: string;
  nationality: OperatorCountryCode;
  idType: GovernmentIdType;
  maskedIdHint: string;
  maskedTinHint: string | null;
  idDigestSha256: string;
  birthYear: number;
  idExpiryDate: string | null;
  hasPhoneOnFile: boolean;
  verifiedAtIso: string;
  checks: IdentityVerificationCheck[];
  keyVersion: string;
  encryptedEnvelope: EncryptedEnvelopePayload;
}

export interface StoredWebAuthnCredential {
  credentialIdB64Url: string;
  deviceLabel: string;
  alg: number;
  publicKeyPem: string;
  signCount: number;
  userVerified: boolean;
  transports: string[];
  registeredAtIso: string;
  lastVerifiedAtIso: string | null;
}

export interface StoredOperatorVerificationRecord {
  subjectKey: string;
  uid: string;
  email: string;
  identity: StoredOperatorIdentityRecord | null;
  webauthnCredentials: StoredWebAuthnCredential[];
  lastBiometricVerifiedAtIso: string | null;
  lastBiometricMethod: 'WEBAUTHN_FINGERPRINT' | 'TOTP_AUTHENTICATOR' | null;
  updatedAtIso: string;
}

export interface PublicOperatorVerificationView {
  subjectKey: string;
  email: string;
  identity: {
    verified: boolean;
    fullName: string;
    nationality: OperatorCountryCode;
    idType: GovernmentIdType;
    maskedIdHint: string;
    maskedTinHint: string | null;
    birthYear: number;
    idExpiryDate: string | null;
    hasPhoneOnFile: boolean;
    verifiedAtIso: string;
    checks: IdentityVerificationCheck[];
  } | null;
  biometric: {
    registeredCount: number;
    verified: boolean;
    lastVerifiedAtIso: string | null;
    lastMethod: 'WEBAUTHN_FINGERPRINT' | 'TOTP_AUTHENTICATOR' | null;
    credentials: Array<{
      credentialId: string;
      deviceLabel: string;
      alg: number;
      userVerified: boolean;
      signCount: number;
      transports: string[];
      registeredAtIso: string;
      lastVerifiedAtIso: string | null;
    }>;
  };
  updatedAtIso: string | null;
}

export interface WebAuthnChallengeEntry {
  challengeB64Url: string;
  subjectKey: string;
  purpose: 'register' | 'authenticate';
  rpId: string;
  expectedOrigin: string | null;
  expiresAtMs: number;
}

export function resolveOperatorSubjectKey(email?: string | null, uid?: string | null): string {
  const cleanEmail = email?.trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) {
    return cleanEmail;
  }
  return uid?.trim() || 'anonymous-operator';
}

export function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export function bufferToBase64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

// --- Minimal Deterministic CBOR Decoder (for WebAuthn attestationObject & COSE keys) ---
function readCborUint(buf: Buffer, offset: number, additional: number): { value: number; nextOffset: number } {
  if (additional < 24) return { value: additional, nextOffset: offset };
  if (additional === 24) return { value: buf.readUInt8(offset), nextOffset: offset + 1 };
  if (additional === 25) return { value: buf.readUInt16BE(offset), nextOffset: offset + 2 };
  if (additional === 26) return { value: buf.readUInt32BE(offset), nextOffset: offset + 4 };
  if (additional === 27) {
    const val = Number(buf.readBigUInt64BE(offset));
    return { value: val, nextOffset: offset + 8 };
  }
  throw new Error(`CBOR_UNSUPPORTED_INT_ADDITIONAL_${additional}`);
}

export function decodeCborItem(buf: Buffer, startOffset = 0): { value: unknown; nextOffset: number } {
  if (startOffset >= buf.length) {
    throw new Error('CBOR_UNEXPECTED_EOF');
  }
  const initial = buf[startOffset];
  const major = initial >> 5;
  const additional = initial & 0x1f;
  let offset = startOffset + 1;

  if (major === 0) {
    const r = readCborUint(buf, offset, additional);
    return { value: r.value, nextOffset: r.nextOffset };
  }
  if (major === 1) {
    const r = readCborUint(buf, offset, additional);
    return { value: -1 - r.value, nextOffset: r.nextOffset };
  }
  if (major === 2) {
    const r = readCborUint(buf, offset, additional);
    const slice = buf.subarray(r.nextOffset, r.nextOffset + r.value);
    if (slice.length !== r.value) throw new Error('CBOR_BYTES_TRUNCATED');
    return { value: Buffer.from(slice), nextOffset: r.nextOffset + r.value };
  }
  if (major === 3) {
    const r = readCborUint(buf, offset, additional);
    const slice = buf.subarray(r.nextOffset, r.nextOffset + r.value);
    if (slice.length !== r.value) throw new Error('CBOR_TEXT_TRUNCATED');
    return { value: slice.toString('utf8'), nextOffset: r.nextOffset + r.value };
  }
  if (major === 4) {
    const r = readCborUint(buf, offset, additional);
    offset = r.nextOffset;
    const arr: unknown[] = [];
    for (let i = 0; i < r.value; i++) {
      const item = decodeCborItem(buf, offset);
      arr.push(item.value);
      offset = item.nextOffset;
    }
    return { value: arr, nextOffset: offset };
  }
  if (major === 5) {
    const r = readCborUint(buf, offset, additional);
    offset = r.nextOffset;
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < r.value; i++) {
      const k = decodeCborItem(buf, offset);
      const v = decodeCborItem(buf, k.nextOffset);
      map.set(k.value, v.value);
      offset = v.nextOffset;
    }
    return { value: map, nextOffset: offset };
  }
  if (major === 7) {
    if (additional === 20) return { value: false, nextOffset: offset };
    if (additional === 21) return { value: true, nextOffset: offset };
    if (additional === 22) return { value: null, nextOffset: offset };
    if (additional === 23) return { value: undefined, nextOffset: offset };
  }
  throw new Error(`CBOR_UNSUPPORTED_MAJOR_${major}_${additional}`);
}

export function coseKeyToPublicKeyPem(coseBytes: Buffer): { pem: string; alg: number } {
  const decoded = decodeCborItem(coseBytes, 0).value;
  if (!(decoded instanceof Map)) {
    throw new Error('WEBAUTHN_INVALID_COSE_KEY');
  }
  const kty = decoded.get(1);
  const alg = typeof decoded.get(3) === 'number' ? (decoded.get(3) as number) : -7;

  // EC2 (P-256, ES256)
  if (kty === 2) {
    const crv = decoded.get(-1);
    const x = decoded.get(-2);
    const y = decoded.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('WEBAUTHN_UNSUPPORTED_EC2_CURVE');
    }
    const p256Prefix = Buffer.from(
      '3059301306072a8648ce3d020106082a8648ce3d030107034200',
      'hex'
    );
    const spkiDer = Buffer.concat([p256Prefix, Buffer.from([0x04]), x, y]);
    const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return { pem: keyObj.export({ type: 'spki', format: 'pem' }).toString(), alg };
  }

  // OKP (Ed25519, EdDSA)
  if (kty === 1) {
    const crv = decoded.get(-1);
    const x = decoded.get(-2);
    if (crv !== 6 || !Buffer.isBuffer(x) || x.length !== 32) {
      throw new Error('WEBAUTHN_UNSUPPORTED_OKP_CURVE');
    }
    const edPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const spkiDer = Buffer.concat([edPrefix, x]);
    const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return { pem: keyObj.export({ type: 'spki', format: 'pem' }).toString(), alg };
  }

  throw new Error(`WEBAUTHN_UNSUPPORTED_COSE_KTY_${String(kty)}`);
}

export interface ParsedAuthenticatorData {
  rpIdHash: Buffer;
  flags: number;
  userPresent: boolean;
  userVerified: boolean;
  attestedCredentialIncluded: boolean;
  signCount: number;
  credentialId?: Buffer;
  cosePublicKeyBytes?: Buffer;
}

export function parseAuthenticatorData(authData: Buffer): ParsedAuthenticatorData {
  if (authData.length < 37) {
    throw new Error('WEBAUTHN_AUTHDATA_TOO_SHORT');
  }
  const rpIdHash = authData.subarray(0, 32);
  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const attestedCredentialIncluded = (flags & 0x40) !== 0;
  const signCount = authData.readUInt32BE(33);

  let credentialId: Buffer | undefined;
  let cosePublicKeyBytes: Buffer | undefined;

  if (attestedCredentialIncluded) {
    if (authData.length < 55) {
      throw new Error('WEBAUTHN_ATTESTED_DATA_TRUNCATED');
    }
    const credIdLen = authData.readUInt16BE(53);
    const credEnd = 55 + credIdLen;
    if (authData.length < credEnd) {
      throw new Error('WEBAUTHN_CREDENTIAL_ID_TRUNCATED');
    }
    credentialId = Buffer.from(authData.subarray(55, credEnd));
    cosePublicKeyBytes = Buffer.from(authData.subarray(credEnd));
  }

  return {
    rpIdHash,
    flags,
    userPresent,
    userVerified,
    attestedCredentialIncluded,
    signCount,
    credentialId,
    cosePublicKeyBytes,
  };
}

export class OperatorVerificationManager {
  private readonly challenges = new Map<string, WebAuthnChallengeEntry>();

  public issueWebAuthnChallenge(params: {
    subjectKey: string;
    purpose: 'register' | 'authenticate';
    rpId: string;
    expectedOrigin: string | null;
    ttlMs?: number;
  }): WebAuthnChallengeEntry {
    const now = Date.now();
    for (const [k, v] of this.challenges.entries()) {
      if (v.expiresAtMs <= now) this.challenges.delete(k);
    }
    const challengeB64Url = bufferToBase64Url(crypto.randomBytes(32));
    const entry: WebAuthnChallengeEntry = {
      challengeB64Url,
      subjectKey: params.subjectKey,
      purpose: params.purpose,
      rpId: params.rpId,
      expectedOrigin: params.expectedOrigin,
      expiresAtMs: now + (params.ttlMs ?? 5 * 60_000),
    };
    this.challenges.set(challengeB64Url, entry);
    return entry;
  }

  private consumeMatchingChallenge(
    challengeB64Url: string,
    subjectKey: string,
    purpose: 'register' | 'authenticate'
  ): WebAuthnChallengeEntry {
    const entry = this.challenges.get(challengeB64Url);
    if (!entry) {
      throw new Error('WEBAUTHN_CHALLENGE_NOT_FOUND: Challenge expired, missing, or already consumed.');
    }
    this.challenges.delete(challengeB64Url);
    if (entry.expiresAtMs <= Date.now()) {
      throw new Error('WEBAUTHN_CHALLENGE_EXPIRED: Biometric challenge expired. Retry verification.');
    }
    if (entry.subjectKey !== subjectKey || entry.purpose !== purpose) {
      throw new Error('WEBAUTHN_CHALLENGE_BINDING_MISMATCH: Challenge does not match current operator session.');
    }
    return entry;
  }

  private verifyClientDataAndOrigin(params: {
    clientDataJSONB64Url: string;
    expectedType: 'webauthn.create' | 'webauthn.get';
    subjectKey: string;
    purpose: 'register' | 'authenticate';
    requestOrigin: string | null;
  }): { challengeEntry: WebAuthnChallengeEntry; clientDataBuf: Buffer } {
    const clientDataBuf = base64UrlToBuffer(params.clientDataJSONB64Url);
    let parsed: { type?: string; challenge?: string; origin?: string };
    try {
      parsed = JSON.parse(clientDataBuf.toString('utf8')) as {
        type?: string;
        challenge?: string;
        origin?: string;
      };
    } catch {
      throw new Error('WEBAUTHN_INVALID_CLIENT_DATA_JSON');
    }
    if (parsed.type !== params.expectedType) {
      throw new Error(`WEBAUTHN_INVALID_TYPE: Expected ${params.expectedType}, received ${String(parsed.type)}.`);
    }
    if (typeof parsed.challenge !== 'string' || !parsed.challenge) {
      throw new Error('WEBAUTHN_MISSING_CHALLENGE');
    }
    const challengeEntry = this.consumeMatchingChallenge(
      parsed.challenge,
      params.subjectKey,
      params.purpose
    );

    if (typeof parsed.origin !== 'string' || !parsed.origin) {
      throw new Error('WEBAUTHN_MISSING_ORIGIN');
    }
    let originUrl: URL;
    try {
      originUrl = new URL(parsed.origin);
    } catch {
      throw new Error('WEBAUTHN_MALFORMED_ORIGIN');
    }
    const isLocalOrigin =
      originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
    if (originUrl.protocol !== 'https:' && !isLocalOrigin) {
      throw new Error('WEBAUTHN_INSECURE_ORIGIN: HTTPS is required for biometric verification.');
    }
    if (challengeEntry.expectedOrigin && parsed.origin !== challengeEntry.expectedOrigin) {
      throw new Error(
        `WEBAUTHN_ORIGIN_MISMATCH: Origin ${parsed.origin} does not match session origin ${challengeEntry.expectedOrigin}.`
      );
    }
    if (params.requestOrigin && parsed.origin !== params.requestOrigin) {
      throw new Error('WEBAUTHN_REQUEST_ORIGIN_MISMATCH');
    }
    if (
      originUrl.hostname !== challengeEntry.rpId &&
      !originUrl.hostname.endsWith(`.${challengeEntry.rpId}`)
    ) {
      throw new Error(`WEBAUTHN_RPID_ORIGIN_MISMATCH: ${originUrl.hostname} vs ${challengeEntry.rpId}`);
    }

    return { challengeEntry, clientDataBuf };
  }

  public verifyAndSaveOperatorIdentity(params: {
    store: Record<string, StoredOperatorVerificationRecord>;
    subjectKey: string;
    uid: string;
    email: string;
    orgId: string;
    submission: OperatorIdentitySubmission;
    hmacSecret: string;
    nowIso?: string;
  }): {
    record: StoredOperatorVerificationRecord;
    publicView: PublicOperatorVerificationView;
  } {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const validation = validateOperatorIdentity(params.submission, nowIso);
    if (!validation.valid || !validation.normalized || !validation.maskedIdHint) {
      throw new Error(`IDENTITY_VALIDATION_FAILED: ${validation.errors.join(' ')}`);
    }

    const norm = validation.normalized;
    const prev = params.store[params.subjectKey];
    const prevVersionNum = prev?.identity?.keyVersion
      ? Number(prev.identity.keyVersion.replace(/[^0-9]/g, '')) || 1
      : 0;
    const keyVersion = `id-v${prevVersionNum + 1}`;

    const encryptedEnvelope = encryptWithEnvelope(
      JSON.stringify({
        uid: params.uid,
        email: params.email,
        fullName: norm.fullName,
        nationality: norm.nationality,
        idType: norm.idType,
        idNumberNormalized: norm.idNumberNormalized,
        dateOfBirth: norm.dateOfBirth,
        idExpiryDate: norm.idExpiryDate,
        phoneNumberNormalized: norm.phoneNumberNormalized,
        taxIdTinNormalized: norm.taxIdTinNormalized,
        residentialAddress: norm.residentialAddress,
      }),
      {
        orgId: params.orgId || 'org-atlas-primary',
        providerId: `OPERATOR_IDENTITY_KYC:${params.subjectKey}`,
        keyVersion,
        scope: 'PAPER_RESEARCH',
      },
      { nowIso }
    );

    const idDigestSha256 = crypto
      .createHmac('sha256', params.hmacSecret)
      .update(`${norm.nationality}|${norm.idType}|${norm.idNumberNormalized}`)
      .digest('hex');

    const birthYear = Number(norm.dateOfBirth.slice(0, 4)) || 1990;

    const record: StoredOperatorVerificationRecord = {
      subjectKey: params.subjectKey,
      uid: params.uid,
      email: params.email,
      identity: {
        status: 'VERIFIED',
        fullName: norm.fullName,
        nationality: norm.nationality,
        idType: norm.idType,
        maskedIdHint: validation.maskedIdHint,
        maskedTinHint: validation.maskedTinHint,
        idDigestSha256,
        birthYear,
        idExpiryDate: norm.idExpiryDate,
        hasPhoneOnFile: Boolean(norm.phoneNumberNormalized),
        verifiedAtIso: nowIso,
        checks: validation.checks,
        keyVersion,
        encryptedEnvelope,
      },
      webauthnCredentials: prev?.webauthnCredentials ?? [],
      lastBiometricVerifiedAtIso: prev?.lastBiometricVerifiedAtIso ?? null,
      lastBiometricMethod: prev?.lastBiometricMethod ?? null,
      updatedAtIso: nowIso,
    };

    params.store[params.subjectKey] = record;

    return {
      record,
      publicView: toPublicOperatorVerificationView(record, params.subjectKey, params.email),
    };
  }

  public unsealOperatorIdentityForAuditCheck(
    record: StoredOperatorVerificationRecord,
    orgId: string
  ): Record<string, unknown> | null {
    if (!record.identity) return null;
    const raw = decryptWithEnvelope(record.identity.encryptedEnvelope, {
      orgId: orgId || 'org-atlas-primary',
      providerId: `OPERATOR_IDENTITY_KYC:${record.subjectKey}`,
      keyVersion: record.identity.keyVersion,
      scope: 'PAPER_RESEARCH',
    });
    return JSON.parse(raw) as Record<string, unknown>;
  }

  public verifyAndStoreWebAuthnRegistration(params: {
    store: Record<string, StoredOperatorVerificationRecord>;
    subjectKey: string;
    uid: string;
    email: string;
    credentialIdB64Url: string;
    clientDataJSONB64Url: string;
    attestationObjectB64Url?: string;
    authenticatorDataB64Url?: string;
    publicKeySpkiB64Url?: string;
    publicKeyAlg?: number;
    transports?: string[];
    deviceLabel?: string;
    requestOrigin: string | null;
    nowIso?: string;
  }): {
    credential: StoredWebAuthnCredential;
    publicView: PublicOperatorVerificationView;
  } {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const { challengeEntry } = this.verifyClientDataAndOrigin({
      clientDataJSONB64Url: params.clientDataJSONB64Url,
      expectedType: 'webauthn.create',
      subjectKey: params.subjectKey,
      purpose: 'register',
      requestOrigin: params.requestOrigin,
    });

    let authDataBuf: Buffer | null = null;
    if (params.attestationObjectB64Url) {
      const attObj = decodeCborItem(base64UrlToBuffer(params.attestationObjectB64Url), 0).value;
      if (!(attObj instanceof Map)) {
        throw new Error('WEBAUTHN_INVALID_ATTESTATION_OBJECT');
      }
      const rawAuthData = attObj.get('authData');
      if (!Buffer.isBuffer(rawAuthData)) {
        throw new Error('WEBAUTHN_MISSING_AUTHDATA');
      }
      authDataBuf = rawAuthData;
    } else if (params.authenticatorDataB64Url) {
      authDataBuf = base64UrlToBuffer(params.authenticatorDataB64Url);
    }

    if (!authDataBuf) {
      throw new Error('WEBAUTHN_MISSING_ATTESTATION_OR_AUTHDATA');
    }

    const parsedAuth = parseAuthenticatorData(authDataBuf);
    const expectedRpIdHash = crypto.createHash('sha256').update(challengeEntry.rpId, 'utf8').digest();
    if (!crypto.timingSafeEqual(parsedAuth.rpIdHash, expectedRpIdHash)) {
      throw new Error('WEBAUTHN_RPID_HASH_MISMATCH');
    }
    if (!parsedAuth.userPresent) {
      throw new Error('WEBAUTHN_USER_PRESENCE_REQUIRED');
    }

    let publicKeyPem: string;
    let alg = typeof params.publicKeyAlg === 'number' ? params.publicKeyAlg : -7;

    if (params.publicKeySpkiB64Url) {
      const spkiDer = base64UrlToBuffer(params.publicKeySpkiB64Url);
      const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
      publicKeyPem = keyObj.export({ type: 'spki', format: 'pem' }).toString();
    } else if (parsedAuth.cosePublicKeyBytes) {
      const parsedCose = coseKeyToPublicKeyPem(parsedAuth.cosePublicKeyBytes);
      publicKeyPem = parsedCose.pem;
      alg = parsedCose.alg;
    } else {
      throw new Error('WEBAUTHN_PUBLIC_KEY_MISSING: Browser did not supply SPKI or COSE public key.');
    }

    const credId = params.credentialIdB64Url?.trim()
      ? params.credentialIdB64Url.trim()
      : parsedAuth.credentialId
      ? bufferToBase64Url(parsedAuth.credentialId)
      : '';
    if (!credId) {
      throw new Error('WEBAUTHN_CREDENTIAL_ID_MISSING');
    }

    const label =
      typeof params.deviceLabel === 'string' && params.deviceLabel.trim()
        ? params.deviceLabel.trim().slice(0, 80)
        : 'Device Fingerprint / Biometric Passkey';

    const credential: StoredWebAuthnCredential = {
      credentialIdB64Url: credId,
      deviceLabel: label,
      alg,
      publicKeyPem,
      signCount: parsedAuth.signCount,
      userVerified: parsedAuth.userVerified,
      transports: Array.isArray(params.transports)
        ? params.transports.filter((t): t is string => typeof t === 'string').slice(0, 8)
        : ['internal'],
      registeredAtIso: nowIso,
      lastVerifiedAtIso: parsedAuth.userVerified ? nowIso : null,
    };

    const existing = params.store[params.subjectKey] ?? {
      subjectKey: params.subjectKey,
      uid: params.uid,
      email: params.email,
      identity: null,
      webauthnCredentials: [],
      lastBiometricVerifiedAtIso: null,
      lastBiometricMethod: null,
      updatedAtIso: nowIso,
    };

    const nextCreds = [
      ...existing.webauthnCredentials.filter((c) => c.credentialIdB64Url !== credId),
      credential,
    ];

    const updated: StoredOperatorVerificationRecord = {
      ...existing,
      uid: params.uid,
      email: params.email,
      webauthnCredentials: nextCreds,
      lastBiometricVerifiedAtIso: parsedAuth.userVerified
        ? nowIso
        : existing.lastBiometricVerifiedAtIso,
      lastBiometricMethod: parsedAuth.userVerified
        ? 'WEBAUTHN_FINGERPRINT'
        : existing.lastBiometricMethod,
      updatedAtIso: nowIso,
    };

    params.store[params.subjectKey] = updated;

    return {
      credential,
      publicView: toPublicOperatorVerificationView(updated, params.subjectKey, params.email),
    };
  }

  public verifyWebAuthnAssertion(params: {
    store: Record<string, StoredOperatorVerificationRecord>;
    subjectKey: string;
    credentialIdB64Url: string;
    clientDataJSONB64Url: string;
    authenticatorDataB64Url: string;
    signatureB64Url: string;
    requestOrigin: string | null;
    requireUserVerification?: boolean;
    nowIso?: string;
  }): {
    credential: StoredWebAuthnCredential;
    publicView: PublicOperatorVerificationView;
  } {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const { challengeEntry, clientDataBuf } = this.verifyClientDataAndOrigin({
      clientDataJSONB64Url: params.clientDataJSONB64Url,
      expectedType: 'webauthn.get',
      subjectKey: params.subjectKey,
      purpose: 'authenticate',
      requestOrigin: params.requestOrigin,
    });

    const record = params.store[params.subjectKey];
    const cred = record?.webauthnCredentials.find(
      (c) => c.credentialIdB64Url === params.credentialIdB64Url
    );
    if (!record || !cred) {
      throw new Error('WEBAUTHN_CREDENTIAL_NOT_REGISTERED');
    }

    const authDataBuf = base64UrlToBuffer(params.authenticatorDataB64Url);
    const parsedAuth = parseAuthenticatorData(authDataBuf);

    const expectedRpIdHash = crypto.createHash('sha256').update(challengeEntry.rpId, 'utf8').digest();
    if (!crypto.timingSafeEqual(parsedAuth.rpIdHash, expectedRpIdHash)) {
      throw new Error('WEBAUTHN_RPID_HASH_MISMATCH');
    }
    if (!parsedAuth.userPresent) {
      throw new Error('WEBAUTHN_USER_PRESENCE_REQUIRED');
    }
    if (params.requireUserVerification !== false && !parsedAuth.userVerified) {
      throw new Error(
        'WEBAUTHN_BIOMETRIC_UV_REQUIRED: Authenticator did not confirm biometric/PIN user verification.'
      );
    }

    if ((cred.signCount > 0 || parsedAuth.signCount > 0) && parsedAuth.signCount <= cred.signCount) {
      throw new Error('WEBAUTHN_SIGN_COUNT_REPLAY_DETECTED');
    }

    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
    const signatureBuf = base64UrlToBuffer(params.signatureB64Url);
    const publicKey = crypto.createPublicKey(cred.publicKeyPem);

    let sigValid = false;
    if (cred.alg === -8) {
      sigValid = crypto.verify(null, signedPayload, publicKey, signatureBuf);
    } else {
      sigValid = crypto.verify('sha256', signedPayload, publicKey, signatureBuf);
    }

    if (!sigValid) {
      throw new Error('WEBAUTHN_SIGNATURE_INVALID: Cryptographic biometric assertion failed.');
    }

    const updatedCred: StoredWebAuthnCredential = {
      ...cred,
      signCount: parsedAuth.signCount,
      userVerified: parsedAuth.userVerified,
      lastVerifiedAtIso: nowIso,
    };

    const updatedRecord: StoredOperatorVerificationRecord = {
      ...record,
      webauthnCredentials: record.webauthnCredentials.map((c) =>
        c.credentialIdB64Url === cred.credentialIdB64Url ? updatedCred : c
      ),
      lastBiometricVerifiedAtIso: nowIso,
      lastBiometricMethod: 'WEBAUTHN_FINGERPRINT',
      updatedAtIso: nowIso,
    };

    params.store[params.subjectKey] = updatedRecord;

    return {
      credential: updatedCred,
      publicView: toPublicOperatorVerificationView(updatedRecord, record.subjectKey, record.email),
    };
  }
}

export function toPublicOperatorVerificationView(
  record: StoredOperatorVerificationRecord | undefined,
  subjectKey: string,
  email: string
): PublicOperatorVerificationView {
  if (!record) {
    return {
      subjectKey,
      email,
      identity: null,
      biometric: {
        registeredCount: 0,
        verified: false,
        lastVerifiedAtIso: null,
        lastMethod: null,
        credentials: [],
      },
      updatedAtIso: null,
    };
  }

  return {
    subjectKey: record.subjectKey,
    email: record.email,
    identity: record.identity
      ? {
          verified: record.identity.status === 'VERIFIED',
          fullName: record.identity.fullName,
          nationality: record.identity.nationality,
          idType: record.identity.idType,
          maskedIdHint: record.identity.maskedIdHint,
          maskedTinHint: record.identity.maskedTinHint,
          birthYear: record.identity.birthYear,
          idExpiryDate: record.identity.idExpiryDate,
          hasPhoneOnFile: record.identity.hasPhoneOnFile,
          verifiedAtIso: record.identity.verifiedAtIso,
          checks: record.identity.checks,
        }
      : null,
    biometric: {
      registeredCount: record.webauthnCredentials.length,
      verified: Boolean(record.lastBiometricVerifiedAtIso),
      lastVerifiedAtIso: record.lastBiometricVerifiedAtIso,
      lastMethod: record.lastBiometricMethod,
      credentials: record.webauthnCredentials.map((c) => ({
        credentialId: c.credentialIdB64Url,
        deviceLabel: c.deviceLabel,
        alg: c.alg,
        userVerified: c.userVerified,
        signCount: c.signCount,
        transports: c.transports,
        registeredAtIso: c.registeredAtIso,
        lastVerifiedAtIso: c.lastVerifiedAtIso,
      })),
    },
    updatedAtIso: record.updatedAtIso,
  };
}
