import type express from 'express';
import {
  type AuthenticatedPrincipal,
  type AuthStateAccessors,
  verifyStepUpMfaForPrincipal,
} from '../../../lib/serverAuth.ts';

export class MFAEnforcer {
  constructor(private readonly authAccessors: AuthStateAccessors) {}

  public evaluate(params: {
    principal: AuthenticatedPrincipal | null;
    headers?: Record<string, string | string[] | undefined>;
    body?: unknown;
    explicitMfaVerified?: boolean;
    requiredMfa: boolean;
  }): { verified: boolean; method: string; reasonCode: string } {
    const { principal, headers, body, explicitMfaVerified, requiredMfa } = params;

    if (explicitMfaVerified) {
      return {
        verified: true,
        method: 'EXPLICIT_CONTEXT_VERIFIED',
        reasonCode: 'MFA_VERIFIED',
      };
    }

    if (!principal) {
      return {
        verified: false,
        method: 'NONE',
        reasonCode: requiredMfa ? 'MFA_STEP_UP_REQUIRED' : 'NO_PRINCIPAL',
      };
    }

    const syntheticReq = {
      headers: headers ?? {},
      body: body ?? {},
    } as unknown as express.Request;

    const result = verifyStepUpMfaForPrincipal(syntheticReq, principal, this.authAccessors);
    if (result.verified) {
      return {
        verified: true,
        method: result.method,
        reasonCode: 'MFA_VERIFIED',
      };
    }

    return {
      verified: false,
      method: result.method,
      reasonCode: requiredMfa ? 'MFA_STEP_UP_REQUIRED' : 'MFA_NOT_PRESENT',
    };
  }
}
