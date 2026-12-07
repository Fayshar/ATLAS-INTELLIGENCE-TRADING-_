// Pure Domain Layer — Standardized Engine Output Contract (Blueprint v1.0 p.12)
// Zero I/O, Zero process.env, Zero framework dependencies.

import { sha256Hex } from '../../../src/domain/auditChain.ts';
import type { AdaptiveArbitrationDecision } from '../../../src/domain/adaptiveIntelligence.ts';
import type { MarketStateSnapshot } from '../../../src/domain/arateEngine.ts';
import { formatDualTimestamps } from '../../../src/domain/mccTelemetry.ts';
import type { SmcMarketStructureSnapshot } from '../../../src/domain/smcStructureEngine.ts';
import type { SoiOutputContract } from '../../../src/domain/soiContracts.ts';

export type IntelligenceDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export type ConfidenceCalibrationStatus =
  | 'EMPIRICALLY_CALIBRATED'
  | 'RULE_SCORE_ONLY'
  | 'UNVERIFIED_HEURISTIC';

export interface IntelligenceEvidenceItem {
  id: string;
  sourceEngine: string;
  summary: string;
  weight?: number;
  observedAtUtc: string;
}

export interface IntelligenceProvenance {
  sourceIds: string[];
  dataVersion: string;
  modelVersion?: string;
}

export interface IntelligenceValidityWindow {
  validFrom: string;
  expiresAt?: string;
}

/**
 * Standardized Output Contract for every ATLAS intelligence engine (Blueprint v1.0, p.12).
 * Rule: Confidence scores must NOT be treated as true calibrated probabilities unless
 * `confidenceCalibration === 'EMPIRICALLY_CALIBRATED'`.
 */
export interface IntelligenceResult {
  resultId: string;
  engineId: string;
  engineVersion: string;
  instrument?: string;
  timeframe?: string;
  observationTime: string;
  observationTimeEat: string;
  conclusion: string;
  direction?: IntelligenceDirection;
  confidence?: number;
  confidenceCalibration: ConfidenceCalibrationStatus;
  supportingEvidence: IntelligenceEvidenceItem[];
  opposingEvidence: IntelligenceEvidenceItem[];
  marketRegime?: string;
  limitations: string[];
  provenance: IntelligenceProvenance;
  validity: IntelligenceValidityWindow;
}

function makeResultId(engineId: string, instrument: string | undefined, observationTime: string): string {
  const hash = sha256Hex(`${engineId}|${instrument ?? 'GLOBAL'}|${observationTime}`).slice(0, 12).toUpperCase();
  return `INT-${hash}`;
}

export function validateIntelligenceResult(result: IntelligenceResult): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!result.resultId) errors.push('resultId is required');
  if (!result.engineId) errors.push('engineId is required');
  if (!result.engineVersion) errors.push('engineVersion is required');
  if (!result.observationTime) errors.push('observationTime is required');
  if (!result.conclusion) errors.push('conclusion is required');
  if (!Array.isArray(result.supportingEvidence)) errors.push('supportingEvidence must be an array');
  if (!Array.isArray(result.opposingEvidence)) errors.push('opposingEvidence must be an array');
  if (!Array.isArray(result.limitations)) errors.push('limitations must be an array');
  if (!result.provenance?.sourceIds?.length || !result.provenance?.dataVersion) {
    errors.push('provenance requires sourceIds and dataVersion');
  }
  if (!result.validity?.validFrom) errors.push('validity.validFrom is required');
  if (
    typeof result.confidence === 'number' &&
    (!Number.isFinite(result.confidence) || result.confidence < 0 || result.confidence > 1)
  ) {
    errors.push('confidence must be normalized within [0, 1]');
  }
  if (
    typeof result.confidence === 'number' &&
    result.confidenceCalibration !== 'EMPIRICALLY_CALIBRATED' &&
    result.limitations.length === 0
  ) {
    errors.push('Non-calibrated confidence scores must declare at least one limitation');
  }
  return { valid: errors.length === 0, errors };
}

export function soiResultToIntelligenceResult(soi: SoiOutputContract): IntelligenceResult {
  const dual = formatDualTimestamps(soi.asOfUtcIso);
  const direction: IntelligenceDirection =
    soi.hypothesis === 'BULLISH'
      ? 'BULLISH'
      : soi.hypothesis === 'BEARISH'
      ? 'BEARISH'
      : 'NEUTRAL';

  const supportingEvidence: IntelligenceEvidenceItem[] = [
    ...soi.rationale.map((r, i) => ({
      id: `SOI-RAT-${i + 1}`,
      sourceEngine: soi.moduleId,
      summary: r,
      observedAtUtc: dual.utcIso,
    })),
    ...soi.sessionRelations
      .filter((rel) => rel.statisticallySignificant)
      .map((rel) => ({
        id: `SOI-REL-${rel.relationType}`,
        sourceEngine: soi.moduleId,
        summary: `${rel.label}: OOS ${rel.oosHitRatePct.toFixed(1)}% (p=${rel.pValueTwoSided.toFixed(3)})`,
        weight: Number((rel.oosHitRatePct / 100).toFixed(3)),
        observedAtUtc: dual.utcIso,
      })),
  ];

  const opposingEvidence: IntelligenceEvidenceItem[] = [
    ...soi.dataQuality.warnings.map((w, i) => ({
      id: `SOI-DQ-${i + 1}`,
      sourceEngine: soi.moduleId,
      summary: `Data quality warning: ${w}`,
      observedAtUtc: dual.utcIso,
    })),
    ...soi.liquidity.anomalies.map((a, i) => ({
      id: `SOI-LIQ-${i + 1}`,
      sourceEngine: soi.moduleId,
      summary: `Liquidity anomaly: ${a}`,
      observedAtUtc: dual.utcIso,
    })),
  ];

  const limitations = [
    ...soi.dataQuality.unavailableFields.map((f) => `Unavailable input field: ${f}`),
    ...soi.liquidity.unavailableFields.map((f) => `Unavailable liquidity field: ${f}`),
    'SOI score reflects causal structural/session state (not a standalone execution signal or calibrated return probability).',
  ];

  return {
    resultId: makeResultId(soi.moduleId, soi.symbol, dual.utcIso),
    engineId: soi.moduleId,
    engineVersion: soi.engineVersion,
    instrument: soi.symbol,
    timeframe: soi.timeframe,
    observationTime: dual.utcIso,
    observationTimeEat: dual.eatIso,
    conclusion: `Session ${soi.sessionStateMachine.primarySession} (${soi.sessionStateMachine.state}): ${soi.hypothesis} hypothesis · OR ${soi.openingRange.breakoutStatus}`,
    direction,
    confidence: Number.isFinite(soi.confidence)
      ? Number(Math.max(0, Math.min(1, soi.confidence > 1 ? soi.confidence / 100 : soi.confidence)).toFixed(4))
      : 0,
    confidenceCalibration: 'RULE_SCORE_ONLY',
    supportingEvidence,
    opposingEvidence,
    marketRegime: `${soi.volatility.volatilityRegime}_${soi.sessionStateMachine.state}`,
    limitations,
    provenance: {
      sourceIds: [soi.idempotencyKey, soi.outputHash],
      dataVersion: `soi-${soi.schemaVersion}`,
      modelVersion: soi.engineVersion,
    },
    validity: {
      validFrom: dual.utcIso,
      expiresAt: new Date(dual.utcMs + 15 * 60_000).toISOString(),
    },
  };
}

export function smcResultToIntelligenceResult(
  smc: SmcMarketStructureSnapshot,
  observedAtIso: string = new Date().toISOString()
): IntelligenceResult {
  const dual = formatDualTimestamps(observedAtIso);
  const direction: IntelligenceDirection =
    smc.structuralBias === 'BULLISH'
      ? 'BULLISH'
      : smc.structuralBias === 'BEARISH'
      ? 'BEARISH'
      : 'NEUTRAL';

  const supportingEvidence: IntelligenceEvidenceItem[] = smc.structureEvents.slice(-5).map((ev) => ({
    id: ev.eventId,
    sourceEngine: 'atlas.analytical.smc.v1',
    summary: `${ev.eventType} at ${ev.closePrice} (prior protected ${ev.priorProtectedLevel ?? 'n/a'})`,
    observedAtUtc: dual.utcIso,
  }));

  const opposingEvidence: IntelligenceEvidenceItem[] = smc.twoCloseBreakouts
    .filter((tb) => tb.status === 'TRAP_STOP_RUN')
    .map((tb, idx) => ({
      id: `SMC-TRAP-${idx + 1}`,
      sourceEngine: 'atlas.analytical.smc.v1',
      summary: `${tb.levelLabel}: ${tb.status} — ${tb.explanation}`,
      observedAtUtc: dual.utcIso,
    }));

  return {
    resultId: makeResultId('atlas.analytical.smc.v1', smc.symbol, dual.utcIso),
    engineId: 'atlas.analytical.smc.v1',
    engineVersion: smc.schemaVersion,
    instrument: smc.symbol,
    timeframe: smc.timeframe,
    observationTime: dual.utcIso,
    observationTimeEat: dual.eatIso,
    conclusion: `SMC Bias ${smc.structuralBias} (HTF ${smc.higherTimeframeBias}) · ${smc.qualifiedFiveBoxObs.length} qualified 5-box OBs`,
    direction,
    confidence: smc.structuralBias === 'INSUFFICIENT_DATA' ? 0.2 : smc.qualifiedFiveBoxObs.length > 0 ? 0.72 : 0.55,
    confidenceCalibration: 'RULE_SCORE_ONLY',
    supportingEvidence,
    opposingEvidence,
    marketRegime: smc.higherTimeframeBias,
    limitations: [
      ...smc.criticalFactCheckNotes,
      'SMC score is deterministic structural confluence, not a calibrated empirical probability.',
    ],
    provenance: {
      sourceIds: [smc.snapshotHash],
      dataVersion: `smc-${smc.schemaVersion}`,
      modelVersion: smc.schemaVersion,
    },
    validity: {
      validFrom: dual.utcIso,
    },
  };
}

export function arateSnapshotToIntelligenceResult(snap: MarketStateSnapshot): IntelligenceResult {
  const dual = formatDualTimestamps(snap.timestampIso);
  const direction: IntelligenceDirection =
    snap.trend.direction === 'BULLISH'
      ? 'BULLISH'
      : snap.trend.direction === 'BEARISH'
      ? 'BEARISH'
      : 'NEUTRAL';

  return {
    resultId: makeResultId('atlas.market_intelligence.arate.v1', snap.symbol, dual.utcIso),
    engineId: 'atlas.market_intelligence.arate.v1',
    engineVersion: '1.0.0',
    instrument: snap.symbol,
    timeframe: snap.timeframe,
    observationTime: dual.utcIso,
    observationTimeEat: dual.eatIso,
    conclusion: `Regime ${snap.regime.current} (${snap.trend.direction} ${snap.trend.transitionState}) · Policy ${snap.regime.recommendedPolicy}`,
    direction,
    confidence: Number.isFinite(snap.regime.confidencePct)
      ? Number(Math.max(0, Math.min(1, snap.regime.confidencePct / 100)).toFixed(4))
      : 0,
    confidenceCalibration: 'UNVERIFIED_HEURISTIC',
    supportingEvidence: [
      {
        id: `ARATE-SEQ-${snap.sequence}`,
        sourceEngine: 'atlas.market_intelligence.arate.v1',
        summary: `EMA fast/slow ${snap.indicators.emaFast.toFixed(4)}/${snap.indicators.emaSlow.toFixed(4)} · ADX ${snap.indicators.adx14.toFixed(1)} · OFI ${snap.liquidityOrderFlow.orderFlowImbalancePct.toFixed(1)}%`,
        observedAtUtc: dual.utcIso,
      },
    ],
    opposingEvidence: snap.noNewEntry
      ? [
          {
            id: `ARATE-QUAR-${snap.sequence}`,
            sourceEngine: 'atlas.market_intelligence.arate.v1',
            summary: `Quarantine active: ${snap.quarantineReason ?? 'Freshness or liquidity gate failed'}`,
            observedAtUtc: dual.utcIso,
          },
        ]
      : [],
    marketRegime: snap.regime.current,
    limitations: [
      ...(snap.noNewEntry ? [`Entry quarantined: ${snap.quarantineReason ?? 'NO_NEW_ENTRY'}`] : []),
      'ARATE regime confidence reflects HMM/indicator hysteresis stability rather than forward return probability.',
    ],
    provenance: {
      sourceIds: [snap.instrumentId, `seq:${snap.sequence}`],
      dataVersion: 'arate-v1.0',
      modelVersion: '1.0.0',
    },
    validity: {
      validFrom: dual.utcIso,
    },
  };
}

export function arbitrationToIntelligenceResult(arb: AdaptiveArbitrationDecision): IntelligenceResult {
  const dual = formatDualTimestamps(arb.evaluatedAtIso);
  return {
    resultId: makeResultId('atlas.decision.arbitration.v1', arb.symbol, dual.utcIso),
    engineId: 'atlas.decision.arbitration.v1',
    engineVersion: '1.0.0',
    instrument: arb.symbol,
    observationTime: dual.utcIso,
    observationTimeEat: dual.eatIso,
    conclusion: `${arb.actionRecommendation} (${arb.winningStance}) · hysteresisLocked=${arb.hysteresisLocked}`,
    direction: arb.winningStance,
    confidence: Number.isFinite(arb.confidencePct)
      ? Number(Math.max(0, Math.min(1, arb.confidencePct / 100)).toFixed(4))
      : 0,
    confidenceCalibration: 'UNVERIFIED_HEURISTIC',
    supportingEvidence: arb.hypotheses.flatMap((h) =>
      h.supportingSignals.slice(0, 3).map((sig, i) => ({
        id: `ARB-${h.stance}-${i + 1}`,
        sourceEngine: 'atlas.decision.arbitration.v1',
        summary: `[${h.stance} score=${h.score}] ${sig}`,
        observedAtUtc: dual.utcIso,
      }))
    ),
    opposingEvidence: arb.contradictions.map((c, i) => ({
      id: `ARB-CTR-${i + 1}`,
      sourceEngine: 'atlas.decision.arbitration.v1',
      summary: c,
      observedAtUtc: dual.utcIso,
    })),
    limitations: [
      ...(arb.abstainReason ? [arb.abstainReason] : []),
      'Hypothesis competition scores require Calibration Gate (ECE/Brier) verification prior to capital sizing.',
    ],
    provenance: {
      sourceIds: arb.dominantConceptIds.length ? arb.dominantConceptIds : [arb.symbol],
      dataVersion: 'adaptive-arbitration-v1',
      modelVersion: '1.0.0',
    },
    validity: {
      validFrom: dual.utcIso,
    },
  };
}
