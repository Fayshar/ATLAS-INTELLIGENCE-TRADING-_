import {
  APPROVED_BROKER_IDS,
  type ApprovedBrokerProviderId,
  normalizeApprovedProviderId,
} from '../brokerConfigUtility.ts';
import type { BaseBrokerExchangeAdapter } from './BaseBrokerExchangeAdapter.ts';
import {
  BinanceExchangeAdapter,
  BybitExchangeAdapter,
  OkxExchangeAdapter,
} from './CryptoExchangeAdapters.ts';
import {
  AlpacaBrokerAdapter,
  DerivBrokerAdapter,
  IbkrBrokerAdapter,
  MetaApiMt5BrokerAdapter,
  OandaBrokerAdapter,
} from './EquityAndFxBrokerAdapters.ts';
import type { AdapterDescriptor } from './types.ts';

export class BrokerAdapterRegistry {
  private readonly adapters = new Map<ApprovedBrokerProviderId, BaseBrokerExchangeAdapter>();

  constructor(instances?: BaseBrokerExchangeAdapter[]) {
    const defaults: BaseBrokerExchangeAdapter[] = instances ?? [
      new AlpacaBrokerAdapter(),
      new BinanceExchangeAdapter(),
      new BybitExchangeAdapter(),
      new OkxExchangeAdapter(),
      new IbkrBrokerAdapter(),
      new OandaBrokerAdapter(),
      new DerivBrokerAdapter(),
      new MetaApiMt5BrokerAdapter(),
    ];

    for (const adapter of defaults) {
      this.register(adapter);
    }
  }

  public register(adapter: BaseBrokerExchangeAdapter): void {
    this.adapters.set(adapter.providerId, adapter);
  }

  public get(providerId: ApprovedBrokerProviderId | string): BaseBrokerExchangeAdapter | null {
    const normalized = normalizeApprovedProviderId(providerId);
    if (!normalized) return null;
    return this.adapters.get(normalized) ?? null;
  }

  public getRequired(providerId: ApprovedBrokerProviderId): BaseBrokerExchangeAdapter {
    const adapter = this.adapters.get(providerId);
    if (!adapter) {
      throw new Error(`UNKNOWN_BROKER_ADAPTER: Provider '${providerId}' is not registered.`);
    }
    return adapter;
  }

  public listDescriptors(): AdapterDescriptor[] {
    return APPROVED_BROKER_IDS.map((id) => this.adapters.get(id)?.descriptor).filter(
      (d): d is AdapterDescriptor => Boolean(d)
    );
  }

  public listAdapters(): BaseBrokerExchangeAdapter[] {
    return APPROVED_BROKER_IDS.map((id) => this.adapters.get(id)).filter(
      (a): a is BaseBrokerExchangeAdapter => Boolean(a)
    );
  }
}

export const brokerAdapterRegistry = new BrokerAdapterRegistry();
