import { describe, expect, it } from 'vitest';
import {
  ALL_PROMPT2_ASSET_CLASSES,
  compareModelAgainstBaselineOos,
  evaluateMultiAssetMtfIntelligence,
  mapMarketAssetToPrompt2Class,
} from './adaptiveIntelligence.ts';
import { processExchangeEventThroughARATE } from './arateEngine.ts';
import { buildServerCandles } from './marketInfrastructure.ts';
import {
  TEN_STAGE_ORDER,
  createTenStageLifecycleRecord,
  evaluateStrategyDegradation,
  transitionTenStageLifecycle,
} from './qrlResearchEngine.ts';
import { mapTenStagePhaseToBlueprintLifecycle } from '../../ATLAS/divisions/strategy_intelligence/strategyLifecycle.ts';
import type { MarketAsset } from '../types/atlas.ts';

function makeAsset(overrides: Partial<MarketAsset> & { symbol: string; category: MarketAsset['category'] }): MarketAsset {
  const px = overrides.price ?? 100;
  return {
    name: overrides.name ?? overrides.symbol,
    price: px,
    change24h: overrides.change24h ?? 1.2,
    high24h: overrides.high24h ?? px * 1.02,
    low24h: overrides.low24h ?? px * 0.98,
    volume24h: overrides.volume24h ?? '$50.0M',
    spreadBps: overrides.spreadBps ?? 1.5,
    feedSource: overrides.feedSource ?? 'LIVE_PUBLIC_API',
    decimals: overrides.decimals ?? 2,
    ...overrides,
  };
}

describe('Prompt 2: Unified Multi-Asset, MTF & Epistemic Intelligence', () => {
  const sampleAssets: MarketAsset[] = [
    makeAsset({ symbol: 'EUR/USD', category: 'Forex', price: 1.084, change24h: 0.45, spreadBps: 0.9, decimals: 5 }),
    makeAsset({ symbol: 'GOLD', category: 'Commodities', price: 2652, change24h: -3.2, spreadBps: 2.1 }),
    makeAsset({ symbol: 'SPY', category: 'Equities', price: 598, change24h: 1.35, spreadBps: 0.8 }),
    makeAsset({ symbol: 'NVDA', category: 'Equities', price: 141, change24h: 2.4, spreadBps: 1.2 }),
    makeAsset({ symbol: 'CRUDE-WTI', category: 'Commodities', price: 71.5, change24h: 2.8, spreadBps: 3.1 }),
    makeAsset({ symbol: 'COFFEE', category: 'Commodities', price: 3.18, change24h: 0.8, spreadBps: 4.0 }),
    makeAsset({ symbol: 'BTC/USD', category: 'Crypto', price: 92400, change24h: -2.9, spreadBps: 2.5 }),
    makeAsset({ symbol: 'ETH/USD', category: 'Crypto', price: 3320, change24h: 1.4, spreadBps: 2.8 }),
    makeAsset({ symbol: 'SOL/USD', category: 'Crypto', price: 215, change24h: 2.1, spreadBps: 3.5 }),
  ];

  it('covers all 7 explicit asset classes, causal MTF alignment, stress & breakdown detection, and strict 4-bucket epistemic separation', () => {
    for (const cls of ALL_PROMPT2_ASSET_CLASSES) {
      expect(sampleAssets.some((a) => mapMarketAssetToPrompt2Class(a) === cls)).toBe(true);
    }

    const focus = sampleAssets.find((a) => a.symbol === 'BTC/USD')!;
    const candles15m = buildServerCandles(focus.price, focus.decimals, '15M', 80);
    const candles5m = buildServerCandles(focus.price, focus.decimals, '5M', 80);
    const candles1h = buildServerCandles(focus.price, focus.decimals, '1H', 80);
    const candles1d = buildServerCandles(focus.price, focus.decimals, '1D', 80);

    const arateBase = processExchangeEventThroughARATE({
      asset: focus,
      candles: candles15m,
      orderBook: {
        bids: [{ price: 92390, size: 1.5, total: 1.5 }],
        asks: [{ price: 92410, size: 1.4, total: 1.4 }],
      },
      recentTrades: [],
      timeframe: '15M',
      sequence: 101,
    });

    // Simulate abnormal spread blowout + stale stress condition
    const stressedSnapshot = {
      ...arateBase,
      spreadBps: 24.5,
      validAndFresh: false,
      noNewEntry: true,
      quarantineReason: 'SPREAD_BLOWOUT_AND_STALE_FEED',
    };

    const report = evaluateMultiAssetMtfIntelligence({
      assets: sampleAssets,
      focusSymbol: 'BTC/USD',
      marketState: stressedSnapshot,
      candlesByTimeframe: {
        '5M': candles5m,
        '15M': candles15m,
        '1H': candles1h,
        '1D': candles1d,
      },
      macroEventPhase: 'HIGH_IMPACT_EVENT_ACTIVE',
    });

    expect(report.advisoryOnly).toBe(true);
    expect(report.autonomousExecutionAuthority).toBe(false);
    expect(report.coveredClassesCount).toBe(7);
    expect(report.sevenClassCoverage.map((c) => c.assetClass)).toEqual([...ALL_PROMPT2_ASSET_CLASSES]);

    expect(report.mtfSync.timeframes).toHaveLength(4);
    expect(report.mtfSync.timeframes.every((tf) => tf.causalClosedOnly === true)).toBe(true);

    expect(report.volatilityStress.state).toBe('ABNORMAL_STRESS');
    expect(report.volatilityStress.abnormalConditionDetected).toBe(true);
    expect(report.volatilityStress.abnormalFlags.some((f) => f.includes('SPREAD_BLOWOUT'))).toBe(true);
    expect(report.volatilityStress.abnormalFlags.some((f) => f.includes('FEED_QUARANTINED'))).toBe(true);

    // Cross-asset breakdown: EUR/USD (+0.45) vs GOLD (-3.2) => delta 3.65 > 3.2; ENERGY (+2.8) vs GOLD (-3.2) => 6.0 > 3.5; CRYPTO BTC (-2.9) vs ETH (+1.4) => -4.3
    expect(report.intermarketCorrelation.correlationBreakdownDetected).toBe(true);
    expect(report.intermarketCorrelation.breakdownPairs.length).toBeGreaterThanOrEqual(2);

    // Strict 4-bucket epistemic separation with provenance
    expect(report.epistemicBuckets.observedFacts.every((i) => i.epistemicStatus === 'OBSERVED_FACT' && i.source)).toBe(true);
    expect(report.epistemicBuckets.calculatedFeatures.every((i) => i.epistemicStatus === 'CALCULATED_FEATURE' && i.source)).toBe(true);
    expect(report.epistemicBuckets.modelInterpretations.every((i) => i.epistemicStatus === 'MODEL_INTERPRETATION' && i.source)).toBe(true);
    expect(report.epistemicBuckets.hypotheses.every((i) => i.epistemicStatus === 'HYPOTHESIS' && i.source)).toBe(true);
  });

  it('rejects ML/adaptive models that fail to outperform a statistical baseline out-of-sample', () => {
    const weakerThanBaseline = compareModelAgainstBaselineOos({
      oosSamples: Array.from({ length: 24 }, (_, idx) => ({
        baselineProbUp: idx % 2 === 0 ? 0.65 : 0.35,
        modelProbUp: 0.5,
        actualOutcomeUp: idx % 2 === 0 ? 1 : 0,
        baselineReturnPct: 0.4,
        modelReturnPct: 0.1,
      })),
    });
    expect(weakerThanBaseline.beatsBaselineOos).toBe(false);
    expect(weakerThanBaseline.promotionEligible).toBe(false);
    expect(weakerThanBaseline.rejectionReason).toContain('BASELINE_DOMINANCE');

    const outperformsBaseline = compareModelAgainstBaselineOos({
      oosSamples: Array.from({ length: 24 }, (_, idx) => {
        const y: 0 | 1 = idx % 2 === 0 ? 1 : 0;
        return {
          baselineProbUp: 0.5,
          modelProbUp: y === 1 ? 0.76 : 0.24,
          actualOutcomeUp: y,
          baselineReturnPct: idx % 3 === 0 ? 0.15 : -0.1,
          modelReturnPct: 0.38 + (idx % 4) * 0.04,
        };
      }),
    });
    expect(outperformsBaseline.beatsBaselineOos).toBe(true);
    expect(outperformsBaseline.promotionEligible).toBe(true);
    expect(outperformsBaseline.brierSkillScore).toBeGreaterThan(0);
    expect(outperformsBaseline.sharpeDelta).toBeGreaterThan(0);
  });
});

describe('Prompt 4: 10-Stage Controlled Strategy Research & Learning Lifecycle', () => {
  it('enforces sequential gating, anti-overfit trial penalties, leakage checks, human-only shadow promotion, and degradation retirement', () => {
    expect(TEN_STAGE_ORDER).toHaveLength(10);

    const rec0 = createTenStageLifecycleRecord({
      strategyName: 'NY Session Trap Reclaim',
      symbol: 'XAUUSD',
      proposedBy: 'AI_ADVISOR',
      patternObservationId: 'OBS-PAT-001',
      actor: 'AI Research Agent',
      cumulativeTrials: 30,
    });
    expect(rec0.stageNumber).toBe(1);
    expect(rec0.liveTradingAuthority).toBe(false);
    expect(mapTenStagePhaseToBlueprintLifecycle(rec0.currentStage)).toBe('DISCOVERED');

    // Stage skipping is forbidden
    const skip = transitionTenStageLifecycle({
      record: rec0,
      toStage: 'BACKTESTING',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Attempt skip',
      evidenceUpdates: { backtestTradesCount: 50, netCostAdjustedSharpe: 1.5 },
    });
    expect(skip.ok).toBe(false);
    if (!skip.ok) expect(skip.code).toBe('STAGE_SKIP_FORBIDDEN');

    // Advance Stage 1 -> 2 -> 3
    const s2 = transitionTenStageLifecycle({
      record: rec0,
      toStage: 'HYPOTHESIS_GENERATION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Formalized falsifiable hypothesis',
      evidenceUpdates: {
        falsifiableHypothesis: 'Long XAUUSD after 08:20 NY sweep reclaim holds when spread <= 3 bps',
      },
    });
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;

    const s3 = transitionTenStageLifecycle({
      record: s2.record,
      toStage: 'FEATURE_SELECTION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Selected 4 causal microstructure features',
      evidenceUpdates: { selectedFeaturesCount: 4 },
    });
    expect(s3.ok).toBe(true);
    if (!s3.ok) return;

    // Stage 4 fails without leakage verification
    const s4Fail = transitionTenStageLifecycle({
      record: s3.record,
      toStage: 'EXPERIMENT_REGISTRATION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Unverified registration',
      evidenceUpdates: { leakageVerified: false },
    });
    expect(s4Fail.ok).toBe(false);
    if (!s4Fail.ok) expect(s4Fail.code).toBe('DATA_LEAKAGE_UNVERIFIED');

    const s4 = transitionTenStageLifecycle({
      record: s3.record,
      toStage: 'EXPERIMENT_REGISTRATION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Causal zero-leakage verified',
      evidenceUpdates: { leakageVerified: true },
    });
    expect(s4.ok).toBe(true);
    if (!s4.ok) return;

    const s5 = transitionTenStageLifecycle({
      record: s4.record,
      toStage: 'BACKTESTING',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Completed cost-adjusted forensic backtest',
      evidenceUpdates: { backtestTradesCount: 48, netCostAdjustedSharpe: 1.42 },
    });
    expect(s5.ok).toBe(true);
    if (!s5.ok) return;

    // Stage 6 fails because cumulativeTrials=30 demands DSR >= 0.95 (0.91 is rejected)
    const s6Fail = transitionTenStageLifecycle({
      record: s5.record,
      toStage: 'STATISTICAL_VALIDATION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Marginal DSR with high trials',
      evidenceUpdates: { deflatedSharpeProb: 0.91, pboPct: 18 },
    });
    expect(s6Fail.ok).toBe(false);
    if (!s6Fail.ok) expect(s6Fail.code).toBe('STATISTICAL_VALIDATION_FAILED');

    const s6 = transitionTenStageLifecycle({
      record: s5.record,
      toStage: 'STATISTICAL_VALIDATION',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Passed multi-testing DSR & PBO gate',
      evidenceUpdates: { deflatedSharpeProb: 0.97, pboPct: 14 },
    });
    expect(s6.ok).toBe(true);
    if (!s6.ok) return;
    expect(mapTenStagePhaseToBlueprintLifecycle(s6.record.currentStage)).toBe('VALIDATED');

    const s7 = transitionTenStageLifecycle({
      record: s6.record,
      toStage: 'OUT_OF_SAMPLE_TESTING',
      actor: 'ADMIN',
      actorType: 'HUMAN',
      reason: 'Passed embargoed walk-forward OOS test',
      evidenceUpdates: { oosTradesCount: 22, oosRetentionRatio: 0.74 },
    });
    expect(s7.ok).toBe(true);
    if (!s7.ok) return;

    // AI_ADVISOR cannot promote to Stage 8 Shadow Evaluation
    const s8AiBlocked = transitionTenStageLifecycle({
      record: s7.record,
      toStage: 'SHADOW_EVALUATION',
      actor: 'AI_ADVISOR',
      actorType: 'AI_ADVISOR',
      reason: 'Auto-promote shadow',
      evidenceUpdates: { humanApprovedForShadow: true, humanApproverId: 'ai-bot' },
    });
    expect(s8AiBlocked.ok).toBe(false);
    if (!s8AiBlocked.ok) expect(s8AiBlocked.code).toBe('AI_GOVERNANCE_PROMOTION_FORBIDDEN');

    const s8 = transitionTenStageLifecycle({
      record: s7.record,
      toStage: 'SHADOW_EVALUATION',
      actor: 'ADMIN (ops@atlas.local)',
      actorType: 'HUMAN',
      reason: 'Human Risk Officer approved shadow paper deployment',
      evidenceUpdates: { humanApprovedForShadow: true, humanApproverId: 'usr-admin' },
    });
    expect(s8.ok).toBe(true);
    if (!s8.ok) return;
    expect(mapTenStagePhaseToBlueprintLifecycle(s8.record.currentStage)).toBe('PAPER_TRADING');

    const s9 = transitionTenStageLifecycle({
      record: s8.record,
      toStage: 'PERFORMANCE_DEGRADATION_DETECTION',
      actor: 'SYSTEM_MONITOR',
      actorType: 'SYSTEM_MONITOR',
      reason: '15 shadow trades collected for drift & drawdown telemetry',
      evidenceUpdates: { shadowEvaluatedTrades: 15 },
    });
    expect(s9.ok).toBe(true);
    if (!s9.ok) return;
    expect(mapTenStagePhaseToBlueprintLifecycle(s9.record.currentStage)).toBe('MONITORED');

    const deg = evaluateStrategyDegradation({
      record: s9.record,
      psi: 0.34,
      rollingSharpe: -0.4,
      drawdownPct: 9.2,
    });
    expect(deg.degraded).toBe(true);
    expect(deg.recommendedStage).toBe('SUSPENDED_RETIRED');
    expect(deg.triggers.length).toBe(3);

    const s10 = transitionTenStageLifecycle({
      record: s9.record,
      toStage: 'SUSPENDED_RETIRED',
      actor: 'SYSTEM_MONITOR',
      actorType: 'SYSTEM_MONITOR',
      reason: deg.triggers.join(', '),
    });
    expect(s10.ok).toBe(true);
    if (!s10.ok) return;
    expect(s10.record.stageNumber).toBe(10);
    expect(mapTenStagePhaseToBlueprintLifecycle(s10.record.currentStage)).toBe('RETIRED');
    expect(s10.record.liveTradingAuthority).toBe(false);
  });
});
