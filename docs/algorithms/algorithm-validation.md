# Algorithm Validation Policy (`docs/algorithms/algorithm-validation.md`)

- **Numerical & Causal Standards** (`src/domain/formulaRegistry.ts`, `src/domain/tradingIntelligence.ts`):
  - Welford single-pass variance (`ATLAS-F-1201`), Jacobi eigenvalue PSD covariance projection, strict NaN/Inf rejection (`strictClip`).
  - Causal lookahead guards (`confirmedAtBarIndex = t + k`, closed-bar check `barStart + duration <= now`).
  - Out-of-sample thresholds (`DSR >= 0.95` using non-annualized Sharpe, `ECE <= 0.05`, `CSCV PBO < 0.50`, `PSI <= 0.25`, `cR <= 0.10`).
  - Fail closed on insufficient sample size (`N < 20` / `N < 30`)—never generate synthetic validation samples.
