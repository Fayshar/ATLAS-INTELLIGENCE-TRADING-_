import { describe, it, expect } from 'vitest';
import { INITIAL_ASSETS, INITIAL_STRATEGIES } from '../data/mockMarketData';
import {
  INITIAL_FEATURE_DRIFT,
  buildVolatilitySurface,
  computeAssetAlphaSignal,
} from './quantAnalytics';
import { INITIAL_VENUE_FEEDS } from './marketInfrastructure';
import { createInitialBrokerAdapters } from './brokerIntegration';
import {
  INTELLIGENCE_TAXONOMY,
  buildTradeIntelligenceDossier,
  evaluateStrategyDependencies,
} from './totalMarketIntelligence';

const btc = INITIAL_ASSETS[0]; // BTC/USD
const nvda = INITIAL_ASSETS.find((a) => a.symbol === 'NVDA')!;
const kalshi = INITIAL_ASSETS.find((a) => a.symbol === 'PRED-FED-RATE')!;

function makeMockSignal(symbol: string, price: number, expectedEdgeBps = 9.5, rsi14 = 54) {
  return {
    symbol,
    category: symbol === 'NVDA' ? ('Equities' as const) : symbol.includes('PRED') ? ('Prediction' as const) : ('Crypto' as const),
    price,
    decimals: 2,
    zScore: -1.1,
    rsi14,
    realizedVolPct: 42.5,
    ouHalfLifeBars: 14,
    hurstExponent: 0.41,
    regime: 'MEAN_REVERTING' as const,
    regimeConfidencePct: 84,
    expectedEdgeBps,
    directionalBias: expectedEdgeBps >= 0 ? ('LONG' as const) : ('SHORT' as const),
  };
}

const cleanMicro = {
  orderFlowImbalancePct: 18.4,
  vpinToxicity: 0.24,
  toxicityRegime: 'LOW' as const,
  bidWallPrice: 88500,
  bidWallSize: 12.5,
  askWallPrice: 88800,
  askWallSize: 9.2,
  bidDepthTotal: 84,
  askDepthTotal: 61,
  spreadBps: 0.4,
  aggressiveBuySharePct: 58,
  detectedPatterns: [],
};

const sampleCorrs = {
  symbols: ['BTC/USD', 'ETH/USD', 'NVDA'],
  matrix: [
    [1, 0.84, 0.42],
    [0.84, 1, 0.39],
    [0.42, 0.39, 1],
  ],
  sampleSize: 45,
};

describe('ATLAS Total Market Intelligence Doctrine v1.0', () => {
  it('defines all 12 canonical intelligence domains with documented SLAs and failure behaviours', () => {
    expect(INTELLIGENCE_TAXONOMY).toHaveLength(12);
    for (const dom of INTELLIGENCE_TAXONOMY) {
      expect(dom.freshnessSlaSec).toBeGreaterThan(0);
      expect(dom.failureBehaviour.length).toBeGreaterThan(10);
    }
  });

  it('adapts fundamentals and derivatives applicability per asset class without silent omissions', () => {
    const btcDossier = buildTradeIntelligenceDossier({
      asset: btc,
      timeframe: '15M',
      horizon: 'INTRADAY',
      signal: makeMockSignal('BTC/USD', btc.price),
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(42.5, -1.1, 'Crypto'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[0],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    });

    const finValBtc = btcDossier.evidenceMatrix.find((e) => e.domainId === 'FINANCIAL_VALUATION');
    expect(finValBtc?.qualityState).toBe('NOT_APPLICABLE');
    expect(btcDossier.fundamentals.notApplicableMetrics.length).toBeGreaterThan(0);

    const nvdaDossier = buildTradeIntelligenceDossier({
      asset: nvda,
      timeframe: '15M',
      horizon: 'SWING',
      signal: makeMockSignal('NVDA', nvda.price),
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(34.0, -1.1, 'Equities'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[3],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[3],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    });

    const finValNvda = nvdaDossier.evidenceMatrix.find((e) => e.domainId === 'FINANCIAL_VALUATION');
    expect(finValNvda?.qualityState).toBe('CURATED_BASELINE');
    expect(finValNvda?.epistemicStatus).toBe('CURATED_BASELINE');
    expect(finValNvda?.ageSec).toBeNull();
    expect(nvdaDossier.macroGeopolitical.every((m) => m.score === 0 && m.impactOnAsset === 'NEUTRAL')).toBe(true);

    const nvdaLiveDossier = buildTradeIntelligenceDossier({
      asset: nvda,
      timeframe: '15M',
      horizon: 'SWING',
      signal: makeMockSignal('NVDA', nvda.price),
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(34.0, -1.1, 'Equities'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[3],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[3],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
      liveFundamentalObservations: {
        FINANCIAL_VALUATION: {
          summary: 'SEC EDGAR 10-Q live ingested EV/EBITDA 36.8x',
          sourceIdentity: 'SEC EDGAR API',
          publicationTimeIso: '2026-11-14T08:45:00.000Z',
        },
      },
    });
    const finValNvdaLive = nvdaLiveDossier.evidenceMatrix.find(
      (e) => e.domainId === 'FINANCIAL_VALUATION'
    );
    expect(finValNvdaLive?.qualityState).toBe('VERIFIED');
    expect(finValNvdaLive?.ageSec).toBe(900);

    const kalshiDossier = buildTradeIntelligenceDossier({
      asset: kalshi,
      timeframe: '15M',
      horizon: 'POSITION',
      signal: makeMockSignal('PRED-FED-RATE', kalshi.price),
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(18.0, -1.1, 'Prediction'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[5],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[5],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    });

    expect(kalshiDossier.derivativesSnapshot.applicable).toBe(false);
    expect(
      kalshiDossier.evidenceMatrix.find((e) => e.domainId === 'DERIVATIVES_VOL')?.qualityState
    ).toBe('NOT_APPLICABLE');
  });

  it('produces identical reproducibility hashes for identical inputs and generates all 3 explanation levels', () => {
    const params = {
      asset: btc,
      timeframe: '15M',
      horizon: 'INTRADAY' as const,
      signal: makeMockSignal('BTC/USD', btc.price),
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(42.5, -1.1, 'Crypto'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[0],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    };
    const d1 = buildTradeIntelligenceDossier(params);
    const d2 = buildTradeIntelligenceDossier(params);

    expect(d1.provenance.reproducibilityHash).toBe(d2.provenance.reproducibilityHash);
    expect(d1.explanations.foundational.plainEnglishThesis.length).toBeGreaterThan(20);
    expect(d1.explanations.foundational.sections.whatAssetIs).toContain('BTC/USD');
    expect(d1.explanations.foundational.sections.whatMovesPrice.length).toBeGreaterThan(20);
    expect(d1.explanations.foundational.sections.currentConditionMeaning.length).toBeGreaterThan(20);
    expect(d1.explanations.foundational.sections.importantIndicatorsShow).toContain('RSI(14)');
    expect(d1.explanations.foundational.sections.whatCouldSucceedOrFail.succeedCase.length).toBeGreaterThan(15);
    expect(d1.explanations.foundational.sections.whatCouldSucceedOrFail.failCase.length).toBeGreaterThan(15);
    expect(d1.explanations.foundational.sections.potentialLoss).toContain('VaR');

    expect(d1.explanations.professional.executiveMemo.length).toBeGreaterThan(20);
    expect(d1.explanations.professional.sections.multiTimeframeStructure.length).toBeGreaterThan(20);
    expect(d1.explanations.professional.sections.fundamentalCatalysts.length).toBeGreaterThan(20);
    expect(d1.explanations.professional.sections.technicalConfluence).toContain('RSI(14)');
    expect(d1.explanations.professional.sections.volatilityAndLiquidity).toContain('VPIN');
    expect(d1.explanations.professional.sections.riskRewardAndSizing).toContain('Kelly');
    expect(d1.explanations.professional.sections.correlationAndPortfolioImpact).toContain('VaR');
    expect(d1.explanations.professional.sections.regimeStrategyPerformance).toContain('Hurst');

    expect(d1.explanations.quantitative.reproducibilityNote).toContain(
      d1.provenance.reproducibilityHash
    );
    expect(d1.explanations.quantitative.sections.stochasticStatisticalInference).toContain('Ornstein-Uhlenbeck');
    expect(d1.explanations.quantitative.sections.optionsSurfaceAndVrp).toContain('Variance Risk Premium');
    expect(d1.explanations.quantitative.sections.microstructureOrderFlowToxicity).toContain('VPIN');
    expect(d1.explanations.quantitative.sections.factorCrossAssetTransmission).toContain('Pearson');
    expect(d1.explanations.quantitative.sections.regimePredictiveModels).toContain('Ensemble weights');
    expect(d1.explanations.quantitative.sections.bayesianProbabilisticForecast).toContain('Bayesian');
    expect(d1.explanations.quantitative.sections.executionOptimizationImpact).toContain('Almgren-Chriss');
    expect(d1.explanations.quantitative.sections.portfolioOptimizationTailRisk).toContain('VaR');
    expect(d1.explanations.quantitative.sections.driftOverfittingOosValidation).toContain('PSI');
  });

  it('enforces ABSTAIN_NO_ACTION on inadequate edge, missing intelligence, PSI drift, or tripped Kill Switch', () => {
    const base = {
      asset: btc,
      timeframe: '15M',
      horizon: 'INTRADAY' as const,
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(42.5, -1.1, 'Crypto'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[0],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    };

    const lowEdge = buildTradeIntelligenceDossier({
      ...base,
      signal: makeMockSignal('BTC/USD', btc.price, 1.1),
    });
    expect(lowEdge.recommendation).toBe('ABSTAIN_NO_ACTION');

    const missingData = buildTradeIntelligenceDossier({
      ...base,
      signal: makeMockSignal('BTC/USD', btc.price, 10.2),
      simulateMissingEvidence: true,
    });
    expect(missingData.recommendation).toBe('ABSTAIN_NO_ACTION');
    expect(missingData.informationGaps.some((g) => g.severity === 'BLOCKING')).toBe(true);

    const highPsi = buildTradeIntelligenceDossier({
      ...base,
      signal: makeMockSignal('BTC/USD', btc.price, 10.2),
      featureDrift: [{ ...INITIAL_FEATURE_DRIFT[0], psi: 0.31 }],
    });
    expect(highPsi.recommendation).toBe('ABSTAIN_NO_ACTION');
    expect(highPsi.contradictions.some((c) => c.id === 'CTR-FEATURE-DRIFT')).toBe(true);

    const trippedKill = buildTradeIntelligenceDossier({
      ...base,
      signal: makeMockSignal('BTC/USD', btc.price, 10.2),
      killSwitchActive: true,
    });
    expect(trippedKill.recommendation).toBe('ABSTAIN_NO_ACTION');
    expect(trippedKill.riskAuthorityClear).toBe(false);
  });

  it('evaluates Strategy Dependency Registry and blocks strategies when PSI or coverage fails', () => {
    const realSig = computeAssetAlphaSignal({
      asset: btc,
      closes: [btc.price * 0.99, btc.price],
      barsPerYear: 252 * 26,
      ofiPct: 18.4,
      weights: {
        statArb: 35,
        microstructureMm: 30,
        macroTrend: 20,
        volSurfaceArb: 15,
      },
    });
    const btcDossier = buildTradeIntelligenceDossier({
      asset: btc,
      timeframe: '15M',
      horizon: 'INTRADAY',
      signal: { ...realSig, expectedEdgeBps: 9.0, rsi14: 52 },
      microstructure: cleanMicro,
      volSurface: buildVolatilitySurface(42.5, -1.1, 'Crypto'),
      correlations: sampleCorrs,
      featureDrift: INITIAL_FEATURE_DRIFT,
      feed: INITIAL_VENUE_FEEDS[0],
      dataQualityScore: 99.98,
      brokerAdapter: createInitialBrokerAdapters()[0],
      killSwitchActive: false,
      dailyLossBreached: false,
      var99Usd: 52000,
      var99LimitUsd: 75000,
      grossLeverage: 0.15,
      maxGrossLeverage: 4.0,
      nowIso: '2026-11-14T09:00:00.000Z',
    });

    const evalsOk = evaluateStrategyDependencies(
      [INITIAL_STRATEGIES[0]],
      { 'BTC/USD': btcDossier },
      0.12
    );
    expect(evalsOk[0].eligibility).toBe('ELIGIBLE');

    const evalsBlocked = evaluateStrategyDependencies(
      [INITIAL_STRATEGIES[0]],
      { 'BTC/USD': btcDossier },
      0.34
    );
    expect(evalsBlocked[0].eligibility).toBe('ABSTAIN_BLOCKED');
  });
});
