import { NetworkFirewall } from '../perimeter/NetworkFirewall.ts';

const APPROVED_BROKER_DOMAINS = [
  'paper-api.alpaca.markets',
  'api.alpaca.markets',
  'data.alpaca.markets',
  'api-fxpractice.oanda.com',
  'api-fxtrade.oanda.com',
  'api.binance.com',
  'testnet.binance.vision',
  'api.exchange.coinbase.com',
  'api.kraken.com',
  'api.exness.com',
  'query1.finance.yahoo.com',
  'api.frankfurter.app',
];

const APPROVED_PROVIDER_IDS = new Set([
  'PAPER_SIM',
  'ALPACA',
  'OANDA',
  'BINANCE',
  'BINANCE_US',
  'COINBASE',
  'KRAKEN',
  'IBKR',
  'FXPRO_MT5',
  'EXNESS_MT5',
  'CUSTOM',
]);

export class BrokerConnectionGuard {
  constructor(private readonly networkFirewall: NetworkFirewall) {}

  public validateConnectionRequest(params: {
    providerId: string;
    endpointUrl?: string;
    environment?: 'PAPER' | 'LIVE';
    requireDomainAllowlist?: boolean;
  }): { allowed: boolean; reasonCode: string; normalizedUrl?: string } {
    const provider = String(params.providerId || '').trim().toUpperCase();
    if (!provider || !APPROVED_PROVIDER_IDS.has(provider)) {
      return { allowed: false, reasonCode: 'UNAUTHORIZED_BROKER_PROVIDER' };
    }

    if (params.environment === 'LIVE' && process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true') {
      return {
        allowed: false,
        reasonCode: 'LIVE_BROKER_CONNECTION_DEFERRED_BY_HARD_LOCK',
      };
    }

    if (params.endpointUrl) {
      const egress = this.networkFirewall.validateOutboundUrl(params.endpointUrl, {
        requireHttps: true,
        allowConfiguredSidecarLoopback: false,
        allowedHostAllowlist: params.requireDomainAllowlist ? APPROVED_BROKER_DOMAINS : undefined,
      });
      if (!egress.allowed) {
        return {
          allowed: false,
          reasonCode: `BROKER_ENDPOINT_BLOCKED:${egress.reasonCode}`,
        };
      }
      return {
        allowed: true,
        reasonCode: 'BROKER_CONNECTION_VALIDATED',
        normalizedUrl: egress.normalizedUrl,
      };
    }

    return { allowed: true, reasonCode: 'BROKER_CONNECTION_VALIDATED' };
  }
}
