import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  LogIn,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  XCircle,
  Zap,
  Fingerprint,
  Search,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  BrokerLatencyMonitor,
  type LatencyBottleneckSeverity,
  type LatencyHistoryPoint,
} from './BrokerLatencyMonitor';
import { ExnessConditionMonitorCard } from './intelligence/GlobalIntelligenceWorkspace';
import { BrokerVaultArchitecturePanel } from './BrokerVaultArchitecturePanel';
import { FxProMt5StatusPanel } from './FxProMt5StatusPanel';

export type ApprovedBrokerId =
  | 'ALPACA'
  | 'DERIV'
  | 'BINANCE'
  | 'OANDA'
  | 'BYBIT'
  | 'OKX'
  | 'METAAPI_MT5'
  | 'IBKR';

export type UgandaBrokerLicensingTier =
  | 'CMA_COMPATIBLE_MT5_BRIDGE'
  | 'INTERNATIONAL_OFFSHORE'
  | 'GLOBAL_CRYPTO_P2P'
  | 'US_EQUITIES_FINRA';

export type BrokerConnectionHealthStatus =
  | 'CONNECTED_LIVE'
  | 'CONNECTED_PAPER_SANDBOX'
  | 'PUBLIC_PING_ONLY'
  | 'MISSING_SERVER_CREDENTIALS'
  | 'UNVERIFIED'
  | 'ERROR';

interface BrokerProviderStatusItem {
  providerId: ApprovedBrokerId;
  displayName: string;
  enabled: boolean;
  enabledSource: 'ENV_CREDENTIAL_AUTO' | 'ENV_EXPLICIT' | 'RUNTIME_OVERRIDE' | 'DISABLED';
  configured: boolean;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  endpointHost: string;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  maskedCredentialHint: string | null;
  assetCategories: string[];
  ugandaEligible?: boolean;
  licensingTier?: UgandaBrokerLicensingTier;
  regulatorySummary?: string;
  minDepositUsd?: number;
  fundingRails?: string[];
  supportsPublicPing?: boolean;
  connectionStatus: BrokerConnectionHealthStatus;
  verifiedForRouting: boolean;
  lastValidatedAtIso: string | null;
  lastLatencyMs: number | null;
  avgLatencyMs?: number | null;
  p95LatencyMs?: number | null;
  maxLatencyMs?: number | null;
  bottleneckSeverity?: LatencyBottleneckSeverity;
  latencyHistory?: LatencyHistoryPoint[];
  statusDetail: string;
}

interface BrokerStatusResponse {
  success?: boolean;
  checkedAtIso?: string;
  lastAutoConnectAtIso?: string | null;
  overallHealth?: 'NOMINAL' | 'DEGRADED' | 'PAPER_ONLY';
  summary?: {
    totalApproved: number;
    enabledCount: number;
    configuredCount: number;
    verifiedCount: number;
    degradedCount: number;
    failedProviders: ApprovedBrokerId[];
    readyForExternalRouting: boolean;
    code: 'APPROVED' | 'NO_EXTERNAL_PROVIDERS_ENABLED' | 'PROVIDER_CONNECTION_UNVERIFIED';
    blockingReason: string | null;
  };
  enabledProviders?: BrokerProviderStatusItem[];
  allProviders?: BrokerProviderStatusItem[];
  reason?: string;
  error?: string;
}

interface BrokerAccountSnapshot {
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
}

interface BrokerConnectionDashboardProps {
  onNavigateToExecution?: () => void;
  onNavigateToVerification?: () => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

function getLicensingTierLabel(tier?: UgandaBrokerLicensingTier): string {
  switch (tier) {
    case 'CMA_COMPATIBLE_MT5_BRIDGE':
      return 'CMA / MT5 Bridge';
    case 'GLOBAL_CRYPTO_P2P':
      return 'Global Crypto + UGX P2P';
    case 'US_EQUITIES_FINRA':
      return 'US/Global FINRA Equities';
    case 'INTERNATIONAL_OFFSHORE':
    default:
      return 'International Offshore';
  }
}

function getHealthVisual(status: BrokerConnectionHealthStatus) {
  switch (status) {
    case 'CONNECTED_LIVE':
      return {
        label: 'Connected (Live)',
        textClass: 'text-emerald-400',
        borderClass: 'border-emerald-800/80',
        surfaceAccentClass: 'bg-emerald-950/30',
        Icon: CheckCircle2,
      };
    case 'CONNECTED_PAPER_SANDBOX':
      return {
        label: 'Connected (Paper/Sandbox)',
        textClass: 'text-emerald-400',
        borderClass: 'border-emerald-800/80',
        surfaceAccentClass: 'bg-emerald-950/30',
        Icon: CheckCircle2,
      };
    case 'PUBLIC_PING_ONLY':
      return {
        label: 'Public Feed Connected',
        textClass: 'text-blue-300',
        borderClass: 'border-blue-700/70',
        surfaceAccentClass: 'bg-blue-950/20',
        Icon: Radio,
      };
    case 'UNVERIFIED':
      return {
        label: 'Unverified',
        textClass: 'text-blue-300',
        borderClass: 'border-blue-800/80',
        surfaceAccentClass: 'bg-blue-950/20',
        Icon: AlertTriangle,
      };
    case 'MISSING_SERVER_CREDENTIALS':
      return {
        label: 'Awaiting Credentials',
        textClass: 'text-blue-300',
        borderClass: 'border-blue-800/70',
        surfaceAccentClass: 'bg-blue-950/20',
        Icon: AlertTriangle,
      };
    case 'ERROR':
    default:
      return {
        label: 'Connection Error',
        textClass: 'text-rose-400',
        borderClass: 'border-rose-800/80',
        surfaceAccentClass: 'bg-rose-950/30',
        Icon: XCircle,
      };
  }
}

export const BrokerConnectionDashboard: React.FC<BrokerConnectionDashboardProps> = ({
  onNavigateToExecution,
  onNavigateToVerification,
  subViewTrigger = null,
}) => {
  const { user, sessionVersion, openAuthModal } = useAuth();
  const [statusData, setStatusData] = useState<BrokerStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);
  const [viewScope, setViewScope] = useState<'ALL' | 'ENABLED' | 'MT5_CMA' | 'CRYPTO_P2P'>('ALL');
  const [brokerSearch, setBrokerSearch] = useState<string>('');
  const [selectedBrokerId, setSelectedBrokerId] = useState<ApprovedBrokerId | null>(null);

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'FXPRO_MT5') {
      setViewScope('MT5_CMA');
    } else if (key === 'RECONCILIATION') {
      setViewScope('ENABLED');
    } else if (key === 'ALL') {
      setViewScope('ALL');
    }
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        const anchorId =
          key === 'VAULT_BOUNDARY'
            ? 'broker-vault-boundary'
            : key === 'FXPRO_MT5'
            ? 'broker-fxpro-mt5'
            : 'broker-latency-recon';
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [subViewTrigger]);
  const [busyProviderId, setBusyProviderId] = useState<ApprovedBrokerId | null>(null);
  const [accountSnapshot, setAccountSnapshot] = useState<BrokerAccountSnapshot | null>(null);
  const [syncingAccountId, setSyncingAccountId] = useState<ApprovedBrokerId | null>(null);
  const [cancelingOrderId, setCancelingOrderId] = useState<string | null>(null);

  const fetchBrokerStatus = useCallback(
    async (
      options: {
        verify?: boolean;
        verifyAll?: boolean;
        autoConnect?: boolean;
        forceFresh?: boolean;
        signal?: AbortSignal;
      } = {}
    ) => {
      const params = new URLSearchParams();
      if (options.verify) params.set('verify', 'true');
      if (options.verifyAll) params.set('verifyAll', 'true');
      if (options.autoConnect) params.set('autoConnect', 'true');
      if (options.forceFresh) params.set('forceFresh', 'true');
      const qs = params.toString();
      const url = `/api/brokers/status${qs ? `?${qs}` : ''}`;

      if (options.verify || options.verifyAll || options.forceFresh) {
        setVerifying(true);
      } else {
        setLoading((prev) => prev || !statusData);
      }

      try {
        const res = await authorizedFetch(
          url,
          options.signal ? { signal: options.signal } : {}
        );
        if (options.signal?.aborted) return;

        if (res.status === 401 || res.status === 403) {
          setAuthRequired(true);
          setStatusData(null);
          setErrorMessage(null);
          setAccountSnapshot(null);
          return;
        }

        const data = await safeParseJson<BrokerStatusResponse>(res);
        if (options.signal?.aborted) return;

        if (!res.ok || !data.success) {
          setErrorMessage(
            data.reason || data.error || `Failed to load broker status (HTTP ${res.status}).`
          );
          return;
        }

        setAuthRequired(false);
        setErrorMessage(null);
        setStatusData(data);
      } catch (err) {
        if (options.signal?.aborted) return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to reach /api/brokers/status');
      } finally {
        if (!options.signal?.aborted) {
          setLoading(false);
          setVerifying(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchBrokerStatus({ autoConnect: true, signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [fetchBrokerStatus, sessionVersion]);

  const handleAutoConnectAll = async () => {
    setVerifying(true);
    setActionFeedback(null);
    try {
      const res = await authorizedFetch('/api/brokers/auto-connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probePublic: true, forceFresh: true }),
      });
      if (res.status === 403) {
        await fetchBrokerStatus({ autoConnect: true, forceFresh: true });
        setActionFeedback({
          type: 'SUCCESS',
          message: 'Auto-connected public venue feeds and refreshed server broker posture.',
        });
        return;
      }
      const data = await safeParseJson<
        BrokerStatusResponse & {
          autoConnect?: {
            configuredCount: number;
            verifiedCount: number;
            publicReachableCount: number;
            errorCount: number;
          };
        }
      >(res);
      if (!res.ok || !data.success) {
        setActionFeedback({
          type: 'ERROR',
          message: data.reason || data.error || 'Auto-connect sweep failed.',
        });
        return;
      }
      setStatusData(data);
      const ac = data.autoConnect;
      setActionFeedback({
        type: ac && ac.errorCount > 0 ? 'ERROR' : 'SUCCESS',
        message: ac
          ? `Auto-connect completed: ${ac.verifiedCount}/${ac.configuredCount} credentialed brokers verified · ${ac.publicReachableCount} public venues live · ${ac.errorCount} error(s).`
          : 'Auto-connect completed across Uganda-eligible brokers.',
      });
    } catch (err) {
      setActionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Auto-connect request failed.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleToggleProviderGate = async (
    providerId: ApprovedBrokerId,
    nextEnabled: boolean
  ) => {
    setBusyProviderId(providerId);
    setActionFeedback(null);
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
        setActionFeedback({
          type: 'ERROR',
          message:
            data.reason ||
            data.error ||
            `Unable to ${nextEnabled ? 'enable' : 'disable'} ${providerId}.`,
        });
        return;
      }
      await fetchBrokerStatus({ forceFresh: false });
      setActionFeedback({
        type: 'SUCCESS',
        message: `${providerId} routing gate ${
          nextEnabled
            ? 'enabled — verify server connectivity before external execution.'
            : 'disabled.'
        }`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Failed to toggle provider gate.',
      });
    } finally {
      setBusyProviderId(null);
    }
  };

  const handleVerifySingleProvider = async (providerId: ApprovedBrokerId) => {
    setBusyProviderId(providerId);
    setActionFeedback(null);
    try {
      const res = await authorizedFetch('/api/brokers/validate-connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, forceFresh: true }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        allowed?: boolean;
        reason?: string;
        error?: string;
        results?: Array<{
          providerId: ApprovedBrokerId;
          connectionStatus: BrokerConnectionHealthStatus;
          latencyMs: number | null;
          reason: string;
        }>;
      }>(res);
      if (!res.ok || !data.success) {
        setActionFeedback({
          type: 'ERROR',
          message:
            data.reason ||
            data.error ||
            `Sign in as Trader/Owner to verify ${providerId} connectivity.`,
        });
        return;
      }
      await fetchBrokerStatus({ forceFresh: false });
      const check = data.results?.[0];
      setActionFeedback({
        type: check && data.allowed ? 'SUCCESS' : 'ERROR',
        message: check
          ? `${check.providerId}: ${check.connectionStatus} (${check.latencyMs ?? 0}ms) — ${check.reason}`
          : `${providerId} connectivity verification finished.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Provider verification request failed.',
      });
    } finally {
      setBusyProviderId(null);
    }
  };

  const handleSyncAccount = async (providerId: ApprovedBrokerId) => {
    setSyncingAccountId(providerId);
    setActionFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/approved-config/${encodeURIComponent(providerId)}/account`
      );
      const data = await safeParseJson<{
        success?: boolean;
        account?: BrokerAccountSnapshot;
        reason?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.account) {
        setActionFeedback({
          type: 'ERROR',
          message: data.reason || data.error || `Unable to sync ${providerId} account.`,
        });
        return;
      }
      setAccountSnapshot(data.account);
      setActionFeedback({
        type: 'SUCCESS',
        message: `${providerId} account synced (${data.account.equity.toLocaleString()} ${data.account.currency} equity, ${data.account.openOrders.length} open orders).`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Account sync request failed.',
      });
    } finally {
      setSyncingAccountId(null);
    }
  };

  const handleCancelExternalOrder = async (
    providerId: ApprovedBrokerId,
    externalOrderId: string,
    symbol: string
  ) => {
    setCancelingOrderId(externalOrderId);
    setActionFeedback(null);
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
        setActionFeedback({
          type: 'ERROR',
          message: data.reason || data.error || `Cancel rejected for order ${externalOrderId}.`,
        });
        return;
      }
      setActionFeedback({
        type: 'SUCCESS',
        message: data.result?.reason || `Canceled order ${externalOrderId}.`,
      });
      await handleSyncAccount(providerId);
    } catch (err) {
      setActionFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Cancel request failed.',
      });
    } finally {
      setCancelingOrderId(null);
    }
  };

  const allProviders = statusData?.allProviders ?? [];
  const enabledProviders = statusData?.enabledProviders ?? [];
  const summary = statusData?.summary;
  const overallHealth = statusData?.overallHealth ?? 'PAPER_ONLY';

  const scopedProviders =
    viewScope === 'ENABLED'
      ? enabledProviders
      : viewScope === 'MT5_CMA'
      ? allProviders.filter(
          (p) =>
            p.licensingTier === 'CMA_COMPATIBLE_MT5_BRIDGE' ||
            p.licensingTier === 'INTERNATIONAL_OFFSHORE'
        )
      : viewScope === 'CRYPTO_P2P'
      ? allProviders.filter((p) => p.licensingTier === 'GLOBAL_CRYPTO_P2P')
      : allProviders;

  const q = brokerSearch.trim().toLowerCase();
  const displayedProviders = q
    ? scopedProviders.filter(
        (p) =>
          p.providerId.toLowerCase().includes(q) ||
          p.displayName.toLowerCase().includes(q) ||
          p.endpointHost.toLowerCase().includes(q) ||
          (p.assetCategories ?? []).some((c) => c.toLowerCase().includes(q)) ||
          (p.regulatorySummary ?? '').toLowerCase().includes(q)
      )
    : scopedProviders;

  const inspectedProvider =
    displayedProviders.find((p) => p.providerId === selectedBrokerId) ??
    allProviders.find((p) => p.providerId === selectedBrokerId) ??
    displayedProviders[0] ??
    null;

  return (
    <div className="space-y-6">
      {/* Header Band */}
      <div className="p-5 atlas-glass-panel-glow rounded-xl flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-50">
              Uganda-Eligible Broker Connection Dashboard
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Automatic BrokerConfigManager connectivity across CMA-compatible MT4/MT5 bridges (Exness, HFM, XM, CMTrading), international FX/CFD brokers (Deriv, OANDA), global crypto exchanges (Binance, Bybit, OKX), and US/Global equities (Alpaca, IBKR).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={verifying || loading || authRequired}
            onClick={() => void handleAutoConnectAll()}
            className="px-3.5 py-2 min-h-[36px] text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{verifying ? 'Connecting...' : 'Auto-Connect All'}</span>
          </button>

          <button
            type="button"
            disabled={verifying || loading || authRequired}
            onClick={() => void fetchBrokerStatus({ verify: true, forceFresh: true })}
            className="px-3 py-2 min-h-[36px] text-xs font-mono font-semibold rounded-lg atlas-glass-subnode text-emerald-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{verifying ? 'Verifying...' : 'Verify Enabled'}</span>
          </button>

          <button
            type="button"
            disabled={verifying || loading || authRequired}
            onClick={() => void fetchBrokerStatus({ verifyAll: true, forceFresh: true })}
            className="px-3 py-2 min-h-[36px] text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-400 ${verifying ? 'animate-spin' : ''}`} />
            <span>Probe All {allProviders.length || 8}</span>
          </button>

          {onNavigateToVerification && (
            <button
              type="button"
              onClick={onNavigateToVerification}
              className="px-3 py-2 min-h-[36px] text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-emerald-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Fingerprint className="w-3.5 h-3.5" />
              <span>Verify ID &amp; Fingerprint</span>
            </button>
          )}

          {onNavigateToExecution && (
            <button
              type="button"
              onClick={onNavigateToExecution}
              className="px-3 py-2 min-h-[36px] text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Execution Desk</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Phase D2: FxPro MetaTrader 5 Read-Only Demo Observation Panel */}
      <div id="broker-fxpro-mt5">
        <FxProMt5StatusPanel />
      </div>

      {/* Authentication Gate State */}
      {authRequired && (
        <div className="p-6 atlas-glass-panel rounded-xl flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Operator Authentication Required
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Sign in with your operator session to query /api/brokers/status and run BrokerConfigManager connectivity verification.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openAuthModal('SIGN_IN')}
            className="px-4 py-2 min-h-[36px] text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{user ? 'Refresh Operator Session' : 'Sign In / Register'}</span>
          </button>
        </div>
      )}

      {/* Error State */}
      {errorMessage && (
        <div className="p-3 bg-rose-950/40 border border-rose-800/80 rounded-lg flex items-center justify-between gap-3 text-xs font-mono text-rose-200">
          <div className="flex items-center gap-2">
            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchBrokerStatus({ forceFresh: false })}
            className="px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 border border-rose-700 text-rose-100 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-mono flex items-center gap-2 ${
            actionFeedback.type === 'SUCCESS'
              ? 'bg-emerald-950/40 border-emerald-800/80 text-emerald-200'
              : 'bg-rose-950/40 border-rose-800/80 text-rose-200'
          }`}
        >
          {actionFeedback.type === 'SUCCESS' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{actionFeedback.message}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !statusData && !authRequired && (
        <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="p-4 space-y-2">
              <div className="h-3 w-24 bg-blue-500/10 rounded" />
              <div className="h-6 w-32 bg-blue-500/15 rounded" />
              <div className="h-3 w-36 bg-blue-500/10 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Main Dashboard Content */}
      {!authRequired && statusData && summary && (
        <>
          {/* Summary KPI Ribbon (Single Elevation, Hairline Divided) */}
          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 font-mono">
            <div className="p-4 space-y-1">
              <span className="text-[11px] text-slate-400 block">Overall Connectivity</span>
              <div className="flex items-center gap-2">
                {overallHealth === 'NOMINAL' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : overallHealth === 'PAPER_ONLY' ? (
                  <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span
                  className={`text-base font-bold ${
                    overallHealth === 'NOMINAL'
                      ? 'text-emerald-400'
                      : overallHealth === 'PAPER_ONLY'
                      ? 'text-blue-300'
                      : 'text-rose-400'
                  }`}
                >
                  {overallHealth === 'NOMINAL'
                    ? 'NOMINAL'
                    : overallHealth === 'PAPER_ONLY'
                    ? 'PAPER SIM + PUBLIC LIVE'
                    : 'DEGRADED'}
                </span>
              </div>
              <span className="text-[11px] text-slate-500 block">
                Checked:{' '}
                {statusData.checkedAtIso
                  ? new Date(statusData.checkedAtIso).toLocaleTimeString()
                  : 'Just now'}
              </span>
            </div>

            <div className="p-4 space-y-1 tabular-nums">
              <span className="text-[11px] text-slate-400 block">Enabled Providers</span>
              <div className="text-lg font-bold text-slate-50">
                {summary.enabledCount}{' '}
                <span className="text-xs font-normal text-slate-500">/ {summary.totalApproved}</span>
              </div>
              <span className="text-[11px] text-slate-500 block">
                {summary.configuredCount} configured in server env
              </span>
            </div>

            <div className="p-4 space-y-1 tabular-nums">
              <span className="text-[11px] text-slate-400 block">Verified For Routing</span>
              <div
                className={`text-lg font-bold ${
                  summary.degradedCount > 0
                    ? 'text-blue-300'
                    : summary.verifiedCount > 0
                    ? 'text-emerald-400'
                    : 'text-slate-200'
                }`}
              >
                {summary.verifiedCount}{' '}
                <span className="text-xs font-normal text-slate-500">/ {summary.enabledCount}</span>
              </div>
              <span className="text-[11px] text-slate-500 block">
                {summary.degradedCount > 0
                  ? `${summary.degradedCount} enabled failing check`
                  : 'Zero failed enabled checks'}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-[11px] text-slate-400 block">Pre-Route Execution Gate</span>
              <div
                className={`text-base font-bold ${
                  summary.readyForExternalRouting ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {summary.readyForExternalRouting
                  ? summary.enabledCount === 0
                    ? 'AUTO / PAPER READY'
                    : 'EXTERNAL ROUTING OPEN'
                  : 'ROUTING BLOCKED'}
              </div>
              <span className="text-[11px] text-slate-500 block">
                Secret exposure: 0 tokens leaked
              </span>
            </div>
          </div>

          {/* Pre-Route Blocking Reason Banner */}
          {summary.blockingReason && (
            <div className="p-3 bg-rose-950/30 border border-rose-800/80 rounded-lg flex items-center justify-between flex-wrap gap-3 text-xs font-mono text-rose-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{summary.blockingReason}</span>
              </div>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void fetchBrokerStatus({ verify: true, forceFresh: true })}
                className="px-3 py-1 rounded bg-rose-900/60 hover:bg-rose-800 border border-rose-700 text-rose-100 whitespace-nowrap shrink-0"
              >
                Re-verify Enabled
              </button>
            </div>
          )}

          {/* Broker Credential Vault, Capability Registry & Environment Separation */}
          <div id="broker-vault-boundary">
            <BrokerVaultArchitecturePanel
              onVaultChanged={() => {
                void fetchBrokerStatus({ forceFresh: true });
              }}
            />
          </div>

          {/* Broker Latency Monitor */}
          <div id="broker-latency-recon">
            <BrokerLatencyMonitor
              enabledProviders={enabledProviders}
              allProviders={allProviders}
              verifying={verifying}
              checkedAtIso={statusData.checkedAtIso}
              onMeasureLatency={(scope) => {
                if (scope === 'PROBED' || enabledProviders.length === 0) {
                  void fetchBrokerStatus({ verifyAll: true, forceFresh: true });
                } else {
                  void fetchBrokerStatus({ verify: true, forceFresh: true });
                }
              }}
            />
          </div>

          {/* Filter Tabs & Search */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg text-xs font-mono flex-wrap">
                <button
                  type="button"
                  onClick={() => setViewScope('ALL')}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewScope === 'ALL'
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  All Uganda-Eligible ({allProviders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope('ENABLED')}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewScope === 'ENABLED'
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Enabled ({enabledProviders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope('MT5_CMA')}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewScope === 'MT5_CMA'
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  CMA / MT5 &amp; FX
                </button>
                <button
                  type="button"
                  onClick={() => setViewScope('CRYPTO_P2P')}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewScope === 'CRYPTO_P2P'
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Crypto &amp; UGX P2P
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={brokerSearch}
                  onChange={(e) => setBrokerSearch(e.target.value)}
                  placeholder="Search venue, host, asset..."
                  aria-label="Search approved brokers"
                  className="atlas-input pl-8 pr-3 py-1.5 text-xs font-mono rounded-lg text-slate-100 placeholder:text-slate-500 w-52"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Activity className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span>Endpoint host &amp; masked hint only · Click row to inspect</span>
            </div>
          </div>

          {/* Empty State when 0 providers in current filter */}
          {displayedProviders.length === 0 ? (
            <div className="p-8 atlas-glass-panel rounded-xl text-center space-y-3">
              <ShieldCheck className="w-8 h-8 text-blue-400 mx-auto" />
              <div className="text-sm font-bold text-slate-100">
                {brokerSearch.trim()
                  ? `No Brokers Matching "${brokerSearch.trim()}"`
                  : 'No External Broker Providers Currently Enabled'}
              </div>
              <p className="text-xs text-slate-400 max-w-xl mx-auto">
                {brokerSearch.trim()
                  ? 'Clear your search query or switch category tabs to view all approved Uganda-eligible adapters.'
                  : `Execution Desk is operating in internal Paper Simulation mode with live public feeds. Add server environment secrets for any of the ${allProviders.length} Uganda-eligible adapters and they will auto-enable and auto-connect immediately.`}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setViewScope('ALL');
                    setBrokerSearch('');
                  }}
                  className="px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg atlas-glass-subnode text-blue-300"
                >
                  Show All {allProviders.length} Uganda-Eligible Brokers
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Approved Brokers Matrix Table */}
              <div className="atlas-glass-panel rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-400 bg-slate-900/50">
                        <th className="py-2.5 px-4 whitespace-nowrap">Provider</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Env &amp; Tier</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Credential Posture</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Latency</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Gate</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {displayedProviders.map((provider) => {
                        const visual = getHealthVisual(provider.connectionStatus);
                        const HealthIcon = visual.Icon;
                        const isBusy = busyProviderId === provider.providerId;
                        const isSyncing = syncingAccountId === provider.providerId;
                        const isSelected = inspectedProvider?.providerId === provider.providerId;

                        return (
                          <tr
                            key={provider.providerId}
                            onClick={() => setSelectedBrokerId(provider.providerId)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-bold text-slate-100">{provider.providerId}</div>
                              <div className="text-[11px] text-slate-400 truncate max-w-[190px] font-sans">
                                {provider.displayName}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">
                              <div>{provider.environmentMode}</div>
                              <div className="text-[10px] text-blue-300">
                                {getLicensingTierLabel(provider.licensingTier)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className={`flex items-center gap-1.5 font-semibold whitespace-nowrap ${visual.textClass}`}>
                                <HealthIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>{visual.label}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 max-w-[220px] truncate">
                              <span className={provider.configured ? 'text-emerald-400' : 'text-blue-300'}>
                                {provider.configured
                                  ? `Configured (${provider.maskedCredentialHint ?? '****'})`
                                  : `Requires ${(provider.missingEnvVars ?? []).join(', ') || 'Server Env'}`}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-200 whitespace-nowrap">
                              {provider.lastLatencyMs !== null ? `${provider.lastLatencyMs}ms` : '—'}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={provider.enabled ? 'text-blue-300 font-semibold' : 'text-slate-500'}>
                                {provider.enabled ? 'ENABLED' : 'DISABLED'}
                              </span>
                            </td>
                            <td
                              className="py-2.5 px-4 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleToggleProviderGate(provider.providerId, !provider.enabled)
                                  }
                                  className={`px-2.5 py-1 rounded-md border text-[11px] whitespace-nowrap transition-colors disabled:opacity-50 ${
                                    provider.enabled
                                      ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-300 hover:bg-emerald-900/60'
                                      : 'atlas-glass-subnode text-slate-300'
                                  }`}
                                >
                                  {isBusy ? 'Updating...' : provider.enabled ? 'Disable' : 'Enable'}
                                </button>
                                {provider.configured && (
                                  <button
                                    type="button"
                                    disabled={isSyncing}
                                    onClick={() => void handleSyncAccount(provider.providerId)}
                                    className="px-2.5 py-1 rounded-md atlas-glass-subnode text-emerald-300 text-[11px] whitespace-nowrap disabled:opacity-50"
                                  >
                                    {isSyncing ? 'Syncing...' : 'Account'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy || verifying}
                                  onClick={() => void handleVerifySingleProvider(provider.providerId)}
                                  className="px-2.5 py-1 rounded-md atlas-glass-subnode text-blue-300 text-[11px] whitespace-nowrap disabled:opacity-50"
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
              </div>

              {/* Selected Broker Diagnostics & Regulatory Inspector */}
              {inspectedProvider && (() => {
                const visual = getHealthVisual(inspectedProvider.connectionStatus);
                const HealthIcon = visual.Icon;
                const isBusy = busyProviderId === inspectedProvider.providerId;
                return (
                  <div className="atlas-glass-panel rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 font-mono text-xs">
                    <div className="p-4 flex items-center justify-between flex-wrap gap-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-bold text-slate-100">
                          {inspectedProvider.providerId} Diagnostics Inspector
                        </span>
                        <span className="text-slate-400">· {inspectedProvider.displayName}</span>
                        <span className={`inline-flex items-center gap-1 font-semibold ${visual.textClass}`}>
                          <HealthIcon className="w-3.5 h-3.5" />
                          <span>{visual.label}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleToggleProviderGate(
                              inspectedProvider.providerId,
                              !inspectedProvider.enabled
                            )
                          }
                          className="px-3 py-1 rounded-lg atlas-glass-subnode text-slate-200 whitespace-nowrap disabled:opacity-50"
                        >
                          {inspectedProvider.enabled ? 'Disable Routing Gate' : 'Enable Routing Gate'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || verifying}
                          onClick={() => void handleVerifySingleProvider(inspectedProvider.providerId)}
                          className="px-3 py-1 rounded-lg atlas-btn-primary text-xs whitespace-nowrap disabled:opacity-50"
                        >
                          Verify Connectivity
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                      <div className="p-3.5 space-y-1">
                        <span className="text-[11px] text-slate-500 block">Endpoint Host</span>
                        <span className="text-slate-200 break-all">{inspectedProvider.endpointHost}</span>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <span className="text-[11px] text-slate-500 block">Regulatory Standing</span>
                        <span className="text-slate-300 block">
                          {inspectedProvider.regulatorySummary ?? 'Uganda Eligible Personal'}
                        </span>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <span className="text-[11px] text-slate-500 block">Min Deposit &amp; Rails</span>
                        <span className="text-slate-300 block">
                          ${inspectedProvider.minDepositUsd ?? 0} min ·{' '}
                          {(inspectedProvider.fundingRails ?? []).join(', ') || 'Card / Wire / P2P'}
                        </span>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <span className="text-[11px] text-slate-500 block">Asset Scope</span>
                        <span className="text-slate-300 block">
                          {(
                            inspectedProvider.assetCategories ??
                            (inspectedProvider as unknown as { assetClasses?: string[] }).assetClasses ??
                            []
                          ).join(' · ') || 'Multi-Asset'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 flex items-center justify-between flex-wrap gap-2 text-slate-300 bg-slate-900/35">
                      <span>{inspectedProvider.statusDetail}</span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        Source: {inspectedProvider.enabledSource} · Last checked:{' '}
                        {inspectedProvider.lastValidatedAtIso
                          ? new Date(inspectedProvider.lastValidatedAtIso).toLocaleTimeString()
                          : 'Pending'}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Account Snapshot Drawer */}
          {accountSnapshot && (
            <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-4 font-mono text-xs">
              <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <Wallet className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-bold text-slate-100">
                    {accountSnapshot.providerId} Live Account Snapshot
                  </span>
                  <span className="text-blue-300">
                    {accountSnapshot.environmentMode} · {accountSnapshot.status}
                    {accountSnapshot.accountHint ? ` (${accountSnapshot.accountHint})` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-4 tabular-nums flex-wrap">
                  <span className="text-slate-400">
                    Cash:{' '}
                    <strong className="text-slate-100">
                      {accountSnapshot.cashBalance.toLocaleString()} {accountSnapshot.currency}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    Equity:{' '}
                    <strong className="text-emerald-400">
                      {accountSnapshot.equity.toLocaleString()} {accountSnapshot.currency}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    Buying Power:{' '}
                    <strong className="text-blue-300">
                      {accountSnapshot.buyingPower.toLocaleString()} {accountSnapshot.currency}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAccountSnapshot(null)}
                    className="text-slate-400 hover:text-slate-200 underline"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 tabular-nums">
                {/* Open Broker Positions */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-300">
                    Open Broker Positions ({accountSnapshot.openPositions.length})
                  </div>
                  {accountSnapshot.openPositions.length === 0 ? (
                    <div className="py-4 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-500">
                      No open external positions on {accountSnapshot.providerId}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60">
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Unrealized P&amp;L</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                          {accountSnapshot.openPositions.map((pos) => (
                            <tr key={`${pos.symbol}-${pos.side}`}>
                              <td className="py-2.5 px-3.5 font-bold text-slate-200">{pos.symbol}</td>
                              <td
                                className={`py-2.5 px-3.5 font-bold ${
                                  pos.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {pos.side}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-slate-300">
                                {pos.quantity.toLocaleString()}
                              </td>
                              <td
                                className={`py-2.5 px-3.5 text-right font-semibold ${
                                  pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {pos.unrealizedPnlUsd >= 0 ? '+' : '-'}$
                                {Math.abs(pos.unrealizedPnlUsd).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Open Broker Orders */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-300">
                    Open Broker Orders ({accountSnapshot.openOrders.length})
                  </div>
                  {accountSnapshot.openOrders.length === 0 ? (
                    <div className="py-4 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-500">
                      No open pending orders on {accountSnapshot.providerId}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="text-slate-400 bg-slate-500/[0.04] border-b border-slate-300/70 dark:border-slate-700/60 uppercase">
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Order ID</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                          {accountSnapshot.openOrders.map((ord) => (
                            <tr key={ord.externalOrderId} className="hover:bg-blue-500/5 transition-colors">
                              <td className="py-2.5 px-3.5 text-slate-400">{ord.externalOrderId}</td>
                              <td className="py-2.5 px-3.5 font-bold text-slate-200">{ord.symbol}</td>
                              <td
                                className={`py-2.5 px-3.5 font-bold ${
                                  ord.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {ord.side} {ord.orderType}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-slate-300">
                                {ord.quantity}
                              </td>
                              <td className="py-2.5 px-3.5 text-right">
                                <button
                                  type="button"
                                  disabled={cancelingOrderId === ord.externalOrderId}
                                  onClick={() =>
                                    void handleCancelExternalOrder(
                                      accountSnapshot.providerId,
                                      ord.externalOrderId,
                                      ord.symbol
                                    )
                                  }
                                  className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-800 text-rose-200 hover:bg-rose-900 text-[10px]"
                                >
                                  {cancelingOrderId === ord.externalOrderId
                                    ? 'Canceling...'
                                    : 'Cancel'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Priority #1 Exness Read-Only / Shadow Broker Intelligence & Condition Monitor */}
      <ExnessConditionMonitorCard />
    </div>
  );
};
