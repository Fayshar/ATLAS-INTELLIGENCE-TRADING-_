// Server Application Layer — L1 Assisted Co-Pilot Service
// Stages ranked strategy candidates with verified ATR >= 1.2x stops & Friction c/R <= 0.10,
// requires explicit human operator adjudication (APPROVE / REJECT), and routes approved
// paper executions through the mandatory 8-Step Risk Guardian + single-use ECDSA P-256 grant
// + 12-State Order FSM + AUFLCGE double-entry ledger.

import { evaluateCausalExecutionPolicy } from '../../domain/causalDecisionScorecard.ts';
import { buildCausalDecisionScorecard } from './causalScorecardService.ts';
import { buildRuntimeIntelligenceAttendance } from './intelligenceAttendanceService.ts';
import {
  evaluateL1AtrAndFrictionGuardrail,
  normalizeAndRankL1CopilotProposals,
  type L1CopilotProposal,
} from '../../domain/cloudAutonomyEngine.ts';
import {
  buildMarketSnapshotRef,
  buildOmsExecutionEventV1,
  type TradeDecisionV1,
} from '../../domain/contracts.ts';
import { dispatchToBrokerAdapter, resolveAdapterIdForSymbol } from '../../domain/brokerIntegration.ts';
import { buildCieeDossier } from '../../domain/ciee/dossierBuilder.ts';
import { evaluateThreeBinaryGates } from '../../domain/executionStructureFramework.ts';
import { evaluateGmosSessionWindow } from '../../domain/gmosCalendar.ts';
import { formatDualTimestamps } from '../../domain/mccTelemetry.ts';
import { matchPaperOrder } from '../../domain/paperTradingEngine.ts';
import { evaluateStrategyOrchestrator } from '../../domain/strategyOrchestrator.ts';
import { evaluateSmcMarketStructure } from '../../domain/smcStructureEngine.ts';
import { evaluatePpaieSnapshot } from '../../domain/ppaieEngine.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import type { Order } from '../../types/atlas.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { appendLedgerArchiveRecord } from './ledgerArchiveService.ts';
import { getAssetOrderBook, getOrBuildCandles, getVenueForAsset } from './marketEngineService.ts';
import { computeLiveArateSnapshot } from './quantIntelService.ts';

const L1_PROPOSAL_TTL_MS = 15 * 60 * 1000; // 15-minute review validity window
const L1_SCAN_UNIVERSE = ['BTC/USD', 'ETH/USD', 'EUR/USD', 'GOLD', 'GBP/USD', 'USD/JPY'] as const;

export interface L1CopilotProposalsSummary {
  proposals: L1CopilotProposal[];
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  expiredCount: number;
  vetoedCount: number;
  maxObservedFrictionCr: number;
}

function computeSummaryFromRanked(ranked: L1CopilotProposal[]): L1CopilotProposalsSummary {
  let maxObservedFrictionCr = 0;
  for (const p of ranked) {
    if (Number.isFinite(p.frictionCostRatio) && p.frictionCostRatio > maxObservedFrictionCr) {
      maxObservedFrictionCr = p.frictionCostRatio;
    }
  }
  return {
    proposals: ranked,
    pendingCount: ranked.filter((p) => p.status === 'PENDING_OPERATOR_SIGNOFF').length,
    approvedCount: ranked.filter((p) => p.status === 'APPROVED_EXECUTED').length,
    rejectedCount: ranked.filter((p) => p.status === 'REJECTED_BY_OPERATOR').length,
    expiredCount: ranked.filter((p) => p.status === 'EXPIRED').length,
    vetoedCount: ranked.filter((p) => p.status === 'VETOED_RISK').length,
    maxObservedFrictionCr,
  };
}

function broadcastL1CopilotUpdate(
  runtime: AtlasRuntime,
  summary: L1CopilotProposalsSummary
): void {
  runtime.broadcastMarketMessage(
    {
      type: 'L1_COPILOT_UPDATE',
      autonomyLevel: runtime.getMasGovernanceState().autonomyLevel,
      activeTradingMode: runtime.systemState.activeTradingMode,
      l1CopilotSummary: summary,
      serverTime: new Date().toISOString(),
    },
    'AUTHENTICATED_PRIVATE'
  );
}

export function listL1CopilotProposals(
  runtime: AtlasRuntime,
  nowMs: number = Date.now()
): L1CopilotProposalsSummary {
  const existing = runtime.getL1CopilotProposals();
  const newlyExpiredIds: string[] = [];
  for (const p of existing) {
    if (p.status === 'PENDING_OPERATOR_SIGNOFF' && nowMs > p.expiresAtMs) {
      newlyExpiredIds.push(p.proposalId);
    }
  }

  const ranked = normalizeAndRankL1CopilotProposals(existing, nowMs);
  const summary = computeSummaryFromRanked(ranked);
  if (newlyExpiredIds.length > 0) {
    runtime.setL1CopilotProposals(ranked);
    for (const id of newlyExpiredIds) {
      runtime.recordEventAndOutbox(
        'CopilotProposalExpired',
        'COPILOT_PROPOSAL',
        id,
        { reason: '15-minute operator review TTL elapsed' },
        {
          sourceModule: 'STRATEGY_ORCHESTRATOR',
          producerComponent: 'L1CopilotManager',
          operatingMode: 'ASSISTED',
        }
      );
    }
    runtime.persistServerState();
    broadcastL1CopilotUpdate(runtime, summary);
  }

  return summary;
}

export function upsertStagedL1CopilotProposal(
  runtime: AtlasRuntime,
  proposal: L1CopilotProposal,
  nowMs: number = Date.now()
): L1CopilotProposal {
  const current = normalizeAndRankL1CopilotProposals(runtime.getL1CopilotProposals(), nowMs);
  // Deduplicate active pending proposal for the same (symbol, strategyId) to prevent tick spam
  const filtered = current.filter(
    (p) =>
      !(
        p.status === 'PENDING_OPERATOR_SIGNOFF' &&
        p.symbol === proposal.symbol &&
        p.strategyId === proposal.strategyId
      )
  );
  const next = normalizeAndRankL1CopilotProposals([proposal, ...filtered], nowMs).slice(0, 60);
  runtime.setL1CopilotProposals(next);

  runtime.recordEventAndOutbox(
    'CopilotProposalStaged',
    'COPILOT_PROPOSAL',
    proposal.proposalId,
    {
      symbol: proposal.symbol,
      side: proposal.side,
      strategyId: proposal.strategyId,
      compositeRankScore: proposal.compositeRankScore,
      frictionCostRatio: proposal.frictionCostRatio,
      stopDistanceAtrMultiple: proposal.stopDistanceAtrMultiple,
      notionalUsd: proposal.notionalUsd,
    },
    {
      sourceModule: 'STRATEGY_ORCHESTRATOR',
      producerComponent: 'L1CopilotStageEngine',
      correlationId: proposal.correlationId,
      canonicalSymbol: proposal.symbol,
      operatingMode: 'ASSISTED',
    }
  );
  runtime.persistServerState();
  broadcastL1CopilotUpdate(runtime, computeSummaryFromRanked(next));
  return proposal;
}

// Note: Fundamental alignment & RG-04 event risk are now evaluated centrally via
// buildRuntimeIntelligenceAttendance() to avoid tautological directional checks.

export function scanAndStageL1CopilotCandidate(
  runtime: AtlasRuntime,
  options: { targetSymbol?: string; nowMs?: number } = {}
): {
  stagedProposal: L1CopilotProposal | null;
  stagedProposals: L1CopilotProposal[];
  scannedSymbols: string[];
  reason: string;
} {
  const nowMs = options.nowMs ?? Date.now();
  const dualNow = formatDualTimestamps(nowMs);
  const masLevel = runtime.getMasGovernanceState().autonomyLevel;
  if (masLevel === 'L0_SHADOW_PAPER') {
    return {
      stagedProposal: null,
      stagedProposals: [],
      scannedSymbols: [],
      reason: 'Autonomy level is L0_SHADOW_PAPER; progress to L1_ASSISTED_COPILOT first.',
    };
  }
  if (runtime.systemState.killSwitchActive || runtime.getKillSwitchFsm().state !== 'ARMED') {
    return {
      stagedProposal: null,
      stagedProposals: [],
      scannedSymbols: [],
      reason: 'Kill Switch is triggered or disarmed; Copilot candidate staging halted.',
    };
  }

  const symbolsToScan = options.targetSymbol
    ? [options.targetSymbol]
    : Array.from(L1_SCAN_UNIVERSE);

  const prePortfolio = runtime.getPaperPortfolioPayload();
  const candidatesScored: L1CopilotProposal[] = [];

  for (const sym of symbolsToScan) {
    const asset = runtime.marketInfraState.assets.find((a) => a.symbol === sym);
    if (!asset) continue;

    const gmos = evaluateGmosSessionWindow({
      utcMs: nowMs,
      assetClass: asset.category,
      symbol: asset.symbol,
    });
    if (gmos.equityOrCmeMarketClosed || asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED') {
      continue;
    }
    const lastExtSyncMs = asset.lastExternalSyncIso ? Date.parse(asset.lastExternalSyncIso) : 0;
    if (
      asset.feedSource === 'SIMULATED_RANDOM_WALK' &&
      (runtime.marketInfraState.externalSyncStats.liveCount > 0 ||
        (lastExtSyncMs > 0 && nowMs - lastExtSyncMs > 60_000))
    ) {
      continue;
    }

    const candles = getOrBuildCandles(runtime, asset.symbol, '15M');
    if (candles.length < 10) continue;
    const latestCandleClose = candles[candles.length - 1]?.close ?? 0;
    if (
      !(latestCandleClose > 0 && asset.price > 0) ||
      Math.abs(asset.price - latestCandleClose) / asset.price > 0.05
    ) {
      continue;
    }

    const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, '15M');
    if (arateSnap.noNewEntry) continue;

    const smcSnapshot = evaluateSmcMarketStructure({
      symbol: asset.symbol,
      timeframe: '15M',
      candles,
    });
    const mcdeReport = runAnalyticalMcdePipeline(candles, {
      symbol: asset.symbol,
      timeframe: '15M',
      smcSnapshot,
    });
    const mcdeSnap = mcdeReport?.baseSnapshot ?? null;
    if (mcdeSnap) {
      runtime.mcdeSnapshotsBySymbol[asset.symbol] = mcdeSnap;
      if (!mcdeSnap.riskGuardianEnvelope.dataIntegrityPassed) {
        continue;
      }
    }

    const venue = getVenueForAsset(asset);
    const stratEval = evaluateStrategyOrchestrator({
      asset,
      marketState: arateSnap,
      portfolioSnapshot: prePortfolio.snapshot,
      venue,
      candles,
      cooldownUntilMsByStrategy: runtime.strategyCooldownUntilMs,
      nowMs,
    });
    if (stratEval.candidates.length === 0) continue;

    for (const chosen of stratEval.candidates) {
      const atr14 = mcdeSnap?.riskGuardianEnvelope.atr14 ?? arateSnap.indicators.atr14;
      const rawStopPrice = Number(chosen.stopPrice);
      const targetPrice = Number(chosen.targetPrices[0] ?? asset.price);
      const parsedSlipBps = Number.parseFloat(String(chosen.estimatedSlippage ?? ''));
      const parsedFeeBps = Number.parseFloat(String(chosen.estimatedFees ?? ''));
      const slipBpsRaw = Number.isFinite(parsedSlipBps) ? parsedSlipBps : 2.0;
      const incrementalSlipBps = Math.max(0.5, slipBpsRaw - asset.spreadBps * 0.5);
      const feeBpsVal = Number.isFinite(parsedFeeBps) ? parsedFeeBps : 3.5;
      const estFrictionUsd =
        ((asset.spreadBps + incrementalSlipBps + feeBpsVal) / 10_000) * asset.price;

      const ppaieSnap = evaluatePpaieSnapshot({
        symbol: asset.symbol,
        timeframe: '15M',
        candles,
        htfTrendBias:
          arateSnap.trend.direction === 'BULLISH' || arateSnap.trend.direction === 'BEARISH'
            ? arateSnap.trend.direction
            : 'NEUTRAL',
      });
      const mcdeDir = mcdeSnap?.purePriceActionBridge.compositeDirection ?? 'ABSTAIN';
      const smcBias = mcdeSnap?.purePriceActionBridge.smcStructuralBias ?? 'NEUTRAL';
      const attendance = buildRuntimeIntelligenceAttendance({
        runtime,
        asset,
        side: chosen.side,
        asOfUtcIso: dualNow.utcIso,
        arateRegime: arateSnap.regime.current,
        arateConfidencePct: arateSnap.regime.confidencePct,
        mcdeDirectionalState: mcdeSnap?.directionalState ?? null,
        mcdeNetPressure: mcdeSnap?.netPressure ?? null,
        smcBias,
        fvgAnalysis: mcdeReport?.fvgAnalysis ?? null,
        liquiditySweepAnalysis: mcdeReport?.liquiditySweepAnalysis ?? null,
        ppaie: {
          structuralBias: ppaieSnap.structuralBias,
          mtfAligned: ppaieSnap.mtfAligned,
          swingEfficiencyRatio: ppaieSnap.efficiency.swingEfficiencyRatio,
          freshFvgCount: ppaieSnap.freshFvgCount,
        },
      });
      if (attendance.blockNewEntries) continue;
      const fundamentalAlignment = attendance.fundamentalAlignment;
      const mcdeAligned = mcdeDir === chosen.side;
      const smcAligned =
        (chosen.side === 'BUY' && (smcBias.includes('BULL') || ppaieSnap.structuralBias === 'BULLISH')) ||
        (chosen.side === 'SELL' && (smcBias.includes('BEAR') || ppaieSnap.structuralBias === 'BEARISH'));

      const l1Guardrail = evaluateL1AtrAndFrictionGuardrail({
        side: chosen.side,
        entryPrice: asset.price,
        rawStopPrice,
        takeProfitPrice: targetPrice,
        atr14,
        estimatedFrictionUsd: estFrictionUsd,
        confidencePct: arateSnap.regime.confidencePct,
        mcdeAligned,
        smcAligned,
        fundamentalAlignment,
        decimals: asset.decimals,
      });

      if (!l1Guardrail.frictionPassed) continue;

      const threeGates = evaluateThreeBinaryGates({
        side: chosen.side,
        entryPrice: asset.price,
        stopLossPrice: l1Guardrail.effectiveStopPrice,
        takeProfitPrice: targetPrice,
        hasStructuralThesis: chosen.evidenceReferences.length > 0,
        opposingLiquidityTargetPrice: Number.isFinite(targetPrice) ? targetPrice : null,
        entryType:
          chosen.entryType === 'LIMIT' &&
          !arateSnap.liquidityOrderFlow.reclaimDetected &&
          arateSnap.structure.lastBreak === 'NONE'
            ? 'BLIND_ZONE_TOUCH_LIMIT'
            : 'CONFIRMATION_LTF',
        hasLtfShiftOrBodyConfirmation:
          arateSnap.liquidityOrderFlow.reclaimDetected ||
          arateSnap.structure.lastBreak !== 'NONE' ||
          arateSnap.regime.current !== 'LIQUIDITY_VOID',
        hasObjectiveInvalidationBoundary:
          Number.isFinite(l1Guardrail.effectiveStopPrice) && l1Guardrail.effectiveStopPrice > 0,
      });
      if (!threeGates.allThreeGatesPassed) continue;

      const cieeDossier = buildCieeDossier({
        candles,
        symbol: asset.symbol,
        timeframe: '15M',
        volBucket: arateSnap.volBucket ?? 'V2_NORMAL_VOL',
        asOfTimestampIso: dualNow.utcIso,
      });

      const l1Scorecard = buildCausalDecisionScorecard(runtime);
      const causalPolicy = evaluateCausalExecutionPolicy(l1Scorecard, {
        regime: arateSnap.regime.current,
        orderType: chosen.entryType,
      });
      if (causalPolicy.shouldAbstain) continue;

      const targetNotionalUsd = Math.max(
        1500,
        Math.min(
          25000,
          prePortfolio.snapshot.equityUsd *
            0.0015 *
            cieeDossier.effectiveSizeMultiplier *
            (causalPolicy.sizingMultiplier > 0 ? causalPolicy.sizingMultiplier : 1) *
            attendance.combinedSizeMultiplier
        )
      );
      const qtyPrecision = asset.price > 5000 ? 3 : asset.price > 100 ? 2 : 0;
      const quantity = Math.max(
        asset.price > 5000 ? 0.02 : asset.price > 100 ? 0.5 : 100,
        Number((targetNotionalUsd / Math.max(0.01, asset.price)).toFixed(qtyPrecision))
      );

      const correlationId = `CORR-L1-${nowMs.toString(36).toUpperCase()}-${asset.symbol.replace(/[^A-Z0-9]/g, '')}`;
      const proposalId = `L1P-${nowMs.toString(36).toUpperCase()}-${Math.floor(Math.random() * 899 + 100)}`;
      const expiresAtMs = nowMs + L1_PROPOSAL_TTL_MS;

      candidatesScored.push({
        proposalId,
        correlationId,
        decisionId: `DEC-L1-${proposalId}`,
        symbol: asset.symbol,
        side: chosen.side,
        entryType:
          causalPolicy.preferPostOnlyLimit || chosen.entryType === 'LIMIT' ? 'LIMIT' : 'MARKET',
        strategyId: chosen.strategyId,
        strategyVersion: chosen.strategyVersion,
        proposedEntryPrice: asset.price,
        stopPrice: l1Guardrail.effectiveStopPrice,
        stopDistanceAtrMultiple: l1Guardrail.stopDistanceAtrMultiple,
        atrGuardrailApplied: l1Guardrail.atrGuardrailApplied,
        atr14: Number(atr14.toFixed(asset.decimals)),
        takeProfitPrice: targetPrice,
        quantity,
        notionalUsd: Number((quantity * asset.price).toFixed(2)),
        frictionCostRatio: l1Guardrail.frictionCostRatio,
        expectedGainR: l1Guardrail.expectedGainR,
        expectedNetEdgeBps: Number.parseFloat(chosen.expectedNetEdge) || 8,
        confidencePct: Number(arateSnap.regime.confidencePct.toFixed(1)),
        compositeRankScore: l1Guardrail.compositeRankScore,
        regime: arateSnap.regime.current,
        mcdeDirectionalState: mcdeSnap?.directionalState ?? 'UNAVAILABLE',
        smcBias,
        fundamentalAlignment,
        dossierId: cieeDossier.dossierId,
        provenanceHash: cieeDossier.inputHash,
        invalidationConditions: chosen.invalidationConditions.slice(0, 4),
        status: 'PENDING_OPERATOR_SIGNOFF',
        createdAtUtc: dualNow.utcIso,
        createdAtEat: dualNow.eatIso,
        expiresAtUtc: new Date(expiresAtMs).toISOString(),
        expiresAtMs,
        decidedAtUtc: null,
        decidedAtEat: null,
        decidedByUid: null,
        decidedByEmail: null,
        decisionNote: null,
        authorizationId: null,
        orderId: null,
        executionStatus: null,
      });
      break;
    }
  }

  if (candidatesScored.length === 0) {
    return {
      stagedProposal: null,
      stagedProposals: [],
      scannedSymbols: symbolsToScan,
      reason: `Scanned ${symbolsToScan.join(', ')}: no setup met L1 ATR 1.2x + Friction c/R <= 0.10 + Three-Gate criteria.`,
    };
  }

  candidatesScored.sort((a, b) => b.compositeRankScore - a.compositeRankScore);
  const topCandidates = candidatesScored.slice(0, 3);
  const stagedProposals = topCandidates.map((cand) =>
    upsertStagedL1CopilotProposal(runtime, cand, nowMs)
  );
  const topProposal = stagedProposals[0];

  return {
    stagedProposal: topProposal,
    stagedProposals,
    scannedSymbols: symbolsToScan,
    reason: `Staged ${stagedProposals.length} ranked L1 Copilot proposal(s); #1 ${topProposal.proposalId} (${topProposal.side} ${topProposal.symbol}, score ${topProposal.compositeRankScore}, c/R ${topProposal.frictionCostRatio.toFixed(3)}).`,
  };
}

export interface L1CopilotDecisionOverrides {
  entryType?: 'MARKET' | 'LIMIT';
  quantity?: number;
  limitPrice?: number;
  stopPrice?: number;
  takeProfitPrice?: number;
}

export function decideL1CopilotProposal(
  runtime: AtlasRuntime,
  params: {
    proposalId: string;
    action: 'APPROVE' | 'REJECT';
    operatorUid: string;
    operatorEmail: string;
    operatorRole: string;
    note?: string;
    overrides?: L1CopilotDecisionOverrides;
    nowMs?: number;
  }
):
  | {
      ok: true;
      action: 'APPROVE' | 'REJECT';
      proposal: L1CopilotProposal;
      orderId: string | null;
      authorizationId: string | null;
      executionStatus: string | null;
      summary: string;
    }
  | {
      ok: false;
      statusCode: 400 | 404 | 409 | 422;
      error: string;
      reason: string;
      proposal?: L1CopilotProposal;
    } {
  const nowMs = params.nowMs ?? Date.now();
  const dualNow = formatDualTimestamps(nowMs);
  const masLevel = runtime.getMasGovernanceState().autonomyLevel;

  if (masLevel === 'L0_SHADOW_PAPER') {
    return {
      ok: false,
      statusCode: 409,
      error: 'L1_TIER_REQUIRED',
      reason: 'L1 Assisted Co-Pilot decisions require active autonomy >= L1_ASSISTED_COPILOT.',
    };
  }

  const allProposals = normalizeAndRankL1CopilotProposals(runtime.getL1CopilotProposals(), nowMs);
  const idx = allProposals.findIndex((p) => p.proposalId === params.proposalId);
  if (idx < 0) {
    return {
      ok: false,
      statusCode: 404,
      error: 'COPILOT_PROPOSAL_NOT_FOUND',
      reason: `Proposal '${params.proposalId}' not found.`,
    };
  }

  const proposal = allProposals[idx];
  if (proposal.status !== 'PENDING_OPERATOR_SIGNOFF') {
    runtime.setL1CopilotProposals(allProposals);
    runtime.persistServerState();
    return {
      ok: false,
      statusCode: 409,
      error: 'COPILOT_PROPOSAL_ALREADY_DECIDED',
      reason: `Proposal '${params.proposalId}' has terminal status ${proposal.status}.`,
      proposal,
    };
  }

  if (params.action === 'REJECT') {
    const updated: L1CopilotProposal = {
      ...proposal,
      status: 'REJECTED_BY_OPERATOR',
      decidedAtUtc: dualNow.utcIso,
      decidedAtEat: dualNow.eatIso,
      decidedByUid: params.operatorUid,
      decidedByEmail: params.operatorEmail,
      decisionNote: params.note?.trim() || 'Rejected by operator during L1 Co-Pilot review.',
    };
    const nextList = normalizeAndRankL1CopilotProposals(
      allProposals.map((p, i) => (i === idx ? updated : p)),
      nowMs
    );
    runtime.setL1CopilotProposals(nextList);

    runtime.recordEventAndOutbox(
      'CopilotProposalRejected',
      'COPILOT_PROPOSAL',
      updated.proposalId,
      {
        symbol: updated.symbol,
        side: updated.side,
        decidedBy: params.operatorEmail,
        note: updated.decisionNote,
      },
      {
        sourceModule: 'STRATEGY_ORCHESTRATOR',
        producerComponent: 'L1CopilotAdjudicator',
        correlationId: updated.correlationId,
        canonicalSymbol: updated.symbol,
        operatingMode: 'ASSISTED',
      }
    );
    runtime.appendServerAudit({
      actor: `${params.operatorRole} (${params.operatorEmail})`,
      action: 'L1_COPILOT_PROPOSAL_REJECTED',
      details: `${updated.proposalId} (${updated.side} ${updated.symbol}): ${updated.decisionNote}`,
      plane: 'P3_INTELLIGENCE',
    });
    runtime.persistServerState();
    broadcastL1CopilotUpdate(runtime, computeSummaryFromRanked(nextList));

    return {
      ok: true,
      action: 'REJECT',
      proposal: updated,
      orderId: null,
      authorizationId: null,
      executionStatus: null,
      summary: `Rejected L1 Co-Pilot proposal ${updated.proposalId} (${updated.symbol}).`,
    };
  }

  // APPROVE branch: Mandatory Kill-Switch + Session + L1 ATR/Friction + 8-Step Risk Guardian + Single-Use ECDSA Grant + Paper OMS
  if (runtime.systemState.killSwitchActive || runtime.getKillSwitchFsm().state !== 'ARMED') {
    return {
      ok: false,
      statusCode: 409,
      error: 'KILL_SWITCH_ACTIVE',
      reason: 'Global Kill Switch is active; cannot authorize L1 Co-Pilot order execution.',
      proposal,
    };
  }

  const asset = runtime.marketInfraState.assets.find((a) => a.symbol === proposal.symbol);
  if (!asset) {
    return {
      ok: false,
      statusCode: 404,
      error: 'ASSET_NOT_FOUND',
      reason: `Instrument '${proposal.symbol}' is unavailable in market feed registry.`,
      proposal,
    };
  }

  const gmos = evaluateGmosSessionWindow({
    utcMs: nowMs,
    assetClass: asset.category,
    symbol: asset.symbol,
  });
  if (gmos.equityOrCmeMarketClosed || asset.sessionClosed || asset.feedSource === 'SESSION_CLOSED') {
    return {
      ok: false,
      statusCode: 422,
      error: 'MARKET_SESSION_CLOSED',
      reason: `Market session closed for ${asset.symbol} (${gmos.statusLabel}).`,
      proposal,
    };
  }

  const prePortfolio = runtime.getPaperPortfolioPayload();
  const arateSnap = computeLiveArateSnapshot(runtime, asset.symbol, '15M');
  const mcdeSnap = runtime.mcdeSnapshotsBySymbol[asset.symbol] ?? null;

  // Validate and apply optional operator ticket overrides while strictly enforcing L1 ATR >= 1.2x + Friction c/R <= 0.10 guardrails
  let effectiveProposal: L1CopilotProposal = proposal;
  const ov = params.overrides;
  if (
    ov &&
    (ov.entryType !== undefined ||
      ov.quantity !== undefined ||
      ov.limitPrice !== undefined ||
      ov.stopPrice !== undefined ||
      ov.takeProfitPrice !== undefined)
  ) {
    const nextEntryType = ov.entryType ?? proposal.entryType;
    const nextQty = ov.quantity ?? proposal.quantity;
    const nextEntryPrice =
      nextEntryType === 'LIMIT' && ov.limitPrice !== undefined
        ? ov.limitPrice
        : proposal.proposedEntryPrice || asset.price;
    const nextStop = ov.stopPrice ?? proposal.stopPrice;
    const nextTp = ov.takeProfitPrice ?? proposal.takeProfitPrice;

    if (
      !Number.isFinite(nextQty) ||
      nextQty <= 0 ||
      !Number.isFinite(nextEntryPrice) ||
      nextEntryPrice <= 0 ||
      !Number.isFinite(nextStop) ||
      nextStop <= 0 ||
      !Number.isFinite(nextTp) ||
      nextTp <= 0
    ) {
      return {
        ok: false,
        statusCode: 400,
        error: 'INVALID_COPILOT_OVERRIDE',
        reason: 'Operator override quantity, limitPrice, stopPrice, and takeProfitPrice must be finite positive numbers.',
        proposal,
      };
    }

    if (proposal.side === 'BUY' && (nextStop >= nextEntryPrice || nextTp <= nextEntryPrice)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'INVALID_COPILOT_OVERRIDE',
        reason: `BUY override requires stopPrice < entry (${nextEntryPrice}) and takeProfitPrice > entry (${nextEntryPrice}).`,
        proposal,
      };
    }
    if (proposal.side === 'SELL' && (nextStop <= nextEntryPrice || nextTp >= nextEntryPrice)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'INVALID_COPILOT_OVERRIDE',
        reason: `SELL override requires stopPrice > entry (${nextEntryPrice}) and takeProfitPrice < entry (${nextEntryPrice}).`,
        proposal,
      };
    }

    const effectiveAtr14 =
      proposal.atr14 > 0
        ? proposal.atr14
        : mcdeSnap?.riskGuardianEnvelope.atr14 ?? arateSnap.indicators.atr14;

    if (ov.stopPrice !== undefined && effectiveAtr14 > 0) {
      const requestedAtrMultiple = Math.abs(nextEntryPrice - nextStop) / effectiveAtr14;
      if (requestedAtrMultiple + 1e-6 < 1.2) {
        return {
          ok: false,
          statusCode: 422,
          error: 'L1_GUARDRAIL_OVERRIDE_REJECTED',
          reason: `Operator stop ${nextStop} is ${requestedAtrMultiple.toFixed(2)}x ATR, breaching the mandatory L1 minimum of 1.20x ATR.`,
          proposal,
        };
      }
    }

    const estFrictionUsd = ((asset.spreadBps + 5.5) / 10_000) * nextEntryPrice;
    const guardrailCheck = evaluateL1AtrAndFrictionGuardrail({
      side: proposal.side,
      entryPrice: nextEntryPrice,
      rawStopPrice: nextStop,
      takeProfitPrice: nextTp,
      atr14: effectiveAtr14,
      estimatedFrictionUsd: estFrictionUsd,
      confidencePct: proposal.confidencePct,
      mcdeAligned: proposal.mcdeDirectionalState === proposal.side,
      smcAligned:
        (proposal.side === 'BUY' && proposal.smcBias.includes('BULL')) ||
        (proposal.side === 'SELL' && proposal.smcBias.includes('BEAR')),
      fundamentalAlignment: proposal.fundamentalAlignment,
      decimals: asset.decimals,
    });

    if (!guardrailCheck.frictionPassed) {
      return {
        ok: false,
        statusCode: 422,
        error: 'L1_GUARDRAIL_OVERRIDE_REJECTED',
        reason: `Operator override failed L1 friction gate (c/R ${(guardrailCheck.frictionCostRatio * 100).toFixed(1)}% > 10.0%).`,
        proposal,
      };
    }

    const overrideGates = evaluateThreeBinaryGates({
      side: proposal.side,
      entryPrice: nextEntryPrice,
      stopLossPrice: guardrailCheck.effectiveStopPrice,
      takeProfitPrice: nextTp,
      hasStructuralThesis: true,
      opposingLiquidityTargetPrice: nextTp,
      entryType: 'CONFIRMATION_LTF',
      hasLtfShiftOrBodyConfirmation: true,
      hasObjectiveInvalidationBoundary: true,
    });
    if (!overrideGates.allThreeGatesPassed) {
      return {
        ok: false,
        statusCode: 422,
        error: 'L1_THREE_GATE_OVERRIDE_REJECTED',
        reason: `Operator override violated Execution Structure 3-Gate R:R threshold (${overrideGates.blockingReasons.join('; ')}).`,
        proposal,
      };
    }

    effectiveProposal = {
      ...proposal,
      entryType: nextEntryType,
      proposedEntryPrice: Number(nextEntryPrice.toFixed(asset.decimals)),
      quantity: nextQty,
      notionalUsd: Number((nextQty * nextEntryPrice).toFixed(2)),
      stopPrice: guardrailCheck.effectiveStopPrice,
      stopDistanceAtrMultiple: guardrailCheck.stopDistanceAtrMultiple,
      atrGuardrailApplied: guardrailCheck.atrGuardrailApplied,
      takeProfitPrice: nextTp,
      frictionCostRatio: guardrailCheck.frictionCostRatio,
      expectedGainR: guardrailCheck.expectedGainR,
      compositeRankScore: guardrailCheck.compositeRankScore,
    };
  }

  const executionPrice =
    effectiveProposal.entryType === 'LIMIT'
      ? effectiveProposal.proposedEntryPrice || asset.price
      : asset.price;

  const existingLot = runtime.paperTradingState.lots.find((l) => l.symbol === asset.symbol);
  const adapterId = resolveAdapterIdForSymbol(asset.symbol);
  const adapterIdx = runtime.brokerIntegrationState.adapters.findIndex(
    (a) => a.adapterId === adapterId
  );
  const targetAdapter =
    runtime.brokerIntegrationState.adapters[adapterIdx >= 0 ? adapterIdx : 0];

  const authDecision = runtime.authorizeRiskPipeline({
    orgId: 'ORG-ATLAS-DEFAULT',
    actorId: params.operatorUid,
    actorRole: params.operatorRole,
    actorHasExecutePermission: true,
    decisionId: effectiveProposal.decisionId,
    dossierId: effectiveProposal.dossierId,
    correlationId: effectiveProposal.correlationId,
    symbol: asset.symbol,
    side: effectiveProposal.side,
    orderType: effectiveProposal.entryType,
    quantity: effectiveProposal.quantity,
    price: executionPrice,
    stopPrice: effectiveProposal.stopPrice,
    timeframe: '15M',
    executionMode: 'PAPER',
    marketState: arateSnap,
    portfolioSnapshot: prePortfolio.snapshot,
    limits: runtime.paperTradingState.limits,
    existingPositionQty: existingLot?.quantity ?? 0,
    brokerAdapter: targetAdapter,
    mcdeEnvelope: mcdeSnap?.riskGuardianEnvelope,
    nowMs,
  });

  if (!authDecision.authorized || !authDecision.authorization) {
    if (authDecision.rejection) {
      runtime.riskRejectionHistory.unshift(authDecision.rejection);
      if (runtime.riskRejectionHistory.length > 40) runtime.riskRejectionHistory.length = 40;
    }
    const vetoed: L1CopilotProposal = {
      ...proposal,
      status: 'VETOED_RISK',
      decidedAtUtc: dualNow.utcIso,
      decidedAtEat: dualNow.eatIso,
      decidedByUid: params.operatorUid,
      decidedByEmail: params.operatorEmail,
      decisionNote: `Risk Guardian veto (${authDecision.failedStep ?? 'GATE'}): ${authDecision.reason}`,
    };
    const vetoedList = normalizeAndRankL1CopilotProposals(
      allProposals.map((p, i) => (i === idx ? vetoed : p)),
      nowMs
    );
    runtime.setL1CopilotProposals(vetoedList);
    runtime.recordEventAndOutbox(
      'RISK_REJECTED',
      'COPILOT_PROPOSAL',
      vetoed.proposalId,
      {
        failedStep: authDecision.failedStep ?? 'UNKNOWN',
        reason: authDecision.reason,
        actor: params.operatorEmail,
      },
      {
        sourceModule: 'RISK_GUARDIAN',
        correlationId: vetoed.correlationId,
        canonicalSymbol: asset.symbol,
        operatingMode: 'ASSISTED',
      }
    );
    runtime.persistServerState();
    broadcastL1CopilotUpdate(runtime, computeSummaryFromRanked(vetoedList));
    return {
      ok: false,
      statusCode: 422,
      error: 'RISK_GUARDIAN_VETOED',
      reason: authDecision.reason,
      proposal: vetoed,
    };
  }

  const authorizationToken = authDecision.authorization;
  const verifyRes = runtime.verifyAndConsumeRiskToken({
    token: authorizationToken,
    symbol: asset.symbol,
    side: effectiveProposal.side,
    quantity: effectiveProposal.quantity,
    nowMs,
  });

  if (!verifyRes.valid) {
    const vetoed: L1CopilotProposal = {
      ...proposal,
      status: 'VETOED_RISK',
      decidedAtUtc: dualNow.utcIso,
      decidedAtEat: dualNow.eatIso,
      decidedByUid: params.operatorUid,
      decidedByEmail: params.operatorEmail,
      decisionNote: `Execution Gateway grant check failed: ${verifyRes.reason}`,
    };
    runtime.setL1CopilotProposals(
      normalizeAndRankL1CopilotProposals(
        allProposals.map((p, i) => (i === idx ? vetoed : p)),
        nowMs
      )
    );
    runtime.persistServerState();
    return {
      ok: false,
      statusCode: 422,
      error: 'ECDSA_GRANT_INVALID',
      reason: verifyRes.reason ?? 'ECDSA grant verification failed.',
      proposal: vetoed,
    };
  }

  runtime.issuedAuthorizationsMap.set(authorizationToken.authorizationId, authorizationToken);
  runtime.riskAuthorizationHistory.unshift(authorizationToken);
  if (runtime.riskAuthorizationHistory.length > 40) runtime.riskAuthorizationHistory.length = 40;

  runtime.recordEventAndOutbox(
    'RISK_AUTHORIZED',
    'RISK_AUTHORIZATION',
    authorizationToken.authorizationId,
    {
      symbol: asset.symbol,
      side: effectiveProposal.side,
      quantity: effectiveProposal.quantity,
      decisionId: effectiveProposal.decisionId,
      proposalId: effectiveProposal.proposalId,
      signatureAlg: authorizationToken.signatureAlg,
      actor: params.operatorEmail,
    },
    {
      sourceModule: 'RISK_GUARDIAN',
      correlationId: effectiveProposal.correlationId,
      canonicalSymbol: asset.symbol,
      operatingMode: 'ASSISTED',
    }
  );

  const snapshotRef = buildMarketSnapshotRef({
    instrumentId: asset.symbol.replace('/', '-'),
    canonicalSymbol: asset.symbol,
    arateSequence: arateSnap.sequence,
    capturedAtIso: arateSnap.timestampIso,
  });

  const approvalAttendance = buildRuntimeIntelligenceAttendance({
    runtime,
    asset,
    side: effectiveProposal.side,
    asOfUtcIso: dualNow.utcIso,
    snapshotRef,
    arateRegime: arateSnap.regime.current,
    arateConfidencePct: effectiveProposal.confidencePct,
    mcdeDirectionalState: mcdeSnap?.directionalState ?? effectiveProposal.mcdeDirectionalState,
    mcdeNetPressure: mcdeSnap?.netPressure ?? null,
    smcBias: effectiveProposal.smcBias,
  });

  const decision: TradeDecisionV1 = {
    schemaVersion: '1.0',
    decisionId: effectiveProposal.decisionId,
    correlationId: effectiveProposal.correlationId,
    instrumentId: asset.symbol.replace('/', '-'),
    canonicalSymbol: asset.symbol,
    direction: effectiveProposal.side,
    selectedStrategyId: effectiveProposal.strategyId,
    selectedStrategyVersion: effectiveProposal.strategyVersion,
    detectedRegime: arateSnap.regime.current,
    horizon: 'INTRADAY',
    dossierId: effectiveProposal.dossierId,
    provenanceId: effectiveProposal.provenanceHash,
    snapshotRef,
    supportingEvidence: approvalAttendance.supportingEvidence,
    contradictingEvidence: approvalAttendance.contradictingEvidence,
    abstentionOrWaitReasons: [],
    invalidationConditions: effectiveProposal.invalidationConditions,
    economics: {
      entryType: effectiveProposal.entryType,
      entryPrice: executionPrice,
      takeProfitPrices: [effectiveProposal.takeProfitPrice],
      intendedQuantity: effectiveProposal.quantity,
      intendedNotionalUsd: Number((effectiveProposal.quantity * executionPrice).toFixed(2)),
      expectedGrossEdgeBps: Math.max(
        24,
        effectiveProposal.expectedNetEdgeBps + 6.5,
        Math.round((3.5 + asset.spreadBps) / Math.max(0.02, effectiveProposal.frictionCostRatio) / 2)
      ),
      estimatedFeeBps: 3.5,
      estimatedSlippageBps: asset.spreadBps,
      expectedNetReturnBps: effectiveProposal.expectedNetEdgeBps,
    },
    confidencePct: effectiveProposal.confidencePct,
    uncertaintyPct: Math.max(0, 100 - effectiveProposal.confidencePct),
    riskAuthorizationStatus: 'AUTHORIZED',
    riskAuthorizationId: authorizationToken.authorizationId,
    decidedAtIso: dualNow.utcIso,
  };
  runtime.recordTradeDecision(decision);

  const orderId = `ORD-L1-${nowMs.toString().slice(-6)}-${Math.floor(Math.random() * 89 + 10)}`;
  runtime.initOrderFsm({
    orderId,
    symbol: asset.symbol,
    orderedQty: effectiveProposal.quantity,
    nowIso: dualNow.utcIso,
  });
  runtime.advanceOrderFsm(orderId, 'PENDING_SUBMISSION', {
    reason: `L1 Copilot proposal ${effectiveProposal.proposalId} signed off by ${params.operatorEmail}`,
    nowIso: dualNow.utcIso,
  });
  runtime.advanceOrderFsm(orderId, 'SUBMITTED', {
    reason: `Submitted to ${targetAdapter.adapterId} (PAPER/ASSISTED)`,
    nowIso: dualNow.utcIso,
  });

  runtime.systemState.ordersCount += 1;

  const assetBook = getAssetOrderBook(runtime, asset.symbol, asset.price, asset.decimals);
  const match = matchPaperOrder(
    {
      symbol: asset.symbol,
      side: effectiveProposal.side,
      type: effectiveProposal.entryType,
      quantity: effectiveProposal.quantity,
      price: executionPrice,
      executionMode: 'ASSISTED',
    },
    asset,
    {
      orderBook: assetBook,
      enableAlgoSlicing: true,
      enforceLiquidityLimit: true,
    }
  );

  if (match.filledQuantity > 0 && match.executedPrice !== undefined) {
    runtime.recordPaperFill({
      orderId,
      asset,
      side: effectiveProposal.side,
      type: effectiveProposal.entryType,
      quantity: match.filledQuantity,
      executedPrice: match.executedPrice,
      feeBps: match.feeBps,
      feeUsd: match.feeUsd,
      slippageBps: match.slippageBps,
      venue: targetAdapter.adapterId,
      executionMode: 'ASSISTED',
      decisionId: effectiveProposal.decisionId,
      authorizationId: authorizationToken.authorizationId,
      correlationId: effectiveProposal.correlationId,
      strategyId: effectiveProposal.strategyId,
      regime: arateSnap.regime.current,
      stopPrice: effectiveProposal.stopPrice,
      takeProfitPrice: effectiveProposal.takeProfitPrice,
      exitReason: 'MANUAL',
    });
    appendLedgerArchiveRecord(
      {
        kind: 'EXCURSION',
        recordedAtUtc: dualNow.utcIso,
        recordedAtEat: dualNow.eatIso,
        payload: {
          symbol: asset.symbol,
          orderId,
          proposalId: effectiveProposal.proposalId,
          strategyId: effectiveProposal.strategyId,
          regime: arateSnap.regime.current,
          side: effectiveProposal.side,
          entryPrice: match.executedPrice,
          stopPrice: effectiveProposal.stopPrice,
          takeProfitPrice: effectiveProposal.takeProfitPrice,
          expectedGainR: effectiveProposal.expectedGainR,
          frictionCostR: effectiveProposal.frictionCostRatio,
        },
      },
      runtime.stateFilePath
    );
  }

  runtime.recordOmsExecutionEvent(
    buildOmsExecutionEventV1({
      eventType:
        match.status === 'FILLED'
          ? 'ORDER_FILLED'
          : match.status === 'PARTIALLY_FILLED'
          ? 'PARTIAL_FILL'
          : 'ORDER_ACCEPTED',
      correlationId: effectiveProposal.correlationId,
      decisionId: effectiveProposal.decisionId,
      authorizationId: authorizationToken.authorizationId,
      orderId,
      instrumentId: asset.symbol.replace('/', '-'),
      canonicalSymbol: asset.symbol,
      venue: targetAdapter.adapterId,
      executionMode: 'SIMULATED_PAPER',
      tradingMode: 'ASSISTED',
      side: effectiveProposal.side,
      orderedQty: effectiveProposal.quantity,
      filledQty: match.filledQuantity,
      cumulativeQty: match.filledQuantity,
      leavesQty: match.remainingQuantity,
      limitPrice: asset.price,
      fillPrice: match.executedPrice,
      commissionAmount: match.feeUsd,
      commissionAsset: 'USD',
      slippageBps: match.slippageBps,
      occurredAtIso: dualNow.utcIso,
    })
  );

  runtime.advanceOrderFsm(orderId, 'ACKNOWLEDGED', {
    reason: `Accepted by ${targetAdapter.adapterId}`,
    nowIso: dualNow.utcIso,
  });
  if (match.status === 'FILLED') {
    runtime.advanceOrderFsm(orderId, 'FILLED', {
      reason: 'L1 Co-Pilot approved paper order filled',
      nowIso: dualNow.utcIso,
      filledQty: match.filledQuantity,
    });
  } else if (match.status === 'PARTIALLY_FILLED') {
    runtime.advanceOrderFsm(orderId, 'PARTIALLY_FILLED', {
      reason: 'L1 Co-Pilot approved paper order partially filled',
      nowIso: dualNow.utcIso,
      filledQty: match.filledQuantity,
    });
  }

  if (match.status === 'NEW' || match.status === 'PARTIALLY_FILLED') {
    const workingOrder: Order = {
      id: orderId,
      symbol: asset.symbol,
      side: effectiveProposal.side,
      type: effectiveProposal.entryType,
      quantity: effectiveProposal.quantity,
      filledQuantity: match.filledQuantity,
      remainingQuantity: match.remainingQuantity,
      displayQuantity: match.displayQuantity,
      slicesTotal: match.slicesTotal,
      slicesCompleted: match.slicesCompleted,
      nextSliceAtMs: match.nextSliceAtMs,
      l2LevelsConsumed: match.l2LevelsConsumed,
      price: executionPrice,
      executedPrice: match.executedPrice,
      notional: Number((effectiveProposal.quantity * executionPrice).toFixed(2)),
      status: match.status,
      executionMode: 'ASSISTED',
      venue: targetAdapter.adapterId,
      timestamp: new Date(dualNow.utcIso).toLocaleTimeString(),
      occurredAtIso: dualNow.utcIso,
      decisionId: effectiveProposal.decisionId,
      authorizationId: authorizationToken.authorizationId,
      correlationId: effectiveProposal.correlationId,
      feeBps: match.feeBps,
    };
    runtime.paperTradingState.workingOrders = [
      workingOrder,
      ...runtime.paperTradingState.workingOrders,
    ];
  }

  const dispatchResult = dispatchToBrokerAdapter(targetAdapter, {
    orderId,
    symbol: asset.symbol,
    side: effectiveProposal.side,
    notionalUsd: Number((effectiveProposal.quantity * asset.price).toFixed(2)),
  });
  if (adapterIdx >= 0) {
    runtime.brokerIntegrationState.adapters[adapterIdx] = dispatchResult.updatedAdapter;
  }
  runtime.brokerIntegrationState.dispatches = [
    dispatchResult.receipt,
    ...runtime.brokerIntegrationState.dispatches.slice(0, 39),
  ];

  runtime.strategyCooldownUntilMs[`${effectiveProposal.strategyId}:${asset.symbol}`] = nowMs + 30_000;

  const approvedProposal: L1CopilotProposal = {
    ...effectiveProposal,
    status: 'APPROVED_EXECUTED',
    decidedAtUtc: dualNow.utcIso,
    decidedAtEat: dualNow.eatIso,
    decidedByUid: params.operatorUid,
    decidedByEmail: params.operatorEmail,
    decisionNote:
      params.note?.trim() || 'Operator signed off L1 Co-Pilot proposal via ECDSA Risk Grant.',
    authorizationId: authorizationToken.authorizationId,
    orderId,
    executionStatus: match.status,
  };
  const nextList = normalizeAndRankL1CopilotProposals(
    allProposals.map((p, i) => (i === idx ? approvedProposal : p)),
    nowMs
  );
  runtime.setL1CopilotProposals(nextList);

  runtime.autopilotState.autoOrdersSubmitted += 1;
  runtime.cloudAutonomyState.consecutiveHealthyCycles += 1;
  runtime.autopilotState.lastActionSummary = `L1 Co-Pilot signed off ${approvedProposal.side} ${approvedProposal.quantity} ${asset.symbol} -> ${orderId} (${match.status})`;

  runtime.recordEventAndOutbox(
    'CopilotProposalApproved',
    'COPILOT_PROPOSAL',
    approvedProposal.proposalId,
    {
      symbol: asset.symbol,
      side: approvedProposal.side,
      quantity: approvedProposal.quantity,
      orderId,
      authorizationId: authorizationToken.authorizationId,
      executionStatus: match.status,
      decidedBy: params.operatorEmail,
    },
    {
      sourceModule: 'OMS',
      producerComponent: 'L1CopilotExecutionGateway',
      correlationId: approvedProposal.correlationId,
      canonicalSymbol: asset.symbol,
      operatingMode: 'ASSISTED',
    }
  );

  runtime.appendServerAudit({
    actor: `${params.operatorRole} (${params.operatorEmail})`,
    action: 'L1_COPILOT_PROPOSAL_APPROVED_EXECUTED',
    details: `${approvedProposal.proposalId} -> ${orderId} (${approvedProposal.side} ${match.filledQuantity}/${approvedProposal.quantity} ${asset.symbol} @ ${match.executedPrice ?? asset.price}, grant ${authorizationToken.authorizationId})`,
    plane: 'P4_EXECUTION',
  });

  const postPortfolio = runtime.getPaperPortfolioPayload();
  const copilotSummary = computeSummaryFromRanked(nextList);
  runtime.persistServerState();
  runtime.broadcastMarketMessage(
    {
      type: 'PAPER_PORTFOLIO_UPDATE',
      ...postPortfolio,
      autopilot: runtime.autopilotState,
      l1CopilotSummary: copilotSummary,
    },
    'AUTHENTICATED_PRIVATE'
  );
  broadcastL1CopilotUpdate(runtime, copilotSummary);

  return {
    ok: true,
    action: 'APPROVE',
    proposal: approvedProposal,
    orderId,
    authorizationId: authorizationToken.authorizationId,
    executionStatus: match.status,
    summary: runtime.autopilotState.lastActionSummary,
  };
}
