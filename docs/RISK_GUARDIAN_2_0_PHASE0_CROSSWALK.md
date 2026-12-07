# ATLAS Risk Guardian 2.0 — Phase 0 Verified Crosswalk & Architecture Specification

- **Specification Reference**: `ATLAS Risk Guardian 2.0 — Phase 0 Specification` (Sections A–T)
- **Posture**: `RESEARCH & SHADOW / PAPER ONLY` · `ATLAS_LIVE_TRADING_ENABLED="false"`
- **Default Calendar Display TZ**: `Africa/Kampala (UTC+3, zero DST)` · **Canonical Storage TZ**: `UTC`
- **Audit Scope Note**: The uploaded Phase 0 PDF was authored offline (marking existing files `INACCESSIBLE` / `UNVERIFIED`). This crosswalk reconciles every section against the **verified live repository** in `/app/applet` as of post-Phase-2A remediation, while honoring Section T Owner Sign-Off gates before any risk parameter, kill-switch, or cryptographic key-management mutations.

---

## 1. Verified Repository Structure & Risk Guardian Forensic Inventory (Sections B–C)

| Risk Control / Infrastructure Area | Verified Codebase Location & Key Symbols | Verification Status | Current Behavior & Action for RG 2.0 |
| :--- | :--- | :--- | :--- |
| **8-Step Pre-Trade Gate & 7-State Risk Grant FSM** | `src/domain/riskAuthorization.ts` (`evaluateRiskAuthorizationPipeline`, `verifyAndConsumeAuthorizationToken`, `evaluateFrictionGate`, `transitionRiskGrantState`, `revokeAuthorizationToken`) | **VERIFIED** | Pure zero-I/O pipeline checking Identity, Data Freshness, Margin, Exposure/Leverage, Stop Geometry, Daily Loss/Drawdown, Friction (`cR <= 0.10`), and Exchange/Env Lock (`LIVE_PRODUCTION` blocked unless `ATLAS_LIVE_TRADING_ENABLED==="true"`). Refactor cleanly into `RG-08` + `RG-10`. |
| **Asymmetric Cryptography & 96-Bit Replay Nonces** | `src/lib/riskSigningAuthority.ts` (`RiskGuardianSigner`, `ExecutionGatewayVerifier`, `generateCsprngNonce96`), `src/lib/cryptoEnvelope.ts` | **VERIFIED** | Risk Guardian signs grants with ECDSA P-256 (`SHA256`); Execution Gateway holds verify-only public key ring with `PAPER_RESEARCH` vs. `LIVE_PRODUCTION` isolation, key rotation/revocation, and consumed-nonce Set. Move consumed-nonce store to Redis/PG in Master Phase 3. |
| **3-State Kill Switch FSM** | `src/domain/killSwitchFsm.ts` (`createInitialKillSwitchSnapshot`, `triggerKillSwitchFsm`, `beginKillSwitchRecoveryFsm`, `completeKillSwitchRecoveryFsm`), `src/server/routes/riskAndPaper.routes.ts` (`POST /api/risk/kill-switch`) | **VERIFIED** | Enforces `ARMED -> TRIGGERED -> RECOVERY_REQUIRED -> ARMED`. Preserves working orders without blind cancel, revokes unused active Risk Grants, requires step-up MFA + zero open drift + zero uncertain symbols to re-arm. |
| **Order Payload & Hard Safety Invariants** | `src/domain/riskInvariants.ts` (`validateOrderRequestPayload`, `evaluateSafetyGate`, `normalizeMarketTick`), `src/domain/orderLifecycleFsm.ts` (12-state Order FSM) | **VERIFIED** | Enforces strict bounds, finite positive checks, single-ticket & leverage caps, and `UNKNOWN` timeout freeze (zero blind retries). |
| **Capital & Exposure Intelligence (ATLAS-CEI)** | `src/domain/atlasCeiIntelligence.ts` (`evaluateAtlasCeiSnapshot`), `src/domain/portfolioSizing.ts` (Ledoit-Wolf, `0.25x` Kelly, CVaR budget) | **VERIFIED** | Models 5 capital buckets, 5 risk factors, stop-defined risk vs. notional allocation, correlation pair warnings, and 5-state Survival Monitor (`NORMAL..EMERGENCY`). Never bypasses Risk Guardian. |
| **Canonical Division Facade** | `ATLAS/divisions/risk_guardian/index.ts`, `ATLAS/governance/{emergency_controls,risk_policies,approvals,audit,permissions}/` | **VERIFIED** | Exposes clean division boundary confirming orchestrator and strategy divisions cannot mint grants. |
| **Risk Desk UI & Pillars Panel** | `src/components/RiskDesk.tsx`, `src/components/RiskGuardianPillarsPanel.tsx`, `src/components/HourlyPnLD3Chart.tsx`, `src/components/CapitalExposureWorkspace.tsx` | **VERIFIED (UI ONLY)** | UI surfaces Kill Switch, VaR/Leverage gauges, D3 hourly P&L chart, authorization/rejection logs, and stress drills; backend enforces all gates independently. |

---

## 2. Twelve ATLAS Intelligence Domains & Provenance Envelope (Sections D–E)

| # | ATLAS Intelligence Domain | Verified Source Modules | Feed to Risk Guardian 2.0 | Trustworthiness & Provenance Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Market Data Infrastructure** | `marketInfrastructure.ts`, `marketEngineService.ts`, `marketDataConnectors.ts` | Quotes/bars, spread, latency, `feedSource`, `sessionClosed`, sequence monotonicity | **VERIFIED (Hybrid Live/Sim)**: Explicit `LIVE_PUBLIC_API`, `SIMULATED_RANDOM_WALK`, and `SESSION_CLOSED` tags enforced. |
| 2 | **Market Intelligence** | `marketInfraState`, `gmosCalendar.ts`, `soiEngine.ts` | Session open/overlap/weekend flags, EAT schedules, Wednesday triple-swap guard | **VERIFIED** |
| 3 | **Analytical Core** | `arateEngine.ts`, `smcStructureEngine.ts`, `alaiIntelligence.ts`, `ibfiIntelligence.ts` | Regime labels, volatility (GARCH/ATR), causal swings, liquidity auctions | **VERIFIED** |
| 4 | **Predictive Intelligence** | `quantAnalytics.ts`, `tradingIntelligence.ts`, `mccTelemetry.ts` (`evaluateCalibrationGate`) | Forecasts, calibrated posteriors (`null` when `N < 30` or `ECE > 0.05`), entropy, PSI | **VERIFIED (Fail-Closed on N=0)** |
| 5 | **Strategy Engine** | `strategyOrchestrator.ts`, `ciee/*`, `dualLaneStrategies.ts`, `liquiditySweepPocStrategies.ts` | Trade candidates (`isApprovedOrder: false`), strategy ID, SL/TP geometry, `expectedNetEdge` | **VERIFIED** |
| 6 | **Portfolio Intelligence** | `paperTradingEngine.ts`, `atlasCeiIntelligence.ts`, `portfolioSizing.ts` | Equity, realized/unrealized P&L, margin, leverage, factor/cluster exposure | **VERIFIED** |
| 7 | **Execution Intelligence** | `orderLifecycleFsm.ts`, `brokerIntegration.ts`, `brokerExecutionAdapters.ts` | Order states (`UNKNOWN` freeze), fills, slippage, fees, drop-copy drift | **VERIFIED (Paper/Sandbox)** |
| 8 | **Economic Calendar & News Feeds** | `mccTelemetry.ts` (`evaluateMacroCalendarAndShockGuard`), `atlasRuntime.ts` (`configuredMacroEvents`) | Scheduled event blackout status + spread/vol shock guard | **PARTIAL (`RG-04` Gap)**: Manual `configuredMacroEvents` only; lacks 11-category schema, unscheduled news, and Monthly/7–90d calendar. |
| 9 | **Research & Validation** | `strategyBacktester.ts`, `forensicBacktester.ts`, `qrlResearchEngine.ts` | Walk-forward, Monte Carlo, CSCV PBO, DSR | **VERIFIED (Research/Historical)** |
| 10 | **Learning & Adaptation** | `aaciEngine.ts`, `aaciService.ts`, `excursionLabeler.ts`, `smsMonitor.ts` | MFE/MAE excursion stats, SMS health (`HEALTHY..QUARANTINED`), 7 drift metrics | **VERIFIED** |
| 11 | **System Operations** | `productionService.ts`, `outboxRelayWorker.ts`, `ledgerArchiveService.ts` | Feed health, outbox DLQ count, audit hash chain validity, archive integrity | **VERIFIED** |
| 12 | **System / Master Admin** | `masGovernance.ts`, `mas.routes.ts`, `phase3Readiness.ts` | Autonomy level (`L0–L5`), RBAC permissions, maker-checker policy versions | **VERIFIED** |

---

## 3. `RG-01` through `RG-13` Subsystem Crosswalk (Sections F–G)

| ID | Subsystem | Core Responsibility | Mapped Existing Files / Symbols | Current Status | Target Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RG-01** | Intelligence Gateway | Collects cross-domain frames with provenance, correlationId, freshness checks | `src/server/services/telemetryProjectionService.ts`, `aaciService.ts` | **PARTIAL** | **RG1** |
| **RG-02** | Unified Risk Context Engine | Maintains timestamped market, portfolio, strategy, execution, operational state | `src/server/state/atlasRuntime.ts`, `src/domain/atlasCeiIntelligence.ts` | **PARTIAL** | **RG2** |
| **RG-03** | Market Risk Intelligence | Volatility (GARCH), liquidity/spread shocks, correlation clusters, regime risk | `src/domain/mccTelemetry.ts`, `tradingIntelligence.ts`, `arateEngine.ts` | **IMPLEMENTED (Partial wiring)** | **RG3** |
| **RG-04** | Event Risk Intelligence | Assesses scheduled 11-category economic events + unscheduled news (UTC stored, EAT rendered) | `mccTelemetry.ts` (`evaluateMacroCalendarAndShockGuard`), `gmosCalendar.ts` | **PARTIAL (Calendar Gap)** | **RG6** |
| **RG-05** | Portfolio Risk Engine | Exposure, concentration, VaR/CVaR, equity/drawdown, margin, bucket budgets | `src/domain/paperTradingEngine.ts`, `atlasCeiIntelligence.ts`, `portfolioSizing.ts` | **IMPLEMENTED** | **RG3** |
| **RG-06** | Strategy Supervision | Monitors strategy operational health, candidate validity, restrictions, suspensions | `src/domain/smsMonitor.ts`, `masGovernance.ts`, `autopilotService.ts` | **IMPLEMENTED** | **RG3 / RG7** |
| **RG-07** | Execution Risk Monitor | Monitors orders, fills, slippage (`Markout_tau`), broker health, `UNKNOWN` reconciliation | `src/domain/orderLifecycleFsm.ts`, `brokerIntegration.ts`, `productionValidation.ts` | **IMPLEMENTED** | **RG3 / RG7** |
| **RG-08** | Risk Decision Engine | Emits explicit 8-decision taxonomy across all 22 risk dimensions with hard overrides | `src/domain/riskAuthorization.ts` (currently binary `GRANTED \| REJECTED` across 8 steps) | **PARTIAL** | **RG3** |
| **RG-09** | Command Policy Engine | Issues signed, scoped, expiring, idempotent bounded commands (`REQUEST_*`, `RESTRICT_*`, `SUSPEND_*`, `ISOLATE_*`, `TRIGGER_*`) + ack lifecycle | `src/domain/mccTelemetry.ts` (`MccCommandRecord`), `src/domain/aaciContracts.ts`, `src/server/routes/mcc.routes.ts` | **PARTIAL** | **RG4** |
| **RG-10** | Independent Authorization Service | Controls issuance and atomic single-use ECDSA verification of trade grants (never issuable by RG-09) | `src/domain/riskAuthorization.ts`, `src/lib/riskSigningAuthority.ts`, `src/server/routes/riskAndPaper.routes.ts` | **IMPLEMENTED** | **RG5** |
| **RG-11** | Continuous Risk Monitor | Continuously reassesses working orders, open brackets, OCO exits, and degradation | `src/server/workers/marketLoopWorker.ts` (`evaluateOpenPaperBrackets`), `aaciService.ts` | **PARTIAL** | **RG7** |
| **RG-12** | Audit & Evidence Ledger | Immutable hash-chained decision, command, grant, intervention records + archival | `src/domain/auditChain.ts`, `ledgerArchiveService.ts`, `durableServerStore.ts` | **IMPLEMENTED** | **RG1..RG9** |
| **RG-13** | Risk Governance | Enforces policy versions, RBAC permissions, maker-checker SoD, operating posture | `src/domain/masGovernance.ts`, `authSecurity.ts`, `phase3Readiness.ts` | **IMPLEMENTED** | **RG0 / RG4 / RG9** |

---

## 4. Command Policy (`RG-09`) vs. Independent Authorization (`RG-10`) Boundary (Sections H–I)

- **Verified Doctrine Alignment**:
  - `POST /api/mcc/commands` (`src/server/routes/mcc.routes.ts`) and AACI action dispatch (`src/server/services/aaciService.ts`) track explicit command states (`COMMAND_ACCEPTED -> COMMAND_PROCESSING -> COMMAND_COMPLETED | COMMAND_REJECTED | COMMAND_OUTCOME_UNKNOWN`) with idempotency keys and RBAC/SoD, and **never mint trade authorization tokens or bypass Risk Guardian**.
  - Execution routing in `src/server/routes/riskAndPaper.routes.ts` calls `runtime.authorizeRiskPipeline()` -> issues `ShortLivedAuthorizationToken` signed by `RiskGuardianSigner` (`ECDSA-P256-SHA256`, 96-bit CSPRNG nonce, 30s default TTL) -> calls `runtime.verifyAndConsumeRiskToken()` using verify-only `ExecutionGatewayVerifier` before OMS/broker dispatch.
  - **Gap for RG4 / RG5**: Expand `RG-09` command taxonomy cleanly to emit typed, short-TTL `REQUEST_ANALYSIS`, `REQUEST_REASSESSMENT`, `RESTRICT_NEW_ENTRIES`, `SUSPEND_STRATEGY`, `WITHDRAW_CANDIDATE`, `REQUEST_CANCEL_ORDER`, `REQUEST_POSITION_REVIEW`, `REQUEST_RECONCILIATION`, `ISOLATE_DATA_SOURCE`, and `TRIGGER_TRADING_HALT` envelopes adhering to `schemaVersion: "2.0.0"`, with atomic distributed nonce persistence in Redis/PostgreSQL.

---

## 5. Economic Calendar Forensic Audit & Global Monthly Event Architecture (`RG-04`, Sections J–K)

### What Exists Today (Not Display-Only, But Limited Scope)
- `src/domain/gmosCalendar.ts`: Deterministic `Africa/Kampala (UTC+3)` session scheduler (`TOKYO_ASIAN`, `LONDON_MORNING`, `LONDON_NY_OVERLAP 15:00–20:00 EAT`, `NY_CME_RTH`, `WEEKEND_THIN`, Wednesday >= `21:00 EAT` FX triple-swap guard). Enforced in `marketEngineService.ts` and `autopilotService.ts`.
- `src/domain/mccTelemetry.ts` (`evaluateMacroCalendarAndShockGuard`): Evaluates `runtime.configuredMacroEvents` (`ConfiguredMacroEvent[]`) dynamically — computes `ACTIVE_EVENT_BLACKOUT` / `UPCOMING_SCHEDULED` / `NO_SCHEDULED_MACRO_EVENTS` and spread/GARCH volatility shocks; wired into `intelligence.routes.ts`, `autopilotService.ts`, and `aaciService.ts`.
- **Verified Gap (`RG-04` Target)**:
  1. `runtime.configuredMacroEvents` defaults to `[]` (no automatic calendar provider/ingestion yet).
  2. Missing the 11-category schema (`Inflation`, `Employment`, `Growth`, `Central banks`, `Monetary policy`, `Bond auctions/fiscal`, `Corporate earnings`, `Commodities/inventories`, `Geopolitics`, `Elections/sanctions/trade`, `Unscheduled events`) with `previous/consensus/actual/revision`, revision history, affected instruments, and confidence/quality tags.
  3. Missing the 5 calendar views (**Monthly Grid**, **Weekly Schedule**, **Daily Agenda**, **Event Dossier**, **7/14/30/90-day Forward Timeline**) and nuanced instrument-level restriction/removal criteria in `RG-04` without blanket universal blackouts.

---

## 6. Risk Decision Taxonomy, Failure Modes & Workstation Screens (Sections L–N)

- **Decision Engine Target (`RG-08`)**: Upgrade binary `GRANTED | REJECTED` output to full 8-class taxonomy (`APPROVE`, `APPROVE_WITH_RESTRICTIONS`, `WAIT`, `REJECT`, `RESTRICT`, `SUSPEND`, `HALT`, `REASSESS`) across all 22 risk dimensions, where hard policy violations always override composite scores.
- **22 Failure Modes (Section M)**: Stale/synthetic/weekend quote blocking, sequence collision isolation, duplicate command suppression, outbox archival eviction, P&L reconciliation parity, nonce replay rejection, `UNKNOWN` timeout halts, and Kill Switch non-auto-rearm are largely verified in TypeScript/Vitest; **remaining Phase 3/RG6 items** are PostgreSQL/Redis durability cutover and failed-calendar-provider fallback retention.
- **11 Risk Guardian Workstation Screens (Section N)**: Currently consolidated inside `RiskDesk.tsx`, `RiskGuardianPillarsPanel.tsx`, `CapitalExposureWorkspace.tsx`, `AlertConsole.tsx`, `SystemAdmin.tsx`, and `UraTaxLedgerView.tsx`. Dedicated navigation/sub-views for **Event Risk Calendar (Monthly/7–90d)**, **Command Console (`RG-09`)**, and **Authorization Registry (`RG-10`)** will align directly under EADI Module 5 (`Risk Guardian`).

---

## 7. Reconciled Verification of the 9 Forensic Leads (Section T.1)

| # | Forensic Lead (RG 2.0 Section T.1) | Reconciled Repository Status (Post-Phase 1.5/2A) | Verified Evidence / Open Action |
| :--- | :--- | :--- | :--- |
| **1** | Legacy paper state override | **RESOLVED (Server Boot Clean)** | `server.ts` `applyOneShotCleanBootFlagIfPresent` archived old state (`atlas-state.phase1.5-forensic-archive.json`) and booted clean flat `$10,000,000` paper state; verified via `pidcpRegression.test.ts`. |
| **2** | AACI daily P&L mapping | **RESOLVED** | `src/server/services/aaciService.ts` maps `dailyPnlUsd` from `paperPortfolio.snapshot.dailyPnlUsd`; `mccTelemetry.ts` reconciles lot/fill costs (`pidcpRegression.test.ts`). |
| **3** | Weekend bars ingestion | **RESOLVED** | `marketEngineService.ts` & `autopilotService.ts` mark closed sessions `SESSION_CLOSED` (`sessionClosed: true`) and skip `persistedHistory` / `candlesCache` appends. |
| **4** | Sequence regression tests | **RESOLVED** | `marketEngineService.ts` isolates monotonicity per `(venueId, symbol)` via `lastSequenceBySymbol`; verified by regression tests. |
| **5** | Outbox archival cap | **RESOLVED** | `ledgerArchiveService.ts` & `atlasRuntime.ts` archive evicted `EVENT` records to `ledger-archive.jsonl` prior to FIFO cap at `MAX_EVENT_LOG = 400`. |
| **6** | Calibration fixture counting | **RESOLVED (Fail-Closed Verified)** | `mccTelemetry.ts` (`evaluateCalibrationGate`), `productionService.ts`, and `pidcpRegression.test.ts` confirm `calibratedPosterior: null` & autopilot abstention when `N = 0`. *(Accumulating real OOS `N >= 30` remains ongoing.)* |
| **7** | Market-data archive gaps | **RESOLVED / ONGOING BAR DEPTH** | Pre-reset history backed up (`market-history.phase1.5-backup.json`); runtime caches up to `240` bars/symbol (`market-history.json`). *Open for Master Phase 3/4*: durable PG `market_bars` backfill & gap alerting. |
| **8** | Calendar policy enforcement | **PARTIAL (`RG-04` OPEN)** | Dynamic `evaluateMacroCalendarAndShockGuard` blackout & shock policy is enforced when events are configured, **but** no automated 11-category Monthly/7–90d calendar feed or unscheduled news stream exists yet. |
| **9** | Seeded paper fixtures | **VERIFIED ISOLATED** | `createSeededPaperState` (`paperTradingEngine.ts`) is no longer used on runtime boot (flat `$10M` default); retained only for explicit unit tests/sandbox reset flows (`riskAndPaper.routes.ts`). |

---

## 8. Owner Approval Gates Before `RG0 -> RG1..RG9` Mutation (Section T.2–T.3)

No Risk Guardian thresholds, blackout policies, kill-switch re-arm rules, or cryptographic key-management setups have been altered during this crosswalk. Transitioning from Phase 0 into `RG1..RG9` implementation requires explicit owner confirmation on:
1. Quantitative event-risk blackout & sizing-restriction thresholds per asset class (confirming zero unapproved universal blackouts in `RG-04`).
2. Daily/max loss limits, correlation cluster caps, and step-up MFA / dual-control sign-off policy for Kill Switch `RECOVERY_REQUIRED -> ARMED`.
3. `RG-10` ECDSA key custody/rotation policy (`ATLAS_LIVE_RISK_ECDSA_*` vs. cold custody), `Africa/Kampala (UTC+3)` default UI calendar with UTC storage, and formal authorization to proceed into `RG1` under `RESEARCH & SHADOW` posture.
