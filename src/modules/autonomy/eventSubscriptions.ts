import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';
import { evaluateAndEnforceCloudWatchdog } from '../../server/services/cloudAutonomyService.ts';

export function registerAutonomyEventSubscriptions(runtime: AtlasRuntime) {
  return {
    onDailyLossOrDriftEvent: () => evaluateAndEnforceCloudWatchdog(runtime),
  };
}
