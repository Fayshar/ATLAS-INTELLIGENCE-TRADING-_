import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CumulativeDepthAndBookWalkChart,
  FootprintOrderFlowChart,
  MicrostructureSuite,
  TickBidAskMidChart,
  VerticalDomLadder,
} from './MicrostructureSuite.tsx';
import { buildMicrostructureSuiteSnapshot } from '../../domain/microstructureCharts.ts';
import { INITIAL_ASSETS } from '../../data/mockMarketData.ts';
import type { Candle, OrderBookEntry, TradeTick } from '../../types/atlas.ts';

const SAMPLE_CANDLES: Candle[] = [
  { time: '18:00', open: 95200, high: 95450, low: 95100, close: 95400, volume: 140 },
  { time: '18:05', open: 95400, high: 95600, low: 95320, close: 95520, volume: 210 },
];

const SAMPLE_BOOK: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } = {
  bids: [
    { price: 95500, size: 1.5, total: 1.5 },
    { price: 95490, size: 4.2, total: 5.7 },
    { price: 95480, size: 1.1, total: 6.8 },
  ],
  asks: [
    { price: 95510, size: 1.2, total: 1.2 },
    { price: 95520, size: 2.8, total: 4.0 },
    { price: 95530, size: 1.4, total: 5.4 },
  ],
};

const SAMPLE_TRADES: TradeTick[] = [
  { id: '1', price: 95510, size: 0.75, side: 'BUY', time: '18:05:10' },
  { id: '2', price: 95500, size: 0.25, side: 'SELL', time: '18:05:11' },
];

describe('MicrostructureSuite UI components', () => {
  it('renders MicrostructureSuite inside MasterChartRegistry with footprint view and provenance labels', () => {
    const html = renderToStaticMarkup(
      <MicrostructureSuite
        asset={INITIAL_ASSETS[0]}
        candles={SAMPLE_CANDLES}
        orderBook={SAMPLE_BOOK}
        recentTrades={SAMPLE_TRADES}
        timeframe="15M"
        onQuickOrderSide={vi.fn()}
      />
    );

    expect(html).toContain('L2 Microstructure, Footprint &amp; Order Book Anatomy');
    expect(html).toContain('Footprint &amp; Vol Profile');
    expect(html).toContain('Depth Curve &amp; Book Walk');
    expect(html).toContain('Vertical DOM Ladder');
    expect(html).toContain('Bid / Ask / Mid Ticks');
    expect(html).toContain('ESTIMATED_FROM_OHLCV');
    expect(html).toContain('Session Vol Profile');
  });

  it('renders CumulativeDepthAndBookWalkChart, VerticalDomLadder, and TickBidAskMidChart cleanly', () => {
    const snapshot = buildMicrostructureSuiteSnapshot({
      asset: INITIAL_ASSETS[0],
      candles: SAMPLE_CANDLES,
      orderBook: SAMPLE_BOOK,
      recentTrades: SAMPLE_TRADES,
    });

    const depthHtml = renderToStaticMarkup(
      <CumulativeDepthAndBookWalkChart snapshot={snapshot} orderBook={SAMPLE_BOOK} />
    );
    expect(depthHtml).toContain('Cumulative L2 Orderbook Depth');
    expect(depthHtml).toContain('Discrete Order Book Walk');
    expect(depthHtml).toContain('Best Bid (Buyers)');
    expect(depthHtml).toContain('Best Ask (Sellers)');

    const domHtml = renderToStaticMarkup(
      <VerticalDomLadder snapshot={snapshot} onQuickOrderSide={vi.fn()} />
    );
    expect(domHtml).toContain('BID (Passive)');
    expect(domHtml).toContain('ASK (Passive)');
    expect(domHtml).toContain('Aggressive Buyers (Lift Ask)');
    expect(domHtml).toContain('Aggressive Sellers (Hit Bid)');

    const tickHtml = renderToStaticMarkup(<TickBidAskMidChart snapshot={snapshot} />);
    expect(tickHtml).toContain('BOOK_INTERPOLATED_FALLBACK');
    expect(tickHtml).toContain('Ask Quote (Offer)');
    expect(tickHtml).toContain('Bid Quote');
  });

  it('renders clean empty states when candles or orderBook are empty', () => {
    const emptySnap = buildMicrostructureSuiteSnapshot({
      asset: INITIAL_ASSETS[0],
      candles: [],
      orderBook: { bids: [], asks: [] },
      recentTrades: [],
    });

    const footprintEmpty = renderToStaticMarkup(<FootprintOrderFlowChart snapshot={emptySnap} />);
    const depthEmpty = renderToStaticMarkup(
      <CumulativeDepthAndBookWalkChart snapshot={emptySnap} orderBook={{ bids: [], asks: [] }} />
    );

    expect(footprintEmpty).toContain('No closed OHLCV bars available');
    expect(depthEmpty).toContain('No L2 order book depth levels available');
  });
});
