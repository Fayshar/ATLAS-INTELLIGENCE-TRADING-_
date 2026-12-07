# ATLAS Master Test Taxonomy (`/tests/`)

Indexes all automated tests across the repository (`T01..T18`) while keeping existing Vitest & Pytest test files in their verified working locations so zero test discovery paths break.

## Active Test Suites Verified (`npm test` -> `70 files / 331 tests passed`)
- **Pure Domain & Quantitative Math (`src/domain/*.test.ts`)**: `aaciEngine`, `alaiCeiIbfi`, `architectureSpecsCatalog`, `auditChain`, `authSecurity`, `brokerCapabilityRegistry`, `brokerIntegration`, `cloudAutonomyEngine`, `contracts`, `dualLaneStrategies`, `executionStructureFramework`, `forensicBacktester`, `fxproMt5Connector`, `liquiditySweepPocStrategies`, `marketInfrastructure`, `masterFormulaRegister`, `mccAnnualAndRatchet`, `mccTelemetry`, `mcdeEngine`, `microstructureCharts`, `newArchitectureEngines`, `operatorVerification`, `paperTradingEngine`, `phase1ExitGate`, `phase2QuantCiee`, `phase3Readiness`, `pidcpDiagnostics`, `productionValidation`, `qrlResearchEngine`, `quantAnalytics`, `riskInvariants`, `smsAndSagaAudit`, `soiAndSmcEngine`, `strategyBacktester`, `totalMarketIntelligence`, `tradingIntelligence`.
- **Infrastructure & Persistence (`src/lib/*.test.ts`)**: `durablePersistenceAndAuth`, `geminiResearchGateway`, `phases345Verification`.
- **Server, Security & E2E API (`src/server/*.test.ts`)**: `aaciControlPanel`, `atlasBackendRefactor`, `backendAuditRegressions`, `brokerVaultAndGuardian`, `cloudAutonomy`, `fxproMt5Bridge`, `l0ToL1Progression`, `mccEndToEnd`, `operatorVerification`, `phase0Acceptance`, `phase1Security`, `phase2GovernanceApi`, `phase3ProductionHardening`, `pidcpRegression`, `qrlApi`, `researchDirectivesApi`, `soiAndSmcApi`, `tradingIntelligence`, `ugandaAndSecurity`.
- **UI Component Suites (`src/components/**/*.test.tsx`)**: `BrokerLatencyMonitor`, `HourlyPnLD3Chart`, `MarketHeatmap`, `WorkspaceSidebar`, `charts/MicrostructureSuite`.
- **ATLAS Monolith Suites (`ATLAS/tests/*`)**:
  - `ATLAS/tests/unit/` (`intelligenceContractAndGraph`, `mathematicalCandleDecompositionEngine`, `pnlForensicsEngine`)
  - `ATLAS/tests/integration/` (`orchestratorAndBlueprintApi`)
  - `ATLAS/tests/security/` (`dependencyBoundariesAndLocks`)
  - `ATLAS/tests/backtesting/` (`researchDivisionWalkForward`)
  - `ATLAS/tests/simulation/` (`executionDivisionFsmAndPaper`)

## Sidecar Test Suites (On Disk — `.venv` Pending)
- `/backend/tests/` (`test_phase0_infra.py`, `test_trading_intelligence.py`)
- `/bridge/fxpro_mt5/tests/test_fxpro_bridge.py`
