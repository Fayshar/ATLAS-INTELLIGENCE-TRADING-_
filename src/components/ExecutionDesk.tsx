import React, { useState, useEffect, useCallback } from 'react';
import { MarketAsset, Order } from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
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
  ArrowRight,
  Lock,
  Unlock,
  RefreshCw,
  AlertTriangle,
  Radio,
  Bot,
  Search,
} from 'lucide-react';

import {
  ALL_APPROVED_BROKER_IDS,
  type ApprovedBrokerId,
  type CopilotOverrideDraft,
  type ExecutionDeskProps,
  type ExecutionRouteSelection,
  type FundamentalOverviewView,
} from './execution/executionTypes';
import { PaperLedgerTabsPanel } from './execution/PaperLedgerTabsPanel';
import { BrokerIntegrationWorkbenchPanel } from './execution/BrokerIntegrationWorkbenchPanel';
import { PersonalBrokerConnectivityPanel } from './execution/PersonalBrokerConnectivityPanel';
import { FundamentalProvenanceBanner } from './execution/FundamentalProvenanceBanner';
import { L1CopilotDeskPanel } from './execution/L1CopilotDeskPanel';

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
    Record<string, CopilotOverrideDraft>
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
  const [fundamentalOverview, setFundamentalOverview] = useState<FundamentalOverviewView | null>(
    null
  );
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
      <FundamentalProvenanceBanner
        selectedAsset={selectedAsset}
        fundamentalOverview={fundamentalOverview}
        fundamentalDrawerOpen={fundamentalDrawerOpen}
        setFundamentalDrawerOpen={setFundamentalDrawerOpen}
        countdownNowMs={countdownNowMs}
      />

      {/* L1 Assisted Co-Pilot Desk Integration */}
      <L1CopilotDeskPanel
        autonomyLevel={autonomyLevel}
        selectedAsset={selectedAsset}
        assets={assets}
        onSelectAsset={onSelectAsset}
        onOpenCloudAutonomy={onOpenCloudAutonomy}
        onOrderSubmitted={onOrderSubmitted}
        firebaseUserUid={firebaseUser?.uid}
        pendingCopilotProposals={pendingCopilotProposals}
        setPendingCopilotProposals={setPendingCopilotProposals}
        copilotBusyId={copilotBusyId}
        setCopilotBusyId={setCopilotBusyId}
        copilotNotice={copilotNotice}
        setCopilotNotice={setCopilotNotice}
        expandedCopilotId={expandedCopilotId}
        setExpandedCopilotId={setExpandedCopilotId}
        copilotOverrideDrafts={copilotOverrideDrafts}
        setCopilotOverrideDrafts={setCopilotOverrideDrafts}
        setSide={setSide}
        setOrderType={setOrderType}
        setQuantity={setQuantity}
        setPrice={setPrice}
        setExecutionMode={setExecutionMode}
      />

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
        <PaperLedgerTabsPanel
          assets={assets}
          selectedAsset={selectedAsset}
          onSelectAsset={onSelectAsset}
          orders={orders}
          positions={positions}
          workingOrders={workingOrders}
          fills={fills}
          activeLedgerTab={activeLedgerTab}
          setActiveLedgerTab={setActiveLedgerTab}
          ledgerSearch={ledgerSearch}
          setLedgerSearch={setLedgerSearch}
          busySymbol={busySymbol}
          setBusySymbol={setBusySymbol}
          busyOrderId={busyOrderId}
          setBusyOrderId={setBusyOrderId}
          onCancelWorkingOrder={onCancelWorkingOrder}
          onClosePosition={onClosePosition}
          onResetPaperAccount={onResetPaperAccount}
          killSwitchActive={killSwitchActive}
        />
      </div>

      {/* Stage 6: Controlled Broker Integration Workbench */}
      <BrokerIntegrationWorkbenchPanel
        selectedAsset={selectedAsset}
        targetAdapterId={targetAdapterId}
        brokerSearch={brokerSearch}
        activeBrokerTab={activeBrokerTab}
        setActiveBrokerTab={setActiveBrokerTab}
        brokerFeedback={brokerFeedback}
        setBrokerFeedback={setBrokerFeedback}
        isReconciling={isReconciling}
        setIsReconciling={setIsReconciling}
        busyAdapterId={busyAdapterId}
        setBusyAdapterId={setBusyAdapterId}
        brokerAdapters={brokerAdapters}
        brokerReconciliations={brokerReconciliations}
        brokerDispatches={brokerDispatches}
        onConfigureBroker={onConfigureBroker}
        onBrokerSessionAction={onBrokerSessionAction}
        onRunReconciliation={onRunReconciliation}
      />

      {/* Personal & Limited-Capital Broker Connectivity (Uganda Eligible, Zero Frontend Secrets) */}
      <PersonalBrokerConnectivityPanel
        brokerSearch={brokerSearch}
        setBrokerSearch={setBrokerSearch}
        ugandaProviders={ugandaProviders}
        approvedBrokers={approvedBrokers}
        enabledApprovedBrokers={enabledApprovedBrokers}
        validatingConnections={validatingConnections}
        togglingProviderId={togglingProviderId}
        syncingAccountId={syncingAccountId}
        cancelingExtOrderId={cancelingExtOrderId}
        brokerAccountSnapshot={brokerAccountSnapshot}
        setBrokerAccountSnapshot={setBrokerAccountSnapshot}
        probingProviderId={probingProviderId}
        ugandaProbeFeedback={ugandaProbeFeedback}
        onSyncBrokerAccount={handleSyncBrokerAccount}
        onCancelExternalOrder={handleCancelExternalOrder}
        onAutoConnectAllBrokers={handleAutoConnectAllBrokers}
        onValidateConnections={handleValidateConnections}
        onToggleApprovedProvider={handleToggleApprovedProvider}
        onProbeUgandaProvider={handleProbeUgandaProvider}
        onLoadBrokerConnectivityState={loadBrokerConnectivityState}
        onNavigateToBrokers={onNavigateToBrokers}
      />
    </div>
  );
};
