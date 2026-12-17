import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext';
import { ArateEngineView } from './ArateEngineView';
import { INITIAL_ASSETS, generateHistoricalCandles } from '../data/mockMarketData';
import type { MarketStateSnapshot } from '../domain/arateEngine';

const SAMPLE_SNAPSHOT: MarketStateSnapshot = {
  instrumentId: 'BTC-USD',
  symbol: 'BTC/USD',
  category: 'Crypto',
  timeframe: '15M',
  timestampIso: '2026-03-01T12:00:00.000Z',
  sequence: 42,
  lastPrice: 91250,
  bid: 91245,
  ask: 91255,
  spreadBps: 1.1,
  validAndFresh: true,
  quarantineReason: null,
  noNewEntry: false,
  indicators: {
    emaFast: 91180,
    emaSlow: 90950,
    rsi14: 61.4,
    atr14: 412,
    atrPct: 0.45,
    adx14: 28.5,
    macdLine: 84.2,
    macdSignal: 71.0,
    macdHistogram: 13.2,
    vwap: 91020,
    rollingRegressionSlopeBps: 9.4,
    rollingRSquared: 0.84,
  },
  trend: {
    direction: 'BULLISH',
    strength: 76,
    persistence: 0.81,
    momentumBps: 18.5,
    accelerationBps: 3.1,
    exhaustionDetected: false,
    transitionState: 'ACCELERATING',
    confidencePct: 82,
  },
  regime: {
    current: 'TRENDING_UP',
    previous: 'MEAN_REVERTING',
    hysteresisBars: 4,
    confidencePct: 84,
    transitionProbabilityPct: 16,
    recommendedPolicy: 'TREND_FOLLOW',
  },
  liquidityOrderFlow: {
    volumeDelta: 42,
    cumulativeVolumeDelta: 318,
    cvdSeries: [
      { time: '11:30', delta: 12, cvd: 260, price: 90900 },
      { time: '11:45', delta: 16, cvd: 276, price: 91050 },
      { time: '12:00', delta: 42, cvd: 318, price: 91250 },
    ],
    orderFlowImbalancePct: 24.5,
    absorptionDetected: false,
    replenishmentDetected: true,
    volumeAnomalyRatio: 1.32,
    liquiditySweep: 'NONE',
    reclaimDetected: true,
    trapSignal: 'NONE',
    liquidityVoidCount: 1,
    volumeProfile: {
      pocPrice: 91050,
      valueAreaHigh: 91400,
      valueAreaLow: 90750,
      hvnLevels: [91050, 90820],
      lvnLevels: [91520],
      auctionAcceptance: 'ABOVE_VA',
    },
  },
  structure: {
    swingHigh: 91450,
    swingLow: 90620,
    lastBreak: 'BOS_BULLISH',
    displacementDetected: true,
    fvgCount: 2,
    nearestImbalanceZone: { lower: 90880, upper: 90960, side: 'BULLISH_FVG' },
    orderBlockZone: {
      lower: 90710,
      upper: 90810,
      side: 'BULLISH_OB_IFC',
      strengthPct: 86,
    },
    mtfAlignmentPct: 88,
    causalPivots: [
      { barIndex: 10, confirmedAtBarIndex: 12, time: '11:15', type: 'SWING_LOW', price: 90620 },
    ],
  },
  garchAnnualizedVolPct: 48.2,
  eventLatencyMs: 3.4,
  pipelineStagesCompleted: [
    'VALIDATE_NORMALIZE',
    'FRESHNESS_GATE',
    'INCREMENTAL_INDICATORS',
    'TREND_MOMENTUM',
    'REGIME_HYSTERESIS',
    'LIQUIDITY_ORDER_FLOW',
    'AUCTION_PROFILE',
    'MARKET_STRUCTURE',
  ],
};

describe('ARATE COMMAND CENTRE', () => {
  it('renders ARATE COMMAND CENTRE heading, 6-tile telemetry strip, 9-stage bar, and analytical cockpit', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <ArateEngineView
          assets={INITIAL_ASSETS}
          selectedAsset={INITIAL_ASSETS[0]}
          onSelectAsset={vi.fn()}
          killSwitchActive={false}
          onOrderSubmitted={vi.fn()}
          onNavigateToExecution={vi.fn()}
          candles={generateHistoricalCandles(INITIAL_ASSETS[0].price, 30)}
          streamStatus="CONNECTED"
          initialSnapshot={SAMPLE_SNAPSHOT}
        />
      </AuthProvider>
    );

    expect(html).toContain('ARATE COMMAND CENTRE');
    expect(html).not.toContain('ARATE v1.0 Command Centre');
    expect(html).toContain('ATLAS_LIVE_TRADING_ENABLED=false');
    expect(html).toContain('Zero LLM Hot-Path');
    expect(html).toContain('Spot &amp; Spread (BTC/USD)');
    expect(html).toContain('Market Regime (Hysteresis)');
    expect(html).toContain('Trend &amp; Persistence');
    expect(html).toContain('Structure &amp; Order Flow');
    expect(html).toContain('Orchestrator &amp; Arbitration');
    expect(html).toContain('Risk Gate &amp; Pipeline');
    expect(html).toContain('Engine Telemetry Dials');
    expect(html).toContain('Price Action, Causal VWAP &amp; Auction Profile');
    expect(html).toContain('Order Book Bid/Ask Imbalance');
    expect(html).toContain('9-Step Independent Order Authorization Gate');
    expect(html).toContain('Export JSON');
  });

  it('surfaces fail-closed banner when ARATE freshness gate quarantines feed', () => {
    const quarantined: MarketStateSnapshot = {
      ...SAMPLE_SNAPSHOT,
      validAndFresh: false,
      noNewEntry: true,
      quarantineReason: 'STALE_MARKET_FEED',
    };

    const html = renderToStaticMarkup(
      <AuthProvider>
        <ArateEngineView
          assets={INITIAL_ASSETS}
          selectedAsset={INITIAL_ASSETS[0]}
          onSelectAsset={vi.fn()}
          killSwitchActive={false}
          onOrderSubmitted={vi.fn()}
          onNavigateToExecution={vi.fn()}
          initialSnapshot={quarantined}
        />
      </AuthProvider>
    );

    expect(html).toContain('NO NEW ENTRY POLICY ENGAGED (STALE_MARKET_FEED)');
    expect(html).toContain('FAIL-CLOSED');
    expect(html).toContain('QUARANTINED');
  });
});
