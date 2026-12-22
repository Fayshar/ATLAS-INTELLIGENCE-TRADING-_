// Pure Domain Layer — Phase 4 Broker Onboarding & Demo Readiness Gate
// Never reads process.env directly; accepts boolean presence maps only so secret values never leave the server boundary.

export type BrokerOnboardingStatus = 'READY_FOR_DEMO' | 'MISSING_CREDENTIALS' | 'DISABLED';

export type BrokerCostTier = 'FREE_PAPER_DEMO' | 'LOW_DEPOSIT_OR_PAID_BRIDGE';

export interface BrokerOnboardingRequirement {
  providerId: string;
  displayName: string;
  assetClasses: string[];
  costTier: BrokerCostTier;
  paymentRequiredBeforeDemo: boolean;
  requiredEnvKeys: string[];
  optionalEnvKeys: string[];
  modeEnvKey?: string;
  expectedDemoModeValue?: string;
  enabledEnvKey?: string;
  setupNote: string;
}

export const BROKER_ONBOARDING_CATALOG: readonly BrokerOnboardingRequirement[] = [
  {
    providerId: 'ALPACA',
    displayName: 'Alpaca Markets (Paper API)',
    assetClasses: ['Equities', 'Crypto'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['ALPACA_API_KEY', 'ALPACA_API_SECRET'],
    optionalEnvKeys: ['ALPACA_PAPER', 'ALPACA_ENABLED'],
    modeEnvKey: 'ALPACA_PAPER',
    expectedDemoModeValue: 'true',
    enabledEnvKey: 'ALPACA_ENABLED',
    setupNote: 'Create a free Alpaca Paper Trading account and set ALPACA_PAPER=true with server-side API key/secret.',
  },
  {
    providerId: 'OANDA',
    displayName: 'OANDA v20 (fxPractice Demo)',
    assetClasses: ['Forex', 'Commodities'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['OANDA_API_TOKEN', 'OANDA_ACCOUNT_ID'],
    optionalEnvKeys: ['OANDA_ENVIRONMENT', 'OANDA_ENABLED'],
    modeEnvKey: 'OANDA_ENVIRONMENT',
    expectedDemoModeValue: 'practice',
    enabledEnvKey: 'OANDA_ENABLED',
    setupNote: 'Generate a personal API token from an OANDA fxPractice account and keep OANDA_ENVIRONMENT=practice.',
  },
  {
    providerId: 'BINANCE',
    displayName: 'Binance Spot Testnet',
    assetClasses: ['Crypto'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['BINANCE_API_KEY', 'BINANCE_API_SECRET'],
    optionalEnvKeys: ['BINANCE_USE_TESTNET', 'BINANCE_ENABLED'],
    modeEnvKey: 'BINANCE_USE_TESTNET',
    expectedDemoModeValue: 'true',
    enabledEnvKey: 'BINANCE_ENABLED',
    setupNote: 'Generate Spot Testnet keys at Binance testnet and keep BINANCE_USE_TESTNET=true.',
  },
  {
    providerId: 'BYBIT',
    displayName: 'Bybit v5 Unified Testnet',
    assetClasses: ['Crypto'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['BYBIT_API_KEY', 'BYBIT_API_SECRET'],
    optionalEnvKeys: ['BYBIT_USE_TESTNET', 'BYBIT_ACCOUNT_TYPE', 'BYBIT_ENABLED'],
    modeEnvKey: 'BYBIT_USE_TESTNET',
    expectedDemoModeValue: 'true',
    enabledEnvKey: 'BYBIT_ENABLED',
    setupNote: 'Create Bybit testnet API keys and keep BYBIT_USE_TESTNET=true.',
  },
  {
    providerId: 'OKX',
    displayName: 'OKX v5 Simulated Demo',
    assetClasses: ['Crypto'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_PASSPHRASE'],
    optionalEnvKeys: ['OKX_USE_DEMO', 'OKX_ACCOUNT_MODE', 'OKX_ENABLED'],
    modeEnvKey: 'OKX_USE_DEMO',
    expectedDemoModeValue: 'true',
    enabledEnvKey: 'OKX_ENABLED',
    setupNote: 'Create OKX simulated trading keys with passphrase and keep OKX_USE_DEMO=true.',
  },
  {
    providerId: 'DERIV',
    displayName: 'Deriv WebSocket API (Demo)',
    assetClasses: ['Forex', 'Commodities', 'Synthetic'],
    costTier: 'FREE_PAPER_DEMO',
    paymentRequiredBeforeDemo: false,
    requiredEnvKeys: ['DERIV_API_TOKEN'],
    optionalEnvKeys: ['DERIV_APP_ID', 'DERIV_ENABLED'],
    enabledEnvKey: 'DERIV_ENABLED',
    setupNote: 'Issue a demo-scoped Deriv API token (Trade/Read only, never Payments/Admin).',
  },
  {
    providerId: 'METAAPI_MT5',
    displayName: 'Exness / MT5 via MetaApi Cloud Bridge',
    assetClasses: ['Forex', 'Commodities', 'Indices'],
    costTier: 'LOW_DEPOSIT_OR_PAID_BRIDGE',
    paymentRequiredBeforeDemo: true,
    requiredEnvKeys: ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID'],
    optionalEnvKeys: ['METAAPI_REGION', 'METAAPI_ENVIRONMENT', 'METAAPI_ENABLED'],
    modeEnvKey: 'METAAPI_ENVIRONMENT',
    expectedDemoModeValue: 'demo',
    enabledEnvKey: 'METAAPI_ENABLED',
    setupNote: 'Provision MetaApi Cloud token and link an Exness/MT5 Demo account ID (METAAPI_ENVIRONMENT=demo).',
  },
  {
    providerId: 'IBKR',
    displayName: 'Interactive Brokers (Client Portal Paper)',
    assetClasses: ['Equities', 'Forex', 'Futures'],
    costTier: 'LOW_DEPOSIT_OR_PAID_BRIDGE',
    paymentRequiredBeforeDemo: true,
    requiredEnvKeys: ['IBKR_GATEWAY_URL', 'IBKR_ACCOUNT_ID'],
    optionalEnvKeys: ['IBKR_PAPER', 'IBKR_ENABLED'],
    modeEnvKey: 'IBKR_PAPER',
    expectedDemoModeValue: 'true',
    enabledEnvKey: 'IBKR_ENABLED',
    setupNote: 'Host IBKR Client Portal Gateway pointing at a Paper account with IBKR_PAPER=true.',
  },
  {
    providerId: 'FXPRO_MT5',
    displayName: 'FxPro MT5 Read-Only Demo Bridge',
    assetClasses: ['Forex', 'Commodities'],
    costTier: 'LOW_DEPOSIT_OR_PAID_BRIDGE',
    paymentRequiredBeforeDemo: true,
    requiredEnvKeys: ['FXPRO_MT5_LOGIN', 'FXPRO_MT5_BRIDGE_SHARED_SECRET'],
    optionalEnvKeys: ['FXPRO_MT5_SERVER', 'FXPRO_MT5_ALLOWED_DEMO_SERVERS', 'FXPRO_MT5_ENABLED'],
    enabledEnvKey: 'FXPRO_MT5_ENABLED',
    setupNote: 'Run the local Windows read-only MT5 bridge with a shared secret; never store MT5 passwords in ATLAS.',
  },
] as const;

export interface BrokerOnboardingItemStatus {
  providerId: string;
  displayName: string;
  assetClasses: string[];
  costTier: BrokerCostTier;
  paymentRequiredBeforeDemo: boolean;
  status: BrokerOnboardingStatus;
  missingEnvKeys: string[];
  presentEnvKeys: string[];
  demoModeSafe: boolean;
  setupNote: string;
}

export interface BrokerOnboardingReadinessReport {
  phase: 'PHASE_4_DEMO_BROKER_READY';
  liveTradingEnabled: boolean;
  liveGateLocked: boolean;
  totalSupported: number;
  readyForDemoCount: number;
  missingCredentialsCount: number;
  disabledCount: number;
  freeTierReadyCount: number;
  paidBridgePendingCount: number;
  items: BrokerOnboardingItemStatus[];
  nextStep: string;
}

export interface BrokerEnvInspectionInput {
  presentKeys: Record<string, boolean>;
  disabledKeys?: Record<string, boolean>;
  modeValues?: Record<string, string | undefined>;
  liveTradingEnabled: boolean;
}

export function evaluateBrokerOnboardingReadiness(
  input: BrokerEnvInspectionInput
): BrokerOnboardingReadinessReport {
  const items: BrokerOnboardingItemStatus[] = BROKER_ONBOARDING_CATALOG.map((req) => {
    const presentEnvKeys = req.requiredEnvKeys.filter((k) => Boolean(input.presentKeys[k]));
    const missingEnvKeys = req.requiredEnvKeys.filter((k) => !input.presentKeys[k]);
    const isExplicitlyDisabled = req.enabledEnvKey
      ? Boolean(input.disabledKeys?.[req.enabledEnvKey])
      : false;

    const rawMode = req.modeEnvKey ? input.modeValues?.[req.modeEnvKey]?.trim().toLowerCase() : undefined;
    const demoModeSafe =
      !req.modeEnvKey ||
      !req.expectedDemoModeValue ||
      !rawMode ||
      rawMode === req.expectedDemoModeValue.toLowerCase();

    let status: BrokerOnboardingStatus = 'MISSING_CREDENTIALS';
    if (isExplicitlyDisabled) {
      status = 'DISABLED';
    } else if (missingEnvKeys.length === 0 && demoModeSafe) {
      status = 'READY_FOR_DEMO';
    }

    return {
      providerId: req.providerId,
      displayName: req.displayName,
      assetClasses: req.assetClasses,
      costTier: req.costTier,
      paymentRequiredBeforeDemo: req.paymentRequiredBeforeDemo,
      status,
      missingEnvKeys,
      presentEnvKeys,
      demoModeSafe,
      setupNote: req.setupNote,
    };
  });

  const readyForDemoCount = items.filter((i) => i.status === 'READY_FOR_DEMO').length;
  const missingCredentialsCount = items.filter((i) => i.status === 'MISSING_CREDENTIALS').length;
  const disabledCount = items.filter((i) => i.status === 'DISABLED').length;
  const freeTierReadyCount = items.filter(
    (i) => i.costTier === 'FREE_PAPER_DEMO' && i.status === 'READY_FOR_DEMO'
  ).length;
  const paidBridgePendingCount = items.filter(
    (i) => i.paymentRequiredBeforeDemo && i.status !== 'READY_FOR_DEMO'
  ).length;

  const nextStep =
    readyForDemoCount > 0
      ? `${readyForDemoCount} demo broker connector(s) are ready for paper/sandbox verification while live trading stays locked.`
      : 'Add server-side credentials for a free paper/demo broker (e.g. Alpaca Paper, OANDA fxPractice, or OKX Demo) or complete paid bridge setup (MetaApi/IBKR/FxPro) to begin Phase 4 verification.';

  return {
    phase: 'PHASE_4_DEMO_BROKER_READY',
    liveTradingEnabled: input.liveTradingEnabled,
    liveGateLocked: !input.liveTradingEnabled,
    totalSupported: items.length,
    readyForDemoCount,
    missingCredentialsCount,
    disabledCount,
    freeTierReadyCount,
    paidBridgePendingCount,
    items,
    nextStep,
  };
}
