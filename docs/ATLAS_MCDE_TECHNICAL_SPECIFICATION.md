# ATLAS Mathematical Candle Decomposition Engine (MCDE v1.0.0)
## Formal Technical Specification, Mathematical Model, Data Schemas, Causal Algorithms, & Risk Guardian Integration

**Document ID:** `ATLAS-SPEC-MCDE-001`  
**Schema Version:** `1.0.0` (`MCDE_SCHEMA_VERSION = '1.0.0'`)  
**Architectural Division:** Division 04 — Analytical Intelligence (`ATLAS/divisions/analytical_intelligence/`)  
**Canonical Domain Implementation:** `src/domain/mcdeEngine.ts` (exported via `ATLAS/divisions/analytical_intelligence/index.ts`)  
**Execution & Safety Classification:** `RESEARCH_SHADOW_PAPER_ONLY` · `ATLAS_LIVE_TRADING_ENABLED=false`  

---

## 1. Executive Scope & ATLAS Core Safety Doctrine

The **ATLAS Mathematical Candle Decomposition Engine (MCDE)** converts raw discrete OHLCV bars $\{(O_t, H_t, L_t, C_t, V_t)\}_{t=0}^{N-1}$ into a strictly causal, scale-invariant geometric, volatility-normalized, and microstructure proxy state space. MCDE eliminates subjective candlestick pattern heuristics and hindsight bias ("PF06 / PF07 look-ahead leakage") by enforcing exact algebraic conservation laws, Wilder causal volatility normalization, and deterministic confluence bridges with **Pure Price Action** (`smcStructureEngine.ts`) and **Risk Guardian 2.0** (`riskAuthorization.ts`).

### Non-Negotiable Governance Rules
1. **Strict Causality (Zero Look-Ahead):** Every decomposition quantity at bar index $t$ is a pure deterministic function of closed candles $\mathcal{B}_{0..t} = \{b_0, b_1, \dots, b_t\}$. Future bars $b_{t+1}, \dots$ are never accessed.
2. **Subordination to Risk Guardian:** MCDE is an analytical and predictive intelligence provider only. It possesses **zero execution authority** and cannot override Risk Guardian 2.0, weaken drawdown/exposure ceilings, or enable live trading (`ATLAS_LIVE_TRADING_ENABLED=false`).
3. **Fail-Closed Data Quarantine:** Any degenerate or corrupted bar (non-finite OHLC, non-positive price, negative volume, $H_t < \max(O_t, C_t)$, $L_t > \min(O_t, C_t)$, or zero-range flat feed) triggers quarantine (`dataIntegrityPassed = false`), causing Pure Price Action synthesis to `ABSTAIN` and Risk Guardian Step 2 to fail closed for risk-increasing entries.
4. **Epistemic Honesty on Volume Proxy:** When L2/L3 order-book delta is absent, MCDE explicitly classifies $V_t \cdot \text{CLV}_t$ as `signedVolumeDeltaProxy` rather than claiming true aggressive bid/ask execution prints.

---

## 2. Formal Mathematical Specification

Let $\varepsilon = 10^{-9}$ (`MCDE_EPSILON`). Given an ordered sequence of candles $b_t = (O_t, H_t, L_t, C_t, V_t)$ for $t \in \{0, \dots, N-1\}$:

### 2.1 OHLCV Bar Integrity Predicates
Bar $b_t$ passes structural validity (`validity.valid = true`) if and only if all predicates hold simultaneously:

$$O_t, H_t, L_t, C_t \in \mathbb{R}_{>0}, \quad V_t \in \mathbb{R}_{\ge 0}$$

$$H_t \ge \max(O_t, C_t) - \varepsilon, \quad L_t \le \min(O_t, C_t) + \varepsilon, \quad H_t \ge L_t$$

Zero-range detection flags degenerate frozen ticks:

$$\text{zeroRange}_t \iff (H_t - L_t) \le \varepsilon$$

---

### 2.2 Geometric Decomposition & Exact Conservation Law
Define the candle span (total range), signed body, absolute body, upper rejection wick, and lower rejection wick:

$$R_t = \max(0, H_t - L_t)$$

$$S_t = C_t - O_t, \qquad B_t = |S_t|$$

$$U_t = \max\bigl(0, H_t - \max(O_t, C_t)\bigr), \qquad W_t = \max\bigl(0, \min(O_t, C_t) - L_t\bigr)$$

**Theorem 2.1 (Exact Geometric Conservation Partition):** For every valid OHLCV bar ($L_t \le \min(O_t, C_t) \le \max(O_t, C_t) \le H_t$):

$$B_t + U_t + W_t = \bigl(\max(O_t, C_t) - \min(O_t, C_t)\bigr) + \bigl(H_t - \max(O_t, C_t)\bigr) + \bigl(\min(O_t, C_t) - L_t\bigr) = H_t - L_t = R_t$$

Let $R_t^+ = \max(R_t, \varepsilon)$. When $\neg \text{zeroRange}_t \land \text{valid}_t$, the normalized structural ratios satisfy $\beta_t, \upsilon_t, \lambda_t \in [0, 1]$ and $\beta_t + \upsilon_t + \lambda_t = 1$:

$$\beta_t = \text{clip}\!\left(\frac{B_t}{R_t^+}, 0, 1\right), \qquad \upsilon_t = \text{clip}\!\left(\frac{U_t}{R_t^+}, 0, 1\right), \qquad \lambda_t = \text{clip}\!\left(\frac{W_t}{R_t^+}, 0, 1\right)$$

The **Close Location Value ($\text{CLV}_t \in [-1, +1]$)** measures net intra-bar close control relative to the high-low midpoint:

$$\text{CLV}_t = \text{clip}\!\left(\frac{(C_t - L_t) - (H_t - C_t)}{R_t^+}, -1, 1\right) = \text{clip}\!\left(\frac{2C_t - H_t - L_t}{R_t^+}, -1, 1\right)$$

Direction sign $d_t \in \{-1, 0, +1\}$ is $0$ when invalid or $|S_t| \le \varepsilon$, $+1$ if $S_t > \varepsilon$, and $-1$ if $S_t < -\varepsilon$.

---

### 2.3 Causal True Range, Wilder $\text{ATR}_p$, & Volatility Normalization
For $p = \text{clip}(\text{round}(\text{atrPeriod}), 2, 50)$ (default $p = 14$):

$$\text{TR}_t = \begin{cases} \max\!\bigl(R_t,\; |H_t - C_{t-1}|,\; |L_t - C_{t-1}|\bigr), & t > 0 \land \text{valid}_t \land \text{valid}_{t-1} \\ R_t, & \text{otherwise} \end{cases}$$

Wilder's strictly causal Running Moving Average (RMA) initializes via cumulative mean over the warm-up prefix $0 \le t < p$ and recurses cleanly thereafter:

$$\text{ATR}_t = \begin{cases} \max(\varepsilon, \text{TR}_0), & t = 0 \\ \max\!\left(\varepsilon,\; \frac{1}{t+1}\sum_{k=0}^{t}\text{TR}_k\right), & 1 \le t < p \\ \max\!\left(\varepsilon,\; \frac{(p - 1)\,\text{ATR}_{t-1} + \text{TR}_t}{p}\right), & t \ge p \end{cases}$$

Opening gap fraction relative to True Range:

$$g_t = \begin{cases} \text{clip}\!\left(\frac{|O_t - C_{t-1}|}{\text{TR}_t}, 0, 1\right), & t > 0 \land \text{valid}_t \land \text{valid}_{t-1} \land \text{TR}_t > \varepsilon \\ 0, & \text{otherwise} \end{cases}$$

Volatility-normalized candle range ($z_R$) and body displacement ($z_B$) for valid bars:

$$z_R(t) = \frac{R_t}{\text{ATR}_t}, \qquad z_B(t) = \frac{B_t}{\text{ATR}_t}$$

---

### 2.4 Relative Volume, Wyckoff Effort-vs-Result, Absorption & Exhaustion
Let $q = \text{clip}(\text{round}(\text{rvolPeriod}), 2, 60)$ (default $q = 20$). To preserve pure causality without contaminating baseline volume with the current bar $V_t$:

$$\bar{V}_{\text{prior}}(t) = \begin{cases} \frac{1}{|\mathcal{V}_t|}\sum_{k \in \mathcal{V}_t} V_k, & |\mathcal{V}_t| > 0,\;\; \mathcal{V}_t = \{k \in [\max(0, t-q),\, t-1] : V_k \in \mathbb{R}_{\ge 0}\} \\ \max(V_t, 1), & t = 0 \end{cases}$$

$$\text{RVOL}_t = \begin{cases} V_t / \bar{V}_{\text{prior}}(t), & \bar{V}_{\text{prior}}(t) > \varepsilon \\ 1, & \bar{V}_{\text{prior}}(t) \le \varepsilon \land V_t > 0 \\ 0, & \text{otherwise} \end{cases}$$

**Wyckoff Effort-vs-Result Ratio ($\text{EVR}_t$)** & **Signed Volume Delta Proxy ($\Delta_t^{\text{proxy}}$):**

$$\text{EVR}_t = \frac{z_B(t)}{\text{RVOL}_t + 0.1}, \qquad \Delta_t^{\text{proxy}} = V_t \cdot \text{CLV}_t$$

Low $\text{EVR}_t$ alongside elevated $\text{RVOL}_t$ and long wicks signals passive liquidity absorption. Formally, **Absorption ($A_t \in [0, 1]$)** and **Climactic Exhaustion ($E_t \in [0, 1]$)** are defined for valid bars as:

$$A_t = \text{clip}\!\left((\upsilon_t + \lambda_t)\cdot\left(0.5 + 0.5\cdot\text{clip}\!\left(\frac{\text{RVOL}_t - 1.0}{1.5}, 0, 1\right)\right) - 0.5\,\beta_t,\; 0,\; 1\right)$$

$$E_t = \text{clip}\!\left(0.45\,\text{clip}\!\left(\frac{z_R(t) - 1.6}{1.4}, 0, 1\right) + 0.35\,\text{clip}\!\left(\frac{\text{RVOL}_t - 1.5}{1.5}, 0, 1\right) + 0.20\,\frac{\text{clip}\!\left(\max(\upsilon_t, \lambda_t) - 0.4, 0, 0.6\right)}{0.6},\; 0,\; 1\right)$$

---

### 2.5 Single-Candle Directional Pressure & Multi-Bar Impulse
Single-candle directional pressure $P_t \in [-1, +1]$ combines close control, signed body dominance, and wick rejection asymmetry scaled by bounded volume conviction:

$$w_V(t) = \text{clip}\!\left(0.75 + 0.25\min(\text{RVOL}_t, 2),\, 0.75,\, 1.25\right)$$

$$P_t = \text{clip}\!\Bigl(\bigl(0.50\,\text{CLV}_t + 0.35\,d_t\,\beta_t + 0.15(\lambda_t - \upsilon_t)\bigr)\cdot w_V(t),\; -1,\; +1\Bigr)$$

#### Multi-Bar Causal Context (Window Ending at $t$)
1. **3-Bar Exponential Impulse Continuation ($I_t \in [-1, +1]$):**
   With decay weights $\alpha = [0.55, 0.30, 0.15]$ over lags $k \in \{0, 1, 2\}$ where $t - k \ge 0$:
   $$I_t = \text{clip}\!\left(\frac{\sum_{k=0}^{\min(2,t)} \alpha_k P_{t-k}}{\sum_{k=0}^{\min(2,t)} \alpha_k},\; -1,\; +1\right)$$
2. **6-Bar Range Compression Ratio:**
   $$\kappa_t = \text{clip}\!\left(\frac{R_t}{\max\!\bigl(\varepsilon, \max_{j=\max(0,t-5)}^{t} R_j\bigr)},\; 0,\; 1\right)$$
3. **Inside-Bar Compression:** $H_t \le H_{t-1} \land L_t \ge L_{t-1}$ (both bars valid).
4. **Causal 3-Bar Fair Value Gap (Imbalance) at $[t-2, t-1, t]$:**
   Requires valid outer bars and middle displacement $z_B(t-1) \ge 0.8$:
   - `BULLISH_FVG`: $H_{t-2} < L_t \land d_{t-1} > 0$, zone $[H_{t-2}, L_t]$, width ratio $(L_t - H_{t-2}) / \max(\text{ATR}_t, \varepsilon)$.
   - `BEARISH_FVG`: $L_{t-2} > H_t \land d_{t-1} < 0$, zone $[H_t, L_{t-2}]$, width ratio $(L_{t-2} - H_t) / \max(\text{ATR}_t, \varepsilon)$.
5. **5-Bar Causal Liquidity Sweep Rejection:**
   - `BULLISH_LOWER_SWEEP`: $L_t < \min_{j=t-5}^{t-1} L_j \;\land\; C_t > \min_{j=t-5}^{t-1} L_j \;\land\; \lambda_t \ge 0.40$
   - `BEARISH_UPPER_SWEEP`: $H_t > \max_{j=t-5}^{t-1} H_j \;\land\; C_t < \max_{j=t-5}^{t-1} H_j \;\land\; \upsilon_t \ge 0.40$
6. **Net Ensemble Directional Pressure ($P_t^{\text{net}}$):**
   $$P_t^{\text{net}} = \text{clip}\!\left(0.55\,P_t + 0.45\,I_t,\; -1,\; +1\right)$$

---

## 3. Canonical Data Schemas (`v1.0.0`)

All structures below map 1-to-1 to exported TypeScript contracts in `src/domain/mcdeEngine.ts`:

```ts
export const MCDE_SCHEMA_VERSION = '1.0.0' as const;

export type McdeCandleArchetype =
  | 'BULL_MARUBOZU'
  | 'BEAR_MARUBOZU'
  | 'BULL_HAMMER_REJECTION'
  | 'BEAR_SHOOTING_STAR'
  | 'DOJI_INDECISION'
  | 'SPINNING_TOP'
  | 'HIGH_WAVE_ABSORPTION'
  | 'BULL_EXPANSION'
  | 'BEAR_EXPANSION'
  | 'NEUTRAL_BALANCED'
  | 'DEGENERATE_INVALID';

export type McdeDirectionalState =
  | 'STRONG_BULLISH_IMPULSE'
  | 'BULLISH_CONTROL'
  | 'BALANCED_EQUILIBRIUM'
  | 'BEARISH_CONTROL'
  | 'STRONG_BEARISH_IMPULSE'
  | 'ABSORPTION_REVERSAL_RISK'
  | 'DEGENERATE_QUARANTINE';

export interface McdeRiskGuardianEnvelope {
  schemaVersion: '1.0.0';
  symbol: string;
  timeframe: string;
  dataIntegrityPassed: boolean;
  quarantineReasons: string[];
  atr14: number;
  minAtrStopMultiplier: number;          // Default: 1.2
  recommendedAtrStopMultiplier: number;  // Default: 1.5
  minAtrStopDistance: number;            // 1.2 * atr14
  recommendedLongStopPrice: number;
  recommendedShortStopPrice: number;
  recommendedLongTargetPrice: number;    // 2.0 * recAtrStopDistance above close
  recommendedShortTargetPrice: number;   // 2.0 * recAtrStopDistance below close
  exhaustionVetoActive: boolean;         // E_t >= 0.85 && A_t >= 0.45
  exhaustionVetoReason: string | null;
  absorptionReversalAlert: boolean;      // A_t >= 0.55
  volatilityExpansionRatio: number;      // z_R(t)
  maxAllowedSpreadPlusSlippageForCr010: number; // 0.10 * recAtrStopDistance
  snapshotHash: string;                  // SHA-256 canonical digest
}
```

Full top-level output `McdeDecompositionSnapshot` contains `schemaVersion`, `symbol`, `timeframe`, `barsAnalyzed`, `causalEndBarIndex`, `causalEndTime`, `latestCandle`, `recentSeries`, `multiBarContext`, `directionalState`, `netPressure`, `compositeConfidence`, `purePriceActionBridge`, `riskGuardianEnvelope`, and `snapshotHash`.

---

## 4. Deterministic Algorithms & Classification Decision Tree

### 4.1 Strictly Causal Decomposition Loop (`decomposeCandleSeriesCausal`)
```text
Algorithm 1: CausalCandleDecomposition(bars[0..N-1], atrPeriod=14, rvolPeriod=20)
  trueRanges <- [], rmaAtr <- 0, results <- []
  for t = 0 to N - 1:
    validity <- validateOhlcvBar(bars[t])
    B_t, U_t, W_t, R_t <- geometricPartition(bars[t])
    TR_t <- causalTrueRange(bars[t], bars[t-1], validity, prevValidity)
    trueRanges.append(TR_t)
    rmaAtr <- updateWilderRMA(trueRanges, rmaAtr, t, atrPeriod)
    RVOL_t <- bars[t].volume / mean(bars[max(0, t-rvolPeriod) .. t-1].volume)
    EVR_t <- (B_t / rmaAtr) / (RVOL_t + 0.1)
    A_t, E_t <- computeAbsorptionAndExhaustion(...)
    archetype <- classifyArchetype(...)
    P_t <- computeDirectionalPressure(...)
    results.append(McdeSingleCandleDecomposition at t)
  return results
```
Because iteration `t` reads only `bars[0..t]`, `trueRanges[0..t]`, and `rmaAtr` from `t-1`, truncating the input at any prefix $k < N$ yields **bit-for-bit identical** decompositions on indices $0 \dots k-1$.

### 4.2 Deterministic Archetype Classification Precedence
Evaluated strictly in top-down priority order:
1. `!valid` $\implies$ `DEGENERATE_INVALID`
2. `zeroRange` $\implies$ `DOJI_INDECISION`
3. `beta >= 0.80 && upsilon <= 0.10 && lambda <= 0.10` $\implies$ `BULL_MARUBOZU` ($d \ge 0$) / `BEAR_MARUBOZU` ($d < 0$)
4. `lambda >= 0.60 && upsilon <= 0.15 && beta <= 0.35` $\implies$ `BULL_HAMMER_REJECTION`
5. `upsilon >= 0.60 && lambda <= 0.15 && beta <= 0.35` $\implies$ `BEAR_SHOOTING_STAR`
6. `A >= 0.55` $\implies$ `HIGH_WAVE_ABSORPTION`
7. `beta <= 0.10` $\implies$ `DOJI_INDECISION`
8. `beta >= 0.55 && z_R >= 1.15` $\implies$ `BULL_EXPANSION` ($d \ge 0$) / `BEAR_EXPANSION` ($d < 0$)
9. `beta <= 0.28` $\implies$ `SPINNING_TOP`
10. Otherwise $\implies$ `NEUTRAL_BALANCED`

---

## 5. Pure Price Action Integration (`smcStructureEngine.ts`, `ciee/detectors.ts`, `arateEngine.ts`)

MCDE bridges quantitative candle geometry directly into ATLAS's Pure Price Action / Smart Money Concepts (SMC) layer via `integrateMcdeWithPurePriceAction`:

| Pure Price Action Component | Integration Mechanism | Invariant Enforced |
| :--- | :--- | :--- |
| **`smcStructureEngine.ts`** (`SmcMarketStructureSnapshot`) | Cross-checks `structuralBias` (`BULLISH` / `BEARISH` / `NEUTRAL`) against `multiBar.impulseContinuationScore` (`>= +0.25` / `<= -0.25`) | If SMC reports any `TRAP_STOP_RUN` in `twoCloseBreakouts`, `twoCloseConfirmationCompatible = false`, confluence score is penalized by `-0.25`, and `compositeDirection` is forced to `ABSTAIN`. |
| **Displacement & Rejection Blocks** | `displacementConfirmedByMcde` requires $z_B \ge 1.15 \land \beta \ge 0.55$; `rejectionBlockConfirmedByWick` fires on causal 5-bar sweep rejection or hammer/shooting-star archetype. | Prevents thin-body noise candles from triggering fake BOS/Order Block confirmations. |
| **`ciee/detectors.ts`** | Aligns stop-distance baseline ($1.2 \times \text{ATR}_{14}$) with CIEE candidate scoring (`stopDist = 1.2 * atr`). | Ensures Pure Price Action structural stops respect volatility scaling. |
| **`arateEngine.ts`** | Complements ARATE regime transitions by flagging `compressionRatio` squeeze & `imbalanceFvgDetected` expansion onset without mutating ARATE's causal state machine. | Separation of concerns: ARATE classifies macro regime; MCDE measures candle-level absorption/displacement. |

**Confluence Score ($Q_{\text{PA}} \in [0, 1]$):**
$$Q_{\text{PA}} = \text{clip}\Bigl(0.45|I_t| + 0.20\,\mathbb{I}_{\text{disp}} + 0.15\,\mathbb{I}_{\text{rej}} + 0.10\,\mathbb{I}_{\text{FVG}\lor\text{Engulf}} + 0.15\,\mathbb{I}_{\text{SMC-Aligned}} - 0.25\,\mathbb{I}_{\text{Trap}},\; 0,\; 1\Bigr)$$
`compositeDirection` emits `'BUY'` or `'SELL'` only when `twoCloseConfirmationCompatible && alignedWithSmcBias && Q_PA >= 0.35`; otherwise it strictly returns `'ABSTAIN'`.

---

## 6. Risk Guardian 2.0 Integration (`riskAuthorization.ts`)

`evaluateRiskAuthorizationPipeline` consumes an optional `mcdeEnvelope?: McdeRiskGuardianEnvelope` inside its 8-step authorization pipeline. All MCDE checks apply to **risk-increasing orders** (`!input.isRiskReducingClose`) so emergency risk-reducing closes are never blocked:

1. **Step 2 — `MARKET_DATA_FRESHNESS` (OHLCV Quarantine Gate):**
   If `mcdeEnvelope && !mcdeEnvelope.dataIntegrityPassed && !isRiskReducingClose`, Step 2 fails closed with `MCDE quarantined candle bar: <reasons>`. This enforces **PF01 / PF02 / PF03** protection against inverted highs/lows, `NaN`, or frozen zero-range ticks.
2. **Step 5 — `POSITION_SIZE_AND_STOP_VALIDATION` (Exhaustion Veto & $1.2\times\text{ATR}_{14}$ Stop Floor):**
   - **Climactic Exhaustion Veto:** If `mcdeEnvelope.exhaustionVetoActive` ($E_t \ge 0.85 \land A_t \ge 0.45$), Step 5 fails closed (`MCDE exhaustion veto active`), preventing entries into blow-off tops/bottoms with heavy opposing absorption (**PF09 / PF14** mitigation).
   - **Protective Stop Distance Floor:** When `stopPrice` is provided, Risk Guardian verifies $|P_{\text{entry}} - P_{\text{stop}}| \ge 1.2 \times \text{ATR}_{14}$ (`mcdeEnvelope.minAtrStopDistance`). Stops placed tighter than noise stop-hunt distance are rejected fail-closed (**PF08 / PF11** mitigation).
3. **Step 7 — `FEES_AND_SLIPPAGE_CHECK` (Friction Cost-Ratio Bound $c_R \le 0.10$):**
   MCDE precomputes `maxAllowedSpreadPlusSlippageForCr010 = 0.10 * (1.5 * ATR14)`. Combined with `evaluateFrictionGate`, trades whose spread + slippage + commission exceed $10\%$ of stop-risk USD fail Step 7 (**PF04 / PF10** friction protection).

---

## 7. Validation Test Protocol & Acceptance Criteria

Implemented in `src/domain/mcdeEngine.test.ts` and executed via Vitest:

| Test ID | Specification Requirement | Mathematical / Architectural Invariant Verified |
| :--- | :--- | :--- |
| **T-MCDE-01** | Exact Algebraic Conservation | For every valid candle archetype (`BULL_MARUBOZU`, `BEAR_EXPANSION`, `BULL_HAMMER_REJECTION`, `BEAR_SHOOTING_STAR`, `DOJI_INDECISION`, `HIGH_WAVE_ABSORPTION`), $\|B_t + U_t + W_t - R_t\| < 10^{-5}$ and $\|\beta_t + \upsilon_t + \lambda_t - 1\| < 2 \times 10^{-3}$. |
| **T-MCDE-02** | Strict Causality / Prefix Invariance | `decomposeCandleSeriesCausal(bars.slice(0, k))` matches the first `k` records of `decomposeCandleSeriesCausal(bars)` bit-for-bit for all prefixes $k \in [1, N]$. |
| **T-MCDE-03** | Degenerate Bar Quarantine | Bars with $H_t < \max(O_t, C_t)$, `NaN`, or $H_t = L_t$ set `dataIntegrityPassed = false`; invalid OHLC bars emit `DEGENERATE_QUARANTINE` and `ABSTAIN`. |
| **T-MCDE-04** | Pure Price Action Confluence & Trap Downgrade | Aligned bullish SMC + MCDE impulse produces `compositeDirection = 'BUY'`; a `TRAP_STOP_RUN` in `twoCloseBreakouts` overrides direction to `ABSTAIN` and sets `twoCloseConfirmationCompatible = false`. |
| **T-MCDE-05** | Risk Guardian Fail-Closed Authorization | (a) Healthy envelope + $1.5\times\text{ATR}$ stop + $c_R \le 0.10 \implies$ `GRANTED`; (b) quarantined bar fails Step 2; (c) stop $< 1.2\times\text{ATR}$ fails Step 5; (d) `exhaustionVetoActive` fails Step 5 for new entries while permitting `isRiskReducingClose = true`; (e) excessive spread/slippage breaches Step 7 ($c_R > 0.10$). |
