import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';
import { validateEventAgainstRegistry } from '../domain/mccTelemetry.ts';
import { hashPassword, signAtlasJwt } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';
import { getSoiAndSmcAnalysis, publishIdempotentSoiSnapshot } from './services/soiService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-soi-api-'));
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

function mintTestToken(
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

const cleanupDirs: string[] = [];
const cleanupServers: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanupServers.length > 0) {
    const fn = cleanupServers.pop();
    if (fn) await fn();
  }
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop();
    if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SOI v1.0 & SMC Structure HTTP API & Idempotency Tests', () => {
  it('validates SOI.SnapshotPublished and SMC.StructureDetected in MCC_EVENT_SCHEMA_REGISTRY', () => {
    const okSoi = validateEventAgainstRegistry('SOI.SnapshotPublished', {
      symbol: 'EUR/USD',
      hypothesis: 'NEUTRAL',
      idempotencyKey: 'abc123',
    });
    expect(okSoi.valid).toBe(true);
    expect(okSoi.domain).toBe('MARKET_STATE');

    const okSmc = validateEventAgainstRegistry('SMC.StructureDetected', {
      symbol: 'EUR/USD',
      structuralBias: 'BULLISH',
    });
    expect(okSmc.valid).toBe(true);
    expect(okSmc.domain).toBe('MARKET_STATE');
  });

  it('serves read-only SOI/SMC endpoints cleanly and enforces SHA-256 idempotency + deterministic replay', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    cleanupDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);
    cleanupServers.push(srv.close);

    // 1. GET /api/intel/soi returns read-only contract + viewModel
    const soiRes = await fetch(
      `${srv.baseUrl}/api/intel/soi?symbol=EUR%2FUSD&timeframe=15M&convention=FX_OTC_SESSION&primarySession=LONDON`
    );
    expect(soiRes.status).toBe(200);
    const soiJson = (await soiRes.json()) as {
      success: boolean;
      executionPermission: string;
      liveTradingEnabled: boolean;
      soi: {
        symbol: string;
        executionPermission: string;
        liveTradingEnabled: boolean;
        idempotencyKey: string;
        sessionCalendar: { worldClocks: Array<{ sessionId: string }> };
      };
      smc: { symbol: string; preTradeWorkflow: unknown[]; criticalFactCheckNotes: string[] };
      viewModel: { primarySession: string; fsmState: string };
    };
    expect(soiJson.success).toBe(true);
    expect(soiJson.executionPermission).toBe('NONE_READ_ONLY_INTELLIGENCE');
    expect(soiJson.liveTradingEnabled).toBe(false);
    expect(soiJson.soi.executionPermission).toBe('NONE_READ_ONLY_INTELLIGENCE');
    expect(soiJson.smc.preTradeWorkflow).toHaveLength(5);
    expect(soiJson.smc.criticalFactCheckNotes.length).toBeGreaterThanOrEqual(2);
    expect(soiJson.viewModel.primarySession).toBe('LONDON');

    // 2. Versioned /api/v1/intel/smc endpoint
    const smcV1Res = await fetch(`${srv.baseUrl}/api/v1/intel/smc?symbol=BTC%2FUSD&timeframe=15M`);
    expect(smcV1Res.status).toBe(200);
    const smcV1Json = (await smcV1Res.json()) as {
      data?: { smc?: { symbol: string } };
      meta?: { schemaVersion: string; requestId: string };
    };
    expect(smcV1Json.meta?.schemaVersion).toBe('1.0');
    expect(smcV1Json.data?.smc?.symbol).toBe('BTC/USD');

    // 3. Unauthenticated POST /api/intel/soi/replay rejected 401
    const unauthReplay = await fetch(`${srv.baseUrl}/api/intel/soi/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'EUR/USD', timeframe: '15M' }),
    });
    expect(unauthReplay.status).toBe(401);

    // 4. Authenticated deterministic replay produces identical replayDigest across calls
    const traderToken = mintTestToken(runtime, 'TRADER', 'trader@atlas.local');
    const replay1Res = await fetch(`${srv.baseUrl}/api/intel/soi/replay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({ symbol: 'EUR/USD', timeframe: '15M', lookbackBars: 60 }),
    });
    expect(replay1Res.status).toBe(200);
    const replay1Json = (await replay1Res.json()) as {
      success: boolean;
      executionPermission: string;
      liveTradingEnabled: boolean;
      replay: { replayDigest: string; barsEvaluated: number; stepsRecorded: number };
    };
    expect(replay1Json.success).toBe(true);
    expect(replay1Json.executionPermission).toBe('NONE_READ_ONLY_INTELLIGENCE');
    expect(replay1Json.liveTradingEnabled).toBe(false);
    expect(replay1Json.replay.stepsRecorded).toBeGreaterThan(10);

    const replay2Res = await fetch(`${srv.baseUrl}/api/intel/soi/replay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderToken}`,
      },
      body: JSON.stringify({ symbol: 'EUR/USD', timeframe: '15M', lookbackBars: 60 }),
    });
    const replay2Json = (await replay2Res.json()) as typeof replay1Json;
    expect(replay2Json.replay.replayDigest).toBe(replay1Json.replay.replayDigest);

    // 5. SHA-256 Event Bus Idempotency Guard suppresses identical SOI snapshot publications
    const fixedUtcMs = Date.UTC(2026, 2, 10, 14, 0, 0);
    const snap = getSoiAndSmcAnalysis(runtime, {
      symbol: 'EUR/USD',
      timeframe: '15M',
      utcMs: fixedUtcMs,
    });
    const firstPub = publishIdempotentSoiSnapshot(runtime, snap.soi);
    const secondPub = publishIdempotentSoiSnapshot(runtime, snap.soi);
    expect(firstPub.published).toBe(true);
    expect(firstPub.duplicateSuppressed).toBe(false);
    expect(secondPub.published).toBe(false);
    expect(secondPub.duplicateSuppressed).toBe(true);
  });
});
