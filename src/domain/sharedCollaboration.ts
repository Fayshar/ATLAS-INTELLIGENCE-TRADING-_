// Pure Domain Layer — EADI-11 Shared Screens, Live Synchronized Sessions,
// Screen Broadcasting, Collaborative Research Annotations & Strict Privilege Isolation
// Zero I/O, zero frameworks, zero execution/capital/risk privileges.

import type { DeskTab } from '../types/atlas.ts';
import type { InvestigationRequest } from './architectureGovernanceContracts.ts';
import type { OperatorRole } from './authSecurity.ts';

export type CollaborationRole = 'OWNER' | 'PRESENTER' | 'ANALYST' | 'VIEWER' | 'AUDITOR';

export type CollaborationPermission =
  | 'SESSION_CREATE'
  | 'SESSION_LIFECYCLE_CONTROL' // pause, resume, terminate, revoke, remove participant
  | 'ROLE_ASSIGN'
  | 'LEASE_ACQUIRE_OR_HANDOVER'
  | 'VIEWPORT_BROADCAST'
  | 'SCREEN_BROADCAST'
  | 'SCREEN_SUBSCRIBE'
  | 'ANNOTATION_WRITE'
  | 'ANNOTATION_RESOLVE'
  | 'DASHBOARD_SAVE'
  | 'CHAT_SEND'
  | 'AUDIT_EXPORT_READ';

export const COLLAB_ROLE_PERMISSIONS: Record<CollaborationRole, readonly CollaborationPermission[]> = {
  OWNER: [
    'SESSION_CREATE',
    'SESSION_LIFECYCLE_CONTROL',
    'ROLE_ASSIGN',
    'LEASE_ACQUIRE_OR_HANDOVER',
    'VIEWPORT_BROADCAST',
    'SCREEN_BROADCAST',
    'SCREEN_SUBSCRIBE',
    'ANNOTATION_WRITE',
    'ANNOTATION_RESOLVE',
    'DASHBOARD_SAVE',
    'CHAT_SEND',
    'AUDIT_EXPORT_READ',
  ],
  PRESENTER: [
    'LEASE_ACQUIRE_OR_HANDOVER',
    'VIEWPORT_BROADCAST',
    'SCREEN_BROADCAST',
    'SCREEN_SUBSCRIBE',
    'ANNOTATION_WRITE',
    'DASHBOARD_SAVE',
    'CHAT_SEND',
  ],
  ANALYST: [
    'SCREEN_SUBSCRIBE',
    'ANNOTATION_WRITE',
    'DASHBOARD_SAVE',
    'CHAT_SEND',
  ],
  VIEWER: [
    'SCREEN_SUBSCRIBE',
  ],
  AUDITOR: [
    'SCREEN_SUBSCRIBE',
    'AUDIT_EXPORT_READ',
  ],
};

// Scope G: Capabilities strictly forbidden across ALL EADI-11 collaboration endpoints and roles
export const COLLAB_FORBIDDEN_PRIVILEGES = [
  'SUBMIT_LIVE_ORDER',
  'MINT_RISK_GRANT',
  'MODIFY_RISK_POLICY',
  'UNLOCK_LIVE_TRADING',
  'MUTATE_CAPITAL_ALLOCATION',
  'MUTATE_STRATEGY_PARAMS',
  'TRIGGER_KILL_SWITCH',
  'BYPASS_KILL_SWITCH',
  'BYPASS_RISK_GUARDIAN',
  'READ_BROKER_KEYS',
  'SIGN_RISK_GRANT',
] as const;

export type BroadcastableSurfaceId =
  | 'COMMAND_CENTRE'
  | 'ARATE_ENGINE'
  | 'MARKET_OBSERVATORY'
  | 'TOPOLOGY'
  | 'CODEBASE_DDD'
  | 'AUDIT_GOVERNANCE'
  | 'SHARED_COLLAB';

export interface SharedDashboardPreset {
  dashboardId: string;
  name: string;
  instrument: string;
  timeframe: string;
  activeTab: DeskTab;
  chartConfig: {
    showOrderBlocks: boolean;
    showLiquiditySweeps: boolean;
    showVolumeProfile: boolean;
    density: 'COMPACT' | 'STANDARD' | 'DETAILED';
  };
  filters: {
    assetClass: string;
    regimeFilter: string;
    evidenceFilter: string;
  };
  version: number;
  updatedBy: string;
  updatedAtUtc: string;
  savedByRole: CollaborationRole;
}

export interface PresenterLeaseState {
  leaseId: string;
  holderEmail: string;
  holderName: string;
  grantedAtUtc: string;
  expiresAtMs: number;
  expiresAtUtc: string;
  ttlSec: number;
}

export interface SharedSessionViewport {
  instrument: string;
  timeframe: string;
  activeTab: DeskTab;
  chartConfig: SharedDashboardPreset['chartConfig'];
  filters: SharedDashboardPreset['filters'];
  seq: number;
  updatedBy: string;
  updatedAtUtc: string;
}

export interface ScreenBroadcastState {
  active: boolean;
  broadcasterEmail: string | null;
  broadcasterName: string | null;
  captureConsentGranted: boolean;
  sharedSurface: BroadcastableSurfaceId | null;
  exposureRedacted: true;
  subscriberEmails: string[];
  startedAtUtc: string | null;
  frameSeq: number;
  latestSummaryPayload: Record<string, unknown> | null;
}

export interface CollabAnnotationRevision {
  version: number;
  editedBy: string;
  editedByRole: CollaborationRole;
  editedAtUtc: string;
  body: string;
}

export interface CollabAnnotationReply {
  replyId: string;
  authorEmail: string;
  authorRole: CollaborationRole;
  body: string;
  createdAtUtc: string;
}

export interface CollabAnnotation {
  annotationId: string;
  sessionId: string;
  subjectKind: InvestigationRequest['kind'] | 'CHART' | 'GENERAL';
  subjectId: string;
  title: string;
  body: string;
  evidenceRef?: InvestigationRequest;
  authorEmail: string;
  authorRole: CollaborationRole;
  version: number;
  resolved: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
  history: CollabAnnotationRevision[];
  replies: CollabAnnotationReply[];
}

export interface CollabParticipant {
  email: string;
  displayName: string;
  operatorRole: OperatorRole;
  collabRole: CollaborationRole;
  connected: boolean;
  followPresenter: boolean;
  privateTab: DeskTab;
  joinedAtUtc: string;
  lastSeenUtc: string;
  subscribedToBroadcast: boolean;
}

export interface CollabChatMessage {
  messageId: string;
  authorEmail: string;
  authorRole: CollaborationRole;
  body: string;
  sentAtUtc: string;
}

export interface CollabAuditEvent {
  eventId: string;
  action: string;
  actorEmail: string;
  collabRole: CollaborationRole | 'SYSTEM';
  detail: string;
  occurredAtUtc: string;
}

export type CollabSessionStatus = 'ACTIVE' | 'PAUSED' | 'TERMINATED' | 'REVOKED';

export interface SharedCollabSession {
  sessionId: string;
  title: string;
  inviteCode: string;
  ownerEmail: string;
  status: CollabSessionStatus;
  createdAtUtc: string;
  updatedAtUtc: string;
  presenterLease: PresenterLeaseState | null;
  sharedViewport: SharedSessionViewport;
  broadcast: ScreenBroadcastState;
  participants: CollabParticipant[];
  annotations: CollabAnnotation[];
  chatMessages: CollabChatMessage[];
  auditTrail: CollabAuditEvent[];
}

export function hasCollabPermission(
  role: CollaborationRole,
  permission: CollaborationPermission
): boolean {
  return (COLLAB_ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

export function isCollabForbiddenPrivilege(action: string): boolean {
  const norm = action.trim().toUpperCase();
  return (COLLAB_FORBIDDEN_PRIVILEGES as readonly string[]).includes(norm);
}

export function mapOperatorRoleToDefaultCollabRole(role: OperatorRole): CollaborationRole {
  switch (role) {
    case 'OWNER':
    case 'MASTER_ADMIN':
      return 'OWNER';
    case 'TRADER':
      return 'PRESENTER';
    case 'QUANT_ANALYST':
    case 'RESEARCHER':
    case 'ADMIN':
      return 'ANALYST';
    case 'RISK_OFFICER':
      return 'AUDITOR';
    case 'VIEWER':
    case 'SYSTEM_AGENT':
    default:
      return 'VIEWER';
  }
}

export function isPresenterLeaseExpired(
  lease: PresenterLeaseState | null,
  nowMs: number = Date.now()
): boolean {
  if (!lease) return true;
  return nowMs >= lease.expiresAtMs;
}

const SENSITIVE_KEY_PATTERN =
  /(secret|password|privatekey|private_key|apikey|api_key|token|bearer|signature|pem|credential|vault)/i;

// Scope C Exposure Protection: redacts credentials, secrets, signing keys, and tokens
// prior to storing or broadcasting any shared collaboration surface payload.
export function redactCollaborationExposure<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(/-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
      .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]') as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactCollaborationExposure(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED_BY_COLLAB_EXPOSURE_GUARD]';
      } else {
        out[k] = redactCollaborationExposure(v);
      }
    }
    return out as T;
  }
  return value;
}
