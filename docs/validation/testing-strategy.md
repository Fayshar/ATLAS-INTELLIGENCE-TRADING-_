# Testing Strategy (`docs/validation/testing-strategy.md`)

Enforces the 18-tier verification hierarchy (`T01_STATIC_ANALYSIS..T18_OPERATIONAL_ACCEPTANCE`):

- `npm run lint` (`tsc --noEmit`) — TypeScript type check.
- `npm run lint:domain` (`tsx scripts/check_domain_purity.ts`) — Pure domain boundary AST/lexical scan.
- `npm run lint:rules` (`eslint firestore.rules`) — Firestore security rules verification.
- `npm test` (`vitest run`) — **70 test files / 331 tests** spanning unit, domain, contract, integration, security, and backtest replay suites across `/src/` and `/ATLAS/tests/`.
- `npm run infra:test` — Python pytest suites under `/backend/tests/` (pending `.venv` provisioning).
- `/bridge/fxpro_mt5/tests/test_fxpro_bridge.py` — Windows read-only bridge test suite (TS counterpart verified via `src/server/fxproMt5Bridge.test.ts`).
