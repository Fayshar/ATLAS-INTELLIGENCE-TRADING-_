export function parseIdentifier(raw: unknown, maxLength = 128): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  if (!/^[a-zA-Z0-9_.:/-]+$/.test(trimmed)) return null;
  return trimmed;
}
