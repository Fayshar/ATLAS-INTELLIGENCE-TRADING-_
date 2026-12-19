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
import type {
  PentestRunReport,
  PentestStatusSummary,
} from '../security/firewall/monitoring/AtlasPenetrationTester';
import type {
  AdinDecoyKind,
  AdinForensicReport,
  AdinOverviewSnapshot,
  AdinProtectedAssetKind,
} from '../security/firewall/deception/AdinDeceptionNetwork';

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
  penetrationTestingSummary?: PentestStatusSummary;
  adinSummary?: AdinOverviewSnapshot;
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
    return 'bg-blue-950/70 border-blue-500/40 text-blue-300';
  }
  return 'bg-rose-950/70 border-rose-500/40 text-rose-300';
}

function getSeverityTextClass(severity: string): string {
  switch (severity) {
    case 'CRITICAL':
    case 'HIGH':
      return 'text-rose-400';
    case 'MEDIUM':
      return 'text-blue-300';
    default:
      return 'text-blue-700 dark:text-blue-300';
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
  const [pentestBusy, setPentestBusy] = useState(false);

  const [adinBusy, setAdinBusy] = useState(false);
  const [newDecoyName, setNewDecoyName] = useState('');
  const [newDecoySlug, setNewDecoySlug] = useState('');
  const [newDecoyKind, setNewDecoyKind] = useState<AdinDecoyKind>('API_ENDPOINT');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetKind, setNewAssetKind] = useState<AdinProtectedAssetKind>('APPLICATION');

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

  const handleRunPentest = async (mode: 'RUN' | 'REMEDIATE') => {
    setPentestBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const endpoint =
        mode === 'REMEDIATE'
          ? '/api/security/firewall/pentest/remediate'
          : '/api/security/firewall/pentest/run';
      const res = await authorizedFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        report?: PentestRunReport;
        statusSummary?: PentestStatusSummary;
      }>(res);
      if (!res.ok || !data.success || !data.report) {
        setErrorMsg(
          data.reason || data.error || `Security audit request failed (HTTP ${res.status}).`
        );
        return;
      }
      setFeedbackMsg(
        `ATLAS Penetration Test ${data.report.runId}: ${data.report.defendedCount}/${data.report.totalChecks} defenses verified (score ${data.report.securityPostureScore}/100, status ${data.report.overallStatus}).`
      );
      setTelemetry((prev) =>
        prev
          ? {
              ...prev,
              penetrationTestingSummary: data.statusSummary ?? {
                enabled: true,
                mode: 'NON_DESTRUCTIVE_SANDBOXED',
                latestRun: data.report!,
                recentRuns: prev.penetrationTestingSummary?.recentRuns ?? [],
                totalRunsCompleted: (prev.penetrationTestingSummary?.totalRunsCompleted ?? 0) + 1,
              },
            }
          : prev
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Security audit request failed.');
    } finally {
      setPentestBusy(false);
    }
  };

  const applyAdinSummary = (summary?: AdinOverviewSnapshot) => {
    if (!summary) return;
    setTelemetry((prev) => (prev ? { ...prev, adinSummary: summary } : prev));
  };

  const handleAdinDrill = async () => {
    setAdinBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/adin/simulate-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        event?: { eventId: string; decoyName: string; severity: string };
        adinSummary?: AdinOverviewSnapshot;
      }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.reason || data.error || `Decoy drill failed (HTTP ${res.status}).`);
        return;
      }
      applyAdinSummary(data.adinSummary);
      setFeedbackMsg(
        `ADIN decoy drill logged (${data.event?.eventId ?? 'ok'}): ${data.event?.decoyName ?? 'trap'} responded safely with synthetic bait (severity ${data.event?.severity ?? 'LOW'}).`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Decoy drill request failed.');
    } finally {
      setAdinBusy(false);
    }
  };

  const handleAdinGenerateReport = async () => {
    setAdinBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/adin/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        report?: AdinForensicReport;
        adinSummary?: AdinOverviewSnapshot;
      }>(res);
      if (!res.ok || !data.success || !data.report) {
        setErrorMsg(data.reason || data.error || `Forensic report generation failed (HTTP ${res.status}).`);
        return;
      }
      applyAdinSummary(data.adinSummary);
      setFeedbackMsg(
        `ADIN forensic report ${data.report.reportId} generated (${data.report.totalCorrelatedEvents} correlated event(s), peak ${data.report.highestSeverity}).`
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Forensic report request failed.');
    } finally {
      setAdinBusy(false);
    }
  };

  const handleAdinDeployDecoy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDecoyName.trim() || !newDecoySlug.trim()) return;
    setAdinBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/adin/decoys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newDecoyName.trim(),
          routeSlug: newDecoySlug.trim(),
          kind: newDecoyKind,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        decoy?: { decoyId: string; routePath: string };
        adinSummary?: AdinOverviewSnapshot;
      }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.reason || data.error || `Failed to deploy decoy (HTTP ${res.status}).`);
        return;
      }
      applyAdinSummary(data.adinSummary);
      setNewDecoyName('');
      setNewDecoySlug('');
      setFeedbackMsg(`Decoy ${data.decoy?.decoyId ?? ''} deployed at ${data.decoy?.routePath ?? ''}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to deploy decoy.');
    } finally {
      setAdinBusy(false);
    }
  };

  const handleAdinRegisterAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAssetName.trim()) return;
    setAdinBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/adin/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newAssetName.trim(),
          kind: newAssetKind,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        asset?: { assetId: string; name: string };
        adinSummary?: AdinOverviewSnapshot;
      }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.reason || data.error || `Failed to register asset (HTTP ${res.status}).`);
        return;
      }
      applyAdinSummary(data.adinSummary);
      setNewAssetName('');
      setFeedbackMsg(`Protected asset ${data.asset?.assetId ?? ''} (${data.asset?.name ?? ''}) added to ADIN shield.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register asset.');
    } finally {
      setAdinBusy(false);
    }
  };

  const handleAdinUnblockIp = async (ipAddress: string) => {
    setAdinBusy(true);
    setFeedbackMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/security/firewall/adin/unblock-ip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ipAddress }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        error?: string;
        adinSummary?: AdinOverviewSnapshot;
      }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.reason || data.error || `Failed to release IP ${ipAddress}.`);
        return;
      }
      applyAdinSummary(data.adinSummary);
      setFeedbackMsg(`Manually released firewall block for ${ipAddress}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to release IP block.');
    } finally {
      setAdinBusy(false);
    }
  };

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
      <div className="atlas-glass-panel-glow rounded-xl overflow-hidden">
        <div className="p-5 sm:p-6 flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
              <h2 className="atlas-display-title text-[15px] sm:text-base text-slate-900 dark:text-slate-50">
                Unified Security Firewall (USF) · Cyber Security Control Center
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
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
              <ShieldAlert className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>Verify Policy Integrity</span>
            </button>
            <button
              type="button"
              disabled={!user || loading}
              onClick={() => void loadTelemetry()}
              className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Security</span>
            </button>
          </div>
        </div>

        {/* Authoritative Telemetry Contract Strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 border-t border-slate-200 dark:border-slate-700/60 text-xs font-mono tabular-nums">
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 block font-sans">Authority &amp; Source</span>
            <span className="text-blue-800 dark:text-blue-300 font-semibold">Independent USF Engine</span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 block font-sans">Policy Bundle</span>
            <span className={telemetry?.policyIntegrityValid === false ? 'text-rose-400 font-bold' : 'text-emerald-400 font-semibold'}>
              {telemetry
                ? `v${telemetry.policyVersion} · ${telemetry.policyIntegrityValid ? 'Intact' : 'Tamper Alert'}`
                : 'Awaiting Auth'}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 block font-sans">Live Execution Lock</span>
            <span className="text-emerald-400 font-semibold">
              {telemetry ? (telemetry.liveTradingHardLock ? 'HARD-LOCKED (Paper)' : 'Unlocked') : 'HARD-LOCKED'}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 block font-sans">Encryption Ring</span>
            <span className="text-slate-200 font-semibold">
              {telemetry
                ? `${telemetry.encryptionStatus.algorithm} (${telemetry.encryptionStatus.activeKeyId})`
                : 'AES-256-GCM'}
            </span>
          </div>
          <div className="px-4 py-3">
            <span className="text-[11px] text-slate-500 block font-sans">Last Snapshot</span>
            <span className="text-slate-200 font-semibold">
              {telemetry ? new Date(telemetry.timestamp).toLocaleTimeString() : '—'}
            </span>
          </div>
        </div>

        {feedbackMsg && (
          <div className="px-5 py-3 border-t border-blue-500/25 bg-blue-500/[0.06] text-xs font-mono text-blue-900 dark:text-blue-200">
            {feedbackMsg}
          </div>
        )}

        {errorMsg && (
          <div className="px-5 py-3 border-t border-rose-500/30 bg-rose-500/[0.06] text-xs font-mono text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!user && (
          <div className="px-5 py-10 text-center space-y-3 border-t border-slate-200 dark:border-slate-700/60">
            <Lock className="w-7 h-7 text-blue-700 dark:text-blue-400 mx-auto" />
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
        )}

        {user && loading && !telemetry && (
          <div className="px-5 py-8 text-center text-xs font-mono text-slate-400 border-t border-slate-200 dark:border-slate-700/60">
            Loading live Unified Security Firewall telemetry...
          </div>
        )}
      </div>

      {user && telemetry && (
        <>
          {/* Primary Metrics Ribbon */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">Threats Detected</span>
              <span className={`text-base font-bold ${telemetry.metrics.threatsDetected > 0 ? 'text-blue-300' : 'text-emerald-400'}`}>
                {telemetry.metrics.threatsDetected}
              </span>
            </div>
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">Contained</span>
              <span className="text-base font-bold text-blue-800 dark:text-blue-300">
                {telemetry.metrics.threatsContained}
              </span>
            </div>
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">Denied / Escalated</span>
              <span className="text-base font-bold text-slate-100">
                {telemetry.metrics.deniedRequests} / {telemetry.metrics.escalatedRequests}
              </span>
            </div>
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">WAF / DDoS Blocks</span>
              <span className="text-base font-bold text-rose-300">
                {telemetry.metrics.wafBlockedCount} / {telemetry.metrics.ddosBlockedCount}
              </span>
            </div>
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">Active Quarantines</span>
              <span className={`text-base font-bold ${telemetry.metrics.activeQuarantinesCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {telemetry.metrics.activeQuarantinesCount}
              </span>
            </div>
            <div className="p-3.5">
              <span className="text-[11px] text-slate-500 block font-sans">MTTD / MTTC / MTTR</span>
              <span className="text-sm font-bold text-slate-200">
                {telemetry.metrics.mttdMs} / {telemetry.metrics.mttcMs} / {telemetry.metrics.mttrMs}ms
              </span>
            </div>
            <div className="p-3.5">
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Active Quarantines + Threat Categories (6 cols) */}
            <div className="lg:col-span-6 space-y-6">
              <div className="atlas-glass-panel rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-100">
                    Active Containment Quarantines ({telemetry.activeQuarantines.length})
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    Open Incidents: {telemetry.metrics.openIncidentsCount}
                  </span>
                </div>
                {telemetry.activeQuarantines.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No active actor, session, IP, agent, or component quarantines.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-56 overflow-y-auto text-xs font-mono">
                    {telemetry.activeQuarantines.map((q) => (
                      <div key={q.quarantineId} className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-500/[0.04]">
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
                          className="px-2.5 py-1 rounded-md atlas-glass-subnode text-[11px] text-blue-800 dark:text-blue-300 whitespace-nowrap shrink-0"
                        >
                          Select for Release
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Threat Category Breakdown */}
              <div className="atlas-glass-panel rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-100">Triggered Threat Categories</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    Total Evaluations: {telemetry.metrics.totalEvaluations.toLocaleString()}
                  </span>
                </div>
                {activeCategoryEntries.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    Zero threat category triggers recorded since firewall startup.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                    {activeCategoryEntries.map(([category, count]) => (
                      <div key={category} className="px-4 py-2.5 flex items-center justify-between hover:bg-slate-500/[0.04]">
                        <span className="text-slate-300">{category}</span>
                        <span className="text-blue-300 font-bold tabular-nums">{count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Dual-Control Human Recovery & Containment Release (6 cols) */}
            <div className="lg:col-span-6 atlas-glass-panel rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/60 pb-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-blue-400 shrink-0" />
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
              <div className="border-t border-slate-200 dark:border-slate-700/60 pt-3 space-y-2">
                <div className="text-[11px] font-semibold text-slate-300">
                  Recovery Requests Queue ({telemetry.pendingRecoveries.length})
                </div>
                {telemetry.pendingRecoveries.length === 0 ? (
                  <div className="text-[11px] text-slate-500">No recovery requests queued.</div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-40 overflow-y-auto text-xs font-mono">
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Incidents (5 cols) */}
            <div className="lg:col-span-5 atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                <span>Security Incidents ({telemetry.recentIncidents.length})</span>
              </div>
              {telemetry.recentIncidents.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No security incidents recorded.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-64 overflow-y-auto text-xs font-mono">
                  {telemetry.recentIncidents.map((inc) => (
                    <div key={inc.incidentId} className="px-4 py-2.5 space-y-1 hover:bg-slate-500/[0.04]">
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
            <div className="lg:col-span-7 atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-100">
                  Recent Firewall Decisions ({telemetry.recentDecisions.length})
                </span>
                <span className="font-mono text-slate-400">Mandatory Decision Contract</span>
              </div>
              {telemetry.recentDecisions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No enforcement denials, quarantines, or escalations logged yet.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="border-b border-slate-200 dark:border-slate-700/60 text-slate-400 font-sans bg-slate-500/[0.04]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Decision</th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Actor</th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Operation</th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">Reason Code</th>
                        <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {telemetry.recentDecisions.map((dec) => (
                        <tr key={dec.requestId} className="hover:bg-blue-500/[0.05]">
                          <td className="py-2.5 px-3 font-bold">
                            <span
                              className={
                                dec.securityDecision === 'ALLOW'
                                  ? 'text-emerald-400'
                                  : dec.securityDecision === 'QUARANTINE'
                                  ? 'text-rose-400'
                                  : 'text-blue-300'
                              }
                            >
                              {dec.securityDecision} ({dec.httpStatus})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-200 truncate max-w-[140px]">
                            {dec.actorIdentity}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 truncate max-w-[150px]">
                            {dec.requestedOperation}
                          </td>
                          <td className="py-2.5 px-3 text-blue-800 dark:text-blue-300 truncate max-w-[180px]">
                            {dec.reasonCode}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-400">{dec.riskScore}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* ATLAS Penetration Testing — Internal Continuous Security Verifier */}
          {(() => {
            const ptSummary = telemetry.penetrationTestingSummary;
            const latestPt = ptSummary?.latestRun ?? null;
            return (
              <div className="atlas-glass-panel rounded-xl overflow-hidden mt-6">
                <div className="px-5 py-4 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 atlas-section-title text-slate-900 dark:text-slate-50">
                      <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>ATLAS Penetration Testing (Internal Security Verifier)</span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Non-destructive sandboxed checks across Perimeter, API Gateway, AI Safety, Trading Governance, Data Protection &amp; Policy Integrity
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={pentestBusy}
                      onClick={() => void handleRunPentest('RUN')}
                      className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-blue-500/40 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25 disabled:opacity-50"
                    >
                      {pentestBusy ? 'Testing...' : 'Run Security Test'}
                    </button>
                    <button
                      type="button"
                      disabled={pentestBusy}
                      onClick={() => void handleRunPentest('REMEDIATE')}
                      className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      Verify &amp; Re-Check Defenses
                    </button>
                  </div>
                </div>

                {!latestPt ? (
                  <div className="p-6 text-center text-xs font-mono text-slate-400">
                    No internal security test run completed in this session yet. Run a test to verify all 12 firewall safeguards without affecting live traffic or incident logs.
                  </div>
                ) : (
                  <div className="p-4 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                      <div className="p-2.5 rounded-lg border border-slate-700/70 bg-slate-950/60">
                        <div className="text-[10px] text-slate-400">Posture Score</div>
                        <div
                          className={`text-base font-bold ${
                            latestPt.overallStatus === 'HARDENED'
                              ? 'text-emerald-400'
                              : latestPt.overallStatus === 'ATTENTION_REQUIRED'
                              ? 'text-blue-300'
                              : 'text-rose-400'
                          }`}
                        >
                          {latestPt.securityPostureScore}/100
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-700/70 bg-slate-950/60">
                        <div className="text-[10px] text-slate-400">Defenses Verified</div>
                        <div className="text-base font-bold text-emerald-300">
                          {latestPt.defendedCount}/{latestPt.totalChecks}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-700/70 bg-slate-950/60">
                        <div className="text-[10px] text-slate-400">Weaknesses Found</div>
                        <div
                          className={`text-base font-bold ${
                            latestPt.weaknessesCount === 0 ? 'text-emerald-300' : 'text-rose-400'
                          }`}
                        >
                          {latestPt.weaknessesCount}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-700/70 bg-slate-950/60">
                        <div className="text-[10px] text-slate-400">Overall Status</div>
                        <div className="text-xs font-bold text-slate-100 mt-1">
                          {latestPt.overallStatus}
                        </div>
                      </div>
                    </div>

                    {latestPt.remediationActionsApplied.length > 0 && (
                      <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 text-[11px] font-mono text-emerald-200 space-y-0.5">
                        {latestPt.remediationActionsApplied.map((action, idx) => (
                          <div key={idx}>• {action}</div>
                        ))}
                      </div>
                    )}

                    <div className="overflow-x-auto max-h-80 overflow-y-auto">
                      <table className="w-full text-left text-xs font-mono">
                        <thead className="border-b border-slate-700/70 text-slate-400 font-sans bg-slate-900/60">
                          <tr>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">Check</th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">Layer</th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">Result</th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">Verified Behavior</th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">Hardening Guidance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {latestPt.checks.map((chk) => (
                            <tr key={chk.id} className="hover:bg-slate-800/30">
                              <td className="py-2.5 px-3 text-slate-100 font-semibold whitespace-nowrap">
                                {chk.name}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                                {chk.layer}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={
                                    chk.status === 'DEFENDED'
                                      ? 'text-emerald-400 font-bold'
                                      : 'text-rose-400 font-bold'
                                  }
                                >
                                  {chk.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-300 font-sans text-[11px]">
                                {chk.defenseVerified}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400 font-sans text-[11px]">
                                {chk.recommendedFix}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 pt-1">
                      <span>
                        Run {latestPt.runId} · Evidence SHA-256: {latestPt.evidenceDigestSha256.slice(0, 16)}… · Total runs: {ptSummary?.totalRunsCompleted ?? 1}
                      </span>
                      <span className="text-emerald-400">
                        Live hard-lock intact: {latestPt.liveTradingHardLockIntact ? 'YES' : 'NO'} · Policy valid: {latestPt.policyIntegrityValid ? 'YES' : 'NO'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ATLAS Deception Intelligence Network (ADIN) */}
          {(() => {
            const adin = telemetry.adinSummary;
            if (!adin) return null;
            const latestReport = adin.recentReports[0] ?? null;
            return (
              <div className="atlas-glass-panel rounded-xl overflow-hidden mt-6">
                <div className="px-5 py-4 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 atlas-section-title text-slate-900 dark:text-slate-50">
                      <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>ATLAS Deception Intelligence Network (ADIN)</span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Independent honeypot &amp; threat-intelligence subsystem protecting ATLAS and registered apps, servers, databases, networks, and cloud assets
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={adinBusy}
                      onClick={() => void handleAdinDrill()}
                      className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-blue-500/40 bg-blue-500/15 text-blue-800 dark:text-blue-200 hover:bg-blue-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      {adinBusy ? 'Working...' : 'Run Decoy Drill'}
                    </button>
                    <button
                      type="button"
                      disabled={adinBusy}
                      onClick={() => void handleAdinGenerateReport()}
                      className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      Generate Forensic Report
                    </button>
                  </div>
                </div>

                {/* Hard Governance Boundary Notice */}
                <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-700/60 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  <span>Financial Authority: NONE</span>
                  <span>Cannot Override Risk Guardian: ENFORCED</span>
                  <span>Live Trading Hard-Lock: PRESERVED</span>
                  <span>Decoys: SYNTHETIC ONLY</span>
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Active Decoys</div>
                      <div className="text-base font-bold text-blue-700 dark:text-blue-400 mt-0.5">{adin.metrics.activeDecoysCount}</div>
                    </div>
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Protected Assets</div>
                      <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">{adin.metrics.protectedAssetsCount}</div>
                    </div>
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Interactions</div>
                      <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">{adin.metrics.totalInteractionsDetected}</div>
                    </div>
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Tracked / Blocked</div>
                      <div className="text-base font-bold text-rose-700 dark:text-rose-400 mt-0.5">
                        {adin.metrics.trackedAttackersCount} / {adin.metrics.blockedAttackersCount}
                      </div>
                    </div>
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Learned Signatures</div>
                      <div className="text-base font-bold text-blue-700 dark:text-blue-300 mt-0.5">{adin.metrics.adaptiveSignaturesCount}</div>
                    </div>
                    <div className="min-w-0 p-3 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-950/60">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Forensic Reports</div>
                      <div className="text-base font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">{adin.metrics.forensicReportsCount}</div>
                    </div>
                  </div>

                  {/* Decoys & Protected Assets Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Active Decoys */}
                    <div className="lg:col-span-7 rounded-lg border border-slate-700/60 bg-slate-950/40 overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-700/60 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">Active Synthetic Decoys</span>
                        <span className="text-[10px] font-mono text-slate-400">Zero real secrets or data</span>
                      </div>
                      <div className="overflow-x-auto max-h-56 overflow-y-auto">
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead className="border-b border-slate-800 text-slate-400 font-sans bg-slate-900/50">
                            <tr>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Trap</th>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Type</th>
                              <th className="py-2.5 px-3 font-medium whitespace-nowrap">Route</th>
                              <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Hits</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {adin.decoys.map((d) => (
                              <tr key={d.decoyId} className="hover:bg-slate-800/30">
                                <td className="py-2.5 px-3 text-slate-100 font-sans font-medium">{d.name}</td>
                                <td className="py-2.5 px-3 text-blue-300 text-[11px] whitespace-nowrap">{d.kind}</td>
                                <td className="py-2.5 px-3 text-slate-400 text-[11px] truncate max-w-[190px]">{d.routePath}</td>
                                <td className="py-2.5 px-3 text-right text-slate-200 font-bold">{d.hitCount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <form onSubmit={handleAdinDeployDecoy} className="p-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                        <input
                          type="text"
                          value={newDecoyName}
                          onChange={(e) => setNewDecoyName(e.target.value)}
                          placeholder="Decoy name"
                          className="sm:col-span-4 px-2.5 py-1.5 rounded-lg atlas-input text-xs"
                        />
                        <input
                          type="text"
                          value={newDecoySlug}
                          onChange={(e) => setNewDecoySlug(e.target.value)}
                          placeholder="route-slug"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg atlas-input text-xs font-mono"
                        />
                        <select
                          value={newDecoyKind}
                          onChange={(e) => setNewDecoyKind(e.target.value as AdinDecoyKind)}
                          className="sm:col-span-3 px-2 py-1.5 rounded-lg atlas-input text-xs font-mono"
                        >
                          <option value="API_ENDPOINT">API_ENDPOINT</option>
                          <option value="ADMIN_INTERFACE">ADMIN_INTERFACE</option>
                          <option value="DATABASE_TRAP">DATABASE_TRAP</option>
                          <option value="CANARY_CREDENTIAL">CANARY_CREDENTIAL</option>
                          <option value="DECOY_SERVER">DECOY_SERVER</option>
                        </select>
                        <button
                          type="submit"
                          disabled={adinBusy || !newDecoyName.trim() || !newDecoySlug.trim()}
                          className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25 font-mono text-[11px] font-semibold disabled:opacity-50"
                        >
                          Deploy
                        </button>
                      </form>
                    </div>

                    {/* Protected Assets */}
                    <div className="lg:col-span-5 rounded-lg border border-slate-700/60 bg-slate-950/40 overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-700/60 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">Universal Protected Assets</span>
                        <span className="text-[10px] font-mono text-emerald-300">{adin.protectedAssets.length} shielded</span>
                      </div>
                      <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto text-xs">
                        {adin.protectedAssets.map((a) => (
                          <div key={a.assetId} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-slate-100 font-medium truncate">{a.name}</div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {a.kind} · {a.environment} · {a.assignedDecoyIds.length} trap(s)
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-emerald-400 shrink-0">SHIELDED</span>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={handleAdinRegisterAsset} className="p-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                        <input
                          type="text"
                          value={newAssetName}
                          onChange={(e) => setNewAssetName(e.target.value)}
                          placeholder="Register app, server, DB, or cloud asset"
                          className="sm:col-span-6 px-2.5 py-1.5 rounded-lg atlas-input text-xs"
                        />
                        <select
                          value={newAssetKind}
                          onChange={(e) => setNewAssetKind(e.target.value as AdinProtectedAssetKind)}
                          className="sm:col-span-4 px-2 py-1.5 rounded-lg atlas-input text-xs font-mono"
                        >
                          <option value="APPLICATION">APPLICATION</option>
                          <option value="SERVER">SERVER</option>
                          <option value="DATABASE">DATABASE</option>
                          <option value="NETWORK">NETWORK</option>
                          <option value="CLOUD_INFRASTRUCTURE">CLOUD_INFRASTRUCTURE</option>
                        </select>
                        <button
                          type="submit"
                          disabled={adinBusy || !newAssetName.trim()}
                          className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 font-mono text-[11px] font-semibold disabled:opacity-50"
                        >
                          Add
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Attacker Intelligence & Adaptive Signatures */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <div className="lg:col-span-7 rounded-lg border border-slate-700/60 bg-slate-950/40 overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-700/60 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">Attacker Intelligence &amp; Containment</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {adin.attackerProfiles.length} tracked source(s)
                        </span>
                      </div>
                      {adin.attackerProfiles.length === 0 ? (
                        <div className="p-5 text-center text-xs font-mono text-slate-400">
                          No decoy hits recorded yet. All synthetic traps are armed.
                        </div>
                      ) : (
                        <div className="overflow-x-auto max-h-56 overflow-y-auto">
                          <table className="w-full text-left text-xs font-mono tabular-nums">
                            <thead className="border-b border-slate-800 text-slate-400 font-sans bg-slate-900/50">
                              <tr>
                                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Source IP</th>
                                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Peak</th>
                                <th className="py-2.5 px-3 font-medium whitespace-nowrap">Techniques</th>
                                <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Status / Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                              {adin.attackerProfiles.map((p) => (
                                <tr key={p.sourceIp} className="hover:bg-slate-800/30">
                                  <td className="py-2.5 px-3 text-slate-100 whitespace-nowrap">{p.sourceIp}</td>
                                  <td className={`py-2.5 px-3 font-bold whitespace-nowrap ${getSeverityTextClass(p.highestSeverity)}`}>
                                    {p.highestSeverity} ({p.hitCount})
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-300 font-sans text-[11px] truncate max-w-[200px]">
                                    {p.observedTechniques.join(', ')}
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {p.blockedByFirewall ? (
                                      <button
                                        type="button"
                                        disabled={adinBusy}
                                        onClick={() => void handleAdinUnblockIp(p.sourceIp)}
                                        className="px-2 py-1 rounded border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-[10px] font-semibold disabled:opacity-50"
                                      >
                                        Blocked · Release IP
                                      </button>
                                    ) : (
                                      <span className="text-[10px] text-blue-300">Observed</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-5 rounded-lg border border-slate-700/60 bg-slate-950/40 overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-700/60 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">Adaptive Threat Signatures</span>
                        <span className="text-[10px] font-mono text-blue-300">
                          {adin.adaptiveSignatures.length} learned
                        </span>
                      </div>
                      {adin.adaptiveSignatures.length === 0 ? (
                        <div className="p-5 text-center text-xs font-mono text-slate-400">
                          Signatures populate automatically as decoy events are validated.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto text-xs font-mono">
                          {adin.adaptiveSignatures.map((sig) => (
                            <div key={sig.signatureId} className="px-3 py-2 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-blue-200 truncate">{sig.technique}</span>
                                <span className="text-emerald-400 tabular-nums shrink-0">
                                  {Math.round(sig.confidenceScore * 100)}%
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {sig.signatureId} · hits: {sig.hitCount}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Latest Forensic Report Digest */}
                  {latestReport && (
                    <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-950/20 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                        <span className="text-emerald-300 font-semibold">
                          Latest Forensic Report: {latestReport.reportId}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Peak: {latestReport.highestSeverity} · Events: {latestReport.totalCorrelatedEvents} · SHA-256: {latestReport.reportDigestSha256.slice(0, 16)}…
                        </span>
                      </div>
                      <p className="text-slate-300 text-[11px]">{latestReport.summary}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
};
