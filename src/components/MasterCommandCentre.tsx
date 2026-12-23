import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuditRecord,
  Candle,
  DeskTab,
  HourlyPnLPoint,
  MarketAsset,
  Order,
  SystemIncident,
} from '../types/atlas';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../domain/paperTradingEngine';
import type { ReconciliationItem } from '../domain/brokerIntegration';
import {
  evaluateDecomposedHealthDomains,
  type InvestigationRequest,
} from '../domain/architectureGovernanceContracts';
import type { DynamicRoadmapProgressSummary } from '../domain/phase3Readiness';
import type { MccOperatingMode } from '../domain/mccTelemetry';
import {
  authorizedFetch,
  safeParseJson,
} from '../lib/apiClient';
import { formatUsd } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { MccOosAndSupervisorSection } from './mcc/MccOosAndSupervisorSection';
import { TelemetryProvenanceBar } from './TelemetryProvenanceBar';
import { CommandTelemetryStrip } from './mcc/CommandTelemetryStrip';
import { IntelligenceDomainsAndModulesGrid } from './mcc/IntelligenceDomainsAndModulesGrid';
import { LiveMarketAndPortfolioPanels } from './mcc/LiveMarketAndPortfolioPanels';
import { CommandBottomCockpitRow } from './mcc/CommandBottomCockpitRow';
import { OwnerCapitalCommandPanel } from './mcc/OwnerCapitalCommandPanel';
import {
  deriveUnifiedTelemetryMeta,
  evaluateInterfaceIntelligence,
} from '../domain/interfaceIntelligence';
import {
  computeHealthBanner,
  computeReserveAdjustedWithdrawable,
  DEFAULT_RESERVE_FLOOR_PCT,
  evaluateFreshnessGate,
  type AuditSeverityLevel,
} from '../domain/stateConsistencyInvariants';
import { getMasterRoadmapProgressSummary } from '../domain/architectureSpecsCatalog';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  Cpu,
  Database,
  Flame,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Terminal,
  Wallet,
  XCircle,
} from 'lucide-react';

export interface MasterCommandCentreProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  timeframe: MarketTimeframe;
  onTimeframeChange: (tf: MarketTimeframe) => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  killSwitchActive?: boolean;
  onToggleKillSwitch?: (action: 'TRIGGER' | 'RESET', reason?: string) => Promise<void> | void;
  dailyPnL?: number;
  incidents?: SystemIncident[];
  onAcknowledgeIncident?: (id: string) => void;
  onResolveIncident?: (id: string) => void;
  onDiagnoseIncident?: (inc: SystemIncident) => void;
  paperPositions?: PaperPosition[];
  workingOrders?: Order[];
  portfolioSnapshot?: PortfolioRiskSnapshot;
  riskLimits?: PaperRiskLimits;
  onOrderSubmitted?: (
    order: Order,
    idempotencyKey?: string,
    portfolio?: {
      positions: PaperPosition[];
      workingOrders: Order[];
      fills: PaperFillRecord[];
      snapshot: PortfolioRiskSnapshot;
      limits: PaperRiskLimits;
    },
    realizedPnlDeltaUsd?: number
  ) => void;
  onClosePosition?: (symbol: string) => Promise<void>;
  onCancelWorkingOrder?: (orderId: string) => Promise<void>;
  onTriggerSimulatedCycle?: () => void;
  onOpenCopilot?: (symbol: string) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
  candles?: Candle[];
  candleSourceMeta?: {
    source: 'LIVE' | 'HIST' | 'SYNTH';
    provenance: 'VENUE_OHLCV' | 'HISTORICAL_DATASET' | 'REBASED_SYNTHETIC' | 'SYNTHETIC_WARMUP';
    isSyntheticOhlcv: boolean;
    orderBookSource: 'LIVE_ORDER_BOOK' | 'SYNTHETIC_BOOK';
    effectiveSpreadBps: number | null;
    spreadSource: 'LIVE_ORDER_BOOK' | 'STATIC_FALLBACK';
  } | null;
  hourlyPnLSeries?: HourlyPnLPoint[];
  streamStats?: {
    connectedVenues: number;
    totalVenues: number;
    ingestionRateMsgSec: number;
    dataQualityScore: number;
  };
  brokerReconciliations?: ReconciliationItem[];
  auditLogs?: AuditRecord[];
  dynamicRoadmapProgress?: DynamicRoadmapProgressSummary | null;
}

const OPERATING_MODES: MccOperatingMode[] = ['RESEARCH', 'REPLAY', 'SHADOW', 'PAPER', 'ASSISTED'];
const TIMEFRAMES: MarketTimeframe[] = ['1M', '5M', '15M', '1H', '1D'];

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

export const MasterCommandCentre: React.FC<MasterCommandCentreProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  timeframe,
  onTimeframeChange,
  streamStatus,
  killSwitchActive = false,
  onToggleKillSwitch,
  dailyPnL = 0,
  incidents = [],
  onAcknowledgeIncident,
  onResolveIncident,
  onDiagnoseIncident,
  paperPositions = [],
  workingOrders = [],
  portfolioSnapshot,
  riskLimits,
  onOrderSubmitted,
  onClosePosition,
  onCancelWorkingOrder,
  onTriggerSimulatedCycle,
  onOpenCopilot,
  onOpenInvestigation,
  onNavigateTab,
  subViewTrigger = null,
  candles = [],
  candleSourceMeta = null,
  hourlyPnLSeries = [],
  streamStats,
  brokerReconciliations = [],
  auditLogs = [],
  dynamicRoadmapProgress = null,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [operatingMode, setOperatingMode] = useState<MccOperatingMode>('PAPER');
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Command Center Local Control States
  type ExecFocusTab = 'ALL' | 'OVERVIEW' | 'MARKET' | 'RISK' | 'EVIDENCE';
  const [execFocusTab, setExecFocusTab] = useState<ExecFocusTab>(() => {
    if (typeof window === 'undefined') return 'ALL';
    try {
      const saved = window.localStorage.getItem('atlas_exec_focus_tab_v1');
      if (saved === 'ALL' || saved === 'OVERVIEW' || saved === 'MARKET' || saved === 'RISK' || saved === 'EVIDENCE') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'ALL';
  });
  const [isCompact, setIsCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('atlas_exec_density_v1') === 'compact';
    } catch {
      return false;
    }
  });
  const [oosSectionOpen, setOosSectionOpen] = useState<boolean>(false);
  const [planeSummaryOpen, setPlaneSummaryOpen] = useState<boolean>(false);
  const [commandLedgerOpen, setCommandLedgerOpen] = useState<boolean>(false);

  const handleSelectFocusTab = (tab: ExecFocusTab) => {
    setExecFocusTab(tab);
    if (tab === 'EVIDENCE') {
      setOosSectionOpen(true);
      setPlaneSummaryOpen(true);
      setCommandLedgerOpen(true);
    }
    try {
      window.localStorage.setItem('atlas_exec_focus_tab_v1', tab);
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleDensity = (compactNext: boolean) => {
    setIsCompact(compactNext);
    try {
      window.localStorage.setItem('atlas_exec_density_v1', compactNext ? 'compact' : 'comfortable');
    } catch {
      // ignore storage errors
    }
  };

  const [nlInput, setNlInput] = useState<string>('');
  const [execQueueFilter, setExecQueueFilter] = useState<'ALL' | 'COMMANDS' | 'RECOMMENDATIONS' | 'INCIDENTS'>('ALL');
  const [commandBanner, setCommandBanner] = useState<{
    kind: 'OK' | 'ERR';
    message: string;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Quick Direct Order Dispatch State
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [orderQtyInput, setOrderQtyInput] = useState<string>('0.25');
  const [orderPriceInput, setOrderPriceInput] = useState<string>(() =>
    selectedAsset.price.toFixed(selectedAsset.decimals)
  );

  useEffect(() => {
    setOrderPriceInput(selectedAsset.price.toFixed(selectedAsset.decimals));
  }, [selectedAsset.symbol, selectedAsset.price, selectedAsset.decimals]);

  const mcc = useMccTelemetry({
    symbol: selectedAsset.symbol,
    timeframe,
    operatingMode,
    pollIntervalMs: 3000,
    includeAaci: true,
  });

  const hasActiveMacroCountdown = Boolean(mcc.projection?.riskGuardian?.macroAndShockGuard?.nextEvent?.scheduledAtUtc);

  useEffect(() => {
    if (!hasActiveMacroCountdown) return;
    const tickTimer = setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => clearInterval(tickTimer);
  }, [hasActiveMacroCountdown]);

  useEffect(() => {
    const k = subViewTrigger?.key;
    if (!k || typeof document === 'undefined') return;
    const targetId =
      k === 'MARKET_ANALYTICS'
        ? 'mcc-zone-verdicts'
        : k === 'RISK_AUTOPILOT'
        ? 'mcc-zone-evidence'
        : k === 'AACI_EVENTS'
        ? 'mcc-zone-bus'
        : 'mcc-zone-top';
    const el = document.getElementById(targetId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [subViewTrigger]);

  const proj = mcc.projection;
  const strip = proj?.systemStrip;
  const fin = proj?.financialLedger?.consolidated;
  const math = proj?.mathematicalIntelligence;
  const marketIntel = proj?.marketIntelligence;
  const risk = proj?.riskGuardian;
  const macro = risk?.macroAndShockGuard;
  const replay = risk?.isolatedReplay;
  const autopilot = proj?.autopilot;
  const eventStream = proj?.eventStream ?? proj?.eventIntelligence;
  const liveOpenPositions = useMemo(() => {
    const projected = proj?.strategyIntelligence?.openPositions;
    if (Array.isArray(projected) && projected.length > 0) return projected;
    return paperPositions;
  }, [proj?.strategyIntelligence?.openPositions, paperPositions]);
  const riskVetoes = useMemo(
    () => (Array.isArray(risk?.recentRejections) ? risk.recentRejections : []),
    [risk?.recentRejections]
  );
  const supervisorSummary = mcc.supervisorReport?.summary ?? null;

  const macroCountdown = formatMacroCountdown(macro?.nextEvent?.scheduledAtUtc, nowTickMs);
  const openIncidents = useMemo(
    () => incidents.filter((inc) => !inc.resolved),
    [incidents]
  );

  const serverKsTripped =
    killSwitchActive || risk?.killSwitchFsm?.state === 'HALTED_LATCHED' || Boolean(strip?.killSwitchActive);

  const decomposedHealth = useMemo(() => {
    const staleCount = assets.filter((a) => a.feedSource !== 'LIVE_PUBLIC_API').length;
    return evaluateDecomposedHealthDomains({
      streamStatus,
      staleFeedsCount: 0,
      disconnectedFeedsCount: streamStatus === 'OFFLINE' ? 1 : 0,
      totalFeedsCount: Math.max(1, assets.length),
      brokerDisconnectedCount: 0,
      brokerSimulatedCount: staleCount > 0 ? 1 : 0,
      auditChainValid: eventStream?.integrity?.chainValid ?? true,
      reconDivergedCount: 0,
      reconPendingCount: 0,
      aaciStatus: mcc.aaciStatus ? 'NOMINAL' : 'LIMITED',
      killSwitchState: serverKsTripped ? 'TRIGGERED' : 'ARMED',
      uncertainOrdersCount: workingOrders.length,
      governanceViolationsCount: 0,
    });
  }, [assets, streamStatus, serverKsTripped, eventStream?.integrity?.chainValid, mcc.aaciStatus, workingOrders.length]);
  const nominalDomainsCount = decomposedHealth.domains.filter((d) => d.state === 'NOMINAL').length;

  const consolidatedEquityUsd = fin?.equity?.usd ?? fin?.equityUsd ?? portfolioSnapshot?.equityUsd ?? 0;
  const fxUgxRate = proj?.financialLedger?.fxUsdUgxRate ?? 3720;
  const consolidatedEquityUgx = fin?.equity?.ugx ?? Math.round(consolidatedEquityUsd * fxUgxRate);
  const netPnlUsd = fin?.netPnl?.usd ?? fin?.netPnlUsd ?? dailyPnL;
  const netPnlUgx = fin?.netPnl?.ugx ?? Math.round(netPnlUsd * fxUgxRate);
  const rawWithdrawableCashUsd =
    proj?.financialLedger?.cashLedger?.withdrawable?.usd ??
    Math.max(0, portfolioSnapshot?.freeMarginUsd ?? 0);
  const reserveAdjustment = useMemo(
    () =>
      computeReserveAdjustedWithdrawable({
        equityUsd: consolidatedEquityUsd,
        reserveFloorPct: DEFAULT_RESERVE_FLOOR_PCT,
        pendingWithdrawalsUsd: 0,
        lockedMarginUsd: Math.max(0, consolidatedEquityUsd - rawWithdrawableCashUsd),
      }),
    [consolidatedEquityUsd, rawWithdrawableCashUsd]
  );
  const withdrawableCashUsd = reserveAdjustment.withdrawableUsd;
  const withdrawableCashUgx = Math.round(withdrawableCashUsd * fxUgxRate);
  const ledgerCompletenessPct = proj?.financialLedger?.completenessPct ?? 100;
  const passedGates = (risk?.gates ?? []).filter((g: { passed: boolean }) => g.passed).length;
  const totalGates = Math.max(5, (risk?.gates ?? []).length);

  // Wave 1 #3: Enforce freshness gate — archived HISTORICAL_DATASET or paused replay yields 0% live health
  const liveAssetIds = assets
    .filter((a) => a.feedSource === 'LIVE_PUBLIC_API')
    .map((a) => a.symbol);
  const freshnessGate = useMemo(
    () =>
      evaluateFreshnessGate({
        feedSource:
          strip?.feedConnectors?.some((c: { source?: string }) => c.source === 'LIVE_PUBLIC_API')
            ? 'LIVE_PUBLIC_API'
            : selectedAsset.feedSource ?? 'SIMULATED',
        replayPaused: Boolean(replay?.paused),
        liveFeedIds: liveAssetIds,
        totalFeeds: Math.max(1, assets.length),
      }),
    [assets.length, liveAssetIds, replay?.paused, selectedAsset.feedSource, strip?.feedConnectors]
  );

  // Wave 2 #9: Banner monotonicity — active HIGH/CRITICAL incidents cap posture score & block NOMINAL
  const worstActiveSeverity: AuditSeverityLevel = useMemo(() => {
    if (serverKsTripped || openIncidents.some((i) => i.severity === 'CRITICAL')) return 'CRITICAL';
    if (openIncidents.some((i) => i.severity === 'WARNING')) return 'HIGH';
    if (decomposedHealth.overallSystemState === 'HALTED') return 'CRITICAL';
    if (decomposedHealth.overallSystemState === 'DEGRADED') return 'HIGH';
    return 'NONE';
  }, [decomposedHealth.overallSystemState, openIncidents, serverKsTripped]);

  const effectiveHealthBanner = useMemo(
    () =>
      computeHealthBanner(
        worstActiveSeverity,
        supervisorSummary?.postureScore ?? (decomposedHealth.overallSystemState === 'NOMINAL' ? 100 : 70)
      ),
    [decomposedHealth.overallSystemState, supervisorSummary?.postureScore, worstActiveSeverity]
  );

  const effectiveStreamStats = streamStats ?? {
    connectedVenues: freshnessGate.liveFeedCount,
    totalVenues: Math.max(1, strip?.feedConnectors?.length ?? assets.length),
    ingestionRateMsgSec: Number(proj?.benchmarks?.ingestionRateMsgSec ?? 0),
    dataQualityScore: freshnessGate.isLive
      ? (strip?.marketDataHealth === 'DEGRADED' ? 75 : freshnessGate.dataHealthPct)
      : 0,
  };

  const openDriftCount = brokerReconciliations.filter((r) => r.status === 'OPEN').length;
  const reconStatusPct =
    brokerReconciliations.length === 0
      ? 100
      : Math.round(((brokerReconciliations.length - openDriftCount) / brokerReconciliations.length) * 100);
  const wsConnectedPct =
    streamStatus === 'CONNECTED'
      ? Math.round((effectiveStreamStats.connectedVenues / Math.max(1, effectiveStreamStats.totalVenues)) * 100)
      : streamStatus === 'RECONNECTING'
      ? 50
      : 0;
  const roadmapSummary = dynamicRoadmapProgress ?? getMasterRoadmapProgressSummary();

  const handleExportTelemetrySnapshot = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const payload = {
      exportedAtUtc: new Date().toISOString(),
      operatingMode,
      liveTradingEnabled: false,
      symbol: selectedAsset.symbol,
      timeframe,
      equityUsd: consolidatedEquityUsd,
      dailyPnlUsd: netPnlUsd,
      openPositions: liveOpenPositions,
      workingOrders,
      healthState: decomposedHealth.overallSystemState,
      streamStats: effectiveStreamStats,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `atlas-telemetry-${selectedAsset.symbol.replace('/', '-')}-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setCommandBanner({
      kind: 'OK',
      message: `Exported live telemetry snapshot for ${selectedAsset.symbol} (${timeframe}).`,
    });
  };

  const commandTelemetryMeta = useMemo(
    () =>
      deriveUnifiedTelemetryMeta({
        sourceLabel:
          marketIntel?.feedSource === 'LIVE_PUBLIC_API'
            ? `${marketIntel?.externalVenue ?? 'PUBLIC_API'} / MCC PROJECTION`
            : 'SERVER MCC PROJECTION',
        feedSource: math?.dataSource ?? marketIntel?.feedSource ?? selectedAsset.feedSource,
        lastUpdatedIso: proj?.generatedAtUtc ?? null,
        streamStatus,
        killSwitchActive: serverKsTripped,
        openDriftCount: (strip?.brokerStatuses ?? []).filter(
          (b: { uncertainSymbolsCount?: number }) => (b.uncertainSymbolsCount ?? 0) > 0
        ).length,
        calibrationPassed: math?.calibration?.calibrationGatePassed ?? undefined,
        dataHealthy: strip?.marketDataHealth !== 'DEGRADED',
        loadError: mcc.loadError,
        operatingMode,
      }),
    [
      marketIntel?.feedSource,
      marketIntel?.externalVenue,
      math?.dataSource,
      math?.calibration?.calibrationGatePassed,
      selectedAsset.feedSource,
      proj?.generatedAtUtc,
      streamStatus,
      serverKsTripped,
      strip?.brokerStatuses,
      strip?.marketDataHealth,
      mcc.loadError,
      operatingMode,
    ]
  );

  const priorityConditions = useMemo(() => {
    const staleFeedsCount = (strip?.feedConnectors ?? []).filter(
      (f: { status?: string }) => f.status && f.status !== 'ONLINE' && f.status !== 'CONNECTED'
    ).length;
    const disconnectedBrokersCount = (strip?.brokerStatuses ?? []).filter(
      (b: { sessionStatus?: string }) => b.sessionStatus === 'DISCONNECTED' || b.sessionStatus === 'ERROR'
    ).length;
    const brokerDriftCount = (strip?.brokerStatuses ?? []).reduce(
      (sum: number, b: { uncertainSymbolsCount?: number }) => sum + (b.uncertainSymbolsCount ?? 0),
      0
    );

    return evaluateInterfaceIntelligence({
      symbol: selectedAsset.symbol,
      regime: String(proj?.marketState?.volatility?.regime ?? marketIntel?.regime ?? 'BALANCED'),
      structuralBreakActive: Boolean(math?.structuralBreakActive),
      volBucket: proj?.marketState?.volatility?.bucket ?? null,
      volatilityShockGuardActive: Boolean(macro?.volatilityShockGuardActive),
      garchAnnualizedVolPct: marketIntel?.garchAnnualizedVolPct ?? null,
      calibrationGatePassed: Boolean(math?.calibration?.calibrationGatePassed ?? true),
      calibrationSampleSize: Number(math?.sampleSize ?? 30),
      ece: typeof math?.calibration?.ece === 'number' ? math.calibration.ece : null,
      maxFeatureDriftPsi: Number(math?.maxFeatureDriftPsi ?? proj?.observabilitySummary?.maxFeatureDriftPsi ?? 0),
      entropyBits: typeof math?.entropyBits === 'number' ? math.entropyBits : null,
      streamStatus,
      staleFeedsCount,
      sequenceContinuity: marketIntel?.sequenceContinuity ?? null,
      disconnectedBrokersCount,
      brokerDriftCount,
      recentVetoesCount: riskVetoes.length,
      passedGates: risk?.gates?.length ? passedGates : totalGates,
      totalGates,
      varUtilizationPct: portfolioSnapshot?.varUtilizationPct ?? 0,
      survivalState: proj?.capitalExposureIntelligence?.survivalMonitor?.currentState ?? 'NORMAL',
      killSwitchState: serverKsTripped ? 'HALTED_LATCHED' : risk?.killSwitchFsm?.state ?? 'ARMED',
      openIncidentsCount: openIncidents.length,
      auditChainValid: eventStream?.integrity?.chainValid ?? true,
    });
  }, [
    strip?.feedConnectors,
    strip?.brokerStatuses,
    selectedAsset.symbol,
    proj?.marketState?.volatility?.regime,
    proj?.marketState?.volatility?.bucket,
    proj?.observabilitySummary?.maxFeatureDriftPsi,
    proj?.capitalExposureIntelligence?.survivalMonitor?.currentState,
    marketIntel?.regime,
    marketIntel?.garchAnnualizedVolPct,
    marketIntel?.sequenceContinuity,
    math?.structuralBreakActive,
    math?.calibration?.calibrationGatePassed,
    math?.calibration?.ece,
    math?.sampleSize,
    math?.maxFeatureDriftPsi,
    math?.entropyBits,
    macro?.volatilityShockGuardActive,
    streamStatus,
    riskVetoes.length,
    risk?.gates?.length,
    risk?.killSwitchFsm?.state,
    passedGates,
    totalGates,
    portfolioSnapshot?.varUtilizationPct,
    serverKsTripped,
    openIncidents.length,
    eventStream?.integrity?.chainValid,
  ]);

  const exceptionalPriorityConditions = useMemo(
    () =>
      priorityConditions.filter(
        (c) => c.severity === 'CRITICAL' || c.severity === 'HIGH'
      ),
    [priorityConditions]
  );

  const awaitingCommands = (mcc.aaciStatus?.commands ?? []).filter(
    (c) => c.state === 'AWAITING_APPROVAL' || c.state === 'UNKNOWN_PENDING_RECONCILIATION'
  );
  const pendingRecs = (mcc.aaciStatus?.recommendations ?? []).filter(
    (r) => r.decisionState === 'PENDING'
  );

  const allCommandHistory = useMemo(() => {
    const merged = [
      ...mcc.commandTracker,
      ...((risk?.commandsHistory ?? []) as typeof mcc.commandTracker),
    ];
    const seen = new Set<string>();
    return merged
      .filter((cmd) => {
        if (!cmd?.commandId || seen.has(cmd.commandId)) return false;
        seen.add(cmd.commandId);
        return true;
      })
      .slice(0, 6);
  }, [mcc.commandTracker, risk?.commandsHistory]);

  const handleGlobalKillSwitchClick = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction('KILL_SWITCH');
    setCommandBanner(null);
    try {
      if (onToggleKillSwitch) {
        await onToggleKillSwitch(
          serverKsTripped ? 'RESET' : 'TRIGGER',
          serverKsTripped
            ? 'Operator reset kill switch from Command & Control Panel'
            : 'Operator emergency halt issued from Command & Control Panel'
        );
      } else {
        await mcc.dispatchCommand(
          serverKsTripped ? 'CompleteKillSwitchRecovery' : 'TriggerGlobalKillSwitch',
          {
            reason: 'Command & Control Panel operator override',
          }
        );
      }
      setCommandBanner({
        kind: 'OK',
        message: serverKsTripped
          ? 'Kill switch recovery dispatched to Risk Guardian & OMS.'
          : 'Emergency kill switch engaged across all execution venues.',
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Kill switch command rejected.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickOrderDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    const qty = Number(orderQtyInput);
    const px = Number(orderPriceInput);
    if (!Number.isFinite(qty) || qty <= 0) {
      setCommandBanner({ kind: 'ERR', message: 'Order quantity must be positive.' });
      return;
    }
    if (orderType === 'LIMIT' && (!Number.isFinite(px) || px <= 0)) {
      setCommandBanner({ kind: 'ERR', message: 'Limit price must be positive.' });
      return;
    }

    setBusyAction('QUICK_ORDER');
    setCommandBanner(null);
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `mcc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

    try {
      const res = await authorizedFetch('/api/paper/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          side: orderSide,
          type: orderType,
          quantity: qty,
          price: orderType === 'MARKET' ? selectedAsset.price : px,
          executionMode: operatingMode === 'ASSISTED' ? 'ASSISTED' : 'MANUAL',
          idempotencyKey,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setCommandBanner({
          kind: 'ERR',
          message: data.reason || data.error || `Order blocked (${res.status})`,
        });
        return;
      }

      if (onOrderSubmitted && (data.status === 'FILLED' || data.status === 'PARTIALLY_FILLED' || data.workingOrder)) {
        const ord: Order =
          data.workingOrder ?? {
            id: data.orderId,
            symbol: selectedAsset.symbol,
            side: orderSide,
            type: orderType,
            quantity: qty,
            price: orderType === 'MARKET' ? selectedAsset.price : px,
            executedPrice: data.fillDetails?.executedPrice ?? selectedAsset.price,
            notional: data.fillDetails?.notional ?? qty * selectedAsset.price,
            status: data.status ?? 'FILLED',
            executionMode: operatingMode === 'ASSISTED' ? 'ASSISTED' : 'MANUAL',
            venue: data.fillDetails?.venue ?? 'PAPER_SIM_VENUE',
            timestamp: new Date().toLocaleTimeString(),
            feeBps: data.fillDetails?.feeBps ?? 3.5,
          };
        onOrderSubmitted(ord, idempotencyKey, data.portfolio, data.fillDetails?.realizedPnlDeltaUsd);
      }

      setCommandBanner({
        kind: 'OK',
        message: `${orderSide} ${qty} ${selectedAsset.symbol} (${orderType}) -> ${data.status ?? 'SUBMITTED'}`,
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Order dispatch error.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePollDataPlane = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction('POLL_DATA_PLANE');
    setCommandBanner(null);
    try {
      const res = await authorizedFetch('/api/market/data-plane-poll', { method: 'POST' });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setCommandBanner({
          kind: 'ERR',
          message: data.reason || data.error || 'Data plane poll blocked.',
        });
        return;
      }
      setCommandBanner({
        kind: 'OK',
        message: `Data plane synced ${data.nodeSync?.liveCount ?? 0} live public feeds.`,
      });
      await mcc.fetchProjection();
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : 'Data plane poll unreachable.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunCommand = async (
    actionId: string,
    label: string,
    fn: () => Promise<unknown>
  ) => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setBusyAction(actionId);
    setCommandBanner(null);
    try {
      await fn();
      setCommandBanner({ kind: 'OK', message: `${label} dispatched and acknowledged.` });
    } catch (err) {
      setCommandBanner({
        kind: 'ERR',
        message: err instanceof Error ? err.message : `${label} failed.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleNlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlInput.trim()) return;
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    await mcc.handleAaciQuery(nlInput.trim());
  };

  const runQuickIntent = async (prompt: string) => {
    setNlInput(prompt);
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    await mcc.handleAaciQuery(prompt);
  };

  const dominantRegime =
    proj?.marketState?.volatility?.regime ??
    marketIntel?.regime ??
    'BALANCED';

  const utilityVerdict =
    math?.utility?.recommendedAction ??
    (serverKsTripped ? 'BLOCKED' : 'MONITOR');

  const posteriorLabel =
    math?.calibration?.calibrationGatePassed && Array.isArray(math?.hypotheses) && math.hypotheses[0]?.calibratedPosterior != null
      ? `${(math.hypotheses[0].calibratedPosterior * 100).toFixed(1)}%`
      : 'Withheld';

  const divisionAnswers: Array<{
    division: string;
    tab: DeskTab;
    subView?: string;
    status: string;
    statusTone: string;
    metric: string;
    cta: string;
  }> = [
    {
      division: 'Market Observatory & Structure',
      tab: 'MARKET_OBSERVATORY',
      status: streamStatus,
      statusTone: streamStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-blue-300',
      metric: `${selectedAsset.symbol} · ${dominantRegime}`,
      cta: 'Observatory',
    },
    {
      division: 'Data Plane & Instrument Feed',
      tab: 'INSTRUMENT_MASTER',
      status: strip?.feedHealth ?? 'ONLINE',
      statusTone: 'text-blue-300',
      metric: `${assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length}/${assets.length} Live Assets`,
      cta: 'Feeds',
    },
    {
      division: 'Mathematical & Quant Lab',
      tab: 'QUANTITATIVE_RESEARCH',
      status: math?.calibration?.calibrationGatePassed ? 'CALIBRATED' : 'GUARDED',
      statusTone: math?.calibration?.calibrationGatePassed ? 'text-emerald-400' : 'text-blue-300',
      metric: `Posterior ${posteriorLabel}`,
      cta: 'Quant Lab',
    },
    {
      division: 'Strategy Research & Queue',
      tab: 'STRATEGY_LAB',
      status: `${(proj?.strategyIntelligence?.candidates ?? []).length} Candidates`,
      statusTone: 'text-blue-300',
      metric: 'Walk-Forward + Dual Lanes',
      cta: 'Strategy Lab',
    },
    {
      division: 'AI Intelligence & AACI',
      tab: 'AI_INTELLIGENCE',
      subView: 'SUPERVISORY_AACI',
      status: `${awaitingCommands.length + pendingRecs.length} Pending`,
      statusTone: awaitingCommands.length > 0 ? 'text-blue-300' : 'text-emerald-400',
      metric: `${(mcc.aaciStatus?.situations ?? []).length} Situations`,
      cta: 'AI Desk',
    },
    {
      division: 'Execution Desk & Brokers',
      tab: 'EXECUTION_DESK',
      status: serverKsTripped ? 'HALTED' : 'PAPER ARMED',
      statusTone: serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]',
      metric: `${paperPositions.length} Pos · ${workingOrders.length} Working`,
      cta: 'Execution',
    },
    {
      division: 'Risk Guardian & Cash Treasury',
      tab: 'RISK_CAPITAL',
      subView: 'CAPITAL_TREASURY',
      status: `${passedGates}/${totalGates} Gates`,
      statusTone: passedGates === totalGates ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]',
      metric: formatUsd(consolidatedEquityUsd),
      cta: 'Treasury',
    },
    {
      division: 'Audit, Topology & Capabilities',
      tab: 'AUDIT_GOVERNANCE',
      subView: 'EVENT_CHAIN',
      status: decomposedHealth.overallSystemState,
      statusTone:
        decomposedHealth.overallSystemState === 'NOMINAL' ? 'text-emerald-400' : 'text-blue-300',
      metric: `${nominalDomainsCount}/9 Domains`,
      cta: 'Audit',
    },
  ];

  const showOverview = execFocusTab === 'ALL' || execFocusTab === 'OVERVIEW';
  const showMarket = execFocusTab === 'ALL' || execFocusTab === 'MARKET';
  const showRisk = execFocusTab === 'ALL' || execFocusTab === 'RISK';
  const showOperationalCore = execFocusTab === 'ALL' || execFocusTab === 'MARKET' || execFocusTab === 'RISK';
  const showEvidence = execFocusTab === 'ALL' || execFocusTab === 'EVIDENCE';

  return (
    <div ref={rootRef} id="mcc-zone-top" className={isCompact ? 'space-y-3.5' : 'space-y-5'}>
      {/* Unified Telemetry Provenance Strip */}
      <TelemetryProvenanceBar meta={commandTelemetryMeta} scopeLabel={`${selectedAsset.symbol} (${timeframe})`} />

      {/* Executive Focus Tabs & Density Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
        <div
          role="tablist"
          aria-label="Executive workspace focus tabs"
          className="inline-flex flex-wrap items-center gap-1 font-mono text-[11px]"
        >
          {(
            [
              { id: 'ALL', label: 'All Views' },
              { id: 'OVERVIEW', label: 'Overview' },
              { id: 'MARKET', label: 'Market & Execution' },
              { id: 'RISK', label: 'Risk & Health' },
              { id: 'EVIDENCE', label: 'Evidence & Ledger' },
            ] as const
          ).map((tab) => {
            const active = execFocusTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectFocusTab(tab.id)}
                className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Layout density"
          className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-0.5 font-mono text-[10.5px] shrink-0"
        >
          <button
            type="button"
            aria-pressed={!isCompact}
            onClick={() => handleToggleDensity(false)}
            className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              !isCompact
                ? 'bg-[var(--bg-panel)] text-[var(--text-primary)] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Comfortable
          </button>
          <button
            type="button"
            aria-pressed={isCompact}
            onClick={() => handleToggleDensity(true)}
            className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              isCompact
                ? 'bg-[var(--bg-panel)] text-[var(--text-primary)] font-semibold shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Compact
          </button>
        </div>
      </div>

      {/* PRIMARY OWNER CAPITAL & OUTCOME COMMAND SURFACE */}
      {showOverview && (
      <OwnerCapitalCommandPanel
        isAuthenticated={isAuthenticated}
        verifiedCapitalUsd={consolidatedEquityUsd}
        verifiedCapitalUgx={consolidatedEquityUgx}
        initialCapitalUsd={portfolioSnapshot?.initialCapitalUsd ?? 1_000_000}
        netProfitUsd={netPnlUsd}
        netProfitUgx={netPnlUgx}
        dailyPnlUsd={portfolioSnapshot?.dailyPnlUsd ?? dailyPnL}
        availableWithdrawalsUsd={withdrawableCashUsd}
        availableWithdrawalsUgx={withdrawableCashUgx}
        ledgerCompletenessPct={ledgerCompletenessPct}
        openPositionsCount={liveOpenPositions.length}
        annualObjectiveStatus={proj?.annualProfitObjective?.status ?? 'PAPER_GUARDED'}
        serverKsTripped={serverKsTripped}
        passedGates={passedGates}
        totalGates={totalGates}
        survivalState={proj?.capitalExposureIntelligence?.survivalMonitor?.currentState ?? 'NORMAL'}
        selfInterrogation={mcc.selfInterrogation}
        interrogationBusy={mcc.interrogationBusy}
        criticalIncidents={openIncidents.filter((i) => i.severity === 'CRITICAL')}
        onRunInterrogationCycle={mcc.handleRunInterrogationCycle}
        onResolveEscalation={mcc.handleResolveEscalation}
        onOpenAuth={() => openAuthModal('SIGN_IN')}
        onNavigateTab={onNavigateTab}
        compact={isCompact}
      />
      )}

      {/* Exceptional Owner-Only Priority Alerts (Critical / High unresolved safeguards) */}
      {showOverview && exceptionalPriorityConditions.length > 0 && (
        <section
          aria-label="Interface Intelligence Priority Conditions"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-shell)]/60">
            <div className="flex items-center gap-2 text-[13px] font-display font-semibold text-[var(--text-primary)]">
              <AlertTriangle className="w-4 h-4 text-[var(--status-amber)] shrink-0" />
              <span>Exceptional Safeguard Alerts ({exceptionalPriorityConditions.length} Active)</span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Owner attention queue · Routine checks automated internally
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {exceptionalPriorityConditions.slice(0, 6).map((cond) => {
              const isCritical = cond.severity === 'CRITICAL';
              const isHigh = cond.severity === 'HIGH';
              const rowBg = isCritical
                ? 'bg-[var(--status-red-bg)]/60 hover:bg-[var(--status-red-bg)]'
                : 'hover:bg-[var(--bg-elevated)]/40';
              const labelTone = isCritical
                ? 'text-[var(--status-red)]'
                : isHigh
                ? 'text-[var(--status-amber)]'
                : 'text-[var(--accent-cyan)]';

              return (
                <div
                  key={cond.id}
                  className={`px-4 sm:px-5 py-3.5 ${rowBg} flex flex-wrap items-center justify-between gap-3 transition-colors`}
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
                      <span className={`font-mono text-[10.5px] font-semibold uppercase tracking-wide ${labelTone}`}>
                        {cond.severity}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        {cond.category.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="font-semibold text-[var(--text-primary)] break-words">{cond.title}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums break-words">
                      {cond.evidence}
                    </div>
                  </div>
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(cond.target.tab, cond.target.subViewKey)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] hover:border-[var(--accent-cyan)]/50 text-[11px] font-medium text-[var(--accent-cyan)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{cond.target.actionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ZONE 1: Sovereign Command Strip & Global Controls */}
      {showOverview && (
      <section
        aria-label="Sovereign Command Strip"
        className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] ${
          isCompact ? 'p-3.5 sm:p-4 space-y-3' : 'p-4 sm:p-5 space-y-4'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-lg border border-[var(--accent-cyan)]/30 bg-[var(--accent-cyan)]/8 flex items-center justify-center shrink-0 mt-0.5">
              <Terminal className="w-4 h-4 text-[var(--accent-cyan)]" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-[var(--text-secondary)]">
                <h1 className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] font-display leading-snug">
                  ATLAS SOVEREIGN COMMAND &amp; CONTROL PANEL
                </h1>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <span
                  className={`font-semibold text-[11px] ${
                    decomposedHealth.overallSystemState === 'NOMINAL' && !serverKsTripped
                      ? 'text-[var(--status-green)]'
                      : 'text-[var(--accent-cyan)]'
                  }`}
                >
                  SYSTEM {serverKsTripped ? 'HALTED' : decomposedHealth.overallSystemState}
                </span>
                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
                  className="inline-flex items-center gap-1 text-[var(--status-green)] font-semibold text-[10.5px] hover:underline break-all text-left"
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
                </button>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed max-w-3xl">
                Central executive authority across Execution, Risk Guardian, Treasury, Data Plane, Strategy &amp; AACI Supervisory Intelligence.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs shrink-0">
            <select
              aria-label="Command instrument"
              value={selectedAsset.symbol}
              onChange={(e) => {
                const match = assets.find((a) => a.symbol === e.target.value);
                if (match) onSelectAsset(match);
              }}
              className="px-3 py-2 rounded-lg atlas-input font-mono font-semibold"
            >
              {assets.map((asset) => (
                <option key={asset.symbol} value={asset.symbol}>
                  {asset.symbol} · ${asset.price.toLocaleString(undefined, { maximumFractionDigits: asset.decimals })}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 rounded-lg atlas-segmented-group font-mono">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onTimeframeChange(tf)}
                  className={`px-2.5 py-1 rounded-md text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                    timeframe === tf
                      ? 'bg-blue-500/20 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <select
              aria-label="Operating mode"
              value={operatingMode}
              onChange={(e) => setOperatingMode(e.target.value as MccOperatingMode)}
              className="px-3 py-2 rounded-lg atlas-input font-mono text-blue-300 font-semibold"
            >
              {OPERATING_MODES.map((m) => (
                <option key={m} value={m}>
                  Mode: {m}
                </option>
              ))}
            </select>

            {onOpenCopilot && (
              <button
                type="button"
                onClick={() => onOpenCopilot(selectedAsset.symbol)}
                className="px-3.5 py-2 rounded-lg atlas-glass-subnode text-blue-200 hover:text-white font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                <span>Intelligence Copilot</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction === 'KILL_SWITCH'}
              onClick={() => void handleGlobalKillSwitchClick()}
              className={`px-4 py-2 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 border ${
                serverKsTripped
                  ? 'bg-emerald-700/90 hover:bg-emerald-600 border-emerald-500/35 text-emerald-50'
                  : 'bg-[var(--status-red-bg)] hover:bg-[var(--status-red)]/15 border-[var(--status-red-border)] text-[var(--status-red)]'
              }`}
            >
              {serverKsTripped ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Recover Kill Switch</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Emergency Halt</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Interactive Status Strip & Natural-Language Command Bar */}
        <div className="space-y-3 pt-3.5 border-t border-[var(--border-subtle)] text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE')}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors"
              >
                Health{' '}
                <strong
                  className={
                    effectiveHealthBanner.status === 'NOMINAL'
                      ? 'text-[var(--status-green)]'
                      : worstActiveSeverity === 'CRITICAL'
                      ? 'text-[var(--status-red)]'
                      : 'text-[var(--status-amber)]'
                  }
                >
                  {effectiveHealthBanner.status} {effectiveHealthBanner.postureScore}/100
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab?.('BROKER_DASHBOARD')}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors"
              >
                Stream{' '}
                <strong className={streamStatus === 'CONNECTED' ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'}>
                  {streamStatus}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab?.('MARKET_OBSERVATORY')}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors"
              >
                Macro{' '}
                <strong className={macro?.restrictionActive ? 'text-[var(--status-red)]' : 'text-[var(--text-primary)]'}>
                  {macroCountdown ?? 'Clear'}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab?.('ALERT_CONSOLE')}
                className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors"
              >
                Incidents{' '}
                <strong className={openIncidents.length > 0 ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'}>
                  {openIncidents.length}
                </strong>
              </button>
            </div>

            <form onSubmit={(e) => void handleNlSubmit(e)} className="flex items-center gap-2 flex-1 min-w-[260px] max-w-xl">
              <input
                type="text"
                value={nlInput}
                onChange={(e) => setNlInput(e.target.value)}
                placeholder="Ask or command: Why is ATLAS blocked?"
                aria-label="Command centre natural language query"
                className="flex-1 px-3 py-1.5 rounded-lg atlas-input text-[11px] font-mono placeholder:text-[var(--text-muted)]"
              />
              <button
                type="submit"
                disabled={mcc.nlBusy || !nlInput.trim()}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                <CornerDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{mcc.nlBusy ? 'Dispatching...' : 'Issue Intent'}</span>
              </button>
            </form>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="text-[var(--text-muted)] mr-1">Quick prompts:</span>
            {[
              'Why is ATLAS blocked?',
              'Summarize risk gates',
              'Check broker sync',
              "Review today's PnL",
            ].map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={mcc.nlBusy}
                onClick={() => void runQuickIntent(prompt)}
                className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)]/50 text-[var(--text-secondary)] hover:text-[var(--accent-cyan)] transition-colors disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        {/* Inline NL Response & Staged Command Proposal */}
        {mcc.nlLastResponse && (
          <div className="p-4 rounded-lg border border-blue-500/25 bg-slate-500/[0.04] text-xs space-y-2">
            <div className="flex items-center justify-between gap-2 font-mono">
              <span className="text-blue-300 font-semibold">
                Supervisory Verdict · {mcc.nlLastResponse.intent}
              </span>
              <span className="text-slate-400">{mcc.nlLastResponse.epistemicTag}</span>
            </div>
            <div className="text-slate-100 font-semibold text-sm">{mcc.nlLastResponse.headline}</div>
            <p className="text-slate-300 leading-relaxed">
              {mcc.nlLastResponse.answerLines.join(' ')}
            </p>
            {mcc.nlLastResponse.proposedCommand && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 font-mono">
                <span className="text-blue-300">
                  Staged Command: {mcc.nlLastResponse.proposedCommand.commandType} ({mcc.nlLastResponse.proposedCommand.state})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void mcc.handleAaciApproveCommand(
                        mcc.nlLastResponse!.proposedCommand!.commandId,
                        mcc.nlLastResponse!.proposedCommand!.operationDigest
                      )
                    }
                    className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap shrink-0"
                  >
                    Approve &amp; Execute
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void mcc.handleAaciRejectCommand(mcc.nlLastResponse!.proposedCommand!.commandId)
                    }
                    className="px-3 py-1.5 rounded-md border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)] font-semibold whitespace-nowrap shrink-0"
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {commandBanner && (
          <div
            className={`px-4 py-2.5 rounded-lg border text-xs font-mono flex items-center justify-between gap-2 ${
              commandBanner.kind === 'OK'
                ? 'bg-[var(--status-green)]/10 border-[var(--status-green)]/30 text-[var(--status-green)]'
                : 'bg-[var(--status-red-bg)] border-[var(--status-red-border)] text-[var(--status-red)]'
            }`}
          >
            <span>{commandBanner.message}</span>
            <button
              type="button"
              onClick={() => setCommandBanner(null)}
              className="underline shrink-0 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>
      )}

      {/* ZONE 2: Deduplicated Real-Time Command Telemetry Strip */}
      {showOverview && (
      <CommandTelemetryStrip
        ticksPerSec={effectiveStreamStats.ingestionRateMsgSec}
        totalTicksNormalized={Number(proj?.benchmarks?.totalTicksNormalized ?? 0)}
        consolidatedEquityUsd={consolidatedEquityUsd}
        netPnlUsd={netPnlUsd}
        dominantRegime={String(dominantRegime)}
        utilityVerdict={String(utilityVerdict)}
        posteriorLabel={posteriorLabel}
        projectionLatencyP95Ms={
          typeof proj?.benchmarks?.projectionLatencyMs?.p95 === 'number'
            ? proj.benchmarks.projectionLatencyMs.p95
            : null
        }
        autopilotEnabled={Boolean(autopilot?.enabled)}
        openPositionsCount={liveOpenPositions.length}
        workingOrdersCount={workingOrders.length}
        nominalDomainsCount={nominalDomainsCount}
        auditChainValid={eventStream?.integrity?.chainValid !== false}
        connectedVenues={effectiveStreamStats.connectedVenues}
        totalVenues={effectiveStreamStats.totalVenues}
        oosSampleSize={Number(math?.sampleSize ?? 0)}
        calibrationPassed={Boolean(math?.calibration?.calibrationGatePassed ?? true)}
        streamStatus={streamStatus}
        serverKsTripped={serverKsTripped}
        passedGates={passedGates}
        totalGates={totalGates}
        varUtilizationPct={portfolioSnapshot?.varUtilizationPct ?? 0}
        grossLeverage={portfolioSnapshot?.grossLeverage ?? 0}
        onNavigateTab={onNavigateTab}
        deduplicated
        compact={isCompact}
      />
      )}

      {/* ZONE 2B: Interactive Market Watch & Execution Screener | Live Candlestick, Portfolio & Risk Guardian */}
      {showMarket && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-7 flex flex-col justify-between">
          <IntelligenceDomainsAndModulesGrid
            assets={assets}
            onSelectAsset={onSelectAsset}
            streamStatus={streamStatus}
            selectedSymbol={selectedAsset.symbol}
            dominantRegime={String(dominantRegime)}
            openPositionsCount={liveOpenPositions.length}
            awaitingApprovalsCount={awaitingCommands.length + pendingRecs.length}
            openIncidentsCount={openIncidents.length}
            strategiesCount={(proj?.strategyIntelligence?.candidates ?? []).length}
            onNavigateTab={onNavigateTab}
          />
        </div>

        <div className="xl:col-span-5 flex">
          <div className="w-full">
            <LiveMarketAndPortfolioPanels
              assets={assets}
              selectedAsset={selectedAsset}
              onSelectAsset={onSelectAsset}
              candles={candles}
              candleSourceMeta={candleSourceMeta}
              hourlyPnLSeries={hourlyPnLSeries}
              consolidatedEquityUsd={consolidatedEquityUsd}
              netPnlUsd={netPnlUsd}
              initialCapitalUsd={portfolioSnapshot?.initialCapitalUsd ?? 10_000_000}
              paperPositions={liveOpenPositions}
              portfolioSnapshot={portfolioSnapshot}
              riskLimits={riskLimits}
              kellyFractionApplied={
                typeof risk?.kellyComparison?.appliedFraction === 'number'
                  ? risk.kellyComparison.appliedFraction
                  : null
              }
              maxCostRatioCr={
                typeof risk?.stopAndTrailingPolicy?.maxCostRatioCr === 'number'
                  ? risk.stopAndTrailingPolicy.maxCostRatioCr
                  : 0.1
              }
              capitalBuckets={mcc.effectiveCei?.capitalSegregation}
              serverKsTripped={serverKsTripped}
              onNavigateTab={onNavigateTab}
            />
          </div>
        </div>
      </div>
      )}

      {/* ZONE 2C: System Health Gauges, Live Activity Feed, Active Workspaces & Quick Actions */}
      {showRisk && (
      <CommandBottomCockpitRow
        dataHealthPct={freshnessGate.isLive ? effectiveStreamStats.dataQualityScore : 0}
        wsConnectedPct={wsConnectedPct}
        reconStatusPct={reconStatusPct}
        readinessPct={roadmapSummary.overallProgressPct}
        streamStatus={streamStatus}
        selectedSymbol={selectedAsset.symbol}
        auditLogs={auditLogs}
        incidents={incidents}
        recentCommands={allCommandHistory}
        onNavigateTab={onNavigateTab}
        onRunAnalysis={onOpenCopilot}
        onExportTelemetry={handleExportTelemetrySnapshot}
      />
      )}

      {/* ZONE 3: Asymmetric Two-Column Operational Core */}
      {showOperationalCore && (
      <div id="mcc-zone-bus" className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* LEFT (7 cols): Direct Command & Execution Bus */}
        <section
          aria-label="App-Wide Command & Control Bus"
          className="xl:col-span-7 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                  Direct Order Ticket &amp; System Command Bus
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Execute paper orders through Risk Guardian or trigger server-verified infrastructure commands.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void mcc.fetchProjection()}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent-cyan)] ${mcc.loading ? 'animate-spin' : ''}`} />
                <span>Sync Bus</span>
              </button>
            </div>

            {/* Direct Paper/Shadow Order Ticket */}
            <form
              onSubmit={(e) => void handleQuickOrderDispatch(e)}
              className="space-y-3.5 text-xs font-mono"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-100 font-semibold font-sans text-sm">
                  Fast Paper / Shadow Order Ticket ({selectedAsset.symbol})
                </span>
                <span className="text-slate-400 tabular-nums">
                  Single-Ticket Cap: {formatUsd(riskLimits?.singleTicketLimitUsd ?? 250000)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-sans text-slate-400 mb-1.5">Side</label>
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg atlas-segmented-group">
                    <button
                      type="button"
                      onClick={() => setOrderSide('BUY')}
                      className={`py-1.5 rounded-md font-semibold transition-colors ${
                        orderSide === 'BUY'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      BUY
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderSide('SELL')}
                      className={`py-1.5 rounded-md font-semibold transition-colors ${
                        orderSide === 'SELL'
                          ? 'bg-[var(--status-red-bg)] border border-[var(--status-red-border)] text-[var(--status-red)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      SELL
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-sans text-slate-400 mb-1.5">Order Type</label>
                  <select
                    aria-label="Quick order type"
                    value={orderType}
                    onChange={(e) => setOrderType(e.target.value as 'MARKET' | 'LIMIT')}
                    className="w-full px-2.5 py-2 rounded-lg atlas-input"
                  >
                    <option value="MARKET">MARKET</option>
                    <option value="LIMIT">LIMIT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-sans text-slate-400 mb-1.5">Quantity</label>
                  <input
                    type="number"
                    min={0.001}
                    step="any"
                    value={orderQtyInput}
                    onChange={(e) => setOrderQtyInput(e.target.value)}
                    aria-label="Order quantity"
                    className="w-full px-3 py-2 rounded-lg atlas-input tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-sans text-slate-400 mb-1.5">
                    {orderType === 'MARKET' ? 'Mark Ref' : 'Limit Price'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    disabled={orderType === 'MARKET'}
                    value={orderType === 'MARKET' ? selectedAsset.price : orderPriceInput}
                    onChange={(e) => setOrderPriceInput(e.target.value)}
                    aria-label="Order price"
                    className="w-full px-3 py-2 rounded-lg atlas-input tabular-nums disabled:opacity-60"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyAction === 'QUICK_ORDER' || serverKsTripped}
                  className="py-2 px-3.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-mono font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                >
                  {busyAction === 'QUICK_ORDER' ? 'Routing...' : 'Submit Paper Order'}
                </button>
              </div>

              {(() => {
                const qty = Math.max(0, Number(orderQtyInput) || 0);
                const refPrice = orderType === 'MARKET' ? selectedAsset.price : Math.max(0, Number(orderPriceInput) || 0);
                const estNotional = qty * refPrice;
                const cap = Math.max(1, riskLimits?.singleTicketLimitUsd ?? 250000);
                const capPct = Math.max(0, Math.min(100, (estNotional / cap) * 100));
                const overCap = estNotional > cap;
                return (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 space-y-1 tabular-nums">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[var(--text-secondary)]">
                        Est. Notional:{' '}
                        <strong className={overCap ? 'text-[var(--status-red)]' : 'text-[var(--text-primary)]'}>
                          {formatUsd(estNotional)}
                        </strong>
                      </span>
                      <span className={overCap ? 'text-[var(--status-red)] font-semibold' : 'text-[var(--text-muted)]'}>
                        {capPct.toFixed(1)}% of ticket cap{overCap ? ' (EXCEEDS CAP)' : ''}
                      </span>
                    </div>
                    <svg viewBox="0 0 100 3.5" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
                      <rect x="0" y="0" width="100" height="3.5" className="fill-slate-300/40 dark:fill-slate-800" />
                      <rect
                        x="0"
                        y="0"
                        width={capPct}
                        height="3.5"
                        fill={overCap ? 'var(--status-red-fill)' : capPct >= 75 ? 'var(--status-amber)' : 'var(--accent-cyan)'}
                      />
                    </svg>
                  </div>
                );
              })()}
            </form>

            {/* Quick Open Position / Working Order Flatten Bar if any exist */}
            {(paperPositions.length > 0 || workingOrders.length > 0) && (
              <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2 text-xs font-mono">
                <div className="text-slate-300 font-sans font-semibold">Active OMS Action Bar</div>
                <div className="flex flex-wrap gap-2">
                  {paperPositions.slice(0, 4).map((pos) => (
                    <button
                      key={pos.symbol}
                      type="button"
                      onClick={() => onClosePosition && void onClosePosition(pos.symbol)}
                      className="px-3 py-1.5 rounded-lg atlas-glass-subnode hover:border-[var(--status-red-border)] text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <span>Close {pos.symbol}</span>
                      <span className={pos.unrealizedPnlUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'}>
                        ({pos.unrealizedPnlUsd >= 0 ? '+' : ''}
                        {formatUsd(pos.unrealizedPnlUsd)})
                      </span>
                    </button>
                  ))}
                  {workingOrders.slice(0, 3).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => onCancelWorkingOrder && void onCancelWorkingOrder(ord.id)}
                      className="px-3 py-1.5 rounded-lg atlas-glass-subnode hover:border-blue-500/60 text-blue-300 whitespace-nowrap shrink-0"
                    >
                      Cancel {ord.symbol} Limit
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Operational Command Matrix — separated by subtle columns rather than heavy double cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-300/70 dark:border-slate-700/60 text-xs">
              <div className="space-y-2.5">
                <div className="text-slate-200 font-semibold flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                  <span>Data Plane &amp; Benchmarks</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction === 'POLL_DATA_PLANE'}
                    onClick={() => void handlePollDataPlane()}
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-blue-200 font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {busyAction === 'POLL_DATA_PLANE' ? 'Polling...' : 'Poll Live Feeds'}
                  </button>
                  <button
                    type="button"
                    disabled={mcc.benchmarkRunning}
                    onClick={() =>
                      void handleRunCommand('BENCH', 'Benchmark Sweep', mcc.handleRunBenchmarkSweep)
                    }
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-slate-200 font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {mcc.benchmarkRunning ? 'Running...' : 'Run Benchmark Sweep'}
                  </button>
                  {onTriggerSimulatedCycle && (
                    <button
                      type="button"
                      onClick={onTriggerSimulatedCycle}
                      className="px-3 py-1.5 rounded-lg atlas-glass-subnode border-emerald-500/30 text-emerald-300 font-medium whitespace-nowrap shrink-0"
                    >
                      Architecture Probe
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-slate-200 font-semibold flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>Risk, Research &amp; Reconciliation</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={mcc.ceiStressBusy}
                    onClick={() =>
                      void handleRunCommand('STRESS', 'Cross-Asset Correlated Stress Drill', () =>
                        mcc.handleSimulateCeiStress(
                          mcc.activeCeiStress === 'CORRELATED_SHOCK_CROSS_ASSET'
                            ? null
                            : 'CORRELATED_SHOCK_CROSS_ASSET'
                        )
                      )
                    }
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode border-blue-500/30 text-blue-300 font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {mcc.activeCeiStress === 'CORRELATED_SHOCK_CROSS_ASSET'
                      ? 'Clear Stress Drill'
                      : 'Simulate Cross-Asset Shock'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRunCommand('RECON', 'Order Reconciliation', () =>
                        mcc.dispatchCommand('RequestOrderReconciliation', {
                          symbol: selectedAsset.symbol,
                        })
                      )
                    }
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-slate-200 font-medium whitespace-nowrap shrink-0"
                  >
                    Reconcile OMS
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRunCommand('VALID_EXP', 'Validation Experiment', () =>
                        mcc.dispatchCommand('RunValidationExperiment', {
                          symbol: selectedAsset.symbol,
                          timeframe,
                        })
                      )
                    }
                    className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-slate-200 font-medium whitespace-nowrap shrink-0"
                  >
                    Run Validation Gate
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Replay & Macro Shock Control Footer inside Command Bus */}
          <div className="pt-3.5 border-t border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="text-slate-300">
              Isolated Replay: <strong className="text-blue-300">{replay?.status ?? 'IDLE'}</strong> · Cursor{' '}
              {replay?.cursorIndex ?? 0}/{replay?.totalBars ?? 0}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('StartReplay', { speed: 10 })}
                className="px-2.5 py-1.5 rounded-md atlas-glass-subnode border-emerald-500/30 text-emerald-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Play className="w-3 h-3" />
                <span>Start</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('StepReplay', { steps: 5 })}
                className="px-2.5 py-1.5 rounded-md atlas-glass-subnode border-blue-500/30 text-blue-300 flex items-center gap-1 whitespace-nowrap"
              >
                <SkipForward className="w-3 h-3" />
                <span>+5</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('PauseReplay')}
                className="px-2.5 py-1.5 rounded-md atlas-glass-subnode text-blue-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Pause className="w-3 h-3" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={() => void mcc.dispatchCommand('ResetReplay')}
                className="px-2.5 py-1.5 rounded-md atlas-glass-subnode text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT (5 cols): Unified Executive Decision Queue */}
        <section
          aria-label="Executive Decision Queue"
          className="xl:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="min-w-0">
                <h2 className="font-display text-[15px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                  Executive Decision &amp; Approval Queue
                </h2>
                <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                  Staged AACI proposals, safety recommendations &amp; live incidents awaiting authority.
                </p>
              </div>
              <span className="text-[11px] font-mono text-[var(--accent-cyan)] font-semibold tabular-nums shrink-0">
                {awaitingCommands.length + pendingRecs.length + openIncidents.length} Actionable
              </span>
            </div>

            {/* Interactive Queue Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[10px]">
              {(
                [
                  { id: 'ALL', label: `All (${awaitingCommands.length + pendingRecs.length + openIncidents.length})` },
                  { id: 'COMMANDS', label: `Commands (${awaitingCommands.length})` },
                  { id: 'RECOMMENDATIONS', label: `Recs (${pendingRecs.length})` },
                  { id: 'INCIDENTS', label: `Incidents (${openIncidents.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setExecQueueFilter(tab.id)}
                  className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                    execQueueFilter === tab.id
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {!isAuthenticated && (
              <div className="py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                <span>Sign in to authorize staged proposals and issue commands.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] font-semibold whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* Staged Commands */}
            {(execQueueFilter === 'ALL' || execQueueFilter === 'COMMANDS') && awaitingCommands.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="text-[var(--accent-cyan)] font-mono text-[11px] font-semibold">
                  Staged AACI Commands ({awaitingCommands.length})
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-y border-blue-500/25">
                  {awaitingCommands.slice(0, 3).map((cmd) => (
                    <div key={cmd.commandId} className="py-2.5 space-y-2 font-mono">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-100 font-semibold truncate">{cmd.commandType}</span>
                        <span className="text-[11px] text-blue-300">{cmd.state}</span>
                      </div>
                      <div className="flex items-center gap-2 font-sans">
                        {cmd.state === 'UNKNOWN_PENDING_RECONCILIATION' ? (
                          <button
                            type="button"
                            onClick={() => void mcc.handleAaciReconcileCommand(cmd.commandId)}
                            className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold whitespace-nowrap"
                          >
                            Reconcile Outcome
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void mcc.handleAaciApproveCommand(cmd.commandId, cmd.operationDigest)
                              }
                              className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                            >
                              Approve &amp; Execute
                            </button>
                            <button
                              type="button"
                              onClick={() => void mcc.handleAaciRejectCommand(cmd.commandId)}
                              className="px-3 py-1 rounded-md border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)] font-semibold whitespace-nowrap"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recommendations */}
            {(execQueueFilter === 'ALL' || execQueueFilter === 'RECOMMENDATIONS') && pendingRecs.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="text-[var(--accent-cyan)] font-mono text-[11px] font-semibold">
                  Safety-Ranked Recommendations ({pendingRecs.length})
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-y border-slate-300/70 dark:border-slate-700/60">
                  {pendingRecs.slice(0, 2).map((rec) => (
                    <div key={rec.recommendationId} className="py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="text-slate-100 font-semibold font-sans">{rec.title}</span>
                        <span className="text-blue-300 shrink-0 tabular-nums">Score {rec.compositeRankScore}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{rec.reason}</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void mcc.handleAaciRecommendationDecision(rec.recommendationId, 'ACCEPTED')
                          }
                          className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void mcc.handleAaciRecommendationDecision(rec.recommendationId, 'REJECTED')
                          }
                          className="px-3 py-1 rounded-md border border-slate-300/70 dark:border-slate-700/60 text-slate-300 whitespace-nowrap"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Open Incidents */}
            {(execQueueFilter === 'ALL' || execQueueFilter === 'INCIDENTS') && (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-primary)] font-mono text-[11px] font-semibold">
                  Active Operational Incidents ({openIncidents.length})
                </span>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('ALERT_CONSOLE')}
                    className="text-blue-300 hover:text-blue-200 font-medium whitespace-nowrap"
                  >
                    Alert Console
                  </button>
                )}
              </div>

              {openIncidents.length === 0 ? (
                <div className="py-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-300 flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Zero unresolved incidents across active planes.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-y border-slate-300/70 dark:border-slate-700/60">
                  {openIncidents.slice(0, 3).map((inc) => (
                    <div key={inc.id} className="py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span
                          className={`font-semibold break-words ${
                            inc.severity === 'CRITICAL' ? 'text-[var(--status-red)]' : 'text-[var(--accent-blue)]'
                          }`}
                        >
                          {inc.severity} · {inc.title}
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">{inc.timestamp}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">{inc.message}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1 font-mono">
                        {onDiagnoseIncident && (
                          <button
                            type="button"
                            onClick={() => onDiagnoseIncident(inc)}
                            className="px-2.5 py-1 rounded-md border border-blue-500/35 text-blue-200 hover:bg-blue-500/10 whitespace-nowrap"
                          >
                            AI Triage
                          </button>
                        )}
                        {!inc.acknowledged && onAcknowledgeIncident && (
                          <button
                            type="button"
                            onClick={() => onAcknowledgeIncident(inc.id)}
                            className="px-2.5 py-1 rounded-md border border-slate-300/70 dark:border-slate-700/60 text-slate-200 hover:bg-slate-500/10 whitespace-nowrap"
                          >
                            Acknowledge
                          </button>
                        )}
                        {onResolveIncident && (
                          <button
                            type="button"
                            onClick={() => onResolveIncident(inc.id)}
                            className="px-2.5 py-1 rounded-md border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/10 whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}
          </div>

          {/* Direct Authority Jumps */}
          {onNavigateTab && (
            <div className="pt-3.5 border-t border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center gap-2.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-blue-200 hover:text-white flex items-center gap-1.5 whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                <span>Cash Treasury (Add / Out)</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('SYSTEM_ADMIN', 'CAPABILITY_REGISTRY')}
                className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Cpu className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                <span>Capability Registry</span>
              </button>
            </div>
          )}
        </section>
      </div>
      )}

      {/* ZONE 3B: Collapsible Live Positions & SL/TP, OOS Evidence (N>=30), Risk Vetoes & Supervisor Health */}
      {showEvidence && (
      <section
        aria-label="Live Paper Positions, OOS Evidence and Supervisor Health"
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setOosSectionOpen((prev) => !prev)}
          aria-expanded={oosSectionOpen}
          className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--bg-elevated)]/40 transition-colors cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
              Live Paper Positions &amp; Protective Brackets · OOS Evidence
            </h2>
            <span className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
              {liveOpenPositions.length} Open · N = {Number(math?.sampleSize ?? 0)}/30 · {riskVetoes.length} Vetoes
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent-cyan)] shrink-0">
            <span>{oosSectionOpen ? 'Collapse' : 'Expand'}</span>
            {oosSectionOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {oosSectionOpen && (
          <div className="border-t border-[var(--border-subtle)] p-4 sm:p-5">
            <MccOosAndSupervisorSection
              mcc={mcc}
              proj={proj}
              strip={strip}
              math={math}
              marketIntel={marketIntel}
              risk={risk}
              autopilot={autopilot}
              supervisorSummary={supervisorSummary}
              effectiveHealthBanner={effectiveHealthBanner}
              liveOpenPositions={liveOpenPositions}
              riskVetoes={riskVetoes}
              assets={assets}
              workingOrders={workingOrders}
              isAuthenticated={isAuthenticated}
              openAuthModal={openAuthModal}
              onSelectAsset={onSelectAsset}
              onClosePosition={onClosePosition}
              onNavigateTab={onNavigateTab}
            />
          </div>
        )}
      </section>
      )}

      {/* ZONE 4: Collapsible Plane Telemetry Summary Table & Command Outcome Ledger */}
      {showEvidence && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section
          aria-label="Operational Plane Posture Summary"
          className="xl:col-span-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setPlaneSummaryOpen((prev) => !prev)}
            aria-expanded={planeSummaryOpen}
            className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--bg-elevated)]/40 transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
              <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)] tracking-[-0.015em]">
                Operational Plane Posture Summary
              </h2>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
                {divisionAnswers.length} subsystems · {nominalDomainsCount}/9 nominal
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent-cyan)] shrink-0">
              <span>{planeSummaryOpen ? 'Collapse' : 'Expand'}</span>
              {planeSummaryOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>

          {planeSummaryOpen && (
            <div className="border-t border-[var(--border-subtle)] p-4 sm:p-5 space-y-3">
              <p className="text-[11.5px] text-[var(--text-secondary)]">
                Live posture across core operational subsystems; click any row to inspect the workspace.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr>
                      <th>Operational Subsystem</th>
                      <th>State</th>
                      <th>Live Metric</th>
                      <th className="text-right">Drill-Down</th>
                    </tr>
                  </thead>
                  <tbody>
                    {divisionAnswers.map((item) => (
                      <tr
                        key={item.division}
                        onClick={() => onNavigateTab?.(item.tab, item.subView)}
                        className="cursor-pointer"
                      >
                        <td className="font-sans font-semibold text-[var(--text-primary)]">{item.division}</td>
                        <td className={`font-semibold whitespace-nowrap ${item.statusTone}`}>{item.status}</td>
                        <td className="text-[var(--text-secondary)]">{item.metric}</td>
                        <td className="text-right whitespace-nowrap">
                          {onNavigateTab && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigateTab(item.tab, item.subView);
                              }}
                              className="text-[11px] font-mono font-medium text-[var(--accent-cyan)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <span>{item.cta}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        <section
          aria-label="Recent Command Execution Ledger"
          className="xl:col-span-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setCommandLedgerOpen((prev) => !prev)}
            aria-expanded={commandLedgerOpen}
            className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--bg-elevated)]/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
              <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)] tracking-[-0.015em] truncate">
                Recent Command Ledger
              </h2>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums shrink-0">
                ({allCommandHistory.length})
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[var(--accent-cyan)] shrink-0">
              <span>{commandLedgerOpen ? 'Collapse' : 'Expand'}</span>
              {commandLedgerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>

          {commandLedgerOpen && (
            <div className="border-t border-[var(--border-subtle)] p-4 sm:p-5 space-y-3">
              {onOpenInvestigation && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenInvestigation({ kind: 'EVENT_TRACE', id: '' })}
                    className="text-[11px] font-mono font-medium text-[var(--accent-cyan)] hover:underline whitespace-nowrap"
                  >
                    Forensic Trace
                  </button>
                </div>
              )}

              {allCommandHistory.length === 0 ? (
                <div className="py-2 text-xs text-[var(--text-muted)] leading-relaxed">
                  No commands issued in current window. Any action dispatched above records a server-verified audit outcome here.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] text-xs font-mono">
                  {allCommandHistory.map((cmd) => (
                    <div
                      key={cmd.commandId}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[var(--text-primary)] font-semibold truncate">{cmd.commandType}</div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                          {cmd.actorRole} · {cmd.acceptedAtEat}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold shrink-0 flex items-center gap-1 ${
                          cmd.state === 'COMMAND_COMPLETED'
                            ? 'text-[var(--status-green)]'
                            : cmd.state === 'COMMAND_REJECTED'
                              ? 'text-[var(--status-red)]'
                              : 'text-[var(--accent-cyan)]'
                        }`}
                      >
                        {cmd.state === 'COMMAND_COMPLETED' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : cmd.state === 'COMMAND_REJECTED' ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Activity className="w-3.5 h-3.5" />
                        )}
                        <span>{cmd.state.replace('COMMAND_', '')}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
};
