# Document A — ATLAS Fundamental Analysis Repository Audit

**Document ID:** `ATLAS-FA-AUDIT-001`  
**Audit Target:** ATLAS Repository vs. Fundamental Analysis Doctrine v0.2 (`ATLAS-MI-FAD-001`)  
**Execution Mode:** Read-Only Technical Audit (Zero Application Code Modifications)  
**Verified Baseline:** `npm test` — **15 test files, 99 passing tests** | `npm run lint` (`tsc --noEmit`) — **0 errors** | `npm run build` (`vite build`) — **exit code 0**  
**Principle:** *No Shortcuts. No Blind Spots. Evidence Before Execution.*

---

## 1. Executive Summary

### 1.1 Overall Fundamental Analysis Readiness Today
**Verified Readiness Rating:** **Foundation Schemas Present / Runtime FA Pipeline ~15% Implemented (Pre-Production Curated Baseline)**

ATLAS possesses a strong, well-tested **domain-driven modular monolith** with deterministic risk gates, SHA-256 audit chaining, canonical v1.0 downstream contracts, and explicit disclosure flags (`isSyntheticOrCurated`). However, **live Fundamental Analysis per `ATLAS-MI-FAD-001 v0.2` does not yet operate in runtime**:

1. **Type-Only FA Contracts (`src/domain/contracts.ts`)**: `FundamentalObservationV1` (lines 175–201), `FundamentalEventRiskWindowV1` (lines 203–218), and `FundamentalDossierSectionV1` (lines 220–236) exist as TypeScript interfaces in `src/domain/contracts.ts`, but **zero runtime producers, zero ingestion connectors, zero persistence stores, and zero unit tests populate or consume them**.
2. **Curated Static Baseline Tables (`src/domain/totalMarketIntelligence.ts`)**: The only runtime fundamental/macro/geopolitical output today comes from `getInstrumentFundamentalsProfile` (lines 433–593) and `evaluateMacroGeopoliticalFactors` (lines 595–661), which return **curated static strings and hardcoded asset-class biases** (`NVDA`, `SPY`, Crypto, Forex, Commodities, `PRED-FED-RATE`).
3. **Critical Temporal & Freshness Defect**: `totalMarketIntelligence.ts` synthesizes `baselinePubIso = nowIso - 3600s` (line 437), `pubIso = nowIso - 1800s` (line 599), and hardcodes `ageSec: 1800` against an `86400s` SLA (lines 956, 979), causing static curated reference profiles to report `qualityState: 'VERIFIED'` (`FRESH`) at every evaluation. Prior hardening added `isSyntheticOrCurated: true` disclosure metadata (lines 960, 983), which prevents silent misrepresentation in provenance logs, **but the freshness math itself remains non-compliant with `FA-07` and `FA-23`**.
4. **Conflated Evidence vs. Interpretation**: `MacroGeopoliticalFactor` merges `OBSERVED_FACT` / `ESTIMATE` readings with directional `impactOnAsset` (`TAILWIND | HEADWIND`) and hardcoded numeric scores (`GOLD -> +0.35`, `isUsdQuote -> +0.38`) without separating immutable observations (`FundamentalObservationV1`) from assumptions, confounders, or invalidation rules (`FundamentalInterpretationV1`, which does not exist yet).
5. **No Point-in-Time Vintages, Event-Risk Gating, or Fundamental Connectors**: `src/lib/marketDataConnectors.ts` fetches only spot/L2 market data (Coinbase, Kraken, Frankfurter latest FX, Yahoo v8 chart). `src/lib/historicalDataStore.ts` caches OHLCV candles only. `src/domain/riskAuthorization.ts` enforces an 8-step independent pre-trade pipeline with single-use HMAC tokens, **but does not inspect `FundamentalEventRiskWindowV1`**.

### 1.2 Core Architectural Strengths Observed
- **Clean Pure Domain Separation (`src/domain/`)**: 16 pure domain modules with zero network I/O or Express imports, verified by 99 deterministic unit/integration tests.
- **Canonical Contracts & Replay Verification (`src/domain/contracts.ts`)**: `AtlasEventEnvelopeV1`, `EvidenceItemV1`, `ProvenanceRecordV1` (SHA-256), `TradeIntelligenceDossierV1`, `TradeDecisionV1` (`BUY | SELL | WAIT | NO_TRADE`), `RiskAuthorizationRecordV1`, `OmsExecutionEventBaseV1`, and `replayDecisionCorrelationChain()`.
- **Independent Risk Guardian (`src/domain/riskAuthorization.ts`)**: Strictly isolated 8-step pre-trade gate issuing 30s single-use signed tokens; Intelligence (`totalMarketIntelligence.ts`) cannot size positions or route orders.
- **Honest LLM Telemetry (`src/lib/aiProviderService.ts`)**: Wraps `@google/genai` with deterministic fallback and explicit `executionStatus: 'LIVE_GEMINI_VERIFIED' | 'DETERMINISTIC_FALLBACK'`, `isFallback`, `fallbackReason`, `sourceSnapshotId`, and `tokenUsage`.
- **Single-Process Modular Monolith (`server.ts` + `src/server/`)**: Clean Express HTTP + WebSocket runtime backed by atomic local durable JSON state (`.atlas-data/atlas-state.json`) and optional client-side per-user Firebase/Firestore sync (`src/lib/atlasPersistence.ts` + `firestore.rules`).

---

## 2. Complete Verified Repository File Inventory

> **Scope Note:** Every file below was directly inspected during this audit. Runtime database note: despite display labels referencing PostgreSQL/Timescale (`marketInfrastructure.ts`) and `firebase-blueprint.json`, the **verified server persistence engine is atomic local JSON (`durableServerStore.ts`)** paired with **client-side per-user Firestore (`atlasPersistence.ts`)**.

### 2.1 Entry, Config & Governance Docs

| File Path | Role / Key Exports | Dependencies | Persistence / External I/O | Status vs. FA Doctrine |
|---|---|---|---|---|
| `server.ts` | Boots Express app + HTTP + WS on port 3000; mounts Vite in dev | `src/server/app.ts`, `marketStreamServer.ts`, `marketLoopWorker.ts`, `outboxRelayWorker.ts` | Local disk state + public market WS/REST | **EXISTS AND ADEQUATE** (host runtime) |
| `package.json` | Dependencies (`express`, `ws`, `@google/genai`, `firebase`, `vitest`) & scripts | N/A | N/A | **EXISTS AND ADEQUATE** (no pg/redis/sqlite driver installed) |
| `.env.example` | `GEMINI_API_KEY`, `APP_URL` only | N/A | N/A | **EXISTS BUT INCOMPLETE** (no FRED/SEC/TE/EIA/CoinGlass env vars) |
| `firestore.rules` | Per-UID RBAC & validation rules for client Firestore collections | Firebase Auth claims | Firestore security rules | **EXISTS AND ADEQUATE** (no FA collections declared) |
| `firebase-blueprint.json` | Firestore schema blueprint (users, orders, strategies, risk_state, incidents, audit_logs, flags) | N/A | Blueprint doc | **EXISTS AND ADEQUATE** (out of scope for server FA store unless synced) |
| `docs/FUNDAMENTAL_ANALYSIS_DOCTRINE.md` | Existing `v0.3` summary draft aligned with `v1.0` contracts | References `contracts.ts` | Markdown doc | **EXISTS BUT INCOMPLETE** (high-level summary only; `v0.2` granular rules unimplemented) |
| `docs/TOTAL_MARKET_INTELLIGENCE_DOCTRINE.md` | 12-domain intelligence specification | References TMI | Markdown doc | **EXISTS AND ADEQUATE** |
| `docs/CANONICAL_DATA_CONTRACTS.md` | Specification for 6 canonical contracts | References `contracts.ts` | Markdown doc | **EXISTS BUT INCOMPLETE** (lacks `FundamentalInterpretationV1` spec) |
| `docs/ARCHITECTURE.md` | High-level modular monolith architecture | References `src/` | Markdown doc | **EXISTS AND ADEQUATE** |

### 2.2 Server Layer (`/src/server/`)

| File Path | Key Exports / Responsibilities | Key Dependencies | Consumers | External I/O / Persistence | FA Audit Status |
|---|---|---|---|---|---|
| `src/server/app.ts` | `createAtlasApp`, mounts 9 route modules, global API rate limiter, `/api/health` | `atlasRuntime.ts`, `src/server/routes/*` | `server.ts`, tests | In-memory + `durableServerStore` | **EXISTS AND ADEQUATE** |
| `src/server/state/atlasRuntime.ts` | Singleton runtime state, auth store, risk/paper state, market infra, `decisionsHistory`, outbox | `durableServerStore.ts`, `serverAuth.ts`, `mockMarketData.ts`, `mockInstrumentData.ts` | All routes, services, workers | `.atlas-data/atlas-state.json` | **EXISTS BUT INCOMPLETE** (no FA observations, source registry, vintages, or event-risk store) |
| `src/server/middleware/apiRateLimiter.ts` | Sliding-window IP rate limiting (`auth`, `gemini`, `write`, `general`) | Express `Request`/`Response` | `app.ts`, routes | In-memory window map | **EXISTS AND ADEQUATE** |
| `src/server/services/intelligenceDossierService.ts` | Computes live/curated `TradeIntelligenceDossier` + `TradeDecisionV1` per symbol | `totalMarketIntelligence.ts`, `quantAnalytics.ts`, `arateEngine.ts`, `contracts.ts` | `intelligence.routes.ts`, `strategy.routes.ts` | Reads `atlasRuntime`, appends `provenanceLedger` & `decisionsHistory` | **EXISTS BUT INCOMPLETE** (never populates `FundamentalObservationV1` or `FundamentalDossierSectionV1`) |
| `src/server/services/marketEngineService.ts` | Syncs live feeds (`marketDataConnectors`), runs ARATE snapshots, adaptive arbitration, regime ticks | `arateEngine.ts`, `adaptiveIntelligence.ts`, `marketInfrastructure.ts`, `marketDataConnectors.ts` | `marketLoopWorker.ts`, `market.routes.ts` | External price/FX HTTP polling | **EXISTS AND ADEQUATE** (price/L2 only; no fundamental ingestion loop) |
| `src/server/services/quantIntelService.ts` | Alpha signals, ensemble consensus, feature drift PSI, vol surface, correlation matrix | `quantAnalytics.ts`, `atlasRuntime` | `quant.routes.ts`, `intelligenceDossierService.ts` | Reads/mutates `quantIntelConfig` | **EXISTS AND ADEQUATE** (cross-asset correlation reusable; no FA priors) |
| `src/server/services/productionService.ts` | Chaos drills, circuit-breaker simulation, state checksum/recovery | `productionValidation.ts`, `auditChain.ts` | `production.routes.ts` | Persists `chaosDrills` | **EXISTS AND ADEQUATE** (no FA outage/quarantine drills yet) |
| `src/server/workers/marketLoopWorker.ts` | Periodic tick polling (`~3.5s`), ARATE + paper limit/TWAP slice execution | `marketEngineService.ts`, `paperTradingEngine.ts` | `server.ts` | Writes `atlas-state.json` | **EXISTS BUT INCOMPLETE** (no scheduled FA calendar / macro polling worker) |
| `src/server/workers/outboxRelayWorker.ts` | Polls durable `outboxEvents`, dispatches WS broadcasts, marks delivered | `atlasRuntime`, `marketStreamServer.ts` | `server.ts` | WS broadcast + durable state | **EXISTS AND ADEQUATE** (reusable for `FA_*` events) |
| `src/server/websocket/marketStreamServer.ts` | Authenticated/public WS tick, orderbook, execution, outbox event streaming | `ws`, `serverAuth.ts` | Frontend UI, `outboxRelayWorker` | WebSocket frames | **EXISTS AND ADEQUATE** |
| `src/server/routes/intelligence.routes.ts` | `GET /api/intelligence/dossier`, `GET /api/intelligence/provenance`, `GET /api/decisions` | `intelligenceDossierService.ts`, `contracts.ts` | `ExecutionDesk.tsx`, `AIIntelligenceCentre.tsx` | JSON API | **EXISTS BUT INCOMPLETE** (no `/api/fundamental/*` observation, event-risk, or source registry endpoints) |
| `src/server/routes/gemini.routes.ts` | `/api/gemini/status`, `/api/gemini/verify`, `/api/gemini/agent-reasoning` | `aiProviderService.ts`, `serverAuth.ts` | `AIIntelligenceCentre.tsx` | Calls Google `@google/genai` | **EXISTS BUT INCOMPLETE** (injects quant/L2 telemetry only; no FA observation IDs or extraction persistence) |
| `src/server/routes/quant.routes.ts` | `/api/quant/consensus`, alpha weights, drift, correlation matrix | `quantIntelService.ts`, `aiProviderService.ts` | Quant & AI UI | Calls `@google/genai` | **EXISTS AND ADEQUATE** |
| `src/server/routes/riskAndPaper.routes.ts` | Kill switch, risk limits, paper order pre-trade auth + execution, positions, fills | `riskAuthorization.ts`, `paperTradingEngine.ts`, `riskInvariants.ts` | `ExecutionDesk.tsx`, Risk UI | Mutates paper state + audit | **EXISTS BUT INCOMPLETE** (does not pass `FundamentalEventRiskWindowV1[]` into Risk Guardian) |
| `src/server/routes/strategy.routes.ts` | Strategy orchestration, candidate generation, backtesting (`/api/strategy/*`) | `strategyOrchestrator.ts`, `strategyBacktester.ts`, `historicalDataStore.ts` | Strategy Lab UI | Historical OHLCV HTTP + cache | **EXISTS BUT INCOMPLETE** (OHLCV backtest only; no PIT FA vintages) |
| `src/server/routes/system.routes.ts` | Auth, MFA, RBAC, `/api/system/overview` (explicitly marks `macroFeeds: 'SIMULATED_OR_PUBLIC'`) | `serverAuth.ts`, `auditChain.ts` | Auth UI, Admin UI | Local JSON auth store + Firebase token check | **EXISTS AND ADEQUATE** |
| `src/server/routes/market.routes.ts` | Live market snapshots, L2 books, ARATE metrics, feed status | `marketEngineService.ts`, `marketInfrastructure.ts` | Observatory UI | Reads `atlasRuntime` | **EXISTS AND ADEQUATE** |
| `src/server/routes/brokers.routes.ts` | Paper/testnet broker adapters, reconciliation, guarded dispatch | `brokerIntegration.ts` | Execution Desk | Simulated/paper broker adapters | **EXISTS AND ADEQUATE** |
| `src/server/routes/production.routes.ts` | Chaos drills, outbox/replay health, state integrity | `productionService.ts`, `contracts.ts` | Admin/Observability UI | Reads/mutates `chaosDrills` | **EXISTS AND ADEQUATE** |

### 2.3 Infrastructure & Persistence Layer (`/src/lib/`)

| File Path | Key Exports / Responsibilities | External I/O / Storage | FA Audit Status |
|---|---|---|---|
| `src/lib/durableServerStore.ts` | Atomic temp-write+rename JSON persistence (`.atlas-data/atlas-state.json`) | Local filesystem | **EXISTS BUT INCOMPLETE** (monolithic JSON file unsuitable for unbounded FA history/vintages without separate append store) |
| `src/lib/marketDataConnectors.ts` | Real HTTP connectors: Coinbase Spot, Kraken Spot, Frankfurter FX (`latest`), Yahoo v8 Chart (`NVDA`, `SPY`, `GC=F`, `CL=F`) | Public REST APIs (`fetch` with timeout) | **EXISTS BUT INCOMPLETE** (zero macro/calendar/SEC/COT/EIA/on-chain connectors; `PRED-FED-RATE` synthetic) |
| `src/lib/historicalDataStore.ts` | Fetches & caches OHLCV historical candles (Coinbase, Frankfurter timeseries, Yahoo v8) + deterministic PRNG fallback; SHA-256 checksum | Public REST + `.atlas-data/history-cache/` | **EXISTS BUT INCOMPLETE** (OHLCV only; zero point-in-time FA series or consensus snapshots) |
| `src/lib/aiProviderService.ts` | `@google/genai` wrapper (`DEFAULT_MODEL = 'gemini-4-hydrogen'`); strict fallback flag + token usage + `sourceSnapshotId` | Google Gemini API | **EXISTS BUT INCOMPLETE** (missing `promptVersion`, `inputEvidenceIds[]`, `outputHash`, schema validation, quarantine) |
| `src/lib/serverAuth.ts` | `scrypt` password hashing, HMAC-SHA256 JWT, TOTP MFA + backup codes, IP lockout, Firebase RS256 Google cert verification + Firestore REST role lookup | `.atlas-data`, Google X.509 cert endpoint, Firestore REST | **EXISTS AND ADEQUATE** |
| `src/lib/atlasPersistence.ts` | Client-side Firebase/Firestore sync per authenticated UID (`orders`, `risk_state`, `audit_logs`, `incidents`, `strategies`, `feature_flags`) | Firebase Firestore SDK | **EXISTS AND ADEQUATE** (separate client UI persistence; not server FA store) |
| `src/lib/apiClient.ts` | Frontend authenticated `fetch` wrapper with Bearer token + auto-refresh | HTTP `/api/*` | **EXISTS AND ADEQUATE** |
| `src/lib/firebase.ts` | Client Firebase initialization (`firebase-applet-config.json`) | Firebase SDK | **EXISTS AND ADEQUATE** |

### 2.4 Pure Domain Layer (`/src/domain/`)

| File Path | Key Exports / Responsibilities | FA Audit Status & Key Findings |
|---|---|---|
| `src/domain/contracts.ts` | `v1.0` Canonical Contracts + `FundamentalObservationV1`, `FundamentalEventRiskWindowV1`, `FundamentalDossierSectionV1`, `buildTradeDecisionV1`, `replayDecisionCorrelationChain` | **EXISTS BUT INCOMPLETE** — 3 FA interfaces exist as **unused type-only stubs**; missing `FundamentalInterpretationV1`, `FundamentalSourceRecordV1`, `ConsensusSnapshotV1`; `TradeIntelligenceDossierV1` omits `fundamentalSection`; uses `new Date().toISOString()` defaults (lines 81, 456, 653) |
| `src/domain/totalMarketIntelligence.ts` | 12-domain taxonomy, `getInstrumentFundamentalsProfile`, `evaluateMacroGeopoliticalFactors`, contradiction detector, 3-level explanations, `buildTradeIntelligenceDossier` | **EXISTS BUT INCOMPLETE / VIOLATIONS** — Static curated profiles, fabricated `nowIso - 3600s` / `1800s` timestamps passing SLA, hardcoded Gold/FX scores, `EpistemicStatus` missing `FORECAST`/`UNVERIFIED_CLAIM`/`STALE_CLAIM`/`CONTRADICTED_CLAIM`/`CURATED_BASELINE`, `Date.now()` fallback (line 664) |
| `src/domain/arateEngine.ts` | Real-time price/orderbook state, spreads, volatility regimes, feed quarantine | **EXISTS AND ADEQUATE** (technical/microstructure domain; separate from FA; has `Date.now()` defaults lines 290–291, 620) |
| `src/domain/adaptiveIntelligence.ts` | Cross-domain stance arbitration + `computeIntermarketSignals` (4 static pairs: `BTC/ETH`, `SPY/BTC`, `SPY/NVDA`, `EURUSD/GOLD`) | **EXISTS BUT INCOMPLETE** — Heuristic static reliability weights (`71.4%`, `74.2%`, lines 181–236); only 4 hardcoded cross-asset pairs |
| `src/domain/quantAnalytics.ts` | Alpha signals, `computeCrossAssetCorrelationMatrix`, drift PSI, vol surface | **EXISTS AND ADEQUATE** — Reusable quantitative correlation & drift engine (must not be duplicated by FA) |
| `src/domain/strategyOrchestrator.ts` | Generates `TradeCandidate` from ARATE + strategy templates + regime gates | **EXISTS BUT INCOMPLETE** — Does not consume `FundamentalDossierSectionV1` or condition weights on fundamental regime/surprise |
| `src/domain/strategyBacktester.ts` | Causal OHLCV backtester (`bars[0..t-1]`), walk-forward 70/30, Monte Carlo 1000x, SHA-256 bar checksum | **EXISTS BUT INCOMPLETE** — Price-only; zero point-in-time fundamental vintage filtering (`availableAtUtc <= t`) |
| `src/domain/riskAuthorization.ts` | Independent 8-step pre-trade gate + 30s single-use HMAC-signed token (`ShortLivedAuthorizationToken`) | **EXISTS BUT INCOMPLETE** — No Step 9 / event-risk gate checking `FundamentalEventRiskWindowV1` (pre-event throttle, active block, post-event cooldown) |
| `src/domain/riskInvariants.ts` | `SYMBOLOGY_CROSSWALK` (9 symbols + aliases), VaR, leverage, margin, concentration invariants | **EXISTS AND ADEQUATE** — Reusable canonical symbology crosswalk foundation; needs FA issuer/macro entity mapping extension |
| `src/domain/paperTradingEngine.ts` | Paper OMS, FIFO/avg tax lots, limit/TWAP slices, kill switch enforcement | **EXISTS AND ADEQUATE** (strictly downstream of Risk Guardian) |
| `src/domain/brokerIntegration.ts` | Paper/testnet broker adapters & position reconciliation | **EXISTS AND ADEQUATE** (contains `Date.now()` / `Math.random()` in ID builders) |
| `src/domain/auditChain.ts` | `sha256Hex` + tamper-evident chained ledger | **EXISTS AND ADEQUATE** (reusable for FA provenance & interpretation hash chaining) |
| `src/domain/authSecurity.ts` | Operator RBAC (`ADMIN`, `TRADER`, `RISK_OFFICER`, `AUDITOR`, `VIEWER`) | **EXISTS AND ADEQUATE** (needs explicit permission guard for FA source/override routes) |
| `src/domain/eventOutboxCatalog.ts` | Event types & outbox envelope base | **EXISTS BUT INCOMPLETE** — No `FA_*` event types (`FA_OBSERVATION_RECORDED`, `FA_EVENT_WINDOW_ACTIVE`, etc.) |
| `src/domain/marketInfrastructure.ts` | S4 price-collar quality gate, `TIMESCALE_PARTITIONS` metadata | **EXISTS AND ADEQUATE** (note: `TIMESCALE_PARTITIONS` is static display metadata, not real DB DDL) |
| `src/domain/productionValidation.ts` | Chaos drill templates & verification | **EXISTS AND ADEQUATE** |

### 2.5 Frontend & Data Files Inspected

- `src/data/mockInstrumentData.ts`: Defines the **9 canonical instruments** (`BTC/USD`, `ETH/USD`, `EUR/USD`, `USD/JPY`, `NVDA`, `SPY`, `GOLD`, `CRUDE-WTI`, `PRED-FED-RATE`) with alias types (`ISIN`, `CUSIP`, `FIGI`, `FEED_TICKER`, etc.).
- `src/data/mockMarketData.ts`: Initial seed market snapshots, orderbooks, and 5 strategies.
- `src/types/atlas.ts`: Frontend UI types (`MarketAsset`, `Order`, `CanonicalInstrument`, `Strategy`, `AuditRecord`, etc.).
- `src/components/AIIntelligenceCentre.tsx` & `src/components/ExecutionDesk.tsx`: Poll `/api/intelligence/dossier` and `/api/intelligence/provenance` every 3.5s–6s and `/api/gemini/agent-reasoning`; render `isSyntheticOrCurated` badges and dossier fields.

---

## 3. Detailed Capability Audit (Areas A–M)

### Area A — Source Registry, Authority & Governance (`FA-08`, `FA-16`, `FA-22`)
- **Status:** **MISSING**
- **Verified Evidence:**
  - `src/domain/contracts.ts:178-181,189` defines `sourceId`, `upstreamOriginId`, `provider`, `isSingleAuthoritativeSource` on `FundamentalObservationV1`, and `src/domain/totalMarketIntelligence.ts:116` has string `sourceIdentity`.
  - However, **no source registry store, metadata schema, authority tier enum, licensing/redistribution metadata, retention policy, or origin-deduplication check exists anywhere in `src/`**.
  - `src/domain/totalMarketIntelligence.ts:446-580` uses unvalidated free-text strings (`'SEC 10-Q + Street Consensus Registry'`, `'Fed / ECB / BoJ Official Policy Rates'`, `'On-Chain Glassnode/Telemetry Adapter'`).
- **Gap:** Any two feeds redistributing BLS CPI or Fed funds data would appear as two independent confirmations without `upstreamOriginId` resolution.

### Area B — Fundamental Data Ingestion & Normalization (`FA-01`, `FA-03`, `FA-20`)
- **Status:** **MISSING** (Market price ingestion **EXISTS AND ADEQUATE** in `src/lib/marketDataConnectors.ts`; zero fundamental connectors exist)
- **Verified Evidence:**
  - `src/lib/marketDataConnectors.ts` (400 lines) only polls spot prices/L2 books from Coinbase, Kraken, Frankfurter (`api.frankfurter.app/latest`), and Yahoo Chart v8.
  - `src/server/routes/system.routes.ts:121` explicitly flags `macroFeeds: 'SIMULATED_OR_PUBLIC (Macro Benchmarks)'`.
  - No scheduled economic calendar polling, no unscheduled breaking-news/policy webhook/poll path (`FA-20`), no raw-vs-normalized unit conversion (`bp` vs `%`, `USD millions` vs `USD`, annualized vs QoQ), and no raw payload hash archival.

### Area C — Quality Assessment, Provenance, Freshness & Epistemic Status (`FA-02`, `FA-07`, `FA-11`, `FA-16`, `FA-23`)
- **Status:** **EXISTS BUT INCOMPLETE** (Provenance hashing exists; epistemic enum & freshness checks are broken/incomplete for FA)
- **Verified Evidence:**
  - **Strength:** `src/domain/contracts.ts` (`canonicalPayloadDigest`, `EvidenceItemV1`, `ProvenanceRecordV1`) and `src/domain/auditChain.ts` (`sha256Hex`) provide cryptographically strong SHA-256 provenance hashing. `isSyntheticOrCurated` is tracked and displayed.
  - **Defect 1 (Timestamp Fabrication):** `totalMarketIntelligence.ts:437,599,956,979` sets `publishedAtIso = nowIso - 3600s` or `nowIso - 1800s` and hardcodes `ageSec: 1800` inside `buildTradeIntelligenceDossier`, guaranteeing curated strings pass `freshnessSlaSec: 86400` with `qualityState: 'VERIFIED'`.
  - **Defect 2 (Epistemic Enum Drift):** `totalMarketIntelligence.ts:32-38` defines `EpistemicStatus = 'OBSERVED_FACT' | 'MODEL_OUTPUT' | 'ESTIMATE' | 'INTERPRETATION' | 'HYPOTHESIS' | 'UNKNOWN'`. It lacks `FORECAST`, `UNVERIFIED_CLAIM`, `STALE_CLAIM`, `CONTRADICTED_CLAIM`, and `CURATED_BASELINE`. Meanwhile `contracts.ts:533` assigns `epistemicStatus: 'INTERPRETATION'` to contradiction outputs, and `totalMarketIntelligence.ts:500-502` marks static strings as `'OBSERVED_FACT'`.
  - **Defect 3 (No Temporal Plausibility Gate):** No check enforces `occurredAtIso <= publishedAtIso <= retrievedAtIso <= recordedAtIso`, nor rejects future publication timestamps or post-cutoff observations (`FA-07`).

### Area D — Point-in-Time History, Revision & Consensus Management (`FA-05`, `FA-10`, `FA-17`, `FA-19`)
- **Status:** **MISSING**
- **Verified Evidence:**
  - `src/lib/historicalDataStore.ts` stores daily OHLCV bars only (`bars[]`) with SHA-256 bar checksums.
  - `src/domain/strategyBacktester.ts` slices `bars.slice(0, i + 1)` to prevent price look-ahead bias, **but contains zero fundamental series, zero release calendars, zero revision vintages (`initial -> first_revision -> final`), and zero `consensusCapturedAtIso` snapshots**.
  - `durableServerStore.ts` has no append-only vintage table. Storing all macro/corporate revisions inside `.atlas-data/atlas-state.json` (which rewrites the full JSON snapshot on every save) would cause O(N) serialization latency and disk bloat.

### Area E — Macroeconomic, Monetary & Rates Analysis (`§4.1–§4.3`, `§18.1–§18.2`)
- **Status:** **EXISTS BUT INCOMPLETE**
- **Verified Evidence:**
  - `totalMarketIntelligence.ts:519-543,595-661` describes real yields (`10Y TIPS 1.98%`), Fed/ECB/BoJ policy rate differentials (`-125 bps`, `+425 bps`), M2 balance-sheet impulse, and OECD PPP offsets, **but all values are hardcoded static strings inside `getInstrumentFundamentalsProfile` and `evaluateMacroGeopoliticalFactors`**.
  - `totalMarketIntelligence.ts:610-641` applies static hardcoded asset-direction rules (`isUsdQuote -> +0.38`, `GOLD -> +0.35`), violating `§14.2` (regime-conditioned relationships rather than fixed directional mappings).

### Area F — Economic Surprise Analysis (`§4`, `§6`, `FA-05`)
- **Status:** **MISSING**
- **Verified Evidence:** No surprise engine exists (`(actual - consensus) / stdDev`, directionality, revision-adjusted surprise, or persistence/decay over time). Line `totalMarketIntelligence.ts:556` only contains a static string `'-2.4M bbl Draw vs +0.6M Est'`.

### Area G — Instrument-Specific & Cross-Asset Analysis (`FA-06`, `§7.5–§7.8`)
- **Status:** **EXISTS BUT INCOMPLETE** (Reusable cross-asset correlation exists in `quantAnalytics.ts`; fundamental asset-class models missing)
- **Verified Evidence:**
  - **Reusable:** `quantAnalytics.ts` implements `computeCrossAssetCorrelationMatrix` over real/cached return series. `riskInvariants.ts` defines `SYMBOLOGY_CROSSWALK` for all 9 assets. `totalMarketIntelligence.ts:451-584` explicitly implements `notApplicableMetrics` per asset class (e.g., excluding P/E for `BTC/USD` and `EUR/USD`), which satisfies non-applicability discipline (`FA-06`).
  - **Incomplete:** `adaptiveIntelligence.ts` (`computeIntermarketSignals`) checks only 4 hardcoded pairs (`BTC/ETH`, `SPY/BTC`, `SPY/NVDA`, `EURUSD/GOLD`). Cross-asset fundamental transmission mechanisms (real yields -> Gold/Duration Equities; USD/DXY -> EM/Commodities) are narrative text only.

### Area H — Corporate, Crypto, Physical Commodities & Positioning (`§4.5–§4.9`, `§18.3–§18.5`)
- **Status:** **MISSING** (Represented only by static text labels in `totalMarketIntelligence.ts`)
- **Verified Evidence:**
  - Corporate (`NVDA`, `SPY`): No SEC EDGAR XBRL ingestion, no EPS/FCF/margin/leverage computation, no earnings/guidance revision tracking.
  - Physical Commodities (`GOLD`, `CRUDE-WTI`): No EIA petroleum inventory feed, no COMEX/WGC reserve data, no futures curve term-structure fundamental ingestion (only Yahoo `GC=F` / `CL=F` spot price).
  - Crypto Fundamentals (`BTC/USD`, `ETH/USD`): No ETF flow, on-chain issuance/burn/exchange-reserve, or stablecoin supply ingestion.
  - Positioning (`COT`, options skew, ETF flows): Static placeholders (`+11.4%`, `75.8%`) in `totalMarketIntelligence.ts:500,578`; no CFTC COT parser or empirically validated crowding reflexivity model.

### Area I — News, Geopolitical Intelligence & LLM Governance (`FA-12`, `FA-20`, `§4.8`)
- **Status:** **EXISTS BUT INCOMPLETE** (Gemini governance shell exists; FA extraction & provenance binding missing)
- **Verified Evidence:**
  - **Verified (`src/lib/aiProviderService.ts`):** Enforces explicit `executionStatus: 'LIVE_GEMINI_VERIFIED' | 'DETERMINISTIC_FALLBACK'`, `isFallback`, `fallbackReason`, `sourceSnapshotId`, `tokenUsage`, `latencyMs`. Never silently simulates an LLM call.
  - **Gaps vs. `FA-12`:**
    1. Does not record `promptVersion`, `inputEvidenceIds[]`, `outputHash` (SHA-256 of raw response), or schema validation status.
    2. `gemini.routes.ts` injects ARATE microstructure & quant telemetry only — it does **not** receive `FundamentalObservationV1` or `FundamentalEventRiskWindowV1` records.
    3. No structured news/policy extraction pipeline exists to turn unscheduled central-bank statements/news into `UNVERIFIED_CLAIM` / `INTERPRETATION` records quarantined until corroborated or validated.

### Area J — Event-Risk Windows & Risk Guardian Integration (`FA-15`, `FA-20`, `§2.2`)
- **Status:** **MISSING** (Risk Guardian exists and is strong, **but has zero awareness of fundamental event risk**)
- **Verified Evidence:**
  - `src/domain/contracts.ts:203-218` defines `FundamentalEventRiskWindowV1` with `preEventStartIso`, `activeStartIso`, `activeEndIso`, `postEventEndIso`, `eventPath: 'SCHEDULED' | 'UNSCHEDULED'`, `clusterId`.
  - `src/domain/riskAuthorization.ts:10-19` defines exactly 8 steps (`IDENTITY_AND_STRATEGY_PERMISSION` through `EXCHANGE_HEALTH_AND_ORDER_FILTERS`). **It never receives or evaluates `FundamentalEventRiskWindowV1`**.
  - `totalMarketIntelligence.ts` lists `upcomingCatalysts` only as human strings (`'T+14d'`, `'T+6d'`), impossible for Risk Guardian to evaluate programmatically.

### Area K — Dossier Contract, Abstention & Strategy Integration (`FA-13`, `§1.2`, `§15`)
- **Status:** **EXISTS BUT INCOMPLETE**
- **Verified Evidence:**
  - `contracts.ts` defines `TradeDecisionV1` (`BUY | SELL | WAIT | NO_TRADE`), `buildTradeDecisionV1`, `FundamentalDossierSectionV1`, and `replayDecisionCorrelationChain()`.
  - `totalMarketIntelligence.ts` computes `ABSTAIN_NO_ACTION` when required domain evidence is stale/missing/conflicting and runs `ContradictionFinding[]`.
  - **Gaps:** `TradeIntelligenceDossierV1` (lines 242–250) **does not include a `fundamentalSection?: FundamentalDossierSectionV1` field**. `strategyOrchestrator.ts` does not consume `FundamentalDossierSectionV1`, and `buildTradeDecisionV1` maps only `dossier.evidenceMatrix` items without binding `FundamentalObservationV1` / `FundamentalInterpretationV1` IDs.

### Area L — Validation, Calibration, Monitoring & Attribution (`FA-14`, `§13`, `§16–§17`)
- **Status:** **MISSING** (Drift PSI for quant features exists in `quantAnalytics.ts`; zero FA validation/calibration)
- **Verified Evidence:**
  - Confidence percentages in `totalMarketIntelligence.ts` and `adaptiveIntelligence.ts` (`71.4`, `74.2`) are static heuristics rather than empirically calibrated probabilities (no Brier score, reliability curve, out-of-sample regime hit rate, or decay-curve half-life validation).
  - No attribution module attributes realized PnL back to fundamental regime, conditioning prior, or surprise thesis.

### Area M — Security, Reliability, Persistence & Testing (`FA-09`, `FA-10`, `FA-18`, `§20`)
- **Status:** **EXISTS BUT INCOMPLETE**
- **Verified Evidence:**
  - **Testing Baseline:** 15 test files, 99 passing tests (`vitest run`), `tsc --noEmit` 0 errors, `vite build` exit 0. Zero tests exercise `FundamentalObservationV1`, `FundamentalEventRiskWindowV1`, or `FundamentalDossierSectionV1`.
  - **Auth/RBAC:** `serverAuth.ts` + `authSecurity.ts` enforce `ADMIN`, `TRADER`, `RISK_OFFICER`, `AUDITOR`, `VIEWER` + MFA + IP lockout + rate limiting (`apiRateLimiter.ts`).
  - **Dual Persistence:** Server uses `.atlas-data/atlas-state.json` (rewritten whole via `saveDurableAtlasState`); client UI syncs per-UID state to Firestore (`atlasPersistence.ts`). Appending thousands of fundamental observations/vintages to `atlas-state.json` is an operational scalability risk unless separated into dedicated append/index files or SQL storage.

---

## 4. Architectural Boundary & Layering Violations Observed

1. **System Clock Leakage in Pure Domain Layer (`src/domain/`)**:
   Direct `Date.now()` / `new Date()` fallbacks or calls were verified inside 10 domain files:
   - `src/domain/contracts.ts:81, 456, 653`
   - `src/domain/totalMarketIntelligence.ts:664`
   - `src/domain/arateEngine.ts:290, 291, 620`
   - `src/domain/adaptiveIntelligence.ts:169, 388`
   - `src/domain/strategyBacktester.ts:872, 873`
   - `src/domain/marketInfrastructure.ts:72, 247, 290` (plus `Math.random()` line 246)
   - `src/domain/brokerIntegration.ts:84, 279, 300, 323` (plus `Math.random()` line 300)
   - `src/domain/paperTradingEngine.ts:694, 901`
   - `src/domain/strategyOrchestrator.ts:599, 820`
   - `src/domain/productionValidation.ts:95`
   - **Impact on FA:** Deterministic point-in-time replay (`FA-05`, `FA-17`, `FA-19`) is impossible if domain builders implicitly default to wall-clock `new Date()` when `nowIso` is omitted.
2. **Fabricated Freshness on Curated Baselines (`totalMarketIntelligence.ts:437, 599, 956, 979`)**:
   Deriving `publishedAtIso = nowIso - 1800s` masks static reference data behind `VERIFIED` freshness scores even when no live fundamental feed exists.
3. **Hardcoded Asset-Direction Rules (`totalMarketIntelligence.ts:610-658`)**:
   Hardcoding `GOLD -> +0.35`, `isUsdQuote -> +0.38` directly violates `§3` (fact/interpretation separation) and `§14.2` (empirical hypothesis validation).
4. **Epistemic Enum Divergence Across Contracts (`contracts.ts` vs. `totalMarketIntelligence.ts`)**:
   `FundamentalObservationV1` inherits `totalMarketIntelligence.ts`'s `EpistemicStatus` instead of the doctrine's fuller observation/claim epistemic classification, and `FundamentalInterpretationV1` does not yet exist.
5. **Simulated vs. Live Boundary Clarity**:
   - **Verified Live Integrations:** Coinbase/Kraken spot & L2, Frankfurter latest FX, Yahoo v8 equity/commodity charts, Google Gemini (`@google/genai` when `GEMINI_API_KEY` is valid), Firebase Auth/Firestore client sync.
   - **Simulated/Curated Components:** `PRED-FED-RATE` synthetic feed, paper/testnet broker adapters (`brokerIntegration.ts`), synthetic PRNG fallback in `historicalDataStore.ts`, `TIMESCALE_PARTITIONS` static metadata (`marketInfrastructure.ts`), and **100% of current Fundamental/Macro/Geopolitical intelligence (`totalMarketIntelligence.ts`)**.

---

## 5. Overall Audit Verdict

| Dimension | Current State | Doctrine v0.2 Target | Audit Verdict |
|---|---|---|---|
| **Canonical Downstream Contracts & Replay** | `v1.0` contracts + `sha256Hex` + `replayDecisionCorrelationChain` operational | Same + `FundamentalInterpretationV1` + `fundamentalSection` | **Strong Foundation** |
| **Source Registry & Independence** | String labels only | Versioned `SourceRecord` + `upstreamOriginId` + licensing | **Missing (P0)** |
| **Ingestion & Normalization** | Market price/L2 only (`marketDataConnectors.ts`) | Scheduled & unscheduled FA paths + raw/normalized units | **Missing (P0–P1)** |
| **Temporal / Freshness / Epistemic Integrity** | Static strings with `nowIso - 1800s` timestamps | Real `occurred/published/retrieved/recorded` UTC + `STALE_CLAIM`/`UNVERIFIED_CLAIM` | **Violation (P0)** |
| **Point-in-Time Vintages & Consensus** | OHLCV bars only (`historicalDataStore.ts`) | Bitemporal vintages (`validAt`/`availableAt`) + `consensusCapturedAtIso` | **Missing (P0)** |
| **Event-Risk Engine & Risk Guardian** | Human strings; 8-step Risk Guardian ignores FA | `FundamentalEventRiskWindowV1` consumed by Risk Guardian | **Missing (P1)** |
| **LLM Provenance Governance** | `isFallback` + `sourceSnapshotId` + `tokenUsage` | Add `promptVersion`, `inputEvidenceIds[]`, `outputHash`, schema quarantine | **Incomplete (P1)** |
| **Calibration & Attribution** | Static confidence heuristics | Brier score, calibration buckets, regime-conditioned hit rate | **Missing (P2)** |
