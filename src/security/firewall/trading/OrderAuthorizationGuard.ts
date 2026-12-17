import type { ShortLivedAuthorizationToken } from '../../../domain/riskAuthorization.ts';
import {
  ExecutionGatewayVerifier,
  type SigningScope,
} from '../../../lib/riskSigningAuthority.ts';

export class OrderAuthorizationGuard {
  public validateOrderGrantProvenance(params: {
    grant: ShortLivedAuthorizationToken | null | undefined;
    orderSymbol: string;
    orderSide: 'BUY' | 'SELL';
    orderQuantity: number;
    verifier: ExecutionGatewayVerifier;
    expectedScope?: SigningScope;
    consumeNonce?: boolean;
  }): { allowed: boolean; reasonCode: string } {
    const { grant, orderSymbol, orderSide, orderQuantity, verifier } = params;

    if (!grant) {
      return { allowed: false, reasonCode: 'MISSING_RISK_GUARDIAN_AUTHORIZATION_GRANT' };
    }

    if (grant.revokedAtIso || grant.grantState === 'REVOKED') {
      return { allowed: false, reasonCode: 'REVOKED_RISK_GRANT_REJECTED' };
    }

    if (grant.consumed || grant.grantState === 'CONSUMED' || grant.consumedAtIso) {
      return { allowed: false, reasonCode: 'REPLAYED_RISK_GRANT_REJECTED' };
    }

    if (Date.now() > grant.expiresAtMs || grant.grantState === 'EXPIRED') {
      return { allowed: false, reasonCode: 'EXPIRED_RISK_GRANT_REJECTED' };
    }

    // Immutability checks on symbol, side, and quantity
    if (grant.symbol.toUpperCase() !== orderSymbol.toUpperCase()) {
      return { allowed: false, reasonCode: 'ORDER_SYMBOL_MUTATION_MISMATCH' };
    }
    if (grant.side !== orderSide) {
      return { allowed: false, reasonCode: 'ORDER_SIDE_MUTATION_MISMATCH' };
    }
    if (!Number.isFinite(orderQuantity) || orderQuantity <= 0 || orderQuantity > grant.quantity + 1e-9) {
      return { allowed: false, reasonCode: 'ORDER_QUANTITY_EXCEEDS_OR_MUTATED_GRANT' };
    }

    if (!grant.nonce || verifier.isNonceUsed(grant.nonce)) {
      return { allowed: false, reasonCode: 'RISK_GRANT_NONCE_REPLAY_REJECTED' };
    }

    const expectedScope = params.expectedScope ?? 'PAPER_RESEARCH';
    const sigOk = verifier.verifySignature(
      {
        authorizationId: grant.authorizationId,
        nonce: grant.nonce,
        actorId: grant.actorId,
        symbol: grant.symbol,
        side: grant.side,
        quantity: grant.quantity,
        price: grant.price,
        expiresAtMs: grant.expiresAtMs,
        scope: expectedScope,
      },
      grant.signature ?? '',
      {
        keyId: grant.keyId,
        expectedScope,
      }
    );

    if (!sigOk) {
      return { allowed: false, reasonCode: 'FORGED_OR_INVALID_RISK_GRANT_SIGNATURE' };
    }

    if (params.consumeNonce) {
      if (!verifier.consumeNonce(grant.nonce)) {
        return { allowed: false, reasonCode: 'RISK_GRANT_NONCE_REPLAY_REJECTED' };
      }
    }

    return { allowed: true, reasonCode: 'ORDER_PROVENANCE_VERIFIED' };
  }
}
