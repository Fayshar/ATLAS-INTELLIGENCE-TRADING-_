import React, { useMemo, useState } from 'react';
import { ArrowRight, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { DeskTab, MarketAsset, Order } from '../../types/atlas';
import type { PaperPosition } from '../../domain/paperTradingEngine';
import type { useMccTelemetry } from '../../hooks/useMccTelemetry';
import type { AuthModalTab } from '../../contexts/AuthContext';
import { formatSignedPct, formatSignedUsd, formatUsd } from '../../lib/formatters';

export type MccTelemetryState = ReturnType<typeof useMccTelemetry>;
export type MccProjectionState = NonNullable<MccTelemetryState['projection']>;
export type MccSupervisorSummary = NonNullable<MccTelemetryState['supervisorReport']>['summary'];

export interface MccOosAndSupervisorSectionProps {
  mcc: MccTelemetryState;
  proj: MccProjectionState | null;
  strip: MccProjectionState['systemStrip'] | undefined;
  math: MccProjectionState['mathematicalIntelligence'] | undefined;
  marketIntel: MccProjectionState['marketIntelligence'] | undefined;
  risk: MccProjectionState['riskGuardian'] | undefined;
  autopilot: MccProjectionState['autopilot'] | undefined;
  supervisorSummary: MccSupervisorSummary | null;
  effectiveHealthBanner: { postureScore: number };
  liveOpenPositions: PaperPosition[];
  riskVetoes: Array<{
    rejectionId: string;
    symbol: string;
    side: string;
    failedStep: string;
    reason: string;
    timestampIso: string;
  }>;
  assets: MarketAsset[];
  workingOrders: Order[];
  isAuthenticated: boolean;
  openAuthModal: (tab?: AuthModalTab) => void;
  onSelectAsset: (asset: MarketAsset) => void;
  onClosePosition?: (symbol: string) => Promise<void>;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function statusColorClass(status: string): string {
  if (status === 'NOMINAL') return 'text-[var(--status-green)]';
  if (status === 'DEGRADED' || status === 'WARNING') return 'text-[var(--status-amber)]';
  return 'text-[var(--status-red)]';
}

function statusDotClass(status: string): string {
  if (status === 'NOMINAL') return 'bg-[var(--status-green)]';
  if (status === 'DEGRADED' || status === 'WARNING') return 'bg-[var(--status-amber)]';
  return 'bg-[var(--status-red)]';
}

const ThresholdMeter: React.FC<{
  label: string;
  valueLabel: string;
  value: number | null;
  max: number;
  goodMax: number;
  warnMax: number;
  sublabel: string;
}> = ({ label, valueLabel, value, max, goodMax, warnMax, sublabel }) => {
  const safeVal = value !== null && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : null;
  const pct = safeVal !== null ? clampPct((safeVal / max) * 100) : null;
  const goodPct = clampPct((goodMax / max) * 100);
  const warnPct = clampPct((warnMax / max) * 100);
  const tone =
    safeVal === null
      ? 'text-[var(--text-muted)]'
      : safeVal <= goodMax
        ? 'text-[var(--status-green)]'
        : safeVal <= warnMax
          ? 'text-[var(--status-amber)]'
          : 'text-[var(--status-red)]';

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-[var(--text-secondary)] truncate">
          {label}
        </span>
        <span className={`font-mono text-[13px] font-semibold tabular-nums ${tone}`}>
          {valueLabel}
        </span>
      </div>
      <svg viewBox="0 0 100 7" className="w-full h-2 overflow-visible" aria-hidden="true">
        <rect x="0" y="1.5" width={goodPct} height="4" rx="1" className="fill-emerald-500/35" />
        <rect x={goodPct} y="1.5" width={Math.max(0, warnPct - goodPct)} height="4" className="fill-amber-500/35" />
        <rect x={warnPct} y="1.5" width={Math.max(0, 100 - warnPct)} height="4" rx="1" className="fill-rose-500/35" />
        {pct !== null && (
          <>
            <line x1={pct} y1="0" x2={pct} y2="7" stroke="#e6edf7" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx={pct} cy="3.5" r="2.2" className={safeVal! <= goodMax ? 'fill-emerald-400' : safeVal! <= warnMax ? 'fill-amber-400' : 'fill-rose-400'} />
          </>
        )}
      </svg>
      <div className="font-mono text-[9.5px] text-[var(--text-muted)] flex items-center justify-between">
        <span>{sublabel}</span>
        <span>0 – {max}</span>
      </div>
    </div>
  );
};

export const MccOosAndSupervisorSection: React.FC<MccOosAndSupervisorSectionProps> = ({
  mcc,
  proj,
  strip,
  math,
  marketIntel,
  risk,
  autopilot,
  supervisorSummary,
  effectiveHealthBanner,
  liveOpenPositions,
  riskVetoes,
  assets,
  workingOrders,
  isAuthenticated,
  openAuthModal,
  onSelectAsset,
  onClosePosition,
  onNavigateTab,
}) => {
  const [selectedPlaneId, setSelectedPlaneId] = useState<string | null>(null);

  const sampleSize = Number(math?.sampleSize ?? 0);
  const oosPct = clampPct((sampleSize / 30) * 100);
  const eceVal = math?.calibration?.ece != null ? Number(math.calibration.ece) : null;
  const psiRaw = math?.maxFeatureDriftPsi ?? proj?.observabilitySummary?.maxFeatureDriftPsi;
  const psiVal = psiRaw != null && Number.isFinite(Number(psiRaw)) ? Number(psiRaw) : null;
  const dsrVal = math?.deflatedSharpe != null && Number.isFinite(Number(math.deflatedSharpe))
    ? Number(math.deflatedSharpe)
    : null;
  const postureScore = clampPct(effectiveHealthBanner.postureScore);

  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const oosRingOffset = ringCircumference - (oosPct / 100) * ringCircumference;
  const postureRingOffset = ringCircumference - (postureScore / 100) * ringCircumference;

  // Group recent risk vetoes by failedStep for visual frequency bars
  const vetoBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of riskVetoes) {
      counts.set(v.failedStep, (counts.get(v.failedStep) ?? 0) + 1);
    }
    const maxCount = Math.max(1, ...Array.from(counts.values()));
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([step, count]) => ({ step, count, pct: (count / maxCount) * 100 }));
  }, [riskVetoes]);

  const activePlane = supervisorSummary?.planes.find((p) => p.plane === selectedPlaneId) ?? supervisorSummary?.planes[0] ?? null;

  return (
    <>
      {/* Live Paper Positions & Visual Protective Bracket Range Bars */}
      <section
        aria-label="Live Paper Positions and Protective Brackets"
        className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
              Live Paper Positions &amp; Protective Brackets
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Real-time lots with inline Stop-Loss → Entry → Mark → Take-Profit range indicators.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
            <span>
              Open <strong className="text-[var(--accent-cyan)]">{liveOpenPositions.length}</strong>
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span>
              Working <strong className="text-[var(--text-primary)]">{workingOrders.length}</strong>
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span>
              Fills <strong className="text-[var(--text-primary)]">{proj?.strategyIntelligence?.recentFillsCount ?? 0}</strong>
            </span>
          </div>
        </div>

        {liveOpenPositions.length === 0 ? (
          <div className="py-3 text-xs text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
            <span>
              No open paper positions. {workingOrders.length} working order(s) staged · Autopilot cycles{' '}
              {autopilot?.cycleCount ?? 0} ({autopilot?.enabled ? 'ACTIVE' : 'STANDBY'}).
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('EXECUTION_DESK')}
                className="text-[var(--accent-cyan)] hover:underline font-sans font-medium flex items-center gap-1"
              >
                <span>Inspect Execution Desk</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Entry</th>
                  <th className="text-right">Mark</th>
                  <th>SL / TP Bracket Position</th>
                  <th className="text-right">Unrealized P&amp;L</th>
                  {onClosePosition && <th className="text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {liveOpenPositions.map((pos: {
                  symbol: string;
                  quantity: number;
                  avgEntryPrice: number;
                  markPrice: number;
                  unrealizedPnlUsd: number;
                  unrealizedPnlPct: number;
                  stopPrice?: number | null;
                  takeProfitPrice?: number | null;
                  strategyId?: string | null;
                  regime?: string | null;
                }) => {
                  const isLong = pos.quantity >= 0;
                  const assetMeta = assets.find((a) => a.symbol === pos.symbol);
                  const dec = Math.min(4, assetMeta?.decimals ?? 2);
                  const hasBracket =
                    typeof pos.stopPrice === 'number' &&
                    pos.stopPrice > 0 &&
                    typeof pos.takeProfitPrice === 'number' &&
                    pos.takeProfitPrice > 0;
                  const lowBound = hasBracket ? Math.min(pos.stopPrice!, pos.takeProfitPrice!) : 0;
                  const highBound = hasBracket ? Math.max(pos.stopPrice!, pos.takeProfitPrice!) : 1;
                  const span = Math.max(1e-8, highBound - lowBound);
                  const markPosPct = hasBracket ? clampPct(((pos.markPrice - lowBound) / span) * 100) : 50;
                  const entryPosPct = hasBracket ? clampPct(((pos.avgEntryPrice - lowBound) / span) * 100) : 50;

                  return (
                    <tr
                      key={pos.symbol}
                      onClick={() => assetMeta && onSelectAsset(assetMeta)}
                      className="cursor-pointer"
                    >
                      <td>
                        <div className="font-semibold text-[var(--text-primary)]">{pos.symbol}</div>
                        {pos.strategyId && (
                          <div className="text-[10px] text-[var(--text-muted)] font-sans truncate max-w-[160px]">
                            {pos.strategyId}{pos.regime ? ` · ${pos.regime}` : ''}
                          </div>
                        )}
                      </td>
                      <td className={`font-semibold ${isLong ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'}`}>
                        {isLong ? 'LONG' : 'SHORT'}
                      </td>
                      <td className="text-right text-[var(--text-primary)]">
                        {Math.abs(pos.quantity).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </td>
                      <td className="text-right text-[var(--text-secondary)]">
                        ${pos.avgEntryPrice.toFixed(dec)}
                      </td>
                      <td className="text-right text-[var(--text-primary)] font-semibold">
                        ${pos.markPrice.toFixed(dec)}
                      </td>
                      <td className="min-w-[170px]">
                        {hasBracket ? (
                          <div className="space-y-1">
                            <svg viewBox="0 0 100 10" className="w-full h-2.5 overflow-visible" aria-label="Mark position between stop-loss and take-profit">
                              <rect x="0" y="3.5" width="100" height="3" rx="1.5" className="fill-slate-300/40 dark:fill-slate-800" />
                              <line x1={entryPosPct} y1="1" x2={entryPosPct} y2="9" stroke="#93a4b8" strokeWidth="1.2" />
                              <circle
                                cx={markPosPct}
                                cy="5"
                                r="3"
                                className={pos.unrealizedPnlUsd >= 0 ? 'fill-emerald-400' : 'fill-rose-400'}
                              />
                            </svg>
                            <div className="flex items-center justify-between text-[9.5px] text-[var(--text-muted)]">
                              <span>SL ${pos.stopPrice!.toFixed(dec)}</span>
                              <span>TP ${pos.takeProfitPrice!.toFixed(dec)}</span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">No SL/TP bracket</span>
                        )}
                      </td>
                      <td
                        className={`text-right font-semibold whitespace-nowrap ${
                          pos.unrealizedPnlUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                        }`}
                      >
                        {formatSignedUsd(pos.unrealizedPnlUsd)} ({formatSignedPct(pos.unrealizedPnlPct)})
                      </td>
                      {onClosePosition && (
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onClosePosition(pos.symbol);
                            }}
                            className="px-2.5 py-1 rounded-md border border-[var(--status-red)]/40 bg-[var(--status-red)]/10 text-[var(--status-red)] hover:bg-[var(--status-red)]/18 font-sans font-medium whitespace-nowrap"
                          >
                            Close
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div id="mcc-zone-evidence" className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* OOS Evidence Visual Calibration Gauges & Risk Gates */}
        <section
          aria-label="Out-of-Sample Statistical Evidence and Risk Vetoes"
          className="xl:col-span-7 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                  OOS Evidence (N &ge; 30) &amp; Risk Guardian Vetoes
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Visual calibration bands, sample readiness ring, gate matrix &amp; veto frequency.
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold tabular-nums ${
                  math?.calibration?.calibrationGatePassed
                    ? 'border-[var(--status-green)]/35 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                    : 'border-[var(--status-amber)]/35 bg-[var(--status-amber)]/10 text-[var(--status-amber)]'
                }`}
              >
                {math?.calibration?.calibrationGatePassed ? 'GATES CALIBRATED' : 'CALIBRATION GUARDED'}
              </span>
            </div>

            {/* Visual Row: OOS Ring + 3 Threshold Meters */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
              <div className="sm:col-span-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 flex items-center gap-3">
                <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 60 60" className="w-14 h-14 -rotate-90" aria-label="OOS sample progress ring">
                    <circle cx="30" cy="30" r={ringRadius} fill="transparent" stroke="rgba(148,163,184,0.22)" strokeWidth="5" />
                    <circle
                      cx="30"
                      cy="30"
                      r={ringRadius}
                      fill="transparent"
                      stroke={sampleSize >= 30 ? '#22c55e' : '#f59e0b'}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={oosRingOffset}
                    />
                  </svg>
                  <span className="absolute font-mono text-[12px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {sampleSize}
                  </span>
                </div>
                <div className="min-w-0 font-mono space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">OOS Sample</div>
                  <div className={`text-[12px] font-semibold ${sampleSize >= 30 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'}`}>
                    {sampleSize >= 30 ? 'READY' : `${Math.max(0, 30 - sampleSize)} needed`}
                  </div>
                  <div className="text-[9.5px] text-[var(--text-secondary)] truncate" title={String(strip?.autonomyLevel ?? '')}>
                    {strip?.autonomyLevel ?? 'L0_SHADOW_PAPER'}
                  </div>
                </div>
              </div>

              <div className="sm:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <ThresholdMeter
                  label="Calib ECE"
                  valueLabel={eceVal !== null ? eceVal.toFixed(4) : '—'}
                  value={eceVal}
                  max={0.15}
                  goodMax={0.05}
                  warnMax={0.1}
                  sublabel="Target ≤ 0.05"
                />
                <ThresholdMeter
                  label="Max PSI"
                  valueLabel={psiVal !== null ? psiVal.toFixed(3) : '—'}
                  value={psiVal}
                  max={0.5}
                  goodMax={0.1}
                  warnMax={0.25}
                  sublabel="Target ≤ 0.25"
                />
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.05em] text-[var(--text-secondary)] truncate">
                      Deflated Sharpe
                    </span>
                    <span
                      className={`font-mono text-[13px] font-semibold tabular-nums ${
                        dsrVal === null
                          ? 'text-[var(--text-muted)]'
                          : dsrVal >= 0.95
                            ? 'text-[var(--status-green)]'
                            : dsrVal >= 0.5
                              ? 'text-[var(--status-amber)]'
                              : 'text-[var(--status-red)]'
                      }`}
                    >
                      {dsrVal !== null ? dsrVal.toFixed(3) : '—'}
                    </span>
                  </div>
                  <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="w-full h-2 rounded-full overflow-hidden">
                    <rect x="0" y="0" width="100" height="6" className="fill-slate-300/40 dark:fill-slate-800" />
                    <rect
                      x="0"
                      y="0"
                      width={dsrVal !== null ? clampPct(dsrVal * 100) : 0}
                      height="6"
                      className={
                        dsrVal !== null && dsrVal >= 0.95
                          ? 'fill-emerald-500'
                          : dsrVal !== null && dsrVal >= 0.5
                            ? 'fill-amber-500'
                            : 'fill-cyan-500'
                      }
                    />
                    <line x1="95" y1="0" x2="95" y2="6" stroke="#22c55e" strokeWidth="1" />
                  </svg>
                  <div className="font-mono text-[9.5px] text-[var(--text-muted)] truncate">
                    Source: {math?.dataSource ?? marketIntel?.feedSource ?? '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Visual Gate Pass Matrix */}
            {Array.isArray(risk?.gates) && risk.gates.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono">
                {risk.gates.map((g: { gateId: string; label: string; passed: boolean; metric: string }) => (
                  <div
                    key={g.gateId}
                    className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${
                      g.passed
                        ? 'border-[var(--status-green)]/30 bg-[var(--status-green)]/6'
                        : 'border-[var(--status-red)]/40 bg-[var(--status-red)]/8'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-sans font-medium text-[var(--text-primary)] truncate">{g.label}</div>
                      <div className="text-[9.5px] text-[var(--text-muted)] truncate">{g.metric}</div>
                    </div>
                    <span className={`text-[10px] font-semibold shrink-0 ${g.passed ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'}`}>
                      {g.passed ? 'PASS' : 'VETO'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Risk Guardian Vetoes with Visual Step Frequency Bars */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                  Recent Risk Guardian Vetoes ({riskVetoes.length})
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                  {math?.liveAssetsCount ?? assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length}/
                  {math?.totalAssetsCount ?? assets.length} Live Feeds
                </span>
              </div>

              {!isAuthenticated ? (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2.5 text-[var(--text-secondary)] flex items-center justify-between gap-2">
                  <span>Sign in to inspect Risk Guardian veto audit records.</span>
                  <button
                    type="button"
                    onClick={() => openAuthModal('SIGN_IN')}
                    className="text-[var(--accent-cyan)] font-semibold whitespace-nowrap"
                  >
                    Sign In
                  </button>
                </div>
              ) : riskVetoes.length === 0 ? (
                <div className="rounded-lg border border-[var(--status-green)]/25 bg-[var(--status-green)]/6 px-3 py-2.5 text-[var(--text-secondary)] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[var(--status-green)] shrink-0" />
                  <span>Zero Risk Guardian order vetoes in recent authorization window.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Visual Veto Step Frequency Bar Chart */}
                  {vetoBreakdown.length > 0 && (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 space-y-1.5 font-mono text-[10px]">
                      {vetoBreakdown.map((item) => (
                        <div key={item.step} className="flex items-center gap-2">
                          <span className="w-32 text-[var(--text-secondary)] truncate shrink-0">{item.step}</span>
                          <svg viewBox="0 0 100 5" preserveAspectRatio="none" className="flex-1 h-2 rounded-full overflow-hidden">
                            <rect x="0" y="0" width="100" height="5" className="fill-slate-300/35 dark:fill-slate-800" />
                            <rect x="0" y="0" width={item.pct} height="5" className="fill-rose-500/85" />
                          </svg>
                          <span className="w-5 text-right text-[var(--status-red)] font-semibold tabular-nums">{item.count}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] font-mono">
                    {riskVetoes.slice(0, 3).map((veto) => (
                      <div key={veto.rejectionId} className="py-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--status-red)] font-semibold truncate text-[11px]">
                            {veto.symbol} {veto.side} · {veto.failedStep}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0 tabular-nums">
                            {veto.timestampIso ? veto.timestampIso.slice(11, 19) + 'Z' : ''}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] font-sans leading-snug">{veto.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* AACI Supervisor Health Visual Posture Ring & Interactive Plane Mosaic */}
        <section
          aria-label="AACI Supervisor Health"
          className="xl:col-span-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                  AACI Supervisor Health
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Interactive plane health mosaic &amp; multi-plane diagnostic sweep.
                </p>
              </div>
              <button
                type="button"
                disabled={mcc.supervisorBusy}
                onClick={() => void mcc.handleRunSupervisorSweep(false)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--accent-cyan)]/45 bg-[var(--accent-cyan)]/10 hover:bg-[var(--accent-cyan)]/18 text-[11px] font-mono font-semibold text-[var(--accent-cyan)] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${mcc.supervisorBusy ? 'animate-spin' : ''}`} />
                <span>{mcc.supervisorBusy ? 'Sweeping...' : 'Run Sweep'}</span>
              </button>
            </div>

            {!isAuthenticated ? (
              <div className="py-4 text-xs text-[var(--text-secondary)] flex items-center justify-between gap-3">
                <span>Sign in to view multi-plane AACI supervisor posture and trigger health sweeps.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] font-semibold whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            ) : !supervisorSummary ? (
              <div className="py-4 text-xs text-[var(--text-muted)]">
                No supervisor sweep cached yet. Run a deterministic multi-plane sweep.
              </div>
            ) : (
              <>
                {/* Visual Posture Score Ring + Verdict Readout */}
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 flex items-center gap-4">
                  <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 60 60" className="w-16 h-16 -rotate-90" aria-label="Supervisor posture score ring">
                      <circle cx="30" cy="30" r={ringRadius} fill="transparent" stroke="rgba(148,163,184,0.22)" strokeWidth="5.5" />
                      <circle
                        cx="30"
                        cy="30"
                        r={ringRadius}
                        fill="transparent"
                        stroke={
                          supervisorSummary.overallStatus === 'NOMINAL'
                            ? '#22c55e'
                            : supervisorSummary.overallStatus === 'DEGRADED'
                              ? '#f59e0b'
                              : '#ef4444'
                        }
                        strokeWidth="5.5"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={postureRingOffset}
                      />
                    </svg>
                    <span className="absolute font-mono text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {postureScore}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0 font-mono space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[13px] font-semibold ${statusColorClass(supervisorSummary.overallStatus)}`}>
                        {supervisorSummary.overallStatus}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">Posture / 100</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Probes:{' '}
                      <strong className={mcc.supervisorReport?.probesHealthy ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'}>
                        {mcc.supervisorReport?.probesHealthy ? 'HEALTHY' : 'DEGRADED'}
                      </strong>{' '}
                      · {mcc.supervisorReport?.activeAlertsCount ?? 0} Alert(s)
                    </div>
                  </div>
                </div>

                {/* Clickable Plane Status Mosaic */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
                  {supervisorSummary.planes.slice(0, 9).map((plane) => {
                    const isSelected = activePlane?.plane === plane.plane;
                    return (
                      <button
                        key={plane.plane}
                        type="button"
                        onClick={() => setSelectedPlaneId(plane.plane)}
                        className={`rounded-lg border p-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-[var(--accent-cyan)] bg-[var(--accent-cyan)]/10'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(plane.status)}`} />
                          <span className={`text-[9px] font-semibold ${statusColorClass(plane.status)}`}>
                            {plane.status}
                          </span>
                        </div>
                        <div className="text-[10px] font-semibold text-[var(--text-primary)] truncate mt-1">
                          {plane.plane.replace(/_/g, ' ')}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activePlane && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 text-[11px] space-y-0.5">
                    <div className="font-mono text-[10px] text-[var(--accent-cyan)] font-semibold">
                      {activePlane.plane.replace(/_/g, ' ')}
                    </div>
                    <div className="text-[var(--text-secondary)]">{activePlane.summary}</div>
                  </div>
                )}

                {supervisorSummary.anomalies.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                    {supervisorSummary.anomalies.slice(0, 3).map((anom) => (
                      <div key={anom.code} className="rounded-lg border border-[var(--status-amber)]/30 bg-[var(--status-amber)]/6 px-3 py-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className={`font-semibold truncate inline-flex items-center gap-1 ${anom.severity === 'CRITICAL' ? 'text-[var(--status-red)]' : 'text-[var(--status-amber)]'}`}>
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                            <span>{anom.severity} · {anom.code}</span>
                          </span>
                          <span className="text-[var(--text-muted)] shrink-0">{anom.plane}</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">{anom.message}</p>
                        <p className="text-[10px] text-[var(--accent-cyan)] leading-snug">{anom.recommendedAction}</p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {supervisorSummary && (
            <div className="pt-3 border-t border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)] flex items-center justify-between gap-2 tabular-nums">
              <span className="truncate">Captured {supervisorSummary.capturedAtEat}</span>
              <span className="shrink-0">Advisory Only</span>
            </div>
          )}
        </section>
      </div>
    </>
  );
};
