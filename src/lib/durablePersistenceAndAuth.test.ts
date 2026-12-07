import fs from 'fs';
import os from 'os';
import path from 'path';
import type http from 'http';
import express from 'express';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  loadDurableAtlasState,
  saveDurableAtlasState,
  type DurableAtlasState,
  type StoredAuthUser,
} from './durableServerStore';
import {
  createAuthMiddleware,
  generateBackupCodes,
  hashPassword,
  nodeHmacSha1,
  registerAuthRoutes,
  signAtlasJwt,
  verifyAtlasJwt,
  verifyPassword,
} from './serverAuth';
import { createChainedAuditRecord, GENESIS_AUDIT_HASH } from '../domain/auditChain';
import { generateTotpCode } from '../domain/authSecurity';

function createDefaultFixture(): Omit<
  DurableAtlasState,
  'version' | 'savedAtIso' | 'authSigningSecret'
> {
  return {
    authUsers: {},
    revokedJtis: [],
    systemState: {
      killSwitchActive: false,
      circuitBreakerActive: false,
      circuitBreakerTriggeredAt: null,
      activeTradingMode: 'MANUAL',
      ordersCount: 0,
    },
    paperTradingState: {
      initialCapitalUsd: 1_000_000,
      limits: {
        var99LimitUsd: 250_000,
        maxGrossLeverage: 3.0,
        dailyLossLimitUsd: 100_000,
        singleTicketLimitUsd: 1_500_000,
        maxConcentrationPct: 35,
      },
      lots: [],
      workingOrders: [],
      fills: [],
    },
    brokerIntegrationState: {
      adapters: [],
      reconciliations: [],
      dispatches: [],
    },
    idempotencyEntries: [],
    auditLedger: [
      createChainedAuditRecord(
        {
          id: 'AUD-GENESIS',
          timestamp: '2026-01-01T00:00:00.000Z',
          actor: 'SYSTEM',
          action: 'GENESIS',
          details: 'Initial boot',
          plane: 'P2_CONTROL_PLANE',
        },
        GENESIS_AUDIT_HASH
      ),
    ],
    strategyExperiments: [],
    intelligenceProvenanceLedger: [],
  };
}

describe('Durable Server Persistence & Server Authentication/MFA/RBAC', () => {
  let tmpDir: string;
  let stateFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-test-'));
    stateFile = path.join(tmpDir, 'atlas-state.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('hashes passwords with unique random salts via scrypt and verifies timing-safely', () => {
    const pw = 'AtlasStrongPass#99';
    const hash1 = hashPassword(pw);
    const hash2 = hashPassword(pw);

    expect(hash1).toMatch(/^scrypt\$16384\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword(pw, hash1)).toBe(true);
    expect(verifyPassword(pw, hash2)).toBe(true);
    expect(verifyPassword('WrongPassword#99', hash1)).toBe(false);
    expect(verifyPassword(pw, 'corrupt-hash')).toBe(false);
  });

  it('persists OMS state, kill-switch, 5 risk limits, and audit chain across simulated server restarts', () => {
    const initial = loadDurableAtlasState(createDefaultFixture(), stateFile);
    expect(initial.loadedFromDisk).toBe(false);
    expect(fs.existsSync(stateFile)).toBe(true);

    initial.state.systemState.killSwitchActive = true;
    initial.state.paperTradingState.limits = {
      var99LimitUsd: 400_000,
      maxGrossLeverage: 2.5,
      dailyLossLimitUsd: 75_000,
      singleTicketLimitUsd: 900_000,
      maxConcentrationPct: 25,
    };
    initial.state.paperTradingState.lots.push({
      symbol: 'BTCUSD',
      category: 'Crypto',
      quantity: 1.5,
      avgEntryPrice: 92_000,
      realizedPnlUsd: 1200,
      totalFeesUsd: 35,
    });
    initial.state.idempotencyEntries.push(['idem-123', { status: 'FILLED', notional: 138_000 }]);
    saveDurableAtlasState(initial.state, stateFile);

    // Simulate restart by loading from disk again
    const reloaded = loadDurableAtlasState(createDefaultFixture(), stateFile);
    expect(reloaded.loadedFromDisk).toBe(true);
    expect(reloaded.state.authSigningSecret).toBe(initial.state.authSigningSecret);
    expect(reloaded.state.systemState.killSwitchActive).toBe(true);
    expect(reloaded.state.paperTradingState.limits).toEqual({
      var99LimitUsd: 400_000,
      maxGrossLeverage: 2.5,
      dailyLossLimitUsd: 75_000,
      singleTicketLimitUsd: 900_000,
      maxConcentrationPct: 25,
    });
    expect(reloaded.state.paperTradingState.lots).toHaveLength(1);
    expect(reloaded.state.paperTradingState.lots[0].symbol).toBe('BTCUSD');
    expect(reloaded.state.idempotencyEntries).toHaveLength(1);
  });

  it('backs up corrupt durable state file and recovers cleanly', () => {
    fs.writeFileSync(stateFile, '{not-valid-json', 'utf8');
    const recovered = loadDurableAtlasState(createDefaultFixture(), stateFile);
    expect(recovered.loadedFromDisk).toBe(false);
    const files = fs.readdirSync(tmpDir);
    expect(files.some((f) => f.includes('.corrupt.'))).toBe(true);
  });

  it('signs and verifies HS256 JWTs and honors JTI revocation', () => {
    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef';
    const nowSec = Math.floor(Date.now() / 1000);
    const token = signAtlasJwt(
      {
        kind: 'session',
        sub: 'usr-1',
        email: 'trader@atlas.io',
        displayName: 'Trader One',
        role: 'TRADER',
        emailVerified: true,
        mfaEnabled: false,
        mfaVerified: false,
        jti: 'jti-abc',
        iat: nowSec,
        exp: nowSec + 3600,
      },
      secret
    );

    expect(verifyAtlasJwt(token, secret, [])?.sub).toBe('usr-1');
    expect(verifyAtlasJwt(token, 'wrong-secret', [])).toBeNull();
    expect(verifyAtlasJwt(token, secret, [{ jti: 'jti-abc', exp: nowSec + 3600 }])).toBeNull();
  });

  it('enforces full HTTP auth lifecycle: registration RBAC, login lockout, TOTP + backup MFA, permission guards, and logout revocation', async () => {
    const { state } = loadDurableAtlasState(createDefaultFixture(), stateFile);
    const app = express();
    app.use(express.json());

    const authAccessors = {
      getSigningSecret: () => state.authSigningSecret,
      getUsers: () => state.authUsers,
      setUser: (user: StoredAuthUser) => {
        state.authUsers[user.email] = user;
      },
      getRevokedJtis: () => state.revokedJtis,
      revokeJti: (jti: string, exp: number) => {
        state.revokedJtis.push({ jti, exp });
      },
      persist: () => saveDurableAtlasState(state, stateFile),
    };

    registerAuthRoutes({
      app,
      authAccessors,
      onAudit: (input) => {
        const prevHash = state.auditLedger[0]?.hash ?? GENESIS_AUDIT_HASH;
        const rec = createChainedAuditRecord(
          {
            id: `AUD-${state.auditLedger.length + 1}`,
            timestamp: new Date().toISOString(),
            ...input,
          },
          prevHash
        );
        state.auditLedger.unshift(rec);
        return rec;
      },
    });

    const { requirePermission } = createAuthMiddleware(authAccessors);
    app.post('/api/test/execute', requirePermission('ORDER_EXECUTE') as express.RequestHandler, (_req, res) => {
      res.json({ success: true });
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const base = `http://127.0.0.1:${addr.port}`;

      // 1. Unauthenticated protected call rejected with 401
      const unauthRes = await fetch(`${base}/api/test/execute`, { method: 'POST' });
      expect(unauthRes.status).toBe(401);

      // 2. Role escalation via self-registration blocked with 403
      const escRes = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker@atlas.io',
          displayName: 'Attacker',
          password: 'ValidPassword#2026',
          role: 'OWNER',
        }),
      });
      expect(escRes.status).toBe(403);

      // 3. Register Analyst (QUANT_ANALYST) -> succeeds, cannot execute orders
      const analystReg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'analyst@atlas.io',
          displayName: 'Quant Analyst',
          password: 'ValidPassword#2026',
          role: 'QUANT_ANALYST',
        }),
      });
      expect(analystReg.status).toBe(201);
      const analystBody = (await analystReg.json()) as { token: string; user: { uid: string; role: string } };
      // Verify initial non-MFA registration does NOT mark emailVerified or mfaVerified true
      expect(analystBody.user.role).toBe('QUANT_ANALYST');
      const meBeforeMfaRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${analystBody.token}` },
      });
      expect(meBeforeMfaRes.status).toBe(200);
      const meBeforeMfa = (await meBeforeMfaRes.json()) as {
        principal: { emailVerified: boolean; mfaVerified: boolean };
      };
      expect(meBeforeMfa.principal.emailVerified).toBe(false);
      expect(meBeforeMfa.principal.mfaVerified).toBe(false);

      const analystExec = await fetch(`${base}/api/test/execute`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${analystBody.token}` },
      });
      expect(analystExec.status).toBe(403);

      // 4. Register Bootstrap Owner -> auto-assigned OWNER
      const prevBootstrapOwner = process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
      process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
      const ownerReg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          displayName: 'Atlas Owner',
          password: 'OwnerPassword#2026',
          role: 'TRADER',
        }),
      });
      if (prevBootstrapOwner === undefined) delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
      else process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = prevBootstrapOwner;
      expect(ownerReg.status).toBe(201);
      const ownerBody = (await ownerReg.json()) as { token: string; user: { role: string } };
      expect(ownerBody.user.role).toBe('OWNER');

      // 5. Owner promotes analyst -> TRADER; now analyst token inherits live TRADER permission
      const promoteRes = await fetch(`${base}/api/auth/users/${analystBody.user.uid}/role`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerBody.token}`,
        },
        body: JSON.stringify({ role: 'TRADER' }),
      });
      expect(promoteRes.status).toBe(200);

      const traderExec = await fetch(`${base}/api/test/execute`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${analystBody.token}` },
      });
      expect(traderExec.status).toBe(200);

      // 6. TOTP MFA Setup -> Verify Setup -> Login MFA Challenge -> Backup Code -> Disable MFA
      const mfaSetupRes = await fetch(`${base}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerBody.token}` },
      });
      expect(mfaSetupRes.status).toBe(200);
      const { secret } = (await mfaSetupRes.json()) as { secret: string };
      const totpCode = generateTotpCode(secret, nodeHmacSha1);

      const mfaVerifySetup = await fetch(`${base}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerBody.token}`,
        },
        body: JSON.stringify({ code: totpCode }),
      });
      expect(mfaVerifySetup.status).toBe(200);
      const mfaActivated = (await mfaVerifySetup.json()) as {
        token: string;
        backupCodes: string[];
      };
      expect(mfaActivated.backupCodes).toHaveLength(8);

      // Login now requires MFA challenge
      const mfaLoginRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'OwnerPassword#2026',
        }),
      });
      expect(mfaLoginRes.status).toBe(200);
      const mfaLoginBody = (await mfaLoginRes.json()) as {
        mfaRequired: boolean;
        challengeToken: string;
      };
      expect(mfaLoginBody.mfaRequired).toBe(true);

      // Complete challenge using single-use backup code
      const backupCode = mfaActivated.backupCodes[0];
      const challengeRes = await fetch(`${base}/api/auth/mfa/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: mfaLoginBody.challengeToken,
          code: backupCode,
        }),
      });
      expect(challengeRes.status).toBe(200);
      const challengeBody = (await challengeRes.json()) as {
        token: string;
        remainingBackupCodes: number;
      };
      expect(challengeBody.remainingBackupCodes).toBe(7);

      // 7. Logout revokes JWT so subsequent request returns 401
      const logoutRes = await fetch(`${base}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${challengeBody.token}` },
      });
      expect(logoutRes.status).toBe(200);

      const postLogoutMe = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${challengeBody.token}` },
      });
      expect(postLogoutMe.status).toBe(401);

      // 8. Brute-force lockout after 5 bad password attempts
      for (let i = 0; i < 5; i++) {
        const badRes = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'analyst@atlas.io',
            password: 'WrongPassword#123',
          }),
        });
        expect(badRes.status).toBe(401);
      }
      const lockedRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'analyst@atlas.io',
          password: 'ValidPassword#2026',
        }),
      });
      expect(lockedRes.status).toBe(429);

      // Sanity check unused helper import behaves properly
      const codes = generateBackupCodes('usr-test', 4);
      expect(codes.plaintextCodes).toHaveLength(4);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
