export function isSymbol(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9._/-]{2,24}$/i.test(value.trim());
}
