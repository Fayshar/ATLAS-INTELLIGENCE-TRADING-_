// Extracted shared contracts & constants for ExecutionDesk.tsx

import type { MarketAsset, Order } from '../../types/atlas';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../../domain/paperTradingEngine';
import type {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  BrokerRoutingTier,
  ReconciliationItem,
} from '../../domain/brokerIntegration';
import type { AutonomyLevel } from '../../domain/masGovernance';

export type ApprovedBrokerId =
  | 'ALPACA'
  | 'DERIV'
  | 'BINANCE'
  | 'OANDA'
  | 'BYBIT'
  | 'OKX'
  | 'METAAPI_MT5'
  | 'IBKR';

export type ExecutionRouteSelection = 'PAPER_SIM' | 'AUTO_BEST' | ApprovedBrokerId;

export const ALL_APPROVED_BROKER_IDS: readonly ApprovedBrokerId[] = [
  'ALPACA',
  'DERIV',
  'BINANCE',
  'OANDA',
  'BYBIT',
  'OKX',
  'METAAPI_MT5',
  'IBKR',
] as const;

export interface ExecutionDeskProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  orders: Order[];
  positions: PaperPosition[];
  workingOrders: Order[];
  fills: PaperFillRecord[];
  portfolioSnapshot: PortfolioRiskSnapshot;
  riskLimits: PaperRiskLimits;
  onOrderSubmitted: (
    order: Order,
    idempotencyKey?: string,
    portfolio?: {
      positions: PaperPosition[];
      workingOrders: Order[];
      fills: PaperFillRecord[];
      snapshot: PortfolioRiskSnapshot;
      limits: PaperRiskLimits;
    },
    realizedPnlDeltaUsd?: number
  ) => void;
  onCancelWorkingOrder: (orderId: string) => Promise<void>;
  onClosePosition: (symbol: string) => Promise<void>;
  onResetPaperAccount: (mode: 'SEEDED' | 'CLEAN') => Promise<void>;
  onNavigateToRisk: () => void;
  killSwitchActive: boolean;
  brokerAdapters: BrokerAdapterSession[];
  brokerReconciliations: ReconciliationItem[];
  brokerDispatches: BrokerDispatchReceipt[];
  onConfigureBroker: (
    adapterId: BrokerAdapterId,
    patch: {
      routingTier?: BrokerRoutingTier;
      enabled?: boolean;
      maxOrderNotionalUsd?: number;
      mfaArmed?: boolean;
    }
  ) => Promise<{ success: boolean; reason?: string }>;
  onBrokerSessionAction: (
    adapterId: BrokerAdapterId,
    action:
      | 'HEARTBEAT_PING'
      | 'DRAIN_TOKENS'
      | 'REFILL_TOKENS'
      | 'RECONNECT'
      | 'DISCONNECT'
      | 'SIMULATE_TIMEOUT_GUARD',
    symbol?: string
  ) => Promise<void>;
  onRunReconciliation: () => Promise<void>;
  onNavigateToIntelligence?: () => void;
  onNavigateToBrokers?: () => void;
  autonomyLevel?: AutonomyLevel;
  onOpenCloudAutonomy?: () => void;
  onOpenCopilotBrief?: (symbol: string) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export interface UgandaProviderItem {
  providerId: string;
  providerName: string;
  licensingCategory?: string;
  regulatoryNote?: string;
  minDepositUsd: number;
  fundingRails: string[];
  assetClasses: string[];
  accountTierSupported: string;
  environmentMode: string;
  configuredViaServerEnv: boolean;
  requiredEnvVars: string[];
  connectionState: string;
  supportsDirectApiExecution: boolean;
  maskedAccountHint: string | null;
  lastProbedAtIso: string | null;
  lastLatencyMs: number | null;
  statusDetail: string;
  setupSteps: string[];
}

export interface ApprovedBrokerItem {
  providerId: ApprovedBrokerId;
  displayName: string;
  enabled: boolean;
  enabledSource: string;
  configured: boolean;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  endpointHost: string;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  maskedCredentialHint: string | null;
  assetCategories: string[];
  licensingTier?: string;
  regulatorySummary?: string;
  minDepositUsd?: number;
  fundingRails?: string[];
  connectionStatus: string;
  verifiedForRouting: boolean;
  lastValidatedAtIso: string | null;
  lastLatencyMs: number | null;
  statusDetail: string;
}

export interface BrokerAccountSnapshotView {
  providerId: ApprovedBrokerId;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  accountHint: string | null;
  currency: string;
  cashBalance: number;
  equity: number;
  buyingPower: number;
  status: string;
  openPositions: Array<{
    symbol: string;
    side: 'LONG' | 'SHORT';
    quantity: number;
    avgEntryPrice: number;
    marketValueUsd: number;
    unrealizedPnlUsd: number;
  }>;
  openOrders: Array<{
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
  }>;
  fetchedAtIso: string;
  latencyMs: number;
}

export interface FundamentalOverviewView {
  symbol: string;
  fundamentalSection: {
    sectionId: string;
    completenessStatus:
      | 'COMPLETE'
      | 'PARTIALLY_COMPLETE'
      | 'INSUFFICIENT_EVIDENCE'
      | 'STALE_EVIDENCE'
      | 'CONFLICTING_EVIDENCE'
      | 'UNAVAILABLE';
    independentOriginCount: number;
    observationIds: string[];
    activeEventRiskIds: string[];
    syntheticOrCuratedCount: number;
    generatedAtIso: string;
  } | null;
  eventEvaluation: {
    phase: 'CLEAR' | 'PRE_EVENT' | 'ACTIVE_WINDOW' | 'POST_EVENT';
    clusterEscalated: boolean;
    reasons: string[];
  } | null;
  eventWindows: Array<{
    eventId: string;
    title: string;
    category: string;
    importance: 'HIGH' | 'MEDIUM' | 'LOW';
    preEventStartIso: string;
    activeStartIso: string;
    activeEndIso: string;
    postEventEndIso: string;
    status: string;
  }>;
  observations: Array<{
    observationId: string;
    provider: string;
    upstreamOriginId: string;
    epistemicStatus: string;
    status: 'ACTIVE' | 'SUPERSEDED' | 'QUARANTINED';
    supersededBy?: string;
    normalizedValue: number | string;
    normalizedUnit: string;
    publishedAtIso: string;
    recordedAtIso: string;
    rawDigest: string;
  }>;
}

export interface CopilotOverrideDraft {
  entryType: 'MARKET' | 'LIMIT';
  quantity: string;
  limitPrice: string;
  stopPrice: string;
  takeProfitPrice: string;
  note: string;
}

