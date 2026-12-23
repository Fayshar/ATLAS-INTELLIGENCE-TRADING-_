import { describe, expect, it } from 'vitest';
import {
  applyLearnedTemperatureSoftmax,
  calibrateDirectionProbability,
  computeOrderBookSpreadBps,
  computeReliabilityMetrics,
  fitTemperatureScaling,
  runPurgedWalkForwardCalibration,
} from './accuracyCalibration.ts';
import { buildCausalDecisionScorecardDomain, evaluateCausalExecutionPolicy } from './causalDecisionScorecard.ts';
import { buildEconomicCalendarProjection, evaluateMacroSurprise } from './economicCalendar.ts';
import type { Candle } from '../types/atlas.ts';

function makeTrendingCandles(count: number, startPrice = 100): Candle[] {
  const out: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 0.008 + 0.0018;
    const open = px;
    const close = Number((open * (1 + wave)).toFixed(4));
    const high = Number((Math.max(open, close) * 1.004).toFixed(4));
    const low = Number((Math.min(open, close) * 0.996).toFixed(4));
    out.push({ time: `T${i}`, open, high, low, close, volume: 1000 + i * 5 });
    px = close;
  }
  return out;
}

describe('accuracyCalibration domain engine', () => {
  it('computes live top-of-book L2 spread in bps and falls back safely', () => {
    const live = computeOrderBookSpreadBps(
      [{ price: 99.95, size: 10, total: 10 }],
      [{ price: 100.05, size: 10, total: 10 }],
      5.0
    );
    expect(live.spreadSource).toBe('LIVE_ORDER_BOOK');
    expect(live.spreadBps).toBeCloseTo(10, 1);

    const crossed = computeOrderBookSpreadBps(
      [{ price: 100.5, size: 1, total: 1 }],
      [{ price: 100.0, size: 1, total: 1 }],
      3.5
    );
    expect(crossed.spreadSource).toBe('STATIC_FALLBACK');
    expect(crossed.spreadBps).toBe(3.5);
  });

  it('fits bounded temperature scaling and produces valid softmax simplex', () => {
    const fit = fitTemperatureScaling([
      { rawMargin: 25, outcomeWin: 1 },
      { rawMargin: 30, outcomeWin: 1 },
      { rawMargin: 22, outcomeWin: 1 },
      { rawMargin: 18, outcomeWin: 1 },
      { rawMargin: 6, outcomeWin: 0 },
      { rawMargin: 4, outcomeWin: 0 },
      { rawMargin: 8, outcomeWin: 0 },
      { rawMargin: 2, outcomeWin: 0 },
      { rawMargin: 14, outcomeWin: 1 },
      { rawMargin: 5, outcomeWin: 0 },
    ]);
    expect(fit.temperature).toBeGreaterThanOrEqual(1.5);
    expect(fit.temperature).toBeLessThanOrEqual(60);
    expect(fit.logLoss).toBeLessThan(0.6931);

    const sm = applyLearnedTemperatureSoftmax([55, 30, 20, 18, 12], fit.temperature);
    expect(sm.valid).toBe(true);
    expect(sm.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('runs purged walk-forward calibration strictly net of costs and shrinks probabilities', () => {
    const bars = makeTrendingCandles(160, 100);
    const lowCost = runPurgedWalkForwardCalibration({
      symbol: 'BTC/USD',
      timeframe: '15M',
      bars,
      horizonBars: 6,
      folds: 4,
      purgeBars: 6,
      embargoBars: 2,
      roundTripCostBps: 2,
    });
    const highCost = runPurgedWalkForwardCalibration({
      symbol: 'BTC/USD',
      timeframe: '15M',
      bars,
      horizonBars: 6,
      folds: 4,
      purgeBars: 6,
      embargoBars: 2,
      roundTripCostBps: 60,
    });
    expect(lowCost.foldsCompleted).toBeGreaterThanOrEqual(2);
    expect(lowCost.sampleSize).toBeGreaterThanOrEqual(20);
    expect(lowCost.purgeBars).toBe(6);
    expect(highCost.metrics.expectancyR).toBeLessThan(lowCost.metrics.expectancyR);

    const prob = calibrateDirectionProbability({
      rawConfidencePct: 72,
      profile: lowCost,
      activeRegime: 'V2_NORMAL_VOL',
    });
    expect(prob).toBeGreaterThanOrEqual(0.25);
    expect(prob).toBeLessThanOrEqual(0.82);

    const rel = computeReliabilityMetrics([
      { predictedProb: 0.7, outcomeWin: 1, netR: 1.5 },
      { predictedProb: 0.3, outcomeWin: 0, netR: -1.0 },
    ]);
    expect(rel.sampleSize).toBe(2);
    expect(rel.expectancyR).toBeCloseTo(0.25, 4);
  });

  it('gates losing (symbol, regime) slices and high cost-drag slices in causal scorecard', () => {
    const baseFill = {
      orderId: 'O1',
      venue: 'PAPER',
      side: 'SELL' as const,
      type: 'MARKET' as const,
      quantity: 1,
      price: 100,
      executedPrice: 100,
      notionalUsd: 1000,
      timestamp: '2026-01-01T00:00:00Z',
      feeUsd: 5,
      feeBps: 5,
      slippageBps: 5,
      executionMode: 'AUTO' as const,
      strategyId: 'STRAT_A',
      regime: 'CHOPPY',
      exitReason: 'STOP_LOSS' as const,
    };
    const scorecard = buildCausalDecisionScorecardDomain({
      fills: [
        { ...baseFill, fillId: 'F1', symbol: 'ETH/USD', realizedPnlDeltaUsd: -20, realizedR: -1 },
        { ...baseFill, fillId: 'F2', symbol: 'ETH/USD', realizedPnlDeltaUsd: -15, realizedR: -0.8 },
        { ...baseFill, fillId: 'F3', symbol: 'ETH/USD', realizedPnlDeltaUsd: -10, realizedR: -0.5 },
      ],
      rejections: [],
      assets: [],
      mcdeSnapshots: [],
      assetClassExposures: [],
      quantEvidence: {
        bestDsr: 0.9,
        bestEce: 0.04,
        costRatio: 0.05,
        maxPsi: 0.05,
        cscvPbo: 0.2,
        shadowBarsCount: 300,
        canaryTradesCount: 5,
      },
    });
    expect(scorecard.decisions.symbolRegimeSlices).toHaveLength(1);
    expect(scorecard.decisions.symbolRegimeSlices[0].gateAction).toBe('WAIT');

    const policy = evaluateCausalExecutionPolicy(scorecard, {
      symbol: 'ETH/USD',
      regime: 'CHOPPY',
      orderType: 'MARKET',
    });
    expect(policy.shouldAbstain).toBe(true);
    expect(policy.sizingMultiplier).toBe(0);
  });

  it('extends post-event blackout windows on macro release shocks', () => {
    const nowMs = Date.parse('2026-05-01T13:00:00Z');
    const cpiEvent = {
      eventId: 'EV-CPI',
      title: 'US CPI YoY',
      currency: 'USD',
      impact: 'HIGH' as const,
      scheduledAtUtc: '2026-05-01T12:15:00Z', // 45 mins ago
      blackoutMinutesBefore: 20,
      blackoutMinutesAfter: 30, // base window expired 15 min ago
      actualValue: 3.9,
      consensusValue: 3.2,
      consensusStdDev: 0.2, // z = +3.5 SHOCK -> +30 min extension (total 60m)
    };
    const surprise = evaluateMacroSurprise(cpiEvent);
    expect(surprise.severity).toBe('SHOCK');
    expect(surprise.extraBlackoutAfterMin).toBe(30);

    const proj = buildEconomicCalendarProjection({
      configuredEvents: [cpiEvent],
      horizon: 'DAILY',
      nowMs,
    });
    expect(proj.activeBlackoutsCount).toBe(1);
    expect(proj.activeShockSurprisesCount).toBe(1);
    expect(proj.visibleEvents[0].effectiveBlackoutAfterMin).toBe(60);
  });
});
