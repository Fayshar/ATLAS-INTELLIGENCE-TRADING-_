import React, { useMemo, useState } from 'react';
import type { DeskTab, MarketAsset } from '../../types/atlas';
import { ArrowDownUp, ArrowUpRight, Search, SlidersHorizontal } from 'lucide-react';

export interface IntelligenceDomainsAndModulesGridProps {
  assets?: MarketAsset[];
  onSelectAsset?: (asset: MarketAsset) => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  selectedSymbol: string;
  dominantRegime: string;
  openPositionsCount: number;
  awaitingApprovalsCount: number;
  openIncidentsCount: number;
  strategiesCount: number;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

type CategoryFilter = 'ALL' | 'Forex' | 'Equities' | 'Commodities' | 'Crypto' | 'Prediction';
type SortField = 'symbol' | 'price' | 'change24h' | 'spreadBps';

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'Forex', label: 'Forex' },
  { id: 'Equities', label: 'Stocks' },
  { id: 'Commodities', label: 'Commodities' },
  { id: 'Crypto', label: 'Crypto' },
  { id: 'Prediction', label: 'Macro' },
];

export const IntelligenceDomainsAndModulesGrid: React.FC<IntelligenceDomainsAndModulesGridProps> = ({
  assets = [],
  onSelectAsset,
  streamStatus,
  selectedSymbol,
  dominantRegime,
  openPositionsCount,
  awaitingApprovalsCount,
  openIncidentsCount,
  strategiesCount,
  onNavigateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [sortField, setSortField] = useState<SortField>('symbol');
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'symbol');
    }
  };

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = assets.filter((asset) => {
      if (categoryFilter !== 'ALL' && asset.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        asset.symbol.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q) ||
        (asset.externalVenue ?? '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const cmp =
        sortField === 'symbol'
          ? a.symbol.localeCompare(b.symbol)
          : a[sortField] - b[sortField];
      return sortAsc ? cmp : -cmp;
    });
  }, [assets, searchQuery, categoryFilter, sortField, sortAsc]);

  const liveCount = useMemo(
    () => assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length,
    [assets]
  );

  // Market breadth visual (advancers vs decliners vs flat across filtered set)
  const breadth = useMemo(() => {
    let adv = 0;
    let dec = 0;
    let flat = 0;
    for (const a of filteredAssets) {
      if (a.change24h > 0.01) adv++;
      else if (a.change24h < -0.01) dec++;
      else flat++;
    }
    const total = Math.max(1, filteredAssets.length);
    return {
      adv,
      dec,
      flat,
      advPct: (adv / total) * 100,
      decPct: (dec / total) * 100,
      flatPct: (flat / total) * 100,
    };
  }, [filteredAssets]);

  return (
    <section
      aria-label="Interactive Market Watch and Execution Screener"
      className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 flex flex-col justify-between gap-4 h-full"
    >
      <div className="space-y-3.5">
        {/* Header & Context Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
              Live Market Watch &amp; Execution Screener
            </h2>
            <p className="text-[11px] font-mono text-[var(--text-secondary)] mt-0.5 tabular-nums">
              Focus <span className="text-[var(--accent-cyan)] font-semibold">{selectedSymbol}</span> · {dominantRegime} · {liveCount}/{assets.length} Live · {strategiesCount} Strategies
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                streamStatus === 'CONNECTED'
                  ? 'text-[var(--status-green)]'
                  : streamStatus === 'RECONNECTING'
                    ? 'text-[var(--status-amber)]'
                    : 'text-[var(--status-red)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  streamStatus === 'CONNECTED'
                    ? 'bg-[var(--status-green)]'
                    : streamStatus === 'RECONNECTING'
                      ? 'bg-[var(--status-amber)]'
                      : 'bg-[var(--status-red)]'
                }`}
              />
              <span>{streamStatus}</span>
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('MARKET_HEATMAP')}
                className="text-[var(--accent-cyan)] hover:underline flex items-center gap-1 font-sans font-medium whitespace-nowrap"
              >
                <span>Heatmap</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Search + Asset Class Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[190px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter symbol, venue, or name..."
              aria-label="Filter market watchlist"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg atlas-input text-[11px] font-mono placeholder:text-[var(--text-muted)]"
            />
          </div>

          <div
            role="tablist"
            aria-label="Watchlist asset class filter"
            className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] overflow-x-auto font-mono text-[10px]"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors border ${
                    active
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Market Breadth Strip */}
        {filteredAssets.length > 0 && (
          <div className="space-y-1 font-mono text-[10px] tabular-nums">
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden" aria-label="Filtered market breadth bar">
              <rect x="0" y="0" width={breadth.advPct} height="4" className="fill-emerald-500" />
              <rect x={breadth.advPct} y="0" width={breadth.flatPct} height="4" className="fill-slate-500/60" />
              <rect x={breadth.advPct + breadth.flatPct} y="0" width={breadth.decPct} height="4" className="fill-rose-500" />
            </svg>
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="flex items-center gap-3">
                <span className="text-[var(--status-green)]">▲ {breadth.adv} Adv</span>
                <span className="text-[var(--status-red)]">▼ {breadth.dec} Dec</span>
                {breadth.flat > 0 && <span>• {breadth.flat} Flat</span>}
              </span>
              <span>{filteredAssets.length} instruments</span>
            </div>
          </div>
        )}

        {/* Interactive Sortable Screener Table */}
        {filteredAssets.length === 0 ? (
          <div className="py-8 px-4 text-center border-y border-[var(--border-subtle)] text-xs font-mono text-[var(--text-muted)] space-y-2">
            <div>
              {assets.length === 0
                ? 'Market instrument feed initializing...'
                : `No instruments match "${searchQuery || categoryFilter}".`}
            </div>
            {(searchQuery || categoryFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('ALL');
                }}
                className="text-[var(--accent-cyan)] hover:underline font-sans font-medium"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[380px] overflow-y-auto border-y border-[var(--border-subtle)]">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="sticky top-0 z-10 atlas-table-head">
                <tr>
                  <th>
                    <button
                      type="button"
                      onClick={() => handleSort('symbol')}
                      className="inline-flex items-center gap-1 hover:text-[var(--accent-cyan)]"
                    >
                      <span>Instrument</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-[var(--accent-cyan)]"
                    >
                      <span>Last</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('change24h')}
                      className="inline-flex items-center gap-1 hover:text-[var(--accent-cyan)]"
                    >
                      <span>24h</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="text-right hidden sm:table-cell">
                    <button
                      type="button"
                      onClick={() => handleSort('spreadBps')}
                      className="inline-flex items-center gap-1 hover:text-[var(--accent-cyan)]"
                    >
                      <span>Spread</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="hidden md:table-cell">24h Range</th>
                  <th className="text-right">Inspect</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssets.map((asset) => {
                  const isSelected = asset.symbol === selectedSymbol;
                  const rangeSpan = Math.max(1e-9, asset.high24h - asset.low24h);
                  const rangePosPct = Math.max(
                    0,
                    Math.min(100, ((asset.price - asset.low24h) / rangeSpan) * 100)
                  );
                  return (
                    <tr
                      key={asset.symbol}
                      onClick={() => onSelectAsset?.(asset)}
                      className={`cursor-pointer ${
                        isSelected ? '!bg-[var(--accent-cyan)]/10' : ''
                      }`}
                    >
                      <td>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-semibold ${isSelected ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-primary)]'}`}>
                            {asset.symbol}
                          </span>
                          <span className="text-[10px] font-sans text-[var(--text-muted)] truncate max-w-[130px]">
                            {asset.name}
                          </span>
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)] mt-0.5">
                          {asset.category} · {asset.externalVenue ?? 'STREAM'}
                        </div>
                      </td>
                      <td className="text-right font-semibold text-[var(--text-primary)]">
                        ${asset.price.toFixed(Math.min(4, asset.decimals))}
                      </td>
                      <td
                        className={`text-right font-semibold ${
                          asset.change24h >= 0
                            ? 'text-[var(--status-green)]'
                            : 'text-[var(--status-red)]'
                        }`}
                      >
                        {asset.change24h >= 0 ? '+' : ''}
                        {asset.change24h.toFixed(2)}%
                      </td>
                      <td className="text-right text-[var(--text-secondary)] hidden sm:table-cell">
                        {asset.spreadBps.toFixed(1)} bps
                      </td>
                      <td className="hidden md:table-cell min-w-[120px]">
                        <div className="flex items-center gap-1.5">
                          <svg viewBox="0 0 100 8" className="flex-1 h-2 overflow-visible" aria-hidden="true">
                            <rect x="0" y="2.5" width="100" height="3" rx="1.5" className="fill-slate-300/35 dark:fill-slate-800" />
                            <rect
                              x="0"
                              y="2.5"
                              width={rangePosPct}
                              height="3"
                              rx="1.5"
                              className={asset.change24h >= 0 ? 'fill-emerald-500/60' : 'fill-rose-500/60'}
                            />
                            <circle
                              cx={rangePosPct}
                              cy="4"
                              r="2.8"
                              className={asset.change24h >= 0 ? 'fill-emerald-400' : 'fill-rose-400'}
                            />
                          </svg>
                          <span className="text-[9.5px] text-[var(--text-muted)] w-7 text-right">
                            {rangePosPct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="text-right">
                        {onNavigateTab ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectAsset?.(asset);
                              onNavigateTab('MARKET_OBSERVATORY');
                            }}
                            className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] text-[10px] font-sans font-medium text-[var(--accent-cyan)] transition-colors whitespace-nowrap"
                          >
                            Chart
                          </button>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {isSelected ? 'Focused' : 'Select'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Compact Desk Posture Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-3 text-[var(--text-secondary)]">
          <span>
            Positions <strong className="text-[var(--text-primary)]">{openPositionsCount}</strong>
          </span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span>
            Approvals{' '}
            <strong className={awaitingApprovalsCount > 0 ? 'text-[var(--accent-cyan)]' : 'text-[var(--status-green)]'}>
              {awaitingApprovalsCount}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          <span>
            Incidents{' '}
            <strong className={openIncidentsCount > 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'}>
              {openIncidentsCount}
            </strong>
          </span>
        </div>

        {onNavigateTab && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => onNavigateTab('ARATE_ENGINE')}
              className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] text-[var(--accent-cyan)] font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>ARATE</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('STRATEGY_LAB')}
              className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium whitespace-nowrap transition-colors"
            >
              Strategy Lab
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('EXECUTION_DESK')}
              className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium whitespace-nowrap transition-colors"
            >
              Execution
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
