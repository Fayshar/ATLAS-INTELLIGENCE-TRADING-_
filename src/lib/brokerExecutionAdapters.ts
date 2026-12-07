import {
  type ApprovedBrokerProviderId,
  brokerConfigManager,
} from './brokerConfigUtility.ts';
import {
  brokerAdapterRegistry,
  BrokerAdapterRegistry,
} from './adapters/AdapterRegistry.ts';
import { BaseBrokerExchangeAdapter } from './adapters/BaseBrokerExchangeAdapter.ts';
import {
  BinanceExchangeAdapter,
  BybitExchangeAdapter,
  OkxExchangeAdapter,
} from './adapters/CryptoExchangeAdapters.ts';
import {
  AlpacaBrokerAdapter,
  DerivBrokerAdapter,
  IbkrBrokerAdapter,
  MetaApiMt5BrokerAdapter,
  OandaBrokerAdapter,
} from './adapters/EquityAndFxBrokerAdapters.ts';
import type {
  AdapterAuthOptions,
  AdapterAuthResult,
  BatchReconcileOrdersResult,
  BrokerAccountSnapshot,
  BrokerSymbolMappingResult,
  ExternalBrokerOpenOrder,
  ExternalBrokerPosition,
  ExternalOrderCancelResult,
  ExternalOrderSubmissionInput,
  ExternalOrderSubmissionResult,
  NormalizedOrderStatusPoll,
  OrderStatusPollInput,
} from './adapters/types.ts';

export type {
  AdapterAuthOptions,
  AdapterAuthResult,
  AdapterAuthStrategy,
  AdapterDescriptor,
  BatchReconcileOrdersResult,
  BrokerAccountSnapshot,
  BrokerSymbolMappingResult,
  ExternalBrokerOpenOrder,
  ExternalBrokerPosition,
  ExternalOrderCancelResult,
  ExternalOrderSubmissionInput,
  ExternalOrderSubmissionResult,
  NormalizedOrderStatusPoll,
  NormalizedOrderType,
  NormalizedPollingStatus,
  NormalizedTimeInForce,
  OrderStatusPollInput,
  VenueCategory,
} from './adapters/types.ts';

export {
  AlpacaBrokerAdapter,
  BaseBrokerExchangeAdapter,
  BinanceExchangeAdapter,
  BrokerAdapterRegistry,
  BybitExchangeAdapter,
  DerivBrokerAdapter,
  IbkrBrokerAdapter,
  MetaApiMt5BrokerAdapter,
  OandaBrokerAdapter,
  OkxExchangeAdapter,
  brokerAdapterRegistry,
};

export function getBrokerAdapterInstance(
  providerId: ApprovedBrokerProviderId
): BaseBrokerExchangeAdapter {
  return brokerAdapterRegistry.getRequired(providerId);
}

export function mapAtlasSymbolToBrokerSymbol(
  providerId: ApprovedBrokerProviderId,
  atlasSymbol: string
): BrokerSymbolMappingResult {
  return brokerAdapterRegistry.getRequired(providerId).mapSymbol(atlasSymbol);
}

export function selectBestProviderForSymbol(
  atlasSymbol: string
): {
  providerId: ApprovedBrokerProviderId | null;
  code?: 'NO_ELIGIBLE_EXTERNAL_ROUTE';
  reason: string;
} {
  const configs = brokerConfigManager.getPublicConfigs();
  const verifiedMatching = configs.filter(
    (c) =>
      c.enabled &&
      c.verifiedForRouting &&
      mapAtlasSymbolToBrokerSymbol(c.providerId, atlasSymbol).supported
  );

  if (verifiedMatching.length > 0) {
    const chosen = verifiedMatching[0];
    return {
      providerId: chosen.providerId,
      reason: `Auto-selected verified provider ${chosen.providerId} (${chosen.environmentMode}) for ${atlasSymbol}.`,
    };
  }

  return {
    providerId: null,
    code: 'NO_ELIGIBLE_EXTERNAL_ROUTE',
    reason: `NO_ELIGIBLE_EXTERNAL_ROUTE: No verified external broker enabled for ${atlasSymbol}.`,
  };
}

export async function authenticateExternalBroker(
  providerId: ApprovedBrokerProviderId,
  options?: AdapterAuthOptions
): Promise<AdapterAuthResult> {
  return brokerAdapterRegistry.getRequired(providerId).authenticate(options);
}

export async function fetchBrokerAccountSnapshot(
  providerId: ApprovedBrokerProviderId
): Promise<BrokerAccountSnapshot> {
  return brokerAdapterRegistry.getRequired(providerId).fetchAccountSnapshot();
}

export async function submitExternalBrokerOrder(
  input: ExternalOrderSubmissionInput
): Promise<ExternalOrderSubmissionResult> {
  return brokerAdapterRegistry.getRequired(input.providerId).submitOrder(input);
}

export async function pollExternalBrokerOrderStatus(
  providerId: ApprovedBrokerProviderId,
  input: OrderStatusPollInput
): Promise<NormalizedOrderStatusPoll> {
  return brokerAdapterRegistry.getRequired(providerId).pollOrderStatus(input);
}

export async function reconcileExternalBrokerOrders(
  providerId: ApprovedBrokerProviderId,
  orders: OrderStatusPollInput[]
): Promise<BatchReconcileOrdersResult> {
  return brokerAdapterRegistry.getRequired(providerId).reconcileWorkingOrders(orders);
}

export async function cancelExternalBrokerOrder(input: {
  providerId: ApprovedBrokerProviderId;
  externalOrderId: string;
  symbol?: string;
}): Promise<ExternalOrderCancelResult> {
  return brokerAdapterRegistry.getRequired(input.providerId).cancelOrder({
    externalOrderId: input.externalOrderId,
    symbol: input.symbol,
  });
}
