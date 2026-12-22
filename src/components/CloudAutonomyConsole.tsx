import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cloud,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  persistAtlasCloudTelemetry,
  persistAtlasMcdeSignal,
  persistL1CopilotProposal,
  subscribeToAtlasCloudTelemetry,
  subscribeToL1CopilotProposals,
  type AtlasCloudTelemetryPoint,
  type AtlasL1CopilotFirestoreRecord,
} from '../lib/atlasPersistence';
import type {
  CloudAutonomyDurableState,
  CloudAutonomyPostureEvaluation,
  L1CopilotProposal,
} from '../domain/cloudAutonomyEngine';
import type { AutonomyLevel } from '../domain/masGovernance';
import type {
  DynamicRoadmapProgressSummary,
  L0ReadinessChecklist,
  L1ReadinessChecklist,
  ReleaseGateResult,
  evaluateUgandaComplianceStatus,
} from '../domain/phase3Readiness';
import type { L3ReadinessChecklist } from '../domain/l3SupervisedLive';
import type { CausalDecisionScorecard } from '../domain/causalDecisionScorecard';
import { L3SupervisedLivePanel } from './cloud/L3SupervisedLivePanel';
import { CausalDecisionScorecardPanel } from './cloud/CausalDecisionScorecardPanel';
import { AutonomyLadderDiagram } from './charts/AtlasSystemDiagrams';

interface McdeOverviewRow {
  symbol: string;
  timeframe: string;
  directionalState: string;
  netPressure: number;
  compositeConfidence: number;
  archetype: string;
  atr14: number;
  exhaustionVetoActive: boolean;
  dataIntegrityPassed: boolean;
  smcBias: string;
  compositeDirection: 'BUY' | 'SELL' | 'ABSTAIN';
  confluenceScore: number;
  causalEndTime: string;
  snapshotHash: string;
}

interface CloudAutonomyOverviewPayload {
  autonomyLevel: AutonomyLevel;
  liveTradingEnabled: boolean;
  envLiveTradingEnabled: boolean;
  activeTradingMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
  killSwitchActive: boolean;
  killSwitchState: string;
  firebaseConfigured: boolean;
  autopilotState: {
    enabled: boolean;
    interventionPolicy: string;
    executionScope: string;
    cycleCount: number;
    autoOrdersSubmitted: number;
    autoOrdersSkippedOrVetoed: number;
    autoReconciliationsRun: number;
    autoMaintenanceRuns: number;
    lastCycleAtUtc: string | null;
    lastCycleAtEat: string | null;
    lastActionSummary: string;
  };
  cloudAutonomyState: CloudAutonomyDurableState;
  alwaysOnConfig?: {
    cloudStandaloneMode: boolean;
    kServiceConfigured: boolean;
    kServiceName: string | null;
    minScaleRecommended: number;
    cpuThrottlingDisabled: boolean;
    startupCpuBoost: boolean;
    livenessEndpoint: string;
    readinessEndpoint: string;
    cloudRunManifest: string;
    schedulerKeepaliveManifest: string;
    keepaliveIntervalSeconds: number;
  };
  backgroundDaemon?: {
    active: boolean;
    keepRunningWhenClientOffline: boolean;
    connectedClientsCount: number;
    runningWhileClientsOffline: boolean;
    noRestartPersistence: boolean;
    lastBootResumedAtUtc: string | null;
    uptimeSec: number;
  };
  profitProtectionSummary?: {
    trailMode: 'ATR_RATCHET' | 'FIXED_STOP';
    confirmationBufferSeconds: number;
    openLotsCount: number;
    protectedLotsCount: number;
    ratchetsTightenedCount: number;
    stopLossTriggersCount: number;
    takeProfitTriggersCount: number;
    realizedPnlUsd: number;
    unrealizedPnlUsd: number;
    dailyPnlUsd: number;
    recentProtectionEvents: Array<{
      id: string;
      timestamp: string;
      occurredAtIso: string;
      action: string;
      details: string;
    }>;
  };
  dualLaneSummary?: {
    microPositionsCount: number;
    longTermPositionsCount: number;
    microMinNetProfitQuote: number;
    microMaxLossQuote: number;
    microNetFloatingPnlQuote: number;
    longTermNetFloatingPnlQuote: number;
    combinedFloatingPnlQuote: number;
    exitActionsTriggered: number;
    isolationVerified: boolean;
    evaluatedAtUtc: string | null;
  };
  posture: CloudAutonomyPostureEvaluation;
  dynamicRoadmapProgress?: DynamicRoadmapProgressSummary;
  releaseGatesSummary?: {
    gates: ReleaseGateResult[];
    gatesAThroughEPassed: boolean;
    allSixGatesPassed: boolean;
    quantEvidence: {
      shadowBarsCount: number;
      canaryTradesCount: number;
      smsOperationalHealth: string;
      bestDsr: number;
      bestEce: number;
      bestFrictionCr: number;
    };
    complianceStatus: ReturnType<typeof evaluateUgandaComplianceStatus>;
    verifiedRunbooksCount: number;
    totalRunbooksCount: number;
  };
  l1CopilotSummary?: {
    proposals: L1CopilotProposal[];
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    expiredCount: number;
    vetoedCount: number;
    maxObservedFrictionCr: number;
  };
  paperSnapshot: {
    equityUsd: number;
    dailyPnlUsd: number;
    grossLeverage: number;
    dailyLossBreached: boolean;
  };
  sloTelemetry: {
    uptimeSec: number;
    gatewayP99Ms: number;
    orderFillRatePct: number;
    wsClientsCount: number;
  };
  mcdeSnapshots: McdeOverviewRow[];
  recentPipelineRuns: Array<{
    runId: string;
    symbol: string;
    currentStage: string;
    status: string;
    stages: Array<{ stage: string; outcome: string; detail: string }>;
  }>;
  recentAudits: Array<{
    id: string;
    timestamp: string;
    actor: string;
    action: string;
    details: string;
  }>;
  serverTimeUtcIso: string;
  serverTimeEatIso: string;
}

export const CloudAutonomyConsole: React.FC = () => {
  const { user, firebaseUser, isAuthenticated, openAuthModal } = useAuth();
  const [overview, setOverview] = useState<CloudAutonomyOverviewPayload | null>(null);
  const [l0Checklist, setL0Checklist] = useState<L0ReadinessChecklist | null>(null);
  const [l1Checklist, setL1Checklist] = useState<L1ReadinessChecklist | null>(null);
  const [l3Checklist, setL3Checklist] = useState<L3ReadinessChecklist | null>(null);
  const [causalScorecard, setCausalScorecard] = useState<CausalDecisionScorecard | null>(null);
  const [l0TotpCode, setL0TotpCode] = useState('');
  const [l1TotpCode, setL1TotpCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [cloudTelemetry, setCloudTelemetry] = useState<AtlasCloudTelemetryPoint[]>([]);
  const [cloudCopilotRecords, setCloudCopilotRecords] = useState<AtlasL1CopilotFirestoreRecord[]>([]);
  const [syncingFirestore, setSyncingFirestore] = useState(false);
  const [copilotScanSymbol, setCopilotScanSymbol] = useState<string>('ALL');
  const [copilotFilter, setCopilotFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'CLOSED'>('ALL');
  const [expandedProposalId, setExpandedProposalId] = useState<string | null>(null);
  const [overrideDrafts, setOverrideDrafts] = useState<
    Record<
      string,
      {
        entryType: 'MARKET' | 'LIMIT';
        quantity: string;
        limitPrice: string;
        stopPrice: string;
        takeProfitPrice: string;
        note: string;
      }
    >
  >({});
  const [clientOnline, setClientOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const loadOverview = useCallback(async () => {
    if (!isAuthenticated) {
      setOverview(null);
      setLoading(false);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/overview');
      const data = await safeParseJson<{
        success?: boolean;
        overview?: CloudAutonomyOverviewPayload;
        l0Checklist?: L0ReadinessChecklist;
        l1Checklist?: L1ReadinessChecklist;
        l3Checklist?: L3ReadinessChecklist;
        causalScorecard?: CausalDecisionScorecard;
        reason?: string;
      }>(res);
      if (!res.ok || !data?.overview) {
        setErrorMsg(data?.reason ?? 'Unable to load Cloud Autonomy posture (sign in if required).');
      } else {
        setOverview(data.overview);
        if (data.l0Checklist) setL0Checklist(data.l0Checklist);
        if (data.l1Checklist) setL1Checklist(data.l1Checklist);
        if (data.l3Checklist) setL3Checklist(data.l3Checklist);
        if (data.causalScorecard) setCausalScorecard(data.causalScorecard);
        setErrorMsg(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Cloud Autonomy.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const handleOnline = () => {
      setClientOnline(true);
      setStatusNotice('Device reconnected — synced with continuous server background autopilot (zero restart).');
      void loadOverview();
    };
    const handleOffline = () => {
      setClientOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadOverview]);

  useEffect(() => {
    void loadOverview();
    const timer = setInterval(() => {
      void loadOverview();
    }, 8000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setCloudTelemetry([]);
      setCloudCopilotRecords([]);
      return;
    }
    const unsubTel = subscribeToAtlasCloudTelemetry(firebaseUser.uid, (rows) => {
      setCloudTelemetry(rows);
    });
    const unsubCopilot = subscribeToL1CopilotProposals(firebaseUser.uid, (rows) => {
      setCloudCopilotRecords(rows);
    });
    return () => {
      unsubTel();
      unsubCopilot();
    };
  }, [firebaseUser?.uid]);

  useEffect(() => {
    const handleCopilotWs = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        autonomyLevel?: AutonomyLevel;
        activeTradingMode?: 'MANUAL' | 'ASSISTED' | 'AUTO';
        l1CopilotSummary?: CloudAutonomyOverviewPayload['l1CopilotSummary'];
      }>).detail;
      if (!detail) return;
      setOverview((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          autonomyLevel: detail.autonomyLevel ?? prev.autonomyLevel,
          activeTradingMode: detail.activeTradingMode ?? prev.activeTradingMode,
          l1CopilotSummary: detail.l1CopilotSummary ?? prev.l1CopilotSummary,
        };
      });
    };
    window.addEventListener('atlas:l1-copilot-update', handleCopilotWs);
    return () => window.removeEventListener('atlas:l1-copilot-update', handleCopilotWs);
  }, []);

  useEffect(() => {
    const handleProgressionWs = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        autonomyLevel?: AutonomyLevel;
        liveTradingEnabled?: boolean;
        activeTradingMode?: 'MANUAL' | 'ASSISTED' | 'AUTO';
        dynamicRoadmapProgress?: DynamicRoadmapProgressSummary;
        l1CopilotSummary?: CloudAutonomyOverviewPayload['l1CopilotSummary'];
        l3Checklist?: L3ReadinessChecklist | null;
        causalScorecard?: CausalDecisionScorecard | null;
        lastAutoProgressionNote?: string;
      }>).detail;
      if (!detail) return;
      if (detail.l3Checklist) {
        setL3Checklist(detail.l3Checklist);
      }
      if (detail.causalScorecard) {
        setCausalScorecard(detail.causalScorecard);
      }
      setOverview((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          autonomyLevel: detail.autonomyLevel ?? prev.autonomyLevel,
          liveTradingEnabled:
            typeof detail.liveTradingEnabled === 'boolean'
              ? detail.liveTradingEnabled
              : prev.liveTradingEnabled,
          activeTradingMode: detail.activeTradingMode ?? prev.activeTradingMode,
          dynamicRoadmapProgress: detail.dynamicRoadmapProgress ?? prev.dynamicRoadmapProgress,
          l1CopilotSummary: detail.l1CopilotSummary ?? prev.l1CopilotSummary,
          cloudAutonomyState: detail.lastAutoProgressionNote
            ? {
                ...prev.cloudAutonomyState,
                lastAutoProgressionNote: detail.lastAutoProgressionNote,
              }
            : prev.cloudAutonomyState,
        };
      });
      void loadOverview();
    };
    window.addEventListener('atlas:cloud-autonomy-progression', handleProgressionWs);
    return () => window.removeEventListener('atlas:cloud-autonomy-progression', handleProgressionWs);
  }, [loadOverview]);

  const handleRunCycle = async () => {
    setActionBusy('CYCLE');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await safeParseJson<{
        success?: boolean;
        cycle?: { summary?: string };
        overview?: CloudAutonomyOverviewPayload;
        reason?: string;
      }>(res);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'Supervised cycle blocked (check permissions or authentication).');
        return;
      }
      if (data?.overview) setOverview(data.overview);
      setStatusNotice(data?.cycle?.summary ?? 'Supervised autonomous cycle completed.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute autonomous cycle.');
    } finally {
      setActionBusy(null);
    }
  };

  const handlePolicyPatch = async (patch: {
    enabled?: boolean;
    activeTradingMode?: 'MANUAL' | 'ASSISTED' | 'AUTO';
    autoDemoteOnBreach?: boolean;
    autoProgressLevelsAndPhases?: boolean;
    autoExecuteL1Copilot?: boolean;
    autoVerifyOperationalRunbooks?: boolean;
  }) => {
    setActionBusy('POLICY');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await safeParseJson<{
        success?: boolean;
        overview?: CloudAutonomyOverviewPayload;
        l0Checklist?: L0ReadinessChecklist;
        l1Checklist?: L1ReadinessChecklist;
        reason?: string;
      }>(res);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'Failed to update Cloud Autonomy policy.');
        return;
      }
      if (data?.overview) setOverview(data.overview);
      if (data?.l0Checklist) setL0Checklist(data.l0Checklist);
      if (data?.l1Checklist) setL1Checklist(data.l1Checklist);
      setStatusNotice('Autonomy policy & watchdog guardrails updated.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Policy update request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleTriggerAutoProgress = async () => {
    setActionBusy('AUTO_PROGRESS');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/auto-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runAllAvailableSteps: true }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        progression?: {
          stepsExecuted?: number;
          previousLevel?: string;
          currentLevel?: string;
          note?: string;
        };
        overview?: CloudAutonomyOverviewPayload;
        l0Checklist?: L0ReadinessChecklist;
        l1Checklist?: L1ReadinessChecklist;
        reason?: string;
      }>(res);
      if (data?.overview) setOverview(data.overview);
      if (data?.l0Checklist) setL0Checklist(data.l0Checklist);
      if (data?.l1Checklist) setL1Checklist(data.l1Checklist);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'Auto-progression step blocked or requires OWNER/Master Admin permission.');
        return;
      }
      setErrorMsg(null);
      setStatusNotice(
        data?.progression?.note ??
          `Auto-progression step checked (${data?.progression?.currentLevel ?? overview?.autonomyLevel ?? 'READY'}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-progression request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handlePromoteNext = async () => {
    if (!overview?.posture.nextStageTarget) return;
    setActionBusy('PROMOTE');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLevel: overview.posture.nextStageTarget,
          allowSoloOwnerPaperProgression: true,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        overview?: CloudAutonomyOverviewPayload;
        adr?: { adrId?: string };
      }>(res);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'Promotion gated by Release Gates or safety lock.');
        if (data?.overview) setOverview(data.overview);
        return;
      }
      if (data?.overview) setOverview(data.overview);
      setStatusNotice(`Promoted via ${data?.adr?.adrId ?? 'ADR'} to ${overview.posture.nextStageTarget}.`);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Promotion request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleCheckL3PromotionGate = async () => {
    setActionBusy('PROMOTE_L3');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLevel: 'L3_SUPERVISED_LIVE',
          allowSoloOwnerPaperProgression: false,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        overview?: CloudAutonomyOverviewPayload;
        adr?: { adrId?: string };
      }>(res);
      if (data?.overview) setOverview(data.overview);
      const l3Res = await authorizedFetch('/api/cloud/autonomy/l3-readiness');
      if (l3Res.ok) {
        const l3Data = await safeParseJson<{ checklist?: L3ReadinessChecklist }>(l3Res);
        if (l3Data?.checklist) setL3Checklist(l3Data.checklist);
      }
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'L3 promotion remains fail-closed pending required gates.');
        return;
      }
      setStatusNotice(`L3 promotion approved via ${data?.adr?.adrId ?? 'ADR'}.`);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'L3 promotion gate check failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleCompleteL0ProgressL1 = async () => {
    setActionBusy('PROGRESS_L1');
    setStatusNotice(null);
    try {
      const payload: Record<string, unknown> = {
        allowSoloOwnerPaperProgression: true,
      };
      if (l0TotpCode.trim()) {
        payload.totpCode = l0TotpCode.trim();
      }
      const res = await authorizedFetch('/api/cloud/autonomy/progress-l1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{
        success?: boolean;
        alreadyProgressed?: boolean;
        calibrationSource?: string;
        checklist?: L0ReadinessChecklist;
        l1Checklist?: L1ReadinessChecklist;
        adr?: { adrId?: string };
        overview?: CloudAutonomyOverviewPayload;
        reason?: string;
      }>(res);
      if (data?.checklist) setL0Checklist(data.checklist);
      if (data?.l1Checklist) setL1Checklist(data.l1Checklist);
      if (data?.overview) setOverview(data.overview);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'L0 -> L1 progression gated by security or validation prerequisites.');
        return;
      }
      setL0TotpCode('');
      setErrorMsg(null);
      setStatusNotice(
        data?.alreadyProgressed
          ? `L0 already verified — active tier ${data.overview?.autonomyLevel ?? 'L1_ASSISTED_COPILOT'}.`
          : `Completed all L0 prerequisites and progressed via ${data?.adr?.adrId ?? 'ADR'} to L1_ASSISTED_COPILOT (live execution remains locked safe).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'L0 -> L1 completion request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const syncCopilotProposalsBestEffort = useCallback(
    async (proposals: L1CopilotProposal[]) => {
      if (!firebaseUser?.uid || proposals.length === 0) return;
      await Promise.allSettled(
        proposals.slice(0, 6).map((p) => persistL1CopilotProposal(firebaseUser.uid, p))
      );
    },
    [firebaseUser?.uid]
  );

  const handleScanL1Candidate = async () => {
    setActionBusy('COPILOT_SCAN');
    setStatusNotice(null);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/copilot-proposals/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          copilotScanSymbol !== 'ALL' ? { targetSymbol: copilotScanSymbol } : {}
        ),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        stagedProposals?: L1CopilotProposal[];
        overview?: CloudAutonomyOverviewPayload;
        l1Checklist?: L1ReadinessChecklist;
      }>(res);
      if (data?.overview) setOverview(data.overview);
      if (data?.l1Checklist) setL1Checklist(data.l1Checklist);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'Unable to scan L1 Co-Pilot candidates.');
        return;
      }
      if (data?.stagedProposals && data.stagedProposals.length > 0) {
        void syncCopilotProposalsBestEffort(data.stagedProposals);
      }
      setErrorMsg(null);
      setStatusNotice(data?.reason ?? 'Scanned L1 Assisted Co-Pilot universe.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'L1 Co-Pilot scan failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDecideCopilotProposal = async (
    prop: L1CopilotProposal,
    action: 'APPROVE' | 'REJECT'
  ) => {
    const proposalId = prop.proposalId;
    setActionBusy(`COPILOT_${action}_${proposalId}`);
    setStatusNotice(null);
    try {
      const draft = overrideDrafts[proposalId];
      const payload: Record<string, unknown> = { action };
      if (draft?.note?.trim()) {
        payload.note = draft.note.trim();
      }
      if (action === 'APPROVE' && draft) {
        payload.entryType = draft.entryType;
        const parsedQty = Number(draft.quantity);
        const parsedLimit = Number(draft.limitPrice);
        const parsedStop = Number(draft.stopPrice);
        const parsedTp = Number(draft.takeProfitPrice);
        if (Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty !== prop.quantity) {
          payload.quantity = parsedQty;
        }
        if (
          draft.entryType === 'LIMIT' &&
          Number.isFinite(parsedLimit) &&
          parsedLimit > 0 &&
          parsedLimit !== prop.proposedEntryPrice
        ) {
          payload.limitPrice = parsedLimit;
        }
        if (Number.isFinite(parsedStop) && parsedStop > 0 && parsedStop !== prop.stopPrice) {
          payload.stopPrice = parsedStop;
        }
        if (Number.isFinite(parsedTp) && parsedTp > 0 && parsedTp !== prop.takeProfitPrice) {
          payload.takeProfitPrice = parsedTp;
        }
      }
      const res = await authorizedFetch(
        `/api/cloud/autonomy/copilot-proposals/${encodeURIComponent(proposalId)}/decide`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await safeParseJson<{
        success?: boolean;
        message?: string;
        reason?: string;
        proposal?: L1CopilotProposal;
        overview?: CloudAutonomyOverviewPayload;
        l1Checklist?: L1ReadinessChecklist;
      }>(res);
      if (data?.overview) setOverview(data.overview);
      if (data?.l1Checklist) setL1Checklist(data.l1Checklist);
      if (data?.proposal) {
        void syncCopilotProposalsBestEffort([data.proposal]);
      }
      if (!res.ok) {
        setErrorMsg(data?.reason ?? `Failed to ${action.toLowerCase()} Co-Pilot proposal.`);
        return;
      }
      setExpandedProposalId(null);
      setErrorMsg(null);
      setStatusNotice(data?.message ?? `Proposal ${proposalId} ${action} processed.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Co-Pilot adjudication request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleCompleteL1ProgressL2 = async () => {
    setActionBusy('PROGRESS_L2');
    setStatusNotice(null);
    try {
      const payload: Record<string, unknown> = {
        allowSoloOwnerPaperProgression: true,
      };
      if (l1TotpCode.trim()) {
        payload.totpCode = l1TotpCode.trim();
      }
      const res = await authorizedFetch('/api/cloud/autonomy/progress-l2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{
        success?: boolean;
        alreadyProgressed?: boolean;
        checklist?: L1ReadinessChecklist;
        adr?: { adrId?: string };
        overview?: CloudAutonomyOverviewPayload;
        reason?: string;
      }>(res);
      if (data?.checklist) setL1Checklist(data.checklist);
      if (data?.overview) setOverview(data.overview);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? 'L1 -> L2 progression gated by operational prerequisites.');
        return;
      }
      setL1TotpCode('');
      setErrorMsg(null);
      setStatusNotice(
        data?.alreadyProgressed
          ? `L1 already graduated — active tier ${data.overview?.autonomyLevel ?? 'L2_GUARDED_PAPER_AUTO'}.`
          : `Graduated via ${data?.adr?.adrId ?? 'ADR'} to L2_GUARDED_PAPER_AUTO (live capital still locked safe).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'L1 -> L2 progression request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSwitchTrailMode = async (nextTrailMode: 'ATR_RATCHET' | 'FIXED_STOP') => {
    setActionBusy('TRAIL_MODE');
    setStatusNotice(null);
    try {
      const idempotencyKey = `trail-${nextTrailMode}-${Date.now()}`;
      const res = await authorizedFetch('/api/v1/mcc/commands', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          commandType: 'UpdateTrailLockMode',
          idempotencyKey,
          payload: { trailMode: nextTrailMode },
        }),
      });
      const data = await safeParseJson<{ reason?: string; error?: { message?: string } }>(res);
      if (!res.ok) {
        setErrorMsg(data?.reason ?? data?.error?.message ?? 'Failed to switch profit-protection trail mode.');
        return;
      }
      await loadOverview();
      setErrorMsg(null);
      setStatusNotice(`Paper profit-protection trail mode set to ${nextTrailMode}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Trail mode update request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSyncToFirestore = async () => {
    if (!firebaseUser?.uid || !overview) return;
    setSyncingFirestore(true);
    setStatusNotice(null);
    try {
      const orgId = 'ORG-ATLAS-DEFAULT';
      const stamp = Date.now().toString(36);
      await persistAtlasCloudTelemetry(firebaseUser.uid, orgId, {
        id: `TEL-AUTO-${stamp}`,
        plane: 'P2_CONTROL_PLANE',
        metricName: `autonomy_cycles_${overview.autonomyLevel.toLowerCase()}`,
        value: overview.autopilotState.cycleCount,
      });
      const leadMcde = overview.mcdeSnapshots[0];
      if (leadMcde) {
        await persistAtlasMcdeSignal(firebaseUser.uid, orgId, {
          id: `SIG-MCDE-${stamp}`,
          orgId,
          symbol: leadMcde.symbol,
          direction:
            leadMcde.compositeDirection === 'BUY' || leadMcde.compositeDirection === 'SELL'
              ? leadMcde.compositeDirection
              : 'NEUTRAL',
          confidence: Number((leadMcde.compositeConfidence * 100).toFixed(2)),
        });
      }
      if (overview.l1CopilotSummary?.proposals?.length) {
        await syncCopilotProposalsBestEffort(overview.l1CopilotSummary.proposals);
      }
      setStatusNotice('Synced Cloud Autonomy heartbeat, MCDE signal, and L1 Co-Pilot ledger to Firestore.');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Firestore sync failed.');
    } finally {
      setSyncingFirestore(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="atlas-glass-panel rounded-xl p-6 text-xs font-mono text-slate-400">
        Loading Cloud Autonomy Control Plane...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="atlas-glass-panel-glow rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-5 h-5 text-blue-400 shrink-0" />
            <h1 className="text-base font-bold text-slate-100">
              Cloud-Native Progressive Autonomy &amp; Watchdog Control Plane
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Continuously operating MCDE + Pure Price Action + Risk Guardian 2.0 loop with fail-closed L0-L5 escalation and automated drift demotion.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-mono text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>

          {!isAuthenticated ? (
            <button
              type="button"
              onClick={() => openAuthModal('SIGN_IN')}
              className="atlas-btn-primary px-3.5 py-1.5 rounded-lg text-xs font-mono"
            >
              Sign In to Operate
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() => void handleRunCycle()}
                className="atlas-btn-primary px-3.5 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{actionBusy === 'CYCLE' ? 'Running Cycle...' : 'Run Supervised Cycle'}</span>
              </button>

              {firebaseUser && (
                <button
                  type="button"
                  disabled={syncingFirestore}
                  onClick={() => void handleSyncToFirestore()}
                  className="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/50 text-xs font-mono font-semibold text-emerald-200 hover:bg-emerald-900/60 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{syncingFirestore ? 'Syncing...' : 'Sync to Firestore'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!clientOnline && (
        <div className="bg-blue-950/35 border border-blue-500/35 rounded-xl px-4 py-3 text-xs font-mono text-blue-200 flex items-center gap-2">
          <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
          <span>
            Device offline — Server background autopilot continues executing continuously with zero restart. Telemetry will re-sync automatically when you reconnect.
          </span>
        </div>
      )}

      {errorMsg && clientOnline && (
        <div className="bg-rose-950/40 border border-rose-500/35 rounded-xl px-4 py-3 text-xs font-mono text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusNotice && (
        <div className="bg-emerald-950/35 border border-emerald-500/35 rounded-xl px-4 py-3 text-xs font-mono text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusNotice}</span>
        </div>
      )}

      {overview && (
        <>
          {/* KPI Telemetry Strip */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50">
            <div className="p-4 space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">Daemon &amp; Watchdog</div>
              <div className="flex items-center justify-between">
                <span
                  className={`text-sm font-mono font-bold ${
                    overview.posture.daemonHealth === 'NOMINAL'
                      ? 'text-emerald-400'
                      : overview.posture.daemonHealth === 'HALTED'
                      ? 'text-rose-400'
                      : 'text-blue-300'
                  }`}
                >
                  {overview.posture.daemonHealth}
                </span>
                <Activity className="w-4 h-4 text-slate-500" />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Cycles {overview.autopilotState.cycleCount} · Uptime {overview.sloTelemetry.uptimeSec}s · Clients {overview.backgroundDaemon?.connectedClientsCount ?? 0}
              </div>
            </div>

            <div className="p-4 space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">Progressive Autonomy Tier</div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-mono font-bold text-blue-300">
                  {overview.autonomyLevel}
                </span>
                <TrendingUp className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Ceiling: {overview.posture.effectiveCeilingLevel} · Live Lock:{' '}
                {overview.posture.liveExecutionLocked ? 'ON' : 'OFF'}
              </div>
            </div>

            <div className="p-4 space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">Cloud Hosting Topology</div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-mono font-bold text-slate-100">
                  {overview.posture.hostingTopology}
                </span>
                <Cloud className="w-4 h-4 text-slate-500" />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Equity ${overview.paperSnapshot.equityUsd.toLocaleString()} · P99{' '}
                {overview.sloTelemetry.gatewayP99Ms}ms
              </div>
            </div>

            <div className="p-4 space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">MCDE &amp; Watchdog Guardrails</div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-mono font-bold text-slate-100 tabular-nums">
                  Q:{overview.cloudAutonomyState.mcdeQuarantineCount} / V:
                  {overview.cloudAutonomyState.mcdeExhaustionVetoCount} / D:
                  {overview.cloudAutonomyState.totalAutoDemotions}
                </span>
                <ShieldAlert className="w-4 h-4 text-slate-500" />
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Healthy Streak: {overview.cloudAutonomyState.consecutiveHealthyCycles} · Mode:{' '}
                {overview.activeTradingMode}
              </div>
            </div>
          </div>

          {/* Policy Controls & Promotion Ladder Actions */}
          <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Autonomous Loop &amp; Fail-Closed Watchdog Policy
                </h2>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  Last Action: {overview.autopilotState.lastActionSummary} · Background 24/7 (Zero Client Dependency, No Restart) · Human Intervention: CASH_TRANSACTIONS_ONLY
                </p>
              </div>

              {isAuthenticated && (
                <div className="flex items-center flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      void handlePolicyPatch({ enabled: !overview.autopilotState.enabled })
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold ${
                      overview.autopilotState.enabled
                        ? 'border-blue-500/45 bg-blue-950/40 text-blue-200'
                        : 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200'
                    }`}
                  >
                    {overview.autopilotState.enabled ? 'Pause Autopilot' : 'Arm Autopilot'}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      void handlePolicyPatch({
                        autoProgressLevelsAndPhases:
                          !overview.cloudAutonomyState.autoProgressLevelsAndPhases,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono ${
                      overview.cloudAutonomyState.autoProgressLevelsAndPhases
                        ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200'
                        : 'atlas-glass-subnode text-slate-300'
                    }`}
                  >
                    Auto-Advance (Paper):{' '}
                    {overview.cloudAutonomyState.autoProgressLevelsAndPhases ? 'ON (24/7)' : 'PAUSED'}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      void handlePolicyPatch({
                        autoExecuteL1Copilot: !overview.cloudAutonomyState.autoExecuteL1Copilot,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono ${
                      overview.cloudAutonomyState.autoExecuteL1Copilot
                        ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200'
                        : 'atlas-glass-subnode text-slate-300'
                    }`}
                  >
                    Auto L1 Co-Pilot:{' '}
                    {overview.cloudAutonomyState.autoExecuteL1Copilot ? 'ON' : 'MANUAL'}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      void handlePolicyPatch({
                        autoVerifyOperationalRunbooks:
                          !overview.cloudAutonomyState.autoVerifyOperationalRunbooks,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono ${
                      overview.cloudAutonomyState.autoVerifyOperationalRunbooks
                        ? 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200'
                        : 'atlas-glass-subnode text-slate-300'
                    }`}
                  >
                    Auto Runbooks:{' '}
                    {overview.cloudAutonomyState.autoVerifyOperationalRunbooks ? 'ON' : 'MANUAL'}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() =>
                      void handlePolicyPatch({
                        autoDemoteOnBreach: !overview.cloudAutonomyState.autoDemoteOnBreach,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-mono text-slate-200"
                  >
                    Auto-Demotion:{' '}
                    {overview.cloudAutonomyState.autoDemoteOnBreach ? 'ARMED' : 'DISABLED'}
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void handleTriggerAutoProgress()}
                    className="px-3 py-1.5 rounded-lg border border-emerald-500/45 bg-emerald-950/50 text-xs font-mono font-semibold text-emerald-200 hover:bg-emerald-900/60"
                  >
                    {actionBusy === 'AUTO_PROGRESS'
                      ? 'Auto-Progressing...'
                      : 'Run Full Auto-Progression'}
                  </button>

                  {overview.posture.nextStageTarget && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void handlePromoteNext()}
                      className="atlas-btn-primary px-3 py-1.5 rounded-lg text-xs font-mono"
                    >
                      Promote -&gt; {overview.posture.nextStageTarget}
                    </button>
                  )}
                </div>
              )}
            </div>

            {overview.dynamicRoadmapProgress && (
              <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3 space-y-2.5 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-200 font-semibold">
                    Autonomous Phase Pipeline (Phases 0–13):{' '}
                    <span className="text-emerald-300">
                      {overview.dynamicRoadmapProgress.overallProgressPct}%
                    </span>{' '}
                    · {overview.dynamicRoadmapProgress.validatedCount}/
                    {overview.dynamicRoadmapProgress.totalPhases} Validated · Runbooks{' '}
                    {overview.dynamicRoadmapProgress.verifiedRunbooksCount}/
                    {overview.dynamicRoadmapProgress.totalRunbooksCount}
                  </span>
                  <span className="text-blue-300">
                    Frontier: {overview.dynamicRoadmapProgress.activePhase.phaseLabel} (
                    {overview.dynamicRoadmapProgress.activePhase.gateStatus})
                  </span>
                </div>

                {overview.cloudAutonomyState.lastAutoProgressionNote && (
                  <div className="text-[11px] text-slate-400">
                    Scheduler Note: {overview.cloudAutonomyState.lastAutoProgressionNote}
                    {overview.cloudAutonomyState.autoProgressionStepsCompleted
                      ? ` · Steps completed: ${overview.cloudAutonomyState.autoProgressionStepsCompleted}`
                      : ''}
                  </div>
                )}

                {overview.releaseGatesSummary && (
                  <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 mt-1">
                    {overview.releaseGatesSummary.gates.map((gate) => (
                      <div
                        key={gate.gateId}
                        className="p-2.5 space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-slate-300 truncate">{gate.gateId.replace('GATE_', '')}</span>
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
                        <div className="text-[10px] text-slate-500 truncate">{gate.title}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {overview.posture.nextStageBlockers.length > 0 && (
              <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3 text-xs font-mono text-slate-400">
                Next-Tier Promotion Blockers ({overview.posture.nextStageTarget}):{' '}
                <span className="text-blue-300">
                  {overview.posture.nextStageBlockers.join(' · ')}
                </span>
              </div>
            )}

            {overview.alwaysOnConfig && (
              <div className="border-t border-slate-300/70 dark:border-slate-700/60 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                <span>
                  Always-On Hosting: minScale={overview.alwaysOnConfig.minScaleRecommended} · CPU Always Allocated=
                  {overview.alwaysOnConfig.cpuThrottlingDisabled ? 'YES' : 'NO'} · Standalone=
                  {overview.alwaysOnConfig.cloudStandaloneMode ? 'ON' : 'OFF'} · K_SERVICE=
                  {overview.alwaysOnConfig.kServiceConfigured
                    ? overview.alwaysOnConfig.kServiceName
                    : 'LOCAL_DEV'}
                </span>
                <span className="text-blue-300">
                  Keepalive: {overview.alwaysOnConfig.livenessEndpoint} ({overview.alwaysOnConfig.schedulerKeepaliveManifest})
                </span>
              </div>
            )}
          </div>

          {/* 24/7 Paper Profit Protection, ATR Ratchet & Dual-Lane Telemetry */}
          {overview.profitProtectionSummary && (
            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    24/7 Paper Profit Protection, ATR Ratchet &amp; Dual-Lane Monitor
                  </h2>
                  <p className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">
                    Active Guard: {overview.profitProtectionSummary.trailMode} ({overview.profitProtectionSummary.confirmationBufferSeconds}s buffer) · Protected Open Lots:{' '}
                    {overview.profitProtectionSummary.protectedLotsCount}/{overview.profitProtectionSummary.openLotsCount}
                  </p>
                </div>

                {isAuthenticated && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() =>
                        void handleSwitchTrailMode(
                          overview.profitProtectionSummary?.trailMode === 'ATR_RATCHET'
                            ? 'FIXED_STOP'
                            : 'ATR_RATCHET'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg atlas-glass-subnode border-blue-500/35 text-xs font-mono font-semibold text-blue-200 disabled:opacity-50"
                    >
                      {actionBusy === 'TRAIL_MODE'
                        ? 'Updating Guard...'
                        : `Mode: ${overview.profitProtectionSummary.trailMode} (Switch)`}
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
                <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">Realized Paper PnL</span>
                    <span
                      className={`text-sm font-bold ${
                        overview.profitProtectionSummary.realizedPnlUsd >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      ${overview.profitProtectionSummary.realizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">Unrealized Paper PnL</span>
                    <span
                      className={`text-sm font-bold ${
                        overview.profitProtectionSummary.unrealizedPnlUsd >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      ${overview.profitProtectionSummary.unrealizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">ATR Ratchets Tightened</span>
                    <span className="text-sm font-bold text-blue-300">
                      {overview.profitProtectionSummary.ratchetsTightenedCount}
                    </span>
                  </div>
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">Bracket TP / SL Exits</span>
                    <span className="text-sm font-bold text-slate-100">
                      {overview.profitProtectionSummary.takeProfitTriggersCount} TP /{' '}
                      {overview.profitProtectionSummary.stopLossTriggersCount} SL
                    </span>
                  </div>
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">Dual-Lane (Micro / LT)</span>
                    <span className="text-sm font-bold text-slate-100">
                      {overview.dualLaneSummary?.microPositionsCount ?? 0}M /{' '}
                      {overview.dualLaneSummary?.longTermPositionsCount ?? 0}LT
                    </span>
                  </div>
                  <div className="p-4 space-y-1">
                    <span className="text-[11px] text-slate-400 block">Dual-Lane Net Float</span>
                    <span
                      className={`text-sm font-bold ${
                        (overview.dualLaneSummary?.combinedFloatingPnlQuote ?? 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      ${(overview.dualLaneSummary?.combinedFloatingPnlQuote ?? 0).toLocaleString()}
                    </span>
                  </div>
                </div>

                {overview.profitProtectionSummary.recentProtectionEvents.length === 0 ? (
                  <div className="px-5 py-3.5 text-xs font-mono text-slate-500">
                    No ATR ratchet tightening or SL/TP bracket exits triggered yet — background worker monitors every 1.2s automatically even while logged out.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                    {overview.profitProtectionSummary.recentProtectionEvents.slice(0, 6).map((ev) => (
                      <div key={ev.id} className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-500/[0.04] transition-colors">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-bold shrink-0 ${
                              ev.action === 'ATR_RATCHET_STOP_TIGHTENED'
                                ? 'text-blue-300'
                                : ev.action === 'PAPER_TAKE_PROFIT_TRIGGERED'
                                ? 'text-emerald-400'
                                : 'text-blue-300'
                            }`}
                          >
                            {ev.action}
                          </span>
                          <span className="text-slate-300 truncate">{ev.details}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                          {ev.timestamp}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* L0 Completion & Governed Progression to L1 */}
          {l0Checklist && (
            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    L0 Shadow Readiness &amp; Governed L1 Progression Checklist
                  </h2>
                  <p className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">
                    {l0Checklist.passedCount}/{l0Checklist.totalCount} verified · Tier {l0Checklist.currentAutonomyLevel} · Live Trading {l0Checklist.liveTradingLocked ? 'LOCKED_SAFE' : 'UNLOCKED'}
                  </p>
                </div>

                {isAuthenticated && overview.autonomyLevel === 'L0_SHADOW_PAPER' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      type="text"
                      value={l0TotpCode}
                      onChange={(e) => setL0TotpCode(e.target.value)}
                      placeholder="Step-Up TOTP (if enrolled)"
                      className="atlas-input px-2.5 py-1.5 text-xs font-mono w-44 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void handleCompleteL0ProgressL1()}
                      className="px-3 py-1.5 rounded-lg border border-emerald-500/45 bg-emerald-950/50 text-xs font-mono font-semibold text-emerald-200 hover:bg-emerald-900/60 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {actionBusy === 'PROGRESS_L1'
                        ? 'Completing L0 & Promoting...'
                        : 'Complete L0 & Progress to L1'}
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                {l0Checklist.items.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-slate-100 font-semibold">{item.title}</div>
                      <div className="text-[11px] text-slate-400 truncate tabular-nums">
                        {item.observed} · Req: {item.required}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-bold tabular-nums ${
                        item.passed ? 'text-emerald-400' : 'text-blue-300'
                      }`}
                    >
                      {item.passed ? 'VERIFIED' : 'PENDING'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* L1 Assisted Co-Pilot Ranked Proposal Queue */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  L1 Assisted Co-Pilot Ranked Proposal Queue (Human Sign-Off Required)
                </h2>
                <p className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">
                  Pending: {overview.l1CopilotSummary?.pendingCount ?? 0} · Approved: {overview.l1CopilotSummary?.approvedCount ?? 0} · Rejected: {overview.l1CopilotSummary?.rejectedCount ?? 0} · Expired: {overview.l1CopilotSummary?.expiredCount ?? 0} · Guardrail: ATR &ge; 1.2x + Friction c/R &le; 10%
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="atlas-segmented-group text-[11px] font-mono">
                  {(['ALL', 'PENDING', 'APPROVED', 'CLOSED'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setCopilotFilter(tab)}
                      className={`px-2 py-1 rounded-md transition-colors ${
                        copilotFilter === tab
                          ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                          : 'text-slate-400 hover:text-slate-100 border border-transparent'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                {isAuthenticated && overview.autonomyLevel !== 'L0_SHADOW_PAPER' && (
                  <>
                    <select
                      aria-label="Co-Pilot Scan Universe"
                      value={copilotScanSymbol}
                      onChange={(e) => setCopilotScanSymbol(e.target.value)}
                      className="atlas-input px-2.5 py-1.5 text-xs font-mono"
                    >
                      <option value="ALL">All Universe (6)</option>
                      <option value="BTC/USD">BTC/USD</option>
                      <option value="ETH/USD">ETH/USD</option>
                      <option value="EUR/USD">EUR/USD</option>
                      <option value="GOLD">GOLD</option>
                      <option value="GBP/USD">GBP/USD</option>
                      <option value="USD/JPY">USD/JPY</option>
                    </select>
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void handleScanL1Candidate()}
                      className="atlas-btn-primary px-3 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {actionBusy === 'COPILOT_SCAN' ? 'Scanning Universe...' : 'Scan & Stage L1 Candidates'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {!overview.l1CopilotSummary || overview.l1CopilotSummary.proposals.length === 0 ? (
              <div className="p-5 text-xs font-mono text-slate-400">
                {overview.autonomyLevel === 'L0_SHADOW_PAPER'
                  ? 'Complete the L0 readiness checklist above to unlock L1 Assisted Co-Pilot candidate staging.'
                  : 'No L1 Co-Pilot proposals staged yet. Click "Scan & Stage L1 Candidates" or wait for the continuous background loop to stage ranked opportunities.'}
              </div>
            ) : (
              (() => {
                const filteredProps = overview.l1CopilotSummary.proposals.filter((p) => {
                  if (copilotFilter === 'PENDING') return p.status === 'PENDING_OPERATOR_SIGNOFF';
                  if (copilotFilter === 'APPROVED') return p.status === 'APPROVED_EXECUTED';
                  if (copilotFilter === 'CLOSED') {
                    return (
                      p.status === 'REJECTED_BY_OPERATOR' ||
                      p.status === 'EXPIRED' ||
                      p.status === 'VETOED_RISK'
                    );
                  }
                  return true;
                });
                if (filteredProps.length === 0) {
                  return (
                    <div className="p-5 text-xs font-mono text-slate-400">
                      No Co-Pilot proposals matching filter {copilotFilter}.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                    {filteredProps.slice(0, 12).map((prop) => {
                      const isPending = prop.status === 'PENDING_OPERATOR_SIGNOFF';
                      const isExpanded = expandedProposalId === prop.proposalId;
                      const draft = overrideDrafts[prop.proposalId] ?? {
                        entryType: prop.entryType,
                        quantity: String(prop.quantity),
                        limitPrice: String(prop.proposedEntryPrice),
                        stopPrice: String(prop.stopPrice),
                        takeProfitPrice: String(prop.takeProfitPrice),
                        note: '',
                      };
                      const updateDraft = (patch: Partial<typeof draft>) => {
                        setOverrideDrafts((prev) => ({
                          ...prev,
                          [prop.proposalId]: { ...draft, ...patch },
                        }));
                      };
                      return (
                        <div key={prop.proposalId} className="px-5 py-3 space-y-2.5">
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap tabular-nums">
                                <span className="font-bold text-blue-300">
                                  Rank {prop.compositeRankScore.toFixed(1)}
                                </span>
                                <span
                                  className={`font-bold ${
                                    prop.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {prop.side} {prop.quantity} {prop.symbol}
                                </span>
                                <span className="text-slate-400">{prop.strategyId}</span>
                                <span className="text-slate-500">
                                  ({prop.proposalId} · ${prop.notionalUsd.toLocaleString()})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                Entry {prop.proposedEntryPrice} ({prop.entryType}) · Stop {prop.stopPrice} ({prop.stopDistanceAtrMultiple}x ATR) · TP {prop.takeProfitPrice} · c/R {(prop.frictionCostRatio * 100).toFixed(1)}% · R={prop.expectedGainR.toFixed(2)} · Conf {prop.confidencePct.toFixed(1)}% · MCDE {prop.mcdeDirectionalState} / SMC {prop.smcBias}
                              </div>
                              {prop.decisionNote && (
                                <div className="text-[11px] text-slate-500 truncate">
                                  {prop.orderId ? `Order ${prop.orderId} (${prop.executionStatus}) · ` : ''}
                                  {prop.decisionNote}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedProposalId(isExpanded ? null : prop.proposalId)
                                }
                                className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-slate-200 hover:border-blue-500/50 text-[11px] whitespace-nowrap shrink-0"
                              >
                                {isExpanded ? 'Hide Dossier' : isPending ? 'Review & Override' : 'Dossier'}
                              </button>
                              {isPending && isAuthenticated ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionBusy !== null}
                                    onClick={() => void handleDecideCopilotProposal(prop, 'APPROVE')}
                                    className="px-2.5 py-1.5 rounded-lg border border-emerald-500/45 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                                  >
                                    Approve &amp; Execute
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusy !== null}
                                    onClick={() => void handleDecideCopilotProposal(prop, 'REJECT')}
                                    className="px-2.5 py-1.5 rounded-lg border border-rose-500/45 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`font-bold ${
                                    prop.status === 'APPROVED_EXECUTED'
                                      ? 'text-emerald-400'
                                      : prop.status === 'PENDING_OPERATOR_SIGNOFF'
                                      ? 'text-blue-300'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {prop.status}
                                </span>
                              )}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="mt-1 pt-3 border-t border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] px-3 py-3 rounded-lg space-y-3 text-[11px]">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
                                <div>
                                  <span className="text-slate-500 block">CIEE Dossier</span>
                                  <span className="text-blue-300 font-semibold">{prop.dossierId}</span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">Regime &amp; Edge</span>
                                  <span className="text-slate-200">
                                    {prop.regime} · +{prop.expectedNetEdgeBps} bps
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">Fundamental Gate</span>
                                  <span className="text-slate-200">{prop.fundamentalAlignment}</span>
                                </div>
                                <div>
                                  <span className="text-slate-500 block">TTL / Signed By</span>
                                  <span className="text-slate-200">
                                    {prop.decidedByEmail ?? `Exp ${prop.expiresAtUtc.slice(11, 19)} UTC`}
                                  </span>
                                </div>
                              </div>

                              <div className="text-slate-400">
                                <span className="text-slate-500">Provenance SHA-256:</span>{' '}
                                <span className="text-slate-300 break-all">{prop.provenanceHash}</span>
                              </div>

                              {prop.invalidationConditions.length > 0 && (
                                <div className="text-slate-400">
                                  <span className="text-slate-500">Invalidation Criteria:</span>{' '}
                                  {prop.invalidationConditions.join(' · ')}
                                </div>
                              )}

                              {isPending && isAuthenticated && (
                                <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2.5">
                                  <div>
                                    <label className="text-slate-400 block mb-1">Order Type</label>
                                    <select
                                      value={draft.entryType}
                                      onChange={(e) =>
                                        updateDraft({
                                          entryType: e.target.value === 'MARKET' ? 'MARKET' : 'LIMIT',
                                        })
                                      }
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                                    >
                                      <option value="LIMIT">LIMIT</option>
                                      <option value="MARKET">MARKET</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="text-slate-400 block mb-1">Quantity</label>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={draft.quantity}
                                      onChange={(e) => updateDraft({ quantity: e.target.value })}
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-slate-400 block mb-1">
                                      {draft.entryType === 'LIMIT' ? 'Limit Price' : 'Market Mark'}
                                    </label>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      disabled={draft.entryType !== 'LIMIT'}
                                      value={draft.limitPrice}
                                      onChange={(e) => updateDraft({ limitPrice: e.target.value })}
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg tabular-nums disabled:opacity-50"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-slate-400 block mb-1">
                                      Stop (&ge; 1.2x ATR)
                                    </label>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={draft.stopPrice}
                                      onChange={(e) => updateDraft({ stopPrice: e.target.value })}
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-slate-400 block mb-1">Take Profit</label>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={draft.takeProfitPrice}
                                      onChange={(e) =>
                                        updateDraft({ takeProfitPrice: e.target.value })
                                      }
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-slate-400 block mb-1">Sign-Off Note</label>
                                    <input
                                      type="text"
                                      maxLength={240}
                                      value={draft.note}
                                      onChange={(e) => updateDraft({ note: e.target.value })}
                                      placeholder="Operator rationale"
                                      className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </div>

          {/* L1 Operational Readiness & Governed L2 Progression Checklist */}
          {l1Checklist && (
            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    L1 Assisted Co-Pilot Readiness &amp; Governed L2 Progression Checklist
                  </h2>
                  <p className="text-xs font-mono text-slate-400 mt-0.5 tabular-nums">
                    {l1Checklist.passedCount}/{l1Checklist.totalCount} verified · Tier {l1Checklist.currentAutonomyLevel} -&gt; {l1Checklist.targetAutonomyLevel} · Live Trading {l1Checklist.liveTradingLocked ? 'LOCKED_SAFE' : 'UNLOCKED'}
                  </p>
                </div>

                {isAuthenticated && overview.autonomyLevel === 'L1_ASSISTED_COPILOT' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      type="text"
                      value={l1TotpCode}
                      onChange={(e) => setL1TotpCode(e.target.value)}
                      placeholder="Step-Up TOTP (if enrolled)"
                      className="atlas-input px-2.5 py-1.5 text-xs font-mono w-44 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void handleCompleteL1ProgressL2()}
                      className="atlas-btn-primary px-3 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {actionBusy === 'PROGRESS_L2'
                        ? 'Graduating to L2...'
                        : 'Graduate L1 -> L2 Guarded Auto'}
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                {l1Checklist.items.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-slate-100 font-semibold">{item.title}</div>
                      <div className="text-[11px] text-slate-400 truncate tabular-nums">
                        {item.observed} · Req: {item.required}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-bold tabular-nums ${
                        item.passed ? 'text-emerald-400' : 'text-blue-300'
                      }`}
                    >
                      {item.passed ? 'VERIFIED' : 'PENDING'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* L3 Supervised Live Micro-Capital Readiness & Dry-Run Preflight */}
          <L3SupervisedLivePanel
            checklist={l3Checklist}
            selfEvolution={{
              enabled:
                overview.cloudAutonomyState.autoProgressLevelsAndPhases &&
                overview.cloudAutonomyState.selfEvolutionEnabled !== false,
              readinessPct:
                overview.cloudAutonomyState.lastL3ReadinessPct ??
                (l3Checklist
                  ? Math.round(
                      (l3Checklist.passedCount / Math.max(1, l3Checklist.totalCount)) * 100
                    )
                  : 0),
              lastCheckedAtUtc: overview.cloudAutonomyState.lastL3ReadinessAtUtc ?? null,
              lastPreflightVerdict: overview.cloudAutonomyState.lastL3PreflightVerdict ?? null,
              proposalStagedAtUtc:
                overview.cloudAutonomyState.l3ReadinessProposalStagedAtUtc ?? null,
              autoDriftReconciliationsCount:
                overview.cloudAutonomyState.autoDriftReconciliationsCount ?? 0,
            }}
            isAuthenticated={isAuthenticated}
            onChecklistUpdated={setL3Checklist}
            onStatusMessage={(msg) => {
              setStatusNotice(msg);
              setErrorMsg(null);
            }}
            onErrorMessage={(msg) => setErrorMsg(msg)}
            onAttemptPromotion={handleCheckL3PromotionGate}
            promotionBusy={actionBusy === 'PROMOTE_L3'}
          />

          {/* 5-Pillar Causal Attribution & Decision Scorecard */}
          <CausalDecisionScorecardPanel
            scorecard={causalScorecard}
            isAuthenticated={isAuthenticated}
            onScorecardUpdated={setCausalScorecard}
            onStatusMessage={(msg) => {
              setStatusNotice(msg);
              setErrorMsg(null);
            }}
            onErrorMessage={(msg) => setErrorMsg(msg)}
          />

          {/* Progressive Autonomy Ladder L0-L5 */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Progressive Autonomy Governance Matrix (L0-L5)
              </h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                EAT {overview.serverTimeEatIso}
              </span>
            </div>
            <AutonomyLadderDiagram
              currentLevel={overview.autonomyLevel}
              liveTradingLocked={overview.posture.liveExecutionLocked}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-400 bg-slate-500/[0.04]">
                    <th className="py-2.5 px-4 whitespace-nowrap">Tier</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Capital Scope</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Human Intervention</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Risk Guardian Gates</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.posture.stageCatalog.map((stage) => {
                    const isCurrent = stage.level === overview.autonomyLevel;
                    const lockedByEnv =
                      stage.liveCapitalAllowed && overview.posture.liveExecutionLocked;
                    return (
                      <tr
                        key={stage.level}
                        className={`border-b border-slate-300/70 dark:border-slate-700/60 hover:bg-slate-500/[0.04] ${
                          isCurrent ? 'bg-blue-500/[0.08] text-slate-100' : 'text-slate-300'
                        }`}
                      >
                        <td className="py-2.5 px-4 whitespace-nowrap font-semibold">
                          {stage.tierCode} · {stage.title}
                        </td>
                        <td className="py-2.5 px-4">{stage.capitalScope}</td>
                        <td className="py-2.5 px-4 text-slate-400">
                          {stage.humanInterventionPolicy}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400">{stage.riskGuardianGates}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {isCurrent ? (
                            <span className="text-blue-300 font-bold">ACTIVE</span>
                          ) : lockedByEnv ? (
                            <span className="text-slate-500">ENV_LOCKED</span>
                          ) : (
                            <span className="text-slate-400">ELIGIBLE</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Closed-Loop MCDE + Pure Price Action Telemetry */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Autonomous Closed-Loop MCDE &amp; SMC Intelligence Feed
              </h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {overview.mcdeSnapshots.length} active symbol envelope(s)
              </span>
            </div>
            {overview.mcdeSnapshots.length === 0 ? (
              <div className="p-5 text-xs font-mono text-slate-400">
                No autonomous MCDE snapshots recorded yet. Run a supervised cycle or wait for the 6s continuous loop tick.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-400 bg-slate-500/[0.04]">
                      <th className="py-2.5 px-4 whitespace-nowrap">Symbol</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">MCDE State</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Archetype</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">ATR(14)</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">SMC Bias</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Direction</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Conf</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Risk Gate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.mcdeSnapshots.map((row) => (
                      <tr key={row.symbol} className="border-b border-slate-300/70 dark:border-slate-700/60 hover:bg-slate-500/[0.04] text-slate-200">
                        <td className="py-2.5 px-4 font-semibold">{row.symbol}</td>
                        <td className="py-2.5 px-4">{row.directionalState}</td>
                        <td className="py-2.5 px-4 text-slate-400">{row.archetype}</td>
                        <td className="py-2.5 px-4">{row.atr14.toFixed(4)}</td>
                        <td className="py-2.5 px-4 text-slate-400">{row.smcBias}</td>
                        <td
                          className={`py-2.5 px-4 font-semibold ${
                            row.compositeDirection === 'BUY'
                              ? 'text-emerald-400'
                              : row.compositeDirection === 'SELL'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.compositeDirection}
                        </td>
                        <td className="py-2.5 px-4">{(row.compositeConfidence * 100).toFixed(1)}%</td>
                        <td className="py-2.5 px-4">
                          {!row.dataIntegrityPassed ? (
                            <span className="text-rose-400">QUARANTINED</span>
                          ) : row.exhaustionVetoActive ? (
                            <span className="text-blue-300">EXHAUSTION_VETO</span>
                          ) : (
                            <span className="text-emerald-400">CLEAR</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Firestore Cloud Telemetry Stream & Recent Audits */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  Cloud Firestore Telemetry &amp; Co-Pilot Stream
                </h2>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {firebaseUser
                    ? `Connected · ${cloudCopilotRecords.length} L1 ledger doc(s)`
                    : 'Sign in with Google to sync'}
                </span>
              </div>
              {cloudTelemetry.length === 0 ? (
                <div className="p-5 text-xs font-mono text-slate-400">
                  {firebaseUser
                    ? 'No telemetry points persisted yet. Click Sync to Firestore to write a verified record.'
                    : 'Sign in via Firebase Google Auth to persist and stream cloud telemetry to users/{uid}/telemetry.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  {cloudTelemetry.slice(0, 8).map((pt) => (
                    <div key={pt.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-slate-200 truncate">{pt.metricName}</span>
                      <span className="text-blue-300 shrink-0">{pt.value}</span>
                      <span className="text-slate-500 shrink-0">{pt.plane}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  Recent Watchdog &amp; Autonomy Audits
                </h2>
                <span className="text-xs font-mono text-slate-400">SHA-256 Ledger</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                {overview.recentAudits.slice(0, 6).map((aud) => (
                  <div key={aud.id} className="px-5 py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between text-slate-200">
                      <span className="font-semibold">{aud.action}</span>
                      <span className="text-slate-500 tabular-nums">{aud.timestamp}</span>
                    </div>
                    <div className="text-slate-400 truncate">{aud.details}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
