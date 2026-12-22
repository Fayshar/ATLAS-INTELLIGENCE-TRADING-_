// Read-Only Repository Audit, Import Rule Verification & Probed Seven-Plane Control Tower Routes
import express from 'express';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import {
  buildFullRepositoryAuditReport,
  evaluateImportArchitectureRules,
  formatAuditReportMarkdown,
  getRepositoryTreePayload,
} from '../services/repositoryAuditService.ts';
import {
  buildControlTowerSnapshot,
  buildEventTrace,
  executeControlTowerIntervention,
  simulateArchitectureFailure,
} from '../services/controlTowerService.ts';
import { buildLiveVsieCanonicalGraph } from '../services/vsieGraphService.ts';
import type { NodeHealthState } from '../../domain/architectureGovernanceContracts.ts';

export function registerArchitectureAuditRoutes(app: express.Express, runtime: AtlasRuntime) {
  // Real filesystem repository tree (replaces hardcoded static <pre> defect)
  app.get('/api/architecture/repository-tree', (req, res) => {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const payload = getRepositoryTreePayload(refresh);
    return res.json({
      success: true,
      ...payload,
    });
  });

  // Read-only Import Rules R01..R10 bound to SHA-256 workspace fingerprint
  app.get('/api/architecture/import-rules', (req, res) => {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const evalResult = evaluateImportArchitectureRules(refresh);
    return res.json({
      success: true,
      readOnlyVerified: true,
      ...evalResult,
    });
  });

  app.post(
    '/api/architecture/import-rules/verify',
    runtime.requireAuth as unknown as express.RequestHandler,
    (_req, res) => {
      const evalResult = evaluateImportArchitectureRules(true);
      return res.json({
        success: true,
        readOnlyVerified: true,
        ...evalResult,
      });
    }
  );

  // Full Read-Only Repository & Architecture Audit Report
  app.get('/api/architecture/full-audit', (req, res) => {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const report = buildFullRepositoryAuditReport(runtime, refresh);
    return res.json({
      success: true,
      report,
    });
  });

  // JSON / Markdown Export with SHA-256 Checksum
  app.get('/api/architecture/full-audit/export', (req, res) => {
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';
    const report = buildFullRepositoryAuditReport(runtime, true);

    if (format === 'md' || format === 'markdown') {
      const markdown = formatAuditReportMarkdown(report);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('X-Audit-Sha256', report.reportSha256);
      return res.send(markdown);
    }

    res.setHeader('X-Audit-Sha256', report.reportSha256);
    return res.json({
      success: true,
      checksumSha256: report.reportSha256,
      report,
    });
  });

  // Probed Seven-Plane Control Tower Snapshot
  app.get('/api/architecture/control-tower', (_req, res) => {
    const controlTower = buildControlTowerSnapshot(runtime);
    return res.json({
      success: true,
      controlTower,
    });
  });

  // Canonical Read-Only VSIE Graph (V1.1 Spec — grounded in live repository audit & runtime state)
  app.get('/api/architecture/vsie-graph', (req, res) => {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const graph = buildLiveVsieCanonicalGraph(runtime, refresh);
    return res.json({
      success: true,
      readOnlyPresentation: true,
      liveTradingLocked: true,
      graph,
    });
  });

  // Event Trace Explorer with explicit gap detection
  app.get('/api/architecture/event-trace', (req, res) => {
    const correlationId =
      typeof req.query.correlationId === 'string' && req.query.correlationId.trim()
        ? req.query.correlationId.trim()
        : runtime.eventBusLog[0]?.correlationId ?? '';
    const trace = buildEventTrace(runtime, correlationId);
    return res.json({
      success: true,
      trace,
    });
  });

  // Isolated Non-Prod Failure Propagation Simulation (pure simulation, zero side effects)
  app.post(
    '/api/architecture/simulate-failure',
    runtime.requireAuth as unknown as express.RequestHandler,
    (req, res) => {
    const body = req.body ?? {};
    const targetNodeId =
      typeof body.targetNodeId === 'string' && body.targetNodeId.trim()
        ? body.targetNodeId.trim()
        : 'P5_MARKET_INGEST';
    const faultState: NodeHealthState =
      body.faultState === 'DEGRADED' ||
      body.faultState === 'WARNING' ||
      body.faultState === 'CRITICAL' ||
      body.faultState === 'HALTED' ||
      body.faultState === 'CIRCUIT_TRIPPED'
        ? body.faultState
        : 'CRITICAL';
    const snapshot = buildControlTowerSnapshot(runtime);
    const simulation = simulateArchitectureFailure(snapshot, targetNodeId, faultState);
    return res.json({
      success: true,
      simulation,
    });
  });

  // Safe Permission-Checked Control Tower Interventions (blocks S16.3 prohibited actions)
  app.post(
    '/api/architecture/interventions',
    runtime.requireAuth as unknown as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = req.body ?? {};
      const actionType = typeof body.actionType === 'string' ? body.actionType : '';
      const targetId = typeof body.targetId === 'string' ? body.targetId : 'GLOBAL';
      const reason = typeof body.reason === 'string' ? body.reason : undefined;

      const outcome = executeControlTowerIntervention(runtime, {
        actor: principal.email,
        role: principal.role,
        actionType,
        targetId,
        reason,
      });

      return res.status(outcome.httpStatus).json({
        success: outcome.record.status === 'APPLIED',
        record: outcome.record,
      });
    }
  );
}
