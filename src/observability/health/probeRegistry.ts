export interface HealthProbeResult {
  name: string;
  healthy: boolean;
  status: 'UP' | 'DEGRADED' | 'DOWN' | 'UNCONFIGURED';
  latencyMs: number;
  detail: string;
  checkedAtUtc: string;
}

export type HealthProbeFn = () => Promise<HealthProbeResult> | HealthProbeResult;

export class ProbeRegistry {
  private readonly probes = new Map<string, HealthProbeFn>();

  register(name: string, probe: HealthProbeFn): void {
    this.probes.set(name, probe);
  }

  unregister(name: string): boolean {
    return this.probes.delete(name);
  }

  clear(): void {
    this.probes.clear();
  }

  getNames(): string[] {
    return Array.from(this.probes.keys());
  }

  async runAll(): Promise<{ overallHealthy: boolean; probes: HealthProbeResult[] }> {
    const entries = Array.from(this.probes.entries());
    const results = await Promise.all(
      entries.map(async ([name, fn]): Promise<HealthProbeResult> => {
        const start = performance.now();
        try {
          return await fn();
        } catch (err) {
          return {
            name,
            healthy: false,
            status: 'DOWN',
            latencyMs: Number((performance.now() - start).toFixed(2)),
            detail: err instanceof Error ? err.message : String(err),
            checkedAtUtc: new Date().toISOString(),
          };
        }
      })
    );
    return {
      overallHealthy: results.every((r) => r.healthy || r.status === 'UNCONFIGURED'),
      probes: results,
    };
  }
}

export function createProbeRegistry(): ProbeRegistry {
  return new ProbeRegistry();
}

export const probeRegistry = new ProbeRegistry();
