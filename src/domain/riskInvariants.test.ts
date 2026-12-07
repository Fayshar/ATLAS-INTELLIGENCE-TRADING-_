import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  validateOrderRequestPayload,
  evaluateSafetyGate,
  normalizeMarketTick,
  DEFAULT_SINGLE_TICKET_LIMIT_USD,
} from './riskInvariants';

describe('Order Payload Validation Invariants', () => {
  it('accepts valid institutional order payload with optional idempotencyKey', () => {
    const result = validateOrderRequestPayload({
      symbol: 'BTC-USD',
      side: 'BUY',
      type: 'LIMIT',
      quantity: 1.5,
      price: 88640.25,
      executionMode: 'ASSISTED',
      idempotencyKey: 'idem-order-001',
    });
    expect(result.valid).toBe(true);
    expect(result.normalized).toEqual({
      symbol: 'BTC-USD',
      side: 'BUY',
      type: 'LIMIT',
      quantity: 1.5,
      price: 88640.25,
      executionMode: 'ASSISTED',
      idempotencyKey: 'idem-order-001',
    });
  });

  it('defaults executionMode to ASSISTED when omitted', () => {
    const result = validateOrderRequestPayload({
      symbol: 'NVDA',
      side: 'SELL',
      type: 'MARKET',
      quantity: 100,
      price: 138.4,
    });
    expect(result.valid).toBe(true);
    expect(result.normalized?.executionMode).toBe('ASSISTED');
  });

  it('rejects non-object payloads, missing symbol, and invalid side/type', () => {
    expect(validateOrderRequestPayload(null).valid).toBe(false);
    expect(validateOrderRequestPayload({ side: 'BUY', type: 'LIMIT', quantity: 1, price: 100 }).valid).toBe(false);
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'HOLD', type: 'LIMIT', quantity: 1, price: 100 }).valid
    ).toBe(false);
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'BUY', type: 'STOP', quantity: 1, price: 100 }).valid
    ).toBe(false);
  });

  it('rejects zero, negative, NaN, or infinite quantity and price', () => {
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'BUY', type: 'LIMIT', quantity: 0, price: 100 }).valid
    ).toBe(false);
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'BUY', type: 'LIMIT', quantity: -2, price: 100 }).valid
    ).toBe(false);
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'BUY', type: 'LIMIT', quantity: 1, price: -50 }).valid
    ).toBe(false);
    expect(
      validateOrderRequestPayload({ symbol: 'BTC-USD', side: 'BUY', type: 'LIMIT', quantity: Number.NaN, price: 100 })
        .valid
    ).toBe(false);
  });

  it('rejects invalid executionMode and oversized idempotencyKey', () => {
    expect(
      validateOrderRequestPayload({
        symbol: 'BTC-USD',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 1,
        price: 100,
        executionMode: 'ROGUE',
      }).valid
    ).toBe(false);

    expect(
      validateOrderRequestPayload({
        symbol: 'BTC-USD',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 1,
        price: 100,
        idempotencyKey: 'x'.repeat(129),
      }).valid
    ).toBe(false);
  });
});

describe('Pre-Trade Execution Safety Gate Invariants', () => {
  const baseOrder = {
    symbol: 'BTC-USD',
    side: 'BUY' as const,
    type: 'LIMIT' as const,
    quantity: 2,
    price: 88000,
    executionMode: 'ASSISTED' as const,
  };

  it('approves valid orders within single-ticket notional and leverage caps', () => {
    const res = evaluateSafetyGate(baseOrder, {
      killSwitchActive: false,
      currentGrossLeverage: 3.2,
    });
    expect(res.passed).toBe(true);
    expect(res.code).toBe('APPROVED');
    expect(res.notionalUsd).toBe(176000);
  });

  it('hard-blocks all orders when Kill Switch is active', () => {
    const res = evaluateSafetyGate(baseOrder, {
      killSwitchActive: true,
    });
    expect(res.passed).toBe(false);
    expect(res.code).toBe('KILL_SWITCH_ACTIVE');
  });

  it('vetoes orders exceeding the $2.5M single-ticket notional ceiling', () => {
    const res = evaluateSafetyGate(
      { ...baseOrder, quantity: 30, price: 90000 },
      { killSwitchActive: false }
    );
    expect(res.passed).toBe(false);
    expect(res.code).toBe('NOTIONAL_CAP_EXCEEDED');
    expect(res.notionalUsd).toBe(2700000);
  });

  it('allows orders exactly at the $2.5M boundary', () => {
    const res = evaluateSafetyGate(
      { ...baseOrder, quantity: 25, price: DEFAULT_SINGLE_TICKET_LIMIT_USD / 25 },
      { killSwitchActive: false }
    );
    expect(res.passed).toBe(true);
    expect(res.code).toBe('APPROVED');
  });

  it('vetoes orders when portfolio gross leverage exceeds cap', () => {
    const res = evaluateSafetyGate(baseOrder, {
      killSwitchActive: false,
      currentGrossLeverage: 10.4,
      maxGrossLeverage: 10.0,
    });
    expect(res.passed).toBe(false);
    expect(res.code).toBe('LEVERAGE_CAP_EXCEEDED');
  });

  it('fails closed when limit or leverage context values are NaN or non-positive', () => {
    expect(
      evaluateSafetyGate(baseOrder, {
        killSwitchActive: false,
        singleTicketLimitUsd: Number.NaN,
      }).passed
    ).toBe(false);
    expect(
      evaluateSafetyGate(baseOrder, {
        killSwitchActive: false,
        currentGrossLeverage: Number.NaN,
      }).passed
    ).toBe(false);
    expect(
      evaluateSafetyGate(baseOrder, {
        killSwitchActive: false,
        maxGrossLeverage: 0,
      }).passed
    ).toBe(false);
  });
});

describe('Market Tick Staged Normalization Pipeline (S1-S5)', () => {
  it('resolves known BTCUSDT crosswalk, rounds ticks, and converts numeraire to USD', () => {
    const out = normalizeMarketTick({
      venue: 'BINANCE_INST',
      venue_symbol: 'BTCUSDT',
      raw_price: '88640.2481',
      raw_quantity: '1.42891',
      currency_quote: 'USDT',
    });

    expect(out.s1.canonical_symbol).toBe('BTC-USD');
    expect(out.s1.resolution_status).toBe('RESOLVED_EXACT_MATCH');
    expect(out.s2.scaled_price).toBe(88640.2);
    expect(out.s2.scaled_quantity).toBe(1.429);
    expect(out.s4.quality_score).toBe(1.0);
    expect(out.s5.target_numeraire).toBe('USD');
    expect(out.s5.point_in_time_stored).toBe(true);
  });

  it('applies FX rate when quote currency is EUR and uses fallback for unmapped symbols', () => {
    const out = normalizeMarketTick({
      venue: 'LMAX_DIGITAL',
      venue_symbol: 'SOL/EUR',
      raw_price: 150.129,
      raw_quantity: 10.5559,
      currency_quote: 'EUR',
    });

    expect(out.s1.resolution_status).toBe('RESOLVED_FALLBACK');
    expect(out.s1.canonical_symbol).toBe('SOL-EUR');
    expect(out.s5.fx_conversion_rate).toBe(1.0842);
    expect(out.s5.final_normalized_price_usd).toBeGreaterThan(out.s2.scaled_price);
  });

  it('fails S4 quality gate on non-positive or non-finite prices/quantities', () => {
    const out = normalizeMarketTick({
      venue_symbol: 'BTCUSDT',
      raw_price: -10,
      raw_quantity: 1,
    });
    expect(out.s4.quality_score).toBe(0.0);
    expect(out.s4.price_collar_check).toBe('REJECT_INVALID_PRICE_OR_QTY');
    expect(out.s5.point_in_time_stored).toBe(false);
  });
});

describe('Firestore Security Rules Structural Invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf-8');

  it('enforces a global default-deny catch-all rule', () => {
    expect(rulesText).toMatch(/match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);
  });

  it('requires verified email and valid document IDs across writes', () => {
    expect(rulesText).toContain('function isEmailVerified()');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain('function isValidId(id)');
    expect(rulesText).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
  });

  it('isolates user email PII inside /private/profile without collection listing or deletion', () => {
    expect(rulesText).toMatch(/match \/private\/profile[\s\S]*?allow list: if false;/);
    expect(rulesText).toMatch(/match \/private\/profile[\s\S]*?allow delete: if false;/);
  });

  it('locks terminal trading orders and keeps audit_logs strictly append-only', () => {
    expect(rulesText).toContain("!(existing().status in ['FILLED', 'CANCELED', 'REJECTED'])");
    expect(rulesText).toMatch(/match \/audit_logs\/\{auditId\}[\s\S]*?allow update: if false;/);
    expect(rulesText).toMatch(/match \/audit_logs\/\{auditId\}[\s\S]*?allow delete: if false;/);
  });

  it('scopes list queries by ownerId for non-admin operators and requires server timestamps', () => {
    expect(rulesText).toContain('resource.data.ownerId == request.auth.uid');
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain('incoming().updatedAt == request.time');
  });
});
