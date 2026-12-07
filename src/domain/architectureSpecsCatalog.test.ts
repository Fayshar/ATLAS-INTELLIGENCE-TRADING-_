import { describe, expect, it } from 'vitest';
import type { DeskTab } from '../types/atlas';
import {
  EADI_PRIMARY_MODULES,
  EADI_PROVENANCE_TAGS,
  GEMINI_ARCH_001_COMPONENTS,
  GEMINI_ARCH_BLOCKERS,
  GEMINI_ARCH_PHASES,
  GEMINI_EVALUATION_ARMS,
  GEMINI_FORBIDDEN_ACTIONS,
  GEMINI_VALIDATION_INVARIANTS,
  MASTER_PHASE_GATE_LIFECYCLE,
  MASTER_ROADMAP_PHASES,
  MASTER_TRIMESTERS,
  PPAIE_V1_INVARIANTS,
  PPAIE_V1_MODULES,
  RG_DECISION_TAXONOMY,
  RISK_GUARDIAN_2_0_SUBSYSTEMS,
  RISK_GUARDIAN_FORENSIC_LEADS,
  getMasterRoadmapProgressSummary,
  summarizeArchitectureSpecsStatus,
} from './architectureSpecsCatalog';

const ALL_EXPECTED_DESK_TABS: readonly DeskTab[] = [
  'COMMAND_CENTRE',
  'TOPOLOGY',
  'SAGA_SEQUENCE',
  'INSTRUMENT_MASTER',
  'CODEBASE_DDD',
  'MARKET_OBSERVATORY',
  'MARKET_HEATMAP',
  'ARATE_ENGINE',
  'AI_INTELLIGENCE',
  'PNL_FORENSICS',
  'STRATEGY_LAB',
  'QUANTITATIVE_RESEARCH',
  'RISK_CAPITAL',
  'EXECUTION_DESK',
  'BROKER_DASHBOARD',
  'VERIFICATION_CENTER',
  'SMS_MONITOR',
  'URA_LEDGER',
  'CLOUD_AUTONOMY',
  'SYSTEM_ADMIN',
  'ALERT_CONSOLE',
  'SHARED_COLLAB',
  'AUDIT_GOVERNANCE',
];

describe('architectureSpecsCatalog — Master Roadmap, RG 2.0 & EADI Verification', () => {
  it('captures all 3 Strategic Trimesters and all 14 Technical Phases (0..13)', () => {
    expect(MASTER_TRIMESTERS).toHaveLength(3);
    expect(MASTER_ROADMAP_PHASES).toHaveLength(14);
    expect(MASTER_ROADMAP_PHASES.map((p) => p.phaseNumber)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
    expect(MASTER_PHASE_GATE_LIFECYCLE).toEqual([
      'PROPOSED',
      'IN PROGRESS',
      'IMPLEMENTED',
      'TESTING',
      'VALIDATED',
      'ACCEPTED',
    ]);
  });

  it('captures all 13 Risk Guardian 2.0 subsystems (RG-01..RG-13), 8 decision classes, and all 9 forensic leads', () => {
    expect(RISK_GUARDIAN_2_0_SUBSYSTEMS).toHaveLength(13);
    expect(RISK_GUARDIAN_2_0_SUBSYSTEMS.map((s) => s.id)).toEqual([
      'RG-01',
      'RG-02',
      'RG-03',
      'RG-04',
      'RG-05',
      'RG-06',
      'RG-07',
      'RG-08',
      'RG-09',
      'RG-10',
      'RG-11',
      'RG-12',
      'RG-13',
    ]);
    expect(RG_DECISION_TAXONOMY).toHaveLength(8);
    expect(RISK_GUARDIAN_FORENSIC_LEADS).toHaveLength(9);
    const rg04 = RISK_GUARDIAN_2_0_SUBSYSTEMS.find((s) => s.id === 'RG-04');
    expect(rg04?.status).toBe('IMPLEMENTED');
    const rg08 = RISK_GUARDIAN_2_0_SUBSYSTEMS.find((s) => s.id === 'RG-08');
    expect(rg08?.status).toBe('IMPLEMENTED');
    const lead8 = RISK_GUARDIAN_FORENSIC_LEADS.find((l) => l.leadNumber === 8);
    expect(lead8?.status).toBe('PARTIAL_OPEN');
  });

  it('maps all 23 DeskTabs onto the 11 EADI Primary Modules with no missing routes', () => {
    expect(EADI_PRIMARY_MODULES).toHaveLength(11);
    expect(EADI_PROVENANCE_TAGS).toHaveLength(9);
    const mappedSet = new Set<DeskTab>();
    for (const mod of EADI_PRIMARY_MODULES) {
      for (const tab of mod.mappedDeskTabs) {
        mappedSet.add(tab);
      }
    }
    expect(mappedSet.size).toBe(ALL_EXPECTED_DESK_TABS.length);
    for (const tab of ALL_EXPECTED_DESK_TABS) {
      expect(mappedSet.has(tab)).toBe(true);
    }
  });

  it('keeps live trading disabled and accurately summarizes Master Phase 3 and Phase 4 blockers', () => {
    const summary = summarizeArchitectureSpecsStatus();
    expect(summary.posture).toBe('RESEARCH_SHADOW_PAPER_ONLY');
    expect(summary.liveTradingEnabled).toBe(false);
    expect(summary.defaultCalendarTimezone).toBe('Africa/Kampala (UTC+3)');
    expect(summary.canonicalStorageTimezone).toBe('UTC');
    expect(summary.mappedDeskTabsCount).toBe(23);
    expect(summary.forensicLeadsOpenPartialCount).toBe(1);
    expect(summary.forensicLeadsResolvedOrIsolatedCount).toBe(8);
    expect(summary.masterPhase3RuntimeCaveat).toContain('PG 15 / Redis 7');
    expect(summary.phase4PrimaryBlocker).toContain('RG-04');

    const progress = getMasterRoadmapProgressSummary();
    expect(progress.totalPhases).toBe(14);
    expect(progress.maxPhaseNumber).toBe(13);
    expect(progress.implementedOrBeyondCount).toBe(14);
    expect(progress.overallProgressPct).toBeGreaterThan(70);
    expect(progress.overallProgressPct).toBeLessThanOrEqual(100);
    expect(progress.trimesters).toHaveLength(3);
  });

  it('captures complete ATLAS-GEMINI-ARCH-001 v1.0 components, forbidden actions, Arm A/B/C invariants, Phases 0-5 & blockers', () => {
    expect(GEMINI_ARCH_001_COMPONENTS).toHaveLength(9);
    expect(GEMINI_FORBIDDEN_ACTIONS).toHaveLength(5);
    expect(GEMINI_FORBIDDEN_ACTIONS.every((r) => r.enforcementLayer.length > 0)).toBe(true);
    expect(GEMINI_EVALUATION_ARMS.map((a) => a.armId)).toEqual(['ARM_A', 'ARM_B', 'ARM_C']);
    expect(GEMINI_VALIDATION_INVARIANTS.minDeflatedSharpeRatio).toBe(0.95);
    expect(GEMINI_VALIDATION_INVARIANTS.maxExpectedCalibrationError).toBe(0.05);
    expect(GEMINI_VALIDATION_INVARIANTS.maxPsiDrift).toBe(0.25);
    expect(GEMINI_VALIDATION_INVARIANTS.regimesRequired).toHaveLength(5);
    expect(GEMINI_ARCH_PHASES.map((p) => p.phaseNumber)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(GEMINI_ARCH_BLOCKERS.map((b) => b.blockerId)).toEqual([
      'BLOCKER_1',
      'BLOCKER_2',
      'BLOCKER_3',
    ]);

    const summary = summarizeArchitectureSpecsStatus();
    expect(summary.geminiArchVersion).toBe('ATLAS-GEMINI-ARCH-001 v1.0');
    expect(summary.geminiComponentsCount).toBe(9);
    expect(summary.geminiPhasesCount).toBe(6);
    expect(summary.geminiBlockersCount).toBe(3);
    expect(summary.geminiLiveTradingLock).toBe('ATLAS_LIVE_TRADING_ENABLED=false');
    expect(summary.ppaieVersion).toBe('ATLAS-PPAIE v1.0');
    expect(summary.ppaieModulesCount).toBe(12);
    expect(PPAIE_V1_MODULES).toHaveLength(12);
    expect(PPAIE_V1_INVARIANTS.minQuantitativeSampleSize).toBe(30);
    expect(PPAIE_V1_INVARIANTS.advisoryOnly).toBe(true);
  });
});
