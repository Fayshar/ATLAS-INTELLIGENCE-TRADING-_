import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MarketAsset, DeskTab } from '../types/atlas';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import {
  evaluateDecomposedHealthDomains,
  type InvestigationRequest,
  type OperationalLayerId,
} from '../domain/architectureGovernanceContracts';
import {
  type AnnualProfitTargetProjection,
  type AtrRatchetLockProjection,
  type CashTransactionChannel,
  type CashTransactionCurrency,
  type CashTransactionRecord,
  type CashTransactionType,
  DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
  type FinancialPeriodFilter,
  type MasterScreenObjectiveConfig,
  type MccCommandRecord,
  type MccCommandType,
  type MccOperatingMode,
  type ResearchComparisonMode,
  type TrailLockMode,
} from '../domain/mccTelemetry';
import { authorizedFetch, getActiveAuthToken, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { MccMarketChart } from './mcc/MccMarketChart';
import { MccEventFeedPanel } from './mcc/MccEventFeedPanel';
import { CapitalExposureWorkspace } from './CapitalExposureWorkspace';
import { SoiSmcWorkspacePanel } from './SoiSmcWorkspacePanel';
import { AaciNaturalLanguageBar } from './aaci/AaciNaturalLanguageBar';
import { AaciWhatMattersNow } from './aaci/AaciWhatMattersNow';
import { AaciAgentActivityPanel } from './aaci/AaciAgentActivityPanel';
import { DashboardEvolutionHubView } from './DashboardEvolutionHubView';
import { PipelineArchitectureCanvas } from './PipelineArchitectureCanvas';
import type { DashboardSpec } from '../domain/dashboardRegistry';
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
import {
  Activity,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Bot,
  CheckCircle2,
  Compass,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Terminal,
  Wallet,
} from 'lucide-react';

interface MasterCommandCentreProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  timeframe: MarketTimeframe;
  onTimeframeChange: (tf: MarketTimeframe) => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  deckViewTrigger?: { key?: string; ts: number } | null;
  onSelectDashboard?: (spec: DashboardSpec) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  onNavigateTab?: (tab: DeskTab) => void;
}

const PERIOD_OPTIONS: Array<{ id: FinancialPeriodFilter; label: string }> = [
  { id: 'MINUTE', label: '1m' },
  { id: 'HOUR', label: '1h' },
  { id: 'DAY', label: '1D' },
  { id: 'WEEK', label: '1W' },
  { id: 'MONTH', label: '1M' },
  { id: 'YEAR', label: '1Y' },
  { id: 'ALL_TIME', label: 'All' },
  { id: 'CUSTOM', label: 'Custom' },
];

const REPLAY_SPEEDS = [1, 2, 5, 10, 25, 50, 100] as const;

function fmtUsd(val: number): string {
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtUgx(val: number): string {
  const sign = val < 0 ? '-' : '';
  return `${sign}UGX ${Math.abs(Math.round(val)).toLocaleString()}`;
}

function formatMacroCountdown(scheduledAtUtc: string | undefined, nowMs: number): string | null {
  if (!scheduledAtUtc) return null;
  const targetMs = Date.parse(scheduledAtUtc);
  if (!Number.isFinite(targetMs)) return null;
  const deltaSec = Math.round((targetMs - nowMs) / 1000);
  const absSec = Math.abs(deltaSec);
  const hrs = String(Math.floor(absSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((absSec % 3600) / 60)).padStart(2, '0');
  const secs = String(absSec % 60).padStart(2, '0');
  return deltaSec >= 0 ? `T-${hrs}:${mins}:${secs}` : `ACTIVE +${hrs}:${mins}:${secs}`;
}

type MccDeckView =
  | 'ALL'
  | 'CAPITAL_TREASURY'
  | 'MARKET_ANALYTICS'
  | 'RISK_AUTOPILOT'
  | 'AACI_EVENTS'
  | 'DASHBOARDS_100';

const MCC_DECK_VIEWS: ReadonlyArray<{ id: MccDeckView; label: string; scope: string; layer: OperationalLayerId }> = [
  { id: 'ALL', label: 'Layer A · Executive Command', scope: 'Unified Executive Situation & Capital Board', layer: 'LAYER_A_EXECUTIVE' },
  { id: 'CAPITAL_TREASURY', label: 'Workspace C/G · Capital & CEI', scope: 'Financial Ledger (USD+UGX) & Capital Survival', layer: 'LAYER_B_WORKSPACES' },
  { id: 'MARKET_ANALYTICS', label: 'Workspace D/E · Market & Quant', scope: 'Structure SOI/SMC + Quantitative Lab', layer: 'LAYER_B_WORKSPACES' },
  { id: 'RISK_AUTOPILOT', label: 'Workspace F · Risk & Execution', scope: 'Risk Guardian Gates + FECRC', layer: 'LAYER_B_WORKSPACES' },
  { id: 'AACI_EVENTS', label: 'Layer C · Forensic & Events', scope: 'AACI Provenance + SHA-256 Event Chain', layer: 'LAYER_C_FORENSIC' },
  { id: 'DASHBOARDS_100', label: 'Capability Registry', scope: 'Internal Capability Registry & Lineage', layer: 'LAYER_C_FORENSIC' },
];

export const MasterCommandCentre: React.FC<MasterCommandCentreProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  timeframe,
  onTimeframeChange,
  streamStatus,
  deckViewTrigger = null,
  onSelectDashboard,
  onOpenInvestigation,
  onNavigateTab,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [deckView, setDeckView] = useState<MccDeckView>('ALL');

  useEffect(() => {
    const key = deckViewTrigger?.key;
    if (
      key === 'ALL' ||
      key === 'CAPITAL_TREASURY' ||
      key === 'MARKET_ANALYTICS' ||
      key === 'RISK_AUTOPILOT' ||
      key === 'AACI_EVENTS' ||
      key === 'DASHBOARDS_100'
    ) {
      setDeckView(key);
    }
  }, [deckViewTrigger]);
  const [operatingMode, setOperatingMode] = useState<MccOperatingMode>('PAPER');
  const [period, setPeriod] = useState<FinancialPeriodFilter>('ALL_TIME');
  const [accountScope, setAccountScope] = useState<string>('ALL_ACCOUNTS');
  const [customFromUtc, setCustomFromUtc] = useState<string>('');
  const [customToUtc, setCustomToUtc] = useState<string>('');
  const [replaySpeed, setReplaySpeed] = useState<number>(10);
  const [eventFilters, setEventFilters] = useState({
    domain: 'ALL',
    severity: 'ALL',
    outcome: 'ALL',
    operatingMode: 'ALL',
    search: '',
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [projection, setProjection] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [benchmarkRunning, setBenchmarkRunning] = useState<boolean>(false);
  const [commandTracker, setCommandTracker] = useState<MccCommandRecord[]>([]);
  const [macroTitle, setMacroTitle] = useState<string>('');
  const [macroDateUtc, setMacroDateUtc] = useState<string>('');
  const [cashType, setCashType] = useState<CashTransactionType>('DEPOSIT');
  const [cashCurrency, setCashCurrency] = useState<CashTransactionCurrency>('USD');
  const [cashAmount, setCashAmount] = useState<string>('25000');
  const [cashChannel, setCashChannel] = useState<CashTransactionChannel>('BANK_WIRE');
  const [cashNote, setCashNote] = useState<string>('');
  const [cashSubmitting, setCashSubmitting] = useState<boolean>(false);
  const [cashFeedback, setCashFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [ceiOverride, setCeiOverride] = useState<AtlasCeiSnapshot | null>(null);
  const [activeCeiStress, setActiveCeiStress] = useState<CeiStressScenarioKey | null>(null);
  const [ceiStressBusy, setCeiStressBusy] = useState<boolean>(false);
  // AACI Supervisory State
  const [aaciStatus, setAaciStatus] = useState<{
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
  } | null>(null);
  const [nlBusy, setNlBusy] = useState<boolean>(false);
  const [nlLastResponse, setNlLastResponse] = useState<AaciNaturalLanguageResponse | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [targetMinInput, setTargetMinInput] = useState<string>('0.01');
  const [targetStretchInput, setTargetStretchInput] = useState<string>('0.02');
  const [targetDirty, setTargetDirty] = useState<boolean>(false);
  const streamWsRef = useRef<WebSocket | null>(null);

  const fetchProjection = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        symbol: selectedAsset.symbol,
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
        const [res, aaciRes] = await Promise.all([
          authorizedFetch(`/api/mcc/projection?${qs.toString()}`),
          authorizedFetch(`/api/aaci/status?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}&operatingMode=${encodeURIComponent(operatingMode)}`),
        ]);
        const data = await safeParseJson<{ success?: boolean; projection?: unknown; reason?: string }>(res);
        if (aaciRes.ok) {
          const aaciJson = await safeParseJson<Record<string, unknown>>(aaciRes);
          if (aaciJson.success) {
            setAaciStatus({
              interfaceState: aaciJson.interfaceState as NonNullable<typeof aaciStatus>['interfaceState'],
              userPreferences: aaciJson.userPreferences as { densityOverride: AaciDensityMode | null } | null,
              situations: (aaciJson.situations as AaciSituationAssessment[]) ?? [],
              predictiveAlerts: (aaciJson.predictiveAlerts as AaciPredictiveAlert[]) ?? [],
              recommendations: (aaciJson.recommendations as AaciRecommendation[]) ?? [],
              agents: (aaciJson.agents as AaciAgentDefinition[]) ?? [],
              agentTasks: (aaciJson.agentTasks as AaciAgentTaskRecord[]) ?? [],
              commands: (aaciJson.commands as AaciCommandOutcomeRecord[]) ?? [],
              feedbackMetrics: (aaciJson.feedbackMetrics as AaciFeedbackMetrics | null) ?? null,
              componentRegistry: (aaciJson.componentRegistry as AaciComponentRegistryEntry[]) ?? [],
            });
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
          masterScreenConfig: pubData.masterScreenConfig,
          atrRatchetLock: pubData.atrRatchetLock,
          annualProfitObjective: pubData.annualProfitObjectiveMeta,
        });
        setLoadError(null);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to refresh Command Centre projection.');
    } finally {
      setLoading(false);
    }
  }, [
    isAuthenticated,
    selectedAsset.symbol,
    timeframe,
    period,
    accountScope,
    operatingMode,
    customFromUtc,
    customToUtc,
    eventFilters,
  ]);

  useEffect(() => {
    void fetchProjection();
    const timer = setInterval(() => {
      void fetchProjection();
    }, 2500);
    return () => {
      clearInterval(timer);
    };
  }, [fetchProjection]);

  useEffect(() => {
    const tickTimer = setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(tickTimer);
    };
  }, []);

  useEffect(() => {
    const cfg = projection?.masterScreenConfig as MasterScreenObjectiveConfig | undefined;
    if (cfg && !targetDirty) {
      setTargetMinInput(
        String(
          cfg.minTargetUsdPerMinute ??
            Number(((cfg.minAnnualTargetUsd ?? 5256) / 525_600).toFixed(4))
        )
      );
      setTargetStretchInput(
        String(
          cfg.stretchTargetUsdPerMinute ??
            Number(((cfg.stretchAnnualTargetUsd ?? 10512) / 525_600).toFixed(4))
        )
      );
    }
  }, [projection?.masterScreenConfig, targetDirty]);

  // Synchronize lightweight WS viewport subscription & ensure clean unmount unsubscribe
  useEffect(() => {
    let cancelled = false;
    let localSeq = 0;

    const openSubscription = async () => {
      const token = await getActiveAuthToken();
      let query = '';
      if (token) {
        try {
          const tRes = await fetch('/api/ws/ticket', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (tRes.ok) {
            const tJson = await safeParseJson<{ success?: boolean; ticket?: string }>(tRes);
            if (tJson.success && tJson.ticket) query = `?ticket=${encodeURIComponent(tJson.ticket)}`;
          }
        } catch {
          // Fallback to public stream subscription
        }
      }
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/market-stream${query}`);
      streamWsRef.current = ws;
      ws.onopen = () => {
        localSeq += 1;
        ws.send(
          JSON.stringify({
            type: 'SUBSCRIBE_STREAM',
            seq: localSeq,
            symbol: selectedAsset.symbol,
            timeframe,
            period,
            accountScope,
          })
        );
      };
    };

    void openSubscription();
    return () => {
      cancelled = true;
      const ws = streamWsRef.current;
      if (ws) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'UNSUBSCRIBE_STREAM' }));
        }
        ws.close();
        streamWsRef.current = null;
      }
    };
  }, [isAuthenticated, selectedAsset.symbol, timeframe, period, accountScope]);

  // Dispatch authenticated command without optimistic completion
  const dispatchCommand = async (
    commandType: MccCommandType,
    payload: Record<string, unknown> = {}
  ) => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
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
      history: [{ state: 'COMMAND_ACCEPTED', atUtc: nowUtc, detail: 'Dispatching to backend Command Bus...' }],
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
      const data = await safeParseJson<{ command?: MccCommandRecord; reason?: string; error?: string }>(res);
      if (data.command) {
        setCommandTracker((prev) => [
          data.command!,
          ...prev.filter((c) => c.commandId !== pendingId).slice(0, 9),
        ]);
      } else {
        setCommandTracker((prev) =>
          prev.map((c) =>
            c.commandId === pendingId
              ? {
                  ...c,
                  state: 'COMMAND_REJECTED',
                  errorCode: data.error || `HTTP_${res.status}`,
                  errorReason: data.reason || 'Command rejected by server',
                }
              : c
          )
        );
      }
      await fetchProjection();
    } catch (err) {
      setCommandTracker((prev) =>
        prev.map((c) =>
          c.commandId === pendingId
            ? {
                ...c,
                state: 'COMMAND_OUTCOME_UNKNOWN',
                errorCode: 'NETWORK_ERROR',
                errorReason: err instanceof Error ? err.message : 'Connection interrupted before confirmation',
              }
            : c
        )
      );
    }
  };

  const handleRunBenchmarkSweep = async () => {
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
  };

  const handleAddMacroWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!macroTitle.trim() || !macroDateUtc.trim()) return;
    const existing = projection?.riskGuardian?.macroAndShockGuard?.configuredEvents ?? [];
    await dispatchCommand('ProposeMacroPolicyUpdate', {
      events: [
        ...existing,
        {
          title: macroTitle.trim(),
          currency: 'USD',
          impact: 'HIGH',
          scheduledAtUtc: new Date(macroDateUtc).toISOString(),
          blackoutMinutesBefore: 15,
          blackoutMinutesAfter: 15,
        },
      ],
    });
    setMacroTitle('');
    setMacroDateUtc('');
  };

  const handleSubmitCashTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    const parsedAmount = Number(cashAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCashFeedback({
        kind: 'error',
        message: 'Enter a valid positive amount before submitting.',
      });
      return;
    }

    setCashSubmitting(true);
    setCashFeedback(null);
    const idempotencyKey = `UI-CASH-${cashType}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const res = await authorizedFetch('/api/mcc/cash/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: cashType,
          currency: cashCurrency,
          amount: parsedAmount,
          channel: cashChannel,
          referenceNote: cashNote.trim(),
          idempotencyKey,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        transaction?: CashTransactionRecord;
        reason?: string;
        error?: string;
      }>(res);

      if (!res.ok || !data.success || !data.transaction) {
        setCashFeedback({
          kind: 'error',
          message: data.reason || 'Cash transaction declined by treasury risk check.',
        });
        return;
      }

      setCashFeedback({
        kind: 'success',
        message: `${data.transaction.type === 'DEPOSIT' ? 'Added Cash' : 'Cashed Out'} ${fmtUsd(data.transaction.amountUsd)} (${fmtUgx(data.transaction.amountUgx)}) · Ref ${data.transaction.transactionId}`,
      });
      setCashNote('');
      await fetchProjection();
    } catch (err) {
      setCashFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach treasury settlement service.',
      });
    } finally {
      setCashSubmitting(false);
    }
  };

  // AACI Action Handlers
  const handleAaciQuery = async (query: string): Promise<AaciNaturalLanguageResponse | null> => {
    setNlBusy(true);
    try {
      const res = await authorizedFetch('/api/aaci/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          symbol: selectedAsset.symbol,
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
  };

  const handleAaciApproveCommand = async (commandId: string, operationDigest: string) => {
    const res = await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationDigest, reason: 'Owner approved via Adaptive Command Centre' }),
    });
    const data = await safeParseJson<{ command?: AaciCommandOutcomeRecord }>(res);
    if (data.command && nlLastResponse?.proposedCommand?.commandId === commandId) {
      setNlLastResponse((prev) => (prev ? { ...prev, proposedCommand: data.command! } : prev));
    }
    await fetchProjection();
  };

  const handleAaciRejectCommand = async (commandId: string) => {
    const res = await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Rejected by operator in Command Centre' }),
    });
    const data = await safeParseJson<{ command?: AaciCommandOutcomeRecord }>(res);
    if (data.command && nlLastResponse?.proposedCommand?.commandId === commandId) {
      setNlLastResponse((prev) => (prev ? { ...prev, proposedCommand: data.command! } : prev));
    }
    await fetchProjection();
  };

  const handleAaciReconcileCommand = async (commandId: string) => {
    await authorizedFetch(`/api/aaci/commands/${encodeURIComponent(commandId)}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    await fetchProjection();
  };

  const handleAaciRecommendationDecision = async (
    recommendationId: string,
    decision: 'ACCEPTED' | 'REJECTED'
  ) => {
    await authorizedFetch(`/api/aaci/recommendations/${encodeURIComponent(recommendationId)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    await fetchProjection();
  };

  const handleAaciRunAgentTask = async (agentId: AaciAgentId, objective: string) => {
    await authorizedFetch(`/api/aaci/agents/${encodeURIComponent(agentId)}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ objective, symbol: selectedAsset.symbol }),
    });
    await fetchProjection();
  };

  const handleAaciFeedback = async (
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
  };

  const handleSetDensityPreference = async (densityOverride: AaciDensityMode | null) => {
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
  };

  if (loading && !projection) {
    return (
      <div className="p-8 bg-slate-900/60 border border-slate-800 rounded-lg text-xs font-mono text-slate-400">
        Loading Master Command Centre telemetry projection...
      </div>
    );
  }

  const sys = projection?.systemStrip;
  const autopilot = projection?.autopilot;
  const ledger = projection?.financialLedger;
  const fin = ledger?.consolidated;
  const cashLedger = ledger?.cashLedger;
  const mkt = projection?.marketIntelligence;
  const math = projection?.mathematicalIntelligence;
  const strat = projection?.strategyIntelligence;
  const risk = projection?.riskGuardian;
  const macro = risk?.macroAndShockGuard;
  const replay = risk?.isolatedReplay;
  const masterCfg: MasterScreenObjectiveConfig =
    projection?.masterScreenConfig ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG;
  const annualObj = projection?.annualProfitObjective as Partial<AnnualProfitTargetProjection> | undefined;
  const ratchet = projection?.atrRatchetLock as AtrRatchetLockProjection | undefined;
  const macroCountdownText = formatMacroCountdown(macro?.nextEvent?.scheduledAtUtc, nowTickMs);

  const effectiveDensity: AaciDensityMode =
    aaciStatus?.interfaceState?.effectiveDensity ?? 'STANDARD';
  const contextStateLabel: AaciInterfaceContextState =
    aaciStatus?.interfaceState?.contextState ??
    (sys?.systemHealth === 'NOMINAL' ? 'NORMAL' : 'DEGRADED');
  const densityOverride = aaciStatus?.userPreferences?.densityOverride ?? null;

  const decomposed = evaluateDecomposedHealthDomains({
    streamStatus,
    staleFeedsCount: sys?.marketDataHealth === 'HEALTHY' ? 0 : 1,
    disconnectedFeedsCount: sys?.marketDataHealth === 'UNAVAILABLE' ? 1 : 0,
    totalFeedsCount: 5,
    brokerDisconnectedCount: (sys?.brokerStatuses ?? []).filter((b: { sessionStatus: string }) => b.sessionStatus === 'DISCONNECTED').length,
    brokerSimulatedCount: (sys?.brokerStatuses ?? []).length,
    auditChainValid: projection?.eventIntelligence?.integrity?.chainValid ?? null,
    reconDivergedCount: (sys?.reconciliationCoveragePct ?? 100) < 100 ? 1 : 0,
    reconPendingCount: 0,
    aaciStatus:
      contextStateLabel === 'CRITICAL'
        ? 'CRITICAL'
        : contextStateLabel === 'ATTENTION' || contextStateLabel === 'DEGRADED'
        ? 'DEGRADED'
        : 'NOMINAL',
    killSwitchState: risk?.killSwitchFsm?.state ?? 'ARMED',
    uncertainOrdersCount: 0,
    governanceViolationsCount: 0,
  });

  return (
    <div className="space-y-5">
      {loadError && (
        <div className="p-3 rounded bg-rose-950/40 border border-rose-800 text-xs font-mono text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Interactive 6-Stage ML & Execution Architecture Hub */}
      <PipelineArchitectureCanvas
        activeTab="COMMAND_CENTRE"
        onNavigateTab={(tab) => onNavigateTab?.(tab)}
        onOpenInvestigation={onOpenInvestigation}
        defaultCollapsed={true}
        telemetry={{
          symbol: selectedAsset.symbol,
          timeframe,
          assetsCount: assets.length,
          streamStatus,
          connectedBrokersCount: (sys?.brokerStatuses ?? []).filter(
            (b: { sessionStatus: string }) => b.sessionStatus === 'CONNECTED'
          ).length,
          totalBrokersCount: (sys?.brokerStatuses ?? []).length,
          autopilotCycles: autopilot?.cycleCount ?? 0,
          overallHealthState: decomposed.overallSystemState,
          killSwitchState: decomposed.killSwitchControlState,
          operatingMode,
          openAlertsCount: sys?.activeAlertsCount ?? 0,
        }}
      />

      {/* REGION 1: Global System Strip & 9 Decomposed Health Domains (v2.0) */}
      <section className="atlas-glass-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono">
            <span className="text-emerald-300 font-bold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{decomposed.liveTradingEnvFlag}</span>
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-cyan-300 font-semibold">
              {decomposed.operatingModeLabel} ({decomposed.autonomyCeiling})
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={`font-semibold ${
                decomposed.killSwitchControlState === 'NORMAL'
                  ? 'text-emerald-300'
                  : decomposed.killSwitchControlState === 'DEGRADED'
                  ? 'text-amber-300'
                  : 'text-rose-400'
              }`}
            >
              Kill Switch: {decomposed.killSwitchControlState} ({decomposed.killSwitchRuntimeState})
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={`font-semibold flex items-center gap-1.5 ${
                contextStateLabel === 'CRITICAL'
                  ? 'text-rose-300'
                  : contextStateLabel === 'ATTENTION' || contextStateLabel === 'DEGRADED' || contextStateLabel === 'RECOVERY'
                  ? 'text-amber-300'
                  : 'text-cyan-300'
              }`}
            >
              {contextStateLabel === 'CRITICAL' ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Bot className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>AACI: {contextStateLabel}</span>
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                decomposed.overallSystemState === 'NOMINAL'
                  ? 'text-emerald-300 font-semibold'
                  : decomposed.overallSystemState === 'DEGRADED' || decomposed.overallSystemState === 'WARNING'
                  ? 'text-amber-300 font-semibold'
                  : 'text-rose-300 font-semibold'
              }
            >
              Critical-Path Roll-Up: {decomposed.overallSystemState}
            </span>
          </div>

          {/* Dual UTC + Kampala Clock + Always-Visible Emergency Kill Switch */}
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <div className="text-slate-200">
              <span>{sys?.clockUtc ?? '--'}</span>
              <span className="text-slate-500 mx-1.5">|</span>
              <span className="text-cyan-300">{sys?.clockEat ?? '--'}</span>
              {macroCountdownText && (
                <>
                  <span className="text-slate-500 mx-1.5">|</span>
                  <span className={macro?.nextEvent?.inBlackoutWindow ? 'text-rose-300 font-semibold' : 'text-amber-300'}>
                    Macro {macroCountdownText}
                  </span>
                </>
              )}
            </div>
            <span className="text-slate-600">·</span>
            <span className={(sys?.activeAlertsCount ?? 0) > 0 ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
              Alerts: {sys?.activeAlertsCount ?? 0}
            </span>
            <button
              type="button"
              onClick={() =>
                void dispatchCommand(
                  risk?.killSwitchFsm?.state === 'TRIGGERED'
                    ? 'BeginKillSwitchRecovery'
                    : 'TriggerGlobalKillSwitch',
                  { reason: 'Global System Strip Emergency Control' }
                )
              }
              className={`px-2.5 py-1 rounded border font-semibold flex items-center gap-1.5 ${
                risk?.killSwitchFsm?.state === 'TRIGGERED'
                  ? 'bg-amber-950/60 border-amber-600 text-amber-200'
                  : 'bg-rose-950/70 border-rose-700 hover:border-rose-500 text-rose-200'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {risk?.killSwitchFsm?.state === 'TRIGGERED' ? 'Recover Kill Switch' : 'Emergency Halt'}
              </span>
            </button>
          </div>
        </div>

        {/* Mode, Instrument, Timeframe & Adaptive Density Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Mode:</span>
            {(['RESEARCH', 'REPLAY', 'SHADOW', 'PAPER', 'ASSISTED'] as MccOperatingMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setOperatingMode(m)}
                className={`px-2.5 py-1 rounded border transition-colors ${
                  operatingMode === m
                    ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Density:</span>
            <button
              type="button"
              onClick={() => void handleSetDensityPreference(null)}
              className={`px-2 py-1 rounded border ${
                densityOverride === null
                  ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              AUTO ({aaciStatus?.interfaceState?.recommendedDensity ?? 'STANDARD'})
            </button>
            {(['COMPACT', 'STANDARD', 'DETAILED', 'INVESTIGATION'] as AaciDensityMode[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => void handleSetDensityPreference(d)}
                className={`px-2 py-1 rounded border ${
                  densityOverride === d
                    ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        {/* Instrument, Timeframe, Session & Broker Connection Nature */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedAsset.symbol}
              onChange={(e) => {
                const found = assets.find((a) => a.symbol === e.target.value);
                if (found) onSelectAsset(found);
              }}
              aria-label="Active Instrument"
              className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-slate-100"
            >
              {assets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {a.symbol} ({a.category})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              {(['1M', '5M', '15M', '1H', '1D'] as MarketTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onTimeframeChange(tf)}
                  className={`px-2 py-1 rounded border ${
                    timeframe === tf
                      ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <span className="text-slate-400">
              Session: <span className="text-slate-200">{sys?.marketSession?.statusLabel ?? 'STANDARD_SESSION'}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-300 tabular-nums">
            <span className="text-slate-400">Brokers:</span>
            {(sys?.brokerStatuses ?? []).slice(0, 5).map((b: {
              adapterId: string;
              sessionStatus: string;
              connectionKind: string;
              latencyMs: number;
            }, idx: number) => (
              <React.Fragment key={b.adapterId}>
                {idx > 0 && <span className="text-slate-600">·</span>}
                <span>
                  {b.adapterId} (<span className="text-cyan-300">{b.connectionKind}</span> · {b.sessionStatus} {b.latencyMs}ms)
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* 9 Decomposed Health Domains Matrix (Unified v2.0 Part II §2) */}
        <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-1.5 text-[10px] font-mono">
          {decomposed.domains.map((dom) => (
            <div
              key={dom.domainId}
              title={dom.detail}
              className="px-2 py-1 rounded bg-slate-950/80 border border-slate-800/80 flex items-center justify-between gap-1 min-w-0"
            >
              <span className="text-slate-400 truncate">{dom.label}</span>
              <span
                className={`font-semibold shrink-0 ${
                  dom.state === 'NOMINAL'
                    ? 'text-emerald-400'
                    : dom.state === 'DEGRADED' || dom.state === 'WARNING'
                    ? 'text-amber-300'
                    : dom.state === 'UNKNOWN'
                    ? 'text-slate-400'
                    : 'text-rose-400'
                }`}
              >
                {dom.state}
              </span>
            </div>
          ))}
        </div>

        {/* Cross-Cutting Quick Links (Investigation & Read-Only Audit) */}
        <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-slate-400">
          <span>
            Autopilot: FULL AUTO ({autopilot?.cycleCount ?? 0} cycles) · Human Intervention: CASH TRANSACTIONS &amp; APPROVALS ONLY
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenInvestigation && (
              <button
                type="button"
                onClick={() =>
                  onOpenInvestigation({
                    kind: 'EVENT_TRACE',
                    id: '',
                    label: `Event Trace · ${selectedAsset.symbol}`,
                  })
                }
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-800 bg-slate-950 text-cyan-300 hover:border-cyan-500"
              >
                <Compass className="w-3 h-3" />
                <span>Inspect Trace</span>
              </button>
            )}
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('AUDIT_GOVERNANCE')}
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-slate-800 bg-slate-950 text-emerald-300 hover:border-emerald-500"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Read-Only Full Audit</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Executive HUD Workspace Focus Switcher (Zero Business Logic Impact) */}
      <nav
        aria-label="Master Command Centre Workspace Focus"
        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl atlas-glass-panel text-[11px] font-mono"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-400 uppercase tracking-wider mr-1">Workspace Focus</span>
          {MCC_DECK_VIEWS.map((view) => {
            const active = deckView === view.id;
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => setDeckView(view.id)}
                className={`px-2.5 py-1 rounded-md border transition-colors ${
                  active
                    ? 'atlas-nav-active text-cyan-200 font-semibold'
                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                }`}
              >
                {view.label}
              </button>
            );
          })}
        </div>
        <span className="text-[10px] text-slate-400">
          {MCC_DECK_VIEWS.find((v) => v.id === deckView)?.scope}
        </span>
      </nav>

      {deckView === 'DASHBOARDS_100' && (
        <DashboardEvolutionHubView
          onSelectDashboard={(spec) => onSelectDashboard?.(spec)}
          assets={assets}
          selectedAsset={selectedAsset}
          onSelectAsset={onSelectAsset}
        />
      )}

      {/* REGION 2: Natural Language Command Bar (AACI-005) */}
      <AaciNaturalLanguageBar
        isAuthenticated={isAuthenticated}
        onOpenAuth={() => openAuthModal('SIGN_IN')}
        onSubmitQuery={handleAaciQuery}
        onApproveCommand={handleAaciApproveCommand}
        onRejectCommand={handleAaciRejectCommand}
        onSubmitFeedback={handleAaciFeedback}
        busy={nlBusy}
        lastResponse={nlLastResponse}
      />

      {/* REGION 3: What Matters Now (AACI-002 / AACI-003 / AACI-004) */}
      <div className={deckView === 'ALL' || deckView === 'AACI_EVENTS' ? '' : 'hidden'}>
        <AaciWhatMattersNow
          isAuthenticated={isAuthenticated}
          density={effectiveDensity}
          situations={aaciStatus?.situations ?? []}
          alerts={aaciStatus?.predictiveAlerts ?? []}
          recommendations={aaciStatus?.recommendations ?? []}
          onRecommendationDecision={handleAaciRecommendationDecision}
          onAlertFeedback={(alertId, verdict) => handleAaciFeedback('ALERT', alertId, verdict)}
          onOpenAuth={() => openAuthModal('SIGN_IN')}
        />
      </div>

      {/* Main Responsive Grid: Financial Command, Market/Math/Strategy, Risk Guardian & Agents/Events */}
      <div className="flex flex-col gap-5">
        {/* REGION 4: Authoritative Financial Command (USD + UGX Together) */}
        <section
          className={
            deckView === 'ALL' || deckView === 'CAPITAL_TREASURY'
              ? 'order-1 atlas-glass-panel rounded-xl p-4 space-y-4'
              : 'hidden'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Region 4 · Financial Command (Authoritative USD + UGX Ledger)
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                {ledger
                  ? `FX Rate: 1 USD = ${ledger.fxUsdUgxRate.toLocaleString()} UGX (${ledger.fxRateSource}) · Recon: ${fin?.reconciliationStatus}`
                  : 'Server-computed dual-currency accounting (USD + UGX) · Zero frontend balance synthesis'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <div className="flex items-center gap-1 flex-wrap">
                {PERIOD_OPTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriod(p.id)}
                    className={`px-2 py-1 rounded border ${
                      period === p.id
                        ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <select
                value={accountScope}
                onChange={(e) => setAccountScope(e.target.value)}
                aria-label="Financial Account Scope"
                className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-slate-200"
              >
                <option value="ALL_ACCOUNTS">All Accounts (Consolidated)</option>
                <option value="PAPER-CORE-01">PAPER-CORE-01</option>
                <option value="SHADOW-MIRROR-01">SHADOW-MIRROR-01</option>
              </select>
            </div>
          </div>

          {period === 'CUSTOM' && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <label className="flex items-center gap-2 text-slate-400">
                <span>From (UTC):</span>
                <input
                  type="datetime-local"
                  value={customFromUtc}
                  onChange={(e) => setCustomFromUtc(e.target.value)}
                  className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-200"
                />
              </label>
              <label className="flex items-center gap-2 text-slate-400">
                <span>To (UTC):</span>
                <input
                  type="datetime-local"
                  value={customToUtc}
                  onChange={(e) => setCustomToUtc(e.target.value)}
                  className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-200"
                />
              </label>
            </div>
          )}

          {/* Per-Minute & Annualized Profit Objective (>= $0.01/min = $14.40/day = $5,256/yr) & ATR-Normalized Ratchet Lock */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs font-mono">
            <div className="lg:col-span-7 p-3.5 rounded bg-slate-950 border border-slate-800 space-y-2.5 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-slate-200 font-semibold uppercase tracking-wide">
                    Profit Cadence Objective (&gt;= ${(annualObj?.minTargetUsdPerMinute ?? masterCfg.minTargetUsdPerMinute ?? 0.01).toFixed(2)}/min · {fmtUsd(annualObj?.minDailyTargetUsd ?? (masterCfg.minTargetUsdPerMinute ?? 0.01) * 1440)}/day · {fmtUsd(annualObj?.minAnnualTargetUsd ?? masterCfg.minAnnualTargetUsd)}/yr)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Paper/Shadow Benchmark Only · ATLAS_LIVE_TRADING_ENABLED=false · Zero Martingale (2^n Blocked) · cR &lt;= 0.10
                  </div>
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    annualObj?.status === 'TARGET_MET_PAPER'
                      ? 'text-emerald-300'
                      : annualObj?.status === 'DRAWDOWN_GUARD'
                      ? 'text-rose-300'
                      : annualObj?.status === 'ON_TRACK_PAPER'
                      ? 'text-cyan-300'
                      : 'text-amber-300'
                  }`}
                >
                  {annualObj?.status ?? 'CALIBRATION_WITHHELD'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                <div>
                  <div className="text-[10px] text-slate-400">
                    Observed Pace ({annualObj?.observedWindowLabel ?? 'YTD_PACE'})
                  </div>
                  <div className={`text-sm font-bold ${(annualObj?.observedUsdPerMinute ?? 0) >= (annualObj?.minTargetUsdPerMinute ?? 0.01) ? 'text-emerald-300' : (annualObj?.observedUsdPerMinute ?? 0) >= 0 ? 'text-slate-100' : 'text-rose-300'}`}>
                    {typeof annualObj?.observedUsdPerMinute === 'number'
                      ? `$${annualObj.observedUsdPerMinute.toFixed(4)}/min`
                      : 'Sign in to view'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    YTD: {typeof annualObj?.realizedNetYtdUsd === 'number' ? fmtUsd(annualObj.realizedNetYtdUsd) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Min / Stretch ($/min)</div>
                  <div className="text-sm font-bold text-slate-100">
                    ${(annualObj?.minTargetUsdPerMinute ?? masterCfg.minTargetUsdPerMinute ?? 0.01).toFixed(2)} / ${(annualObj?.stretchTargetUsdPerMinute ?? masterCfg.stretchTargetUsdPerMinute ?? 0.02).toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Yield Req: {annualObj?.requiredDailyYieldPct ?? 0}%/d ({annualObj?.requiredAnnualYieldPct ?? 0}%/yr)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">
                    Pace vs ${(annualObj?.minTargetUsdPerMinute ?? 0.01).toFixed(2)}/min
                  </div>
                  <div className="text-sm font-bold text-cyan-300">
                    {typeof annualObj?.perMinuteProgressPct === 'number' ? `${annualObj.perMinuteProgressPct}%` : '--'}
                  </div>
                  <div className="h-1.5 w-full bg-slate-900 rounded overflow-hidden mt-1">
                    <div
                      className="h-full bg-cyan-400 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, annualObj?.perMinuteProgressPct ?? 0))}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Capital Discipline</div>
                  <div className="text-[11px] text-emerald-300 font-semibold">0.25x Kelly · Anti-Churn</div>
                  <div className="text-[10px] text-slate-400">1H/4H/1D Horizons Only</div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const minV = Number(targetMinInput);
                  const stretchV = Number(targetStretchInput);
                  setTargetDirty(false);
                  void dispatchCommand('UpdateAnnualProfitTarget', {
                    minTargetUsdPerMinute: Number.isFinite(minV) ? minV : 0.01,
                    stretchTargetUsdPerMinute: Number.isFinite(stretchV) ? stretchV : 0.02,
                  });
                }}
                className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 text-[11px]"
              >
                <span className="text-slate-400">Target (USD/min):</span>
                <label className="flex items-center gap-1 text-slate-300">
                  <span>Min</span>
                  <input
                    type="number"
                    min="0.0001"
                    max="1000"
                    step="0.005"
                    value={targetMinInput}
                    onChange={(e) => {
                      setTargetDirty(true);
                      setTargetMinInput(e.target.value);
                    }}
                    aria-label="Minimum Profit USD Per Minute"
                    className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1 text-slate-300">
                  <span>Stretch</span>
                  <input
                    type="number"
                    min="0.0001"
                    max="1000"
                    step="0.005"
                    value={targetStretchInput}
                    onChange={(e) => {
                      setTargetDirty(true);
                      setTargetStretchInput(e.target.value);
                    }}
                    aria-label="Stretch Profit USD Per Minute"
                    className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 tabular-nums"
                  />
                </label>
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded bg-cyan-950/60 border border-cyan-600 text-cyan-200 hover:bg-cyan-900/50 font-semibold"
                >
                  Apply Target
                </button>
                <span className="text-slate-500">
                  = {fmtUsd((Number(targetMinInput) || 0.01) * 1440)}/day · {fmtUsd((Number(targetMinInput) || 0.01) * 525_600)}/yr
                </span>
              </form>
            </div>

            <div className="lg:col-span-5 p-3.5 rounded bg-slate-950 border border-slate-800 space-y-2.5 tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-slate-200 font-semibold uppercase tracking-wide">
                    ATR-Normalized Ratchet Lock
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Mode: <span className="text-cyan-300">{ratchet?.mode ?? masterCfg.trailMode}</span> · Buffer {ratchet?.confirmationBufferSeconds ?? masterCfg.confirmationBufferSeconds}s
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextMode: TrailLockMode =
                      (ratchet?.mode ?? masterCfg.trailMode) === 'ATR_RATCHET'
                        ? 'FIXED_STOP'
                        : 'ATR_RATCHET';
                    void dispatchCommand('UpdateTrailLockMode', {
                      trailMode: nextMode,
                      confirmationBufferSeconds: masterCfg.confirmationBufferSeconds,
                    });
                  }}
                  className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:border-cyan-500 text-cyan-300 text-[11px] font-semibold"
                >
                  Switch to {(ratchet?.mode ?? masterCfg.trailMode) === 'ATR_RATCHET' ? 'Fixed Stop' : 'ATR Ratchet'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <div className="text-[10px] text-slate-400">Ratchet State</div>
                  <div className="text-xs font-bold text-slate-100 mt-0.5">{ratchet?.state ?? 'RATCHET_INACTIVE'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Open Gain</div>
                  <div className={`text-xs font-bold mt-0.5 ${(ratchet?.openGainR ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {ratchet?.openGainR ?? 0}R ({ratchet?.openGainAtr ?? 0} ATR)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Locked Floor</div>
                  <div className="text-xs font-bold text-cyan-300 mt-0.5">+{ratchet?.lockedFloorR ?? 0}R</div>
                </div>
              </div>

              <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                {ratchet?.normalizationNote ?? 'Volatility-scaled R-multiple ratchet lock active (fixed USD thresholds disabled).'}
              </div>
            </div>
          </div>

          {!isAuthenticated || !fin ? (
            <div className="p-4 rounded bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
              <div className="flex items-center gap-2.5 text-slate-300">
                <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>
                  Authoritative Financial Ledger (USD + UGX balance, equity, realized/unrealized P&amp;L, margin &amp; costs) requires operator sign-in.
                </span>
              </div>
              <button
                type="button"
                onClick={() => openAuthModal('SIGN_IN')}
                className="px-3 py-1.5 rounded bg-cyan-950/60 border border-cyan-500 text-cyan-300 font-semibold hover:bg-cyan-900/50"
              >
                Sign In to Unlock Financial Ledger
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {ledger.dataQualityWarning && (
                <div className="p-2.5 rounded bg-amber-950/40 border border-amber-700/60 text-xs font-mono text-amber-200">
                  {ledger.dataQualityWarning} (Completeness {ledger.completenessPct}%)
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
                {[
                  { label: 'Balance', usd: fin.balance.usd, ugx: fin.balance.ugx, highlight: 'text-slate-100' },
                  { label: 'Equity', usd: fin.equity.usd, ugx: fin.equity.ugx, highlight: 'text-cyan-300' },
                  { label: 'Realized P&L', usd: fin.realizedPnl.usd, ugx: fin.realizedPnl.ugx, highlight: fin.realizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
                  { label: 'Unrealized / Float P&L', usd: fin.unrealizedPnl.usd, ugx: fin.unrealizedPnl.ugx, highlight: fin.unrealizedPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
                  { label: 'Net P&L (After Costs)', usd: fin.netPnl.usd, ugx: fin.netPnl.ugx, highlight: fin.netPnl.usd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
                  { label: 'Available Funds', usd: fin.availableFunds.usd, ugx: fin.availableFunds.ugx, highlight: 'text-slate-200' },
                  { label: 'Used Margin', usd: fin.usedMargin.usd, ugx: fin.usedMargin.ugx, highlight: 'text-slate-200' },
                  { label: 'Free Margin', usd: fin.freeMargin.usd, ugx: fin.freeMargin.ugx, highlight: 'text-slate-200' },
                  { label: 'Gross Exposure', usd: fin.grossExposure.usd, ugx: fin.grossExposure.ugx, highlight: 'text-slate-200' },
                  { label: 'Net Exposure', usd: fin.netExposure.usd, ugx: fin.netExposure.ugx, highlight: 'text-slate-200' },
                  { label: 'Capital at Risk', usd: fin.capitalAtRisk.usd, ugx: fin.capitalAtRisk.ugx, highlight: 'text-amber-300' },
                  { label: `Drawdown (${fin.drawdownPct}%)`, usd: fin.drawdown.usd, ugx: fin.drawdown.ugx, highlight: 'text-rose-300' },
                ].map((m) => (
                  <div key={m.label} className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-[11px] text-slate-400 truncate">{m.label}</div>
                    <div className={`text-sm font-bold mt-1 ${m.highlight}`}>{fmtUsd(m.usd)}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{fmtUgx(m.ugx)}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded bg-slate-950 border border-slate-800 text-xs font-mono tabular-nums">
                <div className="text-slate-300">
                  Trading Costs ({period}): Fees {fmtUsd(fin.tradingCosts.feesUsd)} ({fmtUgx(fin.tradingCosts.feesUgx)}) ·
                  Slippage {fmtUsd(fin.tradingCosts.slippageUsd)} ·
                  Funding {fmtUsd(fin.tradingCosts.fundingUsd)} ·
                  Total <span className="text-amber-300 font-semibold">{fmtUsd(fin.tradingCosts.totalUsd)} ({fmtUgx(fin.tradingCosts.totalUgx)})</span>
                </div>
                <div className="text-slate-400">
                  Fills in Period: {fin.fillsCountInPeriod} · Open Positions: {fin.openPositionsCount}
                </div>
              </div>

              {fin.performanceMetrics && (
                <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2.5 text-[11px] font-mono tabular-nums">
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">High-Water Mark</div>
                    <div className="text-slate-100 font-semibold mt-0.5">
                      {fmtUsd(fin.performanceMetrics.highWaterMarkUsd)}
                    </div>
                    <div className="text-slate-500">
                      Recov: {fin.performanceMetrics.recoveryRatio !== null ? `${(fin.performanceMetrics.recoveryRatio * 100).toFixed(1)}%` : '--'}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">Max DD (HWM)</div>
                    <div className="text-rose-300 font-semibold mt-0.5">
                      {fin.performanceMetrics.maxDrawdownPct}% ({fmtUsd(fin.performanceMetrics.maxDrawdownUsd)})
                    </div>
                    <div className="text-slate-500">CDaR95: {fin.performanceMetrics.cdar95Pct}%</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">Sharpe / Sortino / Calmar</div>
                    <div className="text-cyan-300 font-semibold mt-0.5">
                      {fin.performanceMetrics.sharpeNative ?? '--'} / {fin.performanceMetrics.sortinoRatio ?? '--'} / {fin.performanceMetrics.calmarRatio ?? '--'}
                    </div>
                    <div className="text-slate-500">N={fin.performanceMetrics.closedTradesSampleCount} closed</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">Profit Factor &amp; Exp</div>
                    <div className="text-emerald-300 font-semibold mt-0.5">
                      PF {fin.performanceMetrics.profitFactor ?? '--'} · {fmtUsd(fin.performanceMetrics.expectancyUsd)}
                    </div>
                    <div className="text-slate-500">WR {fin.performanceMetrics.winRatePct}%</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">Friction cR &amp; Cost/Risk</div>
                    <div className="text-amber-300 font-semibold mt-0.5">
                      cR={fin.performanceMetrics.frictionRatioCr !== null ? `${(fin.performanceMetrics.frictionRatioCr * 100).toFixed(2)}%` : 'UNDEF'}
                    </div>
                    <div className="text-slate-500">
                      C/Risk: {fin.performanceMetrics.costToRiskRatio !== null ? fin.performanceMetrics.costToRiskRatio : '--'}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">CVaR(99%) &amp; Leverage</div>
                    <div className="text-slate-100 font-semibold mt-0.5">
                      {fmtUsd(fin.performanceMetrics.cvar99Usd)} · {fin.performanceMetrics.grossLeverage ?? 0}x
                    </div>
                    <div className="text-slate-500">
                      Margin Util: {fin.performanceMetrics.marginUtilisationPct ?? 0}%
                    </div>
                  </div>
                </div>
              )}

              {ledger.auflcge && (
                <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2 text-xs font-mono tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-200 font-semibold">
                      {ledger.auflcge.reconciliation.overallStatus === 'VERIFIED_MATCH' &&
                      ledger.auflcge.summary.chainValid ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                      <span>AUFLCGE Double-Entry Journal &amp; 3-Way Reconciliation</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <span
                        className={
                          ledger.auflcge.summary.chainValid ? 'text-emerald-300' : 'text-rose-300'
                        }
                      >
                        SHA-256 Chain: {ledger.auflcge.summary.chainValid ? 'INTACT' : 'BROKEN'} (
                        {ledger.auflcge.summary.doubleEntryBalancedCount}/
                        {ledger.auflcge.summary.entryCount} balanced)
                      </span>
                      <span
                        className={
                          ledger.auflcge.reconciliation.overallStatus === 'VERIFIED_MATCH'
                            ? 'text-cyan-300 font-semibold'
                            : 'text-amber-300 font-semibold'
                        }
                      >
                        {ledger.auflcge.reconciliation.overallStatus} (
                        {ledger.auflcge.reconciliation.completenessPct}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void authorizedFetch('/api/ledger/reconcile', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({}),
                          }).then(() => fetchProjection());
                        }}
                        className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 hover:border-cyan-500 text-cyan-300 font-semibold"
                      >
                        Verify 3-Way Recon
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-[11px]">
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800/80">
                      <div className="text-slate-400">Capital + Net Cash Flows</div>
                      <div className="text-slate-100 font-semibold mt-0.5">
                        {fmtUsd(ledger.auflcge.summary.openingCapitalUsd)} /{' '}
                        {fmtUsd(ledger.auflcge.summary.netExternalCashFlowUsd)}
                      </div>
                      <div className="text-slate-500">
                        {ledger.auflcge.summary.cashTransactionsCount} treasury txn(s)
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800/80">
                      <div className="text-slate-400">Executions (Broker / Paper)</div>
                      <div className="text-slate-100 font-semibold mt-0.5">
                        {ledger.auflcge.summary.brokerConfirmedFillsCount} broker ·{' '}
                        {ledger.auflcge.summary.paperFillsCount} paper
                      </div>
                      <div className="text-slate-500">
                        Total Fees {fmtUsd(ledger.auflcge.summary.totalFeesUsd)}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800/80">
                      <div className="text-slate-400">Net Financing / Swaps</div>
                      <div
                        className={`font-semibold mt-0.5 ${
                          ledger.auflcge.summary.netFinancingUsd >= 0
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {fmtUsd(ledger.auflcge.summary.netFinancingUsd)}
                      </div>
                      <div className="text-slate-500">
                        {ledger.auflcge.summary.financingPostingsCount} rollover posting(s)
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800/80">
                      <div className="text-slate-400">Corrections &amp; Conservation</div>
                      <div className="text-slate-100 font-semibold mt-0.5">
                        {fmtUsd(ledger.auflcge.summary.totalCorrectionsUsd)} (
                        {ledger.auflcge.summary.correctionsCount})
                      </div>
                      <div
                        className={
                          ledger.auflcge.reconciliation.internalConservationValid
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }
                      >
                        {ledger.auflcge.reconciliation.internalConservationValid
                          ? 'Cash & Equity Conserved'
                          : `${ledger.auflcge.reconciliation.openDriftCount} Open Drift`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Cash Treasury Panel: SOLE HUMAN INTERVENTION SURFACE */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-800">
                <form
                  onSubmit={(e) => void handleSubmitCashTransaction(e)}
                  className="lg:col-span-5 p-3.5 rounded bg-slate-950 border border-cyan-900/60 space-y-3 text-xs font-mono"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-cyan-300 font-semibold uppercase tracking-wide">
                      <Wallet className="w-4 h-4" />
                      <span>Cash Treasury (Add / Cash Out)</span>
                    </div>
                    <span className="text-[10px] text-amber-300">ONLY MANUAL ACTION</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCashType('DEPOSIT');
                        setCashFeedback(null);
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded border font-semibold transition-colors ${
                        cashType === 'DEPOSIT'
                          ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <ArrowDownCircle className="w-3.5 h-3.5" />
                      <span>Add Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCashType('WITHDRAWAL');
                        setCashFeedback(null);
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded border font-semibold transition-colors ${
                        cashType === 'WITHDRAWAL'
                          ? 'bg-amber-950/60 border-amber-500 text-amber-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                      <span>Cash Out</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <label className="col-span-1 space-y-1">
                      <span className="text-[10px] text-slate-400">Currency</span>
                      <select
                        value={cashCurrency}
                        onChange={(e) => setCashCurrency(e.target.value as CashTransactionCurrency)}
                        aria-label="Cash Transaction Currency"
                        className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      >
                        <option value="USD">USD ($)</option>
                        <option value="UGX">UGX (Shs)</option>
                      </select>
                    </label>

                    <label className="col-span-2 space-y-1">
                      <span className="text-[10px] text-slate-400 flex items-center justify-between">
                        <span>Amount ({cashCurrency})</span>
                        {cashType === 'WITHDRAWAL' && cashLedger && (
                          <button
                            type="button"
                            onClick={() =>
                              setCashAmount(
                                cashCurrency === 'UGX'
                                  ? String(cashLedger.withdrawable.ugx)
                                  : String(cashLedger.withdrawable.usd)
                              )
                            }
                            className="text-cyan-400 hover:underline"
                          >
                            Max: {cashCurrency === 'UGX' ? fmtUgx(cashLedger.withdrawable.ugx) : fmtUsd(cashLedger.withdrawable.usd)}
                          </button>
                        )}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={cashAmount}
                        onChange={(e) => setCashAmount(e.target.value)}
                        aria-label="Cash Transaction Amount"
                        className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100 tabular-nums"
                        placeholder={cashCurrency === 'UGX' ? '10000000' : '25000'}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-400">Settlement Rail</span>
                      <select
                        value={cashChannel}
                        onChange={(e) => setCashChannel(e.target.value as CashTransactionChannel)}
                        aria-label="Settlement Rail"
                        className="w-full px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      >
                        <option value="BANK_WIRE">BANK_WIRE (Treasury)</option>
                        <option value="INSTANT_SETTLEMENT">INSTANT_SETTLEMENT</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-400">Reference Note (Optional)</span>
                      <input
                        type="text"
                        value={cashNote}
                        onChange={(e) => setCashNote(e.target.value)}
                        placeholder={cashType === 'DEPOSIT' ? 'Treasury top-up' : 'Owner payout'}
                        className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-100"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums pt-0.5">
                    <span>Withdrawable Now:</span>
                    <span className="text-slate-100 font-semibold">
                      {fmtUsd(cashLedger?.withdrawable?.usd ?? 0)} ({fmtUgx(cashLedger?.withdrawable?.ugx ?? 0)})
                    </span>
                  </div>

                  {cashFeedback && (
                    <div
                      className={`p-2 rounded border text-[11px] ${
                        cashFeedback.kind === 'success'
                          ? 'bg-emerald-950/50 border-emerald-700 text-emerald-200'
                          : 'bg-rose-950/50 border-rose-700 text-rose-200'
                      }`}
                    >
                      {cashFeedback.message}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={cashSubmitting}
                    className={`w-full py-2 px-3 rounded border font-semibold transition-colors disabled:opacity-50 ${
                      cashType === 'DEPOSIT'
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200 hover:bg-emerald-600/30'
                        : 'bg-amber-600/20 border-amber-500 text-amber-200 hover:bg-amber-600/30'
                    }`}
                  >
                    {cashSubmitting
                      ? 'Settling Treasury Transaction...'
                      : cashType === 'DEPOSIT'
                      ? `Confirm Add Cash (${cashCurrency})`
                      : `Confirm Cash Out (${cashCurrency})`}
                  </button>
                </form>

                {/* Cash Flow Summary & Settlement History */}
                <div className="lg:col-span-7 p-3.5 rounded bg-slate-950 border border-slate-800 space-y-3 text-xs font-mono">
                  <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Total Added (Deposits)</div>
                      <div className="text-emerald-300 font-bold mt-0.5">
                        {fmtUsd(cashLedger?.totalDeposited?.usd ?? 0)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {fmtUgx(cashLedger?.totalDeposited?.ugx ?? 0)}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Total Cashed Out</div>
                      <div className="text-amber-300 font-bold mt-0.5">
                        {fmtUsd(cashLedger?.totalWithdrawn?.usd ?? 0)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {fmtUgx(cashLedger?.totalWithdrawn?.ugx ?? 0)}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Net Cash Flow</div>
                      <div className="text-cyan-300 font-bold mt-0.5">
                        {fmtUsd(cashLedger?.netCashFlow?.usd ?? 0)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {fmtUgx(cashLedger?.netCashFlow?.ugx ?? 0)}
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-800 rounded">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-1.5 px-2">Ref / Time (EAT)</th>
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2">Amount (USD / UGX)</th>
                          <th className="py-1.5 px-2">Balance After</th>
                          <th className="py-1.5 px-2">Rail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 tabular-nums">
                        {(cashLedger?.recentTransactions ?? []).length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 px-3 text-slate-500">
                              No manual deposits or cash-outs recorded yet. All trading execution runs automatically.
                            </td>
                          </tr>
                        ) : (
                          cashLedger.recentTransactions.slice(0, 6).map((tx: CashTransactionRecord) => (
                            <tr key={tx.transactionId}>
                              <td className="py-1.5 px-2">
                                <div className="text-slate-200 font-semibold">{tx.transactionId}</div>
                                <div className="text-[10px] text-slate-500">{tx.createdAtEat.slice(11, 19)} EAT</div>
                              </td>
                              <td className="py-1.5 px-2">
                                <span
                                  className={
                                    tx.type === 'DEPOSIT'
                                      ? 'text-emerald-300 font-semibold'
                                      : 'text-amber-300 font-semibold'
                                  }
                                >
                                  {tx.type === 'DEPOSIT' ? 'ADD CASH' : 'CASH OUT'}
                                </span>
                              </td>
                              <td className="py-1.5 px-2">
                                <div className="text-slate-100">{fmtUsd(tx.amountUsd)}</div>
                                <div className="text-[10px] text-slate-400">{fmtUgx(tx.amountUgx)}</div>
                              </td>
                              <td className="py-1.5 px-2 text-cyan-300">{fmtUsd(tx.balanceAfterUsd)}</td>
                              <td className="py-1.5 px-2 text-slate-400">{tx.channel}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* REGION 3 & REGION 4 Side-by-Side on Desktop */}
        <div
          className={
            deckView === 'ALL' || deckView === 'MARKET_ANALYTICS'
              ? 'order-2 grid grid-cols-1 xl:grid-cols-12 gap-5'
              : 'hidden'
          }
        >
          {/* REGION 3: Market Intelligence + Synchronized Chart (7 cols) */}
          <section className="xl:col-span-7 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                  Region 3 · Market Intelligence &amp; Structure ({mkt?.symbol ?? selectedAsset.symbol})
                </h2>
                <p className="text-xs font-mono text-slate-400">
                  Venue: {mkt?.externalVenue ?? 'EXCHANGE'} · Source: {mkt?.feedSource ?? 'SIMULATED'} · Seq #{mkt?.sequenceNumber ?? 0} ({mkt?.sequenceContinuity ?? 'CONTINUOUS'})
                </p>
              </div>
              <span className="text-xs font-mono px-2 py-1 rounded bg-slate-950 border border-slate-800 text-cyan-300">
                Regime: {mkt?.regime ?? 'MEAN_REVERTING'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Bid / Ask / Spread</div>
                <div className="text-slate-100 font-semibold mt-0.5">
                  {mkt?.bid?.toFixed(Math.min(4, mkt?.decimals ?? 2))} / {mkt?.ask?.toFixed(Math.min(4, mkt?.decimals ?? 2))}
                </div>
                <div className="text-cyan-300 text-[11px]">{mkt?.spreadBps?.toFixed(2)} bps</div>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Volatility (ATR / GARCH)</div>
                <div className="text-slate-100 font-semibold mt-0.5">ATR {mkt?.atr14?.toFixed(2)} ({mkt?.atrPct?.toFixed(2)}%)</div>
                <div className="text-slate-400 text-[11px]">GARCH {mkt?.garchAnnualizedVolPct?.toFixed(1)}% ann.</div>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Feed Quality &amp; Latency</div>
                <div className="text-slate-100 font-semibold mt-0.5">{mkt?.qualityScorePct?.toFixed(2)}% OK</div>
                <div className="text-emerald-300 text-[11px]">{mkt?.feedLatencyMs} ms latency</div>
              </div>
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Causal Structure &amp; POC</div>
                <div className="text-slate-100 font-semibold mt-0.5">{mkt?.lastStructureBreak ?? 'NONE'}</div>
                <div className="text-amber-300 text-[11px]">POC ${mkt?.pocPrice?.toLocaleString()}</div>
              </div>
            </div>

            {mkt && (
              <MccMarketChart
                symbol={mkt.symbol}
                timeframe={mkt.timeframe}
                feedSource={mkt.feedSource}
                freshness={`${mkt.feedLatencyMs}ms (${mkt.sequenceContinuity})`}
                asOfIso={projection.generatedAtUtc}
                candles={mkt.candles ?? []}
                overlays={mkt.overlays ?? []}
                lastPrice={mkt.mid}
                decimals={mkt.decimals}
                openPositions={strat?.openPositions ?? []}
              />
            )}

            <SoiSmcWorkspacePanel
              compact
              symbol={selectedAsset.symbol}
              timeframe={timeframe}
            />
          </section>

          {/* REGION 4: Mathematical Intelligence (Calibration-Gated + Quantum Research Only) (5 cols) */}
          <section className="xl:col-span-5 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                  Region 4 · Mathematical Intelligence
                </h2>
                <p className="text-xs font-mono text-slate-400">
                  Model {math?.modelVersion} · Window {math?.windowBars} bars (N={math?.sampleSize}) · Hash {math?.provenanceHash?.slice(0, 12)}
                </p>
              </div>
              <span
                className={`text-xs font-mono px-2 py-1 rounded border ${
                  math?.calibration?.calibrationGatePassed
                    ? 'bg-emerald-950/40 border-emerald-700 text-emerald-300'
                    : 'bg-amber-950/50 border-amber-700 text-amber-300'
                }`}
              >
                {math?.calibration?.calibrationGatePassed ? 'CALIBRATED (ECE <= 0.05)' : 'UNCALIBRATED GATE'}
              </span>
            </div>

            {math?.calibration?.warningReason && (
              <div className="p-2.5 rounded bg-amber-950/40 border border-amber-700/70 text-xs font-mono text-amber-200">
                {math.calibration.warningReason}
              </div>
            )}

            {/* Calibration & Information Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">ECE / Brier / LogLoss</div>
                <div className="text-slate-100 font-semibold mt-0.5">
                  {math?.calibration?.ece} / {math?.calibration?.brierScore} / {math?.calibration?.logLoss}
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Entropy / KL Gain</div>
                <div className="text-slate-100 font-semibold mt-0.5">
                  {math?.entropyBits}b · +{math?.informationGainKl}
                </div>
              </div>
              <div className="p-2 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Hurst / Multiscale</div>
                <div className="text-slate-100 font-semibold mt-0.5">
                  H={math?.hurstExponent} · {math?.multiscaleAlignmentPct}%
                </div>
              </div>
            </div>

            {/* Competing Hypotheses Table */}
            <div className="overflow-x-auto border border-slate-800 rounded bg-slate-950/60">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 px-2.5">Hypothesis</th>
                    <th className="py-2 px-2.5">Score</th>
                    <th className="py-2 px-2.5">Calibrated p</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 tabular-nums">
                  {(math?.hypotheses ?? []).map((h: {
                    id: string;
                    label: string;
                    rawScore: number;
                    calibratedPosterior: number | null;
                    rationale: string;
                  }) => (
                    <tr key={h.id}>
                      <td className="py-2 px-2.5">
                        <div className="text-slate-200 font-semibold">{h.id}</div>
                        <div className="text-[10px] text-slate-500">{h.rationale}</div>
                      </td>
                      <td className="py-2 px-2.5 text-slate-300">{h.rawScore}</td>
                      <td className="py-2 px-2.5">
                        {h.calibratedPosterior !== null ? (
                          <span className="text-cyan-300 font-bold">
                            {(h.calibratedPosterior * 100).toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-amber-300 text-[11px]">WITHHELD</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Strictly Research-Only Quantum-Inspired vs Classical Comparison */}
            {math?.quantumResearchComparison && (
              <div className="p-3 rounded bg-slate-950 border border-slate-800 text-xs font-mono space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-cyan-300 font-semibold">
                    Quantum-Inspired vs Classical (Research Only · liveExecution=false)
                  </span>
                  <div className="flex items-center gap-1 text-[10px]">
                    {(['CLASSICAL_ONLY', 'CLASSICAL_VS_QUANTUM'] as ResearchComparisonMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => void dispatchCommand('SetActiveResearchExperiment', { researchComparisonMode: mode })}
                        className={`px-2 py-0.5 rounded border ${
                          masterCfg.researchComparisonMode === mode
                            ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300 font-semibold'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {mode === 'CLASSICAL_ONLY' ? 'Classical Only' : 'Classical vs Quantum'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="text-slate-300 tabular-nums">
                  Classical ({math.quantumResearchComparison.classicalBaseline.modelId}): Sharpe Est{' '}
                  {math.quantumResearchComparison.classicalBaseline.sharpeEstimate} · CVaR99{' '}
                  {math.quantumResearchComparison.classicalBaseline.cvar99Pct}%
                </div>
                {masterCfg.researchComparisonMode === 'CLASSICAL_VS_QUANTUM' && (
                  <div className="text-slate-400">
                    Challenger ({math.quantumResearchComparison.quantumInspiredChallenger.modelId}):{' '}
                    {math.quantumResearchComparison.quantumInspiredChallenger.promotionVerdict} ·{' '}
                    {math.quantumResearchComparison.quantumInspiredChallenger.explanation}
                  </div>
                )}
              </div>
            )}

            {math?.formulaRegistrySummary && (
              <div className="p-2.5 rounded bg-slate-950 border border-slate-800 text-[11px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 text-slate-400">
                <span>
                  Formula Register: {math.formulaRegistrySummary.totalRegistered ?? 0} canonical specs · AMICA Verified:{' '}
                  <span className="text-emerald-300">
                    {math.formulaRegistrySummary.byAmicaStatus?.ACCEPTABLE ?? 0}
                  </span>
                </span>
                <span>
                  Empirical/Heuristics: {math.formulaRegistrySummary.byLifecycleStatus?.IMPLEMENTED ?? 0} impl ·{' '}
                  {math.formulaRegistrySummary.unapprovedHeuristicsCount ?? 0} unapproved heuristic specs
                </span>
              </div>
            )}
          </section>
        </div>

        {/* REGION 5: Strategy Intelligence (Strict Separation from Approved Orders) */}
        <section
          className={
            deckView === 'ALL' || deckView === 'RISK_AUTOPILOT'
              ? 'order-3 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4'
              : 'hidden'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Region 5 · Strategy Intelligence (Candidates Strictly Separated from OMS Orders)
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                {strat?.candidatePolicyNote}
              </p>
            </div>
            <span className="text-xs font-mono text-cyan-300">
              4-Way Arbitration: {math?.fourWayUtility?.action ?? 'WAIT'} (Net E[R] = {math?.fourWayUtility?.expectedNetUtilityR ?? 0}R)
            </span>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Unapproved Strategy Candidates */}
            <div className="xl:col-span-8 space-y-2">
              <div className="text-xs font-mono text-slate-300 font-semibold uppercase">
                Unapproved Strategy Candidates (Zero Order Authority)
              </div>
              <div className="overflow-x-auto border border-slate-800 rounded bg-slate-950/60">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 px-2.5">Candidate / Strategy</th>
                      <th className="py-2 px-2.5">Direction &amp; Entry</th>
                      <th className="py-2 px-2.5">Stop / Target</th>
                      <th className="py-2 px-2.5">Net R · cR</th>
                      <th className="py-2 px-2.5">Eligibility / Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 tabular-nums">
                    {(strat?.candidates ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-4 px-3 text-slate-500">
                          No active trade candidates emitted for {selectedAsset.symbol} in current regime (Abstention active).
                        </td>
                      </tr>
                    ) : (
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      strat.candidates.map((c: any) => (
                        <tr key={c.candidateId}>
                          <td className="py-2 px-2.5">
                            <div className="text-slate-100 font-semibold">{c.strategyId} v{c.strategyVersion}</div>
                            <div className="text-[10px] text-slate-500">{c.candidateId}</div>
                          </td>
                          <td className="py-2 px-2.5">
                            <span className={c.proposedDirection === 'BUY' ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                              {c.proposedDirection}
                            </span>{' '}
                            <span className="text-slate-300">{c.entryHypothesis}</span>
                          </td>
                          <td className="py-2 px-2.5 text-slate-300">
                            SL {c.stopPriceProposal} · TP {c.targetPriceProposal}
                          </td>
                          <td className="py-2 px-2.5">
                            <div className="text-cyan-300">{c.expectedNetR}R</div>
                            <div className="text-[10px] text-slate-400">cR={c.frictionRatioCr} · w={c.weightMultiplier}x</div>
                          </td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                c.eligibility
                                  ? 'border-cyan-700 text-cyan-300'
                                  : 'border-amber-700 text-amber-300'
                              }`}
                            >
                              {c.lifecycleState}
                            </span>
                            {c.rejectionOrDownweightReason && (
                              <div className="text-[10px] text-slate-500 mt-0.5">{c.rejectionOrDownweightReason}</div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Strictly Separated Approved OMS Orders & Positions */}
            <div className="xl:col-span-4 space-y-2">
              <div className="text-xs font-mono text-emerald-300 font-semibold uppercase">
                Paper / Shadow OMS Orders &amp; Positions
              </div>
              <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2 text-xs font-mono tabular-nums">
                <div className="flex justify-between text-slate-400">
                  <span>Working Approved Orders:</span>
                  <span className="text-slate-100 font-semibold">{strat?.approvedWorkingOrders?.length ?? 0}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Open Position Lots:</span>
                  <span className="text-slate-100 font-semibold">{strat?.openPositions?.length ?? 0}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Recorded Ledger Fills:</span>
                  <span className="text-slate-100 font-semibold">{strat?.recentFillsCount ?? 0}</span>
                </div>
                {(strat?.openPositions ?? []).slice(0, 4).map((p: { symbol: string; side: string; quantity: number; unrealizedPnlUsd: number }) => (
                  <div key={p.symbol} className="pt-1.5 border-t border-slate-800 flex justify-between">
                    <span className="text-slate-200">{p.symbol} ({p.side} {p.quantity})</span>
                    <span className={p.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {fmtUsd(p.unrealizedPnlUsd)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* REGION 6: Automated Risk Guardian, Macro/Shock Guard & Autonomous Engine Telemetry */}
        <section
          className={
            deckView === 'ALL' || deckView === 'RISK_AUTOPILOT'
              ? 'order-4 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4'
              : 'hidden'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Region 6 · Autonomous Engine &amp; Risk Guardian Authority
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-0.5">
                Fully automated signal arbitration, G1–G5 gating, single-use ECDSA Risk Grants &amp; drop-copy reconciliation
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="px-2 py-1 rounded border border-cyan-700 bg-cyan-950/50 text-cyan-300 font-semibold">
                {autopilot?.enabled ? 'AUTOPILOT: ACTIVE' : 'AUTOPILOT: PAUSED'}
              </span>
              <span
                className={`px-2 py-1 rounded border font-semibold ${
                  risk?.killSwitchFsm?.state === 'ARMED'
                    ? 'bg-emerald-950/50 border-emerald-700 text-emerald-300'
                    : 'bg-rose-950/60 border-rose-700 text-rose-300'
                }`}
              >
                Kill Switch: {risk?.killSwitchFsm?.state ?? sys?.riskGuardianState ?? 'ARMED'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs font-mono">
            {/* G1-G5 Gates + Kelly Allocation */}
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="text-slate-300 font-semibold">Automated Risk Gates (G1–G5) &amp; Kelly Sizing</div>
              {(risk?.gates ?? []).map((g: { gateId: string; label: string; passed: boolean; metric: string }) => (
                <div key={g.gateId} className="flex items-start justify-between gap-2 border-b border-slate-900 pb-1.5">
                  <div>
                    <div className="text-slate-200">{g.gateId}</div>
                    <div className="text-[10px] text-slate-500">{g.metric}</div>
                  </div>
                  {g.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                </div>
              ))}
              {risk?.kellyComparison && (
                <div className="pt-1 text-[11px] tabular-nums space-y-0.5">
                  <div className="text-slate-400">
                    Fractional Kelly Limit: <span className="text-cyan-300">{risk.kellyComparison.theoreticalFractionalKellyPct}%</span> (γ={risk.kellyComparison.kellyMultiplier})
                  </div>
                  <div className="text-slate-400">
                    Actual Allocated Equity Risk: <span className="text-slate-100 font-semibold">{risk.kellyComparison.actualEquityRiskAllocatedPct}%</span> · CVaR99 {risk.cvar99Pct}%
                  </div>
                </div>
              )}
            </div>

            {/* Dynamic Macro Calendar & Volatility Shock Guard (Automated) */}
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-300 font-semibold">Auto Macro Calendar &amp; Shock Guard</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded border ${
                    macro?.volatilityShockGuardActive || macro?.calendarStatus === 'ACTIVE_EVENT_BLACKOUT'
                      ? 'border-rose-700 text-rose-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {macro?.calendarStatus ?? 'NO_SCHEDULED_MACRO_EVENTS'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {macro?.nextEvent ? (
                  <span>
                    Next Event: <span className="text-slate-200 font-semibold">{macro.nextEvent.title} ({macro.nextEvent.currency})</span>{' '}
                    · <span className={macro.nextEvent.inBlackoutWindow ? 'text-rose-300 font-semibold' : 'text-amber-300 font-semibold'}>{macroCountdownText ?? `${macro.nextEvent.minutesUntilEvent}m`}</span>
                  </span>
                ) : (
                  'No macro calendar events configured; continuous volatility-shock monitoring active.'
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                Shock Guard: {macro?.volatilityShockGuardActive ? macro.shockGuardTriggerReason : `Nominal (Spread <= ${macro?.spreadShockThresholdBps ?? 35} bps, Vol <= ${macro?.volatilityShockMultiplier ?? 2.2}x)`}
              </div>
              <div className="pt-2 border-t border-slate-800 space-y-1 text-[11px] text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">Auto-Defensive Actions:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const existing = macro?.configuredEvents ?? [];
                      void dispatchCommand('ProposeMacroPolicyUpdate', {
                        events: [
                          ...existing,
                          {
                            title: `${selectedAsset.symbol.split('/')[0]} High-Impact Guard`,
                            currency: 'USD',
                            impact: 'HIGH',
                            scheduledAtUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
                            blackoutMinutesBefore: 15,
                            blackoutMinutesAfter: 15,
                          },
                        ],
                      });
                    }}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-amber-500 text-amber-300 text-[10px]"
                  >
                    Arm 15m Macro Guard
                  </button>
                </div>
                {(macro?.autoActionsWhenTriggered ?? []).map((act: string) => (
                  <div key={act}>• {act}</div>
                ))}
              </div>
            </div>

            {/* Autonomous Closed-Loop Status Monitor */}
            <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Autopilot Closed-Loop Status</span>
                </span>
                <span className="text-[10px] text-emerald-300">{autopilot?.executionScope ?? 'PAPER_AND_SHADOW_AUTO'}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                  <div className="text-slate-400">Cycles Executed</div>
                  <div className="text-slate-100 font-bold mt-0.5">{autopilot?.cycleCount ?? 0}</div>
                </div>
                <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                  <div className="text-slate-400">Auto Orders</div>
                  <div className="text-emerald-300 font-bold mt-0.5">{autopilot?.autoOrdersSubmitted ?? 0}</div>
                </div>
                <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                  <div className="text-slate-400">Auto Reconciliations</div>
                  <div className="text-cyan-300 font-bold mt-0.5">{autopilot?.autoReconciliationsRun ?? 0}</div>
                </div>
                <div className="p-2 rounded bg-slate-900/70 border border-slate-800">
                  <div className="text-slate-400">Stress / Maint Runs</div>
                  <div className="text-slate-200 font-bold mt-0.5">{autopilot?.autoMaintenanceRuns ?? 0}</div>
                </div>
              </div>

              <div className="p-2 rounded bg-slate-900/60 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                <div className="text-slate-400">Latest Automated Decision:</div>
                <div className="text-cyan-200">{autopilot?.lastActionSummary ?? 'Running autonomous market evaluation loop...'}</div>
                {autopilot?.lastCycleAtEat && (
                  <div className="text-[10px] text-slate-500 tabular-nums">Last Cycle: {autopilot.lastCycleAtEat}</div>
                )}
              </div>
            </div>
          </div>

          {/* Bidirectional Operator Command Strip (First-Class Accessible Actions) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded bg-slate-950 border border-slate-800 text-xs font-mono">
            <span className="text-slate-400">Bidirectional Command Bus:</span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void dispatchCommand('StartReplay', {
                    symbol: selectedAsset.symbol,
                    timeframe,
                    speedMultiplier: replaySpeed,
                  })
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-950/50 border border-emerald-700/70 hover:border-emerald-400 text-emerald-300"
              >
                <Play className="w-3 h-3" />
                <span>Replay {replaySpeed}x</span>
              </button>
              <button
                type="button"
                onClick={() => void dispatchCommand('StepReplay', { steps: 5 })}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200"
              >
                <SkipForward className="w-3 h-3" />
                <span>Step +5</span>
              </button>
              <button
                type="button"
                onClick={() => void dispatchCommand('RunStressScenario', { scenarioId: 'CRYPTO_CRASH_15' })}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200"
              >
                <Activity className="w-3 h-3 text-cyan-400" />
                <span>Stress Drill</span>
              </button>
              <button
                type="button"
                onClick={() => void dispatchCommand('RequestOrderReconciliation')}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-emerald-500 text-emerald-300"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reconcile Orders</span>
              </button>
            </div>
          </div>

          {/* Optional Collapsed Diagnostics & Overrides (Tucked Away) */}
          <details className="rounded bg-slate-950/70 border border-slate-800/80 p-3 text-xs font-mono">
            <summary className="cursor-pointer text-slate-400 hover:text-slate-200 select-none">
              Advanced Diagnostics &amp; Admin Overrides (Optional — System Runs Automatically)
            </summary>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 mt-3 border-t border-slate-800">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-semibold">Isolated Replay ({replay?.speedMultiplier ?? replaySpeed}x)</span>
                  <span className="text-[10px] text-cyan-300">{replay?.status ?? 'IDLE'}</span>
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  Cursor {replay?.cursorIndex ?? 0}/{replay?.totalBars ?? 0} · Isolated Equity:{' '}
                  <span className="text-emerald-300">{fmtUsd(replay?.isolatedEquityUsd ?? 1000000)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {REPLAY_SPEEDS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => {
                        setReplaySpeed(spd);
                        void dispatchCommand('SetReplaySpeed', { speedMultiplier: spd });
                      }}
                      className={`px-2 py-0.5 rounded border text-[11px] ${
                        (replay?.speedMultiplier ?? replaySpeed) === spd
                          ? 'bg-cyan-950/60 border-cyan-500 text-cyan-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void dispatchCommand('StartReplay', {
                        symbol: selectedAsset.symbol,
                        timeframe,
                        speedMultiplier: replaySpeed,
                      })
                    }
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-emerald-950/50 border border-emerald-700/70 hover:border-emerald-400 text-emerald-300"
                  >
                    <Play className="w-3 h-3" />
                    <span>Start</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('StepReplay', { steps: 5 })}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200"
                  >
                    <SkipForward className="w-3 h-3" />
                    <span>Step +5</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('PauseReplay')}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-amber-500 text-amber-300"
                  >
                    <Pause className="w-3 h-3" />
                    <span>Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('ResetReplay', { symbol: selectedAsset.symbol, timeframe })}
                    className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <form onSubmit={handleAddMacroWindow} className="space-y-2">
                  <div className="text-[11px] text-slate-400">Schedule Custom Macro Blackout Window:</div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={macroTitle}
                      onChange={(e) => setMacroTitle(e.target.value)}
                      placeholder="Event (e.g. US CPI)"
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 text-[11px]"
                    />
                    <input
                      type="datetime-local"
                      value={macroDateUtc}
                      onChange={(e) => setMacroDateUtc(e.target.value)}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 text-[11px]"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-cyan-300 text-[11px]"
                    >
                      Add
                    </button>
                  </div>
                </form>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('RunStressScenario', { scenarioId: 'CRYPTO_CRASH_15' })}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200"
                  >
                    <Activity className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Stress</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('RunValidationExperiment', { symbol: selectedAsset.symbol })}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-200"
                  >
                    <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Validate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dispatchCommand('RequestOrderReconciliation')}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-slate-900 border border-slate-700 hover:border-emerald-500 text-emerald-300"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reconcile</span>
                  </button>
                  {risk?.killSwitchFsm?.state === 'TRIGGERED' ? (
                    <button
                      type="button"
                      onClick={() => void dispatchCommand('BeginKillSwitchRecovery', { reason: 'Operator verified recovery' })}
                      className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-amber-950/60 border border-amber-600 text-amber-200"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Recover KS</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void dispatchCommand('TriggerGlobalKillSwitch', { reason: 'Emergency manual halt' })}
                      className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded bg-rose-950/70 border border-rose-700 hover:border-rose-500 text-rose-200 font-semibold"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Kill Switch</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {(commandTracker.length > 0 || (risk?.commandsHistory?.length ?? 0) > 0) && (
              <div className="mt-3 pt-3 border-t border-slate-800 space-y-2">
                <div className="text-slate-400 font-semibold">Command Bus Execution Ledger</div>
                <div className="flex flex-wrap gap-2">
                  {(commandTracker.length > 0 ? commandTracker : risk.commandsHistory).slice(0, 6).map((cmd: MccCommandRecord) => (
                    <div
                      key={cmd.commandId}
                      className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 text-[11px]"
                    >
                      <span className="text-slate-100 font-semibold">{cmd.commandType}</span>{' '}
                      <span
                        className={
                          cmd.state === 'COMMAND_COMPLETED'
                            ? 'text-emerald-300'
                            : cmd.state === 'COMMAND_REJECTED'
                            ? 'text-rose-300'
                            : cmd.state === 'COMMAND_OUTCOME_UNKNOWN'
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                        }
                      >
                        [{cmd.state}]
                      </span>
                      {cmd.errorReason && <div className="text-rose-400 text-[10px]">{cmd.errorReason}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </details>
        </section>

        {/* REGION 6B: Capital & Exposure Intelligence (ATLAS-CEI) */}
        <div className={deckView === 'ALL' || deckView === 'CAPITAL_TREASURY' ? 'order-4' : 'hidden'}>
          <CapitalExposureWorkspace
            cei={ceiOverride ?? projection?.capitalExposureIntelligence}
            isAuthenticated={isAuthenticated}
            activeStressScenario={activeCeiStress}
            stressBusy={ceiStressBusy}
            onSimulateStressScenario={async (scenarioId) => {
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
                    symbol: selectedAsset.symbol,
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
            }}
          />
        </div>

        {/* REGION 7A: AACI Agent Activity, Approvals, 12-State Outcomes & Feedback */}
        <div className={deckView === 'ALL' || deckView === 'AACI_EVENTS' ? 'order-5' : 'hidden'}>
          <AaciAgentActivityPanel
            isAuthenticated={isAuthenticated}
            density={effectiveDensity}
            agents={aaciStatus?.agents ?? []}
            agentTasks={aaciStatus?.agentTasks ?? []}
            commands={aaciStatus?.commands ?? []}
            feedbackMetrics={aaciStatus?.feedbackMetrics ?? null}
            componentRegistry={aaciStatus?.componentRegistry ?? []}
            onRunAgentTask={handleAaciRunAgentTask}
            onApproveCommand={handleAaciApproveCommand}
            onRejectCommand={handleAaciRejectCommand}
            onReconcileCommand={handleAaciReconcileCommand}
          />
        </div>

        {/* REGION 7B: Event Intelligence Feed, Benchmarks & Readiness Proof */}
        <div className={deckView === 'ALL' || deckView === 'AACI_EVENTS' ? 'order-6' : 'hidden'}>
          <MccEventFeedPanel
            isAuthenticated={isAuthenticated}
            events={projection?.eventIntelligence?.events ?? []}
            totalRetained={projection?.eventIntelligence?.totalRetained ?? 0}
            filteredCount={projection?.eventIntelligence?.filteredCount ?? 0}
            integrity={projection?.eventIntelligence?.integrity ?? null}
            benchmarks={projection?.benchmarks ?? null}
            readinessGates={projection?.readinessGates ?? []}
            filters={eventFilters}
            onFilterChange={(patch) => setEventFilters((prev) => ({ ...prev, ...patch }))}
            onRunBenchmarkSweep={() => void handleRunBenchmarkSweep()}
            benchmarkRunning={benchmarkRunning}
          />
        </div>
      </div>
    </div>
  );
};
