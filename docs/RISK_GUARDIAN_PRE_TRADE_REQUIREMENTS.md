# ATLAS Risk Guardian (Pre-Trade) — Functional Requirements & Validation Rules

- **Module Boundary**: `ATLAS/divisions/risk_guardian` · `src/domain/riskAuthorization.ts` · `src/domain/riskInvariants.ts` · `src/domain/portfolioSizing.ts` · `src/domain/atlasCeiIntelligence.ts` · `src/lib/riskSigningAuthority.ts`
- **Authority Model**: Fail-closed, zero-I/O pure domain evaluation + asymmetric ECDSA P-256 grant issuance prior to Execution Gate (`verifyAndConsumeAuthorizationToken`) dispatch. No strategy engine, AI copilot, or collaboration surface can mint grants or bypass Risk Guardian checks.
- **Safety Posture**: `RESEARCH & SHADOW / PAPER ONLY` (`ATLAS_LIVE_TRADING_ENABLED="false"`, `L0_SHADOW_PAPER`). Risk-reducing closes (`isRiskReducingClose: true`) remain explicitly permitted even during macro blackouts, correlation/cluster caps, or drawdown triggers—except when hardware/venue health or invalid non-finite order geometry makes routing unsafe.

---

## 1. End-to-End Pre-Trade Gate Flow & Grant FSM

1. **Payload & Schema Sanitization (`validateOrderRequestPayload`)**
   - Validate JSON object shape, non-empty trimmed `symbol` (<= 32 chars), `side` in `{BUY, SELL}`, `type` in `{MARKET, LIMIT, TWAP, ICEBERG}`, strictly finite positive `quantity > 0` and `price > 0`, optional `executionMode` in `{MANUAL, ASSISTED, AUTO}`, and optional `idempotencyKey` (1–128 chars).
2. **Unknown-Order Freeze & Kill-Switch Pre-Check (`killSwitchFsm.ts`, `orderLifecycleFsm.ts`)**
   - Reject all new risk-increasing entries whenever `killSwitchFsm.state !== 'ARMED'` (`TRIGGERED` or `RECOVERY_REQUIRED`) or `systemState.killSwitchActive === true` or a symbol has an unresolved `UNKNOWN` order awaiting reconciliation (`isSymbolHaltedByUnknownOrder`).
3. **Sequential 9-Step Risk Guardian Pipeline (`evaluateRiskAuthorizationPipeline`)**
   - Executes Steps 1–9 deterministically; any failed step transitions the grant request to `REJECTED`, records an immutable `RiskRejectionRecord` (`REJ-*`) with `failedStep` and failure reason, and blocks grant issuance.
4. **8-Decision Classification (`classifyRiskGuardianDecision8`)**
   - Maps gate outcomes into explicit Risk Guardian taxonomy: `APPROVE`, `APPROVE_WITH_RESTRICTIONS`, `WAIT`, `REJECT`, `RESTRICT`, `SUSPEND`, `HALT`, or `REASSESS`. Hard policy/kill-switch/daily-loss violations always force `HALT`, `REJECT`, or `SUSPEND`.
5. **Single-Use Cryptographic Grant Issuance & Execution Gate Consumption (`RiskGuardianSigner` -> `ExecutionGatewayVerifier`)**
   - Upon passing all required steps, mints `ShortLivedAuthorizationToken` (`AUTH-*`) with a 96-bit CSPRNG `nonce`, `ttlSec` clamped to `[5, 300]` seconds (default `30s`), and ECDSA P-256 SHA-256 signature over canonical fields `(authorizationId, nonce, actorId, symbol, side, quantity, price, expiresAtMs)`.
   - Execution Gate (`verifyAndConsumeAuthorizationToken`) enforces `grantState === 'GRANTED'`, `nowMs <= expiresAtMs`, single-use nonce consumption (`isNonceUsed` -> `onConsumeNonce`), parameter binding (`symbol`, `side`, `quantity` within `1e-6`), asymmetric signature verification, and transitions `GRANTED -> CONSUMED` atomically before OMS/broker dispatch.
   - Any Kill-Switch trigger (`revokeAuthorizationToken`) revokes all unconsumed `GRANTED` tokens immediately (`GRANTED -> REVOKED`).

---

## 2. Detailed Pre-Trade Validation Rules (Steps 1–9)

### Rule Group 1: Identity, RBAC & Strategy Enablement (`IDENTITY_AND_STRATEGY_PERMISSION`)
- **FR-RG-01.1**: Principal must hold explicit `ORDER_EXECUTE` permission (`actorHasExecutePermission === true`).
- **FR-RG-01.2**: Originating strategy must be active (`strategyEnabled !== false`); paused/retired or unapproved shadow strategies are rejected.

### Rule Group 2: Market Data Freshness & MCDE Bar Integrity (`MARKET_DATA_FRESHNESS`)
- **FR-RG-02.1**: ARATE feed snapshot must pass validity and freshness checks (`validAndFresh === true` and `noNewEntry === false`); stale quotes (`latencyMs > maxStaleMs`), sequence regressions, closed weekend sessions (`SESSION_CLOSED`), or price-collar breaches quarantine entry.
- **FR-RG-02.2**: When `mcdeEnvelope` is attached and `!isRiskReducingClose`, `mcdeEnvelope.dataIntegrityPassed` must be `true`; quarantined OHLCV bars (`INVALID_OHLCV`) reject new risk-increasing entries (`WAIT` / reject).

### Rule Group 3: Account & Free Margin Validation (`ACCOUNT_AND_BALANCE_VALIDATION`)
- **FR-RG-03.1**: Order `quantity` and reference `price` must be strictly positive finite numbers (`notionalUsd = quantity * price`).
- **FR-RG-03.2**: Initial margin requirement `marginReq = notionalUsd * 0.25` must not exceed `portfolioSnapshot.freeMarginUsd`, **unless** `isRiskReducingClose === true` (flattening/reducing releases margin and is permitted).

### Rule Group 4: Position Sizing, Exposure, Leverage, Concentration & Correlation Limits (`POSITION_AND_EXPOSURE_CHECK`)
- **FR-RG-04.1 (Single-Ticket Notional Cap)**: For risk-increasing orders, `notionalUsd <= limits.singleTicketLimitUsd` (default paper limit `$2,500,000`; configurable per policy within `[10,000, 25,000,000]`).
- **FR-RG-04.2 (Projected Gross Leverage)**: Computing signed delta `nextQty = existingPositionQty + (side === 'BUY' ? quantity : -quantity)`, projected gross notional `grossNotionalUsd - |existingPositionQty|*price + |nextQty|*price`, must satisfy `projectedLeverage = projectedGrossNotional / equity <= limits.maxGrossLeverage`.
- **FR-RG-04.3 (Single-Instrument Concentration)**: Projected single-symbol concentration `(|nextQty| * price / equity) * 100` must remain `<= limits.maxConcentrationPct`.
- **FR-RG-04.4 (Risk-Factor Cluster Cap)**: Maps each symbol to its canonical macro factor (`USD_FX_FACTOR`, `CRYPTO_BETA`, `EQUITY_TECH_GROWTH`, `REAL_YIELD_PRECIOUS_METALS`, `ENERGY_INFLATION_COMMODITIES`). When increasing exposure with `openPositions` evaluated, projected cluster share `(otherFactorGrossUsd + nextSymbolNotional) / equity * 100` must remain `<= maxFactorClusterPct` (default `max(55%, maxConcentrationPct)` or stricter policy cap e.g. `40%` matching `ATLAS-CEI` overweight trigger).
- **FR-RG-04.5 (Pairwise Stress-Regime Correlation Overlap)**: For each peer open position on the same directional risk vector, evaluates stressed cross-asset correlation (`classifyRiskFactorAndStressCorrelation`: e.g., BTC×ETH stress `0.94`, Crypto×Tech stress `0.81`, EUR×Gold stress `0.84`). Rejects marginal additions where effective stress correlation `>= maxPairwiseStressCorrelation` (default `0.72`) **and** combined pair exposure `(|peer.marketValueUsd| + nextSymbolNotional) / equity * 100 > maxCorrelatedPairExposurePct`.
- **FR-RG-04.6 (Risk-Reducing Exception)**: Orders with `isRiskReducingClose === true` and finite positive qty/price bypass caps in FR-RG-04.1..04.5 so operators/strategies can always de-risk.

### Rule Group 5: Position Size, Stop Geometry, ATR Floor & Fractional Kelly Risk Cap (`POSITION_SIZE_AND_STOP_VALIDATION`)
- **FR-RG-05.1 (Directional & Collar Stop Geometry)**: If a stop price `stopPx` is supplied (via ticket or candidate):
  - `stopPx` must be finite and `> 0`.
  - Direction must match side (`BUY` -> `stopPx < price`; `SELL` -> `stopPx > price`).
  - Stop distance `|price - stopPx| / price` must lie within `[0.0005, 0.25]` (`5 bps` to `25%`).
- **FR-RG-05.2 (MCDE ATR Floor & Exhaustion / Sweep Trap Veto)**: When `mcdeEnvelope` is present and `!isRiskReducingClose`:
  - Reject if `mcde.exhaustionVetoActive === true`.
  - Reject if opposing sweep trap (`mcde.sweepTrapScore >= 0.70` and `BEARISH_UPPER_SWEEP` on `BUY` or `BULLISH_LOWER_SWEEP` on `SELL`).
  - Reject if `|price - stopPx| < mcde.minAtrStopDistance` (default `1.2 * ATR14`).
- **FR-RG-05.3 (Per-Trade Equity Risk & 0.25x Fractional Kelly Ceiling)**:
  - Stop-defined trade risk `stopRiskPct = (|price - stopPx| * quantity / equity) * 100`.
  - Reject if `maxRiskPerTradePct` is configured (policy range `0.5% - 1.5%` equity per trade) and `stopRiskPct > maxRiskPerTradePct`.
  - When calibrated win probability & payoff `R` are provided, `computeFractionalKelly` (`γ = 0.25`, clamped `[0.5%, 1.5%]`) must have positive mathematical edge (`rawKelly > 0`) and `stopRiskPct <= authorizedRiskFraction * 100`.

### Rule Group 6: Daily Loss, VaR99 & Max Drawdown Triggers (`DAILY_LOSS_AND_DRAWDOWN_LIMITS`)
- **FR-RG-06.1 (Kill-Switch Lock)**: Must have `killSwitchActive === false` (rejects with `HALT` if triggered).
- **FR-RG-06.2 (Daily Realized/Unrealized Loss Breach)**: `portfolioSnapshot.dailyLossBreached` (triggered against `limits.dailyLossLimitUsd`) must be `false`.
- **FR-RG-06.3 (VaR99 Portfolio Bound)**: `portfolioSnapshot.var99Usd` and `limits.var99LimitUsd` must be finite positive with `var99Usd <= limits.var99LimitUsd * 1.15`.
- **FR-RG-06.4 (Peak-to-Trough & Intraday Max Drawdown Trigger)**: Computes `observedDrawdownPct = max(currentDrawdownPct, portfolioSnapshot.dailyDrawdownPct)`. For non-closing entries, breaching `observedDrawdownPct >= maxDrawdownPct` (default runtime halt ceiling `4.5%`, aligned with ATLAS-CEI Survival Monitor FSM `CAPITAL_PROTECTION` at `3.0%` and `EMERGENCY` halt at `4.5%`) blocks all new risk-increasing entries while leaving exits unlocked.

### Rule Group 7: Fees, Slippage, Net Edge & Friction Cost Ratio (`FEES_AND_SLIPPAGE_CHECK`)
- **FR-RG-07.1 (Positive Net Edge / Drag Bound)**: If `expectedNetEdgeBps` is known, require `expectedNetEdgeBps > 0`; otherwise `(estimatedFeeBps + estimatedSlippageBps) <= 45 bps`.
- **FR-RG-07.2 (Cost-Ratio Formula `evaluateFrictionGate`)**: Compute `frictionUsd = max(0, spreadUsd + slippageUsd + commissionUsd - max(0, expectedCarryUsd))` and `cR = frictionUsd / (|price - stopPx| * quantity)`. Require `cR <= 0.10`.
- **FR-RG-07.3 (Sub-Hourly Live Prohibition)**: Sub-hourly timeframes `{1M, 5M, 15M, 30M}` (and `3M`) are unconditionally rejected whenever `executionMode === 'LIVE'`.

### Rule Group 8: Venue Health, Order Filters & Environment Isolation (`EXCHANGE_HEALTH_AND_ORDER_FILTERS`)
- **FR-RG-08.1 (Broker Health & Uncertain Symbol Freeze)**: Assigned `brokerAdapter` (if present) must satisfy `enabled === true`, `sessionStatus === 'CONNECTED'`, and target `symbol` not in `uncertainSymbols`.
- **FR-RG-08.2 (Minimum Notional & Capability Registry)**: Require `notionalUsd >= $10` (`MIN_NOTIONAL`) and `validateConnectorOrderCapability(...)` approval for asset class, order type, and `postOnly` rules.
- **FR-RG-08.3 (Environment Separation Hard Lock)**: Any order targeting `LIVE_PRODUCTION` or `executionMode === 'LIVE'` is unconditionally rejected (`LIVE_ENVIRONMENT_LOCKED`) unless server env `ATLAS_LIVE_TRADING_ENABLED === "true"`.

### Rule Group 9: RG-04 Fundamental Event-Risk Window Gate (`EVENT_RISK_WINDOW_CHECK`)
- **FR-RG-09.1 (Scheduled Blackout Windows)**: Evaluates active `FundamentalEventRiskWindowV1` entries (including macro events in `atlasRuntime`). During an active blackout phase (`blockNewRiskIncreasingEntries === true`), non-closing entries are rejected (`BLOCK_NEW_ENTRY`).
- **FR-RG-09.2 (Pre/Post Event Notional Throttle)**: During pre/post-event caution windows (`0 < maxNotionalScalar < 1`), new entries exceeding `singleTicketLimitUsd * maxNotionalScalar` are rejected.
- **FR-RG-09.3 (Exits Always Open)**: `isRiskReducingClose === true` passes cleanly across all event phases so open risk can be unwound safely.
