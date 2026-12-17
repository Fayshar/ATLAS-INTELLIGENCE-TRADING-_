export const INSTRUMENT_CLASSES = [
  'CRYPTO',
  'FOREX',
  'EQUITY',
  'PREDICTION',
  'INDEX',
  'COMMODITY',
] as const;

export type InstrumentClass = (typeof INSTRUMENT_CLASSES)[number];
