import type {
  ApprovedBrokerProviderId,
  BrokerProviderConnectionStatus,
  ResolvedBrokerCredentials,
} from '../brokerConfigUtility.ts';
import type { ExecutionOrderState12 } from '../../domain/orderLifecycleFsm.ts';

export type VenueCategory = 'CRYPTO' | 'EQUITIES' | 'FX_METALS';

export type AdapterAuthStrategy =
  | 'KEYPAIR_HEADERS'
  | 'HMAC_SHA256_QUERY'
  | 'HMAC_SHA256_HEADER'
  | 'PASSPHRASE_HMAC_BASE64'
  | 'BEARER_TOKEN'
  | 'GATEWAY_SESSION'
  | 'WS_AUTHORIZE_RPC'
  | 'AUTH_TOKEN_HEADER';

export type NormalizedOrderType = 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
export type NormalizedTimeInForce = 'GTC' | 'DAY' | 'IOC' | 'FOK';

export type NormalizedPollingStatus =
  | 'NEW'
  | 'ACKNOWLEDGED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface BrokerSymbolMappingResult {
  supported: boolean;
  providerId: ApprovedBrokerProviderId;
  atlasSymbol: string;
  brokerSymbol: string;
  assetClass: string;
  reason?: string;
}

export interface ExternalBrokerPosition {
  symbol: string;
  side: 'LONG' | 'SHORT';
  quantity: number;
  avgEntryPrice: number;
  marketValueUsd: number;
  unrealizedPnlUsd: number;
}

export interface ExternalBrokerOpenOrder {
  externalOrderId: string;
  clientOrderId: string | null;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: string;
  quantity: number;
  filledQuantity: number;
  limitPrice: number | null;
  status: string;
  createdAtIso: string | null;
}

export interface BrokerAccountSnapshot {
  providerId: ApprovedBrokerProviderId;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  accountHint: string | null;
  currency: string;
  cashBalance: number;
  equity: number;
  buyingPower: number;
  status: string;
  openPositions: ExternalBrokerPosition[];
  openOrders: ExternalBrokerOpenOrder[];
  fetchedAtIso: string;
  latencyMs: number;
}

export interface AdapterAuthOptions {
  forceFresh?: boolean;
  allowPublicPingWhenUnconfigured?: boolean;
}

export interface AdapterAuthResult {
  authenticated: boolean;
  providerId: ApprovedBrokerProviderId;
  displayName: string;
  venueCategory: VenueCategory;
  authStrategy: AdapterAuthStrategy;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  connectionStatus: BrokerProviderConnectionStatus;
  verifiedForRouting: boolean;
  accountHint: string | null;
  capabilities: {
    supportsMarket: boolean;
    supportsLimit: boolean;
    supportsCancel: boolean;
    supportsOrderStatusPolling: boolean;
    supportsPostOnly: boolean;
    supportsStreaming: boolean;
  };
  authenticatedAtIso: string;
  latencyMs: number;
  detail: string;
}

export interface ExternalOrderSubmissionInput {
  providerId: ApprovedBrokerProviderId;
  clientOrderId: string;
  atlasSymbol: string;
  side: 'BUY' | 'SELL';
  orderType: NormalizedOrderType;
  quantity: number;
  limitPrice?: number;
  timeInForce?: NormalizedTimeInForce;
  postOnly?: boolean;
}

export interface ExternalOrderSubmissionResult {
  accepted: boolean;
  providerId: ApprovedBrokerProviderId;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  externalOrderId: string | null;
  clientOrderId: string;
  brokerSymbol: string;
  status: 'NEW' | 'PARTIALLY_FILLED' | 'FILLED' | 'REJECTED';
  fsmState?: ExecutionOrderState12;
  uncertain?: boolean;
  filledQuantity: number;
  executedPrice: number | null;
  latencyMs: number;
  reason: string;
  diagnosticPayload: Record<string, unknown>;
}

export interface ExternalOrderCancelResult {
  canceled: boolean;
  providerId: ApprovedBrokerProviderId;
  externalOrderId: string;
  latencyMs: number;
  reason: string;
}

export interface OrderStatusPollInput {
  externalOrderId: string;
  clientOrderId?: string;
  atlasSymbol?: string;
}

export interface NormalizedOrderStatusPoll {
  found: boolean;
  reconciledByVenueQuery: boolean;
  providerId: ApprovedBrokerProviderId;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  externalOrderId: string;
  clientOrderId: string | null;
  brokerSymbol: string;
  venueStatus: string;
  normalizedStatus: NormalizedPollingStatus;
  fsmState: ExecutionOrderState12;
  terminal: boolean;
  orderedQuantity: number;
  cumulativeFilledQty: number;
  remainingQty: number;
  avgFillPrice: number | null;
  polledAtIso: string;
  latencyMs: number;
  recommendedPollAfterMs: number | null;
  reason: string;
  diagnosticPayload: Record<string, unknown>;
}

export interface BatchReconcileOrdersResult {
  providerId: ApprovedBrokerProviderId;
  polledCount: number;
  terminalCount: number;
  uncertainCount: number;
  polls: NormalizedOrderStatusPoll[];
  reconciledAtIso: string;
}

export interface AdapterDescriptor {
  providerId: ApprovedBrokerProviderId;
  displayName: string;
  venueCategory: VenueCategory;
  authStrategy: AdapterAuthStrategy;
  timeoutMs: number;
  supportsPostOnly: boolean;
  supportsOrderStatusPolling: boolean;
  symbolTable: Record<string, { brokerSymbol: string; assetClass: string }>;
}

export interface VenueHttpResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  retryAfterMs: number | null;
}

export type AdapterCredentialsHandle = ResolvedBrokerCredentials;
