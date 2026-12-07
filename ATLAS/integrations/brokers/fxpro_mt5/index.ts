// ATLAS Integrations — FxPro MetaTrader 5 Connector (Phase D2: Read-Only Demo Observation)
// Strictly Zero live order execution, zero SL/TP modification, zero account switching,
// and zero password storage inside ATLAS. Telemetry arrives from the Windows Python MT5 Bridge
// over HMAC-SHA256 authenticated HTTPS.

import { resolveBrokerCapability } from '../../../../src/domain/brokerCapabilityRegistry.ts';
import {
  FXPRO_MT5_CONSTRAINTS,
  assertFxProReadOnlyCapability,
  verifyFxProDemoAccountIdentity,
} from '../../../../src/domain/fxproMt5Connector.ts';

export const FXPRO_MT5_CONNECTOR_ID = 'FXPRO_MT5' as const;

export function getFxProMt5CapabilitySpec() {
  return resolveBrokerCapability(FXPRO_MT5_CONNECTOR_ID);
}

export {
  FXPRO_MT5_CONSTRAINTS,
  assertFxProReadOnlyCapability,
  verifyFxProDemoAccountIdentity,
};
