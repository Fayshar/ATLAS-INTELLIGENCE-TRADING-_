import { describe, expect, it } from 'vitest';
import {
  ALL_CROSS_ASSET_CLASSES,
  DEFAULT_CENTRAL_BANK_SNAPSHOTS,
  GLOBAL_INTELLIGENCE_HARD_LOCKS,
  PIPELINE_STAGES_11,
  SIX_LAYER_CLEAN_ARCHITECTURE,
  canGeopoliticalItemInfluenceResearchPrior,
  canGeopoliticalItemTriggerExecution,
  computeCentralBankDivergenceMatrix,
  createGeopoliticalRiskRecord,
  createGlobalMacroEvent,
  createInitialGlobalIntelligenceState,
  evaluateCrossAssetIntelligence,
  evaluateExnessBrokerIntelligence,
  runControlledIntelligencePipeline,
} from './globalIntelligenceEngine.ts';

describe('globalIntelligenceEngine (pure domain)', () => {
  it('covers all 10 required central banks including Bank of Uganda with verified official provenance', () => {
    const codes = DEFAULT_CENTRAL_BANK_SNAPSHOTS.map((b) => b.code);
    for (const required of ['FED', 'ECB', 'BOE', 'BOJ', 'PBOC', 'RBI', 'SNB', 'BOC', 'RBA', 'BOU']) {
      expect(codes).toContain(required);
    }
    const bou = DEFAULT_CENTRAL_BANK_SNAPSHOTS.find((b) => b.code === 'BOU');
    expect(bou?.name).toBe('Bank of Uganda');
    expect(bou?.currency).toBe('UGX');
    expect(bou?.verificationStatus).toBe('OFFICIAL_ANNOUNCEMENT');
    expect(bou?.epistemicClass).toBe('VERIFIED_OFFICIAL');
  });

  it('computes deterministic central-bank divergence findings strictly as research-only', () => {
    const matrix = computeCentralBankDivergenceMatrix();
    expect(matrix.length).toBeGreaterThanOrEqual(9);
    const usdUgx = matrix.find((m) => m.fxPair === 'USD/UGX');
    expect(usdUgx).toBeDefined();
    expect(usdUgx?.policyRateDiffBps).toBe(Math.round((4.5 - 9.75) * 100));
    for (const row of matrix) {
      expect(row.executionAuthority).toBe('NONE_RESEARCH_ONLY');
      expect(row.epistemicClass).toBe('DETERMINISTIC_CALCULATION');
      expect(row.currencySensitivityScore).toBeGreaterThanOrEqual(-1);
      expect(row.currencySensitivityScore).toBeLessThanOrEqual(1);
    }
  });

  it('models dynamic regime-dependent cross-asset relationships and detects correlation breakdowns', () => {
    const report = evaluateCrossAssetIntelligence({
      eurUsdChangePct: -1.4,
      usdJpyChangePct: 1.8,
      goldChangePct: 2.1,
      oilChangePct: 4.2,
      equitiesChangePct: 1.1,
      realYieldBpsDelta: 12,
      avgSpreadBps: 5.5,
      avgVolPct: 28,
    });
    expect(report.supportedAssetClasses).toEqual(ALL_CROSS_ASSET_CLASSES);
    expect(report.correlationBreakdownsCount).toBeGreaterThanOrEqual(1);
    expect(report.executionAuthority).toBe('NONE_RESEARCH_ONLY');
    for (const rel of report.relationships) {
      expect(rel.correlationAssumption).toBe('DYNAMIC_REGIME_DEPENDENT');
    }
  });

  it('blocks unverified geopolitical headlines and AI interpretations from execution and research priors', () => {
    const unverified = createGeopoliticalRiskRecord({
      domain: 'OIL_GAS_SUPPLY',
      title: 'Unverified Oil Supply Rumor',
      region: 'Global',
      verificationTier: 'UNVERIFIED_REPORT',
      sourceName: 'Anonymous Feed',
      publicationTimeIso: '2026-12-18T12:00:00.000Z',
      severity: 'HIGH',
      transmissionChannels: ['Volatility'],
      affectedCommodities: ['WTI Crude'],
      affectedInstruments: ['CRUDE-WTI'],
    });
    const aiDraft = createGeopoliticalRiskRecord({
      domain: 'SANCTIONS',
      title: 'AI Interpretation Draft',
      region: 'Global',
      verificationTier: 'AI_INTERPRETATION',
      sourceName: 'GPT Shadow Partner',
      publicationTimeIso: '2026-12-18T12:05:00.000Z',
      severity: 'MEDIUM',
      transmissionChannels: ['FX'],
      affectedCommodities: [],
      affectedInstruments: ['EUR/USD'],
    });
    const confirmed = createGeopoliticalRiskRecord({
      domain: 'SANCTIONS',
      title: 'Official Treasury Notice',
      region: 'Global',
      verificationTier: 'OFFICIAL_STATEMENT',
      sourceName: 'Official Registry',
      publicationTimeIso: '2026-12-18T12:10:00.000Z',
      severity: 'HIGH',
      transmissionChannels: ['Trade'],
      affectedCommodities: ['Energy'],
      affectedInstruments: ['CRUDE-WTI'],
    });

    expect(unverified.canTriggerAutonomousExecution).toBe(false);
    expect(unverified.canInfluenceResearchPrior).toBe(false);
    expect(canGeopoliticalItemTriggerExecution(unverified)).toBe(false);
    expect(canGeopoliticalItemInfluenceResearchPrior('UNVERIFIED_REPORT')).toBe(false);
    expect(canGeopoliticalItemInfluenceResearchPrior('AI_INTERPRETATION')).toBe(false);
    expect(aiDraft.epistemicClass).toBe('AI_INTERPRETATION');
    expect(confirmed.canInfluenceResearchPrior).toBe(true);
    expect(confirmed.canTriggerAutonomousExecution).toBe(false);
  });

  it('evaluates Exness as priority #1 in read-only shadow mode and detects spread drift', () => {
    const report = evaluateExnessBrokerIntelligence({
      observations: [
        {
          brokerId: 'EXNESS',
          symbol: 'EUR/USD',
          advertisedSpreadPips: 0.2,
          observedAvgSpreadPips: 0.9,
          observedP95SpreadPips: 1.4,
          commissionPerLotUsd: 7,
          swapLongPoints: -5.4,
          swapShortPoints: 1.8,
          marginRequirementPct: 0.5,
          medianLatencyMs: 62,
          requoteRatePct: 0.4,
          rejectionRatePct: 0.2,
          partialFillRatePct: 1.1,
          platformUptimePct: 99.9,
          apiChangeDetected: false,
          observedAtIso: '2026-12-18T15:00:00.000Z',
        },
      ],
    });
    expect(report.brokerId).toBe('EXNESS');
    expect(report.integrationPriority).toBe(1);
    expect(report.executionMode).toBe('READ_ONLY_SHADOW_ONLY');
    expect(report.neverAssumeAdvertisedEqualsActual).toBe(true);
    expect(report.legalEntityMonitor.liveCredentialsAllowed).toBe(false);
    expect(report.conditionsSummary.spreadAnomalyDetected).toBe(true);
    expect(report.conditionsSummary.status).toBe('SPREAD_DRIFT_WARNING');
    expect(report.neutralPeerSlots.length).toBeGreaterThanOrEqual(4);
  });

  it('runs all 11 controlled pipeline stages, suppresses duplicates, and blocks GPT/live execution attempts', () => {
    expect(PIPELINE_STAGES_11.length).toBe(11);
    const input = {
      sourceId: 'SRC-GPT-SHADOW',
      sourceName: 'GPT Research Draft',
      title: 'Shadow Carry Hypothesis',
      summary: 'Attempting unauthorized live execution must fail closed.',
      eventTimeIso: '2026-12-18T10:00:00.000Z',
      originKind: 'AI_HYPOTHESIS' as const,
      domain: 'MACRO' as const,
      affectedInstruments: ['EUR/USD'],
      requestedAction: 'EXECUTE_ORDER' as const,
    };

    const first = runControlledIntelligencePipeline(input);
    expect(first.stages.length).toBe(11);
    expect(first.canExecuteOrder).toBe(false);
    expect(first.riskGuardianBypassBlocked).toBe(true);
    expect(first.liveTradingEnabled).toBe(false);
    expect(first.criticReview.gptSelfApprovalBlocked).toBe(true);
    expect(first.proposalStatus).toBe('BLOCKED_EXECUTION_ATTEMPT');
    expect(first.stages[10].status).toBe('BLOCKED_BY_GOVERNANCE');

    const dedup = runControlledIntelligencePipeline(input, new Set([first.dedupKey]));
    expect(dedup.duplicateSuppressed).toBe(true);
    expect(dedup.proposalStatus).toBe('DEDUPLICATED');
  });

  it('encodes the 6-layer clean architecture diagram and hard-lock invariants', () => {
    expect(SIX_LAYER_CLEAN_ARCHITECTURE.length).toBe(6);
    expect(SIX_LAYER_CLEAN_ARCHITECTURE.map((l) => l.layerKey)).toEqual([
      'EXTERNAL_INFORMATION',
      'INFRASTRUCTURE_ADAPTERS',
      'APPLICATION_LAYER',
      'PURE_DOMAIN_CORE',
      'PERSISTENCE_ADAPTERS',
      'INTELLIGENCE',
    ]);
    const pureCore = SIX_LAYER_CLEAN_ARCHITECTURE.find((l) => l.layerKey === 'PURE_DOMAIN_CORE');
    expect(pureCore?.nodes.map((n) => n.label)).toEqual([
      'Insolvency Domain',
      'Corporate Domain',
      'Financial Domain',
      'Restructuring Domain',
      'Recovery Domain',
    ]);
    expect(GLOBAL_INTELLIGENCE_HARD_LOCKS.liveTradingEnabled).toBe(false);
    expect(GLOBAL_INTELLIGENCE_HARD_LOCKS.zeroGptOriginatedExecution).toBe(true);
    expect(GLOBAL_INTELLIGENCE_HARD_LOCKS.zeroRiskGuardianBypass).toBe(true);

    const seed = createInitialGlobalIntelligenceState();
    expect(seed.centralBanks.length).toBe(10);
    expect(seed.macroEvents.some((e) => e.centralBankCode === 'BOU')).toBe(true);

    const ev = createGlobalMacroEvent({
      centralBankCode: 'FED',
      category: 'INFLATION_CORE',
      title: 'US Core CPI',
      sourceId: 'SRC-BLS',
      sourceName: 'BLS',
      publicationTimeIso: '2026-12-18T13:30:00.000Z',
      eventTimeIso: '2026-12-18T13:30:00.000Z',
      region: 'United States',
      currency: 'USD',
      importance: 'HIGH',
      verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
      actualValue: 3.1,
      forecastValue: 3.0,
      previousValue: 3.1,
      unit: '% YoY',
      historicalBaseline: '2.9%-3.4%',
      affectedInstruments: ['EUR/USD', 'XAU/USD'],
    });
    expect(ev.originalPayloadPreserved).toBe(true);
    expect(ev.canTriggerAutonomousExecution).toBe(false);
  });
});
