// Division 05 — Strategy Intelligence (Canonical Facade)
// Owns: Strategy Orchestrator, Liquidity Sweep + Rolling POC Strategies, SMS Decay Monitor, 8-State Lifecycle.

export * from '../../../src/domain/strategyOrchestrator.ts';
export * from '../../../src/domain/liquiditySweepPocStrategies.ts';
export * from '../../../src/domain/dualLaneStrategies.ts';
export * from '../../../src/domain/forensicBacktester.ts';
export * from '../../../src/domain/smsMonitor.ts';
export * from './strategyLifecycle.ts';

export * from '../../../src/domain/executionStructureFramework.ts';

export const DIVISION_ID = '05_STRATEGY_INTELLIGENCE' as const;
