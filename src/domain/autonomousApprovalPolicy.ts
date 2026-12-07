// Pure Domain Layer — Zero I/O, Zero Framework Dependencies
import type { AutonomyLevel } from './masGovernance.ts';
import { isLiveAutonomyLevel, isSyntheticSystemActor } from './cloudAutonomyEngine.ts';

export type HumanInterventionPolicy = 'CASH_TRANSACTIONS_ONLY';

export const HUMAN_INTERVENTION_POLICY: HumanInterventionPolicy = 'CASH_TRANSACTIONS_ONLY';

export type AutonomyApprovalDomain =
  | 'CASH_DEPOSIT'
  | 'CASH_WITHDRAWAL'
  | 'LEVEL_PROGRESSION_PAPER'
  | 'L1_COPILOT_EXECUTION'
  | 'AACI_COMMAND_PROPOSAL'
  | 'AACI_RECOMMENDATION'
  | 'OPERATIONAL_RUNBOOK'
  | 'STRATEGY_PAPER_PROMOTION'
  | 'LIVE_CAPITAL_TRADE';

export interface AutonomousApprovalEvaluationInput {
  actionDomain: AutonomyApprovalDomain;
  actorId: string;
  actorRole: string;
  requestOrigin?: string;
  autonomousApproval?: boolean;
  targetAutonomyLevel?: AutonomyLevel;
  envLiveTradingEnabled?: boolean;
}

export interface AutonomousApprovalDecision {
  policy: HumanInterventionPolicy;
  actionDomain: AutonomyApprovalDomain;
  allowed: boolean;
  humanApprovalRequired: boolean;
  statusCode: 200 | 403;
  errorCode: string | null;
  reason: string;
}

const HUMAN_CASH_ALLOWED_ROLES = new Set<string>([
  'OWNER',
  'MASTER_ADMIN',
  'ADMIN',
  'TRADER',
  'RISK_OFFICER',
]);

export function evaluateAutonomousApprovalDecision(
  input: AutonomousApprovalEvaluationInput
): AutonomousApprovalDecision {
  const actorId = (input.actorId ?? '').trim();
  const actorRole = (input.actorRole ?? '').trim().toUpperCase();
  const origin = (input.requestOrigin ?? '').trim().toUpperCase();
  const isSyntheticOrAutonomousActor =
    isSyntheticSystemActor(actorId) ||
    actorRole === 'AUTONOMOUS_AGENT' ||
    origin === 'AUTONOMOUS_AGENT' ||
    input.autonomousApproval === true;

  if (input.actionDomain === 'CASH_DEPOSIT' || input.actionDomain === 'CASH_WITHDRAWAL') {
    if (isSyntheticOrAutonomousActor) {
      return {
        policy: HUMAN_INTERVENTION_POLICY,
        actionDomain: input.actionDomain,
        allowed: false,
        humanApprovalRequired: true,
        statusCode: 403,
        errorCode: 'CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL',
        reason: `Policy ${HUMAN_INTERVENTION_POLICY}: Autonomous agents and synthetic actors are strictly prohibited from initiating or approving ${input.actionDomain}. Explicit human operator approval is mandatory.`,
      };
    }

    if (!actorId || !HUMAN_CASH_ALLOWED_ROLES.has(actorRole)) {
      return {
        policy: HUMAN_INTERVENTION_POLICY,
        actionDomain: input.actionDomain,
        allowed: false,
        humanApprovalRequired: true,
        statusCode: 403,
        errorCode: 'FORBIDDEN_ROLE',
        reason: `Role ${actorRole || 'UNKNOWN'} lacks human treasury settlement authority for ${input.actionDomain}.`,
      };
    }

    return {
      policy: HUMAN_INTERVENTION_POLICY,
      actionDomain: input.actionDomain,
      allowed: true,
      humanApprovalRequired: true,
      statusCode: 200,
      errorCode: null,
      reason: `Human operator ${actorId} (${actorRole}) authorized for ${input.actionDomain}.`,
    };
  }

  const targetsLiveLevel =
    Boolean(input.targetAutonomyLevel && isLiveAutonomyLevel(input.targetAutonomyLevel)) ||
    input.actionDomain === 'LIVE_CAPITAL_TRADE';

  if (targetsLiveLevel) {
    if (!input.envLiveTradingEnabled) {
      return {
        policy: HUMAN_INTERVENTION_POLICY,
        actionDomain: input.actionDomain,
        allowed: false,
        humanApprovalRequired: true,
        statusCode: 403,
        errorCode: 'LIVE_TRADING_LOCKED_BY_ENV',
        reason:
          'Server safety lock active (ATLAS_LIVE_TRADING_ENABLED !== "true"): L3+ live capital operations remain blocked.',
      };
    }

    if (isSyntheticOrAutonomousActor) {
      return {
        policy: HUMAN_INTERVENTION_POLICY,
        actionDomain: input.actionDomain,
        allowed: false,
        humanApprovalRequired: true,
        statusCode: 403,
        errorCode: 'SYNTHETIC_ACTOR_PROHIBITED',
        reason:
          'Synthetic system actors cannot promote or execute live capital actions without human MFA sign-off.',
      };
    }
  }

  return {
    policy: HUMAN_INTERVENTION_POLICY,
    actionDomain: input.actionDomain,
    allowed: true,
    humanApprovalRequired: false,
    statusCode: 200,
    errorCode: null,
    reason: `Policy ${HUMAN_INTERVENTION_POLICY}: Autonomous non-cash approval permitted for ${input.actionDomain}.`,
  };
}
