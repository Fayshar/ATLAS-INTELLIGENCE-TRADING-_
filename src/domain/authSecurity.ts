// Pure Domain Layer — Zero I/O, Zero Framework Dependencies

export const CANONICAL_SPEC_ROLES = [
  'OWNER',
  'MASTER_ADMIN',
  'ADMIN',
  'TRADER',
  'RESEARCHER',
  'VIEWER',
  'SYSTEM_AGENT',
] as const;

export type OperatorRole =
  | (typeof CANONICAL_SPEC_ROLES)[number]
  | 'RISK_OFFICER'
  | 'QUANT_ANALYST';

export type AtlasPermission =
  | 'PORTFOLIO_READ'
  | 'AUDIT_READ'
  | 'ORDER_EXECUTE'
  | 'ORDER_CANCEL'
  | 'RISK_KILL_SWITCH_TRIGGER'
  | 'RISK_KILL_SWITCH_RESET'
  | 'RISK_LIMITS_WRITE'
  | 'RISK_STRESS_TEST'
  | 'BROKER_SANDBOX_CONTROL'
  | 'BROKER_LIVE_PROMOTE'
  | 'BROKER_RECONCILE'
  | 'STRATEGY_BACKTEST'
  | 'QUANT_CALIBRATE'
  | 'AI_SYNTHESIS'
  | 'MARKET_QUALITY_CONFIG'
  | 'PRODUCTION_VALIDATION_RUN'
  | 'ADMIN_USER_MANAGEMENT'
  | 'MAS_GOVERNANCE_READ'
  | 'MAS_POLICY_WRITE'
  | 'MAS_AUTONOMY_PROMOTE'
  | 'SMS_MONITOR_READ'
  | 'URA_LEDGER_EXPORT'
  | 'AACI_READ'
  | 'AACI_OPERATE'
  | 'AACI_APPROVE';

export const ROLE_DISPLAY_LABELS: Record<OperatorRole, string> = {
  OWNER: 'Owner/Developer',
  MASTER_ADMIN: 'Master Admin',
  ADMIN: 'Admin',
  TRADER: 'Trader',
  RESEARCHER: 'Researcher',
  VIEWER: 'Viewer',
  SYSTEM_AGENT: 'System Agent',
  RISK_OFFICER: 'Risk Officer',
  QUANT_ANALYST: 'Analyst',
};

const OWNER_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'ORDER_EXECUTE',
  'ORDER_CANCEL',
  'RISK_KILL_SWITCH_TRIGGER',
  'RISK_KILL_SWITCH_RESET',
  'RISK_LIMITS_WRITE',
  'RISK_STRESS_TEST',
  'BROKER_SANDBOX_CONTROL',
  'BROKER_LIVE_PROMOTE',
  'BROKER_RECONCILE',
  'STRATEGY_BACKTEST',
  'QUANT_CALIBRATE',
  'AI_SYNTHESIS',
  'MARKET_QUALITY_CONFIG',
  'PRODUCTION_VALIDATION_RUN',
  'ADMIN_USER_MANAGEMENT',
  'MAS_GOVERNANCE_READ',
  'MAS_POLICY_WRITE',
  'MAS_AUTONOMY_PROMOTE',
  'SMS_MONITOR_READ',
  'URA_LEDGER_EXPORT',
  'AACI_READ',
  'AACI_OPERATE',
  'AACI_APPROVE',
];

const MASTER_ADMIN_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'ORDER_CANCEL',
  'RISK_KILL_SWITCH_TRIGGER',
  'RISK_KILL_SWITCH_RESET',
  'RISK_LIMITS_WRITE',
  'RISK_STRESS_TEST',
  'BROKER_SANDBOX_CONTROL',
  'BROKER_LIVE_PROMOTE',
  'BROKER_RECONCILE',
  'MARKET_QUALITY_CONFIG',
  'PRODUCTION_VALIDATION_RUN',
  'ADMIN_USER_MANAGEMENT',
  'MAS_GOVERNANCE_READ',
  'MAS_POLICY_WRITE',
  'MAS_AUTONOMY_PROMOTE',
  'SMS_MONITOR_READ',
  'URA_LEDGER_EXPORT',
  'AACI_READ',
  'AACI_OPERATE',
  'AACI_APPROVE',
];

const ADMIN_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'ORDER_CANCEL',
  'RISK_KILL_SWITCH_TRIGGER',
  'RISK_KILL_SWITCH_RESET',
  'RISK_LIMITS_WRITE',
  'RISK_STRESS_TEST',
  'BROKER_SANDBOX_CONTROL',
  'BROKER_RECONCILE',
  'MARKET_QUALITY_CONFIG',
  'PRODUCTION_VALIDATION_RUN',
  'MAS_GOVERNANCE_READ',
  'SMS_MONITOR_READ',
  'URA_LEDGER_EXPORT',
  'AACI_READ',
  'AACI_OPERATE',
];

const TRADER_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'ORDER_EXECUTE',
  'ORDER_CANCEL',
  'RISK_KILL_SWITCH_TRIGGER',
  'RISK_LIMITS_WRITE',
  'RISK_STRESS_TEST',
  'BROKER_SANDBOX_CONTROL',
  'STRATEGY_BACKTEST',
  'AI_SYNTHESIS',
  'SMS_MONITOR_READ',
  'URA_LEDGER_EXPORT',
  'AACI_READ',
  'AACI_OPERATE',
];

const RISK_OFFICER_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'RISK_KILL_SWITCH_TRIGGER',
  'RISK_KILL_SWITCH_RESET',
  'RISK_LIMITS_WRITE',
  'RISK_STRESS_TEST',
  'BROKER_SANDBOX_CONTROL',
  'BROKER_LIVE_PROMOTE',
  'BROKER_RECONCILE',
  'AI_SYNTHESIS',
  'PRODUCTION_VALIDATION_RUN',
  'MAS_GOVERNANCE_READ',
  'SMS_MONITOR_READ',
  'URA_LEDGER_EXPORT',
  'AACI_READ',
  'AACI_OPERATE',
  'AACI_APPROVE',
];

const RESEARCHER_PERMS: readonly AtlasPermission[] = [
  'PORTFOLIO_READ',
  'AUDIT_READ',
  'RISK_STRESS_TEST',
  'STRATEGY_BACKTEST',
  'QUANT_CALIBRATE',
  'AI_SYNTHESIS',
  'SMS_MONITOR_READ',
  'AACI_READ',
];

export const PERMISSION_MATRIX: Record<OperatorRole, readonly AtlasPermission[]> = {
  OWNER: OWNER_PERMS,
  MASTER_ADMIN: MASTER_ADMIN_PERMS,
  ADMIN: ADMIN_PERMS,
  TRADER: TRADER_PERMS,
  RESEARCHER: RESEARCHER_PERMS,
  VIEWER: ['PORTFOLIO_READ', 'AUDIT_READ', 'SMS_MONITOR_READ', 'AACI_READ'],
  SYSTEM_AGENT: ['PORTFOLIO_READ', 'RISK_KILL_SWITCH_TRIGGER', 'BROKER_RECONCILE', 'SMS_MONITOR_READ', 'AACI_READ'],
  RISK_OFFICER: RISK_OFFICER_PERMS,
  QUANT_ANALYST: RESEARCHER_PERMS,
};

export function hasPermission(role: OperatorRole, permission: AtlasPermission): boolean {
  return PERMISSION_MATRIX[role]?.includes(permission) ?? false;
}

export function normalizeRoleInput(rawRole: unknown): OperatorRole {
  if (typeof rawRole !== 'string') return 'TRADER';
  const cleaned = rawRole.trim().toUpperCase().replace(/[\s/-]+/g, '_');
  if (cleaned === 'OWNER' || cleaned === 'OWNER_DEVELOPER' || cleaned === 'DEVELOPER') {
    return 'OWNER';
  }
  if (cleaned === 'MASTER_ADMIN') {
    return 'MASTER_ADMIN';
  }
  if (cleaned === 'ADMIN') {
    return 'ADMIN';
  }
  if (cleaned === 'RISK_OFFICER' || cleaned === 'RISK') {
    return 'RISK_OFFICER';
  }
  if (cleaned === 'RESEARCHER') {
    return 'RESEARCHER';
  }
  if (cleaned === 'QUANT_ANALYST' || cleaned === 'ANALYST' || cleaned === 'QUANT') {
    return 'QUANT_ANALYST';
  }
  if (cleaned === 'VIEWER') {
    return 'VIEWER';
  }
  if (cleaned === 'SYSTEM_AGENT' || cleaned === 'SERVICE_AGENT') {
    return 'SYSTEM_AGENT';
  }
  return 'TRADER';
}

export function isSelfAssignableRole(role: OperatorRole): boolean {
  return role === 'TRADER' || role === 'QUANT_ANALYST' || role === 'RESEARCHER' || role === 'VIEWER';
}

export function enforceSeparationOfDuties(params: {
  creatorId: string;
  approverId: string;
  action: string;
  allowSoloOwnerOverride?: boolean;
  approverRole?: OperatorRole;
}): { allowed: boolean; reason?: string } {
  if (!params.creatorId || !params.approverId) {
    return { allowed: false, reason: `Dual-control audit requires creatorId and approverId for ${params.action}.` };
  }
  if (params.creatorId === params.approverId) {
    if (params.allowSoloOwnerOverride && params.approverRole === 'OWNER') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `SEPARATION_OF_DUTIES_VIOLATION: Principal ${params.approverId} cannot self-approve ${params.action} they created.`,
    };
  }
  return { allowed: true };
}

export function validateTenantScope(params: {
  actorOrgId?: string;
  resourceOrgId?: string;
  actorRole: OperatorRole;
}): { allowed: boolean; reason?: string } {
  if (params.actorRole === 'OWNER' || params.actorRole === 'MASTER_ADMIN') {
    return { allowed: true };
  }
  if (!params.resourceOrgId) return { allowed: true };
  if (!params.actorOrgId || params.actorOrgId !== params.resourceOrgId) {
    return {
      allowed: false,
      reason: `TENANT_ISOLATION_DENIED: Cross-organization access blocked (${params.actorOrgId ?? 'none'} != ${params.resourceOrgId}).`,
    };
  }
  return { allowed: true };
}

export function validateEmailFormat(email: string): { valid: boolean; reason?: string } {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || trimmed.length < 5 || trimmed.length > 254) {
    return { valid: false, reason: 'Email must be between 5 and 254 characters.' };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(trimmed)) {
    return { valid: false, reason: 'Please enter a valid email address.' };
  }
  return { valid: true };
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (typeof password !== 'string' || password.length < 10) {
    reasons.push('At least 10 characters');
  }
  if (typeof password !== 'string' || password.length > 128) {
    reasons.push('Maximum 128 characters');
  }
  if (!/[A-Z]/.test(password || '')) {
    reasons.push('At least 1 uppercase letter');
  }
  if (!/[a-z]/.test(password || '')) {
    reasons.push('At least 1 lowercase letter');
  }
  if (!/[0-9]/.test(password || '')) {
    reasons.push('At least 1 number');
  }
  if (!/[^A-Za-z0-9]/.test(password || '')) {
    reasons.push('At least 1 special character');
  }
  return {
    valid: reasons.length === 0,
    reasons,
  };
}

// --- RFC 4648 Base32 & RFC 6238 TOTP ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(secret: string): Uint8Array {
  const cleaned = secret.toUpperCase().replace(/=+$/g, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

export type HmacSha1Fn = (key: Uint8Array, message: Uint8Array) => Uint8Array;

export function generateTotpCode(
  base32Secret: string,
  hmacSha1: HmacSha1Fn,
  timestampMs: number = Date.now(),
  stepSeconds: number = 30,
  digits: number = 6
): string {
  const key = base32Decode(base32Secret);
  if (key.length === 0) {
    throw new Error('INVALID_TOTP_SECRET');
  }
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = new Uint8Array(8);
  let remaining = counter;
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }

  const digest = hmacSha1(key, counterBuf);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function verifyTotpCode(
  base32Secret: string,
  candidateCode: string,
  hmacSha1: HmacSha1Fn,
  timestampMs: number = Date.now(),
  windowSteps: number = 1,
  stepSeconds: number = 30
): boolean {
  const cleaned = typeof candidateCode === 'string' ? candidateCode.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(cleaned)) return false;

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const checkMs = timestampMs + offset * stepSeconds * 1000;
    const expected = generateTotpCode(base32Secret, hmacSha1, checkMs, stepSeconds, 6);
    // Constant-time string comparison for 6-digit code
    let diff = 0;
    for (let i = 0; i < 6; i++) {
      diff |= expected.charCodeAt(i) ^ cleaned.charCodeAt(i);
    }
    if (diff === 0) return true;
  }
  return false;
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountEmail: string;
  secret: string;
}): string {
  const label = `${encodeURIComponent(params.issuer)}:${encodeURIComponent(params.accountEmail)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secret)}&issuer=${encodeURIComponent(params.issuer)}&algorithm=SHA1&digits=6&period=30`;
}
