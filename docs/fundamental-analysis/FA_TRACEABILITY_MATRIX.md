# Document C — ATLAS Fundamental Analysis Traceability Matrix

**Document ID:** `ATLAS-FA-TRACE-001`  
**Doctrine Reference:** `ATLAS-MI-FAD-001 v0.2`  
**Audit Baseline:** Verified repository state (`15 test files, 99 passing tests`, zero edits)  
**Status Legend:** `ADEQUATE` | `PARTIAL_STUB` | `VIOLATION` | `MISSING` | `CONFLICTING_DUPLICATION`

---

## 1. Core Principles & Scope Boundaries (§1–§3)

| Section / ID | Doctrine Requirement | Existing Repo Artifact(s) | Gap Status | Target Owner / Contract | Priority | Dependencies | Verification Proof |
|---|---|---|---|---|---|---|---|
| **§1.1–§1.2** | Report bullish, bearish, neutral, conflicting, uncertain, insufficient, no-change without forcing directional call (`NO_TRADE`/`WAIT`) | `totalMarketIntelligence.ts` (`ABSTAIN_NO_ACTION`, `contradictions[]`), `contracts.ts` (`TradeDecisionV1`) | **PARTIAL_STUB** | `TradeIntelligenceDossierV1` + `FundamentalDossierSectionV1` + `TradeDecisionV1` | **P0** | PR-1, PR-2 | `contracts.test.ts`, `totalMarketIntelligence.test.ts` |
| **§2.2** | Never independently authorize or execute trades; exclude technicals, sizing, routing | `totalMarketIntelligence.ts` (zero OMS imports), `riskAuthorization.ts` (isolated 8-step gate) | **ADEQUATE** | Preserve module isolation; add Risk Guardian Step 9 consumer | **P0** | None | Static import audit + `riskInvariants.test.ts` |
| **§3.1–§3.3** | Separate Evidence (`FundamentalObservationV1`), Analytical Role (`CONTEXT\|CONDITIONING\|EVENT_RISK\|PRIOR`), and Interpretation (`FundamentalInterpretationV1`) | `contracts.ts:124-201` (`FundamentalObservationV1`, `FundamentalRole`), `totalMarketIntelligence.ts:87-98` (`MacroGeopoliticalFactor` merges all 3) | **VIOLATION** | Separate `FundamentalObservationV1` and **NEW** `FundamentalInterpretationV1`; refactor `MacroGeopoliticalFactor` | **P0** | PR-2, PR-8 | Schema replay & purity unit tests |

---

## 2. Functional Requirements `FA-01` – `FA-23`

| Req ID | Doctrine Requirement | Existing Repo Artifact(s) | Gap Status | Target Owner / Contract | Priority | Dependencies | Verification Proof |
|---|---|---|---|---|---|---|---|
| **FA-01** | Ingest structured & unstructured fundamental data across approved input classes | `src/lib/marketDataConnectors.ts` (spot/L2/FX price only); `system.routes.ts:121` (`macroFeeds: SIMULATED_OR_PUBLIC`) | **MISSING** | `src/lib/fundamentalConnectors.ts` (FRED/BLS/ECB, SEC EDGAR, CFTC COT, EIA, CoinGecko/DefiLlama) | **P1** | PR-3, PR-4 | Connector mock & live smoke tests |
| **FA-02** | Assign epistemic status (`OBSERVED_FACT`, `ESTIMATE`, `INTERPRETATION`, `FORECAST`, `UNVERIFIED_CLAIM`, `STALE_CLAIM`, `CONTRADICTED_CLAIM`, `CURATED_BASELINE`) | `totalMarketIntelligence.ts:32-38` (`EpistemicStatus` only has 6 values; marks static profiles `OBSERVED_FACT`) | **VIOLATION** | Harmonized `EpistemicStatus` across `contracts.ts` & `totalMarketIntelligence.ts` | **P0** | PR-2 | TypeScript enum check + epistemic rule tests |
| **FA-03** | Preserve raw values/units alongside normalized canonical units & UTC ISO-8601 | `contracts.ts:191-195` (`originalValue`, `normalizedValue` stubbed in interface only) | **PARTIAL_STUB** | `src/domain/fundamentalNormalization.ts` | **P1** | PR-2 | Unit conversion & currency round-trip tests |
| **FA-04** | Immutable `FundamentalObservationV1`; never overwrite historical knowledge | `contracts.ts:175-201` (type-only); `durableServerStore.ts` (no observation collection) | **MISSING** | `src/lib/fundamentalStore.ts` (append-only `.atlas-data/fundamental-vintages.ndjson`) | **P0** | PR-2 | Immutability & append-only store tests |
| **FA-05** | Point-in-time consensus snapshots (`consensusCapturedAtIso`) & surprise computation | None (`strategyBacktester.ts` & `historicalDataStore.ts` are OHLCV-only) | **MISSING** | `ConsensusSnapshotV1` in `contracts.ts` + `fundamentalAnalyzers.ts` | **P1** | PR-4, PR-5 | PIT surprise leakage tests |
| **FA-06** | Map to canonical instruments (`CanonicalInstrument`); reject non-applicable metrics | `riskInvariants.ts` (`SYMBOLOGY_CROSSWALK` 9 assets), `totalMarketIntelligence.ts` (`notApplicableMetrics[]`) | **PARTIAL_STUB** | Extended `SYMBOLOGY_CROSSWALK` (CIK, FRED series, issuer map) + applicability gate | **P1** | PR-2 | Crosswalk mapping & negative applicability tests |
| **FA-07** | Track `occurredAtIso`, `publishedAtIso`, `retrievedAtIso`, `recordedAtIso` UTC; enforce temporal plausibility | `totalMarketIntelligence.ts:437,599,956,979` synthesizes `nowIso - 1800s`; 10 domain files call `Date.now()`/`new Date()` | **VIOLATION** | Remove domain wall-clock fallbacks + enforce `occurred <= published <= retrieved <= recorded` | **P0** | PR-1 | Temporal plausibility & curated-baseline tests |
| **FA-08** | Enforce source authority tiers, licensing bounds & quality states before consumption | Free-text strings in `totalMarketIntelligence.ts` only | **MISSING** | `src/domain/fundamentalRegistry.ts` (`FundamentalSourceRecordV1`) | **P0** | PR-2 | Source gate & quarantine tests |
| **FA-09** | Manage observation lifecycle (`ACTIVE\|EXPIRED\|SUPERSEDED\|REVOKED\|CONTRADICTED\|SUSPENDED\|QUARANTINED`) | `contracts.ts:126-133` (`FundamentalLifecycleStatus` stub only) | **MISSING** | `fundamentalStore.ts` + `fundamentalObservations.ts` state machine | **P0** | PR-2, PR-4 | Lifecycle transition & supersession tests |
| **FA-10** | Preserve full revision history (`initial -> revision -> final`) with `supersededBy` | `contracts.ts:188` (`supersededBy?` unused) | **MISSING** | `fundamentalStore.ts` vintage chain (`revisionNumber`, `supersedesId`) | **P0** | PR-4 | Revision chain & bitemporal replay tests |
| **FA-11** | Cryptographic SHA-256 provenance & deterministic reproducibility | `auditChain.ts` (`sha256Hex`), `contracts.ts` (`ProvenanceRecordV1`, `canonicalPayloadDigest`) | **ADEQUATE** (for core); **MISSING** for FA store | Bind `FundamentalObservationV1.rawDigest` & `FundamentalInterpretationV1` into `ProvenanceRecordV1` | **P0** | PR-2 | Determinism & tamper-detection tests |
| **FA-12** | Governed LLM extraction (`promptVersion`, `inputEvidenceIds[]`, `outputHash`, never `OBSERVED_FACT`) | `aiProviderService.ts` (`isFallback`, `sourceSnapshotId`, `tokenUsage` present; no `promptVersion`, `inputEvidenceIds`, `outputHash`, or FA persistence) | **PARTIAL_STUB** | Extend `aiProviderService.ts` + quarantine unvalidated extractions | **P1** | PR-2, PR-4 | LLM schema rejection & fallback tests |
| **FA-13** | Build `FundamentalDossierSectionV1` & feed `TradeDecisionV1` (`NO_TRADE`/`WAIT`) | `contracts.ts:220-236` (`FundamentalDossierSectionV1` unused); `TradeIntelligenceDossierV1` omits `fundamentalSection` | **PARTIAL_STUB** | Embed `fundamentalSection` in `TradeIntelligenceDossierV1` & `intelligenceDossierService.ts` | **P1** | PR-2, PR-8 | Dossier serialization & abstention tests |
| **FA-14** | Explicitly track uncertainty, conflicting evidence, confidence calibration & decay | `totalMarketIntelligence.ts` (`contradictions[]` exists; confidence heuristic/uncalibrated; no decay curves) | **PARTIAL_STUB** | Exponential/step decay engine + Brier/calibration tracker in `quantAnalytics.ts` / `fundamentalAnalyzers.ts` | **P2** | PR-8, PR-10 | Decay & calibration metric tests |
| **FA-15** | Emit machine-evaluable `FundamentalEventRiskWindowV1` to Risk Guardian & Strategy | `contracts.ts:203-218` (unused interface); `riskAuthorization.ts` (8 steps ignore event risk) | **MISSING** | `src/domain/fundamentalEvents.ts` + Risk Guardian Step 9 (`riskAuthorization.ts`) | **P1** | PR-2, PR-7 | Pre-event throttle, active block & cluster tests |
| **FA-16** | Prevent false corroboration via `upstreamOriginId` origin deduplication | `contracts.ts:179,189` (`upstreamOriginId`, `isSingleAuthoritativeSource` unused) | **MISSING** | Origin dedup counter in `fundamentalRegistry.ts` & contradiction/consensus scoring | **P0** | PR-3 | Syndicated-wire duplicate origin test |
| **FA-17** | Support exact point-in-time `asOfUtc` historical replay without future leakage | `strategyBacktester.ts` slices OHLCV bars only | **MISSING** | `queryFundamentalStateAsOf(asOfUtc)` in `fundamentalStore.ts` + `strategyBacktester.ts` hook | **P1** | PR-4, PR-10 | Zero-leakage PIT backtest test |
| **FA-18** | Quarantine malformed, unauthorized, or temporally implausible records without silent drop | `marketInfrastructure.ts` has S4 price collar quarantine only; nothing for FA | **MISSING** | Quarantine sink in `fundamentalStore.ts` + incident/alert emission | **P0** | PR-4 | Poisoned feed & future-timestamp quarantine test |
| **FA-19** | Never confuse retrieval time with publication time or backtest consensus with post-event revisions | `totalMarketIntelligence.ts:437,599` fabricates `publishedAtIso = nowIso - 1800s` | **VIOLATION** | Enforce distinct `publishedAtIso`, `retrievedAtIso`, `consensusCapturedAtIso` validation | **P0** | PR-1, PR-4 | Timestamp ordering & consensus lock tests |
| **FA-20** | Dual ingestion paths: scheduled calendar polling vs. unscheduled breaking shock/policy events | Only periodic `marketLoopWorker.ts` tick sync exists | **MISSING** | `fundamentalPollWorker.ts` (scheduled cadence + fast unscheduled trigger -> `fundamentalEvents.ts`) | **P1** | PR-5, PR-7 | Unscheduled shock escalation latency test |
| **FA-21** | Expose provenance, evidence chain, event risk & limitations cleanly to Operator UI | `AIIntelligenceCentre.tsx` & `ExecutionDesk.tsx` display dossier & `isSyntheticOrCurated` | **PARTIAL_STUB** | Additive `/api/fundamental/*` endpoints + optional Command Centre Fundamental Drawer | **P2** | PR-9, PR-11 | Frontend non-regression & drawer tests |
| **FA-22** | Enforce commercial licensing, redistribution flags, attribution & retention limits in source registry | None | **MISSING** | `licensingTier`, `redistributionAllowed`, `maxRetentionDays` on `FundamentalSourceRecordV1` | **P0** | PR-3 | License violation block & retention purge tests |
| **FA-23** | Curated/synthetic baselines must never fabricate recent timestamps to clear freshness SLAs | `totalMarketIntelligence.ts:956,960,979,983` hardcodes `ageSec: 1800` & `VERIFIED` despite `isSyntheticOrCurated: true` | **VIOLATION** | Fixed historical epoch for curated items -> honest `STALE` / `CURATED_BASELINE` state | **P0** | PR-1 | Curated baseline SLA honesty test |

---

## 3. Asset-Class & Analytical Domain Coverage (§4, §7, §18)

| Domain (§4) | Target Assets in Repo | Current Status in Repo | Target Module & Adapter | Priority |
|---|---|---|---|---|
| **§4.1 Macro Data** (CPI, PCE, GDP, PMI, NFP) | All 9 instruments (regime/prior) | Static text in `totalMarketIntelligence.ts` (`T+6d`, `T+14d`) | `fundamentalConnectors.ts` (FRED/BLS/ECB) + `fundamentalAnalyzers.ts` | **P1** |
| **§4.2 Monetary Policy** (FOMC, ECB, BoJ, QE/QT) | `EUR/USD`, `USD/JPY`, `PRED-FED-RATE`, `GOLD`, `BTC/USD` | Static text + hardcoded `totalMarketIntelligence.ts:605-627` | Official CB RSS/calendars + governed Gemini policy statement extractor | **P1** |
| **§4.3 Rates, Yields & Conditions** (UST 10Y/2Y, TIPS) | `GOLD`, `USD/JPY`, `EUR/USD`, `SPY` | Static `'1.98% TIPS'`, `'-125 bps'` strings | US Treasury FiscalData / FRED real yields & spreads | **P1** |
| **§4.4 Currency & Int'l Data** (PPP, Current Account) | `EUR/USD`, `USD/JPY` | Static `'-9.4% PPP'`, `'-28.1% PPP'` | FRED / OECD macro differentials | **P2** |
| **§4.5 Financial & Corporate** (EPS, Revenue, Cash, FCF) | `NVDA`, `SPY` (`notApplicable` for Crypto/FX/Comm) | Static `'31.4x'`, `'+$29.8B Net Cash'` | SEC EDGAR CompanyFacts XBRL REST API (`CIK 0001045810` for NVDA) | **P1** |
| **§4.6 Physical Commodities** (EIA Crude, Gold reserves) | `CRUDE-WTI`, `GOLD` | Static `'-2.4M bbl Draw'` string | US EIA Open Data API v2 (Crude inventories); WGC/COMEX series | **P2** |
| **§4.7 Positioning & Sentiment** (COT, ETF flows, skew, funding) | `BTC/USD`, `ETH/USD`, `GOLD`, `CRUDE-WTI`, `SPY` | Static `'+11.4%'`, `'+$1.42B'` + quant VPIN/RSI proxy | CFTC Commitments of Traders (free Socrata/CSV) + exchange funding | **P2** |
| **§4.8 News & Geopolitical** | All (`NVDA` export controls, `CRUDE-WTI` shipping) | Static `GEO-TRADE-TECH`, `GEO-ENERGY-CHOKE` | Governed RSS/policy adapters + `aiProviderService.ts` (`UNVERIFIED_CLAIM`) | **P2** |
| **§4.9 Crypto Fundamentals** (Network activity, stablecoins, issuance) | `BTC/USD`, `ETH/USD` | Static `'-1.8% 30D'`, `'3.18% APY'` | DefiLlama (stablecoin/TVL), public node/mempool/Beacon APIs | **P2** |

---

## 4. Validation, Calibration & Monitoring (§13–§17)

| Section | Requirement | Current State | Gap Status | Target Owner | Priority |
|---|---|---|---|---|---|
| **§13** | Evidence decay curves by horizon (`INTRADAY` vs `STRUCTURAL`) | Single static `freshnessSlaSec: 86400` | **MISSING** | `fundamentalAnalyzers.ts` decay half-life table | **P2** |
| **§14** | Regime-conditioned rules; no fixed static asset biases | `totalMarketIntelligence.ts:610-658` hardcodes `GOLD -> +0.35`, `isUsdQuote -> +0.38` | **VIOLATION** | Parameterized regime-conditioned model in `fundamentalAnalyzers.ts` | **P1** |
| **§16–§17** | Calibration (Brier score), drift monitoring, performance attribution | `quantAnalytics.ts` has feature PSI drift; confidence values (`71.4%`) are static heuristics | **MISSING** | `quantAnalytics.ts` + `strategyBacktester.ts` FA attribution extension | **P2** |

---

## 5. Operational Audit Checklist (`Q1`–`Q15`) — Explicit Verification Answers

| # | Audit Question | Verified Answer From Actual Codebase |
|---|---|---|
| **Q1** | Does ATLAS already have canonical FA schemas in `contracts.ts`? | **Partially.** `FundamentalObservationV1`, `FundamentalEventRiskWindowV1`, and `FundamentalDossierSectionV1` exist as type-only interfaces (`src/domain/contracts.ts:175-236`), **but have 0 runtime producers/consumers** and lack `FundamentalInterpretationV1`. |
| **Q2** | Are current fundamental metrics in `totalMarketIntelligence.ts` live or synthetic? | **Curated static/synthetic.** `getInstrumentFundamentalsProfile` and `evaluateMacroGeopoliticalFactors` return hardcoded tables tagged `isSyntheticOrCurated: true`. |
| **Q3** | Does `totalMarketIntelligence.ts` respect real publication timestamps and freshness SLAs? | **No (Violation).** Lines `437`, `599`, `956`, `979` synthesize `nowIso - 1800s` and `ageSec: 1800` against an `86400s` SLA, falsely scoring static baseline strings as `qualityState: 'VERIFIED'`. |
| **Q4** | Are pure domain modules isolated from system wall-clock calls? | **No (Violation).** 10 files in `src/domain/` fall back to `Date.now()` / `new Date()` when timestamps are omitted (and 3 call `Math.random()`). |
| **Q5** | Does ATLAS separate observed facts from analytical roles and interpretations? | **No.** `MacroGeopoliticalFactor` merges raw observation, directional bias (`TAILWIND`), and numeric score without primary analytical role or explicit assumptions/confounders. |
| **Q6** | Does a Source Registry with `upstreamOriginId` origin deduplication exist? | **No.** `upstreamOriginId` exists as an unused field on `FundamentalObservationV1`; no source registry or licensing enforcement exists. |
| **Q7** | Does ATLAS store immutable revisions or point-in-time consensus vintages? | **No.** `durableServerStore.ts` stores no FA records; `historicalDataStore.ts` stores OHLCV price candles only. |
| **Q8** | Does `marketDataConnectors.ts` ingest any fundamental, macro, or filing APIs? | **No.** It only fetches spot/L2 market data from Coinbase, Kraken, Frankfurter latest FX, and Yahoo v8 chart. |
| **Q9** | Are non-applicable fundamental metrics blocked per asset class? | **Yes (Partial).** `totalMarketIntelligence.ts` implements `INTELLIGENCE_TAXONOMY` asset-class rules and `notApplicableMetrics[]` (e.g., blocking P/E for Crypto/FX), reusable as a foundation. |
| **Q10** | Does `Risk Guardian` (`riskAuthorization.ts`) inspect `FundamentalEventRiskWindowV1`? | **No.** The 8-step pipeline (`Steps 1–8`) checks identity, ARATE market freshness, margin, VaR, drawdown, fees, and venue health—zero awareness of scheduled or unscheduled event risk. |
| **Q11** | Can Fundamental Analysis independently size orders or execute trades? | **No (Verified Safe).** `totalMarketIntelligence.ts` and `intelligenceDossierService.ts` have zero OMS/order-execution imports and cannot bypass `riskAuthorization.ts`. |
| **Q12** | Are Gemini LLM calls honest about fallback and bound to evidence IDs? | **Half-yes.** `aiProviderService.ts` strictly enforces `isFallback` and `sourceSnapshotId`, **but lacks `promptVersion`, `inputEvidenceIds[]`, `outputHash`, schema quarantine, and FA evidence input**. |
| **Q13** | Does `strategyBacktester.ts` avoid look-ahead bias for fundamental data? | **N/A / Missing.** `strategyBacktester.ts` prevents price look-ahead (`bars.slice(0, i+1)`), but uses **zero** fundamental data today. |
| **Q14** | Are existing cross-asset analytics reusable without duplication? | **Yes.** `quantAnalytics.ts` (`computeCrossAssetCorrelationMatrix`) and `adaptiveIntelligence.ts` (`computeIntermarketSignals`) provide statistical correlation; FA should supply economic transmission priors only. |
| **Q15** | Would appending FA history to `.atlas-data/atlas-state.json` pose a runtime risk? | **Yes.** `durableServerStore.ts` serializes and atomically rewrites the full JSON snapshot on state mutations; unbounded FA vintages require a dedicated append store (`fundamentalStore.ts`). |
