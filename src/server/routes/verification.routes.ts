// Operator Identity (KYC), Biometric Fingerprint (WebAuthn) & Readiness Verification Routes
import express from 'express';
import { verifyTotpCode } from '../../domain/authSecurity.ts';
import {
  computeOverallVerificationStatus,
  normalizeCountryCode,
  normalizeIdType,
  type OperatorIdentitySubmission,
} from '../../domain/operatorVerification.ts';
import {
  bufferToBase64Url,
  resolveOperatorSubjectKey,
  toPublicOperatorVerificationView,
} from '../../lib/operatorVerificationStore.ts';
import { nodeHmacSha1 } from '../../lib/serverAuth.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';

function resolveRequestOriginAndRpId(req: express.Request): {
  origin: string | null;
  rpId: string;
} {
  const originHeader =
    typeof req.headers.origin === 'string' && req.headers.origin.trim()
      ? req.headers.origin.trim()
      : null;

  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      return {
        origin: parsed.origin,
        rpId: parsed.hostname,
      };
    } catch {
      // Fall through to host header
    }
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const rawHost = forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host : '');
  const hostname = rawHost.split(':')[0]?.trim() || req.hostname || 'localhost';

  return {
    origin: originHeader,
    rpId: hostname,
  };
}

function buildVerificationStatusPayload(runtime: AtlasRuntime, principal: NonNullable<AuthedRequest['principal']>) {
  const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
  const stored = runtime.operatorVerifications[subjectKey];
  const profile = toPublicOperatorVerificationView(stored, subjectKey, principal.email);
  const brokerOverview = runtime.getBrokerArchitectureOverview();

  const biometricVerified = Boolean(
    stored?.lastBiometricVerifiedAtIso && stored.lastBiometricMethod === 'WEBAUTHN_FINGERPRINT'
  );
  const readiness = computeOverallVerificationStatus({
    identityVerified: Boolean(profile.identity?.verified),
    biometricVerified,
    totpMfaVerified: Boolean(principal.mfaEnabled && principal.mfaVerified),
    brokerCredentialsSealedCount: brokerOverview.summary.sandboxSealedCount,
    brokerCredentialsVerifiedCount: brokerOverview.connectors.filter(
      (c) => Boolean(c.sandboxVault?.lastVerifiedAtIso)
    ).length,
  });

  return {
    success: true,
    operator: {
      uid: principal.uid,
      email: principal.email,
      displayName: principal.displayName,
      role: principal.role,
      roleLabel: principal.roleLabel,
      authProvider: principal.authProvider,
      mfaEnabled: principal.mfaEnabled,
      mfaVerified: principal.mfaVerified,
    },
    profile,
    readiness,
    brokerSummary: brokerOverview.summary,
    serverTime: new Date().toISOString(),
  };
}

export function registerVerificationRoutes(app: express.Express, runtime: AtlasRuntime) {
  // GET /api/auth/verification/status
  app.get(
    '/api/auth/verification/status',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      return res.json(buildVerificationStatusPayload(runtime, req.principal!));
    }
  );

  // POST /api/auth/verification/identity
  app.post(
    '/api/auth/verification/identity',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);

      const submission: OperatorIdentitySubmission = {
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        nationality: normalizeCountryCode(body.nationality),
        idType: normalizeIdType(body.idType),
        idNumber: typeof body.idNumber === 'string' ? body.idNumber : '',
        dateOfBirth: typeof body.dateOfBirth === 'string' ? body.dateOfBirth : '',
        idExpiryDate: typeof body.idExpiryDate === 'string' ? body.idExpiryDate : undefined,
        phoneNumber: typeof body.phoneNumber === 'string' ? body.phoneNumber : undefined,
        taxIdTin: typeof body.taxIdTin === 'string' ? body.taxIdTin : undefined,
        residentialAddress:
          typeof body.residentialAddress === 'string' ? body.residentialAddress : undefined,
      };

      try {
        const result = runtime.operatorVerificationManager.verifyAndSaveOperatorIdentity({
          store: runtime.operatorVerifications,
          subjectKey,
          uid: principal.uid,
          email: principal.email,
          orgId: principal.orgId,
          submission,
          hmacSecret: runtime.durableStore.authSigningSecret,
        });
        runtime.persistServerState();

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'OPERATOR_IDENTITY_VERIFIED',
          details: `Verified ${result.record.identity?.idType} (${result.record.identity?.nationality}, hint=${result.record.identity?.maskedIdHint}) for ${result.record.identity?.fullName}`,
          plane: 'P2_CONTROL_PLANE',
        });

        return res.status(201).json({
          ...buildVerificationStatusPayload(runtime, principal),
          auditRecord,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Identity verification failed.';
        return res.status(400).json({
          success: false,
          code: msg.split(':')[0] || 'IDENTITY_VALIDATION_FAILED',
          reason: msg,
        });
      }
    }
  );

  // POST /api/auth/verification/webauthn/register-options
  app.post(
    '/api/auth/verification/webauthn/register-options',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const { origin, rpId } = resolveRequestOriginAndRpId(req);

      const challenge = runtime.operatorVerificationManager.issueWebAuthnChallenge({
        subjectKey,
        purpose: 'register',
        rpId,
        expectedOrigin: origin,
      });

      const existing = runtime.operatorVerifications[subjectKey];
      const excludeCredentials = (existing?.webauthnCredentials ?? []).map((c) => ({
        id: c.credentialIdB64Url,
        type: 'public-key' as const,
        transports: c.transports,
      }));

      return res.json({
        success: true,
        options: {
          challenge: challenge.challengeB64Url,
          rp: {
            name: 'ATLAS Command Centre',
            id: rpId,
          },
          user: {
            id: bufferToBase64Url(Buffer.from(subjectKey, 'utf8')),
            name: principal.email,
            displayName: existing?.identity?.fullName || principal.displayName || principal.email,
          },
          pubKeyCredParams: [
            { type: 'public-key' as const, alg: -7 },
            { type: 'public-key' as const, alg: -257 },
            { type: 'public-key' as const, alg: -8 },
          ],
          timeout: 60_000,
          attestation: 'none' as const,
          authenticatorSelection: {
            userVerification: 'required' as const,
            residentKey: 'preferred' as const,
          },
          excludeCredentials,
        },
      });
    }
  );

  // POST /api/auth/verification/webauthn/register-verify
  app.post(
    '/api/auth/verification/webauthn/register-verify',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { origin } = resolveRequestOriginAndRpId(req);

      try {
        const result = runtime.operatorVerificationManager.verifyAndStoreWebAuthnRegistration({
          store: runtime.operatorVerifications,
          subjectKey,
          uid: principal.uid,
          email: principal.email,
          credentialIdB64Url: typeof body.credentialId === 'string' ? body.credentialId : '',
          clientDataJSONB64Url:
            typeof body.clientDataJSON === 'string' ? body.clientDataJSON : '',
          attestationObjectB64Url:
            typeof body.attestationObject === 'string' ? body.attestationObject : undefined,
          authenticatorDataB64Url:
            typeof body.authenticatorData === 'string' ? body.authenticatorData : undefined,
          publicKeySpkiB64Url:
            typeof body.publicKeySpki === 'string' ? body.publicKeySpki : undefined,
          publicKeyAlg: typeof body.publicKeyAlg === 'number' ? body.publicKeyAlg : undefined,
          transports: Array.isArray(body.transports)
            ? body.transports.filter((t): t is string => typeof t === 'string')
            : undefined,
          deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
          requestOrigin: origin,
        });
        runtime.persistServerState();

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'WEBAUTHN_FINGERPRINT_REGISTERED',
          details: `Registered biometric passkey '${result.credential.deviceLabel}' (alg=${result.credential.alg}, uv=${result.credential.userVerified})`,
          plane: 'P2_CONTROL_PLANE',
        });

        return res.status(201).json({
          ...buildVerificationStatusPayload(runtime, principal),
          registeredCredential: {
            credentialId: result.credential.credentialIdB64Url,
            deviceLabel: result.credential.deviceLabel,
            userVerified: result.credential.userVerified,
          },
          auditRecord,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Biometric registration failed.';
        return res.status(400).json({
          success: false,
          code: msg.split(':')[0] || 'WEBAUTHN_REGISTRATION_FAILED',
          reason: msg,
        });
      }
    }
  );

  // POST /api/auth/verification/webauthn/auth-options
  app.post(
    '/api/auth/verification/webauthn/auth-options',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const record = runtime.operatorVerifications[subjectKey];

      if (!record || record.webauthnCredentials.length === 0) {
        return res.status(400).json({
          success: false,
          code: 'NO_BIOMETRIC_CREDENTIAL_REGISTERED',
          reason: 'Register a fingerprint or biometric passkey before verifying.',
        });
      }

      const { origin, rpId } = resolveRequestOriginAndRpId(req);
      const challenge = runtime.operatorVerificationManager.issueWebAuthnChallenge({
        subjectKey,
        purpose: 'authenticate',
        rpId,
        expectedOrigin: origin,
      });

      return res.json({
        success: true,
        options: {
          challenge: challenge.challengeB64Url,
          rpId,
          timeout: 60_000,
          userVerification: 'required' as const,
          allowCredentials: record.webauthnCredentials.map((c) => ({
            id: c.credentialIdB64Url,
            type: 'public-key' as const,
            transports: c.transports,
          })),
        },
      });
    }
  );

  // POST /api/auth/verification/webauthn/auth-verify
  app.post(
    '/api/auth/verification/webauthn/auth-verify',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { origin } = resolveRequestOriginAndRpId(req);

      try {
        const result = runtime.operatorVerificationManager.verifyWebAuthnAssertion({
          store: runtime.operatorVerifications,
          subjectKey,
          credentialIdB64Url: typeof body.credentialId === 'string' ? body.credentialId : '',
          clientDataJSONB64Url:
            typeof body.clientDataJSON === 'string' ? body.clientDataJSON : '',
          authenticatorDataB64Url:
            typeof body.authenticatorData === 'string' ? body.authenticatorData : '',
          signatureB64Url: typeof body.signature === 'string' ? body.signature : '',
          requestOrigin: origin,
          requireUserVerification: true,
        });
        runtime.persistServerState();

        const auditRecord = runtime.appendServerAudit({
          actor: `${principal.role} (${principal.email})`,
          action: 'WEBAUTHN_FINGERPRINT_VERIFIED',
          details: `Verified device biometric passkey '${result.credential.deviceLabel}' (signCount=${result.credential.signCount})`,
          plane: 'P2_CONTROL_PLANE',
        });

        return res.json({
          ...buildVerificationStatusPayload(runtime, principal),
          verifiedCredentialId: result.credential.credentialIdB64Url,
          auditRecord,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Biometric verification failed.';
        const status = msg.startsWith('WEBAUTHN_SIGNATURE_INVALID') ? 401 : 400;
        return res.status(status).json({
          success: false,
          code: msg.split(':')[0] || 'WEBAUTHN_ASSERTION_FAILED',
          reason: msg,
        });
      }
    }
  );

  // DELETE /api/auth/verification/webauthn/:credentialId
  app.delete(
    '/api/auth/verification/webauthn/:credentialId',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const record = runtime.operatorVerifications[subjectKey];
      const credId = String(req.params.credentialId || '').trim();

      if (!record || !record.webauthnCredentials.some((c) => c.credentialIdB64Url === credId)) {
        return res.status(404).json({
          success: false,
          code: 'CREDENTIAL_NOT_FOUND',
          reason: 'Registered biometric credential not found.',
        });
      }

      const nextCreds = record.webauthnCredentials.filter((c) => c.credentialIdB64Url !== credId);
      runtime.operatorVerifications[subjectKey] = {
        ...record,
        webauthnCredentials: nextCreds,
        lastBiometricVerifiedAtIso:
          nextCreds.length === 0 ? null : record.lastBiometricVerifiedAtIso,
        lastBiometricMethod: nextCreds.length === 0 ? null : record.lastBiometricMethod,
        updatedAtIso: new Date().toISOString(),
      };
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'WEBAUTHN_FINGERPRINT_REMOVED',
        details: `Removed biometric passkey ${credId.slice(0, 12)}...`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        ...buildVerificationStatusPayload(runtime, principal),
        auditRecord,
      });
    }
  );

  // POST /api/auth/verification/totp-verify
  app.post(
    '/api/auth/verification/totp-verify',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const principal = req.principal!;
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const storedUser = runtime.durableStore.authUsers[principal.email];

      if (!storedUser || !storedUser.mfaEnabled || !storedUser.mfaSecret) {
        return res.status(400).json({
          success: false,
          code: 'TOTP_MFA_NOT_ENROLLED',
          reason: 'Enroll in TOTP Authenticator MFA in Security & MFA before verifying a 6-digit code.',
        });
      }
      if (!verifyTotpCode(storedUser.mfaSecret, code, nodeHmacSha1)) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_TOTP_CODE',
          reason: 'Invalid 6-digit authenticator code.',
        });
      }

      const subjectKey = resolveOperatorSubjectKey(principal.email, principal.uid);
      const prev = runtime.operatorVerifications[subjectKey];
      const nowIso = new Date().toISOString();
      runtime.operatorVerifications[subjectKey] = {
        subjectKey,
        uid: principal.uid,
        email: principal.email,
        identity: prev?.identity ?? null,
        webauthnCredentials: prev?.webauthnCredentials ?? [],
        lastBiometricVerifiedAtIso: prev?.lastBiometricVerifiedAtIso ?? nowIso,
        lastBiometricMethod: prev?.lastBiometricMethod ?? 'TOTP_AUTHENTICATOR',
        updatedAtIso: nowIso,
      };
      runtime.persistServerState();

      const auditRecord = runtime.appendServerAudit({
        actor: `${principal.role} (${principal.email})`,
        action: 'OPERATOR_TOTP_VERIFIED',
        details: `Verified 6-digit TOTP authenticator check for ${principal.email}`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        ...buildVerificationStatusPayload(runtime, principal),
        auditRecord,
      });
    }
  );
}
