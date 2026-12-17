import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface RiskHardLimitsConfig {
  readonly singleTicketLimitUsd: number;
  readonly maxGrossLeverage: number;
  readonly var99LimitUsd: number;
  readonly dailyLossLimitUsd: number;
  readonly maxConcentrationPct: number;
  readonly maxFrictionCostRatio: number;
  readonly minAtrStopMultiple: number;
  readonly maxFeaturePsi: number;
  readonly maxEceCalibration: number;
}

export const riskConfig = deepFreeze<RiskHardLimitsConfig>({
  singleTicketLimitUsd: 250_000,
  maxGrossLeverage: 4.0,
  var99LimitUsd: 75_000,
  dailyLossLimitUsd: 50_000,
  maxConcentrationPct: 35,
  maxFrictionCostRatio: 0.1,
  minAtrStopMultiple: 1.2,
  maxFeaturePsi: 0.25,
  maxEceCalibration: 0.08,
});
