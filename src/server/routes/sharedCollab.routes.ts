// EADI-11 Authenticated REST Routes for Shared Dashboards, Synchronized Sessions,
// Presenter Lease Handover, Screen Broadcasting, Collaborative Research & Strict Privilege Isolation.
import express from 'express';
import {
  COLLAB_FORBIDDEN_PRIVILEGES,
  type BroadcastableSurfaceId,
  type CollaborationRole,
  isCollabForbiddenPrivilege,
} from '../../domain/sharedCollaboration.ts';
import { isProhibitedInterventionAction } from '../../domain/architectureGovernanceContracts.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  type CollabActor,
  assignParticipantCollabRole,
  checkPrivilegedActionIsolation,
  controlSessionLifecycle,
  createCollabAnnotation,
  createCollabSession,
  getCollabSession,
  joinCollabSession,
  listCollabSessions,
  listSharedDashboards,
  managePresenterLease,
  manageScreenBroadcast,
  replyCollabAnnotation,
  saveSharedDashboard,
  sendCollabChatMessage,
  syncSessionViewport,
  updateCollabAnnotation,
} from '../services/sharedCollabService.ts';

function toActor(req: AuthedRequest): CollabActor {
  const p = req.principal!;
  return {
    email: p.email,
    displayName: p.displayName || p.email,
    operatorRole: p.role,
  };
}

export function registerSharedCollabRoutes(app: express.Express, runtime: AtlasRuntime) {
  const requireAuth = runtime.requireAuth as unknown as express.RequestHandler;

  // Scope G Firewall: Block any forbidden privilege embedded on /api/collab/* routes immediately
  app.use('/api/collab', requireAuth, (req: AuthedRequest, res, next) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const candidateAction = String(
      body.privilegedAction ?? body.commandType ?? body.actionType ?? ''
    )
      .trim()
      .toUpperCase();
    if (
      candidateAction &&
      (isCollabForbiddenPrivilege(candidateAction) || isProhibitedInterventionAction(candidateAction))
    ) {
      const blocked = checkPrivilegedActionIsolation(
        runtime,
        toActor(req),
        candidateAction,
        typeof req.params?.sessionId === 'string' ? req.params.sessionId : undefined
      );
      return res.status(blocked.httpStatus).json(blocked);
    }
    next();
  });

  // Explicit Zero-Privilege Boundary verification endpoint (Scope G)
  app.post('/api/collab/privileged-guard', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = String(body.action ?? body.actionType ?? 'SUBMIT_LIVE_ORDER');
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined;
    const blocked = checkPrivilegedActionIsolation(runtime, toActor(req), action, sessionId);
    return res.status(blocked.httpStatus).json(blocked);
  });

  app.get('/api/collab/boundary', requireAuth, (_req, res) => {
    return res.json({
      success: true,
      liveTradingEnabled: false,
      operatingMode: 'L0_SHADOW_PAPER',
      riskGuardianIsolated: true,
      forbiddenPrivileges: COLLAB_FORBIDDEN_PRIVILEGES,
    });
  });

  // Scope A: Shared Dashboards
  app.get('/api/collab/dashboards', requireAuth, (_req, res) => {
    return res.json({
      success: true,
      dashboards: listSharedDashboards(runtime),
    });
  });

  app.post('/api/collab/dashboards', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = saveSharedDashboard(runtime, toActor(req), {
      dashboardId: typeof body.dashboardId === 'string' ? body.dashboardId : undefined,
      name: String(body.name ?? 'Shared Desk Layout'),
      instrument: String(body.instrument ?? 'BTC/USD'),
      timeframe: String(body.timeframe ?? '15M'),
      activeTab: body.activeTab as never,
      chartConfig:
        body.chartConfig && typeof body.chartConfig === 'object'
          ? (body.chartConfig as Record<string, unknown>)
          : undefined,
      filters:
        body.filters && typeof body.filters === 'object'
          ? (body.filters as Record<string, unknown>)
          : undefined,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, dashboard: out.data });
  });

  // Scope B: Synchronized Sessions
  app.get('/api/collab/sessions', requireAuth, (_req, res) => {
    return res.json({
      success: true,
      sessions: listCollabSessions(runtime),
    });
  });

  app.post('/api/collab/sessions', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = createCollabSession(runtime, toActor(req), {
      title: typeof body.title === 'string' ? body.title : undefined,
      instrument: typeof body.instrument === 'string' ? body.instrument : undefined,
      timeframe: typeof body.timeframe === 'string' ? body.timeframe : undefined,
      activeTab: body.activeTab as never,
      leaseTtlSec: typeof body.leaseTtlSec === 'number' ? body.leaseTtlSec : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  app.get('/api/collab/sessions/:sessionId', requireAuth, (req: AuthedRequest, res) => {
    const session = getCollabSession(runtime, req.params.sessionId);
    if (!session) {
      return res.status(404).json({ success: false, error: 'SESSION_NOT_FOUND' });
    }
    return res.json({ success: true, session });
  });

  app.post('/api/collab/sessions/:sessionId/join', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = joinCollabSession(runtime, toActor(req), {
      sessionId: req.params.sessionId,
      inviteCode: typeof body.inviteCode === 'string' ? body.inviteCode : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  app.post('/api/collab/join-by-invite', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = joinCollabSession(runtime, toActor(req), {
      inviteCode: typeof body.inviteCode === 'string' ? body.inviteCode : '',
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope F: Server-side RBAC Role Assignment (OWNER only)
  app.post('/api/collab/sessions/:sessionId/roles', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = assignParticipantCollabRole(
      runtime,
      req.params.sessionId,
      toActor(req),
      String(body.targetEmail ?? ''),
      String(body.collabRole ?? '') as CollaborationRole
    );
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope B: Presenter Lease / Expiry / Handover / Revocation
  app.post('/api/collab/sessions/:sessionId/lease', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = managePresenterLease(runtime, req.params.sessionId, toActor(req), {
      action: String(body.action ?? 'ACQUIRE').toUpperCase() as 'ACQUIRE' | 'HANDOVER' | 'RELEASE' | 'REVOKE',
      targetEmail: typeof body.targetEmail === 'string' ? body.targetEmail : undefined,
      ttlSec: typeof body.ttlSec === 'number' ? body.ttlSec : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope B: Shared Viewport Broadcast & Private Follow-Presenter Toggle
  app.post('/api/collab/sessions/:sessionId/viewport', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = syncSessionViewport(runtime, req.params.sessionId, toActor(req), {
      instrument: typeof body.instrument === 'string' ? body.instrument : undefined,
      timeframe: typeof body.timeframe === 'string' ? body.timeframe : undefined,
      activeTab: body.activeTab as never,
      chartConfig:
        body.chartConfig && typeof body.chartConfig === 'object'
          ? (body.chartConfig as Record<string, unknown>)
          : undefined,
      filters:
        body.filters && typeof body.filters === 'object'
          ? (body.filters as Record<string, unknown>)
          : undefined,
      followPresenter: typeof body.followPresenter === 'boolean' ? body.followPresenter : undefined,
      privateTab: body.privateTab as never,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope B: Pause / Resume / Terminate / Revoke / Remove Participant
  app.post('/api/collab/sessions/:sessionId/lifecycle', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = controlSessionLifecycle(runtime, req.params.sessionId, toActor(req), {
      action: String(body.action ?? '').toUpperCase() as
        | 'PAUSE'
        | 'RESUME'
        | 'TERMINATE'
        | 'REVOKE'
        | 'REMOVE_PARTICIPANT',
      targetEmail: typeof body.targetEmail === 'string' ? body.targetEmail : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope C: Screen Broadcast Controls
  app.post('/api/collab/sessions/:sessionId/broadcast', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = manageScreenBroadcast(runtime, req.params.sessionId, toActor(req), {
      action: String(body.action ?? '').toUpperCase() as
        | 'CONSENT'
        | 'START'
        | 'STOP'
        | 'SUBSCRIBE'
        | 'UNSUBSCRIBE'
        | 'TERMINATE'
        | 'PUSH_FRAME',
      captureConsentGranted:
        typeof body.captureConsentGranted === 'boolean' ? body.captureConsentGranted : undefined,
      sharedSurface:
        typeof body.sharedSurface === 'string'
          ? (body.sharedSurface as BroadcastableSurfaceId)
          : undefined,
      frameSummary:
        body.frameSummary && typeof body.frameSummary === 'object'
          ? (body.frameSummary as Record<string, unknown>)
          : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });

  // Scope D: Collaborative Research Annotations & Replies (with 409 Optimistic Concurrency)
  app.post('/api/collab/sessions/:sessionId/annotations', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = createCollabAnnotation(runtime, req.params.sessionId, toActor(req), {
      subjectKind: (typeof body.subjectKind === 'string' ? body.subjectKind : 'GENERAL') as never,
      subjectId: String(body.subjectId ?? 'BTC/USD'),
      title: String(body.title ?? ''),
      body: String(body.body ?? ''),
      evidenceRef:
        body.evidenceRef && typeof body.evidenceRef === 'object'
          ? (body.evidenceRef as never)
          : undefined,
    });
    return res.status(out.httpStatus).json({ success: out.ok, ...out, annotation: out.data });
  });

  app.patch('/api/collab/sessions/:sessionId/annotations/:annotationId', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = updateCollabAnnotation(
      runtime,
      req.params.sessionId,
      req.params.annotationId,
      toActor(req),
      {
        expectedVersion: Number(body.expectedVersion ?? 0),
        title: typeof body.title === 'string' ? body.title : undefined,
        body: typeof body.body === 'string' ? body.body : undefined,
        resolved: typeof body.resolved === 'boolean' ? body.resolved : undefined,
      }
    );
    return res.status(out.httpStatus).json({ success: out.ok, ...out, annotation: out.data });
  });

  app.post('/api/collab/sessions/:sessionId/annotations/:annotationId/replies', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = replyCollabAnnotation(
      runtime,
      req.params.sessionId,
      req.params.annotationId,
      toActor(req),
      String(body.body ?? '')
    );
    return res.status(out.httpStatus).json({ success: out.ok, ...out, annotation: out.data });
  });

  // Scope E: Live Session Chat
  app.post('/api/collab/sessions/:sessionId/chat', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const out = sendCollabChatMessage(
      runtime,
      req.params.sessionId,
      toActor(req),
      String(body.body ?? '')
    );
    return res.status(out.httpStatus).json({ success: out.ok, ...out, session: out.data });
  });
}
