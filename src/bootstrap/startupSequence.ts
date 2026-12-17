import { startManagedFundamentalPollWorker } from '../server/workers/fundamentalPollWorker.ts';
import { startManagedMarketLoopWorker } from '../server/workers/marketLoopWorker.ts';
import { startManagedOutboxRelayWorker } from '../server/workers/outboxRelayWorker.ts';
import { startSystemHealthWorker } from '../workers/systemHealthWorker.ts';
import type { AtlasDependencyContainer, AtlasWorkerSuite } from './dependencyContainer.ts';
import { registerDefaultReadinessProbes } from './readinessChecks.ts';

export type StartedWorkers = AtlasWorkerSuite;

export function runStartupSequence(
  container: AtlasDependencyContainer,
  options: { startBackgroundWorkers?: boolean; startMarketWorkers?: boolean } = {}
): StartedWorkers | null {
  registerDefaultReadinessProbes(container.runtime);

  if (options.startBackgroundWorkers === false) {
    container.workers = null;
    return null;
  }

  const systemHealthWorker = startSystemHealthWorker(container.runtime);
  const outboxRelayWorker = startManagedOutboxRelayWorker(container.runtime);
  const marketLoopWorker = options.startMarketWorkers
    ? startManagedMarketLoopWorker(container.runtime)
    : null;
  const fundamentalPollWorker = options.startMarketWorkers
    ? startManagedFundamentalPollWorker(container.runtime)
    : null;

  const workers: StartedWorkers = {
    systemHealthWorker,
    outboxRelayWorker,
    marketLoopWorker,
    fundamentalPollWorker,
  };
  container.workers = workers;
  return workers;
}
