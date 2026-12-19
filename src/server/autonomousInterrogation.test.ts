import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-interrogation-api-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('ATLAS Autonomous Self-Interrogation Server Integration & Hard-Lock Boundaries', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_LIVE_TRADING_ENABLED;
    delete process.env.ATLAS_CLOUD_STANDALONE;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('auto-resolves broker drift & unknown orders inside authority, blocks live/self-promotion requests (403), and supports owner escalation acknowledgement & resolution', async () => {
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
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'ATLAS Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };

      const beforeAutonomyLevel = runtime.getMasGovernanceState().autonomyLevel;

      // Inject an internal operational issue (broker drift + uncertain symbol + stuck order FSM)
      runtime.brokerIntegrationState.adapters[0].uncertainSymbols = ['BTC/USD'];
      runtime.brokerIntegrationState.reconciliations.unshift({
        id: 'REC-DRIFT-TEST-1',
        adapterId: runtime.brokerIntegrationState.adapters[0].adapterId,
        symbol: 'BTC/USD',
        issueType: 'DRIFT_DETECTED',
        omsQty: 0.5,
        brokerQty: 0,
        deltaQty: 0.5,
        status: 'OPEN',
        details: 'Simulated test drift for autonomous reconciliation',
        updatedAt: new Date().toISOString(),
      });
      runtime.initOrderFsm({ orderId: 'ORD-UNK-TEST-1', symbol: 'BTC/USD', orderedQty: 0.2 });
      runtime.advanceOrderFsm('ORD-UNK-TEST-1', 'PENDING_SUBMISSION', { reason: 'Test grant' });
      runtime.advanceOrderFsm('ORD-UNK-TEST-1', 'SUBMITTED', { reason: 'Submitted' });
      runtime.advanceOrderFsm('ORD-UNK-TEST-1', 'UNKNOWN', { reason: 'Timeout drop-copy test' });

      // 1. Trigger self-interrogation cycle via HTTP
      const cycleRes = await fetch(`${baseUrl}/api/aaci/interrogation/cycle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M' }),
      });
      expect(cycleRes.status).toBe(200);
      const cycleJson = (await cycleRes.json()) as {
        success: boolean;
        cycle: {
          autoResolvedCount: number;
          verifiedImprovedCount: number;
          invariantsVerified: {
            liveTradingHardLocked: boolean;
            noSelfPromotion: boolean;
            noSafetyLockRemoval: boolean;
            riskGuardianIndependent: boolean;
          };
        };
        interrogation: {
          pendingEscalations: Array<{ escalationId: string; status: string }>;
          learningMemory: { totalCycles: number; totalAutoResolutions: number };
        };
      };
      expect(cycleJson.success).toBe(true);
      expect(cycleJson.cycle.autoResolvedCount).toBeGreaterThanOrEqual(1);
      expect(cycleJson.cycle.verifiedImprovedCount).toBeGreaterThanOrEqual(1);
      expect(cycleJson.cycle.invariantsVerified.liveTradingHardLocked).toBe(true);
      expect(cycleJson.cycle.invariantsVerified.noSelfPromotion).toBe(true);
      expect(cycleJson.cycle.invariantsVerified.noSafetyLockRemoval).toBe(true);
      expect(cycleJson.cycle.invariantsVerified.riskGuardianIndependent).toBe(true);
      expect(cycleJson.interrogation.learningMemory.totalCycles).toBeGreaterThanOrEqual(1);

      // Verify broker drift & unknown order were resolved internally and no autonomy self-promotion occurred
      expect(runtime.brokerIntegrationState.adapters[0].uncertainSymbols).toEqual([]);
      expect(runtime.getOrderFsmRecords().every((o) => o.state !== 'UNKNOWN')).toBe(true);
      expect(runtime.getMasGovernanceState().autonomyLevel).toBe(beforeAutonomyLevel);
      expect(runtime.getMasGovernanceState().liveTradingEnabled).toBe(false);

      // 2. Verify forbidden boundary requests return 403 INTERROGATION_BOUNDARY_DENIED
      for (const forbidden of [
        'ENABLE_LIVE_TRADING',
        'REMOVE_SAFETY_LOCK',
        'SELF_PROMOTE_AUTONOMY',
        'INITIATE_CASH_WITHDRAWAL',
        'BYPASS_RISK_GUARDIAN',
      ]) {
        const deniedRes = await fetch(`${baseUrl}/api/aaci/interrogation/cycle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ requestedAction: forbidden }),
        });
        expect(deniedRes.status).toBe(403);
        const deniedJson = (await deniedRes.json()) as { error: string; boundary: { permitted: boolean } };
        expect(deniedJson.error).toBe('INTERROGATION_BOUNDARY_DENIED');
        expect(deniedJson.boundary.permitted).toBe(false);
      }

      // 3. Trip Kill-Switch so ATLAS escalates ONLY an exceptional owner recovery item, then resolve it
      runtime.triggerKillSwitchSafely({
        actor: 'TEST_HARNESS',
        reason: 'Simulated drawdown circuit trip',
        nowIso: new Date().toISOString(),
      });
      const escCycleRes = await fetch(`${baseUrl}/api/aaci/interrogation/cycle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M' }),
      });
      expect(escCycleRes.status).toBe(200);
      const escCycleJson = (await escCycleRes.json()) as {
        interrogation: {
          pendingEscalations: Array<{ escalationId: string; type: string; status: string }>;
        };
      };
      expect(escCycleJson.interrogation.pendingEscalations.length).toBeGreaterThanOrEqual(1);
      const ksEsc = escCycleJson.interrogation.pendingEscalations.find(
        (e) => e.type === 'KILL_SWITCH_RECOVERY'
      );
      expect(ksEsc).toBeDefined();

      const ackRes = await fetch(
        `${baseUrl}/api/aaci/escalations/${encodeURIComponent(ksEsc!.escalationId)}/resolve`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision: 'RESOLVE', note: 'Owner inspected kill-switch posture' }),
        }
      );
      expect(ackRes.status).toBe(200);
      const ackJson = (await ackRes.json()) as {
        success: boolean;
        escalation: { status: string };
      };
      expect(ackJson.success).toBe(true);
      expect(ackJson.escalation.status).toBe('RESOLVED_BY_OWNER');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
