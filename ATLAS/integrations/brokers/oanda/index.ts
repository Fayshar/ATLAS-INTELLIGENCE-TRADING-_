// ATLAS Integrations — OANDA Global Markets Connector (Integration Priority #4: Additional Forex)
// Supports fxPractice (Sandbox) & v20 Live (Gated by Vault + Environment Separation + Risk Guardian).

import { resolveBrokerCapability } from '../../../../src/domain/brokerCapabilityRegistry.ts';
import {
  getUgandaPersonalBrokerStatuses,
  probeUgandaBrokerProvider,
  type UgandaPersonalBrokerStatus,
} from '../../../../src/lib/ugandaBrokerConnectors.ts';

export const OANDA_CONNECTOR_ID = 'OANDA' as const;
export const OANDA_UGANDA_PROVIDER_ID = 'OANDA_GLOBAL' as const;

export function getOandaCapabilitySpec() {
  return resolveBrokerCapability(OANDA_CONNECTOR_ID);
}

export function getOandaConnectorStatus(): UgandaPersonalBrokerStatus | null {
  return getUgandaPersonalBrokerStatuses().find((p) => p.providerId === OANDA_UGANDA_PROVIDER_ID) ?? null;
}

export async function probeOandaConnection() {
  return probeUgandaBrokerProvider(OANDA_UGANDA_PROVIDER_ID);
}
