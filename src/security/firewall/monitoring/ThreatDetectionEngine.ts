import type { SecurityEventInput, SecurityEventRecord } from '../core/types.ts';
import type { SecurityEventCollector } from './SecurityEventCollector.ts';

export class ThreatDetectionEngine {
  private healthy = true;
  private baselineEvaluations = 0;

  constructor(private readonly collector: SecurityEventCollector) {}

  public isHealthy(): boolean {
    return this.healthy;
  }

  public setHealthy(next: boolean): void {
    this.healthy = next;
  }

  public ingestEvent(input: SecurityEventInput): SecurityEventRecord | null {
    if (!this.healthy) {
      return null;
    }
    this.baselineEvaluations += 1;
    return this.collector.collect(input);
  }

  public getMetrics() {
    return {
      healthy: this.healthy,
      baselineEvaluations: this.baselineEvaluations,
      totalThreatsDetected: this.collector.getTotalCount(),
      byCategory: this.collector.getCountsByCategory(),
    };
  }
}
