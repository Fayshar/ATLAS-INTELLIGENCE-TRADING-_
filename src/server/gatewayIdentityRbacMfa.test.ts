import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-gw-rbac-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Control Plane Gateway, Identity, RBAC & Step-Up TOTP MFA', () => {
  const tempDirs: string[] = [];
  const origEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...origEnv };
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces unauthenticated rejection, registration privilege-escalation guard, RBAC matrix, and unsafe-route blocking', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      expect((await fetch(`${baseUrl}/api/gateway/status`)).status).toBe(401);
      expect(
        (
          await fetch(`${baseUrl}/api/gateway/authorize`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ routeKey: 'system/telemetry' }),
          })
        ).status
      ).toBe(401);

      const escalateRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'escalate@atlas.local',
          displayName: 'Privilege Escalator',
          password: 'StrongPassword!123',
          role: 'OWNER',
        }),
      });
      expect(escalateRes.status).toBe(403);

      const viewerRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'viewer-gw@atlas.local',
          displayName: 'Desk Viewer',
          password: 'StrongPassword!123',
          role: 'VIEWER',
          orgId: 'org-kampala-desk',
        }),
      });
      expect(viewerRes.status).toBe(201);
      const viewerJson = (await viewerRes.json()) as {
        token: string;
        user: { uid: string; role: string };
      };
      expect(viewerJson.user.role).toBe('VIEWER');

      const viewerHeaders = {
        Authorization: `Bearer ${viewerJson.token}`,
        'Content-Type': 'application/json',
      };

      const statusRes = await fetch(`${baseUrl}/api/gateway/status`, { headers: viewerHeaders });
      expect(statusRes.status).toBe(200);
      const statusBody = (await statusRes.json()) as {
        success: boolean;
        liveOrderSubmissionEnabled: boolean;
        routes: Array<{ routeKey: string }>;
      };
      expect(statusBody.success).toBe(true);
      expect(statusBody.liveOrderSubmissionEnabled).toBe(false);
      expect(statusBody.routes.some((r) => r.routeKey === 'risk/kill-switch/reset')).toBe(true);

      // Blocked path traversal and unregistered routes
      expect(
        (await fetch(`${baseUrl}/api/gateway/proxy/..%2f..%2fetc/passwd`, { headers: viewerHeaders }))
          .status
      ).toBe(403);
      expect(
        (await fetch(`${baseUrl}/api/gateway/proxy/unallowlisted/route`, { headers: viewerHeaders }))
          .status
      ).toBe(403);

      // Viewer blocked from privileged execution route
      const deniedExec = await fetch(`${baseUrl}/api/gateway/proxy/paper/orders`, {
        method: 'POST',
        headers: viewerHeaders,
        body: JSON.stringify({}),
      });
      expect(deniedExec.status).toBe(403);
      const deniedJson = (await deniedExec.json()) as { error: string };
      expect(deniedJson.error).toBe('FORBIDDEN_ROLE');

      // Separation of duties and cross-tenant isolation enforced
      const policyCheck = await fetch(`${baseUrl}/api/gateway/authorize`, {
        method: 'POST',
        headers: viewerHeaders,
        body: JSON.stringify({
          permission: 'PORTFOLIO_READ',
          creatorId: viewerJson.user.uid,
          resourceOrgId: 'org-other-tenant',
        }),
      });
      expect(policyCheck.status).toBe(200);
      const checkJson = (await policyCheck.json()) as {
        allowed: boolean;
        checks: {
          separationOfDuties: { passed: boolean };
          tenantScope: { passed: boolean };
        };
      };
      expect(checkJson.allowed).toBe(false);
      expect(checkJson.checks.separationOfDuties.passed).toBe(false);
      expect(checkJson.checks.tenantScope.passed).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces RFC 6238 TOTP MFA step-up gates and signs X-Atlas-Gateway-Assertion for FastAPI upstream', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'gw-owner@atlas.local';

    // Mock FastAPI sidecar upstream verifying HMAC-SHA256 X-Atlas-Gateway-Assertion
    let receivedAssertion: string | null = null;
    let receivedPath: string | null = null;
    const mockFastApi = http.createServer((req, res) => {
      receivedAssertion = (req.headers['x-atlas-gateway-assertion'] as string) ?? null;
      receivedPath = req.url ?? null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, upstream: 'mock-fastapi', path: req.url }));
    });
    await new Promise<void>((resolve) => mockFastApi.listen(0, '127.0.0.1', () => resolve()));
    const fastApiPort = (mockFastApi.address() as { port: number }).port;
    process.env.FASTAPI_BASE_URL = `http://127.0.0.1:${fastApiPort}`;

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'gw-owner@atlas.local',
          displayName: 'Gateway Owner',
          password: 'OwnerStrongPassword!2026',
          role: 'TRADER',
        }),
      });
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as { token: string; user: { role: string } };
      expect(regJson.user.role).toBe('OWNER');

      // Step-up action denied before MFA enrollment
      const noMfaStepUp = await fetch(`${baseUrl}/api/gateway/proxy/risk/kill-switch/reset`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${regJson.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      expect(noMfaStepUp.status).toBe(403);
      expect(((await noMfaStepUp.json()) as { error: string }).error).toBe('STEP_UP_MFA_REQUIRED');

      // Enroll TOTP MFA
      const setupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${regJson.token}` },
      });
      const setupJson = (await setupRes.json()) as { secret: string };
      const totpCode = generateTotpCode(setupJson.secret, nodeHmacSha1);

      const verifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${regJson.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: totpCode }),
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = (await verifyRes.json()) as {
        token: string;
        backupCodes: string[];
      };
      expect(verifyJson.backupCodes).toHaveLength(8);

      // Login now requires MFA challenge + consumes single-use backup code
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'gw-owner@atlas.local',
          password: 'OwnerStrongPassword!2026',
        }),
      });
      const loginJson = (await loginRes.json()) as { mfaRequired: boolean; challengeToken: string };
      expect(loginJson.mfaRequired).toBe(true);

      const chalRes = await fetch(`${baseUrl}/api/auth/mfa/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: loginJson.challengeToken,
          code: verifyJson.backupCodes[0],
        }),
      });
      expect(chalRes.status).toBe(200);
      const chalJson = (await chalRes.json()) as { token: string; remainingBackupCodes: number };
      expect(chalJson.remainingBackupCodes).toBe(7);

      // Step-up proxy succeeds with valid TOTP header
      const stepUpOk = await fetch(`${baseUrl}/api/gateway/proxy/risk/kill-switch/reset`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${chalJson.token}`,
          'Content-Type': 'application/json',
          'X-Atlas-MFA-Code': generateTotpCode(setupJson.secret, nodeHmacSha1),
        },
        body: JSON.stringify({}),
      });
      expect(stepUpOk.status).toBe(200);
      expect(((await stepUpOk.json()) as { authorized: boolean }).authorized).toBe(true);

      // Proxy to FastAPI upstream emits verifiable HMAC-SHA256 gateway assertion
      const fastApiRes = await fetch(`${baseUrl}/api/gateway/proxy/intel/validate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${chalJson.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ strategy_id: 'STRAT-1', instrument_symbol: 'XAUUSD' }),
      });
      expect(fastApiRes.status).toBe(200);
      expect(receivedPath).toBe('/api/intel/validate');
      expect(receivedAssertion).toBeTruthy();

      const parts = receivedAssertion!.split('.');
      expect(parts).toHaveLength(3);
      const signingSecret = runtime.authAccessors.getSigningSecret();
      const expectedSig = crypto
        .createHmac('sha256', signingSecret)
        .update(`${parts[0]}.${parts[1]}`)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      expect(parts[2]).toBe(expectedSig);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await new Promise<void>((resolve) => mockFastApi.close(() => resolve()));
    }
  });
});
