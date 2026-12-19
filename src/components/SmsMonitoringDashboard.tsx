import React, { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import type { StrategyMonitoringReport } from '../domain/smsMonitor';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';

export const SmsMonitoringDashboard: React.FC = () => {
  const { isAuthenticated, sessionVersion } = useAuth();
  const [reports, setReports] = useState<StrategyMonitoringReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverTimeEat, setServerTimeEat] = useState<string>('');

  const loadOverview = async (refresh: boolean = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await authorizedFetch(`/api/sms/overview${refresh ? '?refresh=1' : ''}`);
      if (res.status === 401) {
        setError('Sign in to access Strategy Monitoring System (SMS) 9-dimension health telemetry.');
        return;
      }
      const data = await safeParseJson<{
        success?: boolean;
        reports?: StrategyMonitoringReport[];
        serverTimeEat?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setError(data.reason || 'Failed to load SMS overview.');
        return;
      }
      if (Array.isArray(data.reports)) {
        setReports(data.reports);
        if (!selectedId && data.reports.length > 0) {
          setSelectedId(data.reports[0].reportId);
        }
      }
      if (data.serverTimeEat) setServerTimeEat(data.serverTimeEat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMS request error.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadOverview();
    } else {
      setError('Sign in to inspect Strategy Monitoring System (SMS) 5-axis health separation.');
    }
  }, [isAuthenticated, sessionVersion]);

  const handleRunEvaluation = async (symbol: string) => {
    setEvaluating(true);
    setError(null);
    try {
      const res = await authorizedFetch('/api/sms/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        report?: StrategyMonitoringReport;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.report) {
        setError(data.reason || 'SMS evaluation failed.');
        return;
      }
      setReports((prev) => [data.report!, ...prev.slice(0, 19)]);
      setSelectedId(data.report.reportId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMS evaluation request failed.');
    } finally {
      setEvaluating(false);
    }
  };

  const selected = reports.find((r) => r.reportId === selectedId) ?? reports[0] ?? null;

  const healthColor = (status: string) => {
    if (status === 'HEALTHY_VERIFIED' || status === 'HEALTHY') return 'text-emerald-400';
    if (status === 'HEALTHY_PROVISIONAL') return 'text-blue-300';
    if (status === 'WARNING' || status === 'INSUFFICIENT_DATA' || status === 'UNVERIFIED') {
      return 'text-blue-300';
    }
    return 'text-rose-400';
  };

  const evidenceColor = (status?: string) => {
    if (status === 'VERIFIED_EVIDENCE') return 'text-emerald-400';
    if (status === 'PROVISIONAL_EVIDENCE') return 'text-blue-300';
    if (status === 'INSUFFICIENT_EVIDENCE' || status === 'UNVERIFIED_EVIDENCE') return 'text-blue-300';
    return 'text-rose-400';
  };

  return (
    <div className="space-y-6">
      <div className="p-5 atlas-glass-panel-glow rounded-xl flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-blue-300 shrink-0" />
            <h2 className="text-base font-bold text-slate-100 tracking-tight">
              Strategy Monitoring System (SMS)
            </h2>
          </div>
          <div className="flex items-center flex-wrap gap-2 text-xs font-mono text-slate-400 mt-1 tabular-nums">
            <span>5 Layers</span>
            <span aria-hidden="true">·</span>
            <span>9 Dimensions</span>
            <span aria-hidden="true">·</span>
            <span>7 Drift Detectors</span>
            <span aria-hidden="true">·</span>
            <span>5-Axis Status Separation</span>
            <span aria-hidden="true">·</span>
            <span>EAT: {serverTimeEat || 'UTC+3'}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading || !isAuthenticated}
            onClick={() => void loadOverview(true)}
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono rounded-lg text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Refresh
          </button>
          <button
            type="button"
            disabled={evaluating || !isAuthenticated}
            onClick={() => void handleRunEvaluation(selected?.symbol ?? 'XAUUSD')}
            className="atlas-btn-primary px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
            <span>{evaluating ? 'Evaluating...' : 'Evaluate Strategy Now'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 border border-blue-500/35 bg-blue-500/[0.06] rounded-lg text-xs font-mono text-blue-300">
          {error}
        </div>
      )}

      {/* Strategy Roster Separating 5 Orthogonal Dimensions */}
      <div className="p-5 atlas-glass-panel rounded-xl overflow-x-auto">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <div className="text-xs font-semibold text-slate-200">
            5-Axis Separation: Lifecycle vs. Health vs. Evidence vs. Risk vs. Authority
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Observed-telemetry mode · Unvalidated/zero-fill strategies never report HEALTHY_VERIFIED
          </div>
        </div>

        {reports.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">
            {loading ? 'Loading observed SMS telemetry...' : 'No strategy monitoring reports loaded yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg bg-slate-500/[0.04]">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60 uppercase text-[11px]">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Strategy</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Lifecycle</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Health Status</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Evidence</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Risk Elig.</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Execution Auth</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">PSI</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Score</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Drift</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Recommendation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {reports.map((rep) => (
                  <tr
                    key={rep.reportId}
                    onClick={() => setSelectedId(rep.reportId)}
                    className={`cursor-pointer transition-colors hover:bg-blue-500/5 ${
                      selected?.reportId === rep.reportId ? 'bg-blue-500/12' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3.5 text-slate-200 font-semibold">{rep.strategyId}</td>
                    <td className="py-2.5 px-3.5 text-blue-300">{rep.symbol}</td>
                    <td className="py-2.5 px-3.5 text-slate-300">{rep.lifecycleStatus}</td>
                    <td className={`py-2.5 px-3.5 font-semibold ${healthColor(rep.healthStatus)}`}>
                      {rep.healthStatus}
                    </td>
                    <td className={`py-2.5 px-3.5 ${evidenceColor(rep.evidenceStatus)}`}>
                      {rep.evidenceStatus ?? 'UNVERIFIED_EVIDENCE'}
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-300">{rep.riskEligibility ?? 'RESTRICTED'}</td>
                    <td className="py-2.5 px-3.5 text-slate-300">{rep.executionAuthority ?? 'REVALIDATION_REQUIRED'}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {rep.psi !== null && rep.psi !== undefined ? rep.psi.toFixed(3) : rep.psiState ?? 'NOT_COMPUTED'}
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200">{rep.overallHealthScore}</td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">{rep.triggeredDriftCount}/7</td>
                    <td className="py-2.5 px-3.5 text-slate-200 font-semibold">{rep.recommendation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 9 Monitoring Dimensions */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="text-xs font-semibold text-slate-200 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              9 Monitoring Dimensions · {selected.strategyId} ({selected.symbol})
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
              {selected.dimensions.map((d) => (
                <div key={d.dimension} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-slate-200 font-semibold">{d.dimension}</div>
                    <div className="text-[11px] text-slate-400 truncate">{d.detail}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`font-bold ${healthColor(d.status)}`}>{d.status}</div>
                    <div className="text-[11px] text-slate-400">{d.score}/100</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 7 Drift Detectors + 5 Health Axes */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
            <div>
              <div className="text-xs font-semibold text-slate-200 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                7 Specialized Drift Detectors
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums mt-1">
                {selected.driftDetectors.map((det) => (
                  <div key={det.detector} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-slate-200 font-semibold">
                        {det.detector} Drift ({det.layer})
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{det.explanation}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-bold ${
                          det.severity === 'BREACHED'
                            ? 'text-rose-400'
                            : det.severity === 'ELEVATED'
                            ? 'text-blue-300'
                            : det.severity === 'NOT_COMPUTED'
                            ? 'text-slate-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {det.severity}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {det.metricValue !== null ? det.metricValue : 'N/A'} / {det.thresholdValue}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60">
              <div className="text-xs font-semibold text-slate-200 mb-2.5">
                5 Health Assessment Axes
              </div>
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-xs font-mono tabular-nums">
                {selected.healthAssessment5D.map((axis) => (
                  <div
                    key={axis.dimension}
                    className="p-2.5 flex items-center justify-between"
                  >
                    <span className="text-slate-300 truncate">{axis.dimension}</span>
                    <span className={axis.passed ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {axis.score}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
