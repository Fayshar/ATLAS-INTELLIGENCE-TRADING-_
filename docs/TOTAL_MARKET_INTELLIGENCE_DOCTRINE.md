# ATLAS Total Market Intelligence Doctrine (Version 1.0)

**Classification:** Foundational Architectural Requirement  
**Applies To:** All ATLAS modules, quantitative engines, AI agents, strategy research pipelines, risk gates, execution desks, and analytical interfaces.  
**Core Axiom:** *No shortcuts. No blind spots. Evidence before execution.*

---

## 1. Mandatory Principles & Architectural Mapping

| # | Principle | Implementation Module & Contract |
|---|---|---|
| 1 | **Comprehensive Coverage** | 12-Domain `INTELLIGENCE_TAXONOMY` spanning Fundamental, Macroeconomic, Geopolitical, Financial Valuation, Technical Structure, Quantitative/Statistical, Behavioural Sentiment, L2 Microstructure, Cross-Asset, Derivatives/Vol, Risk Exposure, and Operational Venue Health. |
| 2 | **Asset-Specific Intelligence** | `getInstrumentFundamentalsProfile()` adapts valuation, catalysts, and risk vectors across Crypto Perpetuals, G10 Spot FX, Single-Name Equities / Index ETFs, Commodities, and CFTC Binary Prediction Contracts. |
| 3 | **Evidence Provenance** | Every `DomainEvidenceItem` and `ProvenanceRecord` preserves `sourceIdentity`, `publicationTimeIso`, `retrievalTimeIso`, `transformation`, `methodologyVersion`, `inputsDigest`, `parametersDigest`, and deterministic `reproducibilityHash`. |
| 4 | **Explicit Uncertainty** | All metrics and evidence items are tagged with `EpistemicStatus`: `OBSERVED_FACT`, `MODEL_OUTPUT`, `ESTIMATE`, `INTERPRETATION`, `HYPOTHESIS`, or `UNKNOWN`. |
| 5 | **No Silent Omissions** | Every dossier outputs all 12 taxonomy domains with explicit `EvidenceQualityState` (`VERIFIED`, `STALE`, `CONFLICTING`, `MISSING`, `UNAVAILABLE`, `NOT_APPLICABLE`) plus an `informationGaps` array. |
| 6 | **Contradictory Evidence** | `buildTradeIntelligenceDossier()` actively searches for counter-thesis evidence across VPIN toxicity (`CTR-VPIN-TOXICITY`), RSI/Z crowding (`CTR-RSI-OVERBOUGHT` / `OVERSOLD`), Quant directional disagreement (`CTR-QUANT-COUNTER-*`), macro headwinds, and PSI feature drift. |
| 7 | **Multi-Level Explanations** | Unified `MultiLevelExplanations` contract renders `foundational` (plain-English educational), `professional` (desk memo & invalidation levels), and `quantitative` (equations, OU parameters, reproducibility digest) from one verified dossier state. |
| 8 | **Reproducibility** | Deterministic FNV-1a digest chaining (`inputsDigest` + `parametersDigest` + `doctrine-v1.0` -> `reproducibilityHash`) ensures identical inputs yield identical hashes and provenance records (`intelligenceProvenanceLedger`). |
| 9 | **Independent Risk Authority** | `evaluatePaperOrderPreTrade()` and `evaluateBrokerRoutingGate()` execute independently; Kill Switch, VaR 99%, leverage caps, or halted broker sessions always trigger `riskAuthorityClear: false` and `ABSTAIN_NO_ACTION`. |
| 10 | **Explicit Abstention** | `AUTO` execution orders are strictly rejected server-side (`HTTP 422 DOCTRINE_ABSTENTION_VETO`) whenever the dossier returns `ABSTAIN_NO_ACTION`. |

---

## 2. The 16 Required Architectural Capabilities

1. **Total Market Intelligence Taxonomy**: `INTELLIGENCE_TAXONOMY` (12 domains, category applicability masks, per-domain freshness SLAs in seconds, `requiredForAction` gate flags, documented failure behaviours).
2. **Instrument and Asset Fundamentals Registry**: `getInstrumentFundamentalsProfile()` covering Equities (`NVDA`, `SPY`), Crypto (`BTC/USD`, `ETH/USD`), Forex (`EUR/USD`, `USD/JPY`), Commodities (`GOLD`, `CRUDE-WTI`), and Prediction Contracts (`PRED-FED-RATE`).
3. **Macroeconomic and Geopolitical Intelligence**: `evaluateMacroGeopoliticalFactors()` tracking real TIPS yields, global M2 net liquidity, semiconductor export controls, and maritime chokepoints with asset-specific sensitivity scores.
4. **Financial and Fundamental Analysis Engine**: Corporate multiples (`Forward P/E`, `EV/EBITDA`, balance-sheet net cash) enforced exclusively on `Equities`, emitting `NOT_APPLICABLE` for sovereign FX, crypto, physical commodities, and event contracts.
5. **Quantitative and Statistical Analysis Engine**: Integrates Stage 3 `computeAssetAlphaSignal` (`zScore`, `ouHalfLifeBars`, `hurstExponent`, `expectedEdgeBps`, `realizedVolPct`) and Feature Store PSI/KS drift checks.
6. **Technical and Market Structure Engine**: 24h range location, regime classification (`MEAN_REVERTING`, `TRENDING`, `HIGH_VOLATILITY`), and RSI(14) momentum bounds with 15s SLA.
7. **Microstructure and Derivatives Intelligence**: Combines L2 `analyzeMicrostructure` (`orderFlowImbalancePct`, `vpinToxicity`, `spreadBps`) with `buildVolatilitySurface` (30D IV vs RV VRP) while marking `DERIVATIVES_VOL` as `NOT_APPLICABLE` for bounded `[0, 100¢]` binary contracts.
8. **Cross-Asset Relationship Engine**: Rolling Pearson return correlation matrix (`computeCrossAssetCorrelationMatrix`) surfacing contagion/hedge interpretations.
9. **Sentiment and Behavioural Intelligence**: `behaviouralSentiment` distinguishing `OBSERVED_FACT` L2 flow (`OFI`, `VPIN`) from `MODEL_OUTPUT` crowding scores (`Fear/Greed` proxy).
10. **Intelligence Provenance Ledger**: Server-maintained bounded ledger (`/api/intelligence/provenance`) logging historical `ProvenanceRecord` hashes, source counts, coverage percentages, and methodology versions.
11. **Evidence Quality and Freshness Monitor**: Real-time SLA comparison (`ageSec` vs `slaSec`), feed health status, and S4 price-collar quality score evaluation (`dataQualityScore >= 98.0%`).
12. **Contradiction and Information Gap Detector**: Structured separation of active thesis contradictions (`CRITICAL`/`MODERATE`) vs blind-spot information gaps (`BLOCKING`/`ADVISORY`).
13. **Trade Intelligence Dossier**: `TradeIntelligenceDossier` JSON & UI plane (`GET /api/intelligence/dossier`, `POST /api/intelligence/check-abstention`) unifying all 12 domains for `INTRADAY`, `SWING`, `POSITION`, and `STRUCTURAL` horizons.
14. **Multi-Level Explanation Engine**: Single-source-of-truth engine across **3 Analytical Levels**:
    - **Level 1 (Foundational)**: Explains what the asset is, what moves its price, what the current market condition means, what important indicators show, what could make the trade succeed or fail, and concrete dollar/percentage potential loss & gap risk.
    - **Level 2 (Professional)**: Examines multi-timeframe structure (`5M`/`15M`/`1H`/`1D`), fundamental catalysts, technical confluence, volatility & liquidity, risk/reward & fractional Kelly sizing, correlation & portfolio VaR impact, and strategy performance across regimes.
    - **Level 3 (Institutional / Quantitative)**: Examines stochastic OU processes & Hurst inference, options IV term surfaces & VRP (or explicit `NOT_APPLICABLE` binary contract bounds), L2 microstructure OFI/VPIN toxicity, factor models & cross-asset Pearson transmission, regime-dependent predictive ensembles, Bayesian posterior edge & epistemic uncertainty decomposition, Almgren-Chriss market impact optimization, portfolio VaR & tail-risk decomposition, and PSI/KS model drift, overfitting & out-of-sample validation.
15. **Strategy Dependency Registry**: `evaluateStrategyDependencies()` mapping each `Strategy['type']` (`STAT_ARB`, `MARKET_MAKING`, `VOL_ARB`, `MOMENTUM`, `PREDICTION_ARB`) to required intelligence domains, coverage minimums, and PSI ceilings -> `ELIGIBLE` / `DEGRADED_WARN` / `ABSTAIN_BLOCKED`.
16. **Independent Risk and Authorization Boundary**: Strict ordering in `server.ts` (`/api/paper/orders`) where Independent Risk Guardian (`403`/`422`), Broker Routing Gate (`403`/`423`/`429`), and `AUTO` Doctrine Abstention Gate (`422 DOCTRINE_ABSTENTION_VETO`) enforce execution boundaries before settlement.

---

## 3. Validated Inputs, Reproducible Outputs & Failure Behaviours

- **Validated Input Contract (`BuildDossierInput`)**: Requires canonical `MarketAsset`, `timeframe`, `TradingHorizon`, `AssetAlphaSignal`, `MicrostructureMetrics`, `VolSurfacePoint[]`, `CorrelationMatrixPayload`, `FeatureDriftMetric[]`, optional `VenueFeedConnector` & `BrokerAdapterSession`, live VaR/leverage bounds, and optional deterministic `simulateMissingEvidence` / `nowIso`.
- **Deterministic Failure Behaviours**:
  - `Feed Disconnected` or `dataQualityScore < 98%` -> Marks `OPERATIONAL_VENUE` `UNAVAILABLE`/`STALE`, logs `BLOCKING` gap, triggers `ABSTAIN_NO_ACTION`.
  - `Max Feature PSI > 0.25` -> Marks `QUANTITATIVE_STAT` `CONFLICTING`, raises `CTR-FEATURE-DRIFT`, triggers `ABSTAIN_NO_ACTION`.
  - `Coverage < 75%` (e.g. simulated blackout of `FUNDAMENTAL` & `MACROECONOMIC`) -> Logs `BLOCKING` gaps, triggers `ABSTAIN_NO_ACTION`.
  - `Kill Switch Active / VaR Breach / Broker Halted` -> Forces `riskAuthorityClear: false` and `ABSTAIN_NO_ACTION`.
  - `Expected Net Edge < 0.5 bps` (neutral best-action evaluation) -> Triggers `ABSTAIN_NO_ACTION` due to insufficient economic value.
  - `VPIN >= 0.65` or `Quant Edge Opposes Proposed Side` -> Raises `CRITICAL` contradiction and `ABSTAIN_NO_ACTION`.

---

## 4. Verification & Explicit System Limitations

- **Unit & Integration Tests**: `src/domain/totalMarketIntelligence.test.ts` verifies taxonomy completeness, asset-class `NOT_APPLICABLE` enforcement, deterministic hashing, 3 explanation levels, `ABSTAIN_NO_ACTION` failure modes, and Strategy Dependency blocking; live HTTP endpoints are smoke-tested across normal, binary, equity, simulated-blackout, and `AUTO`-veto scenarios.
- **Explicit System Limitations**:
  1. Corporate fundamentals (`Forward P/E`, `EV/EBITDA`), central bank reserve flows, and macro factor scores are curated reference profiles rather than live commercial SEC EDGAR / Bloomberg B-PIPE subscriptions.
  2. Correlation matrices and Ornstein-Uhlenbeck half-life estimates assume local stationarity over the live rolling ring-buffer window.
  3. On-chain reserve metrics and behavioural crowding proxies remain probabilistic estimates (`ESTIMATE` / `MODEL_OUTPUT`) and must never be conflated with audited `OBSERVED_FACT` settlement data.
