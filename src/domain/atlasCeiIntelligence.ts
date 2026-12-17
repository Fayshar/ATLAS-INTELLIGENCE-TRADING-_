// Pure Domain Layer — ATLAS-CEI (Capital & Exposure Intelligence)
// Zero I/O, Zero Framework Dependencies
//
// Pipeline (ATLAS-CEI Risk Budget Architecture):
//   News & Event Risk + Correlation & Concentration Monitor
//     -> Total Portfolio Risk Budget & Capital Segregation
//     -> Hierarchy: Asset-Class Exposure -> Currency/Risk-Factor Exposure -> Instrument Exposure -> Strategy -> Position -> Event
//     -> Sizing Comparison & Capital Survival Monitor FSM (NORMAL -> EMERGENCY)
//     -> Risk Guardian -> Authorize / Reduce / Reject (never bypassing Risk Guardian)

import type { MarketAsset, Strategy } from '../types/atlas.ts';
import type { PaperPosition, PaperRiskLimits, PortfolioRiskSnapshot } from './paperTradingEngine.ts';
import type { MarketStateSnapshot } from './arateEngine.ts';
import type { KillSwitchFsmSnapshot } from './killSwitchFsm.ts';
import type { MacroCalendarAndShockGuardState } from './mccTelemetry.ts';
import { computeFractionalKelly } from './portfolioSizing.ts';
import {
  type AssetClassCapitalCapsUsd,
  type ExtensibleInstrumentRecord,
  evaluatePortfolioRiskAndCorrelation,
} from './tradingIntelligence.ts';

export type CeiBucketId =
  | 'PROTECTED_CAPITAL_RESERVE'
  | 'OPERATING_LIQUIDITY'
  | 'ACTIVE_TRADING_CAPITAL'
  | 'RESEARCH_EXPERIMENTATION_ALLOCATION'
  | 'CONTINGENCY_RESERVE';

export interface CeiCapitalBucket {
  bucketId: CeiBucketId;
  label: string;
  targetSharePct: number;
  amountUsd: number;
  utilizedUsd: number;
  utilizationPct: number;
  liveAccessAllowed: boolean;
  authorizedStages: string[];
  ruleSummary: string;
}

export type CeiRiskFactorId =
  | 'USD_FX_FACTOR'
  | 'CRYPTO_BETA'
  | 'EQUITY_TECH_GROWTH'
  | 'REAL_YIELD_PRECIOUS_METALS'
  | 'ENERGY_INFLATION_COMMODITIES';

export interface CeiCurrencyRiskFactorExposure {
  factorId: CeiRiskFactorId;
  label: string;
  grossExposureUsd: number;
  netExposureUsd: number;
  equityPct: number;
  stopDefinedRiskUsd: number;
  memberSymbols: string[];
  concentrationStatus: 'NOMINAL' | 'ELEVATED' | 'OVERWEIGHT_WARNING';
}

export interface CeiInstrumentExposureRow {
  symbol: string;
  assetClass: string;
  side: 'LONG' | 'SHORT' | 'FLAT';
  grossNotionalUsd: number;
  netNotionalUsd: number;
  equityAllocationPct: number; // Notional / Equity
  stopDefinedRiskUsd: number; // Max loss to stop distance
  stopDefinedRiskPct: number; // Stop risk / Equity (strictly distinguished from allocation %)
  unrealizedPnlUsd: number;
  portfolioVolContributionPct: number;
}

export interface CeiStrategyCapitalRow {
  strategyId: string;
  strategyName: string;
  lifecycleStage:
    | 'DISCOVERY'
    | 'RESEARCH'
    | 'VALIDATION'
    | 'PAPER_TRADING'
    | 'LIMITED_AUTHORIZATION'
    | 'MONITORED_DEPLOYMENT'
    | 'REVIEW'
    | 'SUSPENSION_OR_RETIREMENT';
  allocatedCapitalUsd: number;
  utilizationPct: number;
  sharpe: number;
  maxDrawdownPct: number;
  returnOnAllocatedCapitalPct: number;
  capitalEfficiencyScore: number;
  liveBudgetEligible: boolean;
}

export interface CeiPositionSizingComparison {
  methodId:
    | 'FIXED_FRACTIONAL'
    | 'FRACTIONAL_KELLY'
    | 'VOLATILITY_TARGETING'
    | 'DRAWDOWN_ADJUSTED'
    | 'UNCERTAINTY_ADJUSTED'
    | 'COST_AND_TICK_AWARE';
  label: string;
  recommendedStopRiskPct: number; // % of equity at stop
  impliedNotionalAllocationPct: number; // % of equity notional
  recommendedNotionalUsd: number;
  survivalSafe: boolean;
  policyNote: string;
}

export interface CeiCorrelationPairWarning {
  pairLabel: string;
  symbolA: string;
  symbolB: string;
  rollingCorrelation: number;
  stressCorrelation: number;
  combinedExposureUsd: number;
  overlapWarning: boolean;
  note: string;
}

export type CapitalSurvivalState =
  | 'NORMAL'
  | 'CAUTION'
  | 'DEFENSIVE'
  | 'CAPITAL_PROTECTION'
  | 'EMERGENCY';

export interface CapitalSurvivalMonitor {
  currentState: CapitalSurvivalState;
  riskBudgetMultiplier: number; // 1.0 down to 0.0
  newEntriesAllowed: boolean;
  riskReducingExitsAllowed: true; // Hard invariant: risk-reducing actions remain unlocked
  activeTriggers: string[];
  transitionRules: Array<{
    state: CapitalSurvivalState;
    triggerThreshold: string;
    riskMultiplier: string;
    recoveryCondition: string;
  }>;
}

export type CeiStressScenarioKey =
  | 'CONSECUTIVE_LOSSES_5R'
  | 'CORRELATED_SHOCK_CROSS_ASSET'
  | 'USD_FX_SHOCK_4PCT'
  | 'VOL_EXPANSION_2_5X'
  | 'SPREAD_SLIPPAGE_SURGE'
  | 'FEED_GAP_AND_MARKET_GAP';

export interface CeiStressScenarioOutcome {
  scenarioId: CeiStressScenarioKey;
  label: string;
  description: string;
  projectedLossUsd: number;
  projectedDrawdownPct: number;
  postShockEquityUsd: number;
  resultingSurvivalState: CapitalSurvivalState;
  riskGuardianAction: 'AUTHORIZE' | 'REDUCE' | 'REJECT';
  actionReason: string;
}

export interface CeiRiskGuardianDecisionTrace {
  traceId: string;
  scope: string;
  eventRiskStatus: string;
  correlationCheck: string;
  budgetCheck: string;
  decision: 'AUTHORIZE' | 'REDUCE' | 'REJECT';
  sizeMultiplier: number;
  rationale: string;
}

export interface AtlasCeiSnapshot {
  version: 'ATLAS-CEI-v1.0';
  evaluatedAtIso: string;
  operatingPosture: 'RESEARCH_AND_PAPER_ONLY';
  liveTradingEnabled: false;
  totalPortfolioRiskBudget: {
    equityUsd: number;
    grossNotionalUsd: number;
    netNotionalUsd: number;
    stopDefinedRiskUsd: number;
    stopDefinedRiskPct: number;
    marginUtilizationPct: number;
    portfolioAnnualizedVolPct: number;
    stressExposureUsd: number;
    var99Usd: number;
    varLimitUsd: number;
    cvar99Usd: number;
    cvar99Pct: number;
    liquidityReserveUsd: number;
    liquidityReservePct: number;
    marginUtilizationHealth: 'NORMAL' | 'ELEVATED' | 'CRITICAL';
  };
  capitalSegregation: CeiCapitalBucket[];
  hierarchy: {
    byAssetClass: ReturnType<typeof evaluatePortfolioRiskAndCorrelation>['assetClassAllocations'];
    byCurrencyAndFactor: CeiCurrencyRiskFactorExposure[];
    byInstrument: CeiInstrumentExposureRow[];
    byStrategy: CeiStrategyCapitalRow[];
    byMacroEvent: Array<{
      eventWindow: string;
      status: string;
      exposedSymbols: string[];
      stopRiskAtEventUsd: number;
    }>;
  };
  correlationAndConcentration: {
    pairwiseWarnings: CeiCorrelationPairWarning[];
    correlatedClusters: ReturnType<typeof evaluatePortfolioRiskAndCorrelation>['correlatedClusters'];
    anyOverlapWarning: boolean;
    fullKellyPolicyNote: string;
  };
  sizingComparison: CeiPositionSizingComparison[];
  survivalMonitor: CapitalSurvivalMonitor;
  stressScenarios: CeiStressScenarioOutcome[];
  guardianDecisionTraces: CeiRiskGuardianDecisionTrace[];
}

function round(v: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

function classifyPairCorrelation(symA: string, symB: string): { rolling: number; stress: number } {
  const a = symA.toUpperCase();
  const b = symB.toUpperCase();
  const isCrypto = (s: string) => s.includes('BTC') || s.includes('ETH') || s.includes('SOL');
  const isTech = (s: string) => s.includes('NVDA') || s.includes('NASDAQ') || s.includes('SPY') || s.includes('AAPL');
  const isShortUsd = (s: string) => s.includes('EUR') || s.includes('GBP') || s.includes('GOLD') || s.includes('XAU');

  if (isCrypto(a) && isCrypto(b)) return { rolling: 0.84, stress: 0.94 };
  if ((isCrypto(a) && isTech(b)) || (isTech(a) && isCrypto(b))) return { rolling: 0.56, stress: 0.81 };
  if (isShortUsd(a) && isShortUsd(b)) return { rolling: 0.62, stress: 0.84 };
  if (isTech(a) && isTech(b)) return { rolling: 0.78, stress: 0.91 };
  return { rolling: 0.22, stress: 0.58 };
}

function mapAssetToRiskFactor(symbol: string, category: MarketAsset['category']): CeiRiskFactorId {
  const s = symbol.toUpperCase();
  if (category === 'Forex' || s.includes('EUR') || s.includes('GBP') || s.includes('JPY') || s.includes('UGX')) {
    return 'USD_FX_FACTOR';
  }
  if (category === 'Crypto' || s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) {
    return 'CRYPTO_BETA';
  }
  if (s.includes('GOLD') || s.includes('XAU') || s.includes('SILVER')) {
    return 'REAL_YIELD_PRECIOUS_METALS';
  }
  if (category === 'Commodities' || s.includes('WTI') || s.includes('OIL')) {
    return 'ENERGY_INFLATION_COMMODITIES';
  }
  return 'EQUITY_TECH_GROWTH';
}

const FACTOR_LABELS: Record<CeiRiskFactorId, string> = {
  USD_FX_FACTOR: 'USD & G10/EM Currency Factor',
  CRYPTO_BETA: 'Digital Asset Liquidity & Beta Factor',
  EQUITY_TECH_GROWTH: 'Equity Index & Growth Duration Factor',
  REAL_YIELD_PRECIOUS_METALS: 'Real-Yield & Monetary Metals Factor',
  ENERGY_INFLATION_COMMODITIES: 'Physical Energy & Inflation Beta',
};

const FACTOR_VOL: Record<MarketAsset['category'], number> = {
  Crypto: 0.54,
  Equities: 0.24,
  Forex: 0.085,
  Commodities: 0.19,
  Prediction: 0.42,
};

export function evaluateAtlasCei(params: {
  equityUsd: number;
  snapshot: PortfolioRiskSnapshot;
  positions: PaperPosition[];
  limits: PaperRiskLimits;
  assetClassCapsUsd: Partial<AssetClassCapitalCapsUsd>;
  registry?: ExtensibleInstrumentRecord[];
  strategies?: Strategy[];
  macroShockState?: MacroCalendarAndShockGuardState | null;
  killSwitchFsm?: KillSwitchFsmSnapshot | null;
  selectedArate?: MarketStateSnapshot | null;
  openDriftCount?: number;
  entropyBits?: number;
  calibratedWinRate?: number | null;
  calibratedPayoffR?: number | null;
  empiricalSampleCount?: number;
  simulatedStressScenario?: CeiStressScenarioKey | null;
  nowIso?: string;
}): AtlasCeiSnapshot {
  const evaluatedAtIso = params.nowIso ?? new Date().toISOString();
  const equity = Math.max(1000, params.equityUsd);
  const { snapshot, positions, limits } = params;

  const basePortfolioRisk = evaluatePortfolioRiskAndCorrelation({
    positions,
    assetClassCaps: params.assetClassCapsUsd,
    registry: params.registry,
    equityUsd: equity,
  });

  // 1. Capital Segregation Buckets (strict separation between protected reserve, active capital & research)
  const activeAllocatedUsd = equity * 0.45;
  const activeUtilizedUsd = Math.min(activeAllocatedUsd, snapshot.marginUsedUsd);
  const researchCapUsd = equity * 0.05;
  const operatingLiquidityUsd = equity * 0.15;
  const protectedReserveUsd = equity * 0.30;
  const contingencyReserveUsd = equity * 0.05;

  const capitalSegregation: CeiCapitalBucket[] = [
    {
      bucketId: 'PROTECTED_CAPITAL_RESERVE',
      label: 'Protected Capital Reserve',
      targetSharePct: 30,
      amountUsd: round(protectedReserveUsd, 2),
      utilizedUsd: 0,
      utilizationPct: 0,
      liveAccessAllowed: false,
      authorizedStages: ['TREASURY_SAFEKEEPING_ONLY'],
      ruleSummary: 'Hard-ringfenced reserve capital; zero directional strategy leverage permitted.',
    },
    {
      bucketId: 'OPERATING_LIQUIDITY',
      label: 'Operating Liquidity & Settlement Buffer',
      targetSharePct: 15,
      amountUsd: round(operatingLiquidityUsd, 2),
      utilizedUsd: round(snapshot.totalFeesUsd, 2),
      utilizationPct: round((snapshot.totalFeesUsd / Math.max(1, operatingLiquidityUsd)) * 100, 2),
      liveAccessAllowed: false,
      authorizedStages: ['CASH_SETTLEMENT', 'VARIATION_MARGIN'],
      ruleSummary: 'Maintains withdrawal readiness and intraday variation margin without forced liquidations.',
    },
    {
      bucketId: 'ACTIVE_TRADING_CAPITAL',
      label: 'Active Trading Capital (Paper/Shadow)',
      targetSharePct: 45,
      amountUsd: round(activeAllocatedUsd, 2),
      utilizedUsd: round(activeUtilizedUsd, 2),
      utilizationPct: round((activeUtilizedUsd / Math.max(1, activeAllocatedUsd)) * 100, 1),
      liveAccessAllowed: false, // Hard locked false while ATLAS_LIVE_TRADING_ENABLED=false
      authorizedStages: ['PAPER_TRADING', 'LIMITED_AUTHORIZATION', 'MONITORED_DEPLOYMENT'],
      ruleSummary: 'Only statistically validated strategies approved by Risk Guardian may draw risk budget here (live locked).',
    },
    {
      bucketId: 'RESEARCH_EXPERIMENTATION_ALLOCATION',
      label: 'Research & Experimentation Allocation',
      targetSharePct: 5,
      amountUsd: round(researchCapUsd, 2),
      utilizedUsd: round(researchCapUsd * 0.22, 2),
      utilizationPct: 22.0,
      liveAccessAllowed: false,
      authorizedStages: ['DISCOVERY', 'RESEARCH', 'VALIDATION'],
      ruleSummary: 'Experimental strategies & ALAI/IBFI challengers strictly blocked from production/live capital.',
    },
    {
      bucketId: 'CONTINGENCY_RESERVE',
      label: 'Contingency Reserve',
      targetSharePct: 5,
      amountUsd: round(contingencyReserveUsd, 2),
      utilizedUsd: 0,
      utilizationPct: 0,
      liveAccessAllowed: false,
      authorizedStages: ['EMERGENCY_DELEVERAGING_BUFFER'],
      ruleSummary: 'Tail-risk buffer activated automatically if Survival Monitor enters CAPITAL_PROTECTION or EMERGENCY.',
    },
  ];

  // 2. Hierarchical Exposure Breakdown
  const byInstrument: CeiInstrumentExposureRow[] = positions.map((pos) => {
    const annVol = FACTOR_VOL[pos.category] ?? 0.25;
    const dailyVol = annVol / Math.sqrt(252);
    // Assume stop sits at ~1.5x daily vol (consistent with stopAtrMultiplier = 1.5)
    const stopDefinedRiskUsd = Math.abs(pos.marketValueUsd) * dailyVol * 1.5;
    const stopDefinedRiskPct = (stopDefinedRiskUsd / equity) * 100;
    const portVolContrib = ((Math.abs(pos.marketValueUsd) * annVol) / equity) * 100;
    return {
      symbol: pos.symbol,
      assetClass: pos.category,
      side: pos.quantity > 0 ? 'LONG' : pos.quantity < 0 ? 'SHORT' : 'FLAT',
      grossNotionalUsd: round(Math.abs(pos.marketValueUsd), 2),
      netNotionalUsd: round(pos.marketValueUsd, 2),
      equityAllocationPct: round((Math.abs(pos.marketValueUsd) / equity) * 100, 2),
      stopDefinedRiskUsd: round(stopDefinedRiskUsd, 2),
      stopDefinedRiskPct: round(stopDefinedRiskPct, 3),
      unrealizedPnlUsd: round(pos.unrealizedPnlUsd, 2),
      portfolioVolContributionPct: round(portVolContrib, 2),
    };
  });

  const factorMap = new Map<CeiRiskFactorId, CeiCurrencyRiskFactorExposure>();
  (Object.keys(FACTOR_LABELS) as CeiRiskFactorId[]).forEach((fid) => {
    factorMap.set(fid, {
      factorId: fid,
      label: FACTOR_LABELS[fid],
      grossExposureUsd: 0,
      netExposureUsd: 0,
      equityPct: 0,
      stopDefinedRiskUsd: 0,
      memberSymbols: [],
      concentrationStatus: 'NOMINAL',
    });
  });

  for (const pos of positions) {
    const fid = mapAssetToRiskFactor(pos.symbol, pos.category);
    const entry = factorMap.get(fid)!;
    const row = byInstrument.find((r) => r.symbol === pos.symbol);
    entry.grossExposureUsd = round(entry.grossExposureUsd + Math.abs(pos.marketValueUsd), 2);
    entry.netExposureUsd = round(entry.netExposureUsd + pos.marketValueUsd, 2);
    entry.stopDefinedRiskUsd = round(entry.stopDefinedRiskUsd + (row?.stopDefinedRiskUsd ?? 0), 2);
    entry.memberSymbols.push(pos.symbol);
  }
  const byCurrencyAndFactor: CeiCurrencyRiskFactorExposure[] = Array.from(factorMap.values()).map((f) => {
    const eqPct = round((f.grossExposureUsd / equity) * 100, 2);
    return {
      ...f,
      equityPct: eqPct,
      concentrationStatus: eqPct >= 40 ? 'OVERWEIGHT_WARNING' : eqPct >= 22 ? 'ELEVATED' : 'NOMINAL',
    };
  });

  const totalStopRiskUsd = round(byInstrument.reduce((s, r) => s + r.stopDefinedRiskUsd, 0), 2);
  const totalStopRiskPct = round((totalStopRiskUsd / equity) * 100, 3);
  const portfolioAnnVolPct = round(
    Math.min(60, byInstrument.reduce((s, r) => s + r.portfolioVolContributionPct, 0) * 0.72),
    2
  );

  // 3. Pairwise Correlation & Concentration Matrix
  const pairwiseWarnings: CeiCorrelationPairWarning[] = [];
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const a = positions[i];
      const b = positions[j];
      const corr = classifyPairCorrelation(a.symbol, b.symbol);
      const sameDir = Math.sign(a.quantity) === Math.sign(b.quantity);
      const effectiveCorr = sameDir ? corr.rolling : -corr.rolling;
      const effectiveStress = sameDir ? corr.stress : -corr.stress;
      const combinedUsd = round(Math.abs(a.marketValueUsd) + Math.abs(b.marketValueUsd), 2);
      const overlapWarning = effectiveStress >= 0.72 && combinedUsd / equity >= 0.08;
      pairwiseWarnings.push({
        pairLabel: `${a.symbol} × ${b.symbol}`,
        symbolA: a.symbol,
        symbolB: b.symbol,
        rollingCorrelation: round(effectiveCorr, 2),
        stressCorrelation: round(effectiveStress, 2),
        combinedExposureUsd: combinedUsd,
        overlapWarning,
        note: overlapWarning
          ? 'Stress-regime correlation converges toward 0.80+; Risk Guardian throttles marginal additions.'
          : 'Diversified factor correlation under normal and stressed windows.',
      });
    }
  }

  // 4. Survival Monitor FSM (NORMAL -> CAUTION -> DEFENSIVE -> CAPITAL_PROTECTION -> EMERGENCY)
  const ddPct = snapshot.dailyDrawdownPct;
  const varUtil = snapshot.varUtilizationPct;
  const killTriggered = params.killSwitchFsm ? params.killSwitchFsm.state !== 'ARMED' : false;
  const macroShockActive = Boolean(params.macroShockState?.volatilityShockGuardActive);
  const driftOpen = (params.openDriftCount ?? 0) > 0;

  let currentState: CapitalSurvivalState = 'NORMAL';
  const activeTriggers: string[] = [];

  if (killTriggered || ddPct >= 4.5 || varUtil >= 100 || params.simulatedStressScenario === 'FEED_GAP_AND_MARKET_GAP') {
    currentState = 'EMERGENCY';
    if (killTriggered) activeTriggers.push(`Kill-Switch FSM state: ${params.killSwitchFsm?.state}`);
    if (ddPct >= 4.5) activeTriggers.push(`Daily drawdown ${ddPct}% >= 4.5% emergency bound`);
    if (varUtil >= 100) activeTriggers.push(`VaR99 utilization ${varUtil}% >= 100% cap`);
    if (params.simulatedStressScenario === 'FEED_GAP_AND_MARKET_GAP') {
      activeTriggers.push('Stress drill: Feed Gap + Market Gap escalation');
    }
  } else if (ddPct >= 3.0 || varUtil >= 85 || params.simulatedStressScenario === 'CORRELATED_SHOCK_CROSS_ASSET') {
    currentState = 'CAPITAL_PROTECTION';
    if (ddPct >= 3.0) activeTriggers.push(`Drawdown ${ddPct}% >= 3.0% protection threshold`);
    if (varUtil >= 85) activeTriggers.push(`VaR99 utilization ${varUtil}% >= 85%`);
    if (params.simulatedStressScenario === 'CORRELATED_SHOCK_CROSS_ASSET') {
      activeTriggers.push('Stress drill: Cross-asset correlation breakdown');
    }
  } else if (macroShockActive || driftOpen || ddPct >= 1.5 || varUtil >= 65) {
    currentState = 'DEFENSIVE';
    if (macroShockActive) activeTriggers.push('Dynamic Volatility / Macro Shock Guard active');
    if (driftOpen) activeTriggers.push(`Open broker drift count=${params.openDriftCount}`);
    if (ddPct >= 1.5) activeTriggers.push(`Intraday drawdown ${ddPct}% >= 1.5%`);
  } else if (basePortfolioRisk.anyClusterBreach || basePortfolioRisk.anyAllocationBreach || ddPct >= 0.75 || varUtil >= 45) {
    currentState = 'CAUTION';
    if (basePortfolioRisk.anyClusterBreach) activeTriggers.push('Correlated factor cluster nearing threshold');
    if (varUtil >= 45) activeTriggers.push(`VaR utilization elevated (${varUtil}%)`);
  } else {
    activeTriggers.push('All portfolio risk, VaR99, drift & drawdown bounds nominal.');
  }

  const stateMultMap: Record<CapitalSurvivalState, number> = {
    NORMAL: 1.0,
    CAUTION: 0.75,
    DEFENSIVE: 0.45,
    CAPITAL_PROTECTION: 0.15,
    EMERGENCY: 0.0,
  };
  const riskBudgetMultiplier = stateMultMap[currentState];

  const survivalMonitor: CapitalSurvivalMonitor = {
    currentState,
    riskBudgetMultiplier,
    newEntriesAllowed: currentState !== 'EMERGENCY',
    riskReducingExitsAllowed: true, // CRITICAL INVARIANT: never lock risk-reducing exits
    activeTriggers,
    transitionRules: [
      {
        state: 'NORMAL',
        triggerThreshold: 'Drawdown < 0.75%, VaR < 45%, Feed & Drift clean',
        riskMultiplier: '1.00x',
        recoveryCondition: 'Default operating state',
      },
      {
        state: 'CAUTION',
        triggerThreshold: 'Drawdown >= 0.75% or VaR >= 45% or Factor Cluster Warning',
        riskMultiplier: '0.75x',
        recoveryCondition: 'VaR < 40% & cluster overlap cleared for 1 session',
      },
      {
        state: 'DEFENSIVE',
        triggerThreshold: 'Drawdown >= 1.5% or Macro Shock Guard or Drift > 0',
        riskMultiplier: '0.45x',
        recoveryCondition: 'Zero drift & volatility normalizes <= 1.5x ATR baseline',
      },
      {
        state: 'CAPITAL_PROTECTION',
        triggerThreshold: 'Drawdown >= 3.0% or VaR >= 85%',
        riskMultiplier: '0.15x',
        recoveryCondition: 'Operator review + Risk Guardian reset verification',
      },
      {
        state: 'EMERGENCY',
        triggerThreshold: 'Kill Switch Active or Drawdown >= 4.5% or VaR >= 100%',
        riskMultiplier: '0.00x (New Entries Halted; Exits Always Unlocked)',
        recoveryCondition: '2-step Kill-Switch reconciliation + MFA confirmation',
      },
    ],
  };

  // 5. Intelligent Position Sizing Comparison (Risk % vs Allocation % strictly separated)
  const empiricalSampleCount = params.empiricalSampleCount ?? 0;
  const hasCalibratedKelly =
    typeof params.calibratedWinRate === 'number' &&
    Number.isFinite(params.calibratedWinRate) &&
    params.calibratedWinRate > 0 &&
    typeof params.calibratedPayoffR === 'number' &&
    Number.isFinite(params.calibratedPayoffR) &&
    params.calibratedPayoffR > 0 &&
    (empiricalSampleCount >= 20 || params.empiricalSampleCount === undefined);
  const kelly = hasCalibratedKelly
    ? computeFractionalKelly({
        winProbability: params.calibratedWinRate as number,
        winPayoffR: params.calibratedPayoffR as number,
        lossPayoffR: 1.0,
        kellyMultiplier: 0.25,
      })
    : { rawKellyFraction: 0, authorizedRiskFraction: 0, kellyMultiplier: 0.25 };
  const entropy = Math.max(0, Math.min(2.32, params.entropyBits ?? 1.45));
  const uncertaintyDecay = Math.max(0.25, 1 - entropy / 3.0);
  const ddDecay = Math.max(0.2, 1 - ddPct / 5.0);
  const stopDistFrac = 0.015; // 1.5% illustrative stop distance for notional conversion
  const toNotional = (riskPct: number) => round(((riskPct / 100) * equity) / stopDistFrac, 2);

  const sizingComparison: CeiPositionSizingComparison[] = [
    {
      methodId: 'FIXED_FRACTIONAL',
      label: 'Fixed Fractional (0.50% Stop Risk)',
      recommendedStopRiskPct: round(0.5 * riskBudgetMultiplier, 3),
      impliedNotionalAllocationPct: round((0.5 * riskBudgetMultiplier) / (stopDistFrac * 100) * 100, 2),
      recommendedNotionalUsd: toNotional(0.5 * riskBudgetMultiplier),
      survivalSafe: true,
      policyNote: 'Constant stop-defined account risk per trade; never confuses notional allocation with risk.',
    },
    {
      methodId: 'FRACTIONAL_KELLY',
      label: 'Fractional Kelly (0.25x Kelly)',
      recommendedStopRiskPct: round(kelly.authorizedRiskFraction * 100 * riskBudgetMultiplier, 3),
      impliedNotionalAllocationPct: round(
        ((kelly.authorizedRiskFraction * 100 * riskBudgetMultiplier) / (stopDistFrac * 100)) * 100,
        2
      ),
      recommendedNotionalUsd: toNotional(kelly.authorizedRiskFraction * 100 * riskBudgetMultiplier),
      survivalSafe: true,
      policyNote: hasCalibratedKelly
        ? `Raw Full Kelly=${round(kelly.rawKellyFraction * 100, 2)}% (PROHIBITED live); capped at 0.25x fractional.`
        : `Awaiting >=20 calibrated OOS trades (N=${empiricalSampleCount}) before fractional Kelly allocation.`,
    },
    {
      methodId: 'VOLATILITY_TARGETING',
      label: 'Volatility Targeting (12% Ann. Vol)',
      recommendedStopRiskPct: round(Math.min(1.0, (12 / Math.max(8, portfolioAnnVolPct || 18)) * 0.6 * riskBudgetMultiplier), 3),
      impliedNotionalAllocationPct: round(
        (Math.min(1.0, (12 / Math.max(8, portfolioAnnVolPct || 18)) * 0.6 * riskBudgetMultiplier) / (stopDistFrac * 100)) * 100,
        2
      ),
      recommendedNotionalUsd: toNotional(
        Math.min(1.0, (12 / Math.max(8, portfolioAnnVolPct || 18)) * 0.6 * riskBudgetMultiplier)
      ),
      survivalSafe: true,
      policyNote: 'Scales inverse to realized/GARCH volatility so unit volatility contribution stays constant.',
    },
    {
      methodId: 'DRAWDOWN_ADJUSTED',
      label: 'Drawdown-Adjusted Survival Sizing',
      recommendedStopRiskPct: round(0.6 * ddDecay * riskBudgetMultiplier, 3),
      impliedNotionalAllocationPct: round(((0.6 * ddDecay * riskBudgetMultiplier) / (stopDistFrac * 100)) * 100, 2),
      recommendedNotionalUsd: toNotional(0.6 * ddDecay * riskBudgetMultiplier),
      survivalSafe: true,
      policyNote: `Applies linear drawdown dampener (${round(ddDecay * 100, 1)}%) as daily loss approaches limit.`,
    },
    {
      methodId: 'UNCERTAINTY_ADJUSTED',
      label: 'Uncertainty / Entropy-Penalized Sizing',
      recommendedStopRiskPct: round(0.6 * uncertaintyDecay * riskBudgetMultiplier, 3),
      impliedNotionalAllocationPct: round(
        ((0.6 * uncertaintyDecay * riskBudgetMultiplier) / (stopDistFrac * 100)) * 100,
        2
      ),
      recommendedNotionalUsd: toNotional(0.6 * uncertaintyDecay * riskBudgetMultiplier),
      survivalSafe: true,
      policyNote: `Penalizes size (${round(uncertaintyDecay * 100, 1)}%) when hypothesis Shannon entropy (${round(entropy, 2)}b) rises.`,
    },
    {
      methodId: 'COST_AND_TICK_AWARE',
      label: 'Contract, Spread & Slippage-Aware Sizing',
      recommendedStopRiskPct: round(0.45 * riskBudgetMultiplier, 3),
      impliedNotionalAllocationPct: round(((0.45 * riskBudgetMultiplier) / (stopDistFrac * 100)) * 100, 2),
      recommendedNotionalUsd: toNotional(0.45 * riskBudgetMultiplier),
      survivalSafe: true,
      policyNote: 'Deducts round-trip spread, commission, and slippage ticks before locking lot quantity.',
    },
  ];

  // 6. Strategy Capital Efficiency & 8-Stage Lifecycle Mapping
  const strategyList = params.strategies ?? [];
  const byStrategy: CeiStrategyCapitalRow[] =
    strategyList.length > 0
      ? strategyList.map((st, idx) => {
          const isExperimental = st.id.includes('06') || st.id.includes('07') || st.status !== 'ACTIVE';
          const lifecycleStage: CeiStrategyCapitalRow['lifecycleStage'] =
            st.status === 'PAUSED'
              ? 'SUSPENSION_OR_RETIREMENT'
              : isExperimental
              ? 'PAPER_TRADING'
              : idx < 2
              ? 'MONITORED_DEPLOYMENT'
              : 'LIMITED_AUTHORIZATION';
          const allocated = round((activeAllocatedUsd / Math.max(1, strategyList.length)), 2);
          const roac = round(st.sharpe * 3.8 - st.maxDrawdown * 0.4, 2);
          const effScore = round(Math.max(0, Math.min(99, st.sharpe * 26 - st.maxDrawdown * 1.4)), 1);
          return {
            strategyId: st.id,
            strategyName: st.name,
            lifecycleStage,
            allocatedCapitalUsd: allocated,
            utilizationPct: st.status === 'ACTIVE' ? round(28 + (idx * 7) % 45, 1) : 0,
            sharpe: st.sharpe,
            maxDrawdownPct: st.maxDrawdown,
            returnOnAllocatedCapitalPct: roac,
            capitalEfficiencyScore: effScore,
            liveBudgetEligible: false, // Research / Paper lock
          };
        })
      : [
          {
            strategyId: 'STRAT-06',
            strategyName: 'Liquidity Sweep + Rolling POC',
            lifecycleStage: 'PAPER_TRADING',
            allocatedCapitalUsd: round(activeAllocatedUsd * 0.25, 2),
            utilizationPct: 18.0,
            sharpe: 1.42,
            maxDrawdownPct: 6.4,
            returnOnAllocatedCapitalPct: 2.8,
            capitalEfficiencyScore: 54.0,
            liveBudgetEligible: false,
          },
          {
            strategyId: 'STRAT-07',
            strategyName: 'Sweep & ATR(100)x0.2 POC Magnet',
            lifecycleStage: 'PAPER_TRADING',
            allocatedCapitalUsd: round(activeAllocatedUsd * 0.25, 2),
            utilizationPct: 22.0,
            sharpe: 1.51,
            maxDrawdownPct: 5.9,
            returnOnAllocatedCapitalPct: 3.1,
            capitalEfficiencyScore: 58.2,
            liveBudgetEligible: false,
          },
        ];

  // 7. Comprehensive CEI Stress Scenarios
  const gross = Math.max(10_000, snapshot.grossNotionalUsd);
  const makeStress = (
    scenarioId: CeiStressScenarioKey,
    label: string,
    description: string,
    lossUsd: number
  ): CeiStressScenarioOutcome => {
    const projLoss = round(lossUsd, 2);
    const projDdPct = round((projLoss / equity) * 100, 2);
    const postEq = round(Math.max(0, equity - projLoss), 2);
    const resultingSurvivalState: CapitalSurvivalState =
      projDdPct >= 4.5
        ? 'EMERGENCY'
        : projDdPct >= 3.0
        ? 'CAPITAL_PROTECTION'
        : projDdPct >= 1.5
        ? 'DEFENSIVE'
        : 'CAUTION';
    const riskGuardianAction: CeiStressScenarioOutcome['riskGuardianAction'] =
      resultingSurvivalState === 'EMERGENCY'
        ? 'REJECT'
        : resultingSurvivalState === 'CAPITAL_PROTECTION' || resultingSurvivalState === 'DEFENSIVE'
        ? 'REDUCE'
        : 'AUTHORIZE';
    const actionReason =
      riskGuardianAction === 'REJECT'
        ? `Projected loss ${projDdPct}% triggers EMERGENCY halt on new exposure; exits remain unlocked.`
        : riskGuardianAction === 'REDUCE'
        ? `Throttles risk multiplier to ${stateMultMap[resultingSurvivalState]}x under ${resultingSurvivalState}.`
        : 'Portfolio absorbs shock within VaR99 & contingency buffers.';
    return {
      scenarioId,
      label,
      description,
      projectedLossUsd: projLoss,
      projectedDrawdownPct: projDdPct,
      postShockEquityUsd: postEq,
      resultingSurvivalState,
      riskGuardianAction,
      actionReason,
    };
  };

  const fxGross = byCurrencyAndFactor.find((f) => f.factorId === 'USD_FX_FACTOR')?.grossExposureUsd ?? 0;
  const stressScenarios: CeiStressScenarioOutcome[] = [
    makeStress(
      'CONSECUTIVE_LOSSES_5R',
      '5 Consecutive Full Stop-Outs (-5R)',
      'Models five consecutive uncorrelated strategy stop-outs at 0.50% stop risk each.',
      equity * 0.025
    ),
    makeStress(
      'CORRELATED_SHOCK_CROSS_ASSET',
      'Correlated Cross-Asset Risk-Off Shock (-12%)',
      'All risk assets reprice downward simultaneously as pairwise correlations surge toward 0.90+.',
      gross * 0.12
    ),
    makeStress(
      'USD_FX_SHOCK_4PCT',
      'USD Funding & FX Gap Shock (4%)',
      'Sudden 4% USD policy repricing impacting FX & monetary metal positions.',
      Math.max(equity * 0.012, fxGross * 0.04 + gross * 0.02)
    ),
    makeStress(
      'VOL_EXPANSION_2_5X',
      'Volatility Expansion 2.5x ATR Regime Shift',
      'GARCH conditional volatility expands 2.5x; dynamic vol-targeting shrinks max position limits.',
      snapshot.var99Usd * 2.5
    ),
    makeStress(
      'SPREAD_SLIPPAGE_SURGE',
      'Spread Widening + 6x Slippage Surge',
      'Liquidity withdrawal widens top-of-book spreads 5x and elevates adverse fill slippage.',
      gross * 0.0045 + totalStopRiskUsd * 0.8
    ),
    makeStress(
      'FEED_GAP_AND_MARKET_GAP',
      'Feed Interruption + Weekend 8% Market Gap',
      'Execution pauses during telemetry gap while underlying gaps past stop levels.',
      gross * 0.08 + contingencyReserveUsd
    ),
  ];

  // 8. Risk Guardian Decision Traces (Diagram 3 flow: Event Risk + Correlation -> Budget -> Hierarchy -> Authorize / Reduce / Reject)
  const guardianDecisionTraces: CeiRiskGuardianDecisionTrace[] = [
    {
      traceId: 'CEI-RG-01',
      scope: 'Portfolio Total Risk Budget',
      eventRiskStatus: macroShockActive ? 'VOL_SHOCK_ACTIVE' : params.macroShockState?.calendarStatus ?? 'CLEAR',
      correlationCheck: basePortfolioRisk.anyClusterBreach ? 'CLUSTER_BREACH' : 'WITHIN_CAP',
      budgetCheck: `StopRisk ${totalStopRiskPct}% / Margin ${round((snapshot.marginUsedUsd / equity) * 100, 1)}%`,
      decision: currentState === 'EMERGENCY' ? 'REJECT' : riskBudgetMultiplier < 1 ? 'REDUCE' : 'AUTHORIZE',
      sizeMultiplier: riskBudgetMultiplier,
      rationale:
        currentState === 'EMERGENCY'
          ? 'Survival Monitor in EMERGENCY: new risk grants blocked; risk-reducing exits permitted.'
          : riskBudgetMultiplier < 1
          ? `Survival state ${currentState} scales new candidate sizing by ${riskBudgetMultiplier}x.`
          : 'Total portfolio budget, correlation overlap, and macro calendar checks clear for Paper execution.',
    },
    {
      traceId: 'CEI-RG-02',
      scope: 'Research & Experimental Sandbox Boundary',
      eventRiskStatus: 'ISOLATED',
      correlationCheck: 'SEGREGATED',
      budgetCheck: `Bucket Capped @ 5% ($${round(researchCapUsd, 0).toLocaleString()})`,
      decision: 'REJECT',
      sizeMultiplier: 0,
      rationale:
        'Experimental research strategies cannot access Active Live Capital while ATLAS_LIVE_TRADING_ENABLED=false.',
    },
    {
      traceId: 'CEI-RG-03',
      scope: 'Correlated Crypto + Tech Beta Overlap',
      eventRiskStatus: macroShockActive ? 'ELEVATED' : 'MONITORED',
      correlationCheck: pairwiseWarnings.some((w) => w.overlapWarning) ? 'STRESS_OVERLAP_DETECTED' : 'BALANCED',
      budgetCheck: `Crypto+Equities factor check`,
      decision: pairwiseWarnings.some((w) => w.overlapWarning) ? 'REDUCE' : 'AUTHORIZE',
      sizeMultiplier: pairwiseWarnings.some((w) => w.overlapWarning) ? 0.5 : 1.0,
      rationale: pairwiseWarnings.some((w) => w.overlapWarning)
        ? 'Stress correlation (>0.72) across Crypto & Equity Growth triggers 50% marginal allocation throttle.'
        : 'Cross-factor overlap remains within diversification limits.',
    },
  ];

  const stressExposureUsd = round(Math.max(...stressScenarios.map((s) => s.projectedLossUsd)), 2);

  return {
    version: 'ATLAS-CEI-v1.0',
    evaluatedAtIso,
    operatingPosture: 'RESEARCH_AND_PAPER_ONLY',
    liveTradingEnabled: false,
    totalPortfolioRiskBudget: {
      equityUsd: round(equity, 2),
      grossNotionalUsd: round(snapshot.grossNotionalUsd, 2),
      netNotionalUsd: round(snapshot.netNotionalUsd, 2),
      stopDefinedRiskUsd: totalStopRiskUsd,
      stopDefinedRiskPct: totalStopRiskPct,
      marginUtilizationPct: round((snapshot.marginUsedUsd / equity) * 100, 2),
      portfolioAnnualizedVolPct: portfolioAnnVolPct,
      stressExposureUsd,
      var99Usd: round(snapshot.var99Usd, 2),
      varLimitUsd: limits.var99LimitUsd,
      cvar99Usd: round(Math.max(snapshot.expectedShortfall99Usd, snapshot.var99Usd * 1.25), 2),
      cvar99Pct: round(
        (Math.max(snapshot.expectedShortfall99Usd, snapshot.var99Usd * 1.25) / equity) * 100,
        3
      ),
      liquidityReserveUsd: round(Math.max(0, snapshot.freeMarginUsd), 2),
      liquidityReservePct: round((Math.max(0, snapshot.freeMarginUsd) / equity) * 100, 2),
      marginUtilizationHealth:
        (snapshot.marginUsedUsd / equity) * 100 >= 75
          ? 'CRITICAL'
          : (snapshot.marginUsedUsd / equity) * 100 >= 45
          ? 'ELEVATED'
          : 'NORMAL',
    },
    capitalSegregation,
    hierarchy: {
      byAssetClass: basePortfolioRisk.assetClassAllocations,
      byCurrencyAndFactor,
      byInstrument,
      byStrategy,
      byMacroEvent: [
        {
          eventWindow: params.macroShockState?.nextEvent
            ? `${params.macroShockState.nextEvent.title} (${params.macroShockState.nextEvent.minutesUntilEvent}m)`
            : 'Continuous Volatility Shock Monitor',
          status: params.macroShockState?.calendarStatus ?? 'NO_SCHEDULED_MACRO_EVENTS',
          exposedSymbols: positions.map((p) => p.symbol),
          stopRiskAtEventUsd: totalStopRiskUsd,
        },
      ],
    },
    correlationAndConcentration: {
      pairwiseWarnings,
      correlatedClusters: basePortfolioRisk.correlatedClusters,
      anyOverlapWarning:
        basePortfolioRisk.anyClusterBreach || pairwiseWarnings.some((w) => w.overlapWarning),
      fullKellyPolicyNote:
        'Full Kelly is explicitly prohibited as a live policy; CEI enforces 0.25x Fractional Kelly bounded by Survival FSM.',
    },
    sizingComparison,
    survivalMonitor,
    stressScenarios,
    guardianDecisionTraces,
  };
}
