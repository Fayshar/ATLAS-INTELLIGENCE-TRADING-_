// Division 01 — Market Intelligence (Canonical Facade)
// Owns: Instruments, Market Observations, Feed Health, Session Calendar, ARATE Snapshot.
// Authoritative Boundary: Read-only intelligence; never grants risk or dispatches orders.

export * from '../../../src/domain/marketInfrastructure.ts';
export * from '../../../src/domain/arateEngine.ts';
export * from '../../../src/domain/soiContracts.ts';
export * from '../../../src/domain/soiEngine.ts';
export * from '../../../src/domain/soiPresenter.ts';
export * from '../../../src/domain/gmosCalendar.ts';
export {
  arateSnapshotToIntelligenceResult,
  soiResultToIntelligenceResult,
} from '../../intelligence/contracts/intelligenceResult.ts';

export const DIVISION_ID = '01_MARKET_INTELLIGENCE' as const;
