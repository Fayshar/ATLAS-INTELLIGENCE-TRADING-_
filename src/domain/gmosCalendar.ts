// Pure Domain Layer — Global Market Operating Schedule (GMOS) EAT (UTC+3) Protocol
// Zero I/O, zero DST drift (Kampala / East Africa Time is fixed UTC+3 year-round).

import type { TradingAssetClass } from './tradingIntelligence.ts';

export type GmosSessionName =
  | 'TOKYO_ASIAN'
  | 'LONDON_MORNING'
  | 'LONDON_NY_OVERLAP'
  | 'NY_CME_RTH'
  | 'POST_CLOSE_OVERNIGHT'
  | 'WEEKEND_THIN';

export interface EatTimeParts {
  utcMs: number;
  eatTimestampIso: string;
  eatDateStr: string;
  eatTimeStr: string;
  eatHour: number;
  eatMinute: number;
  eatHourDecimal: number;
  /** 0 = Sunday .. 6 = Saturday in EAT */
  dayOfWeekEat: number;
  dayNameEat: 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';
  taxYearEat: number;
}

export interface GmosSessionWindowResult {
  eat: EatTimeParts;
  assetClass: TradingAssetClass | string;
  symbol: string;
  activeSessions: GmosSessionName[];
  overlapPrimeWindow: boolean;
  londonSessionActive: boolean;
  nyCmeRthActive: boolean;
  weekendEat: boolean;
  cryptoThinLiquidityBlocked: boolean;
  fxWednesdayTripleSwapCaution: boolean;
  equityOrCmeMarketClosed: boolean;
  tradeableNow: boolean;
  sizingMultiplier: number;
  statusLabel: 'PRIME_OVERLAP' | 'STANDARD_SESSION' | 'CAUTION_THIN' | 'BLOCKED_WINDOW';
  reasons: string[];
}

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_NAMES: EatTimeParts['dayNameEat'][] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

/**
 * §11.1 DST-Aware IANA Timezone Offset & Local Time Conversion (pure Intl.DateTimeFormat).
 */
export function getIanaTimezoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const safeUtc = Number.isFinite(utcMs) ? utcMs : Date.now();
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(safeUtc)).map((p) => [p.type, p.value]));
  const hourNum = Number(parts.hour) % 24;
  const localAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hourNum,
    Number(parts.minute),
    Number(parts.second)
  );
  return Math.round((localAsUtc - Math.floor(safeUtc / 1000) * 1000) / 60_000);
}

export function toIanaLocalTimeParts(utcMs: number, timeZone: string): {
  offsetMinutesFromUtc: number;
  offsetHoursFromUtc: number;
  localHourDecimal: number;
  dayOfWeek: number;
  dateStr: string;
} {
  const safeUtc = Number.isFinite(utcMs) ? utcMs : Date.now();
  const offsetMin = getIanaTimezoneOffsetMinutes(safeUtc, timeZone);
  const shifted = new Date(safeUtc + offsetMin * 60_000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    offsetMinutesFromUtc: offsetMin,
    offsetHoursFromUtc: Number((offsetMin / 60).toFixed(2)),
    localHourDecimal: Number((hour + minute / 60).toFixed(4)),
    dayOfWeek: shifted.getUTCDay(),
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

export function toEatTimeParts(utcMs: number = Date.now()): EatTimeParts {
  const safeUtc = Number.isFinite(utcMs) ? utcMs : Date.now();
  const shifted = new Date(safeUtc + EAT_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const dow = shifted.getUTCDay();

  const eatDateStr = `${year}-${pad2(month)}-${pad2(day)}`;
  const eatTimeStr = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  return {
    utcMs: safeUtc,
    eatTimestampIso: `${eatDateStr}T${eatTimeStr}+03:00`,
    eatDateStr,
    eatTimeStr,
    eatHour: hour,
    eatMinute: minute,
    eatHourDecimal: Number((hour + minute / 60).toFixed(4)),
    dayOfWeekEat: dow,
    dayNameEat: DAY_NAMES[dow] ?? 'MON',
    taxYearEat: year,
  };
}

function normalizeAssetCategory(raw?: string): string {
  const u = (raw ?? 'FOREX').trim().toUpperCase();
  if (u.includes('CRYPTO')) return 'CRYPTOCURRENCY';
  if (u.includes('FX') || u.includes('FOREX')) return 'FOREX';
  if (u.includes('METAL') || u.includes('GOLD')) return 'PRECIOUS_METALS';
  if (u.includes('FUT') || u.includes('CME') || u.includes('INDEX') || u.includes('INDICES')) return 'INDICES';
  if (u.includes('EQUIT') || u.includes('STOCK')) return 'EQUITIES';
  if (u.includes('ENERGY') || u.includes('OIL') || u.includes('COMMOD')) return 'ENERGY';
  return u;
}

/**
 * §11.1–11.2 DST-aware Uganda EAT (UTC+3) operating schedule:
 * - Tokyo Local 09:00–15:00 Asia/Tokyo converted dynamically to EAT
 * - London Local 08:00–16:30 Europe/London converted dynamically to EAT
 * - NY RTH Local 09:30–16:00 America/New_York converted dynamically to EAT
 * - NY Institutional Forex/Futures Overlap: 08:00–13:00 America/New_York
 * - Crypto thin-liquidity window: 12:00–15:00 EAT & weekend thinning
 * - FX Wednesday triple-swap avoidance: Wed >= 21:00 EAT
 */
export function evaluateGmosSessionWindow(params: {
  utcMs?: number;
  assetClass?: string;
  symbol?: string;
}): GmosSessionWindowResult {
  const utcMs = params.utcMs ?? Date.now();
  const eat = toEatTimeParts(utcMs);
  const cat = normalizeAssetCategory(params.assetClass);
  const symbol = (params.symbol ?? 'EURUSD').trim().toUpperCase();
  const h = eat.eatHourDecimal;
  const dow = eat.dayOfWeekEat;
  const weekendEat = dow === 0 || dow === 6;

  const tokyoLocal = toIanaLocalTimeParts(utcMs, 'Asia/Tokyo');
  const londonLocal = toIanaLocalTimeParts(utcMs, 'Europe/London');
  const nyLocal = toIanaLocalTimeParts(utcMs, 'America/New_York');

  const tokyoOpen = !weekendEat && tokyoLocal.localHourDecimal >= 9.0 && tokyoLocal.localHourDecimal < 15.0;
  const londonSessionActive =
    !weekendEat && londonLocal.localHourDecimal >= 8.0 && londonLocal.localHourDecimal < 16.5;
  const nyCmeRthActive =
    !weekendEat && nyLocal.localHourDecimal >= 9.5 && nyLocal.localHourDecimal < 16.0;
  const nyInstitutionalActive =
    !weekendEat && nyLocal.localHourDecimal >= 8.0 && nyLocal.localHourDecimal < 17.0;
  const overlapPrimeWindow =
    !weekendEat && londonSessionActive && nyInstitutionalActive;

  const activeSessions: GmosSessionName[] = [];
  if (weekendEat) {
    activeSessions.push('WEEKEND_THIN');
  } else {
    if (tokyoOpen) activeSessions.push('TOKYO_ASIAN');
    if (londonSessionActive) activeSessions.push('LONDON_MORNING');
    if (overlapPrimeWindow) activeSessions.push('LONDON_NY_OVERLAP');
    if (nyCmeRthActive) activeSessions.push('NY_CME_RTH');
    if (activeSessions.length === 0) activeSessions.push('POST_CLOSE_OVERNIGHT');
  }

  const cryptoThinLiquidityBlocked =
    cat === 'CRYPTOCURRENCY' && ((h >= 12 && h < 15) || weekendEat);

  // FX triple rollover hits positions held across Wednesday NY 17:00
  const fxWednesdayTripleSwapCaution =
    (cat === 'FOREX' || cat === 'PRECIOUS_METALS') && dow === 3 && h >= 21;

  const equityOrCmeMarketClosed =
    (cat === 'EQUITIES' && !nyCmeRthActive) ||
    ((cat === 'INDICES' || cat === 'FOREX' || cat === 'PRECIOUS_METALS') && weekendEat);

  const reasons: string[] = [];
  let tradeableNow = true;
  let sizingMultiplier = 1.0;

  if (cryptoThinLiquidityBlocked) {
    tradeableNow = false;
    sizingMultiplier = 0;
    reasons.push(
      weekendEat
        ? 'Crypto weekend thin-liquidity window in EAT (UTC+3): new entries blocked.'
        : 'Crypto intraday thin-liquidity trough (12:00–15:00 EAT): new entries suppressed.'
    );
  } else if (equityOrCmeMarketClosed) {
    tradeableNow = false;
    sizingMultiplier = 0;
    reasons.push(
      weekendEat
        ? 'Weekend market closure in EAT (UTC+3) for spot FX/Metals/Equities.'
        : `US Equities outside NY RTH window (9:30–16:00 EDT/EST; UTC${nyLocal.offsetHoursFromUtc}).`
    );
  } else if (fxWednesdayTripleSwapCaution) {
    sizingMultiplier = 0.5;
    reasons.push('FX Wednesday >= 21:00 EAT triple-swap rollover guard active (0.50x size cap).');
  } else if (overlapPrimeWindow) {
    sizingMultiplier = 1.0;
    reasons.push(
      `Prime London–NY institutional overlap active (LDN UTC+${londonLocal.offsetHoursFromUtc} / NY UTC${nyLocal.offsetHoursFromUtc}).`
    );
  } else if (londonSessionActive || nyCmeRthActive) {
    sizingMultiplier = 0.85;
    reasons.push('Active Tier-1 session window in EAT (0.85x outside overlap).');
  } else {
    sizingMultiplier = cat === 'CRYPTOCURRENCY' ? 0.75 : 0.65;
    reasons.push('Off-peak Asian/overnight session in EAT (reduced size multiplier).');
  }

  const statusLabel: GmosSessionWindowResult['statusLabel'] = !tradeableNow
    ? 'BLOCKED_WINDOW'
    : fxWednesdayTripleSwapCaution
    ? 'CAUTION_THIN'
    : overlapPrimeWindow
    ? 'PRIME_OVERLAP'
    : 'STANDARD_SESSION';

  return {
    eat,
    assetClass: params.assetClass ?? 'FOREX',
    symbol,
    activeSessions,
    overlapPrimeWindow,
    londonSessionActive,
    nyCmeRthActive,
    weekendEat,
    cryptoThinLiquidityBlocked,
    fxWednesdayTripleSwapCaution,
    equityOrCmeMarketClosed,
    tradeableNow,
    sizingMultiplier,
    statusLabel,
    reasons,
  };
}

/**
 * §11.2 Session Completion Fraction & Open-to-Now Return:
 * progress_t = clip((t - t_open) / (t_close - t_open), 0, 1)
 * r_session = (P_t / P_open) - 1
 */
export function computeSessionProgressAndReturn(params: {
  nowUtcMs: number;
  sessionOpenUtcMs: number;
  sessionCloseUtcMs: number;
  currentPrice: number;
  sessionOpenPrice: number;
}): {
  progressFraction: number | null;
  sessionReturn: number | null;
} {
  const duration = params.sessionCloseUtcMs - params.sessionOpenUtcMs;
  const progressFraction =
    Number.isFinite(duration) && duration > 0
      ? Number(
          Math.max(0, Math.min(1, (params.nowUtcMs - params.sessionOpenUtcMs) / duration)).toFixed(6)
        )
      : null;
  const sessionReturn =
    Number.isFinite(params.currentPrice) &&
    Number.isFinite(params.sessionOpenPrice) &&
    params.sessionOpenPrice > 0
      ? params.currentPrice / params.sessionOpenPrice - 1
      : null;
  return { progressFraction, sessionReturn };
}

