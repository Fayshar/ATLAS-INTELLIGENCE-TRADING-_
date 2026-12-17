import { WebSocket } from 'ws';
import { brokerConfigManager } from '../brokerConfigUtility.ts';
import { BaseBrokerExchangeAdapter } from './BaseBrokerExchangeAdapter.ts';
import type {
  AdapterCredentialsHandle,
  AdapterDescriptor,
  BrokerAccountSnapshot,
  BrokerSymbolMappingResult,
  ExternalBrokerPosition,
  ExternalOrderCancelResult,
  ExternalOrderSubmissionInput,
  ExternalOrderSubmissionResult,
  NormalizedOrderStatusPoll,
  NormalizedPollingStatus,
  OrderStatusPollInput,
} from './types.ts';
import { classifyExnessMt5Retcode } from '../../domain/brokerCapabilityRegistry.ts';

const ALPACA_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  AAPL: { brokerSymbol: 'AAPL', assetClass: 'US_EQUITY' },
  'AAPL/USD': { brokerSymbol: 'AAPL', assetClass: 'US_EQUITY' },
  SPY: { brokerSymbol: 'SPY', assetClass: 'US_ETF' },
  'SPY/USD': { brokerSymbol: 'SPY', assetClass: 'US_ETF' },
  NVDA: { brokerSymbol: 'NVDA', assetClass: 'US_EQUITY' },
  'NVDA/USD': { brokerSymbol: 'NVDA', assetClass: 'US_EQUITY' },
  MSFT: { brokerSymbol: 'MSFT', assetClass: 'US_EQUITY' },
  'MSFT/USD': { brokerSymbol: 'MSFT', assetClass: 'US_EQUITY' },
  TSLA: { brokerSymbol: 'TSLA', assetClass: 'US_EQUITY' },
  'TSLA/USD': { brokerSymbol: 'TSLA', assetClass: 'US_EQUITY' },
  'BTC/USD': { brokerSymbol: 'BTC/USD', assetClass: 'CRYPTO' },
  'ETH/USD': { brokerSymbol: 'ETH/USD', assetClass: 'CRYPTO' },
  'SOL/USD': { brokerSymbol: 'SOL/USD', assetClass: 'CRYPTO' },
};

const IBKR_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  AAPL: { brokerSymbol: 'AAPL', assetClass: 'US_EQUITY' },
  'AAPL/USD': { brokerSymbol: 'AAPL', assetClass: 'US_EQUITY' },
  SPY: { brokerSymbol: 'SPY', assetClass: 'US_ETF' },
  NVDA: { brokerSymbol: 'NVDA', assetClass: 'US_EQUITY' },
  MSFT: { brokerSymbol: 'MSFT', assetClass: 'US_EQUITY' },
  TSLA: { brokerSymbol: 'TSLA', assetClass: 'US_EQUITY' },
  'EUR/USD': { brokerSymbol: 'EUR.USD', assetClass: 'FX' },
  'GBP/USD': { brokerSymbol: 'GBP.USD', assetClass: 'FX' },
  'USD/JPY': { brokerSymbol: 'USD.JPY', assetClass: 'FX' },
  GOLD: { brokerSymbol: 'GLD', assetClass: 'METALS_ETF' },
};

const OANDA_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  'EUR/USD': { brokerSymbol: 'EUR_USD', assetClass: 'FX' },
  'GBP/USD': { brokerSymbol: 'GBP_USD', assetClass: 'FX' },
  'USD/JPY': { brokerSymbol: 'USD_JPY', assetClass: 'FX' },
  'AUD/USD': { brokerSymbol: 'AUD_USD', assetClass: 'FX' },
  GOLD: { brokerSymbol: 'XAU_USD', assetClass: 'METALS' },
  'XAU/USD': { brokerSymbol: 'XAU_USD', assetClass: 'METALS' },
  'XAG/USD': { brokerSymbol: 'XAG_USD', assetClass: 'METALS' },
};

const DERIV_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  'EUR/USD': { brokerSymbol: 'frxEURUSD', assetClass: 'FX' },
  'GBP/USD': { brokerSymbol: 'frxGBPUSD', assetClass: 'FX' },
  'USD/JPY': { brokerSymbol: 'frxUSDJPY', assetClass: 'FX' },
  GOLD: { brokerSymbol: 'frxXAUUSD', assetClass: 'METALS' },
  'XAU/USD': { brokerSymbol: 'frxXAUUSD', assetClass: 'METALS' },
  'BTC/USD': { brokerSymbol: 'cryBTCUSD', assetClass: 'CRYPTO_CFD' },
  'ETH/USD': { brokerSymbol: 'cryETHUSD', assetClass: 'CRYPTO_CFD' },
};

const METAAPI_SYMBOLS: Record<string, { brokerSymbol: string; assetClass: string }> = {
  'EUR/USD': { brokerSymbol: 'EURUSD', assetClass: 'FX_MT5' },
  'GBP/USD': { brokerSymbol: 'GBPUSD', assetClass: 'FX_MT5' },
  'USD/JPY': { brokerSymbol: 'USDJPY', assetClass: 'FX_MT5' },
  'AUD/USD': { brokerSymbol: 'AUDUSD', assetClass: 'FX_MT5' },
  GOLD: { brokerSymbol: 'XAUUSD', assetClass: 'METALS_MT5' },
  'XAU/USD': { brokerSymbol: 'XAUUSD', assetClass: 'METALS_MT5' },
  'XAG/USD': { brokerSymbol: 'XAGUSD', assetClass: 'METALS_MT5' },
  'BTC/USD': { brokerSymbol: 'BTCUSD', assetClass: 'CRYPTO_CFD_MT5' },
  'ETH/USD': { brokerSymbol: 'ETHUSD', assetClass: 'CRYPTO_CFD_MT5' },
  SPY: { brokerSymbol: 'US500', assetClass: 'INDEX_CFD_MT5' },
};

// ---------------------------------------------------------------------------
// 1. Alpaca Markets (US Equities & Crypto) Adapter
// ---------------------------------------------------------------------------
export class AlpacaBrokerAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'ALPACA',
    displayName: 'Alpaca Markets (US Equities & Crypto)',
    venueCategory: 'EQUITIES',
    authStrategy: 'KEYPAIR_HEADERS',
    timeoutMs: 5000,
    supportsPostOnly: false,
    supportsOrderStatusPolling: true,
    symbolTable: ALPACA_SYMBOLS,
  };

  private buildHeaders(creds: AdapterCredentialsHandle): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'APCA-API-KEY-ID': creds.getSecretValue('apiKey')!,
      'APCA-API-SECRET-KEY': creds.getSecretValue('apiSecret')!,
    };
  }

  private normalizeAlpacaStatus(rawStatus: string): NormalizedPollingStatus {
    const s = rawStatus.toLowerCase();
    if (s === 'accepted' || s === 'pending_new' || s === 'accepted_for_bidding') return 'NEW';
    if (s === 'new' || s === 'held') return 'ACKNOWLEDGED';
    if (s === 'partially_filled') return 'PARTIALLY_FILLED';
    if (s === 'filled') return 'FILLED';
    if (s === 'pending_cancel' || s === 'pending_replace') return 'CANCEL_PENDING';
    if (s === 'canceled' || s === 'replaced' || s === 'done_for_day') return 'CANCELLED';
    if (s === 'rejected' || s === 'stopped' || s === 'suspended') return 'REJECTED';
    if (s === 'expired') return 'EXPIRED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const headers = {
      'APCA-API-KEY-ID': creds.getSecretValue('apiKey')!,
      'APCA-API-SECRET-KEY': creds.getSecretValue('apiSecret')!,
    };
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();

    const [accRes, posRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(`${creds.endpointBase}/v2/account`, { headers }),
      this.fetchWithTimeout(`${creds.endpointBase}/v2/positions`, { headers }),
      this.fetchWithTimeout(`${creds.endpointBase}/v2/orders?status=open`, { headers }),
    ]);

    if (!accRes.ok) {
      throw new Error(`Alpaca /v2/account failed with HTTP ${accRes.status}.`);
    }

    const acc = (await accRes.json()) as {
      currency?: string;
      cash?: string;
      equity?: string;
      buying_power?: string;
      status?: string;
    };
    const posArr = posRes.ok
      ? ((await posRes.json()) as Array<{
          symbol: string;
          side: string;
          qty: string;
          avg_entry_price: string;
          market_value: string;
          unrealized_pl: string;
        }>)
      : [];
    const ordArr = ordRes.ok
      ? ((await ordRes.json()) as Array<{
          id: string;
          client_order_id?: string;
          symbol: string;
          side: string;
          type: string;
          qty: string;
          filled_qty?: string;
          limit_price?: string | null;
          status: string;
          created_at?: string;
        }>)
      : [];

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: acc.currency ?? 'USD',
      cashBalance: Number(acc.cash ?? 0),
      equity: Number(acc.equity ?? 0),
      buyingPower: Number(acc.buying_power ?? 0),
      status: acc.status ?? 'ACTIVE',
      openPositions: posArr.map((p) => ({
        symbol: p.symbol,
        side: p.side?.toLowerCase() === 'short' ? 'SHORT' : 'LONG',
        quantity: Number(p.qty ?? 0),
        avgEntryPrice: Number(p.avg_entry_price ?? 0),
        marketValueUsd: Number(p.market_value ?? 0),
        unrealizedPnlUsd: Number(p.unrealized_pl ?? 0),
      })),
      openOrders: ordArr.map((o) => ({
        externalOrderId: o.id,
        clientOrderId: o.client_order_id ?? null,
        symbol: o.symbol,
        side: o.side?.toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
        orderType: (o.type || 'LIMIT').toUpperCase(),
        quantity: Number(o.qty ?? 0),
        filledQuantity: Number(o.filled_qty ?? 0),
        limitPrice: o.limit_price ? Number(o.limit_price) : null,
        status: (o.status || 'NEW').toUpperCase(),
        createdAtIso: o.created_at ?? null,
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
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const defaultTif = mapping.assetClass === 'CRYPTO' ? 'gtc' : 'day';
    const requestedTif = input.timeInForce ? input.timeInForce.toLowerCase() : defaultTif;

    const bodyPayload: Record<string, unknown> = {
      symbol: mapping.brokerSymbol,
      qty: String(input.quantity),
      side: input.side.toLowerCase(),
      type: input.orderType === 'LIMIT' ? 'limit' : 'market',
      time_in_force: mapping.assetClass === 'CRYPTO' && requestedTif === 'day' ? 'gtc' : requestedTif,
      client_order_id: input.clientOrderId.slice(0, 48),
    };
    if (input.orderType === 'LIMIT' && input.limitPrice) {
      bodyPayload.limit_price = String(input.limitPrice);
    }

    const res = await this.fetchWithTimeout(`${creds.endpointBase}/v2/orders`, {
      method: 'POST',
      headers: this.buildHeaders(creds),
      body: JSON.stringify(bodyPayload),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    if (!res.ok) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `Alpaca rejected order (HTTP ${res.status}): ${String(json.message ?? 'Unknown reason')}`,
        safeJson
      );
    }

    const extStatus = String(json.status ?? 'new').toUpperCase();
    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(json.id ?? input.clientOrderId),
      clientOrderId: String(json.client_order_id ?? input.clientOrderId),
      brokerSymbol: mapping.brokerSymbol,
      status:
        extStatus === 'FILLED'
          ? 'FILLED'
          : extStatus === 'PARTIALLY_FILLED'
          ? 'PARTIALLY_FILLED'
          : 'NEW',
      filledQuantity: Number(json.filled_qty ?? 0),
      executedPrice: json.filled_avg_price ? Number(json.filled_avg_price) : null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Alpaca accepted ${input.side} ${input.quantity} ${mapping.brokerSymbol} (${extStatus}).`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const url = input.externalOrderId
      ? `${creds.endpointBase}/v2/orders/${encodeURIComponent(input.externalOrderId)}`
      : `${creds.endpointBase}/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(
          input.clientOrderId ?? ''
        )}`;

    const res = await this.fetchWithTimeout(url, { headers: this.buildHeaders(creds) });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      client_order_id?: string;
      symbol?: string;
      status?: string;
      qty?: string;
      filled_qty?: string;
      filled_avg_price?: string | null;
      limit_price?: string | null;
      message?: string;
    };

    if (!res.ok || !json.id) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: mapping?.brokerSymbol ?? input.atlasSymbol ?? 'UNKNOWN',
        venueStatus: `HTTP_${res.status}`,
        normalizedStatus: 'UNKNOWN',
        fsmState: res.status === 404 ? 'RECONCILIATION_REQUIRED' : 'UNKNOWN',
        terminal: false,
        orderedQuantity: 0,
        cumulativeFilledQty: 0,
        remainingQty: 0,
        avgFillPrice: null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: this.parseRetryAfterMs(res) ?? 2000,
        reason: `Alpaca order poll failed (HTTP ${res.status}): ${json.message ?? 'Not found'}`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
      };
    }

    const venueStatus = String(json.status ?? 'new').toUpperCase();
    const normalizedStatus = this.normalizeAlpacaStatus(venueStatus);
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Number(json.qty ?? 0);
    const cumulativeFilledQty = Number(json.filled_qty ?? 0);
    const avgFillPrice = json.filled_avg_price
      ? Number(json.filled_avg_price)
      : json.limit_price
      ? Number(json.limit_price)
      : null;

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: json.id,
      clientOrderId: json.client_order_id ?? input.clientOrderId ?? null,
      brokerSymbol: json.symbol ?? mapping?.brokerSymbol ?? 'UNKNOWN',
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
      reason: `Alpaca order ${json.id} is ${venueStatus} (filled ${cumulativeFilledQty}/${orderedQuantity}).`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/v2/orders/${encodeURIComponent(input.externalOrderId)}`,
      {
        method: 'DELETE',
        headers: {
          'APCA-API-KEY-ID': creds.getSecretValue('apiKey')!,
          'APCA-API-SECRET-KEY': creds.getSecretValue('apiSecret')!,
        },
      }
    );
    if (!res.ok && res.status !== 204) {
      const errJson = await res.json().catch(() => ({}));
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: brokerConfigManager.redactSecretsFromText(
          `Alpaca cancel failed (HTTP ${res.status}): ${JSON.stringify(errJson)}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled Alpaca order ${input.externalOrderId}.`,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. Interactive Brokers Client Portal Gateway Adapter
// ---------------------------------------------------------------------------
export class IbkrBrokerAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'IBKR',
    displayName: 'Interactive Brokers Client Portal Web API (Primary Rail)',
    venueCategory: 'EQUITIES',
    authStrategy: 'GATEWAY_SESSION',
    timeoutMs: 5000,
    supportsPostOnly: false,
    supportsOrderStatusPolling: true,
    symbolTable: IBKR_SYMBOLS,
  };

  private normalizeIbkrStatus(rawStatus: string): NormalizedPollingStatus {
    const s = rawStatus.toLowerCase();
    if (s === 'presubmitted' || s === 'pendingsubmit') return 'NEW';
    if (s === 'submitted') return 'ACKNOWLEDGED';
    if (s === 'filled') return 'FILLED';
    if (s === 'pendingcancel') return 'CANCEL_PENDING';
    if (s === 'cancelled' || s === 'canceled') return 'CANCELLED';
    if (s === 'inactive') return 'REJECTED';
    return 'UNKNOWN';
  }

  protected async verifySessionHandshake(
    creds: AdapterCredentialsHandle
  ): Promise<{ ok: boolean; detail: string } | null> {
    const res = await this.fetchWithTimeout(`${creds.endpointBase}/v1/api/iserver/auth/status`, {
      method: 'POST',
    }).catch(() => null);
    if (!res || !res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      connected?: boolean;
    };
    return {
      ok: Boolean(json.authenticated ?? true),
      detail: json.authenticated
        ? 'IBKR Client Portal Gateway session authenticated & streaming.'
        : 'IBKR Gateway reachable; awaiting interactive CP Gateway auth.',
    };
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();

    const [sumRes, posRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(
        `${creds.endpointBase}/v1/api/portfolio/${encodeURIComponent(accountId)}/summary`
      ),
      this.fetchWithTimeout(
        `${creds.endpointBase}/v1/api/portfolio/${encodeURIComponent(accountId)}/positions/0`
      ),
      this.fetchWithTimeout(`${creds.endpointBase}/v1/api/iserver/account/orders`),
    ]);

    if (!sumRes.ok) {
      throw new Error(`IBKR /portfolio summary failed with HTTP ${sumRes.status}.`);
    }

    const sum = (await sumRes.json()) as {
      totalcashvalue?: { amount?: number; currency?: string };
      netliquidation?: { amount?: number; currency?: string };
      buyingpower?: { amount?: number; currency?: string };
    };
    const posArr = posRes.ok
      ? ((await posRes.json()) as Array<{
          contractDesc?: string;
          position?: number;
          avgPrice?: number;
          mktValue?: number;
          unrealizedPnl?: number;
        }>)
      : [];
    const ordJson = ordRes.ok
      ? ((await ordRes.json()) as {
          orders?: Array<{
            orderId?: number | string;
            order_ref?: string;
            ticker?: string;
            side?: string;
            orderType?: string;
            totalSize?: number;
            filledQuantity?: number;
            price?: number;
            status?: string;
          }>;
        })
      : { orders: [] };

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: sum.netliquidation?.currency ?? 'USD',
      cashBalance: Number(sum.totalcashvalue?.amount ?? 0),
      equity: Number(sum.netliquidation?.amount ?? 0),
      buyingPower: Number(sum.buyingpower?.amount ?? 0),
      status: 'GATEWAY_AUTHENTICATED',
      openPositions: posArr.map((p) => {
        const qty = Number(p.position ?? 0);
        return {
          symbol: p.contractDesc ?? 'UNKNOWN',
          side: qty < 0 ? ('SHORT' as const) : ('LONG' as const),
          quantity: Math.abs(qty),
          avgEntryPrice: Number(p.avgPrice ?? 0),
          marketValueUsd: Number(p.mktValue ?? 0),
          unrealizedPnlUsd: Number(p.unrealizedPnl ?? 0),
        };
      }),
      openOrders: (ordJson.orders ?? []).map((o) => ({
        externalOrderId: String(o.orderId ?? ''),
        clientOrderId: o.order_ref ?? null,
        symbol: o.ticker ?? 'UNKNOWN',
        side: o.side?.toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
        orderType: o.orderType ?? 'LMT',
        quantity: Number(o.totalSize ?? 0),
        filledQuantity: Number(o.filledQuantity ?? 0),
        limitPrice: o.price ?? null,
        status: o.status ?? 'Submitted',
        createdAtIso: null,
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
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';

    const searchRes = await this.fetchWithTimeout(
      `${creds.endpointBase}/v1/api/iserver/secdef/search?symbol=${encodeURIComponent(
        mapping.brokerSymbol
      )}`
    );
    const contracts = searchRes.ok
      ? ((await searchRes.json()) as Array<{ conid?: number | string }>)
      : [];
    const conid = Number(contracts[0]?.conid ?? 0);
    if (!conid) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `IBKR secdef lookup could not resolve conid for ${mapping.brokerSymbol}.`
      );
    }

    const orderRes = await this.fetchWithTimeout(
      `${creds.endpointBase}/v1/api/iserver/account/${encodeURIComponent(accountId)}/orders`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orders: [
            {
              conid,
              orderType: input.orderType === 'LIMIT' ? 'LMT' : 'MKT',
              side: input.side,
              tif: input.timeInForce === 'GTC' ? 'GTC' : input.timeInForce === 'IOC' ? 'IOC' : 'DAY',
              quantity: input.quantity,
              ...(input.orderType === 'LIMIT' && input.limitPrice
                ? { price: input.limitPrice }
                : {}),
              cOID: this.sanitizeClientOrderId(input.clientOrderId, 32),
            },
          ],
        }),
      }
    );
    const json = (await orderRes.json().catch(() => ([]))) as Array<{
      order_id?: string;
      order_status?: string;
      error?: string;
    }>;
    const safeJson = brokerConfigManager.redactSensitivePayload({ orders: json });
    const first = Array.isArray(json) ? json[0] : undefined;
    if (!orderRes.ok || first?.error || !first?.order_id) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `IBKR rejected order: ${first?.error ?? `HTTP ${orderRes.status}`}`,
        safeJson
      );
    }

    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(first.order_id),
      clientOrderId: input.clientOrderId,
      brokerSymbol: mapping.brokerSymbol,
      status: first.order_status?.toLowerCase() === 'filled' ? 'FILLED' : 'NEW',
      filledQuantity: first.order_status?.toLowerCase() === 'filled' ? input.quantity : 0,
      executedPrice: input.limitPrice ?? null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `IBKR Gateway accepted ${input.side} ${input.quantity} ${mapping.brokerSymbol}.`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const statusRes = await this.fetchWithTimeout(
      `${creds.endpointBase}/v1/api/iserver/account/order/status/${encodeURIComponent(
        input.externalOrderId
      )}`
    );

    if (statusRes.ok) {
      const sJson = (await statusRes.json().catch(() => ({}))) as {
        order_id?: string | number;
        order_ref?: string;
        symbol?: string;
        order_status?: string;
        total_size?: number;
        size?: number;
        cum_fill?: number;
        avg_price?: number;
        limit_price?: number;
      };
      const venueStatus = String(sJson.order_status ?? 'Submitted');
      const orderedQuantity = Number(sJson.total_size ?? sJson.size ?? 0);
      const cumulativeFilledQty = Number(sJson.cum_fill ?? 0);
      const normalizedStatus: NormalizedPollingStatus =
        cumulativeFilledQty > 0 && cumulativeFilledQty < orderedQuantity
          ? 'PARTIALLY_FILLED'
          : this.normalizeIbkrStatus(venueStatus);
      const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);

      return {
        found: true,
        reconciledByVenueQuery: true,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: String(sJson.order_id ?? input.externalOrderId),
        clientOrderId: sJson.order_ref ?? input.clientOrderId ?? null,
        brokerSymbol: sJson.symbol ?? mapping?.brokerSymbol ?? 'UNKNOWN',
        venueStatus,
        normalizedStatus,
        fsmState,
        terminal,
        orderedQuantity,
        cumulativeFilledQty,
        remainingQty: Math.max(0, Number((orderedQuantity - cumulativeFilledQty).toFixed(8))),
        avgFillPrice: sJson.avg_price ?? sJson.limit_price ?? null,
        polledAtIso,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        recommendedPollAfterMs: terminal ? null : 1500,
        reason: `IBKR order ${input.externalOrderId} status is ${venueStatus}.`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(sJson),
      };
    }

    return {
      found: false,
      reconciledByVenueQuery: false,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: input.externalOrderId,
      clientOrderId: input.clientOrderId ?? null,
      brokerSymbol: mapping?.brokerSymbol ?? input.atlasSymbol ?? 'UNKNOWN',
      venueStatus: `HTTP_${statusRes.status}`,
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
      reason: `IBKR order status poll returned HTTP ${statusRes.status}.`,
      diagnosticPayload: {},
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    const accountId = creds.getSecretValue('accountId')!;
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/v1/api/iserver/account/${encodeURIComponent(
        accountId
      )}/order/${encodeURIComponent(input.externalOrderId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      return {
        canceled: false,
        providerId: this.providerId,
        externalOrderId: input.externalOrderId,
        latencyMs: Number((performance.now() - startedAt).toFixed(1)),
        reason: `IBKR cancel failed (HTTP ${res.status}).`,
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled IBKR order ${input.externalOrderId}.`,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. OANDA v20 FX & Metals Adapter
// ---------------------------------------------------------------------------
export class OandaBrokerAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'OANDA',
    displayName: 'OANDA v20 FX & Metals REST API',
    venueCategory: 'FX_METALS',
    authStrategy: 'BEARER_TOKEN',
    timeoutMs: 5000,
    supportsPostOnly: false,
    supportsOrderStatusPolling: true,
    symbolTable: OANDA_SYMBOLS,
  };

  private normalizeOandaState(rawState: string): NormalizedPollingStatus {
    const s = rawState.toUpperCase();
    if (s === 'PENDING') return 'ACKNOWLEDGED';
    if (s === 'FILLED') return 'FILLED';
    if (s === 'CANCELLED' || s === 'CANCELED') return 'CANCELLED';
    if (s === 'TRIGGERED') return 'PARTIALLY_FILLED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();
    const headers = { Authorization: `Bearer ${token}` };

    const [sumRes, posRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(
        `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/summary`,
        { headers }
      ),
      this.fetchWithTimeout(
        `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/openPositions`,
        { headers }
      ),
      this.fetchWithTimeout(
        `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/pendingOrders`,
        { headers }
      ),
    ]);

    if (!sumRes.ok) {
      throw new Error(`OANDA /summary failed with HTTP ${sumRes.status}.`);
    }

    const sumJson = (await sumRes.json()) as {
      account?: {
        currency?: string;
        balance?: string;
        NAV?: string;
        marginAvailable?: string;
      };
    };
    const posJson = posRes.ok
      ? ((await posRes.json()) as {
          positions?: Array<{
            instrument: string;
            long?: { units?: string; averagePrice?: string; unrealizedPL?: string };
            short?: { units?: string; averagePrice?: string; unrealizedPL?: string };
          }>;
        })
      : { positions: [] };
    const ordJson = ordRes.ok
      ? ((await ordRes.json()) as {
          orders?: Array<{
            id: string;
            clientExtensions?: { id?: string };
            instrument?: string;
            units?: string;
            type?: string;
            price?: string;
            state?: string;
            createTime?: string;
          }>;
        })
      : { orders: [] };

    const openPositions: ExternalBrokerPosition[] = [];
    for (const p of posJson.positions ?? []) {
      const longUnits = Number(p.long?.units ?? 0);
      const shortUnits = Number(p.short?.units ?? 0);
      if (longUnits > 0) {
        openPositions.push({
          symbol: p.instrument,
          side: 'LONG',
          quantity: longUnits,
          avgEntryPrice: Number(p.long?.averagePrice ?? 0),
          marketValueUsd: 0,
          unrealizedPnlUsd: Number(p.long?.unrealizedPL ?? 0),
        });
      }
      if (shortUnits < 0) {
        openPositions.push({
          symbol: p.instrument,
          side: 'SHORT',
          quantity: Math.abs(shortUnits),
          avgEntryPrice: Number(p.short?.averagePrice ?? 0),
          marketValueUsd: 0,
          unrealizedPnlUsd: Number(p.short?.unrealizedPL ?? 0),
        });
      }
    }

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: sumJson.account?.currency ?? 'USD',
      cashBalance: Number(sumJson.account?.balance ?? 0),
      equity: Number(sumJson.account?.NAV ?? sumJson.account?.balance ?? 0),
      buyingPower: Number(sumJson.account?.marginAvailable ?? 0),
      status: 'OPEN',
      openPositions,
      openOrders: (ordJson.orders ?? []).map((o) => {
        const units = Number(o.units ?? 0);
        return {
          externalOrderId: o.id,
          clientOrderId: o.clientExtensions?.id ?? null,
          symbol: o.instrument ?? 'UNKNOWN',
          side: units < 0 ? 'SELL' : 'BUY',
          orderType: o.type ?? 'LIMIT',
          quantity: Math.abs(units),
          filledQuantity: 0,
          limitPrice: o.price ? Number(o.price) : null,
          status: o.state ?? 'PENDING',
          createdAtIso: o.createTime ?? null,
        };
      }),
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
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';

    const signedUnits = input.side === 'SELL' ? -Math.abs(input.quantity) : Math.abs(input.quantity);
    const orderBody: Record<string, unknown> = {
      instrument: mapping.brokerSymbol,
      units: String(Math.round(signedUnits) || (input.side === 'SELL' ? -1 : 1)),
      type: input.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET',
      timeInForce: input.orderType === 'LIMIT' ? (input.timeInForce === 'IOC' ? 'IOC' : 'GTC') : 'FOK',
      positionFill: 'DEFAULT',
      clientExtensions: {
        id: input.clientOrderId.slice(0, 48),
      },
    };
    if (input.orderType === 'LIMIT' && input.limitPrice) {
      orderBody.price = String(input.limitPrice);
    }

    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/orders`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ order: orderBody }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
      orderFillTransaction?: { id?: string; price?: string; units?: string };
      orderCreateTransaction?: { id?: string };
      errorMessage?: string;
    };
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    if (!res.ok) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `OANDA rejected order (HTTP ${res.status}): ${String(json.errorMessage ?? 'Unknown error')}`,
        safeJson
      );
    }
    const filled = Boolean(json.orderFillTransaction);
    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(
        json.orderFillTransaction?.id ?? json.orderCreateTransaction?.id ?? input.clientOrderId
      ),
      clientOrderId: input.clientOrderId,
      brokerSymbol: mapping.brokerSymbol,
      status: filled ? 'FILLED' : 'NEW',
      filledQuantity: filled ? Math.abs(Number(json.orderFillTransaction?.units ?? input.quantity)) : 0,
      executedPrice: json.orderFillTransaction?.price
        ? Number(json.orderFillTransaction.price)
        : null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `OANDA accepted ${input.side} ${mapping.brokerSymbol} (${filled ? 'FILLED' : 'PENDING'}).`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/orders/${encodeURIComponent(
        input.externalOrderId
      )}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const json = (await res.json().catch(() => ({}))) as {
      order?: {
        id?: string;
        clientExtensions?: { id?: string };
        instrument?: string;
        units?: string;
        state?: string;
        price?: string;
      };
      errorMessage?: string;
    };

    if (!res.ok || !json.order) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: mapping?.brokerSymbol ?? input.atlasSymbol ?? 'UNKNOWN',
        venueStatus: `HTTP_${res.status}`,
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
        reason: `OANDA order poll failed: ${json.errorMessage ?? `HTTP ${res.status}`}`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
      };
    }

    const venueStatus = (json.order.state ?? 'PENDING').toUpperCase();
    const normalizedStatus = this.normalizeOandaState(venueStatus);
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Math.abs(Number(json.order.units ?? 0));
    const cumulativeFilledQty = normalizedStatus === 'FILLED' ? orderedQuantity : 0;

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: json.order.id ?? input.externalOrderId,
      clientOrderId: json.order.clientExtensions?.id ?? input.clientOrderId ?? null,
      brokerSymbol: json.order.instrument ?? mapping?.brokerSymbol ?? 'UNKNOWN',
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity,
      cumulativeFilledQty,
      remainingQty: Math.max(0, orderedQuantity - cumulativeFilledQty),
      avgFillPrice: json.order.price ? Number(json.order.price) : null,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: terminal ? null : 1500,
      reason: `OANDA order ${json.order.id ?? input.externalOrderId} is ${venueStatus}.`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/v3/accounts/${encodeURIComponent(
        accountId
      )}/orders/${encodeURIComponent(input.externalOrderId)}/cancel`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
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
          `OANDA cancel failed (HTTP ${res.status}): ${JSON.stringify(errJson)}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled OANDA order ${input.externalOrderId}.`,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. MetaApi MT4/MT5 Bridge Adapter
// ---------------------------------------------------------------------------
export class MetaApiMt5BrokerAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'METAAPI_MT5',
    displayName: 'MetaApi MT4/MT5 Bridge (Offshore CFD / CMA MT5)',
    venueCategory: 'FX_METALS',
    authStrategy: 'AUTH_TOKEN_HEADER',
    timeoutMs: 5000,
    supportsPostOnly: false,
    supportsOrderStatusPolling: true,
    symbolTable: METAAPI_SYMBOLS,
  };

  private normalizeMetaApiState(rawState: string): NormalizedPollingStatus {
    const s = rawState.toUpperCase();
    if (s.includes('STARTED')) return 'NEW';
    if (s.includes('PLACED')) return 'ACKNOWLEDGED';
    if (s.includes('PARTIAL')) return 'PARTIALLY_FILLED';
    if (s.includes('FILLED')) return 'FILLED';
    if (s.includes('CANCELED') || s.includes('CANCELLED')) return 'CANCELLED';
    if (s.includes('REJECTED')) return 'REJECTED';
    if (s.includes('EXPIRED')) return 'EXPIRED';
    return 'UNKNOWN';
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();
    const headers = { Accept: 'application/json', 'auth-token': token };
    const base = `${creds.endpointBase}/users/current/accounts/${encodeURIComponent(accountId)}`;

    const [infoRes, posRes, ordRes] = await Promise.all([
      this.fetchWithTimeout(`${base}/account-information`, { headers }),
      this.fetchWithTimeout(`${base}/positions`, { headers }),
      this.fetchWithTimeout(`${base}/orders`, { headers }),
    ]);

    if (!infoRes.ok) {
      throw new Error(`MetaApi /account-information failed with HTTP ${infoRes.status}.`);
    }

    const info = (await infoRes.json()) as {
      broker?: string;
      currency?: string;
      balance?: number;
      equity?: number;
      freeMargin?: number;
      tradeAllowed?: boolean;
    };
    const posArr = posRes.ok
      ? ((await posRes.json()) as Array<{
          symbol?: string;
          type?: string;
          volume?: number;
          openPrice?: number;
          profit?: number;
        }>)
      : [];
    const ordArr = ordRes.ok
      ? ((await ordRes.json()) as Array<{
          id?: string;
          clientId?: string;
          symbol?: string;
          type?: string;
          volume?: number;
          currentVolume?: number;
          openPrice?: number;
          state?: string;
          time?: string;
        }>)
      : [];

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: info.currency ?? 'USD',
      cashBalance: Number(info.balance ?? 0),
      equity: Number(info.equity ?? info.balance ?? 0),
      buyingPower: Number(info.freeMargin ?? info.balance ?? 0),
      status: info.tradeAllowed ? `${info.broker ?? 'MT5'} CONNECTED` : 'READ_ONLY',
      openPositions: posArr.map((p) => ({
        symbol: p.symbol ?? 'EURUSD',
        side: p.type?.includes('SELL') ? ('SHORT' as const) : ('LONG' as const),
        quantity: Number(p.volume ?? 0),
        avgEntryPrice: Number(p.openPrice ?? 0),
        marketValueUsd: 0,
        unrealizedPnlUsd: Number(p.profit ?? 0),
      })),
      openOrders: ordArr.map((o) => ({
        externalOrderId: o.id ?? '',
        clientOrderId: o.clientId ?? null,
        symbol: o.symbol ?? 'EURUSD',
        side: o.type?.includes('SELL') ? 'SELL' : 'BUY',
        orderType: o.type ?? 'ORDER_TYPE_BUY_LIMIT',
        quantity: Number(o.volume ?? 0),
        filledQuantity: Math.max(0, Number(o.volume ?? 0) - Number(o.currentVolume ?? 0)),
        limitPrice: o.openPrice ?? null,
        status: o.state ?? 'ORDER_STATE_PLACED',
        createdAtIso: o.time ?? null,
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
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const volume = Math.max(0.01, Number(input.quantity.toFixed(2)));
    const actionType =
      input.orderType === 'LIMIT'
        ? input.side === 'BUY'
          ? 'ORDER_TYPE_BUY_LIMIT'
          : 'ORDER_TYPE_SELL_LIMIT'
        : input.side === 'BUY'
        ? 'ORDER_TYPE_BUY'
        : 'ORDER_TYPE_SELL';
    const tradePayload: Record<string, unknown> = {
      actionType,
      symbol: mapping.brokerSymbol,
      volume,
      comment: input.clientOrderId.slice(0, 31),
    };
    if (input.orderType === 'LIMIT' && input.limitPrice) {
      tradePayload.openPrice = input.limitPrice;
    }

    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/users/current/accounts/${encodeURIComponent(accountId)}/trade`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'auth-token': token,
        },
        body: JSON.stringify(tradePayload),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      numericCode?: number;
      stringCode?: string;
      message?: string;
      orderId?: string;
      positionId?: string;
      filledVolume?: number;
      volume?: number;
      price?: number;
    };
    const safeJson = brokerConfigManager.redactSensitivePayload(json);
    const classified = classifyExnessMt5Retcode(json.numericCode, json.stringCode);

    if (!res.ok || !classified.accepted) {
      const rejectDiag = {
        ...safeJson,
        retcodeCategory: classified.category,
        retryable: classified.retryable,
        requoteNoBlindRetry: classified.category === 'REQUOTE_NO_BLIND_RETRY',
      };
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `MetaApi MT5 rejected order (${classified.category}): ${json.message ?? classified.reason ?? `HTTP ${res.status}`}`,
        rejectDiag
      );
    }

    const isPartial = classified.status === 'PARTIALLY_FILLED';
    const filledQty = isPartial
      ? Math.max(0.01, Math.min(volume, Number(json.filledVolume ?? json.volume ?? volume * 0.5)))
      : input.orderType === 'LIMIT' && classified.status === 'NEW'
      ? 0
      : volume;

    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(json.orderId ?? json.positionId ?? input.clientOrderId),
      clientOrderId: input.clientOrderId,
      brokerSymbol: mapping.brokerSymbol,
      status: isPartial
        ? 'PARTIALLY_FILLED'
        : input.orderType === 'LIMIT' && classified.status === 'NEW'
        ? 'NEW'
        : 'FILLED',
      fsmState: isPartial ? 'PARTIALLY_FILLED' : undefined,
      filledQuantity: filledQty,
      executedPrice: json.price ?? input.limitPrice ?? null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `MetaApi MT5 (${classified.category}) ${actionType} ${filledQty}/${volume} lots ${mapping.brokerSymbol}.`,
      diagnosticPayload: {
        ...safeJson,
        retcodeCategory: classified.category,
      },
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/users/current/accounts/${encodeURIComponent(accountId)}/orders/${encodeURIComponent(
        input.externalOrderId
      )}`,
      { headers: { Accept: 'application/json', 'auth-token': token } }
    );
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      clientId?: string;
      symbol?: string;
      volume?: number;
      currentVolume?: number;
      openPrice?: number;
      state?: string;
      message?: string;
    };

    if (!res.ok || !json.id) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: mapping?.brokerSymbol ?? input.atlasSymbol ?? 'UNKNOWN',
        venueStatus: `HTTP_${res.status}`,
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
        reason: `MetaApi order poll failed: ${json.message ?? `HTTP ${res.status}`}`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
      };
    }

    const venueStatus = json.state ?? 'ORDER_STATE_PLACED';
    const normalizedStatus = this.normalizeMetaApiState(venueStatus);
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);
    const orderedQuantity = Number(json.volume ?? 0);
    const remainingQty = Math.max(0, Number(json.currentVolume ?? orderedQuantity));
    const cumulativeFilledQty = Math.max(0, Number((orderedQuantity - remainingQty).toFixed(6)));

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: json.id,
      clientOrderId: json.clientId ?? input.clientOrderId ?? null,
      brokerSymbol: json.symbol ?? mapping?.brokerSymbol ?? 'EURUSD',
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity,
      cumulativeFilledQty,
      remainingQty,
      avgFillPrice: json.openPrice ?? null,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: terminal ? null : 1500,
      reason: `MetaApi order ${json.id} is ${venueStatus}.`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(json),
    };
  }

  protected async doCancelOrder(
    creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    const token = creds.getSecretValue('apiToken')!;
    const accountId = creds.getSecretValue('accountId')!;
    const res = await this.fetchWithTimeout(
      `${creds.endpointBase}/users/current/accounts/${encodeURIComponent(accountId)}/trade`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'auth-token': token,
        },
        body: JSON.stringify({
          actionType: 'ORDER_CANCEL',
          orderId: input.externalOrderId,
        }),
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
          `MetaApi cancel failed (HTTP ${res.status}): ${JSON.stringify(errJson)}`
        ),
      };
    }
    return {
      canceled: true,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Canceled MetaApi MT5 order ${input.externalOrderId}.`,
    };
  }
}

// ---------------------------------------------------------------------------
// 5. Deriv WebSocket Trading API Adapter
// ---------------------------------------------------------------------------
export class DerivBrokerAdapter extends BaseBrokerExchangeAdapter {
  public readonly descriptor: AdapterDescriptor = {
    providerId: 'DERIV',
    displayName: 'Deriv WebSocket Trading API (FX, Metals, Commodities)',
    venueCategory: 'FX_METALS',
    authStrategy: 'WS_AUTHORIZE_RPC',
    timeoutMs: 5000,
    supportsPostOnly: false,
    supportsOrderStatusPolling: true,
    symbolTable: DERIV_SYMBOLS,
  };

  private async derivWsRpc<T>(
    endpointBase: string,
    appId: string,
    token: string,
    requestPayload: Record<string, unknown>
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${endpointBase}?app_id=${encodeURIComponent(appId)}`);
      let settled = false;
      let authorized = false;

      const finish = (err: Error | null, data?: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // Ignore close error
        }
        if (err) reject(err);
        else resolve(data as T);
      };

      const timer = setTimeout(() => {
        finish(new Error('Deriv WebSocket request timed out after 5000ms.'));
      }, this.descriptor.timeoutMs);

      ws.on('open', () => {
        ws.send(JSON.stringify({ authorize: token }));
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown> & {
            error?: { message?: string };
          };
          if (msg.error) {
            finish(
              new Error(
                brokerConfigManager.redactSecretsFromText(msg.error.message || 'Deriv API error')
              )
            );
            return;
          }
          if (!authorized && msg.authorize) {
            authorized = true;
            ws.send(JSON.stringify(requestPayload));
            return;
          }
          if (authorized) {
            finish(null, msg as T);
          }
        } catch (e) {
          finish(new Error(brokerConfigManager.redactSecretsFromText(e)));
        }
      });

      ws.on('error', (err) => {
        finish(new Error(brokerConfigManager.redactSecretsFromText(err)));
      });
    });
  }

  protected async doFetchAccountSnapshot(
    creds: AdapterCredentialsHandle,
    startedAt: number
  ): Promise<BrokerAccountSnapshot> {
    const token = creds.getSecretValue('apiToken')!;
    const appId = creds.getSecretValue('appId') || '1089';
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const fetchedAtIso = new Date().toISOString();

    const balResp = await this.derivWsRpc<{
      balance?: { balance?: number; currency?: string; loginid?: string };
    }>(creds.endpointBase, appId, token, { balance: 1 });

    const portResp = await this.derivWsRpc<{
      portfolio?: {
        contracts?: Array<{
          contract_id: number;
          symbol: string;
          buy_price: number;
          payout?: number;
          contract_type?: string;
        }>;
      };
    }>(creds.endpointBase, appId, token, { portfolio: 1 }).catch(() => ({
      portfolio: { contracts: [] },
    }));

    return {
      providerId: this.providerId,
      environmentMode,
      accountHint: creds.maskedHint,
      currency: balResp.balance?.currency ?? 'USD',
      cashBalance: Number(balResp.balance?.balance ?? 0),
      equity: Number(balResp.balance?.balance ?? 0),
      buyingPower: Number(balResp.balance?.balance ?? 0),
      status: 'CONNECTED',
      openPositions: (portResp.portfolio?.contracts ?? []).map((c) => ({
        symbol: c.symbol,
        side: c.contract_type?.includes('PUT') ? ('SHORT' as const) : ('LONG' as const),
        quantity: 1,
        avgEntryPrice: Number(c.buy_price ?? 0),
        marketValueUsd: Number(c.payout ?? c.buy_price ?? 0),
        unrealizedPnlUsd: 0,
      })),
      openOrders: [],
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
    const token = creds.getSecretValue('apiToken')!;
    const appId = creds.getSecretValue('appId') || '1089';
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const stakeAmount = Math.max(1, Number((input.quantity * (input.limitPrice ?? 1)).toFixed(2)));

    const buyResp = await this.derivWsRpc<{
      buy?: {
        contract_id?: number;
        transaction_id?: number;
        buy_price?: number;
      };
    }>(creds.endpointBase, appId, token, {
      buy: 1,
      price: stakeAmount,
      parameters: {
        amount: stakeAmount,
        basis: 'stake',
        contract_type: input.side === 'BUY' ? 'MULTUP' : 'MULTDOWN',
        currency: 'USD',
        multiplier: 10,
        symbol: mapping.brokerSymbol,
      },
    });
    const safeJson = brokerConfigManager.redactSensitivePayload(buyResp);
    if (!buyResp.buy?.contract_id) {
      return this.buildRejectedSubmission(
        input.clientOrderId,
        mapping.brokerSymbol,
        environmentMode,
        startedAt,
        `Deriv did not return a valid contract_id for ${mapping.brokerSymbol}.`,
        safeJson
      );
    }

    return {
      accepted: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(buyResp.buy.contract_id),
      clientOrderId: input.clientOrderId,
      brokerSymbol: mapping.brokerSymbol,
      status: 'FILLED',
      filledQuantity: input.quantity,
      executedPrice: input.limitPrice ?? null,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: `Deriv accepted contract ${buyResp.buy.contract_id} on ${mapping.brokerSymbol}.`,
      diagnosticPayload: safeJson,
    };
  }

  protected async doPollOrderStatus(
    creds: AdapterCredentialsHandle,
    input: OrderStatusPollInput,
    mapping: BrokerSymbolMappingResult | null,
    startedAt: number
  ): Promise<NormalizedOrderStatusPoll> {
    const token = creds.getSecretValue('apiToken')!;
    const appId = creds.getSecretValue('appId') || '1089';
    const environmentMode = creds.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE';
    const polledAtIso = new Date().toISOString();

    const resp = await this.derivWsRpc<{
      proposal_open_contract?: {
        contract_id?: number;
        underlying?: string;
        status?: string;
        is_sold?: number;
        buy_price?: number;
        sell_price?: number;
      };
    }>(creds.endpointBase, appId, token, {
      proposal_open_contract: 1,
      contract_id: Number(input.externalOrderId),
    });

    const contract = resp.proposal_open_contract;
    if (!contract) {
      return {
        found: false,
        reconciledByVenueQuery: false,
        providerId: this.providerId,
        environmentMode,
        externalOrderId: input.externalOrderId,
        clientOrderId: input.clientOrderId ?? null,
        brokerSymbol: mapping?.brokerSymbol ?? 'UNKNOWN',
        venueStatus: 'NOT_FOUND',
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
        reason: `Deriv contract ${input.externalOrderId} not returned.`,
        diagnosticPayload: brokerConfigManager.redactSensitivePayload(resp),
      };
    }

    const venueStatus = (contract.status ?? (contract.is_sold ? 'sold' : 'open')).toUpperCase();
    const normalizedStatus: NormalizedPollingStatus = 'FILLED';
    const { fsmState, terminal } = this.mapNormalizedStatusToFsm(normalizedStatus);

    return {
      found: true,
      reconciledByVenueQuery: true,
      providerId: this.providerId,
      environmentMode,
      externalOrderId: String(contract.contract_id ?? input.externalOrderId),
      clientOrderId: input.clientOrderId ?? null,
      brokerSymbol: contract.underlying ?? mapping?.brokerSymbol ?? 'UNKNOWN',
      venueStatus,
      normalizedStatus,
      fsmState,
      terminal,
      orderedQuantity: 1,
      cumulativeFilledQty: 1,
      remainingQty: 0,
      avgFillPrice: contract.buy_price ?? null,
      polledAtIso,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      recommendedPollAfterMs: null,
      reason: `Deriv contract ${contract.contract_id ?? input.externalOrderId} status: ${venueStatus}.`,
      diagnosticPayload: brokerConfigManager.redactSensitivePayload(resp),
    };
  }

  protected async doCancelOrder(
    _creds: AdapterCredentialsHandle,
    input: { externalOrderId: string; symbol?: string },
    startedAt: number
  ): Promise<ExternalOrderCancelResult> {
    return {
      canceled: false,
      providerId: this.providerId,
      externalOrderId: input.externalOrderId,
      latencyMs: Number((performance.now() - startedAt).toFixed(1)),
      reason: 'Deriv contracts settle or sell via portfolio rather than resting limit cancel.',
    };
  }
}
