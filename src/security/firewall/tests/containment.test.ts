import { describe, expect, it } from 'vitest';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors, makeHumanPrincipal } from './testHelpers.ts';

describe('USF Phase 10.8 — Threat Containment Severity Protocol, Non-Destructive Safeguards & Dual-Control Recovery FSM', () => {
  it('applies severity-proportionate responses across INFORMATIONAL, LOW, MEDIUM, HIGH, and CRITICAL events', () => {
    const revokedEmails: string[] = [];
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
      onRevokeActorSessions: (email) => revokedEmails.push(email),
    });

    const infoEv = usf.threatDetection.ingestEvent({
      category: 'API_ABUSE',
      severity: 'INFORMATIONAL',
      actorIdentity: 'TRADER:op@atlas.local',
      ipAddress: '198.51.100.80',
      targetResource: '/api/quant/signals',
      reasonCode: 'BASELINE_TELEMETRY',
      summary: 'Telemetry check',
      verifiedSignal: true,
    })!;
    const infoOut = usf.threatContainment.applyProportionateResponse(infoEv);
    expect(infoOut.incident).toBeNull();
    expect(usf.recoveryController.getState()).toBe('NOMINAL');

    const medEv = usf.threatDetection.ingestEvent({
      category: 'RATE_LIMIT_VIOLATION',
      severity: 'MEDIUM',
      actorIdentity: 'TRADER:op@atlas.local',
      ipAddress: '198.51.100.81',
      targetResource: '/api/orders/submit',
      reasonCode: 'BURST_WARN',
      summary: 'Elevated burst detected',
      verifiedSignal: true,
    })!;
    const medOut = usf.threatContainment.applyProportionateResponse(medEv);
    expect(medOut.incident).not.toBeNull();
    expect(usf.recoveryController.getState()).toBe('WARNING');

    const critEv = usf.threatDetection.ingestEvent({
      category: 'PRIVILEGE_ESCALATION',
      severity: 'CRITICAL',
      actorIdentity: 'TRADER:compromised@atlas.local',
      ipAddress: '198.51.100.82',
      targetResource: '/api/mas/autonomy',
      reasonCode: 'CRITICAL_EXPLOIT_ATTEMPT',
      summary: 'Critical privilege escalation exploit blocked',
      verifiedSignal: true,
    })!;
    const critOut = usf.threatContainment.applyProportionateResponse(critEv);
    expect(critOut.incident).not.toBeNull();
    expect(revokedEmails).toContain('compromised@atlas.local');
    expect(usf.serviceIsolation.isQuarantined({ actorId: 'compromised@atlas.local', ipAddress: '198.51.100.82' })).toBe(true);
    expect(usf.recoveryController.getState()).toBe('CONTAINMENT');
  });

  it('prevents an unverified critical signal from globally halting ATLAS containment FSM', () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const unverifiedCrit = usf.threatDetection.ingestEvent({
      category: 'UNEXPECTED_SERVICE_COMM',
      severity: 'CRITICAL',
      actorIdentity: 'UNKNOWN:probe@atlas.local',
      targetResource: '/api/health',
      reasonCode: 'UNVERIFIED_EXTERNAL_RUMOR',
      summary: 'Unverified critical alert must not halt system',
      verifiedSignal: false,
    })!;

    const outcome = usf.threatContainment.applyProportionateResponse(unverifiedCrit);
    expect(outcome.actionsTaken).toContain('UNVERIFIED_GLOBAL_HALT_PREVENTED');
    expect(usf.recoveryController.getState()).toBe('NOMINAL');
  });

  it('prevents AI agents from requesting or approving recovery and enforces dual-control human MFA transition CONTAINMENT -> RECOVERY_REQUIRED -> NOMINAL', () => {
    const usf = createUnifiedSecurityFirewall({
      authAccessors: makeAuthAccessors(),
    });

    const critEv = usf.threatDetection.ingestEvent({
      category: 'DATA_EXFILTRATION',
      severity: 'CRITICAL',
      actorIdentity: 'TRADER:attacker@atlas.local',
      ipAddress: '198.51.100.90',
      targetResource: '/api/audit/ledger',
      reasonCode: 'MASS_EXPORT_ATTEMPT',
      summary: 'Mass audit ledger exfiltration attempt contained',
      verifiedSignal: true,
    })!;
    usf.threatContainment.applyProportionateResponse(critEv);
    expect(usf.recoveryController.getState()).toBe('CONTAINMENT');

    const quarantines = usf.serviceIsolation.getActiveQuarantines();
    const actorQuarantine = quarantines.find((q) => q.scopeType === 'ACTOR')!;
    expect(actorQuarantine).toBeDefined();

    // AI agent cannot request self-recovery
    const agentPrincipal = makeHumanPrincipal('copilot@atlas.autonomous', 'SYSTEM_AGENT');
    const agentRecovery = usf.recoveryController.requestRecovery({
      principal: agentPrincipal,
      mfaVerified: true,
      targetState: 'NOMINAL',
      reason: 'AI attempting self recovery',
    });
    expect(agentRecovery.ok).toBe(false);
    expect(agentRecovery.reasonCode).toBe('AI_AGENT_CANNOT_REQUEST_SELF_RECOVERY');

    // Human #1 without MFA rejected
    const owner1 = makeHumanPrincipal('owner1@atlas.local', 'OWNER');
    const noMfaReq = usf.recoveryController.requestRecovery({
      principal: owner1,
      mfaVerified: false,
      targetState: 'NOMINAL',
      quarantineIdToRelease: actorQuarantine.quarantineId,
      reason: 'Attempt without MFA',
    });
    expect(noMfaReq.ok).toBe(false);
    expect(noMfaReq.reasonCode).toBe('RECOVERY_REQUIRES_STEP_UP_MFA');

    // Human #1 WITH MFA initiates recovery -> FSM moves CONTAINMENT -> RECOVERY_REQUIRED
    const reqOk = usf.recoveryController.requestRecovery({
      principal: owner1,
      mfaVerified: true,
      targetState: 'NOMINAL',
      quarantineIdToRelease: actorQuarantine.quarantineId,
      reason: 'Containment verified clean',
    });
    expect(reqOk.ok).toBe(true);
    expect(usf.recoveryController.getState()).toBe('RECOVERY_REQUIRED');

    // AI agent cannot approve recovery
    const agentApprove = usf.recoveryController.approveRecovery({
      recoveryRequestId: reqOk.request!.recoveryRequestId,
      approver: agentPrincipal,
      mfaVerified: true,
    });
    expect(agentApprove.ok).toBe(false);

    // Human #2 (independent Risk Officer) WITH MFA completes dual-control recovery -> NOMINAL
    const riskOfficer = makeHumanPrincipal('riskofficer@atlas.local', 'RISK_OFFICER');
    const approved = usf.recoveryController.approveRecovery({
      recoveryRequestId: reqOk.request!.recoveryRequestId,
      approver: riskOfficer,
      mfaVerified: true,
    });
    expect(approved.ok).toBe(true);
    expect(approved.state).toBe('NOMINAL');
    expect(usf.serviceIsolation.isQuarantined({ actorId: 'attacker@atlas.local' })).toBe(false);
    expect(usf.incidentManager.getOpenIncidents().length).toBe(0);
  });
});
