import { describe, it, expect } from 'vitest';
import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../types/atlas';
import { processExchangeEventThroughARATE } from './arateEngine';
import {
  computePerformanceAttribution,
  computeStrategyProjectedPnL,
  evaluateStrategyOrchestrator,
} from './strategyOrchestrator';
import {
  computeIntermarketSignals,
  evaluateAdaptiveArbitration,
  evaluateConceptRegistry,
} from './adaptiveIntelligence';
import {
  evaluateRiskAuthorizationPipeline,
  verifyAndConsumeAuthorizationToken,
} from './riskAuthorization';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  createSeededPaperState,
  markPositionsAndComputeRisk,
} from './paperTradingEngine';
import { CANONICAL_44_ENTITIES } from './eventOutboxCatalog';

const sampleAsset: MarketAsset = {
  symbol: 'BTC/USD',
  name: 'Bitcoin / US Dollar',
  category: 'Crypto',
  price: 90000,
  change24h: 2.8,
  high24h: 90500,
  low24h: 87400,
  volume24h: '$3.2B',
  spreadBps: 1.8,
  decimals: 2,
};

function makeTrendingCandles(count = 40): Candle[] {
  const out: Candle[] = [];
  let px = 86000;
  for (let i = 0; i < count; i++) {
    const open = px;
    // Realistic uptrend with healthy pullbacks so RSI stays ~60-68 (not 100 exhaustion)
    const step = i === count - 1 ? 420 : i % 4 === 2 ? -65 : 115;
    const close = Number((px + step).toFixed(2));
    const high = Number((Math.max(open, close) + 85).toFixed(2));
    const low = Number((Math.min(open, close) - 55).toFixed(2));
    out.push({
      time: `2026-11-15T${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
      open,
      high,
      low,
      close,
      volume: i === count - 1 ? 480 : 120 + i * 5,
    });
    px = close;
  }
  return out;
}

const sampleOrderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } = {
  bids: [
    { price: 89995, size: 3.5, total: 3.5 },
    { price: 89985, size: 5.0, total: 8.5 },
  ],
  asks: [
    { price: 90005, size: 1.5, total: 1.5 },
    { price: 90015, size: 2.0, total: 3.5 },
  ],
};

const sampleTrades: TradeTick[] = [
  { id: 'T1', time: '10:00:01', price: 89970, size: 1.2, side: 'BUY' },
  { id: 'T2', time: '10:00:03', price: 89975, size: 0.4, side: 'SELL' },
  { id: 'T3', time: '10:00:05', price: 89982, size: 1.8, side: 'BUY' },
  { id: 'T4', time: '10:00:07', price: 89988, size: 0.6, side: 'BUY' },
  { id: 'T5', time: '10:00:09', price: 89991, size: 0.3, side: 'SELL' },
  { id: 'T6', time: '10:00:11', price: 89996, size: 1.5, side: 'BUY' },
  { id: 'T7', time: '10:00:13', price: 90002, size: 0.9, side: 'BUY' },
  { id: 'T8', time: '10:00:15', price: 90008, size: 2.1, side: 'BUY' },
];

describe('ARATE Real-Time Engine, Strategy Orchestrator & 9-Step Risk Authorization', () => {
  it('completes all 8 ARATE pipeline stages on fresh exchange events', () => {
    const candles = makeTrendingCandles(40);
    const nowMs = 1_700_000_000_000;

    const snapshot = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 42,
      eventTimestampMs: nowMs - 250,
      nowMs,
      maxStaleMs: 15_000,
    });

    expect(snapshot.validAndFresh).toBe(true);
    expect(snapshot.noNewEntry).toBe(false);
    expect(snapshot.quarantineReason).toBeNull();
    expect(snapshot.pipelineStagesCompleted.length).toBeGreaterThanOrEqual(8);
    expect(snapshot.indicators.rsi14).toBeGreaterThan(50);
    expect(snapshot.indicators.atr14).toBeGreaterThan(0);
    expect(snapshot.trend.direction).toBe('BULLISH');
    expect(snapshot.liquidityOrderFlow.cvdSeries.length).toBeGreaterThan(5);
    expect(snapshot.liquidityOrderFlow.volumeProfile.pocPrice).toBeGreaterThan(0);
    expect(snapshot.structure.swingHigh).toBeGreaterThanOrEqual(snapshot.structure.swingLow);
  });

  it('quarantines stale feeds and enforces NO NEW ENTRY policy', () => {
    const candles = makeTrendingCandles(40);
    const nowMs = 1_700_000_000_000;

    const staleSnap = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 99,
      eventTimestampMs: nowMs - 45_000,
      nowMs,
      maxStaleMs: 15_000,
    });

    expect(staleSnap.validAndFresh).toBe(false);
    expect(staleSnap.noNewEntry).toBe(true);
    expect(staleSnap.quarantineReason).toContain('STALE_FEED');
  });

  it('evaluates StrategyContext, emits TradeCandidates, enforces cooldown & quarantine suppression', () => {
    const candles = makeTrendingCandles(40);
    const nowMs = 1_700_000_000_000;
    const marketState = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 50,
      eventTimestampMs: nowMs - 100,
      nowMs,
    });

    const { snapshot: portfolioSnapshot } = markPositionsAndComputeRisk(
      createSeededPaperState([sampleAsset]),
      [sampleAsset],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    const orch = evaluateStrategyOrchestrator({
      asset: sampleAsset,
      marketState,
      portfolioSnapshot,
      venue: 'BINANCE_PAPER',
      nowMs,
    });

    expect(orch.traces.length).toBe(11);
    expect(orch.candidates.length).toBeGreaterThan(0);
    const firstCand = orch.candidates[0];
    expect(firstCand.instrumentId).toBe('BTC-USD');
    expect(Number(firstCand.stopPrice)).toBeGreaterThan(0);
    expect(firstCand.targetPrices.length).toBeGreaterThan(0);

    // Cooldown suppresses that strategy while active
    const cooldownOrch = evaluateStrategyOrchestrator({
      asset: sampleAsset,
      marketState,
      portfolioSnapshot,
      venue: 'BINANCE_PAPER',
      cooldownUntilMsByStrategy: { [firstCand.strategyId]: nowMs + 10_000 },
      nowMs,
    });
    const blockedTrace = cooldownOrch.traces.find((t) => t.strategyId === firstCand.strategyId);
    expect(blockedTrace?.eligible).toBe(false);
    expect(blockedTrace?.reason).toContain('COOLDOWN_ACTIVE');

    // Quarantined feed suppresses ALL candidates
    const quarantinedState = { ...marketState, validAndFresh: false, noNewEntry: true, quarantineReason: 'STALE_FEED' };
    const quarantinedOrch = evaluateStrategyOrchestrator({
      asset: sampleAsset,
      marketState: quarantinedState,
      portfolioSnapshot,
      venue: 'BINANCE_PAPER',
      nowMs,
    });
    expect(quarantinedOrch.candidates.length).toBe(0);
    expect(quarantinedOrch.traces.every((t) => !t.eligible)).toBe(true);
  });

  it('enforces 9-step Order Authorization and single-use Execution Gateway token verification', () => {
    const candles = makeTrendingCandles(40);
    const nowMs = 1_700_000_000_000;
    const marketState = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 60,
      eventTimestampMs: nowMs - 100,
      nowMs,
    });

    const { snapshot: portfolioSnapshot } = markPositionsAndComputeRisk(
      createSeededPaperState([sampleAsset]),
      [sampleAsset],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    const decision = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.25,
      price: 90000,
      stopPrice: 88500,
      expectedNetEdgeBps: 18,
      marketState,
      portfolioSnapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      ttlSec: 30,
      nowMs,
    });

    expect(decision.authorized).toBe(true);
    expect(decision.steps.length).toBe(8);
    expect(decision.steps.every((s) => s.passed)).toBe(true);
    expect(decision.authorization).toBeDefined();

    const token = decision.authorization!;
    // First consumption succeeds
    const firstConsume = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'BTC/USD',
      side: 'BUY',
      quantity: 0.25,
      nowMs: nowMs + 1000,
    });
    expect(firstConsume.valid).toBe(true);
    expect(token.consumed).toBe(true);

    // Replay attempt MUST fail
    const replayConsume = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'BTC/USD',
      side: 'BUY',
      quantity: 0.25,
      nowMs: nowMs + 2000,
    });
    expect(replayConsume.valid).toBe(false);
    expect(replayConsume.reason).toContain('already consumed');
  });

  it('rejects orders in 9-step Risk Authorization on stale feed, invalid stop, kill switch, or negative edge', () => {
    const candles = makeTrendingCandles(40);
    const nowMs = 1_700_000_000_000;
    const marketState = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      sequence: 61,
      eventTimestampMs: nowMs - 100,
      nowMs,
    });
    const { snapshot: portfolioSnapshot } = markPositionsAndComputeRisk(
      createSeededPaperState([sampleAsset]),
      [sampleAsset],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    const killRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.25,
      price: 90000,
      stopPrice: 88500,
      marketState,
      portfolioSnapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: true,
      existingPositionQty: 0,
      nowMs,
    });
    expect(killRejected.authorized).toBe(false);
    expect(killRejected.failedStep).toBe('DAILY_LOSS_AND_DRAWDOWN_LIMITS');

    const badStopRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.25,
      price: 90000,
      stopPrice: 91000, // Stop above BUY entry is invalid
      marketState,
      portfolioSnapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nowMs,
    });
    expect(badStopRejected.authorized).toBe(false);
    expect(badStopRejected.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');

    const negEdgeRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.25,
      price: 90000,
      stopPrice: 88500,
      expectedNetEdgeBps: -4.2,
      marketState,
      portfolioSnapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nowMs,
    });
    expect(negEdgeRejected.authorized).toBe(false);
    expect(negEdgeRejected.failedStep).toBe('FEES_AND_SLIPPAGE_CHECK');
  });

  it('computes OMS -> ATTR -> Model Validation attribution and exposes canonical entity catalog', () => {
    const candles = makeTrendingCandles(40);
    const snap = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
    });

    const attr = computePerformanceAttribution({
      fills: [
        {
          fillId: 'FILL-1',
          orderId: 'ORD-1',
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.5,
          executedPrice: 89500,
          notionalUsd: 44750,
          feeBps: 3.5,
          feeUsd: 15.66,
          slippageBps: 2.0,
          realizedPnlDeltaUsd: 420,
          venue: 'BINANCE_PAPER',
          executionMode: 'MANUAL',
          timestamp: '10:15:00',
        },
      ],
      positions: [],
      snapshotsBySymbol: { 'BTC/USD': snap },
    });

    expect(attr.totalRealizedPnlUsd).toBe(420);
    expect(attr.totalFeesUsd).toBe(15.66);
    expect(attr.byStrategy.length).toBe(1);
    expect(attr.byRegime.length).toBe(1);
    expect(attr.feedbackToModelValidation).toContain('ATTR->ML');
    expect(CANONICAL_44_ENTITIES.length).toBeGreaterThanOrEqual(9);
    expect(CANONICAL_44_ENTITIES.flatMap((g) => g.entities)).toContain('OUTBOX_EVENTS');
  });

  it('detects Bear Trap & Order Block / IFC in ARATE and triggers STRAT_BEAR_TRAP', () => {
    const base = makeTrendingCandles(15);
    const downCandle: Candle = {
      time: '2026-11-15T11:45',
      open: 87500,
      high: 87520,
      low: 87340,
      close: 87360,
      volume: 240,
    };
    const sweepCandle: Candle = {
      time: '2026-11-15T12:00',
      open: 87380,
      high: 87720,
      low: 85900, // sweeps below recent swing low
      close: 87660, // closes strongly green above swing low
      volume: 620,
    };
    const candles = [...base, downCandle, sweepCandle];
    const nowMs = 1_700_000_000_000;
    const snap = processExchangeEventThroughARATE({
      asset: { ...sampleAsset, price: 87620 },
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
      eventTimestampMs: nowMs - 100,
      nowMs,
    });

    expect(snap.liquidityOrderFlow.liquiditySweep).toBe('SELL_SIDE_SWEEP');
    expect(snap.liquidityOrderFlow.trapSignal).toBe('BEAR_TRAP_CONFIRMED');
    expect(snap.structure.orderBlockZone).not.toBeNull();

    const { snapshot: portfolioSnapshot } = markPositionsAndComputeRisk(
      createSeededPaperState([sampleAsset]),
      [sampleAsset],
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );
    const orch = evaluateStrategyOrchestrator({
      asset: { ...sampleAsset, price: 87620 },
      marketState: snap,
      portfolioSnapshot,
      venue: 'BINANCE_PAPER',
      nowMs,
    });
    expect(orch.candidates.some((c) => c.strategyId === 'STRAT_BEAR_TRAP')).toBe(true);
  });

  it('computes dynamic Projected PnL estimates responsive to live volatility & win rate', () => {
    const baseStrat = {
      id: 'STRAT-TEST',
      name: 'Test Momentum',
      type: 'MOMENTUM' as const,
      stage: 'PAPER' as const,
      targetAsset: 'BTC/USD',
      capitalAllocated: 1_000_000,
      pnlTotal: 25_000,
      pnlPercent: 2.5,
      sharpe: 2.2,
      maxDrawdown: 4.5,
      winRate: 62,
      status: 'ACTIVE' as const,
      parameters: {
        lookbackDays: 60,
        stopLossBps: 50,
        takeProfitBps: 125,
        maxLeverage: 2.0,
        kellyMultiplier: 0.4,
      },
    };

    const lowVolEst = computeStrategyProjectedPnL({
      strategy: baseStrat,
      asset: sampleAsset,
      liveAtrPct: 0.8,
    });
    const highVolEst = computeStrategyProjectedPnL({
      strategy: baseStrat,
      asset: sampleAsset,
      liveAtrPct: 2.6,
    });
    const lowWinEst = computeStrategyProjectedPnL({
      strategy: { ...baseStrat, winRate: 28, sharpe: 0.9 },
      asset: sampleAsset,
      liveAtrPct: 1.5,
    });

    expect(lowVolEst.volSource).toBe('ARATE_ATR');
    expect(lowVolEst.projected30dUsd).toBeGreaterThan(0);
    expect(highVolEst.projected30dUsd).toBeGreaterThan(lowVolEst.projected30dUsd);
    expect(highVolEst.highBandUsd - highVolEst.lowBandUsd).toBeGreaterThan(
      lowVolEst.highBandUsd - lowVolEst.lowBandUsd
    );
    expect(lowWinEst.projected30dUsd).toBeLessThan(0);
  });

  it('computes Intermarket pairs, Concept Registry & Adaptive Arbitration with Abstention', () => {
    const assets: MarketAsset[] = [
      sampleAsset,
      { ...sampleAsset, symbol: 'ETH/USD', name: 'Ethereum', price: 3200, change24h: 3.1 },
      { ...sampleAsset, symbol: 'SPY', name: 'S&P 500', category: 'Equities', price: 595, change24h: 0.9 },
      { ...sampleAsset, symbol: 'NVDA', name: 'NVIDIA', category: 'Equities', price: 145, change24h: 2.4 },
      { ...sampleAsset, symbol: 'EUR/USD', name: 'EUR/USD', category: 'Forex', price: 1.085, change24h: -0.4, decimals: 4 },
      { ...sampleAsset, symbol: 'XAU/USD', name: 'Gold', category: 'Commodities', price: 2740, change24h: 0.2 },
    ];
    const intermarket = computeIntermarketSignals(assets);
    expect(intermarket.pairs.length).toBe(4);
    expect(intermarket.macroRegimeBias).toBe('RISK_ON');

    const candles = makeTrendingCandles(40);
    const snap = processExchangeEventThroughARATE({
      asset: sampleAsset,
      candles,
      orderBook: sampleOrderBook,
      recentTrades: sampleTrades,
      timeframe: '15M',
    });
    const concepts = evaluateConceptRegistry(snap);
    expect(concepts.length).toBe(6);

    const arbitration = evaluateAdaptiveArbitration({
      marketState: snap,
      candidates: [],
      intermarketSignals: intermarket,
    });
    expect(arbitration.hypotheses.length).toBe(3);
    expect(arbitration.winningStance).toBe('BULLISH');

    const staleSnap = { ...snap, noNewEntry: true, validAndFresh: false, quarantineReason: 'STALE_FEED' };
    const quarantinedArb = evaluateAdaptiveArbitration({
      marketState: staleSnap,
      candidates: [],
      intermarketSignals: intermarket,
    });
    expect(quarantinedArb.actionRecommendation).toBe('ABSTAIN');
    expect(quarantinedArb.abstainReason).toContain('quarantine');
  });
});

