import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-audit-ct-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('Read-Only Architecture Audit, Repository Tree, Import Rules & Seven-Plane Control Tower API', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves real workspace tree, verifies R01-R10 read-only, exposes honest entity gap, probes OTEL UNKNOWN, and blocks prohibited interventions', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'audit-owner@atlas.local';

    try {
      // 1. Real repository tree check (no fake unbuilt paths, real SHA-256 fingerprint)
      const treeRes = await fetch(`${baseUrl}/api/architecture/repository-tree`);
      expect(treeRes.status).toBe(200);
      const treeJson = (await treeRes.json()) as {
        success: boolean;
        totalScannedFiles: number;
        workspaceTreeFingerprintSha256: string;
        gitRepositoryPresent: boolean;
        files: Array<{ path: string }>;
      };
      expect(treeJson.success).toBe(true);
      expect(treeJson.totalScannedFiles).toBeGreaterThan(50);
      expect(treeJson.workspaceTreeFingerprintSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(
        treeJson.files.some((f) => f.path === 'src/domain/architectureGovernanceContracts.ts')
      ).toBe(true);
      expect(
        treeJson.files.some((f) => f.path.includes('ATLAS/core/orchestrator'))
      ).toBe(true);
      expect(
        treeJson.files.some((f) => f.path.includes('ATLAS/nonexistent_fake_directory'))
      ).toBe(false);

      // Register Bootstrap Owner for auth-protected architecture audit POST routes
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'audit-owner@atlas.local',
          password: 'Owner!StrongPassword99',
          displayName: 'Audit Owner',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };

      // 2. Read-only Import Rules R01..R10 verification
      const rulesRes = await fetch(`${baseUrl}/api/architecture/import-rules/verify`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(rulesRes.status).toBe(200);
      const rulesJson = (await rulesRes.json()) as {
        success: boolean;
        readOnlyVerified: boolean;
        workspaceTreeFingerprintSha256: string;
        rules: Array<{ ruleId: string; state: string; violationCount: number }>;
      };
      expect(rulesJson.success).toBe(true);
      expect(rulesJson.readOnlyVerified).toBe(true);
      expect(rulesJson.rules.length).toBeGreaterThanOrEqual(10);
      const r01 = rulesJson.rules.find((r) => r.ruleId === 'R01');
      expect(r01?.state).toBe('VERIFIED');
      expect(r01?.violationCount).toBe(0);

      // 3. Full Audit JSON & Markdown export with 44/44 entities, 6/6 ADRs, Defect Register & EADI-11 audit
      const auditRes = await fetch(`${baseUrl}/api/architecture/full-audit`);
      expect(auditRes.status).toBe(200);
      const auditJson = (await auditRes.json()) as {
        success: boolean;
        report: {
          readOnlyVerified: boolean;
          acceptanceDecision: string;
          posture: { liveTradingEnabled: boolean; frontendBrokerSubmissionBlocked: boolean };
          entityAudit: {
            targetEntityCount: number;
            declaredCatalogCount: number;
            discoveredSourceCount: number;
            honestGapNote: string;
          };
          adrs: Array<{ id: string; hasDiskMarkdownFile: boolean; gapFlag: string }>;
          defectRegister: Array<{ defectId: string; severity: string; status: string }>;
          eadi11CollaborationAudit: Array<{ scopeId: string; status: string }>;
          testInventory: { totalTestFiles: number; domainTestFiles: number; serverTestFiles: number };
          reportSha256: string;
          items: Array<{ id: string; evidenceClassification: string; implementationState: string }>;
        };
      };
      expect(auditJson.success).toBe(true);
      expect(auditJson.report.readOnlyVerified).toBe(true);
      expect(auditJson.report.acceptanceDecision).toBe('CONDITIONAL_SHADOW_PAPER_PASS');
      expect(auditJson.report.posture.liveTradingEnabled).toBe(false);
      expect(auditJson.report.posture.frontendBrokerSubmissionBlocked).toBe(true);
      expect(auditJson.report.entityAudit.targetEntityCount).toBe(44);
      expect(auditJson.report.entityAudit.declaredCatalogCount).toBe(44);
      expect(auditJson.report.entityAudit.discoveredSourceCount).toBe(44);
      expect(auditJson.report.adrs).toHaveLength(6);
      expect(auditJson.report.adrs.every((a) => a.hasDiskMarkdownFile && a.gapFlag === 'OK')).toBe(true);
      expect(auditJson.report.defectRegister.map((d) => d.defectId)).toEqual([
        'F-001',
        'F-002',
        'F-003',
        'F-004',
        'F-005',
      ]);
      expect(auditJson.report.eadi11CollaborationAudit).toHaveLength(8);
      expect(auditJson.report.testInventory.totalTestFiles).toBeGreaterThan(50);
      expect(auditJson.report.reportSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(auditJson.report.items.length).toBeGreaterThan(20);
      expect(auditJson.report.items.some((i) => i.id === 'EADI-11-COLLAB')).toBe(true);

      const mdRes = await fetch(`${baseUrl}/api/architecture/full-audit/export?format=md`);
      expect(mdRes.status).toBe(200);
      const mdText = await mdRes.text();
      expect(mdText).toContain('Audit Findings Matrix');
      expect(mdText).toContain('ATLAS_LIVE_TRADING_ENABLED=false');
      expect(mdText).toContain('Post-Integration Defect Register');
      expect(mdText).toContain('EADI-11 Shared Collaboration');
      expect(rulesJson.rules.every((r) => r.state === 'VERIFIED')).toBe(true);

      // 4. Control Tower Snapshot: OTEL UNKNOWN override, S3.2 KPI provenance, separated MD/EX badges
      const ctRes = await fetch(`${baseUrl}/api/architecture/control-tower`);
      expect(ctRes.status).toBe(200);
      const ctJson = (await ctRes.json()) as {
        success: boolean;
        controlTower: {
          safetyControls: { liveTradingEnabled: boolean };
          healthSummary: { overallColor: string; otelProbeAvailable: boolean; overrideTriggered: boolean };
          kpis: Array<{ sourceServiceId: string; measurementWindow: string; sampleCount: number }>;
          venues: Array<{ executionAuthorityLabel: string }>;
          planes: Array<{ planeNumber: number }>;
        };
      };
      expect(ctJson.success).toBe(true);
      expect(ctJson.controlTower.safetyControls.liveTradingEnabled).toBe(false);
      expect(ctJson.controlTower.healthSummary.otelProbeAvailable).toBe(false);
      expect(ctJson.controlTower.healthSummary.overallColor).toBe('UNKNOWN');
      expect(ctJson.controlTower.healthSummary.overrideTriggered).toBe(true);
      expect(ctJson.controlTower.planes).toHaveLength(7);
      expect(ctJson.controlTower.kpis.every((k) => Boolean(k.sourceServiceId && k.measurementWindow))).toBe(true);
      expect(
        ctJson.controlTower.venues.every((v) =>
          ['HARD_LOCKED_L0', 'PAPER_SIM_ONLY', 'READ_ONLY_BRIDGE'].includes(v.executionAuthorityLabel)
        )
      ).toBe(true);

      // 5. Pure Isolated Failure Simulation (must not trigger runtime kill switch)
      const beforeKs = runtime.systemState.killSwitchActive;
      const simRes = await fetch(`${baseUrl}/api/architecture/simulate-failure`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ targetNodeId: 'P2_RISK_GUARDIAN', faultState: 'HALTED' }),
      });
      expect(simRes.status).toBe(200);
      const simJson = (await simRes.json()) as {
        success: boolean;
        simulation: { isolatedNonProd: boolean; executionLockedAtL0: boolean; impactedNodes: unknown[] };
      };
      expect(simJson.success).toBe(true);
      expect(simJson.simulation.isolatedNonProd).toBe(true);
      expect(simJson.simulation.executionLockedAtL0).toBe(true);
      expect(runtime.systemState.killSwitchActive).toBe(beforeKs);

      // 6. Control Tower Interventions: Block S16.3 prohibited actions with 403, allow safe health probe
      const blockedRes = await fetch(`${baseUrl}/api/architecture/interventions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          actionType: 'SUBMIT_LIVE_ORDER',
          targetId: 'P7_EX_LMAX',
          reason: 'Test prohibited action barrier',
        }),
      });
      expect(blockedRes.status).toBe(403);
      const blockedJson = (await blockedRes.json()) as {
        success: boolean;
        record: { status: string };
      };
      expect(blockedJson.success).toBe(false);
      expect(blockedJson.record.status).toBe('REJECTED_PROHIBITED');

      const allowedRes = await fetch(`${baseUrl}/api/architecture/interventions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          actionType: 'PING_HEALTH_PROBES',
          targetId: 'GLOBAL',
          reason: 'Routine operator health verification',
        }),
      });
      expect(allowedRes.status).toBe(200);
      const allowedJson = (await allowedRes.json()) as {
        success: boolean;
        record: { status: string };
      };
      expect(allowedJson.success).toBe(true);
      expect(allowedJson.record.status).toBe('APPLIED');
    } finally {
      server.close();
      delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
    }
  });
});
