import React, { useMemo, useState } from 'react';
import type { AuditRecord, DeskTab, SystemIncident } from '../../types/atlas';
import type { MccCommandRecord } from '../../domain/mccTelemetry';
import {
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

type FeedFilter = 'ALL' | 'CMD' | 'ALERT' | 'AUDIT';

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
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('ALL');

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
      tone: readinessPct >= 80 ? 'text-blue-700 dark:text-blue-300' : 'text-blue-600',
      stroke: readinessPct >= 80 ? '#3b82f6' : '#2563eb',
    },
  ];

  // Unified real-time activity feed (non-synthetic records only)
  const feedItems = useMemo(() => {
    const items: Array<{ id: string; kind: Exclude<FeedFilter, 'ALL'>; time: string; text: string; tone: string }> = [];

    for (const cmd of recentCommands.slice(0, 6)) {
      items.push({
        id: `cmd-${cmd.commandId}`,
        kind: 'CMD',
        time: cmd.acceptedAtEat ? cmd.acceptedAtEat.slice(11, 16) : 'LIVE',
        text: `${cmd.commandType} · ${cmd.state.replace('COMMAND_', '')}`,
        tone:
          cmd.state === 'COMMAND_COMPLETED'
            ? 'text-emerald-600 dark:text-emerald-400'
            : cmd.state === 'COMMAND_REJECTED'
            ? 'text-rose-600 dark:text-rose-400'
            : 'text-blue-700 dark:text-blue-300',
      });
    }

    for (const inc of incidents.filter((i) => !i.resolved).slice(0, 4)) {
      items.push({
        id: `inc-${inc.id}`,
        kind: 'ALERT',
        time: inc.timestamp?.slice(0, 5) || 'ALERT',
        text: inc.title,
        tone: inc.severity === 'CRITICAL' ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-300',
      });
    }

    for (const log of auditLogs.slice(0, 6)) {
      items.push({
        id: `aud-${log.id}`,
        kind: 'AUDIT',
        time: log.timestamp?.slice(0, 5) || 'AUDIT',
        text: `${log.action} · ${log.details}`,
        tone: 'text-blue-700 dark:text-blue-300',
      });
    }

    return items
      .filter((item) => feedFilter === 'ALL' || item.kind === feedFilter)
      .slice(0, 6);
  }, [recentCommands, incidents, auditLogs, feedFilter]);

  const radius = 22;
  const circumference = 2 * Math.PI * radius;

  return (
    <section
      aria-label="System Health, Quick Desk Tools and Activity Feed"
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch"
    >
      {/* Left (5 cols): System Health Gauges + Inline Utility Actions */}
      <div className="xl:col-span-5 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700/60">
          <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
            System Health Dashboard
          </h2>
          <span
            className={`text-[11px] font-mono font-semibold ${
              streamStatus === 'CONNECTED'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-blue-600 dark:text-blue-300'
            }`}
          >
            {streamStatus === 'CONNECTED' ? 'Live Telemetry' : streamStatus}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-1.5">
          {gauges.map((g) => {
            const offset = circumference - (g.pct / 100) * circumference;
            return (
              <div key={g.label} className="flex flex-col items-center text-center gap-2">
                <div className="relative w-16 h-16 flex items-center justify-center">
                  <svg viewBox="0 0 56 56" className="w-16 h-16 -rotate-90" aria-hidden="true">
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke="rgba(148, 163, 154, 0.2)"
                      strokeWidth="4.5"
                    />
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke={g.stroke}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={offset}
                    />
                  </svg>
                  <span className={`absolute text-xs font-bold font-mono tabular-nums ${g.tone}`}>
                    {g.pct}%
                  </span>
                </div>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-tight">
                  {g.label}
                </span>
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onRunAnalysis?.(selectedSymbol)}
            className="px-3 py-1.5 rounded-md atlas-btn-primary font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>Run Analysis</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('PNL_FORENSICS')}
            className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-blue-500/25 text-slate-700 dark:text-slate-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
          >
            <FileBarChart className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
            <span>PnL Reports</span>
          </button>
          <button
            type="button"
            onClick={() => onExportTelemetry?.()}
            className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-blue-500/25 text-slate-700 dark:text-slate-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>Export Snapshot</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('SYSTEM_ADMIN', 'SECURITY_FIREWALL')}
            className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-blue-500/25 text-slate-700 dark:text-slate-200 hover:border-blue-500/50 inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
            <span>Control Plane</span>
          </button>
        </div>
      </div>

      {/* Right (7 cols): Interactive ATLAS Activity Feed */}
      <div className="xl:col-span-7 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4 flex flex-col justify-between">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-700/60">
          <div className="flex items-center gap-3">
            <h2 className="atlas-section-title text-slate-900 dark:text-slate-50">
              ATLAS Activity Feed
            </h2>
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg atlas-segmented-group text-[11px]">
              {(['ALL', 'CMD', 'ALERT', 'AUDIT'] as FeedFilter[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFeedFilter(mode)}
                  className={`px-2.5 py-0.5 rounded-md font-medium whitespace-nowrap ${
                    feedFilter === mode
                      ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/40'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {mode === 'ALL' ? 'All' : mode === 'CMD' ? 'Commands' : mode === 'ALERT' ? 'Alerts' : 'Audit'}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
            className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
          >
            Event Chain &rarr;
          </button>
        </div>

        {feedItems.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">
            No {feedFilter === 'ALL' ? '' : `${feedFilter.toLowerCase()} `}activity recorded in the current window.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
            {feedItems.map((item) => (
              <li key={item.id} className="py-2.5 flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`font-mono text-[10px] font-bold shrink-0 w-10 ${item.tone}`}>
                    {item.kind}
                  </span>
                  <span className="text-slate-700 dark:text-slate-200 truncate">
                    {item.text}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  {item.time}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
