# Document B — ATLAS Fundamental Analysis Target Architecture

**Document ID:** `ATLAS-FA-ARCH-001`  
**Target Standard:** ATLAS Fundamental Analysis Doctrine v0.2 (`ATLAS-MI-FAD-001`)  
**Alignment:** Canonical Data Contracts `v1.0` (`src/domain/contracts.ts`) & Modular Monolith (`server.ts`, `src/domain/`, `src/lib/`, `src/server/`)  
**Principle:** *Extend Without Duplication. Preserve Every Boundary. Evidence Before Execution.*

---

## 1. Architectural Design Principles

1. **Preserve the Existing Modular Monolith**: All new capabilities fit cleanly into ATLAS's existing 3-tier backend layout:
   - `src/domain/*`: Pure, deterministic TypeScript (zero I/O, zero `Date.now()` / `new Date()` fallbacks, zero `Math.random()`, SHA-256 provenance via `auditChain.ts`).
   - `src/lib/*`: External REST/feed adapters (`fundamentalConnectors.ts`, `aiProviderService.ts`) and dedicated storage (`fundamentalStore.ts`, `durableServerStore.ts`).
   - `src/server/*`: Orchestration services (`intelligenceDossierService.ts`, `fundamentalService.ts`), workers (`marketLoopWorker.ts` / `fundamentalPollWorker.ts`, `outboxRelayWorker.ts`), and additive `/api/fundamental/*` routes.
2. **Zero Functional Duplication**:
   - **Technical / Microstructure**: Remains exclusively in `arateEngine.ts`.
   - **Cross-Asset Correlation & Statistical Drift**: `quantAnalytics.ts` (`computeCrossAssetCorrelationMatrix`, feature drift PSI) remains the statistical engine; Fundamental Analysis supplies economic transmission priors and conditioning hypotheses without re-implementing correlation matrices.
   - **Arbitration & Strategy Selection**: `adaptiveIntelligence.ts` and `strategyOrchestrator.ts` remain final selectors of `BUY | SELL | WAIT | NO_TRADE`.
   - **Pre-Trade Risk Authority**: `riskAuthorization.ts` + `riskInvariants.ts` remain the sole authority issuing `ShortLivedAuthorizationToken`. Fundamental Analysis **never sizes positions, modifies stops directly, or calls OMS**.
3. **Backward-Compatible Frontend & API Contracts**:
   - Existing `GET /api/intelligence/dossier`, `GET /api/intelligence/provenance`, `GET /api/decisions`, `POST /api/strategy/evaluate-candidates`, `POST /api/paper/orders`, and WebSocket frames remain structurally intact.
   - New fundamental fields (`fundamentalSection`, `fundamentalObservations`, `eventRiskWindows`) are strictly additive on `TradeIntelligenceDossierV1` and served via additive endpoints under `/api/fundamental/*`.
4. **Honest Fallback & Epistemic Isolation**:
   - Curated baseline data (`isSyntheticOrCurated: true`) must carry fixed historical provenance timestamps (never `nowIso - 1800s`), report `epistemicStatus: 'CURATED_BASELINE'`, and fail SLA freshness checks honestly when real connectors are offline or unconfigured.

---

## 2. Target 10-Layer Module Ownership Map

| Layer | Doctrine Responsibility | Existing Anchor File | Additive / Refactored Target Owner | Key Invariant |
|---|---|---|---|---|
| **L1 — Source Registry** | Provider identity, authority tier, `upstreamOriginId`, licensing, retention | None (`string` labels in `totalMarketIntelligence.ts`) | **NEW** `src/domain/fundamentalRegistry.ts` + persisted registry in `fundamentalStore.ts` | Two feeds sharing `upstreamOriginId` count as **1** independent origin (`FA-16`) |
| **L2 — Ingestion** | Scheduled vs. unscheduled paths (`FA-20`), rate limiting, retry, raw payload archival | `src/lib/marketDataConnectors.ts` (price-only) | **NEW** `src/lib/fundamentalConnectors.ts` + `src/server/workers/fundamentalPollWorker.ts` | Raw payload SHA-256 computed immediately at fetch boundary |
| **L3 — Normalization** | Unit/currency canonicalization, UTC ISO-8601 timestamps, entity/instrument resolution | `src/domain/riskInvariants.ts` (`SYMBOLOGY_CROSSWALK`) | **NEW** `src/domain/fundamentalNormalization.ts` + extended `SYMBOLOGY_CROSSWALK` | Preserves `originalValue`/`originalUnit` alongside `normalizedValue`/`normalizedUnit` |
| **L4 — Quality & Provenance** | Temporal plausibility, authority check, SHA-256 digest, quarantine | `src/domain/contracts.ts`, `src/domain/auditChain.ts` | **EXTEND** `src/domain/contracts.ts` + `src/domain/fundamentalNormalization.ts` | Rejects `publishedAtIso > retrievedAtIso` or synthetic `nowIso` offsets (`FA-07`, `FA-23`) |
| **L5 — Observation & Vintage Store** | Immutable `FundamentalObservationV1`, revisions, supersession, `consensusCapturedAtIso` | `src/lib/durableServerStore.ts` (state JSON), `historicalDataStore.ts` | **NEW** `src/lib/fundamentalStore.ts` (`.atlas-data/fundamental-vintages.ndjson` + index) | Never overwrites historical records; point-in-time queries filter `recordedAtIso <= asOfUtc` |
| **L6 — Domain Analyzers** | Macro, Monetary/Rates, Surprise, Equities, Commodities, Crypto, Positioning | `src/domain/totalMarketIntelligence.ts` (curated stubs) | **NEW** `src/domain/fundamentalAnalyzers.ts` + refactor `totalMarketIntelligence.ts` | Non-applicable metrics explicitly rejected (`FA-06`); zero hardcoded Gold/FX scores |
| **L7 — Interpretation & Governed LLM** | `FundamentalInterpretationV1`, assumptions, confounders, invalidation, Gemini extraction | `src/lib/aiProviderService.ts`, `gemini.routes.ts` | **EXTEND** `aiProviderService.ts` + **EXTEND** `contracts.ts` (`FundamentalInterpretationV1`) | LLM outputs tagged `INTERPRETATION` or `UNVERIFIED_CLAIM`; stores `inputEvidenceIds[]` & `outputHash` (`FA-12`) |
| **L8 — Event-Risk Engine** | `FundamentalEventRiskWindowV1`, pre/active/post windows, clustering, cancellation | `upcomingCatalysts` strings in `totalMarketIntelligence.ts` | **NEW** `src/domain/fundamentalEvents.ts` | Handles clustered overlaps, unscheduled shock triggers, and revisions (`FA-15`, `FA-20`) |
| **L9 — Fundamental Dossier Section** | Aggregates active observations, interpretations, event windows, completeness state | `TradeIntelligenceDossierV1` in `contracts.ts`, `intelligenceDossierService.ts` | **EXTEND** `intelligenceDossierService.ts` & `TradeIntelligenceDossierV1.fundamentalSection` | Completeness degrades cleanly (`STALE_EVIDENCE`, `CONFLICTING_EVIDENCE`, `INSUFFICIENT_EVIDENCE`) |
| **L10 — Downstream Integration** | Strategy weighting, Risk Guardian Step-9 event gate, OMS audit linkage, Calibration | `strategyOrchestrator.ts`, `riskAuthorization.ts`, `strategyBacktester.ts` | **EXTEND** `riskAuthorization.ts` (Step 9), `strategyBacktester.ts` (PIT), `quantAnalytics.ts` (calibration) | Risk Guardian throttles/blocks on active/pre event risk; FA has zero OMS access |

---

## 3. Target Architecture Diagrams

### 3.1 End-to-End Evidence-to-Decision-to-Risk Flow (Layers 1–10)

```mermaid
flowchart TB
    subgraph EXT["External Fundamental & Policy Providers"]
        P_SCHED["Scheduled Feeds<br/>(FRED, BLS, ECB, SEC EDGAR, CFTC COT, EIA)"]
        P_UNSCHED["Unscheduled Feeds<br/>(Central Bank Statements, Breaking News / RSS)"]
        P_LLM["@google/genai Extractor<br/>(aiProviderService.ts)"]
    end

    subgraph L23["L1-L4: Ingestion, Registry, Normalization & Quality (src/lib + src/domain)"]
        REG["Source Registry<br/>(upstreamOriginId, Tier, License)"]
        CONN["fundamentalConnectors.ts<br/>(Scheduled + Unscheduled Paths)"]
        NORM["fundamentalNormalization.ts<br/>(UTC ISO, Units, Symbology Crosswalk)"]
        QUAL["Quality & Provenance Gate<br/>(SHA-256, Temporal Plausibility, Origin Dedup)"]
    end

    subgraph L5["L5: Immutable Observation & Bitemporal Store (src/lib/fundamentalStore.ts)"]
        OBS_DB[("fundamental-vintages.ndjson<br/>Immutable FundamentalObservationV1<br/>+ ConsensusSnapshotV1")]
        EVT_DB[("FundamentalEventRiskWindowV1<br/>Active & Scheduled Windows")]
    end

    subgraph L68["L6-L9: Intelligence Core (src/domain/)"]
        ANALYZERS["fundamentalAnalyzers.ts<br/>(Surprise, Real Yields, Corporate, Commodity, Crypto)"]
        INTERP["FundamentalInterpretationV1<br/>(Claims, Assumptions, Confounders, Invalidation)"]
        EV_ENG["fundamentalEvents.ts<br/>(Pre/Active/Post Windows & Clustering)"]
        TMI["totalMarketIntelligence.ts<br/>(FundamentalDossierSectionV1 + Contradictions)"]
    end

    subgraph L10["L10: Downstream Consumers (Strict Boundary)"]
        STRAT["strategyOrchestrator.ts &<br/>adaptiveIntelligence.ts<br/>(TradeDecisionV1: BUY|SELL|WAIT|NO_TRADE)"]
        RISK["riskAuthorization.ts<br/>(Steps 1-8 + Step 9: Event-Risk Gate)"]
        OMS["paperTradingEngine.ts<br/>(Executes ONLY with 30s Single-Use Token)"]
    end

    P_SCHED --> CONN
    P_UNSCHED --> CONN
    P_UNSCHED --> P_LLM
    P_LLM -->|"Raw JSON + inputEvidenceIds[] + outputHash"| QUAL
    REG --> QUAL
    CONN --> NORM --> QUAL
    QUAL -->|"VALID -> ACTIVE / UNVERIFIED"| OBS_DB
    QUAL -->|"FAILED -> QUARANTINED"| OBS_DB
    OBS_DB --> ANALYZERS
    OBS_DB --> EV_ENG --> EVT_DB
    ANALYZERS --> INTERP --> TMI
    EVT_DB --> TMI
    TMI -->|"TradeIntelligenceDossierV1<br/>(with fundamentalSection)"| STRAT
    STRAT -->|"TradeDecisionV1"| RISK
    EVT_DB -->|"Direct Event-Risk Read"| RISK
    RISK -->|"ShortLivedAuthorizationToken"| OMS
```

### 3.2 Observation Revision, Supersession & Quarantine Lifecycle

```mermaid
stateDiagram-v2
    [*] --> QUARANTINED: Temporal implausibility / parse fail / license violation
    [*] --> ACTIVE: Verified Tier 1-2 source OR corroborated claim
    [*] --> EXPIRED: Retrieval exceeds freshnessSlaSec or validity horizon lapses

    ACTIVE --> SUPERSEDED: New revision/release arrives (sets supersededBy = newObsId)
    ACTIVE --> REVOKED: Source formally retracts record
    ACTIVE --> CONTRADICTED: Independent upstreamOriginId reports conflicting value beyond threshold
    ACTIVE --> SUSPENDED: Provider trust degraded / manual RISK_OFFICER suspension
    ACTIVE --> EXPIRED: validUntilIso < asOfUtc

    CONTRADICTED --> SUPERSEDED: Authoritative reconciliation resolves conflict
    SUSPENDED --> ACTIVE: Source health & checksum audit restored
    QUARANTINED --> [*]: Retained in immutable ledger (never deleted; excluded from decisions)
```

### 3.3 Event-Risk Window & Risk Guardian Gate Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Poller as fundamentalPollWorker
    participant EvtEng as fundamentalEvents.ts
    participant TMI as intelligenceDossierService
    participant Strat as strategyOrchestrator
    participant RG as riskAuthorization.ts (Risk Guardian)
    participant OMS as paperTradingEngine

    Poller->>EvtEng: Calendar Update / Breaking Policy Shock
    EvtEng->>EvtEng: Compute Pre-Event / Active / Post-Event UTC Windows & Cluster Overlap
    EvtEng-->>TMI: FundamentalEventRiskWindowV1[]
    TMI->>Strat: TradeIntelligenceDossierV1 (fundamentalSection + activeEventRiskIds)
    Strat->>RG: TradeDecisionV1 (BUY/SELL)
    Note over RG: Evaluates Steps 1-8 (Identity, Freshness, Margin, VaR, Loss, Slippage, Venue)
    RG->>EvtEng: Fetch active/clustered windows for instrumentId @ nowIso
    alt Phase == ACTIVE_WINDOW or UNSCHEDULED_SHOCK
        RG-->>Strat: REJECT (Step 9: EVENT_RISK_ACTIVE_BLOCK) — allow risk-reducing close only
    else Phase == PRE_EVENT or POST_EVENT_COOLDOWN
        RG->>RG: Enforce tightened maxNotionalUsd (e.g. 25%-50% cap) & wider minStopCheck
        RG-->>OMS: Issue ShortLivedAuthorizationToken (conditions.eventRiskThrottleApplied = true)
    else Phase == CLEAR
        RG-->>OMS: Issue Standard ShortLivedAuthorizationToken (30s TTL)
    end
```

### 3.4 Point-in-Time Bitemporal Vintage Backtest Query Flow (`asOfUtc`)

```mermaid
flowchart LR
    BT["strategyBacktester.ts<br/>Bar Timestamp = T_bar (UTC)"] -->|"Query asOfUtc = T_bar"| STORE["fundamentalStore.ts"]
    STORE -->|"Filter 1: recordedAtIso <= T_bar<br/>(Prevents Look-Ahead Bias)"| F1["Known Records at T_bar"]
    F1 -->|"Filter 2: Exclude records superseded<br/>WHERE supersedingRecord.recordedAtIso <= T_bar"| F2["Active Vintage at T_bar"]
    F2 -->|"Filter 3: consensusCapturedAtIso < publishedAtIso<br/>(Original Consensus Only)"| F3["Authentic Surprise & Conditioning State"]
    F3 -->|"Check validUntilIso & freshnessSlaSec against T_bar"| BT
```

---

## 4. Critical Architectural Boundary Decisions

### 4.1 Persistence Strategy: Avoiding `atlas-state.json` Bloat
- **Observed Problem:** `src/lib/durableServerStore.ts` serializes the entire `DurableAtlasState` object into `.atlas-data/atlas-state.json` via `JSON.stringify` on every state change. Storing thousands of historical macro revisions, SEC filings, news extractions, and consensus vintages inside `atlas-state.json` will degrade tick-loop latency (`marketLoopWorker.ts` runs every ~3.5s) and risk memory/IO stalls.
- **Target Architecture Decision:**
  - Keep `.atlas-data/atlas-state.json` lightweight: store only a summary reference (`activeSourceCount`, `latestFundamentalSyncIso`, `activeEventRiskIds`) or keep `DurableAtlasState` untouched for existing domain slices.
  - Introduce `.atlas-data/fundamental-vintages.ndjson` (append-only newline-delimited JSON managed by `src/lib/fundamentalStore.ts` with an in-memory indexed lookup map keyed by `(seriesId, instrumentId, recordedAtIso)`).
  - Why NDJSON append-only? Zero new native npm dependencies (`better-sqlite3` / `pg` not required for Phase 1–2), natural immutability (`FA-04`, `FA-10`), atomic line-append durability, trivial migration path to PostgreSQL/TimescaleDB in production, and zero risk of breaking existing `durableServerStore` tests.

### 4.2 Separation of Quantitative Intermarket vs. Fundamental Transmission
- **`src/domain/quantAnalytics.ts`** owns purely statistical price-return correlation (`computeCrossAssetCorrelationMatrix`) and feature distribution drift (`PSI`).
- **`src/domain/adaptiveIntelligence.ts`** owns real-time cross-domain stance arbitration and high-frequency intermarket lead-lag checks (`computeIntermarketSignals`).
- **`src/domain/fundamentalAnalyzers.ts`** owns **economic transmission hypotheses and conditioning context** (e.g., US 10Y real-yield shock conditioning Gold/Equity duration, Fed-ECB 2Y policy spread conditioning `EUR/USD`, EIA inventory surprise conditioning `CRUDE-WTI`). Every transmission rule must declare explicit regime validity bounds and empirical calibration metrics rather than fixed directional constants.

### 4.3 Strict Governance Over LLM Usage (`src/lib/aiProviderService.ts`)
- Gemini (`@google/genai`) may perform **unstructured-to-structured evidence extraction** (e.g., summarizing an FOMC statement or geopolitical wire into candidate claims, policy tone, and affected instruments) **only** when bound to:
  1. Versioned prompt ID (`promptVersion`) and model identifier (`modelUsed`).
  2. Explicit `inputEvidenceIds[]` linking back to archived raw source records.
  3. SHA-256 `outputHash` of the raw model output and strict TypeScript/schema validation.
  4. Forced epistemic tagging: **never** `OBSERVED_FACT` — always `INTERPRETATION` or `UNVERIFIED_CLAIM` until validated by a deterministic parser or Tier 1–2 source.
  5. Safe degradation: when `GEMINI_API_KEY` is absent or API fails (`isFallback === true`), fundamental dossier generation proceeds deterministically without synthetic "LLM insights".

### 4.4 Independent Risk Guardian Boundary
- `FundamentalDossierSectionV1` informs `TradeDecisionV1` (`BUY | SELL | WAIT | NO_TRADE`) through `strategyOrchestrator.ts` / `adaptiveIntelligence.ts`.
- `FundamentalEventRiskWindowV1` is consumed **independently** by `riskAuthorization.ts` (Step 9) so that even if a strategy or human operator submits an aggressive order during an FOMC release or unscheduled shock, **Risk Guardian independently throttles size or rejects non-risk-reducing entries** (`RISK_REJECTED: EVENT_RISK_ACTIVE_BLOCK`).
