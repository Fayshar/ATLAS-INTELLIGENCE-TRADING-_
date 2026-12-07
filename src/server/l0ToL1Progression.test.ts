import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-l0-l1-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('ATLAS L0 Completion & Governed L1 Progression Workflow', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies 7-item L0 checklist, enforces RBAC & MFA step-up, completes L0 prerequisites, promotes to L1, and keeps live trading locked', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    try {
      // 1. Register Bootstrap OWNER and a TRADER
      const ownerReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'ATLAS Primary Owner',
        }),
      });
      expect(ownerReg.status).toBe(201);
      const ownerJson = (await ownerReg.json()) as { token: string; user: { uid: string; role: string } };
      expect(ownerJson.user.role).toBe('OWNER');

      const traderReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'trader@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Pure Trader',
          role: 'TRADER',
        }),
      });
      expect(traderReg.status).toBe(201);
      const traderJson = (await traderReg.json()) as { token: string };

      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJson.token}`,
      };
      const traderHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderJson.token}`,
      };

      // 2. Inspect initial L0 checklist (starts at L0_SHADOW_PAPER with 7 tracked items)
      const initialRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/l0-checklist`, {
        headers: ownerHeaders,
      });
      expect(initialRes.status).toBe(200);
      const initialV1 = (await initialRes.json()) as {
        data: {
          checklist: {
            currentAutonomyLevel: string;
            targetAutonomyLevel: string;
            l1Progressed: boolean;
            items: Array<{ id: string; passed: boolean }>;
          };
        };
      };
      expect(initialV1.data.checklist.currentAutonomyLevel).toBe('L0_SHADOW_PAPER');
      expect(initialV1.data.checklist.targetAutonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(initialV1.data.checklist.l1Progressed).toBe(false);
      expect(initialV1.data.checklist.items).toHaveLength(7);

      // 3. Enforce 401 unauthenticated, 403 TRADER RBAC, and 403 MFA_STEP_UP_REQUIRED
      const unauthProgress = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(unauthProgress.status).toBe(401);

      const traderProgress = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({}),
      });
      expect(traderProgress.status).toBe(403);

      const noMfaProgress = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: { ...ownerHeaders, 'x-step-up-verified': 'true' },
        body: JSON.stringify({ stepUpVerified: true }),
      });
      expect(noMfaProgress.status).toBe(403);
      const noMfaJson = (await noMfaProgress.json()) as { error: { code: string } | string };
      expect(JSON.stringify(noMfaJson)).toContain('MFA_STEP_UP_REQUIRED');

      // 4. Enroll real TOTP MFA on OWNER
      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: ownerHeaders,
      });
      expect(mfaSetupRes.status).toBe(200);
      const { secret: ownerSecret } = (await mfaSetupRes.json()) as { secret: string };

      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ code: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const verifiedJson = (await mfaVerifyRes.json()) as { token: string };
      const ownerMfaHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${verifiedJson.token}`,
      };

      // 5. Execute governed L0 completion & L0 -> L1 promotion
      const progressRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(progressRes.status).toBe(200);
      const progressV1 = (await progressRes.json()) as {
        data: {
          success: boolean;
          alreadyProgressed: boolean;
          checklist: {
            currentAutonomyLevel: string;
            allL0PrerequisitesPassed: boolean;
            l1Progressed: boolean;
            items: Array<{ id: string; passed: boolean }>;
          };
          overview: {
            autonomyLevel: string;
            liveTradingEnabled: boolean;
          };
          adr: { adrId: string; fromLevel: string; toLevel: string; decision: string };
          version: { versionId: string };
        };
      };
      expect(progressV1.data.success).toBe(true);
      expect(progressV1.data.alreadyProgressed).toBe(false);
      expect(progressV1.data.checklist.allL0PrerequisitesPassed).toBe(true);
      expect(progressV1.data.checklist.l1Progressed).toBe(true);
      expect(progressV1.data.checklist.currentAutonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(progressV1.data.checklist.items.every((item) => item.passed)).toBe(true);
      expect(progressV1.data.overview.autonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(progressV1.data.overview.liveTradingEnabled).toBe(false);
      expect(progressV1.data.adr.fromLevel).toBe('L0_SHADOW_PAPER');
      expect(progressV1.data.adr.toLevel).toBe('L1_ASSISTED_COPILOT');

      // 6. Verify persisted overview & idempotent re-run at L1
      const overviewRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/overview`, {
        headers: ownerMfaHeaders,
      });
      expect(overviewRes.status).toBe(200);
      const overviewV1 = (await overviewRes.json()) as {
        data: {
          overview: { autonomyLevel: string; liveTradingEnabled: boolean };
          l0Checklist: { l1Progressed: boolean; allL0PrerequisitesPassed: boolean };
        };
      };
      expect(overviewV1.data.overview.autonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(overviewV1.data.overview.liveTradingEnabled).toBe(false);
      expect(overviewV1.data.l0Checklist.l1Progressed).toBe(true);

      const repeatRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(repeatRes.status).toBe(200);
      const repeatJson = (await repeatRes.json()) as { data: { alreadyProgressed: boolean } };
      expect(repeatJson.data.alreadyProgressed).toBe(true);

      // 7. Verify L3_SUPERVISED_LIVE remains strictly locked
      const l3Res = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          targetLevel: 'L3_SUPERVISED_LIVE',
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(l3Res.status).toBe(403);
      const l3Json = (await l3Res.json()) as { error: string };
      expect(l3Json.error).toBe('PHASE2_LIVE_LOCKED');
    } finally {
      server.close();
    }
  });
});
