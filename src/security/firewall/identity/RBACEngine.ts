import {
  type AtlasPermission,
  CANONICAL_SPEC_ROLES,
  type OperatorRole,
  PERMISSION_MATRIX,
  hasPermission,
} from '../../../domain/authSecurity.ts';

export class RBACEngine {
  public checkPermission(
    role: OperatorRole | string | undefined | null,
    permission: AtlasPermission
  ): { allowed: boolean; reasonCode: string } {
    if (!role || typeof role !== 'string') {
      return { allowed: false, reasonCode: 'RBAC_MISSING_ROLE' };
    }
    if (!(role in PERMISSION_MATRIX)) {
      return { allowed: false, reasonCode: 'RBAC_UNKNOWN_ROLE' };
    }
    const typedRole = role as OperatorRole;
    if (!hasPermission(typedRole, permission)) {
      return { allowed: false, reasonCode: 'RBAC_PERMISSION_DENIED' };
    }
    return { allowed: true, reasonCode: 'RBAC_ALLOWED' };
  }

  public isHumanAdminRole(role: OperatorRole | string): boolean {
    return (
      role === 'OWNER' ||
      role === 'MASTER_ADMIN' ||
      role === 'ADMIN' ||
      role === 'RISK_OFFICER'
    );
  }

  public getCanonicalRoles(): readonly string[] {
    return CANONICAL_SPEC_ROLES;
  }
}
