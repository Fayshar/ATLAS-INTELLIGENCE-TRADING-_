// Pure Domain Layer — ATLAS Session Opening Intelligence (SOI) Engine v1.0 Contracts
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import type { MarketAsset } from '../types/atlas.ts';
import type { MarketTimeframe } from './marketInfrastructure.ts';
import type { SmcMarketStructureSnapshot } from './smcStructureEngine.ts';

export const SOI_SCHEMA_VERSION = '1.0.0' as const;
export const SOI_ENGINE_VERSION = '1.0.0' as const;
export const SOI_MODULE_ID = 'atlas.intelligence.soi.v1' as const;
export const SOI_EVENT_TOPIC = 'atlas.soi.snapshot.v1' as const;

export type SoiMarketSessionId = 'SYDNEY' | 'TOKYO' | 'LONDON' | 'NEW_YORK';

export type SoiSessionConvention = 'FX_OTC_SESSION' | 'EXCHANGE_CASH_HOURS';

export type SoiSessionFsmState =
  | 'PRE_OPEN'
  | 'OPENING'
  | 'OPENING_RANGE'
  | 'ACTIVE'
  | 'OVERLAP'
  | 'CLOSING'
  | 'CLOSED';

export type SoiHypothesisDirection =
  | 'BULLISH'
  | 'BEARISH'
  | 'NEUTRAL'
  | 'INSUFFICIENT_DATA';

export interface SoiBrokerCalendarConfig {
  brokerId: string;
  holidaysIsoDates: string[]; // YYYY-MM-DD
  earlyCloseOverrides?: Array<{
    dateIso: string;
    sessionId: SoiMarketSessionId;
    closeLocalHHMM: string;
  }>;
}

export interface SoiWorldSessionClock {
  sessionId: SoiMarketSessionId | 'UTC' | 'KAMPALA';
  label: string;
  timeZone: string;
  localIso: string;
  localHHMMSS: string;
  localDateIso: string;
  utcOffsetMinutes: number;
  isDstActive: boolean;
  openUtcIso: string | null;
  closeUtcIso: string | null;
  status: SoiSessionFsmState;
}

export interface SoiSessionCalendarSnapshot {
  asOfUtcIso: string;
  asOfEatIso: string;
  convention: SoiSessionConvention;
  primarySession: SoiMarketSessionId;
  activeSessions: SoiMarketSessionId[];
  activeOverlaps: SoiMarketSessionId[];
  isWeekend: boolean;
  isBrokerHoliday: boolean;
  holidayReason: string | null;
  isEarlyClose: boolean;
  worldClocks: SoiWorldSessionClock[];
}

export interface SoiSessionStateMachineResult {
  state: SoiSessionFsmState;
  primarySession: SoiMarketSessionId;
  activeSessions: SoiMarketSessionId[];
  activeOverlaps: SoiMarketSessionId[];
  reasonCode: string;
  reasonDetail: string;
  nextTransitionLabel: string;
  countdownSeconds: number;
  isTradeWindowOpen: boolean;
}

export interface SoiDataQualityAudit {
  isHealthy: boolean;
  barsReceived: number;
  duplicateBarsDropped: number;
  missingBarsCount: number;
  completenessRatio: number;
  clockDriftSeconds: number;
  warnings: string[];
  unavailableFields: string[];
}

export interface SoiOpeningRangeMetrics {
  durationMinutes: number;
  openingPrice: number | null;
  orHigh: number | null;
  orLow: number | null;
  orMid: number | null;
  orSize: number | null;
  orSizePct: number | null;
  isComplete: boolean;
  barsInOr: number;
  expectedOrBars: number;
  postOrExpansionRatio: number | null;
  breakoutStatus: 'ABOVE_OR_CONFIRMED' | 'BELOW_OR_CONFIRMED' | 'INSIDE_OR' | 'TRAP_OR_SWEEP' | 'UNRESOLVED_INTRABAR' | 'INCOMPLETE_OR';
  referenceLevels: {
    prevSessionHigh: number | null;
    prevSessionLow: number | null;
    asianSessionHigh: number | null;
    asianSessionLow: number | null;
    priorDayHigh: number | null;
    priorDayLow: number | null;
  };
}

export interface SoiLiquidityMetrics {
  currentSpreadBps: number;
  baselineMedianSpreadBps: number;
  spreadRatio: number;
  spreadZScore: number;
  abnormalSpreadSpike: boolean;
  tickVolumeRate: number;
  relativeTickVolume: number;
  centralizedVolumeAvailable: boolean;
  bookDepthAvailable: boolean;
  bidDepthNotionalUsd: number | null;
  askDepthNotionalUsd: number | null;
  orderBookImbalance: number | null;
  anomalies: string[];
  unavailableFields: string[];
}

export interface SoiVolatilityMetrics {
  atr14: number | null;
  baselineAtr: number | null;
  atrRatio: number | null;
  volatilityRegime: 'EXPANSION' | 'NORMAL' | 'CONTRACTION' | 'INSUFFICIENT_DATA';
  realizedSessionVolPct: number | null;
  realizedAnnualizedVolPct: number | null;
  orNormalizedAtr: number | null;
}

export type SoiStructureEventType =
  | 'OR_BREAKOUT_BULLISH'
  | 'OR_BREAKOUT_BEARISH'
  | 'OR_FAILED_BREAKOUT'
  | 'LIQUIDITY_SWEEP'
  | 'DISPLACEMENT'
  | 'RETEST_CONFIRMED'
  | 'STRUCTURAL_REVERSAL';

export interface SoiStructureEvent {
  eventId: string;
  eventType: SoiStructureEventType;
  barIndex: number;
  time: string;
  price: number;
  detail: string;
}

export type SoiSessionRelationType =
  | 'TOKYO_TO_LONDON'
  | 'LONDON_TO_NEW_YORK'
  | 'SESSION_OVERLAP'
  | 'PREV_SESSION_CONTINUATION'
  | 'PREV_SESSION_REVERSAL';

export interface SoiSessionRelationStat {
  relationType: SoiSessionRelationType;
  label: string;
  totalCount: number;
  trainCount: number;
  oosCount: number;
  trainHitRatePct: number;
  oosHitRatePct: number;
  pValueTwoSided: number;
  regimeConsistent: boolean;
  statisticallySignificant: boolean;
  gatingReason: string;
}

export interface SoiOutputContract {
  schemaVersion: typeof SOI_SCHEMA_VERSION;
  engineVersion: typeof SOI_ENGINE_VERSION;
  moduleId: typeof SOI_MODULE_ID;
  topic: typeof SOI_EVENT_TOPIC;
  executionPermission: 'NONE_READ_ONLY_INTELLIGENCE';
  liveTradingEnabled: false;
  symbol: string;
  assetClass: MarketAsset['category'];
  timeframe: MarketTimeframe;
  asOfUtcIso: string;
  asOfEatIso: string;
  hypothesis: SoiHypothesisDirection;
  confidence: number;
  uncertainty: number;
  rationale: string[];
  invalidationConditions: string[];
  sessionCalendar: SoiSessionCalendarSnapshot;
  sessionStateMachine: SoiSessionStateMachineResult;
  dataQuality: SoiDataQualityAudit;
  openingRange: SoiOpeningRangeMetrics;
  liquidity: SoiLiquidityMetrics;
  volatility: SoiVolatilityMetrics;
  structureEvents: SoiStructureEvent[];
  sessionRelations: SoiSessionRelationStat[];
  smcStructure: SmcMarketStructureSnapshot;
  idempotencyKey: string;
  outputHash: string;
}

export interface SoiWalkForwardStep {
  barIndex: number;
  time: string;
  closePrice: number;
  fsmState: SoiSessionFsmState;
  hypothesis: SoiHypothesisDirection;
  uncertainty: number;
  orComplete: boolean;
  protectedLowPrice: number | null;
  protectedHighPrice: number | null;
  idempotencyKey: string;
  duplicateSuppressed: boolean;
}

export interface SoiWalkForwardReplayResult {
  symbol: string;
  timeframe: MarketTimeframe;
  convention: SoiSessionConvention;
  barsEvaluated: number;
  stepsRecorded: number;
  duplicateEventsSuppressed: number;
  causalInvariantVerified: boolean;
  finalSnapshot: SoiOutputContract;
  steps: SoiWalkForwardStep[];
  replayDigest: string;
}

export interface SoiCommandCentreViewModel {
  symbol: string;
  timeframe: MarketTimeframe;
  convention: SoiSessionConvention;
  executionPermission: 'NONE_READ_ONLY_INTELLIGENCE';
  liveTradingEnabled: false;
  primarySession: SoiMarketSessionId;
  fsmState: SoiSessionFsmState;
  fsmReason: string;
  nextTransitionLabel: string;
  countdownDisplay: string;
  hypothesis: SoiHypothesisDirection;
  confidencePct: number;
  uncertaintyPct: number;
  clocks: Array<{
    id: string;
    label: string;
    timeZone: string;
    hhmmss: string;
    offsetLabel: string;
    dstBadge: string;
    status: SoiSessionFsmState;
  }>;
  openingRangeSummary: {
    statusLabel: string;
    openingPriceText: string;
    rangeLowHighText: string;
    rangeSizeText: string;
    expansionText: string;
    breakoutStatus: string;
  };
  liquiditySummary: {
    spreadText: string;
    spreadAnomaly: boolean;
    bookDepthStatus: string;
    tickVolumeText: string;
  };
  smcSummary: {
    structuralBias: string;
    higherTimeframeBias: string;
    protectedLowText: string;
    protectedHighText: string;
    invalidationText: string;
    twoCloseHeadline: string;
    qualifiedObsCount: number;
    poolsCount: number;
  };
  dataQualityHealthy: boolean;
  dataQualityLabel: string;
  significantRelationsCount: number;
  invalidationConditions: string[];
  idempotencyKey: string;
}
