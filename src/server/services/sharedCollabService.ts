// EADI-11 Server-Authoritative Shared Screens, Live Synchronized Sessions,
// Presenter Lease Management, Screen Broadcasting, Collaborative Research Annotations & RBAC Service.
// Strictly isolated from execution, capital allocation, Risk Guardian grants, Kill Switch, and broker keys.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { resolveStateFilePath } from '../../lib/durableServerStore.ts';
import {
  COLLAB_FORBIDDEN_PRIVILEGES,
  type BroadcastableSurfaceId,
  type CollabAnnotation,
  type CollabAuditEvent,
  type CollabParticipant,
  type CollaborationPermission,
  type CollaborationRole,
  type PresenterLeaseState,
  type SharedCollabSession,
  type SharedDashboardPreset,
  hasCollabPermission,
  isCollabForbiddenPrivilege,
  isPresenterLeaseExpired,
  mapOperatorRoleToDefaultCollabRole,
  redactCollaborationExposure,
} from '../../domain/sharedCollaboration.ts';
import {
  type InvestigationRequest,
  isProhibitedInterventionAction,
} from '../../domain/architectureGovernanceContracts.ts';
import type { OperatorRole } from '../../domain/authSecurity.ts';
import type { DeskTab } from '../../types/atlas.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

export interface CollabActor {
  email: string;
  displayName: string;
  operatorRole: OperatorRole;
}

export interface CollabServiceResult<T = unknown> {
  httpStatus: number;
  ok: boolean;
  error?: string;
  reason?: string;
  data?: T;
}

interface SharedCollabStore {
  dashboards: SharedDashboardPreset[];
  sessions: Map<string, SharedCollabSession>;
}

export type CollabRoomBroadcaster = (
  sessionId: string,
  event: {
    type:
      | 'COLLAB_SESSION_SYNC'
      | 'COLLAB_VIEWPORT_SYNC'
      | 'COLLAB_BROADCAST_FRAME'
      | 'COLLAB_PRESENCE_UPDATE'
      | 'COLLAB_CHAT_MESSAGE'
      | 'COLLAB_ANNOTATION_UPDATED'
      | 'COLLAB_SESSION_TERMINATED';
    sessionId: string;
    payload: Record<string, unknown>;
    serverTime: string;
  },
  eligibleEmails?: string[]
) => void;

const collabStoreByRuntime = new WeakMap<AtlasRuntime, SharedCollabStore>();
const collabBroadcasterByRuntime = new WeakMap<AtlasRuntime, CollabRoomBroadcaster>();

const ALLOWED_DESK_TABS = new Set<string>([
  'COMMAND_CENTRE',
  'EXECUTION_DESK',
  'PORTFOLIO_LEDGER',
  'QUANTITATIVE_RESEARCH',
  'MARKET_HEATMAP',
  'AI_INTELLIGENCE',
  'STRATEGY_LAB',
  'BROKER_DASHBOARD',
  'MARKET_INFRA',
  'SYSTEM_ADMIN',
  'MARKET_OBSERVATORY',
  'PNL_FORENSICS',
  'RISK_CAPITAL',
  'VERIFICATION_CENTER',
  'ALERT_CONSOLE',
  'SAGA_SEQUENCE',
  'INSTRUMENT_MASTER',
  'SMS_MONITOR',
  'CLOUD_AUTONOMY',
  'URA_LEDGER',
  'TOPOLOGY',
  'ARATE_ENGINE',
  'CODEBASE_DDD',
  'AUDIT_GOVERNANCE',
  'SHARED_COLLAB',
]);

function normalizeDeskTab(raw: unknown, fallback: DeskTab = 'COMMAND_CENTRE'): DeskTab {
  if (typeof raw === 'string' && ALLOWED_DESK_TABS.has(raw.trim())) {
    return raw.trim() as DeskTab;
  }
  return fallback;
}

const VALID_BROADCAST_SURFACES = new Set<BroadcastableSurfaceId>([
  'COMMAND_CENTRE',
  'ARATE_ENGINE',
  'MARKET_OBSERVATORY',
  'TOPOLOGY',
  'CODEBASE_DDD',
  'AUDIT_GOVERNANCE',
  'SHARED_COLLAB',
]);

const VALID_COLLAB_ROLES = new Set<CollaborationRole>([
  'OWNER',
  'PRESENTER',
  'ANALYST',
  'VIEWER',
  'AUDITOR',
]);

interface PersistedCollabStateFile {
  version: 1;
  savedAtUtc: string;
  dashboards: SharedDashboardPreset[];
  sessions: SharedCollabSession[];
}

function resolveCollabStorePath(runtime: AtlasRuntime): string {
  const basePath = runtime.stateFilePath ? path.resolve(runtime.stateFilePath) : resolveStateFilePath();
  const dir = path.dirname(basePath);
  const ext = path.extname(basePath) || '.json';
  const stem = path.basename(basePath, ext);
  return path.join(dir, `${stem}.collab.json`);
}

function persistCollabStore(runtime: AtlasRuntime, store: SharedCollabStore): void {
  try {
    const filePath = resolveCollabStorePath(runtime);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const payload: PersistedCollabStateFile = {
      version: 1,
      savedAtUtc: new Date().toISOString(),
      dashboards: store.dashboards.slice(0, 100),
      sessions: Array.from(store.sessions.values()).slice(0, 100),
    };
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Best-effort durable sync; do not crash collaboration endpoint on ephemeral FS
  }
}

function getCollabStore(runtime: AtlasRuntime): SharedCollabStore {
  let store = collabStoreByRuntime.get(runtime);
  if (!store) {
    const nowIso = new Date().toISOString();
    const defaultDashboard: SharedDashboardPreset = {
      dashboardId: 'DASH-EXEC-OVERVIEW',
      name: 'Executive L0 Risk & Market Briefing',
      instrument: 'BTC/USD',
      timeframe: '15M',
      activeTab: 'COMMAND_CENTRE',
      chartConfig: {
        showOrderBlocks: true,
        showLiquiditySweeps: true,
        showVolumeProfile: true,
        density: 'STANDARD',
      },
      filters: {
        assetClass: 'ALL',
        regimeFilter: 'ALL',
        evidenceFilter: 'RUNTIME_VERIFIED',
      },
      version: 1,
      updatedBy: 'atlas.system@atlas.local',
      updatedAtUtc: nowIso,
      savedByRole: 'OWNER',
    };
    store = {
      dashboards: [defaultDashboard],
      sessions: new Map<string, SharedCollabSession>(),
    };

    try {
      const filePath = resolveCollabStorePath(runtime);
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedCollabStateFile>;
        if (parsed && parsed.version === 1) {
          if (Array.isArray(parsed.dashboards) && parsed.dashboards.length > 0) {
            store.dashboards = parsed.dashboards;
          }
          if (Array.isArray(parsed.sessions)) {
            for (const sess of parsed.sessions) {
              if (sess && typeof sess.sessionId === 'string') {
                // Reset transient WS connected flags cleanly on cold boot
                sess.participants = Array.isArray(sess.participants)
                  ? sess.participants.map((p) => ({ ...p, connected: false }))
                  : [];
                store.sessions.set(sess.sessionId, sess);
              }
            }
          }
        }
      }
    } catch {
      // Corrupt or unreadable collab cache falls back cleanly to default store
    }

    collabStoreByRuntime.set(runtime, store);
  }
  return store;
}

export function registerCollabRoomBroadcaster(
  runtime: AtlasRuntime,
  broadcaster: CollabRoomBroadcaster
): void {
  collabBroadcasterByRuntime.set(runtime, broadcaster);
}

function emitCollabRoomEvent(
  runtime: AtlasRuntime,
  session: SharedCollabSession,
  type: Parameters<CollabRoomBroadcaster>[1]['type'],
  payload: Record<string, unknown>,
  eligibleEmails?: string[]
) {
  const broadcaster = collabBroadcasterByRuntime.get(runtime);
  if (!broadcaster) return;
  const safePayload = redactCollaborationExposure(payload);
  broadcaster(
    session.sessionId,
    {
      type,
      sessionId: session.sessionId,
      payload: safePayload,
      serverTime: new Date().toISOString(),
    },
    eligibleEmails
  );
}

function appendCollabAudit(
  session: SharedCollabSession,
  action: string,
  actorEmail: string,
  collabRole: CollaborationRole | 'SYSTEM',
  detail: string
): CollabAuditEvent {
  const ev: CollabAuditEvent = {
    eventId: `CAUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    action,
    actorEmail,
    collabRole,
    detail: redactCollaborationExposure(detail),
    occurredAtUtc: new Date().toISOString(),
  };
  session.auditTrail.unshift(ev);
  if (session.auditTrail.length > 100) session.auditTrail.length = 100;
  return ev;
}

function expirePresenterLeaseIfNeeded(session: SharedCollabSession, nowMs: number = Date.now()): boolean {
  if (session.presenterLease && isPresenterLeaseExpired(session.presenterLease, nowMs)) {
    const expiredHolder = session.presenterLease.holderEmail;
    session.presenterLease = null;
    session.updatedAtUtc = new Date(nowMs).toISOString();
    appendCollabAudit(
      session,
      'PRESENTER_LEASE_EXPIRED',
      'SYSTEM',
      'SYSTEM',
      `Presenter lease held by ${expiredHolder} expired cleanly.`
    );
    return true;
  }
  return false;
}

function getParticipant(session: SharedCollabSession, email: string): CollabParticipant | undefined {
  const clean = email.trim().toLowerCase();
  return session.participants.find((p) => p.email.toLowerCase() === clean);
}

function requireCollabPermission(
  session: SharedCollabSession,
  actorEmail: string,
  permission: CollaborationPermission
): { ok: true; participant: CollabParticipant } | { ok: false; result: CollabServiceResult<never> } {
  const participant = getParticipant(session, actorEmail);
  if (!participant) {
    return {
      ok: false,
      result: {
        httpStatus: 403,
        ok: false,
        error: 'NOT_A_SESSION_PARTICIPANT',
        reason: `User ${actorEmail} is not a participant of session ${session.sessionId}. Join with invite code first.`,
      },
    };
  }
  if (!hasCollabPermission(participant.collabRole, permission)) {
    return {
      ok: false,
      result: {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: `Collaboration role ${participant.collabRole} lacks permission ${permission}.`,
      },
    };
  }
  return { ok: true, participant };
}

export function checkPrivilegedActionIsolation(
  runtime: AtlasRuntime,
  actor: CollabActor,
  action: string,
  sessionId?: string
): CollabServiceResult<{
  blocked: true;
  action: string;
  forbiddenPrivileges: readonly string[];
}> {
  const cleanAction = (action || '').trim().toUpperCase();
  if (isCollabForbiddenPrivilege(cleanAction) || isProhibitedInterventionAction(cleanAction)) {
    runtime.appendServerAudit({
      actor: `${actor.operatorRole} (${actor.email})`,
      action: `COLLAB_PRIVILEGE_ISOLATED_${cleanAction}`,
      details: `Blocked attempt to execute privileged action '${cleanAction}' from EADI-11 shared collaboration boundary.`,
      plane: 'P2_CONTROL_PLANE',
    });
    if (sessionId) {
      const store = getCollabStore(runtime);
      const sess = store.sessions.get(sessionId);
      if (sess) {
        const part = getParticipant(sess, actor.email);
        appendCollabAudit(
          sess,
          'PRIVILEGED_ACTION_ISOLATED_403',
          actor.email,
          part?.collabRole ?? 'VIEWER',
          `Hard blocked privileged action ${cleanAction} inside collaboration plane.`
        );
        persistCollabStore(runtime, store);
      }
    }
  }
  return {
    httpStatus: 403,
    ok: false,
    error: 'COLLAB_PRIVILEGE_ISOLATED',
    reason:
      `EADI-11 Zero-Privilege Boundary: Action '${cleanAction || 'PRIVILEGED_OPERATION'}' cannot be invoked from Shared Collaboration screens or roles.`,
    data: {
      blocked: true,
      action: cleanAction || 'UNKNOWN',
      forbiddenPrivileges: COLLAB_FORBIDDEN_PRIVILEGES,
    },
  };
}

// ── Scope A: Shared Dashboards ────────────────────────────────────────────────

export function listSharedDashboards(runtime: AtlasRuntime): SharedDashboardPreset[] {
  const store = getCollabStore(runtime);
  return store.dashboards.map((d) => ({ ...d, chartConfig: { ...d.chartConfig }, filters: { ...d.filters } }));
}

export function saveSharedDashboard(
  runtime: AtlasRuntime,
  actor: CollabActor,
  input: {
    dashboardId?: string;
    name: string;
    instrument: string;
    timeframe: string;
    activeTab?: DeskTab;
    chartConfig?: Partial<SharedDashboardPreset['chartConfig']>;
    filters?: Partial<SharedDashboardPreset['filters']>;
    sessionId?: string;
  }
): CollabServiceResult<SharedDashboardPreset> {
  const store = getCollabStore(runtime);
  let effectiveCollabRole: CollaborationRole = mapOperatorRoleToDefaultCollabRole(actor.operatorRole);

  if (input.sessionId) {
    const sess = store.sessions.get(input.sessionId);
    if (!sess) {
      return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
    }
    const perm = requireCollabPermission(sess, actor.email, 'DASHBOARD_SAVE');
    if (!perm.ok) return perm.result;
    effectiveCollabRole = perm.participant.collabRole;
  } else if (!hasCollabPermission(effectiveCollabRole, 'DASHBOARD_SAVE')) {
    return {
      httpStatus: 403,
      ok: false,
      error: 'COLLAB_RBAC_FORBIDDEN',
      reason: `Role ${effectiveCollabRole} is read-only and cannot save shared dashboard presets.`,
    };
  }

  const safeInput = redactCollaborationExposure(input);
  const nowIso = new Date().toISOString();
  const existingIdx = safeInput.dashboardId
    ? store.dashboards.findIndex((d) => d.dashboardId === safeInput.dashboardId)
    : -1;

  const baseChart = {
    showOrderBlocks: Boolean(safeInput.chartConfig?.showOrderBlocks ?? true),
    showLiquiditySweeps: Boolean(safeInput.chartConfig?.showLiquiditySweeps ?? true),
    showVolumeProfile: Boolean(safeInput.chartConfig?.showVolumeProfile ?? true),
    density:
      safeInput.chartConfig?.density === 'COMPACT' || safeInput.chartConfig?.density === 'DETAILED'
        ? safeInput.chartConfig.density
        : ('STANDARD' as const),
  };

  const baseFilters = {
    assetClass: String(safeInput.filters?.assetClass ?? 'ALL').slice(0, 32),
    regimeFilter: String(safeInput.filters?.regimeFilter ?? 'ALL').slice(0, 32),
    evidenceFilter: String(safeInput.filters?.evidenceFilter ?? 'ALL').slice(0, 32),
  };

  const nextPreset: SharedDashboardPreset = {
    dashboardId:
      existingIdx >= 0
        ? store.dashboards[existingIdx].dashboardId
        : `DASH-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    name: String(safeInput.name || 'Untitled Shared Layout').trim().slice(0, 80),
    instrument: String(safeInput.instrument || 'BTC/USD').trim().slice(0, 24),
    timeframe: String(safeInput.timeframe || '15M').trim().slice(0, 8),
    activeTab: normalizeDeskTab(safeInput.activeTab, 'COMMAND_CENTRE'),
    chartConfig: baseChart,
    filters: baseFilters,
    version: existingIdx >= 0 ? store.dashboards[existingIdx].version + 1 : 1,
    updatedBy: actor.email,
    updatedAtUtc: nowIso,
    savedByRole: effectiveCollabRole,
  };

  if (existingIdx >= 0) {
    store.dashboards[existingIdx] = nextPreset;
  } else {
    store.dashboards.unshift(nextPreset);
  }

  runtime.appendServerAudit({
    actor: `${actor.operatorRole} (${actor.email})`,
    action: 'COLLAB_DASHBOARD_SAVED',
    details: `${nextPreset.dashboardId} v${nextPreset.version} (${nextPreset.instrument} ${nextPreset.timeframe})`,
    plane: 'P2_CONTROL_PLANE',
  });
  persistCollabStore(runtime, store);

  return { httpStatus: existingIdx >= 0 ? 200 : 201, ok: true, data: nextPreset };
}

// ── Scope B: Live Synchronized Sessions ──────────────────────────────────────

export function listCollabSessions(runtime: AtlasRuntime): SharedCollabSession[] {
  const store = getCollabStore(runtime);
  const nowMs = Date.now();
  const list: SharedCollabSession[] = [];
  for (const sess of store.sessions.values()) {
    expirePresenterLeaseIfNeeded(sess, nowMs);
    list.push(sess);
  }
  return list.sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
}

export function getCollabSession(
  runtime: AtlasRuntime,
  sessionId: string
): SharedCollabSession | null {
  const store = getCollabStore(runtime);
  const sess = store.sessions.get(sessionId);
  if (!sess) return null;
  expirePresenterLeaseIfNeeded(sess, Date.now());
  return sess;
}

export function createCollabSession(
  runtime: AtlasRuntime,
  actor: CollabActor,
  input: {
    title?: string;
    instrument?: string;
    timeframe?: string;
    activeTab?: DeskTab;
    leaseTtlSec?: number;
  }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const defaultRole = mapOperatorRoleToDefaultCollabRole(actor.operatorRole);
  if (!hasCollabPermission(defaultRole, 'SESSION_CREATE') && actor.operatorRole !== 'TRADER') {
    // Only OWNER/MASTER_ADMIN (mapped OWNER) or TRADER initiating a desk briefing can create a live room;
    // strict read-only/auditor/viewer/analyst accounts cannot host rooms unless upgraded by owner.
    if (defaultRole === 'VIEWER' || defaultRole === 'AUDITOR') {
      return {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: `Role ${defaultRole} is read-only and cannot create collaboration sessions.`,
      };
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlSec = Math.max(15, Math.min(3600, Math.round(Number(input.leaseTtlSec ?? 300))));
  const sessionId = `COLLAB-${nowMs.toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const inviteCode = `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const creatorCollabRole: CollaborationRole = 'OWNER';

  const initialLease: PresenterLeaseState = {
    leaseId: `LEASE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    holderEmail: actor.email,
    holderName: actor.displayName,
    grantedAtUtc: nowIso,
    expiresAtMs: nowMs + ttlSec * 1000,
    expiresAtUtc: new Date(nowMs + ttlSec * 1000).toISOString(),
    ttlSec,
  };

  const session: SharedCollabSession = {
    sessionId,
    title: redactCollaborationExposure(String(input.title || 'ATLAS Shared Desk Session')).trim().slice(0, 96),
    inviteCode,
    ownerEmail: actor.email,
    status: 'ACTIVE',
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
    presenterLease: initialLease,
    sharedViewport: {
      instrument: String(input.instrument || 'BTC/USD').trim().slice(0, 24),
      timeframe: String(input.timeframe || '15M').trim().slice(0, 8),
      activeTab: normalizeDeskTab(input.activeTab, 'COMMAND_CENTRE'),
      chartConfig: {
        showOrderBlocks: true,
        showLiquiditySweeps: true,
        showVolumeProfile: true,
        density: 'STANDARD',
      },
      filters: {
        assetClass: 'ALL',
        regimeFilter: 'ALL',
        evidenceFilter: 'ALL',
      },
      seq: 1,
      updatedBy: actor.email,
      updatedAtUtc: nowIso,
    },
    broadcast: {
      active: false,
      broadcasterEmail: null,
      broadcasterName: null,
      captureConsentGranted: false,
      sharedSurface: null,
      exposureRedacted: true,
      subscriberEmails: [],
      startedAtUtc: null,
      frameSeq: 0,
      latestSummaryPayload: null,
    },
    participants: [
      {
        email: actor.email,
        displayName: actor.displayName,
        operatorRole: actor.operatorRole,
        collabRole: creatorCollabRole,
        connected: false,
        followPresenter: true,
        privateTab: normalizeDeskTab(input.activeTab, 'COMMAND_CENTRE'),
        joinedAtUtc: nowIso,
        lastSeenUtc: nowIso,
        subscribedToBroadcast: false,
      },
    ],
    annotations: [],
    chatMessages: [],
    auditTrail: [],
  };

  appendCollabAudit(
    session,
    'SESSION_CREATED',
    actor.email,
    creatorCollabRole,
    `Created session '${session.title}' (invite=${inviteCode}, leaseTTL=${ttlSec}s)`
  );

  store.sessions.set(sessionId, session);
  runtime.appendServerAudit({
    actor: `${actor.operatorRole} (${actor.email})`,
    action: 'COLLAB_SESSION_CREATED',
    details: `${sessionId} '${session.title}'`,
    plane: 'P2_CONTROL_PLANE',
  });
  persistCollabStore(runtime, store);

  return { httpStatus: 201, ok: true, data: session };
}

export function joinCollabSession(
  runtime: AtlasRuntime,
  actor: CollabActor,
  input: { sessionId?: string; inviteCode?: string }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  let target: SharedCollabSession | undefined;
  if (input.sessionId) {
    target = store.sessions.get(input.sessionId);
  } else if (input.inviteCode) {
    const cleanCode = input.inviteCode.trim().toUpperCase();
    for (const s of store.sessions.values()) {
      if (s.inviteCode === cleanCode) {
        target = s;
        break;
      }
    }
  }
  if (!target) {
    return {
      httpStatus: 404,
      ok: false,
      error: 'SESSION_NOT_FOUND',
      reason: 'Collaboration session or invite code not found.',
    };
  }
  if (target.status === 'TERMINATED' || target.status === 'REVOKED') {
    return {
      httpStatus: 403,
      ok: false,
      error: `SESSION_${target.status}`,
      reason: `Cannot join session ${target.sessionId}; status is ${target.status}.`,
    };
  }
  if (input.inviteCode && target.inviteCode !== input.inviteCode.trim().toUpperCase()) {
    return {
      httpStatus: 403,
      ok: false,
      error: 'INVALID_INVITE_CODE',
      reason: 'Invite code does not match session.',
    };
  }

  expirePresenterLeaseIfNeeded(target, Date.now());
  const nowIso = new Date().toISOString();
  let participant = getParticipant(target, actor.email);
  if (!participant) {
    // Non-owner joining starts with their mapped safe collaboration role (never auto-escalates to OWNER)
    const mapped = mapOperatorRoleToDefaultCollabRole(actor.operatorRole);
    const assignedRole: CollaborationRole = mapped === 'OWNER' ? 'ANALYST' : mapped;
    participant = {
      email: actor.email,
      displayName: actor.displayName,
      operatorRole: actor.operatorRole,
      collabRole: assignedRole,
      connected: false,
      followPresenter: true,
      privateTab: target.sharedViewport.activeTab,
      joinedAtUtc: nowIso,
      lastSeenUtc: nowIso,
      subscribedToBroadcast: false,
    };
    target.participants.push(participant);
    target.updatedAtUtc = nowIso;
    appendCollabAudit(
      target,
      'PARTICIPANT_JOINED',
      actor.email,
      assignedRole,
      `${actor.displayName} joined with role ${assignedRole}`
    );
    emitCollabRoomEvent(runtime, target, 'COLLAB_PRESENCE_UPDATE', {
      participants: target.participants,
      joinedEmail: actor.email,
    });
  } else {
    participant.lastSeenUtc = nowIso;
  }

  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: target };
}

export function assignParticipantCollabRole(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  targetEmail: string,
  newRole: CollaborationRole
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const perm = requireCollabPermission(session, actor.email, 'ROLE_ASSIGN');
  if (!perm.ok) return perm.result;

  if (!VALID_COLLAB_ROLES.has(newRole)) {
    return { httpStatus: 400, ok: false, error: 'INVALID_COLLAB_ROLE', reason: `Invalid role '${newRole}'.` };
  }
  const targetPart = getParticipant(session, targetEmail);
  if (!targetPart) {
    return {
      httpStatus: 404,
      ok: false,
      error: 'PARTICIPANT_NOT_FOUND',
      reason: `Participant ${targetEmail} not found in session.`,
    };
  }
  const prevRole = targetPart.collabRole;
  targetPart.collabRole = newRole;
  session.updatedAtUtc = new Date().toISOString();
  appendCollabAudit(
    session,
    'ROLE_ASSIGNED',
    actor.email,
    perm.participant.collabRole,
    `Updated ${targetPart.email} from ${prevRole} to ${newRole}`
  );
  emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: session };
}

export function managePresenterLease(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  input: {
    action: 'ACQUIRE' | 'HANDOVER' | 'RELEASE' | 'REVOKE';
    targetEmail?: string;
    ttlSec?: number;
  }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  if (session.status !== 'ACTIVE') {
    return {
      httpStatus: 409,
      ok: false,
      error: `SESSION_${session.status}`,
      reason: `Presenter lease actions require ACTIVE session (current=${session.status}).`,
    };
  }

  const nowMs = Date.now();
  expirePresenterLeaseIfNeeded(session, nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const part = getParticipant(session, actor.email);
  if (!part) {
    return { httpStatus: 403, ok: false, error: 'NOT_A_SESSION_PARTICIPANT', reason: 'Not a session member.' };
  }

  const action = input.action;
  if (action === 'REVOKE') {
    if (part.collabRole !== 'OWNER') {
      return {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: 'Only session OWNER can forcefully revoke an active presenter lease.',
      };
    }
    const prevHolder = session.presenterLease?.holderEmail ?? 'NONE';
    session.presenterLease = null;
    session.updatedAtUtc = nowIso;
    appendCollabAudit(session, 'PRESENTER_LEASE_REVOKED', actor.email, 'OWNER', `Revoked lease from ${prevHolder}`);
    emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
    persistCollabStore(runtime, store);
    return { httpStatus: 200, ok: true, data: session };
  }

  if (action === 'RELEASE') {
    if (session.presenterLease?.holderEmail.toLowerCase() !== actor.email.toLowerCase() && part.collabRole !== 'OWNER') {
      return {
        httpStatus: 403,
        ok: false,
        error: 'LEASE_NOT_HELD',
        reason: 'Only the lease holder or OWNER can release the presenter lease.',
      };
    }
    session.presenterLease = null;
    session.updatedAtUtc = nowIso;
    appendCollabAudit(session, 'PRESENTER_LEASE_RELEASED', actor.email, part.collabRole, 'Presenter lease released');
    emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
    persistCollabStore(runtime, store);
    return { httpStatus: 200, ok: true, data: session };
  }

  if (action === 'ACQUIRE') {
    if (!hasCollabPermission(part.collabRole, 'LEASE_ACQUIRE_OR_HANDOVER')) {
      return {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: `Role ${part.collabRole} cannot acquire presenter lease.`,
      };
    }
    if (
      session.presenterLease &&
      !isPresenterLeaseExpired(session.presenterLease, nowMs) &&
      session.presenterLease.holderEmail.toLowerCase() !== actor.email.toLowerCase() &&
      part.collabRole !== 'OWNER'
    ) {
      return {
        httpStatus: 409,
        ok: false,
        error: 'LEASE_HELD_BY_OTHER',
        reason: `Presenter lease currently held by ${session.presenterLease.holderEmail} until ${session.presenterLease.expiresAtUtc}.`,
      };
    }
    const ttlSec = Math.max(15, Math.min(3600, Math.round(Number(input.ttlSec ?? 300))));
    session.presenterLease = {
      leaseId: `LEASE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      holderEmail: part.email,
      holderName: part.displayName,
      grantedAtUtc: nowIso,
      expiresAtMs: nowMs + ttlSec * 1000,
      expiresAtUtc: new Date(nowMs + ttlSec * 1000).toISOString(),
      ttlSec,
    };
    session.updatedAtUtc = nowIso;
    appendCollabAudit(
      session,
      'PRESENTER_LEASE_ACQUIRED',
      actor.email,
      part.collabRole,
      `Acquired presenter lease (TTL ${ttlSec}s)`
    );
    emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
    persistCollabStore(runtime, store);
    return { httpStatus: 200, ok: true, data: session };
  }

  if (action === 'HANDOVER') {
    const isOwner = part.collabRole === 'OWNER';
    const isHolder = session.presenterLease?.holderEmail.toLowerCase() === actor.email.toLowerCase();
    if (!isOwner && !isHolder) {
      return {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: 'Only the active presenter lease holder or session OWNER can hand over presenter control.',
      };
    }
    if (!input.targetEmail) {
      return { httpStatus: 400, ok: false, error: 'TARGET_REQUIRED', reason: 'targetEmail required for handover.' };
    }
    const targetPart = getParticipant(session, input.targetEmail);
    if (!targetPart) {
      return { httpStatus: 404, ok: false, error: 'PARTICIPANT_NOT_FOUND', reason: 'Target participant not found.' };
    }
    if (targetPart.collabRole === 'VIEWER' || targetPart.collabRole === 'AUDITOR') {
      return {
        httpStatus: 403,
        ok: false,
        error: 'TARGET_ROLE_READ_ONLY',
        reason: `Cannot hand over presenter lease to read-only role ${targetPart.collabRole}. Upgrade role first.`,
      };
    }
    const ttlSec = Math.max(15, Math.min(3600, Math.round(Number(input.ttlSec ?? 300))));
    session.presenterLease = {
      leaseId: `LEASE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      holderEmail: targetPart.email,
      holderName: targetPart.displayName,
      grantedAtUtc: nowIso,
      expiresAtMs: nowMs + ttlSec * 1000,
      expiresAtUtc: new Date(nowMs + ttlSec * 1000).toISOString(),
      ttlSec,
    };
    session.updatedAtUtc = nowIso;
    appendCollabAudit(
      session,
      'PRESENTER_LEASE_HANDOVER',
      actor.email,
      part.collabRole,
      `Handed over presenter lease to ${targetPart.email}`
    );
    emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
    persistCollabStore(runtime, store);
    return { httpStatus: 200, ok: true, data: session };
  }

  return { httpStatus: 400, ok: false, error: 'INVALID_LEASE_ACTION', reason: 'Unsupported lease action.' };
}

export function syncSessionViewport(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  input: {
    instrument?: string;
    timeframe?: string;
    activeTab?: DeskTab;
    chartConfig?: Partial<SharedDashboardPreset['chartConfig']>;
    filters?: Partial<SharedDashboardPreset['filters']>;
    followPresenter?: boolean;
    privateTab?: DeskTab;
  }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const nowMs = Date.now();
  expirePresenterLeaseIfNeeded(session, nowMs);
  const nowIso = new Date(nowMs).toISOString();

  const part = getParticipant(session, actor.email);
  if (!part) {
    return { httpStatus: 403, ok: false, error: 'NOT_A_SESSION_PARTICIPANT', reason: 'Not a session member.' };
  }
  part.lastSeenUtc = nowIso;

  // Individual participant private exploration state (allowed for all participants including VIEWER/AUDITOR)
  let updatedPrivateOnly = false;
  if (typeof input.followPresenter === 'boolean') {
    part.followPresenter = input.followPresenter;
    updatedPrivateOnly = true;
  }
  if (input.privateTab !== undefined) {
    part.privateTab = normalizeDeskTab(input.privateTab, part.privateTab);
    updatedPrivateOnly = true;
  }

  const wantsSharedBroadcast =
    input.instrument !== undefined ||
    input.timeframe !== undefined ||
    input.activeTab !== undefined ||
    input.chartConfig !== undefined ||
    input.filters !== undefined;

  if (wantsSharedBroadcast) {
    if (session.status !== 'ACTIVE') {
      return {
        httpStatus: 409,
        ok: false,
        error: `SESSION_${session.status}`,
        reason: `Shared viewport broadcast disabled while session is ${session.status}.`,
      };
    }
    if (!hasCollabPermission(part.collabRole, 'VIEWPORT_BROADCAST')) {
      return {
        httpStatus: 403,
        ok: false,
        error: 'COLLAB_RBAC_FORBIDDEN',
        reason: `Role ${part.collabRole} cannot broadcast shared viewport changes.`,
      };
    }
    const activeHolder =
      session.presenterLease && !isPresenterLeaseExpired(session.presenterLease, nowMs)
        ? session.presenterLease.holderEmail.toLowerCase()
        : null;
    if (activeHolder !== actor.email.toLowerCase() && part.collabRole !== 'OWNER') {
      return {
        httpStatus: 403,
        ok: false,
        error: 'PRESENTER_LEASE_REQUIRED',
        reason: activeHolder
          ? `Active presenter lease belongs to ${session.presenterLease?.holderEmail}. Acquire or request handover first.`
          : 'No active presenter lease held. Acquire presenter lease first.',
      };
    }

    const safeInput = redactCollaborationExposure(input);
    session.sharedViewport = {
      instrument:
        typeof safeInput.instrument === 'string' && safeInput.instrument
          ? safeInput.instrument.trim().slice(0, 24)
          : session.sharedViewport.instrument,
      timeframe:
        typeof safeInput.timeframe === 'string' && safeInput.timeframe
          ? safeInput.timeframe.trim().slice(0, 8)
          : session.sharedViewport.timeframe,
      activeTab:
        safeInput.activeTab !== undefined
          ? normalizeDeskTab(safeInput.activeTab, session.sharedViewport.activeTab)
          : session.sharedViewport.activeTab,
      chartConfig: {
        ...session.sharedViewport.chartConfig,
        ...(safeInput.chartConfig ?? {}),
      },
      filters: {
        ...session.sharedViewport.filters,
        ...(safeInput.filters ?? {}),
      },
      seq: session.sharedViewport.seq + 1,
      updatedBy: actor.email,
      updatedAtUtc: nowIso,
    };
    session.updatedAtUtc = nowIso;
    emitCollabRoomEvent(runtime, session, 'COLLAB_VIEWPORT_SYNC', {
      sharedViewport: session.sharedViewport,
    });
  } else if (updatedPrivateOnly) {
    session.updatedAtUtc = nowIso;
    emitCollabRoomEvent(runtime, session, 'COLLAB_PRESENCE_UPDATE', {
      participants: session.participants,
    });
  }

  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: session };
}

export function controlSessionLifecycle(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  input: {
    action: 'PAUSE' | 'RESUME' | 'TERMINATE' | 'REVOKE' | 'REMOVE_PARTICIPANT';
    targetEmail?: string;
    reason?: string;
  }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const perm = requireCollabPermission(session, actor.email, 'SESSION_LIFECYCLE_CONTROL');
  if (!perm.ok) return perm.result;

  const nowIso = new Date().toISOString();
  const reason = redactCollaborationExposure(String(input.reason ?? '').trim().slice(0, 140));

  switch (input.action) {
    case 'PAUSE':
      session.status = 'PAUSED';
      appendCollabAudit(session, 'SESSION_PAUSED', actor.email, perm.participant.collabRole, reason || 'Paused by owner');
      break;
    case 'RESUME':
      if (session.status === 'TERMINATED' || session.status === 'REVOKED') {
        return {
          httpStatus: 409,
          ok: false,
          error: 'SESSION_FINALIZED',
          reason: `Cannot resume ${session.status} session.`,
        };
      }
      session.status = 'ACTIVE';
      appendCollabAudit(session, 'SESSION_RESUMED', actor.email, perm.participant.collabRole, reason || 'Resumed');
      break;
    case 'TERMINATE':
    case 'REVOKE':
      session.status = input.action === 'REVOKE' ? 'REVOKED' : 'TERMINATED';
      session.presenterLease = null;
      session.broadcast = {
        ...session.broadcast,
        active: false,
        subscriberEmails: [],
        captureConsentGranted: false,
      };
      appendCollabAudit(
        session,
        `SESSION_${session.status}`,
        actor.email,
        perm.participant.collabRole,
        reason || `Session ${session.status} by owner`
      );
      emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_TERMINATED', {
        status: session.status,
        reason,
      });
      break;
    case 'REMOVE_PARTICIPANT': {
      if (!input.targetEmail) {
        return { httpStatus: 400, ok: false, error: 'TARGET_REQUIRED', reason: 'targetEmail required.' };
      }
      const targetClean = input.targetEmail.trim().toLowerCase();
      if (targetClean === session.ownerEmail.toLowerCase()) {
        return { httpStatus: 400, ok: false, error: 'CANNOT_REMOVE_OWNER', reason: 'Cannot remove session owner.' };
      }
      const before = session.participants.length;
      session.participants = session.participants.filter((p) => p.email.toLowerCase() !== targetClean);
      if (session.participants.length === before) {
        return { httpStatus: 404, ok: false, error: 'PARTICIPANT_NOT_FOUND', reason: 'Participant not found.' };
      }
      if (session.presenterLease?.holderEmail.toLowerCase() === targetClean) {
        session.presenterLease = null;
      }
      if (session.broadcast.broadcasterEmail?.toLowerCase() === targetClean) {
        session.broadcast.active = false;
        session.broadcast.broadcasterEmail = null;
        session.broadcast.broadcasterName = null;
      }
      session.broadcast.subscriberEmails = session.broadcast.subscriberEmails.filter(
        (e) => e.toLowerCase() !== targetClean
      );
      appendCollabAudit(
        session,
        'PARTICIPANT_REMOVED',
        actor.email,
        perm.participant.collabRole,
        `Removed ${input.targetEmail}`
      );
      break;
    }
    default:
      return { httpStatus: 400, ok: false, error: 'INVALID_LIFECYCLE_ACTION', reason: 'Unknown lifecycle action.' };
  }

  session.updatedAtUtc = nowIso;
  emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: session };
}

// ── Scope C: Screen Broadcasting with Explicit Consent & Exposure Redaction ───

export function manageScreenBroadcast(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  input: {
    action: 'CONSENT' | 'START' | 'STOP' | 'SUBSCRIBE' | 'UNSUBSCRIBE' | 'TERMINATE' | 'PUSH_FRAME';
    captureConsentGranted?: boolean;
    sharedSurface?: BroadcastableSurfaceId;
    frameSummary?: Record<string, unknown>;
  }
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const part = getParticipant(session, actor.email);
  if (!part) {
    return { httpStatus: 403, ok: false, error: 'NOT_A_SESSION_PARTICIPANT', reason: 'Not a session member.' };
  }
  const nowIso = new Date().toISOString();

  switch (input.action) {
    case 'CONSENT': {
      if (!hasCollabPermission(part.collabRole, 'SCREEN_BROADCAST')) {
        return {
          httpStatus: 403,
          ok: false,
          error: 'COLLAB_RBAC_FORBIDDEN',
          reason: `Role ${part.collabRole} cannot initiate screen broadcasts.`,
        };
      }
      session.broadcast.captureConsentGranted = Boolean(input.captureConsentGranted);
      if (!session.broadcast.captureConsentGranted) {
        session.broadcast.active = false;
      }
      appendCollabAudit(
        session,
        'BROADCAST_CONSENT_UPDATED',
        actor.email,
        part.collabRole,
        `captureConsentGranted=${session.broadcast.captureConsentGranted}`
      );
      break;
    }
    case 'START': {
      if (session.status !== 'ACTIVE') {
        return {
          httpStatus: 409,
          ok: false,
          error: `SESSION_${session.status}`,
          reason: `Cannot start broadcast when session status is ${session.status}.`,
        };
      }
      if (!hasCollabPermission(part.collabRole, 'SCREEN_BROADCAST')) {
        return {
          httpStatus: 403,
          ok: false,
          error: 'COLLAB_RBAC_FORBIDDEN',
          reason: `Role ${part.collabRole} lacks SCREEN_BROADCAST permission.`,
        };
      }
      const consent =
        typeof input.captureConsentGranted === 'boolean'
          ? input.captureConsentGranted
          : session.broadcast.captureConsentGranted;
      if (!consent) {
        return {
          httpStatus: 400,
          ok: false,
          error: 'CAPTURE_CONSENT_REQUIRED',
          reason: 'Explicit user captureConsentGranted=true is mandatory before starting screen broadcast.',
        };
      }
      const surface = input.sharedSurface;
      if (!surface || !VALID_BROADCAST_SURFACES.has(surface)) {
        return {
          httpStatus: 400,
          ok: false,
          error: 'INVALID_BROADCAST_SURFACE',
          reason: 'Explicit valid sharedSurface identifier required.',
        };
      }
      const sanitizedPayload = input.frameSummary
        ? redactCollaborationExposure(input.frameSummary)
        : {
            surface,
            instrument: session.sharedViewport.instrument,
            timeframe: session.sharedViewport.timeframe,
            readOnlyBroadcast: true,
          };

      session.broadcast = {
        active: true,
        broadcasterEmail: actor.email,
        broadcasterName: actor.displayName,
        captureConsentGranted: true,
        sharedSurface: surface,
        exposureRedacted: true,
        subscriberEmails: Array.from(new Set([...session.broadcast.subscriberEmails, actor.email])),
        startedAtUtc: nowIso,
        frameSeq: session.broadcast.frameSeq + 1,
        latestSummaryPayload: sanitizedPayload,
      };
      appendCollabAudit(
        session,
        'BROADCAST_STARTED',
        actor.email,
        part.collabRole,
        `Broadcast active on surface=${surface} (exposureRedacted=true)`
      );
      emitCollabRoomEvent(
        runtime,
        session,
        'COLLAB_BROADCAST_FRAME',
        { broadcast: session.broadcast },
        session.broadcast.subscriberEmails
      );
      break;
    }
    case 'PUSH_FRAME': {
      if (!session.broadcast.active || !session.broadcast.captureConsentGranted) {
        return {
          httpStatus: 409,
          ok: false,
          error: 'BROADCAST_INACTIVE',
          reason: 'Screen broadcast is inactive or lacks capture consent.',
        };
      }
      if (
        session.broadcast.broadcasterEmail?.toLowerCase() !== actor.email.toLowerCase() &&
        part.collabRole !== 'OWNER'
      ) {
        return {
          httpStatus: 403,
          ok: false,
          error: 'NOT_ACTIVE_BROADCASTER',
          reason: 'Only the active broadcaster or OWNER may push broadcast frames.',
        };
      }
      const cleanFrame = redactCollaborationExposure(input.frameSummary ?? {});
      session.broadcast.frameSeq += 1;
      session.broadcast.latestSummaryPayload = cleanFrame;
      emitCollabRoomEvent(
        runtime,
        session,
        'COLLAB_BROADCAST_FRAME',
        {
          frameSeq: session.broadcast.frameSeq,
          sharedSurface: session.broadcast.sharedSurface,
          payload: cleanFrame,
        },
        session.broadcast.subscriberEmails
      );
      break;
    }
    case 'STOP':
    case 'TERMINATE': {
      const isBroadcaster = session.broadcast.broadcasterEmail?.toLowerCase() === actor.email.toLowerCase();
      if (!isBroadcaster && !hasCollabPermission(part.collabRole, 'SESSION_LIFECYCLE_CONTROL')) {
        return {
          httpStatus: 403,
          ok: false,
          error: 'COLLAB_RBAC_FORBIDDEN',
          reason: 'Only broadcaster or session OWNER can terminate screen broadcast.',
        };
      }
      session.broadcast = {
        ...session.broadcast,
        active: false,
        captureConsentGranted: input.action === 'TERMINATE' ? false : session.broadcast.captureConsentGranted,
        subscriberEmails: [],
      };
      appendCollabAudit(
        session,
        `BROADCAST_${input.action === 'TERMINATE' ? 'TERMINATED' : 'STOPPED'}`,
        actor.email,
        part.collabRole,
        'Screen broadcast stopped and subscribers cleared'
      );
      emitCollabRoomEvent(runtime, session, 'COLLAB_SESSION_SYNC', { session });
      break;
    }
    case 'SUBSCRIBE': {
      if (!hasCollabPermission(part.collabRole, 'SCREEN_SUBSCRIBE')) {
        return {
          httpStatus: 403,
          ok: false,
          error: 'COLLAB_RBAC_FORBIDDEN',
          reason: `Role ${part.collabRole} cannot subscribe to screen broadcast.`,
        };
      }
      if (!session.broadcast.active) {
        return {
          httpStatus: 409,
          ok: false,
          error: 'BROADCAST_INACTIVE',
          reason: 'No active screen broadcast in session to subscribe to.',
        };
      }
      if (!session.broadcast.subscriberEmails.includes(actor.email)) {
        session.broadcast.subscriberEmails.push(actor.email);
      }
      part.subscribedToBroadcast = true;
      emitCollabRoomEvent(runtime, session, 'COLLAB_PRESENCE_UPDATE', {
        participants: session.participants,
      });
      break;
    }
    case 'UNSUBSCRIBE': {
      session.broadcast.subscriberEmails = session.broadcast.subscriberEmails.filter(
        (e) => e.toLowerCase() !== actor.email.toLowerCase()
      );
      part.subscribedToBroadcast = false;
      break;
    }
    default:
      return { httpStatus: 400, ok: false, error: 'INVALID_BROADCAST_ACTION', reason: 'Unsupported action.' };
  }

  session.updatedAtUtc = nowIso;
  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: session };
}

// ── Scope D: Collaborative Research Annotations (Optimistic Versioning) ───────

export function createCollabAnnotation(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  input: {
    subjectKind: CollabAnnotation['subjectKind'];
    subjectId: string;
    title: string;
    body: string;
    evidenceRef?: InvestigationRequest;
  }
): CollabServiceResult<CollabAnnotation> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const perm = requireCollabPermission(session, actor.email, 'ANNOTATION_WRITE');
  if (!perm.ok) return perm.result;

  const safe = redactCollaborationExposure(input);
  const nowIso = new Date().toISOString();
  const annotation: CollabAnnotation = {
    annotationId: `ANN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    sessionId,
    subjectKind: safe.subjectKind || 'GENERAL',
    subjectId: String(safe.subjectId || session.sharedViewport.instrument).slice(0, 64),
    title: String(safe.title || 'Research Note').trim().slice(0, 120),
    body: String(safe.body || '').trim().slice(0, 2000),
    evidenceRef: safe.evidenceRef,
    authorEmail: actor.email,
    authorRole: perm.participant.collabRole,
    version: 1,
    resolved: false,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
    history: [
      {
        version: 1,
        editedBy: actor.email,
        editedByRole: perm.participant.collabRole,
        editedAtUtc: nowIso,
        body: String(safe.body || '').trim().slice(0, 2000),
      },
    ],
    replies: [],
  };

  session.annotations.unshift(annotation);
  session.updatedAtUtc = nowIso;
  appendCollabAudit(
    session,
    'ANNOTATION_CREATED',
    actor.email,
    perm.participant.collabRole,
    `${annotation.annotationId} [${annotation.subjectKind}:${annotation.subjectId}]`
  );
  emitCollabRoomEvent(runtime, session, 'COLLAB_ANNOTATION_UPDATED', { annotation });
  persistCollabStore(runtime, store);
  return { httpStatus: 201, ok: true, data: annotation };
}

export function updateCollabAnnotation(
  runtime: AtlasRuntime,
  sessionId: string,
  annotationId: string,
  actor: CollabActor,
  input: {
    expectedVersion: number;
    body?: string;
    title?: string;
    resolved?: boolean;
  }
): CollabServiceResult<CollabAnnotation> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const requiredPerm: CollaborationPermission =
    typeof input.resolved === 'boolean' && input.body === undefined
      ? 'ANNOTATION_RESOLVE'
      : 'ANNOTATION_WRITE';
  const perm = requireCollabPermission(session, actor.email, requiredPerm);
  if (!perm.ok) return perm.result;

  const annotation = session.annotations.find((a) => a.annotationId === annotationId);
  if (!annotation) {
    return { httpStatus: 404, ok: false, error: 'ANNOTATION_NOT_FOUND', reason: 'Annotation not found.' };
  }

  // Scope D Optimistic Concurrency Conflict Detection
  if (input.expectedVersion !== annotation.version) {
    return {
      httpStatus: 409,
      ok: false,
      error: 'ANNOTATION_VERSION_CONFLICT',
      reason: `Version conflict: expected v${input.expectedVersion}, server is at v${annotation.version}. Refresh annotation before saving.`,
      data: annotation,
    };
  }

  const safe = redactCollaborationExposure(input);
  const nowIso = new Date().toISOString();
  annotation.version += 1;
  if (typeof safe.title === 'string' && safe.title.trim()) {
    annotation.title = safe.title.trim().slice(0, 120);
  }
  if (typeof safe.body === 'string') {
    annotation.body = safe.body.trim().slice(0, 2000);
    annotation.history.push({
      version: annotation.version,
      editedBy: actor.email,
      editedByRole: perm.participant.collabRole,
      editedAtUtc: nowIso,
      body: annotation.body,
    });
  }
  if (typeof safe.resolved === 'boolean') {
    annotation.resolved = safe.resolved;
  }
  annotation.updatedAtUtc = nowIso;
  session.updatedAtUtc = nowIso;
  appendCollabAudit(
    session,
    'ANNOTATION_UPDATED',
    actor.email,
    perm.participant.collabRole,
    `${annotation.annotationId} -> v${annotation.version} (resolved=${annotation.resolved})`
  );
  emitCollabRoomEvent(runtime, session, 'COLLAB_ANNOTATION_UPDATED', { annotation });
  persistCollabStore(runtime, store);
  return { httpStatus: 200, ok: true, data: annotation };
}

export function replyCollabAnnotation(
  runtime: AtlasRuntime,
  sessionId: string,
  annotationId: string,
  actor: CollabActor,
  body: string
): CollabServiceResult<CollabAnnotation> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  const perm = requireCollabPermission(session, actor.email, 'ANNOTATION_WRITE');
  if (!perm.ok) return perm.result;

  const annotation = session.annotations.find((a) => a.annotationId === annotationId);
  if (!annotation) {
    return { httpStatus: 404, ok: false, error: 'ANNOTATION_NOT_FOUND', reason: 'Annotation not found.' };
  }
  const cleanBody = redactCollaborationExposure(String(body || '').trim().slice(0, 1000));
  if (!cleanBody) {
    return { httpStatus: 400, ok: false, error: 'EMPTY_REPLY', reason: 'Reply body required.' };
  }
  const nowIso = new Date().toISOString();
  annotation.replies.push({
    replyId: `REP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    authorEmail: actor.email,
    authorRole: perm.participant.collabRole,
    body: cleanBody,
    createdAtUtc: nowIso,
  });
  annotation.updatedAtUtc = nowIso;
  session.updatedAtUtc = nowIso;
  emitCollabRoomEvent(runtime, session, 'COLLAB_ANNOTATION_UPDATED', { annotation });
  persistCollabStore(runtime, store);
  return { httpStatus: 201, ok: true, data: annotation };
}

// ── Scope E: Live WS Presence & Communication ────────────────────────────────

export function updateWsCollabPresence(
  runtime: AtlasRuntime,
  sessionId: string,
  actorEmail: string,
  connected: boolean
): SharedCollabSession | null {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  const part = getParticipant(session, actorEmail);
  if (!part) return null;
  part.connected = connected;
  part.lastSeenUtc = new Date().toISOString();
  session.updatedAtUtc = part.lastSeenUtc;
  emitCollabRoomEvent(runtime, session, 'COLLAB_PRESENCE_UPDATE', {
    participants: session.participants,
  });
  return session;
}

export function sendCollabChatMessage(
  runtime: AtlasRuntime,
  sessionId: string,
  actor: CollabActor,
  body: string
): CollabServiceResult<SharedCollabSession> {
  const store = getCollabStore(runtime);
  const session = store.sessions.get(sessionId);
  if (!session) {
    return { httpStatus: 404, ok: false, error: 'SESSION_NOT_FOUND', reason: 'Session not found.' };
  }
  if (session.status === 'TERMINATED' || session.status === 'REVOKED') {
    return {
      httpStatus: 409,
      ok: false,
      error: `SESSION_${session.status}`,
      reason: `Cannot send chat in ${session.status} session.`,
    };
  }
  const perm = requireCollabPermission(session, actor.email, 'CHAT_SEND');
  if (!perm.ok) return perm.result;

  const cleanBody = redactCollaborationExposure(String(body || '').trim().slice(0, 600));
  if (!cleanBody) {
    return { httpStatus: 400, ok: false, error: 'EMPTY_MESSAGE', reason: 'Chat message body required.' };
  }
  const nowIso = new Date().toISOString();
  const message = {
    messageId: `MSG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    authorEmail: actor.email,
    authorRole: perm.participant.collabRole,
    body: cleanBody,
    sentAtUtc: nowIso,
  };
  session.chatMessages.unshift(message);
  if (session.chatMessages.length > 100) session.chatMessages.length = 100;
  session.updatedAtUtc = nowIso;
  emitCollabRoomEvent(runtime, session, 'COLLAB_CHAT_MESSAGE', { message });
  persistCollabStore(runtime, store);
  return { httpStatus: 201, ok: true, data: session };
}
