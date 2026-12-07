import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { CORE_BROKER_CONNECTOR_CAPABILITIES } from '../domain/brokerCapabilityRegistry.ts';
import { brokerConfigManager } from '../lib/brokerConfigUtility.ts';
import {
  sealBrokerCredentialsInVault,
  unsealBrokerCredentialsFromVault,
  verifyVaultEnvironmentIsolationSelfTest,
} from '../lib/brokerCredentialVault.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-broker-vault-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Broker Credential Vault, Environment Separation & Risk Guardian Authorization', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    brokerConfigManager.clearVaultCredentialLookup();
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_PAPER_MASTER_KEK_HEX;
    delete process.env.ATLAS_LIVE_MASTER_KEK_HEX;
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
  });

  it('verifies AES-256-GCM vault sealing, environment isolation, and hard live-credential lock across Binance and all brokers', () => {
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_PAPER_MASTER_KEK_HEX;
    delete process.env.ATLAS_LIVE_MASTER_KEK_HEX;

    // Fail-closed KEK: unconfigured ATLAS_PAPER_MASTER_KEK_HEX must fail self-test & refuse vault sealing
    const unconfiguredIsolation = verifyVaultEnvironmentIsolationSelfTest();
    expect(unconfiguredIsolation.passed).toBe(false);
    expect(() =>
      sealBrokerCredentialsInVault({
        records: [],
        connectorId: 'BINANCE',
        environment: 'SANDBOX_PAPER',
        credentials: { apiKey: 'TEST', apiSecret: 'TEST_SECRET' },
        actor: 'TEST_RUNNER',
      })
    ).toThrow(/MASTER_KEK_NOT_CONFIGURED/);

    // Configure distinct 32-byte PAPER and LIVE KEKs -> self-test passes and cross-scope decryption blocks
    process.env.ATLAS_PAPER_MASTER_KEK_HEX = '22'.repeat(32);
    process.env.ATLAS_LIVE_MASTER_KEK_HEX = '33'.repeat(32);

    const isolation = verifyVaultEnvironmentIsolationSelfTest();
    expect(isolation.passed).toBe(true);
    expect(isolation.checks.every((c) => c.passed)).toBe(true);

    // Must refuse sealing LIVE_PRODUCTION credentials for BINANCE, EXNESS, IBKR, OANDA
    for (const connectorId of ['EXNESS', 'BINANCE', 'IBKR', 'OANDA']) {
      expect(() =>
        sealBrokerCredentialsInVault({
          records: [],
          connectorId,
          environment: 'LIVE_PRODUCTION',
          credentials: {
            apiKey: 'LIVE_KEY_SHOULD_BLOCK',
            apiSecret: 'LIVE_SECRET_SHOULD_BLOCK',
            apiToken: 'LIVE_TOKEN_SHOULD_BLOCK',
            accountId: 'LIVE_ACC_001',
            gatewayUrl: 'https://gw.internal:5000',
          },
          actor: 'TEST_RUNNER',
        })
      ).toThrow(/LIVE_CREDENTIAL_VAULT_LOCKED/);
    }

    // Must refuse unsealing LIVE_PRODUCTION credentials while live lock active
    expect(() =>
      unsealBrokerCredentialsFromVault({
        records: [],
        connectorId: 'BINANCE',
        environment: 'LIVE_PRODUCTION',
      })
    ).toThrow(/LIVE_CREDENTIAL_VAULT_LOCKED/);

    // SANDBOX_PAPER sealing & unsealing succeeds cleanly for BINANCE
    const sealed = sealBrokerCredentialsInVault({
      records: [],
      connectorId: 'BINANCE',
      environment: 'SANDBOX_PAPER',
      credentials: {
        apiKey: 'BINANCE_TESTNET_KEY_99887766',
        apiSecret: 'BINANCE_TESTNET_SECRET_SUPER_PRIVATE',
      },
      actor: 'TEST_RUNNER',
    });
    expect(sealed.records.length).toBe(1);
    expect(sealed.metadata.keyringScope).toBe('PAPER_RESEARCH');
    expect(sealed.metadata.maskedHint).toBe('BINANCE:SANDBOX (BI****7766)');
    expect(JSON.stringify(sealed.metadata)).not.toContain('BINANCE_TESTNET_SECRET_SUPER_PRIVATE');

    const unsealed = unsealBrokerCredentialsFromVault({
      records: sealed.records,
      connectorId: 'BINANCE',
      environment: 'SANDBOX_PAPER',
    });
    expect(unsealed.found).toBe(true);
    expect(unsealed.fields.apiKey).toBe('BINANCE_TESTNET_KEY_99887766');
    expect(unsealed.fields.apiSecret).toBe('BINANCE_TESTNET_SECRET_SUPER_PRIVATE');
  });

  it('exposes /api/brokers/architecture, seals Exness/Binance sandbox vaults, blocks live keys, enforces SSRF URL guard, and runs Risk Guardian pre-flight', async () => {
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_PAPER_MASTER_KEK_HEX = '22'.repeat(32);
    process.env.ATLAS_LIVE_MASTER_KEK_HEX = '33'.repeat(32);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // Register bootstrap owner (all permissions including BROKER_SANDBOX_CONTROL & BROKER_LIVE_PROMOTE)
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
      const { token } = (await ownerRes.json()) as { token: string };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      // 1. Fetch architecture overview -> verify integration priority order 1..4
      const archRes = await fetch(`${baseUrl}/api/brokers/architecture`, { headers });
      expect(archRes.status).toBe(200);
      const arch = (await archRes.json()) as {
        success: boolean;
        liveTradingEnabled: boolean;
        liveCredentialsGenerationBlocked: boolean;
        acquisitionOrder: Array<{ order: number; connectorId: string; role: string }>;
        isolationSelfTest: { passed: boolean };
      };
      expect(arch.success).toBe(true);
      expect(arch.liveTradingEnabled).toBe(false);
      expect(arch.liveCredentialsGenerationBlocked).toBe(true);
      expect(arch.isolationSelfTest.passed).toBe(true);
      expect(arch.acquisitionOrder.slice(0, 4).map((x) => x.connectorId)).toEqual([
        'EXNESS',
        'BINANCE',
        'IBKR',
        'OANDA',
      ]);

      // 2. Attempt to store Binance LIVE_PRODUCTION credentials -> MUST return 403 LIVE_CREDENTIAL_VAULT_LOCKED
      const liveAttemptRes = await fetch(`${baseUrl}/api/brokers/vault/BINANCE/credentials`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          environment: 'LIVE_PRODUCTION',
          credentials: {
            apiKey: 'LIVE_BINANCE_KEY_BLOCKED',
            apiSecret: 'LIVE_BINANCE_SECRET_BLOCKED',
          },
        }),
      });
      expect(liveAttemptRes.status).toBe(403);
      const liveAttemptJson = (await liveAttemptRes.json()) as { code: string };
      expect(liveAttemptJson.code).toBe('LIVE_CREDENTIAL_VAULT_LOCKED');

      // 3. Seal EXNESS (#1 Primary Forex) Sandbox Demo credentials into AES-256-GCM Vault
      const exnessSecretToken = 'EXNESS_DEMO_METAAPI_SECRET_TOKEN_XYZ_9988';
      const exnessAccountId = 'exness-demo-mt5-acc-11223344';
      const sealExnessRes = await fetch(`${baseUrl}/api/brokers/vault/EXNESS/credentials`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          environment: 'SANDBOX_PAPER',
          credentials: {
            apiToken: exnessSecretToken,
            accountId: exnessAccountId,
            serverName: 'Exness-MT5Trial6',
            region: 'london',
          },
        }),
      });
      expect(sealExnessRes.status).toBe(201);
      const sealExnessText = await sealExnessRes.text();
      // Plaintext secret MUST NEVER appear in API response or persisted state JSON
      expect(sealExnessText).not.toContain(exnessSecretToken);
      const stateDiskRaw = fs.readFileSync(stateFilePath, 'utf8');
      expect(stateDiskRaw).not.toContain(exnessSecretToken);

      // Verify BrokerConfigManager automatically resolves Exness Demo credentials via METAAPI_MT5 in PAPER_SANDBOX
      const resolvedMetaApi = brokerConfigManager.resolveCredentials('METAAPI_MT5');
      expect(resolvedMetaApi.configured).toBe(true);
      expect(resolvedMetaApi.isSandboxOrPaper).toBe(true);
      expect(resolvedMetaApi.endpointBase).toBe('https://mt-client-api-v1.london.agiliumtrade.ai');
      expect(resolvedMetaApi.getSecretValue('apiToken')).toBe(exnessSecretToken);
      expect(JSON.stringify(resolvedMetaApi)).not.toContain(exnessSecretToken);

      // 4. Rotate Exness vault encryption key v1 -> v2
      const rotateRes = await fetch(`${baseUrl}/api/brokers/vault/EXNESS/rotate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ environment: 'SANDBOX_PAPER' }),
      });
      expect(rotateRes.status).toBe(200);
      const rotateJson = (await rotateRes.json()) as { metadata: { keyVersion: string } };
      expect(rotateJson.metadata.keyVersion).toBe('v2');

      // 5. Run Risk Guardian Pre-Flight check on BINANCE (Crypto) -> GRANTED for SANDBOX_PAPER, REJECTED for Equities
      const guardianPassRes = await fetch(`${baseUrl}/api/brokers/vault/BINANCE/verify-guardian`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          environment: 'SANDBOX_PAPER',
          assetClass: 'Crypto',
          orderType: 'LIMIT',
          notionalUsd: 500,
          postOnly: true,
        }),
      });
      expect(guardianPassRes.status).toBe(200);
      const guardianPass = (await guardianPassRes.json()) as {
        authorized: boolean;
        grantState: string;
        authorizationPreview: { signatureAlg: string };
      };
      expect(guardianPass.authorized).toBe(true);
      expect(guardianPass.grantState).toBe('GRANTED');
      expect(guardianPass.authorizationPreview.signatureAlg).toBe('ECDSA-P256-SHA256');

      const guardianRejectAssetRes = await fetch(
        `${baseUrl}/api/brokers/vault/BINANCE/verify-guardian`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            environment: 'SANDBOX_PAPER',
            assetClass: 'Equities',
            orderType: 'LIMIT',
            notionalUsd: 500,
          }),
        }
      );
      expect(guardianRejectAssetRes.status).toBe(200);
      const guardianRejectAsset = (await guardianRejectAssetRes.json()) as {
        authorized: boolean;
        grantState: string;
        failedStep: string;
        reason: string;
      };
      expect(guardianRejectAsset.authorized).toBe(false);
      expect(guardianRejectAsset.grantState).toBe('REJECTED');
      expect(guardianRejectAsset.failedStep).toBe('EXCHANGE_HEALTH_AND_ORDER_FILTERS');
      expect(guardianRejectAsset.reason).toContain('CAPABILITY_VETO');

      // 6. Register custom extensible connector -> rejects SSRF localhost URL, accepts HTTPS external URL
      const ssrfRes = await fetch(`${baseUrl}/api/brokers/registry/connectors`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          connectorId: 'INTERNAL_PROBE',
          displayName: 'Bad Host Broker',
          protocol: 'REST',
          supportedAssetClasses: ['Forex'],
          sandboxBaseUrl: 'http://127.0.0.1:8080',
          liveBaseUrl: 'https://169.254.169.254',
        }),
      });
      expect(ssrfRes.status).toBe(400);

      const customRes = await fetch(`${baseUrl}/api/brokers/registry/connectors`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          connectorId: 'SAXO_BANK',
          displayName: 'Saxo Markets OpenAPI',
          protocol: 'OpenAPI REST / Streaming',
          supportedAssetClasses: ['Forex', 'Equities'],
          supportedOrderTypes: ['MARKET', 'LIMIT'],
          sandboxBaseUrl: 'https://gateway.saxobank.com/sim/openapi',
          liveBaseUrl: 'https://gateway.saxobank.com/openapi',
        }),
      });
      expect(customRes.status).toBe(201);
      const customJson = (await customRes.json()) as {
        connector: { connectorId: string; integrationOrder: number };
      };
      expect(customJson.connector.connectorId).toBe('SAXO_BANK');
      expect(customJson.connector.integrationOrder).toBe(
        CORE_BROKER_CONNECTOR_CAPABILITIES.length + 1
      );

      // 7. Revoke Exness vault credentials -> cryptographically wiped
      const delRes = await fetch(
        `${baseUrl}/api/brokers/vault/EXNESS/credentials?environment=SANDBOX_PAPER`,
        { method: 'DELETE', headers }
      );
      expect(delRes.status).toBe(200);
      const delJson = (await delRes.json()) as { revokedCount: number };
      expect(delJson.revokedCount).toBe(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
