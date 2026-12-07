import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-intel-pillars-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

describe('7-Pillar ATLAS Trading Intelligence Express API & Shadow Governance', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes /api/intel/* pillars, validates statistical metrics, enforces shadow-only governance, and persists across restarts', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    let proposalId = '';
    try {
      // 1. Register a Trader (non-guardian) AND the bootstrap Owner (Risk Guardian)
      const traderRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'desk-trader@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Desk Trader',
          role: 'TRADER',
        }),
      });
      const traderJson = (await traderRes.json()) as { success: boolean; token: string };
      expect(traderRes.status).toBe(201);
      const traderHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${traderJson.token}`,
      };

      const prevBootstrap = process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
      process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = 'owner@atlas.local';
      const regUserRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@atlas.local',
          password: 'Atlas!StrongPassword99',
          displayName: 'Guardian Owner',
        }),
      });
      if (prevBootstrap === undefined) delete process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL;
      else process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL = prevBootstrap;
      const regUserJson = (await regUserRes.json()) as { success: boolean; token: string };
      expect(regUserRes.status).toBe(201);
      expect(regUserJson.success).toBe(true);
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regUserJson.token}`,
      };

      // 2. Overview exposes all 7 asset classes and 6 flagship portfolios
      const overviewRes = await fetch(`${baseUrl}/api/intel/pillars/overview?regime=RISK_OFF`);
      const overview = (await overviewRes.json()) as {
        success: boolean;
        assetClasses: string[];
        registry: Array<{ symbol: string; isFlagship: boolean }>;
        crossMarket: { regime: string; breakdownCount: number };
        orchestratorDecisions: Array<{ instrumentSymbol: string; verdict: string }>;
        riskAllocation: { assetClassAllocations: unknown[]; correlatedClusters: unknown[] };
      };
      expect(overviewRes.status).toBe(200);
      expect(overview.assetClasses).toHaveLength(7);
      const flagshipSymbols = overview.registry.filter((i) => i.isFlagship).map((i) => i.symbol);
      expect(flagshipSymbols).toEqual(['XAUUSD', 'EURUSD', 'GBPUSD', 'NASDAQ100', 'BTCUSD', 'USOIL']);
      expect(overview.crossMarket.regime).toBe('RISK_OFF');
      expect(overview.crossMarket.breakdownCount).toBeGreaterThanOrEqual(1);
      expect(overview.riskAllocation.assetClassAllocations).toHaveLength(7);

      // 3. Extensible registry accepts custom instrument when authenticated
      const addInstRes = await fetch(`${baseUrl}/api/intel/registry`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({
          symbol: 'XAGUSD',
          displayName: 'Spot Silver / US Dollar',
          assetClass: 'PRECIOUS_METALS',
        }),
      });
      expect(addInstRes.status).toBe(201);

      // 4. Statistical validation fails closed without real returns, and validates real returnsSeries
      const emptyValRes = await fetch(`${baseUrl}/api/intel/validate`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({
          strategyId: 'STRAT-SILVER-MR',
          instrumentSymbol: 'XAGUSD',
          numTrials: 4,
        }),
      });
      const emptyValJson = (await emptyValRes.json()) as {
        success: boolean;
        report: { verdict: string; passedStatisticalGate: boolean };
      };
      expect(emptyValRes.status).toBe(200);
      expect(emptyValJson.report.passedStatisticalGate).toBe(false);
      expect(emptyValJson.report.verdict).toBe('FAIL_INSUFFICIENT_SAMPLE');

      const valRes = await fetch(`${baseUrl}/api/intel/validate`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({
          strategyId: 'STRAT-SILVER-MR',
          instrumentSymbol: 'XAGUSD',
          numTrials: 4,
          returnsSeries: Array.from({ length: 60 }, (_, idx) =>
            idx % 5 === 4 ? -0.002 : 0.0045 + (idx % 3) * 0.0005
          ),
        }),
      });
      const valJson = (await valRes.json()) as {
        success: boolean;
        report: {
          reportId: string;
          brierScore: number;
          calibrationBins: unknown[];
          passedStatisticalGate: boolean;
        };
      };
      expect(valRes.status).toBe(200);
      expect(valJson.report.calibrationBins).toHaveLength(5);
      expect(valJson.report.passedStatisticalGate).toBe(true);

      // 5. Shadow discovery enters strictly as PENDING_GUARDIAN_REVIEW
      const propRes = await fetch(`${baseUrl}/api/intel/discovery/propose`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({
          strategyId: 'STRAT-SILVER-MR',
          strategyName: 'Silver Real-Yield Mean Reversion',
          instrumentSymbol: 'XAGUSD',
          assetClass: 'PRECIOUS_METALS',
          rationale: 'Pillar VII shadow edge verified with Brier calibration.',
          validationReportId: valJson.report.reportId,
        }),
      });
      const propJson = (await propRes.json()) as {
        success: boolean;
        proposal: { proposalId: string; status: string };
      };
      expect(propRes.status).toBe(201);
      expect(propJson.proposal.status).toBe('PENDING_GUARDIAN_REVIEW');
      proposalId = propJson.proposal.proposalId;

      // 5b. Non-guardian Trader cannot self-approve a shadow proposal (403 Forbidden)
      const traderApproveRes = await fetch(`${baseUrl}/api/intel/proposals/${proposalId}/review`, {
        method: 'POST',
        headers: traderHeaders,
        body: JSON.stringify({ decision: 'APPROVE_PAPER' }),
      });
      expect(traderApproveRes.status).toBe(403);

      // 6. Direct promotion to LIVE is blocked with 403 LIVE_TRADING_DISABLED even for Owner
      const liveAttemptRes = await fetch(`${baseUrl}/api/intel/proposals/${proposalId}/review`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ decision: 'APPROVE_LIVE' }),
      });
      expect(liveAttemptRes.status).toBe(403);

      // 7. Risk Guardian manual approval promotes strictly to APPROVED_PAPER
      const approveRes = await fetch(`${baseUrl}/api/intel/proposals/${proposalId}/review`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          decision: 'APPROVE_PAPER',
          reviewNote: 'Risk Guardian signed off for Paper portfolio.',
        }),
      });
      const approveJson = (await approveRes.json()) as {
        success: boolean;
        proposal: { status: string };
      };
      expect(approveRes.status).toBe(200);
      expect(approveJson.proposal.status).toBe('APPROVED_PAPER');

      // 8. Risk Guardian asset-class budget cap updates
      const budgetRes = await fetch(`${baseUrl}/api/intel/risk-budgets`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          caps: { PRECIOUS_METALS: 2_000_000 },
        }),
      });
      const budgetJson = (await budgetRes.json()) as {
        success: boolean;
        assetClassCapsUsd: Record<string, number>;
      };
      expect(budgetRes.status).toBe(200);
      expect(budgetJson.assetClassCapsUsd.PRECIOUS_METALS).toBe(2_000_000);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 9. Restart runtime against same durable state file and confirm persistence
    const { app: app2 } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server2 = http.createServer(app2);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', () => resolve()));
    const addr2 = server2.address() as { port: number };
    const baseUrl2 = `http://127.0.0.1:${addr2.port}`;
    try {
      const overview2Res = await fetch(`${baseUrl2}/api/intel/pillars/overview`);
      const overview2 = (await overview2Res.json()) as {
        registry: Array<{ symbol: string }>;
        assetClassCapsUsd: Record<string, number>;
        proposals: Array<{ proposalId: string; status: string }>;
      };
      expect(overview2.registry.some((i) => i.symbol === 'XAGUSD')).toBe(true);
      expect(overview2.assetClassCapsUsd.PRECIOUS_METALS).toBe(2_000_000);
      expect(overview2.proposals.find((p) => p.proposalId === proposalId)?.status).toBe('APPROVED_PAPER');
    } finally {
      await new Promise<void>((resolve) => server2.close(() => resolve()));
    }
  });
});
