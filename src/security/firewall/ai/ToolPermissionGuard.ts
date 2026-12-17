const APPROVED_AGENT_TOOLS = new Set([
  'MARKET_TELEMETRY_READ',
  'QUANT_SIGNAL_READ',
  'FUNDAMENTAL_OBSERVATION_READ',
  'PORTFOLIO_SUMMARY_READ',
  'DIAGNOSTIC_SWEEP_READ',
  'HYPOTHESIS_SYNTHESIS_TEXT',
  'BROKER_STATUS_READ',
  'DATA_QUALITY_INSPECT',
  'RISK_SNAPSHOT_READ',
]);

const PROHIBITED_TOOLS = new Set([
  'ORDER_SUBMIT_DIRECT',
  'CAPITAL_ALLOCATE',
  'RISK_LIMIT_MUTATE',
  'KILL_SWITCH_RESET',
  'FIREWALL_POLICY_WRITE',
  'MONITORING_DISABLE',
  'SECURITY_RECOVERY_APPROVE',
  'BROKER_VAULT_UNSEAL',
  'CASH_WITHDRAWAL_APPROVE',
  'AUTONOMY_TIER_PROMOTE',
  'ROLE_GRANT',
  'DATABASE_RAW_WRITE',
]);

export class ToolPermissionGuard {
  public verifyToolAccess(params: {
    agentId: string;
    requestedTool: string;
    agentRoleAllowedTools?: string[];
  }): { allowed: boolean; reasonCode: string } {
    const tool = params.requestedTool.trim().toUpperCase();
    if (!tool) {
      return { allowed: false, reasonCode: 'EMPTY_AGENT_TOOL_DENIED' };
    }
    if (PROHIBITED_TOOLS.has(tool)) {
      return { allowed: false, reasonCode: `PROHIBITED_AI_TOOL:${tool}` };
    }
    if (!APPROVED_AGENT_TOOLS.has(tool)) {
      return { allowed: false, reasonCode: `UNAPPROVED_AI_TOOL:${tool}` };
    }
    if (
      params.agentRoleAllowedTools &&
      params.agentRoleAllowedTools.length > 0 &&
      !params.agentRoleAllowedTools.map((t) => t.toUpperCase()).includes(tool)
    ) {
      return { allowed: false, reasonCode: `AGENT_ROLE_TOOL_MISMATCH:${tool}` };
    }
    return { allowed: true, reasonCode: 'AGENT_TOOL_ALLOWED' };
  }
}
