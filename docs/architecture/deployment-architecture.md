# ATLAS Deployment Architecture (`docs/architecture/deployment-architecture.md`)

- **Container & Build Targets**:
  - Primary Node/Vite Monolith: `/Dockerfile`, `package.json` (`npm run build` -> `vite build`, `npm start` -> `tsx server.ts`), Cloud Run manifest `/deploy/cloudrun-service.yaml`.
  - Multi-Service Compose Topology: `/docker-compose.yml` + `/backend/Dockerfile` (PostgreSQL 15 + Redis 7 + FastAPI `:8000` + Node `:3000`).
  - Firebase Firestore Config: `/firebase-applet-config.json`, `/firebase-blueprint.json`, `/firestore.rules`.
- **Current Environment Reality**:
  - Node Express + Vite dev/prod server runs directly on port `3000` backed by `.atlas-data/atlas-state.json` + `ledger-archive.jsonl`.
  - Python `.venv` / PostgreSQL / Redis sidecar is optional at runtime (`server.ts:48` skips spawn when `.venv/bin/python` is absent).
