import { verifyAuditChain } from '../domain/auditChain.ts';
import {
  ProbeRegistry,
  createProbeRegistry,
  probeRegistry,
} from '../observability/health/probeRegistry.ts';
import { runBrokerProbe } from '../observability/health/probes/brokerProbe.ts';
import { runOutboxProbe } from '../observability/health/probes/outboxProbe.ts';
import { runPostgresProbe } from '../observability/health/probes/postgresProbe.ts';
import { runRedisProbe } from '../observability/health/probes/redisProbe.ts';
import type { AtlasRuntime } from '../server/state/atlasRuntime.ts';

const probeRegistriesByRuntime = new WeakMap<AtlasRuntime, ProbeRegistry>();

export function getProbeRegistryForRuntime(runtime: AtlasRuntime): ProbeRegistry {
  let registry = probeRegistriesByRuntime.get(runtime);
  if (!registry) {
    registry = createProbeRegistry();
    probeRegistriesByRuntime.set(runtime, registry);
  }
  return registry;
}

function populateRegistryForRuntime(registry: ProbeRegistry, runtime: AtlasRuntime): void {
  registry.register('postgres', () => runPostgresProbe());
  registry.register('redis', () => runRedisProbe());
  registry.register('outbox', () =>
    runOutboxProbe({
      pending: runtime.outboxEvents.filter((e) => e.status === 'PENDING').length,
      deadLetter: runtime.outboxEvents.filter((e) => e.status === 'DEAD_LETTER').length,
    })
  );
  registry.register('brokers', () => {
    const overview = runtime.getBrokerOverviewPayload();
    return runBrokerProbe({
      connectedCount: overview.summary.connectedCount,
      totalCount: overview.adapters.length,
      openDriftCount: overview.summary.openDriftCount,
    });
  });
  registry.register('auditChain', () => {
    const start = performance.now();
    const check = verifyAuditChain(runtime.auditLedger);
    return {
      name: 'auditChain',
      healthy: check.valid,
      status: check.valid ? 'UP' : 'DOWN',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      detail: check.valid
        ? `verifiedCount=${check.checkedCount}`
        : `brokenAtId=${check.brokenAtId ?? 'unknown'}`,
      checkedAtUtc: new Date().toISOString(),
    };
  });
  registry.register('runtimeCore', () => {
    const riskReady = Boolean(runtime.paperTradingState?.limits);
    const marketReady =
      Array.isArray(runtime.marketInfraState?.assets) &&
      runtime.marketInfraState.assets.length > 0;
    const healthy = Boolean(runtime.durableStore) && riskReady && marketReady;
    return {
      name: 'runtimeCore',
      healthy,
      status: healthy ? 'UP' : 'DEGRADED',
      latencyMs: 0.1,
      detail: `durable=${Boolean(runtime.durableStore)}, risk=${riskReady}, marketAssets=${runtime.marketInfraState?.assets?.length ?? 0}`,
      checkedAtUtc: new Date().toISOString(),
    };
  });
}

export function registerDefaultReadinessProbes(runtime: AtlasRuntime): ProbeRegistry {
  const scopedRegistry = getProbeRegistryForRuntime(runtime);
  populateRegistryForRuntime(scopedRegistry, runtime);
  populateRegistryForRuntime(probeRegistry, runtime);
  return scopedRegistry;
}

export async function runReadinessChecks(runtime?: AtlasRuntime) {
  if (runtime) {
    const scoped = probeRegistriesByRuntime.get(runtime) ?? registerDefaultReadinessProbes(runtime);
    return scoped.runAll();
  }
  return probeRegistry.runAll();
}
