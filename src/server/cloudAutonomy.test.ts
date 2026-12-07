import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { appendSystemConfigVersion } from '../domain/masGovernance.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';
import { evaluateAndEnforceCloudWatchdog } from './services/cloudAutonomyService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cloud-autonomy-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Cloud Autonomy Control Plane API, MCDE Loop Integration & Standalone Cloud Readiness', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_CLOUD_STANDALONE;
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires MCDE + SMC into autopilot cycle, enforces L3+ lock, auto-demotes on kill switch, and supports /api/ready standalone cloud mode', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      // 1. Standalone Cloud readiness reports 200 ready without requiring FastAPI sidecar
      const readyRes = await fetch(`${baseUrl}/api/ready`);
      expect(readyRes.status).toBe(200);
      const readyJson = (await readyRes.json()) as {
        ready: boolean;
        checks: { cloudStandaloneMode: boolean; liveOrderSubmissionDisabled: boolean };
      };
      expect(readyJson.ready).toBe(true);
      expect(readyJson.checks.cloudStandaloneMode).toBe(true);
      expect(readyJson.checks.liveOrderSubmissionDisabled).toBe(true);

      // 2. Register Owner + enroll MFA for step-up protected routes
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
      const regJson = (await regRes.json()) as { token: string };
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: ownerHeaders,
      });
      const { secret } = (await mfaSetupRes.json()) as { secret: string };
      const totp = generateTotpCode(secret, nodeHmacSha1);
      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ code: totp }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const mfaJson = (await mfaVerifyRes.json()) as { token: string };
      const authedHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mfaJson.token}`,
      };

      // 3. Public keepalive/heartbeat probe verifies background daemon runs even with 0 connected browser clients
      const hbRes = await fetch(`${baseUrl}/api/cloud/autonomy/heartbeat`);
      expect(hbRes.status).toBe(200);
      const hbJson = (await hbRes.json()) as {
        status: string;
        continuousBackgroundMode: boolean;
        keepRunningWhenClientOffline: boolean;
        connectedClientsCount: number;
        runningWhileClientsOffline: boolean;
      };
      expect(hbJson.status).toBe('alive');
      expect(hbJson.continuousBackgroundMode).toBe(true);
      expect(hbJson.keepRunningWhenClientOffline).toBe(true);
      expect(hbJson.connectedClientsCount).toBe(0);
      expect(hbJson.runningWhileClientsOffline).toBe(true);

      // 4. Supervised cycle triggers MCDE + SMC + Risk Guardian wiring and populates mcdeSnapshots + backgroundDaemon
      const cycleRes = await fetch(`${baseUrl}/api/cloud/autonomy/cycle`, {
        method: 'POST',
        headers: authedHeaders,
        body: JSON.stringify({ targetSymbol: 'BTC/USD' }),
      });
      expect(cycleRes.status).toBe(200);
      const cycleJson = (await cycleRes.json()) as {
        success: boolean;
        overview: {
          autopilotState: { cycleCount: number };
          mcdeSnapshots: Array<{ symbol: string; atr14: number; dataIntegrityPassed: boolean }>;
          posture: { hostingTopology: string; liveExecutionLocked: boolean };
          backgroundDaemon: {
            active: boolean;
            keepRunningWhenClientOffline: boolean;
            runningWhileClientsOffline: boolean;
            noRestartPersistence: boolean;
          };
        };
      };
      expect(cycleJson.success).toBe(true);
      const savedCycleCount = cycleJson.overview.autopilotState.cycleCount;
      expect(savedCycleCount).toBeGreaterThanOrEqual(1);
      expect(cycleJson.overview.mcdeSnapshots.some((s) => s.symbol === 'BTC/USD' && s.atr14 > 0)).toBe(
        true
      );
      expect(cycleJson.overview.posture.hostingTopology).toBe('CLOUD_RUN_STANDALONE');
      expect(cycleJson.overview.posture.liveExecutionLocked).toBe(true);
      expect(cycleJson.overview.backgroundDaemon.active).toBe(true);
      expect(cycleJson.overview.backgroundDaemon.keepRunningWhenClientOffline).toBe(true);
      expect(cycleJson.overview.backgroundDaemon.runningWhileClientsOffline).toBe(true);
      expect(cycleJson.overview.backgroundDaemon.noRestartPersistence).toBe(true);

      // 5. Policy endpoint toggles autoDemoteOnBreach, keepRunningWhenClientOffline & enabled cleanly
      const policyRes = await fetch(`${baseUrl}/api/cloud/autonomy/policy`, {
        method: 'POST',
        headers: authedHeaders,
        body: JSON.stringify({
          enabled: true,
          activeTradingMode: 'AUTO',
          autoDemoteOnBreach: true,
          keepRunningWhenClientOffline: true,
        }),
      });
      expect(policyRes.status).toBe(200);
      const policyJson = (await policyRes.json()) as {
        success: boolean;
        overview: {
          cloudAutonomyState: { keepRunningWhenClientOffline: boolean };
        };
      };
      expect(policyJson.overview.cloudAutonomyState.keepRunningWhenClientOffline).toBe(true);

      // 6. Promotion to L3_SUPERVISED_LIVE remains blocked when ATLAS_LIVE_TRADING_ENABLED !== 'true'
      const promoteRes = await fetch(`${baseUrl}/api/cloud/autonomy/promote`, {
        method: 'POST',
        headers: authedHeaders,
        body: JSON.stringify({ targetLevel: 'L3_SUPERVISED_LIVE' }),
      });
      expect([403, 422]).toContain(promoteRes.status);
      const promoteJson = (await promoteRes.json()) as { success: boolean; error: string };
      expect(promoteJson.success).toBe(false);

      // 7. Watchdog auto-demotes from L2 to L0 when Kill Switch is triggered
      const masState = runtime.getMasGovernanceState();
      const { state: l2Mas } = appendSystemConfigVersion(masState, {
        authoredBy: 'TEST',
        approvedBy: 'TEST',
        summary: 'Set L2 for watchdog demotion test',
        patch: { autonomyLevel: 'L2_GUARDED_PAPER_AUTO' },
      });
      runtime.setMasGovernanceState(l2Mas);
      runtime.triggerKillSwitchSafely({ actor: 'TEST', reason: 'Simulated risk breach' });

      const wdResult = evaluateAndEnforceCloudWatchdog(runtime);
      expect(wdResult.demoted).toBe(true);
      expect(wdResult.demotedFrom).toBe('L2_GUARDED_PAPER_AUTO');
      expect(wdResult.demotedTo).toBe('L0_SHADOW_PAPER');
      expect(runtime.getMasGovernanceState().autonomyLevel).toBe('L0_SHADOW_PAPER');

      // 8. Durable state resumes cleanly across server instances (no restart reset to zero)
      runtime.persistServerState();
      const restored = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
      expect(restored.runtime.autopilotState.cycleCount).toBe(savedCycleCount);
      expect(restored.runtime.cloudAutonomyState.keepRunningWhenClientOffline).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
