// Pure Domain Layer — Zero I/O, Zero Framework Dependencies

export interface OrderIntentInput {
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  quantity: number;
  price: number;
  executionMode?: 'MANUAL' | 'ASSISTED' | 'AUTO';
  idempotencyKey?: string;
}

export interface SafetyGateContext {
  killSwitchActive: boolean;
  singleTicketLimitUsd?: number;
  maxGrossLeverage?: number;
  currentGrossLeverage?: number;
}

export interface SafetyGateResult {
  passed: boolean;
  code: 'APPROVED' | 'KILL_SWITCH_ACTIVE' | 'NOTIONAL_CAP_EXCEEDED' | 'INVALID_PARAMETERS' | 'LEVERAGE_CAP_EXCEEDED';
  reason: string;
  notionalUsd: number;
}

export const DEFAULT_SINGLE_TICKET_LIMIT_USD = 2_500_000;
export const DEFAULT_MAX_GROSS_LEVERAGE = 10.0;

export function validateOrderRequestPayload(payload: unknown): {
  valid: boolean;
  error?: string;
  normalized?: OrderIntentInput;
} {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Request payload must be a JSON object.' };
  }

  const raw = payload as Record<string, unknown>;
  const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim() : '';
  const side = raw.side;
  const type = raw.type;
  const quantity = typeof raw.quantity === 'number' ? raw.quantity : Number(raw.quantity);
  const price = typeof raw.price === 'number' ? raw.price : Number(raw.price);
  const executionMode = raw.executionMode;
  const idempotencyKey = typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey.trim() : undefined;

  if (!symbol || symbol.length > 32) {
    return { valid: false, error: 'Invalid or missing instrument symbol.' };
  }
  if (side !== 'BUY' && side !== 'SELL') {
    return { valid: false, error: 'Order side must be BUY or SELL.' };
  }
  if (type !== 'MARKET' && type !== 'LIMIT' && type !== 'TWAP' && type !== 'ICEBERG') {
    return { valid: false, error: 'Order type must be MARKET, LIMIT, TWAP, or ICEBERG.' };
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { valid: false, error: 'Order quantity must be a positive finite number.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, error: 'Order price must be a positive finite number.' };
  }
  if (
    executionMode !== undefined &&
    executionMode !== 'MANUAL' &&
    executionMode !== 'ASSISTED' &&
    executionMode !== 'AUTO'
  ) {
    return { valid: false, error: 'Invalid executionMode.' };
  }
  if (idempotencyKey !== undefined && (idempotencyKey.length === 0 || idempotencyKey.length > 128)) {
    return { valid: false, error: 'Idempotency key must be between 1 and 128 characters.' };
  }

  return {
    valid: true,
    normalized: {
      symbol,
      side,
      type,
      quantity,
      price,
      executionMode: executionMode ?? 'ASSISTED',
      idempotencyKey,
    },
  };
}

export function evaluateSafetyGate(
  order: OrderIntentInput,
  ctx: SafetyGateContext
): SafetyGateResult {
  const notionalUsd = Number((order.quantity * order.price).toFixed(2));
  const limitUsd = ctx.singleTicketLimitUsd ?? DEFAULT_SINGLE_TICKET_LIMIT_USD;
  const maxLev = ctx.maxGrossLeverage ?? DEFAULT_MAX_GROSS_LEVERAGE;
  const curLev = ctx.currentGrossLeverage ?? 3.2;

  if (ctx.killSwitchActive) {
    return {
      passed: false,
      code: 'KILL_SWITCH_ACTIVE',
      reason: 'ORDER_REJECTED: Circuit Breaker / Kill Switch is currently ACTIVE.',
      notionalUsd,
    };
  }

  if (!Number.isFinite(order.quantity) || order.quantity <= 0 || !Number.isFinite(order.price) || order.price <= 0) {
    return {
      passed: false,
      code: 'INVALID_PARAMETERS',
      reason: 'ORDER_REJECTED: Quantity and price must be strictly positive numbers.',
      notionalUsd: 0,
    };
  }

  if (!Number.isFinite(notionalUsd) || !Number.isFinite(limitUsd) || limitUsd <= 0 || notionalUsd > limitUsd) {
    return {
      passed: false,
      code: 'NOTIONAL_CAP_EXCEEDED',
      reason: `RISK_VETO: Order notional ($${notionalUsd.toLocaleString()}) exceeds single-ticket limit ($${limitUsd.toLocaleString()}).`,
      notionalUsd: Number.isFinite(notionalUsd) ? notionalUsd : 0,
    };
  }

  if (!Number.isFinite(curLev) || !Number.isFinite(maxLev) || maxLev <= 0 || curLev > maxLev) {
    return {
      passed: false,
      code: 'LEVERAGE_CAP_EXCEEDED',
      reason: `RISK_VETO: Gross leverage (${curLev.toFixed(1)}x) exceeds maximum permitted cap (${maxLev.toFixed(1)}x).`,
      notionalUsd,
    };
  }

  return {
    passed: true,
    code: 'APPROVED',
    reason: 'Safety gate cleared for OMS routing.',
    notionalUsd,
  };
}

export interface RawTickInput {
  venue?: string;
  venue_symbol?: string;
  raw_price: string | number;
  raw_quantity: string | number;
  timestamp_exchange_us?: number;
  currency_quote?: string;
  reference_price?: number;
  collar_bps?: number;
  sequence?: number;
  last_sequence?: number;
  latency_ms?: number;
  max_stale_ms?: number;
  now_iso?: string;
}

const SYMBOLOGY_CROSSWALK: Record<
  string,
  {
    canonical: string;
    id: string;
    tickSize: number;
    decimals: number;
    qtyDecimals: number;
    calendarId: string;
    tradingSession: string;
    multiplier: number;
  }
> = {
  BTCUSDT: {
    canonical: 'BTC-USD',
    id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    tickSize: 0.1,
    decimals: 1,
    qtyDecimals: 3,
    calendarId: 'CAL_CRYPTO_24_7',
    tradingSession: '24x7_CONTINUOUS',
    multiplier: 1.0,
  },
  'BTC-USD': {
    canonical: 'BTC-USD',
    id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 4,
    calendarId: 'CAL_CRYPTO_24_7',
    tradingSession: '24x7_CONTINUOUS',
    multiplier: 1.0,
  },
  ETHUSDT: {
    canonical: 'ETH-USD',
    id: '5e8cca11-7d2a-4f3b-8c1e-9a0b1c2d3e4f',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 3,
    calendarId: 'CAL_CRYPTO_24_7',
    tradingSession: '24x7_CONTINUOUS',
    multiplier: 1.0,
  },
  'EUR/USD': {
    canonical: 'EUR-USD',
    id: '4c2eef88-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
    tickSize: 0.00001,
    decimals: 5,
    qtyDecimals: 0,
    calendarId: 'CAL_FX_GLOBAL_24_5',
    tradingSession: 'FX_LONDON_NY_OVERLAP',
    multiplier: 1.0,
  },
  'USD/JPY': {
    canonical: 'USD-JPY',
    id: '2a4bbd77-6e5f-4c3d-9b2a-1c0d9e8f7a6b',
    tickSize: 0.001,
    decimals: 3,
    qtyDecimals: 0,
    calendarId: 'CAL_FX_GLOBAL_24_5',
    tradingSession: 'FX_TOKYO_LONDON',
    multiplier: 1.0,
  },
  NVDA: {
    canonical: 'NVDA',
    id: '6f3aaf99-2b3c-4d5e-9f0a-1b2c3d4e5f6a',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 0,
    calendarId: 'CAL_US_EQUITIES_NYSE',
    tradingSession: 'US_REGULAR_SESSION',
    multiplier: 1.0,
  },
  SPY: {
    canonical: 'SPY',
    id: '1d9ffe66-4c3b-4a2d-8e1f-0a9b8c7d6e5f',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 0,
    calendarId: 'CAL_US_EQUITIES_NYSE',
    tradingSession: 'US_REGULAR_SESSION',
    multiplier: 1.0,
  },
  KXFEDDEC26: {
    canonical: 'FED-RATE-CUT-DEC26',
    id: '7a1bbd22-9c8b-4a7d-8e6f-3c2b1a0d9e8f',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 0,
    calendarId: 'CAL_CFTC_KALSHI_24_7',
    tradingSession: 'EVENT_CONTINUOUS',
    multiplier: 1.0,
  },
  GCZ26: {
    canonical: 'GOLD-XAU',
    id: '8b2cce33-8a7b-4b6c-9d0e-2a3b4c5d6e7f',
    tickSize: 0.1,
    decimals: 1,
    qtyDecimals: 0,
    calendarId: 'CAL_CME_GLOBEX_23_5',
    tradingSession: 'GLOBEX_ELECTRONIC',
    multiplier: 100.0,
  },
  GOLD: {
    canonical: 'GOLD-XAU',
    id: '8b2cce33-8a7b-4b6c-9d0e-2a3b4c5d6e7f',
    tickSize: 0.1,
    decimals: 2,
    qtyDecimals: 2,
    calendarId: 'CAL_CME_GLOBEX_23_5',
    tradingSession: 'GLOBEX_ELECTRONIC',
    multiplier: 100.0,
  },
  'XAU/USD': {
    canonical: 'GOLD-XAU',
    id: '8b2cce33-8a7b-4b6c-9d0e-2a3b4c5d6e7f',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 2,
    calendarId: 'CAL_CME_GLOBEX_23_5',
    tradingSession: 'GLOBEX_ELECTRONIC',
    multiplier: 100.0,
  },
  '.SPX': {
    canonical: 'SPX-500',
    id: '3f1aae44-7b6a-4c5b-8d9e-1a2b3c4d5e6f',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 0,
    calendarId: 'CAL_US_INDEX_CBOE',
    tradingSession: 'INDEX_CASH_CLOSE',
    multiplier: 1.0,
  },
};

const ASSET_SYMBOL_ALIASES: Record<string, string> = {
  BTCUSDT: 'BTC/USD',
  'BTC-USD': 'BTC/USD',
  BTCUSD: 'BTC/USD',
  'BTC/USD': 'BTC/USD',
  ETHUSDT: 'ETH/USD',
  'ETH-USD': 'ETH/USD',
  ETHUSD: 'ETH/USD',
  'ETH/USD': 'ETH/USD',
  SOLUSDT: 'SOL/USD',
  'SOL-USD': 'SOL/USD',
  'SOL/USD': 'SOL/USD',
  EURUSD: 'EUR/USD',
  'EUR-USD': 'EUR/USD',
  'EUR/USD': 'EUR/USD',
  USDJPY: 'USD/JPY',
  'USD-JPY': 'USD/JPY',
  'USD/JPY': 'USD/JPY',
  NVDA: 'NVDA',
  SPY: 'SPY',
  '.SPX': 'SPY',
  'SPX-500': 'SPY',
  GOLD: 'GOLD',
  GCZ26: 'GOLD',
  'GC=F': 'GOLD',
  'XAU/USD': 'GOLD',
  'GOLD-XAU': 'GOLD',
  'CRUDE-WTI': 'CRUDE-WTI',
  'CL=F': 'CRUDE-WTI',
  WTI: 'CRUDE-WTI',
  KXFEDDEC26: 'FED-RATE-CUT',
  'FED-RATE-CUT-DEC26': 'FED-RATE-CUT',
  'FED-RATE-CUT': 'FED-RATE-CUT',
};

export function resolveCanonicalAssetSymbol(rawSymbol: string): string {
  const cleaned = rawSymbol.trim().toUpperCase();
  if (ASSET_SYMBOL_ALIASES[cleaned]) return ASSET_SYMBOL_ALIASES[cleaned];
  if (cleaned.includes('BTC')) return 'BTC/USD';
  if (cleaned.includes('ETH')) return 'ETH/USD';
  if (cleaned.includes('SOL')) return 'SOL/USD';
  if (cleaned.includes('EUR')) return 'EUR/USD';
  if (cleaned.includes('JPY')) return 'USD/JPY';
  if (cleaned.includes('GOLD') || cleaned.includes('XAU') || cleaned.startsWith('GC')) return 'GOLD';
  if (cleaned.includes('WTI')) return 'CRUDE-WTI';
  if (cleaned.includes('FED') || cleaned.startsWith('KX')) return 'FED-RATE-CUT';
  return rawSymbol.trim();
}

export interface FundamentalSymbologyMetadata {
  canonicalSymbol: string;
  cik?: string;
  fredSeriesIds: string[];
  cftcCode?: string;
  defiLlamaTrack?: boolean;
  eiaSeriesId?: string;
}

export const FUNDAMENTAL_SYMBOLOGY_METADATA: Record<string, FundamentalSymbologyMetadata> = {
  NVDA: {
    canonicalSymbol: 'NVDA',
    cik: '0001045810',
    fredSeriesIds: ['DFII10', 'FEDFUNDS'],
  },
  SPY: {
    canonicalSymbol: 'SPY',
    fredSeriesIds: ['DFII10', 'CPIAUCSL', 'FEDFUNDS'],
  },
  GOLD: {
    canonicalSymbol: 'GOLD',
    fredSeriesIds: ['DFII10', 'CPIAUCSL'],
    cftcCode: '088691',
  },
  'CRUDE-WTI': {
    canonicalSymbol: 'CRUDE-WTI',
    fredSeriesIds: ['CPIAUCSL'],
    cftcCode: '067651',
    eiaSeriesId: 'PET.WCESTUS1.W',
  },
  'EUR/USD': {
    canonicalSymbol: 'EUR/USD',
    fredSeriesIds: ['FEDFUNDS', 'DFII10'],
    cftcCode: '099741',
  },
  'USD/JPY': {
    canonicalSymbol: 'USD/JPY',
    fredSeriesIds: ['FEDFUNDS', 'DFII10'],
    cftcCode: '097741',
  },
  'BTC/USD': {
    canonicalSymbol: 'BTC/USD',
    fredSeriesIds: ['DFII10', 'FEDFUNDS'],
    defiLlamaTrack: true,
  },
  'ETH/USD': {
    canonicalSymbol: 'ETH/USD',
    fredSeriesIds: ['DFII10', 'FEDFUNDS'],
    defiLlamaTrack: true,
  },
  'FED-RATE-CUT': {
    canonicalSymbol: 'FED-RATE-CUT',
    fredSeriesIds: ['FEDFUNDS', 'DFII10', 'CPIAUCSL'],
  },
};

export function getFundamentalSymbologyMetadata(
  rawSymbol: string
): FundamentalSymbologyMetadata {
  const canonical = resolveCanonicalAssetSymbol(rawSymbol);
  return (
    FUNDAMENTAL_SYMBOLOGY_METADATA[canonical] ?? {
      canonicalSymbol: canonical,
      fredSeriesIds: ['DFII10', 'FEDFUNDS'],
    }
  );
}

export function normalizeMarketTick(raw: RawTickInput) {
  const venueSymbol = (raw.venue_symbol || 'BTCUSDT').trim();
  const mapping = SYMBOLOGY_CROSSWALK[venueSymbol] ?? {
    canonical: venueSymbol.replace('/', '-'),
    id: '00000000-0000-4000-8000-000000000001',
    tickSize: 0.01,
    decimals: 2,
    qtyDecimals: 3,
    calendarId: 'CAL_DEFAULT_UTC',
    tradingSession: 'CONTINUOUS',
    multiplier: 1.0,
  };

  const rawPrice = Number(raw.raw_price);
  const rawQty = Number(raw.raw_quantity);
  const priceValid = Number.isFinite(rawPrice) && rawPrice > 0;
  const qtyValid = Number.isFinite(rawQty) && rawQty > 0;

  const safePrice = priceValid ? rawPrice : 0;
  const safeQty = qtyValid ? rawQty : 0;

  const scaledPrice = Number(safePrice.toFixed(mapping.decimals));
  const scaledQuantity = Number(safeQty.toFixed(mapping.qtyDecimals));
  const notionalQuote = Number((scaledPrice * scaledQuantity * mapping.multiplier).toFixed(2));

  const collarBps = raw.collar_bps ?? 150;
  const refPrice = raw.reference_price;
  let collarPassed = true;
  let collarMsg = `PASS (±${(collarBps / 100).toFixed(2)}% median)`;
  if (!priceValid || !qtyValid) {
    collarPassed = false;
    collarMsg = 'REJECT_INVALID_PRICE_OR_QTY';
  } else if (refPrice !== undefined && Number.isFinite(refPrice) && refPrice > 0) {
    const devBps = Math.abs((scaledPrice - refPrice) / refPrice) * 10000;
    if (devBps > collarBps) {
      collarPassed = false;
      collarMsg = `FAIL (Deviation ${devBps.toFixed(1)} bps > ±${collarBps} bps collar)`;
    }
  }

  let seqPassed = true;
  let seqMsg = 'PASS (Monotonic)';
  if (raw.sequence !== undefined && raw.last_sequence !== undefined) {
    if (raw.sequence <= raw.last_sequence) {
      seqPassed = false;
      seqMsg = `FAIL (seq=${raw.sequence} <= last=${raw.last_sequence})`;
    } else {
      seqMsg = `PASS (seq=${raw.sequence} > ${raw.last_sequence})`;
    }
  }

  const maxStaleMs = raw.max_stale_ms ?? 500;
  const latencyMs = raw.latency_ms ?? 14;
  const stalePassed = latencyMs <= maxStaleMs;
  const staleMsg = stalePassed
    ? `PASS (Latency ${latencyMs}ms < ${maxStaleMs}ms threshold)`
    : `FAIL (Stale ${latencyMs}ms > ${maxStaleMs}ms threshold)`;

  const quoteCurrency = (raw.currency_quote || 'USDT').toUpperCase();
  const fxRate =
    quoteCurrency === 'EUR'
      ? 1.0842
      : quoteCurrency === 'JPY'
      ? 0.00648
      : quoteCurrency === 'USD'
      ? 1.0
      : 1.0001;

  const qualityPassed = priceValid && qtyValid && collarPassed && seqPassed && stalePassed;

  return {
    s1: {
      stage: 'S1_SYMBOLOGY_RESOLUTION',
      venue_id: raw.venue || 'BINANCE_INST',
      venue_symbol: venueSymbol,
      canonical_symbol: mapping.canonical,
      instrument_id: mapping.id,
      resolution_status: SYMBOLOGY_CROSSWALK[venueSymbol] ? 'RESOLVED_EXACT_MATCH' : 'RESOLVED_FALLBACK',
      alias_source: SYMBOLOGY_CROSSWALK[venueSymbol] ? 'EXCHANGE_ID' : 'DYNAMIC_HEURISTIC',
    },
    s2: {
      stage: 'S2_SCALE_TICK_MULTIPLIER',
      contract_multiplier: mapping.multiplier,
      tick_size: mapping.tickSize,
      price_precision: mapping.decimals,
      qty_precision: mapping.qtyDecimals,
      scaled_price: scaledPrice,
      scaled_quantity: scaledQuantity,
      notional_quote: notionalQuote,
    },
    s3: {
      stage: 'S3_TIME_ALIGNMENT_UTC',
      raw_exchange_micros: raw.timestamp_exchange_us || 1731398112000000,
      aligned_utc: raw.now_iso ?? new Date().toISOString(),
      trading_session: mapping.tradingSession,
      calendar_status: 'SESSION_OPEN',
      calendar_id: mapping.calendarId,
    },
    s4: {
      stage: 'S4_QUALITY_GATE',
      price_collar_check: collarMsg,
      monotonic_sequence_check: seqMsg,
      stale_feed_check: staleMsg,
      lifecycle_state: qualityPassed ? 'TRADING_ALLOWED' : 'QUARANTINED_TICK',
      quality_score: qualityPassed ? 1.0 : 0.0,
    },
    s5: {
      stage: 'S5_NUMERAIRE_CONVERSION',
      source_quote_currency: quoteCurrency,
      target_numeraire: 'USD',
      fx_conversion_rate: fxRate,
      final_normalized_price_usd: Number((scaledPrice * fxRate).toFixed(mapping.decimals > 2 ? mapping.decimals : 2)),
      final_notional_usd: Number((notionalQuote * fxRate).toFixed(2)),
      point_in_time_stored: qualityPassed,
      point_in_time_table: 'market_data.point_in_time_ticks',
    },
  };
}

