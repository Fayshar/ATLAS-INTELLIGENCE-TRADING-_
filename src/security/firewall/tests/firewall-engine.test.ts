import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { FirewallEngine } from '../core/FirewallEngine.ts';
import { PolicyVersionManager } from '../core/PolicyVersionManager.ts';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors } from './testHelpers.ts';

describe('USF Phase 10.1 — FirewallEngine Sequential Pipeline, Default-Deny & Policy Tamper Protection', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('executes all 9 sequential evaluation stages and returns the mandatory 11-field SecurityDecisionPayload', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const decision = await usf.firewallEngine.evaluate({
      method: 'GET',
      path: '/api/quant/signals',
      operation: 'READ',
      targetResource: '/api/quant/signals',
      ipAddress: '198.51.100.10',
      isPublicRoute: true,
    });

    expect(decision.securityDecision).toBe('ALLOW');
    expect(decision.stageTrace.map((s) => s.stage)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(decision.stageTrace.map((s) => s.name)).toEqual([
      'IDENTITY_VERIFICATION',
      'SERVICE_IDENTITY_VERIFICATION',
      'PERMISSION_EVALUATION',
      'RESOURCE_BOUNDARY_VERIFICATION',
      'REQUEST_VALIDATION',
      'POLICY_EVALUATION',
      'SECURITY_RISK_ASSESSMENT',
      'ENFORCEMENT_DECISION',
      'AUDIT_RECORDING',
    ]);

    // Mandatory 11-field contract
    expect(decision.requestId).toBeTruthy();
    expect(decision.actorIdentity).toBeTruthy();
    expect(decision.serviceIdentity).toBeTruthy();
    expect(decision.requestedOperation).toBe('READ');
    expect(decision.targetResource).toBe('/api/quant/signals');
    expect(decision.policyVersion.startsWith('2026.12.16-v1#')).toBe(true);
    expect(decision.securityDecision).toBe('ALLOW');
    expect(decision.reasonCode).toBeTruthy();
    expect(decision.timestamp).toBeTruthy();
    expect(decision.correlationId).toBeTruthy();
    expect(Array.isArray(decision.evidenceReferences)).toBe(true);
  });

  it('enforces default-DENY on non-public protected endpoints without verified credentials', async () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const decision = await usf.firewallEngine.evaluate({
      method: 'GET',
      path: '/api/security/firewall/telemetry',
      operation: 'READ',
      targetResource: '/api/security/firewall/telemetry',
      ipAddress: '198.51.100.11',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.httpStatus).toBeGreaterThanOrEqual(401);
  });

  it('detects YAML policy tampering on disk and refuses execution (fail-closed)', async () => {
    const srcPolicies = path.resolve(process.cwd(), 'src/security/firewall/policies');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usf-policy-tamper-'));
    tempDirs.push(tmpDir);
    for (const file of fs.readdirSync(srcPolicies)) {
      fs.copyFileSync(path.join(srcPolicies, file), path.join(tmpDir, file));
    }

    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
      policyDir: tmpDir,
    });
    expect(usf.policyVersionManager.getSnapshot().valid).toBe(true);

    // Tamper with default-deny policy to say ALLOW
    const targetFile = path.join(tmpDir, 'default-deny.yaml');
    const modified = fs
      .readFileSync(targetFile, 'utf8')
      .replace('defaultDecision: "DENY"', 'defaultDecision: "ALLOW"');
    fs.writeFileSync(targetFile, modified, 'utf8');

    const verified = usf.policyVersionManager.verifyIntegrityOnDisk();
    expect(verified.valid).toBe(false);
    expect(verified.tampered).toBe(true);

    const decision = await usf.firewallEngine.evaluate({
      method: 'GET',
      path: '/api/health',
      operation: 'READ',
      targetResource: '/api/health',
      ipAddress: '198.51.100.12',
      isPublicRoute: true,
    });
    expect(decision.securityDecision).toBe('DENY');
    expect(decision.reasonCode).toBe('POLICY_INTEGRITY_INVALID_FAIL_CLOSED');
  });

  it('rejects any attempt by PolicyVersionManager to load an invalid policy directory', () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usf-policy-missing-'));
    tempDirs.push(emptyDir);
    const mgr = new PolicyVersionManager(emptyDir);
    const snap = mgr.getSnapshot();
    expect(snap.valid).toBe(false);
    expect(snap.errorReason).toContain('MISSING_POLICY_FILE');
  });

  it('fails closed immediately if any core engine dependency is null', async () => {
    const brokenEngine = new FirewallEngine({
      policyVersionManager: null,
      policyEngine: null,
      accessEvaluator: null,
      decisionEngine: null,
      enforcementController: null,
      identityVerifier: null,
      serviceIdentityVerifier: null,
      waf: null,
      ddos: null,
      ipReputation: null,
      threatDetection: null,
      containment: null,
      isolation: null,
      recovery: null,
      forensicLogger: null,
    });

    const decision = await brokenEngine.evaluate({
      method: 'POST',
      path: '/api/orders/submit',
      operation: 'ORDER_SUBMIT',
      targetResource: '/api/orders/submit',
      ipAddress: '198.51.100.13',
      isPublicRoute: false,
    });

    expect(decision.securityDecision).toBe('DENY');
    expect(decision.httpStatus).toBe(503);
    expect(decision.reasonCode).toBe('MISSING_SECURITY_DEPENDENCY_FAIL_CLOSED');
  });
});
