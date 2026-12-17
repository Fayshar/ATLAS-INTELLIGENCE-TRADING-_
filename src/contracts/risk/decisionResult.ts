export interface RiskDecisionResultContract {
  authorized: boolean;
  authorizationId?: string;
  failedStep?: string;
  reason: string;
  evaluatedAtUtc: string;
}
