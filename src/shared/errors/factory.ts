import { ATLAS_ERROR_CODES } from './codes.ts';
import {
  AutonomyError,
  BrokerError,
  DataError,
  GovernanceError,
  RiskError,
  TreasuryError,
} from './taxonomy.ts';

export const makeError = {
  riskVeto: (message: string, details?: Record<string, unknown>) =>
    new RiskError(ATLAS_ERROR_CODES.RISK_VETOED, message, details),
  killSwitch: (message: string, details?: Record<string, unknown>) =>
    new RiskError(ATLAS_ERROR_CODES.KILL_SWITCH_ACTIVE, message, details),
  liveTradingLocked: (message: string, details?: Record<string, unknown>) =>
    new AutonomyError(ATLAS_ERROR_CODES.LIVE_TRADING_LOCKED, message, details),
  brokerUnavailable: (message: string, details?: Record<string, unknown>) =>
    new BrokerError(ATLAS_ERROR_CODES.BROKER_UNAVAILABLE, message, details),
  brokerRejected: (message: string, details?: Record<string, unknown>) =>
    new BrokerError(ATLAS_ERROR_CODES.BROKER_REJECTED, message, details),
  dataQuarantined: (message: string, details?: Record<string, unknown>) =>
    new DataError(ATLAS_ERROR_CODES.DATA_QUALITY_QUARANTINED, message, details),
  governanceViolation: (message: string, details?: Record<string, unknown>) =>
    new GovernanceError(ATLAS_ERROR_CODES.GOVERNANCE_POLICY_VIOLATION, message, details),
  cashInterventionRequired: (message: string, details?: Record<string, unknown>) =>
    new TreasuryError(ATLAS_ERROR_CODES.CASH_INTERVENTION_REQUIRED, message, details),
};
