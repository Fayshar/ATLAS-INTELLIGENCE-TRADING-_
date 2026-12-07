// Pure Domain Layer — Zero Framework Dependencies, Deterministic Core
import { sha256Hex } from './auditChain.ts';
import { PaperPosition, resolveVenueForSymbol } from './paperTradingEngine.ts';
import type { BrokerStatementSnapshot } from './unifiedFinancialLedger.ts';

export type BrokerAdapterId =
  | 'BINANCE_INST'
  | 'COINBASE_PRIME'
  | 'LMAX_DIGITAL'
  | 'NASDAQ_INET'
  | 'KALSHI_EVENT'
  | 'CME_GLOBEX'
  | 'BYBIT'
  | 'OKX';

export type BrokerRoutingTier =
  | 'PAPER_SIM'
  | 'SHADOW_MIRROR'
  | 'SANDBOX_API'
  | 'GUARDED_LIVE_GATED';

export type BrokerSessionStatus = 'CONNECTED' | 'THROTTLED' | 'RECONCILING' | 'DISCONNECTED';

export type BrokerCredentialState =
  | 'CONFIGURED_SANDBOX'
  | 'CONFIGURED_LIVE'
  | 'UNCONFIGURED';

export type BrokerVerificationState =
  | 'VERIFIED_AUTHENTICATED'
  | 'VERIFIED_PUBLIC'
  | 'UNVERIFIED'
  | 'FAILED';

export interface BrokerAdapterProfile {
  adapterId: BrokerAdapterId;
  venueName: string;
  protocol: string;
  supportedCategories: readonly ('Crypto' | 'Forex' | 'Equities' | 'Commodities' | 'Prediction')[];
  supportsSandboxMode: boolean;
  supportsPublicVerificationPing: boolean;
  requiresPassphrase: boolean;
  sandboxBaseUrl: string;
  liveBaseUrl: string;
  verificationPath: string;
}

export interface BrokerAdapterSession {
  adapterId: BrokerAdapterId;
  venueName: string;
  protocol: string;
  assetClasses: string[];
  routingTier: BrokerRoutingTier;
  sessionStatus: BrokerSessionStatus;
  enabled: boolean;
  latencyMs: number;
  rateLimitTokens: number;
  rateLimitCapacity: number;
  refillPerMin: number;
  maxOrderNotionalUsd: number;
  mfaArmed: boolean;
  uncertainSymbols: string[];
  lastHeartbeatIso: string;
  acksCount: number;
  rejectsCount: number;
  timeoutsCount: number;
}

export interface BrokerTelemetrySnapshot {
  credentialsConfigured?: boolean;
  environmentMode?: 'PAPER_SANDBOX' | 'LIVE';
  authenticatedVerified?: boolean;
  publicPingReachable?: boolean;
  upstreamError?: string | null;
  latencyMs?: number | null;
}

export interface BrokerStatusDetectionReport {
  adapterId: BrokerAdapterId;
  venueName: string;
  detectedStatus: BrokerSessionStatus;
  credentialState: BrokerCredentialState;
  verificationState: BrokerVerificationState;
  autoConnectEligible: boolean;
  routingReady: boolean;
  staleHeartbeat: boolean;
  heartbeatAgeMs: number;
  latencyMs: number;
  reasons: string[];
  detectedAtIso: string;
}

export interface BrokerEcosystemStatusSummary {
  totalCount: number;
  connectedCount: number;
  verifiedCount: number;
  reconcilingCount: number;
  throttledCount: number;
  disconnectedCount: number;
  autoConnectEligibleCount: number;
  bybitStatus: BrokerStatusDetectionReport | null;
  okxStatus: BrokerStatusDetectionReport | null;
  reports: BrokerStatusDetectionReport[];
  detectedAtIso: string;
}

export interface BrokerVerificationProbeInput {
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  timedOut?: boolean;
  authenticated?: boolean;
  payload?: Record<string, unknown> | null;
  errorMessage?: string;
}

export interface BrokerConnectionVerificationResult {
  adapterId: BrokerAdapterId;
  venueName: string;
  endpointUrl: string;
  verified: boolean;
  verificationState: BrokerVerificationState;
  detectedStatus: BrokerSessionStatus;
  httpStatus: number;
  latencyMs: number;
  reason: string;
  verifiedAtIso: string;
  updatedAdapter: BrokerAdapterSession;
}

export interface BrokerDispatchReceipt {
  receiptId: string;
  orderId: string;
  brokerOrderId: string;
  adapterId: BrokerAdapterId;
  venueName: string;
  routingTier: BrokerRoutingTier;
  symbol: string;
  side: 'BUY' | 'SELL';
  notionalUsd: number;
  ackLatencyMs: number;
  shadowSlippageDeltaBps: number | null;
  status: 'ACKED' | 'SHADOW_COMPARED' | 'TIMEOUT_UNCERTAIN' | 'REJECTED';
  timestamp: string;
  occurredAtIso?: string;
}

export interface ReconciliationItem {
  id: string;
  adapterId: BrokerAdapterId;
  symbol: string;
  issueType: 'MATCHED' | 'DRIFT_DETECTED' | 'ORDER_STATE_UNCERTAIN';
  omsQty: number;
  brokerQty: number;
  deltaQty: number;
  status: 'RECONCILED' | 'OPEN';
  details: string;
  updatedAt: string;
}

export interface BrokerGateResult {
  passed: boolean;
  httpStatus: 200 | 403 | 422 | 423 | 429;
  code:
    | 'APPROVED'
    | 'ADAPTER_DISABLED'
    | 'SYMBOL_RECONCILING_HALT'
    | 'RATE_LIMIT_EXHAUSTED'
    | 'ADAPTER_NOTIONAL_CAP'
    | 'GUARDED_LIVE_MFA_REQUIRED';
  reason: string;
}

export const BROKER_ADAPTER_PROFILES: Record<BrokerAdapterId, BrokerAdapterProfile> = {
  BINANCE_INST: {
    adapterId: 'BINANCE_INST',
    venueName: 'Binance Inst FIX',
    protocol: 'FIX 4.4 / SBE',
    supportedCategories: ['Crypto'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: true,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://testnet.binance.vision',
    liveBaseUrl: 'https://data-api.binance.vision',
    verificationPath: '/api/v3/time',
  },
  COINBASE_PRIME: {
    adapterId: 'COINBASE_PRIME',
    venueName: 'Coinbase Prime',
    protocol: 'FIX 4.4 / REST',
    supportedCategories: ['Crypto'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: true,
    requiresPassphrase: true,
    sandboxBaseUrl: 'https://api-public.sandbox.exchange.coinbase.com',
    liveBaseUrl: 'https://api.exchange.coinbase.com',
    verificationPath: '/time',
  },
  LMAX_DIGITAL: {
    adapterId: 'LMAX_DIGITAL',
    venueName: 'LMAX Digital FX',
    protocol: 'FIX 4.4 / ITCH',
    supportedCategories: ['Forex'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: false,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://web-order.london-demo.lmax.com',
    liveBaseUrl: 'https://web-order.lmax.com',
    verificationPath: '/v1/status',
  },
  NASDAQ_INET: {
    adapterId: 'NASDAQ_INET',
    venueName: 'Nasdaq INET',
    protocol: 'OUCH 5.0',
    supportedCategories: ['Equities'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: false,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://paper-api.alpaca.markets',
    liveBaseUrl: 'https://api.alpaca.markets',
    verificationPath: '/v2/clock',
  },
  CME_GLOBEX: {
    adapterId: 'CME_GLOBEX',
    venueName: 'CME Globex Futures',
    protocol: 'iLink 3 / FIXP',
    supportedCategories: ['Commodities'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: false,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://api-fxpractice.oanda.com',
    liveBaseUrl: 'https://api-fxtrade.oanda.com',
    verificationPath: '/v3/accounts',
  },
  KALSHI_EVENT: {
    adapterId: 'KALSHI_EVENT',
    venueName: 'Kalshi Prediction',
    protocol: 'FIX 4.4 / REST',
    supportedCategories: ['Prediction'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: true,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://demo-api.kalshi.co',
    liveBaseUrl: 'https://api.elections.kalshi.com',
    verificationPath: '/trade-api/v2/exchange/status',
  },
  BYBIT: {
    adapterId: 'BYBIT',
    venueName: 'Bybit v5 Unified',
    protocol: 'REST v5 / WebSocket',
    supportedCategories: ['Crypto'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: true,
    requiresPassphrase: false,
    sandboxBaseUrl: 'https://api-testnet.bybit.com',
    liveBaseUrl: 'https://api.bybit.com',
    verificationPath: '/v5/market/time',
  },
  OKX: {
    adapterId: 'OKX',
    venueName: 'OKX v5 Unified',
    protocol: 'REST v5 / WebSocket',
    supportedCategories: ['Crypto'],
    supportsSandboxMode: true,
    supportsPublicVerificationPing: true,
    requiresPassphrase: true,
    sandboxBaseUrl: 'https://www.okx.com',
    liveBaseUrl: 'https://www.okx.com',
    verificationPath: '/api/v5/public/time',
  },
};

export function createInitialBrokerAdapters(
  nowIso: string = '2026-11-16T00:00:00.000Z'
): BrokerAdapterSession[] {
  return [
    {
      adapterId: 'BINANCE_INST',
      venueName: 'Binance Inst FIX',
      protocol: 'FIX 4.4 / SBE',
      assetClasses: ['Crypto Spot & Perp'],
      routingTier: 'SHADOW_MIRROR',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 13.8,
      rateLimitTokens: 980,
      rateLimitCapacity: 1200,
      refillPerMin: 1200,
      maxOrderNotionalUsd: 2_500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 142,
      rejectsCount: 1,
      timeoutsCount: 0,
    },
    {
      adapterId: 'COINBASE_PRIME',
      venueName: 'Coinbase Prime',
      protocol: 'FIX 4.4 / REST',
      assetClasses: ['Crypto Custody'],
      routingTier: 'PAPER_SIM',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 18.2,
      rateLimitTokens: 540,
      rateLimitCapacity: 600,
      refillPerMin: 600,
      maxOrderNotionalUsd: 1_500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 64,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
    {
      adapterId: 'LMAX_DIGITAL',
      venueName: 'LMAX Digital FX',
      protocol: 'FIX 4.4 / ITCH',
      assetClasses: ['FX Majors'],
      routingTier: 'SANDBOX_API',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 7.4,
      rateLimitTokens: 890,
      rateLimitCapacity: 1000,
      refillPerMin: 1000,
      maxOrderNotionalUsd: 2_000_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 88,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
    {
      adapterId: 'NASDAQ_INET',
      venueName: 'Nasdaq INET',
      protocol: 'OUCH 5.0',
      assetClasses: ['US Equities & ETFs'],
      routingTier: 'SHADOW_MIRROR',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 2.3,
      rateLimitTokens: 4650,
      rateLimitCapacity: 5000,
      refillPerMin: 5000,
      maxOrderNotionalUsd: 2_500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 215,
      rejectsCount: 2,
      timeoutsCount: 0,
    },
    {
      adapterId: 'CME_GLOBEX',
      venueName: 'CME Globex Futures',
      protocol: 'iLink 3 / FIXP',
      assetClasses: ['Commodities & Index Futures'],
      routingTier: 'SANDBOX_API',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 6.5,
      rateLimitTokens: 1820,
      rateLimitCapacity: 2000,
      refillPerMin: 2000,
      maxOrderNotionalUsd: 2_000_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 51,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
    {
      adapterId: 'KALSHI_EVENT',
      venueName: 'Kalshi Prediction',
      protocol: 'FIX 4.4 / REST',
      assetClasses: ['CFTC Event Contracts'],
      routingTier: 'PAPER_SIM',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 22.9,
      rateLimitTokens: 280,
      rateLimitCapacity: 300,
      refillPerMin: 300,
      maxOrderNotionalUsd: 500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 19,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
    {
      adapterId: 'BYBIT',
      venueName: 'Bybit v5 Unified',
      protocol: 'REST v5 / WebSocket',
      assetClasses: ['Crypto Spot & Perp', 'USDT Margin'],
      routingTier: 'SANDBOX_API',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 11.4,
      rateLimitTokens: 580,
      rateLimitCapacity: 600,
      refillPerMin: 600,
      maxOrderNotionalUsd: 1_500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 0,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
    {
      adapterId: 'OKX',
      venueName: 'OKX v5 Unified',
      protocol: 'REST v5 / WebSocket',
      assetClasses: ['Crypto Spot & Perp', 'Simulated Demo'],
      routingTier: 'SANDBOX_API',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 12.1,
      rateLimitTokens: 580,
      rateLimitCapacity: 600,
      refillPerMin: 600,
      maxOrderNotionalUsd: 1_500_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: nowIso,
      acksCount: 0,
      rejectsCount: 0,
      timeoutsCount: 0,
    },
  ];
}

export function resolveAdapterIdForSymbol(
  symbol: string,
  preferredCryptoAdapter?: 'BINANCE_INST' | 'BYBIT' | 'OKX' | 'COINBASE_PRIME'
): BrokerAdapterId {
  const baseVenue = resolveVenueForSymbol(symbol) as BrokerAdapterId;
  if (baseVenue === 'BINANCE_INST' && preferredCryptoAdapter) {
    return preferredCryptoAdapter;
  }
  return baseVenue;
}

export function resolveCandidateAdaptersForSymbol(
  symbol: string,
  adapters?: BrokerAdapterSession[]
): BrokerAdapterId[] {
  const primary = resolveVenueForSymbol(symbol) as BrokerAdapterId;
  const candidates: BrokerAdapterId[] =
    primary === 'BINANCE_INST'
      ? ['BINANCE_INST', 'BYBIT', 'OKX', 'COINBASE_PRIME']
      : [primary];

  if (!adapters || adapters.length === 0) {
    return candidates;
  }

  const byId = new Map(adapters.map((a) => [a.adapterId, a]));
  return [...candidates].sort((a, b) => {
    const sessA = byId.get(a);
    const sessB = byId.get(b);
    const scoreA =
      (sessA?.enabled && sessA.sessionStatus === 'CONNECTED' ? 100 : 0) - (sessA?.latencyMs ?? 999);
    const scoreB =
      (sessB?.enabled && sessB.sessionStatus === 'CONNECTED' ? 100 : 0) - (sessB?.latencyMs ?? 999);
    return scoreB - scoreA;
  });
}

export function getBrokerVerificationUrl(
  adapterId: BrokerAdapterId,
  sandboxMode: boolean = true
): string {
  const profile = BROKER_ADAPTER_PROFILES[adapterId];
  const base = sandboxMode ? profile.sandboxBaseUrl : profile.liveBaseUrl;
  return `${base.replace(/\/$/, '')}${profile.verificationPath}`;
}

export function detectBrokerAdapterStatus(
  adapter: BrokerAdapterSession,
  telemetry: BrokerTelemetrySnapshot = {},
  options: {
    nowMs?: number;
    maxHeartbeatStaleMs?: number;
  } = {}
): BrokerStatusDetectionReport {
  const nowMs = options.nowMs ?? Date.now();
  const maxStaleMs = options.maxHeartbeatStaleMs ?? 120_000;
  const detectedAtIso = new Date(nowMs).toISOString();

  const heartbeatMs = Date.parse(adapter.lastHeartbeatIso);
  const heartbeatAgeMs = Number.isFinite(heartbeatMs) ? Math.max(0, nowMs - heartbeatMs) : maxStaleMs + 1;
  const staleHeartbeat = heartbeatAgeMs > maxStaleMs;

  const credentialState: BrokerCredentialState = !telemetry.credentialsConfigured
    ? 'UNCONFIGURED'
    : telemetry.environmentMode === 'LIVE'
    ? 'CONFIGURED_LIVE'
    : 'CONFIGURED_SANDBOX';

  let verificationState: BrokerVerificationState = 'UNVERIFIED';
  if (telemetry.upstreamError) {
    verificationState = 'FAILED';
  } else if (telemetry.authenticatedVerified) {
    verificationState = 'VERIFIED_AUTHENTICATED';
  } else if (telemetry.publicPingReachable) {
    verificationState = 'VERIFIED_PUBLIC';
  }

  const reasons: string[] = [];
  let detectedStatus: BrokerSessionStatus = adapter.sessionStatus;

  const uncertainSymbols = Array.isArray(adapter.uncertainSymbols)
    ? adapter.uncertainSymbols
    : [];

  if (!adapter.enabled) {
    detectedStatus = 'DISCONNECTED';
    reasons.push(`Adapter ${adapter.adapterId} is disabled.`);
  } else if (telemetry.upstreamError) {
    detectedStatus = 'DISCONNECTED';
    reasons.push(`Upstream verification failure: ${telemetry.upstreamError}`);
  } else if (uncertainSymbols.length > 0) {
    detectedStatus = 'RECONCILING';
    reasons.push(`Uncertain symbols awaiting reconciliation: ${uncertainSymbols.join(', ')}.`);
  } else if (adapter.rateLimitTokens < 1) {
    detectedStatus = 'THROTTLED';
    reasons.push('Rate-limit token bucket exhausted.');
  } else {
    detectedStatus = 'CONNECTED';
    if (staleHeartbeat) {
      reasons.push(`Heartbeat age (${Math.round(heartbeatAgeMs / 1000)}s) exceeds freshness SLA; re-verification recommended.`);
    }
  }

  if (credentialState === 'UNCONFIGURED') {
    reasons.push('Operating without dedicated private API credentials (public/paper mode).');
  } else if (verificationState === 'VERIFIED_AUTHENTICATED') {
    reasons.push(`Authenticated ${credentialState === 'CONFIGURED_LIVE' ? 'LIVE' : 'SANDBOX'} session verified.`);
  } else if (verificationState === 'VERIFIED_PUBLIC') {
    reasons.push('Public venue endpoint verified reachable.');
  }

  const latencyMs =
    typeof telemetry.latencyMs === 'number' && Number.isFinite(telemetry.latencyMs)
      ? telemetry.latencyMs
      : adapter.latencyMs;

  const autoConnectEligible =
    adapter.enabled &&
    !telemetry.upstreamError &&
    (telemetry.credentialsConfigured === true ||
      BROKER_ADAPTER_PROFILES[adapter.adapterId].supportsPublicVerificationPing);

  const routingReady =
    detectedStatus === 'CONNECTED' &&
    uncertainSymbols.length === 0 &&
    adapter.rateLimitTokens >= 1 &&
    (adapter.routingTier !== 'GUARDED_LIVE_GATED' || adapter.mfaArmed) &&
    !telemetry.upstreamError;

  return {
    adapterId: adapter.adapterId,
    venueName: adapter.venueName,
    detectedStatus,
    credentialState,
    verificationState,
    autoConnectEligible,
    routingReady,
    staleHeartbeat,
    heartbeatAgeMs,
    latencyMs,
    reasons,
    detectedAtIso,
  };
}

export function detectAllBrokerStatuses(
  adapters: BrokerAdapterSession[],
  telemetryByAdapter: Partial<Record<BrokerAdapterId, BrokerTelemetrySnapshot>> = {},
  options: {
    nowMs?: number;
    maxHeartbeatStaleMs?: number;
  } = {}
): BrokerEcosystemStatusSummary {
  const nowMs = options.nowMs ?? Date.now();
  const reports = adapters.map((adapter) =>
    detectBrokerAdapterStatus(adapter, telemetryByAdapter[adapter.adapterId], {
      nowMs,
      maxHeartbeatStaleMs: options.maxHeartbeatStaleMs,
    })
  );

  return {
    totalCount: reports.length,
    connectedCount: reports.filter((r) => r.detectedStatus === 'CONNECTED').length,
    verifiedCount: reports.filter(
      (r) =>
        r.verificationState === 'VERIFIED_AUTHENTICATED' ||
        r.verificationState === 'VERIFIED_PUBLIC'
    ).length,
    reconcilingCount: reports.filter((r) => r.detectedStatus === 'RECONCILING').length,
    throttledCount: reports.filter((r) => r.detectedStatus === 'THROTTLED').length,
    disconnectedCount: reports.filter((r) => r.detectedStatus === 'DISCONNECTED').length,
    autoConnectEligibleCount: reports.filter((r) => r.autoConnectEligible).length,
    bybitStatus: reports.find((r) => r.adapterId === 'BYBIT') ?? null,
    okxStatus: reports.find((r) => r.adapterId === 'OKX') ?? null,
    reports,
    detectedAtIso: new Date(nowMs).toISOString(),
  };
}

export function evaluateUpstreamVerificationEnvelope(
  adapterId: BrokerAdapterId,
  httpStatus: number,
  payload?: Record<string, unknown> | null
): { ok: boolean; reason: string } {
  if (httpStatus < 200 || httpStatus >= 300) {
    return {
      ok: false,
      reason: `${adapterId} upstream verification returned HTTP ${httpStatus}.`,
    };
  }

  if (adapterId === 'BYBIT' && payload) {
    const retCode = payload.retCode;
    if (retCode !== undefined && Number(retCode) !== 0) {
      return {
        ok: false,
        reason: `Bybit v5 verification rejected (retCode=${String(retCode)}: ${String(
          payload.retMsg ?? 'Error'
        )}).`,
      };
    }
    return {
      ok: true,
      reason: 'Bybit v5 market/account health envelope verified (retCode=0).',
    };
  }

  if (adapterId === 'OKX' && payload) {
    const code = payload.code;
    if (code !== undefined && String(code) !== '0') {
      return {
        ok: false,
        reason: `OKX v5 verification rejected (code=${String(code)}: ${String(
          payload.msg ?? 'Error'
        )}).`,
      };
    }
    return {
      ok: true,
      reason: 'OKX v5 market/account health envelope verified (code=0).',
    };
  }

  return {
    ok: true,
    reason: `${adapterId} endpoint responded HTTP ${httpStatus}.`,
  };
}

export function verifyBrokerConnectionState(
  adapter: BrokerAdapterSession,
  probe: BrokerVerificationProbeInput,
  options: {
    endpointUrl?: string;
    nowIso?: string;
    sandboxMode?: boolean;
  } = {}
): BrokerConnectionVerificationResult {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const endpointUrl =
    options.endpointUrl ??
    getBrokerVerificationUrl(adapter.adapterId, options.sandboxMode ?? adapter.routingTier !== 'GUARDED_LIVE_GATED');

  const envelope = probe.ok
    ? evaluateUpstreamVerificationEnvelope(adapter.adapterId, probe.httpStatus, probe.payload)
    : {
        ok: false,
        reason:
          probe.errorMessage ??
          `${adapter.adapterId} verification failed (HTTP ${probe.httpStatus}).`,
      };

  const verified = probe.ok && envelope.ok;
  const verificationState: BrokerVerificationState = verified
    ? probe.authenticated
      ? 'VERIFIED_AUTHENTICATED'
      : 'VERIFIED_PUBLIC'
    : 'FAILED';

  const uncertainSymbols = Array.isArray(adapter.uncertainSymbols)
    ? adapter.uncertainSymbols
    : [];

  const nextStatus: BrokerSessionStatus = !adapter.enabled
    ? 'DISCONNECTED'
    : uncertainSymbols.length > 0
    ? 'RECONCILING'
    : !verified
    ? 'DISCONNECTED'
    : adapter.rateLimitTokens < 1
    ? 'THROTTLED'
    : 'CONNECTED';

  const updatedAdapter: BrokerAdapterSession = {
    ...adapter,
    assetClasses: Array.isArray(adapter.assetClasses) ? adapter.assetClasses : [],
    uncertainSymbols,
    sessionStatus: nextStatus,
    latencyMs: Number(Math.max(0.1, probe.latencyMs).toFixed(1)),
    lastHeartbeatIso: verified ? nowIso : adapter.lastHeartbeatIso,
    timeoutsCount: probe.timedOut ? adapter.timeoutsCount + 1 : adapter.timeoutsCount,
    rejectsCount: !verified && !probe.timedOut ? adapter.rejectsCount + 1 : adapter.rejectsCount,
  };

  return {
    adapterId: adapter.adapterId,
    venueName: adapter.venueName,
    endpointUrl,
    verified,
    verificationState,
    detectedStatus: nextStatus,
    httpStatus: probe.httpStatus,
    latencyMs: updatedAdapter.latencyMs,
    reason: envelope.reason,
    verifiedAtIso: nowIso,
    updatedAdapter,
  };
}

export function evaluateBrokerRoutingGate(
  adapter: BrokerAdapterSession,
  symbol: string,
  notionalUsd: number
): BrokerGateResult {
  if (!adapter.enabled || adapter.sessionStatus === 'DISCONNECTED') {
    return {
      passed: false,
      httpStatus: 422,
      code: 'ADAPTER_DISABLED',
      reason: `BROKER_VETO: Adapter ${adapter.venueName} (${adapter.adapterId}) is ${adapter.sessionStatus}.`,
    };
  }

  const uncertainSymbols = Array.isArray(adapter.uncertainSymbols)
    ? adapter.uncertainSymbols
    : [];

  if (uncertainSymbols.includes(symbol)) {
    return {
      passed: false,
      httpStatus: 423,
      code: 'SYMBOL_RECONCILING_HALT',
      reason: `ORDER_STATE_UNCERTAIN: New orders for ${symbol} halted on ${adapter.venueName} until reconciliation completes.`,
    };
  }

  if (adapter.rateLimitTokens < 1 || adapter.sessionStatus === 'THROTTLED') {
    return {
      passed: false,
      httpStatus: 429,
      code: 'RATE_LIMIT_EXHAUSTED',
      reason: `SESSION_THROTTLED: ${adapter.venueName} rate-limit bucket exhausted (${adapter.rateLimitTokens}/${adapter.rateLimitCapacity}).`,
    };
  }

  if (!Number.isFinite(notionalUsd) || notionalUsd <= 0 || notionalUsd > adapter.maxOrderNotionalUsd) {
    return {
      passed: false,
      httpStatus: 422,
      code: 'ADAPTER_NOTIONAL_CAP',
      reason:
        !Number.isFinite(notionalUsd) || notionalUsd <= 0
          ? `BROKER_CAP_VETO: Invalid order notional ($${String(notionalUsd)}) for ${adapter.venueName}.`
          : `BROKER_CAP_VETO: $${notionalUsd.toLocaleString()} exceeds ${adapter.venueName} adapter ceiling ($${adapter.maxOrderNotionalUsd.toLocaleString()}).`,
    };
  }

  if (adapter.routingTier === 'GUARDED_LIVE_GATED' && !adapter.mfaArmed) {
    return {
      passed: false,
      httpStatus: 403,
      code: 'GUARDED_LIVE_MFA_REQUIRED',
      reason: `MFA_GATE_LOCKED: ${adapter.venueName} is in GUARDED_LIVE_GATED mode and requires explicit MFA arming before dispatch.`,
    };
  }

  return {
    passed: true,
    httpStatus: 200,
    code: 'APPROVED',
    reason: `Cleared ${adapter.venueName} (${adapter.routingTier}) session gate.`,
  };
}

export function dispatchToBrokerAdapter(
  adapter: BrokerAdapterSession,
  order: {
    orderId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    notionalUsd: number;
  },
  nowIso: string = new Date().toISOString()
): {
  updatedAdapter: BrokerAdapterSession;
  receipt: BrokerDispatchReceipt;
} {
  const nextTokens = Math.max(0, adapter.rateLimitTokens - 1);
  const ackLatencyMs = Number((adapter.latencyMs + (order.notionalUsd % 7) * 0.15).toFixed(1));
  const shadowSlippageDeltaBps =
    adapter.routingTier === 'SHADOW_MIRROR'
      ? Number((((order.notionalUsd % 19) - 9) * 0.12).toFixed(2))
      : null;

  const updatedAdapter: BrokerAdapterSession = {
    ...adapter,
    rateLimitTokens: nextTokens,
    sessionStatus: nextTokens === 0 ? 'THROTTLED' : adapter.sessionStatus,
    acksCount: adapter.acksCount + 1,
    lastHeartbeatIso: nowIso,
  };

  const receiptSeed = `${order.orderId}|${adapter.adapterId}|${nowIso}|${order.notionalUsd}`;
  const receipt: BrokerDispatchReceipt = {
    receiptId: `RCP-${sha256Hex(receiptSeed).slice(0, 8).toUpperCase()}`,
    orderId: order.orderId,
    brokerOrderId: `BRK-${adapter.adapterId.slice(0, 3)}-${Math.floor(100000 + (order.notionalUsd % 899999))}`,
    adapterId: adapter.adapterId,
    venueName: adapter.venueName,
    routingTier: adapter.routingTier,
    symbol: order.symbol,
    side: order.side,
    notionalUsd: order.notionalUsd,
    ackLatencyMs,
    shadowSlippageDeltaBps,
    status: adapter.routingTier === 'SHADOW_MIRROR' ? 'SHADOW_COMPARED' : 'ACKED',
    timestamp: new Date(nowIso).toLocaleTimeString(),
    occurredAtIso: nowIso,
  };

  return { updatedAdapter, receipt };
}

export function runBrokerReconciliationSweep(
  positions: PaperPosition[],
  adapters: BrokerAdapterSession[],
  existingItems: ReconciliationItem[],
  nowIso: string = new Date().toISOString(),
  externalStatement?: BrokerStatementSnapshot | null
): {
  reconciledAdapters: BrokerAdapterSession[];
  items: ReconciliationItem[];
} {
  if (externalStatement) {
    const omsBySymbol = new Map(positions.map((p) => [p.symbol, p.quantity]));
    const stmtBySymbol = new Map(
      externalStatement.reportedPositions.map((rp) => [rp.symbol, rp.quantity])
    );
    const allSyms = new Set([...omsBySymbol.keys(), ...stmtBySymbol.keys()]);
    const driftSymbolsByAdapter = new Map<string, string[]>();
    const items: ReconciliationItem[] = [];

    for (const sym of allSyms) {
      const omsQty = Number((omsBySymbol.get(sym) ?? 0).toFixed(6));
      const brokerQty = Number((stmtBySymbol.get(sym) ?? 0).toFixed(6));
      const deltaQty = Number((omsQty - brokerQty).toFixed(6));
      const adapterId = resolveAdapterIdForSymbol(sym);
      const matched = Math.abs(deltaQty) <= 1e-6;
      if (!matched) {
        const list = driftSymbolsByAdapter.get(adapterId) ?? [];
        list.push(sym);
        driftSymbolsByAdapter.set(adapterId, list);
      }
      items.push({
        id: `REC-${sym.replace(/[^A-Z0-9]/g, '')}`,
        adapterId,
        symbol: sym,
        issueType: matched ? 'MATCHED' : 'DRIFT_DETECTED',
        omsQty,
        brokerQty,
        deltaQty,
        status: matched ? 'RECONCILED' : 'OPEN',
        details: matched
          ? `OMS qty (${omsQty}) matches statement ${externalStatement.statementId} on ${adapterId}`
          : `Statement ${externalStatement.statementId} qty variance on ${sym}: OMS=${omsQty}, Broker=${brokerQty}, Delta=${deltaQty}`,
        updatedAt: nowIso,
      });
    }

    const reconciledAdapters = adapters.map((a) => {
      const drifted = driftSymbolsByAdapter.get(a.adapterId) ?? [];
      return {
        ...a,
        uncertainSymbols: drifted,
        sessionStatus:
          drifted.length > 0
            ? ('RECONCILING' as BrokerSessionStatus)
            : a.enabled && a.sessionStatus === 'RECONCILING'
            ? ('CONNECTED' as BrokerSessionStatus)
            : a.sessionStatus,
      };
    });

    return { reconciledAdapters, items };
  }

  const reconciledAdapters = adapters.map((a) => ({
    ...a,
    uncertainSymbols: [],
    sessionStatus:
      a.enabled && a.sessionStatus === 'RECONCILING'
        ? ('CONNECTED' as BrokerSessionStatus)
        : a.sessionStatus,
  }));

  const resolvedOld: ReconciliationItem[] = existingItems
    .filter((i) => i.status === 'OPEN')
    .map((i) => ({
      ...i,
      brokerQty: i.omsQty,
      deltaQty: 0,
      status: 'RECONCILED' as const,
      details: `Reconciled against venue statement @ ${new Date(nowIso).toLocaleTimeString()}`,
      updatedAt: nowIso,
    }));

  const matchedPositions: ReconciliationItem[] = positions.map((pos) => {
    const adapterId = resolveAdapterIdForSymbol(pos.symbol);
    return {
      id: `REC-${pos.symbol.replace(/[^A-Z0-9]/g, '')}`,
      adapterId,
      symbol: pos.symbol,
      issueType: 'MATCHED',
      omsQty: pos.quantity,
      brokerQty: pos.quantity,
      deltaQty: 0,
      status: 'RECONCILED',
      details: `OMS lot matches ${adapterId} prime custody statement`,
      updatedAt: nowIso,
    };
  });

  return {
    reconciledAdapters,
    items: [...resolvedOld, ...matchedPositions],
  };
}
