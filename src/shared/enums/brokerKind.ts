export const BROKER_KINDS = ['CRYPTO', 'FOREX', 'EQUITIES', 'MULTI_ASSET'] as const;
export type BrokerKind = (typeof BROKER_KINDS)[number];
