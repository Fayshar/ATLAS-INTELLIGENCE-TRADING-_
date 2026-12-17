import type { OrderSide } from '../../shared/enums/orderSide.ts';

export interface FillContract {
  fillId: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  executedPrice: number;
  feeUsd: number;
  slippageBps: number;
  venue: string;
  occurredAtUtc: string;
}
