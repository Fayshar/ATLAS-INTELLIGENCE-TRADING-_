import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface AutonomyConfig {
  readonly defaultInterventionPolicy: 'CASH_TRANSACTIONS_ONLY';
  readonly defaultExecutionScope: 'PAPER_AND_SHADOW_AUTO' | 'SANDBOX_AND_PAPER_AUTO' | 'LIVE_GATED_AUTO';
  readonly defaultAutopilotEnabled: boolean;
  readonly autoProgressPaperTiers: boolean;
  readonly autoExecuteL1Copilot: boolean;
  readonly autoVerifyRunbooks: boolean;
  readonly watchdogStaleThresholdMs: number;
  readonly signalFlipExitMinConfidencePct: number;
  readonly marketLoopIntervalMs: number;
  readonly supervisorSweepIntervalMs: number;
  readonly autopilotCycleEveryTicks: number;
}

export function loadAutonomyConfig(env: NodeJS.ProcessEnv = process.env): Readonly<AutonomyConfig> {
  const isLive = env.ATLAS_LIVE_TRADING_ENABLED === 'true';
  return deepFreeze({
    defaultInterventionPolicy: 'CASH_TRANSACTIONS_ONLY',
    defaultExecutionScope: isLive ? 'LIVE_GATED_AUTO' : 'PAPER_AND_SHADOW_AUTO',
    defaultAutopilotEnabled: env.ATLAS_AUTOPILOT_ENABLED !== 'false',
    autoProgressPaperTiers: env.ATLAS_AUTO_PROGRESS_PAPER !== 'false',
    autoExecuteL1Copilot: env.ATLAS_AUTO_EXECUTE_L1 !== 'false',
    autoVerifyRunbooks: env.ATLAS_AUTO_VERIFY_RUNBOOKS !== 'false',
    watchdogStaleThresholdMs: 60_000,
    signalFlipExitMinConfidencePct: 62,
    marketLoopIntervalMs: 1200,
    supervisorSweepIntervalMs: 6000,
    autopilotCycleEveryTicks: 5,
  });
}

export const autonomyConfig = loadAutonomyConfig();
