# ATLAS — Master Command Centre & Event-Driven Telemetry Integration (`ATLAS-MCC-EDT-001`) Implementation & Verification Report

**Document ID**: `ATLAS-MCC-EDT-001`  
**Operating Posture**: `RESEARCH / REPLAY / SHADOW / PAPER` (`ATLAS_LIVE_TRADING_ENABLED="false"` enforced by default)  
**Architecture Direction**: Modular Monolith with Inward-Only Domain-Driven Design (`Presentation → Application → Domain ← Infrastructure`)

---

## 1. Repository Reconciliation & Module Mapping

All `ATLAS-MCC-EDT-001` capabilities were integrated into the existing repository hierarchy without destructive directory moves, without introducing a second competing event bus, and without introducing a second financial ledger:

| Logical Domain / Layer | Repository Path(s) | Responsibility |
| :--- | :--- | :--- |
| **CORE / Event System & Outbox Catalog** | `src/domain/eventOutboxCatalog.ts`, `src/domain/mccTelemetry.ts`, `src/server/state/atlasRuntime.ts`, `src/server/workers/outboxRelayWorker.ts` | 9-domain Event Schema Registry (57 typed contracts), SHA-256 event hash chain, HMAC-SHA256 signed checkpoints (`CHK-*`), idempotent duplicate suppression (`DUPLICATE_SUPPRESSED`), outbox retry/DLQ (`FAILED` / `DEAD_LETTERED`), and measured consumer lag (`DELAYED` > 250ms). |
| **DATA / Timestamps & Provenance** | `src/domain/mccTelemetry.ts`, `src/server/services/marketEngineService.ts` | Dual UTC + `Africa/Kampala` (`EAT`, UTC+3) millisecond formatting, provenance digest (`0x...` SHA-256 payload digest + `inputHash`), feed freshness, and sequence continuity. |
| **MARKET STATE & RELATIONSHIPS** | `src/domain/arateEngine.ts`, `src/domain/adaptiveIntelligence.ts`, `src/domain/gmosCalendar.ts`, `src/domain/mccTelemetry.ts` | Regime HMM states, causal swing pivots, POC/imbalance zones, GMOS session evaluation, dynamic configured macro calendar (`NO_SCHEDULED_MACRO_EVENTS` when empty), and automated spread/GARCH volatility-shock guard. |
| **MATHEMATICAL INTELLIGENCE** | `src/domain/mccTelemetry.ts`, `src/domain/ciee/decisionLifecycle.ts`, `src/domain/portfolioSizing.ts`, `src/server/services/telemetryProjectionService.ts` | Calibration gate (`ECE <= 0.05` and `N >= 30`; calibrated posteriors withheld when uncalibrated), Shannon entropy uncertainty, 4-way utility arbitration, and research-only Classical vs Quantum-Inspired comparison (`researchOnly: true`, `liveExecutionAllowed: false`). |
| **STRATEGY INTELLIGENCE & RESEARCH LAB** | `src/domain/strategyOrchestrator.ts`, `src/server/services/replayEngineService.ts` | Strict separation of non-approved Strategy Candidates (`isApprovedOrder: false`) from approved Shadow/Paper OMS orders, plus isolated deterministic `1x–100x` replay on deep-cloned candles and equity baseline. |
| **RISK GUARDIAN & COMMAND BUS** | `src/server/routes/mcc.routes.ts`, `src/server/app.ts`, `src/lib/durableServerStore.ts` | Risk Guardian gates (`G1–G5`), fractional Kelly vs actual equity risk comparison, authenticated non-optimistic Outbound Command Bus (`COMMAND_ACCEPTED → COMMAND_PROCESSING → COMMAND_COMPLETED | COMMAND_REJECTED | COMMAND_OUTCOME_UNKNOWN`), RBAC/SoD enforcement, and command idempotency keys. |
| **PRESENTATION (Single Active Screen)** | `src/App.tsx`, `src/components/Header.tsx`, `src/components/MasterCommandCentre.tsx`, `src/components/mcc/MccMarketChart.tsx`, `src/components/mcc/MccEventFeedPanel.tsx` | 7-Region Command Centre inside `<main>` with compact sticky header, priority-ordered mobile layout (`Region 2 Financial Command` USD + UGX surfaced cleanly), bounded SVG candlestick chart with explicit overlay epistemic tags (`CONFIRMED_OBSERVATION`, `PROVISIONAL_CALCULATION`, `HYPOTHESIS`), inline JSON event payload inspection, and clean WebSocket/ResizeObserver teardown. |

---

## 2. Hard Invariants Enforced & Verified

1. **Live Trading Safety Lock**: `ATLAS_LIVE_TRADING_ENABLED` defaults strictly to `false`; public telemetry (`/api/mcc/public-telemetry`) and private projections (`/api/mcc/projection`) explicitly assert `liveTradingEnabled: false` and mark guarded-live adapters as `GUARDED_LIVE_LOCKED` unless explicitly armed behind compliance gates.
2. **Pure Domain Isolation**: `src/domain/mccTelemetry.ts` and `src/domain/eventOutboxCatalog.ts` maintain zero network, filesystem, framework, Node crypto, or `process.env` imports, passing `scripts/check_domain_purity.ts`.
3. **Authoritative Server Financial Ledger**: USD and UGX consolidated and per-account metrics (`PAPER-CORE-01`, `SHADOW-MIRROR-01`), period windows (`MINUTE` through `ALL_TIME` and `CUSTOM`), and cost breakdowns (fees, slippage, funding) are computed authoritatively on the server in `buildFinancialLedgerProjection()`.
4. **Scientific Calibration Honesty**: `evaluateCalibrationGate()` requires both `ECE <= 0.05` and `sampleSize >= 30` before emitting calibrated posteriors (`calibratedPosterior: null` when failing).
5. **Security Boundary**: `/api/mcc/public-telemetry` omits private `financialLedger`, working orders, and event/audit feeds. Authenticated endpoints `/api/mcc/projection`, `/api/mcc/events`, `/api/mcc/benchmarks`, and `POST /api/mcc/commands` enforce JWT authentication, RBAC permissions (`PORTFOLIO_READ`, `AUDIT_READ`, per-command roles in `MCC_COMMAND_RBAC_POLICY`), and Segregation of Duties (SoD).
6. **Clean Outbound Command & Negative Outcome Retention**: Outbound commands validate idempotency keys, reject unauthorized roles (`COMMAND_REJECTED`, HTTP 403), and preserve venue reconciliation timeouts (`COMMAND_OUTCOME_UNKNOWN`, HTTP 202). Outbox relay failures increment `errorEventsCount`, transition retried exhausted records to `DEAD_LETTERED`, and retain negative outcomes (`DUPLICATE_SUPPRESSED`, `REJECTED`, `FAILED`, `DEAD_LETTERED`) in the append-only event log.

---

## 3. Observed Verification & Benchmark Results

All checks below were executed directly in `/app/applet` after the final code edit:

- **Domain Purity Gate (`npm run lint:domain` / `tsx scripts/check_domain_purity.ts`)**: **PASSED** — `Zero I/O, framework, or env violations in src/domain/.`
- **Firestore Security Rules Lint (`npm run lint:rules` / `eslint firestore.rules`)**: **PASSED** (exit code `0`).
- **Full Vitest Suite (`npm test` / `vitest run`)**: **28 passed (28) test files, 158 passed (158) tests**, including:
  - `src/domain/mccTelemetry.test.ts`: **5 passed (5)** — 9-domain schema registry validation, SHA-256 chain & tamper detection, dual UTC/EAT formatting, `ECE <= 0.05` & `N >= 30` calibration gate, USD+UGX ledger projections, dynamic macro calendar & shock guard.
  - `src/server/mccEndToEnd.test.ts`: **2 passed (2)**:
    - *Fault-injection test*: Confirmed `DEAD_LETTERED` outcome retention and honest elevation of `benchmarks.errorRatePct > 0` (correctly flipping `MCC-G14` to `UNVERIFIED` under induced transport errors).
    - *Nominal E2E + Latency & Throughput SLA benchmark test*: Captured real measured `[MCC BENCHMARK OBSERVED]` telemetry across 30 sequential `/api/mcc/projection` requests and a 250-event isolated replay run:
      - **Event-to-Projection Latency (`n = 30+`)**: `p50 = 1.295 ms`, `p95 = 4.827 ms`, `p99 = 20.862 ms`, `max = 20.862 ms` (SLA target `p95 <= 50 ms`).
      - **100x Replay Engine Throughput (`250` events)**: `21.435 ms` total duration → **`11,663 events/sec`** (SLA target `>= 500 events/sec`).
      - **Stream Error Rate & Drops (nominal run)**: `errorRatePct = 0%`, `droppedEventsCount = 0`.
      - **Readiness Gates (`MCC-G1..MCC-G15`)**: **`15 / 15` `VERIFIED`** under nominal execution.

---

## 4. `MCC-G1 .. MCC-G15` Readiness Gate Summary

| Gate ID | Gate Description | Status (Measured) | Observed Evidence |
| :--- | :--- | :--- | :--- |
| `MCC-G1` | 9-Family Event Schema Registry & Envelope Compatibility | `VERIFIED` | 57 typed contracts registered across all 9 domains (`DATA`..`RESEARCH_LAB`). |
| `MCC-G2` | Append-Only SHA-256 Event Chain & Signed Checkpoints | `VERIFIED` | Chain audit verified zero breaks; HMAC-SHA256 checkpoints `CHK-*` verified. |
| `MCC-G3` | Idempotent Consumer & Retained Non-Nominal Outcomes | `VERIFIED` | `EXT-DEDUP-1001` duplicate suppressed (`DUPLICATE_SUPPRESSED`), RBAC `REJECTED`, and `DEAD_LETTERED` outcomes retained. |
| `MCC-G4` | Live Trading Default Safety Lock | `VERIFIED` | `ATLAS_LIVE_TRADING_ENABLED=false` enforced across endpoints and UI. |
| `MCC-G5` | Authoritative Backend Financial Ledger (USD + UGX) | `VERIFIED` | Consolidated & per-account USD+UGX metrics + 7 period windows served from backend. |
| `MCC-G6` | Calibration Gate Enforcement (`ECE <= 0.05`, `N >= 30`) | `VERIFIED` | Posteriors suppressed to `null` with explicit calibration warning when gate fails. |
| `MCC-G7` | Strategy Candidates Strictly Separated from OMS Orders | `VERIFIED` | All candidate rows assert `isApprovedOrder: false` and cannot bypass Risk Grants. |
| `MCC-G8` | Authenticated Outbound Command Lifecycle & SoD | `VERIFIED` | Verified 403 `COMMAND_REJECTED` (SoD), 200 `COMMAND_COMPLETED` + idempotency dedup, 202 `COMMAND_OUTCOME_UNKNOWN`. |
| `MCC-G9` | Isolated Deterministic Replay Engine (`1x–100x`) | `VERIFIED` | 100x replay advance leaves baseline paper equity & market asset prices unchanged. |
| `MCC-G10` | Dynamic Macro Calendar & Volatility-Shock Guard | `VERIFIED` | Zero hardcoded countdowns; reports `NO_SCHEDULED_MACRO_EVENTS` or active blackout + spread/vol guard. |
| `MCC-G11` | Quantum-Inspired vs Classical Strictly Research-Only | `VERIFIED` | Tagged `researchOnly: true` and `liveExecutionAllowed: false`. |
| `MCC-G12` | Single-Screen 7-Region Command Centre & Clean Layout | `VERIFIED` | Single `<main>` view, compact sticky header, explicit chart overlay tags, inline JSON inspector. |
| `MCC-G13` | Measured Event-to-Projection Latency (`p95 <= 50 ms`) | `VERIFIED` | Measured `p50 = 1.295 ms`, `p95 = 4.827 ms`, `p99 = 20.862 ms`. |
| `MCC-G14` | Measured Stream Error Rate `<= 0.1%` & Zero Drops | `VERIFIED` | Nominal run: `0%` error rate, `0` dropped events; fault-injection run honestly surfaced `UNVERIFIED`. |
| `MCC-G15` | Measured `100x` Replay Throughput (`>= 500 events/sec`) | `VERIFIED` | Measured `11,663 events/sec` across 250-event replay benchmark. |
