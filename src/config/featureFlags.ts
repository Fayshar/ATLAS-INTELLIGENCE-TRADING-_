import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface FeatureFlagDefaults {
  readonly CIRCUIT_BREAKER_ENFORCED: boolean;
  readonly AI_ASSISTED_EXECUTION: boolean;
  readonly HFT_LOW_LATENCY_GATEWAY: boolean;
  readonly DARK_POOL_ROUTING: boolean;
  readonly LEDGER_REALTIME_RECONCILIATION: boolean;
  readonly TIMESCALEDB_AUTO_COMPACTION: boolean;
  readonly AACI_CONTINUOUS_SUPERVISOR: boolean;
  readonly AUTONOMOUS_SIGNAL_EXIT_ENABLED: boolean;
}

export const DEFAULT_RUNTIME_FEATURE_FLAGS = deepFreeze<FeatureFlagDefaults>({
  CIRCUIT_BREAKER_ENFORCED: true,
  AI_ASSISTED_EXECUTION: true,
  HFT_LOW_LATENCY_GATEWAY: true,
  DARK_POOL_ROUTING: false,
  LEDGER_REALTIME_RECONCILIATION: true,
  TIMESCALEDB_AUTO_COMPACTION: true,
  AACI_CONTINUOUS_SUPERVISOR: true,
  AUTONOMOUS_SIGNAL_EXIT_ENABLED: true,
});

export type FeatureFlagMap = FeatureFlagDefaults;
export type FeatureFlagKey = keyof FeatureFlagDefaults;
export const featureFlagsConfig = DEFAULT_RUNTIME_FEATURE_FLAGS;
