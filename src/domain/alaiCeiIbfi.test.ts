import { describe, expect, it } from 'vitest';
import { buildServerCandles, buildServerOrderBook } from './marketInfrastructure.ts';
import { runAlaiLiquidityAuctionAnalysis } from './alaiIntelligence.ts';
import { evaluateAtlasCei } from './atlasCeiIntelligence.ts';
import { runIbfiAnalysis } from './ibfiIntelligence.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  createSeededPaperState,
  markPositionsAndComputeRisk,
} from './paperTradingEngine.ts';
import { INITIAL_ASSETS, INITIAL_STRATEGIES } from '../data/mockMarketData.ts';

describe('ALAI — Liquidity & Auction Intelligence Pure Domain', () => {
  it('reconstructs causal pools, 4 Volume Profile methods labeled ESTIMATED_OHLCV_POC, 6 hypotheses, and honest RESEARCH-INCOMPLETE gate on short sample', () => {
    const candles = buildServerCandles(88500, 2, '15M', 140);
    const orderBook = buildServerOrderBook(88500, 2);

    const alai = runAlaiLiquidityAuctionAnalysis({
      symbol: 'BTC/USD',
      timeframe: '15M',
      candles,
      orderBook,
      spreadBps: 4.5,
      mintick: 0.01,
    });

    expect(alai.version).toBe('ALAI-v1.0');
    expect(alai.qualityGate.pocMethodologyClass).toBe('ESTIMATED_OHLCV_POC');
    expect(alai.pools.length).toBeGreaterThan(0);
    expect(alai.volumeProfile.methods).toHaveLength(4);
    expect(alai.volumeProfile.methods.every((m) => m.methodologyClass === 'ESTIMATED_OHLCV_POC')).toBe(true);
    expect(alai.competingHypotheses).toHaveLength(6);
    expect(['BUY', 'SELL', 'WAIT', 'NO-TRADE']).toContain(alai.signalCandidate.verdict);
    expect(alai.signalCandidate.riskGuardianAuthorityNote).toContain('Risk Guardian');
    // Sample < 30 trades on 140 bars must be marked honestly RESEARCH-INCOMPLETE
    if (alai.empiricalAcceptance.totalSampleTrades < 30) {
      expect(alai.empiricalAcceptance.status).toBe('RESEARCH-INCOMPLETE');
    }
  });

  it('abstains cleanly with NO-TRADE when fewer than 25 bars are supplied', () => {
    const candles = buildServerCandles(2680, 2, '1H', 10);
    const alai = runAlaiLiquidityAuctionAnalysis({
      symbol: 'GOLD',
      timeframe: '1H',
      candles,
    });
    expect(alai.signalCandidate.verdict).toBe('NO-TRADE');
    expect(alai.empiricalAcceptance.status).toBe('RESEARCH-INCOMPLETE');
    expect(alai.competingHypotheses).toHaveLength(1);
    expect(alai.competingHypotheses[0].hypothesisId).toBe('H6_NO_TRADE_INSUFFICIENT_EVIDENCE');
  });
});

describe('ATLAS-CEI — Capital & Exposure Intelligence Pure Domain', () => {
  it('segregates capital into 5 locked buckets, differentiates stop risk from notional allocation, and keeps risk-reducing exits unlocked even in EMERGENCY', () => {
    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );

    const baseline = evaluateAtlasCei({
      equityUsd: snapshot.equityUsd,
      snapshot,
      positions,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      assetClassCapsUsd: {},
      strategies: INITIAL_STRATEGIES,
    });

    expect(baseline.version).toBe('ATLAS-CEI-v1.0');
    expect(baseline.liveTradingEnabled).toBe(false);
    expect(baseline.capitalSegregation).toHaveLength(5);
    expect(baseline.capitalSegregation.every((b) => b.liveAccessAllowed === false)).toBe(true);
    expect(baseline.sizingComparison).toHaveLength(6);
    expect(baseline.correlationAndConcentration.fullKellyPolicyNote).toContain('prohibited');
    expect(baseline.survivalMonitor.riskReducingExitsAllowed).toBe(true);

    const stressed = evaluateAtlasCei({
      equityUsd: snapshot.equityUsd,
      snapshot,
      positions,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      assetClassCapsUsd: {},
      strategies: INITIAL_STRATEGIES,
      simulatedStressScenario: 'FEED_GAP_AND_MARKET_GAP',
    });

    expect(stressed.survivalMonitor.currentState).toBe('EMERGENCY');
    expect(stressed.survivalMonitor.newEntriesAllowed).toBe(false);
    expect(stressed.survivalMonitor.riskBudgetMultiplier).toBe(0);
    // Hard invariant: risk-reducing exits remain unlocked in EMERGENCY
    expect(stressed.survivalMonitor.riskReducingExitsAllowed).toBe(true);
    expect(stressed.guardianDecisionTraces.some((t) => t.decision === 'REJECT')).toBe(true);
  });
});

describe('IBFI — Institutional Behaviour & Flow Intelligence Pure Domain', () => {
  it('enforces OBSERVED / STATISTICAL_INFERENCE / UNKNOWN epistemic boundaries, 12-participant knowledge graph, 5 behaviour states, and 9-point explanation', () => {
    const candles = buildServerCandles(88500, 2, '15M', 160);
    const orderBook = buildServerOrderBook(88500, 2);
    const alai = runAlaiLiquidityAuctionAnalysis({
      symbol: 'BTC/USD',
      timeframe: '15M',
      candles,
      orderBook,
    });

    const ibfi = runIbfiAnalysis({
      symbol: 'BTC/USD',
      timeframe: '15M',
      candles,
      orderBook,
      alaiAnalysis: alai,
      spreadBps: 4.5,
    });

    expect(ibfi.version).toBe('IBFI-v1.0');
    expect(ibfi.dominantInferenceLabel).toBe('INFERRED — NOT VERIFIED PRIVATE INVENTORY');
    expect(ibfi.participantKnowledgeGraph).toHaveLength(12);
    expect(ibfi.behaviourStates).toHaveLength(5);
    expect(
      ibfi.behaviourStates.every((b) => b.inferenceLabel === 'INFERRED — NOT VERIFIED PRIVATE INVENTORY')
    ).toBe(true);
    expect(ibfi.epistemicAuditMetrics.some((m) => m.tag === 'OBSERVED_EVIDENCE')).toBe(true);
    expect(ibfi.epistemicAuditMetrics.some((m) => m.tag === 'STATISTICAL_INFERENCE')).toBe(true);
    expect(ibfi.epistemicAuditMetrics.some((m) => m.tag === 'UNKNOWN_PRIVATE_INFO')).toBe(true);
    expect(ibfi.provenanceMatrix.length).toBeGreaterThanOrEqual(4);
    expect(ibfi.ninePointExplanation.invalidationCriteria.length).toBeGreaterThan(0);
    expect(ibfi.ninePointExplanation.alternativeExplanations.length).toBeGreaterThan(0);
  });
});
