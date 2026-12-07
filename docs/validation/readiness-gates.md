# Readiness Gates (`docs/validation/readiness-gates.md`)

- **Release Gates A–F (`src/domain/phase3Readiness.ts`)**:
  - `GATE_A_ARCHITECTURAL` — Pure domain isolation (`src/domain/`), Auth/RBAC/Audit chain.
  - `GATE_B_DATA` — Dual timestamps (`observedAt`/`receivedAt`), closed-bar anti-lookahead, venue quorum >= 80%.
  - `GATE_C_QUANTITATIVE` — `DSR >= 0.95`, `ECE <= 0.05`, `cR <= 0.10`, `PBO < 0.50`, `PSI <= 0.25`.
  - `GATE_D_SAFETY` — Kill Switch ARMED, 0 drift/uncertain symbols, Chaos/KMS/Backup DR drills passing.
  - `GATE_E_OPERATIONAL` — 7 Runbooks (`RB-01..RB-07`), EAT load benchmark, 0 outbox DLQ, Uganda legal & URA sign-off.
  - `GATE_F_TRADING_AUTONOMY` — Gates A–E pass, 250+ shadow bars & 20+ canary trades, nominal SMS health, explicit `ATLAS_LIVE_TRADING_ENABLED="true"` + ADR dual-control + MFA step-up.
