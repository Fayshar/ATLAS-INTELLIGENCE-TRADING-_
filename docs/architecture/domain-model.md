# ATLAS Domain Model (`docs/architecture/domain-model.md`)

Reconciles the **10-Division Runtime Monolith (`ATLAS/`)** with the **14 Engineering Domains (`D01..D14`)** from the 150-Lesson Blueprint.

| Engineering Domain (`D01..D14`) | Canonical Runtime Owner (`src/domain/` & `ATLAS/`) | Core Owned Entities / Value Objects |
| --- | --- | --- |
| `D01` Foundational Market Intelligence | `01_MARKET_INTELLIGENCE` (`marketInfrastructure.ts`, `arateEngine.ts`, `mcdeEngine.ts`, `smcStructureEngine.ts`) | `NormalizedTickRecord`, `MarketStateSnapshot`, `CandleGeometry` |
| `D02` Advanced Auction Intelligence | `04_ANALYTICAL_INTELLIGENCE` (`alaiIntelligence.ts`, `liquiditySweepPocStrategies.ts`) | Auction states, Rolling POC, Value Area metrics |
| `D03` Market Microstructure | `01_MARKET_INTELLIGENCE` & `04_ANALYTICAL_INTELLIGENCE` (`quantAnalytics.ts`, `microstructureCharts.ts`) | `OrderBookSnapshot`, `OFI`, `MicroPrice`, `VPIN` |
| `D04` Financial Instruments & Derivatives | `01_MARKET_INTELLIGENCE` & `08_EXECUTION_INTELLIGENCE` (`brokerCapabilityRegistry.ts`, `portfolioSizing.ts`) | `BrokerConnectorCapabilitySpec`, Contract multipliers |
| `D05` Macroeconomic & Fundamental Intelligence | `01_MARKET_INTELLIGENCE` (`totalMarketIntelligence.ts`, `economicCalendar.ts`) | `DomainEvidenceItem`, `FundamentalObservationV1` |
| `D06` Intermarket & Cross-Asset Intelligence | `03_RELATIONSHIP_INTELLIGENCE` (`adaptiveIntelligence.ts`, `soiEngine.ts`, `knowledgeGraph.ts`) | `IntermarketPairSignal`, `SoiSessionRelationStat`, `KnowledgeGraphEdge` |
| `D07` Event-Driven Market Intelligence | **Canonical Owner: `01_MARKET_INTELLIGENCE`** (`economicCalendar.ts`, `gmosCalendar.ts`, `mccTelemetry.ts`) | `ConfiguredMacroEvent`, `FundamentalEventRiskWindowV1` (consumed read-only by `06`/`07`) |
| `D08` Quantitative Intelligence | `02_RESEARCH_DISCOVERY` (`quantAnalytics.ts`, `tradingIntelligence.ts`, `formulaRegistry.ts`) | `FormulaRegistryRecord`, `HmmFilterResult`, `StatisticalValidationReport` |
| `D09` Strategy Engineering | `05_STRATEGY_INTELLIGENCE` & `06_DECISION_INTELLIGENCE` (`strategyOrchestrator.ts`, `ciee/*`, `strategyLifecycle.ts`) | `TradeCandidate`, `TradeDecisionV1`, `CIEEDossier`, `OrderBlockState5` |
| `D10` Execution & Trading Operations | `08_EXECUTION_INTELLIGENCE` (`orderLifecycleFsm.ts`, `brokerIntegration.ts`) | `ExecutionOrderState12`, `OmsExecutionEventBaseV1` |
| `D11` Portfolio & Risk Intelligence | `09_PORTFOLIO_INTELLIGENCE` & `07_RISK_GUARDIAN` (`riskAuthorization.ts`, `killSwitchFsm.ts`, `paperTradingEngine.ts`, `uraTaxLedger.ts`) | `ShortLivedAuthorizationToken`, `RiskGrantState7`, `KillSwitchFsmState`, `PaperPosition`, `UraTaxEntry` |
| `D12` Quantitative Validation | `02_RESEARCH_DISCOVERY` & `10_LEARNING_EVOLUTION` (`strategyBacktester.ts`, `forensicBacktester.ts`, `excursionLabeler.ts`, `qrlResearchEngine.ts`) | Walk-Forward reports, CSCV/PBO, DSR, MFE/MAE labels |
| `D13` Autonomy & Governance | `ATLAS/governance/*` & `src/domain/{masGovernance,authSecurity,phase3Readiness}.ts` | `MasModuleDescriptor`, `AutonomyLevel`, `AdrPromotionRecord` |
| `D14` System Assurance & Observability | `ATLAS/infrastructure/*` & `src/domain/{smsMonitor,productionValidation,auditChain}.ts` | `SmsHealthStatus`, `AuditRecord`, `ProductionReadinessReport` |
