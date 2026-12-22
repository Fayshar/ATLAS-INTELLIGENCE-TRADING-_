import express from 'express';
import { BROKER_ADAPTER_PROFILES, type BrokerAdapterId } from '../../domain/brokerIntegration.ts';
import type {
  AuflcgeCorrectionKind,
  BrokerStatementSnapshot,
} from '../../domain/unifiedFinancialLedger.ts';
import { readLedgerArchiveSummary } from '../services/ledgerArchiveService.ts';
import { reconcileEquityDelta } from '../../domain/stateConsistencyInvariants.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

const VALID_CORRECTION_KINDS: readonly AuflcgeCorrectionKind[] = [
  'FILL_BUST',
  'PRICE_AMENDMENT',
  'FEE_REBATE_OR_ADJUSTMENT',
  'FINANCING_ADJUSTMENT',
  'PNL_CORRECTION',
];

function validateExternalStatement(raw: unknown):
  | { ok: true; statement: BrokerStatementSnapshot }
  | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: 'externalStatement must be a JSON object.' };
  }
  const s = raw as Record<string, unknown>;
  const statementId = typeof s.statementId === 'string' ? s.statementId.trim() : '';
  const adapterId = typeof s.adapterId === 'string' ? s.adapterId.trim() : '';
  const asOfUtc = typeof s.asOfUtc === 'string' ? s.asOfUtc.trim() : new Date().toISOString();
  if (!statementId) {
    return { ok: false, reason: 'externalStatement.statementId is required.' };
  }
  if (!adapterId) {
    return { ok: false, reason: 'externalStatement.adapterId is required.' };
  }
  const reportedCashBalanceUsd = Number(s.reportedCashBalanceUsd);
  const reportedRealizedPnlUsd = Number(s.reportedRealizedPnlUsd ?? 0);
  const reportedUnrealizedPnlUsd = Number(s.reportedUnrealizedPnlUsd ?? 0);
  const reportedFeesUsd = Number(s.reportedFeesUsd ?? 0);
  const reportedFinancingUsd = Number(s.reportedFinancingUsd ?? 0);
  if (
    !Number.isFinite(reportedCashBalanceUsd) ||
    !Number.isFinite(reportedRealizedPnlUsd) ||
    !Number.isFinite(reportedUnrealizedPnlUsd) ||
    !Number.isFinite(reportedFeesUsd) ||
    !Number.isFinite(reportedFinancingUsd)
  ) {
    return {
      ok: false,
      reason: 'externalStatement cash, PnL, fees, and financing balances must be finite numbers.',
    };
  }
  if (!Array.isArray(s.reportedPositions)) {
    return { ok: false, reason: 'externalStatement.reportedPositions must be an array.' };
  }
  const reportedPositions: BrokerStatementSnapshot['reportedPositions'] = [];
  for (const pos of s.reportedPositions) {
    if (!pos || typeof pos !== 'object') {
      return { ok: false, reason: 'Each reportedPosition must be an object.' };
    }
    const p = pos as Record<string, unknown>;
    const sym = typeof p.symbol === 'string' ? p.symbol.trim() : '';
    const qty = Number(p.quantity);
    if (!sym || !Number.isFinite(qty)) {
      return {
        ok: false,
        reason: 'Each reportedPosition requires a non-empty symbol and finite quantity.',
      };
    }
    reportedPositions.push({
      symbol: sym,
      quantity: qty,
      avgEntryPrice:
        typeof p.avgEntryPrice === 'number' && Number.isFinite(p.avgEntryPrice)
          ? p.avgEntryPrice
          : undefined,
    });
  }
  const confirmedExecutionIds = Array.isArray(s.confirmedExecutionIds)
    ? s.confirmedExecutionIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  return {
    ok: true,
    statement: {
      statementId,
      adapterId,
      asOfUtc,
      reportedCashBalanceUsd,
      reportedRealizedPnlUsd,
      reportedUnrealizedPnlUsd,
      reportedFeesUsd,
      reportedFinancingUsd,
      reportedPositions,
      confirmedExecutionIds,
    },
  };
}

export function registerFinancialLedgerRoutes(
  app: express.Express,
  runtime: AtlasRuntime
): void {
  app.get(
    '/api/ledger/auflcge',
    runtime.requirePermission('PORTFOLIO_READ') as express.RequestHandler,
    (req, res) => {
      const limitRaw = Number(req.query.limit ?? 250);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(1000, Math.round(limitRaw))) : 250;
      const state = runtime.getAuflcgeStatePayload();
      return res.json({
        success: true,
        summary: state.summary,
        reconciliation: state.reconciliation,
        completenessPct: state.reconciliation.completenessPct,
        latestStatement: state.latestStatement,
        recentReports: state.recentReports,
        totalEntries: state.entries.length,
        entries: state.entries.slice(0, limit),
      });
    }
  );

  app.post(
    '/api/ledger/executions/confirm',
    runtime.requirePermission('ORDER_EXECUTE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim() : '';
      const rawSide = typeof body.side === 'string' ? body.side.trim().toUpperCase() : '';
      const side = rawSide === 'BUY' || rawSide === 'SELL' ? rawSide : null;
      const quantity = Number(body.quantity);
      const executedPrice = Number(body.executedPrice);
      const brokerExecutionId =
        typeof body.brokerExecutionId === 'string' ? body.brokerExecutionId.trim() : '';
      const feeUsd = body.feeUsd !== undefined ? Number(body.feeUsd) : 0;
      const otherFeesUsd = body.otherFeesUsd !== undefined ? Number(body.otherFeesUsd) : 0;
      const slippageBps = body.slippageBps !== undefined ? Number(body.slippageBps) : 0;

      if (!symbol || !side || !brokerExecutionId) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_EXECUTION_CONFIRMATION',
          reason: 'symbol, side (BUY/SELL), and brokerExecutionId are required.',
        });
      }
      if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(executedPrice) || executedPrice <= 0) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_EXECUTION_PRICE_OR_QTY',
          reason: 'quantity and executedPrice must be positive finite numbers.',
        });
      }
      if (
        !Number.isFinite(feeUsd) ||
        feeUsd < 0 ||
        !Number.isFinite(otherFeesUsd) ||
        otherFeesUsd < 0 ||
        !Number.isFinite(slippageBps) ||
        slippageBps < 0
      ) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_EXECUTION_COSTS',
          reason: 'feeUsd, otherFeesUsd, and slippageBps must be non-negative finite numbers.',
        });
      }

      let adapterId: BrokerAdapterId | undefined;
      if (typeof body.adapterId === 'string' && body.adapterId.trim()) {
        const candidate = body.adapterId.trim().toUpperCase() as BrokerAdapterId;
        if (!(candidate in BROKER_ADAPTER_PROFILES)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_ADAPTER_ID',
            reason: `Unknown broker adapter '${candidate}'.`,
          });
        }
        adapterId = candidate;
      }

      const leavesQty =
        body.leavesQty !== undefined && Number.isFinite(Number(body.leavesQty))
          ? Math.max(0, Number(body.leavesQty))
          : undefined;
      const occurredAtMs =
        typeof body.occurredAtMs === 'number' && Number.isFinite(body.occurredAtMs)
          ? body.occurredAtMs
          : undefined;

      const outcome = runtime.recordBrokerConfirmedExecution({
        symbol,
        side,
        quantity,
        executedPrice,
        adapterId,
        brokerExecutionId,
        brokerOrderId: typeof body.brokerOrderId === 'string' ? body.brokerOrderId.trim() : undefined,
        orderId: typeof body.orderId === 'string' ? body.orderId.trim() : undefined,
        feeUsd,
        otherFeesUsd,
        slippageBps,
        isPartialFill: Boolean(body.isPartialFill),
        leavesQty,
        strategyId: typeof body.strategyId === 'string' ? body.strategyId.trim() : undefined,
        actorId: principal.email,
        actorRole: principal.role,
        idempotencyKey:
          typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
            ? body.idempotencyKey.trim()
            : undefined,
        occurredAtMs,
      });

      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }

      const auflcge = runtime.getAuflcgeStatePayload();
      return res.json({
        success: true,
        deduplicated: outcome.deduplicated,
        entry: outcome.entry,
        fill: outcome.fill,
        portfolio: outcome.portfolio,
        summary: auflcge.summary,
        reconciliation: auflcge.reconciliation,
      });
    }
  );

  app.post(
    '/api/ledger/financing',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const allowedRoles: readonly string[] = [
        'OWNER',
        'MASTER_ADMIN',
        'ADMIN',
        'TRADER',
        'RISK_OFFICER',
      ];
      if (!allowedRoles.includes(principal.role)) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: `Role ${principal.roleLabel} cannot post overnight financing or swap carry.`,
        });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim() : '';
      const hasDirectFinancing = body.financingUsd !== undefined;
      const hasAnnualRate = body.annualFinancingRatePct !== undefined;
      const financingUsd = hasDirectFinancing ? Number(body.financingUsd) : undefined;
      const annualFinancingRatePct = hasAnnualRate ? Number(body.annualFinancingRatePct) : undefined;

      if (!symbol) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_FINANCING_SYMBOL',
          reason: 'symbol is required to post overnight financing / swap carry.',
        });
      }
      if (!hasDirectFinancing && !hasAnnualRate) {
        return res.status(400).json({
          success: false,
          error: 'FINANCING_AMOUNT_OR_RATE_REQUIRED',
          reason: 'Provide either explicit financingUsd or annualFinancingRatePct.',
        });
      }
      if (financingUsd !== undefined && !Number.isFinite(financingUsd)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_FINANCING_AMOUNT',
          reason: 'financingUsd must be a finite number.',
        });
      }
      if (annualFinancingRatePct !== undefined && !Number.isFinite(annualFinancingRatePct)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_FINANCING_RATE',
          reason: 'annualFinancingRatePct must be a finite number.',
        });
      }

      const daysHeld =
        body.daysHeld !== undefined && Number.isFinite(Number(body.daysHeld))
          ? Math.max(1, Math.round(Number(body.daysHeld)))
          : undefined;
      const occurredAtMs =
        typeof body.occurredAtMs === 'number' && Number.isFinite(body.occurredAtMs)
          ? body.occurredAtMs
          : undefined;

      const outcome = runtime.recordFinancingSwapPosting({
        symbol,
        financingUsd,
        annualFinancingRatePct,
        daysHeld,
        forceTripleSwap: body.forceTripleSwap === true,
        venue: typeof body.venue === 'string' ? body.venue.trim() : undefined,
        description: typeof body.description === 'string' ? body.description.slice(0, 180) : undefined,
        actorId: principal.email,
        actorRole: principal.role,
        idempotencyKey:
          typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
            ? body.idempotencyKey.trim()
            : undefined,
        occurredAtMs,
      });

      const auflcge = runtime.getAuflcgeStatePayload();
      return res.json({
        success: true,
        deduplicated: outcome.deduplicated,
        entry: outcome.entry,
        swapCalculation: outcome.swapCalculation,
        portfolio: outcome.portfolio,
        summary: auflcge.summary,
        reconciliation: auflcge.reconciliation,
      });
    }
  );

  app.post(
    '/api/ledger/corrections',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const allowedGovernanceRoles: readonly string[] = [
        'OWNER',
        'MASTER_ADMIN',
        'ADMIN',
        'RISK_OFFICER',
      ];
      if (!allowedGovernanceRoles.includes(principal.role)) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN_ROLE',
          reason: `Role ${principal.roleLabel} is not authorized to post immutable ledger corrections/reversals.`,
        });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const supersedesEntryId =
        typeof body.supersedesEntryId === 'string' ? body.supersedesEntryId.trim() : '';
      const correctionKindRaw =
        typeof body.correctionKind === 'string' ? body.correctionKind.trim().toUpperCase() : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
          ? body.idempotencyKey.trim()
          : '';

      if (!supersedesEntryId || !idempotencyKey) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_CORRECTION_REQUEST',
          reason: 'supersedesEntryId and idempotencyKey are required.',
        });
      }
      if (!VALID_CORRECTION_KINDS.includes(correctionKindRaw as AuflcgeCorrectionKind)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_CORRECTION_KIND',
          reason: `correctionKind must be one of: ${VALID_CORRECTION_KINDS.join(', ')}.`,
        });
      }

      const parseOptionalDelta = (val: unknown): number | undefined | null => {
        if (val === undefined) return undefined;
        const n = Number(val);
        return Number.isFinite(n) ? n : null;
      };
      const grossRealizedPnlDeltaUsd = parseOptionalDelta(body.grossRealizedPnlDeltaUsd);
      const commissionDeltaUsd = parseOptionalDelta(body.commissionDeltaUsd);
      const otherFeesDeltaUsd = parseOptionalDelta(body.otherFeesDeltaUsd);
      const financingDeltaUsd = parseOptionalDelta(body.financingDeltaUsd);
      const correctionDeltaUsd = parseOptionalDelta(body.correctionDeltaUsd);

      if (
        grossRealizedPnlDeltaUsd === null ||
        commissionDeltaUsd === null ||
        otherFeesDeltaUsd === null ||
        financingDeltaUsd === null ||
        correctionDeltaUsd === null
      ) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_CORRECTION_DELTA',
          reason: 'All correction numeric deltas must be finite numbers.',
        });
      }

      const outcome = runtime.recordLedgerCorrectionReversal({
        supersedesEntryId,
        correctionKind: correctionKindRaw as AuflcgeCorrectionKind,
        reason,
        actorId: principal.email,
        actorRole: principal.role,
        idempotencyKey,
        grossRealizedPnlDeltaUsd,
        commissionDeltaUsd,
        otherFeesDeltaUsd,
        financingDeltaUsd,
        correctionDeltaUsd,
      });

      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          success: false,
          error: outcome.errorCode,
          reason: outcome.reason,
        });
      }

      const auflcge = runtime.getAuflcgeStatePayload();
      return res.json({
        success: true,
        deduplicated: outcome.deduplicated,
        entry: outcome.entry,
        portfolio: outcome.portfolio,
        summary: auflcge.summary,
        reconciliation: auflcge.reconciliation,
      });
    }
  );

  app.post(
    '/api/ledger/reconcile',
    runtime.requirePermission('BROKER_RECONCILE') as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      let externalStatement: BrokerStatementSnapshot | null | undefined;
      if (body.externalStatement === null) {
        externalStatement = null;
      } else if (body.externalStatement !== undefined) {
        const check = validateExternalStatement(body.externalStatement);
        if (!check.ok) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_EXTERNAL_STATEMENT',
            reason: check.reason,
          });
        }
        externalStatement = check.statement;
      }

      const outcome = runtime.runFullFinancialReconciliation({
        externalStatement,
        actorId: principal.email,
        actorRole: principal.role,
      });

      const portfolio = runtime.getPaperPortfolioPayload();
      const equityDeltaUsd = Number(
        (portfolio.snapshot.equityUsd - runtime.paperTradingState.initialCapitalUsd).toFixed(2)
      );
      const totalFeesUsd = portfolio.snapshot.totalFeesUsd;
      let pnlAncestry: {
        reconciled: boolean;
        explainedUsd: number;
        driftUsd: number;
        contributingFillIds: string[];
        error: string | null;
      };
      try {
        const rec = reconcileEquityDelta({
          equityDeltaUsd,
          fills: portfolio.fills.map((f) => ({ id: f.fillId, realizedPnl: f.realizedPnlDeltaUsd })),
          mtmUsd: portfolio.snapshot.unrealizedPnlUsd,
          feesUsd: totalFeesUsd,
        });
        pnlAncestry = { reconciled: true, ...rec, error: null };
      } catch (err) {
        pnlAncestry = {
          reconciled: false,
          explainedUsd: 0,
          driftUsd: equityDeltaUsd,
          contributingFillIds: portfolio.fills.map((f) => f.fillId),
          error: err instanceof Error ? err.message : 'Unexplained P&L drift',
        };
      }

      return res.json({
        success: true,
        reconciliationReport: outcome.report,
        pnlAncestry,
        brokers: outcome.brokers,
        auflcge: runtime.getAuflcgeStatePayload(),
        auditRecord: outcome.auditRecord,
      });
    }
  );

  app.get(
    '/api/ledger/archive/summary',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (_req, res) => {
      return res.json({
        success: true,
        ...readLedgerArchiveSummary(runtime.stateFilePath),
      });
    }
  );
}
