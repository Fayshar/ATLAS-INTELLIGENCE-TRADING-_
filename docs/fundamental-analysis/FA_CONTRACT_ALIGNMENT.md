# Document D — ATLAS Canonical Contract Alignment & Schema Blueprint

**Document ID:** `ATLAS-FA-CONTRACTS-001`  
**Inspected Source:** `src/domain/contracts.ts` (`v1.0`, 774 lines), `src/domain/totalMarketIntelligence.ts`, `src/domain/riskAuthorization.ts`, `src/domain/riskInvariants.ts`, `src/domain/eventOutboxCatalog.ts`, `src/types/atlas.ts`  
**Target Standard:** Fundamental Analysis Doctrine v0.2 (`ATLAS-MI-FAD-001`)  

---

## 1. Status of the 6 Core Canonical Contracts (`src/domain/contracts.ts`)

| # | Contract (`src/domain/contracts.ts`) | Verified Runtime Status | FA Alignment Gaps | Required Additive Changes (Non-Breaking) |
|---|---|---|---|---|
| **1** | `AtlasEventEnvelopeV1<T>` & `OutboxEventRecordV1` (`lines 98-118`) | **Active in Runtime** (`outboxRelayWorker.ts`, `durableServerStore.ts`) | `sourceModule` already includes `'FUNDAMENTAL_ANALYSIS'` (`line 31`), but `eventOutboxCatalog.ts` defines **zero** `FA_*` `AtlasEventType` members | Add `FA_OBSERVATION_RECORDED`, `FA_OBSERVATION_SUPERSEDED`, `FA_OBSERVATION_QUARANTINED`, `FA_EVENT_WINDOW_TRIGGERED`, `FA_EVENT_WINDOW_RESOLVED`, `FA_INTERPRETATION_ISSUED` to `AtlasEventType` |
| **2** | `EvidenceItemV1` & `ProvenanceRecordV1` (`lines 135-173`) | **Active in Runtime** (`contracts.test.ts`, `intelligenceDossierService.ts`) | `EvidenceItemV1.epistemicStatus` imports narrowed `EpistemicStatus` from `totalMarketIntelligence.ts` (missing `FORECAST`, `UNVERIFIED_CLAIM`, `STALE_CLAIM`, `CONTRADICTED_CLAIM`, `CURATED_BASELINE`); `ProvenanceRecordV1.subjectType` omits `'FUNDAMENTAL_OBSERVATION' \| 'FUNDAMENTAL_INTERPRETATION'` | Extend `EpistemicStatus` union (additive) + add optional `upstreamOriginId?: string`, `observationId?: string` on `EvidenceItemV1`; extend `ProvenanceRecordV1.subjectType` |
| **3** | `TradeIntelligenceDossierV1` (`lines 242-250`) | **Active in Runtime** (`contracts.ts`, `intelligence.routes.ts`) | **Does not embed `FundamentalDossierSectionV1`**; legacy `fundamentals` and `macroGeopolitical` arrays remain on base `TradeIntelligenceDossier` | Add optional `fundamentalSection?: FundamentalDossierSectionV1` (preserves all existing callers & UI consumers) |
| **4** | `TradeDecisionV1` (`lines 279-306`) | **Active in Runtime** (`buildTradeDecisionV1`, `decisionsHistory`) | `buildTradeDecisionV1` populates `supportingEvidence` / `contradictingEvidence` from `dossier.evidenceMatrix` only, ignoring `FundamentalInterpretationV1` & `FundamentalEventRiskWindowV1` | Populate optional `fundamentalObservationIds?: string[]` & `activeEventRiskIds?: string[]`; preserve `WAIT`/`NO_TRADE` semantics when `completenessStatus` is `STALE_EVIDENCE` or `INSUFFICIENT_EVIDENCE` |
| **5** | `RiskAuthorizationRecordV1` & `RiskRejectionRecordV1` (`lines 321-342`) | **Active in Runtime** (`riskAuthorization.ts`, `riskAndPaper.routes.ts`) | `AuthorizationStepId` has 8 steps only (`riskAuthorization.ts:10-18`); `RiskAuthorizationConditionsV1` lacks event-risk size throttle flags | Add Step 9 `EVENT_RISK_WINDOW_CHECK` to `AuthorizationStepId`; add optional `eventRiskThrottleApplied?: boolean`, `eventRiskMaxNotionalPct?: number` on `RiskAuthorizationConditionsV1` |
| **6** | `OmsExecutionEventBaseV1` (`lines 358-387`) | **Active in Runtime** (`buildOmsExecutionEventV1`, `executionEvents`) | **Compliant.** Already correlates `correlationId`, `decisionId`, `authorizationId`, `instrumentId`, `canonicalSymbol` | **No schema changes needed** (FA remains strictly isolated from OMS) |

---

## 2. Detailed Gap Analysis of Existing FA Schema Stubs (`contracts.ts:124-236`)

### 2.1 `EpistemicStatus` Alignment (`totalMarketIntelligence.ts:32-38` vs. Doctrine §4 / FA-02)
- **Verified Current Definition (`totalMarketIntelligence.ts:32-38`):**
  ```ts
  export type EpistemicStatus =
    | 'OBSERVED_FACT'
    | 'MODEL_OUTPUT'
    | 'ESTIMATE'
    | 'INTERPRETATION'
    | 'HYPOTHESIS'
    | 'UNKNOWN';
  ```
- **Gap:** Cannot distinguish forward forecasts (`FORECAST`), uncorroborated news/LLM extractions (`UNVERIFIED_CLAIM`), aged claims (`STALE_CLAIM`), superseded/disputed claims (`CONTRADICTED_CLAIM`), or static curated baselines (`CURATED_BASELINE`).
- **Required Backward-Compatible Extension:** Keep all 6 existing literals so zero existing callers break, and add:
  `| 'FORECAST' | 'UNVERIFIED_CLAIM' | 'STALE_CLAIM' | 'CONTRADICTED_CLAIM' | 'CURATED_BASELINE'`.

### 2.2 `FundamentalObservationV1` (`contracts.ts:175-201`)
**Verified Status:** Type-only stub — 0 runtime instances exist.

| Existing Field | Present? | Gap / Required Additive Extension |
|---|---|---|
| `observationId`, `sourceId`, `upstreamOriginId`, `provider`, `sourceRecordId` | Yes | Add `seriesId: string` (e.g., `'FRED:CPIAUCSL'`, `'SEC:0001045810:Revenues'`) for revision chain indexing |
| `instrumentId`, `canonicalSymbol` | Yes | Allow `'MACRO_GLOBAL'` or `instrumentIds: string[]` for multi-asset macro series (e.g., US CPI affects `SPY`, `GOLD`, `EUR/USD`, `BTC/USD`) |
| `primaryRole`, `secondaryRoles` | Yes | Compliant with `CONTEXT \| CONDITIONING \| EVENT_RISK \| PRIOR` |
| `epistemicStatus`, `status`, `supersededBy` | Yes | Add `supersedesId?: string`, `revisionNumber: number` (`0 = initial, 1+ = revision`), `validUntilIso?: string`, `quarantineReason?: string` |
| `originalValue`, `originalUnit`, `normalizedValue`, `normalizedUnit`, `currency` | Yes | Enforce non-null unit normalization + `periodLabel?: string` (e.g. `'2026-Q3'`, `'2026-10'`) |
| `occurredAtIso`, `publishedAtIso`, `retrievedAtIso`, `recordedAtIso` | Yes | Enforce invariant `occurredAtIso <= publishedAtIso <= retrievedAtIso <= recordedAtIso` at ingestion boundary |
| `rawDigest` | Yes | Keep SHA-256 (`sha256Hex`); add `consensusSnapshotId?: string` when linked to scheduled economic/earnings consensus |

### 2.3 `FundamentalEventRiskWindowV1` (`contracts.ts:203-218`)
**Verified Status:** Type-only stub — 0 runtime instances exist.

| Gap | Description | Additive Field Proposal |
|---|---|---|
| Missing policy guidance flags | `riskAuthorization.ts` needs machine-readable throttle/block policy per window phase | Add `policyActionInPreWindow: 'ALLOW' \| 'THROTTLE_50PCT' \| 'THROTTLE_25PCT' \| 'BLOCK_NEW_ENTRY'` and `policyActionInActiveWindow: 'BLOCK_NEW_ENTRY' \| 'THROTTLE_25PCT'` (allowing risk-reducing closes) |
| Missing trigger provenance | Unscheduled shocks (`FA-20`) need link to shock origin & update history | Add `triggeredByObservationId?: string`, `updatedAtIso: string`, `revisionCount: number` |
| Missing cluster escalation flag | `clusterId` exists (line 216), but lacks severity escalation flag when >= 2 HIGH events overlap | Add `isClusterEscalated?: boolean` |

### 2.4 `FundamentalDossierSectionV1` (`contracts.ts:220-236`)
**Verified Status:** Type-only stub — **not referenced inside `TradeIntelligenceDossierV1`**.

- **Required Additive Fields:**
  - `interpretationIds: string[]` (links to `FundamentalInterpretationV1` records)
  - `activeClusterIds: string[]`
  - `independentOriginCount: number` (after `upstreamOriginId` deduplication — `FA-16`)
  - `quarantinedCount: number`
  - `limitations: string[]` and `nonApplicableMetrics: Array<{ metric: string; reason: string }>`
- **Attachment:** Add `fundamentalSection?: FundamentalDossierSectionV1;` to `TradeIntelligenceDossierV1` (`contracts.ts:242-250`).

---

## 3. Missing Canonical Contracts to Add (`src/domain/contracts.ts`)

### 3.1 `FundamentalInterpretationV1` (Required by Doctrine §3 & §11)
Currently **absent**. Separates immutable measurement from reasoned claim:
```ts
export interface FundamentalInterpretationV1 {
  schemaVersion: '1.0';
  interpretationId: string;
  instrumentId: string;
  canonicalSymbol: string;
  horizon: TradingHorizon;
  primaryRole: FundamentalRole; // 'CONTEXT' | 'CONDITIONING' | 'EVENT_RISK' | 'PRIOR'
  stance: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CONFLICTING' | 'INSUFFICIENT_EVIDENCE';
  epistemicStatus: 'INTERPRETATION' | 'FORECAST' | 'UNVERIFIED_CLAIM';
  claimSummary: string;
  evidenceObservationIds: string[];   // Mandatory non-empty link to FundamentalObservationV1
  assumptions: string[];              // Explicit assumptions required to hold
  confounders: string[];              // Competing forces / alternative explanations
  invalidationConditions: string[];   // Machine/human triggers invalidating thesis
  regimeConditionedOn?: MarketRegime; // Prevents static unconditional asset biases (§14)
  calibratedConfidencePct: number | null; // Null until empirically calibrated (§16)
  heuristicScorePct?: number;         // Explicitly labeled non-calibrated score
  generatedBy: 'DETERMINISTIC_ANALYZER' | 'GOVERNED_LLM_EXTRACTOR';
  llmProvenance?: LlmExtractionProvenanceV1;
  validFromIso: string;
  validUntilIso: string;
  provenanceDigest: string;           // SHA-256
}
```

### 3.2 `FundamentalSourceRecordV1` (Required by `FA-08`, `FA-16`, `FA-22`)
```ts
export interface FundamentalSourceRecordV1 {
  schemaVersion: '1.0';
  sourceId: string;
  upstreamOriginId: string;           // Canonical origin for syndication deduplication
  displayName: string;
  authorityTier: 'TIER_1_OFFICIAL' | 'TIER_2_REGULATED_EXCHANGE' | 'TIER_3_VENDOR_CONSENSUS' | 'TIER_4_NEWS_UNVERIFIED';
  ingestionPath: 'SCHEDULED' | 'UNSCHEDULED' | 'BOTH';
  licensingTier: 'PUBLIC_OPEN' | 'COMMERCIAL_INTERNAL' | 'RESTRICTED_NO_REDISTRIBUTION';
  redistributionAllowed: boolean;
  attributionRequired: boolean;
  maxRetentionDays: number;
  defaultFreshnessSlaSec: number;
  status: 'ACTIVE' | 'DEGRADED' | 'SUSPENDED';
}
```

### 3.3 `ConsensusSnapshotV1` & `LlmExtractionProvenanceV1` (`FA-05`, `FA-12`, `FA-19`)
```ts
export interface ConsensusSnapshotV1 {
  schemaVersion: '1.0';
  consensusId: string;
  seriesId: string;
  periodLabel: string;
  expectedValue: number;
  unit: string;
  stdDev?: number;
  providerCount?: number;
  sourceId: string;
  consensusCapturedAtIso: string;     // MUST strictly precede actual release publishedAtIso
  actualObservationId?: string;
  surpriseZScore?: number;
}

export interface LlmExtractionProvenanceV1 {
  modelUsed: string;
  promptVersion: string;
  sourceSnapshotId: string;
  inputEvidenceIds: string[];
  outputHash: string;                 // sha256Hex(rawModelOutput)
  executionStatus: 'LIVE_GEMINI_VERIFIED' | 'DETERMINISTIC_FALLBACK';
  validationStatus: 'SCHEMA_VALID' | 'QUARANTINED_SCHEMA_ERROR' | 'FALLBACK_BYPASSED';
  recordedAtIso: string;
}
```

---

## 4. Instrument & Entity Crosswalk Alignment (`riskInvariants.ts` vs `mockInstrumentData.ts`)

**Verified Drift Observed:**
- `src/data/mockInstrumentData.ts` defines 9 `CanonicalInstrument` entries where display/market symbols are e.g. `BTC/USD`, `NVDA`, `GOLD`, `CRUDE-WTI`, `PRED-FED-RATE`, while `riskInvariants.ts` (`SYMBOLOGY_CROSSWALK` & `ASSET_SYMBOL_ALIASES`) maps aliases like `GC=F`, `GCZ26`, `XAU/USD`, `CL=F`, `KXFEDDEC26`.
- **Fundamental Entity Mapping Extension Needed (Non-Breaking):** Add an additive `fundamentalEntityMap` lookup keyed by `CanonicalInstrument.instrument_id` rather than altering `MarketAsset.symbol` (`BTC/USD` etc.), mapping each of the 9 canonical instruments to:
  - **Macro / Rate Identifiers:** e.g. `DGS10`, `DFII10` (10Y TIPS), `FEDFUNDS`, `CPIAUCSL`, `ECBDFR`, `IRSTCI01JPM156N`.
  - **Corporate Issuer Identifiers:** e.g. `NVDA` -> SEC EDGAR `CIK:0001045810`, `SPY` -> Index Basket + `SPX` aggregate series.
  - **Commodity / CFTC Identifiers:** e.g. `GOLD` -> CFTC contract code `088691`, `CRUDE-WTI` -> CFTC `067651` + EIA Petroleum series `PET.WCESTUS1.W`.
  - **Crypto On-Chain Identifiers:** `BTC/USD` -> Bitcoin network / stablecoin supply; `ETH/USD` -> Ethereum beacon/L1 issuance.

---

## 5. Backward-Compatibility Guarantee

1. **Zero Breaking Changes to Existing Endpoints:**
   - `GET /api/intelligence/dossier` continues returning all existing `TradeIntelligenceDossier` top-level fields (`fundamentals`, `macroGeopolitical`, `evidenceMatrix`, `contradictions`, `explanations`, `provenance`) while adding optional `fundamentalSection`.
   - `GET /api/decisions` and `replayDecisionCorrelationChain()` remain 100% backward compatible with existing `decisionsHistory` snapshots stored in `.atlas-data/atlas-state.json`.
   - `POST /api/paper/orders` keeps its exact request/response structure; Step 9 in `riskAuthorization.ts` only activates event-risk throttling/blocks when `activeEventWindows` is supplied and matches an active window (default empty `[]` preserves all 18 existing `riskInvariants.test.ts` tests).
2. **Client Firestore (`firestore.rules` & `atlasPersistence.ts`) Untouched:** Server-side FA vintages persist locally in `.atlas-data/fundamental-vintages.ndjson` without altering per-UID Firestore security schemas.
