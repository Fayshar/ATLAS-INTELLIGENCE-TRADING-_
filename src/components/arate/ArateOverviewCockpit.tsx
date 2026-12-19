import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Globe,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Candle, MarketAsset, OrderBookEntry, TradeTick } from '../../types/atlas';
import type { MarketStateSnapshot } from '../../domain/arateEngine';
import type {
  AdaptiveArbitrationDecision,
  IntermarketSummary,
} from '../../domain/adaptiveIntelligence';
import type {
  StrategyEvaluationTrace,
  TradeCandidate,
} from '../../domain/strategyOrchestrator';
import { MasterChartRegistry } from '../charts/MasterChartRegistry';

export interface ArateOverviewCockpitProps {
  selectedAsset: MarketAsset;
  snapshot: MarketStateSnapshot;
  candles: Candle[];
  orderBook?: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades?: TradeTick[];
  traces: StrategyEvaluationTrace[];
  candidates: TradeCandidate[];
  arbitration: AdaptiveArbitrationDecision | null;
  intermarket: IntermarketSummary | null;
  onSelectTrace: (strategyId: string) => void;
  onOpenView: (
    view:
      | 'CANDIDATES'
      | 'STRATEGY_ORCHESTRATOR'
      | 'INTERMARKET'
      | 'LIQUIDITY_FLOW'
      | 'STRUCTURE'
      | 'AUCTION_PROFILE'
  ) => void;
  onAuthorizeCandidate: (candidate: TradeCandidate) => void;
  riskAuthNode: React.ReactNode;
}

interface RadialDialProps {
  label: string;
  valuePct: number;
  displayValue: string;
  strokeColor: string;
  subLabel: string;
}

const RadialDial: React.FC<RadialDialProps> = ({
  label,
  valuePct,
  displayValue,
  strokeColor,
  subLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, valuePct));
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="p-2.5 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg flex items-center gap-2.5 tabular-nums">
      <svg width="56" height="56" viewBox="0 0 60 60" className="shrink-0" aria-hidden="true">
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.14}
          strokeWidth="5"
        />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform="rotate(-90 30 30)"
        />
        <text
          x="30"
          y="33"
          textAnchor="middle"
          className="fill-slate-900 dark:fill-slate-100 text-[11px] font-mono font-bold"
        >
          {displayValue}
        </text>
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
          {label}
        </div>
        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
          {subLabel}
        </div>
      </div>
    </div>
  );
};

export const ArateOverviewCockpit: React.FC<ArateOverviewCockpitProps> = ({
  selectedAsset,
  snapshot,
  candles,
  orderBook,
  recentTrades,
  traces,
  candidates,
  arbitration,
  intermarket,
  onSelectTrace,
  onOpenView,
  onAuthorizeCandidate,
  riskAuthNode,
}) => {
  const [chartTab, setChartTab] = useState<'PRICE_STRUCTURE' | 'CVD_FLOW'>('PRICE_STRUCTURE');
  const [hoveredCandleIdx, setHoveredCandleIdx] = useState<number | null>(null);

  const visibleCandles = useMemo(() => candles.slice(-42), [candles]);

  const candleGeometry = useMemo(() => {
    if (visibleCandles.length === 0) return null;
    const highs = visibleCandles.map((c) => c.high);
    const lows = visibleCandles.map((c) => c.low);
    const refLevels = [
      snapshot.liquidityOrderFlow.volumeProfile.valueAreaHigh,
      snapshot.liquidityOrderFlow.volumeProfile.valueAreaLow,
      snapshot.liquidityOrderFlow.volumeProfile.pocPrice,
      snapshot.indicators.vwap,
    ].filter((v) => Number.isFinite(v) && v > 0);

    const rawMax = Math.max(...highs, ...refLevels);
    const rawMin = Math.min(...lows, ...refLevels);
    const span = Math.max(1e-6, rawMax - rawMin);
    const maxPx = rawMax + span * 0.08;
    const minPx = Math.max(0, rawMin - span * 0.08);
    const maxVol = Math.max(1, ...visibleCandles.map((c) => c.volume));
    return { minPx, maxPx, span: Math.max(1e-6, maxPx - minPx), maxVol };
  }, [visibleCandles, snapshot]);

  const l2Pressure = useMemo(() => {
    const bids = orderBook?.bids ?? [];
    const asks = orderBook?.asks ?? [];
    const bidVol = bids.slice(0, 8).reduce((sum, b) => sum + b.size, 0);
    const askVol = asks.slice(0, 8).reduce((sum, a) => sum + a.size, 0);
    const total = bidVol + askVol;
    if (total <= 0) {
      const ofiPct = snapshot.liquidityOrderFlow.orderFlowImbalancePct;
      const bidShare = Math.max(10, Math.min(90, Math.round(50 + ofiPct / 2)));
      return { bidShare, askShare: 100 - bidShare, source: 'OFI Estimate' as const };
    }
    const bidShare = Math.round((bidVol / total) * 100);
    return { bidShare, askShare: 100 - bidShare, source: 'L2 Book Top-8' as const };
  }, [orderBook, snapshot.liquidityOrderFlow.orderFlowImbalancePct]);

  const recentPrintDelta = useMemo(() => {
    if (!recentTrades || recentTrades.length === 0) return null;
    let buy = 0;
    let sell = 0;
    for (const t of recentTrades.slice(0, 25)) {
      if (t.side === 'BUY') buy += t.size;
      else sell += t.size;
    }
    const net = buy - sell;
    return { count: Math.min(25, recentTrades.length), net };
  }, [recentTrades]);

  const inspectedCandle =
    hoveredCandleIdx !== null && visibleCandles[hoveredCandleIdx]
      ? visibleCandles[hoveredCandleIdx]
      : visibleCandles[visibleCandles.length - 1] ?? null;

  const vp = snapshot.liquidityOrderFlow.volumeProfile;

  return (
    <div className="space-y-5">
      {/* Row 1: Primary Analytical Chart (7 cols) + Signal Dials & Orchestrator Traces (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 min-w-0 flex flex-col">
          <MasterChartRegistry
            title={
              chartTab === 'PRICE_STRUCTURE'
                ? `Price Action, Causal VWAP & Auction Profile (${selectedAsset.symbol})`
                : `Cumulative Volume Delta (CVD) & Order-Flow Absorption (${selectedAsset.symbol})`
            }
            source={
              chartTab === 'PRICE_STRUCTURE' && visibleCandles.length > 0
                ? 'Live OHLCV + ARATE Auction Overlay'
                : 'ARATE Incremental Stream'
            }
            timeframe={snapshot.timeframe}
            version="ARATE Causal v2.4"
            freshness={`${snapshot.eventLatencyMs}ms`}
            asOfIso={snapshot.timestampIso}
            rightSlot={
              <div className="atlas-segmented-group flex items-center gap-0.5 p-0.5 rounded-lg text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setChartTab('PRICE_STRUCTURE')}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    chartTab === 'PRICE_STRUCTURE'
                      ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Price + Structure
                </button>
                <button
                  type="button"
                  onClick={() => setChartTab('CVD_FLOW')}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    chartTab === 'CVD_FLOW'
                      ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  CVD Order Flow
                </button>
              </div>
            }
          >
            {chartTab === 'PRICE_STRUCTURE' && visibleCandles.length > 1 && candleGeometry ? (
              <div className="space-y-2.5">
                {/* OHLC Bar Readout */}
                {inspectedCandle && (
                  <div className="flex items-center justify-between flex-wrap gap-2 px-2.5 py-1.5 border-y border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] font-mono tabular-nums">
                    <span className="text-slate-600 dark:text-slate-400">
                      Bar {inspectedCandle.time}
                    </span>
                    <div className="flex items-center flex-wrap gap-3 text-slate-800 dark:text-slate-200">
                      <span>O ${inspectedCandle.open}</span>
                      <span>H ${inspectedCandle.high}</span>
                      <span>L ${inspectedCandle.low}</span>
                      <span
                        className={
                          inspectedCandle.close >= inspectedCandle.open
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-rose-600 dark:text-rose-400 font-semibold'
                        }
                      >
                        C ${inspectedCandle.close}
                      </span>
                      <span className="text-blue-700 dark:text-blue-300">
                        VWAP ${snapshot.indicators.vwap}
                      </span>
                      <span className="text-blue-700 dark:text-blue-300">
                        POC ${vp.pocPrice}
                      </span>
                    </div>
                  </div>
                )}

                <div className="h-60 w-full border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg p-2 relative">
                  <svg
                    viewBox="0 0 680 220"
                    className="w-full h-full overflow-visible"
                    role="img"
                    aria-label={`${selectedAsset.symbol} price candlesticks with VWAP and auction profile levels`}
                  >
                    {/* Value Area Shaded Band */}
                    {(() => {
                      const yVah =
                        12 +
                        ((candleGeometry.maxPx - vp.valueAreaHigh) / candleGeometry.span) * 165;
                      const yVal =
                        12 +
                        ((candleGeometry.maxPx - vp.valueAreaLow) / candleGeometry.span) * 165;
                      const yPoc =
                        12 + ((candleGeometry.maxPx - vp.pocPrice) / candleGeometry.span) * 165;
                      const yVwap =
                        12 +
                        ((candleGeometry.maxPx - snapshot.indicators.vwap) / candleGeometry.span) *
                          165;

                      const bandTop = Math.max(8, Math.min(yVah, yVal));
                      const bandHeight = Math.max(2, Math.abs(yVal - yVah));

                      return (
                        <g>
                          <rect
                            x="10"
                            y={bandTop}
                            width="606"
                            height={bandHeight}
                            fill="rgba(34, 211, 238, 0.07)"
                          />
                          <line
                            x1="10"
                            y1={yPoc}
                            x2="616"
                            y2={yPoc}
                            stroke="#f59e0b"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                          />
                          <text
                            x="620"
                            y={yPoc + 3}
                            className="fill-amber-600 dark:fill-amber-300 text-[9px] font-mono"
                          >
                            POC
                          </text>
                          <line
                            x1="10"
                            y1={yVwap}
                            x2="616"
                            y2={yVwap}
                            stroke="#3b82f6"
                            strokeWidth="1.2"
                          />
                          <text
                            x="620"
                            y={yVwap + 3}
                            className="fill-amber-700 dark:fill-amber-300 text-[9px] font-mono"
                          >
                            VWAP
                          </text>
                        </g>
                      );
                    })()}

                    {/* OHLC Candlesticks + Volume */}
                    {visibleCandles.map((c, idx) => {
                      const slotW = 606 / Math.max(1, visibleCandles.length);
                      const cx = 10 + idx * slotW + slotW / 2;
                      const barW = Math.max(3, Math.min(10, slotW * 0.62));
                      const yHigh = 12 + ((candleGeometry.maxPx - c.high) / candleGeometry.span) * 165;
                      const yLow = 12 + ((candleGeometry.maxPx - c.low) / candleGeometry.span) * 165;
                      const yOpen = 12 + ((candleGeometry.maxPx - c.open) / candleGeometry.span) * 165;
                      const yClose =
                        12 + ((candleGeometry.maxPx - c.close) / candleGeometry.span) * 165;
                      const isUp = c.close >= c.open;
                      const color = isUp ? '#10b981' : '#f43f5e';
                      const bodyTop = Math.min(yOpen, yClose);
                      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                      const volH = Math.max(2, (c.volume / candleGeometry.maxVol) * 28);

                      return (
                        <g
                          key={`${c.time}-${idx}`}
                          onMouseEnter={() => setHoveredCandleIdx(idx)}
                          onMouseLeave={() => setHoveredCandleIdx(null)}
                          className="cursor-crosshair"
                        >
                          <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.1" />
                          <rect
                            x={cx - barW / 2}
                            y={bodyTop}
                            width={barW}
                            height={bodyH}
                            fill={color}
                            rx="0.5"
                          />
                          <rect
                            x={cx - barW / 2}
                            y={214 - volH}
                            width={barW}
                            height={volH}
                            fill={color}
                            fillOpacity={0.28}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Structural Level Legend Strip */}
                <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <span>
                    VA [{vp.valueAreaLow} – {vp.valueAreaHigh}] · Acceptance:{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {vp.auctionAcceptance}
                    </strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenView('STRUCTURE')}
                      className="text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                    >
                      <span>Structure ({snapshot.structure.lastBreak})</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenView('AUCTION_PROFILE')}
                      className="text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                    >
                      <span>Auction Profile</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="h-60 w-full min-w-0 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={snapshot.liquidityOrderFlow.cvdSeries}>
                      <defs>
                        <linearGradient id="cvdGradOverview" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(56, 189, 248, 0.1)" />
                      <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={48} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#071124',
                          borderColor: 'rgba(34, 211, 238, 0.35)',
                          borderRadius: '8px',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                          color: '#f1f5f9',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cvd"
                        name="Cumulative Delta"
                        stroke="#3b82f6"
                        fill="url(#cvdGradOverview)"
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <div className="flex items-center flex-wrap gap-3">
                    <span>
                      CVD:{' '}
                      <strong
                        className={
                          snapshot.liquidityOrderFlow.cumulativeVolumeDelta >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }
                      >
                        {snapshot.liquidityOrderFlow.cumulativeVolumeDelta}
                      </strong>
                    </span>
                    <span>
                      Absorption:{' '}
                      <strong>
                        {snapshot.liquidityOrderFlow.absorptionDetected ? 'DETECTED' : 'NONE'}
                      </strong>
                    </span>
                    <span>
                      Sweep:{' '}
                      <strong className="text-blue-700 dark:text-blue-300">
                        {snapshot.liquidityOrderFlow.liquiditySweep}
                      </strong>
                    </span>
                    <span>
                      Trap:{' '}
                      <strong>{snapshot.liquidityOrderFlow.trapSignal}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenView('LIQUIDITY_FLOW')}
                    className="text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                  >
                    <span>Liquidity &amp; Flow</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
          </MasterChartRegistry>
        </div>

        {/* Right 5 Cols: Radial Diagnostic Gauges + Orchestrator Queue */}
        <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Engine Telemetry Dials
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                GARCH {snapshot.garchAnnualizedVolPct ?? '—'}% ann.
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <RadialDial
                label="Trend Persistence"
                valuePct={snapshot.trend.persistence * 100}
                displayValue={`${(snapshot.trend.persistence * 100).toFixed(0)}%`}
                strokeColor="#8b5cf6"
                subLabel={`${snapshot.trend.transitionState}`}
              />
              <RadialDial
                label="Regime Confidence"
                valuePct={snapshot.regime.confidencePct}
                displayValue={`${snapshot.regime.confidencePct}%`}
                strokeColor="#10b981"
                subLabel={`Trans prob ${snapshot.regime.transitionProbabilityPct}%`}
              />
              <RadialDial
                label="MTF Alignment"
                valuePct={snapshot.structure.mtfAlignmentPct}
                displayValue={`${snapshot.structure.mtfAlignmentPct}%`}
                strokeColor="#2563eb"
                subLabel={`FVG ${snapshot.structure.fvgCount} · ${snapshot.structure.displacementDetected ? 'Displaced' : 'Balanced'}`}
              />
              <RadialDial
                label="OFI Magnitude"
                valuePct={Math.min(100, Math.abs(snapshot.liquidityOrderFlow.orderFlowImbalancePct))}
                displayValue={`${snapshot.liquidityOrderFlow.orderFlowImbalancePct}%`}
                strokeColor={
                  snapshot.liquidityOrderFlow.orderFlowImbalancePct >= 0 ? '#10b981' : '#f43f5e'
                }
                subLabel={`Vol Anom ${snapshot.liquidityOrderFlow.volumeAnomalyRatio}x`}
              />
            </div>
          </div>

          <div className="space-y-2.5 flex-1 flex flex-col">
            <div className="flex items-center justify-between border-t border-slate-300/70 dark:border-slate-700/60 pt-2.5">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Strategy Orchestrator Traces ({traces.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenView('STRATEGY_ORCHESTRATOR')}
                className="text-[11px] font-mono text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
              >
                Inspect All
              </button>
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1 text-xs font-mono">
              {traces.map((tr) => (
                <button
                  key={tr.strategyId}
                  type="button"
                  onClick={() => {
                    onSelectTrace(tr.strategyId);
                    onOpenView('STRATEGY_ORCHESTRATOR');
                  }}
                  className="w-full text-left p-2.5 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] hover:border-blue-500/45 rounded-lg flex items-start justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {tr.strategyId}{' '}
                      <span className="text-slate-500 font-normal">v{tr.version}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-1">
                      {tr.reason}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-bold shrink-0 ${
                      tr.candidate
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : tr.eligible
                        ? 'text-slate-600 dark:text-slate-400'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {tr.candidate ? tr.candidate.side : tr.eligible ? 'ABSTAIN' : 'BLOCKED'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Microstructure Pressure & Intermarket Context Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-2.5 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between">
            <span className="font-sans font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>Order Book Bid/Ask Imbalance ({l2Pressure.source})</span>
            </span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">
              {l2Pressure.bidShare}% Bid / {l2Pressure.askShare}% Ask
            </span>
          </div>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="h-2.5 w-full rounded-full overflow-hidden block bg-slate-200 dark:bg-slate-800"
            role="img"
            aria-label={`Order book pressure ${l2Pressure.bidShare}% bid vs ${l2Pressure.askShare}% ask`}
          >
            <rect x="0" y="0" width={l2Pressure.bidShare} height="4" fill="#10b981" />
            <rect x={l2Pressure.bidShare} y="0" width={l2Pressure.askShare} height="4" fill="#f43f5e" />
          </svg>
          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              Bid ${snapshot.bid} · Ask ${snapshot.ask}
            </span>
            <span>
              {recentPrintDelta
                ? `Last ${recentPrintDelta.count} Prints Net: ${recentPrintDelta.net >= 0 ? '+' : ''}${recentPrintDelta.net.toFixed(3)}`
                : `EMA ${snapshot.indicators.emaFast} / ${snapshot.indicators.emaSlow}`}
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 p-4 atlas-glass-panel rounded-xl space-y-2.5 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="font-sans font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>Intermarket Macro Coherence &amp; Arbitration</span>
            </span>
            <button
              type="button"
              onClick={() => onOpenView('INTERMARKET')}
              className="text-[11px] text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
            >
              Open Intermarket Matrix
            </button>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
            <div className="p-2.5">
              <div className="text-[10px] text-slate-500">Macro Bias</div>
              <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {intermarket ? intermarket.macroRegimeBias : 'PENDING'}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-500">Cross-Asset Coherence</div>
              <div className="font-bold text-blue-700 dark:text-blue-300 mt-0.5">
                {intermarket ? `${intermarket.crossAssetCoherencePct}% (${intermarket.divergenceAlertsCount} div)` : '—'}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-500">Arbitration Verdict</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                {arbitration
                  ? `${arbitration.actionRecommendation} (${arbitration.confidencePct}%)`
                  : 'ABSTAIN'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Trade Candidates Decision Matrix (6 cols) + 9-Step Risk Authorization Gate (6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 p-4 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Generated Trade Candidates ({candidates.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onOpenView('CANDIDATES')}
              className="text-xs font-mono text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap shrink-0"
            >
              Open Candidates View
            </button>
          </div>
          {candidates.length === 0 ? (
            <div className="p-5 text-center border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-600 dark:text-slate-400 space-y-1">
              <div>
                No active TradeCandidates emitted for {selectedAsset.symbol} ({snapshot.regime.current}).
              </div>
              <div className="text-[11px] text-slate-500">
                Click &ldquo;Evaluate &amp; Publish&rdquo; above or switch timeframe to inspect deterministic setup eligibility.
              </div>
            </div>
          ) : (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl divide-y divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
              {candidates.slice(0, 3).map((cand) => (
                <div
                  key={cand.candidateId}
                  className="p-3 space-y-2 text-xs font-mono"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={
                        cand.side === 'BUY'
                          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'text-rose-700 dark:text-rose-400 font-bold'
                      }
                    >
                      {cand.side} {cand.instrumentId} · {cand.strategyId}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAuthorizeCandidate(cand)}
                      className="atlas-btn-primary px-3 py-1 font-semibold rounded-md whitespace-nowrap shrink-0 flex items-center gap-1"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Run 9-Step Risk Auth</span>
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                    Entry ${cand.entryPrice ?? selectedAsset.price} · Stop ${cand.stopPrice} · Net Edge{' '}
                    <span className="text-blue-700 dark:text-blue-300 font-semibold">
                      {cand.expectedNetEdge}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6">{riskAuthNode}</div>
      </div>
    </div>
  );
};
