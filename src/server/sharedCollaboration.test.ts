import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { COLLAB_FORBIDDEN_PRIVILEGES } from '../domain/sharedCollaboration.ts';
import { createAtlasApp } from './app.ts';
import { attachMarketWebSocketServer } from './websocket/marketStreamServer.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-collab-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function registerUser(
  baseUrl: string,
  params: { email: string; displayName: string; role?: string }
): Promise<{ token: string; email: string }> {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email,
      displayName: params.displayName,
      password: 'Collab!StrongPassword99',
      ...(params.role ? { role: params.role } : {}),
    }),
  });
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string };
  return { token: json.token, email: params.email };
}

async function openAuthedWs(baseUrl: string, wsUrl: string, token: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
}> {
  const ticketRes = await fetch(`${baseUrl}/api/ws/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(ticketRes.status).toBe(200);
  const { ticket } = (await ticketRes.json()) as { ticket: string };

  const ws = new WebSocket(`${wsUrl}?ticket=${encodeURIComponent(ticket)}`);
  const messages: Array<Record<string, unknown>> = [];
  ws.on('message', (data) => {
    try {
      messages.push(JSON.parse(data.toString('utf8')) as Record<string, unknown>);
    } catch {
      // ignore non-json
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });
  return { ws, messages };
}

async function waitForWsEvent(
  messages: Array<Record<string, unknown>>,
  predicate: (m: Record<string, unknown>) => boolean,
  timeoutMs = 3000
): Promise<Record<string, unknown>> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for WS event after ${timeoutMs}ms. Seen: ${JSON.stringify(messages.map((m) => m.type))}`);
}

describe('EADI-11 Multi-User Shared Collaboration, Live WS Sync, Broadcast Redaction, Annotations & Zero-Privilege Isolation', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies Scopes A-H end-to-end across isolated multi-user REST + WebSocket rooms', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    const wss = attachMarketWebSocketServer(server, runtime);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const wsUrl = `ws://127.0.0.1:${address.port}/ws/market-stream`;

    const owner = await registerUser(baseUrl, {
      email: 'owner@atlas.local',
      displayName: 'Desk Owner',
    });
    const presenter = await registerUser(baseUrl, {
      email: 'presenter@atlas.local',
      displayName: 'Senior Presenter',
      role: 'TRADER',
    });
    const analyst = await registerUser(baseUrl, {
      email: 'analyst@atlas.local',
      displayName: 'Quant Analyst',
      role: 'QUANT_ANALYST',
    });
    const viewerUser = await registerUser(baseUrl, {
      email: 'viewer@atlas.local',
      displayName: 'Observer',
      role: 'QUANT_ANALYST',
    });
    const auditorUser = await registerUser(baseUrl, {
      email: 'auditor@atlas.local',
      displayName: 'Compliance Auditor',
      role: 'QUANT_ANALYST',
    });

    const ownerWsConn = await openAuthedWs(baseUrl, wsUrl, owner.token);
    const presenterWsConn = await openAuthedWs(baseUrl, wsUrl, presenter.token);
    const viewerWsConn = await openAuthedWs(baseUrl, wsUrl, viewerUser.token);

    try {
      // Unauthenticated request rejected cleanly
      const unauthDash = await fetch(`${baseUrl}/api/collab/dashboards`);
      expect(unauthDash.status).toBe(401);

      // ── Scope A: Shared Dashboards Persistence & Reload Sync ──
      const saveDashRes = await fetch(`${baseUrl}/api/collab/dashboards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          name: 'London NY Liquidity Sweep Layout',
          instrument: 'XAU/USD',
          timeframe: '15M',
          activeTab: 'ARATE_ENGINE',
          chartConfig: { showOrderBlocks: true, showLiquiditySweeps: true, density: 'DETAILED' },
          filters: { assetClass: 'Commodities', regimeFilter: 'TRENDING_UP', evidenceFilter: 'ALL' },
        }),
      });
      expect(saveDashRes.status).toBe(201);
      const listDashRes = await fetch(`${baseUrl}/api/collab/dashboards`, {
        headers: { Authorization: `Bearer ${analyst.token}` },
      });
      expect(listDashRes.status).toBe(200);
      const listDashJson = (await listDashRes.json()) as {
        dashboards: Array<{ name: string; instrument: string }>;
      };
      expect(
        listDashJson.dashboards.some(
          (d) => d.name === 'London NY Liquidity Sweep Layout' && d.instrument === 'XAU/USD'
        )
      ).toBe(true);

      // ── Scope B & F: Create Session, Join by Invite, Assign Roles ──
      const createRes = await fetch(`${baseUrl}/api/collab/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          title: 'Afternoon Risk Review Room',
          instrument: 'BTC/USD',
          timeframe: '15M',
          activeTab: 'COMMAND_CENTRE',
        }),
      });
      expect(createRes.status).toBe(201);
      const createdJson = (await createRes.json()) as {
        session: { sessionId: string; inviteCode: string; presenterLease: { holderEmail: string } | null };
      };
      const sessionId = createdJson.session.sessionId;
      const inviteCode = createdJson.session.inviteCode;
      expect(createdJson.session.presenterLease?.holderEmail).toBe('owner@atlas.local');

      // Other users join via invite code
      for (const u of [presenter, analyst, viewerUser, auditorUser]) {
        const jRes = await fetch(`${baseUrl}/api/collab/join-by-invite`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u.token}` },
          body: JSON.stringify({ inviteCode }),
        });
        expect(jRes.status).toBe(200);
      }

      // Non-owner cannot assign roles (Scope F)
      const nonOwnerRoleRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
        body: JSON.stringify({ targetEmail: 'analyst@atlas.local', collabRole: 'PRESENTER' }),
      });
      expect(nonOwnerRoleRes.status).toBe(403);

      // Owner demotes viewerUser -> VIEWER and auditorUser -> AUDITOR
      const setViewerRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ targetEmail: 'viewer@atlas.local', collabRole: 'VIEWER' }),
      });
      expect(setViewerRes.status).toBe(200);

      const setAuditorRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ targetEmail: 'auditor@atlas.local', collabRole: 'AUDITOR' }),
      });
      expect(setAuditorRes.status).toBe(200);

      // ── Scope B: Presenter Lease Conflict (409) & Handover ──
      const conflictLeaseRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lease`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
        body: JSON.stringify({ action: 'ACQUIRE', ttlSec: 120 }),
      });
      expect(conflictLeaseRes.status).toBe(409);

      // Owner hands over presenter lease to presenter
      const handoverRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lease`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'HANDOVER', targetEmail: 'presenter@atlas.local', ttlSec: 180 }),
      });
      expect(handoverRes.status).toBe(200);
      const handoverJson = (await handoverRes.json()) as {
        session: { presenterLease: { holderEmail: string } };
      };
      expect(handoverJson.session.presenterLease.holderEmail).toBe('presenter@atlas.local');

      // Handover to read-only VIEWER must be blocked (403)
      const handoverViewerRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lease`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
        body: JSON.stringify({ action: 'HANDOVER', targetEmail: 'viewer@atlas.local' }),
      });
      expect(handoverViewerRes.status).toBe(403);

      // ── Scope E: Live Multi-User WebSocket Sync & Chat ──
      ownerWsConn.ws.send(JSON.stringify({ type: 'COLLAB_JOIN_ROOM', sessionId }));
      presenterWsConn.ws.send(JSON.stringify({ type: 'COLLAB_JOIN_ROOM', sessionId }));
      viewerWsConn.ws.send(JSON.stringify({ type: 'COLLAB_JOIN_ROOM', sessionId }));

      await waitForWsEvent(ownerWsConn.messages, (m) => m.type === 'COLLAB_ROOM_JOINED');
      await waitForWsEvent(presenterWsConn.messages, (m) => m.type === 'COLLAB_ROOM_JOINED');
      await waitForWsEvent(viewerWsConn.messages, (m) => m.type === 'COLLAB_ROOM_JOINED');

      // Presenter broadcasts shared viewport change over WS -> Owner & Viewer receive COLLAB_VIEWPORT_SYNC
      presenterWsConn.ws.send(
        JSON.stringify({
          type: 'COLLAB_SYNC_VIEWPORT',
          sessionId,
          instrument: 'EUR/USD',
          timeframe: '1H',
          activeTab: 'ARATE_ENGINE',
        })
      );
      const vpSync = await waitForWsEvent(
        viewerWsConn.messages,
        (m) =>
          m.type === 'COLLAB_VIEWPORT_SYNC' &&
          (m.payload as { sharedViewport?: { instrument?: string } })?.sharedViewport
            ?.instrument === 'EUR/USD'
      );
      expect(
        (vpSync.payload as { sharedViewport: { timeframe: string } }).sharedViewport.timeframe
      ).toBe('1H');

      // Viewer toggles private followPresenter=false without mutating shared viewport
      const privRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/viewport`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerUser.token}` },
        body: JSON.stringify({ followPresenter: false, privateTab: 'PORTFOLIO' }),
      });
      expect(privRes.status).toBe(200);

      // Viewer trying to broadcast shared viewport gets 403 COLLAB_RBAC_FORBIDDEN
      const viewerBroadcastAttempt = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/viewport`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerUser.token}` },
        body: JSON.stringify({ instrument: 'SOL/USD' }),
      });
      expect(viewerBroadcastAttempt.status).toBe(403);

      // Live chat works for analyst/presenter/owner, blocked for VIEWER
      presenterWsConn.ws.send(
        JSON.stringify({ type: 'COLLAB_CHAT', sessionId, body: 'Reviewing EUR/USD Bearer leaked-token-999' })
      );
      const chatEvt = await waitForWsEvent(
        ownerWsConn.messages,
        (m) => m.type === 'COLLAB_CHAT_MESSAGE'
      );
      expect(
        (chatEvt.payload as { message: { body: string } }).message.body
      ).toContain('Bearer [REDACTED_TOKEN]');

      const viewerChatRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerUser.token}` },
        body: JSON.stringify({ body: 'Viewer cannot chat' }),
      });
      expect(viewerChatRes.status).toBe(403);

      // ── Scope C: Screen Broadcasting Consent, Exposure Redaction & Termination ──
      const noConsentRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
        body: JSON.stringify({ action: 'START', sharedSurface: 'ARATE_ENGINE' }),
      });
      expect(noConsentRes.status).toBe(400);
      const noConsentJson = (await noConsentRes.json()) as { error: string };
      expect(noConsentJson.error).toBe('CAPTURE_CONSENT_REQUIRED');

      const startCastRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
        body: JSON.stringify({
          action: 'START',
          captureConsentGranted: true,
          sharedSurface: 'ARATE_ENGINE',
          frameSummary: {
            instrument: 'EUR/USD',
            apiKey: 'LIVE-SECRET-KEY',
            note: 'Safe analysis summary',
          },
        }),
      });
      expect(startCastRes.status).toBe(200);
      const castJson = (await startCastRes.json()) as {
        session: {
          broadcast: {
            active: boolean;
            exposureRedacted: boolean;
            latestSummaryPayload: Record<string, unknown>;
          };
        };
      };
      expect(castJson.session.broadcast.active).toBe(true);
      expect(castJson.session.broadcast.exposureRedacted).toBe(true);
      expect(castJson.session.broadcast.latestSummaryPayload.apiKey).toBe(
        '[REDACTED_BY_COLLAB_EXPOSURE_GUARD]'
      );

      // Viewer subscribes -> receives frame; unsubscribed peer does not
      const subRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${viewerUser.token}` },
        body: JSON.stringify({ action: 'SUBSCRIBE' }),
      });
      expect(subRes.status).toBe(200);

      presenterWsConn.ws.send(
        JSON.stringify({
          type: 'COLLAB_BROADCAST_FRAME',
          sessionId,
          sharedSurface: 'ARATE_ENGINE',
          frameSummary: { regime: 'TRENDING_UP', token: 'secret-token-should-redact' },
        })
      );
      const frameEvt = await waitForWsEvent(
        viewerWsConn.messages,
        (m) =>
          m.type === 'COLLAB_BROADCAST_FRAME' &&
          Number((m.payload as { frameSeq?: number })?.frameSeq) >= 2
      );
      expect(
        ((frameEvt.payload as { payload: Record<string, unknown> }).payload).token
      ).toBe('[REDACTED_BY_COLLAB_EXPOSURE_GUARD]');

      // Terminate broadcast resets consent and clears subscribers
      const termCastRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'TERMINATE' }),
      });
      expect(termCastRes.status).toBe(200);
      const termCastJson = (await termCastRes.json()) as {
        session: { broadcast: { active: boolean; subscriberEmails: string[] } };
      };
      expect(termCastJson.session.broadcast.active).toBe(false);
      expect(termCastJson.session.broadcast.subscriberEmails).toHaveLength(0);

      // ── Scope D: Collaborative Annotations, Replies & 409 Optimistic Concurrency ──
      const createAnnRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analyst.token}` },
        body: JSON.stringify({
          subjectKind: 'INSTRUMENT',
          subjectId: 'EUR/USD',
          title: 'Liquidity Sweep Anomaly',
          body: 'London open swept buy-side stops above 1.0950 cleanly.',
        }),
      });
      expect(createAnnRes.status).toBe(201);
      const annJson = (await createAnnRes.json()) as {
        annotation: { annotationId: string; version: number };
      };
      const annId = annJson.annotation.annotationId;
      expect(annJson.annotation.version).toBe(1);

      // Reply
      const replyRes = await fetch(
        `${baseUrl}/api/collab/sessions/${sessionId}/annotations/${annId}/replies`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
          body: JSON.stringify({ body: 'Confirmed on ARATE CVD divergence panel.' }),
        }
      );
      expect(replyRes.status).toBe(201);

      // Valid edit bumps v1 -> v2
      const editV2Res = await fetch(
        `${baseUrl}/api/collab/sessions/${sessionId}/annotations/${annId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analyst.token}` },
          body: JSON.stringify({ expectedVersion: 1, body: 'Updated with 15M order block bounds.' }),
        }
      );
      expect(editV2Res.status).toBe(200);

      // Stale optimistic concurrency edit with expectedVersion=1 -> 409 ANNOTATION_VERSION_CONFLICT
      const staleEditRes = await fetch(
        `${baseUrl}/api/collab/sessions/${sessionId}/annotations/${annId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenter.token}` },
          body: JSON.stringify({ expectedVersion: 1, body: 'Conflicting stale edit' }),
        }
      );
      expect(staleEditRes.status).toBe(409);
      const staleJson = (await staleEditRes.json()) as { error: string };
      expect(staleJson.error).toBe('ANNOTATION_VERSION_CONFLICT');

      // Analyst cannot resolve annotation; OWNER can
      const analystResolveRes = await fetch(
        `${baseUrl}/api/collab/sessions/${sessionId}/annotations/${annId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analyst.token}` },
          body: JSON.stringify({ expectedVersion: 2, resolved: true }),
        }
      );
      expect(analystResolveRes.status).toBe(403);

      const ownerResolveRes = await fetch(
        `${baseUrl}/api/collab/sessions/${sessionId}/annotations/${annId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
          body: JSON.stringify({ expectedVersion: 2, resolved: true }),
        }
      );
      expect(ownerResolveRes.status).toBe(200);

      // AUDITOR / VIEWER cannot create annotations (Scope F)
      const auditorAnnRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auditorUser.token}` },
        body: JSON.stringify({ subjectKind: 'GENERAL', subjectId: 'AUDIT', title: 'X', body: 'Y' }),
      });
      expect(auditorAnnRes.status).toBe(403);

      // ── Scope G: Zero-Privilege Isolation even for OWNER ──
      const boundaryRes = await fetch(`${baseUrl}/api/collab/boundary`, {
        headers: { Authorization: `Bearer ${owner.token}` },
      });
      expect(boundaryRes.status).toBe(200);
      const boundaryJson = (await boundaryRes.json()) as {
        liveTradingEnabled: boolean;
        operatingMode: string;
        riskGuardianIsolated: boolean;
      };
      expect(boundaryJson.liveTradingEnabled).toBe(false);
      expect(boundaryJson.operatingMode).toBe('L0_SHADOW_PAPER');
      expect(boundaryJson.riskGuardianIsolated).toBe(true);

      for (const priv of COLLAB_FORBIDDEN_PRIVILEGES) {
        const resGuard = await fetch(`${baseUrl}/api/collab/privileged-guard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
          body: JSON.stringify({ action: priv, sessionId }),
        });
        expect(resGuard.status).toBe(403);
        const guardJson = (await resGuard.json()) as {
          error: string;
          data: { blocked: boolean; action: string };
        };
        expect(guardJson.error).toBe('COLLAB_PRIVILEGE_ISOLATED');
        expect(guardJson.data.blocked).toBe(true);
      }

      const firewallEmbedRes = await fetch(`${baseUrl}/api/collab/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          title: 'Sneaky Attempt',
          privilegedAction: 'SUBMIT_LIVE_ORDER',
        }),
      });
      expect(firewallEmbedRes.status).toBe(403);

      // ── Scope B: Pause -> Block Shared Broadcast -> Resume -> Remove Participant -> Terminate ──
      const pauseRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'PAUSE', reason: 'Hold for risk sync' }),
      });
      expect(pauseRes.status).toBe(200);

      const pausedBroadcastRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/viewport`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ instrument: 'GBP/USD' }),
      });
      expect(pausedBroadcastRes.status).toBe(409);

      const resumeRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'RESUME' }),
      });
      expect(resumeRes.status).toBe(200);

      const removeViewerRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'REMOVE_PARTICIPANT', targetEmail: 'viewer@atlas.local' }),
      });
      expect(removeViewerRes.status).toBe(200);

      // Removed user attempting WS join is rejected with NOT_A_SESSION_PARTICIPANT
      viewerWsConn.ws.send(JSON.stringify({ type: 'COLLAB_JOIN_ROOM', sessionId }));
      const kickedErr = await waitForWsEvent(
        viewerWsConn.messages,
        (m) => m.type === 'COLLAB_ERROR' && m.error === 'NOT_A_SESSION_PARTICIPANT'
      );
      expect(kickedErr.status).toBe(403);

      // Terminate session permanently
      const termSessionRes = await fetch(`${baseUrl}/api/collab/sessions/${sessionId}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ action: 'TERMINATE', reason: 'Session complete' }),
      });
      expect(termSessionRes.status).toBe(200);
      await waitForWsEvent(
        presenterWsConn.messages,
        (m) =>
          m.type === 'COLLAB_SESSION_TERMINATED' &&
          (m.payload as { status?: string })?.status === 'TERMINATED'
      );

      // Joining terminated session fails with 403
      const joinTermRes = await fetch(`${baseUrl}/api/collab/join-by-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${analyst.token}` },
        body: JSON.stringify({ inviteCode }),
      });
      expect(joinTermRes.status).toBe(403);
    } finally {
      ownerWsConn.ws.close();
      presenterWsConn.ws.close();
      viewerWsConn.ws.close();
      wss.close();
      server.close();
    }
  });

  it('persists shared dashboards, sessions, annotations, and chat durably across server restarts', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const { app: app1, runtime: runtime1 } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server1 = http.createServer(app1);
    const wss1 = attachMarketWebSocketServer(server1, runtime1);
    await new Promise<void>((resolve) => server1.listen(0, '127.0.0.1', () => resolve()));
    const addr1 = server1.address() as { port: number };
    const base1 = `http://127.0.0.1:${addr1.port}`;

    let savedDashId = '';
    let savedSessionId = '';
    try {
      const owner = await registerUser(base1, {
        email: 'owner@atlas.local',
        displayName: 'Desk Owner',
      });

      const dashRes = await fetch(`${base1}/api/collab/dashboards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          name: 'Restart-Safe Macro Desk',
          instrument: 'BTC/USD',
          timeframe: '1H',
          activeTab: 'ARATE_ENGINE',
        }),
      });
      expect(dashRes.status).toBe(201);
      savedDashId = ((await dashRes.json()) as { dashboard: { dashboardId: string } }).dashboard.dashboardId;

      const sessRes = await fetch(`${base1}/api/collab/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          title: 'Overnight Handover Room',
          instrument: 'BTC/USD',
          timeframe: '1H',
        }),
      });
      expect(sessRes.status).toBe(201);
      savedSessionId = ((await sessRes.json()) as { session: { sessionId: string } }).session.sessionId;

      const annRes = await fetch(`${base1}/api/collab/sessions/${savedSessionId}/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({
          subjectKind: 'CHART',
          subjectId: 'BTC/USD',
          title: 'Overnight Key Level',
          body: 'Watch HTF FVG midpoint before London open.',
        }),
      });
      expect(annRes.status).toBe(201);

      const chatRes = await fetch(`${base1}/api/collab/sessions/${savedSessionId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
        body: JSON.stringify({ body: 'Persisted briefing message across boot.' }),
      });
      expect(chatRes.status).toBe(201);
    } finally {
      wss1.close();
      server1.close();
    }

    // Boot fresh Express + runtime instance against same stateFilePath
    const { app: app2, runtime: runtime2 } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server2 = http.createServer(app2);
    const wss2 = attachMarketWebSocketServer(server2, runtime2);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', () => resolve()));
    const addr2 = server2.address() as { port: number };
    const base2 = `http://127.0.0.1:${addr2.port}`;

    try {
      const loginRes = await fetch(`${base2}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Collab!StrongPassword99',
        }),
      });
      expect(loginRes.status).toBe(200);
      const { token } = (await loginRes.json()) as { token: string };

      const listDashRes = await fetch(`${base2}/api/collab/dashboards`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(listDashRes.status).toBe(200);
      const dashes = ((await listDashRes.json()) as { dashboards: Array<{ dashboardId: string; name: string }> }).dashboards;
      expect(dashes.some((d) => d.dashboardId === savedDashId && d.name === 'Restart-Safe Macro Desk')).toBe(true);

      const getSessRes = await fetch(`${base2}/api/collab/sessions/${savedSessionId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(getSessRes.status).toBe(200);
      const restored = ((await getSessRes.json()) as {
        session: {
          sessionId: string;
          title: string;
          annotations: Array<{ title: string }>;
          chatMessages: Array<{ body: string }>;
        };
      }).session;
      expect(restored.title).toBe('Overnight Handover Room');
      expect(restored.annotations.some((a) => a.title === 'Overnight Key Level')).toBe(true);
      expect(restored.chatMessages.some((m) => m.body === 'Persisted briefing message across boot.')).toBe(true);
    } finally {
      wss2.close();
      server2.close();
    }
  });
});
