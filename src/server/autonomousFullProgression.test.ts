import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateTotpCode } from '../domain/authSecurity.ts';
import { evaluateEarnedAutonomyPromotion, evaluateReleaseGatesAtoF } from '../domain/phase3Readiness.ts';
import { createInitialCloudAutonomyState } from '../domain/cloudAutonomyEngine.ts';
import { nodeHmacSha1 } from '../lib/serverAuth.ts';
import { createAtlasApp } from './app.ts';
import { stepAutonomousProgression } from './services/autonomousProgressionService.ts';
import {
  buildProductionReadinessReport,
  buildQuantEvidenceForPhase3,
  completeL0AndProgressToL1,
} from './services/productionService.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-247-progression-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('24/7 Non-Cash Paper Autonomy, Policy Controls & Live Hard-Lock Enforcement', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_CLOUD_STANDALONE;
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defaults cloudAutonomyState to 24/7 Paper autonomy, progresses L0->L1->L2, supports pausing, and halts on Kill Switch', async () => {
    const initial = createInitialCloudAutonomyState();
    expect(initial.autoProgressLevelsAndPhases).toBe(true);
    expect(initial.autoExecuteL1Copilot).toBe(true);
    expect(initial.autoVerifyOperationalRunbooks).toBe(true);
    expect(initial.keepRunningWhenClientOffline).toBe(true);

    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      const unauthRes = await fetch(`${baseUrl}/api/cloud/autonomy/auto-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runAllAvailableSteps: true }),
      });
      expect(unauthRes.status).toBe(401);

      const regOwner = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Owner',
        }),
      });
      expect(regOwner.status).toBe(201);
      const { token: ownerToken } = (await regOwner.json()) as { token: string };

      const mfaSetupRes = await fetch(`${baseUrl}/api/auth/mfa/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
      });
      const { secret } = (await mfaSetupRes.json()) as { secret: string };
      const totp = generateTotpCode(secret, nodeHmacSha1);
      const mfaVerifyRes = await fetch(`${baseUrl}/api/auth/mfa/verify-setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ code: totp }),
      });
      expect(mfaVerifyRes.status).toBe(200);
      const { token: authedToken } = (await mfaVerifyRes.json()) as { token: string };

      // Secondary non-owner user (TRADER) denied MAS_AUTONOMY_PROMOTE
      const regTrader = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'trader@atlas.local',
          password: 'Trader!StrongPassword99',
          displayName: 'ATLAS Trader',
        }),
      });
      expect(regTrader.status).toBe(201);
      const { token: traderToken } = (await regTrader.json()) as { token: string };

      const forbiddenRes = await fetch(`${baseUrl}/api/cloud/autonomy/auto-progress`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${traderToken}`,
        },
        body: JSON.stringify({ runAllAvailableSteps: true }),
      });
      expect(forbiddenRes.status).toBe(403);

      // Calling auto-progress endpoint advances Paper L0 -> L1 -> L2 while L3+ remains locked
      const autoRes = await fetch(`${baseUrl}/api/cloud/autonomy/auto-progress`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authedToken}`,
        },
        body: JSON.stringify({ runAllAvailableSteps: true }),
      });
      expect(autoRes.status).toBe(200);
      const autoJson = (await autoRes.json()) as {
        success: boolean;
        progression: {
          progressed: boolean;
          stepsExecuted: number;
          previousLevel: string;
          currentLevel: string;
          governanceLocked: boolean;
        };
        overview: {
          autonomyLevel: string;
          posture: { liveExecutionLocked: boolean };
        };
      };
      expect(autoJson.success).toBe(true);
      expect(autoJson.progression.progressed).toBe(true);
      expect(autoJson.progression.stepsExecuted).toBeGreaterThanOrEqual(2);
      expect(autoJson.progression.governanceLocked).toBe(false);
      expect(autoJson.progression.previousLevel).toBe('L0_SHADOW_PAPER');
      expect(['L1_ASSISTED_COPILOT', 'L2_GUARDED_PAPER_AUTO']).toContain(
        autoJson.progression.currentLevel
      );
      expect(autoJson.overview.posture.liveExecutionLocked).toBe(true);

      // Policy endpoint allows authorized operators to toggle non-cash automation flags cleanly
      const pauseAutoRes = await fetch(`${baseUrl}/api/cloud/autonomy/policy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authedToken}`,
        },
        body: JSON.stringify({
          autoProgressLevelsAndPhases: false,
          autoExecuteL1Copilot: false,
        }),
      });
      expect(pauseAutoRes.status).toBe(200);
      const pauseJson = (await pauseAutoRes.json()) as {
        success: boolean;
        overview: {
          cloudAutonomyState: {
            autoProgressLevelsAndPhases: boolean;
            autoExecuteL1Copilot: boolean;
          };
        };
      };
      expect(pauseJson.success).toBe(true);
      expect(pauseJson.overview.cloudAutonomyState.autoProgressLevelsAndPhases).toBe(false);
      expect(pauseJson.overview.cloudAutonomyState.autoExecuteL1Copilot).toBe(false);

      // Kill Switch trip halts cleanly
      const tripRes = await fetch(`${baseUrl}/api/risk/kill-switch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authedToken}`,
        },
        body: JSON.stringify({ action: 'TRIGGER', reason: '247_SAFETY_TEST' }),
      });
      expect(tripRes.status).toBe(200);
      const ksStep = await stepAutonomousProgression(runtime, { runAllAvailableSteps: true });
      expect(ksStep.progressed).toBe(false);
      expect(ksStep.haltedBySafety).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('prohibits synthetic approvers on direct non-policy promotions and always keeps L3+ live autonomy blocked for synthetic actors', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'true';

    const { runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });

    // 1. Direct call to completeL0AndProgressToL1 WITHOUT autonomousPaperPolicy MUST still reject synthetic actors (403)
    const synthL0Attempt = await completeL0AndProgressToL1(runtime, {
      requesterUid: 'sys:autonomous-planner',
      requesterEmail: 'planner@atlas.autonomous',
      approverUid: 'sys:risk-governance-supervisor',
      approverEmail: 'risk-supervisor@atlas.autonomous',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      allowSoloOwnerPaperProgression: false,
    });
    expect(synthL0Attempt.ok).toBe(false);
    if (!synthL0Attempt.ok) {
      expect(synthL0Attempt.statusCode).toBe(403);
      expect(synthL0Attempt.error).toBe('SYNTHETIC_ACTOR_PROHIBITED');
    }

    // 2. Domain evaluateEarnedAutonomyPromotion blocks synthetic approvers for L3+ live EVEN if autonomousPaperPolicy=true
    const gatesEval = evaluateReleaseGatesAtoF({
      domainPurityVerified: true,
      dualTimestampsActive: true,
      closedBarFilterActive: true,
      productionReport: buildProductionReadinessReport(runtime),
      quantEvidence: buildQuantEvidenceForPhase3(runtime),
      phase3State: runtime.getPhase3State(),
      outboxDeadLetterCount: 0,
      currentAutonomyLevel: 'L2_GUARDED_PAPER_AUTO',
      envLiveTradingEnabled: true,
    });
    const synthLivePromo = evaluateEarnedAutonomyPromotion({
      fromLevel: 'L2_GUARDED_PAPER_AUTO',
      toLevel: 'L3_SUPERVISED_LIVE',
      requesterId: 'sys:autonomous-planner',
      requesterEmail: 'planner@atlas.autonomous',
      approverId: 'sys:risk-governance-supervisor',
      approverEmail: 'risk-supervisor@atlas.autonomous',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      dualControlEnforced: true,
      autonomousPaperPolicy: true,
      envLiveTradingEnabled: true,
      gatesEvaluation: gatesEval,
      quantEvidence: buildQuantEvidenceForPhase3(runtime),
    });
    expect(synthLivePromo.approved).toBe(false);
    expect(synthLivePromo.blockers.some((b) => b.includes('Synthetic system actors'))).toBe(true);

    // 3. stepAutonomousProgression advances at most to L2_GUARDED_PAPER_AUTO and never enables liveTradingEnabled
    const forceStep = await stepAutonomousProgression(runtime, {
      runAllAvailableSteps: true,
      force: true,
    });
    expect(forceStep.currentLevel).not.toBe('L3_SUPERVISED_LIVE');
    expect(forceStep.currentLevel).not.toBe('L4_BOUNDED_AUTO_LIVE');
    expect(forceStep.currentLevel).not.toBe('L5_FULL_AUTONOMOUS');
    expect(runtime.getMasGovernanceState().liveTradingEnabled).toBe(false);
  });
});
