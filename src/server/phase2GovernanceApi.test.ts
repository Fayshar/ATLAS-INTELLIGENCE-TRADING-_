import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-phase2-api-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Phase 2 Governance, CIEE, SMS, URA Export & Uganda Brokers Express API', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces RBAC, maker-checker dual control, step-up MFA, Phase 2 L3-L5 live lock, CIEE, SMS, URA CSV/PDF, and /api/v1 envelopes', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    try {
      // 1. Register Bootstrap Owner
      const ownerRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'ATLAS Primary Owner',
        }),
      });
      expect(ownerRes.status).toBe(201);
      const ownerJson = (await ownerRes.json()) as { token: string; user: { uid: string; role: string } };
      expect(ownerJson.user.role).toBe('OWNER');

      // 2. Register second operator as TRADER first, then promote to MASTER_ADMIN
      const adminRegRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'second-admin@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Second Master Admin',
          role: 'TRADER',
        }),
      });
      expect(adminRegRes.status).toBe(201);
      const adminRegJson = (await adminRegRes.json()) as { token: string; user: { uid: string } };

      // 3. Register a pure TRADER to verify MAS RBAC blocks
      const traderRegRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'pure-trader@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Pure Trader',
          role: 'TRADER',
        }),
      });
      expect(traderRegRes.status).toBe(201);
      const traderJson = (await traderRegRes.json()) as { token: string };

      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJson.token}`,
      };
      const traderHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderJson.token}`,
      };

      // Promote second user to MASTER_ADMIN & re-login for fresh token
      const promoteRes = await fetch(
        `${baseUrl}/api/auth/users/${encodeURIComponent(adminRegJson.user.uid)}/role`,
        {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ role: 'MASTER_ADMIN' }),
        }
      );
      expect(promoteRes.status).toBe(200);

      const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'second-admin@atlas.local',
          password: 'Atlas!StrongPassword99',
        }),
      });
      expect(adminLoginRes.status).toBe(200);
      const adminLoginJson = (await adminLoginRes.json()) as { token: string };
      const masterAdminHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminLoginJson.token}`,
      };

      // 4. Verify /api/v1/mas/overview RBAC (401 unauth, 403 trader, 200 owner with { data, meta, error })
      const unauthMas = await fetch(`${baseUrl}/api/v1/mas/overview`);
      expect(unauthMas.status).toBe(401);

      const traderMas = await fetch(`${baseUrl}/api/v1/mas/overview`, { headers: traderHeaders });
      expect(traderMas.status).toBe(403);

      const ownerMasRes = await fetch(`${baseUrl}/api/v1/mas/overview`, { headers: ownerHeaders });
      expect(ownerMasRes.status).toBe(200);
      const ownerMasV1 = (await ownerMasRes.json()) as {
        data: { modules: unknown[]; state: { autonomyLevel: string; liveTradingEnabled: boolean } };
        meta: { requestId: string; asof: string; schemaVersion: string };
        error: null;
      };
      expect(ownerMasV1.meta.schemaVersion).toBe('1.0');
      expect(ownerMasV1.error).toBeNull();
      expect(ownerMasV1.data.modules).toHaveLength(10);
      expect(ownerMasV1.data.state.autonomyLevel).toBe('L0_SHADOW_PAPER');
      expect(ownerMasV1.data.state.liveTradingEnabled).toBe(false);

      // 5. Propose MAS action as OWNER, block self-approval, block missing MFA, approve as MASTER_ADMIN
      const proposeRes = await fetch(`${baseUrl}/api/mas/actions`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          moduleId: 'GOVERNANCE_POLICY',
          actionType: 'POLICY_CHANGE',
          summary: 'Verify dual-control Phase 2 cost threshold',
        }),
      });
      expect(proposeRes.status).toBe(201);
      const proposeJson = (await proposeRes.json()) as { action: { actionId: string } };
      const actionId = proposeJson.action.actionId;

      const selfApproveRes = await fetch(
        `${baseUrl}/api/mas/actions/${encodeURIComponent(actionId)}/review`,
        {
          method: 'POST',
          headers: { ...ownerHeaders, 'x-step-up-verified': 'true' },
          body: JSON.stringify({ decision: 'APPROVE', stepUpVerified: true }),
        }
      );
      expect(selfApproveRes.status).toBe(403);
      const selfApproveJson = (await selfApproveRes.json()) as { error: string };
      expect(selfApproveJson.error).toBe('SELF_APPROVAL_BLOCKED');

      // Even if a caller spoofs x-step-up-verified / stepUpVerified without MFA enrollment, step-up MUST reject
      const spoofedMissingMfaRes = await fetch(
        `${baseUrl}/api/mas/actions/${encodeURIComponent(actionId)}/review`,
        {
          method: 'POST',
          headers: { ...masterAdminHeaders, 'x-step-up-verified': 'true' },
          body: JSON.stringify({ decision: 'APPROVE', stepUpVerified: true }),
        }
      );
      expect(spoofedMissingMfaRes.status).toBe(403);
      const spoofedMissingMfaJson = (await spoofedMissingMfaRes.json()) as { error: string };
      expect(spoofedMissingMfaJson.error).toBe('MFA_STEP_UP_REQUIRED');

      // Enroll real TOTP MFA on second-admin and verify approval succeeds with real code
      const adminMfaSetup = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: masterAdminHeaders,
      });
      const { secret: adminSecret } = (await adminMfaSetup.json()) as { secret: string };
      const adminVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: masterAdminHeaders,
        body: JSON.stringify({ code: generateTotpCode(adminSecret, nodeHmacSha1) }),
      });
      expect(adminVerifyRes.status).toBe(200);
      const adminVerifiedJson = (await adminVerifyRes.json()) as { token: string };
      const masterAdminMfaHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminVerifiedJson.token}`,
      };

      const approveOkRes = await fetch(
        `${baseUrl}/api/mas/actions/${encodeURIComponent(actionId)}/review`,
        {
          method: 'POST',
          headers: masterAdminMfaHeaders,
          body: JSON.stringify({
            decision: 'APPROVE',
            totpCode: generateTotpCode(adminSecret, nodeHmacSha1),
          }),
        }
      );
      expect(approveOkRes.status).toBe(200);
      const approveOkJson = (await approveOkRes.json()) as { action: { status: string } };
      expect(approveOkJson.action.status).toBe('EXECUTED');

      // 6. Phase 2 Autonomy Guard: un-enrolled owner spoofing header fails 403 MFA_STEP_UP_REQUIRED;
      // after TOTP enrollment, L3-L5 hard-locked and L2 permitted
      const spoofedAutonomyRes = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: { ...ownerHeaders, 'x-step-up-verified': 'true' },
        body: JSON.stringify({ targetLevel: 'L2_GUARDED_PAPER_AUTO', stepUpVerified: true }),
      });
      expect(spoofedAutonomyRes.status).toBe(403);
      const spoofedAutonomyJson = (await spoofedAutonomyRes.json()) as { error: string };
      expect(spoofedAutonomyJson.error).toBe('MFA_STEP_UP_REQUIRED');

      const ownerMfaSetup = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: ownerHeaders,
      });
      const { secret: ownerSecret } = (await ownerMfaSetup.json()) as { secret: string };
      const ownerVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ code: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(ownerVerifyRes.status).toBe(200);
      const ownerVerifiedJson = (await ownerVerifyRes.json()) as { token: string };
      const ownerMfaHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerVerifiedJson.token}`,
      };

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

      const l2Res = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: ownerMfaHeaders,
        body: JSON.stringify({
          targetLevel: 'L2_GUARDED_PAPER_AUTO',
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(l2Res.status).toBe(200);
      const l2Json = (await l2Res.json()) as { state: { autonomyLevel: string; liveTradingEnabled: boolean } };
      expect(l2Json.state.autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
      expect(l2Json.state.liveTradingEnabled).toBe(false);

      // 7. SMS Overview & Evaluate
      const smsOverRes = await fetch(`${baseUrl}/api/sms/overview`, { headers: ownerHeaders });
      expect(smsOverRes.status).toBe(200);
      const smsOverJson = (await smsOverRes.json()) as {
        reports: Array<{ dimensions: unknown[]; driftDetectors: unknown[] }>;
      };
      expect(smsOverJson.reports.length).toBeGreaterThanOrEqual(4);
      expect(smsOverJson.reports[0].dimensions).toHaveLength(9);
      expect(smsOverJson.reports[0].driftDetectors).toHaveLength(7);

      const smsEvalRes = await fetch(`${baseUrl}/api/sms/evaluate`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ symbol: 'EURUSD', assetClass: 'FOREX', realizedSharpe: 1.55 }),
      });
      expect(smsEvalRes.status).toBe(200);

      // 8. CIEE Dossier & 11-Step Pipeline
      const cieeGetRes = await fetch(`${baseUrl}/api/ciee/dossier?symbol=BTC/USD&timeframe=1H`, {
        headers: ownerHeaders,
      });
      expect(cieeGetRes.status).toBe(200);
      const cieeGetJson = (await cieeGetRes.json()) as {
        families: unknown[];
        latestDecision: { steps: unknown[]; executionPosture: string };
      };
      expect(cieeGetJson.families).toHaveLength(15);
      expect(cieeGetJson.latestDecision.steps).toHaveLength(11);
      expect(['SHADOW_ONLY', 'ABSTAIN']).toContain(cieeGetJson.latestDecision.executionPosture);

      const cieeEvalRes = await fetch(`${baseUrl}/api/ciee/evaluate`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '1H' }),
      });
      expect(cieeEvalRes.status).toBe(200);

      // 9. URA Tax Ledger JSON / CSV / Valid PDF-1.4 Binary
      const uraJsonRes = await fetch(`${baseUrl}/api/ura/ledger?usdUgxRate=3720`, {
        headers: ownerHeaders,
      });
      expect(uraJsonRes.status).toBe(200);

      const uraCsvRes = await fetch(`${baseUrl}/api/ura/export.csv?usdUgxRate=3720`, {
        headers: ownerHeaders,
      });
      expect(uraCsvRes.status).toBe(200);
      expect(uraCsvRes.headers.get('content-type')).toContain('text/csv');
      const csvText = await uraCsvRes.text();
      expect(csvText).toContain('Timestamp EAT (UTC+3)');

      const uraPdfRes = await fetch(`${baseUrl}/api/ura/export.pdf?usdUgxRate=3720`, {
        headers: ownerHeaders,
      });
      expect(uraPdfRes.status).toBe(200);
      expect(uraPdfRes.headers.get('content-type')).toContain('application/pdf');
      const pdfBytes = Buffer.from(await uraPdfRes.arrayBuffer());
      const pdfStr = pdfBytes.toString('latin1');
      expect(pdfStr.startsWith('%PDF-1.4')).toBe(true);
      expect(pdfStr.trimEnd().endsWith('%%EOF')).toBe(true);

      // 10. Uganda Broker Institutional Hierarchy & totalApproved === 8 Invariant
      const ugRes = await fetch(`${baseUrl}/api/brokers/personal-uganda`, {
        headers: ownerHeaders,
      });
      expect(ugRes.status).toBe(200);
      const ugJson = (await ugRes.json()) as {
        providers: Array<{
          providerId: string;
          recommendedRole: string;
          p2pMobileMoneyProhibited: boolean;
        }>;
      };
      expect(ugJson.providers).toHaveLength(9);
      const ibkr = ugJson.providers.find((p) => p.providerId === 'IBKR');
      expect(ibkr?.recommendedRole).toBe('PRIMARY_INSTITUTIONAL_RAIL');
      const binance = ugJson.providers.find((p) => p.providerId === 'BINANCE_GLOBAL');
      expect(binance?.p2pMobileMoneyProhibited).toBe(true);

      const brokerStatusRes = await fetch(`${baseUrl}/api/brokers/status`, {
        headers: ownerHeaders,
      });
      expect(brokerStatusRes.status).toBe(200);
      const brokerStatus = (await brokerStatusRes.json()) as {
        summary: { totalApproved: number; liveOrderSubmissionEnabled: boolean };
      };
      expect(brokerStatus.summary.totalApproved).toBe(8);
      expect(brokerStatus.summary.liveOrderSubmissionEnabled).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
