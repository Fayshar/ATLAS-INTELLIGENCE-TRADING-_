import React, { useState, useMemo } from 'react';
import { MarketAsset, Candle, OrderBookEntry, TradeTick } from '../types/atlas';
import { MarketTimeframe, NormalizedTickRecord } from '../domain/marketInfrastructure';
import { buildMicrostructureSuiteSnapshot } from '../domain/microstructureCharts';
import {
  CumulativeDepthAndBookWalkChart,
  FootprintOrderFlowChart,
  TickBidAskMidChart,
  VerticalDomLadder,
} from './charts/MicrostructureSuite';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { MccMarketChart } from './mcc/MccMarketChart';
import { SoiSmcWorkspacePanel } from './SoiSmcWorkspacePanel';
import { Layers, Activity, Radio, RefreshCw } from 'lucide-react';

interface MarketObservatoryProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  candles: Candle[];
  orderBook: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades: TradeTick[];
  recentTicks?: NormalizedTickRecord[];
  onQuickOrder: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
  timeframe?: MarketTimeframe;
  onTimeframeChange?: (tf: MarketTimeframe) => void;
  streamStatus?: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  ingestionRateMsgSec?: number;
  dataQualityScore?: number;
  activeFeedsCount?: number;
  totalFeedsCount?: number;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export const MarketObservatory: React.FC<MarketObservatoryProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  candles,
  orderBook,
  recentTrades,
  recentTicks = [],
  onQuickOrder,
  timeframe: controlledTimeframe,
  onTimeframeChange,
  streamStatus = 'CONNECTED',
  ingestionRateMsgSec = 28450,
  dataQualityScore = 99.98,
  activeFeedsCount = 6,
  totalFeedsCount = 6,
  subViewTrigger = null,
}) => {
  const [localTimeframe, setLocalTimeframe] = useState<MarketTimeframe>('15M');
  const timeframe = controlledTimeframe ?? localTimeframe;
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [assetSearch, setAssetSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<'symbol' | 'price' | 'change24h' | 'spreadBps'>('symbol');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedBookLevel, setSelectedBookLevel] = useState<{ side: 'BUY' | 'SELL'; price: number; size: number } | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [chartMode, setChartMode] = useState<
    'CANDLESTICKS' | 'FOOTPRINT' | 'DEPTH_WALK' | 'TICK_SPREAD' | 'STRUCTURE_SOI'
  >('CANDLESTICKS');
  const [bookViewMode, setBookViewMode] = useState<'L2_BOOK' | 'DOM_LADDER'>('L2_BOOK');

  React.useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'ORDERBOOK') {
      setBookViewMode('L2_BOOK');
    }
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        const id = key === 'TAPE' ? 'observatory-tape' : key === 'ORDERBOOK' ? 'observatory-orderbook' : null;
        if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [subViewTrigger]);
  const [isSyncingExternal, setIsSyncingExternal] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const mcc = useMccTelemetry({
    symbol: selectedAsset.symbol,
    timeframe,
    pollIntervalMs: chartMode === 'STRUCTURE_SOI' ? 4000 : 0,
  });

  const microSnapshot = useMemo(
    () =>
      buildMicrostructureSuiteSnapshot({
        asset: selectedAsset,
        candles,
        orderBook,
        recentTrades,
        recentTicks,
      }),
    [selectedAsset, candles, orderBook, recentTrades, recentTicks]
  );

  const handleSyncExternal = async () => {
    setIsSyncingExternal(true);
    setSyncMessage(null);
    try {
      const res = await authorizedFetch('/api/market/external-sync', { method: 'POST' });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setSyncMessage(data.reason || data.error || 'Sync failed (sign in as Operator/Owner)');
        return;
      }
      setSyncMessage(`Synced ${data.summary?.liveCount ?? 0} live public feeds`);
    } catch {
      setSyncMessage('External sync unreachable');
    } finally {
      setIsSyncingExternal(false);
    }
  };

  const handleTimeframeClick = (tf: MarketTimeframe) => {
    setLocalTimeframe(tf);
    if (onTimeframeChange) {
      onTimeframeChange(tf);
    }
  };

  const categories = ['ALL', 'Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'];

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    const list = assets.filter((a) => {
      const catOk = activeCategory === 'ALL' || a.category === activeCategory;
      const searchOk =
        !q ||
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.externalVenue ?? '').toLowerCase().includes(q);
      return catOk && searchOk;
    });
    return [...list].sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'symbol') return a.symbol.localeCompare(b.symbol) * dir;
      if (sortBy === 'price') return (a.price - b.price) * dir;
      if (sortBy === 'change24h') return (a.change24h - b.change24h) * dir;
      return (a.spreadBps - b.spreadBps) * dir;
    });
  }, [assets, activeCategory, assetSearch, sortBy, sortDir]);

  const toggleSort = (col: 'symbol' | 'price' | 'change24h' | 'spreadBps') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'symbol' ? 'asc' : 'desc');
    }
  };

  const chartHeight = 280;
  const chartWidth = 720;
  const paddingY = 24;
  const paddingX = 48;

  const minPrice = useMemo(() => {
    if (!candles.length) return selectedAsset.price * 0.98;
    return Math.min(...candles.map((c) => c.low));
  }, [candles, selectedAsset.price]);

  const maxPrice = useMemo(() => {
    if (!candles.length) return selectedAsset.price * 1.02;
    return Math.max(...candles.map((c) => c.high));
  }, [candles, selectedAsset.price]);

  const priceRange = maxPrice - minPrice || 1;

  const getY = (val: number) => {
    return chartHeight - paddingY - ((val - minPrice) / priceRange) * (chartHeight - paddingY * 2);
  };

  const candleWidth = useMemo(() => {
    if (!candles.length) return 8;
    const availableWidth = chartWidth - paddingX - 16;
    return Math.max(4, Math.min(14, (availableWidth / candles.length) * 0.65));
  }, [candles.length, chartWidth, paddingX]);

  const maxVolume = useMemo(() => {
    if (!candles.length) return 100;
    return Math.max(...candles.map((c) => c.volume));
  }, [candles]);

  const topAsk = orderBook.asks[0]?.price || selectedAsset.price;
  const topBid = orderBook.bids[0]?.price || selectedAsset.price;
  const spreadDollars = Math.abs(topAsk - topBid);
  const spreadBps = ((spreadDollars / (topBid || 1)) * 10000).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Category Filter Tabs & Real-Time WS Stream Telemetry */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg overflow-x-auto">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeCategory === cat
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 font-mono whitespace-nowrap flex-wrap">
          <Radio
            className={`w-3.5 h-3.5 ${
              streamStatus === 'CONNECTED'
                ? 'text-emerald-400'
                : streamStatus === 'RECONNECTING'
                ? 'text-blue-400'
                : 'text-rose-400'
            }`}
          />
          <span>
            WS Stream:{' '}
            <span
              className={`font-semibold ${
                streamStatus === 'CONNECTED'
                  ? 'text-emerald-400'
                  : streamStatus === 'RECONNECTING'
                  ? 'text-blue-400'
                  : 'text-rose-400'
              }`}
            >
              {streamStatus}
            </span>
          </span>
          <span>·</span>
          <span className="tabular-nums">
            Venues {activeFeedsCount}/{totalFeedsCount}
          </span>
          <span>·</span>
          <span className="tabular-nums">{ingestionRateMsgSec.toLocaleString()} ticks/s</span>
          <span>·</span>
          <span className="tabular-nums text-slate-200">{dataQualityScore.toFixed(2)}% Quality</span>
          <button
            type="button"
            onClick={() => void handleSyncExternal()}
            disabled={isSyncingExternal}
            className="ml-2 px-2.5 py-1.5 atlas-glass-subnode text-blue-300 rounded-md text-[11px] font-mono font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingExternal ? 'animate-spin' : ''}`} />
            <span>{isSyncingExternal ? 'Syncing...' : 'Sync Live Venues'}</span>
          </button>
          {syncMessage && <span className="text-[11px] text-emerald-400">{syncMessage}</span>}
        </div>
      </div>

      {/* Interactive Searchable Watchlist Table (replaces asset card grid) */}
      <div className="atlas-glass-panel rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-300/70 dark:border-slate-700/60 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="font-bold text-slate-200 uppercase tracking-wider">Market Watchlist</span>
            <span className="text-slate-500 tabular-nums">({filteredAssets.length} instruments)</span>
          </div>
          <input
            type="text"
            value={assetSearch}
            onChange={(e) => setAssetSearch(e.target.value)}
            placeholder="Search symbol, name, or venue..."
            aria-label="Filter observatory instruments"
            className="atlas-input px-3 py-1.5 text-xs font-mono rounded-lg w-60 max-w-full"
          />
        </div>

        <div className="overflow-x-auto max-h-[210px] overflow-y-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="border-b border-slate-300/70 dark:border-slate-700/60 text-[10px] uppercase tracking-wider text-slate-400 sticky top-0 bg-slate-900/90 backdrop-blur-sm">
              <tr>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('symbol')} className="hover:text-blue-300">
                    Instrument {sortBy === 'symbol' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('price')} className="hover:text-blue-300">
                    Last Price {sortBy === 'price' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('change24h')} className="hover:text-blue-300">
                    24h Change {sortBy === 'change24h' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('spreadBps')} className="hover:text-blue-300">
                    Spread {sortBy === 'spreadBps' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">24h Vol</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Feed</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Quick Route</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {filteredAssets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-400">
                    No instruments match &quot;{assetSearch}&quot;.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAssetSearch('');
                        setActiveCategory('ALL');
                      }}
                      className="text-blue-300 underline ml-1"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredAssets.map((asset) => {
                  const isSelected = asset.symbol === selectedAsset.symbol;
                  const isPositive = asset.change24h >= 0;
                  const isLive = asset.feedSource === 'LIVE_PUBLIC_API';
                  return (
                    <tr
                      key={asset.symbol}
                      onClick={() => onSelectAsset(asset)}
                      title={isLive ? `Live public feed: ${asset.externalVenue ?? 'External REST'}` : 'Simulated random walk'}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-slate-100">{asset.symbol}</span>
                        <span className="text-slate-500 ml-2 hidden sm:inline">{asset.name}</span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">{asset.category}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-100">
                        $
                        {asset.price.toLocaleString(undefined, {
                          minimumFractionDigits: asset.decimals,
                          maximumFractionDigits: asset.decimals,
                        })}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          isPositive ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {asset.change24h.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">{asset.spreadBps} bps</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">{asset.volume24h}</td>
                      <td className="py-2.5 px-3">
                        <span className={isLive ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                          {isLive ? 'LIVE' : 'SIM'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onQuickOrder(asset, 'BUY')}
                            className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] font-semibold"
                          >
                            Buy
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickOrder(asset, 'SELL')}
                            className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[10px] font-semibold"
                          >
                            Sell
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Main Workspace: Chart + L2 Orderbook + Trade Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left (8 cols): Interactive Candlestick Chart */}
        <div className="lg:col-span-8 p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-50">{selectedAsset.name}</h3>
                <span className="text-xs font-mono text-blue-400">{selectedAsset.symbol}</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span
                  className={`text-[11px] font-mono font-semibold ${
                    selectedAsset.feedSource === 'LIVE_PUBLIC_API'
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {selectedAsset.feedSource === 'LIVE_PUBLIC_API'
                    ? `LIVE PUBLIC (${selectedAsset.externalVenue ?? 'External'})`
                    : 'SIMULATED RANDOM WALK'}
                </span>
              </div>
              <div className="text-xs text-slate-400 font-mono mt-0.5 tabular-nums">
                24h High: ${selectedAsset.high24h.toLocaleString()} · 24h Low: $
                {selectedAsset.low24h.toLocaleString()}
              </div>
            </div>

            {/* Timeframe Selector & Quick Execution Buttons */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-lg">
                {(['1M', '5M', '15M', '1H', '1D'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => handleTimeframeClick(tf)}
                    className={`px-2 py-1 text-xs font-mono font-medium rounded-md whitespace-nowrap ${
                      timeframe === tf
                        ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onQuickOrder(selectedAsset, 'BUY')}
                  className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => onQuickOrder(selectedAsset, 'SELL')}
                  className="px-3 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Sell
                </button>
              </div>
            </div>
          </div>

          {/* Primary Chart Workspace Mode Switcher */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'CANDLESTICKS', label: 'Candlesticks' },
                  { id: 'STRUCTURE_SOI', label: 'Structure & SOI/SMC' },
                  { id: 'FOOTPRINT', label: 'Footprint & Vol Profile' },
                  { id: 'DEPTH_WALK', label: 'Depth Curve & Book Walk' },
                  { id: 'TICK_SPREAD', label: 'Bid / Ask / Mid Ticks' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setChartMode(mode.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === mode.id
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              Microprice{' '}
              <strong className="text-blue-300">
                ${microSnapshot.microprice.toFixed(selectedAsset.decimals)}
              </strong>
              {' · '}
              OFI{' '}
              <strong
                className={microSnapshot.ofiPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}
              >
                {microSnapshot.ofiPct >= 0 ? '+' : ''}
                {microSnapshot.ofiPct}%
              </strong>
            </div>
          </div>

          {chartMode === 'CANDLESTICKS' && (
            <>
              {/* Candle Hover Inspector Strip */}
              <div className="h-5 text-xs font-mono text-slate-400 flex items-center gap-4 tabular-nums overflow-x-auto">
                {hoveredCandle ? (
                  <>
                    <span>
                      Time: <span className="text-slate-200">{hoveredCandle.time}</span>
                    </span>
                    <span>
                      O: <span className="text-slate-200">${hoveredCandle.open}</span>
                    </span>
                    <span>
                      H: <span className="text-slate-200">${hoveredCandle.high}</span>
                    </span>
                    <span>
                      L: <span className="text-slate-200">${hoveredCandle.low}</span>
                    </span>
                    <span>
                      C:{' '}
                      <span
                        className={
                          hoveredCandle.close >= hoveredCandle.open
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }
                      >
                        ${hoveredCandle.close}
                      </span>
                    </span>
                    <span>
                      Vol: <span className="text-slate-200">{hoveredCandle.volume}</span>
                    </span>
                  </>
                ) : (
                  <span>
                    Showing {timeframe} OHLCV bars from Historical Store · Hover any candle to inspect OHLCV
                  </span>
                )}
              </div>

              {/* SVG Candlestick Canvas */}
              <div className="relative overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60 pt-3">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="w-full h-[280px] overflow-visible select-none"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
                    const y = paddingY + pct * (chartHeight - paddingY * 2);
                    const priceLabel = (maxPrice - pct * priceRange).toFixed(selectedAsset.decimals);
                    return (
                      <g key={idx}>
                        <line
                          x1={0}
                          y1={y}
                          x2={chartWidth - paddingX}
                          y2={y}
                          stroke="rgba(51, 65, 85, 0.3)"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={chartWidth - paddingX + 8}
                          y={y + 4}
                          fill="#64748b"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          ${priceLabel}
                        </text>
                      </g>
                    );
                  })}

                  {candles.map((c, i) => {
                    const x = paddingX / 2 + (i * (chartWidth - paddingX - 16)) / candles.length;
                    const volHeight = (c.volume / (maxVolume || 1)) * 40;
                    const isBull = c.close >= c.open;
                    return (
                      <rect
                        key={`vol-${i}`}
                        x={x - candleWidth / 2}
                        y={chartHeight - volHeight - 4}
                        width={candleWidth}
                        height={volHeight}
                        fill={isBull ? 'rgba(16, 185, 129, 0.2)' : 'rgba(244, 63, 94, 0.2)'}
                      />
                    );
                  })}

                  {candles.map((c, i) => {
                    const x = paddingX / 2 + (i * (chartWidth - paddingX - 16)) / candles.length;
                    const yOpen = getY(c.open);
                    const yClose = getY(c.close);
                    const yHigh = getY(c.high);
                    const yLow = getY(c.low);
                    const isBull = c.close >= c.open;
                    const bodyY = Math.min(yOpen, yClose);
                    const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));

                    return (
                      <g
                        key={`candle-${i}`}
                        onMouseEnter={() => setHoveredCandle(c)}
                        onMouseLeave={() => setHoveredCandle(null)}
                        className="cursor-crosshair"
                      >
                        <line
                          x1={x}
                          y1={yHigh}
                          x2={x}
                          y2={yLow}
                          stroke={isBull ? '#10b981' : '#f43f5e'}
                          strokeWidth={1.2}
                        />
                        <rect
                          x={x - candleWidth / 2}
                          y={bodyY}
                          width={candleWidth}
                          height={bodyHeight}
                          fill={isBull ? '#10b981' : '#f43f5e'}
                          rx={0.5}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </>
          )}

          {chartMode === 'FOOTPRINT' && <FootprintOrderFlowChart snapshot={microSnapshot} />}
          {chartMode === 'DEPTH_WALK' && (
            <CumulativeDepthAndBookWalkChart snapshot={microSnapshot} orderBook={orderBook} />
          )}
          {chartMode === 'TICK_SPREAD' && <TickBidAskMidChart snapshot={microSnapshot} />}
          {chartMode === 'STRUCTURE_SOI' && (
            <div className="space-y-4">
              <MccMarketChart
                symbol={selectedAsset.symbol}
                timeframe={timeframe}
                feedSource={mcc.projection?.marketIntelligence?.feedSource ?? selectedAsset.feedSource ?? 'SIMULATED'}
                freshness={mcc.projection?.marketIntelligence?.freshness ?? 'LIVE'}
                asOfIso={mcc.projection?.generatedAtUtc ?? new Date().toISOString()}
                candles={mcc.projection?.marketIntelligence?.candles ?? candles}
                overlays={mcc.projection?.marketIntelligence?.overlays ?? []}
                lastPrice={selectedAsset.price}
                decimals={selectedAsset.decimals}
                openPositions={mcc.projection?.strategyIntelligence?.openPositions ?? []}
              />
              <SoiSmcWorkspacePanel symbol={selectedAsset.symbol} timeframe={timeframe} />
            </div>
          )}
        </div>

        {/* Right (4 cols): L2 Orderbook Depth & Recent Trades */}
        <div className="lg:col-span-4 space-y-4">
          <div id="observatory-orderbook" className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-400" />
                <span className="text-xs font-bold font-mono text-slate-200">L2 Orderbook Depth</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBookViewMode('L2_BOOK')}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded-md whitespace-nowrap ${
                      bookViewMode === 'L2_BOOK'
                        ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    L2 Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookViewMode('DOM_LADDER')}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded-md whitespace-nowrap ${
                      bookViewMode === 'DOM_LADDER'
                        ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    DOM Ladder
                  </button>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Spread: <span className="text-blue-400 font-semibold">{spreadBps} bps</span>
                </span>
              </div>
            </div>

            {bookViewMode === 'DOM_LADDER' ? (
              <VerticalDomLadder
                snapshot={microSnapshot}
                onQuickOrderSide={(side) => onQuickOrder(selectedAsset, side)}
              />
            ) : (
              <div className="space-y-1 text-xs font-mono">
                {selectedBookLevel && (
                  <div className="flex items-center justify-between text-[10px] px-2 py-1 border-b border-slate-300/70 dark:border-slate-700/60 text-blue-300">
                    <span>
                      Selected {selectedBookLevel.side}: ${selectedBookLevel.price.toFixed(selectedAsset.decimals)} ({selectedBookLevel.size.toFixed(3)})
                    </span>
                    <button
                      type="button"
                      onClick={() => onQuickOrder(selectedAsset, selectedBookLevel.side)}
                      className="underline font-semibold hover:text-blue-200"
                    >
                      Stage {selectedBookLevel.side}
                    </button>
                  </div>
                )}
                <div className="space-y-0.5">
                  {orderBook.asks
                    .slice(-5)
                    .reverse()
                    .map((ask, idx) => {
                      const barWidth = Math.min(100, (ask.size / 3) * 100);
                      return (
                        <button
                          key={`ask-${idx}`}
                          type="button"
                          onClick={() => setSelectedBookLevel({ side: 'SELL', price: ask.price, size: ask.size })}
                          className="relative w-full text-left flex items-center justify-between px-2 py-0.5 rounded text-rose-400 hover:bg-blue-500/8 cursor-pointer"
                        >
                          <div
                            className="absolute right-0 top-0 bottom-0 bg-rose-950/40 rounded-r"
                            style={{ width: `${barWidth}%` }}
                          />
                          <span className="relative z-10 tabular-nums">
                            ${ask.price.toFixed(selectedAsset.decimals)}
                          </span>
                          <span className="relative z-10 tabular-nums text-slate-300">
                            {ask.size.toFixed(3)}
                          </span>
                          <span className="relative z-10 tabular-nums text-slate-500 text-[11px]">
                            {ask.total.toFixed(2)}
                          </span>
                        </button>
                      );
                    })}
                </div>

                <div className="py-1.5 px-2 my-1 border-y border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between text-slate-300 font-bold text-[11px] tabular-nums">
                  <span className="text-slate-400">Mid Price</span>
                  <span className="text-slate-100">
                    ${selectedAsset.price.toFixed(selectedAsset.decimals)}
                  </span>
                  <span className="text-slate-500 font-normal">
                    ±${spreadDollars.toFixed(selectedAsset.decimals)}
                  </span>
                </div>

                <div className="space-y-0.5">
                  {orderBook.bids.slice(0, 5).map((bid, idx) => {
                    const barWidth = Math.min(100, (bid.size / 3) * 100);
                    return (
                      <button
                        key={`bid-${idx}`}
                        type="button"
                        onClick={() => setSelectedBookLevel({ side: 'BUY', price: bid.price, size: bid.size })}
                        className="relative w-full text-left flex items-center justify-between px-2 py-0.5 rounded text-emerald-400 hover:bg-blue-500/8 cursor-pointer"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-emerald-950/40 rounded-r"
                          style={{ width: `${barWidth}%` }}
                        />
                        <span className="relative z-10 tabular-nums">
                          ${bid.price.toFixed(selectedAsset.decimals)}
                        </span>
                        <span className="relative z-10 tabular-nums text-slate-300">
                          {bid.size.toFixed(3)}
                        </span>
                        <span className="relative z-10 tabular-nums text-slate-500 text-[11px]">
                          {bid.total.toFixed(2)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div id="observatory-tape" className="p-4 atlas-glass-panel rounded-xl space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                <span className="text-xs font-bold font-mono text-slate-200">Live Matched Tape</span>
              </div>
              <span className="text-[10px] text-slate-500 font-mono">Click row to stage side</span>
            </div>

            <div className="space-y-1 text-xs font-mono max-h-[140px] overflow-y-auto">
              {recentTrades.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedBookLevel({ side: t.side, price: t.price, size: t.size })}
                  className="w-full text-left flex items-center justify-between px-1.5 py-0.5 hover:bg-blue-500/8 rounded cursor-pointer"
                >
                  <span className="text-slate-500 text-[10px] tabular-nums">{t.time}</span>
                  <span
                    className={`tabular-nums font-semibold ${
                      t.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    ${t.price.toFixed(selectedAsset.decimals)}
                  </span>
                  <span className="text-slate-300 tabular-nums">{t.size.toFixed(3)}</span>
                  <span
                    className={`text-[10px] font-bold ${
                      t.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  >
                    {t.side}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
