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
      tone: dataHealthPct >= 90 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]',
      stroke: dataHealthPct >= 90 ? 'var(--status-green-fill)' : 'var(--status-amber-fill)',
    },
    {
      label: 'WS Connected',
      pct: Math.max(0, Math.min(100, Math.round(wsConnectedPct))),
      tone: wsConnectedPct >= 90 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]',
      stroke: wsConnectedPct >= 90 ? 'var(--status-green-fill)' : 'var(--status-amber-fill)',
    },
    {
      label: 'Recon Status',
      pct: Math.max(0, Math.min(100, Math.round(reconStatusPct))),
      tone: reconStatusPct >= 90 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]',
      stroke: reconStatusPct >= 90 ? 'var(--status-green-fill)' : 'var(--status-amber-fill)',
    },
    {
      label: 'Readiness',
      pct: Math.max(0, Math.min(100, Math.round(readinessPct))),
      tone: readinessPct >= 80 ? 'text-[var(--accent-cyan)]' : 'text-[var(--accent-blue)]',
      stroke: readinessPct >= 80 ? 'var(--status-cyan-fill)' : '#5b7fb8',
    },
  ];

  // Live activity distribution counts
  const cmdCount = Math.min(6, recentCommands.length);
  const alertCount = incidents.filter((i) => !i.resolved).slice(0, 4).length;
  const auditCount = Math.min(6, auditLogs.length);
  const totalMix = Math.max(1, cmdCount + alertCount + auditCount);
  const cmdShare = (cmdCount / totalMix) * 100;
  const alertShare = (alertCount / totalMix) * 100;
  const auditShare = (auditCount / totalMix) * 100;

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
            ? 'text-[var(--status-green)]'
            : cmd.state === 'COMMAND_REJECTED'
              ? 'text-[var(--status-red)]'
              : 'text-[var(--accent-cyan)]',
      });
    }

    for (const inc of incidents.filter((i) => !i.resolved).slice(0, 4)) {
      items.push({
        id: `inc-${inc.id}`,
        kind: 'ALERT',
        time: inc.timestamp?.slice(0, 5) || 'ALERT',
        text: inc.title,
        tone: inc.severity === 'CRITICAL' ? 'text-[var(--status-red)]' : 'text-[var(--status-amber)]',
      });
    }

    for (const log of auditLogs.slice(0, 6)) {
      items.push({
        id: `aud-${log.id}`,
        kind: 'AUDIT',
        time: log.timestamp?.slice(0, 5) || 'AUDIT',
        text: `${log.action} · ${log.details}`,
        tone: 'text-[var(--accent-blue)]',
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
      className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch"
    >
      {/* Left (5 cols): System Health Gauges + Inline Utility Actions */}
      <div className="xl:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 flex flex-col justify-between">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
          <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
            System Health Dashboard
          </h2>
          <span
            className={`text-[11px] font-mono font-semibold ${
              streamStatus === 'CONNECTED'
                ? 'text-[var(--status-green)]'
                : 'text-[var(--status-amber)]'
            }`}
          >
            {streamStatus === 'CONNECTED' ? 'Live Telemetry' : streamStatus}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 py-1">
          {gauges.map((g) => {
            const offset = circumference - (g.pct / 100) * circumference;
            return (
              <div key={g.label} className="flex flex-col items-center text-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-shell)]/75 px-2 py-3 min-w-0">
                <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 56 56" className="w-14 h-14 -rotate-90" aria-hidden="true">
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke="rgba(148, 163, 184, 0.2)"
                      strokeWidth="4"
                    />
                    <circle
                      cx="28"
                      cy="28"
                      r={radius}
                      fill="transparent"
                      stroke={g.stroke}
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={offset}
                    />
                  </svg>
                  <span className={`absolute text-[11px] font-semibold font-mono tabular-nums ${g.tone}`}>
                    {g.pct}%
                  </span>
                </div>
                <span className="text-[11px] font-medium text-[var(--text-secondary)] leading-snug break-words w-full">
                  {g.label}
                </span>
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <button
            type="button"
            onClick={() => onRunAnalysis?.(selectedSymbol)}
            className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span>Run Analysis</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('PNL_FORENSICS')}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 font-medium whitespace-nowrap transition-colors"
          >
            <FileBarChart className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0" />
            <span>PnL Reports</span>
          </button>
          <button
            type="button"
            onClick={() => onExportTelemetry?.()}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 font-medium whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-blue)] shrink-0" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.('SYSTEM_ADMIN', 'SECURITY_FIREWALL')}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 font-medium whitespace-nowrap transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--brand-gold)] shrink-0" />
            <span>Control Plane</span>
          </button>
        </div>
      </div>

      {/* Right (7 cols): Interactive ATLAS Activity Feed + Mix Bar */}
      <div className="xl:col-span-7 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-3.5 flex flex-col justify-between">
        <div className="space-y-3 pb-3 border-b border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                ATLAS Activity Feed
              </h2>
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[10px]">
                {(['ALL', 'CMD', 'ALERT', 'AUDIT'] as FeedFilter[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFeedFilter(mode)}
                    className={`px-2 py-0.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                      feedFilter === mode
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border border-[var(--border-strong)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                    }`}
                  >
                    {mode === 'ALL' ? 'All' : mode === 'CMD' ? 'Cmd' : mode === 'ALERT' ? 'Alerts' : 'Audit'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
              className="text-[11px] font-mono text-[var(--status-green)] hover:underline whitespace-nowrap"
            >
              Event Chain &rarr;
            </button>
          </div>

          {/* Visual Activity Mix Bar */}
          <div className="space-y-1">
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden" aria-label="Activity breakdown bar">
              <rect x="0" y="0" width="100" height="4" className="fill-slate-300/35 dark:fill-slate-800" />
              <rect x="0" y="0" width={cmdShare} height="4" className="fill-cyan-400" />
              <rect x={cmdShare} y="0" width={alertShare} height="4" className="fill-amber-500" />
              <rect x={cmdShare + alertShare} y="0" width={auditShare} height="4" className="fill-blue-500" />
            </svg>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[9.5px] text-[var(--text-muted)] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                <span>{cmdCount} Commands</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                <span>{alertCount} Alerts</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                <span>{auditCount} Audit</span>
              </span>
            </div>
          </div>
        </div>

        {feedItems.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-[var(--text-muted)]">
            No {feedFilter === 'ALL' ? '' : `${feedFilter.toLowerCase()} `}activity recorded in the current window.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] text-xs flex-1">
            {feedItems.map((item) => (
              <li key={item.id} className="py-2.5 flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`font-mono text-[10px] font-semibold shrink-0 w-10 ${item.tone}`}>
                    {item.kind}
                  </span>
                  <span className="text-[var(--text-primary)] truncate">
                    {item.text}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums shrink-0">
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
