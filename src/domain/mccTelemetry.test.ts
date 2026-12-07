import { describe, expect, it } from 'vitest';
import {
  buildFinancialLedgerProjection,
  buildMccEventEnvelope,
  computeWithdrawableCashUsd,
  evaluateCalibrationGate,
  evaluateMacroCalendarAndShockGuard,
  formatDualTimestamps,
  MCC_EVENT_SCHEMA_REGISTRY,
  validateAndComputeCashTransaction,
  validateEventAgainstRegistry,
  verifyEventHashChain,
} from './mccTelemetry.ts';
import { DEFAULT_PAPER_RISK_LIMITS, INITIAL_PAPER_CAPITAL_USD, createSeededPaperState, markPositionsAndComputeRisk } from './paperTradingEngine.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import type { AtlasEventEnvelope } from './eventOutboxCatalog.ts';

describe('ATLAS-MCC-EDT-001 Pure Domain Telemetry Suite', () => {
  it('covers all 10 event domains in MCC_EVENT_SCHEMA_REGISTRY and validates required payload fields', () => {
    const domains = new Set(Object.values(MCC_EVENT_SCHEMA_REGISTRY).map((s) => s.domain));
    expect(Array.from(domains).sort()).toEqual([
      'AACI',
      'DATA',
      'FINANCIAL_LEDGER',
      'MARKET_RELATIONSHIPS',
      'MARKET_STATE',
      'MATHEMATICAL_INTELLIGENCE',
      'RESEARCH_LAB',
      'RISK_GUARDIAN',
      'SHADOW_OMS',
      'STRATEGY_INTELLIGENCE',
    ]);

    const okCheck = validateEventAgainstRegistry('TickNormalized', { symbol: 'BTC/USD', priceUsd: 88000 });
    expect(okCheck.valid).toBe(true);
    expect(okCheck.domain).toBe('DATA');

    const badCheck = validateEventAgainstRegistry('TickNormalized', { symbol: 'BTC/USD' });
    expect(badCheck.valid).toBe(false);
    expect(badCheck.missingKeys).toContain('priceUsd');
  });

  it('builds SHA-256 chained Common Event Envelopes with dual UTC and Africa/Kampala EAT timestamps and detects tampering', () => {
    const dual = formatDualTimestamps(Date.UTC(2026, 10, 23, 12, 0, 0, 123));
    expect(dual.utcIso).toBe('2026-11-23T12:00:00.123Z');
    expect(dual.eatIso).toBe('2026-11-23T15:00:00.123+03:00');

    const e1 = buildMccEventEnvelope({
      eventId: 'EVT-1',
      eventType: 'TickNormalized',
      sequenceNumber: 1,
      producerModule: 'MARKET_DATA_PIPELINE',
      aggregateType: 'MARKET',
      aggregateId: 'BTC/USD',
      correlationId: 'CORR-1',
      operatingMode: 'PAPER',
      payload: { symbol: 'BTC/USD', priceUsd: 88100 },
    });

    const e2 = buildMccEventEnvelope({
      eventId: 'EVT-2',
      eventType: 'RegimeUpdated',
      sequenceNumber: 2,
      producerModule: 'ARATE_ENGINE',
      aggregateType: 'MARKET',
      aggregateId: 'BTC/USD',
      correlationId: 'CORR-1',
      operatingMode: 'PAPER',
      previousEventHash: e1.eventHash,
      payload: { symbol: 'BTC/USD', regime: 'TRENDING_UP' },
    });

    const validRes = verifyEventHashChain([e1, e2]);
    expect(validRes.valid).toBe(true);
    expect(validRes.checkedCount).toBe(2);

    // Mutate payload to simulate silent rewrite / tampering
    const tampered: AtlasEventEnvelope = {
      ...e2,
      payload: { symbol: 'BTC/USD', regime: 'MEAN_REVERTING' },
    };
    const tamperRes = verifyEventHashChain([e1, tampered]);
    expect(tamperRes.valid).toBe(false);
    expect(tamperRes.brokenAtEventId).toBe('EVT-2');
  });

  it('enforces strict calibration gate (ECE <= 0.05 and N >= 30) and never emits fake probabilities when uncalibrated', () => {
    const failSample = evaluateCalibrationGate({ ece: 0.02, brierScore: 0.1, logLoss: 0.4, sampleSize: 12 });
    expect(failSample.calibrationGatePassed).toBe(false);
    expect(failSample.warningReason).toContain('sample size');

    const failEce = evaluateCalibrationGate({ ece: 0.082, brierScore: 0.22, logLoss: 0.65, sampleSize: 80 });
    expect(failEce.calibrationGatePassed).toBe(false);
    expect(failEce.warningReason).toContain('Calibration drift');

    const pass = evaluateCalibrationGate({ ece: 0.032, brierScore: 0.14, logLoss: 0.48, sampleSize: 45 });
    expect(pass.calibrationGatePassed).toBe(true);
    expect(pass.warningReason).toBeNull();
  });

  it('computes authoritative dual-currency USD + UGX financial ledger projection across periods and account scopes', () => {
    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    const proj = buildFinancialLedgerProjection({
      snapshot,
      positions,
      fills: [
        {
          fillId: 'F1',
          orderId: 'O1',
          symbol: 'BTC/USD',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 1,
          executedPrice: 88000,
          notionalUsd: 88000,
          feeBps: 3.5,
          feeUsd: 30.8,
          slippageBps: 1.0,
          realizedPnlDeltaUsd: 1200,
          venue: 'BINANCE_INST',
          executionMode: 'MANUAL',
          timestamp: new Date().toISOString(),
        },
      ],
      limits: DEFAULT_PAPER_RISK_LIMITS,
      initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
      fxUsdUgxRate: 3720,
      fxRateSource: 'INTERNAL_FX_BASELINE',
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      periodFilter: 'DAY',
      accountScope: 'ALL_ACCOUNTS',
    });

    expect(proj.consolidated.equity.usd).toBeGreaterThan(0);
    expect(proj.consolidated.equity.ugx).toBe(Math.round(proj.consolidated.equity.usd * 3720));
    expect(proj.consolidated.tradingCosts.feesUsd).toBe(30.8);
    expect(proj.consolidated.tradingCosts.feesUgx).toBe(Math.round(30.8 * 3720));
    expect(proj.periodWindowsSummary.length).toBe(7);
    expect(proj.accounts.map((a) => a.accountId)).toEqual(['PAPER-CORE-01', 'SHADOW-MIRROR-01']);
    expect(proj.cashLedger.interventionPolicy).toBe('CASH_TRANSACTIONS_ONLY');
  });

  it('validates cash deposits and withdrawals against margin-locked withdrawable cash in USD and UGX', () => {
    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );

    // UGX Deposit converts cleanly without distorting trading P&L
    const dep = validateAndComputeCashTransaction({
      type: 'DEPOSIT',
      currency: 'UGX',
      amount: 37_200_000,
      fxUsdUgxRate: 3720,
      initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
      snapshot,
    });
    expect(dep.ok).toBe(true);
    if (dep.ok) {
      expect(dep.amountUsd).toBe(10_000);
      expect(dep.amountUgx).toBe(37_200_000);
      expect(dep.nextInitialCapitalUsd).toBe(INITIAL_PAPER_CAPITAL_USD + 10_000);
    }

    // Withdrawal above free withdrawable cash fails safely
    const overWithdraw = validateAndComputeCashTransaction({
      type: 'WITHDRAWAL',
      currency: 'USD',
      amount: INITIAL_PAPER_CAPITAL_USD + 500_000,
      fxUsdUgxRate: 3720,
      initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
      snapshot,
    });
    expect(overWithdraw.ok).toBe(false);
    if (!overWithdraw.ok) {
      expect(overWithdraw.errorCode).toBe('INSUFFICIENT_WITHDRAWABLE_CASH');
    }
  });

  it('evaluates macro calendar and volatility shock guard dynamically without hardcoded countdowns', () => {
    const nowMs = Date.UTC(2026, 10, 23, 14, 0, 0);
    const unconfigured = evaluateMacroCalendarAndShockGuard({
      configuredEvents: [],
      selectedAsset: { ...INITIAL_ASSETS[0], spreadBps: 4.5 },
      garchAnnualizedVolPct: 38,
      nowMs,
    });
    expect(unconfigured.calendarStatus).toBe('NO_SCHEDULED_MACRO_EVENTS');
    expect(unconfigured.nextEvent).toBeNull();
    expect(unconfigured.volatilityShockGuardActive).toBe(false);

    const activeBlackout = evaluateMacroCalendarAndShockGuard({
      configuredEvents: [
        {
          eventId: 'MAC-1',
          title: 'FOMC Rate Decision',
          currency: 'USD',
          impact: 'HIGH',
          scheduledAtUtc: new Date(nowMs + 10 * 60_000).toISOString(),
          blackoutMinutesBefore: 15,
          blackoutMinutesAfter: 15,
        },
      ],
      selectedAsset: { ...INITIAL_ASSETS[0], spreadBps: 48 },
      garchAnnualizedVolPct: 40,
      nowMs,
    });
    expect(activeBlackout.calendarStatus).toBe('ACTIVE_EVENT_BLACKOUT');
    expect(activeBlackout.nextEvent?.inBlackoutWindow).toBe(true);
    expect(activeBlackout.volatilityShockGuardActive).toBe(true);
  });

  it('preserves epoch-0 ISO timestamps and fails closed to zero withdrawable cash on corrupted NaN snapshots', () => {
    const epochZero = formatDualTimestamps('1970-01-01T00:00:00.000Z');
    expect(epochZero.utcMs).toBe(0);
    expect(epochZero.utcIso).toBe('1970-01-01T00:00:00.000Z');

    const lots = createSeededPaperState(INITIAL_ASSETS);
    const { snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );
    const corruptedWithdrawable = computeWithdrawableCashUsd({
      initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
      snapshot: { ...snapshot, freeMarginUsd: Number.NaN },
    });
    expect(corruptedWithdrawable).toBe(0);
  });
});
