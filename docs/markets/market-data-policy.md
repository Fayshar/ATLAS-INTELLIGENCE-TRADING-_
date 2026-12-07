# Market Data Policy (`docs/markets/market-data-policy.md`)

- **Core Rules (`INVARIANT_05`)**: Stale or invalid market data cannot authorize new exposure.
- **Verified Enforcements**:
  - Dual timestamping (`observedAt` vs `receivedAt`) & closed-bar filter (`barStart + timeframe <= now`) in `src/domain/marketInfrastructure.ts` and `src/server/services/marketEngineService.ts`.
  - Monotonic per-symbol sequence checks (`lastSequenceBySymbol`) and collar quarantine (`arateEngine.ts`).
  - Clear provenance tagging (`ProvenanceBadge.tsx`, `LIVE | PAPER | SHADOW | SIMULATED | SYNTHETIC | HISTORICAL | STALE | UNAVAILABLE | UNVERIFIED`).
