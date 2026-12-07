import {
  type ApprovedBrokerProviderId,
  type UgandaBrokerLicensingTier,
  type UgandaRecommendedRole,
  getApprovedBrokerPublicConfigs,
  redactSecretsFromText,
  validateApprovedProviderConnection,
} from './brokerConfigUtility.ts';

export type UgandaBrokerProviderId =
  | 'ALPACA'
  | 'DERIV'
  | 'BINANCE_GLOBAL'
  | 'OANDA_GLOBAL'
  | 'BYBIT'
  | 'OKX'
  | 'METAAPI_MT5'
  | 'IBKR'
  | 'EXNESS';

export type ProviderConnectionState =
  | 'CONNECTED_LIVE'
  | 'CONNECTED_PAPER_SANDBOX'
  | 'PUBLIC_PING_ONLY'
  | 'MISSING_SERVER_CREDENTIALS'
  | 'MANUAL_TERMINAL_ONLY'
  | 'ERROR';

export interface UgandaPersonalBrokerStatus {
  providerId: UgandaBrokerProviderId;
  providerName: string;
  eligibleInUganda: boolean;
  recommendedRole: UgandaRecommendedRole;
  nonRecommendedInUganda: boolean;
  p2pMobileMoneyProhibited: boolean;
  ugandaComplianceWarning: string | null;
  licensingCategory: UgandaBrokerLicensingTier | 'MOBILE_MONEY_MT5_MANUAL';
  regulatoryNote: string;
  minDepositUsd: number;
  fundingRails: string[];
  assetClasses: string[];
  accountTierSupported: string;
  environmentMode: 'PAPER_OR_DEMO' | 'LIVE' | 'PUBLIC_ONLY' | 'MANUAL_ONLY';
  configuredViaServerEnv: boolean;
  requiredEnvVars: string[];
  connectionState: ProviderConnectionState;
  supportsDirectApiExecution: boolean;
  maskedAccountHint: string | null;
  lastProbedAtIso: string | null;
  lastLatencyMs: number | null;
  statusDetail: string;
  setupSteps: string[];
}

interface NonApprovedProbeCacheEntry {
  connectionState: ProviderConnectionState;
  maskedAccountHint: string | null;
  lastProbedAtIso: string;
  lastProbedAtMs: number;
  lastLatencyMs: number;
  statusDetail: string;
}

const PROBE_TTL_MS = 5 * 60 * 1000;
const manualProbeCache = new Map<'EXNESS', NonApprovedProbeCacheEntry>();

function toUgandaConnectionState(
  status: string,
  configured: boolean,
  environmentMode: 'PAPER_SANDBOX' | 'LIVE'
): ProviderConnectionState {
  if (
    status === 'CONNECTED_LIVE' ||
    status === 'CONNECTED_PAPER_SANDBOX' ||
    status === 'PUBLIC_PING_ONLY' ||
    status === 'MISSING_SERVER_CREDENTIALS' ||
    status === 'ERROR'
  ) {
    return status;
  }
  if (!configured) return 'MISSING_SERVER_CREDENTIALS';
  return environmentMode === 'LIVE' ? 'CONNECTED_LIVE' : 'CONNECTED_PAPER_SANDBOX';
}

export function getUgandaPersonalBrokerStatuses(): UgandaPersonalBrokerStatus[] {
  const nowEnv = process.env;
  const approvedConfigs = getApprovedBrokerPublicConfigs();
  const approvedById = new Map<ApprovedBrokerProviderId, (typeof approvedConfigs)[number]>(
    approvedConfigs.map((cfg) => [cfg.providerId, cfg])
  );

  const alpaca = approvedById.get('ALPACA')!;
  const deriv = approvedById.get('DERIV')!;
  const binance = approvedById.get('BINANCE')!;
  const oanda = approvedById.get('OANDA')!;
  const bybit = approvedById.get('BYBIT')!;
  const okx = approvedById.get('OKX')!;
  const metaApi = approvedById.get('METAAPI_MT5')!;
  const ibkr = approvedById.get('IBKR')!;

  const exnessEntry = manualProbeCache.get('EXNESS');
  const exnessCached =
    exnessEntry && Date.now() - exnessEntry.lastProbedAtMs <= PROBE_TTL_MS
      ? exnessEntry
      : undefined;

  return [
    {
      providerId: 'METAAPI_MT5',
      providerName: 'MT4/MT5 Cloud Bridge (Exness, HFM, XM, CMTrading & CMA MT5)',
      eligibleInUganda: true,
      recommendedRole: metaApi.recommendedRole,
      nonRecommendedInUganda: metaApi.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: metaApi.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: metaApi.ugandaComplianceWarning,
      licensingCategory: 'CMA_COMPATIBLE_MT5_BRIDGE',
      regulatoryNote: metaApi.regulatorySummary,
      minDepositUsd: metaApi.minDepositUsd,
      fundingRails: [...metaApi.fundingRails],
      assetClasses: ['Forex', 'Gold/Commodities', 'Indices', 'Crypto CFDs'],
      accountTierSupported: 'CMA-Licensed & Uganda Mobile-Money MT4/MT5 Accounts',
      environmentMode: metaApi.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: metaApi.configured,
      requiredEnvVars: ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID', 'METAAPI_REGION'],
      connectionState: toUgandaConnectionState(
        metaApi.connectionStatus,
        metaApi.configured,
        metaApi.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: metaApi.maskedCredentialHint,
      lastProbedAtIso: metaApi.lastValidatedAtIso,
      lastLatencyMs: metaApi.lastLatencyMs,
      statusDetail: metaApi.configured
        ? metaApi.statusDetail
        : 'Automated REST bridge for MT4/MT5 brokers popular in Uganda (Exness, HFM, XM, CMTrading, Scope Markets, or CMA-regulated MT5 accounts).',
      setupSteps: [
        'Open a demo or Mobile-Money live MT4/MT5 account on Exness, HFM, XM, CMTrading, or a CMA-licensed MT5 dealer.',
        'Connect your MT4/MT5 login in MetaApi Cloud (free developer tier available) to obtain an account ID & API token.',
        'Add METAAPI_TOKEN, METAAPI_ACCOUNT_ID, and optional METAAPI_REGION="london" to Server Secrets.',
      ],
    },
    {
      providerId: 'DERIV',
      providerName: 'Deriv (FX, Gold, Commodities, Crypto, Synthetics)',
      eligibleInUganda: true,
      recommendedRole: deriv.recommendedRole,
      nonRecommendedInUganda: deriv.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: deriv.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: deriv.ugandaComplianceWarning,
      licensingCategory: 'INTERNATIONAL_OFFSHORE',
      regulatoryNote: deriv.regulatorySummary,
      minDepositUsd: deriv.minDepositUsd,
      fundingRails: [...deriv.fundingRails],
      assetClasses: ['Forex', 'Gold/Silver', 'Commodities', 'Crypto CFDs', 'Synthetic Indices'],
      accountTierSupported: 'Individual Personal (Uganda Eligible, $5 Min)',
      environmentMode: 'PAPER_OR_DEMO',
      configuredViaServerEnv: deriv.configured,
      requiredEnvVars: ['DERIV_API_TOKEN', 'DERIV_APP_ID'],
      connectionState: toUgandaConnectionState(
        deriv.connectionStatus,
        deriv.configured,
        deriv.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint:
        deriv.maskedCredentialHint ?? `Public App ${nowEnv.DERIV_APP_ID?.trim() || '1089'}`,
      lastProbedAtIso: deriv.lastValidatedAtIso,
      lastLatencyMs: deriv.lastLatencyMs,
      statusDetail: deriv.configured
        ? deriv.statusDetail
        : 'Public WebSocket ping connects automatically; add DERIV_API_TOKEN (free Virtual/Demo or Real) in Server Secrets for automated trade execution.',
      setupSteps: [
        'Register a free personal account at deriv.com (Uganda KYC supported; $5 minimum live deposit).',
        'Open Account Settings -> API Token and create a scoped token (Read + Trade when ready).',
        'Add DERIV_API_TOKEN and optional DERIV_APP_ID in Server Secrets.',
      ],
    },
    {
      providerId: 'BINANCE_GLOBAL',
      providerName: 'Binance Global & Spot Testnet',
      eligibleInUganda: true,
      recommendedRole: binance.recommendedRole,
      nonRecommendedInUganda: binance.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: binance.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: binance.ugandaComplianceWarning,
      licensingCategory: 'GLOBAL_CRYPTO_P2P',
      regulatoryNote: binance.regulatorySummary,
      minDepositUsd: binance.minDepositUsd,
      fundingRails: [...binance.fundingRails],
      assetClasses: ['Spot Crypto (Micro-Lot from $5)'],
      accountTierSupported: 'Personal KYC Account (Uganda Eligible · UGX P2P)',
      environmentMode: binance.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: binance.configured,
      requiredEnvVars: ['BINANCE_API_KEY', 'BINANCE_API_SECRET', 'BINANCE_USE_TESTNET'],
      connectionState: toUgandaConnectionState(
        binance.connectionStatus,
        binance.configured,
        binance.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: binance.maskedCredentialHint,
      lastProbedAtIso: binance.lastValidatedAtIso,
      lastLatencyMs: binance.lastLatencyMs,
      statusDetail: binance.configured
        ? binance.statusDetail
        : 'Binance Public REST connects automatically; add Testnet or Spot API keys in Server Secrets for authenticated execution.',
      setupSteps: [
        'Complete personal KYC on Binance (or create free Spot Testnet keys at testnet.binance.vision).',
        'Fund in UGX via Binance P2P (MTN/Airtel Mobile Money) and never enable API withdrawal permissions.',
        'Add BINANCE_API_KEY, BINANCE_API_SECRET, and BINANCE_USE_TESTNET="true" in Server Secrets.',
      ],
    },
    {
      providerId: 'BYBIT',
      providerName: 'Bybit Global & Testnet (Maker-Only / Sandbox)',
      eligibleInUganda: true,
      recommendedRole: bybit.recommendedRole,
      nonRecommendedInUganda: bybit.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: bybit.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: bybit.ugandaComplianceWarning,
      licensingCategory: 'GLOBAL_CRYPTO_P2P',
      regulatoryNote: bybit.regulatorySummary,
      minDepositUsd: bybit.minDepositUsd,
      fundingRails: [...bybit.fundingRails],
      assetClasses: ['Spot Crypto (from $1)', 'BTC / ETH / SOL / XRP'],
      accountTierSupported: 'Unified Trading Personal Account (Uganda KYC + UGX P2P)',
      environmentMode: bybit.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: bybit.configured,
      requiredEnvVars: ['BYBIT_API_KEY', 'BYBIT_API_SECRET', 'BYBIT_USE_TESTNET'],
      connectionState: toUgandaConnectionState(
        bybit.connectionStatus,
        bybit.configured,
        bybit.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: bybit.maskedCredentialHint,
      lastProbedAtIso: bybit.lastValidatedAtIso,
      lastLatencyMs: bybit.lastLatencyMs,
      statusDetail: bybit.configured
        ? bybit.statusDetail
        : 'Bybit public server clock connects automatically; add BYBIT_API_KEY & BYBIT_API_SECRET (Testnet or Live) in Server Secrets.',
      setupSteps: [
        'Create a personal Bybit account (Uganda KYC supported; MTN/Airtel UGX P2P available) or free Testnet account.',
        'Create a Read/Trade API v5 key with withdrawal permissions disabled.',
        'Add BYBIT_API_KEY, BYBIT_API_SECRET, and BYBIT_USE_TESTNET="true" in Server Secrets.',
      ],
    },
    {
      providerId: 'OKX',
      providerName: 'OKX Global & Simulated Demo (Maker-Only / Sandbox)',
      eligibleInUganda: true,
      recommendedRole: okx.recommendedRole,
      nonRecommendedInUganda: okx.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: okx.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: okx.ugandaComplianceWarning,
      licensingCategory: 'GLOBAL_CRYPTO_P2P',
      regulatoryNote: okx.regulatorySummary,
      minDepositUsd: okx.minDepositUsd,
      fundingRails: [...okx.fundingRails],
      assetClasses: ['Spot Crypto (from $5)', 'BTC / ETH / SOL / XRP'],
      accountTierSupported: 'OKX Unified Account + Free Built-in Demo Mode',
      environmentMode: okx.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: okx.configured,
      requiredEnvVars: ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_PASSPHRASE', 'OKX_USE_DEMO'],
      connectionState: toUgandaConnectionState(
        okx.connectionStatus,
        okx.configured,
        okx.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: okx.maskedCredentialHint,
      lastProbedAtIso: okx.lastValidatedAtIso,
      lastLatencyMs: okx.lastLatencyMs,
      statusDetail: okx.configured
        ? okx.statusDetail
        : 'OKX v5 public endpoint reachable automatically; add OKX_API_KEY, OKX_API_SECRET & OKX_PASSPHRASE in Server Secrets.',
      setupSteps: [
        'Open an OKX personal account (Uganda supported; UGX P2P with MTN/Airtel Mobile Money).',
        'Switch to Demo Trading inside OKX (or Live Trade) and generate an API v5 Key + Secret + Passphrase.',
        'Add OKX_API_KEY, OKX_API_SECRET, OKX_PASSPHRASE, and OKX_USE_DEMO="true" in Server Secrets.',
      ],
    },
    {
      providerId: 'ALPACA',
      providerName: 'Alpaca Markets (US Stocks, ETFs, Crypto)',
      eligibleInUganda: true,
      recommendedRole: alpaca.recommendedRole,
      nonRecommendedInUganda: alpaca.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: alpaca.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: alpaca.ugandaComplianceWarning,
      licensingCategory: 'US_EQUITIES_FINRA',
      regulatoryNote: alpaca.regulatorySummary,
      minDepositUsd: alpaca.minDepositUsd,
      fundingRails: [...alpaca.fundingRails],
      assetClasses: ['US Equities (Fractional from $1)', 'ETFs', 'Spot Crypto'],
      accountTierSupported: 'Individual Personal (Uganda Eligible)',
      environmentMode: alpaca.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: alpaca.configured,
      requiredEnvVars: ['ALPACA_API_KEY', 'ALPACA_API_SECRET', 'ALPACA_PAPER'],
      connectionState: toUgandaConnectionState(
        alpaca.connectionStatus,
        alpaca.configured,
        alpaca.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: alpaca.maskedCredentialHint,
      lastProbedAtIso: alpaca.lastValidatedAtIso,
      lastLatencyMs: alpaca.lastLatencyMs,
      statusDetail: alpaca.configured
        ? alpaca.statusDetail
        : 'Server credentials not yet added to Server Secrets. Free Paper API + $1 live fractional US equities available once keys are added.',
      setupSteps: [
        'Create a free personal Alpaca account and complete international KYC (Uganda supported).',
        'Generate Paper Trading API Key + Secret (free, zero deposit needed) or Live keys ($1 min deposit).',
        'Add ALPACA_API_KEY, ALPACA_API_SECRET, and ALPACA_PAPER="true" in Server Secrets.',
      ],
    },
    {
      providerId: 'OANDA_GLOBAL',
      providerName: 'OANDA Global Markets (FX, Gold, Indices v20)',
      eligibleInUganda: true,
      recommendedRole: oanda.recommendedRole,
      nonRecommendedInUganda: oanda.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: oanda.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: oanda.ugandaComplianceWarning,
      licensingCategory: 'INTERNATIONAL_OFFSHORE',
      regulatoryNote: oanda.regulatorySummary,
      minDepositUsd: oanda.minDepositUsd,
      fundingRails: [...oanda.fundingRails],
      assetClasses: ['Major/Minor FX (from 1 unit)', 'Spot Gold (XAU/USD)', 'Equity Indices'],
      accountTierSupported: 'OANDA Global Markets Ltd Individual ($0 Min Deposit)',
      environmentMode: oanda.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: oanda.configured,
      requiredEnvVars: ['OANDA_API_TOKEN', 'OANDA_ACCOUNT_ID', 'OANDA_ENVIRONMENT'],
      connectionState: toUgandaConnectionState(
        oanda.connectionStatus,
        oanda.configured,
        oanda.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: oanda.maskedCredentialHint,
      lastProbedAtIso: oanda.lastValidatedAtIso,
      lastLatencyMs: oanda.lastLatencyMs,
      statusDetail: oanda.configured
        ? oanda.statusDetail
        : 'Eligible in Uganda via OANDA Global Markets ($0 minimum, micro-unit FX). Add OANDA_API_TOKEN + OANDA_ACCOUNT_ID in Server Secrets.',
      setupSteps: [
        'Open a free fxPractice Demo or Live account with OANDA Global Markets (Uganda eligible, $0 min).',
        'Generate a v20 Personal Access Token under Manage API Access.',
        'Add OANDA_API_TOKEN, OANDA_ACCOUNT_ID, and OANDA_ENVIRONMENT="practice" in Server Secrets.',
      ],
    },
    {
      providerId: 'IBKR',
      providerName: 'Interactive Brokers (IBKR Global Institutional — Primary Rail)',
      eligibleInUganda: true,
      recommendedRole: ibkr.recommendedRole,
      nonRecommendedInUganda: ibkr.nonRecommendedInUganda,
      p2pMobileMoneyProhibited: ibkr.p2pMobileMoneyProhibited,
      ugandaComplianceWarning: ibkr.ugandaComplianceWarning,
      licensingCategory: 'US_EQUITIES_FINRA',
      regulatoryNote: ibkr.regulatorySummary,
      minDepositUsd: ibkr.minDepositUsd,
      fundingRails: [...ibkr.fundingRails],
      assetClasses: ['Global Stocks', 'ETFs', 'FX', 'Futures', 'Options'],
      accountTierSupported: 'IBKR Pro/Lite Cash Account ($0 Min, Uganda Eligible)',
      environmentMode: ibkr.environmentMode === 'LIVE' ? 'LIVE' : 'PAPER_OR_DEMO',
      configuredViaServerEnv: ibkr.configured,
      requiredEnvVars: ['IBKR_GATEWAY_URL', 'IBKR_ACCOUNT_ID', 'IBKR_PAPER'],
      connectionState: toUgandaConnectionState(
        ibkr.connectionStatus,
        ibkr.configured,
        ibkr.environmentMode
      ),
      supportsDirectApiExecution: true,
      maskedAccountHint: ibkr.maskedCredentialHint,
      lastProbedAtIso: ibkr.lastValidatedAtIso,
      lastLatencyMs: ibkr.lastLatencyMs,
      statusDetail: ibkr.configured
        ? ibkr.statusDetail
        : 'Optional Tier-1 institutional broker ($0 cash minimum). Requires IBKR Client Portal Web API Gateway URL & Account ID.',
      setupSteps: [
        'Open an individual IBKR cash account ($0 minimum; Wise funding recommended from Uganda).',
        'Run IBKR Client Portal API Gateway on an HTTPS/localhost endpoint and authenticate your session.',
        'Add IBKR_GATEWAY_URL and IBKR_ACCOUNT_ID in Server Secrets.',
      ],
    },
    {
      providerId: 'EXNESS',
      providerName: 'Exness / HFM / XM Direct Terminal (Non-Recommended Offshore CFD)',
      eligibleInUganda: true,
      recommendedRole: 'NON_RECOMMENDED_OFFSHORE_CFD',
      nonRecommendedInUganda: true,
      p2pMobileMoneyProhibited: true,
      ugandaComplianceWarning:
        'Offshore retail CFD venue outside Uganda CMA licensing; P2P Mobile-Money rails are prohibited under ATLAS policy. Prefer IBKR or OANDA.',
      licensingCategory: 'MOBILE_MONEY_MT5_MANUAL',
      regulatoryNote: 'Offshore MT4/MT5 CFD (Non-Recommended · Prefer IBKR / OANDA)',
      minDepositUsd: 10,
      fundingRails: ['Uganda Mobile Money (MTN / Airtel)', 'Bank Card / Crypto'],
      assetClasses: ['Forex (Cent / Standard Micro)', 'Metals', 'Energies', 'Crypto CFDs'],
      accountTierSupported: 'Standard Cent / Micro ($5-$10 Min, Uganda Eligible)',
      environmentMode: 'MANUAL_ONLY',
      configuredViaServerEnv: false,
      requiredEnvVars: [],
      connectionState: exnessCached?.connectionState ?? 'MANUAL_TERMINAL_ONLY',
      supportsDirectApiExecution: false,
      maskedAccountHint: exnessCached?.maskedAccountHint ?? null,
      lastProbedAtIso: exnessCached?.lastProbedAtIso ?? null,
      lastLatencyMs: exnessCached?.lastLatencyMs ?? null,
      statusDetail:
        exnessCached?.statusDetail ??
        'Exness, HFM, XM, and local MT5 dealers have no direct public retail REST key; connect them automatically using METAAPI_MT5 above or copy ATLAS Risk Guardian tickets manually into MT5.',
      setupSteps: [
        'Open a Standard Cent / Micro MT5 account with Exness, HFM, XM, or CMTrading (~$5-$10 Mobile Money min).',
        'For automated execution from ATLAS, link that MT5 login to METAAPI_MT5; otherwise use MT5 Terminal with ATLAS risk sizing.',
      ],
    },
  ];
}

export async function probeUgandaBrokerProvider(
  providerId: UgandaBrokerProviderId
): Promise<UgandaPersonalBrokerStatus> {
  const approvedId = normalizeToApprovedProvider(providerId);
  if (approvedId) {
    await validateApprovedProviderConnection(approvedId, {
      forceFresh: true,
      allowPublicPingWhenUnconfigured: true,
    });
    const all = getUgandaPersonalBrokerStatuses();
    return all.find((p) => p.providerId === providerId) ?? all[0];
  }

  const startedAt = performance.now();
  const nowIso = new Date().toISOString();

  if (providerId === 'EXNESS') {
    manualProbeCache.set('EXNESS', {
      connectionState: 'MANUAL_TERMINAL_ONLY',
      maskedAccountHint: null,
      lastProbedAtIso: nowIso,
      lastProbedAtMs: Date.now(),
      lastLatencyMs: Number((performance.now() - startedAt).toFixed(1)),
      statusDetail: redactSecretsFromText(
        'Exness / HFM / XM ($5-$10 MTN/Airtel Mobile Money min) run on MT4/MT5. Configure METAAPI_MT5 for direct REST execution or trade manually alongside ATLAS Risk Guardian.'
      ),
    });
  }

  const all = getUgandaPersonalBrokerStatuses();
  return all.find((p) => p.providerId === providerId) ?? all[0];
}

function normalizeToApprovedProvider(
  providerId: UgandaBrokerProviderId
): ApprovedBrokerProviderId | null {
  switch (providerId) {
    case 'ALPACA':
      return 'ALPACA';
    case 'DERIV':
      return 'DERIV';
    case 'BINANCE_GLOBAL':
      return 'BINANCE';
    case 'OANDA_GLOBAL':
      return 'OANDA';
    case 'BYBIT':
      return 'BYBIT';
    case 'OKX':
      return 'OKX';
    case 'METAAPI_MT5':
      return 'METAAPI_MT5';
    case 'IBKR':
      return 'IBKR';
    default:
      return null;
  }
}
