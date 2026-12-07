import { describe, expect, it } from 'vitest';
import {
  computeOverallVerificationStatus,
  maskSensitiveIdentifier,
  normalizePhoneNumber,
  validateOperatorIdentity,
} from './operatorVerification.ts';

describe('Operator Identity (KYC) & Verification Domain Validation', () => {
  const fixedNow = '2026-11-24T12:00:00.000Z';

  it('validates a complete Uganda NIRA NIN submission with URA TIN and local phone normalization', () => {
    const res = validateOperatorIdentity(
      {
        fullName: 'Mutyabule Faishari',
        nationality: 'UG',
        idType: 'NATIONAL_ID',
        idNumber: 'cm92 0123 4567ab',
        dateOfBirth: '1992-05-14',
        phoneNumber: '0772123456',
        taxIdTin: '1001234567',
        residentialAddress: 'Kampala, Uganda',
      },
      fixedNow
    );

    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.maskedIdHint).toBe('CM92****67AB');
    expect(res.maskedTinHint).toBe('1001****4567');
    expect(res.ageYears).toBe(34);
    expect(res.normalized).toEqual({
      fullName: 'Mutyabule Faishari',
      nationality: 'UG',
      idType: 'NATIONAL_ID',
      idNumberNormalized: 'CM9201234567AB',
      dateOfBirth: '1992-05-14',
      idExpiryDate: null,
      phoneNumberNormalized: '+256772123456',
      taxIdTinNormalized: '1001234567',
      residentialAddress: 'Kampala, Uganda',
    });
    expect(res.checks.every((c) => c.passed)).toBe(true);
  });

  it('validates passport with future expiry and rejects expired passport or missing expiry', () => {
    const validPassport = validateOperatorIdentity(
      {
        fullName: 'Grace Namukasa',
        nationality: 'UG',
        idType: 'PASSPORT',
        idNumber: 'B1234567',
        dateOfBirth: '1995-03-10',
        idExpiryDate: '2030-03-10',
      },
      fixedNow
    );
    expect(validPassport.valid).toBe(true);
    expect(validPassport.maskedIdHint).toBe('B123****4567');

    const expiredPassport = validateOperatorIdentity(
      {
        fullName: 'Grace Namukasa',
        nationality: 'UG',
        idType: 'PASSPORT',
        idNumber: 'B1234567',
        dateOfBirth: '1995-03-10',
        idExpiryDate: '2024-01-01',
      },
      fixedNow
    );
    expect(expiredPassport.valid).toBe(false);
    expect(expiredPassport.errors.some((e) => /expired/i.test(e))).toBe(true);

    const missingExpiry = validateOperatorIdentity(
      {
        fullName: 'Grace Namukasa',
        nationality: 'UG',
        idType: 'DRIVING_PERMIT',
        idNumber: 'UG-DL-998877',
        dateOfBirth: '1995-03-10',
      },
      fixedNow
    );
    expect(missingExpiry.valid).toBe(false);
    expect(missingExpiry.errors.some((e) => /Expiry date is required/i.test(e))).toBe(true);
  });

  it('rejects malformed Uganda NIN, underage applicant, and single-word name', () => {
    const badRes = validateOperatorIdentity(
      {
        fullName: 'Admin1',
        nationality: 'UG',
        idType: 'NATIONAL_ID',
        idNumber: 'INVALID_NIN',
        dateOfBirth: '2012-08-01',
      },
      fixedNow
    );

    expect(badRes.valid).toBe(false);
    expect(badRes.normalized).toBeNull();
    expect(badRes.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('validates 10-digit URA TIN and rejects malformed phone numbers', () => {
    const phoneOk = normalizePhoneNumber('0701987654', 'UG');
    expect(phoneOk).toEqual({ valid: true, normalized: '+256701987654' });

    const phoneBad = normalizePhoneNumber('abc-123', 'UG');
    expect(phoneBad.valid).toBe(false);

    const tinRes = validateOperatorIdentity(
      {
        fullName: 'Samuel Kato',
        nationality: 'UG',
        idType: 'TAX_ID',
        idNumber: '1009988776',
        dateOfBirth: '1988-11-30',
      },
      fixedNow
    );
    expect(tinRes.valid).toBe(true);
    expect(maskSensitiveIdentifier('123456')).toBe('1****56');
  });

  it('computes verification readiness tiers cleanly', () => {
    const unverified = computeOverallVerificationStatus({
      identityVerified: false,
      biometricVerified: false,
      totpMfaVerified: false,
      brokerCredentialsSealedCount: 0,
      brokerCredentialsVerifiedCount: 0,
    });
    expect(unverified.tier).toBe('UNVERIFIED');
    expect(unverified.completionPct).toBe(0);

    const bioAndId = computeOverallVerificationStatus({
      identityVerified: true,
      biometricVerified: true,
      totpMfaVerified: false,
      brokerCredentialsSealedCount: 1,
      brokerCredentialsVerifiedCount: 0,
    });
    expect(bioAndId.tier).toBe('VERIFIED_IDENTITY_AND_BIOMETRIC');
    expect(bioAndId.completionPct).toBe(85);

    const full = computeOverallVerificationStatus({
      identityVerified: true,
      biometricVerified: true,
      totpMfaVerified: true,
      brokerCredentialsSealedCount: 1,
      brokerCredentialsVerifiedCount: 1,
    });
    expect(full.tier).toBe('FULLY_VERIFIED');
    expect(full.completionPct).toBe(100);
    expect(full.missingRequirements).toEqual([]);
  });
});
