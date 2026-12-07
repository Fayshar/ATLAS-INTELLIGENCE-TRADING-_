# ATLAS QRL v1.0 Risk & Pre-Trade Gate Framework

## 1. Execution Friction & Holding-Horizon Calibration
- **Risk-Unit Friction Share**: $c_R = \frac{\text{TotalCost}}{\text{Risk}(\$)}$ with institutional threshold $c_R \le 0.10$.
- **Break-Even Win Rate**: $p_{BE} = \frac{1 + c_R}{1 + W_g}$ where $W_g = \text{Reward} / \text{Risk}$.
- **Net Expectancy (R)**: $E_{net}[R] = p \cdot (W_g + 1) - (1 + c_R)$.
- **Rollover Modeling**: Daily 5:00 PM NY swap carry, Wednesday $3\times$ swap rollover, and swap-free post-grace-period admin fees.

## 2. Three Binary Pre-Trade Checks
1. **Gate 1 — Direction**: Structural directional thesis + opposing liquidity target aligned with trade side.
2. **Gate 2 — Confirmation**: Trigger inside structural context. **Blind zone-touch limit orders are strictly blocked** unless LTF shift or candle-body rejection is verified.
3. **Gate 3 — Invalidation**: Objective structural falsification boundary defined prior to entry; post-entry stop-loss widening is blocked.

## 3. Process Rule-Adherence Grading (Outcome-Independent)
Scores Context (0–25), Trigger (0–25), Risk (0–25), and Friction (0–25) to assign a letter grade (`A–F`) strictly without inspecting realized PnL.

## 4. QRL-002 Adaptive Hedging & Basket Guardrails (Models A–F)
- Models evaluated: A (Single Position), B (Multi-Layer), C (Opposite Hedge), D (Basket Profit Target), E (Adaptive Trailing Stop), F (Combined Hedging & Layering).
- **Mandatory Hard Caps**: `maxPositionsPerBasket <= 5`, `maxGrossExposureLots <= 2.0`, `basketStopLossUsd <= 4%` initial equity, post-closure cooldown bars, and **zero unbounded martingale scaling**.
