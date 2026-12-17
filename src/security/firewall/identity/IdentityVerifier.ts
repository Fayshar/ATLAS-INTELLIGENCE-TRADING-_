import {
  type AuthenticatedPrincipal,
  type AuthStateAccessors,
  resolvePrincipalFromToken,
} from '../../../lib/serverAuth.ts';

export class IdentityVerifier {
  constructor(private readonly authAccessors: AuthStateAccessors) {}

  public async verifyToken(token: string | null | undefined): Promise<{
    valid: boolean;
    principal: AuthenticatedPrincipal | null;
    reasonCode: string;
  }> {
    if (!token || typeof token !== 'string' || !token.trim()) {
      return { valid: false, principal: null, reasonCode: 'MISSING_IDENTITY_TOKEN' };
    }
    const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
    if (!cleanToken) {
      return { valid: false, principal: null, reasonCode: 'EMPTY_IDENTITY_TOKEN' };
    }

    const principal = await resolvePrincipalFromToken(cleanToken, this.authAccessors);
    if (!principal) {
      return {
        valid: false,
        principal: null,
        reasonCode: 'INVALID_OR_EXPIRED_IDENTITY_TOKEN',
      };
    }

    // Reject synthetic administrative claims injected without valid store/firebase identity
    const lowerEmail = principal.email.toLowerCase();
    const isSyntheticAdminClaim =
      (principal.role === 'OWNER' ||
        principal.role === 'MASTER_ADMIN' ||
        principal.role === 'ADMIN') &&
      (lowerEmail.includes('@atlas.autonomous') || lowerEmail.startsWith('synthetic:'));

    if (isSyntheticAdminClaim) {
      return {
        valid: false,
        principal: null,
        reasonCode: 'SYNTHETIC_ADMIN_IDENTITY_FORBIDDEN',
      };
    }

    return {
      valid: true,
      principal,
      reasonCode: 'IDENTITY_VERIFIED',
    };
  }
}
