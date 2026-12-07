# Master Algorithm Registry (`docs/algorithms/master-algorithm-registry.md`)

Crosswalks the **21 Master Algorithm Families (`A01..A21`)** from `ATLAS_Master_System_Skeleton` against the existing verified formula & engine registry (`src/domain/formulaRegistry.ts` and `src/domain/*`).

| ID | Family | Existing Authoritative Implementation | Status |
| --- | --- | --- | --- |
| `A01` | System Orchestration (`A01.01–A01.06`) | `ATLAS/core/orchestrator/centralOrchestrator.ts`, `src/server/services/autopilotService.ts` | `VERIFIED` |
| `A02` | Market Data Intelligence (`A02.01–A02.07`) | `src/domain/marketInfrastructure.ts`, `src/lib/marketDataConnectors.ts` | `VERIFIED` |
| `A03` | Market Structure (`A03.01–A03.07`) | `src/domain/smcStructureEngine.ts`, `src/domain/arateEngine.ts`, `src/domain/soiEngine.ts` | `VERIFIED` |
| `A04` | Auction Intelligence (`A04.01–A04.08`) | `src/domain/alaiIntelligence.ts`, `src/domain/liquiditySweepPocStrategies.ts` | `IMPLEMENTED_TS` |
| `A05` | Liquidity Intelligence (`A05.01–A05.08`) | `src/domain/ciee/detectors.ts`, `src/domain/liquiditySweepPocStrategies.ts` | `IMPLEMENTED_TS` |
| `A06` | Order Flow Intelligence (`A06.01–A06.08`) | `src/domain/quantAnalytics.ts`, `src/domain/ibfiIntelligence.ts` | `IMPLEMENTED_TS` |
| `A07` | Volume Intelligence (`A07.01–A07.02+`) | `src/domain/liquiditySweepPocStrategies.ts`, `src/domain/quantAnalytics.ts` | `PARTIAL` |
| `A08` | Volatility & Regime | `src/domain/quantAnalytics.ts` (GARCH(1,1), HMM), `src/domain/arateEngine.ts` | `VERIFIED` |
| `A09` | Candle Decomposition (MCDE) | `src/domain/mcdeEngine.ts`, `ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts` | `VERIFIED` |
| `A10` | Session & Time (GMOS) | `src/domain/gmosCalendar.ts`, `src/domain/soiEngine.ts` | `VERIFIED` |
| `A11` | Macroeconomic & Fundamental | `src/domain/totalMarketIntelligence.ts`, `src/domain/economicCalendar.ts` | `PARTIAL` |
| `A12` | Event-Driven Intelligence | `src/domain/economicCalendar.ts`, `src/domain/mccTelemetry.ts` | `PARTIAL` |
| `A13` | Intermarket & Cross-Asset | `src/domain/adaptiveIntelligence.ts`, `src/domain/soiEngine.ts` | `IMPLEMENTED_TS` |
| `A14` | Statistical, Bayesian & ML Core | `src/domain/quantAnalytics.ts`, `src/domain/formulaRegistry.ts`, `src/domain/tradingIntelligence.ts` | `VERIFIED` |
| `A15` | CIEE Concept Registry (`F01..F15`) | `src/domain/ciee/{families,detectors,orderBlockFsm}.ts` | `VERIFIED` |
| `A16` | Strategy Discovery & Utility Arbitration | `src/domain/strategyOrchestrator.ts`, `src/domain/ciee/decisionLifecycle.ts` | `VERIFIED` |
| `A17` | Portfolio Allocation & Sizing | `src/domain/portfolioSizing.ts`, `src/domain/paperTradingEngine.ts` | `VERIFIED` |
| `A18` | Independent Risk Guardian | `src/domain/riskAuthorization.ts`, `src/domain/riskInvariants.ts`, `src/domain/killSwitchFsm.ts` | `VERIFIED` |
| `A19` | Execution & Reconciliation | `src/domain/orderLifecycleFsm.ts`, `src/domain/brokerIntegration.ts` | `VERIFIED (Paper)` |
| `A20` | Quantitative Validation | `src/domain/strategyBacktester.ts`, `src/domain/forensicBacktester.ts`, `src/domain/qrlResearchEngine.ts` | `VERIFIED` |
| `A21` | Learning, Drift & Excursion (SMS/AACI) | `src/domain/smsMonitor.ts`, `src/domain/excursionLabeler.ts`, `src/domain/aaciEngine.ts` | `VERIFIED` |
