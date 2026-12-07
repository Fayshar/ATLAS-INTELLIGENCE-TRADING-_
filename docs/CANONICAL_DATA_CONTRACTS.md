# ATLAS Canonical Data Contracts (`v1.0`)

**Status:** Active Foundation (`src/domain/contracts.ts`)  
**Principle:** Common typed language across Market Intelligence, ARATE, Adaptive Arbitration, Strategy Orchestrator, Risk Guardian, OMS/Execution Gateway, and Audit/Outbox replay.

---

## 1. Contract Hierarchy & Dependency Order

| Order | Contract | Primary Interface (`src/domain/contracts.ts`) | Purpose |
| :--- | :--- | :--- | :--- |
| **1** | **Event Envelope & Outbox** | `AtlasEventEnvelopeV1<T>`, `OutboxEventRecordV1` | Sequenced pub/sub transport with `schemaVersion`, `sourceModule`, `correlationId`, `causationId`, `snapshotRef`, and SHA-256 `payloadDigest`. |
| **2** | **Evidence & Provenance** | `EvidenceItemV1`, `ProvenanceRecordV1` | Traceable source/retrieval/publication UTC timestamps, epistemic status, `isSyntheticOrCurated` flag, and SHA-256 reproducibility chain. |
| **3** | **Trade Intelligence Dossier** | `TradeIntelligenceDossierV1` | 12-domain evidence matrix, contradictions, information gaps, 3-level explanations, bound to `MarketSnapshotRef` & `ProvenanceRecordV1`. |
| **4** | **Trade Decision** | `TradeDecisionV1` | First-class durable record for **`BUY`, `SELL`, `WAIT`, and `NO_TRADE`** carrying strategy version, regime, numeric economics (BPS), confidence/uncertainty, invalidation conditions, and risk linkage. |
| **5** | **Risk Authorization** | `RiskAuthorizationRecordV1`, `RiskRejectionRecordV1` | Independent 8-step Risk Guardian approval/rejection snapshot carrying `decisionId`, `limitsSnapshot`, conditions, expiry, and single-use HMAC/SHA-256 signature. |
| **6** | **OMS & Execution Events** | `OmsExecutionEventBaseV1` | Unified lifecycle union (`ORDER_ACCEPTED`, `ORDER_REJECTED`, `PARTIAL_FILL`, `ORDER_FILLED`, `ORDER_CANCELED`, `EXECUTION_TIMEOUT_UNCERTAIN`, `POSITION_RECONCILED`) using canonical UTC `occurredAtIso`. |

---

## 2. Fundamental Extension Contracts (`ATLAS-MI-FAD-001`)

- `FundamentalObservationV1` — Immutable factual measurement with `occurredAtIso`, `publishedAtIso`, `retrievedAtIso`, `recordedAtIso`, primary/secondary analytical roles, and lifecycle status (`ACTIVE | EXPIRED | SUPERSEDED | REVOKED | CONTRADICTED | SUSPENDED | QUARANTINED`).
- `FundamentalEventRiskWindowV1` — Scheduled/unscheduled UTC risk windows (`preEventStartIso`, `activeStartIso`, `activeEndIso`, `postEventEndIso`) consumable by Risk Guardian without news narrative ambiguity.
- `FundamentalDossierSectionV1` — Explicit completeness state and reference index embedded into `TradeIntelligenceDossierV1`.

---

## 3. Backward-Compatibility & Replay Rules

- All `v1.0` fields introduced onto legacy records (`Order`, `PaperFillRecord`, `BrokerDispatchReceipt`, `OutboxEventRecord`) are additive (`occurredAtIso` alongside legacy `.timestamp`), preserving React Command Centre tables and existing unit/integration suites.
- `replayDecisionCorrelationChain()` validates deterministic end-to-end linkage across `TradeDecisionV1` -> `RiskAuthorizationRecordV1` / `RiskRejectionRecordV1` -> `OmsExecutionEventBaseV1` -> `OutboxEventRecordV1`.
