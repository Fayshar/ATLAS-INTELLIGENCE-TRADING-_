# ATLAS System Architecture (Current Implemented Baseline)

## 1. Topology Overview
ATLAS operates as a hybrid modular platform orchestrated by `server.ts` (Express HTTP + WebSocket control plane on port `3000`) paired with a Python FastAPI infrastructure sidecar (`backend/app/main.py` on port `8000`) backed by PostgreSQL 15, Redis 7, and Alembic schema migrations, serving a React + Vite Command Centre across 7 operational planes.

## 2. Codebase Layers
- **Presentation (`src/App.tsx`, `src/components/`)**: Operational desks covering Command Overview, Market Observatory & ARATE, AI & Total Market Intelligence, Strategy Lab, Risk & Compliance, Execution OMS, and System Governance.
- **Transport & Workers (`src/server/`)**:
  - `app.ts` & `middleware/securityHeaders.ts`: Security headers, JSON body guards, RBAC (`Owner/Developer`, `Trader`, `Analyst`) & MFA enforcement.
  - `routes/*.routes.ts`: 9 modular route files (`system`, `market`, `quant`, `intelligence`, `strategy`, `riskAndPaper`, `brokers`, `gemini`, `production`), including live FastAPI/PostgreSQL/Redis readiness probing and `/api/fastapi/*` proxy endpoints.
  - `services/`: `marketEngineService`, `quantIntelService`, `intelligenceDossierService`, `productionService`.
  - `websocket/marketStreamServer.ts`: Single-use ticket-authenticated WebSocket streaming ticks, ARATE state, private portfolio updates, and outbox notifications.
  - `workers/`: `marketLoopWorker.ts` (periodic engine ticks) and `outboxRelayWorker.ts` (async transactional outbox relay with 3-attempt dead-lettering).
- **Python Infrastructure & Migrations (`backend/`, `docker-compose.yml`, `scripts/ensure_infra.sh`)**:
  - `backend/app/main.py`: FastAPI application exposing `/api/health` and `/api/ready` (checking live PostgreSQL `SELECT 1`, Redis `PING`, Alembic head alignment, and Phase 0 live-lock state).
  - `backend/app/models.py` & `backend/alembic/versions/`: SQLAlchemy 2.0 ORM models and versioned Alembic migrations (`0001_initial_atlas_schema`) for `users`, `risk_authorizations`, `orders`, `fills`, `position_lots`, `audit_ledger`, `outbox_events`, and `concept_definitions`.
  - `backend/tests/test_phase0_infra.py`: Pytest suite verifying FastAPI probes, Redis roundtrips, and clean-database Alembic upgrades/downgrades.
- **Pure Domain Core (`src/domain/`)**: Zero-I/O deterministic engines:
  - `contracts.ts`: Canonical `v1.0` contracts & deterministic decision replay verifier.
  - `arateEngine.ts` & `quantAnalytics.ts`: Microstructure indicators, regime detection, freshness quarantine, L2 depth/OFI/VPIN, volatility surfaces.
  - `strategyOrchestrator.ts` & `strategyBacktester.ts`: Regime-aware strategies, no-trade policy, Projected PnL, walk-forward/Monte Carlo backtester.
  - `adaptiveIntelligence.ts`: Concept registry, competing-stance arbitration with hysteresis, intermarket divergence.
  - `totalMarketIntelligence.ts`: 12-domain evidence matrix, epistemic tags, contradiction detection, 3-level explanations, SHA-256 provenance.
  - `riskInvariants.ts` & `riskAuthorization.ts`: Independent 8-step pre-trade gate + single-use 30s authorization token + Kill Switch.
  - `paperTradingEngine.ts` & `brokerIntegration.ts`: Paper OMS, margin/lot accounting, broker routing gate, drop-copy reconciliation.
  - `auditChain.ts` & `eventOutboxCatalog.ts`: Tamper-evident SHA-256 hash-chained audit ledger and durable outbox catalog.
- **Persistence & External Connectors (`src/lib/`)**:
  - `durableServerStore.ts`: Atomic JSON file persistence (users, MFA, orders, fills, lots, limits, decisions, execution events, audit ledger, outbox, experiments).
  - `historicalDataStore.ts` & `marketDataConnectors.ts`: Public REST/WS feeds (Coinbase, Kraken, Yahoo) with disk caching and simulated fallback.
  - `aiProviderService.ts`: Server-side `@google/genai` wrapper strictly scoped to research/memo synthesis.

## 3. Verified Live vs. Simulated Boundaries
- **Live / Cryptographically Enforced**: PostgreSQL 15 relational schema & Alembic migrations, Redis 7 live cache/health, PBKDF2/scrypt password auth, TOTP MFA, RBAC permissions, SHA-256 hash-chained audit ledger & dossier provenance, 8-step Risk Authorization tokens, durable disk persistence, single-use WS tickets, optional public market data polling & Gemini research calls.
- **Simulated / Curated**: Seeded/random-walk fallback ticks when external feeds are offline, paper OMS L2 matching simulator, and curated reference fundamental/macro profiles in `totalMarketIntelligence.ts` (tagged `isSyntheticOrCurated: true`).
