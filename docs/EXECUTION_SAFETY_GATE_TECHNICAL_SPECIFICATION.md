# ATLAS Execution Safety Gate (`GATE`) — Technical Specification

**Document ID:** `ATLAS-SPEC-ESG-001`  
**Component ID:** `GATE` (`Execution Safety Gate`)  
**Schema Version:** `1.0.0`  
**Architectural Plane:** Plane 04 — Execution (`P4_EXECUTION`) · Subordinated to Plane 03 (`P3_INTELLIGENCE` / Risk Guardian 2.0)  
**Execution & Safety Classification:** `RESEARCH_SHADOW_PAPER_ONLY` · `ATLAS_LIVE_TRADING_ENABLED=false`  
**Canonical Codebase References:**  
- `src/domain/riskInvariants.ts` (`validateOrderRequestPayload`, `evaluateSafetyGate`, `normalizeMarketTick`)  
- `src/domain/paperTradingEngine.ts` (`evaluatePaperOrderPreTrade`, `PaperRiskLimits`, `PortfolioRiskSnapshot`)  
- `src/domain/riskAuthorization.ts` (`evaluateRiskAuthorizationPipeline`, `verifyAndConsumeAuthorizationToken`, `evaluateFrictionGate`, `classifyRiskGuardianDecision8`)  
- `src/domain/killSwitchFsm.ts` (`KillSwitchFsmSnapshot`, `triggerKillSwitchFsm`, `beginKillSwitchRecoveryFsm`, `completeKillSwitchRecoveryFsm`)  
- `src/domain/mccTelemetry.ts` (`evaluateMacroCalendarAndShockGuard`, `evaluateCalibrationGate`)  
- `src/domain/mcdeEngine.ts` (`McdeRiskGuardianEnvelope`)  
- `src/domain/brokerCapabilityRegistry.ts` (`validateConnectorOrderCapability`, `BrokerVaultEnvironment`)  
- `src/domain/brokerIntegration.ts` (`evaluateBrokerRoutingGate`)  
- `src/domain/orderLifecycleFsm.ts` (`ExecutionOrderState12`, `RiskReservationState`)  
- `src/lib/riskSigningAuthority.ts` (`RiskGuardianSigner`, `ExecutionGatewayVerifier`, `generateCsprngNonce96`)  
- `src/server/routes/riskAndPaper.routes.ts` & `src/server/services/autopilotService.ts`

---

## 1. Executive Scope & Architectural Mandate

The **Execution Safety Gate (`GATE`)** is the mandatory, fail-closed pre-routing enforcement boundary sitting immediately upstream of the Order Management System (`OMS`) and Execution Gateway (`EG`) on `P4_EXECUTION`. Its sole mandate is to guarantee that **no unauthorized, malformed, oversized, unhedged, stale, or volatility-erratic order**—whether emitted by the Automated Strategy Engine (`AUTO` / `ATLAS_AUTOPILOT`), Assisted Trading (`ASSISTED`), or Manual Desk (`MANUAL`)—can reach an internal matching engine or external broker adapter.

### 1.1 Topology Placement

```text
  [Strategy Orchestrator / Autopilot (P3)] ──(TradeCandidate: isApprovedOrder=false)──┐
  [Manual / Assisted Order Ticket (P1/P2)] ────────────────────────────────────────────┼──► [G0..G7: Execution Safety Gate (GATE)]
  [Kill-Switch FSM (KILL)] ────────────────────────────────────────────────────────────┤          │
  [ARATE / MCDE / Macro Shock Guard] ──────────────────────────────────────────────────┘          ├──► FAIL-CLOSED (400/403/409/422/423/429) + Audit Log
                                                                                                  ▼ PASS
                                                                                       [Risk Guardian Signer (ECDSA P-256)]
                                                                                                  │ (ShortLivedAuthorizationToken, TTL=30s)
                                                                                                  ▼
                                                                                       [G8: Execution Gateway Verifier (EG)]
                                                                                                  │ (Atomic Nonce Consume + Param Match)
                                                                                                  ▼
                                                                                       [OMS 12-State FSM] ──► [Broker / Paper Venue Adapter]
```

### 1.2 Five Non-Negotiable Governance Invariants

1. **Fail-Closed by Default:** Any non-finite number (`NaN`, `±Infinity`), non-positive quantity/price, missing risk limit, stale quote, or ambiguous venue state deterministically evaluates to `passed = false`.
2. **Zero Strategy Execution Authority:** Automated strategy engines (`strategyOrchestrator.ts`, `ciee/*`, `autopilotService.ts`) emit unapproved `TradeCandidate` intents only. Candidates cannot mint `ShortLivedAuthorizationToken` grants or bypass `GATE`.
3. **Risk-Reducing Unwind Priority:** Orders explicitly flagged `isRiskReducingClose = true` (which strictly reduce $|\text{existingPositionQty}|$) are exempt from entry-blocking data-quarantine, margin-addition, and leverage-expansion vetoes so trapped exposure can always flatten—unless `KILL_SWITCH_ACTIVE` or a symbol-level `UNKNOWN` reconciliation halt prohibits routing.
4. **Zero Blind Retries (`UNKNOWN` Symbol Freeze):** Any order entering `UNKNOWN` or `RECONCILIATION_REQUIRED` in the 12-state Order FSM (`orderLifecycleFsm.ts`) locks `isSymbolHaltedByUnknownOrder(symbol) === true`, blocking all new submissions for that instrument until explicit venue drop-copy reconciliation resolves the ambiguous state.
5. **Strict Environment & Key-Ring Isolation:** `LIVE_PRODUCTION` routing is locked unless `ATLAS_LIVE_TRADING_ENABLED === "true"`, the actor holds `BROKER_LIVE_PROMOTE`, the adapter is `GUARDED_LIVE_GATED` with step-up MFA armed, and the Risk Grant is signed under the `LIVE_PRODUCTION` ECDSA P-256 key ring (distinct from `PAPER_RESEARCH`).

---

## 2. Sequential Evaluation Pipeline (`G0`–`G8`)

Every order intent entering `GATE` (via `POST /api/orders/submit`, `POST /api/paper/orders`, or `runAutopilotCycle`) executes the following deterministic sequence. Execution short-circuits at the first failing hard invariant while recording structured diagnostics (`SafetyGateResult` / `AuthorizationCheckStepResult[]`) and an immutable audit entry.

| Stage | Name | Primary Guarded Hazard | Enforcing Module(s) | Failure HTTP / Outcome |
| :--- | :--- | :--- | :--- | :--- |
| **`G0`** | Payload Integrity & Idempotency | Malformed JSON, negative/NaN scalars, duplicate/mutated retries | `validateOrderRequestPayload`, `idempotencyCache` | `400` / `409` (`REJECT`) |
| **`G1`** | Kill-Switch, `UNKNOWN` Lock & Venue Health | Trading during emergency halt, blind retries, disconnected broker | `killSwitchFsm.ts`, `orderLifecycleFsm.ts`, `evaluateBrokerRoutingGate`, `evaluateVenueExecutionPolicy` | `403` / `422` / `423` / `429` (`HALT` / `SUSPEND`) |
| **`G2`** | Identity, RBAC, Strategy Permission & Env Lock | Unauthorized actor, paused strategy, accidental live-money routing | `evaluateRiskAuthorizationPipeline` (Step 1 & 8), `authSecurity.ts` | `403` / `422` (`REJECT`) |
| **`G3`** | Feed Freshness, Price Collar & OHLCV Quarantine | Stale quotes, closed sessions, frozen ticks, corrupted bars | `normalizeMarketTick` (S4), `evaluateGmosSessionWindow`, `mcdeEngine.ts` (Step 2) | `422` (`WAIT` / `ABSTAIN`) |
| **`G4`** | **Order Size Validation & Precision Filters** | Oversized tickets, dust/sub-min orders, precision drift, excess friction | `evaluateSafetyGate`, `evaluatePaperOrderPreTrade`, `validateConnectorOrderCapability`, `evaluateFrictionGate` | `422` (`REJECT` / `RESTRICT`) |
| **`G5`** | **Position Limits, Leverage & Exposure Caps** | Over-leverage, single-asset/factor concentration, margin shortfall | `evaluatePaperOrderPreTrade`, `evaluateRiskAuthorizationPipeline` (Step 3 & 4), `atlasCeiIntelligence.ts` | `422` (`REJECT`) |
| **`G6`** | **Volatility Caps, Shock Guards & Stop Geometry** | Flash-crash churn, spread blowouts, macro blackouts, tight/missing stops | `evaluateMacroCalendarAndShockGuard`, `mcdeEngine.ts`, `evaluateRiskAuthorizationPipeline` (Step 5), `evaluateThreeBinaryGates` | `422` (`WAIT` / `RESTRICT` / `REASSESS`) |
| **`G7`** | Portfolio Drawdown & Tail-Risk Ceiling | Trading past daily loss stop or 99% VaR / CVaR limits | `evaluatePaperOrderPreTrade`, `evaluateRiskAuthorizationPipeline` (Step 6), `portfolioSizing.ts` | `422` (`HALT`) |
| **`G8`** | Cryptographic Grant Verification & Nonce Burn | Forged/expired/replayed grants or mutated order parameters | `verifyAndConsumeAuthorizationToken`, `ExecutionGatewayVerifier` | `403` (`REJECT`) |

---

## 3. Stage `G0`–`G3`: Ingress, Kill-Switch, & Data Integrity

### 3.1 Payload Normalization & Idempotency (`G0`)
Before any risk math runs, `validateOrderRequestPayload(payload)` normalizes and bounds raw inputs:
- `symbol`: non-empty trimmed string, `1 <= symbol.length <= 32`.
- `side`: strictly `'BUY' | 'SELL'`.
- `type`: strictly `'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG'`.
- `quantity` and `price`: coerced via `Number(...)`; must satisfy `Number.isFinite(x) && x > 0`.
- `executionMode`: `'MANUAL' | 'ASSISTED' | 'AUTO'` (defaults to `'ASSISTED'`).
- `idempotencyKey`: optional trimmed string, `1 <= length <= 128`.
- **Payload Hash Binding:** On `idempotencyKey` reuse, the server computes `SHA-256({ symbol, side, type, quantity, price, executionMode, brokerProviderId, postOnly, authorizationId })`. If the key exists with a **different** hash, `GATE` fails closed with `409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`.

### 3.2 Kill-Switch FSM & `UNKNOWN` Order Freeze (`G1`)
- **3-State Kill-Switch FSM (`killSwitchFsm.ts`):**
  - States: `ARMED` $\to$ `TRIGGERED` $\to$ `RECOVERY_REQUIRED` $\to$ `ARMED`.
  - Any state $\neq$ `'ARMED'` blocks all new order entries (`403 KILL_SWITCH_ACTIVE` / `HALT`).
  - Triggering revokes all unconsumed `GRANTED` risk tokens immediately while preserving working orders for safe reconciliation.
  - Re-arming requires: (1) explicit `BEGIN_RECOVERY`, (2) step-up MFA verification (`MFA_STEP_UP_REQUIRED`), (3) broker reconciliation verification, and (4) `openDriftCount === 0 && uncertainSymbolsCount === 0`.
- **Symbol `UNKNOWN` Freeze:** If `runtime.isSymbolHaltedByUnknownOrder(symbol)` is true or `adapter.uncertainSymbols.includes(symbol)`, `GATE` returns `423 SYMBOL_HALTED_UNKNOWN_ORDER` (`423 SYMBOL_RECONCILING_HALT`).
- **Venue & Rate-Limit Checks (`evaluateBrokerRoutingGate`):** Rejects when `!adapter.enabled` (`422 ADAPTER_DISABLED`), `adapter.rateLimitRemaining <= 0` (`429 RATE_LIMIT_EXHAUSTED`), or `sessionStatus !== 'CONNECTED'`.

### 3.3 Market Data Freshness, Session Window & OHLCV Quarantine (`G3`)
- **Session Window (`evaluateGmosSessionWindow`):** Automated entries (`AUTO`) are blocked when `equityOrCmeMarketClosed || asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED'`.
- **ARATE Freshness & Tick Collar (`S4_QUALITY_GATE`):**
  - Tick price/quantity must be finite positive.
  - Monotonicity: `sequence > last_sequence` (isolated per `(venueId, symbol)`).
  - Staleness: `latency_ms <= max_stale_ms` (default `500 ms`).
  - Price collar: $\left|\frac{P_{\text{tick}} - P_{\text{ref}}}{P_{\text{ref}}}\right| \times 10{,}000 \le \text{collarBps}$ (default `150 bps`).
  - Failure sets `noNewEntry = true` and quarantines the feed (`WAIT`).
- **MCDE Bar Integrity Quarantine:** If `mcdeEnvelope && !mcdeEnvelope.dataIntegrityPassed && !isRiskReducingClose`, Step 2 fails closed against inverted bars ($H_t < \max(O_t, C_t)$ or $L_t > \min(O_t, C_t)$), non-finite OHLC, negative volume, or frozen zero-range bars ($H_t - L_t \le 10^{-9}$).

---

## 4. Stage `G4`: Order Size Validation Logic

Order size validation prevents fat-finger inputs, runaway strategy sizing loops, dust rejection loops, precision mismatches, and friction-negative micro-trades.

### 4.1 Effective Reference Price & Notional Calculation
Let $Q = \text{order.quantity}$ and let the effective valuation price be:

$$P_{\text{eff}} = \begin{cases} P_{\text{mark}}, & \text{order.type} = \text{'MARKET'} \\ P_{\text{limit}}, & \text{order.type} \in \{\text{'LIMIT'}, \text{'TWAP'}, \text{'ICEBERG'}\} \end{cases}$$

$$N_{\text{order}} = \text{round}_2(Q \cdot P_{\text{eff}} \cdot M_{\text{contract}})$$

where $M_{\text{contract}}$ is the instrument's canonical contract multiplier (default `1.0`; e.g., `100.0` for CME Gold futures `GCZ26`).

### 4.2 Hard Order Size Bounds

| Check | Mathematical Predicate | Default / Configurable Bound | Failure Code |
| :--- | :--- | :--- | :--- |
| **Positive Finite Scalar** | $\text{isFinite}(Q) \land Q > 0 \land \text{isFinite}(P_{\text{eff}}) \land P_{\text{eff}} > 0$ | Strict $> 0$ | `INVALID_PARAMETERS` |
| **Global Minimum Notional** | $N_{\text{order}} \ge N_{\min}^{\text{global}}$ | `$10.00` (`minNotionalFilterOk`) | `EXCHANGE_HEALTH_AND_ORDER_FILTERS` |
| **Connector Min Notional** | $N_{\text{order}} \ge \text{spec.minOrderNotionalUsd}$ | Per-connector (e.g., Exness/IBKR/Binance) | `NOTIONAL_BELOW_MINIMUM` |
| **Single-Ticket Notional Cap** | $N_{\text{order}} \le L_{\text{ticket}}$ | Default `$2,500,000` (sanitized range `$10k`–`$25M`) | `NOTIONAL_CAP_EXCEEDED` |
| **Connector Max Notional** | $N_{\text{order}} \le \text{spec.maxOrderNotionalUsd}$ | Per-connector ceiling | `NOTIONAL_ABOVE_CONNECTOR_MAX` |
| **Adapter Max Notional** | $N_{\text{order}} \le \text{adapter.maxOrderNotionalUsd}$ | Per-adapter routing ceiling | `ADAPTER_NOTIONAL_CAP` |
| **Limit Price Collar** | $\left|\frac{P_{\text{limit}} - P_{\text{mark}}}{P_{\text{mark}}}\right| \times 10{,}000 \le \Delta_{\text{collar}}$ | `150 bps` default (`S4_QUALITY_GATE`) | `PRICE_COLLAR_BREACH` |

### 4.3 Lot Precision, Tick Size & Fractionality Rules
Before OMS submission, order quantities and limit prices are validated against `ListingSpec` (`src/types/atlas.ts`) and `SYMBOLOGY_CROSSWALK` (`riskInvariants.ts`):
1. **Quantity Precision (`qty_precision`) & Bounds (`min_qty`, `max_qty`):**
   - When `!connectorCapability.supportsFractionalQty`, $Q$ must be an exact integer ($|Q - \text{round}(Q)| \le 10^{-9}$).
   - Quantized quantity $Q_{\text{scaled}} = \text{round}_{d_q}(Q)$ must satisfy $\text{min\_qty} \le Q_{\text{scaled}} \le \text{max\_qty}$.
2. **Tick-Size Alignment:** Limit prices must align with `tick_size` and `price_precision` via the venue's `round_direction` (`UP | DOWN | NEAREST`).

### 4.4 Automated Strategy Sizing Ceiling (Fractional Kelly & Autopilot Clamp)
When an order originates from the **Automated Strategy Engine** (`AUTO`), `GATE` and `autopilotService.ts` enforce bounded sizing so a high-confidence or high-volatility signal cannot produce an erratic ticket:

1. **Fractional Kelly Risk Cap (`portfolioSizing.ts`):**
   $$f^* = \frac{p}{L} - \frac{1 - p}{W}, \qquad f_{\text{auth}} = \begin{cases} 0, & f^* \le 0 \\ \text{clip}(\gamma_{\text{kelly}} \cdot f^*,\; 0.005,\; 0.015), & f^* > 0 \end{cases}$$
   with $\gamma_{\text{kelly}} \in [0.01, 0.25]$ (hard maximum `0.25x` Kelly and `1.5%` equity risk per trade).
2. **Autopilot Bounded Ticket Clamp (`autopilotService.ts`):**
   $$N_{\text{target}} = \text{clip}\!\Bigl(0.0015 \cdot E_{\text{equity}} \cdot M_{\text{CIEE}},\; \$1{,}500,\; \$25{,}000\Bigr)$$
   where $M_{\text{CIEE}} \in (0, 1]$ is the Capital & Exposure Intelligence / Survival Monitor multiplier.
   Quantity precision tiering ensures non-zero minimum lot increments:
   - $P_{\text{mark}} > 5000 \implies d_q = 3,\; Q_{\min} = 0.02$
   - $100 < P_{\text{mark}} \le 5000 \implies d_q = 2,\; Q_{\min} = 0.5$
   - $P_{\text{mark}} \le 100 \implies d_q = 0,\; Q_{\min} = 100$
3. **Working-Order Concurrency Cap:** Automated submissions are throttled if `workingOrders.length >= 4`.
4. **Doctrine Abstention Gate:** When `executionMode === 'AUTO'` and `doctrineDossier.recommendation === 'ABSTAIN_NO_ACTION'`, `GATE` rejects with `422 DOCTRINE_ABSTENTION_VETO`.

### 4.5 L2 Book Depth & Cost-Ratio Friction Validation
- **Friction Cost-Ratio (`evaluateFrictionGate`):**
  $$c_R = \frac{\max\!\bigl(0,\; S_{\text{spread}} + \lambda_{\text{slip}} + F_{\text{comm}} - \max(0, C_{\text{carry}})\bigr)}{\max\!\bigl(10^{-9},\; |P_{\text{entry}} - P_{\text{stop}}| \cdot Q\bigr)} \le 0.10$$
  Additionally, `expectedNetEdgeBps > 0` (or `estimatedFeeBps + estimatedSlippageBps <= 45` when net edge is omitted).
- **L2 Liquidity & Slicing:** When `matchPaperOrder(..., { enableAlgoSlicing: true, enforceLiquidityLimit: true })` detects that $Q$ exceeds top-of-book liquidity, `MARKET` / `TWAP` / `ICEBERG` orders slice against L2 depth or rest remaining `leavesQty` without fabricating fills.

---

## 5. Stage `G5`: Position Limit Checks Logic

Position limit checks evaluate the **post-trade projected portfolio state** (`PortfolioRiskSnapshot`) rather than only the isolated ticket, preventing cumulative position creep across rapid automated strategy cycles.

### 5.1 Projected Position & Gross Leverage Equations
Let $q_0 = \text{existingPositionQty}$ (positive = long, negative = short, zero = flat), $P_{\text{mark}}$ be the current mark price, and $\Delta q = +Q$ (`BUY`) or $-Q$ (`SELL`):

$$q_{\text{next}} = q_0 + \Delta q$$

$$N_{\text{old}} = |q_0| \cdot P_{\text{mark}}, \qquad N_{\text{next}} = |q_{\text{next}}| \cdot P_{\text{mark}}$$

$$G_{\text{next}} = \max\!\bigl(0,\; G_{\text{curr}} - N_{\text{old}} + N_{\text{next}}\bigr)$$

$$L_{\text{next}} = \frac{G_{\text{next}}}{\max(1, E_{\text{equity}})}, \qquad C_{\text{next}} = \frac{N_{\text{next}}}{\max(1, E_{\text{equity}})} \times 100\%$$

### 5.2 Position & Exposure Rules

1. **Free Margin Coverage (`ACCOUNT_AND_BALANCE_VALIDATION`):**
   $$\text{MarginReq} = 0.25 \cdot N_{\text{order}}$$
   Passes iff `isRiskReducingClose === true` OR `portfolioSnapshot.freeMarginUsd >= MarginReq`.
2. **Gross Leverage Ceiling (`LEVERAGE_CAP_EXCEEDED`):**
   $$L_{\text{next}} \le L_{\max}$$
   Default $L_{\max} = 10.0\text{x}$ (`DEFAULT_PAPER_RISK_LIMITS.maxGrossLeverage`; sanitized `[0.5x, 20.0x]`).
   - *Fail-Closed Guard:* If any of $N_{\text{order}}$, $L_{\text{ticket}}$, $L_{\max}$, $C_{\max}$, $L_{\text{next}}$, or $C_{\text{next}}$ is non-finite or $\le 0$ (for limits), `GATE` fails closed.
3. **Single-Instrument Concentration Cap (`CONCENTRATION_CAP_EXCEEDED`):**
   $$\bigl(N_{\text{next}} > N_{\text{old}}\bigr) \implies C_{\text{next}} \le C_{\max}$$
   Default $C_{\max} = 45\%$ (`DEFAULT_PAPER_RISK_LIMITS.maxConcentrationPct`; sanitized `[5%, 100%]`).
   - *Critical Design Note:* Enforced strictly when $N_{\text{next}} > N_{\text{old}}$ (risk-increasing). Trades that reduce or partially close an already-overweight position ($N_{\text{next}} \le N_{\text{old}}$) are **never** trapped by the concentration cap.
4. **Risk-Factor, Asset-Class & Capital Bucket Hierarchy (`ATLAS-CEI`):**
   - **Capital Segregation:** Automated and live trading may draw only from `ACTIVE_TRADING_CAPITAL` (`35%` target share); `PROTECTED_CAPITAL_RESERVE` (`30%`) and `CONTINGENCY_RESERVE` (`10%`) are never exposed to strategy execution.
   - **Factor & Correlation Overlap:** Tracks 5 risk factors (`USD_FX_FACTOR`, `CRYPTO_BETA`, `EQUITY_TECH_GROWTH`, `REAL_YIELD_PRECIOUS_METALS`, `ENERGY_INFLATION_COMMODITIES`) and stress-correlation clusters via Ledoit-Wolf shrinkage covariance (`computeLedoitWolfShrinkageCovariance`), distinguishing **stop-defined risk** ($|P_{\text{entry}} - P_{\text{stop}}| \cdot Q / E_{\text{equity}}$) from gross notional allocation.
   - **Atomic Risk Reservation (`RiskReservationState`):** Parallel strategy signals reserve notional via `RESERVATION_REQUESTED -> RESERVED -> PARTIALLY_CONSUMED -> FULLY_CONSUMED | RELEASED | EXPIRED | REVOKED` so concurrent tickets cannot double-spend remaining leverage or concentration headroom.

---

## 6. Stage `G6`: Volatility Caps, Shock Guards & Stop Geometry

Volatility caps protect the automated strategy engine from entering whipsaw, illiquid, or climactic blow-off markets where historical edge assumptions break down.

### 6.1 Multi-Layer Volatility Cap Rules

| Layer | Metric / Model | Formula / Threshold | Action on Breach |
| :--- | :--- | :--- | :--- |
| **V1: GARCH(1,1) Vol Shock** | $\sigma_{\text{GARCH}}$ vs. Asset-Class Baseline $\sigma_{\text{base}}$ | $\sigma_{\text{GARCH}} > M_{\text{vol}} \cdot \sigma_{\text{base}}$<br>($M_{\text{vol}} = 2.2$; $\sigma_{\text{base}}$: Crypto `45%`, FX `12%`, Equities/Other `22%`) | `volatilityShockGuardActive = true` $\implies$ Autopilot abstains (`ABSTAIN`); RG classifies `REASSESS` / `RESTRICT`; widens $\Lambda_{\text{unc}}$. |
| **V2: Bid-Ask Spread Shock** | Quoted Spread (bps) | $\text{spreadBps} > S_{\max}$ (`35 bps` default shock guard; `25 bps` strategy invalidation) | `volatilityShockGuardActive = true` $\implies$ Blocks automated entries (`ABSTAIN`). |
| **V3: Sub-Hourly Live Lock** | Execution Timeframe | `executionMode === 'LIVE'` $\land$ `timeframe` $\in \{\text{'1M'}, \text{'3M'}, \text{'5M'}, \text{'15M'}, \text{'30M'}\}$ | `subHourlyBlocked = true` $\implies$ Fails Step 7 (`FEES_AND_SLIPPAGE_CHECK`). |
| **V4: Macro Event Blackout** | `ConfiguredMacroEvent` UTC Window | $-\Delta_{\text{after}} \le (t_{\text{event}} - t_{\text{now}}) \le \Delta_{\text{before}}$ | `calendarStatus = 'ACTIVE_EVENT_BLACKOUT'` $\implies$ `WAIT` / `ABSTAIN` for non-reducing entries. |
| **V5: MCDE Climactic Exhaustion** | Exhaustion $E_t$ & Absorption $A_t$ | $E_t \ge 0.85 \land A_t \ge 0.45$ (`exhaustionVetoActive`) | Step 5 fails closed (`MCDE exhaustion veto active`) for non-reducing orders. |
| **V6: MCDE Liquidity Sweep Trap** | `sweepTrapScore` & Direction | $\text{sweepTrapScore} \ge 0.70$ opposing `order.side` (`BEARISH_UPPER_SWEEP` vs `BUY`; `BULLISH_LOWER_SWEEP` vs `SELL`) | Step 5 fails closed (`MCDE liquidity sweep trap veto`). |
| **V7: HMM Vol Regime Scaling** | `HmmVolRegimeBucket` (`V1_LOW_VOL`, `V2_NORMAL_VOL`, `V3_SHOCK_VOL`) | Posterior shift toward `V3_SHOCK_VOL` | `evaluateFourWayUtility` scales down `effectiveSizeMultiplier` or returns `WAIT` / `NO-TRADE`. |

### 6.2 Protective Stop-Loss & Three-Gate Structural Validation
Erratic orders without valid invalidation boundaries or with noise-vulnerable stops are rejected at Step 5 (`POSITION_SIZE_AND_STOP_VALIDATION`) and `evaluateThreeBinaryGates`:

1. **Directional Validity:**
   - `BUY`: `stopPrice < entryPrice`
   - `SELL`: `stopPrice > entryPrice`
2. **Percentage Risk Corridor:**
   $$0.0005 \le \frac{|P_{\text{entry}} - P_{\text{stop}}|}{P_{\text{entry}}} \le 0.25$$
   Rejects stops closer than `5 bps` (guaranteed noise stop-out) or wider than `25%` (unbounded tail risk).
3. **MCDE Causal ATR Floor:**
   $$|P_{\text{entry}} - P_{\text{stop}}| + 10^{-9} \ge 1.2 \times \text{ATR}_{14}$$
   (`mcdeEnvelope.minAtrStopDistance`, where `ATR14` is Wilder's strictly causal RMA). Prevents automated strategies from placing stops inside normal intra-bar noise.
4. **Pre-Trade Three Binary Gates (`evaluateThreeBinaryGates`):**
   - **Gate 1 (Direction):** Structural thesis + positive reward-to-risk against opposing liquidity target.
   - **Gate 2 (Confirmation):** `BLIND_ZONE_TOUCH_LIMIT` entries without LTF shift/reclaim confirmation are blocked.
   - **Gate 3 (Invalidation):** Must possess an objective invalidation boundary; post-entry stop widening (`widenStopAttempted`) is strictly forbidden.

---

## 7. Stage `G7`–`G8`: Drawdown Caps & Cryptographic Authorization

### 7.1 Portfolio Drawdown & VaR99 Limits (`G7`)
`GATE` rejects all new risk when any of the following fail:
- `portfolioSnapshot.dailyLossBreached === true` (i.e. `currentDailyLoss >= limits.dailyLossLimitUsd`, default `$50,000`).
- `portfolioSnapshot.var99Usd > limits.var99LimitUsd * 1.15` (default `var99LimitUsd = $75,000`) or non-finite/non-positive VaR limit.
- Failure maps to `DAILY_LOSS_STOP_REACHED` (`HALT` in `classifyRiskGuardianDecision8`).

### 7.2 Short-Lived Risk Grant Binding & Atomic Consumption (`G8`)
Upon passing `G0`–`G7`, `RiskGuardianSigner` issues a `ShortLivedAuthorizationToken`:
- **Canonical Signed Fields:** `authorizationId | nonce | actorId | symbol | side | quantity | price | expiresAtMs | scope`.
- **Signature Algorithm:** `ECDSA-P256-SHA256` (`prime256v1`) with 96-bit CSPRNG URL-safe nonce (`generateCsprngNonce96`), default TTL `30s` (clamped `[5s, 300s]`).
- **Execution Gateway Verification (`verifyAndConsumeAuthorizationToken`):**
  1. Rejects if `grantState === 'REVOKED'` or `consumed === true` or `grantState !== 'GRANTED'`.
  2. Transitions to `EXPIRED` and rejects if `nowMs > expiresAtMs`.
  3. Rejects if `isNonceUsed(token.nonce)` detects replay.
  4. Enforces exact parameter binding: `token.symbol === symbol && token.side === side && Math.abs(token.quantity - quantity) <= 1e-6`.
  5. Verifies `ECDSA-P256-SHA256` signature against verify-only `ExecutionGatewayVerifier` key ring (`PAPER_RESEARCH` vs. `LIVE_PRODUCTION`, rejecting `REVOKED` keys).
  6. Atomically records consumed nonce and transitions `GRANTED -> CONSUMED` before OMS submission.

---

## 8. Unified Safety Gate Contract & 8-Class Decision Taxonomy

To unify `evaluateSafetyGate`, `evaluatePaperOrderPreTrade`, `evaluateMacroCalendarAndShockGuard`, and `evaluateRiskAuthorizationPipeline` into a single canonical Execution Safety Gate contract (`ExecutionSafetyGateDecision`), implementations must emit:

```ts
export type SafetyGateFailureCode =
  | 'APPROVED'
  | 'INVALID_PARAMETERS'
  | 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH'
  | 'KILL_SWITCH_ACTIVE'
  | 'SYMBOL_HALTED_UNKNOWN_ORDER'
  | 'ADAPTER_DISABLED'
  | 'RATE_LIMIT_EXHAUSTED'
  | 'LIVE_TRADING_DISABLED'
  | 'LIVE_EXECUTION_MFA_REQUIRED'
  | 'STALE_OR_QUARANTINED_FEED'
  | 'SESSION_CLOSED'
  | 'ACTIVE_EVENT_BLACKOUT'
  | 'VOLATILITY_SHOCK_CAP_EXCEEDED'
  | 'SPREAD_SHOCK_CAP_EXCEEDED'
  | 'SUB_HOURLY_LIVE_BLOCKED'
  | 'NOTIONAL_BELOW_MINIMUM'
  | 'NOTIONAL_CAP_EXCEEDED'
  | 'PRECISION_OR_LOT_FILTER_VIOLATION'
  | 'PRICE_COLLAR_EXCEEDED'
  | 'MARGIN_INSUFFICIENT'
  | 'LEVERAGE_CAP_EXCEEDED'
  | 'CONCENTRATION_CAP_EXCEEDED'
  | 'STOP_GEOMETRY_INVALID'
  | 'MCDE_EXHAUSTION_OR_TRAP_VETO'
  | 'FRICTION_COST_RATIO_EXCEEDED'
  | 'DAILY_LOSS_STOP_REACHED'
  | 'VAR_LIMIT_EXCEEDED'
  | 'AUTHORIZATION_INVALID';

export interface ExecutionSafetyGateEvaluation {
  passed: boolean;
  rgOutcome: 'APPROVE' | 'APPROVE_WITH_RESTRICTIONS' | 'WAIT' | 'REJECT' | 'RESTRICT' | 'SUSPEND' | 'HALT' | 'REASSESS';
  code: SafetyGateFailureCode;
  reason: string;
  notionalUsd: number;
  isRiskReducingClose: boolean;
  positionMetrics: {
    existingQty: number;
    projectedQty: number;
    projectedGrossLeverage: number;
    projectedConcentrationPct: number;
    marginRequiredUsd: number;
  };
  volatilityMetrics: {
    garchAnnualizedVolPct: number | null;
    baselineVolPct: number;
    volShockRatio: number | null;
    spreadBps: number;
    atr14: number | null;
    exhaustionScore: number | null;
    macroBlackoutActive: boolean;
  };
  sizeMetrics: {
    effectivePrice: number;
    scaledQuantity: number;
    frictionCostRatio: number | null;
    kellyFractionAuthorized: number | null;
  };
  authorizationId?: string;
  evaluatedAtUtc: string;
}
```

### 8.1 Decision-to-Outcome Mapping (`classifyRiskGuardianDecision8`)
- `killSwitchActive || dailyLossBreached` $\implies$ `HALT` (`ALL_NEW_RISK_BLOCKED`)
- `EXCHANGE_HEALTH_AND_ORDER_FILTERS` failure $\implies$ `SUSPEND` (`VENUE_SUSPENDED_UNTIL_RECONCILED`)
- `MARKET_DATA_FRESHNESS` or `ACTIVE_EVENT_BLACKOUT` $\implies$ `WAIT` (`WAIT_FOR_CLEAN_BAR` / `HOLD_NON_REDUCING_ENTRIES`)
- `FEES_AND_SLIPPAGE_CHECK` during shock $\implies$ `RESTRICT` (`REDUCE_SIZE_OR_HIGHER_TIMEFRAME`)
- Active shock post-checks $\implies$ `REASSESS`
- Non-live posture / $N < 30$ OOS calibration / MCDE caution $\implies$ `APPROVE_WITH_RESTRICTIONS`
- Clean live/calibrated posture $\implies$ `APPROVE`

---

## 9. Telemetry, Audit Logging & Failure Handling

1. **Hash-Chained Audit Ledger (`auditChain.ts`, `ledgerArchiveService.ts`):** Every gate rejection (`RISK_REJECTED`, `ORDER_BLOCKED_VENUE_POLICY`, `LIVE_ORDER_BLOCKED_SAFETY_LOCK`), grant issuance (`RISK_AUTHORIZED`), and kill-switch transition (`ENGAGE_KILL_SWITCH`, `BEGIN_KILL_SWITCH_RECOVERY`, `RESET_KILL_SWITCH`) is appended to the SHA-256 chained audit log and outbox (`outboxRelayWorker.ts`).
2. **Bounded Ring Retention:** Rejection and authorization histories retain recent operational windows in hot memory (`MAX = 40`) while archival JSONL/DB persistence preserves full forensic lineage prior to eviction.
3. **Zero Silent Fallback:** If `mcdeEnvelope`, `arateSnap`, or `calibration` telemetry is absent or stale for an automated strategy entry, `GATE` refuses to substitute permissive defaults; missing required risk limits (`NaN` / `<= 0`) fail closed immediately.

---

## 10. Verification & Acceptance Test Matrix

All Execution Safety Gate invariants must be verified continuously via deterministic Vitest suites (`src/domain/riskInvariants.test.ts`, `src/domain/paperTradingEngine.test.ts`, `src/domain/mcdeEngine.test.ts`, `src/domain/mccTelemetry.test.ts`, `src/server/phase1Security.test.ts`, `src/server/phase3ProductionHardening.test.ts`):

| Test ID | Gate Stage | Requirement Verified | Expected Outcome |
| :--- | :--- | :--- | :--- |
| **`T-ESG-01`** | `G0` | Non-positive, `NaN`, `Infinity` qty/price or mutated `idempotencyKey` payload | `400` / `409` fail-closed reject |
| **`T-ESG-02`** | `G1` | Kill-Switch `TRIGGERED` or `RECOVERY_REQUIRED` blocks entries; MFA + zero drift required to re-arm | `403 KILL_SWITCH_ACTIVE`; working orders preserved |
| **`T-ESG-03`** | `G1` | Order entering `UNKNOWN` freezes symbol; subsequent orders on same symbol fail without retry | `423 SYMBOL_HALTED_UNKNOWN_ORDER` |
| **`T-ESG-04`** | `G2` | `LIVE_PRODUCTION` routing attempted while `ATLAS_LIVE_TRADING_ENABLED !== "true"` | `403 LIVE_TRADING_DISABLED` / Step 8 fail |
| **`T-ESG-05`** | `G3` | Inverted OHLCV bar or stale feed ($> 500\text{ms}$) / price collar breach ($> 150\text{ bps}$) | Step 2 quarantine; `isRiskReducingClose` still allowed |
| **`T-ESG-06`** | `G4` | Ticket $> \$2.5\text{M}$ or $< \$10$ or connector max/min violation | `NOTIONAL_CAP_EXCEEDED` / `NOTIONAL_BELOW_MINIMUM` |
| **`T-ESG-07`** | `G4` | Friction cost ratio $c_R > 0.10$ or `1M`–`30M` timeframe in `LIVE` mode | Step 7 fail (`evaluateFrictionGate`) |
| **`T-ESG-08`** | `G5` | Projected gross leverage $> 10.0\text{x}$ or concentration $> 45\%$ on risk-increasing order | `LEVERAGE_CAP_EXCEEDED` / `CONCENTRATION_CAP_EXCEEDED` |
| **`T-ESG-09`** | `G5` | Partial close on already-overweight position ($N_{\text{next}} \le N_{\text{old}}$) | `APPROVED` (not trapped by concentration cap) |
| **`T-ESG-10`** | `G6` | $\sigma_{\text{GARCH}} > 2.2 \cdot \sigma_{\text{base}}$ or spread $> 35\text{ bps}$ or active macro blackout | `volatilityShockGuardActive = true` / `ABSTAIN` |
| **`T-ESG-11`** | `G6` | Stop distance $< 1.2 \times \text{ATR}_{14}$ or MCDE exhaustion veto ($E_t \ge 0.85 \land A_t \ge 0.45$) | Step 5 fail closed |
| **`T-ESG-12`** | `G8` | Replay of consumed 96-bit nonce, expired TTL, wrong scope key, or mutated quantity | `403 AUTHORIZATION_INVALID` |
