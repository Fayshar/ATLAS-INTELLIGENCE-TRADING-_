# Instrument Registry (`docs/markets/instrument-registry.md`)

- **Implemented Definitions**: `src/data/mockInstrumentData.ts`, `src/domain/brokerCapabilityRegistry.ts`, `src/domain/portfolioSizing.ts` (contract multipliers & tick sizing), `src/components/InstrumentMasterStudio.tsx`.
- **Known Blueprint Gap (`D04`)**: Dedicated `FuturesContractEngine` (expiration/rollover) and `OptionsAnalyticsEngine` (`GreeksCalculator`, `ImpliedVolatilityEngine`, `VolatilitySurfaceEngine`) are pending future implementation phases.
