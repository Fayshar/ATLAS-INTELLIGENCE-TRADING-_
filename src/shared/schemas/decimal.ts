export function parseDecimal(raw: unknown, precision = 8): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(num)) return null;
  return Number(num.toFixed(precision));
}
