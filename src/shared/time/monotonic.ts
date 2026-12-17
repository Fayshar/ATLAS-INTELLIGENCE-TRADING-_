export function monotonicNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function elapsedMsSince(startMark: number): number {
  return Math.max(0, Number((monotonicNowMs() - startMark).toFixed(3)));
}
