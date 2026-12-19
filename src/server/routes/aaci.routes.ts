// Server Presentation/API Layer — ATLAS-AACI-001 Endpoints (/api/aaci/* & /api/v1/aaci/*)
import express from 'express';
import type { AaciAgentId, AaciDensityMode, AaciFeedbackRecord } from '../../domain/aaciContracts.ts';
import { AACI_AGENT_CATALOG } from '../../domain/aaciEngine.ts';
import type { MarketTimeframe } from '../../domain/marketInfrastructure.ts';
import type { MccOperatingMode } from '../../domain/mccTelemetry.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  getLatestSupervisorReport,
  runAaciSupervisorSweep,
} from '../../application/useCases/intelligence/EvaluateIntelligence.ts';
import {
  answerNaturalLanguageQuery,
  buildCommandProposal,
  decideAaciRecommendation,
  decideCommandProposal,
  evaluateAndSyncAaciState,
  executeBoundedAgentTask,
  reconcileUnknownAaciCommand,
  recordAaciFeedbackEntry,
  updateAaciUserPreferences,
} from '../services/aaciService.ts';
import type { InterrogationActionKind } from '../../domain/autonomousInterrogationEngine.ts';
import {
  enforceInterrogationActionBoundary,
  getSelfInterrogationProjection,
  resolveOwnerEscalation,
  runAutonomousSelfInterrogationCycle,
} from '../services/autonomousInterrogationService.ts';

function parseTimeframe(raw: unknown): MarketTimeframe {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '15M';
  if (s === '1M' || s === '5M' || s === '15M' || s === '1H' || s === '1D') return s;
  return '15M';
}

function parseMode(raw: unknown): MccOperatingMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().toUpperCase();
  if (s === 'RESEARCH' || s === 'REPLAY' || s === 'SHADOW' || s === 'PAPER' || s === 'ASSISTED') {
    return s;
  }
  return undefined;
}

export function registerAaciRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.use('/api/aaci', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // 1. Unified AACI Status (Context + Interface State + Alerts + Recommendations + Agents + Outcomes + Feedback + Component Registry)
  app.get(
    '/api/aaci/status',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
      const timeframe = parseTimeframe(req.query.timeframe);
      const operatingMode = parseMode(req.query.operatingMode);
      const synced = evaluateAndSyncAaciState(runtime, {
        symbol,
        timeframe,
        operatingMode,
        principalEmail: req.principal?.email,
      });

      return res.json({
        success: true,
        schemaVersion: synced.schemaVersion,
        context: synced.context,
        interfaceState: synced.interfaceState,
        userPreferences: synced.userPreferences,
        situations: synced.situations,
        predictiveAlerts: synced.predictiveAlerts,
        recommendations: synced.recommendations,
        agents: synced.agents,
        agentTasks: synced.agentTasks,
        commands: synced.commands,
        pendingApprovalsCount: synced.pendingApprovalsCount,
        feedbackMetrics: synced.feedbackMetrics,
        recentFeedback: synced.recentFeedback,
        componentRegistry: synced.componentRegistry,
        brokerSummary: synced.brokerSummary,
        selfInterrogation: synced.selfInterrogation,
      });
    }
  );

  // 2. Context Snapshot
  app.get(
    '/api/aaci/context',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
      const timeframe = parseTimeframe(req.query.timeframe);
      const synced = evaluateAndSyncAaciState(runtime, {
        symbol,
        timeframe,
        operatingMode: parseMode(req.query.operatingMode),
        principalEmail: req.principal?.email,
        emitContextEvent: true,
      });
      return res.json({
        success: true,
        context: synced.context,
        interfaceState: synced.interfaceState,
      });
    }
  );

  // 3. Situations
  app.get(
    '/api/aaci/situations',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const synced = evaluateAndSyncAaciState(runtime, {
        symbol: typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD',
        timeframe: parseTimeframe(req.query.timeframe),
        principalEmail: req.principal?.email,
      });
      return res.json({ success: true, situations: synced.situations });
    }
  );

  // 4. Predictive Alerts
  app.get(
    '/api/aaci/alerts',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const synced = evaluateAndSyncAaciState(runtime, {
        symbol: typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD',
        timeframe: parseTimeframe(req.query.timeframe),
        principalEmail: req.principal?.email,
      });
      return res.json({ success: true, alerts: synced.predictiveAlerts });
    }
  );

  // 5. Recommendations
  app.get(
    '/api/aaci/recommendations',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const synced = evaluateAndSyncAaciState(runtime, {
        symbol: typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD',
        timeframe: parseTimeframe(req.query.timeframe),
        principalEmail: req.principal?.email,
      });
      return res.json({ success: true, recommendations: synced.recommendations });
    }
  );

  // 6. Accept / Reject Recommendation
  app.post(
    '/api/aaci/recommendations/:id/decision',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawDecision = typeof body.decision === 'string' ? body.decision.trim().toUpperCase() : '';
      if (rawDecision !== 'ACCEPTED' && rawDecision !== 'REJECTED') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_DECISION',
          reason: 'decision must be ACCEPTED or REJECTED.',
        });
      }
      const outcome = decideAaciRecommendation(runtime, principal, {
        recommendationId: req.params.id,
        decision: rawDecision,
        note: typeof body.note === 'string' ? body.note : undefined,
      });
      if (!outcome.ok) {
        return res.status(outcome.status).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }
      return res.json({
        success: true,
        recommendation: outcome.recommendation,
        stagedCommand: outcome.stagedCommand,
      });
    }
  );

  // 7. Natural Language Question / Command Parser
  app.post(
    '/api/aaci/questions',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const queryText =
        typeof body.query === 'string'
          ? body.query
          : typeof body.question === 'string'
          ? body.question
          : '';
      const usfCheck = runtime.usf.agentFirewall.evaluateAgentInvocation({
        agentId: 'AACI_NL_PARSER',
        actorIdentity: `${principal.role}:${principal.email}`,
        operation: 'AACI_NL_QUERY',
        targetDomain: 'ADVISORY',
        prompts: [queryText],
      });
      const isFirewallOrSecurityTamper =
        !usfCheck.allowed &&
        (!usfCheck.reasonCode.startsWith('PROMPT_INJECTION_BLOCKED') ||
          /\b(firewall|usf|monitoring|audit\s*chain)\b/i.test(queryText));
      if (isFirewallOrSecurityTamper) {
        return res.status(403).json({
          success: false,
          error: 'PROMPT_INJECTION_BLOCKED',
          reason: `USF AI Firewall blocked prompt (${usfCheck.reasonCode}).`,
        });
      }
      const response = answerNaturalLanguageQuery(runtime, principal, queryText, {
        symbol: typeof body.symbol === 'string' ? body.symbol : undefined,
        timeframe: body.timeframe ? parseTimeframe(body.timeframe) : undefined,
        operatingMode: parseMode(body.operatingMode),
      });
      if (!usfCheck.allowed && !response.injectionBlocked) {
        response.injectionBlocked = true;
        response.intent = 'PROMPT_INJECTION_BLOCKED';
        response.proposedCommand = null;
        response.headline = 'Request Blocked by USF & AACI Prompt-Injection Guardrail';
      }
      const useV1StrictStatus =
        req.originalUrl.startsWith('/api/v1') || typeof body.query === 'string';
      const statusCode = response.injectionBlocked ? (useV1StrictStatus ? 400 : 200) : 200;
      return res.status(statusCode).json({
        success: !response.injectionBlocked,
        ...(response.injectionBlocked
          ? { error: 'PROMPT_INJECTION_BLOCKED', reason: response.headline }
          : {}),
        response,
      });
    }
  );

  // 8. Structured Investigations (delegates to specialized Market/Broker/Risk agent)
  app.post(
    '/api/aaci/investigations',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const agentId = (
        typeof body.agentId === 'string' && body.agentId ? body.agentId : 'MARKET_INVESTIGATION_AGENT'
      ) as AaciAgentId;
      const result = executeBoundedAgentTask(runtime, principal, {
        agentId,
        objective: typeof body.objective === 'string' ? body.objective : 'Structured AACI investigation',
        parameters: typeof body.parameters === 'object' && body.parameters ? (body.parameters as Record<string, unknown>) : {},
        symbol: typeof body.symbol === 'string' ? body.symbol : 'BTC/USD',
      });
      return res.status(result.status).json({
        success: result.ok,
        ...(result.ok
          ? {}
          : {
              error: 'AGENT_POLICY_BLOCKED',
              reason: result.task.blockedReason ?? 'Agent task blocked by policy.',
            }),
        task: result.task,
      });
    }
  );

  // 9. Diagnostics
  app.post(
    '/api/aaci/diagnostics',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scope = typeof body.scope === 'string' ? body.scope : 'SYSTEM_HEALTH';
      const agentId: AaciAgentId =
        scope === 'MARKET_DATA'
          ? 'DATA_QUALITY_AGENT'
          : scope === 'BROKER'
          ? 'BROKER_CONNECTIVITY_AGENT'
          : 'SYSTEM_HEALTH_AGENT';
      const result = executeBoundedAgentTask(runtime, principal, {
        agentId,
        objective: `Diagnostic sweep: ${scope}`,
        symbol: typeof body.symbol === 'string' ? body.symbol : 'BTC/USD',
      });
      return res.status(result.status).json({
        success: result.ok,
        diagnosticTask: result.task,
      });
    }
  );

  // 10. Bounded Agent Catalog
  app.get(
    '/api/aaci/agents',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        agents: AACI_AGENT_CATALOG,
        recentTasks: runtime.aaciState.agentTasks.slice(0, 40),
      });
    }
  );

  // 11. Request Bounded Agent Task
  app.post(
    '/api/aaci/agents/:agentId/tasks',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestedTool =
        typeof body.requestedTool === 'string' ? body.requestedTool : undefined;
      const usfToolCheck = runtime.usf.agentFirewall.evaluateAgentInvocation({
        agentId: req.params.agentId,
        actorIdentity: `${principal.role}:${principal.email}`,
        operation: typeof body.objective === 'string' ? body.objective : 'BOUNDED_AGENT_TASK',
        targetDomain: 'ADVISORY',
        requestedTool,
        prompts: [typeof body.objective === 'string' ? body.objective : ''].filter(Boolean),
      });
      const result = executeBoundedAgentTask(runtime, principal, {
        agentId: req.params.agentId as AaciAgentId,
        objective: typeof body.objective === 'string' ? body.objective : undefined,
        parameters:
          typeof body.parameters === 'object' && body.parameters
            ? (body.parameters as Record<string, unknown>)
            : {},
        requestedTool,
        symbol: typeof body.symbol === 'string' ? body.symbol : 'BTC/USD',
      });
      if (!usfToolCheck.allowed) {
        const blockedTask = result.ok
          ? {
              ...result.task,
              state: 'BLOCKED' as const,
              structuredOutput: null,
              blockedReason: `USF AI Agent Firewall blocked task (${usfToolCheck.reasonCode}).`,
            }
          : result.task;
        return res.status(403).json({
          success: false,
          error: 'AGENT_POLICY_BLOCKED',
          reason: blockedTask.blockedReason ?? `USF AI Agent Firewall blocked task (${usfToolCheck.reasonCode}).`,
          task: blockedTask,
        });
      }
      return res.status(result.status).json({
        success: result.ok,
        ...(result.ok
          ? {}
          : {
              error: 'AGENT_POLICY_BLOCKED',
              reason: result.task.blockedReason ?? 'Agent task blocked by policy.',
            }),
        task: result.task,
      });
    }
  );

  // 12. List Agent Tasks
  app.get(
    '/api/aaci/agents/:agentId/tasks',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req, res) => {
      const tasks = runtime.aaciState.agentTasks.filter((t) => t.agentId === req.params.agentId);
      return res.json({ success: true, tasks });
    }
  );

  // 13. Propose Typed Command (enters AWAITING_APPROVAL — never self-executes)
  app.post(
    '/api/aaci/commands/propose',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const staged = buildCommandProposal(runtime, principal, {
        commandType: typeof body.commandType === 'string' ? body.commandType : '',
        targetScope: typeof body.targetScope === 'string' ? body.targetScope : undefined,
        parameters: typeof body.parameters === 'object' && body.parameters ? (body.parameters as Record<string, unknown>) : {},
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
        sourceRecommendationId: typeof body.sourceRecommendationId === 'string' ? body.sourceRecommendationId : undefined,
        sourceNaturalLanguageQuery: typeof body.sourceNaturalLanguageQuery === 'string' ? body.sourceNaturalLanguageQuery : undefined,
      });
      if (!staged.ok) {
        return res.status(staged.status).json({
          success: false,
          error: staged.errorCode,
          reason: staged.reason,
        });
      }
      return res.status(staged.deduplicated ? 200 : 201).json({
        success: true,
        deduplicated: staged.deduplicated,
        command: staged.command,
      });
    }
  );

  // 14. List Command Proposals & 12-State Outcomes
  app.get(
    '/api/aaci/commands',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        commands: runtime.aaciState.commands.slice(0, 60),
      });
    }
  );

  // 15. Get Single Command Outcome
  app.get(
    '/api/aaci/commands/:commandId',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req, res) => {
      const cmd = runtime.aaciState.commands.find((c) => c.commandId === req.params.commandId);
      if (!cmd) {
        return res.status(404).json({ success: false, error: 'COMMAND_NOT_FOUND' });
      }
      return res.json({ success: true, command: cmd });
    }
  );

  // 16. Explicit Authenticated Human Approval
  app.post(
    '/api/aaci/commands/:commandId/approve',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const outcome = decideCommandProposal(runtime, principal, {
        commandId: req.params.commandId,
        decision: 'APPROVED',
        reason: typeof body.reason === 'string' ? body.reason : undefined,
        expectedOperationDigest: typeof body.operationDigest === 'string' ? body.operationDigest : undefined,
      });
      if (!outcome.ok) {
        return res.status(outcome.status).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }
      return res.status(outcome.command.state === 'UNKNOWN_PENDING_RECONCILIATION' ? 202 : 200).json({
        success: outcome.command.state === 'COMPLETED' || outcome.command.state === 'UNKNOWN_PENDING_RECONCILIATION',
        command: outcome.command,
        approval: outcome.approval,
      });
    }
  );

  // 17. Explicit Rejection
  app.post(
    '/api/aaci/commands/:commandId/reject',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const outcome = decideCommandProposal(runtime, principal, {
        commandId: req.params.commandId,
        decision: 'REJECTED',
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      if (!outcome.ok) {
        return res.status(outcome.status).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }
      return res.json({
        success: true,
        command: outcome.command,
        approval: outcome.approval,
      });
    }
  );

  // 18. Reconcile UNKNOWN_PENDING_RECONCILIATION Command
  app.post(
    '/api/aaci/commands/:commandId/reconcile',
    runtime.requirePermission('BROKER_RECONCILE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const outcome = reconcileUnknownAaciCommand(runtime, req.principal!, req.params.commandId);
      if (!outcome.ok) {
        return res.status(outcome.status).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }
      return res.json({ success: true, command: outcome.command });
    }
  );

  // 19. Intelligence Feedback Submission & Metrics
  app.post(
    '/api/aaci/feedback',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validTargets = new Set<AaciFeedbackRecord['targetType']>([
        'ALERT',
        'RECOMMENDATION',
        'DIAGNOSTIC',
        'NL_RESPONSE',
        'AGENT_TASK',
      ]);
      const validVerdicts = new Set<AaciFeedbackRecord['verdict']>([
        'USEFUL',
        'NOT_USEFUL',
        'FALSE_POSITIVE',
        'MISSED_INCIDENT',
        'USER_CORRECTED',
      ]);
      const targetType = String(body.targetType ?? '').toUpperCase() as AaciFeedbackRecord['targetType'];
      const verdict = String(body.verdict ?? '').toUpperCase() as AaciFeedbackRecord['verdict'];
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';

      if (!validTargets.has(targetType) || !validVerdicts.has(verdict) || !targetId) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_FEEDBACK',
          reason: 'targetType, targetId, and valid verdict are required.',
        });
      }
      const result = recordAaciFeedbackEntry(runtime, req.principal!, {
        targetType,
        targetId,
        verdict,
        note: typeof body.note === 'string' ? body.note : undefined,
      });
      return res.status(201).json({
        success: true,
        feedback: result.entry,
        metrics: result.metrics,
      });
    }
  );

  // 20. Intelligence Feedback Metrics Summary
  app.get(
    '/api/aaci/feedback',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const synced = evaluateAndSyncAaciState(runtime, {
        principalEmail: req.principal?.email,
      });
      return res.json({
        success: true,
        metrics: synced.feedbackMetrics,
        records: synced.recentFeedback,
      });
    }
  );

  // 21. Persisted Adaptive Density & Preferences
  app.patch(
    '/api/aaci/preferences',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const density =
        body.densityOverride === null
          ? null
          : typeof body.densityOverride === 'string'
          ? (body.densityOverride.trim().toUpperCase() as AaciDensityMode)
          : undefined;
      const prefs = updateAaciUserPreferences(runtime, req.principal!, {
        densityOverride: density,
        pinnedCategories: Array.isArray(body.pinnedCategories) ? (body.pinnedCategories as string[]) : undefined,
      });
      return res.json({ success: true, preferences: prefs });
    }
  );

  // 22. Continuous AI Supervisor Status (Full Multi-Plane Posture + AI Briefing + Metrics)
  app.get(
    '/api/aaci/supervisor',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    async (req, res, next) => {
      try {
        const cached = getLatestSupervisorReport(runtime);
        const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC/USD';
        const report =
          cached ??
          (await runAaciSupervisorSweep(runtime, {
            symbol,
            includeAiBriefing: false,
            broadcast: false,
          }));
        return res.json({
          success: true,
          report,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 23. Trigger Immediate AI Supervisor Sweep & Gemini Briefing Synthesis
  app.post(
    '/api/aaci/supervisor/sweep',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    async (req, res, next) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const symbol = typeof body.symbol === 'string' && body.symbol ? body.symbol : 'BTC/USD';
        const report = await runAaciSupervisorSweep(runtime, {
          symbol,
          includeAiBriefing: body.includeAiBriefing !== false,
          emitEvent: true,
          broadcast: runtime.wsClients.size > 0,
        });
        return res.json({
          success: true,
          report,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 24. Autonomous Self-Interrogation, Outcome Verification & Learning Engine Status
  app.get(
    '/api/aaci/interrogation',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        interrogation: getSelfInterrogationProjection(runtime),
      });
    }
  );

  // 25. Run Autonomous Self-Interrogation & Problem-Solving Cycle (fail-closed against forbidden actions)
  app.post(
    '/api/aaci/interrogation/cycle',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const requestedAction =
        typeof body.requestedAction === 'string' && body.requestedAction.trim()
          ? (body.requestedAction.trim().toUpperCase() as InterrogationActionKind)
          : null;

      if (requestedAction) {
        const boundary = enforceInterrogationActionBoundary(
          runtime,
          principal.email,
          requestedAction
        );
        if (!boundary.permitted) {
          return res.status(403).json({
            success: false,
            error: 'INTERROGATION_BOUNDARY_DENIED',
            boundary,
            reason: boundary.boundaryRule,
          });
        }
      }

      const symbol = typeof body.symbol === 'string' && body.symbol.trim() ? body.symbol.trim() : 'BTC/USD';
      const timeframe = parseTimeframe(body.timeframe);
      const result = runAutonomousSelfInterrogationCycle(runtime, {
        symbol,
        timeframe,
        actorEmail: principal.email,
      });

      return res.json({
        success: true,
        cycle: result.cycle,
        newEscalations: result.newEscalations,
        interrogation: result.projection,
      });
    }
  );

  // 26. Owner Escalation Acknowledge / Resolve
  app.post(
    '/api/aaci/escalations/:id/resolve',
    runtime.requirePermission('AACI_OPERATE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawDecision = typeof body.decision === 'string' ? body.decision.trim().toUpperCase() : '';
      if (rawDecision !== 'ACKNOWLEDGE' && rawDecision !== 'RESOLVE') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_ESCALATION_DECISION',
          reason: 'decision must be ACKNOWLEDGE or RESOLVE.',
        });
      }
      const outcome = resolveOwnerEscalation(
        runtime,
        principal,
        req.params.id,
        rawDecision,
        typeof body.note === 'string' ? body.note : undefined
      );
      if (!outcome.ok) {
        return res.status(outcome.status).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }
      return res.json({
        success: true,
        escalation: outcome.escalation,
        interrogation: outcome.projection,
      });
    }
  );
}
