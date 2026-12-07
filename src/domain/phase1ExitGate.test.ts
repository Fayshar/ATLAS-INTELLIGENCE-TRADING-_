import crypto from 'crypto';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { checkAllDomainPurity } from '../../scripts/check_domain_purity.ts';
import { parseCsvBars, runDeterministicCsvReplay } from '../../scripts/replayRunner.ts';
import {
  decryptWithEnvelope,
  encryptWithEnvelope,
  rotateEnvelopeKek,
} from '../lib/cryptoEnvelope.ts';
import {
  ExecutionGatewayVerifier,
  RiskGuardianSigner,
  generateRiskSigningKeyPair,
} from '../lib/riskSigningAuthority.ts';
import {
  CANONICAL_SPEC_ROLES,
  enforceSeparationOfDuties,
  hasPermission,
  validateTenantScope,
} from './authSecurity.ts';
import {
  beginKillSwitchRecoveryFsm,
  completeKillSwitchRecoveryFsm,
  createInitialKillSwitchSnapshot,
  isKillSwitchBlockingNewEntries,
  triggerKillSwitchFsm,
} from './killSwitchFsm.ts';
import {
  evaluateTickIngestion,
  filterClosedMarketBars,
  isClosedBar,
} from './marketInfrastructure.ts';
import {
  ALLOWED_ORDER_TRANSITIONS_12,
  type ExecutionOrderState12,
  TERMINAL_ORDER_STATES_12,
  createOrderFsmRecord,
  transitionOrderState,
} from './orderLifecycleFsm.ts';
import { DEFAULT_PAPER_RISK_LIMITS, createSeededPaperState, markPositionsAndComputeRisk } from './paperTradingEngine.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import {
  evaluateRiskAuthorizationPipeline,
  revokeAuthorizationToken,
  verifyAndConsumeAuthorizationToken,
} from './riskAuthorization.ts';

describe('Phase 1 Exit Gate — Pure Domain, Crypto Spine, FSMs & Replay', () => {
  it('passes pure-domain TypeScript AST isolation check across all src/domain/*.ts files', () => {
    const violations = checkAllDomainPurity(path.resolve(process.cwd(), 'src/domain'));
    expect(violations).toEqual([]);
  });

  it('enforces AES-256-GCM envelope encryption with strict AAD binding and KEK rotation', () => {
    const kekV1 = crypto.randomBytes(32).toString('hex');
    const kekV2 = crypto.randomBytes(32).toString('hex');
    const aad = { orgId: 'org-atlas-primary', providerId: 'ALPACA', keyVersion: '1' };

    const envelope = encryptWithEnvelope('PK_LIVE_SECRET_9991', aad, { masterKekHex: kekV1 });
    expect(envelope.alg).toBe('AES-256-GCM');
    expect(decryptWithEnvelope(envelope, aad, { masterKekHex: kekV1 })).toBe('PK_LIVE_SECRET_9991');

    // Tampered AAD or wrong orgId must fail authentication tag verification
    expect(() =>
      decryptWithEnvelope(
        envelope,
        { orgId: 'org-other-tenant', providerId: 'ALPACA', keyVersion: '1' },
        { masterKekHex: kekV1 }
      )
    ).toThrow();

    // Tampered ciphertext must fail authentication tag verification
    const tampered = { ...envelope, ciphertextB64: Buffer.from('corrupted-payload').toString('base64') };
    expect(() => decryptWithEnvelope(tampered, aad, { masterKekHex: kekV1 })).toThrow();

    // Rotate KEK cleanly without exposing secret
    const rotated = rotateEnvelopeKek(envelope, aad, kekV1, kekV2, '2');
    expect(rotated.keyVersion).toBe('2');
    expect(() =>
      decryptWithEnvelope(rotated, { ...aad, keyVersion: '2' }, { masterKekHex: kekV1 })
    ).toThrow();
    expect(
      decryptWithEnvelope(
        rotated,
        { orgId: 'org-atlas-primary', providerId: 'ALPACA', keyVersion: '2' },
        { masterKekHex: kekV2 }
      )
    ).toBe('PK_LIVE_SECRET_9991');
  });

  it('enforces ECDSA P-256 asymmetric Risk Grant signing, 96-bit nonce anti-replay, forgery rejection, and revocation', () => {
    const keyPair = generateRiskSigningKeyPair('rsk-test-p256');
    const signer = new RiskGuardianSigner(keyPair);
    // Execution Gateway receives ONLY public key PEM — cannot mint tokens
    const gateway = new ExecutionGatewayVerifier(keyPair.publicKeyPem);

    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { snapshot } = markPositionsAndComputeRisk(lots, INITIAL_ASSETS, DEFAULT_PAPER_RISK_LIMITS, 5_000_000);

    const decision = evaluateRiskAuthorizationPipeline({
      orgId: 'org-atlas-primary',
      actorId: 'usr-trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.25,
      price: 88640,
      portfolioSnapshot: snapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nonce: signer.issueNonce(),
      signer: (fields) => signer.sign(fields),
    });

    expect(decision.authorized).toBe(true);
    expect(decision.grantState).toBe('GRANTED');
    expect(decision.authorization?.signatureAlg).toBe('ECDSA-P256-SHA256');
    expect((decision.authorization?.nonce.length ?? 0)).toBeGreaterThanOrEqual(16);

    const token = decision.authorization!;

    // Parameter forgery must fail ECDSA verification
    const forgedToken = { ...token, quantity: 500 };
    const forgedRes = verifyAndConsumeAuthorizationToken({
      token: forgedToken,
      symbol: 'BTC/USD',
      side: 'BUY',
      quantity: 500,
      requireAsymmetricSig: true,
      verifier: (f, s) => gateway.verifySignature(f, s),
      isNonceUsed: (n) => gateway.isNonceUsed(n),
      onConsumeNonce: (n) => {
        gateway.consumeNonce(n);
      },
    });
    expect(forgedRes.valid).toBe(false);

    // Valid consumption succeeds once and records nonce
    const okRes = verifyAndConsumeAuthorizationToken({
      token,
      symbol: 'BTC/USD',
      side: 'BUY',
      quantity: 0.25,
      requireAsymmetricSig: true,
      verifier: (f, s) => gateway.verifySignature(f, s),
      isNonceUsed: (n) => gateway.isNonceUsed(n),
      onConsumeNonce: (n) => {
        gateway.consumeNonce(n);
      },
    });
    expect(okRes.valid).toBe(true);
    expect(token.grantState).toBe('CONSUMED');

    // Second use (replay) fails both FSM state & nonce check
    const replayRes = verifyAndConsumeAuthorizationToken({
      token: { ...token, consumed: false, grantState: 'GRANTED' },
      symbol: 'BTC/USD',
      side: 'BUY',
      quantity: 0.25,
      requireAsymmetricSig: true,
      verifier: (f, s) => gateway.verifySignature(f, s),
      isNonceUsed: (n) => gateway.isNonceUsed(n),
    });
    expect(replayRes.valid).toBe(false);
    expect(replayRes.reason).toContain('nonce replay');

    // Revoking an unused token blocks subsequent consumption
    const secondGrant = evaluateRiskAuthorizationPipeline({
      actorId: 'usr-trader-1',
      actorRole: 'TRADER',
      actorHasExecutePermission: true,
      symbol: 'ETH/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 1,
      price: 3380,
      portfolioSnapshot: snapshot,
      limits: DEFAULT_PAPER_RISK_LIMITS,
      killSwitchActive: false,
      existingPositionQty: 0,
      nonce: signer.issueNonce(),
      signer: (fields) => signer.sign(fields),
    }).authorization!;
    expect(revokeAuthorizationToken(secondGrant, 'Kill switch triggered')).toBe(true);
    const afterRevoke = verifyAndConsumeAuthorizationToken({
      token: secondGrant,
      symbol: 'ETH/USD',
      side: 'BUY',
      quantity: 1,
      requireAsymmetricSig: true,
      verifier: (f, s) => gateway.verifySignature(f, s),
    });
    expect(afterRevoke.valid).toBe(false);
    expect(afterRevoke.reason).toContain('REVOKED');
  });

  it('enforces 12-state Order FSM transitions, terminal locks, and ZERO blind retries on UNKNOWN', () => {
    const all12States = Object.keys(ALLOWED_ORDER_TRANSITIONS_12) as ExecutionOrderState12[];
    expect(all12States).toHaveLength(12);

    // Every terminal state has zero outbound transitions
    for (const term of TERMINAL_ORDER_STATES_12) {
      expect(ALLOWED_ORDER_TRANSITIONS_12[term]).toEqual([]);
      const dummy = {
        ...createOrderFsmRecord({ orderId: `ORD-${term}`, symbol: 'BTC/USD', orderedQty: 1, nowIso: '2026-01-01T00:00:00Z' }),
        state: term,
      };
      for (const candidate of all12States) {
        const res = transitionOrderState(dummy, candidate, {
          reason: 'Illegal post-terminal test',
          nowIso: '2026-01-01T00:00:01Z',
        });
        expect(res.ok).toBe(false);
        expect(res.errorCode).toBe('TERMINAL_STATE_LOCKED');
      }
    }

    // Timeout -> UNKNOWN halts symbol & forbids blind retry
    let ord = createOrderFsmRecord({
      orderId: 'ORD-TIMEOUT-1',
      symbol: 'BTC/USD',
      orderedQty: 2,
      nowIso: '2026-01-01T00:00:00Z',
    });
    ord = transitionOrderState(ord, 'PENDING_SUBMISSION', { reason: 'Gateway signed', nowIso: '2026-01-01T00:00:01Z' }).record;
    ord = transitionOrderState(ord, 'SUBMITTED', { reason: 'Dispatched', nowIso: '2026-01-01T00:00:02Z' }).record;
    ord = transitionOrderState(ord, 'UNKNOWN', { reason: 'Venue ack timeout', nowIso: '2026-01-01T00:00:05Z' }).record;

    expect(ord.haltNewOrdersForSymbol).toBe(true);
    expect(ord.retryBlocked).toBe(true);

    const blindRetry = transitionOrderState(ord, 'SUBMITTED', { reason: 'Blind retry attempt', nowIso: '2026-01-01T00:00:06Z' });
    expect(blindRetry.ok).toBe(false);
    expect(blindRetry.errorCode).toBe('UNKNOWN_BLIND_RETRY_BLOCKED');

    const unverifiedAck = transitionOrderState(ord, 'ACKNOWLEDGED', { reason: 'Unverified guess', nowIso: '2026-01-01T00:00:07Z' });
    expect(unverifiedAck.ok).toBe(false);
    expect(unverifiedAck.errorCode).toBe('RECONCILIATION_PROOF_REQUIRED');

    const reconciled = transitionOrderState(ord, 'RECONCILIATION_REQUIRED', {
      reason: 'Scheduled venue poll',
      nowIso: '2026-01-01T00:00:08Z',
    }).record;
    const cleared = transitionOrderState(reconciled, 'FILLED', {
      reason: 'Venue open-order query confirmed full fill',
      nowIso: '2026-01-01T00:00:09Z',
      filledQty: 2,
      reconciledByVenueQuery: true,
    });
    expect(cleared.ok).toBe(true);
    expect(cleared.record.haltNewOrdersForSymbol).toBe(false);
    expect(cleared.record.filledQty).toBe(2);
  });

  it('enforces 3-state Kill-Switch FSM non-destructive preservation and MFA+reconciliation recovery', () => {
    const init = createInitialKillSwitchSnapshot();
    expect(init.state).toBe('ARMED');
    expect(isKillSwitchBlockingNewEntries(init)).toBe(false);

    const triggered = triggerKillSwitchFsm(init, {
      actor: 'risk@atlas.local',
      reason: 'Daily loss breach drill',
      nowIso: '2026-01-01T01:00:00Z',
      existingWorkingOrderIds: ['ORD-REST-1', 'ORD-REST-2'],
      activeUnconsumedAuthIds: ['AUTH-101'],
    });
    expect(triggered.state).toBe('TRIGGERED');
    expect(triggered.preservedWorkingOrderIds).toEqual(['ORD-REST-1', 'ORD-REST-2']);
    expect(triggered.revokedAuthorizationIds).toEqual(['AUTH-101']);
    expect(isKillSwitchBlockingNewEntries(triggered)).toBe(true);

    // Fails without MFA
    const noMfa = completeKillSwitchRecoveryFsm(triggered, {
      actor: 'risk@atlas.local',
      reason: 'Reset without MFA',
      mfaVerified: false,
      reconciliationVerified: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      nowIso: '2026-01-01T01:02:00Z',
    });
    expect(noMfa.ok).toBe(false);
    expect(noMfa.errorCode).toBe('MFA_STEP_UP_REQUIRED');

    // Moves to RECOVERY_REQUIRED
    const rec = beginKillSwitchRecoveryFsm(triggered, {
      actor: 'risk@atlas.local',
      reason: 'Reconciliation check',
      reconciliationVerified: true,
      nowIso: '2026-01-01T01:03:00Z',
    });
    expect(rec.ok).toBe(true);
    expect(rec.snapshot.state).toBe('RECOVERY_REQUIRED');

    // Blocked if open drift > 0
    const withDrift = completeKillSwitchRecoveryFsm(rec.snapshot, {
      actor: 'risk@atlas.local',
      reason: 'Reset while drift remains',
      mfaVerified: true,
      reconciliationVerified: true,
      openDriftCount: 1,
      uncertainSymbolsCount: 0,
      nowIso: '2026-01-01T01:04:00Z',
    });
    expect(withDrift.ok).toBe(false);
    expect(withDrift.errorCode).toBe('OPEN_DRIFT_OR_UNCERTAIN_SYMBOLS');

    // Succeeds when MFA & reconciliation clean
    const rearmed = completeKillSwitchRecoveryFsm(rec.snapshot, {
      actor: 'risk@atlas.local',
      reason: 'Operator MFA + reconciliation verified',
      mfaVerified: true,
      reconciliationVerified: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      nowIso: '2026-01-01T01:05:00Z',
    });
    expect(rearmed.ok).toBe(true);
    expect(rearmed.snapshot.state).toBe('ARMED');
  });

  it('validates 7-role RBAC matrix, separation of duties, and multi-tenant org isolation', () => {
    expect(CANONICAL_SPEC_ROLES).toEqual([
      'OWNER',
      'MASTER_ADMIN',
      'ADMIN',
      'TRADER',
      'RESEARCHER',
      'VIEWER',
      'SYSTEM_AGENT',
    ]);
    expect(hasPermission('VIEWER', 'ORDER_EXECUTE')).toBe(false);
    expect(hasPermission('RESEARCHER', 'STRATEGY_BACKTEST')).toBe(true);
    expect(hasPermission('SYSTEM_AGENT', 'RISK_KILL_SWITCH_TRIGGER')).toBe(true);
    expect(hasPermission('MASTER_ADMIN', 'MAS_AUTONOMY_PROMOTE')).toBe(true);

    const sodBlocked = enforceSeparationOfDuties({
      creatorId: 'usr-admin-1',
      approverId: 'usr-admin-1',
      action: 'DEPLOY_LIVE',
      approverRole: 'ADMIN',
    });
    expect(sodBlocked.allowed).toBe(false);

    const tenantDenied = validateTenantScope({
      actorOrgId: 'org-alpha',
      resourceOrgId: 'org-beta',
      actorRole: 'TRADER',
    });
    expect(tenantDenied.allowed).toBe(false);

    const ownerCrossOrg = validateTenantScope({
      actorOrgId: 'org-root',
      resourceOrgId: 'org-beta',
      actorRole: 'OWNER',
    });
    expect(ownerCrossOrg.allowed).toBe(true);
  });

  it('enforces dual timestamps, closed-bar lookahead prevention, and deterministic --mode REPLAY hashes', () => {
    const tEval = evaluateTickIngestion({
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTC/USD',
      rawPrice: 88640,
      rawQuantity: 1,
      referencePrice: 88600,
      collarBps: 150,
      sequence: 10,
      lastSequence: 9,
      latencyMs: 45,
      maxStaleMs: 500,
      observedAtIso: '2026-01-01T10:00:00.000Z',
      receivedAtIso: '2026-01-01T10:00:00.045Z',
    });
    expect(tEval.accepted).toBe(true);
    expect(tEval.observedAtIso).toBe('2026-01-01T10:00:00.000Z');
    expect(tEval.receivedAtIso).toBe('2026-01-01T10:00:00.045Z');
    expect(tEval.ingestionSkewMs).toBe(45);

    const barStart = Date.parse('2026-01-01T10:00:00.000Z');
    expect(isClosedBar(barStart, '1M', barStart + 30_000)).toBe(false);
    expect(isClosedBar(barStart, '1M', barStart + 60_000)).toBe(true);

    const filtered = filterClosedMarketBars(
      [
        { barStartEpochMs: barStart, open: 99, high: 101, low: 98, close: 100, volume: 10 },
        { barStartEpochMs: barStart + 60_000, open: 100, high: 102, low: 99, close: 101, volume: 12 },
      ],
      '1M',
      barStart + 90_000
    );
    expect(filtered.closedBars).toHaveLength(1);
    expect(filtered.droppedOpenBarsCount).toBe(1);
    expect(filtered.closedBars[0].close).toBe(100);

    const b0 = barStart;
    const b1 = barStart + 60_000;
    const b2 = barStart + 120_000;
    const csvSample = [
      'bar_start_ms,symbol,venue,sequence,open,high,low,close,volume',
      `${b0},BTC/USD,BINANCE_INST,1,88000,88200,87950,88150,120`,
      `${b1},BTC/USD,BINANCE_INST,2,88150,88400,88100,88320,95`,
      `${b2},BTC/USD,BINANCE_INST,3,88320,88350,88050,88100,110`,
    ].join('\n');

    const rows = parseCsvBars(csvSample);
    const asOfEpochMs = b2 + 60_000;
    const runA = runDeterministicCsvReplay({ rows, timeframe: '1M', asOfEpochMs });
    const runB = runDeterministicCsvReplay({ rows, timeframe: '1M', asOfEpochMs });
    expect(runA.mode).toBe('REPLAY');
    expect(runA.closedBarsCount).toBe(3);
    expect(runA.droppedOpenBarsCount).toBe(0);
    expect(runA.reproducibilityDigest).toBe(runB.reproducibilityDigest);
  });
});
