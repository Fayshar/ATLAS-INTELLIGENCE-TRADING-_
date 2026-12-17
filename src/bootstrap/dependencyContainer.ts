import type express from 'express';
import type { AtlasConfigBundle } from '../config/index.ts';
import type { AtlasRuntime } from '../server/state/atlasRuntime.ts';
import type { ManagedWorkerHandle } from '../workers/workerRuntime.ts';
import { FeatureFlagLoader } from './featureFlagLoader.ts';
import { createModuleRegistry, type AtlasModuleRegistry } from './moduleRegistry.ts';
import { runReadinessChecks } from './readinessChecks.ts';
import { loadRuntimeConfiguration } from './runtimeConfiguration.ts';

export interface AtlasWorkerSuite {
  systemHealthWorker: ManagedWorkerHandle;
  outboxRelayWorker: ManagedWorkerHandle;
  marketLoopWorker: ManagedWorkerHandle | null;
  fundamentalPollWorker: ManagedWorkerHandle | null;
}

export interface AtlasDependencyContainer {
  config: AtlasConfigBundle;
  featureFlags: FeatureFlagLoader;
  runtime: AtlasRuntime;
  app: express.Express;
  modules: AtlasModuleRegistry;
  workers: AtlasWorkerSuite | null;
  runReadinessChecks: () => ReturnType<typeof runReadinessChecks>;
}

export function createDependencyContainer(params: {
  app: express.Express;
  runtime: AtlasRuntime;
}): AtlasDependencyContainer {
  const config = loadRuntimeConfiguration();
  const featureFlags = new FeatureFlagLoader();
  const modules = createModuleRegistry(params.runtime);

  const container: AtlasDependencyContainer = {
    config,
    featureFlags,
    runtime: params.runtime,
    app: params.app,
    modules,
    workers: null,
    runReadinessChecks: () => runReadinessChecks(params.runtime),
  };

  params.app.locals.atlasContainer = container;
  return container;
}
