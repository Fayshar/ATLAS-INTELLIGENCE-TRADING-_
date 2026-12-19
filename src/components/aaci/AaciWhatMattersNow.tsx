import React from 'react';
import type {
  AaciDensityMode,
  AaciPredictiveAlert,
  AaciRecommendation,
  AaciSituationAssessment,
} from '../../domain/aaciContracts';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Radio,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';

interface AaciWhatMattersNowProps {
  isAuthenticated: boolean;
  density: AaciDensityMode;
  situations: AaciSituationAssessment[];
  alerts: AaciPredictiveAlert[];
  recommendations: AaciRecommendation[];
  onRecommendationDecision: (
    recommendationId: string,
    decision: 'ACCEPTED' | 'REJECTED'
  ) => Promise<void>;
  onAlertFeedback: (alertId: string, verdict: 'USEFUL' | 'FALSE_POSITIVE') => Promise<void>;
  onOpenAuth: () => void;
}

export const AaciWhatMattersNow: React.FC<AaciWhatMattersNowProps> = ({
  isAuthenticated,
  density,
  situations,
  alerts,
  recommendations,
  onRecommendationDecision,
  onAlertFeedback,
  onOpenAuth,
}) => {
  const activeAlerts = alerts.filter((a) => a.status === 'ACTIVE' || a.status === 'ESCALATED');
  const criticalAlerts = activeAlerts.filter((a) => a.severity === 'CRITICAL');
  const pendingRecs = recommendations.filter((r) => r.decisionState === 'PENDING');

  return (
    <section
      aria-label="What Matters Now Supervisory Panel"
      className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
        <div>
          <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Region 3 · What Matters Now (Situations, Predictive Alerts &amp; Ranked Actions)
          </h2>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            Forecasts explicitly distinguished from active incidents · Recommendations ranked by safety, urgency, materiality &amp; evidence
          </p>
        </div>
        <div className="text-xs font-mono text-slate-300 tabular-nums">
          Critical: <span className={criticalAlerts.length > 0 ? 'text-rose-300 font-bold' : 'text-emerald-300'}>{criticalAlerts.length}</span>
          {' · '}
          Active Alerts: {activeAlerts.length}
          {' · '}
          Pending Actions: {pendingRecs.length}
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300">
          <span>Sign in to inspect personalized AACI situation assessments, predictive warnings, and action approvals.</span>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3 py-1 rounded-lg atlas-btn-primary font-semibold whitespace-nowrap shrink-0"
          >
            Sign In
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs font-mono">
          {/* Left 7 cols: Priority Situations + Predictive Alerts */}
          <div className="xl:col-span-7 space-y-3">
            {/* Always-Visible Critical Alerts Banner even in COMPACT */}
            {criticalAlerts.length > 0 && (
              <div className="p-3 rounded-lg bg-rose-950/30 border border-rose-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-rose-300 font-bold">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>CRITICAL ALERTS &amp; SAFEGUARD WARNINGS (ALWAYS VISIBLE)</span>
                </div>
                {criticalAlerts.map((a) => (
                  <div key={a.alertId} className="text-rose-200 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      [{a.kindLabel}] {a.title} · Trigger: {a.triggeringCondition}
                    </span>
                    <span className="text-rose-300 tabular-nums">Conf {a.confidencePct}% · Esc {a.escalationCount}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Situation Assessments */}
            <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg divide-y divide-slate-200 dark:divide-slate-700/50 overflow-hidden">
              <div className="px-3 py-2 bg-slate-500/[0.04] text-slate-300 font-semibold flex items-center justify-between">
                <span>Situation Assessments (AACI-002)</span>
                <span className="text-[11px] text-slate-500 tabular-nums">{situations.length} evaluated</span>
              </div>
              {situations.slice(0, density === 'COMPACT' ? 2 : 5).map((sit) => (
                <div key={sit.situationId} className="px-3 py-2.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {sit.severity === 'CRITICAL' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      ) : sit.severity === 'WARNING' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      ) : (
                        <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <span
                        className={
                          sit.severity === 'CRITICAL'
                            ? 'text-rose-300 font-bold'
                            : sit.severity === 'WARNING'
                            ? 'text-blue-300 font-semibold'
                            : 'text-slate-100 font-semibold'
                        }
                      >
                        [{sit.severity}] {sit.title}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {sit.category} · {sit.sourceTag} · Conf {sit.confidencePct ?? 'N/A'}%
                    </span>
                  </div>
                  {density !== 'COMPACT' && (
                    <div className="text-[11px] text-slate-400">
                      Impact: {sit.potentialConsequences} · Next: <span className="text-blue-300">{sit.recommendedNextAction}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Predictive Alerts (Hidden only non-critical in COMPACT; forecasts distinguished from incidents) */}
            {density !== 'COMPACT' && (
              <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg divide-y divide-slate-200 dark:divide-slate-700/50 overflow-hidden">
                <div className="px-3 py-2 bg-slate-500/[0.04] text-slate-300 font-semibold flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-blue-400" />
                    <span>Predictive Alerts &amp; Early Warnings (AACI-003)</span>
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">{activeAlerts.length} active</span>
                </div>
                {activeAlerts.length === 0 ? (
                  <div className="px-3 py-3 text-[11px] text-slate-500 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Zero active predictive warnings or anomalies detected.</span>
                  </div>
                ) : (
                  activeAlerts.slice(0, 6).map((a) => (
                    <div key={a.alertId} className="px-3 py-2.5 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {a.severity === 'CRITICAL' ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          )}
                          <span className="text-slate-100 font-semibold">{a.title}</span>
                        </div>
                        <span className="text-[10px] text-blue-300 tabular-nums">
                          {a.kindLabel} · {a.severity} · {a.confidencePct}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Resolution: {a.resolutionCondition} · Investigate: {a.recommendedInvestigation}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                        <span>
                          Condition: {a.condition} · Affected: {a.affectedComponents.join(', ')}
                        </span>
                        <span className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void onAlertFeedback(a.alertId, 'USEFUL')}
                            className="text-emerald-400 hover:underline flex items-center gap-0.5"
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>Accurate</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onAlertFeedback(a.alertId, 'FALSE_POSITIVE')}
                            className="text-rose-400 hover:underline flex items-center gap-0.5"
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>False Positive</span>
                          </button>
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Right 5 cols: Safety-Ranked Recommendations (AACI-004) */}
          <div className="xl:col-span-5 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg divide-y divide-slate-200 dark:divide-slate-700/50 overflow-hidden">
            <div className="px-3 py-2 bg-slate-500/[0.04] text-slate-300 font-semibold flex items-center justify-between">
              <span>Safety-Ranked Recommendations (AACI-004)</span>
              <span className="text-[11px] text-slate-500 tabular-nums">{pendingRecs.length} pending</span>
            </div>
            {recommendations.slice(0, density === 'COMPACT' ? 2 : 5).map((rec, idx) => (
              <div key={rec.recommendationId} className="px-3 py-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-100 font-semibold">
                    #{idx + 1} [{rec.recommendationClass}] {rec.title}
                  </span>
                  <span className="text-[11px] text-blue-300 tabular-nums">
                    Rank {rec.compositeRankScore} · {rec.decisionState}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300">{rec.proposedAction}</div>
                <div className="text-[10px] text-slate-400">
                  Reason: {rec.reason} · Benefit: {rec.expectedBenefit}
                </div>
                {density !== 'COMPACT' && (
                  <div className="text-[10px] text-slate-500">
                    Downside: {rec.potentialDownside} · Method: {rec.confidenceMethodology} · Auth: {rec.approvalRequirement}
                  </div>
                )}
                {rec.decisionState === 'PENDING' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void onRecommendationDecision(rec.recommendationId, 'ACCEPTED')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/50 hover:border-emerald-400 text-emerald-200 text-[11px] whitespace-nowrap"
                    >
                      Stage Proposal
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRecommendationDecision(rec.recommendationId, 'REJECTED')}
                      className="px-2.5 py-1 rounded-lg atlas-glass-subnode hover:border-rose-500/60 text-slate-300 text-[11px] whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
