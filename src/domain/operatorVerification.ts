// Pure Domain Layer — Operator Identity (KYC), Document Validation & Readiness Evaluation
// Zero I/O, Zero process.env, Zero framework/browser dependencies.

export type OperatorCountryCode =
  | 'UG'
  | 'KE'
  | 'TZ'
  | 'RW'
  | 'US'
  | 'GB'
  | 'AE'
  | 'SG'
  | 'GLOBAL';

export type GovernmentIdType =
  | 'NATIONAL_ID'
  | 'PASSPORT'
  | 'DRIVING_PERMIT'
  | 'TAX_ID';

export interface OperatorIdentitySubmission {
  fullName: string;
  nationality: OperatorCountryCode;
  idType: GovernmentIdType;
  idNumber: string;
  dateOfBirth: string;
  idExpiryDate?: string;
  phoneNumber?: string;
  taxIdTin?: string;
  residentialAddress?: string;
}

export interface IdentityVerificationCheck {
  checkId: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface NormalizedOperatorIdentity {
  fullName: string;
  nationality: OperatorCountryCode;
  idType: GovernmentIdType;
  idNumberNormalized: string;
  dateOfBirth: string;
  idExpiryDate: string | null;
  phoneNumberNormalized: string | null;
  taxIdTinNormalized: string | null;
  residentialAddress: string | null;
}

export interface OperatorIdentityValidationResult {
  valid: boolean;
  normalized: NormalizedOperatorIdentity | null;
  maskedIdHint: string | null;
  maskedTinHint: string | null;
  ageYears: number | null;
  checks: IdentityVerificationCheck[];
  errors: string[];
}

export type OperatorVerificationTier =
  | 'UNVERIFIED'
  | 'PARTIAL'
  | 'VERIFIED_IDENTITY_AND_BIOMETRIC'
  | 'FULLY_VERIFIED';

export interface OperatorReadinessSummary {
  tier: OperatorVerificationTier;
  identityVerified: boolean;
  biometricVerified: boolean;
  mfaOrBiometricSatisfied: boolean;
  brokerCredentialsSealedCount: number;
  brokerCredentialsVerifiedCount: number;
  completionPct: number;
  missingRequirements: string[];
}

const VALID_COUNTRIES: readonly OperatorCountryCode[] = [
  'UG',
  'KE',
  'TZ',
  'RW',
  'US',
  'GB',
  'AE',
  'SG',
  'GLOBAL',
];

const VALID_ID_TYPES: readonly GovernmentIdType[] = [
  'NATIONAL_ID',
  'PASSPORT',
  'DRIVING_PERMIT',
  'TAX_ID',
];

export function normalizeCountryCode(raw: unknown): OperatorCountryCode {
  if (typeof raw !== 'string') return 'UG';
  const upper = raw.trim().toUpperCase() as OperatorCountryCode;
  return VALID_COUNTRIES.includes(upper) ? upper : 'GLOBAL';
}

export function normalizeIdType(raw: unknown): GovernmentIdType {
  if (typeof raw !== 'string') return 'NATIONAL_ID';
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_') as GovernmentIdType;
  return VALID_ID_TYPES.includes(upper) ? upper : 'NATIONAL_ID';
}

export function maskSensitiveIdentifier(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return '****';
  if (cleaned.length <= 4) return '****';
  if (cleaned.length <= 7) {
    return `${cleaned.slice(0, 1)}****${cleaned.slice(-2)}`;
  }
  return `${cleaned.slice(0, 4)}****${cleaned.slice(-4)}`;
}

function parseIsoCalendarDate(raw: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function computeAgeYears(
  dob: { year: number; month: number; day: number },
  refDate: { year: number; month: number; day: number }
): number {
  let age = refDate.year - dob.year;
  if (refDate.month < dob.month || (refDate.month === dob.month && refDate.day < dob.day)) {
    age -= 1;
  }
  return age;
}

export function normalizePhoneNumber(
  raw: string | undefined,
  nationality: OperatorCountryCode
): { valid: boolean; normalized: string | null; reason?: string } {
  if (!raw || !raw.trim()) {
    return { valid: true, normalized: null };
  }
  const compact = raw.trim().replace(/[\s()-]/g, '');
  let normalized = compact;
  if (nationality === 'UG' && /^07\d{8}$/.test(compact)) {
    normalized = `+256${compact.slice(1)}`;
  } else if (nationality === 'UG' && /^256\d{9}$/.test(compact)) {
    normalized = `+${compact}`;
  } else if (!normalized.startsWith('+') && /^\d{10,15}$/.test(normalized)) {
    normalized = `+${normalized}`;
  }
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return {
      valid: false,
      normalized: null,
      reason: 'Phone number must be valid E.164 format (e.g. +256772123456).',
    };
  }
  return { valid: true, normalized };
}

function validateIdNumberByType(
  idNumberRaw: string,
  idType: GovernmentIdType,
  nationality: OperatorCountryCode
): { valid: boolean; normalized: string; detail: string } {
  const cleaned = idNumberRaw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, normalized: cleaned, detail: 'Government ID number is required.' };
  }

  if (idType === 'NATIONAL_ID') {
    if (nationality === 'UG') {
      const compact = cleaned.replace(/-/g, '');
      // Uganda NIRA NIN: 14 chars starting with CM/CF (citizens), PM/PF (permanent residents), RM/RF (refugees) + 2 year digits + 10 alphanumeric
      if (!/^(CM|CF|PM|PF|RM|RF)[0-9]{2}[A-Z0-9]{10}$/.test(compact)) {
        return {
          valid: false,
          normalized: compact,
          detail:
            'Uganda NIN must be 14 characters starting with CM, CF, PM, PF, RM, or RF followed by 2 birth-year digits and 10 alphanumeric characters (e.g. CM9201234567AB).',
        };
      }
      return {
        valid: true,
        normalized: compact,
        detail: `Validated 14-character Uganda NIRA NIN (${maskSensitiveIdentifier(compact)}).`,
      };
    }
    if (!/^[A-Z0-9-]{6,20}$/.test(cleaned)) {
      return {
        valid: false,
        normalized: cleaned,
        detail: 'National ID number must be 6 to 20 alphanumeric characters.',
      };
    }
    return {
      valid: true,
      normalized: cleaned,
      detail: `Validated National ID format (${maskSensitiveIdentifier(cleaned)}).`,
    };
  }

  if (idType === 'PASSPORT') {
    const compact = cleaned.replace(/-/g, '');
    if (!/^[A-Z0-9]{6,12}$/.test(compact)) {
      return {
        valid: false,
        normalized: compact,
        detail: 'Passport number must be 6 to 12 alphanumeric characters.',
      };
    }
    return {
      valid: true,
      normalized: compact,
      detail: `Validated Passport number format (${maskSensitiveIdentifier(compact)}).`,
    };
  }

  if (idType === 'DRIVING_PERMIT') {
    if (!/^[A-Z0-9-]{6,18}$/.test(cleaned)) {
      return {
        valid: false,
        normalized: cleaned,
        detail: 'Driving permit number must be 6 to 18 alphanumeric/hyphen characters.',
      };
    }
    return {
      valid: true,
      normalized: cleaned,
      detail: `Validated Driving Permit format (${maskSensitiveIdentifier(cleaned)}).`,
    };
  }

  // TAX_ID
  const tinCompact = cleaned.replace(/-/g, '');
  if (nationality === 'UG') {
    if (!/^\d{10}$/.test(tinCompact)) {
      return {
        valid: false,
        normalized: tinCompact,
        detail: 'Uganda URA TIN must be exactly 10 digits.',
      };
    }
    return {
      valid: true,
      normalized: tinCompact,
      detail: `Validated 10-digit URA TIN (${maskSensitiveIdentifier(tinCompact)}).`,
    };
  }
  if (!/^[A-Z0-9]{6,18}$/.test(tinCompact)) {
    return {
      valid: false,
      normalized: tinCompact,
      detail: 'Tax ID / TIN must be 6 to 18 alphanumeric characters.',
    };
  }
  return {
    valid: true,
    normalized: tinCompact,
    detail: `Validated Tax ID format (${maskSensitiveIdentifier(tinCompact)}).`,
  };
}

export function validateOperatorIdentity(
  submission: OperatorIdentitySubmission,
  nowIso: string = new Date().toISOString()
): OperatorIdentityValidationResult {
  const checks: IdentityVerificationCheck[] = [];
  const errors: string[] = [];

  const nationality = normalizeCountryCode(submission.nationality);
  const idType = normalizeIdType(submission.idType);

  // 1. Full legal name(s) check
  const cleanName = typeof submission.fullName === 'string'
    ? submission.fullName.trim().replace(/\s+/g, ' ')
    : '';
  const nameTokens = cleanName.split(' ').filter((t) => t.length >= 2);
  const hasInvalidChars = /[0-9<>{}[\]\\/`~@#$%^&*=+]/.test(cleanName);
  const nameValid =
    cleanName.length >= 4 &&
    cleanName.length <= 120 &&
    nameTokens.length >= 2 &&
    !hasInvalidChars;
  checks.push({
    checkId: 'LEGAL_NAME_FORMAT',
    label: 'Full Legal Name(s)',
    passed: nameValid,
    detail: nameValid
      ? `Verified full legal name (${nameTokens.length} name parts).`
      : 'Enter your full legal name (at least first and last name, 4–120 characters, no digits).',
  });
  if (!nameValid) {
    errors.push('Full legal name must include at least given name and surname without numbers.');
  }

  // 2. Date of Birth & Age >= 18 check
  const refParsed = parseIsoCalendarDate(nowIso.slice(0, 10)) ?? { year: 2026, month: 1, day: 1 };
  const dobParsed =
    typeof submission.dateOfBirth === 'string' ? parseIsoCalendarDate(submission.dateOfBirth) : null;
  const ageYears = dobParsed ? computeAgeYears(dobParsed, refParsed) : null;
  const ageValid = ageYears !== null && ageYears >= 18 && ageYears <= 120;
  checks.push({
    checkId: 'AGE_ELIGIBILITY',
    label: 'Date of Birth & Age (>= 18)',
    passed: ageValid,
    detail:
      ageYears === null
        ? 'Valid date of birth in YYYY-MM-DD format is required.'
        : ageValid
        ? `Age ${ageYears} verified eligible (18+).`
        : `Computed age (${ageYears}) does not meet the 18–120 eligibility range.`,
  });
  if (!ageValid) {
    errors.push('Operator must provide a valid date of birth and be at least 18 years old.');
  }

  // 3. Government ID format validation
  const idCheck = validateIdNumberByType(
    typeof submission.idNumber === 'string' ? submission.idNumber : '',
    idType,
    nationality
  );
  checks.push({
    checkId: 'DOCUMENT_NUMBER_FORMAT',
    label: `${idType.replace(/_/g, ' ')} (${nationality})`,
    passed: idCheck.valid,
    detail: idCheck.detail,
  });
  if (!idCheck.valid) {
    errors.push(idCheck.detail);
  }

  // 4. Document Expiry check (mandatory for Passport & Driving Permit; optional otherwise)
  const rawExpiry =
    typeof submission.idExpiryDate === 'string' ? submission.idExpiryDate.trim() : '';
  const expiryRequired = idType === 'PASSPORT' || idType === 'DRIVING_PERMIT';
  let expiryValid = true;
  let expiryNormalized: string | null = null;
  let expiryDetail = 'No expiration date required for this document type.';

  if (rawExpiry) {
    const expParsed = parseIsoCalendarDate(rawExpiry);
    if (!expParsed) {
      expiryValid = false;
      expiryDetail = 'ID expiry date must be a valid YYYY-MM-DD date.';
    } else {
      const refNum = refParsed.year * 10000 + refParsed.month * 100 + refParsed.day;
      const expNum = expParsed.year * 10000 + expParsed.month * 100 + expParsed.day;
      if (expNum <= refNum) {
        expiryValid = false;
        expiryDetail = `Document expired on ${rawExpiry}. Provide an active, unexpired ID.`;
      } else {
        expiryNormalized = rawExpiry;
        expiryDetail = `Document active through ${rawExpiry}.`;
      }
    }
  } else if (expiryRequired) {
    expiryValid = false;
    expiryDetail = `Expiry date is required for ${idType.replace(/_/g, ' ').toLowerCase()} verification.`;
  }

  checks.push({
    checkId: 'DOCUMENT_EXPIRY',
    label: 'Document Validity / Expiry',
    passed: expiryValid,
    detail: expiryDetail,
  });
  if (!expiryValid) {
    errors.push(expiryDetail);
  }

  // 5. Optional Phone & URA TIN checks
  const phoneCheck = normalizePhoneNumber(submission.phoneNumber, nationality);
  if (!phoneCheck.valid) {
    checks.push({
      checkId: 'CONTACT_PHONE',
      label: 'Phone Number Format',
      passed: false,
      detail: phoneCheck.reason || 'Invalid phone number.',
    });
    errors.push(phoneCheck.reason || 'Invalid phone number.');
  }

  const rawTin = typeof submission.taxIdTin === 'string' ? submission.taxIdTin.trim() : '';
  let tinNormalized: string | null = null;
  if (rawTin) {
    const tinResult = validateIdNumberByType(rawTin, 'TAX_ID', nationality);
    checks.push({
      checkId: 'SECONDARY_TAX_TIN',
      label: 'Secondary Tax ID / TIN',
      passed: tinResult.valid,
      detail: tinResult.detail,
    });
    if (!tinResult.valid) {
      errors.push(tinResult.detail);
    } else {
      tinNormalized = tinResult.normalized;
    }
  }

  const valid = errors.length === 0;
  const cleanAddress =
    typeof submission.residentialAddress === 'string' && submission.residentialAddress.trim()
      ? submission.residentialAddress.trim().slice(0, 240)
      : null;

  return {
    valid,
    normalized: valid
      ? {
          fullName: cleanName,
          nationality,
          idType,
          idNumberNormalized: idCheck.normalized,
          dateOfBirth: submission.dateOfBirth.trim(),
          idExpiryDate: expiryNormalized,
          phoneNumberNormalized: phoneCheck.normalized,
          taxIdTinNormalized: tinNormalized,
          residentialAddress: cleanAddress,
        }
      : null,
    maskedIdHint: idCheck.normalized ? maskSensitiveIdentifier(idCheck.normalized) : null,
    maskedTinHint: tinNormalized ? maskSensitiveIdentifier(tinNormalized) : null,
    ageYears,
    checks,
    errors,
  };
}

export function computeOverallVerificationStatus(params: {
  identityVerified: boolean;
  biometricVerified: boolean;
  totpMfaVerified: boolean;
  brokerCredentialsSealedCount: number;
  brokerCredentialsVerifiedCount: number;
}): OperatorReadinessSummary {
  const mfaOrBiometricSatisfied = params.biometricVerified || params.totpMfaVerified;
  const missingRequirements: string[] = [];

  if (!params.identityVerified) {
    missingRequirements.push('Personal Identity & Government ID (NIN / Passport)');
  }
  if (!params.biometricVerified) {
    missingRequirements.push('Fingerprint / Biometric Passkey Verification');
  }
  if (params.brokerCredentialsSealedCount === 0) {
    missingRequirements.push('At least one Broker Sandbox Credential sealed in Vault');
  } else if (params.brokerCredentialsVerifiedCount === 0) {
    missingRequirements.push('Broker Risk Guardian / Connectivity verification');
  }

  let completedWeight = 0;
  if (params.identityVerified) completedWeight += 35;
  if (params.biometricVerified) completedWeight += 35;
  else if (params.totpMfaVerified) completedWeight += 15;
  if (params.brokerCredentialsVerifiedCount > 0) completedWeight += 30;
  else if (params.brokerCredentialsSealedCount > 0) completedWeight += 15;

  let tier: OperatorVerificationTier = 'UNVERIFIED';
  if (
    params.identityVerified &&
    params.biometricVerified &&
    params.brokerCredentialsVerifiedCount > 0
  ) {
    tier = 'FULLY_VERIFIED';
  } else if (params.identityVerified && params.biometricVerified) {
    tier = 'VERIFIED_IDENTITY_AND_BIOMETRIC';
  } else if (
    params.identityVerified ||
    mfaOrBiometricSatisfied ||
    params.brokerCredentialsSealedCount > 0
  ) {
    tier = 'PARTIAL';
  }

  return {
    tier,
    identityVerified: params.identityVerified,
    biometricVerified: params.biometricVerified,
    mfaOrBiometricSatisfied,
    brokerCredentialsSealedCount: params.brokerCredentialsSealedCount,
    brokerCredentialsVerifiedCount: params.brokerCredentialsVerifiedCount,
    completionPct: Math.min(100, completedWeight),
    missingRequirements,
  };
}
