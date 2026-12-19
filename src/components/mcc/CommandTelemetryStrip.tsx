import React from 'react';
import type { DeskTab } from '../../types/atlas';
import { formatUsd } from '../../lib/formatters';
import {
  Activity,
  Clock,
  Cpu,
  Network,
  ShieldAlert,
  ShieldCheck,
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

  return (
    <section
      id="mcc-zone-verdicts"
      aria-label="Executive System Verdicts"
      className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-200 dark:bg-slate-700/60 tabular-nums"
    >
      {/* 1: Consolidated Equity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Net Consolidated Equity</span>
          <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
        </div>
        <div className="atlas-kpi-value text-[19px] text-slate-900 dark:text-slate-50 break-words">
          {formatUsd(consolidatedEquityUsd)}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span className={netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
            {netPnlUsd >= 0 ? '+' : ''}{formatUsd(netPnlUsd)}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {ticksPerSec > 0 ? `${ticksPerSec.toLocaleString()} t/s` : `${totalTicksNormalized.toLocaleString()} ticks`}
          </span>
        </div>
      </button>

      {/* 2: Regime & Projection P95 */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('MARKET_OBSERVATORY')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Regime &amp; Projection P95</span>
          <Zap className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        </div>
        <div className="atlas-kpi-value text-[19px] text-emerald-700 dark:text-emerald-400 break-words">
          {dominantRegime}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span className="text-slate-700 dark:text-slate-200 font-semibold">
            {utilityVerdict} · {posteriorLabel}
          </span>
          <span className="text-emerald-600 dark:text-emerald-400 shrink-0">{latencyLabel}</span>
        </div>
      </button>

      {/* 3: Autopilot & OMS */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('EXECUTION_DESK')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Autopilot &amp; OMS</span>
          <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
        </div>
        <div className="atlas-kpi-value text-[19px] text-slate-900 dark:text-slate-50 break-words">
          {autopilotEnabled ? 'AUTOPILOT ON' : 'SUPERVISORY'}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span className="text-slate-600 dark:text-slate-300">
            {openPositionsCount} Pos · {workingOrdersCount} Working
          </span>
          <span className="text-blue-700 dark:text-blue-400 font-semibold">PAPER</span>
        </div>
      </button>

      {/* 4: Event Bus & Integrity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Event Bus &amp; Integrity</span>
          <Network className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
        </div>
        <div className="atlas-kpi-value text-[19px] text-slate-900 dark:text-slate-50 break-words">
          {nominalDomainsCount}/9 Nominal
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span className={auditChainValid ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
            SHA-256 {auditChainValid ? 'INTACT' : 'ALERT'}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {connectedVenues}/{totalVenues} Feeds
          </span>
        </div>
      </button>

      {/* 5: OOS Gate & Feed Link */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('QUANTITATIVE_RESEARCH')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>OOS Gate &amp; Feed Link</span>
          {feedDegraded ? (
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          ) : (
            <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          )}
        </div>
        <div className="atlas-kpi-value text-[19px] text-slate-900 dark:text-slate-50 break-words">
          N = {oosSampleSize}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span
            className={
              feedDegraded
                ? 'text-amber-600 dark:text-amber-400 font-semibold'
                : calibrationPassed
                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                : 'text-amber-600 dark:text-amber-400 font-semibold'
            }
          >
            {feedDegraded ? streamStatus : calibrationPassed ? 'CALIBRATED' : 'OOS < 30 GUARD'}
          </span>
          <span className="text-slate-500 dark:text-slate-400">{streamStatus}</span>
        </div>
      </button>

      {/* 6: Risk Guardian Authority */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
        className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>Risk Guardian Authority</span>
          {serverKsTripped ? (
            <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          )}
        </div>
        <div
          className={`atlas-kpi-value text-[19px] break-words ${
            serverKsTripped
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {serverKsTripped ? 'HALTED' : 'ARMED'}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono">
          <span className="text-slate-700 dark:text-slate-200 font-semibold">
            {passedGates}/{totalGates} Gates Passed
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            VaR {varUtilizationPct.toFixed(0)}% · {grossLeverage.toFixed(2)}x
          </span>
        </div>
      </button>
    </section>
  );
};
