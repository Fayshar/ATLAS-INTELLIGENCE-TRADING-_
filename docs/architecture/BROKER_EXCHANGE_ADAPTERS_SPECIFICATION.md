# ATLAS Broker / Exchange Adapters — Technical Specification & Architecture (v1.0)

**Document Scope**: Execution Plane (`P4_EXECUTION`) & Infrastructure Layer (`src/lib/adapters/*`)  
**Safety Classification**: `ATLAS_LIVE_TRADING_ENABLED=false` Default Lock · Sandbox/Paper First · Fail-Closed Reconciliation  
**Supported Venues**:
- **Crypto Exchanges**: `BINANCE` (Spot & Testnet REST v3), `BYBIT` (Unified v5 REST/WS), `OKX` (Unified v5 REST/WS + Simulated Trading)
- **US Equities & Multi-Asset Institutions**: `ALPACA` (Equities/ETF/Crypto v2 REST), `IBKR` (Client Portal Gateway Web API + Multi-Asset)
- **FX, Metals & CFDs**: `OANDA` (v20 REST), `DERIV` (TLS WebSocket v3), `METAAPI_MT5` (MT4/MT5 Cloud Bridge)

---

## 1. Architectural Principles & Layer Separation

ATLAS enforces strict clean-architecture domain purity (`npm run lint:domain`):

1. **Pure Domain Layer (`src/domain/`)**:
   - `orderLifecycleFsm.ts`: Canonical 12-state Order Lifecycle FSM (`CREATED` -> `PENDING_SUBMISSION` -> `SUBMITTED` -> `ACKNOWLEDGED` -> `PARTIALLY_FILLED` -> `FILLED` / `CANCEL_PENDING` -> `CANCELLED` / `REJECTED` / `EXPIRED` / `UNKNOWN` / `RECONCILIATION_REQUIRED`) with explicit zero-blind-retry enforcement.
   - `brokerCapabilityRegistry.ts`: Venue capability definitions (asset classes, order types, post-only flags, notional bounds, required credential fields, sandbox vs. live base URLs).
   - `brokerIntegration.ts`: Pure routing tier policies (`PAPER_SIM`, `SHADOW_MIRROR`, `SANDBOX_API`, `GUARDED_LIVE_GATED`), rate-limit gates, and reconciliation sweep models.

2. **Infrastructure Adapter Layer (`src/lib/adapters/`)**:
   - Contains **all network I/O (`fetch` / `ws`), cryptographic request signing (HMAC-SHA256 hex/base64), protocol marshaling, and timeout handling**.
   - Exposes a single uniform contract via `BaseBrokerExchangeAdapter` so Execution Gateway, Risk Desk, L1 Co-Pilot, and API routes remain completely venue-agnostic.

```
[ Execution Gateway / L1 Co-Pilot / Express Routes ]
                        │
                        ▼
        [ BrokerAdapterRegistry ]  (O(1) provider resolution)
                        │
                        ▼
      [ BaseBrokerExchangeAdapter ]  (Abstract Template Method Orchestrator)
       ├── authenticate()            -> Unified credential unseal + handshake
       ├── submitOrder()             -> Live lock + symbol map + idempotent dispatch
       ├── pollOrderStatus()         -> Real-time status + 12-state FSM mapping
       ├── reconcileWorkingOrders()  -> Batch delta sweep across open orders
       ├── cancelOrder()             -> Idempotent cancellation
       └── fetchAccountSnapshot()    -> Balances, positions & resting orders
        │               │
        ▼               ▼
[Crypto Adapters]  [Equity / FX Adapters]
- Binance          - Alpaca
- Bybit            - IBKR
- OKX              - OANDA / Deriv / MetaApi MT5
```

---

## 2. Unified Authentication Flow

Every adapter authenticates through the centralized `authenticate(options)` template method, eliminating ad-hoc secret handling across connectors:

### 2.1 Credential Resolution Precedence
1. **Server Environment (`process.env`)**: Checked first for runtime-injected deployment secrets.
2. **AES-256-GCM Encrypted Vault (`BrokerCredentialVault`)**: If env vars are absent, `brokerConfigManager.resolveCredentials(providerId)` transparently queries the unlocked `SANDBOX_PAPER` vault keyring.
3. **Live Credential Storage & Dispatch Lock**: When `ATLAS_LIVE_TRADING_ENABLED !== "true"`, `LIVE_PRODUCTION` vault records cannot be sealed or resolved, and any attempt to submit live orders fails closed (`403 LIVE_TRADING_DISABLED`) prior to any network call.

### 2.2 Venue Authentication Strategies Matrix

| Provider | Asset Focus | Auth Mechanism | Sandbox / Paper Mechanism | Environment Header / Flag |
| :--- | :--- | :--- | :--- | :--- |
| `ALPACA` | US Equities, ETFs, Crypto | Static Keypair Headers (`APCA-API-KEY-ID`, `APCA-API-SECRET-KEY`) | `https://paper-api.alpaca.markets` (`ALPACA_PAPER=true`) | Endpoint separation |
| `IBKR` | US Equities, Futures, FX | Client Portal Gateway Session + Account Routing (`IBKR_GATEWAY_URL`, `IBKR_ACCOUNT_ID`) | Paper Gateway (`IBKR_PAPER=true`) + Gateway `/iserver/auth/status` | Gateway session tickle |
| `BINANCE` | Spot Crypto | `X-MBX-APIKEY` header + HMAC-SHA256 hex over query/body (`timestamp`, `recvWindow=5000`) | `https://testnet.binance.vision` (`BINANCE_USE_TESTNET=true`) | Endpoint separation |
| `BYBIT` | Unified Crypto Spot/Perp | `X-BAPI-API-KEY`, `X-BAPI-TIMESTAMP`, `X-BAPI-RECV-WINDOW`, HMAC-SHA256 hex (`ts+key+recv+payload`) | `https://api-testnet.bybit.com` (`BYBIT_USE_TESTNET=true`) | Endpoint separation |
| `OKX` | Unified Crypto Spot/Perp | `OK-ACCESS-KEY`, `OK-ACCESS-SIGN` (Base64 HMAC-SHA256 of `isoTs+method+path+body`), `OK-ACCESS-PASSPHRASE` | `https://www.okx.com` (`OKX_USE_DEMO=true`) | `x-simulated-trading: 1` |
| `OANDA` | Institutional FX & Metals | Bearer Token (`Authorization: Bearer <token>`) + `OANDA_ACCOUNT_ID` | `https://api-fxpractice.oanda.com` (`OANDA_ENVIRONMENT=practice`) | Endpoint separation |
| `DERIV` | FX, Metals, Crypto CFDs | WebSocket JSON RPC `{ authorize: token }` over `wss://ws.derivws.com/websockets/v3?app_id=...` | Virtual account loginid (`is_virtual = 1`) | Token-bound account |
| `METAAPI_MT5` | MT4/MT5 Bridge | Header `auth-token` + `METAAPI_ACCOUNT_ID` + region routing | Demo MT5 server profile (`METAAPI_ENVIRONMENT=demo`) | Account provisioning |

### 2.3 Secret Redaction & Telemetry Cache
- All responses, error stacks, and diagnostic logs pass through `brokerConfigManager.redactSecretsFromText()` and `redactSensitivePayload()` before leaving the adapter boundary.
- Successful probes update the 5-minute TTL validation cache and append latency samples (`NOMINAL < 150ms`, `ELEVATED 150-400ms`, `BOTTLENECK > 400ms`).

---

## 3. Normalized Order Submission Contract

### 3.1 Input Schema (`NormalizedOrderRequest`)
Callers supply ATLAS canonical representations; each concrete adapter translates fields using venue precision and enums:
- `clientOrderId`: Unique ATLAS idempotency key (sanitized per venue length rules: Alpaca `<=48`, Binance `<=36` `[A-Za-z0-9_-]`, Bybit `<=36`, OKX `<=32` alphanumeric, IBKR `<=32`).
- `atlasSymbol`: Canonical symbol (e.g., `BTC/USD`, `AAPL`, `EUR/USD`, `XAU/USD`).
- `side`: `'BUY' | 'SELL'`.
- `orderType`: `'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG'` (adapters degrade unsupported algo flags cleanly or enforce capability gate).
- `timeInForce`: Optional `'GTC' | 'DAY' | 'IOC' | 'FOK'` (default: `'GTC'` for crypto Spot & FX limit, `'DAY'` for US equities, `'FOK'` for market FX where required).
- `quantity`: Base asset quantity or Equity shares.
- `limitPrice`: Required when `orderType === 'LIMIT'`.
- `postOnly`: Optional maker-only flag for fee/policy enforcement on crypto venues.

### 3.2 Pre-Flight Safety Guards in `BaseBrokerExchangeAdapter.submitOrder()`
Before invoking `doSubmitOrder()`:
1. **Credential Gate**: Fail-closed (`REJECTED`) if unconfigured.
2. **Symbol Support Gate**: Rejects unsupported pairs locally with clear supported examples without consuming venue rate limit.
3. **Quantity / Limit Price Sanitization**: Rejects `<= 0`, non-finite values, or `LIMIT` orders missing a positive `limitPrice`.
4. **Live Trading Safety Lock**: Blocks any `!creds.isSandboxOrPaper` submission unless `process.env.ATLAS_LIVE_TRADING_ENABLED === 'true'`.
5. **Client-Side Rate Limit Guard**: Enforces monotonic token budget per adapter instance (`rateLimitRemaining`) so bursts degrade cleanly rather than risking venue IP bans.
6. **Timeout / Network Uncertainty Protocol**: If HTTP/WS throws an `AbortError` or transport failure **after** dispatch may have left the NIC, `submitOrder()` returns `accepted: false`, `status: 'UNKNOWN'`, `uncertain: true`, `fsmState: 'UNKNOWN'`, instructing the OMS to halt the symbol and resolve via `pollOrderStatus()` — **never blind retry**.

---

## 4. Real-Time Order Status Polling & 12-State FSM Normalization

### 4.1 Polling Contract (`pollOrderStatus`)
Each adapter implements `doPollOrderStatus(creds, request)` targeting the venue's authoritative order-lookup endpoint:
- **Alpaca**: `GET /v2/orders/{externalOrderId}` (or `GET /v2/orders:by_client_order_id?client_order_id=...`)
- **IBKR**: `GET /v1/api/iserver/account/order/status/{externalOrderId}` (fallback scan of `/v1/api/iserver/account/orders`)
- **Binance**: `GET /api/v3/order?symbol=...&orderId=...` (or `origClientOrderId`) — HMAC signed
- **Bybit**: `GET /v5/order/realtime?category=spot&orderId=...` (fallback `/v5/order/history`) — HMAC signed
- **OKX**: `GET /api/v5/trade/order?instId=...&ordId=...` — Base64 HMAC signed
- **OANDA**: `GET /v3/accounts/{accountId}/orders/{externalOrderId}`
- **MetaApi MT5**: `GET /users/current/accounts/{accountId}/orders/{externalOrderId}`
- **Deriv**: WebSocket `{ proposal_open_contract: 1, contract_id }`

### 4.2 Venue Status -> 12-State ATLAS Order FSM Mapping

| Venue Native States (Representative) | Normalized Adapter Status | Target `ExecutionOrderState12` | Terminal? |
| :--- | :--- | :--- | :--- |
| Alpaca `accepted`, `pending_new`, IBKR `PreSubmitted` | `NEW` | `SUBMITTED` | No |
| Binance `NEW`, Bybit `New`/`Created`, OKX `live`, Alpaca `new`, OANDA `PENDING` | `NEW` | `ACKNOWLEDGED` | No |
| `PARTIALLY_FILLED`, Bybit `PartiallyFilled`, OKX `partially_filled`, IBKR `Submitted` (with partial) | `PARTIALLY_FILLED` | `PARTIALLY_FILLED` | No |
| `FILLED`, Bybit `Filled`, OKX `filled`, OANDA `FILLED`, MetaApi `ORDER_STATE_FILLED` | `FILLED` | `FILLED` | **Yes** |
| `PENDING_CANCEL`, Alpaca `pending_cancel` | `CANCEL_PENDING` | `CANCEL_PENDING` | No |
| `CANCELED`, `CANCELLED`, Bybit `Cancelled`/`PartiallyFilledCanceled` | `CANCELLED` | `CANCELLED` | **Yes** |
| `REJECTED`, Bybit `Rejected`, MetaApi `ORDER_STATE_REJECTED` | `REJECTED` | `REJECTED` | **Yes** |
| `EXPIRED`, `EXPIRED_IN_MATCH`, Alpaca `expired` | `EXPIRED` | `EXPIRED` | **Yes** |
| Transport timeout / missing external record / unrecognizable payload | `UNKNOWN` | `UNKNOWN` | Halts symbol |

### 4.3 Backoff & Reconciliation Loop
- Active non-terminal orders follow bounded exponential backoff with jitter: `500ms -> 1000ms -> 2000ms -> 4000ms` (capped at `10000ms` or `retryAfterMs` header on `HTTP 429`).
- When reconciling `UNKNOWN` / `RECONCILIATION_REQUIRED` orders in the OMS, a successful `pollOrderStatus()` with an authoritative venue record supplies `reconciledByVenueQuery: true` to `transitionOrderState(...)`, safely closing split-brain uncertainty before lifting symbol execution halts.
