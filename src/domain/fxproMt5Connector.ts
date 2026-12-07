// Pure Domain Layer — FxPro MetaTrader 5 Connector (Phase D2: Read-Only Demo Observation & Market/Account Telemetry)
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.
// SECURITY INVARIANT: Passwords are NEVER permitted in this module, telemetry payloads, config schemas, logs, or UI.
// SAFETY INVARIANT: ZERO execution (no orders, modifications, cancellations, closes, SL/TP changes, transfers, or account switches).

import { sha256Hex } from './auditChain.ts';

export const FXPRO_MT5_CONSTRAINTS = {
  broker: 'FxPro',
  platform: 'MetaTrader 5',
  defaultServerLabel: 'FxPro-MT5',
  phase: 'D2_READ_ONLY_DEMO',
  readOnly: true,
  demoOnly: true,
  executionAllowed: false,
  autoAccountSwitchAllowed: false,
  passwordStorageAllowed: false,
} as const;

export type FxProAccountMode = 'UNVERIFIED' | 'DEMO' | 'REAL' | 'CONTEST';

export type FxProConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED_UNVERIFIED'
  | 'CONNECTED_DEMO_VERIFIED'
  | 'IDENTITY_LOCKOUT'
  | 'TERMINAL_MISSING'
  | 'AUTH_FAILED'
  | 'RECONNECTING';

export type FxProBlockedCapabilityAction =
  | 'ORDER_SUBMIT'
  | 'ORDER_MODIFY'
  | 'ORDER_CANCEL'
  | 'POSITION_CLOSE'
  | 'SL_TP_MODIFY'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'ACCOUNT_SWITCH'
  | 'LIVE_TRADING_ENABLE'
  | 'RISK_GUARDIAN_OVERRIDE';

export interface FxProMt5Config {
  enabled: boolean;
  bridgeId: string;
  serverLabel: string;
  allowedDemoServers: string[];
  expectedLoginMasked?: string;
  maxQuoteAgeMs: number;
  maxCandleBarsPerSymbol: number;
  reconnectBaseDelayMs: number;
  reconnectMaxDelayMs: number;
  maxReconnectAttempts: number;
}

export interface FxProMt5IdentityObservation {
  login: string | number;
  server: string;
  company?: string;
  tradeModeRaw: number | 'DEMO' | 'CONTEST' | 'REAL' | 'UNVERIFIED';
  currency?: string;
  leverage?: number;
  tradeAllowed?: boolean;
  terminalConnected?: boolean;
  terminalName?: string;
  terminalBuild?: number;
}

export interface FxProIdentityVerificationResult {
  verifiedDemo: boolean;
  accountMode: FxProAccountMode;
  connectionState: FxProConnectionState;
  code:
    | 'DEMO_IDENTITY_VERIFIED'
    | 'NON_DEMO_ACCOUNT_REJECTED'
    | 'SERVER_MISMATCH_REJECTED'
    | 'ACCOUNT_LOGIN_MISMATCH'
    | 'UNEXPECTED_ACCOUNT_SWITCH'
    | 'TERMINAL_DISCONNECTED'
    | 'IDENTITY_UNVERIFIED';
  reason: string;
  loginMasked: string;
  server: string;
  company: string;
}

export interface FxProRawQuoteInput {
  symbol: string;
  bid: number;
  ask: number;
  last?: number;
  digits?: number;
  point?: number;
  contractSize?: number;
  volumeMin?: number;
  volumeMax?: number;
  volumeStep?: number;
  timestamp: string | number;
}

export interface FxProNormalizedQuote {
  symbol: string;
  broker: 'FxPro';
  platform: 'MT5';
  bid: number;
  ask: number;
  mid: number;
  last: number;
  spreadPoints: number;
  spreadBps: number;
  digits: number;
  contractSize: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  timestampUtc: string;
  timestampMs: number;
  ageMs: number;
  stale: boolean;
}

export interface FxProRawCandleInput {
  time: string | number;
  open: number;
  high: number;
  low: number;
  close: number;
  tickVolume?: number;
  realVolume?: number;
  spread?: number;
}

export interface FxProNormalizedCandle {
  symbol: string;
  timeframe: string;
  timestampUtc: string;
  timestampMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  spreadPoints: number;
}

export interface FxProCandleValidationResult {
  valid: boolean;
  candles: FxProNormalizedCandle[];
  rejectedCount: number;
  errors: string[];
}

export interface FxProRawTickInput {
  tickId?: string;
  symbol: string;
  time: string | number;
  bid: number;
  ask: number;
  last?: number;
  volume?: number;
  flags?: number;
}

export interface FxProNormalizedTick {
  tickKey: string;
  symbol: string;
  timestampUtc: string;
  timestampMs: number;
  bid: number;
  ask: number;
  last: number;
  volume: number;
  stale: boolean;
}

export interface FxProTickBatchResult {
  accepted: FxProNormalizedTick[];
  duplicateCount: number;
  staleCount: number;
  invalidCount: number;
  newSeenKeys: string[];
}

export interface FxProNormalizedAccountSnapshot {
  broker: 'FxPro';
  platform: 'MetaTrader 5';
  server: string;
  company: string;
  loginMasked: string;
  accountMode: FxProAccountMode;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevelPct: number | null;
  profit: number;
  currency: string;
  leverage: number;
  observedAtUtc: string;
}

export interface FxProNormalizedPosition {
  ticket: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  priceOpen: number;
  priceCurrent: number;
  sl: number | null;
  tp: number | null;
  profit: number;
  swap: number;
  openedAtUtc: string;
  comment: string;
}

export interface FxProNormalizedOrder {
  ticket: string;
  symbol: string;
  orderType: string;
  side: 'BUY' | 'SELL';
  volumeInitial: number;
  volumeCurrent: number;
  priceOpen: number;
  sl: number | null;
  tp: number | null;
  state: string;
  createdAtUtc: string;
}

export interface FxProNormalizedDeal {
  dealId: string;
  orderId: string;
  positionId: string;
  symbol: string;
  entryType: 'IN' | 'OUT' | 'INOUT' | 'BALANCE' | 'OTHER';
  side: 'BUY' | 'SELL' | 'NONE';
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  fee: number;
  executedAtUtc: string;
}

export interface FxProReadOnlyReconciliationItem {
  symbol: string;
  fxproNetQty: number;
  atlasShadowQty: number;
  deltaQty: number;
  status: 'MATCHED' | 'DRIFT_OBSERVED';
  note: string;
}

export interface FxProReadOnlyReconciliationReport {
  checkedAtUtc: string;
  readOnly: true;
  positionsCount: number;
  pendingOrdersCount: number;
  dealsCount: number;
  driftCount: number;
  items: FxProReadOnlyReconciliationItem[];
}

export interface FxProConnectorRuntimeSnapshot {
  schemaVersion: '1.0.0';
  phase: 'D2_READ_ONLY_DEMO';
  broker: 'FxPro';
  platform: 'MetaTrader 5';
  readOnly: true;
  executionEnabled: false;
  liveTradingEnabled: false;
  bridgeId: string;
  connectionState: FxProConnectionState;
  accountMode: FxProAccountMode;
  configuredServerLabel: string;
  verifiedServer: string | null;
  loginMasked: string | null;
  lastHeartbeatUtc: string | null;
  lastTelemetryUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  reconnectAttempts: number;
  nextReconnectDelayMs: number;
  staleQuotesCount: number;
  duplicateTicksDroppedCount: number;
  invalidPayloadsRejectedCount: number;
  account: FxProNormalizedAccountSnapshot | null;
  symbolsCount: number;
  quotes: Record<string, FxProNormalizedQuote>;
  candlesBySymbol: Record<string, FxProNormalizedCandle[]>;
  recentTicks: FxProNormalizedTick[];
  openPositions: FxProNormalizedPosition[];
  pendingOrders: FxProNormalizedOrder[];
  recentHistoricalOrders: FxProNormalizedOrder[];
  recentDeals: FxProNormalizedDeal[];
  reconciliation: FxProReadOnlyReconciliationReport | null;
}

const SENSITIVE_KEY_PATTERN =
  /pass|secret|token|signature|auth|credential|private_?key|api_?key/i;

export function maskMt5Login(login: string | number | null | undefined): string {
  const s = login === null || login === undefined ? '' : String(login).trim();
  if (!s) return 'UNSET';
  if (s.length <= 3) return '***';
  return `${'*'.repeat(Math.max(3, s.length - 3))}${s.slice(-3)}`;
}

export function redactFxProSensitiveFields<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input
      .replace(/(password|mt5_password|bridge_secret|shared_secret|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]') as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactFxProSensitiveFields(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactFxProSensitiveFields(v);
      }
    }
    return out as T;
  }
  return input;
}

export function validateFxProMt5Config(raw: Partial<FxProMt5Config> & Record<string, unknown>): {
  valid: boolean;
  config?: FxProMt5Config;
  errors: string[];
} {
  const errors: string[] = [];

  for (const forbiddenKey of ['password', 'mt5Password', 'mt5_password', 'investorPassword']) {
    if (forbiddenKey in raw && raw[forbiddenKey] !== undefined && raw[forbiddenKey] !== '') {
      errors.push(
        `SECURITY_VIOLATION: Forbidden credential field '${forbiddenKey}' must never be supplied in ATLAS backend/frontend config.`
      );
    }
  }

  const serverLabel =
    typeof raw.serverLabel === 'string' && raw.serverLabel.trim()
      ? raw.serverLabel.trim()
      : FXPRO_MT5_CONSTRAINTS.defaultServerLabel;

  const allowedDemoServers = Array.isArray(raw.allowedDemoServers)
    ? raw.allowedDemoServers.map((s) => String(s).trim()).filter(Boolean)
    : [serverLabel, 'FxPro-MT5', 'FxPro-MT5 Demo', 'FxPro-Demo'];

  const uniqueAllowed = Array.from(new Set(allowedDemoServers));
  if (uniqueAllowed.length === 0) {
    errors.push('At least one approved FxPro Demo server string is required.');
  }

  const maxQuoteAgeMs = Number(raw.maxQuoteAgeMs ?? 5000);
  if (!Number.isFinite(maxQuoteAgeMs) || maxQuoteAgeMs < 500 || maxQuoteAgeMs > 120_000) {
    errors.push('maxQuoteAgeMs must be between 500 and 120000 ms.');
  }

  const reconnectBaseDelayMs = Number(raw.reconnectBaseDelayMs ?? 1500);
  const reconnectMaxDelayMs = Number(raw.reconnectMaxDelayMs ?? 60_000);
  const maxReconnectAttempts = Number(raw.maxReconnectAttempts ?? 12);

  if (!Number.isFinite(reconnectBaseDelayMs) || reconnectBaseDelayMs < 250) {
    errors.push('reconnectBaseDelayMs must be >= 250 ms.');
  }
  if (!Number.isFinite(reconnectMaxDelayMs) || reconnectMaxDelayMs < reconnectBaseDelayMs) {
    errors.push('reconnectMaxDelayMs must be >= reconnectBaseDelayMs.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    config: {
      enabled: raw.enabled === true,
      bridgeId:
        typeof raw.bridgeId === 'string' && raw.bridgeId.trim()
          ? raw.bridgeId.trim()
          : 'fxpro-mt5-win-bridge-1',
      serverLabel,
      allowedDemoServers: uniqueAllowed,
      expectedLoginMasked:
        typeof raw.expectedLoginMasked === 'string' ? raw.expectedLoginMasked : undefined,
      maxQuoteAgeMs,
      maxCandleBarsPerSymbol: Math.max(20, Math.min(1000, Number(raw.maxCandleBarsPerSymbol ?? 200))),
      reconnectBaseDelayMs,
      reconnectMaxDelayMs,
      maxReconnectAttempts: Math.max(1, Math.min(50, maxReconnectAttempts)),
    },
  };
}

export function normalizeMt5TradeMode(
  raw: number | 'DEMO' | 'CONTEST' | 'REAL' | 'UNVERIFIED'
): FxProAccountMode {
  if (raw === 0 || raw === 'DEMO') return 'DEMO';
  if (raw === 1 || raw === 'CONTEST') return 'CONTEST';
  if (raw === 2 || raw === 'REAL') return 'REAL';
  return 'UNVERIFIED';
}

export function verifyFxProDemoAccountIdentity(params: {
  observation: FxProMt5IdentityObservation;
  allowedDemoServers: readonly string[];
  expectedLogin?: string | number | null;
  previouslyVerifiedLoginHash?: string | null;
  previouslyVerifiedServer?: string | null;
}): FxProIdentityVerificationResult {
  const obs = params.observation;
  const loginStr = String(obs.login ?? '').trim();
  const loginMasked = maskMt5Login(loginStr);
  const server = String(obs.server ?? '').trim();
  const company = String(obs.company ?? 'FxPro').trim() || 'FxPro';
  const mode = normalizeMt5TradeMode(obs.tradeModeRaw);

  if (obs.terminalConnected === false) {
    return {
      verifiedDemo: false,
      accountMode: 'UNVERIFIED',
      connectionState: 'DISCONNECTED',
      code: 'TERMINAL_DISCONNECTED',
      reason: 'MetaTrader 5 terminal reports disconnected state from FxPro trade server.',
      loginMasked,
      server,
      company,
    };
  }

  if (!loginStr || !server) {
    return {
      verifiedDemo: false,
      accountMode: 'UNVERIFIED',
      connectionState: 'CONNECTED_UNVERIFIED',
      code: 'IDENTITY_UNVERIFIED',
      reason: 'Missing MT5 account login or server metadata; account remains UNVERIFIED.',
      loginMasked,
      server,
      company,
    };
  }

  // Detect unexpected mid-session account or server switch (fail-closed)
  const observedLoginHash = sha256Hex(loginStr);
  if (
    params.previouslyVerifiedLoginHash &&
    observedLoginHash !== params.previouslyVerifiedLoginHash
  ) {
    return {
      verifiedDemo: false,
      accountMode: mode,
      connectionState: 'IDENTITY_LOCKOUT',
      code: 'UNEXPECTED_ACCOUNT_SWITCH',
      reason: `Unexpected MT5 account switch detected during active session (observed ${loginMasked}). Halted read-only telemetry.`,
      loginMasked,
      server,
      company,
    };
  }
  if (
    params.previouslyVerifiedServer &&
    server !== params.previouslyVerifiedServer
  ) {
    return {
      verifiedDemo: false,
      accountMode: mode,
      connectionState: 'IDENTITY_LOCKOUT',
      code: 'UNEXPECTED_ACCOUNT_SWITCH',
      reason: `Unexpected MT5 server switch detected (${params.previouslyVerifiedServer} -> ${server}). Halted read-only telemetry.`,
      loginMasked,
      server,
      company,
    };
  }

  // Strictly reject REAL or CONTEST accounts in Phase D2
  if (mode !== 'DEMO') {
    return {
      verifiedDemo: false,
      accountMode: mode,
      connectionState: 'IDENTITY_LOCKOUT',
      code: 'NON_DEMO_ACCOUNT_REJECTED',
      reason: `Phase D2 is strictly DEMO_ONLY. Observed MT5 trade mode '${mode}' rejected (fail-closed).`,
      loginMasked,
      server,
      company,
    };
  }

  // Verify server matches approved FxPro demo server list
  const normalizedServer = server.toLowerCase();
  const serverAllowed =
    params.allowedDemoServers.some((s) => s.trim().toLowerCase() === normalizedServer) &&
    normalizedServer.includes('fxpro');
  if (!serverAllowed) {
    return {
      verifiedDemo: false,
      accountMode: 'UNVERIFIED',
      connectionState: 'IDENTITY_LOCKOUT',
      code: 'SERVER_MISMATCH_REJECTED',
      reason: `Terminal server '${server}' is not in approved FxPro Demo server list [${params.allowedDemoServers.join(', ')}].`,
      loginMasked,
      server,
      company,
    };
  }

  // Verify expected login if configured server-side
  if (params.expectedLogin !== undefined && params.expectedLogin !== null) {
    const expStr = String(params.expectedLogin).trim();
    if (expStr && loginStr !== expStr) {
      return {
        verifiedDemo: false,
        accountMode: 'UNVERIFIED',
        connectionState: 'IDENTITY_LOCKOUT',
        code: 'ACCOUNT_LOGIN_MISMATCH',
        reason: `Observed MT5 login ${loginMasked} does not match configured FXPRO_MT5_LOGIN.`,
        loginMasked,
        server,
        company,
      };
    }
  }

  return {
    verifiedDemo: true,
    accountMode: 'DEMO',
    connectionState: 'CONNECTED_DEMO_VERIFIED',
    code: 'DEMO_IDENTITY_VERIFIED',
    reason: `Verified FxPro MT5 Demo account (${loginMasked}) on server '${server}' in read-only mode.`,
    loginMasked,
    server,
    company,
  };
}

export function assertFxProReadOnlyCapability(
  requestedAction: FxProBlockedCapabilityAction | string
): {
  allowed: false;
  httpStatus: 403;
  code: 'FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN';
  reason: string;
} {
  return {
    allowed: false,
    httpStatus: 403,
    code: 'FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN',
    reason: `Phase D2 Safety Lock: Action '${requestedAction}' is strictly prohibited on FxPro MT5 connector. Read-only Demo observation only; live trading & execution disabled.`,
  };
}

export function normalizeFxProTimestampUtc(
  ts: string | number
): { timestampUtc: string; timestampMs: number } | null {
  if (typeof ts === 'number') {
    if (!Number.isFinite(ts) || ts <= 0) return null;
    const ms = ts < 1_000_000_000_000 ? Math.round(ts * 1000) : Math.round(ts);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return { timestampUtc: d.toISOString(), timestampMs: ms };
  }
  if (typeof ts === 'string' && ts.trim()) {
    const asNum = Number(ts.trim());
    if (Number.isFinite(asNum) && asNum > 0) {
      return normalizeFxProTimestampUtc(asNum);
    }
    const ms = Date.parse(ts.trim());
    if (!Number.isFinite(ms)) return null;
    return { timestampUtc: new Date(ms).toISOString(), timestampMs: ms };
  }
  return null;
}

export function normalizeFxProSymbolQuote(
  raw: FxProRawQuoteInput,
  maxQuoteAgeMs: number = 5000,
  nowMs: number = Date.now()
): { valid: boolean; quote?: FxProNormalizedQuote; error?: string } {
  const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase() : '';
  if (!symbol) return { valid: false, error: 'INVALID_SYMBOL' };

  if (
    !Number.isFinite(raw.bid) ||
    !Number.isFinite(raw.ask) ||
    raw.bid <= 0 ||
    raw.ask <= 0 ||
    raw.ask < raw.bid
  ) {
    return { valid: false, error: `INVALID_QUOTE_PRICES:${symbol}` };
  }

  const ts = normalizeFxProTimestampUtc(raw.timestamp);
  if (!ts) {
    return { valid: false, error: `INVALID_QUOTE_TIMESTAMP:${symbol}` };
  }

  const digits = Number.isInteger(raw.digits) && (raw.digits as number) >= 0 ? (raw.digits as number) : 5;
  const point =
    typeof raw.point === 'number' && Number.isFinite(raw.point) && raw.point > 0
      ? raw.point
      : Math.pow(10, -digits);
  const mid = Number(((raw.bid + raw.ask) / 2).toFixed(digits));
  const last =
    typeof raw.last === 'number' && Number.isFinite(raw.last) && raw.last > 0
      ? raw.last
      : mid;
  const spreadPoints = Math.round((raw.ask - raw.bid) / point);
  const spreadBps = Number((((raw.ask - raw.bid) / mid) * 10_000).toFixed(2));
  const ageMs = Math.max(0, nowMs - ts.timestampMs);
  const stale = ageMs > maxQuoteAgeMs;

  return {
    valid: true,
    quote: {
      symbol,
      broker: 'FxPro',
      platform: 'MT5',
      bid: raw.bid,
      ask: raw.ask,
      mid,
      last,
      spreadPoints,
      spreadBps,
      digits,
      contractSize: Number.isFinite(raw.contractSize) && (raw.contractSize ?? 0) > 0 ? (raw.contractSize as number) : 100_000,
      volumeMin: Number.isFinite(raw.volumeMin) && (raw.volumeMin ?? 0) > 0 ? (raw.volumeMin as number) : 0.01,
      volumeMax: Number.isFinite(raw.volumeMax) && (raw.volumeMax ?? 0) > 0 ? (raw.volumeMax as number) : 100,
      volumeStep: Number.isFinite(raw.volumeStep) && (raw.volumeStep ?? 0) > 0 ? (raw.volumeStep as number) : 0.01,
      timestampUtc: ts.timestampUtc,
      timestampMs: ts.timestampMs,
      ageMs,
      stale,
    },
  };
}

export function validateFxProCandleSeries(
  rawCandles: readonly FxProRawCandleInput[],
  symbol: string,
  timeframe: string
): FxProCandleValidationResult {
  const cleanSymbol = symbol.trim().toUpperCase();
  const cleanTf = timeframe.trim().toUpperCase() || 'M15';
  const accepted: FxProNormalizedCandle[] = [];
  const errors: string[] = [];
  let rejectedCount = 0;
  let lastTs = -Infinity;

  for (let i = 0; i < rawCandles.length; i++) {
    const c = rawCandles[i];
    const ts = normalizeFxProTimestampUtc(c.time);
    if (!ts) {
      rejectedCount += 1;
      errors.push(`Candle[${i}] invalid timestamp`);
      continue;
    }
    const numsOk =
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.open > 0 &&
      c.high > 0 &&
      c.low > 0 &&
      c.close > 0;
    const boundsOk =
      numsOk &&
      c.high >= Math.max(c.open, c.close) &&
      c.low <= Math.min(c.open, c.close) &&
      c.high >= c.low;
    if (!boundsOk) {
      rejectedCount += 1;
      errors.push(`Candle[${i}] invalid OHLC bounds`);
      continue;
    }
    if (ts.timestampMs <= lastTs) {
      rejectedCount += 1;
      errors.push(`Candle[${i}] non-monotonic timestamp (${ts.timestampUtc})`);
      continue;
    }
    lastTs = ts.timestampMs;
    accepted.push({
      symbol: cleanSymbol,
      timeframe: cleanTf,
      timestampUtc: ts.timestampUtc,
      timestampMs: ts.timestampMs,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: Math.max(0, Number(c.realVolume || c.tickVolume || 0)),
      spreadPoints: Math.max(0, Number(c.spread || 0)),
    });
  }

  return {
    valid: rejectedCount === 0 && accepted.length > 0,
    candles: accepted,
    rejectedCount,
    errors,
  };
}

export function ingestFxProTickBatch(
  rawTicks: readonly FxProRawTickInput[],
  seenTickKeys: ReadonlySet<string>,
  maxQuoteAgeMs: number = 5000,
  nowMs: number = Date.now()
): FxProTickBatchResult {
  const accepted: FxProNormalizedTick[] = [];
  const newSeenKeys: string[] = [];
  const localSeen = new Set<string>(seenTickKeys);
  let duplicateCount = 0;
  let staleCount = 0;
  let invalidCount = 0;

  for (const t of rawTicks) {
    const symbol = typeof t.symbol === 'string' ? t.symbol.trim().toUpperCase() : '';
    const ts = normalizeFxProTimestampUtc(t.time);
    if (
      !symbol ||
      !ts ||
      !Number.isFinite(t.bid) ||
      !Number.isFinite(t.ask) ||
      t.bid <= 0 ||
      t.ask < t.bid
    ) {
      invalidCount += 1;
      continue;
    }

    const tickKey =
      typeof t.tickId === 'string' && t.tickId.trim()
        ? `${symbol}:${t.tickId.trim()}`
        : `${symbol}:${ts.timestampMs}:${t.bid}:${t.ask}:${t.flags ?? 0}`;

    if (localSeen.has(tickKey)) {
      duplicateCount += 1;
      continue;
    }
    localSeen.add(tickKey);
    newSeenKeys.push(tickKey);

    const stale = nowMs - ts.timestampMs > maxQuoteAgeMs;
    if (stale) {
      staleCount += 1;
    }

    accepted.push({
      tickKey,
      symbol,
      timestampUtc: ts.timestampUtc,
      timestampMs: ts.timestampMs,
      bid: t.bid,
      ask: t.ask,
      last: Number.isFinite(t.last) && (t.last ?? 0) > 0 ? (t.last as number) : (t.bid + t.ask) / 2,
      volume: Math.max(0, Number(t.volume ?? 0)),
      stale,
    });
  }

  return {
    accepted,
    duplicateCount,
    staleCount,
    invalidCount,
    newSeenKeys,
  };
}

export function reconcileFxProReadOnlyState(params: {
  openPositions: readonly FxProNormalizedPosition[];
  pendingOrders: readonly FxProNormalizedOrder[];
  recentDeals: readonly FxProNormalizedDeal[];
  atlasShadowPositionsBySymbol?: Record<string, number>;
  nowMs?: number;
}): FxProReadOnlyReconciliationReport {
  const nowUtc = new Date(params.nowMs ?? Date.now()).toISOString();
  const netBySymbol = new Map<string, number>();

  for (const pos of params.openPositions) {
    const signed = pos.side === 'BUY' ? pos.volume : -pos.volume;
    netBySymbol.set(pos.symbol, (netBySymbol.get(pos.symbol) ?? 0) + signed);
  }
  const shadow = params.atlasShadowPositionsBySymbol ?? {};
  for (const sym of Object.keys(shadow)) {
    if (!netBySymbol.has(sym)) {
      netBySymbol.set(sym, 0);
    }
  }

  const items: FxProReadOnlyReconciliationItem[] = [];
  for (const [symbol, fxQty] of netBySymbol.entries()) {
    const shadowQty = shadow[symbol] ?? 0;
    const deltaQty = Number((fxQty - shadowQty).toFixed(6));
    const drifted = Math.abs(deltaQty) > 1e-6;
    items.push({
      symbol,
      fxproNetQty: Number(fxQty.toFixed(6)),
      atlasShadowQty: Number(shadowQty.toFixed(6)),
      deltaQty,
      status: drifted ? 'DRIFT_OBSERVED' : 'MATCHED',
      note: drifted
        ? `Read-only observation delta on ${symbol} (FxPro Demo ${fxQty} vs ATLAS ${shadowQty})`
        : `FxPro Demo ${symbol} matches ATLAS observation`,
    });
  }

  return {
    checkedAtUtc: nowUtc,
    readOnly: true,
    positionsCount: params.openPositions.length,
    pendingOrdersCount: params.pendingOrders.length,
    dealsCount: params.recentDeals.length,
    driftCount: items.filter((i) => i.status === 'DRIFT_OBSERVED').length,
    items,
  };
}

export function computeBoundedReconnectDelayMs(params: {
  attempt: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}): number {
  const base = Math.max(250, params.baseDelayMs ?? 1500);
  const max = Math.max(base, params.maxDelayMs ?? 60_000);
  const exp = Math.min(16, Math.max(0, Math.floor(params.attempt) - 1));
  return Math.min(max, base * Math.pow(2, exp));
}

export function createInitialFxProRuntimeSnapshot(
  configuredServerLabel: string = FXPRO_MT5_CONSTRAINTS.defaultServerLabel,
  bridgeId: string = 'fxpro-mt5-win-bridge-1'
): FxProConnectorRuntimeSnapshot {
  return {
    schemaVersion: '1.0.0',
    phase: 'D2_READ_ONLY_DEMO',
    broker: 'FxPro',
    platform: 'MetaTrader 5',
    readOnly: true,
    executionEnabled: false,
    liveTradingEnabled: false,
    bridgeId,
    connectionState: 'DISCONNECTED',
    accountMode: 'UNVERIFIED',
    configuredServerLabel,
    verifiedServer: null,
    loginMasked: null,
    lastHeartbeatUtc: null,
    lastTelemetryUtc: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    reconnectAttempts: 0,
    nextReconnectDelayMs: 1500,
    staleQuotesCount: 0,
    duplicateTicksDroppedCount: 0,
    invalidPayloadsRejectedCount: 0,
    account: null,
    symbolsCount: 0,
    quotes: {},
    candlesBySymbol: {},
    recentTicks: [],
    openPositions: [],
    pendingOrders: [],
    recentHistoricalOrders: [],
    recentDeals: [],
    reconciliation: null,
  };
}
