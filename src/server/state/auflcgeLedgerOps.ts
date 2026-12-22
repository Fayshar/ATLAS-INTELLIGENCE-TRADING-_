import {
  type BrokerAdapterId,
  resolveAdapterIdForSymbol,
  runBrokerReconciliationSweep,
} from '../../domain/brokerIntegration.ts';
import { formatDualTimestamps } from '../../domain/mccTelemetry.ts';
import {
  type AuflcgeCorrectionKind,
  type AuflcgeLedgerEntry,
  type AuflcgeReconciliationReport,
  type BrokerStatementSnapshot,
  appendAuflcgeEntry,
  bootstrapAuflcgeEntriesFromLegacyState,
  computeOvernightSwapPosting,
  createCorrectionReversalEntry,
  reconcileAuflcgeThreeWay,
  summarizeAuflcgeLedger,
} from '../../domain/unifiedFinancialLedger.ts';
import { appendLedgerArchiveRecord } from '../services/ledgerArchiveService.ts';

export interface AuflcgeLedgerOpsContext {
  stateFilePath: string;
  getAuflcgeEntries: () => AuflcgeLedgerEntry[];
  setAuflcgeEntries: (next: AuflcgeLedgerEntry[]) => void;
  getLatestBrokerStatement: () => BrokerStatementSnapshot | null;
  setLatestBrokerStatement: (next: BrokerStatementSnapshot | null) => void;
  reconciliationReports: AuflcgeReconciliationReport[];
  paperTradingState: any;
  brokerIntegrationState: any;
  marketInfraState: any;
  cashTransactions: any[];
  appendServerAudit: (input: any) => any;
  recordEventAndOutbox: (...args: any[]) => any;
  getCurrentFxUsdUgxRate: () => number;
  syncPaperRiskToSystemState: () => any;
  getPaperPortfolioPayload: () => any;
  getBrokerOverviewPayload: () => any;
  recordPaperFill: (...args: any[]) => any;
  broadcastMarketMessage: (msg: any, scope?: any) => void;
}

export function createAuflcgeLedgerOps(ctx: AuflcgeLedgerOpsContext) {
  const {
    reconciliationReports,
    paperTradingState,
    brokerIntegrationState,
    marketInfraState,
    cashTransactions,
    appendServerAudit,
    recordEventAndOutbox,
    getCurrentFxUsdUgxRate,
    syncPaperRiskToSystemState,
    getPaperPortfolioPayload,
    getBrokerOverviewPayload,
    recordPaperFill,
    broadcastMarketMessage,
  } = ctx;
  const options = { stateFilePath: ctx.stateFilePath };

  function getAuflcgeStatePayload() {
    const { positions, snapshot } = syncPaperRiskToSystemState();
    const fx = getCurrentFxUsdUgxRate();
    const summary = summarizeAuflcgeLedger({
      entries: ctx.getAuflcgeEntries(),
      unrealizedMtmUsd: snapshot.unrealizedPnlUsd,
      fxUsdUgxRate: fx,
    });
    const reconciliation = reconcileAuflcgeThreeWay({
      entries: ctx.getAuflcgeEntries(),
      lots: paperTradingState.lots,
      positions,
      snapshot,
      externalStatement: ctx.getLatestBrokerStatement(),
    });
    return {
      summary,
      reconciliation,
      entries: [...ctx.getAuflcgeEntries()].reverse(),
      latestStatement: ctx.getLatestBrokerStatement(),
      recentReports: reconciliationReports.slice(0, 10),
    };
  }

  function recordBrokerConfirmedExecution(params: {
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    executedPrice: number;
    adapterId?: BrokerAdapterId;
    brokerExecutionId: string;
    brokerOrderId?: string;
    orderId?: string;
    feeUsd: number;
    otherFeesUsd?: number;
    slippageBps?: number;
    isPartialFill?: boolean;
    leavesQty?: number;
    strategyId?: string;
    actorId: string;
    actorRole: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }) {
    const idemp =
      (params.idempotencyKey ?? '').trim() || `BRK-EXEC-${params.brokerExecutionId}`;
    const existingByKey = ctx.getAuflcgeEntries().find(
      (e) =>
        e.idempotencyKey === `AUF-EXEC-${idemp}` ||
        e.brokerExecutionId === params.brokerExecutionId
    );
    if (existingByKey) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: existingByKey,
        fill: paperTradingState.fills.find((f: any) => f.fillId === existingByKey.fillId) ?? null,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    const asset = marketInfraState.assets.find((a: any) => a.symbol.toUpperCase() === params.symbol.trim().toUpperCase()
    );
    if (!asset) {
      return {
        ok: false as const,
        statusCode: 404 as const,
        errorCode: 'ASSET_NOT_FOUND',
        reason: `Instrument ${params.symbol} not registered in canonical market infrastructure.`,
      };
    }

    const adapterId = params.adapterId ?? resolveAdapterIdForSymbol(asset.symbol);
    const orderId = params.orderId?.trim() || params.brokerOrderId?.trim() || `BRK-ORD-${params.brokerExecutionId}`;
    const notionalUsd = Number((params.quantity * params.executedPrice).toFixed(2));
    const feeBps = notionalUsd > 0 ? Number(((params.feeUsd / notionalUsd) * 10_000).toFixed(4)) : 0;
    const corrId = `CORR-${params.brokerExecutionId}`;

    const fill = recordPaperFill({
      orderId,
      asset,
      side: params.side,
      type: 'LIMIT',
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      feeBps,
      feeUsd: Number(params.feeUsd.toFixed(2)),
      otherFeesUsd: params.otherFeesUsd ?? 0,
      slippageBps: params.slippageBps ?? 0,
      venue: adapterId,
      executionMode: 'ASSISTED',
      correlationId: corrId,
      strategyId: params.strategyId ?? 'BROKER_EXECUTION_CONFIRMED',
      brokerExecutionId: params.brokerExecutionId,
      brokerOrderId: params.brokerOrderId ?? orderId,
      provenance: 'BROKER_CONFIRMED',
      isPartialFill: params.isPartialFill,
      leavesQty: params.leavesQty,
      actorId: params.actorId,
      idempotencyKey: `AUF-EXEC-${idemp}`,
      occurredAtMs: params.occurredAtMs,
    });

    const entry = ctx.getAuflcgeEntries()[ctx.getAuflcgeEntries().length - 1];
    const postPortfolio = getPaperPortfolioPayload();

    recordEventAndOutbox(
      params.isPartialFill ? 'OrderPartiallyFilled' : 'OrderFilled',
      'ORDER',
      orderId,
      {
        orderId,
        brokerExecutionId: params.brokerExecutionId,
        symbol: asset.symbol,
        executedPrice: params.executedPrice,
        filledQuantity: params.quantity,
        leavesQty: params.leavesQty ?? 0,
      },
      {
        sourceModule: 'EXECUTION_GATEWAY',
        producerComponent: 'BrokerExecutionIngestor',
        correlationId: corrId,
        actorId: params.actorId,
        canonicalSymbol: asset.symbol,
      }
    );

    if (Math.abs(fill.realizedPnlDeltaUsd) > 1e-6) {
      recordEventAndOutbox(
        'RealizedPnlUpdated',
        'TREASURY_ACCOUNT',
        'PAPER-CORE-01',
        {
          realizedPnlUsd: postPortfolio.snapshot.realizedPnlUsd,
          deltaUsd: fill.realizedPnlDeltaUsd,
          symbol: asset.symbol,
        },
        {
          sourceModule: 'PERFORMANCE_ATTRIBUTION',
          correlationId: corrId,
          canonicalSymbol: asset.symbol,
        }
      );
    }

    recordEventAndOutbox(
      'TradingCostRecorded',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        feeUsd: Number((params.feeUsd + (params.otherFeesUsd ?? 0)).toFixed(2)),
        slippageUsd: entry.slippageMemoUsd,
        symbol: asset.symbol,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        canonicalSymbol: asset.symbol,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'BROKER_EXECUTION_CONFIRMED',
      details: `${entry.entryId} ${params.brokerExecutionId}: ${params.side} ${params.quantity} ${asset.symbol} @ $${params.executedPrice} (${adapterId}, fees=$${(params.feeUsd + (params.otherFeesUsd ?? 0)).toFixed(2)}, realized=$${fill.realizedPnlDeltaUsd.toFixed(2)})`,
      plane: 'P4_EXECUTION',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry,
      fill,
      portfolio: postPortfolio,
    };
  }

  function recordFinancingSwapPosting(params: {
    symbol: string;
    financingUsd?: number;
    annualFinancingRatePct?: number;
    daysHeld?: number;
    forceTripleSwap?: boolean;
    venue?: string;
    description?: string;
    actorId: string;
    actorRole: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }) {
    const idemp =
      (params.idempotencyKey ?? '').trim() ||
      `FIN-${params.symbol.replace(/[^A-Z0-9]/gi, '')}-${Date.now().toString(36).toUpperCase()}`;
    const existing = ctx.getAuflcgeEntries().find((e) => e.idempotencyKey === `AUF-FIN-${idemp}`);
    if (existing) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: existing,
        swapCalculation: null,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    const asset = marketInfraState.assets.find((a: any) => a.symbol.toUpperCase() === params.symbol.trim().toUpperCase()
    );
    const { positions } = syncPaperRiskToSystemState();
    const pos = positions.find((p: any) => p.symbol.toUpperCase() === params.symbol.trim().toUpperCase());
    const tsMs =
      typeof params.occurredAtMs === 'number' && Number.isFinite(params.occurredAtMs)
        ? params.occurredAtMs
        : Date.now();
    const dual = formatDualTimestamps(tsMs);

    let financingUsd =
      typeof params.financingUsd === 'number' && Number.isFinite(params.financingUsd)
        ? Number(params.financingUsd.toFixed(2))
        : 0;
    let swapCalculation: ReturnType<typeof computeOvernightSwapPosting> | null = null;

    if (typeof params.annualFinancingRatePct === 'number' && Number.isFinite(params.annualFinancingRatePct)) {
      const qty = pos ? Math.abs(pos.quantity) : 1;
      const markPrice = pos?.markPrice ?? asset?.price ?? 1;
      swapCalculation = computeOvernightSwapPosting({
        symbol: asset?.symbol ?? params.symbol,
        assetClass: asset?.category ?? pos?.category ?? 'FOREX',
        quantity: qty,
        markPrice,
        annualFinancingRatePct: params.annualFinancingRatePct,
        daysHeld: params.daysHeld ?? 1,
        utcMs: tsMs,
        forceTripleSwap: params.forceTripleSwap,
      });
      if (params.financingUsd === undefined) {
        financingUsd = swapCalculation.financingUsd;
      }
    }

    const fxRate = getCurrentFxUsdUgxRate();
    const corrId = `CORR-${idemp}`;
    const appended = appendAuflcgeEntry(ctx.getAuflcgeEntries(), {
      idempotencyKey: `AUF-FIN-${idemp}`,
      correlationId: corrId,
      accountId: 'PAPER-CORE-01',
      entryType: 'FINANCING_SWAP',
      provenance: 'FINANCING_ENGINE',
      symbol: asset?.symbol ?? params.symbol,
      venue: params.venue ?? resolveAdapterIdForSymbol(asset?.symbol ?? params.symbol),
      notionalUsd: swapCalculation?.notionalUsd,
      financingUsd,
      fxUsdUgxRate: fxRate,
      swapMultiplier: swapCalculation?.multiplier,
      swapRateBps: swapCalculation?.dailyRateBps,
      description:
        (params.description ?? '').trim() ||
        `Overnight swap/carry ${asset?.symbol ?? params.symbol} (x${swapCalculation?.multiplier ?? 1}): $${financingUsd.toFixed(2)}`,
      actorId: params.actorId,
      occurredAtMs: tsMs,
    });
    ctx.setAuflcgeEntries(appended.entries);

    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...appended.entry },
      },
      options.stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();
    recordEventAndOutbox(
      'TradingCostRecorded',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        feeUsd: 0,
        slippageUsd: 0,
        fundingUsd: Number((-financingUsd).toFixed(2)),
        financingUsd,
        symbol: asset?.symbol ?? params.symbol,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        actorId: params.actorId,
        canonicalSymbol: asset?.symbol ?? params.symbol,
      }
    );
    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        balanceUsd: postPortfolio.snapshot.cashBalanceUsd,
        financingUsd,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        actorId: params.actorId,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'FINANCING_SWAP_POSTED',
      details: `${appended.entry.entryId} ${asset?.symbol ?? params.symbol}: financing=$${financingUsd.toFixed(2)} (multiplier=${swapCalculation?.multiplier ?? 1})`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry: appended.entry,
      swapCalculation,
      portfolio: postPortfolio,
    };
  }

  function recordLedgerCorrectionReversal(params: {
    supersedesEntryId: string;
    correctionKind: AuflcgeCorrectionKind;
    reason: string;
    actorId: string;
    actorRole: string;
    idempotencyKey: string;
    grossRealizedPnlDeltaUsd?: number;
    commissionDeltaUsd?: number;
    otherFeesDeltaUsd?: number;
    financingDeltaUsd?: number;
    correctionDeltaUsd?: number;
    occurredAtMs?: number;
  }) {
    const fx = getCurrentFxUsdUgxRate();
    const res = createCorrectionReversalEntry(ctx.getAuflcgeEntries(), {
      supersedesEntryId: params.supersedesEntryId,
      correctionKind: params.correctionKind,
      reason: params.reason,
      actorId: params.actorId,
      idempotencyKey: params.idempotencyKey,
      grossRealizedPnlDeltaUsd: params.grossRealizedPnlDeltaUsd,
      commissionDeltaUsd: params.commissionDeltaUsd,
      otherFeesDeltaUsd: params.otherFeesDeltaUsd,
      financingDeltaUsd: params.financingDeltaUsd,
      correctionDeltaUsd: params.correctionDeltaUsd,
      fxUsdUgxRate: fx,
      occurredAtMs: params.occurredAtMs,
    });

    if (!res.ok) {
      return {
        ok: false as const,
        statusCode: res.error === 'TARGET_ENTRY_NOT_FOUND' ? (404 as const) : (400 as const),
        errorCode: res.error,
        reason: res.reason,
      };
    }

    if (res.deduplicated) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: res.entry,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    ctx.setAuflcgeEntries(res.entries);
    // Conserve lot-to-journal alignment if realized P&L or fees were reversed/amended
    const feeDelta = Number((res.entry.commissionUsd + res.entry.otherFeesUsd).toFixed(2));
    const realizedDelta = Number(res.entry.grossRealizedPnlUsd.toFixed(2));
    if (Math.abs(feeDelta) > 0 || Math.abs(realizedDelta) > 0) {
      const sym = res.entry.symbol ?? 'PORTFOLIO';
      const lotIdx = paperTradingState.lots.findIndex(
        (l: any) => l.symbol.toUpperCase() === sym.toUpperCase()
      );
      if (lotIdx >= 0) {
        paperTradingState.lots[lotIdx] = {
          ...paperTradingState.lots[lotIdx],
          realizedPnlUsd: Number(
            (paperTradingState.lots[lotIdx].realizedPnlUsd + realizedDelta).toFixed(2)
          ),
          totalFeesUsd: Number(
            (paperTradingState.lots[lotIdx].totalFeesUsd + feeDelta).toFixed(2)
          ),
        };
      } else {
        const assetMatch = marketInfraState.assets.find((a: any) => a.symbol.toUpperCase() === sym.toUpperCase()
        );
        paperTradingState.lots.push({
          symbol: sym,
          category: assetMatch?.category ?? 'Forex',
          quantity: 0,
          avgEntryPrice: 0,
          realizedPnlUsd: realizedDelta,
          totalFeesUsd: feeDelta,
        });
      }
    }

    const dual = formatDualTimestamps(Date.parse(res.entry.occurredAtUtc) || Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...res.entry },
      },
      options.stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();
    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        balanceUsd: postPortfolio.snapshot.cashBalanceUsd,
        correctionEntryId: res.entry.entryId,
        supersedesEntryId: res.entry.supersedesEntryId,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: res.entry.correlationId,
        actorId: params.actorId,
        canonicalSymbol: res.entry.symbol,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'AUFLCGE_CORRECTION_REVERSAL_POSTED',
      details: `${res.entry.entryId} [${params.correctionKind}] supersedes ${params.supersedesEntryId} (${params.reason}) -> netCashImpact=$${res.entry.netCashImpactUsd.toFixed(2)}`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry: res.entry,
      portfolio: postPortfolio,
    };
  }

  function runFullFinancialReconciliation(params: {
    externalStatement?: BrokerStatementSnapshot | null;
    actorId: string;
    actorRole: string;
  }) {
    if (params.externalStatement !== undefined) {
      ctx.setLatestBrokerStatement(params.externalStatement);
    }
    const { positions, snapshot } = syncPaperRiskToSystemState();
    const nowIso = new Date().toISOString();
    const sweep = runBrokerReconciliationSweep(
      positions,
      brokerIntegrationState.adapters,
      brokerIntegrationState.reconciliations,
      nowIso,
      ctx.getLatestBrokerStatement()
    );
    brokerIntegrationState.adapters = sweep.reconciledAdapters;
    brokerIntegrationState.reconciliations = sweep.items;

    const report = reconcileAuflcgeThreeWay({
      entries: ctx.getAuflcgeEntries(),
      lots: paperTradingState.lots,
      positions,
      snapshot,
      externalStatement: ctx.getLatestBrokerStatement(),
    });
    reconciliationReports.unshift(report);
    if (reconciliationReports.length > 30) {
      reconciliationReports.length = 30;
    }

    const dual = formatDualTimestamps(Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'RECONCILIATION_SNAPSHOT',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...report },
      },
      options.stateFilePath
    );

    recordEventAndOutbox('RECONCILIATION_COMPLETED', 'BROKER_RECONCILIATION', report.reconciliationId, {
      reconciliationId: report.reconciliationId,
      overallStatus: report.overallStatus,
      openDriftCount: report.openDriftCount,
      completenessPct: report.completenessPct,
      actor: params.actorId,
    });
    recordEventAndOutbox('ReconciliationCompleted', 'FINANCIAL_LEDGER', report.reconciliationId, {
      openDriftCount: report.openDriftCount,
      completenessPct: report.completenessPct,
      overallStatus: report.overallStatus,
    });
    if (report.overallStatus === 'VARIANCE_OPEN') {
      recordEventAndOutbox(
        'FinancialDataQualityWarning',
        'FINANCIAL_LEDGER',
        report.reconciliationId,
        {
          warning: `AUFLCGE 3-way reconciliation variance open (${report.openDriftCount} failed check/position drift item(s))`,
          openDriftCount: report.openDriftCount,
        },
        { severity: 'WARNING' }
      );
    }

    const auditRecord = appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'AUFLCGE_THREE_WAY_RECONCILIATION',
      details: `${report.reconciliationId}: status=${report.overallStatus}, completeness=${report.completenessPct}%, openDrift=${report.openDriftCount}${report.statementId ? `, stmt=${report.statementId}` : ''}`,
      plane: 'P4_EXECUTION',
    });

    const brokers = getBrokerOverviewPayload();
    broadcastMarketMessage(
      {
        type: 'BROKER_STATE_UPDATE',
        ...brokers,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      report,
      sweep,
      brokers,
      auditRecord,
    };
  }

  function resetAuflcgeLedgerForPaperReset(actorId: string) {
    ctx.setLatestBrokerStatement(null);
    reconciliationReports.length = 0;
    const __bootstrappedEntries = bootstrapAuflcgeEntriesFromLegacyState({
      initialCapitalUsd: paperTradingState.initialCapitalUsd,
      lots: paperTradingState.lots,
      fills: paperTradingState.fills,
      cashTransactions: [],
      fxUsdUgxRate: getCurrentFxUsdUgxRate(),
    });
    ctx.setAuflcgeEntries(__bootstrappedEntries);
    const dual = formatDualTimestamps(Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { event: 'PAPER_RESET_BASELINE', actorId, entriesCount: ctx.getAuflcgeEntries().length },
      },
      options.stateFilePath
    );
  }

  return {
    getAuflcgeStatePayload,
    recordBrokerConfirmedExecution,
    recordFinancingSwapPosting,
    recordLedgerCorrectionReversal,
    runFullFinancialReconciliation,
    resetAuflcgeLedgerForPaperReset,
  };
}
