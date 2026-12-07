# ATLAS Phase Dependency & Acceptance Matrix (`PHASE_DEPENDENCY_AND_ACCEPTANCE_MATRIX.md`)

Reconciles the **15-Phase Programme (`PHASE_0..PHASE_14`)**, **18-Tier Testing Hierarchy (`T01..T18`)**, **15 System-Wide Safety Invariants (`INVARIANT_01..15`)**, and **Autonomy Readiness Framework (`LEVEL_0_RESEARCH..LEVEL_5_EXPANDED_LIVE`)** from `ATLAS_150-Lesson-to-Engineering_Master_Blueprint` against verified repository reality.

---

## 1. Master Dependency Chain

```text
PHASE_0  (Discovery & Architecture Verification)        <-- CURRENT STRUCTURAL REORG FOCUS
  └─> PHASE_1  (Core Platform & Domain Foundation)
        └─> PHASE_2  (Security & Governance Foundation)
              └─> PHASE_3  (Persistence & Event Infrastructure: JSONL Verified; PG/Redis Pending)
                    └─> PHASE_4  (Market Data, Quality & RG-04 Event Calendar)
                          ├─> PHASE_5  (Core Market Intelligence: Structure, Auction, Liquidity, OFI)
                          ├─> PHASE_6  (Fundamental, Event & Intermarket Intelligence)
                          │     └─> PHASE_7  (Analytical Core: Stats, Bayes, Calibration, Uncertainty)
                          │           └─> PHASE_8  (Strategy Engine & Algorithm Registry)
                          │                 └─> PHASE_9  (Quantitative Validation: Walk-Forward, PBO, DSR, MC)
                          │                       ├─> PHASE_10 (Portfolio Intelligence & Sizing)
                          │                       └─> PHASE_11 (Independent Risk Guardian — Cross-Cutting Always Enforced)
                          │                             └─> PHASE_12 (Demo Execution & Broker Reconciliation)
                          │                                   └─> PHASE_13 (Learning & Controlled Adaptation)
                          │                                         └─> PHASE_14 (Integrated System Validation & Readiness)
```

> **Cross-Cutting Rule**: `PHASE_11` (Independent Risk Guardian) boundaries (`INVARIANT_01..15`) apply continuously across **all** phases and are never postponed until late development.

---

## 2. Phase Acceptance Status (Grounded in Repository Evidence)

| Phase | Name | Current Verified Status | Exit Gate Criteria Check | Blocking Items / Recommended Next Action |
| --- | --- | --- | --- | --- |
| **PHASE 0** | Repository Discovery & Architecture Verification | **IN PROGRESS (Audit & Reorg Complete Pending Sign-Off)** | Inventory, entry points, crosswalk, security/risk inspection, dependency map documented | Owner review of the 4 audit artefacts + structural completion report |
| **PHASE 1** | Core Platform & Domain Foundation | **VALIDATED (TS Runtime)** | `tsc`, `lint:domain`, contracts, error/logging/auth core tests pass (`331/331`) | Extract `algorithms/` contracts & harmonize enum aliases (`NO_TRADE` vs `NO-TRADE`) |
| **PHASE 2** | Security & Governance Foundation | **VALIDATED (TS Runtime)** | Owner isolation, 7-role RBAC, Step-Up MFA, WebAuthn KYC, AES-256-GCM vault, 10 MAS modules, live lock verified | Continuous enforcement; no self-approval allowed |
| **PHASE 3** | Persistence & Event Infrastructure | **IMPLEMENTED (TS JSONL) · UNVERIFIED (PG/Redis Cutover)** | Atomic JSON persistence, SHA-256 chain, outbox relay, `firestore.rules` pass; `backend/` `.venv`/PG/Redis unprovisioned | Provision `.venv` + PostgreSQL 15 + Redis 7 (`infra:ensure`) and verify `infra:test` + live PG writes |
| **PHASE 4** | Market Data & Quality | **IMPLEMENTED (Core) · PARTIAL (PIT Feeds & Durable Bar Store)** | Dual timestamps, closed-bar guard, monotonic seq, DST GMOS EAT calendar verified (`pidcpRegression.test.ts`) | Replace manual macro event list with live feed adapters & move bars from JSON (`MAX 240`) to durable TSDB/PG |
| **PHASE 5** | Core Market Intelligence | **VALIDATED (Core TS)** | SMC, MCDE, SOI, ALAI, IBFI, ARATE HMM posteriors, L2/OFI metrics verified | Split pure algorithms cleanly under `algorithms/` without duplicating `src/domain/` |
| **PHASE 6** | Fundamental, Event & Intermarket Intelligence | **PARTIAL** | `economicCalendar.ts`, `adaptiveIntelligence.ts` intermarket, `totalMarketIntelligence.ts` exist | Replace curated fundamental profiles (`isSyntheticOrCurated: true`) with live PIT macro & surprise feeds |
| **PHASE 7** | Analytical Core | **VALIDATED (Statistical Core)** | Welford, GARCH(1,1), OU, Kaufman ER, OLS/Ridge, PCA, Platt/PAVA, Jacobi PSD verified | Add dedicated Bayesian & ML feature-versioning registries where needed |
| **PHASE 8** | Strategy Engine & Algorithm Registry | **VALIDATED (TS Core)** | 11-step `decisionLifecycle`, CIEE `F01..F15`, 5 detectors, 5-state OB FSM, `formulaRegistry.ts` verified | Complete `A01..A21` Master Algorithm Registry linking all formulas & strategies |
| **PHASE 9** | Quantitative Research & Validation | **IMPLEMENTED (Engine) · PENDING EMPIRICAL DATA** | Purged walk-forward, CSCV PBO, DSR >= 0.95, MFE/MAE excursion labeler, QRL pass unit tests | Accumulate `N >= 30` genuine closed-bar OOS samples so calibration gates pass without synthetic inputs |
| **PHASE 10** | Portfolio Intelligence | **VALIDATED (Paper/Sandbox)** | FIFO lots, Ledoit-Wolf shrinkage, `0.25x` Kelly, CVaR/CDaR, USD+UGX treasury, URA tax ledger verified | Integrate live multi-factor stress tests & cross-horizon concentration under `RG-05` |
| **PHASE 11** | Independent Risk Guardian | **VALIDATED (v1.0) · IN PROGRESS (RG 2.0)** | ECDSA P-256 sign/verify separation, 96-bit nonces, 3-state Kill Switch, `cR <= 0.10` friction gate verified | Complete `RG-01..RG-13` service decomposition after Owner Section T approval |
| **PHASE 12** | Execution & Broker Integration | **VALIDATED (Paper + FxPro Demo Read-Only)** | 12-state Order FSM, `UNKNOWN` freeze, drop-copy reconciliation, FxPro D2 bridge (16 failure scenarios) verified | Exness/IBKR/OANDA/Binance remain sandbox-only; live routing hard-locked (`false`) |
| **PHASE 13** | Learning & Controlled Adaptation | **IMPLEMENTED (Proposal-Only)** | SMS 5-layer / 7-drift monitor, AACI read/propose supervisor, excursion labeler verified | Enforce shadow-vs-baseline evaluation + independent approval before any live promotion |
| **PHASE 14** | Integrated System Validation | **TESTING (Shadow / Paper)** | Release Gates A–F (`phase3Readiness.ts`), 7 runbooks, KMS/Backup/EAT load drills pass Vitest (`phase3ProductionHardening.test.ts`) | Multi-day shadow/sandbox soak, accountant URA sign-off, PG/Redis soak before `LEVEL_4_RESTRICTED_LIVE` review |

---

## 3. Global Testing Hierarchy (`T01..T18`) Coverage Snapshot

| Tier | Verification Mechanism in Repo | Current Status |
| --- | --- | --- |
| `T01` Static Analysis & Domain Purity | `scripts/check_domain_purity.ts` (`npm run lint:domain`) + `dependencyBoundariesAndLocks.test.ts` | **PASS** |
| `T02` Type Checking | `tsc --noEmit` (`npm run lint`) | **PASS** |
| `T03` Linting / Security Rules | `eslint firestore.rules` (`npm run lint:rules`) | **PASS** |
| `T04–T07` Unit, Domain, Contract, Integration | 70 Vitest suites / 331 tests across `src/` and `ATLAS/tests/` | **PASS** (`vitest run`) |
| `T08–T09` Property & Numerical Reference Tests | `formulaRegistry`, `masterFormulaRegister.test.ts`, `orderLifecycleFsm` property tests | **PASS** |
| `T10` Security Tests | `phase1Security.test.ts`, `brokerVaultAndGuardian.test.ts`, `fxproMt5Bridge.test.ts`, `operatorVerification.test.ts` | **PASS** |
| `T11–T12` Performance & Resilience / Chaos | `phase3ProductionHardening.test.ts`, `phase0Acceptance.test.ts`, `smsAndSagaAudit.test.ts` | **PASS (Simulated/Local)** |
| `T13–T16` Data Integrity, Backtest, Walk-Forward, Stress | `pidcpRegression.test.ts`, `strategyBacktester.test.ts`, `forensicBacktester.test.ts`, `researchDivisionWalkForward.test.ts` | **PASS (Unit/Replay)** |
| `T17–T18` E2E & Operational Acceptance | `mccEndToEnd.test.ts`, `l0ToL1Progression.test.ts`; **Python `infra:test` & multi-day live soak pending** | **PARTIAL (`backend/` unverified)** |

---

## 4. Recommended Next Development Phase (Subject to Owner Sign-Off)

1. **Immediate (Post-Structural Organization)**: Owner reviews the 4 audit artefacts and structural organization report (`docs/STRUCTURAL_COMPLETION_REPORT.md`).
2. **Next Technical Phase**: **Master Phase 3 & Phase 4 Closure (Infrastructure & Data Cutover)** — provision `.venv` + PostgreSQL 15 + Redis 7 (`scripts/ensure_infra.sh`), run `npm run infra:test` + `npm run db:migrate`, unify Node persistence repositories onto PostgreSQL, and connect verified live macro calendar + historical OHLCV storage while keeping `ATLAS_LIVE_TRADING_ENABLED="false"`.
