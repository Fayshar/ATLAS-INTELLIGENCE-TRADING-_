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
}) => {
  const [localTimeframe, setLocalTimeframe] = useState<MarketTimeframe>('15M');
  const timeframe = controlledTimeframe ?? localTimeframe;
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [chartMode, setChartMode] = useState<
    'CANDLESTICKS' | 'FOOTPRINT' | 'DEPTH_WALK' | 'TICK_SPREAD' | 'STRUCTURE_SOI'
  >('CANDLESTICKS');
  const [bookViewMode, setBookViewMode] = useState<'L2_BOOK' | 'DOM_LADDER'>('L2_BOOK');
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
    if (activeCategory === 'ALL') return assets;
    return assets.filter((a) => a.category === activeCategory);
  }, [assets, activeCategory]);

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
        <div className="flex items-center gap-1 p-1 bg-slate-900/80 border border-slate-800 rounded-lg overflow-x-auto">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeCategory === cat
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 font-mono whitespace-nowrap">
          <Radio
            className={`w-3.5 h-3.5 ${
              streamStatus === 'CONNECTED'
                ? 'text-emerald-400'
                : streamStatus === 'RECONNECTING'
                ? 'text-amber-400'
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
                  ? 'text-amber-400'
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
            className="ml-2 px-2.5 py-1 bg-slate-900 border border-slate-700 hover:border-cyan-500 text-cyan-300 rounded text-[11px] font-mono font-semibold flex items-center gap-1 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingExternal ? 'animate-spin' : ''}`} />
            <span>{isSyncingExternal ? 'Syncing...' : 'Sync Live Venues'}</span>
          </button>
          {syncMessage && <span className="text-[11px] text-emerald-400">{syncMessage}</span>}
        </div>
      </div>

      {/* Asset Ticker Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {filteredAssets.map((asset) => {
          const isSelected = asset.symbol === selectedAsset.symbol;
          const isPositive = asset.change24h >= 0;
          const isLive = asset.feedSource === 'LIVE_PUBLIC_API';
          return (
            <button
              key={asset.symbol}
              type="button"
              onClick={() => onSelectAsset(asset)}
              title={isLive ? `Live public feed: ${asset.externalVenue ?? 'External REST'}` : 'Simulated random walk'}
              className={`p-3 text-left rounded-lg border transition-all ${
                isSelected
                  ? 'bg-cyan-950/40 border-cyan-500/80 shadow-sm ring-1 ring-cyan-500/30'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between mb-1 gap-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-bold font-mono text-slate-200 truncate">{asset.symbol}</span>
                  <span
                    className={`px-1 py-0.5 text-[9px] font-mono font-semibold rounded border ${
                      isLive
                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    {isLive ? 'LIVE' : 'SIM'}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-mono tabular-nums font-medium ${
                    isPositive ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isPositive ? '+' : ''}
                  {asset.change24h.toFixed(2)}%
                </span>
              </div>
              <div className="text-base font-bold font-mono text-slate-100 tabular-nums">
                $
                {asset.price.toLocaleString(undefined, {
                  minimumFractionDigits: asset.decimals,
                  maximumFractionDigits: asset.decimals,
                })}
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1 font-mono tabular-nums">
                <span>Vol {asset.volume24h}</span>
                <span>{asset.spreadBps} bps</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Workspace: Chart + L2 Orderbook + Trade Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left (8 cols): Interactive Candlestick Chart */}
        <div className="lg:col-span-8 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-100">{selectedAsset.name}</h3>
                <span className="text-xs font-mono text-cyan-400">{selectedAsset.symbol}</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                    selectedAsset.feedSource === 'LIVE_PUBLIC_API'
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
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
              <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded border border-slate-800">
                {(['1M', '5M', '15M', '1H', '1D'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => handleTimeframeClick(tf)}
                    className={`px-2 py-0.5 text-xs font-mono font-medium rounded whitespace-nowrap ${
                      timeframe === tf
                        ? 'bg-slate-800 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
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
                  className="px-2.5 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap"
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => onQuickOrder(selectedAsset, 'SELL')}
                  className="px-2.5 py-1 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded transition-colors whitespace-nowrap"
                >
                  Sell
                </button>
              </div>
            </div>
          </div>

          {/* Primary Chart Workspace Mode Switcher */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md overflow-x-auto">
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
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    chartMode === mode.id
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              Microprice{' '}
              <strong className="text-cyan-300">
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
              <div className="relative overflow-x-auto bg-slate-950/70 rounded border border-slate-800/80 p-2">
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
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-xs font-bold font-mono text-slate-200">L2 Orderbook Depth</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setBookViewMode('L2_BOOK')}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded whitespace-nowrap ${
                      bookViewMode === 'L2_BOOK'
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    L2 Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookViewMode('DOM_LADDER')}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded whitespace-nowrap ${
                      bookViewMode === 'DOM_LADDER'
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    DOM Ladder
                  </button>
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Spread: <span className="text-cyan-400 font-semibold">{spreadBps} bps</span>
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
                <div className="space-y-0.5">
                  {orderBook.asks
                    .slice(-5)
                    .reverse()
                    .map((ask, idx) => {
                      const barWidth = Math.min(100, (ask.size / 3) * 100);
                      return (
                        <div
                          key={`ask-${idx}`}
                          className="relative flex items-center justify-between px-2 py-0.5 rounded text-rose-400 hover:bg-slate-800/60"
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
                        </div>
                      );
                    })}
                </div>

                <div className="py-1 px-2 my-1 bg-slate-950 border-y border-slate-800 flex items-center justify-between text-slate-300 font-bold text-[11px] tabular-nums">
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
                      <div
                        key={`bid-${idx}`}
                        className="relative flex items-center justify-between px-2 py-0.5 rounded text-emerald-400 hover:bg-slate-800/60"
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
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-indigo-400" />
                <span className="text-xs font-bold font-mono text-slate-200">Live Matched Tape</span>
              </div>
              <span className="text-[10px] text-slate-500 font-mono">L1 Stream</span>
            </div>

            <div className="space-y-1 text-xs font-mono max-h-[140px] overflow-y-auto">
              {recentTrades.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between px-1.5 py-0.5 hover:bg-slate-800/40 rounded"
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
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
