// Pure Domain Layer — Shadow-Only Probabilistic DNA Evolution Engine
// Connects evolutionary search directly to ATLAS's real statistical gates:
//   - runStrategyResearchExperiment (strategyBacktester.ts)
//   - applyPurgedWalkForwardSplit, computeDeflatedSharpeRatio, computeStationaryBlockBootstrapCi (tradingIntelligenceMetrics.ts)
//   - computeCscvPbo, computePsi (tradingIntelligence.ts)
//   - CausalDecisionScorecard summary (causalDecisionScorecard.ts)
//
// Zero I/O, Zero process.env, Zero Node/React/Express imports.
// Governance Hard-Locks:
//   - Strictly SHADOW_RESEARCH_ONLY. Never mutates live strategies.
//   - Never authorizes orders or bypasses Risk Guardian.
//   - Every cumulative trial increments K, raising the DSR multiple-testing hurdle SR*₀.

import type { Strategy } from '../types/atlas';
import { sha256Hex } from './auditChain.ts';
import {
  runStrategyResearchExperiment,
  type BacktestExperimentResult,
  type HistoricalOhlcvBar,
} from './strategyBacktester.ts';
import {
  applyPurgedWalkForwardSplit,
  computeDeflatedSharpeRatio,
  computeStationaryBlockBootstrapCi,
} from './intelligence/tradingIntelligenceMetrics.ts';
import { computeCscvPbo, computePsi } from './tradingIntelligence.ts';

export type DnaOriginKind = 'SEED' | 'ELITE' | 'MUTATION' | 'CROSSOVER';

export type DnaGateId =
  | 'G1_PURGED_WF'
  | 'G2_DSR_TRIAL_PENALTY'
  | 'G3_CSCV_PBO'
  | 'G4_PSI_STABILITY'
  | 'G5_BOOTSTRAP_EDGE'
  | 'G6_CAUSAL_ALIGNMENT';

export type DnaGateStatus = 'PASS' | 'FAIL' | 'CAUTION';

export interface StrategyGenes {
  lookbackDays: number;
  stopLossBps: number;
  takeProfitBps: number;
  maxLeverage: number;
  kellyMultiplier: number;
}

export interface DnaGateEvaluation {
  gateId: DnaGateId;
  label: string;
  status: DnaGateStatus;
  observed: string;
  threshold: string;
  detail: string;
}

export interface DnaCausalContext {
  status: 'CALIBRATED' | 'INSUFFICIENT_SAMPLE' | 'DRIFT_CAUTION' | 'DEGRADED';
  bestEce: number;
  maxPsi: number;
  costRatio: number;
  closedFillsCount: number;
  requiredOosSample: number;
}

export interface EvaluatedGenomeMetrics {
  inSampleSharpe: number;
  outOfSampleSharpe: number;
  oosRetentionRatio: number;
  maxDrawdownPct: number;
  totalReturnPct: number;
  profitFactor: number;
  winRatePct: number;
  tradeCount: number;
  dsrProbability: number;
  srStar0Benchmark: number;
  cscvPbo: number;
  psiIsToOos: number;
  psiStatus: 'NOMINAL' | 'WATCH' | 'DRIFT_ALERT' | 'INSUFFICIENT_SAMPLE';
  bootstrapMeanReturn: number;
  bootstrapCiLower95: number;
  bootstrapCiUpper95: number;
  purgedBarsCount: number;
  embargoBarsCount: number;
  zeroOverlapVerified: boolean;
  probabilisticFitness: number;
}

export interface EvaluatedGenome {
  genomeId: string;
  fingerprintSha256: string;
  generation: number;
  origin: DnaOriginKind;
  parentIds: string[];
  strategyType: Strategy['type'];
  asset: string;
  genes: StrategyGenes;
  dataSource: BacktestExperimentResult['provenance']['dataSource'];
  barCount: number;
  metrics: EvaluatedGenomeMetrics;
  gates: DnaGateEvaluation[];
  allHardGatesPassed: boolean;
  verdict: 'PASSED_SHADOW_GATE' | 'REJECTED_GATE' | 'CAUTION_LOW_SAMPLE';
  rejectionSummary: string[];
  governanceLock: {
    scope: 'SHADOW_RESEARCH_ONLY';
    livePromotionBlocked: true;
    riskGuardianRequired: true;
    liveTradingLocked: true;
  };
}

export interface GenerationSummary {
  generation: number;
  timestampIso: string;
  cumulativeTrialsK: number;
  trialSharpeVariance: number;
  srStar0Benchmark: number;
  bestFitness: number;
  medianFitness: number;
  worstFitness: number;
  bestOosSharpe: number;
  bestDsr: number;
  bestPbo: number;
  passedCount: number;
  cautionCount: number;
  rejectedCount: number;
  populationSize: number;
  championGenomeId: string;
  genomes: EvaluatedGenome[];
}

export interface DnaEvolutionConfig {
  asset: string;
  strategyType: Strategy['type'];
  populationSize: number;
  mutationRate: number; // 0.05..0.85
  dsrMinThreshold: number; // 0.70 standard shadow, 0.95 institutional strict
  pboMaxThreshold: number; // default 0.50
  psiMaxThreshold: number; // default 0.25
  walkForwardSplitPct: number; // default 70
  purgeBars: number; // default 2
  embargoBars: number; // default 2
  seed: number;
  feeBps?: number;
  slippageBps?: number;
}

export interface DnaEvolutionLabState {
  schemaVersion: 'dna-evo-1.0';
  shadowOnlyLocked: true;
  liveTradingLocked: true;
  config: DnaEvolutionConfig;
  dataSourceLabel: BacktestExperimentResult['provenance']['dataSource'];
  datasetId: string;
  causalContext: DnaCausalContext;
  cumulativeTrialsK: number;
  allTrialSharpes: number[];
  generations: GenerationSummary[];
  champion: EvaluatedGenome | null;
  updatedAtIso: string;
}

export const GENE_BOUNDS = {
  lookbackDays: { min: 20, max: 180, step: 1 },
  stopLossBps: { min: 15, max: 140, step: 1 },
  takeProfitBps: { min: 30, max: 280, step: 1 },
  maxLeverage: { min: 0.5, max: 3.0, step: 0.1 },
  kellyMultiplier: { min: 0.1, max: 0.65, step: 0.01 },
} as const;

export const DEFAULT_CAUSAL_CONTEXT: DnaCausalContext = {
  status: 'INSUFFICIENT_SAMPLE',
  bestEce: 0,
  maxPsi: 0,
  costRatio: 0,
  closedFillsCount: 0,
  requiredOosSample: 30,
};

export function createDefaultEvolutionConfig(
  overrides: Partial<DnaEvolutionConfig> = {}
): DnaEvolutionConfig {
  return {
    asset: overrides.asset ?? 'BTC/USD',
    strategyType: overrides.strategyType ?? 'MOMENTUM',
    populationSize: Math.max(4, Math.min(16, Math.round(overrides.populationSize ?? 8))),
    mutationRate: Math.max(0.05, Math.min(0.85, Number((overrides.mutationRate ?? 0.35).toFixed(2)))),
    dsrMinThreshold: Math.max(0.5, Math.min(0.99, Number((overrides.dsrMinThreshold ?? 0.7).toFixed(2)))),
    pboMaxThreshold: Math.max(0.15, Math.min(0.65, Number((overrides.pboMaxThreshold ?? 0.5).toFixed(2)))),
    psiMaxThreshold: Math.max(0.1, Math.min(0.5, Number((overrides.psiMaxThreshold ?? 0.25).toFixed(2)))),
    walkForwardSplitPct: Math.max(55, Math.min(80, Math.round(overrides.walkForwardSplitPct ?? 70))),
    purgeBars: Math.max(1, Math.min(10, Math.round(overrides.purgeBars ?? 2))),
    embargoBars: Math.max(1, Math.min(10, Math.round(overrides.embargoBars ?? 2))),
    seed: Math.floor(overrides.seed ?? 20261222),
    feeBps: overrides.feeBps ?? 3.5,
    slippageBps: overrides.slippageBps ?? 2.0,
  };
}

// Deterministic seeded LCG + Box-Muller normal deviate (zero Math.random)
function createSeededRng(seed: number) {
  let s = (seed >>> 0) || 1;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const gaussian = () => {
    const u1 = Math.max(1e-7, next());
    const u2 = next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return { next, gaussian };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function normalizeGenes(raw: StrategyGenes): StrategyGenes {
  const stopLossBps = Math.round(clamp(raw.stopLossBps, GENE_BOUNDS.stopLossBps.min, GENE_BOUNDS.stopLossBps.max));
  // Guarantee reward >= 1.1x risk so mutations stay economically coherent
  const minTp = Math.max(GENE_BOUNDS.takeProfitBps.min, Math.round(stopLossBps * 1.1));
  const takeProfitBps = Math.round(
    clamp(Math.max(raw.takeProfitBps, minTp), GENE_BOUNDS.takeProfitBps.min, GENE_BOUNDS.takeProfitBps.max)
  );
  return {
    lookbackDays: Math.round(clamp(raw.lookbackDays, GENE_BOUNDS.lookbackDays.min, GENE_BOUNDS.lookbackDays.max)),
    stopLossBps,
    takeProfitBps,
    maxLeverage: Number(clamp(raw.maxLeverage, GENE_BOUNDS.maxLeverage.min, GENE_BOUNDS.maxLeverage.max).toFixed(2)),
    kellyMultiplier: Number(
      clamp(raw.kellyMultiplier, GENE_BOUNDS.kellyMultiplier.min, GENE_BOUNDS.kellyMultiplier.max).toFixed(2)
    ),
  };
}

export function computeGenomeFingerprint(
  strategyType: Strategy['type'],
  asset: string,
  genes: StrategyGenes
): string {
  const canonical = JSON.stringify({
    strategyType,
    asset: asset.toUpperCase(),
    lookbackDays: genes.lookbackDays,
    stopLossBps: genes.stopLossBps,
    takeProfitBps: genes.takeProfitBps,
    maxLeverage: genes.maxLeverage,
    kellyMultiplier: genes.kellyMultiplier,
  });
  return sha256Hex(canonical).slice(0, 16);
}

export function mutateGenes(
  base: StrategyGenes,
  mutationRate: number,
  rng: { next: () => number; gaussian: () => number }
): StrategyGenes {
  const sigmaScale = 0.08 + mutationRate * 0.28;
  const maybeMutate = (val: number, span: number) =>
    rng.next() < Math.max(0.25, mutationRate) ? val + rng.gaussian() * span * sigmaScale : val;

  return normalizeGenes({
    lookbackDays: maybeMutate(base.lookbackDays, GENE_BOUNDS.lookbackDays.max - GENE_BOUNDS.lookbackDays.min),
    stopLossBps: maybeMutate(base.stopLossBps, GENE_BOUNDS.stopLossBps.max - GENE_BOUNDS.stopLossBps.min),
    takeProfitBps: maybeMutate(base.takeProfitBps, GENE_BOUNDS.takeProfitBps.max - GENE_BOUNDS.takeProfitBps.min),
    maxLeverage: maybeMutate(base.maxLeverage, GENE_BOUNDS.maxLeverage.max - GENE_BOUNDS.maxLeverage.min),
    kellyMultiplier: maybeMutate(
      base.kellyMultiplier,
      GENE_BOUNDS.kellyMultiplier.max - GENE_BOUNDS.kellyMultiplier.min
    ),
  });
}

export function crossoverGenes(
  a: StrategyGenes,
  b: StrategyGenes,
  rng: { next: () => number }
): StrategyGenes {
  const blend = (x: number, y: number) => {
    const w = rng.next();
    return x * w + y * (1 - w);
  };
  return normalizeGenes({
    lookbackDays: blend(a.lookbackDays, b.lookbackDays),
    stopLossBps: blend(a.stopLossBps, b.stopLossBps),
    takeProfitBps: blend(a.takeProfitBps, b.takeProfitBps),
    maxLeverage: blend(a.maxLeverage, b.maxLeverage),
    kellyMultiplier: blend(a.kellyMultiplier, b.kellyMultiplier),
  });
}

function computeMoments(values: number[]): { skewness: number; kurtosis: number; variance: number } {
  const n = values.length;
  if (n < 4) return { skewness: 0, kurtosis: 3, variance: 0.01 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const v of values) {
    const d = v - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const variance = m2 / n;
  if (variance <= 1e-12) return { skewness: 0, kurtosis: 3, variance: 1e-4 };
  const std = Math.sqrt(variance);
  const skewness = clamp(m3 / n / (std ** 3), -4, 4);
  const kurtosis = clamp(m4 / n / (variance * variance), 1.5, 18);
  return { skewness, kurtosis, variance };
}

function extractReturnsFromEquityCurve(equityCurve: BacktestExperimentResult['equityCurve']): number[] {
  const returns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1]?.equity;
    const cur = equityCurve[i]?.equity;
    if (Number.isFinite(prev) && Number.isFinite(cur) && prev > 0) {
      returns.push((cur - prev) / prev);
    }
  }
  return returns;
}

export function runDnaEvolutionGeneration(params: {
  prevState: DnaEvolutionLabState | null;
  configOverrides?: Partial<DnaEvolutionConfig>;
  historicalBars?: HistoricalOhlcvBar[];
  datasetId?: string;
  datasetSource?: string;
  datasetChecksum?: string;
  causalContext?: DnaCausalContext;
  nowIso?: string;
}): DnaEvolutionLabState {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const baseConfig = params.prevState?.config ?? createDefaultEvolutionConfig();
  const config = createDefaultEvolutionConfig({ ...baseConfig, ...params.configOverrides });
  const causalContext = params.causalContext ?? params.prevState?.causalContext ?? DEFAULT_CAUSAL_CONTEXT;

  const generation = params.prevState ? params.prevState.generations.length : 0;
  const rng = createSeededRng(config.seed + generation * 7919);

  // Build candidate chromosomes for this generation
  interface RawCandidate {
    genomeId: string;
    origin: DnaOriginKind;
    parentIds: string[];
    genes: StrategyGenes;
  }
  const candidates: RawCandidate[] = [];

  if (!params.prevState || params.prevState.generations.length === 0) {
    // Generation 0: balanced seed anchor + diverse probabilistic exploration
    const seedGenes = normalizeGenes({
      lookbackDays: 90,
      stopLossBps: 45,
      takeProfitBps: 95,
      maxLeverage: 1.5,
      kellyMultiplier: 0.3,
    });
    candidates.push({
      genomeId: `G0-S01`,
      origin: 'SEED',
      parentIds: [],
      genes: seedGenes,
    });

    for (let i = 1; i < config.populationSize; i++) {
      candidates.push({
        genomeId: `G0-M${String(i + 1).padStart(2, '0')}`,
        origin: 'MUTATION',
        parentIds: ['G0-S01'],
        genes: mutateGenes(seedGenes, Math.max(0.45, config.mutationRate), rng),
      });
    }
  } else {
    const prevGen = params.prevState.generations[params.prevState.generations.length - 1];
    const sortedParents = [...prevGen.genomes].sort(
      (a, b) => b.metrics.probabilisticFitness - a.metrics.probabilisticFitness
    );
    const eliteCount = Math.max(2, Math.min(3, Math.floor(config.populationSize / 3)));
    const elites = sortedParents.slice(0, eliteCount);

    // Preserve top elites intact (elitist survival)
    for (let i = 0; i < elites.length; i++) {
      candidates.push({
        genomeId: `G${generation}-E${String(i + 1).padStart(2, '0')}`,
        origin: 'ELITE',
        parentIds: [elites[i].genomeId],
        genes: normalizeGenes(elites[i].genes),
      });
    }

    // Fill remainder with crossover & mutation offspring
    while (candidates.length < config.populationSize) {
      const idx = candidates.length + 1;
      const doCrossover = elites.length >= 2 && rng.next() < 0.5;
      if (doCrossover) {
        const p1 = elites[Math.floor(rng.next() * elites.length)];
        const p2 = elites[(Math.floor(rng.next() * (elites.length - 1)) + 1) % elites.length];
        const childGenes = mutateGenes(
          crossoverGenes(p1.genes, p2.genes, rng),
          config.mutationRate * 0.65,
          rng
        );
        candidates.push({
          genomeId: `G${generation}-X${String(idx).padStart(2, '0')}`,
          origin: 'CROSSOVER',
          parentIds: [p1.genomeId, p2.genomeId],
          genes: childGenes,
        });
      } else {
        const parent = elites[Math.floor(rng.next() * elites.length)];
        candidates.push({
          genomeId: `G${generation}-M${String(idx).padStart(2, '0')}`,
          origin: 'MUTATION',
          parentIds: [parent.genomeId],
          genes: mutateGenes(parent.genes, config.mutationRate, rng),
        });
      }
    }
  }

  // Phase 1: run real ATLAS backtester + purged walk-forward + CSCV PBO + PSI + bootstrap on every genome
  const prelim = candidates.map((cand, i) => {
    const bt = runStrategyResearchExperiment({
      strategyId: cand.genomeId,
      strategyName: `DNA ${cand.genomeId} (${cand.origin})`,
      strategyType: config.strategyType,
      asset: config.asset,
      lookbackDays: cand.genes.lookbackDays,
      stopLossBps: cand.genes.stopLossBps,
      takeProfitBps: cand.genes.takeProfitBps,
      maxLeverage: cand.genes.maxLeverage,
      kellyMultiplier: cand.genes.kellyMultiplier,
      feeBps: config.feeBps ?? 3.5,
      slippageBps: config.slippageBps ?? 2.0,
      walkForwardSplitPct: config.walkForwardSplitPct,
      seed: config.seed + generation * 101 + i * 17,
      historicalBars: params.historicalBars,
      datasetId: params.datasetId,
      datasetSource: params.datasetSource,
      datasetChecksum: params.datasetChecksum,
      nowIso,
    });

    const returns = extractReturnsFromEquityCurve(bt.equityCurve);
    const totalBars = returns.length;
    const trainEndIndex = Math.max(10, Math.floor((totalBars * config.walkForwardSplitPct) / 100));

    const wfSplit = applyPurgedWalkForwardSplit({
      totalBars,
      trainEndIndex,
      testEndIndex: totalBars,
      purgeBars: config.purgeBars,
      embargoBars: config.embargoBars,
    });

    const isReturns = wfSplit.trainIndices.map((idx) => returns[idx]).filter(Number.isFinite);
    const oosReturns = wfSplit.testIndices.map((idx) => returns[idx]).filter(Number.isFinite);

    const pbo = computeCscvPbo(returns.length >= 24 ? returns : [...returns, ...returns], 8);
    const psiRes = computePsi(isReturns, oosReturns, 8);
    const boot = computeStationaryBlockBootstrapCi({
      returns: oosReturns.length >= 5 ? oosReturns : returns,
      expectedBlockLength: 5,
      resamplesB: 160,
      seed: config.seed + generation * 31 + i,
    });

    const moments = computeMoments(oosReturns.length >= 8 ? oosReturns : returns);
    // Native bar-level Sharpe estimate for DSR formula
    const nativeSharpeHat =
      oosReturns.length >= 4
        ? bt.walkForward.outOfSampleSharpe / Math.sqrt(Math.max(1, 252))
        : bt.metrics.sharpeRatio / Math.sqrt(Math.max(1, 252));

    return {
      cand,
      bt,
      wfSplit,
      returns,
      oosSampleLen: Math.max(12, oosReturns.length || returns.length),
      pbo,
      psiRes,
      boot,
      moments,
      nativeSharpeHat,
    };
  });

  // Update cumulative trial Sharpe history BEFORE computing DSR (strict anti-cherry-picking penalty!)
  const prevTrialSharpes = params.prevState?.allTrialSharpes ?? [];
  const newNativeSharpes = prelim.map((p) => p.nativeSharpeHat);
  const allTrialSharpes = [...prevTrialSharpes, ...newNativeSharpes].slice(-500);
  const cumulativeTrialsK = (params.prevState?.cumulativeTrialsK ?? 0) + prelim.length;

  const meanTrial = allTrialSharpes.reduce((a, b) => a + b, 0) / Math.max(1, allTrialSharpes.length);
  const trialSharpeVariance = Math.max(
    1e-4,
    allTrialSharpes.reduce((s, v) => s + (v - meanTrial) ** 2, 0) / Math.max(1, allTrialSharpes.length)
  );

  // Phase 2: evaluate DSR with cumulative K + all 6 strict gates
  let srStar0Max = 0;
  const genomes: EvaluatedGenome[] = prelim.map((p) => {
    const { srStar0, dsr } = computeDeflatedSharpeRatio({
      nativeSharpeHat: p.nativeSharpeHat,
      sampleCountT: p.oosSampleLen,
      skewness: p.moments.skewness,
      pearsonKurtosis: p.moments.kurtosis,
      trialSharpeVariance,
      effectiveIndependentTrialsK: cumulativeTrialsK,
    });
    if (srStar0 > srStar0Max) srStar0Max = srStar0;

    const wfPassed = p.bt.walkForward.walkForwardPassed && p.wfSplit.zeroOverlapVerified;
    const dsrPassed = dsr >= config.dsrMinThreshold;
    const pboPassed = p.pbo < config.pboMaxThreshold;
    const psiPassed = !p.psiRes.sufficientSample || p.psiRes.psi <= config.psiMaxThreshold;
    const bootPassed = p.boot.ciLower95 > -0.005;

    const causalDegraded =
      causalContext.status === 'DEGRADED' || causalContext.costRatio >= 0.35;
    const causalCaution =
      causalContext.status === 'INSUFFICIENT_SAMPLE' || causalContext.status === 'DRIFT_CAUTION';

    const gates: DnaGateEvaluation[] = [
      {
        gateId: 'G1_PURGED_WF',
        label: 'Purged Walk-Forward',
        status: wfPassed ? 'PASS' : 'FAIL',
        observed: `OOS SR ${p.bt.walkForward.outOfSampleSharpe.toFixed(2)} · Ret ${(p.bt.walkForward.oosRetentionRatio * 100).toFixed(0)}%`,
        threshold: 'OOS SR ≥ 0.75 · Ret ≥ 50% · 0 Overlap',
        detail: p.wfSplit.zeroOverlapVerified
          ? `Purged ${p.wfSplit.purgedIndices.length} & embargoed ${p.wfSplit.embargoedIndices.length} bars with zero overlap.`
          : 'Train/test overlap detected — look-ahead leakage risk.',
      },
      {
        gateId: 'G2_DSR_TRIAL_PENALTY',
        label: `DSR (K=${cumulativeTrialsK})`,
        status: dsrPassed ? 'PASS' : 'FAIL',
        observed: `${(dsr * 100).toFixed(1)}% (SR*₀ ${srStar0.toFixed(3)})`,
        threshold: `≥ ${(config.dsrMinThreshold * 100).toFixed(0)}%`,
        detail: `Multiple-testing penalty across ${cumulativeTrialsK} cumulative genome trials.`,
      },
      {
        gateId: 'G3_CSCV_PBO',
        label: 'CSCV PBO (Overfit)',
        status: pboPassed ? 'PASS' : 'FAIL',
        observed: `${(p.pbo * 100).toFixed(1)}%`,
        threshold: `< ${(config.pboMaxThreshold * 100).toFixed(0)}%`,
        detail: 'Combinatorially symmetric cross-validation probability of backtest overfitting.',
      },
      {
        gateId: 'G4_PSI_STABILITY',
        label: 'PSI Distribution Shift',
        status: psiPassed ? (p.psiRes.sufficientSample ? 'PASS' : 'CAUTION') : 'FAIL',
        observed: p.psiRes.sufficientSample ? `${p.psiRes.psi.toFixed(3)} (${p.psiRes.status})` : 'LOW SAMPLE',
        threshold: `≤ ${config.psiMaxThreshold.toFixed(2)}`,
        detail: 'Population Stability Index between in-sample and out-of-sample return distributions.',
      },
      {
        gateId: 'G5_BOOTSTRAP_EDGE',
        label: 'Block Bootstrap 95% CI',
        status: bootPassed ? 'PASS' : 'FAIL',
        observed: `[${(p.boot.ciLower95 * 100).toFixed(2)}%, ${(p.boot.ciUpper95 * 100).toFixed(2)}%]`,
        threshold: 'CI Lower > -0.50%',
        detail: 'Stationary block bootstrap lower tail bound under autocorrelation.',
      },
      {
        gateId: 'G6_CAUSAL_ALIGNMENT',
        label: 'Causal Scorecard Link',
        status: causalDegraded ? 'FAIL' : causalCaution ? 'CAUTION' : 'PASS',
        observed: `${causalContext.status} · c/R ${(causalContext.costRatio * 100).toFixed(1)}%`,
        threshold: 'Not DEGRADED · c/R < 35%',
        detail: `Live scorecard sample: ${causalContext.closedFillsCount}/${causalContext.requiredOosSample} closed fills, ECE ${causalContext.bestEce.toFixed(4)}.`,
      },
    ];

    const hardFails = gates.filter((g) => g.status === 'FAIL');
    const cautions = gates.filter((g) => g.status === 'CAUTION');
    const allHardGatesPassed = hardFails.length === 0;

    const verdict: EvaluatedGenome['verdict'] = !allHardGatesPassed
      ? 'REJECTED_GATE'
      : cautions.length > 0
      ? 'CAUTION_LOW_SAMPLE'
      : 'PASSED_SHADOW_GATE';

    // Probabilistic fitness strictly penalizes overfit, drift, and drawdown
    const rawOosTerm = clamp(p.bt.walkForward.outOfSampleSharpe / 2.5, -1, 1.5) * 30;
    const dsrTerm = dsr * 35;
    const pboTerm = (1 - p.pbo) * 20;
    const ddPenalty = clamp(p.bt.metrics.maxDrawdownPct / 30, 0, 1.2) * 18;
    const psiPenalty = p.psiRes.sufficientSample ? clamp(p.psiRes.psi / 0.4, 0, 1) * 12 : 3;
    const gateBonus = allHardGatesPassed ? 10 : 0;
    const probabilisticFitness = Number(
      (rawOosTerm + dsrTerm + pboTerm - ddPenalty - psiPenalty + gateBonus).toFixed(2)
    );

    const fingerprintSha256 = computeGenomeFingerprint(config.strategyType, config.asset, p.cand.genes);

    return {
      genomeId: p.cand.genomeId,
      fingerprintSha256,
      generation,
      origin: p.cand.origin,
      parentIds: p.cand.parentIds,
      strategyType: config.strategyType,
      asset: config.asset,
      genes: p.cand.genes,
      dataSource: p.bt.provenance.dataSource,
      barCount: p.bt.provenance.barCount,
      metrics: {
        inSampleSharpe: Number(p.bt.walkForward.inSampleSharpe.toFixed(2)),
        outOfSampleSharpe: Number(p.bt.walkForward.outOfSampleSharpe.toFixed(2)),
        oosRetentionRatio: Number(p.bt.walkForward.oosRetentionRatio.toFixed(2)),
        maxDrawdownPct: Number(p.bt.metrics.maxDrawdownPct.toFixed(2)),
        totalReturnPct: Number(p.bt.metrics.totalReturnPct.toFixed(2)),
        profitFactor: Number((p.bt.metrics.profitFactor ?? 0).toFixed(2)),
        winRatePct: Number(p.bt.metrics.winRatePct.toFixed(1)),
        tradeCount: p.bt.metrics.totalTrades,
        dsrProbability: Number(dsr.toFixed(4)),
        srStar0Benchmark: Number(srStar0.toFixed(4)),
        cscvPbo: Number(p.pbo.toFixed(4)),
        psiIsToOos: Number(p.psiRes.psi.toFixed(4)),
        psiStatus: p.psiRes.status,
        bootstrapMeanReturn: Number(p.boot.meanReturn.toFixed(5)),
        bootstrapCiLower95: Number(p.boot.ciLower95.toFixed(5)),
        bootstrapCiUpper95: Number(p.boot.ciUpper95.toFixed(5)),
        purgedBarsCount: p.wfSplit.purgedIndices.length,
        embargoBarsCount: p.wfSplit.embargoedIndices.length,
        zeroOverlapVerified: p.wfSplit.zeroOverlapVerified,
        probabilisticFitness,
      },
      gates,
      allHardGatesPassed,
      verdict,
      rejectionSummary: hardFails.map((g) => `${g.label}: ${g.observed}`),
      governanceLock: {
        scope: 'SHADOW_RESEARCH_ONLY',
        livePromotionBlocked: true,
        riskGuardianRequired: true,
        liveTradingLocked: true,
      },
    };
  });

  genomes.sort((a, b) => b.metrics.probabilisticFitness - a.metrics.probabilisticFitness);
  const fitnesses = genomes.map((g) => g.metrics.probabilisticFitness).sort((a, b) => a - b);
  const genChampion = genomes[0];

  const genSummary: GenerationSummary = {
    generation,
    timestampIso: nowIso,
    cumulativeTrialsK,
    trialSharpeVariance: Number(trialSharpeVariance.toFixed(6)),
    srStar0Benchmark: Number(srStar0Max.toFixed(4)),
    bestFitness: genChampion.metrics.probabilisticFitness,
    medianFitness: fitnesses[Math.floor(fitnesses.length / 2)] ?? 0,
    worstFitness: fitnesses[0] ?? 0,
    bestOosSharpe: Math.max(...genomes.map((g) => g.metrics.outOfSampleSharpe)),
    bestDsr: Math.max(...genomes.map((g) => g.metrics.dsrProbability)),
    bestPbo: Math.min(...genomes.map((g) => g.metrics.cscvPbo)),
    passedCount: genomes.filter((g) => g.verdict === 'PASSED_SHADOW_GATE').length,
    cautionCount: genomes.filter((g) => g.verdict === 'CAUTION_LOW_SAMPLE').length,
    rejectedCount: genomes.filter((g) => g.verdict === 'REJECTED_GATE').length,
    populationSize: genomes.length,
    championGenomeId: genChampion.genomeId,
    genomes,
  };

  const generations = [...(params.prevState?.generations ?? []), genSummary].slice(-20);
  const prevChampion = params.prevState?.champion;
  const champion =
    !prevChampion || genChampion.metrics.probabilisticFitness >= prevChampion.metrics.probabilisticFitness
      ? genChampion
      : prevChampion;

  return {
    schemaVersion: 'dna-evo-1.0',
    shadowOnlyLocked: true,
    liveTradingLocked: true,
    config,
    dataSourceLabel: genChampion.dataSource,
    datasetId: params.datasetId ?? params.prevState?.datasetId ?? 'SYNTHETIC_SANDBOX',
    causalContext,
    cumulativeTrialsK,
    allTrialSharpes,
    generations,
    champion,
    updatedAtIso: nowIso,
  };
}
