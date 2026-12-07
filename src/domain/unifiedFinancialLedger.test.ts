import { describe, expect, it } from 'vitest';
import {
  appendAuflcgeEntry,
  bootstrapAuflcgeEntriesFromLegacyState,
  computeOvernightSwapPosting,
  createCorrectionReversalEntry,
  reconcileAuflcgeThreeWay,
  summarizeAuflcgeLedger,
  verifyAuflcgeHashChain,
  type BrokerStatementSnapshot,
} from './unifiedFinancialLedger.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  applyFillToPositionLot,
  markPositionsAndComputeRisk,
  type PaperFillRecord,
  type StoredPositionLot,
} from './paperTradingEngine.ts';
import { INITIAL_ASSETS } from '../data/mockMarketData.ts';
import { buildUraTaxLedgerFromFills, summarizeUraTaxLedger } from './uraTaxLedger.ts';
import { runBrokerReconciliationSweep, createInitialBrokerAdapters } from './brokerIntegration.ts';

describe('AUFLCGE Unified Financial Ledger (Pure Domain Proof)', () => {
  it('enforces balanced double-entry postings, hash chain integrity, conservation equations, and tamper detection across full lifecycle', () => {
    const t0 = Date.UTC(2026, 11, 2, 10, 0, 0); // Wednesday Dec 2, 2026 UTC
    let lots: StoredPositionLot[] = [];
    let entries = appendAuflcgeEntry([], {
      idempotencyKey: 'GENESIS-01',
      entryType: 'OPENING_CAPITAL',
      provenance: 'GENESIS',
      cashFlowUsd: INITIAL_PAPER_CAPITAL_USD,
      fxUsdUgxRate: 3720,
      description: 'Genesis opening capital',
      actorId: 'ATLAS_KERNEL',
      occurredAtMs: t0,
    }).entries;

    // 1. Deposit USD 25,000 + Withdrawal UGX 37,200,000 ($10,000)
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'DEP-01',
      entryType: 'DEPOSIT',
      provenance: 'TREASURY',
      transactionId: 'TX-DEP-1',
      cashFlowUsd: 25_000,
      fxUsdUgxRate: 3720,
      description: 'Wire deposit',
      actorId: 'owner@atlas.test',
      occurredAtMs: t0 + 1_000,
    }).entries;

    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'WDR-01',
      entryType: 'WITHDRAWAL',
      provenance: 'TREASURY',
      transactionId: 'TX-WDR-1',
      cashFlowUsd: -10_000,
      fxUsdUgxRate: 3720,
      description: 'UGX mobile bank cashout',
      actorId: 'owner@atlas.test',
      occurredAtMs: t0 + 2_000,
    }).entries;

    // 2. Partial fill open BUY 1.5 BTC @ 90,000 + fill remaining 0.5 BTC @ 90,200 with fees & otherFees
    const openLot1 = applyFillToPositionLot(undefined, {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'BUY',
      quantity: 1.5,
      executedPrice: 90_000,
      feeUsd: 45,
      occurredAtIso: new Date(t0 + 3_000).toISOString(),
    });
    lots = [openLot1.nextLot];
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'EXEC-BTC-1',
      entryType: 'BROKER_CONFIRMED_FILL',
      provenance: 'BROKER_CONFIRMED',
      symbol: 'BTC/USD',
      venue: 'BINANCE_INST',
      brokerExecutionId: 'BE-1001',
      side: 'BUY',
      quantity: 1.5,
      executedPrice: 90_000,
      notionalUsd: 135_000,
      isPartialFill: true,
      leavesQty: 0.5,
      grossRealizedPnlUsd: openLot1.realizedPnlDeltaUsd,
      commissionUsd: 40,
      otherFeesUsd: 5,
      slippageMemoUsd: 13.5,
      fxUsdUgxRate: 3720,
      description: 'Partial open buy BTC',
      actorId: 'BINANCE_INST',
      occurredAtMs: t0 + 3_000,
    }).entries;

    const openLot2 = applyFillToPositionLot(lots[0], {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'BUY',
      quantity: 0.5,
      executedPrice: 90_200,
      feeUsd: 15,
      occurredAtIso: new Date(t0 + 4_000).toISOString(),
    });
    lots[0] = openLot2.nextLot;
    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'EXEC-BTC-2',
      entryType: 'BROKER_CONFIRMED_FILL',
      provenance: 'BROKER_CONFIRMED',
      symbol: 'BTC/USD',
      venue: 'BINANCE_INST',
      brokerExecutionId: 'BE-1002',
      side: 'BUY',
      quantity: 0.5,
      executedPrice: 90_200,
      notionalUsd: 45_100,
      isPartialFill: false,
      leavesQty: 0,
      grossRealizedPnlUsd: openLot2.realizedPnlDeltaUsd,
      commissionUsd: 15,
      otherFeesUsd: 0,
      fxUsdUgxRate: 3720,
      description: 'Final partial fill BTC',
      actorId: 'BINANCE_INST',
      occurredAtMs: t0 + 4_000,
    }).entries;

    // 3. Partial close SELL 1.0 BTC @ 92,050 (avg entry = (1.5*90000 + 0.5*90200)/2 = 90050 -> +2000 realized)
    const closeLot = applyFillToPositionLot(lots[0], {
      symbol: 'BTC/USD',
      category: 'Crypto',
      side: 'SELL',
      quantity: 1.0,
      executedPrice: 92_050,
      feeUsd: 32,
      occurredAtIso: new Date(t0 + 5_000).toISOString(),
    });
    lots[0] = closeLot.nextLot;
    expect(closeLot.realizedPnlDeltaUsd).toBe(2000);

    const closeRes = appendAuflcgeEntry(entries, {
      idempotencyKey: 'EXEC-BTC-3',
      entryType: 'BROKER_CONFIRMED_FILL',
      provenance: 'BROKER_CONFIRMED',
      symbol: 'BTC/USD',
      venue: 'BINANCE_INST',
      brokerExecutionId: 'BE-1003',
      side: 'SELL',
      quantity: 1.0,
      executedPrice: 92_050,
      notionalUsd: 92_050,
      grossRealizedPnlUsd: closeLot.realizedPnlDeltaUsd,
      commissionUsd: 30,
      otherFeesUsd: 2,
      fxUsdUgxRate: 3720,
      description: 'Partial close BTC',
      actorId: 'BINANCE_INST',
      occurredAtMs: t0 + 5_000,
    });
    entries = closeRes.entries;

    // Deduplication guard
    const dupRetry = appendAuflcgeEntry(entries, {
      idempotencyKey: 'EXEC-BTC-3',
      entryType: 'BROKER_CONFIRMED_FILL',
      provenance: 'BROKER_CONFIRMED',
      grossRealizedPnlUsd: 99999,
      commissionUsd: 0,
      description: 'Duplicate retry',
      actorId: 'BINANCE_INST',
    });
    expect(dupRetry.deduplicated).toBe(true);
    expect(dupRetry.entries.length).toBe(entries.length);

    // 4. Overnight Wednesday Triple Swap financing charge on FX + positive carry on Crypto
    const wedSwap = computeOvernightSwapPosting({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      quantity: 100_000,
      markPrice: 1.08,
      annualFinancingRatePct: -3.65,
      utcMs: Date.UTC(2026, 11, 2, 19, 0, 0), // 22:00 EAT Wednesday -> 3x rollover
    });
    expect(wedSwap.tripleSwapApplied).toBe(true);
    expect(wedSwap.multiplier).toBe(3);
    expect(wedSwap.financingUsd).toBeLessThan(0);

    entries = appendAuflcgeEntry(entries, {
      idempotencyKey: 'FIN-WED-1',
      entryType: 'FINANCING_SWAP',
      provenance: 'FINANCING_ENGINE',
      symbol: 'EUR/USD',
      venue: 'LMAX_DIGITAL',
      financingUsd: wedSwap.financingUsd,
      swapMultiplier: wedSwap.multiplier,
      swapRateBps: wedSwap.dailyRateBps,
      fxUsdUgxRate: 3720,
      description: 'Wednesday triple swap rollover',
      actorId: 'FINANCING_ENGINE',
      occurredAtMs: t0 + 6_000,
    }).entries;

    // 5. Immutable Fee Rebate Correction (-$10 commission rebate)
    const feeRebate = createCorrectionReversalEntry(entries, {
      supersedesEntryId: closeRes.entry.entryId,
      correctionKind: 'FEE_REBATE_OR_ADJUSTMENT',
      reason: 'VIP maker tier retroactive commission rebate',
      actorId: 'risk-officer@atlas.test',
      idempotencyKey: 'CORR-REBATE-1',
      commissionDeltaUsd: -10,
      occurredAtMs: t0 + 7_000,
    });
    expect(feeRebate.ok).toBe(true);
    if (!feeRebate.ok) throw new Error('Expected correction to succeed');
    entries = feeRebate.entries;
    // Keep OMS lot fee total conserved alongside ledger fee rebate
    lots[0] = { ...lots[0], totalFeesUsd: Number((lots[0].totalFeesUsd - 10).toFixed(2)) };

    // Verify cannot double-reverse a CORRECTION_REVERSAL entry
    const illegalDoubleRev = createCorrectionReversalEntry(entries, {
      supersedesEntryId: feeRebate.entry.entryId,
      correctionKind: 'FILL_BUST',
      reason: 'Illegal attempt to reverse correction entry',
      actorId: 'risk-officer@atlas.test',
      idempotencyKey: 'CORR-ILLEGAL',
    });
    expect(illegalDoubleRev.ok).toBe(false);

    // 6. Compute marked portfolio & verify 3-way reconciliation
    const effectiveCapitalUsd = INITIAL_PAPER_CAPITAL_USD + 25_000 - 10_000;
    const assetsWithMark = INITIAL_ASSETS.map((a) =>
      a.symbol === 'BTC/USD' ? { ...a, price: 93_050 } : a
    );
    const interimSummary = summarizeAuflcgeLedger({ entries });
    const marked = markPositionsAndComputeRisk(
      lots,
      assetsWithMark,
      DEFAULT_PAPER_RISK_LIMITS,
      effectiveCapitalUsd,
      effectiveCapitalUsd,
      {
        totalFinancingUsd: interimSummary.netFinancingUsd,
        totalCorrectionsUsd: interimSummary.totalCorrectionsUsd,
      }
    );

    const matchingStatement: BrokerStatementSnapshot = {
      statementId: 'STMT-MATCH-01',
      adapterId: 'BINANCE_INST',
      asOfUtc: new Date(t0 + 8_000).toISOString(),
      reportedCashBalanceUsd: interimSummary.settledCashBalanceUsd,
      reportedRealizedPnlUsd: 2000,
      reportedUnrealizedPnlUsd: marked.snapshot.unrealizedPnlUsd,
      reportedFeesUsd: interimSummary.totalFeesUsd,
      reportedFinancingUsd: interimSummary.netFinancingUsd,
      reportedPositions: [{ symbol: 'BTC/USD', quantity: 1.0 }],
      confirmedExecutionIds: ['BE-1001', 'BE-1002', 'BE-1003'],
    };

    const reconMatch = reconcileAuflcgeThreeWay({
      entries,
      lots,
      positions: marked.positions,
      snapshot: marked.snapshot,
      externalStatement: matchingStatement,
      nowMs: t0 + 8_000,
    });
    expect(reconMatch.overallStatus).toBe('VERIFIED_MATCH');
    expect(reconMatch.completenessPct).toBe(100);
    expect(reconMatch.internalConservationValid).toBe(true);
    expect(reconMatch.summary.settledCashBalanceUsd + marked.snapshot.unrealizedPnlUsd).toBeCloseTo(
      marked.snapshot.equityUsd,
      2
    );

    // 7. Inject broker statement drift and verify runBrokerReconciliationSweep & AUFLCGE preserve exact drift
    const driftedStatement: BrokerStatementSnapshot = {
      ...matchingStatement,
      statementId: 'STMT-DRIFT-01',
      reportedCashBalanceUsd: interimSummary.settledCashBalanceUsd - 250,
      reportedPositions: [{ symbol: 'BTC/USD', quantity: 0.75 }],
      confirmedExecutionIds: ['BE-1001', 'BE-1002', 'BE-1003', 'BE-ORPHAN-99'],
    };
    const reconDrift = reconcileAuflcgeThreeWay({
      entries,
      lots,
      positions: marked.positions,
      snapshot: marked.snapshot,
      externalStatement: driftedStatement,
      nowMs: t0 + 9_000,
    });
    expect(reconDrift.overallStatus).toBe('VARIANCE_OPEN');
    expect(reconDrift.positionVariances[0]).toMatchObject({
      symbol: 'BTC/USD',
      omsQty: 1.0,
      brokerQty: 0.75,
      deltaQty: 0.25,
      status: 'OPEN',
    });
    expect(reconDrift.unmatchedBrokerExecutionIds).toEqual(['BE-ORPHAN-99']);

    const brokerSweep = runBrokerReconciliationSweep(
      marked.positions,
      createInitialBrokerAdapters(),
      [],
      new Date(t0 + 9_000).toISOString(),
      driftedStatement
    );
    expect(brokerSweep.items[0]).toMatchObject({
      symbol: 'BTC/USD',
      status: 'OPEN',
      deltaQty: 0.25,
    });
    const binanceAdapter = brokerSweep.reconciledAdapters.find((a) => a.adapterId === 'BINANCE_INST');
    expect(binanceAdapter?.sessionStatus).toBe('RECONCILING');
    expect(binanceAdapter?.uncertainSymbols).toContain('BTC/USD');

    // 8. Verify URA tax ledger includes financing swaps and corrections accurately
    const uraEntries = buildUraTaxLedgerFromFills({
      fills: [],
      positions: marked.positions,
      usdUgxRate: 3720,
      auflcgeEntries: entries,
    });
    const uraSummary = summarizeUraTaxLedger({ entries: uraEntries, usdUgxRate: 3720 });
    expect(uraSummary.totalFundingAndSwapUsd).toBeCloseTo(wedSwap.financingUsd, 2);
    expect(uraSummary.totalCommissionUsd).toBeCloseTo(interimSummary.totalFeesUsd, 2);

    // 9. Hash-chain tamper detection
    const tampered = entries.map((e, idx) =>
      idx === 3 ? { ...e, grossRealizedPnlUsd: e.grossRealizedPnlUsd + 5000 } : e
    );
    const chainCheck = verifyAuflcgeHashChain(tampered);
    expect(chainCheck.valid).toBe(false);
    expect(chainCheck.brokenAtEntryId).toBe(entries[3].entryId);
  });

  it('bootstraps pre-AUFLCGE states past 50 truncated fills with exact lot rollup reconciliation', () => {
    const fills: PaperFillRecord[] = Array.from({ length: 50 }, (_, idx) => ({
      fillId: `F-HIST-${idx + 1}`,
      orderId: `O-HIST-${idx + 1}`,
      symbol: 'BTC/USD',
      side: idx % 2 === 0 ? 'BUY' : 'SELL',
      type: 'MARKET',
      quantity: 0.1,
      executedPrice: 90_000,
      notionalUsd: 9_000,
      feeBps: 5,
      feeUsd: 4.5,
      slippageBps: 1,
      realizedPnlDeltaUsd: idx % 2 === 1 ? 100 : 0,
      venue: 'BINANCE_INST',
      executionMode: 'MANUAL',
      timestamp: new Date(Date.UTC(2026, 10, 1, 12, idx, 0)).toISOString(),
      occurredAtIso: new Date(Date.UTC(2026, 10, 1, 12, idx, 0)).toISOString(),
    }));
    // Lots hold +$500 extra realized PnL and +$25 extra fees from evicted fill #0 before ring buffer slice
    const lots: StoredPositionLot[] = [
      {
        symbol: 'BTC/USD',
        category: 'Crypto',
        quantity: 0,
        avgEntryPrice: 0,
        realizedPnlUsd: 25 * 100 + 500,
        totalFeesUsd: 50 * 4.5 + 25,
      },
    ];

    const bootstrapped = bootstrapAuflcgeEntriesFromLegacyState({
      initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
      lots,
      fills,
    });
    const { positions, snapshot } = markPositionsAndComputeRisk(
      lots,
      INITIAL_ASSETS,
      DEFAULT_PAPER_RISK_LIMITS,
      INITIAL_PAPER_CAPITAL_USD
    );
    const recon = reconcileAuflcgeThreeWay({
      entries: bootstrapped,
      lots,
      positions,
      snapshot,
    });
    expect(recon.overallStatus).toBe('VERIFIED_MATCH');
    expect(recon.summary.reconciliationAdjustmentsCount).toBe(1);
    expect(recon.summary.grossRealizedPnlUsd).toBe(3000);
    expect(recon.summary.totalFeesUsd).toBe(250);
  });
});
