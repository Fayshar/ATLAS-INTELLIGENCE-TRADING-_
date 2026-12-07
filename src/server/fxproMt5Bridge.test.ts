import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '../domain/auditChain.ts';
import { canonicalJsonStringify } from '../domain/contracts.ts';
import { computeFxProBridgeSignature } from '../lib/fxproMt5BridgeService.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-fxpro-bridge-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildBridgeHeaders(
  secret: string,
  bridgeId: string,
  body: unknown,
  overrides?: { timestampSec?: string; nonce?: string; signature?: string }
) {
  const timestampSec = overrides?.timestampSec ?? String(Math.floor(Date.now() / 1000));
  const nonce = overrides?.nonce ?? crypto.randomBytes(12).toString('hex');
  const signature =
    overrides?.signature ??
    computeFxProBridgeSignature({
      secret,
      bridgeId,
      timestampSec,
      nonce,
      payloadCanonical: canonicalJsonStringify(body),
    });
  return {
    'Content-Type': 'application/json',
    'X-ATLAS-Bridge-Id': bridgeId,
    'X-ATLAS-Bridge-Timestamp': timestampSec,
    'X-ATLAS-Bridge-Nonce': nonce,
    'X-ATLAS-Bridge-Signature': signature,
  };
}

describe('FxPro MT5 Bridge Integration & All 16 Section 8 Failure-Injection Scenarios (Phase D2)', () => {
  const tempDirs: string[] = [];
  const origEnv: Record<string, string | undefined> = {};
  const SHARED_SECRET = 'fxpro-phase-d2-test-shared-secret-32chars!';
  const BRIDGE_ID = 'fxpro-mt5-win-bridge-1';

  beforeEach(() => {
    for (const k of [
      'FXPRO_MT5_ENABLED',
      'FXPRO_MT5_BRIDGE_ID',
      'FXPRO_MT5_SERVER',
      'FXPRO_MT5_ALLOWED_DEMO_SERVERS',
      'FXPRO_MT5_LOGIN',
      'FXPRO_MT5_BRIDGE_SHARED_SECRET',
      'FXPRO_MT5_MAX_QUOTE_AGE_MS',
    ]) {
      origEnv[k] = process.env[k];
    }
    origEnv.ATLAS_BOOTSTRAP_OWNER_EMAIL = process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    process.env.FXPRO_MT5_ENABLED = 'true';
    process.env.FXPRO_MT5_BRIDGE_ID = BRIDGE_ID;
    process.env.FXPRO_MT5_SERVER = 'FxPro-MT5';
    process.env.FXPRO_MT5_ALLOWED_DEMO_SERVERS = 'FxPro-MT5,FxPro-MT5 Demo,FxPro-Demo';
    process.env.FXPRO_MT5_LOGIN = '551029384';
    process.env.FXPRO_MT5_BRIDGE_SHARED_SECRET = SHARED_SECRET;
    process.env.FXPRO_MT5_MAX_QUOTE_AGE_MS = '5000';
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('verifies all 16 Section 8 scenarios: Demo auth, non-Demo/server/switch fail-closed, HMAC replay, data quality, execution 403 lock, redaction, and SHA-256 audit integrity', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Register operator for authenticated status & blocked execution checks
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Primary Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };
      const opHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const nowSec = Math.floor(Date.now() / 1000);

      // Scenario 5a: Bridge auth failure (bad signature)
      const badAuthBody = { status: 'HEARTBEAT_OK' };
      const badAuthRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/heartbeat`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, badAuthBody, {
          signature: '0'.repeat(64),
        }),
        body: JSON.stringify(badAuthBody),
      });
      expect(badAuthRes.status).toBe(401);
      const badAuthJson = (await badAuthRes.json()) as { code: string };
      expect(badAuthJson.code).toBe('FXPRO_BRIDGE_SIGNATURE_INVALID');

      // Scenario 5b: Expired timestamp rejected
      const expiredRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/heartbeat`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, badAuthBody, {
          timestampSec: String(nowSec - 300),
        }),
        body: JSON.stringify(badAuthBody),
      });
      expect(expiredRes.status).toBe(401);

      // Scenario 4 & 11: Missing terminal + bounded backoff heartbeat
      const missingTermBody = {
        status: 'TERMINAL_MISSING',
        reconnectAttempts: 1,
        errorCode: 'TERMINAL_MISSING',
        errorMessage: 'MT5 terminal not found; password=leak-should-redact',
      };
      const missingHeaders = buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, missingTermBody);
      const missingRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/heartbeat`, {
        method: 'POST',
        headers: missingHeaders,
        body: JSON.stringify(missingTermBody),
      });
      expect(missingRes.status).toBe(200);
      const missingJson = (await missingRes.json()) as {
        snapshot: { connectionState: string; lastErrorMessage: string; nextReconnectDelayMs: number };
      };
      expect(missingJson.snapshot.connectionState).toBe('TERMINAL_MISSING');
      expect(missingJson.snapshot.lastErrorMessage).not.toContain('leak-should-redact');
      expect(missingJson.snapshot.nextReconnectDelayMs).toBeGreaterThanOrEqual(1500);

      // Scenario 5c: Nonce replay attack blocked
      const replayRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/heartbeat`, {
        method: 'POST',
        headers: missingHeaders,
        body: JSON.stringify(missingTermBody),
      });
      expect(replayRes.status).toBe(403);
      expect(((await replayRes.json()) as { code: string }).code).toBe('FXPRO_BRIDGE_NONCE_REPLAY');

      // Scenario 6: Disconnected terminal heartbeat
      const discBody = { status: 'DISCONNECTED', reconnectAttempts: 2 };
      const discRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/heartbeat`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, discBody),
        body: JSON.stringify(discBody),
      });
      expect(discRes.status).toBe(200);
      expect(
        ((await discRes.json()) as { snapshot: { connectionState: string } }).snapshot.connectionState
      ).toBe('DISCONNECTED');

      // Scenario 14: Password field smuggled in telemetry is rejected & never stored
      const pwSmuggle = {
        password: 'SuperSecretPassword123',
        identity: {
          login: 551029384,
          server: 'FxPro-MT5',
          tradeModeRaw: 'DEMO',
          terminalConnected: true,
        },
      };
      const pwRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/telemetry`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, pwSmuggle),
        body: JSON.stringify(pwSmuggle),
      });
      expect(pwRes.status).toBe(403);
      expect(((await pwRes.json()) as { code: string }).code).toBe('SECURITY_FORBIDDEN_PASSWORD_FIELD');

      // Scenario 2: REAL / non-Demo account rejected
      const realPayload = {
        identity: {
          login: 551029384,
          server: 'FxPro-MT5',
          tradeModeRaw: 'REAL',
          terminalConnected: true,
        },
      };
      const realRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/telemetry`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, realPayload),
        body: JSON.stringify(realPayload),
      });
      expect(realRes.status).toBe(403);
      expect(((await realRes.json()) as { code: string }).code).toBe('NON_DEMO_ACCOUNT_REJECTED');

      // Scenario 3: Incorrect server rejected
      const wrongSrvPayload = {
        identity: {
          login: 551029384,
          server: 'FxPro-Live02',
          tradeModeRaw: 'DEMO',
          terminalConnected: true,
        },
      };
      const wrongSrvRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/telemetry`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, wrongSrvPayload),
        body: JSON.stringify(wrongSrvPayload),
      });
      expect(wrongSrvRes.status).toBe(403);
      expect(((await wrongSrvRes.json()) as { code: string }).code).toBe('SERVER_MISMATCH_REJECTED');

      // Scenario 1, 7, 8, 9, 10, 16: Valid Demo telemetry + stale quote + invalid quote + invalid candle + dup ticks + UTC/spread normalization
      const validTelemetry = {
        bridgeId: BRIDGE_ID,
        identity: {
          login: 551029384,
          server: 'FxPro-MT5',
          company: 'FxPro',
          tradeModeRaw: 'DEMO',
          currency: 'USD',
          leverage: 100,
          terminalConnected: true,
        },
        account: {
          balance: 10000.0,
          equity: 10042.5,
          margin: 250.0,
          freeMargin: 9792.5,
          profit: 42.5,
          currency: 'USD',
          leverage: 100,
        },
        quotes: [
          {
            symbol: 'EURUSD',
            bid: 1.0842,
            ask: 1.08435,
            digits: 5,
            point: 0.00001,
            timestamp: nowSec,
          },
          {
            symbol: 'XAUUSD',
            bid: 2650.0,
            ask: 2650.4,
            digits: 2,
            point: 0.01,
            timestamp: nowSec - 30, // Stale (> 5s)
          },
          {
            symbol: 'INVALID_SYM',
            bid: 0,
            ask: -1,
            timestamp: nowSec,
          },
        ],
        candlesBySymbol: {
          EURUSD: {
            timeframe: 'M15',
            bars: [
              { time: nowSec - 900, open: 1.08, high: 1.085, low: 1.079, close: 1.082, tickVolume: 50 },
              { time: nowSec, open: 1.082, high: 1.08, low: 1.079, close: 1.084 }, // invalid OHLC
            ],
          },
        },
        ticks: [
          { tickId: 'FX-1', symbol: 'EURUSD', time: nowSec, bid: 1.0842, ask: 1.08435 },
          { tickId: 'FX-1', symbol: 'EURUSD', time: nowSec, bid: 1.0842, ask: 1.08435 }, // duplicate
        ],
        openPositions: [
          {
            ticket: '771001',
            symbol: 'EURUSD',
            side: 'BUY',
            volume: 0.1,
            priceOpen: 1.083,
            priceCurrent: 1.0842,
            profit: 12.0,
          },
        ],
      };

      const okRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/telemetry`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, validTelemetry),
        body: JSON.stringify(validTelemetry),
      });
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as {
        success: boolean;
        readOnly: boolean;
        executionEnabled: boolean;
        snapshot: {
          accountMode: string;
          connectionState: string;
          loginMasked: string;
          staleQuotesCount: number;
          duplicateTicksDroppedCount: number;
          invalidPayloadsRejectedCount: number;
          quotes: Record<string, { spreadPoints: number; stale: boolean; timestampUtc: string }>;
        };
      };
      expect(okJson.success).toBe(true);
      expect(okJson.readOnly).toBe(true);
      expect(okJson.executionEnabled).toBe(false);
      expect(okJson.snapshot.accountMode).toBe('DEMO');
      expect(okJson.snapshot.connectionState).toBe('CONNECTED_DEMO_VERIFIED');
      expect(okJson.snapshot.loginMasked).toBe('******384');
      expect(okJson.snapshot.staleQuotesCount).toBeGreaterThanOrEqual(1);
      expect(okJson.snapshot.duplicateTicksDroppedCount).toBe(1);
      expect(okJson.snapshot.invalidPayloadsRejectedCount).toBeGreaterThanOrEqual(2);
      expect(okJson.snapshot.quotes.EURUSD.spreadPoints).toBe(15);
      expect(okJson.snapshot.quotes.EURUSD.timestampUtc.endsWith('Z')).toBe(true);
      expect(okJson.snapshot.quotes.XAUUSD.stale).toBe(true);

      // Read-only operator endpoints
      const statusRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/status`, { headers: opHeaders });
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        readOnly: boolean;
        config: { passwordStoredInAtlas: boolean };
      };
      expect(statusJson.readOnly).toBe(true);
      expect(statusJson.config.passwordStoredInAtlas).toBe(false);

      const mktRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/market-data`, { headers: opHeaders });
      expect(mktRes.status).toBe(200);
      const reconRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/reconciliation`, { headers: opHeaders });
      expect(reconRes.status).toBe(200);

      // Scenario 12: Unexpected mid-session account switch fails closed
      delete process.env.FXPRO_MT5_LOGIN;
      const switchPayload = {
        identity: {
          login: 888999000,
          server: 'FxPro-MT5',
          tradeModeRaw: 'DEMO',
          terminalConnected: true,
        },
      };
      const switchRes = await fetch(`${baseUrl}/api/brokers/fxpro-mt5/bridge/telemetry`, {
        method: 'POST',
        headers: buildBridgeHeaders(SHARED_SECRET, BRIDGE_ID, switchPayload),
        body: JSON.stringify(switchPayload),
      });
      expect(switchRes.status).toBe(403);
      expect(((await switchRes.json()) as { code: string }).code).toBe('UNEXPECTED_ACCOUNT_SWITCH');

      // Scenario 13: All execution / modification / cancel / close / switch routes return 403 FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN
      for (const blockedPath of [
        '/api/brokers/fxpro-mt5/execute',
        '/api/brokers/fxpro-mt5/orders',
        '/api/brokers/fxpro-mt5/orders/ORD-1/cancel',
        '/api/brokers/fxpro-mt5/positions/EURUSD/close',
        '/api/brokers/fxpro-mt5/account/switch',
      ]) {
        const blkRes = await fetch(`${baseUrl}${blockedPath}`, {
          method: 'POST',
          headers: opHeaders,
          body: JSON.stringify({ symbol: 'EURUSD', volume: 0.1 }),
        });
        expect(blkRes.status).toBe(403);
        const blkJson = (await blkRes.json()) as { code: string; readOnly: boolean; executionEnabled: boolean };
        expect(blkJson.code).toBe('FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN');
        expect(blkJson.readOnly).toBe(true);
        expect(blkJson.executionEnabled).toBe(false);
      }

      // Scenario 15: Verify SHA-256 audit log chain integrity after all events & blocks
      const chainReport = verifyAuditChain(runtime.auditLedger);
      expect(chainReport.valid).toBe(true);
      expect(chainReport.checkedCount).toBeGreaterThanOrEqual(5);

      const ledgerRes = await fetch(`${baseUrl}/api/audit/ledger`, { headers: opHeaders });
      expect(ledgerRes.status).toBe(200);
      const ledgerJson = (await ledgerRes.json()) as { chainValid: boolean; verifiedCount: number };
      expect(ledgerJson.chainValid).toBe(true);
      expect(ledgerJson.verifiedCount).toBeGreaterThanOrEqual(5);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
