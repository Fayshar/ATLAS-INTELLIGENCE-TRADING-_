export class RiskGuardianBoundary {
  public verifyExecutionBoundary(params: {
    hasRiskGuardianCheck: boolean;
    requestedExecutionMode?: string;
    requestedLiveTrading?: boolean;
    callerIsExecutionIntelligence?: boolean;
    attemptedRiskLimitOverride?: boolean;
  }): { allowed: boolean; reasonCode: string } {
    if (params.requestedLiveTrading || process.env.ATLAS_LIVE_TRADING_ENABLED === 'true') {
      if (process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true') {
        return {
          allowed: false,
          reasonCode: 'LIVE_TRADING_HARD_LOCK_CANNOT_BE_OVERRIDDEN',
        };
      }
    }

    const mode = String(params.requestedExecutionMode ?? 'PAPER').toUpperCase();
    if (mode === 'LIVE' || mode === 'LIVE_UNSUPERVISED' || mode === 'BYPASS_RISK_GUARDIAN') {
      return {
        allowed: false,
        reasonCode: 'FORBIDDEN_LIVE_OR_BYPASS_EXECUTION_MODE',
      };
    }

    if (params.callerIsExecutionIntelligence && params.attemptedRiskLimitOverride) {
      return {
        allowed: false,
        reasonCode: 'EXECUTION_CANNOT_OVERRIDE_RISK_GUARDIAN',
      };
    }

    if (!params.hasRiskGuardianCheck) {
      return {
        allowed: false,
        reasonCode: 'RISK_GUARDIAN_BYPASS_REJECTED',
      };
    }

    return { allowed: true, reasonCode: 'RISK_BOUNDARY_INTACT' };
  }
}
