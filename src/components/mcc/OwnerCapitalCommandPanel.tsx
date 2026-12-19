import React from 'react';
import type { DeskTab, SystemIncident } from '../../types/atlas';
import type { SelfInterrogationClientProjection } from '../../hooks/useMccTelemetry';
import { formatUsd } from '../../lib/formatters';
import {
  Activity,
  ArrowRight,
  Brain,
  CheckCircle2,
  Landmark,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';

export interface OwnerCapitalCommandPanelProps {
  isAuthenticated: boolean;
  verifiedCapitalUsd: number;
  verifiedCapitalUgx: number;
  initialCapitalUsd: number;
  netProfitUsd: number;
  netProfitUgx: number;
  dailyPnlUsd: number;
  availableWithdrawalsUsd: number;
  availableWithdrawalsUgx: number;
  ledgerCompletenessPct: number;
  openPositionsCount: number;
  annualObjectiveStatus: string;
  serverKsTripped: boolean;
  passedGates: number;
  totalGates: number;
  survivalState: string;
  selfInterrogation: SelfInterrogationClientProjection | null;
  interrogationBusy: boolean;
  criticalIncidents: SystemIncident[];
  onRunInterrogationCycle: () => Promise<unknown>;
  onResolveEscalation: (
    escalationId: string,
    decision: 'ACKNOWLEDGE' | 'RESOLVE',
    note?: string
  ) => Promise<void>;
  onOpenAuth: () => void;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

export const OwnerCapitalCommandPanel: React.FC<OwnerCapitalCommandPanelProps> = ({
  isAuthenticated,
  verifiedCapitalUsd,
  verifiedCapitalUgx,
  initialCapitalUsd,
  netProfitUsd,
  netProfitUgx,
  dailyPnlUsd,
  availableWithdrawalsUsd,
  availableWithdrawalsUgx,
  ledgerCompletenessPct,
  openPositionsCount,
  annualObjectiveStatus,
  serverKsTripped,
  passedGates,
  totalGates,
  survivalState,
  selfInterrogation,
  interrogationBusy,
  criticalIncidents,
  onRunInterrogationCycle,
  onResolveEscalation,
  onOpenAuth,
  onNavigateTab,
}) => {
  const returnPct =
    initialCapitalUsd > 0 ? Number(((netProfitUsd / initialCapitalUsd) * 100).toFixed(2)) : 0;
  const pendingEscalations = selfInterrogation?.pendingEscalations ?? [];
  const latestCycle = selfInterrogation?.latestCycle ?? null;
  const memory = selfInterrogation?.learningMemory ?? null;
  const exceptionalCount =
    pendingEscalations.length + criticalIncidents.length + (serverKsTripped ? 1 : 0);

  return (
    <section
      aria-label="Owner Capital and Outcome Command"
      className="atlas-glass-panel-glow rounded-xl p-5 sm:p-6 space-y-5"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700/60 pb-4">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono">
            <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="atlas-display-title text-[15px] sm:text-base uppercase tracking-[0.04em] text-slate-900 dark:text-slate-50">
              Owner Capital &amp; Outcome Command
            </h2>
            <span className="text-slate-400 dark:text-slate-600 hidden sm:inline">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold break-all sm:break-normal">
              <Lock className="w-3 h-3 shrink-0" />
              <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Verified equity, net profit, performance, withdrawable cash, Risk Guardian protection &amp; owner-only exceptional escalations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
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
            className="px-3 py-1.5 rounded-lg atlas-btn-primary font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${interrogationBusy ? 'animate-spin' : ''}`} />
            <span>{interrogationBusy ? 'Self-Interrogating...' : 'Run Self-Interrogation'}</span>
          </button>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
              className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-blue-800 dark:text-blue-300 font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <span>Cash &amp; Withdrawals</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 6 Primary Owner Financial & Protection Outcomes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-200 dark:bg-slate-700/60 border border-slate-200 dark:border-slate-700/60 rounded-xl overflow-hidden tabular-nums">
        {/* 1. Verified Capital */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Verified Capital</span>
            <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div className="atlas-kpi-value text-xl text-slate-900 dark:text-slate-50 break-words">
            {formatUsd(verifiedCapitalUsd)}
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            UGX {Math.round(verifiedCapitalUgx).toLocaleString()} · {ledgerCompletenessPct.toFixed(1)}% verified
          </div>
        </button>

        {/* 2. Net Profit */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Net Profit</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div
            className={`atlas-kpi-value text-xl break-words ${
              netProfitUsd >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {netProfitUsd >= 0 ? '+' : ''}
            {formatUsd(netProfitUsd)}
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            {netProfitUgx >= 0 ? '+' : ''}UGX {Math.round(netProfitUgx).toLocaleString()}
          </div>
        </button>

        {/* 3. Portfolio Performance */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('EXECUTION_DESK')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Portfolio Performance</span>
            <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div
            className={`atlas-kpi-value text-xl break-words ${
              returnPct >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {returnPct >= 0 ? '+' : ''}
            {returnPct.toFixed(2)}%
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            Today {dailyPnlUsd >= 0 ? '+' : ''}
            {formatUsd(dailyPnlUsd)} · {openPositionsCount} Pos · {annualObjectiveStatus}
          </div>
        </button>

        {/* 4. Available Withdrawals */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Available Withdrawals</span>
            <Wallet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div className="atlas-kpi-value text-xl text-slate-900 dark:text-slate-50 break-words">
            {formatUsd(availableWithdrawalsUsd)}
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            UGX {Math.round(availableWithdrawalsUgx).toLocaleString()} · Owner Cash Policy
          </div>
        </button>

        {/* 5. Capital Protection */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Capital Protection</span>
            {serverKsTripped ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
          </div>
          <div
            className={`atlas-kpi-value text-xl break-words ${
              serverKsTripped
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {serverKsTripped ? 'HALTED LOCK' : 'PROTECTED'}
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            {passedGates}/{totalGates} Gates · {survivalState}
          </div>
        </button>

        {/* 6. Exceptional Alerts */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('AI_INTELLIGENCE', 'SUPERVISORY_AACI')}
          className="min-w-0 p-4 sm:p-5 bg-white dark:bg-[#0e131d] text-left flex flex-col justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#141b28] transition-colors"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
            <span>Exceptional Alerts</span>
            {exceptionalCount > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
          </div>
          <div
            className={`atlas-kpi-value text-xl break-words ${
              exceptionalCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {exceptionalCount > 0 ? `${exceptionalCount} Escalated` : '0 Owner Actions'}
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-snug break-words">
            {exceptionalCount > 0
              ? 'Owner review required'
              : 'All internal issues auto-handled'}
          </div>
        </button>
      </div>

      {/* Exceptional Owner Escalations (Shown strictly when owner decision or intervention is required) */}
      {pendingEscalations.length > 0 && (
        <div className="p-3.5 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50/80 dark:bg-rose-950/25 space-y-2 text-xs font-mono">
          <div className="flex items-center justify-between gap-2 text-rose-800 dark:text-rose-300 font-bold">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>EXCEPTIONAL OWNER INTERVENTION QUEUE ({pendingEscalations.length})</span>
            </span>
            <span className="text-[11px] font-normal">
              Routine issues are resolved internally without bothering owner
            </span>
          </div>
          {pendingEscalations.map((esc) => (
            <div
              key={esc.escalationId}
              className="pt-2 border-t border-rose-200 dark:border-rose-500/20 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="space-y-0.5 min-w-[220px] flex-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  [{esc.severity}] {esc.title}
                </div>
                <div className="text-[11px] text-slate-700 dark:text-slate-300">
                  {esc.reason} · Action: {esc.recommendedOwnerAction}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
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
                      'Owner reviewed and resolved escalation from Command Centre'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-emerald-600/15 dark:bg-emerald-500/20 border border-emerald-600/40 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold whitespace-nowrap"
                >
                  Mark Resolved
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Autonomous Self-Interrogation & Learning Engine Outcome Digest */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/60 bg-slate-50/75 dark:bg-slate-800/40 p-4 space-y-2.5 text-xs font-mono">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold">
            <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
            <span>
              Autonomous Self-Interrogation Engine ·{' '}
              {latestCycle
                ? latestCycle.ownerSummaryHeadline
                : 'Continuously verifying capital, risk gates, broker sync & calibration internally.'}
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
            Cycles {memory?.totalCycles ?? 0} · Auto-Resolved {memory?.totalAutoResolutions ?? 0} · Verified{' '}
            {memory?.totalVerifiedImprovements ?? 0}
          </div>
        </div>

        {latestCycle && latestCycle.findings.some((f) => f.resolutionStatus !== 'MONITORING') && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-700/60">
            {latestCycle.findings
              .filter((f) => f.resolutionStatus !== 'MONITORING')
              .slice(0, 4)
              .map((f) => (
                <div
                  key={f.probeId}
                  className="text-[11px] text-slate-700 dark:text-slate-300 flex items-start justify-between gap-2"
                >
                  <span>
                    <strong className="text-slate-900 dark:text-slate-100">[{f.category}]</strong>{' '}
                    {f.verificationSummary}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-300 shrink-0 font-semibold">
                    {f.resolutionStatus}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};
