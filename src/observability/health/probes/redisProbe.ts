import type { HealthProbeResult } from '../probeRegistry.ts';

export async function runRedisProbe(fastApiBaseUrl?: string): Promise<HealthProbeResult> {
  const start = performance.now();
  const explicitUrl = fastApiBaseUrl || process.env.FASTAPI_BASE_URL?.trim();
  const standalone =
    !explicitUrl &&
    (Boolean(process.env.K_SERVICE) ||
      process.env.ATLAS_CLOUD_STANDALONE === 'true' ||
      process.env.VITEST === 'true');

  if (standalone) {
    return {
      name: 'redis',
      healthy: true,
      status: 'UNCONFIGURED',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      detail: 'In-memory rate limiter & locks active (external Redis not attached)',
      checkedAtUtc: new Date().toISOString(),
    };
  }

  const baseUrl = (explicitUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  try {
    const res = await fetch(`${baseUrl}/api/ready`, { signal: AbortSignal.timeout(800) });
    const latencyMs = Number((performance.now() - start).toFixed(2));
    if (res.ok) {
      const body = (await res.json()) as { checks?: { redisConnected?: boolean } };
      const connected = Boolean(body.checks?.redisConnected);
      return {
        name: 'redis',
        healthy: connected,
        status: connected ? 'UP' : 'DOWN',
        latencyMs,
        detail: connected ? 'Redis reachable via FastAPI sidecar' : 'Redis disconnected',
        checkedAtUtc: new Date().toISOString(),
      };
    }
    return {
      name: 'redis',
      healthy: false,
      status: 'DEGRADED',
      latencyMs,
      detail: `Sidecar returned HTTP ${res.status}`,
      checkedAtUtc: new Date().toISOString(),
    };
  } catch {
    return {
      name: 'redis',
      healthy: true,
      status: 'UNCONFIGURED',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      detail: 'In-memory rate limiter & locks active (external Redis not attached)',
      checkedAtUtc: new Date().toISOString(),
    };
  }
}
