import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';
import { createIntelligenceAdapters } from './adapters.ts';
import { registerIntelligenceEventSubscriptions } from './eventSubscriptions.ts';
import { bindIntelligenceUseCases } from './useCaseBindings.ts';

export function createIntelligenceModule(runtime: AtlasRuntime) {
  const adapters = createIntelligenceAdapters(runtime);
  const subscriptions = registerIntelligenceEventSubscriptions(runtime);
  const useCases = bindIntelligenceUseCases(runtime);

  return {
    moduleId: 'intelligence' as const,
    adapters,
    subscriptions,
    useCases,
  };
}

export * from './adapters.ts';
export * from './eventSubscriptions.ts';
export * from './useCaseBindings.ts';
