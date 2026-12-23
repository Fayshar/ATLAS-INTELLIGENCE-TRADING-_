// Server Presentation/API Layer — Core Neutral Matrix (CNM) Endpoints
// Mounted at /api/cnm/* (and automatically enveloped at /api/v1/cnm/*).
//
// Governance Hard-Locks:
//   - No endpoint can authorize capital, execute orders, or alter Risk Guardian / kill-switch.
//   - All routes enforce safe modes only (RESEARCH | REPLAY | SHADOW | PAPER | DEMO).

import express from 'express';
import type { CnmOperatingMode, ComputeTier } from '../../domain/cnm/index.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  consolidateRuntimeMemory,
  evaluateCounterfactualsOnly,
  getCnmAuditPayload,
  getCnmStatusPayload,
  getOptimizationArchitecturePayload,
  queryMemoryRecords,
  runFullCnmAnalysis,
  runOptimizationEvaluation,
} from '../services/cnmService.ts';

function parseOperatingMode(raw: unknown): CnmOperatingMode {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : 'RESEARCH';
  if (s === 'RESEARCH' || s === 'REPLAY' || s === 'SHADOW' || s === 'PAPER' || s === 'DEMO') {
    return s;
  }
  return 'RESEARCH';
}

export function registerCnmRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.use('/api/cnm', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // 1. Subsystem status, hard locks, and real observability counters
  app.get(
    '/api/cnm/status',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req: AuthedRequest, res) => {
      return res.json({
        success: true,
        ...getCnmStatusPayload(runtime),
      });
    }
  );

  // 2. Repository Capability Inventory & XM-001..XM-110 Crosswalk
  app.get(
    '/api/cnm/audit',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req: AuthedRequest, res) => {
      return res.json({
        success: true,
        ...getCnmAuditPayload(),
      });
    }
  );

  // 3. Full CNM-01..08 + MSM + XMIE-01..10 + EADI-01..08 pipeline analysis
  app.post(
    '/api/cnm/analyze',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawMode = typeof body.operatingMode === 'string' ? body.operatingMode.trim().toUpperCase() : 'RESEARCH';
      if (rawMode === 'LIVE') {
        return res.status(403).json({
          success: false,
          error: 'LIVE_MODE_PROHIBITED',
          reason: 'CNM operates strictly in RESEARCH, REPLAY, SHADOW, PAPER, or DEMO modes. ATLAS_LIVE_TRADING_ENABLED=false is hard-locked.',
        });
      }

      const result = runFullCnmAnalysis(runtime, {
        symbol: typeof body.symbol === 'string' ? body.symbol.trim() : undefined,
        timeframe: typeof body.timeframe === 'string' ? body.timeframe.trim().toUpperCase() : undefined,
        operatingMode: parseOperatingMode(body.operatingMode),
        asOfTimestampIso:
          typeof body.asOfTimestampIso === 'string' ? body.asOfTimestampIso : undefined,
        captureToMemory: Boolean(body.captureToMemory),
        simulateUnavailable: Boolean(body.simulateUnavailable),
        featureDriftPsiOverride:
          typeof body.featureDriftPsiOverride === 'number' && Number.isFinite(body.featureDriftPsiOverride)
            ? body.featureDriftPsiOverride
            : undefined,
        oosObservationsOverride:
          typeof body.oosObservationsOverride === 'number' && Number.isFinite(body.oosObservationsOverride)
            ? body.oosObservationsOverride
            : undefined,
      });

      return res.json({
        success: true,
        ...result,
      });
    }
  );

  // 4. Shared Market Structure Memory — strict point-in-time retrieval
  app.get(
    '/api/cnm/memory',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const payload = queryMemoryRecords(runtime, {
        asOfTimestampIso:
          typeof req.query.asOf === 'string' ? req.query.asOf : undefined,
        instrument:
          typeof req.query.symbol === 'string' ? req.query.symbol.trim() : undefined,
        limit:
          typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
      });
      return res.json({
        success: true,
        ...payload,
      });
    }
  );

  // 5. Capture current structural state into Shared MSM
  app.post(
    '/api/cnm/memory/capture',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = runFullCnmAnalysis(runtime, {
        symbol: typeof body.symbol === 'string' ? body.symbol.trim() : undefined,
        timeframe: typeof body.timeframe === 'string' ? body.timeframe.trim().toUpperCase() : undefined,
        operatingMode: parseOperatingMode(body.operatingMode),
        captureToMemory: true,
      });
      runtime.appendServerAudit({
        actor: req.principal?.email || 'operator',
        action: 'CNM_MSM_CAPTURE',
        details: `Captured structural memory snapshot ${result.capturedMemoryRecord?.memoryRecordId ?? 'n/a'} for ${result.symbol}`,
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        capturedMemoryRecord: result.capturedMemoryRecord,
        telemetry: result.telemetry,
      });
    }
  );

  // 6. Consolidate memory decay (preserves adverse/failed records)
  app.post(
    '/api/cnm/memory/consolidate',
    runtime.requirePermission('STRATEGY_BACKTEST') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const halfLifeDays =
        typeof body.halfLifeDays === 'number' && Number.isFinite(body.halfLifeDays)
          ? Math.max(1, Math.min(365, body.halfLifeDays))
          : 30;
      const result = consolidateRuntimeMemory(runtime, {
        halfLifeDays,
        asOfTimestampIso:
          typeof body.asOfTimestampIso === 'string' ? body.asOfTimestampIso : undefined,
      });
      runtime.appendServerAudit({
        actor: req.principal?.email || 'operator',
        action: 'CNM_MSM_CONSOLIDATE',
        details: `Consolidated MSM (halfLife=${halfLifeDays}d): retained=${result.retainedCount}, adversePreserved=${result.adversePreservedCount}`,
        plane: 'P3_INTELLIGENCE',
      });
      return res.json({
        success: true,
        ...result,
      });
    }
  );

  // 7. Interactive EADI-05 Counterfactual Scenario Explorer (always labeled simulated)
  app.post(
    '/api/cnm/counterfactual',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const numOr = (v: unknown, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? v : fallback;
      const scenarios = evaluateCounterfactualsOnly({
        baselineContinuationProb: numOr(body.baselineContinuationProb, 0.54),
        baselineUncertainty: numOr(body.baselineUncertainty, 0.32),
        clv: numOr(body.clv, 0.2),
        liqScore: numOr(body.liqScore, 0.65),
        volNorm: numOr(body.volNorm, 0.3),
      });
      return res.json({
        success: true,
        isSimulatedCounterfactual: true,
        scenarios,
      });
    }
  );

  // 8. Real observability telemetry endpoint
  app.get(
    '/api/cnm/telemetry',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req: AuthedRequest, res) => {
      const status = getCnmStatusPayload(runtime);
      return res.json({
        success: true,
        telemetry: status.telemetry,
        lastRunAtIso: status.lastRunAtIso,
        lastSymbol: status.lastSymbol,
      });
    }
  );

  // 9. Unified Cross-System Optimization Architecture (4 pillars + safety locks)
  app.get(
    '/api/cnm/optimization/architecture',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (_req: AuthedRequest, res) => {
      return res.json({
        success: true,
        ...getOptimizationArchitecturePayload(runtime),
      });
    }
  );

  // 10. Evaluate Unified Dynamic Pruning / Adaptive Compute / Selective Attention / Conditional Execution Plan
  app.post(
    '/api/cnm/optimize',
    runtime.requirePermission('AACI_READ') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawTier = typeof body.requestedTier === 'string' ? body.requestedTier.trim().toUpperCase() : 'AUTO';
      const requestedTier: ComputeTier | 'AUTO' =
        rawTier === 'MINIMAL' || rawTier === 'STANDARD' || rawTier === 'ELEVATED' || rawTier === 'EXHAUSTIVE'
          ? rawTier
          : 'AUTO';
      const rawStress = typeof body.liquidityStressOverride === 'string' ? body.liquidityStressOverride.trim().toUpperCase() : '';
      const liquidityStressOverride =
        rawStress === 'LOW' || rawStress === 'MODERATE' || rawStress === 'HIGH' || rawStress === 'CRITICAL'
          ? rawStress
          : undefined;

      const result = runOptimizationEvaluation(runtime, {
        symbol: typeof body.symbol === 'string' ? body.symbol.trim() : undefined,
        timeframe: typeof body.timeframe === 'string' ? body.timeframe.trim().toUpperCase() : undefined,
        requestedTier,
        latencyPressure:
          typeof body.latencyPressure === 'number' && Number.isFinite(body.latencyPressure)
            ? Math.max(0, Math.min(1, body.latencyPressure))
            : undefined,
        featureDriftPsiOverride:
          typeof body.featureDriftPsiOverride === 'number' && Number.isFinite(body.featureDriftPsiOverride)
            ? body.featureDriftPsiOverride
            : undefined,
        liquidityStressOverride,
        macroEventActiveOverride:
          typeof body.macroEventActiveOverride === 'boolean' ? body.macroEventActiveOverride : undefined,
        simulateOptimizerFailure: Boolean(body.simulateOptimizerFailure),
      });

      return res.json({
        success: true,
        ...result,
      });
    }
  );
}
