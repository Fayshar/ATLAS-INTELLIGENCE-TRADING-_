# Document E — ATLAS Fundamental Analysis Implementation Plan

**Document ID:** `ATLAS-FA-PLAN-001`  
**Baseline:** `15 test files, 99 passing tests` | Zero modifications applied during audit  
**Delivery Model:** 11 Additive, Strictly Dependency-Ordered PRs (`PR-1` → `PR-11`)  

---

## 1. Existing Baseline vs. Additive Build Summary

**What Already Exists (Do Not Rebuild):**
- Canonical `v1.0` contracts & SHA-256 chain (`src/domain/contracts.ts`, `src/domain/auditChain.ts`)
- Curated disclosure flag (`isSyntheticOrCurated`), 12-domain taxonomy, asset-class applicability gate, and contradiction detector (`src/domain/totalMarketIntelligence.ts`)
- 8-step independent Risk Guardian (`src/domain/riskAuthorization.ts`)
- Statistical cross-asset correlation & drift PSI (`src/domain/quantAnalytics.ts`)
- Honest Gemini wrapper (`src/lib/aiProviderService.ts`)
- Durable atomic state & outbox relay (`src/lib/durableServerStore.ts`, `src/server/workers/outboxRelayWorker.ts`)

---

## 2. Ordered PR Roadmap

### **PR-1 — Temporal Purity, Domain Clock Isolation & Curated Freshness Honesty (`P0`)**
- **Addresses:** `FA-07`, `FA-19`, `FA-23`, §1.2 temporal violations.
- **Target Files (Modify):**
  - `src/domain/totalMarketIntelligence.ts`: Replace `nowIso - 3600s` (`line 437`) and `nowIso - 1800s` (`line 599`) with fixed curated epoch constants (e.g., `'2026-01-01T00:00:00.000Z'`) and remove hardcoded `ageSec: 1800` (`lines 956, 979`); compute real `ageSec = (Date.parse(nowIso) - Date.parse(pubIso)) / 1000`.
  - `src/domain/totalMarketIntelligence.ts` (`line 664`) & `src/domain/contracts.ts` (`lines 81, 456, 653`): Require explicit `nowIso` / `capturedAtIso` on domain entrypoints or isolate wall-clock fallback to `src/server/` callers.
- **Persistence / API Changes:** None (strictly additive honesty fix; update `totalMarketIntelligence.test.ts` expectations if any test asserted `VERIFIED` on static fundamentals).
- **Acceptance Criteria:** Curated fundamentals report `isSyntheticOrCurated: true` AND honest `qualityState: 'STALE'` (or `'CURATED_BASELINE'`) without breaking UI rendering or the 99 baseline tests.
- **Rollback:** Single-commit revert; zero schema migration.

### **PR-2 — Canonical Contract Harmonization & `FundamentalInterpretationV1` (`P0`)**
- **Addresses:** §3, `FA-02`, `FA-03`, `FA-11`, `FA-13`.
- **Target Files (Modify):**
  - `src/domain/totalMarketIntelligence.ts`: Extend `EpistemicStatus` with `'FORECAST' | 'UNVERIFIED_CLAIM' | 'STALE_CLAIM' | 'CONTRADICTED_CLAIM' | 'CURATED_BASELINE'`.
  - `src/domain/contracts.ts`: Add `FundamentalInterpretationV1`, `FundamentalSourceRecordV1`, `ConsensusSnapshotV1`, `LlmExtractionProvenanceV1`; add `fundamentalSection?: FundamentalDossierSectionV1` to `TradeIntelligenceDossierV1`; add `seriesId`, `revisionNumber`, `supersedesId`, `validUntilIso` to `FundamentalObservationV1`.
  - `src/domain/eventOutboxCatalog.ts`: Add `FA_OBSERVATION_RECORDED`, `FA_OBSERVATION_SUPERSEDED`, `FA_OBSERVATION_QUARANTINED`, `FA_EVENT_WINDOW_TRIGGERED`, `FA_EVENT_WINDOW_RESOLVED`.
- **Tests:** Extend `src/domain/contracts.test.ts` with schema digest determinism and `FundamentalInterpretationV1` validation tests.
- **Acceptance Criteria:** `tsc --noEmit` 0 errors; all 99+ tests pass.

### **PR-3 — Source Registry, Origin Independence & Licensing Enforcement (`P0`)**
- **Addresses:** `FA-08`, `FA-16`, `FA-22`.
- **Target Files (New):**
  - `src/domain/fundamentalRegistry.ts`: Default registry for Tier 1–4 sources (`FRED`, `BLS`, `ECB`, `SEC_EDGAR`, `CFTC_COT`, `US_EIA`, `DEFILLAMA`, `COINGECKO`, `GEMINI_EXTRACTOR`, `CURATED_ATLAS`), origin deduplication helper (`countIndependentOrigins(observations, registry)`), license/redistribution validator, and retention policy helper.
- **Target Files (Modify):** `src/domain/authSecurity.ts` (ensure `ADMIN` / `RISK_OFFICER` RBAC permission for source suspension/activation).
- **Security Controls:** Blocks `RESTRICTED_NO_REDISTRIBUTION` feeds from external UI/API export unless authorized; enforces `upstreamOriginId` uniqueness.
- **Tests:** `src/domain/fundamentalRegistry.test.ts` verifying two syndicated feeds sharing `upstreamOriginId` resolve to 1 independent confirmation.

### **PR-4 — Immutable Observation Repository, Normalization & Append-Only Vintage Store (`P0`)**
- **Addresses:** `FA-03`, `FA-04`, `FA-09`, `FA-10`, `FA-17`, `FA-18`, `FA-19`.
- **Target Files (New):**
  - `src/domain/fundamentalNormalization.ts`: Pure normalization (`bp <-> %`, `USD_M <-> USD`), temporal plausibility validator (`occurredAtIso <= publishedAtIso <= retrievedAtIso <= recordedAtIso`), quarantine classifier, and lifecycle transition reducer (`ACTIVE -> SUPERSEDED | REVOKED | CONTRADICTED | EXPIRED | SUSPENDED`).
  - `src/lib/fundamentalStore.ts`: Dedicated append-only `.atlas-data/fundamental-vintages.ndjson` + in-memory bitemporal index supporting `recordObservation()`, `supersedeObservation()`, `queryAsOfUtc(asOfIso)`, and retention purge (`FA-22`).
- **Persistence Design:** Completely decoupled from `.atlas-data/atlas-state.json` to prevent JSON serialization bottlenecks during 3.5s `marketLoopWorker` ticks.
- **Tests:** Revision chain replay, corrupt-line recovery on startup, future-timestamp quarantine, and `queryAsOfUtc` point-in-time non-leakage tests.

### **PR-5 — Tier-1 Free Official Data Connectors & Dual-Path Polling (`P1`)**
- **Addresses:** `FA-01`, `FA-06`, `FA-20`.
- **Target Files (New):**
  - `src/lib/fundamentalConnectors.ts`: Strictly read-only, rate-limited HTTPS adapters for official/public endpoints:
    1. **FRED / US Treasury FiscalData** (10Y TIPS `DFII10`, UST 10Y/2Y, Fed Funds, CPI `CPIAUCSL`)
    2. **SEC EDGAR CompanyFacts XBRL** (`data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json` for `NVDA` with mandatory compliant `User-Agent` header)
    3. **CFTC Commitments of Traders** (Socrata JSON API for `GOLD` `088691`, `CRUDE-WTI` `067651`, `EUR`, `JPY`)
    4. **US EIA Petroleum / DefiLlama Stablecoin Supply** (`api.llama.fi` free public endpoint for Crypto liquidity)
    5. **Scheduled Economic Calendar & Unscheduled CB RSS Poller** (Fed/ECB/BoJ official RSS feeds)
  - `src/server/workers/fundamentalPollWorker.ts`: Dual-cadence scheduler (low-frequency macro/filing poll + fast 60s unscheduled RSS/calendar monitor) emitting `FA_*` outbox events.
- **Target Files (Modify):** `src/domain/riskInvariants.ts` (extend `SYMBOLOGY_CROSSWALK` with `cik`, `fredSeriesIds`, `cftcCode`); `.env.example` (optional `FRED_API_KEY`, `EIA_API_KEY`, `SEC_EDGAR_USER_AGENT` — **degrades cleanly without crashing if absent**).
- **Security Controls:** Hardcoded allowlist of HTTPS hostnames (SSRF prevention), strict timeouts (`<= 8s`), zero API keys logged or exposed to frontend.

### **PR-6 — Economic Surprise Engine & Point-in-Time Consensus Snapshots (`P1`)**
- **Addresses:** `FA-05`, `FA-17`, `FA-19`.
- **Target Files (New / Modify):**
  - `src/domain/fundamentalAnalyzers.ts`: Implement `computeEconomicSurprise(actualObs, consensusSnapshot)` validating `consensusSnapshot.consensusCapturedAtIso < actualObs.publishedAtIso` (quarantines post-hoc leaked consensus).
  - `src/lib/fundamentalStore.ts`: Add `ConsensusSnapshotV1` append & lookup index.
- **Tests:** Rejects consensus captured after release publication; validates z-score calculation and revision-adjusted surprise delta.

### **PR-7 — Event-Risk Engine & Risk Guardian Step-9 Pre-Trade Integration (`P1`)**
- **Addresses:** `FA-15`, `FA-20`, `§2.2`.
- **Target Files (New / Modify):**
  - `src/domain/fundamentalEvents.ts`: Evaluates `FundamentalEventRiskWindowV1` phases (`PRE_EVENT`, `ACTIVE_WINDOW`, `POST_EVENT`, `CLEAR`), detects overlapping cluster escalation (`clusterId`), and processes `CANCELED` / `REVISED` updates.
  - `src/domain/riskAuthorization.ts`: Add `EVENT_RISK_WINDOW_CHECK` as Step 9 in `evaluateRiskAuthorizationPipeline` (receiving `activeEventWindows?: FundamentalEventRiskWindowV1[]`, default `[]` for 100% backward compatibility). Enforces `BLOCK_NEW_ENTRY` during `ACTIVE_WINDOW` (always permitting `isRiskReducingClose: true`) and tightens `maxNotionalUsd` during `PRE_EVENT` / `POST_EVENT`.
  - `src/server/routes/riskAndPaper.routes.ts` & `src/server/services/intelligenceDossierService.ts`: Inject active event windows into Risk Guardian.
- **Tests:** Pre-event throttle, active-window entry block, risk-reducing close bypass during active event, and clustered-event escalation tests.

### **PR-8 — Domain Analyzers, Regime-Conditioned Hypotheses & Dossier Integration (`P1`)**
- **Addresses:** §3, §4, §14, `FA-06`, `FA-13`.
- **Target Files (New / Modify):**
  - `src/domain/fundamentalAnalyzers.ts`: Asset-class analyzers (Rates/Macro, Corporate XBRL valuation/margins, Commodity EIA/curve, Crypto on-chain liquidity, Positioning COT crowding) producing `FundamentalInterpretationV1` with explicit `assumptions`, `confounders`, `invalidationConditions`, and `regimeConditionedOn`.
  - `src/domain/totalMarketIntelligence.ts`: Replace hardcoded `GOLD -> +0.35` / `isUsdQuote -> +0.38` rules with live `fundamentalStore` + `fundamentalAnalyzers` outputs when available (falling back transparently to `CURATED_BASELINE` marked stale/synthetic). Attach `FundamentalDossierSectionV1` to `TradeIntelligenceDossierV1`.
  - `src/server/services/intelligenceDossierService.ts` & `src/server/routes/intelligence.routes.ts`: Add `/api/fundamental/observations`, `/api/fundamental/events`, `/api/fundamental/sources` read routes (RBAC-protected).
- **Tests:** Non-applicability enforcement (Crypto rejects P/E), contradiction preservation, and `TradeDecisionV1` abstention (`WAIT` / `NO_TRADE`) when required fundamental evidence is stale/conflicting.

### **PR-9 — Governed LLM News & Policy Evidence Extractor (`P1`)**
- **Addresses:** `FA-12`, §4.8.
- **Target Files (Modify):**
  - `src/lib/aiProviderService.ts`: Add `extractStructuredFundamentalEvidence()` binding `promptVersion`, `inputEvidenceIds[]`, `outputHash = sha256Hex(rawResponse)`, strict JSON schema validation, forced `epistemicStatus: 'INTERPRETATION' | 'UNVERIFIED_CLAIM'`, and quarantine on malformed output.
  - `src/server/routes/gemini.routes.ts`: Inject active `FundamentalObservationV1` and `FundamentalEventRiskWindowV1` digests into `/api/gemini/agent-reasoning` alongside quant/L2 telemetry.
- **Security Controls:** Prompt-injection neutralization (treat raw RSS headlines as untrusted quoted data, never system instructions); rate-limited via existing `geminiLimiter`.
- **Tests:** Deterministic fallback test (`GEMINI_API_KEY` missing), malformed JSON quarantine test, and `OBSERVED_FACT` escalation rejection test.

### **PR-10 — Point-in-Time Backtester Integration, Calibration & Attribution (`P2`)**
- **Addresses:** `FA-14`, `FA-17`, §13, §16–§17.
- **Target Files (Modify):**
  - `src/domain/strategyBacktester.ts`: Optional `fundamentalAsOfProvider?: (iso: string) => FundamentalDossierSectionV1` callback ensuring zero future revision/consensus leakage; tracks fundamental conditioning hit rate & attribution per trade.
  - `src/domain/strategyOrchestrator.ts`: Condition candidate score/confidence weights on `FundamentalDossierSectionV1` completeness and regime alignment (throttle when `CONFLICTING_EVIDENCE` or `PRE_EVENT`).
  - `src/domain/quantAnalytics.ts`: Add Brier score & empirical calibration tracker comparing `FundamentalInterpretationV1` forecasts vs realized outcomes across market regimes.
- **Tests:** Zero-leakage PIT backtest assertion (mutating future revisions after bar `T` yields bit-identical backtest results at `T`).

### **PR-11 — Command Centre UI Fundamental Provenance & Event-Risk Drawer (`P2`)**
- **Addresses:** `FA-21`.
- **Target Files (Modify):**
  - `src/components/AIIntelligenceCentre.tsx` & `src/components/ExecutionDesk.tsx`: Render `fundamentalSection` completeness badge, active `FundamentalEventRiskWindowV1` countdown banner, `upstreamOriginId` independent count, and revision history inspect drawer (strictly additive to existing UI).
- **Acceptance Criteria:** `vite build` passes; no breaking changes to existing dashboard tabs or mobile/desktop layouts.

---

## 3. Complexity & External Data Provider Cost Assessment

### 3.1 Implementation Complexity Estimate
- **PR-1 to PR-4 (Core Foundations & Vintage Store):** Medium (~1,200–1,600 LOC + ~25 new unit tests). Highest architectural rigor required here to eliminate temporal leaks and `atlas-state.json` bloat.
- **PR-5 to PR-9 (Connectors, Surprise, Risk Gate, Analyzers, Governed LLM):** Medium-High (~1,800–2,400 LOC + ~40 unit/integration tests).
- **PR-10 to PR-11 (PIT Backtest, Calibration & UI):** Medium (~900–1,200 LOC + ~20 tests).
- **Total End-to-End Scope:** **High engineering rigor / ~3–4 focused sprint cycles** for full `v0.2` compliance across all 9 canonical instruments.

### 3.2 External Data Providers & Cost Considerations

| Domain / Assets | Recommended Tier-1 / Public Provider | Cost Tier | Licensing / Operational Caveat |
|---|---|---|---|
| **US Macro & Real Yields (`DFII10`, `CPIAUCSL`, `FEDFUNDS`)** | FRED API (`api.stlouisfed.org`) + US Treasury FiscalData | **$0 / Free** (API key registration required for FRED; no key for Treasury) | Rate limits apply (120 req/min FRED); **cannot redistribute raw commercial third-party series hosted on FRED** (check series copyright tag!) |
| **Corporate Fundamentals (`NVDA`)** | SEC EDGAR API (`data.sec.gov/api/xbrl/companyfacts`) | **$0 / Free** (No API key; mandatory `User-Agent: AppName email`) | Max 10 req/sec per SEC fair-access policy; GAAP lags intraday price by up to 90 days |
| **Commodity Positioning (`GOLD`, `CRUDE-WTI`, FX)** | CFTC Commitments of Traders (Public Socrata API / CSV) | **$0 / Free** | Weekly Friday release (Tuesday snapshot = 3-day reporting lag; model must track publication lag!) |
| **Crude Inventories (`CRUDE-WTI`)** | US EIA Open Data API v2 | **$0 / Free** (Free API key) | Weekly Wednesday 10:30 ET release; must handle holidays & EIA delays |
| **Crypto On-Chain & Stablecoins (`BTC/USD`, `ETH/USD`)** | DefiLlama (`stablecoins.llama.fi`) + Mempool.space / Beaconcha | **$0 / Free** | Public rate limits; paid Glassnode/CryptoQuant/CoinGlass needed only for institutional exchange-reserve clustering ($300–$2,000+/mo) |
| **Point-in-Time Consensus Estimates & Institutional Calendar** | **Gap in Free Tier** — TradingEconomics, FinancialModelingPrep, Benzinga, LSEG/FactSet | **Paid ($50–$2,500+/mo)** | **Critical Audit Finding:** Free APIs rarely preserve exact pre-release `consensusCapturedAtIso` history. Institutional PIT surprise backtesting requires a commercial PIT consensus vendor or building forward live-capture snapshots from Day 1 |
| **Breaking News & Geopolitical Wires** | Official Central Bank RSS (Fed/ECB/BoJ) = **$0**; Dow Jones/Bloomberg/NewsAPI Pro = **Paid** | **$0 (CB RSS) to $$$$ (Commercial Wires)** | Commercial news APIs strictly forbid redistribution (`redistributionAllowed: false`) — enforced by `FA-22` registry |
