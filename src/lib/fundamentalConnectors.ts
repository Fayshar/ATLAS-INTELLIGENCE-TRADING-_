import type { FundamentalEventRiskWindowV1 } from '../domain/contracts.ts';
import type { BuildFundamentalObservationInput } from '../domain/fundamentalNormalization.ts';
import {
  DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY,
  isHostAllowlistedForRegistry,
  type FundamentalSourceRecord,
} from '../domain/fundamentalRegistry.ts';
import type { ConnectorPollStatus } from './fundamentalStore.ts';

export interface Tier1PollResult {
  fetchedAtIso: string;
  observations: BuildFundamentalObservationInput[];
  eventWindows: FundamentalEventRiskWindowV1[];
  connectorStatuses: ConnectorPollStatus[];
}

const REQUEST_TIMEOUT_MS = 8_000;

async function safeAllowlistedFetch(
  urlStr: string,
  registry: readonly FundamentalSourceRecord[],
  init?: RequestInit
): Promise<Response> {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:') {
    throw new Error(`SSRF Guard: blocked non-HTTPS protocol '${parsed.protocol}'`);
  }
  if (!isHostAllowlistedForRegistry(parsed.hostname, registry)) {
    throw new Error(`SSRF Guard: host '${parsed.hostname}' is not in Fundamental Source Registry`);
  }
  return fetch(urlStr, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

function toIsoDateFloor(dateStr: string | undefined, fallbackIso: string): string {
  if (!dateStr) return fallbackIso;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
    ? `${dateStr.trim()}T14:00:00.000Z`
    : dateStr.trim();
  const parsedMs = Date.parse(normalized);
  if (!Number.isFinite(parsedMs)) return fallbackIso;
  // Never exceed fallbackIso when dateStr is timezone-offset
  return new Date(Math.min(parsedMs, Date.parse(fallbackIso))).toISOString();
}

export async function fetchUsTreasuryFiscalRates(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'US_TREASURY_FISCAL';
  try {
    const url =
      'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=5';
    const res = await safeAllowlistedFetch(url, registry, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      data?: Array<{
        record_date?: string;
        security_desc?: string;
        avg_interest_rate_amt?: string;
      }>;
    };
    const rows = Array.isArray(payload.data) ? payload.data : [];
    const targetRow =
      rows.find((r) => (r.security_desc || '').toLowerCase().includes('treasury notes')) ??
      rows.find((r) => (r.security_desc || '').toLowerCase().includes('total')) ??
      rows[0];

    const observations: BuildFundamentalObservationInput[] = [];
    if (targetRow && targetRow.avg_interest_rate_amt) {
      const rateNum = Number(targetRow.avg_interest_rate_amt);
      if (Number.isFinite(rateNum)) {
        const pubIso = toIsoDateFloor(targetRow.record_date, nowIso);
        observations.push({
          seriesId: 'US_TREASURY_AVG_INTEREST_RATE',
          sourceId,
          upstreamOriginId: 'ORIGIN_US_TREASURY',
          provider: 'US Department of the Treasury',
          sourceRecordId: `TREASURY-${targetRow.record_date || 'LATEST'}-${targetRow.security_desc || 'NOTES'}`,
          instrumentId: 'MACRO-USD',
          canonicalSymbol: 'MACRO-USD',
          primaryRole: 'CONTEXT',
          secondaryRoles: ['CONDITIONING'],
          epistemicStatus: 'OBSERVED_FACT',
          isSingleAuthoritativeSource: true,
          isSyntheticOrCurated: false,
          originalValue: rateNum,
          originalUnit: 'PCT',
          currency: 'USD',
          occurredAtIso: pubIso,
          publishedAtIso: pubIso,
          retrievedAtIso: nowIso,
          recordedAtIso: nowIso,
          note: targetRow.security_desc,
        });
      }
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched ${observations.length} Treasury FiscalData rate print(s)`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'Treasury fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchFredSeries(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'FRED_ST_LOUIS';
  const apiKey = (process.env.FRED_API_KEY || '').trim();
  if (!apiKey) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'SKIPPED_NO_KEY',
        recordsIngested: 0,
        message: 'Optional FRED_API_KEY not configured; Treasury/EDGAR/CFTC remain active',
        checkedAtIso: nowIso,
        latencyMs: 0,
      },
    };
  }

  try {
    const seriesIds = ['DFII10', 'FEDFUNDS'];
    const observations: BuildFundamentalObservationInput[] = [];
    for (const sid of seriesIds) {
      const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${sid}&api_key=${encodeURIComponent(
        apiKey
      )}&file_type=json&sort_order=desc&limit=1`;
      const res = await safeAllowlistedFetch(url, registry);
      if (!res.ok) continue;
      const body = (await res.json()) as {
        observations?: Array<{ date?: string; value?: string }>;
      };
      const latest = body.observations?.[0];
      const valNum = latest?.value ? Number(latest.value) : NaN;
      if (!Number.isFinite(valNum)) continue;
      const pubIso = toIsoDateFloor(latest?.date, nowIso);
      observations.push({
        seriesId: `FRED_${sid}`,
        sourceId,
        upstreamOriginId: 'ORIGIN_FRED_MACRO',
        provider: 'Federal Reserve Bank of St. Louis (FRED)',
        sourceRecordId: `FRED-${sid}-${latest?.date || 'LATEST'}`,
        instrumentId: 'MACRO-USD',
        canonicalSymbol: 'MACRO-USD',
        primaryRole: 'CONTEXT',
        epistemicStatus: 'OBSERVED_FACT',
        isSyntheticOrCurated: false,
        originalValue: valNum,
        originalUnit: 'PCT',
        currency: 'USD',
        occurredAtIso: pubIso,
        publishedAtIso: pubIso,
        retrievedAtIso: nowIso,
        recordedAtIso: nowIso,
      });
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched ${observations.length} FRED macro series`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'FRED fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchSecEdgarCompanyFacts(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'SEC_EDGAR_XBRL';
  const userAgent =
    (process.env.SEC_EDGAR_USER_AGENT || '').trim() ||
    'ATLAS-Research-Terminal admin@atlas.local';
  try {
    const url = 'https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json';
    const res = await safeAllowlistedFetch(url, registry, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as {
      facts?: {
        'us-gaap'?: Record<
          string,
          {
            units?: {
              USD?: Array<{
                end?: string;
                filed?: string;
                val?: number;
                form?: string;
                accn?: string;
              }>;
            };
          }
        >;
      };
    };

    const gaap = body.facts?.['us-gaap'];
    const revenueItems =
      gaap?.RevenueFromContractWithCustomerExcludingAssessedTax?.units?.USD ??
      gaap?.Revenues?.units?.USD ??
      [];
    const observations: BuildFundamentalObservationInput[] = [];
    if (revenueItems.length > 0) {
      const sorted = [...revenueItems]
        .filter((r) => typeof r.val === 'number' && Number.isFinite(r.val) && (r.form === '10-Q' || r.form === '10-K'))
        .sort((a, b) => Date.parse(b.filed || '') - Date.parse(a.filed || ''));
      const latest = sorted[0];
      if (latest && typeof latest.val === 'number') {
        const occurredIso = toIsoDateFloor(latest.end, nowIso);
        const pubIso = toIsoDateFloor(latest.filed, nowIso);
        const safeOccurred = Date.parse(occurredIso) <= Date.parse(pubIso) ? occurredIso : pubIso;
        observations.push({
          seriesId: 'SEC_EDGAR_USGAAP_REVENUE',
          sourceId,
          upstreamOriginId: 'ORIGIN_SEC_EDGAR',
          provider: 'US SEC EDGAR XBRL',
          sourceRecordId: `EDGAR-NVDA-${latest.accn || latest.filed || 'LATEST'}`,
          instrumentId: 'NVDA',
          canonicalSymbol: 'NVDA',
          primaryRole: 'CONDITIONING',
          epistemicStatus: 'OBSERVED_FACT',
          isSingleAuthoritativeSource: true,
          isSyntheticOrCurated: false,
          originalValue: latest.val,
          originalUnit: 'USD',
          currency: 'USD',
          occurredAtIso: safeOccurred,
          publishedAtIso: pubIso,
          retrievedAtIso: nowIso,
          recordedAtIso: nowIso,
          note: `${latest.form || 'FILING'} Revenue`,
        });
      }
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched ${observations.length} SEC EDGAR XBRL filing(s) for NVDA`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'SEC EDGAR fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchCftcCotPositioning(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'CFTC_COT_PUBLIC';
  try {
    const url =
      'https://publicreporting.cftc.gov/resource/6dca-aqww.json?$limit=15&$order=report_date_as_yyyy_mm_dd%20DESC';
    const res = await safeAllowlistedFetch(url, registry, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as Array<{
      cftc_contract_market_code?: string;
      market_and_exchange_names?: string;
      report_date_as_yyyy_mm_dd?: string;
      noncomm_positions_long_all?: string;
      noncomm_positions_short_all?: string;
    }>;

    const codeMap: Record<string, string> = {
      '088691': 'GOLD',
      '067651': 'CRUDE-WTI',
      '099741': 'EUR/USD',
      '097741': 'USD/JPY',
    };
    const observations: BuildFundamentalObservationInput[] = [];
    const seenSymbols = new Set<string>();
    for (const row of Array.isArray(rows) ? rows : []) {
      const code = (row.cftc_contract_market_code || '').trim();
      const sym = codeMap[code];
      if (!sym || seenSymbols.has(sym)) continue;
      const longVal = Number(row.noncomm_positions_long_all);
      const shortVal = Number(row.noncomm_positions_short_all);
      if (!Number.isFinite(longVal) || !Number.isFinite(shortVal)) continue;
      seenSymbols.add(sym);
      const netPos = longVal - shortVal;
      const occIso = toIsoDateFloor(row.report_date_as_yyyy_mm_dd, nowIso);
      // CFTC reflects Tuesday snapshot, released Friday (+3 days, capped at nowIso)
      const pubMs = Math.min(Date.parse(occIso) + 3 * 86_400_000, Date.parse(nowIso));
      const pubIso = new Date(pubMs).toISOString();
      observations.push({
        seriesId: 'CFTC_COT_NONCOMM_NET',
        sourceId,
        upstreamOriginId: 'ORIGIN_CFTC_COT',
        provider: 'US CFTC Commitments of Traders',
        sourceRecordId: `CFTC-${code}-${row.report_date_as_yyyy_mm_dd || 'LATEST'}`,
        instrumentId: sym,
        canonicalSymbol: sym,
        primaryRole: 'CONDITIONING',
        epistemicStatus: 'OBSERVED_FACT',
        isSingleAuthoritativeSource: true,
        isSyntheticOrCurated: false,
        originalValue: netPos,
        originalUnit: 'CONTRACTS',
        occurredAtIso: occIso,
        publishedAtIso: pubIso,
        retrievedAtIso: nowIso,
        recordedAtIso: nowIso,
        note: row.market_and_exchange_names,
      });
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched ${observations.length} CFTC COT positioning report(s)`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'CFTC COT fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchEiaPetroleumStatus(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'US_EIA_ENERGY';
  const apiKey = (process.env.EIA_API_KEY || '').trim();
  if (!apiKey) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'SKIPPED_NO_KEY',
        recordsIngested: 0,
        message: 'Optional EIA_API_KEY not configured; CFTC energy positioning remains active',
        checkedAtIso: nowIso,
        latencyMs: 0,
      },
    };
  }
  try {
    const url = `https://api.eia.gov/v2/petroleum/stoc/wstk/data/?api_key=${encodeURIComponent(
      apiKey
    )}&frequency=weekly&data[0]=value&facets[series][]=WCESTUS1&sort[0][column]=period&sort[0][direction]=desc&length=1`;
    const res = await safeAllowlistedFetch(url, registry);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as {
      response?: { data?: Array<{ period?: string; value?: number | string }> };
    };
    const row = body.response?.data?.[0];
    const valNum = row?.value !== undefined ? Number(row.value) : NaN;
    const observations: BuildFundamentalObservationInput[] = [];
    if (Number.isFinite(valNum)) {
      const pubIso = toIsoDateFloor(row?.period, nowIso);
      observations.push({
        seriesId: 'EIA_CRUDE_STOCKS_WCESTUS1',
        sourceId,
        upstreamOriginId: 'ORIGIN_US_EIA',
        provider: 'US Energy Information Administration',
        sourceRecordId: `EIA-WCESTUS1-${row?.period || 'LATEST'}`,
        instrumentId: 'CRUDE-WTI',
        canonicalSymbol: 'CRUDE-WTI',
        primaryRole: 'CONDITIONING',
        epistemicStatus: 'OBSERVED_FACT',
        isSingleAuthoritativeSource: true,
        isSyntheticOrCurated: false,
        originalValue: valNum,
        originalUnit: 'KBBL',
        occurredAtIso: pubIso,
        publishedAtIso: pubIso,
        retrievedAtIso: nowIso,
        recordedAtIso: nowIso,
      });
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched ${observations.length} EIA crude inventory print(s)`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'EIA fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchDefiLlamaStablecoins(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'DEFILLAMA_STABLECOINS';
  try {
    const url = 'https://stablecoins.llama.fi/stablecoins?includePrices=false';
    const res = await safeAllowlistedFetch(url, registry, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as {
      peggedAssets?: Array<{
        symbol?: string;
        circulating?: { peggedUSD?: number };
      }>;
    };
    const assets = Array.isArray(body.peggedAssets) ? body.peggedAssets : [];
    const totalUsd = assets
      .slice(0, 15)
      .reduce((sum, item) => sum + (Number(item.circulating?.peggedUSD) || 0), 0);

    const observations: BuildFundamentalObservationInput[] = [];
    if (Number.isFinite(totalUsd) && totalUsd > 0) {
      const dayBucket = nowIso.slice(0, 10);
      observations.push({
        seriesId: 'DEFILLAMA_STABLECOIN_SUPPLY_USD',
        sourceId,
        upstreamOriginId: 'ORIGIN_DEFILLAMA',
        provider: 'DefiLlama Open On-Chain Data',
        sourceRecordId: `LLAMA-STABLES-${dayBucket}`,
        instrumentId: 'BTC/USD',
        canonicalSymbol: 'BTC/USD',
        primaryRole: 'CONDITIONING',
        epistemicStatus: 'OBSERVED_FACT',
        isSingleAuthoritativeSource: false,
        isSyntheticOrCurated: false,
        originalValue: Number(totalUsd.toFixed(0)),
        originalUnit: 'USD',
        currency: 'USD',
        occurredAtIso: nowIso,
        publishedAtIso: nowIso,
        retrievedAtIso: nowIso,
        recordedAtIso: nowIso,
        note: 'Top-15 USD-pegged stablecoin circulating liquidity',
      });
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Fetched stablecoin circulating supply ($${Math.round(totalUsd / 1e9)}B)`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'DefiLlama fetch failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function fetchCentralBankRssAlerts(
  nowIso: string,
  registry: readonly FundamentalSourceRecord[] = DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY
): Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }> {
  const start = Date.now();
  const sourceId = 'CENTRAL_BANK_RSS';
  try {
    const feeds = [
      {
        bank: 'Federal Reserve',
        url: 'https://www.federalreserve.gov/feeds/press_monetary.xml',
      },
      {
        bank: 'European Central Bank',
        url: 'https://www.ecb.europa.eu/rss/press.html',
      },
    ];
    const observations: BuildFundamentalObservationInput[] = [];
    for (const feed of feeds) {
      try {
        const res = await safeAllowlistedFetch(feed.url, registry);
        if (!res.ok) continue;
        const xml = await res.text();
        const titleMatch = xml.match(/<item[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        const dateMatch = xml.match(/<item[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>/i);
        if (titleMatch?.[1]) {
          const titleClean = titleMatch[1].replace(/<[^>]+>/g, '').trim().slice(0, 140);
          const pubIso = dateMatch?.[1] ? toIsoDateFloor(dateMatch[1], nowIso) : nowIso;
          observations.push({
            seriesId: `CB_PRESS_${feed.bank === 'Federal Reserve' ? 'FED' : 'ECB'}`,
            sourceId,
            upstreamOriginId: 'ORIGIN_CENTRAL_BANK_RSS',
            provider: feed.bank,
            sourceRecordId: `CB-${feed.bank.slice(0, 3).toUpperCase()}-${pubIso.slice(0, 10)}`,
            instrumentId: 'MACRO-USD',
            canonicalSymbol: 'MACRO-USD',
            primaryRole: 'EVENT_RISK',
            epistemicStatus: 'OBSERVED_FACT',
            isSingleAuthoritativeSource: true,
            isSyntheticOrCurated: false,
            originalValue: titleClean,
            originalUnit: 'TEXT',
            occurredAtIso: pubIso,
            publishedAtIso: pubIso,
            retrievedAtIso: nowIso,
            recordedAtIso: nowIso,
          });
        }
      } catch {
        // Continue remaining RSS feeds cleanly
      }
    }
    return {
      observations,
      status: {
        sourceId,
        status: 'OK',
        recordsIngested: observations.length,
        message: `Checked ${feeds.length} central bank RSS feeds (${observations.length} latest items)`,
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      observations: [],
      status: {
        sourceId,
        status: 'ERROR',
        recordsIngested: 0,
        message: err instanceof Error ? err.message : 'Central bank RSS check failed',
        checkedAtIso: nowIso,
        latencyMs: Date.now() - start,
      },
    };
  }
}

export async function pollTier1FundamentalConnectors(opts?: {
  nowIso?: string;
  registry?: readonly FundamentalSourceRecord[];
  cadence?: 'ALL' | 'FAST_MACRO' | 'SLOW_STRUCTURAL';
}): Promise<Tier1PollResult> {
  const nowIso = opts?.nowIso ?? new Date().toISOString();
  const registry = opts?.registry ?? DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY;
  const cadence = opts?.cadence ?? 'ALL';

  const isEnabled = (sourceId: string) =>
    registry.find((s) => s.sourceId === sourceId)?.enabled ?? true;

  const jobs: Array<{
    sourceId: string;
    run: () => Promise<{ status: ConnectorPollStatus; observations: BuildFundamentalObservationInput[] }>;
  }> = [];

  if (cadence === 'ALL' || cadence === 'FAST_MACRO') {
    jobs.push(
      { sourceId: 'US_TREASURY_FISCAL', run: () => fetchUsTreasuryFiscalRates(nowIso, registry) },
      { sourceId: 'FRED_ST_LOUIS', run: () => fetchFredSeries(nowIso, registry) },
      { sourceId: 'CENTRAL_BANK_RSS', run: () => fetchCentralBankRssAlerts(nowIso, registry) },
      { sourceId: 'DEFILLAMA_STABLECOINS', run: () => fetchDefiLlamaStablecoins(nowIso, registry) }
    );
  }
  if (cadence === 'ALL' || cadence === 'SLOW_STRUCTURAL') {
    jobs.push(
      { sourceId: 'SEC_EDGAR_XBRL', run: () => fetchSecEdgarCompanyFacts(nowIso, registry) },
      { sourceId: 'CFTC_COT_PUBLIC', run: () => fetchCftcCotPositioning(nowIso, registry) },
      { sourceId: 'US_EIA_ENERGY', run: () => fetchEiaPetroleumStatus(nowIso, registry) }
    );
  }

  const settled = await Promise.allSettled(
    jobs.map(async (job) => {
      if (!isEnabled(job.sourceId)) {
        return {
          observations: [] as BuildFundamentalObservationInput[],
          status: {
            sourceId: job.sourceId,
            status: 'DISABLED' as const,
            recordsIngested: 0,
            message: 'Source disabled in Fundamental Source Registry',
            checkedAtIso: nowIso,
            latencyMs: 0,
          },
        };
      }
      return job.run();
    })
  );

  const observations: BuildFundamentalObservationInput[] = [];
  const connectorStatuses: ConnectorPollStatus[] = [];

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      observations.push(...res.value.observations);
      connectorStatuses.push(res.value.status);
    }
  }

  return {
    fetchedAtIso: nowIso,
    observations,
    eventWindows: [],
    connectorStatuses,
  };
}
