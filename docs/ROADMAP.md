# ATLAS — Master Development Roadmap & Phase Duration Specification (v1.0)

- **Document ID**: `ATLAS-MDR-v1.0`
- **Status**: Reconciled Central Planning & Engineering Source of Truth
- **Operating Model**: Private, single-owner, autonomous adaptive trading intelligence OS
- **Primary Objective**: Balanced · Progressive Earned Autonomy (`L0` -> `L5`)
- **Live Trading Posture**: **LOCKED OFF** (`ATLAS_LIVE_TRADING_ENABLED="false"` — Research, Replay, Shadow & Paper Only)
- **Associated Crosswalks**:
  - [`docs/PHASE_0_ACCEPTANCE.md`](./PHASE_0_ACCEPTANCE.md) (12/12 V0 Baseline Gate)
  - [`docs/RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md`](./RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md) (`RG-01..RG-13`, `RG-04` Monthly Event Calendar, 9 Forensic Leads)
  - [`docs/EADI_PHASE0_EXPERIENCE_ARCHITECTURE.md`](./EADI_PHASE0_EXPERIENCE_ARCHITECTURE.md) (Frontend Discovery, 11-Module IA, 19-Tab Crosswalk)
  - [`docs/ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md`](./ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md) (10-Division `ATLAS/` Monorepo Crosswalk)
  - [`docs/V1_SPEC_GAP_MATRIX.md`](./V1_SPEC_GAP_MATRIX.md) & [`docs/V1_STEP_BY_STEP_EXECUTION_PLAN.md`](./V1_STEP_BY_STEP_EXECUTION_PLAN.md)
  - [`docs/ATLAS_MCC_EDT_001_IMPLEMENTATION_REPORT.md`](./ATLAS_MCC_EDT_001_IMPLEMENTATION_REPORT.md)

---

## 1. Mission & Governance Reconciliation

This document maintains the definitive development roadmap for ATLAS from architectural foundations to statistically defensible, capital-preserving, deterministic intelligence and progressively autonomous trading. It reconciles prior phase trackers (`Phases 0–4` in earlier docs, `V1 Phases 1–3` in TypeScript execution reports, and the `ATLAS-MCC-EDT-001` integration) into the **Master Three-Trimester / 14-Phase Specification (v1.0)**.

### Non-Negotiable Governance Rules
1. Never mark a phase complete based solely on elapsed time or documentation descriptions.
2. Always distinguish **verified TypeScript/Node runtime implementations** from **on-disk Python/SQL sidecar scaffolds** and **planned / unverified capabilities**.
3. Preserve existing working functionality (`src/domain/`, `src/server/`, `src/lib/`, `src/components/`, `ATLAS/`); avoid unnecessary rewrites.
4. No mock data may be presented as live market data; no simulated backtesting may be presented as empirical OOS proof.
5. **Intelligence must never override Risk Guardian.** Every automated order requires an independent, single-use, time-limited ECDSA P-256 Risk Guardian authorization token (`src/lib/riskSigningAuthority.ts`, `src/domain/riskAuthorization.ts`). Risk Guardian fails closed.
6. Live real-money order submission (`ATLAS_LIVE_TRADING_ENABLED="false"`) remains strictly disabled until independent quantitative, safety, and operational readiness gates pass and explicit owner authorization is recorded.

---

## 2. Strategic Three-Trimester Lifecycle (13–19 Months Planning Baseline)

> *Note: Planning durations are governance estimates for disciplined multi-gate progression, not deadlines or proof of completion.*

| Trimester | Focus | Proposed Duration | Scope | Expected Outcome | Live Authority Gate |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Trimester 1** | **Foundation & Sensory Development** | 4–6 months | System architecture & domain boundaries, core infrastructure, persistence & event bus, market data acquisition & quality, market perception, Market Intelligence foundations, security & governance | Foundational OS capable of acquiring, validating, processing, storing, and distributing reliable market telemetry | Disabled (`L0–L2` Paper/Shadow only) |
| **Trimester 2** | **Intelligence & Research Development** | 5–7 months | Analytical Core, Pure Price Action, CIEE concept discovery, Strategy Engine, statistical edge identification, walk-forward, Monte Carlo, shadow evaluation, intermarket analysis, market regime detection | Evidence-based intelligence capable of generating, evaluating, ranking, and rejecting opportunities without compromising capital | Disabled (`L0–L2` Paper/Shadow only) |
| **Trimester 3** | **Autonomy & Controlled Evolution** | 4–6 months | Risk Guardian 2.0, Portfolio Intelligence, Execution Engine, Learning Engine, autonomous decision orchestration, broker connectivity, reconciliation, controlled paper trading, operational readiness, progressive autonomy authorization | Mature system capable of progressively earning higher autonomy only after independent evidence-based approval | **Completion of Trimester 3 does NOT auto-authorize live trading** |

---

## 3. Technical Phase Matrix, Duration & Verified Repository Audit (Phases 0–13)

Phase Gate Lifecycle:
`PROPOSED -> IN PROGRESS -> IMPLEMENTED -> TESTING -> VALIDATED -> ACCEPTED`

*(A failed acceptance gate returns the phase to remediation.)*

| Phase | Engineering Focus | Est. Duration | Master Roadmap Activities | Verified Repository Evidence (Live Inspection) | Current Gate State | Open Gaps / Next Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | Repository Discovery & Source Verification | 1–2 weeks | Repo inventory, architecture discovery, source verification, crosswalks, test & doc reconciliation | `docs/PHASE_0_ACCEPTANCE.md` (12/12 baseline), `docs/ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md`, `docs/RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md`, `docs/EADI_PHASE0_EXPERIENCE_ARCHITECTURE.md`, `src/server/phase0Acceptance.test.ts` | **VALIDATED** *(Pending Final Owner Sign-Off across RG0/EADI Phase 0B)* | Complete Owner review of RG 2.0 Section T decisions and close EADI Phase 0B UI gaps. |
| **Phase 1** | Foundation & Architectural Contracts | 2–4 weeks | Modular monolith, DDD 4-tier boundaries, module contracts, dependency rules, security foundations, env isolation | `ATLAS/` 10-division monolith, `scripts/check_domain_purity.ts` (`npm run lint:domain`), `src/domain/contracts.ts`, `src/lib/serverAuth.ts`, `src/lib/cryptoEnvelope.ts`, `src/domain/authSecurity.ts`, `ATLAS/tests/security/dependencyBoundariesAndLocks.test.ts` | **VALIDATED** | Enforce CI import-linter checks when Python sidecar `.venv` is provisioned. |
| **Phase 2** | Core Intelligence Infrastructure | 3–5 weeks | Shared intelligence interfaces, event bus, message contracts, orchestrator foundations, telemetry, health-state FSM | `ATLAS/core/orchestrator/centralOrchestrator.ts`, `ATLAS/intelligence/contracts/intelligenceResult.ts`, `src/domain/eventOutboxCatalog.ts` (44 entities), `src/domain/mccTelemetry.ts` (57 event specs, SHA-256 chain), `src/server/workers/outboxRelayWorker.ts` | **VALIDATED** | Align `RG-01..RG-13` event contracts (`schemaVersion: "2.0.0"`) cleanly onto `mccTelemetry` / `eventOutboxCatalog`. |
| **Phase 3** | Data Persistence & Event Infrastructure | 3–5 weeks | Persistence architecture, DB schemas, event delivery guarantees, idempotency, transactions, audit logging, DR backup, migrations | **TypeScript Runtime (VERIFIED)**: `src/lib/durableServerStore.ts` (atomic JSON writes + AES-256-GCM backups), `src/server/services/ledgerArchiveService.ts` (append-only `ledger-archive.jsonl` pre-eviction archival for `FILL`/`EVENT`/`DAILY_EQUITY_SNAPSHOT`), `src/domain/auditChain.ts`, `firestore.rules`. **Python/SQL Sidecar (ON DISK ONLY)**: `backend/alembic/versions/0001_initial_atlas_schema.py`, `0002_trading_intelligence_pillars.py`, `backend/app/models.py`, `docker-compose.yml` | **IMPLEMENTED (TS/JSONL) · TESTING/PARTIAL (PG/Redis Cutover)** | **Audit Finding (§8.5)**: Reported Phase 3 completion covers V1 TS KMS/DR/Readiness (`src/domain/phase3Readiness.ts`), NOT active PostgreSQL/Redis repository cutover. `.venv` is unprovisioned in this container; wire live PG/Redis writes before marking Master Phase 3 `ACCEPTED`. |
| **Phase 4** | Market Data & Quality | 4–6 weeks | Ingestion, broker/exchange adapters, OHLCV normalization, tick data, spread/liquidity, timestamp normalization, missing/outlier/stale detection, session awareness, **monthly & annual economic event calendars**, cross-region reconciliation | `src/domain/marketInfrastructure.ts`, `src/domain/gmosCalendar.ts` (EAT UTC+3), `src/lib/marketDataConnectors.ts` (Coinbase, Kraken, ECB/Frankfurter, Yahoo), `src/server/services/marketEngineService.ts` (`SESSION_CLOSED` isolation + per-symbol `lastSequenceBySymbol`), `src/server/pidcpRegression.test.ts` | **IN PROGRESS (Readiness Partial)** | **Audit Finding (§8.6)**: Core OHLCV, closed-bar filter, per-symbol monotonic seq, and weekend isolation pass regression tests. Remaining blockers before Phase 4 `TESTING`: full **Monthly/Weekly/Daily/7–90d Global Economic Calendar + unscheduled news** (`RG-04`) and cross-region telemetry reconciliation. |
| **Phase 5** | Market Intelligence | 4–6 weeks | Structure, regime identification, trend/vol classification, liquidity, session intel, intermarket, macro events, condition scoring, MTF context | `src/domain/arateEngine.ts`, `src/domain/soiEngine.ts`, `src/domain/adaptiveIntelligence.ts`, `src/domain/totalMarketIntelligence.ts`, `ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts` | **IMPLEMENTED** | Feed live unscheduled macro-event risk and verified cross-asset correlation shocks into `RG-03`/`RG-04`. |
| **Phase 6** | Analytical Core & CIEE | 6–8 weeks | Pure Price Action, CIEE concept registry, IFC, Order Blocks, FVGs, liquidity sweeps, breakout/reversal, volume/OFI, statistical features, calibration, regime-conditioned analysis | `src/domain/ciee/` (`families.ts`, `detectors.ts`, `obFsm.ts`, `dossierBuilder.ts`), `src/domain/smcStructureEngine.ts`, `src/domain/alaiIntelligence.ts`, `src/domain/ibfiIntelligence.ts`, `src/domain/quantAnalytics.ts` (GARCH(1,1), OU, Kaufman ER, causal pivots) | **IMPLEMENTED** | Accumulate live OOS sample count `N >= 30` to pass fail-closed `evaluateCalibrationGate()` without synthetic fixtures. |
| **Phase 7** | Adaptive & Strategy Intelligence | 6–8 weeks | Strategy discovery, classification, lifecycle, signal generation, `BUY/SELL/WAIT/NO-TRADE` arbitration, selection, switching, shadow adaptation, attribution, friction-adjusted profitability, OOS validation | `src/domain/strategyOrchestrator.ts`, `src/domain/ciee/decisionLifecycle.ts` (11-step + 4-way utility `U(a)`), `src/domain/liquiditySweepPocStrategies.ts`, `src/domain/dualLaneStrategies.ts`, `src/domain/strategyBacktester.ts` | **IMPLEMENTED (TS) · TESTING (OOS Evidence)** | Address PIDCP empirical attribution gaps; prevent sub-hourly noise churn (`cR <= 0.10`); accumulate non-synthetic OOS proof. |
| **Phase 8** | Risk Guardian | 6–8 weeks | Policy enforcement, sizing, exposure, limits, VaR99/CVaR99, drawdown, vol scaling, correlation, friction controls, 3-state Kill Switch, single-use ECDSA tokens, independent authorization, **Risk Guardian 2.0 (`RG-01..RG-13`)** | **Core Guardian 1.0 VERIFIED**: `src/domain/riskAuthorization.ts` (8-step + 7-state Grant FSM), `src/lib/riskSigningAuthority.ts` (ECDSA P-256 + 96-bit CSPRNG nonces), `src/domain/killSwitchFsm.ts`, `src/domain/riskInvariants.ts`, `src/domain/atlasCeiIntelligence.ts`. **RG 2.0 Target**: `RG-01..RG-13`, 22-dimension decision taxonomy (`APPROVE..REASSESS`), `RG-09` command bus separation | **IMPLEMENTED (v1.0) · IN PROGRESS (RG 2.0 Phase 0)** | Execute RG0–RG9 rollout per `RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md` after Owner sign-off (Section T). |
| **Phase 9** | Portfolio Intelligence | 4–6 weeks | Portfolio construction, capital allocation, exposure optimization, correlation management, diversification, risk budgeting, drawdown monitoring, attribution, stress testing | `src/domain/paperTradingEngine.ts`, `src/domain/portfolioSizing.ts` (Ledoit-Wolf, `0.25x` Kelly, CVaR), `src/domain/atlasCeiIntelligence.ts`, `src/domain/mccTelemetry.ts` (`buildFinancialLedgerProjection` USD+UGX), `src/domain/uraTaxLedger.ts` | **IMPLEMENTED** | Unify portfolio stress testing with RG-05 multi-factor correlation limits under live shadow trials. |
| **Phase 10** | Execution Engine | 5–7 weeks | Order lifecycle FSM, broker adapters, validation, routing, spread/slippage controls, partial fills, rejections, timeout handling (`UNKNOWN`), reconciliation, paper/live separation (**Exness priority**; OANDA, IBKR, Binance extensibility) | `src/domain/orderLifecycleFsm.ts` (12-state FSM), `src/domain/brokerIntegration.ts`, `src/domain/brokerCapabilityRegistry.ts`, `src/lib/brokerExecutionAdapters.ts`, `src/lib/brokerCredentialVault.ts` (AES-256-GCM), `src/lib/ugandaBrokerConnectors.ts`, `src/server/routes/riskAndPaper.routes.ts` | **IMPLEMENTED (Paper/Sandbox Only)** | Live Exness / IBKR / OANDA / Binance API routing remains locked (`ATLAS_LIVE_TRADING_ENABLED="false"`). Verify Exness API eligibility before any live soak. |
| **Phase 11** | Learning & Research Intelligence | 5–7 weeks | Performance monitoring, evaluation, concept discovery, calibration, drift & PSI, shadow learning, historical research, walk-forward, Monte Carlo, ablation, controlled promotion | `src/domain/smsMonitor.ts` (7 drift detectors + Lifecycle vs Operational Health), `src/domain/excursionLabeler.ts`, `src/domain/forensicBacktester.ts`, `src/domain/qrlResearchEngine.ts`, `src/domain/aaciEngine.ts`, `src/server/services/aaciService.ts` | **IMPLEMENTED** | Complete automated ablation harness & build live calibration sample history (`N >= 30`) so ECE gating unblocks organically. |
| **Phase 12** | Command Centre & Operational Intelligence | 4–6 weeks | Unified Command Centre, **11-module EADI architecture**, Master Chart Registry, GMOS sessions, **Monthly Event Intelligence**, Risk/Portfolio/Strategy/Health dashboards, notifications, MAS admin, cross-region telemetry | `src/App.tsx` (19 `DeskTab`s), `src/components/MasterCommandCentre.tsx`, `WorkspaceSidebar.tsx`, `Header.tsx`, `RiskDesk.tsx`, `ExecutionDesk.tsx`, `HourlyPnLD3Chart.tsx`, `MasterChartRegistry.tsx`, `MasAdminConsole.tsx`, `SmsMonitoringDashboard.tsx`, `UraTaxLedgerView.tsx`, `CodebaseArchitectureView.tsx` | **IMPLEMENTED (Baseline) · IN PROGRESS (EADI Alignment)** | Execute EADI Phase 0B–3 consolidation (19 tabs -> 11 modules, `Ctrl/Cmd+K` palette, saved workspaces, linked crosshairs, Monthly Event Grid UI). |
| **Phase 13** | Integration, Validation & Readiness | 6–10 weeks | E2E integration, regression, security, EAT load perf, failure injection, broker reconciliation soak, DR, operational readiness, sign-off | `src/domain/phase3Readiness.ts` (Release Gates A–F, 7 Runbooks, Earned Autonomy ADRs), `src/server/phase3ProductionHardening.test.ts`, `src/server/mccEndToEnd.test.ts`, `src/server/pidcpRegression.test.ts` (56 files, 272+ TS tests) | **TESTING (Shadow/Paper Verification)** | Requires PostgreSQL/Redis sidecar `.venv` live verification, extended multi-day shadow/sandbox soak, and accountant URA + Gate F sign-off before any autonomy advancement beyond `L2`. |

---

## 4. Verification of Reported Phase 3 & Actual Readiness of Phase 4 (Section 8 Audit)

### A. Clarification on "Phase 3 Complete" Ambiguity
Two distinct Phase 3 definitions exist across earlier repository documents:
1. **V1 Spec Step 3A–3E (`docs/V1_STEP_BY_STEP_EXECUTION_PLAN.md` & `src/domain/phase3Readiness.ts`)**: Production hardening, KMS key-ring drills, AES-256-GCM DR drills, EAT peak-load benchmarks, 7 operational runbooks, Release Gates A–F, and earned-autonomy ADR evaluation are **IMPLEMENTED & PASSING** under Vitest (`src/server/phase3ProductionHardening.test.ts`).
2. **Master Roadmap Phase 3 (Data Persistence & Event Infrastructure)**: Full transactional cutover of runtime repositories (`orders`, `fills`, `lots`, `audit`, `outbox`, `nonces`) to **PostgreSQL 15 + Redis 7** via FastAPI/SQLAlchemy. **Verified Repository State**: Schemas (`backend/alembic/versions/0001..0002`), FastAPI readiness probes (`backend/app/main.py`), and `docker-compose.yml` exist on disk, **but**:
   - The active Node/Express server still persists primary runtime state to `.atlas-data/atlas-state.json` + `.atlas-data/ledger-archive.jsonl`.
   - Python `.venv` is not provisioned in the current runtime container, so `npm run infra:test` / `pytest` / live Postgres+Redis soak remain **UNVERIFIED AT RUNTIME** here.
   - **Audit Ruling**: Master Roadmap Phase 3 is **IMPLEMENTED (TS/JSONL) / PARTIAL (PG+Redis Runtime Cutover)** and must NOT be marked `ACCEPTED` for production scale until live Postgres+Redis repositories are running and tested.

### B. Actual Readiness of Phase 4 (Market Data & Quality)
- **Verified Working**: Symbol crosswalk, tick normalization (`S1–S5`), dual UTC/EAT timestamps, closed-bar anti-lookahead checks, per-symbol sequence monotonicity (`lastSequenceBySymbol`), and Saturday `SESSION_CLOSED` isolation (`pidcpRegression.test.ts`).
- **Missing / Partial**:
  1. **Monthly, Weekly, Daily, 7–90d Global Economic Calendar & Unscheduled News** (`RG-04` requirement — current calendar in `mccTelemetry.ts` / `atlasRuntime.ts` is an empty/manual `configuredMacroEvents` array with basic blackout evaluation).
  2. **Cross-Region Telemetry Reconciliation & Persistent Bar Store**: Historical bars still sit in `.atlas-data/market-history.json` (`MAX 240/symbol`) rather than durable time-series/Postgres `market_bars`.
- **Audit Ruling**: Phase 4 is **`IN PROGRESS`** — safe for Research/Paper telemetry, **not yet `ACCEPTED`** until Global Event Intelligence (`RG-04`) and durable bar reconciliation close.

---

## 5. Dependency Graph & Critical Path Analysis

```text
Phase 0 (Discovery & Doc Reconciliation)
  └─> Phase 1 (DDD & Security Spine)
        └─> Phase 2 (Core Event Bus & Orchestrator)
              └─> Phase 3 (Postgres/Redis Persistence Cutover) ──[CRITICAL BLOCKER FOR SCALE]
                    └─> Phase 4 (Market Data + RG-04 Monthly Event Calendar)
                          ├─> Phase 5 (Market Intelligence)
                          │     └─> Phase 6 (Analytical Core & CIEE)
                          │           └─> Phase 7 (Strategy Engine & Calibration N>=30)
                          │                 ├─> Phase 8 (Risk Guardian 2.0: RG-01..RG-13)
                          │                 └─> Phase 9 (Portfolio Intelligence)
                          │                       └─> Phase 10 (Execution Engine / Exness)
                          └─────────────────────────────┴─> Phase 11 (Learning & SMS Drift)
                                                              └─> Phase 12 (EADI 11-Module UI)
                                                                    └─> Phase 13 (Integration, Soak & Gate F)
```

### Critical Path to Trustworthy Shadow -> Paper -> Gate Review
1. **Persistence Cutover (Master Phase 3)**: Provision `.venv` / PostgreSQL 15 / Redis 7 so durable tables & nonces move off local JSON snapshots.
2. **Event Calendar & Unscheduled News (`Phase 4 / RG-04`)**: Replace manual `configuredMacroEvents` list with UTC-stored, `Africa/Kampala`-rendered 11-category Monthly/Weekly/Daily/7–90d calendar feeding Risk Guardian `RG-04`.
3. **Calibration Sample Accumulation (`Phase 6–7`)**: Collect `N >= 30` genuine closed-bar OOS observations so `evaluateCalibrationGate` (`ECE <= 0.05`) unblocks without synthetic shortcuts.
4. **Risk Guardian 2.0 Decomposition (`Phase 8`)**: Separate `RG-01..RG-13` services cleanly with `RG-09` bounded commands vs. `RG-10` independent single-use ECDSA P-256 grants.
5. **EADI Consolidation (`Phase 12`)**: Align the 19 existing UI tabs onto the 11 EADI modules with `Ctrl/Cmd+K`, saved layouts, linked crosshairs, and unified `EMPTY/LOADING/DEGRADED/ERROR` states.
6. **Extended Shadow/Paper Soak (`Phase 13`)**: Execute multi-day Exness/IBKR sandbox reconciliation, all 7 runbooks, and URA Tax Sign-Off before any consideration of `L3`.

---

## 6. Risk & Governance Register

| ID | Risk / Architectural Conflict | Severity | Mitigation / Gate Control |
| :--- | :--- | :--- | :--- |
| **RG-GOV-01** | Treating TS V1 Phase 3 (`phase3Readiness.ts`) as proof of PostgreSQL/Redis cutover | **HIGH** | Explicitly separate TS JSONL baseline from Postgres/Redis runtime cutover in Phase 3 acceptance criteria. |
| **RG-GOV-02** | Premature live order enablement before OOS empirical edge & reconciliation soak | **CRITICAL** | Keep `ATLAS_LIVE_TRADING_ENABLED="false"` hard-locked across `server.ts`, `riskAndPaper.routes.ts`, and `brokerExecutionAdapters.ts`. |
| **RG-GOV-03** | Command vs. Authorization conflation in automated workflows | **CRITICAL** | Strictly forbid `RG-09` commands or AACI proposals from minting Risk Grants; require `RG-10` asymmetric verification & atomic nonce consume. |
| **RG-GOV-04** | Macroeconomic blind spots or universal blackouts | **HIGH** | Implement `RG-04` instrument-sensitive event risk rules with explicit pre/post-release criteria rather than blanket shutdowns. |
| **RG-GOV-05** | Dashboard sprawl & mode/provenance ambiguity across 19 frontend tabs | **MEDIUM** | Consolidate into EADI 11 primary modules with mandatory `LIVE | PAPER | SHADOW | SIMULATED | SYNTHETIC | HISTORICAL | STALE | UNAVAILABLE | UNVERIFIED` badges. |

---

## 7. Recommended Next Actions (Sequential & Evidence-Gated)

1. **Owner Sign-Off (RG0 & EADI Phase 0B Gate)**: Confirm Risk Guardian 2.0 thresholds/key policy (Section T) and EADI 11-module consolidation map.
2. **Infrastructure Bring-Up (Phase 3 Closure)**: Provision `.venv`, PostgreSQL 15, Redis 7 (`scripts/ensure_infra.sh`) and verify `npm run infra:test` + transactional writes.
3. **RG-04 Event Intelligence (Phase 4 Closure)**: Implement Global Monthly/Weekly/Daily/7–90d Economic Event Calendar (`Africa/Kampala` UTC+3 display, UTC storage) integrated into `RG-04`.
4. **RG 2.0 & EADI Phase 1 Rollout**: Progressively refine `RG-01..RG-13`, `Ctrl/Cmd+K` Command Palette, and workspace consolidation under Research/Paper posture only.
