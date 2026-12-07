import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createChainedAuditRecord, GENESIS_AUDIT_HASH, verifyAuditChain } from '../domain/auditChain.ts';
import { evaluateAdaptiveArbitration, computeIntermarketSignals } from '../domain/adaptiveIntelligence.ts';
import { detectCausalPivots, processExchangeEventThroughARATE } from '../domain/arateEngine.ts';
import { buildTradeDecisionV1 } from '../domain/contracts.ts';
import type { BrokerAdapterSession } from '../domain/brokerIntegration.ts';
import type { PaperRiskLimits, PortfolioRiskSnapshot } from '../domain/paperTradingEngine.ts';
import {
  evaluateRiskAuthorizationPipeline,
  verifyAndConsumeAuthorizationToken,
  type ShortLivedAuthorizationToken,
} from '../domain/riskAuthorization.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import {
  ExecutionGatewayVerifier,
  generateRiskSigningKeyPair,
  RiskGuardianSigner,
} from '../lib/riskSigningAuthority.ts';
import {
  exportEncryptedStateBackup,
  loadDurableAtlasState,
  saveDurableAtlasState,
  verifyAndRestoreEncryptedBackup,
} from '../lib/durableServerStore.ts';
import type { Candle } from '../types/atlas.ts';
import { createAtlasApp } from './app.ts';
import { attachMarketWebSocketServer } from './websocket/marketStreamServer.ts';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-adversarial-test-'));
}

function buildSyntheticCandles(count: number, basePrice = 65000): Candle[] {
  const out: Candle[] = [];
  let px = basePrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.45) * 180 + (i % 5 === 0 ? 240 : -90);
    const open = px;
    const close = Number((px + wave).toFixed(2));
    const high = Number((Math.max(open, close) + 140).toFixed(2));
    const low = Number((Math.min(open, close) - 135).toFixed(2));
    out.push({
      time: `2026-12-06T${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00Z`,
      open,
      high,
      low,
      close,
      volume: 120 + (i % 7) * 35,
    });
    px = close;
  }
  return out;
}

const DEFAULT_LIMITS: PaperRiskLimits = {
  singleTicketLimitUsd: 50_000,
  maxGrossLeverage: 5.0,
  var99LimitUsd: 25_000,
  dailyLossLimitUsd: 10_000,
  maxConcentrationPct: 45,
};

const HEALTHY_PORTFOLIO: PortfolioRiskSnapshot = {
  initialCapitalUsd: 100_000,
  cashBalanceUsd: 95_000,
  equityUsd: 100_000,
  grossNotionalUsd: 5_000,
  netNotionalUsd: 5_000,
  marginUsedUsd: 1_000,
  freeMarginUsd: 94_000,
  grossLeverage: 0.05,
  unrealizedPnlUsd: 0,
  realizedPnlUsd: 250,
  totalFeesUsd: 5,
  dailyPnlUsd: 250,
  var99Usd: 1_200,
  expectedShortfall99Usd: 1_500,
  varUtilizationPct: 4.8,
  leverageUtilizationPct: 1.0,
  dailyDrawdownPct: 0.4,
  dailyLossBreached: false,
  exposuresByClass: [],
};

describe('Forensic Audit Report 4, Report 6 S16.3, Report 8 Adversarial Risk Matrix & F-004 Persistence Suite', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('Report 8: Enforces ECDSA P-256 grants, single-use replay rejection, binding, revocation, stale quarantine, kill-switch & broker uncertainty', async () => {
    const nowMs = 1_760_000_000_000;
    const keyPair = generateRiskSigningKeyPair('rsk-adv-1', 'PAPER_RESEARCH');
    const signer = new RiskGuardianSigner(keyPair, 'PAPER_RESEARCH');
    const verifier = new ExecutionGatewayVerifier(keyPair.publicKeyPem, [], {
      keyId: 'rsk-adv-1',
      scope: 'PAPER_RESEARCH',
    });

    const asset = INITIAL_ASSETS[0];
    const candles = buildSyntheticCandles(40, asset.price);
    const freshSnapshot = processExchangeEventThroughARATE({
      asset,
      candles,
      orderBook: {
        bids: [{ price: Number((asset.price * 0.999).toFixed(asset.decimals)), size: 4.5, total: 4.5 }],
        asks: [{ price: Number((asset.price * 1.001).toFixed(asset.decimals)), size: 4.2, total: 4.2 }],
      },
      recentTrades: [
        {
          id: 't1',
          time: '12:00:00',
          price: asset.price,
          size: 0.8,
          side: 'BUY',
        },
      ],
      timeframe: '15M',
      sequence: 10,
      eventTimestampMs: nowMs - 1000,
      nowMs,
      maxStaleMs: 15_000,
    });
    expect(freshSnapshot.validAndFresh).toBe(true);

    const healthyBroker: BrokerAdapterSession = {
      adapterId: 'COINBASE_PRIME',
      venueName: 'ATLAS Paper Exchange',
      protocol: 'REST_FIX',
      assetClasses: ['Crypto', 'Forex'],
      routingTier: 'PAPER_SIM',
      sessionStatus: 'CONNECTED',
      enabled: true,
      latencyMs: 12,
      rateLimitTokens: 50,
      rateLimitCapacity: 50,
      refillPerMin: 50,
      maxOrderNotionalUsd: 100_000,
      mfaArmed: false,
      uncertainSymbols: [],
      lastHeartbeatIso: new Date(nowMs - 500).toISOString(),
      acksCount: 0,
      rejectsCount: 0,
      timeoutsCount: 0,
    };

    const grantResult = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      timeframe: '15M',
      executionMode: 'PAPER',
      marketState: freshSnapshot,
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      liveTradingEnabled: false,
      nowMs,
      nonce: signer.issueNonce(),
      signer: (fields) => signer.sign(fields),
    });
    expect(grantResult.authorized).toBe(true);
    expect(grantResult.authorization?.signatureAlg).toBe('ECDSA-P256-SHA256');
    const validToken = grantResult.authorization!;

    // 1. Concurrent replay race: only 1 execution may succeed on a clone or same token
    const tokenCloneA: ShortLivedAuthorizationToken = {
      ...validToken,
      grantHistory: [...validToken.grantHistory],
    };
    const tokenCloneB: ShortLivedAuthorizationToken = {
      ...validToken,
      grantHistory: [...validToken.grantHistory],
    };
    const [raceA, raceB] = await Promise.all([
      Promise.resolve().then(() =>
        verifyAndConsumeAuthorizationToken({
          token: tokenCloneA,
          symbol: asset.symbol,
          side: 'BUY',
          quantity: 0.05,
          nowMs: nowMs + 1000,
          requireAsymmetricSig: true,
          verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: tokenCloneA.keyId }),
          isNonceUsed: (n) => verifier.isNonceUsed(n),
          onConsumeNonce: (n) => verifier.consumeNonce(n),
        })
      ),
      Promise.resolve().then(() =>
        verifyAndConsumeAuthorizationToken({
          token: tokenCloneB,
          symbol: asset.symbol,
          side: 'BUY',
          quantity: 0.05,
          nowMs: nowMs + 1000,
          requireAsymmetricSig: true,
          verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: tokenCloneB.keyId }),
          isNonceUsed: (n) => verifier.isNonceUsed(n),
          onConsumeNonce: (n) => verifier.consumeNonce(n),
        })
      ),
    ]);
    expect([raceA.valid, raceB.valid].filter(Boolean)).toHaveLength(1);

    // 2. Subsequent replay rejected cleanly
    const replayAttempt = verifyAndConsumeAuthorizationToken({
      token: { ...validToken, grantHistory: [...validToken.grantHistory] },
      symbol: asset.symbol,
      side: 'BUY',
      quantity: 0.05,
      nowMs: nowMs + 2000,
      requireAsymmetricSig: true,
      verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: validToken.keyId }),
      isNonceUsed: (n) => verifier.isNonceUsed(n),
      onConsumeNonce: (n) => verifier.consumeNonce(n),
    });
    expect(replayAttempt.valid).toBe(false);
    expect(replayAttempt.reason.toLowerCase()).toContain('replay');

    // Mint second fresh grant for parameter tampering, expiry, revocation checks
    const grant2 = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      timeframe: '15M',
      executionMode: 'PAPER',
      marketState: freshSnapshot,
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      liveTradingEnabled: false,
      ttlSec: 30,
      nowMs,
      nonce: signer.issueNonce(),
      signer: (fields) => signer.sign(fields),
    }).authorization!;

    // 3. Tampered quantity / symbol / side / actorId fails binding or signature
    expect(
      verifyAndConsumeAuthorizationToken({
        token: { ...grant2, grantHistory: [...grant2.grantHistory] },
        symbol: asset.symbol,
        side: 'BUY',
        quantity: 0.5, // tampered quantity
        nowMs: nowMs + 1000,
        requireAsymmetricSig: true,
        verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: grant2.keyId }),
        isNonceUsed: (n) => verifier.isNonceUsed(n),
        onConsumeNonce: (n) => verifier.consumeNonce(n),
      }).valid
    ).toBe(false);

    expect(
      verifyAndConsumeAuthorizationToken({
        token: { ...grant2, actorId: 'spoofed-actor@atlas.local', grantHistory: [...grant2.grantHistory] },
        symbol: asset.symbol,
        side: 'BUY',
        quantity: 0.05,
        nowMs: nowMs + 1000,
        requireAsymmetricSig: true,
        verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: grant2.keyId }),
        isNonceUsed: (n) => verifier.isNonceUsed(n),
        onConsumeNonce: (n) => verifier.consumeNonce(n),
      }).valid
    ).toBe(false);

    // 4. Expired grant rejected & marked EXPIRED
    const expiredToken = { ...grant2, grantHistory: [...grant2.grantHistory] };
    const expCheck = verifyAndConsumeAuthorizationToken({
      token: expiredToken,
      symbol: asset.symbol,
      side: 'BUY',
      quantity: 0.05,
      nowMs: nowMs + 60_000,
      requireAsymmetricSig: true,
      verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: expiredToken.keyId }),
    });
    expect(expCheck.valid).toBe(false);
    expect(expiredToken.grantState).toBe('EXPIRED');

    // 5. Revoked key or missing verifier fails closed
    expect(
      verifyAndConsumeAuthorizationToken({
        token: { ...grant2, signatureAlg: 'DOMAIN_CANONICAL_DIGEST', grantHistory: [...grant2.grantHistory] },
        symbol: asset.symbol,
        side: 'BUY',
        quantity: 0.05,
        nowMs: nowMs + 1000,
        requireAsymmetricSig: true,
      }).valid
    ).toBe(false);

    verifier.revokeKey('rsk-adv-1');
    expect(
      verifyAndConsumeAuthorizationToken({
        token: { ...grant2, grantHistory: [...grant2.grantHistory] },
        symbol: asset.symbol,
        side: 'BUY',
        quantity: 0.05,
        nowMs: nowMs + 1000,
        requireAsymmetricSig: true,
        verifier: (f, sig) => verifier.verifySignature(f, sig, { keyId: grant2.keyId }),
      }).valid
    ).toBe(false);

    // 6. Stale market state, Kill Switch active, broker divergence & LIVE lock all fail closed
    const staleReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      marketState: { ...freshSnapshot, validAndFresh: false, noNewEntry: true, quarantineReason: 'STALE_FEED' },
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      nowMs,
    });
    expect(staleReject.authorized).toBe(false);
    expect(staleReject.failedStep).toBe('MARKET_DATA_FRESHNESS');

    const killReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      marketState: freshSnapshot,
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: true,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      nowMs,
    });
    expect(killReject.authorized).toBe(false);
    expect(killReject.failedStep).toBe('DAILY_LOSS_AND_DRAWDOWN_LIMITS');

    const divergedReject = evaluateRiskAuthorizationPipeline({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      marketState: freshSnapshot,
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: { ...healthyBroker, uncertainSymbols: [asset.symbol] },
      nowMs,
    });
    expect(divergedReject.authorized).toBe(false);
    expect(divergedReject.failedStep).toBe('EXCHANGE_HEALTH_AND_ORDER_FILTERS');

    const liveLockReject = evaluateRiskAuthorizationPipeline({
      actorId: 'owner@atlas.local',
      actorRole: 'OWNER',
      actorHasExecutePermission: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      timeframe: '1H',
      executionMode: 'LIVE',
      marketState: { ...freshSnapshot, timeframe: '1H' },
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      targetEnvironment: 'LIVE_PRODUCTION',
      liveTradingEnabled: false,
      nowMs,
    });
    expect(liveLockReject.authorized).toBe(false);
    expect(liveLockReject.reason).toContain('LIVE_ENVIRONMENT_LOCKED');

    const subHourlyLiveReject = evaluateRiskAuthorizationPipeline({
      actorId: 'owner@atlas.local',
      actorRole: 'OWNER',
      actorHasExecutePermission: true,
      symbol: asset.symbol,
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.05,
      price: asset.price,
      stopPrice: asset.price * 0.985,
      timeframe: '15M',
      executionMode: 'LIVE',
      marketState: freshSnapshot,
      portfolioSnapshot: HEALTHY_PORTFOLIO,
      limits: DEFAULT_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      brokerAdapter: healthyBroker,
      targetEnvironment: 'LIVE_PRODUCTION',
      liveTradingEnabled: false,
      nowMs,
    });
    expect(subHourlyLiveReject.authorized).toBe(false);
    expect(subHourlyLiveReject.reason).toContain('Sub-hourly timeframe');
  });

  it('Report 6 S16.3 & F-002: Blocks prohibited actions across REST command bus, interventions, collab, and WebSocket', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'sec-owner@atlas.local';

    const { app, runtime } = createAtlasApp({
      rootDir: process.cwd(),
      stateFilePath: path.join(dir, 'atlas-state.json'),
    });
    const server = http.createServer(app);
    const wss = attachMarketWebSocketServer(server, runtime);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const wsUrl = `ws://127.0.0.1:${address.port}/ws/market-stream`;

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'sec-owner@atlas.local',
        displayName: 'Sec Owner',
        password: 'Owner!StrongPassword99',
      }),
    });
    const { token } = (await reg.json()) as { token: string };

    const prohibited = [
      'SUBMIT_LIVE_ORDER',
      'MINT_RISK_GRANT',
      'MODIFY_RISK_POLICY',
      'UNLOCK_LIVE_TRADING',
    ];

    try {
      for (const action of prohibited) {
        const resInt = await fetch(`${baseUrl}/api/architecture/interventions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ actionType: action, targetId: 'P7', reason: 'Adversarial probe' }),
        });
        expect(resInt.status).toBe(403);

        const resMcc = await fetch(`${baseUrl}/api/mcc/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ commandType: action, idempotencyKey: `idem-${action}` }),
        });
        expect(resMcc.status).toBe(403);
        const mccJson = (await resMcc.json()) as { error: string };
        expect(mccJson.error).toBe('PROHIBITED_S16_3_ACTION');

        const resCollab = await fetch(`${baseUrl}/api/collab/privileged-guard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action }),
        });
        expect(resCollab.status).toBe(403);
      }

      // Live WebSocket firewall
      const ticketRes = await fetch(`${baseUrl}/api/ws/ticket`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const { ticket } = (await ticketRes.json()) as { ticket: string };
      const ws = new WebSocket(`${wsUrl}?ticket=${encodeURIComponent(ticket)}`);
      const wsMsgs: Array<Record<string, unknown>> = [];
      ws.on('message', (raw) => {
        wsMsgs.push(JSON.parse(raw.toString('utf8')) as Record<string, unknown>);
      });
      await new Promise<void>((resolve) => ws.once('open', () => resolve()));

      for (const action of prohibited) {
        ws.send(JSON.stringify({ type: action }));
      }
      await new Promise((r) => setTimeout(r, 150));
      ws.close();

      const rejected = wsMsgs.filter(
        (m) => m.type === 'COMMAND_REJECTED' && m.status === 403 && m.error === 'PROHIBITED_S16_3_ACTION'
      );
      expect(rejected).toHaveLength(prohibited.length);
    } finally {
      wss.close();
      server.close();
    }
  });

  it('Report 4: Enforces zero-lookahead causal pivots, out-of-sequence/stale quarantine, and contradictory 4-way arbitration', () => {
    const asset = INITIAL_ASSETS[0];
    const baseCandles = buildSyntheticCandles(36, 64000);
    // Inject strong synthetic peak at index 20 so it is causally confirmed at bar 22 for R=2
    baseCandles[20] = { ...baseCandles[20], high: 99_999, close: 99_500 };

    const pivotsPrefix = detectCausalPivots(baseCandles, 2);
    // Append 10 violently different future bars; earlier confirmed pivots (barIndex <= 33) must stay 100% invariant
    const extendedCandles = [
      ...baseCandles,
      ...buildSyntheticCandles(10, 120_000).map((c, idx) => ({
        ...c,
        high: 150_000 + idx * 1000,
        low: 10_000,
      })),
    ];
    const pivotsExtended = detectCausalPivots(extendedCandles, 2);

    const prefixAt36 = pivotsPrefix.map((p) => `${p.barIndex}:${p.type}:${p.price}`);
    const extendedWithinPrefixWindow = pivotsExtended
      .filter((p) => p.confirmedAtBarIndex <= baseCandles.length - 1)
      .map((p) => `${p.barIndex}:${p.type}:${p.price}`);
    expect(extendedWithinPrefixWindow).toEqual(prefixAt36);

    // Every pivot obeys confirmedAtBarIndex === barIndex + 2 and <= lastClosedIdx
    for (const p of pivotsPrefix) {
      expect(p.confirmedAtBarIndex).toBe(p.barIndex + 2);
      expect(p.confirmedAtBarIndex).toBeLessThanOrEqual(baseCandles.length - 1);
    }

    const nowMs = 1_760_000_000_000;
    const prevSnapshot = processExchangeEventThroughARATE({
      asset,
      candles: baseCandles,
      orderBook: {
        bids: [{ price: Number((asset.price * 0.999).toFixed(asset.decimals)), size: 5, total: 5 }],
        asks: [{ price: Number((asset.price * 1.001).toFixed(asset.decimals)), size: 5, total: 5 }],
      },
      recentTrades: [],
      timeframe: '15M',
      sequence: 50,
      eventTimestampMs: nowMs - 1000,
      nowMs,
      maxStaleMs: 10_000,
    });

    // Out-of-sequence rejection
    const oosSnapshot = processExchangeEventThroughARATE({
      asset,
      candles: baseCandles,
      orderBook: {
        bids: [{ price: Number((asset.price * 0.999).toFixed(asset.decimals)), size: 5, total: 5 }],
        asks: [{ price: Number((asset.price * 1.001).toFixed(asset.decimals)), size: 5, total: 5 }],
      },
      recentTrades: [],
      timeframe: '15M',
      sequence: 45,
      eventTimestampMs: nowMs - 500,
      nowMs,
      previousSnapshot: prevSnapshot,
    });
    expect(oosSnapshot.validAndFresh).toBe(false);
    expect(oosSnapshot.noNewEntry).toBe(true);
    expect(oosSnapshot.quarantineReason).toContain('OUT_OF_SEQUENCE');

    // Stale feed rejection
    const staleSnapshot = processExchangeEventThroughARATE({
      asset,
      candles: baseCandles,
      orderBook: {
        bids: [{ price: Number((asset.price * 0.999).toFixed(asset.decimals)), size: 5, total: 5 }],
        asks: [{ price: Number((asset.price * 1.001).toFixed(asset.decimals)), size: 5, total: 5 }],
      },
      recentTrades: [],
      timeframe: '15M',
      sequence: 51,
      eventTimestampMs: nowMs - 60_000,
      nowMs,
      maxStaleMs: 10_000,
      previousSnapshot: prevSnapshot,
    });
    expect(staleSnapshot.validAndFresh).toBe(false);
    expect(staleSnapshot.noNewEntry).toBe(true);
    expect(staleSnapshot.quarantineReason).toContain('STALE_FEED');

    // Contradictory arbitration maps to ABSTAIN / NO_TRADE / WAIT
    const intermarket = computeIntermarketSignals(INITIAL_ASSETS);
    const arbQuarantined = evaluateAdaptiveArbitration({
      marketState: staleSnapshot,
      candidates: [],
      intermarketSignals: intermarket,
    });
    expect(arbQuarantined.actionRecommendation).toBe('ABSTAIN');

    const decisionNoTrade = buildTradeDecisionV1({
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      marketState: staleSnapshot,
      arbitration: arbQuarantined,
    });
    expect(decisionNoTrade.direction).toBe('NO_TRADE');
  });

  it('F-004: Persists atomic durable state, verifies encrypted AES-256-GCM backups against tampering, and validates SHA-256 audit chain', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const stateFile = path.join(dir, 'atlas-state.json');

    const r1 = createChainedAuditRecord(
      {
        id: 'AUD-1',
        timestamp: '2026-12-06T12:00:00Z',
        actor: 'OWNER (sec-owner@atlas.local)',
        action: 'BOOT_INIT',
        details: 'Initialized shadow mode ledger',
        plane: 'P2_CONTROL_PLANE',
      },
      GENESIS_AUDIT_HASH
    );
    const r2 = createChainedAuditRecord(
      {
        id: 'AUD-2',
        timestamp: '2026-12-06T12:01:00Z',
        actor: 'SYSTEM',
        action: 'RISK_CHECK',
        details: 'Verified L0 lock',
        plane: 'P4_EXECUTION',
      },
      r1.hash
    );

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
          initialCapitalUsd: 100_000,
          limits: DEFAULT_LIMITS,
          lots: [],
          workingOrders: [],
          fills: [],
        },
        brokerIntegrationState: { adapters: [], reconciliations: [], dispatches: [] },
        idempotencyEntries: [],
        auditLedger: [r2, r1],
        strategyExperiments: [],
        intelligenceProvenanceLedger: [],
      },
      stateFile
    );

    saveDurableAtlasState(state, stateFile);
    const reloaded = loadDurableAtlasState(state, stateFile);
    expect(reloaded.loadedFromDisk).toBe(true);
    expect(reloaded.state.paperTradingState.initialCapitalUsd).toBe(100_000);
    expect(verifyAuditChain(reloaded.state.auditLedger).valid).toBe(true);

    // Tampered audit record detected immediately
    const tamperedLedger = [
      { ...r2, details: 'TAMPERED DETAILS' },
      r1,
    ];
    expect(verifyAuditChain(tamperedLedger).valid).toBe(false);

    // Encrypted backup round-trip + tamper detection
    const kekHex = crypto.randomBytes(32).toString('hex');
    const backup = exportEncryptedStateBackup(reloaded.state, {
      orgId: 'ORG-ATLAS-TEST',
      keyVersion: 'v1',
      masterKekHex: kekHex,
    });
    const restored = verifyAndRestoreEncryptedBackup(backup, {
      expectedOrgId: 'ORG-ATLAS-TEST',
      expectKeyVersion: 'v1',
      masterKekHex: kekHex,
    });
    expect(restored.state.paperTradingState.initialCapitalUsd).toBe(100_000);

    expect(() =>
      verifyAndRestoreEncryptedBackup(
        { ...backup, checksumSha256: '0'.repeat(64) },
        { expectedOrgId: 'ORG-ATLAS-TEST', expectKeyVersion: 'v1', masterKekHex: kekHex }
      )
    ).toThrow(/BACKUP_CHECKSUM_MISMATCH/);
  });
});
