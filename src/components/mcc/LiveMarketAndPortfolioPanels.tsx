import React, { useMemo, useState } from 'react';
import type { Candle, DeskTab, HourlyPnLPoint, MarketAsset } from '../../types/atlas';
import type { PaperPosition, PaperRiskLimits, PortfolioRiskSnapshot } from '../../domain/paperTradingEngine';
import type { CeiCapitalBucket } from '../../domain/atlasCeiIntelligence';
import { formatUsd } from '../../lib/formatters';
import { ArrowRight, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';

export interface LiveMarketAndPortfolioPanelsProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  candles: Candle[];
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

const MARKET_FILTER_LABELS: Array<{ id: MarketFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'Forex', label: 'Forex' },
  { id: 'Equities', label: 'Stocks' },
  { id: 'Commodities', label: 'Commodities' },
  { id: 'Crypto', label: 'Crypto' },
  { id: 'Prediction', label: 'Macro' },
];

const BUCKET_COLORS = ['#10b981', '#3b82f6', '#6366f1', '#0ea5e9', '#64748b'];

export const LiveMarketAndPortfolioPanels: React.FC<LiveMarketAndPortfolioPanelsProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  candles,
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
  const [perfFilter, setPerfFilter] = useState<PerfFilter>('Total');

  const filteredAssets = useMemo(() => {
    if (marketFilter === 'ALL') return assets;
    return assets.filter((a) => a.category === marketFilter);
  }, [assets, marketFilter]);

  const handleSelectCategory = (cat: MarketFilter) => {
    setMarketFilter(cat);
    if (cat === 'ALL') return;
    const match = assets.find((a) => a.category === cat);
    if (match && match.symbol !== selectedAsset.symbol) {
      onSelectAsset(match);
    }
  };

  // Candlestick SVG calculations
  const visibleCandles = useMemo(() => candles.slice(-34), [candles]);
  const candleBounds = useMemo(() => {
    if (visibleCandles.length === 0) {
      return { minP: selectedAsset.price * 0.99, maxP: selectedAsset.price * 1.01 };
    }
    let low = Infinity;
    let high = -Infinity;
    for (const c of visibleCandles) {
      if (c.low < low) low = c.low;
      if (c.high > high) high = c.high;
    }
    const pad = Math.max(1e-6, (high - low) * 0.08);
    return { minP: low - pad, maxP: high + pad };
  }, [visibleCandles, selectedAsset.price]);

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

  // SVG area path from hourlyPnLSeries
  const equityCurve = useMemo(() => {
    const pts = hourlyPnLSeries.length > 1
      ? hourlyPnLSeries.map((h) => h.cumulativePnL)
      : [0, netPnlUsd];
    const minV = Math.min(...pts, 0);
    const maxV = Math.max(...pts, 1);
    const span = Math.max(1, maxV - minV);
    const w = 260;
    const h = 68;
    const coords = pts.map((val, idx) => {
      const x = pts.length === 1 ? w : (idx / (pts.length - 1)) * w;
      const y = h - 6 - ((val - minV) / span) * (h - 14);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const linePath = `M ${coords.join(' L ')}`;
    const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;
    return { linePath, areaPath, isPositive: (pts[pts.length - 1] ?? 0) >= 0 };
  }, [hourlyPnLSeries, netPnlUsd]);

  // Account Allocation Donut slices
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
    const radius = 32;
    const circumference = 2 * Math.PI * radius;
    let cumulativePct = 0;
    return source.map((s, idx) => {
      const len = (s.pct / 100) * circumference;
      const offset = -((cumulativePct / 100) * circumference);
      cumulativePct += s.pct;
      return {
        ...s,
        color: BUCKET_COLORS[idx % BUCKET_COLORS.length],
        strokeDasharray: `${len.toFixed(2)} ${circumference.toFixed(2)}`,
        strokeDashoffset: offset.toFixed(2),
        radius,
      };
    });
  }, [capitalBuckets]);

  const dec = Math.min(4, selectedAsset.decimals ?? 2);
  const wSvg = 340;
  const hSvg = 175;
  const padL = 8;
  const padR = 54;
  const padT = 10;
  const padB = 20;
  const plotW = wSvg - padL - padR;
  const plotH = hSvg - padT - padB;
  const yOf = (p: number) =>
    padT + ((candleBounds.maxP - p) / Math.max(1e-9, candleBounds.maxP - candleBounds.minP)) * plotH;
  const stepX = visibleCandles.length > 0 ? plotW / visibleCandles.length : plotW;
  const candleW = Math.max(3, Math.min(8, stepX * 0.62));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Middle Column (7 of 12 inside right block): Live Market Overview + Portfolio Performance */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        {/* Live Market Overview Candlestick Card */}
        <section
          aria-label="Live Market Overview"
          className="atlas-glass-panel rounded-xl p-5 space-y-3.5 flex-1 flex flex-col justify-between"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
                Live Market Overview
              </h2>
              <select
                aria-label="Chart symbol selector"
                value={selectedAsset.symbol}
                onChange={(e) => {
                  const found = assets.find((a) => a.symbol === e.target.value);
                  if (found) onSelectAsset(found);
                }}
                className="px-2.5 py-1 rounded-md atlas-input text-[11px] font-mono font-semibold"
              >
                {filteredAssets.map((a) => (
                  <option key={a.symbol} value={a.symbol}>
                    {a.symbol} (${a.price.toFixed(Math.min(4, a.decimals))})
                  </option>
                ))}
              </select>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg atlas-segmented-group overflow-x-auto text-[11px]">
              {MARKET_FILTER_LABELS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    marketFilter === cat.id
                      ? 'bg-blue-500/20 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Crisp SVG Candlestick Canvas */}
          <div className="w-full h-[208px] border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg overflow-hidden p-1.5">
            {visibleCandles.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs font-mono text-slate-400">
                Awaiting live bars for {selectedAsset.symbol}...
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${wSvg} ${hSvg}`}
                className="w-full h-full"
                role="img"
                aria-label={`${selectedAsset.symbol} live candlestick chart`}
              >
                {[0.15, 0.45, 0.75].map((ratio) => {
                  const p = candleBounds.maxP - ratio * (candleBounds.maxP - candleBounds.minP);
                  const y = yOf(p);
                  return (
                    <g key={ratio}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={wSvg - padR}
                        y2={y}
                        stroke="rgba(100, 116, 139, 0.22)"
                        strokeDasharray="2 3"
                        strokeWidth={1}
                      />
                      <text
                        x={wSvg - padR + 5}
                        y={y + 3}
                        fill="#94a3b8"
                        fontSize="9"
                        fontFamily="ui-monospace, monospace"
                      >
                        {p.toFixed(dec)}
                      </text>
                    </g>
                  );
                })}

                {visibleCandles.map((c, idx) => {
                  const xCenter = padL + idx * stepX + stepX / 2;
                  const yOpen = yOf(c.open);
                  const yClose = yOf(c.close);
                  const yHigh = yOf(c.high);
                  const yLow = yOf(c.low);
                  const bullish = c.close >= c.open;
                  const fill = bullish ? '#10b981' : '#e11d48';
                  const bodyY = Math.min(yOpen, yClose);
                  const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                  return (
                    <g key={`${c.time}-${idx}`}>
                      <line x1={xCenter} y1={yHigh} x2={xCenter} y2={yLow} stroke={fill} strokeWidth={1.1} />
                      <rect
                        x={xCenter - candleW / 2}
                        y={bodyY}
                        width={candleW}
                        height={bodyH}
                        fill={fill}
                        rx={1}
                      />
                    </g>
                  );
                })}

                {/* Time axis ticks */}
                {[0, Math.floor(visibleCandles.length / 2), visibleCandles.length - 1].map((idx) => {
                  const candle = visibleCandles[idx];
                  if (!candle) return null;
                  const x = padL + idx * stepX + stepX / 2;
                  return (
                    <text
                      key={`${candle.time}-lbl-${idx}`}
                      x={x}
                      y={hSvg - 5}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="9"
                      fontFamily="ui-monospace, monospace"
                    >
                      {candle.time}
                    </text>
                  );
                })}

                {/* Current Price Marker */}
                <line
                  x1={padL}
                  y1={yOf(selectedAsset.price)}
                  x2={wSvg - padR}
                  y2={yOf(selectedAsset.price)}
                  stroke="#3b82f6"
                  strokeWidth={1.25}
                  strokeDasharray="3 3"
                />
              </svg>
            )}
          </div>
        </section>

        {/* Portfolio Performance Card */}
        <section
          aria-label="Portfolio Performance"
          className="atlas-glass-panel rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
              Portfolio Performance
            </h2>
            <div className="flex items-center gap-1 p-0.5 rounded-lg atlas-segmented-group text-[10px]">
              {(['Total', 'Long', 'Short'] as PerfFilter[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPerfFilter(mode)}
                  className={`px-2 py-0.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                    perfFilter === mode
                      ? 'bg-blue-500/20 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3 items-center">
            <div className="col-span-5 space-y-1.5 tabular-nums">
              <div
                className={`atlas-kpi-value text-2xl ${
                  filteredPerf.returnPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {filteredPerf.returnPct >= 0 ? '▲ +' : '▼ '}
                {filteredPerf.returnPct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{filteredPerf.label}</div>
              <div className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatUsd(filteredPerf.equityUsd)}
              </div>
            </div>

            <div className="col-span-7 flex flex-col items-end gap-1.5">
              <svg viewBox="0 0 260 68" className="w-full h-[68px]" aria-label="Hourly P&L equity curve">
                <defs>
                  <linearGradient id="atlasEquityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={equityCurve.isPositive ? '#10b981' : '#e11d48'}
                      stopOpacity="0.42"
                    />
                    <stop
                      offset="100%"
                      stopColor={equityCurve.isPositive ? '#10b981' : '#e11d48'}
                      stopOpacity="0.02"
                    />
                  </linearGradient>
                </defs>
                <path d={equityCurve.areaPath} fill="url(#atlasEquityFill)" />
                <path
                  d={equityCurve.linePath}
                  fill="none"
                  stroke={equityCurve.isPositive ? '#10b981' : '#e11d48'}
                  strokeWidth="2"
                />
              </svg>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Daily P&amp;L:{' '}
                <strong
                  className={
                    filteredPerf.pnlUsd >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  {filteredPerf.pnlUsd >= 0 ? '+' : ''}
                  {formatUsd(filteredPerf.pnlUsd)}
                </strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Far-Right Column (5 of 12 inside right block): Risk Guardian + Account Allocation */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        {/* Risk Guardian — Independent Authority */}
        <section
          aria-label="Risk Guardian Independent Authority"
          className="atlas-glass-panel rounded-xl p-5 flex-1 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3.5">
            <div className="flex items-start gap-3 pb-3 border-b border-slate-300/70 dark:border-slate-700/60">
              <div className="p-2 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-300 shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="atlas-section-title text-blue-800 dark:text-blue-300">
                  Risk Guardian
                </h2>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Independent Authority
                </div>
              </div>
            </div>

            <dl className="space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Daily Loss Limit</span>
                </dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatUsd(riskLimits?.dailyLossLimitUsd ?? 60000)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>VaR (99%) Cap</span>
                </dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {formatUsd(riskLimits?.var99LimitUsd ?? 120000)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Kelly Fraction</span>
                </dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {(kellyFractionApplied ?? 0.25).toFixed(2)}x
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Cost Ratio CR &le;</span>
                </dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {maxCostRatioCr.toFixed(2)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Reserve Floor</span>
                </dt>
                <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {portfolioSnapshot ? `${Math.max(30, Math.round((portfolioSnapshot.freeMarginUsd / Math.max(1, portfolioSnapshot.equityUsd)) * 30))}%` : '30%'}
                </dd>
              </div>
            </dl>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
            className={`w-full py-2.5 px-3 rounded-lg font-bold text-[11px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              serverKsTripped
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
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

        {/* Account Allocation Donut Chart */}
        <section
          aria-label="Account Allocation"
          className="atlas-glass-panel rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
              Account Allocation
            </h2>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:underline flex items-center gap-0.5 whitespace-nowrap"
              >
                <span>CEI</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <svg
              viewBox="0 0 88 88"
              className="w-20 h-20 shrink-0 -rotate-90"
              role="img"
              aria-label="Capital bucket allocation donut chart"
            >
              {allocationSlices.map((slice) => (
                <circle
                  key={slice.id}
                  cx="44"
                  cy="44"
                  r={slice.radius}
                  fill="transparent"
                  stroke={slice.color}
                  strokeWidth="14"
                  strokeDasharray={slice.strokeDasharray}
                  strokeDashoffset={slice.strokeDashoffset}
                />
              ))}
            </svg>

            <ul className="flex-1 space-y-1 text-[11px] tabular-nums min-w-0">
              {allocationSlices.map((slice) => (
                <li key={slice.id} className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 min-w-0 text-slate-600 dark:text-slate-300">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{slice.label}</span>
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                    {slice.pct}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
