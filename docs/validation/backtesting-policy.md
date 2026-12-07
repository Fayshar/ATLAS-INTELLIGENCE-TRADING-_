# Backtesting Policy (`docs/validation/backtesting-policy.md`)

- **Implementations**: `src/domain/strategyBacktester.ts`, `src/domain/forensicBacktester.ts`, `src/domain/excursionLabeler.ts`, `src/domain/qrlResearchEngine.ts`.
- **Mandatory Rules (`INVARIANT_15`)**:
  - Point-in-time causal evaluation only (`confirmedAtBarIndex = t + k`; zero future leakage).
  - Explicit transaction cost, spread, and slippage accounting (`cR <= 0.10`).
  - Insufficient historical samples must fail closed (`FAIL_INSUFFICIENT_SAMPLE`), never synthesize fake statistical validity.
  - Backtesting results never grant execution or live trading authority directly.
