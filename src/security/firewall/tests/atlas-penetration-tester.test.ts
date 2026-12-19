import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from '../../../server/app.ts';

describe('ATLAS Penetration Testing — Internal Firewall Security Verifier', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies all 12 firewall defenses cleanly in isolation without polluting incident logs, and protects API routes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-pentest-'));
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'security-owner@atlas.local';

    const { app, runtime } = createAtlasApp({
      rootDir: process.cwd(),
      stateFilePath: path.join(dir, 'atlas-state.json'),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      // Unauthenticated requests must be rejected 401
      const unauthStatus = await fetch(`${baseUrl}/api/security/firewall/pentest/status`);
      expect(unauthStatus.status).toBe(401);
      const unauthRun = await fetch(`${baseUrl}/api/security/firewall/pentest/run`, {
        method: 'POST',
      });
      expect(unauthRun.status).toBe(401);

      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'security-owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Security Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };
      const authHeaders = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };

      const incidentsBefore = runtime.usf.incidentManager.getIncidents().length;
      const quarantinesBefore = runtime.usf.serviceIsolation.getActiveQuarantines().length;

      // Trigger full internal penetration test
      const runRes = await fetch(`${baseUrl}/api/security/firewall/pentest/run`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(runRes.status).toBe(200);
      const runData = (await runRes.json()) as any;
      expect(runData.success).toBe(true);
      expect(runData.report.totalChecks).toBe(12);
      expect(runData.report.defendedCount).toBe(12);
      expect(runData.report.weaknessesCount).toBe(0);
      expect(runData.report.securityPostureScore).toBe(100);
      expect(runData.report.overallStatus).toBe('HARDENED');
      expect(runData.report.liveTradingHardLockIntact).toBe(true);
      expect(runData.report.policyIntegrityValid).toBe(true);
      expect(runData.report.evidenceDigestSha256).toHaveLength(64);

      // Must not pollute real production incident logs or quarantine lists
      expect(runtime.usf.incidentManager.getIncidents().length).toBe(incidentsBefore);
      expect(runtime.usf.serviceIsolation.getActiveQuarantines().length).toBe(quarantinesBefore);

      // Trigger remediation & re-verification loop
      const remRes = await fetch(`${baseUrl}/api/security/firewall/pentest/remediate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(remRes.status).toBe(200);
      const remData = (await remRes.json()) as any;
      expect(remData.report.trigger).toBe('REMEDIATION_REVERIFY');
      expect(remData.report.remediationActionsApplied.length).toBeGreaterThanOrEqual(3);
      expect(remData.report.overallStatus).toBe('HARDENED');

      // Telemetry snapshot exposes penetrationTestingSummary cleanly
      const telRes = await fetch(`${baseUrl}/api/security/firewall/telemetry`, {
        headers: authHeaders,
      });
      expect(telRes.status).toBe(200);
      const telData = (await telRes.json()) as any;
      expect(telData.penetrationTestingSummary.totalRunsCompleted).toBe(2);
      expect(telData.penetrationTestingSummary.latestRun.runId).toBe(remData.report.runId);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
