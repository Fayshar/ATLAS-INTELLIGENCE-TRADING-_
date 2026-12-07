import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AlpacaBrokerAdapter,
  BinanceExchangeAdapter,
  BrokerAdapterRegistry,
  BybitExchangeAdapter,
  IbkrBrokerAdapter,
  OkxExchangeAdapter,
  authenticateExternalBroker,
  brokerAdapterRegistry,
  cancelExternalBrokerOrder,
  pollExternalBrokerOrderStatus,
  reconcileExternalBrokerOrders,
  submitExternalBrokerOrder,
} from '../brokerExecutionAdapters.ts';
import { brokerConfigManager } from '../brokerConfigUtility.ts';

const ENV_KEYS = [
  'ATLAS_LIVE_TRADING_ENABLED',
  'BINANCE_API_KEY',
  'BINANCE_API_SECRET',
  'BINANCE_USE_TESTNET',
  'BYBIT_API_KEY',
  'BYBIT_API_SECRET',
  'BYBIT_USE_TESTNET',
  'OKX_API_KEY',
  'OKX_API_SECRET',
  'OKX_PASSPHRASE',
  'OKX_USE_DEMO',
  'ALPACA_API_KEY',
  'ALPACA_API_SECRET',
  'ALPACA_PAPER',
  'IBKR_ENABLED',
  'IBKR_GATEWAY_URL',
  'IBKR_ACCOUNT_ID',
  'IBKR_PAPER',
] as const;

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Broker & Exchange Adapter Hierarchy, Unified Auth, Normalization & Polling', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
    brokerConfigManager.clearCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    for (const k of ENV_KEYS) delete process.env[k];
    brokerConfigManager.clearCache();
  });

  it('registers all 8 approved crypto, equity, and FX adapters through BaseBrokerExchangeAdapter', () => {
    const descriptors = brokerAdapterRegistry.listDescriptors();
    const ids = descriptors.map((d) => d.providerId);
    expect(ids).toEqual(
      expect.arrayContaining([
        'ALPACA',
        'BINANCE',
        'BYBIT',
        'OKX',
        'IBKR',
        'OANDA',
        'DERIV',
        'METAAPI_MT5',
      ])
    );

    const freshRegistry = new BrokerAdapterRegistry();
    expect(freshRegistry.get('binance')).toBeInstanceOf(BinanceExchangeAdapter);
    expect(freshRegistry.get('bybit')).toBeInstanceOf(BybitExchangeAdapter);
    expect(freshRegistry.get('okx')).toBeInstanceOf(OkxExchangeAdapter);
    expect(freshRegistry.get('alpaca')).toBeInstanceOf(AlpacaBrokerAdapter);
    expect(freshRegistry.get('ibkr')).toBeInstanceOf(IbkrBrokerAdapter);
  });

  it('enforces unified authentication & secret redaction across Binance and IBKR gateway handshakes', async () => {
    process.env.BINANCE_API_KEY = 'bn-test-key-999999999';
    process.env.BINANCE_API_SECRET = 'bn-super-secret-value-88888';
    process.env.BINANCE_USE_TESTNET = 'true';

    process.env.IBKR_ENABLED = 'true';
    process.env.IBKR_GATEWAY_URL = 'https://ibkr-gateway.example:5000';
    process.env.IBKR_ACCOUNT_ID = 'DU1234567';
    process.env.IBKR_PAPER = 'true';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('testnet.binance.vision/api/v3/account')) {
        expect((init?.headers as Record<string, string>)['X-MBX-APIKEY']).toBe('bn-test-key-999999999');
        expect(url).toContain('signature=');
        return jsonResponse({ accountType: 'SPOT', canTrade: true, balances: [] });
      }
      if (url.includes('ibkr-gateway.example:5000/v1/api/portfolio/accounts')) {
        return jsonResponse([{ accountId: 'DU1234567' }]);
      }
      if (url.includes('ibkr-gateway.example:5000/v1/api/iserver/auth/status')) {
        return jsonResponse({ authenticated: true, connected: true });
      }
      return jsonResponse({ error: `Unexpected URL ${url}` }, 404);
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const bnAuth = await authenticateExternalBroker('BINANCE', { forceFresh: true });
    expect(bnAuth.authenticated).toBe(true);
    expect(bnAuth.environmentMode).toBe('PAPER_SANDBOX');
    expect(bnAuth.authStrategy).toBe('HMAC_SHA256_QUERY');
    expect(JSON.stringify(bnAuth)).not.toContain('bn-super-secret-value-88888');
    expect(JSON.stringify(bnAuth)).not.toContain('bn-test-key-999999999');

    const ibkrAuth = await authenticateExternalBroker('IBKR', { forceFresh: true });
    expect(ibkrAuth.authenticated).toBe(true);
    expect(ibkrAuth.authStrategy).toBe('GATEWAY_SESSION');
    expect(ibkrAuth.detail).toContain('authenticated');
  });

  it('blocks live external submissions fail-closed when ATLAS_LIVE_TRADING_ENABLED !== true and guards invalid preflight inputs', async () => {
    process.env.ATLAS_LIVE_TRADING_ENABLED = 'false';
    process.env.ALPACA_API_KEY = 'alp-live-key-1234';
    process.env.ALPACA_API_SECRET = 'alp-live-secret-5678';
    process.env.ALPACA_PAPER = 'false'; // Live endpoint configured while ATLAS live lock is active

    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    const liveBlocked = await submitExternalBrokerOrder({
      providerId: 'ALPACA',
      atlasSymbol: 'AAPL',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 5,
      clientOrderId: 'CID-LIVE-LOCK-1',
    });

    expect(liveBlocked.accepted).toBe(false);
    expect(liveBlocked.fsmState).toBe('REJECTED');
    expect(liveBlocked.reason).toContain('LIVE_TRADING_DISABLED');
    expect(fetchMock).not.toHaveBeenCalled();

    // Unsupported symbol & invalid limit price are blocked pre-flight without calling venue
    process.env.ALPACA_PAPER = 'true';
    const badSymbol = await submitExternalBrokerOrder({
      providerId: 'ALPACA',
      atlasSymbol: 'UNKNOWN_PAIR',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 1,
      clientOrderId: 'CID-BAD-SYM',
    });
    expect(badSymbol.accepted).toBe(false);
    expect(badSymbol.fsmState).toBe('REJECTED');

    const missingLimit = await submitExternalBrokerOrder({
      providerId: 'ALPACA',
      atlasSymbol: 'AAPL',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 2,
      clientOrderId: 'CID-BAD-LIM',
    });
    expect(missingLimit.accepted).toBe(false);
    expect(missingLimit.reason).toContain('limitPrice');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits normalized orders across Crypto (Binance/Bybit/OKX) & Equity (Alpaca/IBKR) adapters', async () => {
    process.env.BINANCE_API_KEY = 'bn-key';
    process.env.BINANCE_API_SECRET = 'bn-sec';
    process.env.BINANCE_USE_TESTNET = 'true';

    process.env.BYBIT_API_KEY = 'by-key';
    process.env.BYBIT_API_SECRET = 'by-sec';
    process.env.BYBIT_USE_TESTNET = 'true';

    process.env.OKX_API_KEY = 'okx-key';
    process.env.OKX_API_SECRET = 'okx-sec';
    process.env.OKX_PASSPHRASE = 'okx-pass';
    process.env.OKX_USE_DEMO = 'true';

    process.env.ALPACA_API_KEY = 'alp-key';
    process.env.ALPACA_API_SECRET = 'alp-sec';
    process.env.ALPACA_PAPER = 'true';

    process.env.IBKR_ENABLED = 'true';
    process.env.IBKR_GATEWAY_URL = 'https://ibkr-gw.local:5000';
    process.env.IBKR_ACCOUNT_ID = 'DU998877';

    const captured: Array<{ url: string; method: string; headers?: HeadersInit; body?: string }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      captured.push({
        url,
        method,
        headers: init?.headers,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.includes('testnet.binance.vision/api/v3/order') && method === 'POST') {
        expect(url).toContain('type=LIMIT_MAKER');
        return jsonResponse({
          orderId: 9001,
          clientOrderId: 'CID_BN_1',
          status: 'NEW',
          executedQty: '0',
        });
      }
      if (url.includes('api-testnet.bybit.com/v5/order/create')) {
        const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsed.timeInForce).toBe('PostOnly');
        return jsonResponse({
          retCode: 0,
          result: { orderId: 'BYB-555', orderLinkId: 'CID_BY_1' },
        });
      }
      if (url.includes('okx.com/api/v5/trade/order')) {
        const hdrs = init?.headers as Record<string, string>;
        expect(hdrs['x-simulated-trading']).toBe('1');
        const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsed.ordType).toBe('post_only');
        return jsonResponse({
          code: '0',
          data: [{ sCode: '0', ordId: 'OKX-777', clOrdId: 'CIDOKX1' }],
        });
      }
      if (url.includes('paper-api.alpaca.markets/v2/orders') && method === 'POST') {
        return jsonResponse({
          id: 'ALP-111',
          client_order_id: 'CID_ALP_1',
          status: 'accepted',
          filled_qty: '0',
        });
      }
      if (url.includes('/v1/api/iserver/secdef/search')) {
        return jsonResponse([{ conid: 265598 }]);
      }
      if (url.includes('/v1/api/iserver/account/DU998877/orders')) {
        return jsonResponse([{ order_id: 'IBKR-321', order_status: 'Submitted' }]);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    const bn = await submitExternalBrokerOrder({
      providerId: 'BINANCE',
      atlasSymbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: 64000,
      quantity: 0.1,
      postOnly: true,
      clientOrderId: 'CID-BN-1',
    });
    expect(bn.accepted).toBe(true);
    expect(bn.externalOrderId).toBe('9001');
    expect(bn.fsmState).toBe('ACKNOWLEDGED');

    const bybit = await submitExternalBrokerOrder({
      providerId: 'BYBIT',
      atlasSymbol: 'ETH/USD',
      side: 'SELL',
      orderType: 'LIMIT',
      limitPrice: 3200,
      quantity: 1,
      postOnly: true,
      clientOrderId: 'CID-BY-1',
    });
    expect(bybit.accepted).toBe(true);
    expect(bybit.externalOrderId).toBe('BYB-555');

    const okx = await submitExternalBrokerOrder({
      providerId: 'OKX',
      atlasSymbol: 'BTC/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: 64100,
      quantity: 0.05,
      postOnly: true,
      clientOrderId: 'CID-OKX-1',
    });
    expect(okx.accepted).toBe(true);
    expect(okx.externalOrderId).toBe('OKX-777');

    const alpaca = await submitExternalBrokerOrder({
      providerId: 'ALPACA',
      atlasSymbol: 'AAPL',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 2,
      clientOrderId: 'CID-ALP-1',
    });
    expect(alpaca.accepted).toBe(true);
    expect(alpaca.externalOrderId).toBe('ALP-111');

    const ibkr = await submitExternalBrokerOrder({
      providerId: 'IBKR',
      atlasSymbol: 'NVDA',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: 130,
      quantity: 4,
      clientOrderId: 'CID-IBKR-1',
    });
    expect(ibkr.accepted).toBe(true);
    expect(ibkr.externalOrderId).toBe('IBKR-321');
    expect(captured.length).toBe(6);
  });

  it('transitions timeout submissions fail-closed to UNKNOWN without blind retries', async () => {
    process.env.ALPACA_API_KEY = 'alp-key';
    process.env.ALPACA_API_SECRET = 'alp-sec';
    process.env.ALPACA_PAPER = 'true';

    globalThis.fetch = vi.fn(async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;

    const timedOut = await submitExternalBrokerOrder({
      providerId: 'ALPACA',
      atlasSymbol: 'SPY',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 3,
      clientOrderId: 'CID-TMO-1',
    });

    expect(timedOut.accepted).toBe(false);
    expect(timedOut.uncertain).toBe(true);
    expect(timedOut.fsmState).toBe('UNKNOWN');
    expect(timedOut.reason).toContain('ORDER_STATE_UNCERTAIN');
  });

  it('polls real-time statuses across venues, maps to 12-state Order FSM, reconciles batches, and cancels orders', async () => {
    process.env.BINANCE_API_KEY = 'bn-key';
    process.env.BINANCE_API_SECRET = 'bn-sec';
    process.env.ALPACA_API_KEY = 'alp-key';
    process.env.ALPACA_API_SECRET = 'alp-sec';
    process.env.IBKR_ENABLED = 'true';
    process.env.IBKR_GATEWAY_URL = 'https://ibkr-gw.local:5000';
    process.env.IBKR_ACCOUNT_ID = 'DU111';

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('testnet.binance.vision/api/v3/order') && method === 'GET') {
        if (url.includes('orderId=101')) {
          return jsonResponse({
            orderId: 101,
            clientOrderId: 'C101',
            symbol: 'BTCUSDT',
            status: 'PARTIALLY_FILLED',
            origQty: '1.0',
            executedQty: '0.4',
            cummulativeQuoteQty: '25600',
          });
        }
        return jsonResponse({ msg: 'Rate limit' }, 429, { 'Retry-After': '3' });
      }

      if (url.includes('testnet.binance.vision/api/v3/order') && method === 'DELETE') {
        return jsonResponse({ orderId: 101, status: 'CANCELED' });
      }

      if (url.includes('paper-api.alpaca.markets/v2/orders/ALP-FILLED')) {
        return jsonResponse({
          id: 'ALP-FILLED',
          client_order_id: 'C-ALP-1',
          symbol: 'AAPL',
          status: 'filled',
          qty: '10',
          filled_qty: '10',
          filled_avg_price: '215.50',
        });
      }

      if (url.includes('paper-api.alpaca.markets/v2/orders/ALP-MISSING')) {
        return jsonResponse({ message: 'order not found' }, 404);
      }

      if (url.includes('/v1/api/iserver/account/order/status/IB-CANC')) {
        return jsonResponse({
          order_id: 'IB-CANC',
          order_status: 'PendingCancel',
          symbol: 'NVDA',
          total_size: 5,
          cum_fill: 0,
        });
      }

      return jsonResponse({}, 500);
    }) as typeof fetch;

    const partialPoll = await pollExternalBrokerOrderStatus('BINANCE', {
      externalOrderId: '101',
      atlasSymbol: 'BTC/USD',
    });
    expect(partialPoll.found).toBe(true);
    expect(partialPoll.normalizedStatus).toBe('PARTIALLY_FILLED');
    expect(partialPoll.fsmState).toBe('PARTIALLY_FILLED');
    expect(partialPoll.terminal).toBe(false);
    expect(partialPoll.cumulativeFilledQty).toBe(0.4);
    expect(partialPoll.remainingQty).toBe(0.6);
    expect(partialPoll.avgFillPrice).toBe(64000);

    const rateLimitedPoll = await pollExternalBrokerOrderStatus('BINANCE', {
      externalOrderId: '102',
      atlasSymbol: 'BTC/USD',
    });
    expect(rateLimitedPoll.found).toBe(false);
    expect(rateLimitedPoll.fsmState).toBe('UNKNOWN');
    expect(rateLimitedPoll.recommendedPollAfterMs).toBe(3000);

    const ibkrCancelPending = await pollExternalBrokerOrderStatus('IBKR', {
      externalOrderId: 'IB-CANC',
    });
    expect(ibkrCancelPending.normalizedStatus).toBe('CANCEL_PENDING');
    expect(ibkrCancelPending.fsmState).toBe('CANCEL_PENDING');
    expect(ibkrCancelPending.terminal).toBe(false);

    const batch = await reconcileExternalBrokerOrders('ALPACA', [
      { externalOrderId: 'ALP-FILLED', atlasSymbol: 'AAPL' },
      { externalOrderId: 'ALP-MISSING', atlasSymbol: 'SPY' },
    ]);
    expect(batch.polledCount).toBe(2);
    expect(batch.terminalCount).toBe(1);
    expect(batch.uncertainCount).toBe(1);
    expect(batch.polls[0].fsmState).toBe('FILLED');
    expect(batch.polls[0].terminal).toBe(true);
    expect(batch.polls[1].fsmState).toBe('RECONCILIATION_REQUIRED');

    const cancel = await cancelExternalBrokerOrder({
      providerId: 'BINANCE',
      externalOrderId: '101',
      symbol: 'BTC/USD',
    });
    expect(cancel.canceled).toBe(true);
  });
});
