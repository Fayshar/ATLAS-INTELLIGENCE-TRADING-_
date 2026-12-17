import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import express from 'express';
import { bootstrapAtlasBackend } from '../bootstrap/bootstrap.ts';
import { runReadinessChecks } from '../bootstrap/readinessChecks.ts';
import { appendSystemConfigVersion } from '../domain/masGovernance.ts';
import type { StatisticalValidationReport } from '../domain/tradingIntelligence.ts';
import { atlasMetrics } from '../observability/metrics.ts';
import { applyApiRateLimiterAndMetrics } from './middleware/apiRateLimiter.ts';
import { buildControlTowerSnapshot } from './services/controlTowerService.ts';
import { scanAndStageL1CopilotCandidate } from './services/l1CopilotService.ts';
import { runAutopilotCycle } from './services/autopilotService.ts';
import { buildMccProjectionSnapshot } from './services/telemetryProjectionService.ts';
import { stepAutonomousProgression } from './services/autonomousProgressionService.ts';
import { ensureL0VerificationPrerequisites } from './services/productionService.ts';
import type { Candle } from '../types/atlas.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-infra-integration-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildDirectionalCandles(startPrice: number, count: number): Candle[] {
  const candles: Candle[] = [];
  let px = startPrice;
  for (let i = 0; i < count; i++) {
    const open = Number(px.toFixed(2));
    const pct = i % 4 === 1 ? -0.0008 : 0.0026;
    const close = Number((open * (1 + pct)).toFixed(2));
    candles.push({
      time: `Bar-${i}`,
      open,
      high: Number((Math.max(open, close) + startPrice * 0.004).toFixed(2)),
      low: Number((Math.min(open, close) - startPrice * 0.004).toFixed(2)),
      close,
      volume: 1500 + i * 20,
    });
    px = close;
  }
  return candles;
}

function makeValidationReport(
  instrumentSymbol: string,
  ece: number,
  sampleSize: number
): StatisticalValidationReport {
  return {
    reportId: `VAL-${instrumentSymbol.replace('/', '-')}`,
    strategyId: 'TREND_MOMENTUM_V2',
    instrumentSymbol,
    status: ece <= 0.05 && sampleSize >= 30 ? 'PASSED' : 'FAIL_INSUFFICIENT_SAMPLE',
    verdict: ece <= 0.05 && sampleSize >= 30 ? 'PASSED' : 'FAIL_INSUFFICIENT_SAMPLE',
    sampleSize,
    tStatistic: 3.1,
    pValue: 0.002,
    rawSharpe: 1.9,
    unannualizedSharpe: 0.28,
    deflatedSharpe: 1.4,
    cscvPbo: 0.14,
    oosDegradationRatio: 0.85,
    brierScore: 0.12,
    logLoss: 0.36,
    ece,
    psi: 0.05,
    psiStatus: 'NOMINAL',
    calibrationBins: [],
    passedStatisticalGate: ece <= 0.05 && sampleSize >= 30,
    failureReasons: [],
    createdAtIso: new Date().toISOString(),
  };
}

describe('Backend Infrastructure Hardening, Observability & Cross-Service Integration', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_CLOUD_STANDALONE;
    delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    delete process.env.ATLAS_DISABLE_EXTERNAL_MARKET_POLL;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('attaches container to app.locals, supervises all worker handles, serves /api/ready & /api/metrics, exempts probes, and counts 5xx once', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    process.env.ATLAS_CLOUD_STANDALONE = 'true';
    process.env.ATLAS_DISABLE_EXTERNAL_MARKET_POLL = 'true';
    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'infra@atlas.local';

    const booted = bootstrapAtlasBackend({
      rootDir: process.cwd(),
      stateFilePath,
      startBackgroundWorkers: true,
      startMarketWorkers: true,
    });

    try {
      const { app, runtime, workers } = booted.container;
      expect(app.locals.atlasContainer).toBe(booted.container);
      expect(workers?.systemHealthWorker).toBeDefined();
      expect(workers?.outboxRelayWorker).toBeDefined();
      expect(workers?.marketLoopWorker).toBeDefined();
      // External fundamental polling disabled cleanly by env toggle
      expect(workers?.fundamentalPollWorker).toBeNull();

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

      try {
        const start5xxRuntime = runtime.metrics.http5xxCount;
        const start5xxGlobal = atlasMetrics.snapshot().http5xxTotal;

        const readyStarted = performance.now();
        const readyRes = await fetch(`${baseUrl}/api/ready`);
        const readyElapsedMs = performance.now() - readyStarted;
        expect(readyRes.status).toBe(200);
        // Standalone probes must short-circuit quickly without 800ms sidecar timeouts
        expect(readyElapsedMs).toBeLessThan(500);

        const readyJson = (await readyRes.json()) as {
          ready: boolean;
          probesHealthy: boolean;
          probes: Array<{ name: string; status: string }>;
          workers: { systemHealth: unknown; outboxRelay: unknown; marketLoop: unknown } | null;
        };
        expect(readyJson.ready).toBe(true);
        expect(readyJson.probesHealthy).toBe(true);
        expect(readyJson.probes.map((p) => p.name)).toEqual(
          expect.arrayContaining(['postgres', 'redis', 'outbox', 'brokers', 'auditChain', 'runtimeCore'])
        );
        expect(readyJson.workers?.systemHealth).toBeDefined();
        expect(readyJson.workers?.outboxRelay).toBeDefined();
        expect(readyJson.workers?.marketLoop).toBeDefined();

        // Rate limiter should NOT consume tokens on health/ready/metrics probes (including /api/v1/*)
        const tokensBeforeProbes = runtime.systemState.rateLimitTokens;
        await fetch(`${baseUrl}/api/health`);
        await fetch(`${baseUrl}/api/ready`);
        await fetch(`${baseUrl}/api/metrics`);
        await fetch(`${baseUrl}/api/v1/health`);
        await fetch(`${baseUrl}/api/v1/ready`);
        expect(runtime.systemState.rateLimitTokens).toBe(tokensBeforeProbes);

        // /api/metrics JSON + Prometheus text exposition
        const metricsJsonRes = await fetch(`${baseUrl}/api/metrics`);
        expect(metricsJsonRes.status).toBe(200);
        const metricsJson = (await metricsJsonRes.json()) as {
          success: boolean;
          metrics: { httpRequestsTotal: number };
          rateLimit: { capacity: number };
        };
        expect(metricsJson.success).toBe(true);
        expect(metricsJson.metrics.httpRequestsTotal).toBeGreaterThan(0);

        const promRes = await fetch(`${baseUrl}/api/metrics?format=prometheus`);
        expect(promRes.status).toBe(200);
        expect(promRes.headers.get('content-type')).toContain('text/plain');
        const promText = await promRes.text();
        expect(promText).toContain('atlas_http_requests_total');
        expect(promText).toContain('atlas_http_5xx_total');
        expect(promText).toContain('atlas_outbox_pending');

        // Single-count 5xx error metric check on direct 503 route (must increment both counters exactly once)
        process.env.FASTAPI_BASE_URL = 'http://127.0.0.1:1';
        try {
          const fastApi503 = await fetch(`${baseUrl}/api/fastapi/health`);
          expect(fastApi503.status).toBe(503);
          expect(runtime.metrics.http5xxCount).toBe(start5xxRuntime + 1);
          expect(atlasMetrics.snapshot().http5xxTotal).toBe(start5xxGlobal + 1);
        } finally {
          delete process.env.FASTAPI_BASE_URL;
        }

        // Single-count 5xx error check when Express error handler catches a thrown error
        const errApp = express();
        applyApiRateLimiterAndMetrics(errApp, runtime);
        errApp.get('/api/boom', () => {
          throw new Error('Synthetic handler exception');
        });
        errApp.use(
          (
            _err: unknown,
            _req: express.Request,
            res: express.Response,
            _next: express.NextFunction
          ) => {
            if (!res.locals.__atlas5xxCounted) {
              res.locals.__atlas5xxCounted = true;
              runtime.metrics.http5xxCount += 1;
              atlasMetrics.inc('http5xxTotal');
            }
            return res.status(500).json({ success: false });
          }
        );
        const errSrv = http.createServer(errApp);
        await new Promise<void>((resolve) => errSrv.listen(0, '127.0.0.1', () => resolve()));
        try {
          const errPort = (errSrv.address() as { port: number }).port;
          const boomRes = await fetch(`http://127.0.0.1:${errPort}/api/boom`);
          expect(boomRes.status).toBe(500);
          expect(runtime.metrics.http5xxCount).toBe(start5xxRuntime + 2);
          expect(atlasMetrics.snapshot().http5xxTotal).toBe(start5xxGlobal + 2);
        } finally {
          await new Promise<void>((resolve) => errSrv.close(() => resolve()));
        }

        // System telemetry includes unified metrics, recent spans, and worker telemetry
        const telemetryRes = await fetch(`${baseUrl}/api/system/telemetry`);
        expect(telemetryRes.status).toBe(200);
        const telemetryJson = (await telemetryRes.json()) as {
          metrics: { httpRequestsTotal: number };
          workers: { systemHealth: unknown } | null;
          recentSpans: unknown[];
        };
        expect(telemetryJson.metrics).toBeDefined();
        expect(telemetryJson.workers?.systemHealth).toBeDefined();
        expect(Array.isArray(telemetryJson.recentSpans)).toBe(true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      booted.shutdown();
    }

    expect(booted.container.workers).toBeNull();
  });

  it('isolates readiness probes and autonomous progression per runtime, matches validationReports by instrumentSymbol, recognizes CONTEXT fundamental roles, and syncs Control Tower mode', async () => {
    const first = makeTempStatePath();
    const second = makeTempStatePath();
    tempDirs.push(first.dir, second.dir);

    const b1 = bootstrapAtlasBackend({
      rootDir: process.cwd(),
      stateFilePath: first.stateFilePath,
      startBackgroundWorkers: false,
    });
    const b2 = bootstrapAtlasBackend({
      rootDir: process.cwd(),
      stateFilePath: second.stateFilePath,
      startBackgroundWorkers: false,
    });

    try {
      const r1 = b1.container.runtime;
      const r2 = b2.container.runtime;

      // Mutate outbox dead-letter only on runtime 1 — runtime 2 readiness probes must stay healthy
      r1.outboxEvents.push({
        outboxId: 'OUT-DL-1',
        eventId: 'EVT-DL-1',
        aggregateType: 'ORDER',
        aggregateId: 'ORD-DL-1',
        eventType: 'ORDER_REJECTED',
        correlationId: 'CORR-DL-1',
        status: 'DEAD_LETTER',
        attempts: 3,
        createdAtIso: new Date().toISOString(),
      });

      const [probes1, probes2] = await Promise.all([
        runReadinessChecks(r1),
        runReadinessChecks(r2),
      ]);
      expect(probes1.probes.find((p) => p.name === 'outbox')?.healthy).toBe(false);
      expect(probes2.probes.find((p) => p.name === 'outbox')?.healthy).toBe(true);

      // Run autonomous progression concurrently across two runtimes (per-runtime WeakSet lock)
      const [prog1, prog2] = await Promise.all([
        stepAutonomousProgression(r1, { force: true, maxSteps: 1 }),
        stepAutonomousProgression(r2, { force: true, maxSteps: 1 }),
      ]);
      expect(prog1.note).not.toContain('already running');
      expect(prog2.note).not.toContain('already running');

      // Validate instrumentSymbol-specific calibration lookup (not always index 0!)
      r2.validationReports = [
        makeValidationReport('BTC/USD', 0.25, 10),
        makeValidationReport('ETH/USD', 0.02, 48),
      ];
      const mccEth = buildMccProjectionSnapshot(r2, { symbol: 'ETH/USD', timeframe: '15M' });
      expect(mccEth.mathematicalIntelligence.calibration.ece).toBe(0.02);
      expect(mccEth.mathematicalIntelligence.calibration.calibrationGatePassed).toBe(true);

      // Validate L1 Fundamental Alignment recognizes CONTEXT observations
      const obsNowIso = new Date().toISOString();
      r2.fundamentalStore.recordObservation({
        seriesId: 'FEDFUNDS',
        sourceId: 'FRED_MACRO',
        upstreamOriginId: 'FRED_API',
        provider: 'FRED',
        sourceRecordId: 'FRED-FEDFUNDS-TEST-1',
        instrumentId: 'ETH-USD',
        canonicalSymbol: 'ETH/USD',
        primaryRole: 'CONTEXT',
        epistemicStatus: 'OBSERVED_FACT',
        isSyntheticOrCurated: false,
        originalValue: 4.5,
        originalUnit: '%',
        occurredAtIso: obsNowIso,
        publishedAtIso: obsNowIso,
        retrievedAtIso: obsNowIso,
        recordedAtIso: obsNowIso,
        note: 'FRED macro check',
      });

      const ethCandles = buildDirectionalCandles(3400, 140);
      const ethAsset = r2.marketInfraState.assets.find((a) => a.symbol === 'ETH/USD');
      if (ethAsset) {
        ethAsset.price = ethCandles[ethCandles.length - 1].close;
        ethAsset.spreadBps = 0.7;
        ethAsset.lastExternalSyncIso = new Date().toISOString();
      }
      r2.marketInfraState.candlesCache.set('ETH/USD::15M', ethCandles);
      r2.marketInfraState.candlesCache.set('ETH/USD::1H', ethCandles);

      await ensureL0VerificationPrerequisites(r2);
      const masL1 = appendSystemConfigVersion(r2.getMasGovernanceState(), {
        authoredBy: 'TEST',
        approvedBy: 'TEST',
        summary: 'Promote L1',
        patch: { autonomyLevel: 'L1_ASSISTED_COPILOT' },
        allowPhase3LivePromotion: false,
      }).state;
      r2.setMasGovernanceState(masL1);

      const staged = scanAndStageL1CopilotCandidate(r2, { targetSymbol: 'ETH/USD' });
      if (staged.stagedProposal) {
        expect(staged.stagedProposal.fundamentalAlignment).toBe('SUPPORTIVE');
      }

      // Control Tower safetyControls dynamically tracks MAS operating mode and live trading lock
      const ctL1 = buildControlTowerSnapshot(r2);
      expect(ctL1.safetyControls.operatingMode).toBe('L1_ASSISTED_COPILOT');
      expect(ctL1.safetyControls.liveTradingEnabled).toBe(false);

      // Autopilot cycle always returns liveOrderSubmissionAllowed & updates lastAutopilotCycleMs
      r2.systemState.activeTradingMode = 'AUTO';
      const cycleRes = runAutopilotCycle(r2, { targetSymbol: 'ETH/USD' });
      expect(cycleRes.executed).toBe(true);
      expect(typeof cycleRes.liveOrderSubmissionAllowed).toBe('boolean');
      expect(atlasMetrics.snapshot().lastAutopilotCycleMs).toBeGreaterThan(0);
    } finally {
      b1.shutdown();
      b2.shutdown();
    }
  });
});
