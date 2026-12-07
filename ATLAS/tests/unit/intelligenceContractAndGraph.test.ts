import { describe, expect, it } from 'vitest';
import {
  arateSnapshotToIntelligenceResult,
  arbitrationToIntelligenceResult,
  smcResultToIntelligenceResult,
  soiResultToIntelligenceResult,
  validateIntelligenceResult,
  type IntelligenceResult,
} from '../../intelligence/contracts/intelligenceResult.ts';
import {
  AtlasKnowledgeGraph,
  CANONICAL_KNOWLEDGE_CHAIN,
  buildKnowledgeGraphFromRuntime,
} from '../../intelligence/knowledge_graph/knowledgeGraph.ts';
import {
  ALLOWED_STRATEGY_TRANSITIONS,
  STRATEGY_LIFECYCLE_ORDER,
  canTransitionStrategyLifecycle,
  mapUiStrategyToLifecycleState,
} from '../../divisions/strategy_intelligence/strategyLifecycle.ts';
import { analyzeSessionOpeningIntelligence } from '../../../src/domain/soiEngine.ts';
import { processExchangeEventThroughARATE } from '../../../src/domain/arateEngine.ts';
import { evaluateSmcMarketStructure } from '../../../src/domain/smcStructureEngine.ts';
import { evaluateAdaptiveArbitration, computeIntermarketSignals } from '../../../src/domain/adaptiveIntelligence.ts';
import { buildTradeDecisionV1, buildOmsExecutionEventV1 } from '../../../src/domain/contracts.ts';
import { INITIAL_ASSETS, generateHistoricalCandles } from '../../../src/data/mockMarketData.ts';

describe('Phase 1: Standardized IntelligenceResult, Knowledge Graph & Strategy Lifecycle', () => {
  it('wraps SOI, SMC, ARATE, and Adaptive Arbitration outputs into valid IntelligenceResult contracts', () => {
    const asset = INITIAL_ASSETS[0];
    const candles = generateHistoricalCandles(asset.price, 60);
    const nowIso = '2026-11-24T08:15:00.000Z';
    const nowMs = Date.parse(nowIso);

    const soi = analyzeSessionOpeningIntelligence({
      symbol: asset.symbol,
      assetClass: asset.category,
      candles,
      timeframe: '15M',
      utcMs: nowMs,
    });
    const smc = evaluateSmcMarketStructure({
      symbol: asset.symbol,
      timeframe: '15M',
      candles,
    });
    const arate = processExchangeEventThroughARATE({
      asset,
      timeframe: '15M',
      candles,
      recentTrades: [],
      orderBook: {
        bids: [{ price: asset.price - 10, size: 1, total: 1 }],
        asks: [{ price: asset.price + 10, size: 1, total: 1 }],
      },
      sequence: 42,
      nowMs,
      eventTimestampMs: nowMs,
    });
    const intermarket = computeIntermarketSignals(INITIAL_ASSETS, nowIso);
    const arbitration = evaluateAdaptiveArbitration({
      marketState: arate,
      candidates: [],
      intermarketSignals: intermarket,
      previousDecision: null,
      nowIso,
    });

    const soiRes = soiResultToIntelligenceResult({ ...soi, confidence: 0.72 });
    expect(soiRes.confidence).toBeCloseTo(0.72, 4);

    const results: IntelligenceResult[] = [
      soiRes,
      smcResultToIntelligenceResult(smc, nowIso),
      arateSnapshotToIntelligenceResult(arate),
      arbitrationToIntelligenceResult(arbitration),
    ];

    for (const r of results) {
      const check = validateIntelligenceResult(r);
      expect(check.valid).toBe(true);
      expect(r.observationTimeEat).toContain('+03:00');
      expect(r.confidenceCalibration).not.toBe('EMPIRICALLY_CALIBRATED');
      expect(r.limitations.length).toBeGreaterThan(0);
    }
  });

  it('rejects uncalibrated confidence results that omit limitations or pass non-finite confidence', () => {
    const bad: IntelligenceResult = {
      resultId: 'INT-BAD',
      engineId: 'test',
      engineVersion: '1.0',
      observationTime: '2026-11-24T08:00:00.000Z',
      observationTimeEat: '2026-11-24T11:00:00+03:00',
      conclusion: 'Unverified claim',
      confidence: 0.9,
      confidenceCalibration: 'UNVERIFIED_HEURISTIC',
      supportingEvidence: [],
      opposingEvidence: [],
      limitations: [],
      provenance: { sourceIds: ['s1'], dataVersion: 'v1' },
      validity: { validFrom: '2026-11-24T08:00:00.000Z' },
    };
    const check = validateIntelligenceResult(bad);
    expect(check.valid).toBe(false);
    expect(check.errors.some((e) => e.includes('limitation'))).toBe(true);

    const infCheck = validateIntelligenceResult({
      ...bad,
      confidence: Number.POSITIVE_INFINITY,
      limitations: ['test'],
    });
    expect(infCheck.valid).toBe(false);
  });

  it('constructs the Shared Knowledge Graph and separates historical vs active relationships', () => {
    expect(CANONICAL_KNOWLEDGE_CHAIN).toHaveLength(10);
    const asset = INITIAL_ASSETS[0];
    const candles = generateHistoricalCandles(asset.price, 40);
    const nowIso = '2026-11-24T09:00:00.000Z';
    const nowMs = Date.parse(nowIso);
    const arate = processExchangeEventThroughARATE({
      asset,
      timeframe: '15M',
      candles,
      recentTrades: [],
      orderBook: {
        bids: [{ price: asset.price - 5, size: 1, total: 1 }],
        asks: [{ price: asset.price + 5, size: 1, total: 1 }],
      },
      sequence: 7,
      nowMs,
      eventTimestampMs: nowMs,
    });
    const dec = buildTradeDecisionV1({
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      marketState: arate,
      decidedAtIso: nowIso,
    });
    const exEv = buildOmsExecutionEventV1({
      eventType: 'ORDER_FILLED',
      correlationId: dec.correlationId,
      decisionId: dec.decisionId,
      orderId: 'ORD-KG-1',
      instrumentId: 'BTC-USD',
      canonicalSymbol: 'BTC/USD',
      venue: 'EXNESS',
      side: 'BUY',
      orderedQty: 0.1,
      filledQty: 0.1,
      fillPrice: asset.price,
      occurredAtIso: nowIso,
    });
    const intermarket = computeIntermarketSignals(INITIAL_ASSETS, nowIso);

    const snapshot = buildKnowledgeGraphFromRuntime({
      instruments: ['BTC/USD', 'EUR/USD'],
      regimesBySymbol: { 'BTC/USD': arate.regime.current },
      intermarketPairs: intermarket.pairs,
      decisions: [dec],
      executionEvents: [exEv],
      fills: [
        {
          fillId: 'FILL-KG-1',
          orderId: 'ORD-KG-1',
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.1,
          executedPrice: asset.price,
          notionalUsd: Number((0.1 * asset.price).toFixed(2)),
          feeBps: 3.5,
          feeUsd: 2.5,
          slippageBps: 0.5,
          realizedPnlDeltaUsd: 42.5,
          venue: 'EXNESS',
          executionMode: 'AUTO',
          timestamp: '12:00:00',
          occurredAtIso: nowIso,
        },
      ],
      nowUtcIso: nowIso,
    });

    expect(snapshot.nodeCount).toBeGreaterThanOrEqual(8);
    expect(snapshot.activeRelationshipsCount).toBeGreaterThan(0);
    expect(snapshot.historicalRelationshipsCount).toBe(1);

    const kg = new AtlasKnowledgeGraph();
    for (const n of snapshot.nodes) kg.upsertNode(n);
    for (const e of snapshot.edges) kg.upsertEdge(e);
    const lineage = kg.traceLineage(`DEC:${dec.decisionId}`);
    expect(lineage.nodes.some((n) => n.nodeType === 'OUTCOME')).toBe(true);
  });

  it('enforces the 8-state Strategy Lifecycle transitions', () => {
    expect(STRATEGY_LIFECYCLE_ORDER).toEqual([
      'DISCOVERED',
      'RESEARCHED',
      'VALIDATED',
      'PAPER_TRADING',
      'APPROVED',
      'ACTIVE',
      'MONITORED',
      'RETIRED',
    ]);
    expect(canTransitionStrategyLifecycle('DISCOVERED', 'RESEARCHED')).toBe(true);
    expect(canTransitionStrategyLifecycle('DISCOVERED', 'ACTIVE')).toBe(false);
    expect(ALLOWED_STRATEGY_TRANSITIONS.RETIRED).toEqual([]);
    expect(mapUiStrategyToLifecycleState({ stage: 'PAPER', status: 'ACTIVE' })).toBe('PAPER_TRADING');
  });
});
