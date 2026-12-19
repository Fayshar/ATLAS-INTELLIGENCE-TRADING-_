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
      let cmp = 0;
      if (sortField === 'symbol') {
        cmp = a.symbol.localeCompare(b.symbol);
      } else {
        cmp = a[sortField] - b[sortField];
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [assets, searchQuery, categoryFilter, sortField, sortAsc]);

  const liveCount = useMemo(
    () => assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length,
    [assets]
  );

  return (
    <section
      aria-label="Interactive Market Watch and Execution Screener"
      className="atlas-glass-panel rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-4 h-full"
    >
      <div className="space-y-3.5">
        {/* Header & Context Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-300/70 dark:border-slate-700/60">
          <div>
            <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
              Live Market Watch &amp; Execution Screener
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              Focus {selectedSymbol} · {dominantRegime} · {liveCount}/{assets.length} Live Feeds · {strategiesCount} Strategies
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span
              className={
                streamStatus === 'CONNECTED'
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : streamStatus === 'RECONNECTING'
                  ? 'text-blue-600 dark:text-blue-300 font-semibold'
                  : 'text-rose-600 dark:text-rose-400 font-semibold'
              }
            >
              {streamStatus}
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('MARKET_HEATMAP')}
                className="text-blue-700 dark:text-blue-300 hover:underline flex items-center gap-1 font-sans font-medium whitespace-nowrap"
              >
                <span>Heatmap</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Search + Asset Class Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter symbol, venue, or instrument name..."
              aria-label="Filter market watchlist"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg atlas-input text-xs font-mono"
            />
          </div>

          <div
            role="tablist"
            aria-label="Watchlist asset class filter"
            className="flex items-center gap-0.5 p-0.5 rounded-lg atlas-segmented-group overflow-x-auto text-[11px]"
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
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-blue-500/20 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Sortable Screener Table (No Nested Cards) */}
        {filteredAssets.length === 0 ? (
          <div className="py-8 px-4 text-center border-y border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400 space-y-2">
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
                className="text-blue-400 hover:underline font-sans font-medium"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[360px] overflow-y-auto border-y border-slate-300/70 dark:border-slate-700/60">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="sticky top-0 z-10 atlas-table-head border-b border-slate-300/70 dark:border-slate-700/60 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('symbol')}
                      className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-300"
                    >
                      <span>Instrument</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-300"
                    >
                      <span>Last</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('change24h')}
                      className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-300"
                    >
                      <span>24h</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3.5 font-semibold text-right hidden sm:table-cell whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('spreadBps')}
                      className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-300"
                    >
                      <span>Spread</span>
                      <ArrowDownUp className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3.5 font-semibold hidden md:table-cell whitespace-nowrap">24h Range</th>
                  <th className="py-2.5 pl-2 font-semibold text-right whitespace-nowrap">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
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
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-500/12 text-slate-900 dark:text-slate-50'
                          : 'hover:bg-slate-500/10 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-bold ${isSelected ? 'text-blue-700 dark:text-blue-300' : ''}`}>
                            {asset.symbol}
                          </span>
                          <span className="text-[10px] font-sans text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                            {asset.name}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {asset.category} · {asset.externalVenue ?? 'STREAM'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-semibold">
                        ${asset.price.toFixed(Math.min(4, asset.decimals))}
                      </td>
                      <td
                        className={`py-2.5 px-3.5 text-right font-semibold ${
                          asset.change24h >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {asset.change24h >= 0 ? '+' : ''}
                        {asset.change24h.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                        {asset.spreadBps.toFixed(1)} bps
                      </td>
                      <td className="py-2.5 px-3.5 hidden md:table-cell min-w-[116px]">
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-emerald-600 to-blue-400 rounded-full"
                              style={{ width: `${rangePosPct.toFixed(0)}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-slate-400 w-7 text-right">
                            {rangePosPct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 pl-2 text-right">
                        {onNavigateTab ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectAsset?.(asset);
                              onNavigateTab('MARKET_OBSERVATORY');
                            }}
                            className="px-2 py-1 rounded text-[11px] font-sans font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-500/15 transition-colors whitespace-nowrap"
                          >
                            Observatory
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">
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

      {/* Compact Desk Posture Footer Strip (Replaces 18 Screen Cards) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-3 text-slate-500 dark:text-slate-400">
          <span>
            Positions <strong className="text-slate-900 dark:text-slate-100">{openPositionsCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Approvals{' '}
            <strong className={awaitingApprovalsCount > 0 ? 'text-blue-500 dark:text-blue-300' : 'text-emerald-600 dark:text-emerald-400'}>
              {awaitingApprovalsCount}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Incidents{' '}
            <strong className={openIncidentsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
              {openIncidentsCount}
            </strong>
          </span>
        </div>

        {onNavigateTab && (
          <div className="flex flex-wrap items-center gap-2 font-sans text-[11px]">
            <button
              type="button"
              onClick={() => onNavigateTab('ARATE_ENGINE')}
              className="px-2.5 py-1 rounded-md hover:bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium inline-flex items-center gap-1 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>ARATE Engine</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('STRATEGY_LAB')}
              className="px-2.5 py-1 rounded-md hover:bg-blue-500/10 text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap"
            >
              Strategy Lab
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('EXECUTION_DESK')}
              className="px-2.5 py-1 rounded-md hover:bg-blue-500/10 text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap"
            >
              Execution Desk
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
