import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { useOptionalNotifications } from '../contexts/NotificationContext';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type { DeskTab } from '../types/atlas';

export type CopilotLaunchMode =
  | 'SYSTEM_BRIEF'
  | 'PRE_TRADE_BRIEF'
  | 'INCIDENT_TRIAGE'
  | 'OPERATOR_QA';

export interface CopilotLaunchContext {
  mode: CopilotLaunchMode;
  symbol?: string;
  question?: string;
  incidentSummary?: string;
  autoRun?: boolean;
}

interface CopilotResponsePayload {
  mode: CopilotLaunchMode;
  symbol: string;
  aiAvailable: boolean;
  executionStatus: 'LIVE_GEMINI_VERIFIED' | 'UNAVAILABLE';
  provider: 'google-genai' | 'none';
  modelUsed: string | null;
  unavailableReason: string | null;
  aiAnalysis: {
    headline: string;
    severity: 'CRITICAL' | 'WARNING' | 'INFO';
    diagnosis: string;
    recommendedActions: string[];
    riskCheck: string;
  } | null;
  telemetrySummary: {
    headline: string;
    facts: string[];
  };
  latencyMs: number;
  tokenUsage: {
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
  } | null;
  timestamp: string;
}

interface IntelligenceCopilotDrawerProps {
  open: boolean;
  launchContext: CopilotLaunchContext | null;
  defaultSymbol: string;
  onClose: () => void;
  onNavigateTab: (tab: DeskTab) => void;
}

export const IntelligenceCopilotDrawer: React.FC<IntelligenceCopilotDrawerProps> = ({
  open,
  launchContext,
  defaultSymbol,
  onClose,
  onNavigateTab,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const notifCtx = useOptionalNotifications();

  const [mode, setMode] = useState<CopilotLaunchMode>('SYSTEM_BRIEF');
  const [symbol, setSymbol] = useState<string>(defaultSymbol);
  const [question, setQuestion] = useState<string>('');
  const [incidentSummary, setIncidentSummary] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<CopilotResponsePayload | null>(null);

  const runAnalysis = useCallback(
    async (opts?: {
      nextMode?: CopilotLaunchMode;
      nextSymbol?: string;
      nextQuestion?: string;
      nextIncident?: string;
    }) => {
      if (!isAuthenticated) {
        setErrorMsg('Sign in required to invoke Intelligence Copilot telemetry analysis.');
        return;
      }
      const targetMode = opts?.nextMode ?? mode;
      const targetSymbol = opts?.nextSymbol ?? symbol;
      const targetQuestion = opts?.nextQuestion ?? question;
      const targetIncident = opts?.nextIncident ?? incidentSummary;

      setBusy(true);
      setErrorMsg(null);
      try {
        const res = await authorizedFetch('/api/gemini/copilot/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: targetMode,
            symbol: targetSymbol,
            question: targetQuestion || undefined,
            incidentSummary: targetIncident || undefined,
          }),
        });
        const data = await safeParseJson<CopilotResponsePayload & { success?: boolean; reason?: string; error?: string }>(res);
        if (!res.ok || !data.success) {
          setErrorMsg(data.reason || data.error || `Request failed (HTTP ${res.status})`);
          return;
        }
        setResult(data);
        notifCtx?.notify({
          category: 'AI',
          severity: data.aiAnalysis?.severity ?? 'INFO',
          title: data.aiAnalysis?.headline || data.telemetrySummary.headline,
          message:
            data.aiAnalysis?.diagnosis ||
            `Grounded telemetry brief generated (${data.executionStatus}).`,
          symbol: data.symbol,
          dedupeKey: `copilot-${data.mode}-${data.symbol}`,
        });
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Copilot request failed.');
      } finally {
        setBusy(false);
      }
    },
    [incidentSummary, isAuthenticated, mode, notifCtx, question, symbol]
  );

  useEffect(() => {
    if (!open) return;
    const nextMode = launchContext?.mode ?? 'SYSTEM_BRIEF';
    const nextSym = launchContext?.symbol || defaultSymbol;
    const nextQ = launchContext?.question || '';
    const nextInc = launchContext?.incidentSummary || '';
    setMode(nextMode);
    setSymbol(nextSym);
    setQuestion(nextQ);
    setIncidentSummary(nextInc);
    setErrorMsg(null);

    if (launchContext?.autoRun && isAuthenticated) {
      void runAnalysis({
        nextMode,
        nextSymbol: nextSym,
        nextQuestion: nextQ,
        nextIncident: nextInc,
      });
    }
  }, [open, launchContext, defaultSymbol, isAuthenticated]);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  useDialogA11y(open, onClose, closeBtnRef);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="ATLAS Intelligence Copilot"
    >
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-lg bg-[var(--bg-shell)] border-l border-[var(--border-subtle)] flex flex-col h-full shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg border border-[var(--accent-cyan)]/30 bg-[var(--accent-cyan)]/10 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">ATLAS Intelligence Copilot</h2>
              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                Advisory-Only · Grounded in Live Telemetry &amp; Risk Limits
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close Copilot"
            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector & Prompt Input */}
        <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
          <div className="atlas-segmented-group overflow-x-auto text-xs font-mono">
            {(
              [
                { id: 'SYSTEM_BRIEF', label: 'System Brief' },
                { id: 'PRE_TRADE_BRIEF', label: 'Pre-Trade' },
                { id: 'INCIDENT_TRIAGE', label: 'Incident Triage' },
                { id: 'OPERATOR_QA', label: 'Ask Copilot' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === item.id
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-100 border border-transparent'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {incidentSummary && (
            <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/35 text-xs font-mono text-rose-200">
              <div className="text-[10px] text-rose-400 uppercase mb-0.5">Incident Target</div>
              <div>{incidentSummary}</div>
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !busy) {
                  e.preventDefault();
                  void runAnalysis();
                }
              }}
              placeholder={
                mode === 'PRE_TRADE_BRIEF'
                  ? `Focus note for ${symbol} execution...`
                  : mode === 'INCIDENT_TRIAGE'
                  ? 'Describe symptom or click Analyze...'
                  : `Ask about ${symbol} regime, VaR, feeds, or risk...`
              }
              className="atlas-input flex-1 px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => void runAnalysis()}
              disabled={busy}
              className="atlas-btn-primary px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            >
              {busy ? (
                <Activity className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{busy ? 'Analyzing...' : 'Analyze'}</span>
            </button>
          </div>

          {!isAuthenticated && (
            <div className="flex items-center justify-between gap-2 text-xs font-mono text-blue-300 bg-blue-950/25 border border-blue-500/30 rounded-md px-3 py-2">
              <span>Sign in to synthesize live telemetry.</span>
              <button
                type="button"
                onClick={() => openAuthModal('SIGN_IN')}
                className="underline font-semibold whitespace-nowrap"
              >
                Sign In
              </button>
            </div>
          )}
        </div>

        {/* Output Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-950/35 border border-rose-500/40 text-xs font-mono text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!result && !busy && !errorMsg && (
            <div className="py-10 text-center space-y-3">
              <Sparkles className="w-6 h-6 text-blue-400 mx-auto opacity-80" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-200">
                  Real-Time Grounded Intelligence
                </p>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  Click Analyze to audit {symbol} microstructure, Risk Guardian constraints, feed health, or incident impact.
                </p>
              </div>
            </div>
          )}

          {result && (
            <div className="space-y-4">
              {/* Verification Provenance Strip */}
              <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-slate-400 pb-2 border-b border-slate-300/70 dark:border-slate-700/60 tabular-nums">
                <span className="flex items-center gap-1.5">
                  {result.aiAvailable ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                  )}
                  <span className={result.aiAvailable ? 'text-emerald-300 font-semibold' : 'text-blue-300 font-semibold'}>
                    {result.aiAvailable
                      ? `GEMINI VERIFIED · ${result.modelUsed}`
                      : `GEMINI UNAVAILABLE (${result.unavailableReason})`}
                  </span>
                </span>
                <span>
                  {result.latencyMs}ms
                  {result.tokenUsage ? ` · ${result.tokenUsage.totalTokens} tok` : ''}
                </span>
              </div>

              {/* AI Synthesis Card (only rendered if genuine Gemini call succeeded) */}
              {result.aiAnalysis && (
                <div className="p-4 rounded-xl atlas-glass-panel space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono">
                    <span
                      className={`font-bold ${
                        result.aiAnalysis.severity === 'CRITICAL'
                          ? 'text-rose-400'
                          : result.aiAnalysis.severity === 'WARNING'
                          ? 'text-blue-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {result.aiAnalysis.severity} · {result.symbol}
                    </span>
                    <span className="text-slate-500">Advisory Only</span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-100 leading-snug">
                    {result.aiAnalysis.headline}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {result.aiAnalysis.diagnosis}
                  </p>

                  {result.aiAnalysis.recommendedActions.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-mono text-slate-400 uppercase">
                        Recommended Operator Actions
                      </div>
                      <ul className="space-y-1 text-xs text-slate-200 list-disc pl-4">
                        {result.aiAnalysis.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] font-mono text-blue-200">
                    Risk Check: {result.aiAnalysis.riskCheck}
                  </div>
                </div>
              )}

              {/* Grounded Server Telemetry Facts */}
              <div className="p-4 rounded-xl border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] space-y-2">
                <div className="text-[11px] font-mono text-blue-300 font-semibold">
                  Grounded Server Snapshot · {result.telemetrySummary.headline}
                </div>
                <ul className="space-y-1.5 text-xs font-mono text-slate-300">
                  {result.telemetrySummary.facts.map((fact, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {fact}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Navigation Shortcuts */}
              <div className="flex items-center flex-wrap gap-2 pt-1 text-xs font-mono">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('EXECUTION_DESK');
                  }}
                  className="px-3 py-1.5 rounded-md atlas-glass-subnode text-blue-300 hover:text-white"
                >
                  Execution Desk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('RISK_CAPITAL');
                  }}
                  className="px-3 py-1.5 rounded-md atlas-glass-subnode text-blue-300 hover:text-white"
                >
                  Risk Guardian
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateTab('ALERT_CONSOLE');
                  }}
                  className="px-3 py-1.5 rounded-md atlas-glass-subnode text-rose-300 hover:text-white"
                >
                  Alert Console
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
