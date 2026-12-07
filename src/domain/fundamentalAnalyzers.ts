// Pure Domain Layer — Asset-Class Fundamental Analyzers & Dossier Section Assembler (FAD-001 / PR-8)
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import type { MarketRegime } from './arateEngine.ts';
import type {
  FundamentalDossierSectionV1,
  FundamentalEventRiskWindowV1,
  MarketSnapshotRef,
} from './contracts.ts';
import {
  buildEventRiskWindowFromMacroEvent,
  evaluateEventRiskWindows,
} from './fundamentalEvents.ts';
import type { StoredFundamentalObservation } from './fundamentalNormalization.ts';
import {
  countIndependentOrigins,
  DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY,
  type FundamentalSourceRecord,
} from './fundamentalRegistry.ts';
import type { ConfiguredMacroEvent } from './mccTelemetry.ts';
import type { LiveFundamentalObservationInput } from './totalMarketIntelligence.ts';
import type { MarketAsset } from '../types/atlas.ts';

export interface FundamentalInterpretationV1 {
  schemaVersion: '1.0';
  interpretationId: string;
  instrumentId: string;
  canonicalSymbol: string;
  analyzerFamily:
    | 'RATES_MACRO_ANALYZER'
    | 'CORPORATE_XBRL_ANALYZER'
    | 'COMMODITY_COT_EIA_ANALYZER'
    | 'CRYPTO_ONCHAIN_LIQUIDITY_ANALYZER'
    | 'BINARY_EVENT_ANALYZER';
  directionalStance: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL' | 'CONFLICTED';
  conditioningScore: number; // -1.0 to +1.0, regime-conditioned, 0 when insufficient evidence
  regimeConditionedOn: MarketRegime;
  supportingObservationIds: string[];
  contradictingObservationIds: string[];
  independentOriginCount: number;
  assumptions: string[];
  confounders: string[];
  invalidationConditions: string[];
  notApplicableMetrics: string[];
  summary: string;
  generatedAtIso: string;
}

export interface FundamentalAssemblyResult {
  section: FundamentalDossierSectionV1 & {
    independentOriginCount: number;
    originIds: string[];
    interpretations: FundamentalInterpretationV1[];
    contradictionDetected: boolean;
    staleCount: number;
    activeEventRiskPhase: string;
  };
  liveDomainObservations: Partial<
    Record<'FUNDAMENTAL' | 'FINANCIAL_VALUATION' | 'MACROECONOMIC' | 'GEOPOLITICAL', LiveFundamentalObservationInput>
  >;
  interpretations: FundamentalInterpretationV1[];
}

function isObservationRelevantToAsset(
  obs: StoredFundamentalObservation,
  asset: MarketAsset
): boolean {
  const symUpper = asset.symbol.toUpperCase();
  const obsSym = obs.canonicalSymbol.toUpperCase();
  if (obsSym === symUpper || obs.canonicalSymbol === 'MACRO-USD') {
    if (obs.canonicalSymbol === 'MACRO-USD') {
      return (
        asset.category === 'Forex' ||
        asset.category === 'Commodities' ||
        asset.category === 'Equities' ||
        asset.category === 'Prediction' ||
        asset.category === 'Crypto'
      );
    }
    return true;
  }
  if (symUpper === 'GOLD' && (obsSym === 'XAU/USD' || obsSym === 'GOLD-XAU')) return true;
  if (symUpper === 'BTC/USD' && obsSym === 'BTC-USD') return true;
  if (symUpper === 'ETH/USD' && obsSym === 'ETH-USD') return true;
  if (symUpper === 'EUR/USD' && obsSym === 'EUR-USD') return true;
  if (symUpper === 'USD/JPY' && obsSym === 'USD-JPY') return true;
  return false;
}

export function analyzeAssetFundamentals(params: {
  asset: MarketAsset;
  observations: readonly StoredFundamentalObservation[];
  regime: MarketRegime;
  eventWindows?: readonly FundamentalEventRiskWindowV1[];
  configuredMacroEvents?: readonly ConfiguredMacroEvent[];
  snapshotRef: MarketSnapshotRef;
  nowIso: string;
  registry?: readonly FundamentalSourceRecord[];
}): FundamentalAssemblyResult {
  const registry = params.registry ?? DEFAULT_FUNDAMENTAL_SOURCE_REGISTRY;
  const nowMs = Date.parse(params.nowIso);

  const relevantObs = params.observations.filter(
    (o) =>
      o.status === 'ACTIVE' &&
      !o.isSyntheticOrCurated &&
      isObservationRelevantToAsset(o, params.asset)
  );

  // Check SLA freshness per source
  const freshObs: StoredFundamentalObservation[] = [];
  const staleObs: StoredFundamentalObservation[] = [];
  for (const obs of relevantObs) {
    const regSrc = registry.find((r) => r.sourceId === obs.sourceId);
    const slaMs = (regSrc?.freshnessSlaSec ?? 86_400 * 7) * 1000;
    const pubMs = Date.parse(obs.publishedAtIso);
    const ageMs = Number.isFinite(nowMs) && Number.isFinite(pubMs) ? nowMs - pubMs : Number.POSITIVE_INFINITY;
    if (ageMs <= slaMs) {
      freshObs.push(obs);
    } else {
      staleObs.push(obs);
    }
  }

  const originSummary = countIndependentOrigins(freshObs, registry);

  // Event-Risk windows (combine explicit eventWindows + configuredMacroEvents)
  const combinedWindows: FundamentalEventRiskWindowV1[] = [
    ...(params.eventWindows ?? []),
    ...(params.configuredMacroEvents ?? []).map((ev) => buildEventRiskWindowFromMacroEvent(ev)),
  ];
  const eventEval = evaluateEventRiskWindows({
    windows: combinedWindows,
    symbol: params.asset.symbol,
    assetClass: params.asset.category,
    nowIso: params.nowIso,
  });

  const interpretations: FundamentalInterpretationV1[] = [];
  const liveDomainObservations: FundamentalAssemblyResult['liveDomainObservations'] = {};

  // Non-applicability guard: never allow corporate P/E or GAAP valuations on non-Equities
  const commonNotApplicable =
    params.asset.category === 'Crypto'
      ? ['GAAP Corporate P/E Ratio', 'Free Cash Flow Margin (Corporate Equity)']
      : params.asset.category === 'Forex'
      ? ['Corporate Earnings Multiple', 'Spot Crypto Circulating Supply']
      : params.asset.category === 'Prediction'
      ? ['Continuous Log-Normal Implied Volatility Surface', 'GAAP Equity Multiples']
      : params.asset.category === 'Commodities'
      ? ['Corporate EPS / P/E Multiple', 'Perpetual Crypto Funding']
      : ['CFTC Physical Commodity Inventory', 'Perpetual Crypto Funding'];

  // Macro / Rates analyzer (driven by US Treasury / FRED observations)
  const macroObs = freshObs.filter(
    (o) =>
      o.seriesId.includes('TREASURY') ||
      o.seriesId.includes('DFII') ||
      o.seriesId.includes('FEDFUNDS') ||
      o.seriesId.includes('CPI') ||
      o.seriesId.includes('SOFR') ||
      o.canonicalSymbol === 'MACRO-USD'
  );
  if (macroObs.length > 0) {
    const rateMetric = macroObs.find(
      (o) => typeof o.normalizedValue === 'number' && (o.normalizedUnit === 'PCT' || o.normalizedUnit === 'UNIT')
    );
    const valNum =
      rateMetric && typeof rateMetric.normalizedValue === 'number'
        ? rateMetric.normalizedValue
        : null;
    // Regime-conditioned interpretation (never static GOLD=+0.35!)
    let score = 0;
    let stance: FundamentalInterpretationV1['directionalStance'] = 'NEUTRAL';
    if (
      valNum !== null &&
      (params.regime === 'HIGH_VOL_CHOP' || params.regime === 'LIQUIDITY_VOID')
    ) {
      stance = valNum >= 4.25 ? 'HEADWIND' : 'NEUTRAL';
      score = valNum >= 4.25 ? -0.22 : 0;
    } else if (valNum !== null) {
      stance = valNum <= 3.75 ? 'TAILWIND' : valNum >= 5.0 ? 'HEADWIND' : 'NEUTRAL';
      score = valNum <= 3.75 ? 0.18 : valNum >= 5.0 ? -0.18 : 0;
    }
    const id = `FINT-${sha256Hex(`RATES|${params.asset.symbol}|${macroObs.map((o) => o.observationId).join(',')}`).slice(0, 8).toUpperCase()}`;
    interpretations.push({
      schemaVersion: '1.0',
      interpretationId: id,
      instrumentId: params.snapshotRef.instrumentId,
      canonicalSymbol: params.asset.symbol,
      analyzerFamily: 'RATES_MACRO_ANALYZER',
      directionalStance: stance,
      conditioningScore: score,
      regimeConditionedOn: params.regime,
      supportingObservationIds: macroObs.map((o) => o.observationId),
      contradictingObservationIds: [],
      independentOriginCount: countIndependentOrigins(macroObs, registry).independentOriginCount,
      assumptions: [
        'Sovereign discount-rate sensitivity is conditioned on current ARATE volatility regime.',
        'Macro series carry official release lags tracked via publishedAtIso.',
      ],
      confounders: ['Unscheduled Fed/ECB policy remarks or sudden liquidity flight to USD'],
      invalidationConditions: [
        'Yield shift >= 25 bps vs previous vintage or active RG-04 FOMC blackout window.',
      ],
      notApplicableMetrics: commonNotApplicable,
      summary: `${macroObs[0].provider}: ${macroObs[0].seriesId}=${String(macroObs[0].normalizedValue)} ${macroObs[0].normalizedUnit} (${params.regime} conditioned, stance=${stance})`,
      generatedAtIso: params.nowIso,
    });

    liveDomainObservations.MACROECONOMIC = {
      epistemicStatus: macroObs[0].epistemicStatus,
      summary: `${macroObs.length} live macro print(s) · Latest ${macroObs[0].seriesId}=${String(
        macroObs[0].normalizedValue
      )} ${macroObs[0].normalizedUnit}`,
      sourceIdentity: macroObs.map((m) => m.provider).slice(0, 2).join(' + '),
      publicationTimeIso: macroObs[0].publishedAtIso,
      isSyntheticOrCurated: false,
    };
  }

  // Asset-class analyzer
  const classObs = freshObs.filter((o) => o.canonicalSymbol !== 'MACRO-USD');
  if (classObs.length > 0) {
    const primary = classObs[0];
    const family: FundamentalInterpretationV1['analyzerFamily'] =
      params.asset.category === 'Equities'
        ? 'CORPORATE_XBRL_ANALYZER'
        : params.asset.category === 'Crypto'
        ? 'CRYPTO_ONCHAIN_LIQUIDITY_ANALYZER'
        : params.asset.category === 'Commodities'
        ? 'COMMODITY_COT_EIA_ANALYZER'
        : params.asset.category === 'Prediction'
        ? 'BINARY_EVENT_ANALYZER'
        : 'RATES_MACRO_ANALYZER';

    const classOrigins = countIndependentOrigins(classObs, registry);
    const id = `FINT-${sha256Hex(`${family}|${params.asset.symbol}|${classObs.map((o) => o.observationId).join(',')}`).slice(0, 8).toUpperCase()}`;
    interpretations.push({
      schemaVersion: '1.0',
      interpretationId: id,
      instrumentId: params.snapshotRef.instrumentId,
      canonicalSymbol: params.asset.symbol,
      analyzerFamily: family,
      directionalStance: 'NEUTRAL',
      conditioningScore: 0,
      regimeConditionedOn: params.regime,
      supportingObservationIds: classObs.map((o) => o.observationId),
      contradictingObservationIds: [],
      independentOriginCount: classOrigins.independentOriginCount,
      assumptions: [
        `Evaluated strictly with domain-applicable telemetry for ${params.asset.category}.`,
      ],
      confounders: ['Orderflow/microstructure dislocation overriding slower-moving fundamentals'],
      invalidationConditions: ['Observation superseded/revoked or SLA freshness expired'],
      notApplicableMetrics: commonNotApplicable,
      summary: `${primary.provider} (${primary.seriesId}): ${String(primary.normalizedValue)} ${primary.normalizedUnit} across ${classOrigins.independentOriginCount} origin(s)`,
      generatedAtIso: params.nowIso,
    });

    const targetDom =
      params.asset.category === 'Equities' ? 'FINANCIAL_VALUATION' : 'FUNDAMENTAL';
    liveDomainObservations[targetDom] = {
      epistemicStatus: primary.epistemicStatus,
      summary: `${primary.seriesId}: ${String(primary.normalizedValue)} ${primary.normalizedUnit} (${classOrigins.independentOriginCount} independent origin)`,
      sourceIdentity: primary.provider,
      publicationTimeIso: primary.publishedAtIso,
      isSyntheticOrCurated: false,
    };
  }

  // Contradiction check across interpretations (e.g., opposing signs in same symbol)
  const hasPos = interpretations.some((i) => i.conditioningScore > 0.1);
  const hasNeg = interpretations.some((i) => i.conditioningScore < -0.1);
  const contradictionDetected = hasPos && hasNeg;

  let completenessStatus: FundamentalDossierSectionV1['completenessStatus'] = 'UNAVAILABLE';
  if (contradictionDetected) {
    completenessStatus = 'CONFLICTING_EVIDENCE';
  } else if (freshObs.length === 0 && staleObs.length > 0) {
    completenessStatus = 'STALE_EVIDENCE';
  } else if (freshObs.length === 0) {
    completenessStatus = 'UNAVAILABLE';
  } else if (originSummary.independentOriginCount >= 2 && interpretations.length >= 2) {
    completenessStatus = 'COMPLETE';
  } else if (freshObs.length >= 1 && originSummary.independentOriginCount >= 1) {
    completenessStatus = 'PARTIALLY_COMPLETE';
  } else {
    completenessStatus = 'INSUFFICIENT_EVIDENCE';
  }

  const sectionId = `FSEC-${params.asset.symbol.replace(/[^A-Z0-9]/gi, '')}-${sha256Hex(
    `${params.snapshotRef.snapshotId}|${completenessStatus}|${freshObs.map((o) => o.observationId).join(',')}`
  )
    .slice(0, 8)
    .toUpperCase()}`;

  return {
    section: {
      schemaVersion: '1.0',
      sectionId,
      instrumentId: params.snapshotRef.instrumentId,
      completenessStatus,
      snapshotRef: params.snapshotRef,
      observationIds: freshObs.map((o) => o.observationId),
      activeEventRiskIds: eventEval.matchedWindows.map((m) => m.window.eventId),
      syntheticOrCuratedCount: params.observations.filter((o) => o.isSyntheticOrCurated).length,
      generatedAtIso: params.nowIso,
      independentOriginCount: originSummary.independentOriginCount,
      originIds: originSummary.originIds,
      interpretations,
      contradictionDetected,
      staleCount: staleObs.length,
      activeEventRiskPhase: eventEval.phase,
    },
    liveDomainObservations,
    interpretations,
  };
}
