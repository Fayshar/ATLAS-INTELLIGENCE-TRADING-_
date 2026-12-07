// Pure Domain Layer — IBFI (Institutional Behaviour & Flow Intelligence)
// Zero I/O, Zero Framework Dependencies
//
// Strict Epistemic Architecture (Zero Pretended Private Visibility):
//   1. OBSERVED_EVIDENCE      — actual OHLCV, spread, L2 top-of-book imbalance, realized vol, scheduled macro events
//   2. STATISTICAL_INFERENCE  — inferred absorption/replenishment/withdrawal/deleveraging (explicitly labeled INFERRED)
//   3. UNKNOWN_PRIVATE_INFO   — hidden institutional books, OTC prime-broker margin calls, true resting dark-pool inventory

import type { Candle, OrderBookEntry } from '../types/atlas.ts';
export interface IbfiOrderBookLike {
  bids: OrderBookEntry[];
  asks: OrderBookEntry[];
}
import type { MarketStateSnapshot } from './arateEngine.ts';
import type { AlaiLiquidityAuctionAnalysis } from './alaiIntelligence.ts';
import type { MacroCalendarAndShockGuardState } from './mccTelemetry.ts';

export type EpistemicBoundaryTag =
  | 'OBSERVED_EVIDENCE'
  | 'STATISTICAL_INFERENCE'
  | 'UNKNOWN_PRIVATE_INFO';

export interface EpistemicTaggedMetric {
  metricId: string;
  label: string;
  valueText: string;
  tag: EpistemicBoundaryTag;
  inferenceLabel?: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY';
  explanation: string;
}

export type InstitutionalBehaviourState =
  | 'A_LIQUIDITY_ABSORPTION'
  | 'B_LIQUIDITY_REPLENISHMENT'
  | 'C_LIQUIDITY_WITHDRAWAL'
  | 'D_AGGRESSIVE_DIRECTIONAL_EXECUTION'
  | 'E_FORCED_DELEVERAGING';

export interface InstitutionalParticipantProfile {
  participantId: string;
  name: string;
  category:
    | 'SELL_SIDE_DEALER'
    | 'ELECTRONIC_LP'
    | 'RETAIL_MM'
    | 'AGENCY_BROKER'
    | 'PRIME_BROKER'
    | 'BUY_SIDE_LEVERAGED'
    | 'REAL_MONEY_ASSET_MGR'
    | 'CORPORATE_OR_SOVEREIGN';
  revenueModel: string;
  capitalAndInventoryConstraints: string;
  hedgingPractices: string;
  observableMarketFootprints: string[];
  unknownPrivateLimits: string[];
  currentRelevanceForSymbol: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface BehaviourStateProbability {
  state: InstitutionalBehaviourState;
  label: string;
  probabilityPct: number;
  confidenceIntervalPct: [number, number];
  epistemicTag: 'STATISTICAL_INFERENCE';
  inferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY';
  supportingMetrics: string[];
  competingExplanation: string;
}

export interface DataProvenanceMatrixRow {
  sourceId: string;
  sourceName: string;
  coverage: string;
  latencyClass: 'SUB_SECOND_STREAM' | 'BAR_CLOSE_SYNC' | 'WEEKLY_DELAYED' | 'UNAVAILABLE_IN_CURRENT_FEED';
  timeliness: 'REALTIME_SIMULATED_OR_PUBLIC' | 'DELAYED_DISCLOSURE' | 'EXTERNAL_FEED_REQUIRED';
  authoritativeFor: string[];
  limitations: string[];
}

export interface InstitutionalEventScheduleNote {
  eventType: string;
  windowStatus: 'ACTIVE_BLACKOUT' | 'PRE_EVENT_CAUTION' | 'PERIODIC_WATCH' | 'CLEAR';
  institutionalFlowMechanism: string;
  spreadAndVolExpectation: string;
}

export interface IbfiNinePointExplanation {
  verdict: 'BUY' | 'SELL' | 'WAIT' | 'NO-TRADE';
  whatIsHappening: string;
  whyHappening: string;
  supportingObservedEvidence: string[];
  alternativeExplanations: string[];
  whereEvidenceStrongest: string;
  whenObserved: string;
  outcomeInvestigated: string;
  confidencePct: number;
  confidenceIntervalPct: [number, number];
  invalidationCriteria: string[];
}

export interface IbfiAnalysisSnapshot {
  version: 'IBFI-v1.0';
  symbol: string;
  timeframe: string;
  evaluatedAtIso: string;
  epistemicBoundaryStatement: string;
  epistemicAuditMetrics: EpistemicTaggedMetric[];
  dominantBehaviourState: InstitutionalBehaviourState;
  dominantInferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY';
  ambiguityDetected: boolean;
  behaviourStates: BehaviourStateProbability[];
  liquidityAndCapitalPressure: {
    adverseSelectionScorePct: number; // 0..100 (INFERRED)
    liquidityWithdrawalRiskPct: number; // 0..100 (INFERRED)
    deleveragingCascadeScorePct: number; // 0..100 (INFERRED)
    quoteSkewPct: number; // OBSERVED L2 OBI
    spreadVsBaselineRatio: number; // OBSERVED
    depthInstabilityPct: number; // OBSERVED / INFERRED
    oandaAndRetailBookLimitationNote: string;
  };
  participantKnowledgeGraph: InstitutionalParticipantProfile[];
  provenanceMatrix: DataProvenanceMatrixRow[];
  institutionalEventIntelligence: InstitutionalEventScheduleNote[];
  ninePointExplanation: IbfiNinePointExplanation;
  riskGuardianIntegration: {
    recommendedAction: 'AUTHORIZE_NORMAL' | 'REDUCE_SIZE' | 'BLOCK_NEW_ENTRIES';
    sizeCapMultiplier: number;
    rationale: string;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function round(v: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

const PARTICIPANT_KNOWLEDGE_GRAPH: Omit<InstitutionalParticipantProfile, 'currentRelevanceForSymbol'>[] = [
  {
    participantId: 'IBFI-P01',
    name: 'Global Dealer Banks',
    category: 'SELL_SIDE_DEALER',
    revenueModel: 'Bid-ask spread capture, client structuring fees, warehouse internalizing, balance-sheet intermediation.',
    capitalAndInventoryConstraints: 'Basel III leverage ratio, VaR/SVaR desk caps, G-SIB capital surcharges around quarter/year-end.',
    hedgingPractices: 'Delta/gamma skew hedging into interdealer FX swaps, CME futures, and OTC options books.',
    observableMarketFootprints: ['Session open/close quote skewing', '4pm London Fix inventory pre-hedging', 'Spread widening at tier-1 data releases'],
    unknownPrivateLimits: ['Exact client pipeline blotter', 'Internal desk inventory balance', 'Desk VaR utilization'],
  },
  {
    participantId: 'IBFI-P02',
    name: 'Non-Bank Electronic Market Makers / LPs',
    category: 'ELECTRONIC_LP',
    revenueModel: 'High-turnover spread & rebate capture with sub-second inventory mean-reversion.',
    capitalAndInventoryConstraints: 'Strict intraday flat-inventory limits and adverse-selection stop-outs against toxic flow.',
    hedgingPractices: 'Cross-venue futures/ETF/spot arbitrage and rapid quote-fade on latency spikes.',
    observableMarketFootprints: ['Symmetric quote depth thinning', 'Rapid spread widening during VPIN/toxicity surges', 'Immediate quote replenishment post-sweep'],
    unknownPrivateLimits: ['Proprietary adverse-selection toxicity models', 'Multi-venue net inventory'],
  },
  {
    participantId: 'IBFI-P03',
    name: 'Retail Brokers & Internalization Desks',
    category: 'RETAIL_MM',
    revenueModel: 'Retail spread markup, A/B-book internalization spread, financing/swap carry.',
    capitalAndInventoryConstraints: 'Regulatory net capital ratios and tail-gap hedging limits over weekends.',
    hedgingPractices: 'Net residual exposure aggregation hedged via institutional prime LPs or CME contracts.',
    observableMarketFootprints: ['Published client sentiment / retail book clustering (skewed contrarian signal)', 'Pre-weekend margin tier tightening'],
    unknownPrivateLimits: ['Exact A-book vs B-book split', 'Private stop-loss price map inside broker engine'],
  },
  {
    participantId: 'IBFI-P04',
    name: 'Agency Execution Brokers',
    category: 'AGENCY_BROKER',
    revenueModel: 'Explicit commission / basis-point execution fee without proprietary inventory risk.',
    capitalAndInventoryConstraints: 'Best-execution TCA benchmarks (VWAP, TWAP, Implementation Shortfall).',
    hedgingPractices: 'No proprietary book hedging; slices parent orders across lit and dark venues.',
    observableMarketFootprints: ['Steady TWAP/VWAP periodic volume pulses across consecutive bars', 'Reduced footprint during low-liquidity lunch gaps'],
    unknownPrivateLimits: ['Total remaining parent order size', 'Client completion urgency'],
  },
  {
    participantId: 'IBFI-P05',
    name: 'Prime Brokers',
    category: 'PRIME_BROKER',
    revenueModel: 'Margin financing spread, securities lending fees, clearing & custody fees.',
    capitalAndInventoryConstraints: 'Counterparty credit limits, initial/variation margin haircutting under volatility shocks.',
    hedgingPractices: 'Forced collateral liquidation if hedge-fund clients breach margin maintenance calls.',
    observableMarketFootprints: ['Abrupt cross-asset liquidation waterfalls during vol surges', 'Simultaneous correlation-to-1 unwinds'],
    unknownPrivateLimits: ['Confidential fund-level margin calls', 'Client leverage ratios & credit lines'],
  },
  {
    participantId: 'IBFI-P06',
    name: 'Systematic & Discretionary Hedge Funds',
    category: 'BUY_SIDE_LEVERAGED',
    revenueModel: 'Absolute return performance fees + management fee across momentum, stat-arb, macro, and event books.',
    capitalAndInventoryConstraints: 'Volatility-targeted risk parity caps, trailing drawdown deleveraging triggers, monthly redemptions.',
    hedgingPractices: 'Dynamic futures/options overlay when realized vol or cross-asset correlation spikes.',
    observableMarketFootprints: ['Aggressive breakout momentum following structural pivot breaks', 'Volatility-triggered de-grossing cascades'],
    unknownPrivateLimits: ['Exact fund positioning before CFTC CoT delayed release', 'Proprietary stop clusters'],
  },
  {
    participantId: 'IBFI-P07',
    name: 'Proprietary Trading Firms',
    category: 'BUY_SIDE_LEVERAGED',
    revenueModel: 'Short-to-medium horizon directional alpha, cross-exchange basis, and liquidation/sweep capture.',
    capitalAndInventoryConstraints: 'Intraday drawdown limits and exchange collateral margin limits.',
    hedgingPractices: 'Instant inventory flattening on invalidated sweep/auction signals.',
    observableMarketFootprints: ['Aggressive absorption at structural pools followed by rapid displacement', 'Perp-spot basis compression'],
    unknownPrivateLimits: ['Internal firm capital allocations', 'Cross-venue API latency routes'],
  },
  {
    participantId: 'IBFI-P08',
    name: 'Institutional Asset Managers',
    category: 'REAL_MONEY_ASSET_MGR',
    revenueModel: 'AUM-based management fee tracking benchmarked equity, credit, or multi-asset mandates.',
    capitalAndInventoryConstraints: 'Low/no leverage; constrained by benchmark tracking error and cash inflow/outflow schedules.',
    hedgingPractices: 'Month-end / quarter-end target-weight portfolio rebalancing & FX share-class hedging.',
    observableMarketFootprints: ['Multi-day accumulation inside Value Area / POC', 'Month-end close imbalance bursts'],
    unknownPrivateLimits: ['Daily mutual-fund / ETF creation redemption queue before close'],
  },
  {
    participantId: 'IBFI-P09',
    name: 'Pension Funds & Sovereign Wealth Funds',
    category: 'REAL_MONEY_ASSET_MGR',
    revenueModel: 'Long-horizon liability matching and intergenerational real wealth preservation.',
    capitalAndInventoryConstraints: 'Strict asset-allocation policy bands (e.g., 60/40 thresholds), minimal short-term turnover.',
    hedgingPractices: 'Systematic rebalancing between equities and duration/gold after >3–5% relative moves.',
    observableMarketFootprints: ['Sustained counter-trend absorption at deep multi-week discounts', 'Quarter-end duration/FX rebalance flows'],
    unknownPrivateLimits: ['Board allocation thresholds and OTC bilateral block schedules'],
  },
  {
    participantId: 'IBFI-P10',
    name: 'Insurance Companies',
    category: 'REAL_MONEY_ASSET_MGR',
    revenueModel: 'Underwriting float investment yield matching long-dated actuarial liabilities.',
    capitalAndInventoryConstraints: 'Risk-Based Capital (RBC) charges penalizing volatile equity/crypto holdings.',
    hedgingPractices: 'Long-end Treasury duration matching and deep OTM tail-risk protection.',
    observableMarketFootprints: ['Long-duration sovereign bond bid when 10Y/30Y yields spike'],
    unknownPrivateLimits: ['Private placement credit holdings and ALM duration gap'],
  },
  {
    participantId: 'IBFI-P11',
    name: 'Corporate & Commodity Hedgers',
    category: 'CORPORATE_OR_SOVEREIGN',
    revenueModel: 'Operating margin stability via FX & physical input-output forward locking (non-speculative).',
    capitalAndInventoryConstraints: 'Treasury hedge accounting rules and physical delivery exposure calendars.',
    hedgingPractices: 'Forward FX & crude/metals producer selling into sharp price rallies regardless of technical signals.',
    observableMarketFootprints: ['Overhead supply dampening near multi-month commodity highs', 'Predictable FX fix conversion windows'],
    unknownPrivateLimits: ['Corporate treasury budget rates and OTC hedge strikes'],
  },
  {
    participantId: 'IBFI-P12',
    name: 'Central Banks & Monetary Authorities',
    category: 'CORPORATE_OR_SOVEREIGN',
    revenueModel: 'Price stability, financial stability, and foreign reserve diversification.',
    capitalAndInventoryConstraints: 'Sovereign policy mandates; non-profit-maximizing FX/gold intervention.',
    hedgingPractices: 'FX reserve rebalancing and gradual physical bullion accumulation.',
    observableMarketFootprints: ['Policy-rate announcement volatility shocks', 'Persistent structural sovereign gold floor'],
    unknownPrivateLimits: ['Real-time FX reserve intervention levels', 'Confidential IMF/COFER shifts before quarterly release'],
  },
];

function scoreRelevance(symbol: string, p: Omit<InstitutionalParticipantProfile, 'currentRelevanceForSymbol'>): 'HIGH' | 'MEDIUM' | 'LOW' {
  const s = symbol.toUpperCase();
  if (s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) {
    if (['IBFI-P02', 'IBFI-P05', 'IBFI-P06', 'IBFI-P07'].includes(p.participantId)) return 'HIGH';
    if (['IBFI-P03', 'IBFI-P08'].includes(p.participantId)) return 'MEDIUM';
    return 'LOW';
  }
  if (s.includes('EUR') || s.includes('GBP') || s.includes('JPY') || s.includes('UGX')) {
    if (['IBFI-P01', 'IBFI-P02', 'IBFI-P06', 'IBFI-P11', 'IBFI-P12'].includes(p.participantId)) return 'HIGH';
    return 'MEDIUM';
  }
  if (s.includes('GOLD') || s.includes('WTI') || s.includes('OIL')) {
    if (['IBFI-P01', 'IBFI-P06', 'IBFI-P11', 'IBFI-P12'].includes(p.participantId)) return 'HIGH';
    return 'MEDIUM';
  }
  if (['IBFI-P01', 'IBFI-P02', 'IBFI-P04', 'IBFI-P06', 'IBFI-P08', 'IBFI-P09'].includes(p.participantId)) {
    return 'HIGH';
  }
  return 'MEDIUM';
}

export function runIbfiAnalysis(params: {
  symbol: string;
  timeframe: string;
  candles: readonly Candle[];
  orderBook?: IbfiOrderBookLike | null;
  marketState?: MarketStateSnapshot | null;
  alaiAnalysis?: AlaiLiquidityAuctionAnalysis | null;
  macroShockState?: MacroCalendarAndShockGuardState | null;
  spreadBps?: number;
  nowIso?: string;
}): IbfiAnalysisSnapshot {
  const evaluatedAtIso = params.nowIso ?? new Date().toISOString();
  const n = params.candles.length;
  const lastCandle = params.candles[n - 1];
  const spreadBps = params.spreadBps ?? 6.5;

  // Compute observed microstructure evidence
  const obBids = params.orderBook?.bids ?? [];
  const obAsks = params.orderBook?.asks ?? [];
  const bidVol = obBids.reduce((s, b) => s + b.size, 0);
  const askVol = obAsks.reduce((s, a) => s + a.size, 0);
  const totalBookVol = Math.max(1e-6, bidVol + askVol);
  const quoteSkewPct = round(((bidVol - askVol) / totalBookVol) * 100, 1);

  const baselineSpread = params.symbol.includes('BTC') || params.symbol.includes('ETH') ? 4.5 : 2.5;
  const spreadVsBaselineRatio = round(spreadBps / baselineSpread, 2);

  const volRatio = params.alaiAnalysis?.recentSweeps[0]?.relativeVolume ?? 1.0;
  const atrPct = params.marketState?.indicators.atrPct ?? 0.8;
  const volShock = Boolean(params.macroShockState?.volatilityShockGuardActive) || params.marketState?.volBucket === 'V3_SHOCK_VOL';
  const latestSweep = params.alaiAnalysis?.recentSweeps[0];

  // Statistical Inferences (strictly bounded and labeled INFERRED)
  const adverseSelectionScorePct = clamp(
    Math.round(22 + (spreadVsBaselineRatio - 1) * 18 + Math.abs(quoteSkewPct) * 0.35 + (volShock ? 24 : 0)),
    5,
    95
  );
  const liquidityWithdrawalRiskPct = clamp(
    Math.round(18 + (spreadVsBaselineRatio > 1.5 ? 28 : 6) + (volShock ? 30 : 0) + (params.macroShockState?.calendarStatus === 'ACTIVE_EVENT_BLACKOUT' ? 25 : 0)),
    5,
    96
  );
  const deleveragingCascadeScorePct = clamp(
    Math.round(12 + (volShock ? 38 : 0) + (atrPct > 1.8 ? 22 : atrPct * 6) + (latestSweep && !latestSweep.reclaimDetected && latestSweep.volumeConfirmed ? 18 : 0)),
    4,
    94
  );
  const depthInstabilityPct = clamp(
    Math.round(20 + (spreadVsBaselineRatio - 1) * 20 + (volShock ? 25 : 0)),
    8,
    92
  );

  // 5-State Behaviour Probabilities
  const rawAbsorption = clamp(
    24 + (latestSweep?.reclaimDetected ? 36 : 0) + (latestSweep?.volumeConfirmed ? 18 : 0) + (latestSweep && latestSweep.wickToBodyRatio > 1.5 ? 12 : 0),
    8,
    90
  );
  const rawReplenishment = clamp(
    26 + (spreadVsBaselineRatio <= 1.25 ? 24 : 0) + (params.alaiAnalysis?.volumeProfile.auctionState === 'ACCEPTANCE_IN_VALUE' ? 22 : 0),
    8,
    85
  );
  const rawWithdrawal = clamp(
    14 + (liquidityWithdrawalRiskPct * 0.55) + (params.macroShockState?.calendarStatus === 'UPCOMING_SCHEDULED' ? 18 : 0),
    6,
    88
  );
  const rawAggressive = clamp(
    18 + (latestSweep && !latestSweep.reclaimDetected ? 32 : 0) + (Math.abs(quoteSkewPct) > 25 ? 16 : 0) + (volRatio > 1.4 ? 14 : 0),
    8,
    88
  );
  const rawDeleveraging = clamp(
    10 + (deleveragingCascadeScorePct * 0.65),
    5,
    90
  );

  const totalBeh = Math.max(1, rawAbsorption + rawReplenishment + rawWithdrawal + rawAggressive + rawDeleveraging);
  const makeProb = (
    state: InstitutionalBehaviourState,
    label: string,
    raw: number,
    supportingMetrics: string[],
    competingExplanation: string
  ): BehaviourStateProbability => {
    const p = round((raw / totalBeh) * 100, 1);
    const halfWidth = n >= 100 ? 7.5 : 12.0;
    return {
      state,
      label,
      probabilityPct: p,
      confidenceIntervalPct: [round(Math.max(0, p - halfWidth), 1), round(Math.min(100, p + halfWidth), 1)],
      epistemicTag: 'STATISTICAL_INFERENCE',
      inferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY',
      supportingMetrics,
      competingExplanation,
    };
  };

  const behaviourStates: BehaviourStateProbability[] = [
    makeProb(
      'A_LIQUIDITY_ABSORPTION',
      'A · Passive Liquidity Absorption',
      rawAbsorption,
      [
        latestSweep?.reclaimDetected
          ? `Observed sweep (${latestSweep.direction}) reclaimed in ${latestSweep.reclaimSpeedBars} bar(s) on ${latestSweep.relativeVolume}x vol`
          : 'Evaluating wick rejection vs volume clusters near pools',
      ],
      'Could reflect temporary pause between aggressive two-sided retail clips rather than passive institutional warehouse buying.'
    ),
    makeProb(
      'B_LIQUIDITY_REPLENISHMENT',
      'B · Active Quote Replenishment / Balance',
      rawReplenishment,
      [
        `Spread ratio ${spreadVsBaselineRatio}x baseline (${spreadBps} bps)`,
        `Auction state: ${params.alaiAnalysis?.volumeProfile.auctionState ?? 'ROTATIONAL_BALANCE'}`,
      ],
      'Thin L2 top-of-book snapshots can mask hidden iceberg cancellation bursts.'
    ),
    makeProb(
      'C_LIQUIDITY_WITHDRAWAL',
      'C · Pre-Event / Toxicity Liquidity Withdrawal',
      rawWithdrawal,
      [
        `Withdrawal risk score ${liquidityWithdrawalRiskPct}%`,
        `Macro guard: ${params.macroShockState?.calendarStatus ?? 'CLEAR'}`,
      ],
      'Spread widening may stem from localized volatility spike rather than coordinated dealer retreat.'
    ),
    makeProb(
      'D_AGGRESSIVE_DIRECTIONAL_EXECUTION',
      'D · Aggressive Directional Parent Execution',
      rawAggressive,
      [
        `L2 Quote Skew (OBI): ${quoteSkewPct >= 0 ? '+' : ''}${quoteSkewPct}%`,
        `Post-sweep continuation/displacement check`,
      ],
      'Momentum impulse could be short-horizon systematic chasing without fundamental real-money sponsorship.'
    ),
    makeProb(
      'E_FORCED_DELEVERAGING',
      'E · Forced Deleveraging / Margin Unwind Pressure',
      rawDeleveraging,
      [
        `Cascade vulnerability score ${deleveragingCascadeScorePct}%`,
        `Vol bucket: ${params.marketState?.volBucket ?? 'V2_NORMAL_VOL'}`,
      ],
      'Sharp directional move without prime-broker margin call confirmation could just be illiquid gap repricing.'
    ),
  ];

  const sortedBeh = [...behaviourStates].sort((a, b) => b.probabilityPct - a.probabilityPct);
  const dominant = sortedBeh[0];
  const second = sortedBeh[1];
  const ambiguityDetected = dominant.probabilityPct - second.probabilityPct < 8.0;

  // Strict Epistemic Boundary Audit Metrics
  const epistemicAuditMetrics: EpistemicTaggedMetric[] = [
    {
      metricId: 'EPI-OBS-01',
      label: 'Current Bid/Ask Spread & L2 Imbalance',
      valueText: `${spreadBps.toFixed(2)} bps · OBI ${quoteSkewPct >= 0 ? '+' : ''}${quoteSkewPct}%`,
      tag: 'OBSERVED_EVIDENCE',
      explanation: 'Directly measured from current market feed top-of-book & simulated/live L2 depth snapshots.',
    },
    {
      metricId: 'EPI-OBS-02',
      label: 'Causal OHLCV Bar & Volume Multiple',
      valueText: `${n} bars · Close ${lastCandle?.close ?? 0} · RelVol ${volRatio}x`,
      tag: 'OBSERVED_EVIDENCE',
      explanation: 'Directly computed from confirmed historical OHLCV bars without future lookahead.',
    },
    {
      metricId: 'EPI-INF-01',
      label: 'Dominant Institutional Behaviour State',
      valueText: `${dominant.label} (${dominant.probabilityPct}% [${dominant.confidenceIntervalPct[0]}–${dominant.confidenceIntervalPct[1]}%])`,
      tag: 'STATISTICAL_INFERENCE',
      inferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY',
      explanation: 'Probabilistic inference synthesized from OHLCV, sweep/reclaim structure, and spread/OBI telemetry.',
    },
    {
      metricId: 'EPI-INF-02',
      label: 'Adverse-Selection & Deleveraging Proxy',
      valueText: `AdverseSel ${adverseSelectionScorePct}% · Deleveraging ${deleveragingCascadeScorePct}%`,
      tag: 'STATISTICAL_INFERENCE',
      inferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY',
      explanation: 'Indirect pressure proxy inferred from spread expansion, OBI skew, and conditional volatility.',
    },
    {
      metricId: 'EPI-UNK-01',
      label: 'Dealer Warehouse & Prime-Broker Margin Calls',
      valueText: 'UNOBSERVABLE PRIVATE STATE',
      tag: 'UNKNOWN_PRIVATE_INFO',
      explanation: 'True institutional OTC inventory, dark-pool resting size, and bilateral margin calls are never visible in public/retail feeds.',
    },
  ];

  // Multi-Source Data Provenance Matrix
  const provenanceMatrix: DataProvenanceMatrixRow[] = [
    {
      sourceId: 'SRC-OHLCV-L2',
      sourceName: 'ATLAS Market Data & Broker/Exchange Feed',
      coverage: 'OHLCV bars, bid/ask spread, top-of-book L2 depth (current instrument)',
      latencyClass: 'SUB_SECOND_STREAM',
      timeliness: 'REALTIME_SIMULATED_OR_PUBLIC',
      authoritativeFor: ['Price discovery', 'Causal pivots', 'Spread', 'ESTIMATED_OHLCV_POC'],
      limitations: ['Does NOT expose centralized institutional order IDs or hidden reserve liquidity'],
    },
    {
      sourceId: 'SRC-RETAIL-BOOK',
      sourceName: 'Broker Client Positioning / Retail Sentiment Proxy (OANDA-style)',
      coverage: 'Aggregated retail net long/short ratio & clustered stop/order heatmaps (FX/Metals)',
      latencyClass: 'UNAVAILABLE_IN_CURRENT_FEED',
      timeliness: 'EXTERNAL_FEED_REQUIRED',
      authoritativeFor: ['Contrarian retail crowding indicators'],
      limitations: ['Represents retail broker segment ONLY; never represents global interbank dealer or CME futures books'],
    },
    {
      sourceId: 'SRC-CME-VAP',
      sourceName: 'Centralized Futures Volume-at-Price (CME / ICE / Binance Trade Prints)',
      coverage: 'Tick-level executed aggressive buy vs sell delta & true volume-at-price',
      latencyClass: 'UNAVAILABLE_IN_CURRENT_FEED',
      timeliness: 'EXTERNAL_FEED_REQUIRED',
      authoritativeFor: ['AUTHORITATIVE_VOLUME_AT_PRICE_POC', 'Cumulative Volume Delta (CVD)'],
      limitations: ['Currently approximated via ALAI ESTIMATED_OHLCV_POC Methods A–D until tick-footprint feed is bridged'],
    },
    {
      sourceId: 'SRC-CFTC-COT',
      sourceName: 'CFTC Commitments of Traders (Legacy & TFF)',
      coverage: 'Weekly Leveraged Funds, Asset Managers & Dealer Swap positioning',
      latencyClass: 'WEEKLY_DELAYED',
      timeliness: 'DELAYED_DISCLOSURE',
      authoritativeFor: ['Medium-horizon institutional crowding (Tuesday snapshot released Friday)'],
      limitations: ['3-day publication lag; unsuitable for intraday sweep timing'],
    },
    {
      sourceId: 'SRC-MACRO-CAL',
      sourceName: 'Institutional Macro & Calendar Schedule (CPI/FOMC/Fix/Expiry)',
      coverage: 'Scheduled central bank decisions, CPI/NFP/GDP, London 4pm FX Fix, Month/Quarter-End',
      latencyClass: 'BAR_CLOSE_SYNC',
      timeliness: 'REALTIME_SIMULATED_OR_PUBLIC',
      authoritativeFor: ['Pre-event blackout windows', 'Liquidity withdrawal forecasts'],
      limitations: ['Unscheduled geopolitical shocks trigger dynamic volatility guard instead of calendar'],
    },
  ];

  // Institutional Event Schedule Intelligence
  const nowDate = new Date(evaluatedAtIso);
  const utcHour = nowDate.getUTCHours();
  const utcDay = nowDate.getUTCDate();
  const nearLondonFix = utcHour >= 15 && utcHour <= 16;
  const nearMonthEnd = utcDay >= 27;

  const institutionalEventIntelligence: InstitutionalEventScheduleNote[] = [
    {
      eventType: 'Central Bank / CPI / Jobs / Bond Auctions',
      windowStatus:
        params.macroShockState?.calendarStatus === 'ACTIVE_EVENT_BLACKOUT'
          ? 'ACTIVE_BLACKOUT'
          : params.macroShockState?.calendarStatus === 'UPCOMING_SCHEDULED'
          ? 'PRE_EVENT_CAUTION'
          : 'CLEAR',
      institutionalFlowMechanism: 'Dealer banks widen spreads and thin depth prior to tier-1 macro prints to avoid toxic adverse selection.',
      spreadAndVolExpectation: params.macroShockState?.nextEvent
        ? `Scheduled: ${params.macroShockState.nextEvent.title} (${params.macroShockState.nextEvent.minutesUntilEvent}m)`
        : 'No immediate tier-1 macro release queued; shock guard monitoring continuously.',
    },
    {
      eventType: 'London 4pm WM/Refinitiv FX Fix & Session Overlap',
      windowStatus: nearLondonFix ? 'PRE_EVENT_CAUTION' : 'PERIODIC_WATCH',
      institutionalFlowMechanism: 'Agency desks execute benchmark fix orders inside short clustering windows regardless of local momentum.',
      spreadAndVolExpectation: nearLondonFix
        ? 'Currently inside 15:00–16:59 UTC London Fix institutional flow window.'
        : 'Outside primary 16:00 UTC FX benchmark fixing window.',
    },
    {
      eventType: 'Month-End / Quarter-End Asset-Manager Rebalancing',
      windowStatus: nearMonthEnd ? 'PRE_EVENT_CAUTION' : 'PERIODIC_WATCH',
      institutionalFlowMechanism: 'Pension & multi-asset funds rebalance equity/bond/FX drift toward policy target weights.',
      spreadAndVolExpectation: nearMonthEnd
        ? 'Late-month calendar day — elevated mechanical index & FX rebalance flow.'
        : 'Mid-month calendar — mechanical pension rebalance pressure muted.',
    },
  ];

  const participantKnowledgeGraph: InstitutionalParticipantProfile[] = PARTICIPANT_KNOWLEDGE_GRAPH.map((p) => ({
    ...p,
    currentRelevanceForSymbol: scoreRelevance(params.symbol, p),
  }));

  // Risk Guardian Integration Decision
  let recommendedAction: IbfiAnalysisSnapshot['riskGuardianIntegration']['recommendedAction'] = 'AUTHORIZE_NORMAL';
  let sizeCapMultiplier = 1.0;
  let rgRationale = 'No severe adverse-selection or forced-deleveraging stress inferred; Risk Guardian operates normal Paper sizing.';

  if (
    params.macroShockState?.volatilityShockGuardActive ||
    params.macroShockState?.calendarStatus === 'ACTIVE_EVENT_BLACKOUT' ||
    deleveragingCascadeScorePct >= 75
  ) {
    recommendedAction = 'BLOCK_NEW_ENTRIES';
    sizeCapMultiplier = 0.0;
    rgRationale = `Blocked new entries: ${
      deleveragingCascadeScorePct >= 75
        ? `Deleveraging cascade risk ${deleveragingCascadeScorePct}%`
        : params.macroShockState?.shockGuardTriggerReason ?? 'Macro event blackout'
    }.`;
  } else if (ambiguityDetected || adverseSelectionScorePct >= 55 || liquidityWithdrawalRiskPct >= 60) {
    recommendedAction = 'REDUCE_SIZE';
    sizeCapMultiplier = 0.5;
    rgRationale = `50% Risk Guardian size throttle due to ${
      ambiguityDetected ? 'ambiguous competing behaviour hypotheses' : `adverse selection (${adverseSelectionScorePct}%)`
    }.`;
  }

  // 9-Point Explainability Card aligned with ALAI Signal Candidate + Epistemic Integrity
  const alaiVerdict = params.alaiAnalysis?.signalCandidate.verdict ?? 'WAIT';
  const finalVerdict: IbfiNinePointExplanation['verdict'] =
    recommendedAction === 'BLOCK_NEW_ENTRIES'
      ? 'NO-TRADE'
      : ambiguityDetected && (alaiVerdict === 'BUY' || alaiVerdict === 'SELL')
      ? 'WAIT'
      : alaiVerdict;

  const ninePointExplanation: IbfiNinePointExplanation = {
    verdict: finalVerdict,
    whatIsHappening: `${dominant.label} holds highest inferred posterior (${dominant.probabilityPct}%) on ${params.symbol} (${params.timeframe}) while ALAI candidate posture is ${alaiVerdict}.`,
    whyHappening: latestSweep
      ? `Price swept ${latestSweep.poolType} (${latestSweep.poolPrice}) by ${latestSweep.sweepDepthAtr} ATR on ${latestSweep.relativeVolume}x volume and ${latestSweep.reclaimDetected ? `reclaimed in ${latestSweep.reclaimSpeedBars} bar(s)` : 'failed to reclaim'}.`
      : `Price is oscillating near consensus OHLCV POC $${params.alaiAnalysis?.volumeProfile.consensusPocPrice ?? lastCandle?.close ?? 0} with OBI ${quoteSkewPct}%.`,
    supportingObservedEvidence: [
      `Spread: ${spreadBps.toFixed(2)} bps (${spreadVsBaselineRatio}x baseline)`,
      `L2 Quote Skew (OBI): ${quoteSkewPct >= 0 ? '+' : ''}${quoteSkewPct}%`,
      `Regime: ${params.marketState?.regime.current ?? 'MEAN_REVERTING'} · Vol Bucket: ${params.marketState?.volBucket ?? 'V2_NORMAL_VOL'}`,
    ],
    alternativeExplanations: [
      `Runner-up state ${second.label} (${second.probabilityPct}%) remains plausible — ${second.competingExplanation}`,
      'Broker L2 snapshot does not show dark pools, bilateral OTC dealer flow, or CME futures trade delta.',
    ],
    whereEvidenceStrongest:
      latestSweep
        ? `At structural pool ${latestSweep.poolId} ($${latestSweep.poolPrice}) and consensus POC $${params.alaiAnalysis?.volumeProfile.consensusPocPrice ?? 0}.`
        : `Within rolling Value Area [$${params.alaiAnalysis?.volumeProfile.consensusValPrice ?? 0} – $${params.alaiAnalysis?.volumeProfile.consensusVahPrice ?? 0}].`,
    whenObserved: `${evaluatedAtIso} (${params.timeframe} confirmed close evaluation).`,
    outcomeInvestigated:
      params.alaiAnalysis?.empiricalAcceptance.status === 'RESEARCH-INCOMPLETE'
        ? `RESEARCH-INCOMPLETE (${params.alaiAnalysis.empiricalAcceptance.totalSampleTrades}/${params.alaiAnalysis.empiricalAcceptance.minRequiredTrades} sweep events); outcome remains under empirical observation.`
        : `Post-sweep expectancy ${params.alaiAnalysis?.empiricalAcceptance.expectancyR ?? 0}R across ${params.alaiAnalysis?.empiricalAcceptance.totalSampleTrades ?? 0} historical events.`,
    confidencePct: dominant.probabilityPct,
    confidenceIntervalPct: dominant.confidenceIntervalPct,
    invalidationCriteria: [
      latestSweep ? `Sustained acceptance beyond swept extreme $${latestSweep.sweepExtreme}` : 'Break outside rolling Value Area with >= 1.5x relative volume',
      'Spread surge > 2.5x baseline or Risk Guardian shock guard trigger',
    ],
  };

  return {
    version: 'IBFI-v1.0',
    symbol: params.symbol,
    timeframe: params.timeframe,
    evaluatedAtIso,
    epistemicBoundaryStatement:
      'IBFI strictly separates OBSERVED_EVIDENCE (OHLCV/Spread/L2) from STATISTICAL_INFERENCE (inferred behaviour — never claimed as verified private inventory) and UNKNOWN_PRIVATE_INFO.',
    epistemicAuditMetrics,
    dominantBehaviourState: dominant.state,
    dominantInferenceLabel: 'INFERRED — NOT VERIFIED PRIVATE INVENTORY',
    ambiguityDetected,
    behaviourStates,
    liquidityAndCapitalPressure: {
      adverseSelectionScorePct,
      liquidityWithdrawalRiskPct,
      deleveragingCascadeScorePct,
      quoteSkewPct,
      spreadVsBaselineRatio,
      depthInstabilityPct,
      oandaAndRetailBookLimitationNote:
        'Retail broker order books reflect localized client flow only and must never be conflated with global dealer bank inventory or centralized CME futures volume-at-price.',
    },
    participantKnowledgeGraph,
    provenanceMatrix,
    institutionalEventIntelligence,
    ninePointExplanation,
    riskGuardianIntegration: {
      recommendedAction,
      sizeCapMultiplier,
      rationale: rgRationale,
    },
  };
}
