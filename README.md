# ATLAS Command Centre

ATLAS is a multi-plane trading research, risk intelligence, and paper-execution command centre built on an Express TypeScript control plane (`server.ts` + WebSockets + Vite React 19 on `:3000`) paired with a Python FastAPI infrastructure sidecar (`backend/app/main.py` on `:8000`), PostgreSQL 15, Redis 7, and Alembic migrations.

> **Phase 0 Safety Posture:** Live real-money order submission is **hard-disabled** by default (`ATLAS_LIVE_TRADING_ENABLED="false"`). Only simulated paper execution (`PAPER_SIM`) and broker paper/sandbox testnets are active.

## Quick Start

See the full [Reproducible Setup Guide](docs/SETUP_GUIDE.md) for prerequisites, environment variables, verification commands, and baseline checks.

```bash
npm install
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
cp .env.example .env
npm run infra:ensure
npm run dev
```

Verify health and readiness:

```bash
curl -s http://127.0.0.1:8000/api/health
curl -s http://127.0.0.1:8000/api/ready
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/ready
```

Run verification:

```bash
npm run infra:test
npm run lint
npm test
npm run lint:rules
npm run build
```

## Key Documentation

- **System Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Phase 0 Discovery & Blueprint Crosswalk:** [docs/ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md](docs/ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md)
- **Canonical 10-Division `ATLAS/` Layout:** [ATLAS/README.md](ATLAS/README.md)
- **Phase 0–4 Delivery Roadmap:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Reproducible Setup Guide:** [docs/SETUP_GUIDE.md](docs/SETUP_GUIDE.md)
- **Phase 0 Acceptance & Exception Ledger:** [docs/PHASE_0_ACCEPTANCE.md](docs/PHASE_0_ACCEPTANCE.md)
- **Security Specification:** [security_spec.md](security_spec.md)
- **Canonical Data Contracts:** [docs/CANONICAL_DATA_CONTRACTS.md](docs/CANONICAL_DATA_CONTRACTS.md)
- **Total Market Intelligence Doctrine:** [docs/TOTAL_MARKET_INTELLIGENCE_DOCTRINE.md](docs/TOTAL_MARKET_INTELLIGENCE_DOCTRINE.md)
- **Fundamental Analysis Doctrine:** [docs/FUNDAMENTAL_ANALYSIS_DOCTRINE.md](docs/FUNDAMENTAL_ANALYSIS_DOCTRINE.md)
