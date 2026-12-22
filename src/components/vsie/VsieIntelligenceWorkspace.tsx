import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  GitBranch,
  Layers,
  Network,
  PanelRightOpen,
  RefreshCw,
  Search,
  Share2,
  Workflow,
  X,
} from 'lucide-react';
import type { DeskTab } from '../../types/atlas';
import {
  computeChangeImpact,
  computeVsieBlastRadius,
  countVerificationStatuses,
  filterVsieGraphForMode,
  type VsieCanonicalGraph,
  type VsieEvidenceStatus,
  type VsieVisualizationMode,
} from '../../domain/vsieCanonicalGraph';
import { safeParseJson } from '../../lib/apiClient';
import { GraphCanvas } from './GraphCanvas';
import { ContextPanel } from './ContextPanel';
import { LayerSummaryStrip } from './LayerSummaryCard';

interface VsieIntelligenceWorkspaceProps {
  onNavigateTab?: (tab: DeskTab) => void;
  initialMode?: VsieVisualizationMode;
  compact?: boolean;
}

const MODE_TABS: Array<{
  id: VsieVisualizationMode;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'ARCHITECTURE', label: 'Architecture Map', icon: Layers },
  { id: 'DEPENDENCY', label: 'Dependency Graph', icon: GitBranch },
  { id: 'INFORMATION_FLOW', label: 'Information Flow', icon: Workflow },
  { id: 'KNOWLEDGE', label: 'Knowledge Graph', icon: Network },
  { id: 'CHANGE_IMPACT', label: 'Change Impact', icon: Share2 },
];

// Honest offline/loading fallback strictly flagged as BASELINE_INFERRED
function createInferredFallbackGraph(): VsieCanonicalGraph {
  const nodes = [
    {
      id: 'risk_guardian',
      name: 'Risk Guardian',
      subtitle: 'Exclusive Auth Gate',
      componentType: 'GOVERNANCE_GATE' as const,
      division: '06 Risk & Capital',
      layer: 'GOVERNANCE' as const,
      description: 'Independent authorization gate. Awaiting live repository audit sync.',
      ownerTeam: 'risk-committee',
      ownerInitials: 'RC',
      implementationStatus: 'IMPLEMENTED' as const,
      healthStatus: 'WARNING' as const,
      evidenceStatus: 'INFERRED' as const,
      governanceState: 'ENFORCED' as const,
      sourceFiles: ['src/server/services/riskGuardianService.ts'],
      evidenceRefs: ['FALLBACK:OFFLINE_INFERRED'],
      isCriticalPathNode: true,
      position: { x: 320, y: 120 },
    },
    {
      id: 'analytical_engines',
      name: 'ARATE / MCDE / PPAIE',
      subtitle: 'Analytical Intelligence',
      componentType: 'ENGINE' as const,
      division: '03 Analytical Intelligence',
      layer: 'DOMAIN' as const,
      description: 'Pure-domain analytical engines feeding trade proposals.',
      ownerTeam: 'quant-research',
      ownerInitials: 'QR',
      implementationStatus: 'IMPLEMENTED' as const,
      healthStatus: 'UNKNOWN' as const,
      evidenceStatus: 'INFERRED' as const,
      governanceState: 'ANALYZED' as const,
      sourceFiles: ['src/domain/arateEngine.ts'],
      evidenceRefs: ['FALLBACK:OFFLINE_INFERRED'],
      isCriticalPathNode: true,
      position: { x: 40, y: 180 },
    },
    {
      id: 'execution_oms',
      name: 'Paper OMS Gateway',
      subtitle: 'Sandbox Only (Locked)',
      componentType: 'BROKER_ADAPTER' as const,
      division: '07 Execution Intelligence',
      layer: 'EXECUTION' as const,
      description: 'Order gateway hard-locked to paper/sandbox simulation.',
      ownerTeam: 'execution-ops',
      ownerInitials: 'EO',
      implementationStatus: 'IMPLEMENTED' as const,
      healthStatus: 'UNKNOWN' as const,
      evidenceStatus: 'INFERRED' as const,
      governanceState: 'ELIGIBLE' as const,
      sourceFiles: ['src/server/services/brokerIntegrationService.ts'],
      evidenceRefs: ['LIVE_LOCK=false'],
      isCriticalPathNode: true,
      position: { x: 600, y: 180 },
    },
  ];
  const edges = [
    {
      id: 'fb_cp_1',
      source: 'analytical_engines',
      target: 'risk_guardian',
      relationType: 'AUTHORIZATION_FLOW' as const,
      label: 'PROPOSED',
      verificationStatus: 'INFERRED' as const,
      evidenceRefs: ['FALLBACK:OFFLINE_INFERRED'],
      isCriticalPath: true,
    },
    {
      id: 'fb_cp_2',
      source: 'risk_guardian',
      target: 'execution_oms',
      relationType: 'AUTHORIZATION_FLOW' as const,
      label: 'SIM ONLY',
      verificationStatus: 'INFERRED' as const,
      evidenceRefs: ['LIVE_LOCK=false'],
      isCriticalPath: true,
    },
  ];
  return {
    schemaVersion: 'vsie-1.1',
    generatedAtUtc: new Date().toISOString(),
    sourceKind: 'BASELINE_INFERRED',
    readOnlyPresentation: true,
    liveTradingLocked: true,
    nodes,
    edges,
    summary: {
      codeRepository: {
        modulesCount: 0,
        resourcesCount: 0,
        importRulesPassed: 0,
        importRulesTotal: 0,
        domainPurityPassed: true,
        driftDetected: false,
        fingerprintShort: 'SYNCING',
        gitPresent: false,
      },
      infrastructureRuntime: {
        divisionsCount: 10,
        feedsConnected: 0,
        feedsTotal: 0,
        brokersConnected: 0,
        brokersTotal: 0,
        resourcesCount: 0,
        compliancePct: 0,
        healthLabel: 'SYNCING',
      },
      businessRiskGovernance: {
        servicesCount: nodes.length,
        slosPassing: 0,
        slosTotal: 0,
        uptimePct: 0,
        autonomyLevel: 'L0_SHADOW_PAPER',
        liveTradingLocked: true,
        killSwitchState: 'ARMED',
        openIncidentsCount: 0,
      },
    },
    criticalPathNodeIds: ['analytical_engines', 'risk_guardian', 'execution_oms'],
    criticalPathEdgeIds: ['fb_cp_1', 'fb_cp_2'],
    verificationCounts: countVerificationStatuses(nodes, edges),
  };
}

export const VsieIntelligenceWorkspace: React.FC<VsieIntelligenceWorkspaceProps> = ({
  onNavigateTab,
  initialMode = 'ARCHITECTURE',
}) => {
  const [graph, setGraph] = useState<VsieCanonicalGraph>(() => createInferredFallbackGraph());
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<VsieVisualizationMode>(initialMode);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('risk_guardian');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [evidenceFilter, setEvidenceFilter] = useState<'ALL' | VsieEvidenceStatus>('ALL');
  const [onlyCritical, setOnlyCritical] = useState<boolean>(false);
  const [evidenceOpen, setEvidenceOpen] = useState<boolean>(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState<boolean>(false);
  const [desktopPanelOpen, setDesktopPanelOpen] = useState<boolean>(true);

  const loadGraph = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/architecture/vsie-graph${forceRefresh ? '?refresh=1' : ''}`);
      const json = await safeParseJson<{ success?: boolean; graph?: VsieCanonicalGraph }>(res);
      if (!res.ok || !json?.graph) {
        throw new Error('Live VSIE graph endpoint unavailable; showing inferred baseline.');
      }
      setGraph(json.graph);
      setSelectedNodeId((prev) =>
        prev && json.graph!.nodes.some((n) => n.id === prev)
          ? prev
          : json.graph!.criticalPathNodeIds[1] ?? json.graph!.nodes[0]?.id ?? null
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach live repository audit endpoint.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGraph(false);
  }, [loadGraph]);

  const filtered = useMemo(
    () =>
      filterVsieGraphForMode(graph, mode, {
        searchQuery,
        evidenceStatus: evidenceFilter,
        onlyCriticalPath: onlyCritical,
      }),
    [graph, mode, searchQuery, evidenceFilter, onlyCritical]
  );

  const blastRadius = useMemo(
    () => computeVsieBlastRadius(graph, selectedNodeId),
    [graph, selectedNodeId]
  );

  const changeImpact = useMemo(
    () =>
      mode === 'CHANGE_IMPACT' && selectedNodeId
        ? computeChangeImpact(graph, selectedNodeId)
        : null,
    [graph, mode, selectedNodeId]
  );

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setDesktopPanelOpen(true);
    if (window.innerWidth < 1280) {
      setMobilePanelOpen(true);
    }
  }, []);

  const handleOpenDeskTab = useCallback(
    (tab: string) => {
      onNavigateTab?.(tab as DeskTab);
    },
    [onNavigateTab]
  );

  return (
    <div className="space-y-3 w-full min-w-0">
      {/* Top workspace toolbar: 5 VSIE mode tabs + filters + honest provenance indicator */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 max-w-full">
            {MODE_TABS.map(({ id, label, icon: Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-medium whitespace-nowrap transition-colors border ${
                    active
                      ? 'bg-[#22D3EE]/12 text-[#22D3EE] border-[#22D3EE]/35'
                      : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadGraph(true)}
              disabled={loading}
              title="Click to re-scan live repository audit"
              className={`text-[10px] font-mono uppercase tracking-[0.06em] px-2 py-0.5 rounded border transition-colors ${
                graph.sourceKind === 'LIVE_REPOSITORY_AUDIT'
                  ? 'text-[#22C55E] border-[#22C55E]/30 bg-[#22C55E]/10 hover:bg-[#22C55E]/20'
                  : 'text-[#F59E0B] border-[#F59E0B]/30 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20'
              }`}
            >
              {graph.sourceKind === 'LIVE_REPOSITORY_AUDIT' ? 'LIVE AUDIT' : 'INFERRED FALLBACK'}
            </button>
            <button
              type="button"
              onClick={() => void loadGraph(true)}
              disabled={loading}
              title="Refresh live repository audit graph"
              aria-label="Refresh live repository audit graph"
              className="p-1.5 rounded-[7px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {!desktopPanelOpen && (
              <button
                type="button"
                onClick={() => setDesktopPanelOpen(true)}
                className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-[7px] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <PanelRightOpen className="w-3.5 h-3.5" />
                <span>Analysis</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="xl:hidden flex items-center gap-1 px-2 py-1 rounded-[7px] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span>Analysis</span>
            </button>
          </div>
        </div>

        {/* Filter row: Search, Evidence filter, Critical Path toggle, clickable V/I/U verification filters */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]/70">
          <div className="relative flex-1 min-w-[180px] max-w-[280px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter components, divisions..."
              className="w-full pl-8 pr-2.5 py-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#22D3EE]/50"
            />
          </div>

          <select
            value={evidenceFilter}
            onChange={(e) => setEvidenceFilter(e.target.value as 'ALL' | VsieEvidenceStatus)}
            aria-label="Filter by evidence status"
            className="px-2.5 py-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[11.5px] font-mono text-[var(--text-secondary)] focus:outline-none focus:border-[#22D3EE]/50"
          >
            <option value="ALL">Evidence: ALL</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="INFERRED">INFERRED</option>
            <option value="UNVERIFIED">UNVERIFIED</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlyCritical((p) => !p)}
            className={`px-2.5 py-1 rounded-[7px] border text-[11.5px] font-mono transition-colors ${
              onlyCritical
                ? 'border-[#EF4444]/50 bg-[#EF4444]/15 text-[#FCA5A5]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Critical Path Only
          </button>

          <div className="ml-auto flex items-center gap-1 text-[10.5px] font-mono">
            <button
              type="button"
              onClick={() => setEvidenceFilter((p) => (p === 'VERIFIED' ? 'ALL' : 'VERIFIED'))}
              title="Filter Verified nodes"
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                evidenceFilter === 'VERIFIED'
                  ? 'border-[#22C55E]/60 bg-[#22C55E]/15 text-[#4ADE80]'
                  : 'border-transparent text-[#22C55E] hover:bg-[#22C55E]/10'
              }`}
            >
              {graph.verificationCounts.verifiedNodes}V
            </button>
            <button
              type="button"
              onClick={() => setEvidenceFilter((p) => (p === 'INFERRED' ? 'ALL' : 'INFERRED'))}
              title="Filter Inferred nodes"
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                evidenceFilter === 'INFERRED'
                  ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FBBF24]'
                  : 'border-transparent text-[#F59E0B] hover:bg-[#F59E0B]/10'
              }`}
            >
              {graph.verificationCounts.inferredNodes}I
            </button>
            <button
              type="button"
              onClick={() => setEvidenceFilter((p) => (p === 'UNVERIFIED' ? 'ALL' : 'UNVERIFIED'))}
              title="Filter Unverified nodes"
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                evidenceFilter === 'UNVERIFIED'
                  ? 'border-[#93A4B8]/60 bg-[#64748B]/20 text-[var(--text-primary)]'
                  : 'border-transparent text-[#93A4B8] hover:bg-[#64748B]/15'
              }`}
            >
              {graph.verificationCounts.unverifiedNodes}U
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[11.5px] text-[#FBBF24]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Main split workspace: Fluid Central Graph Canvas + 340px Persistent Right Context Panel (drawer <1280px) */}
      <div className="flex gap-3 min-w-0 items-stretch">
        <div className="flex-1 min-w-0 h-[480px] xl:h-[520px]">
          <GraphCanvas
            nodes={filtered.nodes}
            edges={filtered.edges}
            selectedNodeId={selectedNodeId}
            onSelectNode={handleSelectNode}
            minHeightClass="min-h-[480px]"
          />
        </div>

        {desktopPanelOpen && (
          <div className="hidden xl:flex w-[340px] shrink-0 h-[520px]">
            <ContextPanel
              analysis={blastRadius}
              changeImpact={changeImpact}
              evidenceOpen={evidenceOpen}
              onToggleEvidence={() => setEvidenceOpen((p) => !p)}
              onClose={() => setDesktopPanelOpen(false)}
              onOpenDeskTab={handleOpenDeskTab}
            />
          </div>
        )}
      </div>

      {/* Responsive Drawer for ContextPanel below 1280px */}
      {mobilePanelOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]">
          <div className="w-full max-w-[360px] h-full p-2.5 flex flex-col">
            <div className="flex-1 min-h-0 flex">
              <ContextPanel
                analysis={blastRadius}
                changeImpact={changeImpact}
                evidenceOpen={evidenceOpen}
                onToggleEvidence={() => setEvidenceOpen((p) => !p)}
                onClose={() => setMobilePanelOpen(false)}
                onOpenDeskTab={handleOpenDeskTab}
              />
            </div>
            <button
              type="button"
              onClick={() => setMobilePanelOpen(false)}
              className="mt-2 py-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[12px] text-[var(--text-secondary)] flex items-center justify-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close Panel</span>
            </button>
          </div>
        </div>
      )}

      {/* Three-column bottom summary layer cards matching reference screenshot */}
      <LayerSummaryStrip
        summary={graph.summary}
        onSelectLayer={(layer) => {
          if (layer === 'CODE') setMode('DEPENDENCY');
          if (layer === 'INFRA') setMode('ARCHITECTURE');
          if (layer === 'BUSINESS') setMode('INFORMATION_FLOW');
        }}
      />
    </div>
  );
};
