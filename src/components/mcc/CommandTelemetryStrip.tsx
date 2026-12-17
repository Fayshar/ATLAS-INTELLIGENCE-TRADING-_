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
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 tabular-nums"
    >
      {/* Tile 1 (Blue): Feed Throughput & Consolidated Equity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
        className="atlas-tile-blue rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-blue-500/15 text-blue-500 dark:text-blue-300 shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              Net Consolidated Equity
            </div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {formatUsd(consolidatedEquityUsd)}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-blue-500/15">
          <span className={netPnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
            {netPnlUsd >= 0 ? '+' : ''}{formatUsd(netPnlUsd)}
          </span>
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {ticksPerSec > 0 ? `${ticksPerSec.toLocaleString()} t/s` : `${totalTicksNormalized.toLocaleString()} ticks`}
          </span>
        </div>
      </button>

      {/* Tile 2 (Emerald): Signal, Regime & Projection P95 */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('MARKET_OBSERVATORY')}
        className="atlas-tile-emerald rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              Regime &amp; Projection P95
            </div>
            <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 tracking-tight truncate">
              {dominantRegime}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-emerald-500/15">
          <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">
            {utilityVerdict} · {posteriorLabel}
          </span>
          <span className="text-emerald-600 dark:text-emerald-400 shrink-0">{latencyLabel}</span>
        </div>
      </button>

      {/* Tile 3 (Violet): Autopilot & OMS */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('EXECUTION_DESK')}
        className="atlas-tile-violet rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300 shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              Autopilot &amp; OMS
            </div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {autopilotEnabled ? 'AUTOPILOT ON' : 'SUPERVISORY'}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-violet-500/15">
          <span className="text-slate-600 dark:text-slate-300">
            {openPositionsCount} Pos · {workingOrdersCount} Working
          </span>
          <span className="text-violet-600 dark:text-violet-300 font-semibold">PAPER</span>
        </div>
      </button>

      {/* Tile 4 (Cyan): System & Event Bus Integrity */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
        className="atlas-tile-cyan rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 shrink-0">
            <Network className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              Event Bus &amp; Integrity
            </div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {nominalDomainsCount}/9 Nominal
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-cyan-500/15">
          <span className={auditChainValid ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
            SHA-256 {auditChainValid ? 'INTACT' : 'ALERT'}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {connectedVenues}/{totalVenues} Feeds
          </span>
        </div>
      </button>

      {/* Tile 5 (Amber when guarded/degraded, Blue/Cyan when nominal): OOS Calibration & Feed Freshness */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('QUANTITATIVE_RESEARCH')}
        className={`${feedDegraded || !calibrationPassed ? 'atlas-tile-amber' : 'atlas-tile-blue'} rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
      >
        <div className="flex items-start justify-between gap-2">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              feedDegraded || !calibrationPassed
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
            }`}
          >
            {feedDegraded ? <Clock className="w-4 h-4" /> : <Activity className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              OOS Gate &amp; Feed Link
            </div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              N = {oosSampleSize}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-amber-500/15">
          <span
            className={
              feedDegraded
                ? 'text-amber-700 dark:text-amber-300 font-semibold'
                : calibrationPassed
                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                : 'text-amber-700 dark:text-amber-300 font-semibold'
            }
          >
            {feedDegraded ? streamStatus : calibrationPassed ? 'CALIBRATED' : 'OOS < 30 GUARD'}
          </span>
          <span className="text-slate-500 dark:text-slate-400">{streamStatus}</span>
        </div>
      </button>

      {/* Tile 6 (Emerald ARMED / Rose HALTED): Risk Guardian Authority Gate */}
      <button
        type="button"
        onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
        className={`${serverKsTripped ? 'atlas-tile-rose' : 'atlas-tile-emerald'} rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
      >
        <div className="flex items-start justify-between gap-2">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              serverKsTripped
                ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {serverKsTripped ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-300 truncate">
              Risk Guardian Authority
            </div>
            <div
              className={`text-lg font-bold font-mono tracking-tight truncate ${
                serverKsTripped
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {serverKsTripped ? 'HALTED' : 'ARMED'}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-emerald-500/15">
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
