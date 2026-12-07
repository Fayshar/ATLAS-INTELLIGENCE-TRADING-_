import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  type PaperFillRecord,
  type StoredPositionLot,
  markPositionsAndComputeRisk,
} from './paperTradingEngine.ts';
import { processExchangeEventThroughARATE } from './arateEngine.ts';
import { computePerformanceAttribution } from './strategyOrchestrator.ts';
import { evaluateAtlasCei } from './atlasCeiIntelligence.ts';
import { evaluateStrategyMonitoringReport } from './smsMonitor.ts';
import { evaluateThreeBinaryGates } from './executionStructureFramework.ts';

function makeCandlesForRegime(
  count: number,
  startPrice: number,
  stepPerBar: number
): Candle[] {
  const out: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    const open = px;
    const close = Number((px + stepPerBar + Math.sin(i * 0.5) * 2).toFixed(2));
    const high = Number((Math.max(open, close) + 4).toFixed(2));
    const low = Number((Math.min(open, close) - 4).toFixed(2));
    out.push({
      time: `2026-11-${String(Math.floor(i / 24) + 1).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00`,
      open,
      high,
      low,
      close,
      volume: 1500 + i * 25,
    });
    px = close;
  }
  return out;
}

describe('PIDCP Phase 2 Pure Domain Regressions', () => {
  it('separates daily baseline P&L from historical cumulative realized and carry P&L', () => {
    const btc = INITIAL_ASSETS.find((a) => a.symbol === 'BTC/USD')!;
    const lots: StoredPositionLot[] = [
      {
        symbol: 'BTC/USD',
        category: 'Crypto',
        quantity: 1,
        avgEntryPrice: btc.price + 2000, // carry unrealized = -$2,000
        realizedPnlUsd: 50_000, // historical realized from prior days
        totalFeesUsd: 0,
      },
    ];

    // At UTC midnight rollover, baseline equals mark-to-market equity ($10,048,000)
    const rolloverBaseline = INITIAL_PAPER_CAPITAL_USD + 50_000 - 2_000;
    const atMidnight = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD,
      rolloverBaseline
    );
    expect(atMidnight.snapshot.equityUsd).toBeCloseTo(rolloverBaseline, 2);
    expect(atMidnight.snapshot.dailyPnlUsd).toBeCloseTo(0, 2);

    // Intraday drop of $1,500 shows -$1,500 daily P&L rather than +$46,500 all-time
    const droppedAssets = INITIAL_ASSETS.map((a) =>
      a.symbol === 'BTC/USD' ? { ...a, price: a.price - 1500 } : a
    );
    const intraday = markPositionsAndComputeRisk(
      lots,
      droppedAssets,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD,
      rolloverBaseline
    );
    expect(intraday.snapshot.dailyPnlUsd).toBeCloseTo(-1500, 2);
  });

  it('requires 2 consecutive candidate regime observations before flipping ARATE effective regime', () => {
    const btc = { ...INITIAL_ASSETS[0], spreadBps: 4.5 };
    const orderBook = {
      bids: [{ price: btc.price - 2, size: 5, total: 5 }],
      asks: [{ price: btc.price + 2, size: 5, total: 5 }],
    };
    const recentTrades = [{ id: 'T1', time: '00:00:00', price: btc.price, size: 1, side: 'BUY' as const }];

    // Cold boot on steady trend -> TRENDING_UP
    const upCandles = makeCandlesForRegime(40, btc.price - 1200, 30);
    const upAsset = { ...btc, price: upCandles[upCandles.length - 1].close };
    const snap1 = processExchangeEventThroughARATE({
      asset: upAsset,
      candles: upCandles,
      orderBook,
      recentTrades,
      timeframe: '15M',
    });

    // Inject steep downtrend with high ADX to induce different candidate regime
    const downCandles = makeCandlesForRegime(40, btc.price + 1200, -35);
    const downAsset = { ...btc, price: downCandles[downCandles.length - 1].close };
    const snap2 = processExchangeEventThroughARATE({
      asset: downAsset,
      candles: downCandles,
      orderBook,
      recentTrades,
      timeframe: '15M',
      previousSnapshot: snap1,
    });

    if (snap1.regime.current !== 'TRENDING_DOWN') {
      // First opposing observation must hold previous regime via pending hysteresis
      expect(snap2.regime.current).toBe(snap1.regime.current);
      expect(snap2.regime.pendingCandidateCount).toBe(1);

      // Second consecutive opposing observation confirms switch
      const snap3 = processExchangeEventThroughARATE({
        asset: downAsset,
        candles: downCandles,
        orderBook,
        recentTrades,
        timeframe: '15M',
        previousSnapshot: snap2,
      });
      expect(snap3.regime.current).not.toBe(snap1.regime.current);
    }
  });

  it('attributes fills to entry-time strategyId and regime rather than current snapshot regime', () => {
    const fills: PaperFillRecord[] = [
      {
        fillId: 'FILL-1',
        orderId: 'ORD-1',
        symbol: 'BTC/USD',
        side: 'SELL',
        type: 'MARKET',
        quantity: 0.5,
        executedPrice: 89000,
        notionalUsd: 44500,
        feeBps: 3.5,
        feeUsd: 15.58,
        slippageBps: 1.0,
        realizedPnlDeltaUsd: 620,
        venue: 'BINANCE_INST',
        executionMode: 'AUTO',
        timestamp: '2026-11-28T08:00:00Z',
        strategyId: 'STRAT_ORDER_BLOCK_SWEEP',
        regime: 'TRENDING_UP',
      },
    ];
    const attr = computePerformanceAttribution({
      fills,
      positions: [],
      snapshotsBySymbol: {},
    });
    expect(attr.byStrategy[0]?.key).toBe('STRAT_ORDER_BLOCK_SWEEP');
    expect(attr.byRegime[0]?.key).toBe('TRENDING_UP');
  });

  it('zeros Fractional Kelly allocation until >=20 calibrated OOS trades exist and reports INSUFFICIENT_DATA on SMS', () => {
    const { snapshot, positions } = markPositionsAndComputeRisk(
      [],
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD,
      INITIAL_PAPER_CAPITAL_USD
    );
    const cei = evaluateAtlasCei({
      equityUsd: snapshot.equityUsd,
      snapshot,
      positions,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      assetClassCapsUsd: {},
      calibratedWinRate: null,
      calibratedPayoffR: null,
      empiricalSampleCount: 0,
    });
    const kellyRow = cei.sizingComparison.find((s) => s.methodId === 'FRACTIONAL_KELLY')!;
    expect(kellyRow.recommendedStopRiskPct).toBe(0);
    expect(kellyRow.recommendedNotionalUsd).toBe(0);

    const sms = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-01',
      strategyName: 'Core Momentum',
      symbol: 'BTC/USD',
      assetClass: 'Crypto',
      lifecycleStatus: 'PAPER_TRADING',
      tradeSampleCount: 0,
    });
    const sigQuality = sms.dimensions.find((d) => d.dimension === 'Signal quality')!;
    expect(sigQuality.status).toBe('INSUFFICIENT_DATA');
    expect(sigQuality.score).toBe(50);
  });

  it('blocks blind zone-touch limit entries and invalid stop-loss sides in 3-Binary Pre-Trade Gates', () => {
    const blindLimit = evaluateThreeBinaryGates({
      side: 'BUY',
      entryPrice: 88000,
      stopLossPrice: 87000,
      takeProfitPrice: 91000,
      hasStructuralThesis: true,
      opposingLiquidityTargetPrice: 91000,
      entryType: 'BLIND_ZONE_TOUCH_LIMIT',
      hasLtfShiftOrBodyConfirmation: true,
      hasObjectiveInvalidationBoundary: true,
    });
    expect(blindLimit.allThreeGatesPassed).toBe(false);
    expect(blindLimit.executionDecision).toBe('BLOCKED_PRE_TRADE');
  });
});
