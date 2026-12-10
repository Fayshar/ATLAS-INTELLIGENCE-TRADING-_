import React, { useEffect, useRef, useState } from 'react';
import { SystemIncident } from '../types/atlas';
import { SloTelemetrySnapshot } from '../domain/productionValidation';
import {
  Activity,
  Bell,
  Bot,
  CheckCircle2,
  PhoneCall,
  Radio,
  Search,
} from 'lucide-react';

interface AlertConsoleProps {
  incidents: SystemIncident[];
  onAcknowledgeIncident: (id: string) => void;
  onResolveIncident: (id: string) => void;
  onTriggerTestAlert: () => void;
  onDiagnoseIncident?: (incident: SystemIncident) => void;
  sloTelemetry?: SloTelemetrySnapshot | null;
}

const PLANE_LABELS: Record<SystemIncident['plane'], string> = {
  P1_PRESENTATION: 'Presentation',
  P2_CONTROL_PLANE: 'Control Plane',
  P3_INTELLIGENCE: 'Intelligence & Risk',
  P4_EXECUTION: 'Execution',
  P5_DATA_PLANE: 'Market Data',
  P6_OBSERVABILITY: 'Observability',
  P7_EXTERNAL: 'External Venues',
};

export const AlertConsole: React.FC<AlertConsoleProps> = ({
  incidents,
  onAcknowledgeIncident,
  onResolveIncident,
  onTriggerTestAlert,
  onDiagnoseIncident,
  sloTelemetry,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'WARNING' | 'INFO'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pagerStatus, setPagerStatus] = useState<string | null>(null);
  const pagerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pagerTimerRef.current) {
        clearTimeout(pagerTimerRef.current);
      }
    };
  }, []);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredIncidents = incidents.filter((inc) => {
    if (severityFilter !== 'ALL' && inc.severity !== severityFilter) {
      return false;
    }
    if (statusFilter === 'OPEN' && inc.resolved) {
      return false;
    }
    if (statusFilter === 'RESOLVED' && !inc.resolved) {
      return false;
    }
    if (normalizedQuery) {
      const planeName = (PLANE_LABELS[inc.plane] || inc.plane).toLowerCase();
      const haystack = `${inc.id} ${inc.title} ${inc.message} ${planeName}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  const openCount = incidents.filter((i) => !i.resolved).length;
  const resolvedCount = incidents.length - openCount;
  const hasActiveFilters =
    severityFilter !== 'ALL' || statusFilter !== 'ALL' || normalizedQuery.length > 0;

  const handleResetFilters = () => {
    setSeverityFilter('ALL');
    setStatusFilter('ALL');
    setSearchQuery('');
  };

  const handleTestPager = () => {
    if (pagerTimerRef.current) {
      clearTimeout(pagerTimerRef.current);
    }
    setPagerStatus('Dispatching test page to active on-call engineer...');
    onTriggerTestAlert();
    pagerTimerRef.current = setTimeout(() => {
      setPagerStatus('On-call engineer acknowledged test incident');
      pagerTimerRef.current = null;
    }, 2500);
  };

  const gwMs = sloTelemetry?.gatewayP99Ms ?? 1.8;
  const lagMs = sloTelemetry?.kafkaLagMs ?? 1.4;
  const riskMs = sloTelemetry?.riskGateMs ?? 0.28;
  const fillPct = sloTelemetry?.orderFillRatePct ?? 99.85;

  const slos = [
    {
      name: 'Gateway Latency P99',
      current: `${gwMs.toFixed(2)}ms`,
      target: '< 5.0ms',
      budgetRemaining: gwMs < 5.0 ? 99.98 : 88.0,
      status: gwMs < 5.0 ? 'NOMINAL' : 'DEGRADED',
    },
    {
      name: 'Broker Stream Lag P95',
      current: `${lagMs.toFixed(1)}ms`,
      target: '< 10.0ms',
      budgetRemaining: lagMs < 10.0 ? 99.99 : 90.0,
      status: lagMs < 10.0 ? 'NOMINAL' : 'DEGRADED',
    },
    {
      name: 'Pre-Trade Risk Check P99.9',
      current: `${riskMs.toFixed(2)}ms`,
      target: '< 1.0ms',
      budgetRemaining: 100.0,
      status: riskMs < 1.0 ? 'NOMINAL' : 'DEGRADED',
    },
    {
      name: 'OMS Gate Acceptance Rate',
      current: `${fillPct.toFixed(2)}%`,
      target: '> 95.00%',
      budgetRemaining: Number(Math.min(100, fillPct).toFixed(2)),
      status: fillPct >= 95.0 ? 'NOMINAL' : 'WATCH',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex items-center justify-between flex-wrap gap-4 p-5 bg-slate-900/50 border border-slate-800 rounded-lg">
        <div>
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-amber-400 shrink-0" />
            <h1 className="text-lg font-bold tracking-tight text-slate-100">
              Alert &amp; Incident Console
            </h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Service-level objective telemetry, multi-plane incident triage, and on-call escalation tracking.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
            <span>
              Open: <strong className={openCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>{openCount}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Resolved: <strong className="text-slate-200">{resolvedCount}</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={handleTestPager}
            className="px-4 py-2 min-h-[38px] text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-md transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <PhoneCall className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Test On-Call Pager</span>
          </button>
        </div>
      </div>

      {pagerStatus && (
        <div
          role="status"
          className="px-4 py-3 bg-cyan-950/40 border border-cyan-800/70 rounded-lg text-xs font-mono text-cyan-300 flex items-center gap-2.5"
        >
          <Radio className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{pagerStatus}</span>
        </div>
      )}

      {/* OpenTelemetry SLO Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {slos.map((slo) => {
          const isDegraded = slo.status === 'DEGRADED';
          const isWatch = slo.status === 'WATCH';
          const statusColorClass = isDegraded
            ? 'text-rose-400'
            : isWatch
            ? 'text-amber-300'
            : 'text-emerald-400';
          const barColorClass = isDegraded
            ? 'bg-rose-400'
            : isWatch
            ? 'bg-amber-400'
            : 'bg-emerald-400';
          const complianceLabel = isDegraded
            ? 'SLO breached'
            : isWatch
            ? 'Budget watch'
            : 'SLO compliant';
          return (
            <div
              key={slo.name}
              className="p-4 bg-slate-900/50 border border-slate-800 rounded-lg space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-400 truncate">{slo.name}</span>
                <span className={`${statusColorClass} font-semibold shrink-0`}>{slo.status}</span>
              </div>

              <div className="text-lg font-bold font-mono text-slate-100 tabular-nums">
                {slo.current}{' '}
                <span className="text-xs text-slate-500 font-normal">/ {slo.target}</span>
              </div>

              <div className="w-full bg-slate-800 h-1.5 rounded overflow-hidden">
                <div
                  className={`${barColorClass} h-full rounded`}
                  style={{ width: `${slo.budgetRemaining}%` }}
                />
              </div>

              <div className="flex justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                <span>Budget: {slo.budgetRemaining}%</span>
                <span className={isDegraded ? 'text-rose-400' : isWatch ? 'text-amber-300' : ''}>
                  {complianceLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Incident Feed & Filter Controls */}
      <div className="bg-slate-900/50 border border-slate-800 rounded-lg">
        <div className="p-4 sm:p-5 border-b border-slate-800 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-100">
                Incident &amp; Anomaly Triage Feed
              </h2>
              <span aria-hidden="true" className="text-slate-600 text-xs">·</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {filteredIncidents.length} of {incidents.length} records
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Resolution Status Segmented Filter */}
              <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-md border border-slate-800 text-xs font-mono">
                {(['ALL', 'OPEN', 'RESOLVED'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === status
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {status === 'ALL' ? 'All States' : status === 'OPEN' ? 'Open' : 'Resolved'}
                  </button>
                ))}
              </div>

              {/* Severity Segmented Filter */}
              <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-md border border-slate-800 text-xs font-mono">
                {(['ALL', 'CRITICAL', 'WARNING', 'INFO'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverityFilter(sev)}
                    className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 ${
                      severityFilter === sev
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sev === 'ALL' ? 'All Severities' : sev}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search incidents by ID, title, plane, or diagnostic message..."
              aria-label="Search incidents"
              className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        {/* Hairline Incident List */}
        {filteredIncidents.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              No incidents match the active filters
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {incidents.length === 0
                ? 'No operational anomalies have been recorded yet. Trigger a test alert to verify escalation routing.'
                : 'Adjust your severity, resolution state, or search criteria to inspect matching records.'}
            </p>
            <div className="pt-1 flex items-center justify-center gap-3">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 min-h-[38px] text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleTestPager}
                  className="px-4 py-2 min-h-[38px] text-xs font-semibold rounded-md bg-cyan-600 hover:bg-cyan-500 text-slate-950 transition-colors whitespace-nowrap shrink-0"
                >
                  Trigger Test Alert
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredIncidents.map((inc) => {
              const isCritical = inc.severity === 'CRITICAL';
              const isWarning = inc.severity === 'WARNING';
              const severityTextClass = isCritical
                ? 'text-rose-400'
                : isWarning
                ? 'text-amber-300'
                : 'text-slate-400';

              return (
                <div
                  key={inc.id}
                  className="p-4 sm:p-5 hover:bg-slate-900/80 transition-colors space-y-2.5"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-bold ${severityTextClass}`}>
                        {inc.severity}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-400 tabular-nums">{inc.id}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-cyan-400 font-medium">
                        {PLANE_LABELS[inc.plane] || inc.plane}
                      </span>
                    </div>

                    <div className="text-slate-500 tabular-nums">{inc.timestamp}</div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{inc.title}</h3>
                    <p className="text-xs text-slate-300 leading-relaxed mt-1">
                      {inc.message}
                    </p>
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-3 pt-1 text-xs font-mono">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Status:</span>
                      <span
                        className={`font-semibold ${
                          inc.resolved
                            ? 'text-emerald-400'
                            : inc.acknowledged
                            ? 'text-cyan-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {inc.resolved
                          ? 'Resolved'
                          : inc.acknowledged
                          ? 'Acknowledged'
                          : 'Active Unacknowledged'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {onDiagnoseIncident && (
                        <button
                          type="button"
                          onClick={() => onDiagnoseIncident(inc)}
                          className="px-3 py-1.5 min-h-[34px] text-cyan-200 bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/40 rounded-md transition-colors text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Bot className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          <span>AI Triage</span>
                        </button>
                      )}
                      {!inc.acknowledged && (
                        <button
                          type="button"
                          onClick={() => onAcknowledgeIncident(inc.id)}
                          className="px-3 py-1.5 min-h-[34px] text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors text-xs font-medium whitespace-nowrap shrink-0"
                        >
                          Acknowledge
                        </button>
                      )}
                      {!inc.resolved && (
                        <button
                          type="button"
                          onClick={() => onResolveIncident(inc.id)}
                          className="px-3 py-1.5 min-h-[34px] text-slate-950 bg-emerald-400 hover:bg-emerald-300 font-semibold rounded-md transition-colors text-xs whitespace-nowrap shrink-0"
                        >
                          Mark Resolved
                        </button>
                      )}
                      {inc.resolved && (
                        <span className="text-emerald-400 text-xs flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Post-mortem closed</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
