import crypto from 'crypto';
import type { ServiceKind, VerifiedServiceIdentity } from '../core/types.ts';

interface ServiceTokenPayload {
  sid: string;
  kind: ServiceKind;
  scopes: string[];
  maxAuth: VerifiedServiceIdentity['maxAuthority'];
  iat: number;
  exp: number;
  nonce: string;
  keyId: string;
}

const MAX_DEFAULT_TTL_MS = 15 * 60 * 1000;
const AUTHORITY_CEILING_BY_KIND: Record<
  ServiceKind,
  VerifiedServiceIdentity['maxAuthority']
> = {
  AI_AGENT: 'ADVISORY_ONLY',
  WORKER: 'SCOPED_EXECUTION',
  BROKER_ADAPTER: 'SCOPED_EXECUTION',
  ORCHESTRATOR: 'SCOPED_EXECUTION',
  CONTROL_PLANE: 'ADMIN',
  HUMAN_SESSION: 'ADMIN',
};

const AUTHORITY_RANK: Record<VerifiedServiceIdentity['maxAuthority'], number> = {
  READ_ONLY: 0,
  ADVISORY_ONLY: 1,
  SCOPED_EXECUTION: 2,
  RISK_GUARDIAN: 3,
  ADMIN: 4,
};

export class ServiceIdentityVerifier {
  private readonly signingKeys = new Map<string, Buffer>();
  private activeKeyId: string;
  private readonly usedSingleUseNonces = new Set<string>();
  private readonly quarantinedServices = new Set<string>();

  constructor(initialSecret?: string) {
    const raw =
      initialSecret ||
      process.env.ATLAS_USF_SERVICE_SECRET ||
      crypto.randomBytes(32).toString('hex');
    this.activeKeyId = `svckey_${crypto.randomBytes(4).toString('hex')}`;
    this.signingKeys.set(
      this.activeKeyId,
      crypto.createHash('sha256').update(raw).digest()
    );
  }

  public issueServiceToken(params: {
    serviceId: string;
    serviceKind: ServiceKind;
    allowedScopes: string[];
    requestedAuthority?: VerifiedServiceIdentity['maxAuthority'];
    ttlMs?: number;
  }): { token: string; identity: VerifiedServiceIdentity } {
    const now = Date.now();
    const ceiling = AUTHORITY_CEILING_BY_KIND[params.serviceKind];
    const requested = params.requestedAuthority ?? ceiling;
    // Prevent privilege self-elevation at issuance time
    const grantedAuthority =
      AUTHORITY_RANK[requested] <= AUTHORITY_RANK[ceiling] ? requested : ceiling;

    const cleanScopes =
      params.serviceKind === 'AI_AGENT'
        ? params.allowedScopes.filter(
            (s) =>
              !s.includes('ADMIN') &&
              !s.includes('FIREWALL') &&
              !s.includes('POLICY_WRITE') &&
              !s.includes('RISK_LIMITS_WRITE') &&
              !s.includes('ORDER_EXECUTE') &&
              !s.includes('CASH_')
          )
        : [...params.allowedScopes];

    const ttl = Math.max(1000, Math.min(MAX_DEFAULT_TTL_MS, params.ttlMs ?? MAX_DEFAULT_TTL_MS));
    const nonce = crypto.randomBytes(12).toString('hex');
    const payload: ServiceTokenPayload = {
      sid: params.serviceId,
      kind: params.serviceKind,
      scopes: cleanScopes,
      maxAuth: grantedAuthority,
      iat: now,
      exp: now + ttl,
      nonce,
      keyId: this.activeKeyId,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingKeys.get(this.activeKeyId)!)
      .update(encoded)
      .digest('base64url');

    return {
      token: `usfsvc.${encoded}.${sig}`,
      identity: {
        serviceId: payload.sid,
        serviceKind: payload.kind,
        allowedScopes: payload.scopes,
        maxAuthority: payload.maxAuth,
        issuedAtMs: payload.iat,
        expiresAtMs: payload.exp,
        nonce: payload.nonce,
        signatureValid: true,
      },
    };
  }

  public verifyToken(
    rawToken: string,
    options?: { singleUseNonce?: boolean }
  ): {
    valid: boolean;
    identity: VerifiedServiceIdentity | null;
    reasonCode: string;
  } {
    if (!rawToken || typeof rawToken !== 'string' || !rawToken.startsWith('usfsvc.')) {
      return { valid: false, identity: null, reasonCode: 'INVALID_SERVICE_TOKEN_FORMAT' };
    }

    const parts = rawToken.split('.');
    if (parts.length !== 3) {
      return { valid: false, identity: null, reasonCode: 'MALFORMED_SERVICE_TOKEN' };
    }
    const [, encoded, sig] = parts;

    let payload: ServiceTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ServiceTokenPayload;
    } catch {
      return { valid: false, identity: null, reasonCode: 'CORRUPTED_SERVICE_PAYLOAD' };
    }

    const key = this.signingKeys.get(payload.keyId);
    if (!key) {
      return { valid: false, identity: null, reasonCode: 'UNKNOWN_SERVICE_KEY_ID' };
    }

    const expectedSig = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, identity: null, reasonCode: 'SERVICE_SIGNATURE_INVALID' };
    }

    if (!payload.sid || !payload.kind || !Array.isArray(payload.scopes)) {
      return { valid: false, identity: null, reasonCode: 'SERVICE_CLAIMS_INCOMPLETE' };
    }

    if (Date.now() > payload.exp) {
      return { valid: false, identity: null, reasonCode: 'SERVICE_TOKEN_EXPIRED' };
    }

    if (this.quarantinedServices.has(payload.sid)) {
      return { valid: false, identity: null, reasonCode: 'SERVICE_ISOLATED_QUARANTINED' };
    }

    // Enforce ceiling even if an attacker claims higher authority inside payload
    const ceiling = AUTHORITY_CEILING_BY_KIND[payload.kind];
    if (!ceiling || AUTHORITY_RANK[payload.maxAuth] > AUTHORITY_RANK[ceiling]) {
      return {
        valid: false,
        identity: null,
        reasonCode: 'SERVICE_PRIVILEGE_ESCALATION_REJECTED',
      };
    }

    if (options?.singleUseNonce) {
      if (this.usedSingleUseNonces.has(payload.nonce)) {
        return { valid: false, identity: null, reasonCode: 'SERVICE_TOKEN_REPLAY_DETECTED' };
      }
      this.usedSingleUseNonces.add(payload.nonce);
      if (this.usedSingleUseNonces.size > 5000) {
        const first = this.usedSingleUseNonces.values().next().value;
        if (first) this.usedSingleUseNonces.delete(first);
      }
    }

    return {
      valid: true,
      identity: {
        serviceId: payload.sid,
        serviceKind: payload.kind,
        allowedScopes: payload.scopes,
        maxAuthority: payload.maxAuth,
        issuedAtMs: payload.iat,
        expiresAtMs: payload.exp,
        nonce: payload.nonce,
        signatureValid: true,
      },
      reasonCode: 'SERVICE_IDENTITY_VERIFIED',
    };
  }

  public rotateSigningKey(): { previousKeyId: string; newKeyId: string } {
    const previousKeyId = this.activeKeyId;
    this.activeKeyId = `svckey_${crypto.randomBytes(4).toString('hex')}`;
    this.signingKeys.set(this.activeKeyId, crypto.randomBytes(32));
    return { previousKeyId, newKeyId: this.activeKeyId };
  }

  public isolateService(serviceId: string): void {
    this.quarantinedServices.add(serviceId);
  }

  public releaseService(serviceId: string): void {
    this.quarantinedServices.delete(serviceId);
  }
}
