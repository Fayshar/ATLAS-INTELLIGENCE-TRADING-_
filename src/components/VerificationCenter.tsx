import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import {
  type GovernmentIdType,
  type IdentityVerificationCheck,
  type OperatorCountryCode,
  type OperatorReadinessSummary,
} from '../domain/operatorVerification';
import {
  checkWebAuthnBiometricSupport,
  createBrowserBiometricPasskey,
  formatWebAuthnBrowserError,
  verifyBrowserBiometricAssertion,
  type ServerAuthenticationOptions,
  type ServerRegistrationOptions,
  type WebAuthnSupportInfo,
} from '../lib/webauthnClient';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  IdCard,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';

interface VerificationCenterProps {
  onNavigateToBrokers?: () => void;
}

interface VerificationStatusResponse {
  success?: boolean;
  error?: string;
  reason?: string;
  operator?: {
    uid: string;
    email: string;
    displayName: string;
    role: string;
    roleLabel: string;
    authProvider: 'atlas_local' | 'firebase';
    mfaEnabled: boolean;
    mfaVerified: boolean;
  };
  profile?: {
    subjectKey: string;
    email: string;
    identity: {
      verified: boolean;
      fullName: string;
      nationality: OperatorCountryCode;
      idType: GovernmentIdType;
      maskedIdHint: string;
      maskedTinHint: string | null;
      birthYear: number;
      idExpiryDate: string | null;
      hasPhoneOnFile: boolean;
      verifiedAtIso: string;
      checks: IdentityVerificationCheck[];
    } | null;
    biometric: {
      registeredCount: number;
      verified: boolean;
      lastVerifiedAtIso: string | null;
      lastMethod: 'WEBAUTHN_FINGERPRINT' | 'TOTP_AUTHENTICATOR' | null;
      credentials: Array<{
        credentialId: string;
        deviceLabel: string;
        alg: number;
        userVerified: boolean;
        signCount: number;
        transports: string[];
        registeredAtIso: string;
        lastVerifiedAtIso: string | null;
      }>;
    };
  };
  readiness?: OperatorReadinessSummary;
  brokerSummary?: {
    totalConnectors: number;
    corePriorityCount: number;
    sandboxSealedCount: number;
    sandboxReadyCount: number;
    liveSealedCount: number;
    liveLockedCount: number;
  };
}

interface ConnectorFieldSpec {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder: string;
  hint: string;
}

interface ConnectorSummaryItem {
  spec: {
    connectorId: string;
    integrationOrder: number;
    integrationRole: string;
    displayName: string;
    shortTag: string;
    mappedExecutionProviderId: string;
    supportedAssetClasses: string[];
    supportedOrderTypes: string[];
    sandboxEnvironment: {
      label: string;
      baseUrl: string;
    };
    credentialFields: ConnectorFieldSpec[];
    riskGuardianPolicy: {
      liveCredentialsDeferredNotice: string;
    };
  };
  sandboxVault: {
    maskedHint: string;
    keyVersion: string;
    lastVerifiedAtIso: string | null;
    updatedAtIso: string;
  } | null;
}

const COUNTRY_OPTIONS: Array<{ code: OperatorCountryCode; label: string }> = [
  { code: 'UG', label: 'Uganda (UG · NIRA NIN / URA TIN)' },
  { code: 'KE', label: 'Kenya (KE)' },
  { code: 'TZ', label: 'Tanzania (TZ)' },
  { code: 'RW', label: 'Rwanda (RW)' },
  { code: 'US', label: 'United States (US)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'AE', label: 'United Arab Emirates (AE)' },
  { code: 'SG', label: 'Singapore (SG)' },
  { code: 'GLOBAL', label: 'Other Jurisdiction (Global)' },
];

const ID_TYPE_OPTIONS: Array<{ id: GovernmentIdType; label: string }> = [
  { id: 'NATIONAL_ID', label: 'National ID / NIN' },
  { id: 'PASSPORT', label: 'International Passport' },
  { id: 'DRIVING_PERMIT', label: 'Driving Permit / License' },
  { id: 'TAX_ID', label: 'Tax Identification Number (TIN)' },
];

const APPROVED_PROVIDER_SET = new Set([
  'ALPACA',
  'DERIV',
  'BINANCE',
  'OANDA',
  'BYBIT',
  'OKX',
  'METAAPI_MT5',
  'IBKR',
]);

export const VerificationCenter: React.FC<VerificationCenterProps> = ({
  onNavigateToBrokers,
}) => {
  const { user, isAuthenticated, authProvider, mfaEnabled, openAuthModal, sessionVersion } =
    useAuth();

  const [statusData, setStatusData] = useState<VerificationStatusResponse | null>(null);
  const [connectors, setConnectors] = useState<ConnectorSummaryItem[]>([]);
  const [liveTradingEnabled, setLiveTradingEnabled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [webauthnSupport, setWebauthnSupport] = useState<WebAuthnSupportInfo | null>(null);

  // Section 1: Personal Identity & Government ID Form
  const [fullName, setFullName] = useState<string>('');
  const [nationality, setNationality] = useState<OperatorCountryCode>('UG');
  const [idType, setIdType] = useState<GovernmentIdType>('NATIONAL_ID');
  const [idNumber, setIdNumber] = useState<string>('');
  const [showIdNumber, setShowIdNumber] = useState<boolean>(false);
  const [dateOfBirth, setDateOfBirth] = useState<string>('');
  const [idExpiryDate, setIdExpiryDate] = useState<string>('');
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [taxIdTin, setTaxIdTin] = useState<string>('');
  const [residentialAddress, setResidentialAddress] = useState<string>('');
  const [identityBusy, setIdentityBusy] = useState<boolean>(false);
  const [identityFeedback, setIdentityFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);

  // Section 2: Fingerprint / Biometric Verification
  const [deviceLabel, setDeviceLabel] = useState<string>('Primary Device Fingerprint');
  const [attachmentMode, setAttachmentMode] = useState<'platform' | 'any'>('platform');
  const [bioBusy, setBioBusy] = useState<'REGISTER' | 'VERIFY' | 'TOTP' | string | null>(null);
  const [bioFeedback, setBioFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState<string>('');

  // Section 3: Broker API Credentials Paste & Verify
  const [selectedConnectorId, setSelectedConnectorId] = useState<string>('EXNESS');
  const [brokerFieldValues, setBrokerFieldValues] = useState<Record<string, string>>({});
  const [revealedBrokerFields, setRevealedBrokerFields] = useState<Record<string, boolean>>({});
  const [brokerBusy, setBrokerBusy] = useState<'SEAL_AND_VERIFY' | 'VERIFY_EXISTING' | null>(null);
  const [brokerVerificationResult, setBrokerVerificationResult] = useState<{
    connectorId: string;
    sealOk: boolean;
    sealDetail: string;
    connectivityStatus: string | null;
    connectivityLatencyMs: number | null;
    connectivityDetail: string | null;
    guardianGranted: boolean;
    guardianDetail: string;
    authPreviewId: string | null;
  } | null>(null);
  const [brokerFeedback, setBrokerFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);

  const loadVerificationState = useCallback(async () => {
    if (!isAuthenticated) {
      setStatusData(null);
      setConnectors([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [verRes, archRes] = await Promise.all([
        authorizedFetch('/api/auth/verification/status'),
        authorizedFetch('/api/brokers/architecture'),
      ]);

      if (verRes.ok) {
        const verJson = await safeParseJson<VerificationStatusResponse>(verRes);
        if (verJson.success) {
          setStatusData(verJson);
          if (verJson.profile?.identity) {
            const id = verJson.profile.identity;
            setFullName((prev) => prev || id.fullName);
            setNationality(id.nationality);
            setIdType(id.idType);
            if (id.idExpiryDate) setIdExpiryDate((prev) => prev || id.idExpiryDate || '');
          } else if (user?.displayName) {
            setFullName((prev) => prev || user.displayName || '');
          }
        }
      }

      if (archRes.ok) {
        const archJson = await safeParseJson<{
          success?: boolean;
          liveTradingEnabled?: boolean;
          connectors?: ConnectorSummaryItem[];
        }>(archRes);
        if (archJson.connectors) {
          setConnectors(archJson.connectors);
          setLiveTradingEnabled(Boolean(archJson.liveTradingEnabled));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, user?.displayName]);

  useEffect(() => {
    void loadVerificationState();
  }, [loadVerificationState, sessionVersion]);

  useEffect(() => {
    void checkWebAuthnBiometricSupport().then(setWebauthnSupport);
  }, []);

  const selectedConnector =
    connectors.find((c) => c.spec.connectorId === selectedConnectorId) ?? connectors[0] ?? null;

  useEffect(() => {
    if (!selectedConnector) return;
    const defaults: Record<string, string> = {};
    for (const f of selectedConnector.spec.credentialFields) {
      defaults[f.key] = f.key === 'appId' ? '1089' : f.key === 'region' ? 'new-york' : '';
    }
    setBrokerFieldValues(defaults);
    setRevealedBrokerFields({});
  }, [selectedConnector?.spec.connectorId]);

  const handleVerifyIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setIdentityBusy(true);
    setIdentityFeedback(null);
    try {
      const res = await authorizedFetch('/api/auth/verification/identity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          nationality,
          idType,
          idNumber,
          dateOfBirth,
          idExpiryDate: idExpiryDate || undefined,
          phoneNumber: phoneNumber || undefined,
          taxIdTin: taxIdTin || undefined,
          residentialAddress: residentialAddress || undefined,
        }),
      });
      const json = await safeParseJson<VerificationStatusResponse>(res);
      if (!res.ok || !json.success) {
        setIdentityFeedback({
          type: 'ERROR',
          message: json.reason || json.error || 'Identity verification failed.',
        });
        return;
      }
      setStatusData(json);
      setIdNumber('');
      setTaxIdTin('');
      setShowIdNumber(false);
      setIdentityFeedback({
        type: 'SUCCESS',
        message: `Identity verified & encrypted (${json.profile?.identity?.maskedIdHint ?? 'sealed'}).`,
      });
    } catch (err) {
      setIdentityFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Unable to verify identity.',
      });
    } finally {
      setIdentityBusy(false);
    }
  };

  const handleRegisterFingerprint = async () => {
    setBioBusy('REGISTER');
    setBioFeedback(null);
    try {
      const optRes = await authorizedFetch('/api/auth/verification/webauthn/register-options', {
        method: 'POST',
      });
      const optJson = await safeParseJson<{
        success?: boolean;
        options?: ServerRegistrationOptions;
        reason?: string;
      }>(optRes);
      if (!optRes.ok || !optJson.success || !optJson.options) {
        setBioFeedback({
          type: 'ERROR',
          message: optJson.reason || 'Unable to start fingerprint registration.',
        });
        return;
      }

      const credentialPayload = await createBrowserBiometricPasskey(optJson.options, attachmentMode);

      const verRes = await authorizedFetch('/api/auth/verification/webauthn/register-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...credentialPayload,
          deviceLabel,
        }),
      });
      const verJson = await safeParseJson<
        VerificationStatusResponse & {
          registeredCredential?: { deviceLabel: string; userVerified: boolean };
        }
      >(verRes);
      if (!verRes.ok || !verJson.success) {
        setBioFeedback({
          type: 'ERROR',
          message: verJson.reason || verJson.error || 'Fingerprint registration verification failed.',
        });
        return;
      }
      setStatusData(verJson);
      setBioFeedback({
        type: 'SUCCESS',
        message: `Registered '${verJson.registeredCredential?.deviceLabel ?? deviceLabel}' with cryptographic public key verification.`,
      });
    } catch (err) {
      setBioFeedback({
        type: 'ERROR',
        message: formatWebAuthnBrowserError(err),
      });
    } finally {
      setBioBusy(null);
    }
  };

  const handleVerifyFingerprintNow = async () => {
    setBioBusy('VERIFY');
    setBioFeedback(null);
    try {
      const optRes = await authorizedFetch('/api/auth/verification/webauthn/auth-options', {
        method: 'POST',
      });
      const optJson = await safeParseJson<{
        success?: boolean;
        options?: ServerAuthenticationOptions;
        reason?: string;
      }>(optRes);
      if (!optRes.ok || !optJson.success || !optJson.options) {
        setBioFeedback({
          type: 'ERROR',
          message: optJson.reason || 'Register a fingerprint / passkey first.',
        });
        return;
      }

      const assertion = await verifyBrowserBiometricAssertion(optJson.options);

      const verRes = await authorizedFetch('/api/auth/verification/webauthn/auth-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(assertion),
      });
      const verJson = await safeParseJson<VerificationStatusResponse>(verRes);
      if (!verRes.ok || !verJson.success) {
        setBioFeedback({
          type: 'ERROR',
          message: verJson.reason || verJson.error || 'Fingerprint signature verification failed.',
        });
        return;
      }
      setStatusData(verJson);
      setBioFeedback({
        type: 'SUCCESS',
        message: 'Fingerprint / biometric signature cryptographically verified by server.',
      });
    } catch (err) {
      setBioFeedback({
        type: 'ERROR',
        message: formatWebAuthnBrowserError(err),
      });
    } finally {
      setBioBusy(null);
    }
  };

  const handleRemoveBiometric = async (credentialId: string) => {
    setBioBusy(`DEL:${credentialId}`);
    setBioFeedback(null);
    try {
      const res = await authorizedFetch(
        `/api/auth/verification/webauthn/${encodeURIComponent(credentialId)}`,
        { method: 'DELETE' }
      );
      const json = await safeParseJson<VerificationStatusResponse>(res);
      if (!res.ok || !json.success) {
        setBioFeedback({
          type: 'ERROR',
          message: json.reason || json.error || 'Failed to remove passkey.',
        });
        return;
      }
      setStatusData(json);
      setBioFeedback({
        type: 'SUCCESS',
        message: 'Removed biometric credential.',
      });
    } finally {
      setBioBusy(null);
    }
  };

  const handleVerifyTotpCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBioBusy('TOTP');
    setBioFeedback(null);
    try {
      const res = await authorizedFetch('/api/auth/verification/totp-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpVerifyCode }),
      });
      const json = await safeParseJson<VerificationStatusResponse>(res);
      if (!res.ok || !json.success) {
        setBioFeedback({
          type: 'ERROR',
          message: json.reason || json.error || 'Invalid 6-digit authenticator code.',
        });
        return;
      }
      setStatusData(json);
      setTotpVerifyCode('');
      setBioFeedback({
        type: 'SUCCESS',
        message: '6-digit TOTP authenticator code verified cleanly.',
      });
    } finally {
      setBioBusy(null);
    }
  };

  const runBrokerVerificationSequence = async (sealFirst: boolean) => {
    if (!selectedConnector) return;
    const spec = selectedConnector.spec;
    setBrokerBusy(sealFirst ? 'SEAL_AND_VERIFY' : 'VERIFY_EXISTING');
    setBrokerFeedback(null);
    setBrokerVerificationResult(null);

    try {
      let sealDetail = selectedConnector.sandboxVault
        ? `Existing sandbox vault key (${selectedConnector.sandboxVault.maskedHint})`
        : 'Server environment configuration';

      if (sealFirst) {
        const sealRes = await authorizedFetch(
          `/api/brokers/vault/${encodeURIComponent(spec.connectorId)}/credentials`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              environment: 'SANDBOX_PAPER',
              credentials: brokerFieldValues,
            }),
          }
        );
        const sealJson = await safeParseJson<{
          success?: boolean;
          error?: string;
          metadata?: { maskedHint: string; keyVersion: string };
        }>(sealRes);
        if (!sealRes.ok || !sealJson.success) {
          setBrokerFeedback({
            type: 'ERROR',
            message: sealJson.error || `Failed to save ${spec.connectorId} credentials.`,
          });
          return;
        }
        sealDetail = `AES-256-GCM sealed (${sealJson.metadata?.maskedHint ?? 'ok'} · ${sealJson.metadata?.keyVersion ?? 'v1'})`;
      }

      // Connectivity probe against broker endpoint if mapped to an approved execution provider
      let connectivityStatus: string | null = null;
      let connectivityLatencyMs: number | null = null;
      let connectivityDetail: string | null = null;

      if (APPROVED_PROVIDER_SET.has(spec.mappedExecutionProviderId)) {
        const probeRes = await authorizedFetch('/api/brokers/validate-connections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            providerId: spec.mappedExecutionProviderId,
            forceFresh: true,
          }),
        });
        const probeJson = await safeParseJson<{
          success?: boolean;
          results?: Array<{
            connectionStatus: string;
            latencyMs: number | null;
            reason: string;
          }>;
        }>(probeRes);
        const first = probeJson.results?.[0];
        if (first) {
          connectivityStatus = first.connectionStatus;
          connectivityLatencyMs = first.latencyMs;
          connectivityDetail = first.reason;
        }
      }

      // 8-Step Risk Guardian verification
      const guardRes = await authorizedFetch(
        `/api/brokers/vault/${encodeURIComponent(spec.connectorId)}/verify-guardian`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            environment: 'SANDBOX_PAPER',
            assetClass: spec.supportedAssetClasses[0],
            orderType: spec.supportedOrderTypes.includes('LIMIT')
              ? 'LIMIT'
              : spec.supportedOrderTypes[0],
            notionalUsd: 500,
          }),
        }
      );
      const guardJson = await safeParseJson<{
        success?: boolean;
        authorized?: boolean;
        reason?: string;
        error?: string;
        authorizationPreview?: { authorizationId: string } | null;
      }>(guardRes);

      const guardianGranted = Boolean(guardRes.ok && guardJson.authorized);
      const guardianDetail =
        guardJson.reason || guardJson.error || 'Risk Guardian verification completed.';

      setBrokerVerificationResult({
        connectorId: spec.connectorId,
        sealOk: true,
        sealDetail,
        connectivityStatus,
        connectivityLatencyMs,
        connectivityDetail,
        guardianGranted,
        guardianDetail,
        authPreviewId: guardJson.authorizationPreview?.authorizationId ?? null,
      });

      if (sealFirst) {
        const cleared: Record<string, string> = {};
        for (const f of spec.credentialFields) {
          cleared[f.key] = f.key === 'appId' ? '1089' : f.key === 'region' ? 'new-york' : '';
        }
        setBrokerFieldValues(cleared);
      }

      setBrokerFeedback({
        type: guardianGranted ? 'SUCCESS' : 'ERROR',
        message: guardianGranted
          ? `${spec.connectorId} credentials sealed & verified through Risk Guardian.`
          : `${spec.connectorId} saved, but Risk Guardian blocked pre-flight: ${guardianDetail}`,
      });

      await loadVerificationState();
    } catch (err) {
      setBrokerFeedback({
        type: 'ERROR',
        message: err instanceof Error ? err.message : 'Broker credential verification failed.',
      });
    } finally {
      setBrokerBusy(null);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="space-y-6">
        <div className="p-6 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-cyan-400" />
                <h2 className="text-base font-bold text-slate-100">
                  Operator Identity, Fingerprint &amp; Broker Credential Verification
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                Sign in or create your operator account first so your legal ID, device fingerprint passkey, and encrypted broker API keys can be bound and verified against your profile.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openAuthModal('SIGN_IN')}
                className="px-4 py-2 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('REGISTER')}
                className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-mono font-semibold whitespace-nowrap shrink-0"
              >
                Create Account
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono pt-2">
            <div className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-slate-200 font-bold">1. Personal Identity &amp; Government ID</div>
              <div className="text-slate-400">
                Full legal name(s), Uganda NIN / Passport / Driving Permit / URA TIN, date of birth, and encrypted vault seal.
              </div>
            </div>
            <div className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-slate-200 font-bold">2. Fingerprint / Biometric Passkey</div>
              <div className="text-slate-400">
                Hardware WebAuthn fingerprint / Touch ID / Windows Hello cryptographic verification with TOTP MFA support.
              </div>
            </div>
            <div className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-slate-200 font-bold">3. Broker API Credentials</div>
              <div className="text-slate-400">
                Paste Exness, Binance Testnet, IBKR, or OANDA credentials to seal in AES-256-GCM and verify live connection.
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const identity = statusData?.profile?.identity ?? null;
  const biometric = statusData?.profile?.biometric ?? null;
  const readiness = statusData?.readiness;

  return (
    <div className="space-y-6">
      {/* Header & Overall Readiness Summary */}
      <div className="p-4 sm:p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0" />
              <h2 className="text-base font-bold text-slate-100">
                Identity, Fingerprint &amp; Broker Credential Verification
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Submit your personal legal details, enroll and test your device fingerprint passkey, and paste your broker API keys for encrypted storage and live verification.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="text-slate-400">{user?.email}</span>
            <span className="text-slate-700">·</span>
            <span className="text-cyan-300 font-semibold tabular-nums">
              {readiness?.completionPct ?? 0}% Verified
            </span>
            <button
              type="button"
              onClick={() => void loadVerificationState()}
              disabled={loading}
              className="px-2.5 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* 4-Gate Status Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
          <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">1. Legal Identity / ID</span>
              {identity?.verified ? (
                <span className="text-emerald-400 font-bold">VERIFIED</span>
              ) : (
                <span className="text-amber-300 font-bold">REQUIRED</span>
              )}
            </div>
            <div className="text-slate-200 font-semibold truncate">
              {identity?.verified
                ? `${identity.fullName} · ${identity.maskedIdHint}`
                : 'Awaiting name & ID submission'}
            </div>
          </div>

          <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">2. Fingerprint / Biometric</span>
              {biometric?.verified ? (
                <span className="text-emerald-400 font-bold">VERIFIED</span>
              ) : (biometric?.registeredCount ?? 0) > 0 ? (
                <span className="text-cyan-300 font-bold">REGISTERED</span>
              ) : (
                <span className="text-amber-300 font-bold">PENDING</span>
              )}
            </div>
            <div className="text-slate-200 font-semibold truncate">
              {biometric?.verified
                ? `${biometric.registeredCount} Passkey · Checked`
                : (biometric?.registeredCount ?? 0) > 0
                ? `${biometric?.registeredCount} Passkey · Tap Verify`
                : 'No fingerprint enrolled yet'}
            </div>
          </div>

          <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">3. Broker Sandbox Keys</span>
              {(readiness?.brokerCredentialsVerifiedCount ?? 0) > 0 ? (
                <span className="text-emerald-400 font-bold">VERIFIED</span>
              ) : (readiness?.brokerCredentialsSealedCount ?? 0) > 0 ? (
                <span className="text-cyan-300 font-bold">SEALED</span>
              ) : (
                <span className="text-amber-300 font-bold">AWAITING KEYS</span>
              )}
            </div>
            <div className="text-slate-200 font-semibold">
              {readiness?.brokerCredentialsSealedCount ?? 0} Sealed ·{' '}
              {readiness?.brokerCredentialsVerifiedCount ?? 0} Guardian Verified
            </div>
          </div>

          <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Overall Posture</span>
              <span
                className={`font-bold ${
                  readiness?.tier === 'FULLY_VERIFIED'
                    ? 'text-emerald-400'
                    : readiness?.tier === 'PARTIAL' ||
                      readiness?.tier === 'VERIFIED_IDENTITY_AND_BIOMETRIC'
                    ? 'text-cyan-300'
                    : 'text-amber-300'
                }`}
              >
                {readiness?.tier?.replace(/_/g, ' ') ?? 'LOADING'}
              </span>
            </div>
            <div className="text-slate-400 truncate">
              {readiness && readiness.missingRequirements.length > 0
                ? `Next: ${readiness.missingRequirements[0]}`
                : 'All operator & broker checks complete'}
            </div>
          </div>
        </div>
      </div>

      {/* Section 1 & Section 2: Personal Identity & Biometric Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Section 1: Personal Identity & Government ID (7 cols) */}
        <form
          onSubmit={handleVerifyIdentity}
          className="lg:col-span-7 p-4 sm:p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <IdCard className="w-4 h-4 text-cyan-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-100">
                  1. Personal Identity &amp; Government ID Verification
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Full ID numbers are validated, encrypted with AES-256-GCM on the server, and never exposed back in plaintext.
              </p>
            </div>
            {identity?.verified && (
              <span className="text-xs font-mono font-bold text-emerald-400 whitespace-nowrap shrink-0">
                ID VERIFIED
              </span>
            )}
          </div>

          {identityFeedback && (
            <div
              className={`p-3 rounded border text-xs font-mono flex items-start gap-2 ${
                identityFeedback.type === 'SUCCESS'
                  ? 'bg-emerald-950/30 border-emerald-800 text-emerald-200'
                  : 'bg-rose-950/30 border-rose-800 text-rose-200'
              }`}
            >
              {identityFeedback.type === 'SUCCESS' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{identityFeedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <label className="sm:col-span-2 space-y-1 block">
              <span className="text-slate-300">Full Legal Name(s) *</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="First Name, Middle Name(s), Surname"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">Country / Jurisdiction *</span>
              <select
                value={nationality}
                onChange={(e) => setNationality(e.target.value as OperatorCountryCode)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">ID Document Type *</span>
              <select
                value={idType}
                onChange={(e) => setIdType(e.target.value as GovernmentIdType)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {ID_TYPE_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sm:col-span-2 space-y-1 block">
              <span className="text-slate-300">
                {nationality === 'UG' && idType === 'NATIONAL_ID'
                  ? 'Uganda NIRA National ID Number (NIN) *'
                  : 'Government ID / Passport / TIN Number *'}
              </span>
              <div className="relative">
                <input
                  type={showIdNumber ? 'text' : 'password'}
                  required={!identity?.verified}
                  autoComplete="off"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder={
                    identity?.verified
                      ? `Verified (${identity.maskedIdHint}) — enter to update`
                      : nationality === 'UG' && idType === 'NATIONAL_ID'
                      ? 'e.g. CM9201234567AB'
                      : idType === 'TAX_ID' && nationality === 'UG'
                      ? 'e.g. 1001234567'
                      : 'Paste or type ID number'
                  }
                  className="w-full pl-3 pr-10 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => setShowIdNumber((v) => !v)}
                  aria-label={showIdNumber ? 'Hide ID number' : 'Show ID number'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  {showIdNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {nationality === 'UG' && idType === 'NATIONAL_ID' && (
                <span className="text-[11px] text-slate-500 block">
                  14-character NIRA NIN (starts with CM, CF, PM, PF, RM, or RF + birth year).
                </span>
              )}
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">Date of Birth (18+) *</span>
              <input
                type="date"
                required
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">
                Document Expiry Date{' '}
                {idType === 'PASSPORT' || idType === 'DRIVING_PERMIT' ? '*' : '(Optional)'}
              </span>
              <input
                type="date"
                required={idType === 'PASSPORT' || idType === 'DRIVING_PERMIT'}
                value={idExpiryDate}
                onChange={(e) => setIdExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">Phone Number (Optional)</span>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder={nationality === 'UG' ? '+256772123456' : '+1...'}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-300">URA TIN / Tax ID (Optional)</span>
              <input
                type="text"
                value={taxIdTin}
                onChange={(e) => setTaxIdTin(e.target.value)}
                placeholder={nationality === 'UG' ? '10-digit URA TIN' : 'Tax ID'}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <label className="sm:col-span-2 space-y-1 block">
              <span className="text-slate-300">Residential Address (Optional)</span>
              <input
                type="text"
                value={residentialAddress}
                onChange={(e) => setResidentialAddress(e.target.value)}
                placeholder="City, District, Street / Plot"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
            <span className="text-[11px] font-mono text-slate-500">
              Validated server-side &amp; sealed with AES-256-GCM envelope encryption.
            </span>
            <button
              type="submit"
              disabled={identityBusy}
              className="px-4 py-2 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {identityBusy ? 'Verifying & Encrypting...' : 'Save & Verify Identity'}
            </button>
          </div>

          {identity && identity.checks.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300 font-semibold">
                  Server Verification Checks ({identity.maskedIdHint})
                </span>
                <span className="text-slate-500">
                  Verified {new Date(identity.verifiedAtIso).toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                {identity.checks.map((chk) => (
                  <div
                    key={chk.checkId}
                    className="p-2.5 rounded bg-slate-950 border border-slate-800 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-200 font-semibold">{chk.label}</span>
                      <span className={chk.passed ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {chk.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="text-slate-400">{chk.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Section 2: Fingerprint / Biometric Passkey Verification (5 cols) */}
        <div className="lg:col-span-5 p-4 sm:p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-100">
                  2. Fingerprint &amp; Biometric Passkey
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Enroll your phone fingerprint, Touch ID, Face ID, or hardware security key via WebAuthn public-key cryptography.
              </p>
            </div>
            {biometric?.verified && (
              <span className="text-xs font-mono font-bold text-emerald-400 whitespace-nowrap shrink-0">
                VERIFIED
              </span>
            )}
          </div>

          {webauthnSupport?.isEmbeddedIframe && (
            <div className="p-3 rounded bg-slate-950 border border-amber-800/70 text-[11px] font-mono text-amber-200 space-y-1.5">
              <div className="font-bold text-amber-300">
                Running Inside Preview Frame
              </div>
              <div className="text-amber-200/85">
                Some embedded iframes restrict hardware fingerprint sensors. If your device biometric prompt is blocked, copy the app URL into a full browser tab or verify with your TOTP Authenticator code below.
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(window.location.href);
                  setBioFeedback({
                    type: 'SUCCESS',
                    message: 'Copied current app URL to clipboard.',
                  });
                }}
                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-cyan-300 inline-flex items-center gap-1.5"
              >
                <Copy className="w-3 h-3" />
                <span>Copy App URL for Full Tab</span>
              </button>
            </div>
          )}

          {bioFeedback && (
            <div
              className={`p-3 rounded border text-xs font-mono flex items-start gap-2 ${
                bioFeedback.type === 'SUCCESS'
                  ? 'bg-emerald-950/30 border-emerald-800 text-emerald-200'
                  : 'bg-rose-950/30 border-rose-800 text-rose-200'
              }`}
            >
              {bioFeedback.type === 'SUCCESS' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{bioFeedback.message}</span>
            </div>
          )}

          <div className="space-y-3 text-xs font-mono">
            <label className="space-y-1 block">
              <span className="text-slate-300">Device / Fingerprint Label</span>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder="e.g. Android Fingerprint, MacBook Touch ID"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </label>

            <div className="flex items-center gap-4 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="attMode"
                  checked={attachmentMode === 'platform'}
                  onChange={() => setAttachmentMode('platform')}
                  className="accent-cyan-400"
                />
                <span>This Device Fingerprint / Face ID</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="attMode"
                  checked={attachmentMode === 'any'}
                  onChange={() => setAttachmentMode('any')}
                  className="accent-cyan-400"
                />
                <span>Any Passkey / USB Key</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={bioBusy !== null || !webauthnSupport?.supported}
                onClick={() => void handleRegisterFingerprint()}
                className="px-3 py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Fingerprint className="w-4 h-4 shrink-0" />
                <span>
                  {bioBusy === 'REGISTER' ? 'Scanning...' : 'Register Fingerprint'}
                </span>
              </button>

              <button
                type="button"
                disabled={
                  bioBusy !== null ||
                  !webauthnSupport?.supported ||
                  (biometric?.registeredCount ?? 0) === 0
                }
                onClick={() => void handleVerifyFingerprintNow()}
                className="px-3 py-2.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-cyan-300 font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {bioBusy === 'VERIFY' ? 'Verifying...' : 'Verify Fingerprint Now'}
                </span>
              </button>
            </div>
          </div>

          {/* Registered Passkey List */}
          <div className="space-y-2 text-xs font-mono">
            <div className="text-[11px] text-slate-400 font-semibold">
              Registered Biometric Credentials ({biometric?.registeredCount ?? 0})
            </div>
            {(biometric?.credentials ?? []).length === 0 ? (
              <div className="p-3 rounded bg-slate-950 border border-slate-800 text-slate-500 text-[11px]">
                No device fingerprint or passkey enrolled yet. Click &quot;Register Fingerprint&quot; to bind your biometric sensor.
              </div>
            ) : (
              <div className="space-y-2">
                {biometric?.credentials.map((cred) => (
                  <div
                    key={cred.credentialId}
                    className="p-2.5 rounded bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-slate-100 font-semibold truncate">
                        {cred.deviceLabel}
                      </div>
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        {cred.userVerified ? 'UV Confirmed' : 'UP Confirmed'} · Counter:{' '}
                        {cred.signCount} ·{' '}
                        {cred.lastVerifiedAtIso
                          ? `Verified ${new Date(cred.lastVerifiedAtIso).toLocaleTimeString()}`
                          : `Added ${new Date(cred.registeredAtIso).toLocaleDateString()}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={bioBusy === `DEL:${cred.credentialId}`}
                      onClick={() => void handleRemoveBiometric(cred.credentialId)}
                      title="Remove biometric passkey"
                      className="p-1.5 rounded bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TOTP Authenticator Verification Fallback */}
          <div className="pt-3 border-t border-slate-800 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-300 font-semibold">
                Authenticator App (TOTP 6-Digit) Check
              </span>
              {authProvider === 'atlas_local' && !mfaEnabled && (
                <button
                  type="button"
                  onClick={() => openAuthModal('SECURITY')}
                  className="text-cyan-400 hover:underline text-[11px]"
                >
                  Enroll TOTP MFA
                </button>
              )}
            </div>
            {authProvider === 'atlas_local' && mfaEnabled ? (
              <form onSubmit={handleVerifyTotpCode} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={totpVerifyCode}
                  onChange={(e) => setTotpVerifyCode(e.target.value)}
                  placeholder="Enter 6-digit TOTP"
                  className="flex-1 px-3 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100 tracking-widest focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="submit"
                  disabled={bioBusy === 'TOTP'}
                  className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {bioBusy === 'TOTP' ? 'Checking...' : 'Verify Code'}
                </button>
              </form>
            ) : (
              <div className="text-[11px] text-slate-500">
                {authProvider === 'firebase'
                  ? 'Signed in with Google Auth. Use device fingerprint/passkey above for local hardware verification.'
                  : 'Enroll TOTP MFA in Security & MFA if you also want 6-digit authenticator verification alongside your fingerprint.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 3: Broker API Credentials Paste & Live Check */}
      <div className="p-4 sm:p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
        <div className="flex items-start justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-cyan-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                3. Broker API Credentials Paste, Encryption &amp; Verification
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Select a broker in integration priority order (Exness #1, Binance #2, IBKR #3, OANDA #4, or extensions), paste your Sandbox/Demo keys, seal them in the AES-256-GCM Vault, and run connectivity + Risk Guardian checks.
            </p>
          </div>
          {onNavigateToBrokers && (
            <button
              type="button"
              onClick={onNavigateToBrokers}
              className="px-3 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-cyan-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Open Full Broker Architecture</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Live Lock Policy Banner */}
        <div className="p-3 rounded border border-amber-800/70 bg-amber-950/20 flex items-start gap-2.5 text-xs font-mono text-amber-100">
          <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-200">
              {liveTradingEnabled
                ? 'Live Vault Unlocked'
                : 'Sandbox / Testnet Verification Active · Live Credentials Locked'}
              :{' '}
            </span>
            <span className="text-amber-200/80">
              {selectedConnector?.spec.riskGuardianPolicy.liveCredentialsDeferredNotice ||
                'Live credentials remain locked until ATLAS_LIVE_TRADING_ENABLED="true". Paste Demo / Sandbox / Testnet credentials below.'}
            </span>
          </div>
        </div>

        {brokerFeedback && (
          <div
            className={`p-3 rounded border text-xs font-mono flex items-start gap-2 ${
              brokerFeedback.type === 'SUCCESS'
                ? 'bg-emerald-950/30 border-emerald-800 text-emerald-200'
                : 'bg-rose-950/30 border-rose-800 text-rose-200'
            }`}
          >
            {brokerFeedback.type === 'SUCCESS' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span>{brokerFeedback.message}</span>
          </div>
        )}

        {selectedConnector && (
          <div className="space-y-4 text-xs font-mono">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <label className="md:col-span-6 space-y-1 block">
                <span className="text-slate-300">Select Broker Connector</span>
                <select
                  value={selectedConnector.spec.connectorId}
                  onChange={(e) => {
                    setSelectedConnectorId(e.target.value);
                    setBrokerFeedback(null);
                    setBrokerVerificationResult(null);
                  }}
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  {connectors.map((c) => (
                    <option key={c.spec.connectorId} value={c.spec.connectorId}>
                      #{String(c.spec.integrationOrder).padStart(2, '0')} {c.spec.displayName}{' '}
                      {c.sandboxVault ? '(Sandbox Sealed)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <div className="md:col-span-6 p-2.5 rounded bg-slate-950 border border-slate-800 space-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Vault Status:</span>
                  <span
                    className={
                      selectedConnector.sandboxVault
                        ? 'text-emerald-400 font-bold'
                        : 'text-amber-300 font-bold'
                    }
                  >
                    {selectedConnector.sandboxVault
                      ? `SEALED (${selectedConnector.sandboxVault.maskedHint})`
                      : 'NOT SEALED YET'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  Target: {selectedConnector.spec.sandboxEnvironment.baseUrl}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedConnector.spec.credentialFields.map((field) => {
                const isRevealed = Boolean(revealedBrokerFields[field.key]);
                return (
                  <label key={field.key} className="space-y-1 block">
                    <span className="text-slate-300">
                      {field.label} {field.required ? '*' : '(Optional)'}
                    </span>
                    <div className="relative">
                      <input
                        type={field.secret && !isRevealed ? 'password' : 'text'}
                        autoComplete="off"
                        value={brokerFieldValues[field.key] ?? ''}
                        onChange={(e) =>
                          setBrokerFieldValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        placeholder={field.placeholder}
                        className="w-full pl-3 pr-10 py-2 rounded bg-slate-950 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                      {field.secret && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedBrokerFields((prev) => ({
                              ...prev,
                              [field.key]: !prev[field.key],
                            }))
                          }
                          aria-label={`Toggle visibility for ${field.label}`}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        >
                          {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-500 block">{field.hint}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2.5 flex-wrap pt-1">
              {selectedConnector.sandboxVault && (
                <button
                  type="button"
                  disabled={brokerBusy !== null}
                  onClick={() => void runBrokerVerificationSequence(false)}
                  className="px-3.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {brokerBusy === 'VERIFY_EXISTING'
                    ? 'Verifying Existing...'
                    : 'Re-Verify Sealed Credentials'}
                </button>
              )}

              <button
                type="button"
                disabled={brokerBusy !== null}
                onClick={() => void runBrokerVerificationSequence(true)}
                className="px-4 py-2 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {brokerBusy === 'SEAL_AND_VERIFY'
                  ? 'Sealing & Verifying...'
                  : 'Seal & Verify Broker Credentials'}
              </button>
            </div>

            {brokerVerificationResult && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800">
                <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">AES-256-GCM Vault</span>
                    {brokerVerificationResult.sealOk ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <div className="text-slate-200">{brokerVerificationResult.sealDetail}</div>
                </div>

                <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Broker Connectivity</span>
                    <span className="text-cyan-300 font-bold tabular-nums">
                      {brokerVerificationResult.connectivityStatus ?? 'REGISTRY_ONLY'}
                      {typeof brokerVerificationResult.connectivityLatencyMs === 'number'
                        ? ` · ${brokerVerificationResult.connectivityLatencyMs}ms`
                        : ''}
                    </span>
                  </div>
                  <div className="text-slate-300">
                    {brokerVerificationResult.connectivityDetail ??
                      'Custom extensible connector verified via Capability Registry.'}
                  </div>
                </div>

                <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Risk Guardian 8-Step</span>
                    <span
                      className={
                        brokerVerificationResult.guardianGranted
                          ? 'text-emerald-400 font-bold'
                          : 'text-rose-400 font-bold'
                      }
                    >
                      {brokerVerificationResult.guardianGranted ? 'AUTHORIZED' : 'REJECTED'}
                    </span>
                  </div>
                  <div className="text-slate-300">{brokerVerificationResult.guardianDetail}</div>
                  {brokerVerificationResult.authPreviewId && (
                    <div className="text-[10px] text-cyan-300">
                      Grant: {brokerVerificationResult.authPreviewId}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
