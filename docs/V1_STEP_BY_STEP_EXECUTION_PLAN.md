# ATLAS Master Specification V1 — Step-by-Step Execution Plan

- **Architecture Constraint**: Incremental evolution strictly within the existing repository layout (`src/domain/`, `src/server/`, `src/lib/`, `src/components/`, `src/types/`, `backend/`, `firestore.rules`, `firebase-blueprint.json`). **No greenfield rewrite.**
- **Safety Invariant Throughout All Phases**: `ATLAS_LIVE_TRADING_ENABLED="false"` (`L0` Shadow/Paper only) remains locked until Phase 3 Gate E sign-off. Every phase must keep `npm run lint`, `npm run lint:rules`, and `npm test` green.

---

## Phase 1 — Foundation, Purity, Cryptography & Deterministic FSM Spine (Spec Sec 10 #1–#15) [COMPLETED]

**Goal**: Make every trust boundary, cryptographic signature, FSM transition, and market-data timestamp strictly Spec-compliant before activating advanced intelligence.

1. **Step 1.1 — Pure Domain Enforcement & AST Lint Gate (`#1`)** — Implemented (`scripts/check_domain_purity.ts`, `npm run lint:domain`, `src/lib/brokerVerificationProbe.ts`).
2. **Step 1.2 — ACSA Cryptographic Spine (`#3`, `#4`, `SEC-001..SEC-020`)** — Implemented (`src/lib/cryptoEnvelope.ts`, `src/lib/riskSigningAuthority.ts` ECDSA P-256 + 96-bit CSPRNG nonces).
3. **Step 1.3 — Canonical Deterministic FSMs (`#5`, `#8`, `#9`, `#10`)** — Implemented (`src/domain/riskAuthorization.ts` 7-state grant FSM, `src/domain/orderLifecycleFsm.ts` 12-state Order FSM, `src/domain/killSwitchFsm.ts` 3-state Kill-Switch FSM).
4. **Step 1.4 — 7-Role RBAC, Multi-Org Schema & Separation of Duties (`#11`, `#12`)** — Implemented (`src/domain/authSecurity.ts`, `src/lib/serverAuth.ts`).
5. **Step 1.5 — Market Data Dual Timestamps, Closed-Bar Filter & Replay Runner (`#6`)** — Implemented (`src/domain/marketInfrastructure.ts`, `scripts/replayRunner.ts`).
6. **Step 1.6 — API `/api/v1` Envelopes, WS Security, Firestore `Atlas/` Rules & Fault-Injection Exit Gate (`#13–#15`)** — Implemented (`src/server/middleware/v1Envelope.ts`, `src/server/websocket/marketStreamServer.ts`, `firebase-blueprint.json`, `firestore.rules`, `src/server/workers/outboxRelayWorker.ts`, `src/domain/phase1ExitGate.test.ts`, `src/server/phase1Security.test.ts`).

---

## Phase 2 — Intelligence, Paper Operations & Evidence Loop (Spec Sec 10 2A–2G) [COMPLETED]

**Goal**: Implement the empirical quantitative engine, all 15 CIEE families, 5 detectors, 11-step decision lifecycle, risk sizing, Uganda URA ledger, SMS drift monitoring, MAS governance, and UI surfaces.

1. **Step 2A — Core ARATE & Quantitative Math (`src/domain/quantAnalytics.ts`, `arateEngine.ts`)** — Implemented (GARCH(1,1) + `σ_eff`, Kaufman ER, velocity Z-score, R/S + variance-ratio Hurst, `ln(2)/θ` OU half-life with warmup guards, causal pivots, `Markout_tau`, Almgren-Chriss impact, 3-state HMM posteriors).
2. **Step 2B — CIEE 15 Families, 5 Detectors, 5-State OB FSM & CIEEDossier (`src/domain/ciee/`)** — Implemented (`CIEE.F01`..`CIEE.F15` 9-state lifecycle, 5-state OB/Breaker FSM, 5 priority detectors, `CIEEDossier`, correlation de-duplication, Tiered HTF Bias Matrix).
3. **Step 2C — 11-Step Decision Lifecycle, Utility Arbitration & Forward Excursion Labeler** — Implemented (`src/domain/decisionLifecycle.ts`, `src/domain/excursionLabeler.ts`).
4. **Step 2D — Empirical Viability Gates, Friction Gate & Portfolio Risk Sizing** — Implemented (fail-closed sample guards, `cR <= 0.10`, `DSR >= 0.95`, `ECE <= 0.05`, CSCV PBO, Platt/PAVA, Ledoit-Wolf shrinkage, `<= 0.25x` fractional Kelly, Vol-Targeting, CVaR budget, Risk Guardian Gates G1–G5).
5. **Step 2E — Uganda EAT Protocol, GMOS Calendar & URA Tax Ledger** — Implemented (`src/domain/gmosCalendar.ts`, `src/domain/uraTaxLedger.ts`, CSV/PDF export endpoints).
6. **Step 2F — Strategy Monitoring System (`SMS`) & Master Administration System (`MAS`)** — Implemented (`src/domain/smsMonitor.ts`, `src/domain/masGovernance.ts`, `/api/v1/mas/*`).
7. **Step 2G — Command Centre UI Upgrades (`src/components/`)** — Implemented (`MasterChartRegistry.tsx`, `CieeDossierInspector.tsx`, `SmsTelemetryDashboard.tsx`, `MasAdminConsole.tsx`, `UraTaxLedgerView.tsx`).

---

## Phase 3 — Production Readiness, Infrastructure & Earned Autonomy (Spec Sec 10 3A–3E) [COMPLETED & LIVE-LOCKED]

**Goal**: Implement KMS/ECDSA key-ring hardening, encrypted DR backup/restore, EAT peak-load & runbook drills, Uganda compliance/URA sign-off, Spec Release Gates A–F evaluation, and evidence-gated earned autonomy promotion (`L0 -> L1 -> L2 -> L3+`).

1. **Step 3A — Security & KMS Red-Team Audit (`src/lib/cryptoEnvelope.ts`, `src/lib/riskSigningAuthority.ts`, `src/server/services/productionService.ts`)**:
   - Paper (`PAPER_RESEARCH`) vs Live (`LIVE_PRODUCTION`) key-ring scope isolation, KEK rotation, M-of-N cold recovery bundles, ECDSA P-256 key rotation & revocation, and 96-bit nonce replay rejection verified via `POST /api/production/phase3/kms-drill` and `src/server/phase3ProductionHardening.test.ts`.
2. **Step 3B — Execution Progression & Encrypted Disaster Recovery (`src/domain/phase3Readiness.ts`, `src/lib/durableServerStore.ts`, `src/server/routes/riskAndPaper.routes.ts`)**:
   - Enforces `STAGE_1_PAPER_SIM -> STAGE_2_IBKR_CME_PRIMARY -> STAGE_3_BINANCE_MAKER_ONLY` (blocking non-`postOnly` or `MARKET` orders on secondary `BINANCE` with `BINANCE_MAKER_ONLY_REQUIRED` after symbol verification).
   - Implements AES-256-GCM AAD-bound encrypted state backup export, tamper/wrong-org rejection, and verified restore (`POST /api/production/phase3/backup-drill`).
3. **Step 3C — EAT 15:00–20:00 Load Benchmark & 7 Operational Runbooks (`RB-01`..`RB-07`)**:
   - Sustained load benchmark (`POST /api/production/phase3/load-test`) verifying gateway P99 `< 5.0ms`, Risk Gate P99 `< 1.0ms`, and zero outbox dead letters.
   - Durable verification workflow for all 7 operational runbooks (`POST /api/production/phase3/runbooks/:runbookId/verify`).
4. **Step 3D — Uganda Legal, Compliance & Accountant URA Sign-Off (`POST /api/production/phase3/compliance`)**:
   - Tracks BoU Foreign Exchange Cap. 167, FX Amendment Act 2023, CMA 2025 personal-capital boundary, FIA VASP zero-P2P attestation, and step-up MFA-gated accountant URA Tax Ledger sign-off digest.
5. **Step 3E — Release Gates A–F, Evidence-Gated Earned Autonomy & Signed ADR Ledger (`POST /api/production/phase3/promote`, `src/components/Phase3ReadinessPanel.tsx`)**:
   - Evaluates Gates A–F (`evaluateReleaseGatesAtoF`) and emits SHA-256 checksummed `AdrPromotionRecord`s (`evaluateEarnedAutonomyPromotion`).
   - Enforces step-up MFA, dual-control separation of duties, quantitative empirical thresholds (`DSR >= 0.95`, `ECE <= 0.05`, `cR <= 0.10`, `PBO < 0.50`, `PSI <= 0.25`), and **strictly preserves `ATLAS_LIVE_TRADING_ENABLED="false"`** so `L3+` live real-money execution remains locked unless Gates A–E pass and explicit operator server configuration unlocks live mode.

### Latest Verification Baseline
- `npm run lint:domain` — PASS (0 violations in `src/domain/`).
- `npm run lint:rules` — PASS (`eslint firestore.rules`).
- `npm test` — PASS (`26/26` test files, `151/151` tests).
