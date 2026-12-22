import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MarketAsset } from '../../types/atlas';
import type {
  AssetAlphaSignal,
  MicrostructureMetrics,
  QuantOverviewPayload,
} from '../../domain/quantAnalytics';
import { MasterChartRegistry } from '../charts/MasterChartRegistry';

export interface QuantCoreTabPanelProps {
  selectedAsset: MarketAsset;
  assets: MarketAsset[];
  onSelectAsset: (asset: MarketAsset) => void;
  quantData: QuantOverviewPayload | null;
  signal: AssetAlphaSignal | undefined;
  micro: MicrostructureMetrics | undefined;
  loadingQuant: boolean;
  timeframe: '1M' | '5M' | '15M' | '1H' | '1D';
  scannerSearch: string;
  setScannerSearch: React.Dispatch<React.SetStateAction<string>>;
}

type BiasFilter = 'ALL' | 'LONG' | 'SHORT' | 'NEUTRAL';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const QuantCoreTabPanel: React.FC<QuantCoreTabPanelProps> = ({
  selectedAsset,
  assets,
  onSelectAsset,
  quantData,
  signal,
  micro,
  loadingQuant,
  timeframe,
  scannerSearch,
  setScannerSearch,
}) => {
  const [biasFilter, setBiasFilter] = useState<BiasFilter>('ALL');

  const maxAbsEdge = useMemo(() => {
    const rows = quantData?.alphaScanner ?? [];
    return Math.max(10, ...rows.map((r) => Math.abs(r.expectedEdgeBps)));
  }, [quantData?.alphaScanner]);

  const filteredRows = useMemo(() => {
    const q = scannerSearch.trim().toLowerCase();
    return (quantData?.alphaScanner ?? []).filter((row) => {
      if (biasFilter !== 'ALL' && row.directionalBias !== biasFilter) return false;
      if (!q) return true;
      return (
        row.symbol.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.regime.toLowerCase().includes(q) ||
        row.directionalBias.toLowerCase().includes(q)
      );
    });
  }, [quantData?.alphaScanner, scannerSearch, biasFilter]);

  const biasCounts = useMemo(() => {
    const rows = quantData?.alphaScanner ?? [];
    return {
      ALL: rows.length,
      LONG: rows.filter((r) => r.directionalBias === 'LONG').length,
      SHORT: rows.filter((r) => r.directionalBias === 'SHORT').length,
      NEUTRAL: rows.filter((r) => r.directionalBias === 'NEUTRAL').length,
    };
  }, [quantData?.alphaScanner]);

  const zPos = signal ? clamp(((signal.zScore + 3) / 6) * 100, 3, 97) : 50;
  const rsiPos = signal ? clamp(signal.rsi14, 2, 98) : 50;
  const hurstPos = signal ? clamp(signal.hurstExponent * 100, 3, 97) : 50;
  const vpinVal = micro ? clamp(micro.vpinToxicity, 0, 1) : 0;
  const vpinCircumference = 2 * Math.PI * 14;
  const vpinOffset = vpinCircumference * (1 - vpinVal);
  const vpinColor =
    micro?.toxicityRegime === 'ELEVATED'
      ? 'var(--status-red)'
      : micro?.toxicityRegime === 'MODERATE'
      ? 'var(--status-amber)'
      : 'var(--status-green)';

  return (
    <div className="space-y-5">
      {loadingQuant && !quantData ? (
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-[var(--border-subtle)]">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 p-3.5 animate-pulse bg-[var(--bg-elevated)]/40" />
          ))}
        </div>
      ) : signal && micro && quantData ? (
        <>
          {/* 6-Card Visual Quantitative Telemetry Strip */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-[var(--border-subtle)]">
            {/* Market Regime + Hurst Spectrum */}
            <div className="p-3.5 space-y-1.5">
              <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                Market Regime
              </div>
              <div className="text-sm font-bold font-mono text-[var(--accent-cyan)] truncate">
                {signal.regime}
              </div>
              <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
                <line x1="50" y1="0" x2="50" y2="8" stroke="var(--text-muted)" strokeWidth="0.8" strokeDasharray="1.5 1" />
                <circle cx={hurstPos} cy="4" r="3" fill="var(--accent-cyan)" stroke="var(--bg-panel)" strokeWidth="1" />
              </svg>
              <div className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums flex justify-between">
                <span>H={signal.hurstExponent.toFixed(2)}</span>
                <span>{signal.regimeConfidencePct}% conf</span>
              </div>
            </div>

            {/* Rolling Z-Score Band */}
            <div className="p-3.5 space-y-1.5">
              <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                Rolling Z-Score
              </div>
              <div
                className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                  Math.abs(signal.zScore) >= 1.5 ? 'text-[var(--status-amber)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {signal.zScore >= 0 ? '+' : ''}
                {signal.zScore.toFixed(2)}σ
              </div>
              <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
                <line x1="25" y1="0.5" x2="25" y2="7.5" stroke="var(--status-green)" strokeWidth="0.8" />
                <line x1="50" y1="0.5" x2="50" y2="7.5" stroke="var(--text-muted)" strokeWidth="0.8" />
                <line x1="75" y1="0.5" x2="75" y2="7.5" stroke="var(--status-red)" strokeWidth="0.8" />
                <circle
                  cx={zPos}
                  cy="4"
                  r="3"
                  fill={Math.abs(signal.zScore) >= 1.5 ? 'var(--status-amber)' : 'var(--accent-cyan)'}
                  stroke="var(--bg-panel)"
                  strokeWidth="1"
                />
              </svg>
              <div className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                OU Half-Life {signal.ouHalfLifeBars} bars
              </div>
            </div>

            {/* RSI(14) Oscillator Band */}
            <div className="p-3.5 space-y-1.5">
              <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                RSI (14)
              </div>
              <div
                className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                  signal.rsi14 >= 70
                    ? 'text-[var(--status-red)]'
                    : signal.rsi14 <= 30
                    ? 'text-[var(--status-green)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {signal.rsi14.toFixed(1)}
              </div>
              <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                <rect x="0" y="2.5" width="30" height="3" rx="1.5" fill="var(--status-green)" fillOpacity="0.3" />
                <rect x="30" y="2.5" width="40" height="3" fill="var(--bg-elevated)" />
                <rect x="70" y="2.5" width="30" height="3" rx="1.5" fill="var(--status-red)" fillOpacity="0.3" />
                <circle
                  cx={rsiPos}
                  cy="4"
                  r="3"
                  fill={
                    signal.rsi14 >= 70
                      ? 'var(--status-red)'
                      : signal.rsi14 <= 30
                      ? 'var(--status-green)'
                      : 'var(--accent-cyan)'
                  }
                  stroke="var(--bg-panel)"
                  strokeWidth="1"
                />
              </svg>
              <div className="text-[10px] font-mono text-[var(--text-secondary)]">
                {signal.rsi14 >= 70 ? 'Overbought (>70)' : signal.rsi14 <= 30 ? 'Oversold (<30)' : 'Balanced (30–70)'}
              </div>
            </div>

            {/* Annualized RV */}
            <div className="p-3.5 space-y-1.5">
              <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                Annualized RV
              </div>
              <div className="text-lg font-bold font-mono text-[var(--text-primary)] tabular-nums leading-tight">
                {signal.realizedVolPct.toFixed(1)}%
              </div>
              <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
                <rect
                  x="0"
                  y="2.5"
                  width={clamp(signal.realizedVolPct * 1.4, 4, 100)}
                  height="3"
                  rx="1.5"
                  fill="var(--brand-gold)"
                />
              </svg>
              <div className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
                30D VRP {quantData.volSurface[2]?.vrpBps >= 0 ? '+' : ''}
                {quantData.volSurface[2]?.vrpBps ?? 0} bps
              </div>
            </div>

            {/* VPIN Toxicity Circular Ring */}
            <div className="p-3.5 flex items-center justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                  VPIN Toxicity
                </div>
                <div
                  className="text-lg font-bold font-mono tabular-nums leading-tight"
                  style={{ color: vpinColor }}
                >
                  {micro.vpinToxicity.toFixed(3)}
                </div>
                <div className="text-[10px] font-mono text-[var(--text-secondary)] truncate">
                  {micro.toxicityRegime}
                </div>
              </div>
              <svg viewBox="0 0 36 36" className="w-10 h-10 shrink-0 -rotate-90" aria-hidden="true">
                <circle cx="18" cy="18" r="14" fill="none" stroke="var(--bg-elevated)" strokeWidth="3.5" />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke={vpinColor}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={vpinCircumference}
                  strokeDashoffset={vpinOffset}
                />
              </svg>
            </div>

            {/* Expected Edge Center-Zero Bar */}
            <div className="p-3.5 space-y-1.5">
              <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide">
                Expected Edge
              </div>
              <div
                className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                  signal.expectedEdgeBps >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                }`}
              >
                {signal.expectedEdgeBps >= 0 ? '+' : ''}
                {signal.expectedEdgeBps.toFixed(2)} bps
              </div>
              <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
                <line x1="50" y1="0.5" x2="50" y2="7.5" stroke="var(--text-muted)" strokeWidth="0.9" />
                {signal.expectedEdgeBps >= 0 ? (
                  <rect
                    x="50"
                    y="2.5"
                    width={clamp((signal.expectedEdgeBps / maxAbsEdge) * 50, 2, 50)}
                    height="3"
                    rx="1.5"
                    fill="var(--status-green)"
                  />
                ) : (
                  <rect
                    x={50 - clamp((Math.abs(signal.expectedEdgeBps) / maxAbsEdge) * 50, 2, 50)}
                    y="2.5"
                    width={clamp((Math.abs(signal.expectedEdgeBps) / maxAbsEdge) * 50, 2, 50)}
                    height="3"
                    rx="1.5"
                    fill="var(--status-red)"
                  />
                )}
              </svg>
              <div className="text-[10px] font-mono text-[var(--text-secondary)]">
                Bias: {signal.directionalBias}
              </div>
            </div>
          </div>

          {/* Dual Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <MasterChartRegistry
              title={`EMA(9/21) Envelope & Rolling Z-Score (${selectedAsset.symbol})`}
              source="QuantCore TS Engine"
              timeframe={timeframe}
              version="ARATE/OU v2.4"
              freshness="LIVE"
              asOfIso={quantData.serverTime ?? new Date().toISOString()}
            >
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={quantData.indicatorSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
                    <YAxis yAxisId="price" domain={['auto', 'auto']} tick={{ fill: '#94a3b8', fontSize: 10 }} width={58} />
                    <YAxis yAxisId="z" orientation="right" domain={[-3, 3]} tick={{ fill: '#22d3ee', fontSize: 10 }} width={34} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-panel)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <ReferenceLine yAxisId="z" y={0} stroke="rgba(148,163,184,0.22)" strokeDasharray="2 2" />
                    <Bar yAxisId="z" dataKey="zScore" name="Z-Score (σ)" fill="#22d3ee" fillOpacity={0.28} />
                    <Line yAxisId="price" type="monotone" dataKey="price" name="Price" stroke="#e6edf7" dot={false} strokeWidth={1.8} />
                    <Line yAxisId="price" type="monotone" dataKey="emaFast" name="EMA 9" stroke="#3b82f6" dot={false} strokeWidth={1.4} />
                    <Line yAxisId="price" type="monotone" dataKey="emaSlow" name="EMA 21" stroke="#c9a227" dot={false} strokeWidth={1.4} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </MasterChartRegistry>

            <MasterChartRegistry
              title="Implied vs Realized Volatility Term Structure (7D–90D)"
              source="VolSurface & GARCH(1,1)"
              timeframe="7D–90D"
              version="VRP v2.4"
              freshness="LIVE"
              asOfIso={quantData.serverTime ?? new Date().toISOString()}
            >
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={quantData.volSurface}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="tenor" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis yAxisId="vol" tick={{ fill: '#94a3b8', fontSize: 10 }} width={44} />
                    <YAxis yAxisId="vrp" orientation="right" tick={{ fill: '#22c55e', fontSize: 10 }} width={46} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-panel)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <Bar yAxisId="vrp" dataKey="vrpBps" name="VRP (bps)" fill="#22c55e" fillOpacity={0.28} />
                    <Line yAxisId="vol" type="monotone" dataKey="impliedVolPct" name="Implied Vol %" stroke="#22d3ee" strokeWidth={2} dot={{ r: 3 }} />
                    <Line yAxisId="vol" type="monotone" dataKey="realizedVolPct" name="Realized Vol %" stroke="#c9a227" strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </MasterChartRegistry>
          </div>

          {/* Multi-Asset Quantitative Signal Scanner */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Multi-Asset Quantitative Signal Scanner
                </h3>
                <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                  Click any instrument row to focus live telemetry, dossier, and order-flow charts
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]">
                  {(['ALL', 'LONG', 'SHORT', 'NEUTRAL'] as BiasFilter[]).map((bias) => {
                    const active = biasFilter === bias;
                    return (
                      <button
                        key={bias}
                        type="button"
                        onClick={() => setBiasFilter(bias)}
                        className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {bias} ({biasCounts[bias]})
                      </button>
                    );
                  })}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={scannerSearch}
                    onChange={(e) => setScannerSearch(e.target.value)}
                    placeholder="Filter symbol or regime..."
                    aria-label="Filter multi-asset signal scanner"
                    className="atlas-input pl-8 pr-3 py-1.5 text-xs font-mono rounded-lg w-48"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-left">
                    <th className="whitespace-nowrap">Instrument</th>
                    <th className="text-right whitespace-nowrap">Last Px</th>
                    <th className="whitespace-nowrap">Regime</th>
                    <th className="text-right whitespace-nowrap">Z-Score</th>
                    <th className="text-right whitespace-nowrap">RSI(14)</th>
                    <th className="text-right whitespace-nowrap">OU Half-Life</th>
                    <th className="text-right whitespace-nowrap">RV Ann%</th>
                    <th className="text-right whitespace-nowrap min-w-[140px]">Edge Magnitude</th>
                    <th className="text-right whitespace-nowrap">Bias</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-[var(--text-muted)]">
                        No instruments match the active scanner filter.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const isSel = row.symbol === selectedAsset.symbol;
                      const edgePct = clamp((Math.abs(row.expectedEdgeBps) / maxAbsEdge) * 48, 3, 48);
                      return (
                        <tr
                          key={row.symbol}
                          onClick={() => {
                            const found = assets.find((a) => a.symbol === row.symbol);
                            if (found) onSelectAsset(found);
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSel ? 'bg-[var(--accent-cyan)]/10' : ''
                          }`}
                        >
                          <td className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
                            {row.symbol}
                            <span className="text-[var(--text-muted)] font-normal ml-2">· {row.category}</span>
                          </td>
                          <td className="text-right text-[var(--text-primary)]">
                            {row.price.toFixed(row.decimals)}
                          </td>
                          <td className="text-[var(--accent-cyan)] whitespace-nowrap">{row.regime}</td>
                          <td
                            className={`text-right ${
                              Math.abs(row.zScore) >= 1.5
                                ? 'text-[var(--status-amber)] font-semibold'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {row.zScore >= 0 ? '+' : ''}
                            {row.zScore.toFixed(2)}
                          </td>
                          <td className="text-right text-[var(--text-secondary)]">
                            {row.rsi14.toFixed(1)}
                          </td>
                          <td className="text-right text-[var(--text-secondary)]">
                            {row.ouHalfLifeBars}b
                          </td>
                          <td className="text-right text-[var(--text-secondary)]">
                            {row.realizedVolPct.toFixed(1)}%
                          </td>
                          <td className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <svg viewBox="0 0 100 6" className="w-16 h-1.5 shrink-0" aria-hidden="true">
                                <rect x="0" y="1" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                                <line x1="50" y1="0" x2="50" y2="6" stroke="var(--text-muted)" strokeWidth="0.9" />
                                <rect
                                  x={row.expectedEdgeBps >= 0 ? 50 : 50 - edgePct}
                                  y="1"
                                  width={edgePct}
                                  height="4"
                                  rx="2"
                                  fill={row.expectedEdgeBps >= 0 ? 'var(--status-green)' : 'var(--status-red)'}
                                />
                              </svg>
                              <span
                                className={`font-semibold w-16 text-right ${
                                  row.expectedEdgeBps >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                                }`}
                              >
                                {row.expectedEdgeBps >= 0 ? '+' : ''}
                                {row.expectedEdgeBps.toFixed(1)}
                              </span>
                            </div>
                          </td>
                          <td
                            className={`text-right font-semibold ${
                              row.directionalBias === 'LONG'
                                ? 'text-[var(--status-green)]'
                                : row.directionalBias === 'SHORT'
                                ? 'text-[var(--status-red)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {row.directionalBias}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
