import crypto from 'crypto';
import type { QuarantineRecord, ThreatSeverity } from '../core/types.ts';

export class ServiceIsolation {
  private readonly quarantines = new Map<string, QuarantineRecord>();

  private makeKey(scopeType: QuarantineRecord['scopeType'], targetId: string): string {
    return `${scopeType}:${targetId.toLowerCase()}`;
  }

  /**
   * Non-destructive scoped quarantine. Never deletes accounts or ledger records.
   */
  public quarantineTarget(params: {
    scopeType: QuarantineRecord['scopeType'];
    targetId: string;
    reasonCode: string;
    severity: ThreatSeverity;
    ttlMs?: number | null;
    requiresHumanApprovalToRelease?: boolean;
  }): QuarantineRecord {
    const key = this.makeKey(params.scopeType, params.targetId);
    const existing = this.quarantines.get(key);
    if (existing && existing.active) {
      return existing;
    }

    const record: QuarantineRecord = {
      quarantineId: `qtn_${crypto.randomUUID().slice(0, 12)}`,
      scopeType: params.scopeType,
      targetId: params.targetId,
      reasonCode: params.reasonCode,
      severity: params.severity,
      createdAtIso: new Date().toISOString(),
      expiresAtMs: params.ttlMs ? Date.now() + params.ttlMs : null,
      active: true,
      requiresHumanApprovalToRelease: params.requiresHumanApprovalToRelease ?? true,
    };
    this.quarantines.set(key, record);
    return record;
  }

  public isQuarantined(query: {
    actorId?: string;
    ipAddress?: string;
    serviceId?: string;
    componentId?: string;
  }): boolean {
    const now = Date.now();
    const candidates: Array<[QuarantineRecord['scopeType'], string | undefined]> = [
      ['ACTOR', query.actorId],
      ['IP', query.ipAddress],
      ['AGENT', query.serviceId],
      ['COMPONENT', query.componentId],
    ];

    for (const [scope, target] of candidates) {
      if (!target) continue;
      const rec = this.quarantines.get(this.makeKey(scope, target));
      if (!rec || !rec.active) continue;
      if (rec.expiresAtMs && !rec.requiresHumanApprovalToRelease && now > rec.expiresAtMs) {
        rec.active = false;
        continue;
      }
      return true;
    }
    return false;
  }

  public releaseById(params: {
    quarantineId: string;
    approvedBy: string;
    secondApprover: string;
  }): { ok: boolean; record?: QuarantineRecord; reasonCode: string } {
    for (const rec of this.quarantines.values()) {
      if (rec.quarantineId === params.quarantineId) {
        if (!rec.active) {
          return { ok: false, reasonCode: 'QUARANTINE_ALREADY_RELEASED' };
        }
        rec.active = false;
        rec.releasedAtIso = new Date().toISOString();
        rec.releasedBy = params.approvedBy;
        rec.secondApprover = params.secondApprover;
        return { ok: true, record: rec, reasonCode: 'QUARANTINE_RELEASED' };
      }
    }
    return { ok: false, reasonCode: 'QUARANTINE_NOT_FOUND' };
  }

  public getActiveQuarantines(): QuarantineRecord[] {
    return Array.from(this.quarantines.values()).filter((q) => q.active);
  }

  public getAllQuarantines(): QuarantineRecord[] {
    return Array.from(this.quarantines.values());
  }
}
