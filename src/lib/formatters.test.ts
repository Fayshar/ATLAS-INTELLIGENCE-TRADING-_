import { describe, expect, it } from 'vitest';
import {
  formatDualClock,
  formatSignedPct,
  formatSignedUsd,
  formatUgx,
  formatUsd,
} from './formatters.ts';

describe('Shared Institutional Formatters', () => {
  it('formats signed and unsigned USD amounts consistently', () => {
    expect(formatUsd(1234.56)).toBe('$1,234.56');
    expect(formatUsd(-89.5)).toBe('-$89.50');
    expect(formatSignedUsd(8120.25)).toBe('+$8,120.25');
    expect(formatSignedUsd(-42.1)).toBe('-$42.10');
    expect(formatSignedUsd(0)).toBe('$0.00');
  });

  it('formats UGX integers and signed percentages', () => {
    expect(formatUgx(3750000)).toBe('UGX 3,750,000');
    expect(formatUgx(-12500.7)).toBe('-UGX 12,501');
    expect(formatSignedPct(2.456)).toBe('+2.46%');
    expect(formatSignedPct(-0.8)).toBe('-0.80%');
  });

  it('formats UTC and EAT (UTC+3) dual clock', () => {
    const fixed = new Date('2026-01-15T10:15:00.000Z');
    expect(formatDualClock(fixed)).toBe('10:15 UTC · 13:15 EAT');
  });
});
