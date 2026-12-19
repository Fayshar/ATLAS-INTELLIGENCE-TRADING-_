import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Lock,
  MessageSquare,
  Monitor,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  COLLAB_FORBIDDEN_PRIVILEGES,
  type BroadcastableSurfaceId,
  type CollabAnnotation,
  type CollaborationRole,
  type SharedCollabSession,
  type SharedDashboardPreset,
} from '../domain/sharedCollaboration';
import type { InvestigationRequest } from '../domain/architectureGovernanceContracts';
import { useAuth } from '../contexts/AuthContext';
import {
  authorizedFetch,
  closeWebSocketSafely,
  getActiveAuthToken,
  safeParseJson,
} from '../lib/apiClient';
import type { DeskTab } from '../types/atlas';

interface SharedCollaborationWorkspaceProps {
  currentTab: DeskTab;
  selectedInstrument: string;
  selectedTimeframe: string;
  onNavigateTab: (tab: DeskTab) => void;
  onSyncNavigationContext?: (instrument: string, timeframe: string, targetTab?: DeskTab) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
}

const BROADCAST_SURFACES: Array<{ id: BroadcastableSurfaceId; label: string }> = [
  { id: 'COMMAND_CENTRE', label: 'Command Centre' },
  { id: 'ARATE_ENGINE', label: 'ARATE Engine (17-View)' },
  { id: 'MARKET_OBSERVATORY', label: 'Market Observatory' },
  { id: 'TOPOLOGY', label: '7-Plane Control Tower' },
  { id: 'CODEBASE_DDD', label: 'Repo Governance' },
  { id: 'AUDIT_GOVERNANCE', label: 'Full Read-Only Audit' },
];

export const SharedCollaborationWorkspace: React.FC<SharedCollaborationWorkspaceProps> = ({
  selectedInstrument,
  selectedTimeframe,
  onNavigateTab,
  onSyncNavigationContext,
  onOpenInvestigation,
}) => {
  const { user, operatorRole, openAuthModal } = useAuth();
  const [dashboards, setDashboards] = useState<SharedDashboardPreset[]>([]);
  const [sessions, setSessions] = useState<SharedCollabSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [wsRoomConnected, setWsRoomConnected] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: 'OK' | 'WARN' | 'ERR'; text: string } | null>(null);

  // Forms
  const [newSessionTitle, setNewSessionTitle] = useState<string>('Desk Risk & ARATE Briefing');
  const [joinInviteCode, setJoinInviteCode] = useState<string>('');
  const [newDashName, setNewDashName] = useState<string>('Custom Shared Watch');
  const [selectedSurface, setSelectedSurface] = useState<BroadcastableSurfaceId>('ARATE_ENGINE');
  const [captureConsent, setCaptureConsent] = useState<boolean>(false);
  const [noteTitle, setNoteTitle] = useState<string>('');
  const [noteBody, setNoteBody] = useState<string>('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState<string>('');
  const [editingVersion, setEditingVersion] = useState<number>(1);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [chatInput, setChatInput] = useState<string>('');
  const [privateExploreTab, setPrivateExploreTab] = useState<DeskTab>('SHARED_COLLAB');
  const [firewallProbeResult, setFirewallProbeResult] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const lastSyncedViewportSeqRef = useRef<number>(-1);
  activeSessionIdRef.current = activeSessionId;

  const activeSession = sessions.find((s) => s.sessionId === activeSessionId) ?? sessions[0] ?? null;
  const currentParticipant = activeSession?.participants.find(
    (p) => user?.email && p.email.toLowerCase() === user.email.toLowerCase()
  );

  const loadCollabData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [dashRes, sessRes] = await Promise.all([
        authorizedFetch('/api/collab/dashboards'),
        authorizedFetch('/api/collab/sessions'),
      ]);
      const dashJson = await safeParseJson<{ dashboards?: SharedDashboardPreset[] }>(dashRes);
      const sessJson = await safeParseJson<{ sessions?: SharedCollabSession[] }>(sessRes);
      if (dashRes.ok && Array.isArray(dashJson?.dashboards)) {
        setDashboards(dashJson.dashboards);
      }
      if (sessRes.ok && Array.isArray(sessJson?.sessions)) {
        setSessions(sessJson.sessions);
        if (!activeSessionIdRef.current && sessJson.sessions.length > 0) {
          setActiveSessionId(sessJson.sessions[0].sessionId);
        }
      }
    } catch (err) {
      setFeedback({
        kind: 'ERR',
        text: err instanceof Error ? err.message : 'Unable to fetch collaboration workspace state.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadCollabData();
  }, [loadCollabData]);

  // Live WS Room Synchronization for Joined Sessions
  useEffect(() => {
    if (!user || !activeSession?.sessionId) {
      setWsRoomConnected(false);
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;

    const connectRoom = async () => {
      try {
        const token = await getActiveAuthToken();
        if ((!user && !token) || cancelled) return;
        const ticketRes = await authorizedFetch('/api/ws/ticket', {
          method: 'POST',
        });
        const ticketJson = await safeParseJson<{ ticket?: string }>(ticketRes);
        if (!ticketRes.ok || !ticketJson?.ticket || cancelled) return;

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(`${proto}//${window.location.host}/ws/market-stream?ticket=${encodeURIComponent(ticketJson.ticket)}`);
        wsRef.current = socket;
        socket.onerror = () => {
          // Handled safely on close
        };

        socket.onopen = () => {
          if (cancelled || !socket || socket.readyState !== WebSocket.OPEN) return;
          socket.send(JSON.stringify({ type: 'COLLAB_JOIN_ROOM', sessionId: activeSession.sessionId }));
        };

        socket.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as {
              type?: string;
              sessionId?: string;
              payload?: Record<string, unknown>;
              session?: SharedCollabSession;
              serverTime?: string;
            };
            if (msg.type === 'COLLAB_ROOM_JOINED' && msg.session) {
              setWsRoomConnected(true);
              setSessions((prev) =>
                prev.some((s) => s.sessionId === msg.session!.sessionId)
                  ? prev.map((s) => (s.sessionId === msg.session!.sessionId ? msg.session! : s))
                  : [msg.session!, ...prev]
              );
              return;
            }
            const targetSid = msg.sessionId ?? activeSession.sessionId;
            if (msg.type === 'COLLAB_SESSION_SYNC') {
              const synced = msg.payload?.session as SharedCollabSession | undefined;
              if (synced?.sessionId) {
                setSessions((prev) =>
                  prev.some((s) => s.sessionId === synced.sessionId)
                    ? prev.map((s) => (s.sessionId === synced.sessionId ? synced : s))
                    : [synced, ...prev]
                );
              }
              return;
            }
            if (msg.type === 'COLLAB_VIEWPORT_SYNC') {
              const nextVp = msg.payload?.sharedViewport as SharedCollabSession['sharedViewport'] | undefined;
              if (nextVp) {
                setSessions((prev) =>
                  prev.map((s) =>
                    s.sessionId === targetSid && nextVp.seq >= s.sharedViewport.seq
                      ? { ...s, sharedViewport: nextVp, updatedAtUtc: msg.serverTime ?? s.updatedAtUtc }
                      : s
                  )
                );
              }
              return;
            }
            if (msg.type === 'COLLAB_PRESENCE_UPDATE') {
              const parts = msg.payload?.participants as SharedCollabSession['participants'] | undefined;
              if (Array.isArray(parts)) {
                setSessions((prev) =>
                  prev.map((s) => (s.sessionId === targetSid ? { ...s, participants: parts } : s))
                );
              }
              return;
            }
            if (msg.type === 'COLLAB_CHAT_MESSAGE') {
              const chatMsg = msg.payload?.message as SharedCollabSession['chatMessages'][number] | undefined;
              if (chatMsg?.messageId) {
                setSessions((prev) =>
                  prev.map((s) =>
                    s.sessionId === targetSid &&
                    !s.chatMessages.some((m) => m.messageId === chatMsg.messageId)
                      ? { ...s, chatMessages: [chatMsg, ...s.chatMessages].slice(0, 100) }
                      : s
                  )
                );
              }
              return;
            }
            if (msg.type === 'COLLAB_ANNOTATION_UPDATED') {
              const ann = msg.payload?.annotation as CollabAnnotation | undefined;
              if (ann?.annotationId) {
                setSessions((prev) =>
                  prev.map((s) => {
                    if (s.sessionId !== targetSid) return s;
                    const exists = s.annotations.some((a) => a.annotationId === ann.annotationId);
                    return {
                      ...s,
                      annotations: exists
                        ? s.annotations.map((a) => (a.annotationId === ann.annotationId ? ann : a))
                        : [ann, ...s.annotations],
                    };
                  })
                );
              }
              return;
            }
            if (msg.type === 'COLLAB_BROADCAST_FRAME') {
              const fullCast = msg.payload?.broadcast as SharedCollabSession['broadcast'] | undefined;
              setSessions((prev) =>
                prev.map((s) => {
                  if (s.sessionId !== targetSid) return s;
                  if (fullCast) return { ...s, broadcast: fullCast };
                  const frameSeq = Number(msg.payload?.frameSeq ?? s.broadcast.frameSeq + 1);
                  const sharedSurface = (msg.payload?.sharedSurface ??
                    s.broadcast.sharedSurface) as BroadcastableSurfaceId | null;
                  const payloadSummary = (msg.payload?.payload ??
                    s.broadcast.latestSummaryPayload) as Record<string, unknown> | null;
                  if (frameSeq < s.broadcast.frameSeq) return s;
                  return {
                    ...s,
                    broadcast: {
                      ...s.broadcast,
                      active: true,
                      frameSeq,
                      sharedSurface,
                      latestSummaryPayload: payloadSummary,
                    },
                  };
                })
              );
              return;
            }
            if (msg.type === 'COLLAB_SESSION_TERMINATED') {
              const termStatus = (msg.payload?.status as SharedCollabSession['status']) ?? 'TERMINATED';
              setSessions((prev) =>
                prev.map((s) =>
                  s.sessionId === targetSid
                    ? {
                        ...s,
                        status: termStatus,
                        presenterLease: null,
                        broadcast: { ...s.broadcast, active: false, subscriberEmails: [] },
                      }
                    : s
                )
              );
            }
          } catch {
            // ignore non-JSON WS message
          }
        };

        socket.onclose = () => {
          if (!cancelled) setWsRoomConnected(false);
        };
      } catch {
        if (!cancelled) setWsRoomConnected(false);
      }
    };

    void connectRoom();

    return () => {
      cancelled = true;
      closeWebSocketSafely(socket, (openWs) => {
        openWs.send(JSON.stringify({ type: 'COLLAB_LEAVE_ROOM', sessionId: activeSession.sessionId }));
      });
      wsRef.current = null;
      setWsRoomConnected(false);
    };
  }, [user, activeSession?.sessionId]);

  // Follow-Presenter mode synchronization cleanly tracks shared viewport seq without sync loops
  useEffect(() => {
    if (!activeSession || !currentParticipant?.followPresenter || !onSyncNavigationContext) return;
    if (lastSyncedViewportSeqRef.current === activeSession.sharedViewport.seq) return;
    lastSyncedViewportSeqRef.current = activeSession.sharedViewport.seq;
    if (
      activeSession.sharedViewport.instrument !== selectedInstrument ||
      activeSession.sharedViewport.timeframe !== selectedTimeframe
    ) {
      onSyncNavigationContext(
        activeSession.sharedViewport.instrument,
        activeSession.sharedViewport.timeframe
      );
    }
  }, [activeSession, currentParticipant?.followPresenter, onSyncNavigationContext, selectedInstrument, selectedTimeframe]);

  const postCollab = async <
    T extends {
      success?: boolean;
      session?: SharedCollabSession;
      annotation?: CollabAnnotation;
      error?: string;
      reason?: string;
    },
  >(
    url: string,
    body: Record<string, unknown>,
    method: 'POST' | 'PATCH' = 'POST'
  ): Promise<T | null> => {
    const res = await authorizedFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await safeParseJson<T>(res)) ?? ({} as T);
    if (!res.ok) {
      setFeedback({
        kind: res.status === 409 ? 'WARN' : 'ERR',
        text: `${json.error || `HTTP ${res.status}`}: ${json.reason || 'Request rejected by server RBAC or version guard.'}`,
      });
      return json;
    }
    if (json.session) {
      setSessions((prev) =>
        prev.some((s) => s.sessionId === json.session!.sessionId)
          ? prev.map((s) => (s.sessionId === json.session!.sessionId ? json.session! : s))
          : [json.session!, ...prev]
      );
    }
    setFeedback(null);
    return json;
  };

  if (!user) {
    return (
      <div className="rounded-xl atlas-glass-panel p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-mono text-blue-400">
          <Users className="w-4 h-4" />
          <span>EADI-11 SHARED SCREENS & MULTI-USER COLLABORATION</span>
        </div>
        <h2 className="text-lg font-bold text-slate-100">Authentication Required for Live Collaboration Rooms</h2>
        <p className="text-sm text-slate-300 max-w-2xl">
          Every shared session, presenter lease, screen broadcast, and collaborative research note is server-authoritative with strict RBAC (OWNER, PRESENTER, ANALYST, VIEWER, AUDITOR) and zero execution or capital privileges.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('SIGN_IN')}
          className="atlas-btn-primary px-4 py-2 rounded-lg text-xs font-mono whitespace-nowrap shrink-0"
        >
          Sign In to Enter Collaboration Workspace
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Architecture Header & Privilege Boundary Proof */}
      <div className="rounded-xl atlas-glass-panel-glow p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-blue-400">
            <Users className="w-4 h-4 shrink-0" />
            <span>EADI-11 SHARED COLLABORATION PLANE · SERVER-AUTHORITATIVE RBAC</span>
          </div>
          <h1 className="text-lg font-bold text-slate-100">
            Shared Dashboards, Live Synchronized Sessions &amp; Collaborative Research
          </h1>
          <div className="text-xs font-mono text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>Operator: {user.email} ({operatorRole})</span>
            <span aria-hidden="true">·</span>
            <span>Room Role: {currentParticipant?.collabRole ?? 'UNJOINED'}</span>
            <span aria-hidden="true">·</span>
            <span className={wsRoomConnected ? 'text-emerald-400' : 'text-blue-300'}>
              WS Room: {wsRoomConnected ? 'SYNCHRONIZED' : 'HTTP POLL / STANDBY'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300 inline-flex items-center gap-1 whitespace-nowrap">
              <Lock className="w-3 h-3" />
              <span>Zero Risk/Order Privilege · L0 Locked</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          <button
            type="button"
            onClick={() => void loadCollabData()}
            className="atlas-glass-subnode flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-200 hover:border-blue-500/50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Sync</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('AUDIT_GOVERNANCE')}
            className="atlas-glass-subnode flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-blue-300 hover:border-blue-500/50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Full Audit Report</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-mono flex items-center justify-between gap-2 ${
            feedback.kind === 'ERR'
              ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
              : feedback.kind === 'WARN'
              ? 'border-blue-500/40 bg-blue-950/35 text-blue-200'
              : 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white whitespace-nowrap shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Row 1: Scope A (Shared Dashboards) + Scope B (Create/Join Session) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Session Selector, Creation & Invite Join */}
        <div className="lg:col-span-7 rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider">
              Scope B · Synchronized Sessions &amp; Invite Access
            </h2>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {sessions.length} active/recorded room(s)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newSessionTitle}
                onChange={(e) => setNewSessionTitle(e.target.value)}
                placeholder="New room title..."
                aria-label="New collaboration session title"
                className="atlas-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await postCollab<{ session?: SharedCollabSession }>('/api/collab/sessions', {
                    title: newSessionTitle,
                    instrument: selectedInstrument,
                    timeframe: selectedTimeframe,
                    activeTab: 'COMMAND_CENTRE',
                    leaseTtlSec: 300,
                  });
                  if (res?.session) setActiveSessionId(res.session.sessionId);
                }}
                className="atlas-btn-primary px-3 py-1.5 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Room</span>
              </button>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={joinInviteCode}
                onChange={(e) => setJoinInviteCode(e.target.value)}
                placeholder="Invite code (INV-XXXXXX)"
                aria-label="Invite code"
                className="atlas-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg uppercase"
              />
              <button
                type="button"
                onClick={async () => {
                  const res = await postCollab<{ session?: SharedCollabSession }>('/api/collab/join-by-invite', {
                    inviteCode: joinInviteCode,
                  });
                  if (res?.session) {
                    setActiveSessionId(res.session.sessionId);
                    setJoinInviteCode('');
                  }
                }}
                className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 hover:border-blue-500/50 whitespace-nowrap shrink-0"
              >
                Join Invite
              </button>
            </div>
          </div>

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-40 overflow-y-auto text-xs font-mono">
            {sessions.length === 0 ? (
              <div className="p-3 text-slate-500">
                No synchronized session rooms created yet. Create a room or join with an invite code above.
              </div>
            ) : (
              sessions.map((s) => {
                const isSelected = activeSession?.sessionId === s.sessionId;
                return (
                  <button
                    key={s.sessionId}
                    type="button"
                    onClick={() => setActiveSessionId(s.sessionId)}
                    className={`w-full text-left p-2.5 flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-blue-500/15 text-slate-100'
                        : 'text-slate-300 hover:bg-slate-500/[0.04]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{s.title}</div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {s.sessionId} · Invite: <span className="text-blue-300">{s.inviteCode}</span> · Presenter:{' '}
                        {s.presenterLease?.holderName ?? 'Unclaimed'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-semibold ${
                          s.status === 'ACTIVE'
                            ? 'text-emerald-400'
                            : s.status === 'PAUSED'
                            ? 'text-blue-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {s.status}
                      </div>
                      <div className="text-[10px] text-slate-500">{s.participants.length} member(s)</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Scope A: Saved Shared Dashboards */}
        <div className="lg:col-span-5 rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider">
              Scope A · Saved Shared Dashboards
            </h2>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">{dashboards.length} presets</span>
          </div>

          <div className="flex gap-1.5 text-xs font-mono">
            <input
              type="text"
              value={newDashName}
              onChange={(e) => setNewDashName(e.target.value)}
              placeholder="Preset layout name..."
              aria-label="Dashboard preset name"
              className="atlas-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg"
            />
            <button
              type="button"
              onClick={async () => {
                const res = await authorizedFetch('/api/collab/dashboards', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: newDashName,
                    instrument: activeSession?.sharedViewport.instrument ?? selectedInstrument,
                    timeframe: activeSession?.sharedViewport.timeframe ?? selectedTimeframe,
                    activeTab: activeSession?.sharedViewport.activeTab ?? 'COMMAND_CENTRE',
                    sessionId: activeSession?.sessionId,
                  }),
                });
                const json = await safeParseJson<{ success?: boolean; error?: string; reason?: string }>(res);
                if (!res.ok) {
                  setFeedback({
                    kind: 'ERR',
                    text: `${json?.error || res.status}: ${json?.reason || 'Cannot save preset.'}`,
                  });
                } else {
                  setFeedback({ kind: 'OK', text: `Saved shared dashboard preset '${newDashName}'.` });
                  await loadCollabData();
                }
              }}
              className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-blue-300 hover:border-blue-500/50 whitespace-nowrap shrink-0"
            >
              Save Current
            </button>
          </div>

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-40 overflow-y-auto text-xs font-mono">
            {dashboards.map((dash) => (
              <div
                key={dash.dashboardId}
                className="p-2.5 flex items-center justify-between gap-2 hover:bg-slate-500/[0.04] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-slate-100 font-semibold truncate">{dash.name}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {dash.instrument} · {dash.timeframe} · {dash.activeTab} · v{dash.version}
                  </div>
                </div>
                {activeSession && (
                  <button
                    type="button"
                    onClick={() =>
                      void postCollab(`/api/collab/sessions/${activeSession.sessionId}/viewport`, {
                        instrument: dash.instrument,
                        timeframe: dash.timeframe,
                        activeTab: dash.activeTab,
                        chartConfig: dash.chartConfig,
                        filters: dash.filters,
                      })
                    }
                    className="atlas-glass-subnode px-2.5 py-1 rounded-md text-blue-300 hover:border-blue-500/50 whitespace-nowrap shrink-0"
                  >
                    Sync to Room
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Active Synchronized Session Workspace */}
      {activeSession && (
        <>
          {/* Scope B + C: Presenter Lease, Follow Mode, Session Lifecycle & Screen Broadcast */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Shared Viewport & Presenter Lease Controls */}
            <div className="lg:col-span-6 rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-slate-200 uppercase tracking-wider">
                  Presenter Lease &amp; Synchronized Viewport
                </div>
                <span className="text-blue-300 tabular-nums">Seq #{activeSession.sharedViewport.seq}</span>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50">
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-500">Shared Instrument</div>
                  <div className="text-slate-100 font-semibold mt-0.5">{activeSession.sharedViewport.instrument}</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-500">Timeframe</div>
                  <div className="text-slate-100 font-semibold mt-0.5">{activeSession.sharedViewport.timeframe}</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-500">Shared View</div>
                  <div className="text-blue-300 font-semibold mt-0.5 truncate">{activeSession.sharedViewport.activeTab}</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-slate-500">Lease Holder</div>
                  <div className="text-emerald-300 font-semibold mt-0.5 truncate">
                    {activeSession.presenterLease ? activeSession.presenterLease.holderName : 'NONE'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(['BTC/USD', 'ETH/USD', 'EUR/USD', 'XAU/USD'] as const).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() =>
                      void postCollab(`/api/collab/sessions/${activeSession.sessionId}/viewport`, {
                        instrument: sym,
                        timeframe: activeSession.sharedViewport.timeframe,
                      })
                    }
                    className={`atlas-glass-subnode px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 ${
                      activeSession.sharedViewport.instrument === sym
                        ? 'border-blue-500/50 bg-blue-500/18 text-blue-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
                <span className="text-slate-700" aria-hidden="true">|</span>
                {(['1M', '5M', '15M', '1H'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() =>
                      void postCollab(`/api/collab/sessions/${activeSession.sessionId}/viewport`, {
                        timeframe: tf,
                      })
                    }
                    className={`atlas-glass-subnode px-2 py-1 rounded-lg whitespace-nowrap shrink-0 ${
                      activeSession.sharedViewport.timeframe === tf
                        ? 'border-blue-500/50 bg-blue-500/18 text-blue-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Follow Presenter vs Private Exploration + Presenter Lease Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-300/70 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/viewport`, {
                      followPresenter: !(currentParticipant?.followPresenter ?? true),
                      privateTab: privateExploreTab,
                    })
                  }
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    currentParticipant?.followPresenter ?? true
                      ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                      : 'border-blue-500/40 bg-blue-950/35 text-blue-300'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {currentParticipant?.followPresenter ?? true ? 'Mode: Following Presenter' : 'Mode: Private Exploration'}
                  </span>
                </button>

                <select
                  aria-label="Private exploration tab"
                  value={privateExploreTab}
                  onChange={(e) => {
                    const nextTab = e.target.value as DeskTab;
                    setPrivateExploreTab(nextTab);
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/viewport`, {
                      followPresenter: false,
                      privateTab: nextTab,
                    });
                  }}
                  className="atlas-input px-2.5 py-1.5 rounded-lg"
                >
                  <option value="SHARED_COLLAB">Private Tab: Shared Collab</option>
                  <option value="ARATE_ENGINE">Private Tab: ARATE Engine</option>
                  <option value="RISK_CAPITAL">Private Tab: Risk Desk</option>
                  <option value="AUDIT_GOVERNANCE">Private Tab: Audit Matrix</option>
                </select>

                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lease`, {
                      action: 'ACQUIRE',
                      ttlSec: 300,
                    })
                  }
                  className="atlas-glass-subnode px-2.5 py-1.5 rounded-lg text-blue-300 hover:border-blue-500/50 whitespace-nowrap shrink-0"
                >
                  Acquire Lease
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lease`, {
                      action: 'RELEASE',
                    })
                  }
                  className="atlas-glass-subnode px-2.5 py-1.5 rounded-lg text-slate-300 hover:border-slate-500 whitespace-nowrap shrink-0"
                >
                  Release Lease
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lease`, {
                      action: 'REVOKE',
                    })
                  }
                  className="atlas-glass-subnode px-2.5 py-1.5 rounded-lg text-blue-300 hover:border-blue-500/50 whitespace-nowrap shrink-0"
                >
                  Revoke Lease
                </button>
                {activeSession.sharedViewport.activeTab !== 'SHARED_COLLAB' && (
                  <button
                    type="button"
                    onClick={() =>
                      onSyncNavigationContext
                        ? onSyncNavigationContext(
                            activeSession.sharedViewport.instrument,
                            activeSession.sharedViewport.timeframe,
                            activeSession.sharedViewport.activeTab
                          )
                        : onNavigateTab(activeSession.sharedViewport.activeTab)
                    }
                    className="atlas-btn-primary px-2.5 py-1.5 rounded-lg whitespace-nowrap shrink-0"
                  >
                    Open Shared View ({activeSession.sharedViewport.activeTab})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-300/70 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lifecycle`, {
                      action: activeSession.status === 'ACTIVE' ? 'PAUSE' : 'RESUME',
                    })
                  }
                  className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-200 hover:border-blue-500/50 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  {activeSession.status === 'ACTIVE' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{activeSession.status === 'ACTIVE' ? 'Pause Room' : 'Resume Room'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lifecycle`, {
                      action: 'TERMINATE',
                      reason: 'Closed by session owner',
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-950/30 text-rose-300 hover:border-rose-400 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <XCircle className="w-3 h-3" />
                  <span>Terminate Session</span>
                </button>
              </div>
            </div>

            {/* Scope C: Explicit-Consent, Exposure-Redacted Screen Broadcasting */}
            <div className="lg:col-span-6 rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Monitor className="w-4 h-4 text-blue-400" />
                  <span>Scope C · Consented Screen Broadcasting</span>
                </div>
                <span className={activeSession.broadcast.active ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                  {activeSession.broadcast.active ? `LIVE (${activeSession.broadcast.sharedSurface})` : 'IDLE'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Broadcast surface"
                  value={selectedSurface}
                  onChange={(e) => setSelectedSurface(e.target.value as BroadcastableSurfaceId)}
                  className="atlas-input px-2.5 py-1.5 rounded-lg"
                >
                  {BROADCAST_SURFACES.map((sf) => (
                    <option key={sf.id} value={sf.id}>
                      Surface: {sf.label}
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captureConsent}
                    onChange={(e) => setCaptureConsent(e.target.checked)}
                    className="rounded border-blue-500/40 accent-blue-500"
                  />
                  <span>Explicit Capture Consent Granted</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/broadcast`, {
                      action: 'START',
                      captureConsentGranted: captureConsent,
                      sharedSurface: selectedSurface,
                      frameSummary: {
                        surface: selectedSurface,
                        instrument: activeSession.sharedViewport.instrument,
                        timeframe: activeSession.sharedViewport.timeframe,
                        liveTradingEnabled: false,
                        operatorReadOnlyBroadcast: true,
                      },
                    })
                  }
                  className="atlas-btn-primary px-3 py-1.5 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Start Broadcast</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/broadcast`, {
                      action: 'SUBSCRIBE',
                    })
                  }
                  className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 hover:border-blue-500/50 whitespace-nowrap shrink-0"
                >
                  Subscribe
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void postCollab(`/api/collab/sessions/${activeSession.sessionId}/broadcast`, {
                      action: 'TERMINATE',
                    })
                  }
                  className="px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 text-rose-300 hover:border-rose-400 whitespace-nowrap shrink-0"
                >
                  Terminate Broadcast
                </button>
              </div>

              <div className="p-3 rounded-xl border border-slate-300/70 dark:border-slate-700/60 bg-slate-900/[0.04] dark:bg-slate-950/60 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Exposure Protection: REDACTED (zero secrets/tokens/keys)</span>
                  <span className="tabular-nums">
                    Frame #{activeSession.broadcast.frameSeq} · {activeSession.broadcast.subscriberEmails.length} subscriber(s)
                  </span>
                </div>
                <pre className="text-[11px] text-slate-300 overflow-x-auto max-h-24">
                  {activeSession.broadcast.latestSummaryPayload
                    ? JSON.stringify(activeSession.broadcast.latestSummaryPayload, null, 2)
                    : '// No active surface frame broadcast'}
                </pre>
              </div>
            </div>
          </div>

          {/* Row 3: Scope D (Collaborative Research Annotations) + Scope E/F (Participants, RBAC & Chat) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Collaborative Research Annotations */}
            <div className="lg:col-span-7 rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-mono font-semibold text-slate-200 uppercase tracking-wider">
                  Scope D · Collaborative Research Annotations (Optimistic Versioning)
                </h2>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {activeSession.annotations.length} note(s)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Annotation title..."
                  aria-label="Annotation title"
                  className="atlas-input px-2.5 py-1.5 rounded-lg"
                />
                <input
                  type="text"
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder={`Observation on ${activeSession.sharedViewport.instrument}...`}
                  aria-label="Annotation body"
                  className="atlas-input sm:col-span-2 px-2.5 py-1.5 rounded-lg"
                />
              </div>

              <div className="flex items-center gap-2 text-xs font-mono">
                <button
                  type="button"
                  onClick={async () => {
                    if (!noteTitle.trim() || !noteBody.trim()) return;
                    const res = await postCollab<{ annotation?: CollabAnnotation }>(
                      `/api/collab/sessions/${activeSession.sessionId}/annotations`,
                      {
                        subjectKind: 'CHART',
                        subjectId: activeSession.sharedViewport.instrument,
                        title: noteTitle,
                        body: noteBody,
                        evidenceRef: {
                          kind: 'EVENT_TRACE',
                          id: '',
                          label: `Shared Note (${activeSession.sharedViewport.instrument})`,
                        },
                      }
                    );
                    if (res?.annotation) {
                      setNoteTitle('');
                      setNoteBody('');
                      await loadCollabData();
                    }
                  }}
                  className="atlas-btn-primary px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0"
                >
                  Publish Anchored Note
                </button>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-72 overflow-y-auto text-xs">
                {activeSession.annotations.length === 0 ? (
                  <div className="p-3 font-mono text-slate-500">
                    No research annotations recorded yet in this room.
                  </div>
                ) : (
                  activeSession.annotations.map((ann) => (
                    <div
                      key={ann.annotationId}
                      className="p-3 space-y-2 hover:bg-slate-500/[0.04] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <div className="min-w-0">
                          <span className="text-blue-300 font-semibold">{ann.subjectId}</span>
                          <span className="text-slate-500 mx-1.5">·</span>
                          <span className="text-slate-100 font-sans font-semibold">{ann.title}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums">
                          <span className="text-slate-400">v{ann.version}</span>
                          <span className={ann.resolved ? 'text-emerald-400' : 'text-blue-300'}>
                            {ann.resolved ? 'RESOLVED' : 'OPEN'}
                          </span>
                        </div>
                      </div>

                      {editingNoteId === ann.annotationId ? (
                        <div className="space-y-2 font-mono">
                          <textarea
                            value={editingBody}
                            onChange={(e) => setEditingBody(e.target.value)}
                            rows={2}
                            className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-xs"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await postCollab(
                                  `/api/collab/sessions/${activeSession.sessionId}/annotations/${ann.annotationId}`,
                                  {
                                    expectedVersion: editingVersion,
                                    body: editingBody,
                                  },
                                  'PATCH'
                                );
                                setEditingNoteId(null);
                                await loadCollabData();
                              }}
                              className="atlas-btn-primary px-2.5 py-1 rounded-lg"
                            >
                              Save (v{editingVersion})
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingNoteId(null)}
                              className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-slate-300">{ann.body}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                        <span>
                          By {ann.authorEmail} ({ann.authorRole}) · {ann.history.length} revision(s)
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(ann.annotationId);
                              setEditingBody(ann.body);
                              setEditingVersion(ann.version);
                            }}
                            className="text-blue-300 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await postCollab(
                                `/api/collab/sessions/${activeSession.sessionId}/annotations/${ann.annotationId}`,
                                {
                                  expectedVersion: ann.version,
                                  resolved: !ann.resolved,
                                },
                                'PATCH'
                              );
                              await loadCollabData();
                            }}
                            className="text-emerald-300 hover:underline"
                          >
                            {ann.resolved ? 'Reopen' : 'Resolve'}
                          </button>
                          {onOpenInvestigation && ann.evidenceRef && (
                            <button
                              type="button"
                              onClick={() => onOpenInvestigation(ann.evidenceRef!)}
                              className="text-slate-300 hover:text-blue-300 hover:underline"
                            >
                              Inspect Evidence
                            </button>
                          )}
                        </div>
                      </div>

                      {ann.replies.length > 0 && (
                        <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1 font-mono text-[11px]">
                          {ann.replies.map((rep) => (
                            <div key={rep.replyId} className="text-slate-300">
                              <span className="text-blue-400">{rep.authorEmail}</span> ({rep.authorRole}): {rep.body}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex gap-1.5 font-mono text-[11px]">
                        <input
                          type="text"
                          value={replyDrafts[ann.annotationId] ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [ann.annotationId]: e.target.value }))
                          }
                          placeholder="Add discussion reply..."
                          className="atlas-input flex-1 px-2.5 py-1 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const draft = replyDrafts[ann.annotationId] ?? '';
                            if (!draft.trim()) return;
                            await postCollab(
                              `/api/collab/sessions/${activeSession.sessionId}/annotations/${ann.annotationId}/replies`,
                              { body: draft }
                            );
                            setReplyDrafts((prev) => ({ ...prev, [ann.annotationId]: '' }));
                            await loadCollabData();
                          }}
                          className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-200 hover:border-blue-500/50 whitespace-nowrap shrink-0"
                        >
                          Reply
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Scope E & F: Live WS Presence, RBAC Roster & Room Chat */}
            <div className="lg:col-span-5 space-y-4 font-mono text-xs">
              {/* Participant Presence & Server-Side RBAC */}
              <div className="rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-blue-400" />
                    <span>Scope E/F · Presence &amp; RBAC ({activeSession.participants.length})</span>
                  </div>
                </div>

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-44 overflow-y-auto">
                  {activeSession.participants.map((p) => {
                    const isSelf = Boolean(user?.email && p.email.toLowerCase() === user.email.toLowerCase());
                    const isOwnerActor = currentParticipant?.collabRole === 'OWNER';
                    const isHolderActor = Boolean(
                      user?.email &&
                        activeSession.presenterLease?.holderEmail.toLowerCase() === user.email.toLowerCase()
                    );
                    const canHandoverTarget =
                      !isSelf &&
                      (isOwnerActor || isHolderActor) &&
                      p.collabRole !== 'VIEWER' &&
                      p.collabRole !== 'AUDITOR';
                    const canRemoveTarget =
                      isOwnerActor && p.email.toLowerCase() !== activeSession.ownerEmail.toLowerCase();

                    return (
                      <div
                        key={p.email}
                        className="p-2.5 flex items-center justify-between gap-2 hover:bg-slate-500/[0.04] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-100 font-semibold truncate">
                            {p.displayName} ({p.email})
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {p.connected ? 'WS LIVE' : 'HTTP/IDLE'} ·{' '}
                            {p.followPresenter ? 'Following Presenter' : `Private (${p.privateTab})`}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {canHandoverTarget && (
                            <button
                              type="button"
                              onClick={() =>
                                void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lease`, {
                                  action: 'HANDOVER',
                                  targetEmail: p.email,
                                  ttlSec: 300,
                                })
                              }
                              className="atlas-glass-subnode px-2 py-1 rounded-md text-emerald-300 hover:border-emerald-400/50 text-[10px] whitespace-nowrap shrink-0"
                            >
                              Handover
                            </button>
                          )}
                          <select
                            aria-label={`Collaboration role for ${p.email}`}
                            value={p.collabRole}
                            disabled={!isOwnerActor}
                            onChange={(e) =>
                              void postCollab(`/api/collab/sessions/${activeSession.sessionId}/roles`, {
                                targetEmail: p.email,
                                collabRole: e.target.value as CollaborationRole,
                              })
                            }
                            className="atlas-input px-2 py-1 rounded-md text-blue-300 text-[11px] disabled:opacity-70"
                          >
                            {(['OWNER', 'PRESENTER', 'ANALYST', 'VIEWER', 'AUDITOR'] as const).map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          {canRemoveTarget && (
                            <button
                              type="button"
                              onClick={() =>
                                void postCollab(`/api/collab/sessions/${activeSession.sessionId}/lifecycle`, {
                                  action: 'REMOVE_PARTICIPANT',
                                  targetEmail: p.email,
                                })
                              }
                              className="px-2 py-1 rounded-md border border-rose-500/40 bg-rose-950/30 text-rose-300 hover:border-rose-400 text-[10px] whitespace-nowrap shrink-0"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Room Chat */}
              <div className="rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-2.5">
                <div className="font-semibold text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-blue-400" />
                  <span>Live Room Communication</span>
                </div>
                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-36 overflow-y-auto">
                  {activeSession.chatMessages.length === 0 ? (
                    <div className="text-slate-500 p-2.5">
                      No messages in room yet.
                    </div>
                  ) : (
                    activeSession.chatMessages.map((m) => (
                      <div key={m.messageId} className="p-2.5">
                        <div className="text-[10px] text-blue-400">
                          {m.authorEmail} ({m.authorRole})
                        </div>
                        <div className="text-slate-200 mt-0.5">{m.body}</div>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send room message..."
                    aria-label="Room chat message"
                    className="atlas-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!chatInput.trim()) return;
                      await postCollab(`/api/collab/sessions/${activeSession.sessionId}/chat`, {
                        body: chatInput,
                      });
                      setChatInput('');
                    }}
                    className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-blue-300 hover:border-blue-500/50 flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Scope G: Privilege Isolation Boundary Verification Panel */}
      <div className="rounded-xl atlas-glass-panel p-4 sm:p-5 space-y-2.5 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-blue-300 font-semibold">
            <ShieldAlert className="w-4 h-4" />
            <span>Scope G · Zero Risk / Capital / Order / Key Privilege Firewall</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await authorizedFetch('/api/collab/privileged-guard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'SUBMIT_LIVE_ORDER',
                  sessionId: activeSession?.sessionId,
                }),
              });
              const json = await safeParseJson<{ error?: string; reason?: string }>(res);
              setFirewallProbeResult(
                `HTTP ${res.status} (${json?.error ?? 'BLOCKED'}): ${json?.reason ?? 'Privileged execution strictly isolated.'}`
              );
            }}
            className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 hover:border-blue-400/50 whitespace-nowrap shrink-0"
          >
            Verify 403 Firewall Probe
          </button>
        </div>
        <div className="text-[11px] text-slate-400">
          Blocked across all roles (OWNER..AUDITOR): {COLLAB_FORBIDDEN_PRIVILEGES.join(', ')}
        </div>
        {firewallProbeResult && (
          <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/30 text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{firewallProbeResult}</span>
          </div>
        )}
      </div>
    </div>
  );
};
