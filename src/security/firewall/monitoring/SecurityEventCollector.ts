import crypto from 'crypto';
import type { SecurityEventInput, SecurityEventRecord, ThreatSeverity } from '../core/types.ts';

const RISK_POINTS_BY_SEVERITY: Record<ThreatSeverity, number> = {
  INFORMATIONAL: 2,
  LOW: 10,
  MEDIUM: 30,
  HIGH: 65,
  CRITICAL: 95,
};

function scrubSecretStrings(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PEM]');
}

export class SecurityEventCollector {
  private readonly events: SecurityEventRecord[] = [];
  private readonly countsByCategory: Record<string, number> = {};

  public collect(input: SecurityEventInput): SecurityEventRecord {
    const record: SecurityEventRecord = {
      ...input,
      summary: scrubSecretStrings(input.summary),
      eventId: `usfevt_${crypto.randomUUID().slice(0, 12)}`,
      timestamp: new Date().toISOString(),
      riskPoints: RISK_POINTS_BY_SEVERITY[input.severity] ?? 10,
    };
    this.events.unshift(record);
    if (this.events.length > 500) {
      this.events.length = 500;
    }
    this.countsByCategory[input.category] = (this.countsByCategory[input.category] ?? 0) + 1;
    return record;
  }

  public getRecentEvents(limit = 50): SecurityEventRecord[] {
    return this.events.slice(0, Math.max(1, limit));
  }

  public getCountsByCategory(): Record<string, number> {
    return { ...this.countsByCategory };
  }

  public getTotalCount(): number {
    return Object.values(this.countsByCategory).reduce((s, n) => s + n, 0);
  }
}
