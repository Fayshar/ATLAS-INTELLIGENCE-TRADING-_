import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas.ts';
import {
  MCDE_SCHEMA_VERSION,
  decomposeCandleSeriesCausal,
  integrateMcdeWithPurePriceAction,
  runMathematicalCandleDecomposition,
  validateOhlcvBar,
  type McdeBarInput,
} from './mcdeEngine.ts';
import { evaluateSmcMarketStructure } from './smcStructureEngine.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  type PortfolioRiskSnapshot,
} from './paperTradingEngine.ts';
import { evaluateRiskAuthorizationPipeline } from './riskAuthorization.ts';

function buildHealthyPortfolioSnapshot(): PortfolioRiskSnapshot {
  return {
    initialCapitalUsd: 1_000_000,
    cashBalanceUsd: 950_000,
    equityUsd: 1_000_000,
    grossNotionalUsd: 50_000,
    netNotionalUsd: 50_000,
    marginUsedUsd: 12_500,
    freeMarginUsd: 987_500,
    grossLeverage: 0.05,
    unrealizedPnlUsd: 0,
    realizedPnlUsd: 0,
    totalFeesUsd: 0,
    dailyPnlUsd: 0,
    var99Usd: 5_000,
    expectedShortfall99Usd: 7_500,
    varUtilizationPct: 6.7,
    leverageUtilizationPct: 0.5,
    dailyDrawdownPct: 0,
    dailyLossBreached: false,
    exposuresByClass: [],
  };
}

function makeBaselineSeries(count: number, startPrice = 100): Candle[] {
  const out: Candle[] = [];
  let price = startPrice;
  const baseMs = Date.UTC(2026, 4, 1, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    const open = Number(price.toFixed(4));
    const delta = i % 3 === 1 ? -0.2 : 0.45;
    const close = Number((open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + 0.35).toFixed(4));
    const low = Number((Math.min(open, close) - 0.3).toFixed(4));
    price = close;
    out.push({
      time: new Date(baseMs + i * 3600_000).toISOString(),
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 4) * 150,
    });
  }
  return out;
}

describe('ATLAS Mathematical Candle Decomposition Engine (MCDE v1.0.0)', () => {
  it('T-MCDE-01: enforces exact geometric conservation B_t + U_t + W_t = R_t across canonical archetypes', () => {
    const archetypeBars: McdeBarInput[] = [
      // Prior baseline bar for ATR/RVOL warm-up
      { time: '2026-05-01T00:00:00.000Z', open: 100, high: 101, low: 99, close: 100.5, volume: 1000 },
      // BULL_MARUBOZU
      { time: '2026-05-01T01:00:00.000Z', open: 100.5, high: 103.55, low: 100.45, close: 103.5, volume: 1800 },
      // BULL_HAMMER_REJECTION (long lower wick, small body near top)
      { time: '2026-05-01T02:00:00.000Z', open: 103.0, high: 103.3, low: 100.0, close: 103.2, volume: 1900 },
      // BEAR_SHOOTING_STAR (long upper wick, small body near bottom)
      { time: '2026-05-01T03:00:00.000Z', open: 103.2, high: 106.5, low: 103.0, close: 103.05, volume: 2100 },
      // DOJI_INDECISION
      { time: '2026-05-01T04:00:00.000Z', open: 103.0, high: 103.6, low: 102.4, close: 103.02, volume: 900 },
      // HIGH_WAVE_ABSORPTION (massive opposing wicks, small body, high relative volume)
      { time: '2026-05-01T05:00:00.000Z', open: 103.0, high: 105.0, low: 101.0, close: 103.1, volume: 4200 },
      // BEAR_EXPANSION (0.55 <= bodyRatio < 0.80 and z_R >= 1.15)
      { time: '2026-05-01T06:00:00.000Z', open: 103.1, high: 104.1, low: 98.0, close: 98.9, volume: 2400 },
    ];

    const series = decomposeCandleSeriesCausal(archetypeBars);
    expect(series).toHaveLength(archetypeBars.length);

    for (const bar of series) {
      expect(bar.validity.valid).toBe(true);
      expect(bar.bodyMagnitude + bar.upperWick + bar.lowerWick).toBeCloseTo(bar.range, 5);
      expect(bar.bodyRatio + bar.upperWickRatio + bar.lowerWickRatio).toBeCloseTo(1, 3);
      expect(bar.closeLocationValue).toBeGreaterThanOrEqual(-1);
      expect(bar.closeLocationValue).toBeLessThanOrEqual(1);
      expect(bar.directionalPressure).toBeGreaterThanOrEqual(-1);
      expect(bar.directionalPressure).toBeLessThanOrEqual(1);
    }

    expect(series[1].archetype).toBe('BULL_MARUBOZU');
    expect(series[2].archetype).toBe('BULL_HAMMER_REJECTION');
    expect(series[3].archetype).toBe('BEAR_SHOOTING_STAR');
    expect(series[4].archetype).toBe('DOJI_INDECISION');
    expect(series[5].archetype).toBe('HIGH_WAVE_ABSORPTION');
    expect(series[6].archetype).toBe('BEAR_EXPANSION');
  });

  it('T-MCDE-02: guarantees strict causality (prefix invariance, zero future look-ahead)', () => {
    const fullSeries = makeBaselineSeries(24, 200);
    const fullDecomp = decomposeCandleSeriesCausal(fullSeries);

    for (const prefixLen of [1, 5, 14, 19]) {
      const prefixDecomp = decomposeCandleSeriesCausal(fullSeries.slice(0, prefixLen));
      expect(prefixDecomp).toEqual(fullDecomp.slice(0, prefixLen));
    }
  });

  it('T-MCDE-03: quarantines corrupt and degenerate zero-range OHLCV bars fail-closed', () => {
    const invalidHigh = validateOhlcvBar({
      time: '2026-05-01T00:00:00.000Z',
      open: 100,
      high: 99.5, // invalid: high < open
      low: 98,
      close: 99,
      volume: 500,
    });
    expect(invalidHigh.valid).toBe(false);
    expect(invalidHigh.reasons).toContain('HIGH_BELOW_BODY');

    const base = makeBaselineSeries(15, 100);
    base.push({
      time: '2026-05-01T15:00:00.000Z',
      open: 105,
      high: 104, // corrupt
      low: 103,
      close: 103.5,
      volume: 1200,
    });

    const snapshot = runMathematicalCandleDecomposition(base, {
      symbol: 'EUR/USD',
      timeframe: '1H',
    });
    expect(snapshot.schemaVersion).toBe(MCDE_SCHEMA_VERSION);
    expect(snapshot.directionalState).toBe('DEGENERATE_QUARANTINE');
    expect(snapshot.latestCandle.archetype).toBe('DEGENERATE_INVALID');
    expect(snapshot.riskGuardianEnvelope.dataIntegrityPassed).toBe(false);
    expect(snapshot.purePriceActionBridge.compositeDirection).toBe('ABSTAIN');

    // Frozen zero-range tick bar also quarantined in Risk Guardian envelope
    const frozenBars = makeBaselineSeries(15, 100);
    frozenBars.push({
      time: '2026-05-01T15:00:00.000Z',
      open: 105,
      high: 105,
      low: 105,
      close: 105,
      volume: 0,
    });
    const frozenSnap = runMathematicalCandleDecomposition(frozenBars, {
      symbol: 'EUR/USD',
      timeframe: '1H',
    });
    expect(frozenSnap.latestCandle.validity.zeroRange).toBe(true);
    expect(frozenSnap.riskGuardianEnvelope.dataIntegrityPassed).toBe(false);
    expect(frozenSnap.riskGuardianEnvelope.quarantineReasons).toContain('ZERO_RANGE_BAR');
  });

  it('T-MCDE-04: integrates with SMC Pure Price Action and forces ABSTAIN on TRAP_STOP_RUN', () => {
    // Construct an uptrend with higher highs/higher lows + strong recent bullish expansion
    const candles = makeBaselineSeries(20, 100);
    const last = candles[candles.length - 1];
    candles.push(
      {
        time: '2026-05-01T20:00:00.000Z',
        open: last.close,
        high: last.close + 2.2,
        low: last.close - 0.1,
        close: last.close + 2.1,
        volume: 2200,
      },
      {
        time: '2026-05-01T21:00:00.000Z',
        open: last.close + 2.1,
        high: last.close + 4.5,
        low: last.close + 2.0,
        close: last.close + 4.4,
        volume: 2400,
      }
    );

    const smcAligned = evaluateSmcMarketStructure({
      symbol: 'BTC/USD',
      timeframe: '1H',
      candles,
      higherTimeframeBias: 'BULLISH',
    });

    const mcdeAligned = runMathematicalCandleDecomposition(candles, {
      symbol: 'BTC/USD',
      timeframe: '1H',
      smcSnapshot: smcAligned,
    });

    expect(mcdeAligned.multiBarContext.imbalanceFvgDetected).toBe('BULLISH_FVG');
    expect(mcdeAligned.purePriceActionBridge.displacementConfirmedByMcde).toBe(true);
    if (smcAligned.structuralBias === 'BULLISH') {
      expect(mcdeAligned.purePriceActionBridge.alignedWithSmcBias).toBe(true);
      expect(mcdeAligned.purePriceActionBridge.compositeDirection).toBe('BUY');
    }

    // Now test TRAP_STOP_RUN override on bridge
    const trapSmc = {
      ...smcAligned,
      structuralBias: 'BULLISH' as const,
      twoCloseBreakouts: [
        {
          levelLabel: 'Swing High Resistance',
          boundaryPrice: last.close + 4.3,
          directionAttempt: 'BULLISH_ABOVE' as const,
          status: 'TRAP_STOP_RUN' as const,
          consecutiveClosesBeyond: 0,
          wickPierced: true,
          evaluatedBarIndex: candles.length - 1,
          explanation: 'Wick trap above resistance',
        },
      ],
    };

    const bridgeWithTrap = integrateMcdeWithPurePriceAction({
      latest: mcdeAligned.latestCandle,
      multiBar: mcdeAligned.multiBarContext,
      smcSnapshot: trapSmc,
    });
    expect(bridgeWithTrap.twoCloseConfirmationCompatible).toBe(false);
    expect(bridgeWithTrap.compositeDirection).toBe('ABSTAIN');
  });

  it('T-MCDE-05: enforces Risk Guardian Steps 2, 5, and 7 fail-closed gates with mcdeEnvelope', () => {
    const candles = makeBaselineSeries(20, 100);
    const snap = runMathematicalCandleDecomposition(candles, {
      symbol: 'BTC/USD',
      timeframe: '1H',
    });
    const env = snap.riskGuardianEnvelope;
    const entryPrice = snap.latestCandle.close;

    // 1. Healthy trade with 1.5x ATR stop passes Steps 1-8
    const approved = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100,
      price: entryPrice,
      stopPrice: env.recommendedLongStopPrice,
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 25,
      estimatedFeeBps: 2,
      estimatedSlippageBps: 1,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: env,
    });
    expect(approved.authorized).toBe(true);
    expect(approved.grantState).toBe('GRANTED');

    // 2. Too-tight stop (< 1.2x ATR14) fails Step 5
    const tightStopRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100,
      price: entryPrice,
      stopPrice: Number((entryPrice - env.atr14 * 0.5).toFixed(4)),
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 25,
      estimatedFeeBps: 2,
      estimatedSlippageBps: 1,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: env,
    });
    expect(tightStopRejected.authorized).toBe(false);
    expect(tightStopRejected.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');

    // 3. Quarantined bar fails Step 2
    const badFeedRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100,
      price: entryPrice,
      stopPrice: env.recommendedLongStopPrice,
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 25,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: {
        ...env,
        dataIntegrityPassed: false,
        quarantineReasons: ['HIGH_BELOW_BODY'],
      },
    });
    expect(badFeedRejected.authorized).toBe(false);
    expect(badFeedRejected.failedStep).toBe('MARKET_DATA_FRESHNESS');

    // 4. Exhaustion + absorption veto blocks new entries in Step 5, but permits risk-reducing closes
    const exhaustionEnv = {
      ...env,
      exhaustionVetoActive: true,
      exhaustionVetoReason: 'Climactic exhaustion (0.91) + absorption (0.62) detected',
    };
    const exhaustionBlocked = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100,
      price: entryPrice,
      stopPrice: env.recommendedLongStopPrice,
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 25,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: exhaustionEnv,
    });
    expect(exhaustionBlocked.authorized).toBe(false);
    expect(exhaustionBlocked.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');

    const riskReducingClose = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'SELL',
      orderType: 'MARKET',
      quantity: 100,
      price: entryPrice,
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 10,
      estimatedFeeBps: 2,
      estimatedSlippageBps: 1,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 100,
      isRiskReducingClose: true,
      mcdeEnvelope: exhaustionEnv,
    });
    expect(riskReducingClose.authorized).toBe(true);

    // 5. Friction ratio cR > 0.10 breaches Step 7
    const frictionRejected = evaluateRiskAuthorizationPipeline({
      actorId: 'paper-bot-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      strategyEnabled: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 100,
      price: entryPrice,
      stopPrice: env.recommendedLongStopPrice,
      timeframe: '1H',
      executionMode: 'PAPER',
      expectedNetEdgeBps: 5,
      estimatedFeeBps: 20,
      estimatedSlippageBps: 20,
      portfolioSnapshot: buildHealthyPortfolioSnapshot(),
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      mcdeEnvelope: env,
    });
    expect(frictionRejected.authorized).toBe(false);
    expect(frictionRejected.failedStep).toBe('FEES_AND_SLIPPAGE_CHECK');
  });
});
