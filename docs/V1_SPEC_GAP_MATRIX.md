# ATLAS Master Specification V1 — Codebase Audit & Gap Matrix

- **Authoritative Reference**: `ATLAS_Master_Specification_V1___Complete_Executable_Blueprint_80470719.pdf` (Pages 1–36)
- **Governance Baseline**: Mutyabule Faishari (`fayshar0092@gmail.com`), Sole Governor, Proprietary Personal Capital Only · EAT (`UTC+3`, Zero DST) · Default `ATLAS_LIVE_TRADING_ENABLED="false"` (`L0` Shadow/Paper)
- **Firestore Target Database ID**: `ai-studio-atlascommandcent-4b7010dd-b1f6-465f-b956-e3a43e7a33fc`
- **Audit & Implementation Status**: Phases 1–3 implemented within existing TypeScript/Node workspace; live money lock preserved (`ATLAS_LIVE_TRADING_ENABLED="false"`).

---

## 1. Current Verification Results (Observed After Phase 3)

| Check / Command | Outcome | Observed Evidence |
| --- | --- | --- |
| `npm run lint:domain` (`tsx scripts/check_domain_purity.ts`) | **PASS** (exit 0) | `DOMAIN PURITY GATE PASSED: Zero I/O, framework, or env violations in src/domain/.` |
| `npm run lint:rules` (`eslint firestore.rules`) | **PASS** (exit 0) | Validated all 11 `Atlas/` Firestore rules & RBAC predicates. |
| `npm test` (`vitest run`) | **PASS** (exit 0) | **26 test files, 151 tests passed** (includes `phase1ExitGate.test.ts`, `phase1Security.test.ts`, `phase2QuantCiee.test.ts`, `phase2GovernanceApi.test.ts`, `phase3Readiness.test.ts`, `phase3ProductionHardening.test.ts`). |
| `.venv/bin/pytest -c backend/pytest.ini backend/tests -v` | **UNVERIFIED / UNAVAILABLE** | `.venv/bin/pytest: No such file or directory`. Python virtualenv is not provisioned in this container. |

> **Note**: Sections 3.1–3.7 below preserve the initial Phase 0 forensic gap findings for historical traceability; all Priority 1–3 items listed in Section 3 have now been implemented in TypeScript across `src/domain/`, `src/lib/`, `src/server/`, `src/components/`, and `firestore.rules`.

## 2. Classification Legend

- **IMPLEMENTED**: Matches V1 Spec contract & mathematical/security invariants and has direct verification.
- **PARTIAL**: Concept exists in code, but omits required V1 fields, math, thresholds, FSM states, or gates.
- **MOCKED**: Uses synthetic/seeded PRNG or placeholder lists where real deterministic/empirical logic is required.
- **MISSING**: Not present in the codebase.
- **UNSAFE**: Weak cryptography, missing fail-closed invariant, or unsafe operational/regulatory behavior under V1 ACSA (`SEC-001..SEC-020`) & Uganda Protocol.
- **UNVERIFIED**: Present on disk (e.g., Python sidecar), but runtime/tests could not be executed in the current environment.

---

## 3. Master Gap Matrix (Spec Sections 02–13)

### 3.1 Architecture & Layer Purity (Spec Sec 02, Phase 1 #1)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| Zero I/O / zero framework imports in Pure Domain (`src/domain/`) | **PARTIAL / VIOLATION** | `src/domain/brokerIntegration.ts:739–813` (`verifyBrokerAdapterConnection` line 777) calls `fetch(endpointUrl)` directly. | Move live HTTP probe execution to `src/lib/` or `src/server/services/`, leaving `verifyBrokerConnectionState` pure in `src/domain/`. |
| Automated AST/ESLint domain-purity boundary gate | **MISSING** | `eslint.config.mjs` only lints `firestore.rules`; no `no-restricted-imports` / `no-restricted-globals` check guards `src/domain/`. | Add ESLint boundary rules + CI check forbidding `fetch`, `fs`, `http`, `express`, `firebase`, `ws`, `process.env` in `src/domain/`. |
| 4-Layer + 7-Plane + 14-Bounded-Context separation | **PARTIAL** | Modular `src/domain/`, `src/server/`, `src/lib/`, `src/components/` structure exists; some domain & runtime state overlap in `src/server/state/atlasRuntime.ts`. | Keep existing directory structure; enforce domain purity and extract dedicated domain/service modules per Spec plane. |

---

### 3.2 Quantitative Analytics, Empirical Viability & Friction Gate (Spec Sec 03, Phase 1 #7, Phase 2A/2D/2F)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| GARCH(1,1) conditional volatility + effective scale `σ_eff` | **MISSING** | `src/domain/quantAnalytics.ts` computes annualized realized vol (`computeAnnualizedRealizedVolPct`), lacking GARCH(1,1) `(ω, α, β)` recursion & `σ_eff`. | Implement deterministic GARCH(1,1) & `σ_eff` estimator in `src/domain/quantAnalytics.ts`. |
| Ornstein-Uhlenbeck `OU` exact half-life `ln(2)/θ` + strict warmup `null` | **PARTIAL** | `src/domain/quantAnalytics.ts` (`estimateOuHalfLifeBars`) returns hardcoded fallback numbers (`16`, `18.0`, `50`, `0.5`) on short series instead of `null`/warmup flags. | Replace silent fallbacks with explicit `null` + `warmupInsufficient: true` guards and exact `ln(2)/θ` calibration. |
| Kaufman Efficiency Ratio (ER), velocity Z-score, Variance-Ratio / R/S Hurst | **PARTIAL** | `src/domain/quantAnalytics.ts` (`estimateHurstProxy`) uses a sign-flip heuristic rather than R/S or Lo-MacKinlay variance ratio; Kaufman ER & velocity Z missing. | Add causal Kaufman ER, velocity Z-score, and proper variance-ratio/R/S Hurst estimator. |
| Causal Pivot Confirmation (`i + R <= LastClosedBarIndex`) | **MISSING** | `src/domain/arateEngine.ts` uses basic rolling swings/FVG/OB/sweep proxies without explicit causal confirmation lag `i + R <= LastClosedBarIndex`. | Add strict causal pivot detector with lookahead unit tests. |
| Friction Gate `cR = (2 * fee + slippage + spread) / R <= 0.10` + sub-hourly block | **MISSING** | `src/domain/riskAuthorization.ts:253–273` only checks flat `<= 45 bps` or `expectedNetEdgeBps > 0`. No `cR <= 0.10` cap or sub-hourly rejection. | Implement `evaluateFrictionGate` enforcing `cR <= 0.10` and blocking sub-hourly/negative-after-cost expectancy. |
| Markout `Markout_tau` & Almgren-Chriss market impact | **MISSING** | Only L2 walk-the-book slippage exists in `src/domain/paperTradingEngine.ts`. | Add post-fill `Markout_tau` tracker and `AC` impact model in `src/domain/quantAnalytics.ts`. |
| Statistical Validation: DSR >= 0.95 (unannualized per-bar Sharpe), CSCV PBO, Brier, Log-Loss, ECE <= 0.05, Platt + PAVA, PSI | **MOCKED / PARTIAL** | `backend/app/intelligence_engine.py:242–279` (`_synthetic_validation_samples`, `run_statistical_validation`) and `src/domain/tradingIntelligence.ts` (`computeStatisticalValidationTS`) manufacture synthetic returns when `n < 20` and pass at `deflated_sharpe >= 0.4`. `src/domain/strategyBacktester.ts:449–463` falls back to `SYNTHETIC_RANDOM_SERIES` Brownian PRNG (`mulberry32`). | Remove synthetic fallback from validation/backtest gates (`FAIL_INSUFFICIENT_SAMPLE`); enforce `DSR >= 0.95`, CSCV PBO, Brier, Log-Loss, `ECE <= 0.05`, Platt/PAVA calibration, and `PSI` (`<0.10` / `0.10–0.25` / `>0.25`). |
| Ledoit-Wolf shrinkage covariance, Fractional Kelly `<= 0.25x` (0.5–1.5% cap), Vol-Targeting, CVaR budget | **MISSING** | `src/domain/paperTradingEngine.ts` uses static risk limits (`singleTicketLimitUsd`, `maxGrossLeverage`, `var99LimitUsd`). | Implement Ledoit-Wolf shrinkage, `0.25x` Kelly cap (`0.5%–1.5%` risk/trade), vol-targeting scalar, and CVaR sizing module. |

---

### 3.3 CIEE 15 Families, 5 Detectors, 5-State OB FSM & ARATE (Spec Sec 04, Phase 2A–2B)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| 15 Canonical CIEE Families (`CIEE.F01`..`CIEE.F15`) | **PARTIAL** | `src/domain/adaptiveIntelligence.ts:176–247` (`evaluateConceptRegistry`) defines only 6 hardcoded concepts. | Implement `CIEE.F01`..`CIEE.F15` registry & evaluator modules in `src/domain/ciee/`. |
| 9-State CIEE Governance Lifecycle | **PARTIAL** | `src/domain/adaptiveIntelligence.ts:9` uses 4-stage `ConceptLifecycleStage` (`DISCOVERED \| FORMALIZED \| VALIDATED \| ADAPTIVE`). | Upgrade to Spec 9-state FSM (`DRAFT_SPEC -> IN_SAMPLE_CALIBRATED -> OOS_VALIDATED -> STRESS_VERIFIED -> SHADOW_ACTIVE -> CANARY_LIVE -> PRODUCTION_ACTIVE \| DEGRADED_WARN \| SUSPENDED_DRIFTED`). |
| 5 Priority Detectors (`ciee.liquidity_sweep_fvg`, `ciee.sweep_reclaim`, `ciee.breakout_reversal_measured_move`, `ciee.order_block_displacement`, `strat.cross_asset_tsmom_vrp`) | **MISSING** | Basic FVG/OB/Sweep boolean proxies live in `src/domain/arateEngine.ts`; no dedicated structured detector outputs or TSMOM/VRP strategy. | Build all 5 causal detectors producing standardized candidate signals with `inputHash` and exact bar anchors. |
| 5-State Order Block / Breaker FSM | **MISSING** | Not implemented (`FRESH_UNMITIGATED -> PARTIALLY_MITIGATED -> BREAKER_HYPOTHESIS -> BREAKER_CONVERTED -> EXHAUSTED_INVALIDATED` with body/wick rules & SHA-256 `inputHash`). | Implement pure deterministic 5-state OB/Breaker FSM with transition & property tests. |
| `CIEEDossier`, Correlation De-Duplication & Tiered HTF Bias Matrix | **MISSING** | `src/server/services/intelligenceDossierService.ts` builds Phase 0 fundamental/technical dossiers without Spec `CIEEDossier`, `SELECTED_CONFLUENT / SUPPRESSED_CONFLICT / SELECTED_CONFLICT_OVERRIDE` dedup, or Tiered HTF Bias Matrix. | Implement `CIEEDossier` assembler, correlation cluster deduplication, and Tiered HTF Bias Matrix. |
| Regime HMM Posteriors `π_m,t` (`V1_LOW_VOL / V2_NORMAL_VOL / V3_SHOCK_VOL`), ARATE & `computeArateSizing` | **PARTIAL** | `src/domain/arateEngine.ts` computes discrete `MarketStateSnapshot` regime labels; lacks soft posteriors `π_m,t` and `computeArateSizing` integration. | Add 3-state HMM filter posteriors `π_m,t` and `computeArateSizing` coupled to Risk Guardian gates `G1–G5`. |

---

### 3.4 Decision Lifecycle, TradeIntent, Utility Arbitration & Uganda Protocol (Spec Sec 05, Phase 2C–2E)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| 11-Step Decision Lifecycle (`BUY / SELL / WAIT / NO-TRADE`) & 4-Way Utility Arbitration (`Λ_unc`) | **PARTIAL** | `src/domain/adaptiveIntelligence.ts` arbitrates 3 stances (`BULLISH / BEARISH / NEUTRAL`) without 4-way utility `U(a)` / uncertainty penalty `Λ_unc` or formal 11-step trace. | Implement explicit 11-step pipeline producing `TradeIntent` (`BUY \| SELL \| WAIT \| NO-TRADE`) with `U(a)` & `Λ_unc` ledger. |
| Forward Excursion Labeler (`realizedR`, `mfeR`, `maeR`) | **MISSING** | `src/domain/strategyBacktester.ts` tracks aggregate equity PnL/Sharpe; no per-signal forward excursion labeling (`realizedR`, `mfeR`, `maeR`). | Implement non-leaky forward excursion labeler for replay/research calibration. |
| Uganda EAT (UTC+3) Operational Window (15:00–20:00 EAT overlap) & Triple-Swap Wednesday Guard | **MISSING** | No EAT session scheduler or Wednesday triple-swap guard exists (`src/domain/marketInfrastructure.ts` has basic session checks). | Build Global Market Operations & Session (`GMOS`) calendar engine anchored to EAT (`UTC+3`, zero DST) + Wednesday swap guard. |
| Uganda Regulatory & Rail Alignment | **UNSAFE / PARTIAL** | `src/lib/brokerConfigUtility.ts:171–262` highlights P2P UGX MTN/Airtel Mobile Money crypto rails (`BINANCE`, `BYBIT`, `OKX`) and offshore CFD brokers (`DERIV`, `METAAPI_MT5` Exness/HFM). Spec Sec 5.2 warns against crypto-to-mobile-money off-ramps (2023 High Court + FIA VASP mandate) and mandates CME MES via IBKR primary / proprietary capital only. | Re-rank IBKR (CME MES / Equities) as primary; gate P2P/CFD rails behind explicit compliance/capability warnings & disabled-by-default flags. |
| URA Tax & Fee/Swap Ledger Export (CSV / PDF) | **MISSING** | Only raw JSON fill logs exist in `paperTradingEngine.ts`. | Add Uganda Revenue Authority (URA) tax/fee/swap ledger accumulator with CSV & PDF export endpoints + UI controls. |

---

### 3.5 Security (`ACSA SEC-001..SEC-020`) & Deterministic FSMs (Spec Sec 08, Phase 1 #3–#5, #8–#12)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| **Risk Grant Cryptographic Signature** (`ECDSA P-256/P-384` asymmetric sign-only / verify-only) | **UNSAFE** | `src/domain/riskAuthorization.ts:110–121` (`computeAuthSignature`) computes `auth_${sha256Hex(canonical).slice(0, 32)}` with **NO secret or asymmetric key** — forgeable by anyone knowing canonical format! | Replace with server-side **ECDSA P-256** signing key (Risk Guardian sign-only) and public key verify-only in Execution Gateway (`node:crypto`). |
| **96-bit CSPRNG Nonce Registry** + replay rejection + Risk Grant 7-state FSM | **PARTIAL** | `src/domain/riskAuthorization.ts` tracks `consumed` boolean on in-memory token map; lacks 96-bit CSPRNG nonce uniqueness store (`uq_risk_authorizations_nonce`) and states `REQUESTED -> REJECTED \| GRANTED -> CONSUMED \| EXPIRED \| REVOKED -> RECONCILIATION_REQUIRED -> CLOSED`. | Implement full 7-state Risk Grant FSM + durable 96-bit CSPRNG nonce replay store. |
| **AES-256-GCM Envelope Encryption (KEK/DEK + AAD)** | **MISSING** | Broker credentials read directly from `process.env` (`brokerConfigManager`) without encrypted envelope vault + AAD binding (`orgId/providerId/keyVersion`). | Implement KEK/DEK AES-256-GCM envelope service for secrets/credentials at rest. |
| **12-State Execution Order Lifecycle FSM** | **PARTIAL** | `src/lib/atlasPersistence.ts:175–180` & `firebase-blueprint.json:103–105` only model 6 states (`NEW \| ROUTING \| PARTIALLY_FILLED \| FILLED \| CANCELED \| REJECTED`). Missing `UNKNOWN` state halt (`ZERO` blind retries) and `RECONCILIATION_REQUIRED`. | Implement Spec 12-state Order FSM with strict transition table, `UNKNOWN` order-creation halt, and property-based tests. |
| **3-State Kill-Switch FSM** (`ARMED -> TRIGGERED -> RECOVERY_REQUIRED`) | **UNSAFE / PARTIAL** | `src/server/routes/riskAndPaper.routes.ts:78–176`: `TRIGGER` sets boolean `killSwitchActive = true` and wipes `runtime.paperTradingState.workingOrders = []` (violating "never blindly cancel/flatten live state on trigger"), does NOT revoke unused issued risk grants in `issuedAuthorizationsMap`, and `RESET` lacks step-up MFA. | Implement 3-state Kill-Switch FSM (`ARMED`, `TRIGGERED`, `RECOVERY_REQUIRED`): halt new entries, revoke active authorizations immediately, preserve/reconcile open orders & positions, require step-up MFA + reconciliation sign-off to recover. |
| **Identity, 7-Role RBAC, Multi-Org & Step-Up MFA** | **PARTIAL** | `src/lib/serverAuth.ts` enforces scrypt, JWT+JTI revocation, TOTP MFA, brute-force locks, and Firebase RS256 verify (`IMPLEMENTED` strength). Gap: `src/domain/authSecurity.ts:3` only has 4 roles (`OWNER`, `TRADER`, `RISK_OFFICER`, `QUANT_ANALYST`) instead of Spec's 7 roles (`OWNER`, `MASTER_ADMIN`, `ADMIN`, `TRADER`, `RESEARCHER`, `VIEWER`, `SYSTEM_AGENT`), lacks `orgId` tenant scoping and separation-of-duties enforcement. | Expand RBAC to 7 Spec roles + `orgId` tenant context + separation-of-duties (`creator !== approver`) + generalized step-up MFA middleware. |

---

### 3.6 Market Data, Persistence, Backend Services & API Envelopes (Spec Sec 06–07, Phase 1 #6, #13–#15)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| **Dual-Timestamp Separation (`observedAt` vs `receivedAt`) & Closed-Bar Filter** | **PARTIAL** | `src/domain/marketInfrastructure.ts:190–269` uses single `now_iso`/`timestamp_exchange_us`; lacks explicit `barStartEpochMs + timeframeDurationMs <= nowEpochMs` closed-bar filter and `--mode REPLAY` deterministic CSV runner. `marketLoopWorker.ts:50–59` injects `SIMULATED_RANDOM_WALK` ticks when idle. | Enforce dual timestamps, strict closed-bar guard, `REPLAY` CLI runner, and isolate synthetic ticks strictly from verified live telemetry. |
| **PostgreSQL Append-Only Lineage Tables** (`market_bars`, `decision_dossiers`, `trade_decisions`, `risk_authorizations`, `execution_orders`, `execution_fills`, `outbox_events`, `audit_log_chain`) | **UNVERIFIED / PARTIAL** | `backend/alembic/versions/0001_initial_atlas_schema.py` & `0002_trading_intelligence_pillars.py` define initial PG tables + Alembic migrations, but active TS control plane (`src/lib/durableServerStore.ts`) writes JSON to `.atlas-data/atlas-state.json` and `.venv` is missing (`backend` unverified). | Bridge Node TS control plane + Python quant/PG engine over verified persistent storage (keep `.atlas-data` only as fallback/dev when PG unavailable, or wire `pg`/FastAPI cleanly with Alembic verified). |
| **11 `Atlas/` Firestore Namespaces & Security Rules** | **MISSING / PARTIAL** | `firestore.rules` & `firebase-blueprint.json` only define `/users/{userId}/*` (4 subcollections). Spec Sec 6.3 defines 11 `Atlas/` namespaces (`Atlas/organizations`, `users`, `configs`, `strategies`, `signals`, `executions`, `positions`, `riskEvents`, `telemetry`, `auditLogs`, `deployments`). | Design & validate `firebase-blueprint.json` + `firestore.rules` for Spec's `Atlas/` collections & outbox sync rules (following `firebase-integration-rpc` skill). |
| **Outbox Relay Worker** | **PARTIAL** | `src/server/workers/outboxRelayWorker.ts` publishes to WS with 3-attempt dead-lettering; lacks lease recovery, exponential backoff jitter, and Firestore namespace projection. | Harden outbox relay with exponential backoff, lease timeout recovery, and Firestore sync adapter. |
| **12 Backend Services under `/api/v1` & Uniform Envelope `{ data, meta, error }`** | **PARTIAL** | Routes live under `/api/*` (`src/server/routes/*.routes.ts`) returning `{ success, ... }`. Spec mandates `/api/v1/*` with `{ data, meta: { requestId, asof, schemaVersion }, error }` while maintaining backwards compatibility or clean migration. | Add `/api/v1/*` response envelope middleware & route mounts covering all 12 services without breaking existing UI endpoints mid-flight. |
| **WebSocket Security (Ticket Auth, Heartbeat, Stale-Drop)** | **PARTIAL** | `src/server/websocket/marketStreamServer.ts` supports private/public channel auth; needs explicit short-lived WS ticket handshake, ping/pong heartbeat timeout, and stale sequence drop metrics. | Upgrade WS server with one-time WS ticket, strict heartbeat reaper, and sequence gap alerts. |

---

### 3.7 Master Administration System (`MAS`), Strategy Monitoring System (`SMS`) & UI Command Centre (Spec Sec 09, 12, 13)

| Requirement | Status | Existing Codebase Location & Finding | Target Remediation |
| --- | --- | --- | --- |
| **MAS (10 Modules + Dual-Control Separation of Duties)** | **MISSING** | `src/components/SystemAdmin.tsx` provides Phase 0 user/audit views only. Spec Sec 12 defines 10 MAS modules (Identity/Access, Policy/Guardrails, Autonomy Level Controller, Config/Feature Flags, Strategy Registry Governance, Broker/Venue Controls, Kill-Switch & Recovery Console, Audit/Forensics, Incident/Override Workflow, Compliance/Tax Oversight) + maker-checker approval workflows. | Create `src/domain/masGovernance.ts`, MAS backend routes under `/api/v1/mas/*`, and Upgrade `SystemAdmin.tsx` / MAS Console UI. |
| **SMS (5 Layers, 9 Monitoring Dimensions, 5 Health Dimensions, 7 Drift Types, Lifecycle != Health)** | **PARTIAL / MISSING** | `src/domain/tradingIntelligence.ts` & `src/components/TradingIntelligencePillarsPanel.tsx` cover Phase 0 5-pillar view. Spec Sec 13 requires explicit separation between **Strategy Lifecycle** (`DRAFT..RETIRED`) and **Operational Health** (`HEALTHY \| DEGRADED \| WATCH \| CRITICAL \| QUARANTINED`), all 7 drift detectors (`Data`, `Feature/PSI`, `Calibration/ECE`, `Slippage`, `Regime`, `Correlation`, `Latency`), and 9 monitoring dimensions. | Create `src/domain/smsMonitor.ts`, backend telemetry aggregators, and `StrategyMonitoringView` UI panel. |
| **Frontend Command Centre, L0–L5 Progressive Autonomy, Master Chart Registry** | **PARTIAL** | `src/App.tsx` + 20 components in `src/components/` cover Market Observatory, ARATE, Execution Desk, Risk Desk, Strategy Lab, AI Centre, Brokers, Topology, Codebase view. Missing formal **L0–L5 Autonomy Banner/Gate**, **Master Chart Registry** (standardized telemetry charts), **CIEE Dossier Inspector**, **URA Tax Ledger Tab**, **MAS Console**, and **SMS Dashboard**. | Incrementally evolve existing React components and add focused new components under `src/components/` without rewriting the app shell. |

---

## 4. Immediate Pre-Coding Environmental Prerequisites

1. **Do not modify existing code yet** — confirm this Gap Matrix and the accompanying `/docs/V1_STEP_BY_STEP_EXECUTION_PLAN.md` with the Governor first.
2. **Python Test Environment (`.venv`)**: `package.json` scripts `infra:test`, `db:migrate`, and `fastapi:dev` point to `.venv/bin/python` / `.venv/bin/pytest`, which is currently absent in the container. If FastAPI/Alembic verification is needed alongside the Node/TypeScript runtime, `.venv` must be bootstrapped via `scripts/ensure_infra.sh` or local Python venv setup before running `npm run infra:test`.
