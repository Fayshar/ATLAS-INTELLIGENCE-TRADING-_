export const SESSION_WINDOWS = {
  CRYPTO_24_7: { label: 'CRYPTO_24_7', alwaysOpen: true },
  FX_CONTINUOUS_WEEKDAY: { label: 'FX_WEEKDAY', openUtcHour: 22, closeUtcHour: 22 },
  US_EQUITY_RTH: { label: 'US_EQUITY_RTH', openUtcHour: 13, openUtcMin: 30, closeUtcHour: 20, closeUtcMin: 0 },
  LONDON_FX_CORE: { label: 'LONDON_FX_CORE', openUtcHour: 7, closeUtcHour: 16 },
  NEW_YORK_FX_CORE: { label: 'NEW_YORK_FX_CORE', openUtcHour: 12, closeUtcHour: 21 },
} as const;
