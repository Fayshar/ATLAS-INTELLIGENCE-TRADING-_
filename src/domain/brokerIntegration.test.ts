import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  BROKER_ADAPTER_PROFILES,
  createInitialBrokerAdapters,
  detectAllBrokerStatuses,
  detectBrokerAdapterStatus,
  dispatchToBrokerAdapter,
  evaluateBrokerRoutingGate,
  getBrokerVerificationUrl,
  ReconciliationItem,
  resolveAdapterIdForSymbol,
  resolveCandidateAdaptersForSymbol,
  runBrokerReconciliationSweep,
} from './brokerIntegration';
import {
  verifyAllBrokerConnections,
  verifyBrokerAdapterConnection,
} from '../lib/brokerVerificationProbe';
import {
  markPositionsAndComputeRisk,
  createSeededPaperState,
  DEFAULT_PAPER_RISK_LIMITS,
} from './paperTradingEngine';
import { INITIAL_ASSETS } from '../data/mockMarketData';

describe('Stage 6: Controlled Broker Integration Domain Invariants', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes all 8 institutional & crypto venue adapters including Bybit and OKX with valid protocols and rate-limit buckets', () => {
    const adapters = createInitialBrokerAdapters();
    expect(adapters).toHaveLength(8);
    expect(adapters.some((a) => a.adapterId === 'BYBIT')).toBe(true);
    expect(adapters.some((a) => a.adapterId === 'OKX')).toBe(true);
    for (const a of adapters) {
      expect(BROKER_ADAPTER_PROFILES[a.adapterId]).toBeDefined();
      expect(a.rateLimitTokens).toBeGreaterThan(0);
      expect(a.rateLimitTokens).toBeLessThanOrEqual(a.rateLimitCapacity);
      expect(a.maxOrderNotionalUsd).toBeGreaterThan(0);
    }

    const candidates = resolveCandidateAdaptersForSymbol('BTC/USD');
    expect(candidates).toContain('BYBIT');
    expect(candidates).toContain('OKX');
    expect(resolveAdapterIdForSymbol('BTC/USD', 'BYBIT')).toBe('BYBIT');
    expect(resolveAdapterIdForSymbol('ETH/USD', 'OKX')).toBe('OKX');
  });

  it('automatically detects adapter health, credential posture, stale heartbeats, and Bybit/OKX ecosystem readiness', () => {
    const fixedIso = '2026-11-18T12:00:00.000Z';
    const fixedMs = Date.parse(fixedIso);
    const adapters = createInitialBrokerAdapters(fixedIso).map((a) =>
      a.adapterId === 'BYBIT'
        ? { ...a, rateLimitTokens: 0 }
        : a.adapterId === 'COINBASE_PRIME'
        ? { ...a, lastHeartbeatIso: '2026-11-18T11:50:00.000Z' }
        : a
    );

    const summary = detectAllBrokerStatuses(
      adapters,
      {
        BYBIT: {
          credentialsConfigured: true,
          environmentMode: 'PAPER_SANDBOX',
          authenticatedVerified: true,
        },
        OKX: {
          credentialsConfigured: true,
          environmentMode: 'PAPER_SANDBOX',
          authenticatedVerified: true,
          latencyMs: 9.4,
        },
      },
      { nowMs: fixedMs, maxHeartbeatStaleMs: 120_000 }
    );

    expect(summary.totalCount).toBe(8);
    expect(summary.bybitStatus?.detectedStatus).toBe('THROTTLED');
    expect(summary.bybitStatus?.credentialState).toBe('CONFIGURED_SANDBOX');
    expect(summary.bybitStatus?.verificationState).toBe('VERIFIED_AUTHENTICATED');
    expect(summary.bybitStatus?.routingReady).toBe(false);

    expect(summary.okxStatus?.detectedStatus).toBe('CONNECTED');
    expect(summary.okxStatus?.routingReady).toBe(true);
    expect(summary.okxStatus?.latencyMs).toBe(9.4);

    const coinbaseReport = summary.reports.find((r) => r.adapterId === 'COINBASE_PRIME')!;
    expect(coinbaseReport.staleHeartbeat).toBe(true);

    const brokenOkx = detectBrokerAdapterStatus(
      adapters.find((a) => a.adapterId === 'OKX')!,
      { credentialsConfigured: true, upstreamError: 'Invalid OK-ACCESS-SIGN' },
      { nowMs: fixedMs }
    );
    expect(brokenOkx.detectedStatus).toBe('DISCONNECTED');
    expect(brokenOkx.verificationState).toBe('FAILED');
    expect(brokenOkx.routingReady).toBe(false);
  });

  it('verifies Bybit and OKX connection health envelopes, endpoints, and failure/timeout transitions', async () => {
    const fixedIso = '2026-11-18T12:05:00.000Z';
    const adapters = createInitialBrokerAdapters('2026-11-16T00:00:00.000Z');
    const bybit = adapters.find((a) => a.adapterId === 'BYBIT')!;
    const okx = adapters.find((a) => a.adapterId === 'OKX')!;

    expect(getBrokerVerificationUrl('BYBIT', true)).toBe('https://api-testnet.bybit.com/v5/market/time');
    expect(getBrokerVerificationUrl('BYBIT', false)).toBe('https://api.bybit.com/v5/market/time');
    expect(getBrokerVerificationUrl('OKX', true)).toBe('https://www.okx.com/api/v5/public/time');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://api-testnet.bybit.com/v5/market/time') {
        return new Response(
          JSON.stringify({ retCode: 0, retMsg: 'OK', result: { timeSecond: '1700000000' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://www.okx.com/api/v5/public/time') {
        return new Response(
          JSON.stringify({ code: '0', msg: '', data: [{ ts: '1700000000000' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
    });

    const batch = await verifyAllBrokerConnections([bybit, okx], {
      sandboxMode: true,
      nowIso: fixedIso,
    });
    expect(batch.summary.checkedCount).toBe(2);
    expect(batch.summary.verifiedCount).toBe(2);
    expect(batch.summary.verifiedIds).toEqual(['BYBIT', 'OKX']);
    expect(batch.updatedAdapters.find((a) => a.adapterId === 'BYBIT')?.lastHeartbeatIso).toBe(fixedIso);

    // Rejected Bybit envelope + OKX timeout update counters cleanly
    const failedBybit = await verifyBrokerAdapterConnection(bybit, {
      nowIso: fixedIso,
      probe: async () => ({
        ok: true,
        httpStatus: 200,
        latencyMs: 14.5,
        payload: { retCode: 10004, retMsg: 'error sign' },
      }),
    });
    expect(failedBybit.verified).toBe(false);
    expect(failedBybit.detectedStatus).toBe('DISCONNECTED');
    expect(failedBybit.updatedAdapter.rejectsCount).toBe(bybit.rejectsCount + 1);

    const timedOutOkx = await verifyBrokerAdapterConnection(okx, {
      nowIso: fixedIso,
      probe: async () => ({
        ok: false,
        httpStatus: 0,
        latencyMs: 4500,
        timedOut: true,
        errorMessage: 'The operation was aborted due to timeout',
      }),
    });
    expect(timedOutOkx.verified).toBe(false);
    expect(timedOutOkx.updatedAdapter.timeoutsCount).toBe(okx.timeoutsCount + 1);
  });

  it('enforces adapter disable, symbol uncertain halt, token exhaustion, notional ceiling, and MFA gate for GUARDED_LIVE_GATED', () => {
    const base = createInitialBrokerAdapters()[0];

    const disabled = evaluateBrokerRoutingGate({ ...base, enabled: false }, 'BTC/USD', 50000);
    expect(disabled.passed).toBe(false);
    expect(disabled.code).toBe('ADAPTER_DISABLED');

    const halted = evaluateBrokerRoutingGate(
      { ...base, uncertainSymbols: ['BTC/USD'] },
      'BTC/USD',
      50000
    );
    expect(halted.passed).toBe(false);
    expect(halted.httpStatus).toBe(423);
    expect(halted.code).toBe('SYMBOL_RECONCILING_HALT');

    const throttled = evaluateBrokerRoutingGate({ ...base, rateLimitTokens: 0 }, 'BTC/USD', 50000);
    expect(throttled.passed).toBe(false);
    expect(throttled.httpStatus).toBe(429);

    const capped = evaluateBrokerRoutingGate(base, 'BTC/USD', base.maxOrderNotionalUsd + 1);
    expect(capped.passed).toBe(false);
    expect(capped.code).toBe('ADAPTER_NOTIONAL_CAP');

    const mfaLocked = evaluateBrokerRoutingGate(
      { ...base, routingTier: 'GUARDED_LIVE_GATED', mfaArmed: false },
      'BTC/USD',
      50000
    );
    expect(mfaLocked.passed).toBe(false);
    expect(mfaLocked.httpStatus).toBe(403);
    expect(mfaLocked.code).toBe('GUARDED_LIVE_MFA_REQUIRED');

    const mfaArmedOk = evaluateBrokerRoutingGate(
      { ...base, routingTier: 'GUARDED_LIVE_GATED', mfaArmed: true },
      'BTC/USD',
      50000
    );
    expect(mfaArmedOk.passed).toBe(true);

    expect(evaluateBrokerRoutingGate(base, 'BTC/USD', Number.NaN).passed).toBe(false);
    expect(evaluateBrokerRoutingGate(base, 'BTC/USD', 0).passed).toBe(false);
    expect(evaluateBrokerRoutingGate(base, 'BTC/USD', -250).passed).toBe(false);
  });

  it('deducts rate-limit tokens and records shadow comparison slippage in SHADOW_MIRROR mode', () => {
    const binance = createInitialBrokerAdapters()[0]; // SHADOW_MIRROR
    const beforeTokens = binance.rateLimitTokens;
    const { updatedAdapter, receipt } = dispatchToBrokerAdapter(binance, {
      orderId: 'ORD-1001',
      symbol: 'BTC/USD',
      side: 'BUY',
      notionalUsd: 125000,
    });

    expect(updatedAdapter.rateLimitTokens).toBe(beforeTokens - 1);
    expect(updatedAdapter.acksCount).toBe(binance.acksCount + 1);
    expect(receipt.status).toBe('SHADOW_COMPARED');
    expect(receipt.shadowSlippageDeltaBps).not.toBeNull();
  });

  it('clears uncertain symbols and reconciles open drift items during full reconciliation sweep', () => {
    const adapters = createInitialBrokerAdapters().map((a) =>
      a.adapterId === 'BINANCE_INST'
        ? { ...a, sessionStatus: 'RECONCILING' as const, uncertainSymbols: ['BTC/USD'] }
        : a
    );
    const { positions } = markPositionsAndComputeRisk(
      createSeededPaperState(INITIAL_ASSETS),
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );
    const openItems: ReconciliationItem[] = [
      {
        id: 'REC-OPEN-1',
        adapterId: 'BINANCE_INST',
        symbol: 'BTC/USD',
        issueType: 'ORDER_STATE_UNCERTAIN',
        omsQty: 4.5,
        brokerQty: 4.0,
        deltaQty: 0.5,
        status: 'OPEN',
        details: 'Timeout guard waiting on QueryOrder',
        updatedAt: new Date().toISOString(),
      },
    ];

    const { reconciledAdapters, items } = runBrokerReconciliationSweep(positions, adapters, openItems);
    const binance = reconciledAdapters.find((a) => a.adapterId === 'BINANCE_INST')!;
    expect(binance.uncertainSymbols).toHaveLength(0);
    expect(binance.sessionStatus).toBe('CONNECTED');
    expect(items.every((i) => i.status === 'RECONCILED')).toBe(true);
  });
});
