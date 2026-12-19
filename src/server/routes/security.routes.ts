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

  // 6. ATLAS Penetration Testing — Status & History
  app.get(
    '/api/security/firewall/pentest/status',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        ...runtime.usf.penetrationTester.getStatusSummary(),
        securityState: runtime.usf.recoveryController.getState(),
        liveTradingHardLock: process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true',
      });
    }
  );

  // 7. ATLAS Penetration Testing — Run Non-Destructive Internal Security Audit
  app.post(
    '/api/security/firewall/pentest/run',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const report = runtime.usf.penetrationTester.runFullAudit({
        trigger: 'MANUAL',
        initiatedBy: principal.email,
      });
      return res.json({
        success: true,
        report,
        statusSummary: runtime.usf.penetrationTester.getStatusSummary(),
        securityState: runtime.usf.recoveryController.getState(),
      });
    }
  );

  // 8. ATLAS Penetration Testing — Safe Defensive Remediation & Re-Verification
  app.post(
    '/api/security/firewall/pentest/remediate',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const report = runtime.usf.penetrationTester.remediateAndReverify(principal.email);
      return res.json({
        success: true,
        report,
        statusSummary: runtime.usf.penetrationTester.getStatusSummary(),
        securityState: runtime.usf.recoveryController.getState(),
      });
    }
  );

  // 9. ADIN — Isolated Decoy Honeypot Trap Endpoint (strictly synthetic bait, zero real state)
  app.all('/api/adin/decoy/:slug', (req, res) => {
    const fwd = req.headers['x-forwarded-for'];
    const sourceIp =
      typeof fwd === 'string' && fwd.trim()
        ? fwd.split(',')[0].trim()
        : req.ip || req.socket?.remoteAddress || '0.0.0.0';
    const slug = String(req.params.slug || 'admin-console').trim();

    const outcome = runtime.usf.adin.recordDecoyInteraction({
      routeSlug: slug,
      sourceIp,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      method: req.method,
      path: req.path,
      payloadSample: req.body && Object.keys(req.body).length > 0 ? req.body : req.query,
    });

    return res.status(outcome.syntheticBaitResponse.status).json(outcome.syntheticBaitResponse.body);
  });

  // 10. ADIN — Overview & Threat Intelligence (AUDIT_READ)
  app.get(
    '/api/security/firewall/adin/overview',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        ...runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );

  // 11. ADIN — Deploy Decoy Trap (MAS_POLICY_WRITE)
  app.post(
    '/api/security/firewall/adin/decoys',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const routeSlug = typeof body.routeSlug === 'string' ? body.routeSlug.trim() : '';
      if (!name || !routeSlug) {
        return res.status(400).json({
          success: false,
          error: 'DECOY_FIELDS_REQUIRED',
          reason: 'Decoy name and routeSlug are required.',
        });
      }
      const allowedKinds = new Set([
        'ADMIN_INTERFACE',
        'DATABASE_TRAP',
        'API_ENDPOINT',
        'CANARY_CREDENTIAL',
        'DECOY_SERVER',
      ]);
      const rawKind = String(body.kind ?? 'API_ENDPOINT').toUpperCase();
      const kind = (allowedKinds.has(rawKind) ? rawKind : 'API_ENDPOINT') as
        | 'ADMIN_INTERFACE'
        | 'DATABASE_TRAP'
        | 'API_ENDPOINT'
        | 'CANARY_CREDENTIAL'
        | 'DECOY_SERVER';

      const decoy = runtime.usf.adin.registerDecoy({
        name,
        kind,
        routeSlug,
        description: typeof body.description === 'string' ? body.description : undefined,
      });
      runtime.usf.forensicLogger.recordGovernanceEvent(
        principal.email,
        'ADIN_DECOY_DEPLOYED',
        `${decoy.decoyId}: ${decoy.name} (${decoy.routePath})`
      );
      return res.status(201).json({
        success: true,
        decoy,
        adinSummary: runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );

  // 12. ADIN — Register Protected Application / Server / DB / Cloud Asset (MAS_POLICY_WRITE)
  app.post(
    '/api/security/firewall/adin/assets',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return res.status(400).json({
          success: false,
          error: 'ASSET_NAME_REQUIRED',
          reason: 'Protected asset name is required.',
        });
      }
      const allowedKinds = new Set([
        'APPLICATION',
        'SERVER',
        'DATABASE',
        'NETWORK',
        'CLOUD_INFRASTRUCTURE',
      ]);
      const rawKind = String(body.kind ?? 'APPLICATION').toUpperCase();
      const kind = (allowedKinds.has(rawKind) ? rawKind : 'APPLICATION') as
        | 'APPLICATION'
        | 'SERVER'
        | 'DATABASE'
        | 'NETWORK'
        | 'CLOUD_INFRASTRUCTURE';

      const asset = runtime.usf.adin.registerProtectedAsset({
        name,
        kind,
        assignedDecoyIds: Array.isArray(body.assignedDecoyIds)
          ? body.assignedDecoyIds.filter((x): x is string => typeof x === 'string')
          : undefined,
      });
      runtime.usf.forensicLogger.recordGovernanceEvent(
        principal.email,
        'ADIN_ASSET_REGISTERED',
        `${asset.assetId}: ${asset.name} (${asset.kind})`
      );
      return res.status(201).json({
        success: true,
        asset,
        adinSummary: runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );

  // 13. ADIN — Safe Non-Destructive Decoy Drill (MAS_POLICY_WRITE)
  app.post(
    '/api/security/firewall/adin/simulate-probe',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decoyId = typeof body.decoyId === 'string' ? body.decoyId.trim() : undefined;
      const outcome = runtime.usf.adin.recordDecoyInteraction({
        decoyId,
        sourceIp: '203.0.113.250',
        userAgent: 'ATLAS-Verification-Probe/1.0 (scanner)',
        method: 'GET',
        path: '/api/adin/decoy/verification-drill',
        payloadSample: { note: 'non-destructive decoy verification drill' },
        simulatedVerification: true,
      });
      return res.json({
        success: true,
        event: outcome.event,
        attacker: outcome.attacker,
        adinSummary: runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );

  // 14. ADIN — Generate Forensic Incident Report (AUDIT_READ)
  app.post(
    '/api/security/firewall/adin/reports',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const report = runtime.usf.adin.generateForensicReport({
        generatedBy: principal.email,
        targetSourceIp: typeof body.targetSourceIp === 'string' ? body.targetSourceIp : undefined,
      });
      return res.status(201).json({
        success: true,
        report,
        adinSummary: runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );

  // 15. ADIN — Manual Human Release of Blocked IP (MAS_POLICY_WRITE)
  app.post(
    '/api/security/firewall/adin/unblock-ip',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const ipAddress = typeof req.body?.ipAddress === 'string' ? req.body.ipAddress.trim() : '';
      if (!ipAddress) {
        return res.status(400).json({
          success: false,
          error: 'IP_ADDRESS_REQUIRED',
          reason: 'Provide a valid ipAddress to unblock.',
        });
      }
      runtime.usf.ipReputation.unblockIp(ipAddress);
      runtime.usf.forensicLogger.recordGovernanceEvent(
        principal.email,
        'ADIN_IP_MANUAL_UNBLOCK',
        `Released firewall block for ${ipAddress}`
      );
      return res.json({
        success: true,
        ipAddress,
        adinSummary: runtime.usf.adin.getOverviewSnapshot(),
      });
    }
  );
}
