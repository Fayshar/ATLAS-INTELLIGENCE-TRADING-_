import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useOptionalAuth } from '../contexts/AuthContext';

type AssetCategory = 'Forex' | 'Crypto' | 'Equities' | 'Commodities' | 'Prediction';
type OrderTypeOption = 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';

interface CredentialFieldSpec {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder: string;
  hint: string;
}

interface ConnectorSpec {
  connectorId: string;
  integrationOrder: number;
  integrationRole:
    | 'PRIMARY_FOREX'
    | 'CRYPTOCURRENCY'
    | 'MULTI_ASSET'
    | 'ADDITIONAL_FOREX'
    | 'EXTENSIBLE_EXTENSION';
  displayName: string;
  shortTag: string;
  protocol: string;
  mappedExecutionProviderId: string;
  extensible: boolean;
  builtIn: boolean;
  description: string;
  supportedAssetClasses: AssetCategory[];
  supportedOrderTypes: OrderTypeOption[];
  supportsPostOnlyMakerOnly: boolean;
  minOrderNotionalUsd: number;
  maxOrderNotionalUsd: number;
  sandboxEnvironment: {
    environment: 'SANDBOX_PAPER';
    label: string;
    keyringScope: 'PAPER_RESEARCH';
    baseUrl: string;
  };
  liveEnvironment: {
    environment: 'LIVE_PRODUCTION';
    label: string;
    keyringScope: 'LIVE_PRODUCTION';
    baseUrl: string;
  };
  credentialFields: CredentialFieldSpec[];
  riskGuardianPolicy: {
    makerOnlyRecommendedOrRequired: boolean;
    maxDefaultLeverage: number;
    liveCredentialsDeferredNotice: string;
  };
}

interface FourGateReadiness {
  connectorId: string;
  overallReadyForSandbox: boolean;
  overallReadyForLive: boolean;
  gates: {
    credentialVault: {
      passed: boolean;
      sandboxSealed: boolean;
      liveSealed: boolean;
      liveGenerationBlocked: true;
      detail: string;
    };
    capabilityRegistry: {
      passed: boolean;
      detail: string;
    };
    environmentSeparation: {
      passed: boolean;
      sandboxKeyRing: 'PAPER_RESEARCH';
      liveKeyRing: 'LIVE_PRODUCTION';
      isolationVerified: boolean;
      liveExecutionLocked: boolean;
      detail: string;
    };
    riskGuardianAuthorization: {
      passed: boolean;
      killSwitchArmed: boolean;
      detail: string;
    };
  };
}

interface VaultMetadata {
  vaultEntryId: string;
  connectorId: string;
  environment: 'SANDBOX_PAPER' | 'LIVE_PRODUCTION';
  keyringScope: 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';
  keyVersion: string;
  maskedHint: string;
  configuredFields: string[];
  updatedAtIso: string;
  lastVerifiedAtIso: string | null;
}

interface ArchitectureConnectorEntry {
  spec: ConnectorSpec;
  readiness: FourGateReadiness;
  sandboxVault: VaultMetadata | null;
  liveVault: VaultMetadata | null;
}

interface IsolationSelfTest {
  passed: boolean;
  testedAtIso: string;
  checks: Array<{
    checkId: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

interface ExnessMt5ReadinessSummary {
  liveExecutionLocked: boolean;
  readOnlyTelemetryActive: boolean;
  serverCompatibility: {
    serverName: string;
    accountMode: string;
    nettingHedgingMode: string;
    leverage: number;
    compatible: boolean;
    reason: string;
  };
  sessionWindow: {
    fxMetalsOpen: boolean;
    tripleSwapActive: boolean;
    statusLabel: string;
  };
  marginAndStopOut: {
    marginLevelPct: number;
    stopOutLevelPct: number;
    health: string;
  };
  retcodeHandlingReady: boolean;
  instrumentSpecsCount: number;
}

interface BrokerArchitectureOverview {
  success?: boolean;
  architectureVersion: string;
  liveTradingEnabled: boolean;
  liveCredentialsGenerationBlocked: boolean;
  exnessReadiness?: ExnessMt5ReadinessSummary;
  isolationSelfTest: IsolationSelfTest;
  connectors: ArchitectureConnectorEntry[];
  summary: {
    totalConnectors: number;
    corePriorityCount: number;
    extensibleCount: number;
    sandboxSealedCount: number;
    sandboxReadyCount: number;
    liveSealedCount: number;
    liveLockedCount: number;
  };
  error?: string;
}

interface GuardianPreflightResult {
  connectorId: string;
  targetEnvironment: string;
  authorized: boolean;
  grantState: 'GRANTED' | 'REJECTED';
  reason: string;
  steps: Array<{
    stepNumber: number;
    stepId: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
  authorizationPreview: {
    authorizationId: string;
    keyId: string;
    signatureAlg: string;
    expiresAtMs: number;
  } | null;
}

interface BrokerVaultArchitecturePanelProps {
  onVaultChanged?: () => void;
}

const ROLE_LABELS: Record<ConnectorSpec['integrationRole'], string> = {
  PRIMARY_FOREX: '1 · Primary Forex',
  CRYPTOCURRENCY: '2 · Cryptocurrency',
  MULTI_ASSET: '3 · Multi-Asset',
  ADDITIONAL_FOREX: '4 · Additional Forex',
  EXTENSIBLE_EXTENSION: 'Extensible Adapter',
};

const ASSET_CLASS_OPTIONS: AssetCategory[] = [
  'Forex',
  'Crypto',
  'Equities',
  'Commodities',
  'Prediction',
];

const ORDER_TYPE_OPTIONS: OrderTypeOption[] = ['MARKET', 'LIMIT', 'TWAP', 'ICEBERG'];

export const BrokerVaultArchitecturePanel: React.FC<BrokerVaultArchitecturePanelProps> = ({
  onVaultChanged,
}) => {
  const [overview, setOverview] = useState<BrokerArchitectureOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'SUCCESS' | 'ERROR'; message: string } | null>(
    null
  );

  // Seal Sandbox Drawer state
  const [activeSealSpec, setActiveSealSpec] = useState<ConnectorSpec | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});

  // Risk Guardian Preflight Result
  const [guardianResult, setGuardianResult] = useState<GuardianPreflightResult | null>(null);

  // Extensible Connector Registration Form
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [newConnectorId, setNewConnectorId] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newProtocol, setNewProtocol] = useState('REST v2 / WebSocket');
  const [newSandboxUrl, setNewSandboxUrl] = useState('https://sandbox.example-broker.com');
  const [newLiveUrl, setNewLiveUrl] = useState('https://api.example-broker.com');
  const [newAssetClasses, setNewAssetClasses] = useState<AssetCategory[]>(['Forex']);
  const [newOrderTypes, setNewOrderTypes] = useState<OrderTypeOption[]>(['MARKET', 'LIMIT']);
  const [newPostOnly, setNewPostOnly] = useState(false);

  const auth = useOptionalAuth();
  const isAuthenticated = auth?.isAuthenticated ?? false;

  const loadArchitecture = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await authorizedFetch('/api/brokers/architecture');
      const data = await safeParseJson<BrokerArchitectureOverview>(res);
      if (res.ok && data?.connectors) {
        setOverview(data);
      }
    } catch {
      // Silently defer when operator not signed in
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadArchitecture();
  }, [loadArchitecture]);

  const openSealDrawer = (spec: ConnectorSpec) => {
    setActiveSealSpec(spec);
    const initial: Record<string, string> = {};
    for (const f of spec.credentialFields) {
      initial[f.key] = f.key === 'appId' ? '1089' : f.key === 'region' ? 'new-york' : '';
    }
    setFieldValues(initial);
    setFeedback(null);
  };

  const handleSealSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSealSpec) return;
    setBusyId(`SEAL:${activeSealSpec.connectorId}`);
    setFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/vault/${encodeURIComponent(activeSealSpec.connectorId)}/credentials`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            environment: 'SANDBOX_PAPER',
            credentials: fieldValues,
          }),
        }
      );
      const json = await safeParseJson<{
        success?: boolean;
        error?: string;
        metadata?: VaultMetadata;
        overview?: BrokerArchitectureOverview;
      }>(res);
      if (!res.ok || !json?.success) {
        setFeedback({
          type: 'ERROR',
          message: json?.error || `Failed to seal sandbox credentials (HTTP ${res.status}).`,
        });
        return;
      }
      if (json.overview) setOverview(json.overview);
      setFeedback({
        type: 'SUCCESS',
        message: `Sealed ${activeSealSpec.connectorId} SANDBOX_PAPER credentials (${json.metadata?.maskedHint ?? 'encrypted'}) under ${json.metadata?.keyVersion ?? 'v1'}.`,
      });
      setActiveSealSpec(null);
      setFieldValues({});
      onVaultChanged?.();
    } catch (err) {
      setFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Network error sealing credentials.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateKey = async (connectorId: string) => {
    setBusyId(`ROTATE:${connectorId}`);
    setFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/vault/${encodeURIComponent(connectorId)}/rotate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ environment: 'SANDBOX_PAPER' }),
        }
      );
      const json = await safeParseJson<{
        success?: boolean;
        error?: string;
        metadata?: VaultMetadata;
        overview?: BrokerArchitectureOverview;
      }>(res);
      if (!res.ok || !json?.success) {
        setFeedback({
          type: 'ERROR',
          message: json?.error || 'Key rotation failed.',
        });
        return;
      }
      if (json.overview) setOverview(json.overview);
      setFeedback({
        type: 'SUCCESS',
        message: `Rotated ${connectorId} vault encryption key to ${json.metadata?.keyVersion ?? 'next version'}.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeVault = async (connectorId: string) => {
    setBusyId(`REVOKE:${connectorId}`);
    setFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/vault/${encodeURIComponent(connectorId)}/credentials?environment=SANDBOX_PAPER`,
        { method: 'DELETE' }
      );
      const json = await safeParseJson<{
        success?: boolean;
        error?: string;
        overview?: BrokerArchitectureOverview;
      }>(res);
      if (!res.ok || !json?.success) {
        setFeedback({ type: 'ERROR', message: json?.error || 'Failed to revoke vault entry.' });
        return;
      }
      if (json.overview) setOverview(json.overview);
      setFeedback({
        type: 'SUCCESS',
        message: `Revoked & cryptographically wiped ${connectorId} SANDBOX_PAPER vault credentials.`,
      });
      onVaultChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyGuardian = async (spec: ConnectorSpec) => {
    setBusyId(`GUARDIAN:${spec.connectorId}`);
    setFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/brokers/vault/${encodeURIComponent(spec.connectorId)}/verify-guardian`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            environment: 'SANDBOX_PAPER',
            assetClass: spec.supportedAssetClasses[0],
            orderType: spec.supportedOrderTypes.includes('LIMIT')
              ? 'LIMIT'
              : spec.supportedOrderTypes[0],
            notionalUsd: 500,
          }),
        }
      );
      const json = await safeParseJson<
        GuardianPreflightResult & {
          success?: boolean;
          error?: string;
          overview?: BrokerArchitectureOverview;
        }
      >(res);
      if (!res.ok || !json?.success) {
        setFeedback({
          type: 'ERROR',
          message: json?.error || 'Risk Guardian pre-flight failed.',
        });
        return;
      }
      if (json.overview) setOverview(json.overview);
      setGuardianResult(json);
      setFeedback({
        type: json.authorized ? 'SUCCESS' : 'ERROR',
        message: `${spec.connectorId} Risk Guardian pre-flight: ${json.grantState} — ${json.reason}`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRegisterConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('REGISTER_CONNECTOR');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/brokers/registry/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectorId: newConnectorId,
          displayName: newDisplayName,
          protocol: newProtocol,
          supportedAssetClasses: newAssetClasses,
          supportedOrderTypes: newOrderTypes,
          supportsPostOnlyMakerOnly: newPostOnly,
          sandboxBaseUrl: newSandboxUrl,
          liveBaseUrl: newLiveUrl,
        }),
      });
      const json = await safeParseJson<{
        success?: boolean;
        error?: string;
        connector?: ConnectorSpec;
        overview?: BrokerArchitectureOverview;
      }>(res);
      if (!res.ok || !json?.success) {
        setFeedback({
          type: 'ERROR',
          message: json?.error || `Connector registration failed (HTTP ${res.status}).`,
        });
        return;
      }
      if (json.overview) setOverview(json.overview);
      setFeedback({
        type: 'SUCCESS',
        message: `Registered extensible connector #${json.connector?.integrationOrder} ${json.connector?.connectorId} (${json.connector?.displayName}).`,
      });
      setShowRegisterForm(false);
      setNewConnectorId('');
      setNewDisplayName('');
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !overview) {
    return (
      <div className="p-5 atlas-glass-panel rounded-xl text-xs font-mono text-slate-400">
        Loading Broker Credential Vault &amp; Capability Registry...
      </div>
    );
  }

  if (!overview) return null;

  return (
    <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-100">
              Broker Credential Vault, Capability Registry &amp; Environment Separation
            </h3>
          </div>
          <p className="text-[11px] font-mono text-slate-400 mt-1">
            Acquisition Priority: 01. Exness (Primary FX) · 02. Binance (Crypto) · 03. Interactive Brokers (Multi-Asset) · 04. OANDA (Additional FX) · Extensible
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`text-[11px] font-mono font-semibold ${
              overview.liveTradingEnabled ? 'text-emerald-400' : 'text-blue-300'
            }`}
          >
            {overview.liveTradingEnabled ? 'LIVE VAULT UNLOCKED' : 'LIVE CREDENTIALS LOCKED'}
          </span>
          <span className="text-slate-700 font-mono">·</span>
          <span className="text-[11px] font-mono text-slate-300 tabular-nums">
            {overview.summary.sandboxSealedCount}/{overview.summary.totalConnectors} Sandbox Sealed
          </span>
          <button
            type="button"
            onClick={() => setShowRegisterForm((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-[11px] font-mono text-slate-100 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-blue-400" />
            <span>Register Connector</span>
          </button>
          <button
            type="button"
            onClick={() => void loadArchitecture()}
            className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-[11px] font-mono text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Deferral Guard Banner */}
      <div className="p-3.5 rounded-xl border border-blue-500/30 bg-blue-500/10 flex items-start gap-2.5 text-xs font-mono text-blue-100">
        <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="font-semibold text-blue-200">
            Live Credential Deferral Enforced Across Binance &amp; All Brokers
          </div>
          <div className="text-[11px] text-blue-200/80">
            No live trading keys are generated or accepted in{' '}
            <code className="text-blue-100">LIVE_PRODUCTION</code> while{' '}
            <code className="text-blue-100">ATLAS_LIVE_TRADING_ENABLED !== &quot;true&quot;</code>.
            Every connector must pass Vault Encryption, Capability Registry, Environment Separation,
            and Risk Guardian ECDSA-P256 authorization in Sandbox/Testnet first.
          </div>
        </div>
      </div>

      {/* Exness MT5 Priority #1 Readiness Strip */}
      {overview.exnessReadiness && (
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-[11px] font-mono tabular-nums">
          <div className="p-3">
            <span className="text-slate-400 block">Exness MT5 Server</span>
            <span className="text-blue-300 font-semibold">
              {overview.exnessReadiness.serverCompatibility.serverName} ({overview.exnessReadiness.serverCompatibility.accountMode})
            </span>
          </div>
          <div className="p-3">
            <span className="text-slate-400 block">Session &amp; Rollover</span>
            <span className="text-slate-200 font-semibold">
              {overview.exnessReadiness.sessionWindow.statusLabel}
            </span>
          </div>
          <div className="p-3">
            <span className="text-slate-400 block">Margin / Stop-Out</span>
            <span className={overview.exnessReadiness.marginAndStopOut.health === 'HEALTHY' ? 'text-emerald-400 font-semibold' : 'text-blue-300 font-semibold'}>
              {overview.exnessReadiness.marginAndStopOut.health} (SO {overview.exnessReadiness.marginAndStopOut.stopOutLevelPct}%)
            </span>
          </div>
          <div className="p-3">
            <span className="text-slate-400 block">Specs &amp; Retcodes</span>
            <span className="text-slate-200">
              {overview.exnessReadiness.instrumentSpecsCount} Specs · 10010/10004/10019 Safe
            </span>
          </div>
          <div className="p-3">
            <span className="text-slate-400 block">Live Order Gate</span>
            <span className="text-blue-300 font-semibold">
              {overview.exnessReadiness.liveExecutionLocked ? 'READ-ONLY / LOCKED' : 'UNLOCKED'}
            </span>
          </div>
        </div>
      )}

      {/* Feedback */}
      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-mono flex items-center justify-between gap-2 ${
            feedback.type === 'SUCCESS'
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'SUCCESS' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Extensible Connector Registration Form */}
      {showRegisterForm && (
        <form
          onSubmit={handleRegisterConnector}
          className="p-4 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-xl space-y-3 text-xs font-mono"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-blue-300">
              <Layers className="w-4 h-4" />
              <span>Register Extensible Broker Connector</span>
            </div>
            <button
              type="button"
              onClick={() => setShowRegisterForm(false)}
              className="text-slate-400 hover:text-slate-200"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">Connector ID (e.g. KRAKEN)</span>
              <input
                type="text"
                required
                value={newConnectorId}
                onChange={(e) => setNewConnectorId(e.target.value)}
                placeholder="KRAKEN"
                className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-slate-100"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">Display Name</span>
              <input
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Kraken Pro Institutional"
                className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-slate-100"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">Transport Protocol</span>
              <input
                type="text"
                value={newProtocol}
                onChange={(e) => setNewProtocol(e.target.value)}
                className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-slate-100"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">Sandbox HTTPS / WSS Base URL</span>
              <input
                type="url"
                required
                value={newSandboxUrl}
                onChange={(e) => setNewSandboxUrl(e.target.value)}
                className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-slate-100"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">Live Production HTTPS / WSS Base URL</span>
              <input
                type="url"
                required
                value={newLiveUrl}
                onChange={(e) => setNewLiveUrl(e.target.value)}
                className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-slate-100"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[11px] text-slate-400 block">Policy</span>
              <label className="flex items-center gap-2 pt-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPostOnly}
                  onChange={(e) => setNewPostOnly(e.target.checked)}
                />
                <span>Require Maker-Only Post-Only in Live</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400">Asset Classes:</span>
              {ASSET_CLASS_OPTIONS.map((cls) => (
                <label key={cls} className="flex items-center gap-1 text-[11px] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newAssetClasses.includes(cls)}
                    onChange={(e) =>
                      setNewAssetClasses((prev) =>
                        e.target.checked ? [...prev, cls] : prev.filter((x) => x !== cls)
                      )
                    }
                  />
                  <span>{cls}</span>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400">Order Types:</span>
              {ORDER_TYPE_OPTIONS.map((ot) => (
                <label key={ot} className="flex items-center gap-1 text-[11px] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newOrderTypes.includes(ot)}
                    onChange={(e) =>
                      setNewOrderTypes((prev) =>
                        e.target.checked ? [...prev, ot] : prev.filter((x) => x !== ot)
                      )
                    }
                  />
                  <span>{ot}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyId === 'REGISTER_CONNECTOR'}
              className="atlas-btn-primary px-3.5 py-1.5 rounded-lg font-semibold whitespace-nowrap"
            >
              {busyId === 'REGISTER_CONNECTOR' ? 'Registering...' : 'Register Extensible Connector'}
            </button>
          </div>
        </form>
      )}

      {/* Priority Order & 4-Gate Readiness Table */}
      <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl bg-slate-500/[0.04]">
        <table className="w-full text-left text-[11px] font-mono">
          <thead>
            <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-slate-400 uppercase">
              <th className="py-2.5 px-3 whitespace-nowrap">Order</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Connector &amp; Role</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Capability Registry</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Credential Vault (AES-256-GCM)</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Environment Separation</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Risk Guardian</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
            {overview.connectors.map(({ spec, readiness, sandboxVault }) => {
              const isCore = spec.integrationOrder <= 4;
              return (
                <tr
                  key={spec.connectorId}
                  className={`hover:bg-blue-500/5 transition-colors ${isCore ? 'bg-slate-500/[0.04]' : ''}`}
                >
                  <td className="py-2.5 px-3 tabular-nums font-bold text-blue-300 whitespace-nowrap">
                    #{String(spec.integrationOrder).padStart(2, '0')}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-100">{spec.connectorId}</div>
                    <div className="text-[10px] text-slate-400">
                      {ROLE_LABELS[spec.integrationRole]} · {spec.shortTag}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="text-slate-200">{spec.supportedAssetClasses.join(', ')}</div>
                    <div className="text-[10px] text-slate-500">
                      {spec.protocol} · {spec.supportedOrderTypes.join('/')}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {sandboxVault ? (
                      <div>
                        <span className="text-emerald-400 font-semibold">
                          SANDBOX SEALED ({sandboxVault.keyVersion})
                        </span>
                        <div className="text-[10px] text-slate-400 truncate max-w-[200px]">
                          {sandboxVault.maskedHint}
                        </div>
                      </div>
                    ) : readiness.gates.credentialVault.passed ? (
                      <div>
                        <span className="text-blue-300 font-semibold">ENV SANDBOX ACTIVE</span>
                        <div className="text-[10px] text-slate-500">Server env credentials</div>
                      </div>
                    ) : (
                      <div>
                        <span className="text-slate-400">AWAITING SANDBOX KEY</span>
                        <div className="text-[10px] text-slate-500">Live keys locked</div>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="text-slate-200">
                      <span className="text-blue-300">PAPER_RESEARCH</span>
                      <span className="text-slate-600"> / </span>
                      <span className="text-blue-300">LIVE (LOCKED)</span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {readiness.gates.environmentSeparation.isolationVerified
                        ? 'Key-ring & AAD isolated'
                        : 'Isolation check pending'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={
                        readiness.gates.riskGuardianAuthorization.passed
                          ? 'text-emerald-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                      }
                    >
                      {readiness.gates.riskGuardianAuthorization.passed ? 'ECDSA ARMED' : 'HALTED'}
                    </span>
                    <div className="text-[10px] text-slate-500">
                      Max {spec.riskGuardianPolicy.maxDefaultLeverage}x
                      {spec.riskGuardianPolicy.makerOnlyRecommendedOrRequired
                        ? ' · Maker-Only'
                        : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openSealDrawer(spec)}
                        className="px-2 py-1 rounded-md bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/35 text-blue-200 text-[10px] transition-colors"
                      >
                        {sandboxVault ? 'Update Sandbox' : 'Seal Sandbox'}
                      </button>
                      {sandboxVault && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === `ROTATE:${spec.connectorId}`}
                            onClick={() => void handleRotateKey(spec.connectorId)}
                            title="Rotate AES-256-GCM DEK/KEK key version"
                            className="p-1.5 rounded-md atlas-glass-subnode text-slate-200"
                          >
                            <RotateCw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `REVOKE:${spec.connectorId}`}
                            onClick={() => void handleRevokeVault(spec.connectorId)}
                            title="Revoke & wipe sandbox vault entry"
                            className="p-1.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-200 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `GUARDIAN:${spec.connectorId}`}
                        onClick={() => void handleVerifyGuardian(spec)}
                        className="px-2 py-1 rounded-md atlas-glass-subnode text-slate-200 text-[10px] flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3 h-3 text-emerald-400" />
                        <span>
                          {busyId === `GUARDIAN:${spec.connectorId}` ? 'Checking...' : 'Guardian'}
                        </span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Inline Sandbox Vault Sealing Drawer */}
      {activeSealSpec && (
        <form
          onSubmit={handleSealSandbox}
          className="p-4 rounded-xl atlas-glass-panel-glow space-y-3 text-xs font-mono"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <div className="font-bold text-slate-100">
                Seal {activeSealSpec.displayName} Sandbox Credentials
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {activeSealSpec.riskGuardianPolicy.liveCredentialsDeferredNotice}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveSealSpec(null)}
              className="px-2.5 py-1 rounded-md atlas-glass-subnode text-slate-300 hover:text-white whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>

          {/* Environment Separation Selector (Live Locked) */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
            <div className="p-3 text-[11px]">
              <div className="font-semibold text-blue-200">
                Target: SANDBOX_PAPER (PAPER_RESEARCH Keyring)
              </div>
              <div className="text-slate-400 truncate mt-0.5">
                {activeSealSpec.sandboxEnvironment.baseUrl}
              </div>
            </div>
            <div className="p-3 text-[11px] opacity-80 flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-blue-300 flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>LIVE_PRODUCTION (Blocked / Deferred)</span>
                </div>
                <div className="text-slate-500 mt-0.5">
                  Disabled until ATLAS_LIVE_TRADING_ENABLED=&quot;true&quot;
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeSealSpec.credentialFields.map((field) => (
              <label key={field.key} className="space-y-1 block">
                <span className="text-[11px] text-slate-300">
                  {field.label} {field.required ? '*' : '(optional)'}
                </span>
                <input
                  type={field.secret ? 'password' : 'text'}
                  required={field.required}
                  autoComplete="off"
                  value={fieldValues[field.key] ?? ''}
                  onChange={(e) =>
                    setFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  placeholder={field.placeholder}
                  className="w-full px-2.5 py-1.5 rounded-md atlas-input"
                />
                <span className="text-[10px] text-slate-500 block">{field.hint}</span>
              </label>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <span className="text-[10px] text-slate-400">
              Secrets are encrypted with AES-256-GCM + AAD binding and never returned in API payloads.
            </span>
            <button
              type="submit"
              disabled={busyId === `SEAL:${activeSealSpec.connectorId}`}
              className="px-3.5 py-1.5 rounded-md atlas-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {busyId === `SEAL:${activeSealSpec.connectorId}`
                ? 'Sealing...'
                : 'Encrypt & Seal Sandbox Key'}
            </button>
          </div>
        </form>
      )}

      {/* Risk Guardian 8-Step Pre-Flight Inspection Result */}
      {guardianResult && (
        <div className="p-4 rounded-xl atlas-glass-panel space-y-3 text-xs font-mono">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              {guardianResult.authorized ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span className="font-bold text-slate-100">
                Risk Guardian 8-Step Pre-Flight · {guardianResult.connectorId} ({guardianResult.targetEnvironment})
              </span>
              <span
                className={
                  guardianResult.authorized ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'
                }
              >
                {guardianResult.grantState}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGuardianResult(null)}
              className="px-2.5 py-1 rounded-md atlas-glass-subnode text-slate-300 hover:text-white whitespace-nowrap shrink-0"
            >
              Close
            </button>
          </div>
          {guardianResult.authorizationPreview && (
            <div className="text-[11px] text-blue-300">
              Grant Preview: {guardianResult.authorizationPreview.authorizationId} · Alg:{' '}
              {guardianResult.authorizationPreview.signatureAlg} · Key:{' '}
              {guardianResult.authorizationPreview.keyId}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {guardianResult.steps.map((s) => (
              <div
                key={s.stepId}
                className={`p-2.5 rounded-lg border text-[10px] ${
                  s.passed
                    ? 'border-emerald-500/25 bg-emerald-500/[0.04] text-slate-300'
                    : 'border-rose-500/40 bg-rose-500/[0.06] text-rose-200'
                }`}
              >
                <div className="font-semibold flex items-center justify-between gap-2">
                  <span>
                    {s.stepNumber}. {s.label}
                  </span>
                  <span className={s.passed ? 'text-emerald-400 shrink-0' : 'text-rose-400 shrink-0'}>
                    {s.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
                <div className="text-slate-400 mt-1 line-clamp-2">{s.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Environment Isolation Cryptographic Self-Test Strip */}
      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
        {overview.isolationSelfTest.checks.map((chk) => (
          <div
            key={chk.checkId}
            className="p-3 text-[10px] font-mono space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-200 font-semibold truncate">{chk.label}</span>
              <span className={chk.passed ? 'text-emerald-400 shrink-0' : 'text-rose-400 shrink-0'}>
                {chk.passed ? 'VERIFIED' : 'FAILED'}
              </span>
            </div>
            <div className="text-slate-400">{chk.detail}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
