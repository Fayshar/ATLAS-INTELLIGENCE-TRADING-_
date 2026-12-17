import React from 'react';
import type { AuditRecord, DeskTab, SystemIncident } from '../../types/atlas';
import type { MccCommandRecord } from '../../domain/mccTelemetry';
import { EADI_PRIMARY_MODULES } from '../../domain/architectureSpecsCatalog';
import {
  ArrowRight,
  Download,
  FileBarChart,
  Play,
  Settings,
} from 'lucide-react';

export interface CommandBottomCockpitRowProps {
  dataHealthPct: number;
  wsConnectedPct: number;
  reconStatusPct: number;
  readinessPct: number;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  selectedSymbol: string;
  auditLogs: AuditRecord[];
  incidents: SystemIncident[];
  recentCommands: MccCommandRecord[];
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
  onRunAnalysis?: (symbol: string) => void;
  onExportTelemetry?: () => void;
}

interface GaugeSpec {
  label: string;
  pct: number;
  tone: string;
  stroke: string;
}

export const CommandBottomCockpitRow: React.FC<CommandBottomCockpitRowProps> = ({
  dataHealthPct,
  wsConnectedPct,
  reconStatusPct,
  readinessPct,
  streamStatus,
  selectedSymbol,
  auditLogs,
  incidents,
  recentCommands,
  onNavigateTab,
  onRunAnalysis,
  onExportTelemetry,
}) => {
  const gauges: GaugeSpec[] = [
    {
      label: 'Data Health',
      pct: Math.max(0, Math.min(100, Math.round(dataHealthPct))),
      tone: dataHealthPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500',
      stroke: dataHealthPct >= 90 ? '#10b981' : '#f59e0b',
    },
    {
      label: 'WS Connected',
      pct: Math.max(0, Math.min(100, Math.round(wsConnectedPct))),
      tone: wsConnectedPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500',
      stroke: wsConnectedPct >= 90 ? '#10b981' : '#f59e0b',
    },
    {
      label: 'Recon Status',
      pct: Math.max(0, Math.min(100, Math.round(reconStatusPct))),
      tone: reconStatusPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500',
      stroke: reconStatusPct >= 90 ? '#10b981' : '#f59e0b',
    },
    {
      label: 'Readiness',
      pct: Math.max(0, Math.min(100, Math.round(readinessPct))),
      tone: readinessPct >= 80 ? 'text-cyan-600 dark:text-cyan-300' : 'text-amber-500',
      stroke: readinessPct >= 80 ? '#06b6d4' : '#f59e0b',
    },
  ];

  // Unified real-time activity feed (non-synthetic records only)
  const feedItems = React.useMemo(() => {
    const items: Array<{ id: string; time: string; text: string; color: string }> = [];

    for (const cmd of recentCommands.slice(0, 3)) {
      items.push({
        id: `cmd-${cmd.commandId}`,
        time: cmd.acceptedAtEat ? cmd.acceptedAtEat.slice(11, 16) : 'LIVE',
        text: `${cmd.commandType} · ${cmd.state.replace('COMMAND_', '')}`,
        color:
          cmd.state === 'COMMAND_COMPLETED'
            ? 'bg-emerald-400'
            : cmd.state === 'COMMAND_REJECTED'
            ? 'bg-rose-400'
            : 'bg-cyan-400',
      });
    }

    for (const inc of incidents.filter((i) => !i.resolved).slice(0, 2)) {
      items.push({
        id: `inc-${inc.id}`,
        time: inc.timestamp?.slice(0, 5) || 'ALERT',
        text: inc.title,
        color: inc.severity === 'CRITICAL' ? 'bg-rose-400' : 'bg-amber-400',
      });
    }

    for (const log of auditLogs.slice(0, 5)) {
      items.push({
        id: `aud-${log.id}`,
        time: log.timestamp?.slice(0, 5) || 'AUDIT',
        text: `${log.action} · ${log.details}`,
        color: 'bg-indigo-400',
      });
    }

    return items.slice(0, 5);
  }, [recentCommands, incidents, auditLogs]);

  const radius = 22;
  const circumference = 2 * Math.PI * radius;

  return (
    <section
      aria-label="System Health, Activity Feed, Workspaces and Quick Actions"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4 items-stretch"
    >
      {/* Column 1 (3 cols): System Health Dashboard */}
      <div className="xl:col-span-3 atlas-glass-panel rounded-xl p-4 space-y-3 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            System Health Dashboard
          </h2>
          <span
            className={`text-[11px] font-mono font-semibold ${
              streamStatus === 'CONNECTED'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-300'
            }`}
          >
            {streamStatus === 'CONNECTED' ? 'Live' : streamStatus}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 pt-1">
          {gauges.map((g) => {
            const offset = circumference - (g.pct / 100) * circumference;
            return (
              <div key={g.label} className="flex flex-col items-center text-center gap-1.5">
                <div className="relative w-14 h-14 flex items-center justify-center">
                  <svg viewBox="0 0 56 56" className="w-14 h-14 -rotate-90" aria-hidden="true">
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke="rgba(148, 163, 184, 0.2)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke={g.stroke}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={offset}
                    />
                  </svg>
                  <span className={`absolute text-[11px] font-bold font-mono tabular-nums ${g.tone}`}>
                    {g.pct}%
                  </span>
                </div>
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300 leading-tight">
                  {g.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Column 2 (4 cols): ATLAS Activity Feed */}
      <div className="xl:col-span-4 atlas-glass-panel rounded-xl p-4 space-y-2.5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            ATLAS Activity Feed
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
            className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
          >
            Real-Time
          </button>
        </div>

        {feedItems.length === 0 ? (
          <div className="p-3 rounded-lg atlas-recessed-surface text-xs text-slate-400">
            No activity recorded yet in current session.
          </div>
        ) : (
          <ul className="space-y-1.5 text-xs">
            {feedItems.map((item) => (
              <li key={item.id} className="flex items-start gap-2 min-w-0">
                <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${item.color}`} aria-hidden="true" />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {item.time}
                </span>
                <span className="text-[11px] text-slate-700 dark:text-slate-200 truncate">
                  {item.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Column 3 (3 cols): Active EADI Workspaces */}
      <div className="xl:col-span-3 atlas-glass-panel rounded-xl p-4 space-y-2.5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Active Workspaces <span className="text-slate-400 font-mono text-xs">({EADI_PRIMARY_MODULES.length})</span>
          </h2>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('SYSTEM_ADMIN', 'CAPABILITY_REGISTRY')}
              className="text-[11px] font-medium text-cyan-600 dark:text-cyan-300 hover:underline flex items-center gap-0.5 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <ul className="space-y-1 text-xs">
          {EADI_PRIMARY_MODULES.slice(0, 5).map((mod) => (
            <li key={mod.moduleNumber}>
              <button
                type="button"
                onClick={() => onNavigateTab?.(mod.mappedDeskTabs[0])}
                className="w-full flex items-center gap-2 px-2 py-1 rounded-md hover:bg-white/[0.05] text-left transition-colors"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  EADI-{String(mod.moduleNumber).padStart(2, '0')}
                </span>
                <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                  {mod.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Column 4 (2 cols): Quick Actions */}
      <div className="xl:col-span-2 atlas-glass-panel rounded-xl p-4 space-y-2.5 flex flex-col justify-between">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
          Quick Actions
        </h2>

        <div className="grid grid-cols-2 xl:grid-cols-1 gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => onRunAnalysis?.(selectedSymbol)}
            className="atlas-tile-emerald px-3 py-1.5 rounded-lg flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-200 hover:brightness-110 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>Run Analysis</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('PNL_FORENSICS')}
            className="atlas-tile-violet px-3 py-1.5 rounded-lg flex items-center gap-2 font-semibold text-violet-700 dark:text-violet-200 hover:brightness-110 whitespace-nowrap"
          >
            <FileBarChart className="w-3.5 h-3.5 shrink-0" />
            <span>View Reports</span>
          </button>
          <button
            type="button"
            onClick={() => onExportTelemetry?.()}
            className="atlas-tile-amber px-3 py-1.5 rounded-lg flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-200 hover:brightness-110 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export Data</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('SYSTEM_ADMIN', 'SECURITY_FIREWALL')}
            className="atlas-tile-cyan px-3 py-1.5 rounded-lg flex items-center gap-2 font-semibold text-cyan-700 dark:text-cyan-200 hover:brightness-110 whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>System Settings</span>
          </button>
        </div>
      </div>
    </section>
  );
};
