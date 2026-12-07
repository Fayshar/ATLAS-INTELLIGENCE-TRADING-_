// Division 10 — Learning & Evolution (Canonical Facade)
// Owns: AACI Supervisory Intelligence, Excursion Labeler, Production Validation, Phase 3 Readiness.
// Hard Invariant: May propose calibration/strategy updates, NEVER silently mutates live execution parameters.

export * from '../../../src/domain/aaciContracts.ts';
export * from '../../../src/domain/aaciEngine.ts';
export * from '../../../src/domain/intelligenceGatewayPort.ts';
export * from '../../../src/domain/geminiResearchContext.ts';
export * from '../../../src/domain/excursionLabeler.ts';
export * from '../../../src/domain/productionValidation.ts';
export * from '../../../src/domain/phase3Readiness.ts';

export const DIVISION_ID = '10_LEARNING_EVOLUTION' as const;
