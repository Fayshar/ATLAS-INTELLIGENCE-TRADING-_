// Division 04 — Analytical Intelligence (Canonical Facade)
// Owns: ALAI Liquidity Auction, IBFI Institutional Flow, SMC Structure, CIEE Detectors & Order Block FSM.

export * from '../../../src/domain/alaiIntelligence.ts';
export * from '../../../src/domain/ibfiIntelligence.ts';
export * from '../../../src/domain/smcStructureEngine.ts';
export * from '../../../src/domain/ciee/detectors.ts';
export * from '../../../src/domain/ciee/families.ts';
export * from '../../../src/domain/ciee/orderBlockFsm.ts';
export * from '../../../src/domain/mcdeEngine.ts';
export * from './MathematicalCandleDecompositionEngine.ts';
export * from './PnLForensicsEngine.ts';
export { smcResultToIntelligenceResult } from '../../intelligence/contracts/intelligenceResult.ts';

export const DIVISION_ID = '04_ANALYTICAL_INTELLIGENCE' as const;
