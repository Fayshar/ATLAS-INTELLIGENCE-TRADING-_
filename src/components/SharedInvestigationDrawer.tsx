import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  GitBranch,
  Layers,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ControlTowerSnapshotPayload,
  EventTrace,
  FailureSimulationResult,
  FullRepositoryAuditReport,
  InvestigationRequest,
  InvestigationSubjectKind,
} from '../domain/architectureGovernanceContracts';
import { safeParseJson } from '../lib/apiClient';
import type { DeskTab } from '../types/atlas';

interface SharedInvestigationDrawerProps {
  open: boolean;
  subject: InvestigationRequest | null;
  onClose: () => void;
  onSelectSubject: (subject: InvestigationRequest) => void;
  onNavigateTab: (tab: DeskTab) => void;
}

const MODES: Array<{ id: InvestigationSubjectKind; label: string }> = [
  { id: 'EVENT_TRACE', label: 'Event Trace' },
  { id: 'TOPOLOGY_NODE', label: 'Node & Simulation' },
  { id: 'CONTRACT', label: 'Contracts & Pipeline' },
  { id: 'ENTITY', label: 'Entities & Repo' },
  { id: 'ADR', label: 'ADRs & Runbooks' },
];

export const SharedInvestigationDrawer: React.FC<SharedInvestigationDrawerProps> = ({
  open,
  subject,
  onClose,
  onSelectSubject,
  onNavigateTab,
}) => {
  const [activeKind, setActiveKind] = useState<InvestigationSubjectKind>('EVENT_TRACE');
  const [corrInput, setCorrInput] = useState<string>(subject?.correlationId || subject?.id || '');
  const [trace, setTrace] = useState<EventTrace | null>(null);
  const [controlTower, setControlTower] = useState<ControlTowerSnapshotPayload | null>(null);
  const [auditReport, setAuditReport] = useState<FullRepositoryAuditReport | null>(null);
  const [simResult, setSimResult] = useState<FailureSimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (subject?.kind) {
      setActiveKind(subject.kind);
    }
    if (subject?.correlationId) {
      setCorrInput(subject.correlationId);
    } else if (subject?.kind === 'EVENT_TRACE' && subject.id) {
      setCorrInput(subject.id);
    }
  }, [open, subject]);

  const loadDrawerData = async (corrOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetCorr = (corrOverride ?? corrInput).trim();
      const [traceRes, ctRes, auditRes] = await Promise.all([
        fetch(`/api/architecture/event-trace${targetCorr ? `?correlationId=${encodeURIComponent(targetCorr)}` : ''}`),
        fetch('/api/architecture/control-tower'),
        fetch('/api/architecture/full-audit'),
      ]);
      const [traceJson, ctJson, auditJson] = await Promise.all([
        safeParseJson<{ success?: boolean; trace?: EventTrace }>(traceRes),
        safeParseJson<{ success?: boolean; controlTower?: ControlTowerSnapshotPayload }>(ctRes),
        safeParseJson<{ success?: boolean; report?: FullRepositoryAuditReport }>(auditRes),
      ]);
      if (traceJson?.trace) {
        setTrace(traceJson.trace);
        if (!targetCorr && traceJson.trace.correlationId) {
          setCorrInput(traceJson.trace.correlationId);
        }
      }
      if (ctJson?.controlTower) setControlTower(ctJson.controlTower);
      if (auditJson?.report) setAuditReport(auditJson.report);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load forensic context.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadDrawerData();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const runFailureSim = async (nodeId: string) => {
    try {
      const res = await fetch('/api/architecture/simulate-failure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetNodeId: nodeId, faultState: 'CRITICAL' }),
      });
      const json = await safeParseJson<{ success?: boolean; simulation?: FailureSimulationResult }>(res);
      if (json?.simulation) setSimResult(json.simulation);
    } catch {
      // ignore transient error
    }
  };

  if (!open) return null;

  const selectedNode =
    controlTower?.nodes.find((n) => n.nodeId === subject?.id) ?? controlTower?.nodes[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#020612]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Cross-Cutting Shared Investigation Drawer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-full bg-[#060d1c]/95 backdrop-blur-xl border-l border-cyan-500/20 flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-cyan-500/15 bg-[#050d1e]/90 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>SHARED INVESTIGATION DRAWER · READ-ONLY FORENSICS</span>
            </div>
            <div className="text-sm font-semibold text-slate-100 truncate mt-0.5">
              {subject?.label || subject?.id || 'Cross-Cutting Trace, Node & Governance Inspector'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDrawerData()}
              disabled={loading}
              className="atlas-glass-subnode p-2 rounded-lg text-slate-300 hover:text-cyan-300"
              title="Refresh forensic snapshot"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Investigation Drawer"
              className="atlas-glass-subnode p-2 rounded-lg text-slate-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 py-2.5 border-b border-cyan-500/15 bg-[#050d1e]/60 flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveKind(m.id)}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                activeKind === m.id
                  ? 'bg-cyan-500/18 text-cyan-200 font-semibold border border-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-950/30 text-rose-200 font-mono">
              {errorMsg}
            </div>
          )}

          {activeKind === 'EVENT_TRACE' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadDrawerData(corrInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={corrInput}
                  onChange={(e) => setCorrInput(e.target.value)}
                  placeholder="Enter Correlation ID (leave empty for latest)..."
                  className="atlas-input flex-1 px-3 py-1.5 rounded-lg font-mono"
                />
                <button
                  type="submit"
                  className="atlas-btn-primary px-3.5 py-1.5 rounded-lg font-mono whitespace-nowrap shrink-0"
                >
                  Trace Chain
                </button>
              </form>

              {trace ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg atlas-recessed-surface flex flex-wrap items-center justify-between gap-2 font-mono">
                    <div>
                      <span className="text-slate-400">Correlation:</span>{' '}
                      <span className="text-slate-100 font-semibold">{trace.correlationId || 'NONE'}</span>
                    </div>
                    <div className={trace.completeChain ? 'text-emerald-400' : 'text-amber-300'}>
                      {trace.found
                        ? `${trace.eventCount} events · ${trace.completeChain ? 'COMPLETE' : `${trace.gaps.length} GAP(S) DETECTED`}`
                        : 'NO TRACE EVENTS MATCHED'}
                    </div>
                  </div>

                  {trace.gaps.length > 0 && (
                    <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-950/30 space-y-1">
                      <div className="font-mono font-semibold text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Explicit Trace Chain Gaps (Rule S14.2)</span>
                      </div>
                      {trace.gaps.map((g, i) => (
                        <div key={i} className="text-amber-200 font-mono">{g}</div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    {trace.hops.map((hop) => (
                      <div
                        key={hop.step}
                        className="p-3 rounded-lg atlas-recessed-surface flex items-start justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-mono font-semibold text-slate-100 flex items-center gap-2">
                            {hop.present ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span>{hop.step}</span>
                          </div>
                          <div className="text-slate-400 font-mono">{hop.detail}</div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                          <div>{hop.serviceId || '—'}</div>
                          <div>{hop.timestampUtc ? hop.timestampUtc.slice(11, 23) + 'Z' : 'MISSING'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-slate-500 font-mono">Loading event trace...</div>
              )}
            </div>
          )}

          {(activeKind === 'TOPOLOGY_NODE' || activeKind === 'DEPENDENCY_EDGE') && controlTower && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {controlTower.nodes.map((n) => (
                  <button
                    key={n.nodeId}
                    type="button"
                    onClick={() => onSelectSubject({ kind: 'TOPOLOGY_NODE', id: n.nodeId, label: n.name })}
                    className={`atlas-glass-subnode px-2.5 py-1 rounded-lg font-mono text-[11px] whitespace-nowrap shrink-0 ${
                      selectedNode?.nodeId === n.nodeId
                        ? 'border-cyan-400/50 bg-cyan-500/18 text-cyan-200 font-semibold'
                        : 'text-slate-300'
                    }`}
                  >
                    {n.nodeId} ({n.healthState})
                  </button>
                ))}
              </div>

              {selectedNode && (
                <div className="p-4 rounded-xl atlas-glass-panel space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono text-cyan-400">{selectedNode.planeLabel}</div>
                      <div className="text-sm font-semibold text-slate-100">{selectedNode.name}</div>
                    </div>
                    <span className="font-mono font-semibold text-xs text-cyan-300">
                      {selectedNode.healthState} · {selectedNode.classification}
                    </span>
                  </div>
                  <p className="text-slate-300">{selectedNode.details}</p>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-400">
                    <div>Source: {selectedNode.sourcePath}</div>
                    <div>Throughput: {selectedNode.throughputLabel}</div>
                    <div>Upstream: {selectedNode.upstreamIds.join(', ') || 'None'}</div>
                    <div>Downstream: {selectedNode.downstreamIds.join(', ') || 'None'}</div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void runFailureSim(selectedNode.nodeId)}
                      className="atlas-glass-subnode px-3 py-1.5 rounded-lg border-amber-500/40 text-amber-200 font-mono hover:border-amber-400 whitespace-nowrap shrink-0"
                    >
                      Simulate Non-Prod Fault Cascade
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateTab(selectedNode.associatedDesk);
                        onClose();
                      }}
                      className="atlas-btn-primary px-3 py-1.5 rounded-lg font-mono whitespace-nowrap shrink-0"
                    >
                      Open Workspace
                    </button>
                  </div>
                </div>
              )}

              {simResult && (
                <div className="p-4 rounded-lg border border-amber-500/35 bg-amber-950/20 space-y-2 font-mono">
                  <div className="font-semibold text-amber-300">
                    Isolated Simulation ({simResult.simulationId}) · Live Locked={String(simResult.executionLockedAtL0)}
                  </div>
                  <div className="text-slate-300">{simResult.summary}</div>
                  <div className="space-y-1 pt-1">
                    {simResult.impactedNodes.map((imp) => (
                      <div key={imp.nodeId} className="flex items-center justify-between text-[11px] text-slate-300 border-t border-cyan-500/12 pt-1">
                        <span>{imp.nodeId} ({imp.resultingState})</span>
                        <span className="text-slate-400 truncate max-w-[320px]">{imp.impactReason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {(activeKind === 'CONTRACT' || activeKind === 'PIPELINE_RUN') && auditReport && (
            <div className="space-y-3">
              <div className="font-mono text-slate-400">
                Intelligence Contracts & Semantic Heuristic Check (Schema vs Calibration Gate N≥30)
              </div>
              {auditReport.intelligenceContracts.map((c) => (
                <div key={c.contractId} className="p-3 rounded-lg atlas-recessed-surface space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-slate-100">{c.name}</span>
                    <span className={c.semanticStatus === 'VERIFIED_EMPIRICAL' ? 'text-emerald-400' : 'text-amber-300'}>
                      {c.semanticStatus}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono text-[11px]">
                    Schema={c.schemaValid ? 'PASS' : 'FAIL'} · Samples N={c.sampleCount ?? 0} · {c.calibrationStatus}
                  </div>
                  <div className="text-slate-300">{c.notes}</div>
                </div>
              ))}
            </div>
          )}

          {(activeKind === 'ENTITY' || activeKind === 'REPO_FILE') && auditReport && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg atlas-recessed-surface font-mono">
                <div className="text-slate-100 font-semibold">
                  Entity Discovery: {auditReport.entityAudit.discoveredSourceCount}/{auditReport.entityAudit.targetEntityCount} Target Entities Corroborated
                </div>
                <div className="text-amber-300 mt-1">{auditReport.entityAudit.honestGapNote}</div>
              </div>
              <div className="space-y-1.5">
                {auditReport.entityAudit.entities.slice(0, 18).map((ent) => (
                  <div key={ent.entityName} className="p-2.5 rounded-lg atlas-recessed-surface flex items-center justify-between font-mono text-[11px]">
                    <div>
                      <span className="text-slate-100 font-semibold">{ent.entityName}</span>
                      <span className="text-slate-500 ml-2">{ent.ownerDivision}</span>
                    </div>
                    <span className={ent.implementationState === 'FUNCTIONAL' ? 'text-emerald-400' : 'text-amber-300'}>
                      {ent.implementationState} · {ent.classification}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(activeKind === 'ADR' || activeKind === 'RUNBOOK') && auditReport && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="font-mono font-semibold text-slate-300">Architecture Decision Records (ADRs)</div>
                {auditReport.adrs.map((adr) => (
                  <div key={adr.adrId} className="p-3 rounded-lg atlas-recessed-surface font-mono space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-100 font-semibold">{adr.adrId} · {adr.title}</span>
                      <span className={adr.gapFlag === 'OK' ? 'text-emerald-400' : 'text-amber-300'}>
                        {adr.state} · {adr.gapFlag}
                      </span>
                    </div>
                    <div className="text-slate-400 text-[11px]">{adr.summary}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div className="font-mono font-semibold text-slate-300">Operational Runbooks (12 Categories)</div>
                {auditReport.runbooks.map((rb) => (
                  <div key={rb.runbookId} className="p-3 rounded-lg atlas-recessed-surface font-mono flex items-center justify-between">
                    <div>
                      <div className="text-slate-100 font-semibold">{rb.title}</div>
                      <div className="text-[11px] text-slate-500">{rb.sourcePath}</div>
                    </div>
                    <span className={rb.dryRunVerified ? 'text-emerald-400' : 'text-amber-300'}>
                      {rb.implementationState}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-cyan-500/15 bg-[#050d1e]/90 flex items-center justify-between gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => {
              onNavigateTab('AUDIT_GOVERNANCE');
              onClose();
            }}
            className="atlas-btn-primary px-3 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Open Full Audit Workspace</span>
          </button>
          <span className="text-slate-500">Strict Read-Only · L0 Shadow / Paper</span>
        </div>
      </div>
    </div>
  );
};
