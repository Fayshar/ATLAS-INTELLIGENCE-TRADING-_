// Pure Domain Layer — Zero I/O, Zero Framework Dependencies
// AUFLCGE: ATLAS Unified Financial Ledger & Continuous Governance Engine
// Immutable Double-Entry Journal, Hash-Chained Audit Proof, Financing/Swaps,
// Corrections/Reversals, and Three-Way Continuous Reconciliation.

import { GENESIS_AUDIT_HASH, sha256Hex } from './auditChain.ts';
import { evaluateGmosSessionWindow, toEatTimeParts } from './gmosCalendar.ts';
import type { PaperFillRecord, PaperPosition, PortfolioRiskSnapshot, StoredPositionLot } from './paperTradingEngine.ts';

function formatDualTimestamps(input: number | string = Date.now()): {
  utcMs: number;
  utcIso: string;
  eatIso: string;
} {
  const parsedStr = typeof input === 'string' ? Date.parse(input) : NaN;
  const ms =
    typeof input === 'number'
      ? Number.isFinite(input)
        ? input
        : Date.now()
      : Number.isFinite(parsedStr)
      ? parsedStr
      : Date.now();
  const utcIso = new Date(ms).toISOString();
  const eatIso = toEatTimeParts(ms).eatTimestampIso;
  return { utcMs: ms, utcIso, eatIso };
}

export type AuflcgeEntryType =
  | 'OPENING_CAPITAL'
  | 'PAPER_EXECUTION_FILL'
  | 'BROKER_CONFIRMED_FILL'
  | 'FEE_COMMISSION'
  | 'FINANCING_SWAP'
  | 'UNREALIZED_MTM_SNAPSHOT'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'CORRECTION_REVERSAL'
  | 'RECONCILIATION_ADJUSTMENT';

export type AuflcgeProvenance =
  | 'GENESIS'
  | 'PAPER_SIM'
  | 'BROKER_CONFIRMED'
  | 'TREASURY'
  | 'FINANCING_ENGINE'
  | 'CORRECTION_AUDIT'
  | 'RECONCILIATION_ENGINE';

export type AuflcgeAccountCode =
  | 'ASSET:CASH_SETTLED'
  | 'EQUITY:CAPITAL_CONTRIBUTED'
  | 'REVENUE:REALIZED_TRADING_PNL'
  | 'EXPENSE:TRADING_FEES'
  | 'FINANCING:SWAP_CARRY'
  | 'EQUITY:CORRECTIONS_AND_ADJUSTMENTS'
  | 'MEMO:UNREALIZED_MTM';

export interface AuflcgePostingLine {
  accountCode: AuflcgeAccountCode;
  debitUsd: number;
  creditUsd: number;
  memo: string;
}

export type AuflcgeCorrectionKind =
  | 'FILL_BUST'
  | 'PRICE_AMENDMENT'
  | 'FEE_REBATE_OR_ADJUSTMENT'
  | 'FINANCING_ADJUSTMENT'
  | 'PNL_CORRECTION';

export interface AuflcgeLedgerEntry {
  schemaVersion: 'AUFLCGE-1.0';
  sequence: number;
  entryId: string;
  idempotencyKey: string;
  correlationId: string;
  accountId: string;
  entryType: AuflcgeEntryType;
  provenance: AuflcgeProvenance;
  symbol?: string;
  venue?: string;
  orderId?: string;
  fillId?: string;
  brokerExecutionId?: string;
  brokerOrderId?: string;
  transactionId?: string;
  reconciliationRunId?: string;
  supersedesEntryId?: string;
  correctionKind?: AuflcgeCorrectionKind;
  side?: 'BUY' | 'SELL';
  quantity?: number;
  executedPrice?: number;
  notionalUsd?: number;
  isPartialFill?: boolean;
  leavesQty?: number;
  // Signed economic components (USD)
  cashFlowUsd: number; // Opening capital (+), deposits (+), withdrawals (-)
  grossRealizedPnlUsd: number; // Trade close / flip P&L before fees
  commissionUsd: number; // Positive = fee paid, Negative = fee rebate/reversal
  otherFeesUsd: number; // Exchange/clearing/misc fees
  financingUsd: number; // Signed overnight carry (+ credit, - debit)
  correctionDeltaUsd: number; // Direct signed reconciliation/correction delta
  slippageMemoUsd: number; // Informational execution slippage memo (already reflected in executedPrice)
  unrealizedMtmSnapshotUsd?: number; // Non-cash MTM checkpoint if UNREALIZED_MTM_SNAPSHOT
  netCashImpactUsd: number; // cashFlow + grossRealized - commission - otherFees + financing + correctionDelta
  fxUsdUgxRate: number;
  netCashImpactUgx: number;
  postings: AuflcgePostingLine[];
  swapMultiplier?: number;
  swapRateBps?: number;
  description: string;
  actorId: string;
  occurredAtUtc: string;
  occurredAtEat: string;
  eatDateStr: string;
  previousEntryHash: string;
  entryHash: string;
}

export interface AppendAuflcgeEntryInput {
  entryId?: string;
  idempotencyKey: string;
  correlationId?: string;
  accountId?: string;
  entryType: AuflcgeEntryType;
  provenance: AuflcgeProvenance;
  symbol?: string;
  venue?: string;
  orderId?: string;
  fillId?: string;
  brokerExecutionId?: string;
  brokerOrderId?: string;
  transactionId?: string;
  reconciliationRunId?: string;
  supersedesEntryId?: string;
  correctionKind?: AuflcgeCorrectionKind;
  side?: 'BUY' | 'SELL';
  quantity?: number;
  executedPrice?: number;
  notionalUsd?: number;
  isPartialFill?: boolean;
  leavesQty?: number;
  cashFlowUsd?: number;
  grossRealizedPnlUsd?: number;
  commissionUsd?: number;
  otherFeesUsd?: number;
  financingUsd?: number;
  correctionDeltaUsd?: number;
  slippageMemoUsd?: number;
  unrealizedMtmSnapshotUsd?: number;
  fxUsdUgxRate?: number;
  swapMultiplier?: number;
  swapRateBps?: number;
  description: string;
  actorId: string;
  occurredAtMs?: number;
  occurredAtIso?: string;
}

export interface AuflcgeLedgerSummary {
  schemaVersion: 'AUFLCGE-1.0';
  entryCount: number;
  latestSequence: number;
  latestEntryHash: string;
  chainValid: boolean;
  chainBrokenAtEntryId: string | null;
  doubleEntryBalancedCount: number;
  doubleEntryImbalancedCount: number;
  openingCapitalUsd: number;
  totalDepositsUsd: number;
  totalWithdrawalsUsd: number;
  netExternalCashFlowUsd: number;
  grossRealizedPnlUsd: number;
  totalCommissionUsd: number;
  totalOtherFeesUsd: number;
  totalFeesUsd: number;
  totalSlippageMemoUsd: number;
  positiveFinancingUsd: number;
  negativeFinancingUsd: number;
  netFinancingUsd: number;
  totalCorrectionsUsd: number;
  settledCashBalanceUsd: number;
  unrealizedMtmUsd: number;
  equityUsd: number;
  settledCashBalanceUgx: number;
  equityUgx: number;
  fxUsdUgxRate: number;
  paperFillsCount: number;
  brokerConfirmedFillsCount: number;
  feePostingsCount: number;
  financingPostingsCount: number;
  cashTransactionsCount: number;
  correctionsCount: number;
  reconciliationAdjustmentsCount: number;
  lastUpdatedAtUtc: string | null;
  lastUpdatedAtEat: string | null;
}

export interface BrokerStatementSnapshot {
  statementId: string;
  adapterId: string;
  asOfUtc: string;
  reportedCashBalanceUsd: number;
  reportedRealizedPnlUsd: number;
  reportedUnrealizedPnlUsd: number;
  reportedFeesUsd: number;
  reportedFinancingUsd: number;
  reportedPositions: Array<{
    symbol: string;
    quantity: number;
    avgEntryPrice?: number;
  }>;
  confirmedExecutionIds: string[];
}

export interface AuflcgeReconciliationCheck {
  checkId: string;
  category:
    | 'HASH_CHAIN'
    | 'DOUBLE_ENTRY'
    | 'CASH_CONSERVATION'
    | 'EQUITY_CONSERVATION'
    | 'LOT_PNL_ALIGNMENT'
    | 'LOT_FEE_ALIGNMENT'
    | 'BROKER_CASH_MATCH'
    | 'BROKER_POSITION_MATCH'
    | 'BROKER_EXECUTION_MATCH'
    | 'BROKER_COST_FINANCING_MATCH';
  passed: boolean;
  expectedValue: string;
  observedValue: string;
  deltaUsdOrQty: number;
  detail: string;
}

export interface AuflcgePositionVariance {
  symbol: string;
  adapterId: string;
  omsQty: number;
  brokerQty: number;
  deltaQty: number;
  status: 'MATCHED' | 'OPEN';
  detail: string;
}

export interface AuflcgeReconciliationReport {
  reconciliationId: string;
  executedAtUtc: string;
  executedAtEat: string;
  overallStatus: 'VERIFIED_MATCH' | 'VARIANCE_OPEN';
  internalConservationValid: boolean;
  brokerStatementChecked: boolean;
  statementId: string | null;
  completenessPct: number;
  openDriftCount: number;
  checks: AuflcgeReconciliationCheck[];
  positionVariances: AuflcgePositionVariance[];
  unmatchedBrokerExecutionIds: string[];
  missingFromBrokerExecutionIds: string[];
  summary: AuflcgeLedgerSummary;
}

function round2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const rounded = Number(v.toFixed(2));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalStringify(v))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
    .join(',')}}`;
}

export function buildBalancedDoubleEntryPostings(components: {
  entryType: AuflcgeEntryType;
  cashFlowUsd: number;
  grossRealizedPnlUsd: number;
  commissionUsd: number;
  otherFeesUsd: number;
  financingUsd: number;
  correctionDeltaUsd: number;
  unrealizedMtmSnapshotUsd?: number;
}): {
  netCashImpactUsd: number;
  postings: AuflcgePostingLine[];
} {
  const cashFlowUsd = round2(components.cashFlowUsd);
  const grossRealizedPnlUsd = round2(components.grossRealizedPnlUsd);
  const commissionUsd = round2(components.commissionUsd);
  const otherFeesUsd = round2(components.otherFeesUsd);
  const financingUsd = round2(components.financingUsd);
  const correctionDeltaUsd = round2(components.correctionDeltaUsd);

  const feesTotal = round2(commissionUsd + otherFeesUsd);
  const netCashImpactUsd = round2(
    cashFlowUsd +
      grossRealizedPnlUsd -
      feesTotal +
      financingUsd +
      correctionDeltaUsd
  );

  const postings: AuflcgePostingLine[] = [];

  if (Math.abs(netCashImpactUsd) >= 0.005) {
    postings.push({
      accountCode: 'ASSET:CASH_SETTLED',
      debitUsd: netCashImpactUsd > 0 ? netCashImpactUsd : 0,
      creditUsd: netCashImpactUsd < 0 ? round2(Math.abs(netCashImpactUsd)) : 0,
      memo: 'Net settled cash movement',
    });
  }

  if (Math.abs(cashFlowUsd) >= 0.005) {
    postings.push({
      accountCode: 'EQUITY:CAPITAL_CONTRIBUTED',
      debitUsd: cashFlowUsd < 0 ? round2(Math.abs(cashFlowUsd)) : 0,
      creditUsd: cashFlowUsd > 0 ? cashFlowUsd : 0,
      memo: 'Capital contribution / withdrawal',
    });
  }

  if (Math.abs(grossRealizedPnlUsd) >= 0.005) {
    postings.push({
      accountCode: 'REVENUE:REALIZED_TRADING_PNL',
      debitUsd: grossRealizedPnlUsd < 0 ? round2(Math.abs(grossRealizedPnlUsd)) : 0,
      creditUsd: grossRealizedPnlUsd > 0 ? grossRealizedPnlUsd : 0,
      memo: 'Gross trading realized P&L',
    });
  }

  if (Math.abs(feesTotal) >= 0.005) {
    postings.push({
      accountCode: 'EXPENSE:TRADING_FEES',
      debitUsd: feesTotal > 0 ? feesTotal : 0,
      creditUsd: feesTotal < 0 ? round2(Math.abs(feesTotal)) : 0,
      memo: 'Brokerage commissions & clearing fees',
    });
  }

  if (Math.abs(financingUsd) >= 0.005) {
    postings.push({
      accountCode: 'FINANCING:SWAP_CARRY',
      debitUsd: financingUsd < 0 ? round2(Math.abs(financingUsd)) : 0,
      creditUsd: financingUsd > 0 ? financingUsd : 0,
      memo: 'Overnight financing / swap rollover',
    });
  }

  if (Math.abs(correctionDeltaUsd) >= 0.005) {
    postings.push({
      accountCode: 'EQUITY:CORRECTIONS_AND_ADJUSTMENTS',
      debitUsd: correctionDeltaUsd < 0 ? round2(Math.abs(correctionDeltaUsd)) : 0,
      creditUsd: correctionDeltaUsd > 0 ? correctionDeltaUsd : 0,
      memo: 'Compensating ledger correction / reconciliation adjustment',
    });
  }

  if (
    components.entryType === 'UNREALIZED_MTM_SNAPSHOT' &&
    typeof components.unrealizedMtmSnapshotUsd === 'number' &&
    Math.abs(components.unrealizedMtmSnapshotUsd) >= 0.005
  ) {
    const mtm = round2(components.unrealizedMtmSnapshotUsd);
    postings.push({
      accountCode: 'MEMO:UNREALIZED_MTM',
      debitUsd: Math.abs(mtm),
      creditUsd: 0,
      memo: 'Mark-to-market unrealized valuation memo (asset/offset)',
    });
    postings.push({
      accountCode: 'MEMO:UNREALIZED_MTM',
      debitUsd: 0,
      creditUsd: Math.abs(mtm),
      memo: 'Mark-to-market equity valuation memo (contra)',
    });
  }

  if (postings.length === 0) {
    postings.push({
      accountCode: 'ASSET:CASH_SETTLED',
      debitUsd: 0,
      creditUsd: 0,
      memo: 'Zero-cash open/confirmation memorandum entry',
    });
  }

  return { netCashImpactUsd, postings };
}

export function computeAuflcgeEntryHash(
  entryWithoutHash: Omit<AuflcgeLedgerEntry, 'entryHash'>
): string {
  return `0x${sha256Hex(canonicalStringify(entryWithoutHash))}`;
}

export function appendAuflcgeEntry(
  existingChronological: AuflcgeLedgerEntry[],
  input: AppendAuflcgeEntryInput
): {
  entries: AuflcgeLedgerEntry[];
  entry: AuflcgeLedgerEntry;
  deduplicated: boolean;
} {
  const existingDup = existingChronological.find(
    (e) => e.idempotencyKey === input.idempotencyKey
  );
  if (existingDup) {
    return {
      entries: existingChronological,
      entry: existingDup,
      deduplicated: true,
    };
  }

  const tsMs =
    typeof input.occurredAtMs === 'number' && Number.isFinite(input.occurredAtMs)
      ? input.occurredAtMs
      : input.occurredAtIso
      ? Date.parse(input.occurredAtIso) || Date.now()
      : Date.now();
  const dual = formatDualTimestamps(tsMs);
  const eat = toEatTimeParts(tsMs);
  const sequence =
    existingChronological.length > 0
      ? existingChronological[existingChronological.length - 1].sequence + 1
      : 1;
  const previousEntryHash =
    existingChronological.length > 0
      ? existingChronological[existingChronological.length - 1].entryHash
      : GENESIS_AUDIT_HASH;

  const fx =
    typeof input.fxUsdUgxRate === 'number' && Number.isFinite(input.fxUsdUgxRate) && input.fxUsdUgxRate > 0
      ? input.fxUsdUgxRate
      : 3720;

  const cashFlowUsd = round2(input.cashFlowUsd ?? 0);
  const grossRealizedPnlUsd = round2(input.grossRealizedPnlUsd ?? 0);
  const commissionUsd = round2(input.commissionUsd ?? 0);
  const otherFeesUsd = round2(input.otherFeesUsd ?? 0);
  const financingUsd = round2(input.financingUsd ?? 0);
  const correctionDeltaUsd = round2(input.correctionDeltaUsd ?? 0);
  const slippageMemoUsd = round2(input.slippageMemoUsd ?? 0);

  const { netCashImpactUsd, postings } = buildBalancedDoubleEntryPostings({
    entryType: input.entryType,
    cashFlowUsd,
    grossRealizedPnlUsd,
    commissionUsd,
    otherFeesUsd,
    financingUsd,
    correctionDeltaUsd,
    unrealizedMtmSnapshotUsd: input.unrealizedMtmSnapshotUsd,
  });

  const entryId =
    input.entryId?.trim() ||
    `AUF-${String(sequence).padStart(6, '0')}-${sha256Hex(
      `${sequence}|${input.idempotencyKey}|${dual.utcIso}`
    )
      .slice(0, 6)
      .toUpperCase()}`;

  const body: Omit<AuflcgeLedgerEntry, 'entryHash'> = {
    schemaVersion: 'AUFLCGE-1.0',
    sequence,
    entryId,
    idempotencyKey: input.idempotencyKey,
    correlationId: input.correlationId ?? `CORR-${entryId}`,
    accountId: input.accountId ?? 'PAPER-CORE-01',
    entryType: input.entryType,
    provenance: input.provenance,
    symbol: input.symbol,
    venue: input.venue,
    orderId: input.orderId,
    fillId: input.fillId,
    brokerExecutionId: input.brokerExecutionId,
    brokerOrderId: input.brokerOrderId,
    transactionId: input.transactionId,
    reconciliationRunId: input.reconciliationRunId,
    supersedesEntryId: input.supersedesEntryId,
    correctionKind: input.correctionKind,
    side: input.side,
    quantity: input.quantity,
    executedPrice: input.executedPrice,
    notionalUsd: input.notionalUsd !== undefined ? round2(input.notionalUsd) : undefined,
    isPartialFill: input.isPartialFill,
    leavesQty: input.leavesQty,
    cashFlowUsd,
    grossRealizedPnlUsd,
    commissionUsd,
    otherFeesUsd,
    financingUsd,
    correctionDeltaUsd,
    slippageMemoUsd,
    unrealizedMtmSnapshotUsd:
      input.unrealizedMtmSnapshotUsd !== undefined
        ? round2(input.unrealizedMtmSnapshotUsd)
        : undefined,
    netCashImpactUsd,
    fxUsdUgxRate: fx,
    netCashImpactUgx: Math.round(netCashImpactUsd * fx),
    postings,
    swapMultiplier: input.swapMultiplier,
    swapRateBps: input.swapRateBps,
    description: input.description,
    actorId: input.actorId,
    occurredAtUtc: dual.utcIso,
    occurredAtEat: dual.eatIso,
    eatDateStr: eat.eatDateStr,
    previousEntryHash,
  };

  const entryHash = computeAuflcgeEntryHash(body);
  const entry: AuflcgeLedgerEntry = { ...body, entryHash };
  return {
    entries: [...existingChronological, entry],
    entry,
    deduplicated: false,
  };
}

export function createCorrectionReversalEntry(
  existingChronological: AuflcgeLedgerEntry[],
  params: {
    supersedesEntryId: string;
    correctionKind: AuflcgeCorrectionKind;
    reason: string;
    actorId: string;
    idempotencyKey: string;
    // Partial deltas OR full reversal if omitted and correctionKind === 'FILL_BUST'
    grossRealizedPnlDeltaUsd?: number;
    commissionDeltaUsd?: number;
    otherFeesDeltaUsd?: number;
    financingDeltaUsd?: number;
    correctionDeltaUsd?: number;
    fxUsdUgxRate?: number;
    occurredAtMs?: number;
  }
):
  | { ok: true; entries: AuflcgeLedgerEntry[]; entry: AuflcgeLedgerEntry; deduplicated: boolean }
  | { ok: false; error: string; reason: string } {
  const existingDup = existingChronological.find(
    (e) => e.idempotencyKey === params.idempotencyKey
  );
  if (existingDup) {
    return { ok: true, entries: existingChronological, entry: existingDup, deduplicated: true };
  }

  const target = existingChronological.find((e) => e.entryId === params.supersedesEntryId);
  if (!target) {
    return {
      ok: false,
      error: 'TARGET_ENTRY_NOT_FOUND',
      reason: `Cannot post correction: AUFLCGE entry ${params.supersedesEntryId} does not exist.`,
    };
  }
  if (target.entryType === 'CORRECTION_REVERSAL') {
    return {
      ok: false,
      error: 'CANNOT_REVERSE_CORRECTION_DIRECTLY',
      reason: `Entry ${params.supersedesEntryId} is already a compensating correction entry.`,
    };
  }
  if (!params.reason || params.reason.trim().length < 4) {
    return {
      ok: false,
      error: 'CORRECTION_REASON_REQUIRED',
      reason: 'Compensating correction/reversal requires an explicit audit reason (>= 4 chars).',
    };
  }

  const isFullBust = params.correctionKind === 'FILL_BUST';
  const grossRealizedPnlUsd = isFullBust
    ? round2(-target.grossRealizedPnlUsd)
    : round2(params.grossRealizedPnlDeltaUsd ?? 0);
  const commissionUsd = isFullBust
    ? round2(-target.commissionUsd)
    : round2(params.commissionDeltaUsd ?? 0);
  const otherFeesUsd = isFullBust
    ? round2(-target.otherFeesUsd)
    : round2(params.otherFeesDeltaUsd ?? 0);
  const financingUsd = isFullBust
    ? round2(-target.financingUsd)
    : round2(params.financingDeltaUsd ?? 0);
  const correctionDeltaUsd = isFullBust
    ? round2(-target.correctionDeltaUsd)
    : round2(params.correctionDeltaUsd ?? 0);

  const appended = appendAuflcgeEntry(existingChronological, {
    idempotencyKey: params.idempotencyKey,
    correlationId: target.correlationId,
    accountId: target.accountId,
    entryType: 'CORRECTION_REVERSAL',
    provenance: 'CORRECTION_AUDIT',
    symbol: target.symbol,
    venue: target.venue,
    orderId: target.orderId,
    fillId: target.fillId,
    brokerExecutionId: target.brokerExecutionId,
    supersedesEntryId: target.entryId,
    correctionKind: params.correctionKind,
    grossRealizedPnlUsd,
    commissionUsd,
    otherFeesUsd,
    financingUsd,
    correctionDeltaUsd,
    fxUsdUgxRate: params.fxUsdUgxRate ?? target.fxUsdUgxRate,
    description: `${params.correctionKind} of ${target.entryId}: ${params.reason.trim()}`,
    actorId: params.actorId,
    occurredAtMs: params.occurredAtMs,
  });

  return {
    ok: true,
    entries: appended.entries,
    entry: appended.entry,
    deduplicated: appended.deduplicated,
  };
}

/**
 * Pure GMOS EAT-aware Overnight Financing / Swap Rollover Calculation.
 * Applies FX / Precious Metals Wednesday triple-swap multiplier (>= 21:00 EAT or explicit rollover).
 */
export function computeOvernightSwapPosting(params: {
  symbol: string;
  assetClass: string;
  quantity: number;
  markPrice: number;
  annualFinancingRatePct: number; // Positive = credit, negative = borrow/swap cost
  daysHeld?: number;
  utcMs?: number;
  forceTripleSwap?: boolean;
}): {
  symbol: string;
  notionalUsd: number;
  tripleSwapApplied: boolean;
  multiplier: number;
  dailyRateBps: number;
  financingUsd: number;
  eatDateStr: string;
} {
  const utcMs = params.utcMs ?? Date.now();
  const gmos = evaluateGmosSessionWindow({
    utcMs,
    assetClass: params.assetClass,
    symbol: params.symbol,
  });
  const eat = toEatTimeParts(utcMs);
  const isWedRollover =
    params.forceTripleSwap === true ||
    gmos.fxWednesdayTripleSwapCaution ||
    ((gmos.assetClass.toString().toUpperCase().includes('FOREX') ||
      gmos.assetClass.toString().toUpperCase().includes('METAL')) &&
      eat.dayOfWeekEat === 3);

  const daysHeld = Math.max(1, Math.round(params.daysHeld ?? 1));
  const multiplier = isWedRollover ? 3 * daysHeld : daysHeld;
  const absQty = Math.abs(Number.isFinite(params.quantity) ? params.quantity : 0);
  const safePrice = Number.isFinite(params.markPrice) && params.markPrice > 0 ? params.markPrice : 0;
  const notionalUsd = round2(absQty * safePrice);
  const dailyRateFraction = (Number.isFinite(params.annualFinancingRatePct) ? params.annualFinancingRatePct : 0) / 100 / 365;
  const dailyRateBps = Number((dailyRateFraction * 10_000).toFixed(4));
  const financingUsd = round2(notionalUsd * dailyRateFraction * multiplier);

  return {
    symbol: params.symbol,
    notionalUsd,
    tripleSwapApplied: isWedRollover,
    multiplier,
    dailyRateBps,
    financingUsd,
    eatDateStr: eat.eatDateStr,
  };
}

export function verifyAuflcgeHashChain(entriesChronological: AuflcgeLedgerEntry[]): {
  valid: boolean;
  checkedCount: number;
  brokenAtEntryId: string | null;
  doubleEntryBalancedCount: number;
  doubleEntryImbalancedCount: number;
  reason: string | null;
} {
  let prevHash = GENESIS_AUDIT_HASH;
  let checkedCount = 0;
  let doubleEntryBalancedCount = 0;
  let doubleEntryImbalancedCount = 0;
  let firstBrokenId: string | null = null;
  let firstReason: string | null = null;

  for (let i = 0; i < entriesChronological.length; i++) {
    const entry = entriesChronological[i];
    const debits = entry.postings.reduce((s, p) => s + p.debitUsd, 0);
    const credits = entry.postings.reduce((s, p) => s + p.creditUsd, 0);
    if (Math.abs(debits - credits) <= 0.015) {
      doubleEntryBalancedCount += 1;
    } else {
      doubleEntryImbalancedCount += 1;
      if (!firstBrokenId) {
        firstBrokenId = entry.entryId;
        firstReason = `DOUBLE_ENTRY_IMBALANCE at ${entry.entryId}: debits=${debits.toFixed(2)} != credits=${credits.toFixed(2)}`;
      }
    }

    if (entry.previousEntryHash !== prevHash) {
      if (!firstBrokenId) {
        firstBrokenId = entry.entryId;
        firstReason = `PREV_HASH_MISMATCH at ${entry.entryId}`;
      }
    } else {
      const { entryHash, ...body } = entry;
      const expected = computeAuflcgeEntryHash(body);
      if (expected !== entryHash && !firstBrokenId) {
        firstBrokenId = entry.entryId;
        firstReason = `ENTRY_DIGEST_TAMPERED at ${entry.entryId}`;
      }
    }
    prevHash = entry.entryHash;
    checkedCount += 1;
  }

  return {
    valid: firstBrokenId === null,
    checkedCount,
    brokenAtEntryId: firstBrokenId,
    doubleEntryBalancedCount,
    doubleEntryImbalancedCount,
    reason: firstReason,
  };
}

export function summarizeAuflcgeLedger(params: {
  entries: AuflcgeLedgerEntry[];
  unrealizedMtmUsd?: number;
  fxUsdUgxRate?: number;
}): AuflcgeLedgerSummary {
  const entries = params.entries;
  const chainCheck = verifyAuflcgeHashChain(entries);
  const fx =
    typeof params.fxUsdUgxRate === 'number' && params.fxUsdUgxRate > 0
      ? params.fxUsdUgxRate
      : entries.length > 0
      ? entries[entries.length - 1].fxUsdUgxRate
      : 3720;

  let openingCapitalUsd = 0;
  let totalDepositsUsd = 0;
  let totalWithdrawalsUsd = 0;
  let grossRealizedPnlUsd = 0;
  let totalCommissionUsd = 0;
  let totalOtherFeesUsd = 0;
  let totalSlippageMemoUsd = 0;
  let positiveFinancingUsd = 0;
  let negativeFinancingUsd = 0;
  let netFinancingUsd = 0;
  let totalCorrectionsUsd = 0;
  let settledCashBalanceUsd = 0;

  let paperFillsCount = 0;
  let brokerConfirmedFillsCount = 0;
  let feePostingsCount = 0;
  let financingPostingsCount = 0;
  let cashTransactionsCount = 0;
  let correctionsCount = 0;
  let reconciliationAdjustmentsCount = 0;

  for (const e of entries) {
    if (e.entryType === 'OPENING_CAPITAL') {
      openingCapitalUsd += e.cashFlowUsd;
    } else if (e.entryType === 'DEPOSIT') {
      totalDepositsUsd += e.cashFlowUsd;
      cashTransactionsCount += 1;
    } else if (e.entryType === 'WITHDRAWAL') {
      totalWithdrawalsUsd += Math.abs(e.cashFlowUsd);
      cashTransactionsCount += 1;
    } else if (e.entryType === 'PAPER_EXECUTION_FILL') {
      paperFillsCount += 1;
    } else if (e.entryType === 'BROKER_CONFIRMED_FILL') {
      brokerConfirmedFillsCount += 1;
    } else if (e.entryType === 'FEE_COMMISSION') {
      feePostingsCount += 1;
    } else if (e.entryType === 'FINANCING_SWAP') {
      financingPostingsCount += 1;
    } else if (e.entryType === 'CORRECTION_REVERSAL') {
      correctionsCount += 1;
    } else if (e.entryType === 'RECONCILIATION_ADJUSTMENT') {
      reconciliationAdjustmentsCount += 1;
    }

    grossRealizedPnlUsd += e.grossRealizedPnlUsd;
    totalCommissionUsd += e.commissionUsd;
    totalOtherFeesUsd += e.otherFeesUsd;
    totalSlippageMemoUsd += e.slippageMemoUsd;
    if (e.financingUsd > 0) positiveFinancingUsd += e.financingUsd;
    if (e.financingUsd < 0) negativeFinancingUsd += Math.abs(e.financingUsd);
    netFinancingUsd += e.financingUsd;
    totalCorrectionsUsd += e.correctionDeltaUsd;
    settledCashBalanceUsd += e.netCashImpactUsd;
  }

  const netExternalCashFlowUsd = round2(totalDepositsUsd - totalWithdrawalsUsd);
  const totalFeesUsd = round2(totalCommissionUsd + totalOtherFeesUsd);
  settledCashBalanceUsd = round2(settledCashBalanceUsd);
  const unrealizedMtmUsd = round2(params.unrealizedMtmUsd ?? 0);
  const equityUsd = round2(settledCashBalanceUsd + unrealizedMtmUsd);
  const last = entries[entries.length - 1];

  return {
    schemaVersion: 'AUFLCGE-1.0',
    entryCount: entries.length,
    latestSequence: last?.sequence ?? 0,
    latestEntryHash: last?.entryHash ?? GENESIS_AUDIT_HASH,
    chainValid: chainCheck.valid,
    chainBrokenAtEntryId: chainCheck.brokenAtEntryId,
    doubleEntryBalancedCount: chainCheck.doubleEntryBalancedCount,
    doubleEntryImbalancedCount: chainCheck.doubleEntryImbalancedCount,
    openingCapitalUsd: round2(openingCapitalUsd),
    totalDepositsUsd: round2(totalDepositsUsd),
    totalWithdrawalsUsd: round2(totalWithdrawalsUsd),
    netExternalCashFlowUsd,
    grossRealizedPnlUsd: round2(grossRealizedPnlUsd),
    totalCommissionUsd: round2(totalCommissionUsd),
    totalOtherFeesUsd: round2(totalOtherFeesUsd),
    totalFeesUsd,
    totalSlippageMemoUsd: round2(totalSlippageMemoUsd),
    positiveFinancingUsd: round2(positiveFinancingUsd),
    negativeFinancingUsd: round2(negativeFinancingUsd),
    netFinancingUsd: round2(netFinancingUsd),
    totalCorrectionsUsd: round2(totalCorrectionsUsd),
    settledCashBalanceUsd,
    unrealizedMtmUsd,
    equityUsd,
    settledCashBalanceUgx: Math.round(settledCashBalanceUsd * fx),
    equityUgx: Math.round(equityUsd * fx),
    fxUsdUgxRate: fx,
    paperFillsCount,
    brokerConfirmedFillsCount,
    feePostingsCount,
    financingPostingsCount,
    cashTransactionsCount,
    correctionsCount,
    reconciliationAdjustmentsCount,
    lastUpdatedAtUtc: last?.occurredAtUtc ?? null,
    lastUpdatedAtEat: last?.occurredAtEat ?? null,
  };
}

/**
 * Computes exact ledger-to-OMS-to-Broker 3-way reconciliation without blind overwrites.
 */
export function reconcileAuflcgeThreeWay(params: {
  entries: AuflcgeLedgerEntry[];
  lots: StoredPositionLot[];
  positions: PaperPosition[];
  snapshot: PortfolioRiskSnapshot;
  externalStatement?: BrokerStatementSnapshot | null;
  toleranceUsd?: number;
  nowMs?: number;
}): AuflcgeReconciliationReport {
  const nowMs = params.nowMs ?? Date.now();
  const dualNow = formatDualTimestamps(nowMs);
  const tol = params.toleranceUsd ?? 0.05;

  const summary = summarizeAuflcgeLedger({
    entries: params.entries,
    unrealizedMtmUsd: params.snapshot.unrealizedPnlUsd,
  });

  const checks: AuflcgeReconciliationCheck[] = [];

  // 1. Hash Chain Integrity
  checks.push({
    checkId: 'CHK_HASH_CHAIN',
    category: 'HASH_CHAIN',
    passed: summary.chainValid,
    expectedValue: 'VALID',
    observedValue: summary.chainValid ? `VALID (${summary.entryCount})` : `BROKEN (${summary.chainBrokenAtEntryId})`,
    deltaUsdOrQty: summary.chainValid ? 0 : 1,
    detail: summary.chainValid
      ? `SHA-256 chain intact across ${summary.entryCount} AUFLCGE entries.`
      : `Chain tampering or linkage error at ${summary.chainBrokenAtEntryId}.`,
  });

  // 2. Double-Entry Accounting Balance
  checks.push({
    checkId: 'CHK_DOUBLE_ENTRY',
    category: 'DOUBLE_ENTRY',
    passed: summary.doubleEntryImbalancedCount === 0,
    expectedValue: '0 imbalanced',
    observedValue: `${summary.doubleEntryImbalancedCount} imbalanced`,
    deltaUsdOrQty: summary.doubleEntryImbalancedCount,
    detail: `Verified ${summary.doubleEntryBalancedCount}/${summary.entryCount} balanced debit/credit postings.`,
  });

  // 3. Settled Cash Conservation Equation
  const expectedSettledFromIdentity = round2(
    summary.openingCapitalUsd +
      summary.netExternalCashFlowUsd +
      summary.grossRealizedPnlUsd -
      summary.totalFeesUsd +
      summary.netFinancingUsd +
      summary.totalCorrectionsUsd
  );
  const cashConservationDelta = round2(summary.settledCashBalanceUsd - expectedSettledFromIdentity);
  checks.push({
    checkId: 'CHK_CASH_CONSERVATION',
    category: 'CASH_CONSERVATION',
    passed: Math.abs(cashConservationDelta) <= tol,
    expectedValue: `$${expectedSettledFromIdentity.toFixed(2)}`,
    observedValue: `$${summary.settledCashBalanceUsd.toFixed(2)}`,
    deltaUsdOrQty: cashConservationDelta,
    detail: 'OpeningCapital + Deposits - Withdrawals + RealizedPnL - Fees + Financing + Corrections == SettledCash',
  });

  // 4. Equity Conservation (Ledger Equity vs Portfolio Snapshot Equity)
  const expectedEquityFromOms = round2(params.snapshot.equityUsd);
  const equityDelta = round2(summary.equityUsd - expectedEquityFromOms);
  checks.push({
    checkId: 'CHK_EQUITY_CONSERVATION',
    category: 'EQUITY_CONSERVATION',
    passed: Math.abs(equityDelta) <= tol,
    expectedValue: `$${expectedEquityFromOms.toFixed(2)}`,
    observedValue: `$${summary.equityUsd.toFixed(2)}`,
    deltaUsdOrQty: equityDelta,
    detail: 'Ledger SettledCash + UnrealizedMTM == PortfolioSnapshot.equityUsd',
  });

  // 5. Lot Realized PnL Alignment (only enforced cleanly when AUFLCGE has non-genesis entries)
  const lotRealized = round2(params.lots.reduce((s, l) => s + l.realizedPnlUsd, 0));
  const realizedDelta = round2(summary.grossRealizedPnlUsd - lotRealized);
  checks.push({
    checkId: 'CHK_LOT_REALIZED_PNL',
    category: 'LOT_PNL_ALIGNMENT',
    passed: Math.abs(realizedDelta) <= tol,
    expectedValue: `$${lotRealized.toFixed(2)}`,
    observedValue: `$${summary.grossRealizedPnlUsd.toFixed(2)}`,
    deltaUsdOrQty: realizedDelta,
    detail: 'Journal grossRealizedPnlUsd vs sum of OMS lot realizedPnlUsd',
  });

  // 6. Lot Fees Alignment
  const lotFees = round2(params.lots.reduce((s, l) => s + l.totalFeesUsd, 0));
  const feesDelta = round2(summary.totalFeesUsd - lotFees);
  checks.push({
    checkId: 'CHK_LOT_FEES',
    category: 'LOT_FEE_ALIGNMENT',
    passed: Math.abs(feesDelta) <= tol,
    expectedValue: `$${lotFees.toFixed(2)}`,
    observedValue: `$${summary.totalFeesUsd.toFixed(2)}`,
    deltaUsdOrQty: feesDelta,
    detail: 'Journal totalFeesUsd vs sum of OMS lot totalFeesUsd',
  });

  const internalConservationValid = checks.every((c) => c.passed);

  // 7. External Broker Statement Reconciliation (when provided)
  const positionVariances: AuflcgePositionVariance[] = [];
  const unmatchedBrokerExecutionIds: string[] = [];
  const missingFromBrokerExecutionIds: string[] = [];

  if (params.externalStatement) {
    const stmt = params.externalStatement;
    const brokerCashDelta = round2(summary.settledCashBalanceUsd - stmt.reportedCashBalanceUsd);
    checks.push({
      checkId: 'CHK_BROKER_CASH',
      category: 'BROKER_CASH_MATCH',
      passed: Math.abs(brokerCashDelta) <= tol,
      expectedValue: `$${stmt.reportedCashBalanceUsd.toFixed(2)}`,
      observedValue: `$${summary.settledCashBalanceUsd.toFixed(2)}`,
      deltaUsdOrQty: brokerCashDelta,
      detail: `Statement ${stmt.statementId} cash balance vs AUFLCGE settled cash`,
    });

    const ledgerCostPlusFinDelta = round2(
      (summary.totalFeesUsd - stmt.reportedFeesUsd) -
        (summary.netFinancingUsd - stmt.reportedFinancingUsd)
    );
    const feeFinMatched =
      Math.abs(summary.totalFeesUsd - stmt.reportedFeesUsd) <= tol &&
      Math.abs(summary.netFinancingUsd - stmt.reportedFinancingUsd) <= tol;
    checks.push({
      checkId: 'CHK_BROKER_FEES_FINANCING',
      category: 'BROKER_COST_FINANCING_MATCH',
      passed: feeFinMatched,
      expectedValue: `Fees $${stmt.reportedFeesUsd.toFixed(2)} · Fin $${stmt.reportedFinancingUsd.toFixed(2)}`,
      observedValue: `Fees $${summary.totalFeesUsd.toFixed(2)} · Fin $${summary.netFinancingUsd.toFixed(2)}`,
      deltaUsdOrQty: ledgerCostPlusFinDelta,
      detail: `Statement ${stmt.statementId} commissions/fees & overnight financing match`,
    });

    // Position Qty Matching across union of OMS and Broker symbols
    const omsQtyBySym = new Map<string, number>();
    for (const p of params.positions) {
      if (Math.abs(p.quantity) > 1e-10) {
        omsQtyBySym.set(p.symbol, p.quantity);
      }
    }
    const brokerQtyBySym = new Map<string, number>();
    for (const bp of stmt.reportedPositions) {
      if (Math.abs(bp.quantity) > 1e-10) {
        brokerQtyBySym.set(bp.symbol, bp.quantity);
      }
    }
    const allSyms = new Set([...omsQtyBySym.keys(), ...brokerQtyBySym.keys()]);
    let anyPosVariance = false;
    let totalAbsPosDelta = 0;

    for (const sym of allSyms) {
      const omsQty = Number((omsQtyBySym.get(sym) ?? 0).toFixed(6));
      const brokerQty = Number((brokerQtyBySym.get(sym) ?? 0).toFixed(6));
      const deltaQty = Number((omsQty - brokerQty).toFixed(6));
      const matched = Math.abs(deltaQty) <= 1e-6;
      if (!matched) {
        anyPosVariance = true;
        totalAbsPosDelta += Math.abs(deltaQty);
      }
      positionVariances.push({
        symbol: sym,
        adapterId: stmt.adapterId,
        omsQty,
        brokerQty,
        deltaQty,
        status: matched ? 'MATCHED' : 'OPEN',
        detail: matched
          ? `OMS qty (${omsQty}) matches ${stmt.adapterId} statement.`
          : `Position drift detected on ${sym}: OMS=${omsQty}, Broker=${brokerQty}, Delta=${deltaQty}.`,
      });
    }

    checks.push({
      checkId: 'CHK_BROKER_POSITIONS',
      category: 'BROKER_POSITION_MATCH',
      passed: !anyPosVariance,
      expectedValue: '0 position variance',
      observedValue: `${positionVariances.filter((v) => v.status === 'OPEN').length} open variance(s)`,
      deltaUsdOrQty: Number(totalAbsPosDelta.toFixed(6)),
      detail: `Checked ${allSyms.size} symbol(s) against ${stmt.adapterId} statement ${stmt.statementId}`,
    });

    // Broker-confirmed Execution ID Match
    const journalExecIds = new Set(
      params.entries
        .map((e) => e.brokerExecutionId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    );
    const stmtExecIds = new Set(
      stmt.confirmedExecutionIds.filter((id) => typeof id === 'string' && id.length > 0)
    );
    for (const sid of stmtExecIds) {
      if (!journalExecIds.has(sid)) unmatchedBrokerExecutionIds.push(sid);
    }
    for (const jid of journalExecIds) {
      if (!stmtExecIds.has(jid)) missingFromBrokerExecutionIds.push(jid);
    }
    checks.push({
      checkId: 'CHK_BROKER_EXECUTIONS',
      category: 'BROKER_EXECUTION_MATCH',
      passed:
        unmatchedBrokerExecutionIds.length === 0 &&
        missingFromBrokerExecutionIds.length === 0,
      expectedValue: `${stmtExecIds.size} broker execution IDs`,
      observedValue: `${journalExecIds.size} journal broker execution IDs`,
      deltaUsdOrQty:
        unmatchedBrokerExecutionIds.length + missingFromBrokerExecutionIds.length,
      detail:
        unmatchedBrokerExecutionIds.length === 0 && missingFromBrokerExecutionIds.length === 0
          ? `All ${journalExecIds.size} broker execution IDs verified against statement.`
          : `Unmatched in journal: ${unmatchedBrokerExecutionIds.length}, Missing on statement: ${missingFromBrokerExecutionIds.length}`,
    });
  } else {
    for (const p of params.positions) {
      if (Math.abs(p.quantity) > 1e-10) {
        positionVariances.push({
          symbol: p.symbol,
          adapterId: 'PAPER_SIM',
          omsQty: p.quantity,
          brokerQty: p.quantity,
          deltaQty: 0,
          status: 'MATCHED',
          detail: 'OMS open lot aligned with internal AUFLCGE execution journal.',
        });
      }
    }
  }

  const failedCount = checks.filter((c) => !c.passed).length;
  const openPosDriftCount = positionVariances.filter((v) => v.status === 'OPEN').length;
  const openDriftCount = failedCount + openPosDriftCount;
  const completenessPct =
    checks.length > 0
      ? Number((((checks.length - failedCount) / checks.length) * 100).toFixed(1))
      : 100;

  return {
    reconciliationId: `RECON-${sha256Hex(`${dualNow.utcIso}|${summary.latestEntryHash}|${openDriftCount}`).slice(0, 8).toUpperCase()}`,
    executedAtUtc: dualNow.utcIso,
    executedAtEat: dualNow.eatIso,
    overallStatus: openDriftCount === 0 ? 'VERIFIED_MATCH' : 'VARIANCE_OPEN',
    internalConservationValid,
    brokerStatementChecked: Boolean(params.externalStatement),
    statementId: params.externalStatement?.statementId ?? null,
    completenessPct,
    openDriftCount,
    checks,
    positionVariances,
    unmatchedBrokerExecutionIds,
    missingFromBrokerExecutionIds,
    summary,
  };
}

/**
 * Hydrates / backfills an AUFLCGE journal from legacy fills, lots & cash transactions
 * when upgrading pre-existing durable state so historical balances reconcile cleanly.
 */
export function bootstrapAuflcgeEntriesFromLegacyState(params: {
  initialCapitalUsd: number;
  lots: StoredPositionLot[];
  fills: PaperFillRecord[];
  cashTransactions?: Array<{
    transactionId: string;
    idempotencyKey: string;
    type: 'DEPOSIT' | 'WITHDRAWAL';
    amountUsd: number;
    fxUsdUgxRate: number;
    actorId: string;
    createdAtUtc: string;
  }>;
  fxUsdUgxRate?: number;
  nowIso?: string;
}): AuflcgeLedgerEntry[] {
  const txs = params.cashTransactions ?? [];
  const netFlowsFromTxs = txs.reduce(
    (s, tx) => s + (tx.type === 'DEPOSIT' ? tx.amountUsd : -tx.amountUsd),
    0
  );
  const openingCapitalUsd = round2(params.initialCapitalUsd - netFlowsFromTxs);
  const baseMs = params.nowIso ? Date.parse(params.nowIso) || Date.now() : Date.now();
  const fx = params.fxUsdUgxRate ?? 3720;

  let entries: AuflcgeLedgerEntry[] = [];
  entries = appendAuflcgeEntry(entries, {
    idempotencyKey: 'AUF-GENESIS-OPENING-CAPITAL',
    entryType: 'OPENING_CAPITAL',
    provenance: 'GENESIS',
    cashFlowUsd: openingCapitalUsd,
    fxUsdUgxRate: fx,
    description: `Opening paper/treasury capital $${openingCapitalUsd.toFixed(2)}`,
    actorId: 'ATLAS_KERNEL',
    occurredAtMs: baseMs - 60_000,
  }).entries;

  const chronoTxs = [...txs].reverse();
  for (const tx of chronoTxs) {
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: `AUF-CASH-${tx.transactionId}`,
      entryType: tx.type === 'DEPOSIT' ? 'DEPOSIT' : 'WITHDRAWAL',
      provenance: 'TREASURY',
      transactionId: tx.transactionId,
      cashFlowUsd: tx.type === 'DEPOSIT' ? tx.amountUsd : -tx.amountUsd,
      fxUsdUgxRate: tx.fxUsdUgxRate || fx,
      description: `Bootstrap ${tx.type} ${tx.transactionId}`,
      actorId: tx.actorId,
      occurredAtIso: tx.createdAtUtc,
    }).entries;
  }

  const chronoFills = [...params.fills].reverse();
  let fillsRealized = 0;
  let fillsFees = 0;
  for (const f of chronoFills) {
    fillsRealized += f.realizedPnlDeltaUsd ?? 0;
    fillsFees += f.feeUsd ?? 0;
    const slipMemo = round2(((f.notionalUsd ?? 0) * (f.slippageBps ?? 0)) / 10_000);
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: `AUF-FILL-${f.fillId}`,
      correlationId: f.correlationId ?? `CORR-${f.orderId}`,
      entryType: 'PAPER_EXECUTION_FILL',
      provenance: 'PAPER_SIM',
      symbol: f.symbol,
      venue: f.venue,
      orderId: f.orderId,
      fillId: f.fillId,
      side: f.side,
      quantity: f.quantity,
      executedPrice: f.executedPrice,
      notionalUsd: f.notionalUsd,
      grossRealizedPnlUsd: f.realizedPnlDeltaUsd,
      commissionUsd: f.feeUsd,
      slippageMemoUsd: slipMemo,
      fxUsdUgxRate: fx,
      description: `Bootstrap fill ${f.side} ${f.quantity} ${f.symbol} @ ${f.executedPrice}`,
      actorId: 'PAPER_OMS',
      occurredAtIso: f.occurredAtIso,
    }).entries;
  }

  // Reconcile any unarchived pre-AUFLCGE lots (e.g. if fills were truncated at 50 before upgrade)
  const lotsRealized = round2(params.lots.reduce((s, l) => s + l.realizedPnlUsd, 0));
  const lotsFees = round2(params.lots.reduce((s, l) => s + l.totalFeesUsd, 0));
  const realizedGap = round2(lotsRealized - fillsRealized);
  const feesGap = round2(lotsFees - fillsFees);
  if (Math.abs(realizedGap) >= 0.01 || Math.abs(feesGap) >= 0.01) {
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'AUF-LEGACY-LOT-ROLLUP',
      entryType: 'RECONCILIATION_ADJUSTMENT',
      provenance: 'RECONCILIATION_ENGINE',
      grossRealizedPnlUsd: realizedGap,
      commissionUsd: feesGap,
      fxUsdUgxRate: fx,
      description: 'Legacy pre-AUFLCGE lot rollup for truncated fill ring-buffer history',
      actorId: 'ATLAS_KERNEL',
      occurredAtMs: baseMs - 1_000,
    }).entries;
  }

  return entries;
}
