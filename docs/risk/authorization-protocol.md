# Risk Authorization Protocol (`docs/risk/authorization-protocol.md`)

- **Signer / Verifier Split (`src/lib/riskSigningAuthority.ts`)**:
  - `RiskGuardianSigner` holds private ECDSA P-256 key (`sign` only).
  - `ExecutionGatewayVerifier` holds public key (`verify` only) with strict keyring separation (`PAPER_RESEARCH` vs `LIVE_PRODUCTION`).
- **Token Binding & Single-Use Nonce (`src/domain/riskAuthorization.ts`)**:
  - Bound to: `account`, `environment`, `instrument`, `direction`, `quantity`, `candidateId`, `strategyVersion`, `riskPolicyVersion`, `expiry`, and 96-bit CSPRNG `uniqueNonce`.
  - Atomically consumed upon Execution validation (`verifyAndConsumeAuthorizationToken`). Replay fails closed.
