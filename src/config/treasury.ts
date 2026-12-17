import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface TreasuryConfig {
  readonly interventionPolicy: 'CASH_TRANSACTIONS_ONLY';
  readonly blockSyntheticCashActors: true;
  readonly supportedCurrencies: readonly ['USD', 'UGX'];
  readonly maxSingleCashTxUsd: number;
  readonly fxUsdUgxDefaultRate: number;
}

export const treasuryConfig = deepFreeze<TreasuryConfig>({
  interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
  blockSyntheticCashActors: true,
  supportedCurrencies: ['USD', 'UGX'],
  maxSingleCashTxUsd: 5_000_000,
  fxUsdUgxDefaultRate: 3720,
});
