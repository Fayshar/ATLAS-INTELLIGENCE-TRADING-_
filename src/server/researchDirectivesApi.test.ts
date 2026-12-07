import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { hashPassword, signAtlasJwt } from '../lib/serverAuth.ts';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-directives-api-'));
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

describe('ALAI, ATLAS-CEI & IBFI API Endpoints', () => {
  it('serves live ALAI + IBFI snapshots on /api/intel/liquidity-auction and /api/intel/ibfi', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanupQueue.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const res = await fetch(`${srv.baseUrl}/api/intel/liquidity-auction?symbol=BTC%2FUSD&timeframe=15M`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.alai.version).toBe('ALAI-v1.0');
    expect(body.alai.volumeProfile.methods).toHaveLength(4);
    expect(body.alai.competingHypotheses).toHaveLength(6);
    expect(body.ibfi.version).toBe('IBFI-v1.0');
    expect(body.ibfi.participantKnowledgeGraph).toHaveLength(12);

    const ibfiRes = await fetch(`${srv.baseUrl}/api/intel/ibfi?symbol=GOLD&timeframe=1H`);
    expect(ibfiRes.status).toBe(200);
    const ibfiBody = await ibfiRes.json();
    expect(ibfiBody.success).toBe(true);
    expect(ibfiBody.ibfi.dominantInferenceLabel).toBe('INFERRED — NOT VERIFIED PRIVATE INVENTORY');
  });

  it('enforces auth on ALAI experiment & CEI routes, and runs authenticated CEI stress drill cleanly', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanupQueue.push(async () => {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    // Unauthenticated CEI & experiment requests must fail closed (401)
    const unauthCei = await fetch(`${srv.baseUrl}/api/mcc/cei`);
    expect(unauthCei.status).toBe(401);
    const unauthExp = await fetch(`${srv.baseUrl}/api/intel/liquidity-auction/experiment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M' }),
    });
    expect(unauthExp.status).toBe(401);

    const traderToken = mintToken(runtime, 'TRADER', 'trader@atlas.local');
    const viewerToken = mintToken(runtime, 'VIEWER', 'viewer@atlas.local');

    // Viewer can read CEI, cannot run stress drill (RBAC)
    const viewerRead = await fetch(`${srv.baseUrl}/api/mcc/cei?symbol=BTC%2FUSD`, {
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    expect(viewerRead.status).toBe(200);
    const viewerCei = await viewerRead.json();
    expect(viewerCei.success).toBe(true);
    expect(viewerCei.cei.capitalSegregation).toHaveLength(5);

    const viewerStress = await fetch(`${srv.baseUrl}/api/mcc/cei/stress`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${viewerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scenarioId: 'FEED_GAP_AND_MARKET_GAP' }),
    });
    expect(viewerStress.status).toBe(403);

    // Trader can run historical ALAI experiment & CEI stress drill
    const expRes = await fetch(`${srv.baseUrl}/api/intel/liquidity-auction/experiment`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${traderToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M', lookbackBars: 360 }),
    });
    expect(expRes.status).toBe(200);
    const expBody = await expRes.json();
    expect(expBody.success).toBe(true);
    expect(expBody.barsEvaluated).toBeGreaterThanOrEqual(120);

    const stressRes = await fetch(`${srv.baseUrl}/api/mcc/cei/stress`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${traderToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scenarioId: 'FEED_GAP_AND_MARKET_GAP' }),
    });
    expect(stressRes.status).toBe(200);
    const stressBody = await stressRes.json();
    expect(stressBody.success).toBe(true);
    expect(stressBody.cei.survivalMonitor.currentState).toBe('EMERGENCY');
    expect(stressBody.cei.survivalMonitor.riskReducingExitsAllowed).toBe(true);
  });
});
