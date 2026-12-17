export const ORDER_TYPES = ['MARKET', 'LIMIT', 'TWAP', 'ICEBERG'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
