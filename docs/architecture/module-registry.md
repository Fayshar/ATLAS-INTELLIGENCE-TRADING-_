# ATLAS Module Registry (`docs/architecture/module-registry.md`)

Maps every verified codebase module to its Universal Module Contract responsibilities (Identity, Dependencies, Authority, Source File).

| Module / Subsystem | Authoritative Path | Owner Division / Layer | Status |
| --- | --- | --- | --- |
| Central Orchestrator | `ATLAS/core/orchestrator/centralOrchestrator.ts` | Core | `VERIFIED` |
| Intelligence Contract & KG | `ATLAS/intelligence/{contracts/intelligenceResult.ts,knowledge_graph/knowledgeGraph.ts}` | Core Intelligence | `VERIFIED` |
| Canonical Data Contracts | `src/domain/contracts.ts` | Shared Domain Contracts | `VERIFIED` |
| Market Infrastructure & Feeds | `src/domain/marketInfrastructure.ts`, `src/lib/marketDataConnectors.ts` | `01_MARKET_INTELLIGENCE` | `VERIFIED` |
| GMOS & Economic Calendar | `src/domain/gmosCalendar.ts`, `src/domain/economicCalendar.ts` | `01_MARKET_INTELLIGENCE` (Event Owner) | `VERIFIED / PARTIAL FEED` |
| ARATE & SOI Engines | `src/domain/arateEngine.ts`, `src/domain/soiEngine.ts`, `src/domain/soiContracts.ts` | `01_MARKET_INTELLIGENCE` | `VERIFIED` |
| Quant Analytics & Formula Registry | `src/domain/quantAnalytics.ts`, `src/domain/formulaRegistry.ts`, `src/domain/tradingIntelligence.ts` | `02_RESEARCH_DISCOVERY` / `D08` | `VERIFIED` |
| Backtester & QRL | `src/domain/strategyBacktester.ts`, `src/domain/forensicBacktester.ts`, `src/domain/qrlResearchEngine.ts` | `02_RESEARCH_DISCOVERY` / `D12` | `VERIFIED` |
| Intermarket & Total Market Intel | `src/domain/adaptiveIntelligence.ts`, `src/domain/totalMarketIntelligence.ts` | `03` / `06` / `D05–D06` | `IMPLEMENTED_TS` |
| SMC, MCDE, ALAI, IBFI | `src/domain/{smcStructureEngine,mcdeEngine,alaiIntelligence,ibfiIntelligence}.ts` | `04_ANALYTICAL_INTELLIGENCE` | `VERIFIED` |
| CIEE 15-Family Engine & OB FSM | `src/domain/ciee/*` | `04` / `05` / `06` | `VERIFIED` |
| Strategy Orchestrator & SMS | `src/domain/{strategyOrchestrator,liquiditySweepPocStrategies,dualLaneStrategies,smsMonitor}.ts` | `05_STRATEGY_INTELLIGENCE` | `VERIFIED` |
| Risk Guardian & Kill Switch | `src/domain/{riskAuthorization,riskInvariants,killSwitchFsm,atlasCeiIntelligence}.ts`, `src/lib/riskSigningAuthority.ts` | `07_RISK_GUARDIAN` | `VERIFIED` |
| Execution Order FSM & Brokers | `src/domain/{orderLifecycleFsm,brokerIntegration,brokerCapabilityRegistry}.ts`, `src/lib/brokerExecutionAdapters.ts` | `08_EXECUTION_INTELLIGENCE` | `VERIFIED (Paper)` |
| Portfolio, Sizing & URA Ledger | `src/domain/{paperTradingEngine,portfolioSizing,mccTelemetry,uraTaxLedger}.ts` | `09_PORTFOLIO_INTELLIGENCE` | `VERIFIED` |
| Learning, Excursion & Readiness | `src/domain/{aaciEngine,excursionLabeler,productionValidation,phase3Readiness}.ts` | `10_LEARNING_EVOLUTION` | `VERIFIED` |
| Auth, MAS, Vault, Persistence | `src/domain/{authSecurity,masGovernance,operatorVerification,auditChain}.ts`, `src/lib/{serverAuth,cryptoEnvelope,durableServerStore}.ts` | Governance & Infra | `VERIFIED` |
