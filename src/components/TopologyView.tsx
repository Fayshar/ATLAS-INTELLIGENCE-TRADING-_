import React, { useCallback, useEffect, useState } from 'react';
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
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Compass,
  ExternalLink,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';

interface TopologyViewProps {
  onNavigateTab: (tab: DeskTab) => void;
  killSwitchActive: boolean;
  onTriggerSimulatedCycle: () => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
}

type ControlTowerTab =
  | 'TOPOLOGY_PLANES'
  | 'CONTINUOUS_LOOP'
  | 'VENUE_MATRIX'
  | 'EVENT_TRACE_SIM'
  | 'INTERVENTIONS';

function stateTextColor(state: NodeHealthState | string): string {
  switch (state) {
    case 'NOMINAL':
    case 'CONNECTED':
    case 'GREEN':
      return 'text-emerald-400';
    case 'DEGRADED':
    case 'WARNING':
    case 'CONNECTING':
    case 'AMBER':
      return 'text-amber-300';
    case 'CRITICAL':
    case 'HALTED':
    case 'CIRCUIT_TRIPPED':
    case 'DISCONNECTED':
    case 'AUTH_FAILED':
    case 'RED':
      return 'text-rose-400';
    case 'UNKNOWN':
    default:
      return 'text-slate-400';
  }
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
  const [activeSubTab, setActiveSubTab] = useState<ControlTowerTab>('TOPOLOGY_PLANES');
  const [selectedKpi, setSelectedKpi] = useState<ScopedKpiMetric | null>(null);
  const [selectedNode, setSelectedNode] = useState<ServiceHealthSnapshot | null>(null);
  const [corrQuery, setCorrQuery] = useState<string>('');
  const [eventTrace, setEventTrace] = useState<EventTrace | null>(null);
  const [simResult, setSimResult] = useState<FailureSimulationResult | null>(null);
  const [simBusy, setSimBusy] = useState<boolean>(false);
  const [intResult, setIntResult] = useState<{ status: number; record: InterventionAuditRecord } | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/architecture/control-tower');
      const json = await safeParseJson<{ success?: boolean; controlTower?: ControlTowerSnapshotPayload }>(res);
      if (!res.ok || !json?.controlTower) {
        throw new Error('Failed to load Seven-Plane Control Tower telemetry.');
      }
      setSnapshot(json.controlTower);
      setSelectedNode((prev) =>
        prev
          ? json.controlTower!.nodes.find((n) => n.nodeId === prev.nodeId) ?? json.controlTower!.nodes[0]
          : json.controlTower!.nodes[0]
      );
      if (!selectedKpi && json.controlTower.kpis.length > 0) {
        setSelectedKpi(json.controlTower.kpis[0]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Control Tower probe error');
    } finally {
      setLoading(false);
    }
  }, [selectedKpi]);

  useEffect(() => {
    void loadSnapshot();
  }, []);

  const loadTrace = async (corrId?: string) => {
    const q = (corrId ?? corrQuery).trim();
    const res = await fetch(`/api/architecture/event-trace${q ? `?correlationId=${encodeURIComponent(q)}` : ''}`);
    const json = await safeParseJson<{ success?: boolean; trace?: EventTrace }>(res);
    if (json?.trace) {
      setEventTrace(json.trace);
      if (!q && json.trace.correlationId) setCorrQuery(json.trace.correlationId);
    }
  };

  const runFailureSimulation = async (nodeId: string) => {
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
    const res = await authorizedFetch('/api/architecture/interventions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionType, targetId, reason: 'Operator Control Tower Action' }),
    });
    const json = await safeParseJson<{ success?: boolean; record?: InterventionAuditRecord }>(res);
    if (json?.record) {
      setIntResult({ status: res.status, record: json.record });
      await loadSnapshot();
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="p-6 rounded-lg border border-slate-800 bg-slate-900/50 text-xs font-mono text-slate-400">
        Probing Seven-Plane Architecture Topology & Telemetry Contracts...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & S2.2 Six Separate Safety Indicators */}
      <div className="rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
              <Layers className="w-4 h-4 shrink-0" />
              <span>EADI-10 · SEVEN-PLANE ARCHITECTURE TOPOLOGY & CONTROL TOWER v1.1</span>
            </div>
            <h1 className="text-lg font-bold text-slate-100 mt-0.5">
              Live Probed Plane Telemetry, Venue MD/EX Matrix & Dependency Simulator
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-500 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Re-Probe Planes</span>
            </button>
            <button
              type="button"
              onClick={onTriggerSimulatedCycle}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-cyan-300 hover:border-cyan-500 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Isolated Cycle Probe</span>
            </button>
          </div>
        </div>

        {snapshot && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-800 text-[11px] font-mono tabular-nums">
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">1. Kill Switch</div>
              <div className={killSwitchActive || snapshot.safetyControls.killSwitchState !== 'ARMED' ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                {killSwitchActive ? 'TRIGGERED' : snapshot.safetyControls.killSwitchState}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">2. Live Trading Lock</div>
              <div className="text-emerald-400 font-semibold flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>HARD-LOCKED (false)</span>
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">3. Operating Mode</div>
              <div className="text-cyan-300 font-semibold">{snapshot.safetyControls.operatingMode}</div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">4. Risk Guardian</div>
              <div className={`${stateTextColor(snapshot.safetyControls.riskGuardianStatus)} font-semibold`}>
                {snapshot.safetyControls.riskGuardianStatus}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">5. Exec Gateway</div>
              <div className={`${stateTextColor(snapshot.safetyControls.executionGatewayStatus)} font-semibold`}>
                {snapshot.safetyControls.executionGatewayStatus}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">6. Reconciliation</div>
              <div className={`${stateTextColor(snapshot.safetyControls.reconciliationStatus)} font-semibold`}>
                {snapshot.safetyControls.reconciliationStatus} ({snapshot.safetyControls.uncertainOrdersCount} unk)
              </div>
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded border border-rose-800 bg-rose-950/40 text-xs font-mono text-rose-200">
          {errorMsg}
        </div>
      )}

      {snapshot && (
        <>
          <PipelineArchitectureCanvas
            activeTab="TOPOLOGY"
            onNavigateTab={onNavigateTab}
            onOpenInvestigation={onOpenInvestigation}
            defaultCollapsed={false}
            title="Live 6-Stage Pipeline, Closed-Loop Retraining & Observability Bus"
            telemetry={{
              connectedBrokersCount: snapshot.venues.filter((v) => v.marketDataState === 'CONNECTED').length,
              totalBrokersCount: snapshot.venues.length,
              autopilotCycles: snapshot.executionLoop.cycleCount,
              overallHealthState: `${snapshot.healthSummary.overallColor} (${snapshot.healthSummary.weightedScorePct}%)`,
              killSwitchState: killSwitchActive ? 'TRIGGERED' : snapshot.safetyControls.killSwitchState,
              operatingMode: snapshot.safetyControls.operatingMode,
            }}
          />

          {/* Rule S17 + S10.3: 8-Dimension Control Tower Aggregate Health Score Banner */}
          <div className="rounded-xl atlas-glass-panel p-4 space-y-3 font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`font-bold ${stateTextColor(snapshot.healthSummary.overallColor)}`}>
                  AGGREGATE CONTROL TOWER SCORE: {snapshot.healthSummary.overallColor} ({snapshot.healthSummary.weightedScorePct}%)
                </span>
                {snapshot.healthSummary.overrideTriggered && (
                  <span className="text-amber-300 text-[11px]">
                    · Override: {snapshot.healthSummary.overrideReason}
                  </span>
                )}
              </div>
              <span className="text-slate-400 text-[11px] tabular-nums">
                As Of: {snapshot.generatedAtUtc} | {snapshot.generatedAtEat}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {snapshot.healthSummary.dimensions.map((dim) => (
                <div
                  key={dim.dimensionId}
                  title={dim.reason}
                  className="p-2 rounded border border-slate-800 bg-slate-950/70 space-y-0.5 tabular-nums"
                >
                  <div className="text-[10px] text-slate-400 truncate">{dim.label}</div>
                  <div className={`font-bold ${stateTextColor(dim.state)}`}>
                    {dim.state} · {dim.score}%
                  </div>
                  <div className="text-[10px] text-slate-500">w={dim.weightPct}%</div>
                </div>
              ))}
            </div>
          </div>

          {/* S3.2 Scoped KPI Metrics Strip */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 font-mono text-xs tabular-nums">
              {snapshot.kpis.map((kpi) => {
                const isSelected = selectedKpi?.id === kpi.id;
                return (
                  <button
                    key={kpi.id}
                    type="button"
                    onClick={() => setSelectedKpi(kpi)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? 'border-cyan-500 bg-cyan-950/20'
                        : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 truncate">{kpi.label}</span>
                      <span className={`text-[10px] font-semibold ${stateTextColor(kpi.status)}`}>
                        {kpi.status}
                      </span>
                    </div>
                    <div className="text-base font-bold text-slate-100 mt-1">
                      {kpi.value !== null ? `${kpi.value} ${kpi.unit}` : 'UNMEASURED'}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {kpi.measurementScope} · N={kpi.sampleCount}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedKpi && (
              <div className="p-3 rounded border border-slate-800 bg-slate-950/80 text-[11px] font-mono text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-cyan-300 font-semibold">{selectedKpi.label} Provenance:</span>{' '}
                  Service={selectedKpi.sourceServiceId} · Window={selectedKpi.measurementWindow} · Corr={selectedKpi.correlationId} · Class={selectedKpi.classification}
                </div>
                <div className="text-slate-400">{selectedKpi.detail}</div>
              </div>
            )}
          </div>

          {/* Navigation Sub-Tabs */}
          <div className="flex items-center gap-2 border-b border-slate-800 pb-2 overflow-x-auto text-xs font-mono">
            {[
              { id: 'TOPOLOGY_PLANES', label: '7-Plane Map & Nodes' },
              { id: 'CONTINUOUS_LOOP', label: '9-Stage Continuous Loop' },
              { id: 'VENUE_MATRIX', label: 'P7 Venues (MD / EX)' },
              { id: 'EVENT_TRACE_SIM', label: 'Traces & Failure Sim' },
              { id: 'INTERVENTIONS', label: 'Security & Interventions' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveSubTab(t.id as ControlTowerTab);
                  if (t.id === 'EVENT_TRACE_SIM' && !eventTrace) void loadTrace();
                }}
                className={`px-3 py-1.5 rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeSubTab === t.id
                    ? 'bg-slate-800 text-cyan-300 font-semibold border border-slate-700'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeSubTab === 'TOPOLOGY_PLANES' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-3">
                {snapshot.planes.map((plane) => {
                  const planeNodes = snapshot.nodes.filter((n) => n.planeId === plane.planeId);
                  return (
                    <div key={plane.planeId} className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="font-semibold text-slate-100">{plane.title}</span>
                        <span className={`font-semibold ${stateTextColor(plane.state)}`}>
                          {plane.state} · {plane.summary}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {planeNodes.map((node) => {
                          const selected = selectedNode?.nodeId === node.nodeId;
                          return (
                            <button
                              key={node.nodeId}
                              type="button"
                              onClick={() => setSelectedNode(node)}
                              className={`p-2.5 rounded border text-left font-mono text-xs transition-colors ${
                                selected
                                  ? 'border-cyan-500 bg-cyan-950/30'
                                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-100 truncate">{node.name}</span>
                                <span className={`text-[11px] font-semibold shrink-0 ${stateTextColor(node.healthState)}`}>
                                  {node.healthState}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                {node.throughputLabel} · {node.classification}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Node & Dependency Inspector Panel */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs font-mono h-fit">
                <div className="text-cyan-300 font-semibold">NODE & DEPENDENCY INSPECTOR</div>
                {selectedNode ? (
                  <>
                    <div>
                      <div className="text-sm font-bold text-slate-100 font-sans">{selectedNode.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {selectedNode.nodeId} · {selectedNode.planeLabel}
                      </div>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-y border-slate-800">
                      <span>Probed State</span>
                      <span className={`font-bold ${stateTextColor(selectedNode.healthState)}`}>
                        {selectedNode.healthState} ({selectedNode.classification})
                      </span>
                    </div>
                    <p className="text-slate-300 font-sans">{selectedNode.details}</p>
                    <div className="space-y-1 text-[11px] text-slate-400">
                      <div>Source: {selectedNode.sourcePath}</div>
                      <div>Throughput: {selectedNode.throughputLabel}</div>
                      <div>Upstream: {selectedNode.upstreamIds.join(', ') || 'None'}</div>
                      <div>Downstream: {selectedNode.downstreamIds.join(', ') || 'None'}</div>
                    </div>
                    <div className="flex flex-col gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => onNavigateTab(selectedNode.associatedDesk)}
                        className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-cyan-300 hover:border-cyan-500 flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Target Workspace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubTab('EVENT_TRACE_SIM');
                          void runFailureSimulation(selectedNode.nodeId);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-amber-700/70 bg-amber-950/40 text-amber-200 hover:border-amber-500"
                      >
                        Simulate Non-Prod Fault Propagation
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
                          className="w-full px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-500 flex items-center justify-center gap-1.5"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>Inspect in Global Drawer</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          )}

          {activeSubTab === 'CONTINUOUS_LOOP' && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">
                  9-Stage Continuous Execution & Control Loop (Rule S12)
                </span>
                <span className="text-slate-400">
                  Cycles: {snapshot.executionLoop.cycleCount} · Stalled: {String(snapshot.executionLoop.stalled)}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {snapshot.executionLoop.stages.map((st) => (
                  <div key={st.stageKey} className="p-3 rounded border border-slate-800 bg-slate-950/70 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-300 font-semibold">
                        {st.label}
                      </span>
                      <span className={stateTextColor(st.healthState)}>{st.healthState}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">{st.ownerDivision}</div>
                    <div className="text-[11px] text-slate-300">{st.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubTab === 'VENUE_MATRIX' && (
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3">Venue</th>
                    <th className="py-2.5 px-3">Market Data (MD)</th>
                    <th className="py-2.5 px-3">Execution (EX)</th>
                    <th className="py-2.5 px-3">Execution Authority</th>
                    <th className="py-2.5 px-3">MD Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
                  {snapshot.venues.map((v) => (
                    <tr key={v.venueId}>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">{v.name}</td>
                      <td className={`py-2.5 px-3 font-semibold ${stateTextColor(v.marketDataState)}`}>
                        MD: {v.marketDataState}
                      </td>
                      <td className={`py-2.5 px-3 font-semibold ${stateTextColor(v.executionState)}`}>
                        EX: {v.executionState}
                      </td>
                      <td className="py-2.5 px-3 text-cyan-300">{v.executionAuthorityLabel}</td>
                      <td className="py-2.5 px-3 text-slate-400 tabular-nums">
                        {v.mdLatencyMs !== null ? `${v.mdLatencyMs} ms` : 'UNPROBED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeSubTab === 'EVENT_TRACE_SIM' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div className="font-semibold text-slate-100">Event Trace Explorer (Rule S14 · Explicit Gap Detection)</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={corrQuery}
                    onChange={(e) => setCorrQuery(e.target.value)}
                    placeholder="Correlation ID..."
                    className="flex-1 px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void loadTrace(corrQuery)}
                    className="px-3 py-1.5 rounded border border-cyan-700 bg-cyan-950/50 text-cyan-200"
                  >
                    Query Trace
                  </button>
                </div>
                {eventTrace && (
                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-300">
                      Corr={eventTrace.correlationId || 'NONE'} · Events={eventTrace.eventCount} · Gaps={eventTrace.gaps.length}
                    </div>
                    {eventTrace.gaps.map((g, i) => (
                      <div key={i} className="p-2 rounded border border-amber-800/70 bg-amber-950/30 text-amber-200 text-[11px]">
                        GAP: {g}
                      </div>
                    ))}
                    {eventTrace.hops.map((h) => (
                      <div key={h.step} className="p-2 rounded border border-slate-800 bg-slate-950/70 flex items-center justify-between text-[11px]">
                        <span className={h.present ? 'text-emerald-400' : 'text-amber-300'}>{h.step}</span>
                        <span className="text-slate-400 truncate max-w-[260px]">{h.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div className="font-semibold text-slate-100">Isolated Non-Prod Failure Propagation (Rule S13.2)</div>
                <div className="flex flex-wrap gap-1.5">
                  {['P5_MARKET_INGEST', 'P3_ARATE', 'P4_RISK_GUARDIAN', 'P6_OTEL_COLLECTOR'].map((nid) => (
                    <button
                      key={nid}
                      type="button"
                      disabled={simBusy}
                      onClick={() => void runFailureSimulation(nid)}
                      className="px-2.5 py-1 rounded border border-amber-800/70 bg-amber-950/30 text-amber-200 hover:border-amber-500 text-[11px]"
                    >
                      Fault: {nid}
                    </button>
                  ))}
                </div>
                {simResult && (
                  <div className="space-y-2 p-3 rounded border border-amber-800/60 bg-slate-950/70">
                    <div className="text-amber-300 font-semibold">
                      {simResult.simulationId} · LiveLocked={String(simResult.executionLockedAtL0)}
                    </div>
                    <div className="text-slate-300 text-[11px]">{simResult.summary}</div>
                    {simResult.impactedNodes.map((im) => (
                      <div key={im.nodeId} className="text-[11px] flex justify-between border-t border-slate-800 pt-1">
                        <span className={stateTextColor(im.resultingState)}>
                          {im.nodeId}: {im.resultingState}
                        </span>
                        <span className="text-slate-400 truncate max-w-[240px]">{im.impactReason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSubTab === 'INTERVENTIONS' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div className="font-semibold text-slate-100">Safe Operational Interventions (Rule S16)</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void triggerIntervention('PING_HEALTH_PROBES')}
                    className="px-3 py-1.5 rounded border border-cyan-700 bg-cyan-950/40 text-cyan-200 hover:border-cyan-500"
                  >
                    Ping Health Probes
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerIntervention('SUBMIT_LIVE_ORDER')}
                    className="px-3 py-1.5 rounded border border-rose-800 bg-rose-950/40 text-rose-200 hover:border-rose-500"
                  >
                    Test Block: SUBMIT_LIVE_ORDER
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerIntervention('MINT_RISK_GRANT')}
                    className="px-3 py-1.5 rounded border border-rose-800 bg-rose-950/40 text-rose-200 hover:border-rose-500"
                  >
                    Test Block: MINT_RISK_GRANT
                  </button>
                </div>
                {intResult && (
                  <div className={`p-3 rounded border ${intResult.status === 200 ? 'border-emerald-700 bg-emerald-950/20 text-emerald-200' : 'border-rose-700 bg-rose-950/30 text-rose-200'}`}>
                    HTTP {intResult.status} · {intResult.record.status}: {intResult.record.reason}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-2">
                <div className="font-semibold text-slate-100">Grant FSM & Key Scope Summary (Rule S15)</div>
                <div className="text-slate-300">Scope: {snapshot.grantFsmSummary.keyScope} ({snapshot.grantFsmSummary.keyId})</div>
                <div className="text-slate-400">Grants Evaluated: {snapshot.grantFsmSummary.issuedTotal} · Consumed Nonces: {snapshot.grantFsmSummary.consumedNoncesCount}</div>
                <div className="text-[11px] text-emerald-400">
                  FSM Transition Rule: REQUESTED -&gt; VALIDATING -&gt; AUTHORIZED -&gt; CONSUMED | EXPIRED (TTL Guard Active)
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
