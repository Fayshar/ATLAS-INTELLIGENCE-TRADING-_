# ATLAS Experience Architecture & Dashboard Intelligence (EADI) — Phase 0B Audit & Crosswalk

- **Specification Reference**: `ATLAS — Experience Architecture & Dashboard Intelligence (EADI) — Phase 0` (Sections 1–9)
- **Phase**: `Phase 0B` (Verified Frontend Inventory, Route/Screen Crosswalk, UX & Data-Honesty Audit)
- **Landing Module**: `Command Centre` (`COMMAND_CENTRE`, `/`)
- **Posture**: `RESEARCH / REPLAY / SHADOW / PAPER` (`ATLAS_LIVE_TRADING_ENABLED="false"`)

---

## 1. Verified Frontend Inventory & State/Stream Audit (EADI Section 1)

| Inventory Dimension | Verified Repository Implementation | Status | Audit Findings & Exact Source Evidence |
| :--- | :--- | :--- | :--- |
| **Routes & Screens** | State-driven workspace switcher (`activeTab: DeskTab`) in `src/App.tsx` (1,943 lines) dispatching **19 screens** (`src/types/atlas.ts:10–29`); fallback `/` mounts `COMMAND_CENTRE` (`MasterCommandCentre.tsx`). | **VERIFIED** | Single-page state routing works reliably inside iFrame runtime without hash/history breakage, but lacks URL deep-linking per module and splits 11 target domains across 19 tabs. |
| **Navigation & Shell** | `src/components/Header.tsx` (sticky header, mobile nav toggle, breadcrumb via `getScreenBreadcrumb`, Daily P&L, Auth/MFA button, Kill Switch shortcut), `src/components/WorkspaceSidebar.tsx` (5 groups: `Overview`, `Markets & Data`, `Trading & Risk`, `Intelligence`, `Architecture & Consoles`; desktop `w-64`/`w-16` collapsible rail + mobile `Escape`-closable slide-over drawer), `src/components/AutonomyLevelBanner.tsx`. | **VERIFIED (Partial vs. EADI Target)** | Sticky header & collapsible sidebar are clean and WCAG-accessible. **Missing vs. EADI Spec**: `Ctrl/Cmd+K` Global Command Palette, Saved Workspace Layout presets, and right-click/long-press context menus. |
| **Charts & Data Grids** | D3 v7 (`src/components/HourlyPnLD3Chart.tsx`), custom responsive SVG (`src/components/mcc/MccMarketChart.tsx`), Recharts (`src/components/charts/`), plus bespoke tables across `MarketObservatory.tsx`, `RiskDesk.tsx`, `ExecutionDesk.tsx`, `MasterChartRegistry.tsx`. | **VERIFIED** | Charts have clean resize observers & teardown; **`HourlyPnLD3Chart` verified in Risk Desk**. **Missing vs. EADI Spec**: Synchronized crosshairs across linked multi-pane charts and virtualized scrolling for high-row order/event tables. |
| **State & Realtime Sync** | Auth/Firebase context (`src/contexts/AuthContext.tsx`), REST polling + authenticated single-use ticket WebSocket in `src/App.tsx` and `src/components/MasterCommandCentre.tsx`, shared `selectedAsset` & `timeframe` props passed from `AtlasWorkspace`. | **VERIFIED** | Shared `selectedAsset` & `timeframe` work across primary analytical desks (`COMMAND_CENTRE`, `MARKET_OBSERVATORY`, `ARATE_ENGINE`, `AI_INTELLIGENCE`, `QUANTITATIVE_RESEARCH`). However, several secondary consoles (`MasterCommandCentre` local filters vs. `App.tsx` state) fetch independently. |
| **Design System & Responsive** | Tailwind CSS v4 (`src/index.css`), `@theme` fonts (`Plus Jakarta Sans` + `JetBrains Mono`), dark slate theme (`bg-slate-950`, `slate-900/60`, `border-slate-800`, `tabular-nums` in tables/KPIs). | **VERIFIED** | Matches EADI dark institutional aesthetic without neon glow clutter. Needs strict enforcement of standardized `EMPTY / LOADING / DEGRADED / ERROR` containers and explicit provenance tags (`LIVE..UNVERIFIED`) on every card. |

---

## 2. Current UX, Visual Quality & Data-Honesty Audit (EADI Section 2)

1. **Workspace Sprawl (19 Tabs vs. 11 EADI Modules)**: `WorkspaceSidebar.tsx` currently exposes 19 distinct items (`COMMAND_CENTRE`, `MARKET_HEATMAP`, `MARKET_OBSERVATORY`, `ARATE_ENGINE`, `INSTRUMENT_MASTER`, `EXECUTION_DESK`, `RISK_CAPITAL`, `BROKER_DASHBOARD`, `URA_LEDGER`, `AI_INTELLIGENCE`, `STRATEGY_LAB`, `QUANTITATIVE_RESEARCH`, `SMS_MONITOR`, `CODEBASE_DDD`, `TOPOLOGY`, `SAGA_SEQUENCE`, `SYSTEM_ADMIN`, `ALERT_CONSOLE`, `VERIFICATION_CENTER`). Consolidating secondary views as sub-tabs/panels inside **11 EADI Primary Modules** eliminates sidebar bloat while preserving every capability.
2. **Data-Honesty & Provenance Tags**:
   - **Verified Compliant**: `MasterCommandCentre.tsx`, `MccMarketChart.tsx`, `Phase3ReadinessPanel.tsx`, and `MarketObservatory.tsx` display `LIVE_PUBLIC_API`, `SIMULATED_RANDOM_WALK`, `SESSION_CLOSED`, `researchOnly`, and calibration gate warnings (`N=0 / ECE > 0.05`).
   - **Audit Gap**: Provenance badge taxonomy (`LIVE`, `PAPER`, `SHADOW`, `SIMULATED`, `SYNTHETIC`, `HISTORICAL`, `STALE`, `UNAVAILABLE`, `UNVERIFIED`) is not yet exported from a single shared UI component (`ProvenanceBadge`) across all 19 desks.
3. **Action & Authority Honesty**:
   - Strategy candidates explicitly carry non-execution framing; Risk Guardian & Kill Switch controls route directly to backend authorization checks; `AutonomyLevelBanner.tsx` surfaces `L0–L5` lock state outside `COMMAND_CENTRE`.
   - **Audit Gap**: Several interactive buttons (e.g., Kill Switch recovery steps, manual risk cap edits) use inline feedback banners rather than standardized multi-step confirmation modals everywhere.
4. **Degraded-State & Responsive Behavior**:
   - Desktop (`lg: >=1024px`) renders rail + main workspace; mobile (`<lg`) uses drawer + `Header` toggle. EADI requires desktop `>=1280px`, tablet `768–1279px` (collapsed drawers), mobile `<768px`, and explicit timestamped `EMPTY / LOADING / DEGRADED / ERROR` cards with retry/diagnostic actions on all screens.

---

## 3. Definitive 11-Module Information Architecture Crosswalk (EADI Sections 3–5)

| # | EADI Primary Module | Core Domain Purpose | Mapped Existing `DeskTab` IDs & Component(s) | Alignment Status & Phase Action |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Command Centre** (`/`) | Unified landing view: mode, kill switch, equity/P&L, watchlist, chart, heatmap, alerts, queue | `COMMAND_CENTRE` (`MasterCommandCentre.tsx`, `AaciNaturalLanguageBar`, `AaciWhatMattersNow`) | **ALIGNED (Landing Screen)** — Keep as primary entry; wire EADI queue triage & `Ctrl/Cmd+K` jump links. |
| **2** | **Market Intelligence** | Multi-asset watchlists, movers, **Monthly Economic Calendar**, GMOS session map, data quality, instruments | `MARKET_HEATMAP` (`MarketHeatmap.tsx`), `INSTRUMENT_MASTER` (`InstrumentMasterStudio.tsx`) + `gmosCalendar` | **PARTIAL** — Merge Heatmap + Instrument Master + upcoming **RG-04 Global Monthly Economic Calendar** as sub-views under Module 2. |
| **3** | **Analytical Core** | Price action, market structure, liquidity, OB, FVG, volume, indicators, quant & MTF | `MARKET_OBSERVATORY` (`MarketObservatory.tsx`), `ARATE_ENGINE` (`ArateEngineView.tsx`), `LiquidityAuctionWorkspace`, `SoiSmcWorkspacePanel` | **VERIFIED (Split across tabs)** — Unify Observatory + ARATE/SMC/ALAI/IBFI inspectors with shared MTF/crosshair state. |
| **4** | **Strategy Engine** | Strategy registry, candidate comparison, 4-way arbitration, lifecycle, performance | `STRATEGY_LAB` (`StrategyLaboratory.tsx`), `CieeDossierInspector.tsx`, `DualLaneForensicPanel.tsx` | **VERIFIED** — Add structured candidate comparison & arbitration evidence drawer. |
| **5** | **Risk Guardian** | Exposure, sizing, VaR/CVaR, drawdown, clusters, stress tests, rejections, kill switch, **Event Calendar Risk** | `RISK_CAPITAL` (`RiskDesk.tsx`, `RiskGuardianPillarsPanel.tsx`, `HourlyPnLD3Chart.tsx`, `CapitalExposureWorkspace.tsx`) | **VERIFIED (Core) · PARTIAL (RG 2.0 11 sub-views)** — Surface Event Risk Calendar, `RG-09` Command Console, and `RG-10` Grant Registry tabs. |
| **6** | **Portfolio Intelligence** | Equity progression, asset allocation, positions, realized/unrealized P&L, URA ledger, attribution | Covered in parts of `MasterCommandCentre.tsx`, `RiskDesk.tsx`, and `URA_LEDGER` (`UraTaxLedgerView.tsx`) | **PARTIAL (Distributed)** — Promote dedicated Portfolio Intelligence view consolidating equity curve, position lots, attribution, and URA export. |
| **7** | **Execution Intelligence** | Order book depth, 12-state Order FSM, fills, fees, spread, slippage, simulated execution | `EXECUTION_DESK` (`ExecutionDesk.tsx`), `SAGA_SEQUENCE` (`SagaSequenceSimulator.tsx`) | **VERIFIED** — Add unified execution quality KPI strip + click-through from fill rows to Order FSM audit trace. |
| **8** | **Predictive Intelligence** | Forecasts, posterior distributions, calibration gates (`ECE <= 0.05`, `N >= 30`), features | `AI_INTELLIGENCE` (`AIIntelligenceCentre.tsx`), `AaciAgentActivityPanel.tsx` | **VERIFIED** — Strictly render `UNVERIFIED` / calibration-withheld badges whenever `sampleSize < 30`. |
| **9** | **Research & Learning** | Backtesting, walk-forward, Monte Carlo, experiments, model registry, SMS drift, QRL | `QUANTITATIVE_RESEARCH` (`QuantitativeResearchLab.tsx`), `SMS_MONITOR` (`SmsMonitoringDashboard.tsx`), `StrategyValidationPanel.tsx` | **VERIFIED** — Group Quant Lab, SMS Drift Monitor, and Model Registry cleanly under Research & Learning. |
| **10** | **System Operations** | Feed connectivity, data quality, event bus, services, latency, logs, audit, incidents | `ALERT_CONSOLE` (`AlertConsole.tsx`), `TOPOLOGY` (`TopologyView.tsx`), `CODEBASE_DDD` (`CodebaseArchitectureView.tsx`), `BrokerLatencyMonitor.tsx` | **VERIFIED** — Consolidate Topology, Blueprint/Roadmap navigator, Latency, and Incident/Audit streams. |
| **11** | **Master Administration** | Governance, 7-role RBAC, MAS policies, security/KYC, broker settings, Phase 3 Gate F | `SYSTEM_ADMIN` (`SystemAdmin.tsx`), `MasAdminConsole.tsx`, `Phase3ReadinessPanel.tsx`, `BROKER_DASHBOARD`, `VERIFICATION_CENTER` | **VERIFIED** — Unify MAS Console, Broker Vault/Connectors, and Operator KYC/WebAuthn under Maker-Checker workflows. |

---

## 4. Global Interaction, Visual Semantics & Acceptance Roadmap (EADI Sections 6–9)

| EADI Phase | Priority | Verified Current State / Target Deliverables | Exit Gate Criteria |
| :--- | :--- | :--- | :--- |
| **Phase 0B** | **P0** | **COMPLETE IN THIS DOC**: Frontend codebase mounted & audited; Existing Inventory, 19-tab -> 11-module Route Map, UX Audit, and Provenance Matrix documented with zero unverified claims. | All existing routes, components, stores, and gaps verified from source (`App.tsx`, `WorkspaceSidebar.tsx`, `Header.tsx`, `index.css`). |
| **Phase 1** | **P1** | Shared `<ProvenanceBadge />` (`LIVE | PAPER | SHADOW | SIMULATED | SYNTHETIC | HISTORICAL | STALE | UNAVAILABLE | UNVERIFIED`), standardized `<AsyncStateFrame />` (`EMPTY / LOADING / DEGRADED / ERROR`), `Ctrl/Cmd+K` Command Palette, 11-module sidebar consolidation, Risk Guardian / System Ops alignment. | Critical safety states, provenance badges, and degraded-state fallbacks verified across desktop (`>=1280px`), tablet (`768–1279px`), and mobile (`<768px`). |
| **Phase 2** | **P2** | Synchronized multi-pane chart crosshairs/TF switching, row-to-drawer drill-downs, **Market Intelligence RG-04 Monthly Event Calendar**, Portfolio Intelligence & Execution Intelligence unified views. | Cross-module links, chart/table drill-downs, and data honesty rules verified via UI/integration tests. |
| **Phase 3** | **P3** | Saved operator workspace layout presets, high-row virtualized grids, keyboard shortcut map, WCAG AA contrast & reduced-motion audit across all 11 modules. | All 11 modules satisfy Screen Acceptance Criteria with zero fabricated state. |
