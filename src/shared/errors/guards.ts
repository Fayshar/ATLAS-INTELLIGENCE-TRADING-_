import {
  AtlasError,
  AutonomyError,
  BrokerError,
  DataError,
  GovernanceError,
  RiskError,
  TreasuryError,
} from './taxonomy.ts';

export const isAtlasError = (err: unknown): err is AtlasError => err instanceof AtlasError;
export const isRiskError = (err: unknown): err is RiskError => err instanceof RiskError;
export const isBrokerError = (err: unknown): err is BrokerError => err instanceof BrokerError;
export const isDataError = (err: unknown): err is DataError => err instanceof DataError;
export const isAutonomyError = (err: unknown): err is AutonomyError => err instanceof AutonomyError;
export const isGovernanceError = (err: unknown): err is GovernanceError => err instanceof GovernanceError;
export const isTreasuryError = (err: unknown): err is TreasuryError => err instanceof TreasuryError;
