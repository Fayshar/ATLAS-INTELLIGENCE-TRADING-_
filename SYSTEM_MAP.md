# ATLAS System Map (`SYSTEM_MAP.md`)

Authoritative topological map connecting the live TypeScript/Node + Python runtime (`/server.ts`, `/src/`, `/backend/`, `/bridge/`), the 10-division monolith (`/ATLAS/`), and the 14-Domain / 21-Family Target Skeleton (`/docs/`, `/algorithms/`, `/research/`, `/tests/`).

---

## 1. Live Runtime Entry Points (Preserved Authoritative)

| Plane | Verified Entry Point | Runtime / Role |
| --- | --- | --- |
| **HTTP + WS Backend + Vite Host** | `/server.ts` -> `/src/server/app.ts` | Express on `:3000`, 16 `/api/*` & `/api/v1/*` route modules, `/ws/market-stream`, `marketLoopWorker.ts`, `outboxRelayWorker.ts` |
| **Web Command Centre SPA** | `/index.html` -> `/src/main.tsx` -> `/src/App.tsx` | React 19 + Vite UI across 19 `DeskTab`s + Firebase Auth (`src/contexts/AuthContext.tsx`) |
| **Python Infrastructure Sidecar** | `/backend/app/main.py` | Optional FastAPI on `:8000` (spawned only if `.venv/bin/python` exists); SQLAlchemy 2.0 + Alembic migrations (`0001..0002`) |
| **FxPro MT5 Windows Bridge** | `/bridge/fxpro_mt5/main.py` | Read-only Demo MT5 telemetry daemon posting HMAC-signed snapshots to `/api/brokers/fxpro-mt5/bridge/*` |

---

## 2. Structural Folder Crosswalk (No Broken Imports, Zero Omitted Work)

| Top-Level Folder | Contents & Authority |
| --- | --- |
| `/src/domain/` | **Pure Domain Core** (`npm run lint:domain` — zero I/O/env/framework imports): Contracts, Security, Risk Guardian, Order/KillSwitch FSMs, CIEE, MCDE, SOI, ARATE, Quant, Backtester, SMS, MAS, GMOS, Economic Calendar |
| `/src/server/` | Express transport layer: 16 route modules, middlewares (`apiRateLimiter`, `v1Envelope`, `asyncHandler`), 11 services, WebSocket server, workers, durable runtime state |
| `/src/lib/` | Infrastructure adapters: `serverAuth`, `riskSigningAuthority` (ECDSA P-256), `cryptoEnvelope`, `durableServerStore`, `brokerCredentialVault`, `brokerExecutionAdapters`, `marketDataConnectors`, `firebase` |
| `/src/components/` | React UI workspaces (`MasterCommandCentre`, `RiskDesk`, `ExecutionDesk`, `StrategyLaboratory`, `AIIntelligenceCentre`, `SmsMonitoringDashboard`, `UraTaxLedgerView`, etc.) |
| `/ATLAS/` | 10-Division modular monolith facade (`01_MARKET_INTELLIGENCE..10_LEARNING_EVOLUTION`), `AtlasCentralOrchestrator`, `IntelligenceResult`, `AtlasKnowledgeGraph`, `PnLForensicsEngine`, and 7 verification suites |
| `/backend/` | Python FastAPI, SQLAlchemy ORM, Alembic schema migrations, Redis health, and pytest suite (on disk; `.venv` pending in container) |
| `/bridge/` | Phase D2 FxPro MetaTrader 5 read-only Demo bridge & pytest failure-injection tests |
| `/docs/` | Reconciled architecture, governance, algorithms, risk, markets, validation, QRL, and Fundamental Analysis specs + 9.1–9.7 system flowcharts |
| `/algorithms/` | Target algorithm family directory tree mapped to `A01..A21` and `D01..D14` (structural crosswalk prior to code extraction) |
| `/research/` | Quantitative validation & research workspace descriptor linking QRL docs & forensic backtesters |
| `/tests/` | Unified `T01..T18` test hierarchy index cross-referencing active Vitest suites in `/src/` and `/ATLAS/tests/` plus `/backend/tests/` & `/bridge/` |
| `/scripts/` | Automation & static gates (`check_domain_purity.ts`, `ensure_infra.sh`, `replayRunner.ts`) |
