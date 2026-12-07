# Risk Policy (`docs/risk/risk-policy.md`)

- **Authoritative Sources**: `src/domain/riskInvariants.ts`, `src/domain/riskAuthorization.ts`, `src/domain/atlasCeiIntelligence.ts`, `docs/RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md`.
- **Fail-Closed Mandate**: Stale market data, unverified strategy approval, revoked keyring, reconciliation drift, or Kill-Switch trigger results in immediate denial.
