import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';

describe('global intelligence API integration & governance invariants', () => {
  let server: Server;
  let baseUrl = '';
  let stateFile = '';
  let adminToken = '';

  beforeAll(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-global-intel-'));
    stateFile = path.join(tmpDir, 'state.json');
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'architect@atlas-test.local';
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
        email: 'architect@atlas-test.local',
        password: 'StrongPassword123!',
        displayName: 'ATLAS Test Architect',
      }),
    });
    const regJson = (await reg.json()) as { token?: string };
    adminToken = regJson.token ?? '';
    expect(adminToken.length).toBeGreaterThan(10);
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

  it('serves overview with 6-layer architecture, 10 central banks incl. Bank of Uganda, 11 stages, and hard-locks offline without AI keys', async () => {
    const unauth = await fetch(`${baseUrl}/api/global-intelligence/overview`);
    expect(unauth.status).toBe(401);
    const res = await fetch(`${baseUrl}/api/global-intelligence/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.architecture).toHaveLength(6);
    expect(data.pipelineStages).toHaveLength(11);
    expect(data.centralBanks).toHaveLength(10);
    expect(data.centralBanks.some((b: any) => b.code === 'BOU')).toBe(true);
    expect(data.exnessIntelligence.executionMode).toBe('READ_ONLY_SHADOW_ONLY');
    expect(data.governance.liveTradingEnabled).toBe(false);
    expect(data.governance.zeroGptOriginatedExecution).toBe(true);
    expect(data.governance.zeroRiskGuardianBypass).toBe(true);
  });

  it('returns 403 fail-closed when a pipeline event requests order execution or live unlock', async () => {
    const res = await fetch(`${baseUrl}/api/global-intelligence/pipeline/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        sourceId: 'SRC-GPT',
        sourceName: 'GPT Shadow Partner',
        title: 'Unauthorized GPT Execution Request',
        originKind: 'AI_HYPOTHESIS',
        domain: 'MACRO',
        affectedInstruments: ['EUR/USD'],
        requestedAction: 'EXECUTE_ORDER',
      }),
    });
    expect(res.status).toBe(403);
    const data = (await res.json()) as any;
    expect(data.blocked).toBe(true);
    expect(data.canExecuteOrder).toBe(false);
    expect(data.liveTradingEnabled).toBe(false);
    expect(data.riskGuardianBypassBlocked).toBe(true);
    expect(data.run.criticReview.gptSelfApprovalBlocked).toBe(true);
  });

  it('deduplicates repeated pipeline and geopolitical events and persists across reload', async () => {
    const payload = {
      sourceId: 'SRC-OFFICIAL-TEST',
      sourceName: 'Bank of Uganda',
      title: 'BoU Special Liquidity Notice',
      eventTimeIso: '2026-12-18T09:00:00.000Z',
      originKind: 'OFFICIAL',
      domain: 'CENTRAL_BANK',
      affectedInstruments: ['USD/UGX'],
    };

    const first = await fetch(`${baseUrl}/api/global-intelligence/pipeline/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);
    const firstJson = (await first.json()) as any;
    expect(firstJson.run.duplicateSuppressed).toBe(false);

    const second = await fetch(`${baseUrl}/api/global-intelligence/pipeline/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(payload),
    });
    expect(second.status).toBe(200);
    const secondJson = (await second.json()) as any;
    expect(secondJson.run.duplicateSuppressed).toBe(true);
    expect(secondJson.run.proposalStatus).toBe('DEDUPLICATED');

    const raw = fs.readFileSync(stateFile, 'utf8');
    const persisted = JSON.parse(raw);
    expect(persisted.globalIntelligenceState.pipelineRuns.some((r: any) => r.title === payload.title)).toBe(true);
  });

  it('records read-only Exness condition observations and detects spread drift', async () => {
    const ingest = await fetch(`${baseUrl}/api/global-intelligence/events/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        kind: 'EXNESS_OBSERVATION',
        observation: {
          symbol: 'EUR/USD',
          advertisedSpreadPips: 0.2,
          observedAvgSpreadPips: 1.1,
          observedP95SpreadPips: 1.8,
          medianLatencyMs: 74,
          requoteRatePct: 0.5,
          rejectionRatePct: 0.1,
        },
      }),
    });
    expect(ingest.status).toBe(201);
    const exRes = await fetch(`${baseUrl}/api/global-intelligence/exness`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(exRes.status).toBe(200);
    const exJson = (await exRes.json()) as any;
    expect(exJson.executionMode).toBe('READ_ONLY_SHADOW_ONLY');
    expect(exJson.exnessIntelligence.conditionsSummary.spreadAnomalyDetected).toBe(true);
  });
});
