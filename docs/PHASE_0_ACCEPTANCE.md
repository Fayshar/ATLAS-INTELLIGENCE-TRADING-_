# ATLAS Phase 0 Acceptance Checklist & Verification Matrix

**Evaluation Date:** 2026-11-19  
**Baseline Architecture:** Hybrid Express TypeScript Control Plane (`:3000`) + FastAPI Infrastructure Sidecar (`:8000`) + PostgreSQL 15 + Redis 7 + Alembic + React 19 Vite SPA ([`docs/ARCHITECTURE.md`](./ARCHITECTURE.md))  
**Exit Criterion:** Every required check passes with verified runtime and automated test evidence.

---

## 1. Acceptance Checklist Matrix (12 / 12 PASS)

| # | Phase 0 Requirement | Status | Verification Evidence |
| --- | --- | --- | --- |
| 1 | The actual ATLAS repository exists and matches the agreed structure. | **PASS** | Workspace matches `docs/ARCHITECTURE.md` (`server.ts`, `src/domain/`, `src/server/`, `src/components/`, `src/lib/`, `backend/`, `scripts/`, `docker-compose.yml`, `docs/`), with zero empty files or folders. |
| 2 | Architecture, security, domain and roadmap documents are present. | **PASS** | `docs/ARCHITECTURE.md`, `security_spec.md`, `docs/CANONICAL_DATA_CONTRACTS.md`, `docs/TOTAL_MARKET_INTELLIGENCE_DOCTRINE.md`, `docs/FUNDAMENTAL_ANALYSIS_DOCTRINE.md`, and `docs/ROADMAP.md` all present. |
| 3 | FastAPI starts and exposes working health and readiness endpoints. | **PASS** | `backend/app/main.py` starts via `uvicorn` (managed by `server.ts` or `npm run fastapi:dev` / `docker-compose.yml`) and exposes `GET /api/health` (`200 OK`) and `GET /api/ready` (`200 OK` when PostgreSQL + Redis + Alembic head pass, `503` otherwise), also proxied at `/api/fastapi/health` and `/api/fastapi/ready`. Verified via `curl` & `pytest` (`test_fastapi_health_and_ready_endpoints`, `test_fastapi_ready_returns_503_when_dependency_unavailable`). |
| 4 | The React frontend starts and communicates with the backend. | **PASS** | Vite React 19 UI mounts on port `3000`, CSP `frame-ancestors` allows preview hosts, and communicates with backend via REST (`/api/*`) and ticket-authenticated WebSocket (`/ws/market-stream`). |
| 5 | PostgreSQL and Redis run through the configured infrastructure. | **PASS** | Configured in `docker-compose.yml`, `.env.example`, and `scripts/ensure_infra.sh`. Live PostgreSQL 15 (`SELECT 1`) and Redis 7 (`PING` -> `PONG` + key roundtrip) run locally and pass `backend/tests/test_phase0_infra.py`. |
| 6 | Alembic can apply migrations to a clean database. | **PASS** | `backend/alembic.ini`, `backend/alembic/env.py`, and `backend/alembic/versions/` (`0001_initial_atlas_schema` -> `0002_trading_intel_pillars`) apply cleanly (`alembic -c backend/alembic.ini upgrade head`) to `atlas` and to a freshly created clean database (`atlas_clean_test` in `test_alembic_clean_database_upgrade_and_downgrade`), including reversible `downgrade base -> upgrade head`. |
| 7 | Backend and frontend tests execute successfully. | **PASS** | `npm run infra:test` (`pytest -c backend/pytest.ini backend/tests -v`), `npm test` (`vitest run`), `npm run lint` (`tsc --noEmit`), `npm run lint:rules`, and `npm run build` (`vite build`) all pass cleanly. |
| 8 | Configuration is environment-driven; secrets are not committed or exposed to the frontend. | **PASS** | `.env.example` defines all Node, FastAPI, PostgreSQL, Redis, and broker config keys with zero real secrets; `.gitignore` ignores `.env*`, `.atlas-data/`, and `.venv/`; `ugandaAndSecurity.test.ts` verifies zero secret strings or `VITE_*` leaks across frontend files and API responses. |
| 9 | API errors, logs and application startup are handled coherently. | **PASS** | Both Express (`src/server/app.ts`) and FastAPI (`backend/app/main.py`) enforce structured JSON error handling (`400`/`422`, `404 JSON`, redacted `500 JSON`); `server.ts` cleanly manages FastAPI sidecar startup, SIGINT/SIGTERM teardown, and secret redaction. |
| 10 | No mock functionality is represented as live market data or operational trading capability. | **PASS** | Public market feeds carry `LIVE_PUBLIC_API` (`LIVE PUBLIC`); random-walk fallbacks carry `SIMULATED_RANDOM_WALK` (`SIM`); Paper OMS & Topology labels explicitly state `PAPER / SANDBOX ONLY · LIVE ORDERS DISABLED` and `Express TS Control Plane`. |
| 11 | No live order-submission path is enabled. | **PASS** | `ATLAS_LIVE_TRADING_ENABLED` defaults to `"false"` across Express, FastAPI readiness checks, and `.env.example`. Three defense-in-depth layers enforce the lock (`brokers.routes.ts` blocks `GUARDED_LIVE_GATED` promotion, `riskAndPaper.routes.ts` returns `403 LIVE_TRADING_DISABLED`, `submitExternalBrokerOrder` rejects `!isSandboxOrPaper` without external dispatch). |
| 12 | A reproducible setup guide and baseline commit are available. | **PASS** | `README.md`, `docs/SETUP_GUIDE.md`, `docker-compose.yml`, and `scripts/ensure_infra.sh` document full clean-room setup/verification, and a clean Git baseline commit exists on `main` excluding secrets and runtime artifacts. |

---

## 2. Exception Status

**All Phase 0 acceptance checks (#1–#12) now PASS with zero open exceptions.** Previous provisional exceptions (`EXC-P0-01` FastAPI, `EXC-P0-02` PostgreSQL & Redis, `EXC-P0-03` Alembic clean-DB migrations) are fully implemented, started, and verified.
