import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas';
import { processExchangeEventThroughARATE } from './arateEngine';
import { evaluateAdaptiveArbitration, computeIntermarketSignals } from './adaptiveIntelligence';
import {
  buildOmsExecutionEventV1,
  buildTradeDecisionV1,
  canonicalPayloadDigest,
  replayDecisionCorrelationChain,
} from './contracts';
import { evaluateRiskAuthorizationPipeline } from './riskAuthorization';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  createSeededPaperState,
  markPositionsAndComputeRisk,
} from './paperTradingEngine';
import { buildVolatilitySurface, INITIAL_FEATURE_DRIFT } from './quantAnalytics';
import { buildTradeIntelligenceDossier } from './totalMarketIntelligence';
import { INITIAL_VENUE_FEEDS } from './marketInfrastructure';
import { createInitialBrokerAdapters } from './brokerIntegration';
import { createAtlasApp } from '../server/app';

const btcAsset: MarketAsset = INITIAL_ASSETS[0];

function makeCandles(count = 40): Candle[] {
  const out: Candle[] = [];
  let px = 86000;
  for (let i = 0; i < count; i++) {
    const open = px;
    const step = i % 4 === 2 ? -65 : 120;
    const close = Number((px + step).toFixed(2));
    out.push({
      time: `2026-11-16T${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
      open,
      high: Number((Math.max(open, close) + 80).toFixed(2)),
      low: Number((Math.min(open, close) - 55).toFixed(2)),
      close,
      volume: 150 + i * 5,
    });
    px = close;
  }
  return out;
}

const sampleBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } = {
  bids: [
    { price: 88635, size: 4.5, total: 4.5 },
    { price: 88625, size: 6.0, total: 10.5 },
  ],
  asks: [
    { price: 88645, size: 2.0, total: 2.0 },
    { price: 88655, size: 3.0, total: 5.0 },
  ],
};

const sampleTrades: TradeTick[] = [
  { id: 'T1', time: '10:00:01', price: 88610, size: 1.2, side: 'BUY' },
  { id: 'T2', time: '10:00:03', price: 88615, size: 0.4, side: 'SELL' },
  { id: 'T3', time: '10:00:05', price: 88622, size: 1.8, side: 'BUY' },
  { id: 'T4', time: '10:00:07', price: 88630, size: 0.9, side: 'BUY' },
];

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Canonical Data Contracts v1.0, SHA-256 Provenance & Decision Replay', () => {
  it('produces SHA-256 (64-hex) reproducibility hashes and discloses synthetic/curated domains', () => {
    const dossier = buildTradeIntelligenceDossier({
      asset: btcAsset,
      timeframe: '15M',
      horizon: 'INTRADAY',
      signal: {
        symbol: 'BTC/USD',
        category: 'Crypto',
        price: btcAsset.price,
        decimals: 2,
        zScore: -1.1,
        rsi14: 54,
        realizedVolPct: 42.5,
        ouHalfLifeBars: 14,
        hurstExponent: 0.41,
        regime: 'MEAN_REVERTING',
        regimeConfidencePct: 84,
        expectedEdgeBps: 10.5,
        directionalBias: 'LONG',
      },
      microstructure: {
        orderFlowImbalancePct: 18.4,
        vpinToxicity: 0.24,
        toxicityRegime: 'LOW',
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
          [1, 0.85],
          [0.85, 1],
        ],
        sampleSize: 40,
      },
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[0],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 40000,
      var99LimitUsd: 75000,
      grossLeverage: 0.2,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-16T09:00:00.000Z',
    });

    expect(dossier.provenance.inputsDigest).toMatch(/^0x[0-9a-f]{64}$/);
    expect(dossier.provenance.parametersDigest).toMatch(/^0x[0-9a-f]{64}$/);
    expect(dossier.provenance.reproducibilityHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(dossier.syntheticOrCuratedDomains).toContain('FUNDAMENTAL');
    expect(dossier.syntheticOrCuratedDomains).toContain('MACROECONOMIC');
    expect(dossier.syntheticOrCuratedDomains).toContain('GEOPOLITICAL');
  });

  it('constructs canonical TradeDecisionV1 for BUY, WAIT, and NO_TRADE and verifies replay chain', () => {
    const nowMs = 1_700_000_000_000;
    const marketState = processExchangeEventThroughARATE({
      asset: btcAsset,
      candles: makeCandles(40),
      orderBook: sampleBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 77,
      eventTimestampMs: nowMs - 100,
      nowMs,
    });
    const intermarket = computeIntermarketSignals(INITIAL_ASSETS);
    const arbitration = evaluateAdaptiveArbitration({
      marketState,
      candidates: [],
      intermarketSignals: intermarket,
    });

    // 1. WAIT decision when no candidate is supplied
    const waitDecision = buildTradeDecisionV1({
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      marketState,
      candidate: null,
      arbitration,
      decidedAtIso: '2026-11-16T09:00:00.000Z',
    });
    expect(waitDecision.direction).toBe('WAIT');
    expect(waitDecision.riskAuthorizationStatus).toBe('NOT_REQUIRED');
    expect(waitDecision.economics.entryType).toBe('NONE');

    // 2. NO_TRADE when ARATE market state is quarantined
    const noTradeDecision = buildTradeDecisionV1({
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      marketState: { ...marketState, validAndFresh: false, noNewEntry: true, quarantineReason: 'STALE_FEED' },
      decidedAtIso: '2026-11-16T09:00:05.000Z',
    });
    expect(noTradeDecision.direction).toBe('NO_TRADE');
    expect(noTradeDecision.abstentionOrWaitReasons[0]).toContain('ARATE quarantine active');

    // 3. BUY decision -> 8-step Risk Auth -> OMS Execution Event -> Replay verification
    const buyDecision = buildTradeDecisionV1({
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      marketState,
      candidate: {
        candidateId: 'CAND-TEST-1',
        strategyId: 'STRAT_TREND_FOLLOWING',
        strategyVersion: '2.1.0',
        instrumentId: 'BTC-USD',
        side: 'BUY',
        entryType: 'MARKET',
        entryPrice: String(marketState.lastPrice),
        stopPrice: String(Number((marketState.lastPrice * 0.985).toFixed(2))),
        targetPrices: [String(Number((marketState.lastPrice * 1.03).toFixed(2)))],
        expectedGrossEdge: '22.0 bps',
        estimatedFees: '7.00 bps',
        estimatedSlippage: '2.50 bps',
        expectedNetEdge: '12.50 bps',
        invalidationConditions: ['EMA-21 cross'],
        evidenceReferences: ['ARATE_SEQ:77'],
        createdAt: '2026-11-16T09:00:10.000Z',
        expiresAt: '2026-11-16T09:02:10.000Z',
      },
      decidedAtIso: '2026-11-16T09:00:10.000Z',
    });
    expect(buyDecision.direction).toBe('BUY');
    expect(buyDecision.economics.expectedNetReturnBps).toBe(12.5);
    expect(buyDecision.economics.rewardToRiskRatio).toBeGreaterThan(1.5);

    const { snapshot } = markPositionsAndComputeRisk(
      createSeededPaperState([btcAsset]),
      [btcAsset],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );
    const authRes = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'SENIOR_TRADER',
      actorHasExecutePermission: true,
      decisionId: buyDecision.decisionId,
      correlationId: buyDecision.correlationId,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.2,
      price: marketState.lastPrice,
      stopPrice: buyDecision.economics.stopLossPrice,
      expectedNetEdgeBps: buyDecision.economics.expectedNetReturnBps,
      marketState,
      portfolioSnapshot: snapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nowMs,
    });
    expect(authRes.authorized).toBe(true);
    buyDecision.riskAuthorizationStatus = 'AUTHORIZED';
    buyDecision.riskAuthorizationId = authRes.authorization!.authorizationId;

    const execEvt = buildOmsExecutionEventV1({
      eventType: 'ORDER_FILLED',
      correlationId: buyDecision.correlationId,
      decisionId: buyDecision.decisionId,
      authorizationId: authRes.authorization!.authorizationId,
      orderId: 'ORD-REPLAY-1',
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      venue: 'BINANCE_INST',
      side: 'BUY',
      orderedQty: 0.2,
      filledQty: 0.2,
      fillPrice: marketState.lastPrice,
      occurredAtIso: '2026-11-16T09:00:11.000Z',
    });

    const replayOk = replayDecisionCorrelationChain({
      decisionId: buyDecision.decisionId,
      decisions: [buyDecision],
      authorizations: [authRes.authorization!],
      rejections: [],
      executionEvents: [execEvt],
      outboxEvents: [],
    });
    expect(replayOk.valid).toBe(true);
    expect(replayOk.executionEvents).toHaveLength(1);
    expect(canonicalPayloadDigest({ b: 2, a: 1 })).toBe(canonicalPayloadDigest({ a: 1, b: 2 }));

    // Invariant violation: WAIT decision must never link to execution events
    const badExec = buildOmsExecutionEventV1({
      eventType: 'ORDER_FILLED',
      correlationId: waitDecision.correlationId,
      decisionId: waitDecision.decisionId,
      authorizationId: 'AUTH-INVALID',
      orderId: 'ORD-BAD-1',
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      venue: 'BINANCE_INST',
      side: 'BUY',
      orderedQty: 0.1,
      filledQty: 0.1,
    });
    const replayBad = replayDecisionCorrelationChain({
      decisionId: waitDecision.decisionId,
      decisions: [waitDecision],
      authorizations: [],
      rejections: [],
      executionEvents: [badExec],
      outboxEvents: [],
    });
    expect(replayBad.valid).toBe(false);
    expect(replayBad.brokenLinks[0]).toContain('Invariant violation');
  });

  it('persists TradeDecisionV1 and correlated OMS execution events across Express routes and disk reload', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-contracts-'));
    tempDirs.push(dir);
    const stateFilePath = path.join(dir, 'atlas-state.json');

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'contracts-lead@atlas.local',
          displayName: 'Contracts Lead',
          password: 'Atlas!StrongPassword99',
          role: 'SENIOR_TRADER',
        }),
      });
      const regJson = (await regRes.json()) as { token: string };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      const evalRes = await fetch(`${baseUrl}/api/strategy/evaluate-candidates`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M' }),
      });
      const evalJson = (await evalRes.json()) as {
        success: boolean;
        decision: { decisionId: string; correlationId: string; direction: string };
      };
      expect(evalRes.status).toBe(200);
      expect(evalJson.success).toBe(true);
      expect(evalJson.decision.decisionId).toMatch(/^DEC-/);

      const orderRes = await fetch(`${baseUrl}/api/paper/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.15,
          price: 88640,
          executionMode: 'ASSISTED',
        }),
      });
      const orderJson = (await orderRes.json()) as {
        success: boolean;
        decisionId: string;
        correlationId: string;
      };
      expect(orderRes.status).toBe(200);
      expect(orderJson.decisionId).toMatch(/^DEC-/);

      const listRes = await fetch(`${baseUrl}/api/intelligence/decisions`, { headers });
      const listJson = (await listRes.json()) as {
        decisions: Array<{ decisionId: string; riskAuthorizationStatus: string }>;
        executionEvents: Array<{ occurredAtIso: string; correlationId: string }>;
      };
      expect(listRes.status).toBe(200);
      expect(listJson.decisions.some((d) => d.decisionId === evalJson.decision.decisionId)).toBe(true);
      expect(listJson.decisions.some((d) => d.decisionId === orderJson.decisionId)).toBe(true);
      expect(listJson.executionEvents.length).toBeGreaterThanOrEqual(1);
      expect(listJson.executionEvents[0].occurredAtIso).toMatch(/Z$/);

      const replayRes = await fetch(
        `${baseUrl}/api/intelligence/decisions/${orderJson.decisionId}/replay`,
        { headers }
      );
      const replayJson = (await replayRes.json()) as {
        success: boolean;
        report: { valid: boolean; executionEvents: unknown[]; outboxRecords: unknown[] };
      };
      expect(replayRes.status).toBe(200);
      expect(replayJson.report.valid).toBe(true);
      expect(replayJson.report.executionEvents.length).toBeGreaterThanOrEqual(1);
      expect(replayJson.report.outboxRecords.length).toBeGreaterThanOrEqual(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Verify cold restart preserves decisionsHistory and executionEvents
    const { runtime: restarted } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    expect(restarted.decisionsHistory.length).toBeGreaterThanOrEqual(1);
    expect(restarted.executionEvents.length).toBeGreaterThanOrEqual(1);
    expect(restarted.outboxEvents[0].envelope?.schemaVersion).toBe('1.0');
  });
});
