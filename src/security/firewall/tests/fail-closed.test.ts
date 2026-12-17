import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { FirewallEngine } from '../core/FirewallEngine.ts';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors, makeHumanPrincipal } from './testHelpers.ts';

function makeOwner() {
  return makeHumanPrincipal('owner@atlas.local', 'OWNER', { uid: 'owner_uid', orgId: 'org-core' });
}

describe('USF Phase 10.7 — Fail-Closed Resilience Under Corrupted Policy, Unavailable Threat Monitoring & Security Degraded Mode', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('denies all traffic (HTTP 503) when policy directory is corrupt or missing', async () => {
    const emptyPolicyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usf-bad-policies-'));
    tempDirs.push(emptyPolicyDir);

    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
      policyDir: emptyPolicyDir,
    });

    expect(usf.policyVersionManager.getSnapshot().valid).toBe(false);

    const decision = await usf.firewallEngine.evaluate({
      method: 'POST',
      path: '/api/orders/submit',
      operation: 'ORDER_SUBMIT',
      targetResource: '/api/orders/submit',
      ipAddress: '198.51.100.70',
      principal: makeOwner(),
      requiredPermission: 'ORDER_EXECUTE',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.httpStatus).toBe(503);
    expect(decision.reasonCode).toBe('POLICY_INTEGRITY_INVALID_FAIL_CLOSED');
  });

  it('transitions security state to DEGRADED and denies sensitive mutations when ThreatDetectionEngine is unhealthy', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    usf.threatDetection.setHealthy(false);

    const sensitiveDecision = await usf.firewallEngine.evaluate({
      method: 'POST',
      path: '/api/orders/submit',
      operation: 'ORDER_SUBMIT',
      targetResource: '/api/orders/submit',
      ipAddress: '198.51.100.71',
      principal: makeOwner(),
      requiredPermission: 'ORDER_EXECUTE',
      isPublicRoute: false,
    });

    expect(usf.recoveryController.getState()).toBe('DEGRADED');
    expect(sensitiveDecision.securityDecision).toBe('DENY');
    expect(sensitiveDecision.httpStatus).toBe(503);
    expect(sensitiveDecision.reasonCode).toBe('CRITICAL_OP_BLOCKED_IN_DEGRADED');
  });

  it('fails closed when SecurityDecisionEngine or AccessEvaluator dependency is null', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const brokenEngine = new FirewallEngine({
      policyVersionManager: usf.policyVersionManager,
      policyEngine: usf.policyEngine,
      accessEvaluator: null,
      decisionEngine: usf.decisionEngine,
      enforcementController: usf.enforcementController,
      identityVerifier: usf.identityVerifier,
      serviceIdentityVerifier: usf.serviceIdentityVerifier,
      waf: usf.waf,
      ddos: usf.ddosProtection,
      ipReputation: usf.ipReputation,
      threatDetection: usf.threatDetection,
      containment: usf.threatContainment,
      isolation: usf.serviceIsolation,
      recovery: usf.recoveryController,
      forensicLogger: usf.forensicLogger,
    });

    const decision = await brokenEngine.evaluate({
      method: 'GET',
      path: '/api/health',
      operation: 'READ',
      targetResource: '/api/health',
      ipAddress: '198.51.100.72',
      isPublicRoute: true,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.httpStatus).toBe(503);
    expect(decision.reasonCode).toBe('MISSING_SECURITY_DEPENDENCY_FAIL_CLOSED');
  });
});
