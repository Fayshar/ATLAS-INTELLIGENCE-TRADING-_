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
