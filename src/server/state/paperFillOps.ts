import type { MarketAsset, Order } from '../../types/atlas.ts';
import type { MarketStateSnapshot } from '../../domain/arateEngine.ts';
import { formatDualTimestamps } from '../../domain/mccTelemetry.ts';
import {
  type PaperFillRecord,
  type StoredPositionLot,
  applyFillToPositionLot,
} from '../../domain/paperTradingEngine.ts';
import {
  type AuflcgeLedgerEntry,
  appendAuflcgeEntry,
} from '../../domain/unifiedFinancialLedger.ts';
import { appendLedgerArchiveRecord } from '../services/ledgerArchiveService.ts';

export interface PaperFillOpsContext {
  stateFilePath?: string;
  paperTradingState: {
    lots: StoredPositionLot[];
    fills: PaperFillRecord[];
  };
  arateSnapshotsBySymbol: Record<string, MarketStateSnapshot | undefined>;
  getAuflcgeEntries: () => AuflcgeLedgerEntry[];
  setAuflcgeEntries: (next: AuflcgeLedgerEntry[]) => void;
  recordEventAndOutbox: (...args: any[]) => any;
  getCurrentFxUsdUgxRate: () => number;
}

export function createPaperFillOps(ctx: PaperFillOpsContext) {
  const {
    stateFilePath,
    paperTradingState,
    arateSnapshotsBySymbol,
    recordEventAndOutbox,
    getCurrentFxUsdUgxRate,
  } = ctx;

  function recordPaperFill(params: {
    orderId: string;
    asset: MarketAsset;
    side: 'BUY' | 'SELL';
    type: Order['type'];
    quantity: number;
    executedPrice: number;
    feeBps: number;
    feeUsd: number;
    slippageBps: number;
    venue: string;
    executionMode: Order['executionMode'];
    decisionId?: string;
    authorizationId?: string;
    correlationId?: string;
    strategyId?: string;
    regime?: string;
    stopPrice?: number;
    takeProfitPrice?: number;
    exitReason?: PaperFillRecord['exitReason'];
    realizedR?: number;
    otherFeesUsd?: number;
    brokerExecutionId?: string;
    brokerOrderId?: string;
    provenance?: 'PAPER_SIM' | 'BROKER_CONFIRMED';
    isPartialFill?: boolean;
    leavesQty?: number;
    actorId?: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }): PaperFillRecord {
    const existingIdx = paperTradingState.lots.findIndex((l) => l.symbol === params.asset.symbol);
    const existingLot = existingIdx >= 0 ? paperTradingState.lots[existingIdx] : undefined;
    const occurredMs =
      typeof params.occurredAtMs === 'number' && Number.isFinite(params.occurredAtMs)
        ? params.occurredAtMs
        : Date.now();
    const now = new Date(occurredMs);
    const nowIso = now.toISOString();
    const otherFeesUsd =
      typeof params.otherFeesUsd === 'number' && Number.isFinite(params.otherFeesUsd)
        ? Number(params.otherFeesUsd.toFixed(2))
        : 0;
    const totalLotFeeUsd = Number((params.feeUsd + otherFeesUsd).toFixed(2));

    const activeSnapshot = arateSnapshotsBySymbol[params.asset.symbol];
    const effectiveRegime = params.regime ?? activeSnapshot?.regime.current ?? existingLot?.regime;
    const effectiveStrategy = params.strategyId ?? existingLot?.strategyId;

    const { nextLot, realizedPnlDeltaUsd } = applyFillToPositionLot(existingLot, {
      symbol: params.asset.symbol,
      category: params.asset.category,
      side: params.side,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      feeUsd: totalLotFeeUsd,
      strategyId: effectiveStrategy,
      regime: effectiveRegime,
      stopPrice: params.stopPrice,
      takeProfitPrice: params.takeProfitPrice,
      occurredAtIso: nowIso,
    });

    if (existingIdx >= 0) {
      paperTradingState.lots[existingIdx] = nextLot;
    } else {
      paperTradingState.lots.push(nextLot);
    }

    let computedRealizedR = params.realizedR;
    if (
      computedRealizedR === undefined &&
      existingLot &&
      Math.abs(existingLot.quantity) > 1e-10 &&
      Math.abs(realizedPnlDeltaUsd) > 0 &&
      typeof existingLot.stopPrice === 'number' &&
      Math.abs(existingLot.avgEntryPrice - existingLot.stopPrice) > 1e-9
    ) {
      const unitSign = existingLot.quantity > 0 ? 1 : -1;
      const riskPerUnit = Math.abs(existingLot.avgEntryPrice - existingLot.stopPrice);
      computedRealizedR = Number(
        (((params.executedPrice - existingLot.avgEntryPrice) * unitSign) / riskPerUnit).toFixed(3)
      );
    }

    const notionalUsd = Number((params.quantity * params.executedPrice).toFixed(2));
    const fillRecord: PaperFillRecord = {
      fillId: `FILL-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 89 + 10)}`,
      orderId: params.orderId,
      symbol: params.asset.symbol,
      side: params.side,
      type: params.type,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      notionalUsd,
      feeBps: params.feeBps,
      feeUsd: params.feeUsd,
      slippageBps: params.slippageBps,
      realizedPnlDeltaUsd,
      venue: params.venue,
      executionMode: params.executionMode,
      timestamp: now.toLocaleTimeString(),
      occurredAtIso: nowIso,
      decisionId: params.decisionId,
      authorizationId: params.authorizationId,
      correlationId: params.correlationId,
      strategyId: effectiveStrategy,
      regime: effectiveRegime,
      stopPrice: params.stopPrice ?? existingLot?.stopPrice,
      takeProfitPrice: params.takeProfitPrice ?? existingLot?.takeProfitPrice,
      exitReason: params.exitReason,
      realizedR: computedRealizedR,
    };

    paperTradingState.fills = [fillRecord, ...paperTradingState.fills.slice(0, 49)];

    const fxRate = getCurrentFxUsdUgxRate();
    const slippageMemoUsd = Number(((notionalUsd * (params.slippageBps ?? 0)) / 10_000).toFixed(2));
    const auflcgeResult = appendAuflcgeEntry(ctx.getAuflcgeEntries(), {
      idempotencyKey: params.idempotencyKey ?? `AUF-FILL-${fillRecord.fillId}`,
      correlationId: params.correlationId ?? `CORR-${params.orderId}`,
      accountId: 'PAPER-CORE-01',
      entryType:
        params.provenance === 'BROKER_CONFIRMED'
          ? 'BROKER_CONFIRMED_FILL'
          : 'PAPER_EXECUTION_FILL',
      provenance: params.provenance ?? 'PAPER_SIM',
      symbol: params.asset.symbol,
      venue: params.venue,
      orderId: params.orderId,
      fillId: fillRecord.fillId,
      brokerExecutionId: params.brokerExecutionId,
      brokerOrderId: params.brokerOrderId,
      side: params.side,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      notionalUsd,
      isPartialFill: params.isPartialFill,
      leavesQty: params.leavesQty,
      grossRealizedPnlUsd: realizedPnlDeltaUsd,
      commissionUsd: params.feeUsd,
      otherFeesUsd,
      slippageMemoUsd,
      fxUsdUgxRate: fxRate,
      description: `${params.provenance === 'BROKER_CONFIRMED' ? 'Broker-confirmed' : 'Paper'} ${params.isPartialFill ? 'partial ' : ''}fill ${params.side} ${params.quantity} ${params.asset.symbol} @ ${params.executedPrice}`,
      actorId: params.actorId ?? (params.provenance === 'BROKER_CONFIRMED' ? params.venue : 'PAPER_OMS'),
      occurredAtMs: occurredMs,
    });
    ctx.setAuflcgeEntries(auflcgeResult.entries);

    recordEventAndOutbox(
      'FILL_RECORDED',
      'FILL',
      fillRecord.fillId,
      {
        orderId: params.orderId,
        symbol: params.asset.symbol,
        side: params.side,
        quantity: params.quantity,
        executedPrice: params.executedPrice,
        realizedPnlDeltaUsd,
        feeUsd: params.feeUsd,
        otherFeesUsd,
        brokerExecutionId: params.brokerExecutionId,
        isPartialFill: params.isPartialFill,
        auflcgeEntryId: auflcgeResult.entry.entryId,
        strategyId: effectiveStrategy,
        regime: effectiveRegime,
        exitReason: params.exitReason,
        authorizationId: params.authorizationId,
        decisionId: params.decisionId,
      },
      {
        sourceModule: 'OMS',
        correlationId: params.correlationId,
        canonicalSymbol: params.asset.symbol,
      }
    );
    const dualFill = formatDualTimestamps(occurredMs);
    appendLedgerArchiveRecord(
      {
        kind: 'FILL',
        recordedAtUtc: dualFill.utcIso,
        recordedAtEat: dualFill.eatIso,
        payload: { ...fillRecord, otherFeesUsd, brokerExecutionId: params.brokerExecutionId },
      },
      stateFilePath
    );
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dualFill.utcIso,
        recordedAtEat: dualFill.eatIso,
        payload: { ...auflcgeResult.entry },
      },
      stateFilePath
    );
    return fillRecord;
  }

  return { recordPaperFill };
}
