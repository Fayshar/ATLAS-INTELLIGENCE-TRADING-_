import React, { useState } from 'react';
import type {
  AaciAgentDefinition,
  AaciAgentId,
  AaciAgentTaskRecord,
  AaciCommandOutcomeRecord,
  AaciComponentRegistryEntry,
  AaciDensityMode,
  AaciFeedbackMetrics,
} from '../../domain/aaciContracts';
import {
  Activity,
  Bot,
  CheckCircle2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

interface AaciAgentActivityPanelProps {
  isAuthenticated: boolean;
  density: AaciDensityMode;
  agents: readonly AaciAgentDefinition[];
  agentTasks: AaciAgentTaskRecord[];
  commands: AaciCommandOutcomeRecord[];
  feedbackMetrics: AaciFeedbackMetrics | null;
  componentRegistry: AaciComponentRegistryEntry[];
  onRunAgentTask: (agentId: AaciAgentId, objective: string) => Promise<void>;
  onApproveCommand: (commandId: string, digest: string) => Promise<void>;
  onRejectCommand: (commandId: string) => Promise<void>;
  onReconcileCommand: (commandId: string) => Promise<void>;
}

export const AaciAgentActivityPanel: React.FC<AaciAgentActivityPanelProps> = ({
  isAuthenticated,
  density,
  agents,
  agentTasks,
  commands,
  feedbackMetrics,
  componentRegistry,
  onRunAgentTask,
  onApproveCommand,
  onRejectCommand,
  onReconcileCommand,
}) => {
  const [subTab, setSubTab] = useState<'COMMANDS' | 'AGENTS' | 'FEEDBACK_REGISTRY'>('COMMANDS');
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);

  const awaitingApproval = commands.filter((c) => c.state === 'AWAITING_APPROVAL');
  const unknownCommands = commands.filter((c) => c.state === 'UNKNOWN_PENDING_RECONCILIATION');

  const triggerAgent = async (agent: AaciAgentDefinition) => {
    setRunningAgentId(agent.agentId);
    try {
      await onRunAgentTask(agent.agentId, `Bounded diagnostic via Command Centre: ${agent.purpose}`);
    } finally {
      setRunningAgentId(null);
    }
  };

  if (!isAuthenticated) return null;

  return (
    <section
      aria-label="Agent Activity, Approvals & Command Outcomes"
      className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
            <Bot className="w-4 h-4 text-blue-400" />
            <span>Region 7A · Bounded Agents, Approvals &amp; 12-State Command Outcomes</span>
          </h2>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            12 specialized bounded executors (no live order or self-escalation authority) · Digest-bound anti-replay approvals
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-0.5 p-1 atlas-segmented-group rounded-lg text-xs font-mono">
          {(['COMMANDS', 'AGENTS', 'FEEDBACK_REGISTRY'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === tab
                  ? 'bg-blue-500/18 border border-blue-500/35 text-blue-200 font-semibold'
                  : 'border border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab === 'COMMANDS'
                ? `Approvals & Outcomes (${awaitingApproval.length} pending)`
                : tab === 'AGENTS'
                ? `Bounded Agents (${agents.length})`
                : 'Feedback & Component Registry'}
            </button>
          ))}
        </div>
      </div>

      {/* Always-visible Pending Approvals & Unknown Command Warnings (even in COMPACT) */}
      {(awaitingApproval.length > 0 || unknownCommands.length > 0) && subTab !== 'COMMANDS' && (
        <div className="p-2.5 rounded-lg bg-blue-950/30 border border-blue-700/70 text-xs font-mono text-blue-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Attention: {awaitingApproval.length} proposal(s) awaiting approval · {unknownCommands.length} command(s) in UNKNOWN_PENDING_RECONCILIATION
          </span>
          <button
            type="button"
            onClick={() => setSubTab('COMMANDS')}
            className="px-2.5 py-1 rounded-lg atlas-glass-subnode border-blue-500/50 text-blue-200 whitespace-nowrap shrink-0"
          >
            Review Approvals
          </button>
        </div>
      )}

      {subTab === 'COMMANDS' && (
        <div className="space-y-3 text-xs font-mono">
          {commands.length === 0 ? (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-400">
              No staged AACI command proposals yet. Propose one via the Natural Language Bar or accept a safety-ranked recommendation.
            </div>
          ) : (
            <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg divide-y divide-slate-200 dark:divide-slate-700/50">
              {commands.slice(0, density === 'COMPACT' ? 4 : 12).map((cmd) => (
                <div key={cmd.commandId} className="p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {cmd.state === 'COMPLETED' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : cmd.state === 'UNKNOWN_PENDING_RECONCILIATION' || cmd.state === 'AWAITING_APPROVAL' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      ) : cmd.state === 'REJECTED' || cmd.state === 'FAILED' ? (
                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      ) : (
                        <Activity className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <span className="text-slate-100 font-semibold">{cmd.commandType}</span>
                      <span className="text-slate-400">({cmd.commandId})</span>
                    </div>
                    <span
                      className={`tabular-nums font-semibold ${
                        cmd.state === 'COMPLETED'
                          ? 'text-emerald-300'
                          : cmd.state === 'REJECTED' || cmd.state === 'FAILED'
                          ? 'text-rose-300'
                          : cmd.state === 'UNKNOWN_PENDING_RECONCILIATION' || cmd.state === 'AWAITING_APPROVAL'
                          ? 'text-blue-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {cmd.state}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-300">
                    {cmd.intendedOperation} · Scope: {cmd.targetScope} · Digest {cmd.operationDigest.slice(0, 10)}
                  </div>
                  {cmd.resultSummary && (
                    <div className="text-[11px] text-emerald-300">Outcome: {cmd.resultSummary}</div>
                  )}
                  {cmd.errorReason && (
                    <div className="text-[11px] text-rose-300">Notice: {cmd.errorReason}</div>
                  )}

                  {cmd.state === 'AWAITING_APPROVAL' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void onApproveCommand(cmd.commandId, cmd.operationDigest)}
                        className="px-2.5 py-1 rounded bg-emerald-950/60 border border-emerald-600 hover:border-emerald-400 text-emerald-200 text-[11px] flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Approve ({cmd.approvalRequirement})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRejectCommand(cmd.commandId)}
                        className="px-2.5 py-1 rounded bg-rose-950/50 border border-rose-700 hover:border-rose-500 text-rose-200 text-[11px]"
                      >
                        Reject
                      </button>
                    </div>
                  )}

                  {cmd.state === 'UNKNOWN_PENDING_RECONCILIATION' && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => void onReconcileCommand(cmd.commandId)}
                        className="px-2.5 py-1 rounded bg-blue-950/60 border border-blue-500 text-blue-200 text-[11px] flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Reconcile Outcome Now</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'AGENTS' && (
        <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
          <div className="xl:col-span-7 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-x divide-slate-200 dark:divide-slate-700/50">
            {agents.map((ag) => (
              <div key={ag.agentId} className="p-3.5 space-y-1.5 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-100 font-semibold">{ag.displayName}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums">{ag.maxDurationMs}ms cap</span>
                  </div>
                  <div className="text-[11px] text-slate-400">{ag.purpose}</div>
                  <div className="text-[10px] text-slate-500">
                    Tools: {ag.allowedTools.join(', ')} · Perms: {ag.permissionScope.join(', ')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={runningAgentId === ag.agentId}
                  onClick={() => void triggerAgent(ag)}
                  className="mt-2 py-1 px-2.5 rounded-lg atlas-glass-subnode text-blue-300 text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-3 h-3" />
                  <span>{runningAgentId === ag.agentId ? 'Executing...' : 'Run Bounded Task'}</span>
                </button>
              </div>
            ))}
          </div>

          <div className="xl:col-span-5 divide-y divide-slate-200 dark:divide-slate-700/50 max-h-[420px] overflow-y-auto">
            <div className="px-3.5 py-2.5 bg-slate-500/[0.04] text-slate-300 font-semibold">Recent Agent Task Executions</div>
            {agentTasks.length === 0 ? (
              <div className="p-3 text-slate-500 text-[11px]">No bounded agent tasks executed yet.</div>
            ) : (
              agentTasks.slice(0, 12).map((t) => (
                <div key={t.taskId} className="p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-100 font-semibold">{t.agentId}</span>
                    <span
                      className={`text-[10px] font-semibold tabular-nums ${
                        t.state === 'COMPLETED'
                          ? 'text-emerald-300'
                          : t.state === 'BLOCKED' || t.state === 'FAILED'
                          ? 'text-rose-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {t.state} ({t.durationMs ?? 0}ms)
                    </span>
                  </div>
                  {t.structuredOutput ? (
                    <>
                      <div className="text-[11px] text-blue-200">{t.structuredOutput.summary}</div>
                      <div className="text-[10px] text-slate-400">
                        {t.structuredOutput.findings.slice(0, 2).join(' · ')}
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-rose-300">{t.blockedReason || t.errorReason}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'FEEDBACK_REGISTRY' && (
        <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
          <div className="lg:col-span-5 p-3.5 space-y-2.5 tabular-nums">
            <div className="text-slate-200 font-semibold">Intelligence Feedback Metrics (AACI-010)</div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <div className="text-slate-400">Alert Precision</div>
                <div className="text-slate-100 font-bold">
                  {feedbackMetrics?.alertPrecisionPct !== null && feedbackMetrics?.alertPrecisionPct !== undefined
                    ? `${feedbackMetrics.alertPrecisionPct}%`
                    : 'UNVERIFIED'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Rec Acceptance</div>
                <div className="text-slate-100 font-bold">
                  {feedbackMetrics?.recommendationAcceptanceRatePct !== null && feedbackMetrics?.recommendationAcceptanceRatePct !== undefined
                    ? `${feedbackMetrics.recommendationAcceptanceRatePct}%`
                    : 'UNVERIFIED'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Agent Completion</div>
                <div className="text-slate-100 font-bold">
                  {feedbackMetrics?.agentTaskCompletionRatePct !== null && feedbackMetrics?.agentTaskCompletionRatePct !== undefined
                    ? `${feedbackMetrics.agentTaskCompletionRatePct}%`
                    : 'UNVERIFIED'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Ratings Logged</div>
                <div className="text-slate-100 font-bold">{feedbackMetrics?.totalFeedbackCount ?? 0}</div>
              </div>
            </div>
            <div className="text-[10px] text-slate-500">{feedbackMetrics?.epistemicNote}</div>
          </div>

          <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-700/50 max-h-[260px] overflow-y-auto">
            <div className="px-3.5 py-2 bg-slate-500/[0.04] text-slate-200 font-semibold">AACI Component Verification Registry</div>
            {componentRegistry.map((c) => (
              <div key={c.componentId} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-slate-100 font-semibold">{c.componentId} · {c.name}</span>
                  <div className="text-[10px] text-slate-500">{c.evidence}</div>
                </div>
                <span
                  className={`text-[10px] font-semibold ${
                    c.status === 'VERIFIED'
                      ? 'text-emerald-300'
                      : c.status === 'IMPLEMENTED_UNVERIFIED'
                      ? 'text-blue-300'
                      : 'text-blue-300'
                  }`}
                >
                  {c.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
