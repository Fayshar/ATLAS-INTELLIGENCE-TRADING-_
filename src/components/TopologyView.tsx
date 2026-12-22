import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskTab } from '../types/atlas';
import type {
  ControlTowerSnapshotPayload,
  EventTrace,
  FailureSimulationResult,
  InterventionAuditRecord,
  InvestigationRequest,
  NodeHealthState,
  ScopedKpiMetric,
  ServiceHealthSnapshot,
} from '../domain/architectureGovernanceContracts';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { PipelineArchitectureCanvas } from './PipelineArchitectureCanvas';
import { VsieIntelligenceWorkspace } from './vsie/VsieIntelligenceWorkspace';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  GitBranch,
  Layers,
  Lock,
  Network,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  Zap,
} from 'lucide-react';

interface TopologyViewProps {
  onNavigateTab: (tab: DeskTab) => void;
  killSwitchActive: boolean;
  onTriggerSimulatedCycle: () => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
}

type ControlTowerTab =
  | 'VSIE_GRAPH'
  | 'TOPOLOGY_PLANES'
  | 'CONTINUOUS_LOOP'
  | 'VENUE_MATRIX'
  | 'EVENT_TRACE_SIM'
  | 'INTERVENTIONS';

type NodeFilterState = 'ALL' | 'NOMINAL' | 'DEGRADED' | 'CRITICAL' | 'UNKNOWN';
type VenueFilterState = 'ALL' | 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED';

interface InterventionEntry {
  status: number;
  record: InterventionAuditRecord;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function stateTextColor(state: NodeHealthState | string): string {
  switch (state) {
    case 'NOMINAL':
    case 'CONNECTED':
    case 'GREEN':
    case 'ARMED':
    case 'APPLIED':
      return 'text-[var(--status-green)]';
    case 'DEGRADED':
    case 'WARNING':
    case 'CONNECTING':
    case 'AMBER':
    case 'UNKNOWN':
      return 'text-[var(--status-amber)]';
    case 'CRITICAL':
    case 'HALTED':
    case 'CIRCUIT_TRIPPED':
    case 'DISCONNECTED':
    case 'AUTH_FAILED':
    case 'RED':
    case 'TRIGGERED':
    case 'RECOVERY_REQUIRED':
    case 'REJECTED_PROHIBITED':
    case 'REJECTED_UNAUTHORIZED':
    case 'REJECTED_INVALID':
      return 'text-[var(--status-red)]';
    default:
      return 'text-[var(--text-secondary)]';
  }
}

function stateSvgFill(state: NodeHealthState | string): string {
  switch (state) {
    case 'NOMINAL':
    case 'CONNECTED':
    case 'GREEN':
    case 'ARMED':
      return 'fill-emerald-500';
    case 'DEGRADED':
    case 'WARNING':
    case 'CONNECTING':
    case 'AMBER':
    case 'UNKNOWN':
      return 'fill-amber-500';
    case 'CRITICAL':
    case 'HALTED':
    case 'CIRCUIT_TRIPPED':
    case 'DISCONNECTED':
    case 'AUTH_FAILED':
    case 'RED':
    case 'TRIGGERED':
    case 'RECOVERY_REQUIRED':
      return 'fill-rose-500';
    default:
      return 'fill-slate-500';
  }
}

function stateDotClass(state: NodeHealthState | string): string {
  switch (state) {
    case 'NOMINAL':
    case 'CONNECTED':
    case 'GREEN':
    case 'ARMED':
      return 'bg-[var(--status-green)]';
    case 'DEGRADED':
    case 'WARNING':
    case 'CONNECTING':
    case 'AMBER':
      return 'bg-[var(--status-amber)]';
    case 'CRITICAL':
    case 'HALTED':
    case 'CIRCUIT_TRIPPED':
    case 'DISCONNECTED':
    case 'AUTH_FAILED':
    case 'RED':
    case 'TRIGGERED':
    case 'RECOVERY_REQUIRED':
      return 'bg-[var(--status-red)]';
    default:
      return 'bg-[var(--text-muted)]';
  }
}

function matchesNodeFilter(state: NodeHealthState, filter: NodeFilterState): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'NOMINAL') return state === 'NOMINAL';
  if (filter === 'DEGRADED') return state === 'DEGRADED';
  if (filter === 'CRITICAL') {
    return state === 'CRITICAL' || state === 'HALTED' || state === 'CIRCUIT_TRIPPED';
  }
  return state === 'UNKNOWN';
}

function matchesVenueFilter(state: string, filter: VenueFilterState): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'CONNECTED') return state === 'CONNECTED';
  if (filter === 'DEGRADED') return state === 'DEGRADED' || state === 'CONNECTING';
  return state === 'DISCONNECTED' || state === 'AUTH_FAILED' || state === 'UNKNOWN';
}

export const TopologyView: React.FC<TopologyViewProps> = ({
  onNavigateTab,
  killSwitchActive,
  onTriggerSimulatedCycle,
  onOpenInvestigation,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [snapshot, setSnapshot] = useState<ControlTowerSnapshotPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<ControlTowerTab>('VSIE_GRAPH');
  const [showPipelineCanvas, setShowPipelineCanvas] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  const [selectedKpi, setSelectedKpi] = useState<ScopedKpiMetric | null>(null);
  const [selectedDimensionId, setSelectedDimensionId] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<ServiceHealthSnapshot | null>(null);

  const [nodeSearch, setNodeSearch] = useState<string>('');
  const [nodeFilter, setNodeFilter] = useState<NodeFilterState>('ALL');
  const [venueFilter, setVenueFilter] = useState<VenueFilterState>('ALL');

  const [corrQuery, setCorrQuery] = useState<string>('');
  const [eventTrace, setEventTrace] = useState<EventTrace | null>(null);
  const [traceBusy, setTraceBusy] = useState<boolean>(false);

  const [simTargetId, setSimTargetId] = useState<string>('P4_RISK_GUARDIAN');
  const [simResult, setSimResult] = useState<FailureSimulationResult | null>(null);
  const [simBusy, setSimBusy] = useState<boolean>(false);

  const [sessionInterventions, setSessionInterventions] = useState<InterventionEntry[]>([]);
  const [interventionBusy, setInterventionBusy] = useState<boolean>(false);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/architecture/control-tower');
      const json = await safeParseJson<{ success?: boolean; controlTower?: ControlTowerSnapshotPayload }>(res);
      if (!res.ok || !json?.controlTower) {
        throw new Error('Failed to load Architecture Topology telemetry.');
      }
      const next = json.controlTower;
      setSnapshot(next);
      setSelectedNode((prev) =>
        prev ? next.nodes.find((n) => n.nodeId === prev.nodeId) ?? next.nodes[0] ?? null : next.nodes[0] ?? null
      );
      setSelectedKpi((prev) =>
        prev ? next.kpis.find((k) => k.id === prev.id) ?? next.kpis[0] ?? null : next.kpis[0] ?? null
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Control Tower probe error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const loadTrace = async (corrId?: string) => {
    setTraceBusy(true);
    try {
      const q = (corrId ?? corrQuery).trim();
      const res = await fetch(`/api/architecture/event-trace${q ? `?correlationId=${encodeURIComponent(q)}` : ''}`);
      const json = await safeParseJson<{ success?: boolean; trace?: EventTrace }>(res);
      if (json?.trace) {
        setEventTrace(json.trace);
        if (!q && json.trace.correlationId) setCorrQuery(json.trace.correlationId);
      }
    } finally {
      setTraceBusy(false);
    }
  };

  const runFailureSimulation = async (nodeId: string) => {
    setSimTargetId(nodeId);
    setSimBusy(true);
    try {
      const res = await fetch('/api/architecture/simulate-failure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetNodeId: nodeId, faultState: 'CRITICAL' }),
      });
      const json = await safeParseJson<{ success?: boolean; simulation?: FailureSimulationResult }>(res);
      if (json?.simulation) setSimResult(json.simulation);
    } finally {
      setSimBusy(false);
    }
  };

  const triggerIntervention = async (actionType: string, targetId = 'GLOBAL') => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setInterventionBusy(true);
    try {
      const res = await authorizedFetch('/api/architecture/interventions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionType, targetId, reason: 'Operator Control Tower Action' }),
      });
      const json = await safeParseJson<{ success?: boolean; record?: InterventionAuditRecord }>(res);
      if (json?.record) {
        setSessionInterventions((prev) => [{ status: res.status, record: json.record! }, ...prev].slice(0, 12));
        await loadSnapshot();
      }
    } finally {
      setInterventionBusy(false);
    }
  };

  const handleCopyBrief = async () => {
    if (!snapshot) return;
    const connectedMd = snapshot.venues.filter((v) => v.marketDataState === 'CONNECTED').length;
    const nominalNodes = snapshot.nodes.filter((n) => n.healthState === 'NOMINAL').length;
    const lines = [
      'ATLAS — Architecture Topology Snapshot',
      `Aggregate Health: ${snapshot.healthSummary.overallColor} (${snapshot.healthSummary.weightedScorePct}%)`,
      `Safety Controls: KS=${killSwitchActive ? 'TRIGGERED' : snapshot.safetyControls.killSwitchState} · LiveLock=${snapshot.safetyControls.liveLockFlag} · Mode=${snapshot.safetyControls.operatingMode}`,
      `Planes & Nodes: ${snapshot.planes.length} planes · ${nominalNodes}/${snapshot.nodes.length} nominal nodes`,
      `Venues: ${connectedMd}/${snapshot.venues.length} MD connected`,
      `Loop Cycles: ${snapshot.executionLoop.cycleCount} · Stalled=${String(snapshot.executionLoop.stalled)}`,
      `As Of: ${snapshot.generatedAtUtc}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      setCopiedSummary(false);
    }
  };

  const filteredNodes = useMemo(() => {
    if (!snapshot) return [];
    const q = nodeSearch.trim().toLowerCase();
    return snapshot.nodes.filter((node) => {
      if (!matchesNodeFilter(node.healthState, nodeFilter)) return false;
      if (!q) return true;
      return (
        node.name.toLowerCase().includes(q) ||
        node.nodeId.toLowerCase().includes(q) ||
        node.planeLabel.toLowerCase().includes(q) ||
        node.sourcePath.toLowerCase().includes(q)
      );
    });
  }, [snapshot, nodeSearch, nodeFilter]);

  const filteredVenues = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.venues.filter(
      (v) => matchesVenueFilter(v.marketDataState, venueFilter) || matchesVenueFilter(v.executionState, venueFilter)
    );
  }, [snapshot, venueFilter]);

  const venueStats = useMemo(() => {
    if (!snapshot) return { mdConnected: 0, exConnected: 0, avgLatency: null as number | null, maxLatency: 1 };
    const mdConnected = snapshot.venues.filter((v) => v.marketDataState === 'CONNECTED').length;
    const exConnected = snapshot.venues.filter((v) => v.executionState === 'CONNECTED').length;
    const probedLatencies = snapshot.venues
      .map((v) => v.mdLatencyMs)
      .filter((lat): lat is number => lat !== null && Number.isFinite(lat));
    const avgLatency =
      probedLatencies.length > 0
        ? Math.round(probedLatencies.reduce((sum, n) => sum + n, 0) / probedLatencies.length)
        : null;
    const maxLatency = Math.max(1, ...probedLatencies);
    return { mdConnected, exConnected, avgLatency, maxLatency };
  }, [snapshot]);

  const simCounts = useMemo(() => {
    if (!simResult) return { critical: 0, degraded: 0, other: 0 };
    let critical = 0;
    let degraded = 0;
    let other = 0;
    for (const item of simResult.impactedNodes) {
      if (item.resultingState === 'CRITICAL' || item.resultingState === 'HALTED' || item.resultingState === 'CIRCUIT_TRIPPED') {
        critical++;
      } else if (item.resultingState === 'DEGRADED') {
        degraded++;
      } else {
        other++;
      }
    }
    return { critical, degraded, other };
  }, [simResult]);

  const combinedInterventions = useMemo(() => {
    const serverItems: InterventionEntry[] = (snapshot?.recentInterventions ?? []).map((record) => ({
      status: record.status === 'APPLIED' ? 200 : 403,
      record,
    }));
    const seen = new Set(sessionInterventions.map((i) => i.record.interventionId));
    return [...sessionInterventions, ...serverItems.filter((i) => !seen.has(i.record.interventionId))].slice(0, 12);
  }, [sessionInterventions, snapshot?.recentInterventions]);

  const selectedDimension =
    snapshot?.healthSummary.dimensions.find((d) => d.dimensionId === selectedDimensionId) ?? null;

  const nominalNodesCount = snapshot?.nodes.filter((n) => n.healthState === 'NOMINAL').length ?? 0;

  const selectNodeById = (nodeId: string) => {
    const found = snapshot?.nodes.find((n) => n.nodeId === nodeId);
    if (found) setSelectedNode(found);
  };

  if (loading && !snapshot) {
    return (
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 flex items-center gap-3 font-mono text-xs text-[var(--text-secondary)]">
        <RefreshCw className="w-4 h-4 text-[var(--accent-cyan)] animate-spin shrink-0" />
        <span>Probing 7-plane topology, venue feeds, and live telemetry contracts...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Executive Header & Functional Safety Control Strip */}
      <section
        aria-label="Architecture Topology Command Header"
        className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 shadow-[0_14px_34px_-22px_rgba(0,0,0,0.65)]"
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 border-b border-[var(--border-subtle)] pb-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 flex items-center justify-center shrink-0 mt-0.5">
              <Layers className="w-4 h-4 text-[var(--accent-cyan)]" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="font-display text-[15px] sm:text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)] leading-tight">
                  Architecture Topology
                </h1>
                {snapshot && (
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('TOPOLOGY_PLANES')}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                      snapshot.healthSummary.overallColor === 'GREEN'
                        ? 'border-[var(--status-green)]/35 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                        : snapshot.healthSummary.overallColor === 'RED'
                          ? 'border-[var(--status-red)]/45 bg-[var(--status-red)]/10 text-[var(--status-red)]'
                          : 'border-[var(--status-amber)]/40 bg-[var(--status-amber)]/10 text-[var(--status-amber)]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${stateDotClass(snapshot.healthSummary.overallColor)}`} />
                    <span>
                      {snapshot.healthSummary.overallColor} · {snapshot.healthSummary.weightedScorePct}%
                    </span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Live probed control planes, dependency graph, MD/EX venue matrix, event traces &amp; isolated fault propagation.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setShowPipelineCanvas((prev) => !prev)}
              aria-expanded={showPipelineCanvas}
              className={`px-2.5 py-1.5 rounded-lg border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                showPipelineCanvas
                  ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <Workflow className="w-3.5 h-3.5 shrink-0" />
              <span>Pipeline Diagram</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyBrief()}
              disabled={!snapshot}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
                  <span className="text-[var(--status-green)]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copy Brief</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onTriggerSimulatedCycle}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-blue)] text-[var(--text-primary)] inline-flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 text-[var(--accent-blue)] shrink-0" />
              <span>Cycle Probe</span>
            </button>

            <button
              type="button"
              onClick={() => void loadSnapshot()}
              className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Re-Probe</span>
            </button>
          </div>
        </div>

        {/* 6 Clickable Safety & Authority Indicators */}
        {snapshot && (
          <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2 font-mono text-[11px] tabular-nums">
            <button
              type="button"
              onClick={() => onNavigateTab('ALERT_CONSOLE')}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                killSwitchActive || snapshot.safetyControls.killSwitchState !== 'ARMED'
                  ? 'atlas-critical-node bg-[var(--status-red)]/6'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">1. Kill Switch</div>
              <div
                className={`mt-0.5 font-semibold flex items-center gap-1.5 ${
                  killSwitchActive || snapshot.safetyControls.killSwitchState !== 'ARMED'
                    ? 'text-[var(--status-red)]'
                    : 'text-[var(--status-green)]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    killSwitchActive || snapshot.safetyControls.killSwitchState !== 'ARMED'
                      ? 'bg-[var(--status-red)]'
                      : 'bg-[var(--status-green)]'
                  }`}
                />
                <span className="truncate">
                  {killSwitchActive ? 'TRIGGERED' : snapshot.safetyControls.killSwitchState}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('INTERVENTIONS')}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] p-2.5 text-left transition-colors"
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">2. Live Lock</div>
              <div className="mt-0.5 text-[var(--status-green)] font-semibold flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                <span className="truncate">HARD-LOCKED</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('SYSTEM_ADMIN')}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] p-2.5 text-left transition-colors"
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">3. Operating Mode</div>
              <div className="mt-0.5 text-[var(--accent-cyan)] font-semibold truncate">
                {snapshot.safetyControls.operatingMode}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('RISK_CAPITAL')}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] p-2.5 text-left transition-colors"
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">4. Risk Guardian</div>
              <div className={`mt-0.5 font-semibold truncate ${stateTextColor(snapshot.safetyControls.riskGuardianStatus)}`}>
                {snapshot.safetyControls.riskGuardianStatus}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('EXECUTION_DESK')}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] p-2.5 text-left transition-colors"
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">5. Exec Gateway</div>
              <div className={`mt-0.5 font-semibold truncate ${stateTextColor(snapshot.safetyControls.executionGatewayStatus)}`}>
                {snapshot.safetyControls.executionGatewayStatus}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('BROKER_DASHBOARD')}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] p-2.5 text-left transition-colors"
            >
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">6. Reconciliation</div>
              <div className={`mt-0.5 font-semibold truncate ${stateTextColor(snapshot.safetyControls.reconciliationStatus)}`}>
                {snapshot.safetyControls.reconciliationStatus} ({snapshot.safetyControls.uncertainOrdersCount})
              </div>
            </button>
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="rounded-[10px] border border-[var(--status-red)]/45 bg-[var(--status-red)]/10 px-4 py-3 text-xs font-mono text-[var(--status-red)] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="px-2.5 py-1 rounded border border-[var(--status-red)]/40 hover:bg-[var(--status-red)]/15 text-[11px] font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Optional Collapsible 6-Stage Pipeline Diagram */}
      {snapshot && showPipelineCanvas && (
        <PipelineArchitectureCanvas
          activeTab="TOPOLOGY"
          onNavigateTab={onNavigateTab}
          onOpenInvestigation={onOpenInvestigation}
          defaultCollapsed={false}
          title="Live 6-Stage Pipeline, Closed-Loop Retraining & Observability Bus"
          telemetry={{
            connectedBrokersCount: venueStats.mdConnected,
            totalBrokersCount: snapshot.venues.length,
            autopilotCycles: snapshot.executionLoop.cycleCount,
            overallHealthState: `${snapshot.healthSummary.overallColor} (${snapshot.healthSummary.weightedScorePct}%)`,
            killSwitchState: killSwitchActive ? 'TRIGGERED' : snapshot.safetyControls.killSwitchState,
            operatingMode: snapshot.safetyControls.operatingMode,
          }}
        />
      )}

      {snapshot && (
        <>
          {/* Weighted 8-Dimension Health Matrix & Scoped KPI Strip */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* 8-Dimension Weighted Health Card */}
            <section className="xl:col-span-7 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <Activity className={`w-3.5 h-3.5 ${stateTextColor(snapshot.healthSummary.overallColor)}`} />
                  <span className="font-semibold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                    8-Dimension Health Matrix
                  </span>
                  {snapshot.healthSummary.overrideTriggered && (
                    <span className="text-[10px] text-[var(--status-amber)] font-medium">
                      · Override: {snapshot.healthSummary.overrideReason}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                  {snapshot.generatedAtUtc.replace('T', ' ').slice(0, 19)} UTC
                </span>
              </div>

              {/* Overall Weighted Progress Bar */}
              <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
                <rect x="0" y="0" width="100" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
                <rect
                  x="0"
                  y="0"
                  width={clampPct(snapshot.healthSummary.weightedScorePct)}
                  height="4"
                  className={stateSvgFill(snapshot.healthSummary.overallColor)}
                />
              </svg>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                {snapshot.healthSummary.dimensions.map((dim) => {
                  const active = selectedDimensionId === dim.dimensionId;
                  return (
                    <button
                      key={dim.dimensionId}
                      type="button"
                      onClick={() => setSelectedDimensionId(active ? null : dim.dimensionId)}
                      className={`rounded-lg border p-2.5 text-left space-y-1.5 transition-colors ${
                        active
                          ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/8'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] text-[var(--text-secondary)] truncate">{dim.label}</span>
                        <span className="text-[9px] text-[var(--text-muted)] shrink-0">{dim.weightPct}%w</span>
                      </div>
                      <div className={`text-[13px] font-semibold leading-none ${stateTextColor(dim.state)}`}>
                        {dim.score}%
                      </div>
                      <svg viewBox="0 0 100 3" preserveAspectRatio="none" className="w-full h-1 rounded-full overflow-hidden">
                        <rect x="0" y="0" width="100" height="3" className="fill-slate-300/50 dark:fill-slate-800" />
                        <rect x="0" y="0" width={clampPct(dim.score)} height="3" className={stateSvgFill(dim.state)} />
                      </svg>
                    </button>
                  );
                })}
              </div>

              {selectedDimension && (
                <div className="rounded-lg border border-[var(--accent-cyan)]/30 bg-[var(--bg-shell)] px-3 py-2 font-mono text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[var(--text-secondary)]">
                    <span className="text-[var(--text-primary)] font-semibold">{selectedDimension.label}:</span>{' '}
                    {selectedDimension.reason}
                  </div>
                  <span className="text-[10px] text-[var(--accent-cyan)] shrink-0">
                    {selectedDimension.evidenceClassification}
                  </span>
                </div>
              )}
            </section>

            {/* Scoped Telemetry KPIs Card */}
            <section className="xl:col-span-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="font-semibold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                  Scoped Telemetry KPIs
                </span>
                <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                  {nominalNodesCount}/{snapshot.nodes.length} nodes nominal
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono tabular-nums">
                {snapshot.kpis.slice(0, 6).map((kpi) => {
                  const isSelected = selectedKpi?.id === kpi.id;
                  return (
                    <button
                      key={kpi.id}
                      type="button"
                      onClick={() => setSelectedKpi(kpi)}
                      className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/8'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[var(--text-secondary)] truncate">{kpi.label}</span>
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stateDotClass(kpi.status)}`} />
                      </div>
                      <div className="text-[15px] font-semibold text-[var(--text-primary)] mt-1 leading-tight">
                        {kpi.value !== null ? `${kpi.value} ${kpi.unit}` : 'UNMEASURED'}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                        {kpi.measurementScope} · N={kpi.sampleCount}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedKpi && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 font-mono text-[10px] text-[var(--text-secondary)] space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[var(--accent-cyan)] font-semibold">{selectedKpi.label}</span>
                    <span className="text-[var(--text-muted)]">{selectedKpi.classification}</span>
                  </div>
                  <div className="truncate">
                    {selectedKpi.sourceServiceId} · {selectedKpi.measurementWindow} · {selectedKpi.detail}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Navigation Sub-Tab Bar */}
          <div
            role="tablist"
            aria-label="Architecture Topology Views"
            className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] overflow-x-auto font-mono text-[11px]"
          >
            {(
              [
                { id: 'VSIE_GRAPH', label: 'VSIE Graph', icon: Network, count: null },
                { id: 'TOPOLOGY_PLANES', label: '7-Plane Map', icon: Layers, count: snapshot.nodes.length },
                { id: 'CONTINUOUS_LOOP', label: 'Execution Loop', icon: GitBranch, count: snapshot.executionLoop.stages.length },
                { id: 'VENUE_MATRIX', label: 'Venues MD/EX', icon: Server, count: snapshot.venues.length },
                { id: 'EVENT_TRACE_SIM', label: 'Traces & Fault Sim', icon: Zap, count: null },
                { id: 'INTERVENTIONS', label: 'Security & Grants', icon: ShieldCheck, count: combinedInterventions.length || null },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => {
                    setActiveSubTab(tab.id);
                    if (tab.id === 'EVENT_TRACE_SIM' && !eventTrace) void loadTrace();
                  }}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                    active
                      ? 'atlas-nav-active text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span className="text-[10px] text-[var(--text-muted)] tabular-nums">{tab.count}</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Tab 1: VSIE Intelligence Graph */}
          {activeSubTab === 'VSIE_GRAPH' && (
            <VsieIntelligenceWorkspace onNavigateTab={onNavigateTab} />
          )}

          {/* Tab 2: 7-Plane Map & Node Inspector */}
          {activeSubTab === 'TOPOLOGY_PLANES' && (
            <div className="space-y-3">
              {/* Functional Search & Health Filter Bar */}
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 flex flex-wrap items-center justify-between gap-2.5 font-mono text-[11px]">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={nodeSearch}
                    onChange={(e) => setNodeSearch(e.target.value)}
                    placeholder="Filter planes, node IDs, or source files..."
                    className="atlas-input w-full pl-8 pr-3 py-1.5 rounded-lg text-[11px]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(['ALL', 'NOMINAL', 'DEGRADED', 'CRITICAL', 'UNKNOWN'] as const).map((state) => (
                    <button
                      key={state}
                      type="button"
                      onClick={() => setNodeFilter(state)}
                      className={`px-2 py-1 rounded border text-[10px] transition-colors ${
                        nodeFilter === state
                          ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] font-semibold'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {state}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 space-y-3">
                  {snapshot.planes.map((plane) => {
                    const planeNodes = filteredNodes.filter((n) => n.planeId === plane.planeId);
                    if (planeNodes.length === 0 && (nodeSearch.trim() || nodeFilter !== 'ALL')) return null;
                    return (
                      <div
                        key={plane.planeId}
                        className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${stateDotClass(plane.state)}`} />
                            <span className="font-semibold text-[var(--text-primary)] truncate">{plane.title}</span>
                          </div>
                          <span className={`font-semibold text-[10px] shrink-0 ${stateTextColor(plane.state)}`}>
                            {plane.state} · {plane.summary}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {planeNodes.map((node) => {
                            const isSelected = selectedNode?.nodeId === node.nodeId;
                            return (
                              <button
                                key={node.nodeId}
                                type="button"
                                onClick={() => setSelectedNode(node)}
                                className={`rounded-lg border p-3 text-left font-mono text-[11px] transition-colors ${
                                  isSelected
                                    ? 'border-[var(--accent-cyan)] bg-[var(--accent-cyan)]/10'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--text-primary)] truncate">
                                    {node.name}
                                  </span>
                                  <span className={`text-[10px] font-semibold shrink-0 ${stateTextColor(node.healthState)}`}>
                                    {node.healthState}
                                  </span>
                                </div>
                                <div className="text-[10px] text-[var(--text-muted)] mt-1 truncate">
                                  {node.throughputLabel} · {node.classification}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  {filteredNodes.length === 0 && (
                    <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 text-center font-mono text-xs text-[var(--text-muted)]">
                      No topology nodes match your current filter.
                    </div>
                  )}
                </div>

                {/* Sticky Node & Dependency Inspector */}
                <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3.5 text-xs font-mono h-fit lg:sticky lg:top-4">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                    <span className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[var(--accent-cyan)]">
                      Node Inspector
                    </span>
                    {selectedNode && (
                      <span className={`text-[10px] font-semibold ${stateTextColor(selectedNode.healthState)}`}>
                        {selectedNode.healthState}
                      </span>
                    )}
                  </div>

                  {selectedNode ? (
                    <>
                      <div className="space-y-0.5">
                        <div className="text-[14px] font-display font-semibold text-[var(--text-primary)]">
                          {selectedNode.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {selectedNode.nodeId} · {selectedNode.planeLabel}
                        </div>
                      </div>

                      <p className="text-[12px] font-sans text-[var(--text-secondary)] leading-relaxed">
                        {selectedNode.details}
                      </p>

                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3 space-y-1.5 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--text-muted)]">Classification</span>
                          <span className="text-[var(--text-primary)] font-semibold">{selectedNode.classification}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[var(--text-muted)]">Throughput</span>
                          <span className="text-[var(--text-primary)]">{selectedNode.throughputLabel}</span>
                        </div>
                        <div className="pt-1 border-t border-[var(--border-subtle)] text-[var(--text-muted)] break-all">
                          {selectedNode.sourcePath}
                        </div>
                      </div>

                      {/* Clickable Upstream & Downstream Dependency Jump Chips */}
                      <div className="space-y-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
                            Upstream ({selectedNode.upstreamIds.length})
                          </div>
                          {selectedNode.upstreamIds.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedNode.upstreamIds.map((uid) => (
                                <button
                                  key={uid}
                                  type="button"
                                  onClick={() => selectNodeById(uid)}
                                  className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] text-[10px] text-[var(--text-primary)] transition-colors"
                                >
                                  ← {uid}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[10px] text-[var(--text-muted)]">Root source node</span>
                          )}
                        </div>

                        <div>
                          <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
                            Downstream ({selectedNode.downstreamIds.length})
                          </div>
                          {selectedNode.downstreamIds.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedNode.downstreamIds.map((did) => (
                                <button
                                  key={did}
                                  type="button"
                                  onClick={() => selectNodeById(did)}
                                  className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] text-[10px] text-[var(--text-primary)] transition-colors"
                                >
                                  {did} →
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[10px] text-[var(--text-muted)]">Terminal sink node</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onNavigateTab(selectedNode.associatedDesk)}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open {selectedNode.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSubTab('EVENT_TRACE_SIM');
                            void runFailureSimulation(selectedNode.nodeId);
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-blue)] text-[var(--text-primary)] font-medium transition-colors"
                        >
                          Simulate Fault Propagation
                        </button>
                        {onOpenInvestigation && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenInvestigation({
                                kind: 'TOPOLOGY_NODE',
                                id: selectedNode.nodeId,
                                label: selectedNode.name,
                              })
                            }
                            className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Compass className="w-3.5 h-3.5" />
                            <span>Inspect in Drawer</span>
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Select any node to inspect dependencies and jump directly to its workspace.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: 9-Stage Continuous Execution Loop */}
          {activeSubTab === 'CONTINUOUS_LOOP' && (
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    9-Stage Continuous Execution &amp; Control Loop
                  </h2>
                  <p className="font-sans text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Closed-loop progression from market observation through risk gating, execution, and reconciliation.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums">
                  <span className="text-[var(--text-secondary)]">
                    Cycles <strong className="text-[var(--accent-cyan)]">{snapshot.executionLoop.cycleCount}</strong>
                  </span>
                  <span className={snapshot.executionLoop.stalled ? 'text-[var(--status-red)] font-semibold' : 'text-[var(--status-green)] font-semibold'}>
                    {snapshot.executionLoop.stalled ? 'STALLED' : 'ACTIVE'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {snapshot.executionLoop.stages.map((st, idx) => (
                  <div
                    key={st.stageKey}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3.5 space-y-2 relative"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[10px] font-semibold text-[var(--accent-cyan)] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] truncate text-[11px]">
                          {st.label}
                        </span>
                      </span>
                      <span className={`text-[10px] font-semibold shrink-0 ${stateTextColor(st.healthState)}`}>
                        {st.healthState}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--brand-gold)] uppercase tracking-[0.04em]">
                      {st.ownerDivision}
                    </div>
                    <p className="font-sans text-[11px] text-[var(--text-secondary)] leading-snug">
                      {st.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 4: P7 Venues Matrix (MD / EX) */}
          {activeSubTab === 'VENUE_MATRIX' && (
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
              <div className="p-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]">
                <div className="flex flex-wrap items-center gap-4 tabular-nums">
                  <span className="text-[var(--text-primary)] font-semibold">
                    P7 Venues Matrix
                  </span>
                  <span className="text-[var(--status-green)]">
                    MD Live: {venueStats.mdConnected}/{snapshot.venues.length}
                  </span>
                  <span className="text-[var(--accent-cyan)]">
                    EX Live: {venueStats.exConnected}/{snapshot.venues.length}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    Avg MD Latency: {venueStats.avgLatency !== null ? `${venueStats.avgLatency} ms` : 'UNPROBED'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(['ALL', 'CONNECTED', 'DEGRADED', 'DISCONNECTED'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setVenueFilter(status)}
                      className={`px-2 py-1 rounded border text-[10px] transition-colors ${
                        venueFilter === status
                          ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] font-semibold'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr>
                      <th>Venue</th>
                      <th>Market Data (MD)</th>
                      <th>Execution (EX)</th>
                      <th>Authority</th>
                      <th className="text-right">MD Latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredVenues.map((v) => {
                      const barPct =
                        v.mdLatencyMs !== null ? clampPct((v.mdLatencyMs / venueStats.maxLatency) * 100) : 0;
                      return (
                        <tr key={v.venueId}>
                          <td className="font-sans font-semibold text-[var(--text-primary)]">{v.name}</td>
                          <td className={`font-semibold whitespace-nowrap ${stateTextColor(v.marketDataState)}`}>
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${stateDotClass(v.marketDataState)}`} />
                              <span>{v.marketDataState}</span>
                            </span>
                          </td>
                          <td className={`font-semibold whitespace-nowrap ${stateTextColor(v.executionState)}`}>
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${stateDotClass(v.executionState)}`} />
                              <span>{v.executionState}</span>
                            </span>
                          </td>
                          <td className="text-[var(--accent-cyan)] whitespace-nowrap">{v.executionAuthorityLabel}</td>
                          <td className="text-right tabular-nums whitespace-nowrap">
                            {v.mdLatencyMs !== null ? (
                              <div className="inline-flex items-center gap-2 justify-end">
                                <svg viewBox="0 0 60 4" className="w-14 h-1.5 rounded-full overflow-hidden hidden sm:block">
                                  <rect x="0" y="0" width="60" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
                                  <rect
                                    x="0"
                                    y="0"
                                    width={(barPct / 100) * 60}
                                    height="4"
                                    className={v.mdLatencyMs > 250 ? 'fill-amber-500' : 'fill-cyan-400'}
                                  />
                                </svg>
                                <span className="text-[var(--text-primary)]">{v.mdLatencyMs} ms</span>
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">UNPROBED</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredVenues.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-6 text-[var(--text-muted)]">
                          No venues match the selected status filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 5: Event Trace Explorer & Failure Propagation Lab */}
          {activeSubTab === 'EVENT_TRACE_SIM' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
              {/* Trace Explorer */}
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-3.5">
                <div className="space-y-0.5">
                  <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    Event Trace Explorer
                  </h2>
                  <p className="font-sans text-[11px] text-[var(--text-secondary)]">
                    Inspect correlation hop continuity with explicit missing-stage gap detection.
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={corrQuery}
                    onChange={(e) => setCorrQuery(e.target.value)}
                    placeholder="Enter correlation ID (or leave blank for latest)..."
                    className="atlas-input flex-1 px-3 py-1.5 rounded-lg text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={traceBusy}
                    onClick={() => void loadTrace(corrQuery)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {traceBusy ? 'Querying...' : 'Query Trace'}
                  </button>
                </div>

                {eventTrace ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 tabular-nums">
                      <span className="text-[var(--text-primary)] truncate">
                        Corr: <strong className="text-[var(--accent-cyan)]">{eventTrace.correlationId || 'NONE'}</strong>
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {eventTrace.eventCount} events ·{' '}
                        <span className={eventTrace.gaps.length > 0 ? 'text-[var(--status-amber)] font-semibold' : 'text-[var(--status-green)] font-semibold'}>
                          {eventTrace.gaps.length} gaps
                        </span>
                      </span>
                    </div>

                    {eventTrace.gaps.map((gap, i) => (
                      <div
                        key={i}
                        className="px-3 py-2 rounded-lg border border-[var(--status-amber)]/40 bg-[var(--status-amber)]/10 text-[var(--status-amber)] text-[11px]"
                      >
                        GAP: {gap}
                      </div>
                    ))}

                    <div className="space-y-1.5">
                      {eventTrace.hops.map((hop, idx) => (
                        <div
                          key={hop.step}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 flex items-center justify-between gap-3 text-[11px]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0 border ${
                                hop.present
                                  ? 'border-[var(--status-green)]/40 bg-[var(--status-green)]/12 text-[var(--status-green)]'
                                  : 'border-[var(--status-amber)]/40 bg-[var(--status-amber)]/12 text-[var(--status-amber)]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className={hop.present ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--status-amber)] font-semibold'}>
                              {hop.step}
                            </span>
                          </div>
                          <span className="text-[10px] text-[var(--text-secondary)] truncate max-w-[240px]">
                            {hop.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-4 text-[11px] text-[var(--text-muted)]">
                    Click <strong>Query Trace</strong> to load the latest correlation chain across outbox and consumers.
                  </div>
                )}
              </div>

              {/* Isolated Failure Propagation Lab */}
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-3.5">
                <div className="space-y-0.5">
                  <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    Isolated Fault Propagation Lab
                  </h2>
                  <p className="font-sans text-[11px] text-[var(--text-secondary)]">
                    Non-production blast-radius simulation. Live execution stays hard-locked at L0.
                  </p>
                </div>

                <div className="flex gap-2">
                  <select
                    value={simTargetId}
                    onChange={(e) => setSimTargetId(e.target.value)}
                    aria-label="Target node for failure simulation"
                    className="atlas-input flex-1 px-2.5 py-1.5 rounded-lg text-[11px]"
                  >
                    {snapshot.nodes.map((node) => (
                      <option key={node.nodeId} value={node.nodeId}>
                        {node.name} ({node.nodeId})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={simBusy}
                    onClick={() => void runFailureSimulation(simTargetId)}
                    className="px-3 py-1.5 rounded-lg border border-[var(--status-red)]/50 bg-[var(--status-red)]/12 hover:bg-[var(--status-red)]/20 text-[var(--status-red)] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {simBusy ? 'Simulating...' : 'Inject Fault'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {['P5_MARKET_INGEST', 'P3_ARATE', 'P4_RISK_GUARDIAN', 'P6_OTEL_COLLECTOR'].map((nid) => (
                    <button
                      key={nid}
                      type="button"
                      disabled={simBusy}
                      onClick={() => void runFailureSimulation(nid)}
                      className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      {nid}
                    </button>
                  ))}
                </div>

                {simResult && (
                  <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[var(--accent-cyan)] font-semibold text-[11px]">
                        {simResult.simulationId}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-[var(--status-green)] font-semibold">
                        <Lock className="w-3 h-3" />
                        <span>L0 Locked: {String(simResult.executionLockedAtL0)}</span>
                      </span>
                    </div>

                    <p className="font-sans text-[11px] text-[var(--text-secondary)] leading-snug">
                      {simResult.summary}
                    </p>

                    {/* Blast Radius Summary SVG Bar */}
                    {simResult.impactedNodes.length > 0 && (
                      <div className="space-y-1.5">
                        <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
                          <rect
                            x="0"
                            y="0"
                            width={(simCounts.critical / simResult.impactedNodes.length) * 100}
                            height="4"
                            className="fill-rose-500"
                          />
                          <rect
                            x={(simCounts.critical / simResult.impactedNodes.length) * 100}
                            y="0"
                            width={(simCounts.degraded / simResult.impactedNodes.length) * 100}
                            height="4"
                            className="fill-amber-500"
                          />
                          <rect
                            x={((simCounts.critical + simCounts.degraded) / simResult.impactedNodes.length) * 100}
                            y="0"
                            width={(simCounts.other / simResult.impactedNodes.length) * 100}
                            height="4"
                            className="fill-slate-500"
                          />
                        </svg>
                        <div className="flex items-center gap-3 text-[10px] tabular-nums">
                          <span className="text-[var(--status-red)]">{simCounts.critical} Critical</span>
                          <span className="text-[var(--status-amber)]">{simCounts.degraded} Degraded</span>
                          <span className="text-[var(--text-muted)]">{simCounts.other} Contained</span>
                        </div>
                      </div>
                    )}

                    <div className="space-y-1 pt-1 border-t border-[var(--border-subtle)] max-h-56 overflow-y-auto">
                      {simResult.impactedNodes.map((im) => (
                        <div key={im.nodeId} className="text-[10px] flex items-center justify-between gap-2 py-1 border-b border-[var(--border-subtle)] last:border-0">
                          <span className={`font-semibold shrink-0 ${stateTextColor(im.resultingState)}`}>
                            {im.nodeId}: {im.resultingState}
                          </span>
                          <span className="text-[var(--text-secondary)] truncate">{im.impactReason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 6: Security Boundary Tests & Grant FSM */}
          {activeSubTab === 'INTERVENTIONS' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
              {/* Safe Operational Interventions & History */}
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-3.5">
                <div className="space-y-0.5">
                  <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    Security Boundary Probe Console
                  </h2>
                  <p className="font-sans text-[11px] text-[var(--text-secondary)]">
                    Verify permitted health probes succeed while prohibited live-order and minting actions fail closed.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={interventionBusy}
                    onClick={() => void triggerIntervention('PING_HEALTH_PROBES')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--status-green)]/40 bg-[var(--status-green)]/10 hover:bg-[var(--status-green)]/18 text-[var(--status-green)] font-semibold disabled:opacity-50"
                  >
                    Ping Health Probes
                  </button>
                  <button
                    type="button"
                    disabled={interventionBusy}
                    onClick={() => void triggerIntervention('SUBMIT_LIVE_ORDER')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--status-red)]/45 bg-[var(--status-red)]/10 hover:bg-[var(--status-red)]/18 text-[var(--status-red)] font-semibold disabled:opacity-50"
                  >
                    Test Block: SUBMIT_LIVE_ORDER
                  </button>
                  <button
                    type="button"
                    disabled={interventionBusy}
                    onClick={() => void triggerIntervention('MINT_RISK_GRANT')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--status-red)]/45 bg-[var(--status-red)]/10 hover:bg-[var(--status-red)]/18 text-[var(--status-red)] font-semibold disabled:opacity-50"
                  >
                    Test Block: MINT_RISK_GRANT
                  </button>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)] max-h-64 overflow-y-auto">
                  {combinedInterventions.length > 0 ? (
                    combinedInterventions.map((entry) => (
                      <div
                        key={entry.record.interventionId}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2 flex items-start justify-between gap-2 text-[10px]"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className={`font-semibold ${stateTextColor(entry.record.status)}`}>
                              HTTP {entry.status} · {entry.record.status}
                            </span>
                            <span className="text-[var(--text-primary)]">{entry.record.actionType}</span>
                          </div>
                          <div className="text-[var(--text-secondary)] truncate">{entry.record.reason}</div>
                        </div>
                        <span className="text-[var(--text-muted)] shrink-0 tabular-nums">
                          {entry.record.occurredAtUtc.slice(11, 19)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-[var(--text-muted)] py-2">
                      No intervention probes logged yet. Trigger a check above to verify fail-closed enforcement.
                    </div>
                  )}
                </div>
              </div>

              {/* Grant FSM Visual Diagram & Key Scope */}
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4">
                <div className="space-y-0.5">
                  <h2 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    Risk Grant FSM &amp; Signing Scope
                  </h2>
                  <p className="font-sans text-[11px] text-[var(--text-secondary)]">
                    Single-use cryptographic nonce progression protecting paper execution authority.
                  </p>
                </div>

                {/* Inline SVG FSM Flow Diagram */}
                <svg viewBox="0 0 420 74" className="w-full h-auto" aria-label="Grant FSM state transition diagram">
                  {[
                    { x: 4, label: 'REQUESTED', fill: '#0e1622', stroke: '#3b82f6' },
                    { x: 108, label: 'VALIDATING', fill: '#0e1622', stroke: '#22d3ee' },
                    { x: 212, label: 'AUTHORIZED', fill: '#0e1622', stroke: '#22c55e' },
                    { x: 316, label: 'CONSUMED', fill: '#0e1622', stroke: '#c9a227' },
                  ].map((node, i) => (
                    <g key={node.label}>
                      <rect x={node.x} y="14" width="90" height="32" rx="6" fill={node.fill} stroke={node.stroke} strokeWidth="1.2" />
                      <text x={node.x + 45} y="34" textAnchor="middle" fill="#e6edf7" fontSize="9.5" fontFamily="monospace" fontWeight="600">
                        {node.label}
                      </text>
                      {i < 3 && (
                        <>
                          <line x1={node.x + 90} y1="30" x2={node.x + 104} y2="30" stroke="#93a4b8" strokeWidth="1.2" />
                          <polygon points={`${node.x + 100},26.5 ${node.x + 105},30 ${node.x + 100},33.5`} fill="#93a4b8" />
                        </>
                      )}
                    </g>
                  ))}
                  <line x1="257" y1="46" x2="257" y2="62" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3 2" />
                  <text x="265" y="65" fill="#f59e0b" fontSize="9" fontFamily="monospace">
                    TTL EXPIRED (Fail-Closed Auto-Revoke)
                  </text>
                </svg>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 tabular-nums">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Issued Total</div>
                    <div className="text-[16px] font-semibold text-[var(--text-primary)] mt-0.5">
                      {snapshot.grantFsmSummary.issuedTotal}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Unconsumed</div>
                    <div className="text-[16px] font-semibold text-[var(--accent-cyan)] mt-0.5">
                      {snapshot.grantFsmSummary.unconsumedCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Used Nonces</div>
                    <div className="text-[16px] font-semibold text-[var(--brand-gold)] mt-0.5">
                      {snapshot.grantFsmSummary.consumedNoncesCount}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text-secondary)]">
                    Scope: <strong className="text-[var(--status-green)]">{snapshot.grantFsmSummary.keyScope}</strong>
                  </span>
                  <span className="text-[var(--text-muted)] truncate">
                    Key ID: {snapshot.grantFsmSummary.keyId}
                  </span>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
