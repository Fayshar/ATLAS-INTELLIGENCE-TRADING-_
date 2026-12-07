// Pure Domain Layer — ATLAS Total Market Intelligence Doctrine v1.0
// Zero Network I/O, Zero Framework Dependencies, Deterministic Reproducibility

import type { MarketAsset, Strategy } from '../types/atlas.ts';
import type {
  AssetAlphaSignal,
  CorrelationMatrixPayload,
  FeatureDriftMetric,
  MicrostructureMetrics,
  VolSurfacePoint,
} from './quantAnalytics.ts';
import type { VenueFeedConnector } from './marketInfrastructure.ts';
import type { BrokerAdapterSession } from './brokerIntegration.ts';
import type { FundamentalDossierSectionV1 } from './contracts.ts';
import { sha256Hex } from './auditChain.ts';

export type TradingHorizon = 'INTRADAY' | 'SWING' | 'POSITION' | 'STRUCTURAL';

export type IntelligenceDomainId =
  | 'FUNDAMENTAL'
  | 'MACROECONOMIC'
  | 'GEOPOLITICAL'
  | 'FINANCIAL_VALUATION'
  | 'TECHNICAL_STRUCTURE'
  | 'QUANTITATIVE_STAT'
  | 'BEHAVIOURAL_SENTIMENT'
  | 'MARKET_STRUCTURAL'
  | 'CROSS_ASSET'
  | 'DERIVATIVES_VOL'
  | 'RISK_EXPOSURE'
  | 'OPERATIONAL_VENUE';

export type EpistemicStatus =
  | 'OBSERVED_FACT'
  | 'MODEL_OUTPUT'
  | 'ESTIMATE'
  | 'INTERPRETATION'
  | 'HYPOTHESIS'
  | 'FORECAST'
  | 'UNVERIFIED_CLAIM'
  | 'STALE_CLAIM'
  | 'CONTRADICTED_CLAIM'
  | 'CURATED_BASELINE'
  | 'UNKNOWN';

export type EvidenceQualityState =
  | 'VERIFIED'
  | 'CURATED_BASELINE'
  | 'STALE'
  | 'CONFLICTING'
  | 'MISSING'
  | 'UNAVAILABLE'
  | 'NOT_APPLICABLE';

export type DoctrineRecommendation =
  | 'ACTIONABLE'
  | 'CAUTION_REDUCED'
  | 'ABSTAIN_NO_ACTION';

export interface IntelligenceTaxonomyDomain {
  domainId: IntelligenceDomainId;
  label: string;
  description: string;
  applicableCategories: MarketAsset['category'][];
  freshnessSlaSec: number;
  requiredForAction: boolean;
  failureBehaviour: string;
}

export interface InstrumentFundamentalsProfile {
  symbol: string;
  category: MarketAsset['category'];
  instrumentKind: string;
  primaryDriver: string;
  applicableMetrics: {
    label: string;
    value: string;
    epistemicStatus: EpistemicStatus;
    source: string;
    publishedAtIso: string | null;
  }[];
  notApplicableMetrics: {
    metric: string;
    reason: string;
  }[];
  upcomingCatalysts: {
    event: string;
    expectedWindow: string;
    materiality: 'HIGH' | 'MEDIUM' | 'LOW';
  }[];
  limitations: string[];
}

export interface MacroGeopoliticalFactor {
  id: string;
  pillar: 'MACROECONOMIC' | 'GEOPOLITICAL';
  factor: string;
  observedReading: string;
  epistemicStatus: EpistemicStatus;
  impactOnAsset: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL' | 'NOT_APPLICABLE';
  score: number; // -1.0 to +1.0
  rationale: string;
  source: string;
  publishedAtIso: string | null;
}

export interface BehaviouralSentimentRead {
  crowdingState: 'EXTREME_LONG' | 'EXTREME_SHORT' | 'BALANCED' | 'LOW_CONVICTION';
  fearGreedProxyScore: number; // 0 to 100
  orderFlowImbalancePct: number;
  vpinToxicity: number;
  contrarianRiskFlag: boolean;
  narrativeSummary: string;
  epistemicDistinction: string;
}

export interface DomainEvidenceItem {
  domainId: IntelligenceDomainId;
  label: string;
  qualityState: EvidenceQualityState;
  epistemicStatus: EpistemicStatus;
  summary: string;
  sourceIdentity: string;
  publicationTimeIso: string | null;
  retrievalTimeIso: string;
  ageSec: number | null;
  slaSec: number;
  transformation: string;
  methodologyVersion: string;
  isSyntheticOrCurated?: boolean;
}

export interface ContradictionFinding {
  id: string;
  severity: 'CRITICAL' | 'MODERATE' | 'MINOR';
  thesisClaim: string;
  counterEvidence: string;
  sourceDomain: IntelligenceDomainId;
  implication: string;
}

export interface InformationGap {
  gapId: string;
  domainId: IntelligenceDomainId;
  severity: 'BLOCKING' | 'ADVISORY';
  requiredIntelligence: string;
  verifiedState: EvidenceQualityState;
  limitationReason: string;
}

export interface ProvenanceRecord {
  recordId: string;
  dossierId: string;
  symbol: string;
  horizon: TradingHorizon;
  sourceCount: number;
  inputsDigest: string;
  parametersDigest: string;
  methodologyVersion: string;
  reproducibilityHash: string;
  generatedAtIso: string;
  recommendation: DoctrineRecommendation;
  coveragePct: number;
}

export interface MultiLevelExplanations {
  foundational: {
    headline: string;
    plainEnglishThesis: string;
    keyNumbersExplained: string[];
    whyAbstainOrAct: string;
    sections: {
      whatAssetIs: string;
      whatMovesPrice: string;
      currentConditionMeaning: string;
      importantIndicatorsShow: string;
      whatCouldSucceedOrFail: {
        succeedCase: string;
        failCase: string;
      };
      potentialLoss: string;
    };
  };
  professional: {
    executiveMemo: string;
    bullAndBearDrivers: string[];
    invalidationConditions: string[];
    executionPosture: string;
    sections: {
      multiTimeframeStructure: string;
      fundamentalCatalysts: string;
      technicalConfluence: string;
      volatilityAndLiquidity: string;
      riskRewardAndSizing: string;
      correlationAndPortfolioImpact: string;
      regimeStrategyPerformance: string;
    };
  };
  quantitative: {
    statisticalProfile: string;
    equationsAndParameters: string[];
    reproducibilityNote: string;
    sections: {
      stochasticStatisticalInference: string;
      optionsSurfaceAndVrp: string;
      microstructureOrderFlowToxicity: string;
      factorCrossAssetTransmission: string;
      regimePredictiveModels: string;
      bayesianProbabilisticForecast: string;
      executionOptimizationImpact: string;
      portfolioOptimizationTailRisk: string;
      driftOverfittingOosValidation: string;
    };
  };
}

export interface StrategyDependencyEvaluation {
  strategyId: string;
  strategyName: string;
  strategyType: Strategy['type'];
  targetAsset: string;
  requiredDomains: IntelligenceDomainId[];
  minCoveragePct: number;
  maxAllowedPsi: number;
  observedCoveragePct: number;
  observedMaxPsi: number;
  missingOrDegradedDomains: IntelligenceDomainId[];
  eligibility: 'ELIGIBLE' | 'DEGRADED_WARN' | 'ABSTAIN_BLOCKED';
  rationale: string;
}

export interface TradeIntelligenceDossier {
  dossierId: string;
  doctrineVersion: '1.0';
  symbol: string;
  assetName: string;
  category: MarketAsset['category'];
  horizon: TradingHorizon;
  proposedSide: 'BUY' | 'SELL' | 'AUTO_BEST';
  directionalThesis: 'LONG' | 'SHORT' | 'NEUTRAL';
  recommendation: DoctrineRecommendation;
  abstentionReasons: string[];
  riskAuthorityClear: boolean;
  riskAuthorityNote: string;
  coveragePct: number;
  freshnessScorePct: number;
  verifiedDomainsCount: number;
  applicableDomainsCount: number;
  staleOrMissingCount: number;
  expectedNetEdgeBps: number;
  confidencePct: number;
  uncertaintySummary: string;
  explicitLimitations: string[];
  fundamentals: InstrumentFundamentalsProfile;
  macroGeopolitical: MacroGeopoliticalFactor[];
  behaviouralSentiment: BehaviouralSentimentRead;
  crossAssetDrivers: {
    correlatedSymbol: string;
    correlation: number;
    interpretation: string;
  }[];
  derivativesSnapshot: {
    applicable: boolean;
    tenorLabel: string;
    impliedVolPct: number | null;
    realizedVolPct: number | null;
    vrpBps: number | null;
    fundingOrRollNote: string;
  };
  evidenceMatrix: DomainEvidenceItem[];
  contradictions: ContradictionFinding[];
  informationGaps: InformationGap[];
  explanations: MultiLevelExplanations;
  provenance: ProvenanceRecord;
  syntheticOrCuratedDomains?: IntelligenceDomainId[];
  fundamentalSection?: FundamentalDossierSectionV1;
}

export interface BuildDossierInput {
  asset: MarketAsset;
  timeframe: string;
  horizon: TradingHorizon;
  proposedSide?: 'BUY' | 'SELL' | 'AUTO_BEST';
  signal: AssetAlphaSignal;
  microstructure: MicrostructureMetrics;
  volSurface: VolSurfacePoint[];
  correlations: CorrelationMatrixPayload;
  featureDrift: FeatureDriftMetric[];
  feed?: VenueFeedConnector;
  dataQualityScore: number;
  brokerAdapter?: BrokerAdapterSession;
  killSwitchActive: boolean;
  dailyLossBreached: boolean;
  var99Usd: number;
  var99LimitUsd: number;
  grossLeverage: number;
  maxGrossLeverage: number;
  simulateMissingEvidence?: boolean;
  nowIso?: string;
  multiTimeframeSignals?: {
    timeframe: string;
    regime: string;
    zScore: number;
    rsi14: number;
    directionalBias: string;
  }[];
  portfolioPositionWeightPct?: number;
  portfolioEquityUsd?: number;
  ensembleWeights?: {
    statArb: number;
    microstructureMm: number;
    macroTrend: number;
    volSurfaceArb: number;
  };
  championModel?: {
    modelId: string;
    name: string;
    sharpeOos: number;
    informationCoefficient: number;
    maxPsiDrift: number;
    stage: string;
  };
  liveFundamentalObservations?: Partial<
    Record<
      'FUNDAMENTAL' | 'FINANCIAL_VALUATION' | 'MACROECONOMIC' | 'GEOPOLITICAL',
      LiveFundamentalObservationInput
    >
  >;
  fundamentalSection?: FundamentalDossierSectionV1;
}

export interface LiveFundamentalObservationInput {
  summary: string;
  sourceIdentity: string;
  publicationTimeIso: string;
  epistemicStatus?: EpistemicStatus;
  score?: number;
  isSyntheticOrCurated?: boolean;
}

// 1. Total Market Intelligence Taxonomy (12 Canonical Domains)
export const INTELLIGENCE_TAXONOMY: IntelligenceTaxonomyDomain[] = [
  {
    domainId: 'FUNDAMENTAL',
    label: 'Instrument & Asset Fundamentals',
    description: 'Asset-specific economic drivers: protocol/supply, cashflows, rate spreads, or event terms.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 86400,
    requiredForAction: true,
    failureBehaviour: 'Mark MISSING/STALE; downgrade confidence or abstain on long horizons.',
  },
  {
    domainId: 'MACROECONOMIC',
    label: 'Macroeconomic Regime',
    description: 'Real yields, policy rates, inflation trajectory, and global liquidity impulse.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 86400,
    requiredForAction: true,
    failureBehaviour: 'Block SWING/POSITION/STRUCTURAL conviction when macro data is stale.',
  },
  {
    domainId: 'GEOPOLITICAL',
    label: 'Geopolitical & Regulatory Vectors',
    description: 'Export controls, sanctions, shipping chokepoints, and regulatory rulings.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 86400,
    requiredForAction: false,
    failureBehaviour: 'Flag advisory risk premium uncertainty in dossier.',
  },
  {
    domainId: 'FINANCIAL_VALUATION',
    label: 'Financial & Valuation Multiples',
    description: 'Forward P/E, EV/EBITDA, FCF yield, and balance-sheet leverage (Equities only).',
    applicableCategories: ['Equities'],
    freshnessSlaSec: 86400,
    requiredForAction: true,
    failureBehaviour: 'Explicitly emit NOT_APPLICABLE for non-corporate asset classes.',
  },
  {
    domainId: 'TECHNICAL_STRUCTURE',
    label: 'Technical & Market Structure',
    description: '24h range location, trend regime, RSI(14), and support/resistance pivots.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 15,
    requiredForAction: true,
    failureBehaviour: 'Abstain on momentum/breakout entries if OHLCV feed is disconnected.',
  },
  {
    domainId: 'QUANTITATIVE_STAT',
    label: 'Quantitative & Statistical Engine',
    description: 'Ornstein-Uhlenbeck half-life, rolling Z-score, Hurst exponent, and PSI drift.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 15,
    requiredForAction: true,
    failureBehaviour: 'Trigger ABSTAIN_NO_ACTION if max feature PSI drift exceeds 0.25.',
  },
  {
    domainId: 'BEHAVIOURAL_SENTIMENT',
    label: 'Sentiment & Behavioural Crowding',
    description: 'Crowding extremes, aggressive flow share, and narrative divergence warnings.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 60,
    requiredForAction: false,
    failureBehaviour: 'Emit contrarian contradiction alert when crowding hits extreme bounds.',
  },
  {
    domainId: 'MARKET_STRUCTURAL',
    label: 'L2 Microstructure & Toxicity',
    description: 'L2 orderbook imbalance (OFI), bid/ask depth walls, spread bps, and VPIN toxicity.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 10,
    requiredForAction: true,
    failureBehaviour: 'Abstain on aggressive orders if VPIN > 0.65 or spread widens anomalously.',
  },
  {
    domainId: 'CROSS_ASSET',
    label: 'Cross-Asset Relationship Matrix',
    description: 'Rolling Pearson correlations and macro contagion beta across tracked assets.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 60,
    requiredForAction: false,
    failureBehaviour: 'Warn on unhedged portfolio beta concentration.',
  },
  {
    domainId: 'DERIVATIVES_VOL',
    label: 'Derivatives, Funding & Vol Surface',
    description: 'Implied vs realized volatility risk premium (VRP), 25-delta skew, and roll/funding.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities'],
    freshnessSlaSec: 300,
    requiredForAction: false,
    failureBehaviour: 'Mark NOT_APPLICABLE for binary event contracts without listed options.',
  },
  {
    domainId: 'RISK_EXPOSURE',
    label: 'Independent Risk & Capital Authority',
    description: '99% VaR headroom, gross leverage ceiling, daily drawdown limit, and Kill Switch.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 5,
    requiredForAction: true,
    failureBehaviour: 'Absolute veto: no model/agent may bypass Risk Guardian.',
  },
  {
    domainId: 'OPERATIONAL_VENUE',
    label: 'Venue Feed & Broker Session Health',
    description: 'Feed connector status, S4 price-collar quality score, rate tokens, and reconciliation.',
    applicableCategories: ['Crypto', 'Forex', 'Equities', 'Commodities', 'Prediction'],
    freshnessSlaSec: 5,
    requiredForAction: true,
    failureBehaviour: 'Enforce ABSTAIN_NO_ACTION on feed disconnect or ORDER_STATE_UNCERTAIN halt.',
  },
];

function stableDigest(input: string): string {
  return `0x${sha256Hex(input)}`;
}

const CURATED_BASELINE_EPOCH_ISO = '2026-11-01T00:00:00.000Z';

export function getInstrumentFundamentalsProfile(
  asset: MarketAsset,
  nowIso: string = CURATED_BASELINE_EPOCH_ISO,
  liveFundamentalFeedAttached: boolean = false
): InstrumentFundamentalsProfile {
  const curatedEpistemic: EpistemicStatus = liveFundamentalFeedAttached
    ? 'OBSERVED_FACT'
    : 'CURATED_BASELINE';
  const metricPubIso = liveFundamentalFeedAttached ? nowIso : CURATED_BASELINE_EPOCH_ISO;

  if (asset.symbol === 'NVDA') {
    return {
      symbol: asset.symbol,
      category: asset.category,
      instrumentKind: 'US Large-Cap Semiconductor Equity (NASDAQ)',
      primaryDriver: 'Hyperscaler AI Capex cycle, Blackwell/Rubin rack ramp, and gross margin durability',
      applicableMetrics: [
        { label: 'Forward P/E (NTM)', value: '31.4x (Curated Benchmark)', epistemicStatus: liveFundamentalFeedAttached ? 'ESTIMATE' : 'CURATED_BASELINE', source: 'SEC 10-Q + Curated Structural Baseline', publishedAtIso: metricPubIso },
        { label: 'EV / EBITDA (TTM)', value: '36.8x', epistemicStatus: curatedEpistemic, source: 'SEC EDGAR Baseline Registry', publishedAtIso: metricPubIso },
        { label: 'Data Center Revenue Mix', value: '87.6% YoY Growth +94%', epistemicStatus: curatedEpistemic, source: 'Quarterly Earnings Baseline', publishedAtIso: metricPubIso },
        { label: 'Net Cash / Balance Sheet', value: '+$29.8B Net Cash', epistemicStatus: curatedEpistemic, source: 'SEC 10-Q Baseline', publishedAtIso: metricPubIso },
      ],
      notApplicableMetrics: [
        { metric: 'Perpetual Funding Rate', reason: 'Spot cash equity; no perpetual swap funding mechanism.' },
        { metric: 'Sovereign Policy Rate Spread', reason: 'Single-name equity rather than FX pair.' },
      ],
      upcomingCatalysts: [
        { event: 'Quarterly Earnings & Datacenter Guidance', expectedWindow: 'Scheduled Filing Window', materiality: 'HIGH' },
        { event: 'US BIS Export Licensing Review', expectedWindow: 'Regulatory Monitoring', materiality: 'HIGH' },
      ],
      limitations: [
        'Curated structural baseline shown unless live EDGAR/earnings API connector is attached.',
        'Quarterly GAAP financial filings lag intraday price action by up to 90 days.',
      ],
    };
  }

  if (asset.symbol === 'SPY') {
    return {
      symbol: asset.symbol,
      category: asset.category,
      instrumentKind: 'US Large-Cap Broad Index ETF (NYSE Arca)',
      primaryDriver: 'S&P 500 aggregate EPS growth, equity risk premium vs UST 10Y, and passive ETF flows',
      applicableMetrics: [
        { label: 'Index Forward P/E', value: '21.6x (Curated Benchmark)', epistemicStatus: liveFundamentalFeedAttached ? 'ESTIMATE' : 'CURATED_BASELINE', source: 'Index Aggregate Earnings Baseline', publishedAtIso: metricPubIso },
        { label: 'Equity Risk Premium (ERP)', value: '0.42% (Curated Baseline)', epistemicStatus: liveFundamentalFeedAttached ? 'MODEL_OUTPUT' : 'CURATED_BASELINE', source: 'Earnings Yield - UST 10Y Baseline', publishedAtIso: metricPubIso },
        { label: 'Expense Ratio / Tracking Diff', value: '9.45 bps / -1.1 bps', epistemicStatus: curatedEpistemic, source: 'Fund Prospectus Baseline', publishedAtIso: metricPubIso },
      ],
      notApplicableMetrics: [
        { metric: 'Single-Issuer Credit Covenant', reason: 'Diversified 500-constituent capitalization-weighted basket.' },
      ],
      upcomingCatalysts: [
        { event: 'Monthly US CPI & Non-Farm Payrolls', expectedWindow: 'Scheduled Macro Calendar', materiality: 'HIGH' },
        { event: 'Quarterly S&P OpEx / Rebalance', expectedWindow: 'Quarterly Cycle', materiality: 'MEDIUM' },
      ],
      limitations: [
        'Curated structural baseline active when live index fundamental feed is detached.',
        'Top-7 mega-cap index weight creates single-factor concentration hidden by index label.',
      ],
    };
  }

  if (asset.category === 'Crypto') {
    const isBtc = asset.symbol.includes('BTC');
    return {
      symbol: asset.symbol,
      category: asset.category,
      instrumentKind: isBtc ? 'Bitcoin Spot / Perpetual Benchmark' : 'Ethereum & L1 Settlement Network',
      primaryDriver: isBtc
        ? 'Spot ETF net creation flows, global liquidity impulse, and perpetual basis/funding'
        : 'L1/L2 fee burn, staking yield vs US T-Bill rate, and ETH/BTC institutional rotation',
      applicableMetrics: [
        { label: 'Perpetual Funding (Structural Ref)', value: isBtc ? 'Positive carry watch' : 'Moderate basis watch', epistemicStatus: curatedEpistemic, source: 'Curated Derivatives Baseline', publishedAtIso: metricPubIso },
        { label: 'Spot ETF Flow Context', value: isBtc ? 'Net creation driver' : 'Net flow sensitivity', epistemicStatus: curatedEpistemic, source: 'Curated Custody Baseline', publishedAtIso: metricPubIso },
        { label: isBtc ? 'Exchange Reserve Trend' : 'Native Staking Yield', value: isBtc ? 'Multi-year exchange outflow trend' : 'Protocol staking baseline', epistemicStatus: liveFundamentalFeedAttached ? 'ESTIMATE' : 'CURATED_BASELINE', source: 'On-Chain Structural Registry', publishedAtIso: metricPubIso },
      ],
      notApplicableMetrics: [
        { metric: 'P/E Ratio & GAAP EPS', reason: 'Decentralized non-corporate monetary/settlement asset without corporate earnings.' },
        { metric: 'Corporate EV/EBITDA', reason: 'No corporate capital structure or equity dividend claim.' },
      ],
      upcomingCatalysts: [
        { event: 'Weekly CME Options & Perp Expiry', expectedWindow: 'Friday 08:00 UTC', materiality: 'MEDIUM' },
        { event: 'FOMC Rate Guidance & USD Liquidity Print', expectedWindow: 'Macro Calendar', materiality: 'HIGH' },
      ],
      limitations: [
        'On-chain fundamental & funding baselines are curated unless live perpetual funding adapter is attached.',
        '24/7 venue fragmentation creates cross-exchange basis gaps during weekend illiquidity.',
      ],
    };
  }

  if (asset.category === 'Forex') {
    const isEur = asset.symbol === 'EUR/USD';
    return {
      symbol: asset.symbol,
      category: asset.category,
      instrumentKind: 'G10 Spot Foreign Exchange Pair',
      primaryDriver: isEur
        ? 'Fed vs ECB 2Y sovereign yield differential, Eurozone PMI divergence, and energy terms of trade'
        : 'US-Japan 10Y real yield spread, MoF FX intervention risk threshold, and BoJ normalization pace',
      applicableMetrics: [
        { label: 'Policy Rate Differential', value: isEur ? 'Fed-ECB Spread Sensitive' : 'Fed-BoJ Spread Sensitive', epistemicStatus: curatedEpistemic, source: 'Central Bank Rate Baseline', publishedAtIso: metricPubIso },
        { label: '2Y Sovereign Spread Trend', value: isEur ? 'Sovereign Curve Watch' : 'JGB vs UST Watch', epistemicStatus: curatedEpistemic, source: 'Curated Rates Baseline', publishedAtIso: metricPubIso },
        { label: 'OECD PPP Fair Value Context', value: isEur ? 'EUR Structural Valuation Zone' : 'JPY Deep PPP Discount Zone', epistemicStatus: liveFundamentalFeedAttached ? 'MODEL_OUTPUT' : 'CURATED_BASELINE', source: 'Macro PPP Structural Model', publishedAtIso: metricPubIso },
      ],
      notApplicableMetrics: [
        { metric: 'Corporate P/E & Revenue Growth', reason: 'Sovereign currency exchange rate, not corporate equity.' },
      ],
      upcomingCatalysts: [
        { event: isEur ? 'ECB & FOMC Rate Announcements' : 'BoJ Policy Meeting & MoF Intervention Watch', expectedWindow: 'Central Bank Calendar', materiality: 'HIGH' },
      ],
      limitations: [
        'Sovereign rate & PPP metrics represent curated structural context unless live yield-curve feed is enabled.',
        'Central bank verbal or direct FX intervention causes discontinuous jump risk.',
      ],
    };
  }

  if (asset.category === 'Commodities') {
    const isGold = asset.symbol === 'GOLD';
    return {
      symbol: asset.symbol,
      category: asset.category,
      instrumentKind: isGold ? 'Precious Metals Spot / COMEX Gold' : 'NYMEX WTI Light Sweet Crude Futures',
      primaryDriver: isGold
        ? 'US 10Y TIPS real yield inverse correlation, central-bank reserve accumulation, and fiscal deficit trajectory'
        : 'OPEC+ spare capacity discipline, Cushing/EIA weekly inventory draws, and maritime shipping risk',
      applicableMetrics: [
        { label: isGold ? 'US 10Y Real Yield (TIPS)' : 'Futures Curve Structure', value: isGold ? 'Real Yield Inverse Sensitivity' : 'Term Structure Carry Driver', epistemicStatus: curatedEpistemic, source: 'Commodity Structural Baseline', publishedAtIso: metricPubIso },
        { label: isGold ? 'Central Bank Reserve Demand' : 'EIA Inventory Cycle', value: isGold ? 'Structural Sovereign Bid' : 'Weekly Supply-Demand Balance', epistemicStatus: curatedEpistemic, source: isGold ? 'WGC Structural Baseline' : 'US EIA Baseline Registry', publishedAtIso: metricPubIso },
      ],
      notApplicableMetrics: [
        { metric: 'Perpetual Crypto Funding / GAAP EPS', reason: 'Physical commodity futures/spot contract.' },
      ],
      upcomingCatalysts: [
        { event: isGold ? 'US Real Yield Auction & CPI' : 'OPEC+ JMMC Output Review & EIA Report', expectedWindow: 'Weekly / Macro Calendar', materiality: 'HIGH' },
      ],
      limitations: [
        'Physical supply-demand metrics are curated baselines unless live EIA/Treasury feeds are attached.',
      ],
    };
  }

  // Prediction Market (PRED-FED-RATE)
  return {
    symbol: asset.symbol,
    category: asset.category,
    instrumentKind: 'CFTC-Regulated Binary Event Contract (Kalshi)',
    primaryDriver: 'FOMC dot-plot guidance, CME FedWatch SOFR futures implied probability, and upcoming CPI/PCE prints',
    applicableMetrics: [
      { label: 'Binary Contract Mid', value: `${asset.price.toFixed(1)}¢ ($1.00 Payout)`, epistemicStatus: 'OBSERVED_FACT', source: 'Live/Market Price Snapshot', publishedAtIso: nowIso },
      { label: 'SOFR Futures Implied Parity', value: 'Rate Expectation Benchmark', epistemicStatus: 'CURATED_BASELINE', source: 'SOFR Structural Baseline', publishedAtIso: metricPubIso },
      { label: 'Orderbook Depth Context', value: 'Binary Event Liquidity Constraint', epistemicStatus: 'CURATED_BASELINE', source: 'Prediction Liquidity Registry', publishedAtIso: metricPubIso },
    ],
    notApplicableMetrics: [
      { metric: 'Implied Volatility Surface (Black-Scholes)', reason: 'Bounded binary contract [0, 100¢] rather than log-normal underlying options.' },
      { metric: 'Corporate Fundamental Multiples', reason: 'Policy outcome binary contract.' },
    ],
    upcomingCatalysts: [
      { event: 'FOMC Rate Decision Resolution Timestamp', expectedWindow: 'Contract Settlement Window', materiality: 'HIGH' },
    ],
    limitations: [
      'Binary payoff exhibits discontinuous 0/100 settlement cliff risk at official announcement.',
      'SOFR implied probability requires live interest-rate feed for exact basis arbitrage.',
    ],
  };
}

export function evaluateMacroGeopoliticalFactors(
  asset: MarketAsset,
  _nowIso: string = CURATED_BASELINE_EPOCH_ISO,
  liveMacroAttached: boolean = false
): MacroGeopoliticalFactor[] {
  const pubIso = liveMacroAttached ? _nowIso : CURATED_BASELINE_EPOCH_ISO;
  const epistemic: EpistemicStatus = liveMacroAttached ? 'OBSERVED_FACT' : 'CURATED_BASELINE';
  const readingNote = liveMacroAttached
    ? 'Live macro feed verified'
    : 'Curated structural risk vector (live macro feed not attached — neutral score 0.0)';

  // Doctrine D3: Never manufacture hardcoded directional tailwinds/headwinds or alpha scores without live observed macro telemetry.
  return [
    {
      id: 'MAC-REAL-RATES',
      pillar: 'MACROECONOMIC',
      factor: 'US 10Y Real Yield & Policy Rate Sensitivity',
      observedReading: readingNote,
      epistemicStatus: epistemic,
      impactOnAsset: 'NEUTRAL',
      score: 0,
      rationale: `Structural discount-rate sensitivity tracked for ${asset.symbol}; directional weight remains strictly 0.0 until live Treasury/SOFR telemetry is connected.`,
      source: 'ATLAS Curated Macro Registry',
      publishedAtIso: pubIso,
    },
    {
      id: 'MAC-LIQUIDITY-M2',
      pillar: 'MACROECONOMIC',
      factor: 'Global Central Bank Net Liquidity Impulse',
      observedReading: readingNote,
      epistemicStatus: epistemic,
      impactOnAsset: 'NEUTRAL',
      score: 0,
      rationale: 'Central bank balance-sheet sensitivity factor held neutral to prevent fabricated directional bias.',
      source: 'ATLAS Curated Macro Registry',
      publishedAtIso: pubIso,
    },
    {
      id: 'GEO-TRADE-TECH',
      pillar: 'GEOPOLITICAL',
      factor: 'Regulatory, Export Control & Tariff Vector',
      observedReading: readingNote,
      epistemicStatus: epistemic,
      impactOnAsset: 'NEUTRAL',
      score: 0,
      rationale: 'Geopolitical licensing and tariff sensitivity monitored as event risk without synthetic alpha tilt.',
      source: 'ATLAS Curated Policy Registry',
      publishedAtIso: pubIso,
    },
    {
      id: 'GEO-ENERGY-CHOKE',
      pillar: 'GEOPOLITICAL',
      factor: 'Maritime Supply & Energy Chokepoint Vector',
      observedReading: readingNote,
      epistemicStatus: epistemic,
      impactOnAsset: 'NEUTRAL',
      score: 0,
      rationale: 'Energy & freight supply chain risk vector tracked with explicit neutral score pending live event stream.',
      source: 'ATLAS Curated Commodity Registry',
      publishedAtIso: pubIso,
    },
  ];
}

export function buildTradeIntelligenceDossier(input: BuildDossierInput): TradeIntelligenceDossier {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const { asset, timeframe, horizon, signal, microstructure, volSurface, correlations, featureDrift } = input;
  const maxPsi = featureDrift.reduce((m, f) => Math.max(m, f.psi), 0);

  const liveObs = input.liveFundamentalObservations;
  const fundamentals = getInstrumentFundamentalsProfile(
    asset,
    nowIso,
    Boolean(liveObs?.FUNDAMENTAL || liveObs?.FINANCIAL_VALUATION)
  );
  const macroGeopolitical = evaluateMacroGeopoliticalFactors(
    asset,
    nowIso,
    Boolean(liveObs?.MACROECONOMIC || liveObs?.GEOPOLITICAL)
  );

  // Behavioural & Sentiment analysis
  const extremeLong = signal.rsi14 >= 72 || signal.zScore >= 1.9;
  const extremeShort = signal.rsi14 <= 28 || signal.zScore <= -1.9;
  const crowdingState: BehaviouralSentimentRead['crowdingState'] = extremeLong
    ? 'EXTREME_LONG'
    : extremeShort
    ? 'EXTREME_SHORT'
    : Math.abs(signal.expectedEdgeBps) >= 3
    ? 'BALANCED'
    : 'LOW_CONVICTION';
  const fearGreedProxyScore = Math.max(
    5,
    Math.min(95, Math.round(50 + (signal.rsi14 - 50) * 0.9 + asset.change24h * 2.2))
  );
  const contrarianRiskFlag =
    (extremeLong && signal.directionalBias === 'LONG') ||
    (extremeShort && signal.directionalBias === 'SHORT') ||
    microstructure.vpinToxicity >= 0.58;

  const behaviouralSentiment: BehaviouralSentimentRead = {
    crowdingState,
    fearGreedProxyScore,
    orderFlowImbalancePct: microstructure.orderFlowImbalancePct,
    vpinToxicity: microstructure.vpinToxicity,
    contrarianRiskFlag,
    narrativeSummary:
      crowdingState === 'EXTREME_LONG'
        ? `Momentum crowding stretched (RSI ${signal.rsi14}, Z-score +${signal.zScore}σ); late buyers face mean-reversion squeeze.`
        : crowdingState === 'EXTREME_SHORT'
        ? `Oversold positioning (RSI ${signal.rsi14}, Z-score ${signal.zScore}σ); short-covering snapback risk elevated.`
        : `Positioning balanced (Sentiment proxy ${fearGreedProxyScore}/100, Aggressive buy share ${microstructure.aggressiveBuySharePct}%).`,
    epistemicDistinction:
      'OFI and VPIN are OBSERVED_FACT from L2 book; Fear/Greed crowding interpretation is a MODEL_OUTPUT hypothesis.',
  };

  // Cross-asset relationships
  const symIdx = correlations.symbols.indexOf(asset.symbol);
  const crossAssetDrivers: TradeIntelligenceDossier['crossAssetDrivers'] = [];
  if (symIdx >= 0 && Array.isArray(correlations.matrix[symIdx])) {
    correlations.symbols.forEach((otherSym, idx) => {
      if (idx === symIdx) return;
      const corr = correlations.matrix[symIdx][idx] ?? 0;
      crossAssetDrivers.push({
        correlatedSymbol: otherSym,
        correlation: corr,
        interpretation:
          corr >= 0.5
            ? `Strong positive co-movement (${corr.toFixed(2)}) — avoid unhedged double exposure.`
            : corr <= -0.35
            ? `Inverse hedge relationship (${corr.toFixed(2)}) — provides portfolio diversification offset.`
            : `Low linear linkage (${corr.toFixed(2)}) — largely idiosyncratic driver profile.`,
      });
    });
    crossAssetDrivers.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  }

  // Derivatives / Vol snapshot
  const vol30d = volSurface.find((v) => v.tenor === '30D') ?? volSurface[0];
  const derivativesApplicable = asset.category !== 'Prediction';
  const derivativesSnapshot: TradeIntelligenceDossier['derivativesSnapshot'] = {
    applicable: derivativesApplicable,
    tenorLabel: derivativesApplicable ? vol30d?.tenor ?? '30D' : 'Binary Contract (N/A)',
    impliedVolPct: derivativesApplicable && vol30d ? vol30d.impliedVolPct : null,
    realizedVolPct: derivativesApplicable && vol30d ? vol30d.realizedVolPct : null,
    vrpBps: derivativesApplicable && vol30d ? vol30d.vrpBps : null,
    fundingOrRollNote:
      asset.category === 'Crypto'
        ? 'Perpetual basis & 8h funding rate active across BINANCE_INST.'
        : asset.category === 'Commodities'
        ? 'Term roll carry evaluated via front-to-second futures spread.'
        : asset.category === 'Prediction'
        ? 'Black-Scholes vol surface NOT_APPLICABLE for capped [0, 100¢] binary payoff.'
        : 'Listed options 30D IV vs RV term structure monitored.',
  };

  // Feed & Operational Checks
  const feedConnected = input.feed ? input.feed.enabled && input.feed.status === 'CONNECTED' : true;
  const feedStale = input.feed ? input.feed.status === 'DEGRADED' || input.feed.latencyMs > 500 : false;
  const feedQualityBad = input.dataQualityScore < 98.0;
  const brokerHealthy = input.brokerAdapter
    ? input.brokerAdapter.enabled &&
      input.brokerAdapter.sessionStatus === 'CONNECTED' &&
      !input.brokerAdapter.uncertainSymbols.includes(asset.symbol)
    : true;
  const riskHealthy =
    !input.killSwitchActive &&
    !input.dailyLossBreached &&
    input.var99Usd <= input.var99LimitUsd &&
    input.grossLeverage <= input.maxGrossLeverage;

  // Build 12-Domain Evidence Quality Matrix (Principle 5: No Silent Omissions)
  const evidenceMatrix: DomainEvidenceItem[] = INTELLIGENCE_TAXONOMY.map((dom) => {
    const isApplicable = dom.applicableCategories.includes(asset.category);
    if (!isApplicable) {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: 'NOT_APPLICABLE',
        epistemicStatus: 'OBSERVED_FACT',
        summary: `Explicitly not applicable to ${asset.category} (${asset.symbol}).`,
        sourceIdentity: 'ATLAS Taxonomy Policy',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 0,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Category applicability filter',
        methodologyVersion: 'doctrine-v1.0',
      };
    }

    if (input.simulateMissingEvidence && (dom.domainId === 'FUNDAMENTAL' || dom.domainId === 'MACROECONOMIC')) {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: 'MISSING',
        epistemicStatus: 'UNKNOWN',
        summary: 'Simulated intelligence blackout: primary fundamental/macro registry unavailable.',
        sourceIdentity: 'Unverified External Registry',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: dom.freshnessSlaSec + 3600,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Missing feed guard',
        methodologyVersion: 'doctrine-v1.0',
      };
    }

    if (dom.domainId === 'OPERATIONAL_VENUE') {
      const qState: EvidenceQualityState =
        !feedConnected || !brokerHealthy
          ? 'UNAVAILABLE'
          : feedStale || feedQualityBad
          ? 'STALE'
          : 'VERIFIED';
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: qState,
        epistemicStatus: 'OBSERVED_FACT',
        summary: `Feed=${input.feed?.status ?? 'CONNECTED'} (${input.feed?.latencyMs ?? 8}ms) · Quality=${input.dataQualityScore.toFixed(2)}% · Broker=${input.brokerAdapter?.sessionStatus ?? 'CONNECTED'}`,
        sourceIdentity: `${input.feed?.feedId ?? 'MARKET_BUS'} + ${input.brokerAdapter?.adapterId ?? 'OMS'}`,
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: Math.round((input.feed?.latencyMs ?? 10) / 1000),
        slaSec: dom.freshnessSlaSec,
        transformation: 'S1-S4 Tick Normalization & Broker Session Heartbeat',
        methodologyVersion: 'infra-v2.4',
      };
    }

    if (dom.domainId === 'RISK_EXPOSURE') {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: riskHealthy ? 'VERIFIED' : 'CONFLICTING',
        epistemicStatus: 'OBSERVED_FACT',
        summary: `KillSwitch=${input.killSwitchActive ? 'TRIPPED' : 'ARMED'} · VaR $${Math.round(input.var99Usd).toLocaleString()}/$${Math.round(input.var99LimitUsd).toLocaleString()} · Lev ${input.grossLeverage.toFixed(2)}x`,
        sourceIdentity: 'Independent Risk Guardian (P3)',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 1,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Mark-to-market parametric 99% VaR & leverage bounds',
        methodologyVersion: 'paper-risk-v1',
      };
    }

    if (dom.domainId === 'QUANTITATIVE_STAT') {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: !feedConnected ? 'STALE' : maxPsi > 0.25 ? 'CONFLICTING' : 'VERIFIED',
        epistemicStatus: 'MODEL_OUTPUT',
        summary: `Z=${signal.zScore}σ · OU Half-Life=${signal.ouHalfLifeBars}b · Hurst=${signal.hurstExponent} · Edge=${signal.expectedEdgeBps >= 0 ? '+' : ''}${signal.expectedEdgeBps}bps · MaxPSI=${maxPsi.toFixed(2)}`,
        sourceIdentity: 'Stage 3 Quant Signal Engine',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 1,
        slaSec: dom.freshnessSlaSec,
        transformation: `Rolling window (${timeframe}) EMA/OU/Hurst estimator`,
        methodologyVersion: 'quant-v3.2',
      };
    }

    if (dom.domainId === 'MARKET_STRUCTURAL') {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: !feedConnected ? 'UNAVAILABLE' : microstructure.vpinToxicity > 0.65 ? 'CONFLICTING' : 'VERIFIED',
        epistemicStatus: 'OBSERVED_FACT',
        summary: `L2 OFI ${microstructure.orderFlowImbalancePct >= 0 ? '+' : ''}${microstructure.orderFlowImbalancePct}% · VPIN ${microstructure.vpinToxicity} (${microstructure.toxicityRegime}) · Spread ${asset.spreadBps} bps`,
        sourceIdentity: 'L2 Orderbook Depth Snapshot',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 1,
        slaSec: dom.freshnessSlaSec,
        transformation: '8-level orderbook imbalance & bulk volume toxicity VPIN',
        methodologyVersion: 'micro-v2.9',
      };
    }

    if (dom.domainId === 'TECHNICAL_STRUCTURE') {
      const rangeSpan = Math.max(1e-6, asset.high24h - asset.low24h);
      const rangePct = Math.round(((asset.price - asset.low24h) / rangeSpan) * 100);
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: !feedConnected ? 'STALE' : 'VERIFIED',
        epistemicStatus: 'OBSERVED_FACT',
        summary: `24h Range Pos ${rangePct}% · Regime ${signal.regime} (${signal.regimeConfidencePct}%) · RSI(14) ${signal.rsi14}`,
        sourceIdentity: 'Canonical OHLCV Candle Cache',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 1,
        slaSec: dom.freshnessSlaSec,
        transformation: `${timeframe} candle structure & RSI(14)`,
        methodologyVersion: 'tech-v1.4',
      };
    }

    if (dom.domainId === 'BEHAVIOURAL_SENTIMENT') {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: contrarianRiskFlag ? 'CONFLICTING' : 'VERIFIED',
        epistemicStatus: 'INTERPRETATION',
        summary: `${behaviouralSentiment.crowdingState} · Proxy ${fearGreedProxyScore}/100 · Aggressive Buy ${microstructure.aggressiveBuySharePct}%`,
        sourceIdentity: 'Behavioural & Flow Proxy Engine',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 2,
        slaSec: dom.freshnessSlaSec,
        transformation: 'RSI crowding + aggressive trade flow composite',
        methodologyVersion: 'behav-v1.0',
      };
    }

    if (dom.domainId === 'CROSS_ASSET') {
      const top = crossAssetDrivers[0];
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: correlations.sampleSize >= 10 ? 'VERIFIED' : 'STALE',
        epistemicStatus: 'MODEL_OUTPUT',
        summary: top
          ? `Lead link: ${top.correlatedSymbol} (ρ=${top.correlation.toFixed(2)}, n=${correlations.sampleSize})`
          : 'Cross-asset sample warming up',
        sourceIdentity: 'Multi-Asset Correlation Matrix',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 2,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Rolling return Pearson correlation',
        methodologyVersion: 'corr-v1.2',
      };
    }

    if (dom.domainId === 'DERIVATIVES_VOL') {
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: 'VERIFIED',
        epistemicStatus: 'MODEL_OUTPUT',
        summary: `30D IV ${derivativesSnapshot.impliedVolPct}% vs RV ${derivativesSnapshot.realizedVolPct}% (VRP ${derivativesSnapshot.vrpBps} bps)`,
        sourceIdentity: 'Options & Volatility Surface Feed',
        publicationTimeIso: nowIso,
        retrievalTimeIso: nowIso,
        ageSec: 5,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Tenor variance-premium surface interpolation',
        methodologyVersion: 'vol-v1.7',
      };
    }

    if (dom.domainId === 'FUNDAMENTAL' || dom.domainId === 'FINANCIAL_VALUATION') {
      const liveEntry = liveObs?.[dom.domainId];
      if (liveEntry) {
        const computedAgeSec = Math.max(
          0,
          Math.round((Date.parse(nowIso) - Date.parse(liveEntry.publicationTimeIso)) / 1000)
        );
        return {
          domainId: dom.domainId,
          label: dom.label,
          qualityState: computedAgeSec > dom.freshnessSlaSec ? 'STALE' : 'VERIFIED',
          epistemicStatus: liveEntry.epistemicStatus ?? 'OBSERVED_FACT',
          summary: liveEntry.summary,
          sourceIdentity: liveEntry.sourceIdentity,
          publicationTimeIso: liveEntry.publicationTimeIso,
          retrievalTimeIso: nowIso,
          ageSec: Number.isFinite(computedAgeSec) ? computedAgeSec : null,
          slaSec: dom.freshnessSlaSec,
          transformation: 'Live fundamental feed ingestion',
          methodologyVersion: 'fund-v1.1',
          isSyntheticOrCurated: false,
        };
      }
      const firstMetric = fundamentals.applicableMetrics[0];
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: 'CURATED_BASELINE',
        epistemicStatus: 'CURATED_BASELINE',
        summary: `Curated baseline (live feed detached) · ${firstMetric?.label}: ${firstMetric?.value}`,
        sourceIdentity: firstMetric?.source ?? 'Instrument Fundamentals Registry (Curated)',
        publicationTimeIso: null,
        retrievalTimeIso: nowIso,
        ageSec: null,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Curated structural baseline (no spoofed live timestamp)',
        methodologyVersion: 'fund-v1.1',
        isSyntheticOrCurated: true,
      };
    }

    if (dom.domainId === 'MACROECONOMIC' || dom.domainId === 'GEOPOLITICAL') {
      const liveEntry = liveObs?.[dom.domainId];
      if (liveEntry) {
        const computedAgeSec = Math.max(
          0,
          Math.round((Date.parse(nowIso) - Date.parse(liveEntry.publicationTimeIso)) / 1000)
        );
        return {
          domainId: dom.domainId,
          label: dom.label,
          qualityState: computedAgeSec > dom.freshnessSlaSec ? 'STALE' : 'VERIFIED',
          epistemicStatus: liveEntry.epistemicStatus ?? 'OBSERVED_FACT',
          summary: liveEntry.summary,
          sourceIdentity: liveEntry.sourceIdentity,
          publicationTimeIso: liveEntry.publicationTimeIso,
          retrievalTimeIso: nowIso,
          ageSec: Number.isFinite(computedAgeSec) ? computedAgeSec : null,
          slaSec: dom.freshnessSlaSec,
          transformation: 'Live macro/geopolitical telemetry',
          methodologyVersion: 'macro-v1.1',
          isSyntheticOrCurated: false,
        };
      }
      const relevant = macroGeopolitical.filter((m) => m.pillar === dom.domainId);
      return {
        domainId: dom.domainId,
        label: dom.label,
        qualityState: 'CURATED_BASELINE',
        epistemicStatus: 'CURATED_BASELINE',
        summary: `Curated neutral baseline (${relevant.length} structural vectors monitored; live feed detached)`,
        sourceIdentity: 'ATLAS Curated Macro/Geo Registry',
        publicationTimeIso: null,
        retrievalTimeIso: nowIso,
        ageSec: null,
        slaSec: dom.freshnessSlaSec,
        transformation: 'Neutral structural monitoring (no synthetic alpha tilt)',
        methodologyVersion: 'macro-v1.1',
        isSyntheticOrCurated: true,
      };
    }

    return {
      domainId: dom.domainId,
      label: dom.label,
      qualityState: 'VERIFIED',
      epistemicStatus: 'OBSERVED_FACT',
      summary: 'Nominal baseline verified.',
      sourceIdentity: 'ATLAS Core',
      publicationTimeIso: nowIso,
      retrievalTimeIso: nowIso,
      ageSec: 1,
      slaSec: dom.freshnessSlaSec,
      transformation: 'Direct check',
      methodologyVersion: 'doctrine-v1.0',
    };
  });

  const applicableItems = evidenceMatrix.filter((e) => e.qualityState !== 'NOT_APPLICABLE');
  const liveTelemetryItems = applicableItems.filter((e) => !e.isSyntheticOrCurated);
  const verifiedItems = liveTelemetryItems.filter((e) => e.qualityState === 'VERIFIED');
  const staleOrMissingItems = applicableItems.filter(
    (e) => e.qualityState === 'STALE' || e.qualityState === 'MISSING' || e.qualityState === 'UNAVAILABLE'
  );

  // Coverage evaluates verified live telemetry domains; curated baselines are disclosed separately and never masquerade as live verified feeds.
  const coveragePct =
    liveTelemetryItems.length > 0
      ? Math.round((verifiedItems.length / liveTelemetryItems.length) * 100)
      : 0;
  const freshnessScorePct =
    liveTelemetryItems.length > 0
      ? Math.round(
          (liveTelemetryItems.filter(
            (e) => e.qualityState !== 'STALE' && e.qualityState !== 'MISSING' && e.qualityState !== 'UNAVAILABLE'
          ).length /
            liveTelemetryItems.length) *
            100
        )
      : 0;

  // Principle 6: Contradiction & Information Gap Detector
  const contradictions: ContradictionFinding[] = [];
  const thesisBias =
    input.proposedSide === 'BUY'
      ? 'LONG'
      : input.proposedSide === 'SELL'
      ? 'SHORT'
      : signal.directionalBias;

  if (microstructure.vpinToxicity >= 0.55) {
    contradictions.push({
      id: 'CTR-VPIN-TOXICITY',
      severity: microstructure.vpinToxicity >= 0.65 ? 'CRITICAL' : 'MODERATE',
      thesisClaim: `Proposed ${thesisBias} execution expecting clean passive liquidity capture`,
      counterEvidence: `Elevated VPIN toxicity (${microstructure.vpinToxicity}) indicates informed adverse-selection flow in ${asset.symbol}.`,
      sourceDomain: 'MARKET_STRUCTURAL',
      implication: 'Passive limit orders face elevated adverse fill probability; widen spreads or abstain.',
    });
  }

  if (thesisBias === 'LONG' && signal.rsi14 >= 70) {
    contradictions.push({
      id: 'CTR-RSI-OVERBOUGHT',
      severity: 'MODERATE',
      thesisClaim: 'Bullish continuation thesis',
      counterEvidence: `RSI(14) at ${signal.rsi14} and Z-score ${signal.zScore}σ signals stretched long crowding.`,
      sourceDomain: 'BEHAVIOURAL_SENTIMENT',
      implication: 'Poor immediate reward-to-risk ratio for fresh long entry without pullback.',
    });
  } else if (thesisBias === 'SHORT' && signal.rsi14 <= 30) {
    contradictions.push({
      id: 'CTR-RSI-OVERSOLD',
      severity: 'MODERATE',
      thesisClaim: 'Bearish continuation thesis',
      counterEvidence: `RSI(14) at ${signal.rsi14} and Z-score ${signal.zScore}σ signals extreme oversold crowding.`,
      sourceDomain: 'BEHAVIOURAL_SENTIMENT',
      implication: 'Elevated short-squeeze risk counters aggressive short thesis.',
    });
  }

  if (thesisBias === 'LONG' && signal.expectedEdgeBps < 0) {
    contradictions.push({
      id: 'CTR-QUANT-COUNTER-LONG',
      severity: 'CRITICAL',
      thesisClaim: 'Manual/Proposed BUY order',
      counterEvidence: `Quant composite edge is negative (${signal.expectedEdgeBps} bps, bias=${signal.directionalBias}).`,
      sourceDomain: 'QUANTITATIVE_STAT',
      implication: 'Statistical engine actively disagrees with long direction.',
    });
  } else if (thesisBias === 'SHORT' && signal.expectedEdgeBps > 0) {
    contradictions.push({
      id: 'CTR-QUANT-COUNTER-SHORT',
      severity: 'CRITICAL',
      thesisClaim: 'Manual/Proposed SELL order',
      counterEvidence: `Quant composite edge is positive (+${signal.expectedEdgeBps} bps, bias=${signal.directionalBias}).`,
      sourceDomain: 'QUANTITATIVE_STAT',
      implication: 'Statistical engine actively disagrees with short direction.',
    });
  }

  const macroNetScore =
    macroGeopolitical.reduce((sum, f) => sum + f.score, 0) / Math.max(1, macroGeopolitical.length);
  if ((thesisBias === 'LONG' && macroNetScore < -0.1) || (thesisBias === 'SHORT' && macroNetScore > 0.25)) {
    contradictions.push({
      id: 'CTR-MACRO-COUNTER',
      severity: 'MODERATE',
      thesisClaim: `${thesisBias} positioning on ${asset.symbol}`,
      counterEvidence: `Macro/Geopolitical composite tilts ${macroNetScore >= 0 ? 'positive' : 'negative'} (${macroNetScore.toFixed(2)}), opposing thesis.`,
      sourceDomain: 'MACROECONOMIC',
      implication: 'Reduce horizon sizing or require tighter technical invalidation.',
    });
  }

  if (maxPsi > 0.25) {
    contradictions.push({
      id: 'CTR-FEATURE-DRIFT',
      severity: 'CRITICAL',
      thesisClaim: 'Model-derived expected alpha reliance',
      counterEvidence: `Feature store PSI drift reached ${maxPsi.toFixed(3)} (> 0.25 stability threshold).`,
      sourceDomain: 'QUANTITATIVE_STAT',
      implication: 'Statistical distribution shift invalidates historical calibration; abstention required for AUTO mode.',
    });
  }

  const informationGaps: InformationGap[] = [];
  for (const item of evidenceMatrix) {
    if (
      item.qualityState === 'MISSING' ||
      item.qualityState === 'STALE' ||
      item.qualityState === 'UNAVAILABLE'
    ) {
      const domainMeta = INTELLIGENCE_TAXONOMY.find((d) => d.domainId === item.domainId);
      informationGaps.push({
        gapId: `GAP-${item.domainId}`,
        domainId: item.domainId,
        severity: domainMeta?.requiredForAction ? 'BLOCKING' : 'ADVISORY',
        requiredIntelligence: domainMeta?.description ?? item.label,
        verifiedState: item.qualityState,
        limitationReason: item.summary,
      });
    }
  }

  // Principle 10: Explicit Abstention Evaluation & Principle 9: Independent Risk Authority
  const abstentionReasons: string[] = [];
  const expectedNetEdgeBps = Number(
    (Math.abs(signal.expectedEdgeBps) - asset.spreadBps - 2.0).toFixed(2)
  );

  if (!feedConnected) {
    abstentionReasons.push(`Market data feed for ${asset.symbol} is DISCONNECTED — no price truth.`);
  } else if (feedStale || feedQualityBad) {
    abstentionReasons.push(`Data quality degraded (Quality ${input.dataQualityScore.toFixed(2)}%, Feed ${input.feed?.status}).`);
  }

  const blockingGaps = informationGaps.filter((g) => g.severity === 'BLOCKING');
  if (blockingGaps.length > 0) {
    abstentionReasons.push(
      `Blocking information gaps in required domains: ${blockingGaps.map((g) => `${g.domainId} (${g.verifiedState})`).join(', ')}.`
    );
  }

  if (coveragePct < 75) {
    abstentionReasons.push(`Verified intelligence coverage ${coveragePct}% is below 75% Doctrine minimum.`);
  }

  if (maxPsi > 0.25) {
    abstentionReasons.push(`Feature store PSI drift (${maxPsi.toFixed(3)}) breaches 0.25 stability threshold.`);
  }

  if (!riskHealthy) {
    abstentionReasons.push(
      input.killSwitchActive
        ? 'Independent Risk Guardian Kill Switch is TRIPPED.'
        : input.dailyLossBreached
        ? 'Daily Loss Limit breached.'
        : 'Portfolio VaR or Gross Leverage ceiling exceeded.'
    );
  }

  if (!brokerHealthy) {
    abstentionReasons.push(
      `Target broker adapter (${input.brokerAdapter?.adapterId}) is ${input.brokerAdapter?.sessionStatus}.`
    );
  }

  if (expectedNetEdgeBps < 0.5 && input.proposedSide !== 'BUY' && input.proposedSide !== 'SELL') {
    abstentionReasons.push(
      `Expected net edge (${expectedNetEdgeBps} bps after spread/fees) fails minimum economic value threshold.`
    );
  }

  if (contradictions.some((c) => c.severity === 'CRITICAL')) {
    abstentionReasons.push(
      `Critical contradiction detected: ${contradictions.find((c) => c.severity === 'CRITICAL')?.counterEvidence}`
    );
  }

  if (input.fundamentalSection?.completenessStatus === 'CONFLICTING_EVIDENCE') {
    abstentionReasons.push(
      'Fundamental evidence indicates conflicting independent interpretations (CONFLICTING_EVIDENCE).'
    );
  }

  const recommendation: DoctrineRecommendation =
    abstentionReasons.length > 0
      ? 'ABSTAIN_NO_ACTION'
      : contradictions.length > 0 || coveragePct < 90
      ? 'CAUTION_REDUCED'
      : 'ACTIONABLE';

  const inputsString = `${asset.symbol}|${asset.price}|${timeframe}|${horizon}|${signal.zScore}|${signal.rsi14}|${microstructure.vpinToxicity}|${maxPsi}|${coveragePct}|${input.killSwitchActive}`;
  const paramsString = `edge=${signal.expectedEdgeBps}|spread=${asset.spreadBps}|varLim=${input.var99LimitUsd}`;
  const inputsDigest = stableDigest(inputsString);
  const parametersDigest = stableDigest(paramsString);
  const reproducibilityHash = stableDigest(`${inputsDigest}:${parametersDigest}:doctrine-v1.0`);
  const dossierId = `DOS-${asset.symbol.replace(/[^A-Z0-9]/g, '')}-${reproducibilityHash.slice(2, 8).toUpperCase()}`;

  const provenance: ProvenanceRecord = {
    recordId: `PRV-${reproducibilityHash.slice(2, 10).toUpperCase()}`,
    dossierId,
    symbol: asset.symbol,
    horizon,
    sourceCount: verifiedItems.length,
    inputsDigest,
    parametersDigest,
    methodologyVersion: 'ATLAS-Doctrine-v1.0 / Quant-v3.2',
    reproducibilityHash,
    generatedAtIso: nowIso,
    recommendation,
    coveragePct,
  };

  // Multi-Level Explanation Engine (Principle 7 — Levels 1, 2 & 3 Complete Spec)
  const rangeSpan = Math.max(1e-6, asset.high24h - asset.low24h);
  const rangePosPct = Math.round(((asset.price - asset.low24h) / rangeSpan) * 100);
  const dailySigmaPct = Number((signal.realizedVolPct / Math.sqrt(252)).toFixed(2));
  const dailyVar99Pct = Number((dailySigmaPct * 2.326).toFixed(2));
  const sampleNotionalUsd = 100_000;
  const estStopLossUsd = Math.round(sampleNotionalUsd * (Math.max(0.75, dailySigmaPct) / 100));
  const estTailLoss99Usd = Math.round(sampleNotionalUsd * (Math.max(1.5, dailyVar99Pct) / 100));
  const thetaMeanRev = signal.ouHalfLifeBars > 0 ? Number((Math.LN2 / signal.ouHalfLifeBars).toFixed(4)) : 0;
  const kellyFraction =
    signal.realizedVolPct > 0
      ? Number(
          Math.min(
            0.5,
            Math.max(0, (Math.abs(signal.expectedEdgeBps) / 10000) / Math.pow(signal.realizedVolPct / 100, 2) * 12)
          ).toFixed(2)
        )
      : 0;
  const adjustedKelly =
    recommendation === 'ABSTAIN_NO_ACTION'
      ? 0
      : recommendation === 'CAUTION_REDUCED'
      ? Number((kellyFraction * 0.5).toFixed(2))
      : kellyFraction;

  const observedFactCount = evidenceMatrix.filter((e) => e.epistemicStatus === 'OBSERVED_FACT').length;
  const modelOutputCount = evidenceMatrix.filter((e) => e.epistemicStatus === 'MODEL_OUTPUT').length;
  const estimateCount = evidenceMatrix.filter(
    (e) => e.epistemicStatus === 'ESTIMATE' || e.epistemicStatus === 'INTERPRETATION'
  ).length;
  const posteriorSigmaBps = Number(Math.max(2.1, dailySigmaPct * 1.45).toFixed(1));
  const topCorr = crossAssetDrivers[0];
  const mtfSummary =
    input.multiTimeframeSignals && input.multiTimeframeSignals.length > 0
      ? input.multiTimeframeSignals
          .map((m) => `${m.timeframe}: ${m.directionalBias} (${m.regime}, Z=${m.zScore}σ, RSI=${m.rsi14})`)
          .join(' | ')
      : `${timeframe}: ${signal.directionalBias} (${signal.regime}, Z=${signal.zScore}σ, RSI=${signal.rsi14}) — single-window telemetry`;
  const varPct = input.var99LimitUsd > 0 ? Math.round((input.var99Usd / input.var99LimitUsd) * 100) : 0;
  const levPct = input.maxGrossLeverage > 0 ? Math.round((input.grossLeverage / input.maxGrossLeverage) * 100) : 0;
  const weightsObj = input.ensembleWeights ?? {
    statArb: 35,
    microstructureMm: 30,
    macroTrend: 20,
    volSurfaceArb: 15,
  };
  const almgrenImpactBps = Number((asset.spreadBps * 0.5 + (microstructure.vpinToxicity * 2.2) + 0.6).toFixed(2));
  const maxKs = featureDrift.reduce((m, f) => Math.max(m, f.ksStat), 0);

  const explanations: MultiLevelExplanations = {
    foundational: {
      headline:
        recommendation === 'ABSTAIN_NO_ACTION'
          ? `Wait / No Action on ${asset.name} (${asset.symbol})`
          : `${signal.directionalBias === 'LONG' ? 'Constructive' : signal.directionalBias === 'SHORT' ? 'Defensive' : 'Balanced'} View on ${asset.name}`,
      plainEnglishThesis:
        `${asset.name} is trading near $${asset.price.toLocaleString()} (${asset.change24h >= 0 ? '+' : ''}${asset.change24h}% over 24h) in a ${signal.regime.toLowerCase().replace('_', ' ')} environment. Its main real-world driver is ${fundamentals.primaryDriver.toLowerCase()}.`,
      keyNumbersExplained: [
        `Intelligence Coverage (${coveragePct}%): ATLAS verified ${verifiedItems.length} of ${applicableItems.length} required evidence domains before evaluating any trade.`,
        `Momentum Gauge (RSI ${signal.rsi14}): Below 30 typically signals oversold selling exhaustion; above 70 warns buyers may be crowded.`,
        `Net Expected Edge (${expectedNetEdgeBps >= 0 ? '+' : ''}${expectedNetEdgeBps} bps): Estimated return advantage after paying trading spread (${asset.spreadBps} bps) and fees.`,
      ],
      whyAbstainOrAct:
        recommendation === 'ABSTAIN_NO_ACTION'
          ? `Doctrine recommends NO ACTION because: ${abstentionReasons[0]}`
          : recommendation === 'CAUTION_REDUCED'
          ? `Evidence supports cautious, reduced sizing because ${contradictions[0]?.counterEvidence || 'minor signal conflicts remain.'}`
          : `All required market, macro, microstructure, and risk gates pass with positive expected net edge.`,
      sections: {
        whatAssetIs: `${asset.name} (${asset.symbol}) is a ${fundamentals.instrumentKind} in the ${asset.category} market, currently priced at $${asset.price.toLocaleString()} with $${asset.volume24h} in 24h turnover and a typical bid/ask trading cost of ${asset.spreadBps} bps.`,
        whatMovesPrice: `Over ${horizon.toLowerCase()} horizons, ${asset.symbol} is driven primarily by ${fundamentals.primaryDriver}. Broader macro forces include ${macroGeopolitical[0]?.factor} (${macroGeopolitical[0]?.impactOnAsset}) and ${macroGeopolitical[2]?.factor ?? 'regulatory developments'}.`,
        currentConditionMeaning: `Price sits at ${rangePosPct}% of its 24h range ($${asset.low24h.toLocaleString()}–$${asset.high24h.toLocaleString()}) in a ${signal.regime.replace('_', ' ')} market condition, meaning ${
          signal.regime === 'MEAN_REVERTING'
            ? 'price stretches tend to snap back toward recent average value rather than breaking away cleanly.'
            : signal.regime === 'TRENDING_UP' || signal.regime === 'TRENDING_DOWN'
            ? 'directional momentum is sustaining follow-through along the prevailing trend.'
            : 'elevated volatility makes wide swings and false breakouts much more likely.'
        }`,
        importantIndicatorsShow: `RSI(14) is ${signal.rsi14} (${signal.rsi14 >= 70 ? 'crowded/overbought' : signal.rsi14 <= 30 ? 'oversold' : 'neutral territory'}), Rolling Z-Score is ${signal.zScore >= 0 ? '+' : ''}${signal.zScore}σ vs recent equilibrium, and order-book flow shows ${microstructure.orderFlowImbalancePct >= 0 ? '+' : ''}${microstructure.orderFlowImbalancePct}% buyer vs seller imbalance.`,
        whatCouldSucceedOrFail: {
          succeedCase: `${fundamentals.upcomingCatalysts[0] ? `Clean catalyst alignment around ${fundamentals.upcomingCatalysts[0].event} (${fundamentals.upcomingCatalysts[0].expectedWindow}) plus ` : ''}statistical edge (${signal.expectedEdgeBps >= 0 ? '+' : ''}${signal.expectedEdgeBps} bps gross) clearing spread/fees in a ${signal.directionalBias} posture.`,
          failCase:
            contradictions.length > 0
              ? `Primary counter-risk: ${contradictions[0].counterEvidence} (${contradictions[0].implication})`
              : `Sudden volatility expansion (1-day move > ${dailySigmaPct}%), feature drift (PSI > 0.25), or unexpected macro/catalyst reversal.`,
        },
        potentialLoss: `On a $100,000 position, a normal 1-day adverse swing (${dailySigmaPct}% daily std-dev) puts ~$${estStopLossUsd.toLocaleString()} at risk, while a 99% tail event (${dailyVar99Pct}% VaR move) risks ~$${estTailLoss99Usd.toLocaleString()} (and overnight/catalyst gaps can exceed stops). Independent Risk Guardian enforces hard portfolio caps ($${Math.round(input.var99LimitUsd).toLocaleString()} VaR / Kill Switch).`,
      },
    },
    professional: {
      executiveMemo: `[${recommendation}] ${asset.symbol} (${horizon}) · ${fundamentals.instrumentKind}. Market regime ${signal.regime} (${signal.regimeConfidencePct}% conf); net edge ${expectedNetEdgeBps} bps after ${asset.spreadBps} bps spread. Macro net tilt ${macroNetScore >= 0 ? '+' : ''}${macroNetScore.toFixed(2)}.`,
      bullAndBearDrivers: [
        `Primary Fundamental Driver: ${fundamentals.primaryDriver}`,
        `Microstructure & Flow: L2 OFI ${microstructure.orderFlowImbalancePct >= 0 ? '+' : ''}${microstructure.orderFlowImbalancePct}% · VPIN ${microstructure.vpinToxicity} (${microstructure.toxicityRegime})`,
        contradictions.length > 0
          ? `Active Counter-Thesis: ${contradictions[0].counterEvidence}`
          : 'Counter-Thesis Check: No material counter-evidence breaching risk bounds.',
      ],
      invalidationConditions: [
        `Statistical drift invalidation if feature PSI > 0.25 (current ${maxPsi.toFixed(2)}).`,
        `Microstructure invalidation if VPIN toxicity spikes above 0.65 (current ${microstructure.vpinToxicity}).`,
        `Price structure reference band: 24h Low $${asset.low24h.toLocaleString()} / High $${asset.high24h.toLocaleString()}.`,
      ],
      executionPosture:
        recommendation === 'ABSTAIN_NO_ACTION'
          ? 'HALT / ABSTAIN — Do not route automated or unhedged discretionary capital.'
          : recommendation === 'CAUTION_REDUCED'
          ? 'PASSIVE LIMIT ONLY — Scale size to <= 50% Kelly fraction.'
          : `CLEAR FOR GUARDED EXECUTION — Subject to Risk Guardian ($${Math.round(input.var99Usd).toLocaleString()}/$${Math.round(input.var99LimitUsd).toLocaleString()} VaR).`,
      sections: {
        multiTimeframeStructure: `Cross-horizon tape check: ${mtfSummary}. Structural posture favors ${signal.regime === 'MEAN_REVERTING' ? 'fading +/-1.5σ extremes into L2 walls' : 'aligned directional continuation above key EMAs'} when horizons agree.`,
        fundamentalCatalysts: `Scheduled catalysts: ${fundamentals.upcomingCatalysts.map((c) => `${c.event} (${c.expectedWindow}, ${c.materiality})`).join('; ') || 'None immediate'}. Macro/Geopolitical net vector scores ${macroNetScore >= 0 ? '+' : ''}${macroNetScore.toFixed(2)} (${macroGeopolitical.filter((m) => m.impactOnAsset !== 'NEUTRAL').map((m) => `${m.factor}: ${m.impactOnAsset}`).join(', ') || 'balanced regime'}).`,
        technicalConfluence: `Spot sits at ${rangePosPct}% of 24h range ($${asset.low24h.toLocaleString()}–$${asset.high24h.toLocaleString()}) with RSI(14)=${signal.rsi14} and Z=${signal.zScore}σ. Key L2 structural pivots: Bid absorption wall ${microstructure.bidWallSize} @ $${microstructure.bidWallPrice.toLocaleString()} vs Ask supply wall ${microstructure.askWallSize} @ $${microstructure.askWallPrice.toLocaleString()}.`,
        volatilityAndLiquidity: `Annualized RV is ${signal.realizedVolPct}% (1D 1σ ≈ ±${dailySigmaPct}%). ${derivativesSnapshot.applicable ? `30D IV stands at ${derivativesSnapshot.impliedVolPct}% (VRP ${derivativesSnapshot.vrpBps} bps).` : 'Options vol surface is NOT_APPLICABLE (bounded binary contract).'} Book spread is ${microstructure.spreadBps} bps with ${microstructure.bidDepthTotal} bid / ${microstructure.askDepthTotal} ask depth and VPIN ${microstructure.vpinToxicity} (${microstructure.toxicityRegime}).`,
        riskRewardAndSizing: `Net expected edge ${expectedNetEdgeBps >= 0 ? '+' : ''}${expectedNetEdgeBps} bps vs ~${dailySigmaPct}% daily volatility risk. Recommended fractional Kelly budget: ${(adjustedKelly * 100).toFixed(0)}% of base risk unit (${recommendation === 'ABSTAIN_NO_ACTION' ? '0% — HALTED' : recommendation === 'CAUTION_REDUCED' ? 'capped at 50% passive limit' : 'active subject to 2:1+ target R:R vs structural stop'}).`,
        correlationAndPortfolioImpact: `${typeof input.portfolioPositionWeightPct === 'number' ? `Existing portfolio weight in ${asset.symbol}: ${input.portfolioPositionWeightPct.toFixed(1)}%. ` : ''}${topCorr ? `Strongest cross-asset linkage is ${topCorr.correlatedSymbol} (ρ=${topCorr.correlation.toFixed(2)}, ${topCorr.interpretation}).` : 'Cross-asset correlation matrix warming up.'} Portfolio VaR is ${varPct}% utilized ($${Math.round(input.var99Usd).toLocaleString()} / $${Math.round(input.var99LimitUsd).toLocaleString()}).`,
        regimeStrategyPerformance: `Current Hurst H=${signal.hurstExponent} & OU half-life=${signal.ouHalfLifeBars}b favor ${signal.regime === 'MEAN_REVERTING' ? 'Mean-Reversion Stat-Arb & Passive L2 MM (high win-rate; vulnerable only during breakout shocks)' : signal.regime === 'TRENDING_UP' || signal.regime === 'TRENDING_DOWN' ? 'Momentum Trend-Following & Vol Breakout (stat-arb fades suffer adverse inventory drift)' : 'Wide-Spread Vol Capture / Reduced Gross Leverage (linear trend & tight MM suffer elevated whipsaw)'}.`,
      },
    },
    quantitative: {
      statisticalProfile: `Z=${signal.zScore}σ | RSI14=${signal.rsi14} | OU τ₁/₂=${signal.ouHalfLifeBars} bars | Hurst H=${signal.hurstExponent} | RV=${signal.realizedVolPct}% | 30D VRP=${derivativesSnapshot.vrpBps ?? 'N/A'} bps`,
      equationsAndParameters: [
        `Gross Model Alpha = ${signal.expectedEdgeBps} bps; Net Edge = |α| - spread(${asset.spreadBps} bps) - estFee(2.0 bps) = ${expectedNetEdgeBps} bps.`,
        `Order Flow Imbalance OFI = (ΣBid - ΣAsk)/(ΣBid + ΣAsk) = ${microstructure.orderFlowImbalancePct}%; VPIN = ${microstructure.vpinToxicity}.`,
        `Max Feature Store PSI = ${maxPsi.toFixed(3)} (Stability Gate <= 0.250).`,
      ],
      reproducibilityNote: `Inputs ${inputsDigest} + Params ${parametersDigest} -> Dossier Hash ${reproducibilityHash} (${provenance.methodologyVersion}).`,
      sections: {
        stochasticStatisticalInference: `Continuous-time Ornstein-Uhlenbeck dXₜ = θ(μ - Xₜ)dt + σdWₜ yields decay rate θ = ${thetaMeanRev}/bar (τ₁/₂ = ${signal.ouHalfLifeBars} bars). Variance-ratio Hurst proxy H = ${signal.hurstExponent} (${signal.hurstExponent < 0.45 ? 'anti-persistent mean reversion' : signal.hurstExponent > 0.55 ? 'persistent trending memory' : 'near-Brownian random walk'}); normalized state deviation Z = ${signal.zScore}σ.`,
        optionsSurfaceAndVrp: derivativesSnapshot.applicable
          ? `Term structure (${volSurface.map((v) => `${v.tenor}: IV ${v.impliedVolPct}% / RV ${v.realizedVolPct}% (skew ${v.skew25d})`).join(' | ')}). 30D Variance Risk Premium = ${derivativesSnapshot.vrpBps} bps; ${derivativesSnapshot.fundingOrRollNote}`
          : `NOT_APPLICABLE: ${asset.symbol} is a capped [0, 100¢] binary payoff contract; continuous Black-Scholes implied volatility & delta skew surfaces are structurally undefined.`,
        microstructureOrderFlowToxicity: `L2 8-level depth imbalance OFI = ${microstructure.orderFlowImbalancePct}% (${microstructure.bidDepthTotal} bid vs ${microstructure.askDepthTotal} ask); aggressive buy volume share = ${microstructure.aggressiveBuySharePct}%. Bulk-volume VPIN toxicity = ${microstructure.vpinToxicity} (${microstructure.toxicityRegime}, veto ceiling 0.650); effective quoted spread = ${microstructure.spreadBps} bps.`,
        factorCrossAssetTransmission: `Macro/Geopolitical factor composite = ${macroNetScore >= 0 ? '+' : ''}${macroNetScore.toFixed(2)} across ${macroGeopolitical.length} tracked vectors. Cross-asset empirical Pearson matrix (n=${correlations.sampleSize}): ${crossAssetDrivers.slice(0, 3).map((d) => `${d.correlatedSymbol} ρ=${d.correlation.toFixed(2)}`).join(' · ') || 'insufficient sample'}.`,
        regimePredictiveModels: `Ensemble weights: Stat-Arb ${weightsObj.statArb}% + Microstructure MM ${weightsObj.microstructureMm}% + Macro Trend ${weightsObj.macroTrend}% + Vol VRP ${weightsObj.volSurfaceArb}%. Active regime classifier outputs ${signal.regime} with ${signal.regimeConfidencePct}% posterior state confidence and directional bias ${signal.directionalBias}.`,
        bayesianProbabilisticForecast: `Bayesian posterior expected edge ≈ ${signal.expectedEdgeBps >= 0 ? '+' : ''}${signal.expectedEdgeBps} bps ± ${posteriorSigmaBps} bps (1σ horizon dispersion); net of friction = ${expectedNetEdgeBps} bps. Epistemic evidence breakdown across 12 domains: ${observedFactCount} OBSERVED_FACT, ${modelOutputCount} MODEL_OUTPUT, ${estimateCount} ESTIMATE/INTERPRETATION, ${contradictions.length} active contradictions.`,
        executionOptimizationImpact: `Estimated Almgren-Chriss temporary + spread impact ≈ ${almgrenImpactBps} bps vs gross alpha |${Math.abs(signal.expectedEdgeBps)}| bps. Optimal routing: ${recommendation === 'ABSTAIN_NO_ACTION' ? 'ABSTAIN (expected net economic value / safety gate failed)' : microstructure.vpinToxicity >= 0.45 || recommendation === 'CAUTION_REDUCED' ? 'Passive post-only LIMIT sliced below L2 wall sizes to avoid adverse selection' : 'TWAP / Passive LIMIT capture capturing positive spread & queue priority'}.`,
        portfolioOptimizationTailRisk: `Portfolio 99% parametric VaR = $${Math.round(input.var99Usd).toLocaleString()} / $${Math.round(input.var99LimitUsd).toLocaleString()} (${varPct}% ceiling); gross leverage = ${input.grossLeverage.toFixed(2)}x / ${input.maxGrossLeverage.toFixed(1)}x (${levPct}% ceiling). 1D 99% standalone tail shock on ${asset.symbol} = ${dailyVar99Pct}% (${typeof input.portfolioPositionWeightPct === 'number' ? `active weight ${input.portfolioPositionWeightPct.toFixed(1)}%` : 'unallocated benchmark'}).`,
        driftOverfittingOosValidation: `${input.championModel ? `Champion ${input.championModel.modelId} (${input.championModel.name}): OOS Sharpe ${input.championModel.sharpeOos}, IC ${input.championModel.informationCoefficient}, Stage ${input.championModel.stage}. ` : ''}Feature Store drift max PSI = ${maxPsi.toFixed(3)} (alert >= 0.20, hard abstain > 0.25), max KS = ${maxKs.toFixed(3)}. Walk-forward validation required prior to stage promotion to prevent in-sample overfitting.`,
      },
    },
  };

  return {
    dossierId,
    doctrineVersion: '1.0',
    symbol: asset.symbol,
    assetName: asset.name,
    category: asset.category,
    horizon,
    proposedSide: input.proposedSide ?? 'AUTO_BEST',
    directionalThesis: signal.directionalBias,
    recommendation,
    abstentionReasons,
    riskAuthorityClear: riskHealthy && brokerHealthy,
    riskAuthorityNote:
      riskHealthy && brokerHealthy
        ? 'Independent Risk Guardian & Broker Session Gate clear; model outputs remain strictly subordinate.'
        : 'Independent Risk Guardian or Broker Gate currently restricting execution.',
    coveragePct,
    freshnessScorePct,
    verifiedDomainsCount: verifiedItems.length,
    applicableDomainsCount: applicableItems.length,
    staleOrMissingCount: staleOrMissingItems.length,
    expectedNetEdgeBps,
    confidencePct: signal.regimeConfidencePct,
    uncertaintySummary:
      contradictions.length > 0 || informationGaps.length > 0
        ? `${contradictions.length} counter-evidence flags and ${informationGaps.length} information gaps tracked explicitly.`
        : 'All applicable domains verified within freshness SLAs; model outputs remain probabilistic estimates.',
    explicitLimitations: [
      ...fundamentals.limitations,
      'Historical correlation and OU half-life parameters assume local stationarity over the sampling window.',
    ],
    fundamentals,
    macroGeopolitical,
    behaviouralSentiment,
    crossAssetDrivers: crossAssetDrivers.slice(0, 4),
    derivativesSnapshot,
    evidenceMatrix,
    contradictions,
    informationGaps,
    explanations,
    provenance,
    syntheticOrCuratedDomains: evidenceMatrix
      .filter((e) => e.isSyntheticOrCurated)
      .map((e) => e.domainId),
    fundamentalSection: input.fundamentalSection,
  };
}

// 14. Strategy Dependency Registry
const STRATEGY_DOMAIN_REQUIREMENTS: Record<
  Strategy['type'],
  { requiredDomains: IntelligenceDomainId[]; minCoveragePct: number; maxAllowedPsi: number }
> = {
  STAT_ARB: {
    requiredDomains: ['QUANTITATIVE_STAT', 'CROSS_ASSET', 'MARKET_STRUCTURAL', 'RISK_EXPOSURE', 'OPERATIONAL_VENUE'],
    minCoveragePct: 80,
    maxAllowedPsi: 0.25,
  },
  MARKET_MAKING: {
    requiredDomains: ['MARKET_STRUCTURAL', 'TECHNICAL_STRUCTURE', 'RISK_EXPOSURE', 'OPERATIONAL_VENUE'],
    minCoveragePct: 85,
    maxAllowedPsi: 0.25,
  },
  VOL_ARB: {
    requiredDomains: ['DERIVATIVES_VOL', 'QUANTITATIVE_STAT', 'MACROECONOMIC', 'RISK_EXPOSURE'],
    minCoveragePct: 80,
    maxAllowedPsi: 0.22,
  },
  MOMENTUM: {
    requiredDomains: ['TECHNICAL_STRUCTURE', 'MACROECONOMIC', 'BEHAVIOURAL_SENTIMENT', 'RISK_EXPOSURE'],
    minCoveragePct: 75,
    maxAllowedPsi: 0.25,
  },
  PREDICTION_ARB: {
    requiredDomains: ['FUNDAMENTAL', 'MACROECONOMIC', 'MARKET_STRUCTURAL', 'RISK_EXPOSURE', 'OPERATIONAL_VENUE'],
    minCoveragePct: 80,
    maxAllowedPsi: 0.25,
  },
};

export function evaluateStrategyDependencies(
  strategies: Strategy[],
  dossiersBySymbol: Record<string, TradeIntelligenceDossier>,
  maxPsi: number
): StrategyDependencyEvaluation[] {
  return strategies.map((strat) => {
    const req = STRATEGY_DOMAIN_REQUIREMENTS[strat.type];
    const targetSymbols = strat.targetAsset
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matchedDossiers =
      dossiersBySymbol[strat.targetAsset]
        ? [dossiersBySymbol[strat.targetAsset]]
        : targetSymbols
            .map((sym) => dossiersBySymbol[sym])
            .filter((d): d is TradeIntelligenceDossier => Boolean(d));

    const dossier = matchedDossiers[0];
    const observedCoveragePct =
      matchedDossiers.length > 0
        ? Math.min(...matchedDossiers.map((d) => d.coveragePct))
        : 0;

    const missingOrDegradedSet = new Set<IntelligenceDomainId>();
    for (const domId of req.requiredDomains) {
      if (matchedDossiers.length === 0) {
        missingOrDegradedSet.add(domId);
        continue;
      }
      for (const d of matchedDossiers) {
        const item = d.evidenceMatrix.find((e) => e.domainId === domId);
        if (!item) {
          missingOrDegradedSet.add(domId);
        } else if (
          item.qualityState !== 'NOT_APPLICABLE' &&
          item.qualityState !== 'VERIFIED'
        ) {
          missingOrDegradedSet.add(domId);
        }
      }
    }
    const missingOrDegradedDomains = Array.from(missingOrDegradedSet);

    const blockedByCoverage = observedCoveragePct < req.minCoveragePct;
    const blockedByPsi = maxPsi > req.maxAllowedPsi;
    const blockedByRisk = matchedDossiers.some((d) => !d.riskAuthorityClear);

    const eligibility: StrategyDependencyEvaluation['eligibility'] =
      blockedByCoverage || blockedByPsi || blockedByRisk || missingOrDegradedDomains.length >= 2
        ? 'ABSTAIN_BLOCKED'
        : missingOrDegradedDomains.length === 1 ||
          matchedDossiers.some((d) => d.recommendation === 'CAUTION_REDUCED')
        ? 'DEGRADED_WARN'
        : 'ELIGIBLE';

    return {
      strategyId: strat.id,
      strategyName: strat.name,
      strategyType: strat.type,
      targetAsset: strat.targetAsset,
      requiredDomains: req.requiredDomains,
      minCoveragePct: req.minCoveragePct,
      maxAllowedPsi: req.maxAllowedPsi,
      observedCoveragePct,
      observedMaxPsi: Number(maxPsi.toFixed(3)),
      missingOrDegradedDomains,
      eligibility,
      rationale:
        eligibility === 'ELIGIBLE'
          ? `All ${req.requiredDomains.length} dependency domains verified (${observedCoveragePct}% cov, PSI ${maxPsi.toFixed(2)}).`
          : !dossier
          ? `Abstain: no verified intelligence dossier found for ${strat.targetAsset}.`
          : `Restricted (${missingOrDegradedDomains.length} degraded dependencies, cov=${observedCoveragePct}%, PSI=${maxPsi.toFixed(2)}).`,
    };
  });
}
