import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import {
  checkIpAuthRateLimit,
  nodeHmacSha1,
  resolvePromotionRequester,
  type AuthenticatedPrincipal,
} from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-preflight-audit-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Live-Unlock Preflight, 24/7 Profit Protection & Audit Security Remediations', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.CORS_ALLOWED_ORIGIN;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores spoofed X-Forwarded-For headers in IP auth rate limiting and prevents SoD requesterUid spoofing', () => {
    const bucket = `test-bucket-${crypto.randomBytes(4).toString('hex')}`;
    const makeMockReq = (forwardedFor: string): express.Request =>
      ({
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
        headers: { 'x-forwarded-for': forwardedFor },
        header: (name: string) =>
          name.toLowerCase() === 'x-forwarded-for' ? forwardedFor : undefined,
      }) as unknown as express.Request;

    // With maxRequests=3, attacker rotating x-forwarded-for still hits the 127.0.0.1 bucket on the 4th try
    expect(checkIpAuthRateLimit(makeMockReq('10.0.0.1'), bucket, 3, 60_000).allowed).toBe(true);
    expect(checkIpAuthRateLimit(makeMockReq('10.0.0.2'), bucket, 3, 60_000).allowed).toBe(true);
    expect(checkIpAuthRateLimit(makeMockReq('10.0.0.3'), bucket, 3, 60_000).allowed).toBe(true);
    const fourth = checkIpAuthRateLimit(makeMockReq('10.0.0.4'), bucket, 3, 60_000);
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterSec).toBeGreaterThanOrEqual(1);

    const adminPrincipal: AuthenticatedPrincipal = {
      uid: 'usr-admin-1',
      orgId: 'org-atlas-primary',
      email: 'admin@atlas.local',
      displayName: 'Admin',
      role: 'MASTER_ADMIN',
      roleLabel: 'Administrator',
      emailVerified: true,
      mfaEnabled: true,
      mfaVerified: true,
      authProvider: 'atlas_local',
      jti: 'jti-1',
      exp: Math.floor(Date.now() / 1000) + 3600,
      permissions: [],
    };
    const mockUsers = {
      'admin@atlas.local': {
        uid: 'usr-admin-1',
        orgId: 'org-atlas-primary',
        email: 'admin@atlas.local',
        displayName: 'Admin',
        role: 'MASTER_ADMIN' as const,
        passwordHash: 'x',
        emailVerified: true,
        mfaEnabled: true,
        mfaSecret: null,
        mfaPendingSecret: null,
        mfaBackupCodeHashes: [],
        createdAtIso: new Date().toISOString(),
        lastLoginIso: new Date().toISOString(),
      },
      'quant@atlas.local': {
        uid: 'usr-quant-7',
        orgId: 'org-atlas-primary',
        email: 'quant@atlas.local',
        displayName: 'Quant Analyst',
        role: 'QUANT_ANALYST' as const,
        passwordHash: 'x',
        emailVerified: true,
        mfaEnabled: false,
        mfaSecret: null,
        mfaPendingSecret: null,
        mfaBackupCodeHashes: [],
        createdAtIso: new Date().toISOString(),
        lastLoginIso: new Date().toISOString(),
      },
    };
    const mockAccessors = {
      getSigningSecret: () => 'sec',
      getUsers: () => mockUsers,
      setUser: () => {},
      getRevokedJtis: () => [],
      revokeJti: () => {},
      persist: () => {},
    };

    // Case 1: Caller tries to supply a fake requesterUid while referencing their own email -> bound back to principal.uid
    const selfSpoof = resolvePromotionRequester(
      adminPrincipal,
      { requesterUid: 'fake-other-uid', requesterEmail: 'admin@atlas.local' },
      mockAccessors
    );
    expect(selfSpoof.requesterUid).toBe('usr-admin-1');
    expect(selfSpoof.requesterEmail).toBe('admin@atlas.local');

    // Case 2: Caller references a registered user email -> binds to the canonical stored UID, not arbitrary supplied UID
    const lookupBind = resolvePromotionRequester(
      adminPrincipal,
      { requesterUid: 'spoofed-quant-uid', requesterEmail: 'quant@atlas.local' },
      mockAccessors
    );
    expect(lookupBind.requesterUid).toBe('usr-quant-7');
    expect(lookupBind.requesterEmail).toBe('quant@atlas.local');
  });

  it('serves always-on heartbeat telemetry, 24/7 profit-protection overview, runbook precheck enforcement, preflight suite, and CORS X-Requested-With', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Heartbeat telemetry includes Always-On Cloud Hosting configuration
      const hbRes = await fetch(`${baseUrl}/api/cloud/autonomy/heartbeat`);
      expect(hbRes.status).toBe(200);
      const hbJson = (await hbRes.json()) as {
        status: string;
        alwaysOnConfig: {
          minScaleRecommended: number;
          cpuThrottlingDisabled: boolean;
          schedulerKeepaliveManifest: string;
          keepaliveIntervalSeconds: number;
        };
      };
      expect(hbJson.status).toBe('alive');
      expect(hbJson.alwaysOnConfig.minScaleRecommended).toBe(1);
      expect(hbJson.alwaysOnConfig.cpuThrottlingDisabled).toBe(true);
      expect(hbJson.alwaysOnConfig.schedulerKeepaliveManifest).toBe(
        'deploy/cloud-scheduler-keepalive.yaml'
      );
      expect(hbJson.alwaysOnConfig.keepaliveIntervalSeconds).toBe(300);

      // 2. CORS preflight permits X-Requested-With for HttpOnly CSRF header checks
      const preflightCors = await fetch(`${baseUrl}/api/cloud/autonomy/overview`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://127.0.0.1:3000',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, X-Requested-With',
        },
      });
      expect(preflightCors.status).toBe(204);
      const allowHeaders = preflightCors.headers.get('access-control-allow-headers') ?? '';
      expect(allowHeaders.toLowerCase()).toContain('x-requested-with');

      // 3. Register Owner + verify MFA session
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Owner',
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

      // 4. Verify profit-protection telemetry & dual-lane summary on /api/cloud/autonomy/overview
      runtime.appendServerAudit({
        actor: 'ATLAS_PAPER_PROTECTOR',
        action: 'ATR_RATCHET_STOP_TIGHTENED',
        details: 'BTC/USD Long ratchet stop raised 63,500 -> 64,200 (2.0R locked)',
        plane: 'P4_EXECUTION',
      });
      runtime.appendServerAudit({
        actor: 'ATLAS_PAPER_PROTECTOR',
        action: 'PAPER_TAKE_PROFIT_TRIGGERED',
        details: 'ETH/USD target hit +$480.00',
        plane: 'P4_EXECUTION',
      });

      const overviewRes = await fetch(`${baseUrl}/api/cloud/autonomy/overview`, {
        headers: authHeaders,
      });
      expect(overviewRes.status).toBe(200);
      const overviewJson = (await overviewRes.json()) as {
        overview: {
          alwaysOnConfig: { schedulerKeepaliveManifest: string };
          profitProtectionSummary: {
            ratchetsTightenedCount: number;
            takeProfitTriggersCount: number;
            recentProtectionEvents: Array<{ action: string }>;
          };
          dualLaneSummary: { activeMicroLotsCount: number; activeLongTermLotsCount: number };
        };
      };
      expect(overviewJson.overview.alwaysOnConfig.schedulerKeepaliveManifest).toBe(
        'deploy/cloud-scheduler-keepalive.yaml'
      );
      expect(overviewJson.overview.profitProtectionSummary.ratchetsTightenedCount).toBeGreaterThanOrEqual(1);
      expect(overviewJson.overview.profitProtectionSummary.takeProfitTriggersCount).toBeGreaterThanOrEqual(1);
      expect(overviewJson.overview.dualLaneSummary).toBeDefined();

      // 5. Runbook verification refuses to blindly pass RB-01 before Chaos drills execute (returns 422 RUNBOOK_CHECK_FAILED)
      const rbFailRes = await fetch(
        `${baseUrl}/api/v1/production/phase3/runbooks/RB-01_KILL_SWITCH_TRIGGER_RECOVERY/verify`,
        { method: 'POST', headers: authHeaders }
      );
      expect(rbFailRes.status).toBe(422);
      const rbFailJson = (await rbFailRes.json()) as {
        data: null;
        error?: { code?: string };
      };
      expect(rbFailJson.data).toBeNull();
      expect(rbFailJson.error?.code).toBe('RUNBOOK_CHECK_FAILED');

      // 6. Live-Unlock Preflight Suite runs all 6 automated checks & 7 runbooks while leaving liveTradingUnlocked false
      const preflightRes = await fetch(`${baseUrl}/api/v1/production/phase3/preflight`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(preflightRes.status).toBe(200);
      const preflightJson = (await preflightRes.json()) as {
        data: {
          preflight: {
            automatedChecksPassedCount: number;
            automatedChecksTotalCount: number;
            verifiedRunbooksCount: number;
            totalRunbooksCount: number;
            liveTradingUnlocked: boolean;
            remainingHumanPrerequisites: string[];
          };
        };
      };
      expect(preflightJson.data.preflight.automatedChecksTotalCount).toBe(6);
      expect(preflightJson.data.preflight.automatedChecksPassedCount).toBe(6);
      expect(preflightJson.data.preflight.verifiedRunbooksCount).toBe(7);
      expect(preflightJson.data.preflight.totalRunbooksCount).toBe(7);
      expect(preflightJson.data.preflight.liveTradingUnlocked).toBe(false);
      expect(preflightJson.data.preflight.remainingHumanPrerequisites.length).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
