export interface TradeProposalContract {
  proposalId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopPrice: number;
  takeProfitPrice: number;
  quantity: number;
  compositeRankScore: number;
  status: string;
  createdAtUtc: string;
}
