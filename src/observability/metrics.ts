export interface AtlasMetricsSnapshot {
  httpRequestsTotal: number;
  http5xxTotal: number;
  autopilotCyclesTotal: number;
  autopilotBuysTotal: number;
  autopilotSellsTotal: number;
  autopilotSignalExitsTotal: number;
  aaciSupervisorSweepsTotal: number;
  aaciAiBriefingsTotal: number;
  aaciAnomaliesDetectedTotal: number;
  lastSupervisorSweepMs: number;
  lastAutopilotCycleMs: number;
  updatedAtUtc: string;
}

class AtlasMetricsRegistry {
  private state: Omit<AtlasMetricsSnapshot, 'updatedAtUtc'> = {
    httpRequestsTotal: 0,
    http5xxTotal: 0,
    autopilotCyclesTotal: 0,
    autopilotBuysTotal: 0,
    autopilotSellsTotal: 0,
    autopilotSignalExitsTotal: 0,
    aaciSupervisorSweepsTotal: 0,
    aaciAiBriefingsTotal: 0,
    aaciAnomaliesDetectedTotal: 0,
    lastSupervisorSweepMs: 0,
    lastAutopilotCycleMs: 0,
  };

  inc(key: keyof Omit<AtlasMetricsSnapshot, 'updatedAtUtc' | 'lastSupervisorSweepMs' | 'lastAutopilotCycleMs'>, delta = 1): void {
    this.state[key] += delta;
  }

  observeDuration(key: 'lastSupervisorSweepMs' | 'lastAutopilotCycleMs', durationMs: number): void {
    this.state[key] = Number(Math.max(0, durationMs).toFixed(3));
  }

  snapshot(): AtlasMetricsSnapshot {
    return {
      ...this.state,
      updatedAtUtc: new Date().toISOString(),
    };
  }

  toPrometheusText(extraGauges: Record<string, number> = {}): string {
    const snap = this.snapshot();
    const lines: string[] = [
      '# HELP atlas_http_requests_total Total HTTP requests handled by ATLAS control plane.',
      '# TYPE atlas_http_requests_total counter',
      `atlas_http_requests_total ${snap.httpRequestsTotal}`,
      '# HELP atlas_http_5xx_total Total HTTP 5xx responses returned by ATLAS control plane.',
      '# TYPE atlas_http_5xx_total counter',
      `atlas_http_5xx_total ${snap.http5xxTotal}`,
      '# HELP atlas_autopilot_cycles_total Total autonomous autopilot cycles evaluated.',
      '# TYPE atlas_autopilot_cycles_total counter',
      `atlas_autopilot_cycles_total ${snap.autopilotCyclesTotal}`,
      '# HELP atlas_autopilot_buys_total Total autonomous BUY executions submitted.',
      '# TYPE atlas_autopilot_buys_total counter',
      `atlas_autopilot_buys_total ${snap.autopilotBuysTotal}`,
      '# HELP atlas_autopilot_sells_total Total autonomous SELL executions submitted.',
      '# TYPE atlas_autopilot_sells_total counter',
      `atlas_autopilot_sells_total ${snap.autopilotSellsTotal}`,
      '# HELP atlas_autopilot_signal_exits_total Total autonomous signal-driven exits executed.',
      '# TYPE atlas_autopilot_signal_exits_total counter',
      `atlas_autopilot_signal_exits_total ${snap.autopilotSignalExitsTotal}`,
      '# HELP atlas_aaci_supervisor_sweeps_total Total AACI continuous supervisor sweeps.',
      '# TYPE atlas_aaci_supervisor_sweeps_total counter',
      `atlas_aaci_supervisor_sweeps_total ${snap.aaciSupervisorSweepsTotal}`,
      '# HELP atlas_aaci_ai_briefings_total Total AACI supervisory AI briefings generated.',
      '# TYPE atlas_aaci_ai_briefings_total counter',
      `atlas_aaci_ai_briefings_total ${snap.aaciAiBriefingsTotal}`,
      '# HELP atlas_aaci_anomalies_detected_total Total anomalies detected across supervisor sweeps.',
      '# TYPE atlas_aaci_anomalies_detected_total counter',
      `atlas_aaci_anomalies_detected_total ${snap.aaciAnomaliesDetectedTotal}`,
      '# HELP atlas_last_supervisor_sweep_ms Duration of the latest AACI supervisor sweep in milliseconds.',
      '# TYPE atlas_last_supervisor_sweep_ms gauge',
      `atlas_last_supervisor_sweep_ms ${snap.lastSupervisorSweepMs}`,
      '# HELP atlas_last_autopilot_cycle_ms Duration of the latest autopilot cycle in milliseconds.',
      '# TYPE atlas_last_autopilot_cycle_ms gauge',
      `atlas_last_autopilot_cycle_ms ${snap.lastAutopilotCycleMs}`,
    ];

    for (const [rawKey, value] of Object.entries(extraGauges)) {
      if (!Number.isFinite(value)) continue;
      const metricName = rawKey.replace(/[^a-zA-Z0-9_:]/g, '_');
      lines.push(`# TYPE ${metricName} gauge`);
      lines.push(`${metricName} ${value}`);
    }

    return `${lines.join('\n')}\n`;
  }
}

export const atlasMetrics = new AtlasMetricsRegistry();
