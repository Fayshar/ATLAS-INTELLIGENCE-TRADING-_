import express from 'express';
import { verifyAuditChain } from '../../domain/auditChain.ts';
import { verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import type { SystemSecurityState } from '../../security/firewall/core/types.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

export function registerSecurityRoutes(app: express.Express, runtime: AtlasRuntime) {
  // 1. Cyber Security Control Center (USF) Live Telemetry
  app.get(
    '/api/security/firewall/telemetry',
    runtime.requireAuth as express.RequestHandler,
    (_req, res) => {
      const auditCheck = verifyAuditChain(runtime.auditLedger);
      return res.json({
        success: true,
        ...runtime.usf.getTelemetrySnapshot(auditCheck.valid),
      });
    }
  );

  // 2. Security Incidents & Active Quarantines
  app.get(
    '/api/security/firewall/incidents',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        securityState: runtime.usf.recoveryController.getState(),
        incidents: runtime.usf.incidentManager.getIncidents(),
        quarantines: runtime.usf.serviceIsolation.getAllQuarantines(),
        pendingRecoveries: runtime.usf.recoveryController.getPendingRecoveries(),
      });
    }
  );

  // 3. Verify Policy Manifest Integrity on Disk
  app.post(
    '/api/security/firewall/policy/verify',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const snapshot = runtime.usf.policyVersionManager.verifyIntegrityOnDisk();
      runtime.usf.forensicLogger.recordGovernanceEvent(
        principal.email,
        'USF_POLICY_INTEGRITY_CHECK',
        `valid=${snapshot.valid} version=${snapshot.version} tampered=${snapshot.tampered}`
      );
      if (!snapshot.valid) {
        runtime.usf.recoveryController.transitionTo(
          'DEGRADED',
          snapshot.errorReason ?? 'POLICY_INTEGRITY_FAILURE',
          principal.email
        );
      }
      return res.status(snapshot.valid ? 200 : 503).json({
        success: snapshot.valid,
        snapshot,
        securityState: runtime.usf.recoveryController.getState(),
      });
    }
  );

  // 4. Request Recovery / Quarantine Release (Human MFA Required, AI Agents Prohibited)
  app.post(
    '/api/security/firewall/recover/request',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
      const targetState = (
        typeof body.targetState === 'string' ? body.targetState.toUpperCase() : 'NOMINAL'
      ) as SystemSecurityState;

      const result = runtime.usf.recoveryController.requestRecovery({
        principal,
        mfaVerified: mfaCheck.verified,
        targetState,
        quarantineIdToRelease:
          typeof body.quarantineIdToRelease === 'string'
            ? body.quarantineIdToRelease.trim()
            : undefined,
        reason:
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim()
            : 'Human operator recovery request',
      });

      if (!result.ok) {
        return res.status(403).json({
          success: false,
          error: result.reasonCode,
          reason: `Recovery request rejected: ${result.reasonCode}`,
        });
      }

      return res.status(201).json({
        success: true,
        recoveryRequest: result.request,
        securityState: runtime.usf.recoveryController.getState(),
      });
    }
  );

  // 5. Approve Recovery / Release Quarantine (Independent Second Human + MFA Dual Control)
  app.post(
    '/api/security/firewall/recover/approve',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const recoveryRequestId =
        typeof body.recoveryRequestId === 'string' ? body.recoveryRequestId.trim() : '';

      if (!recoveryRequestId) {
        return res.status(400).json({
          success: false,
          error: 'RECOVERY_REQUEST_ID_REQUIRED',
          reason: 'recoveryRequestId is required.',
        });
      }

      const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
      const outcome = runtime.usf.recoveryController.approveRecovery({
        recoveryRequestId,
        approver: principal,
        mfaVerified: mfaCheck.verified,
      });

      if (!outcome.ok) {
        return res.status(403).json({
          success: false,
          error: outcome.reasonCode,
          reason: `Recovery approval rejected: ${outcome.reasonCode}`,
          securityState: outcome.state,
        });
      }

      return res.json({
        success: true,
        securityState: outcome.state,
        resolvedIncidents: outcome.resolvedIncidents ?? 0,
      });
    }
  );
}
