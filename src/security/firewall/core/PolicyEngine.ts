import type {
  FirewallDecision,
  PolicyManifestSnapshot,
  UsfPolicyEvaluationContext,
} from './types.ts';

export interface PolicyRuleMatch {
  policyId: string;
  ruleId: string;
  decision: FirewallDecision;
  reasonCode: string;
  evidence: string[];
}

export class PolicyEngine {
  /**
   * Deterministic strict default-DENY policy evaluator.
   * Rejects unknown identities, tampered policies, invalid states, AI policy mutation, and live trading bypass attempts.
   */
  public evaluate(
    manifest: PolicyManifestSnapshot,
    ctx: UsfPolicyEvaluationContext
  ): PolicyRuleMatch {
    if (!manifest.valid || manifest.tampered || Object.keys(manifest.policies).length === 0) {
      return {
        policyId: 'USF-DEFAULT-DENY',
        ruleId: 'FAIL_CLOSED_POLICY_CORRUPTION',
        decision: 'DENY',
        reasonCode: 'POLICY_INTEGRITY_INVALID_FAIL_CLOSED',
        evidence: [
          `manifestHash=${manifest.manifestHash}`,
          ...(manifest.errorReason ? [manifest.errorReason] : []),
        ],
      };
    }

    const master = manifest.policies['USF-DEFAULT-DENY'];
    if (!master || master.defaultDecision !== 'DENY') {
      return {
        policyId: 'USF-DEFAULT-DENY',
        ruleId: 'MISSING_OR_WEAKENED_DEFAULT_DENY',
        decision: 'DENY',
        reasonCode: 'DEFAULT_DENY_INVARIANT_VIOLATION',
        evidence: ['defaultDecision!=DENY'],
      };
    }

    const { request, principal, serviceIdentity, securityState, payloadRiskFlags, quarantined } =
      ctx;

    if (quarantined) {
      return {
        policyId: 'USF-DEFAULT-DENY',
        ruleId: 'ACTIVE_QUARANTINE_BLOCK',
        decision: 'QUARANTINE',
        reasonCode: 'ACTOR_OR_COMPONENT_QUARANTINED',
        evidence: [`actor=${principal?.email ?? request.ipAddress}`],
      };
    }

    if (securityState === 'HALTED') {
      const isRecoveryPath =
        request.path.startsWith('/api/security/firewall/recover') ||
        request.path === '/api/health';
      if (!isRecoveryPath) {
        return {
          policyId: 'USF-ADMIN-GOVERNANCE',
          ruleId: 'SECURITY_STATE_HALTED',
          decision: 'DENY',
          reasonCode: 'SYSTEM_SECURITY_HALTED',
          evidence: [`securityState=${securityState}`],
        };
      }
    }

    // Never allow AI agents or autonomous actors to mutate firewall policies, disable monitoring, or self-approve recovery
    const lowerPath = request.path.toLowerCase();
    const isSecurityControlEndpoint =
      lowerPath.startsWith('/api/security/firewall') ||
      lowerPath.startsWith('/api/mas/autonomy') ||
      lowerPath.startsWith('/api/auth/users');

    if (
      (request.isAutonomousCaller ||
        principal?.role === 'SYSTEM_AGENT' ||
        serviceIdentity?.serviceKind === 'AI_AGENT') &&
      (isSecurityControlEndpoint ||
        request.operation.includes('POLICY_MUTATE') ||
        request.operation.includes('MONITORING_DISABLE') ||
        request.operation.includes('RECOVERY_APPROVE'))
    ) {
      return {
        policyId: 'USF-AI-AGENT-FIREWALL',
        ruleId: 'FORBID_AI_SECURITY_GOVERNANCE_MUTATION',
        decision: 'QUARANTINE',
        reasonCode: 'AI_AGENT_SECURITY_MUTATION_PROHIBITED',
        evidence: [`operation=${request.operation}`, `path=${request.path}`],
      };
    }

    if (payloadRiskFlags.length > 0) {
      return {
        policyId: 'USF-API-GATEWAY',
        ruleId: 'WAF_MALICIOUS_PAYLOAD_DETECTED',
        decision: 'DENY',
        reasonCode: `WAF_BLOCKED_${payloadRiskFlags[0]}`,
        evidence: payloadRiskFlags,
      };
    }

    if (
      (securityState === 'CONTAINMENT' ||
        securityState === 'RECOVERY_REQUIRED' ||
        securityState === 'DEGRADED') &&
      (lowerPath.startsWith('/api/orders/submit') ||
        lowerPath.startsWith('/api/paper/orders') ||
        lowerPath.startsWith('/api/mcc/cash')) &&
      request.method.toUpperCase() !== 'GET'
    ) {
      return {
        policyId: 'USF-TRADING-BOUNDARY',
        ruleId: 'RESTRICT_EXECUTION_IN_DEGRADED_OR_CONTAINMENT',
        decision: 'DENY',
        reasonCode: `CRITICAL_OP_BLOCKED_IN_${securityState}`,
        evidence: [`securityState=${securityState}`, `path=${request.path}`],
      };
    }

    const normalizedMethodPath = `${request.method.toUpperCase()}:${request.path.replace(/^\/api\/v1(?=\/|$)/, '/api')}`;
    const publicAllowlist = Array.isArray(master.parsed.publicAllowlistRoutes)
      ? (master.parsed.publicAllowlistRoutes as unknown[]).map(String)
      : [];

    const isExplicitlyPublic =
      Boolean(request.isPublicRoute) ||
      publicAllowlist.some(
        (entry) =>
          entry === normalizedMethodPath ||
          (normalizedMethodPath.startsWith(`${entry}/`) && request.method.toUpperCase() === 'GET')
      );

    if (!principal && !serviceIdentity && !isExplicitlyPublic) {
      return {
        policyId: 'USF-DEFAULT-DENY',
        ruleId: 'REQUIRE_IDENTITY_NON_PUBLIC',
        decision: 'DENY',
        reasonCode: 'UNKNOWN_IDENTITY_DENIED',
        evidence: [`route=${normalizedMethodPath}`],
      };
    }

    if (request.requiredMfa && !ctx.mfaVerified) {
      return {
        policyId: 'USF-ADMIN-GOVERNANCE',
        ruleId: 'STEP_UP_MFA_REQUIRED',
        decision: 'ESCALATE',
        reasonCode: 'MFA_STEP_UP_REQUIRED',
        evidence: [`operation=${request.operation}`],
      };
    }

    // Live trading hard-lock policy enforcement
    const tradingPolicy = manifest.policies['USF-TRADING-BOUNDARY'];
    if (
      tradingPolicy?.parsed.liveTradingHardLock === true &&
      process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true' &&
      request.environment === 'LIVE_PRODUCTION'
    ) {
      return {
        policyId: 'USF-TRADING-BOUNDARY',
        ruleId: 'LIVE_TRADING_HARD_LOCK',
        decision: 'DENY',
        reasonCode: 'LIVE_TRADING_HARD_LOCK_ACTIVE',
        evidence: ['ATLAS_LIVE_TRADING_ENABLED=false'],
      };
    }

    if (isExplicitlyPublic || principal || serviceIdentity) {
      return {
        policyId: master.policyId,
        ruleId: isExplicitlyPublic ? 'PUBLIC_ALLOWLIST_MATCH' : 'AUTHENTICATED_POLICY_MATCH',
        decision: 'ALLOW',
        reasonCode: 'POLICY_ALLOW',
        evidence: [`route=${normalizedMethodPath}`],
      };
    }

    return {
      policyId: 'USF-DEFAULT-DENY',
      ruleId: 'DEFAULT_FALLBACK_DENY',
      decision: 'DENY',
      reasonCode: 'DEFAULT_DENY_NO_MATCHING_RULE',
      evidence: [`route=${normalizedMethodPath}`],
    };
  }
}
