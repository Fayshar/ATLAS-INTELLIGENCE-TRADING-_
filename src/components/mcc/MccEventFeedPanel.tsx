import React, { useState } from 'react';
import type { AtlasEventEnvelope } from '../../domain/eventOutboxCatalog';
import type {
  MccBenchmarkSummary,
  MccReadinessGateResult,
  MccSignedCheckpoint,
} from '../../domain/mccTelemetry';
import { formatDualTimestamps, resolveEventDomain } from '../../domain/mccTelemetry';
import { CheckCircle2, ChevronDown, ChevronRight, Lock, Search, ShieldAlert, XCircle } from 'lucide-react';

interface EventIntegritySummary {
  chainValid: boolean;
  checkedEventsCount: number;
  brokenAtEventId: string | null;
  tamperReason: string | null;
  checkpointsCount: number;
  verifiedCheckpointsCount: number;
  latestCheckpoint: MccSignedCheckpoint | null;
}

interface MccEventFeedPanelProps {
  isAuthenticated: boolean;
  events: AtlasEventEnvelope[];
  totalRetained: number;
  filteredCount: number;
  integrity: EventIntegritySummary | null;
  benchmarks: MccBenchmarkSummary | null;
  readinessGates: MccReadinessGateResult[];
  filters: {
    domain: string;
    severity: string;
    outcome: string;
    operatingMode: string;
    search: string;
  };
  onFilterChange: (patch: Partial<MccEventFeedPanelProps['filters']>) => void;
  onRunBenchmarkSweep: () => void;
  benchmarkRunning: boolean;
}

const DOMAINS = [
  'ALL',
  'DATA',
  'MARKET_STATE',
  'MARKET_RELATIONSHIPS',
  'MATHEMATICAL_INTELLIGENCE',
  'STRATEGY_INTELLIGENCE',
  'RISK_GUARDIAN',
  'SHADOW_OMS',
  'FINANCIAL_LEDGER',
  'RESEARCH_LAB',
];

const OUTCOMES = [
  'ALL',
  'DELIVERED',
  'FAILED',
  'REJECTED',
  'DELAYED',
  'DUPLICATE_SUPPRESSED',
  'DEAD_LETTERED',
];

export const MccEventFeedPanel: React.FC<MccEventFeedPanelProps> = ({
  isAuthenticated,
  events,
  totalRetained,
  filteredCount,
  integrity,
  benchmarks,
  readinessGates,
  filters,
  onFilterChange,
  onRunBenchmarkSweep,
  benchmarkRunning,
}) => {
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'FEED' | 'BENCHMARKS' | 'GATES'>('FEED');

  return (
    <section className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Region 7 · Event Intelligence Feed, Integrity &amp; Telemetry Benchmarks
          </h2>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            Append-only retained ledger (retains failed, rejected, delayed, duplicate &amp; dead-letter events) · Dual UTC + Africa/Kampala (EAT)
          </p>
        </div>

        <div className="flex items-center gap-0.5 p-1 atlas-segmented-group rounded-lg text-xs font-mono">
          {(['FEED', 'BENCHMARKS', 'GATES'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveSubTab(tab)}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeSubTab === tab
                  ? 'bg-blue-500/18 border border-blue-500/35 text-blue-200 font-semibold'
                  : 'border border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab === 'FEED'
                ? `Event Stream (${filteredCount}/${totalRetained})`
                : tab === 'BENCHMARKS'
                ? 'Measured Benchmarks'
                : `Readiness Gates (${readinessGates.filter((g) => g.status === 'VERIFIED').length}/${readinessGates.length})`}
            </button>
          ))}
        </div>
      </div>

      {/* Integrity Banner */}
      {integrity && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-xs font-mono">
          <div className="flex items-center gap-2">
            {integrity.chainValid ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className={integrity.chainValid ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
              {integrity.chainValid
                ? `SHA-256 Event Chain VERIFIED (${integrity.checkedEventsCount} chained events)`
                : `INTEGRITY VIOLATION: ${integrity.tamperReason}`}
            </span>
          </div>
          <div className="text-slate-400 tabular-nums">
            Signed Checkpoints: {integrity.verifiedCheckpointsCount}/{integrity.checkpointsCount} valid
            {integrity.latestCheckpoint ? ` · Latest ${integrity.latestCheckpoint.checkpointId}` : ''}
          </div>
        </div>
      )}

      {activeSubTab === 'FEED' && (
        <>
          {!isAuthenticated ? (
            <div className="pt-4 border-t border-slate-300/70 dark:border-slate-700/60 flex items-center gap-3 text-xs font-mono text-slate-400">
              <Lock className="w-4 h-4 text-blue-400 shrink-0" />
              <span>Sign in to inspect the full authenticated append-only Event Intelligence Feed &amp; correlation traces.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Quick Triage Presets (Millisecond Feed Navigation) */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                <span className="text-slate-400 mr-1">Quick Triage:</span>
                <button
                  type="button"
                  onClick={() =>
                    onFilterChange({ domain: 'ALL', outcome: 'ALL', severity: 'ALL', operatingMode: 'ALL' })
                  }
                  className={`px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    filters.domain === 'ALL' && filters.outcome === 'ALL'
                      ? 'bg-blue-500/18 border-blue-500/35 text-blue-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All Events
                </button>
                <button
                  type="button"
                  onClick={() => onFilterChange({ domain: 'ALL', outcome: 'REJECTED', severity: 'ALL' })}
                  className={`px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    filters.outcome === 'REJECTED'
                      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Rejects &amp; Retries
                </button>
                <button
                  type="button"
                  onClick={() => onFilterChange({ domain: 'RISK_GUARDIAN', outcome: 'ALL', severity: 'ALL' })}
                  className={`px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    filters.domain === 'RISK_GUARDIAN'
                      ? 'bg-blue-500/20 border-blue-400/40 text-blue-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Risk &amp; Ratchet Locks
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onFilterChange({ domain: 'MARKET_RELATIONSHIPS', outcome: 'ALL', severity: 'ALL' })
                  }
                  className={`px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    filters.domain === 'MARKET_RELATIONSHIPS'
                      ? 'bg-blue-500/18 border-blue-500/35 text-blue-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Macro &amp; Intermarket
                </button>
              </div>

              {/* Multi-Facet Search Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-2 text-xs font-mono">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={filters.search}
                    onChange={(e) => onFilterChange({ search: e.target.value })}
                    placeholder="Search correlation, symbol, payload..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg atlas-input"
                  />
                </div>
                <select
                  value={filters.domain}
                  onChange={(e) => onFilterChange({ domain: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg atlas-input"
                >
                  {DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      Domain: {d}
                    </option>
                  ))}
                </select>
                <select
                  value={filters.outcome}
                  onChange={(e) => onFilterChange({ outcome: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg atlas-input"
                >
                  {OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      Outcome: {o}
                    </option>
                  ))}
                </select>
                <select
                  value={filters.severity}
                  onChange={(e) => onFilterChange({ severity: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg atlas-input"
                >
                  {['ALL', 'INFO', 'WARNING', 'CRITICAL'].map((s) => (
                    <option key={s} value={s}>
                      Severity: {s}
                    </option>
                  ))}
                </select>
                <select
                  value={filters.operatingMode}
                  onChange={(e) => onFilterChange({ operatingMode: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg atlas-input"
                >
                  {['ALL', 'PAPER', 'ASSISTED', 'SHADOW', 'REPLAY', 'RESEARCH'].map((m) => (
                    <option key={m} value={m}>
                      Mode: {m}
                    </option>
                  ))}
                </select>
              </div>

              {/* Event Rows */}
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl max-h-[340px] overflow-y-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm text-slate-400 sticky top-0 border-b border-slate-300/70 dark:border-slate-700/60">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">Seq</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">UTC / EAT (Kampala)</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Domain · Module</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Event Type</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Outcome</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Instrument</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Correlation ID</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Payload</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {events.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-slate-500">
                          No events match current filter selection.
                        </td>
                      </tr>
                    ) : (
                      events.map((ev) => {
                        const isExpanded = expandedEventId === ev.eventId;
                        const domain = ev.eventDomain ?? resolveEventDomain(ev.eventType);
                        const dual = formatDualTimestamps(ev.occurredAtUtc ?? ev.occurredAtIso);
                        const outcome = ev.outcome ?? 'DELIVERED';
                        const outcomeCls =
                          outcome === 'FAILED' || outcome === 'DEAD_LETTERED'
                            ? 'text-rose-300 font-semibold'
                            : outcome === 'REJECTED' || outcome === 'DUPLICATE_SUPPRESSED' || outcome === 'DELAYED'
                            ? 'text-blue-300 font-semibold'
                            : 'text-emerald-300 font-semibold';

                        return (
                          <React.Fragment key={ev.eventId}>
                            <tr className="hover:bg-blue-500/5 transition-colors">
                              <td className="py-2.5 px-3 text-slate-400 tabular-nums">
                                #{ev.sequenceNumber ?? ev.sequence}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                <div className="text-slate-200">{dual.utcDisplay}</div>
                                <div className="text-slate-500 text-[10px]">{dual.eatDisplay}</div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="text-blue-300">{domain}</div>
                                <div className="text-[10px] text-slate-500">
                                  {ev.producerComponent ?? ev.sourceModule ?? 'ATLAS'} · {ev.operatingMode ?? 'PAPER'}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-100 font-semibold">{ev.eventType}</td>
                              <td className="py-2.5 px-3">
                                <span className={`text-[11px] ${outcomeCls}`}>
                                  {outcome}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-300">
                                {ev.canonicalSymbol ?? ev.instrumentId ?? 'GLOBAL'}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400 truncate max-w-[140px]">
                                {ev.correlationId ?? '—'}
                              </td>
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedEventId(isExpanded ? null : ev.eventId)
                                  }
                                  className="flex items-center gap-1 text-blue-400 hover:text-blue-300"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                  <span>Inspect</span>
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-slate-500/[0.04]">
                                <td colSpan={8} className="p-3 border-t border-slate-300/70 dark:border-slate-700/60">
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                                    <div>
                                      <div className="text-slate-400 mb-1">Provenance &amp; Hash Chain</div>
                                      <pre className="p-2.5 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-900/[0.03] dark:bg-slate-950/60 text-slate-300 overflow-x-auto">
                                        {JSON.stringify(
                                          {
                                            eventId: ev.eventId,
                                            eventHash: ev.eventHash ?? null,
                                            previousEventHash: ev.previousEventHash ?? null,
                                            signedCheckpointRef: ev.signedCheckpointRef ?? null,
                                            provenance: ev.provenance ?? null,
                                          },
                                          null,
                                          2
                                        )}
                                      </pre>
                                    </div>
                                    <div>
                                      <div className="text-slate-400 mb-1">Structured Event Payload</div>
                                      <pre className="p-2.5 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-900/[0.03] dark:bg-slate-950/60 text-blue-200 overflow-x-auto">
                                        {JSON.stringify(ev.payload, null, 2)}
                                      </pre>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {activeSubTab === 'BENCHMARKS' && benchmarks && (
        <div className="space-y-3 text-xs font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400">
              Live observed workspace measurements (samples={benchmarks.sampleCount} · last measured {benchmarks.measuredAtUtc})
            </span>
            {isAuthenticated && (
              <button
                type="button"
                onClick={onRunBenchmarkSweep}
                disabled={benchmarkRunning}
                className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-blue-300 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {benchmarkRunning ? 'Measuring...' : 'Run 250-Event Replay Benchmark'}
              </button>
            )}
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
            <div className="p-3.5">
              <div className="text-slate-400">Projection Latency (ms)</div>
              <div className="text-slate-100 font-bold mt-1">
                p50 {benchmarks.eventToProjectionLatencyMs.p50} · p95 {benchmarks.eventToProjectionLatencyMs.p95}
              </div>
              <div className="text-slate-500 text-[11px]">
                p99 {benchmarks.eventToProjectionLatencyMs.p99} · max {benchmarks.eventToProjectionLatencyMs.max}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-slate-400">API Route Latency (ms)</div>
              <div className="text-slate-100 font-bold mt-1">
                p50 {benchmarks.apiRouteLatencyMs.p50} · p95 {benchmarks.apiRouteLatencyMs.p95}
              </div>
              <div className="text-slate-500 text-[11px]">
                p99 {benchmarks.apiRouteLatencyMs.p99} · max {benchmarks.apiRouteLatencyMs.max}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-slate-400">Stream Health &amp; Drops</div>
              <div className="text-slate-100 font-bold mt-1">
                Err {benchmarks.errorRatePct}% · Drops {benchmarks.droppedEventsCount}
              </div>
              <div className="text-slate-500 text-[11px]">
                Delayed {benchmarks.delayedEventsCount} · Outbox Queue {benchmarks.outboxQueueDepth}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-slate-400">Data Age vs Lag</div>
              <div className="text-slate-100 font-bold mt-1">
                Age {benchmarks.marketDataAgeMs}ms
              </div>
              <div className="text-slate-500 text-[11px]">
                Consumer Lag {benchmarks.consumerLagMs}ms
              </div>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'GATES' && (
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
          {readinessGates.map((g) => (
            <div
              key={g.gateId}
              className="p-3 flex items-start gap-2.5"
            >
              {g.status === 'VERIFIED' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : g.status === 'FAILED' ? (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-200">{g.gateId}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span
                    className={`text-[10px] font-semibold ${
                      g.status === 'VERIFIED'
                        ? 'text-emerald-300'
                        : g.status === 'FAILED'
                        ? 'text-rose-300'
                        : 'text-blue-300'
                    }`}
                  >
                    {g.status}
                  </span>
                </div>
                <div className="text-slate-300 mt-0.5">{g.label}</div>
                <div className="text-slate-500 text-[11px] mt-0.5 break-words">{g.evidence}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
