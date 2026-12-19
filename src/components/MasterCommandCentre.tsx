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
import { getMasterRoadmapProgressSummary } from '../domain/architectureSpecsCatalog';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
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
  const [nlInput, setNlInput] = useState<string>('');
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
  const withdrawableCashUsd =
    proj?.financialLedger?.cashLedger?.withdrawable?.usd ??
    Math.max(0, portfolioSnapshot?.freeMarginUsd ?? 0);
  const withdrawableCashUgx =
    proj?.financialLedger?.cashLedger?.withdrawable?.ugx ??
    Math.round(withdrawableCashUsd * fxUgxRate);
  const ledgerCompletenessPct = proj?.financialLedger?.completenessPct ?? 100;
  const passedGates = (risk?.gates ?? []).filter((g: { passed: boolean }) => g.passed).length;
  const totalGates = Math.max(5, (risk?.gates ?? []).length);

  const effectiveStreamStats = streamStats ?? {
    connectedVenues: strip?.feedConnectors?.length ?? assets.length,
    totalVenues: Math.max(1, strip?.feedConnectors?.length ?? assets.length),
    ingestionRateMsgSec: Number(proj?.benchmarks?.ingestionRateMsgSec ?? 0),
    dataQualityScore: strip?.marketDataHealth === 'DEGRADED' ? 75 : 100,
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
      statusTone: serverKsTripped ? 'text-rose-400' : 'text-emerald-400',
      metric: `${paperPositions.length} Pos · ${workingOrders.length} Working`,
      cta: 'Execution',
    },
    {
      division: 'Risk Guardian & Cash Treasury',
      tab: 'RISK_CAPITAL',
      subView: 'CAPITAL_TREASURY',
      status: `${passedGates}/${totalGates} Gates`,
      statusTone: passedGates === totalGates ? 'text-emerald-400' : 'text-rose-400',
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

  return (
    <div ref={rootRef} id="mcc-zone-top" className="space-y-6">
      {/* Unified Telemetry Provenance Strip */}
      <TelemetryProvenanceBar meta={commandTelemetryMeta} scopeLabel={`${selectedAsset.symbol} (${timeframe})`} />

      {/* PRIMARY OWNER CAPITAL & OUTCOME COMMAND SURFACE */}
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
      />

      {/* Exceptional Owner-Only Priority Alerts (Critical / High unresolved safeguards) */}
      {exceptionalPriorityConditions.length > 0 && (
        <section
          aria-label="Interface Intelligence Priority Conditions"
          className="atlas-glass-panel rounded-xl p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-300/70 dark:border-slate-700/60">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <AlertTriangle className="w-4 h-4 text-blue-500 dark:text-blue-300 shrink-0" />
              <span>Exceptional Safeguard Alerts ({exceptionalPriorityConditions.length} Active)</span>
            </div>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              Owner attention queue · Routine checks automated internally
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
            {exceptionalPriorityConditions.slice(0, 6).map((cond) => (
              <div
                key={cond.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span
                      className={`font-bold ${
                        cond.severity === 'CRITICAL'
                          ? 'text-rose-400'
                          : cond.severity === 'HIGH'
                          ? 'text-blue-300'
                          : cond.severity === 'MEDIUM'
                          ? 'text-blue-300'
                          : 'text-slate-300'
                      }`}
                    >
                      {cond.severity} · {cond.category.replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="font-sans font-semibold text-slate-100">{cond.title}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 tabular-nums">{cond.evidence}</div>
                </div>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(cond.target.tab, cond.target.subViewKey)}
                    className="text-[11px] font-medium text-blue-300 hover:text-blue-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span>{cond.target.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ZONE 1: Sovereign Command Strip & Global Controls */}
      <section
        aria-label="Sovereign Command Strip"
        className="atlas-glass-panel-glow rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400 flex-wrap">
              <Terminal className="w-4 h-4 text-blue-300 shrink-0" />
              <h1 className="text-sm font-bold tracking-wide text-slate-100 font-sans">
                ATLAS SOVEREIGN COMMAND &amp; CONTROL PANEL
              </h1>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-blue-300 font-sans font-medium">
                Intelligence · Discipline · Performance
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span
                className={`font-semibold ${
                  decomposedHealth.overallSystemState === 'NOMINAL' && !serverKsTripped
                    ? 'text-emerald-400'
                    : 'text-blue-300'
                }`}
              >
                SYSTEM {serverKsTripped ? 'HALTED' : decomposedHealth.overallSystemState}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                <Lock className="w-3 h-3 shrink-0" />
                <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
              Central executive authority across Execution, Risk Guardian, Treasury, Data Plane, Strategy, and AACI Supervisory Intelligence.
            </p>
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
              className={`px-4 py-2 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                serverKsTripped
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white shadow-[0_6px_18px_-6px_rgba(244,63,94,0.55)]'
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

        {/* Status Bar & Natural-Language Command Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3.5 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <span>
              Critical Health{' '}
              <strong
                className={
                  decomposedHealth.overallSystemState === 'NOMINAL'
                    ? 'text-emerald-400'
                    : 'text-blue-300'
                }
              >
                {decomposedHealth.overallSystemState}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Stream{' '}
              <strong className={streamStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-blue-300'}>
                {streamStatus}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Macro{' '}
              <strong className={macro?.restrictionActive ? 'text-rose-400' : 'text-slate-200'}>
                {macroCountdown ?? 'No blackout window active'}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Open Incidents{' '}
              <strong className={openIncidents.length > 0 ? 'text-blue-300' : 'text-emerald-400'}>
                {openIncidents.length}
              </strong>
            </span>
          </div>

          <form onSubmit={(e) => void handleNlSubmit(e)} className="flex items-center gap-2 flex-1 min-w-[260px] max-w-xl">
            <input
              type="text"
              value={nlInput}
              onChange={(e) => setNlInput(e.target.value)}
              placeholder="Issue natural-language command or ask: Why is ATLAS blocked?"
              aria-label="Command centre natural language query"
              className="flex-1 px-3.5 py-2 rounded-lg atlas-input text-xs font-mono placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={mcc.nlBusy || !nlInput.trim()}
              className="px-4 py-2 rounded-lg atlas-btn-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <CornerDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span>{mcc.nlBusy ? 'Dispatching...' : 'Issue Intent'}</span>
            </button>
          </form>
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
                    className="px-3 py-1.5 rounded-md atlas-glass-subnode border-rose-500/35 text-rose-300 font-semibold whitespace-nowrap shrink-0"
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
                ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-950/35 border-rose-500/35 text-rose-300'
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

      {/* ZONE 2: 6-Card Real-Time Command Telemetry Strip */}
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
      />

      {/* ZONE 2B: Interactive Market Watch & Execution Screener | Live Candlestick, Portfolio & Risk Guardian */}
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

      {/* ZONE 2C: System Health Gauges, Live Activity Feed, Active Workspaces & Quick Actions */}
      <CommandBottomCockpitRow
        dataHealthPct={effectiveStreamStats.dataQualityScore}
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

      {/* ZONE 3: Asymmetric Two-Column Operational Core */}
      <div id="mcc-zone-bus" className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* LEFT (7 cols): Direct Command & Execution Bus */}
        <section
          aria-label="App-Wide Command & Control Bus"
          className="xl:col-span-7 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
              <div>
                <h2 className="text-base font-bold text-slate-100 tracking-tight">
                  Direct Order Ticket &amp; System Command Bus
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Execute simulated/paper orders through Risk Guardian or trigger server-verified infrastructure commands.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void mcc.fetchProjection()}
                className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium text-slate-200 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-blue-300 ${mcc.loading ? 'animate-spin' : ''}`} />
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
                          ? 'bg-rose-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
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
                  className="py-2 px-3.5 rounded-lg atlas-btn-primary font-sans font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {busyAction === 'QUICK_ORDER' ? 'Routing...' : 'Submit Paper Order'}
                </button>
              </div>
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
                      className="px-3 py-1.5 rounded-lg atlas-glass-subnode hover:border-rose-500/60 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <span>Close {pos.symbol}</span>
                      <span className={pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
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
          className="xl:col-span-5 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
              <div>
                <h2 className="text-base font-bold text-slate-100 tracking-tight">
                  Executive Decision &amp; Approval Queue
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pending AACI proposals, safety recommendations, and live incidents awaiting command authority.
                </p>
              </div>
              <span className="text-xs font-mono text-blue-300 font-semibold tabular-nums shrink-0">
                {awaitingCommands.length + pendingRecs.length + openIncidents.length} Actionable
              </span>
            </div>

            {!isAuthenticated && (
              <div className="py-2.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between gap-3 text-xs text-slate-300">
                <span>Sign in to authorize staged proposals and issue commands.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3 py-1.5 rounded-lg atlas-btn-primary font-semibold whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* Staged Commands */}
            {awaitingCommands.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="text-blue-300 font-semibold">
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
                              className="px-3 py-1 rounded-md border border-rose-500/35 text-rose-300 font-semibold whitespace-nowrap"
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
            {pendingRecs.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="text-blue-300 font-semibold">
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
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-200 font-semibold">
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
                          className={`font-semibold truncate ${
                            inc.severity === 'CRITICAL' ? 'text-rose-400' : 'text-blue-300'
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

      {/* ZONE 3B: Live Positions & SL/TP, OOS Statistical Evidence (N>=30), Risk Vetoes & Supervisor Health */}
      <section aria-label="Live Paper Positions and Protective Brackets" className="atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-100 tracking-tight">
              Live Paper Positions &amp; Protective Brackets
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time autonomous and manual paper lots with Risk-authorized Stop-Loss and Take-Profit levels.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
            <span>
              Open <strong className="text-blue-300">{liveOpenPositions.length}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Working Orders <strong className="text-slate-100">{workingOrders.length}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Fills <strong className="text-slate-100">{proj?.strategyIntelligence?.recentFillsCount ?? 0}</strong>
            </span>
          </div>
        </div>

        {liveOpenPositions.length === 0 ? (
          <div className="py-3 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
            <span>
              No open paper positions. {workingOrders.length} working order(s) staged · Autopilot cycles{' '}
              {autopilot?.cycleCount ?? 0} ({autopilot?.enabled ? 'ACTIVE' : 'STANDBY'}).
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('EXECUTION_DESK')}
                className="text-blue-300 hover:text-blue-200 font-sans font-medium flex items-center gap-1"
              >
                <span>Inspect Execution Desk</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-[11px] text-slate-400">
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Symbol</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Side</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Qty</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Entry</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Mark</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Stop-Loss</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Take-Profit</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Unrealized P&amp;L</th>
                  {onClosePosition && <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {liveOpenPositions.map((pos: {
                  symbol: string;
                  quantity: number;
                  avgEntryPrice: number;
                  markPrice: number;
                  unrealizedPnlUsd: number;
                  unrealizedPnlPct: number;
                  stopPrice?: number | null;
                  takeProfitPrice?: number | null;
                  strategyId?: string | null;
                  regime?: string | null;
                }) => {
                  const isLong = pos.quantity >= 0;
                  const assetMeta = assets.find((a) => a.symbol === pos.symbol);
                  const dec = Math.min(4, assetMeta?.decimals ?? 2);
                  return (
                    <tr
                      key={pos.symbol}
                      onClick={() => assetMeta && onSelectAsset(assetMeta)}
                      className="hover:bg-slate-500/10 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100">{pos.symbol}</div>
                        {pos.strategyId && (
                          <div className="text-[10px] text-slate-500 font-sans truncate max-w-[160px]">
                            {pos.strategyId}{pos.regime ? ` · ${pos.regime}` : ''}
                          </div>
                        )}
                      </td>
                      <td className={`py-2.5 px-3 font-semibold ${isLong ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isLong ? 'LONG' : 'SHORT'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {Math.abs(pos.quantity).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        ${pos.avgEntryPrice.toFixed(dec)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-100">
                        ${pos.markPrice.toFixed(dec)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-blue-300">
                        {typeof pos.stopPrice === 'number' && pos.stopPrice > 0 ? `$${pos.stopPrice.toFixed(dec)}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-blue-300">
                        {typeof pos.takeProfitPrice === 'number' && pos.takeProfitPrice > 0
                          ? `$${pos.takeProfitPrice.toFixed(dec)}`
                          : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {pos.unrealizedPnlUsd >= 0 ? '+' : ''}
                        {formatUsd(pos.unrealizedPnlUsd)} ({pos.unrealizedPnlPct >= 0 ? '+' : ''}
                        {pos.unrealizedPnlPct.toFixed(2)}%)
                      </td>
                      {onClosePosition && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onClosePosition(pos.symbol);
                            }}
                            className="px-2.5 py-1 rounded-md border border-rose-500/35 text-rose-300 hover:bg-rose-500/15 font-sans font-medium whitespace-nowrap"
                          >
                            Close
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div id="mcc-zone-evidence" className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* OOS Evidence (N >= 30) & Risk Guardian Vetoes */}
        <section
          aria-label="Out-of-Sample Statistical Evidence and Risk Vetoes"
          className="xl:col-span-7 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-100 tracking-tight">
                  OOS Evidence (N &ge; 30) &amp; Risk Guardian Vetoes
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Empirical live-feed validation metrics, 5-gate posture, and deterministic order vetoes.
                </p>
              </div>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  math?.calibration?.calibrationGatePassed ? 'text-emerald-400' : 'text-blue-300'
                }`}
              >
                {math?.calibration?.calibrationGatePassed ? 'GATES CALIBRATED' : 'CALIBRATION GUARDED'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-200 dark:bg-slate-700/60 border border-slate-200 dark:border-slate-700/60 rounded-lg overflow-hidden text-xs font-mono tabular-nums">
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">OOS Sample N</div>
                <div
                  className={`font-bold mt-1 ${
                    (math?.sampleSize ?? 0) >= 30 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  N = {math?.sampleSize ?? 0}
                </div>
              </div>
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Feed Source</div>
                <div
                  className={`font-bold mt-1 break-words ${
                    math?.dataSource === 'LIVE_PUBLIC_API' || math?.dataSource === 'PAPER_FILLS_EMPIRICAL'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-blue-700 dark:text-blue-400'
                  }`}
                  title={String(math?.dataSource ?? marketIntel?.feedSource ?? 'UNKNOWN')}
                >
                  {math?.dataSource ?? marketIntel?.feedSource ?? '—'}
                </div>
              </div>
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Autonomy Tier</div>
                <div className="font-bold text-blue-700 dark:text-blue-400 mt-1 break-words" title={String(strip?.autonomyLevel ?? '')}>
                  {strip?.autonomyLevel ?? 'L0_SHADOW_PAPER'}
                </div>
              </div>
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Calib ECE</div>
                <div
                  className={`font-bold mt-1 ${
                    (math?.calibration?.ece ?? 1) <= 0.05 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {math?.calibration?.ece != null ? Number(math.calibration.ece).toFixed(4) : '—'}
                </div>
              </div>
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Deflated Sharpe</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {math?.deflatedSharpe != null ? Number(math.deflatedSharpe).toFixed(3) : '—'}
                </div>
              </div>
              <div className="min-w-0 p-3 bg-white dark:bg-[#0e131d]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">Max PSI (&le;0.25)</div>
                <div
                  className={`font-bold mt-1 ${
                    (math?.maxFeatureDriftPsi ?? 0) <= 0.25 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {math?.maxFeatureDriftPsi != null
                    ? Number(math.maxFeatureDriftPsi).toFixed(3)
                    : proj?.observabilitySummary?.maxFeatureDriftPsi ?? '—'}
                </div>
              </div>
            </div>

            {Array.isArray(risk?.gates) && risk.gates.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-b border-slate-300/70 dark:border-slate-700/60 text-xs font-mono tabular-nums">
                {risk.gates.map((g: { gateId: string; label: string; passed: boolean; metric: string }) => (
                  <div
                    key={g.gateId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-slate-200 font-sans font-medium truncate">{g.label}</span>
                      <span className="text-[10px] text-slate-500 truncate">{g.metric}</span>
                    </div>
                    <span className={`font-bold shrink-0 ${g.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {g.passed ? 'PASS' : 'VETO'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-200 font-semibold">
                  Recent Risk Guardian Vetoes ({riskVetoes.length})
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {math?.liveAssetsCount ?? assets.filter((a) => a.feedSource === 'LIVE_PUBLIC_API').length}/
                  {math?.totalAssetsCount ?? assets.length} Live Feeds
                </span>
              </div>

              {!isAuthenticated ? (
                <div className="py-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-400 flex items-center justify-between gap-2">
                  <span>Sign in to inspect Risk Guardian veto audit records.</span>
                  <button
                    type="button"
                    onClick={() => openAuthModal('SIGN_IN')}
                    className="text-blue-300 hover:text-blue-200 font-semibold whitespace-nowrap"
                  >
                    Sign In
                  </button>
                </div>
              ) : riskVetoes.length === 0 ? (
                <div className="py-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-400 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Zero Risk Guardian order vetoes in recent authorization window.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-t border-slate-300/70 dark:border-slate-700/60 font-mono">
                  {riskVetoes.slice(0, 4).map((veto: {
                    rejectionId: string;
                    symbol: string;
                    side: string;
                    failedStep: string;
                    reason: string;
                    timestampIso: string;
                  }) => (
                    <div key={veto.rejectionId} className="py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-rose-400 font-semibold truncate">
                          {veto.symbol} {veto.side} · {veto.failedStep}
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                          {veto.timestampIso ? veto.timestampIso.slice(11, 19) + 'Z' : ''}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 font-sans leading-snug">{veto.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* AACI Supervisor Health */}
        <section
          aria-label="AACI Supervisor Health"
          className="xl:col-span-5 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-100 tracking-tight">
                  AACI Supervisor Health
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Multi-plane diagnostic sweep across execution, risk, feeds, and infrastructure.
                </p>
              </div>
              <button
                type="button"
                disabled={mcc.supervisorBusy}
                onClick={() => void mcc.handleRunSupervisorSweep(false)}
                className="px-3 py-1.5 rounded-lg border border-blue-500/25 text-xs font-medium text-blue-200 hover:bg-blue-500/10 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${mcc.supervisorBusy ? 'animate-spin' : ''}`} />
                <span>{mcc.supervisorBusy ? 'Sweeping...' : 'Run Sweep'}</span>
              </button>
            </div>

            {!isAuthenticated ? (
              <div className="py-3 text-xs text-slate-300 flex items-center justify-between gap-3">
                <span>Sign in to view multi-plane AACI supervisor posture and trigger health sweeps.</span>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3 py-1.5 rounded-lg atlas-btn-primary font-semibold whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
            ) : !supervisorSummary ? (
              <div className="py-3 text-xs text-slate-400 flex items-center justify-between gap-2">
                <span>No supervisor sweep cached yet. Run a deterministic multi-plane sweep.</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 border-y border-slate-300/70 dark:border-slate-700/60 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="py-2 pr-2">
                    <div className="text-[10px] text-slate-400 font-sans">Supervisor</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        supervisorSummary.overallStatus === 'NOMINAL'
                          ? 'text-emerald-400'
                          : supervisorSummary.overallStatus === 'DEGRADED'
                          ? 'text-blue-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {supervisorSummary.overallStatus}
                    </div>
                  </div>
                  <div className="py-2 px-3">
                    <div className="text-[10px] text-slate-400 font-sans">Posture Score</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {supervisorSummary.postureScore}/100
                    </div>
                  </div>
                  <div className="py-2 pl-3">
                    <div className="text-[10px] text-slate-400 font-sans">Probes / Alerts</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        mcc.supervisorReport?.probesHealthy ? 'text-emerald-400' : 'text-blue-300'
                      }`}
                    >
                      {mcc.supervisorReport?.probesHealthy ? 'OK' : 'DEGRADED'} ·{' '}
                      {mcc.supervisorReport?.activeAlertsCount ?? 0} Alert(s)
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                  {supervisorSummary.planes.slice(0, 7).map((plane) => (
                    <div key={plane.plane} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-200 truncate">
                          {plane.plane.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">{plane.summary}</div>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-bold shrink-0 ${
                          plane.status === 'NOMINAL'
                            ? 'text-emerald-400'
                            : plane.status === 'DEGRADED'
                            ? 'text-blue-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {plane.status}
                      </span>
                    </div>
                  ))}
                </div>

                {supervisorSummary.anomalies.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-t border-blue-500/25 text-xs">
                    {supervisorSummary.anomalies.slice(0, 3).map((anom) => (
                      <div key={anom.code} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span
                            className={`font-semibold truncate ${
                              anom.severity === 'CRITICAL' ? 'text-rose-400' : 'text-blue-300'
                            }`}
                          >
                            {anom.severity} · {anom.code}
                          </span>
                          <span className="text-[10px] text-slate-500 shrink-0">{anom.plane}</span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug">{anom.message}</p>
                        <p className="text-[10px] text-blue-300 leading-snug">{anom.recommendedAction}</p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {supervisorSummary && (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] font-mono text-slate-400 flex items-center justify-between gap-2 tabular-nums">
              <span className="truncate">Captured {supervisorSummary.capturedAtEat}</span>
              <span className="shrink-0 text-slate-500">Advisory Only</span>
            </div>
          )}
        </section>
      </div>

      {/* ZONE 4: Plane Telemetry Summary Table & Command Outcome Ledger (Zero Screen Launcher Cards) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Operational Plane Posture Summary"
          className="xl:col-span-8 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-100 tracking-tight">
                Operational Plane Posture Summary
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Live posture across core operational subsystems; click any row to inspect the workspace.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-[11px] text-slate-400">
                  <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">Operational Subsystem</th>
                  <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">State</th>
                  <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">Live Metric</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">Drill-Down</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {divisionAnswers.map((item) => (
                  <tr
                    key={item.division}
                    onClick={() => onNavigateTab?.(item.tab, item.subView)}
                    className="cursor-pointer hover:bg-slate-500/10 transition-colors"
                  >
                    <td className="py-2.5 px-3.5 font-sans font-semibold text-slate-100">{item.division}</td>
                    <td className={`py-2.5 px-3.5 font-bold whitespace-nowrap ${item.statusTone}`}>{item.status}</td>
                    <td className="py-2.5 px-3.5 text-slate-400">{item.metric}</td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      {onNavigateTab && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigateTab(item.tab, item.subView);
                          }}
                          className="text-[11px] font-sans font-medium text-blue-300 hover:text-blue-200 inline-flex items-center gap-1 whitespace-nowrap"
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
        </section>

        <section
          aria-label="Recent Command Execution Ledger"
          className="xl:col-span-4 atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-blue-300 shrink-0" />
              <h2 className="text-base font-bold text-slate-100 tracking-tight">Recent Command Ledger</h2>
            </div>
            {onOpenInvestigation && (
              <button
                type="button"
                onClick={() => onOpenInvestigation({ kind: 'EVENT_TRACE', id: '' })}
                className="text-xs font-medium text-blue-300 hover:text-blue-200 whitespace-nowrap"
              >
                Forensic Trace
              </button>
            )}
          </div>

          {allCommandHistory.length === 0 ? (
            <div className="py-3 text-xs text-slate-400 leading-relaxed">
              No commands issued in current window. Any action dispatched above records a server-verified audit outcome here.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
              {allCommandHistory.map((cmd) => (
                <div
                  key={cmd.commandId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 font-semibold truncate">{cmd.commandType}</div>
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">
                      {cmd.actorRole} · {cmd.acceptedAtEat}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                      cmd.state === 'COMMAND_COMPLETED'
                        ? 'text-emerald-400'
                        : cmd.state === 'COMMAND_REJECTED'
                        ? 'text-rose-400'
                        : 'text-blue-300'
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
        </section>
      </div>
    </div>
  );
};
