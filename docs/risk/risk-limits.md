# Risk Limits (`docs/risk/risk-limits.md`)

- **Hard Caps Enforced in Domain (`src/domain/paperTradingEngine.ts`, `riskAuthorization.ts`, `portfolioSizing.ts`)**:
  - `singleTicketLimitUsd`, `maxGrossLeverage`, `var99LimitUsd`, `CVaR / CDaR` tail risk limits.
  - Fractional Kelly cap `<= 0.25x` (`0.5%–1.5%` risk per trade).
  - Friction gate `cR <= 0.10` (`evaluateFrictionGate`).
  - Pre-existing risk parameters remain **unmodified** during structural organization.
