import crypto from 'crypto';
import { WebSocket } from 'ws';

export type ApprovedBrokerProviderId =
  | 'ALPACA'
  | 'DERIV'
  | 'BINANCE'
  | 'OANDA'
  | 'BYBIT'
  | 'OKX'
  | 'METAAPI_MT5'
  | 'IBKR';

export type BrokerProviderConnectionStatus =
  | 'CONNECTED_LIVE'
  | 'CONNECTED_PAPER_SANDBOX'
  | 'PUBLIC_PING_ONLY'
  | 'MISSING_SERVER_CREDENTIALS'
  | 'UNVERIFIED'
  | 'ERROR';

export type UgandaBrokerLicensingTier =
  | 'CMA_COMPATIBLE_MT5_BRIDGE'
  | 'INTERNATIONAL_OFFSHORE'
  | 'GLOBAL_CRYPTO_P2P'
  | 'US_EQUITIES_FINRA';

export type BrokerLatencyBottleneckSeverity = 'NOMINAL' | 'ELEVATED' | 'BOTTLENECK' | 'UNKNOWN';

export interface BrokerLatencySample {
  timestampIso: string;
  latencyMs: number;
  connectionStatus: BrokerProviderConnectionStatus;
  probeMode: 'AUTHENTICATED' | 'PUBLIC_PING' | 'ERROR';
}

export type UgandaRecommendedRole =
  | 'PRIMARY_INSTITUTIONAL_RAIL'
  | 'SECONDARY_INSTITUTIONAL_RAIL'
  | 'MAKER_ONLY_PERP'
  | 'NON_RECOMMENDED_OFFSHORE_CFD';

export interface ApprovedBrokerPublicConfig {
  providerId: ApprovedBrokerProviderId;
  displayName: string;
  enabled: boolean;
  enabledSource: 'ENV_CREDENTIAL_AUTO' | 'ENV_EXPLICIT' | 'RUNTIME_OVERRIDE' | 'DISABLED';
  configured: boolean;
  environmentMode: 'PAPER_SANDBOX' | 'LIVE';
  endpointHost: string;
  requiredEnvVars: readonly string[];
  missingEnvVars: string[];
  maskedCredentialHint: string | null;
  assetCategories: readonly string[];
  ugandaEligible: boolean;
  recommendedRole: UgandaRecommendedRole;
  nonRecommendedInUganda: boolean;
  p2pMobileMoneyProhibited: boolean;
  ugandaComplianceWarning: string | null;
  licensingTier: UgandaBrokerLicensingTier;
  regulatorySummary: string;
  minDepositUsd: number;
  fundingRails: readonly string[];
  supportsPublicPing: boolean;
  connectionStatus: BrokerProviderConnectionStatus;
  verifiedForRouting: boolean;
  lastValidatedAtIso: string | null;
  lastLatencyMs: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  maxLatencyMs: number | null;
  bottleneckSeverity: BrokerLatencyBottleneckSeverity;
  latencyHistory: BrokerLatencySample[];
  statusDetail: string;
}

export interface ProviderValidationCheckResult {
  providerId: ApprovedBrokerProviderId;
  displayName: string;
  enabled: boolean;
  configured: boolean;
  connectionStatus: BrokerProviderConnectionStatus;
  verifiedForRouting: boolean;
  cached: boolean;
  validatedAtIso: string;
  latencyMs: number | null;
  reason: string;
  maskedCredentialHint: string | null;
}

export interface PreRouteValidationSummary {
  allowed: boolean;
  checkedCount: number;
  verifiedCount: number;
  failedProviders: ApprovedBrokerProviderId[];
  code: 'APPROVED' | 'NO_EXTERNAL_PROVIDERS_ENABLED' | 'PROVIDER_CONNECTION_UNVERIFIED';
  blockingReason: string | null;
  results: ProviderValidationCheckResult[];
}

export interface AutoConnectSummary {
  ranAtIso: string;
  configuredCount: number;
  verifiedCount: number;
  publicReachableCount: number;
  errorCount: number;
  results: ProviderValidationCheckResult[];
}

export interface ResolvedBrokerCredentials {
  readonly providerId: ApprovedBrokerProviderId;
  readonly configured: boolean;
  readonly isSandboxOrPaper: boolean;
  readonly endpointBase: string;
  readonly maskedHint: string | null;
  readonly getSecretValue: (
    field:
      | 'apiKey'
      | 'apiSecret'
      | 'apiToken'
      | 'accountId'
      | 'appId'
      | 'passphrase'
      | 'region'
      | 'brokerLabel'
  ) => string | undefined;
  toJSON: () => Record<string, unknown>;
}

interface ProviderDefinition {
  providerId: ApprovedBrokerProviderId;
  displayName: string;
  enabledEnvVar: string;
  requiredEnvVars: readonly string[];
  assetCategories: readonly string[];
  ugandaEligible: boolean;
  recommendedRole: UgandaRecommendedRole;
  nonRecommendedInUganda: boolean;
  p2pMobileMoneyProhibited: boolean;
  ugandaComplianceWarning: string | null;
  licensingTier: UgandaBrokerLicensingTier;
  regulatorySummary: string;
  minDepositUsd: number;
  fundingRails: readonly string[];
  supportsPublicPing: boolean;
}

interface ValidationCacheEntry {
  connectionStatus: BrokerProviderConnectionStatus;
  maskedCredentialHint: string | null;
  validatedAtIso: string;
  validatedAtMs: number;
  latencyMs: number;
  statusDetail: string;
  credentialFingerprint: string;
}

const VALIDATION_TTL_MS = 5 * 60 * 1000;

export const APPROVED_BROKER_IDS: readonly ApprovedBrokerProviderId[] = [
  'ALPACA',
  'DERIV',
  'BINANCE',
  'OANDA',
  'BYBIT',
  'OKX',
  'METAAPI_MT5',
  'IBKR',
] as const;

const PROVIDER_DEFINITIONS: Record<ApprovedBrokerProviderId, ProviderDefinition> = {
  ALPACA: {
    providerId: 'ALPACA',
    displayName: 'Alpaca Markets (US Equities & Crypto)',
    enabledEnvVar: 'ALPACA_ENABLED',
    requiredEnvVars: ['ALPACA_API_KEY', 'ALPACA_API_SECRET'],
    assetCategories: ['Equities', 'Crypto'],
    ugandaEligible: true,
    recommendedRole: 'SECONDARY_INSTITUTIONAL_RAIL',
    nonRecommendedInUganda: false,
    p2pMobileMoneyProhibited: false,
    ugandaComplianceWarning: null,
    licensingTier: 'US_EQUITIES_FINRA',
    regulatorySummary: 'US FINRA/SIPC (International KYC accepts Uganda)',
    minDepositUsd: 1,
    fundingRails: ['Wise / Bank Wire', 'Currencycloud'],
    supportsPublicPing: true,
  },
  DERIV: {
    providerId: 'DERIV',
    displayName: 'Deriv WebSocket Trading API (FX, Metals, Commodities)',
    enabledEnvVar: 'DERIV_ENABLED',
    requiredEnvVars: ['DERIV_API_TOKEN'],
    assetCategories: ['Forex', 'Commodities', 'Crypto', 'Prediction'],
    ugandaEligible: true,
    recommendedRole: 'NON_RECOMMENDED_OFFSHORE_CFD',
    nonRecommendedInUganda: true,
    p2pMobileMoneyProhibited: true,
    ugandaComplianceWarning:
      'Offshore CFD venue outside Uganda CMA licensing. Mobile-money/P2P rails are discouraged under BoU/FIA AML controls; prefer IBKR or OANDA.',
    licensingTier: 'INTERNATIONAL_OFFSHORE',
    regulatorySummary: 'Offshore CFD (VFSC/BVI/MFSA · Non-recommended in Uganda)',
    minDepositUsd: 5,
    fundingRails: ['Bank Wire (Recommended)', 'Skrill'],
    supportsPublicPing: true,
  },
  BINANCE: {
    providerId: 'BINANCE',
    displayName: 'Binance Spot & Testnet Execution API',
    enabledEnvVar: 'BINANCE_ENABLED',
    requiredEnvVars: ['BINANCE_API_KEY', 'BINANCE_API_SECRET'],
    assetCategories: ['Crypto'],
    ugandaEligible: true,
    recommendedRole: 'MAKER_ONLY_PERP',
    nonRecommendedInUganda: true,
    p2pMobileMoneyProhibited: true,
    ugandaComplianceWarning:
      'BoU / FIA / 2023 Uganda High Court advisory: unlicensed crypto exchanges & UGX Mobile-Money P2P rails carry regulatory & freezing risk. Maker-only / sandbox testing only.',
    licensingTier: 'GLOBAL_CRYPTO_P2P',
    regulatorySummary: 'Global Crypto Venue (P2P UGX Prohibited in Policy · Maker-Only)',
    minDepositUsd: 5,
    fundingRails: ['On-Chain Regulated Custody Transfer'],
    supportsPublicPing: true,
  },
  OANDA: {
    providerId: 'OANDA',
    displayName: 'OANDA v20 FX & Metals REST API',
    enabledEnvVar: 'OANDA_ENABLED',
    requiredEnvVars: ['OANDA_API_TOKEN', 'OANDA_ACCOUNT_ID'],
    assetCategories: ['Forex', 'Commodities'],
    ugandaEligible: true,
    recommendedRole: 'SECONDARY_INSTITUTIONAL_RAIL',
    nonRecommendedInUganda: false,
    p2pMobileMoneyProhibited: false,
    ugandaComplianceWarning: null,
    licensingTier: 'INTERNATIONAL_OFFSHORE',
    regulatorySummary: 'OANDA Global Markets Ltd (Secondary FX/Metals Institutional Rail)',
    minDepositUsd: 0,
    fundingRails: ['Bank Wire Transfer', 'Regulated Card Rail'],
    supportsPublicPing: false,
  },
  BYBIT: {
    providerId: 'BYBIT',
    displayName: 'Bybit v5 Unified & Testnet API (Maker-Only / Sandbox)',
    enabledEnvVar: 'BYBIT_ENABLED',
    requiredEnvVars: ['BYBIT_API_KEY', 'BYBIT_API_SECRET'],
    assetCategories: ['Crypto'],
    ugandaEligible: true,
    recommendedRole: 'MAKER_ONLY_PERP',
    nonRecommendedInUganda: true,
    p2pMobileMoneyProhibited: true,
    ugandaComplianceWarning:
      'BoU / FIA / 2023 Uganda High Court advisory: P2P UGX Mobile-Money funding is prohibited under ATLAS compliance policy; Maker-Only / Testnet use only.',
    licensingTier: 'GLOBAL_CRYPTO_P2P',
    regulatorySummary: 'Global Crypto Venue (P2P UGX Prohibited in Policy · Maker-Only)',
    minDepositUsd: 1,
    fundingRails: ['On-Chain Regulated Custody Transfer'],
    supportsPublicPing: true,
  },
  OKX: {
    providerId: 'OKX',
    displayName: 'OKX v5 Unified & Demo API (Maker-Only / Sandbox)',
    enabledEnvVar: 'OKX_ENABLED',
    requiredEnvVars: ['OKX_API_KEY', 'OKX_API_SECRET', 'OKX_PASSPHRASE'],
    assetCategories: ['Crypto'],
    ugandaEligible: true,
    recommendedRole: 'MAKER_ONLY_PERP',
    nonRecommendedInUganda: true,
    p2pMobileMoneyProhibited: true,
    ugandaComplianceWarning:
      'BoU / FIA / 2023 Uganda High Court advisory: P2P UGX Mobile-Money funding is prohibited under ATLAS compliance policy; Maker-Only / Demo use only.',
    licensingTier: 'GLOBAL_CRYPTO_P2P',
    regulatorySummary: 'Global Crypto Venue (P2P UGX Prohibited in Policy · Maker-Only)',
    minDepositUsd: 5,
    fundingRails: ['On-Chain Regulated Custody Transfer'],
    supportsPublicPing: true,
  },
  METAAPI_MT5: {
    providerId: 'METAAPI_MT5',
    displayName: 'MetaApi MT4/MT5 Bridge (Offshore CFD / CMA MT5)',
    enabledEnvVar: 'METAAPI_ENABLED',
    requiredEnvVars: ['METAAPI_TOKEN', 'METAAPI_ACCOUNT_ID'],
    assetCategories: ['Forex', 'Commodities', 'Crypto', 'Equities'],
    ugandaEligible: true,
    recommendedRole: 'NON_RECOMMENDED_OFFSHORE_CFD',
    nonRecommendedInUganda: true,
    p2pMobileMoneyProhibited: true,
    ugandaComplianceWarning:
      'Unless linked specifically to a Uganda CMA-licensed dealer, retail offshore MT4/MT5 CFDs are non-recommended under ATLAS Uganda compliance policy.',
    licensingTier: 'CMA_COMPATIBLE_MT5_BRIDGE',
    regulatorySummary: 'MT4/MT5 Bridge (Prefer CMA-Licensed Entity Only)',
    minDepositUsd: 5,
    fundingRails: ['Bank Wire (CMA Licensed Only)'],
    supportsPublicPing: false,
  },
  IBKR: {
    providerId: 'IBKR',
    displayName: 'Interactive Brokers Client Portal Web API (Primary Rail)',
    enabledEnvVar: 'IBKR_ENABLED',
    requiredEnvVars: ['IBKR_GATEWAY_URL', 'IBKR_ACCOUNT_ID'],
    assetCategories: ['Equities', 'Forex', 'Commodities'],
    ugandaEligible: true,
    recommendedRole: 'PRIMARY_INSTITUTIONAL_RAIL',
    nonRecommendedInUganda: false,
    p2pMobileMoneyProhibited: false,
    ugandaComplianceWarning: null,
    licensingTier: 'US_EQUITIES_FINRA',
    regulatorySummary: 'PRIMARY UGANDA RAIL — Tier-1 SEC/FINRA/FCA Institutional (CME MES, US Equities & FX)',
    minDepositUsd: 0,
    fundingRails: ['Wise International SWIFT Wire', 'Bank SWIFT Wire (BoU Compliant)'],
    supportsPublicPing: false,
  },
};

const SENSITIVE_ENV_VARS = [
  'ALPACA_API_KEY',
  'ALPACA_API_SECRET',
  'DERIV_API_TOKEN',
  'BINANCE_API_KEY',
  'BINANCE_API_SECRET',
  'OANDA_API_TOKEN',
  'OANDA_ACCOUNT_ID',
  'BYBIT_API_KEY',
  'BYBIT_API_SECRET',
  'OKX_API_KEY',
  'OKX_API_SECRET',
  'OKX_PASSPHRASE',
  'METAAPI_TOKEN',
  'METAAPI_ACCOUNT_ID',
  'IBKR_ACCOUNT_ID',
  'ATLAS_AUTH_SECRET',
  'GEMINI_API_KEY',
  'TWELVEDATA_API_KEY',
  'ALPHAVANTAGE_API_KEY',
] as const;

const SAFE_HINT_KEY_ALLOWLIST = new Set([
  'maskedhint',
  'maskedcredentiahint',
  'maskedcredentialhint',
  'maskedaccounthint',
  'requiredenvvars',
  'missingenvvars',
  'providerid',
  'orderid',
  'externalorderid',
  'clientorderid',
  'correlationid',
  'decisionid',
  'authorizationid',
  'dossierid',
  'provenanceid',
  'receiptid',
  'brokerorderid',
  'fillid',
  'auditid',
  'credentialsredacted',
  'verifiedforrouting',
  'livecredentialsgenerationblocked',
  'livecredentialsdeferrednotice',
  'livegenerationblocked',
  'credentialfields',
  'credentialfingerprint',
  'credentialvault',
  'riskguardianauthorization',
  'authorizationpreview',
  'authorized',
  'signaturealg',
  'requireasymmetricecdsasig',
]);

const SENSITIVE_KEY_PATTERN =
  /(api[_-]?key|api[_-]?secret|secret|token|password|passwd|passphrase|private[_-]?key|mfa[_-]?secret|signature|authorization|cookie|credential|apca-api-(?:key-id|secret-key)|x-mbx-apikey|x-bapi-api-key|x-bapi-sign|ok-access-(?:key|sign|passphrase)|auth-token|account[_-]?id|authorize)/i;

export function normalizeApprovedProviderId(raw: unknown): ApprovedBrokerProviderId | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  if (cleaned === 'ALPACA') return 'ALPACA';
  if (cleaned === 'DERIV') return 'DERIV';
  if (cleaned === 'BINANCE' || cleaned === 'BINANCE_GLOBAL' || cleaned === 'BINANCE_INST') {
    return 'BINANCE';
  }
  if (cleaned === 'OANDA' || cleaned === 'OANDA_GLOBAL') return 'OANDA';
  if (cleaned === 'BYBIT' || cleaned === 'BYBIT_GLOBAL') return 'BYBIT';
  if (cleaned === 'OKX' || cleaned === 'OKX_GLOBAL') return 'OKX';
  if (
    cleaned === 'METAAPI_MT5' ||
    cleaned === 'METAAPI' ||
    cleaned === 'MT5' ||
    cleaned === 'MT4'
  ) {
    return 'METAAPI_MT5';
  }
  if (cleaned === 'IBKR') return 'IBKR';
  return null;
}

export function maskCredentialHint(raw?: string | null): string | null {
  const val = raw?.trim();
  if (!val) return null;
  if (val.length <= 4) return '****';
  return `${val.slice(0, 2)}****${val.slice(-4)}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

const MAX_LATENCY_HISTORY_SAMPLES = 20;

export function classifyLatencyBottleneck(
  latencyMs: number | null | undefined,
  connectionStatus?: BrokerProviderConnectionStatus
): BrokerLatencyBottleneckSeverity {
  if (connectionStatus === 'ERROR') {
    return 'BOTTLENECK';
  }
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs)) {
    return 'UNKNOWN';
  }
  if (latencyMs > 400) {
    return 'BOTTLENECK';
  }
  if (latencyMs >= 150) {
    return 'ELEVATED';
  }
  return 'NOMINAL';
}

export type VaultCredentialLookupFn = (providerId: ApprovedBrokerProviderId) => {
  connectorId: string;
  environment: 'SANDBOX_PAPER';
  fields: Record<string, string>;
  maskedHint: string;
} | null;

export class BrokerConfigManager {
  private readonly validationCache = new Map<ApprovedBrokerProviderId, ValidationCacheEntry>();
  private readonly latencyHistoryMap = new Map<ApprovedBrokerProviderId, BrokerLatencySample[]>();
  private readonly runtimeEnabledOverrides = new Map<ApprovedBrokerProviderId, boolean>();
  private readonly knownVaultSecrets = new Set<string>();
  private vaultCredentialLookup: VaultCredentialLookupFn | null = null;
  private lastAutoConnectAtIso: string | null = null;

  public registerVaultCredentialLookup(fn: VaultCredentialLookupFn | null): void {
    this.vaultCredentialLookup = fn;
    this.validationCache.clear();
  }

  public clearVaultCredentialLookup(): void {
    this.vaultCredentialLookup = null;
    this.knownVaultSecrets.clear();
    this.validationCache.clear();
  }

  private rememberVaultSecrets(fields: Record<string, string> | undefined): void {
    if (!fields) return;
    for (const val of Object.values(fields)) {
      const trimmed = val?.trim();
      if (trimmed && trimmed.length >= 4) {
        this.knownVaultSecrets.add(trimmed);
      }
    }
  }

  public redactSecretsFromText(input: unknown): string {
    const raw =
      input instanceof Error
        ? `${input.name}: ${input.message}`
        : typeof input === 'string'
        ? input
        : String(input ?? '');

    let sanitized = raw;

    for (const key of SENSITIVE_ENV_VARS) {
      const val = process.env[key]?.trim();
      if (val && val.length >= 4) {
        sanitized = sanitized.split(val).join('[REDACTED_SECRET]');
      }
    }

    for (const secretVal of this.knownVaultSecrets) {
      if (secretVal.length >= 4) {
        sanitized = sanitized.split(secretVal).join('[REDACTED_SECRET]');
      }
    }

    return sanitized
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
      .replace(
        /(APCA-API-(?:KEY-ID|SECRET-KEY)|X-MBX-APIKEY|X-BAPI-(?:API-KEY|SIGN)|OK-ACCESS-(?:KEY|SIGN|PASSPHRASE)|auth-token)\s*[:=]\s*[^\s,;]+/gi,
        '$1=[REDACTED]'
      )
      .replace(/([?&](?:signature|api_?key|token|secret)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/[A-Za-z0-9_-]{28,}/g, (match) =>
        /^[A-Z]+(?:_[A-Z0-9]+){2,}$/.test(match)
          ? match
          : `${match.slice(0, 3)}...[REDACTED]`
      );
  }

  public redactSensitivePayload<T>(payload: T, seen: WeakSet<object> = new WeakSet()): T {
    if (payload === null || payload === undefined) {
      return payload;
    }
    if (typeof payload === 'string') {
      return this.redactSecretsFromText(payload) as unknown as T;
    }
    if (typeof payload === 'number' || typeof payload === 'boolean') {
      return payload;
    }
    if (payload instanceof Date) {
      return new Date(payload.getTime()) as unknown as T;
    }
    if (payload instanceof Error) {
      return {
        name: payload.name,
        message: this.redactSecretsFromText(payload.message),
      } as unknown as T;
    }
    if (typeof payload !== 'object') {
      return '[REDACTED]' as unknown as T;
    }

    const obj = payload as unknown as Record<string, unknown>;
    if (seen.has(obj)) {
      return '[Circular]' as unknown as T;
    }
    seen.add(obj);

    if (typeof (obj as { toJSON?: unknown }).toJSON === 'function' && !Array.isArray(obj)) {
      const jsonVal = (obj as { toJSON: () => unknown }).toJSON();
      if (jsonVal !== obj) {
        return this.redactSensitivePayload(jsonVal, seen) as T;
      }
    }

    if (Array.isArray(obj)) {
      return obj.map((item) => this.redactSensitivePayload(item, seen)) as unknown as T;
    }

    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      const normalizedKey = key.toLowerCase();
      if (!SAFE_HINT_KEY_ALLOWLIST.has(normalizedKey) && SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = this.redactSensitivePayload(val, seen);
      }
    }
    return out as unknown as T;
  }

  public formatRedactedLog(context: string, payload?: unknown): Record<string, unknown> {
    return {
      context: this.redactSecretsFromText(context),
      timestamp: new Date().toISOString(),
      ...(payload !== undefined ? { data: this.redactSensitivePayload(payload) } : {}),
    };
  }

  private computeCredentialFingerprint(values: Array<string | undefined>): string {
    return crypto
      .createHash('sha256')
      .update(values.map((v) => v ?? '').join('|'))
      .digest('hex')
      .slice(0, 16);
  }

  private readEnvFields(providerId: ApprovedBrokerProviderId): {
    apiKey?: string;
    apiSecret?: string;
    apiToken?: string;
    accountId?: string;
    appId?: string;
    passphrase?: string;
    region?: string;
    brokerLabel?: string;
    isSandboxOrPaper: boolean;
    endpointBase: string;
    missingEnvVars: string[];
    configured: boolean;
    maskedHint: string | null;
    fingerprint: string;
  } {
    const env = process.env;
    const vaulted = this.vaultCredentialLookup?.(providerId) ?? null;
    const vf = vaulted?.fields ?? {};
    if (vaulted) {
      this.rememberVaultSecrets(vf);
    }

    if (providerId === 'ALPACA') {
      const apiKey = env.ALPACA_API_KEY?.trim() || vf.apiKey?.trim() || undefined;
      const apiSecret = env.ALPACA_API_SECRET?.trim() || vf.apiSecret?.trim() || undefined;
      const usingVault = !env.ALPACA_API_KEY?.trim() && Boolean(vf.apiKey);
      const isSandboxOrPaper = usingVault
        ? true
        : (env.ALPACA_PAPER ?? 'true').toLowerCase() !== 'false';
      const endpointBase = isSandboxOrPaper
        ? 'https://paper-api.alpaca.markets'
        : 'https://api.alpaca.markets';
      const missingEnvVars: string[] = [];
      if (!apiKey) missingEnvVars.push('ALPACA_API_KEY');
      if (!apiSecret) missingEnvVars.push('ALPACA_API_SECRET');
      return {
        apiKey,
        apiSecret,
        isSandboxOrPaper,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiKey && apiSecret),
        maskedHint: maskCredentialHint(apiKey),
        fingerprint: this.computeCredentialFingerprint([apiKey, apiSecret, String(isSandboxOrPaper)]),
      };
    }

    if (providerId === 'DERIV') {
      const apiToken = env.DERIV_API_TOKEN?.trim() || vf.apiToken?.trim() || undefined;
      const appId = env.DERIV_APP_ID?.trim() || vf.appId?.trim() || '1089';
      const endpointBase = 'wss://ws.derivws.com/websockets/v3';
      const missingEnvVars: string[] = [];
      if (!apiToken) missingEnvVars.push('DERIV_API_TOKEN');
      return {
        apiToken,
        appId,
        isSandboxOrPaper: true,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiToken),
        maskedHint: apiToken ? `App ${appId} / Token ${maskCredentialHint(apiToken)}` : null,
        fingerprint: this.computeCredentialFingerprint([apiToken, appId]),
      };
    }

    if (providerId === 'BINANCE') {
      const apiKey = env.BINANCE_API_KEY?.trim() || vf.apiKey?.trim() || undefined;
      const apiSecret = env.BINANCE_API_SECRET?.trim() || vf.apiSecret?.trim() || undefined;
      const usingVault = !env.BINANCE_API_KEY?.trim() && Boolean(vf.apiKey);
      const isSandboxOrPaper = usingVault
        ? true
        : (env.BINANCE_USE_TESTNET ?? 'true').toLowerCase() !== 'false';
      const endpointBase = isSandboxOrPaper
        ? 'https://testnet.binance.vision'
        : 'https://api.binance.com';
      const missingEnvVars: string[] = [];
      if (!apiKey) missingEnvVars.push('BINANCE_API_KEY');
      if (!apiSecret) missingEnvVars.push('BINANCE_API_SECRET');
      return {
        apiKey,
        apiSecret,
        isSandboxOrPaper,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiKey && apiSecret),
        maskedHint: maskCredentialHint(apiKey),
        fingerprint: this.computeCredentialFingerprint([apiKey, apiSecret, String(isSandboxOrPaper)]),
      };
    }

    if (providerId === 'OANDA') {
      const apiToken = env.OANDA_API_TOKEN?.trim() || vf.apiToken?.trim() || undefined;
      const accountId = env.OANDA_ACCOUNT_ID?.trim() || vf.accountId?.trim() || undefined;
      const usingVault = !env.OANDA_API_TOKEN?.trim() && Boolean(vf.apiToken);
      const isLive = usingVault
        ? false
        : (env.OANDA_ENVIRONMENT ?? 'practice').toLowerCase() === 'live';
      const endpointBase = isLive
        ? 'https://api-fxtrade.oanda.com'
        : 'https://api-fxpractice.oanda.com';
      const missingEnvVars: string[] = [];
      if (!apiToken) missingEnvVars.push('OANDA_API_TOKEN');
      if (!accountId) missingEnvVars.push('OANDA_ACCOUNT_ID');
      return {
        apiToken,
        accountId,
        isSandboxOrPaper: !isLive,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiToken && accountId),
        maskedHint: maskCredentialHint(accountId),
        fingerprint: this.computeCredentialFingerprint([apiToken, accountId, String(isLive)]),
      };
    }

    if (providerId === 'BYBIT') {
      const apiKey = env.BYBIT_API_KEY?.trim() || vf.apiKey?.trim() || undefined;
      const apiSecret = env.BYBIT_API_SECRET?.trim() || vf.apiSecret?.trim() || undefined;
      const usingVault = !env.BYBIT_API_KEY?.trim() && Boolean(vf.apiKey);
      const isSandboxOrPaper = usingVault
        ? true
        : (env.BYBIT_USE_TESTNET ?? 'true').toLowerCase() !== 'false';
      const endpointBase = isSandboxOrPaper
        ? 'https://api-testnet.bybit.com'
        : 'https://api.bybit.com';
      const missingEnvVars: string[] = [];
      if (!apiKey) missingEnvVars.push('BYBIT_API_KEY');
      if (!apiSecret) missingEnvVars.push('BYBIT_API_SECRET');
      return {
        apiKey,
        apiSecret,
        isSandboxOrPaper,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiKey && apiSecret),
        maskedHint: maskCredentialHint(apiKey),
        fingerprint: this.computeCredentialFingerprint([apiKey, apiSecret, String(isSandboxOrPaper)]),
      };
    }

    if (providerId === 'OKX') {
      const apiKey = env.OKX_API_KEY?.trim() || vf.apiKey?.trim() || undefined;
      const apiSecret = env.OKX_API_SECRET?.trim() || vf.apiSecret?.trim() || undefined;
      const passphrase = env.OKX_PASSPHRASE?.trim() || vf.passphrase?.trim() || undefined;
      const usingVault = !env.OKX_API_KEY?.trim() && Boolean(vf.apiKey);
      const isSandboxOrPaper = usingVault
        ? true
        : (env.OKX_USE_DEMO ?? 'true').toLowerCase() !== 'false';
      const endpointBase = 'https://www.okx.com';
      const missingEnvVars: string[] = [];
      if (!apiKey) missingEnvVars.push('OKX_API_KEY');
      if (!apiSecret) missingEnvVars.push('OKX_API_SECRET');
      if (!passphrase) missingEnvVars.push('OKX_PASSPHRASE');
      return {
        apiKey,
        apiSecret,
        passphrase,
        isSandboxOrPaper,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiKey && apiSecret && passphrase),
        maskedHint: maskCredentialHint(apiKey),
        fingerprint: this.computeCredentialFingerprint([
          apiKey,
          apiSecret,
          passphrase,
          String(isSandboxOrPaper),
        ]),
      };
    }

    if (providerId === 'METAAPI_MT5') {
      const apiToken = env.METAAPI_TOKEN?.trim() || vf.apiToken?.trim() || undefined;
      const accountId = env.METAAPI_ACCOUNT_ID?.trim() || vf.accountId?.trim() || undefined;
      const region = (
        env.METAAPI_REGION?.trim() ||
        vf.region?.trim() ||
        'new-york'
      ).replace(/[^a-z0-9-]/gi, '');
      const brokerLabel =
        env.METAAPI_BROKER_LABEL?.trim() ||
        vf.brokerLabel?.trim() ||
        vf.serverName?.trim() ||
        (vaulted?.connectorId === 'EXNESS' ? 'Exness MT5 Demo Bridge' : 'Uganda MT4/MT5 Account');
      const usingVault = !env.METAAPI_TOKEN?.trim() && Boolean(vf.apiToken);
      const isSandboxOrPaper = usingVault
        ? true
        : (env.METAAPI_ENVIRONMENT ?? 'demo').toLowerCase() !== 'live';
      const endpointBase = `https://mt-client-api-v1.${region}.agiliumtrade.ai`;
      const missingEnvVars: string[] = [];
      if (!apiToken) missingEnvVars.push('METAAPI_TOKEN');
      if (!accountId) missingEnvVars.push('METAAPI_ACCOUNT_ID');
      return {
        apiToken,
        accountId,
        region,
        brokerLabel,
        isSandboxOrPaper,
        endpointBase,
        missingEnvVars,
        configured: Boolean(apiToken && accountId),
        maskedHint: accountId ? `${brokerLabel} (${maskCredentialHint(accountId)})` : null,
        fingerprint: this.computeCredentialFingerprint([
          apiToken,
          accountId,
          region,
          String(isSandboxOrPaper),
        ]),
      };
    }

    // IBKR
    const rawGateway = env.IBKR_GATEWAY_URL?.trim() || vf.gatewayUrl?.trim() || undefined;
    const validGateway =
      rawGateway && /^https?:\/\/.+/.test(rawGateway) ? rawGateway.replace(/\/$/, '') : undefined;
    const accountId = env.IBKR_ACCOUNT_ID?.trim() || vf.accountId?.trim() || undefined;
    const usingVault = !env.IBKR_GATEWAY_URL?.trim() && Boolean(vf.gatewayUrl);
    const isSandboxOrPaper = usingVault
      ? true
      : (env.IBKR_PAPER ?? 'true').toLowerCase() !== 'false';
    const endpointBase = validGateway ?? 'https://localhost:5000';
    const missingEnvVars: string[] = [];
    if (!validGateway) missingEnvVars.push('IBKR_GATEWAY_URL');
    if (!accountId) missingEnvVars.push('IBKR_ACCOUNT_ID');
    return {
      apiToken: validGateway,
      accountId,
      isSandboxOrPaper,
      endpointBase,
      missingEnvVars,
      configured: Boolean(validGateway && accountId),
      maskedHint: maskCredentialHint(accountId),
      fingerprint: this.computeCredentialFingerprint([
        validGateway,
        accountId,
        String(isSandboxOrPaper),
      ]),
    };
  }

  public resolveCredentials(providerId: ApprovedBrokerProviderId): ResolvedBrokerCredentials {
    const fields = this.readEnvFields(providerId);
    const secretMap = new Map<string, string | undefined>([
      ['apiKey', fields.apiKey],
      ['apiSecret', fields.apiSecret],
      ['apiToken', fields.apiToken],
      ['accountId', fields.accountId],
      ['appId', fields.appId],
      ['passphrase', fields.passphrase],
      ['region', fields.region],
      ['brokerLabel', fields.brokerLabel],
    ]);

    const handle: ResolvedBrokerCredentials = {
      providerId,
      configured: fields.configured,
      isSandboxOrPaper: fields.isSandboxOrPaper,
      endpointBase: fields.endpointBase,
      maskedHint: fields.maskedHint,
      getSecretValue(field) {
        return secretMap.get(field);
      },
      toJSON() {
        let host = fields.endpointBase;
        try {
          host = new URL(fields.endpointBase).host;
        } catch {
          // Fallback to string
        }
        return {
          providerId,
          configured: fields.configured,
          isSandboxOrPaper: fields.isSandboxOrPaper,
          endpointHost: host,
          maskedHint: fields.maskedHint,
          credentialsRedacted: true,
        };
      },
    };

    Object.defineProperty(handle, Symbol.for('nodejs.util.inspect.custom'), {
      value: () =>
        `[REDACTED_BROKER_CREDENTIALS:${providerId} configured=${fields.configured} mode=${
          fields.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE'
        }]`,
      enumerable: false,
    });

    return handle;
  }

  private resolveEnabledState(
    providerId: ApprovedBrokerProviderId,
    configured: boolean
  ): {
    enabled: boolean;
    source: ApprovedBrokerPublicConfig['enabledSource'];
  } {
    if (this.runtimeEnabledOverrides.has(providerId)) {
      const override = this.runtimeEnabledOverrides.get(providerId)!;
      return {
        enabled: override,
        source: override ? 'RUNTIME_OVERRIDE' : 'DISABLED',
      };
    }

    const def = PROVIDER_DEFINITIONS[providerId];
    const explicit = process.env[def.enabledEnvVar]?.trim().toLowerCase();
    if (explicit === 'false' || explicit === '0') {
      return { enabled: false, source: 'DISABLED' };
    }
    if (explicit === 'true' || explicit === '1') {
      return { enabled: true, source: 'ENV_EXPLICIT' };
    }
    if (configured) {
      return { enabled: true, source: 'ENV_CREDENTIAL_AUTO' };
    }
    return { enabled: false, source: 'DISABLED' };
  }

  private getFreshCacheEntry(
    providerId: ApprovedBrokerProviderId,
    fingerprint: string
  ): ValidationCacheEntry | null {
    const entry = this.validationCache.get(providerId);
    if (!entry) return null;
    if (entry.credentialFingerprint !== fingerprint) {
      this.validationCache.delete(providerId);
      return null;
    }
    if (Date.now() - entry.validatedAtMs > VALIDATION_TTL_MS) {
      this.validationCache.delete(providerId);
      return null;
    }
    return entry;
  }

  public setEnabledOverride(
    providerId: ApprovedBrokerProviderId,
    enabled: boolean | null
  ): ApprovedBrokerPublicConfig[] {
    if (enabled === null) {
      this.runtimeEnabledOverrides.delete(providerId);
    } else {
      this.runtimeEnabledOverrides.set(providerId, enabled);
    }
    return this.getPublicConfigs();
  }

  private appendLatencySample(
    providerId: ApprovedBrokerProviderId,
    sample: {
      timestampIso: string;
      latencyMs: number;
      connectionStatus: BrokerProviderConnectionStatus;
    }
  ): void {
    const safeLatency = Number.isFinite(sample.latencyMs)
      ? Number(Math.max(0, sample.latencyMs).toFixed(1))
      : 0;
    const probeMode: BrokerLatencySample['probeMode'] =
      sample.connectionStatus === 'ERROR'
        ? 'ERROR'
        : sample.connectionStatus === 'PUBLIC_PING_ONLY'
        ? 'PUBLIC_PING'
        : 'AUTHENTICATED';

    const existing = this.latencyHistoryMap.get(providerId) ?? [];
    const next = [
      ...existing,
      {
        timestampIso: sample.timestampIso,
        latencyMs: safeLatency,
        connectionStatus: sample.connectionStatus,
        probeMode,
      },
    ].slice(-MAX_LATENCY_HISTORY_SAMPLES);

    this.latencyHistoryMap.set(providerId, next);
  }

  private computeLatencyStats(
    providerId: ApprovedBrokerProviderId,
    latestLatencyMs: number | null,
    connectionStatus: BrokerProviderConnectionStatus
  ): {
    avgLatencyMs: number | null;
    p95LatencyMs: number | null;
    maxLatencyMs: number | null;
    bottleneckSeverity: BrokerLatencyBottleneckSeverity;
    latencyHistory: BrokerLatencySample[];
  } {
    const history = [...(this.latencyHistoryMap.get(providerId) ?? [])];
    const numericSamples = history
      .map((item) => item.latencyMs)
      .filter((val) => typeof val === 'number' && Number.isFinite(val));

    if (numericSamples.length === 0) {
      return {
        avgLatencyMs: latestLatencyMs,
        p95LatencyMs: latestLatencyMs,
        maxLatencyMs: latestLatencyMs,
        bottleneckSeverity: classifyLatencyBottleneck(latestLatencyMs, connectionStatus),
        latencyHistory: history,
      };
    }

    const sorted = [...numericSamples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, val) => acc + val, 0);
    const avgLatencyMs = Number((sum / sorted.length).toFixed(1));
    const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
    const p95LatencyMs = Number(sorted[p95Index].toFixed(1));
    const maxLatencyMs = Number(sorted[sorted.length - 1].toFixed(1));
    const referenceLatency = latestLatencyMs ?? avgLatencyMs;

    return {
      avgLatencyMs,
      p95LatencyMs,
      maxLatencyMs,
      bottleneckSeverity: classifyLatencyBottleneck(referenceLatency, connectionStatus),
      latencyHistory: history,
    };
  }

  public recordProbeOutcome(
    providerId: ApprovedBrokerProviderId,
    outcome: {
      connectionStatus: BrokerProviderConnectionStatus;
      maskedCredentialHint: string | null;
      latencyMs: number;
      statusDetail: string;
      validatedAtIso?: string;
    }
  ): void {
    const fields = this.readEnvFields(providerId);
    const nowIso = outcome.validatedAtIso ?? new Date().toISOString();
    const safeLatency = Number.isFinite(outcome.latencyMs)
      ? Number(Math.max(0, outcome.latencyMs).toFixed(1))
      : 0;
    this.validationCache.set(providerId, {
      connectionStatus: outcome.connectionStatus,
      maskedCredentialHint: outcome.maskedCredentialHint ?? fields.maskedHint,
      validatedAtIso: nowIso,
      validatedAtMs: Date.now(),
      latencyMs: safeLatency,
      statusDetail: this.redactSecretsFromText(outcome.statusDetail),
      credentialFingerprint: fields.fingerprint,
    });
    this.appendLatencySample(providerId, {
      timestampIso: nowIso,
      latencyMs: safeLatency,
      connectionStatus: outcome.connectionStatus,
    });
  }

  public clearCache(): void {
    this.validationCache.clear();
    this.latencyHistoryMap.clear();
    this.runtimeEnabledOverrides.clear();
    this.lastAutoConnectAtIso = null;
  }

  public getLastAutoConnectAtIso(): string | null {
    return this.lastAutoConnectAtIso;
  }

  public getPublicConfigs(): ApprovedBrokerPublicConfig[] {
    return APPROVED_BROKER_IDS.map((providerId) => {
      const def = PROVIDER_DEFINITIONS[providerId];
      const fields = this.readEnvFields(providerId);
      const enabledInfo = this.resolveEnabledState(providerId, fields.configured);
      const cached = this.getFreshCacheEntry(providerId, fields.fingerprint);

      const connectionStatus: BrokerProviderConnectionStatus = !fields.configured
        ? cached?.connectionStatus === 'PUBLIC_PING_ONLY'
          ? 'PUBLIC_PING_ONLY'
          : 'MISSING_SERVER_CREDENTIALS'
        : cached
        ? cached.connectionStatus
        : 'UNVERIFIED';

      const verifiedForRouting = fields.configured && isVerifiedConnectionStatus(connectionStatus);

      const defaultDetail = !fields.configured
        ? `Missing server credentials (${fields.missingEnvVars.join(', ')}). Configure in Server Secrets.`
        : cached
        ? cached.statusDetail
        : `Server credentials configured (${
            fields.isSandboxOrPaper ? 'Paper/Sandbox' : 'Live'
          }). Connection validation required before order routing.`;

      let endpointHost = fields.endpointBase;
      try {
        endpointHost = new URL(fields.endpointBase).host;
      } catch {
        // Fallback if malformed URL
      }

      const lastLatencyMs = cached?.latencyMs ?? null;
      const latencyStats = this.computeLatencyStats(providerId, lastLatencyMs, connectionStatus);

      return {
        providerId,
        displayName: def.displayName,
        enabled: enabledInfo.enabled,
        enabledSource: enabledInfo.source,
        configured: fields.configured,
        environmentMode: fields.isSandboxOrPaper ? 'PAPER_SANDBOX' : 'LIVE',
        endpointHost,
        requiredEnvVars: def.requiredEnvVars,
        missingEnvVars: fields.missingEnvVars,
        maskedCredentialHint: cached?.maskedCredentialHint ?? fields.maskedHint,
        assetCategories: def.assetCategories,
        ugandaEligible: def.ugandaEligible,
        recommendedRole: def.recommendedRole,
        nonRecommendedInUganda: def.nonRecommendedInUganda,
        p2pMobileMoneyProhibited: def.p2pMobileMoneyProhibited,
        ugandaComplianceWarning: def.ugandaComplianceWarning,
        licensingTier: def.licensingTier,
        regulatorySummary: def.regulatorySummary,
        minDepositUsd: def.minDepositUsd,
        fundingRails: def.fundingRails,
        supportsPublicPing: def.supportsPublicPing,
        connectionStatus,
        verifiedForRouting,
        lastValidatedAtIso: cached?.validatedAtIso ?? null,
        lastLatencyMs,
        avgLatencyMs: latencyStats.avgLatencyMs,
        p95LatencyMs: latencyStats.p95LatencyMs,
        maxLatencyMs: latencyStats.maxLatencyMs,
        bottleneckSeverity: latencyStats.bottleneckSeverity,
        latencyHistory: latencyStats.latencyHistory,
        statusDetail: this.redactSecretsFromText(defaultDetail),
      };
    });
  }

  private async probeDerivWebSocket(
    token: string | undefined,
    appId: string,
    endpointBase: string
  ): Promise<{
    connectionStatus: BrokerProviderConnectionStatus;
    maskedHint: string | null;
    detail: string;
  }> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`${endpointBase}?app_id=${encodeURIComponent(appId)}`);
      let settled = false;
      const finish = (res: {
        connectionStatus: BrokerProviderConnectionStatus;
        maskedHint: string | null;
        detail: string;
      }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          // Ignore close error
        }
        resolve(res);
      };

      const timer = setTimeout(() => {
        finish({
          connectionStatus: 'ERROR',
          maskedHint: null,
          detail: 'Deriv TLS WebSocket verification timed out after 4000ms.',
        });
      }, 4000);

      ws.on('open', () => {
        if (token) {
          ws.send(JSON.stringify({ authorize: token }));
        } else {
          ws.send(JSON.stringify({ ping: 1 }));
        }
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as {
            error?: { message?: string };
            authorize?: { loginid?: string; currency?: string; is_virtual?: number };
            ping?: string;
          };
          if (msg.error) {
            finish({
              connectionStatus: 'ERROR',
              maskedHint: null,
              detail: `Deriv API error: ${this.redactSecretsFromText(
                msg.error.message || 'Unknown error'
              )}`,
            });
            return;
          }
          if (msg.authorize) {
            const isVirtual = Boolean(msg.authorize.is_virtual);
            const hint = maskCredentialHint(msg.authorize.loginid) ?? `App ${appId}`;
            finish({
              connectionStatus: isVirtual ? 'CONNECTED_PAPER_SANDBOX' : 'CONNECTED_LIVE',
              maskedHint: hint,
              detail: `Authorized Deriv ${isVirtual ? 'Virtual/Demo' : 'Real'} account (${hint}, ${
                msg.authorize.currency ?? 'USD'
              }).`,
            });
            return;
          }
          if (msg.ping === 'pong') {
            finish({
              connectionStatus: 'PUBLIC_PING_ONLY',
              maskedHint: `Public App ${appId}`,
              detail:
                'Deriv public WebSocket heartbeat verified (pong); add DERIV_API_TOKEN in Server Secrets for authenticated order routing.',
            });
          }
        } catch {
          finish({
            connectionStatus: 'ERROR',
            maskedHint: null,
            detail: 'Deriv WebSocket returned malformed JSON during handshake.',
          });
        }
      });

      ws.on('error', (err) => {
        finish({
          connectionStatus: 'ERROR',
          maskedHint: null,
          detail: `Deriv WebSocket connection failed: ${this.redactSecretsFromText(err.message)}`,
        });
      });
    });
  }

  public async validateProviderConnection(
    providerId: ApprovedBrokerProviderId,
    options: { forceFresh?: boolean; allowPublicPingWhenUnconfigured?: boolean } = {}
  ): Promise<ProviderValidationCheckResult> {
    const def = PROVIDER_DEFINITIONS[providerId];
    const fields = this.readEnvFields(providerId);
    const creds = this.resolveCredentials(providerId);
    const enabledInfo = this.resolveEnabledState(providerId, fields.configured);

    if (!options.forceFresh) {
      const cached = this.getFreshCacheEntry(providerId, fields.fingerprint);
      if (
        cached &&
        ((fields.configured && isVerifiedConnectionStatus(cached.connectionStatus)) ||
          (!fields.configured &&
            options.allowPublicPingWhenUnconfigured &&
            cached.connectionStatus === 'PUBLIC_PING_ONLY'))
      ) {
        return {
          providerId,
          displayName: def.displayName,
          enabled: enabledInfo.enabled,
          configured: fields.configured,
          connectionStatus: cached.connectionStatus,
          verifiedForRouting: fields.configured && isVerifiedConnectionStatus(cached.connectionStatus),
          cached: true,
          validatedAtIso: cached.validatedAtIso,
          latencyMs: cached.latencyMs,
          reason: cached.statusDetail,
          maskedCredentialHint: cached.maskedCredentialHint,
        };
      }
    }

    const startedAt = performance.now();
    const nowIso = new Date().toISOString();
    let connectionStatus: BrokerProviderConnectionStatus = 'MISSING_SERVER_CREDENTIALS';
    let maskedHint: string | null = creds.maskedHint;
    let statusDetail = `Missing server env vars: ${fields.missingEnvVars.join(', ')}.`;

    try {
      if (providerId === 'ALPACA') {
        const apiKey = creds.getSecretValue('apiKey');
        const apiSecret = creds.getSecretValue('apiSecret');
        if (apiKey && apiSecret) {
          const res = await fetchWithTimeout(`${creds.endpointBase}/v2/account`, {
            headers: {
              'APCA-API-KEY-ID': apiKey,
              'APCA-API-SECRET-KEY': apiSecret,
            },
          });
          if (res.ok) {
            const acc = (await res.json()) as {
              account_number?: string;
              status?: string;
              currency?: string;
              buying_power?: string;
            };
            connectionStatus = creds.isSandboxOrPaper ? 'CONNECTED_PAPER_SANDBOX' : 'CONNECTED_LIVE';
            maskedHint = maskCredentialHint(acc.account_number ?? apiKey);
            statusDetail = `Alpaca ${creds.isSandboxOrPaper ? 'Paper' : 'Live'} account ${
              acc.status ?? 'ACTIVE'
            } (${acc.currency ?? 'USD'}, Buying Power $${Number(
              acc.buying_power ?? 0
            ).toLocaleString()}).`;
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `Alpaca authentication failed with HTTP ${res.status}. Verify ALPACA_API_KEY, ALPACA_API_SECRET, and ALPACA_PAPER.`;
          }
        } else if (options.allowPublicPingWhenUnconfigured) {
          const clockRes = await fetchWithTimeout('https://paper-api.alpaca.markets/v2/clock').catch(
            () => null
          );
          connectionStatus =
            clockRes && clockRes.ok ? 'PUBLIC_PING_ONLY' : 'MISSING_SERVER_CREDENTIALS';
          statusDetail =
            clockRes && clockRes.ok
              ? 'Alpaca public clock reachable; add ALPACA_API_KEY & ALPACA_API_SECRET to Server Secrets.'
              : 'ALPACA_API_KEY / ALPACA_API_SECRET not configured in Server Secrets.';
        }
      } else if (providerId === 'DERIV') {
        const token = creds.getSecretValue('apiToken');
        const appId = creds.getSecretValue('appId') || '1089';
        if (token || options.allowPublicPingWhenUnconfigured) {
          const wsRes = await this.probeDerivWebSocket(token, appId, creds.endpointBase);
          connectionStatus = wsRes.connectionStatus;
          maskedHint = wsRes.maskedHint;
          statusDetail = wsRes.detail;
        }
      } else if (providerId === 'BINANCE') {
        const apiKey = creds.getSecretValue('apiKey');
        const apiSecret = creds.getSecretValue('apiSecret');
        if (apiKey && apiSecret) {
          const ts = Date.now();
          const qs = `timestamp=${ts}&recvWindow=5000`;
          const sig = crypto.createHmac('sha256', apiSecret).update(qs).digest('hex');
          const res = await fetchWithTimeout(
            `${creds.endpointBase}/api/v3/account?${qs}&signature=${sig}`,
            {
              headers: { 'X-MBX-APIKEY': apiKey },
            }
          );
          if (res.ok) {
            const acc = (await res.json()) as {
              accountType?: string;
              canTrade?: boolean;
            };
            connectionStatus = creds.isSandboxOrPaper ? 'CONNECTED_PAPER_SANDBOX' : 'CONNECTED_LIVE';
            statusDetail = `Binance ${creds.isSandboxOrPaper ? 'Spot Testnet' : 'Global Spot'} verified (type=${
              acc.accountType ?? 'SPOT'
            }, canTrade=${Boolean(acc.canTrade)}).`;
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `Binance ${creds.isSandboxOrPaper ? 'Testnet' : 'Spot'} returned HTTP ${
              res.status
            }. Verify API key permissions & HMAC clock sync.`;
          }
        } else if (options.allowPublicPingWhenUnconfigured) {
          const timeRes = await fetchWithTimeout(`${creds.endpointBase}/api/v3/time`).catch(
            () => null
          );
          connectionStatus =
            timeRes && timeRes.ok ? 'PUBLIC_PING_ONLY' : 'MISSING_SERVER_CREDENTIALS';
          statusDetail =
            timeRes && timeRes.ok
              ? `Binance ${
                  creds.isSandboxOrPaper ? 'Testnet' : 'Global'
                } public time reachable; add BINANCE_API_KEY & BINANCE_API_SECRET for authenticated routing.`
              : 'BINANCE_API_KEY / BINANCE_API_SECRET missing from Server Secrets.';
        }
      } else if (providerId === 'OANDA') {
        const token = creds.getSecretValue('apiToken');
        const accountId = creds.getSecretValue('accountId');
        if (token && accountId) {
          const res = await fetchWithTimeout(
            `${creds.endpointBase}/v3/accounts/${encodeURIComponent(accountId)}/summary`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (res.ok) {
            const payload = (await res.json()) as {
              account?: { id?: string; currency?: string; balance?: string };
            };
            connectionStatus = creds.isSandboxOrPaper ? 'CONNECTED_PAPER_SANDBOX' : 'CONNECTED_LIVE';
            maskedHint = maskCredentialHint(payload.account?.id ?? accountId);
            statusDetail = `OANDA v20 ${creds.isSandboxOrPaper ? 'fxPractice' : 'Live'} verified (${
              payload.account?.currency ?? 'USD'
            } balance ${payload.account?.balance ?? 'n/a'}).`;
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `OANDA v20 returned HTTP ${res.status}. Verify OANDA_API_TOKEN and OANDA_ACCOUNT_ID.`;
          }
        }
      } else if (providerId === 'BYBIT') {
        const apiKey = creds.getSecretValue('apiKey');
        const apiSecret = creds.getSecretValue('apiSecret');
        if (apiKey && apiSecret) {
          const ts = String(Date.now());
          const recvWindow = '5000';
          const query = 'accountType=UNIFIED';
          const signPayload = `${ts}${apiKey}${recvWindow}${query}`;
          const sign = crypto.createHmac('sha256', apiSecret).update(signPayload).digest('hex');
          const res = await fetchWithTimeout(
            `${creds.endpointBase}/v5/account/wallet-balance?${query}`,
            {
              headers: {
                'X-BAPI-API-KEY': apiKey,
                'X-BAPI-SIGN': sign,
                'X-BAPI-TIMESTAMP': ts,
                'X-BAPI-RECV-WINDOW': recvWindow,
              },
            }
          );
          if (res.ok) {
            const json = (await res.json()) as {
              retCode?: number;
              retMsg?: string;
              result?: { list?: Array<{ totalEquity?: string }> };
            };
            if (json.retCode === 0) {
              connectionStatus = creds.isSandboxOrPaper
                ? 'CONNECTED_PAPER_SANDBOX'
                : 'CONNECTED_LIVE';
              const eq = json.result?.list?.[0]?.totalEquity ?? '0';
              statusDetail = `Bybit v5 ${creds.isSandboxOrPaper ? 'Testnet' : 'Unified'} verified (Equity $${Number(eq).toLocaleString()}).`;
            } else {
              connectionStatus = 'ERROR';
              statusDetail = `Bybit authentication error (${json.retCode}): ${json.retMsg ?? 'Rejected'}`;
            }
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `Bybit v5 returned HTTP ${res.status}. Verify BYBIT_API_KEY & BYBIT_API_SECRET.`;
          }
        } else if (options.allowPublicPingWhenUnconfigured) {
          const timeRes = await fetchWithTimeout(`${creds.endpointBase}/v5/market/time`).catch(
            () => null
          );
          connectionStatus =
            timeRes && timeRes.ok ? 'PUBLIC_PING_ONLY' : 'MISSING_SERVER_CREDENTIALS';
          statusDetail =
            timeRes && timeRes.ok
              ? `Bybit v5 ${
                  creds.isSandboxOrPaper ? 'Testnet' : 'Mainnet'
                } public clock reachable; add BYBIT_API_KEY & BYBIT_API_SECRET for authenticated routing.`
              : 'BYBIT_API_KEY / BYBIT_API_SECRET missing from Server Secrets.';
        }
      } else if (providerId === 'OKX') {
        const apiKey = creds.getSecretValue('apiKey');
        const apiSecret = creds.getSecretValue('apiSecret');
        const passphrase = creds.getSecretValue('passphrase');
        if (apiKey && apiSecret && passphrase) {
          const timestamp = new Date().toISOString();
          const requestPath = '/api/v5/account/balance';
          const sign = crypto
            .createHmac('sha256', apiSecret)
            .update(`${timestamp}GET${requestPath}`)
            .digest('base64');
          const headers: Record<string, string> = {
            'OK-ACCESS-KEY': apiKey,
            'OK-ACCESS-SIGN': sign,
            'OK-ACCESS-TIMESTAMP': timestamp,
            'OK-ACCESS-PASSPHRASE': passphrase,
          };
          if (creds.isSandboxOrPaper) {
            headers['x-simulated-trading'] = '1';
          }
          const res = await fetchWithTimeout(`${creds.endpointBase}${requestPath}`, { headers });
          if (res.ok) {
            const json = (await res.json()) as {
              code?: string;
              msg?: string;
              data?: Array<{ totalEq?: string }>;
            };
            if (json.code === '0') {
              connectionStatus = creds.isSandboxOrPaper
                ? 'CONNECTED_PAPER_SANDBOX'
                : 'CONNECTED_LIVE';
              const eq = json.data?.[0]?.totalEq ?? '0';
              statusDetail = `OKX v5 ${creds.isSandboxOrPaper ? 'Demo' : 'Live'} verified (Total Equity $${Number(eq).toLocaleString()}).`;
            } else {
              connectionStatus = 'ERROR';
              statusDetail = `OKX authentication error (${json.code}): ${json.msg ?? 'Rejected'}`;
            }
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `OKX v5 returned HTTP ${res.status}. Verify OKX credentials & passphrase.`;
          }
        } else if (options.allowPublicPingWhenUnconfigured) {
          const timeRes = await fetchWithTimeout(`${creds.endpointBase}/api/v5/public/time`).catch(
            () => null
          );
          connectionStatus =
            timeRes && timeRes.ok ? 'PUBLIC_PING_ONLY' : 'MISSING_SERVER_CREDENTIALS';
          statusDetail =
            timeRes && timeRes.ok
              ? 'OKX v5 public time reachable; add OKX_API_KEY, OKX_API_SECRET & OKX_PASSPHRASE in Server Secrets.'
              : 'OKX credentials missing from Server Secrets.';
        }
      } else if (providerId === 'METAAPI_MT5') {
        const token = creds.getSecretValue('apiToken');
        const accountId = creds.getSecretValue('accountId');
        const brokerLabel = creds.getSecretValue('brokerLabel') || 'MT4/MT5';
        if (token && accountId) {
          const res = await fetchWithTimeout(
            `${creds.endpointBase}/users/current/accounts/${encodeURIComponent(
              accountId
            )}/account-information`,
            {
              headers: {
                Accept: 'application/json',
                'auth-token': token,
              },
            }
          );
          if (res.ok) {
            const acc = (await res.json()) as {
              broker?: string;
              server?: string;
              currency?: string;
              equity?: number;
              type?: string;
              tradeAllowed?: boolean;
            };
            const isDemo =
              acc.type === 'ACCOUNT_TRADE_MODE_DEMO' || creds.isSandboxOrPaper;
            connectionStatus = isDemo ? 'CONNECTED_PAPER_SANDBOX' : 'CONNECTED_LIVE';
            maskedHint = `${acc.broker ?? brokerLabel} (${maskCredentialHint(accountId)})`;
            statusDetail = `MetaApi MT4/MT5 verified (${acc.broker ?? brokerLabel} · ${
              acc.server ?? 'MT5'
            }, Equity ${Number(acc.equity ?? 0).toLocaleString()} ${acc.currency ?? 'USD'}).`;
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `MetaApi returned HTTP ${res.status}. Verify METAAPI_TOKEN, METAAPI_ACCOUNT_ID, and METAAPI_REGION.`;
          }
        }
      } else if (providerId === 'IBKR') {
        const gatewayUrl = creds.getSecretValue('apiToken');
        const accountId = creds.getSecretValue('accountId');
        if (gatewayUrl && accountId) {
          const res = await fetchWithTimeout(`${gatewayUrl}/v1/api/iserver/auth/status`, {
            method: 'POST',
          });
          if (res.ok) {
            const authStatus = (await res.json()) as {
              authenticated?: boolean;
              connected?: boolean;
            };
            if (authStatus.authenticated) {
              connectionStatus = creds.isSandboxOrPaper
                ? 'CONNECTED_PAPER_SANDBOX'
                : 'CONNECTED_LIVE';
              statusDetail = `IBKR Client Portal Gateway authenticated (${maskCredentialHint(accountId)}).`;
            } else {
              connectionStatus = 'ERROR';
              statusDetail =
                'IBKR Client Portal Gateway reachable but session is not authenticated. Sign in via Client Portal Gateway.';
            }
          } else {
            connectionStatus = 'ERROR';
            statusDetail = `IBKR Client Portal Gateway returned HTTP ${res.status}.`;
          }
        }
      }
    } catch (err) {
      connectionStatus = 'ERROR';
      statusDetail = `Connectivity verification failed: ${this.redactSecretsFromText(err)}`;
    }

    const latencyMs = Number((performance.now() - startedAt).toFixed(1));
    const safeDetail = this.redactSecretsFromText(statusDetail);

    this.validationCache.set(providerId, {
      connectionStatus,
      maskedCredentialHint: maskedHint,
      validatedAtIso: nowIso,
      validatedAtMs: Date.now(),
      latencyMs,
      statusDetail: safeDetail,
      credentialFingerprint: fields.fingerprint,
    });

    if (connectionStatus !== 'MISSING_SERVER_CREDENTIALS') {
      this.appendLatencySample(providerId, {
        timestampIso: nowIso,
        latencyMs,
        connectionStatus,
      });
    }

    const verifiedForRouting = fields.configured && isVerifiedConnectionStatus(connectionStatus);

    return {
      providerId,
      displayName: def.displayName,
      enabled: enabledInfo.enabled,
      configured: fields.configured,
      connectionStatus,
      verifiedForRouting,
      cached: false,
      validatedAtIso: nowIso,
      latencyMs,
      reason: safeDetail,
      maskedCredentialHint: maskedHint,
    };
  }

  public async autoConnectProviders(
    options: { probePublic?: boolean; forceFresh?: boolean } = {}
  ): Promise<AutoConnectSummary> {
    const configs = this.getPublicConfigs();
    const targets = configs.filter(
      (cfg) => cfg.configured || cfg.enabled || (options.probePublic && cfg.supportsPublicPing)
    );

    const results = await Promise.all(
      targets.map((cfg) =>
        this.validateProviderConnection(cfg.providerId, {
          forceFresh: options.forceFresh ?? false,
          allowPublicPingWhenUnconfigured: Boolean(options.probePublic),
        })
      )
    );

    const ranAtIso = new Date().toISOString();
    this.lastAutoConnectAtIso = ranAtIso;

    return {
      ranAtIso,
      configuredCount: configs.filter((c) => c.configured).length,
      verifiedCount: results.filter((r) => r.verifiedForRouting).length,
      publicReachableCount: results.filter((r) => r.connectionStatus === 'PUBLIC_PING_ONLY').length,
      errorCount: results.filter((r) => r.connectionStatus === 'ERROR').length,
      results,
    };
  }

  public async validateEnabledProvidersForRouting(
    options: {
      targetProviderId?: ApprovedBrokerProviderId;
      forceFresh?: boolean;
    } = {}
  ): Promise<PreRouteValidationSummary> {
    const configs = this.getPublicConfigs();
    const toCheck = new Set<ApprovedBrokerProviderId>();

    for (const cfg of configs) {
      if (cfg.enabled) {
        toCheck.add(cfg.providerId);
      }
    }
    if (options.targetProviderId) {
      toCheck.add(options.targetProviderId);
    }

    if (toCheck.size === 0) {
      return {
        allowed: true,
        checkedCount: 0,
        verifiedCount: 0,
        failedProviders: [],
        code: 'NO_EXTERNAL_PROVIDERS_ENABLED',
        blockingReason: null,
        results: [],
      };
    }

    const results = await Promise.all(
      Array.from(toCheck).map((id) =>
        this.validateProviderConnection(id, {
          forceFresh: options.forceFresh,
          allowPublicPingWhenUnconfigured: false,
        })
      )
    );

    const failed = results.filter((r) => !r.verifiedForRouting);
    if (failed.length > 0) {
      const failedSummary = failed
        .map((f) => `${f.providerId} (${f.connectionStatus}: ${f.reason})`)
        .join(' · ');
      return {
        allowed: false,
        checkedCount: results.length,
        verifiedCount: results.length - failed.length,
        failedProviders: failed.map((f) => f.providerId),
        code: 'PROVIDER_CONNECTION_UNVERIFIED',
        blockingReason: this.redactSecretsFromText(
          `BROKER_VALIDATION_VETO: Execution routing blocked until enabled providers confirm connection — ${failedSummary}`
        ),
        results,
      };
    }

    return {
      allowed: true,
      checkedCount: results.length,
      verifiedCount: results.length,
      failedProviders: [],
      code: 'APPROVED',
      blockingReason: null,
      results,
    };
  }
}

export const brokerConfigManager = new BrokerConfigManager();

export function isVerifiedConnectionStatus(status: BrokerProviderConnectionStatus): boolean {
  return status === 'CONNECTED_LIVE' || status === 'CONNECTED_PAPER_SANDBOX';
}

export function redactSecretsFromText(input: unknown): string {
  return brokerConfigManager.redactSecretsFromText(input);
}

export function redactSensitivePayload<T>(payload: T): T {
  return brokerConfigManager.redactSensitivePayload(payload);
}

export function resolveApprovedBrokerCredentials(
  providerId: ApprovedBrokerProviderId
): ResolvedBrokerCredentials {
  return brokerConfigManager.resolveCredentials(providerId);
}

export function setApprovedProviderEnabledOverride(
  providerId: ApprovedBrokerProviderId,
  enabled: boolean | null
): ApprovedBrokerPublicConfig[] {
  return brokerConfigManager.setEnabledOverride(providerId, enabled);
}

export function recordExternalProbeOutcome(
  providerId: ApprovedBrokerProviderId,
  outcome: {
    connectionStatus: BrokerProviderConnectionStatus;
    maskedCredentialHint: string | null;
    latencyMs: number;
    statusDetail: string;
    validatedAtIso?: string;
  }
): void {
  brokerConfigManager.recordProbeOutcome(providerId, outcome);
}

export function clearBrokerValidationCache(): void {
  brokerConfigManager.clearCache();
}

export function getApprovedBrokerPublicConfigs(): ApprovedBrokerPublicConfig[] {
  return brokerConfigManager.getPublicConfigs();
}

export async function validateApprovedProviderConnection(
  providerId: ApprovedBrokerProviderId,
  options: { forceFresh?: boolean; allowPublicPingWhenUnconfigured?: boolean } = {}
): Promise<ProviderValidationCheckResult> {
  return brokerConfigManager.validateProviderConnection(providerId, options);
}

export async function autoConnectConfiguredBrokers(
  options: { probePublic?: boolean; forceFresh?: boolean } = {}
): Promise<AutoConnectSummary> {
  return brokerConfigManager.autoConnectProviders(options);
}

export async function validateEnabledProvidersForRouting(
  options: {
    targetProviderId?: ApprovedBrokerProviderId;
    forceFresh?: boolean;
  } = {}
): Promise<PreRouteValidationSummary> {
  return brokerConfigManager.validateEnabledProvidersForRouting(options);
}
