import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import type { AtlasReadinessProgrammeOverview } from '../domain/readinessProgramme.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-readiness-prog-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function startServerAndAuthOwner() {
  const { dir, stateFilePath } = makeTempStatePath();
  process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
  process.env.ATLAS_STATE_PATH = stateFilePath;
  delete process.env.ATLAS_LIVE_TRADING_ENABLED;

  const { app, runtime } = createAtlasApp({
    rootDir: process.cwd(),
    stateFilePath,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner@atlas.local',
      password: 'Owner!StrongPassword99',
      displayName: 'ATLAS Programme Owner',
    }),
  });
  expect(regRes.status).toBe(201);
  const { token: initialToken } = (await regRes.json()) as { token: string };

  const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${initialToken}` },
  });
  const { secret } = (await mfaSetupRes.json()) as { secret: string };
  const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${initialToken}`,
    },
    body: JSON.stringify({ code: generateTotpCode(secret, nodeHmacSha1) }),
  });
  const { token } = (await mfaVerifyRes.json()) as { token: string };
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  return { dir, server, runtime, baseUrl, authHeaders };
}

describe('ATLAS Readiness Programme (Workstreams 1, 2, 3)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_STATE_PATH;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.IBKR_GATEWAY_URL;
    delete process.env.IBKR_ACCOUNT_ID;
    delete process.env.IBKR_ENABLED;
    for (const fn of cleanups.splice(0)) {
      await fn();
    }
  });

  it('halts Workstream 1 empirical fills cleanly (409) when Global Kill-Switch is triggered', async () => {
    const ctx = await startServerAndAuthOwner();
    cleanups.push(async () => {
      await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    });

    ctx.runtime.triggerKillSwitchSafely({
      actor: 'RISK_OFFICER',
      reason: 'Readiness test interlock',
    });

    const res = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme/workstream-1`, {
      method: 'POST',
      headers: ctx.authHeaders,
      body: JSON.stringify({ skipExternalFetch: true }),
    });
    expect(res.status).toBe(409);
    const json = (await res.json()) as {
      error?: { code?: string };
    };
    expect(json.error?.code).toBe('KILL_SWITCH_ACTIVE');
  });

  it('executes Workstream 1 (250 shadow bars & 20 paper fills), Workstream 2 (IBKR, brokers, reconciliation, sim), and Workstream 3 (Risk, Kill Switch, KMS, MFA, DR) end-to-end', async () => {
    const ctx = await startServerAndAuthOwner();
    cleanups.push(async () => {
      await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    });

    // 1. Initial GET shows baseline Workstreams 1-3 cleanly before execution
    const initRes = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme`, {
      headers: ctx.authHeaders,
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      data: { programme: AtlasReadinessProgrammeOverview };
    };
    const initProg = initJson.data.programme;
    expect(initProg.programmeVersion).toBe('1.0');
    expect(initProg.liveTradingUnlocked).toBe(false);
    expect(initProg.workstream1.shadowBarsTarget).toBe(250);
    expect(initProg.workstream1.paperFillsTarget).toBe(20);
    expect(initProg.workstream3.mfaArchitecture.operatorMfaActive).toBe(true);

    // 2. Run Workstream 1 — Empirical Gates (250 shadow bars & 20 paper fills)
    const ws1Res = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme/workstream-1`, {
      method: 'POST',
      headers: ctx.authHeaders,
      body: JSON.stringify({ skipExternalFetch: true }),
    });
    expect(ws1Res.status).toBe(200);
    const ws1Json = (await ws1Res.json()) as {
      data: {
        barsAdded: number;
        fillsExecuted: number;
        programme: AtlasReadinessProgrammeOverview;
        phase3Overview: {
          quantEvidence: { shadowBarsCount: number; canaryTradesCount: number };
        };
      };
    };
    const p1 = ws1Json.data.programme;
    expect(p1.workstream1.shadowBarsCount).toBeGreaterThanOrEqual(250);
    expect(p1.workstream1.paperFillsCount).toBeGreaterThanOrEqual(20);
    expect(p1.workstream1.canaryTradesCount).toBeGreaterThanOrEqual(20);
    expect(p1.workstream1.status).toBe('PASSED');
    expect(ws1Json.data.phase3Overview.quantEvidence.shadowBarsCount).toBeGreaterThanOrEqual(250);
    expect(ws1Json.data.phase3Overview.quantEvidence.canaryTradesCount).toBeGreaterThanOrEqual(20);
    expect(ctx.runtime.getAuflcgeEntries().length).toBeGreaterThanOrEqual(20);

    // 3. Run Workstream 2 — Technical Infrastructure
    const ws2Res = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme/workstream-2`, {
      method: 'POST',
      headers: ctx.authHeaders,
      body: JSON.stringify({ probeExternalBrokers: false }),
    });
    expect(ws2Res.status).toBe(200);
    const ws2Json = (await ws2Res.json()) as {
      data: { programme: AtlasReadinessProgrammeOverview };
    };
    const p2 = ws2Json.data.programme;
    expect(p2.workstream2.ibkrGateway.contractsVerifiedCount).toBeGreaterThanOrEqual(3);
    expect(p2.workstream2.ibkrGateway.failClosedVerified).toBe(true);
    expect(p2.workstream2.brokerMonitoring.passed).toBe(true);
    expect(p2.workstream2.reconciliation.completenessPct).toBe(100);
    expect(p2.workstream2.reconciliation.openDriftCount).toBe(0);
    expect(p2.workstream2.reconciliation.ledgerBalanced).toBe(true);
    expect(p2.workstream2.executionSimulation.fsmVerified).toBe(true);
    expect(p2.workstream2.executionSimulation.makerOnlyVerified).toBe(true);
    expect(p2.workstream2.executionSimulation.gatewayP99Ms).toBeLessThan(5.0);
    expect(p2.workstream2.status).toBe('PASSED');

    // 4. Run Workstream 3 — Risk & Security
    const ws3Res = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme/workstream-3`, {
      method: 'POST',
      headers: ctx.authHeaders,
      body: JSON.stringify({}),
    });
    expect(ws3Res.status).toBe(200);
    const ws3Json = (await ws3Res.json()) as {
      data: { programme: AtlasReadinessProgrammeOverview };
    };
    const p3 = ws3Json.data.programme;
    expect(p3.workstream3.riskGuardian.passed).toBe(true);
    expect(p3.workstream3.riskGuardian.preTradeVetoVerified).toBe(true);
    expect(p3.workstream3.killSwitch.passed).toBe(true);
    expect(p3.workstream3.killSwitch.fsmRecoveryVerified).toBe(true);
    expect(p3.workstream3.killSwitch.liveState).toBe('ARMED');
    expect(p3.workstream3.executionAuthorization.passed).toBe(true);
    expect(p3.workstream3.executionAuthorization.liveTradingEnabled).toBe(false);
    expect(p3.workstream3.mfaArchitecture.passed).toBe(true);
    expect(p3.workstream3.disasterRecovery.passed).toBe(true);
    expect(p3.workstream3.disasterRecovery.mOfNPassed).toBe(true);
    expect(p3.workstream3.status).toBe('PASSED');

    // 5. Run-all unifies all 3 workstreams at 100% while preserving Paper Safety Lock
    const allRes = await fetch(`${ctx.baseUrl}/api/v1/production/readiness-programme/run-all`, {
      method: 'POST',
      headers: ctx.authHeaders,
      body: JSON.stringify({ skipExternalFetch: true, probeExternalBrokers: false }),
    });
    expect(allRes.status).toBe(200);
    const allJson = (await allRes.json()) as {
      data: { programme: AtlasReadinessProgrammeOverview };
    };
    const finalProg = allJson.data.programme;
    expect(finalProg.overallCompletionPct).toBe(100);
    expect(finalProg.completedChecksCount).toBe(finalProg.totalChecksCount);
    expect(finalProg.blockingItems).toHaveLength(0);
    expect(finalProg.liveTradingUnlocked).toBe(false);
  });

  it('probes configured IBKR Client Portal Gateway handshake during Workstream 2 technical testing', async () => {
    process.env.IBKR_GATEWAY_URL = 'https://127.0.0.1:5000';
    process.env.IBKR_ACCOUNT_ID = 'DU9988776';
    process.env.IBKR_ENABLED = 'true';

    const ctx = await startServerAndAuthOwner();
    cleanups.push(async () => {
      await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
      fs.rmSync(ctx.dir, { recursive: true, force: true });
    });

    const originalFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://127.0.0.1:5000/v1/api/iserver/auth/status')) {
        return new Response(JSON.stringify({ authenticated: true, connected: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    });

    const ws2Res = await originalFetch(
      `${ctx.baseUrl}/api/v1/production/readiness-programme/workstream-2`,
      {
        method: 'POST',
        headers: ctx.authHeaders,
        body: JSON.stringify({ probeExternalBrokers: false }),
      }
    );
    expect(ws2Res.status).toBe(200);
    const ws2Json = (await ws2Res.json()) as {
      data: { programme: AtlasReadinessProgrammeOverview };
    };
    const ibkr = ws2Json.data.programme.workstream2.ibkrGateway;
    expect(ibkr.configured).toBe(true);
    expect(ibkr.authenticated).toBe(true);
    expect(ibkr.passed).toBe(true);
    expect(ibkr.failClosedVerified).toBe(true);
  });
});
