import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  computeEmpiricalCalibrationLedger,
  computeEmpiricalConceptPosteriors,
  computeIntermarketSignals,
  deriveConceptOutcomesFromExcursions,
  evaluateConceptRegistry,
  type ConceptOutcomeRecord,
} from '../../domain/adaptiveIntelligence.ts';
import type { MarketRegime } from '../../domain/arateEngine.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import {
  buildQuantIndicatorSeries,
  compareCandidateVsChampion,
  computeEmpiricalFeatureDrift,
  type CandidateVsChampionComparison,
  type IsolatedCandidateModelRecord,
} from '../../domain/quantAnalytics.ts';
import type { ShadowPromotionProposal } from '../../domain/tradingIntelligence.ts';
import {
  AtlasKnowledgeGraph,
  buildKnowledgeGraphFromRuntime,
  type KnowledgeGraphSnapshot,
} from '../../../ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts';
import { resolveStateFilePath, type LearningCycleRecord } from '../../lib/durableServerStore.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { runPurgedWalkForwardCalibration } from '../../domain/accuracyCalibration.ts';
import { getEffectiveSpreadBps, getOrBuildCandles } from './marketEngineService.ts';
import { computeLiveArateSnapshot } from './quantIntelService.ts';

export function resolveKnowledgeGraphArchivePath(stateFilePath?: string): string {
  const baseStateFile = resolveStateFilePath(stateFilePath);
  const baseDir = path.dirname(path.resolve(baseStateFile));
  const target = path.resolve(baseDir, 'knowledge-graph-events.jsonl');
  if (!target.startsWith(baseDir + path.sep) && target !== path.join(baseDir, 'knowledge-graph-events.jsonl')) {
    throw new Error('Unsafe knowledge graph archive path resolution');
  }
  return target;
}

function appendKnowledgeGraphArchiveRecord(
  snapshot: KnowledgeGraphSnapshot,
  cycleId: string,
  stateFilePath?: string
): void {
  try {
    const filePath = resolveKnowledgeGraphArchivePath(stateFilePath);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const line = {
      schemaVersion: '1.0',
      cycleId,
      graphId: snapshot.graphId,
      generatedAtUtc: snapshot.generatedAtUtc,
      nodeCount: snapshot.nodeCount,
      edgeCount: snapshot.edgeCount,
      activeRelationshipsCount: snapshot.activeRelationshipsCount,
      historicalRelationshipsCount: snapshot.historicalRelationshipsCount,
      sampleNodes: snapshot.nodes.slice(0, 12).map((n) => ({ nodeId: n.nodeId, nodeType: n.nodeType, label: n.label })),
      sampleEdges: snapshot.edges.slice(0, 12).map((e) => ({
        edgeId: e.edgeId,
        fromNodeId: e.fromNodeId,
        toNodeId: e.toNodeId,
        relation: e.relation,
        validationStatus: e.validationStatus,
        isHistorical: e.isHistorical,
      })),
    };
    fs.appendFileSync(filePath, `${JSON.stringify(line)}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('Failed to append knowledge graph snapshot archive:', err);
  }
}

export function readKnowledgeGraphArchiveMeta(stateFilePath?: string): {
  archivePath: string;
  exists: boolean;
  snapshotsPersisted: number;
} {
  const archivePath = resolveKnowledgeGraphArchivePath(stateFilePath);
  if (!fs.existsSync(archivePath)) {
    return { archivePath, exists: false, snapshotsPersisted: 0 };
  }
  try {
    const raw = fs.readFileSync(archivePath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    return { archivePath, exists: true, snapshotsPersisted: lines.length };
  } catch {
    return { archivePath, exists: true, snapshotsPersisted: 0 };
  }
}

export function recomputeEmpiricalFeatureDrift(
  runtime: AtlasRuntime,
  symbol = 'BTC/USD',
  timeframe: MarketTimeframe = '15M'
) {
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];
  const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
  const series = buildQuantIndicatorSeries(candles);

  const zScores = series.map((p) => p.zScore);
  const rsiVals = series.map((p) => p.rsi14);
  const returnsPct = candles.slice(1).map((c, idx) => {
    const prev = candles[idx].close;
    return prev > 0 ? ((c.close - prev) / prev) * 100 : 0;
  });
  const rangePct = candles.map((c) => (c.close > 0 ? ((c.high - c.low) / c.close) * 100 : 0));

  const split = (arr: number[]) => {
    const half = Math.floor(arr.length / 2);
    return { ref: arr.slice(0, half), cur: arr.slice(half) };
  };

  const zSplit = split(zScores);
  const rsiSplit = split(rsiVals);
  const retSplit = split(returnsPct);
  const rngSplit = split(rangePct);

  const liveDrift = computeEmpiricalFeatureDrift([
    { featureName: 'ou_spread_zscore_20b', plane: 'P3_QUANT', referenceValues: zSplit.ref, currentValues: zSplit.cur },
    { featureName: 'rsi14_momentum_state', plane: 'P3_PATTERN', referenceValues: rsiSplit.ref, currentValues: rsiSplit.cur },
    { featureName: 'bar_return_distribution', plane: 'P3_QUANT', referenceValues: retSplit.ref, currentValues: retSplit.cur },
    { featureName: 'range_volatility_ratio', plane: 'P5_DATA', referenceValues: rngSplit.ref, currentValues: rngSplit.cur },
  ]);

  runtime.quantIntelState.featureDrift = liveDrift;
  return liveDrift;
}

export function buildAndSnapshotKnowledgeGraph(
  runtime: AtlasRuntime,
  symbol = 'BTC/USD',
  timeframe: MarketTimeframe = '15M'
): KnowledgeGraphSnapshot {
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];
  const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
  const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets);
  const concepts = evaluateConceptRegistry(snapshot, runtime.cognitiveState.conceptPosteriors);
  const regimesBySymbol: Record<string, MarketRegime> = {};
  for (const [sym, snap] of Object.entries(runtime.arateSnapshotsBySymbol)) {
    regimesBySymbol[sym] = snap.regime.current;
  }

  const kg = buildKnowledgeGraphFromRuntime({
    instruments: runtime.marketInfraState.assets.map((a) => a.symbol),
    regimesBySymbol,
    intermarketPairs: intermarket.pairs,
    concepts,
    decisions: runtime.decisionsHistory.slice(0, 25),
    authorizations: runtime.riskAuthorizationHistory.slice(0, 25),
    executionEvents: runtime.executionEvents.slice(0, 30),
    fills: runtime.paperTradingState.fills.slice(0, 30),
  });
  runtime.cognitiveState.latestKnowledgeGraph = kg;
  return kg;
}

export function runEmpiricalCalibrationCycle(
  runtime: AtlasRuntime,
  options: { symbol?: string; timeframe?: MarketTimeframe; horizonBars?: number } = {}
) {
  const symbol = options.symbol ?? 'BTC/USD';
  const timeframe: MarketTimeframe = options.timeframe ?? '15M';
  const asset =
    runtime.marketInfraState.assets.find((a) => a.symbol === symbol) ??
    runtime.marketInfraState.assets[0];

  const liveDrift = recomputeEmpiricalFeatureDrift(runtime, asset.symbol, timeframe);
  const candles = getOrBuildCandles(runtime, asset.symbol, timeframe);
  const nowIso = new Date().toISOString();

  // Derive causal excursion outcomes strictly from closed bars (excluding forming candle)
  const closedBars = candles.length > 2 ? candles.slice(0, -1) : candles;
  const excursionOutcomes = deriveConceptOutcomesFromExcursions({
    symbol: asset.symbol,
    bars: closedBars,
    horizonBars: options.horizonBars ?? 10,
    nowIso,
  });

  // Also absorb closed paper fills that have realized PnL
  const fillOutcomes: ConceptOutcomeRecord[] = runtime.paperTradingState.fills
    .filter((f) => Math.abs(f.realizedPnlDeltaUsd) > 1e-6)
    .slice(0, 50)
    .map((f) => ({
      outcomeId: `FILL-${f.fillId}`,
      conceptId: 'CONCEPT_TREND_CONTINUATION',
      symbol: f.symbol,
      side: f.side,
      predictedProb: 0.55,
      outcomeWin: f.realizedPnlDeltaUsd > 0,
      realizedR: f.realizedPnlDeltaUsd > 0 ? 1.0 : -1.0,
      mfeR: f.realizedPnlDeltaUsd > 0 ? 1.2 : 0.2,
      maeR: f.realizedPnlDeltaUsd > 0 ? 0.3 : 1.0,
      resolvedAtIso: f.occurredAtIso ?? nowIso,
      source: 'PAPER_FILL',
    }));

  const existingById = new Map(runtime.cognitiveState.conceptOutcomes.map((o) => [o.outcomeId, o]));
  for (const o of [...excursionOutcomes, ...fillOutcomes]) {
    existingById.set(o.outcomeId, o);
  }
  const mergedOutcomes = Array.from(existingById.values()).slice(-400);
  runtime.cognitiveState.conceptOutcomes = mergedOutcomes;

  const posteriors = computeEmpiricalConceptPosteriors(mergedOutcomes, nowIso);
  runtime.cognitiveState.conceptPosteriors = posteriors;

  const ledger = computeEmpiricalCalibrationLedger(mergedOutcomes, 5, nowIso);
  const snapshot = computeLiveArateSnapshot(runtime, asset.symbol, timeframe);
  const concepts = evaluateConceptRegistry(snapshot, posteriors);

  const driftAlertCount = liveDrift.filter((f) => f.status === 'DRIFT_ALERT').length;
  const maxPsi = liveDrift.reduce((m, f) => Math.max(m, f.psi), 0);

  // Run purged & embargoed walk-forward calibration scored net of effective L2 spread + slippage + commission
  const spreadMeta = getEffectiveSpreadBps(runtime, asset);
  const roundTripCostBps = Number((spreadMeta.spreadBps + 4.0 + 3.5).toFixed(2));
  const learnedProfile = runPurgedWalkForwardCalibration({
    symbol: asset.symbol,
    timeframe,
    bars: candles,
    horizonBars: Math.max(4, Math.min(16, options.horizonBars ?? 6)),
    roundTripCostBps,
    triggeredByDrift: driftAlertCount > 0,
    nowIso,
  });
  if (!runtime.cognitiveState.learnedCalibrationProfiles) {
    runtime.cognitiveState.learnedCalibrationProfiles = {};
  }
  runtime.cognitiveState.learnedCalibrationProfiles[asset.symbol] = learnedProfile;

  const cycleId = `CYC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const kgSnapshot = buildAndSnapshotKnowledgeGraph(runtime, asset.symbol, timeframe);
  appendKnowledgeGraphArchiveRecord(kgSnapshot, cycleId, runtime.stateFilePath);

  for (const c of concepts.filter((item) => item.sampleSize > 0)) {
    runtime.recordEventAndOutbox(
      'CONCEPT_RELIABILITY_UPDATED',
      'MATHEMATICAL_INTELLIGENCE',
      c.conceptId,
      {
        conceptId: c.conceptId,
        sampleSize: c.sampleSize,
        calibrationStatus: c.calibrationStatus,
        historicalReliabilityPct: c.historicalReliabilityPct,
        brierScore: c.brierScore,
        decayScore: c.decayScore,
      },
      { sourceModule: 'QUANT_ANALYTICS', canonicalSymbol: asset.symbol }
    );
  }

  if (driftAlertCount > 0 || (ledger.ece !== null && ledger.ece > 0.05)) {
    const primaryChampion =
      runtime.quantIntelState.models.find((m) => m.stage === 'CHAMPION') ??
      runtime.quantIntelState.models[0];
    runtime.recordEventAndOutbox(
      'MODEL_CALIBRATION_DRIFT',
      'MATHEMATICAL_INTELLIGENCE',
      primaryChampion?.modelId ?? 'ATLAS-CALIBRATION-MONITOR',
      {
        modelId: primaryChampion?.modelId ?? 'ATLAS-CALIBRATION-MONITOR',
        ece: ledger.ece ?? 0,
        psi: maxPsi,
        driftAlertCount,
      },
      { sourceModule: 'QUANT_ANALYTICS', canonicalSymbol: asset.symbol, severity: 'WARNING' }
    );
  }

  const cycleRecord: LearningCycleRecord = {
    cycleId,
    symbol: asset.symbol,
    outcomesProcessed: excursionOutcomes.length + fillOutcomes.length,
    updatedConceptCount: Object.keys(posteriors).length,
    ece: ledger.ece,
    brierScore: ledger.brierScore,
    driftAlertCount,
    knowledgeGraphId: kgSnapshot.graphId,
    executedAtIso: nowIso,
  };
  runtime.cognitiveState.learningCycles.unshift(cycleRecord);
  if (runtime.cognitiveState.learningCycles.length > 40) {
    runtime.cognitiveState.learningCycles.length = 40;
  }

  runtime.recordEventAndOutbox(
    'LEARNING_CYCLE_COMPLETED',
    'MATHEMATICAL_INTELLIGENCE',
    cycleId,
    {
      cycleId,
      outcomesProcessed: cycleRecord.outcomesProcessed,
      knowledgeGraphId: kgSnapshot.graphId,
      ece: cycleRecord.ece,
    },
    { sourceModule: 'QUANT_ANALYTICS', canonicalSymbol: asset.symbol }
  );

  runtime.persistServerState();

  return {
    cycle: cycleRecord,
    ledger,
    concepts,
    posteriors,
    featureDrift: liveDrift,
    learnedCalibration: learnedProfile,
    knowledgeGraph: kgSnapshot,
    archiveMeta: readKnowledgeGraphArchiveMeta(runtime.stateFilePath),
  };
}

export function queryKnowledgeGraphLineage(
  runtime: AtlasRuntime,
  options: { startNodeId?: string; maxDepth?: number; symbol?: string } = {}
) {
  const snapshot =
    runtime.cognitiveState.latestKnowledgeGraph ??
    buildAndSnapshotKnowledgeGraph(runtime, options.symbol ?? 'BTC/USD', '15M');

  const kg = new AtlasKnowledgeGraph();
  for (const node of snapshot.nodes) kg.upsertNode(node);
  for (const edge of snapshot.edges) {
    try {
      kg.upsertEdge(edge);
    } catch {
      // Skip edge if endpoint wasn't hydrated
    }
  }

  const defaultRoot =
    options.startNodeId ??
    snapshot.nodes.find((n) => n.nodeType === 'DECISION')?.nodeId ??
    snapshot.nodes.find((n) => n.nodeType === 'TRADING_CONCEPT')?.nodeId ??
    snapshot.nodes[0]?.nodeId ??
    '';

  const lineage = defaultRoot ? kg.traceLineage(defaultRoot, options.maxDepth ?? 8) : { root: undefined, nodes: [], edges: [] };

  return {
    snapshotSummary: {
      graphId: snapshot.graphId,
      generatedAtUtc: snapshot.generatedAtUtc,
      nodeCount: snapshot.nodeCount,
      edgeCount: snapshot.edgeCount,
      activeRelationshipsCount: snapshot.activeRelationshipsCount,
      historicalRelationshipsCount: snapshot.historicalRelationshipsCount,
    },
    queriedNodeId: defaultRoot || null,
    lineage,
    archiveMeta: readKnowledgeGraphArchiveMeta(runtime.stateFilePath),
  };
}

export function stageIsolatedCandidateModel(
  runtime: AtlasRuntime,
  input: {
    name: string;
    architecture: string;
    version: string;
    targetChampionModelId?: string;
    targetHorizon?: string;
    observedSampleSize?: number;
    candidateSharpeOos?: number | null;
    candidateEce?: number | null;
    candidateBrier?: number | null;
    maxPsiDrift?: number;
  },
  actorEmail: string
): { candidate: IsolatedCandidateModelRecord; comparison: CandidateVsChampionComparison | null } {
  const nowIso = new Date().toISOString();
  const targetChampionId =
    input.targetChampionModelId ??
    runtime.quantIntelState.models.find((m) => m.stage === 'CHAMPION')?.modelId ??
    runtime.quantIntelState.models[0]?.modelId ??
    'MDL-GEMINI-CORE';

  const candidate: IsolatedCandidateModelRecord = {
    candidateId: `CAND-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    name: input.name.trim(),
    architecture: input.architecture.trim() || 'Empirical Research Candidate',
    version: input.version.trim() || 'v0.1-sandbox',
    sandboxStage: 'CANDIDATE_SANDBOX',
    isolationEnforced: true,
    canAccessExecution: false,
    canMutateRiskPolicy: false,
    targetChampionModelId: targetChampionId,
    targetHorizon: input.targetHorizon?.trim() || '15M - 1H',
    observedSampleSize: Math.max(0, Math.floor(input.observedSampleSize ?? 0)),
    candidateSharpeOos:
      typeof input.candidateSharpeOos === 'number' && Number.isFinite(input.candidateSharpeOos)
        ? Number(input.candidateSharpeOos.toFixed(3))
        : null,
    candidateEce:
      typeof input.candidateEce === 'number' && Number.isFinite(input.candidateEce)
        ? Number(input.candidateEce.toFixed(4))
        : null,
    candidateBrier:
      typeof input.candidateBrier === 'number' && Number.isFinite(input.candidateBrier)
        ? Number(input.candidateBrier.toFixed(4))
        : null,
    maxPsiDrift:
      typeof input.maxPsiDrift === 'number' && Number.isFinite(input.maxPsiDrift)
        ? Number(Math.max(0, input.maxPsiDrift).toFixed(3))
        : 0,
    promotionProposalId: null,
    proposedBy: actorEmail,
    createdAtIso: nowIso,
    lastEvaluatedIso: nowIso,
  };

  runtime.cognitiveState.candidateModels.unshift(candidate);
  if (runtime.cognitiveState.candidateModels.length > 50) {
    runtime.cognitiveState.candidateModels.length = 50;
  }

  const champion =
    runtime.quantIntelState.models.find((m) => m.modelId === targetChampionId) ??
    runtime.quantIntelState.models[0];
  const comparison = champion ? compareCandidateVsChampion({ candidate, champion }) : null;

  runtime.appendServerAudit({
    actor: actorEmail,
    action: 'ISOLATED_CANDIDATE_MODEL_STAGED',
    details: `Staged isolated candidate ${candidate.candidateId} (${candidate.name}) against ${targetChampionId}; execution=BLOCKED riskMutation=BLOCKED`,
    plane: 'P3_INTELLIGENCE',
  });
  runtime.persistServerState();

  return { candidate, comparison };
}

export function proposeCandidateModelPromotion(
  runtime: AtlasRuntime,
  candidateId: string,
  actorEmail: string
): {
  ok: true;
  candidate: IsolatedCandidateModelRecord;
  comparison: CandidateVsChampionComparison;
  proposal: ShadowPromotionProposal;
} | { ok: false; statusCode: 404 | 422; error: string; blockers?: string[] } {
  const candidate = runtime.cognitiveState.candidateModels.find((c) => c.candidateId === candidateId);
  if (!candidate) {
    return { ok: false, statusCode: 404, error: `Unknown candidateId: ${candidateId}` };
  }

  const champion =
    runtime.quantIntelState.models.find((m) => m.modelId === candidate.targetChampionModelId) ??
    runtime.quantIntelState.models[0];
  const comparison = compareCandidateVsChampion({ candidate, champion });

  if (!comparison.eligibleForHumanProposal) {
    return {
      ok: false,
      statusCode: 422,
      error: 'CANDIDATE_PROMOTION_GATE_BLOCKED',
      blockers: comparison.blockers,
    };
  }

  const nowIso = new Date().toISOString();
  const proposal: ShadowPromotionProposal = {
    proposalId: `PROP-CAND-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    strategyId: candidate.candidateId,
    strategyName: `${candidate.name} (${candidate.version})`,
    instrumentSymbol: 'MULTI',
    assetClass: 'CRYPTOCURRENCY',
    proposalType: 'PROMOTE_CANDIDATE_TO_CHALLENGER',
    rationale: `Isolated candidate promotion proposal -> ${candidate.targetChampionModelId}; sharpe=${candidate.candidateSharpeOos}, ece=${candidate.candidateEce}, psi=${candidate.maxPsiDrift}. Human MFA required.`,
    validationReportId: `VAL-${candidate.candidateId}`,
    status: 'PENDING_GUARDIAN_REVIEW',
    proposedBy: actorEmail,
    reviewedBy: null,
    reviewNote: null,
    createdAtIso: nowIso,
    reviewedAtIso: null,
  };

  candidate.sandboxStage = 'PROMOTION_PROPOSED';
  candidate.promotionProposalId = proposal.proposalId;
  candidate.lastEvaluatedIso = nowIso;

  runtime.shadowPromotionProposals.unshift(proposal);
  runtime.recordEventAndOutbox(
    'MODEL_PROMOTION_PROPOSED',
    'RESEARCH_LAB',
    candidate.candidateId,
    {
      modelId: candidate.candidateId,
      targetStage: 'CHALLENGER_HUMAN_REVIEW',
      proposedBy: actorEmail,
      proposalId: proposal.proposalId,
    },
    { sourceModule: 'QUANT_ANALYTICS', actorId: actorEmail }
  );
  runtime.appendServerAudit({
    actor: actorEmail,
    action: 'CANDIDATE_PROMOTION_PROPOSED',
    details: `Proposal ${proposal.proposalId} staged for ${candidate.candidateId} (awaiting explicit human OWNER approval; no auto-deploy)`,
    plane: 'P3_INTELLIGENCE',
  });
  runtime.persistServerState();

  return { ok: true, candidate, comparison, proposal };
}
