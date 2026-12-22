// Server Application Layer — Live Unified Intelligence Attendance Adapter
// Reads every active ATLAS intelligence store (Fundamentals & RG-04, Global Intelligence,
// Central-Bank Divergence, Self-Interrogation escalations, MCDE FVG/Sweeps, PPAIE, Intermarket)
// and synthesizes them into a single deterministic attendance decision & durable EvidenceItemV1[] set.

import { computeCentralBankDivergenceMatrix } from '../../domain/globalIntelligenceEngine.ts';
import {
  evaluateUnifiedIntelligenceAttendance,
  type UnifiedIntelligenceAttendanceResult,
} from '../../domain/intelligenceUtilization.ts';
import type { MarketSnapshotRef } from '../../domain/contracts.ts';
import type { MarketAsset } from '../../types/atlas.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

export interface BuildRuntimeAttendanceParams {
  runtime: AtlasRuntime;
  asset: MarketAsset;
  side: 'BUY' | 'SELL';
  asOfUtcIso: string;
  snapshotRef?: MarketSnapshotRef;
  arateRegime: string;
  arateConfidencePct: number;
  intermarketBias?: string | null;
  intermarketPairsCount?: number;
  mcdeDirectionalState?: string | null;
  mcdeNetPressure?: number | null;
  smcBias?: string | null;
  fvgAnalysis?: {
    activeBullishCount: number;
    activeBearishCount: number;
    nearestZoneType?: string;
  } | null;
  liquiditySweepAnalysis?: {
    trapRiskDirection: 'BULLISH_LOWER_SWEEP' | 'BEARISH_UPPER_SWEEP' | 'NONE';
    trapRiskScore: number;
    liquidityPressureBias: 'BULLISH_RECLAIM' | 'BEARISH_RECLAIM' | 'NEUTRAL';
  } | null;
  ppaie?: {
    structuralBias: string;
    mtfAligned: boolean;
    swingEfficiencyRatio: number;
    freshFvgCount?: number;
  } | null;
}

export function buildRuntimeIntelligenceAttendance(
  params: BuildRuntimeAttendanceParams
): UnifiedIntelligenceAttendanceResult {
  const { runtime, asset } = params;

  // 1. Fundamental Overview & RG-04 Event Risk Windows (strictly valid surprises only)
  let fundamental: Parameters<typeof evaluateUnifiedIntelligenceAttendance>[0]['fundamental'] = null;
  try {
    const overview = runtime.getFundamentalOverviewPayload({ symbol: asset.symbol });
    if (overview?.eventEvaluation) {
      const validSurprises = (overview.surprises ?? [])
        .filter((s) => s.status === 'VALID_SURPRISE')
        .map((s) => ({
          indicatorKey: s.observationId,
          normalizedSurprise: s.surpriseZScore,
          directionalBias:
            s.surpriseDirection === 'BEAT'
              ? 'BULLISH'
              : s.surpriseDirection === 'MISS'
              ? 'BEARISH'
              : null,
        }));
      fundamental = {
        eventPhase: overview.eventEvaluation.phase,
        blockNewRiskIncreasingEntries: overview.eventEvaluation.blockNewRiskIncreasingEntries,
        maxNotionalScalar: overview.eventEvaluation.maxNotionalScalar,
        eventReasons: overview.eventEvaluation.reasons ?? [],
        completenessStatus: overview.fundamentalSection?.completenessStatus,
        independentOriginCount: overview.fundamentalSection?.independentOriginCount,
        surprises: validSurprises,
      };
    }
  } catch {
    fundamental = null;
  }

  // 2. Global Intelligence (Geopolitical Verified Risks & Central-Bank Divergence)
  let globalIntelligence: Parameters<typeof evaluateUnifiedIntelligenceAttendance>[0]['globalIntelligence'] = null;
  try {
    const gi = runtime.getGlobalIntelligenceState();
    const divergence = computeCentralBankDivergenceMatrix(gi.centralBanks);
    const maxSpreadBps = divergence.reduce(
      (max, d) => Math.max(max, Math.abs(d.policyRateDiffBps)),
      0
    );
    const unverifiedReportCount = gi.geopoliticalEvents.filter(
      (e) => e.verificationTier === 'UNVERIFIED_REPORT'
    ).length;
    globalIntelligence = {
      geopoliticalEvents: gi.geopoliticalEvents.map((e) => ({
        recordId: e.recordId,
        title: e.title,
        verificationTier: e.verificationTier,
        severity: e.severity,
        affectedInstruments: e.affectedInstruments,
        affectedCommodities: e.affectedCommodities,
      })),
      macroEventsCount: gi.macroEvents.length,
      centralBankDivergenceSpreadBps: divergence.length > 0 ? maxSpreadBps : null,
      unverifiedReportCount,
    };
  } catch {
    globalIntelligence = null;
  }

  // 3. Autonomous Self-Interrogation Escalations & Learning Memory
  let interrogation: Parameters<typeof evaluateUnifiedIntelligenceAttendance>[0]['interrogation'] = null;
  try {
    const si = runtime.getSelfInterrogationState();
    const pending = si.escalations.filter((e) => e.status === 'PENDING_OWNER');
    interrogation = {
      pendingEscalationsCount: pending.length,
      criticalPendingCount: pending.filter((e) => e.severity === 'CRITICAL').length,
      recentVerifiedLessonsCount: si.learningMemory.totalVerifiedImprovements,
    };
  } catch {
    interrogation = null;
  }

  return evaluateUnifiedIntelligenceAttendance({
    symbol: asset.symbol,
    assetClass: asset.category,
    side: params.side,
    asOfUtcIso: params.asOfUtcIso,
    snapshotRef: params.snapshotRef,
    arateRegime: params.arateRegime,
    arateConfidencePct: params.arateConfidencePct,
    intermarketBias: params.intermarketBias,
    intermarketPairsCount: params.intermarketPairsCount,
    mcdeDirectionalState: params.mcdeDirectionalState,
    mcdeNetPressure: params.mcdeNetPressure,
    smcBias: params.smcBias,
    fvgAnalysis: params.fvgAnalysis,
    liquiditySweepAnalysis: params.liquiditySweepAnalysis,
    ppaie: params.ppaie,
    fundamental,
    globalIntelligence,
    interrogation,
  });
}
