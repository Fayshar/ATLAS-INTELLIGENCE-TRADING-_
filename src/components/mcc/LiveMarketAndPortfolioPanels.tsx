import React, { useEffect, useMemo, useState } from 'react';
import type { Candle, DeskTab, HourlyPnLPoint, MarketAsset } from '../../types/atlas';
import type { PaperPosition, PaperRiskLimits, PortfolioRiskSnapshot } from '../../domain/paperTradingEngine';
import type { CeiCapitalBucket } from '../../domain/atlasCeiIntelligence';
import { formatInstrumentQuote, formatSignedPct, formatSignedUsd, formatUsd } from '../../lib/formatters';
import { ArrowRight, ArrowUpRight, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AtlasCandleChart } from '../charts/AtlasCandleChart';
import { SegmentedMeterBar } from './SegmentedMeterBar';

export interface LiveMarketAndPortfolioPanelsProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  candles: Candle[];
  candleSourceMeta?: {
    source: 'LIVE' | 'HIST' | 'SYNTH';
    provenance: 'VENUE_OHLCV' | 'HISTORICAL_DATASET' | 'REBASED_SYNTHETIC' | 'SYNTHETIC_WARMUP';
    isSyntheticOhlcv: boolean;
    orderBookSource: 'LIVE_ORDER_BOOK' | 'SYNTHETIC_BOOK';
    effectiveSpreadBps: number | null;
    spreadSource: 'LIVE_ORDER_BOOK' | 'STATIC_FALLBACK';
  } | null;
  hourlyPnLSeries: HourlyPnLPoint[];
  consolidatedEquityUsd: number;
  netPnlUsd: number;
  initialCapitalUsd: number;
  paperPositions: PaperPosition[];
  portfolioSnapshot?: PortfolioRiskSnapshot;
  riskLimits?: PaperRiskLimits;
  kellyFractionApplied?: number | null;
  maxCostRatioCr?: number;
  capitalBuckets?: CeiCapitalBucket[];
  serverKsTripped: boolean;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

type MarketFilter = 'ALL' | 'Forex' | 'Prediction' | 'Commodities' | 'Crypto' | 'Equities';
type PerfFilter = 'Total' | 'Long' | 'Short';
type MarketTimeframe = '15M' | '30M' | '1H' | '4H' | '1D';

const MARKET_TIMEFRAMES: Array<{ id: MarketTimeframe; groupSize: number }> = [
  { id: '15M', groupSize: 1 },
  { id: '30M', groupSize: 2 },
  { id: '1H', groupSize: 4 },
  { id: '4H', groupSize: 8 },
  { id: '1D', groupSize: 16 },
];

const MIN_RESAMPLED_BARS = 4;

function canResampleTo(sourceLength: number, groupSize: number): boolean {
  if (groupSize <= 1) return sourceLength > 0;
  return Math.ceil(sourceLength / groupSize) >= MIN_RESAMPLED_BARS;
}

function resampleCandles(source: Candle[], groupSize: number): Candle[] {
  if (groupSize <= 1 || !canResampleTo(source.length, groupSize)) return source;
  const out: Candle[] = [];
  for (let i = 0; i < source.length; i += groupSize) {
    const chunk = source.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    const first = chunk[0];
    const last = chunk[chunk.length - 1];
    let high = first.high;
    let low = first.low;
    let volume = 0;
    for (const bar of chunk) {
      if (bar.high > high) high = bar.high;
      if (bar.low < low) low = bar.low;
      volume += bar.volume;
    }
    out.push({
      time: last.time,
      open: first.open,
      high,
      low,
      close: last.close,
      volume,
    });
  }
  return out;
}

const MARKET_FILTER_LABELS: Array<{ id: MarketFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'Forex', label: 'Forex' },
  { id: 'Equities', label: 'Stocks' },
  { id: 'Commodities', label: 'Commodities' },
  { id: 'Crypto', label: 'Crypto' },
  { id: 'Prediction', label: 'Macro' },
];

const BUCKET_COLORS = ['#4f8571', '#4f92a3', '#5b7fb8', '#b8914a', '#64748b'];

export const LiveMarketAndPortfolioPanels: React.FC<LiveMarketAndPortfolioPanelsProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  candles,
  candleSourceMeta = null,
  hourlyPnLSeries,
  consolidatedEquityUsd,
  netPnlUsd,
  initialCapitalUsd,
  paperPositions,
  portfolioSnapshot,
  riskLimits,
  kellyFractionApplied,
  maxCostRatioCr = 0.1,
  capitalBuckets,
  serverKsTripped,
  onNavigateTab,
}) => {
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15M');
  const [perfFilter, setPerfFilter] = useState<PerfFilter>('Total');
  const [activeBucketId, setActiveBucketId] = useState<string | null>(null);

  const filteredAssets = useMemo(() => {
    if (marketFilter === 'ALL') return assets;
    return assets.filter((a) => a.category === marketFilter);
  }, [assets, marketFilter]);

  const activeCategoryLabel =
    MARKET_FILTER_LABELS.find((c) => c.id === marketFilter)?.label ?? marketFilter;

  const activeTimeframeMeta =
    MARKET_TIMEFRAMES.find((t) => t.id === timeframe) ?? MARKET_TIMEFRAMES[0];

  const effectiveTimeframe: MarketTimeframe = canResampleTo(
    candles.length,
    activeTimeframeMeta.groupSize
  )
    ? activeTimeframeMeta.id
    : '15M';

  useEffect(() => {
    if (
      marketFilter !== 'ALL' &&
      filteredAssets.length > 0 &&
      !filteredAssets.some((a) => a.symbol === selectedAsset.symbol)
    ) {
      setMarketFilter('ALL');
    }
  }, [marketFilter, filteredAssets, selectedAsset.symbol]);

  const displayedCandles = useMemo(() => {
    const groupSize =
      MARKET_TIMEFRAMES.find((t) => t.id === effectiveTimeframe)?.groupSize ?? 1;
    return resampleCandles(candles, groupSize);
  }, [candles, effectiveTimeframe]);

  const handleSelectCategory = (cat: MarketFilter) => {
    setMarketFilter(cat);
    if (cat === 'ALL') return;
    const match = assets.find((a) => a.category === cat);
    if (match && match.symbol !== selectedAsset.symbol) {
      onSelectAsset(match);
    }
  };

  const dec = Math.min(4, Math.max(0, selectedAsset.decimals ?? 2));
  const priceFmt = (v: number) =>
    Number.isFinite(v)
      ? v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })
      : '—';
  const safeChange24h = Number.isFinite(selectedAsset.change24h) ? selectedAsset.change24h : 0;
  const effectiveSpread =
    candleSourceMeta?.effectiveSpreadBps !== null &&
    candleSourceMeta?.effectiveSpreadBps !== undefined &&
    Number.isFinite(candleSourceMeta.effectiveSpreadBps)
      ? candleSourceMeta.effectiveSpreadBps
      : selectedAsset.spreadBps;
  const spreadLabel = Number.isFinite(effectiveSpread)
    ? `${effectiveSpread.toFixed(1)} bps${candleSourceMeta?.spreadSource === 'LIVE_ORDER_BOOK' ? ' L2' : ''}`
    : '—';
  const provenanceBadge = useMemo(() => {
    if (!candleSourceMeta) return null;
    if (candleSourceMeta.provenance === 'VENUE_OHLCV') {
      return {
        label: 'Live',
        title: 'Real venue OHLCV candles',
        className: 'bg-[#e8f2ee] text-[#3f6b5b] border-[#c8ded6] dark:bg-[#22352f] dark:text-[#9ec2b3] dark:border-[#324d44]',
      };
    }
    if (candleSourceMeta.provenance === 'HISTORICAL_DATASET') {
      return {
        label: 'Hist',
        title: 'Persisted real historical dataset candles',
        className: 'bg-[#e8f2ee] text-[#3f6b5b] border-[#c8ded6] dark:bg-[#22352f] dark:text-[#9ec2b3] dark:border-[#324d44]',
      };
    }
    if (candleSourceMeta.provenance === 'REBASED_SYNTHETIC') {
      return {
        label: 'Rebased',
        title: 'Warmup bars rebased to live spot price (not venue OHLCV)',
        className: 'bg-[#e8f2f7] text-[#3b6a82] border-[#c6dce7] dark:bg-[#1f303a] dark:text-[#9bc0d3] dark:border-[#2f4957]',
      };
    }
    return {
      label: 'Warmup',
      title: 'Synthetic warmup candles — awaiting live venue bars',
      className: 'bg-[var(--bg-shell)] text-[var(--text-muted)] border-[var(--border-subtle)]',
    };
  }, [candleSourceMeta]);

  // Portfolio Performance calculation by side
  const filteredPerf = useMemo(() => {
    const baseInitial = Math.max(1, initialCapitalUsd || 10_000_000);
    if (perfFilter === 'Total') {
      const returnPct = (netPnlUsd / baseInitial) * 100;
      return {
        label: 'Paper Equity',
        equityUsd: consolidatedEquityUsd,
        pnlUsd: netPnlUsd,
        returnPct,
      };
    }
    const sidePositions = paperPositions.filter((p) =>
      perfFilter === 'Long' ? p.quantity > 0 : p.quantity < 0
    );
    const sideNotional = sidePositions.reduce((s, p) => s + Math.abs(p.marketValueUsd), 0);
    const sidePnl = sidePositions.reduce((s, p) => s + p.unrealizedPnlUsd, 0);
    const returnPct = sideNotional > 0 ? (sidePnl / sideNotional) * 100 : 0;
    return {
      label: `${perfFilter} Book Notional`,
      equityUsd: sideNotional,
      pnlUsd: sidePnl,
      returnPct,
    };
  }, [perfFilter, initialCapitalUsd, netPnlUsd, consolidatedEquityUsd, paperPositions]);

  // SVG area path with zero baseline, endpoint marker, and min/max scale
  const equityCurve = useMemo(() => {
    const pts = hourlyPnLSeries.length > 1
      ? hourlyPnLSeries.map((h) => h.cumulativePnL)
      : [0, netPnlUsd];
    const minV = Math.min(...pts, 0);
    const maxV = Math.max(...pts, 1);
    const span = Math.max(1, maxV - minV);
    const w = 260;
    const h = 72;
    const mapY = (v: number) => h - 8 - ((v - minV) / span) * (h - 16);
    const coords = pts.map((val, idx) => {
      const x = pts.length === 1 ? w : (idx / (pts.length - 1)) * w;
      const y = mapY(val);
      return { x, y };
    });
    const pathPts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    const linePath = `M ${pathPts.join(' L ')}`;
    const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;
    const zeroY = mapY(0);
    const lastPt = coords[coords.length - 1] ?? { x: w, y: zeroY };
    return { linePath, areaPath, zeroY, lastPt, minV, maxV, isPositive: (pts[pts.length - 1] ?? 0) >= 0 };
  }, [hourlyPnLSeries, netPnlUsd]);

  // Interactive Account Allocation Donut slices
  const allocationSlices = useMemo(() => {
    const source =
      Array.isArray(capitalBuckets) && capitalBuckets.length > 0
        ? capitalBuckets.map((b) => ({
            id: b.bucketId,
            label: b.label
              .replace('Protected Capital Reserve', 'Protected Reserve')
              .replace('Operating Liquidity & Settlement Buffer', 'Operating Liquidity')
              .replace('Active Trading Capital (Paper/Shadow)', 'Active Paper-Shadow')
              .replace('Research & Experimentation Allocation', 'Research')
              .replace('Contingency Reserve', 'Contingency'),
            pct: b.targetSharePct,
          }))
        : [
            { id: 'PROTECTED', label: 'Protected Reserve', pct: 30 },
            { id: 'LIQUIDITY', label: 'Operating Liquidity', pct: 15 },
            { id: 'ACTIVE', label: 'Active Paper-Shadow', pct: 45 },
            { id: 'RESEARCH', label: 'Research', pct: 5 },
            { id: 'CONTINGENCY', label: 'Contingency', pct: 5 },
          ];
    const radius = 33;
    const circumference = 2 * Math.PI * radius;
    let cumulativePct = 0;
    return source.map((s, idx) => {
      const len = (s.pct / 100) * circumference;
      const offset = -((cumulativePct / 100) * circumference);
      cumulativePct += s.pct;
      return {
        ...s,
        amountUsd: Math.max(0, consolidatedEquityUsd) * (s.pct / 100),
        color: BUCKET_COLORS[idx % BUCKET_COLORS.length],
        strokeDasharray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        strokeDashoffset: offset.toFixed(2),
        radius,
      };
    });
  }, [capitalBuckets, consolidatedEquityUsd]);

  const activeSlice = allocationSlices.find((s) => s.id === activeBucketId) ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Middle Column: Live Market Overview + Portfolio Performance */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* Live Market Overview Candlestick Card */}
        <section
          aria-label="Live Market Overview"
          className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3 flex-1 flex flex-col justify-between"
        >
          <div className="space-y-2.5">
            {/* Title, Symbol Selector & Observatory Link */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em] whitespace-nowrap">
                    Live Market Overview
                  </h2>
                  {provenanceBadge && (
                    <span
                      title={provenanceBadge.title}
                      className={`inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-medium whitespace-nowrap shrink-0 ${provenanceBadge.className}`}
                    >
                      {provenanceBadge.label}
                    </span>
                  )}
                  <span className="text-[11px] text-[var(--text-muted)] truncate hidden sm:inline">
                    {selectedAsset.name}
                  </span>
                </div>

                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('MARKET_OBSERVATORY')}
                    title="Open full Market Observatory chart"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Observatory</span>
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </button>
                )}
              </div>

              <select
                aria-label="Chart symbol selector"
                value={filteredAssets.some((a) => a.symbol === selectedAsset.symbol) ? selectedAsset.symbol : ''}
                disabled={filteredAssets.length === 0}
                onChange={(e) => {
                  const found = assets.find((a) => a.symbol === e.target.value);
                  if (found) onSelectAsset(found);
                }}
                className="w-full min-w-0 px-2.5 py-1.5 rounded-md atlas-input text-[11px] font-mono font-semibold disabled:opacity-60"
              >
                {filteredAssets.length === 0 ? (
                  <option value="">No {activeCategoryLabel} assets</option>
                ) : (
                  filteredAssets.map((a) => (
                    <option key={a.symbol} value={a.symbol}>
                      {a.symbol} ({formatInstrumentQuote(a)})
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Compact Live Quote Strip */}
            <div className="space-y-1 py-2 border-y border-[var(--border-subtle)] font-mono tabular-nums">
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <div className="flex items-baseline gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {formatInstrumentQuote(selectedAsset)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      safeChange24h >= 0
                        ? 'text-[var(--status-green)]'
                        : 'text-[var(--status-red)]'
                    }`}
                  >
                    {formatSignedPct(safeChange24h)}
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)]">
                  Vol <strong className="text-[var(--text-secondary)] font-medium">{selectedAsset.volume24h || '—'}</strong>
                </span>
              </div>

              <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                <span>
                  H <strong className="text-[var(--text-secondary)] font-medium">{priceFmt(selectedAsset.high24h)}</strong>
                </span>
                <span>
                  L <strong className="text-[var(--text-secondary)] font-medium">{priceFmt(selectedAsset.low24h)}</strong>
                </span>
                <span>
                  Spread <strong className="text-[var(--text-secondary)] font-medium">{spreadLabel}</strong>
                </span>
              </div>
            </div>

            {/* Category Filter & Timeframe Toolbar */}
            <div className="flex flex-col gap-1.5">
              <div
                role="tablist"
                aria-label="Filter instruments by market category"
                className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] overflow-x-auto font-mono text-[10px]"
              >
                {MARKET_FILTER_LABELS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={marketFilter === cat.id}
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors border cursor-pointer ${
                      marketFilter === cat.id
                        ? 'border-sky-500/40 bg-sky-50/85 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200 font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-transparent'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  Interval ({displayedCandles.length} bars)
                </span>
                <div
                  role="tablist"
                  aria-label="Chart timeframe"
                  className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[10px]"
                >
                  {MARKET_TIMEFRAMES.map((tf) => {
                    const available = canResampleTo(candles.length, tf.groupSize);
                    const selected = effectiveTimeframe === tf.id;
                    return (
                      <button
                        key={tf.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        disabled={!available}
                        title={
                          available
                            ? `View ${tf.id} resampled candles`
                            : `Requires at least ${tf.groupSize * (MIN_RESAMPLED_BARS - 1) + 1} source bars`
                        }
                        onClick={() => setTimeframe(tf.id)}
                        className={`px-2 py-0.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors border ${
                          selected
                            ? 'border-slate-400/50 dark:border-slate-500/55 bg-[var(--bg-panel)] text-[var(--text-primary)] font-semibold cursor-pointer'
                            : available
                            ? 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent cursor-pointer'
                            : 'text-[var(--text-muted)]/40 border-transparent cursor-not-allowed'
                        }`}
                      >
                        {tf.id}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="flex-1 min-h-[248px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)]/60 flex flex-col items-center justify-center gap-2.5 p-6 text-center">
              <p className="text-xs text-[var(--text-secondary)]">
                No {activeCategoryLabel} instruments are currently loaded in the feed.
              </p>
              <button
                type="button"
                onClick={() => setMarketFilter('ALL')}
                className="px-3 py-1.5 rounded-md border border-sky-500/40 bg-sky-50/85 dark:bg-sky-950/35 text-sky-900 dark:text-sky-200 text-[11px] font-medium hover:bg-sky-100/80 dark:hover:bg-sky-900/40 transition-colors cursor-pointer"
              >
                Show All Markets
              </button>
            </div>
          ) : (
            <AtlasCandleChart
              symbol={selectedAsset.symbol}
              timeframe={effectiveTimeframe}
              candles={displayedCandles}
              decimals={dec}
              lastPrice={selectedAsset.price}
              variant="compact"
              height={248}
            />
          )}
        </section>

        {/* Portfolio Performance Card with Zero Baseline & Endpoint Marker */}
        <section
          aria-label="Portfolio Performance"
          className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
              Portfolio Performance
            </h2>
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[10px]">
              {(['Total', 'Long', 'Short'] as PerfFilter[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPerfFilter(mode)}
                  className={`px-2 py-0.5 rounded-md font-medium whitespace-nowrap transition-colors border ${
                    perfFilter === mode
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-transparent'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3 items-center">
            <div className="col-span-5 space-y-1 tabular-nums">
              <div
                className={`font-mono text-[22px] font-semibold leading-tight tracking-[-0.02em] ${
                  filteredPerf.returnPct >= 0
                    ? 'text-[var(--status-green)]'
                    : 'text-[var(--status-red)]'
                }`}
              >
                {formatSignedPct(filteredPerf.returnPct)}
              </div>
              <div className="text-[10px] font-mono uppercase tracking-[0.04em] text-[var(--text-muted)]">
                {filteredPerf.label}
              </div>
              <div className="text-[13px] font-semibold font-mono text-[var(--text-primary)]">
                {formatUsd(filteredPerf.equityUsd, 0)}
              </div>
            </div>

            <div className="col-span-7 flex flex-col items-end gap-1">
              <svg viewBox="0 0 260 72" className="w-full h-[72px] overflow-visible" aria-label="Hourly P&L equity curve">
                <defs>
                  <linearGradient id="atlasEquityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={equityCurve.isPositive ? '#4f8571' : '#c47c82'}
                      stopOpacity="0.24"
                    />
                    <stop
                      offset="100%"
                      stopColor={equityCurve.isPositive ? '#4f8571' : '#c47c82'}
                      stopOpacity="0.01"
                    />
                  </linearGradient>
                </defs>
                <line
                  x1="0"
                  y1={equityCurve.zeroY}
                  x2="260"
                  y2={equityCurve.zeroY}
                  stroke="rgba(148,163,184,0.35)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <path d={equityCurve.areaPath} fill="url(#atlasEquityFill)" />
                <path
                  d={equityCurve.linePath}
                  fill="none"
                  stroke={equityCurve.isPositive ? '#5d9983' : '#c47c82'}
                  strokeWidth="1.8"
                  strokeDasharray="4 2"
                  strokeLinejoin="round"
                />
                <circle
                  cx={equityCurve.lastPt.x}
                  cy={equityCurve.lastPt.y}
                  r="2.8"
                  fill={equityCurve.isPositive ? '#5d9983' : '#c47c82'}
                />
              </svg>
              <div className="w-full flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                <span>Range {formatSignedUsd(equityCurve.minV, 0)} .. {formatSignedUsd(equityCurve.maxV, 0)}</span>
                <strong
                  className={
                    filteredPerf.pnlUsd >= 0
                      ? 'text-[var(--status-green)]'
                      : 'text-[var(--status-red)]'
                  }
                >
                  {formatSignedUsd(filteredPerf.pnlUsd, 0)}
                </strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Far-Right Column: Risk Guardian + Interactive Account Allocation Donut */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        {/* Risk Guardian — Independent Authority */}
        <section
          aria-label="Risk Guardian Independent Authority"
          className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3.5">
            <div className="flex items-start gap-3 pb-3 border-b border-[var(--border-subtle)]">
              <div className="w-8 h-8 rounded-lg border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                  Risk Guardian
                </h2>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Independent Authority · Live Headroom
                </div>
              </div>
            </div>

            {(() => {
              const varPct = Math.max(0, Math.min(100, portfolioSnapshot?.varUtilizationPct ?? 0));
              const levPct = Math.max(0, Math.min(100, portfolioSnapshot?.leverageUtilizationPct ?? 0));
              const dailyLossLimit = Math.max(1, riskLimits?.dailyLossLimitUsd ?? 60000);
              const dailyLossUsed = Math.max(0, -(portfolioSnapshot?.dailyPnlUsd ?? 0));
              const ddPct = Math.max(0, Math.min(100, (dailyLossUsed / dailyLossLimit) * 100));
              const meterFill = (pct: number) =>
                pct >= 85
                  ? 'var(--status-red-fill)'
                  : pct >= 60
                    ? 'var(--status-amber-fill)'
                    : 'var(--status-green-fill)';
              return (
                <div className="space-y-3 font-mono tabular-nums">
                  {[
                    {
                      label: 'VaR (99%) Budget',
                      used: formatUsd(portfolioSnapshot?.var99Usd ?? 0, 0),
                      cap: formatUsd(riskLimits?.var99LimitUsd ?? 120000, 0),
                      pct: varPct,
                    },
                    {
                      label: 'Gross Leverage',
                      used: `${(portfolioSnapshot?.grossLeverage ?? 0).toFixed(2)}x`,
                      cap: `${(riskLimits?.maxGrossLeverage ?? 4).toFixed(1)}x`,
                      pct: levPct,
                    },
                    {
                      label: 'Daily Loss Limit',
                      used: formatUsd(dailyLossUsed, 0),
                      cap: formatUsd(dailyLossLimit, 0),
                      pct: ddPct,
                    },
                  ].map((m) => (
                    <div key={m.label} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                        <span className="text-[var(--text-secondary)]">{m.label}</span>
                        <span className="text-[var(--text-primary)] font-semibold">
                          {m.used} <span className="text-[var(--text-muted)] font-normal">/ {m.cap}</span>
                        </span>
                      </div>
                      <SegmentedMeterBar
                        value={m.pct}
                        segments={10}
                        label={m.label}
                        fill={meterFill(m.pct)}
                      />
                    </div>
                  ))}
                </div>
              );
            })()}

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-subtle)] font-mono text-center tabular-nums">
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] py-1.5 px-1">
                <div className="text-[9px] text-[var(--text-muted)] uppercase">Kelly</div>
                <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                  {(kellyFractionApplied ?? 0.25).toFixed(2)}x
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] py-1.5 px-1">
                <div className="text-[9px] text-[var(--text-muted)] uppercase">Cost CR≤</div>
                <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                  {maxCostRatioCr.toFixed(2)}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] py-1.5 px-1">
                <div className="text-[9px] text-[var(--text-muted)] uppercase">Reserve</div>
                <div className="text-[11px] font-semibold text-[var(--brand-gold)]">
                  {portfolioSnapshot ? `${Math.max(30, Math.round((portfolioSnapshot.freeMarginUsd / Math.max(1, portfolioSnapshot.equityUsd)) * 30))}%` : '30%'}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
            className={`w-full py-2 px-3 rounded-lg border font-mono font-semibold text-[11px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              serverKsTripped
                ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)] hover:bg-[var(--status-red)]/12'
                : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/8 text-[var(--status-green)] hover:bg-[var(--status-green)]/14'
            }`}
          >
            {serverKsTripped ? (
              <>
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>KILL SWITCH HALTED</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>RISK SYSTEMS OPERATIONAL</span>
              </>
            )}
          </button>
        </section>

        {/* Interactive Account Allocation Donut Chart */}
        <section
          aria-label="Account Allocation"
          className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
              Account Allocation
            </h2>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="text-[10px] font-mono font-medium text-[var(--accent-cyan)] hover:underline flex items-center gap-0.5 whitespace-nowrap"
              >
                <span>CEI</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3.5">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 88 88"
                className="w-24 h-24 -rotate-90"
                role="img"
                aria-label="Capital bucket allocation donut chart"
              >
                {allocationSlices.map((slice) => {
                  const isActive = activeBucketId === slice.id;
                  const dimmed = activeBucketId !== null && !isActive;
                  return (
                    <circle
                      key={slice.id}
                      cx="44"
                      cy="44"
                      r={slice.radius}
                      fill="transparent"
                      stroke={slice.color}
                      strokeWidth={isActive ? '14' : '11'}
                      strokeOpacity={dimmed ? 0.35 : 1}
                      strokeDasharray={slice.strokeDasharray}
                      strokeDashoffset={slice.strokeDashoffset}
                      className="cursor-pointer transition-all"
                      onClick={() => setActiveBucketId(isActive ? null : slice.id)}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none font-mono tabular-nums px-1">
                <span className="text-[12px] font-semibold text-[var(--text-primary)] leading-none">
                  {activeSlice ? `${activeSlice.pct}%` : '100%'}
                </span>
                <span className="text-[8.5px] text-[var(--text-muted)] mt-0.5 leading-tight truncate max-w-[54px]">
                  {activeSlice ? formatUsd(activeSlice.amountUsd, 0) : 'Equity'}
                </span>
              </div>
            </div>

            <ul className="flex-1 space-y-1 text-[10px] font-mono tabular-nums min-w-0">
              {allocationSlices.map((slice) => {
                const isActive = activeBucketId === slice.id;
                return (
                  <li key={slice.id}>
                    <button
                      type="button"
                      onClick={() => setActiveBucketId(isActive ? null : slice.id)}
                      className={`w-full flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded transition-colors ${
                        isActive ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]' : 'hover:bg-[var(--bg-shell)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <svg viewBox="0 0 8 8" className="w-2 h-2 shrink-0" aria-hidden="true">
                          <circle cx="4" cy="4" r="4" fill={slice.color} />
                        </svg>
                        <span className="truncate font-sans">{slice.label}</span>
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] shrink-0">
                        {slice.pct}%
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
