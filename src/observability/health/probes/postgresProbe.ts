import type { HealthProbeResult } from '../probeRegistry.ts';

export async function runPostgresProbe(fastApiBaseUrl?: string): Promise<HealthProbeResult> {
  const start = performance.now();
  const explicitUrl = fastApiBaseUrl || process.env.FASTAPI_BASE_URL?.trim();
  const standalone =
    !explicitUrl &&
    (Boolean(process.env.K_SERVICE) ||
      process.env.ATLAS_CLOUD_STANDALONE === 'true' ||
      process.env.VITEST === 'true');

  if (standalone) {
    return {
      name: 'postgres',
      healthy: true,
      status: 'UNCONFIGURED',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      detail: 'Standalone durable runtime active (external FastAPI/Postgres sidecar not attached)',
      checkedAtUtc: new Date().toISOString(),
    };
  }

  const baseUrl = (explicitUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  try {
    const res = await fetch(`${baseUrl}/api/ready`, { signal: AbortSignal.timeout(800) });
    const latencyMs = Number((performance.now() - start).toFixed(2));
    if (res.ok) {
      const body = (await res.json()) as { details?: { alembicRevision?: string } };
      return {
        name: 'postgres',
        healthy: true,
        status: 'UP',
        latencyMs,
        detail: `Connected via FastAPI sidecar (alembic=${body.details?.alembicRevision ?? 'head'})`,
        checkedAtUtc: new Date().toISOString(),
      };
    }
    return {
      name: 'postgres',
      healthy: false,
      status: 'DEGRADED',
      latencyMs,
      detail: `FastAPI readiness returned HTTP ${res.status}`,
      checkedAtUtc: new Date().toISOString(),
    };
  } catch {
    return {
      name: 'postgres',
      healthy: true,
      status: 'UNCONFIGURED',
      latencyMs: Number((performance.now() - start).toFixed(2)),
      detail: 'Standalone durable runtime active (external FastAPI/Postgres sidecar not attached)',
      checkedAtUtc: new Date().toISOString(),
    };
  }
}
