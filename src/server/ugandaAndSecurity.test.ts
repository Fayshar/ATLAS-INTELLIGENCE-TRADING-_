import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import util from 'util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyLatencyBottleneck,
  clearBrokerValidationCache,
  getApprovedBrokerPublicConfigs,
  recordExternalProbeOutcome,
  redactSecretsFromText,
  resolveApprovedBrokerCredentials,
} from '../lib/brokerConfigUtility.ts';
import {
  BrokerConfigManager,
  redactSensitivePayload,
} from '../lib/brokerConfigManager.ts';
import {
  mapAtlasSymbolToBrokerSymbol,
  selectBestProviderForSymbol,
} from '../lib/brokerExecutionAdapters.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import { computeIntermarketSignals, evaluateAdaptiveArbitration } from '../domain/adaptiveIntelligence.ts';
import { processExchangeEventThroughARATE } from '../domain/arateEngine.ts';
import { createInitialBrokerAdapters, dispatchToBrokerAdapter } from '../domain/brokerIntegration.ts';
import { evaluateTickIngestion, INITIAL_VENUE_FEEDS } from '../domain/marketInfrastructure.ts';
import {
  createSeededPaperState,
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  markPositionsAndComputeRisk,
} from '../domain/paperTradingEngine.ts';
import { buildVolatilitySurface, INITIAL_FEATURE_DRIFT } from '../domain/quantAnalytics.ts';
import { evaluateRiskAuthorizationPipeline } from '../domain/riskAuthorization.ts';
import { runStrategyResearchExperiment } from '../domain/strategyBacktester.ts';
import { computePerformanceAttribution } from '../domain/strategyOrchestrator.ts';
import { buildTradeIntelligenceDossier } from '../domain/totalMarketIntelligence.ts';
import type { Candle, OrderBookEntry, TradeTick } from '../types/atlas.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-sec-uganda-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function collectFilesRecursive(dirPath: string): string[] {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(full));
    } else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('Security Hardening, Uganda Broker Connectors & D2 Deterministic Replay', () => {
  const tempDirs: string[] = [];
  const envBackup: Record<string, string | undefined> = {};

  function setTempEnv(key: string, value: string) {
    if (!(key in envBackup)) {
      envBackup[key] = process.env[key];
    }
    process.env[key] = value;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    clearBrokerValidationCache();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
      delete envBackup[k];
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('guarantees zero server secrets or VITE_ secret prefixes exist in frontend source files', () => {
    const rootDir = process.cwd();
    const frontendTargets = [
      ...collectFilesRecursive(path.join(rootDir, 'src', 'components')),
      ...collectFilesRecursive(path.join(rootDir, 'src', 'contexts')),
      path.join(rootDir, 'src', 'App.tsx'),
      path.join(rootDir, 'index.html'),
    ];

    const forbiddenPatterns = [
      'VITE_GEMINI_API_KEY',
      'VITE_ALPACA_API_SECRET',
      'VITE_BINANCE_API_SECRET',
      'VITE_OANDA_API_TOKEN',
      'VITE_DERIV_API_TOKEN',
      'VITE_BYBIT_API_SECRET',
      'VITE_OKX_API_SECRET',
      'VITE_OKX_PASSPHRASE',
      'VITE_METAAPI_TOKEN',
      'VITE_ATLAS_AUTH_SECRET',
      'ALPACA_API_SECRET',
      'BINANCE_API_SECRET',
      'OANDA_API_TOKEN',
      'DERIV_API_TOKEN',
      'BYBIT_API_SECRET',
      'OKX_API_SECRET',
      'OKX_PASSPHRASE',
      'METAAPI_TOKEN',
      'ATLAS_AUTH_SECRET',
      'TWELVEDATA_API_KEY',
      'ALPHAVANTAGE_API_KEY',
    ];

    for (const filePath of frontendTargets) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const pat of forbiddenPatterns) {
        expect(content, `${path.basename(filePath)} must not reference ${pat}`).not.toContain(pat);
      }
    }
  });

  it('enforces military-grade HTTP security headers, cache-control, CORS origin allowlisting, and Uganda personal broker endpoints', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    setTempEnv('ALPACA_API_KEY', 'PKTESTSECRET99887766');
    setTempEnv('ALPACA_API_SECRET', 'VERY_PRIVATE_ALPACA_SECRET_TOKEN_123456');
    setTempEnv('ALPACA_PAPER', 'true');
    setTempEnv('OANDA_API_TOKEN', 'OANDA_SUPER_SECRET_TOKEN_987654321');
    setTempEnv('OANDA_ACCOUNT_ID', '101-004-99887766-001');

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Spoofed foreign Origin must be rejected on /api/*
      const foreignRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.attacker.example' },
      });
      expect(foreignRes.status).toBe(403);
      const foreignJson = (await foreignRes.json()) as { error: string };
      expect(foreignJson.error).toBe('UNTRUSTED_ORIGIN');

      // 2. Trusted localhost Origin passes with strict security headers
      const healthRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'http://localhost:3000' },
      });
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(healthRes.headers.get('x-frame-options')).toBeNull();
      expect(healthRes.headers.get('x-permitted-cross-domain-policies')).toBe('none');
      expect(healthRes.headers.get('content-security-policy')).toContain("object-src 'none'");
      expect(healthRes.headers.get('content-security-policy')).toContain(
        "frame-ancestors 'self' https://*.google.com https://localhost.corp.google.com:26001 https://*.googleusercontent.com https://*.usercontent.goog https://*.run.app"
      );
      expect(healthRes.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');

      // 3. Unauthenticated request to Uganda personal broker status fails cleanly
      const unauthBrokers = await fetch(`${baseUrl}/api/brokers/personal-uganda`);
      expect(unauthBrokers.status).toBe(401);
      expect(unauthBrokers.headers.get('cache-control')).toContain('no-store');

      // 4. Register personal owner/trader and check masked Uganda personal brokers + EXNESS manual probe
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'uganda-desk@atlas.local',
          displayName: 'Kampala Desk',
          password: 'Atlas!UgandaStrong99',
          role: 'SENIOR_TRADER',
        }),
      });
      expect(regRes.status).toBe(201);
      expect(regRes.headers.get('cache-control')).toContain('no-store');
      const regJson = (await regRes.json()) as { token: string };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      const ugRes = await fetch(`${baseUrl}/api/brokers/personal-uganda`, {
        headers: authHeaders,
      });
      expect(ugRes.status).toBe(200);
      expect(ugRes.headers.get('cache-control')).toContain('no-store');
      const rawBody = await ugRes.text();
      // Raw secrets must NEVER appear in API responses
      expect(rawBody).not.toContain('VERY_PRIVATE_ALPACA_SECRET_TOKEN_123456');
      expect(rawBody).not.toContain('OANDA_SUPER_SECRET_TOKEN_987654321');
      expect(rawBody).not.toContain('PKTESTSECRET99887766');
      expect(rawBody).not.toContain('101-004-99887766-001');

      const ugJson = JSON.parse(rawBody) as {
        success: boolean;
        jurisdiction: string;
        providers: Array<{
          providerId: string;
          eligibleInUganda: boolean;
          configuredViaServerEnv: boolean;
          maskedAccountHint: string | null;
        }>;
      };
      expect(ugJson.success).toBe(true);
      expect(ugJson.jurisdiction).toBe('UG');
      expect(ugJson.providers.length).toBe(9);
      const alpaca = ugJson.providers.find((p) => p.providerId === 'ALPACA')!;
      expect(alpaca.configuredViaServerEnv).toBe(true);
      expect(alpaca.maskedAccountHint).toBe('PK****7766');

      // Unknown provider probe -> 404
      const unknownProbe = await fetch(`${baseUrl}/api/brokers/personal-uganda/FAKEBROKER/probe`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(unknownProbe.status).toBe(404);

      // EXNESS manual companion probe -> 200 & audit logged
      const exnessProbe = await fetch(`${baseUrl}/api/brokers/personal-uganda/EXNESS/probe`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(exnessProbe.status).toBe(200);
      const exnessJson = (await exnessProbe.json()) as {
        success: boolean;
        provider: { connectionState: string };
        auditRecord: { action: string };
      };
      expect(exnessJson.success).toBe(true);
      expect(exnessJson.provider.connectionState).toBe('MANUAL_TERMINAL_ONLY');
      expect(exnessJson.auditRecord.action).toBe('PERSONAL_BROKER_PROBED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies D2 pure-domain determinism with injected clocks and zero randomness', () => {
    const fixedIso = '2026-11-16T12:00:00.000Z';
    const fixedMs = Date.parse(fixedIso);

    // 1. Intermarket signals
    const im1 = computeIntermarketSignals(INITIAL_ASSETS, fixedIso);
    const im2 = computeIntermarketSignals(INITIAL_ASSETS, fixedIso);
    expect(JSON.stringify(im1)).toBe(JSON.stringify(im2));

    // 2. Tick ingestion & quarantine event IDs
    const tick1 = evaluateTickIngestion({
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTCUSDT',
      rawPrice: 120000,
      rawQuantity: 1.5,
      referencePrice: 88000,
      collarBps: 150,
      sequence: 101,
      lastSequence: 100,
      latencyMs: 12,
      nowIso: fixedIso,
    });
    const tick2 = evaluateTickIngestion({
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTCUSDT',
      rawPrice: 120000,
      rawQuantity: 1.5,
      referencePrice: 88000,
      collarBps: 150,
      sequence: 101,
      lastSequence: 100,
      latencyMs: 12,
      nowIso: fixedIso,
    });
    expect(tick1.accepted).toBe(false);
    expect(JSON.stringify(tick1)).toBe(JSON.stringify(tick2));

    // 3. Broker dispatch receipt IDs
    const adapter = createInitialBrokerAdapters(fixedIso)[0];
    const d1 = dispatchToBrokerAdapter(
      adapter,
      { orderId: 'ORD-DET-1', symbol: 'BTC/USD', side: 'BUY', notionalUsd: 25000 },
      fixedIso
    );
    const d2 = dispatchToBrokerAdapter(
      adapter,
      { orderId: 'ORD-DET-1', symbol: 'BTC/USD', side: 'BUY', notionalUsd: 25000 },
      fixedIso
    );
    expect(JSON.stringify(d1)).toBe(JSON.stringify(d2));

    // 4. ARATE + Adaptive Arbitration + Performance Attribution + Risk Authorization
    const btc = INITIAL_ASSETS[0];
    const candles: Candle[] = Array.from({ length: 30 }, (_, i) => ({
      time: `10:${String(i).padStart(2, '0')}`,
      open: 88000 + i * 20,
      high: 88050 + i * 20,
      low: 87960 + i * 20,
      close: 88020 + i * 20,
      volume: 200 + i,
    }));
    const ob: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } = {
      bids: [{ price: 88590, size: 2, total: 2 }],
      asks: [{ price: 88610, size: 2, total: 2 }],
    };
    const trades: TradeTick[] = [
      { id: 'T1', time: '10:00:00', price: 88600, size: 1, side: 'BUY' },
    ];
    const arate = processExchangeEventThroughARATE({
      asset: btc,
      candles,
      orderBook: ob,
      recentTrades: trades,
      timeframe: '15M',
      sequence: 10,
      eventTimestampMs: fixedMs - 500,
      nowMs: fixedMs,
    });

    const arb1 = evaluateAdaptiveArbitration({
      marketState: arate,
      candidates: [],
      intermarketSignals: im1,
      nowIso: fixedIso,
    });
    const arb2 = evaluateAdaptiveArbitration({
      marketState: arate,
      candidates: [],
      intermarketSignals: im2,
      nowIso: fixedIso,
    });
    expect(JSON.stringify(arb1)).toBe(JSON.stringify(arb2));

    const attr1 = computePerformanceAttribution({
      fills: [],
      positions: [],
      snapshotsBySymbol: { 'BTC/USD': arate },
      nowIso: fixedIso,
    });
    const attr2 = computePerformanceAttribution({
      fills: [],
      positions: [],
      snapshotsBySymbol: { 'BTC/USD': arate },
      nowIso: fixedIso,
    });
    expect(JSON.stringify(attr1)).toBe(JSON.stringify(attr2));

    const { snapshot: portSnap } = markPositionsAndComputeRisk(
      createSeededPaperState([btc]),
      [btc],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );
    const ra1 = evaluateRiskAuthorizationPipeline({
      actorId: 'u1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.1,
      price: btc.price,
      marketState: arate,
      portfolioSnapshot: portSnap,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nowMs: fixedMs,
    });
    const ra2 = evaluateRiskAuthorizationPipeline({
      actorId: 'u1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.1,
      price: btc.price,
      marketState: arate,
      portfolioSnapshot: portSnap,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nowMs: fixedMs,
    });
    expect(JSON.stringify(ra1)).toBe(JSON.stringify(ra2));

    // 5. Strategy backtest experiment
    const exp1 = runStrategyResearchExperiment({
      strategyName: 'Deterministic Replay Test',
      strategyType: 'MOMENTUM',
      asset: 'BTC/USD',
      lookbackDays: 60,
      stopLossBps: 60,
      takeProfitBps: 140,
      maxLeverage: 2,
      kellyMultiplier: 0.35,
      feeBps: 3.5,
      slippageBps: 2.0,
      forceSynthetic: true,
      nowIso: fixedIso,
    });
    const exp2 = runStrategyResearchExperiment({
      strategyName: 'Deterministic Replay Test',
      strategyType: 'MOMENTUM',
      asset: 'BTC/USD',
      lookbackDays: 60,
      stopLossBps: 60,
      takeProfitBps: 140,
      maxLeverage: 2,
      kellyMultiplier: 0.35,
      feeBps: 3.5,
      slippageBps: 2.0,
      forceSynthetic: true,
      nowIso: fixedIso,
    });
    expect(JSON.stringify(exp1)).toBe(JSON.stringify(exp2));

    // 6. Trade Intelligence Dossier
    const dossierParams = {
      asset: btc,
      timeframe: '15M' as const,
      horizon: 'INTRADAY' as const,
      signal: {
        symbol: 'BTC/USD',
        category: 'Crypto' as const,
        price: btc.price,
        decimals: 2,
        zScore: -1.1,
        rsi14: 54,
        realizedVolPct: 42.5,
        ouHalfLifeBars: 14,
        hurstExponent: 0.41,
        regime: 'MEAN_REVERTING' as const,
        regimeConfidencePct: 84,
        expectedEdgeBps: 9.5,
        directionalBias: 'LONG' as const,
      },
      microstructure: {
        orderFlowImbalancePct: 18.4,
        vpinToxicity: 0.24,
        toxicityRegime: 'LOW' as const,
        bidWallPrice: 88500,
        bidWallSize: 12.5,
        askWallPrice: 88800,
        askWallSize: 9.2,
        bidDepthTotal: 84,
        askDepthTotal: 61,
        spreadBps: 0.4,
        aggressiveBuySharePct: 58,
        detectedPatterns: [],
      },
      volSurface: buildVolatilitySurface(42.5, -1.1, 'Crypto'),
      correlations: {
        symbols: ['BTC/USD', 'ETH/USD'],
        matrix: [
          [1, 0.84],
          [0.84, 1],
        ],
        sampleSize: 45,
      },
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: adapter,
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: fixedIso,
    };
    const dos1 = buildTradeIntelligenceDossier(dossierParams);
    const dos2 = buildTradeIntelligenceDossier(dossierParams);
    expect(JSON.stringify(dos1)).toBe(JSON.stringify(dos2));
  });

  it('protects broker credentials from serialization/logs and enforces pre-route connection validation before Execution Desk orders', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const alpacaKey = 'PK_TEST_ALPACA_KEY_123456';
    const alpacaSecret = 'SECRET_ALPACA_SUPER_CONFIDENTIAL_VALUE_999';
    const binanceKey = 'BINANCE_PUBLIC_KEY_778899';
    const binanceSecret = 'BINANCE_HMAC_SECRET_DO_NOT_LOG_112233';

    setTempEnv('ALPACA_API_KEY', alpacaKey);
    setTempEnv('ALPACA_API_SECRET', alpacaSecret);
    setTempEnv('ALPACA_PAPER', 'true');
    setTempEnv('BINANCE_API_KEY', binanceKey);
    setTempEnv('BINANCE_API_SECRET', binanceSecret);
    setTempEnv('BINANCE_USE_TESTNET', 'true');
    setTempEnv('DERIV_ENABLED', 'false');
    setTempEnv('OANDA_ENABLED', 'false');

    // 1. Credential handle never leaks raw secrets in JSON.stringify, util.inspect, or redacted error strings
    const alpacaHandle = resolveApprovedBrokerCredentials('ALPACA');
    expect(alpacaHandle.configured).toBe(true);
    expect(alpacaHandle.maskedHint).toBe('PK****3456');
    expect(alpacaHandle.getSecretValue('apiKey')).toBe(alpacaKey);
    expect(alpacaHandle.getSecretValue('apiSecret')).toBe(alpacaSecret);

    const jsonSerialized = JSON.stringify(alpacaHandle);
    const inspected = util.inspect(alpacaHandle);
    expect(jsonSerialized).not.toContain(alpacaKey);
    expect(jsonSerialized).not.toContain(alpacaSecret);
    expect(inspected).not.toContain(alpacaKey);
    expect(inspected).not.toContain(alpacaSecret);

    const dirtyLog = `HTTP 401 failed: Authorization: Bearer ${alpacaSecret} & signature=abc123def&key=${binanceSecret}`;
    const scrubbed = redactSecretsFromText(dirtyLog);
    expect(scrubbed).not.toContain(alpacaSecret);
    expect(scrubbed).not.toContain(binanceSecret);
    expect(scrubbed).toContain('[REDACTED');

    // 1b. BrokerConfigManager deep payload, Error, and circular object redaction preserves safe diagnostic IDs
    const manager = new BrokerConfigManager();
    const circularObj: Record<string, unknown> = {
      orderId: 'ORD-SAFE-101',
      externalOrderId: 'alp-ext-555',
      maskedCredentialHint: 'PK****3456',
      apiKey: alpacaKey,
      apiSecret: alpacaSecret,
      nested: {
        token: binanceSecret,
        authorization: `Bearer ${alpacaSecret}`,
        cookie: 'session=secretcookievalue',
        err: new Error(`Upstream failed with token=${binanceSecret}`),
      },
    };
    circularObj.self = circularObj;

    const redactedObj = manager.redactSensitivePayload(circularObj);
    const redactedSerialized = JSON.stringify(redactedObj);
    expect(redactedSerialized).not.toContain(alpacaKey);
    expect(redactedSerialized).not.toContain(alpacaSecret);
    expect(redactedSerialized).not.toContain(binanceSecret);
    expect(redactedSerialized).not.toContain('secretcookievalue');
    expect(redactedObj.orderId).toBe('ORD-SAFE-101');
    expect(redactedObj.externalOrderId).toBe('alp-ext-555');
    expect(redactedObj.maskedCredentialHint).toBe('PK****3456');
    expect(redactedObj.apiKey).toBe('[REDACTED]');
    expect(redactedObj.self).toBe('[Circular]');
    expect(
      redactSensitivePayload({ message: `Leaked ${alpacaSecret}` }).message
    ).not.toContain(alpacaSecret);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'exec-desk-validator@atlas.local',
          displayName: 'Execution Validator',
          password: 'Atlas!StrongPassword99',
          role: 'SENIOR_TRADER',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      // 2. Approved-config endpoint exposes status/hints with ZERO secrets
      const cfgRes = await fetch(`${baseUrl}/api/brokers/approved-config`, {
        headers: authHeaders,
      });
      expect(cfgRes.status).toBe(200);
      const cfgRaw = await cfgRes.text();
      expect(cfgRaw).not.toContain(alpacaKey);
      expect(cfgRaw).not.toContain(alpacaSecret);
      expect(cfgRaw).not.toContain(binanceKey);
      expect(cfgRaw).not.toContain(binanceSecret);
      const cfgJson = JSON.parse(cfgRaw) as {
        success: boolean;
        summary: { enabledCount: number; readyForExternalRouting: boolean };
        providers: Array<{ providerId: string; enabled: boolean; verifiedForRouting: boolean }>;
      };
      expect(cfgJson.summary.enabledCount).toBe(2);
      expect(cfgJson.summary.readyForExternalRouting).toBe(false);

      // 2b. Canonical ATLAS tickers map cleanly across Alpaca, OANDA, and Deriv
      expect(mapAtlasSymbolToBrokerSymbol('ALPACA', 'NVDA')).toMatchObject({
        supported: true,
        brokerSymbol: 'NVDA',
      });
      expect(mapAtlasSymbolToBrokerSymbol('ALPACA', 'SPY')).toMatchObject({
        supported: true,
        brokerSymbol: 'SPY',
      });
      expect(mapAtlasSymbolToBrokerSymbol('OANDA', 'GOLD')).toMatchObject({
        supported: true,
        brokerSymbol: 'XAU_USD',
      });
      expect(mapAtlasSymbolToBrokerSymbol('DERIV', 'GOLD')).toMatchObject({
        supported: true,
        brokerSymbol: 'frxXAUUSD',
      });

      // 2c. /api/brokers/status requires authentication
      const unauthStatusRes = await fetch(`${baseUrl}/api/brokers/status`);
      expect(unauthStatusRes.status).toBe(401);
      expect(unauthStatusRes.headers.get('cache-control')).toContain('no-store');

      // 3. Mock upstream HTTP fetch: Binance OK, Alpaca returns 401 -> order MUST be blocked (422)
      const originalFetch = globalThis.fetch;
      let alpacaAccountStatus = 401;
      let capturedAlpacaOrderHeaders: Record<string, string> = {};
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const method = (init?.method ?? 'GET').toUpperCase();
        if (
          url.startsWith('https://paper-api.alpaca.markets/v2/account') ||
          url.startsWith('https://api.alpaca.markets/v2/account')
        ) {
          return new Response(
            alpacaAccountStatus === 200
              ? JSON.stringify({
                  account_number: 'PA99887766',
                  status: 'ACTIVE',
                  currency: 'USD',
                  cash: '25000',
                  equity: '25400',
                  buying_power: '25000',
                })
              : JSON.stringify({ message: 'forbidden' }),
            {
              status: alpacaAccountStatus,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        if (url === 'https://paper-api.alpaca.markets/v2/positions') {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://paper-api.alpaca.markets/v2/orders?status=open') {
          return new Response(
            JSON.stringify([
              {
                id: 'alp-open-1',
                client_order_id: 'cli-open-1',
                symbol: 'AAPL',
                side: 'buy',
                type: 'limit',
                qty: '1',
                filled_qty: '0',
                limit_price: '220',
                status: 'new',
                created_at: '2026-11-17T00:00:00.000Z',
              },
            ]),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        if (url === 'https://paper-api.alpaca.markets/v2/orders' && method === 'POST') {
          const hdrs = new Headers(init?.headers);
          capturedAlpacaOrderHeaders = {
            key: hdrs.get('APCA-API-KEY-ID') ?? '',
            secret: hdrs.get('APCA-API-SECRET-KEY') ?? '',
          };
          return new Response(
            JSON.stringify({
              id: 'alp-ord-9001',
              client_order_id: 'atlas-test-client-1',
              status: 'filled',
              filled_qty: '0.1',
              filled_avg_price: '88000',
            }),
            {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        if (
          url === 'https://paper-api.alpaca.markets/v2/orders/alp-open-1' &&
          method === 'DELETE'
        ) {
          return new Response(null, { status: 204 });
        }
        if (url.startsWith('https://testnet.binance.vision/api/v3/account')) {
          return new Response(
            JSON.stringify({ accountType: 'SPOT', canTrade: true }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        return originalFetch(input, init);
      });

      const blockedOrderRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'ALPACA',
        }),
      });
      expect(blockedOrderRes.status).toBe(422);
      const blockedJson = (await blockedOrderRes.json()) as {
        success: boolean;
        code: string;
        reason: string;
        providerValidation: { failedProviders: string[] };
      };
      expect(blockedJson.success).toBe(false);
      expect(blockedJson.code).toBe('PROVIDER_CONNECTION_UNVERIFIED');
      expect(blockedJson.providerValidation.failedProviders).toContain('ALPACA');
      expect(blockedJson.reason).not.toContain(alpacaSecret);

      // 3b. /api/brokers/status reports DEGRADED health for enabled providers without leaking secrets
      const degradedStatusRes = await originalFetch(`${baseUrl}/api/brokers/status`, {
        headers: authHeaders,
      });
      expect(degradedStatusRes.status).toBe(200);
      const degradedRaw = await degradedStatusRes.text();
      expect(degradedRaw).not.toContain(alpacaKey);
      expect(degradedRaw).not.toContain(alpacaSecret);
      expect(degradedRaw).not.toContain(binanceKey);
      expect(degradedRaw).not.toContain(binanceSecret);
      const degradedStatusJson = JSON.parse(degradedRaw) as {
        success: boolean;
        overallHealth: string;
        summary: {
          totalApproved: number;
          enabledCount: number;
          verifiedCount: number;
          degradedCount: number;
          readyForExternalRouting: boolean;
        };
        enabledProviders: Array<{
          providerId: string;
          connectionStatus: string;
          latencyHistory: unknown[];
          bottleneckSeverity: string;
        }>;
        allProviders: Array<{ providerId: string }>;
      };
      expect(degradedStatusJson.success).toBe(true);
      expect(degradedStatusJson.overallHealth).toBe('DEGRADED');
      expect(degradedStatusJson.summary.totalApproved).toBe(8);
      expect(degradedStatusJson.summary.enabledCount).toBe(2);
      expect(degradedStatusJson.summary.verifiedCount).toBe(1);
      expect(degradedStatusJson.summary.degradedCount).toBe(1);
      expect(degradedStatusJson.summary.readyForExternalRouting).toBe(false);
      expect(degradedStatusJson.enabledProviders).toHaveLength(2);
      expect(degradedStatusJson.allProviders).toHaveLength(8);
      expect(
        Array.isArray(degradedStatusJson.enabledProviders[0].latencyHistory)
      ).toBe(true);
      expect(typeof degradedStatusJson.enabledProviders[0].bottleneckSeverity).toBe('string');

      // 4. Now make Alpaca probe succeed -> /api/brokers/status?verify=true&forceFresh=true reports NOMINAL -> external order dispatches (200)
      alpacaAccountStatus = 200;
      const valRes = await originalFetch(
        `${baseUrl}/api/brokers/status?verify=true&forceFresh=true`,
        { headers: authHeaders }
      );
      expect(valRes.status).toBe(200);
      const valRaw = await valRes.text();
      expect(valRaw).not.toContain(alpacaKey);
      expect(valRaw).not.toContain(alpacaSecret);
      expect(valRaw).not.toContain(binanceKey);
      expect(valRaw).not.toContain(binanceSecret);
      const valJson = JSON.parse(valRaw) as {
        success: boolean;
        overallHealth: string;
        summary: {
          verifiedCount: number;
          degradedCount: number;
          readyForExternalRouting: boolean;
        };
        validationResults: Array<{ providerId: string; verifiedForRouting: boolean }>;
      };
      expect(valJson.success).toBe(true);
      expect(valJson.overallHealth).toBe('NOMINAL');
      expect(valJson.summary.verifiedCount).toBe(2);
      expect(valJson.summary.degradedCount).toBe(0);
      expect(valJson.summary.readyForExternalRouting).toBe(true);
      expect(valJson.validationResults).toHaveLength(2);
      expect(fetchSpy).toHaveBeenCalled();

      const allowedOrderRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'ALPACA',
        }),
      });
      expect(allowedOrderRes.status).toBe(200);
      const allowedRaw = await allowedOrderRes.text();
      expect(allowedRaw).not.toContain(alpacaKey);
      expect(allowedRaw).not.toContain(alpacaSecret);
      const allowedJson = JSON.parse(allowedRaw) as {
        success: boolean;
        orderId: string;
        externalOrderId: string | null;
        externalBrokerProvider: string | null;
      };
      expect(allowedJson.success).toBe(true);
      expect(allowedJson.orderId).toBeTruthy();
      expect(allowedJson.externalOrderId).toBe('alp-ord-9001');
      expect(allowedJson.externalBrokerProvider).toBe('ALPACA');
      expect(capturedAlpacaOrderHeaders.key).toBe(alpacaKey);
      expect(capturedAlpacaOrderHeaders.secret).toBe(alpacaSecret);

      // 4b. Sync Alpaca account snapshot -> 200, contains equity + openOrders, zero secrets
      const acctRes = await originalFetch(
        `${baseUrl}/api/brokers/approved-config/ALPACA/account`,
        { headers: authHeaders }
      );
      expect(acctRes.status).toBe(200);
      const acctRaw = await acctRes.text();
      expect(acctRaw).not.toContain(alpacaKey);
      expect(acctRaw).not.toContain(alpacaSecret);
      const acctJson = JSON.parse(acctRaw) as {
        success: boolean;
        account: {
          equity: number;
          buyingPower: number;
          openOrders: Array<{ externalOrderId: string }>;
        };
      };
      expect(acctJson.success).toBe(true);
      expect(acctJson.account.equity).toBe(25400);
      expect(acctJson.account.openOrders.some((o) => o.externalOrderId === 'alp-open-1')).toBe(true);

      // 4c. Cancel resting external Alpaca order -> 200
      const cancelExtRes = await originalFetch(
        `${baseUrl}/api/brokers/approved-config/ALPACA/orders/alp-open-1/cancel`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ symbol: 'AAPL' }),
        }
      );
      expect(cancelExtRes.status).toBe(200);
      const cancelExtJson = (await cancelExtRes.json()) as {
        success: boolean;
        result: { canceled: boolean; externalOrderId: string };
      };
      expect(cancelExtJson.success).toBe(true);
      expect(cancelExtJson.result.canceled).toBe(true);
      expect(cancelExtJson.result.externalOrderId).toBe('alp-open-1');

      // 4d. Unsupported symbol on external provider -> 422 UNSUPPORTED_SYMBOL_FOR_BROKER
      const badSymRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'EUR/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 1000,
          price: 1.08,
          executionMode: 'ASSISTED',
          brokerProviderId: 'BINANCE',
        }),
      });
      expect(badSymRes.status).toBe(422);
      const badSymJson = (await badSymRes.json()) as { code: string };
      expect(badSymJson.code).toBe('UNSUPPORTED_SYMBOL_FOR_BROKER');

      // 4e. Live mode without BROKER_LIVE_PROMOTE permission -> 403 LIVE_EXECUTION_FORBIDDEN_ROLE
      setTempEnv('ALPACA_PAPER', 'false');
      await originalFetch(`${baseUrl}/api/brokers/validate-connections`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ forceFresh: true }),
      });
      const liveBlockedRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'ALPACA',
        }),
      });
      expect(liveBlockedRes.status).toBe(403);
      const liveBlockedJson = (await liveBlockedRes.json()) as { code: string };
      expect(liveBlockedJson.code).toBe('LIVE_EXECUTION_FORBIDDEN_ROLE');
      setTempEnv('ALPACA_PAPER', 'true');
      await originalFetch(`${baseUrl}/api/brokers/validate-connections`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ forceFresh: true }),
      });

      // 5. Enabling OANDA without credentials blocks order routing immediately
      const toggleRes = await originalFetch(
        `${baseUrl}/api/brokers/approved-config/OANDA/toggle`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ enabled: true }),
        }
      );
      expect(toggleRes.status).toBe(200);

      const missingCredsOrder = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          price: 88000,
          executionMode: 'ASSISTED',
        }),
      });
      expect(missingCredsOrder.status).toBe(422);
      const missingCredsJson = (await missingCredsOrder.json()) as {
        code: string;
        providerValidation: { failedProviders: string[] };
      };
      expect(missingCredsJson.code).toBe('PROVIDER_CONNECTION_UNVERIFIED');
      expect(missingCredsJson.providerValidation.failedProviders).toContain('OANDA');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('auto-connects all Uganda-eligible brokers (Bybit, OKX, MetaApi MT4/MT5, IBKR) and routes AUTO_BEST orders with zero secret leakage', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const bybitSecret = 'BYBIT_TOP_SECRET_HMAC_9988';
    const okxPass = 'OKX_SUPER_PASS_7766';
    const metaApiToken = 'METAAPI_CONFIDENTIAL_TOKEN_4455';
    const metaApiAcct = 'mt5-acct-uganda-001122';

    setTempEnv('BYBIT_API_KEY', 'BYBIT_KEY_123456');
    setTempEnv('BYBIT_API_SECRET', bybitSecret);
    setTempEnv('BYBIT_USE_TESTNET', 'true');
    setTempEnv('OKX_API_KEY', 'OKX_KEY_123456');
    setTempEnv('OKX_API_SECRET', 'OKX_SECRET_654321');
    setTempEnv('OKX_PASSPHRASE', okxPass);
    setTempEnv('OKX_USE_DEMO', 'true');
    setTempEnv('METAAPI_TOKEN', metaApiToken);
    setTempEnv('METAAPI_ACCOUNT_ID', metaApiAcct);
    setTempEnv('METAAPI_REGION', 'london');
    setTempEnv('METAAPI_BROKER_LABEL', 'Exness MT5');
    setTempEnv('METAAPI_ENVIRONMENT', 'demo');

    // 1. Credential handles conceal raw secrets from JSON & redactSecretsFromText catches passphrases/tokens
    const okxCreds = resolveApprovedBrokerCredentials('OKX');
    expect(okxCreds.configured).toBe(true);
    expect(okxCreds.isSandboxOrPaper).toBe(true);
    expect(JSON.stringify(okxCreds)).not.toContain(okxPass);

    const metaCreds = resolveApprovedBrokerCredentials('METAAPI_MT5');
    expect(metaCreds.configured).toBe(true);
    expect(metaCreds.endpointBase).toBe('https://mt-client-api-v1.london.agiliumtrade.ai');
    expect(JSON.stringify(metaCreds)).not.toContain(metaApiToken);
    expect(redactSecretsFromText(`Leak ${okxPass} and ${metaApiToken}`)).not.toContain(okxPass);

    // 2. Symbol mapping across newly integrated providers
    expect(mapAtlasSymbolToBrokerSymbol('BYBIT', 'BTC/USD')).toMatchObject({
      supported: true,
      brokerSymbol: 'BTCUSDT',
    });
    expect(mapAtlasSymbolToBrokerSymbol('OKX', 'ETH/USD')).toMatchObject({
      supported: true,
      brokerSymbol: 'ETH-USDT',
    });
    expect(mapAtlasSymbolToBrokerSymbol('METAAPI_MT5', 'GOLD')).toMatchObject({
      supported: true,
      brokerSymbol: 'XAUUSD',
    });
    expect(mapAtlasSymbolToBrokerSymbol('IBKR', 'EUR/USD')).toMatchObject({
      supported: true,
      brokerSymbol: 'EUR.USD',
    });

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'uganda-auto@atlas.local',
          displayName: 'Auto Connect Trader',
          password: 'Atlas!StrongPassword99',
          role: 'SENIOR_TRADER',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const originalFetch = globalThis.fetch;
      let capturedMetaTradePayload: Record<string, unknown> | null = null;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url.startsWith('https://api-testnet.bybit.com/v5/account/wallet-balance')) {
          return new Response(
            JSON.stringify({
              retCode: 0,
              retMsg: 'OK',
              result: { list: [{ accountType: 'UNIFIED', totalEquity: '12000', totalAvailableBalance: '10000' }] },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.startsWith('https://www.okx.com/api/v5/account/balance')) {
          return new Response(
            JSON.stringify({
              code: '0',
              msg: '',
              data: [{ totalEq: '15000', details: [] }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (
          url ===
          `https://mt-client-api-v1.london.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(
            metaApiAcct
          )}/account-information`
        ) {
          return new Response(
            JSON.stringify({
              broker: 'Exness-MT5Real9',
              server: 'Exness-MT5Trial9',
              currency: 'USD',
              balance: 500,
              equity: 525,
              freeMargin: 480,
              type: 'ACCOUNT_TRADE_MODE_DEMO',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (
          url ===
            `https://mt-client-api-v1.london.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(
              metaApiAcct
            )}/trade` &&
          method === 'POST'
        ) {
          capturedMetaTradePayload = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >;
          return new Response(
            JSON.stringify({
              numericCode: 0,
              stringCode: 'TRADE_RETCODE_DONE',
              message: 'Order executed',
              orderId: 'mt5-ord-8877',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        // Public ping endpoints for unconfigured providers
        if (url.startsWith('https://data-api.binance.vision/api/v3/time')) {
          return new Response(JSON.stringify({ serverTime: Date.now() }), { status: 200 });
        }
        if (url.startsWith('https://data.alpaca.markets/')) {
          return new Response(JSON.stringify({ timestamp: new Date().toISOString() }), { status: 200 });
        }

        return originalFetch(input, init);
      });

      // 3. Auto-connect verifies BYBIT, OKX, METAAPI_MT5 automatically with zero secret leakage
      const autoRes = await originalFetch(`${baseUrl}/api/brokers/auto-connect`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ probePublic: true, forceFresh: true }),
      });
      expect(autoRes.status).toBe(200);
      const autoRaw = await autoRes.text();
      expect(autoRaw).not.toContain(bybitSecret);
      expect(autoRaw).not.toContain(okxPass);
      expect(autoRaw).not.toContain(metaApiToken);

      const autoJson = JSON.parse(autoRaw) as {
        success: boolean;
        overallHealth: string;
        autoConnect: { configuredCount: number; verifiedCount: number; errorCount: number };
      };
      expect(autoJson.success).toBe(true);
      expect(autoJson.overallHealth).toBe('NOMINAL');
      expect(autoJson.autoConnect.configuredCount).toBe(3);
      expect(autoJson.autoConnect.verifiedCount).toBe(3);

      // 4. AUTO_BEST selects METAAPI_MT5 for EUR/USD and executes order cleanly
      expect(selectBestProviderForSymbol('EUR/USD').providerId).toBe('METAAPI_MT5');
      const autoOrderRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'EUR/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 1000,
          price: 1.085,
          executionMode: 'ASSISTED',
          brokerProviderId: 'AUTO_BEST',
        }),
      });
      expect(autoOrderRes.status).toBe(200);
      const autoOrderJson = (await autoOrderRes.json()) as {
        success: boolean;
        autoRouted: boolean;
        externalBrokerProvider: string | null;
        externalOrderId: string | null;
      };
      expect(autoOrderJson.success).toBe(true);
      expect(autoOrderJson.autoRouted).toBe(true);
      expect(autoOrderJson.externalBrokerProvider).toBe('METAAPI_MT5');
      expect(autoOrderJson.externalOrderId).toBe('mt5-ord-8877');
      expect(capturedMetaTradePayload).toMatchObject({
        actionType: 'ORDER_TYPE_BUY',
        symbol: 'EURUSD',
      });

      // 5. Disable all external providers -> AUTO_BEST safely falls back to PAPER_SIM when no external route is enabled
      for (const pid of ['BYBIT', 'OKX', 'METAAPI_MT5']) {
        await originalFetch(`${baseUrl}/api/brokers/approved-config/${pid}/toggle`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ enabled: false }),
        });
      }
      const paperFallbackRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.05,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'AUTO_BEST',
        }),
      });
      expect(paperFallbackRes.status).toBe(200);
      const paperFallbackJson = (await paperFallbackRes.json()) as {
        success: boolean;
        autoRouted: boolean;
        externalBrokerProvider: string | null;
      };
      expect(paperFallbackJson.success).toBe(true);
      expect(paperFallbackJson.autoRouted).toBe(true);
      expect(paperFallbackJson.externalBrokerProvider).toBeNull();

      // 6. Enabled-but-unverified external broker must fail closed (NO_ELIGIBLE_EXTERNAL_ROUTE)
      recordExternalProbeOutcome('BYBIT', {
        connectionStatus: 'ERROR',
        maskedCredentialHint: 'BY****ERR',
        latencyMs: 12,
        statusDetail: 'Probe failed',
      });
      await originalFetch(`${baseUrl}/api/brokers/approved-config/BYBIT/toggle`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ enabled: true }),
      });
      const unverifiedSelect = selectBestProviderForSymbol('BTC/USD');
      expect(unverifiedSelect.providerId).toBeNull();
      expect(unverifiedSelect.code).toBe('NO_ELIGIBLE_EXTERNAL_ROUTE');

      const blockedAutoRes = await originalFetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.05,
          price: 88000,
          executionMode: 'ASSISTED',
          brokerProviderId: 'AUTO_BEST',
        }),
      });
      expect(blockedAutoRes.status).toBe(422);
      const blockedAutoJson = (await blockedAutoRes.json()) as { code: string };
      expect(blockedAutoJson.code).toBe('NO_ELIGIBLE_EXTERNAL_ROUTE');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('tracks bounded real-probe RTT latencyHistory, P95/mean stats, and bottleneck severity per broker', () => {
    setTempEnv('BYBIT_API_KEY', 'BYBIT_LAT_KEY_1234');
    setTempEnv('BYBIT_API_SECRET', 'BYBIT_LAT_SECRET_9999');

    expect(classifyLatencyBottleneck(null)).toBe('UNKNOWN');
    expect(classifyLatencyBottleneck(82.4, 'CONNECTED_PAPER_SANDBOX')).toBe('NOMINAL');
    expect(classifyLatencyBottleneck(210.0, 'CONNECTED_PAPER_SANDBOX')).toBe('ELEVATED');
    expect(classifyLatencyBottleneck(450.5, 'CONNECTED_PAPER_SANDBOX')).toBe('BOTTLENECK');

    // Push 24 samples to confirm ring buffer caps at 20 and preserves most recent bottleneck sample
    for (let i = 1; i <= 24; i += 1) {
      const latencyMs = i === 24 ? 480 : 40 + i;
      recordExternalProbeOutcome('BYBIT', {
        connectionStatus: 'CONNECTED_PAPER_SANDBOX',
        maskedCredentialHint: 'BY****1234',
        latencyMs,
        statusDetail: `Probe #${i} ok`,
        validatedAtIso: `2026-11-18T12:00:${String(i).padStart(2, '0')}.000Z`,
      });
    }

    const manager = new BrokerConfigManager();
    manager.recordProbeOutcome('DERIV', {
      connectionStatus: 'CONNECTED_PAPER_SANDBOX',
      maskedCredentialHint: 'VR****1111',
      latencyMs: 185,
      statusDetail: 'WS heartbeat ok',
    });
    const derivPublic = manager.getPublicConfigs().find((p) => p.providerId === 'DERIV')!;
    expect(derivPublic.bottleneckSeverity).toBe('ELEVATED');
    expect(derivPublic.latencyHistory).toHaveLength(1);

    const bybitPublic = resolveApprovedBrokerCredentials('BYBIT');
    expect(bybitPublic.configured).toBe(true);

    // Check singleton state updated by recordExternalProbeOutcome
    const bybitCfg = getApprovedBrokerPublicConfigs().find((p) => p.providerId === 'BYBIT')!;
    expect(bybitCfg.latencyHistory).toHaveLength(20);
    expect(bybitCfg.lastLatencyMs).toBe(480);
    expect(bybitCfg.maxLatencyMs).toBe(480);
    expect(bybitCfg.p95LatencyMs).toBe(63);
    expect(bybitCfg.avgLatencyMs).toBeGreaterThan(50);
    expect(bybitCfg.bottleneckSeverity).toBe('BOTTLENECK');
  });
});
