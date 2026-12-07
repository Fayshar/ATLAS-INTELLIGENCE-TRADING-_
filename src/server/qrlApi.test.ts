import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { hashPassword, signAtlasJwt } from '../lib/serverAuth.ts';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-qrl-api-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function startTestServer(app: ReturnType<typeof createAtlasApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function mintToken(
  runtime: ReturnType<typeof createAtlasApp>['runtime'],
  role: OperatorRole,
  email: string
): string {
  const uid = `usr-${role.toLowerCase()}`;
  const nowSec = Math.floor(Date.now() / 1000);
  runtime.authAccessors.setUser({
    uid,
    orgId: 'atlas-test-org',
    email,
    displayName: ROLE_DISPLAY_LABELS[role],
    role,
    passwordHash: hashPassword('TestPass123!@#'),
    emailVerified: true,
    mfaEnabled: false,
    mfaSecret: null,
    mfaPendingSecret: null,
    mfaBackupCodeHashes: [],
    createdAtIso: new Date().toISOString(),
    lastLoginIso: new Date().toISOString(),
  });

  return signAtlasJwt(
    {
      kind: 'session',
      sub: uid,
      orgId: 'atlas-test-org',
      email,
      displayName: ROLE_DISPLAY_LABELS[role],
      role,
      emailVerified: true,
      mfaEnabled: false,
      mfaVerified: false,
      jti: `jti-${role}-${Date.now()}`,
      iat: nowSec,
      exp: nowSec + 3600,
    },
    runtime.authAccessors.getSigningSecret()
  );
}

const cleanupQueue: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanupQueue.length > 0) {
    const fn = cleanupQueue.pop()!;
    await fn();
  }
});

describe('ATLAS QRL v1.0 API Routes & RBAC Enforcement', () => {
  it('blocks unauthenticated callers and executes authenticated MA44/332, Hedging A-F, NY Breakout, Pre-Trade Gates, and Registry Transitions', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({
      rootDir: process.cwd(),
      stateFilePath,
    });
    const srv = await startTestServer(app);
    cleanupQueue.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    // Unauthenticated rejected with 401
    const unauth = await fetch(`${srv.baseUrl}/api/qrl/overview`);
    expect(unauth.status).toBe(401);

    const viewerToken = mintToken(runtime, 'VIEWER', 'viewer@atlas.local');
    const viewerForbidden = await fetch(`${srv.baseUrl}/api/qrl/ma-research`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${viewerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'XAUUSD' }),
    });
    expect(viewerForbidden.status).toBe(403);

    const token = mintToken(runtime, 'RESEARCHER', 'qrl.lead@atlas.local');
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // 1. Run MA44/MA332 Research with 500 random null simulations (bounded fast test)
    const maRes = await fetch(`${srv.baseUrl}/api/qrl/ma-research`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'XAUUSD',
        timeframe: '5M',
        fastPeriod: 44,
        slowPeriod: 332,
        numRandomSimulations: 500,
      }),
    });
    expect(maRes.status).toBe(200);
    const maJson = await maRes.json();
    expect(maJson.success).toBe(true);
    expect(maJson.report.liveTradingEnabled).toBe(false);
    expect(maJson.report.randomizedBenchmark.numSimulations).toBe(500);
    const expId = maJson.experiment.experimentId as string;

    // 2. Run QRL-002 Hedging Models A-F
    const hedgeRes = await fetch(`${srv.baseUrl}/api/qrl/hedging-sim`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'XAUUSD' }),
    });
    expect(hedgeRes.status).toBe(200);
    const hedgeJson = await hedgeRes.json();
    expect(hedgeJson.suite.models).toHaveLength(6);

    // 3. Run XAUUSD 08:20 NY Breakout
    const nyRes = await fetch(`${srv.baseUrl}/api/qrl/ny-breakout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'XAUUSD', bracketOffsetPct: 0.1 }),
    });
    expect(nyRes.status).toBe(200);
    const nyJson = await nyRes.json();
    expect(nyJson.report.triggerTimeNy).toBe('08:20');

    // 4. Evaluate Pre-Trade 3-Gate Audit (verify blind touch limit blocked)
    const gateRes = await fetch(`${srv.baseUrl}/api/qrl/pretrade-check`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        side: 'BUY',
        entryPrice: 2645,
        stopLossPrice: 2635,
        takeProfitPrice: 2675,
        entryType: 'BLIND_ZONE_TOUCH_LIMIT',
        hasLtfShiftOrBodyConfirmation: false,
      }),
    });
    expect(gateRes.status).toBe(200);
    const gateJson = await gateRes.json();
    expect(gateJson.gates.executionDecision).toBe('BLOCKED_PRE_TRADE');

    // 5. Reject experiment via Registry Transition
    const trRes = await fetch(`${srv.baseUrl}/api/qrl/registry/transition`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        experimentId: expId,
        toStatus: 'REJECTED',
        reason: 'Benchmark audit completed',
      }),
    });
    expect(trRes.status).toBe(200);
    const trJson = await trRes.json();
    expect(trJson.experiment.status).toBe('REJECTED');

    const viewerForbiddenHist = await fetch(`${srv.baseUrl}/api/qrl/historical-forecast`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${viewerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'XAUUSD', preferOfflineCalibration: true }),
    });
    expect(viewerForbiddenHist.status).toBe(403);

    // 5b. Run QRL-004 2006–Present Historical Event Forecast
    const histRes = await fetch(`${srv.baseUrl}/api/qrl/historical-forecast`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'XAUUSD',
        fromDate: '2006-01-01',
        preferOfflineCalibration: true,
      }),
    });
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json();
    expect(histJson.success).toBe(true);
    expect(histJson.report.coversFrom2006).toBe(true);
    expect(histJson.report.advisoryOnly).toBe(true);
    expect(histJson.report.autoPromotionBlocked).toBe(true);
    expect(histJson.report.liveTradingEnabled).toBe(false);
    expect(histJson.report.horizonForecasts).toHaveLength(3);
    expect(histJson.experiment.category).toBe('HISTORICAL_EVENT_FORECAST');

    // 6. Verify Overview reflects persisted state
    const ovRes = await fetch(`${srv.baseUrl}/api/qrl/overview`, { headers });
    expect(ovRes.status).toBe(200);
    const ovJson = await ovRes.json();
    expect(ovJson.liveTradingEnabled).toBe(false);
    expect(ovJson.maReports.length).toBeGreaterThanOrEqual(1);
    expect(ovJson.hedgingSuites.length).toBeGreaterThanOrEqual(1);
    expect(ovJson.nyBreakoutReports.length).toBeGreaterThanOrEqual(1);
    expect(ovJson.historicalForecasts.length).toBeGreaterThanOrEqual(1);
  });
});
