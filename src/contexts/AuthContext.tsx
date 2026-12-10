import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from '../lib/firebase';
import { ensureUserProfile } from '../lib/atlasPersistence';
import {
  AtlasPermission,
  OperatorRole,
  PERMISSION_MATRIX,
  ROLE_DISPLAY_LABELS,
} from '../domain/authSecurity';
import {
  authorizedFetch,
  clearStoredAtlasToken,
  getStoredAtlasToken,
  safeParseJson,
  setStoredAtlasToken,
} from '../lib/apiClient';

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export type AuthModalTab = 'SIGN_IN' | 'REGISTER' | 'SECURITY';

interface AuthContextValue {
  user: AuthUserSummary | null;
  firebaseUser: User | null;
  isAuthenticated: boolean;
  authProvider: 'atlas_local' | 'firebase' | null;
  authReady: boolean;
  operatorRole: OperatorRole;
  roleLabel: string;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  remainingBackupCodes: number;
  permissions: readonly AtlasPermission[];
  authError: string | null;
  signingIn: boolean;
  sessionVersion: number;
  authModalOpen: boolean;
  authModalTab: AuthModalTab;
  openAuthModal: (tab?: AuthModalTab) => void;
  closeAuthModal: () => void;
  signIn: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  loginWithCredentials: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; mfaRequired?: boolean; challengeToken?: string; reason?: string }>;
  verifyMfaLogin: (
    challengeToken: string,
    code: string
  ) => Promise<{ ok: boolean; reason?: string }>;
  registerWithCredentials: (params: {
    email: string;
    displayName: string;
    password: string;
    role: 'TRADER' | 'QUANT_ANALYST';
  }) => Promise<{ ok: boolean; reason?: string }>;
  setupMfa: () => Promise<{ ok: boolean; secret?: string; otpauthUri?: string; reason?: string }>;
  confirmMfaSetup: (
    code: string
  ) => Promise<{ ok: boolean; backupCodes?: string[]; reason?: string }>;
  disableMfa: (password: string, code: string) => Promise<{ ok: boolean; reason?: string }>;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [localPrincipal, setLocalPrincipal] = useState<{
    uid: string;
    email: string;
    displayName: string;
    role: OperatorRole;
    roleLabel: string;
    mfaEnabled: boolean;
    mfaVerified: boolean;
    remainingBackupCodes: number;
    permissions: readonly AtlasPermission[];
  } | null>(null);
  const [firebaseRole, setFirebaseRole] = useState<OperatorRole>('TRADER');
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [sessionVersion, setSessionVersion] = useState<number>(0);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('SIGN_IN');

  const fetchServerPrincipal = useCallback(async (token?: string) => {
    const activeToken = token ?? getStoredAtlasToken();
    try {
      const headers: Record<string, string> = {
        'X-Requested-With': 'ATLAS-SPA',
      };
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const res = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        clearStoredAtlasToken();
        setLocalPrincipal(null);
        return false;
      }
      const data = await safeParseJson(res);
      if (data.success && data.principal && data.principal.authProvider === 'atlas_local') {
        const p = data.principal;
        setLocalPrincipal({
          uid: p.uid,
          email: p.email,
          displayName: p.displayName,
          role: p.role,
          roleLabel: p.roleLabel || ROLE_DISPLAY_LABELS[p.role as OperatorRole],
          mfaEnabled: Boolean(p.mfaEnabled),
          mfaVerified: Boolean(p.mfaVerified),
          remainingBackupCodes: Number(data.remainingBackupCodes ?? 0),
          permissions: Array.isArray(p.permissions)
            ? p.permissions
            : PERMISSION_MATRIX[p.role as OperatorRole],
        });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const initLocal = async () => {
      await fetchServerPrincipal();
      if (mounted) {
        setSessionVersion((v) => v + 1);
      }
    };
    void initLocal();

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setFirebaseUser(nextUser);
      if (nextUser) {
        try {
          const role = await ensureUserProfile(nextUser);
          setFirebaseRole(role);
          setAuthError(null);
        } catch (err) {
          console.error('Failed to ensure operator profile:', err);
          setFirebaseRole('TRADER');
        }
      } else {
        setFirebaseRole('TRADER');
      }
      setAuthReady(true);
      setSessionVersion((v) => v + 1);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [fetchServerPrincipal]);

  const openAuthModal = (tab: AuthModalTab = 'SIGN_IN') => {
    setAuthError(null);
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setAuthModalOpen(false);
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      setAuthModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const loginWithCredentials = async (email: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ATLAS-SPA' },
        body: JSON.stringify({ email, password }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        const reason = data.reason || data.error || 'Authentication failed.';
        setAuthError(reason);
        return { ok: false, reason };
      }
      if (data.mfaRequired && data.challengeToken) {
        return { ok: true, mfaRequired: true, challengeToken: data.challengeToken };
      }
      if (data.token) {
        setStoredAtlasToken(data.token);
        await fetchServerPrincipal(data.token);
        setSessionVersion((v) => v + 1);
        setAuthModalOpen(false);
      }
      return { ok: true, mfaRequired: false };
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Network error during login.';
      setAuthError(reason);
      return { ok: false, reason };
    } finally {
      setSigningIn(false);
    }
  };

  const verifyMfaLogin = async (challengeToken: string, code: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/mfa/challenge', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ATLAS-SPA' },
        body: JSON.stringify({ challengeToken, code }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.token) {
        const reason = data.reason || data.error || 'MFA verification failed.';
        setAuthError(reason);
        return { ok: false, reason };
      }
      setStoredAtlasToken(data.token);
      await fetchServerPrincipal(data.token);
      setSessionVersion((v) => v + 1);
      setAuthModalOpen(false);
      return { ok: true };
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Network error verifying MFA code.';
      setAuthError(reason);
      return { ok: false, reason };
    } finally {
      setSigningIn(false);
    }
  };

  const registerWithCredentials = async (params: {
    email: string;
    displayName: string;
    password: string;
    role: 'TRADER' | 'QUANT_ANALYST';
  }) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ATLAS-SPA' },
        body: JSON.stringify(params),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.token) {
        const reason = data.reason || data.error || 'Registration failed.';
        setAuthError(reason);
        return { ok: false, reason };
      }
      setStoredAtlasToken(data.token);
      await fetchServerPrincipal(data.token);
      setSessionVersion((v) => v + 1);
      setAuthModalOpen(false);
      return { ok: true };
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Network error during registration.';
      setAuthError(reason);
      return { ok: false, reason };
    } finally {
      setSigningIn(false);
    }
  };

  const setupMfa = async () => {
    try {
      const res = await authorizedFetch('/api/auth/mfa/setup', { method: 'POST' });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        return { ok: false, reason: data.reason || data.error || 'Failed to initiate MFA setup.' };
      }
      return { ok: true, secret: data.secret as string, otpauthUri: data.otpauthUri as string };
    } catch (err: unknown) {
      return { ok: false, reason: err instanceof Error ? err.message : 'MFA setup failed.' };
    }
  };

  const confirmMfaSetup = async (code: string) => {
    try {
      const res = await authorizedFetch('/api/auth/mfa/verify-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.token) {
        return {
          ok: false,
          reason: data.reason || data.error || 'Authenticator code verification failed.',
        };
      }
      setStoredAtlasToken(data.token);
      await fetchServerPrincipal(data.token);
      setSessionVersion((v) => v + 1);
      return { ok: true, backupCodes: data.backupCodes as string[] };
    } catch (err: unknown) {
      return { ok: false, reason: err instanceof Error ? err.message : 'MFA activation failed.' };
    }
  };

  const disableMfa = async (password: string, code: string) => {
    try {
      const res = await authorizedFetch('/api/auth/mfa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, code }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.token) {
        return { ok: false, reason: data.reason || data.error || 'Failed to disable MFA.' };
      }
      setStoredAtlasToken(data.token);
      await fetchServerPrincipal(data.token);
      setSessionVersion((v) => v + 1);
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, reason: err instanceof Error ? err.message : 'MFA disable failed.' };
    }
  };

  const refreshSession = useCallback(async () => {
    await fetchServerPrincipal();
    setSessionVersion((v) => v + 1);
  }, [fetchServerPrincipal]);

  const handleSignOut = async () => {
    setAuthError(null);
    const localToken = getStoredAtlasToken();
    if (localToken || localPrincipal) {
      try {
        await authorizedFetch('/api/auth/logout', {
          method: 'POST',
        });
      } catch {
        // Ignore network errors on logout
      }
      clearStoredAtlasToken();
      setLocalPrincipal(null);
    }
    if (firebaseUser) {
      try {
        await signOutUser();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Sign out failed.';
        setAuthError(msg);
      }
    }
    setSessionVersion((v) => v + 1);
  };

  const authProvider: 'atlas_local' | 'firebase' | null = localPrincipal
    ? 'atlas_local'
    : firebaseUser
    ? 'firebase'
    : null;

  const activeUser: AuthUserSummary | null = localPrincipal
    ? {
        uid: localPrincipal.uid,
        email: localPrincipal.email,
        displayName: localPrincipal.displayName,
      }
    : firebaseUser
    ? {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
      }
    : null;

  const operatorRole: OperatorRole = localPrincipal
    ? localPrincipal.role
    : firebaseUser
    ? firebaseRole
    : 'TRADER';

  const roleLabel = ROLE_DISPLAY_LABELS[operatorRole];
  const mfaEnabled = localPrincipal ? localPrincipal.mfaEnabled : false;
  const mfaVerified = localPrincipal ? localPrincipal.mfaVerified : Boolean(firebaseUser);
  const permissions = localPrincipal ? localPrincipal.permissions : PERMISSION_MATRIX[operatorRole];

  return (
    <AuthContext.Provider
      value={{
        user: activeUser,
        firebaseUser,
        isAuthenticated: Boolean(activeUser),
        authProvider,
        authReady,
        operatorRole,
        roleLabel,
        mfaEnabled,
        mfaVerified,
        remainingBackupCodes: localPrincipal?.remainingBackupCodes ?? 0,
        permissions,
        authError,
        signingIn,
        sessionVersion,
        authModalOpen,
        authModalTab,
        openAuthModal,
        closeAuthModal,
        signIn: handleGoogleSignIn,
        signInWithGoogle: handleGoogleSignIn,
        loginWithCredentials,
        verifyMfaLogin,
        registerWithCredentials,
        setupMfa,
        confirmMfaSetup,
        disableMfa,
        refreshSession,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
