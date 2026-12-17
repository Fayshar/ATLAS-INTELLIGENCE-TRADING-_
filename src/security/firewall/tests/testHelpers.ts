import { PERMISSION_MATRIX } from '../../../domain/authSecurity.ts';
import type { AuthenticatedPrincipal, AuthStateAccessors } from '../../../lib/serverAuth.ts';

export function makeAuthAccessors(): AuthStateAccessors {
  return {
    getSigningSecret: () => 'test-signing-secret-usf-suite-only',
    getUsers: () => ({}),
    setUser: () => {},
    getRevokedJtis: () => [],
    revokeJti: () => {},
    persist: () => {},
  };
}

export function makeHumanPrincipal(
  email: string,
  role: AuthenticatedPrincipal['role'],
  overrides?: Partial<AuthenticatedPrincipal>
): AuthenticatedPrincipal {
  return {
    uid: `uid_${email}`,
    email,
    displayName: email,
    role,
    roleLabel: role,
    authProvider: 'atlas_local',
    emailVerified: true,
    mfaEnabled: true,
    mfaVerified: true,
    orgId: 'org-atlas-core',
    jti: `jti_${email}`,
    exp: Math.floor(Date.now() / 1000) + 3600,
    permissions: PERMISSION_MATRIX[role],
    ...overrides,
  };
}
