import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCheck2,
  Gauge,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from '../domain/masGovernance';
import type {
  AdrPromotionRecord,
  EatLoadBenchmarkReport,
  EncryptedBackupDrillReport,
  KmsPenetrationDrillReport,
  L0ReadinessChecklist,
  L1ReadinessChecklist,
  OperationalRunbookDescriptor,
  ReleaseGateResult,
  RunbookId,
  UgandaComplianceState,
  VerifiedRunbookRecord,
} from '../domain/phase3Readiness';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';

interface KeyRingItem {
  keyId: string;
  scope: 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';
  status: 'ACTIVE' | 'RETIRED' | 'REVOKED';
  registeredAtIso: string;
}

interface Phase3OverviewPayload {
  releaseGates: ReleaseGateResult[];
  gatesAThroughEPassed: boolean;
  allSixGatesPassed: boolean;
  quantEvidence: {
    bestDsr: number;
    bestEce: number;
    costRatio: number;
    cscvPbo: number;
    maxPsi: number;
    shadowBarsCount: number;
    canaryTradesCount: number;
    smsOperationalHealth: string;
  };
  compliance: UgandaComplianceState;
  complianceStatus: {
    legalChecklistComplete: boolean;
    uraSignoffComplete: boolean;
    fullyCompliant: boolean;
    missingItems: string[];
  };
  runbookCatalog: OperationalRunbookDescriptor[];
  verifiedRunbooks: Partial<Record<RunbookId, VerifiedRunbookRecord>>;
  latestKmsDrill: KmsPenetrationDrillReport | null;
  latestBackupDrill: EncryptedBackupDrillReport | null;
  latestLoadBenchmark: EatLoadBenchmarkReport | null;
  adrPromotionRecords: AdrPromotionRecord[];
  keyRingSummary: KeyRingItem[];
  venueProgression: {
    stage1PaperActive: boolean;
    ibkrPrimaryRailVerified: boolean;
    binanceMakerOnlyEnforced: boolean;
  };
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
  serverTimeUtcIso: string;
  serverTimeEatIso: string;
}

interface LiveUnlockPreflightStepResult {
  stepId: string;
  label: string;
  passed: boolean;
  detail: string;
}

interface LiveUnlockPreflightReport {
  ranAtUtcIso: string;
  ranAtEatIso: string;
  verifiedBy: string;
  steps: LiveUnlockPreflightStepResult[];
  automatedChecksPassedCount: number;
  automatedChecksTotalCount: number;
  verifiedRunbooksCount: number;
  totalRunbooksCount: number;
  gatesAThroughEPassed: boolean;
  allSixGatesPassed: boolean;
  liveTradingUnlocked: boolean;
  remainingHumanPrerequisites: string[];
}

interface V1Envelope<T> {
  data?: T;
  overview?: Phase3OverviewPayload;
  reason?: string;
  error?:
    | {
        code?: string;
        message?: string;
        details?: {
          overview?: Phase3OverviewPayload;
          adr?: AdrPromotionRecord;
          reason?: string;
          blockers?: string[];
        };
      }
    | string
    | null;
  blockers?: string[];
  adr?: AdrPromotionRecord;
}

function unwrapOverview(raw: V1Envelope<{ overview?: Phase3OverviewPayload }>): Phase3OverviewPayload | null {
  if (raw?.data?.overview) return raw.data.overview;
  if (raw?.overview) return raw.overview;
  if (raw?.error && typeof raw.error === 'object' && raw.error.details?.overview) {
    return raw.error.details.overview;
  }
  return null;
}

function extractErrorMessage(raw: V1Envelope<unknown>, fallback: string): string {
  if (typeof raw?.reason === 'string' && raw.reason.trim()) return raw.reason;
  if (raw?.error && typeof raw.error === 'object') {
    if (typeof raw.error.details?.reason === 'string' && raw.error.details.reason.trim()) {
      return raw.error.details.reason;
    }
    if (typeof raw.error.message === 'string' && raw.error.message.trim()) {
      return raw.error.message;
    }
  }
  if (typeof raw?.error === 'string' && raw.error.trim()) return raw.error;
  return fallback;
}

export const Phase3ReadinessPanel: React.FC<{ refreshSignal?: number }> = ({
  refreshSignal = 0,
}) => {
  const { user } = useAuth();
  const [overview, setOverview] = useState<Phase3OverviewPayload | null>(null);
  const [l0Checklist, setL0Checklist] = useState<L0ReadinessChecklist | null>(null);
  const [l1Checklist, setL1Checklist] = useState<L1ReadinessChecklist | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [preflightReport, setPreflightReport] = useState<LiveUnlockPreflightReport | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error' | 'ok'; text: string } | null>(null);

  // Compliance & URA signoff form state
  const [complianceDraft, setComplianceDraft] = useState<UgandaComplianceState | null>(null);
  const [ibkrVerifiedDraft, setIbkrVerifiedDraft] = useState(false);
  const [binanceMakerDraft, setBinanceMakerDraft] = useState(true);
  const [accountantName, setAccountantName] = useState('');
  const [licenseRef, setLicenseRef] = useState('');
  const [usdUgxRate, setUsdUgxRate] = useState('3720');
  const [complianceTotp, setComplianceTotp] = useState('');

  // Promotion form state
  const [targetLevel, setTargetLevel] = useState<AutonomyLevel>('L1_ASSISTED_COPILOT');
  const [requesterEmailDraft, setRequesterEmailDraft] = useState('');
  const [promoteTotp, setPromoteTotp] = useState('');
  const [allowSoloPaper, setAllowSoloPaper] = useState(false);

  const syncDraftsFromOverview = (next: Phase3OverviewPayload) => {
    setOverview(next);
    setComplianceDraft(next.compliance);
    setIbkrVerifiedDraft(next.venueProgression.ibkrPrimaryRailVerified);
    setBinanceMakerDraft(next.venueProgression.binanceMakerOnlyEnforced);
    if (next.compliance.uraAccountantSignoff.accountantName) {
      setAccountantName(next.compliance.uraAccountantSignoff.accountantName);
    }
    if (next.compliance.uraAccountantSignoff.licenseRef) {
      setLicenseRef(next.compliance.uraAccountantSignoff.licenseRef);
    }
  };

  const fetchOverview = useCallback(async () => {
    if (!user) {
      setOverview(null);
      setL0Checklist(null);
      setL1Checklist(null);
      return;
    }
    setLoading(true);
    try {
      const [res, l0Res, l1Res] = await Promise.all([
        authorizedFetch('/api/v1/production/phase3/overview'),
        authorizedFetch('/api/v1/cloud/autonomy/l0-checklist'),
        authorizedFetch('/api/v1/cloud/autonomy/l1-checklist'),
      ]);
      const parsed = await safeParseJson<V1Envelope<{ overview?: Phase3OverviewPayload }>>(res);
      const l0Parsed = await safeParseJson<V1Envelope<{ checklist?: L0ReadinessChecklist }>>(l0Res);
      const l1Parsed = await safeParseJson<V1Envelope<{ checklist?: L1ReadinessChecklist }>>(l1Res);
      const ov = unwrapOverview(parsed);
      if (l0Parsed?.data?.checklist) {
        setL0Checklist(l0Parsed.data.checklist);
      }
      if (l1Parsed?.data?.checklist) {
        setL1Checklist(l1Parsed.data.checklist);
      }
      if (res.ok && ov) {
        syncDraftsFromOverview(ov);
      } else if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, 'Unable to load Phase 3 readiness overview.'),
        });
      }
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Phase 3 overview request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview, refreshSignal]);

  const runDrill = async (
    actionKey: string,
    endpoint: string,
    successMessage: string,
    body?: Record<string, unknown>
  ) => {
    setBusyAction(actionKey);
    setFeedback(null);
    try {
      const res = await authorizedFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const parsed = await safeParseJson<V1Envelope<{ overview?: Phase3OverviewPayload }>>(res);
      const ov = unwrapOverview(parsed);
      if (ov) syncDraftsFromOverview(ov);
      if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, `${actionKey} failed.`),
        });
        return;
      }
      setFeedback({ tone: 'ok', text: successMessage });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : `${actionKey} failed.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunLiveUnlockPreflight = async () => {
    setBusyAction('preflight');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/v1/production/phase3/preflight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const parsed = await safeParseJson<
        V1Envelope<{
          preflight?: LiveUnlockPreflightReport;
          overview?: Phase3OverviewPayload;
        }>
      >(res);
      const ov = unwrapOverview(parsed);
      if (ov) syncDraftsFromOverview(ov);
      const preflight = parsed?.data?.preflight;
      if (preflight) setPreflightReport(preflight);
      if (!res.ok || !preflight) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, 'Live-Unlock preflight verification failed.'),
        });
        return;
      }
      setFeedback({
        tone: 'ok',
        text: `Live-Unlock Preflight completed (${preflight.automatedChecksPassedCount}/${preflight.automatedChecksTotalCount} suites, ${preflight.verifiedRunbooksCount}/${preflight.totalRunbooksCount} runbooks).`,
      });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Live-Unlock preflight failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCompliance = async (withUraSignoff: boolean) => {
    if (!complianceDraft) return;
    setBusyAction(withUraSignoff ? 'ura-signoff' : 'compliance-save');
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        bouFxCap167Checked: complianceDraft.bouFxCap167Checked,
        fxAmendment2023Aligned: complianceDraft.fxAmendment2023Aligned,
        cma2025BoundaryVerified: complianceDraft.cma2025BoundaryVerified,
        fiaVaspZeroP2pAttested: complianceDraft.fiaVaspZeroP2pAttested,
        proprietaryCapitalOnly: complianceDraft.proprietaryCapitalOnly,
        sanctionedPlatformsExcluded: complianceDraft.sanctionedPlatformsExcluded,
        ibkrPrimaryRailVerified: ibkrVerifiedDraft,
        binanceMakerOnlyEnforced: binanceMakerDraft,
      };
      if (withUraSignoff) {
        payload.uraAccountantSignoff = {
          signedOff: true,
          accountantName: accountantName.trim(),
          licenseRef: licenseRef.trim(),
          usdUgxRate: Number(usdUgxRate) || 3720,
        };
        if (complianceTotp.trim()) {
          payload.totpCode = complianceTotp.trim();
        }
      }

      const res = await authorizedFetch('/api/v1/production/phase3/compliance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseJson<V1Envelope<{ overview?: Phase3OverviewPayload }>>(res);
      const ov = unwrapOverview(parsed);
      if (ov) syncDraftsFromOverview(ov);
      if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, 'Compliance update rejected.'),
        });
        return;
      }
      setComplianceTotp('');
      setFeedback({
        tone: 'ok',
        text: withUraSignoff
          ? 'URA Accountant sign-off digest recorded in durable ledger.'
          : 'Uganda legal & venue progression attestations saved.',
      });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Compliance update failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleEvaluatePromotion = async () => {
    setBusyAction('promote');
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        targetLevel,
        allowSoloOwnerPaperProgression: allowSoloPaper,
      };
      if (requesterEmailDraft.trim()) {
        payload.requesterEmail = requesterEmailDraft.trim();
        payload.requesterUid = `co-proposer:${requesterEmailDraft.trim().toLowerCase()}`;
      }
      if (promoteTotp.trim()) {
        payload.totpCode = promoteTotp.trim();
      }

      const res = await authorizedFetch('/api/v1/production/phase3/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseJson<V1Envelope<{ overview?: Phase3OverviewPayload }>>(res);
      const ov = unwrapOverview(parsed);
      if (ov) syncDraftsFromOverview(ov);

      const adr =
        (parsed?.data as { adr?: AdrPromotionRecord } | undefined)?.adr ??
        parsed?.adr ??
        (parsed?.error && typeof parsed.error === 'object' ? parsed.error.details?.adr : undefined);
      if (!res.ok) {
        const msg = extractErrorMessage(parsed, 'Earned autonomy promotion blocked.');
        setFeedback({
          tone: 'error',
          text: adr ? `${adr.adrId} BLOCKED: ${msg}` : msg,
        });
        return;
      }
      setPromoteTotp('');
      setFeedback({
        tone: 'ok',
        text: adr
          ? `${adr.adrId} APPROVED: Transitioned to ${adr.toLevel}.`
          : `Promoted autonomy level to ${targetLevel}.`,
      });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Autonomy promotion evaluation failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteL0AndProgressL1 = async () => {
    setBusyAction('complete-l0-l1');
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        allowSoloOwnerPaperProgression: true,
      };
      if (requesterEmailDraft.trim()) {
        payload.requesterEmail = requesterEmailDraft.trim();
        payload.requesterUid = `co-proposer:${requesterEmailDraft.trim().toLowerCase()}`;
      }
      if (promoteTotp.trim()) {
        payload.totpCode = promoteTotp.trim();
      }
      const res = await authorizedFetch('/api/v1/cloud/autonomy/progress-l1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseJson<
        V1Envelope<{
          checklist?: L0ReadinessChecklist;
          adr?: AdrPromotionRecord;
        }>
      >(res);
      if (parsed?.data?.checklist) {
        setL0Checklist(parsed.data.checklist);
      }
      if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, 'L0 completion & L1 progression gated.'),
        });
        return;
      }
      setPromoteTotp('');
      await fetchOverview();
      setFeedback({
        tone: 'ok',
        text: parsed?.data?.adr
          ? `${parsed.data.adr.adrId}: Completed L0 prerequisites and transitioned to L1_ASSISTED_COPILOT.`
          : 'Completed L0 prerequisites and transitioned to L1_ASSISTED_COPILOT.',
      });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'L0 -> L1 progression request failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteL1AndProgressL2 = async () => {
    setBusyAction('complete-l1-l2');
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        allowSoloOwnerPaperProgression: true,
      };
      if (requesterEmailDraft.trim()) {
        payload.requesterEmail = requesterEmailDraft.trim();
        payload.requesterUid = `co-proposer:${requesterEmailDraft.trim().toLowerCase()}`;
      }
      if (promoteTotp.trim()) {
        payload.totpCode = promoteTotp.trim();
      }
      const res = await authorizedFetch('/api/v1/cloud/autonomy/progress-l2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeParseJson<
        V1Envelope<{
          checklist?: L1ReadinessChecklist;
          adr?: AdrPromotionRecord;
        }>
      >(res);
      if (parsed?.data?.checklist) {
        setL1Checklist(parsed.data.checklist);
      }
      if (!res.ok) {
        setFeedback({
          tone: 'error',
          text: extractErrorMessage(parsed, 'L1 graduation & L2 progression gated.'),
        });
        return;
      }
      setPromoteTotp('');
      await fetchOverview();
      setFeedback({
        tone: 'ok',
        text: parsed?.data?.adr
          ? `${parsed.data.adr.adrId}: Completed L1 Co-Pilot requirements and transitioned to L2_GUARDED_PAPER_AUTO.`
          : 'Completed L1 Co-Pilot requirements and transitioned to L2_GUARDED_PAPER_AUTO.',
      });
    } catch (err: unknown) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'L1 -> L2 progression request failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (!user) {
    return (
      <div className="p-4 atlas-glass-panel rounded-xl text-xs font-mono text-slate-400">
        Sign in to inspect Phase 3 Release Gates A-F, KMS red-team verification, EAT load benchmarks, and Uganda URA sign-off controls.
      </div>
    );
  }

  return (
    <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-5">
      {/* Header & Action Strip */}
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-100">
              Phase 3 Production Readiness · Release Gates A-F &amp; Earned Autonomy
            </h3>
          </div>
          <p className="text-xs font-mono text-slate-400 mt-1 tabular-nums">
            {overview
              ? `EAT ${overview.serverTimeEatIso.slice(11, 19)} UTC+3 · Autonomy ${overview.currentAutonomyLevel} · Live Trading Env: ${
                  overview.envLiveTradingEnabled ? 'UNLOCKED' : 'LOCKED (SAFE)'
                }`
              : 'Synchronizing Release Gates A-F & KMS state...'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRunLiveUnlockPreflight()}
            className="atlas-btn-primary px-3 py-1.5 text-xs font-mono font-bold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{busyAction === 'preflight' ? 'Running Preflight...' : 'Run Live-Unlock Preflight'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runDrill(
                'kms-drill',
                '/api/v1/production/phase3/kms-drill',
                'KMS Red-Team, ECDSA P-256 scope isolation & offline shard checks completed.'
              )
            }
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-medium rounded-lg text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{busyAction === 'kms-drill' ? 'Running KMS...' : 'Run KMS Red-Team'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runDrill(
                'backup-drill',
                '/api/v1/production/phase3/backup-drill',
                'AES-256-GCM encrypted backup seal, tamper rejection & restore verified.'
              )
            }
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-medium rounded-lg text-emerald-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{busyAction === 'backup-drill' ? 'Drilling DR...' : 'Backup DR Drill'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              void runDrill(
                'load-test',
                '/api/v1/production/phase3/load-test',
                'EAT 15:00-20:00 sustained load benchmark completed.'
              )
            }
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-medium rounded-lg text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>{busyAction === 'load-test' ? 'Benchmarking...' : 'EAT 15:00-20:00 Load Test'}</span>
          </button>

          <button
            type="button"
            disabled={loading || busyAction !== null}
            onClick={() => void fetchOverview()}
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono rounded-lg text-slate-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-mono ${
            feedback.tone === 'error'
              ? 'bg-rose-950/30 border-rose-500/35 text-rose-300'
              : feedback.tone === 'ok'
              ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-300'
              : 'border-blue-500/35 bg-slate-500/[0.04] text-blue-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {preflightReport && (
        <div className="p-4 rounded-xl border border-blue-500/30 bg-slate-500/[0.04] space-y-3 text-xs font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            <span className="font-bold text-blue-300">
              Live-Unlock Automated Preflight Scorecard ({preflightReport.automatedChecksPassedCount}/{preflightReport.automatedChecksTotalCount} Suites · {preflightReport.verifiedRunbooksCount}/{preflightReport.totalRunbooksCount} Runbooks)
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {preflightReport.ranAtEatIso} EAT · Live Trading: {preflightReport.liveTradingUnlocked ? 'UNLOCKED' : 'LOCKED SAFE'}
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
            {preflightReport.steps.map((st) => (
              <div key={st.stepId} className="p-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-slate-100 truncate">{st.label}</span>
                  <span className={st.passed ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                    {st.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">{st.detail}</div>
              </div>
            ))}
          </div>
          {preflightReport.remainingHumanPrerequisites.length > 0 && (
            <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1">
              <div className="text-[11px] font-bold text-blue-300">
                Remaining External / Human Sign-Offs Required Before Live Capital Routing:
              </div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-slate-300">
                {preflightReport.remainingHumanPrerequisites.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!overview ? (
        <div className="py-8 text-center text-xs font-mono text-slate-400 border-y border-slate-300/70 dark:border-slate-700/60">
          {loading ? 'Loading Release Gates A-F telemetry...' : 'Awaiting Phase 3 overview...'}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Release Gates A-F Scorecard */}
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
              <span className="font-bold text-slate-200 uppercase tracking-wider">
                Spec Release Gates A-F Scorecard
              </span>
              <span className="text-slate-400 tabular-nums">
                Upstream A-E:{' '}
                <span className={overview.gatesAThroughEPassed ? 'text-emerald-400 font-bold' : 'text-blue-300 font-bold'}>
                  {overview.gatesAThroughEPassed ? 'PASSED' : 'PENDING'}
                </span>
                {' · '}All 6 Gates:{' '}
                <span className={overview.allSixGatesPassed ? 'text-emerald-400 font-bold' : 'text-slate-300 font-bold'}>
                  {overview.allSixGatesPassed ? 'READY' : 'GATED'}
                </span>
              </span>
            </div>

            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
              {overview.releaseGates.map((gate) => (
                <div
                  key={gate.gateId}
                  className="p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                    <span className="font-bold text-slate-100 truncate">{gate.title}</span>
                    <span
                      className={`font-bold shrink-0 ${
                        gate.status === 'PASS'
                          ? 'text-emerald-400'
                          : gate.status === 'WARN'
                          ? 'text-blue-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {gate.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{gate.summary}</p>
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {gate.criteria.map((c) => (
                      <div key={c.label} className="py-1.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-200">
                            {c.passed ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3 h-3 text-blue-400 shrink-0" />
                            )}
                            <span className="truncate">{c.label}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 pl-4 tabular-nums">
                            {c.observed} · Req: {c.required}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Drill Telemetry Strip */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3.5 space-y-1">
              <div className="text-slate-400 text-[11px]">KMS &amp; ECDSA Red-Team Suite</div>
              <div className="text-slate-100 font-bold">
                {overview.latestKmsDrill
                  ? `${overview.latestKmsDrill.checks.filter((c) => c.passed).length}/${overview.latestKmsDrill.checks.length} Checks Passed`
                  : 'Pending Execution'}
              </div>
              <div className="text-[10px] text-slate-500">
                Paper Key: {overview.latestKmsDrill?.paperKeyId ?? overview.keyRingSummary.find((k) => k.scope === 'PAPER_RESEARCH')?.keyId ?? 'active'}
                {' · '}Ring Keys: {overview.keyRingSummary.length}
              </div>
            </div>

            <div className="p-3.5 space-y-1">
              <div className="text-slate-400 text-[11px]">Encrypted State DR Drill</div>
              <div className="text-slate-100 font-bold">
                {overview.latestBackupDrill
                  ? `${overview.latestBackupDrill.passed ? 'VERIFIED' : 'FAILED'} (${overview.latestBackupDrill.restoreVerifiedMs}ms)`
                  : 'Pending Execution'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {overview.latestBackupDrill?.detail ?? 'AES-256-GCM + SHA-256 tamper & wrong-org rejection'}
              </div>
            </div>

            <div className="p-3.5 space-y-1">
              <div className="text-slate-400 text-[11px]">EAT 15:00-20:00 Sustained Load</div>
              <div className="text-slate-100 font-bold">
                {overview.latestLoadBenchmark
                  ? `GW ${overview.latestLoadBenchmark.gatewayP99Ms}ms · Risk ${overview.latestLoadBenchmark.riskGateP99Ms}ms`
                  : 'Pending Execution'}
              </div>
              <div className="text-[10px] text-slate-500">
                {overview.latestLoadBenchmark
                  ? `${overview.latestLoadBenchmark.throughputReqPerSec.toLocaleString()} ops/s · Peak EAT=${overview.latestLoadBenchmark.inPeakOverlapWindowEat}`
                  : 'SLO targets: GW P99 < 5.0ms · Risk Gate P99 < 1.0ms'}
              </div>
            </div>
          </div>

          {/* 7 Operational Runbooks & Venue Progression */}
          <div className="space-y-2.5 text-xs font-mono">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-slate-200">
                  7 Operational Runbooks &amp; Venue Execution Progression
                </span>
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">
                Stage 1: PAPER_SIM · Stage 2: IBKR CME Primary ({overview.venueProgression.ibkrPrimaryRailVerified ? 'Verified' : 'Pending'}) · Stage 3: BINANCE Maker-Only ({overview.venueProgression.binanceMakerOnlyEnforced ? 'Enforced' : 'Off'})
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                    <th className="py-2.5 px-3 whitespace-nowrap">Runbook</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Role</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">RTO</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status / Verified EAT</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                  {overview.runbookCatalog.map((rb) => {
                    const rec = overview.verifiedRunbooks[rb.runbookId];
                    const actionKey = `rb-${rb.runbookId}`;
                    return (
                      <tr key={rb.runbookId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="text-slate-100 font-semibold">{rb.title}</div>
                          <div className="text-[10px] text-slate-500">{rb.triggerCondition}</div>
                        </td>
                        <td className="py-2.5 px-3 text-blue-300">{rb.requiredRole}</td>
                        <td className="py-2.5 px-3 text-slate-300">&le; {rb.rtoTargetMinutes}m</td>
                        <td className="py-2.5 px-3">
                          {rec?.passed ? (
                            <span className="text-emerald-400">
                              VERIFIED · {rec.verifiedAtEatIso.slice(0, 19)} EAT
                            </span>
                          ) : (
                            <span className="text-amber-300">UNVERIFIED</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void runDrill(
                                actionKey,
                                `/api/v1/production/phase3/runbooks/${encodeURIComponent(rb.runbookId)}/verify`,
                                `Verified ${rb.runbookId} within <= ${rb.rtoTargetMinutes}m RTO.`
                              )
                            }
                            className="atlas-glass-subnode px-2.5 py-1 rounded-md text-blue-300 text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            {busyAction === actionKey ? 'Verifying...' : rec?.passed ? 'Re-Verify' : 'Verify'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Uganda Compliance & Earned Autonomy Promotion */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
            {/* Uganda Compliance & URA Sign-Off */}
            {complianceDraft && (
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                  <span className="font-bold text-slate-100">
                    Uganda Legal Checklist &amp; URA Accountant Sign-Off
                  </span>
                  <span
                    className={
                      overview.complianceStatus.fullyCompliant
                        ? 'text-emerald-400 font-bold'
                        : 'text-blue-300 font-bold'
                    }
                  >
                    {overview.complianceStatus.fullyCompliant ? 'SIGNED OFF' : 'INCOMPLETE'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300">
                  {[
                    ['bouFxCap167Checked', 'BoU Foreign Exchange Cap. 167'],
                    ['fxAmendment2023Aligned', 'FX Amendment Act 2023 Aligned'],
                    ['cma2025BoundaryVerified', 'CMA 2025 Personal Capital'],
                    ['fiaVaspZeroP2pAttested', 'FIA VASP Zero P2P Mobile Money'],
                    ['proprietaryCapitalOnly', 'Proprietary Capital Only'],
                    ['sanctionedPlatformsExcluded', 'Sanctioned Platforms Excluded'],
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(complianceDraft[key as keyof UgandaComplianceState])}
                        onChange={(e) =>
                          setComplianceDraft({
                            ...complianceDraft,
                            [key]: e.target.checked,
                          })
                        }
                        className="accent-blue-500"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ibkrVerifiedDraft}
                      onChange={(e) => setIbkrVerifiedDraft(e.target.checked)}
                      className="accent-blue-500"
                    />
                    <span>IBKR CME MES Primary Verified</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={binanceMakerDraft}
                      onChange={(e) => setBinanceMakerDraft(e.target.checked)}
                      className="accent-blue-500"
                    />
                    <span>BINANCE Maker-Only Enforced</span>
                  </label>
                </div>

                <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={accountantName}
                    onChange={(e) => setAccountantName(e.target.value)}
                    placeholder="Accountant / Auditor Full Name"
                    className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px]"
                  />
                  <input
                    type="text"
                    value={licenseRef}
                    onChange={(e) => setLicenseRef(e.target.value)}
                    placeholder="ICPAU / URA License Ref"
                    className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px]"
                  />
                  <input
                    type="number"
                    value={usdUgxRate}
                    onChange={(e) => setUsdUgxRate(e.target.value)}
                    placeholder="Closing USD/UGX Rate"
                    className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px] tabular-nums"
                  />
                  <input
                    type="text"
                    value={complianceTotp}
                    onChange={(e) => setComplianceTotp(e.target.value)}
                    placeholder="Step-Up 6-digit TOTP (if enrolled)"
                    className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px] tabular-nums"
                  />
                </div>

                {overview.compliance.uraAccountantSignoff.signedOff && (
                  <div className="text-[10px] text-emerald-400 tabular-nums">
                    Signed by {overview.compliance.uraAccountantSignoff.accountantName} ({overview.compliance.uraAccountantSignoff.licenseRef}) · Digest {overview.compliance.uraAccountantSignoff.ledgerSha256.slice(0, 16)} · {overview.compliance.uraAccountantSignoff.signedAtEatIso}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSaveCompliance(false)}
                    className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    Save Attestations
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || accountantName.trim().length < 3 || licenseRef.trim().length < 3}
                    onClick={() => void handleSaveCompliance(true)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                  >
                    {busyAction === 'ura-signoff' ? 'Signing Off...' : 'Record URA Sign-Off'}
                  </button>
                </div>
              </div>
            )}

            {/* Earned Autonomy Promotion & ADR Emitter */}
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-blue-400" />
                  <span className="font-bold text-slate-100">
                    Evidence-Gated Earned Autonomy Promotion (ADR)
                  </span>
                </div>
                <span className="text-blue-300 font-bold">{overview.currentAutonomyLevel}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                <div>
                  <span className="text-slate-500 block">DSR (&ge; 0.95)</span>
                  <span className={overview.quantEvidence.bestDsr >= 0.95 ? 'text-emerald-400 font-bold' : 'text-blue-300 font-bold'}>
                    {overview.quantEvidence.bestDsr.toFixed(3)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">ECE (&le; 0.05)</span>
                  <span className={overview.quantEvidence.bestEce <= 0.05 ? 'text-emerald-400 font-bold' : 'text-blue-300 font-bold'}>
                    {overview.quantEvidence.bestEce.toFixed(4)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">cR (&le; 10%)</span>
                  <span className={overview.quantEvidence.costRatio <= 0.1 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                    {(overview.quantEvidence.costRatio * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Bars / Trades</span>
                  <span className="text-slate-200 font-bold">
                    {overview.quantEvidence.shadowBarsCount} / {overview.quantEvidence.canaryTradesCount}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Target Autonomy Level"
                  value={targetLevel}
                  onChange={(e) => setTargetLevel(e.target.value as AutonomyLevel)}
                  className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px]"
                >
                  {AUTONOMY_LEVEL_ORDER.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
                <input
                  type="email"
                  value={requesterEmailDraft}
                  onChange={(e) => setRequesterEmailDraft(e.target.value)}
                  placeholder="Co-Proposer Email (SoD dual-control)"
                  className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px]"
                />
                <input
                  type="text"
                  value={promoteTotp}
                  onChange={(e) => setPromoteTotp(e.target.value)}
                  placeholder="Step-Up 6-digit TOTP (if enrolled)"
                  className="atlas-input px-2.5 py-1.5 rounded-lg text-[11px] tabular-nums"
                />
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowSoloPaper}
                    onChange={(e) => setAllowSoloPaper(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Solo paper opt-in (L0-L2 only)</span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                <span className="text-[10px] text-slate-500 flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>
                    {l0Checklist
                      ? `L0 Checklist: ${l0Checklist.passedCount}/${l0Checklist.totalCount} verified · `
                      : ''}
                    {l1Checklist
                      ? `L1 Checklist: ${l1Checklist.passedCount}/${l1Checklist.totalCount} verified · `
                      : ''}
                    L3+ stays locked unless Gates A-E PASS + ATLAS_LIVE_TRADING_ENABLED=&quot;true&quot;
                  </span>
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  {overview.currentAutonomyLevel === 'L0_SHADOW_PAPER' && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleCompleteL0AndProgressL1()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'complete-l0-l1'
                          ? 'Completing L0...'
                          : 'Complete L0 & Progress to L1'}
                      </span>
                    </button>
                  )}
                  {overview.currentAutonomyLevel === 'L1_ASSISTED_COPILOT' && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleCompleteL1AndProgressL2()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'complete-l1-l2'
                          ? 'Graduating L1...'
                          : 'Graduate L1 -> L2 Guarded Auto'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleEvaluatePromotion()}
                    className="atlas-btn-primary px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{busyAction === 'promote' ? 'Evaluating...' : 'Evaluate & Emit ADR'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Signed ADR Ledger */}
          <div className="space-y-2 text-xs font-mono">
            <div className="font-bold text-slate-200">
              Architectural Decision Records (ADR) Promotion Ledger ({overview.adrPromotionRecords.length})
            </div>
            {overview.adrPromotionRecords.length === 0 ? (
              <div className="p-3.5 border border-slate-300/70 dark:border-slate-700/60 rounded-xl text-slate-400">
                No autonomy promotion ADRs recorded yet. Click &quot;Evaluate &amp; Emit ADR&quot; above to create a cryptographically checksummed promotion evaluation record.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                      <th className="py-2.5 px-3 whitespace-nowrap">ADR ID</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Transition</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Verdict</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Evidence (DSR / ECE / cR)</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Notes / Blockers</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Checksum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {overview.adrPromotionRecords.slice(0, 8).map((adr) => (
                      <tr key={adr.adrId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3 text-blue-300 font-semibold">{adr.adrId}</td>
                        <td className="py-2.5 px-3 text-slate-200">
                          {adr.fromLevel} &rarr; {adr.toLevel}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`font-bold inline-flex items-center gap-1 ${
                              adr.decision === 'APPROVED' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {adr.decision === 'APPROVED' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            <span>{adr.decision}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">
                          {adr.evidenceSnapshot.dsr.toFixed(2)} / {adr.evidenceSnapshot.ece.toFixed(3)} /{' '}
                          {(adr.evidenceSnapshot.costRatio * 100).toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-slate-400 max-w-xs truncate">
                          {adr.blockers.length > 0
                            ? adr.blockers.join(' · ')
                            : `Approved (${adr.approverEmail})`}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 text-[10px]">
                          {adr.checksumSha256.slice(0, 14)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
