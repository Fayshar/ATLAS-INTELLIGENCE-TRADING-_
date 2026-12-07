# ATLAS — FxPro MetaTrader 5 Connector Integration (Phase D2 Report)

**Posture:** `DEMO_ONLY` · `READ_ONLY` · `ATLAS_LIVE_TRADING_ENABLED="false"`  
**Broker:** `FxPro` | **Platform:** `MetaTrader 5` | **Default Server Label:** `FxPro-MT5`  
**VPS Provisioning:** None (ATLAS hosts the cloud backend + UI; the Windows MT5 Bridge runs on an operator-managed Windows machine).

---

## 1. Repository Discovery & Compatibility Assessment

- **ATLAS Cloud Stack:** React + TypeScript + Tailwind CSS frontend (`src/`), Express + WebSocket + TypeScript server (`src/server/`), pure deterministic domain layer (`src/domain/` enforced by `scripts/check_domain_purity.ts`), and modular architecture (`ATLAS/`).
- **Platform Constraint:** The official `MetaTrader5` Python package uses native MetaTrader 5 IPC bindings and **requires Microsoft Windows** alongside the installed MetaTrader 5 Desktop terminal. It cannot run directly inside a Linux cloud container.
- **Selected Phase D2 Architecture:** **Windows Host Python Bridge (`bridge/fxpro_mt5/`) -> Authenticated HTTPS Telemetry (`POST /api/brokers/fxpro-mt5/bridge/*`) -> ATLAS Cloud Backend (`src/lib/fxproMt5BridgeService.ts`, `src/server/routes/fxproMt5.routes.ts`) -> Pure Domain (`src/domain/fxproMt5Connector.ts`) -> Read-Only UI (`src/components/FxProMt5StatusPanel.tsx`).**
- **Existing Controls Preserved Untouched:** `src/domain/riskAuthorization.ts` (8-step authorization pipeline + ECDSA P-256 grants), `src/domain/authSecurity.ts` (PBKDF2/scrypt + TOTP + RBAC), and `ATLAS_LIVE_TRADING_ENABLED` hard lock remain intact.

---

## 2. Non-Bypassable Read-Only Design (Phase D2)

Read-only Demo safety is enforced independently across all five architectural layers:

1. **Windows Python Bridge (`bridge/fxpro_mt5/client.py`):**
   - Inspects `mt5.account_info()` on every cycle and requires `trade_mode == ACCOUNT_TRADE_MODE_DEMO (0)`, approved FxPro Demo server match, and exact configured login match. Fails closed on `REAL (2)`, `CONTEST (1)`, server mismatch, or mid-session account/server switches.
   - Only invokes MT5 read APIs (`account_info`, `terminal_info`, `symbol_info`, `symbol_info_tick`, `copy_rates_from_pos`, `positions_get`, `orders_get`, `history_orders_get`, `history_deals_get`).
   - `submit_order`, `modify_order`, `cancel_order`, `close_position`, `modify_sl_tp`, and `switch_account` immediately raise `ReadOnlyViolationError`.
2. **Pure Domain Layer (`src/domain/fxproMt5Connector.ts`):**
   - `FXPRO_MT5_CONSTRAINTS` locks `readOnly: true`, `demoOnly: true`, `executionAllowed: false`, `autoAccountSwitchAllowed: false`, `passwordStorageAllowed: false`.
   - `verifyFxProDemoAccountIdentity` transitions to `IDENTITY_LOCKOUT` on `NON_DEMO_ACCOUNT_REJECTED`, `SERVER_MISMATCH_REJECTED`, `ACCOUNT_LOGIN_MISMATCH`, or `UNEXPECTED_ACCOUNT_SWITCH`.
   - `assertFxProReadOnlyCapability` always returns `{ allowed: false, httpStatus: 403, code: 'FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN' }`.
3. **Broker Capability Registry (`src/domain/brokerCapabilityRegistry.ts`):**
   - Registers `FXPRO_MT5` (`integrationOrder: 10`, `readOnlyDemoOnly: true`, `supportedOrderTypes: []`).
   - `validateConnectorOrderCapability` hard-blocks any order attempt when `readOnlyDemoOnly === true`.
4. **ATLAS Cloud Backend (`src/lib/fxproMt5BridgeService.ts` & `src/server/routes/fxproMt5.routes.ts`):**
   - Execution routes (`/execute`, `/orders`, `/orders/:id/cancel`, `/positions/:symbol/close`, `/account/switch`) are authenticated (`requireAuth`), audited (`FXPRO_READ_ONLY_EXECUTION_BLOCKED`), and unconditionally return HTTP `403 FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN`.
5. **Frontend UI (`src/components/FxProMt5StatusPanel.tsx`):**
   - Renders account telemetry, normalized quotes, spreads, positions, and reconciliation status only. Zero order ticket controls, zero SL/TP buttons, and zero password inputs.

---

## 3. Security Threat Model & Credential Hygiene

| Threat / Risk | Mitigation Implemented |
|---|---|
| **MT5 password leakage** | Zero password fields in TypeScript schemas, `.env.example`, Firestore/state snapshots, HTTP payloads, or UI. Bridge telemetry containing `password`/`mt5Password`/`mt5_password` is rejected with `403 SECURITY_FORBIDDEN_PASSWORD_FIELD`. Logs and errors pass through `redactFxProSensitiveFields()` and `maskMt5Login()`. |
| **Rogue / unauthenticated telemetry injection** | Bridge requests require `X-ATLAS-Bridge-Id`, `X-ATLAS-Bridge-Timestamp`, `X-ATLAS-Bridge-Nonce`, and `X-ATLAS-Bridge-Signature` (HMAC-SHA256 over `${bridgeId}.${ts}.${nonce}.${sha256(canonicalJson)}`), verified with `crypto.timingSafeEqual`, ±60s clock skew check, and single-use nonce cache (`FXPRO_BRIDGE_NONCE_REPLAY`). |
| **Accidental Live/Real MT5 account login** | Account state defaults to `UNVERIFIED`. Real (`trade_mode=2`) or Contest (`trade_mode=1`) accounts, or unapproved servers, immediately trigger `IDENTITY_LOCKOUT` and reject telemetry with HTTP `403`. |
| **Mid-session MT5 terminal account switch** | First verified login hash and server string are pinned in memory; any subsequent switch emits `UNEXPECTED_ACCOUNT_SWITCH` (`403`) and halts ingestion. |
| **Corrupted / stale / duplicated ticks & candles** | `normalizeFxProSymbolQuote` rejects non-positive/inverted quotes and flags age > `FXPRO_MT5_MAX_QUOTE_AGE_MS`; `validateFxProCandleSeries` enforces OHLC invariants and strictly ascending timestamps; `ingestFxProTickBatch` deduplicates tick keys. |

---

## 4. Configuration Schema & Bridge <-> Cloud API Contract

### Server Environment Variables (`.env.example`)
- `FXPRO_MT5_ENABLED="false"`
- `FXPRO_MT5_BRIDGE_ID="fxpro-mt5-win-bridge-1"`
- `FXPRO_MT5_SERVER="FxPro-MT5"`
- `FXPRO_MT5_ALLOWED_DEMO_SERVERS="FxPro-MT5,FxPro-MT5 Demo,FxPro-Demo"`
- `FXPRO_MT5_LOGIN=""` (optional expected login pin; masked on display)
- `FXPRO_MT5_MAX_QUOTE_AGE_MS="5000"`
- `FXPRO_MT5_BRIDGE_SHARED_SECRET=""` (minimum 16 chars; server fails closed if absent)

### Windows Host Bridge Environment Variables (local OS only, never committed)
- `FXPRO_MT5_LOGIN` (numeric MT5 Demo login)
- `FXPRO_MT5_PASSWORD` (read locally solely for `mt5.initialize()`; never serialized or sent to ATLAS)
- `FXPRO_MT5_SERVER="FxPro-MT5"`
- `FXPRO_MT5_ALLOWED_DEMO_SERVERS="FxPro-MT5,FxPro-MT5 Demo,FxPro-Demo"`
- `FXPRO_MT5_TERMINAL_PATH` (optional path to `terminal64.exe`)
- `FXPRO_MT5_SYMBOLS="EURUSD,GBPUSD,USDJPY,XAUUSD,US30"`
- `ATLAS_BACKEND_URL="https://<your-atlas-cloud-url>"`
- `FXPRO_MT5_BRIDGE_ID="fxpro-mt5-win-bridge-1"`
- `FXPRO_MT5_BRIDGE_SHARED_SECRET` (must match ATLAS backend `FXPRO_MT5_BRIDGE_SHARED_SECRET`)

### HTTP Endpoints (`src/server/routes/fxproMt5.routes.ts`)
- `POST /api/brokers/fxpro-mt5/bridge/telemetry` — HMAC-signed push of Demo identity, account snapshot, quotes, candles, ticks, open positions, pending orders, and deals.
- `POST /api/brokers/fxpro-mt5/bridge/heartbeat` — HMAC-signed health report (`HEARTBEAT_OK`, `TERMINAL_MISSING`, `AUTH_FAILED`, `DISCONNECTED`, `RECONNECTING`).
- `GET /api/brokers/fxpro-mt5/status` (`PORTFOLIO_READ`) — Returns sanitized Phase D2 snapshot + server safety posture.
- `GET /api/brokers/fxpro-mt5/market-data` (`PORTFOLIO_READ`) — Normalized quotes, M15 candles, recent ticks, data-hygiene counters.
- `GET /api/brokers/fxpro-mt5/reconciliation` (`PORTFOLIO_READ`) — Positions, pending orders, historical deals, and read-only shadow reconciliation summary.
- `POST /api/brokers/fxpro-mt5/{execute|orders|orders/:id/cancel|positions/:symbol/close|account/switch}` — Always `403 FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN`.

---

## 5. Windows Host Requirements & Demo Connectivity Runbook

1. **Prerequisites (Operator-Managed Windows 10/11 or Windows Server Host — No VPS Provisioned by ATLAS):**
   - FxPro MetaTrader 5 Desktop terminal installed and logged in manually to an **FxPro Demo** account (`FxPro-MT5` / `FxPro-MT5 Demo` / `FxPro-Demo`).
   - Enable *Allow algorithmic trading* disabled or ignored cleanly; Phase D2 bridge never places trades.
   - Python 3.10+ (64-bit) with `pip install -r bridge/fxpro_mt5/requirements.txt`.
2. **Startup Steps:**
   - Configure matching `FXPRO_MT5_BRIDGE_SHARED_SECRET` on both ATLAS backend and Windows host OS environment.
   - Launch bridge: `python -m bridge.fxpro_mt5.main` (or `python -m bridge.fxpro_mt5.main --once` for single-shot smoke test).
   - Open ATLAS `Brokers` workspace -> inspect **FxPro MetaTrader 5 Bridge** card -> confirm `accountMode === DEMO`, `connectionState === CONNECTED_DEMO_VERIFIED`, `ZERO EXECUTION · READ-ONLY`, and incoming normalized quotes.
3. **Failure Recovery:**
   - `TERMINAL_MISSING`: Launch `terminal64.exe`, verify `FXPRO_MT5_TERMINAL_PATH`; bridge retries with bounded exponential backoff (`1.5s` up to `60s`).
   - `IDENTITY_LOCKOUT` (`NON_DEMO_ACCOUNT_REJECTED` / `UNEXPECTED_ACCOUNT_SWITCH`): Log out of Real/wrong account in MT5, log back into the approved FxPro Demo account, and restart the bridge process to reset session identity lock.
   - `FXPRO_BRIDGE_SIGNATURE_INVALID` / `FXPRO_BRIDGE_TIMESTAMP_EXPIRED`: Verify Windows NTP clock sync (within ±60s of UTC) and matching `FXPRO_MT5_BRIDGE_SHARED_SECRET`.

---

## 6. Known Limitations & Honest Acceptance Report

| Verification Domain | Status | Evidence & Environment Scope |
|---|---|---|
| Pure Domain Identity, Normalization, Dedup, Backoff & Redaction | **PASSED (Simulated)** | Verified by `src/domain/fxproMt5Connector.test.ts` and `src/domain/brokerCapabilityRegistry.test.ts`. |
| Python Bridge Logic & Read-Only/Demo Guardrails | **PASSED (Mocked MT5 Module)** | Verified by `bridge/fxpro_mt5/tests/test_fxpro_bridge.py` using injected mock `MetaTrader5` module on Linux (`Python 3.11.2`). |
| Bridge <-> ATLAS Backend HMAC Auth, Replay, Failure-Injection (All 16 Scenarios) & Audit Chain | **PASSED (Local Loopback HTTP)** | Verified by `src/server/fxproMt5Bridge.test.ts` running Express server with SHA-256 chain check (`verifyAuditChain`). |
| **Live Windows Host + Real MetaTrader 5 Terminal + FxPro-MT5 Demo Server** | **NOT EXECUTED HERE (Pending Operator Windows Run)** | Cannot execute in Linux cloud container because official `MetaTrader5` Python IPC requires Microsoft Windows and a running FxPro MT5 Desktop terminal. Follow Section 5 runbook on your Windows host to complete live Demo sign-off. |
