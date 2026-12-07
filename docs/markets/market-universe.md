# Market Universe (`docs/markets/market-universe.md`)

- **Asset Coverage**: Forex, Precious Metals / Commodities, Global Equities / Indices (e.g. CME MES), Cryptocurrency Spot/Perps.
- **Broker Adapters & Eligibility (`src/domain/brokerCapabilityRegistry.ts`, `src/lib/brokerExecutionAdapters.ts`)**:
  - **In-Process Paper**: `PAPER_SIM` (active).
  - **Read-Only Demo Observation**: `FXPRO_MT5` (`bridge/fxpro_mt5/`, `maxOrderNotionalUsd: 0`).
  - **Sandbox / Paper Configured Extensions**: `EXNESS`, `BINANCE` (Spot Testnet / Maker-Only policy), `IBKR`, `OANDA`, `METAAPI_MT5`, `ALPACA`, `BYBIT`, `OKX`, `DERIV`.
  - **Eligibility Guarantee**: Registry/folder presence does **not** grant live eligibility; `ATLAS_LIVE_TRADING_ENABLED="false"` blocks all live production routing.
