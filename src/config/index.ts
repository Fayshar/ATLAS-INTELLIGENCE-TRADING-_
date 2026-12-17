import { deepFreeze } from '../shared/utilities/deepFreeze.ts';
import { autonomyConfig, type AutonomyConfig } from './autonomy.ts';
import { brokersConfig, type BrokersConfig } from './brokers.ts';
import { databaseConfig, type DatabaseConfig } from './database.ts';
import { environmentConfig, type AtlasEnvironmentConfig } from './environment.ts';
import { featureFlagsConfig, type FeatureFlagMap } from './featureFlags.ts';
import { messagingConfig, type MessagingConfig } from './messaging.ts';
import { riskConfig, type RiskHardLimitsConfig } from './risk.ts';
import { securityConfig, type SecurityConfig } from './security.ts';
import { treasuryConfig, type TreasuryConfig } from './treasury.ts';

export * from './environment.ts';
export * from './database.ts';
export * from './messaging.ts';
export * from './security.ts';
export * from './brokers.ts';
export * from './autonomy.ts';
export * from './risk.ts';
export * from './treasury.ts';
export * from './featureFlags.ts';
export * from './liveTradingLock.ts';

export interface AtlasConfigBundle {
  readonly environment: AtlasEnvironmentConfig;
  readonly database: DatabaseConfig;
  readonly messaging: MessagingConfig;
  readonly security: SecurityConfig;
  readonly brokers: BrokersConfig;
  readonly autonomy: AutonomyConfig;
  readonly risk: RiskHardLimitsConfig;
  readonly treasury: TreasuryConfig;
  readonly featureFlags: FeatureFlagMap;
}

export const configBundle: Readonly<AtlasConfigBundle> = deepFreeze<AtlasConfigBundle>({
  environment: environmentConfig,
  database: databaseConfig,
  messaging: messagingConfig,
  security: securityConfig,
  brokers: brokersConfig,
  autonomy: autonomyConfig,
  risk: riskConfig,
  treasury: treasuryConfig,
  featureFlags: featureFlagsConfig,
});
