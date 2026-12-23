import React, { Suspense, lazy, useState, useEffect, useRef, useMemo } from 'react';
import {
  DeskTab,
  MarketAsset,
  Candle,
  OrderBookEntry,
  TradeTick,
  AIAgent,
  AgentRole,
  Strategy,
  Order,
  SystemIncident,
  AuditRecord,
  HourlyPnLPoint,
} from './types/atlas';
import {
  INITIAL_ASSETS,
  generateHistoricalCandles,
  generateOrderBook,
  INITIAL_AGENTS,
  INITIAL_STRATEGIES,
  INITIAL_ORDERS,
  INITIAL_INCIDENTS,
  INITIAL_AUDIT_LOGS,
  generateInitialHourlyPnL,
} from './data/mockMarketData';
import {
  INITIAL_VENUE_FEEDS,
  VenueFeedConnector,
  DataQualityEvent,
  NormalizedTickRecord,
  MarketTimeframe,
  buildServerOrderBook,
} from './domain/marketInfrastructure';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
  markPositionsAndComputeRisk,
} from './domain/paperTradingEngine';
import {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  BrokerRoutingTier,
  ReconciliationItem,
  createInitialBrokerAdapters,
} from './domain/brokerIntegration';
import {
  ProductionReadinessReport,
  SloTelemetrySnapshot,
} from './domain/productionValidation';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import {
  NotificationProvider,
  useNotifications,
  type AtlasNotification,
} from './contexts/NotificationContext';
import { deriveUnifiedTelemetryMeta } from './domain/interfaceIntelligence';
import {
  authorizedFetch,
  clearStoredAtlasToken,
  closeWebSocketSafely,
  getActiveAuthToken,
  getStoredAtlasToken,
  safeParseJson,
} from './lib/apiClient';
import {
  GENESIS_AUDIT_HASH,
  createChainedAuditRecord,
} from './domain/auditChain';
import {
  DEFAULT_FEATURE_FLAGS,
  FeatureFlagsMap,
  persistAuditLog,
  persistFeatureFlags,
  persistIncident,
  persistOrder,
  persistRiskState,
  persistStrategyState,
  subscribeToAuditLogs,
  subscribeToFeatureFlags,
  subscribeToIncidents,
  subscribeToOrders,
  subscribeToRiskState,
  subscribeToStrategies,
  updateIncidentStatus,
  updateOrderStatus,
} from './lib/atlasPersistence';
import { Header } from './components/Header';
import { WorkspaceSidebar, getScreenBreadcrumb } from './components/WorkspaceSidebar';
import { AuthModal } from './components/AuthModal';
import { AutonomyLevelBanner } from './components/AutonomyLevelBanner';
import { MasterCommandCentre } from './components/MasterCommandCentre';
import { WorkspaceScreenFrame } from './components/WorkspaceScreenFrame';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { SharedInvestigationDrawer } from './components/SharedInvestigationDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceErrorBoundary, WorkspaceLoadingState } from './components/WorkspaceBoundary';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { NotificationCenterDrawer } from './components/NotificationCenterDrawer';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  IntelligenceCopilotDrawer,
  type CopilotLaunchContext,
} from './components/IntelligenceCopilotDrawer';
import {
  formatWorkspaceDocumentTitle,
  parseTabFromHash,
  resolveChordTab,
  tabToHash,
} from './lib/workspaceRouting';
import type { AutonomyLevel } from './domain/masGovernance';
import type { DynamicRoadmapProgressSummary } from './domain/phase3Readiness';
import type { InvestigationRequest } from './domain/architectureGovernanceContracts';
import type { DashboardSpec } from './domain/dashboardRegistry';
import { Database, LogIn, AlertTriangle, X } from 'lucide-react';

const TopologyView = lazy(() =>
  import('./components/TopologyView').then((m) => ({ default: m.TopologyView }))
);
const SagaSequenceSimulator = lazy(() =>
  import('./components/SagaSequenceSimulator').then((m) => ({ default: m.SagaSequenceSimulator }))
);
const InstrumentMasterStudio = lazy(() =>
  import('./components/InstrumentMasterStudio').then((m) => ({ default: m.InstrumentMasterStudio }))
);
const CodebaseArchitectureView = lazy(() =>
  import('./components/CodebaseArchitectureView').then((m) => ({ default: m.CodebaseArchitectureView }))
);
const MarketObservatory = lazy(() =>
  import('./components/MarketObservatory').then((m) => ({ default: m.MarketObservatory }))
);
const MarketHeatmap = lazy(() =>
  import('./components/MarketHeatmap').then((m) => ({ default: m.MarketHeatmap }))
);
const ArateEngineView = lazy(() =>
  import('./components/ArateEngineView').then((m) => ({ default: m.ArateEngineView }))
);
const AIIntelligenceCentre = lazy(() =>
  import('./components/AIIntelligenceCentre').then((m) => ({ default: m.AIIntelligenceCentre }))
);
const StrategyLaboratory = lazy(() =>
  import('./components/StrategyLaboratory').then((m) => ({ default: m.StrategyLaboratory }))
);
const QuantitativeResearchLab = lazy(() =>
  import('./components/QuantitativeResearchLab').then((m) => ({ default: m.QuantitativeResearchLab }))
);
const RiskDesk = lazy(() =>
  import('./components/RiskDesk').then((m) => ({ default: m.RiskDesk }))
);
const ExecutionDesk = lazy(() =>
  import('./components/ExecutionDesk').then((m) => ({ default: m.ExecutionDesk }))
);
const CloudAutonomyConsole = lazy(() =>
  import('./components/CloudAutonomyConsole').then((m) => ({ default: m.CloudAutonomyConsole }))
);
const BrokerConnectionDashboard = lazy(() =>
  import('./components/BrokerConnectionDashboard').then((m) => ({ default: m.BrokerConnectionDashboard }))
);
const VerificationCenter = lazy(() =>
  import('./components/VerificationCenter').then((m) => ({ default: m.VerificationCenter }))
);
const SystemAdmin = lazy(() =>
  import('./components/SystemAdmin').then((m) => ({ default: m.SystemAdmin }))
);
const AlertConsole = lazy(() =>
  import('./components/AlertConsole').then((m) => ({ default: m.AlertConsole }))
);
const SmsMonitoringDashboard = lazy(() =>
  import('./components/SmsMonitoringDashboard').then((m) => ({ default: m.SmsMonitoringDashboard }))
);
const UraTaxLedgerView = lazy(() =>
  import('./components/UraTaxLedgerView').then((m) => ({ default: m.UraTaxLedgerView }))
);
const PnLForensicsEngine = lazy(() =>
  import('../ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.tsx').then((m) => ({
    default: m.PnLForensicsEngine,
  }))
);
const SharedAuditWorkspace = lazy(() =>
  import('./components/SharedAuditWorkspace').then((m) => ({ default: m.SharedAuditWorkspace }))
);
const SharedCollaborationWorkspace = lazy(() =>
  import('./components/SharedCollaborationWorkspace').then((m) => ({
    default: m.SharedCollaborationWorkspace,
  }))
);

function mergeById<T extends { id: string }>(primary: T[], fallback: T[]): T[] {
  const seen = new Set(primary.map((item) => item.id));
  return [...primary, ...fallback.filter((item) => !seen.has(item.id))];
}

function AtlasWorkspace() {
  const {
    user,
    firebaseUser,
    isAuthenticated,
    authReady,
    operatorRole,
    roleLabel,
    authError,
    signingIn,
    sessionVersion,
    openAuthModal,
  } = useAuth();

  const { notify } = useNotifications();
  const [auditChainValid, setAuditChainValid] = useState<boolean | null>(null);
  const [auditVerifiedCount, setAuditVerifiedCount] = useState<number>(0);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [autonomyLevel, setAutonomyLevel] = useState<AutonomyLevel>('L0_SHADOW_PAPER');
  const [liveTradingEnabled, setLiveTradingEnabled] = useState<boolean>(false);
  const [l1CopilotPendingCount, setL1CopilotPendingCount] = useState<number>(0);
  const [dynamicRoadmapProgress, setDynamicRoadmapProgress] =
    useState<DynamicRoadmapProgressSummary | null>(null);

  const [activeTab, setActiveTab] = useState<DeskTab>(() => {
    if (typeof window === 'undefined') return 'COMMAND_CENTRE';
    return parseTabFromHash(window.location.hash) ?? 'COMMAND_CENTRE';
  });
  const [dashboardSubViewTrigger, setDashboardSubViewTrigger] = useState<{
    tab: DeskTab;
    key?: string;
    ts: number;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('atlas_sidebar_collapsed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [investigationOpen, setInvestigationOpen] = useState<boolean>(false);
  const [investigationSubject, setInvestigationSubject] = useState<InvestigationRequest | null>(null);
  const [copilotOpen, setCopilotOpen] = useState<boolean>(false);
  const [copilotContext, setCopilotContext] = useState<CopilotLaunchContext | null>(null);
  const [assets, setAssets] = useState<MarketAsset[]>(INITIAL_ASSETS);
  const [selectedAsset, setSelectedAsset] = useState<MarketAsset>(INITIAL_ASSETS[0]);
  const [candles, setCandles] = useState<Candle[]>(() =>
    generateHistoricalCandles(INITIAL_ASSETS[0].price, 120)
  );
  const [candleSourceMeta, setCandleSourceMeta] = useState<{
    source: 'LIVE' | 'HIST' | 'SYNTH';
    provenance: 'VENUE_OHLCV' | 'HISTORICAL_DATASET' | 'REBASED_SYNTHETIC' | 'SYNTHETIC_WARMUP';
    isSyntheticOhlcv: boolean;
    orderBookSource: 'LIVE_ORDER_BOOK' | 'SYNTHETIC_BOOK';
    effectiveSpreadBps: number | null;
    spreadSource: 'LIVE_ORDER_BOOK' | 'STATIC_FALLBACK';
  } | null>(null);
  const [orderBook, setOrderBook] = useState<{
    bids: OrderBookEntry[];
    asks: OrderBookEntry[];
  }>(() => generateOrderBook(INITIAL_ASSETS[0].price, INITIAL_ASSETS[0].decimals));
  const [recentTrades, setRecentTrades] = useState<TradeTick[]>([
    { id: 'TRD-1', time: '10:14:38', price: 88642.5, size: 0.85, side: 'BUY' },
    { id: 'TRD-2', time: '10:14:32', price: 88640.2, size: 1.42, side: 'SELL' },
    { id: 'TRD-3', time: '10:14:26', price: 88645.0, size: 0.35, side: 'BUY' },
    { id: 'TRD-4', time: '10:14:19', price: 88639.8, size: 2.1, side: 'SELL' },
    { id: 'TRD-5', time: '10:14:11', price: 88644.1, size: 0.5, side: 'BUY' },
  ]);

  const [agents, setAgents] = useState<AIAgent[]>(INITIAL_AGENTS);
  const [strategies, setStrategies] = useState<Strategy[]>(INITIAL_STRATEGIES);
  const [orders, setOrders] = useState<Order[]>(INITIAL_ORDERS);
  const [incidents, setIncidents] = useState<SystemIncident[]>(INITIAL_INCIDENTS);
  const [auditLogs, setAuditLogs] = useState<AuditRecord[]>(INITIAL_AUDIT_LOGS);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagsMap>(DEFAULT_FEATURE_FLAGS);

  const [killSwitchActive, setKillSwitchActive] = useState<boolean>(false);
  const [riskLimits, setRiskLimits] = useState<PaperRiskLimits>(DEFAULT_PAPER_RISK_LIMITS);
  const [initialPaperBoot] = useState(() =>
    markPositionsAndComputeRisk(
      [],
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD,
      INITIAL_PAPER_CAPITAL_USD
    )
  );
  const [paperPositions, setPaperPositions] = useState<PaperPosition[]>(initialPaperBoot.positions);
  const [workingOrders, setWorkingOrders] = useState<Order[]>([]);
  const [paperFills, setPaperFills] = useState<PaperFillRecord[]>([]);
  const [portfolioSnapshot, setPortfolioSnapshot] = useState<PortfolioRiskSnapshot>(
    initialPaperBoot.snapshot
  );
  const [dailyPnL, setDailyPnL] = useState<number>(initialPaperBoot.snapshot.dailyPnlUsd);
  const [hourlyPnLSeries, setHourlyPnLSeries] = useState<HourlyPnLPoint[]>(() =>
    generateInitialHourlyPnL(initialPaperBoot.snapshot.dailyPnlUsd)
  );
  const [brokerAdapters, setBrokerAdapters] = useState<BrokerAdapterSession[]>(() =>
    createInitialBrokerAdapters()
  );
  const [brokerReconciliations, setBrokerReconciliations] = useState<ReconciliationItem[]>([]);
  const [brokerDispatches, setBrokerDispatches] = useState<BrokerDispatchReceipt[]>([]);
  const [productionReport, setProductionReport] = useState<ProductionReadinessReport | null>(null);
  const [sloTelemetry, setSloTelemetry] = useState<SloTelemetrySnapshot | null>(null);

  // Market Infrastructure State (Authoritative Server + WebSocket Stream)
  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15M');
  const [streamStatus, setStreamStatus] = useState<'CONNECTED' | 'RECONNECTING' | 'OFFLINE'>('RECONNECTING');
  const [lastTelemetryUpdateIso, setLastTelemetryUpdateIso] = useState<string | null>(null);
  const [feeds, setFeeds] = useState<VenueFeedConnector[]>(INITIAL_VENUE_FEEDS);
  const [qualityEvents, setQualityEvents] = useState<DataQualityEvent[]>([]);
  const [recentTicks, setRecentTicks] = useState<NormalizedTickRecord[]>([]);
  const [collarBps, setCollarBps] = useState<number>(150);
  const [totalTicksNormalized, setTotalTicksNormalized] = useState<number>(0);
  const [totalTicksQuarantined, setTotalTicksQuarantined] = useState<number>(0);
  const [streamStats, setStreamStats] = useState({
    connectedVenues: 6,
    totalVenues: 6,
    ingestionRateMsgSec: 0,
    dataQualityScore: 100,
  });

  const dailyPnLRef = useRef(dailyPnL);
  dailyPnLRef.current = dailyPnL;
  const killSwitchRef = useRef(killSwitchActive);
  killSwitchRef.current = killSwitchActive;
  const riskLimitsRef = useRef(riskLimits);
  riskLimitsRef.current = riskLimits;
  const userRef = useRef(user);
  userRef.current = user;
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;
  const selectedSymbolRef = useRef(selectedAsset.symbol);
  selectedSymbolRef.current = selectedAsset.symbol;
  const auditLogsRef = useRef(auditLogs);
  auditLogsRef.current = auditLogs;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const lastCopilotPendingRef = useRef(0);
  const streamWasDroppedRef = useRef(false);

  const createNextAudit = (input: {
    actor: string;
    action: string;
    details: string;
    plane: AuditRecord['plane'];
    timestamp?: string;
  }): AuditRecord => {
    const prevHash = auditLogsRef.current[0]?.hash ?? GENESIS_AUDIT_HASH;
    return createChainedAuditRecord(
      {
        id: `AUD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
        timestamp: input.timestamp || new Date().toLocaleTimeString(),
        actor: input.actor,
        action: input.action,
        details: input.details,
        plane: input.plane,
      },
      prevHash
    );
  };

  const recordAudit = (auditEntry: AuditRecord) => {
    setAuditLogs((prev) => [auditEntry, ...prev]);
    const fbUser = firebaseUserRef.current;
    if (fbUser) {
      void persistAuditLog(fbUser.uid, auditEntry).catch(() => undefined);
    }
  };

  const recordIncident = (
    inc: SystemIncident,
    notifyCategory: 'INCIDENT' | 'RISK' = 'INCIDENT',
    targetTab: DeskTab = 'ALERT_CONSOLE'
  ) => {
    setIncidents((prev) => [inc, ...prev]);
    const fbUser = firebaseUserRef.current;
    if (fbUser) {
      void persistIncident(fbUser.uid, inc).catch(() => undefined);
    }
    notifyRef.current({
      category: notifyCategory,
      severity: inc.severity,
      title: inc.title,
      message: inc.message,
      targetTab,
      incidentId: inc.id,
      dedupeKey: `${notifyCategory}-${inc.title}`,
    });
  };

  const syncHourlyPnLPoint = (nextPnL: number) => {
    setDailyPnL(nextPnL);
    setHourlyPnLSeries((series) => {
      if (series.length === 0) return series;
      const nowHourStr = `${String(new Date().getHours()).padStart(2, '0')}:00`;
      const lastIdx = series.length - 1;
      const prevCum = lastIdx > 0 ? series[lastIdx - 1].cumulativePnL : 0;
      const prevHwm = lastIdx > 0 ? series[lastIdx - 1].highWaterMark : 0;

      if (series[lastIdx].hour === nowHourStr) {
        const updated = [...series];
        updated[lastIdx] = {
          ...updated[lastIdx],
          cumulativePnL: nextPnL,
          hourlyDelta: Number((nextPnL - prevCum).toFixed(2)),
          highWaterMark: Number(
            Math.max(prevHwm, series[lastIdx].highWaterMark, nextPnL).toFixed(2)
          ),
          isCurrentHour: true,
        };
        return updated;
      }
      const clearedPrev = series.map((pt) => ({ ...pt, isCurrentHour: false }));
      const lastCum = clearedPrev[clearedPrev.length - 1].cumulativePnL;
      const lastHwm = clearedPrev[clearedPrev.length - 1].highWaterMark;
      return [
        ...clearedPrev,
        {
          hour: nowHourStr,
          cumulativePnL: nextPnL,
          hourlyDelta: Number((nextPnL - lastCum).toFixed(2)),
          highWaterMark: Number(Math.max(lastHwm, nextPnL).toFixed(2)),
          isCurrentHour: true,
        },
      ];
    });
  };

  const applyPaperPortfolioPayload = (payload: {
    positions?: PaperPosition[];
    workingOrders?: Order[];
    fills?: PaperFillRecord[];
    snapshot?: PortfolioRiskSnapshot;
    limits?: PaperRiskLimits;
    killSwitchActive?: boolean;
  }) => {
    if (Array.isArray(payload.positions)) setPaperPositions(payload.positions);
    if (Array.isArray(payload.workingOrders)) setWorkingOrders(payload.workingOrders);
    if (Array.isArray(payload.fills)) setPaperFills(payload.fills);
    if (payload.limits) setRiskLimits(payload.limits);
    if (typeof payload.killSwitchActive === 'boolean') {
      setKillSwitchActive(payload.killSwitchActive);
    }
    if (payload.snapshot) {
      setPortfolioSnapshot(payload.snapshot);
      syncHourlyPnLPoint(payload.snapshot.dailyPnlUsd);
    }
  };

  const applyBrokerOverviewPayload = (payload?: {
    adapters?: BrokerAdapterSession[];
    reconciliations?: ReconciliationItem[];
    dispatches?: BrokerDispatchReceipt[];
  }) => {
    if (!payload) return;
    if (Array.isArray(payload.adapters)) {
      setBrokerAdapters(
        payload.adapters.map((a) => ({
          ...a,
          assetClasses: Array.isArray(a.assetClasses) ? a.assetClasses : [],
          uncertainSymbols: Array.isArray(a.uncertainSymbols) ? a.uncertainSymbols : [],
        }))
      );
    }
    if (Array.isArray(payload.reconciliations)) setBrokerReconciliations(payload.reconciliations);
    if (Array.isArray(payload.dispatches)) setBrokerDispatches(payload.dispatches);
  };

  // Hydrate and subscribe to Firestore state when Firebase Google Sign-In is active
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      if (!isAuthenticated) {
        setOrders(INITIAL_ORDERS);
        setIncidents(INITIAL_INCIDENTS);
        setAuditLogs(INITIAL_AUDIT_LOGS);
        setStrategies(INITIAL_STRATEGIES);
        setFeatureFlags(DEFAULT_FEATURE_FLAGS);
      }
      return;
    }

    const unsubOrders = subscribeToOrders(firebaseUser.uid, (persistedOrders) => {
      setOrders(mergeById(persistedOrders, INITIAL_ORDERS));
    });

    const unsubRisk = subscribeToRiskState(firebaseUser.uid, (risk) => {
      if (!risk) return;
      const nextLimits: PaperRiskLimits = {
        ...riskLimitsRef.current,
        var99LimitUsd: risk.var99Limit ?? riskLimitsRef.current.var99LimitUsd,
        maxGrossLeverage: risk.leverageCap ?? riskLimitsRef.current.maxGrossLeverage,
        dailyLossLimitUsd: risk.dailyLossLimit ?? riskLimitsRef.current.dailyLossLimitUsd,
        singleTicketLimitUsd: risk.singleTicketLimit ?? riskLimitsRef.current.singleTicketLimitUsd,
        maxConcentrationPct: risk.maxConcentrationPct ?? riskLimitsRef.current.maxConcentrationPct,
      };
      setKillSwitchActive(risk.killSwitchActive);
      setRiskLimits(nextLimits);
      void authorizedFetch('/api/risk/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          killSwitchActive: risk.killSwitchActive,
          ...nextLimits,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const synced = await safeParseJson(res);
          if (synced.success && synced.portfolio) {
            applyPaperPortfolioPayload(synced.portfolio);
          }
        })
        .catch(() => undefined);
    });

    const unsubAudit = subscribeToAuditLogs(firebaseUser.uid, (persistedLogs) => {
      setAuditLogs(mergeById(persistedLogs, INITIAL_AUDIT_LOGS));
    });

    const unsubIncidents = subscribeToIncidents(firebaseUser.uid, (persistedIncidents) => {
      setIncidents(mergeById(persistedIncidents, INITIAL_INCIDENTS));
    });

    const unsubStrategies = subscribeToStrategies(firebaseUser.uid, (overrides) => {
      setStrategies(
        INITIAL_STRATEGIES.map((s) => {
          const ov = overrides[s.id];
          return ov ? { ...s, stage: ov.stage, status: ov.status } : s;
        })
      );
    });

    const unsubFlags = subscribeToFeatureFlags(firebaseUser.uid, (persistedFlags) => {
      if (persistedFlags) {
        setFeatureFlags(persistedFlags);
      }
    });

    return () => {
      unsubOrders();
      unsubRisk();
      unsubAudit();
      unsubIncidents();
      unsubStrategies();
      unsubFlags();
    };
  }, [authReady, firebaseUser, isAuthenticated]);

  // Fetch historical candles & L2 orderbook when selected asset or timeframe changes
  useEffect(() => {
    let cancelled = false;
    const loadHistory = async () => {
      try {
        const res = await fetch(
          `/api/market/history?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}`
        );
        if (!res.ok) return;
        const data = await safeParseJson(res);
        if (cancelled || !data.success) return;
        if (Array.isArray(data.candles)) setCandles(data.candles);
        if (data.candleSource || data.candleProvenance || typeof data.effectiveSpreadBps === 'number') {
          setCandleSourceMeta({
            source:
              data.candleSource === 'LIVE' || data.candleSource === 'HIST' || data.candleSource === 'SYNTH'
                ? data.candleSource
                : 'SYNTH',
            provenance:
              data.candleProvenance === 'VENUE_OHLCV' ||
              data.candleProvenance === 'HISTORICAL_DATASET' ||
              data.candleProvenance === 'REBASED_SYNTHETIC' ||
              data.candleProvenance === 'SYNTHETIC_WARMUP'
                ? data.candleProvenance
                : 'SYNTHETIC_WARMUP',
            isSyntheticOhlcv: Boolean(data.isSyntheticOhlcv),
            orderBookSource:
              data.orderBookSource === 'LIVE_ORDER_BOOK' ? 'LIVE_ORDER_BOOK' : 'SYNTHETIC_BOOK',
            effectiveSpreadBps:
              typeof data.effectiveSpreadBps === 'number' && Number.isFinite(data.effectiveSpreadBps)
                ? data.effectiveSpreadBps
                : null,
            spreadSource:
              data.spreadSource === 'LIVE_ORDER_BOOK' ? 'LIVE_ORDER_BOOK' : 'STATIC_FALLBACK',
          });
        }
        if (data.orderBook) setOrderBook(data.orderBook);
      } catch {
        if (!cancelled) {
          setCandles(generateHistoricalCandles(selectedAsset.price, 120));
          setCandleSourceMeta({
            source: 'SYNTH',
            provenance: 'SYNTHETIC_WARMUP',
            isSyntheticOhlcv: true,
            orderBookSource: 'SYNTHETIC_BOOK',
            effectiveSpreadBps: null,
            spreadSource: 'STATIC_FALLBACK',
          });
          setOrderBook(generateOrderBook(selectedAsset.price, selectedAsset.decimals));
        }
      }
    };
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [selectedAsset.symbol, timeframe]);

  // Connect to authoritative server WebSocket (/ws/market-stream) with auth token & REST hydration
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let unauthenticatedFallbackAttempted = false;

    const hydrateRestSnapshot = async () => {
      try {
        const mktRes = await fetch('/api/market/snapshot');
        if (mktRes.ok) {
          const data = await safeParseJson(mktRes);
          if (!disposed && data.success) {
            if (Array.isArray(data.assets)) setAssets(data.assets);
            if (Array.isArray(data.feeds)) setFeeds(data.feeds);
            if (Array.isArray(data.qualityEvents)) setQualityEvents(data.qualityEvents);
            if (Array.isArray(data.recentTicks)) setRecentTicks(data.recentTicks);
            if (Array.isArray(data.recentTrades)) setRecentTrades(data.recentTrades);
            if (typeof data.collarBps === 'number') setCollarBps(data.collarBps);
            if (typeof data.totalTicksNormalized === 'number') {
              setTotalTicksNormalized(data.totalTicksNormalized);
            }
            if (typeof data.totalTicksQuarantined === 'number') {
              setTotalTicksQuarantined(data.totalTicksQuarantined);
            }
            if (data.stats) setStreamStats(data.stats);
            setLastTelemetryUpdateIso(new Date().toISOString());
          }
        }

        const token = await getActiveAuthToken();
        if (!token && !isAuthenticated) {
          setAuditChainValid(null);
          return;
        }

        const [paperRes, brokerRes, prodRes, auditRes, masRes, cloudRes] = await Promise.all([
          authorizedFetch('/api/paper/portfolio'),
          authorizedFetch('/api/brokers/overview'),
          authorizedFetch('/api/production/readiness'),
          authorizedFetch('/api/audit/ledger'),
          authorizedFetch('/api/mas/overview'),
          authorizedFetch('/api/cloud/autonomy/overview'),
        ]);
        if (paperRes.ok) {
          const pData = await safeParseJson(paperRes);
          if (!disposed && pData.success) {
            applyPaperPortfolioPayload(pData);
          }
        }
        if (brokerRes.ok) {
          const bData = await safeParseJson(brokerRes);
          if (!disposed && bData.success) {
            applyBrokerOverviewPayload(bData);
          }
        }
        if (prodRes.ok) {
          const prData = await safeParseJson(prodRes);
          if (!disposed && prData.success && prData.report) {
            setProductionReport(prData.report);
            if (prData.report.slo) setSloTelemetry(prData.report.slo);
          }
        }
        if (auditRes.ok) {
          const aData = await safeParseJson(auditRes);
          if (!disposed && aData.success) {
            setAuditChainValid(Boolean(aData.chainValid));
            setAuditVerifiedCount(Number(aData.verifiedCount ?? 0));
            if (Array.isArray(aData.records) && aData.records.length > 0 && !firebaseUserRef.current) {
              setAuditLogs(mergeById(aData.records, INITIAL_AUDIT_LOGS));
            }
          }
        }
        if (masRes.ok) {
          const mData = await safeParseJson<{
            success?: boolean;
            state?: { autonomyLevel?: AutonomyLevel; liveTradingEnabled?: boolean };
          }>(masRes);
          if (!disposed && mData.success && mData.state) {
            if (mData.state.autonomyLevel) setAutonomyLevel(mData.state.autonomyLevel);
            setLiveTradingEnabled(Boolean(mData.state.liveTradingEnabled));
          }
        }
        if (cloudRes.ok) {
          const cData = await safeParseJson<{
            success?: boolean;
            overview?: {
              autonomyLevel?: AutonomyLevel;
              liveTradingEnabled?: boolean;
              dynamicRoadmapProgress?: DynamicRoadmapProgressSummary;
              l1CopilotSummary?: { pendingCount?: number };
            };
          }>(cloudRes);
          if (!disposed && cData.success && cData.overview) {
            if (cData.overview.autonomyLevel) setAutonomyLevel(cData.overview.autonomyLevel);
            if (typeof cData.overview.liveTradingEnabled === 'boolean') {
              setLiveTradingEnabled(cData.overview.liveTradingEnabled);
            }
            if (cData.overview.dynamicRoadmapProgress) {
              setDynamicRoadmapProgress(cData.overview.dynamicRoadmapProgress);
            }
            if (cData.overview.l1CopilotSummary) {
              setL1CopilotPendingCount(Number(cData.overview.l1CopilotSummary.pendingCount ?? 0));
            }
          }
        }
      } catch {
        // Ignore transient startup network errors
      }
    };

    const connect = async (forcePublic: boolean = false) => {
      if (disposed) return;
      const token = forcePublic ? null : await getActiveAuthToken();
      if (disposed) return;
      let query = '';
      if (!forcePublic && (isAuthenticated || token)) {
        try {
          const ticketRes = await authorizedFetch('/api/ws/ticket', {
            method: 'POST',
          });
          if (ticketRes.ok) {
            const ticketData = await safeParseJson<{ success?: boolean; ticket?: string }>(ticketRes);
            if (ticketData.success && typeof ticketData.ticket === 'string') {
              query = `?ticket=${encodeURIComponent(ticketData.ticket)}`;
            }
          }
        } catch {
          // Fall back to public stream if ticket exchange fails transiently
        }
      }
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/market-stream${query}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!disposed) {
          unauthenticatedFallbackAttempted = false;
          setStreamStatus('CONNECTED');
          if (streamWasDroppedRef.current) {
            streamWasDroppedRef.current = false;
            notifyRef.current({
              category: 'APP',
              severity: 'SUCCESS',
              title: 'Market Stream Connected',
              message: 'Authoritative real-time WebSocket stream synchronized.',
              dedupeKey: 'ws-stream-connected',
            });
          }
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(event.data as string);
          if (msg.type === 'MARKET_SNAPSHOT' || msg.type === 'MARKET_TICK') {
            if (Array.isArray(msg.assets)) {
              setAssets(msg.assets);
              const matched = (msg.assets as MarketAsset[]).find(
                (a) => a.symbol === selectedSymbolRef.current
              );
              if (matched) {
                setSelectedAsset(matched);
                setOrderBook(buildServerOrderBook(matched.price, matched.decimals));
                setCandles((prev) => {
                  if (prev.length === 0) return prev;
                  const updated = [...prev];
                  const last = updated[updated.length - 1];
                  updated[updated.length - 1] = {
                    ...last,
                    close: matched.price,
                    high: Math.max(last.high, matched.price),
                    low: Math.min(last.low, matched.price),
                  };
                  return updated;
                });
              }
            }
            if (Array.isArray(msg.feeds)) setFeeds(msg.feeds);
            if (Array.isArray(msg.qualityEvents)) setQualityEvents(msg.qualityEvents);
            if (Array.isArray(msg.recentTicks)) setRecentTicks(msg.recentTicks);
            if (msg.latestTick) {
              setRecentTicks((prev) => [msg.latestTick, ...prev.slice(0, 29)]);
            }
            if (Array.isArray(msg.recentTrades)) setRecentTrades(msg.recentTrades);
            if (typeof msg.totalTicksNormalized === 'number') {
              setTotalTicksNormalized(msg.totalTicksNormalized);
            }
            if (msg.stats) setStreamStats(msg.stats);
            setLastTelemetryUpdateIso(new Date().toISOString());

            if (msg.paperPortfolio) {
              applyPaperPortfolioPayload(msg.paperPortfolio);
            }
            if (msg.brokerOverview) {
              applyBrokerOverviewPayload(msg.brokerOverview);
            }
            if (msg.productionReport) {
              setProductionReport(msg.productionReport);
              if (msg.productionReport.slo) setSloTelemetry(msg.productionReport.slo);
            }
            if (msg.sloTelemetry) {
              setSloTelemetry(msg.sloTelemetry);
            }
            if (msg.autonomyLevel) {
              setAutonomyLevel(msg.autonomyLevel);
            }
            if (typeof msg.liveTradingEnabled === 'boolean') {
              setLiveTradingEnabled(msg.liveTradingEnabled);
            }
            if (msg.dynamicRoadmapProgress) {
              setDynamicRoadmapProgress(msg.dynamicRoadmapProgress);
            }
            if (msg.l1CopilotSummary) {
              const nextPending = Number(msg.l1CopilotSummary.pendingCount ?? 0);
              setL1CopilotPendingCount(nextPending);
              if (nextPending > lastCopilotPendingRef.current) {
                notifyRef.current({
                  category: 'AI',
                  severity: 'INFO',
                  title: 'New L1 Co-Pilot Proposal Ready',
                  message: `${nextPending} operator trade proposal(s) queued for sign-off on Execution Desk.`,
                  targetTab: 'EXECUTION_DESK',
                  dedupeKey: `copilot-queue-${nextPending}`,
                });
              }
              lastCopilotPendingRef.current = nextPending;
              window.dispatchEvent(
                new CustomEvent('atlas:l1-copilot-update', {
                  detail: {
                    autonomyLevel: msg.autonomyLevel,
                    activeTradingMode: msg.activeTradingMode,
                    l1CopilotSummary: msg.l1CopilotSummary,
                  },
                })
              );
            }

            if (Array.isArray(msg.autoFilledOrders) && msg.autoFilledOrders.length > 0) {
              for (const af of msg.autoFilledOrders as Array<{
                orderId: string;
                symbol: string;
                executedPrice: number;
                side: 'BUY' | 'SELL';
                quantity: number;
                venue: string;
              }>) {
                setOrders((prev) =>
                  prev.map((o) =>
                    o.id === af.orderId
                      ? { ...o, status: 'FILLED', executedPrice: af.executedPrice }
                      : o
                  )
                );
                const auditEntry = createNextAudit({
                  actor: 'PAPER_MATCHING_ENGINE',
                  action: 'WORKING_LIMIT_FILLED',
                  details: `Resting ${af.orderId} (${af.side} ${af.quantity} ${af.symbol}) filled @ $${af.executedPrice} on ${af.venue}`,
                  plane: 'P4_EXECUTION',
                });
                recordAudit(auditEntry);
                if (firebaseUserRef.current) {
                  void updateOrderStatus(
                    firebaseUserRef.current.uid,
                    af.orderId,
                    'FILLED',
                    af.executedPrice
                  ).catch(() => undefined);
                }
                notifyRef.current({
                  category: 'TRADE',
                  severity: 'SUCCESS',
                  title: `Working Limit Filled (${af.symbol})`,
                  message: `${af.side} ${af.quantity} ${af.symbol} filled @ $${af.executedPrice.toLocaleString()} on ${af.venue}`,
                  symbol: af.symbol,
                  orderId: af.orderId,
                  targetTab: 'EXECUTION_DESK',
                  dedupeKey: `fill-${af.orderId}`,
                });
              }
            }
          } else if (msg.type === 'PAPER_PORTFOLIO_UPDATE') {
            applyPaperPortfolioPayload(msg);
            if (msg.l1CopilotSummary) {
              const nextPending = Number(msg.l1CopilotSummary.pendingCount ?? 0);
              setL1CopilotPendingCount(nextPending);
              lastCopilotPendingRef.current = nextPending;
              window.dispatchEvent(
                new CustomEvent('atlas:l1-copilot-update', {
                  detail: { l1CopilotSummary: msg.l1CopilotSummary },
                })
              );
            }
          } else if (msg.type === 'L1_COPILOT_UPDATE') {
            if (msg.autonomyLevel) {
              setAutonomyLevel(msg.autonomyLevel);
            }
            if (msg.l1CopilotSummary) {
              const nextPending = Number(msg.l1CopilotSummary.pendingCount ?? 0);
              setL1CopilotPendingCount(nextPending);
              if (nextPending > lastCopilotPendingRef.current) {
                notifyRef.current({
                  category: 'AI',
                  severity: 'INFO',
                  title: 'AI Co-Pilot Signal Proposed',
                  message: `${nextPending} L1 assisted proposal(s) awaiting operator review.`,
                  targetTab: 'EXECUTION_DESK',
                  dedupeKey: `l1-proposal-${nextPending}`,
                });
              }
              lastCopilotPendingRef.current = nextPending;
              window.dispatchEvent(
                new CustomEvent('atlas:l1-copilot-update', {
                  detail: {
                    autonomyLevel: msg.autonomyLevel,
                    activeTradingMode: msg.activeTradingMode,
                    l1CopilotSummary: msg.l1CopilotSummary,
                  },
                })
              );
            }
          } else if (msg.type === 'AUTONOMY_PROGRESSION_UPDATE') {
            if (msg.autonomyLevel) {
              setAutonomyLevel(msg.autonomyLevel);
            }
            if (typeof msg.liveTradingEnabled === 'boolean') {
              setLiveTradingEnabled(msg.liveTradingEnabled);
            }
            if (msg.dynamicRoadmapProgress) {
              setDynamicRoadmapProgress(msg.dynamicRoadmapProgress);
            }
            if (msg.l1CopilotSummary) {
              setL1CopilotPendingCount(Number(msg.l1CopilotSummary.pendingCount ?? 0));
              window.dispatchEvent(
                new CustomEvent('atlas:l1-copilot-update', {
                  detail: {
                    autonomyLevel: msg.autonomyLevel,
                    activeTradingMode: msg.activeTradingMode,
                    l1CopilotSummary: msg.l1CopilotSummary,
                  },
                })
              );
            }
            notifyRef.current({
              category: 'AI',
              severity: 'INFO',
              title: 'Autonomous Engine Transition',
              message: `Cloud autonomy level updated to ${msg.autonomyLevel || 'ACTIVE'}.`,
              targetTab: 'CLOUD_AUTONOMY',
              dedupeKey: `autonomy-${msg.autonomyLevel || 'update'}`,
            });
            window.dispatchEvent(
              new CustomEvent('atlas:cloud-autonomy-progression', {
                detail: msg,
              })
            );
          } else if (msg.type === 'BROKER_STATE_UPDATE') {
            applyBrokerOverviewPayload(msg);
          } else if (msg.type === 'PRODUCTION_VALIDATION_UPDATE') {
            if (msg.report) {
              setProductionReport(msg.report);
              if (msg.report.slo) setSloTelemetry(msg.report.slo);
            }
          } else if (msg.type === 'RISK_BREACH') {
            setKillSwitchActive(true);
            if (msg.paperPortfolio) applyPaperPortfolioPayload(msg.paperPortfolio);
            const transitionId =
              typeof msg.transitionId === 'string'
                ? msg.transitionId
                : typeof msg.killSwitchFsm?.lastTransitionId === 'string'
                ? msg.killSwitchFsm.lastTransitionId
                : null;
            const configuredLimit = riskLimitsRef.current.dailyLossLimitUsd;
            const baseReason =
              typeof msg.reason === 'string'
                ? msg.reason
                : `Daily loss limit ($${configuredLimit.toLocaleString()}) breached — automatic risk circuit breaker engaged.`;
            const inc: SystemIncident = {
              id: `INC-${Date.now().toString().slice(-6)}`,
              plane: 'P3_INTELLIGENCE',
              severity: 'CRITICAL',
              title: 'Daily Drawdown Hard Stop Breached — Kill Switch Auto-Tripped',
              message: transitionId ? `${baseReason} [transitionId=${transitionId}]` : baseReason,
              timestamp: new Date().toLocaleTimeString(),
              resolved: false,
              acknowledged: false,
            };
            recordIncident(inc, 'RISK', 'RISK_CAPITAL');
            if (firebaseUserRef.current) {
              void persistRiskState(firebaseUserRef.current.uid, {
                killSwitchActive: true,
                dailyPnL: dailyPnLRef.current,
                var99Limit: riskLimitsRef.current.var99LimitUsd,
                leverageCap: riskLimitsRef.current.maxGrossLeverage,
                dailyLossLimit: riskLimitsRef.current.dailyLossLimitUsd,
                singleTicketLimit: riskLimitsRef.current.singleTicketLimitUsd,
                maxConcentrationPct: riskLimitsRef.current.maxConcentrationPct,
                reason: inc.message,
              }).catch(() => undefined);
            }
          } else if (msg.type === 'FEED_STATUS') {
            if (Array.isArray(msg.feeds)) setFeeds(msg.feeds);
            if (msg.stats) setStreamStats(msg.stats);
          } else if (msg.type === 'QUALITY_EVENT') {
            if (msg.event) {
              setQualityEvents((prev) => [msg.event, ...prev.slice(0, 29)]);
              setTotalTicksQuarantined((c) => c + 1);
            }
            if (Array.isArray(msg.feeds)) setFeeds(msg.feeds);
            if (msg.stats) setStreamStats(msg.stats);
          } else if (msg.type === 'INGEST_CONFIRMED') {
            if (msg.tick) {
              setRecentTicks((prev) => [msg.tick, ...prev.slice(0, 29)]);
            }
            if (typeof msg.totalTicksNormalized === 'number') {
              setTotalTicksNormalized(msg.totalTicksNormalized);
            }
            if (msg.stats) setStreamStats(msg.stats);
          }
        } catch (err) {
          console.error('Malformed WS market message:', err);
        }
      };

      ws.onclose = (event) => {
        if (disposed) return;
        streamWasDroppedRef.current = true;
        if (event.code === 4001) {
          const hadLocalToken = Boolean(getStoredAtlasToken());
          if (hadLocalToken) {
            clearStoredAtlasToken();
          }
          if (!unauthenticatedFallbackAttempted) {
            unauthenticatedFallbackAttempted = true;
            setStreamStatus('RECONNECTING');
            setAuthNotice(
              'WebSocket session token expired or invalid. Reconnecting in public read-only stream mode.'
            );
            notifyRef.current({
              category: 'APP',
              severity: 'WARNING',
              title: 'Session Token Refreshed Required',
              message: 'WebSocket session token expired; fell back to public telemetry stream.',
              dedupeKey: 'ws-auth-expired',
            });
            reconnectTimer = setTimeout(() => {
              void connect(true);
            }, 1000);
          } else {
            setStreamStatus('OFFLINE');
          }
          return;
        }
        setStreamStatus('RECONNECTING');
        reconnectTimer = setTimeout(() => {
          void connect(false);
        }, 2000);
      };

      ws.onerror = () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };
    };

    const handleBrowserOnline = () => {
      if (disposed) return;
      void hydrateRestSnapshot();
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        void connect(false);
      }
    };

    window.addEventListener('online', handleBrowserOnline);
    void hydrateRestSnapshot();
    void connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleBrowserOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      closeWebSocketSafely(ws);
    };
  }, [sessionVersion, isAuthenticated]);

  const handleAuthGateResponse = (
    res: Response,
    data: { reason?: string; error?: string },
    fallbackMessage?: string
  ): boolean => {
    if (res.status === 401) {
      setAuthNotice(data.reason || 'Sign in required to execute control-plane or OMS actions.');
      openAuthModal('SIGN_IN');
      return true;
    }
    if (res.status === 403 && data.error === 'FORBIDDEN_ROLE') {
      setAuthNotice(data.reason || 'Your current RBAC role is not authorized for this action.');
      return true;
    }
    const reason = data.reason || data.error || fallbackMessage || `Request failed (HTTP ${res.status})`;
    setAuthNotice(reason);
    return false;
  };

  // Handlers
  const handleToggleKillSwitch = async (action: 'TRIGGER' | 'RESET', reason?: string) => {
    const isTripped = action === 'TRIGGER';
    try {
      if (action === 'RESET') {
        const beginRes = await authorizedFetch('/api/risk/kill-switch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'BEGIN_RECOVERY', reason: reason || 'Operator initiating recovery reconciliation' }),
        });
        const beginData = await safeParseJson(beginRes);
        if (!beginRes.ok && beginData.error !== 'NOT_TRIGGERED') {
          handleAuthGateResponse(beginRes, beginData, 'Failed to initiate kill switch recovery.');
          return;
        }
      }
      const res = await authorizedFetch('/api/risk/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        handleAuthGateResponse(res, data, 'Failed to update kill switch state.');
        return;
      }
      if (data.success) {
        setAuthNotice(null);
        setKillSwitchActive(isTripped);

        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? `${operatorRole} (${user.email || 'Operator'})` : 'OPERATOR (Console)',
            action: isTripped ? 'ENGAGE_KILL_SWITCH' : 'RESET_KILL_SWITCH',
            details: isTripped
              ? reason || 'Emergency trip of execution safety gate'
              : 'Circuit breaker cleared to nominal state',
            plane: 'P3_INTELLIGENCE',
          });
        recordAudit(newAudit);

        if (isTripped) {
          const newIncident: SystemIncident = {
            id: `INC-${Date.now().toString().slice(-6)}`,
            plane: 'P4_EXECUTION',
            severity: 'CRITICAL',
            title: 'Emergency Kill Switch Triggered by Operator',
            message:
              'All automated and assisted execution sessions paused. Routing to external venues locked.',
            timestamp: new Date().toLocaleTimeString(),
            resolved: false,
            acknowledged: true,
          };
          recordIncident(newIncident, 'RISK', 'RISK_CAPITAL');
        } else {
          notify({
            category: 'RISK',
            severity: 'INFO',
            title: 'Kill Switch Cleared',
            message: 'Circuit breaker reset to nominal execution state.',
            targetTab: 'RISK_CAPITAL',
            dedupeKey: 'kill-switch-reset',
          });
        }

        if (data.portfolio) {
          applyPaperPortfolioPayload(data.portfolio);
        }

        if (firebaseUser) {
          void persistRiskState(firebaseUser.uid, {
            killSwitchActive: isTripped,
            dailyPnL: dailyPnLRef.current,
            var99Limit: riskLimitsRef.current.var99LimitUsd,
            leverageCap: riskLimitsRef.current.maxGrossLeverage,
            dailyLossLimit: riskLimitsRef.current.dailyLossLimitUsd,
            singleTicketLimit: riskLimitsRef.current.singleTicketLimitUsd,
            maxConcentrationPct: riskLimitsRef.current.maxConcentrationPct,
            reason: isTripped ? reason || 'Kill switch engaged' : 'Kill switch reset',
          }).catch((e) => console.error('Persist risk state failed:', e));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to toggle kill switch.';
      console.error('Failed to toggle kill switch:', err);
      setAuthNotice(msg);
    }
  };

  const handleOrderSubmitted = (
    order: Order,
    idempotencyKey?: string,
    portfolio?: {
      positions: PaperPosition[];
      workingOrders: Order[];
      fills: PaperFillRecord[];
      snapshot: PortfolioRiskSnapshot;
      limits: PaperRiskLimits;
    },
    _realizedPnlDeltaUsd?: number
  ) => {
    setOrders((prev) => [order, ...prev]);

    const newAudit = createNextAudit({
      actor: `OMS_${order.executionMode}`,
      action: order.status === 'FILLED' ? 'PAPER_ORDER_FILLED' : 'PAPER_LIMIT_RESTING',
      details:
        order.status === 'FILLED'
          ? `${order.side} ${order.quantity} ${order.symbol} @ $${order.executedPrice?.toLocaleString()} on ${order.venue}`
          : `${order.side} ${order.quantity} ${order.symbol} Limit @ $${order.price.toLocaleString()} resting on ${order.venue}`,
      plane: 'P4_EXECUTION',
      timestamp: order.timestamp,
    });
    recordAudit(newAudit);

    if (portfolio) {
      applyPaperPortfolioPayload(portfolio);
    }

    notify({
      category: 'TRADE',
      severity: order.status === 'FILLED' ? 'SUCCESS' : 'INFO',
      title:
        order.status === 'FILLED'
          ? `Order Filled · ${order.side} ${order.symbol}`
          : `Limit Staged · ${order.side} ${order.symbol}`,
      message:
        order.status === 'FILLED'
          ? `${order.side} ${order.quantity} ${order.symbol} @ $${(order.executedPrice ?? order.price).toLocaleString()} (${order.venue})`
          : `${order.side} ${order.quantity} ${order.symbol} resting @ $${order.price.toLocaleString()}`,
      symbol: order.symbol,
      orderId: order.id,
      targetTab: 'EXECUTION_DESK',
      dedupeKey: `order-${order.id}-${order.status}`,
    });

    const latestDailyPnL = portfolio?.snapshot?.dailyPnlUsd ?? dailyPnLRef.current;

    if (firebaseUser) {
      void persistOrder(firebaseUser.uid, order, idempotencyKey).catch((e) =>
        console.error('Persist order failed:', e)
      );
      void persistRiskState(firebaseUser.uid, {
        killSwitchActive: killSwitchRef.current,
        dailyPnL: latestDailyPnL,
        var99Limit: riskLimitsRef.current.var99LimitUsd,
        leverageCap: riskLimitsRef.current.maxGrossLeverage,
        dailyLossLimit: riskLimitsRef.current.dailyLossLimitUsd,
        singleTicketLimit: riskLimitsRef.current.singleTicketLimitUsd,
        maxConcentrationPct: riskLimitsRef.current.maxConcentrationPct,
        reason: `Paper order ${order.id} (${order.status})`,
      }).catch((e) => console.error('Persist post-fill risk state failed:', e));
    }
  };

  const handleUpdateRiskLimits = async (
    next: Partial<PaperRiskLimits>
  ): Promise<{ success: boolean; reason?: string }> => {
    try {
      const res = await authorizedFetch('/api/risk/limits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Failed to save risk limits.');
        return {
          success: false,
          reason: data.reason || data.error || `Request failed (HTTP ${res.status})`,
        };
      }
      if (data.portfolio) {
        setAuthNotice(null);
        applyPaperPortfolioPayload(data.portfolio);
        const updatedLimits = data.limits as PaperRiskLimits;
        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'RISK_OFFICER',
            action: 'UPDATE_RISK_LIMITS',
            details: `VaR99 Cap $${updatedLimits.var99LimitUsd.toLocaleString()} · Max Lev ${updatedLimits.maxGrossLeverage}x · Daily Stop $${updatedLimits.dailyLossLimitUsd.toLocaleString()}`,
            plane: 'P3_INTELLIGENCE',
          });
        recordAudit(newAudit);
        notify({
          category: 'RISK',
          severity: 'INFO',
          title: 'Risk Guardrails Updated',
          message: `VaR99 Cap $${updatedLimits.var99LimitUsd.toLocaleString()} · Max Lev ${updatedLimits.maxGrossLeverage}x`,
          targetTab: 'RISK_CAPITAL',
        });
        if (firebaseUser) {
          void persistRiskState(firebaseUser.uid, {
            killSwitchActive: killSwitchRef.current,
            dailyPnL: data.portfolio.snapshot?.dailyPnlUsd ?? dailyPnLRef.current,
            var99Limit: updatedLimits.var99LimitUsd,
            leverageCap: updatedLimits.maxGrossLeverage,
            dailyLossLimit: updatedLimits.dailyLossLimitUsd,
            singleTicketLimit: updatedLimits.singleTicketLimitUsd,
            maxConcentrationPct: updatedLimits.maxConcentrationPct,
            reason: 'Updated risk limits via Risk Desk',
          }).catch(() => undefined);
        }
      }
      return { success: true };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unable to save risk limits.';
      setAuthNotice(reason);
      return { success: false, reason };
    }
  };

  const handleCancelWorkingOrder = async (orderId: string) => {
    try {
      const res = await authorizedFetch(`/api/paper/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, `Unable to cancel order ${orderId}.`);
        return;
      }
      setAuthNotice(null);
      if (data.portfolio) {
        applyPaperPortfolioPayload(data.portfolio);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: 'CANCELED' } : o))
        );
        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'OMS_OPERATOR',
            action: 'CANCEL_WORKING_ORDER',
            details: `Canceled resting paper limit order ${orderId}`,
            plane: 'P4_EXECUTION',
          });
        recordAudit(newAudit);
        notify({
          category: 'TRADE',
          severity: 'INFO',
          title: 'Working Order Canceled',
          message: `Canceled resting limit order ${orderId}.`,
          orderId,
          targetTab: 'EXECUTION_DESK',
        });
        if (firebaseUser) {
          void updateOrderStatus(firebaseUser.uid, orderId, 'CANCELED').catch(() => undefined);
        }
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : `Failed to cancel order ${orderId}.`);
    }
  };

  const handleClosePosition = async (symbol: string) => {
    try {
      const res = await authorizedFetch(`/api/paper/positions/${encodeURIComponent(symbol)}/close`, {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, `Failed to close position ${symbol}.`);
        return;
      }
      setAuthNotice(null);
      if (data.portfolio) {
        applyPaperPortfolioPayload(data.portfolio);
        const f = data.fillDetails as PaperFillRecord;
        const flattenOrder: Order = {
          id: data.orderId,
          symbol: f.symbol,
          side: f.side,
          type: 'MARKET',
          quantity: f.quantity,
          price: f.executedPrice,
          executedPrice: f.executedPrice,
          notional: f.notionalUsd,
          status: 'FILLED',
          executionMode: 'MANUAL',
          venue: f.venue,
          timestamp: f.timestamp,
          feeBps: f.feeBps,
        };
        setOrders((prev) => [flattenOrder, ...prev]);
        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'OMS_OPERATOR',
            action: 'FLATTEN_PAPER_POSITION',
            details: `Flattened ${symbol}: ${f.side} ${f.quantity} @ $${f.executedPrice} (Realized Δ ${f.realizedPnlDeltaUsd >= 0 ? '+' : '-'}$${Math.abs(f.realizedPnlDeltaUsd).toLocaleString()})`,
            plane: 'P4_EXECUTION',
          });
        recordAudit(newAudit);
        notify({
          category: 'TRADE',
          severity: 'SUCCESS',
          title: `Position Flattened (${symbol})`,
          message: `${f.side} ${f.quantity} @ $${f.executedPrice.toLocaleString()} (Δ ${f.realizedPnlDeltaUsd >= 0 ? '+' : '-'}$${Math.abs(f.realizedPnlDeltaUsd).toLocaleString()})`,
          symbol,
          orderId: data.orderId,
          targetTab: 'EXECUTION_DESK',
        });
        if (firebaseUser) {
          void persistOrder(firebaseUser.uid, flattenOrder).catch(() => undefined);
        }
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : `Failed to flatten position ${symbol}.`);
    }
  };

  const handleResetPaperAccount = async (mode: 'SEEDED' | 'CLEAN') => {
    try {
      const res = await authorizedFetch('/api/paper/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Failed to reset paper account.');
        return;
      }
      setAuthNotice(null);
      if (data.portfolio) {
        applyPaperPortfolioPayload(data.portfolio);
        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'OMS_OPERATOR',
            action: 'RESET_PAPER_ACCOUNT',
            details: `Paper trading ledger reset (${mode} baseline)`,
            plane: 'P4_EXECUTION',
          });
        recordAudit(newAudit);
        notify({
          category: 'TRADE',
          severity: 'INFO',
          title: 'Paper Ledger Reset',
          message: `Account reset to ${mode} baseline.`,
          targetTab: 'EXECUTION_DESK',
        });
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Failed to reset paper account.');
    }
  };

  // Controlled Broker Integration handlers (Stage 6)
  const handleConfigureBroker = async (
    adapterId: BrokerAdapterId,
    patch: {
      routingTier?: BrokerRoutingTier;
      enabled?: boolean;
      maxOrderNotionalUsd?: number;
      mfaArmed?: boolean;
    }
  ): Promise<{ success: boolean; reason?: string }> => {
    try {
      const res = await authorizedFetch(`/api/brokers/${encodeURIComponent(adapterId)}/configure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Broker configuration rejected.');
        return { success: false, reason: data.reason || data.error || 'Configuration rejected' };
      }
      setAuthNotice(null);
      if (data.brokers) {
        applyBrokerOverviewPayload(data.brokers);
      }

      const newAudit: AuditRecord =
        data.auditRecord ||
        createNextAudit({
          actor: user ? operatorRole : 'OMS_OPERATOR',
          action: 'CONFIGURE_BROKER_ADAPTER',
          details: `${adapterId}: tier=${data.adapter.routingTier} · mfa=${data.adapter.mfaArmed ? 'ARMED' : 'LOCKED'} · cap=$${data.adapter.maxOrderNotionalUsd.toLocaleString()}`,
          plane: 'P4_EXECUTION',
        });
      setAuditLogs((prev) => [newAudit, ...prev]);
      if (firebaseUser) {
        void persistAuditLog(firebaseUser.uid, newAudit).catch(() => undefined);
      }
      return { success: true };
    } catch (err: unknown) {
      return {
        success: false,
        reason: err instanceof Error ? err.message : 'Broker configuration request failed',
      };
    }
  };

  const handleBrokerSessionAction = async (
    adapterId: BrokerAdapterId,
    action:
      | 'HEARTBEAT_PING'
      | 'DRAIN_TOKENS'
      | 'REFILL_TOKENS'
      | 'RECONNECT'
      | 'DISCONNECT'
      | 'SIMULATE_TIMEOUT_GUARD',
    symbol?: string
  ) => {
    try {
      const res = await authorizedFetch(`/api/brokers/${encodeURIComponent(adapterId)}/session-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, symbol }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, `Broker session action ${action} failed.`);
        return;
      }
      setAuthNotice(null);
      if (data.brokers) {
        applyBrokerOverviewPayload(data.brokers);
        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'BROKER_GATEWAY',
            action: `BROKER_${action}`,
            details: `${adapterId} -> ${action}${symbol ? ` (${symbol})` : ''}`,
            plane: 'P4_EXECUTION',
          });
        recordAudit(newAudit);

        if (action === 'SIMULATE_TIMEOUT_GUARD') {
          const haltedSyms = Array.isArray(data.adapter?.uncertainSymbols)
            ? data.adapter.uncertainSymbols.join(', ')
            : symbol || 'TARGET';
          const inc: SystemIncident = {
            id: `INC-${Date.now().toString().slice(-6)}`,
            plane: 'P4_EXECUTION',
            severity: 'CRITICAL',
            title: `Broker Timeout Guard Tripped (${adapterId})`,
            message: `ORDER_STATE_UNCERTAIN on ${haltedSyms}. Routing halted pending drop-copy reconciliation.`,
            timestamp: new Date().toLocaleTimeString(),
            resolved: false,
            acknowledged: false,
          };
          recordIncident(inc, 'INCIDENT', 'EXECUTION_DESK');
        }
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : `Broker action ${action} failed.`);
    }
  };

  const handleRunReconciliation = async () => {
    try {
      const res = await authorizedFetch('/api/brokers/reconcile', {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Broker reconciliation failed.');
        return;
      }
      setAuthNotice(null);
      applyBrokerOverviewPayload(data);
      const newAudit: AuditRecord =
        data.auditRecord ||
        createNextAudit({
          actor: user ? operatorRole : 'RECONCILIATION_DAEMON',
          action: 'BROKER_RECONCILIATION',
          details: `Cleared uncertain symbols and verified ${data.reconciliations?.length ?? 0} OMS vs custody items.`,
          plane: 'P4_EXECUTION',
        });
      recordAudit(newAudit);
      notify({
        category: 'TRADE',
        severity: 'SUCCESS',
        title: 'Broker Reconciliation Cleared',
        message: `Verified ${data.reconciliations?.length ?? 0} OMS vs custody items.`,
        targetTab: 'EXECUTION_DESK',
      });
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Broker reconciliation request failed.');
    }
  };

  // Production Validation & Chaos Certification handlers (Stage 7)
  const handleRefreshReadiness = async () => {
    try {
      const res = await authorizedFetch('/api/production/readiness');
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Failed to refresh production readiness.');
        return;
      }
      setAuthNotice(null);
      if (data.report) {
        setProductionReport(data.report);
        if (data.report.slo) setSloTelemetry(data.report.slo);
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Failed to refresh readiness report.');
    }
  };

  const handleRunProductionSuite = async () => {
    try {
      const res = await authorizedFetch('/api/production/run-suite', {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Failed to execute production validation suite.');
        return;
      }
      setAuthNotice(null);
      if (data.report) {
        setProductionReport(data.report);
        if (data.report.slo) setSloTelemetry(data.report.slo);

        const newAudit: AuditRecord =
          data.auditRecord ||
          createNextAudit({
            actor: user ? operatorRole : 'SRE_CERTIFIER',
            action: 'RUN_PRODUCTION_VALIDATION',
            details: `Verdict ${data.report.overallStatus} (${data.report.readinessScorePct}% · ${data.report.passedCount}/${data.report.checks.length} gates · ${data.report.chaosDrills.filter((d: { passed: boolean }) => d.passed).length}/4 chaos drills passed)`,
            plane: 'P2_CONTROL_PLANE',
          });
        recordAudit(newAudit);
        notify({
          category: 'APP',
          severity: data.report.overallStatus === 'CERTIFIED' ? 'SUCCESS' : 'WARNING',
          title: `Production Suite: ${data.report.overallStatus}`,
          message: `${data.report.passedCount}/${data.report.checks.length} gates verified (${data.report.readinessScorePct}% readiness).`,
          targetTab: 'SYSTEM_ADMIN',
        });
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Production validation suite failed.');
    }
  };

  const handleRefreshAgent = (role: AgentRole) => {
    setAgents((prev) =>
      prev.map((a) => {
        if (a.id === role) {
          return {
            ...a,
            confidence: Math.min(99, Math.max(80, Math.floor(Math.random() * 15 + 85))),
            timestamp: 'Just now',
          };
        }
        return a;
      })
    );
  };

  const handleUpdateStrategyStage = (id: string, stage: 'BACKTEST' | 'PAPER' | 'LIVE') => {
    if (stage === 'LIVE') {
      const blockedAudit = createNextAudit({
        actor: user ? operatorRole : 'QUANT_CHIEF',
        action: 'PROMOTION_BLOCKED_LIVE_LOCK',
        details: `Blocked promoting ${id} to LIVE: ATLAS_LIVE_TRADING_ENABLED=false (L0_SHADOW_PAPER lock)`,
        plane: 'P3_INTELLIGENCE',
      });
      setAuditLogs((prev) => [blockedAudit, ...prev]);
      return;
    }

    const existing = strategies.find((s) => s.id === id);
    const updatedTarget: Strategy | undefined = existing ? { ...existing, stage } : undefined;

    setStrategies((prev) =>
      prev.map((s) => (s.id === id ? { ...s, stage } : s))
    );

    const newAudit = createNextAudit({
      actor: user ? operatorRole : 'QUANT_CHIEF',
      action: 'PROMOTE_STRATEGY_LIFECYCLE',
      details: `Strategy ${id} promoted to ${stage} stage`,
      plane: 'P3_INTELLIGENCE',
    });
    setAuditLogs((prev) => [newAudit, ...prev]);

    if (firebaseUser) {
      if (updatedTarget) {
        void persistStrategyState(firebaseUser.uid, updatedTarget).catch((e) =>
          console.error('Persist strategy stage failed:', e)
        );
      }
      void persistAuditLog(firebaseUser.uid, newAudit).catch((e) =>
        console.error('Persist strategy audit failed:', e)
      );
    }
  };

  const handleToggleStrategyStatus = (id: string) => {
    const current = strategies.find((s) => s.id === id);
    if (!current) return;
    const nextStatus = current.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    const nextStrategy: Strategy = { ...current, status: nextStatus };

    setStrategies((prev) => prev.map((s) => (s.id === id ? nextStrategy : s)));

    if (firebaseUser) {
      void persistStrategyState(firebaseUser.uid, nextStrategy).catch((e) =>
        console.error('Persist strategy status failed:', e)
      );
    }
  };

  const handleCreateStrategyHypothesis = (strat: Strategy) => {
    setStrategies((prev) => [strat, ...prev]);
    const newAudit = createNextAudit({
      actor: user ? operatorRole : 'QUANT_RESEARCHER',
      action: 'CREATE_STRATEGY_HYPOTHESIS',
      details: `${strat.name} (${strat.type} on ${strat.targetAsset}) created in BACKTEST stage`,
      plane: 'P3_INTELLIGENCE',
    });
    setAuditLogs((prev) => [newAudit, ...prev]);

    if (firebaseUser) {
      void persistStrategyState(firebaseUser.uid, strat).catch((e) =>
        console.error('Persist new strategy failed:', e)
      );
      void persistAuditLog(firebaseUser.uid, newAudit).catch((e) =>
        console.error('Persist strategy creation audit failed:', e)
      );
    }
  };

  const handleAcknowledgeIncident = (id: string) => {
    setIncidents((prev) => prev.map((inc) => (inc.id === id ? { ...inc, acknowledged: true } : inc)));
    if (firebaseUser) {
      void updateIncidentStatus(firebaseUser.uid, id, { acknowledged: true }).catch((e) =>
        console.error('Persist incident acknowledge failed:', e)
      );
    }
  };

  const handleResolveIncident = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, resolved: true, acknowledged: true } : inc))
    );
    if (firebaseUser) {
      void updateIncidentStatus(firebaseUser.uid, id, { resolved: true, acknowledged: true }).catch((e) =>
        console.error('Persist incident resolve failed:', e)
      );
    }
  };

  const handleTriggerTestAlert = () => {
    const testInc: SystemIncident = {
      id: `INC-${Date.now().toString().slice(-6)}`,
      plane: 'P6_OBSERVABILITY',
      severity: 'WARNING',
      title: 'Simulated On-Call Paging Probe',
      message: 'Synthetic test heartbeat dispatched to primary SRE pager. Latency 0.42ms.',
      timestamp: new Date().toLocaleTimeString(),
      resolved: false,
      acknowledged: false,
    };
    recordIncident(testInc, 'INCIDENT', 'ALERT_CONSOLE');
  };

  const handleToggleFeatureFlag = (flag: keyof FeatureFlagsMap) => {
    const nextFlags: FeatureFlagsMap = {
      ...featureFlags,
      [flag]: !featureFlags[flag],
    };
    setFeatureFlags(nextFlags);

    const newAudit = createNextAudit({
      actor: user ? operatorRole : 'SYSTEM_ADMIN',
      action: 'TOGGLE_FEATURE_FLAG',
      details: `${flag} set to ${nextFlags[flag] ? 'ENABLED' : 'DISABLED'}`,
      plane: 'P2_CONTROL_PLANE',
    });
    recordAudit(newAudit);

    if (firebaseUser) {
      void persistFeatureFlags(firebaseUser.uid, nextFlags).catch((e) =>
        console.error('Persist feature flags failed:', e)
      );
    }
  };

  const handleSimulateCycle = () => {
    // Control Tower simulated probe only — never mutates client or live paper P&L
    setInvestigationSubject({
      kind: 'TOPOLOGY_NODE',
      id: 'P2_ORCH',
      label: 'Isolated Architecture Probe Triggered (Zero P&L Mutation)',
    });
    setInvestigationOpen(true);
  };

  // Market Infrastructure handlers (P5 Data Plane)
  const handleFeedAction = async (
    feedId: string,
    action: 'ENABLE' | 'DISABLE' | 'INJECT_STALE' | 'RECONNECT'
  ) => {
    try {
      const res = await authorizedFetch(`/api/market/feeds/${encodeURIComponent(feedId)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, `Feed action ${action} failed for ${feedId}.`);
        return;
      }
      setAuthNotice(null);
      if (Array.isArray(data.feeds)) setFeeds(data.feeds);
      if (data.stats) setStreamStats(data.stats);

      const newAudit = createNextAudit({
        actor: user ? operatorRole : 'DATA_OPS',
        action: `FEED_${action}`,
        details: `${feedId} connector transition -> ${action}`,
        plane: 'P5_DATA_PLANE',
      });
      recordAudit(newAudit);

      if (action === 'INJECT_STALE' || action === 'DISABLE') {
        const inc: SystemIncident = {
          id: `INC-${Date.now().toString().slice(-6)}`,
          plane: 'P5_DATA_PLANE',
          severity: action === 'INJECT_STALE' ? 'CRITICAL' : 'WARNING',
          title:
            action === 'INJECT_STALE'
              ? `Stale Feed Watchdog Tripped (${feedId})`
              : `Market Feed Disconnected (${feedId})`,
          message:
            action === 'INJECT_STALE'
              ? `Heartbeat latency exceeded ${500}ms threshold on ${feedId}. Secondary failover recommended.`
              : `Operator paused real-time ingestion connector for ${feedId}.`,
          timestamp: new Date().toLocaleTimeString(),
          resolved: false,
          acknowledged: false,
        };
        recordIncident(inc, 'INCIDENT', 'INSTRUMENT_MASTER');
      } else if (action === 'RECONNECT' || action === 'ENABLE') {
        notify({
          category: 'INCIDENT',
          severity: 'SUCCESS',
          title: `Feed Restored (${feedId})`,
          message: `Venue ingestion connector ${feedId} online.`,
          targetTab: 'INSTRUMENT_MASTER',
        });
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : `Feed action failed for ${feedId}.`);
    }
  };

  const handleIngestRawTick = async (payload: {
    feedId: string;
    venueSymbol: string;
    rawPrice: number;
    rawQuantity: number;
    currencyQuote: string;
    sequence?: number;
    latencyMs?: number;
  }) => {
    try {
      const res = await authorizedFetch('/api/market/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{
        success: boolean;
        quarantined?: boolean;
        reason?: string;
        error?: string;
        event?: DataQualityEvent;
        stages?: unknown;
        stats?: typeof streamStats;
      }>(res);
      if (res.status === 401 || res.status === 403 || (!res.ok && !data.quarantined)) {
        handleAuthGateResponse(res, data, 'Tick ingestion failed.');
        return {
          success: false,
          quarantined: false,
          reason: data.reason || data.error || `HTTP ${res.status}`,
        };
      }
      setAuthNotice(null);
      if (data.stats) setStreamStats(data.stats);
      if (data.quarantined && data.event) {
        const inc: SystemIncident = {
          id: `INC-${Date.now().toString().slice(-6)}`,
          plane: 'P5_DATA_PLANE',
          severity: data.event.severity,
          title: `S4 Data Quality Gate Quarantine (${data.event.ruleViolated})`,
          message: `${data.event.feedId} ${data.event.venueSymbol}: ${data.event.details}`,
          timestamp: new Date().toLocaleTimeString(),
          resolved: false,
          acknowledged: false,
        };
        recordIncident(inc, 'INCIDENT', 'INSTRUMENT_MASTER');
      }
      return data;
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Tick ingestion request failed.';
      setAuthNotice(reason);
      return { success: false, quarantined: false, reason };
    }
  };

  const handleUpdateQualityConfig = async (nextCollarBps: number) => {
    try {
      const res = await authorizedFetch('/api/market/quality-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collarBps: nextCollarBps }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        handleAuthGateResponse(res, data, 'Failed to update market quality config.');
        return;
      }
      setAuthNotice(null);
      if (typeof data.collarBps === 'number') {
        setCollarBps(data.collarBps);
      }
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Failed to update market quality config.');
    }
  };

  const handleRecordQuantAudit = (
    action: string,
    details: string,
    isDriftIncident: boolean = false
  ) => {
    const auditEntry = createNextAudit({
      actor: user ? `${operatorRole} (${user.email?.split('@')[0] || 'op'})` : 'Quant Operator',
      action,
      details,
      plane: 'P3_INTELLIGENCE',
    });
    recordAudit(auditEntry);

    if (isDriftIncident) {
      const inc: SystemIncident = {
        id: `INC-${Date.now().toString().slice(-6)}`,
        plane: 'P3_INTELLIGENCE',
        severity: 'WARNING',
        title: 'Feature Store PSI Drift Threshold Breached',
        message: details,
        timestamp: new Date().toLocaleTimeString(),
        resolved: false,
        acknowledged: false,
      };
      recordIncident(inc, 'INCIDENT', 'ALERT_CONSOLE');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedHash = tabToHash(activeTab);
    if (window.location.hash !== expectedHash) {
      window.history.pushState({ tab: activeTab }, '', expectedHash);
    }
    document.title = formatWorkspaceDocumentTitle(activeTab, selectedAsset.symbol);
  }, [activeTab, selectedAsset.symbol]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const parsed = parseTabFromHash(window.location.hash);
      if (parsed && parsed !== activeTab) {
        setActiveTab(parsed);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('atlas_sidebar_collapsed_v1', sidebarCollapsed ? '1' : '0');
    } catch {
      // Ignore storage restrictions
    }
  }, [sidebarCollapsed]);

  const gChordTimestampRef = useRef<number>(0);

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) {
        return;
      }

      const now = Date.now();
      if (now - gChordTimestampRef.current <= 900) {
        const chordTab = resolveChordTab(e.key);
        if (chordTab) {
          e.preventDefault();
          gChordTimestampRef.current = 0;
          setActiveTab(chordTab);
          return;
        }
      }

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setCommandPaletteOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.key === '[') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      if (e.key.toLowerCase() === 'g' && !e.shiftKey) {
        gChordTimestampRef.current = now;
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const handleSelectDashboard = (spec: DashboardSpec) => {
    if (spec.mappedDeskTab === 'COMMAND_CENTRE') {
      const k = spec.subViewKey;
      if (k === 'DASHBOARDS_100') {
        setActiveTab('SYSTEM_ADMIN');
        setDashboardSubViewTrigger({ tab: 'SYSTEM_ADMIN', key: 'CAPABILITY_REGISTRY', ts: Date.now() });
        return;
      }
      if (k === 'FINANCIAL_LEDGER') {
        setActiveTab('RISK_CAPITAL');
        setDashboardSubViewTrigger({ tab: 'RISK_CAPITAL', key: 'CAPITAL_TREASURY', ts: Date.now() });
        return;
      }
      if (k === 'CAPITAL_SURVIVAL_CEI' || k === 'RISK_AND_GATES') {
        setActiveTab('RISK_CAPITAL');
        setDashboardSubViewTrigger({ tab: 'RISK_CAPITAL', key: 'SURVIVAL_CEI_GATES', ts: Date.now() });
        return;
      }
      if (k === 'AI_SUPERVISOR') {
        setActiveTab('AI_INTELLIGENCE');
        setDashboardSubViewTrigger({ tab: 'AI_INTELLIGENCE', key: 'SUPERVISORY_AACI', ts: Date.now() });
        return;
      }
      if (k === 'EVENT_STREAM') {
        setActiveTab('AUDIT_GOVERNANCE');
        setDashboardSubViewTrigger({ tab: 'AUDIT_GOVERNANCE', key: 'EVENT_CHAIN', ts: Date.now() });
        return;
      }
      if (k === 'MATHEMATICAL_INTELLIGENCE') {
        setActiveTab('QUANTITATIVE_RESEARCH');
        setDashboardSubViewTrigger({ tab: 'QUANTITATIVE_RESEARCH', key: 'OVERVIEW', ts: Date.now() });
        return;
      }
      if (k === 'STRATEGY_INTELLIGENCE') {
        setActiveTab('STRATEGY_LAB');
        setDashboardSubViewTrigger(null);
        return;
      }
      if (k === 'MARKET_STRUCTURE_SOI') {
        setActiveTab('MARKET_OBSERVATORY');
        setDashboardSubViewTrigger(null);
        return;
      }
    }
    setActiveTab(spec.mappedDeskTab);
    if (spec.subViewKey) {
      setDashboardSubViewTrigger({
        tab: spec.mappedDeskTab,
        key: spec.subViewKey,
        ts: Date.now(),
      });
    } else {
      setDashboardSubViewTrigger(null);
    }
  };

  const openIncidentsCount = incidents.filter((inc) => !inc.resolved).length;

  const workspaceTelemetryMeta = useMemo(
    () =>
      deriveUnifiedTelemetryMeta({
        sourceLabel: `${selectedAsset.symbol} (${selectedAsset.externalVenue ?? 'STREAM'})`,
        feedSource: selectedAsset.feedSource ?? 'LIVE_PUBLIC_API',
        lastUpdatedIso: lastTelemetryUpdateIso,
        streamStatus,
        killSwitchActive,
        openDriftCount: brokerReconciliations.filter((r) => r.status === 'OPEN').length,
        dataHealthy: streamStats.dataQualityScore >= 95,
      }),
    [
      selectedAsset.symbol,
      selectedAsset.externalVenue,
      selectedAsset.feedSource,
      lastTelemetryUpdateIso,
      streamStatus,
      killSwitchActive,
      brokerReconciliations,
      streamStats.dataQualityScore,
    ]
  );

  const handleOpenInvestigation = (subject?: InvestigationRequest) => {
    setInvestigationSubject(subject ?? { kind: 'EVENT_TRACE', id: '' });
    setInvestigationOpen(true);
  };

  const openCopilotWithContext = (ctx: CopilotLaunchContext) => {
    setCopilotContext(ctx);
    setCopilotOpen(true);
  };

  const inspectNotificationWithCopilot = (notif: AtlasNotification) => {
    openCopilotWithContext({
      mode: notif.category === 'TRADE' ? 'PRE_TRADE_BRIEF' : 'INCIDENT_TRIAGE',
      symbol: notif.symbol || selectedAsset.symbol,
      incidentSummary: `[${notif.category}/${notif.severity}] ${notif.title}: ${notif.message}`,
      autoRun: true,
    });
  };

  const activeBreadcrumb = getScreenBreadcrumb(activeTab);

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col font-sans selection:bg-cyan-400/20 selection:text-cyan-950 dark:selection:text-cyan-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg atlas-btn-primary focus:text-xs focus:font-semibold"
      >
        Skip to main workspace
      </a>

      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        killSwitchActive={killSwitchActive}
        liveTradingEnabled={liveTradingEnabled}
        onOpenKillSwitch={() => setActiveTab('RISK_CAPITAL')}
        dailyPnL={dailyPnL}
        mobileNavOpen={mobileNavOpen}
        onToggleMobileNav={() => setMobileNavOpen((open) => !open)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenInvestigation={() => handleOpenInvestigation()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenCopilot={() =>
          openCopilotWithContext({
            mode: 'SYSTEM_BRIEF',
            symbol: selectedAsset.symbol,
            autoRun: true,
          })
        }
      />
      <IntelligenceCopilotDrawer
        open={copilotOpen}
        launchContext={copilotContext}
        defaultSymbol={selectedAsset.symbol}
        onClose={() => setCopilotOpen(false)}
        onNavigateTab={setActiveTab}
      />
      <NotificationCenterDrawer
        onNavigateTab={setActiveTab}
        onInspectWithCopilot={inspectNotificationWithCopilot}
      />
      <OfflineIndicator />
      <AuthModal onOpenVerificationCenter={() => setActiveTab('VERIFICATION_CENTER')} />
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onSelectDashboard={handleSelectDashboard}
        onOpenInvestigation={() => handleOpenInvestigation()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        assets={assets}
        onSelectAsset={setSelectedAsset}
      />
      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        onSelectTab={setActiveTab}
      />
      <SharedInvestigationDrawer
        open={investigationOpen}
        subject={investigationSubject}
        onClose={() => setInvestigationOpen(false)}
        onSelectSubject={(subj) => setInvestigationSubject(subj)}
        onNavigateTab={setActiveTab}
      />

      <div className="flex-1 flex min-w-0">
        <WorkspaceSidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          openIncidentsCount={openIncidentsCount}
          dailyPnL={dailyPnL}
          killSwitchActive={killSwitchActive}
          liveTradingEnabled={liveTradingEnabled}
          onOpenKillSwitch={() => setActiveTab('RISK_CAPITAL')}
          onToggleKillSwitch={handleToggleKillSwitch}
        />

        <div className="flex-1 min-w-0 flex flex-col atlas-hud-grid">
          <AutonomyLevelBanner
            autonomyLevel={autonomyLevel}
            liveTradingEnabled={liveTradingEnabled}
            pendingCopilotCount={l1CopilotPendingCount}
            dynamicProgress={dynamicRoadmapProgress}
            onOpenControlPlane={() => setActiveTab('SYSTEM_ADMIN')}
            onOpenCloudAutonomy={() => setActiveTab('CLOUD_AUTONOMY')}
            onOpenRoadmap={() => setActiveTab('CODEBASE_DDD')}
          />

          {authReady && !isAuthenticated && (
            <div className="border-b border-slate-300/70 dark:border-slate-700/60 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md px-5 sm:px-7 lg:px-10 py-2.5">
              <div className="max-w-[1480px] mx-auto flex items-center justify-between flex-wrap gap-3 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Database className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span>
                    Read-Only Telemetry · Sign in to access Cash Treasury (Add Cash / Cash Out) and Private Ledger.
                  </span>
                  {authError && <span className="text-rose-600 dark:text-rose-400 font-mono">({authError})</span>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openAuthModal('SIGN_IN')}
                    disabled={signingIn}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg atlas-glass-subnode text-blue-800 dark:text-blue-200 font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span>Sign In / Register</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {authNotice && (
            <div className="border-b border-rose-500/25 bg-rose-950/35 backdrop-blur-md px-5 sm:px-7 lg:px-10 py-2.5">
              <div className="max-w-[1480px] mx-auto flex items-center justify-between gap-3 text-xs font-mono text-rose-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>{authNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthNotice(null)}
                  className="text-rose-300 hover:text-white p-1"
                  aria-label="Dismiss security notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 w-full max-w-[1480px] mx-auto px-5 sm:px-7 lg:px-10 py-6 sm:py-8 space-y-6 focus:outline-none"
          >
            <WorkspaceScreenFrame
              activeTab={activeTab}
              onTabChange={setActiveTab}
              selectedAsset={selectedAsset}
              onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              onOpenInvestigation={() => handleOpenInvestigation()}
              onOpenDashboardDirectory={() => {
                setActiveTab('SYSTEM_ADMIN');
                setDashboardSubViewTrigger({
                  tab: 'SYSTEM_ADMIN',
                  key: 'CAPABILITY_REGISTRY',
                  ts: Date.now(),
                });
              }}
              streamStatus={streamStatus}
              telemetryMeta={workspaceTelemetryMeta}
            />
            <WorkspaceErrorBoundary
              resetKey={activeTab}
              workspaceLabel={activeBreadcrumb.screenLabel}
              onReturnCommandCentre={() => setActiveTab('COMMAND_CENTRE')}
            >
              <Suspense fallback={<WorkspaceLoadingState label={activeBreadcrumb.screenLabel} />}>
        {activeTab === 'COMMAND_CENTRE' && (
          <MasterCommandCentre
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            streamStatus={streamStatus}
            killSwitchActive={killSwitchActive}
            onToggleKillSwitch={handleToggleKillSwitch}
            dailyPnL={dailyPnL}
            incidents={incidents}
            onAcknowledgeIncident={handleAcknowledgeIncident}
            onResolveIncident={handleResolveIncident}
            onDiagnoseIncident={(inc) =>
              openCopilotWithContext({
                mode: 'INCIDENT_TRIAGE',
                symbol: selectedAsset.symbol,
                incidentSummary: `[${inc.id} · ${inc.severity} · ${inc.plane}] ${inc.title}: ${inc.message}`,
                autoRun: true,
              })
            }
            paperPositions={paperPositions}
            workingOrders={workingOrders}
            portfolioSnapshot={portfolioSnapshot}
            riskLimits={riskLimits}
            onOrderSubmitted={handleOrderSubmitted}
            onClosePosition={handleClosePosition}
            onCancelWorkingOrder={handleCancelWorkingOrder}
            onTriggerSimulatedCycle={handleSimulateCycle}
            onOpenCopilot={(sym) =>
              openCopilotWithContext({
                mode: 'SYSTEM_BRIEF',
                symbol: sym,
                autoRun: true,
              })
            }
            onOpenInvestigation={handleOpenInvestigation}
            onNavigateTab={(tab, subViewKey) => {
              setActiveTab(tab);
              setDashboardSubViewTrigger(
                subViewKey ? { tab, key: subViewKey, ts: Date.now() } : null
              );
            }}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'COMMAND_CENTRE' ? dashboardSubViewTrigger : null
            }
            candles={candles}
            candleSourceMeta={candleSourceMeta}
            hourlyPnLSeries={hourlyPnLSeries}
            streamStats={streamStats}
            brokerReconciliations={brokerReconciliations}
            auditLogs={auditLogs}
            dynamicRoadmapProgress={dynamicRoadmapProgress}
          />
        )}

        {activeTab === 'TOPOLOGY' && (
          <TopologyView
            onNavigateTab={setActiveTab}
            killSwitchActive={killSwitchActive}
            onTriggerSimulatedCycle={handleSimulateCycle}
            onOpenInvestigation={handleOpenInvestigation}
          />
        )}

        {activeTab === 'SAGA_SEQUENCE' && (
          <SagaSequenceSimulator
            onTriggerKillSwitch={() =>
              handleToggleKillSwitch('TRIGGER', 'Emergency trip from sequence simulator')
            }
          />
        )}

        {activeTab === 'INSTRUMENT_MASTER' && (
          <InstrumentMasterStudio
            feeds={feeds}
            qualityEvents={qualityEvents}
            recentTicks={recentTicks}
            streamStats={streamStats}
            totalTicksNormalized={totalTicksNormalized}
            totalTicksQuarantined={totalTicksQuarantined}
            collarBps={collarBps}
            onFeedAction={handleFeedAction}
            onIngestRawTick={handleIngestRawTick}
            onUpdateQualityConfig={handleUpdateQualityConfig}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'INSTRUMENT_MASTER' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'CODEBASE_DDD' && (
          <CodebaseArchitectureView
            onNavigateTab={setActiveTab}
            liveRoadmapProgress={dynamicRoadmapProgress}
            onOpenInvestigation={handleOpenInvestigation}
          />
        )}

        {activeTab === 'SHARED_COLLAB' && (
          <SharedCollaborationWorkspace
            currentTab={activeTab}
            selectedInstrument={selectedAsset.symbol}
            selectedTimeframe={timeframe}
            onNavigateTab={setActiveTab}
            onSyncNavigationContext={(instrument, nextTimeframe, targetTab) => {
              const matched = assets.find((a) => a.symbol === instrument);
              if (matched) setSelectedAsset(matched);
              if (nextTimeframe === '1M' || nextTimeframe === '5M' || nextTimeframe === '15M' || nextTimeframe === '1H' || nextTimeframe === '1D') {
                setTimeframe(nextTimeframe);
              }
              if (targetTab) setActiveTab(targetTab);
            }}
            onOpenInvestigation={handleOpenInvestigation}
          />
        )}

        {activeTab === 'AUDIT_GOVERNANCE' && (
          <SharedAuditWorkspace
            onNavigateTab={setActiveTab}
            onOpenInvestigation={handleOpenInvestigation}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'AUDIT_GOVERNANCE' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'MARKET_OBSERVATORY' && (
          <MarketObservatory
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            candles={candles}
            orderBook={orderBook}
            recentTrades={recentTrades}
            recentTicks={recentTicks}
            onQuickOrder={(asset) => {
              setSelectedAsset(asset);
              setActiveTab('EXECUTION_DESK');
            }}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            streamStatus={streamStatus}
            ingestionRateMsgSec={streamStats.ingestionRateMsgSec}
            dataQualityScore={streamStats.dataQualityScore}
            activeFeedsCount={streamStats.connectedVenues}
            totalFeedsCount={streamStats.totalVenues}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'MARKET_OBSERVATORY' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'MARKET_HEATMAP' && (
          <MarketHeatmap
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            streamStatus={streamStatus}
            onOpenObservatory={(asset) => {
              setSelectedAsset(asset);
              setActiveTab('MARKET_OBSERVATORY');
            }}
            onOpenExecution={(asset) => {
              setSelectedAsset(asset);
              setActiveTab('EXECUTION_DESK');
            }}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'MARKET_HEATMAP' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'ARATE_ENGINE' && (
          <ArateEngineView
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            killSwitchActive={killSwitchActive}
            onOrderSubmitted={handleOrderSubmitted}
            onNavigateToExecution={() => setActiveTab('EXECUTION_DESK')}
            onOpenInvestigation={handleOpenInvestigation}
            candles={candles}
            orderBook={orderBook}
            recentTrades={recentTrades}
            streamStatus={streamStatus}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'ARATE_ENGINE' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'AI_INTELLIGENCE' && (
          <AIIntelligenceCentre
            agents={agents}
            onRefreshAgent={handleRefreshAgent}
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            onRecordQuantAudit={handleRecordQuantAudit}
            strategies={strategies}
            onNavigateToExecution={() => setActiveTab('EXECUTION_DESK')}
            candles={candles}
            orderBook={orderBook}
            recentTrades={recentTrades}
            recentTicks={recentTicks}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'AI_INTELLIGENCE' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'STRATEGY_LAB' && (
          <StrategyLaboratory
            strategies={strategies}
            assets={assets}
            onUpdateStrategyStage={handleUpdateStrategyStage}
            onToggleStrategyStatus={handleToggleStrategyStatus}
            onCreateStrategyHypothesis={handleCreateStrategyHypothesis}
            onRecordResearchAudit={(action, details) =>
              handleRecordQuantAudit(action, details, false)
            }
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'STRATEGY_LAB' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'QUANTITATIVE_RESEARCH' && (
          <QuantitativeResearchLab
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            subSectionTrigger={
              dashboardSubViewTrigger?.tab === 'QUANTITATIVE_RESEARCH'
                ? dashboardSubViewTrigger
                : null
            }
          />
        )}

        {activeTab === 'PNL_FORENSICS' && (
          <PnLForensicsEngine
            fills={paperFills}
            orders={workingOrders}
            positions={paperPositions}
            portfolioSnapshot={portfolioSnapshot}
            riskLimits={riskLimits}
            qualityEvents={qualityEvents}
            assets={assets}
            hourlyPnLSeries={hourlyPnLSeries}
            focusedCode={
              dashboardSubViewTrigger?.tab === 'PNL_FORENSICS'
                ? dashboardSubViewTrigger.key ?? null
                : null
            }
            onNavigateToRisk={() => setActiveTab('RISK_CAPITAL')}
          />
        )}

        {activeTab === 'RISK_CAPITAL' && (
          <RiskDesk
            killSwitchActive={killSwitchActive}
            onToggleKillSwitch={handleToggleKillSwitch}
            dailyPnL={dailyPnL}
            hourlyPnLSeries={hourlyPnLSeries}
            assets={assets}
            positions={paperPositions}
            portfolioSnapshot={portfolioSnapshot}
            riskLimits={riskLimits}
            paperFills={paperFills}
            onUpdateRiskLimits={handleUpdateRiskLimits}
            onNavigateToExecution={() => setActiveTab('EXECUTION_DESK')}
            onNavigateToForensics={() => setActiveTab('PNL_FORENSICS')}
            selectedSymbol={selectedAsset.symbol}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'RISK_CAPITAL' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'EXECUTION_DESK' && (
          <ExecutionDesk
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            orders={orders}
            positions={paperPositions}
            workingOrders={workingOrders}
            fills={paperFills}
            portfolioSnapshot={portfolioSnapshot}
            riskLimits={riskLimits}
            onOrderSubmitted={handleOrderSubmitted}
            onCancelWorkingOrder={handleCancelWorkingOrder}
            onClosePosition={handleClosePosition}
            onResetPaperAccount={handleResetPaperAccount}
            onNavigateToRisk={() => setActiveTab('RISK_CAPITAL')}
            killSwitchActive={killSwitchActive}
            brokerAdapters={brokerAdapters}
            brokerReconciliations={brokerReconciliations}
            brokerDispatches={brokerDispatches}
            onConfigureBroker={handleConfigureBroker}
            onBrokerSessionAction={handleBrokerSessionAction}
            onRunReconciliation={handleRunReconciliation}
            onNavigateToIntelligence={() => setActiveTab('AI_INTELLIGENCE')}
            onNavigateToBrokers={() => setActiveTab('BROKER_DASHBOARD')}
            autonomyLevel={autonomyLevel}
            onOpenCloudAutonomy={() => setActiveTab('CLOUD_AUTONOMY')}
            onOpenCopilotBrief={(sym) =>
              openCopilotWithContext({
                mode: 'PRE_TRADE_BRIEF',
                symbol: sym,
                autoRun: true,
              })
            }
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'EXECUTION_DESK' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'BROKER_DASHBOARD' && (
          <BrokerConnectionDashboard
            onNavigateToExecution={() => setActiveTab('EXECUTION_DESK')}
            onNavigateToVerification={() => setActiveTab('VERIFICATION_CENTER')}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'BROKER_DASHBOARD' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'VERIFICATION_CENTER' && (
          <VerificationCenter onNavigateToBrokers={() => setActiveTab('BROKER_DASHBOARD')} />
        )}

        {activeTab === 'SMS_MONITOR' && <SmsMonitoringDashboard />}

        {activeTab === 'URA_LEDGER' && <UraTaxLedgerView />}

        {activeTab === 'CLOUD_AUTONOMY' && <CloudAutonomyConsole />}

        {activeTab === 'SYSTEM_ADMIN' && (
          <SystemAdmin
            auditLogs={auditLogs}
            auditChainValid={auditChainValid}
            auditVerifiedCount={auditVerifiedCount}
            featureFlags={featureFlags}
            onToggleFeatureFlag={handleToggleFeatureFlag}
            productionReport={productionReport}
            sloTelemetry={sloTelemetry}
            onRunProductionSuite={handleRunProductionSuite}
            onRefreshReadiness={handleRefreshReadiness}
            assets={assets}
            selectedAsset={selectedAsset}
            onSelectDashboard={handleSelectDashboard}
            subViewTrigger={
              dashboardSubViewTrigger?.tab === 'SYSTEM_ADMIN' ? dashboardSubViewTrigger : null
            }
          />
        )}

        {activeTab === 'ALERT_CONSOLE' && (
          <AlertConsole
            incidents={incidents}
            onAcknowledgeIncident={handleAcknowledgeIncident}
            onResolveIncident={handleResolveIncident}
            onTriggerTestAlert={handleTriggerTestAlert}
            onDiagnoseIncident={(inc) =>
              openCopilotWithContext({
                mode: 'INCIDENT_TRIAGE',
                symbol: selectedAsset.symbol,
                incidentSummary: `[${inc.id} · ${inc.severity} · ${inc.plane}] ${inc.title}: ${inc.message}`,
                autoRun: true,
              })
            }
            sloTelemetry={sloTelemetry}
          />
        )}
              </Suspense>
            </WorkspaceErrorBoundary>
          </main>

          <footer className="border-t border-slate-300/70 dark:border-slate-700/60 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md py-3.5 px-4 sm:px-6 lg:px-8 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-slate-800 dark:text-slate-200 font-semibold">ATLAS Institutional Workspace</span>
              <span aria-hidden="true">·</span>
              <span>L0 Shadow / Paper · Live Locked (L2 Max)</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">ATLAS_LIVE_TRADING_ENABLED=false</span>
            </div>

            <div className="flex items-center gap-3 font-mono flex-wrap">
              <span className="text-emerald-700 dark:text-emerald-400 font-sans font-medium">
                Human Intervention: Cash Transactions &amp; Approvals Only
              </span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
              <span className="text-cyan-700 dark:text-blue-300/90">
                {user ? `Operator · ${roleLabel}` : 'Read-Only Guest'}
              </span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <NotificationProvider>
            <AtlasWorkspace />
          </NotificationProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
