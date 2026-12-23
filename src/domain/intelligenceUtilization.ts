// Pure Domain Layer — Unified Intelligence Attendance & Evidence Synthesis Engine
// Ensures every observed data stream, research finding, structural detector, event window,
// geopolitical risk record, and self-interrogation escalation is deterministically consumed
// in trade gating, position sizing, and durable TradeDecisionV1 evidence records.
//
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Governance Hard-Locks:
// - Never inflates position size above 1.0x (risk-reducing / conservative modulation only).
// - Unverified geopolitical headlines NEVER trigger execution or sizing expansion.
// - Never overrides Kill-Switch, Risk Guardian, or live-trading environment locks.

import { sha256Hex } from './auditChain.ts';
import type { L1FundamentalAlignment } from './cloudAutonomyEngine.ts';
import type { EvidenceItemV1, MarketSnapshotRef } from './contracts.ts';
import type {
  EpistemicStatus,
  EvidenceQualityState,
  IntelligenceDomainId,
} from './totalMarketIntelligence.ts';

export interface UnifiedIntelligenceAttendanceInput {
  symbol: string;
  assetClass: string;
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
  fundamental?: {
    eventPhase: 'CLEAR' | 'PRE_EVENT' | 'ACTIVE_WINDOW' | 'POST_EVENT';
    blockNewRiskIncreasingEntries: boolean;
    maxNotionalScalar: number;
    eventReasons: string[];
    completenessStatus?: string;
    independentOriginCount?: number;
    surprises?: Array<{
      indicatorKey?: string;
      title?: string;
      surprise?: number | null;
      normalizedSurprise?: number | null;
      directionalBias?: string | null;
    }>;
  } | null;
  globalIntelligence?: {
    geopoliticalEvents: Array<{
      recordId: string;
      title: string;
      verificationTier: string;
      severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
      affectedInstruments: string[];
      affectedCommodities: string[];
    }>;
    macroEventsCount: number;
    centralBankDivergenceSpreadBps?: number | null;
    unverifiedReportCount?: number;
  } | null;
  interrogation?: {
    pendingEscalationsCount: number;
    criticalPendingCount: number;
    recentVerifiedLessonsCount: number;
  } | null;
  cnmStructural?: {
    availability: 'AVAILABLE' | 'DEGRADED' | 'UNAVAILABLE';
    liquidityStress?: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
    anomalyCount?: number;
    topAnomalyCode?: string | null;
    eadiValidationStatus?: 'VALIDATED' | 'UNVERIFIED' | 'WATCH' | 'QUARANTINED' | 'REJECTED';
    featureDriftPsi?: number;
    ece?: number;
    independentAnaloguesCount?: number;
    contradictoryDisagreementsCount?: number;
  } | null;
  optimizationContext?: {
    availability: 'ACTIVE' | 'FAIL_SAFE_EXHAUSTIVE';
    computeTier: 'MINIMAL' | 'STANDARD' | 'ELEVATED' | 'EXHAUSTIVE';
    estimatedComputeSavingsPct: number;
    prunedOrDeferredCount: number;
    protectedSafetyViolations: number;
  } | null;
}

export interface UnifiedIntelligenceAttendanceResult {
  blockNewEntries: boolean;
  blockReason: string | null;
  combinedSizeMultiplier: number;
  fundamentalAlignment: L1FundamentalAlignment;
  supportingEvidence: EvidenceItemV1[];
  contradictingEvidence: EvidenceItemV1[];
  attendedDomains: string[];
  auditSummary: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function makeEvidenceItem(params: {
  idSuffix: string;
  domainId: IntelligenceDomainId;
  epistemicStatus: EpistemicStatus;
  qualityState: EvidenceQualityState;
  stance: 'SUPPORTING' | 'CONTRADICTING' | 'NEUTRAL';
  sourceIdentity: string;
  summary: string;
  metricValue?: number | string;
  metricUnit?: string;
  confidence: number;
  asOfUtcIso: string;
  snapshotRef?: MarketSnapshotRef;
  transformation: string;
}): EvidenceItemV1 {
  const inputDigest = sha256Hex(
    `${params.domainId}|${params.sourceIdentity}|${params.summary}|${params.asOfUtcIso}`
  ).slice(0, 16);
  return {
    schemaVersion: '1.0',
    evidenceId: `EV-${params.idSuffix}-${inputDigest.slice(0, 8).toUpperCase()}`,
    domainId: params.domainId,
    epistemicStatus: params.epistemicStatus,
    qualityState: params.qualityState,
    stance: params.stance,
    sourceIdentity: params.sourceIdentity,
    isSyntheticOrCurated: false,
    snapshotRef: params.snapshotRef,
    publicationTimeIso: params.asOfUtcIso,
    retrievalTimeIso: params.asOfUtcIso,
    ageSec: 0,
    slaSec: 900,
    summary: params.summary,
    metricValue: params.metricValue,
    metricUnit: params.metricUnit,
    confidence: Number(clamp(params.confidence, 0, 1).toFixed(3)),
    transformation: params.transformation,
    methodologyVersion: 'attendance-v1.0',
    inputDigest: `0x${inputDigest}`,
  };
}

function matchesSymbolOrClass(
  symbol: string,
  assetClass: string,
  affectedInstruments: string[],
  affectedCommodities: string[]
): boolean {
  if (affectedInstruments.length === 0 && affectedCommodities.length === 0) {
    return true;
  }
  const upperSym = symbol.toUpperCase();
  const baseSym = upperSym.split('/')[0] ?? upperSym;
  const upperClass = assetClass.toUpperCase();
  const allTargets = [...affectedInstruments, ...affectedCommodities].map((t) =>
    t.trim().toUpperCase()
  );
  return allTargets.some(
    (t) =>
      t === 'ALL' ||
      t === 'GLOBAL' ||
      t === upperSym ||
      t === baseSym ||
      t === upperClass ||
      upperSym.includes(t) ||
      t.includes(baseSym)
  );
}

function isSideBullishMatch(label: string, side: 'BUY' | 'SELL'): boolean | null {
  const up = label.toUpperCase();
  const isBull = up.includes('BULL') || up.includes('BUY') || up.includes('RISK_ON') || up.includes('ACCUM');
  const isBear = up.includes('BEAR') || up.includes('SELL') || up.includes('RISK_OFF') || up.includes('DISTRIB');
  if (isBull && !isBear) return side === 'BUY';
  if (isBear && !isBull) return side === 'SELL';
  return null;
}

export function evaluateUnifiedIntelligenceAttendance(
  input: UnifiedIntelligenceAttendanceInput
): UnifiedIntelligenceAttendanceResult {
  const supportingEvidence: EvidenceItemV1[] = [];
  const contradictingEvidence: EvidenceItemV1[] = [];
  const attendedDomains = new Set<string>();
  const throttleNotes: string[] = [];

  let blockNewEntries = false;
  let blockReason: string | null = null;
  let combinedSizeMultiplier = 1.0;

  // 1. ARATE Regime Evidence
  attendedDomains.add('ARATE_REGIME');
  const regimeConf = clamp(input.arateConfidencePct / 100, 0, 1);
  supportingEvidence.push(
    makeEvidenceItem({
      idSuffix: 'ARATE',
      domainId: 'QUANTITATIVE_STAT',
      epistemicStatus: 'MODEL_OUTPUT',
      qualityState: 'VERIFIED',
      stance: 'SUPPORTING',
      sourceIdentity: 'atlas.arate_engine',
      summary: `ARATE regime ${input.arateRegime} (${input.arateConfidencePct.toFixed(1)}% conf)`,
      metricValue: Number(input.arateConfidencePct.toFixed(1)),
      metricUnit: '%',
      confidence: regimeConf,
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'regime_state_classification',
    })
  );

  // 2. Intermarket Context Evidence
  if (input.intermarketBias) {
    attendedDomains.add('INTERMARKET_RELATIONSHIPS');
    const align = isSideBullishMatch(input.intermarketBias, input.side);
    const item = makeEvidenceItem({
      idSuffix: 'IMKT',
      domainId: 'CROSS_ASSET',
      epistemicStatus: 'OBSERVED_FACT',
      qualityState: 'VERIFIED',
      stance: align === true ? 'SUPPORTING' : align === false ? 'CONTRADICTING' : 'NEUTRAL',
      sourceIdentity: 'atlas.intermarket_signals',
      summary: `Intermarket bias ${input.intermarketBias} across ${input.intermarketPairsCount ?? 0} pairs`,
      metricValue: input.intermarketPairsCount ?? 0,
      metricUnit: 'pairs',
      confidence: 0.65,
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'cross_asset_relative_strength',
    });
    if (align === false) {
      contradictingEvidence.push(item);
      combinedSizeMultiplier *= 0.85;
      throttleNotes.push(`intermarket=${input.intermarketBias}(0.85x)`);
    } else if (align === true) {
      supportingEvidence.push(item);
    }
  }

  // 3. MCDE Bar Pressure & SMC Structure
  if (input.mcdeDirectionalState) {
    attendedDomains.add('MCDE_BAR_PRESSURE');
    const align = isSideBullishMatch(input.mcdeDirectionalState, input.side);
    const item = makeEvidenceItem({
      idSuffix: 'MCDE',
      domainId: 'MARKET_STRUCTURAL',
      epistemicStatus: 'MODEL_OUTPUT',
      qualityState: 'VERIFIED',
      stance: align === true ? 'SUPPORTING' : align === false ? 'CONTRADICTING' : 'NEUTRAL',
      sourceIdentity: 'atlas.mcde_v1.1',
      summary: `MCDE state ${input.mcdeDirectionalState} (netPressure ${(input.mcdeNetPressure ?? 0).toFixed(3)})`,
      metricValue: Number((input.mcdeNetPressure ?? 0).toFixed(3)),
      metricUnit: 'pressure',
      confidence: Math.min(0.95, 0.45 + Math.abs(input.mcdeNetPressure ?? 0) * 0.5),
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'mcde_closed_bar_decomposition',
    });
    if (align === false) {
      contradictingEvidence.push(item);
      combinedSizeMultiplier *= 0.8;
      throttleNotes.push(`mcde_oppose(0.80x)`);
    } else if (align === true) {
      supportingEvidence.push(item);
    }
  }

  // 4. MCDE Fair Value Gap (FVG) Analysis
  if (input.fvgAnalysis) {
    attendedDomains.add('FVG_IMBALANCE');
    const bull = input.fvgAnalysis.activeBullishCount;
    const bear = input.fvgAnalysis.activeBearishCount;
    const fvgFavorable =
      (input.side === 'BUY' && bull > bear) || (input.side === 'SELL' && bear > bull);
    const fvgOpposing =
      (input.side === 'BUY' && bear > bull + 1) || (input.side === 'SELL' && bull > bear + 1);
    const item = makeEvidenceItem({
      idSuffix: 'FVG',
      domainId: 'TECHNICAL_STRUCTURE',
      epistemicStatus: 'OBSERVED_FACT',
      qualityState: 'VERIFIED',
      stance: fvgFavorable ? 'SUPPORTING' : fvgOpposing ? 'CONTRADICTING' : 'NEUTRAL',
      sourceIdentity: 'atlas.mcde_fvg',
      summary: `Active FVGs +${bull}/-${bear}${input.fvgAnalysis.nearestZoneType ? ` (nearest ${input.fvgAnalysis.nearestZoneType})` : ''}`,
      metricValue: bull - bear,
      metricUnit: 'imbalance',
      confidence: 0.68,
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'three_bar_fvg_detection',
    });
    if (fvgFavorable) {
      supportingEvidence.push(item);
    } else if (fvgOpposing) {
      contradictingEvidence.push(item);
      combinedSizeMultiplier *= 0.85;
      throttleNotes.push(`opposing_fvg(0.85x)`);
    }
  }

  // 5. MCDE Liquidity Sweep Trap Detector
  if (input.liquiditySweepAnalysis && input.liquiditySweepAnalysis.trapRiskDirection !== 'NONE') {
    attendedDomains.add('LIQUIDITY_SWEEPS');
    const { trapRiskDirection, trapRiskScore } = input.liquiditySweepAnalysis;
    const isOpposingTrap =
      (input.side === 'SELL' && trapRiskDirection === 'BULLISH_LOWER_SWEEP') ||
      (input.side === 'BUY' && trapRiskDirection === 'BEARISH_UPPER_SWEEP');
    const item = makeEvidenceItem({
      idSuffix: 'SWEEP',
      domainId: 'MARKET_STRUCTURAL',
      epistemicStatus: 'OBSERVED_FACT',
      qualityState: isOpposingTrap ? 'CONFLICTING' : 'VERIFIED',
      stance: isOpposingTrap ? 'CONTRADICTING' : 'SUPPORTING',
      sourceIdentity: 'atlas.mcde_sweeps',
      summary: `Liquidity sweep ${trapRiskDirection} (trapScore ${trapRiskScore.toFixed(2)})`,
      metricValue: Number(trapRiskScore.toFixed(2)),
      metricUnit: 'score',
      confidence: clamp(trapRiskScore, 0.3, 0.95),
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'ssl_bsl_sweep_reclaim_detection',
    });
    if (isOpposingTrap) {
      contradictingEvidence.push(item);
      if (trapRiskScore >= 0.65) {
        combinedSizeMultiplier *= 0.6;
        throttleNotes.push(`sweep_trap_${trapRiskScore.toFixed(2)}(0.60x)`);
      } else {
        combinedSizeMultiplier *= 0.85;
        throttleNotes.push(`sweep_caution(0.85x)`);
      }
    } else {
      supportingEvidence.push(item);
    }
  }

  // 6. PPAIE Pure Price Action & Multi-Timeframe Alignment
  if (input.ppaie) {
    attendedDomains.add('PPAIE_PRICE_ACTION');
    const align = isSideBullishMatch(input.ppaie.structuralBias, input.side);
    const item = makeEvidenceItem({
      idSuffix: 'PPAIE',
      domainId: 'TECHNICAL_STRUCTURE',
      epistemicStatus: 'MODEL_OUTPUT',
      qualityState: 'VERIFIED',
      stance: align === true ? 'SUPPORTING' : align === false ? 'CONTRADICTING' : 'NEUTRAL',
      sourceIdentity: 'atlas.ppaie',
      summary: `PPAIE bias ${input.ppaie.structuralBias} (MTF=${input.ppaie.mtfAligned ? 'ALIGNED' : 'MIXED'}, ER=${input.ppaie.swingEfficiencyRatio.toFixed(2)})`,
      metricValue: Number(input.ppaie.swingEfficiencyRatio.toFixed(2)),
      metricUnit: 'ER',
      confidence: input.ppaie.mtfAligned ? 0.78 : 0.52,
      asOfUtcIso: input.asOfUtcIso,
      snapshotRef: input.snapshotRef,
      transformation: 'swing_efficiency_structure_analysis',
    });
    if (align === true && input.ppaie.mtfAligned) {
      supportingEvidence.push(item);
    } else if (align === false) {
      contradictingEvidence.push(item);
      combinedSizeMultiplier *= 0.85;
      throttleNotes.push(`ppaie_counter(0.85x)`);
    }
  }

  // 7. Fundamental Event-Risk (RG-04) & Real Surprise Polarity (Non-Tautological)
  let fundamentalAlignment: L1FundamentalAlignment = 'UNAVAILABLE';
  if (input.fundamental) {
    attendedDomains.add('FUNDAMENTAL_RG04');
    const { eventPhase, blockNewRiskIncreasingEntries, maxNotionalScalar, eventReasons, surprises } =
      input.fundamental;

    if (blockNewRiskIncreasingEntries || eventPhase === 'ACTIVE_WINDOW') {
      blockNewEntries = true;
      blockReason =
        eventReasons[0] ??
        `RG-04 Fundamental active event window blocks new risk-increasing entries on ${input.symbol}`;
      fundamentalAlignment = 'ADVERSE';
      contradictingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'RG04',
          domainId: 'FUNDAMENTAL',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'CONFLICTING',
          stance: 'CONTRADICTING',
          sourceIdentity: 'atlas.fundamental_rg04',
          summary: blockReason,
          metricValue: maxNotionalScalar,
          metricUnit: 'scalar',
          confidence: 0.95,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'rg04_event_risk_window_check',
        })
      );
    } else {
      if (Number.isFinite(maxNotionalScalar) && maxNotionalScalar > 0 && maxNotionalScalar < 1) {
        combinedSizeMultiplier *= maxNotionalScalar;
        throttleNotes.push(`rg04_${eventPhase}(${maxNotionalScalar.toFixed(2)}x)`);
        contradictingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'RG04W',
            domainId: 'MACROECONOMIC',
            epistemicStatus: 'OBSERVED_FACT',
            qualityState: 'VERIFIED',
            stance: 'CONTRADICTING',
            sourceIdentity: 'atlas.fundamental_rg04',
            summary: `RG-04 ${eventPhase} caps notional scalar at ${maxNotionalScalar.toFixed(2)}x`,
            metricValue: maxNotionalScalar,
            metricUnit: 'scalar',
            confidence: 0.85,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'rg04_window_sizing_throttle',
          })
        );
      }

      // Compute directional alignment from real fundamental surprises instead of a tautology
      const usableSurprises = surprises ?? [];
      let netScore = 0;
      for (const s of usableSurprises) {
        const dir = String(s.directionalBias ?? '').toUpperCase();
        if (dir.includes('BULL') || dir.includes('POSITIVE') || dir.includes('HAWKISH_USD')) {
          netScore += input.side === 'BUY' ? 1 : -1;
        } else if (dir.includes('BEAR') || dir.includes('NEGATIVE') || dir.includes('DOVISH_USD')) {
          netScore += input.side === 'SELL' ? 1 : -1;
        } else if (typeof s.normalizedSurprise === 'number' && Number.isFinite(s.normalizedSurprise)) {
          if (s.normalizedSurprise > 0.25) netScore += input.side === 'BUY' ? 1 : -1;
          else if (s.normalizedSurprise < -0.25) netScore += input.side === 'SELL' ? 1 : -1;
        }
      }

      if (netScore > 0) {
        fundamentalAlignment = 'SUPPORTIVE';
        supportingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'FUND',
            domainId: 'FUNDAMENTAL',
            epistemicStatus: 'OBSERVED_FACT',
            qualityState: 'VERIFIED',
            stance: 'SUPPORTING',
            sourceIdentity: 'atlas.fundamental_surprises',
            summary: `Fundamental surprises aligned with ${input.side} (netScore +${netScore})`,
            metricValue: netScore,
            metricUnit: 'score',
            confidence: 0.72,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'fundamental_surprise_polarity',
          })
        );
      } else if (netScore < 0) {
        fundamentalAlignment = 'ADVERSE';
        combinedSizeMultiplier *= 0.85;
        throttleNotes.push(`fund_adverse(0.85x)`);
        contradictingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'FUND',
            domainId: 'FUNDAMENTAL',
            epistemicStatus: 'OBSERVED_FACT',
            qualityState: 'CONFLICTING',
            stance: 'CONTRADICTING',
            sourceIdentity: 'atlas.fundamental_surprises',
            summary: `Fundamental surprises oppose ${input.side} (netScore ${netScore})`,
            metricValue: netScore,
            metricUnit: 'score',
            confidence: 0.72,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'fundamental_surprise_polarity',
          })
        );
      } else {
        fundamentalAlignment = 'NEUTRAL';
      }
    }
  }

  // 8. Global Intelligence (Geopolitical Verified Risks Only — Unverified Headlines Never Trade)
  if (input.globalIntelligence) {
    attendedDomains.add('GLOBAL_INTELLIGENCE');
    const verifiedTiers = new Set(['CONFIRMED_EVENT', 'OFFICIAL_STATEMENT', 'CORROBORATED_REPORTING']);
    const relevantVerifiedRisks = input.globalIntelligence.geopoliticalEvents.filter(
      (ev) =>
        verifiedTiers.has(ev.verificationTier) &&
        (ev.severity === 'CRITICAL' || ev.severity === 'HIGH') &&
        matchesSymbolOrClass(input.symbol, input.assetClass, ev.affectedInstruments, ev.affectedCommodities)
    );
    const hasCritical = relevantVerifiedRisks.some((r) => r.severity === 'CRITICAL');
    const hasHigh = relevantVerifiedRisks.some((r) => r.severity === 'HIGH');
    if (hasCritical) {
      combinedSizeMultiplier *= 0.5;
      throttleNotes.push(`geo_critical(0.50x)`);
      const top = relevantVerifiedRisks.find((r) => r.severity === 'CRITICAL')!;
      contradictingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'GEO',
          domainId: 'GEOPOLITICAL',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'CONFLICTING',
          stance: 'CONTRADICTING',
          sourceIdentity: 'atlas.global_intelligence',
          summary: `Verified CRITICAL geopolitical risk: ${top.title}`,
          metricValue: relevantVerifiedRisks.length,
          metricUnit: 'events',
          confidence: 0.85,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'verified_geopolitical_risk_throttle',
        })
      );
    } else if (hasHigh) {
      combinedSizeMultiplier *= 0.75;
      throttleNotes.push(`geo_high(0.75x)`);
      const top = relevantVerifiedRisks.find((r) => r.severity === 'HIGH')!;
      contradictingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'GEO',
          domainId: 'GEOPOLITICAL',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'VERIFIED',
          stance: 'CONTRADICTING',
          sourceIdentity: 'atlas.global_intelligence',
          summary: `Verified HIGH geopolitical risk: ${top.title}`,
          metricValue: relevantVerifiedRisks.length,
          metricUnit: 'events',
          confidence: 0.75,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'verified_geopolitical_risk_throttle',
        })
      );
    }
    if (typeof input.globalIntelligence.centralBankDivergenceSpreadBps === 'number') {
      supportingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'CBDIV',
          domainId: 'MACROECONOMIC',
          epistemicStatus: 'MODEL_OUTPUT',
          qualityState: 'VERIFIED',
          stance: 'NEUTRAL',
          sourceIdentity: 'atlas.central_bank_divergence',
          summary: `Central bank policy spread ${input.globalIntelligence.centralBankDivergenceSpreadBps.toFixed(0)} bps across ${input.globalIntelligence.macroEventsCount} tracked macro events`,
          metricValue: Number(input.globalIntelligence.centralBankDivergenceSpreadBps.toFixed(0)),
          metricUnit: 'bps',
          confidence: 0.7,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'policy_rate_divergence_matrix',
        })
      );
    }
  }

  // 9. Autonomous Self-Interrogation Escalations & Learning Memory
  if (input.interrogation) {
    attendedDomains.add('SELF_INTERROGATION');
    if (input.interrogation.criticalPendingCount > 0) {
      combinedSizeMultiplier *= 0.75;
      throttleNotes.push(`critical_escalations_${input.interrogation.criticalPendingCount}(0.75x)`);
      contradictingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'INTERR',
          domainId: 'RISK_EXPOSURE',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'CONFLICTING',
          stance: 'CONTRADICTING',
          sourceIdentity: 'atlas.self_interrogation',
          summary: `${input.interrogation.criticalPendingCount} unresolved critical self-interrogation escalation(s) active`,
          metricValue: input.interrogation.criticalPendingCount,
          metricUnit: 'escalations',
          confidence: 0.9,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'unresolved_escalation_safety_throttle',
        })
      );
    }
  }

  // 10. Core Neutral Matrix (CNM) & EADI Validation Doctrine (Strictly Conservative)
  if (input.cnmStructural) {
    attendedDomains.add('CNM_STRUCTURAL');
    const cnm = input.cnmStructural;
    if (cnm.availability === 'UNAVAILABLE') {
      combinedSizeMultiplier *= 0.85;
      throttleNotes.push('cnm_unavailable(0.85x)');
      contradictingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'CNMNA',
          domainId: 'MARKET_STRUCTURAL',
          epistemicStatus: 'HYPOTHESIS',
          qualityState: 'UNAVAILABLE',
          stance: 'NEUTRAL',
          sourceIdentity: 'atlas.cnm',
          summary: 'CNM structural intelligence unavailable — degraded safely without fabricated results',
          metricValue: 0,
          metricUnit: 'flag',
          confidence: 0.4,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'cnm_failure_isolation_guard',
        })
      );
    } else {
      if (cnm.eadiValidationStatus === 'QUARANTINED' || (typeof cnm.featureDriftPsi === 'number' && cnm.featureDriftPsi > 0.25)) {
        combinedSizeMultiplier *= 0.5;
        throttleNotes.push('cnm_psi_quarantine(0.50x)');
        contradictingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'CNMQ',
            domainId: 'DERIVATIVES_VOL',
            epistemicStatus: 'MODEL_OUTPUT',
            qualityState: 'CONFLICTING',
            stance: 'CONTRADICTING',
            sourceIdentity: 'atlas.cnm.eadi',
            summary: `EADI feature drift quarantine active (PSI=${(cnm.featureDriftPsi ?? 0).toFixed(3)})`,
            metricValue: Number((cnm.featureDriftPsi ?? 0).toFixed(3)),
            metricUnit: 'psi',
            confidence: 0.9,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'validation_doctrine_psi_gate',
          })
        );
      } else if (cnm.eadiValidationStatus === 'UNVERIFIED') {
        combinedSizeMultiplier *= 0.75;
        throttleNotes.push('cnm_oos_unverified(0.75x)');
      }

      if (cnm.liquidityStress === 'CRITICAL') {
        combinedSizeMultiplier *= 0.6;
        throttleNotes.push('cnm_liq_critical(0.60x)');
        contradictingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'CNMLIQ',
            domainId: 'MARKET_STRUCTURAL',
            epistemicStatus: 'OBSERVED_FACT',
            qualityState: 'CONFLICTING',
            stance: 'CONTRADICTING',
            sourceIdentity: 'atlas.cnm.xmie',
            summary: 'CNM/XMIE liquidity topology reports CRITICAL liquidity stress',
            metricValue: 1,
            metricUnit: 'flag',
            confidence: 0.85,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'liquidity_topology_stress_throttle',
          })
        );
      } else if ((cnm.anomalyCount ?? 0) > 0) {
        combinedSizeMultiplier *= 0.85;
        throttleNotes.push(`cnm_anomalies_${cnm.anomalyCount}(0.85x)`);
        contradictingEvidence.push(
          makeEvidenceItem({
            idSuffix: 'CNMANOM',
            domainId: 'MARKET_STRUCTURAL',
            epistemicStatus: 'MODEL_OUTPUT',
            qualityState: 'CONFLICTING',
            stance: 'CONTRADICTING',
            sourceIdentity: 'atlas.cnm.discovery',
            summary: `CNM detected ${cnm.anomalyCount} structural anomaly(ies)${cnm.topAnomalyCode ? `: ${cnm.topAnomalyCode}` : ''}`,
            metricValue: cnm.anomalyCount ?? 0,
            metricUnit: 'anomalies',
            confidence: 0.75,
            asOfUtcIso: input.asOfUtcIso,
            snapshotRef: input.snapshotRef,
            transformation: 'structural_anomaly_throttle',
          })
        );
      }
      if ((cnm.contradictoryDisagreementsCount ?? 0) > 0) {
        combinedSizeMultiplier *= 0.9;
        throttleNotes.push(`cnm_disagree_${cnm.contradictoryDisagreementsCount}(0.90x)`);
      }
    }
  }

  // 11. Unified Cross-System Optimization Context (Dynamic Pruning / Adaptive Compute / Fail-Safe)
  if (input.optimizationContext) {
    attendedDomains.add('UNIFIED_OPTIMIZATION');
    const opt = input.optimizationContext;
    if (opt.protectedSafetyViolations > 0) {
      blockNewEntries = true;
      blockReason = 'Unified optimization protected safety floor violation — fail-closed.';
    } else if (opt.availability === 'FAIL_SAFE_EXHAUSTIVE') {
      supportingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'OPTFS',
          domainId: 'OPERATIONAL_VENUE',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'STALE',
          stance: 'NEUTRAL',
          sourceIdentity: 'atlas.optimization',
          summary: 'Optimizer unavailable — fail-safe EXHAUSTIVE posture active (zero risk evidence pruned)',
          metricValue: 100,
          metricUnit: 'pct_budget',
          confidence: 0.9,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'optimization_fail_safe_exhaustive',
        })
      );
    } else {
      supportingEvidence.push(
        makeEvidenceItem({
          idSuffix: 'OPT',
          domainId: 'OPERATIONAL_VENUE',
          epistemicStatus: 'OBSERVED_FACT',
          qualityState: 'VERIFIED',
          stance: 'NEUTRAL',
          sourceIdentity: 'atlas.optimization',
          summary: `Unified optimization tier=${opt.computeTier}, savings=${opt.estimatedComputeSavingsPct.toFixed(1)}%, pruned/deferred=${opt.prunedOrDeferredCount} (0 protected safety violations)`,
          metricValue: Number(opt.estimatedComputeSavingsPct.toFixed(1)),
          metricUnit: 'pct_saved',
          confidence: 0.92,
          asOfUtcIso: input.asOfUtcIso,
          snapshotRef: input.snapshotRef,
          transformation: 'unified_dynamic_pruning_telemetry',
        })
      );
    }
  }

  const finalMultiplier = Number(clamp(combinedSizeMultiplier, 0.25, 1.0).toFixed(3));
  const auditSummary = blockNewEntries
    ? `BLOCKED (${attendedDomains.size} domains): ${blockReason}`
    : throttleNotes.length > 0
    ? `Attended ${attendedDomains.size} domains · size=${finalMultiplier.toFixed(2)}x (${throttleNotes.join(', ')}) · fund=${fundamentalAlignment} · +${supportingEvidence.length}/-${contradictingEvidence.length} ev`
    : `Attended ${attendedDomains.size} domains · nominal 1.00x · fund=${fundamentalAlignment} · +${supportingEvidence.length}/-${contradictingEvidence.length} ev`;

  return {
    blockNewEntries,
    blockReason,
    combinedSizeMultiplier: finalMultiplier,
    fundamentalAlignment,
    supportingEvidence: supportingEvidence.slice(0, 12),
    contradictingEvidence: contradictingEvidence.slice(0, 12),
    attendedDomains: Array.from(attendedDomains),
    auditSummary,
  };
}
