import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { ROLE_DISPLAY_LABELS, type OperatorRole } from '../domain/authSecurity.ts';
import { hashPassword, signAtlasJwt } from '../lib/serverAuth.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-auflcge-e2e-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

async function startTestServer(app: ReturnType<typeof createAtlasApp>['app']) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function mintTestSessionToken(
  runtime: ReturnType<typeof createAtlasApp>['runtime'],
  role: OperatorRole,
  email: string
): string {
  const uid = `usr-${role.toLowerCase()}`;
  const nowSec = Math.floor(Date.now() / 1000);
  runtime.authAccessors.setUser({
    uid,
    orgId: 'atlas-test-org',
    email,
    displayName: ROLE_DISPLAY_LABELS[role],
    role,
    passwordHash: hashPassword('TestPass123!@#'),
    emailVerified: true,
    mfaEnabled: false,
    mfaSecret: null,
    mfaPendingSecret: null,
    mfaBackupCodeHashes: [],
    createdAtIso: new Date().toISOString(),
    lastLoginIso: new Date().toISOString(),
  });

  return signAtlasJwt(
    {
      kind: 'session',
      sub: uid,
      orgId: 'atlas-test-org',
      email,
      displayName: ROLE_DISPLAY_LABELS[role],
      role,
      emailVerified: true,
      mfaEnabled: false,
      mfaVerified: true,
      iat: nowSec,
      exp: nowSec + 3600,
      jti: `jti-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}`,
    },
    runtime.durableStore.authSigningSecret
  );
}

describe('AUFLCGE Financial-State Integrity E2E (Server HTTP + Durable Restart + Archive)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('exercises full financial lifecycle via HTTP API, enforces RBAC, preserves reconciliation drift truthfully, and survives restart past 55 fills', async () => {
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const srv = await startTestServer(app);

    try {
      const ownerToken = mintTestSessionToken(runtime, 'OWNER', 'owner@atlas.test');
      const traderToken = mintTestSessionToken(runtime, 'TRADER', 'trader@atlas.test');
      const viewerToken = mintTestSessionToken(runtime, 'VIEWER', 'viewer@atlas.test');

      // 1. Clean boot verification: zero fabricated fills, Genesis AUFLCGE opening capital present
      const bootRes = await fetch(`${srv.baseUrl}/api/ledger/auflcge`, {
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      expect(bootRes.status).toBe(200);
      const bootJson = (await bootRes.json()) as {
        summary: { openingCapitalUsd: number; settledCashBalanceUsd: number; entryCount: number; chainValid: boolean };
        reconciliation: { overallStatus: string; completenessPct: number };
      };
      expect(bootJson.summary.openingCapitalUsd).toBe(10_000_000);
      expect(bootJson.summary.settledCashBalanceUsd).toBe(10_000_000);
      expect(bootJson.summary.entryCount).toBe(1);
      expect(bootJson.summary.chainValid).toBe(true);
      expect(bootJson.reconciliation.overallStatus).toBe('VERIFIED_MATCH');
      expect(bootJson.reconciliation.completenessPct).toBe(100);

      // 2. RBAC blocks VIEWER from execution confirm & financing, blocks TRADER from ledger corrections
      const viewerExecBlock = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${viewerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          quantity: 1,
          executedPrice: 90_000,
          brokerExecutionId: 'BE-BLOCKED',
        }),
      });
      expect(viewerExecBlock.status).toBe(403);

      // 3. Broker-confirmed partial open fills + full close with explicit commissions & otherFees
      const exec1Res = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          quantity: 1.5,
          executedPrice: 90_000,
          brokerExecutionId: 'BE-LIVE-SIM-01',
          brokerOrderId: 'BO-1',
          feeUsd: 40,
          otherFeesUsd: 5,
          slippageBps: 1.2,
          isPartialFill: true,
          leavesQty: 0.5,
          idempotencyKey: 'EXEC-IDEMP-01',
        }),
      });
      expect(exec1Res.status).toBe(200);

      // Duplicate broker execution confirmation must deduplicate idempotently
      const exec1DupRes = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          quantity: 1.5,
          executedPrice: 90_000,
          brokerExecutionId: 'BE-LIVE-SIM-01',
          feeUsd: 40,
          idempotencyKey: 'EXEC-IDEMP-01',
        }),
      });
      expect(exec1DupRes.status).toBe(200);
      const exec1DupJson = (await exec1DupRes.json()) as { deduplicated: boolean };
      expect(exec1DupJson.deduplicated).toBe(true);

      const exec2Res = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'BUY',
          quantity: 0.5,
          executedPrice: 90_200,
          brokerExecutionId: 'BE-LIVE-SIM-02',
          brokerOrderId: 'BO-1',
          feeUsd: 15,
          otherFeesUsd: 0,
          isPartialFill: false,
          leavesQty: 0,
          idempotencyKey: 'EXEC-IDEMP-02',
        }),
      });
      expect(exec2Res.status).toBe(200);

      const execCloseRes = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'BTC/USD',
          side: 'SELL',
          quantity: 1.0,
          executedPrice: 92_050,
          brokerExecutionId: 'BE-LIVE-SIM-03',
          feeUsd: 30,
          otherFeesUsd: 2,
          idempotencyKey: 'EXEC-IDEMP-03',
        }),
      });
      expect(execCloseRes.status).toBe(200);
      const execCloseJson = (await execCloseRes.json()) as {
        entry: { entryId: string; grossRealizedPnlUsd: number };
        summary: { grossRealizedPnlUsd: number; totalFeesUsd: number };
      };
      expect(execCloseJson.entry.grossRealizedPnlUsd).toBe(2000);
      expect(execCloseJson.summary.totalFeesUsd).toBe(92);

      // 4. Overnight Wednesday triple-swap FX financing debit
      const finRes = await fetch(`${srv.baseUrl}/api/ledger/financing`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'EUR/USD',
          annualFinancingRatePct: -5.5,
          forceTripleSwap: true,
          financingUsd: -36.5,
          idempotencyKey: 'FIN-SWAP-01',
        }),
      });
      expect(finRes.status).toBe(200);

      // 5. Cash Treasury Deposit (+$50,000 USD) & Withdrawal (-UGX 37,200,000) without distorting trading P&L
      const depRes = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'DEPOSIT',
          currency: 'USD',
          amount: 50_000,
          idempotencyKey: 'CASH-DEP-INTEGRITY-1',
        }),
      });
      expect(depRes.status).toBe(200);

      const wdrRes = await fetch(`${srv.baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'WITHDRAWAL',
          currency: 'UGX',
          amount: 37_200_000,
          idempotencyKey: 'CASH-WDR-INTEGRITY-1',
        }),
      });
      expect(wdrRes.status).toBe(200);

      // 6. Immutable Correction Reversal (TRADER forbidden, OWNER succeeds)
      const traderCorrBlock = await fetch(`${srv.baseUrl}/api/ledger/corrections`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supersedesEntryId: execCloseJson.entry.entryId,
          correctionKind: 'FEE_REBATE_OR_ADJUSTMENT',
          reason: 'Should be blocked for TRADER',
          commissionDeltaUsd: -12,
          idempotencyKey: 'CORR-TRADER-FAIL',
        }),
      });
      expect(traderCorrBlock.status).toBe(403);

      const corrRes = await fetch(`${srv.baseUrl}/api/ledger/corrections`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supersedesEntryId: execCloseJson.entry.entryId,
          correctionKind: 'FEE_REBATE_OR_ADJUSTMENT',
          reason: 'Venue institutional fee tier rebate',
          commissionDeltaUsd: -12,
          idempotencyKey: 'CORR-REBATE-OWNER-1',
        }),
      });
      expect(corrRes.status).toBe(200);

      // 7. Exceed 50-fill RAM window to verify un-truncated AUFLCGE ledger + JSONL archival
      for (let i = 0; i < 55; i++) {
        const microRes = await fetch(`${srv.baseUrl}/api/ledger/executions/confirm`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${traderToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: 'ETH/USD',
            side: i % 2 === 0 ? 'BUY' : 'SELL',
            quantity: 0.1,
            executedPrice: 3_000,
            brokerExecutionId: `BE-BURST-${i + 1}`,
            feeUsd: 0.5,
            idempotencyKey: `EXEC-BURST-${i + 1}`,
          }),
        });
        expect(microRes.status).toBe(200);
      }

      // 8. Check 3-way reconciliation WITH a matching statement vs drifted statement
      const preReconState = await fetch(`${srv.baseUrl}/api/ledger/auflcge`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      const preJson = (await preReconState.json()) as {
        summary: {
          settledCashBalanceUsd: number;
          unrealizedMtmUsd: number;
          equityUsd: number;
          grossRealizedPnlUsd: number;
          totalFeesUsd: number;
          netFinancingUsd: number;
          brokerConfirmedFillsCount: number;
          correctionsCount: number;
          chainValid: boolean;
        };
        reconciliation: { overallStatus: string; completenessPct: number };
      };
      expect(preJson.summary.chainValid).toBe(true);
      expect(preJson.summary.brokerConfirmedFillsCount).toBe(58);
      expect(preJson.summary.correctionsCount).toBe(1);
      expect(preJson.summary.grossRealizedPnlUsd).toBe(2000);
      // 92 fees initial - 12 rebate + 55 * 0.50 fees = 107.50
      expect(preJson.summary.totalFeesUsd).toBeCloseTo(107.5, 2);
      expect(preJson.summary.netFinancingUsd).toBeCloseTo(-36.5, 2);
      expect(preJson.reconciliation.overallStatus).toBe('VERIFIED_MATCH');
      expect(preJson.summary.settledCashBalanceUsd + preJson.summary.unrealizedMtmUsd).toBeCloseTo(
        preJson.summary.equityUsd,
        2
      );

      // Submit drifted external broker statement -> must NOT blindly clear drift
      const driftedReconRes = await fetch(`${srv.baseUrl}/api/ledger/reconcile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalStatement: {
            statementId: 'STMT-DRIFT-CHECK',
            adapterId: 'BINANCE_INST',
            asOfUtc: new Date().toISOString(),
            reportedCashBalanceUsd: preJson.summary.settledCashBalanceUsd - 150,
            reportedRealizedPnlUsd: 2000,
            reportedUnrealizedPnlUsd: preJson.summary.unrealizedMtmUsd,
            reportedFeesUsd: preJson.summary.totalFeesUsd,
            reportedFinancingUsd: preJson.summary.netFinancingUsd,
            reportedPositions: [
              { symbol: 'BTC/USD', quantity: 0.9 },
              { symbol: 'ETH/USD', quantity: 0.1 },
            ],
            confirmedExecutionIds: ['BE-LIVE-SIM-01'],
          },
        }),
      });
      expect(driftedReconRes.status).toBe(200);
      const driftedJson = (await driftedReconRes.json()) as {
        reconciliationReport: { overallStatus: string; openDriftCount: number; positionVariances: Array<{ symbol: string; deltaQty: number; status: string }> };
      };
      expect(driftedJson.reconciliationReport.overallStatus).toBe('VARIANCE_OPEN');
      expect(driftedJson.reconciliationReport.openDriftCount).toBeGreaterThan(0);
      const btcVar = driftedJson.reconciliationReport.positionVariances.find((v) => v.symbol === 'BTC/USD');
      expect(btcVar?.status).toBe('OPEN');
      expect(btcVar?.deltaQty).toBeCloseTo(0.1, 4);

      // Clear statement override -> internal 3-way conservation still 100% VERIFIED_MATCH
      await fetch(`${srv.baseUrl}/api/ledger/reconcile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalStatement: null }),
      });

      // 9. Verify URA tax ledger + MCC projection + Ledger Archive summary
      const [uraRes, mccRes, archRes] = await Promise.all([
        fetch(`${srv.baseUrl}/api/ura/ledger`, { headers: { Authorization: `Bearer ${ownerToken}` } }),
        fetch(`${srv.baseUrl}/api/mcc/projection`, { headers: { Authorization: `Bearer ${ownerToken}` } }),
        fetch(`${srv.baseUrl}/api/ledger/archive/summary`, { headers: { Authorization: `Bearer ${ownerToken}` } }),
      ]);
      expect(uraRes.status).toBe(200);
      expect(mccRes.status).toBe(200);
      expect(archRes.status).toBe(200);

      const uraJson = (await uraRes.json()) as { summary: { totalFundingAndSwapUsd: number; totalCommissionUsd: number } };
      expect(uraJson.summary.totalFundingAndSwapUsd).toBeCloseTo(-36.5, 2);
      expect(uraJson.summary.totalCommissionUsd).toBeCloseTo(107.5, 2);

      const mccJson = (await mccRes.json()) as {
        projection: {
          financialLedger: {
            consolidated: { balance: { usd: number }; equity: { usd: number }; reconciliationStatus: string };
            auflcge?: { summary: { settledCashBalanceUsd: number; chainValid: boolean }; reconciliation: { overallStatus: string } };
          };
        };
      };
      expect(mccJson.projection.financialLedger.auflcge?.summary.chainValid).toBe(true);
      expect(mccJson.projection.financialLedger.auflcge?.reconciliation.overallStatus).toBe('VERIFIED_MATCH');
      expect(mccJson.projection.financialLedger.consolidated.balance.usd).toBeCloseTo(
        preJson.summary.settledCashBalanceUsd,
        2
      );
      expect(mccJson.projection.financialLedger.consolidated.reconciliationStatus).toBe('RECONCILED');

      const archJson = (await archRes.json()) as { countsByKind: Record<string, number> };
      expect(archJson.countsByKind['AUFLCGE_JOURNAL']).toBeGreaterThanOrEqual(62);
      expect(archJson.countsByKind['FILL']).toBeGreaterThanOrEqual(58);
      expect(archJson.countsByKind['RECONCILIATION_SNAPSHOT']).toBeGreaterThanOrEqual(2);
    } finally {
      await srv.close();
    }

    // 10. Reboot fresh Express app against the same durable state file & confirm 100% continuity
    const rebooted = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const rebootState = rebooted.runtime.getAuflcgeStatePayload();
    expect(rebootState.summary.chainValid).toBe(true);
    expect(rebootState.summary.brokerConfirmedFillsCount).toBe(58);
    expect(rebootState.summary.totalFeesUsd).toBeCloseTo(107.5, 2);
    expect(rebootState.summary.netFinancingUsd).toBeCloseTo(-36.5, 2);
    expect(rebootState.reconciliation.overallStatus).toBe('VERIFIED_MATCH');
  });
});
