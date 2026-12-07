// ATLAS Integrations — Exness Broker Connector (Integration Priority #1: Primary Forex & Metals)
// Runs via isolated Demo/Trial MT5 bridge credentials with Credential Vault,
// Environment Separation, and Risk Guardian Authorization enforced prior to dispatch.

import { resolveBrokerCapability } from '../../../../src/domain/brokerCapabilityRegistry.ts';
import {
  getUgandaPersonalBrokerStatuses,
  probeUgandaBrokerProvider,
  type UgandaPersonalBrokerStatus,
} from '../../../../src/lib/ugandaBrokerConnectors.ts';

export const EXNESS_CONNECTOR_ID = 'EXNESS' as const;
export const EXNESS_PROVIDER_ID = 'METAAPI_MT5' as const;

export function getExnessCapabilitySpec() {
  return resolveBrokerCapability(EXNESS_CONNECTOR_ID);
}

export function getExnessConnectorStatus(): UgandaPersonalBrokerStatus | null {
  return (
    getUgandaPersonalBrokerStatuses().find((p) => p.providerId === EXNESS_PROVIDER_ID) ?? null
  );
}

export async function probeExnessConnection() {
  return probeUgandaBrokerProvider(EXNESS_PROVIDER_ID);
}
