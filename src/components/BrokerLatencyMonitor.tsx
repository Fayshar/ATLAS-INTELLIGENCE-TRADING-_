import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gauge,
  RefreshCw,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export type LatencyMonitorScope = 'ENABLED' | 'PROBED';

export type LatencyBottleneckSeverity = 'NOMINAL' | 'ELEVATED' | 'BOTTLENECK' | 'UNKNOWN';

export interface LatencyHistoryPoint {
  timestampIso: string;
  latencyMs: number;
  connectionStatus: string;
  probeMode?: 'AUTHENTICATED' | 'PUBLIC_PING' | 'ERROR';
}

export interface LatencyMonitorProvider {
  providerId: string;
  displayName: string;
  enabled: boolean;
  configured: boolean;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  endpointHost: string;
  connectionStatus: string;
  verifiedForRouting: boolean;
  lastValidatedAtIso: string | null;
  lastLatencyMs: number | null;
  avgLatencyMs?: number | null;
  p95LatencyMs?: number | null;
  maxLatencyMs?: number | null;
  bottleneckSeverity?: LatencyBottleneckSeverity;
  latencyHistory?: LatencyHistoryPoint[];
}

interface BrokerLatencyMonitorProps {
  enabledProviders: LatencyMonitorProvider[];
  allProviders: LatencyMonitorProvider[];
  verifying?: boolean;
  checkedAtIso?: string;
  onMeasureLatency: (scope: LatencyMonitorScope) => void;
}

const ELEVATED_SLA_MS = 150;
const BOTTLENECK_SLA_MS = 400;

export function resolveLatencySeverity(
  latencyMs: number | null | undefined,
  connectionStatus?: string
): LatencyBottleneckSeverity {
  if (connectionStatus === 'ERROR') {
    return 'BOTTLENECK';
  }
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs)) {
    return 'UNKNOWN';
  }
  if (latencyMs > BOTTLENECK_SLA_MS) {
    return 'BOTTLENECK';
  }
  if (latencyMs >= ELEVATED_SLA_MS) {
    return 'ELEVATED';
  }
  return 'NOMINAL';
}

function getSeverityVisual(severity: LatencyBottleneckSeverity) {
  switch (severity) {
    case 'BOTTLENECK':
      return {
        label: 'Execution Bottleneck',
        shortLabel: 'Bottleneck (>400ms)',
        fill: '#f43f5e',
        textClass: 'text-rose-400',
        borderClass: 'border-rose-800/80',
        bgClass: 'bg-rose-950/30',
        Icon: AlertTriangle,
      };
    case 'ELEVATED':
      return {
        label: 'Elevated RTT',
        shortLabel: 'Elevated (150-400ms)',
        fill: '#f59e0b',
        textClass: 'text-blue-300',
        borderClass: 'border-blue-800/80',
        bgClass: 'bg-blue-950/20',
        Icon: Clock,
      };
    case 'NOMINAL':
      return {
        label: 'Nominal Execution',
        shortLabel: 'Nominal (<150ms)',
        fill: '#10b981',
        textClass: 'text-emerald-400',
        borderClass: 'border-emerald-800/70',
        bgClass: 'bg-emerald-950/20',
        Icon: CheckCircle2,
      };
    case 'UNKNOWN':
    default:
      return {
        label: 'Awaiting Probe',
        shortLabel: 'Unmeasured',
        fill: '#64748b',
        textClass: 'text-slate-400',
        borderClass: 'border-slate-300/70 dark:border-slate-700/60',
        bgClass: 'bg-slate-500/[0.04]',
        Icon: Activity,
      };
  }
}

interface BarDatum {
  providerId: string;
  displayName: string;
  endpointHost: string;
  connectionStatus: string;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  latencyMs: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  maxLatencyMs: number | null;
  sampleCount: number;
  severity: LatencyBottleneckSeverity;
  lastValidatedAtIso: string | null;
}

interface LatencyBarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: BarDatum }>;
}

const LatencyBarTooltip: React.FC<LatencyBarTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  const visual = getSeverityVisual(item.severity);

  return (
    <div className="p-3 bg-white/95 dark:bg-slate-950/95 border border-blue-500/25 rounded-lg shadow-2xl backdrop-blur-md text-xs font-mono space-y-1.5 min-w-[230px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-1">
        <span className="font-bold text-slate-900 dark:text-slate-100">{item.providerId}</span>
        <span className={`text-[11px] font-semibold ${visual.textClass}`}>
          {visual.label}
        </span>
      </div>
      <div className="flex justify-between gap-4 tabular-nums">
        <span className="text-slate-500 dark:text-slate-400">Latest RTT:</span>
        <span className={`font-bold ${visual.textClass}`}>{item.latencyMs.toFixed(1)} ms</span>
      </div>
      {item.avgLatencyMs !== null && (
        <div className="flex justify-between gap-4 tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">Rolling Avg / P95:</span>
          <span className="text-slate-800 dark:text-slate-200">
            {item.avgLatencyMs.toFixed(1)} ms / {(item.p95LatencyMs ?? item.avgLatencyMs).toFixed(1)} ms
          </span>
        </div>
      )}
      {item.maxLatencyMs !== null && (
        <div className="flex justify-between gap-4 tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">Peak Observed:</span>
          <span className="text-slate-700 dark:text-slate-300">{item.maxLatencyMs.toFixed(1)} ms ({item.sampleCount} probes)</span>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <span className="text-slate-500 dark:text-slate-400">Endpoint:</span>
        <span className="text-blue-700 dark:text-blue-300 truncate max-w-[140px]">{item.endpointHost}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-500 dark:text-slate-400">Status:</span>
        <span className="text-slate-700 dark:text-slate-300">{item.connectionStatus}</span>
      </div>
    </div>
  );
};

interface HistoryTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: {
      probeLabel: string;
      timeLabel: string;
      latencyMs: number;
      connectionStatus: string;
      probeMode: string;
    };
  }>;
}

const LatencyHistoryTooltip: React.FC<HistoryTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const severity = resolveLatencySeverity(pt.latencyMs, pt.connectionStatus);
  const visual = getSeverityVisual(severity);

  return (
    <div className="p-2.5 bg-white/95 dark:bg-slate-950/95 border border-blue-500/25 rounded-lg shadow-2xl backdrop-blur-md text-xs font-mono space-y-1">
      <div className="flex items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-1">
        <span className="font-bold text-slate-900 dark:text-slate-200">{pt.probeLabel}</span>
        <span className="text-slate-500 dark:text-slate-400">{pt.timeLabel}</span>
      </div>
      <div className="flex justify-between gap-4 tabular-nums">
        <span className="text-slate-500 dark:text-slate-400">Round-Trip:</span>
        <span className={`font-bold ${visual.textClass}`}>{pt.latencyMs.toFixed(1)} ms</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-slate-500 dark:text-slate-400">Probe:</span>
        <span className="text-slate-700 dark:text-slate-300">{pt.probeMode}</span>
      </div>
    </div>
  );
};

export const BrokerLatencyMonitor: React.FC<BrokerLatencyMonitorProps> = ({
  enabledProviders,
  allProviders,
  verifying = false,
  checkedAtIso,
  onMeasureLatency,
}) => {
  const safeEnabled = Array.isArray(enabledProviders) ? enabledProviders : [];
  const safeAll = Array.isArray(allProviders) ? allProviders : [];

  const [scope, setScope] = useState<LatencyMonitorScope>('ENABLED');
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);

  const probedAll = useMemo(
    () =>
      safeAll.filter(
        (p) =>
          (typeof p.lastLatencyMs === 'number' && Number.isFinite(p.lastLatencyMs)) ||
          (Array.isArray(p.latencyHistory) && p.latencyHistory.length > 0)
      ),
    [safeAll]
  );

  const scopeProviders = scope === 'ENABLED' ? safeEnabled : probedAll;

  const measuredChartData: BarDatum[] = useMemo(() => {
    return scopeProviders
      .filter((p) => typeof p.lastLatencyMs === 'number' && Number.isFinite(p.lastLatencyMs))
      .map((p) => {
        const latencyMs = Number((p.lastLatencyMs ?? 0).toFixed(1));
        const history = Array.isArray(p.latencyHistory) ? p.latencyHistory : [];
        const severity =
          p.bottleneckSeverity && p.bottleneckSeverity !== 'UNKNOWN'
            ? p.bottleneckSeverity
            : resolveLatencySeverity(latencyMs, p.connectionStatus);

        return {
          providerId: p.providerId,
          displayName: p.displayName,
          endpointHost: p.endpointHost,
          connectionStatus: p.connectionStatus,
          environmentMode: p.environmentMode,
          latencyMs,
          avgLatencyMs:
            typeof p.avgLatencyMs === 'number' && Number.isFinite(p.avgLatencyMs)
              ? p.avgLatencyMs
              : latencyMs,
          p95LatencyMs:
            typeof p.p95LatencyMs === 'number' && Number.isFinite(p.p95LatencyMs)
              ? p.p95LatencyMs
              : latencyMs,
          maxLatencyMs:
            typeof p.maxLatencyMs === 'number' && Number.isFinite(p.maxLatencyMs)
              ? p.maxLatencyMs
              : latencyMs,
          sampleCount: history.length > 0 ? history.length : 1,
          severity,
          lastValidatedAtIso: p.lastValidatedAtIso,
        };
      })
      .sort((a, b) => b.latencyMs - a.latencyMs);
  }, [scopeProviders]);

  useEffect(() => {
    if (measuredChartData.length === 0) {
      setSelectedProviderId(null);
      return;
    }
    if (!selectedProviderId || !measuredChartData.some((d) => d.providerId === selectedProviderId)) {
      setSelectedProviderId(measuredChartData[0].providerId);
    }
  }, [measuredChartData, selectedProviderId]);

  const selectedProvider = useMemo(() => {
    if (!selectedProviderId) return null;
    return scopeProviders.find((p) => p.providerId === selectedProviderId) ?? null;
  }, [scopeProviders, selectedProviderId]);

  const selectedHistorySeries = useMemo(() => {
    if (!selectedProvider) return [];
    const rawHistory = Array.isArray(selectedProvider.latencyHistory)
      ? selectedProvider.latencyHistory
      : [];

    if (
      rawHistory.length === 0 &&
      typeof selectedProvider.lastLatencyMs === 'number' &&
      Number.isFinite(selectedProvider.lastLatencyMs)
    ) {
      const iso = selectedProvider.lastValidatedAtIso ?? checkedAtIso ?? new Date().toISOString();
      return [
        {
          probeLabel: '#1',
          timeLabel: new Date(iso).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          latencyMs: Number(selectedProvider.lastLatencyMs.toFixed(1)),
          connectionStatus: selectedProvider.connectionStatus,
          probeMode:
            selectedProvider.connectionStatus === 'PUBLIC_PING_ONLY'
              ? 'PUBLIC_PING'
              : selectedProvider.connectionStatus === 'ERROR'
              ? 'ERROR'
              : 'AUTHENTICATED',
        },
      ];
    }

    return rawHistory.map((pt, index) => ({
      probeLabel: `#${index + 1}`,
      timeLabel: pt.timestampIso
        ? new Date(pt.timestampIso).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : `Sample ${index + 1}`,
      latencyMs: Number((pt.latencyMs ?? 0).toFixed(1)),
      connectionStatus: pt.connectionStatus,
      probeMode: pt.probeMode ?? 'AUTHENTICATED',
    }));
  }, [selectedProvider, checkedAtIso]);

  const summaryStats = useMemo(() => {
    if (measuredChartData.length === 0) {
      return {
        fastest: null as BarDatum | null,
        slowest: null as BarDatum | null,
        meanMs: null as number | null,
        bottleneckCount: 0,
        elevatedCount: 0,
        bottlenecks: [] as BarDatum[],
      };
    }
    const sortedAsc = [...measuredChartData].sort((a, b) => a.latencyMs - b.latencyMs);
    const fastest = sortedAsc[0];
    const slowest = sortedAsc[sortedAsc.length - 1];
    const sum = sortedAsc.reduce((acc, item) => acc + item.latencyMs, 0);
    const meanMs = Number((sum / sortedAsc.length).toFixed(1));
    const bottlenecks = measuredChartData.filter((d) => d.severity === 'BOTTLENECK');
    const elevatedCount = measuredChartData.filter((d) => d.severity === 'ELEVATED').length;

    return {
      fastest,
      slowest,
      meanMs,
      bottleneckCount: bottlenecks.length,
      elevatedCount,
      bottlenecks,
    };
  }, [measuredChartData]);

  const chartDomainMax = useMemo(() => {
    const peak = measuredChartData.reduce((acc, item) => Math.max(acc, item.latencyMs), 0);
    return Math.max(460, Math.ceil((peak * 1.15) / 50) * 50);
  }, [measuredChartData]);

  return (
    <section
      aria-label="Broker Latency Monitor"
      className="p-5 atlas-glass-panel rounded-xl space-y-4"
    >
      {/* Monitor Header */}
      <div className="flex items-start justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Gauge className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-100">Broker Latency Monitor</h3>
            <span className="text-[11px] font-mono text-slate-400">
              · Execution SLA: &lt;{ELEVATED_SLA_MS}ms Nominal · {ELEVATED_SLA_MS}-{BOTTLENECK_SLA_MS}ms Elevated · &gt;{BOTTLENECK_SLA_MS}ms Bottleneck
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Measures round-trip broker API &amp; WebSocket handshake times to surface routing bottlenecks before order dispatch.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="atlas-segmented-group rounded-lg text-xs font-mono">
            <button
              type="button"
              onClick={() => setScope('ENABLED')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === 'ENABLED'
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Enabled Brokers ({safeEnabled.length})
            </button>
            <button
              type="button"
              onClick={() => setScope('PROBED')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === 'PROBED'
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              All Probed ({probedAll.length})
            </button>
          </div>

          <button
            type="button"
            disabled={verifying}
            onClick={() => onMeasureLatency(scope)}
            className="atlas-glass-subnode rounded-lg px-3 py-1.5 text-xs font-mono font-semibold hover:border-blue-500/50 text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            <span>{verifying ? 'Sampling RTT...' : 'Sample RTT'}</span>
          </button>
        </div>
      </div>

      {/* Summary Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] font-mono tabular-nums">
        <div className="p-3.5 space-y-1">
          <span className="text-[11px] text-slate-400 block">Fastest Venue</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-bold text-slate-100">
              {summaryStats.fastest ? summaryStats.fastest.providerId : '—'}
            </span>
            <span className="text-sm font-bold text-emerald-400">
              {summaryStats.fastest ? `${summaryStats.fastest.latencyMs.toFixed(1)}ms` : '—'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 truncate block">
            {summaryStats.fastest ? summaryStats.fastest.endpointHost : 'No probe samples yet'}
          </span>
        </div>

        <div className="p-3.5 space-y-1">
          <span className="text-[11px] text-slate-400 block">Peak / Slowest Venue</span>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-bold text-slate-100">
              {summaryStats.slowest ? summaryStats.slowest.providerId : '—'}
            </span>
            <span
              className={`text-sm font-bold ${
                summaryStats.slowest
                  ? getSeverityVisual(summaryStats.slowest.severity).textClass
                  : 'text-slate-400'
              }`}
            >
              {summaryStats.slowest ? `${summaryStats.slowest.latencyMs.toFixed(1)}ms` : '—'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 truncate block">
            {summaryStats.slowest
              ? getSeverityVisual(summaryStats.slowest.severity).label
              : 'Awaiting round-trip check'}
          </span>
        </div>

        <div className="p-3.5 space-y-1">
          <span className="text-[11px] text-slate-400 block">Mean Round-Trip</span>
          <div className="text-base font-bold text-blue-300">
            {summaryStats.meanMs !== null ? `${summaryStats.meanMs.toFixed(1)} ms` : '—'}
          </div>
          <span className="text-[11px] text-slate-500 block">
            Across {measuredChartData.length} measured {measuredChartData.length === 1 ? 'broker' : 'brokers'}
          </span>
        </div>

        <div className="p-3.5 space-y-1">
          <span className="text-[11px] text-slate-400 block">Bottleneck Posture</span>
          <div className="flex items-center gap-1.5">
            {summaryStats.bottleneckCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : summaryStats.elevatedCount > 0 ? (
              <Clock className="w-4 h-4 text-blue-300 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span
              className={`text-sm font-bold ${
                summaryStats.bottleneckCount > 0
                  ? 'text-rose-400'
                  : summaryStats.elevatedCount > 0
                  ? 'text-blue-300'
                  : 'text-emerald-400'
              }`}
            >
              {measuredChartData.length === 0
                ? 'UNMEASURED'
                : summaryStats.bottleneckCount > 0
                ? `${summaryStats.bottleneckCount} BOTTLENECK`
                : summaryStats.elevatedCount > 0
                ? `${summaryStats.elevatedCount} ELEVATED`
                : 'ALL NOMINAL'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 block">
            {summaryStats.bottleneckCount > 0
              ? `Breach: ${summaryStats.bottlenecks.map((b) => b.providerId).join(', ')}`
              : `SLA ceiling ${BOTTLENECK_SLA_MS}ms`}
          </span>
        </div>
      </div>

      {/* Bottleneck Diagnostic Callout */}
      {summaryStats.bottlenecks.length > 0 && (
        <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-950/30 text-xs font-mono text-rose-200 flex items-start justify-between flex-wrap gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-rose-300">Execution Bottleneck Identified: </span>
              <span>
                {summaryStats.bottlenecks
                  .map((b) => `${b.providerId} (${b.latencyMs.toFixed(1)}ms on ${b.endpointHost})`)
                  .join(' · ')}
                . Consider checking gateway region proximity or preferring lower-RTT venues in AUTO_BEST routing.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main Chart Body OR Clean Empty States */}
      {measuredChartData.length === 0 ? (
        <div className="p-6 border-t border-slate-300/70 dark:border-slate-700/60 text-center space-y-3">
          <Zap className="w-6 h-6 text-blue-400 mx-auto" />
          <div className="text-sm font-bold text-slate-100">
            {scope === 'ENABLED' && safeEnabled.length === 0
              ? 'No External Brokers Currently Enabled'
              : 'No Round-Trip Latency Samples Recorded Yet'}
          </div>
          <p className="text-xs text-slate-400 max-w-xl mx-auto">
            {scope === 'ENABLED' && safeEnabled.length === 0
              ? 'Paper Simulation mode is active with zero enabled external routing gates. Switch to All Probed Venues to inspect live Uganda endpoint latency or enable a broker below.'
              : 'Trigger a live server probe to measure round-trip execution latency across your enabled brokers.'}
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {scope === 'ENABLED' && probedAll.length > 0 && (
              <button
                type="button"
                onClick={() => setScope('PROBED')}
                className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-semibold rounded-lg hover:border-blue-500/50 text-blue-300 transition-colors whitespace-nowrap shrink-0"
              >
                View {probedAll.length} Probed Venues
              </button>
            )}
            <button
              type="button"
              disabled={verifying}
              onClick={() => onMeasureLatency(scope === 'ENABLED' && safeEnabled.length === 0 ? 'PROBED' : scope)}
              className="atlas-btn-primary px-3.5 py-1.5 text-xs font-mono rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {verifying ? 'Sampling...' : 'Probe Venue Latency Now'}
            </button>
          </div>
        </div>
      ) : (
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
          {/* Bar Chart Comparison */}
          <div className="xl:col-span-7 p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs font-mono font-bold text-slate-200">
                Round-Trip Response Time by Broker (ms)
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                <span className="text-emerald-400">&lt;150ms Nominal</span>
                <span className="text-blue-300">150-400ms Elevated</span>
                <span className="text-rose-400">&gt;400ms Bottleneck</span>
              </div>
            </div>

            <div className="h-[250px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={measuredChartData}
                  margin={{ top: 14, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
                  <XAxis
                    dataKey="providerId"
                    tick={{ fill: '#cbd5e1', fontSize: 11, fontFamily: 'monospace' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, chartDomainMax]}
                    tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(val: number) => `${val}ms`}
                  />
                  <Tooltip
                    content={<LatencyBarTooltip />}
                    cursor={{ fill: 'rgba(56, 189, 248, 0.06)' }}
                  />
                  <ReferenceLine
                    y={ELEVATED_SLA_MS}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    label={{
                      value: '150ms SLA',
                      position: 'insideTopRight',
                      fill: '#fbbf24',
                      fontSize: 10,
                      fontFamily: 'monospace',
                    }}
                  />
                  <ReferenceLine
                    y={BOTTLENECK_SLA_MS}
                    stroke="#f43f5e"
                    strokeDasharray="4 4"
                    label={{
                      value: '400ms Bottleneck',
                      position: 'insideTopRight',
                      fill: '#fb7185',
                      fontSize: 10,
                      fontFamily: 'monospace',
                    }}
                  />
                  <Bar
                    dataKey="latencyMs"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                    onClick={(entry) => {
                      const pid = (entry as unknown as { providerId?: string })?.providerId;
                      if (pid) setSelectedProviderId(pid);
                    }}
                  >
                    {measuredChartData.map((entry) => {
                      const visual = getSeverityVisual(entry.severity);
                      const isSelected = entry.providerId === selectedProviderId;
                      return (
                        <Cell
                          key={entry.providerId}
                          fill={visual.fill}
                          fillOpacity={isSelected ? 1 : 0.78}
                          stroke={isSelected ? '#38bdf8' : 'none'}
                          strokeWidth={isSelected ? 1.5 : 0}
                          style={{ cursor: 'pointer' }}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Selected Broker RTT Sample Trend */}
          <div className="xl:col-span-5 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-xs font-mono font-bold text-slate-200">
                  Probe History · {selectedProvider?.providerId ?? '—'}
                </div>
                {selectedProvider && (
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      getSeverityVisual(
                        selectedProvider.bottleneckSeverity ??
                          resolveLatencySeverity(
                            selectedProvider.lastLatencyMs,
                            selectedProvider.connectionStatus
                          )
                      ).textClass
                    }`}
                  >
                    {
                      getSeverityVisual(
                        selectedProvider.bottleneckSeverity ??
                          resolveLatencySeverity(
                            selectedProvider.lastLatencyMs,
                            selectedProvider.connectionStatus
                          )
                      ).shortLabel
                    }
                  </span>
                )}
              </div>

              {/* Venue Selector Strip */}
              <div className="flex items-center gap-1.5 flex-wrap font-mono">
                {measuredChartData.map((item) => {
                  const active = item.providerId === selectedProviderId;
                  return (
                    <button
                      key={item.providerId}
                      type="button"
                      onClick={() => setSelectedProviderId(item.providerId)}
                      className={`px-2.5 py-1 text-[11px] rounded-lg atlas-glass-subnode transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-blue-500/50 bg-blue-500/15 text-blue-200 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {item.providerId} ({item.latencyMs.toFixed(0)}ms)
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-[175px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart
                  data={selectedHistorySeries}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
                  <XAxis
                    dataKey="probeLabel"
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 'auto']}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}ms`}
                  />
                  <Tooltip content={<LatencyHistoryTooltip />} />
                  <ReferenceLine y={ELEVATED_SLA_MS} stroke="#f59e0b" strokeDasharray="3 3" />
                  <ReferenceLine y={BOTTLENECK_SLA_MS} stroke="#f43f5e" strokeDasharray="3 3" />
                  <Area
                    type="monotone"
                    dataKey="latencyMs"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fill="#0ea5e9"
                    fillOpacity={0.18}
                    dot={{ r: 3, fill: '#38bdf8', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: '#e0f2fe', stroke: '#0284c7', strokeWidth: 1.5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {selectedProvider && (
              <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block">Rolling Avg</span>
                  <span className="text-slate-200 font-semibold">
                    {(selectedProvider.avgLatencyMs ?? selectedProvider.lastLatencyMs ?? 0).toFixed(1)} ms
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">P95 RTT</span>
                  <span className="text-slate-200 font-semibold">
                    {(selectedProvider.p95LatencyMs ?? selectedProvider.lastLatencyMs ?? 0).toFixed(1)} ms
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Peak / Samples</span>
                  <span className="text-slate-200 font-semibold">
                    {(selectedProvider.maxLatencyMs ?? selectedProvider.lastLatencyMs ?? 0).toFixed(1)} ms · {selectedHistorySeries.length}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
