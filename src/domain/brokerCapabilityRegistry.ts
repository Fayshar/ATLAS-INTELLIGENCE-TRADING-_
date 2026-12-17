// Pure Domain Layer — Extensible Broker Connector Capability Registry,
// Acquisition Priority Order, Environment Separation & Risk Guardian Pre-Authorization Rules
// Zero I/O, Zero process.env, Zero framework dependencies.

import type { MarketAsset } from '../types/atlas.ts';

export type CoreBrokerIntegrationRole =
  | 'PRIMARY_FOREX'
  | 'CRYPTOCURRENCY'
  | 'MULTI_ASSET'
  | 'ADDITIONAL_FOREX'
  | 'EXTENSIBLE_EXTENSION';

export type BrokerVaultEnvironment = 'SANDBOX_PAPER' | 'LIVE_PRODUCTION';

export type SupportedBrokerOrderType = 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';

export interface BrokerCredentialFieldSpec {
  key: 'apiKey' | 'apiSecret' | 'apiToken' | 'accountId' | 'appId' | 'passphrase' | 'region' | 'serverName' | 'gatewayUrl' | 'brokerLabel';
  label: string;
  secret: boolean;
  required: boolean;
  placeholder: string;
  hint: string;
}

export interface BrokerEnvironmentEndpointSpec {
  environment: BrokerVaultEnvironment;
  label: string;
  keyringScope: 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';
  baseUrl: string;
  verificationPath: string;
  autoGenerationAllowed: false;
}

export interface BrokerConnectorCapabilitySpec {
  connectorId: string;
  integrationOrder: number;
  integrationRole: CoreBrokerIntegrationRole;
  displayName: string;
  shortTag: string;
  protocol: string;
  mappedExecutionProviderId: string;
  extensible: boolean;
  builtIn: boolean;
  readOnlyDemoOnly?: boolean;
  description: string;
  supportedAssetClasses: readonly MarketAsset['category'][];
  supportedOrderTypes: readonly SupportedBrokerOrderType[];
  supportsMargin: boolean;
  supportsFractionalQty: boolean;
  supportsPostOnlyMakerOnly: boolean;
  supportsStreamingFeed: boolean;
  supportsAccountSync: boolean;
  supportsOrderCancel: boolean;
  minOrderNotionalUsd: number;
  maxOrderNotionalUsd: number;
  rateLimitPerMin: number;
  sandboxEnvironment: BrokerEnvironmentEndpointSpec;
  liveEnvironment: BrokerEnvironmentEndpointSpec;
  credentialFields: readonly BrokerCredentialFieldSpec[];
  requiredEnvVars: readonly string[];
  riskGuardianPolicy: {
    requiresSignedRiskGrant: true;
    requireAsymmetricEcdsaSig: true;
    makerOnlyRecommendedOrRequired: boolean;
    mfaRequiredForLive: true;
    maxDefaultLeverage: number;
    liveCredentialsDeferredNotice: string;
  };
}

export interface CustomConnectorRegistrationInput {
  connectorId: string;
  displayName: string;
  protocol: string;
  description?: string;
  supportedAssetClasses: MarketAsset['category'][];
  supportedOrderTypes?: SupportedBrokerOrderType[];
  supportsMargin?: boolean;
  supportsFractionalQty?: boolean;
  supportsPostOnlyMakerOnly?: boolean;
  supportsStreamingFeed?: boolean;
  supportsAccountSync?: boolean;
  supportsOrderCancel?: boolean;
  minOrderNotionalUsd?: number;
  maxOrderNotionalUsd?: number;
  rateLimitPerMin?: number;
  sandboxBaseUrl: string;
  liveBaseUrl: string;
  verificationPath?: string;
  credentialFields?: BrokerCredentialFieldSpec[];
}

export interface ConnectorOrderCapabilityValidation {
  allowed: boolean;
  code:
    | 'CAPABILITY_APPROVED'
    | 'ASSET_CLASS_UNSUPPORTED'
    | 'ORDER_TYPE_UNSUPPORTED'
    | 'NOTIONAL_BELOW_MINIMUM'
    | 'NOTIONAL_ABOVE_CONNECTOR_MAX'
    | 'LIVE_ENVIRONMENT_LOCKED'
    | 'MAKER_ONLY_POST_ONLY_REQUIRED';
  reason: string;
}

export interface BrokerFourGateReadinessStatus {
  connectorId: string;
  integrationOrder: number;
  integrationRole: CoreBrokerIntegrationRole;
  displayName: string;
  gates: {
    credentialVault: {
      passed: boolean;
      sandboxSealed: boolean;
      liveSealed: boolean;
      liveGenerationBlocked: true;
      detail: string;
    };
    capabilityRegistry: {
      passed: boolean;
      protocol: string;
      assetClasses: readonly MarketAsset['category'][];
      orderTypes: readonly SupportedBrokerOrderType[];
      detail: string;
    };
    environmentSeparation: {
      passed: boolean;
      sandboxKeyRing: 'PAPER_RESEARCH';
      liveKeyRing: 'LIVE_PRODUCTION';
      isolationVerified: boolean;
      liveExecutionLocked: boolean;
      detail: string;
    };
    riskGuardianAuthorization: {
      passed: boolean;
      requiresSignedGrant: true;
      asymmetricEcdsaP256: true;
      killSwitchArmed: boolean;
      detail: string;
    };
  };
  overallReadyForSandbox: boolean;
  overallReadyForLive: boolean;
}

export type BrokerKeyRingScope = 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';

export const CORE_BROKER_CONNECTOR_CAPABILITIES: readonly BrokerConnectorCapabilitySpec[] = [
  {
    connectorId: 'EXNESS',
    integrationOrder: 1,
    integrationRole: 'PRIMARY_FOREX',
    displayName: 'Exness — Primary Forex & Metals',
    shortTag: 'Primary FX',
    protocol: 'MT5 REST Bridge (MetaApi) / FIX',
    mappedExecutionProviderId: 'METAAPI_MT5',
    extensible: true,
    builtIn: true,
    description:
      'Integration Priority #1: Primary Forex, XAU/USD Metals, Indices, and CFD bridge running via isolated Demo/Trial MT5 credentials before guarded live promotion.',
    supportedAssetClasses: ['Forex', 'Commodities', 'Crypto'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 2_000_000,
    rateLimitPerMin: 600,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'Exness Demo / MT5 Trial Account',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://mt-client-api-v1.new-york.agiliumtrade.ai',
      verificationPath: '/users/current/accounts',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'Exness Real MT5 Production (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://mt-client-api-v1.london.agiliumtrade.ai',
      verificationPath: '/users/current/accounts',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiToken',
        label: 'Bridge / MetaApi Auth Token',
        secret: true,
        required: true,
        placeholder: 'Exness MT5 bridge token',
        hint: 'Scoped Demo/Trial bridge token (no withdrawal rights)',
      },
      {
        key: 'accountId',
        label: 'Exness MT5 Account / Login ID',
        secret: false,
        required: true,
        placeholder: 'e.g. demo-mt5-account-id',
        hint: 'Demo MT5 account identifier',
      },
      {
        key: 'serverName',
        label: 'Exness MT5 Server',
        secret: false,
        required: false,
        placeholder: 'Exness-MT5Trial6',
        hint: 'Demo server name (e.g. Exness-MT5Trial*)',
      },
      {
        key: 'region',
        label: 'Bridge Region',
        secret: false,
        required: false,
        placeholder: 'new-york',
        hint: 'MetaApi cluster region (new-york / london)',
      },
    ],
    requiredEnvVars: ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 5,
      liveCredentialsDeferredNotice:
        'Live Exness credentials remain locked until Sandbox vault verification, environment separation, and Risk Guardian authorization pass.',
    },
  },
  {
    connectorId: 'BINANCE',
    integrationOrder: 2,
    integrationRole: 'CRYPTOCURRENCY',
    displayName: 'Binance — Cryptocurrency Spot & Testnet',
    shortTag: 'Crypto',
    protocol: 'REST v3 / SBE / WebSocket',
    mappedExecutionProviderId: 'BINANCE',
    extensible: true,
    builtIn: true,
    description:
      'Integration Priority #2: Cryptocurrency Spot & Perpetuals venue. Live trading credentials MUST NOT be generated yet; strictly Spot Testnet / Sandbox + Vault + Risk Guardian first.',
    supportedAssetClasses: ['Crypto'],
    supportedOrderTypes: ['MARKET', 'LIMIT', 'TWAP', 'ICEBERG'],
    supportsMargin: false,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: true,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 2_500_000,
    rateLimitPerMin: 1200,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'Binance Spot Testnet (testnet.binance.vision)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://testnet.binance.vision',
      verificationPath: '/api/v3/time',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'Binance Live Production (Credentials Deferred / Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://api.binance.com',
      verificationPath: '/api/v3/time',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiKey',
        label: 'Binance Testnet API Key',
        secret: true,
        required: true,
        placeholder: 'Spot Testnet API key',
        hint: 'Testnet only — do NOT supply or generate Binance live trading keys yet',
      },
      {
        key: 'apiSecret',
        label: 'Binance Testnet API Secret',
        secret: true,
        required: true,
        placeholder: 'Spot Testnet API secret',
        hint: 'Sealed in PAPER_RESEARCH AES-256-GCM envelope',
      },
    ],
    requiredEnvVars: ['BINANCE_API_KEY', 'BINANCE_API_SECRET'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: true,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 2,
      liveCredentialsDeferredNotice:
        'Binance live trading credentials are intentionally NOT generated. Only Spot Testnet keys may be stored until Vault, Capability Registry, Environment Separation, and Risk Guardian sign-off complete.',
    },
  },
  {
    connectorId: 'IBKR',
    integrationOrder: 3,
    integrationRole: 'MULTI_ASSET',
    displayName: 'Interactive Brokers — Broader Multi-Asset',
    shortTag: 'Multi-Asset',
    protocol: 'Client Portal Web API / FIX 4.2',
    mappedExecutionProviderId: 'IBKR',
    extensible: true,
    builtIn: true,
    description:
      'Integration Priority #3: Broader multi-asset institutional rail covering Global Equities, ETFs, FX, CME Futures, and Metals via Paper Gateway.',
    supportedAssetClasses: ['Equities', 'Forex', 'Commodities'],
    supportedOrderTypes: ['MARKET', 'LIMIT', 'TWAP', 'ICEBERG'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 5_000_000,
    rateLimitPerMin: 2000,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'IBKR Paper Trading Client Portal Gateway',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://localhost:5000',
      verificationPath: '/v1/api/iserver/auth/status',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'IBKR Live Institutional Gateway (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://localhost:5000',
      verificationPath: '/v1/api/iserver/auth/status',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'gatewayUrl',
        label: 'Client Portal Gateway URL',
        secret: false,
        required: true,
        placeholder: 'https://ibkr-paper-gateway.internal:5000',
        hint: 'HTTPS Gateway endpoint for IBKR Paper account',
      },
      {
        key: 'accountId',
        label: 'IBKR Paper Account ID',
        secret: true,
        required: true,
        placeholder: 'DU*******',
        hint: 'Paper account prefix DU* recommended',
      },
    ],
    requiredEnvVars: ['IBKR_GATEWAY_URL', 'IBKR_ACCOUNT_ID'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 4,
      liveCredentialsDeferredNotice:
        'IBKR live account credentials remain locked until Paper Gateway, Vault, Environment Separation, and Risk Guardian checks are verified.',
    },
  },
  {
    connectorId: 'OANDA',
    integrationOrder: 4,
    integrationRole: 'ADDITIONAL_FOREX',
    displayName: 'OANDA — Additional Forex & Metals (v20)',
    shortTag: 'Additional FX',
    protocol: 'v20 REST API / Streaming',
    mappedExecutionProviderId: 'OANDA',
    extensible: true,
    builtIn: true,
    description:
      'Integration Priority #4: Additional institutional FX & Gold/Silver CFD rail using OANDA fxPractice sandbox before live promotion.',
    supportedAssetClasses: ['Forex', 'Commodities'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 2_000_000,
    rateLimitPerMin: 1200,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'OANDA fxPractice (api-fxpractice.oanda.com)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://api-fxpractice.oanda.com',
      verificationPath: '/v3/accounts',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'OANDA fxTrade Production (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://api-fxtrade.oanda.com',
      verificationPath: '/v3/accounts',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiToken',
        label: 'OANDA v20 Personal Access Token',
        secret: true,
        required: true,
        placeholder: 'fxPractice API token',
        hint: 'Practice token from OANDA Manage API Access',
      },
      {
        key: 'accountId',
        label: 'OANDA fxPractice Account ID',
        secret: true,
        required: true,
        placeholder: '101-004-********-001',
        hint: 'Practice account identifier',
      },
    ],
    requiredEnvVars: ['OANDA_API_TOKEN', 'OANDA_ACCOUNT_ID'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 5,
      liveCredentialsDeferredNotice:
        'OANDA live fxTrade credentials remain locked until fxPractice vault sealing, environment separation, and Risk Guardian authorization pass.',
    },
  },
  // Extensible Secondary & Companion Connectors (Priority 5+)
  {
    connectorId: 'METAAPI_MT5',
    integrationOrder: 5,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'MetaApi MT4/MT5 Bridge (Shared Engine)',
    shortTag: 'MT5 Engine',
    protocol: 'REST / WebSocket Cloud Bridge',
    mappedExecutionProviderId: 'METAAPI_MT5',
    extensible: true,
    builtIn: true,
    description:
      'Shared MT4/MT5 cloud bridge backing Exness and CMA-compatible MT5 accounts.',
    supportedAssetClasses: ['Forex', 'Commodities', 'Crypto', 'Equities'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 1_500_000,
    rateLimitPerMin: 600,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'MetaApi Demo Environment',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://mt-client-api-v1.new-york.agiliumtrade.ai',
      verificationPath: '/users/current/accounts',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'MetaApi Live Environment (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://mt-client-api-v1.new-york.agiliumtrade.ai',
      verificationPath: '/users/current/accounts',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiToken',
        label: 'MetaApi Token',
        secret: true,
        required: true,
        placeholder: 'MetaApi token',
        hint: 'Demo cloud bridge token',
      },
      {
        key: 'accountId',
        label: 'MetaApi Account ID',
        secret: true,
        required: true,
        placeholder: 'UUID',
        hint: 'Provisioned MT4/MT5 account UUID',
      },
    ],
    requiredEnvVars: ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 5,
      liveCredentialsDeferredNotice:
        'Live MT5 credentials locked pending Vault, Environment Separation, and Risk Guardian checks.',
    },
  },
  {
    connectorId: 'ALPACA',
    integrationOrder: 6,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'Alpaca Markets (US Equities & Crypto)',
    shortTag: 'Equities Ext',
    protocol: 'REST v2 / WebSocket',
    mappedExecutionProviderId: 'ALPACA',
    extensible: true,
    builtIn: true,
    description:
      'Extensible US Equities, ETFs & Crypto Paper/Sandbox connector.',
    supportedAssetClasses: ['Equities', 'Crypto'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 2_000_000,
    rateLimitPerMin: 200,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'Alpaca Paper API (paper-api.alpaca.markets)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://paper-api.alpaca.markets',
      verificationPath: '/v2/clock',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'Alpaca Live API (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://api.alpaca.markets',
      verificationPath: '/v2/clock',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiKey',
        label: 'Alpaca Paper Key ID',
        secret: true,
        required: true,
        placeholder: 'PK...',
        hint: 'Paper trading key ID',
      },
      {
        key: 'apiSecret',
        label: 'Alpaca Paper Secret Key',
        secret: true,
        required: true,
        placeholder: 'Paper secret key',
        hint: 'Sealed in PAPER_RESEARCH keyring',
      },
    ],
    requiredEnvVars: ['ALPACA_API_KEY', 'ALPACA_API_SECRET'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 4,
      liveCredentialsDeferredNotice:
        'Live Alpaca credentials deferred until Paper vault & Risk Guardian sign-off.',
    },
  },
  {
    connectorId: 'BYBIT',
    integrationOrder: 7,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'Bybit v5 Unified (Crypto Extension)',
    shortTag: 'Crypto Ext',
    protocol: 'REST v5 / WebSocket',
    mappedExecutionProviderId: 'BYBIT',
    extensible: true,
    builtIn: true,
    description: 'Extensible cryptocurrency connector supporting Testnet v5 unified accounts.',
    supportedAssetClasses: ['Crypto'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: false,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: true,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 1_500_000,
    rateLimitPerMin: 600,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'Bybit Testnet (api-testnet.bybit.com)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://api-testnet.bybit.com',
      verificationPath: '/v5/market/time',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'Bybit Live Production (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://api.bybit.com',
      verificationPath: '/v5/market/time',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiKey',
        label: 'Bybit Testnet API Key',
        secret: true,
        required: true,
        placeholder: 'Testnet API key',
        hint: 'Testnet key only',
      },
      {
        key: 'apiSecret',
        label: 'Bybit Testnet API Secret',
        secret: true,
        required: true,
        placeholder: 'Testnet API secret',
        hint: 'Sealed in PAPER_RESEARCH keyring',
      },
    ],
    requiredEnvVars: ['BYBIT_API_KEY', 'BYBIT_API_SECRET'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: true,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 2,
      liveCredentialsDeferredNotice:
        'Live Bybit credentials locked; Testnet only.',
    },
  },
  {
    connectorId: 'OKX',
    integrationOrder: 8,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'OKX v5 Unified (Crypto Extension)',
    shortTag: 'Crypto Ext',
    protocol: 'REST v5 / WebSocket',
    mappedExecutionProviderId: 'OKX',
    extensible: true,
    builtIn: true,
    description: 'Extensible cryptocurrency connector supporting OKX simulated demo header mode.',
    supportedAssetClasses: ['Crypto'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: false,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: true,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 1_500_000,
    rateLimitPerMin: 600,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'OKX Simulated Demo (x-simulated-trading: 1)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://www.okx.com',
      verificationPath: '/api/v5/public/time',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'OKX Live Production (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://www.okx.com',
      verificationPath: '/api/v5/public/time',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiKey',
        label: 'OKX Demo API Key',
        secret: true,
        required: true,
        placeholder: 'OKX API key',
        hint: 'Demo trading API key',
      },
      {
        key: 'apiSecret',
        label: 'OKX Demo API Secret',
        secret: true,
        required: true,
        placeholder: 'OKX API secret',
        hint: 'Sealed in PAPER_RESEARCH keyring',
      },
      {
        key: 'passphrase',
        label: 'OKX API Passphrase',
        secret: true,
        required: true,
        placeholder: 'Passphrase',
        hint: 'Required by OKX v5 signing',
      },
    ],
    requiredEnvVars: ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_PASSPHRASE'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: true,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 2,
      liveCredentialsDeferredNotice:
        'Live OKX credentials locked; Simulated Demo mode only.',
    },
  },
  {
    connectorId: 'DERIV',
    integrationOrder: 9,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'Deriv WebSocket Trading API (Extension)',
    shortTag: 'WS Extension',
    protocol: 'WebSocket JSON-RPC v3',
    mappedExecutionProviderId: 'DERIV',
    extensible: true,
    builtIn: true,
    description: 'Extensible WebSocket connector for FX, Metals, Commodities & Virtual accounts.',
    supportedAssetClasses: ['Forex', 'Commodities', 'Crypto', 'Prediction'],
    supportedOrderTypes: ['MARKET', 'LIMIT'],
    supportsMargin: true,
    supportsFractionalQty: true,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: true,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 1_000_000,
    rateLimitPerMin: 300,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'Deriv Virtual / Demo Token',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'wss://ws.derivws.com/websockets/v3',
      verificationPath: '?app_id=1089',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'Deriv Real Token (Locked)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'wss://ws.derivws.com/websockets/v3',
      verificationPath: '?app_id=1089',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'apiToken',
        label: 'Deriv Virtual API Token',
        secret: true,
        required: true,
        placeholder: 'Virtual account token',
        hint: 'Virtual/Demo scoped token',
      },
      {
        key: 'appId',
        label: 'Deriv App ID',
        secret: false,
        required: false,
        placeholder: '1089',
        hint: 'Default 1089',
      },
    ],
    requiredEnvVars: ['DERIV_API_TOKEN'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 4,
      liveCredentialsDeferredNotice:
        'Live Deriv credentials locked; Virtual Demo token only.',
    },
  },
  {
    connectorId: 'FXPRO_MT5',
    integrationOrder: 10,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: 'FxPro — MetaTrader 5 Demo Bridge (Phase D2 Read-Only)',
    shortTag: 'MT5 Read-Only',
    protocol: 'Windows Python MT5 Bridge -> Signed HTTPS Telemetry',
    mappedExecutionProviderId: 'FXPRO_MT5',
    extensible: true,
    builtIn: true,
    readOnlyDemoOnly: true,
    description:
      'Phase D2 strictly read-only Demo observation adapter via dedicated Windows Python MetaTrader5 bridge. Zero order execution, zero SL/TP edits, zero passwords in ATLAS.',
    supportedAssetClasses: ['Forex', 'Commodities', 'Crypto', 'Equities'],
    supportedOrderTypes: [],
    supportsMargin: false,
    supportsFractionalQty: false,
    supportsPostOnlyMakerOnly: false,
    supportsStreamingFeed: true,
    supportsAccountSync: true,
    supportsOrderCancel: false,
    minOrderNotionalUsd: 10,
    maxOrderNotionalUsd: 0,
    rateLimitPerMin: 120,
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: 'FxPro-MT5 Demo Bridge (Read-Only Telemetry)',
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: 'https://atlas-cloud.internal/api/brokers/fxpro-mt5',
      verificationPath: '/status',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: 'FxPro Live Execution DISABLED (Phase D2 Read-Only Lock)',
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: 'https://atlas-cloud.internal/api/brokers/fxpro-mt5',
      verificationPath: '/status',
      autoGenerationAllowed: false,
    },
    credentialFields: [
      {
        key: 'serverName',
        label: 'FxPro MT5 Server Label',
        secret: false,
        required: true,
        placeholder: 'FxPro-MT5',
        hint: 'Demo server string (password stays strictly local on Windows host)',
      },
      {
        key: 'accountId',
        label: 'FxPro MT5 Demo Login (Optional Match)',
        secret: false,
        required: false,
        placeholder: 'Masked server-side login check',
        hint: 'Never enter or store MT5 password in ATLAS',
      },
    ],
    requiredEnvVars: ['FXPRO_MT5_SERVER', 'FXPRO_MT5_BRIDGE_SHARED_SECRET'],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 0,
      liveCredentialsDeferredNotice:
        'Phase D2 enforces strict READ-ONLY Demo observation. All order execution, close, modify, and live routing remain hard-blocked.',
    },
  },
];

export function normalizeBrokerConnectorId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!cleaned) return null;
  if (cleaned === 'EXNESS' || cleaned === 'EXNESS_MT5') return 'EXNESS';
  if (cleaned === 'FXPRO' || cleaned === 'FXPRO_MT5' || cleaned === 'FXPRO_METATRADER5') return 'FXPRO_MT5';
  if (cleaned === 'BINANCE' || cleaned === 'BINANCE_GLOBAL' || cleaned === 'BINANCE_INST') return 'BINANCE';
  if (cleaned === 'IBKR' || cleaned === 'INTERACTIVE_BROKERS') return 'IBKR';
  if (cleaned === 'OANDA' || cleaned === 'OANDA_GLOBAL') return 'OANDA';
  return cleaned;
}

export function getBrokerCapabilityRegistry(
  customConnectors: readonly BrokerConnectorCapabilitySpec[] = []
): BrokerConnectorCapabilitySpec[] {
  const byId = new Map<string, BrokerConnectorCapabilitySpec>();
  for (const spec of CORE_BROKER_CONNECTOR_CAPABILITIES) {
    byId.set(spec.connectorId, spec);
  }
  for (const custom of customConnectors) {
    if (custom && custom.connectorId && !byId.has(custom.connectorId)) {
      byId.set(custom.connectorId, custom);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.integrationOrder - b.integrationOrder);
}

export function resolveBrokerCapability(
  connectorIdOrAlias: unknown,
  customConnectors: readonly BrokerConnectorCapabilitySpec[] = []
): BrokerConnectorCapabilitySpec | null {
  const normalized = normalizeBrokerConnectorId(connectorIdOrAlias);
  if (!normalized) return null;
  const all = getBrokerCapabilityRegistry(customConnectors);
  return (
    all.find(
      (c) => c.connectorId === normalized || c.mappedExecutionProviderId === normalized
    ) ?? null
  );
}

export function buildCustomConnectorSpec(
  input: CustomConnectorRegistrationInput,
  existingConnectors: readonly BrokerConnectorCapabilitySpec[] = []
): BrokerConnectorCapabilitySpec {
  const normalizedId = normalizeBrokerConnectorId(input.connectorId);
  if (!normalizedId || normalizedId.length < 2 || normalizedId.length > 32) {
    throw new Error('INVALID_CONNECTOR_ID: Connector ID must be 2-32 alphanumeric/underscore characters.');
  }
  const allExisting = getBrokerCapabilityRegistry(existingConnectors);
  if (allExisting.some((c) => c.connectorId === normalizedId)) {
    throw new Error(`DUPLICATE_CONNECTOR_ID: Connector '${normalizedId}' is already registered.`);
  }
  const nextOrder =
    allExisting.reduce((max, c) => Math.max(max, c.integrationOrder), 9) + 1;

  return {
    connectorId: normalizedId,
    integrationOrder: nextOrder,
    integrationRole: 'EXTENSIBLE_EXTENSION',
    displayName: input.displayName.trim(),
    shortTag: 'Extensible',
    protocol: input.protocol.trim() || 'REST / WebSocket',
    mappedExecutionProviderId: normalizedId,
    extensible: true,
    builtIn: false,
    description:
      input.description?.trim() ||
      `Extensible broker connector registered dynamically at order #${nextOrder}.`,
    supportedAssetClasses:
      input.supportedAssetClasses.length > 0 ? input.supportedAssetClasses : ['Forex'],
    supportedOrderTypes:
      input.supportedOrderTypes && input.supportedOrderTypes.length > 0
        ? input.supportedOrderTypes
        : ['MARKET', 'LIMIT'],
    supportsMargin: input.supportsMargin ?? true,
    supportsFractionalQty: input.supportsFractionalQty ?? true,
    supportsPostOnlyMakerOnly: input.supportsPostOnlyMakerOnly ?? false,
    supportsStreamingFeed: input.supportsStreamingFeed ?? false,
    supportsAccountSync: input.supportsAccountSync ?? true,
    supportsOrderCancel: input.supportsOrderCancel ?? true,
    minOrderNotionalUsd: Math.max(1, input.minOrderNotionalUsd ?? 10),
    maxOrderNotionalUsd: Math.max(100, input.maxOrderNotionalUsd ?? 1_000_000),
    rateLimitPerMin: Math.max(10, input.rateLimitPerMin ?? 300),
    sandboxEnvironment: {
      environment: 'SANDBOX_PAPER',
      label: `${input.displayName.trim()} Sandbox / Paper`,
      keyringScope: 'PAPER_RESEARCH',
      baseUrl: input.sandboxBaseUrl.trim(),
      verificationPath: input.verificationPath?.trim() || '/health',
      autoGenerationAllowed: false,
    },
    liveEnvironment: {
      environment: 'LIVE_PRODUCTION',
      label: `${input.displayName.trim()} Live Production (Locked)`,
      keyringScope: 'LIVE_PRODUCTION',
      baseUrl: input.liveBaseUrl.trim(),
      verificationPath: input.verificationPath?.trim() || '/health',
      autoGenerationAllowed: false,
    },
    credentialFields:
      input.credentialFields && input.credentialFields.length > 0
        ? input.credentialFields
        : [
            {
              key: 'apiKey',
              label: 'Sandbox API Key',
              secret: true,
              required: true,
              placeholder: 'Sandbox API key',
              hint: 'Sandbox/Paper key only',
            },
            {
              key: 'apiSecret',
              label: 'Sandbox API Secret',
              secret: true,
              required: true,
              placeholder: 'Sandbox API secret',
              hint: 'Encrypted in PAPER_RESEARCH keyring',
            },
          ],
    requiredEnvVars: [`${normalizedId}_API_KEY`, `${normalizedId}_API_SECRET`],
    riskGuardianPolicy: {
      requiresSignedRiskGrant: true,
      requireAsymmetricEcdsaSig: true,
      makerOnlyRecommendedOrRequired: input.supportsPostOnlyMakerOnly ?? false,
      mfaRequiredForLive: true,
      maxDefaultLeverage: 4,
      liveCredentialsDeferredNotice:
        'Live credentials for extensible connectors remain locked until Vault, Environment Separation, and Risk Guardian gates pass.',
    },
  };
}

export function validateConnectorOrderCapability(
  spec: BrokerConnectorCapabilitySpec,
  params: {
    assetClass: MarketAsset['category'];
    orderType: SupportedBrokerOrderType;
    notionalUsd: number;
    environment: BrokerVaultEnvironment;
    liveTradingEnabled: boolean;
    postOnly?: boolean;
  }
): ConnectorOrderCapabilityValidation {
  if (spec.readOnlyDemoOnly) {
    return {
      allowed: false,
      code: 'ORDER_TYPE_UNSUPPORTED',
      reason: `READ_ONLY_PHASE_LOCK: ${spec.connectorId} is strictly read-only Demo observation in Phase D2 (zero order execution permitted).`,
    };
  }

  if (params.environment === 'LIVE_PRODUCTION' && !params.liveTradingEnabled) {
    return {
      allowed: false,
      code: 'LIVE_ENVIRONMENT_LOCKED',
      reason: `ENVIRONMENT_LOCKED: ${spec.connectorId} LIVE_PRODUCTION is blocked while ATLAS_LIVE_TRADING_ENABLED !== "true". Route via SANDBOX_PAPER only.`,
    };
  }

  if (!spec.supportedAssetClasses.includes(params.assetClass)) {
    return {
      allowed: false,
      code: 'ASSET_CLASS_UNSUPPORTED',
      reason: `CAPABILITY_VETO: ${spec.connectorId} (${spec.integrationRole}) does not support asset class ${params.assetClass} (supported: ${spec.supportedAssetClasses.join(', ')}).`,
    };
  }

  if (!spec.supportedOrderTypes.includes(params.orderType)) {
    return {
      allowed: false,
      code: 'ORDER_TYPE_UNSUPPORTED',
      reason: `CAPABILITY_VETO: ${spec.connectorId} does not support order type ${params.orderType} (supported: ${spec.supportedOrderTypes.join(', ')}).`,
    };
  }

  if (
    params.environment === 'LIVE_PRODUCTION' &&
    spec.riskGuardianPolicy.makerOnlyRecommendedOrRequired &&
    (params.orderType !== 'LIMIT' || params.postOnly !== true)
  ) {
    return {
      allowed: false,
      code: 'MAKER_ONLY_POST_ONLY_REQUIRED',
      reason: `CAPABILITY_POLICY: ${spec.connectorId} requires LIMIT postOnly=true under maker-only safety policy.`,
    };
  }

  if (!Number.isFinite(params.notionalUsd) || params.notionalUsd <= 0 || params.notionalUsd < spec.minOrderNotionalUsd) {
    return {
      allowed: false,
      code: 'NOTIONAL_BELOW_MINIMUM',
      reason:
        !Number.isFinite(params.notionalUsd) || params.notionalUsd <= 0
          ? `CAPABILITY_VETO: Order notional must be a positive finite USD amount for ${spec.connectorId}.`
          : `CAPABILITY_VETO: Order notional $${params.notionalUsd.toFixed(2)} is below ${spec.connectorId} minimum ($${spec.minOrderNotionalUsd}).`,
    };
  }

  if (params.notionalUsd > spec.maxOrderNotionalUsd) {
    return {
      allowed: false,
      code: 'NOTIONAL_ABOVE_CONNECTOR_MAX',
      reason: `CAPABILITY_VETO: Order notional $${params.notionalUsd.toLocaleString()} exceeds ${spec.connectorId} ceiling ($${spec.maxOrderNotionalUsd.toLocaleString()}).`,
    };
  }

  return {
    allowed: true,
    code: 'CAPABILITY_APPROVED',
    reason: `Capability Registry cleared ${spec.connectorId} (${spec.protocol}) for ${params.orderType} in ${params.environment}.`,
  };
}

export function evaluateBrokerFourGateReadiness(params: {
  spec: BrokerConnectorCapabilitySpec;
  sandboxVaultSealed: boolean;
  sandboxEnvConfigured: boolean;
  sandboxKeyVersion?: string | null;
  liveVaultSealed: boolean;
  environmentIsolationVerified: boolean;
  liveTradingEnabled: boolean;
  killSwitchArmed: boolean;
  ecdsaSigningReady: boolean;
}): BrokerFourGateReadinessStatus {
  const { spec } = params;
  const hasSandboxCreds = params.sandboxVaultSealed || params.sandboxEnvConfigured;

  const credentialVaultPassed = hasSandboxCreds && !params.liveVaultSealed;
  const environmentSeparationPassed =
    params.environmentIsolationVerified && !params.liveTradingEnabled;
  const guardianPassed = params.killSwitchArmed && params.ecdsaSigningReady;

  return {
    connectorId: spec.connectorId,
    integrationOrder: spec.integrationOrder,
    integrationRole: spec.integrationRole,
    displayName: spec.displayName,
    gates: {
      credentialVault: {
        passed: hasSandboxCreds,
        sandboxSealed: params.sandboxVaultSealed,
        liveSealed: params.liveVaultSealed,
        liveGenerationBlocked: true,
        detail: params.sandboxVaultSealed
          ? `Sandbox credentials sealed in AES-256-GCM Vault (${params.sandboxKeyVersion ?? 'v1'})`
          : params.sandboxEnvConfigured
          ? 'Sandbox credentials resolved from server environment secrets'
          : 'Awaiting Sandbox/Demo credentials (live keys intentionally deferred)',
      },
      capabilityRegistry: {
        passed: true,
        protocol: spec.protocol,
        assetClasses: spec.supportedAssetClasses,
        orderTypes: spec.supportedOrderTypes,
        detail: `Registered priority #${spec.integrationOrder} (${spec.integrationRole}) · ${spec.supportedAssetClasses.join(', ')}`,
      },
      environmentSeparation: {
        passed: params.environmentIsolationVerified,
        sandboxKeyRing: 'PAPER_RESEARCH',
        liveKeyRing: 'LIVE_PRODUCTION',
        isolationVerified: params.environmentIsolationVerified,
        liveExecutionLocked: !params.liveTradingEnabled,
        detail: !params.liveTradingEnabled
          ? 'PAPER_RESEARCH & LIVE_PRODUCTION key rings isolated · Live locked'
          : 'Dual key-ring isolation verified · Live unlocked',
      },
      riskGuardianAuthorization: {
        passed: guardianPassed,
        requiresSignedGrant: true,
        asymmetricEcdsaP256: true,
        killSwitchArmed: params.killSwitchArmed,
        detail: guardianPassed
          ? 'Risk Guardian ECDSA-P256 Grant Pipeline ARMED'
          : !params.killSwitchArmed
          ? 'Kill Switch halted — new Risk Grants blocked'
          : 'ECDSA Risk Signing Authority initializing',
      },
    },
    overallReadyForSandbox:
      credentialVaultPassed &&
      environmentSeparationPassed &&
      guardianPassed,
    overallReadyForLive:
      params.liveTradingEnabled &&
      params.liveVaultSealed &&
      environmentSeparationPassed &&
      guardianPassed,
  };
}

// ---------------------------------------------------------------------------
// Exness MT5 Priority #1 Readiness, Instrument Specs & Retcode Classification
// ---------------------------------------------------------------------------

export interface ExnessMt5InstrumentSpec {
  atlasSymbol: string;
  mt5Symbol: string;
  contractSize: number;
  lotStep: number;
  minLot: number;
  maxLot: number;
  tickSize: number;
  stopsLevelPoints: number;
  freezeLevelPoints: number;
  typicalSpreadPips: number;
  commissionPerLotUsd: number;
  swapLongPoints: number;
  swapShortPoints: number;
  tripleSwapDay: 'WEDNESDAY';
}

export const EXNESS_MT5_INSTRUMENT_SPECS: readonly ExnessMt5InstrumentSpec[] = [
  {
    atlasSymbol: 'EUR/USD',
    mt5Symbol: 'EURUSDm',
    contractSize: 100_000,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 200,
    tickSize: 0.00001,
    stopsLevelPoints: 10,
    freezeLevelPoints: 5,
    typicalSpreadPips: 0.2,
    commissionPerLotUsd: 7.0,
    swapLongPoints: -5.4,
    swapShortPoints: 1.8,
    tripleSwapDay: 'WEDNESDAY',
  },
  {
    atlasSymbol: 'GBP/USD',
    mt5Symbol: 'GBPUSDm',
    contractSize: 100_000,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 200,
    tickSize: 0.00001,
    stopsLevelPoints: 12,
    freezeLevelPoints: 5,
    typicalSpreadPips: 0.4,
    commissionPerLotUsd: 7.0,
    swapLongPoints: -3.2,
    swapShortPoints: -0.9,
    tripleSwapDay: 'WEDNESDAY',
  },
  {
    atlasSymbol: 'USD/JPY',
    mt5Symbol: 'USDJPYm',
    contractSize: 100_000,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 200,
    tickSize: 0.001,
    stopsLevelPoints: 12,
    freezeLevelPoints: 5,
    typicalSpreadPips: 0.3,
    commissionPerLotUsd: 7.0,
    swapLongPoints: 6.2,
    swapShortPoints: -14.1,
    tripleSwapDay: 'WEDNESDAY',
  },
  {
    atlasSymbol: 'XAU/USD',
    mt5Symbol: 'XAUUSDm',
    contractSize: 100,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 100,
    tickSize: 0.01,
    stopsLevelPoints: 25,
    freezeLevelPoints: 10,
    typicalSpreadPips: 1.6,
    commissionPerLotUsd: 7.0,
    swapLongPoints: -18.5,
    swapShortPoints: 8.4,
    tripleSwapDay: 'WEDNESDAY',
  },
  {
    atlasSymbol: 'BTC/USD',
    mt5Symbol: 'BTCUSDm',
    contractSize: 1,
    lotStep: 0.01,
    minLot: 0.01,
    maxLot: 50,
    tickSize: 0.01,
    stopsLevelPoints: 50,
    freezeLevelPoints: 20,
    typicalSpreadPips: 18.0,
    commissionPerLotUsd: 0,
    swapLongPoints: -25.0,
    swapShortPoints: -25.0,
    tripleSwapDay: 'WEDNESDAY',
  },
];

export type ExnessMt5RetcodeCategory =
  | 'FILLED'
  | 'PLACED'
  | 'PARTIAL_FILL'
  | 'REQUOTE_NO_BLIND_RETRY'
  | 'EXCHANGE_REJECTED'
  | 'UNKNOWN_RETCODE';

export interface ExnessMt5RetcodeClassification {
  accepted: boolean;
  status: 'NEW' | 'PARTIALLY_FILLED' | 'FILLED' | 'REJECTED';
  retryable: false;
  category: ExnessMt5RetcodeCategory;
  reason: string;
}

export function classifyExnessMt5Retcode(
  numericCode?: number,
  stringCode?: string
): ExnessMt5RetcodeClassification {
  const codeStr = (stringCode ?? '').toUpperCase();
  if (numericCode === 10010 || codeStr === 'TRADE_RETCODE_DONE_PARTIAL') {
    return {
      accepted: true,
      status: 'PARTIALLY_FILLED',
      retryable: false,
      category: 'PARTIAL_FILL',
      reason: 'MT5 TRADE_RETCODE_DONE_PARTIAL (10010): order partially executed.',
    };
  }
  if (numericCode === 0 || numericCode === 10009 || codeStr === 'TRADE_RETCODE_DONE') {
    return {
      accepted: true,
      status: 'FILLED',
      retryable: false,
      category: 'FILLED',
      reason: 'MT5 TRADE_RETCODE_DONE (10009): request completed.',
    };
  }
  if (numericCode === 10008 || codeStr === 'TRADE_RETCODE_PLACED') {
    return {
      accepted: true,
      status: 'NEW',
      retryable: false,
      category: 'PLACED',
      reason: 'MT5 TRADE_RETCODE_PLACED (10008): pending order placed.',
    };
  }
  if (
    numericCode === 10004 ||
    numericCode === 10020 ||
    numericCode === 10021 ||
    codeStr === 'TRADE_RETCODE_REQUOTE' ||
    codeStr === 'TRADE_RETCODE_PRICE_CHANGED' ||
    codeStr === 'TRADE_RETCODE_PRICE_OFF'
  ) {
    return {
      accepted: false,
      status: 'REJECTED',
      retryable: false,
      category: 'REQUOTE_NO_BLIND_RETRY',
      reason: `MT5 Requote/Price Change (${numericCode ?? codeStr}): rejected safely with zero blind retry.`,
    };
  }
  if (
    numericCode === 10006 ||
    numericCode === 10014 ||
    numericCode === 10016 ||
    numericCode === 10017 ||
    numericCode === 10019 ||
    codeStr === 'TRADE_RETCODE_REJECT' ||
    codeStr === 'TRADE_RETCODE_INVALID_VOLUME' ||
    codeStr === 'TRADE_RETCODE_INVALID_STOPS' ||
    codeStr === 'TRADE_RETCODE_TRADE_DISABLED' ||
    codeStr === 'TRADE_RETCODE_NO_MONEY'
  ) {
    return {
      accepted: false,
      status: 'REJECTED',
      retryable: false,
      category: 'EXCHANGE_REJECTED',
      reason: `MT5 Exchange Rejection (${numericCode ?? codeStr}): deterministic veto.`,
    };
  }
  if (numericCode === undefined && !codeStr) {
    return {
      accepted: true,
      status: 'NEW',
      retryable: false,
      category: 'PLACED',
      reason: 'MT5 HTTP 200 acceptance without numericCode.',
    };
  }
  return {
    accepted: false,
    status: 'REJECTED',
    retryable: false,
    category: 'UNKNOWN_RETCODE',
    reason: `Unrecognized MT5 retcode (${numericCode ?? codeStr}): treated as safe reject.`,
  };
}

export interface ExnessMt5ReadinessReport {
  connectorId: 'EXNESS';
  mappedExecutionProviderId: 'METAAPI_MT5';
  evaluatedAtIso: string;
  liveExecutionLocked: boolean;
  readOnlyTelemetryActive: boolean;
  serverCompatibility: {
    serverName: string;
    accountMode: 'DEMO_TRIAL' | 'LIVE_BLOCKED' | 'UNCONFIGURED';
    nettingHedgingMode: 'HEDGING' | 'NETTING';
    tradeAllowed: boolean;
    leverage: number;
    compatible: boolean;
    reason: string;
  };
  sessionWindow: {
    fxMetalsOpen: boolean;
    cryptoOpen: boolean;
    tripleSwapActive: boolean;
    statusLabel: 'OPEN_STANDARD' | 'WEEKEND_FX_CLOSED' | 'TRIPLE_SWAP_ROLLOVER';
  };
  marginAndStopOut: {
    equityUsd: number;
    marginUsedUsd: number;
    freeMarginUsd: number;
    marginLevelPct: number;
    marginCallLevelPct: number;
    stopOutLevelPct: number;
    health: 'HEALTHY' | 'MARGIN_CALL_RISK' | 'STOP_OUT_CRITICAL';
  };
  retcodeHandlingReady: true;
  instrumentSpecsCount: number;
  instrumentSpecs: readonly ExnessMt5InstrumentSpec[];
}

export function evaluateExnessMt5Readiness(params: {
  serverName?: string | null;
  configured: boolean;
  tradeAllowed?: boolean;
  nettingHedgingMode?: 'HEDGING' | 'NETTING';
  leverage?: number;
  equityUsd: number;
  marginUsedUsd: number;
  freeMarginUsd: number;
  liveTradingEnabled: boolean;
  nowMs?: number;
}): ExnessMt5ReadinessReport {
  const nowMs = params.nowMs ?? Date.now();
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay();
  const utcHour = d.getUTCHours();

  const serverName = (params.serverName ?? '').trim() || 'Exness-MT5Trial';
  const isTrialServer = /trial|demo/i.test(serverName);
  const isRealServer = /real|live/i.test(serverName) && !isTrialServer;

  const accountMode: ExnessMt5ReadinessReport['serverCompatibility']['accountMode'] = !params.configured
    ? 'UNCONFIGURED'
    : isRealServer && !params.liveTradingEnabled
    ? 'LIVE_BLOCKED'
    : 'DEMO_TRIAL';

  const tradeAllowed = Boolean(params.tradeAllowed);
  const compatible =
    accountMode !== 'LIVE_BLOCKED' &&
    (!params.configured || isTrialServer || params.liveTradingEnabled);

  const fxClosed =
    (utcDay === 5 && utcHour >= 22) ||
    utcDay === 6 ||
    (utcDay === 0 && utcHour < 22);
  const tripleSwapActive = utcDay === 3 && utcHour >= 21;

  const equityUsd = Math.max(0, Number(params.equityUsd) || 0);
  const marginUsedUsd = Math.max(0, Number(params.marginUsedUsd) || 0);
  const freeMarginUsd = Math.max(0, Number(params.freeMarginUsd) || 0);
  const marginLevelPct =
    marginUsedUsd > 1e-6 ? Number(((equityUsd / marginUsedUsd) * 100).toFixed(2)) : 9999;
  const marginCallLevelPct = 60;
  const stopOutLevelPct = 20;
  const marginHealth: ExnessMt5ReadinessReport['marginAndStopOut']['health'] =
    marginLevelPct <= stopOutLevelPct
      ? 'STOP_OUT_CRITICAL'
      : marginLevelPct <= marginCallLevelPct
      ? 'MARGIN_CALL_RISK'
      : 'HEALTHY';

  return {
    connectorId: 'EXNESS',
    mappedExecutionProviderId: 'METAAPI_MT5',
    evaluatedAtIso: d.toISOString(),
    liveExecutionLocked: !params.liveTradingEnabled,
    readOnlyTelemetryActive: !params.liveTradingEnabled || !tradeAllowed,
    serverCompatibility: {
      serverName,
      accountMode,
      nettingHedgingMode: params.nettingHedgingMode ?? 'HEDGING',
      tradeAllowed,
      leverage: Math.max(1, Math.min(200, Math.round(params.leverage ?? 5))),
      compatible,
      reason:
        accountMode === 'UNCONFIGURED'
          ? 'Awaiting Exness MT5 Demo/Trial credentials in Vault or server environment; read-only telemetry armed.'
          : accountMode === 'LIVE_BLOCKED'
          ? 'Real Exness server blocked while ATLAS_LIVE_TRADING_ENABLED !== "true".'
          : `Compatible Exness MT5 Trial/Demo topology (${serverName}) with read-only monitoring active.`,
    },
    sessionWindow: {
      fxMetalsOpen: !fxClosed,
      cryptoOpen: true,
      tripleSwapActive,
      statusLabel: fxClosed
        ? 'WEEKEND_FX_CLOSED'
        : tripleSwapActive
        ? 'TRIPLE_SWAP_ROLLOVER'
        : 'OPEN_STANDARD',
    },
    marginAndStopOut: {
      equityUsd: Number(equityUsd.toFixed(2)),
      marginUsedUsd: Number(marginUsedUsd.toFixed(2)),
      freeMarginUsd: Number(freeMarginUsd.toFixed(2)),
      marginLevelPct,
      marginCallLevelPct,
      stopOutLevelPct,
      health: marginHealth,
    },
    retcodeHandlingReady: true,
    instrumentSpecsCount: EXNESS_MT5_INSTRUMENT_SPECS.length,
    instrumentSpecs: EXNESS_MT5_INSTRUMENT_SPECS,
  };
}

