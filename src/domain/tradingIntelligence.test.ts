import { describe, expect, it } from 'vitest';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import { createSeededPaperState, markPositionsAndComputeRisk, DEFAULT_PAPER_RISK_LIMITS, INITIAL_PAPER_CAPITAL_USD } from './paperTradingEngine.ts';
import {
  ALL_TRADING_ASSET_CLASSES,
  DEFAULT_ASSET_CLASS_CAPS_USD,
  DEFAULT_INSTRUMENT_REGISTRY,
  buildInstrumentStrategyPortfolios,
  computeStatisticalValidationTS,
  evaluateAssetClassIntelligence,
  evaluateContinuousResearchLedger,
  evaluateCrossMarketIntelligence,
  evaluateGlobalOrchestrator,
  evaluatePortfolioRiskAndCorrelation,
  registerCustomInstrument,
  type ShadowPromotionProposal,
} from './tradingIntelligence.ts';

describe('7-Pillar ATLAS Trading Intelligence Domain Core', () => {
  it('Pillar I: fails closed without real returns and computes DSR >= 0.95, CSCV PBO, Log-Loss, and ECE on supplied series', () => {
    const failReport = computeStatisticalValidationTS({
      strategyId: 'STRAT-XAU-REALYIELD',
      instrumentSymbol: 'XAUUSD',
      numTrials: 6,
      nowIso: '2026-11-20T00:00:00.000Z',
    });
    expect(failReport.passedStatisticalGate).toBe(false);
    expect(failReport.verdict).toBe('FAIL_INSUFFICIENT_SAMPLE');

    const returnsSeries = Array.from({ length: 80 }, (_, idx) =>
      idx % 4 === 3 ? -0.0022 : 0.0046 + (idx % 5) * 0.0004
    );
    // Calibrated series: at p=0.25 roughly 25% win (5/20), at p=0.75 roughly 75% win (45/60) -> ECE <= 0.01
    const predictedProbs = Array.from({ length: 80 }, (_, idx) => (idx % 4 === 3 ? 0.25 : 0.75));
    const observedOutcomes = Array.from({ length: 80 }, (_, idx) => {
      if (idx % 4 === 3) {
        const lowIdx = Math.floor(idx / 4);
        return lowIdx % 4 === 0 ? 1 : 0; // 25% empirical win rate matching p=0.25
      }
      const hiIdx = idx - Math.floor(idx / 4) - 1;
      return hiIdx % 4 === 0 ? 0 : 1; // 75% empirical win rate matching p=0.75
    });

    const report = computeStatisticalValidationTS({
      strategyId: 'STRAT-XAU-REALYIELD',
      instrumentSymbol: 'XAUUSD',
      numTrials: 4,
      returnsSeries,
      predictedProbs,
      observedOutcomes,
      nowIso: '2026-11-20T00:00:00.000Z',
    });

    expect(report.sampleSize).toBe(80);
    expect(report.calibrationBins).toHaveLength(5);
    expect(report.brierScore).toBeGreaterThanOrEqual(0);
    expect(report.brierScore).toBeLessThanOrEqual(1);
    expect(report.ece).toBeLessThanOrEqual(0.05);
    expect(report.logLoss).toBeGreaterThanOrEqual(0);
    expect(report.cscvPbo).toBeGreaterThanOrEqual(0);
    expect(report.cscvPbo).toBeLessThanOrEqual(1);
    expect(Number.isFinite(report.tStatistic)).toBe(true);
    expect(report.pValue).toBeGreaterThanOrEqual(0);
    expect(report.pValue).toBeLessThanOrEqual(1);
    expect(report.deflatedSharpe).toBeGreaterThanOrEqual(0.95);
    expect(report.passedStatisticalGate).toBe(true);

    const miscalibrated = computeStatisticalValidationTS({
      strategyId: 'STRAT-XAU-MISCALIBRATED',
      instrumentSymbol: 'XAUUSD',
      numTrials: 4,
      returnsSeries,
      predictedProbs: Array.from({ length: 80 }, (_, idx) => (idx % 4 === 3 ? 0.25 : 0.78)),
      observedOutcomes: Array.from({ length: 80 }, (_, idx) => (idx % 4 === 3 ? 0 : 1)),
      nowIso: '2026-11-20T00:00:00.000Z',
    });
    expect(miscalibrated.ece).toBeGreaterThan(0.05);
    expect(miscalibrated.passedStatisticalGate).toBe(false);
  });

  it('Pillar II: evaluates all 7 asset-class analytical engines with explicit non-applicable guards', () => {
    expect(ALL_TRADING_ASSET_CLASSES).toHaveLength(7);

    const coveredClasses = new Set<string>();
    for (const inst of DEFAULT_INSTRUMENT_REGISTRY) {
      const snap = evaluateAssetClassIntelligence(inst, INITIAL_ASSETS, null, '2026-11-20T00:00:00.000Z');
      coveredClasses.add(snap.assetClass);
      expect(snap.factors.length).toBeGreaterThanOrEqual(3);
      expect(snap.notApplicableMetrics.length).toBeGreaterThanOrEqual(2);
      expect(snap.convictionScorePct).toBeGreaterThanOrEqual(30);
      expect(snap.convictionScorePct).toBeLessThanOrEqual(100);
    }

    for (const cls of ALL_TRADING_ASSET_CLASSES) {
      expect(coveredClasses.has(cls)).toBe(true);
    }
  });

  it('Pillar III: covers all 6 flagship portfolios plus extensible instrument registry', () => {
    const flagships = DEFAULT_INSTRUMENT_REGISTRY.filter((i) => i.isFlagship).map((i) => i.symbol);
    expect(flagships).toEqual(['XAUUSD', 'EURUSD', 'GBPUSD', 'NASDAQ100', 'BTCUSD', 'USOIL']);

    const regRes = registerCustomInstrument(DEFAULT_INSTRUMENT_REGISTRY, {
      symbol: 'XAGUSD',
      displayName: 'Spot Silver / US Dollar',
      assetClass: 'PRECIOUS_METALS',
    });
    expect(regRes.ok).toBe(true);
    if (!regRes.ok) return;

    const dupRes = registerCustomInstrument(regRes.registry, {
      symbol: 'XAGUSD',
      displayName: 'Duplicate Silver',
      assetClass: 'PRECIOUS_METALS',
    });
    expect(dupRes.ok).toBe(false);

    const portfolios = buildInstrumentStrategyPortfolios({
      registry: regRes.registry,
      assets: INITIAL_ASSETS,
    });
    const customPort = portfolios.find((p) => p.instrumentSymbol === 'XAGUSD');
    expect(customPort).toBeDefined();
    expect(customPort?.lifecycleStage).toBe('SHADOW');
  });

  it('Pillar IV & V: computes regime-conditioned correlations, detects breakdowns, and emits BUY/SELL/WAIT/NO-TRADE verdicts', () => {
    const cmRiskOff = evaluateCrossMarketIntelligence({
      assets: INITIAL_ASSETS,
      regimeFilter: 'RISK_OFF',
    });
    expect(cmRiskOff.relationships.length).toBeGreaterThanOrEqual(5);
    expect(cmRiskOff.breakdownCount).toBeGreaterThanOrEqual(1);

    const intelList = DEFAULT_INSTRUMENT_REGISTRY.map((inst) =>
      evaluateAssetClassIntelligence(inst, INITIAL_ASSETS, null)
    );
    const portfolios = buildInstrumentStrategyPortfolios({
      registry: DEFAULT_INSTRUMENT_REGISTRY,
      assets: INITIAL_ASSETS,
    });
    const decisions = evaluateGlobalOrchestrator({
      registry: DEFAULT_INSTRUMENT_REGISTRY,
      assets: INITIAL_ASSETS,
      assetClassIntel: intelList,
      portfolios,
      crossMarket: cmRiskOff,
    });

    expect(decisions).toHaveLength(DEFAULT_INSTRUMENT_REGISTRY.length);
    for (const dec of decisions) {
      expect(['BUY', 'SELL', 'WAIT', 'NO-TRADE']).toContain(dec.verdict);
      expect(dec.competingStrategies.length).toBeGreaterThanOrEqual(3);
    }
    // Shadow flagship strategies (GBPUSD, USOIL) cannot emit BUY/SELL before guardian paper approval
    const gbp = decisions.find((d) => d.instrumentSymbol === 'GBPUSD');
    expect(['WAIT', 'NO-TRADE']).toContain(gbp?.verdict);
  });

  it('Pillar VI & VII: enforces asset-class capital budgets, correlated exposure clusters, and shadow-only governance', () => {
    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    const risk = evaluatePortfolioRiskAndCorrelation({
      positions,
      assetClassCaps: {
        ...DEFAULT_ASSET_CLASS_CAPS_USD,
        CRYPTOCURRENCY: 100_000, // deliberately tight cap to verify breach detection
      },
      equityUsd: snapshot.equityUsd,
    });

    expect(risk.assetClassAllocations).toHaveLength(7);
    expect(risk.anyAllocationBreach).toBe(true);
    expect(risk.correlatedClusters.length).toBeGreaterThanOrEqual(3);

    const proposals: ShadowPromotionProposal[] = [
      {
        proposalId: 'PROP-1',
        strategyId: 'STRAT-GBP-RANGE',
        strategyName: 'GBPUSD London Open Breakout',
        instrumentSymbol: 'GBPUSD',
        assetClass: 'FOREX',
        proposalType: 'NEW_DISCOVERY',
        rationale: 'Test',
        validationReportId: null,
        status: 'PENDING_GUARDIAN_REVIEW',
        proposedBy: 'P7_CONTINUOUS_RESEARCH',
        createdAtIso: '2026-11-20T00:00:00.000Z',
      },
    ];
    const ledger = evaluateContinuousResearchLedger({ proposals });
    expect(ledger.governanceMode).toBe('SHADOW_MANUAL_GUARDIAN_ONLY');
    expect(ledger.pendingProposalsCount).toBe(1);
    expect(ledger.approvedPaperCount).toBe(0);
  });
});
