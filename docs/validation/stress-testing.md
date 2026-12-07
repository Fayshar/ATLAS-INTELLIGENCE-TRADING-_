# Stress Testing (`docs/validation/stress-testing.md`)

- **Implementations**: `src/domain/strategyBacktester.ts` (Monte Carlo / drawdown stress), `src/domain/productionValidation.ts` (chaos drills), `src/domain/phase3Readiness.ts` (KMS key-ring red-team drills, AES-256-GCM 1-bit tamper DR drills, EAT 15:00–20:00 peak overlap load benchmark).
- **Execution Safety Drills**: Verified in `src/server/phase3ProductionHardening.test.ts`, `src/server/fxproMt5Bridge.test.ts`, and `src/domain/smsAndSagaAudit.test.ts`.
