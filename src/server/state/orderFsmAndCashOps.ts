import type { MarketAsset } from '../../types/atlas.ts';
import { evaluateAutonomousApprovalDecision } from '../../domain/autonomousApprovalPolicy.ts';
import {
  type CashTransactionChannel,
  type CashTransactionCurrency,
  type CashTransactionRecord,
  type CashTransactionType,
  formatDualTimestamps,
  validateAndComputeCashTransaction,
} from '../../domain/mccTelemetry.ts';
import {
  type ExecutionOrderFsmRecord,
  type ExecutionOrderState12,
  createOrderFsmRecord,
  transitionOrderState,
} from '../../domain/orderLifecycleFsm.ts';
import {
  type AuflcgeLedgerEntry,
  appendAuflcgeEntry,
} from '../../domain/unifiedFinancialLedger.ts';
import { appendLedgerArchiveRecord } from '../services/ledgerArchiveService.ts';

export interface OrderFsmAndCashOpsContext {
  stateFilePath?: string;
  orderFsmMap: Map<string, ExecutionOrderFsmRecord>;
  paperTradingState: {
    initialCapitalUsd: number;
    dailyBaselineEquityUsd: number;
  };
  marketInfraState: {
    assets: MarketAsset[];
  };
  cashTransactions: CashTransactionRecord[];
  getAuflcgeEntries: () => AuflcgeLedgerEntry[];
  setAuflcgeEntries: (next: AuflcgeLedgerEntry[]) => void;
  appendServerAudit: (input: any) => any;
  recordEventAndOutbox: (...args: any[]) => any;
  syncPaperRiskToSystemState: () => any;
  getPaperPortfolioPayload: () => any;
  broadcastMarketMessage: (msg: any, scope?: 'PUBLIC' | 'AUTHENTICATED_PRIVATE') => void;
}

export function createOrderFsmAndCashOps(ctx: OrderFsmAndCashOpsContext) {
  const {
    stateFilePath,
    orderFsmMap,
    paperTradingState,
    marketInfraState,
    cashTransactions,
    appendServerAudit,
    recordEventAndOutbox,
    syncPaperRiskToSystemState,
    getPaperPortfolioPayload,
    broadcastMarketMessage,
  } = ctx;

  function initOrderFsm(params: {
    orderId: string;
    symbol: string;
    orderedQty: number;
    nowIso?: string;
  }): ExecutionOrderFsmRecord {
    const record = createOrderFsmRecord({
      orderId: params.orderId,
      symbol: params.symbol,
      orderedQty: params.orderedQty,
      nowIso: params.nowIso ?? new Date().toISOString(),
    });
    orderFsmMap.set(params.orderId, record);
    return record;
  }

  function advanceOrderFsm(
    orderId: string,
    nextState: ExecutionOrderState12,
    params: {
      reason: string;
      nowIso?: string;
      filledQty?: number;
      reconciledByVenueQuery?: boolean;
    }
  ) {
    const current = orderFsmMap.get(orderId);
    if (!current) {
      return {
        ok: false,
        record: undefined,
        errorCode: 'ORDER_FSM_NOT_FOUND' as const,
        error: `Order ${orderId} not registered in 12-state Order FSM.`,
      };
    }
    const res = transitionOrderState(current, nextState, {
      reason: params.reason,
      nowIso: params.nowIso ?? new Date().toISOString(),
      filledQty: params.filledQty,
      reconciledByVenueQuery: params.reconciledByVenueQuery,
    });
    if (res.ok) {
      orderFsmMap.set(orderId, res.record);
    }
    return res;
  }

  function isSymbolHaltedByUnknownOrder(symbol: string): boolean {
    for (const rec of orderFsmMap.values()) {
      if (rec.symbol === symbol && rec.haltNewOrdersForSymbol) {
        return true;
      }
    }
    return false;
  }

  function executeCashTransaction(params: {
    type: CashTransactionType;
    currency: CashTransactionCurrency;
    amount: number;
    channel?: CashTransactionChannel;
    actorId: string;
    actorRole: string;
    referenceNote?: string;
    idempotencyKey?: string;
    autonomousApproval?: boolean;
    requestOrigin?: string;
  }) {
    const cashFirewall = evaluateAutonomousApprovalDecision({
      actionDomain: params.type === 'DEPOSIT' ? 'CASH_DEPOSIT' : 'CASH_WITHDRAWAL',
      actorId: params.actorId,
      actorRole: params.actorRole,
      requestOrigin: params.requestOrigin,
      autonomousApproval: params.autonomousApproval,
    });
    if (!cashFirewall.allowed) {
      appendServerAudit({
        actor: `${params.actorRole} (${params.actorId})`,
        action: 'CASH_AUTONOMOUS_BLOCKED',
        details: `${cashFirewall.errorCode}: ${cashFirewall.reason}`,
        plane: 'P5_DATA_PLANE',
      });
      return {
        ok: false as const,
        statusCode: 403 as const,
        errorCode: cashFirewall.errorCode ?? 'CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL',
        reason: cashFirewall.reason,
        withdrawableUsd: undefined,
      };
    }

    const idempotencyKey =
      (params.idempotencyKey ?? '').trim() ||
      `CASH-${params.type}-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

    const existing = cashTransactions.find((tx) => tx.idempotencyKey === idempotencyKey);
    if (existing) {
      return {
        ok: true as const,
        deduplicated: true,
        transaction: existing,
        paperPortfolio: getPaperPortfolioPayload(),
      };
    }

    const ugxAsset = marketInfraState.assets.find((a) => a.symbol === 'USD/UGX');
    const fxUsdUgxRate = ugxAsset && ugxAsset.price > 100 ? ugxAsset.price : 3720;
    const { snapshot } = syncPaperRiskToSystemState();

    const validation = validateAndComputeCashTransaction({
      type: params.type,
      currency: params.currency,
      amount: params.amount,
      fxUsdUgxRate,
      initialCapitalUsd: paperTradingState.initialCapitalUsd,
      snapshot,
    });

    if (!validation.ok) {
      appendServerAudit({
        actor: `${params.actorRole} (${params.actorId})`,
        action: `CASH_${params.type}_REJECTED`,
        details: `${validation.errorCode}: ${validation.reason}`,
        plane: 'P5_DATA_PLANE',
      });
      return {
        ok: false as const,
        errorCode: validation.errorCode,
        reason: validation.reason,
        withdrawableUsd: validation.withdrawableUsd,
      };
    }

    const nowCashMs = Date.now();
    const dualNow = formatDualTimestamps(nowCashMs);
    const txId = `CASH-${params.type === 'DEPOSIT' ? 'DEP' : 'WDR'}-${nowCashMs.toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

    paperTradingState.initialCapitalUsd = validation.nextInitialCapitalUsd;
    paperTradingState.dailyBaselineEquityUsd +=
      params.type === 'DEPOSIT' ? validation.amountUsd : -validation.amountUsd;

    const record: CashTransactionRecord = {
      transactionId: txId,
      idempotencyKey,
      type: params.type,
      currency: params.currency,
      requestedAmount: params.amount,
      amountUsd: validation.amountUsd,
      amountUgx: validation.amountUgx,
      fxUsdUgxRate,
      channel: params.channel ?? 'BANK_WIRE',
      actorId: params.actorId,
      actorRole: params.actorRole,
      referenceNote:
        (params.referenceNote ?? '').trim() ||
        (params.type === 'DEPOSIT' ? 'Treasury cash deposit' : 'Treasury cash withdrawal'),
      balanceBeforeUsd: validation.balanceBeforeUsd,
      balanceAfterUsd: validation.balanceAfterUsd,
      withdrawableBeforeUsd: validation.withdrawableBeforeUsd,
      status: 'SETTLED',
      createdAtUtc: dualNow.utcIso,
      createdAtEat: dualNow.eatIso,
    };

    const corrId = `CORR-${txId}`;
    const cashAuflcge = appendAuflcgeEntry(ctx.getAuflcgeEntries(), {
      idempotencyKey: `AUF-CASH-${txId}`,
      correlationId: corrId,
      accountId: 'PAPER-CORE-01',
      entryType: params.type === 'DEPOSIT' ? 'DEPOSIT' : 'WITHDRAWAL',
      provenance: 'TREASURY',
      transactionId: txId,
      cashFlowUsd: params.type === 'DEPOSIT' ? validation.amountUsd : -validation.amountUsd,
      fxUsdUgxRate,
      description: `${params.type} $${validation.amountUsd.toFixed(2)} (${params.currency}) via ${record.channel}`,
      actorId: params.actorId,
      occurredAtMs: nowCashMs,
    });
    ctx.setAuflcgeEntries(cashAuflcge.entries);
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dualNow.utcIso,
        recordedAtEat: dualNow.eatIso,
        payload: { ...cashAuflcge.entry },
      },
      stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();

    cashTransactions.unshift(record);
    if (cashTransactions.length > 200) {
      cashTransactions.length = 200;
    }

    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        transactionId: txId,
        transactionType: params.type,
        currency: params.currency,
        amountUsd: validation.amountUsd,
        amountUgx: validation.amountUgx,
        balanceUsd: validation.balanceAfterUsd,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        producerComponent: 'CashTreasuryController',
        correlationId: corrId,
        actorId: params.actorId,
        accountId: 'PAPER-CORE-01',
      }
    );

    recordEventAndOutbox(
      'FinancialSnapshotUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        equityUsd: postPortfolio.snapshot.equityUsd,
        equityUgx: Math.round(postPortfolio.snapshot.equityUsd * fxUsdUgxRate),
        transactionId: txId,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        producerComponent: 'CashTreasuryController',
        correlationId: corrId,
        actorId: params.actorId,
        accountId: 'PAPER-CORE-01',
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: params.type === 'DEPOSIT' ? 'CASH_DEPOSIT_SETTLED' : 'CASH_WITHDRAWAL_SETTLED',
      details: `${txId} ${params.type} $${validation.amountUsd.toFixed(2)} (UGX ${validation.amountUgx.toLocaleString()}) via ${record.channel} · Balance $${validation.balanceBeforeUsd.toFixed(2)} -> $${validation.balanceAfterUsd.toFixed(2)}`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
        cashTransaction: record,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      transaction: record,
      auflcgeEntry: cashAuflcge.entry,
      paperPortfolio: postPortfolio,
    };
  }

  return {
    initOrderFsm,
    advanceOrderFsm,
    isSymbolHaltedByUnknownOrder,
    executeCashTransaction,
  };
}
