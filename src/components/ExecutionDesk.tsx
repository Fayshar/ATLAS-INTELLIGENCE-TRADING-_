import React, { useState, useEffect, useCallback } from 'react';
import { MarketAsset, Order } from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { persistL1CopilotProposal } from '../lib/atlasPersistence';
import { formatSignedUsd, formatUsd } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../domain/paperTradingEngine';
import {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  BrokerRoutingTier,
  ReconciliationItem,
  resolveAdapterIdForSymbol,
} from '../domain/brokerIntegration';
import { computeFrictionCalibration } from '../domain/executionStructureFramework';
import type { L1CopilotProposal } from '../domain/cloudAutonomyEngine';
import type { AutonomyLevel } from '../domain/masGovernance';
import {
  ShieldCheck,
  Send,
  Layers,
  RotateCcw,
  X,
  ArrowRight,
  Lock,
  Unlock,
  RefreshCw,
  AlertTriangle,
  Radio,
  Zap,
  Clock,
  Database,
  GitBranch,
  Bot,
  Search,
} from 'lucide-react';

type ApprovedBrokerId =
  | 'ALPACA'
  | 'DERIV'
  | 'BINANCE'
  | 'OANDA'
  | 'BYBIT'
  | 'OKX'
  | 'METAAPI_MT5'
  | 'IBKR';

type ExecutionRouteSelection = 'PAPER_SIM' | 'AUTO_BEST' | ApprovedBrokerId;

const ALL_APPROVED_BROKER_IDS: readonly ApprovedBrokerId[] = [
  'ALPACA',
  'DERIV',
  'BINANCE',
  'OANDA',
  'BYBIT',
  'OKX',
  'METAAPI_MT5',
  'IBKR',
] as const;

interface ExecutionDeskProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  orders: Order[];
  positions: PaperPosition[];
  workingOrders: Order[];
  fills: PaperFillRecord[];
  portfolioSnapshot: PortfolioRiskSnapshot;
  riskLimits: PaperRiskLimits;
  onOrderSubmitted: (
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
  onCancelWorkingOrder: (orderId: string) => Promise<void>;
  onClosePosition: (symbol: string) => Promise<void>;
  onResetPaperAccount: (mode: 'SEEDED' | 'CLEAN') => Promise<void>;
  onNavigateToRisk: () => void;
  killSwitchActive: boolean;
  brokerAdapters: BrokerAdapterSession[];
  brokerReconciliations: ReconciliationItem[];
  brokerDispatches: BrokerDispatchReceipt[];
  onConfigureBroker: (
    adapterId: BrokerAdapterId,
    patch: {
      routingTier?: BrokerRoutingTier;
      enabled?: boolean;
      maxOrderNotionalUsd?: number;
      mfaArmed?: boolean;
    }
  ) => Promise<{ success: boolean; reason?: string }>;
  onBrokerSessionAction: (
    adapterId: BrokerAdapterId,
    action:
      | 'HEARTBEAT_PING'
      | 'DRAIN_TOKENS'
      | 'REFILL_TOKENS'
      | 'RECONNECT'
      | 'DISCONNECT'
      | 'SIMULATE_TIMEOUT_GUARD',
    symbol?: string
  ) => Promise<void>;
  onRunReconciliation: () => Promise<void>;
  onNavigateToIntelligence?: () => void;
  onNavigateToBrokers?: () => void;
  autonomyLevel?: AutonomyLevel;
  onOpenCloudAutonomy?: () => void;
  onOpenCopilotBrief?: (symbol: string) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export const ExecutionDesk: React.FC<ExecutionDeskProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  orders,
  positions,
  workingOrders,
  fills,
  portfolioSnapshot,
  riskLimits,
  onOrderSubmitted,
  onCancelWorkingOrder,
  onClosePosition,
  onResetPaperAccount,
  onNavigateToRisk,
  killSwitchActive,
  brokerAdapters,
  brokerReconciliations,
  brokerDispatches,
  onConfigureBroker,
  onBrokerSessionAction,
  onRunReconciliation,
  onNavigateToIntelligence,
  onNavigateToBrokers,
  autonomyLevel = 'L0_SHADOW_PAPER',
  onOpenCloudAutonomy,
  onOpenCopilotBrief,
  subViewTrigger = null,
}) => {
  const { sessionVersion, firebaseUser, isAuthenticated } = useAuth();
  const [executionMode, setExecutionMode] = useState<'MANUAL' | 'ASSISTED' | 'AUTO'>('ASSISTED');
  const [pendingCopilotProposals, setPendingCopilotProposals] = useState<L1CopilotProposal[]>([]);
  const [copilotBusyId, setCopilotBusyId] = useState<string | null>(null);
  const [copilotNotice, setCopilotNotice] = useState<string | null>(null);
  const [expandedCopilotId, setExpandedCopilotId] = useState<string | null>(null);
  const [copilotOverrideDrafts, setCopilotOverrideDrafts] = useState<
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
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG'>('LIMIT');
  const [quantity, setQuantity] = useState<string>('1.5');
  const [price, setPrice] = useState<string>(selectedAsset.price.toString());
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionFeedback, setSubmissionFeedback] = useState<{
    type: 'SUCCESS' | 'WORKING' | 'ERROR';
    message: string;
  } | null>(null);
  const [activeLedgerTab, setActiveLedgerTab] = useState<'POSITIONS' | 'WORKING' | 'FILLS'>(
    'POSITIONS'
  );
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [brokerSearch, setBrokerSearch] = useState<string>('');
  const [activeBrokerTab, setActiveBrokerTab] = useState<'ADAPTERS' | 'RECONCILIATION' | 'DISPATCHES'>(
    'ADAPTERS'
  );

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'WORKING_ORDERS' || key === 'ORDER_FSM') {
      setActiveLedgerTab('WORKING');
    } else if (key === 'FILL_LEDGER') {
      setActiveLedgerTab('FILLS');
    } else if (key === 'POSITIONS') {
      setActiveLedgerTab('POSITIONS');
    } else if (key === 'LATENCY') {
      setActiveBrokerTab('ADAPTERS');
    }
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        const anchorId = key === 'LATENCY' ? 'execution-broker-plane' : 'execution-ledger-plane';
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [subViewTrigger]);
  const [brokerFeedback, setBrokerFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);
  const [isReconciling, setIsReconciling] = useState<boolean>(false);
  const [busyAdapterId, setBusyAdapterId] = useState<string | null>(null);
  const [busySymbol, setBusySymbol] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [doctrineCheck, setDoctrineCheck] = useState<{
    dossierId: string;
    recommendation: 'ACTIONABLE' | 'CAUTION_REDUCED' | 'ABSTAIN_NO_ACTION';
    coveragePct: number;
    expectedNetEdgeBps: number;
    contradictionsCount: number;
    abstentionReasons: string[];
    reproducibilityHash: string;
  } | null>(null);
  const [fundamentalOverview, setFundamentalOverview] = useState<{
    symbol: string;
    fundamentalSection: {
      sectionId: string;
      completenessStatus:
        | 'COMPLETE'
        | 'PARTIALLY_COMPLETE'
        | 'INSUFFICIENT_EVIDENCE'
        | 'STALE_EVIDENCE'
        | 'CONFLICTING_EVIDENCE'
        | 'UNAVAILABLE';
      independentOriginCount: number;
      observationIds: string[];
      activeEventRiskIds: string[];
      syntheticOrCuratedCount: number;
      generatedAtIso: string;
    } | null;
    eventEvaluation: {
      phase: 'CLEAR' | 'PRE_EVENT' | 'ACTIVE_WINDOW' | 'POST_EVENT';
      clusterEscalated: boolean;
      reasons: string[];
    } | null;
    eventWindows: Array<{
      eventId: string;
      title: string;
      category: string;
      importance: 'HIGH' | 'MEDIUM' | 'LOW';
      preEventStartIso: string;
      activeStartIso: string;
      activeEndIso: string;
      postEventEndIso: string;
      status: string;
    }>;
    observations: Array<{
      observationId: string;
      provider: string;
      upstreamOriginId: string;
      epistemicStatus: string;
      status: 'ACTIVE' | 'SUPERSEDED' | 'QUARANTINED';
      supersededBy?: string;
      normalizedValue: number | string;
      normalizedUnit: string;
      publishedAtIso: string;
      recordedAtIso: string;
      rawDigest: string;
    }>;
  } | null>(null);
  const [fundamentalDrawerOpen, setFundamentalDrawerOpen] = useState<boolean>(false);
  const [countdownNowMs, setCountdownNowMs] = useState<number>(() => Date.now());
  const [ugandaProviders, setUgandaProviders] = useState<
    Array<{
      providerId: string;
      providerName: string;
      licensingCategory?: string;
      regulatoryNote?: string;
      minDepositUsd: number;
      fundingRails: string[];
      assetClasses: string[];
      accountTierSupported: string;
      environmentMode: string;
      configuredViaServerEnv: boolean;
      requiredEnvVars: string[];
      connectionState: string;
      supportsDirectApiExecution: boolean;
      maskedAccountHint: string | null;
      lastProbedAtIso: string | null;
      lastLatencyMs: number | null;
      statusDetail: string;
      setupSteps: string[];
    }>
  >([]);
  const [approvedBrokers, setApprovedBrokers] = useState<
    Array<{
      providerId: ApprovedBrokerId;
      displayName: string;
      enabled: boolean;
      enabledSource: string;
      configured: boolean;
      environmentMode: 'PAPER_SANDBOX' | 'LIVE';
      endpointHost: string;
      requiredEnvVars: string[];
      missingEnvVars: string[];
      maskedCredentialHint: string | null;
      assetCategories: string[];
      licensingTier?: string;
      regulatorySummary?: string;
      minDepositUsd?: number;
      fundingRails?: string[];
      connectionStatus: string;
      verifiedForRouting: boolean;
      lastValidatedAtIso: string | null;
      lastLatencyMs: number | null;
      statusDetail: string;
    }>
  >([]);
  const [selectedProviderRoute, setSelectedProviderRoute] =
    useState<ExecutionRouteSelection>('AUTO_BEST');
  const [validatingConnections, setValidatingConnections] = useState<boolean>(false);
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [cancelingExtOrderId, setCancelingExtOrderId] = useState<string | null>(null);
  const [brokerAccountSnapshot, setBrokerAccountSnapshot] = useState<{
    providerId: ApprovedBrokerId;
    environmentMode: 'PAPER_SANDBOX' | 'LIVE';
    accountHint: string | null;
    currency: string;
    cashBalance: number;
    equity: number;
    buyingPower: number;
    status: string;
    openPositions: Array<{
      symbol: string;
      side: 'LONG' | 'SHORT';
      quantity: number;
      avgEntryPrice: number;
      marketValueUsd: number;
      unrealizedPnlUsd: number;
    }>;
    openOrders: Array<{
      externalOrderId: string;
      clientOrderId: string | null;
      symbol: string;
      side: 'BUY' | 'SELL';
      orderType: string;
      quantity: number;
      filledQuantity: number;
      limitPrice: number | null;
      status: string;
      createdAtIso: string | null;
    }>;
    fetchedAtIso: string;
    latencyMs: number;
  } | null>(null);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [ugandaProbeFeedback, setUgandaProbeFeedback] = useState<string | null>(null);

  // Sync default limit price and clear prior feedback when selected instrument changes
  useEffect(() => {
    setPrice(selectedAsset.price.toString());
    setSubmissionFeedback(null);
  }, [selectedAsset.symbol]);

  // Pre-trade Total Market Intelligence Doctrine dossier check
  useEffect(() => {
    let cancelled = false;
    const fetchDoctrineCheck = async () => {
      try {
        const res = await authorizedFetch(
          `/api/intelligence/dossier?symbol=${encodeURIComponent(selectedAsset.symbol)}&horizon=INTRADAY&side=${side}`
        );
        if (!res.ok) {
          if (!cancelled && (res.status === 401 || res.status === 403)) {
            setDoctrineCheck(null);
          }
          return;
        }
        const data = await safeParseJson(res);
        if (!cancelled && data.success && data.dossier) {
          setDoctrineCheck({
            dossierId: data.dossier.dossierId,
            recommendation: data.dossier.recommendation,
            coveragePct: data.dossier.coveragePct,
            expectedNetEdgeBps: data.dossier.expectedNetEdgeBps,
            contradictionsCount: data.dossier.contradictions?.length ?? 0,
            abstentionReasons: data.dossier.abstentionReasons ?? [],
            reproducibilityHash: data.dossier.provenance?.reproducibilityHash ?? '',
          });
        }
      } catch {
        // Ignore transient network errors
      }
    };
    void fetchDoctrineCheck();
    const timer = setInterval(() => {
      void fetchDoctrineCheck();
    }, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedAsset.symbol, side, sessionVersion]);

  useEffect(() => {
    let cancelled = false;
    const fetchFundamentalOverview = async () => {
      try {
        const res = await authorizedFetch(
          `/api/fundamental/overview?symbol=${encodeURIComponent(selectedAsset.symbol)}`
        );
        if (!res.ok) {
          if (!cancelled && (res.status === 401 || res.status === 403)) {
            setFundamentalOverview(null);
          }
          return;
        }
        const data = await safeParseJson(res);
        if (!cancelled && data.success) {
          setFundamentalOverview({
            symbol: data.symbol ?? selectedAsset.symbol,
            fundamentalSection: data.fundamentalSection ?? null,
            eventEvaluation: data.eventEvaluation ?? null,
            eventWindows: Array.isArray(data.eventWindows) ? data.eventWindows : [],
            observations: Array.isArray(data.observations) ? data.observations : [],
          });
        }
      } catch {
        // Ignore transient network errors
      }
    };
    void fetchFundamentalOverview();
    const fetchTimer = setInterval(() => {
      void fetchFundamentalOverview();
    }, 8000);
    const tickTimer = setInterval(() => {
      setCountdownNowMs(Date.now());
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(fetchTimer);
      clearInterval(tickTimer);
    };
  }, [selectedAsset.symbol, sessionVersion]);

  useEffect(() => {
    let cancelled = false;
    const loadCopilotQueue = async () => {
      if (!isAuthenticated) {
        setPendingCopilotProposals([]);
        return;
      }
      try {
        const res = await authorizedFetch('/api/cloud/autonomy/copilot-proposals');
        if (!res.ok) return;
        const data = await safeParseJson<{ proposals?: L1CopilotProposal[] }>(res);
        if (!cancelled && Array.isArray(data?.proposals)) {
          setPendingCopilotProposals(
            data.proposals.filter((p) => p.status === 'PENDING_OPERATOR_SIGNOFF')
          );
        }
      } catch {
        // Ignore transient offline error
      }
    };
    void loadCopilotQueue();

    const handleWsCopilot = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        l1CopilotSummary?: { proposals?: L1CopilotProposal[] };
      }>).detail;
      if (detail?.l1CopilotSummary?.proposals) {
        setPendingCopilotProposals(
          detail.l1CopilotSummary.proposals.filter(
            (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
          )
        );
      }
    };
    window.addEventListener('atlas:l1-copilot-update', handleWsCopilot);
    return () => {
      cancelled = true;
      window.removeEventListener('atlas:l1-copilot-update', handleWsCopilot);
    };
  }, [sessionVersion, isAuthenticated]);

  const loadBrokerConnectivityState = useCallback(async () => {
    if (!isAuthenticated) {
      setApprovedBrokers([]);
      setBrokerAccountSnapshot(null);
      setUgandaProviders([]);
      return;
    }
    try {
      const [statusRes, ugRes] = await Promise.all([
        authorizedFetch('/api/brokers/status?autoConnect=true'),
        authorizedFetch('/api/brokers/personal-uganda'),
      ]);

      if (statusRes.status === 401 || statusRes.status === 403) {
        setApprovedBrokers([]);
        setBrokerAccountSnapshot(null);
      } else if (statusRes.ok) {
        const appData = await safeParseJson(statusRes);
        const list = Array.isArray(appData.allProviders)
          ? appData.allProviders
          : Array.isArray(appData.providers)
          ? appData.providers
          : null;
        if (appData.success && list) {
          setApprovedBrokers(list);
        }
      }

      if (ugRes.status === 401 || ugRes.status === 403) {
        setUgandaProviders([]);
      } else if (ugRes.ok) {
        const ugData = await safeParseJson(ugRes);
        if (ugData.success && Array.isArray(ugData.providers)) {
          setUgandaProviders(ugData.providers);
        }
      }
    } catch {
      // Ignore unauthenticated or transient errors
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadBrokerConnectivityState();
  }, [loadBrokerConnectivityState, sessionVersion]);

  const handleSyncBrokerAccount = async (providerId: ApprovedBrokerId) => {
    setSyncingAccountId(providerId);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/approved-config/${encodeURIComponent(providerId)}/account`
      );
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.account) {
        setUgandaProbeFeedback(
          data.reason || data.error || `Unable to sync ${providerId} account.`
        );
        return;
      }
      setBrokerAccountSnapshot(data.account);
      setUgandaProbeFeedback(
        `${providerId} (${data.account.environmentMode}) synced: Equity ${Number(
          data.account.equity
        ).toLocaleString()} ${data.account.currency} · ${data.account.openPositions.length} open positions · ${data.account.openOrders.length} open orders.`
      );
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'Account sync failed');
    } finally {
      setSyncingAccountId(null);
    }
  };

  const handleCancelExternalOrder = async (
    providerId: ApprovedBrokerId,
    externalOrderId: string,
    symbol: string
  ) => {
    setCancelingExtOrderId(externalOrderId);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/approved-config/${encodeURIComponent(
          providerId
        )}/orders/${encodeURIComponent(externalOrderId)}/cancel`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol }),
        }
      );
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setUgandaProbeFeedback(
          data.reason || data.error || `Failed to cancel ${externalOrderId}.`
        );
        return;
      }
      setUgandaProbeFeedback(data.result?.reason || `Canceled external order ${externalOrderId}.`);
      await handleSyncBrokerAccount(providerId);
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'External order cancel failed');
    } finally {
      setCancelingExtOrderId(null);
    }
  };

  const handleAutoConnectAllBrokers = async () => {
    setValidatingConnections(true);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch('/api/brokers/auto-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probePublic: true, forceFresh: true }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setUgandaProbeFeedback(
          data.reason || data.error || 'Sign in as Trader/Owner to auto-connect brokers.'
        );
        return;
      }
      await loadBrokerConnectivityState();
      const ac = data.autoConnect;
      setUgandaProbeFeedback(
        ac
          ? `Auto-connected ${ac.verifiedCount}/${ac.configuredCount} configured brokers · ${ac.publicReachableCount} public venues live · ${ac.errorCount} error(s).`
          : 'Auto-connect completed across Uganda-eligible brokers.'
      );
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'Auto-connect failed');
    } finally {
      setValidatingConnections(false);
    }
  };

  const handleValidateConnections = async (providerId?: string) => {
    setValidatingConnections(true);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch('/api/brokers/validate-connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          providerId ? { providerId, forceFresh: true } : { forceFresh: true }
        ),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setUgandaProbeFeedback(
          data.reason || data.error || 'Sign in as Trader/Owner to validate broker connections.'
        );
        return;
      }
      if (Array.isArray(data.providers)) {
        setApprovedBrokers(data.providers);
      }
      await loadBrokerConnectivityState();
      setUgandaProbeFeedback(
        data.allowed
          ? data.code === 'NO_EXTERNAL_PROVIDERS_ENABLED'
            ? 'Pre-route check passed: Paper Engine mode active (no external approved providers enabled).'
            : `All enabled broker connections verified (${data.results?.length ?? 0} checked). Execution routing ready.`
          : data.blockingReason || 'One or more enabled broker providers failed connection validation.'
      );
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'Connection validation failed');
    } finally {
      setValidatingConnections(false);
    }
  };

  const handleToggleApprovedProvider = async (
    providerId: ApprovedBrokerId,
    nextEnabled: boolean
  ) => {
    setTogglingProviderId(providerId);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/approved-config/${encodeURIComponent(providerId)}/toggle`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: nextEnabled }),
        }
      );
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setUgandaProbeFeedback(
          data.reason || data.error || 'Sign in as Trader/Owner to toggle approved providers.'
        );
        return;
      }
      if (Array.isArray(data.providers)) {
        setApprovedBrokers(data.providers);
      }
      setUgandaProbeFeedback(
        `${providerId} pre-route check ${nextEnabled ? 'ENABLED — connection validation required before routing orders' : 'DISABLED'}.`
      );
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'Toggle request failed');
    } finally {
      setTogglingProviderId(null);
    }
  };

  const handleProbeUgandaProvider = async (providerId: string) => {
    setProbingProviderId(providerId);
    setUgandaProbeFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/personal-uganda/${encodeURIComponent(providerId)}/probe`,
        { method: 'POST' }
      );
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setUgandaProbeFeedback(
          data.reason || data.error || 'Sign in as Trader/Owner to probe broker endpoints.'
        );
        return;
      }
      if (Array.isArray(data.providers)) {
        setUgandaProviders(data.providers);
      }
      await loadBrokerConnectivityState();
      if (data.provider) {
        setUgandaProbeFeedback(
          `${data.provider.providerId}: ${data.provider.connectionState} — ${data.provider.statusDetail}`
        );
      }
    } catch (err) {
      setUgandaProbeFeedback(err instanceof Error ? err.message : 'Probe request failed');
    } finally {
      setProbingProviderId(null);
    }
  };

  const parsedQty = parseFloat(quantity) || 0;
  const parsedPrice = orderType === 'MARKET' ? selectedAsset.price : parseFloat(price) || selectedAsset.price;
  const notional = parsedQty * parsedPrice;
  const estFeeBps = orderType === 'LIMIT' ? 2.0 : orderType === 'MARKET' ? 4.0 : 3.2;
  const feeEstimate = notional * (estFeeBps / 10000);

  const existingPos = positions.find((p) => p.symbol === selectedAsset.symbol);
  const existingQty = existingPos?.quantity ?? 0;
  const signedQty = side === 'BUY' ? parsedQty : -parsedQty;
  const projectedPosNotional = Math.abs((existingQty + signedQty) * selectedAsset.price);
  const projectedConcPct =
    portfolioSnapshot.equityUsd > 0
      ? (projectedPosNotional / portfolioSnapshot.equityUsd) * 100
      : 0;
  const projectedGross = Math.max(
    0,
    portfolioSnapshot.grossNotionalUsd - Math.abs(existingQty * selectedAsset.price) + projectedPosNotional
  );
  const projectedLeverage =
    portfolioSnapshot.equityUsd > 0 ? projectedGross / portfolioSnapshot.equityUsd : 0;

  const ticketOk = notional > 0 && notional <= riskLimits.singleTicketLimitUsd;
  const leverageOk = projectedLeverage <= riskLimits.maxGrossLeverage;
  const concOk =
    projectedPosNotional <= Math.abs(existingQty * selectedAsset.price) ||
    projectedConcPct <= riskLimits.maxConcentrationPct;

  const targetAdapterId = resolveAdapterIdForSymbol(selectedAsset.symbol);
  const targetAdapter = brokerAdapters.find((a) => a.adapterId === targetAdapterId);
  const adapterConnected = Boolean(targetAdapter?.enabled && targetAdapter.sessionStatus !== 'DISCONNECTED');
  const adapterSymbolUncertain = Boolean(
    Array.isArray(targetAdapter?.uncertainSymbols) &&
      targetAdapter.uncertainSymbols.includes(selectedAsset.symbol)
  );
  const adapterTokensOk = Boolean(targetAdapter && targetAdapter.rateLimitTokens >= 1 && targetAdapter.sessionStatus !== 'THROTTLED');
  const adapterCapOk = Boolean(targetAdapter && notional <= targetAdapter.maxOrderNotionalUsd);
  const adapterMfaOk = Boolean(
    targetAdapter &&
      (targetAdapter.routingTier !== 'GUARDED_LIVE_GATED' || targetAdapter.mfaArmed)
  );
  const brokerGateOk =
    adapterConnected &&
    !adapterSymbolUncertain &&
    adapterTokensOk &&
    adapterCapOk &&
    adapterMfaOk;

  const enabledApprovedBrokers = approvedBrokers.filter((p) => p.enabled);
  const unverifiedEnabledBrokers = enabledApprovedBrokers.filter((p) => !p.verifiedForRouting);
  const isSpecificExternalRoute =
    selectedProviderRoute !== 'PAPER_SIM' && selectedProviderRoute !== 'AUTO_BEST';
  const selectedExternalBroker = isSpecificExternalRoute
    ? approvedBrokers.find((p) => p.providerId === selectedProviderRoute)
    : undefined;
  const externalProviderBlocked =
    unverifiedEnabledBrokers.length > 0 ||
    Boolean(
      isSpecificExternalRoute &&
        (!selectedExternalBroker || !selectedExternalBroker.verifiedForRouting)
    );

  const doctrineAutoBlocked =
    executionMode === 'AUTO' && doctrineCheck?.recommendation === 'ABSTAIN_NO_ACTION';

  const safetyGatePassed =
    ticketOk &&
    leverageOk &&
    concOk &&
    brokerGateOk &&
    !externalProviderBlocked &&
    !doctrineAutoBlocked &&
    !killSwitchActive &&
    !portfolioSnapshot.dailyLossBreached;

  const halfSpread = (selectedAsset.spreadBps / 10000 / 2) * selectedAsset.price;
  const willRestAsWorking =
    orderType === 'LIMIT' &&
    ((side === 'BUY' && parsedPrice < selectedAsset.price + halfSpread) ||
      (side === 'SELL' && parsedPrice > selectedAsset.price - halfSpread));

  const ticketRefPrice =
    orderType === 'MARKET'
      ? selectedAsset.price
      : Number.isFinite(parsedPrice) && parsedPrice > 0
      ? parsedPrice
      : selectedAsset.price;
  const ticketFriction = computeFrictionCalibration({
    entryPrice: ticketRefPrice,
    stopLossPrice: side === 'BUY' ? ticketRefPrice * 0.99 : ticketRefPrice * 1.01,
    takeProfitPrice: side === 'BUY' ? ticketRefPrice * 1.02 : ticketRefPrice * 0.98,
    side,
    quantityUnits: Math.max(0.0001, Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1),
    spreadPrice: halfSpread * 2,
    commissionRoundTripUsd: Math.max(0, notional * 0.00035 * 2),
    estimatedWinRate: 0.45,
  });

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (killSwitchActive) {
      setSubmissionFeedback({
        type: 'ERROR',
        message: 'REJECTED: Circuit Breaker / Kill Switch is currently ACTIVE.',
      });
      return;
    }

    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setSubmissionFeedback({
        type: 'ERROR',
        message: 'REJECTED: Order quantity must be greater than zero.',
      });
      return;
    }

    if (orderType !== 'MARKET' && (!Number.isFinite(parsedPrice) || parsedPrice <= 0)) {
      setSubmissionFeedback({
        type: 'ERROR',
        message: 'REJECTED: Limit price must be greater than zero.',
      });
      return;
    }

    setIsSubmitting(true);
    setSubmissionFeedback(null);
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `idem-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;

    try {
      const res = await authorizedFetch('/api/paper/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          side,
          type: orderType,
          quantity: parsedQty,
          price: parsedPrice,
          executionMode,
          brokerProviderId: selectedProviderRoute,
          idempotencyKey,
        }),
      });

      const data = await safeParseJson(res);
      if (data.success && (data.status === 'FILLED' || data.status === 'PARTIALLY_FILLED') && data.fillDetails) {
        const orderRecord: Order =
          data.workingOrder ?? {
            id: data.orderId,
            symbol: selectedAsset.symbol,
            side,
            type: orderType,
            quantity: parsedQty,
            filledQuantity: data.fillDetails.filledQuantity ?? parsedQty,
            remainingQuantity: data.fillDetails.remainingQuantity ?? 0,
            price: parsedPrice,
            executedPrice: data.fillDetails.executedPrice,
            notional: data.fillDetails.notional,
            status: data.status,
            executionMode,
            venue: data.fillDetails.venue,
            timestamp: new Date().toLocaleTimeString(),
            feeBps: data.fillDetails.feeBps,
          };
        onOrderSubmitted(
          orderRecord,
          idempotencyKey,
          data.portfolio,
          data.fillDetails.realizedPnlDeltaUsd
        );
        const extSuffix = data.externalOrderId
          ? ` · Broker Order ${data.externalOrderId}`
          : '';
        if (data.status === 'PARTIALLY_FILLED') {
          setActiveLedgerTab('WORKING');
          setSubmissionFeedback({
            type: 'WORKING',
            message: `Partial Fill ${data.orderId} (${orderType}): Executed ${data.fillDetails.filledQuantity}/${parsedQty} ${selectedAsset.symbol} @ $${data.fillDetails.executedPrice.toLocaleString()} across ${data.fillDetails.l2LevelsConsumed ?? 1} L2 level(s); ${data.fillDetails.remainingQuantity} resting on working queue${extSuffix}.`,
          });
        } else {
          setSubmissionFeedback({
            type: 'SUCCESS',
            message: `Filled ${data.orderId}: ${side} ${parsedQty} ${selectedAsset.symbol} @ $${data.fillDetails.executedPrice.toLocaleString()} on ${data.fillDetails.venue} (${data.fillDetails.l2LevelsConsumed ?? 1} L2 lvl · Fee $${data.fillDetails.feeUsd.toFixed(2)})${extSuffix}`,
          });
        }
      } else if (data.success && data.status === 'NEW' && data.workingOrder) {
        onOrderSubmitted(data.workingOrder, idempotencyKey, data.portfolio, 0);
        setActiveLedgerTab('WORKING');
        setSubmissionFeedback({
          type: 'WORKING',
          message: `Resting Working Order ${data.orderId}: ${side} ${parsedQty} ${selectedAsset.symbol} Limit @ $${parsedPrice.toLocaleString()} (Auto-fills when live tick crosses).`,
        });
      } else {
        setSubmissionFeedback({
          type: 'ERROR',
          message:
            data.reason || data.error || `Order rejected (HTTP ${res.status}).`,
        });
      }
    } catch (err: unknown) {
      setSubmissionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Server communication failed',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const applyLimitOffset = (pctOffset: number) => {
    setOrderType('LIMIT');
    const nextPx = selectedAsset.price * (1 + pctOffset);
    setPrice(nextPx.toFixed(selectedAsset.decimals));
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-4 p-4 atlas-glass-panel-glow rounded-xl">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <Layers className="w-5 h-5 text-blue-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-100">
              Paper Trading & Execution Desk (P4 OMS)
            </h2>
            <span className="text-[11px] font-mono font-medium text-blue-300/90">
              · PAPER / SANDBOX ONLY · LIVE ORDERS DISABLED
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Pre-Trade Risk Guardian, simulated L2 spread matching, resting limit book, and mark-to-market paper ledger.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="atlas-segmented-group rounded-lg">
            {(['MANUAL', 'ASSISTED', 'AUTO'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setExecutionMode(mode)}
                className={`px-3 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  executionMode === mode
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-400/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onNavigateToRisk}
            className="px-3 py-1.5 text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Risk Guardrails</span>
            <ArrowRight className="w-3.5 h-3.5 text-blue-400" />
          </button>
        </div>
      </div>

      {/* Paper Account KPI Strip (Single Elevation Ribbon) */}
      <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 font-mono">
        <div className="p-3.5">
          <span className="text-[11px] text-slate-400 block">Paper Equity</span>
          <span className="text-base font-bold text-slate-100 tabular-nums mt-0.5 block">
            {formatUsd(portfolioSnapshot.equityUsd, 2)}
          </span>
        </div>
        <div className="p-3.5">
          <span className="text-[11px] text-slate-400 block">Daily Net P&amp;L</span>
          <span
            className={`text-base font-bold tabular-nums mt-0.5 block ${
              portfolioSnapshot.dailyPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {formatSignedUsd(portfolioSnapshot.dailyPnlUsd, 2)}
          </span>
        </div>
        <div className="p-3.5">
          <span className="text-[11px] text-slate-400 block">Unrealized / Realized</span>
          <span className="text-xs font-bold tabular-nums text-slate-200 mt-1 block">
            <span
              className={
                portfolioSnapshot.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }
            >
              {formatSignedUsd(Math.round(portfolioSnapshot.unrealizedPnlUsd), 0)}
            </span>
            {' / '}
            <span className="text-blue-300">
              {formatSignedUsd(Math.round(portfolioSnapshot.realizedPnlUsd), 0)}
            </span>
          </span>
        </div>
        <div className="p-3.5">
          <span className="text-[11px] text-slate-400 block">Gross Exposure &amp; Lev</span>
          <span className="text-sm font-bold text-slate-100 tabular-nums mt-0.5 block">
            ${(portfolioSnapshot.grossNotionalUsd / 1_000_000).toFixed(2)}M ·{' '}
            <span className="text-blue-300">{portfolioSnapshot.grossLeverage.toFixed(2)}x</span>
          </span>
        </div>
        <div className="p-3.5 flex items-center justify-between gap-2 col-span-2 md:col-span-1">
          <div>
            <span className="text-[11px] text-slate-400 block">Free Margin</span>
            <span className="text-sm font-bold text-slate-100 tabular-nums mt-0.5 block">
              ${(portfolioSnapshot.freeMarginUsd / 1_000_000).toFixed(2)}M
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onResetPaperAccount('SEEDED')}
            title="Reset Paper Book to Seeded Baseline"
            className="px-2.5 py-1.5 text-[11px] atlas-glass-subnode rounded-lg text-slate-300 hover:text-blue-200 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Fundamental Provenance & Event-Risk Banner (PR-11) */}
      {(() => {
        const faSec = fundamentalOverview?.fundamentalSection;
        const evEval = fundamentalOverview?.eventEvaluation;
        const obsList = fundamentalOverview?.observations ?? [];
        const uniqueOrigins = Array.from(
          new Set(obsList.filter((o) => o.status === 'ACTIVE').map((o) => o.upstreamOriginId))
        );
        const activeWindowsList = (fundamentalOverview?.eventWindows ?? []).filter((w) => {
          const preMs = Date.parse(w.preEventStartIso);
          const postMs = Date.parse(w.postEventEndIso);
          return Number.isFinite(preMs) && Number.isFinite(postMs) && postMs >= countdownNowMs - 60_000;
        });
        const nextWindow = [...activeWindowsList].sort(
          (a, b) => Date.parse(a.activeStartIso) - Date.parse(b.activeStartIso)
        )[0];

        let countdownText = 'No Scheduled Window';
        if (nextWindow) {
          const activeStartMs = Date.parse(nextWindow.activeStartIso);
          const activeEndMs = Date.parse(nextWindow.activeEndIso);
          const postEndMs = Date.parse(nextWindow.postEventEndIso);
          const targetMs =
            countdownNowMs < activeStartMs
              ? activeStartMs
              : countdownNowMs <= activeEndMs
              ? activeEndMs
              : postEndMs;
          const diffSec = Math.max(0, Math.floor((targetMs - countdownNowMs) / 1000));
          const mins = Math.floor(diffSec / 60);
          const secs = diffSec % 60;
          const label =
            countdownNowMs < activeStartMs
              ? 'Starts in'
              : countdownNowMs <= activeEndMs
              ? 'Ends in'
              : 'Post cools';
          countdownText = `${nextWindow.title} · ${label} ${mins}m ${secs.toString().padStart(2, '0')}s`;
        }

        const phase = evEval?.phase ?? 'CLEAR';
        const phaseStyle =
          phase === 'ACTIVE_WINDOW'
            ? 'atlas-glass-panel border-rose-500/45 bg-rose-950/30 text-rose-200'
            : phase === 'PRE_EVENT' || phase === 'POST_EVENT'
            ? 'atlas-glass-panel border-blue-500/40 bg-blue-950/25 text-blue-200'
            : 'atlas-glass-panel text-slate-200';

        const completeness = faSec?.completenessStatus ?? 'UNAVAILABLE';
        const completenessColor =
          completeness === 'COMPLETE'
            ? 'text-emerald-300'
            : completeness === 'PARTIALLY_COMPLETE'
            ? 'text-blue-300'
            : completeness === 'CONFLICTING_EVIDENCE' || completeness === 'STALE_EVIDENCE'
            ? 'text-blue-300'
            : 'text-slate-400';

        return (
          <div className={`p-3.5 rounded-xl font-mono text-xs flex items-center justify-between flex-wrap gap-3 ${phaseStyle}`}>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5">
                <Database className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="font-bold text-slate-100">
                  Fundamental Gate ({selectedAsset.symbol})
                </span>
              </div>
              <span className={`text-[11px] font-bold ${completenessColor}`}>
                · {completeness}
              </span>
              <span className="text-[11px] text-slate-300 tabular-nums">
                · Origins:{' '}
                <strong className="text-blue-300">
                  {faSec?.independentOriginCount ?? uniqueOrigins.length}
                </strong>
                {uniqueOrigins.length > 0 ? ` (${uniqueOrigins.slice(0, 3).join(', ')})` : ''}
              </span>
              <span className="flex items-center gap-1 text-[11px] tabular-nums">
                <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>
                  Phase: <strong>{phase}</strong>
                  {evEval?.clusterEscalated ? ' [CLUSTER]' : ''} · {countdownText}
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setFundamentalDrawerOpen((prev) => !prev)}
              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg atlas-glass-subnode text-blue-300 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>
                {fundamentalDrawerOpen
                  ? 'Hide Vintages & Revisions'
                  : `Vintages & Revisions (${obsList.length})`}
              </span>
            </button>
          </div>
        );
      })()}

      {fundamentalDrawerOpen && (
        <div className="p-4 atlas-glass-panel-glow rounded-xl space-y-3 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <div>
              <h4 className="text-sm font-bold text-slate-100 font-sans">
                Fundamental Vintage & Revision History — {selectedAsset.symbol}
              </h4>
              <p className="text-[11px] text-slate-400 font-sans mt-0.5">
                Append-only observation vintages, independent upstreamOriginId lineage, epistemic tiers, and supersession chains.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFundamentalDrawerOpen(false)}
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg atlas-glass-subnode transition-colors"
              aria-label="Close fundamental revision drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {(fundamentalOverview?.observations ?? []).length === 0 ? (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-400 text-[11px]">
              No fundamental observation vintages recorded yet for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] divide-y divide-slate-200 dark:divide-slate-700/50 rounded-lg">
              {(fundamentalOverview?.observations ?? []).map((obs) => (
                <div
                  key={obs.observationId}
                  className="p-2.5 flex items-center justify-between gap-3 flex-wrap text-[11px]"
                >
                  <div className="space-y-0.5 min-w-[220px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-bold ${
                          obs.status === 'ACTIVE'
                            ? 'text-emerald-300'
                            : obs.status === 'SUPERSEDED'
                            ? 'text-slate-400'
                            : 'text-rose-300'
                        }`}
                      >
                        {obs.status}
                      </span>
                      <span className="text-blue-300 font-semibold">{obs.provider}</span>
                      <span className="text-slate-400">· Origin: {obs.upstreamOriginId}</span>
                      <span className="text-blue-300">· {obs.epistemicStatus}</span>
                    </div>
                    <div className="text-slate-300">
                      Value: <strong>{String(obs.normalizedValue)}</strong> {obs.normalizedUnit}
                      {obs.supersededBy ? (
                        <span className="text-slate-400 ml-2">
                          → Superseded by {obs.supersededBy}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right text-[10px] text-slate-400 tabular-nums">
                    <div>Pub: {obs.publishedAtIso}</div>
                    <div className="truncate max-w-[240px]">Digest: {obs.rawDigest}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* L1 Assisted Co-Pilot Desk Integration */}
      {(autonomyLevel !== 'L0_SHADOW_PAPER' || pendingCopilotProposals.length > 0) && (
        <div className="p-4 atlas-glass-panel border-blue-500/25 rounded-xl space-y-3 font-mono text-xs">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Zap className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="font-bold text-slate-100 font-sans text-sm">
                L1 Assisted Co-Pilot Sign-Off Queue
              </span>
              <span className="text-[11px] text-blue-300 tabular-nums">
                · {pendingCopilotProposals.length} Pending · ATR &ge; 1.2x · Friction c/R &le; 10%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={copilotBusyId !== null}
                onClick={async () => {
                  setCopilotBusyId('SCAN');
                  setCopilotNotice(null);
                  try {
                    const res = await authorizedFetch('/api/cloud/autonomy/copilot-proposals/scan', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ targetSymbol: selectedAsset.symbol }),
                    });
                    const data = await safeParseJson<{
                      reason?: string;
                      stagedProposals?: L1CopilotProposal[];
                      summary?: { proposals?: L1CopilotProposal[] };
                    }>(res);
                    if (data?.summary?.proposals) {
                      setPendingCopilotProposals(
                        data.summary.proposals.filter(
                          (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
                        )
                      );
                    }
                    if (firebaseUser?.uid && data?.stagedProposals?.length) {
                      void Promise.allSettled(
                        data.stagedProposals
                          .slice(0, 6)
                          .map((p) => persistL1CopilotProposal(firebaseUser.uid, p))
                      );
                    }
                    setCopilotNotice(data?.reason ?? 'Scanned L1 setup for selected symbol.');
                  } finally {
                    setCopilotBusyId(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg atlas-btn-primary text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {copilotBusyId === 'SCAN' ? 'Scanning...' : `Scan ${selectedAsset.symbol}`}
              </button>
              {onOpenCloudAutonomy && (
                <button
                  type="button"
                  onClick={onOpenCloudAutonomy}
                  className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-slate-300 hover:text-blue-200 text-[11px] whitespace-nowrap shrink-0 transition-colors"
                >
                  Open Co-Pilot Console
                </button>
              )}
            </div>
          </div>

          {copilotNotice && (
            <div className="text-[11px] text-blue-300">{copilotNotice}</div>
          )}

          {pendingCopilotProposals.length === 0 ? (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] text-slate-400">
              No pending L1 Co-Pilot proposals awaiting sign-off. Click Scan {selectedAsset.symbol} or wait for autonomous signal staging.
            </div>
          ) : (
            <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] divide-y divide-slate-200 dark:divide-slate-700/50 rounded-lg">
              {pendingCopilotProposals.slice(0, 4).map((prop) => {
                const isExpanded = expandedCopilotId === prop.proposalId;
                const draft = copilotOverrideDrafts[prop.proposalId] ?? {
                  entryType: prop.entryType,
                  quantity: String(prop.quantity),
                  limitPrice: String(prop.proposedEntryPrice),
                  stopPrice: String(prop.stopPrice),
                  takeProfitPrice: String(prop.takeProfitPrice),
                  note: '',
                };
                const updateDraft = (patch: Partial<typeof draft>) => {
                  setCopilotOverrideDrafts((prev) => ({
                    ...prev,
                    [prop.proposalId]: { ...draft, ...patch },
                  }));
                };

                const decideProposal = async (action: 'APPROVE' | 'REJECT') => {
                  setCopilotBusyId(prop.proposalId);
                  setCopilotNotice(null);
                  try {
                    const payload: Record<string, unknown> = { action };
                    if (draft.note.trim()) {
                      payload.note = draft.note.trim();
                    }
                    if (action === 'APPROVE') {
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
                      if (
                        Number.isFinite(parsedStop) &&
                        parsedStop > 0 &&
                        parsedStop !== prop.stopPrice
                      ) {
                        payload.stopPrice = parsedStop;
                      }
                      if (
                        Number.isFinite(parsedTp) &&
                        parsedTp > 0 &&
                        parsedTp !== prop.takeProfitPrice
                      ) {
                        payload.takeProfitPrice = parsedTp;
                      }
                    }

                    const res = await authorizedFetch(
                      `/api/cloud/autonomy/copilot-proposals/${encodeURIComponent(prop.proposalId)}/decide`,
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
                      orderId?: string;
                      executionStatus?: string;
                      proposal?: L1CopilotProposal;
                      summary?: { proposals?: L1CopilotProposal[] };
                    }>(res);
                    if (data?.summary?.proposals) {
                      setPendingCopilotProposals(
                        data.summary.proposals.filter(
                          (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
                        )
                      );
                    }
                    if (firebaseUser?.uid && data?.proposal) {
                      void persistL1CopilotProposal(firebaseUser.uid, data.proposal).catch(() => {});
                    }
                    if (action === 'APPROVE' && res.ok && data?.success && data.proposal) {
                      setExpandedCopilotId(null);
                      const portfolioRes = await authorizedFetch('/api/paper/portfolio');
                      const portfolioData = portfolioRes.ok
                        ? await safeParseJson<{
                            positions?: PaperPosition[];
                            workingOrders?: Order[];
                            fills?: PaperFillRecord[];
                            snapshot?: PortfolioRiskSnapshot;
                            limits?: PaperRiskLimits;
                          }>(portfolioRes)
                        : null;
                      const decProp = data.proposal;
                      const execStatus =
                        data.executionStatus === 'FILLED' ||
                        data.executionStatus === 'PARTIALLY_FILLED'
                          ? data.executionStatus
                          : 'NEW';
                      const matchingWorking = portfolioData?.workingOrders?.find(
                        (w) => w.id === (data.orderId ?? decProp.orderId ?? decProp.proposalId)
                      );
                      const execOrder: Order = matchingWorking ?? {
                        id: data.orderId ?? decProp.orderId ?? decProp.proposalId,
                        symbol: decProp.symbol,
                        side: decProp.side,
                        type: decProp.entryType,
                        quantity: decProp.quantity,
                        filledQuantity: execStatus === 'FILLED' ? decProp.quantity : 0,
                        remainingQuantity: execStatus === 'FILLED' ? 0 : decProp.quantity,
                        price: decProp.proposedEntryPrice,
                        executedPrice: execStatus === 'FILLED' ? decProp.proposedEntryPrice : undefined,
                        notional: decProp.notionalUsd,
                        status: execStatus,
                        executionMode: 'ASSISTED',
                        venue: 'PAPER_SIM',
                        timestamp: new Date().toLocaleTimeString(),
                        feeBps: decProp.entryType === 'MARKET' ? 4 : 2,
                      };
                      const portfolioPayload =
                        portfolioData?.positions &&
                        portfolioData.workingOrders &&
                        portfolioData.fills &&
                        portfolioData.snapshot &&
                        portfolioData.limits
                          ? {
                              positions: portfolioData.positions,
                              workingOrders: portfolioData.workingOrders,
                              fills: portfolioData.fills,
                              snapshot: portfolioData.snapshot,
                              limits: portfolioData.limits,
                            }
                          : undefined;
                      onOrderSubmitted(execOrder, decProp.proposalId, portfolioPayload, 0);
                    }
                    setCopilotNotice(
                      data?.message ??
                        data?.reason ??
                        (action === 'APPROVE' ? 'Proposal signed off.' : 'Proposal rejected.')
                    );
                  } finally {
                    setCopilotBusyId(null);
                  }
                };

                return (
                  <div key={prop.proposalId} className="p-3 space-y-2.5">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0 tabular-nums">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-blue-300 font-bold">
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
                          <span className="text-slate-500">({prop.proposalId})</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Entry {prop.proposedEntryPrice} ({prop.entryType}) · Stop {prop.stopPrice} ({prop.stopDistanceAtrMultiple}x ATR) · TP {prop.takeProfitPrice} · c/R {(prop.frictionCostRatio * 100).toFixed(1)}% · R={prop.expectedGainR.toFixed(2)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCopilotId(isExpanded ? null : prop.proposalId)
                          }
                          className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 text-[11px] whitespace-nowrap transition-colors"
                        >
                          {isExpanded ? 'Hide Overrides' : 'Edit & Review'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const matchAsset = assets.find((a) => a.symbol === prop.symbol);
                            if (matchAsset) onSelectAsset(matchAsset);
                            setSide(prop.side);
                            setOrderType(prop.entryType);
                            setQuantity(String(prop.quantity));
                            setPrice(String(prop.proposedEntryPrice));
                            setExecutionMode('ASSISTED');
                            setCopilotNotice(
                              `Loaded ${prop.proposalId} (${prop.side} ${prop.quantity} ${prop.symbol}) into Paper Order Entry Ticket.`
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 text-[11px] whitespace-nowrap transition-colors"
                        >
                          Load Ticket
                        </button>
                        <button
                          type="button"
                          disabled={copilotBusyId !== null}
                          onClick={() => void decideProposal('APPROVE')}
                          className="px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                        >
                          Approve &amp; Execute
                        </button>
                        <button
                          type="button"
                          disabled={copilotBusyId !== null}
                          onClick={() => void decideProposal('REJECT')}
                          className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2 text-[11px]">
                        <div>
                          <label className="text-slate-400 block mb-1">Order Type</label>
                          <select
                            value={draft.entryType}
                            onChange={(e) =>
                              updateDraft({
                                entryType: e.target.value === 'MARKET' ? 'MARKET' : 'LIMIT',
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100"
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
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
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
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums disabled:opacity-50"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400 block mb-1">Stop (&ge; 1.2x ATR)</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={draft.stopPrice}
                            onChange={(e) => updateDraft({ stopPrice: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-slate-400 block mb-1">Take Profit</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={draft.takeProfitPrice}
                            onChange={(e) => updateDraft({ takeProfitPrice: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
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
                            className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Grid: Order Entry Ticket + Tabbed Paper Portfolio / OMS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (5 cols): Order Entry Ticket */}
        <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 gap-2">
            <h3 className="text-sm font-bold text-slate-100">Paper Order Entry Ticket</h3>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                Mark: ${selectedAsset.price.toLocaleString(undefined, { minimumFractionDigits: selectedAsset.decimals, maximumFractionDigits: selectedAsset.decimals })}
              </span>
              {onOpenCopilotBrief && (
                <button
                  type="button"
                  onClick={() => onOpenCopilotBrief(selectedAsset.symbol)}
                  className="px-2.5 py-1 text-[11px] font-mono rounded-lg atlas-glass-subnode border-blue-500/30 text-blue-200 hover:text-blue-100 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Bot className="w-3 h-3 text-blue-300 shrink-0" />
                  <span>AI Brief</span>
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmitOrder} className="space-y-4 text-xs font-mono">
            {/* Asset Selector */}
            <div>
              <label className="text-slate-400 block mb-1">Target Instrument</label>
              <select
                value={selectedAsset.symbol}
                onChange={(e) => {
                  const found = assets.find((a) => a.symbol === e.target.value);
                  if (found) {
                    onSelectAsset(found);
                  }
                }}
                className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100"
              >
                {assets.map((a) => (
                  <option key={a.symbol} value={a.symbol}>
                    {a.symbol} — {a.name} (${a.price.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>

            {/* Execution Route Selector (Auto-Route vs Paper Engine vs Specific Broker) */}
            <div>
              <label className="text-slate-400 block mb-1">Approved Execution Route</label>
              <select
                value={selectedProviderRoute}
                onChange={(e) =>
                  setSelectedProviderRoute(e.target.value as ExecutionRouteSelection)
                }
                className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100"
              >
                <option value="AUTO_BEST">
                  AUTO_BEST — Auto-Select Connected Uganda-Eligible Broker (or Paper Fallback)
                </option>
                <option value="PAPER_SIM">
                  PAPER_SIM — ATLAS Internal Paper Matching Engine
                </option>
                {ALL_APPROVED_BROKER_IDS.map((pid) => {
                  const cfg = approvedBrokers.find((b) => b.providerId === pid);
                  const statusLabel = cfg
                    ? cfg.verifiedForRouting
                      ? `VERIFIED (${cfg.environmentMode})`
                      : cfg.connectionStatus
                    : 'SERVER_ENV_CHECK';
                  return (
                    <option key={pid} value={pid}>
                      {pid} — {statusLabel}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Side: BUY / SELL */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={`py-2 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                  side === 'BUY'
                    ? 'bg-emerald-600/90 text-white border-emerald-400/60 shadow-[0_0_16px_rgba(16,185,129,0.2)]'
                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                }`}
              >
                BUY / LONG
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={`py-2 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                  side === 'SELL'
                    ? 'bg-rose-600/90 text-white border-rose-400/60 shadow-[0_0_16px_rgba(244,63,94,0.2)]'
                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                }`}
              >
                SELL / SHORT
              </button>
            </div>

            {/* Order Type */}
            <div>
              <label className="text-slate-400 block mb-1">Order Type</label>
              <div className="atlas-segmented-group rounded-lg grid grid-cols-4 gap-1 w-full">
                {(['MARKET', 'LIMIT', 'TWAP', 'ICEBERG'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    className={`py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                      orderType === t
                        ? 'bg-blue-500/18 text-blue-200 border border-blue-500/35 font-semibold'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Quantity and Price */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Quantity</label>
                <input
                  type="number"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100 tabular-nums"
                  required
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">
                  {orderType === 'MARKET' ? 'Indicative Mark ($)' : 'Limit Price ($)'}
                </label>
                <input
                  type="number"
                  step="any"
                  value={orderType === 'MARKET' ? selectedAsset.price : price}
                  onChange={(e) => setPrice(e.target.value)}
                  disabled={orderType === 'MARKET'}
                  className={`w-full px-3 py-2 atlas-input rounded-lg text-slate-100 tabular-nums ${
                    orderType === 'MARKET' ? 'opacity-60 cursor-not-allowed' : ''
                  }`}
                  required
                />
              </div>
            </div>

            {/* Quick Sizing & Passive Limit Presets */}
            <div className="flex items-center justify-between flex-wrap gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                <span className="text-slate-400">Qty:</span>
                {[0.5, 1, 5, 10, 50].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setQuantity(val.toString())}
                    className="px-2 py-0.5 atlas-glass-subnode rounded-md text-slate-300 hover:text-blue-200 tabular-nums transition-colors"
                  >
                    {val}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyLimitOffset(side === 'BUY' ? -0.004 : 0.004)}
                  className="px-2 py-0.5 atlas-glass-subnode rounded-md text-blue-300 hover:text-blue-200 whitespace-nowrap transition-colors"
                >
                  Passive 0.4%
                </button>
                <button
                  type="button"
                  onClick={() => applyLimitOffset(0)}
                  className="px-2 py-0.5 atlas-glass-subnode rounded-md text-slate-300 hover:text-white whitespace-nowrap transition-colors"
                >
                  At Mark
                </button>
              </div>
            </div>

            {/* Pre-Trade Risk Guardian Checklist (Hairline Section) */}
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1.5 text-[11px] tabular-nums">
              <span className="text-slate-300 font-bold block">
                Pre-Trade Risk Guardian Invariants
              </span>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Ticket Notional:</span>
                <span className="font-bold text-slate-200">
                  ${notional.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Single-Ticket Ceiling:</span>
                <span className={ticketOk ? 'text-emerald-400' : 'text-rose-400 font-bold'}>
                  {ticketOk
                    ? `Pass (Cap $${(riskLimits.singleTicketLimitUsd / 1_000_000).toFixed(2)}M)`
                    : `Veto (>$${(riskLimits.singleTicketLimitUsd / 1_000_000).toFixed(2)}M)`}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Projected Leverage / Conc:</span>
                <span
                  className={
                    leverageOk && concOk ? 'text-emerald-400' : 'text-rose-400 font-bold'
                  }
                >
                  {projectedLeverage.toFixed(2)}x / {projectedConcPct.toFixed(1)}%
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Routing Expectation:</span>
                <span className={willRestAsWorking ? 'text-blue-300' : 'text-blue-300'}>
                  {willRestAsWorking
                    ? 'Passive Working Order (Book)'
                    : `Immediate Fill (${estFeeBps} bps · ~$${feeEstimate.toFixed(2)})`}
                </span>
              </div>
              {targetAdapter && (
                <div className="flex justify-between items-center pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60">
                  <span className="text-slate-400">Target Broker Gate:</span>
                  <span
                    className={
                      brokerGateOk ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-bold'
                    }
                  >
                    {targetAdapter.adapterId} · {targetAdapter.routingTier}{' '}
                    {!adapterConnected
                      ? '(OFFLINE)'
                      : adapterSymbolUncertain
                      ? '(HALTED: RECONCILING)'
                      : !adapterTokensOk
                      ? '(THROTTLED)'
                      : !adapterCapOk
                      ? '(CAP VETO)'
                      : !adapterMfaOk
                      ? '(MFA LOCKED)'
                      : '(ARMED)'}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60 gap-2">
                <span className="text-slate-400">Approved Provider Check:</span>
                <div className="flex items-center gap-2 text-right">
                  <span
                    className={
                      externalProviderBlocked
                        ? 'text-rose-400 font-bold'
                        : enabledApprovedBrokers.length > 0
                        ? 'text-emerald-400 font-semibold'
                        : 'text-blue-300'
                    }
                  >
                    {externalProviderBlocked
                      ? `BLOCKED (${
                          unverifiedEnabledBrokers.length > 0
                            ? unverifiedEnabledBrokers.map((b) => b.providerId).join(', ')
                            : selectedProviderRoute
                        } UNVERIFIED)`
                      : enabledApprovedBrokers.length > 0
                      ? `Pass (${enabledApprovedBrokers.length} verified)`
                      : selectedProviderRoute === 'AUTO_BEST'
                      ? 'Auto -> Paper Sim Fallback'
                      : 'Paper Sim (No external enabled)'}
                  </span>
                  {approvedBrokers.length > 0 && (
                    <button
                      type="button"
                      disabled={validatingConnections}
                      onClick={() =>
                        void handleValidateConnections(
                          isSpecificExternalRoute ? selectedProviderRoute : undefined
                        )
                      }
                      className="text-blue-400 hover:text-blue-300 underline whitespace-nowrap disabled:opacity-50"
                    >
                      {validatingConnections ? 'Checking...' : 'Validate'}
                    </button>
                  )}
                </div>
              </div>
              {doctrineCheck && (
                <div className="flex justify-between items-center pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60 gap-2">
                  <span className="text-slate-400">Doctrine Intelligence:</span>
                  <div className="flex items-center gap-2 text-right">
                    <span
                      className={
                        doctrineCheck.recommendation === 'ACTIONABLE'
                          ? 'text-emerald-400 font-semibold'
                          : doctrineCheck.recommendation === 'CAUTION_REDUCED'
                          ? 'text-blue-300 font-semibold'
                          : 'text-rose-400 font-bold'
                      }
                    >
                      {doctrineCheck.recommendation} ({doctrineCheck.coveragePct}% cov
                      {doctrineAutoBlocked ? ' · AUTO VETO' : ''})
                    </span>
                    {onNavigateToIntelligence && (
                      <button
                        type="button"
                        onClick={onNavigateToIntelligence}
                        className="text-blue-400 hover:text-blue-300 underline whitespace-nowrap"
                      >
                        Dossier
                      </button>
                    )}
                  </div>
                </div>
              )}
              {fundamentalOverview?.fundamentalSection && (
                <div className="flex justify-between items-center pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60 gap-2">
                  <span className="text-slate-400">Fundamental Provenance:</span>
                  <span
                    className={
                      fundamentalOverview.eventEvaluation?.phase === 'ACTIVE_WINDOW'
                        ? 'text-rose-400 font-bold'
                        : fundamentalOverview.fundamentalSection.completenessStatus === 'COMPLETE'
                        ? 'text-emerald-400 font-semibold'
                        : 'text-blue-300 font-semibold'
                    }
                  >
                    {fundamentalOverview.fundamentalSection.completenessStatus} ·{' '}
                    {fundamentalOverview.fundamentalSection.independentOriginCount} origin(s) ·{' '}
                    {fundamentalOverview.eventEvaluation?.phase ?? 'CLEAR'}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60 gap-2">
                <span className="text-slate-400">Friction Share (1% SL / 2% TP):</span>
                <span
                  className={
                    ticketFriction.crWithinInstitutionalLimit
                      ? 'text-emerald-400 font-semibold'
                      : 'text-blue-300 font-semibold'
                  }
                >
                  c_R={ticketFriction.riskUnitFrictionShareCr.toFixed(3)} · p_BE=
                  {(ticketFriction.breakEvenWinRatePbe * 100).toFixed(1)}% · E=
                  {ticketFriction.netExpectancyR >= 0 ? '+' : ''}
                  {ticketFriction.netExpectancyR.toFixed(2)}R
                </span>
              </div>
            </div>

            {/* Submit Action */}
            <button
              type="submit"
              disabled={isSubmitting || killSwitchActive}
              className={`w-full py-2.5 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                killSwitchActive
                  ? 'bg-rose-950/70 text-rose-300 cursor-not-allowed border border-rose-500/40'
                  : !safetyGatePassed
                  ? 'bg-blue-600/90 hover:bg-blue-500 text-white border border-blue-400/40'
                  : side === 'BUY'
                  ? 'bg-emerald-600/90 hover:bg-emerald-500 text-white border border-emerald-400/40 shadow-[0_0_18px_rgba(16,185,129,0.2)]'
                  : 'bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/40 shadow-[0_0_18px_rgba(244,63,94,0.2)]'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {killSwitchActive
                  ? 'Routing Locked by Kill Switch'
                  : isSubmitting
                  ? 'Submitting to Paper OMS...'
                  : willRestAsWorking
                  ? `Stage Passive ${side} Limit (${quantity} ${selectedAsset.symbol})`
                  : `Execute Paper ${side} (${quantity} ${selectedAsset.symbol})`}
              </span>
            </button>

            {submissionFeedback && (
              <div
                className={`p-3 rounded-lg border text-[11px] leading-relaxed ${
                  submissionFeedback.type === 'SUCCESS'
                    ? 'bg-emerald-950/45 border-emerald-500/35 text-emerald-300'
                    : submissionFeedback.type === 'WORKING'
                    ? 'bg-blue-950/45 border-blue-500/35 text-blue-200'
                    : 'bg-rose-950/45 border-rose-500/35 text-rose-300'
                }`}
              >
                {submissionFeedback.message}
              </div>
            )}
          </form>
        </div>

        {/* Right Column (7 cols): Tabbed Paper Positions, Working Orders & Fills */}
        <div id="execution-ledger-plane" className="lg:col-span-7 space-y-4">
          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div className="atlas-segmented-group rounded-lg text-xs font-mono">
                {([
                  { id: 'POSITIONS', label: `Open Positions (${positions.length})` },
                  { id: 'WORKING', label: `Working Orders (${workingOrders.length})` },
                  { id: 'FILLS', label: `Fills Ledger (${Math.max(fills.length, orders.length)})` },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveLedgerTab(tab.id)}
                    className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeLedgerTab === tab.id
                        ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="Filter symbol, venue..."
                    aria-label="Filter paper ledger"
                    className="atlas-input pl-8 pr-2.5 py-1 rounded-lg text-slate-100 placeholder:text-slate-500 w-40"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void onResetPaperAccount('CLEAN')}
                  className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-300 hover:text-slate-100 whitespace-nowrap transition-colors"
                >
                  Clean $10M Cash
                </button>
              </div>
            </div>

            {(() => {
              const lq = ledgerSearch.trim().toLowerCase();
              const filteredPositions = lq
                ? positions.filter((p) => p.symbol.toLowerCase().includes(lq))
                : positions;
              const filteredWorking = lq
                ? workingOrders.filter(
                    (w) =>
                      w.symbol.toLowerCase().includes(lq) ||
                      w.venue.toLowerCase().includes(lq) ||
                      w.id.toLowerCase().includes(lq)
                  )
                : workingOrders;
              const filteredFills = lq
                ? fills.filter(
                    (f) =>
                      f.symbol.toLowerCase().includes(lq) ||
                      f.venue.toLowerCase().includes(lq) ||
                      f.orderId.toLowerCase().includes(lq)
                  )
                : fills;

              return (
                <>
                  {/* Tab 1: Open Paper Positions */}
                  {activeLedgerTab === 'POSITIONS' && (
                    <div className="overflow-x-auto">
                      {filteredPositions.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq
                            ? `No open positions matching "${ledgerSearch.trim()}".`
                            : 'No open paper positions. Submit an order on the left or click Reset to restore the seeded book.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Avg Entry</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Mark</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Unrealized P&amp;L</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Weight</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredPositions.map((pos) => {
                              const isLong = pos.quantity > 0;
                              const isProfit = pos.unrealizedPnlUsd >= 0;
                              return (
                                <tr
                                  key={pos.symbol}
                                  onClick={() => {
                                    const found = assets.find((a) => a.symbol === pos.symbol);
                                    if (found) onSelectAsset(found);
                                  }}
                                  className={`cursor-pointer transition-colors ${
                                    selectedAsset.symbol === pos.symbol
                                      ? 'bg-blue-500/10'
                                      : 'hover:bg-blue-500/5'
                                  }`}
                                >
                                  <td className="py-2.5 px-3.5 font-bold text-slate-100">{pos.symbol}</td>
                                  <td className="py-2.5 px-3.5">
                                    <span
                                      className={`font-bold ${
                                        isLong ? 'text-emerald-400' : 'text-rose-400'
                                      }`}
                                    >
                                      {isLong ? 'LONG' : 'SHORT'}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-200">
                                    {Math.abs(pos.quantity).toLocaleString()}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-400">
                                    ${pos.avgEntryPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-200">
                                    ${pos.markPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3.5 text-right font-semibold ${
                                      isProfit ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {isProfit ? '+' : '-'}$
                                    {Math.abs(pos.unrealizedPnlUsd).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    <span className="text-[10px] opacity-80">
                                      ({isProfit ? '+' : ''}
                                      {pos.unrealizedPnlPct.toFixed(2)}%)
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right text-slate-300">
                                    {pos.concentrationPct.toFixed(1)}%
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      type="button"
                                      disabled={killSwitchActive || busySymbol === pos.symbol}
                                      onClick={async () => {
                                        setBusySymbol(pos.symbol);
                                        try {
                                          await onClosePosition(pos.symbol);
                                        } finally {
                                          setBusySymbol(null);
                                        }
                                      }}
                                      className="px-2 py-1 text-[11px] rounded-md atlas-glass-subnode hover:border-rose-500/50 text-slate-300 hover:text-rose-300 whitespace-nowrap disabled:opacity-40 transition-colors"
                                    >
                                      {busySymbol === pos.symbol ? 'Closing...' : 'Flatten'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Tab 2: Resting Working Limit Orders */}
                  {activeLedgerTab === 'WORKING' && (
                    <div className="overflow-x-auto">
                      {filteredWorking.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq
                            ? `No resting orders matching "${ledgerSearch.trim()}".`
                            : 'No passive working orders resting on book. Use "Passive 0.4%" Limit on the ticket to stage a resting order.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Order ID</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side · Type</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Filled / Total</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Limit Price</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Venue</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredWorking.map((wo) => (
                              <tr key={wo.id} className="hover:bg-blue-500/5 transition-colors">
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{wo.id}</td>
                                <td className="py-2.5 px-3.5">
                                  <span
                                    className={`font-bold ${
                                      wo.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {wo.side}
                                  </span>{' '}
                                  <span className="text-[10px] text-blue-300">
                                    {wo.type}
                                    {wo.slicesTotal
                                      ? ` ${wo.slicesCompleted ?? 0}/${wo.slicesTotal}`
                                      : wo.displayQuantity
                                      ? ` (${wo.displayQuantity})`
                                      : ''}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 font-bold text-slate-200">{wo.symbol}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-300">
                                  {wo.filledQuantity ?? 0} / {wo.quantity}
                                  {wo.status === 'PARTIALLY_FILLED' && (
                                    <span className="ml-1 text-[10px] text-blue-300">PART</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3.5 text-right text-blue-300">
                                  ${wo.price.toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{wo.venue}</td>
                                <td className="py-2.5 px-3.5 text-right">
                                  <button
                                    type="button"
                                    disabled={busyOrderId === wo.id}
                                    onClick={async () => {
                                      setBusyOrderId(wo.id);
                                      try {
                                        await onCancelWorkingOrder(wo.id);
                                      } finally {
                                        setBusyOrderId(null);
                                      }
                                    }}
                                    className="px-2 py-1 text-[11px] rounded-md atlas-glass-subnode hover:border-rose-500/50 text-slate-300 hover:text-rose-300 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                  >
                                    <X className="w-3 h-3" />
                                    <span>Cancel</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Tab 3: Fills & Order Ledger */}
                  {activeLedgerTab === 'FILLS' && (
                    <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                      {filteredFills.length === 0 ? (
                        <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                          {lq ? `No fills matching "${ledgerSearch.trim()}".` : 'No paper fills recorded yet.'}
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Order / Fill</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Exec Price</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Fee ($)</th>
                              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Realized Δ</th>
                              <th className="py-2.5 px-3.5 whitespace-nowrap">Venue</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {filteredFills.map((f) => (
                              <tr key={f.fillId} className="hover:bg-blue-500/5 transition-colors">
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">
                                  {f.orderId} · {f.timestamp}
                                </td>
                                <td className="py-2.5 px-3.5">
                                  <span
                                    className={`font-bold ${
                                      f.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {f.side}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-200 font-bold">{f.symbol}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-300">{f.quantity}</td>
                                <td className="py-2.5 px-3.5 text-right text-slate-200">
                                  ${f.executedPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                </td>
                                <td className="py-2.5 px-3.5 text-right text-blue-300">
                                  ${f.feeUsd.toFixed(2)}
                                </td>
                                <td
                                  className={`py-2.5 px-3.5 text-right font-semibold ${
                                    f.realizedPnlDeltaUsd > 0
                                      ? 'text-emerald-400'
                                      : f.realizedPnlDeltaUsd < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {f.realizedPnlDeltaUsd === 0
                                    ? '—'
                                    : `${f.realizedPnlDeltaUsd > 0 ? '+' : '-'}$${Math.abs(
                                        f.realizedPnlDeltaUsd
                                      ).toLocaleString()}`}
                                </td>
                                <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{f.venue}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Stage 6: Controlled Broker Integration Workbench */}
      <div id="execution-broker-plane" className="p-4 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                Controlled Broker Integration & Routing Plane
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Graduated venue routing tiers (Paper Sim, Shadow Mirror, Sandbox API, MFA-Gated Live), token-bucket backpressure, timeout halt guards, and position reconciliation.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="atlas-segmented-group rounded-lg text-xs font-mono">
              {([
                { id: 'ADAPTERS', label: `Venue Adapters (${brokerAdapters.length})` },
                {
                  id: 'RECONCILIATION',
                  label: `Reconciliation (${brokerReconciliations.filter((r) => r.status === 'OPEN').length} open)`,
                },
                { id: 'DISPATCHES', label: `Dispatch Log (${brokerDispatches.length})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveBrokerTab(tab.id)}
                  className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeBrokerTab === tab.id
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={isReconciling}
              onClick={async () => {
                setIsReconciling(true);
                setBrokerFeedback(null);
                try {
                  await onRunReconciliation();
                  setBrokerFeedback({
                    type: 'SUCCESS',
                    message: 'Reconciliation sweep complete: OMS lots synced with venue custody statements and uncertain symbol halts cleared.',
                  });
                } finally {
                  setIsReconciling(false);
                }
              }}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReconciling ? 'animate-spin' : ''}`} />
              <span>{isReconciling ? 'Reconciling...' : 'Run Full Reconciliation'}</span>
            </button>
          </div>
        </div>

        {/* Uncertain Order State / Reconciliation Alert Banner */}
        {brokerAdapters.some((a) => (a.uncertainSymbols ?? []).length > 0) && (
          <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/40 flex items-center justify-between flex-wrap gap-3 text-xs font-mono">
            <div className="flex items-center gap-2 text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                ORDER_STATE_UNCERTAIN HALT ACTIVE:{' '}
                {brokerAdapters
                  .filter((a) => (a.uncertainSymbols ?? []).length > 0)
                  .map((a) => `${a.adapterId} [${(a.uncertainSymbols ?? []).join(', ')}]`)
                  .join(' · ')}{' '}
                — New routing locked pending drop-copy reconciliation.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveBrokerTab('RECONCILIATION')}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 border border-rose-400/40 whitespace-nowrap shrink-0 transition-colors"
            >
              Inspect Queue
            </button>
          </div>
        )}

        {brokerFeedback && (
          <div
            className={`p-3 rounded-lg border text-xs font-mono ${
              brokerFeedback.type === 'SUCCESS'
                ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/35 text-rose-300'
            }`}
          >
            {brokerFeedback.message}
          </div>
        )}

        {/* Tab 1: Venue Adapters & Safety Gates (Compact Interactive Table) */}
        {activeBrokerTab === 'ADAPTERS' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Venue Adapter</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status &amp; Gate</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Routing Tier</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Venue Cap</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Token Bucket</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Lat / ACK / Rej / TO</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Session Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {brokerAdapters
                  .filter((adapter) => {
                    const q = brokerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      adapter.venueName.toLowerCase().includes(q) ||
                      adapter.adapterId.toLowerCase().includes(q) ||
                      adapter.protocol.toLowerCase().includes(q)
                    );
                  })
                  .map((adapter) => {
                    const tokenPct =
                      adapter.rateLimitCapacity > 0
                        ? Math.round((adapter.rateLimitTokens / adapter.rateLimitCapacity) * 100)
                        : 0;
                    const isSelectedVenue = adapter.adapterId === targetAdapterId;
                    const statusColor =
                      adapter.sessionStatus === 'CONNECTED'
                        ? 'text-emerald-400'
                        : adapter.sessionStatus === 'THROTTLED'
                        ? 'text-blue-400'
                        : adapter.sessionStatus === 'RECONCILING'
                        ? 'text-rose-400'
                        : 'text-slate-400';
                    const isBusy = busyAdapterId === adapter.adapterId;

                    return (
                      <tr
                        key={adapter.adapterId}
                        className={isSelectedVenue ? 'bg-blue-500/10' : 'hover:bg-blue-500/5 transition-colors'}
                      >
                        <td className="py-2.5 px-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-100">{adapter.venueName}</span>
                            {isSelectedVenue && (
                              <span className="text-[10px] text-blue-400">(Active)</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {adapter.adapterId} · {adapter.protocol}
                          </div>
                          {(adapter.uncertainSymbols ?? []).length > 0 && (
                            <div className="text-[10px] text-rose-300 mt-0.5">
                              Halted: {(adapter.uncertainSymbols ?? []).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className={`font-bold ${statusColor}`}>{adapter.sessionStatus}</div>
                          {adapter.routingTier === 'GUARDED_LIVE_GATED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyAdapterId(adapter.adapterId);
                                setBrokerFeedback(null);
                                try {
                                  const res = await onConfigureBroker(adapter.adapterId, {
                                    mfaArmed: !adapter.mfaArmed,
                                  });
                                  if (!res.success && res.reason) {
                                    setBrokerFeedback({ type: 'ERROR', message: res.reason });
                                  }
                                } finally {
                                  setBusyAdapterId(null);
                                }
                              }}
                              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold transition-colors ${
                                adapter.mfaArmed
                                  ? 'bg-emerald-500/18 border-emerald-400/40 text-emerald-300'
                                  : 'bg-blue-500/18 border-blue-400/40 text-blue-200'
                              }`}
                            >
                              {adapter.mfaArmed ? (
                                <Unlock className="w-2.5 h-2.5" />
                              ) : (
                                <Lock className="w-2.5 h-2.5" />
                              )}
                              <span>{adapter.mfaArmed ? 'Disarm MFA' : 'Arm MFA'}</span>
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <select
                            aria-label={`Routing tier for ${adapter.venueName}`}
                            value={adapter.routingTier}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyAdapterId(adapter.adapterId);
                              setBrokerFeedback(null);
                              try {
                                const res = await onConfigureBroker(adapter.adapterId, {
                                  routingTier: e.target.value as BrokerRoutingTier,
                                });
                                if (!res.success && res.reason) {
                                  setBrokerFeedback({ type: 'ERROR', message: res.reason });
                                }
                              } finally {
                                setBusyAdapterId(null);
                              }
                            }}
                            className="px-2 py-1 atlas-input rounded text-[11px] text-slate-200"
                          >
                            <option value="PAPER_SIM">PAPER_SIM</option>
                            <option value="SHADOW_MIRROR">SHADOW_MIRROR</option>
                            <option value="SANDBOX_API">SANDBOX_API</option>
                            <option value="GUARDED_LIVE_GATED">GUARDED_LIVE_GATED</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3.5">
                          <select
                            aria-label={`Venue cap for ${adapter.venueName}`}
                            value={adapter.maxOrderNotionalUsd}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyAdapterId(adapter.adapterId);
                              try {
                                await onConfigureBroker(adapter.adapterId, {
                                  maxOrderNotionalUsd: Number(e.target.value),
                                });
                              } finally {
                                setBusyAdapterId(null);
                              }
                            }}
                            className="px-2 py-1 atlas-input rounded text-[11px] text-slate-200 tabular-nums"
                          >
                            {[250_000, 500_000, 1_500_000, 2_000_000, 2_500_000, 5_000_000].map(
                              (cap) => (
                                <option key={cap} value={cap}>
                                  ${(cap / 1_000_000).toFixed(2)}M
                                </option>
                              )
                            )}
                          </select>
                        </td>
                        <td className="py-2.5 px-3.5 min-w-[125px]">
                          <div className={tokenPct === 0 ? 'text-rose-400 font-bold text-[10px]' : 'text-slate-300 text-[10px]'}>
                            {adapter.rateLimitTokens}/{adapter.rateLimitCapacity} ({tokenPct}%)
                          </div>
                          <div className="h-1.5 w-full bg-slate-900/15 dark:bg-slate-950/60 rounded-full overflow-hidden border border-slate-300/70 dark:border-slate-700/60 mt-1">
                            <div
                              className={`h-full rounded-full ${
                                tokenPct === 0
                                  ? 'bg-rose-500'
                                  : tokenPct < 30
                                  ? 'bg-blue-500'
                                  : 'bg-gradient-to-r from-blue-500 to-emerald-400'
                              }`}
                              style={{ width: `${tokenPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap text-[11px]">
                          <span className="text-slate-200">{adapter.latencyMs}ms</span>
                          <span className="text-slate-500"> · </span>
                          <span className="text-emerald-400">{adapter.acksCount}</span>
                          <span className="text-slate-500">/</span>
                          <span className="text-blue-300">{adapter.rejectsCount}</span>
                          <span className="text-slate-500">/</span>
                          <span className={adapter.timeoutsCount > 0 ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                            {adapter.timeoutsCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(adapter.adapterId, 'HEARTBEAT_PING')
                              }
                              className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-slate-300 hover:text-blue-200 whitespace-nowrap"
                            >
                              Ping
                            </button>
                            {adapter.rateLimitTokens > 0 ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void onBrokerSessionAction(adapter.adapterId, 'DRAIN_TOKENS')
                                }
                                className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-blue-300 whitespace-nowrap"
                              >
                                Drain
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void onBrokerSessionAction(adapter.adapterId, 'REFILL_TOKENS')
                                }
                                className="px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] text-emerald-300 whitespace-nowrap"
                              >
                                Refill
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(
                                  adapter.adapterId,
                                  'SIMULATE_TIMEOUT_GUARD',
                                  isSelectedVenue ? selectedAsset.symbol : undefined
                                )
                              }
                              className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] text-rose-300 whitespace-nowrap"
                            >
                              Timeout
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(
                                  adapter.adapterId,
                                  adapter.enabled ? 'DISCONNECT' : 'RECONNECT'
                                )
                              }
                              className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
                            >
                              {adapter.enabled ? 'Disconnect' : 'Reconnect'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Reconciliation & Timeout Guard Queue */}
        {activeBrokerTab === 'RECONCILIATION' && (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Adapter</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Issue Type</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">OMS Qty</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Custody Qty</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Delta</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {brokerReconciliations.map((item) => (
                  <tr key={item.id} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3.5 font-bold text-slate-200">{item.adapterId}</td>
                    <td className="py-2.5 px-3.5 text-blue-300 font-semibold">{item.symbol}</td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={
                          item.issueType === 'MATCHED'
                            ? 'text-emerald-400'
                            : 'text-rose-400 font-bold'
                        }
                      >
                        {item.issueType}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {item.omsQty.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {item.brokerQty.toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-3.5 text-right font-semibold ${
                        item.deltaQty === 0 ? 'text-slate-500' : 'text-rose-400'
                      }`}
                    >
                      {item.deltaQty === 0 ? '0' : item.deltaQty.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={
                          item.status === 'RECONCILED'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-blue-300 font-bold'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{item.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Adapter Dispatch & Shadow Comparison Log */}
        {activeBrokerTab === 'DISPATCHES' && (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            {brokerDispatches.length === 0 ? (
              <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                No broker dispatches recorded yet in this session. Submit an order above or test a session timeout guard to inspect adapter telemetry.
              </div>
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Time</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">OMS / Broker ID</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Adapter & Tier</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Instrument</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Notional</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">ACK Latency</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Shadow Δ (bps)</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {brokerDispatches.map((d) => (
                    <tr key={d.receiptId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{d.timestamp}</td>
                      <td className="py-2.5 px-3.5 text-slate-300 text-[11px]">
                        {d.orderId} · {d.brokerOrderId}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-200">
                        {d.adapterId} · <span className="text-blue-300">{d.routingTier}</span>
                      </td>
                      <td className="py-2.5 px-3.5">
                        <span
                          className={`font-bold mr-1.5 ${
                            d.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {d.side}
                        </span>
                        <span className="text-slate-200">{d.symbol}</span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-200">
                        ${d.notionalUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-300">{d.ackLatencyMs}ms</td>
                      <td className="py-2.5 px-3.5 text-right text-slate-300">
                        {d.shadowSlippageDeltaBps === null
                          ? '—'
                          : `${d.shadowSlippageDeltaBps >= 0 ? '+' : ''}${d.shadowSlippageDeltaBps} bps`}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <span
                          className={
                            d.status === 'TIMEOUT_UNCERTAIN' || d.status === 'REJECTED'
                              ? 'text-rose-400 font-bold'
                              : d.status === 'SHADOW_COMPARED'
                              ? 'text-blue-300 font-semibold'
                              : 'text-emerald-400 font-semibold'
                          }
                        >
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Personal & Limited-Capital Broker Connectivity (Uganda Eligible, Zero Frontend Secrets) */}
      <div className="p-4 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-blue-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                Personal &amp; Limited-Capital Broker Connectivity (Uganda Eligible)
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              CMA-compatible MT4/MT5 bridges (Exness, HFM, XM, CMTrading), international FX/CFD brokers (Deriv, OANDA), global crypto exchanges (Binance, Bybit, OKX), and US/Global equities (Alpaca, IBKR) for Uganda. All API keys live strictly in server Secrets.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={brokerSearch}
                onChange={(e) => setBrokerSearch(e.target.value)}
                placeholder="Filter brokers, rails..."
                aria-label="Filter brokers"
                className="atlas-input pl-8 pr-2.5 py-1.5 text-xs font-mono rounded-lg text-slate-100 placeholder:text-slate-500 w-44"
              />
            </div>
            <button
              type="button"
              disabled={validatingConnections}
              onClick={() => void handleAutoConnectAllBrokers()}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{validatingConnections ? 'Connecting...' : 'Auto-Connect All'}</span>
            </button>
            <button
              type="button"
              disabled={validatingConnections}
              onClick={() => void handleValidateConnections()}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {validatingConnections ? 'Validating Providers...' : 'Validate Enabled Providers'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void loadBrokerConnectivityState()}
              className="px-3 py-1.5 text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Providers</span>
            </button>
          </div>
        </div>

        {/* Approved Server-Env Broker Adapters (Interactive Table) */}
        {approvedBrokers.length > 0 && (
          <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs font-mono">
                <span className="font-bold text-slate-200">
                  Approved Adapter Pre-Route Validation ({approvedBrokers.length} Uganda-Eligible Venues)
                </span>
                <span className="text-slate-400 ml-2">
                  Configured providers auto-enable &amp; auto-verify for smart routing.
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                <span>
                  Enabled: {enabledApprovedBrokers.length} · Verified:{' '}
                  {enabledApprovedBrokers.filter((p) => p.verifiedForRouting).length}
                </span>
                {onNavigateToBrokers && (
                  <button
                    type="button"
                    onClick={onNavigateToBrokers}
                    className="text-blue-400 hover:text-blue-300 underline whitespace-nowrap"
                  >
                    Open Broker Dashboard
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Provider</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Host &amp; Mode</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Server Env</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {approvedBrokers
                    .filter((cfg) => {
                      const q = brokerSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        cfg.providerId.toLowerCase().includes(q) ||
                        cfg.endpointHost.toLowerCase().includes(q) ||
                        cfg.connectionStatus.toLowerCase().includes(q)
                      );
                    })
                    .map((cfg) => {
                      const isToggling = togglingProviderId === cfg.providerId;
                      const statusColor = cfg.verifiedForRouting
                        ? 'text-emerald-400'
                        : cfg.connectionStatus === 'ERROR'
                        ? 'text-rose-400'
                        : cfg.enabled
                        ? 'text-blue-300'
                        : 'text-slate-500';
                      return (
                        <tr key={cfg.providerId} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 px-3.5 font-bold text-slate-100">{cfg.providerId}</td>
                          <td className="py-2.5 px-3.5 text-slate-400">
                            {cfg.endpointHost} · {cfg.environmentMode}
                          </td>
                          <td className={`py-2.5 px-3.5 font-bold ${statusColor}`}>
                            {cfg.connectionStatus}
                          </td>
                          <td className="py-2.5 px-3.5 max-w-[220px] truncate">
                            <span className={cfg.configured ? 'text-emerald-400' : 'text-blue-300'}>
                              {cfg.configured
                                ? `Configured (${cfg.maskedCredentialHint ?? '****'})`
                                : `Missing ${(cfg.missingEnvVars ?? []).join(', ') || 'Server Env'}`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={() =>
                                  void handleToggleApprovedProvider(cfg.providerId, !cfg.enabled)
                                }
                                className={`px-2 py-1 rounded-md text-[10px] border whitespace-nowrap transition-colors ${
                                  cfg.enabled
                                    ? 'bg-emerald-500/18 border-emerald-400/40 text-emerald-300'
                                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {isToggling
                                  ? 'Updating...'
                                  : cfg.enabled
                                  ? 'Enabled (Gate Active)'
                                  : 'Disabled'}
                              </button>
                              {cfg.configured && (
                                <button
                                  type="button"
                                  disabled={syncingAccountId === cfg.providerId}
                                  onClick={() => void handleSyncBrokerAccount(cfg.providerId)}
                                  className="px-2 py-1 rounded-md atlas-glass-subnode text-emerald-300 hover:text-emerald-200 text-[10px] whitespace-nowrap disabled:opacity-50"
                                >
                                  {syncingAccountId === cfg.providerId ? 'Syncing...' : 'Account'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={validatingConnections}
                                onClick={() => void handleValidateConnections(cfg.providerId)}
                                className="px-2 py-1 rounded-md atlas-glass-subnode text-blue-300 hover:text-blue-200 text-[10px] whitespace-nowrap"
                              >
                                Verify
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {brokerAccountSnapshot && (
              <div className="mt-3 p-3.5 rounded-xl border border-slate-300/70 dark:border-slate-700/60 font-mono text-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                  <div>
                    <span className="font-bold text-slate-100">
                      {brokerAccountSnapshot.providerId} Live Account Snapshot
                    </span>
                    <span className="ml-2 text-[11px] text-blue-300">
                      {brokerAccountSnapshot.environmentMode} · {brokerAccountSnapshot.status}
                      {brokerAccountSnapshot.accountHint
                        ? ` (${brokerAccountSnapshot.accountHint})`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] tabular-nums">
                    <span className="text-slate-400">
                      Equity:{' '}
                      <strong className="text-emerald-300">
                        {brokerAccountSnapshot.equity.toLocaleString()} {brokerAccountSnapshot.currency}
                      </strong>
                    </span>
                    <span className="text-slate-400">
                      Buying Power:{' '}
                      <strong className="text-blue-300">
                        {brokerAccountSnapshot.buyingPower.toLocaleString()}{' '}
                        {brokerAccountSnapshot.currency}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setBrokerAccountSnapshot(null)}
                      className="text-slate-400 hover:text-slate-200 underline"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {brokerAccountSnapshot.openOrders.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400 font-semibold">
                      Open Broker Orders ({brokerAccountSnapshot.openOrders.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] tabular-nums">
                        <thead>
                          <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                            <th className="py-2.5 px-3.5 whitespace-nowrap">External ID</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Side · Type</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Status</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                          {brokerAccountSnapshot.openOrders.map((ord) => (
                            <tr key={ord.externalOrderId} className="hover:bg-blue-500/5">
                              <td className="py-2.5 px-3.5 text-slate-400">{ord.externalOrderId}</td>
                              <td className="py-2.5 px-3.5 text-slate-200 font-bold">{ord.symbol}</td>
                              <td className="py-2.5 px-3.5">
                                <span
                                  className={
                                    ord.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                  }
                                >
                                  {ord.side}
                                </span>{' '}
                                {ord.orderType}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-slate-300">
                                {ord.quantity}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-blue-300">{ord.status}</td>
                              <td className="py-2.5 px-3.5 text-right">
                                <button
                                  type="button"
                                  disabled={cancelingExtOrderId === ord.externalOrderId}
                                  onClick={() =>
                                    void handleCancelExternalOrder(
                                      brokerAccountSnapshot.providerId,
                                      ord.externalOrderId,
                                      ord.symbol
                                    )
                                  }
                                  className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25 text-[10px] transition-colors"
                                >
                                  {cancelingExtOrderId === ord.externalOrderId
                                    ? 'Canceling...'
                                    : 'Cancel'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    No open pending orders on {brokerAccountSnapshot.providerId}. Open positions:{' '}
                    {brokerAccountSnapshot.openPositions.length}.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {ugandaProbeFeedback && (
          <div className="p-3 rounded-lg border border-blue-500/35 bg-blue-950/30 text-xs font-mono text-blue-200">
            {ugandaProbeFeedback}
          </div>
        )}

        {ugandaProviders.length === 0 ? (
          <div className="py-4 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400">
            Sign in with your operator account to inspect live server-side personal broker readiness (MT4/MT5 Bridge, Deriv, Binance, Bybit, OKX, Alpaca, OANDA, IBKR, Exness).
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Broker</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">State</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Min Deposit &amp; Rails</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Assets &amp; Env</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Diagnostic Status</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {ugandaProviders
                  .filter((prov) => {
                    const q = brokerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      prov.providerName.toLowerCase().includes(q) ||
                      prov.providerId.toLowerCase().includes(q) ||
                      (prov.fundingRails ?? []).some((r) => r.toLowerCase().includes(q)) ||
                      (prov.assetClasses ?? []).some((c) => c.toLowerCase().includes(q))
                    );
                  })
                  .map((prov) => {
                    const isBusy = probingProviderId === prov.providerId;
                    const badgeColor =
                      prov.connectionState === 'CONNECTED_LIVE' ||
                      prov.connectionState === 'CONNECTED_PAPER_SANDBOX'
                        ? 'text-emerald-400'
                        : prov.connectionState === 'PUBLIC_PING_ONLY'
                        ? 'text-blue-300'
                        : prov.connectionState === 'ERROR'
                        ? 'text-rose-400'
                        : 'text-blue-300';

                    return (
                      <tr key={prov.providerId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3.5">
                          <div className="font-bold text-slate-100 font-sans text-sm">
                            {prov.providerName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {prov.supportsDirectApiExecution ? 'API Execution Ready' : 'Manual MT5 Companion'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className={`font-bold ${badgeColor}`}>{prov.connectionState}</div>
                          {prov.lastLatencyMs !== null && (
                            <div className="text-[10px] text-slate-400">{prov.lastLatencyMs}ms</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-300">
                          <div>${prov.minDepositUsd} min</div>
                          <div className="text-[10px] text-slate-400 max-w-[180px] truncate">
                            {(prov.fundingRails ?? []).join(', ') || 'Card / Wire / P2P'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-400 max-w-[200px]">
                          <div className="truncate text-slate-300">
                            {(prov.assetClasses ?? []).join(', ') || 'Multi-Asset'}
                          </div>
                          {(prov.requiredEnvVars ?? []).length > 0 && (
                            <div className={`text-[10px] truncate ${prov.configuredViaServerEnv ? 'text-emerald-400' : 'text-blue-300'}`}>
                              {(prov.requiredEnvVars ?? []).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-[11px] text-slate-300 max-w-[260px]">
                          {prov.statusDetail}
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleProbeUgandaProvider(prov.providerId)}
                            className="px-2.5 py-1 rounded-md atlas-glass-subnode text-blue-300 hover:text-blue-200 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                          >
                            {isBusy ? 'Probing...' : 'Verify'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
