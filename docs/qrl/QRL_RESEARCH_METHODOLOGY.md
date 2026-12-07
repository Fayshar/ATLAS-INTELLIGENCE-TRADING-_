# ATLAS QRL v1.0 Research Methodology

## 1. Causal Bar Indexing
Every indicator and entry/exit rule enforces:
`barStartEpochMs + timeframeDurationMs <= evaluationClockEpochMs`
No indicator reads unclosed intrabar close prices or future bar extrema.

## 2. Moving Average Research (`MA44 / MA332`)
- Supported variants: `SMA`, `EMA`, `WMA`, `HMA`.
- Spread differential: $D(t) = MA_{fast}(t) - MA_{slow}(t)$.
- Bullish cross: $D(t-1) \le 0 \land D(t) > 0$.
- Bearish cross: $D(t-1) \ge 0 \land D(t) < 0$.
- Normalized separation: $\text{Separation} = (MA_{fast}(t) - MA_{slow}(t)) / ATR(14)$.

## 3. QRL-001 Market Regime Decomposition
Separates three distinct outputs that must never be conflated:
1. `directionalBias`: `BULLISH | BEARISH | NEUTRAL`
2. `confirmedEntrySignal`: `BUY_CONFIRMED | SELL_CONFIRMED | NONE`
3. `regimeClassification`: `STRONG_BULLISH`, `WEAK_BULLISH`, `STRONG_BEARISH`, `WEAK_BEARISH`, `SIDEWAYS`, `VOLATILITY_EXPANSION`, `VOLATILITY_CONTRACTION`, `ABNORMAL_UNSTABLE`

## 4. QRL-003 Statistical Validation & Randomized Directional Benchmark
- Preserves exact entry timestamps, trade frequencies, stop-loss / take-profit boundaries, position sizing, and cost schedule.
- Randomizes trade direction (`50/50 BUY/SELL`) across $N = 10,000$ seeded simulations.
- Empirical p-value:
  $$p = \frac{1 + \#(\text{randomMetric} \ge \text{observedMetric})}{1 + N}$$
- A strategy only passes significance when $p < 0.05$ and net profit remains positive after all 6 execution cost stages.

## 5. `XAUUSD` `08:20` NY Breakout Test Specification
- Reference price is causally frozen on the last completed 5m candle strictly prior to `08:20 America/New_York`.
- Bracket stop orders placed at `refPrice * (1 ± bracketOffsetPct / 100)`.
- Opposite bracket acts as protective stop-loss; forced flat liquidation occurs at `13:30 America/New_York` (`20:30 EAT` in EDT, `21:30 EAT` in EST).
- Segmented into News vs. Non-News days, `1x / 2x / 3x` spread stress multipliers, and Intra-Bar vs. Gap-Through stop fill cohorts.
