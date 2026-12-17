import crypto from 'crypto';
import type {
  FirewallDecision,
  FirewallEvaluationRequest,
  SecurityDecisionPayload,
} from './types.ts';

export class SecurityDecisionEngine {
  public synthesize(params: {
    request: FirewallEvaluationRequest;
    actorIdentity: string;
    serviceIdentity: string;
    policyVersion: string;
    decision: FirewallDecision;
    reasonCode: string;
    evidenceReferences: string[];
    stageTrace: SecurityDecisionPayload['stageTrace'];
    riskScore: number;
  }): SecurityDecisionPayload {
    const statusMap: Record<FirewallDecision, number> = {
      ALLOW: 200,
      DENY: 403,
      QUARANTINE: 423,
      ESCALATE: 403,
    };
    let httpStatus = statusMap[params.decision];
    if (params.reasonCode === 'UNKNOWN_IDENTITY_DENIED' || params.reasonCode === 'NO_VERIFIED_IDENTITY') {
      httpStatus = 401;
    } else if (params.reasonCode.includes('RATE_LIMIT') || params.reasonCode.includes('DDOS')) {
      httpStatus = 429;
    } else if (
      params.reasonCode.includes('FAIL_CLOSED') ||
      params.reasonCode.includes('UNAVAILABLE') ||
      params.reasonCode.includes('CRITICAL_OP_BLOCKED_IN_DEGRADED')
    ) {
      httpStatus = 503;
    }

    return {
      requestId: params.request.requestId || `usf_req_${crypto.randomUUID().slice(0, 12)}`,
      actorIdentity: params.actorIdentity || 'ANONYMOUS',
      serviceIdentity: params.serviceIdentity || 'NONE',
      requestedOperation: params.request.operation,
      targetResource: params.request.targetResource,
      policyVersion: params.policyVersion || 'UNKNOWN',
      securityDecision: params.decision,
      reasonCode: params.reasonCode,
      timestamp: new Date().toISOString(),
      correlationId:
        params.request.correlationId || `usf_corr_${crypto.randomUUID().slice(0, 12)}`,
      evidenceReferences: Array.from(new Set(params.evidenceReferences)).slice(0, 24),
      stageTrace: params.stageTrace,
      riskScore: Math.max(0, Math.min(100, Math.round(params.riskScore))),
      httpStatus,
    };
  }
}
