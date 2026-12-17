import type { AtlasPermission } from '../../../domain/authSecurity.ts';
import { ABACEngine } from '../identity/ABACEngine.ts';
import { MFAEnforcer } from '../identity/MFAEnforcer.ts';
import { RBACEngine } from '../identity/RBACEngine.ts';
import type {
  DataClassificationLevel,
  FirewallEvaluationRequest,
  SystemSecurityState,
  VerifiedServiceIdentity,
} from './types.ts';
import type { AuthenticatedPrincipal } from '../../../lib/serverAuth.ts';

export interface AccessEvaluationResult {
  allowed: boolean;
  reasonCode: string;
  mfaVerified: boolean;
  evidence: string[];
}

export class AccessEvaluator {
  constructor(
    private readonly rbac: RBACEngine,
    private readonly abac: ABACEngine,
    private readonly mfa: MFAEnforcer
  ) {}

  public evaluate(params: {
    request: FirewallEvaluationRequest;
    principal: AuthenticatedPrincipal | null;
    serviceIdentity: VerifiedServiceIdentity | null;
    securityState: SystemSecurityState;
  }): AccessEvaluationResult {
    const { request, principal, serviceIdentity, securityState } = params;
    const evidence: string[] = [];

    // Public allowlisted endpoints may proceed without user identity when no elevated permission is requested
    if (!principal && !serviceIdentity) {
      if (request.isPublicRoute && !request.requiredPermission && !request.requiredMfa) {
        return {
          allowed: true,
          reasonCode: 'PUBLIC_ROUTE_ACCESS_OK',
          mfaVerified: false,
          evidence: ['publicRoute=true'],
        };
      }
      return {
        allowed: false,
        reasonCode: 'NO_VERIFIED_IDENTITY',
        mfaVerified: false,
        evidence: ['principal=null', 'serviceIdentity=null'],
      };
    }

    // Stage 3: Permission (RBAC) check
    if (request.requiredPermission && principal) {
      const rbacCheck = this.rbac.checkPermission(
        principal.role,
        request.requiredPermission as AtlasPermission
      );
      if (!rbacCheck.allowed) {
        return {
          allowed: false,
          reasonCode: rbacCheck.reasonCode,
          mfaVerified: false,
          evidence: [`role=${principal.role}`, `permission=${request.requiredPermission}`],
        };
      }
      evidence.push(`rbac=${request.requiredPermission}`);
    } else if (request.requiredPermission && serviceIdentity && !principal) {
      if (!serviceIdentity.allowedScopes.includes(request.requiredPermission)) {
        return {
          allowed: false,
          reasonCode: 'SERVICE_SCOPE_INSUFFICIENT',
          mfaVerified: false,
          evidence: [
            `service=${serviceIdentity.serviceId}`,
            `missingScope=${request.requiredPermission}`,
          ],
        };
      }
      evidence.push(`serviceScope=${request.requiredPermission}`);
    }

    // MFA check
    const mfaRes = this.mfa.evaluate({
      principal,
      headers: request.headers,
      body: request.body,
      explicitMfaVerified: request.mfaVerified,
      requiredMfa: Boolean(request.requiredMfa),
    });

    if (request.requiredMfa && !mfaRes.verified) {
      return {
        allowed: false,
        reasonCode: mfaRes.reasonCode,
        mfaVerified: false,
        evidence: [...evidence, 'mfa=FAILED'],
      };
    }
    if (mfaRes.verified) {
      evidence.push(`mfa=${mfaRes.method}`);
    }

    // Stage 4: Resource Boundary & ABAC check
    const abacCheck = this.abac.evaluate({
      principal,
      serviceIdentity,
      targetOrgId: request.targetOrgId,
      creatorActorId: request.creatorActorId,
      requiredClassification: request.requiredClassification as DataClassificationLevel | undefined,
      isAutonomousCaller: request.isAutonomousCaller,
      environment: request.environment,
      securityState,
      operation: request.operation,
      targetResource: request.targetResource,
    });

    if (!abacCheck.allowed) {
      return {
        allowed: false,
        reasonCode: abacCheck.reasonCode,
        mfaVerified: mfaRes.verified,
        evidence: [...evidence, ...abacCheck.evidence],
      };
    }

    return {
      allowed: true,
      reasonCode: 'ACCESS_EVALUATED_ALLOW',
      mfaVerified: mfaRes.verified,
      evidence: [...evidence, ...abacCheck.evidence],
    };
  }
}
