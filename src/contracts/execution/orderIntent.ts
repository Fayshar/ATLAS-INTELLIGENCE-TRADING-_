import type { OrderSide } from '../../shared/enums/orderSide.ts';
import type { OrderType } from '../../shared/enums/orderType.ts';

export interface OrderIntentContract {
  intentId: string;
  correlationId: string;
  symbol: string;
  side: OrderSide;
  orderType: OrderType;
  quantity: number;
  limitPrice?: number;
  stopPrice?: number;
  takeProfitPrice?: number;
  executionMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
  reason: string;
  createdAtUtc: string;
}
