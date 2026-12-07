import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { generateTotpCode } from '../domain/authSecurity.ts';
import {
  decryptWithEnvelope,
  encryptWithEnvelope,
  sealOfflineRecoveryBundle,
} from '../lib/cryptoEnvelope.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';
import { attachMarketWebSocketServer } from './websocket/marketStreamServer.ts';
import { flushOutboxPending } from './workers/outboxRelayWorker.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-backend-audit-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Backend Structure Audit Regression Suite', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_PAPER_MASTER_KEK_HEX;
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes PATCH/DELETE in CORS preflight, sets no-store cache headers on sensitive routes, and guards NaN in runtime/crypto', async () => {
    process.env.ATLAS_PAPER_MASTER_KEK_HEX = '11'.repeat(32);
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      // CORS preflight allows PATCH & DELETE + x-step-up-verified header
      const preflight = await fetch(`${baseUrl}/api/aaci/preferences`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:3000' },
      });
      expect(preflight.status).toBe(204);
      const allowMethods = preflight.headers.get('access-control-allow-methods') ?? '';
      expect(allowMethods).toContain('PATCH');
      expect(allowMethods).toContain('DELETE');

      // Cache-Control no-store on sensitive endpoints
      for (const p of ['/api/aaci/overview', '/api/mas/overview', '/api/ura/ledger', '/api/paper/portfolio', '/api/audit/logs']) {
        const res = await fetch(`${baseUrl}${p}`);
        expect(res.headers.get('cache-control')).toContain('no-store');
      }

      // Runtime NaN guard on setResearchTrialsCount
      const beforeTrials = runtime.getResearchTrialsCount();
      runtime.setResearchTrialsCount(Number.NaN);
      expect(runtime.getResearchTrialsCount()).toBe(beforeTrials);

      // Crypto envelope malformed aadDigest throws ENVELOPE_AAD_MISMATCH (no RangeError)
      const aad = {
        orgId: 'ORG-TEST',
        providerId: 'IBKR',
        keyVersion: 'v1',
        scope: 'PAPER_RESEARCH' as const,
      };
      const sealed = encryptWithEnvelope('secret-payload', aad);
      expect(() =>
        decryptWithEnvelope({ ...sealed, aadDigest: 'not-valid-hex!' }, aad)
      ).toThrowError(/ENVELOPE_AAD_MISMATCH/);

      // sealOfflineRecoveryBundle handles NaN totalSharesN cleanly
      const bundle = sealOfflineRecoveryBundle({
        secretPayload: 'RECOVERY',
        orgId: 'ORG-TEST',
        totalSharesN: Number.NaN,
      });
      expect(bundle.totalSharesN).toBe(3);
      expect(bundle.sharesHex).toHaveLength(3);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('serializes concurrent outbox flushes via mutex and handles WS seq=0 and socket errors cleanly', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    const wss = attachMarketWebSocketServer(server, runtime);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;

    try {
      // Outbox concurrency mutex check
      runtime.recordEventAndOutbox('ORDER_SUBMITTED', 'ORDER', 'ORD-MUTEX-1', { symbol: 'BTC/USD' });
      let dispatchCount = 0;
      const slowDispatch = async () => {
        dispatchCount += 1;
        await new Promise((r) => setTimeout(r, 35));
      };
      const [first, concurrent] = await Promise.all([
        flushOutboxPending(runtime, slowDispatch),
        flushOutboxPending(runtime, slowDispatch),
      ]);
      expect(first.publishedCount).toBeGreaterThanOrEqual(1);
      expect(concurrent.processedCount).toBe(0);
      expect(dispatchCount).toBe(first.publishedCount);

      // WebSocket seq=0 accepted and error cleanup handled cleanly
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/market-stream`);
      const messages: Array<Record<string, unknown>> = [];
      await new Promise<void>((resolve, reject) => {
        ws.on('error', reject);
        ws.on('message', (data) => {
          const parsed = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
          messages.push(parsed);
          if (parsed.type === 'MARKET_SNAPSHOT') {
            ws.send(JSON.stringify({ type: 'SUBSCRIBE_STREAM', seq: 0, symbol: 'ETH/USD', timeframe: '1H' }));
          } else if (parsed.type === 'STREAM_SUBSCRIBED') {
            resolve();
          }
        });
      });
      const subMsg = messages.find((m) => m.type === 'STREAM_SUBSCRIBED') as
        | { subscription?: { symbol?: string } }
        | undefined;
      expect(subMsg?.subscription?.symbol).toBe('ETH/USD');
      ws.close();
      await new Promise((r) => setTimeout(r, 25));
    } finally {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('validates NaN/URI inputs, tracks close-order FSM records, and blocks MAS MFA header spoofing when TOTP is enrolled', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    try {
      // Register bootstrap Owner & enroll TOTP MFA
      const ownerReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'Audit Owner',
        }),
      });
      const ownerRegJson = (await ownerReg.json()) as { token: string };
      const setupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerRegJson.token}` },
      });
      const { secret } = (await setupRes.json()) as { secret: string };
      await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerRegJson.token}` },
        body: JSON.stringify({ code: generateTotpCode(secret, nodeHmacSha1) }),
      });

      // Login as Trader and test input validation + close FSM
      const traderReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'audit-trader@atlas.local',
          password: 'Trader!StrongPassword99',
          displayName: 'Audit Trader',
          role: 'TRADER',
        }),
      });
      const traderJson = (await traderReg.json()) as { token: string };
      const traderHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderJson.token}`,
      };

      // 1. /api/market/ingest rejects non-finite or <= 0 rawPrice
      const badIngest = await fetch(`${baseUrl}/api/market/ingest`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({ feedId: 'BINANCE_INST', venueSymbol: 'BTCUSDT', rawPrice: 'NaN' }),
      });
      expect(badIngest.status).toBe(400);

      // 2. Malformed %ZZ (Express 400) & %25ZZ (route decodeURIComponent 400 INVALID_SYMBOL)
      const rawBadUriClose = await fetch(`${baseUrl}/api/paper/positions/%ZZ/close`, {
        method: 'POST',
        headers: traderHeaders,
      });
      expect(rawBadUriClose.status).toBe(400);

      const doubleEncodedBadClose = await fetch(`${baseUrl}/api/paper/positions/%25ZZ/close`, {
        method: 'POST',
        headers: traderHeaders,
      });
      expect(doubleEncodedBadClose.status).toBe(400);
      const badUriJson = (await doubleEncodedBadClose.json()) as { error: string };
      expect(badUriJson.error).toBe('INVALID_SYMBOL');

      // 3. Open and close a paper position -> close order creates FILLED Order FSM entry
      const openOrder = await fetch(`${baseUrl}/api/orders/submit`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.05,
          price: 88640,
          executionMode: 'ASSISTED',
        }),
      });
      expect(openOrder.status).toBe(200);

      const closeRes = await fetch(`${baseUrl}/api/paper/positions/${encodeURIComponent('BTC/USD')}/close`, {
        method: 'POST',
        headers: traderHeaders,
      });
      expect(closeRes.status).toBe(200);
      const closeFsm = runtime.getOrderFsmRecords().find((r) => r.orderId.startsWith('ORD-FLT-'));
      expect(closeFsm).toBeDefined();
      expect(closeFsm?.state).toBe('FILLED');

      // 3b. Payload-bound idempotency: same payload replays 200; altered payload with same key returns 409
      const idemKey = 'idem-audit-payload-bound-1';
      const idemFirst = await fetch(`${baseUrl}/api/orders/submit`, {
        method: 'POST',
        headers: { ...traderHeaders, 'idempotency-key': idemKey },
        body: JSON.stringify({
          symbol: 'ETH/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 0.1,
          price: 2500,
          executionMode: 'ASSISTED',
        }),
      });
      expect(idemFirst.status).toBe(200);

      const idemReplay = await fetch(`${baseUrl}/api/orders/submit`, {
        method: 'POST',
        headers: { ...traderHeaders, 'idempotency-key': idemKey },
        body: JSON.stringify({
          symbol: 'ETH/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 0.1,
          price: 2500,
          executionMode: 'ASSISTED',
        }),
      });
      expect(idemReplay.status).toBe(200);
      const idemReplayJson = (await idemReplay.json()) as { idempotentReplay?: boolean };
      expect(idemReplayJson.idempotentReplay).toBe(true);

      const idemConflict = await fetch(`${baseUrl}/api/orders/submit`, {
        method: 'POST',
        headers: { ...traderHeaders, 'idempotency-key': idemKey },
        body: JSON.stringify({
          symbol: 'ETH/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 0.5,
          price: 2500,
          executionMode: 'ASSISTED',
        }),
      });
      expect(idemConflict.status).toBe(409);
      const idemConflictJson = (await idemConflict.json()) as { code: string };
      expect(idemConflictJson.code).toBe('IDEMPOTENCY_KEY_PAYLOAD_MISMATCH');

      // 4. NaN resilience across /api/intel/validate, /api/mcc/events, and /api/mcc/commands
      const valRes = await fetch(`${baseUrl}/api/intel/validate`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({ numTrials: 'NaN', allowSyntheticFixture: true }),
      });
      expect(valRes.status).toBe(200);
      const valJson = (await valRes.json()) as {
        report: { deflatedSharpe: number; tStatistic: number };
      };
      expect(Number.isFinite(valJson.report.deflatedSharpe)).toBe(true);
      expect(Number.isFinite(valJson.report.tStatistic)).toBe(true);

      // Re-login owner with partial session or enroll-aware token: test MAS header spoofing blocked when MFA enrolled
      // Issue a fresh non-MFA-verified session token manually isn't needed—password login stops at MFA challenge,
      // and even with a token where mfaVerified=false or wrong totpCode, MAS must reject spoofed header/body!
      const ownerReLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
        }),
      });
      const challengeJson = (await ownerReLogin.json()) as { mfaRequired: boolean; challengeToken: string };
      expect(challengeJson.mfaRequired).toBe(true);
      const mfaComplete = await fetch(`${baseUrl}/api/auth/mfa/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challengeJson.challengeToken,
          code: generateTotpCode(secret, nodeHmacSha1),
        }),
      });
      const mfaSession = (await mfaComplete.json()) as { token: string };
      const ownerMfaHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mfaSession.token}`,
      };

      // Supplying wrong totpCode with spoofed header MUST be rejected (not bypassed by header/body boolean)
      const spoofedAutonomy = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: { ...ownerMfaHeaders, 'x-step-up-verified': 'true' },
        body: JSON.stringify({
          targetLevel: 'L2_GUARDED_PAPER_AUTO',
          stepUpVerified: true,
          totpCode: '000000',
        }),
      });
      expect(spoofedAutonomy.status).toBe(403);
      const spoofedJson = (await spoofedAutonomy.json()) as { error: string };
      expect(spoofedJson.error).toBe('MFA_STEP_UP_REQUIRED');

      // Supplying valid totpCode succeeds
      const validAutonomy = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          targetLevel: 'L2_GUARDED_PAPER_AUTO',
          totpCode: generateTotpCode(secret, nodeHmacSha1),
        }),
      });
      expect(validAutonomy.status).toBe(200);

      // MCC events NaN limit + StepReplay NaN steps + invalid macro date filtering
      const eventsRes = await fetch(`${baseUrl}/api/mcc/events?limit=NaN`, {
        headers: ownerMfaHeaders,
      });
      expect(eventsRes.status).toBe(200);

      const stepRes = await fetch(`${baseUrl}/api/mcc/commands`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          commandType: 'StepReplay',
          idempotencyKey: 'audit-step-nan-1',
          payload: { steps: 'NaN' },
        }),
      });
      expect(stepRes.status).toBe(200);
      const stepJson = (await stepRes.json()) as { command: { result?: { replaySession?: { cursorIndex: number } } } };
      expect(stepJson.command.result?.replaySession?.cursorIndex).toBe(1);

      const macroRes = await fetch(`${baseUrl}/api/mcc/commands`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          commandType: 'ProposeMacroPolicyUpdate',
          idempotencyKey: 'audit-macro-bad-date-1',
          payload: {
            events: [
              { title: 'Invalid Date Event', scheduledAtUtc: 'not-a-date', blackoutMinutesBefore: 'NaN' },
              { title: 'Valid FOMC', scheduledAtUtc: '2026-12-16T19:00:00Z', blackoutMinutesBefore: 'NaN' },
            ],
          },
        }),
      });
      expect(macroRes.status).toBe(200);
      expect(runtime.configuredMacroEvents).toHaveLength(1);
      expect(runtime.configuredMacroEvents[0].title).toBe('Valid FOMC');
      expect(runtime.configuredMacroEvents[0].blackoutMinutesBefore).toBe(15);

      // Spec 11 SMS overview reflects real unverified zero-fill state instead of hardcoded 1.32/56%/42
      const smsRes = await fetch(`${baseUrl}/api/sms/overview?refresh=1`, {
        headers: ownerMfaHeaders,
      });
      expect(smsRes.status).toBe(200);
      const smsJson = (await smsRes.json()) as {
        reports: Array<{
          healthStatus: string;
          psi: number | null;
          psiState: string;
          recommendation: string;
        }>;
      };
      expect(smsJson.reports.length).toBeGreaterThan(0);
      expect(smsJson.reports.every((r) => r.psi === null && r.healthStatus !== 'HEALTHY_VERIFIED' && r.recommendation !== 'CONTINUE')).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
