import express from 'express';
import {
  AUTONOMY_LEVEL_ORDER,
  type AutonomyLevel,
  appendSystemConfigVersion,
} from '../../domain/masGovernance.ts';
import {
  evaluateEarnedAutonomyPromotion,
  evaluateReleaseGatesAtoF,
} from '../../domain/phase3Readiness.ts';
import { resolvePromotionRequester, verifyStepUpMfaForPrincipal } from '../../lib/serverAuth.ts';
import { SodViolationError, checkApprovalSod } from '../../domain/stateConsistencyInvariants.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import { runAutopilotCycle } from '../services/autopilotService.ts';
import { stepAutonomousProgression } from '../services/autonomousProgressionService.ts';
import {
  buildCloudAutonomyOverview,
  evaluateAndEnforceCloudWatchdog,
  getAlwaysOnHostingTelemetry,
} from '../services/cloudAutonomyService.ts';
import {
  decideL1CopilotProposal,
  listL1CopilotProposals,
  scanAndStageL1CopilotCandidate,
} from '../services/l1CopilotService.ts';
import {
  evaluateL3ReadinessChecklist,
  runL3MicroSlicePreflight,
} from '../services/l3SupervisedLiveService.ts';
import { buildCausalDecisionScorecard } from '../services/causalScorecardService.ts';
import {
  buildLiveDynamicRoadmapProgress,
  buildProductionReadinessReport,
  buildQuantEvidenceForPhase3,
  completeL0AndProgressToL1,
  completeL1AndProgressToL2,
  evaluateL0ReadinessChecklist,
  evaluateL1ReadinessChecklist,
} from '../services/productionService.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

export function registerCloudAutonomyRoutes(app: express.Express, runtime: AtlasRuntime) {
  // Public lightweight liveness/keepalive probe for Cloud Run / Cloud Scheduler (no PII or secrets)
  app.get('/api/cloud/autonomy/heartbeat', (_req, res) => {
    const uptimeSec = Math.round((Date.now() - runtime.serverStartedAt) / 1000);
    const dynRoadmap = buildLiveDynamicRoadmapProgress(runtime);
    return res.json({
      status: 'alive',
      continuousBackgroundMode: true,
      keepRunningWhenClientOffline: runtime.cloudAutonomyState.keepRunningWhenClientOffline,
      autoProgressLevelsAndPhases: runtime.cloudAutonomyState.autoProgressLevelsAndPhases,
      autonomyLevel: runtime.getMasGovernanceState().autonomyLevel,
      overallRoadmapProgressPct: dynRoadmap.overallProgressPct,
      activePhaseLabel: dynRoadmap.activePhase.phaseLabel,
      activePhaseStatus: dynRoadmap.activePhase.gateStatus,
      lastAutoProgressionNote: runtime.cloudAutonomyState.lastAutoProgressionNote,
      autopilotEnabled: runtime.autopilotState.enabled,
      activeTradingMode: runtime.systemState.activeTradingMode,
      cycleCount: runtime.autopilotState.cycleCount,
      connectedClientsCount: runtime.wsClients.size,
      runningWhileClientsOffline:
        runtime.autopilotState.enabled && runtime.wsClients.size === 0,
      lastHeartbeatUtc:
        runtime.cloudAutonomyState.lastHeartbeatUtc ?? runtime.autopilotState.lastCycleAtUtc,
      lastCycleAtUtc: runtime.autopilotState.lastCycleAtUtc,
      lastBootResumedAtUtc: runtime.cloudAutonomyState.lastBootResumedAtUtc,
      alwaysOnConfig: getAlwaysOnHostingTelemetry(),
      uptimeSec,
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    '/api/cloud/autonomy/overview',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const overview = buildCloudAutonomyOverview(runtime);
      const l0Checklist = evaluateL0ReadinessChecklist(runtime);
      const l1Checklist = evaluateL1ReadinessChecklist(runtime);
      const l3Checklist = evaluateL3ReadinessChecklist(runtime);
      const causalScorecard = buildCausalDecisionScorecard(runtime);
      return res.json({
        success: true,
        overview,
        l0Checklist,
        l1Checklist,
        l3Checklist,
        causalScorecard,
      });
    }
  );

  app.get(
    '/api/cloud/autonomy/l0-checklist',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const checklist = evaluateL0ReadinessChecklist(runtime);
      return res.json({
        success: true,
        checklist,
      });
    }
  );

  app.get(
    '/api/cloud/autonomy/l1-checklist',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const checklist = evaluateL1ReadinessChecklist(runtime);
      return res.json({
        success: true,
        checklist,
      });
    }
  );

  app.get(
    '/api/cloud/autonomy/l3-readiness',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const checklist = evaluateL3ReadinessChecklist(runtime);
      return res.json({
        success: true,
        checklist,
      });
    }
  );

  app.get(
    '/api/cloud/autonomy/causal-scorecard',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const scorecard = buildCausalDecisionScorecard(runtime);
      return res.json({
        success: true,
        scorecard,
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/l3-preflight',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = String(body.symbol ?? '').trim().toUpperCase();
      const side = String(body.side ?? '').trim().toUpperCase();
      const quantity = Number(body.quantity);
      const entryPrice = Number(body.entryPrice);
      const stopPrice = Number(body.stopPrice);
      const takeProfitPrice = Number(body.takeProfitPrice);
      const atr14Raw = body.atr14 === undefined || body.atr14 === '' ? undefined : Number(body.atr14);
      const feeRaw =
        body.estimatedFeeUsd === undefined || body.estimatedFeeUsd === ''
          ? undefined
          : Number(body.estimatedFeeUsd);
      const providerIdRaw = String(body.providerId ?? 'IBKR').trim().toUpperCase();
      const orderTypeRaw = String(body.orderType ?? 'LIMIT').trim().toUpperCase();
      const postOnly = Boolean(body.postOnly);

      if (!/^[A-Z0-9/_-]{2,20}$/.test(symbol)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SYMBOL',
          reason: 'Provide a valid instrument symbol (2–20 alphanumeric/slash characters).',
        });
      }
      if (side !== 'BUY' && side !== 'SELL') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SIDE',
          reason: 'side must be BUY or SELL.',
        });
      }
      if (
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(entryPrice) ||
        entryPrice <= 0 ||
        !Number.isFinite(stopPrice) ||
        stopPrice <= 0 ||
        !Number.isFinite(takeProfitPrice) ||
        takeProfitPrice <= 0
      ) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SLICE_PARAMETERS',
          reason: 'quantity, entryPrice, stopPrice, and takeProfitPrice must be positive finite numbers.',
        });
      }
      const allowedProviders = new Set(['IBKR', 'BINANCE', 'ALPACA', 'OANDA', 'BYBIT', 'OKX', 'DERIV', 'METAAPI_MT5']);
      if (!allowedProviders.has(providerIdRaw)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_PROVIDER',
          reason: `Unsupported providerId '${providerIdRaw}'.`,
        });
      }
      const allowedOrderTypes = new Set(['LIMIT', 'MARKET', 'TWAP', 'ICEBERG']);
      if (!allowedOrderTypes.has(orderTypeRaw)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_ORDER_TYPE',
          reason: `Unsupported orderType '${orderTypeRaw}'.`,
        });
      }

      const { checklist, preflight } = runL3MicroSlicePreflight(
        runtime,
        {
          symbol,
          side,
          quantity,
          entryPrice,
          stopPrice,
          takeProfitPrice,
          atr14: atr14Raw !== undefined && Number.isFinite(atr14Raw) && atr14Raw > 0 ? atr14Raw : undefined,
          estimatedFeeUsd: feeRaw !== undefined && Number.isFinite(feeRaw) && feeRaw >= 0 ? feeRaw : undefined,
          providerId: providerIdRaw,
          orderType: orderTypeRaw as 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG',
          postOnly,
        },
        { role: principal.role, email: principal.email }
      );

      return res.json({
        success: true,
        checklist,
        preflight,
      });
    }
  );

  app.get(
    '/api/cloud/autonomy/copilot-proposals',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (_req, res) => {
      const summary = listL1CopilotProposals(runtime);
      return res.json({
        success: true,
        ...summary,
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/copilot-proposals/scan',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetSymbol =
        typeof body.targetSymbol === 'string' && body.targetSymbol.trim()
          ? body.targetSymbol.trim()
          : undefined;
      const scan = scanAndStageL1CopilotCandidate(runtime, { targetSymbol });
      return res.json({
        success: true,
        ...scan,
        summary: listL1CopilotProposals(runtime),
        overview: buildCloudAutonomyOverview(runtime),
        l1Checklist: evaluateL1ReadinessChecklist(runtime),
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/copilot-proposals/:proposalId/decide',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const proposalId = String(req.params.proposalId ?? '').trim();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const actionRaw = String(body.action ?? '').trim().toUpperCase();
      if (actionRaw !== 'APPROVE' && actionRaw !== 'REJECT') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_COPILOT_DECISION_ACTION',
          reason: "action must be 'APPROVE' or 'REJECT'.",
        });
      }
      const note = typeof body.note === 'string' ? body.note.slice(0, 240) : undefined;
      const entryTypeRaw =
        typeof body.entryType === 'string' ? body.entryType.trim().toUpperCase() : undefined;
      if (entryTypeRaw !== undefined && entryTypeRaw !== 'MARKET' && entryTypeRaw !== 'LIMIT') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_COPILOT_OVERRIDE',
          reason: "entryType override must be 'MARKET' or 'LIMIT'.",
        });
      }
      const parseOptionalPosNum = (val: unknown): number | undefined | 'INVALID' => {
        if (val === undefined || val === null || val === '') return undefined;
        const parsed = typeof val === 'number' ? val : Number(val);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 'INVALID';
      };
      const quantityOv = parseOptionalPosNum(body.quantity);
      const limitPriceOv = parseOptionalPosNum(body.limitPrice);
      const stopPriceOv = parseOptionalPosNum(body.stopPrice);
      const takeProfitPriceOv = parseOptionalPosNum(body.takeProfitPrice);
      if (
        quantityOv === 'INVALID' ||
        limitPriceOv === 'INVALID' ||
        stopPriceOv === 'INVALID' ||
        takeProfitPriceOv === 'INVALID'
      ) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_COPILOT_OVERRIDE',
          reason: 'Override quantity, limitPrice, stopPrice, and takeProfitPrice must be finite positive numbers.',
        });
      }
      const overrides =
        entryTypeRaw !== undefined ||
        quantityOv !== undefined ||
        limitPriceOv !== undefined ||
        stopPriceOv !== undefined ||
        takeProfitPriceOv !== undefined
          ? {
              entryType: entryTypeRaw as 'MARKET' | 'LIMIT' | undefined,
              quantity: quantityOv,
              limitPrice: limitPriceOv,
              stopPrice: stopPriceOv,
              takeProfitPrice: takeProfitPriceOv,
            }
          : undefined;
      const outcome = decideL1CopilotProposal(runtime, {
        proposalId,
        action: actionRaw,
        operatorUid: principal.uid,
        operatorEmail: principal.email,
        operatorRole: principal.role,
        note,
        overrides,
      });

      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          success: false,
          error: outcome.error,
          reason: outcome.reason,
          proposal: outcome.proposal,
          summary: listL1CopilotProposals(runtime),
          overview: buildCloudAutonomyOverview(runtime),
          l1Checklist: evaluateL1ReadinessChecklist(runtime),
        });
      }

      return res.json({
        success: true,
        action: outcome.action,
        proposal: outcome.proposal,
        orderId: outcome.orderId,
        authorizationId: outcome.authorizationId,
        executionStatus: outcome.executionStatus,
        message: outcome.summary,
        summary: listL1CopilotProposals(runtime),
        overview: buildCloudAutonomyOverview(runtime),
        l1Checklist: evaluateL1ReadinessChecklist(runtime),
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/progress-l1',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
      const { requesterUid, requesterEmail } = resolvePromotionRequester(
        principal,
        body,
        runtime.authAccessors
      );

      const allowSoloOwnerPaperProgression =
        body.allowSoloOwnerPaperProgression === undefined
          ? principal.role === 'OWNER'
          : Boolean(body.allowSoloOwnerPaperProgression);

      let sodCheck: ReturnType<typeof checkApprovalSod>;
      try {
        sodCheck = checkApprovalSod({
          requesterId: requesterUid,
          approverId: principal.uid,
          enforce: !allowSoloOwnerPaperProgression,
        });
      } catch (err) {
        if (err instanceof SodViolationError) {
          return res.status(403).json({
            success: false,
            error: 'SOD_VIOLATION',
            reason: err.message,
          });
        }
        throw err;
      }

      const outcome = await completeL0AndProgressToL1(runtime, {
        requesterUid,
        requesterEmail,
        approverUid: principal.uid,
        approverEmail: principal.email,
        approverRole: principal.role,
        mfaStepUpVerified: mfaCheck.verified,
        allowSoloOwnerPaperProgression,
      });

      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          success: false,
          error: outcome.error,
          reason: outcome.reason,
          blockers: outcome.blockers,
          adr: outcome.adr,
          checklist: outcome.checklist,
          sodCheck,
          overview: buildCloudAutonomyOverview(runtime),
        });
      }

      return res.json({
        success: true,
        alreadyProgressed: outcome.alreadyProgressed,
        calibrationSource: outcome.calibrationSource,
        checklist: outcome.checklist,
        l1Checklist: evaluateL1ReadinessChecklist(runtime),
        adr: outcome.adr,
        version: outcome.version,
        sodCheck,
        overview: buildCloudAutonomyOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/cloud/autonomy/progress-l2',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const mfaCheck = verifyStepUpMfaForPrincipal(req, principal, runtime.authAccessors);
      const { requesterUid, requesterEmail } = resolvePromotionRequester(
        principal,
        body,
        runtime.authAccessors
      );

      const allowSoloOwnerPaperProgression =
        body.allowSoloOwnerPaperProgression === undefined
          ? principal.role === 'OWNER'
          : Boolean(body.allowSoloOwnerPaperProgression);

      let sodCheck: ReturnType<typeof checkApprovalSod>;
      try {
        sodCheck = checkApprovalSod({
          requesterId: requesterUid,
          approverId: principal.uid,
          enforce: !allowSoloOwnerPaperProgression,
        });
      } catch (err) {
        if (err instanceof SodViolationError) {
          return res.status(403).json({
            success: false,
            error: 'SOD_VIOLATION',
            reason: err.message,
          });
        }
        throw err;
      }

      const outcome = await completeL1AndProgressToL2(runtime, {
        requesterUid,
        requesterEmail,
        approverUid: principal.uid,
        approverEmail: principal.email,
        approverRole: principal.role,
        mfaStepUpVerified: mfaCheck.verified,
        allowSoloOwnerPaperProgression,
      });

      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          success: false,
          error: outcome.error,
          reason: outcome.reason,
          blockers: outcome.blockers,
          adr: outcome.adr,
          checklist: outcome.checklist,
          sodCheck,
          overview: buildCloudAutonomyOverview(runtime),
        });
      }

      return res.json({
        success: true,
        alreadyProgressed: outcome.alreadyProgressed,
        checklist: outcome.checklist,
        adr: outcome.adr,
        version: outcome.version,
        sodCheck,
        overview: buildCloudAutonomyOverview(runtime),
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/cloud/autonomy/cycle',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetSymbol =
        typeof body.targetSymbol === 'string' && body.targetSymbol.trim()
          ? body.targetSymbol.trim()
          : undefined;
      const forceMaintenance = Boolean(body.forceMaintenance);

      const cycle = runAutopilotCycle(runtime, {
        targetSymbol,
        forceMaintenance,
      });
      const watchdog = evaluateAndEnforceCloudWatchdog(runtime);

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CLOUD_AUTONOMY_SUPERVISED_CYCLE',
        details: `Cycle #${cycle.cycleCount}: ${cycle.summary}`,
        plane: 'P3_INTELLIGENCE',
      });

      return res.json({
        success: true,
        cycle,
        watchdog,
        overview: buildCloudAutonomyOverview(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/policy',
    runtime.requirePermission('MAS_POLICY_WRITE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (typeof body.enabled === 'boolean') {
        runtime.autopilotState.enabled = body.enabled;
        runtime.autopilotState.lastActionSummary = body.enabled
          ? 'Continuous Cloud Autopilot armed (CASH_TRANSACTIONS_ONLY)'
          : 'Continuous Cloud Autopilot paused by operator';
      }

      if (typeof body.activeTradingMode === 'string') {
        const modeUpper = body.activeTradingMode.trim().toUpperCase();
        if (modeUpper !== 'MANUAL' && modeUpper !== 'ASSISTED' && modeUpper !== 'AUTO') {
          return res.status(400).json({
            success: false,
            error: 'INVALID_TRADING_MODE',
            reason: "activeTradingMode must be 'MANUAL', 'ASSISTED', or 'AUTO'.",
          });
        }
        runtime.systemState.activeTradingMode = modeUpper;
      }

      if (typeof body.autoDemoteOnBreach === 'boolean') {
        runtime.cloudAutonomyState.autoDemoteOnBreach = body.autoDemoteOnBreach;
      }

      if (typeof body.keepRunningWhenClientOffline === 'boolean') {
        runtime.cloudAutonomyState.keepRunningWhenClientOffline = body.keepRunningWhenClientOffline;
      }

      if (typeof body.autoProgressLevelsAndPhases === 'boolean') {
        runtime.cloudAutonomyState.autoProgressLevelsAndPhases = body.autoProgressLevelsAndPhases;
      }

      if (typeof body.autoExecuteL1Copilot === 'boolean') {
        runtime.cloudAutonomyState.autoExecuteL1Copilot = body.autoExecuteL1Copilot;
      }

      if (typeof body.autoVerifyOperationalRunbooks === 'boolean') {
        runtime.cloudAutonomyState.autoVerifyOperationalRunbooks =
          body.autoVerifyOperationalRunbooks;
      }

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CLOUD_AUTONOMY_POLICY_UPDATED',
        details: `enabled=${runtime.autopilotState.enabled}, mode=${runtime.systemState.activeTradingMode}, autoProgress=${runtime.cloudAutonomyState.autoProgressLevelsAndPhases}, autoL1=${runtime.cloudAutonomyState.autoExecuteL1Copilot}, autoRunbooks=${runtime.cloudAutonomyState.autoVerifyOperationalRunbooks}, autoDemote=${runtime.cloudAutonomyState.autoDemoteOnBreach}, offlineBackground=${runtime.cloudAutonomyState.keepRunningWhenClientOffline}`,
        plane: 'P2_CONTROL_PLANE',
      });
      runtime.persistServerState();

      return res.json({
        success: true,
        overview: buildCloudAutonomyOverview(runtime),
        l0Checklist: evaluateL0ReadinessChecklist(runtime),
        l1Checklist: evaluateL1ReadinessChecklist(runtime),
        auditRecord,
      });
    }
  );

  app.post(
    '/api/cloud/autonomy/auto-progress',
    runtime.requirePermission('MAS_AUTONOMY_PROMOTE') as express.RequestHandler,
    asyncRoute<AuthedRequest>(async (req, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const runAllAvailableSteps =
        body.runAllAvailableSteps === undefined ? true : Boolean(body.runAllAvailableSteps);
      const force = Boolean(body.force);

      const progression = await stepAutonomousProgression(runtime, {
        runAllAvailableSteps,
        force,
      });

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'CLOUD_AUTONOMY_AUTO_PROGRESS_INVOKED',
        details: `Steps=${progression.stepsExecuted} · ${progression.previousLevel} -> ${progression.currentLevel} · ${progression.note}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        progression,
        overview: buildCloudAutonomyOverview(runtime),
        l0Checklist: evaluateL0ReadinessChecklist(runtime),
        l1Checklist: evaluateL1ReadinessChecklist(runtime),
        auditRecord,
      });
    }) as express.RequestHandler
  );

  app.post(
    '/api/cloud/autonomy/promote',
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
          action: 'CLOUD_AUTONOMY_PROMOTION_BLOCKED',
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
          overview: buildCloudAutonomyOverview(runtime),
          auditRecord,
        });
      }

      const { state: nextMasState, version } = appendSystemConfigVersion(masState, {
        authoredBy: requesterEmail,
        approvedBy: `${principal.role} (${principal.email})`,
        summary: `Cloud Autonomy ADR ${promotion.adr.adrId}: ${masState.autonomyLevel} -> ${targetLevel}`,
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
        action: 'CLOUD_AUTONOMY_PROMOTION_APPROVED',
        details: `${promotion.adr.adrId} -> ${targetLevel} (Config v${version.versionNumber})`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        adr: promotion.adr,
        version,
        overview: buildCloudAutonomyOverview(runtime),
        auditRecord,
      });
    }
  );
}
