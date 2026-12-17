import crypto from 'crypto';
import { enforceSeparationOfDuties } from '../../../domain/authSecurity.ts';
import type { AuthenticatedPrincipal } from '../../../lib/serverAuth.ts';
import type { SystemSecurityState } from '../core/types.ts';
import type { ForensicLogger } from '../monitoring/ForensicLogger.ts';
import type { IncidentManager } from './IncidentManager.ts';
import type { ServiceIsolation } from './ServiceIsolation.ts';

export interface SecurityStateTransition {
  from: SystemSecurityState;
  to: SystemSecurityState;
  reasonCode: string;
  actor: string;
  atIso: string;
}

export interface PendingRecoveryRequest {
  recoveryRequestId: string;
  targetState: SystemSecurityState;
  reason: string;
  requestedByEmail: string;
  requestedByRole: string;
  requestedAtIso: string;
  quarantineIdToRelease?: string;
  status: 'PENDING_SECOND_APPROVER' | 'APPROVED' | 'REJECTED';
  approvedByEmail?: string;
  completedAtIso?: string;
}

const ALLOWED_HUMAN_RECOVERY_ROLES = new Set(['OWNER', 'MASTER_ADMIN', 'RISK_OFFICER']);

export class RecoveryController {
  private currentState: SystemSecurityState = 'NOMINAL';
  private readonly transitions: SecurityStateTransition[] = [];
  private readonly pendingRecoveries = new Map<string, PendingRecoveryRequest>();

  constructor(
    private readonly isolation: ServiceIsolation,
    private readonly incidentManager: IncidentManager,
    private readonly forensicLogger: ForensicLogger
  ) {}

  public getState(): SystemSecurityState {
    return this.currentState;
  }

  public getTransitions(): SecurityStateTransition[] {
    return [...this.transitions];
  }

  public getPendingRecoveries(): PendingRecoveryRequest[] {
    return Array.from(this.pendingRecoveries.values());
  }

  public transitionTo(
    nextState: SystemSecurityState,
    reasonCode: string,
    actor: string
  ): void {
    if (this.currentState === nextState) return;
    const entry: SecurityStateTransition = {
      from: this.currentState,
      to: nextState,
      reasonCode,
      actor,
      atIso: new Date().toISOString(),
    };
    this.currentState = nextState;
    this.transitions.unshift(entry);
    if (this.transitions.length > 100) this.transitions.length = 100;
    this.forensicLogger.recordGovernanceEvent(
      actor,
      `USF_SECURITY_STATE_${nextState}`,
      `${entry.from} -> ${entry.to} (${reasonCode})`
    );
  }

  /**
   * Step 1 of human dual-control recovery: Propose recovery or quarantine release.
   * Explicitly forbids AI agents and autonomous actors.
   */
  public requestRecovery(params: {
    principal: AuthenticatedPrincipal;
    mfaVerified: boolean;
    targetState?: SystemSecurityState;
    quarantineIdToRelease?: string;
    reason: string;
  }): { ok: boolean; request?: PendingRecoveryRequest; reasonCode: string } {
    const { principal, mfaVerified } = params;
    const emailLower = principal.email.toLowerCase();

    if (
      principal.role === 'SYSTEM_AGENT' ||
      emailLower.includes('@atlas.autonomous') ||
      emailLower.startsWith('sys:')
    ) {
      return { ok: false, reasonCode: 'AI_AGENT_CANNOT_REQUEST_SELF_RECOVERY' };
    }

    if (!ALLOWED_HUMAN_RECOVERY_ROLES.has(principal.role)) {
      return { ok: false, reasonCode: 'RECOVERY_FORBIDDEN_ROLE' };
    }

    if (!mfaVerified) {
      return { ok: false, reasonCode: 'RECOVERY_REQUIRES_STEP_UP_MFA' };
    }

    // Move UNDER_ATTACK or CONTAINMENT -> RECOVERY_REQUIRED when recovery begins
    if (this.currentState === 'UNDER_ATTACK' || this.currentState === 'CONTAINMENT' || this.currentState === 'HALTED') {
      this.transitionTo('RECOVERY_REQUIRED', 'HUMAN_INITIATED_RECOVERY_AUDIT', principal.email);
    }

    const req: PendingRecoveryRequest = {
      recoveryRequestId: `rcv_${crypto.randomUUID().slice(0, 10)}`,
      targetState: params.targetState ?? 'NOMINAL',
      reason: params.reason || 'Human security recovery review',
      requestedByEmail: principal.email,
      requestedByRole: principal.role,
      requestedAtIso: new Date().toISOString(),
      quarantineIdToRelease: params.quarantineIdToRelease,
      status: 'PENDING_SECOND_APPROVER',
    };
    this.pendingRecoveries.set(req.recoveryRequestId, req);
    this.forensicLogger.recordGovernanceEvent(
      principal.email,
      'USF_RECOVERY_REQUESTED',
      `${req.recoveryRequestId} target=${req.targetState} reason=${req.reason}`
    );
    return { ok: true, request: req, reasonCode: 'RECOVERY_PENDING_DUAL_APPROVAL' };
  }

  /**
   * Step 2 of human dual-control recovery: Independent second human approver with MFA.
   */
  public approveRecovery(params: {
    recoveryRequestId: string;
    approver: AuthenticatedPrincipal;
    mfaVerified: boolean;
  }): { ok: boolean; state: SystemSecurityState; reasonCode: string; resolvedIncidents?: number } {
    const { approver, mfaVerified } = params;
    const req = this.pendingRecoveries.get(params.recoveryRequestId);
    if (!req) {
      return { ok: false, state: this.currentState, reasonCode: 'RECOVERY_REQUEST_NOT_FOUND' };
    }
    if (req.status !== 'PENDING_SECOND_APPROVER') {
      return { ok: false, state: this.currentState, reasonCode: 'RECOVERY_ALREADY_FINALIZED' };
    }

    const emailLower = approver.email.toLowerCase();
    if (
      approver.role === 'SYSTEM_AGENT' ||
      emailLower.includes('@atlas.autonomous') ||
      emailLower.startsWith('sys:')
    ) {
      return { ok: false, state: this.currentState, reasonCode: 'AI_AGENT_RECOVERY_APPROVAL_FORBIDDEN' };
    }

    if (!ALLOWED_HUMAN_RECOVERY_ROLES.has(approver.role)) {
      return { ok: false, state: this.currentState, reasonCode: 'RECOVERY_APPROVER_FORBIDDEN_ROLE' };
    }

    if (!mfaVerified) {
      return { ok: false, state: this.currentState, reasonCode: 'MFA_STEP_UP_REQUIRED' };
    }

    const sod = enforceSeparationOfDuties({
      creatorId: req.requestedByEmail,
      approverId: approver.email,
      action: `USF_SECURITY_RECOVERY:${req.recoveryRequestId}`,
      allowSoloOwnerOverride: false,
    });
    if (!sod.allowed) {
      return {
        ok: false,
        state: this.currentState,
        reasonCode: 'DUAL_CONTROL_SELF_APPROVAL_FORBIDDEN',
      };
    }

    if (req.quarantineIdToRelease) {
      const rel = this.isolation.releaseById({
        quarantineId: req.quarantineIdToRelease,
        approvedBy: approver.email,
        secondApprover: req.requestedByEmail,
      });
      if (!rel.ok) {
        return { ok: false, state: this.currentState, reasonCode: rel.reasonCode };
      }
    }

    const resolvedIncidents = this.incidentManager.resolveOpenIncidents(approver.email);
    req.status = 'APPROVED';
    req.approvedByEmail = approver.email;
    req.completedAtIso = new Date().toISOString();

    this.transitionTo(req.targetState, `HUMAN_DUAL_CONTROL_APPROVED:${req.recoveryRequestId}`, approver.email);

    return {
      ok: true,
      state: this.currentState,
      reasonCode: 'RECOVERY_COMPLETED',
      resolvedIncidents,
    };
  }
}
