import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeEmpiricalCalibrationLedger,
  computeEmpiricalConceptPosteriors,
  deriveConceptOutcomesFromExcursions,
  evaluateConceptRegistry,
} from '../domain/adaptiveIntelligence.ts';
import { buildServerCandles, buildServerOrderBook } from '../domain/marketInfrastructure.ts';
import { processExchangeEventThroughARATE } from '../domain/arateEngine.ts';
import { computeEmpiricalFeatureDrift } from '../domain/quantAnalytics.ts';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-cide02-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('CIDE-02 Empirical Concept Calibration, Candidate Isolation & Persistent Knowledge Graph', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('emits UNCALIBRATED (null reliability) when sampleSize === 0 and computes causal Beta posteriors + Brier/ECE from excursion outcomes', () => {
    const asset = {
      symbol: 'BTC/USD',
      name: 'Bitcoin',
      category: 'Crypto' as const,
      price: 92000,
      change24h: 1.4,
      high24h: 93200,
      low24h: 90100,
      volume: '1.2B',
      volume24h: '$1.2B',
      decimals: 2,
      spreadBps: 2.2,
    };
    const candles = buildServerCandles(90000, 2, '15M', 120);
    const snap = processExchangeEventThroughARATE({
      asset,
      candles,
      orderBook: buildServerOrderBook(92000, 2),
      recentTrades: [],
      timeframe: '15M',
    });

    // Zero empirical observations -> strictly UNCALIBRATED & null reliability (no fake 71.4/74.2 numbers)
    const uncalibrated = evaluateConceptRegistry(snap);
    expect(uncalibrated).toHaveLength(6);
    for (const c of uncalibrated) {
      expect(c.historicalReliabilityPct).toBeNull();
      expect(c.calibrationStatus).toBe('UNCALIBRATED');
      expect(c.sampleSize).toBe(0);
    }

    // Derive causal excursion outcomes strictly from non-leaky future slices
    const outcomes = deriveConceptOutcomesFromExcursions({
      symbol: 'BTC/USD',
      bars: candles,
      horizonBars: 8,
      nowIso: '2026-12-05T00:00:00.000Z',
    });
    expect(outcomes.length).toBeGreaterThan(0);

    const posteriors = computeEmpiricalConceptPosteriors(outcomes, '2026-12-05T00:00:00.000Z');
    const calibrated = evaluateConceptRegistry(snap, posteriors);
    const calibratedCount = calibrated.filter((c) => c.sampleSize > 0).length;
    expect(calibratedCount).toBeGreaterThan(0);

    const ledger = computeEmpiricalCalibrationLedger(outcomes);
    expect(ledger.sampleSize).toBe(outcomes.length);
    expect(ledger.ece).not.toBeNull();
    expect(ledger.brierScore).not.toBeNull();
    expect(ledger.buckets.length).toBeGreaterThan(0);

    // Live feature drift detects shifted distributions dynamically
    const drift = computeEmpiricalFeatureDrift([
      {
        featureName: 'test_zscore_feature',
        plane: 'P3_QUANT',
        referenceValues: Array.from({ length: 40 }, (_, i) => (i % 5) * 0.2),
        currentValues: Array.from({ length: 40 }, (_, i) => 4.5 + (i % 5) * 0.2),
      },
    ]);
    expect(drift[0].psi).toBeGreaterThan(0.25);
    expect(drift[0].status).toBe('DRIFT_ALERT');
  });

  it('persists calibration learning cycles, knowledge graph snapshots & NDJSON archive, and isolates candidate models across restart', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';

    const boot1 = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server1 = http.createServer(boot1.app);
    await new Promise<void>((resolve) => server1.listen(0, '127.0.0.1', () => resolve()));
    const addr1 = server1.address() as { port: number };
    const url1 = `http://127.0.0.1:${addr1.port}`;

    let token = '';
    try {
      const regRes = await fetch(`${url1}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Primary Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      token = ((await regRes.json()) as { token: string }).token;
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      // 1. Initial GET before any learning cycle -> concepts report UNCALIBRATED / null reliability
      const preCalRes = await fetch(`${url1}/api/intelligence/concepts/calibration?symbol=BTC/USD`, { headers });
      expect(preCalRes.status).toBe(200);
      const preCalJson = (await preCalRes.json()) as {
        concepts: Array<{ historicalReliabilityPct: number | null; calibrationStatus: string }>;
        ledger: { sampleSize: number; calibrationStatus: string };
      };
      expect(preCalJson.ledger.sampleSize).toBe(0);
      expect(preCalJson.ledger.calibrationStatus).toBe('UNCALIBRATED');
      expect(preCalJson.concepts.every((c) => c.historicalReliabilityPct === null)).toBe(true);

      // 2. Run Empirical Learning Cycle -> updates posteriors, persists KG snapshot & archive, emits outbox events
      const cycleRes = await fetch(`${url1}/api/intelligence/learning-cycle/run`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ symbol: 'BTC/USD', timeframe: '15M' }),
      });
      expect(cycleRes.status).toBe(200);
      const cycleJson = (await cycleRes.json()) as {
        advisoryOnly: boolean;
        riskMutationProhibited: boolean;
        cycle: { cycleId: string; outcomesProcessed: number; knowledgeGraphId: string };
        knowledgeGraph: { graphId: string; nodeCount: number; edgeCount: number };
        archiveMeta: { exists: boolean; snapshotsPersisted: number; archivePath: string };
      };
      expect(cycleJson.advisoryOnly).toBe(true);
      expect(cycleJson.riskMutationProhibited).toBe(true);
      expect(cycleJson.cycle.outcomesProcessed).toBeGreaterThan(0);
      expect(cycleJson.knowledgeGraph.nodeCount).toBeGreaterThan(0);
      expect(cycleJson.archiveMeta.exists).toBe(true);
      expect(cycleJson.archiveMeta.snapshotsPersisted).toBeGreaterThanOrEqual(1);
      expect(fs.existsSync(cycleJson.archiveMeta.archivePath)).toBe(true);

      // Verify outbox contains LEARNING_CYCLE_COMPLETED & CONCEPT_RELIABILITY_UPDATED
      const eventTypes = boot1.runtime.outboxEvents.map((e) => e.eventType);
      expect(eventTypes).toContain('LEARNING_CYCLE_COMPLETED');
      expect(eventTypes).toContain('CONCEPT_RELIABILITY_UPDATED');

      // 3. Query Knowledge Graph lineage
      const lineageRes = await fetch(`${url1}/api/intelligence/knowledge-graph/lineage?symbol=BTC/USD`, { headers });
      expect(lineageRes.status).toBe(200);
      const lineageJson = (await lineageRes.json()) as {
        snapshotSummary: { graphId: string; nodeCount: number };
        lineage: { nodes: unknown[]; edges: unknown[] };
      };
      expect(lineageJson.snapshotSummary.graphId).toBe(cycleJson.knowledgeGraph.graphId);
      expect(lineageJson.lineage.nodes.length).toBeGreaterThan(0);

      // 4. Stage Isolated Candidate Models -> verify execution/risk blocked, gate enforced, human proposal only
      const weakStageRes = await fetch(`${url1}/api/quant/models/candidates`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Weak Undercalibrated Candidate',
          observedSampleSize: 8,
          candidateSharpeOos: 1.1,
          candidateEce: 0.09,
          maxPsiDrift: 0.08,
        }),
      });
      expect(weakStageRes.status).toBe(201);
      const weakJson = (await weakStageRes.json()) as {
        candidate: { candidateId: string; canAccessExecution: boolean; canMutateRiskPolicy: boolean };
        comparison: { eligibleForHumanProposal: boolean; blockers: string[] };
      };
      expect(weakJson.candidate.canAccessExecution).toBe(false);
      expect(weakJson.candidate.canMutateRiskPolicy).toBe(false);
      expect(weakJson.comparison.eligibleForHumanProposal).toBe(false);

      const weakPromoRes = await fetch(
        `${url1}/api/quant/models/candidates/${weakJson.candidate.candidateId}/propose-promotion`,
        { method: 'POST', headers, body: JSON.stringify({}) }
      );
      expect(weakPromoRes.status).toBe(422);

      const strongStageRes = await fetch(`${url1}/api/quant/models/candidates`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Calibrated Regime Ensemble Candidate',
          targetChampionModelId: 'MDL-OU-STATARB',
          observedSampleSize: 64,
          candidateSharpeOos: 2.55,
          candidateEce: 0.024,
          candidateBrier: 0.16,
          maxPsiDrift: 0.07,
        }),
      });
      expect(strongStageRes.status).toBe(201);
      const strongJson = (await strongStageRes.json()) as {
        candidate: { candidateId: string; sandboxStage: string };
        comparison: { eligibleForHumanProposal: boolean };
      };
      expect(strongJson.comparison.eligibleForHumanProposal).toBe(true);

      const strongPromoRes = await fetch(
        `${url1}/api/quant/models/candidates/${strongJson.candidate.candidateId}/propose-promotion`,
        { method: 'POST', headers, body: JSON.stringify({}) }
      );
      expect(strongPromoRes.status).toBe(200);
      const promoJson = (await strongPromoRes.json()) as {
        requiresHumanApproval: boolean;
        autoDeployed: boolean;
        proposal: { status: string; executionBlocked: boolean };
      };
      expect(promoJson.requiresHumanApproval).toBe(true);
      expect(promoJson.autoDeployed).toBe(false);
      expect(promoJson.proposal.status).toBe('PENDING_GUARDIAN_REVIEW');
    } finally {
      server1.close();
    }

    // 5. Restart server on same stateFilePath -> verify empirical posteriors, KG snapshot & candidates persist!
    const boot2 = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server2 = http.createServer(boot2.app);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', () => resolve()));
    const addr2 = server2.address() as { port: number };
    const url2 = `http://127.0.0.1:${addr2.port}`;

    try {
      const loginRes = await fetch(`${url2}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
        }),
      });
      expect(loginRes.status).toBe(200);
      const token2 = ((await loginRes.json()) as { token: string }).token;

      const postCalRes = await fetch(`${url2}/api/intelligence/concepts/calibration?symbol=BTC/USD`, {
        headers: { Authorization: `Bearer ${token2}` },
      });
      expect(postCalRes.status).toBe(200);
      const postCalJson = (await postCalRes.json()) as {
        ledger: { sampleSize: number };
        recentCycles: Array<{ cycleId: string }>;
      };
      expect(postCalJson.ledger.sampleSize).toBeGreaterThan(0);
      expect(postCalJson.recentCycles.length).toBeGreaterThanOrEqual(1);

      const candRes = await fetch(`${url2}/api/quant/models/candidates`, {
        headers: { Authorization: `Bearer ${token2}` },
      });
      expect(candRes.status).toBe(200);
      const candJson = (await candRes.json()) as {
        candidates: Array<{ candidate: { candidateId: string } }>;
      };
      expect(candJson.candidates.length).toBe(2);
    } finally {
      server2.close();
    }
  });
});
