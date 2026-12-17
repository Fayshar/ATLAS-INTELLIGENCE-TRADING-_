export interface MoneyInput {
  amount: number;
  currency: string;
}

export function parseMoneyInput(raw: unknown): MoneyInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.amount !== 'number' || !Number.isFinite(rec.amount)) return null;
  if (typeof rec.currency !== 'string' || !/^[A-Z]{3,6}$/.test(rec.currency.trim().toUpperCase())) {
    return null;
  }
  return {
    amount: Number(rec.amount.toFixed(8)),
    currency: rec.currency.trim().toUpperCase(),
  };
}
