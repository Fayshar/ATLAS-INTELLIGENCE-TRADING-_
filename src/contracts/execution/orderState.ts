import type { OrderSide } from '../../shared/enums/orderSide.ts';
import type { OrderStatus } from '../../shared/enums/orderStatus.ts';

export interface OrderStateContract {
  orderId: string;
  symbol: string;
  side: OrderSide;
  status: OrderStatus;
  orderedQuantity: number;
  filledQuantity: number;
  remainingQuantity: number;
  updatedAtUtc: string;
}
