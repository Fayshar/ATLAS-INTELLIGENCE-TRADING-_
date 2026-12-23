import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';

describe('CNM Subsystem REST API (/api/cnm/*)', () => {
  let server: Server;
  let baseUrl = '';
  let stateFile = '';
  let ownerToken = '';

  beforeAll(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cnm-api-'));
    stateFile = path.join(tmpDir, 'state.json');
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'cnm-owner@atlas-test.local';
    const created = createAtlasApp({ rootDir: process.cwd(), stateFilePath: stateFile });
    await new Promise<void>((resolve) => {
      server = created.app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP address');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'cnm-owner@atlas-test.local',
        password: 'StrongPassword123!',
        displayName: 'CNM Test Owner',
      }),
    });
    const regJson = (await reg.json()) as { token?: string };
    ownerToken = regJson.token ?? '';
    expect(ownerToken.length).toBeGreaterThan(10);
  });

  afterAll(async () => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    try {
      if (stateFile) fs.rmSync(path.dirname(stateFile), { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  });

  it('requires auth, serves status & audit, enforces LIVE lock, captures PIT MSM memory, isolates failures, and records real telemetry', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/cnm/status`);
    expect(unauthRes.status).toBe(401);

    const headers = {
      Authorization: `Bearer ${ownerToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Status
    const statusRes = await fetch(`${baseUrl}/api/cnm/status`, { headers });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as any;
    expect(statusJson.success).toBe(true);
    expect(statusJson.hardLocks.liveTradingEnabled).toBe(false);
    expect(statusJson.modules).toHaveLength(8);

    // 2. Audit & XM crosswalk
    const auditRes = await fetch(`${baseUrl}/api/cnm/audit`, { headers });
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as any;
    expect(auditJson.capabilitySummary.separateXmEngineCreated).toBe(false);
    expect(auditJson.capabilitySummary.totalXmFunctionsMapped).toBe(110);

    // 3. Hard-block LIVE operating mode
    const liveRes = await fetch(`${baseUrl}/api/cnm/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'BTC/USD', operatingMode: 'LIVE' }),
    });
    expect(liveRes.status).toBe(403);
    const liveJson = (await liveRes.json()) as any;
    expect(liveJson.error).toBe('LIVE_MODE_PROHIBITED');

    // 4. Analyze in RESEARCH mode + capture to MSM
    const analyzeRes = await fetch(`${baseUrl}/api/cnm/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M', operatingMode: 'RESEARCH', captureToMemory: true }),
    });
    expect(analyzeRes.status).toBe(200);
    const analyzeJson = (await analyzeRes.json()) as any;
    expect(analyzeJson.success).toBe(true);
    expect(analyzeJson.availability).toBe('AVAILABLE');
    expect(analyzeJson.cnm.validation.governanceLocksIntact).toBe(true);
    expect(analyzeJson.capturedMemoryRecord).toBeTruthy();

    // 5. Failure isolation drill
    const outageRes = await fetch(`${baseUrl}/api/cnm/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'BTC/USD', simulateUnavailable: true }),
    });
    expect(outageRes.status).toBe(200);
    const outageJson = (await outageRes.json()) as any;
    expect(outageJson.availability).toBe('UNAVAILABLE');
    expect(outageJson.cnm.representation).toBeNull();

    // 6. Strict PIT memory retrieval
    const memRes = await fetch(`${baseUrl}/api/cnm/memory?asOf=2026-11-01T00:00:00.000Z`, { headers });
    expect(memRes.status).toBe(200);
    const memJson = (await memRes.json()) as any;
    expect(memJson.pointInTimeStrict).toBe(true);
    expect(memJson.excludedFutureRecords).toBeGreaterThan(0);

    // 7. Real telemetry counter incremented
    const telRes = await fetch(`${baseUrl}/api/cnm/telemetry`, { headers });
    expect(telRes.status).toBe(200);
    const telJson = (await telRes.json()) as any;
    expect(telJson.telemetry.representationsProcessed).toBeGreaterThanOrEqual(1);
    expect(telJson.telemetry.contractFailures).toBeGreaterThanOrEqual(1);

    // 8. Unified Optimization Architecture endpoint
    const optArchRes = await fetch(`${baseUrl}/api/cnm/optimization/architecture`, { headers });
    expect(optArchRes.status).toBe(200);
    const optArchJson = (await optArchRes.json()) as any;
    expect(optArchJson.pillars).toHaveLength(4);
    expect(optArchJson.hardLocks.liveTradingEnabled).toBe(false);

    // 9. Optimize auto-escalates under CRITICAL stress even if MINIMAL requested
    const optRes = await fetch(`${baseUrl}/api/cnm/optimize`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'BTC/USD',
        requestedTier: 'MINIMAL',
        liquidityStressOverride: 'CRITICAL',
      }),
    });
    expect(optRes.status).toBe(200);
    const optJson = (await optRes.json()) as any;
    expect(optJson.plan.budget.tier).toBe('EXHAUSTIVE');
    expect(optJson.plan.summary.protectedSafetyViolations).toBe(0);

    // 10. Optimizer failure isolation falls back safely to EXHAUSTIVE
    const optFsRes = await fetch(`${baseUrl}/api/cnm/optimize`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'BTC/USD', simulateOptimizerFailure: true }),
    });
    expect(optFsRes.status).toBe(200);
    const optFsJson = (await optFsRes.json()) as any;
    expect(optFsJson.availability).toBe('FAIL_SAFE_EXHAUSTIVE');
  });
});
