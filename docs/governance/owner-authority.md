# Owner Authority Policy (`docs/governance/owner-authority.md`)

- **Operating Model**: `PRIVATE_SINGLE_OWNER` (`fayshar0092@gmail.com`)
- **Enforced Rule (`INVARIANT_12`)**: Owner authority remains strictly isolated from autonomous strategy logic and learning loops.
- **Implementation**: `src/domain/authSecurity.ts`, `src/lib/serverAuth.ts`, `src/domain/operatorVerification.ts`, `src/domain/masGovernance.ts`, `firestore.rules`.
- **Step-Up MFA & Separation of Duties**: Live-capital autonomy promotions (`L3+`), Kill-Switch recovery resets, and MAS maker-checker actions enforce TOTP MFA + separation of duties (`creator !== approver`).
