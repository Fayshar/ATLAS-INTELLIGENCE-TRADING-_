import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import type { L1CopilotProposal } from '../domain/cloudAutonomyEngine.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import type { Candle } from '../types/atlas.ts';
import { createAtlasApp } from './app.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-l1-copilot-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildTrendingUpCandles(startPrice: number, count: number): Candle[] {
  const candles: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const open = Number(price.toFixed(2));
    // Alternate rallies (+0.28%) with healthy pullbacks (-0.14%) so RSI stays ~60-66 (non-exhausted)
    const isFinalAccelerate = i >= count - 3;
    const pct = isFinalAccelerate
      ? 0.0024 + (i - (count - 3)) * 0.0008
      : i % 3 === 1
      ? -0.0014
      : 0.0028;
    const close = Number((open * (1 + pct)).toFixed(2));
    const high = Number((Math.max(open, close) + startPrice * 0.0052).toFixed(2));
    const low = Number((Math.min(open, close) - startPrice * 0.0046).toFixed(2));
    candles.push({
      time: `Bar-${i}`,
      open,
      high,
      low,
      close,
      volume: 1400 + i * 25,
    });
    price = close;
  }
  return candles;
}

describe('ATLAS Phase L1 Assisted Co-Pilot Operations & L1 -> L2 Progression E2E', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces L0 observe-only, L1 Copilot staging/sign-off through ECDSA + AUFLCGE, persistence, and L1 -> L2 graduation with L3 locked', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });

    // Seed clean trending 15M candles on BTC/USD (24/7 venue) so ARATE + TrendFollowing produce a verifiable candidate
    const trendCandles = buildTrendingUpCandles(64000, 140);
    const lastClose = trendCandles[trendCandles.length - 1].close;
    const btcAsset = runtime.marketInfraState.assets.find((a) => a.symbol === 'BTC/USD');
    expect(btcAsset).toBeDefined();
    if (btcAsset) {
      btcAsset.price = lastClose;
      btcAsset.spreadBps = 0.6;
      btcAsset.lastExternalSyncIso = new Date().toISOString();
    }
    runtime.marketInfraState.candlesCache.set('BTC/USD::15M', trendCandles);
    runtime.marketInfraState.candlesCache.set('BTC/USD::1H', trendCandles);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Register OWNER (with MFA) and VIEWER (RBAC negative test)
      const ownerReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'ATLAS Primary Owner',
        }),
      });
      expect(ownerReg.status).toBe(201);
      const ownerRegJson = (await ownerReg.json()) as { token: string };

      const viewerReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'viewer@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Read Only Viewer',
          role: 'VIEWER',
        }),
      });
      expect(viewerReg.status).toBe(201);
      const viewerRegJson = (await viewerReg.json()) as { token: string };

      const ownerRawHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerRegJson.token}`,
      };
      const viewerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${viewerRegJson.token}`,
      };

      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: ownerRawHeaders,
      });
      expect(mfaSetupRes.status).toBe(200);
      const { secret: ownerSecret } = (await mfaSetupRes.json()) as { secret: string };

      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: ownerRawHeaders,
        body: JSON.stringify({ code: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const mfaVerifiedJson = (await mfaVerifyRes.json()) as { token: string };
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mfaVerifiedJson.token}`,
      };

      // 2. Progress L0 -> L1 cleanly first so validationReports & drills are calibrated
      const l1ProgRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l1`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ totpCode: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(l1ProgRes.status).toBe(200);
      const l1ProgJson = (await l1ProgRes.json()) as {
        data: { overview: { activeTradingMode: string; autonomyLevel: string } };
      };
      expect(l1ProgJson.data.overview.autonomyLevel).toBe('L1_ASSISTED_COPILOT');
      expect(l1ProgJson.data.overview.activeTradingMode).toBe('ASSISTED');

      // 3. Verify L0_SHADOW_PAPER behavior if temporarily evaluated at L0: observes shadow decision without submitting fills
      const savedL1Mas = runtime.getMasGovernanceState();
      runtime.setMasGovernanceState({ ...savedL1Mas, autonomyLevel: 'L0_SHADOW_PAPER' });
      const l0Cycle = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD' });
      expect(l0Cycle.orderSubmittedId).toBeNull();
      expect(l0Cycle.stagedProposalId ?? null).toBeNull();
      expect(runtime.paperTradingState.fills.length).toBe(0);

      // Restore L1_ASSISTED_COPILOT and switch L1 Co-Pilot to manual staging mode to test operator review/override
      runtime.setMasGovernanceState(savedL1Mas);
      const manualL1PolicyRes = await fetch(`${baseUrl}/api/cloud/autonomy/policy`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ autoExecuteL1Copilot: false }),
      });
      expect(manualL1PolicyRes.status).toBe(200);

      // 4. L1 Assisted Co-Pilot cycle stages a PENDING_OPERATOR_SIGNOFF proposal when manual mode is selected
      const l1Cycle = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD' });
      expect(l1Cycle.orderSubmittedId).toBeNull();
      expect(l1Cycle.stagedProposalId, l1Cycle.summary).toBeTruthy();
      expect(runtime.paperTradingState.fills.length).toBe(0);

      // Verify scan endpoint + RBAC check on VIEWER
      const viewerScan = await fetch(`${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/scan`, {
        method: 'POST',
        headers: viewerHeaders,
        body: JSON.stringify({ targetSymbol: 'BTC/USD' }),
      });
      expect(viewerScan.status).toBe(403);

      const scanRes = await fetch(`${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/scan`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ targetSymbol: 'BTC/USD' }),
      });
      expect(scanRes.status).toBe(200);
      const scanV1 = (await scanRes.json()) as {
        data: {
          stagedProposal: L1CopilotProposal | null;
          summary: {
            proposals: L1CopilotProposal[];
            pendingCount: number;
          };
          l1Checklist: {
            allL1PrerequisitesPassed: boolean;
            items: Array<{ id: string; passed: boolean }>;
          };
        };
      };
      expect(scanV1.data.stagedProposal).not.toBeNull();
      const firstProposal = scanV1.data.stagedProposal!;
      expect(firstProposal.status).toBe('PENDING_OPERATOR_SIGNOFF');
      expect(firstProposal.stopDistanceAtrMultiple).toBeGreaterThanOrEqual(1.2);
      expect(firstProposal.frictionCostRatio).toBeLessThanOrEqual(0.1);
      expect(scanV1.data.l1Checklist.allL1PrerequisitesPassed).toBe(false);

      // 5. Attempting L1 -> L2 BEFORE an approved Co-Pilot sign-off is blocked (422 L1_PREREQUISITES_INCOMPLETE)
      const prematureL2 = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l2`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ totpCode: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(prematureL2.status).toBe(422);
      const prematureJson = (await prematureL2.json()) as { error: { code: string } | string };
      expect(JSON.stringify(prematureJson)).toContain('L1_PREREQUISITES_INCOMPLETE');

      // 6. Test REJECT workflow on first proposal, then stage another and APPROVE -> ECDSA -> Fill
      const rejectRes = await fetch(
        `${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/${encodeURIComponent(
          firstProposal.proposalId
        )}/decide`,
        {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ action: 'REJECT', note: 'Rejecting first candidate to verify adjudication audit' }),
        }
      );
      expect(rejectRes.status).toBe(200);
      const rejectV1 = (await rejectRes.json()) as {
        data: {
          action: string;
          proposal: L1CopilotProposal;
          orderId: string | null;
          summary: { rejectedCount: number };
        };
      };
      expect(rejectV1.data.action).toBe('REJECT');
      expect(rejectV1.data.proposal.status).toBe('REJECTED_BY_OPERATOR');
      expect(rejectV1.data.orderId).toBeNull();
      expect(rejectV1.data.summary.rejectedCount).toBe(1);
      expect(runtime.paperTradingState.fills.length).toBe(0);

      // Re-scan to stage fresh proposal and approve it
      const scan2Res = await fetch(`${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/scan`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ targetSymbol: 'BTC/USD' }),
      });
      expect(scan2Res.status).toBe(200);
      const scan2V1 = (await scan2Res.json()) as {
        data: { stagedProposal: L1CopilotProposal };
      };
      const secondProposal = scan2V1.data.stagedProposal;
      expect(secondProposal.status).toBe('PENDING_OPERATOR_SIGNOFF');

      const viewerDecide = await fetch(
        `${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/${encodeURIComponent(
          secondProposal.proposalId
        )}/decide`,
        {
          method: 'POST',
          headers: viewerHeaders,
          body: JSON.stringify({ action: 'APPROVE' }),
        }
      );
      expect(viewerDecide.status).toBe(403);

      // Verify operator override that breaches ATR >= 1.2x is rejected with 422 before executing
      const tightStopOverride = Number((lastClose - secondProposal.atr14 * 0.4).toFixed(2));
      const tightRes = await fetch(
        `${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/${encodeURIComponent(
          secondProposal.proposalId
        )}/decide`,
        {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            action: 'APPROVE',
            stopPrice: tightStopOverride,
            note: 'Attempt tight stop < 1.2x ATR',
          }),
        }
      );
      expect(tightRes.status).toBe(422);
      const tightErr = (await tightRes.json()) as { error?: { code?: string } | string };
      expect(JSON.stringify(tightErr)).toContain('L1_GUARDRAIL_OVERRIDE_REJECTED');

      // Now approve with valid operator override (qty=0.12, valid stop >= 1.5x ATR)
      const validOverrideStop = Number(
        (lastClose - Math.max(secondProposal.atr14 * 1.5, Math.abs(lastClose - secondProposal.stopPrice))).toFixed(2)
      );
      const validOverrideTp = Number(
        (lastClose + Math.abs(lastClose - validOverrideStop) * 2.5).toFixed(2)
      );

      const approveRes = await fetch(
        `${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/${encodeURIComponent(
          secondProposal.proposalId
        )}/decide`,
        {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            action: 'APPROVE',
            entryType: 'MARKET',
            quantity: 0.12,
            stopPrice: validOverrideStop,
            takeProfitPrice: validOverrideTp,
            note: 'Approved L1 setup with operator size/SL override inside ATR 1.2x & c/R <= 0.10',
          }),
        }
      );
      expect(approveRes.status).toBe(200);
      const approveV1 = (await approveRes.json()) as {
        data: {
          action: string;
          orderId: string;
          authorizationId: string;
          executionStatus: string;
          proposal: L1CopilotProposal;
          l1Checklist: {
            allL1PrerequisitesPassed: boolean;
            approvedCopilotExecutionsCount: number;
            items: Array<{ id: string; passed: boolean; observed: string; required: string }>;
          };
        };
      };
      expect(approveV1.data.action).toBe('APPROVE');
      expect(approveV1.data.orderId).toMatch(/^ORD-L1-/);
      expect(approveV1.data.authorizationId).toBeTruthy();
      expect(approveV1.data.proposal.status).toBe('APPROVED_EXECUTED');
      expect(approveV1.data.proposal.quantity).toBe(0.12);
      expect(approveV1.data.proposal.stopDistanceAtrMultiple).toBeGreaterThanOrEqual(1.2);
      expect(approveV1.data.l1Checklist.approvedCopilotExecutionsCount).toBe(1);
      expect(approveV1.data.l1Checklist.items.slice(0, 6).filter((i) => !i.passed)).toEqual([]);
      expect(approveV1.data.l1Checklist.allL1PrerequisitesPassed).toBe(true);
      expect(runtime.paperTradingState.fills.length).toBeGreaterThanOrEqual(1);
      expect(runtime.getAuflcgeEntries().length).toBeGreaterThanOrEqual(1);

      // Re-deciding same proposal is blocked (409)
      const doubleApproveRes = await fetch(
        `${baseUrl}/api/v1/cloud/autonomy/copilot-proposals/${encodeURIComponent(
          secondProposal.proposalId
        )}/decide`,
        {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ action: 'APPROVE' }),
        }
      );
      expect(doubleApproveRes.status).toBe(409);

      // 7. L1 -> L2 requires MFA step-up (403 without fresh TOTP), succeeds with MFA TOTP, keeps liveTradingEnabled=false
      const noMfaL2 = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l2`, {
        method: 'POST',
        headers: ownerRawHeaders,
        body: JSON.stringify({}),
      });
      expect(noMfaL2.status).toBe(403);

      const l2Res = await fetch(`${baseUrl}/api/v1/cloud/autonomy/progress-l2`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ totpCode: generateTotpCode(ownerSecret, nodeHmacSha1) }),
      });
      expect(l2Res.status).toBe(200);
      const l2V1 = (await l2Res.json()) as {
        data: {
          success: boolean;
          alreadyProgressed: boolean;
          checklist: {
            currentAutonomyLevel: string;
            l2Progressed: boolean;
            liveTradingLocked: boolean;
            items: Array<{ id: string; passed: boolean }>;
          };
          overview: { autonomyLevel: string; activeTradingMode: string; liveTradingEnabled: boolean };
          adr: { fromLevel: string; toLevel: string; decision: string };
        };
      };
      expect(l2V1.data.success).toBe(true);
      expect(l2V1.data.alreadyProgressed).toBe(false);
      expect(l2V1.data.checklist.currentAutonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
      expect(l2V1.data.checklist.l2Progressed).toBe(true);
      expect(l2V1.data.checklist.liveTradingLocked).toBe(true);
      expect(l2V1.data.checklist.items.every((i) => i.passed)).toBe(true);
      expect(l2V1.data.overview.autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
      expect(l2V1.data.overview.activeTradingMode).toBe('AUTO');
      expect(l2V1.data.overview.liveTradingEnabled).toBe(false);
      expect(l2V1.data.adr.fromLevel).toBe('L1_ASSISTED_COPILOT');
      expect(l2V1.data.adr.toLevel).toBe('L2_GUARDED_PAPER_AUTO');

      // 8. Verify persistence across server reload & strict L3 lock
      runtime.persistServerState();
      const reloaded = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
      expect(reloaded.runtime.getMasGovernanceState().autonomyLevel).toBe('L2_GUARDED_PAPER_AUTO');
      expect(reloaded.runtime.getL1CopilotProposals().length).toBeGreaterThanOrEqual(2);

      const l3Res = await fetch(`${baseUrl}/api/mas/autonomy`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          targetLevel: 'L3_SUPERVISED_LIVE',
          totpCode: generateTotpCode(ownerSecret, nodeHmacSha1),
        }),
      });
      expect(l3Res.status).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
