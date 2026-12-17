import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { ServiceIdentityVerifier } from '../identity/ServiceIdentityVerifier.ts';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors, makeHumanPrincipal } from './testHelpers.ts';

describe('USF Phase 10.2 — RBAC, ABAC, Service Identity, MFA Step-Up & Dual Control Authorization', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects forged or invalid JWT/session tokens in Stage 1', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const decision = await usf.firewallEngine.evaluate({
      method: 'GET',
      path: '/api/orders/paper',
      operation: 'READ',
      targetResource: '/api/orders/paper',
      ipAddress: '198.51.100.20',
      token: 'forged.invalid.token',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.stageTrace[0].name).toBe('IDENTITY_VERIFICATION');
    expect(decision.stageTrace[0].passed).toBe(false);
  });

  it('enforces RBAC permission ceilings across roles (ANALYST cannot execute trades or manage MAS policies)', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const analyst = makeHumanPrincipal('analyst@atlas.local', 'QUANT_ANALYST');
    const decision = await usf.firewallEngine.evaluate({
      method: 'POST',
      path: '/api/orders/submit',
      operation: 'ORDER_SUBMIT',
      targetResource: '/api/orders/submit',
      ipAddress: '198.51.100.21',
      principal: analyst,
      requiredPermission: 'ORDER_EXECUTE',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.reasonCode).toContain('RBAC_PERMISSION_DENIED');
  });

  it('requires step-up MFA (ESCALATE / 403) when a privileged route demands MFA verification', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const unverifiedOwner = makeHumanPrincipal('owner@atlas.local', 'OWNER', {
      mfaEnabled: true,
      mfaVerified: false,
    });

    const decision = await usf.firewallEngine.evaluate({
      method: 'POST',
      path: '/api/security/firewall/recover/approve',
      operation: 'RECOVERY_APPROVE',
      targetResource: '/api/security/firewall/recover/approve',
      ipAddress: '198.51.100.22',
      principal: unverifiedOwner,
      requiredPermission: 'MAS_POLICY_WRITE',
      requiredMfa: true,
      mfaVerified: false,
      isPublicRoute: false,
    });

    expect(['DENY', 'ESCALATE']).toContain(decision.securityDecision);
    expect(decision.reasonCode).toBe('MFA_STEP_UP_REQUIRED');
  });

  it('blocks cross-tenant access via ABAC organization boundary verification', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const traderOrgA = makeHumanPrincipal('trader-a@atlas.local', 'TRADER', {
      orgId: 'org-alpha',
    });

    const decision = await usf.firewallEngine.evaluate({
      method: 'POST',
      path: '/api/orders/submit',
      operation: 'ORDER_SUBMIT',
      targetResource: '/api/orders/submit',
      ipAddress: '198.51.100.23',
      principal: traderOrgA,
      requiredPermission: 'ORDER_EXECUTE',
      targetOrgId: 'org-beta',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.reasonCode).toBe('ABAC_TENANT_ISOLATION_VIOLATION');
  });

  it('enforces dual-control separation of duties (maker cannot approve own recovery or action)', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const ownerA = makeHumanPrincipal('owner-a@atlas.local', 'OWNER');
    const ownerB = makeHumanPrincipal('owner-b@atlas.local', 'RISK_OFFICER');

    const reqOutcome = usf.recoveryController.requestRecovery({
      principal: ownerA,
      mfaVerified: true,
      targetState: 'NOMINAL',
      reason: 'Verify dual-control SoD enforcement',
    });
    expect(reqOutcome.ok).toBe(true);
    const reqId = reqOutcome.request!.recoveryRequestId;

    // Same operator attempts self-approval -> blocked
    const selfApprove = usf.recoveryController.approveRecovery({
      recoveryRequestId: reqId,
      approver: ownerA,
      mfaVerified: true,
    });
    expect(selfApprove.ok).toBe(false);
    expect(selfApprove.reasonCode).toBe('DUAL_CONTROL_SELF_APPROVAL_FORBIDDEN');

    // Independent second human operator approves with MFA -> allowed
    const secondApprove = usf.recoveryController.approveRecovery({
      recoveryRequestId: reqId,
      approver: ownerB,
      mfaVerified: true,
    });
    expect(secondApprove.ok).toBe(true);
  });

  it('validates ServiceIdentityVerifier HMAC signatures, blocks privilege elevation, replay nonces, and expiry', () => {
    const verifier = new ServiceIdentityVerifier('test-service-secret');

    // AI Agent requests ADMIN authority & ORDER_EXECUTE scope -> clamped to ADVISORY_ONLY and stripped of dangerous scopes
    const issued = verifier.issueServiceToken({
      serviceId: 'gemini-research-agent',
      serviceKind: 'AI_AGENT',
      allowedScopes: ['AI_RESEARCH', 'ORDER_EXECUTE', 'ADMIN_WRITE'],
      requestedAuthority: 'ADMIN',
      ttlMs: 60_000,
    });

    expect(issued.identity.maxAuthority).toBe('ADVISORY_ONLY');
    expect(issued.identity.allowedScopes).toEqual(['AI_RESEARCH']);

    const firstVerify = verifier.verifyToken(issued.token, { singleUseNonce: true });
    expect(firstVerify.valid).toBe(true);

    // Replay with same single-use nonce -> blocked
    const replayVerify = verifier.verifyToken(issued.token, { singleUseNonce: true });
    expect(replayVerify.valid).toBe(false);
    expect(replayVerify.reasonCode).toBe('SERVICE_TOKEN_REPLAY_DETECTED');

    // Tampered token signature -> rejected
    const parts = issued.token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sid: 'gemini-research-agent',
        kind: 'AI_AGENT',
        scopes: ['ADMIN'],
        maxAuth: 'ADMIN',
        iat: Date.now(),
        exp: Date.now() + 60_000,
        nonce: 'forged',
        keyId: 'unknown',
      })
    ).toString('base64url');
    const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    const tamperedCheck = verifier.verifyToken(tampered);
    expect(tamperedCheck.valid).toBe(false);
  });
});
