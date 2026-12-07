import { describe, expect, it } from 'vitest';
import {
  generatePidcpForensicReport,
  PIDCP_FAILURE_TAXONOMY,
} from '../../divisions/analytical_intelligence/PnLForensicsEngine.ts';
import type { PaperFillRecord } from '../../../src/domain/paperTradingEngine.ts';

describe('PnLForensicsEngine (PIDCP 7-Day PF01-PF16 Classification)', () => {
  const nowMs = Date.UTC(2026, 10, 29, 12, 0, 0);

  it('produces all 16 canonical PF01-PF16 rows and avoids fabricating metrics on 0 trades', () => {
    const report = generatePidcpForensicReport({
      nowMs,
      fills: [],
      orders: [],
      positions: [],
    });

    expect(PIDCP_FAILURE_TAXONOMY).toHaveLength(16);
    expect(report.failureFrequencyTable).toHaveLength(16);
    expect(report.failureFrequencyTable[0].code).toBe('PF01');
    expect(report.failureFrequencyTable[15].code).toBe('PF16');

    expect(report.reconciliation.fillsInWindowCount).toBe(0);
    expect(report.reconciliation.winRatePct).toBeNull();
    expect(report.reconciliation.payoffRatioR).toBeNull();
    expect(report.reconciliation.targetUsdPerMinuteBenchmark).toBe(0.01);

    const pf16 = report.failureFrequencyTable.find((r) => r.code === 'PF16');
    expect(pf16?.frequencyCount).toBe(1);
    expect(pf16?.confidence).toBe('CONFIRMED');
    expect(report.markdownReport).toContain('| PF01 |');
    expect(report.markdownReport).toContain('| PF16 |');
  });

  it('filters strictly to trailing 7 days and classifies PF01, PF02, PF05, PF06, PF07, PF08, PF13, PF15', () => {
    const eightDaysAgoIso = new Date(nowMs - 8 * 86_400_000).toISOString();
    const t1Iso = new Date(nowMs - 2 * 3_600_000).toISOString();
    const t2Iso = new Date(nowMs - 115 * 60_000).toISOString(); // 5 minutes later, reversed side
    const t3Iso = new Date(nowMs - 60 * 60_000).toISOString(); // winning early exit

    const fills: PaperFillRecord[] = [
      {
        fillId: 'FILL-OLD-8D',
        orderId: 'ORD-OLD',
        symbol: 'BTC/USD',
        side: 'BUY',
        type: 'MARKET',
        quantity: 1,
        executedPrice: 80000,
        notionalUsd: 80000,
        feeBps: 5,
        feeUsd: 40,
        slippageBps: 2,
        realizedPnlDeltaUsd: -999, // Must be excluded by 7-day window
        venue: 'BINANCE_INST',
        executionMode: 'AUTO',
        timestamp: eightDaysAgoIso,
        occurredAtIso: eightDaysAgoIso,
        authorizationId: 'AUTH-OLD',
      },
      {
        fillId: 'FILL-1',
        orderId: 'ORD-1',
        symbol: 'BTC/USD',
        side: 'BUY',
        type: 'MARKET',
        quantity: 0.5,
        executedPrice: 88000,
        notionalUsd: 44000,
        feeBps: 5,
        feeUsd: 22,
        slippageBps: 10, // >= 8bps gap slippage + wide fee
        realizedPnlDeltaUsd: -150,
        venue: 'BINANCE_INST',
        executionMode: 'AUTO',
        timestamp: t1Iso,
        occurredAtIso: t1Iso,
        exitReason: 'STOP_LOSS',
        // Missing strategyId, regime, stopPrice, authorizationId -> triggers PF13, PF15, PF07
      },
      {
        fillId: 'FILL-2',
        orderId: 'ORD-2',
        symbol: 'BTC/USD',
        side: 'SELL',
        type: 'MARKET',
        quantity: 0.5,
        executedPrice: 87900,
        notionalUsd: 43950,
        feeBps: 5,
        feeUsd: 21.98,
        slippageBps: 4,
        realizedPnlDeltaUsd: -90,
        venue: 'BINANCE_INST',
        executionMode: 'AUTO',
        timestamp: t2Iso,
        occurredAtIso: t2Iso,
        strategyId: 'momentum_v1',
        regime: 'CHOP',
        stopPrice: 88400,
        authorizationId: 'AUTH-2',
      },
      {
        fillId: 'FILL-3',
        orderId: 'ORD-3',
        symbol: 'BTC/USD',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 0.5,
        executedPrice: 88100,
        notionalUsd: 44050,
        feeBps: 2,
        feeUsd: 8.81,
        slippageBps: 0,
        realizedPnlDeltaUsd: 45, // avgWin $45 vs avgLoss $120 -> PayoffR = 0.375 < 1.0 (PF08)
        venue: 'BINANCE_INST',
        executionMode: 'AUTO',
        timestamp: t3Iso,
        occurredAtIso: t3Iso,
        strategyId: 'momentum_v1',
        regime: 'TREND',
        stopPrice: 87600,
        authorizationId: 'AUTH-3',
      },
    ];

    const report = generatePidcpForensicReport({
      nowMs,
      fills,
      orders: [
        {
          id: 'ORD-UNK-1',
          symbol: 'ETH/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 1,
          price: 3000,
          notional: 3000,
          status: 'UNKNOWN',
          executionMode: 'AUTO',
          venue: 'BINANCE_INST',
          timestamp: t3Iso,
          feeBps: 2,
        },
      ],
      qualityEvents: [
        {
          id: 'QE-1',
          timestamp: t1Iso,
          feedId: 'BINANCE_INST',
          venueSymbol: 'BTCUSDT',
          canonicalSymbol: 'BTC/USD',
          ruleViolated: 'STALE_FEED',
          rawPrice: 88000,
          referencePrice: 88000,
          severity: 'CRITICAL',
          actionTaken: 'QUARANTINED',
          details: 'Feed delayed 620ms',
        },
      ],
      assets: [
        {
          symbol: 'BTC/USD',
          name: 'Bitcoin',
          category: 'Crypto',
          price: 88100,
          change24h: 0.5,
          high24h: 89000,
          low24h: 87000,
          volume24h: '1B',
          spreadBps: 12,
          decimals: 2,
          feedSource: 'SIMULATED_RANDOM_WALK',
        },
      ],
    });

    // Old 8-day fill excluded
    expect(report.reconciliation.fillsInWindowCount).toBe(3);
    expect(report.reconciliation.grossRealizedPnlUsd).toBeCloseTo(-195, 2);

    const row = (code: string) => report.failureFrequencyTable.find((r) => r.code === code)!;
    expect(row('PF01').frequencyCount).toBeGreaterThanOrEqual(2);
    expect(row('PF02').frequencyCount).toBeGreaterThanOrEqual(1); // 5m churn
    expect(row('PF03').frequencyCount).toBe(1); // N < 30 calibration insufficiency
    expect(row('PF05').frequencyCount).toBeGreaterThanOrEqual(1); // synthetic feed + quality event
    expect(row('PF06').frequencyCount).toBeGreaterThanOrEqual(1); // BUY->SELL whipsaw
    expect(row('PF07').frequencyCount).toBeGreaterThanOrEqual(1); // STOP_LOSS + missing stopPrice
    expect(row('PF08').frequencyCount).toBe(1); // PayoffR < 1.0
    expect(row('PF13').frequencyCount).toBe(1); // Missing strategyId/regime on FILL-1
    expect(row('PF15').frequencyCount).toBeGreaterThanOrEqual(2); // Missing auth on FILL-1 + UNKNOWN order
    expect(row('PF16').frequencyCount).toBe(1); // N < 30 closed fills
    expect(report.topDrawdownDrivers.length).toBeGreaterThan(0);
  });
});
