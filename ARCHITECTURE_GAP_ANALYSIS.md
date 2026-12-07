# ATLAS Architecture Gap Analysis & Issue Resolution (`ARCHITECTURE_GAP_ANALYSIS.md`)

This document resolves the **5 foundational architectural questions** through direct workspace inspection and reconciles structural conflicts between the existing codebase (`src/`, `ATLAS/`, `backend/`, `bridge/`) and the two target specifications (`ATLAS_Master_System_Skeleton`, `ATLAS_150-Lesson-to-Engineering_Master_Blueprint`).

---

## 1. Resolution of the 5 Architectural Questions

### Issue 1 — Event Intelligence Ownership
- **Observation**: Currently split across four locations:
  1. `src/domain/economicCalendar.ts` — 11 `RG04` categories, `DAILY/WEEKLY/MONTHLY/HORIZON_7_90D`, UTC storage -> EAT (`UTC+3`) projection.
  2. `src/domain/gmosCalendar.ts` — IANA DST-aware session schedules & Wednesday triple-swap guard.
  3. `src/domain/mccTelemetry.ts` (`ConfiguredMacroEvent`, `evaluateMacroCalendarAndShockGuard`) & `src/domain/totalMarketIntelligence.ts`.
  4. `ATLAS/integrations/economic_data/index.ts` (facade barrel).
  - Additionally, the Master Skeleton & 150-Lesson Blueprint place Event Intelligence in both `src/domain/market-intelligence/event-intelligence/` and a standalone `src/domain/event-intelligence/`.
- **Architectural Ruling**:
  - **Single Canonical Domain Owner**: **Market Intelligence** (`ATLAS/divisions/market_intelligence/` backed by `src/domain/economicCalendar.ts`, `src/domain/gmosCalendar.ts`, and `src/domain/mccTelemetry.ts`) owns canonical Event Calendar ingestion, session state, surprise scoring, and `FundamentalEventRiskWindowV1` emission.
  - **Cross-Domain Consumption via Interfaces**:
    - `D07` Event-Driven Strategies consume `FundamentalEventRiskWindowV1` / `EconomicCalendarSnapshot` via contracts in `src/domain/contracts.ts` without maintaining a duplicate calendar store.
    - `07_RISK_GUARDIAN` (`RG-04`) consumes read-only event-window risk advisories to enforce pre/post-release blackouts or sizing throttles.
    - `ATLAS/integrations/economic_data/` remains strictly an external feed adapter surface feeding Market Intelligence.

### Issue 2 — Algorithm vs. Domain Code Separation
- **Observation**: Pure mathematical formulas (`quantAnalytics.ts`, `formulaRegistry.ts`, `mcdeEngine.ts`, `smcStructureEngine.ts`, `soiEngine.ts`, `arateEngine.ts`, `ciee/detectors.ts`, `portfolioSizing.ts`, `tradingIntelligence.ts`) currently co-reside inside `/src/domain/` alongside business rules and FSMs (`riskAuthorization.ts`, `killSwitchFsm.ts`, `orderLifecycleFsm.ts`, `masGovernance.ts`, `smsMonitor.ts`). One mathematical file (`MathematicalCandleDecompositionEngine.ts`) also sits under `ATLAS/divisions/analytical_intelligence/`, and Python mirrors partial checks in `backend/app/intelligence_engine.py`.
- **Architectural Ruling**:
  - **Zero Immediate File Moves**: Do **not** blindly relocate `/src/domain/*.ts` files yet, which would break 331 passing tests and `src/App.tsx` / `src/server/` imports.
  - **Clean Functional Boundary Going Forward**:
    - `/algorithms/<family>/` holds pure, stateless, reusable mathematical/scientific algorithms implementing the Section 10 `Algorithm` contract (`AlgorithmMetadata`, `AlgorithmInput`, `AlgorithmOutput`) with explicit limitations and reference tests.
    - `/src/domain/` & `/ATLAS/divisions/` own business rules, policy gates, authorization invariants, entity lifecycles (`StrategyLifecycle`, `RiskGrantFsm`, `OrderLifecycleFsm`, `KillSwitchFsm`), and pipeline orchestration.
    - Eliminate/forbid duplicate mathematical logic between `src/domain/`, `ATLAS/`, and `backend/app/intelligence_engine.py`.

### Issue 3 — Application Entry Points
- **Observation**:
  - Verified live runtime entry points:
    - `/server.ts` -> `/src/server/app.ts` (Express port `3000`, 16 `/api/*` & `/api/v1/*` routes, `/ws/market-stream`, `marketLoopWorker.ts`, `outboxRelayWorker.ts`).
    - `/index.html` -> `/src/main.tsx` -> `/src/App.tsx` (React 19 + Vite SPA).
    - `/backend/app/main.py` (optional Python FastAPI sidecar port `8000`, skipped when `.venv` is absent).
    - `/bridge/fxpro_mt5/main.py` (Windows read-only MT5 demo telemetry bridge).
  - `/ATLAS/apps/{backend,frontend,workers}/index.ts` are thin re-export surface descriptors only.
- **Architectural Ruling**: Preserve `/server.ts`, `/src/server/app.ts`, `/index.html`, `/src/main.tsx`, `/src/App.tsx`, `/backend/app/main.py`, and `/bridge/fxpro_mt5/main.py` as the authoritative runtime entry points. Never replace them with duplicate entry points inside `/ATLAS/apps/` or a new `/src/app/` tree.

### Issue 4 — Broker Adapters & Eligibility Discipline
- **Observation**:
  - `src/domain/brokerCapabilityRegistry.ts` registers 10 connectors (`EXNESS`, `BINANCE`, `IBKR`, `OANDA`, `METAAPI_MT5`, `ALPACA`, `BYBIT`, `OKX`, `DERIV`, `FXPRO_MT5`), backed by `src/lib/brokerCredentialVault.ts`, `src/lib/brokerExecutionAdapters.ts`, `src/lib/ugandaBrokerConnectors.ts`, `ATLAS/integrations/brokers/{exness,oanda,interactive_brokers,fxpro_mt5}/index.ts`, and `/bridge/fxpro_mt5/*`.
- **Architectural Ruling**:
  - Folder or registry presence **does NOT prove account eligibility or live execution capability**.
  - Explicitly distinguish:
    - `PAPER_SIM`: Verified in-process matching simulator.
    - `FXPRO_MT5`: **Read-only Demo telemetry bridge only** (`maxOrderNotionalUsd: 0`, `supportedOrderTypes: []`; verified across 16 failure scenarios in `fxproMt5Bridge.test.ts`).
    - `EXNESS`, `BINANCE`, `IBKR`, `OANDA`, `METAAPI_MT5`, `ALPACA`, `BYBIT`, `OKX`, `DERIV`: Sandbox/Testnet/Paper API adapters & AES-256-GCM vaults only; **ALL live production routing is hard-locked OFF** (`ATLAS_LIVE_TRADING_ENABLED !== 'true'`) and Ugandan P2P/CFD regulatory gates remain active.
  - Do not create empty folders for unbacked brokers without explicit registry & credential separation.

### Issue 5 — Shared Canonical Contracts & Enum Alignment
- **Observation**:
  - Strong canonical contracts already exist (`contracts.ts`, `intelligenceResult.ts`, `riskAuthorization.ts`, `orderLifecycleFsm.ts`, `killSwitchFsm.ts`, `masGovernance.ts`, `smsMonitor.ts`, `formulaRegistry.ts`), but minor naming differences exist vs. Skeleton Section 12 Global Decision States:
    1. `MARKET_DECISIONS`: Repo uses `'NO_TRADE'` (`contracts.ts`, `adaptiveIntelligence.ts`) / Blueprint uses `'NO-TRADE'` (`decisionLifecycle.ts`).
    2. `ORDER_STATES`: Repo uses 12 states (`CREATED`, `PENDING_SUBMISSION`, `SUBMITTED`, `ACKNOWLEDGED`, `PARTIALLY_FILLED`, `FILLED`, `CANCEL_PENDING`, `CANCELLED`, `REJECTED`, `EXPIRED`, `UNKNOWN`, `RECONCILIATION_REQUIRED`) while Skeleton Sec 12 merges unknown/reconciliation into `UNKNOWN_PENDING_RECONCILIATION` and splits `VALIDATING` / `AUTHORIZED`.
    3. `STRATEGY_STATES`: Repo has 8-state `BlueprintStrategyLifecycleState` (`strategyLifecycle.ts`), 9-state `StrategyLifecycleStatus` (`smsMonitor.ts`), and 10-state `FormulaLifecycleStatus` (`formulaRegistry.ts`), vs. Skeleton 9-state `STRATEGY_STATES` (`PROPOSED..DEPRECATED`).
    4. `SYSTEM_STATES`: Repo uses 6 states in `CentralOrchestrator` (`HEALTHY..HALTED`) vs. Skeleton 8 states (`INITIALISING..MAINTENANCE`).
- **Architectural Ruling**: Standardize a single cross-domain contract mapping table in docs & future facade adapters without breaking existing test assertions on `orderLifecycleFsm.ts` or `contracts.ts`.

---

## 2. Structural & Runtime Architecture Gaps

| Gap ID | Severity | Description | Verified Repo Impact |
| --- | --- | --- | --- |
| **GAP-01** | **HIGH** | Dual organizational topologies: `src/` + `ATLAS/` (10 divisions) vs. Target 14-Domain (`D01..D14`) + `algorithms/` + `docs/{architecture..validation}/` | Confusing navigation unless bridged via `SYSTEM_MAP.md`, `MASTER_INDEX.md`, and structured `docs/` taxonomy |
| **GAP-02** | **HIGH** | Python `.venv`, PostgreSQL 15, and Redis 7 sidecar (`backend/`) are unprovisioned in runtime container; active persistence is atomic JSON/JSONL + optional Firestore | Preview works reliably on atomic JSON store, but Master Phase 3 PG/Redis cutover remains `ON_DISK_UNVERIFIED` |
| **GAP-03** | **MEDIUM** | Event & Macro feeds (`economicCalendar.ts`, `totalMarketIntelligence.ts`) use manual/curated event profiles rather than live external economic calendar & PIT revision streams | Limits `D05` / `D07` real-time shock reaction fidelity |
| **GAP-04** | **MEDIUM** | Quantitative Calibration (`DSR >= 0.95`, `ECE <= 0.05`, `N >= 30`) fails closed when OOS empirical bar history is sparse | Intentionally blocks L3+ promotion; requires genuine OOS shadow bar accumulation |
| **GAP-05** | **MEDIUM** | Derivatives (`D04` Options/Greeks/VolSurface/Futures rollover) and full `RG-01..RG-13` microservice boundaries are only partially represented | Futures/CFD/Spot FX work; options pricing & dealer exposure are missing |
| **GAP-06** | **LOW** | Frontend spans 19 `DeskTab` components (`src/App.tsx`); EADI 11-module target consolidation is still in progress | All desks functional; UX consolidation tracked separately |
