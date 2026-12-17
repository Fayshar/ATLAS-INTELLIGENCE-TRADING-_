import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface BrokersConfig {
  readonly approvedProviders: readonly string[];
  readonly allowPublicPingFallback: boolean;
  readonly probeTimeoutMs: number;
  readonly allowSandboxAutoDispatch: boolean;
}

export function loadBrokersConfig(env: NodeJS.ProcessEnv = process.env): Readonly<BrokersConfig> {
  return deepFreeze({
    approvedProviders: ['BINANCE', 'EXNESS', 'FXPRO_MT5', 'IBKR', 'OANDA'],
    allowPublicPingFallback: true,
    probeTimeoutMs: 4500,
    allowSandboxAutoDispatch: env.ATLAS_SANDBOX_AUTO_DISPATCH !== 'false',
  });
}

export const brokersConfig = loadBrokersConfig();
