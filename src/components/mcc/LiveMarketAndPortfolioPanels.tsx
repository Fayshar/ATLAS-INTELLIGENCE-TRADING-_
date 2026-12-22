import React, { useMemo, useState } from 'react';
import type { Candle, DeskTab, HourlyPnLPoint, MarketAsset } from '../../types/atlas';
import type { PaperPosition, PaperRiskLimits, PortfolioRiskSnapshot } from '../../domain/paperTradingEngine';
import type { CeiCapitalBucket } from '../../domain/atlasCeiIntelligence';
import { formatInstrumentQuote, formatSignedPct, formatSignedUsd, formatUsd } from '../../lib/formatters';
import { ArrowRight, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AtlasCandleChart } from '../charts/AtlasCandleChart';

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

const BUCKET_COLORS = ['#22c55e', '#22d3ee', '#3b82f6', '#c9a227', '#64748b'];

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
  const [activeBucketId, setActiveBucketId] = useState<string | null>(null);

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

  const dec = Math.min(4, selectedAsset.decimals ?? 2);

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
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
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
                    {a.symbol} ({formatInstrumentQuote(a)})
                  </option>
                ))}
              </select>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] overflow-x-auto font-mono text-[10px]">
              {MARKET_FILTER_LABELS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors border ${
                    marketFilter === cat.id
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-transparent'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <AtlasCandleChart
            symbol={selectedAsset.symbol}
            timeframe="15M"
            candles={candles}
            decimals={dec}
            lastPrice={selectedAsset.price}
            variant="compact"
            height={196}
          />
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
                      stopColor={equityCurve.isPositive ? '#22c55e' : '#ef4444'}
                      stopOpacity="0.32"
                    />
                    <stop
                      offset="100%"
                      stopColor={equityCurve.isPositive ? '#22c55e' : '#ef4444'}
                      stopOpacity="0.02"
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
                  stroke={equityCurve.isPositive ? '#22c55e' : '#ef4444'}
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <circle
                  cx={equityCurve.lastPt.x}
                  cy={equityCurve.lastPt.y}
                  r="3.2"
                  fill={equityCurve.isPositive ? '#22c55e' : '#ef4444'}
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
              const meterClass = (pct: number) =>
                pct >= 85 ? 'fill-rose-500' : pct >= 60 ? 'fill-amber-500' : 'fill-emerald-500';
              return (
                <div className="space-y-2.5 font-mono tabular-nums">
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
                    <div key={m.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-[var(--text-secondary)]">{m.label}</span>
                        <span className="text-[var(--text-primary)] font-semibold">
                          {m.used} <span className="text-[var(--text-muted)] font-normal">/ {m.cap}</span>
                        </span>
                      </div>
                      <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
                        <rect x="0" y="0" width="100" height="4" className="fill-slate-300/40 dark:fill-slate-800" />
                        <rect x="0" y="0" width={m.pct} height="4" className={meterClass(m.pct)} />
                      </svg>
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
                ? 'border-[var(--status-red)]/50 bg-[var(--status-red)]/15 text-[var(--status-red)] hover:bg-[var(--status-red)]/25'
                : 'border-[var(--status-green)]/40 bg-[var(--status-green)]/12 text-[var(--status-green)] hover:bg-[var(--status-green)]/20'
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
