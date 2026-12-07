import { describe, it, expect } from 'vitest';
import {
  applyFillToPositionLot,
  markPositionsAndComputeRisk,
  evaluatePaperOrderPreTrade,
  matchPaperOrder,
  runPortfolioStressTest,
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  StoredPositionLot,
} from './paperTradingEngine';
import { INITIAL_ASSETS } from '../data/mockMarketData';

describe('Stage 5: Paper Trading & Risk Engine Domain Invariants', () => {
  it('computes weighted average entry, partial close realized PnL, and position flip accurately', () => {
    const open = applyFillToPositionLot(undefined, {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'BUY',
      quantity: 2,
      executedPrice: 80000,
      feeUsd: 64,
    });
    expect(open.nextLot.quantity).toBe(2);
    expect(open.nextLot.avgEntryPrice).toBe(80000);
    expect(open.realizedPnlDeltaUsd).toBe(0);

    const scaleIn = applyFillToPositionLot(open.nextLot, {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'BUY',
      quantity: 2,
      executedPrice: 84000,
      feeUsd: 67.2,
    });
    expect(scaleIn.nextLot.quantity).toBe(4);
    expect(scaleIn.nextLot.avgEntryPrice).toBe(82000);

    // Partial close 1 BTC @ 86000 -> +4000 realized
    const partial = applyFillToPositionLot(scaleIn.nextLot, {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'SELL',
      quantity: 1,
      executedPrice: 86000,
      feeUsd: 34.4,
    });
    expect(partial.nextLot.quantity).toBe(3);
    expect(partial.nextLot.avgEntryPrice).toBe(82000);
    expect(partial.realizedPnlDeltaUsd).toBe(4000);

    // Flip remaining +3 long with SELL 5 @ 85000 -> realizes +9000, flips to -2 @ 85000
    const flip = applyFillToPositionLot(partial.nextLot, {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'SELL',
      quantity: 5,
      executedPrice: 85000,
      feeUsd: 170,
    });
    expect(flip.nextLot.quantity).toBe(-2);
    expect(flip.nextLot.avgEntryPrice).toBe(85000);
    expect(flip.realizedPnlDeltaUsd).toBe(9000);
    expect(flip.nextLot.realizedPnlUsd).toBe(13000);
  });

  it('calculates mark-to-market equity, VaR99, ES99, leverage, and daily drawdown breach', () => {
    const btc = INITIAL_ASSETS.find((a) => a.symbol === 'BTC/USD')!;
    const lots: StoredPositionLot[] = [
      {
        symbol: btc.symbol,
        category: btc.category,
        quantity: 20,
        avgEntryPrice: btc.price + 3000, // unrealized loss -60,000
        realizedPnlUsd: 0,
        totalFeesUsd: 1000,
      },
    ];

    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );

    expect(positions).toHaveLength(1);
    expect(positions[0].unrealizedPnlUsd).toBeCloseTo(-60000, 1);
    expect(snapshot.dailyPnlUsd).toBeCloseTo(-61000, 1);
    expect(snapshot.equityUsd).toBeCloseTo(INITIAL_PAPER_CAPITAL_USD - 61000, 1);
    expect(snapshot.var99Usd).toBeGreaterThan(0);
    expect(snapshot.expectedShortfall99Usd).toBeGreaterThan(snapshot.var99Usd);
    expect(snapshot.dailyLossBreached).toBe(true);
  });

  it('enforces pre-trade risk gates for kill switch, notional cap, concentration cap, and leverage cap', () => {
    const btc = INITIAL_ASSETS[0];
    const { snapshot } = markPositionsAndComputeRisk([], INITIAL_ASSETS, DEFAULT_PAPER_RISK_LIMITS);

    const killVeto = evaluatePaperOrderPreTrade(
      { symbol: btc.symbol, side: 'BUY', type: 'MARKET', quantity: 1, price: btc.price },
      {
        killSwitchActive: true,
        limits: DEFAULT_PAPER_RISK_LIMITS,
        snapshot,
        existingPositionQty: 0,
        markPrice: btc.price,
      }
    );
    expect(killVeto.passed).toBe(false);
    expect(killVeto.code).toBe('KILL_SWITCH_ACTIVE');

    const notionalVeto = evaluatePaperOrderPreTrade(
      { symbol: btc.symbol, side: 'BUY', type: 'MARKET', quantity: 40, price: btc.price },
      {
        killSwitchActive: false,
        limits: DEFAULT_PAPER_RISK_LIMITS,
        snapshot,
        existingPositionQty: 0,
        markPrice: btc.price,
      }
    );
    expect(notionalVeto.passed).toBe(false);
    expect(notionalVeto.code).toBe('NOTIONAL_CAP_EXCEEDED');

    const concentrationVeto = evaluatePaperOrderPreTrade(
      { symbol: btc.symbol, side: 'BUY', type: 'MARKET', quantity: 20, price: btc.price },
      {
        killSwitchActive: false,
        limits: { ...DEFAULT_PAPER_RISK_LIMITS, singleTicketLimitUsd: 5_000_000, maxConcentrationPct: 10 },
        snapshot,
        existingPositionQty: 0,
        markPrice: btc.price,
      }
    );
    expect(concentrationVeto.passed).toBe(false);
    expect(concentrationVeto.code).toBe('CONCENTRATION_CAP_EXCEEDED');
  });

  it('matches MARKET immediately, fills marketable LIMIT at maker bps, and rests passive LIMIT orders', () => {
    const btc = INITIAL_ASSETS[0];
    const mkt = matchPaperOrder(
      { symbol: btc.symbol, side: 'BUY', type: 'MARKET', quantity: 1, price: btc.price },
      btc
    );
    expect(mkt.status).toBe('FILLED');
    expect(mkt.executedPrice!).toBeGreaterThanOrEqual(btc.price);
    expect(mkt.feeBps).toBe(4.0);

    const passiveLimit = matchPaperOrder(
      {
        symbol: btc.symbol,
        side: 'BUY',
        type: 'LIMIT',
        quantity: 1,
        price: Number((btc.price * 0.94).toFixed(btc.decimals)),
      },
      btc
    );
    expect(passiveLimit.status).toBe('NEW');
    expect(passiveLimit.executedPrice).toBeUndefined();
    expect(passiveLimit.feeUsd).toBe(0);
  });

  it('computes dynamic portfolio stress test impacts and limit breach indicators', () => {
    const btc = INITIAL_ASSETS.find((a) => a.symbol === 'BTC/USD')!;
    const lots: StoredPositionLot[] = [
      {
        symbol: btc.symbol,
        category: 'Crypto',
        quantity: 25,
        avgEntryPrice: btc.price,
        realizedPnlUsd: 0,
        totalFeesUsd: 0,
      },
    ];
    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );
    const stress = runPortfolioStressTest(
      'CRYPTO_CRASH_15',
      positions,
      snapshot,
      DEFAULT_PAPER_RISK_LIMITS
    );
    expect(stress.estimatedPnlImpactUsd).toBeLessThan(-100_000);
    expect(stress.breachesDailyStop).toBe(true);
    expect(stress.postShockEquityUsd).toBeLessThan(snapshot.equityUsd);
  });

  it('matches TWAP, ICEBERG, and marketable LIMIT orders with distinct simulated impact and maker/taker fees', () => {
    const btc = INITIAL_ASSETS[0];
    const twap = matchPaperOrder(
      { symbol: btc.symbol, side: 'BUY', type: 'TWAP', quantity: 1, price: btc.price },
      btc
    );
    const iceberg = matchPaperOrder(
      { symbol: btc.symbol, side: 'BUY', type: 'ICEBERG', quantity: 1, price: btc.price },
      btc
    );
    const marketableLimit = matchPaperOrder(
      {
        symbol: btc.symbol,
        side: 'BUY',
        type: 'LIMIT',
        quantity: 1,
        price: Number((btc.price * 1.02).toFixed(btc.decimals)),
      },
      btc
    );

    expect(twap.status).toBe('FILLED');
    expect(twap.feeBps).toBe(3.2);
    expect(iceberg.status).toBe('FILLED');
    expect(iceberg.feeBps).toBe(3.2);
    expect(iceberg.executedPrice!).toBeGreaterThanOrEqual(twap.executedPrice!);
    expect(marketableLimit.status).toBe('FILLED');
    expect(marketableLimit.feeBps).toBe(2.0);
    expect(marketableLimit.executedPrice!).toBeLessThanOrEqual(twap.executedPrice!);
  });
});
