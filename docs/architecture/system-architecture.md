# ATLAS Master System Architecture Overview (`docs/architecture/system-architecture.md`)

- **Operating Posture**: `PRIVATE_SINGLE_OWNER` (`fayshar0092@gmail.com`) · `RESEARCH_SIMULATION_SHADOW_PAPER` · `ATLAS_LIVE_TRADING_ENABLED="false"`
- **Architecture Pattern**: Modular Monolith with Pure Domain Isolation (`src/domain/`, enforced by `scripts/check_domain_purity.ts`) + Express Transport (`src/server/`) + React/Vite UI (`src/`) + Canonical 10-Division Facade (`ATLAS/`) + Optional Python/PostgreSQL/Redis Sidecar (`backend/`).

## Non-Negotiable System Invariants
1. `INTELLIGENCE_MUST_NEVER_OVERRIDE_RISK_GUARDIAN`
2. `FAIL_CLOSED`
3. `NO_UNVERIFIED_EXECUTION`
4. `NO_STRATEGY_SELF_APPROVAL`
5. `OWNER_AUTHORITY_ISOLATED`
6. `PAPER_LIVE_ENVIRONMENT_SEPARATION`
7. `RECONCILIATION_BEFORE_RETRY`

## Layer Boundaries
- **Presentation (`src/App.tsx`, `src/components/*`)**: Read/command consoles; never holds signing private keys or risk authority.
- **API Gateway & Workers (`server.ts`, `src/server/*`)**: JWT + RBAC + Step-Up MFA + single-use WS ticket + outbox relay.
- **Pure Domain (`src/domain/*`)**: Deterministic engines with zero `fs`, `http`, `fetch`, `express`, `firebase`, `crypto` node builtins, or `process.env` access.
- **Infrastructure (`src/lib/*`, `firestore.rules`, `backend/`)**: Cryptographic signing (`riskSigningAuthority.ts`), AES-256-GCM envelopes, atomic JSON store, external broker/market connectors.
- **Canonical Monolith (`ATLAS/*`)**: 10-division dependency enforcement (`CentralOrchestrator`), `IntelligenceResult` wrapper, and `AtlasKnowledgeGraph`.
