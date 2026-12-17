import type { HealthProbeResult } from '../probeRegistry.ts';

export function runOutboxProbe(stats: { pending: number; deadLetter: number }): HealthProbeResult {
  const healthy = stats.deadLetter === 0;
  return {
    name: 'outbox',
    healthy,
    status: stats.deadLetter > 0 ? 'DEGRADED' : 'UP',
    latencyMs: 0.1,
    detail: `pending=${stats.pending}, deadLetter=${stats.deadLetter}`,
    checkedAtUtc: new Date().toISOString(),
  };
}
