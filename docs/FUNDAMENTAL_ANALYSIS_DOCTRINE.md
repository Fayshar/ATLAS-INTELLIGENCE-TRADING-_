# ATLAS — FUNDAMENTAL ANALYSIS DOCTRINE

**Document ID:** ATLAS-MI-FAD-001  
**Version:** 0.3  
**Status:** Draft — Aligned with Canonical Contracts v1.0 & Repository Architecture  
**Owner:** Market Intelligence  
**System:** ATLAS — Advanced Trading & Analytical System  
**Classification:** Internal — Core System Doctrine  
**Supersedes:** Fundamental Analysis Doctrine v0.2  
**Principle:** *No Shortcuts. No Blind Spots. Evidence Before Execution.*

---

## 1. PURPOSE

This doctrine establishes the governing principles, architecture, responsibilities, evidence standards, data requirements, analytical processes, and validation rules for Fundamental Analysis within ATLAS.

Fundamental Analysis is a first-class intelligence domain responsible for understanding the economic, financial, monetary, geopolitical, and physical supply-demand conditions that may influence financial instruments and markets. It transforms raw information into structured, time-aware, traceable intelligence consumed by the wider ATLAS intelligence architecture, and **must never independently authorize or execute trades**.

### 1.1 Mission
To identify, interpret, validate, and continuously monitor the fundamental forces influencing markets, while preserving uncertainty, conflicting evidence, temporal validity, and source provenance.

### 1.2 Core Principle
Fundamental Analysis must never force a directional conclusion when available evidence is incomplete, conflicting, stale, statistically unreliable, or insufficient. It must explicitly support reporting:
- Bullish evidence
- Bearish evidence
- Neutral conditions
- Conflicting evidence
- Uncertain conditions
- Insufficient evidence
- No material fundamental change

`NO-TRADE` and `WAIT` remain valid downstream outcomes recorded in `TradeDecisionV1`.

---

## 2. SCOPE AND BOUNDARIES

### 2.1 Included Responsibilities
1. Fundamental data ingestion and normalization.
2. Source authority and quality assessment.
3. Point-in-time data and historical vintage management.
4. Economic calendar and macroeconomic event intelligence.
5. Monetary policy and central bank intelligence.
6. Interest rates, yields, and monetary conditions.
7. Economic surprise analysis.
8. Instrument-specific fundamental analysis.
9. Financial and corporate fundamentals.
10. Physical commodity supply-demand analysis.
11. News and geopolitical evidence processing.
12. Positioning and sentiment analysis.
13. Fundamental interpretation and forecast evidence.
14. Fundamental validity, decay, and invalidation.
15. Fundamental event-risk intelligence.
16. Fundamental dossier production (`FundamentalDossierSectionV1`).
17. Fundamental evidence provenance and auditability (`ProvenanceRecordV1` via SHA-256).
18. Fundamental model validation and performance monitoring.

### 2.2 Explicitly Excluded Responsibilities
- Technical indicators and chart-pattern calculations (`arateEngine.ts`)
- Quantitative market microstructure, order-book imbalance, and statistical intermarket discovery (`quantAnalytics.ts`)
- Final strategy selection and `BUY | SELL | WAIT | NO_TRADE` arbitration (`strategyOrchestrator.ts`, `adaptiveIntelligence.ts`)
- Position sizing, portfolio exposure, margin, and leverage authorization (`riskInvariants.ts`, `riskAuthorization.ts`)
- Order routing, broker communication, trade execution, and position closing (`paperTradingEngine.ts`, `brokerIntegration.ts`)

---

## 3. FUNDAMENTAL INTELLIGENCE MODEL

ATLAS separates three distinct concepts that must never be merged in code or schemas:
1. **Evidence classification** (`FundamentalObservationV1` — immutable recorded fact/measurement)
2. **Fundamental analytical role** (exactly one primary role: `CONTEXT`, `CONDITIONING`, `EVENT_RISK`, or `PRIOR`, plus optional secondary roles)
3. **Interpretation and forecast** (`FundamentalInterpretationV1` — explicit claims, assumptions, confounders, uncertainty, and evidence references)

---

## 4. FUNDAMENTAL INPUT REGISTER

ATLAS maintains a versioned registry of approved input classes across:
1. Macroeconomic Data (CPI, Core CPI, PCE, GDP, PMI, Employment, Wages, Fiscal/Trade balances)
2. Monetary Policy (Policy rates, statements, minutes, QE/QT, liquidity operations, FX intervention)
3. Rates, Yields, and Monetary Conditions (Nominal/real yields, breakevens, yield curves, OIS, differentials)
4. Currency and International Economic Data (Trade/current accounts, reserves, capital flows, external debt)
5. Financial and Corporate Data (Revenue, EPS, margins, cash flow, debt coverage, valuation ratios, guidance)
6. Physical Commodity Supply and Demand (Gold/Silver, Oil, Natural Gas physical flows & inventories — strictly distinct from speculative positioning)
7. Positioning and Sentiment (CFTC COT, futures OI, ETF flows, options skew, funding, liquidations — empirically evaluated for reflexivity)
8. News and Geopolitical Intelligence (Source-backed evidence only; headlines/rumours never treated as `OBSERVED_FACT`)
9. Cryptocurrency Fundamentals (Network activity, exchange reserves, issuance/burns, stablecoin liquidity, protocol/security changes — distinct from perp derivatives)

---

## 5. LAYERED ARCHITECTURE & CANONICAL CONTRACT ALIGNMENT

1. **Layer 1 — Source Registry**: Provider identity, authority tier, upstream origin ID (source independence), licensing, retention limits.
2. **Layer 2 — Ingestion (`src/lib/`)**: Scheduled vs. unscheduled paths (`FA-20`), retrieval metadata, deduplication, rate limits.
3. **Layer 3 — Normalization**: Canonical units, currency, UTC ISO-8601 timestamps, entity/instrument resolution (`CanonicalInstrument.instrument_id`), preserving original raw values.
4. **Layer 4 — Quality & Provenance (`src/domain/contracts.ts`)**: Authenticity, authority, completeness, temporal plausibility, SHA-256 digests (`sha256Hex`), explicit `isSyntheticOrCurated` disclosure, quarantine (`QUARANTINED`).
5. **Layer 5 — Immutable Fundamental Observations (`FundamentalObservationV1`)**: Facts with `occurredAtIso`, `publishedAtIso`, `retrievedAtIso`, `recordedAtIso` (never conflating retrieval time with publication time).
6. **Layer 6–7 — Domain Analyzers & Interpretation (`FundamentalInterpretationV1`)**: Regime-conditioned rules, statistical models, and strictly governed LLM extraction (`aiProviderService.ts` with `inputEvidenceIds[]` & `outputHash`).
7. **Layer 8 — Event Risk (`FundamentalEventRiskWindowV1`)**: Machine-evaluable `preEventStartIso`, `activeStartIso`, `activeEndIso`, `postEventEndIso`, clustered overlapping windows, revision/cancellation handling.
8. **Layer 9 — Fundamental Dossier (`FundamentalDossierSectionV1`)**: Indexed inside `TradeIntelligenceDossierV1` linked to `MarketSnapshotRef`.
9. **Layer 10 — Downstream Integration (`TradeDecisionV1` & `RiskAuthorizationRecordV1`)**: Consumed via canonical `v1.0` contracts by Adaptive Intelligence, Strategy Orchestrator, Risk Guardian, and Audit Ledger; zero direct OMS execution access.

---

## 6. CORE LIFECYCLE RULES (`FA-01` – `FA-23`)

- **Immutable Observations & Supersession (`FA-04`, `FA-10`)**: Lifecycle states `ACTIVE | EXPIRED | SUPERSEDED | REVOKED | CONTRADICTED | SUSPENDED | QUARANTINED`; `supersededBy` populated only on genuine replacement; revisions never rewrite historical knowledge.
- **Temporal & Point-in-Time Integrity (`FA-05`, `FA-07`, `FA-17`, `FA-19`, `FA-23`)**: All timestamps stored in UTC ISO-8601 (`occurredAtIso`, `publishedAtIso`, `retrievedAtIso`, `recordedAtIso`). Backtests and surprise engines must use exact point-in-time consensus snapshots (`consensusCapturedAtIso`). Curated or synthetic inputs must never fabricate recent timestamps to artificially clear freshness SLAs.
- **Source Independence (`FA-16`)**: Redistributed upstream series share one `upstreamOriginId` and do not constitute independent corroboration.
- **Contradictions & Uncertainty (`FA-13`, `FA-14`, `§14`)**: Conflicting evidence remains explicit (`contradictions[]`). Uncalibrated heuristic scores must not masquerade as calibrated probabilities.

---

## 7. REPOSITORY MODULE MAPPING (ALIGNED WITH `src/`)

In the current TypeScript modular monolith, logical responsibilities map incrementally onto `src/` rather than spawning unbacked standalone folders:
- `src/domain/contracts.ts` — Core `v1.0` envelopes, `EvidenceItemV1`, `ProvenanceRecordV1` (SHA-256), `TradeDecisionV1`, `FundamentalObservationV1`, `FundamentalEventRiskWindowV1`, and `FundamentalDossierSectionV1`.
- `src/domain/totalMarketIntelligence.ts` — 12-domain taxonomy, asset-class applicability, contradiction detector, 3-level explanations, and explicit `isSyntheticOrCurated` disclosure.
- `src/domain/riskAuthorization.ts` — Independent 8-step Risk Guardian pre-trade gate consuming `TradeDecisionV1` and event-risk bounds.
- `src/lib/marketDataConnectors.ts` & `src/lib/historicalDataStore.ts` — Live market feed connectors & persisted datasets.
- `src/lib/aiProviderService.ts` — Advisory-only `@google/genai` synthesis bound to verified dossier inputs (`FA-12`).
- `src/server/services/intelligenceDossierService.ts` & `src/server/routes/intelligence.routes.ts` — Dossier assembly, provenance ledger, and decision endpoints.

---

## 8. GOVERNANCE DECISIONS & IMPLEMENTATION PHASES

- **MVP Focus (Phases 1–4)**: Temporal truthfulness, `isSyntheticOrCurated` flagging, SHA-256 provenance, `TradeDecisionV1` (`BUY | SELL | WAIT | NO_TRADE`) persistence, and machine-evaluable scheduled `FundamentalEventRiskWindowV1` integration with Risk Guardian.
- **Deferred (Phases 5–7)**: Paid commercial macro/commodity subscriptions, automated concept decay feedback weights, and LLM unscheduled news ingestion pipelines until point-in-time backtest verification gates pass (`Max PSI <= 0.25`, out-of-sample incremental Sharpe lift across >=2 regimes).
