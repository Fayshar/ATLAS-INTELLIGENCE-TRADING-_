import { describe, expect, it } from 'vitest';
import {
  CLOUD_AUTONOMY_STAGE_CATALOG,
  createInitialCloudAutonomyState,
  evaluateCloudAutonomyPosture,
  evaluateL1AtrAndFrictionGuardrail,
  normalizeAndRankL1CopilotProposals,
  resolveHostingTopology,
  type L1CopilotProposal,
} from './cloudAutonomyEngine.ts';

function baseInput(overrides: Partial<Parameters<typeof evaluateCloudAutonomyPosture>[0]> = {}) {
  const nowMs = Date.UTC(2026, 10, 29, 10, 0, 0);
  return {
    currentLevel: 'L2_GUARDED_PAPER_AUTO' as const,
    autopilotEnabled: true,
    activeTradingMode: 'AUTO' as const,
    killSwitchActive: false,
    killSwitchFsmState: 'ARMED',
    dailyLossBreached: false,
    envLiveTradingEnabled: false,
    isCloudRunService: true,
    isStandaloneCloudMode: true,
    isProductionNodeEnv: true,
    fastApiConfiguredAndReachable: false,
    postgresConnected: false,
    redisConnected: false,
    lastHeartbeatUtc: new Date(nowMs - 5_000).toISOString(),
    nowMs,
    measuredEce: 0.032,
    calibrationSampleSize: 40,
    maxFeaturePsi: 0.09,
    outboxDeadLetterCount: 0,
    gatesAThroughEPassed: true,
    shadowBarsCount: 300,
    canaryTradesCount: 25,
    bestDsr: 0.97,
    ...overrides,
  };
}

describe('Cloud Autonomy & Watchdog Pure Domain Engine', () => {
  it('initializes durable state with zero-client offline background execution enabled', () => {
    const init = createInitialCloudAutonomyState();
    expect(init.autoDemoteOnBreach).toBe(true);
    expect(init.keepRunningWhenClientOffline).toBe(true);
    expect(init.lastBootResumedAtUtc).toBeNull();
    expect(init.lastHeartbeatUtc).toBeNull();
    expect(init.consecutiveHealthyCycles).toBe(0);
  });

  it('defines L0-L5 progressive autonomy stages with strict live capital separation', () => {
    expect(CLOUD_AUTONOMY_STAGE_CATALOG).toHaveLength(6);
    expect(CLOUD_AUTONOMY_STAGE_CATALOG.slice(0, 3).every((s) => !s.liveCapitalAllowed)).toBe(true);
    expect(CLOUD_AUTONOMY_STAGE_CATALOG.slice(3).every((s) => s.liveCapitalAllowed)).toBe(true);
  });

  it('resolves cloud hosting topology accurately across Cloud Run, Hybrid, Container, and Local', () => {
    expect(
      resolveHostingTopology({
        isCloudRunService: true,
        isStandaloneCloudMode: true,
        isProductionNodeEnv: true,
        fastApiConfiguredAndReachable: false,
        postgresConnected: false,
        redisConnected: false,
      })
    ).toBe('CLOUD_RUN_STANDALONE');

    expect(
      resolveHostingTopology({
        isCloudRunService: false,
        isStandaloneCloudMode: false,
        isProductionNodeEnv: true,
        fastApiConfiguredAndReachable: true,
        postgresConnected: true,
        redisConnected: true,
      })
    ).toBe('HYBRID_FASTAPI_POSTGRES_REDIS');

    expect(
      resolveHostingTopology({
        isCloudRunService: false,
        isStandaloneCloudMode: false,
        isProductionNodeEnv: true,
        fastApiConfiguredAndReachable: false,
        postgresConnected: false,
        redisConnected: false,
      })
    ).toBe('CONTAINER_PROD');

    expect(
      resolveHostingTopology({
        isCloudRunService: false,
        isStandaloneCloudMode: false,
        isProductionNodeEnv: false,
        fastApiConfiguredAndReachable: false,
        postgresConnected: false,
        redisConnected: false,
      })
    ).toBe('LOCAL_DEV');
  });

  it('reports NOMINAL posture and L2 ceiling when ATLAS_LIVE_TRADING_ENABLED is false', () => {
    const posture = evaluateCloudAutonomyPosture(baseInput());
    expect(posture.daemonHealth).toBe('NOMINAL');
    expect(posture.hostingTopology).toBe('CLOUD_RUN_STANDALONE');
    expect(posture.effectiveCeilingLevel).toBe('L2_GUARDED_PAPER_AUTO');
    expect(posture.liveExecutionLocked).toBe(true);
    expect(posture.autoDemotionCheck.triggered).toBe(false);
    expect(posture.nextStageTarget).toBe('L3_SUPERVISED_LIVE');
    expect(posture.nextStageBlockers).toContain(
      'ATLAS_LIVE_TRADING_ENABLED !== "true" server lock active'
    );
  });

  it('triggers fail-closed auto-demotion to L0 on Kill Switch or Daily Loss breach', () => {
    const ksBreach = evaluateCloudAutonomyPosture(baseInput({ killSwitchActive: true }));
    expect(ksBreach.daemonHealth).toBe('HALTED');
    expect(ksBreach.autoDemotionCheck.triggered).toBe(true);
    expect(ksBreach.autoDemotionCheck.targetLevel).toBe('L0_SHADOW_PAPER');

    const ddBreach = evaluateCloudAutonomyPosture(baseInput({ dailyLossBreached: true }));
    expect(ddBreach.autoDemotionCheck.triggered).toBe(true);
    expect(ddBreach.autoDemotionCheck.targetLevel).toBe('L0_SHADOW_PAPER');
  });

  it('snaps back L3+ to L2 if envLiveTradingEnabled is false, and demotes to L1 on ECE/PSI/stale watchdog', () => {
    const liveMismatch = evaluateCloudAutonomyPosture(
      baseInput({ currentLevel: 'L3_SUPERVISED_LIVE', envLiveTradingEnabled: false })
    );
    expect(liveMismatch.autoDemotionCheck.triggered).toBe(true);
    expect(liveMismatch.autoDemotionCheck.targetLevel).toBe('L2_GUARDED_PAPER_AUTO');

    const eceDrift = evaluateCloudAutonomyPosture(
      baseInput({ measuredEce: 0.11, calibrationSampleSize: 25 })
    );
    expect(eceDrift.daemonHealth).toBe('DEGRADED');
    expect(eceDrift.autoDemotionCheck.triggered).toBe(true);
    expect(eceDrift.autoDemotionCheck.targetLevel).toBe('L1_ASSISTED_COPILOT');

    const psiDrift = evaluateCloudAutonomyPosture(baseInput({ maxFeaturePsi: 0.34 }));
    expect(psiDrift.autoDemotionCheck.triggered).toBe(true);
    expect(psiDrift.autoDemotionCheck.targetLevel).toBe('L1_ASSISTED_COPILOT');

    const nowMs = Date.UTC(2026, 10, 29, 10, 0, 0);
    const staleDaemon = evaluateCloudAutonomyPosture(
      baseInput({
        nowMs,
        lastHeartbeatUtc: new Date(nowMs - 95_000).toISOString(),
      })
    );
    expect(staleDaemon.daemonHealth).toBe('STALE_WATCHDOG');
    expect(staleDaemon.autoDemotionCheck.triggered).toBe(true);
    expect(staleDaemon.autoDemotionCheck.targetLevel).toBe('L1_ASSISTED_COPILOT');
  });

  it('enforces L1 ATR 1.2x stop widening, Friction c/R <= 0.10 cap, and deterministic proposal ranking', () => {
    const widened = evaluateL1AtrAndFrictionGuardrail({
      side: 'BUY',
      entryPrice: 68000,
      rawStopPrice: 67850, // only 150 away vs 1.2 * 400 = 480 required
      takeProfitPrice: 69200,
      atr14: 400,
      estimatedFrictionUsd: 32,
      confidencePct: 74,
      mcdeAligned: true,
      smcAligned: true,
      fundamentalAlignment: 'SUPPORTIVE',
      decimals: 2,
    });
    expect(widened.atrGuardrailApplied).toBe(true);
    expect(widened.stopDistanceAtrMultiple).toBeGreaterThanOrEqual(1.2);
    expect(widened.effectiveStopPrice).toBe(67520);
    expect(widened.frictionCostRatio).toBeLessThanOrEqual(0.1);
    expect(widened.frictionPassed).toBe(true);
    expect(widened.compositeRankScore).toBeGreaterThan(70);

    const blockedByFriction = evaluateL1AtrAndFrictionGuardrail({
      side: 'SELL',
      entryPrice: 1.1,
      rawStopPrice: 1.101,
      takeProfitPrice: 1.095,
      atr14: 0.0005,
      estimatedFrictionUsd: 0.0003, // 30% of stop risk > 10% cap
      confidencePct: 68,
      mcdeAligned: false,
      smcAligned: false,
      fundamentalAlignment: 'NEUTRAL',
      decimals: 5,
    });
    expect(blockedByFriction.frictionCostRatio).toBeGreaterThan(0.1);
    expect(blockedByFriction.frictionPassed).toBe(false);

    const nowMs = Date.UTC(2026, 11, 4, 8, 0, 0);
    const makeStub = (
      proposalId: string,
      score: number,
      expiresAtMs: number
    ): L1CopilotProposal => ({
      proposalId,
      correlationId: `CORR-${proposalId}`,
      decisionId: `DEC-${proposalId}`,
      symbol: 'BTC/USD',
      side: 'BUY',
      entryType: 'MARKET',
      strategyId: 'STRAT_TREND_FOLLOWING',
      strategyVersion: '2.1.0',
      proposedEntryPrice: 68000,
      stopPrice: 67520,
      stopDistanceAtrMultiple: 1.2,
      atrGuardrailApplied: true,
      atr14: 400,
      takeProfitPrice: 69200,
      quantity: 0.1,
      notionalUsd: 6800,
      frictionCostRatio: 0.06,
      expectedGainR: 2.5,
      expectedNetEdgeBps: 24,
      confidencePct: 74,
      compositeRankScore: score,
      regime: 'TRENDING_UP',
      mcdeDirectionalState: 'BULLISH',
      smcBias: 'BULLISH_BOS',
      fundamentalAlignment: 'SUPPORTIVE',
      dossierId: 'DOS-1',
      provenanceHash: '0xabc',
      invalidationConditions: ['Stop broken'],
      status: 'PENDING_OPERATOR_SIGNOFF',
      createdAtUtc: new Date(nowMs - 10_000).toISOString(),
      createdAtEat: new Date(nowMs - 10_000).toISOString(),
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

    const ranked = normalizeAndRankL1CopilotProposals(
      [
        makeStub('LOW', 62.5, nowMs + 60_000),
        makeStub('EXPIRED_ONE', 99, nowMs - 1_000),
        makeStub('TOP', 88.4, nowMs + 60_000),
      ],
      nowMs
    );
    expect(ranked.map((r) => [r.proposalId, r.status])).toEqual([
      ['TOP', 'PENDING_OPERATOR_SIGNOFF'],
      ['LOW', 'PENDING_OPERATOR_SIGNOFF'],
      ['EXPIRED_ONE', 'EXPIRED'],
    ]);
  });
});
