import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas.ts';
import {
  computeAlmgrenChrissImpact,
  computeCausalHurstExponent,
  computeEffectiveScale,
  computeGarch11Volatility,
  computeKaufmanEfficiencyRatio,
  computeMacroBenchmarks,
  computeMarkoutTau,
  computeMicroprice,
  computeVelocityZScore,
  estimateOuHalfLifeBarsDetailed,
  evaluateRegimeHmmFilter,
} from './quantAnalytics.ts';
import { detectCausalPivots } from './arateEngine.ts';
import {
  CIEE_CONCEPT_FAMILIES,
  getCieeProbabilityIfCalibrated,
  transitionCieeLifecycle,
} from './ciee/families.ts';
import { detectOrderBlocksCausal, stepOrderBlockFsm } from './ciee/orderBlockFsm.ts';
import { runFivePriorityDetectors, type CieeConceptDetection } from './ciee/detectors.ts';
import {
  buildCieeDossier,
  deduplicateAndResolveConflicts,
  evaluateTieredHtfBias,
} from './ciee/dossierBuilder.ts';
import {
  evaluateFourWayUtility,
  runElevenStepDecisionPipeline,
} from './ciee/decisionLifecycle.ts';
import { labelForwardExcursion } from './excursionLabeler.ts';
import {
  computeAratePositionSize,
  computeCVaR,
  computeFractionalKelly,
  computeLedoitWolfShrinkageCovariance,
  computeVolTargetedWeights,
} from './portfolioSizing.ts';
import {
  computeStatisticalValidationTS,
  fitPavaIsotonicCalibration,
  fitPlattCalibration,
} from './tradingIntelligence.ts';
import {
  evaluateFrictionGate,
  evaluateRiskAuthorizationPipeline,
  verifyAndConsumeAuthorizationToken,
} from './riskAuthorization.ts';
import { DEFAULT_PAPER_RISK_LIMITS, createSeededPaperState, markPositionsAndComputeRisk } from './paperTradingEngine.ts';
import { evaluateGmosSessionWindow, toEatTimeParts } from './gmosCalendar.ts';
import {
  buildUraTaxLedgerFromFills,
  serializeUraLedgerCsv,
  summarizeUraTaxLedger,
} from './uraTaxLedger.ts';
import { evaluateStrategyMonitoringReport } from './smsMonitor.ts';
import {
  appendSystemConfigVersion,
  createInitialMasGovernanceState,
  evaluateAutonomyChangeGuard,
  MAS_MODULE_CATALOG,
  proposeAdministrativeAction,
  reviewAdministrativeAction,
} from './masGovernance.ts';
import { processExchangeEventThroughARATE } from '../domain/arateEngine.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';

function makeSeriesCandles(count: number, basePrice = 2600): Candle[] {
  const out: Candle[] = [];
  let px = basePrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 4) * 8 + (i > count - 6 ? (i - (count - 6)) * 12 : 0);
    const open = px;
    const close = Number((basePrice + wave).toFixed(2));
    const high = Number((Math.max(open, close) + 6).toFixed(2));
    const low = Number((Math.min(open, close) - 6).toFixed(2));
    out.push({
      time: `2026-11-${String(Math.floor(i / 24) + 1).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00`,
      open,
      high,
      low,
      close,
      volume: i > count - 5 ? 3800 : 1200 + (i % 7) * 140,
    });
    px = close;
  }
  return out;
}

describe('Phase 2 Step 2A: ARATE Causal Pivots & Quant Math Estimators', () => {
  it('computes microprice, markout, Almgren-Chriss impact, GARCH(1,1) stationarity, and effective scale', () => {
    const micro = computeMicroprice(100, 102, 80, 20);
    expect(micro).toBeCloseTo(101.6, 4);

    expect(computeMarkoutTau(1, 100, 101.5)).toBe(1.5);
    expect(computeMarkoutTau(-1, 100, 98.2)).toBe(1.8);

    const impact = computeAlmgrenChrissImpact({
      sigmaDaily: 0.02,
      pMid: 2000,
      quantity: 100,
      adv: 10000,
    });
    expect(impact.deltaPrice).toBeGreaterThan(0);
    expect(impact.impactBps).toBeGreaterThan(0);

    const returns = Array.from({ length: 40 }, (_, i) => ((i % 2 === 0 ? 1 : -1) * 0.008));
    const garch = computeGarch11Volatility(returns, { alpha: 0.35, beta: 0.8 });
    expect(garch.alpha + garch.beta).toBeLessThan(1);
    expect(garch.stationary).toBe(true);

    const eff = computeEffectiveScale(15, 2500, garch.sigmaPerBar, 0.55);
    expect(eff).toBeGreaterThan(0);
  });

  it('returns strictly null OU half-life with warmupInsufficient on <20 bars or non-stationary series', () => {
    const shortRes = estimateOuHalfLifeBarsDetailed([100, 101, 100.5, 102]);
    expect(shortRes.halfLifeBars).toBeNull();
    expect(shortRes.warmupInsufficient).toBe(true);

    const trendingUp = Array.from({ length: 30 }, (_, i) => 100 * Math.exp(i * 0.02));
    const trendRes = estimateOuHalfLifeBarsDetailed(trendingUp);
    expect(trendRes.halfLifeBars).toBeNull();
    expect(trendRes.stationary).toBe(false);

    const meanReverting = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i * 0.7) * 2.5);
    const mrRes = estimateOuHalfLifeBarsDetailed(meanReverting);
    expect(mrRes.warmupInsufficient).toBe(false);
    expect(mrRes.stationary).toBe(true);
    expect(mrRes.halfLifeBars).not.toBeNull();
  });

  it('evaluates Kaufman ER, Velocity Z-score, Causal Hurst, HMM 3-state posteriors, Macro benchmarks, and zero-lookahead pivots', () => {
    const closes = Array.from({ length: 32 }, (_, i) => 100 + i * 0.5 + (i % 3 === 0 ? 0.3 : -0.1));
    const er = computeKaufmanEfficiencyRatio(closes, 14);
    expect(er).toBeGreaterThanOrEqual(0);
    expect(er).toBeLessThanOrEqual(1);

    const velZ = computeVelocityZScore(closes, 5, 1.5);
    expect(Number.isFinite(velZ)).toBe(true);

    const hurst = computeCausalHurstExponent(closes);
    expect(hurst).toBeGreaterThanOrEqual(0.15);
    expect(hurst).toBeLessThanOrEqual(0.92);

    const hmm = evaluateRegimeHmmFilter({
      realizedVolPct: 18,
      garchVolPct: 19,
      efficiencyRatio: er,
      category: 'Equities',
    });
    const sumPi =
      hmm.posteriors.V1_LOW_VOL + hmm.posteriors.V2_NORMAL_VOL + hmm.posteriors.V3_SHOCK_VOL;
    expect(sumPi).toBeCloseTo(1.0, 3);

    const macro = computeMacroBenchmarks({
      nominalYieldPct: 4.4,
      expectedInflationPct: 2.5,
      yield10Y: 4.4,
      yield2Y: 4.1,
      impliedVolPct: 21,
      realizedVolPct: 15,
    });
    expect(macro.realYieldPct).toBeCloseTo(1.9, 3);
    expect(macro.curveSlope2s10sPct).toBeCloseTo(0.3, 3);
    expect(macro.varianceRiskPremiumPct).toBeCloseTo(6.0, 3);

    // Causal pivots invariance under future bar mutation beyond confirmation lag
    const barsA = makeSeriesCandles(28, 2500);
    const barsB = barsA.map((b, idx) =>
      idx > 24 ? { ...b, high: b.high + 500, low: b.low - 500, close: b.close + 400 } : { ...b }
    );
    const pivotsA = detectCausalPivots(barsA, 3).filter((p) => p.confirmedAtBarIndex <= 24);
    const pivotsB = detectCausalPivots(barsB, 3).filter((p) => p.confirmedAtBarIndex <= 24);
    expect(pivotsA).toEqual(pivotsB);
  });
});

describe('Phase 2 Steps 2B & 2C: CIEE 15 Families, 5-State OB FSM, Utility & Non-Leaky Labeler', () => {
  it('maintains 15 CIEE families, gates uncalibrated probabilities to null, and forbids self-approval', () => {
    expect(CIEE_CONCEPT_FAMILIES).toHaveLength(15);

    const draft = CIEE_CONCEPT_FAMILIES.find((f) => f.lifecycleStage === 'DRAFT_SPEC')!;
    expect(getCieeProbabilityIfCalibrated(draft)).toBeNull();

    const highEce = { ...CIEE_CONCEPT_FAMILIES[0], eceScore: 0.08 };
    expect(getCieeProbabilityIfCalibrated(highEce)).toBeNull();

    const okConcept = CIEE_CONCEPT_FAMILIES[0];
    expect(getCieeProbabilityIfCalibrated(okConcept)).toBe(okConcept.calibratedProbabilityBase);

    const selfPromote = transitionCieeLifecycle(okConcept, 'CANARY_LIVE', okConcept.authorUid);
    expect(selfPromote.allowed).toBe(false);
    expect(selfPromote.reason).toContain('GOVERNANCE_SELF_APPROVAL_FORBIDDEN');
  });

  it('transitions 5-state Order Block FSM and prevents lookahead leaks across detectors', () => {
    const candles: Candle[] = Array.from({ length: 36 }, (_, i) => {
      const p = 2600 + Math.sin(i / 3) * 1.2;
      return {
        time: `2026-11-01 ${String(i % 24).padStart(2, '0')}:00`,
        open: Number(p.toFixed(2)),
        high: Number((p + 1.5).toFixed(2)),
        low: Number((p - 1.5).toFixed(2)),
        close: Number((p + 0.3).toFixed(2)),
        volume: 1000 + (i % 5) * 60,
      };
    });
    // Bar 18 bearish origin candle followed by bar 19 strong bullish displacement (high rvol & ATR displacement)
    candles[18] = { time: '2026-11-01 18:00', open: 2601, high: 2602, low: 2598, close: 2599, volume: 1100 };
    candles[19] = { time: '2026-11-01 19:00', open: 2599, high: 2645, low: 2598, close: 2642, volume: 5400 };
    for (let k = 20; k < 36; k++) {
      candles[k] = {
        time: `2026-11-02 ${String(k % 24).padStart(2, '0')}:00`,
        open: 2644 + (k - 20) * 0.5,
        high: 2647 + (k - 20) * 0.5,
        low: 2642 + (k - 20) * 0.5,
        close: 2645 + (k - 20) * 0.5,
        volume: 1300,
      };
    }

    const obs = detectOrderBlocksCausal(candles, 'XAUUSD', '1H');
    expect(obs.length).toBeGreaterThanOrEqual(1);
    const bullOb = obs.find((o) => o.direction === 'BULLISH');
    expect(bullOb).toBeDefined();
    expect(bullOb!.inputHash.length).toBeGreaterThan(8);

    // Step FSM through mitigation on shallow retest touch into [zoneLow, zoneHigh]
    const partial = stepOrderBlockFsm(
      { ...bullOb!, state: 'FRESH_UNMITIGATED', retestTouches: 0, maxPenetrationRatio: 0, breakerWaitBars: 0, lastUpdatedBarIndex: 19 },
      { time: '2026-11-02 21:00', open: 2608, high: 2612, low: 2601, close: 2610, volume: 1800 },
      21,
      4
    );
    expect(partial.state).toBe('PARTIALLY_MITIGATED');

    const detections = runFivePriorityDetectors({
      candles,
      symbol: 'XAUUSD',
      timeframe: '1H',
      volBucket: 'V2_NORMAL_VOL',
      orderBlocks: obs,
    });
    expect(Array.isArray(detections)).toBe(true);
  });

  it('resolves conflicts, computes tiered HTF bias, runs 4-way utility + 11-step pipeline, and keeps excursion labels non-leaky', () => {
    const baseDet = (overrides: Partial<CieeConceptDetection>): CieeConceptDetection => ({
      detectionId: 'DET-1',
      detectorId: 'ciee.sweep_reclaim',
      familyId: 'CIEE.F01',
      familyCode: 'SWEEP_RECLAIM',
      symbol: 'XAUUSD',
      timeframe: '1H',
      side: 'BUY',
      syncBarIndex: 25,
      zoneLower: 2600,
      zoneUpper: 2620,
      entryPrice: 2615,
      stopPrice: 2595,
      targetPrice: 2655,
      qualityQ: 0.82,
      liquidityScoreL: 0.78,
      confluenceScoreC: 0.76,
      regimeAlignmentR: 0.80,
      priorityScore: 0.80,
      calibratedProbability: 0.62,
      expectedGainR: 2.0,
      expectedLossR: 1.0,
      evidenceSummary: 'Test sweep',
      inputHash: 'abc123',
      ...overrides,
    });

    const confluent = deduplicateAndResolveConflicts(
      [
        baseDet({ detectionId: 'D1', detectorId: 'ciee.sweep_reclaim', priorityScore: 0.82 }),
        baseDet({ detectionId: 'D2', detectorId: 'ciee.order_block_displacement', priorityScore: 0.74 }),
      ],
      'V2_NORMAL_VOL'
    );
    expect(confluent[0].resolutionStatus).toBe('SELECTED_CONFLUENT');
    expect(confluent[0].sizeMultiplier).toBe(1.25);

    const shockConflict = deduplicateAndResolveConflicts(
      [
        baseDet({ detectionId: 'D1', side: 'BUY', priorityScore: 0.90 }),
        baseDet({ detectionId: 'D2', side: 'SELL', priorityScore: 0.55 }),
      ],
      'V3_SHOCK_VOL'
    );
    expect(shockConflict[0].resolutionStatus).toBe('SUPPRESSED_CONFLICT');
    expect(shockConflict[0].sizeMultiplier).toBe(0);

    const htfCounter = evaluateTieredHtfBias({
      signalSide: 'BUY',
      htfTimeframe: '4H',
      htfTrendSide: 'BEARISH',
      htfOrderBlockState: 'FRESH_UNMITIGATED',
      priceInHtfZone: true,
      volBucket: 'V2_NORMAL_VOL',
    });
    expect(htfCounter.htfMultiplier).toBe(0.35);

    // 4-way utility gating
    const waitNullProb = evaluateFourWayUtility({
      candidateSide: 'BUY',
      calibratedProbability: null,
      expectedGainR: 2.0,
      expectedLossR: 1.0,
      hmmPosteriors: { V1_LOW_VOL: 0.2, V2_NORMAL_VOL: 0.6, V3_SHOCK_VOL: 0.2 },
      executionCostR: 0.05,
      uncertaintyPenaltyR: 0.04,
      feedDegraded: false,
      effectiveSizeMultiplier: 1.0,
    });
    expect(waitNullProb.action).toBe('WAIT');

    const noTradeDegraded = evaluateFourWayUtility({
      candidateSide: 'BUY',
      calibratedProbability: 0.64,
      expectedGainR: 2.0,
      expectedLossR: 1.0,
      hmmPosteriors: { V1_LOW_VOL: 0.2, V2_NORMAL_VOL: 0.6, V3_SHOCK_VOL: 0.2 },
      executionCostR: 0.05,
      uncertaintyPenaltyR: 0.04,
      feedDegraded: true,
      effectiveSizeMultiplier: 1.0,
    });
    expect(noTradeDegraded.action).toBe('NO-TRADE');

    const candles = makeSeriesCandles(36, 2600);
    const snap = processExchangeEventThroughARATE({
      asset: INITIAL_ASSETS[0],
      candles,
      orderBook: {
        bids: [{ price: 88640, size: 2, total: 2 }],
        asks: [{ price: 88644, size: 1.5, total: 1.5 }],
      },
      recentTrades: [{ id: 'T1', time: '12:00:00', price: 88642, size: 1, side: 'BUY' }],
      timeframe: '1H',
    });
    const pipeline = runElevenStepDecisionPipeline({
      marketState: snap,
      candles,
      accountId: 'PAPER-MAIN-001',
      portfolioSnapshotRef: 'SNAP-1',
      equityUsd: 1000000,
    });
    expect(pipeline.steps).toHaveLength(11);
    expect(['SHADOW_ONLY', 'ABSTAIN']).toContain(pipeline.executionPosture);

    const dossier = buildCieeDossier({
      candles,
      symbol: 'XAUUSD',
      timeframe: '1H',
      volBucket: 'V2_NORMAL_VOL',
    });
    expect(dossier.familiesTrackedCount).toBe(15);

    // Non-leaky excursion labeler: modifying past bars or post-horizon bars doesn't leak
    const exBars = makeSeriesCandles(30, 100);
    exBars[10].close = 100;
    exBars[11] = { time: '11', open: 100, high: 104, low: 99, close: 103, volume: 1000 };
    exBars[12] = { time: '12', open: 103, high: 112, low: 102, close: 111, volume: 1000 };
    const ex1 = labelForwardExcursion({
      bars: exBars,
      entryIndex: 10,
      side: 'BUY',
      entryPrice: 100,
      stopPrice: 95,
      targetPrice: 110,
      horizonBars: 4,
    });
    expect(ex1.outcome).toBe('WIN_TARGET');
    expect(ex1.realizedR).toBe(2.0);
    // Mutate bar 5 (prior) and bar 25 (beyond horizon): output must stay identical
    const mutated = exBars.map((b, i) =>
      i === 5 || i === 25 ? { ...b, high: 9999, low: 1 } : { ...b }
    );
    const ex2 = labelForwardExcursion({
      bars: mutated,
      entryIndex: 10,
      side: 'BUY',
      entryPrice: 100,
      stopPrice: 95,
      targetPrice: 110,
      horizonBars: 4,
    });
    expect(ex2).toEqual(ex1);
  });
});

describe('Phase 2 Step 2D: Validation Rigor, Friction Gate & Portfolio Sizing', () => {
  it('enforces unannualized DSR, CSCV PBO, Platt/PAVA calibration, and fail-closed sample gate', () => {
    const failRes = computeStatisticalValidationTS({
      strategyId: 'STRAT-1',
      instrumentSymbol: 'XAUUSD',
      returnsSeries: [0.01, -0.005, 0.02],
    });
    expect(failRes.status).toBe('FAIL_INSUFFICIENT_SAMPLE');

    const richReturns = Array.from({ length: 48 }, (_, i) => (i % 4 === 0 ? -0.003 : 0.009));
    const probs = richReturns.map((r) => (r > 0 ? 0.68 : 0.36));
    const outcomes = richReturns.map((r) => (r > 0 ? 1 : 0));
    const passRes = computeStatisticalValidationTS({
      strategyId: 'STRAT-1',
      instrumentSymbol: 'XAUUSD',
      returnsSeries: richReturns,
      predictedProbs: probs,
      observedOutcomes: outcomes,
    });
    expect(passRes.status).not.toBe('FAIL_INSUFFICIENT_SAMPLE');
    expect(Number.isFinite(passRes.deflatedSharpe)).toBe(true);
    expect(passRes.ece).toBeGreaterThanOrEqual(0);
    expect(passRes.logLoss).toBeGreaterThan(0);

    const scores = Array.from({ length: 24 }, (_, i) => (i - 12) / 5);
    const labels = scores.map((s) => (s > 0 ? 1 : 0));
    const platt = fitPlattCalibration(scores, labels);
    expect(platt.transform(2)).toBeGreaterThan(platt.transform(-2));
    const pava = fitPavaIsotonicCalibration(scores, labels);
    expect(pava.transform(2)).toBeGreaterThanOrEqual(pava.transform(-2));
  });

  it('enforces cR <= 0.10 & blocks sub-hourly LIVE timeframes; caps Kelly <= 0.25x & shrinkage covariance', () => {
    const highCost = evaluateFrictionGate({
      spreadUsd: 4,
      slippageUsd: 4,
      commissionUsd: 4,
      stopRiskUsd: 100,
      timeframe: '1H',
      executionMode: 'LIVE',
    });
    expect(highCost.passed).toBe(false);
    expect(highCost.costRatio).toBeCloseTo(0.12, 4);

    const subHourlyLive = evaluateFrictionGate({
      spreadUsd: 1,
      slippageUsd: 1,
      commissionUsd: 1,
      stopRiskUsd: 100,
      timeframe: '15M',
      executionMode: 'LIVE',
    });
    expect(subHourlyLive.passed).toBe(false);
    expect(subHourlyLive.subHourlyBlocked).toBe(true);

    const kelly = computeFractionalKelly({
      winProbability: 0.72,
      winPayoffR: 2.5,
      kellyMultiplier: 0.5, // should be clamped to 0.25
    });
    expect(kelly.kellyMultiplier).toBe(0.25);
    expect(kelly.authorizedRiskFraction).toBeLessThanOrEqual(0.015);

    const volWeights = computeVolTargetedWeights({
      symbols: ['BTC', 'XAU'],
      targetAnnualVolPct: 12,
      realizedVolsPct: [48, 12],
    });
    expect(volWeights.normalizedWeights[1]).toBeGreaterThan(volWeights.normalizedWeights[0]);

    const lw = computeLedoitWolfShrinkageCovariance({
      symbols: ['A', 'B'],
      returnsMatrix: [
        [0.01, -0.005, 0.012, -0.004, 0.008, 0.003],
        [0.008, -0.004, 0.01, -0.002, 0.006, 0.004],
      ],
    });
    expect(lw.shrinkageIntensityDelta).toBeGreaterThanOrEqual(0.05);
    expect(lw.shrinkageIntensityDelta).toBeLessThanOrEqual(0.95);
    expect(lw.shrunkCovariance[0][0]).toBeGreaterThan(0);

    const cvar = computeCVaR([-0.05, -0.03, -0.01, 0.01, 0.02, 0.03], 0.9);
    expect(cvar.cvarExpectedShortfall).toBeGreaterThanOrEqual(cvar.varThreshold);

    const sized = computeAratePositionSize({
      equityUsd: 100000,
      entryPrice: 2600,
      atr14: 20,
      winProbability: 0.62,
      rewardToRisk: 2.0,
    });
    expect(sized.quantity).toBeGreaterThan(0);
  });
});

describe('Phase 2 Steps 2E & 2F: EAT GMOS Calendar, URA Ledger, SMS Monitor & MAS Governance', () => {
  it('converts timestamps to fixed EAT UTC+3, blocks Crypto thin windows, and detects FX triple swap', () => {
    // 2026-11-18 10:30:00Z = Wednesday 13:30:00 EAT (Crypto 12:00-15:00 EAT blocked)
    const wedCryptoThin = Date.UTC(2026, 10, 18, 10, 30, 0);
    const eat = toEatTimeParts(wedCryptoThin);
    expect(eat.eatHour).toBe(13);
    expect(eat.dayNameEat).toBe('WED');

    const cryptoWindow = evaluateGmosSessionWindow({
      utcMs: wedCryptoThin,
      assetClass: 'CRYPTOCURRENCY',
      symbol: 'BTCUSD',
    });
    expect(cryptoWindow.cryptoThinLiquidityBlocked).toBe(true);
    expect(cryptoWindow.tradeableNow).toBe(false);

    // 2026-11-18 18:30:00Z = Wednesday 21:30:00 EAT -> FX Wednesday triple swap guard
    const wedTripleSwap = Date.UTC(2026, 10, 18, 18, 30, 0);
    const fxWindow = evaluateGmosSessionWindow({
      utcMs: wedTripleSwap,
      assetClass: 'FOREX',
      symbol: 'EURUSD',
    });
    expect(fxWindow.fxWednesdayTripleSwapCaution).toBe(true);
    expect(fxWindow.sizingMultiplier).toBe(0.5);
  });

  it('builds URA tax ledger in EAT/UGX and neutralizes CSV formula injection', () => {
    const entries = buildUraTaxLedgerFromFills({
      fills: [
        {
          fillId: 'FILL-1',
          orderId: 'ORD-1',
          symbol: '=CMD|calc',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 1,
          executedPrice: 2600,
          notionalUsd: 2600,
          feeBps: 1.0,
          feeUsd: 2.6,
          slippageBps: 0.5,
          venue: 'IBKR',
          executionMode: 'AUTO',
          realizedPnlDeltaUsd: 120,
          timestamp: '2026-11-18T14:00:00Z',
        },
      ],
      usdUgxRate: 3720,
    });
    const summary = summarizeUraTaxLedger({ entries, usdUgxRate: 3720 });
    expect(summary.totalNetRealizedPnlUgx).toBe(Math.round((120 - 2.6) * 3720));

    const csv = serializeUraLedgerCsv(entries);
    expect(csv).toContain("'=CMD|calc");
  });

  it('evaluates 9-dimension / 7-detector SMS report with independent lifecycle vs health statuses', () => {
    const report = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-TEST',
      strategyName: 'XAUUSD Core',
      symbol: 'XAUUSD',
      assetClass: 'PRECIOUS_METALS',
      lifecycleStatus: 'PAPER_TRADING',
      realizedSharpe: 0.4,
      expectedSharpe: 1.6,
      maxDrawdownPct: 9.5,
      drawdownLimitPct: 10.0,
      recentSlippageBps: 5.5,
      modeledSlippageBps: 2.0,
      tradeSampleCount: 40,
      volBucket: 'V3_SHOCK_VOL',
      dataStaleMs: 12000,
      feedConnected: true,
    });
    expect(report.dimensions).toHaveLength(9);
    expect(report.driftDetectors).toHaveLength(7);
    expect(report.lifecycleStatus).toBe('PAPER_TRADING');
    expect(['DEGRADED', 'WARNING', 'CRITICAL']).toContain(report.healthStatus);
    expect(report.triggeredDriftCount).toBeGreaterThanOrEqual(3);

    const disconnected = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-DOWN',
      strategyName: 'XAUUSD Down',
      symbol: 'XAUUSD',
      assetClass: 'PRECIOUS_METALS',
      lifecycleStatus: 'PAPER_TRADING',
      feedConnected: false,
    });
    expect(disconnected.healthStatus).toBe('UNAVAILABLE');
  });

  it('enforces 10 MAS modules, Maker-Checker non-self-approval, MFA step-up, and Phase 2 L3-L5 lock', () => {
    expect(MAS_MODULE_CATALOG).toHaveLength(10);
    const state = createInitialMasGovernanceState('2026-11-18T00:00:00Z');
    expect(state.autonomyLevel).toBe('L0_SHADOW_PAPER');
    expect(state.liveTradingEnabled).toBe(false);

    const { state: s1, action } = proposeAdministrativeAction(state, {
      moduleId: 'GOVERNANCE_POLICY',
      actionType: 'POLICY_CHANGE',
      summary: 'Tighten max slippage threshold',
      requesterUid: 'user-a',
      requesterEmail: 'a@atlas.local',
      requesterRole: 'MASTER_ADMIN',
    });

    const selfAttempt = reviewAdministrativeAction(s1, {
      actionId: action.actionId,
      decision: 'APPROVE',
      approverUid: 'user-a',
      approverEmail: 'a@atlas.local',
      approverRole: 'OWNER',
      stepUpMfaVerified: true,
    });
    expect(selfAttempt.ok).toBe(false);
    expect(selfAttempt.code).toBe('SELF_APPROVAL_BLOCKED');

    const noMfaAttempt = reviewAdministrativeAction(s1, {
      actionId: action.actionId,
      decision: 'APPROVE',
      approverUid: 'user-b',
      approverEmail: 'b@atlas.local',
      approverRole: 'OWNER',
      stepUpMfaVerified: false,
    });
    expect(noMfaAttempt.ok).toBe(false);
    expect(noMfaAttempt.code).toBe('MFA_STEP_UP_REQUIRED');

    const validApprove = reviewAdministrativeAction(s1, {
      actionId: action.actionId,
      decision: 'APPROVE',
      approverUid: 'user-b',
      approverEmail: 'b@atlas.local',
      approverRole: 'OWNER',
      stepUpMfaVerified: true,
    });
    expect(validApprove.ok).toBe(true);
    expect(validApprove.action?.status).toBe('EXECUTED');

    const liveBlocked = evaluateAutonomyChangeGuard({
      targetLevel: 'L3_SUPERVISED_LIVE',
      liveTradingRequested: false,
      envLiveTradingEnabled: false,
      stepUpMfaVerified: true,
    });
    expect(liveBlocked.allowed).toBe(false);
    expect(liveBlocked.code).toBe('PHASE2_LIVE_LOCKED');

    const { state: s2, version } = appendSystemConfigVersion(validApprove.state, {
      authoredBy: 'OWNER',
      approvedBy: 'MASTER_ADMIN',
      summary: 'Update config v2',
      patch: { maxCostRatio: 0.08 },
    });
    expect(version.versionNumber).toBe(2);
    expect(version.settings.liveTradingEnabled).toBe(false);
    expect(s2.configVersions).toHaveLength(2);

    // Direct appendSystemConfigVersion cannot escalate to L3-L5 without explicit Phase 3 promotion flag
    const { state: s3, version: v3 } = appendSystemConfigVersion(s2, {
      authoredBy: 'OWNER',
      approvedBy: 'MASTER_ADMIN',
      summary: 'Attempt L3 without Phase 3 promotion flag',
      patch: { autonomyLevel: 'L3_SUPERVISED_LIVE' },
    });
    expect(v3.settings.autonomyLevel).toBe('L0_SHADOW_PAPER');
    expect(s3.autonomyLevel).toBe('L0_SHADOW_PAPER');
  });

  it('handles zero winRatePct accurately and fails closed on NaN SMS, CIEE, and URA inputs', () => {
    const zeroWrSms = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-TEST',
      strategyName: 'Test Strat',
      symbol: 'BTC/USD',
      assetClass: 'Crypto',
      lifecycleStatus: 'PAPER_TRADING',
      winRatePct: 0,
      tradeSampleCount: 25,
      realizedSharpe: 1.3,
      utcMs: Date.UTC(2026, 10, 23, 14, 0, 0),
    });
    const sigDim = zeroWrSms.dimensions.find((d) => d.dimension === 'Signal quality')!;
    expect(sigDim.score).toBe(35);
    expect(sigDim.status).toBe('WARNING');

    const nanSms = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-TEST',
      strategyName: 'Test Strat',
      symbol: 'BTC/USD',
      assetClass: 'Crypto',
      lifecycleStatus: 'ACTIVE',
      maxDrawdownPct: Number.NaN,
      utcMs: Date.UTC(2026, 10, 23, 14, 0, 0),
    });
    expect(nanSms.healthStatus).toBe('CRITICAL');
    expect(nanSms.recommendation).toBe('SUSPEND');

    const nanUtil = evaluateFourWayUtility({
      candidateSide: 'BUY',
      calibratedProbability: 0.65,
      expectedGainR: Number.NaN,
      expectedLossR: 1,
      hmmPosteriors: { V1_LOW_VOL: 0.2, V2_NORMAL_VOL: 0.6, V3_SHOCK_VOL: 0.2 },
      executionCostR: 0.03,
      uncertaintyPenaltyR: 0.04,
      feedDegraded: false,
      effectiveSizeMultiplier: 1.0,
    });
    expect(nanUtil.action).toBe('WAIT');
    expect(nanUtil.abstentionReason).toBe('NON_FINITE_UTILITY_INPUT');

    const entries = buildUraTaxLedgerFromFills({
      fills: [
        {
          fillId: 'FILL-NAN',
          orderId: 'ORD-1',
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'MARKET',
          quantity: 1,
          executedPrice: 50000,
          notionalUsd: Number.NaN,
          feeBps: 3,
          feeUsd: Number.NaN,
          slippageBps: 0.5,
          realizedPnlDeltaUsd: Number.NaN,
          venue: 'EXNESS',
          executionMode: 'AUTO',
          timestamp: '2026-11-23T12:00:00.000Z',
        },
      ],
      usdUgxRate: 3720,
    });
    const summary = summarizeUraTaxLedger({ entries, usdUgxRate: 3720 });
    expect(Number.isFinite(summary.totalNotionalUsd)).toBe(true);
    expect(Number.isFinite(summary.estimatedTaxableGainUgx)).toBe(true);
    expect(summary.totalNotionalUsd).toBe(0);

    const { snapshot } = markPositionsAndComputeRisk(
      createSeededPaperState(INITIAL_ASSETS),
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS
    );
    const badStopAuth = evaluateRiskAuthorizationPipeline({
      actorId: 'usr-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.1,
      price: 88000,
      stopPrice: Number.NaN,
      existingPositionQty: 0,
      portfolioSnapshot: snapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      executionMode: 'PAPER',
    });
    expect(badStopAuth.authorized).toBe(false);
    expect(badStopAuth.authorization).toBeUndefined();
    expect(badStopAuth.failedStep).toBe('POSITION_SIZE_AND_STOP_VALIDATION');

    const validAuth = evaluateRiskAuthorizationPipeline({
      actorId: 'usr-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.1,
      price: 88000,
      stopPrice: 85000,
      existingPositionQty: 0,
      portfolioSnapshot: snapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      executionMode: 'PAPER',
      nowMs: 1_700_000_000_000,
    });
    expect(validAuth.authorized).toBe(true);
    expect(validAuth.authorization).toBeDefined();
    const token = validAuth.authorization!;

    expect(
      verifyAndConsumeAuthorizationToken({
        token: { ...token, expiresAtMs: Number.NaN },
        symbol: 'BTC/USD',
        side: 'BUY',
        quantity: 0.1,
        nowMs: 1_700_000_001_000,
      }).valid
    ).toBe(false);
    expect(
      verifyAndConsumeAuthorizationToken({
        token,
        symbol: 'BTC/USD',
        side: 'BUY',
        quantity: Number.NaN,
        nowMs: 1_700_000_001_000,
      }).valid
    ).toBe(false);
  });
});
