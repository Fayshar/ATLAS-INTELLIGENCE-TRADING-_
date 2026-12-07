import { describe, expect, it } from 'vitest';
import {
  HUMAN_INTERVENTION_POLICY,
  evaluateAutonomousApprovalDecision,
} from './autonomousApprovalPolicy.ts';

describe('autonomousApprovalPolicy (CASH_TRANSACTIONS_ONLY)', () => {
  it('blocks synthetic and autonomous actors from deposits and withdrawals', () => {
    for (const domain of ['CASH_DEPOSIT', 'CASH_WITHDRAWAL'] as const) {
      const synthetic = evaluateAutonomousApprovalDecision({
        actionDomain: domain,
        actorId: 'sys:atlas.autonomous',
        actorRole: 'OWNER',
      });
      expect(synthetic.policy).toBe(HUMAN_INTERVENTION_POLICY);
      expect(synthetic.allowed).toBe(false);
      expect(synthetic.humanApprovalRequired).toBe(true);
      expect(synthetic.statusCode).toBe(403);
      expect(synthetic.errorCode).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');

      const flagged = evaluateAutonomousApprovalDecision({
        actionDomain: domain,
        actorId: 'owner@example.com',
        actorRole: 'OWNER',
        requestOrigin: 'AUTONOMOUS_AGENT',
      });
      expect(flagged.allowed).toBe(false);
      expect(flagged.errorCode).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');

      const autoFlag = evaluateAutonomousApprovalDecision({
        actionDomain: domain,
        actorId: 'owner@example.com',
        actorRole: 'OWNER',
        autonomousApproval: true,
      });
      expect(autoFlag.allowed).toBe(false);
      expect(autoFlag.errorCode).toBe('CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL');
    }
  });

  it('permits authenticated human operators for deposits and withdrawals', () => {
    const dep = evaluateAutonomousApprovalDecision({
      actionDomain: 'CASH_DEPOSIT',
      actorId: 'fayshar0092@gmail.com',
      actorRole: 'OWNER',
    });
    expect(dep.allowed).toBe(true);
    expect(dep.humanApprovalRequired).toBe(true);
    expect(dep.statusCode).toBe(200);
  });

  it('permits autonomous non-cash paper & operational domains', () => {
    const domains = [
      'LEVEL_PROGRESSION_PAPER',
      'L1_COPILOT_EXECUTION',
      'AACI_COMMAND_PROPOSAL',
      'AACI_RECOMMENDATION',
      'OPERATIONAL_RUNBOOK',
      'STRATEGY_PAPER_PROMOTION',
    ] as const;

    for (const domain of domains) {
      const decision = evaluateAutonomousApprovalDecision({
        actionDomain: domain,
        actorId: 'sys:atlas.autonomous',
        actorRole: 'AUTONOMOUS_AGENT',
        requestOrigin: 'AUTONOMOUS_AGENT',
      });
      expect(decision.allowed).toBe(true);
      expect(decision.humanApprovalRequired).toBe(false);
      expect(decision.statusCode).toBe(200);
    }
  });

  it('keeps L3+ live trading locked when ATLAS_LIVE_TRADING_ENABLED is false', () => {
    const liveAttempt = evaluateAutonomousApprovalDecision({
      actionDomain: 'LIVE_CAPITAL_TRADE',
      actorId: 'fayshar0092@gmail.com',
      actorRole: 'OWNER',
      targetAutonomyLevel: 'L3_SUPERVISED_LIVE',
      envLiveTradingEnabled: false,
    });
    expect(liveAttempt.allowed).toBe(false);
    expect(liveAttempt.errorCode).toBe('LIVE_TRADING_LOCKED_BY_ENV');
  });
});
