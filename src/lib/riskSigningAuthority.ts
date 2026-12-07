// ACSA Risk Grant Cryptographic Authority & Phase 3 Key-Ring Isolation:
// ECDSA P-256 Sign-Only (Risk Guardian) / Verify-Only (Execution Gateway)
// + Separate Paper vs Live Key Rings + Key Rotation / Revocation + 96-bit CSPRNG Nonce Registry
import crypto from 'crypto';

export type SigningScope = 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';

export interface RiskSigningKeyPair {
  keyId: string;
  scope?: SigningScope;
  privateKeyPem: string;
  publicKeyPem: string;
  createdAtIso: string;
}

export interface VerifierPublicKeyEntry {
  keyId: string;
  scope: SigningScope;
  publicKeyPem: string;
  status: 'ACTIVE' | 'RETIRED' | 'REVOKED';
  registeredAtIso: string;
}

export interface RiskTokenCanonicalFields {
  authorizationId: string;
  nonce: string;
  actorId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  expiresAtMs: number;
  scope?: SigningScope;
}

export function serializeRiskTokenCanonical(fields: RiskTokenCanonicalFields): string {
  const parts = [
    `auth=${fields.authorizationId}`,
    `nonce=${fields.nonce}`,
    `actor=${fields.actorId}`,
    `sym=${fields.symbol}`,
    `side=${fields.side}`,
    `qty=${fields.quantity}`,
    `px=${fields.price}`,
    `exp=${fields.expiresAtMs}`,
  ];
  if (fields.scope) {
    parts.push(`scope=${fields.scope}`);
  }
  return parts.join('|');
}

/**
 * Generates an ephemeral or provisioned ECDSA P-256 (prime256v1) keypair.
 * Risk Guardian retains signing authority; Execution Gateway receives ONLY publicKeyPem.
 */
export function generateRiskSigningKeyPair(
  keyId: string = 'rsk-p256-v1',
  scope: SigningScope = 'PAPER_RESEARCH'
): RiskSigningKeyPair {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    keyId,
    scope,
    privateKeyPem: privateKey,
    publicKeyPem: publicKey,
    createdAtIso: new Date().toISOString(),
  };
}

/**
 * Generates a 96-bit (12-byte) CSPRNG nonce encoded as URL-safe base64.
 */
export function generateCsprngNonce96(): string {
  return crypto.randomBytes(12).toString('base64url');
}

export class RiskGuardianSigner {
  private keyId: string;
  private readonly scope: SigningScope;
  private privateKeyPem: string;
  public publicKeyPem: string;

  constructor(keyPair?: RiskSigningKeyPair, scope: SigningScope = 'PAPER_RESEARCH') {
    const resolved = keyPair ?? resolveEnvOrRuntimeKeyPair(scope);
    this.keyId = resolved.keyId;
    this.scope = resolved.scope ?? scope;
    this.privateKeyPem = resolved.privateKeyPem;
    this.publicKeyPem = resolved.publicKeyPem;
  }

  getKeyId(): string {
    return this.keyId;
  }

  getScope(): SigningScope {
    return this.scope;
  }

  rotateKey(nextKeyPair?: RiskSigningKeyPair): RiskSigningKeyPair {
    const generated =
      nextKeyPair ??
      generateRiskSigningKeyPair(
        `${this.keyId.split('-rot-')[0]}-rot-${Date.now().toString(36)}`,
        this.scope
      );
    if (generated.scope && generated.scope !== this.scope) {
      throw new Error(
        `KEYRING_SCOPE_MISMATCH: Cannot rotate ${this.scope} signer with ${generated.scope} keypair.`
      );
    }
    this.keyId = generated.keyId;
    this.privateKeyPem = generated.privateKeyPem;
    this.publicKeyPem = generated.publicKeyPem;
    return generated;
  }

  issueNonce(): string {
    return generateCsprngNonce96();
  }

  sign(fields: RiskTokenCanonicalFields): { signatureB64: string; keyId: string; alg: 'ECDSA-P256-SHA256'; scope: SigningScope } {
    const signer = crypto.createSign('SHA256');
    signer.update(serializeRiskTokenCanonical(fields), 'utf8');
    signer.end();
    const signatureB64 = signer.sign(this.privateKeyPem).toString('base64');
    return {
      signatureB64,
      keyId: this.keyId,
      alg: 'ECDSA-P256-SHA256',
      scope: this.scope,
    };
  }
}

/**
 * ExecutionGatewayVerifier strictly holds ONLY public keys (never private signing keys).
 * Supports multi-keyId resolution, Paper vs Live scope isolation, and explicit key revocation.
 */
export class ExecutionGatewayVerifier {
  private readonly defaultPublicKeyPem: string;
  private readonly defaultScope: SigningScope;
  private readonly keyRing: Map<string, VerifierPublicKeyEntry>;
  private readonly usedNonces: Set<string>;

  constructor(
    publicKeyPem: string,
    initialUsedNonces: Iterable<string> = [],
    options: { keyId?: string; scope?: SigningScope } = {}
  ) {
    this.defaultPublicKeyPem = publicKeyPem;
    this.defaultScope = options.scope ?? 'PAPER_RESEARCH';
    this.keyRing = new Map();
    const initKeyId = options.keyId ?? 'rsk-p256-runtime';
    this.keyRing.set(initKeyId, {
      keyId: initKeyId,
      scope: this.defaultScope,
      publicKeyPem,
      status: 'ACTIVE',
      registeredAtIso: new Date().toISOString(),
    });
    this.usedNonces = new Set(initialUsedNonces);
  }

  registerPublicKey(entry: {
    keyId: string;
    publicKeyPem: string;
    scope: SigningScope;
    retirePriorActiveInScope?: boolean;
  }): void {
    if (entry.retirePriorActiveInScope) {
      for (const existing of this.keyRing.values()) {
        if (existing.scope === entry.scope && existing.status === 'ACTIVE') {
          existing.status = 'RETIRED';
        }
      }
    }
    this.keyRing.set(entry.keyId, {
      keyId: entry.keyId,
      scope: entry.scope,
      publicKeyPem: entry.publicKeyPem,
      status: 'ACTIVE',
      registeredAtIso: new Date().toISOString(),
    });
  }

  revokeKey(keyId: string): boolean {
    const entry = this.keyRing.get(keyId);
    if (!entry) return false;
    entry.status = 'REVOKED';
    return true;
  }

  getKeyRingSummary(): VerifierPublicKeyEntry[] {
    return Array.from(this.keyRing.values());
  }

  verifySignature(
    fields: RiskTokenCanonicalFields,
    signatureB64: string,
    options: { keyId?: string; expectedScope?: SigningScope } = {}
  ): boolean {
    if (!fields.nonce || fields.nonce.length < 16 || !signatureB64) {
      return false;
    }
    let verifyPem = this.defaultPublicKeyPem;
    if (options.keyId) {
      const entry = this.keyRing.get(options.keyId);
      if (entry) {
        if (entry.status === 'REVOKED') {
          return false;
        }
        if (options.expectedScope && entry.scope !== options.expectedScope) {
          return false;
        }
        verifyPem = entry.publicKeyPem;
      } else if (options.expectedScope && options.expectedScope !== this.defaultScope) {
        return false;
      }
    } else if (options.expectedScope && options.expectedScope !== this.defaultScope) {
      // Allow verifying if any active key matches expectedScope when keyId omitted
      const scopedEntry = Array.from(this.keyRing.values()).find(
        (k) => k.scope === options.expectedScope && k.status === 'ACTIVE'
      );
      if (!scopedEntry) return false;
      verifyPem = scopedEntry.publicKeyPem;
    }

    try {
      const verifier = crypto.createVerify('SHA256');
      verifier.update(serializeRiskTokenCanonical(fields), 'utf8');
      verifier.end();
      return verifier.verify(verifyPem, Buffer.from(signatureB64, 'base64'));
    } catch {
      return false;
    }
  }

  isNonceUsed(nonce: string): boolean {
    return this.usedNonces.has(nonce);
  }

  consumeNonce(nonce: string): boolean {
    if (this.usedNonces.has(nonce)) {
      return false;
    }
    this.usedNonces.add(nonce);
    return true;
  }

  exportUsedNonces(): string[] {
    return Array.from(this.usedNonces);
  }
}

let cachedPaperKeyPair: RiskSigningKeyPair | null = null;
let cachedLiveKeyPair: RiskSigningKeyPair | null = null;

function resolveEnvOrRuntimeKeyPair(scope: SigningScope = 'PAPER_RESEARCH'): RiskSigningKeyPair {
  const envPriv =
    scope === 'LIVE_PRODUCTION'
      ? process.env.ATLAS_LIVE_RISK_ECDSA_PRIVATE_PEM?.replace(/\\n/g, '\n').trim()
      : process.env.ATLAS_RISK_ECDSA_PRIVATE_PEM?.replace(/\\n/g, '\n').trim();
  const envPub =
    scope === 'LIVE_PRODUCTION'
      ? process.env.ATLAS_LIVE_RISK_ECDSA_PUBLIC_PEM?.replace(/\\n/g, '\n').trim()
      : process.env.ATLAS_RISK_ECDSA_PUBLIC_PEM?.replace(/\\n/g, '\n').trim();
  if (envPriv && envPub) {
    return {
      keyId:
        (scope === 'LIVE_PRODUCTION'
          ? process.env.ATLAS_LIVE_RISK_KEY_ID?.trim()
          : process.env.ATLAS_RISK_KEY_ID?.trim()) || `rsk-p256-${scope.toLowerCase()}-env`,
      scope,
      privateKeyPem: envPriv,
      publicKeyPem: envPub,
      createdAtIso: new Date().toISOString(),
    };
  }
  if (scope === 'LIVE_PRODUCTION') {
    if (!cachedLiveKeyPair) {
      cachedLiveKeyPair = generateRiskSigningKeyPair('rsk-p256-live-runtime', 'LIVE_PRODUCTION');
    }
    return cachedLiveKeyPair;
  }
  if (!cachedPaperKeyPair) {
    cachedPaperKeyPair = generateRiskSigningKeyPair('rsk-p256-paper-runtime', 'PAPER_RESEARCH');
  }
  return cachedPaperKeyPair;
}

