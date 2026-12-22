import { describe, expect, it } from 'vitest';
import {
  BROKER_ONBOARDING_CATALOG,
  evaluateBrokerOnboardingReadiness,
} from './brokerOnboardingReadiness.ts';

describe('evaluateBrokerOnboardingReadiness', () => {
  it('reports all brokers awaiting credentials when no env keys are configured and keeps live gate locked', () => {
    const report = evaluateBrokerOnboardingReadiness({
      presentKeys: {},
      liveTradingEnabled: false,
    });

    expect(report.phase).toBe('PHASE_4_DEMO_BROKER_READY');
    expect(report.liveGateLocked).toBe(true);
    expect(report.liveTradingEnabled).toBe(false);
    expect(report.totalSupported).toBe(BROKER_ONBOARDING_CATALOG.length);
    expect(report.readyForDemoCount).toBe(0);
    expect(report.missingCredentialsCount).toBe(BROKER_ONBOARDING_CATALOG.length);
    expect(report.paidBridgePendingCount).toBe(3);
  });

  it('marks a broker READY_FOR_DEMO only when required keys exist and demo mode flag is safe', () => {
    const report = evaluateBrokerOnboardingReadiness({
      presentKeys: {
        ALPACA_API_KEY: true,
        ALPACA_API_SECRET: true,
        OANDA_API_TOKEN: true,
        OANDA_ACCOUNT_ID: true,
      },
      modeValues: {
        ALPACA_PAPER: 'true',
        OANDA_ENVIRONMENT: 'live',
      },
      liveTradingEnabled: false,
    });

    const alpaca = report.items.find((i) => i.providerId === 'ALPACA');
    const oanda = report.items.find((i) => i.providerId === 'OANDA');

    expect(alpaca?.status).toBe('READY_FOR_DEMO');
    expect(alpaca?.demoModeSafe).toBe(true);
    expect(oanda?.status).toBe('MISSING_CREDENTIALS');
    expect(oanda?.demoModeSafe).toBe(false);
    expect(report.readyForDemoCount).toBe(1);
    expect(report.freeTierReadyCount).toBe(1);
  });

  it('marks explicitly disabled brokers as DISABLED even when credentials are present', () => {
    const report = evaluateBrokerOnboardingReadiness({
      presentKeys: {
        FXPRO_MT5_LOGIN: true,
        FXPRO_MT5_BRIDGE_SHARED_SECRET: true,
      },
      disabledKeys: {
        FXPRO_MT5_ENABLED: true,
      },
      liveTradingEnabled: false,
    });

    const fxpro = report.items.find((i) => i.providerId === 'FXPRO_MT5');
    expect(fxpro?.status).toBe('DISABLED');
    expect(report.disabledCount).toBe(1);
    expect(report.readyForDemoCount).toBe(0);
  });
});
