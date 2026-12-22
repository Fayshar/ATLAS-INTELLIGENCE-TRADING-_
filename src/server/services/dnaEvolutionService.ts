// Shadow-Only Probabilistic DNA Evolution Backend Service
// Strictly isolated from live trading & strategy promotion.
// Grounds evaluations in real persisted historical OHLCV datasets when available
// and pulls live CausalDecisionScorecard calibration context on every step.

import type { Strategy } from '../../types/atlas';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';
import { buildCausalDecisionScorecard } from './causalScorecardService.ts';
import {
  DEFAULT_CAUSAL_CONTEXT,
  runDnaEvolutionGeneration,
  type DnaCausalContext,
  type DnaEvolutionConfig,
  type DnaEvolutionLabState,
} from '../../domain/probabilisticDnaEvolution.ts';

// Process-scoped shadow research state (never touches live strategy configs or OMS)
const evolutionLabByRuntime = new WeakMap<AtlasRuntime, DnaEvolutionLabState | null>();

function readLiveCausalContext(runtime: AtlasRuntime): DnaCausalContext {
  try {
    const scorecard = buildCausalDecisionScorecard(runtime);
    return {
      status: scorecard.calibration.status,
      bestEce: scorecard.calibration.bestEce,
      maxPsi: scorecard.calibration.maxPsi,
      costRatio: scorecard.calibration.costRatio,
      closedFillsCount: scorecard.calibration.closedFillsCount,
      requiredOosSample: scorecard.calibration.requiredOosSample,
    };
  } catch {
    return DEFAULT_CAUSAL_CONTEXT;
  }
}

export function getDnaEvolutionLabState(runtime: AtlasRuntime): {
  state: DnaEvolutionLabState | null;
  causalContext: DnaCausalContext;
  availableDatasetSymbols: string[];
  shadowOnlyLocked: true;
  liveTradingLocked: true;
} {
  const state = evolutionLabByRuntime.get(runtime) ?? null;
  const causalContext = readLiveCausalContext(runtime);
  const availableDatasetSymbols = Object.keys(runtime.strategyResearchState.datasets ?? {});
  return {
    state,
    causalContext,
    availableDatasetSymbols,
    shadowOnlyLocked: true,
    liveTradingLocked: true,
  };
}

export function stepDnaEvolutionLab(
  runtime: AtlasRuntime,
  params: {
    steps?: number;
    asset?: string;
    strategyType?: Strategy['type'];
    populationSize?: number;
    mutationRate?: number;
    dsrMinThreshold?: number;
    pboMaxThreshold?: number;
    seed?: number;
    resetIfConfigChanged?: boolean;
  }
): {
  state: DnaEvolutionLabState;
  stepsRun: number;
  usedHistoricalDataset: boolean;
} {
  const steps = Math.max(1, Math.min(3, Math.round(params.steps ?? 1)));
  let prevState = evolutionLabByRuntime.get(runtime) ?? null;

  const targetAsset =
    typeof params.asset === 'string' && params.asset.trim()
      ? params.asset.trim().toUpperCase()
      : prevState?.config.asset ?? 'BTC/USD';

  const validTypes: Strategy['type'][] = [
    'STAT_ARB',
    'MARKET_MAKING',
    'VOL_ARB',
    'MOMENTUM',
    'PREDICTION_ARB',
  ];
  const targetType: Strategy['type'] =
    params.strategyType && validTypes.includes(params.strategyType)
      ? params.strategyType
      : prevState?.config.strategyType ?? 'MOMENTUM';

  if (
    params.resetIfConfigChanged &&
    prevState &&
    (prevState.config.asset.toUpperCase() !== targetAsset ||
      prevState.config.strategyType !== targetType)
  ) {
    prevState = null;
  }

  const persistedDs =
    runtime.strategyResearchState.datasets[targetAsset] ??
    runtime.strategyResearchState.datasets[params.asset ?? ''];

  const causalContext = readLiveCausalContext(runtime);
  const configOverrides: Partial<DnaEvolutionConfig> = {
    asset: targetAsset,
    strategyType: targetType,
    ...(typeof params.populationSize === 'number' ? { populationSize: params.populationSize } : {}),
    ...(typeof params.mutationRate === 'number' ? { mutationRate: params.mutationRate } : {}),
    ...(typeof params.dsrMinThreshold === 'number' ? { dsrMinThreshold: params.dsrMinThreshold } : {}),
    ...(typeof params.pboMaxThreshold === 'number' ? { pboMaxThreshold: params.pboMaxThreshold } : {}),
    ...(typeof params.seed === 'number' ? { seed: params.seed } : {}),
  };

  let current = prevState;
  for (let i = 0; i < steps; i++) {
    current = runDnaEvolutionGeneration({
      prevState: current,
      configOverrides: i === 0 ? configOverrides : undefined,
      historicalBars: persistedDs?.bars,
      datasetId: persistedDs?.datasetId,
      datasetSource: persistedDs?.source,
      datasetChecksum: persistedDs?.checksum,
      causalContext,
      nowIso: new Date().toISOString(),
    });
  }

  evolutionLabByRuntime.set(runtime, current!);
  return {
    state: current!,
    stepsRun: steps,
    usedHistoricalDataset: Boolean(persistedDs?.bars && persistedDs.bars.length > 0),
  };
}

export function resetDnaEvolutionLab(runtime: AtlasRuntime): void {
  evolutionLabByRuntime.set(runtime, null);
}
