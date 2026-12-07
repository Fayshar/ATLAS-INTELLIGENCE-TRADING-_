# ATLAS QRL v1.0 API Specification

All endpoints are mounted under `/api/qrl/*` (and `/api/v1/qrl/*` with the standard envelope). Every route enforces server-side RBAC authentication.

| Method | Path | Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/qrl/overview` | `PORTFOLIO_READ` | Returns cached QRL reports, dataset summaries, hedging suites, NY breakout cohorts, and registry records (`liveTradingEnabled: false`). |
| `POST` | `/api/qrl/ma-research` | `STRATEGY_BACKTEST` | Runs MA (`SMA`/`EMA`/`WMA`/`HMA`) crossover study, QRL-001 regime decomposition, 10k randomized benchmark, Monte Carlo, and 6-stage cost waterfall. |
| `POST` | `/api/qrl/hedging-sim` | `STRATEGY_BACKTEST` | Simulates QRL-002 bounded hedging/basket models A–F with margin exhaustion stress checks. |
| `POST` | `/api/qrl/ny-breakout` | `STRATEGY_BACKTEST` | Executes `XAUUSD` `08:20` NY Breakout study (`±0.1%`, forced `13:30` NY exit, News/Spread/Gap-Through cohorts). |
| `POST` | `/api/qrl/registry/transition` | `STRATEGY_BACKTEST` | Transitions an experiment across the 9-state lifecycle (`PROPOSED` → `APPROVED_FOR_SIMULATION` / `REJECTED` / `ARCHIVED`). |
| `POST` | `/api/qrl/pretrade-check` | `PORTFOLIO_READ` | Evaluates Three Binary Gates, DRT Quadrants, FVG 50% CE, $c_R$, $p_{BE}$, and Outcome-Independent Process Grade. |
