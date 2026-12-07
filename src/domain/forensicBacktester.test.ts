import { describe, expect, it } from 'vitest';
import {
  assertCausalBarAccess,
  runForensic15ScenarioSuite,
} from './forensicBacktester.ts';

describe('ATLAS V2.0 Forensic Backtesting Integrity & 15-Scenario Verification Suite', () => {
  it('passes all 15 forensic scenarios and closes DEF-001 through DEF-006', () => {
    const report = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    expect(report.totalScenarios).toBe(15);
    expect(report.failedCount).toBe(0);
    expect(report.passedCount).toBe(15);
    expect(report.allPassed).toBe(true);

    for (const def of report.defectRegister) {
      expect(def.status).toBe('CLOSED');
    }
  });

  it('produces identical SHA-256 scenario manifests across repeated deterministic executions', () => {
    const run1 = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    const run2 = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    expect(run1.scenarios.map((s) => s.manifestSha256)).toEqual(
      run2.scenarios.map((s) => s.manifestSha256)
    );
  });

  it('blocks unclosed look-ahead bar access under causal event clock', () => {
    const bar0Start = Date.UTC(2026, 10, 20, 0, 0, 0);
    const tfMs = 3_600_000;
    const bars = [
      { barStartEpochMs: bar0Start, timeframeDurationMs: tfMs, dateUtc: new Date(bar0Start).toISOString(), open: 100, high: 101, low: 99, close: 100, spreadPrice: 0.1 },
      { barStartEpochMs: bar0Start + tfMs, timeframeDurationMs: tfMs, dateUtc: new Date(bar0Start + tfMs).toISOString(), open: 100, high: 102, low: 99, close: 101, spreadPrice: 0.1 },
    ];
    const clockAtBar0Close = bar0Start + tfMs;
    expect(assertCausalBarAccess(bars, 0, clockAtBar0Close).allowed).toBe(true);
    expect(assertCausalBarAccess(bars, 1, clockAtBar0Close).allowed).toBe(false);
  });
});
