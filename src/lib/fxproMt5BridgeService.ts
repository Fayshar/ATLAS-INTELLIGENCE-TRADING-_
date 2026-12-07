// Server Application Layer — FxPro MT5 Phase D2 Read-Only Bridge Service
// Enforces HMAC-SHA256 bridge-to-cloud verification, single-use replay protection,
// Demo-only identity locking, data-quality validation, and secret redaction.
// NEVER accepts, stores, logs, or forwards MT5 passwords. ZERO order execution methods.

import crypto from 'crypto';
import { sha256Hex } from '../domain/auditChain.ts';
import { canonicalJsonStringify } from '../domain/contracts.ts';
import {
  type FxProConnectorRuntimeSnapshot,
  type FxProMt5Config,
  type FxProMt5IdentityObservation,
  type FxProNormalizedCandle,
  type FxProNormalizedDeal,
  type FxProNormalizedOrder,
  type FxProNormalizedPosition,
  type FxProRawCandleInput,
  type FxProRawQuoteInput,
  type FxProRawTickInput,
  assertFxProReadOnlyCapability,
  computeBoundedReconnectDelayMs,
  createInitialFxProRuntimeSnapshot,
  ingestFxProTickBatch,
  normalizeFxProSymbolQuote,
  normalizeFxProTimestampUtc,
  reconcileFxProReadOnlyState,
  redactFxProSensitiveFields,
  validateFxProCandleSeries,
  validateFxProMt5Config,
  verifyFxProDemoAccountIdentity,
} from '../domain/fxproMt5Connector.ts';

export interface FxProBridgeTelemetryPayload {
  bridgeId?: string;
  sentAtUtc?: string;
  identity: FxProMt5IdentityObservation;
  account?: {
    balance?: number;
    equity?: number;
    margin?: number;
    freeMargin?: number;
    marginLevelPct?: number | null;
    profit?: number;
    currency?: string;
    leverage?: number;
  };
  quotes?: FxProRawQuoteInput[];
  candlesBySymbol?: Record<string, { timeframe?: string; bars: FxProRawCandleInput[] }>;
  ticks?: FxProRawTickInput[];
  openPositions?: Array<Partial<FxProNormalizedPosition> & { ticket: string; symbol: string }>;
  pendingOrders?: Array<Partial<FxProNormalizedOrder> & { ticket: string; symbol: string }>;
  historicalOrders?: Array<Partial<FxProNormalizedOrder> & { ticket: string; symbol: string }>;
  deals?: Array<Partial<FxProNormalizedDeal> & { dealId: string }>;
}

export interface FxProBridgeHeartbeatPayload {
  bridgeId?: string;
  status:
    | 'HEARTBEAT_OK'
    | 'TERMINAL_MISSING'
    | 'AUTH_FAILED'
    | 'DISCONNECTED'
    | 'RECONNECTING';
  reconnectAttempts?: number;
  errorCode?: string;
  errorMessage?: string;
  identity?: Partial<FxProMt5IdentityObservation>;
}

export interface FxProBridgeServiceState {
  snapshot: FxProConnectorRuntimeSnapshot;
  seenTickKeys: Set<string>;
  usedBridgeNonces: Set<string>;
  verifiedLoginHash: string | null;
  verifiedServer: string | null;
}

export function createInitialFxProBridgeServiceState(): FxProBridgeServiceState {
  const cfg = loadFxProMt5ServerConfig();
  return {
    snapshot: createInitialFxProRuntimeSnapshot(cfg.serverLabel, cfg.bridgeId),
    seenTickKeys: new Set<string>(),
    usedBridgeNonces: new Set<string>(),
    verifiedLoginHash: null,
    verifiedServer: null,
  };
}

export function loadFxProMt5ServerConfig(): FxProMt5Config & {
  expectedLogin: string | null;
  sharedSecretConfigured: boolean;
} {
  const serverLabel = process.env.FXPRO_MT5_SERVER?.trim() || 'FxPro-MT5';
  const rawAllowed = process.env.FXPRO_MT5_ALLOWED_DEMO_SERVERS?.trim();
  const allowedDemoServers = rawAllowed
    ? rawAllowed.split(',').map((s) => s.trim()).filter(Boolean)
    : [serverLabel, 'FxPro-MT5', 'FxPro-MT5 Demo', 'FxPro-Demo'];

  const expectedLogin = process.env.FXPRO_MT5_LOGIN?.trim() || null;
  const maxQuoteAgeMs = Number(process.env.FXPRO_MT5_MAX_QUOTE_AGE_MS || '5000');
  const validated = validateFxProMt5Config({
    enabled: process.env.FXPRO_MT5_ENABLED === 'true',
    bridgeId: process.env.FXPRO_MT5_BRIDGE_ID?.trim() || 'fxpro-mt5-win-bridge-1',
    serverLabel,
    allowedDemoServers,
    maxQuoteAgeMs: Number.isFinite(maxQuoteAgeMs) ? maxQuoteAgeMs : 5000,
  });

  const cfg = validated.config ?? {
    enabled: false,
    bridgeId: 'fxpro-mt5-win-bridge-1',
    serverLabel: 'FxPro-MT5',
    allowedDemoServers: ['FxPro-MT5', 'FxPro-MT5 Demo', 'FxPro-Demo'],
    maxQuoteAgeMs: 5000,
    maxCandleBarsPerSymbol: 200,
    reconnectBaseDelayMs: 1500,
    reconnectMaxDelayMs: 60_000,
    maxReconnectAttempts: 12,
  };

  return {
    ...cfg,
    expectedLogin,
    sharedSecretConfigured: Boolean(process.env.FXPRO_MT5_BRIDGE_SHARED_SECRET?.trim()),
  };
}

export function computeFxProBridgeSignature(params: {
  secret: string;
  bridgeId: string;
  timestampSec: string;
  nonce: string;
  payloadCanonical: string;
}): string {
  const payloadHash = sha256Hex(params.payloadCanonical);
  const message = `${params.bridgeId}.${params.timestampSec}.${params.nonce}.${payloadHash}`;
  return crypto.createHmac('sha256', params.secret).update(message).digest('hex');
}

export function verifyFxProBridgeHmacRequest(params: {
  bridgeIdHeader: string | undefined;
  timestampHeader: string | undefined;
  nonceHeader: string | undefined;
  signatureHeader: string | undefined;
  body: unknown;
  usedNonces: Set<string>;
  secretOverride?: string;
  nowMs?: number;
  maxClockSkewSec?: number;
}): { ok: boolean; status: 200 | 401 | 403; code: string; reason: string; bridgeId?: string } {
  const secret = (params.secretOverride ?? process.env.FXPRO_MT5_BRIDGE_SHARED_SECRET ?? '').trim();
  if (!secret || secret.length < 16) {
    return {
      ok: false,
      status: 403,
      code: 'FXPRO_BRIDGE_SECRET_UNCONFIGURED',
      reason: 'Server FXPRO_MT5_BRIDGE_SHARED_SECRET is missing or too short (< 16 chars). Bridge ingestion disabled (fail-closed).',
    };
  }

  const bridgeId = (params.bridgeIdHeader ?? '').trim();
  const timestampSec = (params.timestampHeader ?? '').trim();
  const nonce = (params.nonceHeader ?? '').trim();
  const signature = (params.signatureHeader ?? '').trim().toLowerCase();

  if (!bridgeId || !timestampSec || !nonce || !signature) {
    return {
      ok: false,
      status: 401,
      code: 'FXPRO_BRIDGE_AUTH_HEADERS_MISSING',
      reason: 'Missing required bridge auth headers (X-ATLAS-Bridge-Id, X-ATLAS-Bridge-Timestamp, X-ATLAS-Bridge-Nonce, X-ATLAS-Bridge-Signature).',
    };
  }

  const tsNum = Number(timestampSec);
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const maxSkew = params.maxClockSkewSec ?? 60;
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > maxSkew) {
    return {
      ok: false,
      status: 401,
      code: 'FXPRO_BRIDGE_TIMESTAMP_EXPIRED',
      reason: `Bridge request timestamp outside allowed ±${maxSkew}s replay window.`,
    };
  }

  const nonceKey = `${bridgeId}:${nonce}`;
  if (params.usedNonces.has(nonceKey)) {
    return {
      ok: false,
      status: 403,
      code: 'FXPRO_BRIDGE_NONCE_REPLAY',
      reason: 'Replay attack blocked: bridge nonce already consumed.',
    };
  }

  const payloadCanonical = canonicalJsonStringify(params.body ?? {});
  const expectedSig = computeFxProBridgeSignature({
    secret,
    bridgeId,
    timestampSec,
    nonce,
    payloadCanonical,
  }).toLowerCase();

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return {
      ok: false,
      status: 401,
      code: 'FXPRO_BRIDGE_SIGNATURE_INVALID',
      reason: 'Invalid HMAC-SHA256 bridge signature.',
    };
  }

  params.usedNonces.add(nonceKey);
  if (params.usedNonces.size > 4000) {
    const first = params.usedNonces.values().next().value;
    if (first) params.usedNonces.delete(first);
  }

  return {
    ok: true,
    status: 200,
    code: 'FXPRO_BRIDGE_VERIFIED',
    reason: 'Authenticated FxPro MT5 bridge request.',
    bridgeId,
  };
}

export function ingestFxProBridgeTelemetry(params: {
  state: FxProBridgeServiceState;
  payload: FxProBridgeTelemetryPayload;
  atlasShadowPositionsBySymbol?: Record<string, number>;
  nowMs?: number;
}): {
  ok: boolean;
  httpStatus: 200 | 403 | 422;
  code: string;
  reason: string;
  snapshot: FxProConnectorRuntimeSnapshot;
} {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cfg = loadFxProMt5ServerConfig();
  const snap = params.state.snapshot;

  // Enforce Phase D2 Security Invariant: reject if any forbidden password key was smuggled in payload
  const payloadRecord = params.payload as unknown as Record<string, unknown>;
  for (const forbidden of ['password', 'mt5Password', 'mt5_password']) {
    if (forbidden in payloadRecord && payloadRecord[forbidden] !== undefined) {
      snap.invalidPayloadsRejectedCount += 1;
      snap.lastErrorCode = 'SECURITY_FORBIDDEN_PASSWORD_FIELD';
      snap.lastErrorMessage = 'Rejected telemetry payload containing forbidden password field.';
      return {
        ok: false,
        httpStatus: 403,
        code: 'SECURITY_FORBIDDEN_PASSWORD_FIELD',
        reason: snap.lastErrorMessage,
        snapshot: redactFxProSensitiveFields(snap),
      };
    }
  }

  if (!params.payload?.identity) {
    snap.invalidPayloadsRejectedCount += 1;
    snap.lastErrorCode = 'MISSING_IDENTITY_METADATA';
    snap.lastErrorMessage = 'Bridge telemetry missing MT5 account identity metadata.';
    return {
      ok: false,
      httpStatus: 422,
      code: 'MISSING_IDENTITY_METADATA',
      reason: snap.lastErrorMessage,
      snapshot: redactFxProSensitiveFields(snap),
    };
  }

  const identityCheck = verifyFxProDemoAccountIdentity({
    observation: params.payload.identity,
    allowedDemoServers: cfg.allowedDemoServers,
    expectedLogin: cfg.expectedLogin,
    previouslyVerifiedLoginHash: params.state.verifiedLoginHash,
    previouslyVerifiedServer: params.state.verifiedServer,
  });

  snap.lastHeartbeatUtc = nowIso;
  snap.loginMasked = identityCheck.loginMasked;
  snap.accountMode = identityCheck.accountMode;
  snap.connectionState = identityCheck.connectionState;

  if (!identityCheck.verifiedDemo) {
    snap.lastErrorCode = identityCheck.code;
    snap.lastErrorMessage = redactFxProSensitiveFields(identityCheck.reason);
    return {
      ok: false,
      httpStatus: 403,
      code: identityCheck.code,
      reason: identityCheck.reason,
      snapshot: redactFxProSensitiveFields(snap),
    };
  }

  // Lock verified session identity so any mid-session account or server switch fails closed
  if (!params.state.verifiedLoginHash) {
    params.state.verifiedLoginHash = sha256Hex(String(params.payload.identity.login).trim());
  }
  if (!params.state.verifiedServer) {
    params.state.verifiedServer = identityCheck.server;
  }

  snap.verifiedServer = identityCheck.server;
  snap.lastTelemetryUtc = nowIso;
  snap.lastErrorCode = null;
  snap.lastErrorMessage = null;
  snap.reconnectAttempts = 0;
  snap.nextReconnectDelayMs = cfg.reconnectBaseDelayMs;

  if (params.payload.account) {
    const acc = params.payload.account;
    const balance = Number(acc.balance ?? 0);
    const equity = Number(acc.equity ?? balance);
    const margin = Number(acc.margin ?? 0);
    const freeMargin = Number(acc.freeMargin ?? Math.max(0, equity - margin));
    const profit = Number(acc.profit ?? equity - balance);
    snap.account = {
      broker: 'FxPro',
      platform: 'MetaTrader 5',
      server: identityCheck.server,
      company: identityCheck.company,
      loginMasked: identityCheck.loginMasked,
      accountMode: 'DEMO',
      balance: Number.isFinite(balance) ? Number(balance.toFixed(2)) : 0,
      equity: Number.isFinite(equity) ? Number(equity.toFixed(2)) : 0,
      margin: Number.isFinite(margin) ? Number(margin.toFixed(2)) : 0,
      freeMargin: Number.isFinite(freeMargin) ? Number(freeMargin.toFixed(2)) : 0,
      marginLevelPct:
        typeof acc.marginLevelPct === 'number' && Number.isFinite(acc.marginLevelPct)
          ? Number(acc.marginLevelPct.toFixed(2))
          : margin > 0
          ? Number(((equity / margin) * 100).toFixed(2))
          : null,
      profit: Number.isFinite(profit) ? Number(profit.toFixed(2)) : 0,
      currency: String(acc.currency ?? params.payload.identity.currency ?? 'USD').toUpperCase(),
      leverage: Math.max(1, Number(acc.leverage ?? params.payload.identity.leverage ?? 100)),
      observedAtUtc: nowIso,
    };
  }

  if (Array.isArray(params.payload.quotes)) {
    for (const rawQ of params.payload.quotes) {
      const normalized = normalizeFxProSymbolQuote(rawQ, cfg.maxQuoteAgeMs, nowMs);
      if (!normalized.valid || !normalized.quote) {
        snap.invalidPayloadsRejectedCount += 1;
        continue;
      }
      if (normalized.quote.stale) {
        snap.staleQuotesCount += 1;
      }
      snap.quotes[normalized.quote.symbol] = normalized.quote;
    }
    snap.symbolsCount = Object.keys(snap.quotes).length;
  }

  if (params.payload.candlesBySymbol && typeof params.payload.candlesBySymbol === 'object') {
    for (const [sym, bundle] of Object.entries(params.payload.candlesBySymbol)) {
      if (!bundle || !Array.isArray(bundle.bars)) continue;
      const res = validateFxProCandleSeries(bundle.bars, sym, bundle.timeframe ?? 'M15');
      if (res.rejectedCount > 0) {
        snap.invalidPayloadsRejectedCount += res.rejectedCount;
      }
      if (res.candles.length > 0) {
        const key = `${sym.trim().toUpperCase()}:${(bundle.timeframe ?? 'M15').trim().toUpperCase()}`;
        const existing = snap.candlesBySymbol[key] ?? [];
        const merged = new Map<number, FxProNormalizedCandle>();
        for (const c of existing) merged.set(c.timestampMs, c);
        for (const c of res.candles) merged.set(c.timestampMs, c);
        snap.candlesBySymbol[key] = Array.from(merged.values())
          .sort((a, b) => a.timestampMs - b.timestampMs)
          .slice(-cfg.maxCandleBarsPerSymbol);
      }
    }
  }

  if (Array.isArray(params.payload.ticks)) {
    const tickRes = ingestFxProTickBatch(
      params.payload.ticks,
      params.state.seenTickKeys,
      cfg.maxQuoteAgeMs,
      nowMs
    );
    snap.duplicateTicksDroppedCount += tickRes.duplicateCount;
    snap.staleQuotesCount += tickRes.staleCount;
    snap.invalidPayloadsRejectedCount += tickRes.invalidCount;
    for (const k of tickRes.newSeenKeys) {
      params.state.seenTickKeys.add(k);
    }
    if (params.state.seenTickKeys.size > 10_000) {
      const oldest = Array.from(params.state.seenTickKeys).slice(0, 2000);
      for (const k of oldest) params.state.seenTickKeys.delete(k);
    }
    if (tickRes.accepted.length > 0) {
      snap.recentTicks = [...tickRes.accepted.slice().reverse(), ...snap.recentTicks].slice(0, 100);
    }
  }

  if (Array.isArray(params.payload.openPositions)) {
    snap.openPositions = params.payload.openPositions.map((p) => {
      const ts = normalizeFxProTimestampUtc(p.openedAtUtc ?? nowIso);
      return {
        ticket: String(p.ticket),
        symbol: String(p.symbol).trim().toUpperCase(),
        side: p.side === 'SELL' ? 'SELL' : 'BUY',
        volume: Number(p.volume ?? 0),
        priceOpen: Number(p.priceOpen ?? 0),
        priceCurrent: Number(p.priceCurrent ?? p.priceOpen ?? 0),
        sl: typeof p.sl === 'number' && p.sl > 0 ? p.sl : null,
        tp: typeof p.tp === 'number' && p.tp > 0 ? p.tp : null,
        profit: Number(p.profit ?? 0),
        swap: Number(p.swap ?? 0),
        openedAtUtc: ts?.timestampUtc ?? nowIso,
        comment: redactFxProSensitiveFields(String(p.comment ?? '')),
      };
    });
  }

  if (Array.isArray(params.payload.pendingOrders)) {
    snap.pendingOrders = params.payload.pendingOrders.map((o) => {
      const ts = normalizeFxProTimestampUtc(o.createdAtUtc ?? nowIso);
      return {
        ticket: String(o.ticket),
        symbol: String(o.symbol).trim().toUpperCase(),
        orderType: String(o.orderType ?? 'LIMIT'),
        side: o.side === 'SELL' ? 'SELL' : 'BUY',
        volumeInitial: Number(o.volumeInitial ?? 0),
        volumeCurrent: Number(o.volumeCurrent ?? o.volumeInitial ?? 0),
        priceOpen: Number(o.priceOpen ?? 0),
        sl: typeof o.sl === 'number' && o.sl > 0 ? o.sl : null,
        tp: typeof o.tp === 'number' && o.tp > 0 ? o.tp : null,
        state: String(o.state ?? 'PLACED'),
        createdAtUtc: ts?.timestampUtc ?? nowIso,
      };
    });
  }

  if (Array.isArray(params.payload.historicalOrders)) {
    snap.recentHistoricalOrders = params.payload.historicalOrders.slice(0, 100).map((o) => {
      const ts = normalizeFxProTimestampUtc(o.createdAtUtc ?? nowIso);
      return {
        ticket: String(o.ticket),
        symbol: String(o.symbol).trim().toUpperCase(),
        orderType: String(o.orderType ?? 'MARKET'),
        side: o.side === 'SELL' ? 'SELL' : 'BUY',
        volumeInitial: Number(o.volumeInitial ?? 0),
        volumeCurrent: Number(o.volumeCurrent ?? 0),
        priceOpen: Number(o.priceOpen ?? 0),
        sl: typeof o.sl === 'number' && o.sl > 0 ? o.sl : null,
        tp: typeof o.tp === 'number' && o.tp > 0 ? o.tp : null,
        state: String(o.state ?? 'FILLED'),
        createdAtUtc: ts?.timestampUtc ?? nowIso,
      };
    });
  }

  if (Array.isArray(params.payload.deals)) {
    snap.recentDeals = params.payload.deals.slice(0, 100).map((d) => {
      const ts = normalizeFxProTimestampUtc(d.executedAtUtc ?? nowIso);
      return {
        dealId: String(d.dealId),
        orderId: String(d.orderId ?? ''),
        positionId: String(d.positionId ?? ''),
        symbol: String(d.symbol ?? '').trim().toUpperCase(),
        entryType:
          d.entryType === 'IN' ||
          d.entryType === 'OUT' ||
          d.entryType === 'INOUT' ||
          d.entryType === 'BALANCE'
            ? d.entryType
            : 'OTHER',
        side: d.side === 'BUY' || d.side === 'SELL' ? d.side : 'NONE',
        volume: Number(d.volume ?? 0),
        price: Number(d.price ?? 0),
        profit: Number(d.profit ?? 0),
        commission: Number(d.commission ?? 0),
        swap: Number(d.swap ?? 0),
        fee: Number(d.fee ?? 0),
        executedAtUtc: ts?.timestampUtc ?? nowIso,
      };
    });
  }

  snap.reconciliation = reconcileFxProReadOnlyState({
    openPositions: snap.openPositions,
    pendingOrders: snap.pendingOrders,
    recentDeals: snap.recentDeals,
    atlasShadowPositionsBySymbol: params.atlasShadowPositionsBySymbol,
    nowMs,
  });

  return {
    ok: true,
    httpStatus: 200,
    code: identityCheck.code,
    reason: identityCheck.reason,
    snapshot: redactFxProSensitiveFields(snap),
  };
}

export function ingestFxProBridgeHeartbeat(params: {
  state: FxProBridgeServiceState;
  payload: FxProBridgeHeartbeatPayload;
  nowMs?: number;
}): FxProConnectorRuntimeSnapshot {
  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  const cfg = loadFxProMt5ServerConfig();
  const snap = params.state.snapshot;
  snap.lastHeartbeatUtc = nowIso;

  if (params.payload.status === 'TERMINAL_MISSING') {
    snap.connectionState = 'TERMINAL_MISSING';
    snap.accountMode = 'UNVERIFIED';
    snap.reconnectAttempts += 1;
    snap.nextReconnectDelayMs = computeBoundedReconnectDelayMs({
      attempt: snap.reconnectAttempts,
      baseDelayMs: cfg.reconnectBaseDelayMs,
      maxDelayMs: cfg.reconnectMaxDelayMs,
    });
  } else if (params.payload.status === 'AUTH_FAILED') {
    snap.connectionState = 'AUTH_FAILED';
    snap.accountMode = 'UNVERIFIED';
    snap.reconnectAttempts += 1;
    snap.nextReconnectDelayMs = computeBoundedReconnectDelayMs({
      attempt: snap.reconnectAttempts,
      baseDelayMs: cfg.reconnectBaseDelayMs,
      maxDelayMs: cfg.reconnectMaxDelayMs,
    });
  } else if (params.payload.status === 'DISCONNECTED' || params.payload.status === 'RECONNECTING') {
    snap.connectionState = params.payload.status;
    snap.reconnectAttempts = params.payload.reconnectAttempts ?? snap.reconnectAttempts + 1;
    snap.nextReconnectDelayMs = computeBoundedReconnectDelayMs({
      attempt: snap.reconnectAttempts,
      baseDelayMs: cfg.reconnectBaseDelayMs,
      maxDelayMs: cfg.reconnectMaxDelayMs,
    });
  }

  if (params.payload.errorCode) {
    snap.lastErrorCode = params.payload.errorCode;
  }
  if (params.payload.errorMessage) {
    snap.lastErrorMessage = redactFxProSensitiveFields(params.payload.errorMessage);
  }
  return redactFxProSensitiveFields(snap);
}

export function rejectFxProPhaseD2ExecutionAttempt(action: string) {
  return assertFxProReadOnlyCapability(action);
}
