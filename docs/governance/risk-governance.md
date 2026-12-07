# Risk Governance (`docs/governance/risk-governance.md`)

- **Independent Authority**: `07_RISK_GUARDIAN` (`src/domain/riskAuthorization.ts`, `src/lib/riskSigningAuthority.ts`, `src/domain/killSwitchFsm.ts`, `src/domain/riskInvariants.ts`).
- **Invariants (`INVARIANT_01..04, 13`)**:
  - Intelligence never overrides Risk Guardian.
  - Risk policies cannot be mutated by market intelligence or strategy modules.
  - Every execution order requires a cryptographically signed (ECDSA P-256), single-use (96-bit CSPRNG nonce), time-limited, candidate/instrument/direction/quantity/account/environment-bound Risk Authorization Token.
