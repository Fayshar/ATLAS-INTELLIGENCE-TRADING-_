// Pure Domain Layer — Quantitative Analytics Types & Default Configurations
// Zero I/O, Zero Framework Dependencies.

import type { MarketAsset } from '../../types/atlas';

export type MarketRegimeType =
  | 'TRENDING_UP'
  | 'TRENDING_DOWN'
  | 'MEAN_REVERTING'
  | 'HIGH_VOL_CHOP';

export interface EnsembleAlphaWeights {
  statArb: number;
  microstructureMm: number;
  macroTrend: number;
  volSurfaceArb: number;
}

export interface QuantIndicatorSeriesPoint {
  time: string;
  price: number;
  emaFast: number;
  emaSlow: number;
  zScore: number;
  rsi14: number;
}

export interface VolSurfacePoint {
  tenor: '7D' | '14D' | '30D' | '60D' | '90D';
  realizedVolPct: number;
  impliedVolPct: number;
  vrpBps: number;
  skew25d: number;
}

export interface MicrostructureMetrics {
  orderFlowImbalancePct: number;
  vpinToxicity: number;
  toxicityRegime: 'LOW' | 'MODERATE' | 'ELEVATED';
  bidWallPrice: number;
  bidWallSize: number;
  askWallPrice: number;
  askWallSize: number;
  bidDepthTotal: number;
  askDepthTotal: number;
  spreadBps: number;
  aggressiveBuySharePct: number;
  detectedPatterns: {
    id: string;
    name: string;
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    confidencePct: number;
    evidence: string;
  }[];
}

export type HmmVolRegimeBucket = 'V1_LOW_VOL' | 'V2_NORMAL_VOL' | 'V3_SHOCK_VOL';

export interface Garch11Result {
  variance: number;
  sigmaPerBar: number;
  annualizedVolPct: number;
  stationary: boolean;
  omega: number;
  alpha: number;
  beta: number;
  persistence: number;
}

export interface OuHalfLifeDetailedResult {
  halfLifeBars: number | null;
  warmupInsufficient: boolean;
  stationary: boolean;
  theta: number | null;
  mu: number | null;
  reason: string | null;
}

export interface HmmFilterResult {
  version: string;
  posteriors: Record<HmmVolRegimeBucket, number>;
  dominantState: HmmVolRegimeBucket;
  confidence: number;
  hysteresisHeld: boolean;
  transitionMatrix: number[][];
}

export interface AssetAlphaSignal {
  symbol: string;
  category: MarketAsset['category'];
  price: number;
  decimals: number;
  zScore: number;
  rsi14: number;
  realizedVolPct: number;
  ouHalfLifeBars: number;
  ouHalfLifeExactBars?: number | null;
  ouWarmupInsufficient?: boolean;
  kaufmanEfficiencyRatio?: number;
  garchAnnualizedVolPct?: number;
  hmmDominantBucket?: HmmVolRegimeBucket;
  hurstExponent: number;
  regime: MarketRegimeType;
  regimeConfidencePct: number;
  expectedEdgeBps: number;
  directionalBias: 'LONG' | 'SHORT' | 'NEUTRAL';
}

export interface AlphaModelRecord {
  modelId: string;
  name: string;
  architecture: string;
  version: string;
  stage: 'CHAMPION' | 'CHALLENGER' | 'SHADOW' | 'ARCHIVED';
  targetHorizon: string;
  sharpeOos: number;
  informationCoefficient: number;
  maxPsiDrift: number;
  latencyP95Ms: number;
  lastTrainedIso: string;
}

export interface FeatureDriftMetric {
  featureName: string;
  plane: 'P3_QUANT' | 'P3_PATTERN' | 'P5_DATA';
  psi: number;
  ksStat: number;
  status: 'NOMINAL' | 'WATCH' | 'DRIFT_ALERT';
  meanShiftSigma: number;
  updatedAt: string;
}

export interface CorrelationMatrixPayload {
  symbols: string[];
  matrix: number[][];
  sampleSize: number;
}

export interface QuantOverviewPayload {
  symbol: string;
  timeframe: string;
  selectedSignal: AssetAlphaSignal;
  indicatorSeries: QuantIndicatorSeriesPoint[];
  volSurface: VolSurfacePoint[];
  microstructure: MicrostructureMetrics;
  alphaScanner: AssetAlphaSignal[];
  correlations: CorrelationMatrixPayload;
  weights: EnsembleAlphaWeights;
  models: AlphaModelRecord[];
  featureDrift: FeatureDriftMetric[];
  serverTime: string;
}

export const DEFAULT_ENSEMBLE_WEIGHTS: EnsembleAlphaWeights = {
  statArb: 35,
  microstructureMm: 30,
  macroTrend: 20,
  volSurfaceArb: 15,
};

export const INITIAL_ALPHA_MODELS: AlphaModelRecord[] = [
  {
    modelId: 'MDL-GEMINI-CORE',
    name: 'Gemini 4 Hydrogen Multi-Agent Synthesis',
    architecture: 'LLM + Quant Context Grounding',
    version: 'v4.0-prod',
    stage: 'CHAMPION',
    targetHorizon: '15M - 4H',
    sharpeOos: 2.64,
    informationCoefficient: 0.084,
    maxPsiDrift: 0.06,
    latencyP95Ms: 142,
    lastTrainedIso: '2026-11-12T06:00:00Z',
  },
  {
    modelId: 'MDL-OU-STATARB',
    name: 'Ornstein-Uhlenbeck Cross-Venue Reversion',
    architecture: 'Kalman State-Space Filter',
    version: 'v3.2.1',
    stage: 'CHAMPION',
    targetHorizon: '5M - 1H',
    sharpeOos: 2.38,
    informationCoefficient: 0.071,
    maxPsiDrift: 0.08,
    latencyP95Ms: 1.8,
    lastTrainedIso: '2026-11-11T18:30:00Z',
  },
  {
    modelId: 'MDL-L2-VPIN-MM',
    name: 'L2 Orderbook Imbalance & VPIN Toxicity Guard',
    architecture: 'Temporal Hawkes Point Process',
    version: 'v2.9.0',
    stage: 'CHALLENGER',
    targetHorizon: '100ms - 5M',
    sharpeOos: 2.19,
    informationCoefficient: 0.066,
    maxPsiDrift: 0.14,
    latencyP95Ms: 0.4,
    lastTrainedIso: '2026-11-12T01:15:00Z',
  },
  {
    modelId: 'MDL-VOL-SURF-TFT',
    name: 'Implied-Realized Vol Term Structure Forecaster',
    architecture: 'Temporal Fusion Transformer',
    version: 'v1.7.4',
    stage: 'SHADOW',
    targetHorizon: '1D - 7D',
    sharpeOos: 1.94,
    informationCoefficient: 0.052,
    maxPsiDrift: 0.11,
    latencyP95Ms: 14.2,
    lastTrainedIso: '2026-11-10T12:00:00Z',
  },
];

export const INITIAL_FEATURE_DRIFT: FeatureDriftMetric[] = [
  {
    featureName: 'ou_spread_zscore_20b',
    plane: 'P3_QUANT',
    psi: 0.054,
    ksStat: 0.041,
    status: 'NOMINAL',
    meanShiftSigma: 0.12,
    updatedAt: '2026-11-13T01:00:00Z',
  },
  {
    featureName: 'l2_order_flow_imbalance_8lvl',
    plane: 'P3_PATTERN',
    psi: 0.082,
    ksStat: 0.068,
    status: 'NOMINAL',
    meanShiftSigma: 0.24,
    updatedAt: '2026-11-13T01:00:00Z',
  },
  {
    featureName: 'vpin_volume_bucket_toxicity',
    plane: 'P3_PATTERN',
    psi: 0.138,
    ksStat: 0.095,
    status: 'WATCH',
    meanShiftSigma: 0.46,
    updatedAt: '2026-11-13T01:00:00Z',
  },
  {
    featureName: 'iv_rv_term_spread_30d',
    plane: 'P3_QUANT',
    psi: 0.061,
    ksStat: 0.052,
    status: 'NOMINAL',
    meanShiftSigma: -0.18,
    updatedAt: '2026-11-13T01:00:00Z',
  },
  {
    featureName: 'cross_venue_basis_bps',
    plane: 'P5_DATA',
    psi: 0.049,
    ksStat: 0.037,
    status: 'NOMINAL',
    meanShiftSigma: 0.09,
    updatedAt: '2026-11-13T01:00:00Z',
  },
];
