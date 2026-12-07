import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { brokerConfigManager } from '../lib/brokerConfigUtility.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import type { Candle } from '../types/atlas.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-l0l1-sec-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildTrendingCandles(startPrice: number, count: number): Candle[] {
  const candles: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const open = Number(price.toFixed(2));
    const pct = i >= count - 3 ? 0.0026 + (i - (count - 3)) * 0.0007 : i % 3 === 1 ? -0.0014 : 0.0028;
    const close = Number((open * (1 + pct)).toFixed(2));
    const high = Number((Math.max(open, close) + startPrice * 0.0052).toFixed(2));
    const low = Number((Math.min(open, close) - startPrice * 0.0046).toFixed(2));
    candles.push({
      time: `Bar-${i}`,
      open,
      high,
      low,
      close,
      volume: 1500 + i * 20,
    });
    price = close;
  }
  return candles;
}

describe('ATLAS L0/L1 Co-Pilot Overrides, Broker Status Endpoints & HttpOnly Cookie CSRF Guards', () => {
  const tempDirs: string[] = [];
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ALPACA_API_KEY;
    delete process.env.ALPACA_API_SECRET;
    delete process.env.ALPACA_PAPER;
    brokerConfigManager.clearCache();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces HttpOnly cookie sessions + CSRF validation while completing L0 -> L1 -> override sign-off -> L2 & broker adapter routes', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ALPACA_API_KEY = 'alp-test-key';
    process.env.ALPACA_API_SECRET = 'alp-test-sec';
    process.env.ALPACA_PAPER = 'true';
    brokerConfigManager.clearCache();

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const trendCandles = buildTrendingCandles(64000, 140);
    const lastClose = trendCandles[trendCandles.length - 1].close;
    const btcAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD');
    if (btcAsset) {
      btcAsset.price = lastClose;
      btcAsset.spreadBps = 0.6;
      btcAsset.lastExternalSyncIso = new Date().toISOString();
    }
    runtime.marketInfraState.candlesCache.set('BTC/USD::15M', trendCandles);
    runtime.marketInfraState.candlesCache.set('BTC/USD::1H', trendCandles);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Register OWNER and capture HttpOnly atlas_session cookie
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Primary Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const setCookieRaw = regRes.headers.get('set-cookie') ?? '';
      expect(setCookieRaw).toContain('atlas_session=');
      expect(setCookieRaw).toContain('HttpOnly');
      const sessionCookiePair = setCookieRaw.split(';')[0];

      // 2. Cookie session works for GET /api/auth/me without Bearer header
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: sessionCookiePair },
      });
      expect(meRes.status).toBe(200);
      const meJson = (await meRes.json()) as { success: boolean; principal: { role: string } };
      expect(meJson.success).toBe(true);
      expect(meJson.principal.role).toBe('OWNER');

      // 3a. Untrusted Origin on mutation is rejected with 403 UNTRUSTED_ORIGIN
      const untrustedOriginPost = await fetch(`${baseUrl}/api/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookiePair,
          Origin: 'https://evil-cross-site.example',
        },
        body: JSON.stringify({}),
      });
      expect(untrustedOriginPost.status).toBe(403);
      const untrustedJson = (await untrustedOriginPost.json()) as { error?: string };
      expect(untrustedJson.error).toBe('UNTRUSTED_ORIGIN');

      // 3b. Cross-site cookie mutation WITHOUT X-Requested-With is rejected with 403 CSRF_VALIDATION_FAILED
      const forgedPost = await fetch(`${baseUrl}/api/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookiePair,
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify({}),
      });
      expect(forgedPost.status).toBe(403);
      const forgedJson = (await forgedPost.json()) as { error?: string };
      expect(forgedJson.error).toBe('CSRF_VALIDATION_FAILED');

      // 4. Enroll MFA & verify setup using cookie + custom X-Requested-With header (no Bearer token!)
      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: {
          Cookie: sessionCookiePair,
          'X-Requested-With': 'ATLAS-SPA',
        },
      });
      expect(mfaSetupRes.status).toBe(200);
      const { secret: ownerSecret } = (await mfaSetupRes.json()) as { secret: string };

      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookiePair,
          'X-Requested-With': 'ATLAS-SPA',
        },
        body: JSON.stringify({ code: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const refreshedCookiePair = (mfaVerifyRes.headers.get('set-cookie') ?? setCookieRaw).split(';')[0];

      const spaHeaders = {
        'Content-Type': 'application/json',
        Cookie: refreshedCookiePair,
        'X-Requested-With': 'ATLAS-SPA',
      };

      // 5. Complete L0 -> L1 Progression cleanly
      const progL1Res = await fetch(`${baseUrl}/api/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: spaHeaders,
        body: JSON.stringify({
          allowSoloOwnerPaperProgression: true,
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(progL1Res.status).toBe(200);
      const progL1Json = (await progL1Res.json()) as {
        success: boolean;
        overview: { autonomyLevel: string; activeTradingMode: string };
      };
      expect(progL1Json.success).toBe(true);
      expect(progL1Json.overview.autonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(progL1Json.overview.activeTradingMode).toBe('ASSISTED');

      // 6. Scan L1 Co-Pilot proposals
      const scanRes = await fetch(`${baseUrl}/api/cloud/autonomy/copilot-proposals/scan`, {
        method: 'POST',
        headers: spaHeaders,
        body: JSON.stringify({ targetSymbol: 'BTC/USD' }),
      });
      expect(scanRes.status).toBe(200);
      const scanJson = (await scanRes.json()) as {
        stagedProposals: Array<{
          proposalId: string;
          side: 'BUY' | 'SELL';
          proposedEntryPrice: number;
          stopPrice: number;
          takeProfitPrice: number;
          quantity: number;
        }>;
      };
      expect(scanJson.stagedProposals.length).toBeGreaterThan(0);
      const prop = scanJson.stagedProposals[0];

      // 7. Reject invalid operator limitPrice/stopPrice bounds (BUY with stop >= limitPrice)
      const badOverrideRes = await fetch(
        `${baseUrl}/api/cloud/autonomy/copilot-proposals/${encodeURIComponent(prop.proposalId)}/decide`,
        {
          method: 'POST',
          headers: spaHeaders,
          body: JSON.stringify({
            action: 'APPROVE',
            entryType: 'LIMIT',
            limitPrice: prop.side === 'BUY' ? prop.stopPrice - 5 : prop.stopPrice + 5,
          }),
        }
      );
      expect(badOverrideRes.status).toBe(400);

      // 8. Approve with valid limitPrice override (slightly below mark for BUY or above mark for SELL)
      const overrideLimit =
        prop.side === 'BUY'
          ? Number((prop.proposedEntryPrice * 0.9995).toFixed(2))
          : Number((prop.proposedEntryPrice * 1.0005).toFixed(2));
      const approveRes = await fetch(
        `${baseUrl}/api/cloud/autonomy/copilot-proposals/${encodeURIComponent(prop.proposalId)}/decide`,
        {
          method: 'POST',
          headers: spaHeaders,
          body: JSON.stringify({
            action: 'APPROVE',
            entryType: 'LIMIT',
            limitPrice: overrideLimit,
            note: 'Tightened limit entry via operator override',
          }),
        }
      );
      expect(approveRes.status).toBe(200);
      const approveJson = (await approveRes.json()) as {
        success: boolean;
        proposal: { proposedEntryPrice: number; status: string };
      };
      expect(approveJson.success).toBe(true);
      expect(approveJson.proposal.status).toBe('APPROVED_EXECUTED');
      expect(approveJson.proposal.proposedEntryPrice).toBe(overrideLimit);

      // 9. Graduate L1 -> L2 with L3+ still strictly locked
      const progL2Res = await fetch(`${baseUrl}/api/cloud/autonomy/progress-l2`, {
        method: 'POST',
        headers: spaHeaders,
        body: JSON.stringify({
          allowSoloOwnerPaperProgression: true,
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(progL2Res.status).toBe(200);
      const progL2Json = (await progL2Res.json()) as {
        overview: { autonomyLevel: string; liveTradingEnabled: boolean };
      };
      expect(progL2Json.overview.autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
      expect(progL2Json.overview.liveTradingEnabled).toBe(false);

      // 10. Test unified adapter authenticate, poll status, and batch reconcile HTTP routes (mocked upstream broker)
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('paper-api.alpaca.markets/v2/account')) {
          return new Response(
            JSON.stringify({ id: 'ACCT-PAPER', status: 'ACTIVE', equity: '100000' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('paper-api.alpaca.markets/v2/orders/EXT-ALP-77')) {
          return new Response(
            JSON.stringify({
              id: 'EXT-ALP-77',
              symbol: 'AAPL',
              status: 'partially_filled',
              qty: '10',
              filled_qty: '4',
              filled_avg_price: '214.25',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return originalFetch(input, init);
      }) as typeof fetch;

      const authBrokerRes = await originalFetch(`${baseUrl}/api/brokers/approved-config/ALPACA/authenticate`, {
        method: 'POST',
        headers: spaHeaders,
        body: JSON.stringify({ forceFresh: true }),
      });
      expect(authBrokerRes.status).toBe(200);
      const authBrokerJson = (await authBrokerRes.json()) as {
        auth: { authenticated: boolean; authStrategy: string };
      };
      expect(authBrokerJson.auth.authenticated).toBe(true);
      expect(authBrokerJson.auth.authStrategy).toBe('KEYPAIR_HEADERS');

      const pollRes = await fetch(
        `${baseUrl}/api/brokers/approved-config/ALPACA/orders/EXT-ALP-77/status`,
        { headers: { Cookie: refreshedCookiePair } }
      );
      expect(pollRes.status).toBe(200);
      const pollJson = (await pollRes.json()) as {
        poll: { fsmState: string; cumulativeFilledQty: number };
      };
      expect(pollJson.poll.fsmState).toBe('PARTIALLY_FILLED');
      expect(pollJson.poll.cumulativeFilledQty).toBe(4);

      const reconcileRes = await fetch(
        `${baseUrl}/api/brokers/approved-config/ALPACA/reconcile-orders`,
        {
          method: 'POST',
          headers: spaHeaders,
          body: JSON.stringify({ orders: [{ externalOrderId: 'EXT-ALP-77', atlasSymbol: 'AAPL' }] }),
        }
      );
      expect(reconcileRes.status).toBe(200);
      const reconcileJson = (await reconcileRes.json()) as {
        reconciliation: { polledCount: number; polls: Array<{ fsmState: string }> };
      };
      expect(reconcileJson.reconciliation.polledCount).toBe(1);
      expect(reconcileJson.reconciliation.polls[0].fsmState).toBe('PARTIALLY_FILLED');

      // 11. Logout clears the HttpOnly cookie
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: spaHeaders,
      });
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.headers.get('set-cookie') ?? '').toContain('Max-Age=0');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
