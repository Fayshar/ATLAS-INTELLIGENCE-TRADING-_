// Division 09 — Portfolio Intelligence & Treasury (Canonical Facade)
// Owns: Paper Trading Engine, Dual USD+UGX Financial Ledger, Cash Treasury (Deposits/Withdrawals), URA Tax Ledger.

export * from '../../../src/domain/paperTradingEngine.ts';
export * from '../../../src/domain/mccTelemetry.ts';
export * from '../../../src/domain/uraTaxLedger.ts';
export * from '../../../src/domain/unifiedFinancialLedger.ts';

export const DIVISION_ID = '09_PORTFOLIO_INTELLIGENCE' as const;
