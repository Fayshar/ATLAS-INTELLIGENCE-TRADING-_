# ATLAS Repository Baseline (`REPOSITORY_BASELINE.md`)

- **Audit Posture**: Read-Only Discovery & Structural Verification (Zero Functional Code Modified)
- **Project**: ATLAS — Advanced Trading & Analytical System
- **Owner / Governance Baseline**: `fayshar0092@gmail.com` · `PRIVATE_SINGLE_OWNER` · `ATLAS_LIVE_TRADING_ENABLED="false"`
- **Firestore Target DB ID**: `ai-studio-atlascommandcent-4b7010dd-b1f6-465f-b956-e3a43e7a33fc`
- **Reference Specifications**:
  - `/public/assets/aistudio/ATLAS_Master_System_Skeleton_a1c0f6e8.pdf` (Pages 1–19)
  - `/public/assets/aistudio/ATLAS_150-Lesson-to-Engineering_Master_Blueprint_424b5ff5.pdf` (Pages 1–31)

---

## 1. Verified Repository Scale & Inventory

| Layer / Root Folder | Verified File Count | Role in Current Codebase |
| --- | ---: | --- |
| `/src/` | ~243 | Primary TypeScript runtime: pure domain (`src/domain/`), Express backend (`src/server/`), infrastructure libs (`src/lib/`), React 19 UI (`src/components/`, `src/App.tsx`), contexts/types/data |
| `/ATLAS/` | 45 | 10-Division modular facade & governance layer (`ATLAS/core/`, `ATLAS/divisions/`, `ATLAS/intelligence/`, `ATLAS/governance/`, `ATLAS/infrastructure/`, `ATLAS/integrations/`, `ATLAS/apps/`, `ATLAS/tests/`) |
| `/backend/` | 18 | Python FastAPI / SQLAlchemy 2.0 / Alembic / Redis sidecar (`backend/app/*`, `backend/alembic/versions/*`, `backend/tests/*`) |
| `/bridge/` | 8 | Windows-side FxPro MetaTrader 5 strictly read-only telemetry daemon (`bridge/fxpro_mt5/*`) |
| `/docs/` | 21+ | Existing engineering doctrines, phase reports, specs, QRL & Fundamental Analysis doc suites |
| `/scripts/` | 3 | `check_domain_purity.ts`, `ensure_infra.sh`, `replayRunner.ts` |
| Root config & infra | 16 | `server.ts`, `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`, `eslint.config.mjs`, `firestore.rules`, `firebase-blueprint.json`, `firebase-applet-config.json`, `metadata.json`, `docker-compose.yml`, `Dockerfile`, `deploy/cloudrun-service.yaml`, `migrations/README.md`, `security_spec.md`, `README.md` |

---

## 2. Verified Application Entry Points (Preserved Authoritative)

1. **Node / Express HTTP + WebSocket Server & Vite Host**: `/server.ts` -> `/src/server/app.ts`
   - Listens on port `3000` (`PORT` env override).
   - Mounts Express JSON (`1mb`), security headers, rate limiter, `/api/v1/*` envelope middleware (`src/server/middleware/v1Envelope.ts`), auth routes (`src/lib/serverAuth.ts`), and **16 modular route groups**:
     `system`, `gemini`, `riskAndPaper`, `brokers`, `strategy`, `market`, `quant`, `intelligence`, `mas`, `production`, `mcc`, `verification`, `aaci`, `qrl`, `cloudAutonomy`, `fxproMt5`.
   - Attaches WebSocket server `/ws/market-stream` (`src/server/websocket/marketStreamServer.ts`) and background loops (`src/server/workers/marketLoopWorker.ts`, `outboxRelayWorker.ts`).
   - Optionally spawns Python FastAPI sidecar **only if** `.venv/bin/python` exists on disk.
2. **React 19 + Vite Frontend**: `/index.html` -> `/src/main.tsx` -> `/src/App.tsx`
   - 19 operational tabs (`DeskTab`) wired to Express REST/WS APIs and Firebase Auth (`src/contexts/AuthContext.tsx`, `src/lib/firebase.ts`).
   - Note: `src/App.tsx` directly imports `PnLForensicsEngine` from `ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.tsx`.
3. **Python FastAPI / PostgreSQL / Redis Sidecar (Optional / Unprovisioned in Container)**: `/backend/app/main.py`
   - Defines `/api/health`, `/api/ready`, SQLAlchemy 2.0 ORM models (`backend/app/models.py`), Alembic migrations `0001_initial_atlas_schema.py` & `0002_trading_intelligence_pillars.py`, and intelligence routes (`backend/app/intelligence_engine.py`).
   - Verified container state: **`.venv` is NOT present** (`no .venv` confirmed on disk), so FastAPI/Alembic/pytest runtime is **unverified in this environment**.
4. **Windows Read-Only FxPro MT5 Bridge Daemon**: `/bridge/fxpro_mt5/main.py`
   - Standalone Python collector posting HMAC-signed read-only Demo account/quote/position telemetry to `/api/brokers/fxpro-mt5/bridge/*`.
5. **ATLAS Surface Descriptors (Non-Entry Barrels)**: `/ATLAS/apps/{backend,frontend,workers}/index.ts`
   - Pure re-export descriptors pointing back to `/src/server/app.ts`, `/src/App.tsx`, and `/src/server/workers/*`. Preserved without replacing verified entry points.

---

## 3. Baseline Verification Command Evidence (Directly Observed)

| Command | Tool / Scope | Observed Result |
| --- | --- | --- |
| `npm run lint` | `tsc --noEmit` across workspace | **PASSED (exit 0)** |
| `npm run lint:domain` | `tsx scripts/check_domain_purity.ts` across `src/domain/**/*.ts` | **PASSED (exit 0)** — `Zero I/O, framework, or env violations in src/domain/.` |
| `npm run lint:rules` | `eslint firestore.rules` | **PASSED (exit 0)** |
| `npm test` | `vitest run` across `src/` & `ATLAS/tests/` | **PASSED (exit 0)** — **70 test files passed (70), 331 tests passed (331)** |
| Python / Alembic / Pytest (`npm run infra:test`) | `.venv/bin/pytest` | **UNAVAILABLE / UNVERIFIED** (`.venv` directory absent in container) |

---

## 4. Foundational Subsystems Verified on Disk

### 4.1 Persistence & Event Architecture
- **Active Node Runtime Storage**: `/src/lib/durableServerStore.ts` performs atomic JSON state persistence (`.atlas-data/atlas-state.json` + AES-256-GCM encrypted backup drills) alongside append-only pre-eviction archival (`/src/server/services/ledgerArchiveService.ts` -> `.atlas-data/ledger-archive.jsonl`) and historical candle store (`/src/lib/historicalDataStore.ts`).
- **Firestore Rules & Blueprint**: `/firestore.rules` and `/firebase-blueprint.json` define both `/users/{userId}/*` (4 subcollections) and Spec V1 11 `/Atlas/*` multi-tenant namespaces. Client wrapper lives at `/src/lib/atlasPersistence.ts`.
- **Event Catalog & Outbox**: `/src/domain/eventOutboxCatalog.ts` (44 entities), `/src/domain/mccTelemetry.ts`, `/src/server/workers/outboxRelayWorker.ts`.
- **PostgreSQL + Redis Sidecar**: `/backend/app/models.py`, `/backend/app/db.py`, `/backend/app/redis_client.py`, `/backend/alembic/versions/{0001,0002}*.py`, `/docker-compose.yml` exist on disk but are **not active** in Node preview persistence.

### 4.2 Security & Risk Guardian Spine
- **Asymmetric Cryptographic Risk Tokens**: `/src/lib/riskSigningAuthority.ts` implements ECDSA P-256 sign-only `RiskGuardianSigner` vs. public-key-only `ExecutionGatewayVerifier`, strictly isolated `PAPER_RESEARCH` vs. `LIVE_PRODUCTION` keyrings, key rotation/revocation, and 96-bit CSPRNG nonces.
- **Risk Authorization Pipeline**: `/src/domain/riskAuthorization.ts` enforces the 8-step pre-trade check, 7/8-state Risk Grant FSM, `evaluateFrictionGate` (`cR <= 0.10`), and single-use atomic nonce consumption (`verifyAndConsumeAuthorizationToken`).
- **Kill Switch FSM**: `/src/domain/killSwitchFsm.ts` implements `ARMED -> TRIGGERED -> RECOVERY_REQUIRED -> ARMED` while preserving working order IDs, revoking unconsumed grants, and requiring MFA + reconciliation before reset.
- **Execution Order FSM**: `/src/domain/orderLifecycleFsm.ts` implements a 12-state lifecycle blocking blind duplicate retries on `UNKNOWN` / `RECONCILIATION_REQUIRED`.
- **Auth, RBAC, KYC & Audit Chain**: `/src/lib/serverAuth.ts`, `/src/domain/authSecurity.ts`, `/src/lib/cryptoEnvelope.ts` (AES-256-GCM AAD KEK/DEK), `/src/domain/operatorVerification.ts`, `/src/domain/auditChain.ts` (SHA-256 hash chain).
- **Live Trading Safety Lock**: `ATLAS_LIVE_TRADING_ENABLED !== 'true'` enforced across `riskAuthorization.ts`, `brokerCapabilityRegistry.ts`, `brokerExecutionAdapters.ts`, `phase3Readiness.ts`, `ATLAS/governance/emergency_controls/index.ts`, and `/backend/app/config.py`.

### 4.3 Existing `ATLAS/` vs `src/` Organization Reality
- `ATLAS/` currently follows an earlier **10-Division Blueprint v1.0** (`01_MARKET_INTELLIGENCE..10_LEARNING_EVOLUTION`), mostly acting as barrel facades re-exporting from `/src/domain/*` and `/src/lib/*`, plus 7 dedicated modules/UI files (`centralOrchestrator.ts`, `intelligenceResult.ts`, `knowledgeGraph.ts`, `strategyLifecycle.ts`, `MathematicalCandleDecompositionEngine.ts`, `PnLForensicsEngine.ts`, `PnLForensicsEngine.tsx`) and 7 test suites under `ATLAS/tests/*`.
- Meanwhile, the newly attached specifications introduce a **14-Domain (`D01..D14`), 21-Family (`A01..A21`), 14-Phase (`PHASE_0..PHASE_14`)** target topology (`src/domain/<module>/`, `algorithms/<family>/`, `docs/{architecture,governance,algorithms,risk,markets,validation}/`, `research/`, `tests/*`).
- Preserving both without duplication or broken imports is the core structural reconciliation requirement documented in `ARCHITECTURE_GAP_ANALYSIS.md`.
