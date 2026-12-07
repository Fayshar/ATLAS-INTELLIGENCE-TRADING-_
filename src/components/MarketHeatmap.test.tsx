import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  MarketHeatmap,
  computeBubbleLayout,
  parseVolumeUsd,
  resolveBubblePalette,
  summarizeAssetClasses,
} from './MarketHeatmap.tsx';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';

describe('MarketHeatmap', () => {
  it('parses USD volume suffixes and resolves gainer vs loser color palettes', () => {
    expect(parseVolumeUsd('$3.42B')).toBe(3_420_000_000);
    expect(parseVolumeUsd('$18.4M')).toBe(18_400_000);
    expect(parseVolumeUsd('$450K')).toBe(450_000);

    expect(resolveBubblePalette(3.42).tierLabel).toBe('Strong Gainer');
    expect(resolveBubblePalette(0.44).tierLabel).toBe('Daily Gainer');
    expect(resolveBubblePalette(0).tierLabel).toBe('Unchanged');
    expect(resolveBubblePalette(-1.24).tierLabel).toBe('Daily Loser');
    expect(resolveBubblePalette(-3.1).tierLabel).toBe('Strong Loser');
  });

  it('aggregates asset class breadth and computes collision-free bubble coordinates', () => {
    const summaries = summarizeAssetClasses(INITIAL_ASSETS);
    expect(summaries.map((s) => s.category)).toEqual([
      'Crypto',
      'Forex',
      'Equities',
      'Commodities',
      'Prediction',
    ]);

    const { bubbles, clusterCenters } = computeBubbleLayout(INITIAL_ASSETS, {
      width: 880,
      height: 460,
      sizeBy: 'MAGNITUDE',
      groupByClass: true,
    });
    expect(bubbles).toHaveLength(INITIAL_ASSETS.length);
    expect(clusterCenters).toHaveLength(5);

    for (const b of bubbles) {
      expect(b.x).toBeGreaterThanOrEqual(b.r);
      expect(b.x).toBeLessThanOrEqual(880 - b.r);
      expect(b.y).toBeGreaterThanOrEqual(b.r);
      expect(b.y).toBeLessThanOrEqual(460 - b.r);
    }

    for (let i = 0; i < bubbles.length; i++) {
      for (let j = i + 1; j < bubbles.length; j++) {
        const dist = Math.hypot(bubbles[i].x - bubbles[j].x, bubbles[i].y - bubbles[j].y);
        expect(dist).toBeGreaterThanOrEqual(bubbles[i].r + bubbles[j].r - 1);
      }
    }
  });

  it('renders live gainers, losers, asset class rollups, and interactive bubble SVG', () => {
    const html = renderToStaticMarkup(
      <MarketHeatmap
        assets={INITIAL_ASSETS}
        selectedAsset={INITIAL_ASSETS[0]}
        onSelectAsset={vi.fn()}
        streamStatus="CONNECTED"
        onOpenObservatory={vi.fn()}
        onOpenExecution={vi.fn()}
      />
    );

    expect(html).toContain('Asset Class Performance &amp; Bubble Heatmap');
    expect(html).toContain('Daily Gainers');
    expect(html).toContain('Daily Losers');
    expect(html).toContain('BTC/USD');
    expect(html).toContain('CRUDE-WTI');
    expect(html).toContain('+3.42%');
    expect(html).toContain('-1.24%');
    expect(html).toContain('Open Observatory');
    expect(html).toContain('Trade Ticket');
  });

  it('renders a clean empty state with reset action when given zero assets', () => {
    const html = renderToStaticMarkup(
      <MarketHeatmap
        assets={[]}
        selectedAsset={INITIAL_ASSETS[0]}
        onSelectAsset={vi.fn()}
        streamStatus="OFFLINE"
      />
    );

    expect(html).toContain('No matching instruments in the current view');
    expect(html).toContain('No advancing instruments match the current filter.');
    expect(html).toContain('No declining instruments match the current filter.');
  });
});
