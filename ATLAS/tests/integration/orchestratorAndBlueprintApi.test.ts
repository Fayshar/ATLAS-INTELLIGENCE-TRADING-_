import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AtlasCentralOrchestrator,
  CANONICAL_PIPELINE_STAGES,
} from '../../core/orchestrator/centralOrchestrator.ts';
import { createAtlasApp } from '../../../src/server/app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-blueprint-int-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Phase 2: Central Orchestrator Governance & /api/architecture/blueprint API', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('registers all 10 divisions and enforces separation-of-duties invariants', () => {
    const orchestrator = new AtlasCentralOrchestrator();
    const manifest = orchestrator.getDivisionManifest();
    expect(manifest).toHaveLength(10);
    expect(manifest[0].divisionId).toBe('01_MARKET_INTELLIGENCE');
    expect(manifest[6].divisionId).toBe('07_RISK_GUARDIAN');
    expect(manifest[9].divisionId).toBe('10_LEARNING_EVOLUTION');

    const audit = orchestrator.validateArchitectureInvariants();
    expect(audit.valid).toBe(true);
    expect(audit.riskGuardianExclusiveAuthVerified).toBe(true);
    expect(audit.executionAuthorityExclusiveVerified).toBe(true);
    expect(audit.noSilentLiveMutationVerified).toBe(true);
  });

  it('blocks skipping any stage of the 11-stage decision pipeline (Risk Guardian cannot be bypassed)', () => {
    const orchestrator = new AtlasCentralOrchestrator();
    let run = orchestrator.createPipelineRun({
      runId: 'RUN-001',
      symbol: 'EUR/USD',
      correlationId: 'CORR-001',
    });

    const stageDivisions: Array<['OBSERVE' | 'VALIDATE' | 'CONTEXTUALIZE' | 'ANALYZE' | 'COMPETE' | 'DECIDE', '01_MARKET_INTELLIGENCE' | '03_RELATIONSHIP_INTELLIGENCE' | '04_ANALYTICAL_INTELLIGENCE' | '06_DECISION_INTELLIGENCE']> = [
      ['OBSERVE', '01_MARKET_INTELLIGENCE'],
      ['VALIDATE', '01_MARKET_INTELLIGENCE'],
      ['CONTEXTUALIZE', '03_RELATIONSHIP_INTELLIGENCE'],
      ['ANALYZE', '04_ANALYTICAL_INTELLIGENCE'],
      ['COMPETE', '06_DECISION_INTELLIGENCE'],
      ['DECIDE', '06_DECISION_INTELLIGENCE'],
    ];

    for (const [stage, div] of stageDivisions) {
      const res = orchestrator.advancePipelineStage(run, stage, {
        divisionId: div,
        outcome: 'PASSED',
        detail: `${stage} verified`,
        atUtcIso: '2026-11-24T10:00:00.000Z',
      });
      expect(res.ok).toBe(true);
      run = res.run;
    }

    // Attempt to jump directly from DECIDE to EXECUTE skipping AUTHORIZE (Risk Guardian)
    const bypassAttempt = orchestrator.advancePipelineStage(run, 'EXECUTE', {
      divisionId: '08_EXECUTION_INTELLIGENCE',
      outcome: 'PASSED',
      detail: 'Illegal bypass attempt',
      atUtcIso: '2026-11-24T10:00:01.000Z',
    });
    expect(bypassAttempt.ok).toBe(false);
    expect(bypassAttempt.errorCode).toBe('PIPELINE_STAGE_BYPASS_BLOCKED');

    // Attempt for non-Risk Guardian division to run AUTHORIZE
    const wrongOwnerAttempt = orchestrator.advancePipelineStage(run, 'AUTHORIZE', {
      divisionId: '06_DECISION_INTELLIGENCE',
      outcome: 'PASSED',
      detail: 'Self-authorization prohibited',
      atUtcIso: '2026-11-24T10:00:01.000Z',
    });
    expect(wrongOwnerAttempt.ok).toBe(false);
    expect(wrongOwnerAttempt.errorCode).toBe('RISK_GUARDIAN_OWNERSHIP_VIOLATION');

    expect(CANONICAL_PIPELINE_STAGES).toHaveLength(11);
  });

  it('distinguishes all 6 system health states (HEALTHY, DEGRADED, WARNING, FAILED, RECOVERING, HALTED)', () => {
    const orchestrator = new AtlasCentralOrchestrator();
    const base = {
      killSwitchState: 'ARMED' as const,
      unhealthyFeedsCount: 0,
      totalFeedsCount: 6,
      uncertainOrdersCount: 0,
      deadLetterOutboxCount: 0,
      auditChainValid: true,
    };

    expect(orchestrator.evaluateSystemHealth(base).overallState).toBe('HEALTHY');
    expect(orchestrator.evaluateSystemHealth({ ...base, unhealthyFeedsCount: 1 }).overallState).toBe('WARNING');
    expect(orchestrator.evaluateSystemHealth({ ...base, uncertainOrdersCount: 1 }).overallState).toBe('DEGRADED');
    expect(orchestrator.evaluateSystemHealth({ ...base, killSwitchState: 'RECOVERING' }).overallState).toBe('RECOVERING');
    expect(orchestrator.evaluateSystemHealth({ ...base, killSwitchState: 'TRIGGERED' }).overallState).toBe('HALTED');
    expect(orchestrator.evaluateSystemHealth({ ...base, auditChainValid: false }).overallState).toBe('FAILED');
  });

  it('serves live 10-division health, pipeline stages, and knowledge graph on GET /api/architecture/blueprint', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    cleanups.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const res = await fetch(`http://127.0.0.1:${port}/api/architecture/blueprint`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      architectureVersion: string;
      health: { overallState: string; liveTradingEnabled: boolean };
      invariants: { valid: boolean; registeredDivisionsCount: number };
      divisions: Array<{ divisionId: string }>;
      pipelineStages: string[];
      knowledgeGraph: { nodeCount: number; edgeCount: number };
    };
    expect(body.success).toBe(true);
    expect(body.architectureVersion).toBe('v1.0');
    expect(body.health.overallState).toBe('HEALTHY');
    expect(body.health.liveTradingEnabled).toBe(false);
    expect(body.invariants.valid).toBe(true);
    expect(body.divisions).toHaveLength(10);
    expect(body.pipelineStages).toHaveLength(11);
    expect(body.knowledgeGraph.nodeCount).toBeGreaterThan(0);

    // Verify /api/v1 envelope works seamlessly
    const v1Res = await fetch(`http://127.0.0.1:${port}/api/v1/architecture/blueprint`);
    expect(v1Res.status).toBe(200);
    const v1Body = (await v1Res.json()) as {
      data: { invariants: { registeredDivisionsCount: number } };
      meta: { schemaVersion: string };
      error: null;
    };
    expect(v1Body.meta.schemaVersion).toBe('1.0');
    expect(v1Body.data.invariants.registeredDivisionsCount).toBe(10);
    expect(v1Body.error).toBeNull();
    void runtime;
  });

  it('drives runAutopilotCycle strictly through the 11-stage Central Orchestrator pipeline and exposes traces on /api/architecture/blueprint', async () => {
    const { runAutopilotCycle } = await import('../../../src/server/services/autopilotService.ts');
    const { dir, stateFilePath } = makeTempStatePath();
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    cleanups.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const cycleRes = runAutopilotCycle(runtime, { targetSymbol: 'BTC/USD', nowMs: Date.now() });
    expect(cycleRes.executed).toBe(true);
    expect(cycleRes.pipelineRun).toBeDefined();
    expect(cycleRes.pipelineRun?.transitions.length).toBeGreaterThanOrEqual(2);
    expect(cycleRes.pipelineRun?.transitions[0].stage).toBe('OBSERVE');
    expect(runtime.orchestratorPipelineRuns.length).toBeGreaterThanOrEqual(1);
    expect(runtime.intelligenceResults.length).toBeGreaterThanOrEqual(1);

    const res = await fetch(`http://127.0.0.1:${port}/api/architecture/blueprint`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      recentPipelineRuns: Array<{ runId: string; transitions: Array<{ stage: string }> }>;
      recentIntelligenceResults: Array<{ resultId: string; engineId: string }>;
    };
    expect(body.recentPipelineRuns.length).toBeGreaterThanOrEqual(1);
    expect(body.recentPipelineRuns[0].runId).toBe(cycleRes.pipelineRun?.runId);
    expect(body.recentIntelligenceResults.length).toBeGreaterThanOrEqual(1);
  });
});
