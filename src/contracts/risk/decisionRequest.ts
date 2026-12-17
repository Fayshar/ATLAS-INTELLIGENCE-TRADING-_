export interface RiskDecisionRequestContract {
  correlationId: string;
  decisionId: string;
  actorId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  quantity: number;
  price: number;
  stopPrice?: number;
  executionMode: 'PAPER' | 'SANDBOX' | 'LIVE';
  requestedAtUtc: string;
}
