// Pure Domain Layer — RG-04 Global Economic Event Calendar (11 Categories, UTC Canonical -> EAT UTC+3 Render)
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { formatDualTimestamps, type ConfiguredMacroEvent } from './mccTelemetry.ts';

export type EconomicEventCategory11 =
  | 'CENTRAL_BANK'
  | 'INFLATION'
  | 'EMPLOYMENT'
  | 'GROWTH_GDP'
  | 'TREASURY_BOND_AUCTION'
  | 'ENERGY_INVENTORY'
  | 'GEOPOLITICAL'
  | 'SYSTEMIC_BANKING'
  | 'EXCHANGE_OUTAGE'
  | 'CORP_MACRO_EARNINGS'
  | 'UGANDA_REGIONAL_BOU';

export type EconomicCalendarHorizon = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'HORIZON_7_90D';

export interface EconomicCategoryMeta {
  id: EconomicEventCategory11;
  label: string;
  defaultBlackoutBeforeMin: number;
  defaultBlackoutAfterMin: number;
  defaultImpact: 'HIGH' | 'MEDIUM' | 'LOW';
  affectedAssetClasses: readonly string[];
}

export const RG04_ECONOMIC_EVENT_CATEGORIES: readonly EconomicCategoryMeta[] = [
  {
    id: 'CENTRAL_BANK',
    label: 'Central Bank Policy (FOMC / ECB / BoE / BoJ)',
    defaultBlackoutBeforeMin: 30,
    defaultBlackoutAfterMin: 45,
    defaultImpact: 'HIGH',
    affectedAssetClasses: ['Forex', 'Commodities', 'Equities', 'Crypto'],
  },
  {
    id: 'INFLATION',
    label: 'Inflation & Price Indices (CPI / PCE / PPI)',
    defaultBlackoutBeforeMin: 20,
    defaultBlackoutAfterMin: 30,
    defaultImpact: 'HIGH',
    affectedAssetClasses: ['Forex', 'Commodities', 'Equities'],
  },
  {
    id: 'EMPLOYMENT',
    label: 'Labor & Payrolls (US NFP / Unemployment / JOLTS)',
    defaultBlackoutBeforeMin: 25,
    defaultBlackoutAfterMin: 35,
    defaultImpact: 'HIGH',
    affectedAssetClasses: ['Forex', 'Commodities', 'Equities'],
  },
  {
    id: 'GROWTH_GDP',
    label: 'Growth, PMI & Retail Activity (GDP / ISM)',
    defaultBlackoutBeforeMin: 15,
    defaultBlackoutAfterMin: 20,
    defaultImpact: 'MEDIUM',
    affectedAssetClasses: ['Forex', 'Equities'],
  },
  {
    id: 'TREASURY_BOND_AUCTION',
    label: 'Sovereign Auctions & Liquidity (10Y/30Y Auction / RRP)',
    defaultBlackoutBeforeMin: 10,
    defaultBlackoutAfterMin: 15,
    defaultImpact: 'MEDIUM',
    affectedAssetClasses: ['Forex', 'Commodities', 'Equities'],
  },
  {
    id: 'ENERGY_INVENTORY',
    label: 'Energy & Commodity Supply (EIA Crude / OPEC+)',
    defaultBlackoutBeforeMin: 15,
    defaultBlackoutAfterMin: 20,
    defaultImpact: 'MEDIUM',
    affectedAssetClasses: ['Commodities', 'Forex'],
  },
  {
    id: 'GEOPOLITICAL',
    label: 'Geopolitical / Sanctions / Tariff Flashpoint',
    defaultBlackoutBeforeMin: 45,
    defaultBlackoutAfterMin: 60,
    defaultImpact: 'HIGH',
    affectedAssetClasses: ['Forex', 'Commodities', 'Crypto', 'Equities'],
  },
  {
    id: 'SYSTEMIC_BANKING',
    label: 'Systemic Banking / Sovereign Credit Stress',
    defaultBlackoutBeforeMin: 60,
    defaultBlackoutAfterMin: 90,
    defaultImpact: 'HIGH',
    affectedAssetClasses: ['Forex', 'Equities', 'Crypto'],
  },
  {
    id: 'EXCHANGE_OUTAGE',
    label: 'Exchange / Settlement Maintenance & Holidays',
    defaultBlackoutBeforeMin: 15,
    defaultBlackoutAfterMin: 30,
    defaultImpact: 'MEDIUM',
    affectedAssetClasses: ['Equities', 'Forex', 'Crypto'],
  },
  {
    id: 'CORP_MACRO_EARNINGS',
    label: 'Mega-Cap Index & Macro Bellwether Releases',
    defaultBlackoutBeforeMin: 15,
    defaultBlackoutAfterMin: 20,
    defaultImpact: 'LOW',
    affectedAssetClasses: ['Equities', 'Crypto'],
  },
  {
    id: 'UGANDA_REGIONAL_BOU',
    label: 'Bank of Uganda CBR & EAC FX Treasury Calendar',
    defaultBlackoutBeforeMin: 20,
    defaultBlackoutAfterMin: 30,
    defaultImpact: 'MEDIUM',
    affectedAssetClasses: ['Forex'],
  },
];

export interface MacroSurpriseAssessment {
  hasRelease: boolean;
  surpriseDelta: number | null;
  surpriseZScore: number | null;
  severity: 'NONE' | 'INLINE' | 'MODERATE' | 'SHOCK';
  extraBlackoutAfterMin: number;
}

export function evaluateMacroSurprise(ev: ConfiguredMacroEvent): MacroSurpriseAssessment {
  const hasActual = typeof ev.actualValue === 'number' && Number.isFinite(ev.actualValue);
  const hasConsensus = typeof ev.consensusValue === 'number' && Number.isFinite(ev.consensusValue);
  if (!hasActual || !hasConsensus) {
    return {
      hasRelease: false,
      surpriseDelta: null,
      surpriseZScore: null,
      severity: 'NONE',
      extraBlackoutAfterMin: 0,
    };
  }
  const delta = ev.actualValue! - ev.consensusValue!;
  const explicitStd =
    typeof ev.consensusStdDev === 'number' &&
    Number.isFinite(ev.consensusStdDev) &&
    ev.consensusStdDev > 1e-9
      ? ev.consensusStdDev
      : null;
  // Conservative fallback dispersion when no consensus standard deviation is published
  const priorRef =
    typeof ev.priorValue === 'number' && Number.isFinite(ev.priorValue)
      ? Math.abs(ev.priorValue - ev.consensusValue!)
      : 0;
  const scale = explicitStd ?? Math.max(Math.abs(ev.consensusValue!) * 0.05, priorRef, 0.1);
  const zScore = delta / scale;
  const absZ = Math.abs(zScore);
  let severity: MacroSurpriseAssessment['severity'] = 'INLINE';
  let extraBlackoutAfterMin = 0;
  if (absZ >= 2.0) {
    severity = 'SHOCK';
    extraBlackoutAfterMin = ev.impact === 'HIGH' ? 30 : 15;
  } else if (absZ >= 1.0) {
    severity = 'MODERATE';
    extraBlackoutAfterMin = ev.impact === 'HIGH' ? 15 : 5;
  }
  return {
    hasRelease: true,
    surpriseDelta: Number(delta.toFixed(4)),
    surpriseZScore: Number(zScore.toFixed(2)),
    severity,
    extraBlackoutAfterMin,
  };
}

export interface CategorizedEconomicEvent extends ConfiguredMacroEvent {
  category: EconomicEventCategory11;
  categoryLabel: string;
  utcDisplay: string;
  eatIso: string;
  eatDateKey: string;
  eatTimeDisplay: string;
  daysUntil: number;
  minutesUntil: number;
  effectiveBlackoutAfterMin: number;
  surprise: MacroSurpriseAssessment;
  inBlackoutWindow: boolean;
  sourceProvenance: 'OPERATOR_CONFIGURED' | 'STANDARD_SCHEDULE_REFERENCE';
}

export interface EconomicCalendarViewProjection {
  horizon: EconomicCalendarHorizon;
  timezoneLabel: 'Africa/Kampala (UTC+3)';
  canonicalStorageTimezone: 'UTC';
  asOfUtc: string;
  asOfEat: string;
  categoriesCount: number;
  totalConfiguredCount: number;
  visibleEvents: CategorizedEconomicEvent[];
  activeBlackoutsCount: number;
  activeShockSurprisesCount: number;
  countsByCategory: Record<EconomicEventCategory11, number>;
}

export function inferEconomicCategory(title: string, currency: string): EconomicEventCategory11 {
  const t = title.toUpperCase();
  const c = currency.toUpperCase();
  if (c === 'UGX' || t.includes('BOU') || t.includes('KAMPALA') || t.includes('UGANDA')) {
    return 'UGANDA_REGIONAL_BOU';
  }
  if (t.includes('FOMC') || t.includes('ECB') || t.includes('BOE') || t.includes('BOJ') || t.includes('RATE')) {
    return 'CENTRAL_BANK';
  }
  if (t.includes('CPI') || t.includes('PCE') || t.includes('PPI') || t.includes('INFLATION')) {
    return 'INFLATION';
  }
  if (t.includes('NFP') || t.includes('PAYROLL') || t.includes('UNEMPLOYMENT') || t.includes('JOLTS')) {
    return 'EMPLOYMENT';
  }
  if (t.includes('GDP') || t.includes('PMI') || t.includes('ISM') || t.includes('RETAIL')) {
    return 'GROWTH_GDP';
  }
  if (t.includes('AUCTION') || t.includes('TREASURY') || t.includes('BOND')) {
    return 'TREASURY_BOND_AUCTION';
  }
  if (t.includes('EIA') || t.includes('OPEC') || t.includes('CRUDE') || t.includes('OIL')) {
    return 'ENERGY_INVENTORY';
  }
  if (t.includes('WAR') || t.includes('SANCTION') || t.includes('TARIFF') || t.includes('GEOPOLITIC')) {
    return 'GEOPOLITICAL';
  }
  if (t.includes('BANK') || t.includes('SYSTEMIC') || t.includes('CREDIT')) {
    return 'SYSTEMIC_BANKING';
  }
  if (t.includes('HOLIDAY') || t.includes('OUTAGE') || t.includes('MAINTENANCE')) {
    return 'EXCHANGE_OUTAGE';
  }
  return 'CORP_MACRO_EARNINGS';
}

export function buildEconomicCalendarProjection(params: {
  configuredEvents: ConfiguredMacroEvent[];
  horizon?: EconomicCalendarHorizon;
  nowMs?: number;
  categoryFilter?: EconomicEventCategory11 | 'ALL';
}): EconomicCalendarViewProjection {
  const nowMs = params.nowMs ?? Date.now();
  const horizon = params.horizon ?? 'MONTHLY';
  const nowDual = formatDualTimestamps(nowMs);

  const horizonMaxDays =
    horizon === 'DAILY'
      ? 1
      : horizon === 'WEEKLY'
      ? 7
      : horizon === 'MONTHLY'
      ? 31
      : 90;
  const horizonMinDays = horizon === 'HORIZON_7_90D' ? 7 : -1;

  const countsByCategory = Object.fromEntries(
    RG04_ECONOMIC_EVENT_CATEGORIES.map((c) => [c.id, 0])
  ) as Record<EconomicEventCategory11, number>;

  const categorized: CategorizedEconomicEvent[] = [];

  for (const ev of params.configuredEvents) {
    const evMs = Date.parse(ev.scheduledAtUtc);
    if (!Number.isFinite(evMs)) continue;
    const diffMs = evMs - nowMs;
    const minutesUntil = Math.round(diffMs / 60_000);
    const daysUntil = Number((diffMs / 86_400_000).toFixed(2));
    const surprise = evaluateMacroSurprise(ev);
    const effectiveBlackoutAfterMin = ev.blackoutMinutesAfter + surprise.extraBlackoutAfterMin;
    const inBlackoutWindow =
      minutesUntil <= ev.blackoutMinutesBefore && minutesUntil >= -effectiveBlackoutAfterMin;

    const category = inferEconomicCategory(ev.title, ev.currency);
    const meta = RG04_ECONOMIC_EVENT_CATEGORIES.find((m) => m.id === category)!;
    countsByCategory[category] += 1;

    if (daysUntil > horizonMaxDays) continue;
    if (horizon === 'HORIZON_7_90D' ? daysUntil < horizonMinDays : minutesUntil < -effectiveBlackoutAfterMin) {
      continue;
    }
    if (params.categoryFilter && params.categoryFilter !== 'ALL' && category !== params.categoryFilter) {
      continue;
    }

    const dual = formatDualTimestamps(evMs);
    categorized.push({
      ...ev,
      category,
      categoryLabel: meta.label,
      utcDisplay: `${dual.utcIso.slice(0, 16).replace('T', ' ')} UTC`,
      eatIso: dual.eatIso,
      eatDateKey: dual.eatIso.slice(0, 10),
      eatTimeDisplay: `${dual.eatIso.slice(0, 16).replace('T', ' ')} EAT`,
      daysUntil,
      minutesUntil,
      effectiveBlackoutAfterMin,
      surprise,
      inBlackoutWindow,
      sourceProvenance: 'OPERATOR_CONFIGURED',
    });
  }

  categorized.sort((a, b) => a.minutesUntil - b.minutesUntil);

  return {
    horizon,
    timezoneLabel: 'Africa/Kampala (UTC+3)',
    canonicalStorageTimezone: 'UTC',
    asOfUtc: nowDual.utcIso,
    asOfEat: nowDual.eatIso,
    categoriesCount: RG04_ECONOMIC_EVENT_CATEGORIES.length,
    totalConfiguredCount: params.configuredEvents.length,
    visibleEvents: categorized,
    activeBlackoutsCount: categorized.filter((e) => e.inBlackoutWindow).length,
    activeShockSurprisesCount: categorized.filter((e) => e.surprise.severity === 'SHOCK').length,
    countsByCategory,
  };
}
