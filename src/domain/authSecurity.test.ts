import crypto from 'crypto';
import { describe, it, expect } from 'vitest';
import {
  PERMISSION_MATRIX,
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpCode,
  hasPermission,
  isSelfAssignableRole,
  normalizeRoleInput,
  validateEmailFormat,
  validatePasswordStrength,
  verifyTotpCode,
} from './authSecurity';

function testHmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  return new Uint8Array(crypto.createHmac('sha1', Buffer.from(key)).update(Buffer.from(message)).digest());
}

describe('RBAC Permissions, Input Validation & RFC 6238 TOTP', () => {
  it('enforces least-privilege role permissions across OWNER, TRADER, RISK_OFFICER, and QUANT_ANALYST', () => {
    expect(hasPermission('OWNER', 'ADMIN_USER_MANAGEMENT')).toBe(true);
    expect(hasPermission('OWNER', 'ORDER_EXECUTE')).toBe(true);
    expect(hasPermission('OWNER', 'BROKER_LIVE_PROMOTE')).toBe(true);

    expect(hasPermission('TRADER', 'ORDER_EXECUTE')).toBe(true);
    expect(hasPermission('TRADER', 'RISK_KILL_SWITCH_TRIGGER')).toBe(true);
    expect(hasPermission('TRADER', 'RISK_LIMITS_WRITE')).toBe(false);
    expect(hasPermission('TRADER', 'RISK_KILL_SWITCH_RESET')).toBe(false);
    expect(hasPermission('TRADER', 'BROKER_LIVE_PROMOTE')).toBe(false);
    expect(hasPermission('TRADER', 'ADMIN_USER_MANAGEMENT')).toBe(false);

    expect(hasPermission('RISK_OFFICER', 'RISK_KILL_SWITCH_RESET')).toBe(true);
    expect(hasPermission('RISK_OFFICER', 'BROKER_LIVE_PROMOTE')).toBe(true);
    expect(hasPermission('RISK_OFFICER', 'ORDER_EXECUTE')).toBe(false);
    expect(hasPermission('RISK_OFFICER', 'ADMIN_USER_MANAGEMENT')).toBe(false);

    expect(hasPermission('QUANT_ANALYST', 'STRATEGY_BACKTEST')).toBe(true);
    expect(hasPermission('QUANT_ANALYST', 'QUANT_CALIBRATE')).toBe(true);
    expect(hasPermission('QUANT_ANALYST', 'ORDER_EXECUTE')).toBe(false);
    expect(hasPermission('QUANT_ANALYST', 'RISK_LIMITS_WRITE')).toBe(false);

    expect(PERMISSION_MATRIX.OWNER.length).toBeGreaterThan(PERMISSION_MATRIX.TRADER.length);
  });

  it('normalizes role aliases and restricts self-assignable registration roles', () => {
    expect(normalizeRoleInput('Owner/Developer')).toBe('OWNER');
    expect(normalizeRoleInput('analyst')).toBe('QUANT_ANALYST');
    expect(normalizeRoleInput('risk officer')).toBe('RISK_OFFICER');
    expect(normalizeRoleInput('unknown')).toBe('TRADER');

    expect(isSelfAssignableRole('TRADER')).toBe(true);
    expect(isSelfAssignableRole('QUANT_ANALYST')).toBe(true);
    expect(isSelfAssignableRole('OWNER')).toBe(false);
    expect(isSelfAssignableRole('RISK_OFFICER')).toBe(false);
  });

  it('validates email format and strong password complexity', () => {
    expect(validateEmailFormat('trader@atlas.io').valid).toBe(true);
    expect(validateEmailFormat('bad-email').valid).toBe(false);

    const weak = validatePasswordStrength('weak');
    expect(weak.valid).toBe(false);
    expect(weak.reasons.length).toBeGreaterThanOrEqual(4);

    expect(validatePasswordStrength('AtlasSecure#2026').valid).toBe(true);
  });

  it('round-trips Base32 encoding and validates RFC 6238 TOTP codes across skew windows', () => {
    const raw = new Uint8Array(crypto.randomBytes(20));
    const encoded = base32Encode(raw);
    const decoded = base32Decode(encoded);
    expect(Buffer.from(decoded).equals(Buffer.from(raw))).toBe(true);

    const fixedTime = 1_760_000_000_000;
    const codeNow = generateTotpCode(encoded, testHmacSha1, fixedTime);
    const codePrevStep = generateTotpCode(encoded, testHmacSha1, fixedTime - 30_000);
    const codeFarPast = generateTotpCode(encoded, testHmacSha1, fixedTime - 120_000);

    expect(codeNow).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(encoded, codeNow, testHmacSha1, fixedTime)).toBe(true);
    expect(verifyTotpCode(encoded, codePrevStep, testHmacSha1, fixedTime, 1)).toBe(true);
    expect(verifyTotpCode(encoded, codeFarPast, testHmacSha1, fixedTime, 1)).toBe(false);
    expect(verifyTotpCode(encoded, '000000-bad', testHmacSha1, fixedTime)).toBe(false);

    const uri = buildOtpAuthUri({
      issuer: 'ATLAS Command Centre',
      accountEmail: 'trader@atlas.io',
      secret: encoded,
    });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${encoded}`);
  });
});
