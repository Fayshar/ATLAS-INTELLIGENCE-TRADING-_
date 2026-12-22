import { describe, expect, it } from 'vitest';
import { evaluateUnifiedIntelligenceAttendance } from './intelligenceUtilization.ts';

const BASE_ISO = '2026-12-21T02:30:00.000Z';

describe('evaluateUnifiedIntelligenceAttendance', () => {
  it('blocks new entries on RG-04 ACTIVE_WINDOW and records contradicting evidence', () => {
    const res = evaluateUnifiedIntelligenceAttendance({
      symbol: 'EUR/USD',
      assetClass: 'FX',
      side: 'BUY',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 72,
      fundamental: {
        eventPhase: 'ACTIVE_WINDOW',
        blockNewRiskIncreasingEntries: true,
        maxNotionalScalar: 0,
        eventReasons: ['RG-04 ACTIVE_WINDOW: FOMC Rate Decision (HIGH)'],
      },
    });
    expect(res.blockNewEntries).toBe(true);
    expect(res.fundamentalAlignment).toBe('ADVERSE');
    expect(res.blockReason).toContain('FOMC');
    expect(res.contradictingEvidence.length).toBeGreaterThan(0);
    expect(res.attendedDomains).toContain('FUNDAMENTAL_RG04');
  });

  it('applies PRE_EVENT notional scalar and derives real non-tautological surprise polarity', () => {
    const res = evaluateUnifiedIntelligenceAttendance({
      symbol: 'BTC/USD',
      assetClass: 'CRYPTO',
      side: 'BUY',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 68,
      fundamental: {
        eventPhase: 'PRE_EVENT',
        blockNewRiskIncreasingEntries: false,
        maxNotionalScalar: 0.5,
        eventReasons: [],
        surprises: [{ directionalBias: 'BULLISH' }],
      },
    });
    expect(res.blockNewEntries).toBe(false);
    expect(res.fundamentalAlignment).toBe('SUPPORTIVE');
    expect(res.combinedSizeMultiplier).toBe(0.5);
  });

  it('returns ADVERSE when fundamental surprises oppose direction instead of tautology', () => {
    const res = evaluateUnifiedIntelligenceAttendance({
      symbol: 'GOLD',
      assetClass: 'COMMODITIES',
      side: 'BUY',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'RANGING',
      arateConfidencePct: 55,
      fundamental: {
        eventPhase: 'CLEAR',
        blockNewRiskIncreasingEntries: false,
        maxNotionalScalar: 1,
        eventReasons: [],
        surprises: [{ directionalBias: 'BEARISH' }],
      },
    });
    expect(res.fundamentalAlignment).toBe('ADVERSE');
    expect(res.combinedSizeMultiplier).toBe(0.85);
  });

  it('ignores UNVERIFIED_REPORT geopolitical headlines and throttles verified CRITICAL risks', () => {
    const unverified = evaluateUnifiedIntelligenceAttendance({
      symbol: 'GOLD',
      assetClass: 'COMMODITIES',
      side: 'BUY',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 65,
      globalIntelligence: {
        macroEventsCount: 4,
        geopoliticalEvents: [
          {
            recordId: 'GEO-1',
            title: 'Unverified rumor',
            verificationTier: 'UNVERIFIED_REPORT',
            severity: 'CRITICAL',
            affectedInstruments: ['GOLD'],
            affectedCommodities: ['GOLD'],
          },
        ],
      },
    });
    expect(unverified.combinedSizeMultiplier).toBe(1);
    expect(unverified.contradictingEvidence.length).toBe(0);

    const verified = evaluateUnifiedIntelligenceAttendance({
      symbol: 'GOLD',
      assetClass: 'COMMODITIES',
      side: 'BUY',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'TRENDING_UP',
      arateConfidencePct: 65,
      globalIntelligence: {
        macroEventsCount: 4,
        geopoliticalEvents: [
          {
            recordId: 'GEO-2',
            title: 'Confirmed Strait closure',
            verificationTier: 'CONFIRMED_EVENT',
            severity: 'CRITICAL',
            affectedInstruments: ['GOLD'],
            affectedCommodities: ['GOLD'],
          },
        ],
      },
    });
    expect(verified.combinedSizeMultiplier).toBe(0.5);
    expect(verified.contradictingEvidence.some((e) => e.domainId === 'GEOPOLITICAL')).toBe(true);
  });

  it('throttles opposing liquidity sweep traps and unresolved critical escalations with a 0.25x floor', () => {
    const res = evaluateUnifiedIntelligenceAttendance({
      symbol: 'BTC/USD',
      assetClass: 'CRYPTO',
      side: 'SELL',
      asOfUtcIso: BASE_ISO,
      arateRegime: 'TRENDING_DOWN',
      arateConfidencePct: 60,
      fvgAnalysis: { activeBullishCount: 3, activeBearishCount: 0, nearestZoneType: 'BULLISH_FVG_SUPPORT' },
      liquiditySweepAnalysis: {
        trapRiskDirection: 'BULLISH_LOWER_SWEEP',
        trapRiskScore: 0.82,
        liquidityPressureBias: 'BULLISH_RECLAIM',
      },
      interrogation: {
        pendingEscalationsCount: 2,
        criticalPendingCount: 1,
        recentVerifiedLessonsCount: 5,
      },
      globalIntelligence: {
        macroEventsCount: 3,
        geopoliticalEvents: [
          {
            recordId: 'GEO-3',
            title: 'Major exchange outage',
            verificationTier: 'CORROBORATED_REPORTING',
            severity: 'CRITICAL',
            affectedInstruments: ['BTC/USD'],
            affectedCommodities: [],
          },
        ],
      },
    });
    expect(res.combinedSizeMultiplier).toBe(0.25);
    expect(res.contradictingEvidence.length).toBeGreaterThanOrEqual(3);
    expect(res.attendedDomains).toContain('LIQUIDITY_SWEEPS');
    expect(res.attendedDomains).toContain('FVG_IMBALANCE');
    expect(res.attendedDomains).toContain('SELF_INTERROGATION');
  });
});
