export const TIMEFRAMES = ['1M', '5M', '15M', '1H', '4H', '1D'] as const;

export type CanonicalTimeframe = (typeof TIMEFRAMES)[number];

export const TIMEFRAME_DURATION_MS: Record<CanonicalTimeframe, number> = {
  '1M': 60_000,
  '5M': 5 * 60_000,
  '15M': 15 * 60_000,
  '1H': 60 * 60_000,
  '4H': 4 * 60 * 60_000,
  '1D': 24 * 60 * 60_000,
};
