import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-phase1-sec-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Phase 1 HTTP /api/v1 Envelopes, 3-State Kill-Switch FSM, Step-Up MFA & Unknown Order Halt', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wraps /api/v1/* responses in uniform { data, meta, error } envelopes and assigns orgId on registration', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthV1 = await fetch(`${baseUrl}/api/v1/health`);
      expect(healthV1.status).toBe(200);
      const body = (await healthV1.json()) as {
        data: { status: string; killSwitchState: string };
        meta: { requestId: string; asof: string; schemaVersion: string };
        error: null;
      };
      expect(body.data.status).toBe('ok');
      expect(body.data.killSwitchState).toBe('ARMED');
      expect(body.meta.schemaVersion).toBe('1.0');
      expect(body.meta.requestId.startsWith('req_')).toBe(true);
      expect(body.error).toBeNull();

      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'tenant-op@atlas.local',
          displayName: 'Tenant Operator',
          password: 'Atlas!StrongPassword99',
          orgId: 'org-kampala-desk',
        }),
      });
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as {
        data: { token: string; user: { orgId: string } };
        error: null;
      };
      expect(regJson.data.user.orgId).toBe('org-kampala-desk');
      expect(regJson.error).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces non-destructive 3-state Kill-Switch FSM with step-up TOTP MFA and preserves working orders', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Register Risk Officer / Owner operator and enroll TOTP MFA
      await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'risk-chief@atlas.local',
          displayName: 'Risk Chief',
          password: 'Atlas!StrongPassword99',
        }),
      });
      runtime.durableStore.authUsers['risk-chief@atlas.local'].role = 'OWNER';

      // Password login without completing MFA challenge yields session where mfaVerified=false
      const firstLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'risk-chief@atlas.local',
          password: 'Atlas!StrongPassword99',
        }),
      });
      const loginJson = (await firstLogin.json()) as { data: { token: string } };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginJson.data.token}`,
      };

      // Enroll TOTP MFA on this operator
      const mfaSetupRes = await fetch(`${baseUrl}/api/v1/auth/mfa/setup`, {
        method: 'POST',
        headers,
      });
      const { data: mfaSetupData } = (await mfaSetupRes.json()) as { data: { secret: string } };
      const secret = mfaSetupData.secret;
      const validCode = generateTotpCode(secret, nodeHmacSha1);
      await fetch(`${baseUrl}/api/v1/auth/mfa/verify-setup`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: validCode }),
      });

      // Seed a resting working limit order away from market
      const restingRes = await fetch(`${baseUrl}/api/v1/paper/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 0.25,
          price: 75000,
          executionMode: 'ASSISTED',
        }),
      });
      const restingJson = (await restingRes.json()) as { data: { success: boolean; orderId: string } };
      expect(restingJson.data.success).toBe(true);
      expect(runtime.paperTradingState.workingOrders.some((o) => o.id === restingJson.data.orderId)).toBe(true);

      // Issue an unconsumed ECDSA-signed Risk Grant
      const grantRes = await fetch(`${baseUrl}/api/v1/risk/authorize-candidate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ symbol: 'ETH/USD', side: 'BUY', quantity: 1, price: 3380 }),
      });
      const grantJson = (await grantRes.json()) as {
        data: {
          authorized: boolean;
          authorization: { authorizationId: string; signatureAlg: string };
        };
      };
      expect(grantJson.data.authorized).toBe(true);
      expect(grantJson.data.authorization.signatureAlg).toBe('ECDSA-P256-SHA256');
      const authId = grantJson.data.authorization.authorizationId;

      // 2. Trigger Kill Switch -> must preserve working orders AND revoke unused Risk Grant
      const tripRes = await fetch(`${baseUrl}/api/v1/risk/kill-switch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'TRIGGER', reason: 'Fault-injection drill' }),
      });
      const tripJson = (await tripRes.json()) as {
        data: {
          success: boolean;
          preservedWorkingOrderIds: string[];
          revokedAuthorizationIds: string[];
          killSwitchFsm: { state: string };
        };
      };
      expect(tripRes.status).toBe(200);
      expect(tripJson.data.killSwitchFsm.state).toBe('TRIGGERED');
      expect(tripJson.data.preservedWorkingOrderIds).toContain(restingJson.data.orderId);
      expect(tripJson.data.revokedAuthorizationIds).toContain(authId);
      expect(runtime.paperTradingState.workingOrders.some((o) => o.id === restingJson.data.orderId)).toBe(true);

      // 3. Direct RESET without BEGIN_RECOVERY is rejected (422 RECOVERY_REQUIRED_FIRST)
      const directReset = await fetch(`${baseUrl}/api/v1/risk/kill-switch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'RESET', totpCode: generateTotpCode(secret, nodeHmacSha1) }),
      });
      expect(directReset.status).toBe(422);
      const directJson = (await directReset.json()) as { error: { code: string } };
      expect(directJson.error.code).toBe('RECOVERY_REQUIRED_FIRST');

      // 4. BEGIN_RECOVERY moves to RECOVERY_REQUIRED
      const beginRes = await fetch(`${baseUrl}/api/v1/risk/kill-switch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'BEGIN_RECOVERY', reason: 'Reconcile audit' }),
      });
      const beginJson = (await beginRes.json()) as { data: { killSwitchFsm: { state: string } } };
      expect(beginRes.status).toBe(200);
      expect(beginJson.data.killSwitchFsm.state).toBe('RECOVERY_REQUIRED');

      // 5. RESET with wrong totpCode on step-up MFA is rejected (403 MFA_STEP_UP_REQUIRED)
      const badMfaReset = await fetch(`${baseUrl}/api/v1/risk/kill-switch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'RESET', totpCode: '000000' }),
      });
      expect(badMfaReset.status).toBe(403);
      const badMfaJson = (await badMfaReset.json()) as { error: { code: string } };
      expect(badMfaJson.error.code).toBe('MFA_STEP_UP_REQUIRED');

      // 6. RESET with valid TOTP transitions RECOVERY_REQUIRED -> ARMED
      const goodMfaReset = await fetch(`${baseUrl}/api/v1/risk/kill-switch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'RESET', totpCode: generateTotpCode(secret, nodeHmacSha1) }),
      });
      const goodJson = (await goodMfaReset.json()) as {
        data: { success: boolean; killSwitchFsm: { state: string } };
      };
      expect(goodMfaReset.status).toBe(200);
      expect(goodJson.data.success).toBe(true);
      expect(goodJson.data.killSwitchFsm.state).toBe('ARMED');

      // 7. Previously revoked Risk Grant cannot be used even after Kill Switch re-arms
      const useRevokedRes = await fetch(`${baseUrl}/api/v1/orders/submit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: 'ETH/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 1,
          price: 3380,
          authorizationId: authId,
        }),
      });
      expect(useRevokedRes.status).toBe(403);
      const useRevokedJson = (await useRevokedRes.json()) as { error: { code: string; message: string } };
      expect(useRevokedJson.error.code).toBe('AUTHORIZATION_INVALID');
      expect(useRevokedJson.error.message).toContain('REVOKED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('transitions timed-out external broker dispatch to UNKNOWN and halts blind retries on that symbol', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ALPACA_API_KEY = 'PKTEST_PAPER_KEY_12345';
    process.env.ALPACA_API_SECRET = 'PKTEST_PAPER_SECRET_12345';
    process.env.ALPACA_PAPER = 'true';

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const origFetch = globalThis.fetch;
    try {
      const regRes = await origFetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'exec-trader@atlas.local',
          displayName: 'Exec Trader',
          password: 'Atlas!StrongPassword99',
        }),
      });
      const { data: regData } = (await regRes.json()) as { data: { token: string } };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regData.token}`,
      };

      // Force provider connection check healthy, then timeout order POST
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith('https://paper-api.alpaca.markets/v2/account')) {
          return new Response(JSON.stringify({ status: 'ACTIVE', currency: 'USD', equity: '100000' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('https://paper-api.alpaca.markets/v2/orders')) {
          throw new Error('Request timeout waiting for Alpaca ack');
        }
        return origFetch(input, init);
      });

      await origFetch(`${baseUrl}/api/v1/brokers/validate-connections`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ providerId: 'ALPACA', forceFresh: true }),
      });

      const timeoutOrder = await origFetch(`${baseUrl}/api/v1/orders/submit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88640,
          executionMode: 'ASSISTED',
          brokerProviderId: 'ALPACA',
        }),
      });
      expect(timeoutOrder.status).toBe(504);
      const timeoutJson = (await timeoutOrder.json()) as { error: { code: string } };
      expect(timeoutJson.error.code).toBe('ORDER_STATE_UNKNOWN_HALTED');

      // Inspect FSM snapshot via /api/v1/risk/orders-fsm
      const fsmRes = await origFetch(`${baseUrl}/api/v1/risk/orders-fsm`, { headers });
      const fsmJson = (await fsmRes.json()) as {
        data: { ordersFsm: Array<{ symbol: string; state: string; haltNewOrdersForSymbol: boolean }> };
      };
      expect(
        fsmJson.data.ordersFsm.some((o) => o.symbol === 'BTC/USD' && o.state === 'UNKNOWN' && o.haltNewOrdersForSymbol)
      ).toBe(true);

      // Blind retry on BTC/USD is blocked with 423 SYMBOL_HALTED_UNKNOWN_ORDER
      const blindRetry = await origFetch(`${baseUrl}/api/v1/orders/submit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88640,
          executionMode: 'ASSISTED',
        }),
      });
      expect(blindRetry.status).toBe(423);
      const blindJson = (await blindRetry.json()) as { error: { code: string } };
      expect(blindJson.error.code).toBe('SYMBOL_HALTED_UNKNOWN_ORDER');
    } finally {
      delete process.env.ALPACA_API_KEY;
      delete process.env.ALPACA_API_SECRET;
      delete process.env.ALPACA_PAPER;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
