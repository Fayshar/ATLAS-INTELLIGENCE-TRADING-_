import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';
import { createAutonomyAdapters } from './adapters.ts';
import { registerAutonomyEventSubscriptions } from './eventSubscriptions.ts';
import { bindAutonomyUseCases } from './useCaseBindings.ts';

export function createAutonomyModule(runtime: AtlasRuntime) {
  const adapters = createAutonomyAdapters(runtime);
  const subscriptions = registerAutonomyEventSubscriptions(runtime);
  const useCases = bindAutonomyUseCases(runtime);

  return {
    moduleId: 'autonomy' as const,
    adapters,
    subscriptions,
    useCases,
  };
}

export * from './adapters.ts';
export * from './eventSubscriptions.ts';
export * from './useCaseBindings.ts';
