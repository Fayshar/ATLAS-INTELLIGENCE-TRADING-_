import { deepFreeze } from '../shared/utilities/deepFreeze.ts';

export interface AtlasEnvironmentConfig {
  readonly nodeEnv: string;
  readonly port: number;
  readonly isProduction: boolean;
  readonly isTest: boolean;
  readonly isCloudRun: boolean;
  readonly cloudStandalone: boolean;
  readonly fastApiBaseUrl: string;
  readonly autoStartFastApi: boolean;
  readonly autoProbeBrokersOnBoot: boolean;
  readonly liveTradingEnabledAtBoot: boolean;
  readonly geminiConfigured: boolean;
  readonly corsAllowedOrigins: readonly string[];
}

export function loadEnvironmentConfig(env: NodeJS.ProcessEnv = process.env): Readonly<AtlasEnvironmentConfig> {
  const portParsed = Number.parseInt(env.PORT || '3000', 10);
  const port = Number.isFinite(portParsed) && portParsed > 0 ? portParsed : 3000;
  const fastApiHost = env.FASTAPI_HOST || '127.0.0.1';
  const fastApiPort = env.FASTAPI_PORT || '8000';
  const fastApiBaseUrl = (env.FASTAPI_BASE_URL || `http://${fastApiHost}:${fastApiPort}`).replace(
    /\/+$/,
    ''
  );

  const corsAllowedOrigins = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return deepFreeze({
    nodeEnv: env.NODE_ENV || 'development',
    port,
    isProduction: env.NODE_ENV === 'production',
    isTest: env.VITEST === 'true' || env.NODE_ENV === 'test',
    isCloudRun: Boolean(env.K_SERVICE),
    cloudStandalone: env.ATLAS_CLOUD_STANDALONE === 'true',
    fastApiBaseUrl,
    autoStartFastApi: env.ATLAS_AUTO_START_FASTAPI !== 'false',
    autoProbeBrokersOnBoot: env.ATLAS_AUTO_PROBE_PUBLIC_ON_BOOT !== 'false',
    liveTradingEnabledAtBoot: env.ATLAS_LIVE_TRADING_ENABLED === 'true',
    geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0),
    corsAllowedOrigins,
  });
}

export const environmentConfig = loadEnvironmentConfig();
