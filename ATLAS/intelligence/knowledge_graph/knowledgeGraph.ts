// Pure Domain Layer — Shared Knowledge Graph (Blueprint v1.0, p.11)
// Connects: Instrument -> Market Variable -> Relationship -> Market Regime -> Trading Concept
//           -> Strategy -> Decision -> Risk Authorization -> Execution -> Outcome
// Strictly separates active vs historical relationships with full provenance metadata.

import { sha256Hex } from '../../../src/domain/auditChain.ts';
import type { OmsExecutionEventBaseV1, TradeDecisionV1 } from '../../../src/domain/contracts.ts';
import type { PaperFillRecord } from '../../../src/domain/paperTradingEngine.ts';
import type { ShortLivedAuthorizationToken } from '../../../src/domain/riskAuthorization.ts';
import type { MarketRegime } from '../../../src/domain/arateEngine.ts';
import type { ConceptEvaluation, IntermarketPairSignal } from '../../../src/domain/adaptiveIntelligence.ts';

export type KnowledgeGraphNodeType =
  | 'INSTRUMENT'
  | 'MARKET_VARIABLE'
  | 'RELATIONSHIP'
  | 'MARKET_REGIME'
  | 'TRADING_CONCEPT'
  | 'STRATEGY'
  | 'DECISION'
  | 'RISK_AUTHORIZATION'
  | 'EXECUTION'
  | 'OUTCOME';

export const CANONICAL_KNOWLEDGE_CHAIN: readonly KnowledgeGraphNodeType[] = [
  'INSTRUMENT',
  'MARKET_VARIABLE',
  'RELATIONSHIP',
  'MARKET_REGIME',
  'TRADING_CONCEPT',
  'STRATEGY',
  'DECISION',
  'RISK_AUTHORIZATION',
  'EXECUTION',
  'OUTCOME',
];

export type RelationshipValidationStatus =
  | 'VALIDATED'
  | 'PROVISIONAL'
  | 'DEGRADED'
  | 'HISTORICAL_ONLY'
  | 'INVALIDATED';

export interface KnowledgeGraphNode {
  nodeId: string;
  nodeType: KnowledgeGraphNodeType;
  label: string;
  divisionOwner: string;
  metadata: Record<string, unknown>;
  createdAtUtc: string;
}

export interface KnowledgeGraphEdge {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  relation: string;
  evidenceSource: string;
  observationPeriod: string;
  confidence: number;
  validityPeriod: string;
  lastUpdate: string;
  validationStatus: RelationshipValidationStatus;
  isHistorical: boolean;
}

export interface KnowledgeGraphSnapshot {
  graphId: string;
  generatedAtUtc: string;
  nodeCount: number;
  edgeCount: number;
  activeRelationshipsCount: number;
  historicalRelationshipsCount: number;
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
}

export class AtlasKnowledgeGraph {
  private nodes = new Map<string, KnowledgeGraphNode>();
  private edges = new Map<string, KnowledgeGraphEdge>();

  upsertNode(node: KnowledgeGraphNode): KnowledgeGraphNode {
    this.nodes.set(node.nodeId, node);
    return node;
  }

  upsertEdge(edge: KnowledgeGraphEdge): KnowledgeGraphEdge {
    if (!this.nodes.has(edge.fromNodeId) || !this.nodes.has(edge.toNodeId)) {
      throw new Error(
        `KnowledgeGraph edge ${edge.edgeId} references missing node (${edge.fromNodeId} -> ${edge.toNodeId}).`
      );
    }
    this.edges.set(edge.edgeId, edge);
    return edge;
  }

  getNode(nodeId: string): KnowledgeGraphNode | undefined {
    return this.nodes.get(nodeId);
  }

  getActiveRelationships(): KnowledgeGraphEdge[] {
    return [...this.edges.values()].filter(
      (e) => !e.isHistorical && e.validationStatus !== 'HISTORICAL_ONLY' && e.validationStatus !== 'INVALIDATED'
    );
  }

  getHistoricalRelationships(): KnowledgeGraphEdge[] {
    return [...this.edges.values()].filter(
      (e) => e.isHistorical || e.validationStatus === 'HISTORICAL_ONLY'
    );
  }

  /**
   * Walks connected ancestors & descendants for a given node (e.g., tracing Decision -> Risk -> Execution -> Outcome).
   */
  traceLineage(startNodeId: string, maxDepth = 12): {
    root: KnowledgeGraphNode | undefined;
    nodes: KnowledgeGraphNode[];
    edges: KnowledgeGraphEdge[];
  } {
    const root = this.nodes.get(startNodeId);
    if (!root) return { root: undefined, nodes: [], edges: [] };

    const visitedNodes = new Set<string>([startNodeId]);
    const matchedEdges = new Map<string, KnowledgeGraphEdge>();
    let frontier = [startNodeId];

    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
      const nextFrontier: string[] = [];
      for (const curId of frontier) {
        for (const edge of this.edges.values()) {
          if (edge.fromNodeId === curId || edge.toNodeId === curId) {
            matchedEdges.set(edge.edgeId, edge);
            const neighbor = edge.fromNodeId === curId ? edge.toNodeId : edge.fromNodeId;
            if (!visitedNodes.has(neighbor)) {
              visitedNodes.add(neighbor);
              nextFrontier.push(neighbor);
            }
          }
        }
      }
      frontier = nextFrontier;
    }

    return {
      root,
      nodes: [...visitedNodes].map((id) => this.nodes.get(id)!).filter(Boolean),
      edges: [...matchedEdges.values()],
    };
  }

  snapshot(generatedAtUtc: string = new Date().toISOString()): KnowledgeGraphSnapshot {
    const nodes = [...this.nodes.values()];
    const edges = [...this.edges.values()];
    const activeRelationshipsCount = this.getActiveRelationships().length;
    const historicalRelationshipsCount = this.getHistoricalRelationships().length;
    const graphDigest = sha256Hex(`${nodes.length}|${edges.length}|${generatedAtUtc}`).slice(0, 10).toUpperCase();

    return {
      graphId: `KG-${graphDigest}`,
      generatedAtUtc,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      activeRelationshipsCount,
      historicalRelationshipsCount,
      nodes,
      edges,
    };
  }
}

export function buildKnowledgeGraphFromRuntime(params: {
  instruments: string[];
  regimesBySymbol?: Record<string, MarketRegime>;
  intermarketPairs?: IntermarketPairSignal[];
  concepts?: ConceptEvaluation[];
  decisions?: TradeDecisionV1[];
  authorizations?: ShortLivedAuthorizationToken[];
  executionEvents?: OmsExecutionEventBaseV1[];
  fills?: PaperFillRecord[];
  nowUtcIso?: string;
}): KnowledgeGraphSnapshot {
  const nowUtc = params.nowUtcIso ?? new Date().toISOString();
  const kg = new AtlasKnowledgeGraph();

  // 1. Instruments & Regimes
  for (const sym of params.instruments) {
    const instId = `INST:${sym}`;
    kg.upsertNode({
      nodeId: instId,
      nodeType: 'INSTRUMENT',
      label: sym,
      divisionOwner: '01_MARKET_INTELLIGENCE',
      metadata: { canonicalSymbol: sym },
      createdAtUtc: nowUtc,
    });

    const regime = params.regimesBySymbol?.[sym];
    if (regime) {
      const regNodeId = `REGIME:${sym}:${regime}`;
      kg.upsertNode({
        nodeId: regNodeId,
        nodeType: 'MARKET_REGIME',
        label: `${sym} · ${regime}`,
        divisionOwner: '01_MARKET_INTELLIGENCE',
        metadata: { regime, symbol: sym },
        createdAtUtc: nowUtc,
      });
      kg.upsertEdge({
        edgeId: `E-INST-REG-${sym}`,
        fromNodeId: instId,
        toNodeId: regNodeId,
        relation: 'OBSERVED_IN_REGIME',
        evidenceSource: 'ARATE_HMM_FILTER',
        observationPeriod: 'CURRENT_WINDOW',
        confidence: 0.78,
        validityPeriod: '15M',
        lastUpdate: nowUtc,
        validationStatus: 'VALIDATED',
        isHistorical: false,
      });
    }
  }

  // 2. Intermarket Variables & Relationships (active vs broken/historical separation)
  for (const pair of params.intermarketPairs ?? []) {
    const varId = `VAR:${pair.pairId}`;
    const relId = `REL:${pair.pairId}`;
    kg.upsertNode({
      nodeId: varId,
      nodeType: 'MARKET_VARIABLE',
      label: `${pair.leadSymbol} vs ${pair.lagSymbol}`,
      divisionOwner: '01_MARKET_INTELLIGENCE',
      metadata: { leadChangePct: pair.leadChangePct, lagChangePct: pair.lagChangePct },
      createdAtUtc: nowUtc,
    });
    const isBroken = pair.correlationState === 'BREAKDOWN';
    kg.upsertNode({
      nodeId: relId,
      nodeType: 'RELATIONSHIP',
      label: `${pair.relationship} (${pair.correlationState})`,
      divisionOwner: '03_RELATIONSHIP_INTELLIGENCE',
      metadata: { spreadDeltaPct: pair.spreadDeltaPct, interpretation: pair.interpretation },
      createdAtUtc: nowUtc,
    });
    kg.upsertEdge({
      edgeId: `E-VAR-REL-${pair.pairId}`,
      fromNodeId: varId,
      toNodeId: relId,
      relation: 'EXHIBITS_RELATIONSHIP',
      evidenceSource: 'IntermarketLeadLagEngine',
      observationPeriod: 'ROLLING_24H',
      confidence: isBroken ? 0.35 : pair.correlationState === 'ALIGNED' ? 0.82 : 0.58,
      validityPeriod: '24H',
      lastUpdate: nowUtc,
      validationStatus: isBroken ? 'DEGRADED' : 'VALIDATED',
      isHistorical: false,
    });
  }

  // 3. Trading Concepts
  for (const concept of params.concepts ?? []) {
    const cid = `CONCEPT:${concept.conceptId}`;
    kg.upsertNode({
      nodeId: cid,
      nodeType: 'TRADING_CONCEPT',
      label: concept.name,
      divisionOwner: '04_ANALYTICAL_INTELLIGENCE',
      metadata: {
        stage: concept.lifecycleStage,
        decayScore: concept.decayScore,
        reliabilityPct: concept.historicalReliabilityPct,
        calibrationStatus: concept.calibrationStatus,
        sampleSize: concept.sampleSize,
        brierScore: concept.brierScore,
      },
      createdAtUtc: nowUtc,
    });
  }

  // 4. Decisions -> Risk Authorization -> Execution -> Outcome
  const authById = new Map((params.authorizations ?? []).map((a) => [a.authorizationId, a]));
  const fillByOrder = new Map((params.fills ?? []).map((f) => [f.orderId, f]));

  for (const dec of (params.decisions ?? []).slice(0, 25)) {
    const stratNodeId = `STRAT:${dec.selectedStrategyId}`;
    if (!kg.getNode(stratNodeId)) {
      kg.upsertNode({
        nodeId: stratNodeId,
        nodeType: 'STRATEGY',
        label: `${dec.selectedStrategyId} v${dec.selectedStrategyVersion}`,
        divisionOwner: '05_STRATEGY_INTELLIGENCE',
        metadata: { strategyId: dec.selectedStrategyId },
        createdAtUtc: dec.decidedAtIso,
      });
    }

    const decNodeId = `DEC:${dec.decisionId}`;
    kg.upsertNode({
      nodeId: decNodeId,
      nodeType: 'DECISION',
      label: `${dec.direction} ${dec.canonicalSymbol}`,
      divisionOwner: '06_DECISION_INTELLIGENCE',
      metadata: {
        correlationId: dec.correlationId,
        regime: dec.detectedRegime,
        confidencePct: dec.confidencePct,
        riskStatus: dec.riskAuthorizationStatus,
      },
      createdAtUtc: dec.decidedAtIso,
    });

    kg.upsertEdge({
      edgeId: `E-STRAT-DEC-${dec.decisionId}`,
      fromNodeId: stratNodeId,
      toNodeId: decNodeId,
      relation: 'PRODUCED_DECISION',
      evidenceSource: dec.provenanceId,
      observationPeriod: dec.horizon,
      confidence: Number((dec.confidencePct / 100).toFixed(2)),
      validityPeriod: dec.expiresAtIso ?? 'INTRADAY',
      lastUpdate: dec.decidedAtIso,
      validationStatus: dec.direction === 'NO_TRADE' ? 'PROVISIONAL' : 'VALIDATED',
      isHistorical: false,
    });

    const auth = dec.riskAuthorizationId ? authById.get(dec.riskAuthorizationId) : undefined;
    if (auth) {
      const authNodeId = `AUTH:${auth.authorizationId}`;
      kg.upsertNode({
        nodeId: authNodeId,
        nodeType: 'RISK_AUTHORIZATION',
        label: `Risk Grant ${auth.authorizationId}`,
        divisionOwner: '07_RISK_GUARDIAN',
        metadata: { symbol: auth.symbol, side: auth.side, signatureAlg: auth.signatureAlg },
        createdAtUtc: auth.issuedAtIso,
      });
      kg.upsertEdge({
        edgeId: `E-DEC-AUTH-${dec.decisionId}`,
        fromNodeId: decNodeId,
        toNodeId: authNodeId,
        relation: 'AUTHORIZED_BY_RISK_GUARDIAN',
        evidenceSource: 'RiskGuardianPreTradeGate',
        observationPeriod: 'PRE_TRADE_GATE',
        confidence: 1,
        validityPeriod: '30S_SINGLE_USE',
        lastUpdate: auth.issuedAtIso,
        validationStatus: 'VALIDATED',
        isHistorical: false,
      });
    }

    const execEvents = (params.executionEvents ?? []).filter(
      (ex) => ex.decisionId === dec.decisionId || ex.correlationId === dec.correlationId
    );
    for (const ex of execEvents) {
      const exNodeId = `EXEC:${ex.executionEventId}`;
      kg.upsertNode({
        nodeId: exNodeId,
        nodeType: 'EXECUTION',
        label: `${ex.eventType} ${ex.orderId}`,
        divisionOwner: '08_EXECUTION_INTELLIGENCE',
        metadata: { venue: ex.venue, filledQty: ex.filledQty, fillPrice: ex.fillPrice },
        createdAtUtc: ex.occurredAtIso,
      });
      const parentId = auth ? `AUTH:${auth.authorizationId}` : decNodeId;
      kg.upsertEdge({
        edgeId: `E-TO-EXEC-${ex.executionEventId}`,
        fromNodeId: parentId,
        toNodeId: exNodeId,
        relation: 'EXECUTED_VIA_OMS',
        evidenceSource: ex.venue,
        observationPeriod: 'ORDER_LIFECYCLE',
        confidence: 1,
        validityPeriod: 'IMMUTABLE_FILL',
        lastUpdate: ex.occurredAtIso,
        validationStatus: 'VALIDATED',
        isHistorical: false,
      });

      const fill = fillByOrder.get(ex.orderId);
      if (fill) {
        const outNodeId = `OUTCOME:${fill.fillId}`;
        kg.upsertNode({
          nodeId: outNodeId,
          nodeType: 'OUTCOME',
          label: `Fill ${fill.symbol} PnL $${fill.realizedPnlDeltaUsd.toFixed(2)}`,
          divisionOwner: '09_PORTFOLIO_INTELLIGENCE',
          metadata: { realizedPnlDeltaUsd: fill.realizedPnlDeltaUsd, feeUsd: fill.feeUsd },
          createdAtUtc: fill.occurredAtIso ?? ex.occurredAtIso,
        });
        kg.upsertEdge({
          edgeId: `E-EXEC-OUT-${fill.fillId}`,
          fromNodeId: exNodeId,
          toNodeId: outNodeId,
          relation: 'SETTLED_OUTCOME',
          evidenceSource: 'PaperPortfolioLedger',
          observationPeriod: 'POST_TRADE',
          confidence: 1,
          validityPeriod: 'IMMUTABLE_LEDGER',
          lastUpdate: fill.occurredAtIso ?? ex.occurredAtIso,
          validationStatus: 'VALIDATED',
          isHistorical: true,
        });
      }
    }
  }

  return kg.snapshot(nowUtc);
}
