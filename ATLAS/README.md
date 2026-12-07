# ATLAS Canonical Modular Monolith Architecture

Organized strictly in accordance with **ATLAS Master Architecture & Operational Blueprint (v1.0)** across Phased Delivery:

- **Phase 0**: Repository discovery & honest verification matrix (`docs/ATLAS_PHASE0_DISCOVERY_AND_CROSSWALK.md`).
- **Phase 1**: Canonical `IntelligenceResult` contract (`ATLAS/intelligence/contracts/intelligenceResult.ts`), Shared Knowledge Graph (`ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts`), and 8-state Strategy / 12-state Order lifecycle reconciliation.
- **Phase 2**: Central Orchestrator (`ATLAS/core/orchestrator/centralOrchestrator.ts`) registering all 10 divisions, validating dependency boundaries, enforcing the 11-stage Decision Pipeline (`OBSERVE -> ... -> LEARN`), and evaluating 6-state System Health (`HEALTHY | DEGRADED | WARNING | FAILED | RECOVERING | HALTED`).
- **Phase 3 onward**: Ten cleanly bounded divisions (`ATLAS/divisions/*`), extensible broker integrations (`ATLAS/integrations/brokers/{exness,oanda,interactive_brokers}` + Binance/crypto), governance (`ATLAS/governance/*`), infrastructure (`ATLAS/infrastructure/*`), and verification suites (`ATLAS/tests/*`).

> **Preservation Guarantee:** Verified implementations in `src/`, `server.ts`, `index.html`, and `backend/` remain intact and authoritative with zero duplicate ledgers or execution paths. Live trading remains hard-locked (`ATLAS_LIVE_TRADING_ENABLED=false`).
