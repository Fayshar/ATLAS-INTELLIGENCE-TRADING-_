import { describe, expect, it } from 'vitest';
import {
  computeChangeImpact,
  computeVsieBlastRadius,
  countVerificationStatuses,
  filterVsieGraphForMode,
  type VsieCanonicalGraph,
} from './vsieCanonicalGraph.ts';

function buildFixtureGraph(): VsieCanonicalGraph {
  const nodes: VsieCanonicalGraph['nodes'] = [
    {
      id: 'feed-market',
      name: 'Market Feeds',
      subtitle: 'Live Public APIs',
      componentType: 'EXTERNAL_FEED',
      division: '01_MARKET_INTELLIGENCE',
      layer: 'EXTERNAL',
      description: 'External live quotes',
      ownerTeam: 'data-platform',
      ownerInitials: 'DP',
      implementationStatus: 'IMPLEMENTED',
      healthStatus: 'HEALTHY',
      evidenceStatus: 'VERIFIED',
      governanceState: 'READ_ONLY',
      sourceFiles: ['src/server/services/marketEngineService.ts'],
      evidenceRefs: ['EV-FEED-1'],
      position: { x: 0, y: 0 },
    },
    {
      id: 'eng-arate',
      name: 'ARATE / MCDE',
      subtitle: 'Regime & Structure',
      componentType: 'ENGINE',
      division: '04_ANALYTICAL_INTELLIGENCE',
      layer: 'DOMAIN',
      description: 'Signal decomposition',
      ownerTeam: 'quant-core',
      ownerInitials: 'QC',
      implementationStatus: 'IMPLEMENTED',
      healthStatus: 'HEALTHY',
      evidenceStatus: 'VERIFIED',
      governanceState: 'ANALYZED',
      sourceFiles: ['src/domain/arateEngine.ts'],
      evidenceRefs: ['EV-ARATE-1'],
      position: { x: 240, y: 0 },
      isCriticalPathNode: true,
    },
    {
      id: 'gate-risk',
      name: 'Risk Guardian',
      subtitle: 'Exclusive ECDSA Gate',
      componentType: 'GOVERNANCE_GATE',
      division: '07_RISK_GUARDIAN',
      layer: 'GOVERNANCE',
      description: 'Mandatory fail-closed authorization gate',
      ownerTeam: 'risk-safety',
      ownerInitials: 'RS',
      implementationStatus: 'IMPLEMENTED',
      healthStatus: 'HEALTHY',
      evidenceStatus: 'VERIFIED',
      governanceState: 'ENFORCED',
      sourceFiles: ['src/domain/riskAuthorization.ts'],
      evidenceRefs: ['EV-RG-1'],
      position: { x: 480, y: 0 },
      isCriticalPathNode: true,
    },
    {
      id: 'oms-paper',
      name: 'Paper OMS',
      subtitle: '12-State Order FSM',
      componentType: 'SERVICE',
      division: '08_EXECUTION_INTELLIGENCE',
      layer: 'EXECUTION',
      description: 'Simulated paper execution engine',
      ownerTeam: 'execution-eng',
      ownerInitials: 'EE',
      implementationStatus: 'IMPLEMENTED',
      healthStatus: 'HEALTHY',
      evidenceStatus: 'INFERRED',
      governanceState: 'LOCKED_SAFE',
      sourceFiles: ['src/domain/orderLifecycleFsm.ts'],
      evidenceRefs: ['EV-OMS-1'],
      position: { x: 720, y: 0 },
      isCriticalPathNode: true,
    },
    {
      id: 'grp-core',
      name: 'Core Runtime',
      subtitle: 'Containment Boundary',
      componentType: 'CONTAINMENT_GROUP',
      division: 'CORE',
      layer: 'APPLICATION',
      description: 'Boundary box',
      ownerTeam: 'platform',
      ownerInitials: 'PL',
      implementationStatus: 'IMPLEMENTED',
      healthStatus: 'HEALTHY',
      evidenceStatus: 'VERIFIED',
      governanceState: 'READ_ONLY',
      sourceFiles: [],
      evidenceRefs: [],
      position: { x: 200, y: -40 },
    },
  ];
  const edges: VsieCanonicalGraph['edges'] = [
    {
      id: 'e1',
      source: 'feed-market',
      target: 'eng-arate',
      relationType: 'DATA_FLOW',
      verificationStatus: 'VERIFIED',
      evidenceRefs: ['EV-E1'],
    },
    {
      id: 'e2',
      source: 'eng-arate',
      target: 'gate-risk',
      relationType: 'AUTHORIZATION_FLOW',
      verificationStatus: 'VERIFIED',
      evidenceRefs: ['EV-E2'],
      isCriticalPath: true,
    },
    {
      id: 'e3',
      source: 'gate-risk',
      target: 'oms-paper',
      relationType: 'CONTROL_FLOW',
      verificationStatus: 'INFERRED',
      evidenceRefs: ['EV-E3'],
      isCriticalPath: true,
    },
  ];

  return {
    schemaVersion: 'vsie-1.1',
    generatedAtUtc: '2026-12-22T00:00:00.000Z',
    sourceKind: 'LIVE_REPOSITORY_AUDIT',
    readOnlyPresentation: true,
    liveTradingLocked: true,
    nodes,
    edges,
    criticalPathNodeIds: ['eng-arate', 'gate-risk', 'oms-paper'],
    criticalPathEdgeIds: ['e2', 'e3'],
    verificationCounts: countVerificationStatuses(nodes, edges),
    summary: {
      codeRepository: {
        modulesCount: 10,
        resourcesCount: 44,
        importRulesPassed: 10,
        importRulesTotal: 10,
        domainPurityPassed: true,
        driftDetected: false,
        fingerprintShort: 'abc12345',
        gitPresent: false,
      },
      infrastructureRuntime: {
        divisionsCount: 10,
        feedsConnected: 4,
        feedsTotal: 4,
        brokersConnected: 2,
        brokersTotal: 4,
        resourcesCount: 44,
        compliancePct: 100,
        healthLabel: 'NOMINAL',
      },
      businessRiskGovernance: {
        servicesCount: 8,
        slosPassing: 5,
        slosTotal: 5,
        uptimePct: 99.9,
        autonomyLevel: 'L2_GUARDED_PAPER_AUTO',
        liveTradingLocked: true,
        killSwitchState: 'ARMED',
        openIncidentsCount: 0,
      },
    },
  };
}

describe('vsieCanonicalGraph', () => {
  it('computes BFS blast radius, confidence from verified evidence ratio, and explicit governance disclaimer', () => {
    const graph = buildFixtureGraph();
    const res = computeVsieBlastRadius(graph, 'gate-risk');
    expect(res).not.toBeNull();
    expect(res!.statusPill).toBe('CRITICAL PATH DETECTED');
    expect(res!.pathChain).toEqual(['ARATE / MCDE', 'Risk Guardian', 'Paper OMS']);
    expect(res!.upstreamIds).toEqual(['eng-arate', 'feed-market']);
    expect(res!.downstreamIds).toEqual(['oms-paper']);
    expect(res!.confidencePct).toBe(87);
    expect(res!.governanceDisclaimer).toContain('ENFORCED');
  });

  it('filters graph across modes without dropping evidence classification', () => {
    const graph = buildFixtureGraph();
    const dep = filterVsieGraphForMode(graph, 'DEPENDENCY');
    expect(dep.nodes.some((n) => n.componentType === 'CONTAINMENT_GROUP')).toBe(false);

    const verifiedOnly = filterVsieGraphForMode(graph, 'ARCHITECTURE', {
      evidenceStatus: 'VERIFIED',
    });
    expect(verifiedOnly.nodes.every((n) => n.evidenceStatus === 'VERIFIED')).toBe(true);
    expect(verifiedOnly.edges.every((e) => e.verificationStatus === 'VERIFIED')).toBe(true);
  });

  it('computes read-only change impact with direct/indirect dependents and verification steps', () => {
    const graph = buildFixtureGraph();
    const impact = computeChangeImpact(graph, 'eng-arate');
    expect(impact).not.toBeNull();
    expect(impact!.readOnlyAnalysis).toBe(true);
    expect(impact!.directDependents.map((n) => n.id)).toEqual(['gate-risk']);
    expect(impact!.indirectDependents.map((n) => n.id)).toEqual(['oms-paper']);
    expect(impact!.requiredVerificationSteps.length).toBeGreaterThanOrEqual(3);
  });
});
