import React, { useEffect, useRef, useState } from 'react';
import type {
  AaciCommandOutcomeRecord,
  AaciNaturalLanguageResponse,
} from '../../domain/aaciContracts';
import type { SelfInterrogationClientProjection } from '../../hooks/useMccTelemetry';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  CornerDownLeft,
  HelpCircle,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';

interface AaciNaturalLanguageBarProps {
  isAuthenticated: boolean;
  onOpenAuth: () => void;
  onSubmitQuery: (query: string) => Promise<AaciNaturalLanguageResponse | null>;
  onApproveCommand: (commandId: string, digest: string) => Promise<void>;
  onRejectCommand: (commandId: string) => Promise<void>;
  onSubmitFeedback: (
    targetType: 'NL_RESPONSE',
    targetId: string,
    verdict: 'USEFUL' | 'NOT_USEFUL'
  ) => Promise<void>;
  busy: boolean;
  lastResponse: AaciNaturalLanguageResponse | null;
  selfInterrogation?: SelfInterrogationClientProjection | null;
  interrogationBusy?: boolean;
  onRunInterrogationCycle?: () => Promise<unknown>;
  onResolveEscalation?: (
    escalationId: string,
    decision: 'ACKNOWLEDGE' | 'RESOLVE',
    note?: string
  ) => Promise<void>;
}

export const AaciNaturalLanguageBar: React.FC<AaciNaturalLanguageBarProps> = ({
  isAuthenticated,
  onOpenAuth,
  onSubmitQuery,
  onApproveCommand,
  onRejectCommand,
  onSubmitFeedback,
  busy,
  lastResponse,
  selfInterrogation = null,
  interrogationBusy = false,
  onRunInterrogationCycle,
  onResolveEscalation,
}) => {
  const [queryText, setQueryText] = useState('');
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    setFeedbackSent(null);
    await onSubmitQuery(queryText.trim());
  };

  const handleClarificationClick = async (q: string) => {
    setQueryText(q);
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    setFeedbackSent(null);
    await onSubmitQuery(q);
  };

  const stagedCmd: AaciCommandOutcomeRecord | null = lastResponse?.proposedCommand ?? null;
  const latestCycle = selfInterrogation?.latestCycle ?? null;
  const memory = selfInterrogation?.learningMemory ?? null;
  const pendingEscalations = selfInterrogation?.pendingEscalations ?? [];

  return (
    <section
      aria-label="Autonomous Self-Interrogation and Supervisory Query Engine"
      className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4"
    >
      {/* Internal Autonomous Self-Interrogation & Problem-Solving Engine (Replaces Quick Intents) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/60 pb-2.5">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Autonomous Self-Interrogation &amp; Problem-Solving Engine
              </h2>
              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                Internal continuous interrogation, evidence verification, bounded remediation &amp; adaptive learning · ATLAS_LIVE_TRADING_ENABLED=false
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Risk Guardian Independent · No Self-Promotion</span>
            </span>
            {onRunInterrogationCycle && (
              <button
                type="button"
                disabled={interrogationBusy}
                onClick={() => {
                  if (!isAuthenticated) {
                    onOpenAuth();
                    return;
                  }
                  void onRunInterrogationCycle();
                }}
                className="px-3 py-1.5 rounded-lg atlas-btn-primary text-xs font-mono font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${interrogationBusy ? 'animate-spin' : ''}`} />
                <span>{interrogationBusy ? 'Interrogating...' : 'Run Self-Interrogation'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Engine Verification Telemetry Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono">
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Internal Cycles Run
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {memory ? memory.totalCycles : 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Auto-Resolved Issues
            </div>
            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
              {memory ? memory.totalAutoResolutions : 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Verified Improvements
            </div>
            <div className="text-sm font-bold text-blue-700 dark:text-blue-300 tabular-nums mt-0.5">
              {memory ? memory.totalVerifiedImprovements : 0}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-800/40">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pending Owner Escalations
            </div>
            <div
              className={`text-sm font-bold tabular-nums mt-0.5 ${
                pendingEscalations.length > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {pendingEscalations.length}
            </div>
          </div>
        </div>

        {/* Pending Owner Escalations (ONLY matters requiring human intervention) */}
        {pendingEscalations.length > 0 && (
          <div className="p-3 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50/80 dark:bg-rose-950/25 space-y-2 text-xs font-mono">
            <div className="flex items-center gap-1.5 text-rose-800 dark:text-rose-300 font-bold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>EXCEPTIONAL OWNER ESCALATIONS ({pendingEscalations.length})</span>
            </div>
            {pendingEscalations.map((esc) => (
              <div
                key={esc.escalationId}
                className="pt-2 border-t border-rose-200 dark:border-rose-500/20 flex flex-wrap items-start justify-between gap-2"
              >
                <div className="space-y-0.5 flex-1 min-w-[220px]">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    [{esc.severity}] {esc.title} ({esc.type})
                  </div>
                  <div className="text-[11px] text-slate-700 dark:text-slate-300">{esc.reason}</div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-300">
                    Required Owner Action: {esc.recommendedOwnerAction}
                  </div>
                </div>
                {onResolveEscalation && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {esc.status === 'PENDING_OWNER' && (
                      <button
                        type="button"
                        disabled={interrogationBusy}
                        onClick={() => void onResolveEscalation(esc.escalationId, 'ACKNOWLEDGE')}
                        className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-blue-800 dark:text-blue-300 text-[11px] whitespace-nowrap"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={interrogationBusy}
                      onClick={() =>
                        void onResolveEscalation(
                          esc.escalationId,
                          'RESOLVE',
                          'Reviewed and resolved by owner'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-emerald-600/15 dark:bg-emerald-500/20 border border-emerald-600/40 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold whitespace-nowrap"
                    >
                      Mark Resolved
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Latest Autonomous Self-Interrogation Findings */}
        {latestCycle ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 overflow-hidden text-xs font-mono">
            <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-semibold">
                <Activity className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                <span>{latestCycle.ownerSummaryHeadline}</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {latestCycle.cycleId} · {latestCycle.executedAtEat.slice(11, 19)} EAT · Conf{' '}
                {latestCycle.overallConfidencePct}%
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {latestCycle.findings.map((finding) => (
                <div key={finding.probeId} className="px-3 py-2.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      [{finding.category}] {finding.internalQuestion}
                    </span>
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        finding.resolutionStatus === 'ESCALATED_TO_OWNER' ||
                        finding.resolutionStatus === 'DENIED_BY_BOUNDARY'
                          ? 'text-rose-700 dark:text-rose-300'
                          : finding.resolutionStatus === 'VERIFIED_IMPROVED' ||
                            finding.resolutionStatus === 'AUTO_RESOLVED'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {finding.resolutionStatus} · {finding.executedAction} ({finding.confidencePct}%)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Evidence: {finding.evidence.join(' · ')}
                  </div>
                  <div className="text-[11px] text-slate-700 dark:text-slate-300">
                    Outcome: {finding.beforeMetric} &rarr; {finding.afterMetric} ·{' '}
                    {finding.verificationSummary}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Learned: {finding.learningLesson}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700/60 text-xs font-mono text-slate-600 dark:text-slate-400">
            Internal self-interrogation engine runs continuously in the background server loop; sign in as Owner/Operator to inspect live autonomous findings and learning metrics.
          </div>
        )}
      </div>

      {/* Direct Typed Supervisory Query Bar */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
              Direct Owner Supervisory Query (AACI-005)
            </h3>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Shortcut: Alt+K · Typed Evidence Responses Only
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-wrap sm:flex-nowrap gap-2">
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Query verified ledger, stress posture, or bounded research status (e.g. 'Prepare research experiment on BTC/USD')"
            aria-label="Ask AACI Supervisory Intelligence"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg atlas-input text-xs font-mono placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={busy || !queryText.trim()}
            className="px-4 py-2 rounded-lg atlas-btn-primary text-xs font-mono font-semibold flex items-center gap-1.5 disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy ? 'Querying...' : 'Query AACI'}</span>
            <CornerDownLeft className="w-3 h-3 opacity-70" />
          </button>
        </form>
      </div>

      {!isAuthenticated && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
            <span>Operator sign-in required to run on-demand interrogation cycles, queries, and approvals.</span>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0"
          >
            Sign In
          </button>
        </div>
      )}

      {lastResponse && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 space-y-2.5 text-xs font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {lastResponse.injectionBlocked ? (
                <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
              ) : lastResponse.needsClarification ? (
                <HelpCircle className="w-4 h-4 text-blue-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              )}
              <span
                className={`font-bold ${
                  lastResponse.injectionBlocked
                    ? 'text-rose-700 dark:text-rose-300'
                    : lastResponse.needsClarification
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {lastResponse.headline}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Intent: {lastResponse.intent} · Source: {lastResponse.epistemicTag} ·{' '}
              {lastResponse.answeredAtEat.slice(11, 19)} EAT
            </div>
          </div>

          <ul className="space-y-1 text-slate-700 dark:text-slate-300 pl-1">
            {lastResponse.answerLines.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>

          {lastResponse.unavailableFacts.length > 0 && (
            <div className="text-[11px] text-blue-700 dark:text-blue-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Epistemic Caveat: {lastResponse.unavailableFacts.join(' | ')}</span>
            </div>
          )}

          {lastResponse.needsClarification && lastResponse.clarificationOptions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Select intent:</span>
              {lastResponse.clarificationOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => void handleClarificationClick(opt)}
                  className="px-2.5 py-1 rounded-lg atlas-glass-subnode border-blue-500/40 text-blue-800 dark:text-blue-200 text-[11px]"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}

          {stagedCmd && stagedCmd.state === 'AWAITING_APPROVAL' && (
            <div className="mt-2 pt-2.5 border-t border-slate-200 dark:border-slate-700/60 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-blue-700 dark:text-blue-300 font-semibold">
                  Staged Command Proposal ({stagedCmd.commandId}) · {stagedCmd.commandType}
                </span>
                <span className="text-[11px] text-blue-700 dark:text-blue-300">
                  Requires {stagedCmd.approvalRequirement} ({stagedCmd.requiredPermission})
                </span>
              </div>
              <div className="text-[11px] text-slate-700 dark:text-slate-300">
                Operation: {stagedCmd.intendedOperation} · Scope: {stagedCmd.targetScope}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Expected Effects: {stagedCmd.expectedEffects.join(' · ')}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void onApproveCommand(stagedCmd.commandId, stagedCmd.operationDigest)}
                  className="px-3 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/50 hover:border-emerald-400 text-emerald-800 dark:text-emerald-200 font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve &amp; Execute</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onRejectCommand(stagedCmd.commandId)}
                  className="px-3 py-1 rounded-lg bg-rose-500/15 border border-rose-500/50 hover:border-rose-400 text-rose-800 dark:text-rose-200 flex items-center gap-1 whitespace-nowrap"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject Proposal</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-700/60 text-[10px] text-slate-500">
            <span>
              Backed by: {lastResponse.backedByQueryServices.join(', ')} · Refs:{' '}
              {lastResponse.evidenceRefs.join(', ') || 'LIVE_CONTEXT'}
            </span>
            <div className="flex items-center gap-2">
              {feedbackSent === lastResponse.queryId ? (
                <span className="text-emerald-600 dark:text-emerald-400">Feedback logged (AACI-010)</span>
              ) : (
                <>
                  <span>Helpful?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedbackSent(lastResponse.queryId);
                      void onSubmitFeedback('NL_RESPONSE', lastResponse.queryId, 'USEFUL');
                    }}
                    className="text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedbackSent(lastResponse.queryId);
                      void onSubmitFeedback('NL_RESPONSE', lastResponse.queryId, 'NOT_USEFUL');
                    }}
                    className="text-rose-700 dark:text-rose-300 hover:underline"
                  >
                    No
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
