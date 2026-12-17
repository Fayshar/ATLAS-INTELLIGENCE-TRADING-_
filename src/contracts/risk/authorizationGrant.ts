export interface AuthorizationGrantContract {
  authorizationId: string;
  decisionId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  maxQuantity: number;
  expiresAtMs: number;
  signatureAlg: string;
  keyId: string;
  scope: 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';
}
