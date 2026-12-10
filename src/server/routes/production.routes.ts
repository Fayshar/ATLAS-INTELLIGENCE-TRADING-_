import express from 'express';
import { toEatTimeParts } from '../../domain/gmosCalendar.ts';
import {
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
  appendSystemConfigVersion,
} from '../../domain/masGovernance.ts';
import {
  OPERATIONAL_RUNBOOK_CATALOG,
  type RunbookId,
  evaluateEarnedAutonomyPromotion,
  evaluateReleaseGatesAtoF,
} from '../../domain/phase3Readiness.ts';
import { buildUraTaxLedgerFromFills, summarizeUraTaxLedger } from '../../domain/uraTaxLedger.ts';
import { resolvePromotionRequester, verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  buildPhase3ReadinessOverview,
  buildProductionReadinessReport,
  buildQuantEvidenceForPhase3,
  runChaosValidationSuite,
  runEatPeakLoadBenchmark,
  runEncryptedBackupDrill,
  runKmsRedTeamPenetrationSuite,
  runLiveUnlockPreflightSuite,
  verifyOperationalRunbookWithChecks,
} from '../services/productionService.ts';
import {
  buildReadinessProgrammeOverview,
  runWorkstream1EmpiricalAdvance,
  runWorkstream2TechnicalSuite,
  runWorkstream3RiskSecuritySuite,
} from '../services/readinessProgrammeService.ts';

export function registerProductionRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/production/readiness',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        report: buildProductionReadinessReport(runtime),
      });
    }
  );

  app.post(
    '/api/production/run-suite',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const report = runChaosValidationSuite(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PRODUCTION_CHAOS_SUITE_RUN',
        details: `Executed 4 invariant drills · Score ${report.readinessScorePct}% · Status ${report.overallStatus}`,
        plane: 'P6_OBSERVABILITY',
      });
      runtime.broadcastMarketMessage(
        {
          type: 'PRODUCTION_VALIDATION_UPDATE',
          report,
        },
        'AUTHENTICATED_PRIVATE'
      );

      return res.json({
        success: true,
        report,
        auditRecord,
      });
    }
  );

  // ---------------------------------------------------------------------------
  // Phase 3 — Production Readiness, KMS Red-Team, DR Backup, EAT Load & ADR
  // ---------------------------------------------------------------------------
  app.get(
    '/api/production/phase3/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        overview: buildPhase3ReadinessOverview(runtime),
      });
    }
  );

  app.post(
    '/api/production/phase3/kms-drill',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.rotatePaperKey === true) {
        if (principal.role !== 'OWNER' && principal.role !== 'MASTER_ADMIN') {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN_ROLE',
            reason: 'Only OWNER or MASTER_ADMIN may rotate active Risk Guardian ECDSA keys.',
          });
        }
        runtime.rotateRiskKey('PAPER_RESEARCH');
      }
      const drill = runKmsRedTeamPenetrationSuite(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_KMS_REDTEAM_DRILL',
        details: `${drill.drillId}: ${drill.checks.filter((c) => c.passed).length}/${drill.checks.length} KMS/ECDSA checks passed`,
        plane: 'P2_CONTROL_PLANE',
      });
      return res.json({
        success: true,
        drill,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/production/phase3/backup-drill',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const drill = runEncryptedBackupDrill(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_ENCRYPTED_BACKUP_DRILL',
        details: `${drill.drillId}: ${drill.detail}`,
        plane: 'P5_DATA_PLANE',
      });
      return res.json({
        success: true,
        drill,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/production/phase3/load-test',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const benchmark = await runEatPeakLoadBenchmark(runtime);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_EAT_LOAD_BENCHMARK',
        details: `${benchmark.benchmarkId}: GW P99=${benchmark.gatewayP99Ms}ms, Risk P99=${benchmark.riskGateP99Ms}ms (${benchmark.throughputReqPerSec} ops/s)`,
        plane: 'P6_OBSERVABILITY',
      });
      return res.json({
        success: true,
        benchmark,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/production/phase3/preflight',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const preflight = await runLiveUnlockPreflightSuite(runtime, principal.email);
      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_LIVE_UNLOCK_PREFLIGHT_RUN',
        details: `Automated suite ${preflight.automatedChecksPassedCount}/${preflight.automatedChecksTotalCount} passed · Runbooks ${preflight.verifiedRunbooksCount}/${preflight.totalRunbooksCount} · Remaining human gates=${preflight.remainingHumanPrerequisites.length}`,
        plane: 'P2_CONTROL_PLANE',
      });
      return res.json({
        success: true,
        preflight,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }) as express.RequestHandler
  );

  // ---------------------------------------------------------------------------
  // ATLAS Readiness Programme — Workstreams 1, 2, 3
  // ---------------------------------------------------------------------------
  app.get(
    '/api/production/readiness-programme',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      return res.json({
        success: true,
        programme: buildReadinessProgrammeOverview(runtime, req.principal ?? null),
        phase3Overview: buildPhase3ReadinessOverview(runtime),
      });
    }
  );

  app.post(
    '/api/production/readiness-programme/workstream-1',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await runWorkstream1EmpiricalAdvance(runtime, principal.email, {
        skipExternalFetch: body.skipExternalFetch === true,
        principal,
      });
      if (!result.ok) {
        return res.status(result.statusCode).json({
          success: false,
          error: result.error,
          reason: result.reason,
          programme: result.overview,
        });
      }
      return res.json({
        success: true,
        barsAdded: result.barsAdded,
        fillsExecuted: result.fillsExecuted,
        programme: buildReadinessProgrammeOverview(runtime, principal),
        phase3Overview: buildPhase3ReadinessOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/production/readiness-programme/workstream-2',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const programme = await runWorkstream2TechnicalSuite(runtime, principal.email, {
        probeExternalBrokers: body.probeExternalBrokers === true,
        principal,
      });
      return res.json({
        success: true,
        programme,
        phase3Overview: buildPhase3ReadinessOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/production/readiness-programme/workstream-3',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const programme = await runWorkstream3RiskSecuritySuite(runtime, principal);
      return res.json({
        success: true,
        programme,
        phase3Overview: buildPhase3ReadinessOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/production/readiness-programme/run-all',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    asyncRoute(async (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const ws1Result = await runWorkstream1EmpiricalAdvance(runtime, principal.email, {
        skipExternalFetch: body.skipExternalFetch === true,
        principal,
      });
      if (!ws1Result.ok) {
        return res.status(ws1Result.statusCode).json({
          success: false,
          error: ws1Result.error,
          reason: ws1Result.reason,
          programme: ws1Result.overview,
        });
      }
      await runWorkstream2TechnicalSuite(runtime, principal.email, {
        probeExternalBrokers: body.probeExternalBrokers === true,
        principal,
      });
      const programme = await runWorkstream3RiskSecuritySuite(runtime, principal);
      return res.json({
        success: true,
        barsAdded: ws1Result.barsAdded,
        fillsExecuted: ws1Result.fillsExecuted,
        programme,
        phase3Overview: buildPhase3ReadinessOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/production/phase3/runbooks/:runbookId/verify',
    runtime.requirePermission('PRODUCTION_VALIDATION_RUN') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const runbookId = String(req.params.runbookId ?? '').trim() as RunbookId;
      const descriptor = OPERATIONAL_RUNBOOK_CATALOG.find((r) => r.runbookId === runbookId);
      if (!descriptor) {
        return res.status(404).json({
          success: false,
          error: 'RUNBOOK_NOT_FOUND',
          reason: `Unknown operational runbook '${runbookId}'.`,
        });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const verifiedRecord = verifyOperationalRunbookWithChecks(
        runtime,
        runbookId,
        principal.email
      );
      if (typeof body.notes === 'string' && body.notes.trim().length > 0 && verifiedRecord.passed) {
        verifiedRecord.notes = `${verifiedRecord.notes} · ${body.notes.trim()}`;
      }
      if (!verifiedRecord.passed) {
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'PHASE3_RUNBOOK_VERIFY_FAILED',
          details: `${runbookId} check failed (${verifiedRecord.verifiedAtEatIso}): ${verifiedRecord.notes}`,
          plane: 'P2_CONTROL_PLANE',
        });
        return res.status(422).json({
          success: false,
          error: 'RUNBOOK_CHECK_FAILED',
          reason: verifiedRecord.notes,
          verifiedRecord,
          overview: buildPhase3ReadinessOverview(runtime),
          auditRecord,
        });
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_RUNBOOK_VERIFIED',
        details: `${runbookId} verified (${verifiedRecord.verifiedAtEatIso}): ${verifiedRecord.notes}`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        verifiedRecord,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/production/phase3/compliance',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const prev = runtime.getPhase3State();
      const nextCompliance = {
        ...prev.compliance,
        uraAccountantSignoff: { ...prev.compliance.uraAccountantSignoff },
        lastUpdatedAtIso: new Date().toISOString(),
      };

      const boolFields = [
        'bouFxCap167Checked',
        'fxAmendment2023Aligned',
        'cma2025BoundaryVerified',
        'fiaVaspZeroP2pAttested',
        'proprietaryCapitalOnly',
        'sanctionedPlatformsExcluded',
      ] as const;

      for (const field of boolFields) {
        if (typeof body[field] === 'boolean') {
          nextCompliance[field] = body[field] as boolean;
        }
      }

      let ibkrPrimaryRailVerified = prev.ibkrPrimaryRailVerified;
      let binanceMakerOnlyEnforced = prev.binanceMakerOnlyEnforced;
      if (typeof body.ibkrPrimaryRailVerified === 'boolean') {
        ibkrPrimaryRailVerified = body.ibkrPrimaryRailVerified;
      }
      if (typeof body.binanceMakerOnlyEnforced === 'boolean') {
        binanceMakerOnlyEnforced = body.binanceMakerOnlyEnforced;
      }

      const rawSignoff = body.uraAccountantSignoff as Record<string, unknown> | undefined;
      if (rawSignoff && rawSignoff.signedOff === true) {
        const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
        if (!mfaCheck.verified) {
          return res.status(403).json({
            success: false,
            error: 'MFA_STEP_UP_REQUIRED',
            reason: mfaCheck.reason ?? 'Step-up MFA required to record URA Tax Ledger sign-off.',
          });
        }
        const accountantName =
          typeof rawSignoff.accountantName === 'string' ? rawSignoff.accountantName.trim() : '';
        const licenseRef =
          typeof rawSignoff.licenseRef === 'string' ? rawSignoff.licenseRef.trim() : '';
        if (accountantName.length < 3 || licenseRef.length < 3) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_ACCOUNTANT_DETAILS',
            reason: 'URA accountant sign-off requires accountantName and licenseRef (min 3 chars each).',
          });
        }

        const usdUgxRate =
          typeof rawSignoff.usdUgxRate === 'number' &&
          Number.isFinite(rawSignoff.usdUgxRate) &&
          rawSignoff.usdUgxRate > 0
            ? rawSignoff.usdUgxRate
            : 3720;
        const { positions } = runtime.syncPaperRiskToSystemState();
        const entries = buildUraTaxLedgerFromFills({
          fills: runtime.paperTradingState.fills,
          positions,
          usdUgxRate,
          auflcgeEntries: runtime.getAuflcgeEntries(),
        });
        const summary = summarizeUraTaxLedger({ entries, usdUgxRate });
        const eat = toEatTimeParts();

        nextCompliance.uraAccountantSignoff = {
          signedOff: true,
          accountantName,
          licenseRef,
          taxYearEat: summary.taxYearEat,
          ledgerSha256: summary.digestSha256,
          signedAtEatIso: eat.eatTimestampIso,
          signedByOperator: principal.email,
        };
      }

      runtime.setPhase3State({
        ...prev,
        compliance: nextCompliance,
        ibkrPrimaryRailVerified,
        binanceMakerOnlyEnforced,
      });

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_COMPLIANCE_UPDATED',
        details: `Uganda compliance updated · URA Sign-Off=${nextCompliance.uraAccountantSignoff.signedOff} · IBKR=${ibkrPrimaryRailVerified} · BinanceMakerOnly=${binanceMakerOnlyEnforced}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/production/phase3/promote',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetLevel = String(body.targetLevel ?? '').trim().toUpperCase() as AutonomyLevel;

      if (!AUTONOMY_LEVEL_ORDER.includes(targetLevel)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_AUTONOMY_LEVEL',
          reason: `Unsupported targetLevel '${targetLevel}'. Expected one of: ${AUTONOMY_LEVEL_ORDER.join(', ')}.`,
        });
      }

      const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
      const { requesterUid: requesterId, requesterEmail } = resolvePromotionRequester(
        principal,
        body,
        runtime.authAccessors
      );

      const masState = runtime.getMasGovernanceState();
      const phase3State = runtime.getPhase3State();
      const productionReport = buildProductionReadinessReport(runtime);
      const quantEvidence = buildQuantEvidenceForPhase3(runtime);
      const envLiveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';

      const gatesEval = evaluateReleaseGatesAtoF({
        domainPurityVerified: true,
        dualTimestampsActive: true,
        closedBarFilterActive: true,
        productionReport,
        quantEvidence,
        phase3State,
        outboxDeadLetterCount: runtime.metrics.outboxDeadLetterCount,
        currentAutonomyLevel: masState.autonomyLevel,
        envLiveTradingEnabled,
      });

      const promotion = evaluateEarnedAutonomyPromotion({
        fromLevel: masState.autonomyLevel,
        toLevel: targetLevel,
        requesterId,
        requesterEmail,
        approverId: principal.uid,
        approverEmail: principal.email,
        approverRole: principal.role,
        mfaStepUpVerified: mfaCheck.verified,
        dualControlEnforced: masState.masterAdmin.dualControlEnforced,
        allowSoloOwnerPaperProgression: Boolean(body.allowSoloOwnerPaperProgression),
        envLiveTradingEnabled,
        gatesEvaluation: gatesEval,
        quantEvidence,
      });

      runtime.setPhase3State({
        ...phase3State,
        adrPromotionRecords: [promotion.adr, ...phase3State.adrPromotionRecords].slice(0, 50),
      });

      const isLiveTarget =
        targetLevel === 'L3_SUPERVISED_LIVE' ||
        targetLevel === 'L4_BOUNDED_AUTO_LIVE' ||
        targetLevel === 'L5_FULL_AUTONOMOUS';

      if (!promotion.approved) {
        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'PHASE3_PROMOTION_BLOCKED',
          details: `${promotion.adr.adrId} (${masState.autonomyLevel} -> ${targetLevel}): ${promotion.blockers[0] ?? promotion.code}`,
          plane: 'P2_CONTROL_PLANE',
        });
        const statusCode =
          promotion.code === 'MFA_STEP_UP_REQUIRED' ||
          promotion.code === 'SEPARATION_OF_DUTIES_BLOCKED' ||
          promotion.code === 'LIVE_TRADING_LOCKED_BY_ENV'
            ? 403
            : 422;
        return res.status(statusCode).json({
          success: false,
          error: promotion.code,
          reason: promotion.blockers.join(' · '),
          blockers: promotion.blockers,
          adr: promotion.adr,
          overview: buildPhase3ReadinessOverview(runtime),
          auditRecord,
        });
      }

      const { state: nextMasState, version } = appendSystemConfigVersion(masState, {
        authoredBy: requesterEmail,
        approvedBy: `${principal.role} (${principal.email})`,
        summary: `Earned autonomy ADR ${promotion.adr.adrId}: ${masState.autonomyLevel} -> ${targetLevel}`,
        patch: { autonomyLevel: targetLevel },
        allowPhase3LivePromotion: isLiveTarget && envLiveTradingEnabled,
      });

      runtime.setMasGovernanceState(
        isLiveTarget && envLiveTradingEnabled
          ? {
              ...nextMasState,
              liveTradingEnabled: true,
              liveLockReason: `Unlocked via ${promotion.adr.adrId} under ATLAS_LIVE_TRADING_ENABLED="true"`,
            }
          : nextMasState
      );

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'PHASE3_PROMOTION_APPROVED',
        details: `${promotion.adr.adrId} -> ${targetLevel} (Config v${version.versionNumber})`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        adr: promotion.adr,
        version,
        overview: buildPhase3ReadinessOverview(runtime),
        auditRecord,
      });
    }
  );
}

