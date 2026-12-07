import { describe, expect, it } from 'vitest';
import {
  CORE_BROKER_CONNECTOR_CAPABILITIES,
  buildCustomConnectorSpec,
  evaluateBrokerFourGateReadiness,
  getBrokerCapabilityRegistry,
  resolveBrokerCapability,
  validateConnectorOrderCapability,
} from './brokerCapabilityRegistry.ts';

describe('Broker Capability Registry & Acquisition Priority Order', () => {
  it('enforces the exact ATLAS broker integration priority order (EXNESS -> BINANCE -> IBKR -> OANDA -> Extensible)', () => {
    const registry = getBrokerCapabilityRegistry();
    expect(registry.slice(0, 4).map((c) => ({
      order: c.integrationOrder,
      id: c.connectorId,
      role: c.integrationRole,
    }))).toEqual([
      { order: 1, id: 'EXNESS', role: 'PRIMARY_FOREX' },
      { order: 2, id: 'BINANCE', role: 'CRYPTOCURRENCY' },
      { order: 3, id: 'IBKR', role: 'MULTI_ASSET' },
      { order: 4, id: 'OANDA', role: 'ADDITIONAL_FOREX' },
    ]);

    for (const spec of CORE_BROKER_CONNECTOR_CAPABILITIES) {
      expect(spec.sandboxEnvironment.keyringScope).toBe('PAPER_RESEARCH');
      expect(spec.liveEnvironment.keyringScope).toBe('LIVE_PRODUCTION');
      expect(spec.sandboxEnvironment.autoGenerationAllowed).toBe(false);
      expect(spec.liveEnvironment.autoGenerationAllowed).toBe(false);
    }
  });

  it('supports declarative extensible connector registration without mutating core priority order', () => {
    const kraken = buildCustomConnectorSpec({
      connectorId: 'kraken',
      displayName: 'Kraken Pro Venue',
      protocol: 'REST / WS v2',
      supportedAssetClasses: ['Crypto'],
      supportedOrderTypes: ['MARKET', 'LIMIT'],
      supportsPostOnlyMakerOnly: true,
      sandboxBaseUrl: 'https://demo-futures.kraken.com',
      liveBaseUrl: 'https://api.kraken.com',
    });

    expect(kraken.connectorId).toBe('KRAKEN');
    expect(kraken.integrationOrder).toBe(CORE_BROKER_CONNECTOR_CAPABILITIES.length + 1);
    expect(kraken.integrationRole).toBe('EXTENSIBLE_EXTENSION');
    expect(kraken.liveEnvironment.autoGenerationAllowed).toBe(false);

    const fxpro = resolveBrokerCapability('FXPRO_MT5');
    expect(fxpro?.readOnlyDemoOnly).toBe(true);
    expect(fxpro?.supportedOrderTypes).toEqual([]);
    if (fxpro) {
      const fxproOrderAttempt = validateConnectorOrderCapability(fxpro, {
        assetClass: 'Forex',
        orderType: 'MARKET',
        notionalUsd: 500,
        environment: 'SANDBOX_PAPER',
        liveTradingEnabled: false,
      });
      expect(fxproOrderAttempt.allowed).toBe(false);
      expect(fxproOrderAttempt.code).toBe('ORDER_TYPE_UNSUPPORTED');
    }

    const merged = getBrokerCapabilityRegistry([kraken]);
    expect(merged[0].connectorId).toBe('EXNESS');
    expect(merged[merged.length - 1].connectorId).toBe('KRAKEN');
    expect(resolveBrokerCapability('KRAKEN', [kraken])?.displayName).toBe('Kraken Pro Venue');

    expect(() =>
      buildCustomConnectorSpec(
        {
          connectorId: 'BINANCE',
          displayName: 'Duplicate Binance',
          protocol: 'REST',
          supportedAssetClasses: ['Crypto'],
          sandboxBaseUrl: 'https://testnet.binance.vision',
          liveBaseUrl: 'https://api.binance.com',
        },
        [kraken]
      )
    ).toThrow(/DUPLICATE_CONNECTOR_ID/);
  });

  it('validates order capabilities and hard-blocks LIVE_PRODUCTION when liveTradingEnabled is false', () => {
    const binance = resolveBrokerCapability('BINANCE')!;
    const exness = resolveBrokerCapability('EXNESS')!;

    // Live environment blocked across Binance and all brokers while locked
    const liveLocked = validateConnectorOrderCapability(binance, {
      assetClass: 'Crypto',
      orderType: 'LIMIT',
      notionalUsd: 500,
      environment: 'LIVE_PRODUCTION',
      liveTradingEnabled: false,
      postOnly: true,
    });
    expect(liveLocked.allowed).toBe(false);
    expect(liveLocked.code).toBe('LIVE_ENVIRONMENT_LOCKED');

    // Unsupported asset class blocked
    const eqOnBinance = validateConnectorOrderCapability(binance, {
      assetClass: 'Equities',
      orderType: 'LIMIT',
      notionalUsd: 500,
      environment: 'SANDBOX_PAPER',
      liveTradingEnabled: false,
    });
    expect(eqOnBinance.allowed).toBe(false);
    expect(eqOnBinance.code).toBe('ASSET_CLASS_UNSUPPORTED');

    // Unsupported order type blocked on Exness
    const twapOnExness = validateConnectorOrderCapability(exness, {
      assetClass: 'Forex',
      orderType: 'TWAP',
      notionalUsd: 500,
      environment: 'SANDBOX_PAPER',
      liveTradingEnabled: false,
    });
    expect(twapOnExness.allowed).toBe(false);
    expect(twapOnExness.code).toBe('ORDER_TYPE_UNSUPPORTED');

    // Valid Sandbox Crypto LIMIT on Binance passes
    const validBinanceSandbox = validateConnectorOrderCapability(binance, {
      assetClass: 'Crypto',
      orderType: 'LIMIT',
      notionalUsd: 500,
      environment: 'SANDBOX_PAPER',
      liveTradingEnabled: false,
      postOnly: true,
    });
    expect(validBinanceSandbox.allowed).toBe(true);
    expect(validBinanceSandbox.code).toBe('CAPABILITY_APPROVED');

    const nanNotional = validateConnectorOrderCapability(binance, {
      assetClass: 'Crypto',
      orderType: 'LIMIT',
      notionalUsd: Number.NaN,
      environment: 'SANDBOX_PAPER',
      liveTradingEnabled: false,
      postOnly: true,
    });
    expect(nanNotional.allowed).toBe(false);
    expect(nanNotional.code).toBe('NOTIONAL_BELOW_MINIMUM');

    const negNotional = validateConnectorOrderCapability(binance, {
      assetClass: 'Crypto',
      orderType: 'LIMIT',
      notionalUsd: -100,
      environment: 'SANDBOX_PAPER',
      liveTradingEnabled: false,
      postOnly: true,
    });
    expect(negNotional.allowed).toBe(false);
    expect(negNotional.code).toBe('NOTIONAL_BELOW_MINIMUM');
  });

  it('evaluates 4-gate readiness requiring Sandbox vault, isolation, and Risk Guardian before sandbox readiness', () => {
    const exness = resolveBrokerCapability('EXNESS')!;
    const unsealed = evaluateBrokerFourGateReadiness({
      spec: exness,
      sandboxVaultSealed: false,
      sandboxEnvConfigured: false,
      liveVaultSealed: false,
      environmentIsolationVerified: true,
      liveTradingEnabled: false,
      killSwitchArmed: true,
      ecdsaSigningReady: true,
    });
    expect(unsealed.overallReadyForSandbox).toBe(false);
    expect(unsealed.overallReadyForLive).toBe(false);

    const sealed = evaluateBrokerFourGateReadiness({
      spec: exness,
      sandboxVaultSealed: true,
      sandboxEnvConfigured: false,
      sandboxKeyVersion: 'v1',
      liveVaultSealed: false,
      environmentIsolationVerified: true,
      liveTradingEnabled: false,
      killSwitchArmed: true,
      ecdsaSigningReady: true,
    });
    expect(sealed.overallReadyForSandbox).toBe(true);
    expect(sealed.overallReadyForLive).toBe(false);
    expect(sealed.gates.credentialVault.liveGenerationBlocked).toBe(true);
  });
});
