# ATLAS Reproducible Setup Guide

This guide documents how to install, configure, run, and verify the ATLAS Command Centre from a clean workspace.

## 1. Prerequisites

- **Node.js:** `v20+` (verified on `v22.x`) & **npm:** `v10+`
- **Python:** `3.11+` (`python3-venv` / `pip`)
- **PostgreSQL:** `15+` & **Redis:** `7+` (or Docker Compose via `docker-compose.yml`)
- **Git:** `2.30+` (for repository history and baseline verification)

## 2. Clean Installation

```bash
npm install
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
```

## 3. Environment Configuration

Copy `.env.example` to `.env` (never commit `.env` or place real secrets in `.env.example` or `VITE_*` variables):

```bash
cp .env.example .env
```

Bootstrap PostgreSQL, Redis, and run Alembic migrations to head:

```bash
npm run infra:ensure
# Or manually:
npm run db:migrate
```

Or run the infrastructure stack with Docker Compose:

```bash
docker compose up -d postgres redis fastapi
```

Key environment variables (all sensitive tokens remain **strictly server-side**):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP + WebSocket port for Express + Vite |
| `FASTAPI_HOST` / `FASTAPI_PORT` | `127.0.0.1` / `8000` | FastAPI infrastructure & quant sidecar bind address |
| `FASTAPI_BASE_URL` | `http://127.0.0.1:8000` | Internal URL probed by Express `/api/ready` and `/api/fastapi/*` |
| `POSTGRES_HOST` / `POSTGRES_PORT` / `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | `127.0.0.1` / `5432` / `atlas` / `atlas` | PostgreSQL connection parameters for SQLAlchemy & Alembic |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_URL` | `127.0.0.1` / `6379` | Redis connection parameters |
| `ATLAS_STATE_PATH` | `.atlas-data/atlas-state.json` | Atomic local JSON persistence path |
| `ATLAS_AUTH_SECRET` | generated / dev secret | Server-side session & ticket HMAC secret |
| `ATLAS_LIVE_TRADING_ENABLED` | `"false"` | **Phase 0 Safety Lock** — disables live real-money order submission |
| `ATLAS_AUTO_PROBE_PUBLIC_ON_BOOT` | `"true"` | Probes public broker health endpoints on boot |
| `ALPACA_PAPER`, `BINANCE_USE_TESTNET`, `BYBIT_USE_TESTNET`, `OKX_USE_DEMO`, `OANDA_ENVIRONMENT`, `METAAPI_ENVIRONMENT`, `IBKR_PAPER` | paper / demo / practice | Forces sandbox/testnet endpoints for optional broker tests |
| `GEMINI_API_KEY` | optional | Server-side AI research memo key (never exposed to browser) |

## 4. Running the Application

### Development (Express + Vite Middleware on Port 3000 + Managed FastAPI Sidecar on Port 8000)

```bash
npm run dev
```

Or start FastAPI standalone:

```bash
npm run fastapi:dev
```

### Production Build & Start

```bash
npm run build
NODE_ENV=production npm start
```

## 5. Health, Readiness & Error-Contract Verification

With the server running on `http://127.0.0.1:3000` and FastAPI on `http://127.0.0.1:8000`:

```bash
# FastAPI liveness & readiness (PostgreSQL + Redis + Alembic head)
curl -s http://127.0.0.1:8000/api/health
curl -s http://127.0.0.1:8000/api/ready

# Express control-plane health, readiness, and FastAPI proxy checks
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/ready
curl -s http://127.0.0.1:3000/api/fastapi/ready

# Unknown API route must return coherent 404 JSON (never HTML)
curl -i http://127.0.0.1:3000/api/nonexistent-check
```

## 6. Automated Verification Suite

Run the full verification suite cleanly from the repository root:

```bash
# Python FastAPI, PostgreSQL, Redis, and clean-database Alembic tests
npm run infra:test

# TypeScript static typecheck
npm run lint

# Vitest unit, domain, security, API, and Phase 0 acceptance suite
npm test

# Firestore security rules static analysis
npm run lint:rules

# Production frontend bundle build
npm run build
```

## 7. Security & Operational Guarantees

- Frontend code never references server broker secrets or `VITE_` credential prefixes.
- `.gitignore` excludes `.env*` (except `.env.example`), `.venv/`, `node_modules/`, `dist/`, and `.atlas-data/`.
- Live real-money order submission paths remain disabled whenever `ATLAS_LIVE_TRADING_ENABLED !== "true"`.
