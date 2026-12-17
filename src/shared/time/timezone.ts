const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function formatUtcAndEat(utcMs: number = Date.now()): {
  utcIso: string;
  eatIso: string;
} {
  const utcIso = new Date(utcMs).toISOString();
  const eatDate = new Date(utcMs + EAT_OFFSET_MS);
  const eatIso = eatDate.toISOString().replace('Z', '+03:00');
  return { utcIso, eatIso };
}
