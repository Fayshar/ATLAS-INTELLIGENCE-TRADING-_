export type PlaneId = 
  | 'P1_PRESENTATION'
  | 'P2_CONTROL_PLANE'
  | 'P3_INTELLIGENCE'
  | 'P4_EXECUTION'
  | 'P5_DATA_PLANE'
  | 'P6_OBSERVABILITY'
  | 'P7_EXTERNAL';

export type DeskTab = 
  | 'COMMAND_CENTRE'
  | 'TOPOLOGY'
  | 'SAGA_SEQUENCE'
  | 'INSTRUMENT_MASTER'
  | 'CODEBASE_DDD'
  | 'MARKET_OBSERVATORY'
  | 'MARKET_HEATMAP'
  | 'ARATE_ENGINE'
  | 'AI_INTELLIGENCE'
  | 'PNL_FORENSICS'
  | 'STRATEGY_LAB'
  | 'QUANTITATIVE_RESEARCH'
  | 'RISK_CAPITAL'
  | 'EXECUTION_DESK'
  | 'BROKER_DASHBOARD'
  | 'VERIFICATION_CENTER'
  | 'SMS_MONITOR'
  | 'URA_LEDGER'
  | 'CLOUD_AUTONOMY'
  | 'SYSTEM_ADMIN'
  | 'ALERT_CONSOLE'
  | 'AUDIT_GOVERNANCE'
  | 'SHARED_COLLAB';

export type AssetClassType = 'CRYPTO' | 'FOREX' | 'EQUITY' | 'PREDICTION' | 'INDEX' | 'COMMODITY';
export type InstrumentType = 'SPOT' | 'PERPETUAL' | 'FUTURE' | 'OPTION' | 'CFD' | 'ETF' | 'SHARE' | 'INDEX' | 'BINARY' | 'EVENT';

export interface CanonicalInstrument {
  instrument_id: string;
  canonical_symbol: string;
  display_name: string;
  asset_class: AssetClassType;
  instrument_type: InstrumentType;
  base_currency: string | null;
  quote_currency: string | null;
  settlement_currency: string;
  underlying_instrument_id: string | null;
  created_at: string;
  updated_at: string;
  aliases: InstrumentAlias[];
  listings: VenueListing[];
  option_terms?: OptionTerms;
  prediction_terms?: PredictionTerms;
}

export interface InstrumentAlias {
  alias_id: string;
  id_type: 'ISIN' | 'CUSIP' | 'FIGI' | 'SEDOL' | 'RIC' | 'BLOOMBERG' | 'BROKER_ID' | 'EXCHANGE_ID' | 'FEED_TICKER';
  id_value: string;
  source: string;
  valid_from: string;
  valid_to: string | null;
}

export interface VenueListing {
  listing_id: string;
  venue_id: string;
  venue_name: string;
  venue_symbol: string;
  venue_instrument_id: string;
  market_type: 'SPOT' | 'MARGIN' | 'PERP' | 'FUTURE' | 'OPTION';
  listed_at: string;
  specs: ListingSpec;
}

export interface ListingSpec {
  spec_id: string;
  contract_multiplier: number;
  tick_size: number;
  price_precision: number;
  qty_precision: number;
  round_direction: 'UP' | 'DOWN' | 'NEAREST';
  min_qty: number;
  max_qty: number;
  min_notional: number;
  margin_initial: number | null;
  margin_maintenance: number | null;
  maker_fee: number;
  taker_fee: number;
  funding_interval_h: number | null;
  reason: 'INITIAL' | 'SPLIT' | 'REBALANCE' | 'VENUE_CHANGE';
}

export interface OptionTerms {
  strike_price: number;
  strike_currency: string;
  option_right: 'CALL' | 'PUT';
  exercise_style: 'AMERICAN' | 'EUROPEAN';
  expiry_at: string;
  contract_size: number;
}

export interface PredictionTerms {
  resolution_source: string;
  resolution_criteria: string;
  payout_amount: number;
  payout_currency: string;
  resolution_at: string;
  void_conditions: string;
}

export interface SagaStep {
  stepNumber: number;
  from: string;
  to: string;
  action: string;
  description: string;
  branch: 'MAIN' | 'RISK_REJECT' | 'TIMEOUT_GUARD' | 'POST_RISK_BREACH';
  payload?: any;
}

export interface HourlyPnLPoint {
  hour: string;
  cumulativePnL: number;
  hourlyDelta: number;
  highWaterMark: number;
  isCurrentHour?: boolean;
}

export interface MarketAsset {
  symbol: string;
  name: string;
  category: 'Crypto' | 'Forex' | 'Equities' | 'Commodities' | 'Prediction';
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: string;
  spreadBps: number;
  decimals: number;
  feedSource?: 'LIVE_PUBLIC_API' | 'SIMULATED_RANDOM_WALK' | 'SESSION_CLOSED';
  sessionClosed?: boolean;
  externalVenue?: string;
  lastExternalSyncIso?: string;
}

export interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderBookEntry {
  price: number;
  size: number;
  total: number;
}

export interface TradeTick {
  id: string;
  time: string;
  price: number;
  size: number;
  side: 'BUY' | 'SELL';
}

export type AgentRole = 'MARKET_INTEL' | 'QUANT_ENGINE' | 'PATTERN_RECOG' | 'RISK_GUARDIAN';

export interface AIAgent {
  id: AgentRole;
  name: string;
  title: string;
  specialty: string;
  status: 'ANALYZING' | 'NOMINAL' | 'FLAGGED' | 'IDLE';
  confidence: number;
  latestRationale: string;
  timestamp: string;
}

export interface Strategy {
  id: string;
  name: string;
  type: 'STAT_ARB' | 'MARKET_MAKING' | 'VOL_ARB' | 'MOMENTUM' | 'PREDICTION_ARB';
  stage: 'BACKTEST' | 'PAPER' | 'LIVE';
  targetAsset: string;
  capitalAllocated: number;
  pnlTotal: number;
  pnlPercent: number;
  sharpe: number;
  maxDrawdown: number;
  winRate: number;
  status: 'ACTIVE' | 'PAUSED';
  parameters: {
    lookbackDays: number;
    stopLossBps: number;
    takeProfitBps: number;
    maxLeverage: number;
    kellyMultiplier: number;
  };
}

export interface Order {
  id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  quantity: number;
  price: number;
  executedPrice?: number;
  notional: number;
  status:
    | 'NEW'
    | 'ROUTING'
    | 'CREATED'
    | 'PENDING_SUBMISSION'
    | 'SUBMITTED'
    | 'ACKNOWLEDGED'
    | 'PARTIALLY_FILLED'
    | 'FILLED'
    | 'CANCEL_PENDING'
    | 'CANCELLED'
    | 'CANCELED'
    | 'REJECTED'
    | 'EXPIRED'
    | 'UNKNOWN'
    | 'RECONCILIATION_REQUIRED';
  executionMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
  venue: string;
  timestamp: string;
  occurredAtIso?: string;
  decisionId?: string;
  authorizationId?: string;
  correlationId?: string;
  feeBps: number;
  filledQuantity?: number;
  remainingQuantity?: number;
  displayQuantity?: number;
  slicesTotal?: number;
  slicesCompleted?: number;
  nextSliceAtMs?: number;
  ackLatencyMs?: number;
  l2LevelsConsumed?: number;
}

export interface SystemIncident {
  id: string;
  plane: PlaneId;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  message: string;
  timestamp: string;
  occurredAtIso?: string;
  resolved: boolean;
  acknowledged: boolean;
}

export interface AuditRecord {
  id: string;
  timestamp: string;
  occurredAtIso?: string;
  actor: string;
  action: string;
  details: string;
  plane: PlaneId;
  hash: string;
}
