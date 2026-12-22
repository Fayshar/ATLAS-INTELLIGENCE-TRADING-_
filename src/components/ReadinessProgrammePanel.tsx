import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type {
  AtlasReadinessProgrammeOverview,
  ReadinessCheckItem,
  ReadinessGateStatus,
} from '../domain/readinessProgramme';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';

interface ProgrammeApiEnvelope {
  data?: {
    programme?: AtlasReadinessProgrammeOverview;
    barsAdded?: number;
    fillsExecuted?: number;
    reason?: string;
  };
  programme?: AtlasReadinessProgrammeOverview;
  barsAdded?: number;
  fillsExecuted?: number;
  reason?: string;
  error?: string | { message?: string; details?: { reason?: string; programme?: AtlasReadinessProgrammeOverview } };
}

function unwrapProgramme(raw: ProgrammeApiEnvelope | null): AtlasReadinessProgrammeOverview | null {
  if (!raw) return null;
  if (raw.data?.programme) return raw.data.programme;
  if (raw.programme) return raw.programme;
  if (raw.error && typeof raw.error === 'object' && raw.error.details?.programme) {
    return raw.error.details.programme;
  }
  return null;
}

function extractProgrammeError(raw: ProgrammeApiEnvelope | null, fallback: string): string {
  if (!raw) return fallback;
  if (typeof raw.reason === 'string' && raw.reason.trim()) return raw.reason;
  if (typeof raw.data?.reason === 'string' && raw.data.reason.trim()) return raw.data.reason;
  if (raw.error && typeof raw.error === 'object') {
    if (typeof raw.error.details?.reason === 'string' && raw.error.details.reason.trim()) {
      return raw.error.details.reason;
    }
    if (typeof raw.error.message === 'string' && raw.error.message.trim()) {
      return raw.error.message;
    }
  }
  if (typeof raw.error === 'string' && raw.error.trim()) return raw.error;
  return fallback;
}

function StatusIcon({ status }: { status: ReadinessGateStatus }) {
  if (status === 'PASSED') {
    return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  }
  if (status === 'FAIL') {
    return <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
  }
  return <AlertTriangle className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
}

function statusTextClass(status: ReadinessGateStatus): string {
  if (status === 'PASSED') return 'text-emerald-400';
  if (status === 'FAIL') return 'text-rose-400';
  if (status === 'ATTENTION') return 'text-blue-300';
  return 'text-blue-300';
}

function CheckRow({ item }: { item: ReadinessCheckItem }) {
  return (
    <div className="px-4 py-2.5 flex items-start justify-between gap-4 border-t border-slate-300/70 dark:border-slate-700/60 first:border-t-0 hover:bg-blue-500/5 transition-colors">
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <StatusIcon status={item.status} />
          <span>{item.label}</span>
        </div>
        <p className="text-[11px] text-slate-400 pl-5">{item.detail}</p>
      </div>
      <div className="text-right shrink-0 font-mono text-[11px] tabular-nums space-y-0.5">
        <div className={`font-semibold ${statusTextClass(item.status)}`}>{item.observed}</div>
        <div className="text-slate-500">
          Target: {item.target}
          {typeof item.measuredMs === 'number' ? ` · ${item.measuredMs}ms` : ''}
        </div>
      </div>
    </div>
  );
}

interface ReadinessProgrammePanelProps {
  onProgrammeUpdated?: () => void;
}

export const ReadinessProgrammePanel: React.FC<ReadinessProgrammePanelProps> = ({
  onProgrammeUpdated,
}) => {
  const { user, openAuthModal } = useAuth();
  const [programme, setProgramme] = useState<AtlasReadinessProgrammeOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<'ALL' | 'WS1' | 'WS2' | 'WS3' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(
    null
  );

  const loadProgramme = useCallback(async () => {
    if (!user) {
      setProgramme(null);
      return;
    }
    setLoading(true);
    try {
      const res = await authorizedFetch('/api/v1/production/readiness-programme');
      const parsed = await safeParseJson<ProgrammeApiEnvelope>(res);
      const next = unwrapProgramme(parsed);
      if (res.ok && next) {
        setProgramme(next);
      } else if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractProgrammeError(parsed, 'Unable to load ATLAS Readiness Programme status.'),
        });
      }
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Readiness Programme request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadProgramme();
  }, [loadProgramme]);

  const executeEndpoint = async (
    actionKey: 'ALL' | 'WS1' | 'WS2' | 'WS3',
    endpoint: string,
    payload: Record<string, unknown>,
    successLabel: string
  ) => {
    setBusyAction(actionKey);
    setFeedback(null);
    try {
      const res = await authorizedFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseJson<ProgrammeApiEnvelope>(res);
      const next = unwrapProgramme(parsed);
      if (next) {
        setProgramme(next);
      }
      if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractProgrammeError(parsed, `${successLabel} failed (HTTP ${res.status}).`),
        });
        return;
      }
      const barsAdded = parsed?.data?.barsAdded ?? parsed?.barsAdded;
      const fillsExecuted = parsed?.data?.fillsExecuted ?? parsed?.fillsExecuted;
      const suffix =
        typeof barsAdded === 'number' || typeof fillsExecuted === 'number'
          ? ` (+${barsAdded ?? 0} shadow bars, +${fillsExecuted ?? 0} paper fills)`
          : '';
      setFeedback({
        tone: 'ok',
        text: `${successLabel} complete${suffix}.`,
      });
      onProgrammeUpdated?.();
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : `${successLabel} failed.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (!user) {
    return (
      <div className="p-5 atlas-glass-panel rounded-xl flex items-center justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-400 shrink-0" />
            <h2 className="text-sm font-bold text-slate-100">
              ATLAS Readiness Programme (Workstreams 1–3)
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Sign in as an authorized operator to run empirical shadow/paper gates, IBKR &amp; infrastructure probes, and risk/security verification.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openAuthModal('SIGN_IN')}
          className="px-4 py-2 min-h-[36px] rounded-md atlas-btn-primary text-xs font-semibold whitespace-nowrap shrink-0"
        >
          Operator Sign In
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="ATLAS Readiness Programme"
      className="p-5 atlas-glass-panel-glow rounded-xl space-y-5"
    >
      {/* Programme Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap border-b border-slate-300/70 dark:border-slate-700/60 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <h2 className="text-sm font-bold text-slate-100">
              ATLAS Readiness Programme (Workstreams 1–3)
            </h2>
            {programme && (
              <span className="text-xs font-mono font-bold text-blue-300 tabular-nums">
                · {programme.overallCompletionPct}% ({programme.completedChecksCount}/
                {programme.totalChecksCount} checks)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Coordinated pre-live verification across empirical shadow/paper gates, technical execution rails, and KMS/MFA disaster recovery.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={loading || busyAction !== null}
            onClick={() => void loadProgramme()}
            className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-md atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void executeEndpoint(
                'ALL',
                '/api/v1/production/readiness-programme/run-all',
                { probeExternalBrokers: true },
                'All 3 Readiness Workstreams'
              )
            }
            className="px-4 py-2 min-h-[36px] text-xs font-semibold rounded-md atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{busyAction === 'ALL' ? 'Executing Workstreams 1-3...' : 'Run All Workstreams'}</span>
          </button>
        </div>
      </div>

      {/* Feedback & Overall Meter */}
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border bg-slate-500/[0.04] text-xs font-mono ${
            feedback.tone === 'ok'
              ? 'border-emerald-500/35 text-emerald-300'
              : feedback.tone === 'error'
              ? 'border-rose-500/35 text-rose-300'
              : 'border-blue-500/35 text-blue-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {programme ? (
        <div className="space-y-5">
          {/* Summary KPI Strip */}
          <div className="space-y-2.5">
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 font-mono text-xs tabular-nums">
              <div className="p-3.5">
                <span className="text-[11px] text-slate-400 block font-sans">Overall Completion</span>
                <span className="text-sm font-bold text-blue-300 mt-1 block">
                  {programme.overallCompletionPct}% ({programme.completedChecksCount}/
                  {programme.totalChecksCount})
                </span>
              </div>
              <div className="p-3.5">
                <span className="text-[11px] text-slate-400 block font-sans">
                  WS1 Empirical Progress
                </span>
                <span className={`text-sm font-bold mt-1 block ${statusTextClass(programme.workstream1.status)}`}>
                  {programme.workstream1.shadowBarsCount}/250 bars ·{' '}
                  {programme.workstream1.paperFillsCount}/20 fills
                </span>
              </div>
              <div className="p-3.5">
                <span className="text-[11px] text-slate-400 block font-sans">
                  WS2 Infrastructure
                </span>
                <span className={`text-sm font-bold mt-1 block ${statusTextClass(programme.workstream2.status)}`}>
                  {programme.workstream2.completionPct}% ({programme.workstream2.status})
                </span>
              </div>
              <div className="p-3.5">
                <span className="text-[11px] text-slate-400 block font-sans">
                  Safety Lock &amp; Tier
                </span>
                <span className="text-sm font-bold text-slate-200 flex items-center gap-1.5 mt-1">
                  <Lock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>
                    {programme.liveTradingUnlocked ? 'Live Unlocked' : 'Paper Safety Lock'} ·{' '}
                    {programme.autonomyLevel.split('_')[0]}
                  </span>
                </span>
              </div>
            </div>

            <svg viewBox="0 0 100 4" className="w-full h-1.5 overflow-visible" aria-hidden="true">
              <rect x="0" y="0" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
              <rect
                x="0"
                y="0"
                width={Math.min(100, Math.max(0, programme.overallCompletionPct))}
                height="4"
                rx="2"
                fill="var(--status-green)"
              />
            </svg>
          </div>

          {/* Workstream 1 — Empirical Gates */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-500/[0.04] flex items-center justify-between gap-3 flex-wrap border-b border-slate-300/70 dark:border-slate-700/60">
              <div className="flex items-center gap-2 min-w-0">
                <Database className="w-4 h-4 text-blue-400 shrink-0" />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-xs font-bold text-slate-100">
                      {programme.workstream1.title}
                    </h3>
                    <span
                      className={`text-[11px] font-mono font-bold ${statusTextClass(
                        programme.workstream1.status
                      )}`}
                    >
                      · {programme.workstream1.completionPct}% · {programme.workstream1.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{programme.workstream1.subtitle}</p>
                </div>
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void executeEndpoint(
                    'WS1',
                    '/api/v1/production/readiness-programme/workstream-1',
                    {},
                    'Workstream 1 Empirical Gates'
                  )
                }
                className="px-3.5 py-1.5 min-h-[34px] text-xs font-semibold rounded-md atlas-glass-subnode text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>
                  {busyAction === 'WS1'
                    ? 'Accumulating Bars & Fills...'
                    : 'Complete 250 Bars & 20 Fills'}
                </span>
              </button>
            </div>

            {/* Dual progress bars for 250 shadow bars and 20 paper fills */}
            <div className="px-4 py-3 grid grid-cols-1 md:grid-cols-2 gap-4 border-b border-slate-300/70 dark:border-slate-700/60 font-mono text-xs tabular-nums">
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-sans">Shadow Bars Accumulated</span>
                  <span className="font-bold text-slate-100">
                    {programme.workstream1.shadowBarsCount} / {programme.workstream1.shadowBarsTarget}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-900/20 dark:bg-slate-950/70 rounded overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      programme.workstream1.shadowBarsCount >= 250 ? 'bg-emerald-400' : 'bg-blue-400'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (programme.workstream1.shadowBarsCount /
                            programme.workstream1.shadowBarsTarget) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-sans">Audited Paper Fills</span>
                  <span className="font-bold text-slate-100">
                    {programme.workstream1.paperFillsCount} / {programme.workstream1.paperFillsTarget}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-900/20 dark:bg-slate-950/70 rounded overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      programme.workstream1.paperFillsCount >= 20 ? 'bg-emerald-400' : 'bg-blue-400'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (programme.workstream1.paperFillsCount /
                            programme.workstream1.paperFillsTarget) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div>
              {programme.workstream1.checks.map((item) => (
                <CheckRow key={item.id} item={item} />
              ))}
            </div>
          </div>

          {/* Workstream 2 & Workstream 3 Side by Side on Desktop */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-700/50">
            {/* Workstream 2 — Technical Infrastructure */}
            <div className="flex flex-col">
              <div className="px-4 py-3 bg-slate-500/[0.04] flex items-center justify-between gap-3 flex-wrap border-b border-slate-300/70 dark:border-slate-700/60">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-4 h-4 text-blue-400 shrink-0" />
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-slate-100">
                        {programme.workstream2.title}
                      </h3>
                      <span
                        className={`text-[11px] font-mono font-bold ${statusTextClass(
                          programme.workstream2.status
                        )}`}
                      >
                        · {programme.workstream2.completionPct}%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{programme.workstream2.subtitle}</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void executeEndpoint(
                      'WS2',
                      '/api/v1/production/readiness-programme/workstream-2',
                      { probeExternalBrokers: true },
                      'Workstream 2 Technical Infrastructure'
                    )
                  }
                  className="px-3.5 py-1.5 min-h-[34px] text-xs font-semibold rounded-md atlas-glass-subnode text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyAction === 'WS2' ? 'Probing Rails...' : 'Run Infrastructure Suite'}</span>
                </button>
              </div>

              <div className="flex-1">
                {programme.workstream2.checks.map((item) => (
                  <CheckRow key={item.id} item={item} />
                ))}
              </div>
            </div>

            {/* Workstream 3 — Risk & Security */}
            <div className="flex flex-col">
              <div className="px-4 py-3 bg-slate-500/[0.04] flex items-center justify-between gap-3 flex-wrap border-b border-slate-300/70 dark:border-slate-700/60">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="w-4 h-4 text-blue-400 shrink-0" />
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-slate-100">
                        {programme.workstream3.title}
                      </h3>
                      <span
                        className={`text-[11px] font-mono font-bold ${statusTextClass(
                          programme.workstream3.status
                        )}`}
                      >
                        · {programme.workstream3.completionPct}%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{programme.workstream3.subtitle}</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void executeEndpoint(
                      'WS3',
                      '/api/v1/production/readiness-programme/workstream-3',
                      {},
                      'Workstream 3 Risk & Security'
                    )
                  }
                  className="px-3.5 py-1.5 min-h-[34px] text-xs font-semibold rounded-md atlas-glass-subnode text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{busyAction === 'WS3' ? 'Verifying Controls...' : 'Run Risk & Security Suite'}</span>
                </button>
              </div>

              <div className="flex-1">
                {programme.workstream3.checks.map((item) => (
                  <CheckRow key={item.id} item={item} />
                ))}
              </div>
            </div>
          </div>

          {/* Remaining Actions / Human Prerequisites */}
          {programme.blockingItems.length > 0 && (
            <div className="p-3.5 border border-blue-500/25 bg-slate-500/[0.04] rounded-xl space-y-1.5">
              <div className="text-xs font-semibold text-blue-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Open Programme Actions ({programme.blockingItems.length})</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300 font-mono pl-5 list-disc">
                {programme.blockingItems.slice(0, 6).map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="py-8 text-center text-xs font-mono text-slate-400">
          Loading ATLAS Readiness Programme telemetry...
        </div>
      )}
    </section>
  );
};
