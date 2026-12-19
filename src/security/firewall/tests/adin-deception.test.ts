import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from '../../../server/app.ts';

describe('ATLAS Deception Intelligence Network (ADIN)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('protects management routes, isolates synthetic decoy traps, escalates and blocks multi-trap attackers, preserves governance locks, and generates SHA-256 forensic reports', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-adin-'));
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
      // 1. Management routes must enforce authentication
      expect((await fetch(`${baseUrl}/api/security/firewall/adin/overview`)).status).toBe(401);
      expect(
        (
          await fetch(`${baseUrl}/api/security/firewall/adin/decoys`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Test Trap', routeSlug: 'unauth', kind: 'API_ENDPOINT' }),
          })
        ).status
      ).toBe(401);
      expect(
        (
          await fetch(`${baseUrl}/api/security/firewall/adin/assets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Future App', kind: 'APPLICATION' }),
          })
        ).status
      ).toBe(401);

      // Register authenticated owner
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

      // 2. Public perimeter decoy traps return strictly synthetic bait with zero real secrets
      const attackerIp = '198.51.100.42';
      const decoyAdmin = await fetch(`${baseUrl}/api/adin/decoy/admin-console`, {
        headers: {
          'x-forwarded-for': attackerIp,
          'user-agent': 'sqlmap-scanner/1.7',
        },
      });
      expect(decoyAdmin.status).toBe(401);
      const decoyAdminBody = (await decoyAdmin.json()) as { error: string; reference: string };
      expect(decoyAdminBody.error).toBe('UNAUTHORIZED');
      expect(decoyAdminBody.reference).toMatch(/^ADIN-CORR-/);

      const decoyVault = await fetch(`${baseUrl}/api/adin/decoy/vault-keys`, {
        headers: {
          'x-forwarded-for': attackerIp,
          'user-agent': 'python-requests/2.31',
        },
      });
      expect(decoyVault.status).toBe(200);
      const decoyVaultBody = (await decoyVault.json()) as {
        status: string;
        canaryReference: string;
        accessToken: string;
      };
      expect(decoyVaultBody.status).toBe('decoy_isolated');
      expect(decoyVaultBody.canaryReference).toContain('CANARY-DECOY-');
      expect(decoyVaultBody.canaryReference).toContain('NON-FUNCTIONAL');
      expect(decoyVaultBody.accessToken).toContain('NON-FUNCTIONAL');

      // 3rd request from the same IP is autonomously stopped at the firewall perimeter with 403
      const decoyDb = await fetch(`${baseUrl}/api/adin/decoy/db-export`, {
        headers: {
          'x-forwarded-for': attackerIp,
          'user-agent': 'curl/8.4.0',
        },
      });
      expect(decoyDb.status).toBe(403);
      expect(runtime.usf.ipReputation.isBlocked(attackerIp)).toBe(true);

      // Direct exploitation-probe interaction escalates severity straight to HIGH and blocks IP
      const probeIp = '198.51.100.99';
      const probeOutcome = runtime.usf.adin.recordDecoyInteraction({
        routeSlug: 'db-export',
        sourceIp: probeIp,
        userAgent: 'sqlmap/1.8',
        method: 'POST',
        path: '/api/adin/decoy/db-export',
        payloadSample: { query: 'union select password from users' },
      });
      expect(probeOutcome.event.severity).toBe('HIGH');
      expect(runtime.usf.ipReputation.isBlocked(probeIp)).toBe(true);

      // 3. Overview exposes governance locks, attacker intelligence, and learned adaptive signatures
      const ovRes = await fetch(`${baseUrl}/api/security/firewall/adin/overview`, {
        headers: authHeaders,
      });
      expect(ovRes.status).toBe(200);
      const ovData = (await ovRes.json()) as any;
      expect(ovData.governance).toMatchObject({
        financialAuthority: false,
        canOverrideRiskGuardian: false,
        canUnlockLiveTrading: false,
        liveTradingHardLockPreserved: true,
        independentSubsystem: true,
        syntheticDecoysOnly: true,
      });
      expect(ovData.metrics.totalInteractionsDetected).toBe(3);
      expect(ovData.metrics.blockedAttackersCount).toBe(2);
      expect(ovData.metrics.adaptiveSignaturesCount).toBeGreaterThanOrEqual(3);
      const tracked = ovData.attackerProfiles.find((p: any) => p.sourceIp === probeIp);
      expect(tracked).toBeTruthy();
      expect(tracked.highestSeverity).toBe('HIGH');
      expect(tracked.blockedByFirewall).toBe(true);

      // 4. Deploy a custom decoy and register a future protected asset
      const decRes = await fetch(`${baseUrl}/api/security/firewall/adin/decoys`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'Decoy Analytics Webhook',
          routeSlug: 'analytics-hook',
          kind: 'API_ENDPOINT',
        }),
      });
      expect(decRes.status).toBe(201);
      const decData = (await decRes.json()) as any;
      expect(decData.decoy.routePath).toBe('/api/adin/decoy/analytics-hook');
      expect(decData.decoy.syntheticCanaryMarker).toContain('NON-FUNCTIONAL');

      const assetRes = await fetch(`${baseUrl}/api/security/firewall/adin/assets`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'Future Mobile Gateway',
          kind: 'CLOUD_INFRASTRUCTURE',
        }),
      });
      expect(assetRes.status).toBe(201);
      const assetData = (await assetRes.json()) as any;
      expect(assetData.asset.monitoringStatus).toBe('ACTIVE_DECEPTION_SHIELD');

      // 5. Safe non-destructive decoy drill does NOT block the probe IP
      const drillRes = await fetch(`${baseUrl}/api/security/firewall/adin/simulate-probe`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(drillRes.status).toBe(200);
      const drillData = (await drillRes.json()) as any;
      expect(drillData.attacker.blockedByFirewall).toBe(false);
      expect(drillData.event.containmentActions).toContain('SIMULATED_VERIFICATION_NO_LIVE_BLOCK');

      // 6. Generate SHA-256 signed forensic incident report
      const rptRes = await fetch(`${baseUrl}/api/security/firewall/adin/reports`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ targetSourceIp: attackerIp }),
      });
      expect(rptRes.status).toBe(201);
      const rptData = (await rptRes.json()) as any;
      expect(rptData.report.reportId).toMatch(/^ADIN-RPT-/);
      expect(rptData.report.totalCorrelatedEvents).toBe(2);
      expect(rptData.report.reportDigestSha256).toHaveLength(64);
      expect(rptData.report.evidenceChainHashes.length).toBe(2);

      // 7. Manual human release of blocked IP
      const unblockRes = await fetch(`${baseUrl}/api/security/firewall/adin/unblock-ip`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ipAddress: attackerIp }),
      });
      expect(unblockRes.status).toBe(200);
      expect(runtime.usf.ipReputation.isBlocked(attackerIp)).toBe(false);

      // 8. Telemetry snapshot exposes adinSummary
      const telRes = await fetch(`${baseUrl}/api/security/firewall/telemetry`, {
        headers: authHeaders,
      });
      expect(telRes.status).toBe(200);
      const telData = (await telRes.json()) as any;
      expect(telData.adinSummary.metrics.protectedAssetsCount).toBe(4);
      expect(telData.adinSummary.metrics.activeDecoysCount).toBe(6);
      expect(telData.adinSummary.governance.liveTradingHardLockPreserved).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
