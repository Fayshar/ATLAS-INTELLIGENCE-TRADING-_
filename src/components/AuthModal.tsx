import React, { useEffect, useState } from 'react';
import { useAuth, AuthModalTab } from '../contexts/AuthContext';
import { validatePasswordStrength } from '../domain/authSecurity';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
  X,
  AlertTriangle,
  Fingerprint,
} from 'lucide-react';

interface AuthModalProps {
  onOpenVerificationCenter?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onOpenVerificationCenter }) => {
  const {
    user,
    isAuthenticated,
    authProvider,
    operatorRole,
    roleLabel,
    mfaEnabled,
    remainingBackupCodes,
    authError,
    signingIn,
    authModalOpen,
    authModalTab,
    openAuthModal,
    closeAuthModal,
    signInWithGoogle,
    loginWithCredentials,
    verifyMfaLogin,
    registerWithCredentials,
    setupMfa,
    confirmMfaSetup,
    disableMfa,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthModalTab>(authModalTab);
  const [feedback, setFeedback] = useState<{ type: 'ERROR' | 'SUCCESS'; message: string } | null>(null);

  // Sign-In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaLoginCode, setMfaLoginCode] = useState('');

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<'TRADER' | 'QUANT_ANALYST'>('TRADER');

  // MFA Setup / Disable state
  const [pendingSecret, setPendingSecret] = useState<string | null>(null);
  const [pendingOtpUri, setPendingOtpUri] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [issuedBackupCodes, setIssuedBackupCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  useEffect(() => {
    setActiveTab(authModalTab);
    setFeedback(null);
  }, [authModalTab, authModalOpen]);

  if (!authModalOpen) return null;

  const pwStrength = validatePasswordStrength(regPassword);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await loginWithCredentials(loginEmail, loginPassword);
    if (!res.ok) {
      setFeedback({ type: 'ERROR', message: res.reason || 'Sign-in rejected.' });
      return;
    }
    if (res.mfaRequired && res.challengeToken) {
      setChallengeToken(res.challengeToken);
      setMfaLoginCode('');
      return;
    }
    setLoginPassword('');
  };

  const handleMfaChallengeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setFeedback(null);
    const res = await verifyMfaLogin(challengeToken, mfaLoginCode);
    if (!res.ok) {
      setFeedback({ type: 'ERROR', message: res.reason || 'Invalid MFA code.' });
      return;
    }
    setChallengeToken(null);
    setLoginPassword('');
    setMfaLoginCode('');
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await registerWithCredentials({
      email: regEmail,
      displayName: regName,
      password: regPassword,
      role: regRole,
    });
    if (!res.ok) {
      setFeedback({ type: 'ERROR', message: res.reason || 'Registration failed.' });
      return;
    }
    setRegPassword('');
  };

  const handleStartMfaSetup = async () => {
    setMfaBusy(true);
    setFeedback(null);
    try {
      const res = await setupMfa();
      if (!res.ok || !res.secret || !res.otpauthUri) {
        setFeedback({ type: 'ERROR', message: res.reason || 'Unable to generate MFA secret.' });
        return;
      }
      setPendingSecret(res.secret);
      setPendingOtpUri(res.otpauthUri);
      setVerifyCode('');
      setIssuedBackupCodes(null);
    } finally {
      setMfaBusy(false);
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setFeedback(null);
    try {
      const res = await confirmMfaSetup(verifyCode);
      if (!res.ok) {
        setFeedback({ type: 'ERROR', message: res.reason || 'Verification failed.' });
        return;
      }
      setPendingSecret(null);
      setPendingOtpUri(null);
      setVerifyCode('');
      setIssuedBackupCodes(res.backupCodes ?? []);
      setFeedback({
        type: 'SUCCESS',
        message: 'TOTP MFA is now active. Save your single-use recovery codes below.',
      });
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setFeedback(null);
    try {
      const res = await disableMfa(disablePw, disableCode);
      if (!res.ok) {
        setFeedback({ type: 'ERROR', message: res.reason || 'Could not disable MFA.' });
        return;
      }
      setDisablePw('');
      setDisableCode('');
      setIssuedBackupCodes(null);
      setFeedback({ type: 'SUCCESS', message: 'TOTP MFA has been disabled on your account.' });
    } finally {
      setMfaBusy(false);
    }
  };

  const copyText = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    setFeedback({ type: 'SUCCESS', message: `${label} copied to clipboard.` });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                ATLAS Operator Authentication &amp; MFA
              </h3>
              <p className="text-[11px] font-mono text-slate-400">
                Scrypt Salted Credentials · RBAC Governance · RFC 6238 TOTP
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close authentication dialog"
            className="p-1 text-slate-400 hover:text-slate-100 rounded border border-transparent hover:border-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 border-b border-slate-800 bg-slate-950/60 text-xs font-mono">
          <button
            type="button"
            onClick={() => {
              setChallengeToken(null);
              openAuthModal('SIGN_IN');
            }}
            className={`py-2.5 px-3 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'SIGN_IN'
                ? 'text-cyan-400 border-b-2 border-cyan-400 bg-slate-900/60'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => openAuthModal('REGISTER')}
            className={`py-2.5 px-3 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'REGISTER'
                ? 'text-cyan-400 border-b-2 border-cyan-400 bg-slate-900/60'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => openAuthModal('SECURITY')}
            className={`py-2.5 px-3 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'SECURITY'
                ? 'text-cyan-400 border-b-2 border-cyan-400 bg-slate-900/60'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Security &amp; MFA
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {(feedback || authError) && (
            <div
              className={`p-3 rounded border text-xs font-mono flex items-start gap-2 ${
                feedback?.type === 'SUCCESS'
                  ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                  : 'bg-rose-950/40 border-rose-800 text-rose-300'
              }`}
            >
              {feedback?.type === 'SUCCESS' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback?.message || authError}</span>
            </div>
          )}

          {activeTab === 'SIGN_IN' && !challengeToken && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">
                  Operator Email
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="operator@atlas.inst"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={signingIn}
                className="w-full py-2.5 px-4 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                <span>{signingIn ? 'Verifying Credentials...' : 'Sign In with ATLAS Credentials'}</span>
              </button>

              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] font-mono">
                  <span className="px-2 bg-slate-900 text-slate-500">OR</span>
                </div>
              </div>

              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="w-full py-2 px-4 rounded bg-slate-950 border border-slate-700 hover:border-cyan-500 text-slate-200 text-xs font-mono font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <span>Continue with Google Sign-In (Firebase)</span>
              </button>
            </form>
          )}

          {activeTab === 'SIGN_IN' && challengeToken && (
            <form onSubmit={handleMfaChallengeSubmit} className="space-y-4">
              <div className="p-3 rounded bg-slate-950 border border-cyan-900/60 text-xs font-mono text-slate-300 space-y-1">
                <div className="text-cyan-400 font-bold">Two-Factor Authentication Required</div>
                <div>
                  Enter the 6-digit TOTP code from your authenticator app or an 8-character single-use backup recovery code.
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">
                  Authenticator or Backup Code
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={mfaLoginCode}
                  onChange={(e) => setMfaLoginCode(e.target.value)}
                  placeholder="123456 or ABCD-EF12"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono tracking-widest"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChallengeToken(null);
                    setMfaLoginCode('');
                  }}
                  className="px-4 py-2 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-slate-300 hover:text-white"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="flex-1 py-2 px-4 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold transition-colors disabled:opacity-50"
                >
                  {signingIn ? 'Verifying Code...' : 'Verify & Unlock Session'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'REGISTER' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Alex Mercer"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="alex.mercer@atlas.inst"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">
                  Desk Role (RBAC)
                </label>
                <select
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value as 'TRADER' | 'QUANT_ANALYST')}
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                >
                  <option value="TRADER">Trader — Execution Desk, Paper OMS, Risk Limits</option>
                  <option value="QUANT_ANALYST">Analyst — Research, Backtesting, Alpha Calibration</option>
                </select>
                <p className="text-[11px] font-mono text-slate-500 mt-1">
                  Privileged Owner/Developer and Risk Officer roles are assigned via Control Plane governance.
                </p>
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-cyan-500 font-mono"
                />
                <div className="grid grid-cols-2 gap-1 mt-2 text-[11px] font-mono">
                  {[
                    { label: '10+ characters', met: regPassword.length >= 10 },
                    { label: 'Uppercase & lowercase', met: /[A-Z]/.test(regPassword) && /[a-z]/.test(regPassword) },
                    { label: 'At least 1 number', met: /[0-9]/.test(regPassword) },
                    { label: 'At least 1 symbol', met: /[^A-Za-z0-9]/.test(regPassword) },
                  ].map((req) => (
                    <div
                      key={req.label}
                      className={req.met ? 'text-emerald-400' : 'text-slate-500'}
                    >
                      {req.met ? '✓' : '○'} {req.label}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={signingIn || !pwStrength.valid}
                className="w-full py-2.5 px-4 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-mono font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{signingIn ? 'Creating Account...' : 'Create Operator Account'}</span>
              </button>
            </form>
          )}

          {activeTab === 'SECURITY' && (
            <div className="space-y-4">
              {!isAuthenticated || !user ? (
                <div className="p-4 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-400 space-y-2">
                  <div>Sign in with ATLAS credentials to enroll and manage TOTP Multi-Factor Authentication.</div>
                  <button
                    type="button"
                    onClick={() => openAuthModal('SIGN_IN')}
                    className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                  >
                    Go to Sign In
                  </button>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-1.5 text-xs font-mono">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Operator:</span>
                      <span className="text-slate-100 font-semibold">{user.email}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">RBAC Role:</span>
                      <span className="text-cyan-400 font-bold">
                        {roleLabel} ({operatorRole})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">TOTP MFA:</span>
                      <span
                        className={`font-bold ${
                          mfaEnabled
                            ? 'text-emerald-400'
                            : authProvider === 'firebase'
                            ? 'text-cyan-300'
                            : 'text-amber-400'
                        }`}
                      >
                        {mfaEnabled
                          ? `ENABLED (${remainingBackupCodes} backup codes left)`
                          : authProvider === 'firebase'
                          ? 'GOOGLE ACCOUNT MANAGED'
                          : 'DISABLED'}
                      </span>
                    </div>
                  </div>

                  {onOpenVerificationCenter && (
                    <button
                      type="button"
                      onClick={() => {
                        closeAuthModal();
                        onOpenVerificationCenter();
                      }}
                      className="w-full py-2.5 px-4 rounded bg-slate-950 hover:bg-slate-800 border border-cyan-800/80 hover:border-cyan-500 text-cyan-300 text-xs font-mono font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Fingerprint className="w-4 h-4 text-emerald-400" />
                      <span>Open Identity, Fingerprint &amp; Broker Verification Center</span>
                    </button>
                  )}

                  {authProvider === 'firebase' && (
                    <div className="p-3 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-slate-400">
                      You are authenticated via Google Sign-In. To manage ATLAS-native RFC 6238 TOTP MFA and backup recovery codes, register or sign in with ATLAS credentials.
                    </div>
                  )}

                  {authProvider === 'atlas_local' && !mfaEnabled && !pendingSecret && (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-300">
                        TOTP MFA protects session logins and is required before arming <code className="text-cyan-300">GUARDED_LIVE_GATED</code> broker adapters.
                      </p>
                      <button
                        type="button"
                        disabled={mfaBusy}
                        onClick={handleStartMfaSetup}
                        className="w-full py-2.5 px-4 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>{mfaBusy ? 'Generating Secret...' : 'Enroll TOTP Authenticator MFA'}</span>
                      </button>
                    </div>
                  )}

                  {authProvider === 'atlas_local' && pendingSecret && pendingOtpUri && (
                    <form onSubmit={handleConfirmMfa} className="space-y-3 p-3.5 rounded bg-slate-950 border border-slate-800">
                      <div className="text-xs font-mono text-cyan-300 font-bold">
                        Step 1: Add Secret to Authenticator App (Google Authenticator / Authy / 1Password)
                      </div>
                      <div className="flex items-center justify-between gap-2 p-2 rounded bg-slate-900 border border-slate-800 text-xs font-mono">
                        <span className="text-slate-100 select-all break-all">{pendingSecret}</span>
                        <button
                          type="button"
                          onClick={() => copyText(pendingSecret, 'TOTP Secret')}
                          className="p-1.5 text-slate-400 hover:text-cyan-300 shrink-0"
                          title="Copy Base32 Secret"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                        <span className="truncate">{pendingOtpUri}</span>
                        <button
                          type="button"
                          onClick={() => copyText(pendingOtpUri, 'otpauth URI')}
                          className="text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                        >
                          Copy URI
                        </button>
                      </div>

                      <div className="pt-2 border-t border-slate-800 space-y-2">
                        <label className="block text-xs font-mono text-slate-300">
                          Step 2: Enter 6-digit code generated by your app
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={verifyCode}
                            onChange={(e) => setVerifyCode(e.target.value)}
                            placeholder="123456"
                            className="flex-1 px-3 py-2 rounded bg-slate-900 border border-slate-700 text-sm text-slate-100 font-mono tracking-widest focus:outline-none focus:border-cyan-500"
                          />
                          <button
                            type="submit"
                            disabled={mfaBusy}
                            className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold whitespace-nowrap disabled:opacity-50"
                          >
                            {mfaBusy ? 'Activating...' : 'Verify & Enable'}
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {issuedBackupCodes && issuedBackupCodes.length > 0 && (
                    <div className="p-3.5 rounded bg-emerald-950/30 border border-emerald-800/80 space-y-2">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="font-bold text-emerald-300">
                          Single-Use Backup Recovery Codes
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText((issuedBackupCodes ?? []).join('\n'), 'Backup Codes')}
                          className="flex items-center gap-1 text-emerald-300 hover:underline"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy All</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-xs font-mono tabular-nums">
                        {issuedBackupCodes.map((c) => (
                          <div
                            key={c}
                            className="px-2.5 py-1 rounded bg-slate-950 border border-emerald-900/60 text-slate-100 text-center"
                          >
                            {c}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {authProvider === 'atlas_local' && mfaEnabled && (
                    <form
                      onSubmit={handleDisableMfa}
                      className="p-3.5 rounded bg-slate-950 border border-slate-800 space-y-2.5"
                    >
                      <div className="text-xs font-mono font-semibold text-rose-300">
                        Disable TOTP MFA
                      </div>
                      <input
                        type="password"
                        required
                        value={disablePw}
                        onChange={(e) => setDisablePw(e.target.value)}
                        placeholder="Current Password"
                        className="w-full px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100 font-mono focus:outline-none focus:border-rose-500"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={disableCode}
                          onChange={(e) => setDisableCode(e.target.value)}
                          placeholder="6-digit TOTP Code"
                          className="flex-1 px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-100 font-mono focus:outline-none focus:border-rose-500"
                        />
                        <button
                          type="submit"
                          disabled={mfaBusy}
                          className="px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 text-white text-xs font-mono font-semibold whitespace-nowrap disabled:opacity-50"
                        >
                          {mfaBusy ? 'Disabling...' : 'Disable MFA'}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
