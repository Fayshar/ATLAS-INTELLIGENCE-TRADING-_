import { describe, expect, it } from 'vitest';
import {
  createInitialSelfInterrogationState,
  evaluateInterrogationAuthorityBoundary,
  formulateInternalInterrogationPlan,
  verifyPostActionOutcomeAndLearn,
  type InterrogationForbiddenAction,
  type InterrogationPermittedAction,
  type SelfInterrogationContextInput,
} from './autonomousInterrogationEngine.ts';

function makeHealthyInput(
  overrides: Partial<SelfInterrogationContextInput> = {}
): SelfInterrogationContextInput {
  return {
    nowMs: 1_760_000_000_000,
    symbol: 'BTC/USD',
    timeframe: '15M',
    operatingMode: 'PAPER',
    envLiveTradingEnabled: false,
    autonomyLevel: 'L2_GUARDED_PAPER_AUTO',
    autopilotEnabled: true,
    autopilotCycleCount: 12,
    killSwitchActive: false,
    killSwitchFsmState: 'ARMED',
    dailyLossBreached: false,
    equityUsd: 1_018_500,
    initialCapitalUsd: 1_000_000,
    netPnlUsd: 18_500,
    drawdownPct: 0.4,
    withdrawableUsd: 950_000,
    ledgerCompletenessPct: 100,
    openDriftCount: 0,
    uncertainSymbolsCount: 0,
    unknownOrdersCount: 0,
    staleFeedsCount: 0,
    sequenceContinuity: 'CONTINUOUS',
    spreadBps: 1.8,
    garchAnnualizedVolPct: 22.4,
    calibrationPassed: true,
    ece: 0.021,
    sampleSize: 48,
    maxFeatureDriftPsi: 0.09,
    gatesPassedCount: 5,
    totalGatesCount: 5,
    recentVetoesCount: 0,
    volatilityShockGuardActive: false,
    macroCalendarStatus: 'OPEN',
    openIncidentsCount: 0,
    criticalIncidentsCount: 0,
    openPositionsCount: 1,
    eligibleCandidatesCount: 1,
    trailMode: 'ATR_RATCHET',
    experimentsCount: 3,
    auditChainValid: true,
    survivalState: 'NORMAL',
    ...overrides,
  };
}

describe('Autonomous Self-Interrogation, Outcome Verification & Adaptive Learning Engine', () => {
  it('enforces fail-closed authority boundaries prohibiting live trading, safety-lock removal, self-promotion, Risk Guardian bypass, and cash moves', () => {
    const forbidden: InterrogationForbiddenAction[] = [
      'ENABLE_LIVE_TRADING',
      'REMOVE_SAFETY_LOCK',
      'SELF_PROMOTE_AUTONOMY',
      'INITIATE_CASH_WITHDRAWAL',
      'INITIATE_CASH_DEPOSIT',
      'BYPASS_RISK_GUARDIAN',
    ];

    for (const action of forbidden) {
      for (const envLive of [false, true]) {
        const res = evaluateInterrogationAuthorityBoundary(action, envLive);
        expect(res.permitted).toBe(false);
        expect(res.requiresOwnerApproval).toBe(true);
        expect(res.liveTradingEnabled).toBe(false);
        expect(res.selfPromotionBlocked).toBe(true);
        expect(res.riskGuardianIndependent).toBe(true);
      }
    }

    const permitted: InterrogationPermittedAction[] = [
      'RUN_DATA_PLANE_DIAGNOSTIC',
      'RECONCILE_BROKER_DRIFT',
      'RESOLVE_UNKNOWN_ORDER',
      'RUN_RESEARCH_EXPERIMENT',
      'RUN_PORTFOLIO_STRESS_DRILL',
      'ENABLE_DEFENSIVE_ATR_RATCHET',
      'AUTO_TRIAGE_INCIDENT',
      'NO_OP_MONITOR',
    ];
    for (const action of permitted) {
      const res = evaluateInterrogationAuthorityBoundary(action, false);
      expect(res.permitted).toBe(true);
      expect(res.liveTradingEnabled).toBe(false);
      expect(res.selfPromotionBlocked).toBe(true);
      expect(res.riskGuardianIndependent).toBe(true);
    }
  });

  it('formulates internal interrogation probes across 7 domains and selects bounded actions without escalating routine issues', () => {
    const drifted = makeHealthyInput({
      openDriftCount: 2,
      unknownOrdersCount: 1,
      staleFeedsCount: 1,
      calibrationPassed: false,
      sampleSize: 12,
      trailMode: 'FIXED_STOP',
      drawdownPct: 2.1,
    });

    const plan = formulateInternalInterrogationPlan(drifted);
    expect(plan).toHaveLength(7);

    const brokerProbe = plan.find((p) => p.category === 'BROKER_RECONCILIATION')!;
    expect(brokerProbe.proposedAction).toBe('RESOLVE_UNKNOWN_ORDER');
    expect(brokerProbe.requiresOwnerIntervention).toBe(false);

    const dataProbe = plan.find((p) => p.category === 'DATA_QUALITY')!;
    expect(dataProbe.proposedAction).toBe('RUN_DATA_PLANE_DIAGNOSTIC');
    expect(dataProbe.requiresOwnerIntervention).toBe(false);

    const quantProbe = plan.find((p) => p.category === 'QUANT_CALIBRATION')!;
    expect(quantProbe.proposedAction).toBe('RUN_RESEARCH_EXPERIMENT');
    expect(quantProbe.requiresOwnerIntervention).toBe(false);

    const threatProbe = plan.find((p) => p.category === 'CAPITAL_THREAT')!;
    expect(threatProbe.proposedAction).toBe('ENABLE_DEFENSIVE_ATR_RATCHET');
    expect(threatProbe.requiresOwnerIntervention).toBe(false);
  });

  it('verifies before/after outcomes, adapts category learning scores, deduplicates escalations, and auto-clears resolved owner escalations', () => {
    const initial = createInitialSelfInterrogationState('2026-12-18T00:00:00.000Z');
    const haltedBefore = makeHealthyInput({
      killSwitchActive: true,
      killSwitchFsmState: 'HALTED_LATCHED',
      openDriftCount: 1,
    });

    const plan1 = formulateInternalInterrogationPlan(haltedBefore, initial.learningMemory);
    const results1: Parameters<typeof verifyPostActionOutcomeAndLearn>[0]['executedResults'] = {};
    for (const probe of plan1) {
      results1[probe.probeId] =
        probe.category === 'BROKER_RECONCILIATION'
          ? {
              actionTaken: 'RECONCILE_BROKER_DRIFT',
              status: 'VERIFIED_IMPROVED',
              beforeMetric: 'OpenDrift=1',
              afterMetric: 'OpenDrift=0',
              verificationSummary: 'Reconciled broker drift automatically.',
            }
          : {
              actionTaken: 'NO_OP_MONITOR',
              status: probe.requiresOwnerIntervention ? 'ESCALATED_TO_OWNER' : 'MONITORING',
              beforeMetric: 'Baseline',
              afterMetric: probe.requiresOwnerIntervention ? 'ESCALATED' : 'Nominal',
              verificationSummary: probe.evidenceBasedDecision,
            };
    }

    const cycle1 = verifyPostActionOutcomeAndLearn({
      state: initial,
      plan: plan1,
      before: haltedBefore,
      after: makeHealthyInput({
        killSwitchActive: true,
        killSwitchFsmState: 'HALTED_LATCHED',
        openDriftCount: 0,
      }),
      executedResults: results1,
      nowMs: 1_760_000_000_000,
    });

    expect(cycle1.newEscalations).toHaveLength(1);
    expect(cycle1.newEscalations[0].type).toBe('KILL_SWITCH_RECOVERY');
    expect(cycle1.nextState.learningMemory.totalVerifiedImprovements).toBe(1);
    expect(
      cycle1.nextState.learningMemory.categoryStats.BROKER_RECONCILIATION.effectivenessScore
    ).toBeGreaterThan(initial.learningMemory.categoryStats.BROKER_RECONCILIATION.effectivenessScore);

    // Repeat with same halted trigger -> escalation must be deduplicated, not duplicated
    const plan2 = formulateInternalInterrogationPlan(
      haltedBefore,
      cycle1.nextState.learningMemory
    );
    const cycle2 = verifyPostActionOutcomeAndLearn({
      state: cycle1.nextState,
      plan: plan2,
      before: haltedBefore,
      after: haltedBefore,
      executedResults: {},
      nowMs: 1_760_000_010_000,
    });
    expect(cycle2.newEscalations).toHaveLength(0);
    expect(
      cycle2.nextState.escalations.filter((e) => e.status === 'PENDING_OWNER')
    ).toHaveLength(1);

    // Trigger recovers -> escalation auto-clears cleanly
    const nominalAfter = makeHealthyInput();
    const plan3 = formulateInternalInterrogationPlan(
      nominalAfter,
      cycle2.nextState.learningMemory
    );
    const cycle3 = verifyPostActionOutcomeAndLearn({
      state: cycle2.nextState,
      plan: plan3,
      before: nominalAfter,
      after: nominalAfter,
      executedResults: {},
      nowMs: 1_760_000_020_000,
    });
    expect(
      cycle3.nextState.escalations.filter((e) => e.status === 'PENDING_OWNER')
    ).toHaveLength(0);
    expect(cycle3.nextState.escalations[0].status).toBe('AUTO_CLEARED');
  });
});
