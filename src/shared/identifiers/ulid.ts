const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateUlid(nowMs: number = Date.now()): string {
  let t = Math.max(0, Math.floor(nowMs));
  let timePart = '';
  for (let i = 0; i < 10; i++) {
    timePart = CROCKFORD[t % 32] + timePart;
    t = Math.floor(t / 32);
  }
  let randPart = '';
  for (let i = 0; i < 16; i++) {
    randPart += CROCKFORD[Math.floor(Math.random() * 32)];
  }
  return `${timePart}${randPart}`;
}
