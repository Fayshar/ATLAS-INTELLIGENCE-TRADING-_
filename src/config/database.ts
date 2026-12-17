import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface DatabaseConfig {
  readonly postgresHost: string;
  readonly postgresPort: number;
  readonly postgresDb: string;
  readonly timescaleEnabled: boolean;
  readonly redisHost: string;
  readonly redisPort: number;
  readonly localDurableDir: string;
}

export function loadDatabaseConfig(env: NodeJS.ProcessEnv = process.env): Readonly<DatabaseConfig> {
  const pgPort = Number.parseInt(env.POSTGRES_PORT || '5432', 10);
  const redisPort = Number.parseInt(env.REDIS_PORT || '6379', 10);
  return deepFreeze({
    postgresHost: env.POSTGRES_HOST || '127.0.0.1',
    postgresPort: Number.isFinite(pgPort) ? pgPort : 5432,
    postgresDb: env.POSTGRES_DB || 'atlas',
    timescaleEnabled: env.ATLAS_TIMESCALEDB_ENABLED !== 'false',
    redisHost: env.REDIS_HOST || '127.0.0.1',
    redisPort: Number.isFinite(redisPort) ? redisPort : 6379,
    localDurableDir: env.ATLAS_DATA_DIR || '.atlas-data',
  });
}

export const databaseConfig = loadDatabaseConfig();
