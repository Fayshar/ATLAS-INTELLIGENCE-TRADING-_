import { describe, expect, it } from 'vitest';
import {
  DIVISION_ID as EXEC_DIVISION_ID,
  createOrderFsmRecord,
  toBlueprintOrderState,
  transitionOrderState,
} from '../../divisions/execution_intelligence/index.ts';
import {
  DIVISION_ID as PORTFOLIO_DIVISION_ID,
  INITIAL_PAPER_CAPITAL_USD,
  matchPaperOrder,
} from '../../divisions/portfolio_intelligence/index.ts';
import { INITIAL_ASSETS, generateOrderBook } from '../../../src/data/mockMarketData.ts';

describe('Divisions 08 & 09: Order Lifecycle FSM Simulation & Paper OMS', () => {
  it('enforces zero blind retries on UNKNOWN orders and maps PENDING_SUBMISSION -> VALIDATED', () => {
    expect(EXEC_DIVISION_ID).toBe('08_EXECUTION_INTELLIGENCE');
    expect(PORTFOLIO_DIVISION_ID).toBe('09_PORTFOLIO_INTELLIGENCE');

    const nowIso = '2026-11-24T12:00:00.000Z';
    let fsm = createOrderFsmRecord({
      orderId: 'ORD-SIM-1',
      symbol: 'EUR/USD',
      orderedQty: 1000,
      nowIso,
    });

    const step1 = transitionOrderState(fsm, 'PENDING_SUBMISSION', {
      reason: 'Risk grant validated',
      nowIso,
    });
    expect(step1.ok).toBe(true);
    fsm = step1.record;
    expect(toBlueprintOrderState(fsm.state)).toBe('VALIDATED');

    const step2 = transitionOrderState(fsm, 'SUBMITTED', {
      reason: 'Dispatched to Exness sandbox gateway',
      nowIso,
    });
    expect(step2.ok).toBe(true);
    fsm = step2.record;

    const step3 = transitionOrderState(fsm, 'UNKNOWN', {
      reason: 'Timeout waiting for venue drop-copy ack',
      nowIso,
    });
    expect(step3.ok).toBe(true);
    fsm = step3.record;
    expect(fsm.haltNewOrdersForSymbol).toBe(true);

    const blindRetry = transitionOrderState(fsm, 'SUBMITTED', {
      reason: 'Illegal blind retry',
      nowIso,
    });
    expect(blindRetry.ok).toBe(false);
    expect(blindRetry.errorCode).toBe('UNKNOWN_BLIND_RETRY_BLOCKED');

    const reconciled = transitionOrderState(fsm, 'CANCELLED', {
      reason: 'Reconciled via Exness REST drop-copy query',
      nowIso,
      reconciledByVenueQuery: true,
    });
    expect(reconciled.ok).toBe(true);
    expect(reconciled.record.state).toBe('CANCELLED');
  });

  it('matches bounded simulated orders deterministically via Division 09 paper engine', () => {
    expect(INITIAL_PAPER_CAPITAL_USD).toBeGreaterThan(0);
    const asset = INITIAL_ASSETS[0];
    const orderBook = generateOrderBook(asset.price, asset.decimals);
    const match = matchPaperOrder(
      {
        symbol: asset.symbol,
        side: 'BUY',
        type: 'MARKET',
        quantity: 0.05,
        price: asset.price,
        executionMode: 'AUTO',
      },
      asset,
      { orderBook, enableAlgoSlicing: false, enforceLiquidityLimit: true }
    );
    expect(match.status).toBe('FILLED');
    expect(match.filledQuantity).toBe(0.05);
  });
});
