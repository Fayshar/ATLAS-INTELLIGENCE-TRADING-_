# ATLAS Data Flow (`docs/architecture/data-flow.md`)

1. **Market Ingestion**: External REST/WS (`src/lib/marketDataConnectors.ts`) & FxPro Read-Only Bridge (`bridge/fxpro_mt5/`) -> `src/server/services/marketEngineService.ts` (dual `observedAt`/`receivedAt`, monotonic sequence checks, collar quarantine, weekend/session isolation).
2. **Market Intelligence**: `arateEngine.ts`, `soiEngine.ts`, `smcStructureEngine.ts`, `mcdeEngine.ts`, `gmosCalendar.ts`, `economicCalendar.ts` -> unified snapshot + `IntelligenceResult`.
3. **Strategy Discovery & Arbitration**: `ciee/*` (`families`, `detectors`, `orderBlockFsm`, `decisionLifecycle`, `dossierBuilder`) & `strategyOrchestrator.ts` -> `TradeDecisionV1` (`BUY | SELL | WAIT | NO_TRADE`).
4. **Portfolio Sizing**: `portfolioSizing.ts` & `paperTradingEngine.ts` -> Ledoit-Wolf shrinkage covariance, `0.25x` Kelly cap, CVaR/CDaR checks.
5. **Independent Risk Guardian Gate**: `riskAuthorization.ts` + `riskSigningAuthority.ts` (ECDSA P-256 single-use token, `cR <= 0.10`, Kill Switch ARMED check).
6. **Execution & Reconciliation**: `orderLifecycleFsm.ts` (12 states) + `brokerIntegration.ts` -> single-use token consumption -> Paper Simulator or Sandbox Adapter (`UNKNOWN` -> `RECONCILIATION_REQUIRED` halt).
7. **Audit, Outbox & Learning**: `auditChain.ts` (SHA-256) -> `durableServerStore.ts` / `ledgerArchiveService.ts` -> `smsMonitor.ts` & `excursionLabeler.ts` -> `aaciEngine.ts` (proposal-only).
