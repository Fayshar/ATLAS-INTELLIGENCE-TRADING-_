// ATLAS Core — Environment & Broker Configuration Management
// Strictly enforces live trading safety locks and secret redaction boundaries.

export * from '../../../src/lib/brokerConfigManager.ts';
export * from '../../../src/lib/brokerConfigUtility.ts';
export {
  CORE_BROKER_CONNECTOR_CAPABILITIES,
  evaluateBrokerFourGateReadiness,
  getBrokerCapabilityRegistry,
  resolveBrokerCapability,
  validateConnectorOrderCapability,
} from '../../../src/domain/brokerCapabilityRegistry.ts';

export function getCoreSafetyConfigurationSnapshot() {
  return {
    liveTradingEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
    geminiIntegrationEnabled: process.env.GEMINI_INTEGRATION_ENABLED !== 'false',
    autoProbePublicOnBoot: process.env.ATLAS_AUTO_PROBE_PUBLIC_ON_BOOT !== 'false',
    fastApiBaseUrl: process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000',
    canonicalInternalTimezone: 'UTC',
    operatorDisplayTimezone: 'Africa/Kampala',
  };
}
