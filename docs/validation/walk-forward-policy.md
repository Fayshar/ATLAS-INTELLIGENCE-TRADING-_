# Walk-Forward Policy (`docs/validation/walk-forward-policy.md`)

- **Implementations**: `src/domain/tradingIntelligence.ts` (`applyPurgedWalkForwardSplit`, `computeCscvPbo`, `computeDeflatedSharpeRatio`), `src/domain/strategyBacktester.ts`, `ATLAS/tests/backtesting/researchDivisionWalkForward.test.ts`.
- **Requirements**:
  - Chronological train/test separation with purging & embargo intervals preventing overlapping label leakage.
  - Training-window parameter fitting only (`ATLAS-F-0103`).
  - Multiple-testing adjustment via CSCV Probability of Backtest Overfitting (`PBO < 0.50`) and non-annualized Deflated Sharpe Ratio (`DSR >= 0.95`).
