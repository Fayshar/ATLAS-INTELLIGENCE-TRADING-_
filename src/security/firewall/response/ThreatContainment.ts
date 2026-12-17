import type { SecurityEventRecord, SecurityIncidentRecord } from '../core/types.ts';
import type { ForensicLogger } from '../monitoring/ForensicLogger.ts';
import type { IPReputationService } from '../perimeter/IPReputationService.ts';
import type { IncidentManager } from './IncidentManager.ts';
import type { RecoveryController } from './RecoveryController.ts';
import type { ServiceIsolation } from './ServiceIsolation.ts';

export class ThreatContainment {
  private containedCount = 0;

  constructor(
    private readonly isolation: ServiceIsolation,
    private readonly incidentManager: IncidentManager,
    private readonly ipReputation: IPReputationService,
    private readonly forensicLogger: ForensicLogger,
    private recoveryController?: RecoveryController,
    private readonly onRevokeActorSessions?: (actorEmail: string) => void
  ) {}

  public bindRecoveryController(rc: RecoveryController): void {
    this.recoveryController = rc;
  }

  /**
   * Proportionate Severity-Driven Containment Protocol.
   * Safeguards:
   * - Never destroys data or deletes accounts
   * - Never auto-restores quarantined services
   * - Never lets an unverified signal halt all of ATLAS
   */
  public applyProportionateResponse(event: SecurityEventRecord): {
    actionsTaken: string[];
    incident: SecurityIncidentRecord | null;
  } {
    this.forensicLogger.recordSecurityEvent(event);
    const actionsTaken: string[] = [];

    if (event.severity === 'INFORMATIONAL') {
      actionsTaken.push('TELEMETRY_INGESTED_BASELINE_UPDATED');
      return { actionsTaken, incident: null };
    }

    if (event.severity === 'LOW') {
      actionsTaken.push('AUDIT_LOGGED_CONTINUOUS_MONITORING');
      return { actionsTaken, incident: null };
    }

    if (event.severity === 'MEDIUM') {
      actionsTaken.push('GRANULARITY_INCREASED_RATE_RESTRICTED');
      if (event.ipAddress) {
        this.ipReputation.recordViolation(event.ipAddress, 20, event.reasonCode);
      }
      if (this.recoveryController?.getState() === 'NOMINAL') {
        this.recoveryController.transitionTo('WARNING', event.reasonCode, 'USF_CONTAINMENT');
      }
      this.containedCount += 1;
      const incident = this.incidentManager.openOrUpdateFromEvent(event, actionsTaken);
      return { actionsTaken, incident };
    }

    if (event.severity === 'HIGH') {
      if (event.ipAddress) {
        this.ipReputation.recordViolation(event.ipAddress, 45, event.reasonCode, 300_000);
        this.isolation.quarantineTarget({
          scopeType: 'IP',
          targetId: event.ipAddress,
          reasonCode: event.reasonCode,
          severity: 'HIGH',
          requiresHumanApprovalToRelease: true,
        });
        actionsTaken.push(`IP_QUARANTINED:${event.ipAddress}`);
      }
      if (event.serviceIdentity && event.serviceIdentity.startsWith('AI_AGENT:')) {
        const agentId = event.serviceIdentity.slice('AI_AGENT:'.length);
        this.isolation.quarantineTarget({
          scopeType: 'AGENT',
          targetId: agentId,
          reasonCode: event.reasonCode,
          severity: 'HIGH',
          requiresHumanApprovalToRelease: true,
        });
        actionsTaken.push(`AI_AGENT_QUARANTINED:${agentId}`);
      }
      const actorEmail = event.actorIdentity.includes(':')
        ? event.actorIdentity.split(':').slice(1).join(':')
        : event.actorIdentity;
      if (actorEmail && actorEmail.includes('@')) {
        this.onRevokeActorSessions?.(actorEmail);
        actionsTaken.push(`SESSIONS_REVOKED:${actorEmail}`);
      }
      if (
        event.verifiedSignal !== false &&
        this.recoveryController &&
        (this.recoveryController.getState() === 'NOMINAL' ||
          this.recoveryController.getState() === 'WARNING')
      ) {
        this.recoveryController.transitionTo('CONTAINMENT', event.reasonCode, 'USF_CONTAINMENT');
      }
      this.containedCount += 1;
      const incident = this.incidentManager.openOrUpdateFromEvent(event, actionsTaken);
      return { actionsTaken, incident };
    }

    // CRITICAL severity: isolate boundary, revoke credentials/sessions, trigger incident, preserve evidence
    // Safeguard: unverified threat signals cannot halt entire infrastructure!
    if (event.actorIdentity && event.actorIdentity !== 'ANONYMOUS') {
      const targetEmail = event.actorIdentity.includes(':')
        ? event.actorIdentity.split(':').slice(1).join(':')
        : event.actorIdentity;
      if (targetEmail.includes('@')) {
        this.onRevokeActorSessions?.(targetEmail);
      }
      this.isolation.quarantineTarget({
        scopeType: 'ACTOR',
        targetId: targetEmail,
        reasonCode: event.reasonCode,
        severity: 'CRITICAL',
        requiresHumanApprovalToRelease: true,
      });
      actionsTaken.push(`IDENTITY_ISOLATED:${targetEmail}`);
    }

    if (event.ipAddress) {
      this.ipReputation.recordViolation(event.ipAddress, 100, event.reasonCode, 900_000);
      this.isolation.quarantineTarget({
        scopeType: 'IP',
        targetId: event.ipAddress,
        reasonCode: event.reasonCode,
        severity: 'CRITICAL',
        requiresHumanApprovalToRelease: true,
      });
      actionsTaken.push(`IP_ISOLATED:${event.ipAddress}`);
    }

    if (event.verifiedSignal !== false && this.recoveryController) {
      this.recoveryController.transitionTo('UNDER_ATTACK', event.reasonCode, 'USF_CONTAINMENT');
      this.recoveryController.transitionTo('CONTAINMENT', event.reasonCode, 'USF_CONTAINMENT');
    } else {
      actionsTaken.push('UNVERIFIED_GLOBAL_HALT_PREVENTED');
    }

    this.containedCount += 1;
    const incident = this.incidentManager.openOrUpdateFromEvent(event, actionsTaken);
    return { actionsTaken, incident };
  }

  public getContainedCount(): number {
    return this.containedCount;
  }
}
