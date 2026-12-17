import type { AuthenticatedPrincipal } from '../../../lib/serverAuth.ts';
import type { IdentityVerifier } from '../identity/IdentityVerifier.ts';
import type { ServiceIdentityVerifier } from '../identity/ServiceIdentityVerifier.ts';
import type { ForensicLogger } from '../monitoring/ForensicLogger.ts';
import type { ThreatDetectionEngine } from '../monitoring/ThreatDetectionEngine.ts';
import type { DDoSProtection } from '../perimeter/DDoSProtection.ts';
import type { IPReputationService } from '../perimeter/IPReputationService.ts';
import type { WebApplicationFirewall } from '../perimeter/WebApplicationFirewall.ts';
import type { RecoveryController } from '../response/RecoveryController.ts';
import type { ServiceIsolation } from '../response/ServiceIsolation.ts';
import type { ThreatContainment } from '../response/ThreatContainment.ts';
import type { AccessEvaluator } from './AccessEvaluator.ts';
import type { EnforcementController } from './EnforcementController.ts';
import type { PolicyEngine } from './PolicyEngine.ts';
import type { PolicyVersionManager } from './PolicyVersionManager.ts';
import type { SecurityDecisionEngine } from './SecurityDecisionEngine.ts';
import type {
  FirewallDecision,
  FirewallEvaluationRequest,
  SecurityDecisionPayload,
  VerifiedServiceIdentity,
} from './types.ts';

export interface FirewallDependencies {
  policyVersionManager: PolicyVersionManager | null;
  policyEngine: PolicyEngine | null;
  accessEvaluator: AccessEvaluator | null;
  decisionEngine: SecurityDecisionEngine | null;
  enforcementController: EnforcementController | null;
  identityVerifier: IdentityVerifier | null;
  serviceIdentityVerifier: ServiceIdentityVerifier | null;
  waf: WebApplicationFirewall | null;
  ddos: DDoSProtection | null;
  ipReputation: IPReputationService | null;
  threatDetection: ThreatDetectionEngine | null;
  containment: ThreatContainment | null;
  isolation: ServiceIsolation | null;
  recovery: RecoveryController | null;
  forensicLogger: ForensicLogger | null;
}

export class FirewallEngine {
  private totalEvaluations = 0;
  private deniedCount = 0;
  private quarantinedCount = 0;
  private escalatedCount = 0;

  constructor(private readonly deps: FirewallDependencies) {}

  private buildFailClosedPayload(
    request: FirewallEvaluationRequest,
    reasonCode: string,
    stageTrace: SecurityDecisionPayload['stageTrace']
  ): SecurityDecisionPayload {
    this.deniedCount += 1;
    return {
      requestId: request.requestId || `usf_fail_${Date.now()}`,
      actorIdentity: request.principal?.email || 'UNKNOWN',
      serviceIdentity: 'NONE',
      requestedOperation: request.operation,
      targetResource: request.targetResource,
      policyVersion: this.deps.policyVersionManager?.getSnapshot().version ?? 'UNAVAILABLE',
      securityDecision: 'DENY',
      reasonCode,
      timestamp: new Date().toISOString(),
      correlationId: request.correlationId || `usf_corr_${Date.now()}`,
      evidenceReferences: [reasonCode],
      stageTrace,
      riskScore: 100,
      httpStatus: 503,
    };
  }

  /**
   * Mandatory Sequential 9-Stage Evaluation Pipeline:
   * (1) Identity verification
   * (2) Service identity verification
   * (3) Permission evaluation
   * (4) Resource boundary verification
   * (5) Request validation
   * (6) Policy evaluation
   * (7) Security risk assessment
   * (8) Enforcement decision
   * (9) Audit recording
   */
  public async evaluate(request: FirewallEvaluationRequest): Promise<SecurityDecisionPayload> {
    this.totalEvaluations += 1;
    const stageTrace: SecurityDecisionPayload['stageTrace'] = [];
    const evidence: string[] = [];

    // Fail-closed guard if any core security dependency is missing
    if (
      !this.deps.policyVersionManager ||
      !this.deps.policyEngine ||
      !this.deps.accessEvaluator ||
      !this.deps.decisionEngine ||
      !this.deps.enforcementController ||
      !this.deps.identityVerifier ||
      !this.deps.serviceIdentityVerifier ||
      !this.deps.recovery ||
      !this.deps.isolation
    ) {
      stageTrace.push({
        stage: 0,
        name: 'DEPENDENCY_HEALTH',
        passed: false,
        decision: 'DENY',
        reasonCode: 'MISSING_SECURITY_DEPENDENCY_FAIL_CLOSED',
      });
      return this.buildFailClosedPayload(
        request,
        'MISSING_SECURITY_DEPENDENCY_FAIL_CLOSED',
        stageTrace
      );
    }

    // If threat monitoring becomes unavailable, transition health to DEGRADED and restrict critical ops
    const monitoringHealthy = Boolean(
      this.deps.threatDetection && this.deps.threatDetection.isHealthy()
    );
    if (!monitoringHealthy && this.deps.recovery.getState() === 'NOMINAL') {
      this.deps.recovery.transitionTo(
        'DEGRADED',
        'THREAT_MONITORING_UNAVAILABLE',
        'USF_SUPERVISOR'
      );
    }

    // Stage 1: Identity verification
    let principal: AuthenticatedPrincipal | null = request.principal ?? null;
    if (!principal && request.token) {
      const idRes = await this.deps.identityVerifier.verifyToken(request.token);
      if (!idRes.valid) {
        stageTrace.push({
          stage: 1,
          name: 'IDENTITY_VERIFICATION',
          passed: false,
          decision: 'DENY',
          reasonCode: idRes.reasonCode,
        });
        this.deniedCount += 1;
        this.deps.threatDetection?.ingestEvent({
          category: 'SESSION_HIJACKING_INDICATOR',
          severity: 'MEDIUM',
          actorIdentity: 'UNVERIFIED_BEARER',
          ipAddress: request.ipAddress,
          targetResource: request.targetResource,
          reasonCode: idRes.reasonCode,
          summary: `Invalid or expired bearer token rejected on ${request.targetResource}`,
          correlationId: request.correlationId,
          verifiedSignal: true,
        });
        const payload = this.deps.decisionEngine.synthesize({
          request,
          actorIdentity: 'INVALID_TOKEN',
          serviceIdentity: 'NONE',
          policyVersion: this.deps.policyVersionManager.getSnapshot().version,
          decision: 'DENY',
          reasonCode: idRes.reasonCode,
          evidenceReferences: ['stage=1', idRes.reasonCode],
          stageTrace,
          riskScore: 65,
        });
        this.deps.forensicLogger?.recordDecision(payload);
        return payload;
      }
      principal = idRes.principal;
    }

    stageTrace.push({
      stage: 1,
      name: 'IDENTITY_VERIFICATION',
      passed: true,
      decision: 'ALLOW',
      reasonCode: principal ? 'HUMAN_IDENTITY_VERIFIED' : 'ANONYMOUS_CONTEXT',
    });
    const actorIdentity = principal ? `${principal.role}:${principal.email}` : `IP:${request.ipAddress}`;

    // Stage 2: Service identity verification
    let serviceIdentity: VerifiedServiceIdentity | null = null;
    const rawSvcToken =
      request.serviceToken ??
      (typeof request.headers?.['x-atlas-service-token'] === 'string'
        ? request.headers['x-atlas-service-token']
        : null);

    if (rawSvcToken) {
      const svcCheck = this.deps.serviceIdentityVerifier.verifyToken(rawSvcToken);
      if (!svcCheck.valid || !svcCheck.identity) {
        stageTrace.push({
          stage: 2,
          name: 'SERVICE_IDENTITY_VERIFICATION',
          passed: false,
          decision: 'DENY',
          reasonCode: svcCheck.reasonCode,
        });
        this.deniedCount += 1;
        this.deps.threatDetection?.ingestEvent({
          category: 'UNEXPECTED_SERVICE_COMM',
          severity: 'HIGH',
          actorIdentity,
          ipAddress: request.ipAddress,
          targetResource: request.targetResource,
          reasonCode: svcCheck.reasonCode,
          summary: `Forged, expired, or replayed service identity token rejected (${svcCheck.reasonCode})`,
          correlationId: request.correlationId,
          verifiedSignal: true,
        });
        const payload = this.deps.decisionEngine.synthesize({
          request,
          actorIdentity,
          serviceIdentity: 'INVALID_SERVICE_TOKEN',
          policyVersion: this.deps.policyVersionManager.getSnapshot().version,
          decision: 'DENY',
          reasonCode: svcCheck.reasonCode,
          evidenceReferences: ['stage=2', svcCheck.reasonCode],
          stageTrace,
          riskScore: 85,
        });
        this.deps.forensicLogger?.recordDecision(payload);
        return payload;
      }
      serviceIdentity = svcCheck.identity;
    }

    stageTrace.push({
      stage: 2,
      name: 'SERVICE_IDENTITY_VERIFICATION',
      passed: true,
      decision: 'ALLOW',
      reasonCode: serviceIdentity ? `SERVICE_VERIFIED:${serviceIdentity.serviceKind}` : 'NO_SERVICE_TOKEN',
    });
    const serviceIdentityLabel = serviceIdentity
      ? `${serviceIdentity.serviceKind}:${serviceIdentity.serviceId}`
      : 'DIRECT_CALLER';

    // Stage 3 & Stage 4: Permission evaluation & Resource boundary verification
    const securityState = this.deps.recovery.getState();
    const accessResult = this.deps.accessEvaluator.evaluate({
      request,
      principal,
      serviceIdentity,
      securityState,
    });
    evidence.push(...accessResult.evidence);

    const isPermDeny =
      !accessResult.allowed &&
      (accessResult.reasonCode.startsWith('RBAC_') ||
        accessResult.reasonCode.startsWith('SERVICE_SCOPE') ||
        accessResult.reasonCode === 'NO_VERIFIED_IDENTITY');

    stageTrace.push({
      stage: 3,
      name: 'PERMISSION_EVALUATION',
      passed: !isPermDeny,
      decision: isPermDeny ? 'DENY' : 'ALLOW',
      reasonCode: isPermDeny ? accessResult.reasonCode : 'PERMISSION_CHECK_PASSED',
    });

    const isBoundaryDeny = !accessResult.allowed && !isPermDeny;
    stageTrace.push({
      stage: 4,
      name: 'RESOURCE_BOUNDARY_VERIFICATION',
      passed: accessResult.allowed,
      decision: isBoundaryDeny
        ? accessResult.reasonCode === 'MFA_STEP_UP_REQUIRED'
          ? 'ESCALATE'
          : 'DENY'
        : 'ALLOW',
      reasonCode: accessResult.allowed ? 'BOUNDARY_OK' : accessResult.reasonCode,
    });

    // Stage 5: Request validation (WAF, DDoS, structural safety)
    const payloadRiskFlags: string[] = [];
    if (request.bypassValidationFailure) {
      payloadRiskFlags.push('REQUEST_VALIDATION_FAILED');
    }
    if (this.deps.waf) {
      const wafRes = this.deps.waf.inspectRequest({
        method: request.method,
        path: request.path,
        query: request.query,
        body: request.body,
        headers: request.headers,
      });
      if (!wafRes.clean) {
        payloadRiskFlags.push(...wafRes.threats);
      }
    }

    if (this.deps.ddos) {
      const ddosCheck = this.deps.ddos.checkAndRecord(request.ipAddress, request.path);
      if (!ddosCheck.allowed) {
        payloadRiskFlags.push(ddosCheck.reasonCode);
      }
    }

    const requestValid = payloadRiskFlags.length === 0;
    stageTrace.push({
      stage: 5,
      name: 'REQUEST_VALIDATION',
      passed: requestValid,
      decision: requestValid ? 'ALLOW' : 'DENY',
      reasonCode: requestValid ? 'REQUEST_VALID' : payloadRiskFlags[0],
    });

    // Stage 6: Policy evaluation (default DENY)
    const manifest = this.deps.policyVersionManager.getSnapshot();
    const quarantined = this.deps.isolation.isQuarantined({
      actorId: principal?.email,
      ipAddress: request.ipAddress,
      serviceId: serviceIdentity?.serviceId,
    });

    const ipRiskScore = this.deps.ipReputation?.getRiskScore(request.ipAddress) ?? 0;

    const policyMatch = this.deps.policyEngine.evaluate(manifest, {
      request,
      principal,
      serviceIdentity,
      securityState,
      requiredPermission: request.requiredPermission,
      requiredClassification: request.requiredClassification,
      mfaVerified: accessResult.mfaVerified,
      payloadRiskFlags,
      ipRiskScore,
      quarantined,
    });
    evidence.push(...policyMatch.evidence);

    stageTrace.push({
      stage: 6,
      name: 'POLICY_EVALUATION',
      passed: policyMatch.decision === 'ALLOW',
      decision: policyMatch.decision,
      reasonCode: policyMatch.reasonCode,
    });

    // Stage 7: Security risk assessment
    let riskScore = ipRiskScore;
    if (payloadRiskFlags.length > 0) riskScore += 45;
    if (!accessResult.allowed) riskScore += 30;
    if (quarantined) riskScore += 50;
    if (!monitoringHealthy) riskScore += 20;
    riskScore = Math.min(100, riskScore);

    let finalDecision: FirewallDecision = policyMatch.decision;
    let finalReason = policyMatch.reasonCode;

    if (!accessResult.allowed && finalDecision === 'ALLOW') {
      finalDecision = accessResult.reasonCode === 'MFA_STEP_UP_REQUIRED' ? 'ESCALATE' : 'DENY';
      finalReason = accessResult.reasonCode;
    }

    if (riskScore >= 85 && finalDecision === 'DENY' && payloadRiskFlags.length > 0) {
      this.deps.ipReputation?.recordViolation(request.ipAddress, 35, payloadRiskFlags[0]);
    }

    stageTrace.push({
      stage: 7,
      name: 'SECURITY_RISK_ASSESSMENT',
      passed: riskScore < 80,
      decision: finalDecision,
      reasonCode: `RISK_SCORE_${riskScore}`,
    });

    // Stage 8: Enforcement decision
    const draftPayload = this.deps.decisionEngine.synthesize({
      request,
      actorIdentity,
      serviceIdentity: serviceIdentityLabel,
      policyVersion: manifest.version,
      decision: finalDecision,
      reasonCode: finalReason,
      evidenceReferences: evidence,
      stageTrace,
      riskScore,
    });

    const enforced = this.deps.enforcementController.enforce(draftPayload);
    stageTrace.push({
      stage: 8,
      name: 'ENFORCEMENT_DECISION',
      passed: enforced.permitted,
      decision: enforced.decision,
      reasonCode: enforced.payload.reasonCode,
    });

    if (enforced.decision === 'DENY') this.deniedCount += 1;
    if (enforced.decision === 'QUARANTINE') this.quarantinedCount += 1;
    if (enforced.decision === 'ESCALATE') this.escalatedCount += 1;

    // Emit threat telemetry if blocked
    if (!enforced.permitted && this.deps.threatDetection) {
      const category =
        payloadRiskFlags.some((f) => f.includes('RATE_LIMIT') || f.includes('DDOS'))
          ? 'RATE_LIMIT_VIOLATION'
          : payloadRiskFlags.length > 0
          ? 'MALICIOUS_PAYLOAD'
          : enforced.payload.reasonCode.includes('AI_AGENT')
          ? 'AI_TOOL_MISUSE'
          : 'PRIVILEGE_ESCALATION';

      const severity =
        enforced.decision === 'QUARANTINE' || riskScore >= 80
          ? 'HIGH'
          : payloadRiskFlags.length > 0
          ? 'HIGH'
          : 'LOW';

      const detection = this.deps.threatDetection.ingestEvent({
        category,
        severity,
        actorIdentity,
        serviceIdentity: serviceIdentityLabel,
        ipAddress: request.ipAddress,
        targetResource: request.targetResource,
        reasonCode: enforced.payload.reasonCode,
        summary: `USF ${enforced.decision}: ${enforced.payload.reasonCode} on ${request.operation} ${request.targetResource}`,
        correlationId: enforced.payload.correlationId,
        verifiedSignal: true,
      });

      if (detection && this.deps.containment) {
        this.deps.containment.applyProportionateResponse(detection);
      }
    }

    // Stage 9: Audit recording
    stageTrace.push({
      stage: 9,
      name: 'AUDIT_RECORDING',
      passed: true,
      decision: enforced.decision,
      reasonCode: 'FORENSIC_RECORDED',
    });
    this.deps.forensicLogger?.recordDecision(enforced.payload);

    return enforced.payload;
  }

  public getStats() {
    return {
      totalEvaluations: this.totalEvaluations,
      deniedCount: this.deniedCount,
      quarantinedCount: this.quarantinedCount,
      escalatedCount: this.escalatedCount,
      policySnapshot: this.deps.policyVersionManager?.getSnapshot() ?? null,
    };
  }
}
