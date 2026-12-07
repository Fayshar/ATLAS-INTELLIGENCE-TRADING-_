import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { OPERATIONAL_RUNBOOK_CATALOG } from '../domain/phase3Readiness.ts';
import {
  decryptWithEnvelope,
  encryptWithEnvelope,
  openOfflineRecoveryBundle,
  rotateEnvelopeKek,
  sealOfflineRecoveryBundle,
} from '../lib/cryptoEnvelope.ts';
import {
  exportEncryptedStateBackup,
  loadDurableAtlasState,
  verifyAndRestoreEncryptedBackup,
} from '../lib/durableServerStore.ts';
import {
  ExecutionGatewayVerifier,
  RiskGuardianSigner,
  generateRiskSigningKeyPair,
} from '../lib/riskSigningAuthority.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-phase3-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Phase 3 Production Hardening, KMS Isolation, Encrypted DR & Release Gates API', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces AES-256-GCM Paper vs Live scope isolation, KEK rotation, and M-of-N cold recovery', () => {
    const kekV1 = crypto.randomBytes(32).toString('hex');
    const kekV2 = crypto.randomBytes(32).toString('hex');
    const aad = {
      orgId: 'ORG-ATLAS-DEFAULT',
      providerId: 'IBKR',
      keyVersion: 'v1',
      scope: 'PAPER_RESEARCH' as const,
    };
    const payload = JSON.stringify({ account: 'DU994122', mode: 'PAPER' });

    const sealed = encryptWithEnvelope(payload, aad, { masterKekHex: kekV1 });
    expect(decryptWithEnvelope(sealed, aad, { masterKekHex: kekV1 })).toBe(payload);

    // Cross-scope rejection
    expect(() =>
      decryptWithEnvelope(sealed, { ...aad, scope: 'LIVE_PRODUCTION' }, { masterKekHex: kekV1 })
    ).toThrowError(/KEYRING_SCOPE_ISOLATION_VIOLATION/);

    // KEK rotation
    const rotated = rotateEnvelopeKek(sealed, aad, kekV1, kekV2, 'v2');
    expect(
      decryptWithEnvelope(rotated, { ...aad, keyVersion: 'v2' }, { masterKekHex: kekV2 })
    ).toBe(payload);

    // Cold-custody M-of-N bundle
    const bundle = sealOfflineRecoveryBundle({
      secretPayload: 'MASTER-RECOVERY-TEST-SECRET',
      orgId: 'ORG-ATLAS-DEFAULT',
      totalSharesN: 3,
    });
    expect(() =>
      openOfflineRecoveryBundle(bundle, bundle.sharesHex.slice(0, 2), 'ORG-ATLAS-DEFAULT')
    ).toThrowError(/OFFLINE_RECOVERY_INSUFFICIENT_SHARDS/);
    expect(openOfflineRecoveryBundle(bundle, bundle.sharesHex, 'ORG-ATLAS-DEFAULT')).toBe(
      'MASTER-RECOVERY-TEST-SECRET'
    );
  });

  it('enforces ECDSA P-256 scope isolation, key rotation, revocation, and encrypted DR backup tamper rejection', () => {
    const paperKp = generateRiskSigningKeyPair('rsk-paper-v1', 'PAPER_RESEARCH');
    const liveKp = generateRiskSigningKeyPair('rsk-live-v1', 'LIVE_PRODUCTION');
    const paperSigner = new RiskGuardianSigner(paperKp, 'PAPER_RESEARCH');
    const liveSigner = new RiskGuardianSigner(liveKp, 'LIVE_PRODUCTION');

    const verifier = new ExecutionGatewayVerifier(paperKp.publicKeyPem, [], {
      keyId: paperKp.keyId,
      scope: 'PAPER_RESEARCH',
    });
    verifier.registerPublicKey({
      keyId: liveKp.keyId,
      publicKeyPem: liveKp.publicKeyPem,
      scope: 'LIVE_PRODUCTION',
    });

    const fields = {
      authorizationId: 'AUTH-TEST-01',
      nonce: paperSigner.issueNonce(),
      actorId: 'usr-1',
      symbol: 'EUR/USD',
      side: 'BUY' as const,
      quantity: 1000,
      price: 1.085,
      expiresAtMs: Date.now() + 30_000,
    };

    const paperSig = paperSigner.sign(fields);
    expect(
      verifier.verifySignature(fields, paperSig.signatureB64, {
        keyId: paperSig.keyId,
        expectedScope: 'PAPER_RESEARCH',
      })
    ).toBe(true);
    expect(
      verifier.verifySignature(fields, paperSig.signatureB64, {
        keyId: paperSig.keyId,
        expectedScope: 'LIVE_PRODUCTION',
      })
    ).toBe(false);

    const liveSig = liveSigner.sign(fields);
    expect(
      verifier.verifySignature(fields, liveSig.signatureB64, {
        keyId: liveSig.keyId,
        expectedScope: 'PAPER_RESEARCH',
      })
    ).toBe(false);

    // Key revocation immediately rejects tokens signed with revoked keyId
    expect(verifier.revokeKey(paperKp.keyId)).toBe(true);
    expect(
      verifier.verifySignature(fields, paperSig.signatureB64, {
        keyId: paperSig.keyId,
        expectedScope: 'PAPER_RESEARCH',
      })
    ).toBe(false);

    // Encrypted backup export & tamper rejection
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { state } = loadDurableAtlasState(
      {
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
            maxGrossLeverage: 3,
            dailyLossLimitUsd: 100_000,
            singleTicketLimitUsd: 1_000_000,
            maxConcentrationPct: 30,
          },
          lots: [],
          workingOrders: [],
          fills: [],
        },
        brokerIntegrationState: { adapters: [], reconciliations: [], dispatches: [] },
        idempotencyEntries: [],
        auditLedger: [],
        strategyExperiments: [],
        intelligenceProvenanceLedger: [],
      },
      stateFilePath
    );

    const kekHex = crypto.randomBytes(32).toString('hex');
    const backup = exportEncryptedStateBackup(state, {
      orgId: 'ORG-ATLAS-DEFAULT',
      masterKekHex: kekHex,
    });
    const badCt = backup.envelope.ciphertextB64;
    const tampered = {
      ...backup,
      envelope: {
        ...backup.envelope,
        ciphertextB64: `${badCt.startsWith('A') ? 'B' : 'A'}${badCt.slice(1)}`,
      },
    };
    expect(() =>
      verifyAndRestoreEncryptedBackup(tampered, {
        expectedOrgId: 'ORG-ATLAS-DEFAULT',
        masterKekHex: kekHex,
      })
    ).toThrow();
    expect(() =>
      verifyAndRestoreEncryptedBackup(backup, {
        expectedOrgId: 'ORG-WRONG',
        masterKekHex: kekHex,
      })
    ).toThrowError(/ENVELOPE_AAD_MISMATCH/);

    const restored = verifyAndRestoreEncryptedBackup(backup, {
      expectedOrgId: 'ORG-ATLAS-DEFAULT',
      masterKekHex: kekHex,
    });
    expect(restored.checksumSha256).toBe(backup.checksumSha256);
  });

  it('verifies Phase 3 API suite, secondary BINANCE maker-only enforcement, compliance MFA, and L3+ safety lock', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    try {
      // Register Owner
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

      // Enroll TOTP MFA for step-up compliance & promotion
      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: ownerHeaders,
      });
      const { secret } = (await mfaSetupRes.json()) as { secret: string };
      const totp1 = generateTotpCode(secret, nodeHmacSha1);
      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ code: totp1 }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const mfaSession = (await mfaVerifyRes.json()) as { token: string };
      const mfaOwnerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mfaSession.token}`,
      };

      // 1. Secondary BINANCE taker/non-postOnly order rejected with 422 BINANCE_MAKER_ONLY_REQUIRED
      const binanceMarketRes = await fetch(`${baseUrl}/api/v1/orders/submit`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.05,
          price: 88000,
          brokerProviderId: 'BINANCE',
        }),
      });
      expect(binanceMarketRes.status).toBe(422);
      const binanceMarketJson = (await binanceMarketRes.json()) as {
        data: null;
        error?: { code?: string };
      };
      expect(binanceMarketJson.data).toBeNull();
      expect(binanceMarketJson.error?.code).toBe('BINANCE_MAKER_ONLY_REQUIRED');

      // Verify postOnly LIMIT passes the Phase 3 venue policy gate (only reaches external provider validation)
      const binanceMakerRes = await fetch(`${baseUrl}/api/v1/orders/submit`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'LIMIT',
          postOnly: true,
          quantity: 0.05,
          price: 88000,
          brokerProviderId: 'BINANCE',
        }),
      });
      const binanceMakerJson = (await binanceMakerRes.json()) as {
        error?: { code?: string };
      };
      expect(binanceMakerJson.error?.code).not.toBe('BINANCE_MAKER_ONLY_REQUIRED');

      // 2. Execute Chaos, KMS Red-Team, Backup DR & EAT Load Benchmark drills
      const chaosRes = await fetch(`${baseUrl}/api/v1/production/run-suite`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
      });
      expect(chaosRes.status).toBe(200);

      const kmsRes = await fetch(`${baseUrl}/api/v1/production/phase3/kms-drill`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
        body: JSON.stringify({ rotatePaperKey: true }),
      });
      expect(kmsRes.status).toBe(200);
      const kmsJson = (await kmsRes.json()) as {
        data: { drill: { allPassed: boolean; checks: unknown[] } };
      };
      expect(kmsJson.data.drill.allPassed).toBe(true);
      expect(kmsJson.data.drill.checks).toHaveLength(4);

      const bkpRes = await fetch(`${baseUrl}/api/v1/production/phase3/backup-drill`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
      });
      expect(bkpRes.status).toBe(200);
      const bkpJson = (await bkpRes.json()) as {
        data: { drill: { passed: boolean; tamperRejectedCleanly: boolean } };
      };
      expect(bkpJson.data.drill.passed).toBe(true);
      expect(bkpJson.data.drill.tamperRejectedCleanly).toBe(true);

      const loadRes = await fetch(`${baseUrl}/api/v1/production/phase3/load-test`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
      });
      expect(loadRes.status).toBe(200);
      const loadJson = (await loadRes.json()) as {
        data: { benchmark: { passed: boolean; gatewayP99Ms: number; riskGateP99Ms: number } };
      };
      expect(loadJson.data.benchmark.passed).toBe(true);
      expect(loadJson.data.benchmark.gatewayP99Ms).toBeLessThan(5.0);
      expect(loadJson.data.benchmark.riskGateP99Ms).toBeLessThan(1.0);

      // 3. Verify all 7 operational runbooks
      for (const rb of OPERATIONAL_RUNBOOK_CATALOG) {
        const rbRes = await fetch(
          `${baseUrl}/api/v1/production/phase3/runbooks/${encodeURIComponent(rb.runbookId)}/verify`,
          { method: 'POST', headers: mfaOwnerHeaders }
        );
        expect(rbRes.status).toBe(200);
      }

      // 4. URA Compliance Sign-Off (with verified MFA session + explicit legal checklist + accountant details)
      const compRes = await fetch(`${baseUrl}/api/v1/production/phase3/compliance`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
        body: JSON.stringify({
          bouFxCap167Checked: true,
          fxAmendment2023Aligned: true,
          cma2025BoundaryVerified: true,
          fiaVaspZeroP2pAttested: true,
          proprietaryCapitalOnly: true,
          sanctionedPlatformsExcluded: true,
          ibkrPrimaryRailVerified: true,
          binanceMakerOnlyEnforced: true,
          uraAccountantSignoff: {
            signedOff: true,
            accountantName: 'Kampala Tax Partners CPA',
            licenseRef: 'ICPAU-2026-88',
            usdUgxRate: 3720,
          },
        }),
      });
      expect(compRes.status).toBe(200);
      const compJson = (await compRes.json()) as {
        data: {
          overview: {
            complianceStatus: { fullyCompliant: boolean };
            releaseGates: Array<{ gateId: string; status: string }>;
          };
        };
      };
      expect(compJson.data.overview.complianceStatus.fullyCompliant).toBe(true);
      const gateD = compJson.data.overview.releaseGates.find((g) => g.gateId === 'GATE_D_SAFETY');
      expect(gateD?.status).toBe('PASS');

      // 5. Phase 3 Promote to L3_SUPERVISED_LIVE remains blocked when ATLAS_LIVE_TRADING_ENABLED !== 'true'
      const promoteL3Res = await fetch(`${baseUrl}/api/v1/production/phase3/promote`, {
        method: 'POST',
        headers: mfaOwnerHeaders,
        body: JSON.stringify({
          targetLevel: 'L3_SUPERVISED_LIVE',
          requesterUid: 'co-proposer-1',
          requesterEmail: 'quant@atlas.ug',
        }),
      });
      expect([403, 422]).toContain(promoteL3Res.status);
      const promoteJson = (await promoteL3Res.json()) as {
        data: null;
        error?: {
          code?: string;
          details?: {
            adr?: { decision: string; blockers: string[]; envLiveTradingEnabled: boolean };
          };
        };
      };
      expect(promoteJson.data).toBeNull();
      expect(promoteJson.error?.details?.adr?.decision).toBe('BLOCKED');
      expect(promoteJson.error?.details?.adr?.envLiveTradingEnabled).toBe(false);
      expect(runtime.getMasGovernanceState().autonomyLevel).toBe('L0_SHADOW_PAPER');
    } finally {
      delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
