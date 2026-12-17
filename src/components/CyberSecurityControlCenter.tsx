import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import type {
  QuarantineRecord,
  SecurityDecisionPayload,
  SecurityIncidentRecord,
  SystemSecurityState,
  ThreatCategory,
} from '../security/firewall/core/types';
import type {
  PendingRecoveryRequest,
  SecurityStateTransition,
} from '../security/firewall/response/RecoveryController';

interface UsfTelemetrySnapshot {
  authority: string;
  securityState: SystemSecurityState;
  policyVersion: string;
  policyIntegrityValid: boolean;
  policyManifestHash: string;
  liveTradingHardLock: boolean;
  metrics: {
    threatsDetected: number;
    threatsContained: number;
    deniedRequests: number;
    quarantinedRequests: number;
    escalatedRequests: number;
    totalEvaluations: number;
    activeQuarantinesCount: number;
    openIncidentsCount: number;
    wafBlockedCount: number;
    ddosBlockedCount: number;
    auditChainValid: boolean;
    mttdMs: number;
    mttcMs: number;
    mttrMs: number;
  };
  threatCategories: Record<ThreatCategory, number>;
  activeQuarantines: QuarantineRecord[];
  recentIncidents: SecurityIncidentRecord[];
  recentDecisions: SecurityDecisionPayload[];
  stateTransitions: SecurityStateTransition[];
  pendingRecoveries: PendingRecoveryRequest[];
  encryptionStatus: {
    activeKeyId: string;
    totalKeys: number;
    rotatedKeys: number;
    algorithm: string;
  };
  timestamp: string;
}

interface CyberSecurityControlCenterProps {
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  mfaEnabled: boolean;
  authProvider: string | null;
  openAuthModal: (mode: 'SIGN_IN' | 'SECURITY') => void;
  auditChainValid?: boolean | null;
}

function getSecurityStateStyle(state: SystemSecurityState): string {
  if (state === 'NOMINAL') {
    return 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300';
  }
  if (state === 'DEGRADED' || state === 'WARNING') {
    return 'bg-amber-950/70 border-amber-500/40 text-amber-300';
  }
  return 'bg-rose-950/70 border-rose-500/40 text-rose-300';
}

function getSeverityTextClass(severity: string): string {
  switch (severity) {
    case 'CRITICAL':
    case 'HIGH':
      return 'text-rose-400';
    case 'MEDIUM':
      return 'text-amber-300';
    default:
      return 'text-cyan-300';
  }
}

export const CyberSecurityControlCenter: React.FC<CyberSecurityControlCenterProps> = ({
  user,
  mfaEnabled,
  authProvider,
  openAuthModal,
  auditChainValid,
}) => {
  const [telemetry, setTelemetry] = useState<UsfTelemetrySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [recoveryTargetState, setRecoveryTargetState] = useState<SystemSecurityState>('NOMINAL');
  const [recoveryReason, setRecoveryReason] = useState('');
  const [quarantineIdInput, setQuarantineIdInput] = useState('');
  const [totpCode, setTotpCode] = useState('');

  const loadTelemetry = useCallback(async () => {
    if (!user) {
      setTelemetry(null);
      setErrorMsg(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/telemetry');
      const data = await safeParseJson<{ success?: boolean; reason?: string; error?: string } & Partial<UsfTelemetrySnapshot>>(res);
      if (!res.ok || !data.success || !data.metrics) {
        setErrorMsg(data.reason || data.error || `Security telemetry unavailable (HTTP ${res.status}).`);
        return;
      }
      setTelemetry(data as UsfTelemetrySnapshot);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load USF telemetry.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry]);

  const handleVerifyPolicies = async () => {
    setBusyAction(true);
    setFeedbackMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/policy/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        snapshot?: { version?: string; valid?: boolean; tampered?: boolean; errorReason?: string };
      }>(res);
      if (!res.ok || !data.success) {
        setFeedbackMsg(
          data.snapshot?.errorReason ||
            data.reason ||
            data.error ||
            'Policy integrity verification alert.'
        );
      } else {
        setFeedbackMsg(
          `Policy manifest v${data.snapshot?.version ?? 'unknown'} verified intact against canonical SHA-256 baseline.`
        );
      }
      await loadTelemetry();
    } catch (err: unknown) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Policy verification request failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    setFeedbackMsg(null);
    try {
      const trimmedTotp = totpCode.trim();
      const res = await authorizedFetch('/api/security/firewall/recover/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetState: recoveryTargetState,
          reason: recoveryReason.trim() || 'Human operator security review & recovery request',
          ...(quarantineIdInput.trim() ? { quarantineIdToRelease: quarantineIdInput.trim() } : {}),
          ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        recoveryRequest?: PendingRecoveryRequest;
      }>(res);
      if (!res.ok || !data.success) {
        setFeedbackMsg(data.reason || data.error || 'Recovery request rejected by Unified Security Firewall.');
        return;
      }
      setRecoveryReason('');
      setQuarantineIdInput('');
      setFeedbackMsg(
        `Recovery request ${data.recoveryRequest?.recoveryRequestId ?? ''} logged. A second independent human operator with MFA must approve execution.`
      );
      await loadTelemetry();
    } catch (err: unknown) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Recovery request failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleApproveRecovery = async (recoveryRequestId: string) => {
    setBusyAction(true);
    setFeedbackMsg(null);
    try {
      const trimmedTotp = totpCode.trim();
      const res = await authorizedFetch('/api/security/firewall/recover/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recoveryRequestId,
          ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        securityState?: SystemSecurityState;
        resolvedIncidents?: number;
      }>(res);
      if (!res.ok || !data.success) {
        setFeedbackMsg(data.reason || data.error || 'Dual-control recovery approval rejected.');
        return;
      }
      setFeedbackMsg(
        `Recovery approved. Security state transitioned to ${data.securityState ?? 'NOMINAL'} (${data.resolvedIncidents ?? 0} incidents resolved).`
      );
      await loadTelemetry();
    } catch (err: unknown) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Recovery approval failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const activeCategoryEntries = telemetry
    ? (Object.entries(telemetry.threatCategories) as Array<[ThreatCategory, number]>).filter(
        ([, count]) => count > 0
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Header & Operational Telemetry Contract */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-cyan-500/12 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0" />
              <h2 className="text-sm font-bold text-slate-100">
                Unified Security Firewall (USF) · Cyber Security Control Center
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Independent default-deny zero-trust authority enforcing AI domain isolation, WAF/DDoS screening, Risk Guardian boundaries, and dual-control recovery.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {telemetry && (
              <span
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold ${getSecurityStateStyle(
                  telemetry.securityState
                )}`}
              >
                STATE: {telemetry.securityState}
              </span>
            )}
            <button
              type="button"
              disabled={!user || busyAction}
              onClick={() => void handleVerifyPolicies()}
              className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Verify Policy Integrity</span>
            </button>
            <button
              type="button"
              disabled={!user || loading}
              onClick={() => void loadTelemetry()}
              className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Security</span>
            </button>
          </div>
        </div>

        {/* Authoritative Telemetry Contract Strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-cyan-500/12 atlas-recessed-surface rounded-xl text-xs font-mono tabular-nums">
          <div className="p-3">
            <span className="text-[11px] text-slate-500 block font-sans">Authority &amp; Source</span>
            <span className="text-cyan-300 font-semibold">Independent USF Engine</span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-slate-500 block font-sans">Policy Bundle</span>
            <span className={telemetry?.policyIntegrityValid === false ? 'text-rose-400 font-bold' : 'text-emerald-400 font-semibold'}>
              {telemetry
                ? `v${telemetry.policyVersion} · ${telemetry.policyIntegrityValid ? 'Intact' : 'Tamper Alert'}`
                : 'Awaiting Auth'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-slate-500 block font-sans">Live Execution Lock</span>
            <span className="text-emerald-400 font-semibold">
              {telemetry ? (telemetry.liveTradingHardLock ? 'HARD-LOCKED (Paper)' : 'Unlocked') : 'HARD-LOCKED'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-slate-500 block font-sans">Encryption Ring</span>
            <span className="text-slate-200 font-semibold">
              {telemetry
                ? `${telemetry.encryptionStatus.algorithm} (${telemetry.encryptionStatus.activeKeyId})`
                : 'AES-256-GCM'}
            </span>
          </div>
          <div className="p-3">
            <span className="text-[11px] text-slate-500 block font-sans">Last Snapshot</span>
            <span className="text-slate-200 font-semibold">
              {telemetry ? new Date(telemetry.timestamp).toLocaleTimeString() : '—'}
            </span>
          </div>
        </div>

        {feedbackMsg && (
          <div className="p-3 rounded-lg atlas-recessed-surface border border-cyan-500/35 text-xs font-mono text-cyan-200">
            {feedbackMsg}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg atlas-recessed-surface border border-rose-500/40 text-xs font-mono text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!user ? (
          <div className="py-10 text-center space-y-3 rounded-xl atlas-recessed-surface">
            <Lock className="w-7 h-7 text-cyan-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              Security telemetry and containment controls require authenticated operator identity
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Default-deny policy enforcement conceals internal firewall decision records, active quarantines, and forensic audit evidence from unauthenticated sessions.
            </p>
            <button
              type="button"
              onClick={() => openAuthModal('SIGN_IN')}
              className="px-4 py-2 min-h-[38px] rounded-lg atlas-btn-primary text-xs font-semibold"
            >
              Sign In to Open Security Console
            </button>
          </div>
        ) : loading && !telemetry ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">
            Loading live Unified Security Firewall telemetry...
          </div>
        ) : telemetry ? (
          <div className="space-y-6">
            {/* Primary Metrics Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs font-mono tabular-nums">
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">Threats Detected</span>
                <span className={`text-base font-bold ${telemetry.metrics.threatsDetected > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {telemetry.metrics.threatsDetected}
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">Contained</span>
                <span className="text-base font-bold text-cyan-300">
                  {telemetry.metrics.threatsContained}
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">Denied / Escalated</span>
                <span className="text-base font-bold text-slate-100">
                  {telemetry.metrics.deniedRequests} / {telemetry.metrics.escalatedRequests}
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">WAF / DDoS Blocks</span>
                <span className="text-base font-bold text-rose-300">
                  {telemetry.metrics.wafBlockedCount} / {telemetry.metrics.ddosBlockedCount}
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">Active Quarantines</span>
                <span className={`text-base font-bold ${telemetry.metrics.activeQuarantinesCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {telemetry.metrics.activeQuarantinesCount}
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">MTTD / MTTC / MTTR</span>
                <span className="text-sm font-bold text-slate-200">
                  {telemetry.metrics.mttdMs} / {telemetry.metrics.mttcMs} / {telemetry.metrics.mttrMs}ms
                </span>
              </div>
              <div className="p-3.5 rounded-xl atlas-recessed-surface">
                <span className="text-[11px] text-slate-500 block font-sans">Audit Chain</span>
                <span className={`text-sm font-bold inline-flex items-center gap-1 ${(telemetry.metrics.auditChainValid && auditChainValid !== false) ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {(telemetry.metrics.auditChainValid && auditChainValid !== false) ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                    </>
                  ) : (
                    <>
                      <ShieldOff className="w-3.5 h-3.5" /> Broken
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Active Quarantines & Dual-Control Human Recovery */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Active Quarantines + Threat Categories (6 cols) */}
              <div className="lg:col-span-6 space-y-4">
                <div className="atlas-recessed-surface rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#050d1e] border-b border-cyan-500/15 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">
                      Active Containment Quarantines ({telemetry.activeQuarantines.length})
                    </span>
                    <span className="font-mono text-slate-400">
                      Open Incidents: {telemetry.metrics.openIncidentsCount}
                    </span>
                  </div>
                  {telemetry.activeQuarantines.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-400">
                      No active actor, session, IP, agent, or component quarantines.
                    </div>
                  ) : (
                    <div className="divide-y divide-cyan-500/10 max-h-56 overflow-y-auto text-xs font-mono">
                      {telemetry.activeQuarantines.map((q) => (
                        <div key={q.quarantineId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-slate-100 font-semibold truncate">
                              [{q.scopeType}] {q.targetId}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {q.quarantineId} · {q.reasonCode} ·{' '}
                              <span className={getSeverityTextClass(q.severity)}>{q.severity}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setQuarantineIdInput(q.quarantineId)}
                            className="px-2.5 py-1 rounded-md atlas-glass-subnode text-[11px] text-cyan-300 whitespace-nowrap shrink-0"
                          >
                            Select for Release
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Threat Category Breakdown */}
                <div className="atlas-recessed-surface rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#050d1e] border-b border-cyan-500/15 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">Triggered Threat Categories</span>
                    <span className="font-mono text-slate-400">
                      Total Evaluations: {telemetry.metrics.totalEvaluations.toLocaleString()}
                    </span>
                  </div>
                  {activeCategoryEntries.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      Zero threat category triggers recorded since firewall startup.
                    </div>
                  ) : (
                    <div className="divide-y divide-cyan-500/10 text-xs font-mono">
                      {activeCategoryEntries.map(([category, count]) => (
                        <div key={category} className="px-4 py-2 flex items-center justify-between">
                          <span className="text-slate-300">{category}</span>
                          <span className="text-amber-300 font-bold tabular-nums">{count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Dual-Control Human Recovery & Containment Release (6 cols) */}
              <div className="lg:col-span-6 atlas-recessed-surface rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between border-b border-cyan-500/15 pb-2.5">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
                    <h3 className="text-xs font-bold text-slate-100">
                      Dual-Control Human Recovery &amp; Quarantine Release
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {mfaEnabled || authProvider === 'firebase' ? 'MFA Active' : 'MFA Required'}
                  </span>
                </div>

                <form onSubmit={handleRequestRecovery} className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="usf-target-state" className="block text-[11px] text-slate-400 mb-1">
                        Target Security State
                      </label>
                      <select
                        id="usf-target-state"
                        value={recoveryTargetState}
                        onChange={(e) => setRecoveryTargetState(e.target.value as SystemSecurityState)}
                        className="w-full px-2.5 py-2 rounded-lg atlas-input text-xs font-mono"
                      >
                        <option value="NOMINAL">NOMINAL</option>
                        <option value="DEGRADED">DEGRADED (Limited Mode)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="usf-quarantine-id" className="block text-[11px] text-slate-400 mb-1">
                        Quarantine ID (Optional)
                      </label>
                      <input
                        id="usf-quarantine-id"
                        type="text"
                        value={quarantineIdInput}
                        onChange={(e) => setQuarantineIdInput(e.target.value)}
                        placeholder="q_..."
                        className="w-full px-2.5 py-2 rounded-lg atlas-input text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="usf-recovery-reason" className="block text-[11px] text-slate-400 mb-1">
                        Audit Justification
                      </label>
                      <input
                        id="usf-recovery-reason"
                        type="text"
                        value={recoveryReason}
                        onChange={(e) => setRecoveryReason(e.target.value)}
                        placeholder="Root-cause verified, restore nominal ops"
                        className="w-full px-2.5 py-2 rounded-lg atlas-input text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="usf-totp-code" className="block text-[11px] text-slate-400 mb-1">
                        Step-Up 6-Digit TOTP Code
                      </label>
                      <input
                        id="usf-totp-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="123456"
                        className="w-full px-2.5 py-2 rounded-lg atlas-input text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      AI agents prohibited · 2nd human operator approval mandatory
                    </span>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="px-3.5 py-2 rounded-lg atlas-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      Propose Recovery
                    </button>
                  </div>
                </form>

                {/* Pending Dual-Control Approvals */}
                <div className="border-t border-cyan-500/12 pt-3 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-300">
                    Recovery Requests Queue ({telemetry.pendingRecoveries.length})
                  </div>
                  {telemetry.pendingRecoveries.length === 0 ? (
                    <div className="text-[11px] text-slate-500">No recovery requests queued.</div>
                  ) : (
                    <div className="divide-y divide-cyan-500/10 max-h-40 overflow-y-auto text-xs font-mono">
                      {telemetry.pendingRecoveries.map((req) => (
                        <div key={req.recoveryRequestId} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-slate-200 font-semibold truncate">
                              {req.recoveryRequestId} → {req.targetState}
                            </div>
                            <div className="text-[11px] text-slate-400 font-sans truncate">
                              By {req.requestedByEmail} ({req.requestedByRole}) · {req.reason}
                            </div>
                          </div>
                          {req.status === 'PENDING_SECOND_APPROVER' ? (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleApproveRecovery(req.recoveryRequestId)}
                              className="px-2.5 py-1 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/60 text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                            >
                              Approve (2nd MFA)
                            </button>
                          ) : (
                            <span className="text-[11px] text-emerald-400 font-semibold shrink-0">
                              {req.status}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Recent Security Incidents & Decision Log */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Incidents (5 cols) */}
              <div className="lg:col-span-5 atlas-recessed-surface rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#050d1e] border-b border-cyan-500/15 flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>Security Incidents ({telemetry.recentIncidents.length})</span>
                </div>
                {telemetry.recentIncidents.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    No security incidents recorded.
                  </div>
                ) : (
                  <div className="divide-y divide-cyan-500/10 max-h-64 overflow-y-auto text-xs font-mono">
                    {telemetry.recentIncidents.map((inc) => (
                      <div key={inc.incidentId} className="px-4 py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-100 font-semibold">
                            {inc.incidentId} · {inc.category}
                          </span>
                          <span className={`font-bold ${getSeverityTextClass(inc.severity)}`}>
                            {inc.severity} · {inc.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-sans">{inc.summary}</div>
                        <div className="text-[10px] text-slate-500">
                          Actor: {inc.actorIdentity} · Target: {inc.targetResource}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Enforcement Decision Log (7 cols) */}
              <div className="lg:col-span-7 atlas-recessed-surface rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#050d1e] border-b border-cyan-500/15 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    Recent Firewall Decisions ({telemetry.recentDecisions.length})
                  </span>
                  <span className="font-mono text-slate-400">Mandatory Decision Contract</span>
                </div>
                {telemetry.recentDecisions.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    No enforcement denials, quarantines, or escalations logged yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead className="sticky top-0 bg-[#050d1e] border-b border-cyan-500/15 text-slate-400 font-sans">
                        <tr>
                          <th className="py-2 px-3 font-medium">Decision</th>
                          <th className="py-2 px-3 font-medium">Actor</th>
                          <th className="py-2 px-3 font-medium">Operation</th>
                          <th className="py-2 px-3 font-medium">Reason Code</th>
                          <th className="py-2 px-3 font-medium text-right">Risk</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cyan-500/10">
                        {telemetry.recentDecisions.map((dec) => (
                          <tr key={dec.requestId} className="hover:bg-white/[0.02]">
                            <td className="py-2 px-3 font-bold">
                              <span
                                className={
                                  dec.securityDecision === 'ALLOW'
                                    ? 'text-emerald-400'
                                    : dec.securityDecision === 'QUARANTINE'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                                }
                              >
                                {dec.securityDecision} ({dec.httpStatus})
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-200 truncate max-w-[140px]">
                              {dec.actorIdentity}
                            </td>
                            <td className="py-2 px-3 text-slate-300 truncate max-w-[150px]">
                              {dec.requestedOperation}
                            </td>
                            <td className="py-2 px-3 text-cyan-300 truncate max-w-[180px]">
                              {dec.reasonCode}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-400">{dec.riskScore}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
