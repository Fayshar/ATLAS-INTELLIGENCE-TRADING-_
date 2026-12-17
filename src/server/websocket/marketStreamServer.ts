// Spec Sec 07 + EADI-11 + Report 6 S16.3: Hardened WebSocket Stream & Collaboration Server
// (Single-Use Ticket Auth, Ping/Pong Heartbeat, Stale Drop, Room Presence/Sync/Broadcast, Explicit S16.3 Command Blocking)
import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { extractWsToken, resolvePrincipalFromToken } from '../../lib/serverAuth.ts';
import { isProhibitedInterventionAction } from '../../domain/architectureGovernanceContracts.ts';
import {
  type BroadcastableSurfaceId,
  isCollabForbiddenPrivilege,
  redactCollaborationExposure,
} from '../../domain/sharedCollaboration.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { computeAggregateIngestionStats } from '../services/marketEngineService.ts';
import { buildProductionReadinessReport } from '../services/productionService.ts';
import {
  getCollabSession,
  manageScreenBroadcast,
  registerCollabRoomBroadcaster,
  sendCollabChatMessage,
  syncSessionViewport,
  updateWsCollabPresence,
} from '../services/sharedCollabService.ts';

const WS_HEARTBEAT_INTERVAL_MS = 25_000;

export function buildWsSnapshotPayload(runtime: AtlasRuntime, authenticated: boolean) {
  const base: Record<string, unknown> = {
    type: 'MARKET_SNAPSHOT',
    authenticated,
    assets: runtime.marketInfraState.assets,
    feeds: runtime.marketInfraState.feeds,
    qualityEvents: runtime.marketInfraState.qualityEvents,
    recentTicks: runtime.marketInfraState.tickRingBuffer.slice(-20).reverse(),
    recentTrades: runtime.marketInfraState.recentTrades,
    stats: computeAggregateIngestionStats(runtime),
    serverTime: new Date().toISOString(),
  };
  if (authenticated) {
    base.paperPortfolio = runtime.getPaperPortfolioPayload();
    base.brokerOverview = runtime.getBrokerOverviewPayload();
    base.productionReport = buildProductionReadinessReport(runtime);
  }
  return base;
}

export function attachMarketWebSocketServer(server: http.Server, runtime: AtlasRuntime) {
  const wss = new WebSocketServer({
    server,
    path: '/ws/market-stream',
    maxPayload: 64 * 1024,
    verifyClient: (info, done) => {
      const origin = typeof info.origin === 'string' ? info.origin : info.req.headers.origin;
      const host = info.req.headers.host;
      const originCheck = runtime.usf.originValidator.isAllowedOrigin(
        typeof origin === 'string' ? origin : undefined,
        host
      );
      const remoteIp = info.req.socket?.remoteAddress || '127.0.0.1';
      if (!originCheck.allowed || runtime.usf.ipReputation.isBlocked(remoteIp)) {
        runtime.usf.threatDetection.ingestEvent({
          category: 'API_ABUSE',
          severity: 'MEDIUM',
          actorIdentity: `WS:${remoteIp}`,
          ipAddress: remoteIp,
          targetResource: '/ws/market-stream',
          reasonCode: originCheck.allowed ? 'IP_QUARANTINED' : originCheck.reasonCode,
          summary: `WebSocket upgrade rejected (${originCheck.reasonCode})`,
          verifiedSignal: true,
        });
        done(false, 403, 'FORBIDDEN_WS_ORIGIN_OR_IP');
        return;
      }
      done(true);
    },
  });
  const aliveSockets = new WeakSet<WebSocket>();
  const lastClientSeq = new WeakMap<WebSocket, number>();
  const wsMessageTimestamps = new WeakMap<WebSocket, number[]>();
  const collabRoomsBySession = new Map<string, Set<WebSocket>>();
  const joinedRoomsBySocket = new WeakMap<WebSocket, Set<string>>();

  // Register live server-to-room broadcaster so REST mutations push immediately to joined WebSocket clients
  registerCollabRoomBroadcaster(runtime, (sessionId, event, eligibleEmails) => {
    const room = collabRoomsBySession.get(sessionId);
    if (!room || room.size === 0) return;
    const allowedSet = eligibleEmails
      ? new Set(eligibleEmails.map((e) => e.toLowerCase()))
      : null;
    const session = getCollabSession(runtime, sessionId);
    const activeMemberEmails = new Set(
      (session?.participants ?? []).map((p) => p.email.toLowerCase())
    );
    const serialized = JSON.stringify(event);
    for (const peer of room) {
      if (peer.readyState !== WebSocket.OPEN) continue;
      const peerAuth = runtime.wsClientAuth.get(peer);
      if (!peerAuth) continue;
      const peerEmail = peerAuth.email.toLowerCase();
      if (!activeMemberEmails.has(peerEmail)) continue;
      if (allowedSet && !allowedSet.has(peerEmail)) continue;
      peer.send(serialized);
    }
  });

  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (!aliveSockets.has(client)) {
        runtime.wsClients.delete(client);
        runtime.wsClientAuth.delete(client);
        client.terminate();
        continue;
      }
      aliveSockets.delete(client);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, WS_HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => {
    clearInterval(heartbeatTimer);
  });

  const clientSubscriptions = new WeakMap<
    WebSocket,
    { symbol: string; timeframe: string; period: string; accountScope: string }
  >();

  const leaveCollabRoom = (socket: WebSocket, sessionId: string) => {
    const room = collabRoomsBySession.get(sessionId);
    if (room) {
      room.delete(socket);
      if (room.size === 0) collabRoomsBySession.delete(sessionId);
    }
    const joined = joinedRoomsBySocket.get(socket);
    joined?.delete(sessionId);
    const principal = runtime.wsClientAuth.get(socket);
    if (principal) {
      updateWsCollabPresence(runtime, sessionId, principal.email, false);
    }
  };

  wss.on('connection', async (socket, req) => {
    aliveSockets.add(socket);
    socket.on('pong', () => {
      aliveSockets.add(socket);
    });

    let ticketParam: string | null = null;
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      ticketParam = parsed.searchParams.get('ticket')?.trim() || null;
    } catch {
      ticketParam = null;
    }

    const token = extractWsToken(req);
    let authenticated = false;

    if (ticketParam) {
      const principal = runtime.consumeWsTicket(ticketParam);
      if (!principal) {
        socket.close(4001, 'UNAUTHORIZED');
        return;
      }
      runtime.wsClientAuth.set(socket, principal);
      authenticated = true;
    } else if (token) {
      const principal = await resolvePrincipalFromToken(token, runtime.authAccessors);
      if (!principal) {
        socket.close(4001, 'UNAUTHORIZED');
        return;
      }
      runtime.wsClientAuth.set(socket, principal);
      authenticated = true;
    }

    runtime.wsClients.add(socket);

    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(buildWsSnapshotPayload(runtime, authenticated)));
    }

    socket.on('message', async (raw) => {
      aliveSockets.add(socket);
      try {
        const nowMs = Date.now();
        const prevWindow = (wsMessageTimestamps.get(socket) ?? []).filter((t) => nowMs - t < 60_000);
        if (prevWindow.length >= 180) {
          socket.close(4008, 'WS_RATE_LIMIT_EXCEEDED');
          return;
        }
        prevWindow.push(nowMs);
        wsMessageTimestamps.set(socket, prevWindow);

        const rawStr = raw.toString('utf8');
        if (rawStr.length > 64 * 1024) {
          socket.close(1009, 'WS_PAYLOAD_TOO_LARGE');
          return;
        }

        const msg = JSON.parse(rawStr) as {
          type?: string;
          token?: string;
          ticket?: string;
          seq?: number;
          symbol?: string;
          timeframe?: string;
          period?: string;
          accountScope?: string;
          sessionId?: string;
          instrument?: string;
          activeTab?: string;
          sharedSurface?: BroadcastableSurfaceId;
          frameSummary?: Record<string, unknown>;
          body?: string;
          action?: string;
        };

        const wafCheck = runtime.usf.waf.inspectRequest({
          method: 'WS',
          path: '/ws/market-stream',
          body: msg,
        });
        if (!wafCheck.clean) {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'COMMAND_REJECTED',
                status: 403,
                error: `WAF_BLOCKED_${wafCheck.threats[0]}`,
                reason: 'WebSocket payload blocked by ATLAS Unified Security Firewall.',
              })
            );
          }
          return;
        }

        if (typeof msg.seq === 'number') {
          if (!Number.isFinite(msg.seq) || msg.seq < 0) {
            return;
          }
          const prevSeq = lastClientSeq.get(socket) ?? -1;
          if (msg.seq <= prevSeq) {
            return; // Stale or replayed client sequence dropped
          }
          lastClientSeq.set(socket, msg.seq);
        }

        // Report 6 S16.3 + EADI-11 Scope G: Hard block any prohibited command sent over WebSocket
        const rawType = typeof msg?.type === 'string' ? msg.type.trim().toUpperCase() : '';
        const rawAction = typeof msg?.action === 'string' ? msg.action.trim().toUpperCase() : '';
        const candidateBlocked = isProhibitedInterventionAction(rawType) || isCollabForbiddenPrivilege(rawType)
          ? rawType
          : isProhibitedInterventionAction(rawAction) || isCollabForbiddenPrivilege(rawAction)
          ? rawAction
          : null;

        if (candidateBlocked) {
          const principal = runtime.wsClientAuth.get(socket);
          runtime.appendServerAudit({
            actor: principal ? `${principal.role} (${principal.email})` : 'UNAUTHENTICATED_WS',
            action: `WS_BLOCKED_S16_3_${candidateBlocked}`,
            details: `WebSocket S16.3 firewall blocked prohibited message '${candidateBlocked}'.`,
            plane: 'P2_CONTROL_PLANE',
          });
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'COMMAND_REJECTED',
                status: 403,
                error: 'PROHIBITED_S16_3_ACTION',
                blockedAction: candidateBlocked,
                reason: `WebSocket S16.3 firewall: '${candidateBlocked}' is strictly prohibited.`,
                serverTime: new Date().toISOString(),
              })
            );
          }
          return;
        }

        if (msg?.type === 'PING' && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'PONG', serverTime: new Date().toISOString() }));
          return;
        }

        if (
          (msg?.type === 'SUBSCRIBE_STREAM' || msg?.type === 'UPDATE_VIEWPORT') &&
          socket.readyState === WebSocket.OPEN
        ) {
          const prevSub = clientSubscriptions.get(socket);
          const nextSub = {
            symbol: typeof msg.symbol === 'string' && msg.symbol ? msg.symbol : prevSub?.symbol ?? 'BTC/USD',
            timeframe: typeof msg.timeframe === 'string' && msg.timeframe ? msg.timeframe : prevSub?.timeframe ?? '15M',
            period: typeof msg.period === 'string' && msg.period ? msg.period : prevSub?.period ?? 'ALL_TIME',
            accountScope:
              typeof msg.accountScope === 'string' && msg.accountScope
                ? msg.accountScope
                : prevSub?.accountScope ?? 'ALL_ACCOUNTS',
          };
          clientSubscriptions.set(socket, nextSub);
          socket.send(
            JSON.stringify({
              type: 'STREAM_SUBSCRIBED',
              subscription: nextSub,
              latestSequence: runtime.eventBusLog[0]?.sequenceNumber ?? runtime.eventBusLog[0]?.sequence ?? 0,
              serverTime: new Date().toISOString(),
            })
          );
          return;
        }

        if (msg?.type === 'UNSUBSCRIBE_STREAM') {
          clientSubscriptions.delete(socket);
          return;
        }

        if (msg?.type === 'AUTH' && typeof msg.ticket === 'string') {
          const principal = runtime.consumeWsTicket(msg.ticket.trim());
          if (!principal) {
            socket.close(4001, 'UNAUTHORIZED');
            return;
          }
          runtime.wsClientAuth.set(socket, principal);
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(buildWsSnapshotPayload(runtime, true)));
          }
          return;
        }

        if (msg?.type === 'AUTH' && typeof msg.token === 'string') {
          const principal = await resolvePrincipalFromToken(msg.token, runtime.authAccessors);
          if (!principal) {
            socket.close(4001, 'UNAUTHORIZED');
            return;
          }
          runtime.wsClientAuth.set(socket, principal);
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(buildWsSnapshotPayload(runtime, true)));
          }
          return;
        }

        // EADI-11 Live Multi-User Collaboration Room Messages (requires authenticated WS principal)
        if (rawType.startsWith('COLLAB_')) {
          const principal = runtime.wsClientAuth.get(socket);
          if (!principal) {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(
                JSON.stringify({
                  type: 'COLLAB_ERROR',
                  status: 401,
                  error: 'UNAUTHORIZED',
                  reason: 'WebSocket authentication required for shared collaboration rooms.',
                })
              );
            }
            return;
          }
          const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId.trim() : '';
          if (!sessionId) return;

          if (rawType === 'COLLAB_JOIN_ROOM') {
            const session = getCollabSession(runtime, sessionId);
            const isMember = Boolean(
              session &&
                session.status !== 'TERMINATED' &&
                session.status !== 'REVOKED' &&
                session.participants.some((p) => p.email.toLowerCase() === principal.email.toLowerCase())
            );
            if (!isMember || !session) {
              if (socket.readyState === WebSocket.OPEN) {
                socket.send(
                  JSON.stringify({
                    type: 'COLLAB_ERROR',
                    status: 403,
                    error: 'NOT_A_SESSION_PARTICIPANT',
                    reason: 'Must be an active session participant before joining live WS room.',
                  })
                );
              }
              return;
            }
            let room = collabRoomsBySession.get(sessionId);
            if (!room) {
              room = new Set<WebSocket>();
              collabRoomsBySession.set(sessionId, room);
            }
            room.add(socket);
            let joined = joinedRoomsBySocket.get(socket);
            if (!joined) {
              joined = new Set<string>();
              joinedRoomsBySocket.set(socket, joined);
            }
            joined.add(sessionId);
            const updatedSession = updateWsCollabPresence(runtime, sessionId, principal.email, true);
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(
                JSON.stringify({
                  type: 'COLLAB_ROOM_JOINED',
                  sessionId,
                  session: updatedSession ?? session,
                  serverTime: new Date().toISOString(),
                })
              );
            }
            return;
          }

          if (rawType === 'COLLAB_LEAVE_ROOM') {
            leaveCollabRoom(socket, sessionId);
            return;
          }

          const actor = {
            email: principal.email,
            displayName: principal.displayName || principal.email,
            operatorRole: principal.role,
          };

          if (rawType === 'COLLAB_SYNC_VIEWPORT') {
            const res = syncSessionViewport(runtime, sessionId, actor, {
              instrument: msg.instrument,
              timeframe: msg.timeframe,
              activeTab: msg.activeTab as never,
            });
            if (!res.ok && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'COLLAB_ERROR', status: res.httpStatus, error: res.error, reason: res.reason }));
            }
            return;
          }

          if (rawType === 'COLLAB_BROADCAST_FRAME') {
            const res = manageScreenBroadcast(runtime, sessionId, actor, {
              action: 'PUSH_FRAME',
              sharedSurface: msg.sharedSurface,
              frameSummary: redactCollaborationExposure(msg.frameSummary ?? {}),
            });
            if (!res.ok && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'COLLAB_ERROR', status: res.httpStatus, error: res.error, reason: res.reason }));
            }
            return;
          }

          if (rawType === 'COLLAB_CHAT' && typeof msg.body === 'string') {
            const res = sendCollabChatMessage(runtime, sessionId, actor, msg.body);
            if (!res.ok && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'COLLAB_ERROR', status: res.httpStatus, error: res.error, reason: res.reason }));
            }
            return;
          }
        }
      } catch {
        // Ignore malformed client WS messages
      }
    });

    const cleanupSocket = () => {
      const joined = joinedRoomsBySocket.get(socket);
      if (joined) {
        for (const sessionId of Array.from(joined)) {
          leaveCollabRoom(socket, sessionId);
        }
      }
      clientSubscriptions.delete(socket);
      runtime.wsClients.delete(socket);
      runtime.wsClientAuth.delete(socket);
    };

    socket.on('error', cleanupSocket);
    socket.on('close', cleanupSocket);
  });

  return wss;
}
