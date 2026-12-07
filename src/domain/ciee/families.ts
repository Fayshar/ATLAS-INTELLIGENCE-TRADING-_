// Pure Domain Layer — Spec V1 §04 CIEE Concept Families & 9-State Governance Lifecycle

export type CieeLifecycleStage =
  | 'DRAFT_SPEC'
  | 'IN_SAMPLE_CALIBRATED'
  | 'OOS_VALIDATED'
  | 'STRESS_VERIFIED'
  | 'SHADOW_ACTIVE'
  | 'CANARY_LIVE'
  | 'PRODUCTION_ACTIVE'
  | 'DEGRADED_WARN'
  | 'SUSPENDED_DRIFTED';

export interface CieeConceptFamilySpec {
  familyId: string;
  code: string;
  name: string;
  category: 'MICROSTRUCTURE' | 'STRUCTURE' | 'STATISTICAL' | 'CROSS_ASSET' | 'MACRO';
  detectorId: string | null;
  authorUid: string;
  lifecycleStage: CieeLifecycleStage;
  eceScore: number | null;
  calibratedProbabilityBase: number | null;
  sizeMultiplierCap: number;
  inSampleTrades: number;
  inSampleExpectancyR: number;
  oosTrades: number;
  oosExpectancyR: number;
  stressShockDrawdownPct: number;
  shadowBars: number;
  shadowSignals: number;
  canaryTrades: number;
  canaryExpectancyR: number;
  driftStatus: 'OK' | 'WARN' | 'DRIFTED';
  description: string;
}

export const CIEE_CONCEPT_FAMILIES: CieeConceptFamilySpec[] = [
  {
    familyId: 'CIEE.F01',
    code: 'SWEEP_RECLAIM',
    name: 'Liquidity Sweep & Reclaim',
    category: 'STRUCTURE',
    detectorId: 'ciee.sweep_reclaim',
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'SHADOW_ACTIVE',
    eceScore: 0.032,
    calibratedProbabilityBase: 0.61,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 92,
    inSampleExpectancyR: 0.28,
    oosTrades: 44,
    oosExpectancyR: 0.21,
    stressShockDrawdownPct: 2.1,
    shadowBars: 310,
    shadowSignals: 31,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Stop-run overshoot (>=0.15 ATR) followed by causal reclaim inside range (>=0.05 ATR buffer).',
  },
  {
    familyId: 'CIEE.F02',
    code: 'ORDER_BLOCK_DISPLACEMENT',
    name: 'Order Block & Institutional Footprint Candle',
    category: 'STRUCTURE',
    detectorId: 'ciee.order_block_displacement',
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'SHADOW_ACTIVE',
    eceScore: 0.038,
    calibratedProbabilityBase: 0.58,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 84,
    inSampleExpectancyR: 0.24,
    oosTrades: 39,
    oosExpectancyR: 0.19,
    stressShockDrawdownPct: 2.4,
    shadowBars: 290,
    shadowSignals: 28,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: '5-state OB/Breaker FSM anchored by opposing origin candle before >=1.5 ATR displacement & >=1.2x RVOL.',
  },
  {
    familyId: 'CIEE.F03',
    code: 'LIQUIDITY_SWEEP_FVG',
    name: 'Liquidity Sweep + Fair Value Gap Confluence',
    category: 'STRUCTURE',
    detectorId: 'ciee.liquidity_sweep_fvg',
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'SHADOW_ACTIVE',
    eceScore: 0.029,
    calibratedProbabilityBase: 0.63,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 76,
    inSampleExpectancyR: 0.31,
    oosTrades: 36,
    oosExpectancyR: 0.23,
    stressShockDrawdownPct: 1.9,
    shadowBars: 280,
    shadowSignals: 26,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: '3-bar imbalance vacuum coupled with prior bar swing liquidity sweep.',
  },
  {
    familyId: 'CIEE.F04',
    code: 'BOS_CONTINUATION',
    name: 'Causal Break of Structure Continuation',
    category: 'STRUCTURE',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'OOS_VALIDATED',
    eceScore: 0.041,
    calibratedProbabilityBase: 0.56,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 68,
    inSampleExpectancyR: 0.19,
    oosTrades: 34,
    oosExpectancyR: 0.16,
    stressShockDrawdownPct: 2.7,
    shadowBars: 140,
    shadowSignals: 14,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Trend continuation on confirmed causal pivot break with momentum follow-through.',
  },
  {
    familyId: 'CIEE.F05',
    code: 'CHOCH_REVERSAL',
    name: 'Change of Character Structure Shift',
    category: 'STRUCTURE',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'OOS_VALIDATED',
    eceScore: 0.044,
    calibratedProbabilityBase: 0.55,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 61,
    inSampleExpectancyR: 0.18,
    oosTrades: 32,
    oosExpectancyR: 0.16,
    stressShockDrawdownPct: 2.8,
    shadowBars: 120,
    shadowSignals: 11,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'First opposing causal swing break signaling trend regime handoff.',
  },
  {
    familyId: 'CIEE.F06',
    code: 'BREAKOUT_REVERSAL_MEASURED_MOVE',
    name: 'Breakout Reversal & Measured Move',
    category: 'STRUCTURE',
    detectorId: 'ciee.breakout_reversal_measured_move',
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'SHADOW_ACTIVE',
    eceScore: 0.036,
    calibratedProbabilityBase: 0.59,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 72,
    inSampleExpectancyR: 0.25,
    oosTrades: 35,
    oosExpectancyR: 0.18,
    stressShockDrawdownPct: 2.3,
    shadowBars: 270,
    shadowSignals: 25,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Failed breakout rejection returning across mid-range or verified breakout measured-move extension.',
  },
  {
    familyId: 'CIEE.F07',
    code: 'AUCTION_VOLUME_PROFILE',
    name: 'Auction Market Profile POC & Value Area',
    category: 'MICROSTRUCTURE',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'IN_SAMPLE_CALIBRATED',
    eceScore: 0.046,
    calibratedProbabilityBase: 0.54,
    sizeMultiplierCap: 0.5,
    inSampleTrades: 54,
    inSampleExpectancyR: 0.14,
    oosTrades: 21,
    oosExpectancyR: 0.11,
    stressShockDrawdownPct: 3.1,
    shadowBars: 80,
    shadowSignals: 8,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Value Area High/Low acceptance and Point of Control mean reversion magnet.',
  },
  {
    familyId: 'CIEE.F08',
    code: 'CVD_PASSIVE_ABSORPTION',
    name: 'Cumulative Volume Delta Passive Absorption',
    category: 'MICROSTRUCTURE',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'STRESS_VERIFIED',
    eceScore: 0.039,
    calibratedProbabilityBase: 0.57,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 63,
    inSampleExpectancyR: 0.21,
    oosTrades: 31,
    oosExpectancyR: 0.17,
    stressShockDrawdownPct: 2.5,
    shadowBars: 185,
    shadowSignals: 19,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'High relative volume with stalled price progression absorbing aggressive market flow.',
  },
  {
    familyId: 'CIEE.F09',
    code: 'OFI_MICROPRICE_SKEW',
    name: 'Order Book OFI & Microprice Skew',
    category: 'MICROSTRUCTURE',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'IN_SAMPLE_CALIBRATED',
    eceScore: 0.048,
    calibratedProbabilityBase: 0.53,
    sizeMultiplierCap: 0.5,
    inSampleTrades: 58,
    inSampleExpectancyR: 0.12,
    oosTrades: 22,
    oosExpectancyR: 0.09,
    stressShockDrawdownPct: 2.9,
    shadowBars: 90,
    shadowSignals: 9,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Multi-level L2 order book imbalance and microprice pressure offset.',
  },
  {
    familyId: 'CIEE.F10',
    code: 'OU_MEAN_REVERSION',
    name: 'Ornstein-Uhlenbeck Statistical Equilibrium',
    category: 'STATISTICAL',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'OOS_VALIDATED',
    eceScore: 0.035,
    calibratedProbabilityBase: 0.58,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 88,
    inSampleExpectancyR: 0.22,
    oosTrades: 41,
    oosExpectancyR: 0.17,
    stressShockDrawdownPct: 2.2,
    shadowBars: 210,
    shadowSignals: 20,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Stationary log-price spread dislocation gated on finite OU half-life and low ER.',
  },
  {
    familyId: 'CIEE.F11',
    code: 'CROSS_ASSET_TSMOM_VRP',
    name: 'Cross-Asset TSMOM & Volatility Risk Premium',
    category: 'CROSS_ASSET',
    detectorId: 'strat.cross_asset_tsmom_vrp',
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'SHADOW_ACTIVE',
    eceScore: 0.034,
    calibratedProbabilityBase: 0.60,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 95,
    inSampleExpectancyR: 0.27,
    oosTrades: 46,
    oosExpectancyR: 0.20,
    stressShockDrawdownPct: 2.0,
    shadowBars: 300,
    shadowSignals: 29,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Time-series momentum & Kaufman ER aligned with implied-realized VRP compression.',
  },
  {
    familyId: 'CIEE.F12',
    code: 'REAL_YIELD_CARRY',
    name: 'Real Yield & Sovereign Curve Carry',
    category: 'MACRO',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'DRAFT_SPEC',
    eceScore: null,
    calibratedProbabilityBase: null,
    sizeMultiplierCap: 0.0,
    inSampleTrades: 18,
    inSampleExpectancyR: 0.08,
    oosTrades: 0,
    oosExpectancyR: 0,
    stressShockDrawdownPct: 0,
    shadowBars: 0,
    shadowSignals: 0,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Draft macro concept comparing sovereign real yields and 2s10s slope.',
  },
  {
    familyId: 'CIEE.F13',
    code: 'VOL_TERM_HMM_REGIME',
    name: 'HMM Volatility Regime & Term Structure',
    category: 'STATISTICAL',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'STRESS_VERIFIED',
    eceScore: 0.037,
    calibratedProbabilityBase: 0.57,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 70,
    inSampleExpectancyR: 0.20,
    oosTrades: 33,
    oosExpectancyR: 0.16,
    stressShockDrawdownPct: 2.6,
    shadowBars: 195,
    shadowSignals: 18,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: '3-state HMM posterior transitions across V1_LOW_VOL, V2_NORMAL_VOL, V3_SHOCK_VOL.',
  },
  {
    familyId: 'CIEE.F14',
    code: 'INTERMARKET_LEAD_LAG',
    name: 'Intermarket Lead-Lag Transmission',
    category: 'CROSS_ASSET',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'OOS_VALIDATED',
    eceScore: 0.043,
    calibratedProbabilityBase: 0.56,
    sizeMultiplierCap: 1.0,
    inSampleTrades: 66,
    inSampleExpectancyR: 0.19,
    oosTrades: 31,
    oosExpectancyR: 0.15,
    stressShockDrawdownPct: 2.7,
    shadowBars: 160,
    shadowSignals: 16,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Causal lead-lag spread dispersion across equity indices, FX, commodities, and crypto.',
  },
  {
    familyId: 'CIEE.F15',
    code: 'MACRO_CATALYST_SURPRISE',
    name: 'Macro Event Surprise & Pre-Event Quarantine',
    category: 'MACRO',
    detectorId: null,
    authorUid: 'owner-atlas-core',
    lifecycleStage: 'DRAFT_SPEC',
    eceScore: null,
    calibratedProbabilityBase: null,
    sizeMultiplierCap: 0.0,
    inSampleTrades: 12,
    inSampleExpectancyR: 0.04,
    oosTrades: 0,
    oosExpectancyR: 0,
    stressShockDrawdownPct: 0,
    shadowBars: 0,
    shadowSignals: 0,
    canaryTrades: 0,
    canaryExpectancyR: 0,
    driftStatus: 'OK',
    description: 'Scheduled macro event surprise impulse & pre-release liquidity quarantine.',
  },
];

const CALIBRATED_OR_HIGHER: ReadonlySet<CieeLifecycleStage> = new Set([
  'IN_SAMPLE_CALIBRATED',
  'OOS_VALIDATED',
  'STRESS_VERIFIED',
  'SHADOW_ACTIVE',
  'CANARY_LIVE',
  'PRODUCTION_ACTIVE',
  'DEGRADED_WARN',
]);

/**
 * §04.2 Hard Calibration Gate:
 * Only emit calibrated probability when stage >= IN_SAMPLE_CALIBRATED, ECE <= 0.05, and not SUSPENDED_DRIFTED.
 */
export function getCieeProbabilityIfCalibrated(
  concept: CieeConceptFamilySpec
): number | null {
  if (!CALIBRATED_OR_HIGHER.has(concept.lifecycleStage)) return null;
  if (concept.eceScore === null || concept.eceScore > 0.05) return null;
  if (concept.calibratedProbabilityBase === null) return null;
  return concept.calibratedProbabilityBase;
}

/**
 * §04.2 9-State CIEE Concept Lifecycle Transition Validator (enforces no self-approval and empirical thresholds).
 */
export function transitionCieeLifecycle(
  concept: CieeConceptFamilySpec,
  targetStage: CieeLifecycleStage,
  approverUid: string
): {
  allowed: boolean;
  nextConcept: CieeConceptFamilySpec;
  reason: string;
} {
  if (targetStage === 'DEGRADED_WARN') {
    return {
      allowed: true,
      nextConcept: {
        ...concept,
        lifecycleStage: 'DEGRADED_WARN',
        driftStatus: 'WARN',
        sizeMultiplierCap: 0.5,
      },
      reason: 'Concept downgraded to DEGRADED_WARN (0.5x size multiplier cap).',
    };
  }
  if (targetStage === 'SUSPENDED_DRIFTED') {
    return {
      allowed: true,
      nextConcept: {
        ...concept,
        lifecycleStage: 'SUSPENDED_DRIFTED',
        driftStatus: 'DRIFTED',
        sizeMultiplierCap: 0.0,
      },
      reason: 'Concept suspended (SUSPENDED_DRIFTED, 0.0x halt).',
    };
  }

  if (approverUid === concept.authorUid && (targetStage === 'CANARY_LIVE' || targetStage === 'PRODUCTION_ACTIVE')) {
    return {
      allowed: false,
      nextConcept: concept,
      reason: 'GOVERNANCE_SELF_APPROVAL_FORBIDDEN: concept author cannot approve promotion to CANARY_LIVE or PRODUCTION_ACTIVE.',
    };
  }

  if (targetStage === 'IN_SAMPLE_CALIBRATED') {
    if (concept.inSampleTrades < 50 || concept.inSampleExpectancyR <= 0) {
      return {
        allowed: false,
        nextConcept: concept,
        reason: `Requires >=50 IS trades and expectancy > 0R (got ${concept.inSampleTrades} trades, ${concept.inSampleExpectancyR}R).`,
      };
    }
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'IN_SAMPLE_CALIBRATED' },
      reason: 'Promoted to IN_SAMPLE_CALIBRATED.',
    };
  }

  if (targetStage === 'OOS_VALIDATED') {
    if (concept.oosTrades < 30 || concept.oosExpectancyR < 0.15) {
      return {
        allowed: false,
        nextConcept: concept,
        reason: `Requires >=30 OOS trades and expectancy >= 0.15R (got ${concept.oosTrades} trades, ${concept.oosExpectancyR}R).`,
      };
    }
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'OOS_VALIDATED' },
      reason: 'Promoted to OOS_VALIDATED.',
    };
  }

  if (targetStage === 'STRESS_VERIFIED') {
    if (concept.stressShockDrawdownPct > 3.0) {
      return {
        allowed: false,
        nextConcept: concept,
        reason: `Stress shock drawdown ${concept.stressShockDrawdownPct}% exceeds 3.0% ceiling.`,
      };
    }
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'STRESS_VERIFIED' },
      reason: 'Promoted to STRESS_VERIFIED.',
    };
  }

  if (targetStage === 'SHADOW_ACTIVE') {
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'SHADOW_ACTIVE', sizeMultiplierCap: 0.0 },
      reason: 'Activated in SHADOW_ACTIVE (non-capital shadow mode).',
    };
  }

  if (targetStage === 'CANARY_LIVE') {
    if (concept.driftStatus !== 'OK' || concept.shadowBars < 250 || concept.shadowSignals < 25) {
      return {
        allowed: false,
        nextConcept: concept,
        reason: `Requires OK drift, >=250 shadow bars (${concept.shadowBars}), and >=25 shadow signals (${concept.shadowSignals}).`,
      };
    }
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'CANARY_LIVE', sizeMultiplierCap: 0.5 },
      reason: 'Promoted to CANARY_LIVE with 0.5x size multiplier cap.',
    };
  }

  if (targetStage === 'PRODUCTION_ACTIVE') {
    if (concept.canaryTrades < 20 || concept.canaryExpectancyR < 0.10 || concept.driftStatus !== 'OK') {
      return {
        allowed: false,
        nextConcept: concept,
        reason: `Requires >=20 canary trades (${concept.canaryTrades}), >=0.10R expectancy (${concept.canaryExpectancyR}R), and OK drift.`,
      };
    }
    return {
      allowed: true,
      nextConcept: { ...concept, lifecycleStage: 'PRODUCTION_ACTIVE', sizeMultiplierCap: 1.0 },
      reason: 'Promoted to PRODUCTION_ACTIVE (1.0x cap).',
    };
  }

  return {
    allowed: false,
    nextConcept: concept,
    reason: `Unsupported transition to ${targetStage}.`,
  };
}
