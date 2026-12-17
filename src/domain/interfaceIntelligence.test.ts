import { describe, expect, it } from 'vitest';
import { ATLAS_100_DASHBOARDS } from './dashboardRegistry';
import { EADI_PRIMARY_MODULES } from './architectureSpecsCatalog';
import {
  SUPPORTED_SUBVIEWS_BY_TAB,
  deriveUnifiedTelemetryMeta,
  evaluateInterfaceIntelligence,
  type InterfaceIntelligenceInput,
} from './interfaceIntelligence';

const BASE_INTEL_INPUT: InterfaceIntelligenceInput = {
  symbol: 'BTC/USD',
  regime: 'TREND_UP',
  structuralBreakActive: false,
  volBucket: 'V2_NORMAL_VOL',
  volatilityShockGuardActive: false,
  garchAnnualizedVolPct: 24.5,
  calibrationGatePassed: true,
  calibrationSampleSize: 150,
  ece: 0.0036,
  maxFeatureDriftPsi: 0.08,
  entropyBits: 1.2,
  streamStatus: 'CONNECTED',
  staleFeedsCount: 0,
  sequenceContinuity: 'CONTINUOUS',
  disconnectedBrokersCount: 0,
  brokerDriftCount: 0,
  smsDegradedCount: 0,
  recentVetoesCount: 0,
  passedGates: 5,
  totalGates: 5,
  varUtilizationPct: 18,
  survivalState: 'NORMAL',
  killSwitchState: 'ARMED',
  openIncidentsCount: 0,
  auditChainValid: true,
};

describe('Phase 14 Interface Intelligence & Unified Telemetry Contract', () => {
  it('derives authoritative live telemetry metadata without false degradation when nominal', () => {
    const nowMs = Date.parse('2026-12-15T09:00:10.000Z');
    const meta = deriveUnifiedTelemetryMeta({
      feedSource: 'LIVE_PUBLIC_API',
      lastUpdatedIso: '2026-12-15T09:00:02.000Z',
      streamStatus: 'CONNECTED',
      killSwitchActive: false,
      openDriftCount: 0,
      calibrationPassed: true,
      dataHealthy: true,
      nowMs,
    });

    expect(meta.provenance).toBe('LIVE');
    expect(meta.freshnessState).toBe('LIVE');
    expect(meta.freshnessAgeSec).toBe(8);
    expect(meta.operationalState).toBe('NOMINAL');
    expect(meta.lastUpdatedUtc).toBe('09:00:02 UTC');
    expect(meta.lastUpdatedEat).toBe('12:00:02 EAT');
    expect(meta.degradationReason).toBeNull();
  });

  it('flags stale projections, offline streams, and kill-switch latches accurately', () => {
    const nowMs = Date.parse('2026-12-15T09:02:00.000Z');
    const staleMeta = deriveUnifiedTelemetryMeta({
      feedSource: 'LIVE_PUBLIC_API',
      lastUpdatedIso: '2026-12-15T09:00:00.000Z',
      streamStatus: 'RECONNECTING',
      killSwitchActive: false,
      nowMs,
      maxFreshnessSec: 30,
    });
    expect(staleMeta.freshnessState).toBe('STALE');
    expect(staleMeta.provenance).toBe('STALE');
    expect(staleMeta.operationalState).toBe('DEGRADED');
    expect(staleMeta.degradationReason).toContain('Stream reconnecting');

    const haltedMeta = deriveUnifiedTelemetryMeta({
      feedSource: 'PAPER_FILLS_EMPIRICAL',
      lastUpdatedIso: '2026-12-15T09:01:55.000Z',
      streamStatus: 'OFFLINE',
      killSwitchActive: true,
      nowMs,
    });
    expect(haltedMeta.operationalState).toBe('HALTED');
    expect(haltedMeta.freshnessState).toBe('UNAVAILABLE');
  });

  it('produces zero noisy priority alerts when all operational domains are nominal', () => {
    const conditions = evaluateInterfaceIntelligence(BASE_INTEL_INPUT);
    expect(conditions).toHaveLength(0);
  });

  it('elevates critical system degradation, calibration failures, vol shock, and PSI drift in priority order', () => {
    const conditions = evaluateInterfaceIntelligence({
      ...BASE_INTEL_INPUT,
      killSwitchState: 'HALTED_LATCHED',
      volatilityShockGuardActive: true,
      volBucket: 'V3_SHOCK_VOL',
      calibrationGatePassed: false,
      calibrationSampleSize: 12,
      ece: 0.14,
      maxFeatureDriftPsi: 0.42,
      brokerDriftCount: 1,
      recentVetoesCount: 3,
      passedGates: 4,
      smsDegradedCount: 1,
      structuralBreakActive: true,
    });

    expect(conditions.length).toBeGreaterThanOrEqual(7);
    expect(conditions[0].severity).toBe('CRITICAL');
    expect(conditions[0].category).toBe('SYSTEM_DEGRADATION');
    expect(conditions.some((c) => c.category === 'CALIBRATION_STATUS')).toBe(true);
    expect(conditions.some((c) => c.category === 'VOLATILITY_TRANSITION')).toBe(true);
    expect(conditions.some((c) => c.category === 'BROKER_CONNECTIVITY')).toBe(true);
    expect(conditions.some((c) => c.category === 'MODEL_UNCERTAINTY')).toBe(true);
    expect(conditions.some((c) => c.category === 'RISK_GUARDIAN_DECISION')).toBe(true);
    expect(conditions.some((c) => c.category === 'STRATEGY_DETERIORATION')).toBe(true);
    expect(conditions.some((c) => c.category === 'MARKET_REGIME_CHANGE')).toBe(true);
  });
});

describe('100-Dashboard Cross-Workspace Integration Audit (DASH-001 .. DASH-100)', () => {
  it('registers exactly 100 unique dashboards mapped to valid EADI modules, DeskTabs, APIs, and handled subViews', () => {
    expect(ATLAS_100_DASHBOARDS).toHaveLength(100);
    const seenIds = new Set<string>();
    const validEadiModules = new Set(EADI_PRIMARY_MODULES.map((m) => m.moduleNumber));

    for (const spec of ATLAS_100_DASHBOARDS) {
      expect(seenIds.has(spec.dashId)).toBe(false);
      seenIds.add(spec.dashId);

      expect(validEadiModules.has(spec.eadiModuleNumber)).toBe(true);
      expect(spec.endpoint.startsWith('/api/') || spec.endpoint.startsWith('/ws/')).toBe(true);

      const supportedSubViews = SUPPORTED_SUBVIEWS_BY_TAB[spec.mappedDeskTab];
      expect(supportedSubViews).toBeDefined();
      if (spec.subViewKey) {
        expect(supportedSubViews).toContain(spec.subViewKey);
      }
    }
  });
});
