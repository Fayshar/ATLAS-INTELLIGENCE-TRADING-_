import { describe, it, expect } from 'vitest';
import {
  GENESIS_AUDIT_HASH,
  computeAuditRecordHash,
  createChainedAuditRecord,
  sha256Hex,
  verifyAuditChain,
} from './auditChain';

describe('SHA-256 Cryptographic Audit Ledger Chain', () => {
  it('computes standard SHA-256 vectors deterministically', () => {
    // NIST / RFC standard vector for "abc"
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it('links records chronologically via prevHash and verifies newest-first lists', () => {
    const r1 = createChainedAuditRecord(
      {
        id: 'AUD-1',
        timestamp: '2026-01-01T00:00:00.000Z',
        actor: 'SYSTEM',
        action: 'LEDGER_BOOT',
        details: 'Genesis audit event',
        plane: 'P2_CONTROL_PLANE',
      },
      GENESIS_AUDIT_HASH
    );

    expect(r1.hash).toMatch(/^0x[a-f0-9]{64}$/);
    expect(r1.prevHash).toBe(GENESIS_AUDIT_HASH);

    const r2 = createChainedAuditRecord(
      {
        id: 'AUD-2',
        timestamp: '2026-01-01T00:01:00.000Z',
        actor: 'TRADER (t@atlas.local)',
        action: 'ORDER_FILLED',
        details: 'BUY 1 BTCUSD @ 95000',
        plane: 'P4_EXECUTION',
      },
      r1.hash
    );

    const r3 = createChainedAuditRecord(
      {
        id: 'AUD-3',
        timestamp: '2026-01-01T00:02:00.000Z',
        actor: 'OWNER (fayshar0092@gmail.com)',
        action: 'RISK_LIMITS_SYNCED',
        details: 'VaR99=300000',
        plane: 'P3_INTELLIGENCE',
      },
      r2.hash
    );

    const newestFirst = [r3, r2, r1];
    const verification = verifyAuditChain(newestFirst);
    expect(verification).toEqual({ valid: true, checkedCount: 3 });

    // Recomputing manually matches stored hash
    expect(
      computeAuditRecordHash({
        id: r2.id,
        timestamp: r2.timestamp,
        actor: r2.actor,
        action: r2.action,
        details: r2.details,
        plane: r2.plane,
        prevHash: r1.hash,
      })
    ).toBe(r2.hash);
  });

  it('detects tampering of details, actor, action, hash, or prevHash link', () => {
    const r1 = createChainedAuditRecord(
      {
        id: 'AUD-1',
        timestamp: '2026-01-01T00:00:00.000Z',
        actor: 'SYSTEM',
        action: 'BOOT',
        details: 'Boot ok',
        plane: 'P2_CONTROL_PLANE',
      },
      GENESIS_AUDIT_HASH
    );
    const r2 = createChainedAuditRecord(
      {
        id: 'AUD-2',
        timestamp: '2026-01-01T00:01:00.000Z',
        actor: 'TRADER',
        action: 'ORDER_FILLED',
        details: 'Filled 10 AAPL',
        plane: 'P4_EXECUTION',
      },
      r1.hash
    );
    const r3 = createChainedAuditRecord(
      {
        id: 'AUD-3',
        timestamp: '2026-01-01T00:02:00.000Z',
        actor: 'RISK_OFFICER',
        action: 'KILL_SWITCH_TOGGLED',
        details: 'Armed',
        plane: 'P3_INTELLIGENCE',
      },
      r2.hash
    );

    // Tamper details in middle record
    const tamperedDetails = [r3, { ...r2, details: 'Filled 10000 AAPL' }, r1];
    expect(verifyAuditChain(tamperedDetails)).toEqual({
      valid: false,
      checkedCount: 2,
      brokenAtId: 'AUD-2',
    });

    // Tamper prevHash in newest record
    const tamperedPrev = [{ ...r3, prevHash: GENESIS_AUDIT_HASH }, r2, r1];
    expect(verifyAuditChain(tamperedPrev)).toEqual({
      valid: false,
      checkedCount: 3,
      brokenAtId: 'AUD-3',
    });

    // Tamper actor in oldest record
    const tamperedOldest = [r3, r2, { ...r1, actor: 'ATTACKER' }];
    expect(verifyAuditChain(tamperedOldest)).toEqual({
      valid: false,
      checkedCount: 1,
      brokenAtId: 'AUD-1',
    });
  });

  it('handles empty chains cleanly', () => {
    expect(verifyAuditChain([])).toEqual({ valid: true, checkedCount: 0 });
  });
});
