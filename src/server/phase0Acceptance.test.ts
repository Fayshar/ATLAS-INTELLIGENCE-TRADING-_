import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApp } from './app.ts';
import { submitExternalBrokerOrder } from '../lib/brokerExecutionAdapters.ts';
import { clearBrokerValidationCache } from '../lib/brokerConfigUtility.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-phase0-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Phase 0 Acceptance Verification Suite', () => {
  const tempDirs: string[] = [];
  const envBackup: Record<string, string | undefined> = {};

  function setTempEnv(key: string, value: string | undefined) {
    if (!(key in envBackup)) {
      envBackup[key] = process.env[key];
    }
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    clearBrokerValidationCache();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
      delete envBackup[k];
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies required architecture, security, domain, roadmap, setup, and Phase 0 infrastructure documents exist', () => {
    const rootDir = process.cwd();
    const requiredFiles = [
      'README.md',
      '.env.example',
      '.gitignore',
      'docker-compose.yml',
      'security_spec.md',
      'scripts/ensure_infra.sh',
      'backend/requirements.txt',
      'backend/alembic.ini',
      'backend/alembic/env.py',
      'backend/alembic/versions/0001_initial_atlas_schema.py',
      'backend/app/main.py',
      'backend/app/db.py',
      'backend/app/redis_client.py',
      'backend/tests/test_phase0_infra.py',
      'docs/ARCHITECTURE.md',
      'docs/CANONICAL_DATA_CONTRACTS.md',
      'docs/TOTAL_MARKET_INTELLIGENCE_DOCTRINE.md',
      'docs/FUNDAMENTAL_ANALYSIS_DOCTRINE.md',
      'docs/ROADMAP.md',
      'docs/SETUP_GUIDE.md',
      'docs/PHASE_0_ACCEPTANCE.md',
    ];
    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(rootDir, rel)), `${rel} must exist`).toBe(true);
    }

    const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
    expect(envExample).toContain('ATLAS_LIVE_TRADING_ENABLED="false"');
    expect(envExample).toContain('POSTGRES_HOST=');
    expect(envExample).toContain('REDIS_HOST=');
    expect(envExample).toContain('FASTAPI_BASE_URL=');
    const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env*');
    expect(gitignore).toContain('!.env.example');
    expect(gitignore).toContain('.atlas-data/');
    expect(gitignore).toContain('.venv/');
  });

  it('exposes working /api/health, /api/ready, /api/fastapi/* probes and coherent 404 JSON on unknown /api/* routes', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    setTempEnv('ATLAS_LIVE_TRADING_ENABLED', 'false');

    // Spin up a lightweight local FastAPI mock target for isolated unit testing of Express <-> FastAPI probes
    const stubFastApi = http.createServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', service: 'atlas-fastapi', runtimeEngine: 'python-fastapi' }));
        return;
      }
      if (req.url === '/api/ready') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ready',
            ready: true,
            checks: {
              postgresConnected: true,
              redisConnected: true,
              alembicAtHead: true,
              liveOrderSubmissionDisabled: true,
            },
            details: { alembicRevision: '0001_initial_atlas_schema' },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => stubFastApi.listen(0, '127.0.0.1', () => resolve()));
    const stubPort = (stubFastApi.address() as { port: number }).port;
    setTempEnv('FASTAPI_BASE_URL', `http://127.0.0.1:${stubPort}`);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as {
        status: string;
        runtimeEngine: string;
        liveOrderSubmissionEnabled: boolean;
        auditChainValid: boolean;
      };
      expect(healthJson.status).toBe('ok');
      expect(healthJson.runtimeEngine).toBe('express-typescript');
      expect(healthJson.liveOrderSubmissionEnabled).toBe(false);
      expect(healthJson.auditChainValid).toBe(true);

      const fastApiHealthRes = await fetch(`${baseUrl}/api/fastapi/health`);
      expect(fastApiHealthRes.status).toBe(200);
      const fastApiHealthJson = (await fastApiHealthRes.json()) as { runtimeEngine: string };
      expect(fastApiHealthJson.runtimeEngine).toBe('python-fastapi');

      const fastApiReadyRes = await fetch(`${baseUrl}/api/fastapi/ready`);
      expect(fastApiReadyRes.status).toBe(200);
      const fastApiReadyJson = (await fastApiReadyRes.json()) as {
        ready: boolean;
        checks: Record<string, boolean>;
      };
      expect(fastApiReadyJson.ready).toBe(true);
      expect(fastApiReadyJson.checks.postgresConnected).toBe(true);
      expect(fastApiReadyJson.checks.redisConnected).toBe(true);
      expect(fastApiReadyJson.checks.alembicAtHead).toBe(true);

      const readyRes = await fetch(`${baseUrl}/api/ready`);
      expect(readyRes.status).toBe(200);
      const readyJson = (await readyRes.json()) as {
        status: string;
        ready: boolean;
        liveOrderSubmissionEnabled: boolean;
        checks: Record<string, boolean>;
        infrastructure: {
          fastapiReady: boolean;
          postgresConnected: boolean;
          redisConnected: boolean;
          alembicAtHead: boolean;
          alembicRevision: string | null;
        };
      };
      expect(readyJson.status).toBe('ready');
      expect(readyJson.ready).toBe(true);
      expect(readyJson.liveOrderSubmissionEnabled).toBe(false);
      expect(readyJson.checks.durableStoreInitialized).toBe(true);
      expect(readyJson.checks.auditChainValid).toBe(true);
      expect(readyJson.checks.riskEngineReady).toBe(true);
      expect(readyJson.checks.marketEngineReady).toBe(true);
      expect(readyJson.checks.liveOrderSubmissionDisabled).toBe(true);
      expect(readyJson.infrastructure.fastapiReady).toBe(true);
      expect(readyJson.infrastructure.postgresConnected).toBe(true);
      expect(readyJson.infrastructure.redisConnected).toBe(true);
      expect(readyJson.infrastructure.alembicAtHead).toBe(true);
      expect(readyJson.infrastructure.alembicRevision).toBe('0001_initial_atlas_schema');

      const unknownRes = await fetch(`${baseUrl}/api/nonexistent-phase0-check`);
      expect(unknownRes.status).toBe(404);
      expect(unknownRes.headers.get('content-type')).toContain('application/json');
      const unknownJson = (await unknownRes.json()) as {
        success: boolean;
        error: string;
        path: string;
      };
      expect(unknownJson.success).toBe(false);
      expect(unknownJson.error).toBe('API_ENDPOINT_NOT_FOUND');
      expect(unknownJson.path).toBe('/api/nonexistent-phase0-check');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await new Promise<void>((resolve) => stubFastApi.close(() => resolve()));
    }
  });

  it('hard-disables live order submission and GUARDED_LIVE_GATED promotion even for OWNER when ATLAS_LIVE_TRADING_ENABLED !== "true"', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    setTempEnv('ATLAS_LIVE_TRADING_ENABLED', 'false');
    setTempEnv('ALPACA_API_KEY', 'AKLIVE_SHOULD_NOT_SEND_1234');
    setTempEnv('ALPACA_API_SECRET', 'LIVE_SECRET_DO_NOT_SEND_5678');
    setTempEnv('ALPACA_PAPER', 'false');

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
          email: 'phase0-owner@atlas.local',
          displayName: 'Phase 0 Owner',
          password: 'Atlas!OwnerStrong99',
        }),
      });
      expect(regRes.status).toBe(201);
      runtime.durableStore.authUsers['phase0-owner@atlas.local'].role = 'OWNER';
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'phase0-owner@atlas.local',
          password: 'Atlas!OwnerStrong99',
        }),
      });
      expect(loginRes.status).toBe(200);
      const { token } = (await loginRes.json()) as { token: string };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const originalFetch = globalThis.fetch;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith('https://api.alpaca.markets/v2/account')) {
          return new Response(JSON.stringify({ status: 'ACTIVE', currency: 'USD', equity: '10000' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return originalFetch(input, init);
      });

      // 1. Live promotion (GUARDED_LIVE_GATED) is blocked with 403 LIVE_TRADING_DISABLED
      const promoRes = await originalFetch(`${baseUrl}/api/brokers/BINANCE_INST/configure`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ routingTier: 'GUARDED_LIVE_GATED', mfaArmed: true }),
      });
      expect(promoRes.status).toBe(403);
      const promoJson = (await promoRes.json()) as { code: string };
      expect(promoJson.code).toBe('LIVE_TRADING_DISABLED');

      // 2. Submitting an order routed to LIVE Alpaca is blocked with 403 LIVE_TRADING_DISABLED
      await originalFetch(`${baseUrl}/api/brokers/validate-connections`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ providerId: 'ALPACA', forceFresh: true }),
      });
      const liveOrderRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'ALPACA',
        }),
      });
      expect(liveOrderRes.status).toBe(403);
      const liveOrderJson = (await liveOrderRes.json()) as { code: string; safetyGatePassed: boolean };
      expect(liveOrderJson.code).toBe('LIVE_TRADING_DISABLED');
      expect(liveOrderJson.safetyGatePassed).toBe(false);

      // 3. Adapter-level defense-in-depth refuses live dispatch without calling fetch
      fetchSpy.mockClear();
      const adapterRes = await submitExternalBrokerOrder({
        providerId: 'ALPACA',
        clientOrderId: 'phase0-live-block-check',
        atlasSymbol: 'BTC/USD',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: 0.1,
        limitPrice: 88000,
      });
      expect(adapterRes.accepted).toBe(false);
      expect(adapterRes.status).toBe('REJECTED');
      expect(adapterRes.reason).toContain('LIVE_TRADING_DISABLED');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
