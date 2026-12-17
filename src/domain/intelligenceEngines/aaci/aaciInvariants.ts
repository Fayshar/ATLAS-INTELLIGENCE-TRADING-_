export const AACI_SUPERVISOR_INVARIANTS = {
  ADVISORY_ONLY: true,
  RISK_GUARDIAN_MUTATION_PROHIBITED: true,
  CANNOT_UNLOCK_LIVE_TRADING: true,
  CASH_TRANSACTIONS_HUMAN_ONLY: true,
} as const;

export function assertAaciAdvisoryPosture(flags: {
  advisoryOnly: boolean;
  riskMutationProhibited: boolean;
}): { valid: boolean; reason?: string } {
  if (!flags.advisoryOnly || !flags.riskMutationProhibited) {
    return {
      valid: false,
      reason: 'AACI supervisory briefings must remain strictly advisory-only without Risk Guardian mutation rights.',
    };
  }
  return { valid: true };
}
