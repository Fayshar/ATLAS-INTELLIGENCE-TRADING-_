// ATLAS Governance — Emergency Controls & Kill Switch FSM
export * from '../../../src/domain/killSwitchFsm.ts';

export function isLiveTradingHardLocked(): boolean {
  return process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true';
}
