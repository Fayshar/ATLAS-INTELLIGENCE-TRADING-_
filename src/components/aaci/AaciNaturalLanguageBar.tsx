import React, { useEffect, useRef, useState } from 'react';
import type {
  AaciCommandOutcomeRecord,
  AaciNaturalLanguageResponse,
} from '../../domain/aaciContracts';
import {
  AlertTriangle,
  CheckCircle2,
  CornerDownLeft,
  HelpCircle,
  Lock,
  ShieldAlert,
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
}

const PRESET_QUERIES = [
  'What matters most right now?',
  'Why is ATLAS not trading right now?',
  'What is our biggest threat to capital?',
  'Explain current financial ledger (USD + UGX)',
  'Investigate broker adapter drift & reconciliation',
  'Run a market data quality diagnostic',
] as const;

export const AaciNaturalLanguageBar: React.FC<AaciNaturalLanguageBarProps> = ({
  isAuthenticated,
  onOpenAuth,
  onSubmitQuery,
  onApproveCommand,
  onRejectCommand,
  onSubmitFeedback,
  busy,
  lastResponse,
}) => {
  const [queryText, setQueryText] = useState('');
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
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

  const handlePresetClick = async (q: string) => {
    setQueryText(q);
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    setFeedbackSent(null);
    await onSubmitQuery(q);
  };

  const stagedCmd: AaciCommandOutcomeRecord | null = lastResponse?.proposedCommand ?? null;

  return (
    <section
      aria-label="Natural Language Command Interface"
      className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-cyan-400 shrink-0" />
          <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
            Region 2 · Adaptive Command &amp; Natural Language Interface (AACI-005)
          </h2>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Shortcut: Ctrl/Cmd+K · Typed Queries &amp; Staged Proposals Only (Zero Raw Execution)
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-wrap sm:flex-nowrap gap-2">
        <input
          ref={inputRef}
          type="text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder="Ask ATLAS anything: e.g. 'What matters most right now?', 'Why is Risk Guardian rejecting?', or 'Prepare research experiment on BTC/USD'"
          aria-label="Ask AACI Supervisory Intelligence"
          className="flex-1 min-w-0 px-3 py-2 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !queryText.trim()}
          className="px-4 py-2 rounded bg-cyan-950/70 border border-cyan-500 hover:bg-cyan-900/60 text-cyan-200 text-xs font-mono font-semibold flex items-center gap-1.5 disabled:opacity-50 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{busy ? 'Querying...' : 'Query AACI'}</span>
          <CornerDownLeft className="w-3 h-3 opacity-70" />
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
        <span className="text-slate-500 mr-1">Quick Intents:</span>
        {PRESET_QUERIES.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={busy}
            onClick={() => void handlePresetClick(preset)}
            className="px-2 py-1 rounded bg-slate-950 border border-slate-800 hover:border-cyan-600 text-slate-300 hover:text-cyan-200 transition-colors"
          >
            {preset}
          </button>
        ))}
      </div>

      {!isAuthenticated && (
        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs font-mono text-slate-400">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Operator sign-in required to run authenticated AACI queries, agents, and approvals.</span>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-2.5 py-1 rounded bg-slate-950 border border-cyan-600 text-cyan-300 hover:bg-cyan-950/50"
          >
            Sign In
          </button>
        </div>
      )}

      {lastResponse && (
        <div className="pt-3 border-t border-slate-800 space-y-2.5 text-xs font-mono bg-slate-950 rounded p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {lastResponse.injectionBlocked ? (
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              ) : lastResponse.needsClarification ? (
                <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span
                className={`font-bold ${
                  lastResponse.injectionBlocked
                    ? 'text-rose-300'
                    : lastResponse.needsClarification
                    ? 'text-amber-300'
                    : 'text-slate-100'
                }`}
              >
                {lastResponse.headline}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              Intent: {lastResponse.intent} · Source: {lastResponse.epistemicTag} ·{' '}
              {lastResponse.answeredAtEat.slice(11, 19)} EAT
            </div>
          </div>

          <ul className="space-y-1 text-slate-300 pl-1">
            {lastResponse.answerLines.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>

          {lastResponse.unavailableFacts.length > 0 && (
            <div className="text-[11px] text-amber-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Epistemic Caveat: {lastResponse.unavailableFacts.join(' | ')}</span>
            </div>
          )}

          {lastResponse.needsClarification && lastResponse.clarificationOptions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-slate-400">Select intent:</span>
              {lastResponse.clarificationOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => void handlePresetClick(opt)}
                  className="px-2.5 py-1 rounded bg-slate-900 border border-amber-700/70 hover:border-amber-400 text-amber-200 text-[11px]"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}

          {stagedCmd && stagedCmd.state === 'AWAITING_APPROVAL' && (
            <div className="mt-2 pt-2.5 border-t border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-cyan-300 font-semibold">
                  Staged Command Proposal ({stagedCmd.commandId}) · {stagedCmd.commandType}
                </span>
                <span className="text-[11px] text-amber-300">
                  Requires {stagedCmd.approvalRequirement} ({stagedCmd.requiredPermission})
                </span>
              </div>
              <div className="text-[11px] text-slate-300">
                Operation: {stagedCmd.intendedOperation} · Scope: {stagedCmd.targetScope}
              </div>
              <div className="text-[11px] text-slate-400">
                Expected Effects: {stagedCmd.expectedEffects.join(' · ')}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void onApproveCommand(stagedCmd.commandId, stagedCmd.operationDigest)}
                  className="px-3 py-1 rounded bg-emerald-950/60 border border-emerald-600 hover:border-emerald-400 text-emerald-200 font-semibold flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve &amp; Execute</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onRejectCommand(stagedCmd.commandId)}
                  className="px-3 py-1 rounded bg-rose-950/60 border border-rose-700 hover:border-rose-500 text-rose-200 flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject Proposal</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70 text-[10px] text-slate-500">
            <span>
              Backed by: {lastResponse.backedByQueryServices.join(', ')} · Refs:{' '}
              {lastResponse.evidenceRefs.join(', ') || 'LIVE_CONTEXT'}
            </span>
            <div className="flex items-center gap-2">
              {feedbackSent === lastResponse.queryId ? (
                <span className="text-emerald-400">Feedback logged (AACI-010)</span>
              ) : (
                <>
                  <span>Helpful?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedbackSent(lastResponse.queryId);
                      void onSubmitFeedback('NL_RESPONSE', lastResponse.queryId, 'USEFUL');
                    }}
                    className="text-emerald-300 hover:underline"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedbackSent(lastResponse.queryId);
                      void onSubmitFeedback('NL_RESPONSE', lastResponse.queryId, 'NOT_USEFUL');
                    }}
                    className="text-rose-300 hover:underline"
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
