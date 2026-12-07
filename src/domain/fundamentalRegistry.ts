// Pure Domain Layer — Fundamental Analysis Source Registry, Origin Independence & Licensing Enforcement (FAD-001 / PR-3)
// Zero I/O, Zero process.env, Zero framework/Node imports.

import type { FundamentalObservationV1 } from './contracts.ts';

export type SourceTier =
  | 'TIER_1_OFFICIAL'
  | 'TIER_2_EXCHANGE_OR_ONCHAIN'
  | 'TIER_3_MODEL_OR_EXTRACTOR'
  | 'TIER_4_CURATED_BASELINE';

export type RedistributionLicense =
  | 'PUBLIC_DOMAIN'
  | 'OPEN_ATTRIBUTION'
  | 'INTERNAL_RESEARCH_ONLY'
  | 'RESTRICTED_NO_REDISTRIBUTION';

export interface FundamentalSourceRecord {
  schemaVersion: '1.0';
  sourceId: string;
  upstreamOriginId: string;
  provider: string;
  displayName: string;
  tier: SourceTier;
  license: RedistributionLicense;
  redistributionAllowed: boolean;
  retentionDays: number;
  freshnessSlaSec: number;
  enabled: boolean;
  suspendedReason?: string;
  updatedAtIso: string;
  allowedHosts: readonly string[];
  assetClasses: readonly string[];
  notes: string;
}

export interface OriginIndependenceSummary {
  independentOriginCount: number;
  originIds: string[];
  activeObservationCount: number;
  deduplicatedSyndicationCount: number;
  sourcesRepresented: string[];
}

const DEFAULT_UPDATED_AT = '2026-01-01T00:00:00.000Z';

export const DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY: readonly FundamentalSourceRecord[] = [
  {
    schemaVersion: '1.0',
    sourceId: 'US_TREASURY_FISCAL',
    upstreamOriginId: 'ORIGIN_US_TREASURY',
    provider: 'US Department of the Treasury',
    displayName: 'US Treasury FiscalData Avg Interest Rates & Auctions',
    tier: 'TIER_1_OFFICIAL',
    license: 'PUBLIC_DOMAIN',
    redistributionAllowed: true,
    retentionDays: 3650,
    freshnessSlaSec: 86_400 * 35,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['api.fiscaldata.treasury.gov'],
    assetClasses: ['Forex', 'Commodities', 'Equities', 'Prediction'],
    notes: 'No API key required; official US sovereign borrowing cost & auction baseline.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'FRED_ST_LOUIS',
    upstreamOriginId: 'ORIGIN_FRED_MACRO',
    provider: 'Federal Reserve Bank of St. Louis',
    displayName: 'FRED Macro Series (DFII10 / CPIAUCSL / FEDFUNDS)',
    tier: 'TIER_1_OFFICIAL',
    license: 'RESTRICTED_NO_REDISTRIBUTION',
    redistributionAllowed: false,
    retentionDays: 1825,
    freshnessSlaSec: 86_400 * 7,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['api.stlouisfed.org'],
    assetClasses: ['Forex', 'Commodities', 'Equities', 'Prediction'],
    notes: 'Copyright-restricted third-party series on FRED; internal research only (FA-22).',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'SEC_EDGAR_XBRL',
    upstreamOriginId: 'ORIGIN_SEC_EDGAR',
    provider: 'US Securities & Exchange Commission',
    displayName: 'SEC EDGAR CompanyFacts XBRL API',
    tier: 'TIER_1_OFFICIAL',
    license: 'PUBLIC_DOMAIN',
    redistributionAllowed: true,
    retentionDays: 3650,
    freshnessSlaSec: 86_400 * 100,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['data.sec.gov'],
    assetClasses: ['Equities'],
    notes: 'Official GAAP XBRL corporate filings; requires User-Agent header per SEC fair-access policy.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'CFTC_COT_PUBLIC',
    upstreamOriginId: 'ORIGIN_CFTC_COT',
    provider: 'US Commodity Futures Trading Commission',
    displayName: 'CFTC Commitments of Traders (Legacy/Disaggregated Socrata API)',
    tier: 'TIER_1_OFFICIAL',
    license: 'PUBLIC_DOMAIN',
    redistributionAllowed: true,
    retentionDays: 3650,
    freshnessSlaSec: 86_400 * 10,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['publicreporting.cftc.gov'],
    assetClasses: ['Commodities', 'Forex'],
    notes: 'Weekly Friday publication reflecting Tuesday open interest snapshot (3-day reporting lag).',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'US_EIA_ENERGY',
    upstreamOriginId: 'ORIGIN_US_EIA',
    provider: 'US Energy Information Administration',
    displayName: 'US EIA Weekly Petroleum Status & Crude Inventory API',
    tier: 'TIER_1_OFFICIAL',
    license: 'PUBLIC_DOMAIN',
    redistributionAllowed: true,
    retentionDays: 1825,
    freshnessSlaSec: 86_400 * 9,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['api.eia.gov'],
    assetClasses: ['Commodities'],
    notes: 'Weekly crude supply balance; requires free EIA_API_KEY when live polling.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'DEFILLAMA_STABLECOINS',
    upstreamOriginId: 'ORIGIN_DEFILLAMA',
    provider: 'DefiLlama Open Data',
    displayName: 'DefiLlama Aggregate Stablecoin Liquidity & Supply',
    tier: 'TIER_2_EXCHANGE_OR_ONCHAIN',
    license: 'OPEN_ATTRIBUTION',
    redistributionAllowed: true,
    retentionDays: 1095,
    freshnessSlaSec: 86_400,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['stablecoins.llama.fi'],
    assetClasses: ['Crypto'],
    notes: 'Public on-chain liquidity denominator tracking USDT/USDC/DAI circulating expansion.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'CENTRAL_BANK_RSS',
    upstreamOriginId: 'ORIGIN_CENTRAL_BANK_RSS',
    provider: 'Federal Reserve & ECB Official Releases',
    displayName: 'Central Bank Official Monetary Policy RSS & Release Schedule',
    tier: 'TIER_1_OFFICIAL',
    license: 'PUBLIC_DOMAIN',
    redistributionAllowed: true,
    retentionDays: 1825,
    freshnessSlaSec: 3600 * 24,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['www.federalreserve.gov', 'www.ecb.europa.eu'],
    assetClasses: ['Forex', 'Commodities', 'Equities', 'Crypto', 'Prediction'],
    notes: 'Official central bank announcement feeds and policy calendar metadata.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'GEMINI_EXTRACTOR',
    upstreamOriginId: 'ORIGIN_GEMINI_LLM',
    provider: 'Governed LLM Structured Extractor',
    displayName: 'Gemini Structured Fundamental Evidence Extractor',
    tier: 'TIER_3_MODEL_OR_EXTRACTOR',
    license: 'INTERNAL_RESEARCH_ONLY',
    redistributionAllowed: false,
    retentionDays: 365,
    freshnessSlaSec: 86_400,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: ['generativelanguage.googleapis.com'],
    assetClasses: ['Forex', 'Commodities', 'Equities', 'Crypto', 'Prediction'],
    notes: 'Strictly bounded to INTERPRETATION or UNVERIFIED_CLAIM; cannot emit OBSERVED_FACT.',
  },
  {
    schemaVersion: '1.0',
    sourceId: 'CURATED_ATLAS',
    upstreamOriginId: 'ORIGIN_CURATED_ATLAS',
    provider: 'ATLAS Internal Curated Registry',
    displayName: 'Curated Structural Baseline (Fallback Only)',
    tier: 'TIER_4_CURATED_BASELINE',
    license: 'INTERNAL_RESEARCH_ONLY',
    redistributionAllowed: false,
    retentionDays: 365,
    freshnessSlaSec: 1,
    enabled: true,
    updatedAtIso: DEFAULT_UPDATED_AT,
    allowedHosts: [],
    assetClasses: ['Forex', 'Commodities', 'Equities', 'Crypto', 'Prediction'],
    notes: 'Explicitly marked isSyntheticOrCurated=true and non-actionable for autonomous alpha.',
  },
];

export function createInitialFundamentalSourceRegistry(): FundamentalSourceRecord[] {
  return DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY.map((src) => ({
    ...src,
    allowedHosts: [...src.allowedHosts],
    assetClasses: [...src.assetClasses],
  }));
}

/**
 * Deduplicates observations by `upstreamOriginId` so syndicated feeds from the same
 * ultimate origin never artificially inflate independent confirmation counts (FA-08 / PR-3).
 */
export function countIndependentOrigins(
  observations: readonly Pick<
    FundamentalObservationV1,
    'upstreamOriginId' | 'sourceId' | 'status' | 'isSyntheticOrCurated'
  >[],
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): OriginIndependenceSummary {
  const originSet = new Set<string>();
  const sourceSet = new Set<string>();
  let activeCount = 0;

  for (const obs of observations) {
    if (obs.status !== 'ACTIVE') continue;
    if (obs.isSyntheticOrCurated) continue;
    const regEntry = registry.find((r) => r.sourceId === obs.sourceId);
    if (regEntry && !regEntry.enabled) continue;
    activeCount += 1;
    const canonicalOrigin = (obs.upstreamOriginId || regEntry?.upstreamOriginId || obs.sourceId).trim();
    if (canonicalOrigin) originSet.add(canonicalOrigin);
    if (obs.sourceId) sourceSet.add(obs.sourceId);
  }

  return {
    independentOriginCount: originSet.size,
    originIds: Array.from(originSet),
    activeObservationCount: activeCount,
    deduplicatedSyndicationCount: Math.max(0, activeCount - originSet.size),
    sourcesRepresented: Array.from(sourceSet),
  };
}

export function canRedistributeSourceData(
  sourceId: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): { allowed: boolean; license: RedistributionLicense; reason: string } {
  const rec = registry.find((r) => r.sourceId === sourceId);
  if (!rec) {
    return {
      allowed: false,
      license: 'RESTRICTED_NO_REDISTRIBUTION',
      reason: `Unregistered fundamental source '${sourceId}' blocked from redistribution by default.`,
    };
  }
  if (!rec.redistributionAllowed || rec.license === 'RESTRICTED_NO_REDISTRIBUTION') {
    return {
      allowed: false,
      license: rec.license,
      reason: `Source ${rec.sourceId} (${rec.license}) is restricted to internal research and cannot be externally redistributed.`,
    };
  }
  return {
    allowed: true,
    license: rec.license,
    reason: `Source ${rec.sourceId} permitted under ${rec.license}.`,
  };
}

export function isHostAllowlistedForRegistry(
  hostname: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): boolean {
  const cleanHost = hostname.trim().toLowerCase();
  return registry.some((src) => src.allowedHosts.includes(cleanHost));
}

export function setFundamentalSourceStatus(
  registry: readonly FundamentalSourceRecord[],
  params: {
    sourceId: string;
    enabled: boolean;
    reason?: string;
    nowIso: string;
  }
): {
  ok: boolean;
  registry: FundamentalSourceRecord[];
  updated?: FundamentalSourceRecord;
  error?: string;
} {
  const idx = registry.findIndex((r) => r.sourceId === params.sourceId);
  if (idx < 0) {
    return {
      ok: false,
      registry: registry.map((r) => ({ ...r })),
      error: `Unknown fundamental source '${params.sourceId}'.`,
    };
  }
  const next = registry.map((r, i) =>
    i === idx
      ? {
          ...r,
          enabled: params.enabled,
          suspendedReason: params.enabled ? undefined : params.reason || 'Suspended by operator',
          updatedAtIso: params.nowIso,
        }
      : { ...r }
  );
  return {
    ok: true,
    registry: next,
    updated: next[idx],
  };
}

export function isWithinRetentionPolicy(
  recordedAtIso: string,
  nowIso: string,
  source: Pick<FundamentalSourceRecord, 'retentionDays'>
): boolean {
  const recMs = Date.parse(recordedAtIso);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(recMs) || !Number.isFinite(nowMs)) return false;
  const maxAgeMs = Math.max(1, source.retentionDays) * 86_400_000;
  return nowMs - recMs <= maxAgeMs;
}
