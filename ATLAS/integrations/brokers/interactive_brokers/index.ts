// ATLAS Integrations — Interactive Brokers Connector (Integration Priority #3: Multi-Asset)
// Supports Client Portal Paper Gateway & Guarded Live (Vault + Env Separation + Risk Guardian).

import { resolveBrokerCapability } from '../../../../src/domain/brokerCapabilityRegistry.ts';
import {
  getUgandaPersonalBrokerStatuses,
  probeUgandaBrokerProvider,
  type UgandaPersonalBrokerStatus,
} from '../../../../src/lib/ugandaBrokerConnectors.ts';

export const IBKR_CONNECTOR_ID = 'IBKR' as const;

export function getIbkrCapabilitySpec() {
  return resolveBrokerCapability(IBKR_CONNECTOR_ID);
}

export function getIbkrConnectorStatus(): UgandaPersonalBrokerStatus | null {
  return getUgandaPersonalBrokerStatuses().find((p) => p.providerId === IBKR_CONNECTOR_ID) ?? null;
}

export async function probeIbkrConnection() {
  return probeUgandaBrokerProvider(IBKR_CONNECTOR_ID);
}
