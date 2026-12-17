import type { HealthProbeResult } from '../probeRegistry.ts';

export function runBrokerProbe(summary: {
  connectedCount: number;
  totalCount: number;
  openDriftCount: number;
}): HealthProbeResult {
  const degraded = summary.openDriftCount > 0 || summary.connectedCount === 0;
  return {
    name: 'brokers',
    healthy: !degraded,
    status: degraded ? 'DEGRADED' : 'UP',
    latencyMs: 0.1,
    detail: `connected=${summary.connectedCount}/${summary.totalCount}, openDrift=${summary.openDriftCount}`,
    checkedAtUtc: new Date().toISOString(),
  };
}
