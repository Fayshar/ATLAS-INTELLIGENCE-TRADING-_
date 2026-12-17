import { createAutonomyModule } from '../modules/autonomy/index.ts';
import { createIntelligenceModule } from '../modules/intelligence/index.ts';
import type { AtlasRuntime } from '../server/state/atlasRuntime.ts';

export interface AtlasModuleRegistry {
  autonomy: ReturnType<typeof createAutonomyModule>;
  intelligence: ReturnType<typeof createIntelligenceModule>;
}

export function createModuleRegistry(runtime: AtlasRuntime): AtlasModuleRegistry {
  return {
    autonomy: createAutonomyModule(runtime),
    intelligence: createIntelligenceModule(runtime),
  };
}
