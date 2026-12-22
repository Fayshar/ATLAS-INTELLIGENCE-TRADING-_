import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, RotateCcw, Search } from 'lucide-react';
import type { MarketAsset } from '../types/atlas';
import {
  formatInstrumentChange,
  formatInstrumentQuote,
  formatInstrumentRange,
} from '../lib/formatters';

export type BubbleSizeMetric = 'MAGNITUDE' | 'VOLUME';

export interface MarketHeatmapProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  streamStatus?: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  onOpenObservatory?: (asset: MarketAsset) => void;
  onOpenExecution?: (asset: MarketAsset) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export interface AssetClassSummary {
  category: MarketAsset['category'];
  count: number;
  gainers: number;
  losers: number;
  unchanged: number;
  avgChange24h: number;
  totalVolumeUsd: number;
  topGainer: MarketAsset | null;
  topLoser: MarketAsset | null;
}

export interface PositionedBubble {
  asset: MarketAsset;
  x: number;
  y: number;
  r: number;
  volumeUsd: number;
}

export interface BubblePalette {
  fill: string;
  stroke: string;
  textColor: string;
  subTextColor: string;
  tierLabel: string;
}

const ASSET_CATEGORIES: MarketAsset['category'][] = [
  'Crypto',
  'Forex',
  'Equities',
  'Commodities',
  'Prediction',
];

export function parseVolumeUsd(volumeStr: string | undefined): number {
  if (!volumeStr) return 0;
  const cleaned = volumeStr.replace(/[$,\s]/g, '').toUpperCase();
  const match = cleaned.match(/^([0-9]+(?:\.[0-9]+)?)([KMBT]?)$/);
  if (!match) return 0;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return 0;
  switch (match[2]) {
    case 'T':
      return base * 1_000_000_000_000;
    case 'B':
      return base * 1_000_000_000;
    case 'M':
      return base * 1_000_000;
    case 'K':
      return base * 1_000;
    default:
      return base;
  }
}

export function formatCompactUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0';
  if (amount >= 1_000_000_000_000) return `$${(amount / 1_000_000_000_000).toFixed(2)}T`;
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${amount.toFixed(0)}`;
}

export function formatSignedPct(change24h: number): string {
  const safe = Number.isFinite(change24h) ? change24h : 0;
  if (safe > 0) return `+${safe.toFixed(2)}%`;
  if (safe < 0) return `${safe.toFixed(2)}%`;
  return '0.00%';
}

export function resolveBubblePalette(change24h: number): BubblePalette {
  if (change24h >= 2.5) {
    return {
      fill: '#065f46',
      stroke: '#34d399',
      textColor: '#ecfdf5',
      subTextColor: '#a7f3d0',
      tierLabel: 'Strong Gainer',
    };
  }
  if (change24h > 0) {
    return {
      fill: '#064e3b',
      stroke: '#10b981',
      textColor: '#d1fae5',
      subTextColor: '#6ee7b7',
      tierLabel: 'Daily Gainer',
    };
  }
  if (change24h <= -2.5) {
    return {
      fill: '#881337',
      stroke: '#fb7185',
      textColor: '#fff1f2',
      subTextColor: '#fecdd3',
      tierLabel: 'Strong Loser',
    };
  }
  if (change24h < 0) {
    return {
      fill: '#7f1d1d',
      stroke: '#f87171',
      textColor: '#fee2e2',
      subTextColor: '#fca5a5',
      tierLabel: 'Daily Loser',
    };
  }
  return {
    fill: '#1e293b',
    stroke: '#64748b',
    textColor: '#f1f5f9',
    subTextColor: '#94a3b8',
    tierLabel: 'Unchanged',
  };
}

export function summarizeAssetClasses(assets: MarketAsset[]): AssetClassSummary[] {
  const orderedCategories = Array.from(
    new Set<MarketAsset['category']>([
      ...ASSET_CATEGORIES.filter((cat) => assets.some((a) => a.category === cat)),
      ...assets.map((a) => a.category),
    ])
  );

  return orderedCategories.map((category) => {
    const items = assets.filter((a) => a.category === category);
    const gainers = items.filter((a) => a.change24h > 0).length;
    const losers = items.filter((a) => a.change24h < 0).length;
    const unchanged = items.length - gainers - losers;
    const avgChange24h =
      items.length > 0 ? items.reduce((sum, a) => sum + a.change24h, 0) / items.length : 0;
    const totalVolumeUsd = items.reduce((sum, a) => sum + parseVolumeUsd(a.volume24h), 0);
    const sorted = [...items].sort((a, b) => b.change24h - a.change24h);
    return {
      category,
      count: items.length,
      gainers,
      losers,
      unchanged,
      avgChange24h,
      totalVolumeUsd,
      topGainer: sorted[0] ?? null,
      topLoser: sorted[sorted.length - 1] ?? null,
    };
  });
}

function getCategoryClusterAnchor(
  category: MarketAsset['category'],
  presentCategories: MarketAsset['category'][],
  width: number,
  height: number
): { ax: number; ay: number } {
  const idx = Math.max(0, presentCategories.indexOf(category));
  const total = Math.max(1, presentCategories.length);
  if (total === 1) {
    return { ax: width * 0.5, ay: height * 0.5 };
  }
  if (total === 2) {
    return { ax: width * (idx === 0 ? 0.32 : 0.68), ay: height * 0.5 };
  }
  if (total === 3) {
    const positions = [
      { ax: width * 0.24, ay: height * 0.5 },
      { ax: width * 0.5, ay: height * 0.44 },
      { ax: width * 0.76, ay: height * 0.5 },
    ];
    return positions[idx] ?? { ax: width * 0.5, ay: height * 0.5 };
  }
  const positions = [
    { ax: width * 0.22, ay: height * 0.32 },
    { ax: width * 0.52, ay: height * 0.3 },
    { ax: width * 0.8, ay: height * 0.34 },
    { ax: width * 0.34, ay: height * 0.7 },
    { ax: width * 0.68, ay: height * 0.7 },
  ];
  return positions[idx % positions.length];
}

export function computeBubbleLayout(
  assets: MarketAsset[],
  options: {
    width: number;
    height: number;
    sizeBy: BubbleSizeMetric;
    groupByClass: boolean;
  }
): {
  bubbles: PositionedBubble[];
  clusterCenters: Array<{ category: MarketAsset['category']; x: number; y: number }>;
} {
  const { width, height, sizeBy, groupByClass } = options;
  if (assets.length === 0) {
    return { bubbles: [], clusterCenters: [] };
  }

  const minR = assets.length > 12 ? 28 : 34;
  const maxR = assets.length > 12 ? 60 : 72;

  const metrics = assets.map((asset) => {
    const volUsd = parseVolumeUsd(asset.volume24h);
    const rawMetric =
      sizeBy === 'VOLUME'
        ? Math.log10(Math.max(volUsd, 1_000_000))
        : Math.sqrt(Math.max(Math.abs(asset.change24h), 0.15));
    return { asset, volUsd, rawMetric };
  });

  const minMetric = Math.min(...metrics.map((m) => m.rawMetric));
  const maxMetric = Math.max(...metrics.map((m) => m.rawMetric));
  const span = maxMetric - minMetric;

  const presentCategories = Array.from(new Set(assets.map((a) => a.category)));

  const nodes = metrics
    .map((m, originalIdx) => {
      const normalized = span > 1e-6 ? (m.rawMetric - minMetric) / span : 0.5;
      const r = Number((minR + normalized * (maxR - minR)).toFixed(2));
      const anchor = groupByClass
        ? getCategoryClusterAnchor(m.asset.category, presentCategories, width, height)
        : { ax: width * 0.5, ay: height * 0.5 };
      const angle = originalIdx * 2.399963229728653; // Golden angle deterministic seed
      const offset = 18 + (originalIdx % 5) * 14;
      return {
        asset: m.asset,
        volumeUsd: m.volUsd,
        r,
        ax: anchor.ax,
        ay: anchor.ay,
        x: anchor.ax + Math.cos(angle) * offset,
        y: anchor.ay + Math.sin(angle) * offset,
      };
    })
    .sort((a, b) => b.r - a.r || a.asset.symbol.localeCompare(b.asset.symbol));

  const padding = 14;
  const gap = 8;

  for (let iter = 0; iter < 150; iter++) {
    // Gentle deterministic pull toward anchor
    const pull = groupByClass ? 0.045 : 0.035;
    for (const n of nodes) {
      n.x += (n.ax - n.x) * pull;
      n.y += (n.ay - n.y) * pull;
    }

    // Pairwise collision resolution
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.001) {
          dx = 1;
          dy = 0.5;
          dist = Math.hypot(dx, dy);
        }
        const minDist = a.r + b.r + gap;
        if (dist < minDist) {
          const overlap = (minDist - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * overlap;
          a.y -= uy * overlap;
          b.x += ux * overlap;
          b.y += uy * overlap;
        }
      }
    }

    // Viewport boundary containment
    const topReserve = groupByClass ? 30 : padding;
    for (const n of nodes) {
      n.x = Math.max(padding + n.r, Math.min(width - padding - n.r, n.x));
      n.y = Math.max(topReserve + n.r, Math.min(height - padding - n.r, n.y));
    }
  }

  const clusterCenters = groupByClass
    ? presentCategories.map((cat) => {
        const group = nodes.filter((n) => n.asset.category === cat);
        const avgX = group.reduce((s, g) => s + g.x, 0) / Math.max(1, group.length);
        const topY = Math.min(...group.map((g) => g.y - g.r));
        return {
          category: cat,
          x: Math.max(60, Math.min(width - 60, avgX)),
          y: Math.max(18, topY - 10),
        };
      })
    : [];

  return {
    bubbles: nodes.map((n) => ({
      asset: n.asset,
      x: Number(n.x.toFixed(1)),
      y: Number(n.y.toFixed(1)),
      r: n.r,
      volumeUsd: n.volumeUsd,
    })),
    clusterCenters,
  };
}

export const MarketHeatmap: React.FC<MarketHeatmapProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  streamStatus = 'CONNECTED',
  onOpenObservatory,
  onOpenExecution,
  subViewTrigger = null,
}) => {
  const [activeCategory, setActiveCategory] = useState<'ALL' | MarketAsset['category']>('ALL');
  const [sizeBy, setSizeBy] = useState<BubbleSizeMetric>('MAGNITUDE');
  const [groupByClass, setGroupByClass] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');

  React.useEffect(() => {
    if (subViewTrigger?.key === 'SESSION_STATUS' && typeof document !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('heatmap-session-rollup')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [subViewTrigger]);

  const classSummaries = useMemo(() => summarizeAssetClasses(assets), [assets]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (activeCategory !== 'ALL' && asset.category !== activeCategory) return false;
      if (!q) return true;
      return (
        asset.symbol.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q) ||
        asset.category.toLowerCase().includes(q)
      );
    });
  }, [assets, activeCategory, searchQuery]);

  const focusedAsset = useMemo(() => {
    const inFull = assets.find((a) => a.symbol === selectedAsset.symbol);
    if (inFull && (activeCategory === 'ALL' || inFull.category === activeCategory)) {
      return inFull;
    }
    return filteredAssets[0] ?? inFull ?? selectedAsset;
  }, [assets, filteredAssets, selectedAsset, activeCategory]);

  const svgWidth = 880;
  const svgHeight = 460;

  const { bubbles, clusterCenters } = useMemo(
    () =>
      computeBubbleLayout(filteredAssets, {
        width: svgWidth,
        height: svgHeight,
        sizeBy,
        groupByClass,
      }),
    [filteredAssets, sizeBy, groupByClass]
  );

  const gainers = useMemo(
    () => filteredAssets.filter((a) => a.change24h > 0).sort((a, b) => b.change24h - a.change24h),
    [filteredAssets]
  );

  const losers = useMemo(
    () => filteredAssets.filter((a) => a.change24h < 0).sort((a, b) => a.change24h - b.change24h),
    [filteredAssets]
  );

  const aggregateStats = useMemo(() => {
    const count = filteredAssets.length;
    const avgChange =
      count > 0 ? filteredAssets.reduce((s, a) => s + a.change24h, 0) / count : 0;
    const totalVol = filteredAssets.reduce((s, a) => s + parseVolumeUsd(a.volume24h), 0);
    return {
      count,
      gainersCount: filteredAssets.filter((a) => a.change24h > 0).length,
      losersCount: filteredAssets.filter((a) => a.change24h < 0).length,
      avgChange,
      totalVol,
    };
  }, [filteredAssets]);

  const handleResetFilters = () => {
    setActiveCategory('ALL');
    setSearchQuery('');
  };

  const rangeSpan = Math.max(0.000001, focusedAsset.high24h - focusedAsset.low24h);
  const rangeProgress = Math.max(
    0,
    Math.min(100, ((focusedAsset.price - focusedAsset.low24h) / rangeSpan) * 100)
  );
  const focusedPalette = resolveBubblePalette(focusedAsset.change24h);

  const hasActiveFilter = activeCategory !== 'ALL' || searchQuery.trim().length > 0;

  return (
    <div className="space-y-6">
      {/* Header & Interactive Toolbar */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-4 border-b border-slate-300/70 dark:border-slate-700/60 pb-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-100">
              Asset Class Performance &amp; Bubble Heatmap
            </h2>
            <div className="flex items-center flex-wrap gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-xs ${
                    streamStatus === 'CONNECTED'
                      ? 'bg-emerald-400'
                      : streamStatus === 'RECONNECTING'
                        ? 'bg-blue-400'
                        : 'bg-rose-400'
                  }`}
                />
                <span>
                  Stream:{' '}
                  {streamStatus === 'CONNECTED'
                    ? 'Live'
                    : streamStatus === 'RECONNECTING'
                      ? 'Reconnecting'
                      : 'Offline'}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{aggregateStats.count} Instruments</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400">{aggregateStats.gainersCount} Gainers</span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-400">{aggregateStats.losersCount} Losers</span>
              <span aria-hidden="true">·</span>
              <span>
                Mean 24h:{' '}
                <span
                  className={
                    aggregateStats.avgChange > 0
                      ? 'text-emerald-400'
                      : aggregateStats.avgChange < 0
                        ? 'text-rose-400'
                        : 'text-slate-300'
                  }
                >
                  {formatSignedPct(aggregateStats.avgChange)}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>24h Vol: {formatCompactUsd(aggregateStats.totalVol)}</span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {/* Search Filter */}
            <label className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter ticker or class..."
                aria-label="Filter instruments by ticker or asset class"
                className="atlas-input pl-8 pr-3 py-1.5 w-48 rounded-lg text-xs"
              />
            </label>

            {/* Layout Mode Toggle */}
            <div className="atlas-segmented-group rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setGroupByClass(true)}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  groupByClass
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Group by Class
              </button>
              <button
                type="button"
                onClick={() => setGroupByClass(false)}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  !groupByClass
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Unified Field
              </button>
            </div>

            {/* Bubble Sizing Toggle */}
            <div className="atlas-segmented-group rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setSizeBy('MAGNITUDE')}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sizeBy === 'MAGNITUDE'
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Size: |24h Move|
              </button>
              <button
                type="button"
                onClick={() => setSizeBy('VOLUME')}
                className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sizeBy === 'VOLUME'
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Size: 24h Volume
              </button>
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="atlas-segmented-group rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveCategory('ALL')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeCategory === 'ALL'
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              All Classes
            </button>
            {classSummaries.map((cls) => (
              <button
                key={cls.category}
                type="button"
                onClick={() => setActiveCategory(cls.category)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeCategory === cls.category
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {cls.category}
              </button>
            ))}
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="atlas-glass-subnode px-3 py-1.5 text-xs font-medium rounded-lg hover:border-blue-500/50 text-slate-200 hover:text-blue-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Focal Workspace: Interactive Bubble Field + Side Readout & Class Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Bubble Heatmap Visualization */}
        <div className="xl:col-span-8 p-5 atlas-glass-panel rounded-xl flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Real-Time Performance Bubbles
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Bubble area reflects {sizeBy === 'MAGNITUDE' ? '24-hour move magnitude' : '24-hour dollar volume'}; color encodes daily gainers vs. losers.
              </p>
            </div>

            {/* Color Scale Legend */}
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-700 border border-rose-400" aria-hidden="true" />
                <span>Loss &le; -2.5%</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-700 border border-slate-400" aria-hidden="true" />
                <span>Flat</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 border border-emerald-400" aria-hidden="true" />
                <span>Gain &ge; +2.5%</span>
              </span>
            </div>
          </div>

          {bubbles.length === 0 ? (
            <div className="flex-1 min-h-[360px] flex flex-col items-center justify-center border-t border-slate-300/70 dark:border-slate-700/60 p-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-200">
                No matching instruments in the current view
              </p>
              <p className="text-xs text-slate-400 max-w-sm">
                Clear the search query or switch back to All Classes to inspect all live market bubbles.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="atlas-glass-subnode px-4 py-2 text-xs font-medium rounded-lg hover:border-blue-500/50 text-blue-300 transition-colors whitespace-nowrap shrink-0"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="w-full overflow-hidden rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04]">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                role="img"
                aria-label="Real-time market performance bubble heatmap"
                className="w-full h-auto block select-none"
              >
                {/* Subtle institutional backdrop grid */}
                <defs>
                  <pattern
                    id="heatmap-grid"
                    width="44"
                    height="44"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 44 0 L 0 0 0 44"
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.06)"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>
                <rect width={svgWidth} height={svgHeight} fill="url(#heatmap-grid)" />

                {/* Optional class cluster headers */}
                {clusterCenters.map((cluster) => (
                  <text
                    key={`cluster-${cluster.category}`}
                    x={cluster.x}
                    y={cluster.y}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="11"
                    fontWeight="600"
                    className="font-sans"
                  >
                    {cluster.category}
                  </text>
                ))}

                {/* Interactive Asset Bubbles */}
                {bubbles.map((b) => {
                  const palette = resolveBubblePalette(b.asset.change24h);
                  const isSelected = focusedAsset.symbol === b.asset.symbol;
                  const showPrice = b.r >= 45;
                  const showCategory = b.r >= 56;
                  const symbolFontSize = b.r >= 54 ? 13 : b.r >= 40 ? 11 : 10;
                  const pctFontSize = b.r >= 54 ? 13 : b.r >= 40 ? 11 : 10;
                  const signedPct = formatSignedPct(b.asset.change24h);

                  return (
                    <g
                      key={b.asset.symbol}
                      transform={`translate(${b.x}, ${b.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${b.asset.symbol} (${b.asset.category}): ${signedPct}, price ${b.asset.price.toFixed(b.asset.decimals)}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelectAsset(b.asset)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectAsset(b.asset);
                        }
                      }}
                      className="cursor-pointer focus:outline-none group"
                    >
                      {isSelected && (
                        <circle
                          r={b.r + 5}
                          fill="none"
                          stroke="#3b82f6"
                          strokeWidth="2"
                          strokeDasharray="4 3"
                        />
                      )}
                      <circle
                        r={b.r}
                        fill={palette.fill}
                        stroke={isSelected ? '#3b82f6' : palette.stroke}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                        className="transition-opacity duration-150 group-hover:opacity-90"
                      />
                      <text
                        y={showPrice ? -10 : -4}
                        textAnchor="middle"
                        fill={palette.textColor}
                        fontSize={symbolFontSize}
                        fontWeight="700"
                        className="font-sans pointer-events-none"
                      >
                        {b.asset.symbol}
                      </text>
                      <text
                        y={showPrice ? 7 : 11}
                        textAnchor="middle"
                        fill={palette.subTextColor}
                        fontSize={pctFontSize}
                        fontWeight="600"
                        className="font-mono pointer-events-none"
                      >
                        {signedPct}
                      </text>
                      {showPrice && (
                        <text
                          y={22}
                          textAnchor="middle"
                          fill="#cbd5e1"
                          fontSize="9.5"
                          className="font-mono pointer-events-none"
                        >
                          {formatInstrumentQuote(b.asset)}
                        </text>
                      )}
                      {showCategory && (
                        <text
                          y={-24}
                          textAnchor="middle"
                          fill="rgba(226, 232, 240, 0.72)"
                          fontSize="9"
                          className="font-sans pointer-events-none"
                        >
                          {b.asset.category}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Focused Instrument Detail & Asset Class Performance Rollup */}
        <div className="xl:col-span-4 p-5 atlas-glass-panel rounded-xl flex flex-col justify-between space-y-5">
          {/* Selected Asset Readout */}
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div>
                <div className="text-xs text-slate-400">
                  {focusedAsset.category} · {focusedPalette.tierLabel}
                </div>
                <h3 className="text-base font-bold text-slate-100 mt-0.5">
                  {focusedAsset.symbol}
                </h3>
                <p className="text-xs text-slate-400 truncate max-w-[220px]">
                  {focusedAsset.name}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-base font-bold text-slate-100">
                  {formatInstrumentQuote(focusedAsset)}
                </div>
                <div
                  className={`text-xs font-semibold inline-flex items-center gap-0.5 justify-end ${
                    focusedAsset.change24h > 0
                      ? 'text-emerald-400'
                      : focusedAsset.change24h < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {focusedAsset.change24h > 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : focusedAsset.change24h < 0 ? (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                  <span>{formatInstrumentChange(focusedAsset)}</span>
                </div>
              </div>
            </div>

            {/* Key Stats Grid */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs tabular-nums">
              <div>
                <dt className="text-slate-400">24h Volume</dt>
                <dd className="font-mono font-semibold text-slate-100 mt-0.5">
                  {focusedAsset.volume24h}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Spread</dt>
                <dd className="font-mono font-semibold text-slate-100 mt-0.5">
                  {focusedAsset.spreadBps.toFixed(1)} bps
                </dd>
              </div>
              <div className="col-span-2 pt-1">
                <div className="flex items-center justify-between text-slate-400 mb-1.5">
                  <span>24h Range</span>
                  <span className="font-mono text-slate-300">
                    {formatInstrumentRange(focusedAsset)}
                  </span>
                </div>
                <svg viewBox="0 0 100 10" className="w-full h-2.5 overflow-visible" aria-hidden="true">
                  <rect x="0" y="3" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                  <rect
                    x="0"
                    y="3"
                    width={Math.min(100, Math.max(2, rangeProgress))}
                    height="4"
                    rx="2"
                    fill={focusedAsset.change24h >= 0 ? 'var(--status-green)' : 'var(--status-red)'}
                  />
                  <circle
                    cx={Math.min(98, Math.max(2, rangeProgress))}
                    cy="5"
                    r="3.2"
                    fill={focusedAsset.change24h >= 0 ? 'var(--status-green)' : 'var(--status-red)'}
                    stroke="var(--bg-panel)"
                    strokeWidth="1.2"
                  />
                </svg>
              </div>
            </dl>

            {(onOpenObservatory || onOpenExecution) && (
              <div className="flex items-center gap-2 pt-1">
                {onOpenObservatory && (
                  <button
                    type="button"
                    onClick={() => onOpenObservatory(focusedAsset)}
                    className="flex-1 atlas-glass-subnode px-3 py-2 text-xs font-medium rounded-lg hover:border-blue-500/50 text-slate-200 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Observatory
                  </button>
                )}
                {onOpenExecution && (
                  <button
                    type="button"
                    onClick={() => onOpenExecution(focusedAsset)}
                    className="flex-1 atlas-btn-primary px-3 py-2 text-xs rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Trade Ticket
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Asset Class Performance Rollup Table */}
          <div id="heatmap-session-rollup" className="border-t border-slate-300/70 dark:border-slate-700/60 pt-4 space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-300">
              Asset Class Breadth &amp; Avg 24h Return
            </h4>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {classSummaries.map((cls) => {
                const isActive = activeCategory === cls.category;
                return (
                  <button
                    key={cls.category}
                    type="button"
                    onClick={() =>
                      setActiveCategory(isActive ? 'ALL' : cls.category)
                    }
                    className={`w-full py-2 px-2.5 flex items-center justify-between text-xs text-left rounded-md transition-colors ${
                      isActive ? 'bg-blue-500/12 text-blue-200' : 'hover:bg-blue-500/5'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-slate-100">{cls.category}</div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {cls.gainers}W / {cls.losers}L · {formatCompactUsd(cls.totalVolumeUsd)}
                      </div>
                    </div>
                    <div
                      className={`font-mono font-semibold tabular-nums ${
                        cls.avgChange24h > 0
                          ? 'text-emerald-400'
                          : cls.avgChange24h < 0
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {formatSignedPct(cls.avgChange24h)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Daily Gainers & Daily Losers Comparison Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Daily Gainers Table */}
        <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-100">Daily Gainers</h3>
            <span className="text-xs font-mono text-emerald-400 tabular-nums">
              {gainers.length} Advancing
            </span>
          </div>

          {gainers.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No advancing instruments match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-300/70 dark:border-slate-700/60">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-slate-400 text-left">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Instrument</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Class</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Last Price</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">24h Vol</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">24h Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                  {gainers.map((asset) => {
                    const isSelected = focusedAsset.symbol === asset.symbol;
                    return (
                      <tr
                        key={asset.symbol}
                        onClick={() => onSelectAsset(asset)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-100">
                          {asset.symbol}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{asset.category}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                          {formatInstrumentQuote(asset)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          {asset.volume24h}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-400">
                          {formatInstrumentChange(asset)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Daily Losers Table */}
        <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-100">Daily Losers</h3>
            <span className="text-xs font-mono text-rose-400 tabular-nums">
              {losers.length} Declining
            </span>
          </div>

          {losers.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No declining instruments match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-300/70 dark:border-slate-700/60">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-slate-400 text-left">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Instrument</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Class</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Last Price</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">24h Vol</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">24h Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                  {losers.map((asset) => {
                    const isSelected = focusedAsset.symbol === asset.symbol;
                    return (
                      <tr
                        key={asset.symbol}
                        onClick={() => onSelectAsset(asset)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-100">
                          {asset.symbol}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{asset.category}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                          {formatInstrumentQuote(asset)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          {asset.volume24h}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-400">
                          {formatInstrumentChange(asset)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
