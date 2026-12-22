// Pure Domain Layer — Visual Systems Intelligence Engine (VSIE) Canonical Graph Model
// Single canonical graph representation for all 5 visualization modes:
//   ARCHITECTURE | DEPENDENCY | INFORMATION_FLOW | KNOWLEDGE | CHANGE_IMPACT
//
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Governance Hard-Locks (V1.1 Spec Part 13):
// - Strictly READ_ONLY analysis & presentation.
// - Never grants execution, authorization, or strategy mutation rights.
// - Explicitly distinguishes PROPOSED, ANALYZED, AUTHORIZED, and ELIGIBLE states.
// - Explicitly classifies evidence as VERIFIED, INFERRED, or UNVERIFIED.

export type VsieEvidenceStatus = 'VERIFIED' | 'INFERRED' | 'UNVERIFIED';

export type VsieGovernanceState =
  | 'READ_ONLY'
  | 'PROPOSED'
  | 'ANALYZED'
  | 'ELIGIBLE'
  | 'AUTHORIZED'
  | 'LOCKED_SAFE'
  | 'ENFORCED';

export type VsieComponentType =
  | 'EXTERNAL_FEED'
  | 'DIVISION'
  | 'ENGINE'
  | 'SERVICE'
  | 'MODULE'
  | 'DATABASE'
  | 'GOVERNANCE_GATE'
  | 'BROKER_ADAPTER'
  | 'CONTAINMENT_GROUP'
  | 'ENTITY';

export type VsieLayerKey =
  | 'EXTERNAL'
  | 'INGESTION'
  | 'DOMAIN'
  | 'APPLICATION'
  | 'GOVERNANCE'
  | 'EXECUTION'
  | 'PERSISTENCE'
  | 'PRESENTATION';

export type VsieEdgeType =
  | 'DEPENDENCY'
  | 'DATA_FLOW'
  | 'CONTROL_FLOW'
  | 'AUTHORIZATION_FLOW'
  | 'AUDIT_FLOW'
  | 'CONTAINMENT';

export type VsieVisualizationMode =
  | 'ARCHITECTURE'
  | 'DEPENDENCY'
  | 'INFORMATION_FLOW'
  | 'KNOWLEDGE'
  | 'CHANGE_IMPACT';

export type VsieHealthStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'UNKNOWN';

export interface VsieNode {
  id: string;
  name: string;
  subtitle: string;
  componentType: VsieComponentType;
  division: string;
  layer: VsieLayerKey;
  description: string;
  ownerTeam: string;
  ownerInitials: string;
  implementationStatus: 'IMPLEMENTED' | 'PARTIAL' | 'PLANNED';
  healthStatus: VsieHealthStatus;
  evidenceStatus: VsieEvidenceStatus;
  governanceState: VsieGovernanceState;
  sourceFiles: string[];
  evidenceRefs: string[];
  targetDeskTab?: string;
  metrics?: Record<string, string | number>;
  position: { x: number; y: number };
  parentGroupId?: string;
  width?: number;
  height?: number;
  isCriticalPathNode?: boolean;
  zoneChips?: string[];
}

export interface VsieEdge {
  id: string;
  source: string;
  target: string;
  relationType: VsieEdgeType;
  label?: string;
  verificationStatus: VsieEvidenceStatus;
  evidenceRefs: string[];
  isCriticalPath?: boolean;
  modes?: VsieVisualizationMode[];
}

export interface VsieLayerSummaryMetrics {
  codeRepository: {
    modulesCount: number;
    resourcesCount: number;
    importRulesPassed: number;
    importRulesTotal: number;
    domainPurityPassed: boolean;
    driftDetected: boolean;
    fingerprintShort: string;
    gitPresent: boolean;
  };
  infrastructureRuntime: {
    divisionsCount: number;
    feedsConnected: number;
    feedsTotal: number;
    brokersConnected: number;
    brokersTotal: number;
    resourcesCount: number;
    compliancePct: number;
    healthLabel: string;
  };
  businessRiskGovernance: {
    servicesCount: number;
    slosPassing: number;
    slosTotal: number;
    uptimePct: number;
    autonomyLevel: string;
    liveTradingLocked: boolean;
    killSwitchState: string;
    openIncidentsCount: number;
  };
}

export interface VsieCanonicalGraph {
  schemaVersion: 'vsie-1.1';
  generatedAtUtc: string;
  sourceKind: 'LIVE_REPOSITORY_AUDIT' | 'BASELINE_INFERRED';
  readOnlyPresentation: true;
  liveTradingLocked: true;
  nodes: VsieNode[];
  edges: VsieEdge[];
  summary: VsieLayerSummaryMetrics;
  criticalPathNodeIds: string[];
  criticalPathEdgeIds: string[];
  verificationCounts: {
    verifiedNodes: number;
    inferredNodes: number;
    unverifiedNodes: number;
    verifiedEdges: number;
    inferredEdges: number;
    unverifiedEdges: number;
  };
}

export interface VsieBlastRadiusAnalysis {
  selectedNodeId: string;
  selectedNode: VsieNode;
  statusPill: 'CRITICAL PATH DETECTED' | 'VERIFIED' | 'INFERRED' | 'UNVERIFIED';
  pathChain: string[];
  pathChainSummary: string;
  upstreamIds: string[];
  downstreamIds: string[];
  impactedCount: number;
  confidencePct: number;
  confidenceLabel: 'High' | 'Medium' | 'Low';
  impactSeverity: 'High' | 'Medium' | 'Low';
  potentialImpactSummary: string;
  ownerTeam: string;
  ownerInitials: string;
  sparklineValues: number[];
  governanceDisclaimer: string;
  evidenceRefs: string[];
  sourceFiles: string[];
}

export interface VsieChangeImpactReport {
  targetNodeId: string;
  targetNodeName: string;
  directDependents: VsieNode[];
  indirectDependents: VsieNode[];
  affectedDivisions: string[];
  requiredVerificationSteps: string[];
  readOnlyAnalysis: true;
}

export interface VsieGraphFilterState {
  evidenceStatus: 'ALL' | VsieEvidenceStatus;
  layer: 'ALL' | VsieLayerKey;
  searchQuery: string;
  onlyCriticalPath: boolean;
}

export function countVerificationStatuses(
  nodes: readonly VsieNode[],
  edges: readonly VsieEdge[]
): VsieCanonicalGraph['verificationCounts'] {
  return {
    verifiedNodes: nodes.filter((n) => n.evidenceStatus === 'VERIFIED').length,
    inferredNodes: nodes.filter((n) => n.evidenceStatus === 'INFERRED').length,
    unverifiedNodes: nodes.filter((n) => n.evidenceStatus === 'UNVERIFIED').length,
    verifiedEdges: edges.filter((e) => e.verificationStatus === 'VERIFIED').length,
    inferredEdges: edges.filter((e) => e.verificationStatus === 'INFERRED').length,
    unverifiedEdges: edges.filter((e) => e.verificationStatus === 'UNVERIFIED').length,
  };
}

export function filterVsieGraphForMode(
  graph: VsieCanonicalGraph,
  mode: VsieVisualizationMode,
  filter: Partial<VsieGraphFilterState> = {}
): { nodes: VsieNode[]; edges: VsieEdge[] } {
  const q = (filter.searchQuery ?? '').trim().toLowerCase();
  const evFilter = filter.evidenceStatus ?? 'ALL';
  const layerFilter = filter.layer ?? 'ALL';
  const onlyCrit = Boolean(filter.onlyCriticalPath);

  const visibleEdges = graph.edges.filter((edge) => {
    if (edge.modes && edge.modes.length > 0 && !edge.modes.includes(mode)) {
      return false;
    }
    if (mode === 'DEPENDENCY' && edge.relationType === 'CONTAINMENT') return false;
    if (
      mode === 'INFORMATION_FLOW' &&
      edge.relationType !== 'DATA_FLOW' &&
      edge.relationType !== 'CONTROL_FLOW' &&
      edge.relationType !== 'AUTHORIZATION_FLOW' &&
      edge.relationType !== 'AUDIT_FLOW'
    ) {
      return false;
    }
    if (evFilter !== 'ALL' && edge.verificationStatus !== evFilter) return false;
    if (onlyCrit && !edge.isCriticalPath) return false;
    return true;
  });

  const matchingNodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (node.componentType === 'CONTAINMENT_GROUP') {
      if (mode === 'ARCHITECTURE' && evFilter === 'ALL' && layerFilter === 'ALL' && !onlyCrit && !q) {
        matchingNodeIds.add(node.id);
      }
      continue;
    }
    if (evFilter !== 'ALL' && node.evidenceStatus !== evFilter) continue;
    if (layerFilter !== 'ALL' && node.layer !== layerFilter) continue;
    if (onlyCrit && !node.isCriticalPathNode) continue;
    if (
      q &&
      !(
        node.name.toLowerCase().includes(q) ||
        node.subtitle.toLowerCase().includes(q) ||
        node.division.toLowerCase().includes(q) ||
        node.id.toLowerCase().includes(q)
      )
    ) {
      continue;
    }
    matchingNodeIds.add(node.id);
  }

  const finalEdges = visibleEdges.filter(
    (e) => matchingNodeIds.has(e.source) && matchingNodeIds.has(e.target)
  );
  const finalNodes = graph.nodes.filter((n) => matchingNodeIds.has(n.id));
  return { nodes: finalNodes, edges: finalEdges };
}

export function computeVsieBlastRadius(
  graph: VsieCanonicalGraph,
  selectedNodeId?: string | null
): VsieBlastRadiusAnalysis | null {
  const selectableNodes = graph.nodes.filter((n) => n.componentType !== 'CONTAINMENT_GROUP');
  if (selectableNodes.length === 0) return null;

  const selectedNode =
    selectableNodes.find((n) => n.id === selectedNodeId) ??
    selectableNodes.find((n) => n.isCriticalPathNode) ??
    selectableNodes[0];

  const nonContainmentEdges = graph.edges.filter((e) => e.relationType !== 'CONTAINMENT');
  const forward = new Map<string, VsieEdge[]>();
  const backward = new Map<string, VsieEdge[]>();

  for (const e of nonContainmentEdges) {
    const fList = forward.get(e.source) ?? [];
    fList.push(e);
    forward.set(e.source, fList);

    const bList = backward.get(e.target) ?? [];
    bList.push(e);
    backward.set(e.target, bList);
  }

  // BFS downstream
  const downstreamIds: string[] = [];
  const dVisited = new Set<string>([selectedNode.id]);
  const dQueue: string[] = [selectedNode.id];
  while (dQueue.length > 0) {
    const cur = dQueue.shift()!;
    for (const e of forward.get(cur) ?? []) {
      if (!dVisited.has(e.target)) {
        dVisited.add(e.target);
        downstreamIds.push(e.target);
        dQueue.push(e.target);
      }
    }
  }

  // BFS upstream
  const upstreamIds: string[] = [];
  const uVisited = new Set<string>([selectedNode.id]);
  const uQueue: string[] = [selectedNode.id];
  while (uQueue.length > 0) {
    const cur = uQueue.shift()!;
    for (const e of backward.get(cur) ?? []) {
      if (!uVisited.has(e.source)) {
        uVisited.add(e.source);
        upstreamIds.push(e.source);
        uQueue.push(e.source);
      }
    }
  }

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const impactedCount = upstreamIds.length + downstreamIds.length;

  // Build concise path chain (prefer single canonical critical path if node lies on it)
  let pathIds: string[] = [];
  if (selectedNode.isCriticalPathNode && graph.criticalPathNodeIds.length >= 2) {
    pathIds = graph.criticalPathNodeIds.slice(0, 4);
  } else {
    const prev = upstreamIds[0];
    const next = downstreamIds[0];
    if (prev) pathIds.push(prev);
    pathIds.push(selectedNode.id);
    if (next) pathIds.push(next);
  }
  const pathChain = pathIds.map((id) => nodeById.get(id)?.name ?? id);

  // Confidence strictly derived from verified evidence ratio of incident edges + node
  const incidentEdges = nonContainmentEdges.filter(
    (e) => e.source === selectedNode.id || e.target === selectedNode.id
  );
  const evidenceItemsTotal = 1 + incidentEdges.length;
  const verifiedScore =
    (selectedNode.evidenceStatus === 'VERIFIED'
      ? 1
      : selectedNode.evidenceStatus === 'INFERRED'
      ? 0.6
      : 0.25) +
    incidentEdges.reduce(
      (acc, e) =>
        acc +
        (e.verificationStatus === 'VERIFIED'
          ? 1
          : e.verificationStatus === 'INFERRED'
          ? 0.6
          : 0.25),
      0
    );
  const confidencePct = Math.round((verifiedScore / Math.max(1, evidenceItemsTotal)) * 100);
  const confidenceLabel: 'High' | 'Medium' | 'Low' =
    confidencePct >= 80 ? 'High' : confidencePct >= 55 ? 'Medium' : 'Low';

  const hasCriticalEdge =
    Boolean(selectedNode.isCriticalPathNode) || incidentEdges.some((e) => e.isCriticalPath);
  const statusPill: VsieBlastRadiusAnalysis['statusPill'] =
    hasCriticalEdge && selectedNode.healthStatus === 'CRITICAL'
      ? 'CRITICAL PATH DETECTED'
      : selectedNode.isCriticalPathNode
      ? 'CRITICAL PATH DETECTED'
      : selectedNode.evidenceStatus;

  const impactSeverity: 'High' | 'Medium' | 'Low' =
    selectedNode.componentType === 'GOVERNANCE_GATE' ||
    selectedNode.healthStatus === 'CRITICAL' ||
    downstreamIds.length >= 4
      ? 'High'
      : downstreamIds.length >= 2 || selectedNode.healthStatus === 'WARNING'
      ? 'Medium'
      : 'Low';

  const potentialImpactSummary =
    selectedNode.componentType === 'GOVERNANCE_GATE'
      ? 'Mandatory fail-closed boundary; outage halts autonomous order authorization cleanly.'
      : impactSeverity === 'High'
      ? `Affects ${downstreamIds.length} downstream component(s) along the execution or risk analysis path.`
      : impactSeverity === 'Medium'
      ? `Localized blast radius across ${downstreamIds.length} dependent component(s); Risk Guardian remains isolated.`
      : 'Low containment blast radius; read-only or edge component isolated from authorization.';

  // Deterministic sparkline encoding relative downstream propagation per hop
  const sparklineValues = [
    Math.max(1, upstreamIds.length),
    Math.max(1, Math.round((upstreamIds.length + 1) * 1.1)),
    Math.max(2, impactedCount > 0 ? Math.ceil(impactedCount * 0.55) : 1),
    Math.max(2, impactedCount > 0 ? Math.ceil(impactedCount * 0.72) : 2),
    Math.max(2, impactedCount > 0 ? Math.ceil(impactedCount * 0.62) : 2),
    Math.max(1, impactedCount > 0 ? impactedCount : 1),
  ];

  return {
    selectedNodeId: selectedNode.id,
    selectedNode,
    statusPill,
    pathChain,
    pathChainSummary: pathChain.join(' → '),
    upstreamIds,
    downstreamIds,
    impactedCount,
    confidencePct,
    confidenceLabel,
    impactSeverity,
    potentialImpactSummary,
    ownerTeam: selectedNode.ownerTeam,
    ownerInitials: selectedNode.ownerInitials,
    sparklineValues,
    governanceDisclaimer: `Governance state: ${selectedNode.governanceState}. Visual path inspection never implies order authorization or execution permission.`,
    evidenceRefs: Array.from(
      new Set([
        ...selectedNode.evidenceRefs,
        ...incidentEdges.flatMap((e) => e.evidenceRefs),
      ])
    ).slice(0, 8),
    sourceFiles: selectedNode.sourceFiles,
  };
}

export function computeChangeImpact(
  graph: VsieCanonicalGraph,
  targetNodeId: string
): VsieChangeImpactReport | null {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const target = nodeById.get(targetNodeId);
  if (!target) return null;

  const nonContainment = graph.edges.filter((e) => e.relationType !== 'CONTAINMENT');
  const directIds = new Set(
    nonContainment.filter((e) => e.source === targetNodeId).map((e) => e.target)
  );
  const visited = new Set<string>([targetNodeId, ...directIds]);
  const queue = Array.from(directIds);
  const indirectIds = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of nonContainment) {
      if (e.source === cur && !visited.has(e.target)) {
        visited.add(e.target);
        indirectIds.add(e.target);
        queue.push(e.target);
      }
    }
  }

  const directDependents = Array.from(directIds)
    .map((id) => nodeById.get(id))
    .filter((n): n is VsieNode => Boolean(n));
  const indirectDependents = Array.from(indirectIds)
    .map((id) => nodeById.get(id))
    .filter((n): n is VsieNode => Boolean(n));

  const affectedDivisions = Array.from(
    new Set([target.division, ...directDependents.map((n) => n.division), ...indirectDependents.map((n) => n.division)])
  );

  const requiredVerificationSteps: string[] = [
    'Run domain purity gate (scripts/check_domain_purity.ts)',
    'Run TypeScript type check (tsc --noEmit)',
  ];
  if (target.layer === 'GOVERNANCE' || target.componentType === 'GOVERNANCE_GATE') {
    requiredVerificationSteps.push('Verify Risk Guardian exclusive ECDSA authorization & Kill-Switch fail-closed tests');
  }
  if (target.layer === 'DOMAIN') {
    requiredVerificationSteps.push('Run pure domain unit tests (vitest run src/domain/)');
  }
  if (directDependents.length > 0) {
    requiredVerificationSteps.push(
      `Validate downstream contracts: ${directDependents.slice(0, 3).map((d) => d.name).join(', ')}`
    );
  }

  return {
    targetNodeId,
    targetNodeName: target.name,
    directDependents,
    indirectDependents,
    affectedDivisions,
    requiredVerificationSteps,
    readOnlyAnalysis: true,
  };
}
