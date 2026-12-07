# ATLAS Module Dependency Map (`docs/architecture/dependency-map.md`)

Enforced programmatically by `ATLAS/core/orchestrator/centralOrchestrator.ts` (`validateArchitectureInvariants()`) and verified by `ATLAS/tests/security/dependencyBoundariesAndLocks.test.ts` and `scripts/check_domain_purity.ts`.

## Strict Directed Acyclic Flow

1. `01_MARKET_INTELLIGENCE` -> no upstream intelligence division dependencies.
2. `03_RELATIONSHIP_INTELLIGENCE` -> depends only on `01_MARKET_INTELLIGENCE`.
3. `04_ANALYTICAL_INTELLIGENCE` -> depends on `01`, `03`.
4. `02_RESEARCH_DISCOVERY` -> depends on `01`, `03`, `10_LEARNING_EVOLUTION` (proposal/feedback only).
5. `05_STRATEGY_INTELLIGENCE` -> depends on `01`, `02`, `03`, `04`. Never approves itself (`NO_STRATEGY_SELF_APPROVAL`).
6. `06_DECISION_INTELLIGENCE` -> depends on `01`, `03`, `04`, `05`. Produces `TradeDecisionV1` (`BUY / SELL / WAIT / NO_TRADE`).
7. `07_RISK_GUARDIAN` (**Independent**) -> depends on `01`, `06`, `09_PORTFOLIO_INTELLIGENCE`. **Sole owner** of `canGrantRiskAuthorization = true`.
8. `08_EXECUTION_INTELLIGENCE` -> depends on `01`, `07_RISK_GUARDIAN`. **Sole owner** of `canDispatchBrokerOrders = true`. Rejects orders lacking a valid single-use ECDSA P-256 Risk Token.
9. `09_PORTFOLIO_INTELLIGENCE` -> depends on `01`, `08_EXECUTION_INTELLIGENCE`. Maintains authoritative paper positions, FIFO lots, and USD/UGX/URA ledgers.
10. `10_LEARNING_EVOLUTION` -> observes `01`, `05`, `06`, `08`, `09`. Strictly read/propose only (`canMutateLiveStrategy = false`).

## Pure Domain Boundary Rule
- Nothing in `src/domain/` may import `src/lib/`, `src/server/`, `express`, `firebase`, `ws`, `node:fs`, `node:http`, `node:crypto`, or read `process.env`.
