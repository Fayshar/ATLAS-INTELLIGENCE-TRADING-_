import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface SecurityConfig {
  readonly tokenTtlSeconds: number;
  readonly wsTicketTtlMs: number;
  readonly rateLimitCapacity: number;
  readonly rateLimitWindowMs: number;
  readonly webAuthnRpName: string;
  readonly enforceAuditHashChain: boolean;
}

export function loadSecurityConfig(env: NodeJS.ProcessEnv = process.env): Readonly<SecurityConfig> {
  return deepFreeze({
    tokenTtlSeconds: Number.parseInt(env.ATLAS_TOKEN_TTL_SEC || '86400', 10) || 86400,
    wsTicketTtlMs: 30_000,
    rateLimitCapacity: Number.parseInt(env.ATLAS_RATE_LIMIT_RPM || '1000', 10) || 1000,
    rateLimitWindowMs: 60_000,
    webAuthnRpName: 'ATLAS Command Centre',
    enforceAuditHashChain: true,
  });
}

export const securityConfig = loadSecurityConfig();
