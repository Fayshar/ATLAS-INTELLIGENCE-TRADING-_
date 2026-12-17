import { createAtlasApp } from '../server/app.ts';
import type { AtlasRuntimeOptions } from '../server/state/atlasRuntime.ts';
import { createDependencyContainer, type AtlasDependencyContainer } from './dependencyContainer.ts';
import { runShutdownSequence } from './shutdownSequence.ts';
import { runStartupSequence, type StartedWorkers } from './startupSequence.ts';

export interface BootstrappedAtlasApplication {
  container: AtlasDependencyContainer;
  workers: StartedWorkers | null;
  shutdown: () => void;
}

export function bootstrapAtlasBackend(
  options: AtlasRuntimeOptions & {
    startBackgroundWorkers?: boolean;
    startMarketWorkers?: boolean;
  }
): BootstrappedAtlasApplication {
  const { app, runtime } = createAtlasApp(options);
  const container = createDependencyContainer({ app, runtime });
  const workers = runStartupSequence(container, {
    startBackgroundWorkers: options.startBackgroundWorkers,
    startMarketWorkers: options.startMarketWorkers,
  });

  return {
    container,
    workers,
    shutdown: () => runShutdownSequence(container, workers),
  };
}
