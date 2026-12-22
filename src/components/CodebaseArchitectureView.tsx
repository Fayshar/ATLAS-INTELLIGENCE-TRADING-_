import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  Layers,
  LayoutGrid,
  Lock,
  Network,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import {
  CANONICAL_44_ENTITIES,
  OutboxEventRecord,
} from '../domain/eventOutboxCatalog';
import {
  EADI_PRIMARY_MODULES,
  EADI_PROVENANCE_TAGS,
  GEMINI_ARCH_001_COMPONENTS,
  GEMINI_ARCH_BLOCKERS,
  GEMINI_ARCH_PHASES,
  GEMINI_EVALUATION_ARMS,
  GEMINI_FORBIDDEN_ACTIONS,
  MASTER_PHASE_GATE_LIFECYCLE,
  MASTER_ROADMAP_PHASES,
  MASTER_TRIMESTERS,
  PPAIE_V1_INVARIANTS,
  PPAIE_V1_MODULES,
  RG_DECISION_TAXONOMY,
  RISK_GUARDIAN_2_0_SUBSYSTEMS,
  RISK_GUARDIAN_FORENSIC_LEADS,
  getMasterRoadmapProgressSummary,
  summarizeArchitectureSpecsStatus,
} from '../domain/architectureSpecsCatalog';
import type {
  FullRepositoryAuditReport,
  ImportRuleEvaluation,
  InvestigationRequest,
  RepositoryTreeNode,
} from '../domain/architectureGovernanceContracts';
import type { DynamicRoadmapProgressSummary } from '../domain/phase3Readiness';
import type { DeskTab } from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { VsieIntelligenceWorkspace } from './vsie/VsieIntelligenceWorkspace';

export interface CodebaseArchitectureViewProps {
  onNavigateTab?: (tab: DeskTab) => void;
  liveRoadmapProgress?: DynamicRoadmapProgressSummary | null;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
}

type RepoGovernanceTab =
  | 'OVERVIEW'
  | 'VSIE_GRAPH'
  | 'DIVISIONS'
  | 'DDD_LAYERS'
  | 'ORCHESTRATOR'
  | 'ENTITIES'
  | 'TREE'
  | 'CONTRACTS'
  | 'KNOWLEDGE_GRAPH'
  | 'IMPORT_LINTER'
  | 'ADRS'
  | 'RUNBOOKS'
  | 'PIPELINE_TRACES'
  | 'SPECS_ROADMAP';

const GOVERNANCE_TAB_GROUPS: Array<{
  group: string;
  tabs: Array<{ id: RepoGovernanceTab; label: string; icon: LucideIcon }>;
}> = [
  {
    group: 'Explore',
    tabs: [
      { id: 'OVERVIEW', label: 'Overview', icon: LayoutGrid },
      { id: 'VSIE_GRAPH', label: 'VSIE Graph', icon: Network },
      { id: 'DIVISIONS', label: '10 Divisions', icon: Layers },
      { id: 'DDD_LAYERS', label: 'DDD Layers', icon: Cpu },
    ],
  },
  {
    group: 'Inventory',
    tabs: [
      { id: 'ENTITIES', label: 'Entities', icon: Database },
      { id: 'TREE', label: 'Repo Tree', icon: FolderOpen },
      { id: 'CONTRACTS', label: 'Contracts', icon: FileCode2 },
      { id: 'KNOWLEDGE_GRAPH', label: 'Knowledge', icon: GitBranch },
    ],
  },
  {
    group: 'Verify',
    tabs: [
      { id: 'IMPORT_LINTER', label: 'Import Rules', icon: ShieldCheck },
      { id: 'ORCHESTRATOR', label: 'Orchestrator', icon: Workflow },
      { id: 'PIPELINE_TRACES', label: 'Traces', icon: Activity },
    ],
  },
  {
    group: 'Docs',
    tabs: [
      { id: 'ADRS', label: 'ADRs', icon: BookOpen },
      { id: 'RUNBOOKS', label: 'Runbooks', icon: Play },
      { id: 'SPECS_ROADMAP', label: 'Specs', icon: CheckCircle2 },
    ],
  },
];

interface BlueprintDivision {
  divisionId: string;
  order: number;
  name: string;
  canonicalDirectory: string;
  authoritativeDataOwned: string[];
  canGrantRiskAuthorization: boolean;
  canDispatchBrokerOrders: boolean;
  canMutateLiveStrategy: boolean;
}

interface BlueprintPipelineTransition {
  stage: string;
  divisionId: string;
  completedAtUtc: string;
  outcome: 'PASSED' | 'ABSTAINED' | 'VETOED';
  detail: string;
}

interface BlueprintPipelineRun {
  runId: string;
  symbol: string;
  correlationId: string;
  currentStageIndex: number;
  halted: boolean;
  haltReason?: string;
  riskAuthorized: boolean;
  transitions: BlueprintPipelineTransition[];
}

interface BlueprintIntelligenceResult {
  resultId: string;
  engineId: string;
  observationTimeEat: string;
  conclusion: string;
  confidence: number;
  confidenceCalibration: string;
  limitations: string[];
}

interface BlueprintKnowledgeEdge {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  relationType: string;
  confidence: number;
  isHistorical: boolean;
  validationStatus: string;
}

interface BlueprintSnapshotPayload {
  architectureVersion: string;
  health: {
    overallState: 'HEALTHY' | 'DEGRADED' | 'WARNING' | 'FAILED' | 'RECOVERING' | 'HALTED';
    evaluatedAtUtc: string;
    liveTradingEnabled: boolean;
    reasons: string[];
    divisionStates: Record<string, string>;
  };
  invariants: {
    valid: boolean;
    registeredDivisionsCount: number;
    violations: string[];
    riskGuardianExclusiveAuthVerified: boolean;
    executionAuthorityExclusiveVerified: boolean;
    noSilentLiveMutationVerified: boolean;
  };
  pipelineStages: string[];
  strategyLifecycleStates: string[];
  divisions: BlueprintDivision[];
  recentPipelineRuns?: BlueprintPipelineRun[];
  recentIntelligenceResults?: BlueprintIntelligenceResult[];
  knowledgeGraph: {
    graphId: string;
    generatedAtUtc: string;
    nodeCount: number;
    edgeCount: number;
    activeRelationshipsCount: number;
    historicalRelationshipsCount: number;
    sampleEdges?: BlueprintKnowledgeEdge[];
  };
}

interface ScannedFileSummary {
  path: string;
  division: string;
  dddLayer: RepositoryTreeNode['dddLayer'];
  sizeBytes: number;
  imports: string[];
  importedBy: string[];
  hasUnitTests: boolean;
  classification: string;
}

interface RepositoryTreeResponsePayload {
  rootPath: string;
  gitRepositoryPresent: boolean;
  gitHeadSha: string | null;
  workspaceTreeFingerprintSha256: string;
  totalScannedFiles: number;
  tree: RepositoryTreeNode[];
  files: ScannedFileSummary[];
}

interface ImportRulesResponsePayload {
  readOnlyVerified: boolean;
  workspaceTreeFingerprintSha256: string;
  gitRepositoryPresent: boolean;
  gitHeadSha: string | null;
  verifiedAtUtc: string;
  rules: ImportRuleEvaluation[];
}

export const CodebaseArchitectureView: React.FC<CodebaseArchitectureViewProps> = ({
  onNavigateTab,
  liveRoadmapProgress = null,
  onOpenInvestigation,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState<RepoGovernanceTab>('OVERVIEW');
  const [specSubview, setSpecSubview] = useState<'ROADMAP' | 'RG_2_0' | 'EADI' | 'GEMINI_ARCH_001' | 'PPAIE_V1'>('ROADMAP');

  const [blueprint, setBlueprint] = useState<BlueprintSnapshotPayload | null>(null);
  const [blueprintLoading, setBlueprintLoading] = useState<boolean>(false);

  const [repoTreeData, setRepoTreeData] = useState<RepositoryTreeResponsePayload | null>(null);
  const [treeLoading, setTreeLoading] = useState<boolean>(false);
  const [treeQuery, setTreeQuery] = useState<string>('');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    src: true,
    'src/domain': true,
    'src/server': true,
    ATLAS: true,
  });
  const [selectedFilePath, setSelectedFilePath] = useState<string>('src/domain/architectureGovernanceContracts.ts');

  const [importRulesData, setImportRulesData] = useState<ImportRulesResponsePayload | null>(null);
  const [rulesRunning, setRulesRunning] = useState<boolean>(false);

  const [fullAudit, setFullAudit] = useState<FullRepositoryAuditReport | null>(null);
  const [auditLoading, setAuditLoading] = useState<boolean>(false);

  const [selectedDivisionId, setSelectedDivisionId] = useState<string | null>(null);
  const [selectedAdrId, setSelectedAdrId] = useState<string>('ADR-001');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [outboxEvents, setOutboxEvents] = useState<OutboxEventRecord[]>([]);
  const [fetchedRoadmap, setFetchedRoadmap] = useState<DynamicRoadmapProgressSummary | null>(null);
  const [copiedSha, setCopiedSha] = useState<boolean>(false);
  const [exportingAudit, setExportingAudit] = useState<boolean>(false);

  const handleCopySha = useCallback(() => {
    const sha = fullAudit?.workspaceTreeFingerprintSha256;
    if (!sha) return;
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(sha);
    }
    setCopiedSha(true);
    window.setTimeout(() => setCopiedSha(false), 1800);
  }, [fullAudit]);

  const handleExportAudit = useCallback(async () => {
    setExportingAudit(true);
    try {
      const res = await fetch('/api/architecture/full-audit/export?format=json');
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atlas-architecture-audit-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExportingAudit(false);
    }
  }, []);

  const specsSummary = summarizeArchitectureSpecsStatus();
  const roadmapProgress = getMasterRoadmapProgressSummary();
  const dynRoadmap = liveRoadmapProgress ?? fetchedRoadmap;
  const effectiveRoadmap = dynRoadmap ?? roadmapProgress;
  const effectivePhases = dynRoadmap?.phases ?? MASTER_ROADMAP_PHASES;

  const loadBlueprint = useCallback(async () => {
    setBlueprintLoading(true);
    try {
      const res = await fetch('/api/architecture/blueprint');
      if (!res.ok) return;
      const data = await safeParseJson<{ success?: boolean } & BlueprintSnapshotPayload>(res);
      if (data.success && Array.isArray(data.divisions)) {
        setBlueprint(data);
        if (!selectedDivisionId && data.divisions[0]) {
          setSelectedDivisionId(data.divisions[0].divisionId);
        }
      }
    } catch {
      // Transient fetch failure
    } finally {
      setBlueprintLoading(false);
    }
  }, [selectedDivisionId]);

  const loadRepositoryTree = useCallback(async (refresh = false) => {
    setTreeLoading(true);
    try {
      const res = await fetch(`/api/architecture/repository-tree${refresh ? '?refresh=true' : ''}`);
      if (!res.ok) return;
      const data = await safeParseJson<{ success?: boolean } & RepositoryTreeResponsePayload>(res);
      if (data.success && Array.isArray(data.tree)) {
        setRepoTreeData(data);
      }
    } catch {
      // Transient fetch failure
    } finally {
      setTreeLoading(false);
    }
  }, []);

  const loadImportRules = useCallback(async (forceRun = false) => {
    setRulesRunning(true);
    try {
      const res = forceRun
        ? await fetch('/api/architecture/import-rules/verify', { method: 'POST' })
        : await fetch('/api/architecture/import-rules');
      if (!res.ok) return;
      const data = await safeParseJson<{ success?: boolean } & ImportRulesResponsePayload>(res);
      if (data.success && Array.isArray(data.rules)) {
        setImportRulesData(data);
      }
    } catch {
      // Transient fetch failure
    } finally {
      setRulesRunning(false);
    }
  }, []);

  const loadFullAudit = useCallback(async (refresh = false) => {
    setAuditLoading(true);
    try {
      const res = await fetch(`/api/architecture/full-audit${refresh ? '?refresh=true' : ''}`);
      if (!res.ok) return;
      const data = await safeParseJson<{ success?: boolean; report?: FullRepositoryAuditReport }>(res);
      if (data.success && data.report) {
        setFullAudit(data.report);
      }
    } catch {
      // Transient fetch failure
    } finally {
      setAuditLoading(false);
    }
  }, []);

  const loadOutbox = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await authorizedFetch('/api/risk/authorizations');
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (data.success && Array.isArray(data.outboxEvents)) {
        setOutboxEvents(data.outboxEvents as OutboxEventRecord[]);
      }
    } catch {
      // Unauthenticated or offline
    }
  }, [isAuthenticated]);

  const loadLiveRoadmap = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/overview');
      if (!res.ok) return;
      const data = await safeParseJson<{
        success?: boolean;
        overview?: { dynamicRoadmapProgress?: DynamicRoadmapProgressSummary };
      }>(res);
      if (data.success && data.overview?.dynamicRoadmapProgress) {
        setFetchedRoadmap(data.overview.dynamicRoadmapProgress);
      }
    } catch {
      // Unauthenticated
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadBlueprint();
    void loadFullAudit(false);
  }, [loadBlueprint, loadFullAudit]);

  useEffect(() => {
    if (activeTab === 'TREE' && !repoTreeData) {
      void loadRepositoryTree(false);
    } else if (activeTab === 'IMPORT_LINTER' && !importRulesData) {
      void loadImportRules(false);
    } else if (activeTab === 'ENTITIES') {
      void loadOutbox();
    } else if (activeTab === 'SPECS_ROADMAP') {
      void loadLiveRoadmap();
    }
  }, [
    activeTab,
    sessionVersion,
    repoTreeData,
    importRulesData,
    loadRepositoryTree,
    loadImportRules,
    loadOutbox,
    loadLiveRoadmap,
  ]);

  useEffect(() => {
    const handleProgression = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        dynamicRoadmapProgress?: DynamicRoadmapProgressSummary;
      }>).detail;
      if (detail?.dynamicRoadmapProgress) {
        setFetchedRoadmap(detail.dynamicRoadmapProgress);
      }
    };
    window.addEventListener('atlas:cloud-autonomy-progression', handleProgression);
    return () => window.removeEventListener('atlas:cloud-autonomy-progression', handleProgression);
  }, []);

  const selectedFileRecord = useMemo(() => {
    if (!repoTreeData?.files) return null;
    return (
      repoTreeData.files.find((f) => f.path === selectedFilePath) ??
      repoTreeData.files.find((f) => f.path.includes(selectedFilePath)) ??
      repoTreeData.files[0] ??
      null
    );
  }, [repoTreeData, selectedFilePath]);

  const filteredFiles = useMemo(() => {
    if (!repoTreeData?.files) return [];
    const q = treeQuery.trim().toLowerCase();
    if (!q) return [];
    return repoTreeData.files.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        f.division.toLowerCase().includes(q) ||
        f.dddLayer.toLowerCase().includes(q)
    );
  }, [repoTreeData, treeQuery]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const renderTreeNodes = (nodes: RepositoryTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      if (node.kind === 'DIR') {
        const isOpen = Boolean(expandedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              className="w-full text-left py-1 px-1.5 rounded hover:bg-blue-500/10 flex items-center gap-1.5 text-xs font-mono text-slate-300 transition-colors"
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
            >
              {isOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              {isOpen ? (
                <FolderOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="font-semibold text-slate-200 truncate">{node.name}</span>
              <span className="text-[10px] text-slate-500 ml-auto shrink-0 tabular-nums">
                {node.children?.length ?? 0}
              </span>
            </button>
            {isOpen && node.children && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }
      const isSelected = selectedFileRecord?.path === node.path;
      return (
        <button
          key={node.path}
          type="button"
          onClick={() => setSelectedFilePath(node.path)}
          className={`w-full text-left py-1 px-1.5 rounded flex items-center gap-1.5 text-xs font-mono transition-colors ${
            isSelected
              ? 'atlas-nav-active text-blue-300 font-semibold'
              : 'text-slate-400 hover:bg-blue-500/10 hover:text-slate-200'
          }`}
          style={{ paddingLeft: `${depth * 14 + 20}px` }}
        >
          <FileCode2 className="w-3.5 h-3.5 shrink-0 text-slate-500" />
          <span className="truncate">{node.name}</span>
          <span className="text-[10px] text-slate-600 ml-auto shrink-0 tabular-nums">
            {node.sizeBytes ? `${(node.sizeBytes / 1024).toFixed(1)}k` : ''}
          </span>
        </button>
      );
    });
  };

  return (
    <div className="space-y-5">
      {/* Architecture Hub Header & Grouped Navigation */}
      <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[10px] border border-[#22D3EE]/35 bg-[#22D3EE]/12 text-[#22D3EE] flex items-center justify-center shrink-0">
              <Cpu className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-[18px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
                  Architecture Hub
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] border border-[#22C55E]/35 bg-[#22C55E]/10 text-[10px] font-mono uppercase tracking-[0.06em] font-semibold text-[#4ADE80]">
                  <Lock className="w-2.5 h-2.5" />
                  Read-Only
                </span>
                {blueprint?.architectureVersion && (
                  <span className="text-[10.5px] font-mono text-[var(--text-muted)]">
                    v{blueprint.architectureVersion.replace(/^v/i, '')}
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Live codebase map, VSIE dependency graph, import boundaries &amp; governance invariants.
              </p>
            </div>
          </div>

          {/* Crisp Action Button Toolbar */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('VSIE_GRAPH')}
              className="px-3 py-1.5 rounded-[8px] border border-[#22D3EE]/45 bg-[#22D3EE]/15 hover:bg-[#22D3EE]/25 text-[#22D3EE] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Network className="w-3.5 h-3.5" />
              <span>VSIE Graph</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadBlueprint();
                void loadFullAudit(true);
              }}
              className="px-3 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-primary)] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#60A5FA] ${blueprintLoading || auditLoading ? 'animate-spin' : ''}`} />
              <span>Re-Scan</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportAudit()}
              disabled={exportingAudit}
              title="Download full read-only audit JSON"
              className="px-3 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={handleCopySha}
              disabled={!fullAudit?.workspaceTreeFingerprintSha256}
              title="Copy workspace SHA-256 fingerprint"
              className="px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[11.5px] font-mono inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-40"
            >
              {copiedSha ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span className="text-[#4ADE80]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy SHA</span>
                </>
              )}
            </button>

            {onNavigateTab && (
              <>
                <span className="hidden sm:block w-px h-5 bg-[var(--border-subtle)] mx-0.5" />
                <button
                  type="button"
                  onClick={() => onNavigateTab('TOPOLOGY')}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[#3B82F6]/45 text-[var(--text-secondary)] hover:text-[#93C5FD] text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Workflow className="w-3.5 h-3.5" />
                  <span>Topology</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('AUDIT_GOVERNANCE')}
                  className="px-2.5 py-1.5 rounded-[8px] border border-[#3B82F6]/35 bg-[#3B82F6]/12 hover:bg-[#3B82F6]/20 text-[#93C5FD] text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Full Audit</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Organized 4-Group Navigation Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-shell)]/65 flex items-center gap-3 overflow-x-auto">
          {GOVERNANCE_TAB_GROUPS.map((grp, gIdx) => (
            <div key={grp.group} className="flex items-center gap-1.5 shrink-0">
              {gIdx > 0 && <span className="w-px h-5 bg-[var(--border-subtle)] mr-1.5" />}
              <span className="text-[9.5px] font-mono uppercase tracking-[0.07em] text-[var(--text-muted)] mr-0.5">
                {grp.group}
              </span>
              {grp.tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                const badge =
                  t.id === 'IMPORT_LINTER' && fullAudit
                    ? `${fullAudit.importRulesSummary.verifiedCount}/${fullAudit.importRulesSummary.totalRules}`
                    : t.id === 'ENTITIES' && fullAudit
                    ? String(fullAudit.entityAudit.discoveredSourceCount)
                    : null;

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors border ${
                      active
                        ? 'bg-[#22D3EE]/12 text-[#22D3EE] border-[#22D3EE]/35 font-semibold'
                        : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    <span>{t.label}</span>
                    {badge && (
                      <span
                        className={`text-[9.5px] font-mono tabular-nums px-1 py-[0.5px] rounded ${
                          active
                            ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
                            : 'bg-[var(--bg-panel)] text-[var(--text-muted)]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Interactive VSIE Canonical Architecture Graph */}
      {activeTab === 'VSIE_GRAPH' && (
        <VsieIntelligenceWorkspace onNavigateTab={onNavigateTab} />
      )}

      {/* VIEW 1: OVERVIEW COCKPIT */}
      {activeTab === 'OVERVIEW' && (
        <div className="space-y-4">
          {/* 4-Card KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Health &amp; Live Lock
                </span>
                <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight">
                {blueprint?.health.overallState ?? 'CHECKING'}
              </div>
              <div className="text-[11px] font-mono text-[#4ADE80]">
                LIVE_TRADING={blueprint?.health.liveTradingEnabled ? 'true' : 'false'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopySha}
              className="text-left rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 flex flex-col justify-between gap-2 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Workspace Fingerprint
                </span>
                {copiedSha ? (
                  <Check className="w-4 h-4 text-[#22C55E]" />
                ) : (
                  <Copy className="w-4 h-4 text-[#60A5FA]" />
                )}
              </div>
              <div className="text-[18px] font-mono font-semibold text-[#60A5FA] truncate">
                {fullAudit?.workspaceTreeFingerprintSha256?.slice(0, 14) ?? '—'}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                {fullAudit?.gitRepositoryPresent ? `Git ${fullAudit.gitHeadSha}` : 'Click to copy SHA-256'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ENTITIES')}
              className="text-left rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 flex flex-col justify-between gap-2 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Domain Entities
                </span>
                <Database className="w-4 h-4 text-[#22D3EE]" />
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[var(--text-primary)] leading-tight">
                {fullAudit
                  ? `${fullAudit.entityAudit.discoveredSourceCount} / ${fullAudit.entityAudit.targetEntityCount}`
                  : '— / 44'}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                Source-verified · zero padding
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('IMPORT_LINTER')}
              className="text-left rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 flex flex-col justify-between gap-2 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Import Rules
                </span>
                <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
              </div>
              <div className="text-[21px] font-semibold tabular-nums text-[#4ADE80] leading-tight">
                {fullAudit
                  ? `${fullAudit.importRulesSummary.verifiedCount}/${fullAudit.importRulesSummary.totalRules} OK`
                  : 'R01–R10'}
              </div>
              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                {fullAudit?.importRulesSummary.failedCount ?? 0} boundary violations
              </div>
            </button>
          </div>

          {/* Quick Jump Module Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(
              [
                {
                  tab: 'VSIE_GRAPH' as RepoGovernanceTab,
                  title: 'VSIE Intelligence Graph',
                  desc: 'Interactive system map, dependency blast radius & 5 visual modes.',
                  icon: Network,
                  accent: 'text-[#22D3EE] border-[#22D3EE]/30 bg-[#22D3EE]/10',
                },
                {
                  tab: 'DIVISIONS' as RepoGovernanceTab,
                  title: '10 Architectural Divisions',
                  desc: 'Authority boundaries, canonical folders & entity ownership.',
                  icon: Layers,
                  accent: 'text-[#60A5FA] border-[#3B82F6]/30 bg-[#3B82F6]/12',
                },
                {
                  tab: 'TREE' as RepoGovernanceTab,
                  title: 'Live Repository Tree',
                  desc: 'Real disk scanner browsing src/, domain, server & ATLAS/.',
                  icon: FolderOpen,
                  accent: 'text-[#EAB308] border-[#C9A227]/35 bg-[#C9A227]/10',
                },
                {
                  tab: 'IMPORT_LINTER' as RepoGovernanceTab,
                  title: 'Import Rule Verifier',
                  desc: 'Fingerprint-bound R01–R10 architectural boundary checks.',
                  icon: ShieldCheck,
                  accent: 'text-[#4ADE80] border-[#22C55E]/30 bg-[#22C55E]/10',
                },
                {
                  tab: 'PIPELINE_TRACES' as RepoGovernanceTab,
                  title: 'Pipeline Traces',
                  desc: 'Step-by-step stage transitions, abstentions & veto lineage.',
                  icon: Activity,
                  accent: 'text-[#22D3EE] border-[#22D3EE]/30 bg-[#22D3EE]/10',
                },
                {
                  tab: 'SPECS_ROADMAP' as RepoGovernanceTab,
                  title: 'Specs & Audit Matrix',
                  desc: 'Roadmap readiness, ADRs, Risk Guardian 2.0 & PPAIE specs.',
                  icon: BookOpen,
                  accent: 'text-[#93C5FD] border-[#3B82F6]/30 bg-[#3B82F6]/12',
                },
              ]
            ).map(({ tab, title, desc, icon: Icon, accent }) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className="group text-left rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]/80 p-3.5 transition-all flex items-start gap-3"
              >
                <div className={`w-9 h-9 rounded-[8px] border flex items-center justify-center shrink-0 ${accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                      {title}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[#22D3EE] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {desc}
                  </p>
                </div>
              </button>
            ))}
          </div>

          {/* Architectural Invariants Card */}
          {blueprint && (
            <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 space-y-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  Governance Invariants ({blueprint.architectureVersion})
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono uppercase tracking-[0.06em] font-semibold ${
                    blueprint.invariants.valid
                      ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#4ADE80]'
                      : 'border-[#EF4444]/35 bg-[#EF4444]/12 text-[#FCA5A5]'
                  }`}
                >
                  {blueprint.invariants.valid ? 'INVARIANTS VERIFIED' : 'INVARIANT VIOLATION'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11.5px] font-mono">
                <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 space-y-1">
                  <div className="text-[var(--text-muted)] text-[10.5px] uppercase tracking-[0.05em]">
                    Risk Guardian Exclusive
                  </div>
                  <div className="text-[#4ADE80] font-semibold">
                    {blueprint.invariants.riskGuardianExclusiveAuthVerified ? 'VERIFIED (Div 07)' : 'UNVERIFIED'}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 space-y-1">
                  <div className="text-[var(--text-muted)] text-[10.5px] uppercase tracking-[0.05em]">
                    Execution Boundary
                  </div>
                  <div className="text-[#4ADE80] font-semibold">
                    {blueprint.invariants.executionAuthorityExclusiveVerified ? 'VERIFIED (Server Only)' : 'UNVERIFIED'}
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 space-y-1">
                  <div className="text-[var(--text-muted)] text-[10.5px] uppercase tracking-[0.05em]">
                    No Silent Live Mutation
                  </div>
                  <div className="text-[#4ADE80] font-semibold">
                    {blueprint.invariants.noSilentLiveMutationVerified ? 'ENFORCED' : 'ALERT'}
                  </div>
                </div>
              </div>

              {fullAudit && (
                <div className="text-[11.5px] font-mono text-[var(--text-secondary)] flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <span>
                    {fullAudit.summaryCounts.functionalCount} Functional ·{' '}
                    {fullAudit.summaryCounts.partialCount} Partial ·{' '}
                    {fullAudit.summaryCounts.criticalGapsCount} Gaps
                  </span>
                  {onOpenInvestigation && (
                    <button
                      type="button"
                      onClick={() => onOpenInvestigation({ kind: 'ADR', id: 'ADR-001', label: 'Governance Audit Probe' })}
                      className="text-[#22D3EE] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span>Open Forensic Drawer</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: 10 DIVISIONS */}
      {activeTab === 'DIVISIONS' && blueprint && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 atlas-glass-panel rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Order</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Division</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Canonical Path</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Authoritative Entities</th>
                    <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                  {blueprint.divisions.map((div) => {
                    const divHealth = blueprint.health.divisionStates[div.divisionId] ?? 'HEALTHY';
                    const selected = selectedDivisionId === div.divisionId;
                    return (
                      <tr
                        key={div.divisionId}
                        onClick={() => setSelectedDivisionId(div.divisionId)}
                        className={`cursor-pointer transition-colors ${selected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'}`}
                      >
                        <td className="py-2.5 px-3 font-mono text-slate-400">{String(div.order).padStart(2, '0')}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-100">{div.name}</td>
                        <td className="py-2.5 px-3 font-mono text-blue-300">{div.canonicalDirectory}</td>
                        <td className="py-2.5 px-3 text-slate-400">{div.authoritativeDataOwned.join(', ')}</td>
                        <td className={`py-2.5 px-3 text-right font-mono font-semibold ${divHealth === 'HEALTHY' ? 'text-emerald-400' : 'text-blue-300'}`}>
                          {divHealth}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-4 p-4 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
            <div className="font-bold text-slate-100 font-sans border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              Division Authority Inspector
            </div>
            {(() => {
              const div = blueprint.divisions.find((d) => d.divisionId === selectedDivisionId) ?? blueprint.divisions[0];
              if (!div) return null;
              return (
                <div className="space-y-2.5">
                  <div className="text-blue-300 font-bold">{div.name}</div>
                  <div className="text-slate-400">Path: {div.canonicalDirectory}</div>
                  <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1">
                    <div>Risk Grant Permission: <span className={div.canGrantRiskAuthorization ? 'text-emerald-400' : 'text-slate-400'}>{String(div.canGrantRiskAuthorization)}</span></div>
                    <div>Broker Dispatch Permission: <span className={div.canDispatchBrokerOrders ? 'text-blue-300' : 'text-slate-400'}>{String(div.canDispatchBrokerOrders)}</span></div>
                    <div>Silent Live Strategy Mutation: <span className="text-rose-400">{String(div.canMutateLiveStrategy)}</span></div>
                  </div>
                  <div>
                    <div className="text-slate-400 mb-1">Owned Records:</div>
                    <ul className="space-y-1 text-slate-200">
                      {div.authoritativeDataOwned.map((o) => (
                        <li key={o}>· {o}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* VIEW 3: DDD LAYERS */}
      {activeTab === 'DDD_LAYERS' && (
        <div className="space-y-5">
          <div className="p-4 atlas-glass-panel rounded-xl space-y-1.5">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-400" />
              <span>Four-Tier DDD Architecture &amp; Strict Dependency Direction</span>
            </h3>
            <p className="text-xs text-slate-300">
              Dependencies flow strictly inward: Presentation → Application → Domain ← Infrastructure. Domain files remain 100% pure TypeScript with zero I/O or framework imports.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            {[
              {
                tier: '1. DOMAIN (PURE)',
                path: 'src/domain/**',
                rule: 'Allowed: other src/domain & pure types. Forbidden: fs, http, express, process.env, window.',
                examples: ['architectureGovernanceContracts.ts', 'riskAuthorization.ts', 'paperTradingEngine.ts', 'arateEngine.ts'],
                color: 'border-purple-500/30',
              },
              {
                tier: '2. APPLICATION',
                path: 'src/server/services/** & ATLAS/core/**',
                rule: 'Allowed: domain, ports, contracts. Coordinates use cases and state machines without raw Express coupling.',
                examples: ['repositoryAuditService.ts', 'controlTowerService.ts', 'centralOrchestrator.ts'],
                color: 'border-indigo-500/30',
              },
              {
                tier: '3. INFRASTRUCTURE',
                path: 'src/lib/** & ATLAS/infrastructure/**',
                rule: 'Allowed: KMS, Durable Store, Market Feed adapters, Broker vaults. Implements application ports.',
                examples: ['cryptoEnvelope.ts', 'durableServerStore.ts', 'riskSigningAuthority.ts'],
                color: 'border-blue-500/30',
              },
              {
                tier: '4. PRESENTATION / API',
                path: 'src/components/** & src/server/routes/**',
                rule: 'Forbidden: direct order routing, risk bypasses, or frontend broker signing.',
                examples: ['MasterCommandCentre.tsx', 'ArateEngineView.tsx', 'SharedAuditWorkspace.tsx', 'architectureAudit.routes.ts'],
                color: 'border-blue-500/30',
              },
            ].map((item) => (
              <div key={item.tier} className={`p-4 atlas-glass-panel ${item.color} rounded-xl space-y-2.5`}>
                <div className="font-mono font-bold text-slate-100">{item.tier}</div>
                <div className="font-mono text-[11px] text-blue-300">{item.path}</div>
                <p className="text-slate-300 leading-relaxed">{item.rule}</p>
                <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 font-mono text-[11px] text-slate-400 space-y-1">
                  {item.examples.map((ex) => (
                    <div key={ex} className="truncate">· {ex}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 4: ORCHESTRATOR */}
      {activeTab === 'ORCHESTRATOR' && blueprint && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div className="flex items-center gap-2">
              <Workflow className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-slate-100">
                11-Stage Central Orchestrator Mandatory Execution Sequence
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {blueprint.pipelineStages.length} Canonical Stages
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
            {blueprint.pipelineStages.map((stage, idx) => (
              <div key={stage} className="p-3 space-y-1">
                <div className="text-slate-500">STAGE {String(idx + 1).padStart(2, '0')}</div>
                <div className="font-semibold text-blue-300">{stage}</div>
                <div className="text-[11px] text-slate-400">
                  Non-bypassable sequential handoff · Fail-closed at Gate 07
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 5: ENTITIES */}
      {activeTab === 'ENTITIES' && (
        <div className="space-y-5">
          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  Entity Ownership &amp; Real Gap Matrix (Target: 44 Canonical Store Entities)
                </h3>
              </div>
              {fullAudit && (
                <span className="text-xs font-mono text-blue-300 tabular-nums">
                  Discovered in Source: {fullAudit.entityAudit.discoveredSourceCount} / {fullAudit.entityAudit.targetEntityCount} · Unverified/Missing: {fullAudit.entityAudit.missingFromTargetCount}
                </span>
              )}
            </div>

            {fullAudit && (
              <div className="p-3 bg-blue-950/25 border border-blue-500/35 rounded-lg text-xs font-mono text-blue-200">
                {fullAudit.entityAudit.honestGapNote}
              </div>
            )}

            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
              {CANONICAL_44_ENTITIES.map((grp) => (
                <div key={grp.domain} className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-blue-300">{grp.domain}</span>
                    <span className="text-[10px] text-slate-500">{grp.entities.length} declared</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                    {grp.entities.map((ent, idx) => {
                      const auditEnt = fullAudit?.entityAudit.entities.find((e) => e.entityName === ent);
                      const ok = auditEnt && auditEnt.implementationState === 'FUNCTIONAL';
                      return (
                        <React.Fragment key={ent}>
                          {idx > 0 && <span aria-hidden="true" className="text-slate-600">·</span>}
                          <span
                            className={ok ? 'text-emerald-300 font-semibold' : 'text-slate-400'}
                            title={auditEnt ? `${auditEnt.classification} · ${auditEnt.implementationState}` : 'Catalog entry'}
                          >
                            {ent}
                          </span>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="atlas-glass-panel rounded-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-100">
                Live OUTBOX_EVENTS Stream ({outboxEvents.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadOutbox()}
                className="atlas-glass-subnode px-2.5 py-1 text-xs font-mono rounded-lg text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh Outbox</span>
              </button>
            </div>
            {outboxEvents.length === 0 ? (
              <div className="p-6 text-center text-xs font-mono text-slate-400">
                Evaluate strategies or submit authorized paper orders to observe live transactional OUTBOX_EVENTS.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">Outbox ID</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Event Type</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Aggregate</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {outboxEvents.slice(0, 12).map((ev) => (
                      <tr key={ev.outboxId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3 text-blue-300">{ev.outboxId}</td>
                        <td className="py-2.5 px-3 text-slate-100 font-semibold">{ev.eventType}</td>
                        <td className="py-2.5 px-3 text-slate-400">{ev.aggregateType} · {ev.aggregateId}</td>
                        <td className="py-2.5 px-3 text-emerald-400">{ev.status}</td>
                        <td className="py-2.5 px-3 text-right text-slate-400">{ev.createdAtIso}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 6: REAL REPOSITORY TREE (replaces static <pre> defect) */}
      {activeTab === 'TREE' && (
        <div className="space-y-4">
          <div className="p-4 atlas-glass-panel rounded-xl flex items-center justify-between flex-wrap gap-3 text-xs font-mono">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-bold text-slate-100">LIVE WORKSPACE FILESYSTEM SCANNER (READ-ONLY)</span>
              <span className="text-emerald-400">
                {repoTreeData ? `${repoTreeData.totalScannedFiles} real files scanned` : 'Scanning workspace...'}
              </span>
              {repoTreeData && (
                <span className="text-blue-300">
                  {repoTreeData.gitRepositoryPresent
                    ? `Git HEAD: ${repoTreeData.gitHeadSha}`
                    : `No .git folder · Tree SHA-256: ${repoTreeData.workspaceTreeFingerprintSha256.slice(0, 14)}`}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={treeQuery}
                  onChange={(e) => setTreeQuery(e.target.value)}
                  placeholder="Filter path, layer, division..."
                  className="atlas-input pl-8 pr-3 py-1 rounded-lg text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadRepositoryTree(true)}
                className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${treeLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Disk</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 p-3 atlas-glass-panel rounded-xl max-h-[540px] overflow-y-auto">
              {!repoTreeData ? (
                <div className="p-6 text-center text-xs font-mono text-slate-400">Loading real workspace tree...</div>
              ) : treeQuery.trim() ? (
                <div className="space-y-1">
                  <div className="text-[11px] font-mono text-slate-400 px-2 pb-1">
                    {filteredFiles.length} matching file(s)
                  </div>
                  {filteredFiles.slice(0, 120).map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setSelectedFilePath(f.path)}
                      className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-mono flex items-center justify-between gap-2 transition-colors ${
                        selectedFileRecord?.path === f.path
                          ? 'atlas-nav-active text-blue-300 font-semibold'
                          : 'text-slate-300 hover:bg-blue-500/10'
                      }`}
                    >
                      <span className="truncate">{f.path}</span>
                      <span className="text-[10px] text-slate-500 shrink-0">{f.dddLayer}</span>
                    </button>
                  ))}
                </div>
              ) : (
                renderTreeNodes(repoTreeData.tree)
              )}
            </div>

            <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
              <div className="font-bold text-slate-100 font-sans border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                File Provenance &amp; Dependency Inspector
              </div>
              {selectedFileRecord ? (
                <div className="space-y-3">
                  <div>
                    <div className="text-slate-500 text-[11px]">Path</div>
                    <div className="text-blue-300 font-semibold break-all">{selectedFileRecord.path}</div>
                  </div>
                  <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    <div className="p-2.5">
                      <span className="text-slate-500 block text-[10px]">DDD Layer</span>
                      <span className="text-slate-100">{selectedFileRecord.dddLayer}</span>
                    </div>
                    <div className="p-2.5">
                      <span className="text-slate-500 block text-[10px]">Division</span>
                      <span className="text-slate-100 truncate block">{selectedFileRecord.division}</span>
                    </div>
                    <div className="p-2.5">
                      <span className="text-slate-500 block text-[10px]">Size / Tests</span>
                      <span className="text-slate-100">
                        {(selectedFileRecord.sizeBytes / 1024).toFixed(1)} KB · {selectedFileRecord.hasUnitTests ? 'Has Tests' : 'No Direct Test'}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <span className="text-slate-500 block text-[10px]">Reverse Dependencies</span>
                      <span className="text-emerald-300">{selectedFileRecord.importedBy.length} importer(s)</span>
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-400 mb-1">Parsed Imports ({selectedFileRecord.imports.length}):</div>
                    <div className="max-h-36 overflow-y-auto p-2.5 border border-slate-300/70 dark:border-slate-700/60 rounded-lg space-y-1 text-[11px] text-slate-300">
                      {selectedFileRecord.imports.length === 0 ? (
                        <span className="text-slate-500">Zero external or relative imports.</span>
                      ) : (
                        selectedFileRecord.imports.map((imp) => <div key={imp}>→ {imp}</div>)
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-400 mb-1">Imported By ({selectedFileRecord.importedBy.length}):</div>
                    <div className="max-h-28 overflow-y-auto p-2.5 border border-slate-300/70 dark:border-slate-700/60 rounded-lg space-y-1 text-[11px] text-slate-400">
                      {selectedFileRecord.importedBy.length === 0 ? (
                        <span>Leaf or dynamic entry point</span>
                      ) : (
                        selectedFileRecord.importedBy.map((src) => <div key={src}>← {src}</div>)
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-slate-400">Select a file from the real repository tree to inspect metadata.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 7: CONTRACTS */}
      {activeTab === 'CONTRACTS' && (
        <div className="p-4 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100">
              IntelligenceContracts Audit (Schema vs Empirical Calibration N ≥ 30)
            </h3>
            <span className="text-xs font-mono text-blue-300">
              N &lt; 30 flagged UNVERIFIED_HEURISTIC
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
            {(fullAudit?.intelligenceContracts ?? []).map((c) => (
              <div key={c.contractId} className="p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-100">{c.name}</span>
                  <span
                    className={
                      c.semanticStatus === 'VERIFIED_EMPIRICAL'
                        ? 'text-emerald-400'
                        : 'text-blue-300'
                    }
                  >
                    {c.semanticStatus}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Schema Valid: {String(c.schemaValid)} · Calibration: {c.calibrationStatus} · N={c.sampleCount ?? 'UNKNOWN'}
                </div>
                <div className="text-[11px] text-slate-300">{c.notes}</div>
                <div className="text-[10px] text-slate-500">
                  {c.evidenceClassification} · {c.sourcePath}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 8: KNOWLEDGE GRAPH */}
      {activeTab === 'KNOWLEDGE_GRAPH' && blueprint && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Institutional Knowledge Graph Lineage ({blueprint.knowledgeGraph.nodeCount} Nodes · {blueprint.knowledgeGraph.edgeCount} Edges)
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {blueprint.knowledgeGraph.activeRelationshipsCount} Active · {blueprint.knowledgeGraph.historicalRelationshipsCount} Historical
            </span>
          </div>
          <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
            <table className="w-full text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Edge ID</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Relationship</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Validation</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Confidence</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Temporal Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {(blueprint.knowledgeGraph.sampleEdges ?? []).map((edge) => (
                  <tr key={edge.edgeId} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3 text-blue-300 font-semibold">{edge.edgeId}</td>
                    <td className="py-2.5 px-3 text-slate-200">{edge.fromNodeId} → {edge.relationType} → {edge.toNodeId}</td>
                    <td className="py-2.5 px-3 text-blue-300">{edge.validationStatus}</td>
                    <td className="py-2.5 px-3 text-slate-300">{(edge.confidence * 100).toFixed(0)}%</td>
                    <td className={`py-2.5 px-3 text-right font-semibold ${edge.isHistorical ? 'text-slate-500' : 'text-emerald-400'}`}>
                      {edge.isHistorical ? 'HISTORICAL' : 'ACTIVE'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 9: LIVE READ-ONLY IMPORT RULES R01..R10 */}
      {activeTab === 'IMPORT_LINTER' && (
        <div className="space-y-4">
          <div className="p-5 atlas-glass-panel rounded-xl flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  Fingerprint-Bound Import Architecture Rules (R01–R10)
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 font-mono">
                Read-only verification against real TypeScript &amp; Python imports · Fingerprint: {importRulesData?.workspaceTreeFingerprintSha256?.slice(0, 16) ?? '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadImportRules(true)}
              disabled={rulesRunning}
              className="atlas-btn-primary px-3.5 py-2 text-xs font-mono font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Play className={`w-3.5 h-3.5 ${rulesRunning ? 'animate-spin' : ''}`} />
              <span>{rulesRunning ? 'Verifying Read-Only...' : 'Run R01–R10 Verification'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
            {(importRulesData?.rules ?? fullAudit?.importRulesSummary.rules ?? []).map((rule) => (
              <div key={rule.ruleId} className="p-4 atlas-glass-panel rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-blue-300">
                    {rule.ruleId} · {rule.title}
                  </span>
                  <span
                    className={`text-[11px] font-bold shrink-0 tabular-nums ${
                      rule.state === 'VERIFIED'
                        ? 'text-emerald-400'
                        : rule.state === 'FAILED'
                        ? 'text-rose-400'
                        : 'text-blue-300'
                    }`}
                  >
                    {rule.state} ({rule.violationCount})
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Source: {rule.sourceLayer} · Forbidden: {rule.forbiddenTarget}
                </div>
                <div className="text-[10px] text-slate-500">
                  Verified: {rule.verifiedAtUtc} · Tree: {rule.verifiedAgainstFingerprint.slice(0, 12)} · {rule.evidenceClassification}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 10: ADRS */}
      {activeTab === 'ADRS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-2.5 text-xs font-mono">
            <div className="font-bold text-slate-100 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              Architectural Decision Records ({fullAudit?.adrs.length ?? 0})
            </div>
            {(fullAudit?.adrs ?? []).map((adr) => (
              <button
                key={adr.adrId}
                type="button"
                onClick={() => setSelectedAdrId(adr.adrId)}
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  selectedAdrId === adr.adrId
                    ? 'bg-blue-500/12 border-blue-500/50 text-slate-100'
                    : 'atlas-glass-subnode text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-bold text-blue-300">{adr.adrId}</span>
                  <span className={adr.gapFlag === 'OK' ? 'text-emerald-400' : 'text-blue-300'}>
                    {adr.state} · {adr.gapFlag}
                  </span>
                </div>
                <div className="font-sans font-semibold">{adr.title}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-7 p-5 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
            {(() => {
              const adr = (fullAudit?.adrs ?? []).find((a) => a.adrId === selectedAdrId) ?? fullAudit?.adrs[0];
              if (!adr) return <div className="text-slate-400">Loading ADR audit...</div>;
              return (
                <>
                  <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 gap-2">
                    <div>
                      <span className="text-blue-300 font-bold">{adr.adrId}</span>
                      <h3 className="text-sm font-bold text-slate-100 font-sans">{adr.title}</h3>
                    </div>
                    <span className="text-[11px] font-semibold text-blue-300 shrink-0">
                      {adr.state}
                    </span>
                  </div>
                  <p className="text-slate-300 font-sans leading-relaxed">{adr.summary}</p>
                  <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1.5 text-[11px]">
                    <div>TS Spec Present: <span className="text-emerald-400">{String(adr.hasSourceSpec)}</span></div>
                    <div>Markdown on Disk (docs/ADR): <span className={adr.hasDiskMarkdownFile ? 'text-emerald-400' : 'text-blue-300'}>{String(adr.hasDiskMarkdownFile)}</span></div>
                    <div>Classification: <span className="text-blue-300">{adr.evidenceClassification}</span> · State: <span className="text-slate-200">{adr.implementationState}</span></div>
                    <div>Gap Flag: <span className={adr.gapFlag === 'OK' ? 'text-emerald-400' : 'text-blue-300'}>{adr.gapFlag}</span></div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* VIEW 11: 12-CATEGORY RUNBOOKS */}
      {activeTab === 'RUNBOOKS' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100">
              12-Category Operational Runbooks &amp; Safety-Bypass Check
            </h3>
            <span className="text-xs font-mono text-emerald-400">Zero Safety Bypasses Permitted</span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
            {(fullAudit?.runbooks ?? []).map((rb) => (
              <div key={rb.runbookId} className="p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-blue-300 font-bold">{rb.runbookId}</span>
                  <span className={rb.blockerFlag ? 'text-rose-400' : rb.implementationState === 'FUNCTIONAL' ? 'text-emerald-400' : 'text-blue-300'}>
                    {rb.implementationState}
                  </span>
                </div>
                <div className="font-sans font-semibold text-slate-100">{rb.title}</div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  Category: {rb.category} · Steps: {rb.executableStepsCount} · DryRun: {String(rb.dryRunVerified)}
                </div>
                {rb.blockerFlag && (
                  <div className="text-[11px] text-blue-300 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{rb.blockerFlag}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 12: PIPELINE TRACES */}
      {activeTab === 'PIPELINE_TRACES' && blueprint && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100">
              11-Stage Pipeline Execution Traces (Distinguishing ABSTAINED / BLOCKED / NOT REACHED)
            </h3>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {(blueprint.recentPipelineRuns ?? []).length} Run(s)
            </span>
          </div>

          {!blueprint.recentPipelineRuns || blueprint.recentPipelineRuns.length === 0 ? (
            <div className="p-6 text-center text-xs font-mono text-slate-400 border border-slate-300/70 dark:border-slate-700/60 rounded-lg">
              No pipeline cycles recorded yet. Runs appear as ARATE / Orchestrator evaluates instruments.
            </div>
          ) : (
            <div className="space-y-4">
              {blueprint.recentPipelineRuns.slice(0, 5).map((run) => {
                const isSelected = (selectedRunId ?? blueprint.recentPipelineRuns?.[0]?.runId) === run.runId;
                return (
                  <div
                    key={run.runId}
                    onClick={() => setSelectedRunId(run.runId)}
                    className={`p-4 rounded-xl border cursor-pointer space-y-2 text-xs font-mono transition-colors ${
                      isSelected ? 'bg-blue-500/[0.08] border-blue-500/50' : 'border-slate-300/70 dark:border-slate-700/60 hover:border-blue-500/35'
                    }`}
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-blue-300 font-bold">{run.runId}</span>
                        <span className="text-slate-100 font-semibold">{run.symbol}</span>
                        <span className="text-slate-500">{run.correlationId}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400 tabular-nums">{run.transitions.length}/11 Reached</span>
                        {onOpenInvestigation && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInvestigation({
                                kind: 'EVENT_TRACE',
                                id: run.runId,
                                correlationId: run.correlationId,
                              });
                            }}
                            className="px-2.5 py-1 rounded-md atlas-glass-subnode text-blue-300 whitespace-nowrap shrink-0"
                          >
                            Trace Drawer
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {run.transitions.map((tr, i) => (
                        <div key={`${run.runId}-${i}`} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-slate-300 truncate">
                            {tr.stage} · {tr.detail}
                          </span>
                          <span
                            className={
                              tr.outcome === 'PASSED'
                                ? 'text-emerald-400 shrink-0'
                                : tr.outcome === 'VETOED'
                                ? 'text-rose-400 shrink-0'
                                : 'text-blue-300 shrink-0'
                            }
                          >
                            {tr.outcome}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 13: SPECS & ROADMAP */}
      {activeTab === 'SPECS_ROADMAP' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Integrated Specifications: Master Roadmap v1.0, Risk Guardian 2.0 &amp; EADI
              </h3>
              <div className="flex items-center flex-wrap gap-2 text-xs text-slate-400 mt-1 font-mono tabular-nums">
                <span>Tier: {dynRoadmap?.currentAutonomyLevel ?? 'L0_SHADOW_PAPER'}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400">Live Trading: Hard-Locked Off</span>
                <span aria-hidden="true">·</span>
                <span>TZ: {specsSummary.defaultCalendarTimezone}</span>
                <span aria-hidden="true">·</span>
                <span>{specsSummary.trimestersCount} Trimesters / {specsSummary.masterPhasesCount} Phases</span>
              </div>
            </div>

            <div className="atlas-segmented-group flex items-center gap-1 p-1 rounded-lg text-xs font-mono flex-wrap">
              {(
                [
                  { id: 'ROADMAP', label: 'Master Roadmap (0–13)' },
                  { id: 'RG_2_0', label: 'Risk Guardian 2.0' },
                  { id: 'EADI', label: `EADI (${specsSummary.eadiModulesCount} Mod)` },
                  { id: 'GEMINI_ARCH_001', label: 'Gemini ARCH-001' },
                  { id: 'PPAIE_V1', label: `PPAIE v1.0 (${specsSummary.ppaieModulesCount} Mod)` },
                ] as const
              ).map((sv) => (
                <button
                  key={sv.id}
                  type="button"
                  onClick={() => setSpecSubview(sv.id)}
                  className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    specSubview === sv.id ? 'atlas-nav-active text-blue-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sv.label}
                </button>
              ))}
            </div>
          </div>

          {specSubview === 'ROADMAP' && (
            <div className="space-y-4">
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
                {MASTER_TRIMESTERS.map((tri) => {
                  const triProg = effectiveRoadmap.trimesters.find((t) => t.id === tri.id);
                  const pct = triProg?.progressPct ?? 0;
                  return (
                    <div key={tri.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                        <span className="text-xs font-semibold text-slate-100">{tri.name}</span>
                        <span className="text-xs font-mono text-blue-300 tabular-nums shrink-0">{pct}%</span>
                      </div>
                      <svg viewBox="0 0 100 6" className="w-full h-1.5 overflow-visible" aria-hidden="true">
                        <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                        <rect
                          x="0"
                          y="0"
                          width={Math.min(100, Math.max(pct > 0 ? 2 : 0, pct))}
                          height="6"
                          rx="3"
                          fill="var(--status-green)"
                        />
                      </svg>
                      <p className="text-xs text-slate-300">{tri.scope}</p>
                    </div>
                  );
                })}
              </div>

              <div className="text-xs text-slate-400 font-mono tabular-nums">
                Overall Progress: {effectiveRoadmap.overallProgressPct}% ({effectiveRoadmap.implementedOrBeyondCount}/{effectiveRoadmap.totalPhases} Built · {effectiveRoadmap.validatedCount}/{effectiveRoadmap.totalPhases} Validated) · Gate Lifecycle: {MASTER_PHASE_GATE_LIFECYCLE.join(' → ')}
              </div>

              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Phase</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Focus</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Gate State</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">Verified Repository Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {effectivePhases.map((phase) => (
                      <tr key={phase.phaseNumber} className="hover:bg-slate-500/[0.04] transition-colors">
                        <td className="py-2.5 px-3 font-mono text-blue-300 whitespace-nowrap">{phase.phaseLabel}</td>
                        <td className="py-2.5 px-3 text-slate-100">{phase.engineeringFocus}</td>
                        <td className="py-2.5 px-3 font-mono text-emerald-400 whitespace-nowrap">{phase.gateStatus}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-300">{phase.verifiedEvidence.join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {specSubview === 'RG_2_0' && (
            <div className="space-y-4">
              <div className="text-xs font-mono text-slate-300">
                Taxonomy ({RG_DECISION_TAXONOMY.length}): <span className="text-blue-300">{RG_DECISION_TAXONOMY.join(' · ')}</span>
              </div>
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">ID</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Subsystem</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Mapped Paths</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {RISK_GUARDIAN_2_0_SUBSYSTEMS.map((sub) => (
                      <tr key={sub.id} className="hover:bg-slate-500/[0.04] transition-colors">
                        <td className="py-2.5 px-3 font-mono text-blue-300">{sub.id}</td>
                        <td className="py-2.5 px-3 text-slate-100">{sub.name}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-400">{sub.mappedPaths.join(' · ')}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400">{sub.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-xs font-mono text-slate-400">
                Forensic Leads Resolved/Isolated: {RISK_GUARDIAN_FORENSIC_LEADS.length} tracked
              </div>
            </div>
          )}

          {specSubview === 'EADI' && (
            <div className="space-y-4">
              <div className="text-xs font-mono text-slate-400">
                Mandatory Provenance Tags: <span className="text-blue-300">{EADI_PROVENANCE_TAGS.join(' · ')}</span>
              </div>
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">#</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">EADI Module</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Mapped Desk Tabs</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {EADI_PRIMARY_MODULES.map((mod) => (
                      <tr key={mod.moduleNumber} className="hover:bg-slate-500/[0.04] transition-colors">
                        <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">{String(mod.moduleNumber).padStart(2, '0')}</td>
                        <td className="py-2.5 px-3 text-slate-100 font-medium">{mod.name}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1.5 font-mono">
                            {mod.mappedDeskTabs.map((tabId) =>
                              onNavigateTab ? (
                                <button
                                  key={tabId}
                                  type="button"
                                  onClick={() => onNavigateTab(tabId)}
                                  className="px-2 py-0.5 rounded-md atlas-glass-subnode text-blue-300 whitespace-nowrap"
                                >
                                  {tabId}
                                </button>
                              ) : (
                                <span key={tabId} className="text-blue-300">{tabId}</span>
                              )
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400">{mod.alignmentStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {specSubview === 'GEMINI_ARCH_001' && (
            <div className="space-y-4 text-xs">
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
                {GEMINI_EVALUATION_ARMS.map((arm) => (
                  <div key={arm.armId} className="p-3.5 space-y-1">
                    <div className="font-mono font-semibold text-blue-300">{arm.name}</div>
                    <p className="text-slate-300">{arm.configuration}</p>
                  </div>
                ))}
              </div>
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 font-mono">
                {GEMINI_ARCH_001_COMPONENTS.map((comp) => (
                  <div key={comp.componentNumber} className="p-3.5">
                    <div className="text-slate-100 font-bold">{comp.name}</div>
                    <div className="text-blue-300 text-[11px]">{comp.mappedRepoPath} · {comp.status}</div>
                  </div>
                ))}
              </div>
              <div className="text-slate-400 font-mono">
                {GEMINI_ARCH_PHASES.length} Phases · {GEMINI_FORBIDDEN_ACTIONS.length} Forbidden Rules · {GEMINI_ARCH_BLOCKERS.length} Blockers Tracked · Verified Check <CheckCircle2 className="inline w-3.5 h-3.5 text-emerald-400" />
              </div>
            </div>
          )}

          {specSubview === 'PPAIE_V1' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono text-slate-300">
                <span>Schema: <span className="text-blue-300">{PPAIE_V1_INVARIANTS.schemaVersion}</span></span>
                <span>Min Quant Sample: <span className="text-blue-300">N &gt;= {PPAIE_V1_INVARIANTS.minQuantitativeSampleSize}</span></span>
                <span>Wilson CI: <span className="text-blue-300">{Math.round(PPAIE_V1_INVARIANTS.wilsonConfidenceLevel * 100)}%</span></span>
                <span className="text-emerald-400">Authority: Advisory Only (Zero Execution / Grant Rights)</span>
              </div>
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">Module</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Name</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Contract &amp; Mathematical Invariant</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Repository Path</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {PPAIE_V1_MODULES.map((mod) => (
                      <tr key={mod.id} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3 font-mono text-blue-300 whitespace-nowrap">{mod.id}</td>
                        <td className="py-2.5 px-3 text-slate-100 font-medium">{mod.name}</td>
                        <td className="py-2.5 px-3 text-slate-300">{mod.formulaOrContract}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-400">{mod.mappedRepoPath}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-400">{mod.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
