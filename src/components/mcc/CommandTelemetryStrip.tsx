import React from 'react';
import type { DeskTab } from '../../types/atlas';
import { formatSignedUsd, formatUsd } from '../../lib/formatters';
import {
  Activity,
  ArrowRight,
  Clock,
  Cpu,
  Network,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';

export interface CommandTelemetryStripProps {
  ticksPerSec: number;
  totalTicksNormalized: number;
  consolidatedEquityUsd: number;
  netPnlUsd: number;
  dominantRegime: string;
  utilityVerdict: string;
  posteriorLabel: string;
  projectionLatencyP95Ms: number | null;
  autopilotEnabled: boolean;
  openPositionsCount: number;
  workingOrdersCount: number;
  nominalDomainsCount: number;
  auditChainValid: boolean;
  connectedVenues: number;
  totalVenues: number;
  oosSampleSize: number;
  calibrationPassed: boolean;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  serverKsTripped: boolean;
  passedGates: number;
  totalGates: number;
  varUtilizationPct: number;
  grossLeverage: number;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export const CommandTelemetryStrip: React.FC<CommandTelemetryStripProps> = ({
  ticksPerSec,
  totalTicksNormalized,
  consolidatedEquityUsd,
  netPnlUsd,
  dominantRegime,
  utilityVerdict,
  posteriorLabel,
  projectionLatencyP95Ms,
  autopilotEnabled,
  openPositionsCount,
  workingOrdersCount,
  nominalDomainsCount,
  auditChainValid,
  connectedVenues,
  totalVenues,
  oosSampleSize,
  calibrationPassed,
  streamStatus,
  serverKsTripped,
  passedGates,
  totalGates,
  varUtilizationPct,
  grossLeverage,
  onNavigateTab,
}) => {
  const latencyLabel =
    projectionLatencyP95Ms !== null && Number.isFinite(projectionLatencyP95Ms)
      ? `${projectionLatencyP95Ms.toFixed(1)} ms`
      : '—';
  const feedDegraded = streamStatus !== 'CONNECTED' || connectedVenues < totalVenues;
  const domainsPct = clampPct((nominalDomainsCount / 9) * 100);
  const oosPct = clampPct((oosSampleSize / 30) * 100);
  const feedsPct = totalVenues > 0 ? clampPct((connectedVenues / totalVenues) * 100) : 0;
  const gatesPct = totalGates > 0 ? clampPct((passedGates / totalGates) * 100) : 0;
  const safeVarPct = clampPct(varUtilizationPct);
  const pnlPctOfEquity =
    consolidatedEquityUsd > 0 ? (netPnlUsd / consolidatedEquityUsd) * 100 : 0;

  return (
    <section
      id="mcc-zone-verdicts"
      aria-label="Executive System Verdicts"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 tabular-nums"
    >
      {/* 1: Consolidated Equity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
        className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md border border-[var(--brand-gold)]/30 bg-[var(--brand-gold)]/10 flex items-center justify-center shrink-0">
              {netPnlUsd >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 text-[var(--brand-gold)]" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-[var(--status-red)]" />
              )}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              Net Consolidated Equity
            </span>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0" />
        </div>
        <div className="font-mono text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight truncate">
          {formatUsd(consolidatedEquityUsd)}
        </div>
        <div className="space-y-1.5">
          <svg viewBox="0 0 100 3.5" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
            <rect x="0" y="0" width="100" height="3.5" className="fill-slate-300/50 dark:fill-slate-800" />
            <rect
              x="0"
              y="0"
              width={clampPct(Math.abs(pnlPctOfEquity) * 4 + 12)}
              height="3.5"
              className={netPnlUsd >= 0 ? 'fill-emerald-500' : 'fill-rose-500'}
            />
          </svg>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className={netPnlUsd >= 0 ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--status-red)] font-semibold'}>
              {formatSignedUsd(netPnlUsd)}
            </span>
            <span className="text-[var(--text-muted)]">
              {ticksPerSec > 0 ? `${ticksPerSec.toLocaleString()} t/s` : `${totalTicksNormalized.toLocaleString()} ticks`}
            </span>
          </div>
        </div>
      </button>

      {/* 2: Regime & Projection P95 */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('MARKET_OBSERVATORY')}
        className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md border border-[var(--accent-cyan)]/30 bg-[var(--accent-cyan)]/10 flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              Regime &amp; Projection P95
            </span>
          </div>
          <span className="font-mono text-[10px] text-[var(--status-green)] font-semibold shrink-0">
            {latencyLabel}
          </span>
        </div>
        <div className="font-mono text-[20px] font-semibold tracking-[-0.02em] text-[var(--accent-cyan)] leading-tight truncate">
          {dominantRegime}
        </div>
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] font-mono text-[10px]">
          <span className="text-[var(--text-primary)] font-semibold truncate">{utilityVerdict}</span>
          <span className="text-[var(--text-secondary)] shrink-0">{posteriorLabel}</span>
        </div>
      </button>

      {/* 3: Autopilot & OMS */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('EXECUTION_DESK')}
        className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md border border-[var(--accent-blue)]/30 bg-[var(--accent-blue)]/10 flex items-center justify-center shrink-0">
              <Cpu className="w-3.5 h-3.5 text-[var(--accent-blue)]" />
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              Autopilot &amp; OMS
            </span>
          </div>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-[var(--accent-blue)]/35 bg-[var(--accent-blue)]/10 text-[var(--accent-blue)] font-semibold shrink-0">
            PAPER
          </span>
        </div>
        <div className="font-mono text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight">
          {autopilotEnabled ? 'AUTOPILOT ON' : 'SUPERVISORY'}
        </div>
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] font-mono text-[10px]">
          <span className="text-[var(--text-secondary)]">{openPositionsCount} Open Pos</span>
          <span className="text-[var(--text-secondary)]">{workingOrdersCount} Working Orders</span>
        </div>
      </button>

      {/* 4: Event Bus & Integrity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
        className={`group min-w-0 rounded-[10px] border p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
          !auditChainValid
            ? 'atlas-critical-node bg-[var(--status-red)]/6'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md border border-[var(--accent-blue)]/30 bg-[var(--accent-blue)]/10 flex items-center justify-center shrink-0">
              <Network className="w-3.5 h-3.5 text-[var(--accent-blue)]" />
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              Event Bus &amp; Integrity
            </span>
          </div>
          <span
            className={`font-mono text-[10px] font-semibold shrink-0 ${
              auditChainValid ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
            }`}
          >
            SHA-256 {auditChainValid ? 'INTACT' : 'ALERT'}
          </span>
        </div>
        <div className="font-mono text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight">
          {nominalDomainsCount}/9 Nominal
        </div>
        <div className="space-y-1.5">
          <svg viewBox="0 0 100 3.5" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
            <rect x="0" y="0" width="100" height="3.5" className="fill-slate-300/50 dark:fill-slate-800" />
            <rect
              x="0"
              y="0"
              width={domainsPct}
              height="3.5"
              className={nominalDomainsCount >= 8 ? 'fill-emerald-500' : nominalDomainsCount >= 5 ? 'fill-amber-500' : 'fill-rose-500'}
            />
          </svg>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
            <span>Plane integrity coverage</span>
            <span>{connectedVenues}/{totalVenues} Feeds ({feedsPct.toFixed(0)}%)</span>
          </div>
        </div>
      </button>

      {/* 5: OOS Gate & Feed Link */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('QUANTITATIVE_RESEARCH')}
        className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md border border-[var(--border-strong)] bg-[var(--bg-shell)] flex items-center justify-center shrink-0">
              {feedDegraded ? (
                <Clock className="w-3.5 h-3.5 text-[var(--status-amber)]" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
              )}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              OOS Gate &amp; Feed Link
            </span>
          </div>
          <span
            className={`font-mono text-[10px] font-semibold shrink-0 ${
              streamStatus === 'CONNECTED'
                ? 'text-[var(--status-green)]'
                : streamStatus === 'RECONNECTING'
                  ? 'text-[var(--status-amber)]'
                  : 'text-[var(--status-red)]'
            }`}
          >
            {streamStatus}
          </span>
        </div>
        <div className="font-mono text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight">
          N = {oosSampleSize}
        </div>
        <div className="space-y-1.5">
          <svg viewBox="0 0 100 3.5" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
            <rect x="0" y="0" width="100" height="3.5" className="fill-slate-300/50 dark:fill-slate-800" />
            <rect
              x="0"
              y="0"
              width={oosPct}
              height="3.5"
              className={oosSampleSize >= 30 && calibrationPassed ? 'fill-emerald-500' : 'fill-amber-500'}
            />
          </svg>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span
              className={
                feedDegraded || !calibrationPassed
                  ? 'text-[var(--status-amber)] font-semibold'
                  : 'text-[var(--status-green)] font-semibold'
              }
            >
              {feedDegraded ? streamStatus : calibrationPassed ? 'CALIBRATED' : 'OOS < 30 GUARD'}
            </span>
            <span className="text-[var(--text-muted)]">Target N ≥ 30</span>
          </div>
        </div>
      </button>

      {/* 6: Risk Guardian Authority */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
        className={`group min-w-0 rounded-[10px] border p-4 text-left flex flex-col justify-between gap-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
          serverKsTripped
            ? 'atlas-critical-node bg-[var(--status-red)]/6'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                serverKsTripped
                  ? 'border-[var(--status-red)]/40 bg-[var(--status-red)]/15 text-[var(--status-red)]'
                  : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
              }`}
            >
              {serverKsTripped ? (
                <ShieldAlert className="w-3.5 h-3.5" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
              Risk Guardian Authority
            </span>
          </div>
          <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
            {grossLeverage.toFixed(2)}x Lev
          </span>
        </div>
        <div
          className={`font-mono text-[20px] font-semibold tracking-[-0.02em] leading-tight ${
            serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
          }`}
        >
          {serverKsTripped ? 'HALTED' : 'ARMED'}
        </div>
        <div className="space-y-1.5">
          <svg viewBox="0 0 100 3.5" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
            <rect x="0" y="0" width="100" height="3.5" className="fill-slate-300/50 dark:fill-slate-800" />
            <rect
              x="0"
              y="0"
              width={safeVarPct > 0 ? safeVarPct : gatesPct}
              height="3.5"
              className={
                serverKsTripped || varUtilizationPct > 85
                  ? 'fill-rose-500'
                  : varUtilizationPct > 60
                    ? 'fill-amber-500'
                    : 'fill-emerald-500'
              }
            />
          </svg>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className="text-[var(--text-primary)] font-semibold">
              {passedGates}/{totalGates} Gates Passed
            </span>
            <span className="text-[var(--text-muted)]">VaR {varUtilizationPct.toFixed(0)}%</span>
          </div>
        </div>
      </button>
    </section>
  );
};
