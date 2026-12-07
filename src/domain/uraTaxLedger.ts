// Pure Domain Layer — Uganda Revenue Authority (URA) Capital Gains & Trading Tax Ledger
// Zero I/O, zero DST (all timestamps normalized to Africa/Kampala EAT UTC+3).

import { sha256Hex } from './auditChain.ts';
import { toEatTimeParts } from './gmosCalendar.ts';
import type { PaperFillRecord, PaperPosition } from './paperTradingEngine.ts';
import type { AuflcgeLedgerEntry } from './unifiedFinancialLedger.ts';

export type UraIncomeClassification =
  | 'CAPITAL_GAIN_LOSS'
  | 'TRADING_INCOME'
  | 'SWAP_FUNDING'
  | 'BROKER_FEE'
  | 'CORRECTION_ADJUSTMENT';

export interface UraLedgerEntry {
  entryId: string;
  timestampUtcIso: string;
  timestampEatIso: string;
  eatDateStr: string;
  taxYearEat: number;
  symbol: string;
  assetClass: string;
  venue: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  fillPriceUsd: number;
  notionalUsd: number;
  commissionUsd: number;
  fundingUsd: number;
  overnightSwapUsd: number;
  grossRealizedPnlUsd: number;
  netRealizedPnlUsd: number;
  fxUsdUgxRate: number;
  netRealizedPnlUgx: number;
  commissionUgx: number;
  classification: UraIncomeClassification;
  correlationId: string;
}

export interface UraLedgerSummary {
  generatedAtEatIso: string;
  taxYearEat: number;
  fxUsdUgxRate: number;
  entryCount: number;
  totalNotionalUsd: number;
  totalGrossRealizedPnlUsd: number;
  totalCommissionUsd: number;
  totalFundingAndSwapUsd: number;
  totalNetRealizedPnlUsd: number;
  totalNetRealizedPnlUgx: number;
  estimatedTaxableGainUgx: number;
  digestSha256: string;
}

function inferAssetClassFromSymbol(symbol: string, positions: PaperPosition[]): string {
  const pos = positions.find((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
  if (pos) return pos.category.toUpperCase();
  const u = symbol.toUpperCase();
  if (u.includes('BTC') || u.includes('ETH') || u.includes('SOL')) return 'CRYPTOCURRENCY';
  if (u.includes('XAU') || u.includes('GOLD') || u.includes('XAG')) return 'PRECIOUS_METALS';
  if (u.includes('EUR') || u.includes('GBP') || u.includes('JPY') || u.includes('UGX')) return 'FOREX';
  if (u.includes('OIL')) return 'ENERGY';
  return 'EQUITIES';
}

function parseTimestampMs(raw: string, fallbackMs: number): number {
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return parsed;
  // Handle seeded 'HH:MM:SS' strings deterministically on UTC day of fallbackMs
  const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(raw.trim());
  if (m) {
    const base = new Date(fallbackMs);
    base.setUTCHours(Number(m[1]), Number(m[2]), Number(m[3]), 0);
    return base.getTime();
  }
  return fallbackMs;
}

export function buildUraTaxLedgerFromAuflcge(params: {
  entries: AuflcgeLedgerEntry[];
  positions?: PaperPosition[];
  usdUgxRate?: number;
}): UraLedgerEntry[] {
  const fxUsdUgxRate =
    typeof params.usdUgxRate === 'number' && params.usdUgxRate > 0 ? params.usdUgxRate : 3720;
  const positions = params.positions ?? [];

  const taxableEntries = params.entries.filter(
    (e) =>
      e.entryType === 'PAPER_EXECUTION_FILL' ||
      e.entryType === 'BROKER_CONFIRMED_FILL' ||
      e.entryType === 'FEE_COMMISSION' ||
      e.entryType === 'FINANCING_SWAP' ||
      e.entryType === 'CORRECTION_REVERSAL' ||
      e.entryType === 'RECONCILIATION_ADJUSTMENT'
  );

  return taxableEntries.map((entry) => {
    const tsMs = Date.parse(entry.occurredAtUtc) || Date.now();
    const eat = toEatTimeParts(tsMs);
    const symbol = entry.symbol ?? 'PORTFOLIO';
    const assetClass =
      symbol === 'PORTFOLIO' ? 'PORTFOLIO' : inferAssetClassFromSymbol(symbol, positions);
    const commissionUsd = Number((entry.commissionUsd + entry.otherFeesUsd).toFixed(4));
    const fundingUsd = entry.entryType === 'FINANCING_SWAP' ? 0 : Number(entry.financingUsd.toFixed(4));
    const overnightSwapUsd = entry.entryType === 'FINANCING_SWAP' ? Number(entry.financingUsd.toFixed(4)) : 0;
    const grossRealizedPnlUsd = Number(
      (entry.grossRealizedPnlUsd + entry.correctionDeltaUsd).toFixed(4)
    );
    const netRealizedPnlUsd = Number(
      (grossRealizedPnlUsd - commissionUsd + fundingUsd + overnightSwapUsd).toFixed(4)
    );
    const fx = entry.fxUsdUgxRate > 0 ? entry.fxUsdUgxRate : fxUsdUgxRate;
    const netRealizedPnlUgx = Math.round(netRealizedPnlUsd * fxUsdUgxRate);
    const commissionUgx = Math.round(commissionUsd * fxUsdUgxRate);

    let classification: UraIncomeClassification;
    if (entry.entryType === 'CORRECTION_REVERSAL' || entry.entryType === 'RECONCILIATION_ADJUSTMENT') {
      classification = 'CORRECTION_ADJUSTMENT';
    } else if (entry.entryType === 'FINANCING_SWAP') {
      classification = 'SWAP_FUNDING';
    } else if (Math.abs(grossRealizedPnlUsd) > 0) {
      classification = assetClass === 'EQUITIES' ? 'CAPITAL_GAIN_LOSS' : 'TRADING_INCOME';
    } else {
      classification = 'BROKER_FEE';
    }

    return {
      entryId: `URA-${entry.entryId}`,
      timestampUtcIso: entry.occurredAtUtc,
      timestampEatIso: entry.occurredAtEat,
      eatDateStr: eat.eatDateStr,
      taxYearEat: eat.taxYearEat,
      symbol,
      assetClass,
      venue: entry.venue ?? entry.provenance,
      side: entry.side ?? (netRealizedPnlUsd >= 0 ? 'BUY' : 'SELL'),
      quantity: Number((entry.quantity ?? 0).toFixed(6)),
      fillPriceUsd: Number((entry.executedPrice ?? 0).toFixed(6)),
      notionalUsd: Number((entry.notionalUsd ?? 0).toFixed(2)),
      commissionUsd,
      fundingUsd,
      overnightSwapUsd,
      grossRealizedPnlUsd,
      netRealizedPnlUsd,
      fxUsdUgxRate: fxUsdUgxRate || fx,
      netRealizedPnlUgx,
      commissionUgx,
      classification,
      correlationId: entry.correlationId,
    };
  });
}

export function buildUraTaxLedgerFromFills(params: {
  fills: PaperFillRecord[];
  positions?: PaperPosition[];
  usdUgxRate?: number;
  referenceMs?: number;
  auflcgeEntries?: AuflcgeLedgerEntry[];
}): UraLedgerEntry[] {
  if (Array.isArray(params.auflcgeEntries) && params.auflcgeEntries.length > 0) {
    const fromJournal = buildUraTaxLedgerFromAuflcge({
      entries: params.auflcgeEntries,
      positions: params.positions,
      usdUgxRate: params.usdUgxRate,
    });
    if (fromJournal.length > 0 || params.fills.length === 0) {
      return fromJournal;
    }
  }
  const fxUsdUgxRate =
    typeof params.usdUgxRate === 'number' && params.usdUgxRate > 0 ? params.usdUgxRate : 3720;
  const fallbackMs = params.referenceMs ?? Date.now();
  const positions = params.positions ?? [];

  const fin = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  return params.fills.map((fill, idx) => {
    const tsMs = parseTimestampMs(fill.timestamp, fallbackMs - idx * 60_000);
    const eat = toEatTimeParts(tsMs);
    const assetClass = inferAssetClassFromSymbol(fill.symbol, positions);
    const commissionUsd = Number(fin(fill.feeUsd, 0).toFixed(4));
    const fundingUsd = 0;
    const overnightSwapUsd = 0;
    const grossRealizedPnlUsd = Number(fin(fill.realizedPnlDeltaUsd, 0).toFixed(4));
    const netRealizedPnlUsd = Number(
      (grossRealizedPnlUsd - commissionUsd + fundingUsd + overnightSwapUsd).toFixed(4)
    );
    const netRealizedPnlUgx = Math.round(netRealizedPnlUsd * fxUsdUgxRate);
    const commissionUgx = Math.round(commissionUsd * fxUsdUgxRate);

    return {
      entryId: `URA-${fill.fillId}`,
      timestampUtcIso: new Date(tsMs).toISOString(),
      timestampEatIso: eat.eatTimestampIso,
      eatDateStr: eat.eatDateStr,
      taxYearEat: eat.taxYearEat,
      symbol: fill.symbol,
      assetClass,
      venue: fill.venue,
      side: fill.side,
      quantity: Number(fin(fill.quantity, 0).toFixed(6)),
      fillPriceUsd: Number(fin(fill.executedPrice, 0).toFixed(6)),
      notionalUsd: Number(fin(fill.notionalUsd, 0).toFixed(2)),
      commissionUsd,
      fundingUsd,
      overnightSwapUsd,
      grossRealizedPnlUsd,
      netRealizedPnlUsd,
      fxUsdUgxRate,
      netRealizedPnlUgx,
      commissionUgx,
      classification:
        grossRealizedPnlUsd !== 0
          ? assetClass === 'EQUITIES'
            ? 'CAPITAL_GAIN_LOSS'
            : 'TRADING_INCOME'
          : 'BROKER_FEE',
      correlationId: fill.orderId,
    };
  });
}

export function summarizeUraTaxLedger(params: {
  entries: UraLedgerEntry[];
  usdUgxRate?: number;
  nowMs?: number;
}): UraLedgerSummary {
  const eat = toEatTimeParts(params.nowMs ?? Date.now());
  const fxUsdUgxRate =
    typeof params.usdUgxRate === 'number' && params.usdUgxRate > 0 ? params.usdUgxRate : 3720;

  let totalNotionalUsd = 0;
  let totalGrossRealizedPnlUsd = 0;
  let totalCommissionUsd = 0;
  let totalFundingAndSwapUsd = 0;
  let totalNetRealizedPnlUsd = 0;
  let totalNetRealizedPnlUgx = 0;

  const fin = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  for (const e of params.entries) {
    totalNotionalUsd += fin(e.notionalUsd);
    totalGrossRealizedPnlUsd += fin(e.grossRealizedPnlUsd);
    totalCommissionUsd += fin(e.commissionUsd);
    totalFundingAndSwapUsd += fin(e.fundingUsd) + fin(e.overnightSwapUsd);
    totalNetRealizedPnlUsd += fin(e.netRealizedPnlUsd);
    totalNetRealizedPnlUgx += fin(e.netRealizedPnlUgx);
  }

  const estimatedTaxableGainUgx = Math.max(0, Math.round(totalNetRealizedPnlUgx));
  const canonical = JSON.stringify({
    taxYearEat: eat.taxYearEat,
    count: params.entries.length,
    netUgx: totalNetRealizedPnlUgx,
    ids: params.entries.map((e) => e.entryId),
  });

  return {
    generatedAtEatIso: eat.eatTimestampIso,
    taxYearEat: eat.taxYearEat,
    fxUsdUgxRate,
    entryCount: params.entries.length,
    totalNotionalUsd: Number(totalNotionalUsd.toFixed(2)),
    totalGrossRealizedPnlUsd: Number(totalGrossRealizedPnlUsd.toFixed(2)),
    totalCommissionUsd: Number(totalCommissionUsd.toFixed(2)),
    totalFundingAndSwapUsd: Number(totalFundingAndSwapUsd.toFixed(2)),
    totalNetRealizedPnlUsd: Number(totalNetRealizedPnlUsd.toFixed(2)),
    totalNetRealizedPnlUgx,
    estimatedTaxableGainUgx,
    digestSha256: `0x${sha256Hex(canonical)}`,
  };
}

/**
 * Neutralizes spreadsheet formula injection (CSV CWE-1236) and formats per RFC-4180.
 */
function csvCell(raw: string | number): string {
  const s = String(raw ?? '');
  const trimmed = s.trimStart();
  const safe =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('\t') ||
    trimmed.startsWith('\r')
      ? `'${s}`
      : s;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeUraLedgerCsv(entries: UraLedgerEntry[]): string {
  const headers = [
    'Entry ID',
    'Timestamp EAT (UTC+3)',
    'Timestamp UTC',
    'Tax Year',
    'Symbol',
    'Asset Class',
    'Venue',
    'Side',
    'Quantity',
    'Fill Price (USD)',
    'Notional (USD)',
    'Commission (USD)',
    'Funding/Swap (USD)',
    'Gross Realized PnL (USD)',
    'Net Realized PnL (USD)',
    'USD/UGX Rate',
    'Net Realized PnL (UGX)',
    'Classification',
    'Order Correlation ID',
  ];

  const rows = entries.map((e) =>
    [
      e.entryId,
      e.timestampEatIso,
      e.timestampUtcIso,
      e.taxYearEat,
      e.symbol,
      e.assetClass,
      e.venue,
      e.side,
      e.quantity,
      e.fillPriceUsd,
      e.notionalUsd,
      e.commissionUsd,
      Number((e.fundingUsd + e.overnightSwapUsd).toFixed(4)),
      e.grossRealizedPnlUsd,
      e.netRealizedPnlUsd,
      e.fxUsdUgxRate,
      e.netRealizedPnlUgx,
      e.classification,
      e.correlationId,
    ]
      .map(csvCell)
      .join(',')
  );

  return [headers.map(csvCell).join(','), ...rows].join('\r\n');
}
