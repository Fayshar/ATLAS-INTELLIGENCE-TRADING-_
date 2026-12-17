import {
  type OperatorRole,
  enforceSeparationOfDuties,
  validateTenantScope,
} from '../../../domain/authSecurity.ts';
import type { AuthenticatedPrincipal } from '../../../lib/serverAuth.ts';
import type {
  DataClassificationLevel,
  SystemSecurityState,
  VerifiedServiceIdentity,
} from '../core/types.ts';

const CLASSIFICATION_RANK: Record<DataClassificationLevel, number> = {
  PUBLIC: 0,
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED_SECRET: 3,
};

const ROLE_CLEARANCE: Record<OperatorRole, DataClassificationLevel> = {
  VIEWER: 'INTERNAL',
  SYSTEM_AGENT: 'PUBLIC',
  RESEARCHER: 'INTERNAL',
  QUANT_ANALYST: 'INTERNAL',
  TRADER: 'CONFIDENTIAL',
  RISK_OFFICER: 'CONFIDENTIAL',
  ADMIN: 'CONFIDENTIAL',
  MASTER_ADMIN: 'RESTRICTED_SECRET',
  OWNER: 'RESTRICTED_SECRET',
};

export class ABACEngine {
  public evaluate(params: {
    principal: AuthenticatedPrincipal | null;
    serviceIdentity: VerifiedServiceIdentity | null;
    targetOrgId?: string;
    creatorActorId?: string;
    requiredClassification?: DataClassificationLevel;
    isAutonomousCaller?: boolean;
    environment?: 'SANDBOX_PAPER' | 'LIVE_PRODUCTION';
    securityState: SystemSecurityState;
    operation: string;
    targetResource: string;
  }): { allowed: boolean; reasonCode: string; evidence: string[] } {
    const evidence: string[] = [];
    const {
      principal,
      serviceIdentity,
      targetOrgId,
      creatorActorId,
      requiredClassification,
      isAutonomousCaller,
      environment,
      operation,
    } = params;

    // Tenant isolation
    if (principal && targetOrgId) {
      const tenantCheck = validateTenantScope({
        actorOrgId: principal.orgId,
        resourceOrgId: targetOrgId,
        actorRole: principal.role,
      });
      if (!tenantCheck.allowed) {
        return {
          allowed: false,
          reasonCode: 'ABAC_TENANT_ISOLATION_VIOLATION',
          evidence: [`principalOrg=${principal.orgId ?? 'none'}`, `targetOrg=${targetOrgId}`],
        };
      }
      evidence.push(`tenantScope=${targetOrgId}`);
    }

    // Dual control (creator !== approver)
    if (principal && creatorActorId) {
      const sod = enforceSeparationOfDuties({
        creatorId: creatorActorId,
        approverId: principal.email,
        action: operation,
      });
      if (!sod.allowed) {
        return {
          allowed: false,
          reasonCode: 'ABAC_DUAL_CONTROL_SELF_APPROVAL_FORBIDDEN',
          evidence: [`creator=${creatorActorId}`, `approver=${principal.email}`],
        };
      }
      evidence.push('dualControl=VERIFIED');
    }

    // Data classification clearance
    if (requiredClassification) {
      if (!principal) {
        return {
          allowed: false,
          reasonCode: 'ABAC_CLASSIFICATION_REQUIRES_PRINCIPAL',
          evidence: [`classification=${requiredClassification}`],
        };
      }
      const actorClearance = ROLE_CLEARANCE[principal.role] ?? 'PUBLIC';
      if (CLASSIFICATION_RANK[actorClearance] < CLASSIFICATION_RANK[requiredClassification]) {
        return {
          allowed: false,
          reasonCode: 'ABAC_INSUFFICIENT_CLEARANCE',
          evidence: [`clearance=${actorClearance}`, `required=${requiredClassification}`],
        };
      }
      evidence.push(`clearance=${actorClearance}`);
    }

    // Autonomous / AI agent execution authority isolation
    if (
      (isAutonomousCaller ||
        principal?.role === 'SYSTEM_AGENT' ||
        serviceIdentity?.serviceKind === 'AI_AGENT') &&
      (operation.startsWith('LIVE_') ||
        operation.includes('CASH_WITHDRAW') ||
        operation.includes('POLICY_WRITE') ||
        operation.includes('RECOVERY_APPROVE') ||
        operation.includes('ROLE_GRANT'))
    ) {
      return {
        allowed: false,
        reasonCode: 'ABAC_AUTONOMOUS_AUTHORITY_EXCEEDED',
        evidence: [`operation=${operation}`],
      };
    }

    // Live trading hard lock enforcement
    if (
      environment === 'LIVE_PRODUCTION' &&
      process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true'
    ) {
      return {
        allowed: false,
        reasonCode: 'ABAC_LIVE_TRADING_HARD_LOCK',
        evidence: ['ATLAS_LIVE_TRADING_ENABLED=false'],
      };
    }

    return {
      allowed: true,
      reasonCode: 'ABAC_ALLOW',
      evidence,
    };
  }
}
