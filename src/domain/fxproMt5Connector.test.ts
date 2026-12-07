import { describe, expect, it } from 'vitest';
import {
  FXPRO_MT5_CONSTRAINTS,
  assertFxProReadOnlyCapability,
  computeBoundedReconnectDelayMs,
  createInitialFxProRuntimeSnapshot,
  ingestFxProTickBatch,
  maskMt5Login,
  normalizeFxProSymbolQuote,
  normalizeFxProTimestampUtc,
  reconcileFxProReadOnlyState,
  redactFxProSensitiveFields,
  validateFxProCandleSeries,
  validateFxProMt5Config,
  verifyFxProDemoAccountIdentity,
} from './fxproMt5Connector.ts';
import { sha256Hex } from './auditChain.ts';
import {
  RG04_ECONOMIC_EVENT_CATEGORIES,
  buildEconomicCalendarProjection,
  inferEconomicCategory,
} from './economicCalendar.ts';
import { classifyRiskGuardianDecision8 } from './riskAuthorization.ts';
import { RG_DECISION_TAXONOMY } from './architectureSpecsCatalog.ts';

describe('FxPro MT5 Connector Pure Domain (Phase D2 Read-Only Demo)', () => {
  it('enforces immutable Phase D2 safety constraints and forbids password keys in config', () => {
    expect(FXPRO_MT5_CONSTRAINTS.broker).toBe('FxPro');
    expect(FXPRO_MT5_CONSTRAINTS.platform).toBe('MetaTrader 5');
    expect(FXPRO_MT5_CONSTRAINTS.defaultServerLabel).toBe('FxPro-MT5');
    expect(FXPRO_MT5_CONSTRAINTS.readOnly).toBe(true);
    expect(FXPRO_MT5_CONSTRAINTS.demoOnly).toBe(true);
    expect(FXPRO_MT5_CONSTRAINTS.executionAllowed).toBe(false);
    expect(FXPRO_MT5_CONSTRAINTS.autoAccountSwitchAllowed).toBe(false);
    expect(FXPRO_MT5_CONSTRAINTS.passwordStorageAllowed).toBe(false);

    const initial = createInitialFxProRuntimeSnapshot();
    expect(initial.accountMode).toBe('UNVERIFIED');
    expect(initial.connectionState).toBe('DISCONNECTED');
    expect(initial.executionEnabled).toBe(false);
    expect(initial.readOnly).toBe(true);

    const badConfig = validateFxProMt5Config({
      enabled: true,
      serverLabel: 'FxPro-MT5',
      mt5Password: 'NeverAllowedInConfig!',
    });
    expect(badConfig.valid).toBe(false);
    expect(badConfig.errors[0]).toMatch(/SECURITY_VIOLATION/);
  });

  it('verifies valid Demo account & fails closed on REAL, CONTEST, wrong server, or unexpected switch', () => {
    const allowedServers = ['FxPro-MT5', 'FxPro-MT5 Demo', 'FxPro-Demo'];

    const demoOk = verifyFxProDemoAccountIdentity({
      observation: {
        login: 551029384,
        server: 'FxPro-MT5',
        company: 'FxPro Financial Services Ltd',
        tradeModeRaw: 0, // ACCOUNT_TRADE_MODE_DEMO
        terminalConnected: true,
      },
      allowedDemoServers: allowedServers,
      expectedLogin: 551029384,
    });
    expect(demoOk.verifiedDemo).toBe(true);
    expect(demoOk.accountMode).toBe('DEMO');
    expect(demoOk.connectionState).toBe('CONNECTED_DEMO_VERIFIED');
    expect(demoOk.loginMasked).toBe('******384');

    const realRejected = verifyFxProDemoAccountIdentity({
      observation: {
        login: 551029384,
        server: 'FxPro-MT5',
        tradeModeRaw: 2, // ACCOUNT_TRADE_MODE_REAL
        terminalConnected: true,
      },
      allowedDemoServers: allowedServers,
    });
    expect(realRejected.verifiedDemo).toBe(false);
    expect(realRejected.code).toBe('NON_DEMO_ACCOUNT_REJECTED');
    expect(realRejected.connectionState).toBe('IDENTITY_LOCKOUT');

    const contestRejected = verifyFxProDemoAccountIdentity({
      observation: {
        login: 551029384,
        server: 'FxPro-MT5',
        tradeModeRaw: 'CONTEST',
        terminalConnected: true,
      },
      allowedDemoServers: allowedServers,
    });
    expect(contestRejected.verifiedDemo).toBe(false);
    expect(contestRejected.code).toBe('NON_DEMO_ACCOUNT_REJECTED');

    const serverMismatch = verifyFxProDemoAccountIdentity({
      observation: {
        login: 551029384,
        server: 'SomeOtherBroker-Live01',
        tradeModeRaw: 'DEMO',
        terminalConnected: true,
      },
      allowedDemoServers: allowedServers,
    });
    expect(serverMismatch.verifiedDemo).toBe(false);
    expect(serverMismatch.code).toBe('SERVER_MISMATCH_REJECTED');

    const switchedAccount = verifyFxProDemoAccountIdentity({
      observation: {
        login: 999888777,
        server: 'FxPro-MT5',
        tradeModeRaw: 'DEMO',
        terminalConnected: true,
      },
      allowedDemoServers: allowedServers,
      previouslyVerifiedLoginHash: sha256Hex('551029384'),
      previouslyVerifiedServer: 'FxPro-MT5',
    });
    expect(switchedAccount.verifiedDemo).toBe(false);
    expect(switchedAccount.code).toBe('UNEXPECTED_ACCOUNT_SWITCH');
    expect(switchedAccount.connectionState).toBe('IDENTITY_LOCKOUT');
  });

  it('normalizes UTC timestamps, spreads, OHLC candles, ticks (dedup + stale), and redacts secrets', () => {
    const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
    const utcFromSec = normalizeFxProTimestampUtc(Math.floor(nowMs / 1000));
    expect(utcFromSec?.timestampUtc).toBe('2026-11-30T12:00:00.000Z');

    const quoteOk = normalizeFxProSymbolQuote(
      {
        symbol: 'eurusd',
        bid: 1.0842,
        ask: 1.08435,
        digits: 5,
        point: 0.00001,
        timestamp: nowMs - 800,
      },
      5000,
      nowMs
    );
    expect(quoteOk.valid).toBe(true);
    expect(quoteOk.quote?.symbol).toBe('EURUSD');
    expect(quoteOk.quote?.spreadPoints).toBe(15);
    expect(quoteOk.quote?.stale).toBe(false);

    const staleQuote = normalizeFxProSymbolQuote(
      {
        symbol: 'XAUUSD',
        bid: 2650.1,
        ask: 2650.5,
        digits: 2,
        timestamp: nowMs - 25_000,
      },
      5000,
      nowMs
    );
    expect(staleQuote.valid).toBe(true);
    expect(staleQuote.quote?.stale).toBe(true);

    const badQuote = normalizeFxProSymbolQuote({
      symbol: 'GBPUSD',
      bid: 1.27,
      ask: 1.26, // Inverted
      timestamp: nowMs,
    });
    expect(badQuote.valid).toBe(false);

    const candlesRes = validateFxProCandleSeries(
      [
        { time: nowMs - 900_000, open: 1.08, high: 1.085, low: 1.079, close: 1.082, tickVolume: 120 },
        { time: nowMs - 600_000, open: 1.082, high: 1.081, low: 1.08, close: 1.083 }, // high < close invalid
        { time: nowMs - 900_000, open: 1.082, high: 1.086, low: 1.081, close: 1.084 }, // non-monotonic
      ],
      'EURUSD',
      'M15'
    );
    expect(candlesRes.valid).toBe(false);
    expect(candlesRes.candles).toHaveLength(1);
    expect(candlesRes.rejectedCount).toBe(2);

    const tickBatch = ingestFxProTickBatch(
      [
        { tickId: 'T1', symbol: 'EURUSD', time: nowMs - 100, bid: 1.0842, ask: 1.0843 },
        { tickId: 'T1', symbol: 'EURUSD', time: nowMs - 100, bid: 1.0842, ask: 1.0843 }, // dup
        { tickId: 'T2', symbol: 'EURUSD', time: nowMs - 30_000, bid: 1.084, ask: 1.0841 }, // stale
      ],
      new Set(),
      5000,
      nowMs
    );
    expect(tickBatch.accepted).toHaveLength(2);
    expect(tickBatch.duplicateCount).toBe(1);
    expect(tickBatch.staleCount).toBe(1);

    expect(computeBoundedReconnectDelayMs({ attempt: 1, baseDelayMs: 1500, maxDelayMs: 10000 })).toBe(1500);
    expect(computeBoundedReconnectDelayMs({ attempt: 5, baseDelayMs: 1500, maxDelayMs: 10000 })).toBe(10000);

    const redacted = redactFxProSensitiveFields({
      login: maskMt5Login('12345678'),
      password: 'top-secret-password',
      msg: 'auth failed password=abc123 Bearer eyJhbGciOiJIUzI1NiJ9',
    });
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.msg).not.toContain('abc123');
    expect(redacted.msg).not.toContain('eyJhbGciOiJIUzI1NiJ9');

    expect(assertFxProReadOnlyCapability('ORDER_SUBMIT').httpStatus).toBe(403);
    expect(assertFxProReadOnlyCapability('ORDER_SUBMIT').code).toBe('FXPRO_PHASE_D2_READ_ONLY_FORBIDDEN');

    const recon = reconcileFxProReadOnlyState({
      openPositions: [
        {
          ticket: '101',
          symbol: 'EURUSD',
          side: 'BUY',
          volume: 0.5,
          priceOpen: 1.084,
          priceCurrent: 1.085,
          sl: null,
          tp: null,
          profit: 50,
          swap: 0,
          openedAtUtc: '2026-11-30T10:00:00.000Z',
          comment: '',
        },
      ],
      pendingOrders: [],
      recentDeals: [],
      atlasShadowPositionsBySymbol: { EURUSD: 0.5 },
      nowMs,
    });
    expect(recon.driftCount).toBe(0);
    expect(recon.readOnly).toBe(true);
  });
});

describe('RG-04 11-Category Economic Calendar & RG-08 8-Decision Taxonomy', () => {
  it('categorizes all 11 RG-04 classes across Daily/Weekly/Monthly/7-90d windows in EAT & UTC', () => {
    expect(RG04_ECONOMIC_EVENT_CATEGORIES).toHaveLength(11);
    expect(inferEconomicCategory('Bank of Uganda CBR Policy Rate', 'UGX')).toBe('UGANDA_REGIONAL_BOU');
    expect(inferEconomicCategory('US CPI Core YoY', 'USD')).toBe('INFLATION');
    expect(inferEconomicCategory('EIA Crude Oil Inventories', 'USD')).toBe('ENERGY_INVENTORY');

    const nowMs = Date.UTC(2026, 10, 30, 10, 0, 0);
    const events = [
      {
        eventId: 'EV-1',
        title: 'FOMC Rate Decision',
        currency: 'USD',
        impact: 'HIGH' as const,
        scheduledAtUtc: new Date(nowMs + 10 * 60_000).toISOString(),
        blackoutMinutesBefore: 30,
        blackoutMinutesAfter: 45,
      },
      {
        eventId: 'EV-2',
        title: 'US NFP Payrolls',
        currency: 'USD',
        impact: 'HIGH' as const,
        scheduledAtUtc: new Date(nowMs + 25 * 86_400_000).toISOString(),
        blackoutMinutesBefore: 25,
        blackoutMinutesAfter: 35,
      },
    ];

    const daily = buildEconomicCalendarProjection({ configuredEvents: events, horizon: 'DAILY', nowMs });
    expect(daily.visibleEvents).toHaveLength(1);
    expect(daily.activeBlackoutsCount).toBe(1);
    expect(daily.timezoneLabel).toBe('Africa/Kampala (UTC+3)');
    expect(daily.canonicalStorageTimezone).toBe('UTC');

    const horizon790 = buildEconomicCalendarProjection({
      configuredEvents: events,
      horizon: 'HORIZON_7_90D',
      nowMs,
    });
    expect(horizon790.visibleEvents).toHaveLength(1);
    expect(horizon790.visibleEvents[0].category).toBe('EMPLOYMENT');
  });

  it('produces every explicit RG-08 8-decision taxonomy outcome accurately', () => {
    expect(RG_DECISION_TAXONOMY).toHaveLength(8);
    expect(
      classifyRiskGuardianDecision8({
        authorized: true,
        killSwitchActive: true,
        dailyLossBreached: false,
      }).outcome
    ).toBe('HALT');

    expect(
      classifyRiskGuardianDecision8({
        authorized: false,
        killSwitchActive: false,
        dailyLossBreached: false,
        failedStep: 'EXCHANGE_HEALTH_AND_ORDER_FILTERS',
      }).outcome
    ).toBe('SUSPEND');

    expect(
      classifyRiskGuardianDecision8({
        authorized: false,
        killSwitchActive: false,
        dailyLossBreached: false,
        failedStep: 'MARKET_DATA_FRESHNESS',
      }).outcome
    ).toBe('WAIT');

    expect(
      classifyRiskGuardianDecision8({
        authorized: false,
        killSwitchActive: false,
        dailyLossBreached: false,
        failedStep: 'FEES_AND_SLIPPAGE_CHECK',
        volatilityShockActive: true,
      }).outcome
    ).toBe('RESTRICT');

    expect(
      classifyRiskGuardianDecision8({
        authorized: false,
        killSwitchActive: false,
        dailyLossBreached: false,
        failedStep: 'POSITION_SIZE_AND_STOP_VALIDATION',
      }).outcome
    ).toBe('REJECT');

    expect(
      classifyRiskGuardianDecision8({
        authorized: true,
        killSwitchActive: false,
        dailyLossBreached: false,
        volatilityShockActive: true,
        executionMode: 'LIVE',
      }).outcome
    ).toBe('REASSESS');

    expect(
      classifyRiskGuardianDecision8({
        authorized: true,
        killSwitchActive: false,
        dailyLossBreached: false,
        executionMode: 'PAPER',
      }).outcome
    ).toBe('APPROVE_WITH_RESTRICTIONS');

    expect(
      classifyRiskGuardianDecision8({
        authorized: true,
        killSwitchActive: false,
        dailyLossBreached: false,
        executionMode: 'LIVE',
        calibrationSampleCount: 50,
      }).outcome
    ).toBe('APPROVE');
  });
});
