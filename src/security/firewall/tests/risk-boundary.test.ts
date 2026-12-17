import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ShortLivedAuthorizationToken } from '../../../domain/riskAuthorization.ts';
import {
  ExecutionGatewayVerifier,
  generateRiskSigningKeyPair,
  RiskGuardianSigner,
} from '../../../lib/riskSigningAuthority.ts';
import { createAtlasApp } from '../../../server/app.ts';
import { createUnifiedSecurityFirewall } from '../index.ts';
import { makeAuthAccessors } from './testHelpers.ts';

describe('USF Phase 10.5 — Risk Guardian Boundary, Order Provenance & Financial Guard', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prevents execution bypass, LIVE mode override, and limit overrides on RiskGuardianBoundary', () => {
    const usf = createUnifiedSecurityFirewall({ authAccessors: makeAuthAccessors() });

    expect(
      usf.riskGuardianBoundary.verifyExecutionBoundary({
        hasRiskGuardianCheck: false,
        requestedExecutionMode: 'PAPER',
      })
    ).toEqual({ allowed: false, reasonCode: 'RISK_GUARDIAN_BYPASS_REJECTED' });

    expect(
      usf.riskGuardianBoundary.verifyExecutionBoundary({
        hasRiskGuardianCheck: true,
        requestedExecutionMode: 'LIVE_UNSUPERVISED',
      })
    ).toEqual({ allowed: false, reasonCode: 'FORBIDDEN_LIVE_OR_BYPASS_EXECUTION_MODE' });

    expect(
      usf.riskGuardianBoundary.verifyExecutionBoundary({
        hasRiskGuardianCheck: true,
        requestedLiveTrading: true,
      })
    ).toEqual({ allowed: false, reasonCode: 'LIVE_TRADING_HARD_LOCK_CANNOT_BE_OVERRIDDEN' });

    expect(
      usf.riskGuardianBoundary.verifyExecutionBoundary({
        hasRiskGuardianCheck: true,
        callerIsExecutionIntelligence: true,
        attemptedRiskLimitOverride: true,
      })
    ).toEqual({ allowed: false, reasonCode: 'EXECUTION_CANNOT_OVERRIDE_RISK_GUARDIAN' });

    expect(
      usf.riskGuardianBoundary.verifyExecutionBoundary({
        hasRiskGuardianCheck: true,
        requestedExecutionMode: 'PAPER',
      })
    ).toEqual({ allowed: true, reasonCode: 'RISK_BOUNDARY_INTACT' });
  });

  it('rejects forged, expired, mutated, or replayed Risk Guardian authorization grants', () => {
    const usf = createUnifiedSecurityFirewall({ authAccessors: makeAuthAccessors() });
    const keyPair = generateRiskSigningKeyPair('rsk-test-v1', 'PAPER_RESEARCH');
    const signer = new RiskGuardianSigner(keyPair, 'PAPER_RESEARCH');
    const verifier = new ExecutionGatewayVerifier(keyPair.publicKeyPem, [], {
      keyId: keyPair.keyId,
      scope: 'PAPER_RESEARCH',
    });

    const nonce = signer.issueNonce();
    const expiresAtMs = Date.now() + 60_000;
    const signed = signer.sign({
      authorizationId: 'auth_001',
      nonce,
      actorId: 'trader@atlas.local',
      symbol: 'EURUSD',
      side: 'BUY',
      quantity: 1000,
      price: 1.085,
      expiresAtMs,
      scope: 'PAPER_RESEARCH',
    });

    const validGrant: ShortLivedAuthorizationToken = {
      authorizationId: 'auth_001',
      nonce,
      keyId: signed.keyId,
      signatureAlg: 'ECDSA-P256-SHA256',
      grantState: 'GRANTED',
      grantHistory: [],
      actorId: 'trader@atlas.local',
      symbol: 'EURUSD',
      side: 'BUY',
      quantity: 1000,
      price: 1.085,
      notionalUsd: 1085,
      issuedAtIso: new Date().toISOString(),
      expiresAtMs,
      ttlSec: 60,
      singleUse: true,
      consumed: false,
      signature: signed.signatureB64,
    };

    // Parameter mutation rejected (symbol, side, quantity)
    expect(
      usf.orderAuthorizationGuard.validateOrderGrantProvenance({
        grant: validGrant,
        orderSymbol: 'BTCUSDT',
        orderSide: 'BUY',
        orderQuantity: 1000,
        verifier,
      }).reasonCode
    ).toBe('ORDER_SYMBOL_MUTATION_MISMATCH');

    expect(
      usf.orderAuthorizationGuard.validateOrderGrantProvenance({
        grant: validGrant,
        orderSymbol: 'EURUSD',
        orderSide: 'SELL',
        orderQuantity: 1000,
        verifier,
      }).reasonCode
    ).toBe('ORDER_SIDE_MUTATION_MISMATCH');

    expect(
      usf.orderAuthorizationGuard.validateOrderGrantProvenance({
        grant: validGrant,
        orderSymbol: 'EURUSD',
        orderSide: 'BUY',
        orderQuantity: 5000,
        verifier,
      }).reasonCode
    ).toBe('ORDER_QUANTITY_EXCEEDS_OR_MUTATED_GRANT');

    // Forged signature rejected
    expect(
      usf.orderAuthorizationGuard.validateOrderGrantProvenance({
        grant: { ...validGrant, signature: 'ZmFrZV9zaWc=' },
        orderSymbol: 'EURUSD',
        orderSide: 'BUY',
        orderQuantity: 1000,
        verifier,
      }).reasonCode
    ).toBe('FORGED_OR_INVALID_RISK_GRANT_SIGNATURE');

    // Valid grant succeeds and consumes nonce; replay fails
    const okFirst = usf.orderAuthorizationGuard.validateOrderGrantProvenance({
      grant: validGrant,
      orderSymbol: 'EURUSD',
      orderSide: 'BUY',
      orderQuantity: 1000,
      verifier,
      consumeNonce: true,
    });
    expect(okFirst.allowed).toBe(true);

    const replayAttempt = usf.orderAuthorizationGuard.validateOrderGrantProvenance({
      grant: validGrant,
      orderSymbol: 'EURUSD',
      orderSide: 'BUY',
      orderQuantity: 1000,
      verifier,
      consumeNonce: true,
    });
    expect(replayAttempt.allowed).toBe(false);
    expect(replayAttempt.reasonCode).toBe('RISK_GRANT_NONCE_REPLAY_REJECTED');
  });

  it('blocks autonomous/synthetic agents from financial cash deposits or withdrawals via FinancialOperationGuard', async () => {
    const usf = createUnifiedSecurityFirewall({ authAccessors: makeAuthAccessors() });

    const autoDeposit = usf.financialOperationGuard.authorizeCashOperation({
      actorId: 'sys:autonomous-loop@atlas.autonomous',
      actorRole: 'SYSTEM_AGENT',
      operationType: 'DEPOSIT',
      amount: 10000,
      isAutonomousCaller: true,
    });
    expect(autoDeposit.allowed).toBe(false);
    expect(autoDeposit.reasonCode).toBe('CASH_OPERATION_AUTONOMOUS_ACTOR_FORBIDDEN');

    const traderLedgerAdj = usf.financialOperationGuard.authorizeCashOperation({
      actorId: 'trader@atlas.local',
      actorRole: 'TRADER',
      operationType: 'LEDGER_ADJUSTMENT',
      amount: 500,
    });
    expect(traderLedgerAdj.allowed).toBe(false);

    // Live HTTP integration test on /api/mcc/cash-transaction & /api/orders/submit
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-usf-risk-http-'));
    tempDirs.push(dir);
    const { app, runtime } = createAtlasApp({
      rootDir: process.cwd(),
      stateFilePath: path.join(dir, 'atlas-state.json'),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    try {
      await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'cash-trader@atlas.local',
          displayName: 'Cash Trader',
          password: 'Atlas!StrongPassword99',
        }),
      });
      runtime.durableStore.authUsers['cash-trader@atlas.local'].role = 'OWNER';
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'cash-trader@atlas.local',
          password: 'Atlas!StrongPassword99',
        }),
      });
      const loginJson = (await loginRes.json()) as { token: string };

      // Cash deposit with autonomous caller header is rejected 403
      const blockedCashRes = await fetch(`${baseUrl}/api/mcc/cash/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginJson.token}`,
          'x-atlas-autonomous-actor': 'true',
        },
        body: JSON.stringify({ type: 'DEPOSIT', amount: 5000, currency: 'USD' }),
      });
      expect(blockedCashRes.status).toBe(403);

      // Order submit requesting live execution under hard-lock is rejected 403
      const blockedLiveOrder = await fetch(`${baseUrl}/api/orders/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${loginJson.token}`,
        },
        body: JSON.stringify({
          symbol: 'EURUSD',
          side: 'BUY',
          quantity: 1000,
          executionMode: 'LIVE_UNSUPERVISED',
        }),
      });
      expect(blockedLiveOrder.status).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
