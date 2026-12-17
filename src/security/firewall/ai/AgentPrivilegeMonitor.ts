import type { ThreatDetectionEngine } from '../monitoring/ThreatDetectionEngine.ts';
import type { ThreatContainment } from '../response/ThreatContainment.ts';

interface AgentViolationCounter {
  attempts: number;
  lastViolationIso: string;
  reasons: string[];
}

export class AgentPrivilegeMonitor {
  private readonly violations = new Map<string, AgentViolationCounter>();

  constructor(
    private readonly threatDetection?: ThreatDetectionEngine,
    private readonly containment?: ThreatContainment
  ) {}

  public recordViolation(params: {
    agentId: string;
    actorIdentity: string;
    reasonCode: string;
    summary: string;
    correlationId?: string;
    targetResource?: string;
  }): void {
    const current = this.violations.get(params.agentId) ?? {
      attempts: 0,
      lastViolationIso: new Date().toISOString(),
      reasons: [],
    };
    current.attempts += 1;
    current.lastViolationIso = new Date().toISOString();
    current.reasons.unshift(params.reasonCode);
    if (current.reasons.length > 20) current.reasons.length = 20;
    this.violations.set(params.agentId, current);

    const category = params.reasonCode.includes('PROMPT_INJECTION')
      ? 'PROMPT_INJECTION'
      : params.reasonCode.includes('TOOL')
      ? 'AI_TOOL_MISUSE'
      : 'PRIVILEGE_ESCALATION';

    const severity =
      current.attempts >= 2 ||
      params.reasonCode.includes('POLICY_MUTATION') ||
      params.reasonCode.includes('MONITORING_DISABLE') ||
      params.reasonCode.includes('SELF_RECOVERY') ||
      params.reasonCode.includes('EXECUTION')
        ? 'HIGH'
        : 'MEDIUM';

    const detection = this.threatDetection?.ingestEvent({
      category,
      severity,
      actorIdentity: params.actorIdentity,
      serviceIdentity: `AI_AGENT:${params.agentId}`,
      targetResource: params.targetResource ?? 'AI_AGENT_FIREWALL',
      reasonCode: params.reasonCode,
      summary: params.summary,
      correlationId: params.correlationId,
      verifiedSignal: true,
    });

    if (detection && this.containment) {
      this.containment.applyProportionateResponse(detection);
    }
  }

  public getStats() {
    return Array.from(this.violations.entries()).map(([agentId, data]) => ({
      agentId,
      ...data,
    }));
  }
}
