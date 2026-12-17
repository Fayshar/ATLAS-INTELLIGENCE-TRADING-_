import type { DomainEvent } from '../shared/DomainEvent.ts';

export function buildAutonomousTradeDomainEvent(params: {
  orderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  action: string;
  quantity: number;
  occurredAtUtc: string;
}): DomainEvent {
  return {
    eventType: params.side === 'BUY' ? 'AUTONOMOUS_BUY_EXECUTED' : 'AUTONOMOUS_SELL_EXECUTED',
    aggregateId: params.orderId,
    occurredAtUtc: params.occurredAtUtc,
    payload: {
      symbol: params.symbol,
      side: params.side,
      action: params.action,
      quantity: params.quantity,
    },
  };
}
