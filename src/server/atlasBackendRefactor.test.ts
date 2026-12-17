import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import { computeIntermarketSignals } from '../domain/adaptiveIntelligence.ts';
import {
  resolveCanonicalAssetSymbol,
} from '../domain/riskInvariants.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  createSeededPaperState,
} from '../domain/paperTradingEngine.ts';
import { createInitialBrokerAdapters } from '../domain/brokerIntegration.ts';
import { INITIAL_VENUE_FEEDS } from '../domain/marketInfrastructure.ts';
import {
  DEFAULT_ENSEMBLE_WEIGHTS,
  INITIAL_ALPHA_MODELS,
  INITIAL_FEATURE_DRIFT,
} from '../domain/quantAnalytics.ts';
import {
  DurableAtlasState,
  loadDurableAtlasState,
  saveDurableAtlasState,
} from '../lib/durableServerStore.ts';
import { createAtlasApp } from './app.ts';
import { flushOutboxPending } from './workers/outboxRelayWorker.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-refactor-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('ATLAS Backend Refactor, Consolidation & Hardening', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('computes all 6 intermarket signals when given INITIAL_ASSETS (including GOLD, CRUDE-WTI & SOL/ETH)', () => {
    const summary = computeIntermarketSignals(INITIAL_ASSETS);
    expect(summary.pairs.length).toBe(6);
    const fxGold = summary.pairs.find((s) => s.pairId === 'FX_DOLLAR_GOLD');
    expect(fxGold).toBeDefined();
    expect(fxGold?.lagSymbol).toBe('GOLD');
  });

  it('resolves venue symbology aliases cleanly to canonical asset symbols', () => {
    expect(resolveCanonicalAssetSymbol('BTCUSDT')).toBe('BTC/USD');
    expect(resolveCanonicalAssetSymbol('BTC-USD')).toBe('BTC/USD');
    expect(resolveCanonicalAssetSymbol('GCZ26')).toBe('GOLD');
    expect(resolveCanonicalAssetSymbol('XAU/USD')).toBe('GOLD');
    expect(resolveCanonicalAssetSymbol('EURUSD')).toBe('EUR/USD');
  });

  it('persists and restores extended ARATE, Risk Authorization, Outbox, Quant, and Chaos slices cleanly', () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const defaults: DurableAtlasState = {
      version: 1,
      savedAtIso: new Date().toISOString(),
      authSigningSecret: 'test-secret',
      authUsers: {},
      revokedJtis: [],
      systemState: {
        killSwitchActive: false,
        circuitBreakerActive: false,
        circuitBreakerTriggeredAt: null,
        activeTradingMode: 'ASSISTED',
        ordersCount: 0,
      },
      paperTradingState: {
        initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
        limits: { ...DEFAULT_PAPER_RISK_LIMITS },
        lots: createSeededPaperState(INITIAL_ASSETS),
        workingOrders: [],
        fills: [],
      },
      brokerIntegrationState: {
        adapters: createInitialBrokerAdapters(),
        reconciliations: [],
        dispatches: [],
      },
      idempotencyEntries: [],
      auditLedger: [],
      strategyExperiments: [],
      intelligenceProvenanceLedger: [],
      arateSnapshotsBySymbol: {},
      previousArbitrationBySymbol: {},
      strategyCooldownUntilMs: { STRAT_ALPHA: 123456 },
      riskAuthorizationHistory: [],
      riskRejectionHistory: [],
      issuedAuthorizations: [],
      eventBusLog: [],
      outboxEvents: [
        {
          outboxId: 'OUT-TEST-1',
          eventType: 'ORDER_SUBMITTED',
          aggregateType: 'ORDER',
          aggregateId: 'ORD-1',
          status: 'PENDING',
          attempts: 0,
          createdAtIso: new Date().toISOString(),
        },
      ],
      eventSequenceCounter: 9,
      marketInfraConfig: {
        collarBps: 225,
        maxStaleMs: 750,
        totalTicksNormalized: 555,
        totalTicksQuarantined: 4,
        qualityEvents: [],
        feeds: INITIAL_VENUE_FEEDS.map((f) => ({ ...f })),
      },
      quantIntelConfig: {
        weights: { ...DEFAULT_ENSEMBLE_WEIGHTS },
        models: INITIAL_ALPHA_MODELS.map((m) => ({ ...m })),
        featureDrift: INITIAL_FEATURE_DRIFT.map((f) => ({ ...f })),
      },
      chaosDrills: [
        {
          drillId: 'KILL_SWITCH_INTERLOCK',
          title: 'Kill Switch Drill',
          passed: true,
          durationMs: 0.4,
          assertion: 'Verified',
          executedAt: new Date().toISOString(),
        },
      ],
    };

    saveDurableAtlasState(defaults, stateFilePath);
    const { state: reloaded, loadedFromDisk } = loadDurableAtlasState(
      {
        ...defaults,
        eventSequenceCounter: 0,
        outboxEvents: [],
        chaosDrills: [],
        marketInfraConfig: { ...defaults.marketInfraConfig!, collarBps: 150 },
      },
      stateFilePath
    );

    expect(loadedFromDisk).toBe(true);
    expect(reloaded.eventSequenceCounter).toBe(9);
    expect(reloaded.outboxEvents).toHaveLength(1);
    expect(reloaded.strategyCooldownUntilMs?.STRAT_ALPHA).toBe(123456);
    expect(reloaded.marketInfraConfig?.collarBps).toBe(225);
    expect(reloaded.chaosDrills).toHaveLength(1);
  });

  it('transitions outbox events PENDING -> PUBLISHED and DEAD_LETTER after 3 failures', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });

    runtime.recordEventAndOutbox('ORDER_SUBMITTED', 'ORDER', 'ORD-OK', { qty: 1 });
    const okFlush = await flushOutboxPending(runtime, async () => undefined);
    expect(okFlush.publishedCount).toBe(1);
    expect(okFlush.pendingCount).toBe(0);
    expect(runtime.outboxEvents[0].status).toBe('PUBLISHED');

    runtime.recordEventAndOutbox('ORDER_SUBMITTED', 'ORDER', 'ORD-FAIL', { qty: 2 });
    const failingDispatch = async () => {
      throw new Error('Downstream NATS unavailable');
    };
    const r1 = await flushOutboxPending(runtime, failingDispatch);
    expect(r1.pendingCount).toBe(1);
    const r2 = await flushOutboxPending(runtime, failingDispatch);
    expect(r2.pendingCount).toBe(1);
    const r3 = await flushOutboxPending(runtime, failingDispatch);
    expect(r3.pendingCount).toBe(0);
    expect(r3.deadLetteredCount).toBe(1);
    expect(runtime.outboxEvents[0].status).toBe('DEAD_LETTER');
    expect(runtime.outboxEvents[0].attempts).toBe(3);
  });

  it('runs E2E Express risk auth, position close hardening, single-use WS tickets, and restart recovery', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'desk-lead@atlas.local',
          displayName: 'Desk Lead',
          password: 'Atlas!StrongPassword99',
          role: 'SENIOR_TRADER',
        }),
      });
      const regJson = (await regRes.json()) as {
        success: boolean;
        token: string;
      };
      expect(regRes.status).toBe(201);
      expect(regJson.success).toBe(true);
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      // Single-use WS ticket exchange
      const ticketRes = await fetch(`${baseUrl}/api/ws/ticket`, {
        method: 'POST',
        headers: authHeaders,
      });
      const ticketJson = (await ticketRes.json()) as { success: boolean; ticket: string };
      expect(ticketRes.status).toBe(200);
      expect(ticketJson.ticket.startsWith('wst_')).toBe(true);
      expect(runtime.consumeWsTicket(ticketJson.ticket)?.email).toBe('desk-lead@atlas.local');
      expect(runtime.consumeWsTicket(ticketJson.ticket)).toBeNull();

      // Truthful runtime telemetry
      const telRes = await fetch(`${baseUrl}/api/system/telemetry`);
      const telJson = (await telRes.json()) as {
        telemetryMode: string;
        processMemoryRssMb: number;
        outbox: { pending: number; published: number; deadLetter: number };
      };
      expect(telRes.status).toBe(200);
      expect(telJson.telemetryMode).toBe('LOCAL_DURABLE_RUNTIME');
      expect(telJson.processMemoryRssMb).toBeGreaterThan(0);

      // Authorize & execute a paper order, then close via hardened 8-step close endpoint
      const orderRes = await fetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.25,
          price: 88640,
          executionMode: 'ASSISTED',
          idempotencyKey: 'idem-refactor-order-1',
        }),
      });
      const orderJson = (await orderRes.json()) as {
        success: boolean;
        authorizationId?: string;
      };
      expect(orderRes.status).toBe(200);
      expect(orderJson.success).toBe(true);
      expect(orderJson.authorizationId).toBeDefined();

      // Close open BTC/USD lot through the hardened position close endpoint
      const closeRes = await fetch(`${baseUrl}/api/paper/positions/BTC%2FUSD/close`, {
        method: 'POST',
        headers: authHeaders,
      });
      const closeJson = (await closeRes.json()) as {
        success: boolean;
        authorizationId?: string;
        orderId?: string;
      };
      expect(closeRes.status).toBe(200);
      expect(closeJson.success).toBe(true);
      expect(closeJson.authorizationId).toBeDefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Boot a second runtime instance against the exact same stateFilePath -> verify durable recovery
    const { app: app2 } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server2 = http.createServer(app2);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', () => resolve()));
    const address2 = server2.address() as { port: number };
    const baseUrl2 = `http://127.0.0.1:${address2.port}`;

    try {
      const loginRes = await fetch(`${baseUrl2}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'desk-lead@atlas.local',
          password: 'Atlas!StrongPassword99',
        }),
      });
      const loginJson = (await loginRes.json()) as { success: boolean; token: string };
      expect(loginRes.status).toBe(200);
      expect(loginJson.success).toBe(true);

      const authHistoryRes = await fetch(`${baseUrl2}/api/risk/authorizations`, {
        headers: { Authorization: `Bearer ${loginJson.token}` },
      });
      const authHistoryJson = (await authHistoryRes.json()) as {
        success: boolean;
        authorizations: unknown[];
        outboxEvents: unknown[];
        outboxStats: { pending: number };
      };
      expect(authHistoryRes.status).toBe(200);
      expect(authHistoryJson.authorizations.length).toBeGreaterThanOrEqual(2);
      expect(authHistoryJson.outboxEvents.length).toBeGreaterThanOrEqual(2);
    } finally {
      await new Promise<void>((resolve) => server2.close(() => resolve()));
    }
  });

  it('returns structured JSON 400 on malformed JSON bodies and catches asyncRoute rejections', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const { asyncRoute } = await import('./middleware/asyncHandler.ts');
    const { safeParseJson } = await import('../lib/apiClient.ts');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad-json',
      });
      expect(badJsonRes.status).toBe(400);
      expect(badJsonRes.headers.get('content-type')).toContain('application/json');
      const badJsonBody = (await badJsonRes.json()) as {
        success: boolean;
        error: string;
        reason: string;
      };
      expect(badJsonBody.success).toBe(false);
      expect(badJsonBody.error).toBe('INVALID_JSON_BODY');

      // Test safeParseJson handles non-JSON/HTML payloads cleanly without throwing
      const htmlResponse = new Response('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
      const parsedFallback = await safeParseJson(htmlResponse);
      expect(parsedFallback.success).toBe(false);
      expect(parsedFallback.error).toBe('NON_JSON_RESPONSE');
      expect(parsedFallback.reason).toContain('HTTP 502');

      // Test asyncRoute forwarding to next(err)
      let forwardedErr: unknown = null;
      const handler = asyncRoute(async () => {
        throw new Error('Async boom');
      });
      await handler({} as never, {} as never, (err?: unknown) => {
        forwardedErr = err;
      });
      expect(forwardedErr).toBeInstanceOf(Error);
      expect((forwardedErr as Error).message).toBe('Async boom');
      expect(runtime.metrics.http5xxCount).toBe(0);

      // Verify framing security headers permit AI Studio iframe embedding without X-Frame-Options: SAMEORIGIN
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('x-frame-options')).toBeNull();
      const csp = healthRes.headers.get('content-security-policy') ?? '';
      expect(csp).toContain(
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001"
      );
      expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
