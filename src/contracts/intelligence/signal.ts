export interface IntelligenceSignalContract {
  signalId: string;
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  confidencePct: number;
  regime: string;
  sourceEngine: string;
  observedAtUtc: string;
}
