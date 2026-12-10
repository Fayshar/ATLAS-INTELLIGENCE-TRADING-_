import React, { useEffect, useState } from 'react';
import { AuditRecord } from '../types/atlas';
import { DEFAULT_FEATURE_FLAGS, FeatureFlagsMap } from '../lib/atlasPersistence';
import {
  ProductionReadinessReport,
  SloTelemetrySnapshot,
} from '../domain/productionValidation';
import { useAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  CANONICAL_SPEC_ROLES,
  OperatorRole,
  ROLE_DISPLAY_LABELS,
} from '../domain/authSecurity';
import {
  AUTONOMY_LEVEL_ORDER,
  MAS_MODULE_CATALOG,
  type AdminActionType,
  type AutonomyLevel,
  type MasGovernanceState,
  type MasModuleDescriptor,
  type MasModuleId,
} from '../domain/masGovernance';
import { Phase3ReadinessPanel } from './Phase3ReadinessPanel';
import { ReadinessProgrammePanel } from './ReadinessProgrammePanel';
import { DashboardEvolutionHubView } from './DashboardEvolutionHubView';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import type { DashboardSpec } from '../domain/dashboardRegistry';
import type { MarketAsset } from '../types/atlas';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileText,
  Key,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  ToggleLeft,
  ToggleRight,
  XCircle,
} from 'lucide-react';

interface SystemAdminProps {
  auditLogs: AuditRecord[];
  auditChainValid?: boolean | null;
  auditVerifiedCount?: number;
  featureFlags?: FeatureFlagsMap;
  onToggleFeatureFlag?: (flag: keyof FeatureFlagsMap) => void;
  productionReport?: ProductionReadinessReport | null;
  sloTelemetry?: SloTelemetrySnapshot | null;
  onRunProductionSuite?: () => Promise<void>;
  onRefreshReadiness?: () => Promise<void>;
  assets?: MarketAsset[];
  selectedAsset?: MarketAsset;
  onSelectDashboard?: (spec: DashboardSpec) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

interface ManagedUserRow {
  uid: string;
  email: string;
  displayName: string;
  role: OperatorRole;
  roleLabel: string;
  mfaEnabled: boolean;
  lastLoginIso: string | null;
}

interface GatewayRoutePolicyRow {
  routeKey: string;
  upstream: 'FASTAPI_LOCAL' | 'CONTROL_PLANE';
  upstreamPath: string;
  allowedMethods: string[];
  requiredPermission: string;
  requiresStepUpMfa: boolean;
  description: string;
}

interface GatewayStatusPayload {
  gatewayMode: string;
  fastApiSidecarReachable: boolean;
  liveOrderSubmissionEnabled: boolean;
  securityControls: Record<string, string>;
  metrics: {
    authorizedDispatches: number;
    deniedRbacCount: number;
    deniedMfaCount: number;
    blockedUnsafeRouteCount: number;
  };
  routes: GatewayRoutePolicyRow[];
}

type ConsoleSectionTab =
  | 'GOVERNANCE'
  | 'READINESS'
  | 'ACCESS_FLAGS'
  | 'AUDIT_SAGA'
  | 'CAPABILITY_REGISTRY';

const CONSOLE_TABS: Array<{ id: ConsoleSectionTab; label: string }> = [
  { id: 'GOVERNANCE', label: 'Autonomy & MAS' },
  { id: 'READINESS', label: 'Validation & Readiness' },
  { id: 'ACCESS_FLAGS', label: 'Identity & Flags' },
  { id: 'AUDIT_SAGA', label: 'Audit & Saga Trail' },
  { id: 'CAPABILITY_REGISTRY', label: 'Capability Registry' },
];

export const SystemAdmin: React.FC<SystemAdminProps> = ({
  auditLogs,
  auditChainValid = null,
  auditVerifiedCount = 0,
  featureFlags: controlledFlags,
  onToggleFeatureFlag,
  productionReport,
  sloTelemetry,
  onRunProductionSuite,
  onRefreshReadiness,
  assets = INITIAL_ASSETS,
  selectedAsset,
  onSelectDashboard,
  subViewTrigger = null,
}) => {
  const { user, operatorRole, roleLabel, mfaEnabled, authProvider, openAuthModal, refreshSession } =
    useAuth();
  const [activeSection, setActiveSection] = useState<ConsoleSectionTab>('GOVERNANCE');

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (
      key === 'GOVERNANCE' ||
      key === 'READINESS' ||
      key === 'ACCESS_FLAGS' ||
      key === 'AUDIT_SAGA' ||
      key === 'CAPABILITY_REGISTRY'
    ) {
      setActiveSection(key);
    }
  }, [subViewTrigger]);
  const [phase3RefreshSeq, setPhase3RefreshSeq] = useState(0);
  const [runningSuite, setRunningSuite] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [localFlags, setLocalFlags] = useState<FeatureFlagsMap>(DEFAULT_FEATURE_FLAGS);
  const [managedUsers, setManagedUsers] = useState<ManagedUserRow[]>([]);
  const [rbacMessage, setRbacMessage] = useState<string | null>(null);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState<string>('');

  const [masState, setMasState] = useState<MasGovernanceState | null>(null);
  const [masModules, setMasModules] = useState<readonly MasModuleDescriptor[]>(MAS_MODULE_CATALOG);
  const [masFeedback, setMasFeedback] = useState<string | null>(null);
  const [masBusy, setMasBusy] = useState(false);
  const [autonomyDraft, setAutonomyDraft] = useState<AutonomyLevel>('L0_SHADOW_PAPER');
  const [masTotpCode, setMasTotpCode] = useState('');
  const [actionModule, setActionModule] = useState<MasModuleId>('GOVERNANCE_POLICY');
  const [actionType, setActionType] = useState<AdminActionType>('POLICY_CHANGE');
  const [actionSummary, setActionSummary] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusPayload | null>(null);
  const [gatewayLoading, setGatewayLoading] = useState(false);

  const featureFlags = controlledFlags ?? localFlags;

  const isOwner = (operatorRole === 'OWNER' || operatorRole === 'MASTER_ADMIN') && Boolean(user);

  const loadMasOverview = async () => {
    if (!user) {
      setMasState(null);
      return;
    }
    try {
      const res = await authorizedFetch('/api/mas/overview');
      if (!res.ok) return;
      const data = await safeParseJson<{
        success?: boolean;
        state?: MasGovernanceState;
        modules?: MasModuleDescriptor[];
      }>(res);
      if (data.success && data.state) {
        setMasState(data.state);
        setAutonomyDraft(data.state.autonomyLevel);
      }
      if (Array.isArray(data.modules)) {
        setMasModules(data.modules);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const loadManagedUsers = async () => {
    if (!isOwner) {
      setManagedUsers([]);
      return;
    }
    try {
      const res = await authorizedFetch('/api/auth/users');
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (data.success && Array.isArray(data.users)) {
        setManagedUsers(data.users);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const loadGatewayStatus = async () => {
    if (!user) {
      setGatewayStatus(null);
      return;
    }
    setGatewayLoading(true);
    try {
      const res = await authorizedFetch('/api/gateway/status');
      if (!res.ok) return;
      const data = await safeParseJson<{ success?: boolean } & Partial<GatewayStatusPayload>>(res);
      if (data.success && Array.isArray(data.routes)) {
        setGatewayStatus({
          gatewayMode: data.gatewayMode ?? 'CLOUD_STANDALONE_CONTROL_PLANE',
          fastApiSidecarReachable: Boolean(data.fastApiSidecarReachable),
          liveOrderSubmissionEnabled: Boolean(data.liveOrderSubmissionEnabled),
          securityControls: data.securityControls ?? {},
          metrics: data.metrics ?? {
            authorizedDispatches: 0,
            deniedRbacCount: 0,
            deniedMfaCount: 0,
            blockedUnsafeRouteCount: 0,
          },
          routes: data.routes,
        });
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setGatewayLoading(false);
    }
  };

  useEffect(() => {
    void loadManagedUsers();
    void loadMasOverview();
    void loadGatewayStatus();
  }, [isOwner, user?.uid]);

  const handleApplyAutonomy = async () => {
    setMasBusy(true);
    setMasFeedback(null);
    try {
      const totpTrimmed = masTotpCode.trim();
      const res = await authorizedFetch('/api/mas/autonomy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetLevel: autonomyDraft,
          liveTradingRequested: false,
          ...(totpTrimmed ? { totpCode: totpTrimmed } : {}),
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        state?: MasGovernanceState;
        reason?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setMasFeedback(data.reason || data.error || 'Autonomy update blocked.');
        return;
      }
      if (data.state) setMasState(data.state);
      setMasFeedback(`Autonomy updated to ${autonomyDraft} with Paper/Shadow lock preserved.`);
    } catch (err: unknown) {
      setMasFeedback(err instanceof Error ? err.message : 'Autonomy update failed.');
    } finally {
      setMasBusy(false);
    }
  };

  const handleProposeAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionSummary.trim()) return;
    setMasBusy(true);
    setMasFeedback(null);
    try {
      const res = await authorizedFetch('/api/mas/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleId: actionModule,
          actionType,
          summary: actionSummary.trim(),
          payload: {},
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        state?: MasGovernanceState;
        action?: { actionId: string };
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setMasFeedback(data.reason || 'Failed to propose MAS administrative action.');
        return;
      }
      if (data.state) setMasState(data.state);
      setActionSummary('');
      setMasFeedback(`Proposed ${data.action?.actionId} for independent maker-checker review.`);
    } catch (err: unknown) {
      setMasFeedback(err instanceof Error ? err.message : 'Action proposal error.');
    } finally {
      setMasBusy(false);
    }
  };

  const handleReviewAction = async (actionId: string, decision: 'APPROVE' | 'REJECT') => {
    setMasBusy(true);
    setMasFeedback(null);
    try {
      const totpTrimmed = masTotpCode.trim();
      const res = await authorizedFetch(`/api/mas/actions/${encodeURIComponent(actionId)}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          ...(totpTrimmed ? { totpCode: totpTrimmed } : {}),
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        state?: MasGovernanceState;
        reason?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setMasFeedback(data.reason || data.error || 'Action review rejected.');
        return;
      }
      if (data.state) setMasState(data.state);
      setMasFeedback(`${actionId} ${decision === 'APPROVE' ? 'approved and executed' : 'rejected'}.`);
    } catch (err: unknown) {
      setMasFeedback(err instanceof Error ? err.message : 'Action review error.');
    } finally {
      setMasBusy(false);
    }
  };

  const handleChangeUserRole = async (uid: string, nextRole: OperatorRole) => {
    setUpdatingUid(uid);
    setRbacMessage(null);
    try {
      const res = await authorizedFetch(`/api/auth/users/${encodeURIComponent(uid)}/role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setRbacMessage(data.reason || data.error || 'Failed to update operator role.');
        return;
      }
      setManagedUsers((prev) => prev.map((u) => (u.uid === uid ? data.user : u)));
      setRbacMessage(`Updated ${data.user.email} to ${ROLE_DISPLAY_LABELS[nextRole]}.`);
      await refreshSession();
    } catch (err: unknown) {
      setRbacMessage(err instanceof Error ? err.message : 'Role update failed.');
    } finally {
      setUpdatingUid(null);
    }
  };

  const toggleFlag = (flag: keyof FeatureFlagsMap) => {
    if (onToggleFeatureFlag) {
      onToggleFeatureFlag(flag);
    } else {
      setLocalFlags((prev) => ({ ...prev, [flag]: !prev[flag] }));
    }
  };

  const sagaSteps = [
    { step: '01', name: 'Express API Ingestion & Token Verify', status: 'COMPLETED', latency: '0.4ms' },
    { step: '02', name: 'Rate Limiter Token Bucket Deduct', status: 'COMPLETED', latency: '0.1ms' },
    { step: '03', name: 'Saga State Initialization', status: 'COMPLETED', latency: '0.6ms' },
    { step: '04', name: 'Pre-Trade Risk Guardian Audit', status: 'COMPLETED', latency: '0.28ms' },
    { step: '05', name: 'OMS Child Order Slice Routing', status: 'COMPLETED', latency: '0.38ms' },
    { step: '06', name: 'Exchange Execution & Fill Callback', status: 'COMPLETED', latency: '12.4ms' },
    { step: '07', name: 'Ledger Balance Reconcile & Audit Hash', status: 'COMPLETED', latency: '0.8ms' },
  ];

  const normalizedAuditQuery = auditSearch.trim().toLowerCase();
  const filteredAuditLogs = auditLogs.filter((log) => {
    if (!normalizedAuditQuery) return true;
    return `${log.id} ${log.actor} ${log.action} ${log.details} ${log.plane}`
      .toLowerCase()
      .includes(normalizedAuditQuery);
  });

  return (
    <div className="space-y-6">
      {/* Control Plane Header & Segmented Console Switcher */}
      <div className="p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Cpu className="w-5 h-5 text-cyan-400 shrink-0" />
              <h1 className="text-lg font-bold tracking-tight text-slate-100">
                Control Plane &amp; System Governance
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Autonomy governance, production validation gates, role-based access control, feature flags, and tamper-evident audit lineage.
            </p>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400 tabular-nums">
            <span>
              WebSockets:{' '}
              <strong className="text-emerald-400">
                {sloTelemetry?.wsClientsCount ?? 1} connected
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Uptime:{' '}
              <strong className="text-slate-200">
                {sloTelemetry ? `${sloTelemetry.uptimeSec}s` : 'Live'}
              </strong>
            </span>
          </div>
        </div>

        {/* Segmented Console Sub-Tabs */}
        <div
          role="tablist"
          aria-label="Control plane sections"
          className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md overflow-x-auto"
        >
          {CONSOLE_TABS.map((tab) => {
            const isSelected = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSection(tab.id)}
                className={`px-3.5 py-2 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-slate-800 text-cyan-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: Autonomy Ladder & Master Administration System (MAS) */}
      {activeSection === 'GOVERNANCE' && (
        <div className="p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-100">
                  Master Administration System · 10 Governance Modules &amp; Autonomy Ladder
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {masState
                  ? `Owner: ${masState.masterAdmin.fullName} (${masState.masterAdmin.email}) · ${masState.masterAdmin.timezone} · Config v${masState.configVersions[0]?.versionNumber ?? 1}`
                  : 'Sign in with MAS Governance Read permissions to inspect the autonomy ladder, maker-checker queue, and versioned configuration ledger.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadMasOverview()}
              className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-md bg-slate-950 border border-slate-700 hover:border-cyan-500 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Sync Governance</span>
            </button>
          </div>

          {masFeedback && (
            <div className="p-3 rounded-md bg-slate-950 border border-cyan-800/70 text-xs font-mono text-cyan-300">
              {masFeedback}
            </div>
          )}

          {!masState ? (
            <div className="py-10 text-center space-y-3 border border-slate-800/80 rounded-lg bg-slate-950/40">
              <p className="text-sm font-semibold text-slate-200">
                Governance controls require an authenticated operator session
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Sign in with Owner or Master Admin credentials to modify the L0–L5 autonomy level or review maker-checker actions.
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => openAuthModal(user ? 'SECURITY' : 'SIGN_IN')}
                  className="px-4 py-2 min-h-[38px] rounded-md bg-cyan-600 hover:bg-cyan-500 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {user ? 'Review Session Security' : 'Sign In to Manage Governance'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Autonomy Ladder + Maker-Checker Action Queue */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs font-mono">
                <div className="lg:col-span-5 space-y-3 border-b lg:border-b-0 lg:border-r border-slate-800 pb-5 lg:pb-0 lg:pr-6">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200 font-sans text-sm">
                      L0–L5 Autonomy Ladder
                    </span>
                    <span className="text-emerald-400 font-semibold">
                      {masState.autonomyLevel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {AUTONOMY_LEVEL_ORDER.map((lvl) => {
                      const isLiveTier =
                        lvl === 'L3_SUPERVISED_LIVE' ||
                        lvl === 'L4_BOUNDED_AUTO_LIVE' ||
                        lvl === 'L5_FULL_AUTONOMOUS';
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setAutonomyDraft(lvl)}
                          className={`px-2.5 py-2 rounded-md border text-left text-[11px] transition-colors ${
                            autonomyDraft === lvl
                              ? 'bg-cyan-950/60 border-cyan-500 text-cyan-200 font-semibold'
                              : isLiveTier
                              ? 'bg-slate-950/50 border-slate-800 text-slate-500'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {lvl.replace(/_/g, ' ')}
                          {isLiveTier ? ' (Locked)' : ''}
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1 pt-1 font-sans">
                    <label htmlFor="mas-stepup-totp" className="block text-[11px] text-slate-400">
                      6-digit TOTP Authenticator Code (required for enrolled step-up actions)
                    </label>
                    <input
                      id="mas-stepup-totp"
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={masTotpCode}
                      onChange={(e) => setMasTotpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-2.5 py-1.5 rounded-md bg-slate-950 border border-slate-700 text-xs font-mono text-slate-100"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      Phase 2 ceiling: L3–L5 blocked server-side
                    </span>
                    <button
                      type="button"
                      disabled={masBusy}
                      onClick={() => void handleApplyAutonomy()}
                      className="px-3.5 py-1.5 min-h-[36px] rounded-md bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      Apply Level
                    </button>
                  </div>
                </div>

                {/* Maker-Checker Administrative Action Queue */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-200 font-sans text-sm">
                      Maker-Checker Action Queue ({masState.actions.length})
                    </span>
                    <span className="text-[11px] text-slate-400 font-sans">
                      Enrolled TOTP MFA verified server-side
                    </span>
                  </div>

                  <form onSubmit={handleProposeAction} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      value={actionModule}
                      onChange={(e) => setActionModule(e.target.value as MasModuleId)}
                      aria-label="MAS governance module"
                      className="sm:col-span-4 px-2.5 py-2 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      {masModules.map((m) => (
                        <option key={m.moduleId} value={m.moduleId}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                    <select
                      value={actionType}
                      onChange={(e) => setActionType(e.target.value as AdminActionType)}
                      aria-label="Action type"
                      className="sm:col-span-3 px-2.5 py-2 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-200"
                    >
                      <option value="POLICY_CHANGE">POLICY_CHANGE</option>
                      <option value="SYSTEM_CONFIG_UPDATE">SYSTEM_CONFIG_UPDATE</option>
                      <option value="SECURITY_GOVERNANCE">SECURITY_GOVERNANCE</option>
                      <option value="AUTONOMY_CHANGE">AUTONOMY_CHANGE</option>
                      <option value="INTEGRATION_CHANGE">INTEGRATION_CHANGE</option>
                      <option value="RECOVERY_DRILL">RECOVERY_DRILL</option>
                    </select>
                    <input
                      type="text"
                      value={actionSummary}
                      onChange={(e) => setActionSummary(e.target.value)}
                      placeholder="Describe governance action..."
                      className="sm:col-span-3 px-2.5 py-2 rounded-md bg-slate-950 border border-slate-700 text-xs text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={masBusy || actionSummary.trim().length < 5}
                      className="sm:col-span-2 px-3 py-2 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-cyan-300 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      Propose
                    </button>
                  </form>

                  <div className="border border-slate-800 rounded-md divide-y divide-slate-800/80 max-h-56 overflow-y-auto bg-slate-950/50">
                    {masState.actions.slice(0, 6).map((act) => (
                      <div
                        key={act.actionId}
                        className="px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-200 font-semibold truncate">
                            {act.actionId} · {act.actionType}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {act.summary} · {act.requesterEmail}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {act.status === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                disabled={masBusy}
                                onClick={() => void handleReviewAction(act.actionId, 'APPROVE')}
                                className="px-2.5 py-1 rounded bg-emerald-950 border border-emerald-700 text-emerald-300 hover:bg-emerald-900/50 text-[11px] font-semibold whitespace-nowrap"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={masBusy}
                                onClick={() => void handleReviewAction(act.actionId, 'REJECT')}
                                className="px-2.5 py-1 rounded bg-rose-950 border border-rose-700 text-rose-300 hover:bg-rose-900/50 text-[11px] font-semibold whitespace-nowrap"
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <span
                              className={`text-[11px] font-semibold ${
                                act.status === 'EXECUTED'
                                  ? 'text-emerald-400'
                                  : act.status === 'REJECTED'
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                              }`}
                            >
                              {act.status}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 10 Canonical MAS Modules + Configuration Version Ledger */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 border-t border-slate-800 text-xs font-mono">
                <div className="lg:col-span-7 border border-slate-800 rounded-md divide-y divide-slate-800/80 bg-slate-950/40">
                  <div className="px-3.5 py-2.5 font-sans font-semibold text-slate-200 bg-slate-900/60">
                    Canonical Governance Modules ({masModules.length})
                  </div>
                  {masModules.map((mod) => (
                    <div key={mod.moduleId} className="px-3.5 py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-slate-100 font-semibold font-sans">{mod.title}</span>
                        <span className="text-[11px] text-slate-400">
                          {mod.requiresDualControl ? 'Dual Control' : 'Single'} ·{' '}
                          {mod.requiresStepUpMfa ? 'Step-Up MFA' : 'Standard MFA'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-sans">{mod.responsibility}</div>
                    </div>
                  ))}
                </div>

                <div className="lg:col-span-5 border border-slate-800 rounded-md divide-y divide-slate-800/80 bg-slate-950/40 self-start">
                  <div className="px-3.5 py-2.5 font-sans font-semibold text-slate-200 bg-slate-900/60">
                    Configuration Version Ledger ({masState.configVersions.length})
                  </div>
                  {masState.configVersions.slice(0, 6).map((cfg) => (
                    <div key={cfg.configId} className="px-3.5 py-2.5 space-y-0.5 tabular-nums">
                      <div className="flex items-center justify-between text-slate-200 font-semibold">
                        <span>
                          v{cfg.versionNumber} · {cfg.configId}
                        </span>
                        <span className="text-cyan-300">{cfg.settings.autonomyLevel}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-sans">{cfg.summary}</div>
                      <div className="text-[10px] text-slate-500">
                        Max cR: {(cfg.settings.maxCostRatio * 100).toFixed(0)}% · Kelly Cap:{' '}
                        {cfg.settings.fractionalKellyCap}x · SHA: {cfg.checksumSha256.slice(0, 14)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: Production Validation & Phase 3 Readiness */}
      {activeSection === 'READINESS' && (
        <div className="space-y-6">
          <ReadinessProgrammePanel
            onProgrammeUpdated={() => {
              setPhase3RefreshSeq((prev) => prev + 1);
              if (onRefreshReadiness) {
                void onRefreshReadiness();
              }
            }}
          />

          <div className="p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h2 className="text-sm font-bold text-slate-100">
                    Production Validation &amp; Certification Gate
                  </h2>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  10-gate institutional readiness audit across infrastructure, data quality, quant drift, risk guardrails, broker adapters, and non-destructive chaos drills.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {onRefreshReadiness && (
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={async () => {
                      setRefreshing(true);
                      try {
                        await onRefreshReadiness();
                      } finally {
                        setRefreshing(false);
                      }
                    }}
                    className="px-3.5 py-2 min-h-[36px] text-xs font-medium rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Re-evaluate</span>
                  </button>
                )}

                {onRunProductionSuite && (
                  <button
                    type="button"
                    disabled={runningSuite}
                    onClick={async () => {
                      setRunningSuite(true);
                      try {
                        await onRunProductionSuite();
                      } finally {
                        setRunningSuite(false);
                      }
                    }}
                    className="px-4 py-2 min-h-[36px] text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {runningSuite ? 'Running Chaos Suite...' : 'Run Validation & Chaos Drills'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {productionReport ? (
              <div className="space-y-5">
                {/* Summary Strip */}
                <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60 font-mono text-xs tabular-nums">
                  <div className="p-3.5">
                    <span className="text-[11px] text-slate-500 block font-sans">Certification Verdict</span>
                    <span
                      className={`text-sm font-bold ${
                        productionReport.overallStatus === 'CERTIFIED_READY'
                          ? 'text-emerald-400'
                          : productionReport.overallStatus === 'DEGRADED_REVIEW'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {productionReport.overallStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-[11px] text-slate-500 block font-sans">Readiness Coverage</span>
                    <span className="text-sm font-bold text-cyan-300">
                      {productionReport.readinessScorePct}%
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-[11px] text-slate-500 block font-sans">Passed Gates</span>
                    <span className="text-sm font-bold text-emerald-400">
                      {productionReport.passedCount} / {productionReport.checks.length}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-[11px] text-slate-500 block font-sans">Warnings / Failures</span>
                    <span className="text-sm font-bold text-slate-200">
                      <span className="text-amber-300">{productionReport.warnCount}W</span>
                      {' / '}
                      <span className={productionReport.failCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                        {productionReport.failCount}F
                      </span>
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-[11px] text-slate-500 block font-sans">Evaluated At</span>
                    <span className="text-xs font-semibold text-slate-200">
                      {new Date(productionReport.evaluatedAtIso).toLocaleTimeString()}
                    </span>
                  </div>
                </div>

                {/* 10-Gate Readiness Table */}
                <div className="overflow-x-auto border border-slate-800 rounded-md">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="text-slate-400 bg-slate-950/80 border-b border-slate-800 font-sans">
                        <th className="py-2.5 px-3 font-medium">Gate</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Observed</th>
                        <th className="py-2.5 px-3 font-medium">Threshold &amp; Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 tabular-nums">
                      {productionReport.checks.map((chk) => {
                        const isPass = chk.status === 'PASS';
                        const isWarn = chk.status === 'WARN';
                        return (
                          <tr key={chk.id} className="hover:bg-slate-900/70">
                            <td className="py-2.5 px-3 font-sans font-semibold text-slate-100">
                              <span className="inline-flex items-center gap-2">
                                {isPass ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                ) : isWarn ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                )}
                                <span>{chk.name}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`font-bold ${
                                  isPass
                                    ? 'text-emerald-400'
                                    : isWarn
                                    ? 'text-amber-300'
                                    : 'text-rose-400'
                                }`}
                              >
                                {chk.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">{chk.observed}</td>
                            <td className="py-2.5 px-3 text-slate-400 font-sans">
                              <span>{chk.threshold}</span>
                              {!isPass && (
                                <span className="text-amber-200 block text-[11px] mt-0.5">
                                  Action: {chk.remediation}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Chaos & Invariant Drills */}
                <div className="border border-slate-800 rounded-md divide-y divide-slate-800/70 bg-slate-950/40 text-xs font-mono">
                  <div className="px-4 py-2.5 flex items-center justify-between bg-slate-900/60">
                    <span className="font-sans font-semibold text-slate-200">
                      Automated Chaos &amp; Invariant Verification Suite
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {productionReport.chaosDrills.length === 0
                        ? 'Awaiting execution'
                        : `${productionReport.chaosDrills.filter((d) => d.passed).length}/${productionReport.chaosDrills.length} passed`}
                    </span>
                  </div>

                  {productionReport.chaosDrills.length === 0 ? (
                    <div className="px-4 py-6 text-center text-slate-400 font-sans">
                      Run the validation &amp; chaos drill suite to verify price-collar quarantine, kill-switch pre-trade vetoes, broker timeout halts, and rate-limiter backpressure.
                    </div>
                  ) : (
                    productionReport.chaosDrills.map((drill) => (
                      <div
                        key={drill.drillId}
                        className="px-4 py-2.5 flex items-center justify-between gap-4 flex-wrap"
                      >
                        <div>
                          <div className="font-sans font-semibold text-slate-100">{drill.title}</div>
                          <div className="text-[11px] text-slate-400 font-sans">{drill.assertion}</div>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            drill.passed ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {drill.passed ? `PASS · ${drill.durationMs}ms` : 'FAIL'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs font-mono text-slate-500">
                Loading live production readiness telemetry...
              </div>
            )}
          </div>

          {/* Phase 3 — Production Readiness Gates A-F, KMS DR, Runbooks, Uganda Signoff & ADR */}
          <Phase3ReadinessPanel refreshSignal={phase3RefreshSeq} />
        </div>
      )}

      {/* SECTION 3: Identity, RBAC & Dynamic Feature Flags */}
      {activeSection === 'ACCESS_FLAGS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Dynamic Feature Flags (5 cols) */}
          <div className="lg:col-span-5 p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-cyan-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-100">Dynamic Feature Flags</h2>
              </div>
              <span className="text-xs text-slate-400">Live propagation</span>
            </div>

            <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-md bg-slate-950/40 text-xs font-mono">
              {Object.entries(featureFlags).map(([key, enabled]) => (
                <div key={key} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-slate-200 font-semibold truncate">{key}</span>
                  <button
                    type="button"
                    onClick={() => toggleFlag(key as keyof FeatureFlagsMap)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      enabled
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/80'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {enabled ? (
                      <ToggleRight className="w-4 h-4 shrink-0" />
                    ) : (
                      <ToggleLeft className="w-4 h-4 shrink-0" />
                    )}
                    <span>{enabled ? 'Enabled' : 'Disabled'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Identity & Access RBAC (7 cols) */}
          <div className="lg:col-span-7 p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-100">Identity, RBAC &amp; MFA</h2>
              </div>
              <button
                type="button"
                onClick={() => openAuthModal(user ? 'SECURITY' : 'SIGN_IN')}
                className="text-xs font-medium text-cyan-400 hover:underline whitespace-nowrap shrink-0"
              >
                {user ? 'Configure TOTP MFA' : 'Sign In / Register'}
              </button>
            </div>

            <div className="border border-slate-800 rounded-md divide-y divide-slate-800/80 bg-slate-950/40 text-xs font-mono">
              <div className="px-3.5 py-2.5 flex justify-between items-center gap-2">
                <span className="text-slate-400 font-sans">Active Operator</span>
                <span className="text-slate-100 font-semibold truncate">
                  {user ? user.email || user.displayName : 'Unauthenticated Read-Only'}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex justify-between items-center gap-2">
                <span className="text-slate-400 font-sans">Assigned Role</span>
                <span className="text-cyan-400 font-bold">
                  {user ? `${roleLabel} (${operatorRole})` : 'Guest (Read-Only)'}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex justify-between items-center gap-2">
                <span className="text-slate-400 font-sans">MFA Posture</span>
                <span
                  className={`font-semibold ${
                    mfaEnabled || authProvider === 'firebase' ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {mfaEnabled
                    ? 'TOTP MFA Enrolled & Verified'
                    : authProvider === 'firebase'
                    ? 'Google Auth Verified'
                    : user
                    ? 'Not Enrolled'
                    : 'Sign In Required'}
                </span>
              </div>
            </div>

            {rbacMessage && (
              <div className="p-2.5 rounded-md bg-slate-950 border border-slate-700 text-xs font-mono text-cyan-300">
                {rbacMessage}
              </div>
            )}

            {isOwner ? (
              <div className="space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between text-slate-400 font-sans">
                  <span>Registered Local Operators ({managedUsers.length})</span>
                  <button
                    type="button"
                    onClick={() => void loadManagedUsers()}
                    className="text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    Refresh
                  </button>
                </div>
                {managedUsers.length === 0 ? (
                  <div className="p-3 bg-slate-950/60 rounded-md border border-slate-800 text-slate-400 font-sans">
                    No local password accounts registered yet (Google Sign-In operators manage roles via Firebase profile).
                  </div>
                ) : (
                  <div className="border border-slate-800 rounded-md divide-y divide-slate-800/80 bg-slate-950/40">
                    {managedUsers.map((u) => (
                      <div
                        key={u.uid}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-200 font-semibold truncate font-sans">
                            {u.displayName} · <span className="text-slate-400 font-mono">{u.email}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            MFA: {u.mfaEnabled ? 'TOTP Active' : 'Disabled'}
                          </div>
                        </div>
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.role}
                          disabled={
                            updatingUid === u.uid ||
                            (u.role === 'OWNER' &&
                              managedUsers.filter((m) => m.role === 'OWNER').length <= 1)
                          }
                          onChange={(e) =>
                            void handleChangeUserRole(u.uid, e.target.value as OperatorRole)
                          }
                          className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-xs text-cyan-300 font-mono disabled:opacity-60"
                        >
                          {CANONICAL_SPEC_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_DISPLAY_LABELS[r]} ({r})
                            </option>
                          ))}
                          <option value="RISK_OFFICER">Risk Officer (RISK_OFFICER)</option>
                          <option value="QUANT_ANALYST">Analyst (QUANT_ANALYST)</option>
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="border border-slate-800 rounded-md divide-y divide-slate-800/80 bg-slate-950/40 text-xs">
                {[
                  { role: 'Owner / Developer', scope: 'Full administration, kill switch reset, operator role governance' },
                  { role: 'Trader', scope: 'Order routing, paper OMS execution, risk limit adjustments' },
                  { role: 'Risk Officer', scope: 'Kill switch reset, stress testing, live broker authorization' },
                  { role: 'Analyst', scope: 'Read portfolio telemetry, strategy backtesting, alpha weights' },
                ].map((r) => (
                  <div key={r.role} className="px-3.5 py-2.5 flex items-center justify-between gap-4 flex-wrap">
                    <span className="text-slate-200 font-semibold">{r.role}</span>
                    <span className="text-slate-400">{r.scope}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* FastAPI Control Plane Gateway & RBAC/MFA Matrix (12 cols) */}
          <div className="lg:col-span-12 p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-100">
                    FastAPI Control Plane Gateway &amp; RBAC/MFA Routing Matrix
                  </h2>
                  <p className="text-xs text-slate-400">
                    Allowlisted reverse-proxy policy catalog, signed gateway assertions, and RFC 6238 TOTP step-up enforcement.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadGatewayStatus()}
                disabled={!user || gatewayLoading}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md bg-slate-950 border border-slate-700 hover:border-cyan-500 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${gatewayLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Gateway</span>
              </button>
            </div>

            {!user ? (
              <div className="py-6 text-center space-y-2 border border-slate-800/80 rounded-md bg-slate-950/40">
                <p className="text-xs font-semibold text-slate-200">
                  Sign in to inspect authenticated gateway policies and live route assertions
                </p>
                <button
                  type="button"
                  onClick={() => openAuthModal('SIGN_IN')}
                  className="px-3.5 py-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 text-slate-950 text-xs font-semibold"
                >
                  Sign In
                </button>
              </div>
            ) : !gatewayStatus ? (
              <div className="py-6 text-center text-xs font-mono text-slate-400">
                Loading control plane gateway routing policies...
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-800 border border-slate-800 rounded-md bg-slate-950/60 text-xs font-mono tabular-nums">
                  <div className="p-3">
                    <span className="text-[11px] text-slate-500 block font-sans">Gateway Mode</span>
                    <span className="text-cyan-300 font-semibold">
                      {gatewayStatus.fastApiSidecarReachable
                        ? 'FastAPI Sidecar Active'
                        : 'Cloud Control Plane'}
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-[11px] text-slate-500 block font-sans">Allowlisted Routes</span>
                    <span className="text-slate-100 font-bold">{gatewayStatus.routes.length}</span>
                  </div>
                  <div className="p-3">
                    <span className="text-[11px] text-slate-500 block font-sans">Authorized Dispatches</span>
                    <span className="text-emerald-400 font-bold">
                      {gatewayStatus.metrics.authorizedDispatches}
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-[11px] text-slate-500 block font-sans">RBAC / MFA Denials</span>
                    <span className="text-amber-300 font-bold">
                      {gatewayStatus.metrics.deniedRbacCount} / {gatewayStatus.metrics.deniedMfaCount}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] font-mono">
                  {Object.entries(gatewayStatus.securityControls).map(([k, v]) => (
                    <div
                      key={k}
                      className="px-3 py-2 rounded-md border border-slate-800 bg-slate-950/50 space-y-0.5"
                    >
                      <div className="text-slate-500 uppercase tracking-wider">{k}</div>
                      <div className="text-slate-200 font-sans">{v}</div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-md max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-slate-400 font-sans">
                      <tr>
                        <th className="py-2 px-3 font-medium">Route Key</th>
                        <th className="py-2 px-3 font-medium">Upstream</th>
                        <th className="py-2 px-3 font-medium">Methods</th>
                        <th className="py-2 px-3 font-medium">Required Permission</th>
                        <th className="py-2 px-3 font-medium">Step-Up MFA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {gatewayStatus.routes.map((route) => (
                        <tr key={route.routeKey} className="hover:bg-slate-900/70">
                          <td className="py-2 px-3 text-cyan-300 font-semibold">{route.routeKey}</td>
                          <td className="py-2 px-3 text-slate-400">{route.upstream}</td>
                          <td className="py-2 px-3 text-slate-300">{route.allowedMethods.join(', ')}</td>
                          <td className="py-2 px-3 text-emerald-300">{route.requiredPermission}</td>
                          <td className="py-2 px-3">
                            <span
                              className={
                                route.requiresStepUpMfa
                                  ? 'text-amber-300 font-semibold'
                                  : 'text-slate-500'
                              }
                            >
                              {route.requiresStepUpMfa ? 'TOTP Required' : 'Session Auth'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: Audit Lineage, Saga Orchestrator & Broker Telemetry */}
      {activeSection === 'AUDIT_SAGA' && (
        <div className="space-y-6">
          {/* Distributed Saga Workflow & Infrastructure Telemetry */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Saga Workflow Steps (7 cols) */}
            <div className="lg:col-span-7 p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                  <h2 className="text-sm font-bold text-slate-100">
                    Workflow Orchestrator (Saga Coordinator)
                  </h2>
                </div>
                <span className="text-xs font-mono text-emerald-400">2PC Atomic Commit</span>
              </div>

              <div className="overflow-x-auto border border-slate-800 rounded-md">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="text-slate-400 bg-slate-950/80 border-b border-slate-800 font-sans">
                      <th className="py-2 px-3 font-medium">Step</th>
                      <th className="py-2 px-3 font-medium">Stage</th>
                      <th className="py-2 px-3 font-medium text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 tabular-nums">
                    {sagaSteps.map((step) => (
                      <tr key={step.step} className="hover:bg-slate-900/70">
                        <td className="py-2 px-3 text-slate-400">{step.step}</td>
                        <td className="py-2 px-3 text-slate-200 font-sans font-medium">{step.name}</td>
                        <td className="py-2 px-3 text-right text-emerald-400">{step.latency}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Durable Broker & Token Bucket Rate Limiter (5 cols) */}
            <div className="lg:col-span-5 p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h2 className="text-sm font-bold text-slate-100">
                  Event Bus &amp; Rate Limiter
                </h2>
                <span className="text-xs font-mono text-cyan-400 tabular-nums">
                  {(sloTelemetry?.rateLimitTokens ?? 1000).toLocaleString()} /{' '}
                  {(sloTelemetry?.rateLimitCapacity ?? 1000).toLocaleString()} tokens
                </span>
              </div>

              <div className="w-full bg-slate-800 h-2 rounded overflow-hidden">
                <div
                  className="bg-cyan-400 h-full rounded"
                  style={{
                    width: `${
                      sloTelemetry && sloTelemetry.rateLimitCapacity > 0
                        ? Math.round(
                            (sloTelemetry.rateLimitTokens / sloTelemetry.rateLimitCapacity) * 100
                          )
                        : 100
                    }%`,
                  }}
                />
              </div>

              <div className="border border-slate-800 rounded-md divide-y divide-slate-800/70 bg-slate-950/40 text-xs font-mono tabular-nums">
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-400 font-sans">Kafka / NATS Partitions</span>
                  <span className="text-slate-200 font-semibold">24 partitions (RF 3)</span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-400 font-sans">Consumer Lag P95</span>
                  <span className="text-emerald-400 font-semibold">
                    {(sloTelemetry?.kafkaLagMs ?? 1.4).toFixed(1)}ms
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-400 font-sans">Token Refill Rate</span>
                  <span className="text-slate-200 font-semibold">+200 / sec</span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-400 font-sans">Gateway P99 Latency</span>
                  <span className="text-slate-200 font-semibold">
                    {(sloTelemetry?.gatewayP99Ms ?? 1.8).toFixed(2)}ms
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-400 font-sans">429 Backpressure Events</span>
                  <span
                    className={`font-semibold ${
                      (sloTelemetry?.throttledRequests ?? 0) === 0
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {sloTelemetry?.throttledRequests ?? 0} throttles
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Audit Lineage & Provenance */}
          <div className="p-5 bg-slate-900/50 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-100">
                  Audit, Provenance &amp; Lineage Trail
                </h2>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <span
                  className={`text-xs font-mono font-semibold tabular-nums ${
                    auditChainValid === true
                      ? 'text-emerald-400'
                      : auditChainValid === false
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {auditChainValid === true
                    ? `SHA-256 Chain Verified (${auditVerifiedCount} records)`
                    : auditChainValid === false
                    ? 'Audit chain integrity alert'
                    : 'SHA-256 Chained Ledger'}
                </span>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter audit trail by record ID, actor, action, or details..."
                aria-label="Filter audit trail"
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-slate-800 rounded-md bg-slate-950/40">
                <p className="text-sm font-semibold text-slate-200">No matching audit records</p>
                <p className="text-xs text-slate-400">Clear your filter query to inspect the complete provenance log.</p>
                {auditSearch && (
                  <button
                    type="button"
                    onClick={() => setAuditSearch('')}
                    className="mt-2 px-3.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-800 rounded-md">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="text-slate-400 bg-slate-950/80 border-b border-slate-800 font-sans">
                      <th className="py-2.5 px-3 font-medium">Record ID</th>
                      <th className="py-2.5 px-3 font-medium">Time</th>
                      <th className="py-2.5 px-3 font-medium">Plane</th>
                      <th className="py-2.5 px-3 font-medium">Actor</th>
                      <th className="py-2.5 px-3 font-medium">Action</th>
                      <th className="py-2.5 px-3 font-medium">Details</th>
                      <th className="py-2.5 px-3 font-medium">Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-900/70">
                        <td className="py-2.5 px-3 text-slate-400">{log.id}</td>
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{log.timestamp}</td>
                        <td className="py-2.5 px-3 text-cyan-400">{log.plane.split('_')[0]}</td>
                        <td className="py-2.5 px-3 text-slate-200 font-semibold">{log.actor}</td>
                        <td className="py-2.5 px-3 text-amber-300">{log.action}</td>
                        <td className="py-2.5 px-3 text-slate-300 font-sans truncate max-w-xs">{log.details}</td>
                        <td className="py-2.5 px-3 text-slate-500">{log.hash}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 5: Migrated Unified Capability & Telemetry Registry */}
      {activeSection === 'CAPABILITY_REGISTRY' && (
        <DashboardEvolutionHubView
          assets={assets}
          selectedAsset={selectedAsset ?? assets[0] ?? INITIAL_ASSETS[0]}
          onSelectDashboard={onSelectDashboard ?? (() => {})}
        />
      )}
    </div>
  );
};
