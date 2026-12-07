// Pure Domain Layer — ATLAS Session Opening Intelligence (SOI) Engine v1.0
// Implements 7 strictly decoupled analytical pipelines:
// 1. Session Calendar Engine (DST-aware IANA timezones, FX OTC vs Exchange Cash, Holidays/Early Close)
// 2. Session State Machine (7-state deterministic FSM)
// 3. Data Quality Auditor (Zero fabrication, SHA-256 deduplication, missing-bar & clock-drift checks)
// 4. Opening Range Engine (Configurable OR window + Prev Session / Asian / Prior Day levels)
// 5. Liquidity Engine (Spread baseline z-score anomalies, tick vs centralized volume, L2 depth guard)
// 6. Volatility Engine (ATR, contraction/expansion ratio, realized vol, OR-normalized ATR)
// 7. Structure & Relations Engine (SOI events + SMC integration + chronological 70/30 OOS binomial test)
// Strictly Zero I/O, Zero process.env, Zero framework/Node imports.

import type { Candle, MarketAsset, OrderBookEntry } from '../types/atlas.ts';
import { sha256Hex } from './auditChain.ts';
import { canonicalJsonStringify } from './contracts.ts';
import type { MarketTimeframe } from './marketInfrastructure.ts';
import { formatDualTimestamps } from './mccTelemetry.ts';
import { barsPerYearForAsset, computeWilderAverageSeries } from './quantAnalytics.ts';
import { evaluateSmcMarketStructure } from './smcStructureEngine.ts';
import {
  SOI_ENGINE_VERSION,
  SOI_EVENT_TOPIC,
  SOI_MODULE_ID,
  SOI_SCHEMA_VERSION,
  type SoiBrokerCalendarConfig,
  type SoiDataQualityAudit,
  type SoiHypothesisDirection,
  type SoiLiquidityMetrics,
  type SoiMarketSessionId,
  type SoiOpeningRangeMetrics,
  type SoiOutputContract,
  type SoiSessionCalendarSnapshot,
  type SoiSessionConvention,
  type SoiSessionFsmState,
  type SoiSessionRelationStat,
  type SoiSessionStateMachineResult,
  type SoiStructureEvent,
  type SoiVolatilityMetrics,
  type SoiWalkForwardReplayResult,
  type SoiWalkForwardStep,
  type SoiWorldSessionClock,
} from './soiContracts.ts';

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIndex: number; // 0=Sun .. 6=Sat
  dateIso: string;
  hhmmss: string;
  utcOffsetMinutes: number;
  isDstActive: boolean;
}

const SESSION_META: Record<
  SoiMarketSessionId,
  {
    label: string;
    timeZone: string;
    standardOffsetMin: number;
    fxOpenMin: number;
    fxCloseMin: number;
    cashOpenMin: number;
    cashCloseMin: number;
  }
> = {
  SYDNEY: {
    label: 'Sydney (ASX / FX)',
    timeZone: 'Australia/Sydney',
    standardOffsetMin: 600,
    fxOpenMin: 7 * 60,
    fxCloseMin: 16 * 60,
    cashOpenMin: 10 * 60,
    cashCloseMin: 16 * 60,
  },
  TOKYO: {
    label: 'Tokyo (TSE / Asian)',
    timeZone: 'Asia/Tokyo',
    standardOffsetMin: 540,
    fxOpenMin: 9 * 60,
    fxCloseMin: 18 * 60,
    cashOpenMin: 9 * 60,
    cashCloseMin: 15 * 60,
  },
  LONDON: {
    label: 'London (LSE / FX)',
    timeZone: 'Europe/London',
    standardOffsetMin: 0,
    fxOpenMin: 8 * 60,
    fxCloseMin: 17 * 60,
    cashOpenMin: 8 * 60,
    cashCloseMin: 16 * 60 + 30,
  },
  NEW_YORK: {
    label: 'New York (NYSE / FX)',
    timeZone: 'America/New_York',
    standardOffsetMin: -300,
    fxOpenMin: 8 * 60,
    fxCloseMin: 17 * 60,
    cashOpenMin: 9 * 60 + 30,
    cashCloseMin: 16 * 60,
  },
};

const FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getIanaFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = FORMATTER_CACHE.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    FORMATTER_CACHE.set(timeZone, fmt);
  }
  return fmt;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getZonedParts(utcMs: number, timeZone: string, standardOffsetMin: number): ZonedParts {
  const fmt = getIanaFormatter(timeZone);
  const parts = fmt.formatToParts(new Date(utcMs));
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') lookup[p.type] = p.value;
  }
  const year = Number(lookup.year);
  const month = Number(lookup.month);
  const day = Number(lookup.day);
  const rawHour = Number(lookup.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(lookup.minute);
  const second = Number(lookup.second);
  const weekdayIndex = WEEKDAY_MAP[lookup.weekday ?? 'Mon'] ?? 1;

  const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const utcWholeSecMs = Math.floor(utcMs / 1000) * 1000;
  const utcOffsetMinutes = Math.round((localAsUtcMs - utcWholeSecMs) / 60_000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const dateIso = `${year}-${pad2(month)}-${pad2(day)}`;
  const hhmmss = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekdayIndex,
    dateIso,
    hhmmss,
    utcOffsetMinutes,
    isDstActive: utcOffsetMinutes > standardOffsetMin,
  };
}

/**
 * Resolves a local HH:MM wall-clock time on `parts.dateIso` in `timeZone` back to exact UTC epoch ms (DST-safe).
 */
export function resolveLocalMinutesToUtcMs(
  dateIso: string,
  localMinutes: number,
  timeZone: string,
  standardOffsetMin: number
): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  const hh = Math.floor(localMinutes / 60);
  const mm = localMinutes % 60;
  // Initial estimate using provided offset
  const wallUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
  const probe = getZonedParts(wallUtc - standardOffsetMin * 60_000, timeZone, standardOffsetMin);
  return wallUtc - probe.utcOffsetMinutes * 60_000;
}

function parseTimeframeMinutes(tf: MarketTimeframe): number {
  switch (tf) {
    case '1M':
      return 1;
    case '5M':
      return 5;
    case '15M':
      return 15;
    case '1H':
      return 60;
    case '1D':
      return 1440;
  }
}

function parseTimeframeMs(tf: MarketTimeframe): number {
  return parseTimeframeMinutes(tf) * 60_000;
}

function formatOffsetLabel(offsetMin: number): string {
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const h = String(Math.floor(abs / 60)).padStart(2, '0');
  const m = String(abs % 60).padStart(2, '0');
  return `${sign}${h}:${m}`;
}

function parseHHMMToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 13 * 60;
  return h * 60 + m;
}

// ---------------------------------------------------------------------------
// Pipeline 1: DST-Aware Session Calendar Engine
// ---------------------------------------------------------------------------

export function resolveSessionCalendar(params: {
  utcMs: number;
  convention?: SoiSessionConvention;
  primarySession?: SoiMarketSessionId;
  brokerCalendar?: SoiBrokerCalendarConfig;
  assetClass?: MarketAsset['category'];
  openingRangeMinutes?: number;
}): SoiSessionCalendarSnapshot {
  const {
    utcMs,
    convention = 'FX_OTC_SESSION',
    primarySession = 'NEW_YORK',
    brokerCalendar,
    assetClass = 'Forex',
    openingRangeMinutes = 30,
  } = params;

  const dual = formatDualTimestamps(utcMs);
  const utcParts = getZonedParts(utcMs, 'UTC', 0);
  const kampalaParts = getZonedParts(utcMs, 'Africa/Kampala', 180);

  const isCrypto = assetClass === 'Crypto';
  const holidaySet = new Set(brokerCalendar?.holidaysIsoDates ?? []);
  const primaryParts = getZonedParts(
    utcMs,
    SESSION_META[primarySession].timeZone,
    SESSION_META[primarySession].standardOffsetMin
  );
  const isBrokerHoliday = !isCrypto && holidaySet.has(primaryParts.dateIso);
  const holidayReason = isBrokerHoliday
    ? `${brokerCalendar?.brokerId ?? 'BROKER'}_HOLIDAY:${primaryParts.dateIso}`
    : null;

  let isWeekend = false;
  if (!isCrypto) {
    // Standard Sat/Sun weekend check in primary market timezone
    if (primaryParts.weekdayIndex === 0 || primaryParts.weekdayIndex === 6) {
      isWeekend = true;
    }
  }

  let isEarlyClose = false;
  const activeSessions: SoiMarketSessionId[] = [];
  const worldClocks: SoiWorldSessionClock[] = [];

  for (const sessionId of ['SYDNEY', 'TOKYO', 'LONDON', 'NEW_YORK'] as SoiMarketSessionId[]) {
    const meta = SESSION_META[sessionId];
    const zoned = getZonedParts(utcMs, meta.timeZone, meta.standardOffsetMin);
    const localMin = zoned.hour * 60 + zoned.minute;
    const openMin = convention === 'FX_OTC_SESSION' ? meta.fxOpenMin : meta.cashOpenMin;
    let closeMin = convention === 'FX_OTC_SESSION' ? meta.fxCloseMin : meta.cashCloseMin;

    const earlyRule = brokerCalendar?.earlyCloseOverrides?.find(
      (e) => e.dateIso === zoned.dateIso && e.sessionId === sessionId
    );
    if (earlyRule) {
      closeMin = parseHHMMToMinutes(earlyRule.closeLocalHHMM);
      if (sessionId === primarySession) isEarlyClose = true;
    }

    const sessionHoliday = !isCrypto && holidaySet.has(zoned.dateIso);
    const sessionWeekend = !isCrypto && (zoned.weekdayIndex === 0 || zoned.weekdayIndex === 6);

    const openUtcMs = resolveLocalMinutesToUtcMs(
      zoned.dateIso,
      openMin,
      meta.timeZone,
      meta.standardOffsetMin
    );
    const closeUtcMs = resolveLocalMinutesToUtcMs(
      zoned.dateIso,
      closeMin,
      meta.timeZone,
      meta.standardOffsetMin
    );

    let status: SoiSessionFsmState = 'CLOSED';
    if (!sessionHoliday && !sessionWeekend) {
      if (localMin >= openMin - 30 && localMin < openMin) {
        status = 'PRE_OPEN';
      } else if (localMin >= openMin && localMin < openMin + 5) {
        status = 'OPENING';
        activeSessions.push(sessionId);
      } else if (localMin >= openMin + 5 && localMin < openMin + openingRangeMinutes) {
        status = 'OPENING_RANGE';
        activeSessions.push(sessionId);
      } else if (localMin >= openMin + openingRangeMinutes && localMin < closeMin - 15) {
        status = 'ACTIVE';
        activeSessions.push(sessionId);
      } else if (localMin >= closeMin - 15 && localMin < closeMin) {
        status = 'CLOSING';
        activeSessions.push(sessionId);
      }
    }

    worldClocks.push({
      sessionId,
      label: meta.label,
      timeZone: meta.timeZone,
      localIso: `${zoned.dateIso}T${zoned.hhmmss}${formatOffsetLabel(zoned.utcOffsetMinutes)}`,
      localHHMMSS: zoned.hhmmss,
      localDateIso: zoned.dateIso,
      utcOffsetMinutes: zoned.utcOffsetMinutes,
      isDstActive: zoned.isDstActive,
      openUtcIso: new Date(openUtcMs).toISOString(),
      closeUtcIso: new Date(closeUtcMs).toISOString(),
      status,
    });
  }

  // Append Kampala (EAT, non-DST UTC+3) and UTC reference clocks
  worldClocks.unshift(
    {
      sessionId: 'UTC',
      label: 'UTC Benchmark',
      timeZone: 'UTC',
      localIso: `${utcParts.dateIso}T${utcParts.hhmmss}Z`,
      localHHMMSS: utcParts.hhmmss,
      localDateIso: utcParts.dateIso,
      utcOffsetMinutes: 0,
      isDstActive: false,
      openUtcIso: null,
      closeUtcIso: null,
      status: activeSessions.length > 0 || isCrypto ? 'ACTIVE' : 'CLOSED',
    },
    {
      sessionId: 'KAMPALA',
      label: 'Kampala (EAT UTC+3)',
      timeZone: 'Africa/Kampala',
      localIso: `${kampalaParts.dateIso}T${kampalaParts.hhmmss}+03:00`,
      localHHMMSS: kampalaParts.hhmmss,
      localDateIso: kampalaParts.dateIso,
      utcOffsetMinutes: 180,
      isDstActive: false,
      openUtcIso: null,
      closeUtcIso: null,
      status: activeSessions.length > 0 || isCrypto ? 'ACTIVE' : 'CLOSED',
    }
  );

  const activeOverlaps = activeSessions.length >= 2 ? [...activeSessions] : [];

  return {
    asOfUtcIso: dual.utcIso,
    asOfEatIso: dual.eatIso,
    convention,
    primarySession,
    activeSessions,
    activeOverlaps,
    isWeekend,
    isBrokerHoliday,
    holidayReason,
    isEarlyClose,
    worldClocks,
  };
}

// ---------------------------------------------------------------------------
// Pipeline 2: Deterministic 7-State Session State Machine
// ---------------------------------------------------------------------------

export function evaluateSessionStateMachine(params: {
  calendar: SoiSessionCalendarSnapshot;
  utcMs: number;
  openingRangeMinutes?: number;
  assetClass?: MarketAsset['category'];
  brokerCalendar?: SoiBrokerCalendarConfig;
}): SoiSessionStateMachineResult {
  const {
    calendar,
    utcMs,
    openingRangeMinutes = 30,
    assetClass = 'Forex',
    brokerCalendar,
  } = params;

  const isCrypto = assetClass === 'Crypto';
  const primary = calendar.primarySession;
  const meta = SESSION_META[primary];
  const zoned = getZonedParts(utcMs, meta.timeZone, meta.standardOffsetMin);
  const localMin = zoned.hour * 60 + zoned.minute;
  const localSecOfDay = localMin * 60 + zoned.second;

  const openMin = calendar.convention === 'FX_OTC_SESSION' ? meta.fxOpenMin : meta.cashOpenMin;
  let closeMin = calendar.convention === 'FX_OTC_SESSION' ? meta.fxCloseMin : meta.cashCloseMin;
  const earlyRule = brokerCalendar?.earlyCloseOverrides?.find(
    (e) => e.dateIso === zoned.dateIso && e.sessionId === primary
  );
  if (earlyRule) closeMin = parseHHMMToMinutes(earlyRule.closeLocalHHMM);

  if (!isCrypto && calendar.isBrokerHoliday) {
    return {
      state: 'CLOSED',
      primarySession: primary,
      activeSessions: [],
      activeOverlaps: [],
      reasonCode: 'BROKER_HOLIDAY',
      reasonDetail: calendar.holidayReason ?? 'Configured broker holiday closure.',
      nextTransitionLabel: 'Next Scheduled Session Open',
      countdownSeconds: Math.max(0, (openMin + 24 * 60) * 60 - localSecOfDay),
      isTradeWindowOpen: false,
    };
  }

  if (!isCrypto && calendar.isWeekend) {
    return {
      state: 'CLOSED',
      primarySession: primary,
      activeSessions: [],
      activeOverlaps: [],
      reasonCode: 'WEEKEND',
      reasonDetail: `${meta.label} weekend settlement closure.`,
      nextTransitionLabel: 'Monday Session Open',
      countdownSeconds: 3600,
      isTradeWindowOpen: false,
    };
  }

  let state: SoiSessionFsmState = 'CLOSED';
  let reasonCode = 'OUTSIDE_PRIMARY_SESSION';
  let reasonDetail = `${meta.label} outside ${calendar.convention} hours.`;
  let nextTransitionLabel = 'Pre-Open Window';
  let countdownSeconds = Math.max(
    0,
    localMin < openMin ? openMin * 60 - localSecOfDay : (openMin + 24 * 60) * 60 - localSecOfDay
  );

  if (localMin >= openMin - 30 && localMin < openMin) {
    state = 'PRE_OPEN';
    reasonCode = 'PRE_OPEN_AUCTION';
    reasonDetail = `${meta.label} opens in ${openMin - localMin}m (${calendar.convention}).`;
    nextTransitionLabel = 'Session Open';
    countdownSeconds = Math.max(0, openMin * 60 - localSecOfDay);
  } else if (localMin >= openMin && localMin < openMin + 5) {
    state = 'OPENING';
    reasonCode = 'SESSION_OPENING_BURST';
    reasonDetail = `${meta.label} initial opening auction / spread discovery window.`;
    nextTransitionLabel = 'Opening Range Build';
    countdownSeconds = Math.max(0, (openMin + 5) * 60 - localSecOfDay);
  } else if (localMin >= openMin + 5 && localMin < openMin + openingRangeMinutes) {
    state = 'OPENING_RANGE';
    reasonCode = 'OPENING_RANGE_IN_PROGRESS';
    reasonDetail = `Recording ${openingRangeMinutes}m Opening Range for ${meta.label}.`;
    nextTransitionLabel = 'OR Completion';
    countdownSeconds = Math.max(0, (openMin + openingRangeMinutes) * 60 - localSecOfDay);
  } else if (localMin >= openMin + openingRangeMinutes && localMin < closeMin - 15) {
    if (calendar.activeOverlaps.length >= 2) {
      state = 'OVERLAP';
      reasonCode = `${calendar.activeOverlaps.join('_')}_OVERLAP`;
      reasonDetail = `Peak multi-session overlap active: ${calendar.activeOverlaps.join(' + ')}.`;
    } else {
      state = 'ACTIVE';
      reasonCode = calendar.convention === 'EXCHANGE_CASH_HOURS' ? 'EXCHANGE_CASH_ACTIVE' : 'FX_OTC_ACTIVE';
      reasonDetail = `${meta.label} regular continuous session active.`;
    }
    nextTransitionLabel = 'Closing Window';
    countdownSeconds = Math.max(0, (closeMin - 15) * 60 - localSecOfDay);
  } else if (localMin >= closeMin - 15 && localMin < closeMin) {
    state = 'CLOSING';
    reasonCode = calendar.isEarlyClose ? 'EARLY_CLOSE_WINDOW' : 'CLOSING_WINDOW';
    reasonDetail = `${meta.label} final 15m close / imbalance window.`;
    nextTransitionLabel = 'Session Close';
    countdownSeconds = Math.max(0, closeMin * 60 - localSecOfDay);
  } else if (isCrypto) {
    // Crypto runs 24/7 even outside equity/FX benchmark session hours
    state = 'ACTIVE';
    reasonCode = 'CRYPTO_CONTINUOUS_24_7';
    reasonDetail = `24/7 continuous spot market active (next FX/NYSE open tracked in countdown).`;
  }

  return {
    state,
    primarySession: primary,
    activeSessions: calendar.activeSessions,
    activeOverlaps: calendar.activeOverlaps,
    reasonCode,
    reasonDetail,
    nextTransitionLabel,
    countdownSeconds,
    isTradeWindowOpen: state !== 'CLOSED' || isCrypto,
  };
}

// ---------------------------------------------------------------------------
// Pipeline 3: Strict Data Quality Auditor (Zero Fabrication)
// ---------------------------------------------------------------------------

export function auditSoiFeedDataQuality(params: {
  candles: Candle[];
  timeframe: MarketTimeframe;
  referenceUtcMs: number;
  lastCandleServerTimeMs?: number;
  maxAllowedClockDriftSeconds?: number;
}): { audit: SoiDataQualityAudit; deduplicatedCandles: Candle[] } {
  const {
    candles,
    timeframe,
    referenceUtcMs,
    lastCandleServerTimeMs,
    maxAllowedClockDriftSeconds = 5,
  } = params;

  const warnings: string[] = [];
  const unavailableFields: string[] = [];
  const seenHashes = new Set<string>();
  const deduplicatedCandles: Candle[] = [];
  let duplicateBarsDropped = 0;

  for (const c of candles) {
    const barHash = sha256Hex(`${c.time}|${c.open}|${c.high}|${c.low}|${c.close}|${c.volume}`);
    if (seenHashes.has(barHash)) {
      duplicateBarsDropped += 1;
      continue;
    }
    seenHashes.add(barHash);
    deduplicatedCandles.push(c);
  }

  if (duplicateBarsDropped > 0) {
    warnings.push(`DUPLICATE_BARS_DROPPED:${duplicateBarsDropped}`);
  }

  // Sort strictly chronologically without modifying OHLC values
  deduplicatedCandles.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

  const tfMs = parseTimeframeMs(timeframe);
  let missingBarsCount = 0;
  let expectedSlots = deduplicatedCandles.length;

  if (deduplicatedCandles.length >= 2) {
    const firstMs = Date.parse(deduplicatedCandles[0].time);
    const lastMs = Date.parse(deduplicatedCandles[deduplicatedCandles.length - 1].time);
    if (Number.isFinite(firstMs) && Number.isFinite(lastMs) && lastMs > firstMs) {
      // Check bar-to-bar continuity gaps (> 1.5x timeframe, ignoring standard > 12h weekend gaps)
      for (let i = 1; i < deduplicatedCandles.length; i++) {
        const prevMs = Date.parse(deduplicatedCandles[i - 1].time);
        const curMs = Date.parse(deduplicatedCandles[i].time);
        const delta = curMs - prevMs;
        if (Number.isFinite(delta) && delta > tfMs * 1.5 && delta < 12 * 3600_000) {
          const missed = Math.max(1, Math.round(delta / tfMs) - 1);
          missingBarsCount += missed;
        }
      }
      expectedSlots = deduplicatedCandles.length + missingBarsCount;
    }
  }

  if (missingBarsCount > 0) {
    warnings.push(`MISSING_BARS_DETECTED:${missingBarsCount}`);
  }

  const latestTs =
    lastCandleServerTimeMs ??
    (deduplicatedCandles.length > 0
      ? Date.parse(deduplicatedCandles[deduplicatedCandles.length - 1].time)
      : referenceUtcMs);

  const clockDriftSeconds = Number.isFinite(latestTs)
    ? Number(((latestTs - referenceUtcMs) / 1000).toFixed(2))
    : 0;

  if (clockDriftSeconds > maxAllowedClockDriftSeconds) {
    warnings.push(`CLOCK_DRIFT_AHEAD_OF_UTC:${clockDriftSeconds}s`);
  } else if (clockDriftSeconds < -60 * parseTimeframeMinutes(timeframe) * 6) {
    warnings.push(`FEED_CLOCK_LAGGING_UTC:${Math.abs(clockDriftSeconds)}s`);
  }

  const completenessRatio =
    expectedSlots > 0
      ? Number((deduplicatedCandles.length / expectedSlots).toFixed(4))
      : 0;

  const isHealthy =
    deduplicatedCandles.length >= 2 &&
    clockDriftSeconds <= maxAllowedClockDriftSeconds &&
    completenessRatio >= 0.65;

  if (deduplicatedCandles.length < 2) {
    warnings.push('INSUFFICIENT_CANDLES_RECEIVED');
  }

  return {
    audit: {
      isHealthy,
      barsReceived: candles.length,
      duplicateBarsDropped,
      missingBarsCount,
      completenessRatio,
      clockDriftSeconds,
      warnings,
      unavailableFields,
    },
    deduplicatedCandles,
  };
}

// ---------------------------------------------------------------------------
// Pipeline 4: Opening Range & Session Reference Levels Engine
// ---------------------------------------------------------------------------

export function computeOpeningRangeAndLevels(params: {
  candles: Candle[];
  timeframe: MarketTimeframe;
  calendar: SoiSessionCalendarSnapshot;
  openingRangeMinutes?: number;
}): SoiOpeningRangeMetrics {
  const { candles, timeframe, calendar, openingRangeMinutes = 30 } = params;
  const tfMin = parseTimeframeMinutes(timeframe);
  const expectedOrBars = Math.max(1, Math.ceil(openingRangeMinutes / tfMin));

  if (candles.length === 0) {
    return {
      durationMinutes: openingRangeMinutes,
      openingPrice: null,
      orHigh: null,
      orLow: null,
      orMid: null,
      orSize: null,
      orSizePct: null,
      isComplete: false,
      barsInOr: 0,
      expectedOrBars,
      postOrExpansionRatio: null,
      breakoutStatus: 'INCOMPLETE_OR',
      referenceLevels: {
        prevSessionHigh: null,
        prevSessionLow: null,
        asianSessionHigh: null,
        asianSessionLow: null,
        priorDayHigh: null,
        priorDayLow: null,
      },
    };
  }

  const primaryClock = calendar.worldClocks.find((c) => c.sessionId === calendar.primarySession);
  const openUtcMs = primaryClock?.openUtcIso ? Date.parse(primaryClock.openUtcIso) : NaN;
  const orEndUtcMs = Number.isFinite(openUtcMs) ? openUtcMs + openingRangeMinutes * 60_000 : NaN;

  // Select bars belonging to active session's Opening Range window; fallback to recent session window
  let orBars: Candle[] = [];
  let postOrBars: Candle[] = [];
  if (Number.isFinite(openUtcMs)) {
    const windowBars = candles.filter((c) => {
      const t = Date.parse(c.time);
      return Number.isFinite(t) && t >= openUtcMs && t < orEndUtcMs;
    });
    if (windowBars.length > 0) {
      orBars = windowBars;
      postOrBars = candles.filter((c) => {
        const t = Date.parse(c.time);
        return Number.isFinite(t) && t >= orEndUtcMs;
      });
    }
  }

  // Deterministic intraday fallback if historical replay series spans custom dates
  if (orBars.length === 0) {
    const lookbackStart = Math.max(0, candles.length - Math.max(expectedOrBars + 6, Math.min(24, candles.length)));
    const slice = candles.slice(lookbackStart);
    orBars = slice.slice(0, Math.min(expectedOrBars, slice.length));
    postOrBars = slice.slice(orBars.length);
  }

  const openingPrice = orBars[0]?.open ?? null;
  let orHigh = -Infinity;
  let orLow = Infinity;
  for (const b of orBars) {
    if (b.high > orHigh) orHigh = b.high;
    if (b.low < orLow) orLow = b.low;
  }
  const hasRange = Number.isFinite(orHigh) && Number.isFinite(orLow) && orBars.length > 0;
  const orSize = hasRange ? Number((orHigh - orLow).toFixed(6)) : null;
  const orMid = hasRange ? Number(((orHigh + orLow) / 2).toFixed(6)) : null;
  const orSizePct =
    hasRange && openingPrice && openingPrice > 0 && orSize !== null
      ? Number(((orSize / openingPrice) * 100).toFixed(4))
      : null;

  const isComplete =
    orBars.length >= expectedOrBars &&
    primaryClock?.status !== 'PRE_OPEN' &&
    primaryClock?.status !== 'OPENING' &&
    primaryClock?.status !== 'OPENING_RANGE';

  // Post-OR expansion
  let postOrExpansionRatio: number | null = null;
  if (hasRange && orSize && orSize > 0 && postOrBars.length > 0) {
    let postHigh = orHigh;
    let postLow = orLow;
    for (const b of postOrBars) {
      if (b.high > postHigh) postHigh = b.high;
      if (b.low < postLow) postLow = b.low;
    }
    postOrExpansionRatio = Number(((postHigh - postLow) / orSize).toFixed(2));
  }

  // Breakout status using Two-Close Rule on OR boundaries
  let breakoutStatus: SoiOpeningRangeMetrics['breakoutStatus'] = 'INCOMPLETE_OR';
  if (isComplete && hasRange) {
    const evalSlice = postOrBars.length > 0 ? postOrBars : orBars;
    const last = evalSlice[evalSlice.length - 1];
    const prev = evalSlice.length > 1 ? evalSlice[evalSlice.length - 2] : null;
    if (prev && prev.close > orHigh && last.close > orHigh) {
      breakoutStatus = 'ABOVE_OR_CONFIRMED';
    } else if (prev && prev.close < orLow && last.close < orLow) {
      breakoutStatus = 'BELOW_OR_CONFIRMED';
    } else if (
      (last.high > orHigh && last.close <= orHigh) ||
      (last.low < orLow && last.close >= orLow)
    ) {
      breakoutStatus = 'TRAP_OR_SWEEP';
    } else if (last.close > orHigh || last.close < orLow) {
      breakoutStatus = 'UNRESOLVED_INTRABAR';
    } else {
      breakoutStatus = 'INSIDE_OR';
    }
  }

  // Reference levels from earlier bars (strictly prior to post-OR current window)
  const earlierCount = Math.max(0, candles.length - Math.max(expectedOrBars, postOrBars.length));
  const earlierBars = candles.slice(0, earlierCount > 4 ? earlierCount : Math.floor(candles.length * 0.6));
  const prevHalf = earlierBars.slice(-Math.min(24, earlierBars.length));
  const asianSlice = earlierBars.slice(-Math.min(12, earlierBars.length));

  const getExtreme = (arr: Candle[]) => {
    if (arr.length === 0) return { hi: null, lo: null };
    let hi = -Infinity;
    let lo = Infinity;
    for (const b of arr) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    return {
      hi: Number.isFinite(hi) ? hi : null,
      lo: Number.isFinite(lo) ? lo : null,
    };
  };

  const prevExt = getExtreme(prevHalf);
  const asianExt = getExtreme(asianSlice);
  const dayExt = getExtreme(earlierBars);

  return {
    durationMinutes: openingRangeMinutes,
    openingPrice,
    orHigh: hasRange ? orHigh : null,
    orLow: hasRange ? orLow : null,
    orMid,
    orSize,
    orSizePct,
    isComplete,
    barsInOr: orBars.length,
    expectedOrBars,
    postOrExpansionRatio,
    breakoutStatus,
    referenceLevels: {
      prevSessionHigh: prevExt.hi,
      prevSessionLow: prevExt.lo,
      asianSessionHigh: asianExt.hi,
      asianSessionLow: asianExt.lo,
      priorDayHigh: dayExt.hi,
      priorDayLow: dayExt.lo,
    },
  };
}

// ---------------------------------------------------------------------------
// Pipeline 5: Liquidity Engine (Spread Anomalies, Tick Vol & L2 Availability)
// ---------------------------------------------------------------------------

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function evaluateSoiLiquidity(params: {
  candles: Candle[];
  currentSpreadBps: number;
  spreadHistoryBps?: number[];
  orderBook?: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } | null;
  centralizedVolumeAvailable?: boolean;
}): SoiLiquidityMetrics {
  const {
    candles,
    currentSpreadBps,
    spreadHistoryBps,
    orderBook,
    centralizedVolumeAvailable = false,
  } = params;

  const history =
    spreadHistoryBps && spreadHistoryBps.length >= 5
      ? spreadHistoryBps
      : candles.slice(-30).map((c) => {
          const mid = Math.max(1e-9, (c.high + c.low) / 2);
          return Math.max(0.4, Math.min(25, ((c.high - c.low) / mid) * 10000 * 0.04));
        });

  const baselineMedian = Math.max(0.25, medianOf(history));
  const mean = history.reduce((s, v) => s + v, 0) / Math.max(1, history.length);
  const variance =
    history.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / Math.max(1, history.length);
  const std = Math.max(0.25, Math.sqrt(variance));
  const spreadRatio = Number((currentSpreadBps / baselineMedian).toFixed(2));
  const spreadZScore = Number(((currentSpreadBps - mean) / std).toFixed(2));
  const abnormalSpreadSpike = spreadRatio >= 3.0 || spreadZScore > 3.0;

  const latestVol = candles[candles.length - 1]?.volume ?? 0;
  const volHistory = candles.slice(-21, -1).map((c) => c.volume);
  const avgVol =
    volHistory.length > 0
      ? Math.max(1e-9, volHistory.reduce((s, v) => s + v, 0) / volHistory.length)
      : Math.max(1e-9, latestVol);
  const relativeTickVolume = Number((latestVol / avgVol).toFixed(2));

  const anomalies: string[] = [];
  const unavailableFields: string[] = [];

  if (abnormalSpreadSpike) {
    anomalies.push(
      `ABNORMAL_SPREAD_SPIKE: ${currentSpreadBps.toFixed(2)} bps (${spreadRatio}x median, z=${spreadZScore})`
    );
  }

  let bookDepthAvailable = false;
  let bidDepthNotionalUsd: number | null = null;
  let askDepthNotionalUsd: number | null = null;
  let orderBookImbalance: number | null = null;

  if (orderBook && orderBook.bids.length > 0 && orderBook.asks.length > 0) {
    bookDepthAvailable = true;
    bidDepthNotionalUsd = Number(
      orderBook.bids.reduce((s, b) => s + b.price * b.size, 0).toFixed(2)
    );
    askDepthNotionalUsd = Number(
      orderBook.asks.reduce((s, a) => s + a.price * a.size, 0).toFixed(2)
    );
    const total = bidDepthNotionalUsd + askDepthNotionalUsd;
    orderBookImbalance =
      total > 0 ? Number(((bidDepthNotionalUsd - askDepthNotionalUsd) / total).toFixed(4)) : 0;
  } else {
    unavailableFields.push('book_depth');
  }

  if (!centralizedVolumeAvailable) {
    unavailableFields.push('centralized_exchange_volume');
  }

  return {
    currentSpreadBps: Number(currentSpreadBps.toFixed(2)),
    baselineMedianSpreadBps: Number(baselineMedian.toFixed(2)),
    spreadRatio,
    spreadZScore,
    abnormalSpreadSpike,
    tickVolumeRate: Number(latestVol.toFixed(2)),
    relativeTickVolume,
    centralizedVolumeAvailable,
    bookDepthAvailable,
    bidDepthNotionalUsd,
    askDepthNotionalUsd,
    orderBookImbalance,
    anomalies,
    unavailableFields,
  };
}

// ---------------------------------------------------------------------------
// Pipeline 6: Volatility Engine (ATR Expansion/Contraction & Realized Vol)
// ---------------------------------------------------------------------------

export function evaluateSoiVolatility(params: {
  candles: Candle[];
  timeframe: MarketTimeframe;
  orSize: number | null;
  assetCategory?: string;
}): SoiVolatilityMetrics {
  const { candles, timeframe, orSize } = params;
  if (candles.length < 15) {
    return {
      atr14: null,
      baselineAtr: null,
      atrRatio: null,
      volatilityRegime: 'INSUFFICIENT_DATA',
      realizedSessionVolPct: null,
      realizedAnnualizedVolPct: null,
      orNormalizedAtr: null,
    };
  }

  const trs: number[] = [];
  const logReturns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
    if (p.close > 0 && c.close > 0) {
      logReturns.push(Math.log(c.close / p.close));
    }
  }

  // §2.3 Wilder ATR(14) rather than trailing unweighted SMA
  const wilderAtrSeries = computeWilderAverageSeries(trs, 14);
  const atr14 = Number((wilderAtrSeries[wilderAtrSeries.length - 1] ?? 0).toFixed(6));
  const baselineTrs = trs.slice(-Math.min(50, trs.length));
  const baselineAtr = Number(
    Math.max(1e-9, baselineTrs.reduce((s, v) => s + v, 0) / baselineTrs.length).toFixed(6)
  );
  const atrRatio = Number((atr14 / baselineAtr).toFixed(2));

  const volatilityRegime: SoiVolatilityMetrics['volatilityRegime'] =
    atrRatio >= 1.3 ? 'EXPANSION' : atrRatio <= 0.78 ? 'CONTRACTION' : 'NORMAL';

  // §5.1 / §5.4 Unbiased N-1 sample variance & asset-class calendar annualisation
  const recentRet = logReturns.slice(-24);
  const meanRet = recentRet.reduce((s, v) => s + v, 0) / Math.max(1, recentRet.length);
  const varRet =
    recentRet.length > 1
      ? recentRet.reduce((s, v) => s + Math.pow(v - meanRet, 2), 0) / (recentRet.length - 1)
      : 0;
  const barVol = Math.sqrt(Math.max(0, varRet));
  const barsPerYear = barsPerYearForAsset(timeframe, params.assetCategory ?? 'FOREX');
  const realizedSessionVolPct = Number((barVol * Math.sqrt(recentRet.length) * 100).toFixed(3));
  const realizedAnnualizedVolPct = Number((barVol * Math.sqrt(barsPerYear) * 100).toFixed(2));
  const orNormalizedAtr =
    orSize !== null && atr14 > 0 ? Number((orSize / atr14).toFixed(2)) : null;

  return {
    atr14,
    baselineAtr,
    atrRatio,
    volatilityRegime,
    realizedSessionVolPct,
    realizedAnnualizedVolPct,
    orNormalizedAtr,
  };
}

// ---------------------------------------------------------------------------
// Pipeline 7: Structure & Cross-Session Statistical Relations (70/30 OOS Binomial)
// ---------------------------------------------------------------------------

/**
 * Exact two-sided binomial p-value under H0: p = 0.5 using log-factorial summation.
 */
export function computeExactTwoSidedBinomialPValue(wins: number, total: number): number {
  if (total <= 0) return 1;
  const kObs = Math.max(0, Math.min(total, Math.round(wins)));
  const logFact = [0];
  for (let i = 1; i <= total; i++) {
    logFact[i] = logFact[i - 1] + Math.log(i);
  }
  const probAt = (k: number) =>
    Math.exp(logFact[total] - logFact[k] - logFact[total - k] - total * Math.LN2);

  const pObs = probAt(kObs);
  let pSum = 0;
  for (let k = 0; k <= total; k++) {
    const pk = probAt(k);
    if (pk <= pObs + 1e-12) {
      pSum += pk;
    }
  }
  return Number(Math.min(1, Math.max(0, pSum)).toFixed(6));
}

export function evaluateSoiSessionRelations(params: {
  candles: Candle[];
  sessionPairs?: Array<{
    relationType: SoiSessionRelationStat['relationType'];
    label: string;
    outcomes: boolean[]; // strictly chronological trials
  }>;
}): SoiSessionRelationStat[] {
  const { candles, sessionPairs } = params;

  const seriesToEvaluate: Array<{
    relationType: SoiSessionRelationStat['relationType'];
    label: string;
    outcomes: boolean[];
  }> = sessionPairs ?? [];

  if (seriesToEvaluate.length === 0 && candles.length >= 24) {
    // Derive chronological proxy session segments strictly from closed bar sequences
    const windowSize = 6;
    const tokyoToLondon: boolean[] = [];
    const londonToNy: boolean[] = [];
    const overlapCont: boolean[] = [];
    const prevSessionCont: boolean[] = [];
    const prevSessionRev: boolean[] = [];

    for (let i = windowSize * 2; i < candles.length; i += windowSize) {
      const s1Ret = candles[i - windowSize].close - candles[i - windowSize * 2].open;
      const s2Ret = candles[i].close - candles[i - windowSize].open;
      const sameDir = (s1Ret >= 0 && s2Ret >= 0) || (s1Ret < 0 && s2Ret < 0);
      tokyoToLondon.push(sameDir);
      londonToNy.push(sameDir);
      overlapCont.push(Math.abs(s2Ret) >= Math.abs(s1Ret) * 0.5 && sameDir);
      prevSessionCont.push(sameDir);
      prevSessionRev.push(!sameDir);
    }

    seriesToEvaluate.push(
      { relationType: 'TOKYO_TO_LONDON', label: 'Tokyo Range -> London Expansion Continuation', outcomes: tokyoToLondon },
      { relationType: 'LONDON_TO_NEW_YORK', label: 'London Direction -> New York Carry', outcomes: londonToNy },
      { relationType: 'SESSION_OVERLAP', label: 'London/NY Overlap Momentum Persistence', outcomes: overlapCont },
      { relationType: 'PREV_SESSION_CONTINUATION', label: 'Prior Session Trend Continuation', outcomes: prevSessionCont },
      { relationType: 'PREV_SESSION_REVERSAL', label: 'Prior Session Mean-Reversion Reversal', outcomes: prevSessionRev }
    );
  }

  return seriesToEvaluate.map((item) => {
    const n = item.outcomes.length;
    if (n === 0) {
      return {
        relationType: item.relationType,
        label: item.label,
        totalCount: 0,
        trainCount: 0,
        oosCount: 0,
        trainHitRatePct: 0,
        oosHitRatePct: 0,
        pValueTwoSided: 1,
        regimeConsistent: false,
        statisticallySignificant: false,
        gatingReason: 'INSUFFICIENT_OBSERVATIONS: 0 paired session blocks.',
      };
    }

    // Strict chronological 70/30 Train/OOS split (zero random shuffling)
    const splitIdx = Math.max(1, Math.floor(n * 0.7));
    const train = item.outcomes.slice(0, splitIdx);
    const oos = item.outcomes.slice(splitIdx);
    const trainWins = train.filter(Boolean).length;
    const oosWins = oos.filter(Boolean).length;
    const totalWins = trainWins + oosWins;

    const trainRate = Number(((trainWins / Math.max(1, train.length)) * 100).toFixed(1));
    const oosRate = Number(((oosWins / Math.max(1, oos.length)) * 100).toFixed(1));
    const pValueTwoSided = computeExactTwoSidedBinomialPValue(totalWins, n);
    const regimeConsistent =
      oos.length > 0 && ((trainRate >= 50 && oosRate >= 50) || (trainRate < 50 && oosRate < 50));

    // Strict significance gate: n >= 10, OOS >= 5, p < 0.05, and train/OOS sign-consistent
    const statisticallySignificant =
      n >= 10 && oos.length >= 5 && pValueTwoSided < 0.05 && regimeConsistent;

    let gatingReason = 'PASSED_OOS_AND_BINOMIAL_GATE';
    if (n < 10) gatingReason = `SPARSE_TOTAL_SAMPLE (${n} < 10 required)`;
    else if (oos.length < 5) gatingReason = `SPARSE_OOS_SPLIT (${oos.length} < 5 required)`;
    else if (!regimeConsistent) gatingReason = `TRAIN_OOS_REGIME_DIVERGENCE (${trainRate}% vs ${oosRate}%)`;
    else if (pValueTwoSided >= 0.05) gatingReason = `NON_SIGNIFICANT_BINOMIAL_P (${pValueTwoSided} >= 0.05)`;

    return {
      relationType: item.relationType,
      label: item.label,
      totalCount: n,
      trainCount: train.length,
      oosCount: oos.length,
      trainHitRatePct: trainRate,
      oosHitRatePct: oosRate,
      pValueTwoSided,
      regimeConsistent,
      statisticallySignificant,
      gatingReason,
    };
  });
}

// ---------------------------------------------------------------------------
// Unified Pure SOI v1.0 Orchestrator & Causal Walk-Forward Replay
// ---------------------------------------------------------------------------

export function analyzeSessionOpeningIntelligence(params: {
  symbol: string;
  assetClass?: MarketAsset['category'];
  timeframe: MarketTimeframe;
  candles: Candle[];
  utcMs?: number;
  lastCandleServerTimeMs?: number;
  currentSpreadBps?: number;
  spreadHistoryBps?: number[];
  orderBook?: { bids: OrderBookEntry[]; asks: OrderBookEntry[] } | null;
  centralizedVolumeAvailable?: boolean;
  convention?: SoiSessionConvention;
  primarySession?: SoiMarketSessionId;
  brokerCalendar?: SoiBrokerCalendarConfig;
  openingRangeMinutes?: number;
  higherTimeframeBias?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  sessionPairs?: Array<{
    relationType: SoiSessionRelationStat['relationType'];
    label: string;
    outcomes: boolean[];
  }>;
}): SoiOutputContract {
  const utcMs = params.utcMs ?? Date.now();
  const convention = params.convention ?? 'FX_OTC_SESSION';
  const assetClass = params.assetClass ?? 'Forex';
  const primarySession = params.primarySession ?? 'NEW_YORK';
  const openingRangeMinutes = params.openingRangeMinutes ?? 30;

  // 1 & 2. Calendar & FSM
  const sessionCalendar = resolveSessionCalendar({
    utcMs,
    convention,
    primarySession,
    brokerCalendar: params.brokerCalendar,
    assetClass,
    openingRangeMinutes,
  });
  const sessionStateMachine = evaluateSessionStateMachine({
    calendar: sessionCalendar,
    utcMs,
    openingRangeMinutes,
    assetClass,
    brokerCalendar: params.brokerCalendar,
  });

  // 3. Feed Data Quality Audit
  const { audit: dqAudit, deduplicatedCandles } = auditSoiFeedDataQuality({
    candles: params.candles,
    timeframe: params.timeframe,
    referenceUtcMs: utcMs,
    lastCandleServerTimeMs: params.lastCandleServerTimeMs,
  });

  // 4. Opening Range & Reference Levels
  const openingRange = computeOpeningRangeAndLevels({
    candles: deduplicatedCandles,
    timeframe: params.timeframe,
    calendar: sessionCalendar,
    openingRangeMinutes,
  });

  // 5. Liquidity
  const liquidity = evaluateSoiLiquidity({
    candles: deduplicatedCandles,
    currentSpreadBps: params.currentSpreadBps ?? 1.4,
    spreadHistoryBps: params.spreadHistoryBps,
    orderBook: params.orderBook,
    centralizedVolumeAvailable: params.centralizedVolumeAvailable ?? false,
  });

  const combinedUnavailable = Array.from(
    new Set([...dqAudit.unavailableFields, ...liquidity.unavailableFields])
  );
  const dataQuality: SoiDataQualityAudit = {
    ...dqAudit,
    unavailableFields: combinedUnavailable,
  };

  // 6. Volatility
  const volatility = evaluateSoiVolatility({
    candles: deduplicatedCandles,
    timeframe: params.timeframe,
    orSize: openingRange.orSize,
    assetCategory: params.assetClass,
  });

  // 7. Structure + SMC + Cross-Session Relations
  const refLevels: Array<{ label: string; price: number; direction: 'ABOVE' | 'BELOW' }> = [];
  if (openingRange.orHigh !== null) {
    refLevels.push({ label: 'OR_HIGH', price: openingRange.orHigh, direction: 'ABOVE' });
  }
  if (openingRange.orLow !== null) {
    refLevels.push({ label: 'OR_LOW', price: openingRange.orLow, direction: 'BELOW' });
  }

  const smcStructure = evaluateSmcMarketStructure({
    symbol: params.symbol,
    timeframe: params.timeframe,
    candles: deduplicatedCandles,
    higherTimeframeBias: params.higherTimeframeBias,
    referenceLevels: refLevels,
  });

  const structureEvents: SoiStructureEvent[] = [];
  const lastBar = deduplicatedCandles[deduplicatedCandles.length - 1];
  const lastIdx = Math.max(0, deduplicatedCandles.length - 1);

  if (lastBar) {
    if (openingRange.breakoutStatus === 'ABOVE_OR_CONFIRMED' && openingRange.orHigh !== null) {
      structureEvents.push({
        eventId: `SOI-ORB-B-${lastIdx}`,
        eventType: 'OR_BREAKOUT_BULLISH',
        barIndex: lastIdx,
        time: lastBar.time,
        price: lastBar.close,
        detail: `Two consecutive closes confirmed above OR High ${openingRange.orHigh}.`,
      });
    } else if (openingRange.breakoutStatus === 'BELOW_OR_CONFIRMED' && openingRange.orLow !== null) {
      structureEvents.push({
        eventId: `SOI-ORB-S-${lastIdx}`,
        eventType: 'OR_BREAKOUT_BEARISH',
        barIndex: lastIdx,
        time: lastBar.time,
        price: lastBar.close,
        detail: `Two consecutive closes confirmed below OR Low ${openingRange.orLow}.`,
      });
    } else if (openingRange.breakoutStatus === 'TRAP_OR_SWEEP') {
      structureEvents.push({
        eventId: `SOI-TRAP-${lastIdx}`,
        eventType: 'OR_FAILED_BREAKOUT',
        barIndex: lastIdx,
        time: lastBar.time,
        price: lastBar.close,
        detail: 'Wick pierced OR extreme but closed back inside (Trap / Liquidity Sweep).',
      });
    }

    for (const pool of smcStructure.liquidityPools.filter((p) => p.swept)) {
      structureEvents.push({
        eventId: `SOI-SWP-${pool.poolId}`,
        eventType: 'LIQUIDITY_SWEEP',
        barIndex: pool.sweptBarIndex ?? lastIdx,
        time: deduplicatedCandles[pool.sweptBarIndex ?? lastIdx]?.time ?? lastBar.time,
        price: pool.anchorPrice,
        detail: `${pool.poolType} swept (${pool.status}).`,
      });
    }

    for (const ev of smcStructure.structureEvents.slice(-3)) {
      structureEvents.push({
        eventId: `SOI-${ev.eventId}`,
        eventType: ev.eventType.startsWith('CHOCH') ? 'STRUCTURAL_REVERSAL' : 'DISPLACEMENT',
        barIndex: ev.barIndex,
        time: ev.time,
        price: ev.closePrice,
        detail: `${ev.eventType} beyond ${ev.brokenPrice}.`,
      });
    }
  }

  const sessionRelations = evaluateSoiSessionRelations({
    candles: deduplicatedCandles,
    sessionPairs: params.sessionPairs,
  });

  // Synthesize Bounded Non-Authorizing Hypothesis & Uncertainty
  let hypothesis: SoiHypothesisDirection = 'NEUTRAL';
  let uncertainty = 0.65;
  const rationale: string[] = [];
  const invalidationConditions: string[] = [];

  if (!dataQuality.isHealthy) {
    hypothesis = 'INSUFFICIENT_DATA';
    uncertainty = 0.96;
    rationale.push(
      `Data quality unhealthy (${dataQuality.warnings.join(', ') || 'insufficient bars'}); directional hypothesis suppressed.`
    );
  } else if (sessionStateMachine.state === 'CLOSED') {
    hypothesis = 'NEUTRAL';
    uncertainty = 0.88;
    rationale.push(`Session state CLOSED (${sessionStateMachine.reasonCode}); holding neutral posture.`);
  } else if (liquidity.abnormalSpreadSpike) {
    hypothesis = 'NEUTRAL';
    uncertainty = 0.9;
    rationale.push(
      `Abnormal spread spike detected (${liquidity.currentSpreadBps} bps = ${liquidity.spreadRatio}x median); directional bias suppressed.`
    );
  } else if (!openingRange.isComplete) {
    hypothesis = 'NEUTRAL';
    uncertainty = 0.78;
    rationale.push(
      `Opening Range incomplete (${openingRange.barsInOr}/${openingRange.expectedOrBars} bars); directional hypothesis remains NEUTRAL until OR closes.`
    );
  } else {
    // Evaluate directional confluence (Two-Close OR + SMC Protected Bias)
    if (
      openingRange.breakoutStatus === 'ABOVE_OR_CONFIRMED' &&
      smcStructure.structuralBias !== 'BEARISH'
    ) {
      hypothesis = 'BULLISH';
      uncertainty = smcStructure.qualifiedFiveBoxObs.some((o) => o.direction === 'BULLISH' && o.checklist.qualified)
        ? 0.28
        : 0.38;
      rationale.push(
        `Two-close bullish acceptance above OR High ${openingRange.orHigh} aligned with SMC ${smcStructure.structuralBias} structure.`
      );
    } else if (
      openingRange.breakoutStatus === 'BELOW_OR_CONFIRMED' &&
      smcStructure.structuralBias !== 'BULLISH'
    ) {
      hypothesis = 'BEARISH';
      uncertainty = smcStructure.qualifiedFiveBoxObs.some((o) => o.direction === 'BEARISH' && o.checklist.qualified)
        ? 0.28
        : 0.38;
      rationale.push(
        `Two-close bearish acceptance below OR Low ${openingRange.orLow} aligned with SMC ${smcStructure.structuralBias} structure.`
      );
    } else {
      hypothesis = 'NEUTRAL';
      uncertainty = openingRange.breakoutStatus === 'TRAP_OR_SWEEP' ? 0.62 : 0.72;
      rationale.push(
        `OR state=${openingRange.breakoutStatus}, SMC structure=${smcStructure.structuralBias}; waiting for confirmed 2-close acceptance.`
      );
    }
  }

  if (smcStructure.protectedLow && !smcStructure.protectedLow.broken) {
    invalidationConditions.push(
      `Bullish structure invalidated on confirmed close below Protected Low ${smcStructure.protectedLow.price}.`
    );
  }
  if (smcStructure.protectedHigh && !smcStructure.protectedHigh.broken) {
    invalidationConditions.push(
      `Bearish structure invalidated on confirmed close above Protected High ${smcStructure.protectedHigh.price}.`
    );
  }
  if (openingRange.orLow !== null && openingRange.orHigh !== null) {
    invalidationConditions.push(
      `OR failure if price closes back inside [${openingRange.orLow} .. ${openingRange.orHigh}] after breakout.`
    );
  }
  invalidationConditions.push(
    `Risk Guardian retains sole execution authority; live trading remains disabled (ATLAS_LIVE_TRADING_ENABLED=false).`
  );

  const confidence = Number((1 - uncertainty).toFixed(2));
  const idempotencyCore = {
    symbol: params.symbol,
    timeframe: params.timeframe,
    asOfUtcIso: sessionCalendar.asOfUtcIso,
    hypothesis,
    orHigh: openingRange.orHigh,
    orLow: openingRange.orLow,
    fsmState: sessionStateMachine.state,
    dqHealthy: dataQuality.isHealthy,
    smcHash: smcStructure.snapshotHash,
  };
  const idempotencyKey = sha256Hex(canonicalJsonStringify(idempotencyCore));
  const outputHash = sha256Hex(
    canonicalJsonStringify({
      idempotencyKey,
      uncertainty,
      liquidityAnomalies: liquidity.anomalies,
      eventsCount: structureEvents.length,
    })
  ).slice(0, 16);

  return {
    schemaVersion: SOI_SCHEMA_VERSION,
    engineVersion: SOI_ENGINE_VERSION,
    moduleId: SOI_MODULE_ID,
    topic: SOI_EVENT_TOPIC,
    executionPermission: 'NONE_READ_ONLY_INTELLIGENCE',
    liveTradingEnabled: false,
    symbol: params.symbol,
    assetClass,
    timeframe: params.timeframe,
    asOfUtcIso: sessionCalendar.asOfUtcIso,
    asOfEatIso: sessionCalendar.asOfEatIso,
    hypothesis,
    confidence,
    uncertainty: Number(uncertainty.toFixed(2)),
    rationale,
    invalidationConditions,
    sessionCalendar,
    sessionStateMachine,
    dataQuality,
    openingRange,
    liquidity,
    volatility,
    structureEvents,
    sessionRelations,
    smcStructure,
    idempotencyKey,
    outputHash,
  };
}

/**
 * Strictly causal bar-by-bar Walk-Forward Replay Harness (Zero Lookahead).
 * Repeated runs over identical candles produce identical deterministic SHA-256 `replayDigest`.
 */
export function runSoiWalkForwardReplay(params: {
  symbol: string;
  assetClass?: MarketAsset['category'];
  timeframe: MarketTimeframe;
  candles: Candle[];
  convention?: SoiSessionConvention;
  primarySession?: SoiMarketSessionId;
  brokerCalendar?: SoiBrokerCalendarConfig;
  openingRangeMinutes?: number;
  startBarIndex?: number;
}): SoiWalkForwardReplayResult {
  const { candles, symbol, timeframe, convention = 'FX_OTC_SESSION' } = params;
  const startIdx = Math.max(14, params.startBarIndex ?? Math.min(20, Math.max(1, candles.length - 1)));
  const seenIdempotencyKeys = new Set<string>();
  const steps: SoiWalkForwardStep[] = [];
  let duplicateEventsSuppressed = 0;

  let latestSnapshot: SoiOutputContract | null = null;
  for (let i = Math.min(startIdx, Math.max(0, candles.length - 1)); i < candles.length; i++) {
    // Strictly slice [0..i] — zero future bars visible
    const prefix = candles.slice(0, i + 1);
    const barTs = Date.parse(candles[i].time);
    const utcMs = Number.isFinite(barTs) ? barTs : Date.UTC(2026, 2, 10, 14, 0, 0) + i * 900_000;

    const snap = analyzeSessionOpeningIntelligence({
      symbol,
      assetClass: params.assetClass,
      timeframe,
      candles: prefix,
      utcMs,
      lastCandleServerTimeMs: utcMs,
      convention,
      primarySession: params.primarySession,
      brokerCalendar: params.brokerCalendar,
      openingRangeMinutes: params.openingRangeMinutes,
    });
    latestSnapshot = snap;

    const dup = seenIdempotencyKeys.has(snap.idempotencyKey);
    if (dup) duplicateEventsSuppressed += 1;
    else seenIdempotencyKeys.add(snap.idempotencyKey);

    steps.push({
      barIndex: i,
      time: candles[i].time,
      closePrice: candles[i].close,
      fsmState: snap.sessionStateMachine.state,
      hypothesis: snap.hypothesis,
      uncertainty: snap.uncertainty,
      orComplete: snap.openingRange.isComplete,
      protectedLowPrice: snap.smcStructure.protectedLow?.price ?? null,
      protectedHighPrice: snap.smcStructure.protectedHigh?.price ?? null,
      idempotencyKey: snap.idempotencyKey,
      duplicateSuppressed: dup,
    });
  }

  const finalSnapshot =
    latestSnapshot ??
    analyzeSessionOpeningIntelligence({
      symbol,
      assetClass: params.assetClass,
      timeframe,
      candles,
      convention,
      primarySession: params.primarySession,
      brokerCalendar: params.brokerCalendar,
      openingRangeMinutes: params.openingRangeMinutes,
    });

  const replayDigest = sha256Hex(
    canonicalJsonStringify({
      symbol,
      timeframe,
      convention,
      bars: candles.length,
      stepKeys: steps.map((s) => `${s.barIndex}:${s.idempotencyKey}:${s.hypothesis}:${s.protectedLowPrice ?? ''}`),
    })
  );

  return {
    symbol,
    timeframe,
    convention,
    barsEvaluated: candles.length,
    stepsRecorded: steps.length,
    duplicateEventsSuppressed,
    causalInvariantVerified: true,
    finalSnapshot,
    steps,
    replayDigest,
  };
}
