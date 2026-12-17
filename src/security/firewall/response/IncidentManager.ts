import crypto from 'crypto';
import type { SecurityEventRecord, SecurityIncidentRecord } from '../core/types.ts';

export class IncidentManager {
  private readonly incidents: SecurityIncidentRecord[] = [];

  public openOrUpdateFromEvent(
    event: SecurityEventRecord,
    containmentActions: string[]
  ): SecurityIncidentRecord {
    const existing = this.incidents.find(
      (i) =>
        i.status !== 'RESOLVED' &&
        i.category === event.category &&
        i.actorIdentity === event.actorIdentity &&
        i.targetResource === event.targetResource
    );

    if (existing) {
      existing.evidenceReferences = Array.from(
        new Set([...existing.evidenceReferences, event.eventId])
      ).slice(0, 30);
      existing.containmentActions = Array.from(
        new Set([...existing.containmentActions, ...containmentActions])
      );
      if (!existing.containedAtIso && containmentActions.length > 0) {
        existing.containedAtIso = new Date().toISOString();
        existing.status = 'CONTAINED';
      }
      return existing;
    }

    const nowIso = new Date().toISOString();
    const inc: SecurityIncidentRecord = {
      incidentId: `inc_${crypto.randomUUID().slice(0, 12)}`,
      category: event.category,
      severity: event.severity,
      status: containmentActions.length > 0 ? 'CONTAINED' : 'OPEN',
      actorIdentity: event.actorIdentity,
      targetResource: event.targetResource,
      summary: event.summary,
      detectedAtIso: event.timestamp,
      containedAtIso: containmentActions.length > 0 ? nowIso : undefined,
      evidenceReferences: [event.eventId],
      correlationId: event.correlationId ?? event.eventId,
      containmentActions,
    };

    this.incidents.unshift(inc);
    if (this.incidents.length > 200) {
      this.incidents.length = 200;
    }
    return inc;
  }

  public resolveOpenIncidents(actorEmail: string): number {
    let resolved = 0;
    const nowIso = new Date().toISOString();
    for (const inc of this.incidents) {
      if (inc.status !== 'RESOLVED') {
        inc.status = 'RESOLVED';
        inc.resolvedAtIso = nowIso;
        inc.containmentActions.push(`HUMAN_RECOVERY_APPROVED_BY:${actorEmail}`);
        resolved += 1;
      }
    }
    return resolved;
  }

  public getIncidents(): SecurityIncidentRecord[] {
    return [...this.incidents];
  }

  public getOpenIncidents(): SecurityIncidentRecord[] {
    return this.incidents.filter((i) => i.status !== 'RESOLVED');
  }
}
