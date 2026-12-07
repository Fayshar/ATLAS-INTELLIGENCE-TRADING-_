import { describe, it, expect } from 'vitest';
import {
  evaluateTickIngestion,
  buildServerCandles,
  buildServerOrderBook,
  INITIAL_VENUE_FEEDS,
  TIMESCALE_PARTITIONS,
} from './marketInfrastructure';
import { normalizeMarketTick } from './riskInvariants';

describe('Market Infrastructure Symbology Crosswalk & S1-S5 Pipeline', () => {
  it('resolves multi-asset venue tickers cleanly across crypto, FX, equities, commodities, and prediction markets', () => {
    const cases = [
      { venue: 'BINANCE_INST', symbol: 'BTCUSDT', expected: 'BTC-USD', mult: 1 },
      { venue: 'LMAX_DIGITAL', symbol: 'EUR/USD', expected: 'EUR-USD', mult: 1 },
      { venue: 'NASDAQ_INET', symbol: 'NVDA', expected: 'NVDA', mult: 1 },
      { venue: 'CME_GLOBEX', symbol: 'GCZ26', expected: 'GOLD-XAU', mult: 100 },
      { venue: 'KALSHI_EVENT', symbol: 'KXFEDDEC26', expected: 'FED-RATE-CUT-DEC26', mult: 1 },
      { venue: 'CBOE', symbol: '.SPX', expected: 'SPX-500', mult: 1 },
    ];

    for (const c of cases) {
      const result = normalizeMarketTick({
        venue: c.venue,
        venue_symbol: c.symbol,
        raw_price: 100.5,
        raw_quantity: 2,
        currency_quote: 'USD',
      });
      expect(result.s1.canonical_symbol).toBe(c.expected);
      expect(result.s1.resolution_status).toBe('RESOLVED_EXACT_MATCH');
      expect(result.s2.contract_multiplier).toBe(c.mult);
      expect(result.s4.quality_score).toBe(1.0);
    }
  });
});

describe('S4 Data Quality Gate & Quarantine Invariants', () => {
  it('accepts clean ticks within price collar, monotonic sequence, and latency budget', () => {
    const res = evaluateTickIngestion({
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTCUSDT',
      rawPrice: 88680.5,
      rawQuantity: 1.5,
      referencePrice: 88640.0,
      collarBps: 150,
      sequence: 500001,
      lastSequence: 500000,
      latencyMs: 14,
      maxStaleMs: 500,
      currencyQuote: 'USDT',
    });

    expect(res.accepted).toBe(true);
    expect(res.qualityEvent).toBeUndefined();
    expect(res.normalized.s4.lifecycle_state).toBe('TRADING_ALLOWED');
    expect(res.normalized.s5.point_in_time_stored).toBe(true);
  });

  it('quarantines ticks breaching the configured price collar', () => {
    const res = evaluateTickIngestion({
      feedId: 'BINANCE_INST',
      venueSymbol: 'BTCUSDT',
      rawPrice: 96500.0,
      rawQuantity: 1.0,
      referencePrice: 88640.0,
      collarBps: 150,
      sequence: 500002,
      lastSequence: 500001,
      latencyMs: 12,
    });

    expect(res.accepted).toBe(false);
    expect(res.qualityEvent?.ruleViolated).toBe('PRICE_COLLAR');
    expect(res.qualityEvent?.actionTaken).toBe('QUARANTINED');
    expect(res.normalized.s4.quality_score).toBe(0);
    expect(res.normalized.s5.point_in_time_stored).toBe(false);
  });

  it('quarantines out-of-order or duplicate sequence numbers', () => {
    const res = evaluateTickIngestion({
      feedId: 'LMAX_DIGITAL',
      venueSymbol: 'EUR/USD',
      rawPrice: 1.0842,
      rawQuantity: 100000,
      referencePrice: 1.0842,
      collarBps: 150,
      sequence: 804110,
      lastSequence: 804112,
      latencyMs: 8,
      currencyQuote: 'USD',
    });

    expect(res.accepted).toBe(false);
    expect(res.qualityEvent?.ruleViolated).toBe('SEQUENCE_GAP');
  });

  it('quarantines stale ticks exceeding the watchdog latency threshold', () => {
    const res = evaluateTickIngestion({
      feedId: 'NASDAQ_INET',
      venueSymbol: 'NVDA',
      rawPrice: 138.85,
      rawQuantity: 100,
      referencePrice: 138.85,
      collarBps: 150,
      sequence: 992105,
      lastSequence: 992104,
      latencyMs: 920,
      maxStaleMs: 500,
      currencyQuote: 'USD',
    });

    expect(res.accepted).toBe(false);
    expect(res.qualityEvent?.ruleViolated).toBe('STALE_FEED');
  });
});

describe('Historical OHLCV, L2 Book & Feed Registry Invariants', () => {
  it('builds consistent OHLCV bars across all supported timeframes', () => {
    for (const tf of ['1M', '5M', '15M', '1H', '1D'] as const) {
      const candles = buildServerCandles(88640.5, 2, tf, 24);
      expect(candles.length).toBe(25);
      for (const c of candles) {
        expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
        expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
        expect(c.volume).toBeGreaterThan(0);
      }
      expect(candles[candles.length - 1].close).toBe(88640.5);
    }
  });

  it('generates monotonic non-crossed L2 bids and asks around mid price', () => {
    const book = buildServerOrderBook(88640.5, 2);
    expect(book.bids.length).toBe(8);
    expect(book.asks.length).toBe(8);
    expect(book.asks[0].price).toBeGreaterThan(book.bids[0].price);
    expect(INITIAL_VENUE_FEEDS.length).toBe(6);
    expect(TIMESCALE_PARTITIONS.length).toBe(3);
  });
});
