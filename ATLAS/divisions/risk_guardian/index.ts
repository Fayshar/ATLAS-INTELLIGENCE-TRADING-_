// Division 07 — Risk Guardian (Canonical Facade)
// Independent Execution Authority: Sole division permitted to issue single-use signed Risk Authorization Grants.
// Never bypassed by Central Orchestrator or Strategy Intelligence.

export * from '../../../src/domain/riskAuthorization.ts';
export * from '../../../src/domain/riskInvariants.ts';
export * from '../../../src/domain/atlasCeiIntelligence.ts';
export * from '../../../src/domain/portfolioSizing.ts';
export * from '../../../src/domain/killSwitchFsm.ts';

export const DIVISION_ID = '07_RISK_GUARDIAN' as const;
