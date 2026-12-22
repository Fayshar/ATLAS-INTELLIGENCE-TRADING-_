export function formatUsd(val: number, decimals: number = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedUsd(val: number, decimals: number = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  return `${sign}$${Math.abs(safe).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUgx(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}UGX ${Math.abs(Math.round(safe)).toLocaleString()}`;
}

export function formatSignedPct(val: number, decimals: number = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  return `${sign}${Math.abs(safe).toFixed(decimals)}%`;
}

export function formatDualClock(date: Date = new Date()): string {
  const utc = date.toISOString().slice(11, 16) + ' UTC';
  const eatDate = new Date(date.getTime() + 3 * 3600_000);
  const eat = eatDate.toISOString().slice(11, 16) + ' EAT';
  return `${utc} · ${eat}`;
}

export type QuoteUnit = 'CURRENCY' | 'PROBABILITY';

export function isProbabilityInstrument(symbol?: string | null, category?: string | null): boolean {
  const sym = (symbol ?? '').toUpperCase();
  const cat = (category ?? '').toUpperCase();
  return sym.startsWith('PRED-') || cat === 'PREDICTION' || cat === 'PROBABILITY';
}

export function formatQuote(q: {
  unit: QuoteUnit;
  value: number;
  changePp?: number;
  changePct?: number;
  decimals?: number;
}): string {
  if (q.unit === 'PROBABILITY') {
    const pct = q.value <= 1 && q.value >= 0 ? q.value * 100 : q.value;
    const delta = q.changePp ?? q.changePct ?? 0;
    const sign = delta >= 0 ? '+' : '';
    return `${pct.toFixed(1)}% · ${sign}${delta.toFixed(2)} pp vs prior`;
  }
  const dec = q.decimals ?? 2;
  const pct = q.changePct ?? 0;
  return `$${q.value.toFixed(dec)} · ${formatSignedPct(pct)}`;
}

export function formatInstrumentQuote(asset: {
  symbol?: string;
  category?: string;
  price: number;
  decimals?: number;
}): string {
  const safe = Number.isFinite(asset.price) ? asset.price : 0;
  if (isProbabilityInstrument(asset.symbol, asset.category)) {
    const pct = safe <= 1 && safe >= 0 ? safe * 100 : safe;
    return `${pct.toFixed(1)}%`;
  }
  const dec = Math.min(4, asset.decimals ?? 2);
  return `$${safe.toLocaleString(undefined, {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}`;
}

export function formatInstrumentChange(asset: {
  symbol?: string;
  category?: string;
  change24h: number;
}): string {
  const safe = Number.isFinite(asset.change24h) ? asset.change24h : 0;
  if (isProbabilityInstrument(asset.symbol, asset.category)) {
    const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
    return `${sign}${Math.abs(safe).toFixed(2)} pp vs prior`;
  }
  return formatSignedPct(safe);
}

export function formatInstrumentRange(asset: {
  symbol?: string;
  category?: string;
  low24h: number;
  high24h: number;
  decimals?: number;
}): string {
  const low = formatInstrumentQuote({ ...asset, price: asset.low24h });
  const high = formatInstrumentQuote({ ...asset, price: asset.high24h });
  return `${low} – ${high}`;
}

