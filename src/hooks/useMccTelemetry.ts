import { useCallback, useEffect, useState } from 'react';
import { useOptionalAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
  type FinancialPeriodFilter,
  type MasterScreenObjectiveConfig,
  type MccCommandRecord,
  type MccCommandType,
  type MccOperatingMode,
} from '../domain/mccTelemetry';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import type { AtlasCeiSnapshot, CeiStressScenarioKey } from '../domain/atlasCeiIntelligence';
import type {
  AaciAgentDefinition,
  AaciAgentId,
  AaciAgentTaskRecord,
  AaciCommandOutcomeRecord,
  AaciComponentRegistryEntry,
  AaciDensityMode,
  AaciFeedbackMetrics,
  AaciInterfaceContextState,
  AaciNaturalLanguageResponse,
  AaciPredictiveAlert,
  AaciRecommendation,
  AaciSituationAssessment,
} from '../domain/aaciContracts';
import type {
  AaciSupervisorBriefing,
  AaciSupervisorHealthSummary,
} from '../domain/intelligenceEngines/aaci/aaciOutputs';
import type {
  AdaptiveLearningMemory,
  OwnerEscalationItem,
  SelfInterrogationCycleRecord,
} from '../domain/autonomousInterrogationEngine';

export interface SelfInterrogationClientProjection {
  latestCycle: SelfInterrogationCycleRecord | null;
  recentCycles: SelfInterrogationCycleRecord[];
  pendingEscalations: OwnerEscalationItem[];
  resolvedEscalations: OwnerEscalationItem[];
  learningMemory: AdaptiveLearningMemory;
  lastCycleAtUtc: string | null;
  lastVerificationSummary: string;
  hardLockInvariants: {
    liveTradingEnabled: false;
    liveTradingLockBadge: string;
    noSelfPromotion: true;
    noSafetyLockRemoval: true;
    riskGuardianIndependent: true;
    interventionPolicy: string;
  };
}

export interface AaciSupervisorReport {
  summary: AaciSupervisorHealthSummary;
  briefing: AaciSupervisorBriefing;
  metrics: Record<string, unknown>;
  probesHealthy: boolean;
  degradedProbes: string[];
  aaciSnapshotId: string;
  activeAlertsCount: number;
}

export interface AaciStatusSnapshot {
  interfaceState?: {
    contextState: AaciInterfaceContextState;
    recommendedDensity: AaciDensityMode;
    effectiveDensity: AaciDensityMode;
    reason: string;
  };
  userPreferences?: { densityOverride: AaciDensityMode | null } | null;
  situations: AaciSituationAssessment[];
  predictiveAlerts: AaciPredictiveAlert[];
  recommendations: AaciRecommendation[];
  agents: AaciAgentDefinition[];
  agentTasks: AaciAgentTaskRecord[];
  commands: AaciCommandOutcomeRecord[];
  feedbackMetrics: AaciFeedbackMetrics | null;
  componentRegistry: AaciComponentRegistryEntry[];
  selfInterrogation?: SelfInterrogationClientProjection | null;
}

export interface UseMccTelemetryOptions {
  symbol: string;
  timeframe: MarketTimeframe;
  operatingMode?: MccOperatingMode;
  period?: FinancialPeriodFilter;
  accountScope?: string;
  customFromUtc?: string;
  customToUtc?: string;
  eventFilters?: {
    domain: string;
    severity: string;
    outcome: string;
    operatingMode: string;
    search: string;
  };
  pollIntervalMs?: number;
  includeAaci?: boolean;
}

export function useMccTelemetry({
  symbol,
  timeframe,
  operatingMode = 'PAPER',
  period = 'ALL_TIME',
  accountScope = 'ALL_ACCOUNTS',
  customFromUtc = '',
  customToUtc = '',
  eventFilters = {
    domain: 'ALL',
    severity: 'ALL',
    outcome: 'ALL',
    operatingMode: 'ALL',
    search: '',
  },
  pollIntervalMs = 3000,
  includeAaci = false,
}: UseMccTelemetryOptions) {
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.isAuthenticated ?? false;
  const openAuthModal = auth?.openAuthModal ?? (() => {});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [projection, setProjection] = useState<any>(null);
  const [aaciStatus, setAaciStatus] = useState<AaciStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [commandTracker, setCommandTracker] = useState<MccCommandRecord[]>([]);
  const [benchmarkRunning, setBenchmarkRunning] = useState<boolean>(false);
  const [nlBusy, setNlBusy] = useState<boolean>(false);
  const [nlLastResponse, setNlLastResponse] = useState<AaciNaturalLanguageResponse | null>(null);
  const [ceiOverride, setCeiOverride] = useState<AtlasCeiSnapshot | null>(null);
  const [activeCeiStress, setActiveCeiStress] = useState<CeiStressScenarioKey | null>(null);
  const [ceiStressBusy, setCeiStressBusy] = useState<boolean>(false);
  const [supervisorReport, setSupervisorReport] = useState<AaciSupervisorReport | null>(null);
  const [supervisorBusy, setSupervisorBusy] = useState<boolean>(false);
  const [interrogationBusy, setInterrogationBusy] = useState<boolean>(false);
  const [selfInterrogationOverride, setSelfInterrogationOverride] =
    useState<SelfInterrogationClientProjection | null>(null);

  const fetchProjection = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        symbol,
        timeframe,
        period,
        accountScope,
        operatingMode,
        eventDomain: eventFilters.domain,
        eventSeverity: eventFilters.severity,
        eventOutcome: eventFilters.outcome,
        search: eventFilters.search,
      });
      if (period === 'CUSTOM' && customFromUtc) qs.set('customFromUtc', customFromUtc);
      if (period === 'CUSTOM' && customToUtc) qs.set('customToUtc', customToUtc);

      if (isAuthenticated) {
        const [res, aaciRes, supRes] = await Promise.all([
          authorizedFetch(`/api/mcc/projection?${qs.toString()}`),
          includeAaci
            ? authorizedFetch(
                `/api/aaci/status?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(
                  timeframe
                )}&operatingMode=${encodeURIComponent(operatingMode)}`
              )
            : Promise.resolve(null),
          includeAaci
            ? authorizedFetch(`/api/aaci/supervisor?symbol=${encodeURIComponent(symbol)}`)
            : Promise.resolve(null),
        ]);
        const data = await safeParseJson<{ success?: boolean; projection?: unknown; reason?: string }>(res);
        if (aaciRes && aaciRes.ok) {
          const aaciJson = await safeParseJson<Record<string, unknown>>(aaciRes);
          if (aaciJson.success) {
            setAaciStatus({
              interfaceState: aaciJson.interfaceState as AaciStatusSnapshot['interfaceState'],
              userPreferences: aaciJson.userPreferences as AaciStatusSnapshot['userPreferences'],
              situations: (aaciJson.situations as AaciSituationAssessment[]) ?? [],
              predictiveAlerts: (aaciJson.predictiveAlerts as AaciPredictiveAlert[]) ?? [],
              recommendations: (aaciJson.recommendations as AaciRecommendation[]) ?? [],
              agents: (aaciJson.agents as AaciAgentDefinition[]) ?? [],
              agentTasks: (aaciJson.agentTasks as AaciAgentTaskRecord[]) ?? [],
              commands: (aaciJson.commands as AaciCommandOutcomeRecord[]) ?? [],
              feedbackMetrics: (aaciJson.feedbackMetrics as AaciFeedbackMetrics | null) ?? null,
              componentRegistry: (aaciJson.componentRegistry as AaciComponentRegistryEntry[]) ?? [],
              selfInterrogation:
                (aaciJson.selfInterrogation as SelfInterrogationClientProjection | null) ?? null,
            });
            if (aaciJson.selfInterrogation) {
              setSelfInterrogationOverride(null);
            }
          }
        }
        if (supRes && supRes.ok) {
          const supJson = await safeParseJson<{ success?: boolean; report?: AaciSupervisorReport }>(supRes);
          if (supJson.success && supJson.report) {
            setSupervisorReport(supJson.report);
          }
        }
        if (res.ok && data.success && data.projection) {
          setProjection(data.projection);
          setLoadError(null);
          return;
        }
      }

      const pubRes = await fetch(`/api/mcc/public-telemetry?${qs.toString()}`);
      const pubData = await safeParseJson(pubRes);
      if (pubRes.ok && pubData.success) {
        setProjection({
          generatedAtUtc: pubData.generatedAtUtc,
          generatedAtEat: pubData.generatedAtEat,
          systemStrip: pubData.systemStrip,
          autopilot: pubData.autopilot ?? null,
          financialLedger: null,
          marketIntelligence: pubData.marketIntelligence,
          mathematicalIntelligence: pubData.mathematicalIntelligence,
          strategyIntelligence: pubData.strategyIntelligence,
          riskGuardian: {
            gates: [],
            limits: null,
            kellyComparison: null,
            cvar99Pct: 0,
            marginUtilizationPct: 0,
            capitalAtRiskUsd: 0,
            capitalAtRiskUgx: 0,
            macroAndShockGuard: pubData.macroAndShockGuard,
            stopAndTrailingPolicy: {
              stopAtrMultiplier: 1.5,
              trailingActivationR: 1.0,
              maxCostRatioCr: 0.1,
              subHourlyBlockedInLive: true,
            },
            killSwitchFsm: null,
            activeGrants: [],
            recentRejections: [],
            orderFsms: [],
            isolatedReplay: pubData.isolatedReplay,
            commandsHistory: [],
          },
          eventIntelligence: {
            events: [],
            totalRetained: 0,
            filteredCount: 0,
            integrity: null,
          },
          benchmarks: pubData.benchmarks,
          readinessGates: pubData.readinessGates,
          masterScreenConfig: pubData.masterScreenConfig ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
          atrRatchetLock: pubData.atrRatchetLock,
          annualProfitObjective: pubData.annualProfitObjectiveMeta,
        });
        setLoadError(null);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to refresh telemetry projection.');
    } finally {
      setLoading(false);
    }
  }, [
    isAuthenticated,
    symbol,
    timeframe,
    period,
    accountScope,
    operatingMode,
    customFromUtc,
    customToUtc,
    eventFilters.domain,
    eventFilters.severity,
    eventFilters.outcome,
    eventFilters.search,
    includeAaci,
  ]);

  useEffect(() => {
    void fetchProjection();
    if (pollIntervalMs <= 0) return;
    const timer = setInterval(() => {
      void fetchProjection();
    }, pollIntervalMs);
    return () => clearInterval(timer);
  }, [fetchProjection, pollIntervalMs]);

  const dispatchCommand = useCallback(
    async (
      commandType: MccCommandType,
      payload: Record<string, unknown> = {}
    ): Promise<MccCommandRecord | null> => {
      if (!isAuthenticated) {
        openAuthModal('SIGN_IN');
        return null;
      }
      const nowUtc = new Date().toISOString();
      const pendingId = `LOCAL-${Date.now()}`;
      const idempotencyKey = `${commandType}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const optimisticAccepted: MccCommandRecord = {
        commandId: pendingId,
        commandType,
        idempotencyKey,
        correlationId: `CORR-${pendingId}`,
        actorId: 'OPERATOR',
        actorRole: 'PENDING_AUTH',
        operatingMode,
        state: 'COMMAND_ACCEPTED',
        acceptedAtUtc: nowUtc,
        acceptedAtEat: nowUtc,
        updatedAtUtc: nowUtc,
        payload,
        history: [
          { state: 'COMMAND_ACCEPTED', atUtc: nowUtc, detail: 'Dispatching to backend Command Bus...' },
        ],
      };
      setCommandTracker((prev) => [optimisticAccepted, ...prev.slice(0, 9)]);

      try {
        const res = await authorizedFetch('/api/mcc/commands', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commandType,
            idempotencyKey,
            operatingMode,
            payload,
          }),
        });
        const data = await safeParseJson<{
          command?: MccCommandRecord;
          reason?: string;
          error?: string;
        }>(res);
        if (data.command) {
          setCommandTracker((prev) => [
            data.command!,
            ...prev.filter((c) => c.commandId !== pendingId).slice(0, 9),
          ]);
          await fetchProjection();
          return data.command;
        }
        const rejected: MccCommandRecord = {
          ...optimisticAccepted,
          state: 'COMMAND_REJECTED',
          errorCode: data.error || `HTTP_${res.status}`,
          errorReason: data.reason || 'Command rejected by server',
        };
        setCommandTracker((prev) => prev.map((c) => (c.commandId === pendingId ? rejected : c)));
        await fetchProjection();
        return rejected;
      } catch (err) {
        const unknownCmd: MccCommandRecord = {
          ...optimisticAccepted,
          state: 'COMMAND_OUTCOME_UNKNOWN',
          errorCode: 'NETWORK_ERROR',
          errorReason:
            err instanceof Error ? err.message : 'Connection interrupted before confirmation',
        };
        setCommandTracker((prev) => prev.map((c) => (c.commandId === pendingId ? unknownCmd : c)));
        return unknownCmd;
      }
    },
    [isAuthenticated, openAuthModal, operatingMode, fetchProjection]
  );

  const handleRunBenchmarkSweep = useCallback(async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBenchmarkRunning(true);
    try {
      await authorizedFetch('/api/mcc/benchmarks?measureReplay=1');
      await fetchProjection();
    } finally {
      setBenchmarkRunning(false);
    }
  }, [isAuthenticated, openAuthModal, fetchProjection]);

  const handleAaciQuery = useCallback(
    async (query: string): Promise<AaciNaturalLanguageResponse | null> => {
      if (!isAuthenticated) {
        openAuthModal('SIGN_IN');
        return null;
      }
      setNlBusy(true);
      try {
        const res = await authorizedFetch('/api/aaci/questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            symbol,
            timeframe,
            operatingMode,
          }),
        });
        const data = await safeParseJson<{ response?: AaciNaturalLanguageResponse }>(res);
        if (data.response) {
          setNlLastResponse(data.response);
          await fetchProjection();
          return data.response;
        }
        return null;
      } finally {
        setNlBusy(false);
      }
    },
    [isAuthenticated, openAuthModal, symbol, timeframe, operatingMode, fetchProjection]
  );

  const handleAaciApproveCommand = useCallback(
    async (commandId: string, operationDigest: string) => {
      const res = await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationDigest, reason: 'Operator approved via Command & Control Panel' }),
      });
      const data = await safeParseJson<{ command?: AaciCommandOutcomeRecord }>(res);
      if (data.command && nlLastResponse?.proposedCommand?.commandId === commandId) {
        setNlLastResponse((prev) => (prev ? { ...prev, proposedCommand: data.command! } : prev));
      }
      await fetchProjection();
    },
    [nlLastResponse?.proposedCommand?.commandId, fetchProjection]
  );

  const handleAaciRejectCommand = useCallback(
    async (commandId: string) => {
      const res = await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Rejected by operator in Command & Control Panel' }),
      });
      const data = await safeParseJson<{ command?: AaciCommandOutcomeRecord }>(res);
      if (data.command && nlLastResponse?.proposedCommand?.commandId === commandId) {
        setNlLastResponse((prev) => (prev ? { ...prev, proposedCommand: data.command! } : prev));
      }
      await fetchProjection();
    },
    [nlLastResponse?.proposedCommand?.commandId, fetchProjection]
  );

  const handleAaciReconcileCommand = useCallback(
    async (commandId: string) => {
      await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      await fetchProjection();
    },
    [fetchProjection]
  );

  const handleAaciRecommendationDecision = useCallback(
    async (recommendationId: string, decision: 'ACCEPTED' | 'REJECTED') => {
      await authorizedFetch(
        `/api/aaci/recommendations/${encodeURIComponent(recommendationId)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        }
      );
      await fetchProjection();
    },
    [fetchProjection]
  );

  const handleAaciRunAgentTask = useCallback(
    async (agentId: AaciAgentId, objective: string) => {
      await authorizedFetch(`/api/aaci/agents/${encodeURIComponent(agentId)}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objective, symbol }),
      });
      await fetchProjection();
    },
    [symbol, fetchProjection]
  );

  const handleAaciFeedback = useCallback(
    async (
      targetType: 'ALERT' | 'RECOMMENDATION' | 'DIAGNOSTIC' | 'NL_RESPONSE' | 'AGENT_TASK',
      targetId: string,
      verdict: 'USEFUL' | 'NOT_USEFUL' | 'FALSE_POSITIVE' | 'MISSED_INCIDENT' | 'USER_CORRECTED'
    ) => {
      await authorizedFetch('/api/aaci/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId, verdict }),
      });
      await fetchProjection();
    },
    [fetchProjection]
  );

  const handleSetDensityPreference = useCallback(
    async (densityOverride: AaciDensityMode | null) => {
      if (!isAuthenticated) {
        openAuthModal('SIGN_IN');
        return;
      }
      await authorizedFetch('/api/aaci/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ densityOverride }),
      });
      await fetchProjection();
    },
    [isAuthenticated, openAuthModal, fetchProjection]
  );

  const handleSimulateCeiStress = useCallback(
    async (scenarioId: CeiStressScenarioKey | null) => {
      if (!scenarioId) {
        setActiveCeiStress(null);
        setCeiOverride(null);
        return;
      }
      setCeiStressBusy(true);
      try {
        const res = await authorizedFetch('/api/mcc/cei/stress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol,
            timeframe,
            scenarioId,
          }),
        });
        const data = await safeParseJson<{ success?: boolean; cei?: AtlasCeiSnapshot }>(res);
        if (res.ok && data.success && data.cei) {
          setActiveCeiStress(scenarioId);
          setCeiOverride(data.cei);
        }
      } finally {
        setCeiStressBusy(false);
      }
    },
    [symbol, timeframe]
  );

  const handleRunSupervisorSweep = useCallback(
    async (includeAiBriefing: boolean = false): Promise<AaciSupervisorReport | null> => {
      if (!isAuthenticated) {
        openAuthModal('SIGN_IN');
        return null;
      }
      setSupervisorBusy(true);
      try {
        const res = await authorizedFetch('/api/aaci/supervisor/sweep', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol, includeAiBriefing }),
        });
        const data = await safeParseJson<{ success?: boolean; report?: AaciSupervisorReport }>(res);
        if (res.ok && data.success && data.report) {
          setSupervisorReport(data.report);
          return data.report;
        }
        return null;
      } finally {
        setSupervisorBusy(false);
      }
    },
    [isAuthenticated, openAuthModal, symbol]
  );

  const handleRunInterrogationCycle = useCallback(async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return null;
    }
    setInterrogationBusy(true);
    try {
      const res = await authorizedFetch('/api/aaci/interrogation/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        interrogation?: SelfInterrogationClientProjection;
      }>(res);
      if (res.ok && data.success && data.interrogation) {
        setSelfInterrogationOverride(data.interrogation);
        await fetchProjection();
        return data.interrogation;
      }
      return null;
    } finally {
      setInterrogationBusy(false);
    }
  }, [isAuthenticated, openAuthModal, symbol, timeframe, fetchProjection]);

  const handleResolveEscalation = useCallback(
    async (escalationId: string, decision: 'ACKNOWLEDGE' | 'RESOLVE', note?: string) => {
      if (!isAuthenticated) {
        openAuthModal('SIGN_IN');
        return;
      }
      setInterrogationBusy(true);
      try {
        const res = await authorizedFetch(
          `/api/aaci/escalations/${encodeURIComponent(escalationId)}/resolve`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ decision, note }),
          }
        );
        const data = await safeParseJson<{
          success?: boolean;
          interrogation?: SelfInterrogationClientProjection;
        }>(res);
        if (res.ok && data.success && data.interrogation) {
          setSelfInterrogationOverride(data.interrogation);
          await fetchProjection();
        }
      } finally {
        setInterrogationBusy(false);
      }
    },
    [isAuthenticated, openAuthModal, fetchProjection]
  );

  const masterCfg: MasterScreenObjectiveConfig =
    projection?.masterScreenConfig ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG;
  const effectiveDensity: AaciDensityMode =
    aaciStatus?.interfaceState?.effectiveDensity ?? 'STANDARD';
  const effectiveCei: AtlasCeiSnapshot | null =
    ceiOverride ?? projection?.riskGuardian?.capitalExposureIntelligence ?? null;
  const selfInterrogation: SelfInterrogationClientProjection | null =
    selfInterrogationOverride ??
    aaciStatus?.selfInterrogation ??
    projection?.autonomousInterrogation ??
    null;

  return {
    projection,
    aaciStatus,
    selfInterrogation,
    effectiveDensity,
    effectiveCei,
    loading,
    loadError,
    masterCfg,
    commandTracker,
    benchmarkRunning,
    nlBusy,
    nlLastResponse,
    ceiOverride,
    activeCeiStress,
    ceiStressBusy,
    supervisorReport,
    supervisorBusy,
    interrogationBusy,
    fetchProjection,
    dispatchCommand,
    handleRunBenchmarkSweep,
    handleAaciQuery,
    handleAaciApproveCommand,
    handleAaciRejectCommand,
    handleAaciReconcileCommand,
    handleAaciRecommendationDecision,
    handleAaciRunAgentTask,
    handleAaciFeedback,
    handleSetDensityPreference,
    handleSimulateCeiStress,
    handleRunSupervisorSweep,
    handleRunInterrogationCycle,
    handleResolveEscalation,
  };
}
