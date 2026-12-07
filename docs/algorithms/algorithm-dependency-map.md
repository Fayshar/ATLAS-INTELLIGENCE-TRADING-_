# Algorithm Dependency Map (`docs/algorithms/algorithm-dependency-map.md`)

1. `A01` System Orchestration -> supervises health, config, permissions before cycle start.
2. `A02` Market Data -> prerequisite for all downstream analytical families (`A03–A16`); failed freshness/integrity blocks new entries.
3. `A03–A13` Market Intelligence & Macro/Event/Intermarket -> emit unified market state & `IntelligenceResult`.
4. `A14` Quantitative Core & `A15` Concept Registry -> compute statistical features, calibration, and candidate hypotheses.
5. `A16` Strategy Discovery & Arbitration -> outputs `BUY | SELL | WAIT | NO_TRADE` subject to `A20` validation evidence.
6. `A17` Portfolio Allocation -> evaluates correlated exposures, CVaR/CDaR, leverage, liquidity.
7. `A18` Risk Guardian (**Independent**) -> final pre-trade gate issuing single-use signed ECDSA tokens.
8. `A19` Execution & Reconciliation -> validates + atomically consumes token; enforces `UNKNOWN_PENDING_RECONCILIATION`.
9. `A21` Learning & Drift -> runs in shadow/proposal-only feedback loop governed by independent approval.
