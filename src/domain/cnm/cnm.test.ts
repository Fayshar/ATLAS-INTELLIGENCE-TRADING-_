import { describe, expect, it } from 'vitest';
import {
  CNM_CAPABILITY_SUMMARY,
  CNM_HARD_LOCKS,
  CNM_SCHEMA_VERSION,
  XMIE_TO_ATLAS_CAPABILITY_INVENTORY,
  associateMemoryOutcome,
  buildSeedMarketMemoryRecords,
  calculateEvidenceReliability,
  captureMemoryRecord,
  classifyPsiBucket,
  computeDeflatedSharpeRatio,
  computeExpectedCalibrationError,
  computeWilsonConfidenceInterval95,
  consolidateMemoryRecords,
  evaluateEadiEnhancements,
  evaluateXmieEnhancements,
  retrieveSimilarAnalogues,
  runCnmPipeline,
  type CnmAnalysisInput,
  type MarketMemoryRecord,
} from './index.ts';
import { evaluateUnifiedIntelligenceAttendance } from '../intelligenceUtilization.ts';
import { evaluateProductionReadiness } from '../productionValidation.ts';

function makeSampleCandles(count = 40, base = 50000) {
  return Array.from({ length: count }, (_, i) => {
    const close = base * (1 + Math.sin(i / 4) * 0.015 + i * 0.0005);
    const open = close * (1 + (i % 2 === 0 ? -0.002 : 0.002));
    return {
      time: new Date(Date.UTC(2026, 11, 1, 0, i * 15)).toISOString(),
      open,
      high: Math.max(open, close) * 1.004,
      low: Math.min(open, close) * 0.996,
      close,
      volume: 1000 + (i % 7) * 250,
    };
  });
}

function makeBaseInput(overrides?: Partial<CnmAnalysisInput>): CnmAnalysisInput {
  const candles = makeSampleCandles(40);
  const returns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    returns.push((candles[i].close - candles[i - 1].close) / candles[i - 1].close);
  }
  return {
    symbol: 'BTC/USD',
    venue: 'BINANCE_INST',
    timeframe: '15M',
    operatingMode: 'RESEARCH',
    asOfTimestampIso: '2026-12-10T12:00:00.000Z',
    candles,
    spreadBps: 2.5,
    orderBookBids: [{ price: 49990, size: 12 }, { price: 49980, size: 18 }],
    orderBookAsks: [{ price: 50010, size: 10 }, { price: 50020, size: 15 }],
    currentRegime: 'TRENDING_UP',
    previousRegime: 'MEAN_REVERTING',
    regimeConfidencePct: 72,
    volatilityAnnualizedPct: 28,
    mcdeDirectionalState: 'BULLISH_CONTROL',
    mcdeNetPressure: 0.32,
    mcdeAbsorptionScore: 0.22,
    crossMarketAssets: [
      { symbol: 'ETH/USD', changePct24h: 1.5, spreadBps: 3.1, availableAtIso: '2026-12-10T11:55:00.000Z' },
      { symbol: 'SOL/USD', changePct24h: 2.1, spreadBps: 4.0, availableAtIso: '2026-12-10T11:55:00.000Z' },
    ],
    featureDriftPsi: 0.06,
    oosObservationsCount: 42,
    oosWinsCount: 25,
    returnsSeries: returns,
    memoryRecords: buildSeedMarketMemoryRecords('BTC/USD', 'BINANCE_INST'),
    ...overrides,
  };
}

describe('CNM Subsystem (CNM-01..CNM-08)', () => {
  it('enforces non-negotiable governance hard locks', () => {
    expect(CNM_HARD_LOCKS.liveTradingEnabled).toBe(false);
    expect(CNM_HARD_LOCKS.riskGuardianExclusiveAuthority).toBe(true);
    expect(CNM_HARD_LOCKS.cnmCanAuthorizeCapital).toBe(false);
    expect(CNM_HARD_LOCKS.eadiCanAuthorizeCapital).toBe(false);
    expect(CNM_HARD_LOCKS.xmieCanAuthorizeCapital).toBe(false);
    expect(CNM_HARD_LOCKS.autoModifyProductionModels).toBe(false);
    expect(CNM_HARD_LOCKS.autoPromoteResearchToLive).toBe(false);
  });

  it('executes all 8 CNM modules with valid provenance, correlation guard, zero cycles, and non-auto reconstruction', () => {
    const res = runCnmPipeline(makeBaseInput());
    expect(res.availability).toBe('AVAILABLE');
    expect(res.representation?.provenance.schemaVersion).toBe(CNM_SCHEMA_VERSION);
    expect(res.representation?.dimensions).toHaveLength(8);
    expect(res.decomposition?.constituentCount).toBeGreaterThan(8);
    expect(res.relationshipMap?.edges.every((e) => e.correlationOnly === true)).toBe(true);
    expect(res.dependencyGraph?.hasCircularDependencies).toBe(false);
    expect(res.reconstruction?.autoApplied).toBe(false);
    expect(res.reconstruction?.requiresHumanApproval).toBe(true);
    expect(res.validation?.isValid).toBe(true);
    expect(res.validation?.governanceLocksIntact).toBe(true);
    expect(res.validation?.pointInTimeIntegrityValid).toBe(true);
  });

  it('prevents look-ahead bias by excluding future records in CNM-05 Temporal Intelligence', () => {
    const baseMem = buildSeedMarketMemoryRecords('BTC/USD', 'BINANCE_INST');
    const futureRecord: MarketMemoryRecord = {
      ...baseMem[0],
      memoryRecordId: 'MSM-FUTURE-LEAK',
      availableAtIso: '2026-12-25T00:00:00.000Z',
    };
    const res = runCnmPipeline(
      makeBaseInput({
        asOfTimestampIso: '2026-12-10T12:00:00.000Z',
        memoryRecords: [...baseMem, futureRecord],
      })
    );
    expect(res.temporal?.excludedFutureRecordsCount).toBe(1);
    expect(res.temporal?.history.some((h) => h.stateId === 'MSM-FUTURE-LEAK')).toBe(false);
    expect(res.validation?.pointInTimeIntegrityValid).toBe(true);
  });

  it('fails cleanly without fabricating structural results when unavailable (failure isolation)', () => {
    const res = runCnmPipeline(makeBaseInput({ simulateUnavailable: true }));
    expect(res.availability).toBe('UNAVAILABLE');
    expect(res.representation).toBeNull();
    expect(res.relationshipMap).toBeNull();
    expect(res.reconstruction).toBeNull();
    expect(res.failureReason).toBeTruthy();
  });

  it('detects flat-price liquidity deterioration structural anomaly', () => {
    const flatCandles = Array.from({ length: 20 }, (_, i) => ({
      time: new Date(Date.UTC(2026, 11, 1, 0, i * 15)).toISOString(),
      open: 50000,
      high: 50010,
      low: 49990,
      close: 50000,
      volume: 1000,
    }));
    const res = runCnmPipeline(
      makeBaseInput({
        candles: flatCandles,
        spreadBps: 45,
        orderBookBids: [],
        orderBookAsks: [],
      })
    );
    expect(res.discovery?.anomalies.some((a) => a.code === 'PRICE_STABLE_LIQUIDITY_DETERIORATING')).toBe(true);
  });
});

describe('Shared Market Structure Memory (MSM)', () => {
  it('captures, deduplicates overlapping episodes, blocks future records, and preserves adverse records on decay', () => {
    const input = makeBaseInput();
    const pipe = runCnmPipeline(input);
    const rep = pipe.representation!;

    const recA = captureMemoryRecord({ representation: rep, episodeId: 'EP-SAME-1' });
    const recB = captureMemoryRecord({ representation: rep, episodeId: 'EP-SAME-1' });
    const recFuture: MarketMemoryRecord = {
      ...captureMemoryRecord({ representation: rep, episodeId: 'EP-FUTURE' }),
      memoryRecordId: 'MSM-FUT-1',
      availableAtIso: '2026-12-30T00:00:00.000Z',
    };
    const recAdverse = associateMemoryOutcome(
      captureMemoryRecord({ representation: rep, episodeId: 'EP-ADV-1' }),
      {
        direction: 'ADVERSE',
        forwardReturnBps: -180,
        maxAdverseExcursionBps: -240,
        outcomeTimestampIso: '2026-12-01T00:00:00.000Z',
        forecastWasCorrect: false,
      }
    );

    const sim = retrieveSimilarAnalogues({
      records: [recA, recB, recFuture, recAdverse],
      queryRepresentation: rep,
      asOfTimestampIso: input.asOfTimestampIso,
      topK: 10,
    });
    expect(sim.excludedFutureRecords).toBe(1);
    expect(sim.excludedOverlappingWindows).toBe(1);
    expect(sim.independentEpisodeCount).toBe(2);

    const reliability = calculateEvidenceReliability(sim);
    expect(reliability.independentEpisodesCount).toBe(2);
    expect(reliability.adverseRecordsCount).toBe(1);

    const oldRecords = Array.from({ length: 20 }, (_, i) => ({
      ...recA,
      memoryRecordId: `MSM-OLD-${i}`,
      availableAtIso: '2025-01-01T00:00:00.000Z',
      adverseRecord: false,
    }));
    const consolidated = consolidateMemoryRecords({
      records: [recAdverse, ...oldRecords],
      asOfTimestampIso: '2026-12-20T00:00:00.000Z',
      halfLifeDays: 10,
      maxNonAdverseRecords: 10,
    });
    expect(consolidated.retained.some((r) => r.memoryRecordId === recAdverse.memoryRecordId)).toBe(true);
    expect(consolidated.adversePreservedCount).toBe(1);
    expect(consolidated.archivedNonAdverseCount).toBe(10);
  });
});

describe('EADI-01..08 & XMIE-01..10 Enhancements', () => {
  it('enforces Validation Doctrine (<30 OOS => UNVERIFIED with zero eligible size; PSI quarantine > 0.25)', () => {
    const lowOosInput = makeBaseInput({ oosObservationsCount: 12, oosWinsCount: 9 });
    const pipe = runCnmPipeline(lowOosInput);
    const sim = retrieveSimilarAnalogues({
      records: lowOosInput.memoryRecords!,
      queryRepresentation: pipe.representation!,
      asOfTimestampIso: lowOosInput.asOfTimestampIso,
    });
    const eadiLow = evaluateEadiEnhancements({
      input: lowOosInput,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      similarity: sim,
      memoryRecords: lowOosInput.memoryRecords!,
      xmieViewSummary: 'test',
    });
    expect(eadiLow.validation.status).toBe('UNVERIFIED');
    expect(eadiLow.validation.eligibleDeploymentSizeScalar).toBe(0);
    expect(eadiLow.explanation.attributionIsNotCausation).toBe(true);
    expect(eadiLow.counterfactuals.every((c) => c.isSimulatedCounterfactual === true)).toBe(true);
    expect(eadiLow.adaptiveProposal.autoPromoted).toBe(false);

    const driftInput = makeBaseInput({ featureDriftPsi: 0.34, oosObservationsCount: 60, oosWinsCount: 38 });
    const eadiDrift = evaluateEadiEnhancements({
      input: driftInput,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      similarity: sim,
      memoryRecords: driftInput.memoryRecords!,
      xmieViewSummary: 'test',
    });
    expect(eadiDrift.validation.psiBucket).toBe('QUARANTINE');
    expect(eadiDrift.validation.status).toBe('QUARANTINED');
    expect(eadiDrift.validation.eligibleDeploymentSizeScalar).toBe(0);
    expect(eadiDrift.adaptiveProposal.recommendedAction).toBe('QUARANTINE_MODEL');
  });

  it('computes accurate Wilson 95% CI, ECE, PSI buckets, and DSR', () => {
    const ci = computeWilsonConfidenceInterval95(20, 40);
    expect(ci.lower).toBeLessThan(0.5);
    expect(ci.upper).toBeGreaterThan(0.5);
    expect(classifyPsiBucket(0.05)).toBe('NOMINAL');
    expect(classifyPsiBucket(0.18)).toBe('WATCH');
    expect(classifyPsiBucket(0.31)).toBe('QUARANTINE');

    const perfectEce = computeExpectedCalibrationError([
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.9, outcome: 1 },
      { predictedProb: 0.1, outcome: 0 },
    ]);
    expect(perfectEce).toBeLessThanOrEqual(0.12);
    expect(computeDeflatedSharpeRatio([0.01, 0.02], 5)).toBeNull();
  });

  it('enforces XMIE liquidity & participant disclaimers and maps all 110 XM functions without duplicate engine', () => {
    const input = makeBaseInput();
    const pipe = runCnmPipeline(input);
    const sim = retrieveSimilarAnalogues({
      records: input.memoryRecords!,
      queryRepresentation: pipe.representation!,
      asOfTimestampIso: input.asOfTimestampIso,
    });
    const xmie = evaluateXmieEnhancements({
      input,
      representation: pipe.representation!,
      temporal: pipe.temporal!,
      discovery: pipe.discovery!,
      similarity: sim,
      memoryRecords: input.memoryRecords!,
    });
    expect(xmie.liquidityTopology.hiddenLiquidityStatus).toBe('NOT_OBSERVED_INFERRED_ONLY');
    expect(xmie.participantBehaviour.epistemicKind).toBe('HYPOTHESIS');
    expect(CNM_CAPABILITY_SUMMARY.separateXmEngineCreated).toBe(false);
    expect(CNM_CAPABILITY_SUMMARY.totalXmFunctionsMapped).toBe(110);
    expect(XMIE_TO_ATLAS_CAPABILITY_INVENTORY.length).toBeGreaterThanOrEqual(8);
  });

  it('conservatively modulates existing Unified Intelligence Attendance & Production Validation', () => {
    const attended = evaluateUnifiedIntelligenceAttendance({
      symbol: 'BTC/USD',
      assetClass: 'Crypto',
      side: 'BUY',
      asOfUtcIso: '2026-12-10T12:00:00.000Z',
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 75,
      cnmStructural: {
        availability: 'AVAILABLE',
        liquidityStress: 'CRITICAL',
        eadiValidationStatus: 'QUARANTINED',
        featureDriftPsi: 0.31,
        anomalyCount: 2,
        topAnomalyCode: 'PRICE_STABLE_LIQUIDITY_DETERIORATING',
      },
    });
    expect(attended.attendedDomains).toContain('CNM_STRUCTURAL');
    expect(attended.combinedSizeMultiplier).toBeLessThanOrEqual(0.5);
    expect(attended.combinedSizeMultiplier).toBeGreaterThanOrEqual(0.25);

    const readiness = evaluateProductionReadiness({
      firebaseConfigured: true,
      geminiConfigured: false,
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 1000,
      var99LimitUsd: 10000,
      grossLeverage: 1.2,
      maxGrossLeverage: 5,
      connectedFeedsCount: 4,
      totalFeedsCount: 4,
      dataQualityScore: 98,
      maxFeaturePsiDrift: 0.05,
      weightsSum: 1,
      connectedBrokersCount: 2,
      totalBrokersCount: 2,
      uncertainSymbolsCount: 0,
      openDriftCount: 0,
      unlockedLiveAdaptersCount: 0,
      slo: {
        uptimeSec: 1200,
        gatewayP99Ms: 12,
        kafkaLagMs: 4,
        riskGateMs: 2,
        orderFillRatePct: 99,
        wsClientsCount: 1,
        http5xxCount: 0,
        rateLimitTokens: 90,
        rateLimitCapacity: 100,
        throttledRequests: 0,
      },
      chaosDrills: [],
      cnmValidation: {
        availability: 'AVAILABLE',
        independentOosCount: 18,
        ece: 0.04,
        psi: 0.07,
        dsr: 0.96,
        governanceLocksIntact: true,
      },
    });
    const cnmCheck = readiness.checks.find((c) => c.id === 'CNM_EADI_VALIDATION_DOCTRINE');
    expect(cnmCheck?.status).toBe('WARN');
  });
});

import {
  OPTIMIZATION_HARD_LOCKS,
  PROTECTED_SAFETY_TARGETS,
  buildUnifiedOptimizationPlan,
} from './index.ts';

describe('Unified Cross-System Optimization Architecture (ATLAS-OPT v1.0)', () => {
  it('NEVER prunes protected safety targets even under extreme latency pressure & MINIMAL tier', () => {
    const input = makeBaseInput({
      featureDriftPsi: 0.03,
      currentRegime: 'MEAN_REVERTING',
      previousRegime: 'MEAN_REVERTING',
      macroEventActive: false,
    });
    const pipe = runCnmPipeline(input);
    const plan = buildUnifiedOptimizationPlan({
      asOfTimestampIso: input.asOfTimestampIso,
      symbol: input.symbol,
      timeframe: input.timeframe,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      dependencyGraph: pipe.dependencyGraph!,
      discovery: pipe.discovery!,
      memoryRecords: input.memoryRecords,
      featureDriftPsi: 0.03,
      liquidityStress: 'LOW',
      macroEventActive: false,
      regimeChanged: false,
      latencyPressure: 1.0,
      requestedTier: 'MINIMAL',
    });

    expect(OPTIMIZATION_HARD_LOCKS.liveTradingEnabled).toBe(false);
    expect(plan.summary.protectedSafetyViolations).toBe(0);
    for (const id of PROTECTED_SAFETY_TARGETS) {
      const dec = plan.decisions.find((d) => d.targetId === id);
      expect(dec?.safetyProtected).toBe(true);
      expect(dec?.pruningAction).toBe('RETAIN_FULL');
      expect(dec?.executionGate).toBe('RUN_IMMEDIATELY');
    }
    expect(plan.summary.estimatedComputeSavingsPct).toBeGreaterThan(0);
    expect(plan.decisions.filter((d) => !d.safetyProtected).every((d) => d.reEntryTrigger.length > 0)).toBe(true);
  });

  it('auto-escalates to EXHAUSTIVE on CRITICAL liquidity stress or PSI quarantine even if MINIMAL requested', () => {
    const input = makeBaseInput();
    const pipe = runCnmPipeline(input);
    const stressPlan = buildUnifiedOptimizationPlan({
      asOfTimestampIso: input.asOfTimestampIso,
      symbol: input.symbol,
      timeframe: input.timeframe,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      dependencyGraph: pipe.dependencyGraph!,
      discovery: pipe.discovery!,
      liquidityStress: 'CRITICAL',
      requestedTier: 'MINIMAL',
    });
    expect(stressPlan.budget.tier).toBe('EXHAUSTIVE');
    expect(stressPlan.budget.autoEscalatedReason).toContain('CRITICAL');
    expect(stressPlan.budget.runCounterfactuals).toBe(true);

    const psiPlan = buildUnifiedOptimizationPlan({
      asOfTimestampIso: input.asOfTimestampIso,
      symbol: input.symbol,
      timeframe: input.timeframe,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      dependencyGraph: pipe.dependencyGraph!,
      discovery: pipe.discovery!,
      featureDriftPsi: 0.32,
      requestedTier: 'STANDARD',
    });
    expect(psiPlan.budget.tier).toBe('EXHAUSTIVE');
    expect(psiPlan.budget.autoEscalatedReason).toContain('PSI');
  });

  it('fails safe to EXHAUSTIVE / RETAIN_FULL when optimizer fails and blocks attendance if safety violated', () => {
    const input = makeBaseInput();
    const pipe = runCnmPipeline(input);
    const fsPlan = buildUnifiedOptimizationPlan({
      asOfTimestampIso: input.asOfTimestampIso,
      symbol: input.symbol,
      timeframe: input.timeframe,
      representation: pipe.representation!,
      relationshipMap: pipe.relationshipMap!,
      dependencyGraph: pipe.dependencyGraph!,
      discovery: pipe.discovery!,
      memoryRecords: input.memoryRecords,
      simulateOptimizerFailure: true,
    });
    expect(fsPlan.availability).toBe('FAIL_SAFE_EXHAUSTIVE');
    expect(fsPlan.budget.tier).toBe('EXHAUSTIVE');
    expect(fsPlan.summary.prunedComputeCount).toBe(0);

    const blocked = evaluateUnifiedIntelligenceAttendance({
      symbol: 'BTC/USD',
      assetClass: 'Crypto',
      side: 'BUY',
      asOfUtcIso: '2026-12-10T12:00:00.000Z',
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 75,
      optimizationContext: {
        availability: 'ACTIVE',
        computeTier: 'STANDARD',
        estimatedComputeSavingsPct: 24,
        prunedOrDeferredCount: 3,
        protectedSafetyViolations: 1,
      },
    });
    expect(blocked.blockNewEntries).toBe(true);
    expect(blocked.attendedDomains).toContain('UNIFIED_OPTIMIZATION');
  });
});
