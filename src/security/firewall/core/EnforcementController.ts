import type { FirewallDecision, SecurityDecisionPayload } from './types.ts';

export class EnforcementController {
  private lastFailedClosedReason: string | null = null;

  public enforce(decisionPayload: SecurityDecisionPayload): {
    permitted: boolean;
    decision: FirewallDecision;
    httpStatus: number;
    payload: SecurityDecisionPayload;
  } {
    // Fail-closed invariant: only explicit ALLOW passes, and never if policyVersion is missing/corrupted
    const policyCorrupted =
      !decisionPayload.policyVersion ||
      decisionPayload.policyVersion === 'CORRUPTED_FAIL_CLOSED' ||
      decisionPayload.policyVersion === 'UNKNOWN';

    if (policyCorrupted && decisionPayload.securityDecision === 'ALLOW') {
      this.lastFailedClosedReason = 'CORRUPTED_OR_MISSING_POLICY_VERSION';
      const forcedDeny: SecurityDecisionPayload = {
        ...decisionPayload,
        securityDecision: 'DENY',
        reasonCode: 'FAIL_CLOSED_POLICY_INTEGRITY',
        httpStatus: 503,
      };
      return {
        permitted: false,
        decision: 'DENY',
        httpStatus: 503,
        payload: forcedDeny,
      };
    }

    const permitted = decisionPayload.securityDecision === 'ALLOW';
    return {
      permitted,
      decision: decisionPayload.securityDecision,
      httpStatus: decisionPayload.httpStatus,
      payload: decisionPayload,
    };
  }

  public getLastFailedClosedReason(): string | null {
    return this.lastFailedClosedReason;
  }
}
