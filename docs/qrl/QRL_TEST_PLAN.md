# ATLAS QRL v1.0 Verification & Test Plan

1. **Execution Structure & Math Verification (`src/domain/executionStructureFramework.test.ts`)**:
   - Exact numerical checks for $c_R = \text{TotalCost}/\text{Risk}$, $p_{BE} = (1+c_R)/(1+W_g)$, $E_{net}[R]$, Wednesday $3\times$ swap, and Microprice $P_{micro}$.
   - DRT Quadrants (0–25–50–75–100), FVG Consequent Encroachment (50% CE), Wick Sweep vs. Candle-Body Acceptance.
   - Binary Gate 2 blocking `BLIND_ZONE_TOUCH_LIMIT` and Gate 3 blocking `widenStopAttempted`.
   - Outcome independence assertion for `gradeProcessAdherence`.
2. **QRL Engine Verification (`src/domain/qrlResearchEngine.test.ts`)**:
   - Hand-calculated `SMA`, `EMA`, `WMA`, `HMA` parity and causal closed-bar enforcement.
   - QRL-001 separation of Directional Bias vs. Confirmed Entry Signal vs. 8 Regime States.
   - QRL-002 Models A–F bounded exposure & martingale prohibition checks.
   - QRL-003 10,000-run randomized directional benchmark empirical $p$-value bounds and deterministic replay.
   - 6-Stage Execution Cost Waterfall negative-flip detection + UGX conversion (`FX = 3700`).
   - DST-aware `America/New_York` → `Africa/Kampala` (`EAT`) mapping and `XAUUSD` `08:20` NY Breakout cohorts.
3. **API & RBAC Integration (`src/server/qrlApi.test.ts`)**:
   - Unauthenticated rejection (`401`), authenticated execution across `/api/qrl/*`, durable persistence across restarts, and registry transition rejections on invalid evidence.
