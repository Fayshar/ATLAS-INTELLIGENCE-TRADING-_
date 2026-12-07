# ATLAS Algorithms Workspace (`/algorithms/`)

Canonical target directory for pure, stateless, reusable mathematical & trading algorithms (`A01..A21`) implementing the Section 10 `Algorithm` contract (`AlgorithmMetadata`, `AlgorithmInput`, `AlgorithmOutput`).

> **Current Reorganization Posture (Structural Only)**: Existing verified mathematical & analytical implementations remain in `/src/domain/*.ts` and `/ATLAS/divisions/*` to preserve all active imports and 331 passing tests without duplication or regressions. Each subdirectory below indexes its authoritative existing module(s) and records unextracted/pending components.

## Family Directory Crosswalk

| Subfolder | Blueprint Domain / Family | Current Authoritative Location |
| --- | --- | --- |
| `market-structure/` | `D01` / `A03`, `A09` | `src/domain/smcStructureEngine.ts`, `src/domain/mcdeEngine.ts`, `src/domain/arateEngine.ts`, `ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts` |
| `auction-theory/` | `D02` / `A04` | `src/domain/alaiIntelligence.ts`, `src/domain/liquiditySweepPocStrategies.ts` |
| `liquidity/` | `D01`, `D03` / `A05` | `src/domain/ciee/detectors.ts`, `src/domain/liquiditySweepPocStrategies.ts`, `src/domain/smcStructureEngine.ts` |
| `order-flow/` | `D03` / `A06` | `src/domain/quantAnalytics.ts`, `src/domain/ibfiIntelligence.ts`, `src/domain/microstructureCharts.ts` |
| `volume/` | `D01` / `A07` | `src/domain/liquiditySweepPocStrategies.ts`, `src/domain/quantAnalytics.ts` |
| `volatility/` | `D01`, `D08` / `A08` | `src/domain/quantAnalytics.ts` (GARCH(1,1), HMM), `src/domain/arateEngine.ts` |
| `statistical/` | `D08` / `A14` | `src/domain/formulaRegistry.ts`, `src/domain/quantAnalytics.ts` |
| `quantitative/` | `D08` / `A14` | `src/domain/quantAnalytics.ts`, `src/domain/tradingIntelligence.ts` |
| `bayesian/` | `D08` / `A14` | `src/domain/quantAnalytics.ts` (HMM posteriors) — *Bayesian inference extensions pending* |
| `machine-learning/` | `D08` / `A14` | `src/domain/tradingIntelligence.ts` (Platt/PAVA/ECE) — *Feature pipelines pending* |
| `intermarket/` | `D06` / `A13` | `src/domain/adaptiveIntelligence.ts`, `src/domain/soiEngine.ts`, `ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts` |
| `event-driven/` | `D05`, `D07` / `A11`, `A12` | Canonical Owner: `src/domain/economicCalendar.ts`, `src/domain/gmosCalendar.ts`, `src/domain/mccTelemetry.ts` |
| `strategy-arbitration/` | `D09` / `A16` | `src/domain/ciee/decisionLifecycle.ts`, `src/domain/strategyOrchestrator.ts`, `src/domain/adaptiveIntelligence.ts` |
| `registry/` | `D09` / `A01`, `A15` | `src/domain/formulaRegistry.ts`, `src/domain/ciee/families.ts`, `docs/algorithms/master-algorithm-registry.md` |
| `execution/` | `D10` / `A19` | `src/domain/orderLifecycleFsm.ts`, `src/domain/quantAnalytics.ts` (execution shortfall), `src/domain/brokerIntegration.ts` |
| `portfolio/` | `D06`, `D11` / `A17` | `src/domain/portfolioSizing.ts`, `src/domain/paperTradingEngine.ts` |
| `risk/` | `D11` / `A18` | `src/domain/riskAuthorization.ts`, `src/domain/riskInvariants.ts`, `src/domain/killSwitchFsm.ts`, `src/domain/atlasCeiIntelligence.ts` |
| `validation/` | `D12` / `A20`, `A21` | `src/domain/strategyBacktester.ts`, `src/domain/forensicBacktester.ts`, `src/domain/excursionLabeler.ts`, `src/domain/qrlResearchEngine.ts`, `src/domain/smsMonitor.ts` |
