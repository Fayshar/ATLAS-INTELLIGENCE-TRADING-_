import { describe, expect, it } from 'vitest';
import {
  buildCausalDecisionScorecardDomain,
  evaluateCausalExecutionPolicy,
  type CausalScorecardInput,
} from './causalDecisionScorecard.ts';
import type { PaperFillRecord } from './paperTradingEngine.ts';

function makeFill(overrides: Partial<PaperFillRecord>): PaperFillRecord {
  return {
    fillId: 'F-1',
    orderId: 'O-1',
    symbol: 'BTC/USD',
    side: 'SELL',
    type: 'LIMIT',
    quantity: 0.1,
    executedPrice: 90_000,
    notionalUsd: 9_000,
    feeBps: 2,
    feeUsd: 2,
    slippageBps: 1, // $0.90
    realizedPnlDeltaUsd: 50,
    venue: 'PAPER_SIM',
    executionMode: 'AUTO',
    timestamp: '10:00:00',
    occurredAtIso: '2026-12-21T10:00:00.000Z',
    strategyId: 'STRAT-TREND',
    regime: 'TRENDING_UP',
    exitReason: 'TAKE_PROFIT',
    realizedR: 2.0,
    ...overrides,
  };
}

function makeBaseInput(overrides: Partial<CausalScorecardInput> = {}): CausalScorecardInput {
  return {
    fills: [
      makeFill({ fillId: 'F-1', realizedPnlDeltaUsd: 50, feeUsd: 2, slippageBps: 1, regime: 'TRENDING_UP', realizedR: 2.0 }),
      makeFill({ fillId: 'F-2', realizedPnlDeltaUsd: -20, feeUsd: 2, slippageBps: 1, regime: 'RANGING', exitReason: 'STOP_LOSS', realizedR: -1.0 }),
      makeFill({ fillId: 'F-3', realizedPnlDeltaUsd: 1.5, feeUsd: 2, slippageBps: 1, regime: 'TRENDING_UP', realizedR: 0.1 }),
      makeFill({ fillId: 'F-OPEN', realizedPnlDeltaUsd: 0 }), // opening fill excluded
    ],
    rejections: [
      {
        rejectionId: 'R-1',
        symbol: 'BTC/USD',
        side: 'BUY',
        failedStep: 'FEES_AND_SLIPPAGE_CHECK',
        grantState: 'REJECTED',
        reason: 'c/R > 10%',
        timestampIso: '2026-12-21T09:55:00.000Z',
      },
      {
        rejectionId: 'R-2',
        symbol: 'EUR/USD',
        side: 'BUY',
        failedStep: 'EVENT_RISK_WINDOW_CHECK',
        grantState: 'REJECTED',
        reason: 'CPI active window',
        timestampIso: '2026-12-21T09:56:00.000Z',
      },
      {
        rejectionId: 'R-3',
        symbol: 'ETH/USD',
        side: 'SELL',
        failedStep: 'FEES_AND_SLIPPAGE_CHECK',
        grantState: 'REJECTED',
        reason: 'c/R > 10%',
        timestampIso: '2026-12-21T09:57:00.000Z',
      },
    ],
    assets: [
      { symbol: 'BTC/USD', category: 'Crypto', price: 90_000, change24hPct: 2.5 },
      { symbol: 'EUR/USD', category: 'Forex', price: 1.09, change24hPct: -0.4 },
    ],
    mcdeSnapshots: [
      {
        symbol: 'BTC/USD',
        directionalState: 'BULLISH_IMPULSE',
        netPressure: 0.62,
        compositeConfidence: 0.78,
        smcBias: 'BULLISH',
        exhaustionVetoActive: false,
        dataIntegrityPassed: true,
      },
      {
        symbol: 'EUR/USD',
        directionalState: 'EXHAUSTION',
        netPressure: -0.4,
        compositeConfidence: 0.55,
        smcBias: 'BEARISH',
        exhaustionVetoActive: true,
        dataIntegrityPassed: true,
      },
    ],
    assetClassExposures: [
      { category: 'Crypto', grossNotionalUsd: 1000, netNotionalUsd: 1000, sharePct: 60, unrealizedPnlUsd: 10 },
      { category: 'Forex', grossNotionalUsd: 667, netNotionalUsd: -667, sharePct: 40, unrealizedPnlUsd: -5 },
    ],
    quantEvidence: {
      bestDsr: 0.96,
      bestEce: 0.03,
      costRatio: 0.04,
      maxPsi: 0.08,
      cscvPbo: 0.15,
      shadowBarsCount: 80,
      canaryTradesCount: 3,
    },
    nowIso: '2026-12-21T10:05:00.000Z',
    ...overrides,
  };
}

describe('CausalDecisionScorecard domain engine', () => {
  it('computes net-of-cost expectancy, detects COST_DRAG_EROSION, and excludes opening fills', () => {
    const card = buildCausalDecisionScorecardDomain(makeBaseInput());

    expect(card.decisions.closedTradesCount).toBe(3);
    expect(card.decisions.grossRealizedPnlUsd).toBe(31.5);
    expect(card.decisions.totalFeesUsd).toBe(6);
    expect(card.decisions.estimatedSlippageUsd).toBe(2.7);
    expect(card.decisions.netRealizedPnlUsd).toBe(22.8);
    expect(card.decisions.netExpectancyUsd).toBe(7.6);
    expect(card.attributions.find((a) => a.fillId === 'F-3')?.primaryDriver).toBe('COST_DRAG_EROSION');
    expect(card.attributions.find((a) => a.fillId === 'F-1')?.primaryDriver).toBe('TREND_CAPTURE');
    expect(card.attributions.find((a) => a.fillId === 'F-2')?.primaryDriver).toBe('STOP_LOSS_DISCIPLINE');
  });

  it('tallies vetoes by failed step and groups expectancy by regime', () => {
    const card = buildCausalDecisionScorecardDomain(makeBaseInput());

    expect(card.decisions.totalVetoes).toBe(3);
    expect(card.decisions.vetoesByStep[0].step).toBe('FEES_AND_SLIPPAGE_CHECK');
    expect(card.decisions.vetoesByStep[0].count).toBe(2);
    expect(card.decisions.regimeBreakdown.find((r) => r.regime === 'TRENDING_UP')?.tradesCount).toBe(2);
    expect(card.decisions.regimeBreakdown.find((r) => r.regime === 'RANGING')?.expectancyUsd).toBe(-22.9);
  });

  it('preserves honest epistemic labels and flags INSUFFICIENT_SAMPLE under 30 closed trades', () => {
    const card = buildCausalDecisionScorecardDomain(makeBaseInput());

    expect(card.capitalFlow.epistemicBasis).toBe('PRICE_VOLUME_PROXY');
    expect(card.capitalFlow.leaderCategory).toBe('Crypto');
    expect(card.participants.epistemicBasis).toBe('STATISTICAL_INFERENCE');
    expect(card.participants.exhaustionVetoCount).toBe(1);
    expect(card.calibration.status).toBe('INSUFFICIENT_SAMPLE');
    expect(card.recommendations.some((r) => r.includes('3/30'))).toBe(true);
  });

  it('closes the loop via evaluateCausalExecutionPolicy (regime abstain, DEGRADED 0.5x, LIMIT upgrade)', () => {
    const losingRegimeCard = buildCausalDecisionScorecardDomain(
      makeBaseInput({
        fills: [
          makeFill({ fillId: 'L-1', regime: 'CHOP', realizedPnlDeltaUsd: -10, feeUsd: 5, slippageBps: 5 }),
          makeFill({ fillId: 'L-2', regime: 'CHOP', realizedPnlDeltaUsd: -12, feeUsd: 5, slippageBps: 5 }),
          makeFill({ fillId: 'L-3', regime: 'CHOP', realizedPnlDeltaUsd: -8, feeUsd: 5, slippageBps: 5 }),
        ],
        quantEvidence: {
          bestDsr: 0.7,
          bestEce: 0.12,
          costRatio: 0.08,
          maxPsi: 0.3,
          cscvPbo: 0.6,
          shadowBarsCount: 300,
          canaryTradesCount: 3,
        },
      })
    );

    const abstain = evaluateCausalExecutionPolicy(losingRegimeCard, { regime: 'CHOP', orderType: 'MARKET' });
    expect(abstain.shouldAbstain).toBe(true);
    expect(abstain.sizingMultiplier).toBe(0);
    expect(abstain.preferPostOnlyLimit).toBe(true);

    const throttle = evaluateCausalExecutionPolicy(losingRegimeCard, {
      regime: 'TRENDING_UP',
      orderType: 'MARKET',
    });
    expect(throttle.shouldAbstain).toBe(false);
    expect(throttle.sizingMultiplier).toBe(0.5);
    expect(throttle.preferPostOnlyLimit).toBe(true);
  });
});
