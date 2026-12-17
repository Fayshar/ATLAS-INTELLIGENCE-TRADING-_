import type { AtlasDependencyContainer } from './dependencyContainer.ts';
import type { StartedWorkers } from './startupSequence.ts';

export function runShutdownSequence(
  container: AtlasDependencyContainer,
  workers: StartedWorkers | null
): void {
  const handles = [
    workers?.systemHealthWorker,
    workers?.outboxRelayWorker,
    workers?.marketLoopWorker,
    workers?.fundamentalPollWorker,
  ];
  for (const handle of handles) {
    if (handle) {
      try {
        handle.stop();
      } catch {
        // Best-effort worker stop during shutdown
      }
    }
  }
  container.workers = null;
  try {
    container.runtime.persistServerState();
  } catch {
    // Best-effort state flush during shutdown
  }
}
