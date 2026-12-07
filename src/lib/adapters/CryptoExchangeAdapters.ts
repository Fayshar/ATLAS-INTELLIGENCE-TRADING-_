import { brokerConfigManager } from '../brokerConfigUtility.ts';
import { BaseBrokerExchangeAdapter } from './BaseBrokerExchangeAdapter.ts';
import type {
  AdapterCredentialsHandle,
  AdapterDescriptor,
  BrokerAccountSnapshot,
  BrokerSymbolMappingResult,
  ExternalOrderCancelResult,
  ExternalOrderSubmissionInput,
  ExternalOrderSubmissionResult,
  NormalizedOrderStatusPoll,
  NormalizedPollingStatus,
  OrderStatusPollInput,
} from './types.ts';

const CRYPTO_SPOT_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  'BTC/USD': { brokerSymbol: 'BTCUSDT', assetClass: 'SPOT_CRYPTO' },
  'ETH/USD': { brokerSymbol: 'ETHUSDT', assetClass: 'SPOT_CRYPTO' },
  'SOL/USD': { brokerSymbol: 'SOLUSDT', assetClass: 'SPOT_CRYPTO' },
  'BNB/USD': { brokerSymbol: 'BNBUSDT', assetClass: 'SPOT_CRYPTO' },
  'XRP/USD': { brokerSymbol: 'XRPUSDT', assetClass: 'SPOT_CRYPTO' },
};

const OKX_SPOT_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  'BTC/USD': { brokerSymbol: 'BTC-USDT', assetClass: 'SPOT_CRYPTO' },
  'ETH/USD': { brokerSymbol: 'ETH-USDT', assetClass: 'SPOT_CRYPTO' },
  'SOL/USD': { brokerSymbol: 'SOL-USDT', assetClass: 'SPOT_CRYPTO' },
  'BNB/USD': { brokerSymbol: 'BNB-USDT', assetClass: 'SPOT_CRYPTO' },
  'XRP/USD': { brokerSymbol: 'XRP-USDT', assetClass: 'SPOT_CRYPTO' },
};

// ---------------------------------------------------------------------------
// 1. Binance Spot & Testnet Adapter
// ---------------------------------------------------------------------------
export class BinanceExchangeAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'BINANCE',
    displayName: 'Binance Spot & Testnet Execution API',
    venueCategory: 'CRYPTO',
    authStrategy: 'HMAC_SHA256_QUERY',
    timeoutMs: 5000,
    supportsPostOnly: true,
    supportsOrderStatusPolling: true,
    symbolTable: CRYPTO_SPOT_SYMBOLS,
  };

  private signQuery(apiSecret: string, extraParams: URLSearchParams): string {
    extraParams.set('timestamp', String(Date.now()));
    extraParams.set('recvWindow', '5000');
    const qs = extraParams.toString();
    const sig = this.computeHmacSha256Hex(apiSecret, qs);
    return `${qs}&signature=${sig}`;
  }

  private normalizeBinanceStatus(rawStatus: string): NormalizedPollingStatus {
    const s = rawStatus.toUpperCase();
    if (s === 'NEW') return 'ACKNOWLEDGED';
    if (s === 'PARTIALLY_FILLED') return 'PARTIALLY_FILLED';
    if (s === 'FILLED') return 'FILLED';
    if (s === 'PENDING_CANCEL') return 'CANCEL_PENDING';
    if (s === 'CANCELED' || s === 'CANCELLED') return 'CANCELLED';
    if (s === 'REJECTED') return 'REJECTED';
    if (s === 'EXPIRED' || s === 'EXPIRED_IN_MATCH') return 'EXPIRED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();

    const [accRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(
        `${creds.endpointBase}/api/v3/account?${this.signQuery(apiSecret, new URLSearchParams())}`,
        { headers: { 'X-MBX-APIKEY': apiKey } }
      ),
      this.fetchWithTimeout(
        `${creds.endpointBase}/api/v3/openOrders?${this.signQuery(apiSecret, new URLSearchParams())}`,
        { headers: { 'X-MBX-APIKEY': apiKey } }
      ),
    ]);

    if (!accRes.ok) {
      throw new Error(`Binance /api/v3/account failed with HTTP ${accRes.status}.`);
    }

    const acc = (await accRes.json()) as {
      accountType?: string;
      canTrade?: boolean;
      balances?: Array<{ asset: string; free: string; locked: string }>;
    };
    const ordArr = ordRes.ok
      ? ((await ordRes.json()) as Array<{
          orderId: number | string;
          clientOrderId?: string;
          symbol: string;
          side: string;
          type: string;
          origQty: string;
          executedQty: string;
          price: string;
          status: string;
          time?: number;
        }>)
      : [];

    const nonZeroBalances = (acc.balances ?? []).filter(
      (b) => Number(b.free) + Number(b.locked) > 0
    );
    const usdtBal = nonZeroBalances.find((b) => b.asset === 'USDT' || b.asset === 'USDC');
    const freeUsd = usdtBal ? Number(usdtBal.free) : 0;
    const totalUsd = usdtBal ? Number(usdtBal.free) + Number(usdtBal.locked) : 0;

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: usdtBal?.asset ?? 'USDT',
      cashBalance: freeUsd,
      equity: totalUsd,
      buyingPower: freeUsd,
      status: acc.canTrade ? 'TRADING_ENABLED' : acc.accountType ?? 'SPOT',
      openPositions: nonZeroBalances
        .filter((b) => b.asset !== 'USDT' && b.asset !== 'USDC')
        .map((b) => ({
          symbol: b.asset,
          side: 'LONG' as const,
          quantity: Number(b.free) + Number(b.locked),
          avgEntryPrice: 0,
          marketValueUsd: 0,
          unrealizedPnlUsd: 0,
        })),
      openOrders: ordArr.map((o) => ({
        externalOrderId: String(o.orderId),
        clientOrderId: o.clientOrderId ?? null,
        symbol: o.symbol,
        side: o.side === 'SELL' ? 'SELL' : 'BUY',
        orderType: o.type,
        quantity: Number(o.origQty ?? 0),
        filledQuantity: Number(o.executedQty ?? 0),
        limitPrice: Number(o.price ?? 0) || null,
        status: o.status,
        createdAtIso: o.time ? new Date(o.time).toISOString() : null,
      })),
      fetchedAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
    };
  }

  protected async doSubmitOrder(
    creds: AdapterCredentialsHandle,
    input: ExternalOrderSubmissionInput,
    mapping: BrokerSymbolMappingResult,
    startedAt: number
  ): Promise<ExternalOrderSubmissionResult> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';

    const params = new URLSearchParams({
      symbol: mapping.brokerSymbol,
      side: input.side,
      type:
        input.orderType === 'LIMIT'
          ? input.postOnly
            ? 'LIMIT_MAKER'
            : 'LIMIT'
          : 'MARKET',
      quantity: String(input.quantity),
      newClientOrderId: this.sanitizeClientOrderId(input.clientOrderId, 36),
    });

    if (input.orderType === 'LIMIT' && input.limitPrice) {
      if (!input.postOnly) {
        params.set('timeInForce', input.timeInForce === 'IOC' ? 'IOC' : input.timeInForce === 'FOK' ? 'FOK' : 'GTC');
      }
      params.set('price', String(input.limitPrice));
    }

    const signedQs = this.signQuery(apiSecret, params);
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/api/v3/order?${signedQs}`,
      {
        method: 'POST',
        headers: { 'X-MBX-APIKEY': apiKey },
      }
    );
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    if (!res.ok) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `Binance rejected order (HTTP ${res.status}): ${String(json.msg ?? 'Unknown reason')}`,
        safeJson
      );
    }

    const extStatus = String(json.status ?? 'NEW').toUpperCase();
    const executedQty = Number(json.executedQty ?? 0);
    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(json.orderId ?? input.clientOrderId),
      clientOrderId: String(json.clientOrderId ?? input.clientOrderId),
      brokerSymbol: mapping.brokerSymbol,
      status:
        extStatus === 'FILLED'
          ? 'FILLED'
          : extStatus === 'PARTIALLY_FILLED'
          ? 'PARTIALLY_FILLED'
          : 'NEW',
      filledQuantity: executedQty,
      executedPrice:
        json.cummulativeQuoteQty && executedQty > 0
          ? Number((Number(json.cummulativeQuoteQty) / executedQty).toFixed(6))
          : null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Binance accepted ${input.side} ${input.quantity} ${mapping.brokerSymbol} (${extStatus}).`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();
    const venueSym = mapping?.brokerSymbol ?? (input.atlasSymbol ? input.atlasSymbol.replace('/', '').toUpperCase() : '');

    if (!venueSym) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: 'UNKNOWN',
        venueStatus: 'SYMBOL_REQUIRED',
        normalizedStatus: 'UNKNOWN',
        fsmState: 'RECONCILIATION_REQUIRED',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: null,
        reason: 'Binance order status polling requires symbol (e.g. BTC/USD or BTCUSDT).',
        diagnosticPayload: {},
      };
    }

    const params = new URLSearchParams({ symbol: venueSym });
    if (/^\d+$/.test(input.externalOrderId)) {
      params.set('orderId', input.externalOrderId);
    } else if (input.clientOrderId) {
      params.set('origClientOrderId', this.sanitizeClientOrderId(input.clientOrderId, 36));
    } else {
      params.set('origClientOrderId', this.sanitizeClientOrderId(input.externalOrderId, 36));
    }

    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/api/v3/order?${this.signQuery(apiSecret, params)}`,
      { headers: { 'X-MBX-APIKEY': apiKey } }
    );
    const json = (await res.json().catch(() => ({}))) as {
      orderId?: number | string;
      clientOrderId?: string;
      symbol?: string;
      status?: string;
      origQty?: string;
      executedQty?: string;
      cummulativeQuoteQty?: string;
      price?: string;
      msg?: string;
    };

    if (!res.ok) {
      const notFound = res.status === 400 || res.status === 404;
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: venueSym,
        venueStatus: `HTTP_${res.status}`,
        normalizedStatus: 'UNKNOWN',
        fsmState: notFound ? 'RECONCILIATION_REQUIRED' : 'UNKNOWN',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: this.parseRetryAfterMs(res) ?? 2000,
        reason: `Binance order status poll failed (HTTP ${res.status}): ${json.msg ?? 'Unknown'}`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
      };
    }

    const venueStatus = String(json.status ?? 'UNKNOWN').toUpperCase();
    const normalizedStatus = this.normalizeBinanceStatus(venueStatus);
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Number(json.origQty ?? 0);
    const cumulativeFilledQty = Number(json.executedQty ?? 0);
    const remainingQty = Math.max(0, Number((orderedQuantity - cumulativeFilledQty).toFixed(8)));
    const avgFillPrice =
      json.cummulativeQuoteQty && cumulativeFilledQty > 0
        ? Number((Number(json.cummulativeQuoteQty) / cumulativeFilledQty).toFixed(6))
        : Number(json.price ?? 0) || null;

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(json.orderId ?? input.externalOrderId),
      clientOrderId: json.clientOrderId ?? input.clientOrderId ?? null,
      brokerSymbol: json.symbol ?? venueSym,
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity,
      cumulativeFilledQty,
      remainingQty,
      avgFillPrice,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: terminal ? null : 1000,
      reason: `Binance order ${String(json.orderId ?? input.externalOrderId)} is ${venueStatus} (filled ${cumulativeFilledQty}/${orderedQuantity}).`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    if (!input.symbol) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: 'Binance order cancellation requires symbol (e.g., BTCUSDT).',
      };
    }
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const mapped = this.mapSymbol(input.symbol);
    const venueSym = mapped.supported ? mapped.brokerSymbol : input.symbol.toUpperCase();
    const params = new URLSearchParams({
      symbol: venueSym,
      orderId: input.externalOrderId,
    });
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/api/v3/order?${this.signQuery(apiSecret, params)}`,
      {
        method: 'DELETE',
        headers: { 'X-MBX-APIKEY': apiKey },
      }
    );
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(
          `Binance cancel failed (HTTP ${res.status}): ${JSON.stringify(errJson)}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled Binance order ${input.externalOrderId} (${venueSym}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. Bybit v5 Unified & Testnet Adapter
// ---------------------------------------------------------------------------
export class BybitExchangeAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'BYBIT',
    displayName: 'Bybit v5 Unified & Testnet API (Maker-Only / Sandbox)',
    venueCategory: 'CRYPTO',
    authStrategy: 'HMAC_SHA256_HEADER',
    timeoutMs: 5000,
    supportsPostOnly: true,
    supportsOrderStatusPolling: true,
    symbolTable: CRYPTO_SPOT_SYMBOLS,
  };

  private buildHeaders(apiKey: string, apiSecret: string, payload: string): Record<string, string> {
    const timestamp = String(Date.now());
    const recvWindow = '5000';
    const sign = this.computeHmacSha256Hex(
      apiSecret,
      `${timestamp}${apiKey}${recvWindow}${payload}`
    );
    return {
      'Content-Type': 'application/json',
      'X-BAPI-API-KEY': apiKey,
      'X-BAPI-SIGN': sign,
      'X-BAPI-TIMESTAMP': timestamp,
      'X-BAPI-RECV-WINDOW': recvWindow,
    };
  }

  private normalizeBybitStatus(rawStatus: string): NormalizedPollingStatus {
    const s = rawStatus.toLowerCase();
    if (s === 'created' || s === 'untriggered') return 'NEW';
    if (s === 'new' || s === 'active') return 'ACKNOWLEDGED';
    if (s === 'partiallyfilled') return 'PARTIALLY_FILLED';
    if (s === 'filled') return 'FILLED';
    if (s === 'cancelled' || s === 'partiallyfilledcanceled' || s === 'deactivated') return 'CANCELLED';
    if (s === 'rejected') return 'REJECTED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();
    const walletQs = 'accountType=UNIFIED';
    const orderQs = 'category=spot';

    const [walletRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(`${creds.endpointBase}/v5/account/wallet-balance?${walletQs}`, {
        headers: this.buildHeaders(apiKey, apiSecret, walletQs),
      }),
      this.fetchWithTimeout(`${creds.endpointBase}/v5/order/realtime?${orderQs}`, {
        headers: this.buildHeaders(apiKey, apiSecret, orderQs),
      }),
    ]);

    if (!walletRes.ok) {
      throw new Error(`Bybit /v5/account/wallet-balance failed with HTTP ${walletRes.status}.`);
    }

    const walletJson = (await walletRes.json()) as {
      retCode?: number;
      retMsg?: string;
      result?: {
        list?: Array<{
          totalEquity?: string;
          totalAvailableBalance?: string;
          coin?: Array<{ coin?: string; walletBalance?: string; equity?: string; usdValue?: string }>;
        }>;
      };
    };
    if (walletJson.retCode !== 0) {
      throw new Error(`Bybit rejected account query: ${walletJson.retMsg ?? 'Unknown error'}`);
    }

    const ordJson = ordRes.ok
      ? ((await ordRes.json()) as {
          result?: {
            list?: Array<{
              orderId?: string;
              orderLinkId?: string;
              symbol?: string;
              side?: string;
              orderType?: string;
              qty?: string;
              cumExecQty?: string;
              price?: string;
              orderStatus?: string;
              createdTime?: string;
            }>;
          };
        })
      : { result: { list: [] } };

    const account = walletJson.result?.list?.[0];
    const coins = account?.coin ?? [];

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: 'USDT',
      cashBalance: Number(account?.totalAvailableBalance ?? 0),
      equity: Number(account?.totalEquity ?? 0),
      buyingPower: Number(account?.totalAvailableBalance ?? 0),
      status: 'UNIFIED_ACTIVE',
      openPositions: coins
        .filter((c) => Number(c.walletBalance ?? 0) > 0 && c.coin !== 'USDT')
        .map((c) => ({
          symbol: c.coin ?? 'ASSET',
          side: 'LONG' as const,
          quantity: Number(c.walletBalance ?? 0),
          avgEntryPrice: 0,
          marketValueUsd: Number(c.usdValue ?? 0),
          unrealizedPnlUsd: 0,
        })),
      openOrders: (ordJson.result?.list ?? []).map((o) => ({
        externalOrderId: o.orderId ?? '',
        clientOrderId: o.orderLinkId ?? null,
        symbol: o.symbol ?? 'BTCUSDT',
        side: o.side?.toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
        orderType: (o.orderType ?? 'LIMIT').toUpperCase(),
        quantity: Number(o.qty ?? 0),
        filledQuantity: Number(o.cumExecQty ?? 0),
        limitPrice: Number(o.price ?? 0) || null,
        status: o.orderStatus ?? 'NEW',
        createdAtIso: o.createdTime ? new Date(Number(o.createdTime)).toISOString() : null,
      })),
      fetchedAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
    };
  }

  protected async doSubmitOrder(
    creds: AdapterCredentialsHandle,
    input: ExternalOrderSubmissionInput,
    mapping: BrokerSymbolMappingResult,
    startedAt: number
  ): Promise<ExternalOrderSubmissionResult> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';

    const bodyPayload: Record<string, unknown> = {
      category: 'spot',
      symbol: mapping.brokerSymbol,
      side: input.side === 'SELL' ? 'Sell' : 'Buy',
      orderType: input.orderType === 'LIMIT' ? 'Limit' : 'Market',
      qty: String(input.quantity),
      orderLinkId: this.sanitizeClientOrderId(input.clientOrderId, 36),
    };
    if (input.orderType === 'LIMIT' && input.limitPrice) {
      bodyPayload.price = String(input.limitPrice);
      if (input.postOnly) {
        bodyPayload.timeInForce = 'PostOnly';
      } else if (input.timeInForce) {
        bodyPayload.timeInForce = input.timeInForce;
      }
    }

    const bodyStr = JSON.stringify(bodyPayload);
    const res = await this.fetchWithTimeout(`${creds.endpointBase}/v5/order/create`, {
      method: 'POST',
      headers: this.buildHeaders(apiKey, apiSecret, bodyStr),
      body: bodyStr,
    });
    const json = (await res.json().catch(() => ({}))) as {
      retCode?: number;
      retMsg?: string;
      result?: { orderId?: string; orderLinkId?: string };
    };
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    if (!res.ok || json.retCode !== 0) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `Bybit rejected order: ${json.retMsg ?? `HTTP ${res.status}`}`,
        safeJson
      );
    }

    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(json.result?.orderId ?? input.clientOrderId),
      clientOrderId: String(json.result?.orderLinkId ?? input.clientOrderId),
      brokerSymbol: mapping.brokerSymbol,
      status: input.orderType === 'LIMIT' ? 'NEW' : 'FILLED',
      filledQuantity: input.orderType === 'LIMIT' ? 0 : input.quantity,
      executedPrice: input.limitPrice ?? null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Bybit v5 accepted ${input.side} ${input.quantity} ${mapping.brokerSymbol}.`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const params = new URLSearchParams({ category: 'spot', orderId: input.externalOrderId });
    if (mapping?.brokerSymbol) params.set('symbol', mapping.brokerSymbol);
    const qs = params.toString();

    const realtimeRes = await this.fetchWithTimeout(
      `${creds.endpointBase}/v5/order/realtime?${qs}`,
      { headers: this.buildHeaders(apiKey, apiSecret, qs) }
    );
    const realtimeJson = (await realtimeRes.json().catch(() => ({}))) as {
      retCode?: number;
      retMsg?: string;
      result?: {
        list?: Array<{
          orderId?: string;
          orderLinkId?: string;
          symbol?: string;
          orderStatus?: string;
          qty?: string;
          cumExecQty?: string;
          avgPrice?: string;
          price?: string;
        }>;
      };
    };

    let matched = realtimeJson.result?.list?.[0];
    let diagPayload: Record<string, unknown> = realtimeJson as unknown as Record<string, unknown>;

    if (!matched) {
      const historyRes = await this.fetchWithTimeout(
        `${creds.endpointBase}/v5/order/history?${qs}`,
        { headers: this.buildHeaders(apiKey, apiSecret, qs) }
      );
      if (historyRes.ok) {
        const histJson = (await historyRes.json().catch(() => ({}))) as typeof realtimeJson;
        matched = histJson.result?.list?.[0];
        diagPayload = histJson as unknown as Record<string, unknown>;
      }
    }

    if (!matched) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: mapping?.brokerSymbol ?? input.atlasSymbol ?? 'UNKNOWN',
        venueStatus: realtimeJson.retMsg ?? 'NOT_FOUND',
        normalizedStatus: 'UNKNOWN',
        fsmState: 'RECONCILIATION_REQUIRED',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: 2000,
        reason: `Bybit order ${input.externalOrderId} not found in realtime or history endpoints.`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(diagPayload),
      };
    }

    const venueStatus = matched.orderStatus ?? 'Unknown';
    const normalizedStatus = this.normalizeBybitStatus(venueStatus);
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Number(matched.qty ?? 0);
    const cumulativeFilledQty = Number(matched.cumExecQty ?? 0);
    const avgFillPrice = Number(matched.avgPrice ?? matched.price ?? 0) || null;

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: matched.orderId ?? input.externalOrderId,
      clientOrderId: matched.orderLinkId ?? input.clientOrderId ?? null,
      brokerSymbol: matched.symbol ?? mapping?.brokerSymbol ?? 'BTCUSDT',
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity,
      cumulativeFilledQty,
      remainingQty: Math.max(0, Number((orderedQuantity - cumulativeFilledQty).toFixed(8))),
      avgFillPrice,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: terminal ? null : 1000,
      reason: `Bybit order ${matched.orderId ?? input.externalOrderId} is ${venueStatus} (filled ${cumulativeFilledQty}/${orderedQuantity}).`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(diagPayload),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    if (!input.symbol) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: 'Bybit order cancellation requires symbol.',
      };
    }
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const mapped = this.mapSymbol(input.symbol);
    const venueSym = mapped.supported ? mapped.brokerSymbol : input.symbol.toUpperCase();
    const bodyStr = JSON.stringify({
      category: 'spot',
      symbol: venueSym,
      orderId: input.externalOrderId,
    });
    const res = await this.fetchWithTimeout(`${creds.endpointBase}/v5/order/cancel`, {
      method: 'POST',
      headers: this.buildHeaders(apiKey, apiSecret, bodyStr),
      body: bodyStr,
    });
    const json = (await res.json().catch(() => ({}))) as { retCode?: number; retMsg?: string };
    if (!res.ok || json.retCode !== 0) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(
          `Bybit cancel failed: ${json.retMsg ?? `HTTP ${res.status}`}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled Bybit order ${input.externalOrderId} (${venueSym}).`,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. OKX v5 Unified & Demo Trading Adapter
// ---------------------------------------------------------------------------
export class OkxExchangeAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'OKX',
    displayName: 'OKX v5 Unified & Demo API (Maker-Only / Sandbox)',
    venueCategory: 'CRYPTO',
    authStrategy: 'PASSPHRASE_HMAC_BASE64',
    timeoutMs: 5000,
    supportsPostOnly: true,
    supportsOrderStatusPolling: true,
    symbolTable: OKX_SPOT_SYMBOLS,
  };

  private buildHeaders(params: {
    apiKey: string;
    apiSecret: string;
    passphrase: string;
    method: 'GET' | 'POST';
    requestPath: string;
    bodyStr?: string;
    isDemo: boolean;
  }): Record<string, string> {
    const timestamp = new Date().toISOString();
    const signPayload = `${timestamp}${params.method}${params.requestPath}${params.bodyStr ?? ''}`;
    const sign = this.computeHmacSha256Base64(params.apiSecret, signPayload);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'OK-ACCESS-KEY': params.apiKey,
      'OK-ACCESS-SIGN': sign,
      'OK-ACCESS-TIMESTAMP': timestamp,
      'OK-ACCESS-PASSPHRASE': params.passphrase,
    };
    if (params.isDemo) {
      headers['x-simulated-trading'] = '1';
    }
    return headers;
  }

  private normalizeOkxStatus(rawState: string): NormalizedPollingStatus {
    const s = rawState.toLowerCase();
    if (s === 'live') return 'ACKNOWLEDGED';
    if (s === 'partially_filled') return 'PARTIALLY_FILLED';
    if (s === 'filled') return 'FILLED';
    if (s === 'canceled' || s === 'mmp_canceled') return 'CANCELLED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const passphrase = creds.getSecretValue('passphrase')!;
    const isDemo = creds.isSandboxOrPaper;
    const environmentMode = isDemo ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();

    const [balRes, posRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(`${creds.endpointBase}/api/v5/account/balance`, {
        headers: this.buildHeaders({
          apiKey,
          apiSecret,
          passphrase,
          method: 'GET',
          requestPath: '/api/v5/account/balance',
          isDemo,
        }),
      }),
      this.fetchWithTimeout(`${creds.endpointBase}/api/v5/account/positions`, {
        headers: this.buildHeaders({
          apiKey,
          apiSecret,
          passphrase,
          method: 'GET',
          requestPath: '/api/v5/account/positions',
          isDemo,
        }),
      }),
      this.fetchWithTimeout(`${creds.endpointBase}/api/v5/trade/orders-pending`, {
        headers: this.buildHeaders({
          apiKey,
          apiSecret,
          passphrase,
          method: 'GET',
          requestPath: '/api/v5/trade/orders-pending',
          isDemo,
        }),
      }),
    ]);

    if (!balRes.ok) {
      throw new Error(`OKX /api/v5/account/balance failed with HTTP ${balRes.status}.`);
    }

    const balJson = (await balRes.json()) as {
      code?: string;
      msg?: string;
      data?: Array<{
        totalEq?: string;
        details?: Array<{ ccy?: string; availBal?: string; eq?: string }>;
      }>;
    };
    if (balJson.code !== '0') {
      throw new Error(`OKX balance rejected: ${balJson.msg ?? 'Unknown error'}`);
    }

    const posJson = posRes.ok
      ? ((await posRes.json()) as {
          data?: Array<{
            instId?: string;
            posSide?: string;
            pos?: string;
            avgPx?: string;
            upl?: string;
          }>;
        })
      : { data: [] };

    const ordJson = ordRes.ok
      ? ((await ordRes.json()) as {
          data?: Array<{
            ordId?: string;
            clOrdId?: string;
            instId?: string;
            side?: string;
            ordType?: string;
            sz?: string;
            accFillSz?: string;
            px?: string;
            state?: string;
            cTime?: string;
          }>;
        })
      : { data: [] };

    const entry = balJson.data?.[0];
    const usdt = entry?.details?.find((d) => d.ccy === 'USDT');

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: 'USDT',
      cashBalance: Number(usdt?.availBal ?? entry?.totalEq ?? 0),
      equity: Number(entry?.totalEq ?? 0),
      buyingPower: Number(usdt?.availBal ?? entry?.totalEq ?? 0),
      status: isDemo ? 'DEMO_ACTIVE' : 'LIVE_ACTIVE',
      openPositions: (posJson.data ?? []).map((p) => {
        const qty = Number(p.pos ?? 0);
        return {
          symbol: p.instId ?? 'BTC-USDT',
          side: qty < 0 || p.posSide === 'short' ? ('SHORT' as const) : ('LONG' as const),
          quantity: Math.abs(qty),
          avgEntryPrice: Number(p.avgPx ?? 0),
          marketValueUsd: 0,
          unrealizedPnlUsd: Number(p.upl ?? 0),
        };
      }),
      openOrders: (ordJson.data ?? []).map((o) => ({
        externalOrderId: o.ordId ?? '',
        clientOrderId: o.clOrdId ?? null,
        symbol: o.instId ?? 'BTC-USDT',
        side: o.side?.toLowerCase() === 'sell' ? 'SELL' : 'BUY',
        orderType: (o.ordType ?? 'LIMIT').toUpperCase(),
        quantity: Number(o.sz ?? 0),
        filledQuantity: Number(o.accFillSz ?? 0),
        limitPrice: Number(o.px ?? 0) || null,
        status: (o.state ?? 'LIVE').toUpperCase(),
        createdAtIso: o.cTime ? new Date(Number(o.cTime)).toISOString() : null,
      })),
      fetchedAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
    };
  }

  protected async doSubmitOrder(
    creds: AdapterCredentialsHandle,
    input: ExternalOrderSubmissionInput,
    mapping: BrokerSymbolMappingResult,
    startedAt: number
  ): Promise<ExternalOrderSubmissionResult> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const passphrase = creds.getSecretValue('passphrase')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const requestPath = '/api/v5/trade/order';

    const bodyPayload: Record<string, unknown> = {
      instId: mapping.brokerSymbol,
      tdMode: 'cash',
      side: input.side.toLowerCase(),
      ordType:
        input.orderType === 'LIMIT'
          ? input.postOnly
            ? 'post_only'
            : input.timeInForce === 'IOC'
            ? 'ioc'
            : input.timeInForce === 'FOK'
            ? 'fok'
            : 'limit'
          : 'market',
      sz: String(input.quantity),
      clOrdId: this.sanitizeClientOrderId(input.clientOrderId, 32, true),
    };
    if (input.orderType === 'LIMIT' && input.limitPrice) {
      bodyPayload.px = String(input.limitPrice);
    }

    const bodyStr = JSON.stringify(bodyPayload);
    const res = await this.fetchWithTimeout(`${creds.endpointBase}${requestPath}`, {
      method: 'POST',
      headers: this.buildHeaders({
        apiKey,
        apiSecret,
        passphrase,
        method: 'POST',
        requestPath,
        bodyStr,
        isDemo: creds.isSandboxOrPaper,
      }),
      body: bodyStr,
    });
    const json = (await res.json().catch(() => ({}))) as {
      code?: string;
      msg?: string;
      data?: Array<{ ordId?: string; clOrdId?: string; sCode?: string; sMsg?: string }>;
    };
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    const first = json.data?.[0];
    if (!res.ok || json.code !== '0' || (first?.sCode && first.sCode !== '0')) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `OKX rejected order: ${first?.sMsg || json.msg || `HTTP ${res.status}`}`,
        safeJson
      );
    }

    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(first?.ordId ?? input.clientOrderId),
      clientOrderId: String(first?.clOrdId ?? input.clientOrderId),
      brokerSymbol: mapping.brokerSymbol,
      status: input.orderType === 'LIMIT' ? 'NEW' : 'FILLED',
      filledQuantity: input.orderType === 'LIMIT' ? 0 : input.quantity,
      executedPrice: input.limitPrice ?? null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `OKX v5 accepted ${input.side} ${input.quantity} ${mapping.brokerSymbol}.`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const passphrase = creds.getSecretValue('passphrase')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const instId = mapping?.brokerSymbol ?? input.atlasSymbol?.replace('/', '-').toUpperCase() ?? 'BTC-USDT';
    const qs = new URLSearchParams({
      instId,
      ordId: input.externalOrderId,
    }).toString();
    const requestPath = `/api/v5/trade/order?${qs}`;

    const res = await this.fetchWithTimeout(`${creds.endpointBase}${requestPath}`, {
      headers: this.buildHeaders({
        apiKey,
        apiSecret,
        passphrase,
        method: 'GET',
        requestPath,
        isDemo: creds.isSandboxOrPaper,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      code?: string;
      msg?: string;
      data?: Array<{
        ordId?: string;
        clOrdId?: string;
        instId?: string;
        state?: string;
        sz?: string;
        accFillSz?: string;
        avgPx?: string;
        px?: string;
      }>;
    };

    const row = json.data?.[0];
    if (!res.ok || json.code !== '0' || !row) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: instId,
        venueStatus: json.msg ?? `HTTP_${res.status}`,
        normalizedStatus: 'UNKNOWN',
        fsmState: 'RECONCILIATION_REQUIRED',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: this.parseRetryAfterMs(res) ?? 2000,
        reason: `OKX order status poll failed: ${json.msg ?? `HTTP ${res.status}`}`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
      };
    }

    const venueStatus = (row.state ?? 'unknown').toUpperCase();
    const normalizedStatus = this.normalizeOkxStatus(row.state ?? '');
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Number(row.sz ?? 0);
    const cumulativeFilledQty = Number(row.accFillSz ?? 0);
    const avgFillPrice = Number(row.avgPx ?? row.px ?? 0) || null;

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: row.ordId ?? input.externalOrderId,
      clientOrderId: row.clOrdId ?? input.clientOrderId ?? null,
      brokerSymbol: row.instId ?? instId,
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity,
      cumulativeFilledQty,
      remainingQty: Math.max(0, Number((orderedQuantity - cumulativeFilledQty).toFixed(8))),
      avgFillPrice,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: terminal ? null : 1000,
      reason: `OKX order ${row.ordId ?? input.externalOrderId} is ${venueStatus} (filled ${cumulativeFilledQty}/${orderedQuantity}).`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    if (!input.symbol) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: 'OKX order cancellation requires symbol.',
      };
    }
    const apiKey = creds.getSecretValue('apiKey')!;
    const apiSecret = creds.getSecretValue('apiSecret')!;
    const passphrase = creds.getSecretValue('passphrase')!;
    const mapped = this.mapSymbol(input.symbol);
    const venueSym = mapped.supported ? mapped.brokerSymbol : input.symbol.toUpperCase();
    const requestPath = '/api/v5/trade/cancel-order';
    const bodyStr = JSON.stringify({
      instId: venueSym,
      ordId: input.externalOrderId,
    });
    const res = await this.fetchWithTimeout(`${creds.endpointBase}${requestPath}`, {
      method: 'POST',
      headers: this.buildHeaders({
        apiKey,
        apiSecret,
        passphrase,
        method: 'POST',
        requestPath,
        bodyStr,
        isDemo: creds.isSandboxOrPaper,
      }),
      body: bodyStr,
    });
    const json = (await res.json().catch(() => ({}))) as { code?: string; msg?: string };
    if (!res.ok || json.code !== '0') {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(
          `OKX cancel failed: ${json.msg ?? `HTTP ${res.status}`}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled OKX order ${input.externalOrderId} (${venueSym}).`,
    };
  }
}
