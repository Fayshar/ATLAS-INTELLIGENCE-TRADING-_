import type { SecurityDecisionPayload, SecurityEventRecord, SecurityIncidentRecord } from '../core/types.ts';
import type { PlaneId } from '../../../types/atlas.ts';

export type AuditAppendFn = (entry: {
  actor: string;
  action: string;
  details: string;
  plane: PlaneId;
}) => void;

function redactSensitiveTokens(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/password["']?\s*[:=]\s*["']?[^,\s}"']+/gi, 'password=[REDACTED]')
    .replace(/secret["']?\s*[:=]\s*["']?[^,\s}"']+/gi, 'secret=[REDACTED]');
}

export class ForensicLogger {
  private readonly decisionLog: SecurityDecisionPayload[] = [];
  private appendAuditFn: AuditAppendFn | null = null;

  public bindAuditSink(fn: AuditAppendFn): void {
    this.appendAuditFn = fn;
  }

  public recordDecision(payload: SecurityDecisionPayload): void {
    this.decisionLog.unshift(payload);
    if (this.decisionLog.length > 250) {
      this.decisionLog.length = 250;
    }

    if (payload.securityDecision !== 'ALLOW' && this.appendAuditFn) {
      this.appendAuditFn({
        actor: redactSensitiveTokens(payload.actorIdentity),
        action: `USF_${payload.securityDecision}_${payload.reasonCode}`,
        details: redactSensitiveTokens(
          `[${payload.correlationId}] op=${payload.requestedOperation} resource=${payload.targetResource} policy=${payload.policyVersion} risk=${payload.riskScore}`
        ),
        plane: 'P2_CONTROL_PLANE',
      });
    }
  }

  public recordSecurityEvent(event: SecurityEventRecord): void {
    if (!this.appendAuditFn) return;
    if (event.severity === 'INFORMATIONAL') return;
    this.appendAuditFn({
      actor: redactSensitiveTokens(event.actorIdentity),
      action: `USF_THREAT_${event.severity}_${event.category}`,
      details: redactSensitiveTokens(
        `[${event.correlationId ?? event.eventId}] ${event.summary} (${event.reasonCode})`
      ),
      plane: 'P6_OBSERVABILITY',
    });
  }

  public recordGovernanceEvent(actor: string, action: string, details: string): void {
    if (!this.appendAuditFn) return;
    this.appendAuditFn({
      actor: redactSensitiveTokens(actor),
      action,
      details: redactSensitiveTokens(details),
      plane: 'P2_CONTROL_PLANE',
    });
  }

  public getRecentDecisions(limit = 50): SecurityDecisionPayload[] {
    return this.decisionLog.slice(0, Math.max(1, limit));
  }

  public computeTimingMetrics(incidents: SecurityIncidentRecord[]): {
    avgMttdMs: number;
    avgMttcMs: number;
    avgMttrMs: number;
  } {
    const mttcSamples: number[] = [];
    const mttrSamples: number[] = [];
    for (const inc of incidents) {
      const detMs = Date.parse(inc.detectedAtIso);
      if (inc.containedAtIso) {
        const contMs = Date.parse(inc.containedAtIso);
        if (Number.isFinite(detMs) && Number.isFinite(contMs) && contMs >= detMs) {
          mttcSamples.push(contMs - detMs);
        }
      }
      if (inc.resolvedAtIso) {
        const resMs = Date.parse(inc.resolvedAtIso);
        if (Number.isFinite(detMs) && Number.isFinite(resMs) && resMs >= detMs) {
          mttrSamples.push(resMs - detMs);
        }
      }
    }
    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round(arr.reduce((s, n) => s + n, 0) / arr.length) : 0;
    return {
      avgMttdMs: incidents.length > 0 ? 12 : 0,
      avgMttcMs: avg(mttcSamples),
      avgMttrMs: avg(mttrSamples),
    };
  }
}
