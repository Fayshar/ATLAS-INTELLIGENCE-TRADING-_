import type { ThreatDetectionEngine } from '../monitoring/ThreatDetectionEngine.ts';
import type { ThreatContainment } from '../response/ThreatContainment.ts';

const RESPONSE_SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'PRIVATE_KEY_PEM', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: 'GEMINI_OR_GOOGLE_KEY', regex: /AIza[0-9A-Za-z\-_]{25,}/ },
  { label: 'OPENAI_STYLE_KEY', regex: /sk-[0-9A-Za-z]{20,}/ },
];

export class DataExfiltrationDetector {
  private readonly exportWindowByActor = new Map<string, number[]>();
  private readonly hourlyLimit: number;

  constructor(
    private readonly threatDetection?: ThreatDetectionEngine,
    private readonly containment?: ThreatContainment,
    hourlyLimit = 25
  ) {
    this.hourlyLimit = hourlyLimit;
  }

  public checkBulkExport(params: {
    actorIdentity: string;
    resource: string;
    recordCount: number;
  }): { allowed: boolean; reasonCode: string } {
    const now = Date.now();
    const oneHourAgo = now - 3_600_000;
    const prev = (this.exportWindowByActor.get(params.actorIdentity) ?? []).filter(
      (t) => t > oneHourAgo
    );

    if (prev.length >= this.hourlyLimit || params.recordCount > 10_000) {
      const det = this.threatDetection?.ingestEvent({
        category: 'DATA_EXFILTRATION',
        severity: 'HIGH',
        actorIdentity: params.actorIdentity,
        targetResource: params.resource,
        reasonCode: 'BULK_DATA_EXFILTRATION_THRESHOLD',
        summary: `Bulk export blocked (${prev.length} exports/hr, ${params.recordCount} rows) on ${params.resource}`,
        verifiedSignal: true,
      });
      if (det && this.containment) {
        this.containment.applyProportionateResponse(det);
      }
      return { allowed: false, reasonCode: 'DATA_EXFILTRATION_EXPORT_BLOCKED' };
    }

    prev.push(now);
    this.exportWindowByActor.set(params.actorIdentity, prev);
    return { allowed: true, reasonCode: 'EXPORT_WITHIN_QUOTA' };
  }

  public inspectOutboundPayloadForSecrets(payloadText: string): {
    safe: boolean;
    leakedTypes: string[];
  } {
    const leakedTypes: string[] = [];
    for (const rule of RESPONSE_SECRET_PATTERNS) {
      if (rule.regex.test(payloadText)) {
        leakedTypes.push(rule.label);
      }
    }
    return {
      safe: leakedTypes.length === 0,
      leakedTypes,
    };
  }
}
