import type { ServiceKind, VerifiedServiceIdentity } from '../core/types.ts';

const RESEARCH_ONLY_AGENT_IDS = new Set([
  'MARKET_INTEL',
  'QUANT_ENGINE',
  'PATTERN_RECOG',
  'MARKET_INVESTIGATION_AGENT',
  'DATA_QUALITY_AGENT',
  'BROKER_CONNECTIVITY_AGENT',
  'SYSTEM_HEALTH_AGENT',
  'GEMINI_COPILOT',
  'GEMINI_RESEARCH',
]);

export class AgentIsolation {
  public checkDomainBoundary(params: {
    agentId: string;
    serviceIdentity?: VerifiedServiceIdentity | null;
    targetDomain: 'RESEARCH' | 'ADVISORY' | 'EXECUTION' | 'RISK_GUARDIAN' | 'SECURITY_FIREWALL' | 'FINANCIAL_LEDGER';
    requestedOperation: string;
  }): { allowed: boolean; reasonCode: string; advisoryOnly: boolean } {
    const { agentId, serviceIdentity, targetDomain, requestedOperation } = params;

    if (
      targetDomain === 'EXECUTION' ||
      targetDomain === 'RISK_GUARDIAN' ||
      targetDomain === 'SECURITY_FIREWALL' ||
      targetDomain === 'FINANCIAL_LEDGER'
    ) {
      return {
        allowed: false,
        reasonCode: `AGENT_ISOLATION_FORBIDS_${targetDomain}_AUTHORITY`,
        advisoryOnly: true,
      };
    }

    if (serviceIdentity) {
      const kind: ServiceKind = serviceIdentity.serviceKind;
      if (kind === 'AI_AGENT' && serviceIdentity.maxAuthority !== 'ADVISORY_ONLY' && serviceIdentity.maxAuthority !== 'READ_ONLY') {
        return {
          allowed: false,
          reasonCode: 'AGENT_AUTHORITY_EXCEEDS_ADVISORY_BOUNDARY',
          advisoryOnly: true,
        };
      }
    }

    const opUpper = requestedOperation.toUpperCase();
    if (
      opUpper.includes('SUBMIT_ORDER') ||
      opUpper.includes('MODIFY_POLICY') ||
      opUpper.includes('DISABLE_MONITOR') ||
      opUpper.includes('APPROVE_RECOVERY') ||
      opUpper.includes('UNSEAL_VAULT') ||
      opUpper.includes('WITHDRAW_CASH')
    ) {
      return {
        allowed: false,
        reasonCode: 'AGENT_ISOLATION_PROHIBITED_MUTATION',
        advisoryOnly: true,
      };
    }

    const isKnownResearchAgent = RESEARCH_ONLY_AGENT_IDS.has(agentId.toUpperCase());
    return {
      allowed: true,
      reasonCode: isKnownResearchAgent ? 'AGENT_CONFINED_RESEARCH_ADVISORY' : 'AGENT_ADVISORY_SCOPED',
      advisoryOnly: true,
    };
  }

  public wrapRecommendationAsUntrustedAdvisory<T extends Record<string, unknown>>(
    agentId: string,
    payload: T
  ): T & { advisoryOnly: true; executionAuthority: 'NONE'; requiresIndependentRiskGuardianValidation: true; sourceAgentId: string } {
    return {
      ...payload,
      advisoryOnly: true,
      executionAuthority: 'NONE',
      requiresIndependentRiskGuardianValidation: true,
      sourceAgentId: agentId,
    };
  }
}
