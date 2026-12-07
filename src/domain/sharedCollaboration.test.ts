import { describe, expect, it } from 'vitest';
import {
  COLLAB_FORBIDDEN_PRIVILEGES,
  COLLAB_ROLE_PERMISSIONS,
  hasCollabPermission,
  isCollabForbiddenPrivilege,
  isPresenterLeaseExpired,
  mapOperatorRoleToDefaultCollabRole,
  redactCollaborationExposure,
} from './sharedCollaboration.ts';

describe('EADI-11 Pure Domain Shared Collaboration Contracts', () => {
  it('enforces strict role permissions across OWNER, PRESENTER, ANALYST, VIEWER, AUDITOR', () => {
    expect(hasCollabPermission('OWNER', 'SESSION_LIFECYCLE_CONTROL')).toBe(true);
    expect(hasCollabPermission('OWNER', 'ROLE_ASSIGN')).toBe(true);
    expect(hasCollabPermission('OWNER', 'ANNOTATION_RESOLVE')).toBe(true);

    expect(hasCollabPermission('PRESENTER', 'LEASE_ACQUIRE_OR_HANDOVER')).toBe(true);
    expect(hasCollabPermission('PRESENTER', 'VIEWPORT_BROADCAST')).toBe(true);
    expect(hasCollabPermission('PRESENTER', 'SCREEN_BROADCAST')).toBe(true);
    expect(hasCollabPermission('PRESENTER', 'SESSION_LIFECYCLE_CONTROL')).toBe(false);
    expect(hasCollabPermission('PRESENTER', 'ROLE_ASSIGN')).toBe(false);

    expect(hasCollabPermission('ANALYST', 'ANNOTATION_WRITE')).toBe(true);
    expect(hasCollabPermission('ANALYST', 'CHAT_SEND')).toBe(true);
    expect(hasCollabPermission('ANALYST', 'VIEWPORT_BROADCAST')).toBe(false);
    expect(hasCollabPermission('ANALYST', 'ANNOTATION_RESOLVE')).toBe(false);

    expect(hasCollabPermission('VIEWER', 'SCREEN_SUBSCRIBE')).toBe(true);
    expect(hasCollabPermission('VIEWER', 'ANNOTATION_WRITE')).toBe(false);
    expect(hasCollabPermission('VIEWER', 'CHAT_SEND')).toBe(false);

    expect(hasCollabPermission('AUDITOR', 'SCREEN_SUBSCRIBE')).toBe(true);
    expect(hasCollabPermission('AUDITOR', 'AUDIT_EXPORT_READ')).toBe(true);
    expect(hasCollabPermission('AUDITOR', 'ANNOTATION_WRITE')).toBe(false);
    expect(hasCollabPermission('AUDITOR', 'VIEWPORT_BROADCAST')).toBe(false);

    expect(Object.keys(COLLAB_ROLE_PERMISSIONS)).toEqual([
      'OWNER',
      'PRESENTER',
      'ANALYST',
      'VIEWER',
      'AUDITOR',
    ]);
  });

  it('recognizes all 11 forbidden capital/risk/order/key privileges for Scope G isolation', () => {
    expect(COLLAB_FORBIDDEN_PRIVILEGES).toHaveLength(11);
    for (const priv of COLLAB_FORBIDDEN_PRIVILEGES) {
      expect(isCollabForbiddenPrivilege(priv)).toBe(true);
      expect(isCollabForbiddenPrivilege(priv.toLowerCase())).toBe(true);
    }
    expect(isCollabForbiddenPrivilege('VIEWPORT_BROADCAST')).toBe(false);
  });

  it('validates presenter lease expiration deterministically', () => {
    const now = 1_760_000_000_000;
    expect(isPresenterLeaseExpired(null, now)).toBe(true);
    expect(
      isPresenterLeaseExpired(
        {
          leaseId: 'LEASE-1',
          holderEmail: 'presenter@atlas.local',
          holderName: 'Presenter',
          grantedAtUtc: new Date(now - 10_000).toISOString(),
          expiresAtMs: now + 60_000,
          expiresAtUtc: new Date(now + 60_000).toISOString(),
          ttlSec: 60,
        },
        now
      )
    ).toBe(false);
    expect(
      isPresenterLeaseExpired(
        {
          leaseId: 'LEASE-2',
          holderEmail: 'presenter@atlas.local',
          holderName: 'Presenter',
          grantedAtUtc: new Date(now - 90_000).toISOString(),
          expiresAtMs: now,
          expiresAtUtc: new Date(now).toISOString(),
          ttlSec: 60,
        },
        now
      )
    ).toBe(true);
  });

  it('redacts sensitive tokens, secrets, PEM blocks, and API keys from shared collaboration payloads', () => {
    const sanitized = redactCollaborationExposure({
      surface: 'COMMAND_CENTRE',
      note: 'Check Bearer super-secret-jwt-token and AIzaSyDummyKeyValue1234567890',
      nested: {
        apiKey: 'should-be-masked',
        privateKey: 'secret-pem',
        token: 'abc',
        rawText:
          '-----BEGIN EC PRIVATE KEY-----\nMHcCAQEEIA==\n-----END EC PRIVATE KEY-----',
        safeMetric: 'Equity $100,000 USD',
      },
    });

    expect(sanitized.surface).toBe('COMMAND_CENTRE');
    expect(sanitized.note).toContain('Bearer [REDACTED_TOKEN]');
    expect(sanitized.note).toContain('[REDACTED_KEY]');
    expect(sanitized.nested.apiKey).toBe('[REDACTED_BY_COLLAB_EXPOSURE_GUARD]');
    expect(sanitized.nested.privateKey).toBe('[REDACTED_BY_COLLAB_EXPOSURE_GUARD]');
    expect(sanitized.nested.token).toBe('[REDACTED_BY_COLLAB_EXPOSURE_GUARD]');
    expect(sanitized.nested.rawText).toBe('[REDACTED_PRIVATE_KEY]');
    expect(sanitized.nested.safeMetric).toBe('Equity $100,000 USD');
  });

  it('maps operator roles conservatively onto default collaboration roles', () => {
    expect(mapOperatorRoleToDefaultCollabRole('OWNER')).toBe('OWNER');
    expect(mapOperatorRoleToDefaultCollabRole('TRADER')).toBe('PRESENTER');
    expect(mapOperatorRoleToDefaultCollabRole('QUANT_ANALYST')).toBe('ANALYST');
    expect(mapOperatorRoleToDefaultCollabRole('RISK_OFFICER')).toBe('AUDITOR');
    expect(mapOperatorRoleToDefaultCollabRole('VIEWER')).toBe('VIEWER');
  });
});
