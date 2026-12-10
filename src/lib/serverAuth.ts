import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IncomingMessage } from 'http';
import type express from 'express';
import {
  AtlasPermission,
  OperatorRole,
  PERMISSION_MATRIX,
  ROLE_DISPLAY_LABELS,
  base32Encode,
  buildOtpAuthUri,
  hasPermission,
  isSelfAssignableRole,
  normalizeRoleInput,
  validateEmailFormat,
  validatePasswordStrength,
  verifyTotpCode,
} from '../domain/authSecurity.ts';
import type { RevokedTokenEntry, StoredAuthUser } from './durableServerStore.ts';

export function getConfiguredBootstrapOwnerEmail(): string | null {
  const raw = process.env.ATLAS_BOOTSTRAP_OWNER_EMAIL?.trim().toLowerCase();
  return raw && raw.includes('@') ? raw : null;
}

const SESSION_TTL_SEC = 60 * 60 * 12; // 12 hours
const MFA_CHALLENGE_TTL_SEC = 60 * 5; // 5 minutes
const FIREBASE_STEP_UP_MAX_AGE_SEC = 60 * 15; // 15 minutes

export interface AuthenticatedPrincipal {
  uid: string;
  orgId: string;
  email: string;
  displayName: string;
  role: OperatorRole;
  roleLabel: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  authProvider: 'atlas_local' | 'firebase';
  authTime?: number;
  jti: string;
  exp: number;
  permissions: readonly AtlasPermission[];
}

export interface AuthStateAccessors {
  getSigningSecret: () => string;
  getUsers: () => Record<string, StoredAuthUser>;
  setUser: (user: StoredAuthUser) => void;
  getRevokedJtis: () => RevokedTokenEntry[];
  revokeJti: (jti: string, exp: number) => void;
  persist: () => void;
}

// --- Password Hashing & Salting (scrypt) ---
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = crypto.scryptSync(password, salt, 64, { N, r, p }).toString('hex');
  return `scrypt$${N}$${r}$${p}$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  const actualBuf = crypto.scryptSync(password, salt, 64, { N, r, p });
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function nodeHmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  return new Uint8Array(crypto.createHmac('sha1', Buffer.from(key)).update(Buffer.from(message)).digest());
}

export function hashBackupCode(uid: string, code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`${uid}::${normalized}`).digest('hex');
}

export function generateBackupCodes(uid: string, count: number = 8): {
  plaintextCodes: string[];
  hashes: string[];
} {
  const plaintextCodes: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plaintextCodes.push(formatted);
    hashes.push(hashBackupCode(uid, formatted));
  }
  return { plaintextCodes, hashes };
}

// --- HMAC-SHA256 Signed JWT Helpers ---
function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface AtlasJwtPayload {
  kind: 'session' | 'mfa_challenge';
  sub: string;
  orgId?: string;
  email: string;
  displayName: string;
  role: OperatorRole;
  emailVerified: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  jti: string;
  iat: number;
  exp: number;
}

export function signAtlasJwt(payload: AtlasJwtPayload, secret: string): string {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(signingInput).digest());
  return `${signingInput}.${sig}`;
}

export function verifyAtlasJwt(
  token: string,
  secret: string,
  revokedJtis: RevokedTokenEntry[]
): AtlasJwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const signingInput = `${parts[0]}.${parts[1]}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', secret).update(signingInput).digest()
    );
    const actualBuf = Buffer.from(parts[2], 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as AtlasJwtPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.jti || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    if (revokedJtis.some((entry) => entry.jti === payload.jti)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// --- Firebase ID Token RS256 Verification (Google X.509 Certs) ---
let cachedFirebaseProjectId: string | null = null;
let cachedFirebaseDbId: string | null = null;
function getFirebaseConfigIds(): { projectId: string | null; databaseId: string | null } {
  if (cachedFirebaseProjectId) {
    return { projectId: cachedFirebaseProjectId, databaseId: cachedFirebaseDbId };
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      cachedFirebaseProjectId = cfg.projectId || null;
      cachedFirebaseDbId = cfg.firestoreDatabaseId || '(default)';
    }
  } catch {
    // Ignore read error
  }
  return { projectId: cachedFirebaseProjectId, databaseId: cachedFirebaseDbId };
}

let cachedCerts: Record<string, string> = {};
let certsExpiresAtMs = 0;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAtMs && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 300;
    const json = (await res.json()) as Record<string, string>;
    cachedCerts = json;
    certsExpiresAtMs = Date.now() + maxAgeSec * 1000;
    return cachedCerts;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirestoreAdminAssignment(uid: string, idToken: string): Promise<boolean> {
  const { projectId, databaseId } = getFirebaseConfigIds();
  if (!projectId || !databaseId) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/admins/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirestoreUserRole(
  uid: string,
  idToken: string
): Promise<OperatorRole | null> {
  const { projectId, databaseId } = getFirebaseConfigIds();
  if (!projectId || !databaseId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: { role?: { stringValue?: string } };
    };
    const rawRole = doc?.fields?.role?.stringValue;
    return rawRole ? normalizeRoleInput(rawRole) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyFirebaseIdToken(
  token: string,
  authAccessors: AuthStateAccessors
): Promise<AuthenticatedPrincipal | null> {
  const { projectId } = getFirebaseConfigIds();
  if (!projectId) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await fetchGoogleSecureTokenCerts();
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigOk = verifier.verify(pem, base64UrlDecode(parts[2]));
    if (!sigOk) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      auth_time?: number;
      iat?: number;
      exp?: number;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      payload.aud !== projectId ||
      !payload.sub ||
      payload.sub.length > 128 ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    const email = (payload.email || '').toLowerCase();
    const emailVerified = Boolean(payload.email_verified);
    if (!emailVerified) return null;

    const localUsers = authAccessors.getUsers();
    const matchedLocal = Object.values(localUsers).find(
      (u) => u.uid === payload.sub || (email && u.email === email)
    );

    const bootstrapOwnerEmail = getConfiguredBootstrapOwnerEmail();
    let role: OperatorRole =
      bootstrapOwnerEmail && email === bootstrapOwnerEmail
        ? 'OWNER'
        : matchedLocal?.role || 'TRADER';

    if (role !== 'OWNER') {
      const isFirestoreAdmin = await fetchFirestoreAdminAssignment(payload.sub, token);
      if (isFirestoreAdmin) {
        role = 'OWNER';
      } else if (!matchedLocal) {
        const firestoreRole = await fetchFirestoreUserRole(payload.sub, token);
        if (firestoreRole) role = firestoreRole;
      }
    }

    return {
      uid: payload.sub,
      orgId: matchedLocal?.orgId ?? 'org-atlas-primary',
      email: email || `${payload.sub}@firebase.local`,
      displayName: payload.name || matchedLocal?.displayName || 'ATLAS Operator',
      role,
      roleLabel: ROLE_DISPLAY_LABELS[role],
      emailVerified: true,
      mfaEnabled: matchedLocal?.mfaEnabled ?? false,
      mfaVerified: matchedLocal ? !matchedLocal.mfaEnabled : false,
      authProvider: 'firebase',
      authTime: typeof payload.auth_time === 'number' ? payload.auth_time : undefined,
      jti: `fb-${payload.sub}-${payload.iat}`,
      exp: payload.exp,
      permissions: PERMISSION_MATRIX[role],
    };
  } catch {
    return null;
  }
}

// --- Brute-Force Throttling ---
const MAX_TRACKED_AUTH_KEYS = 2000;
const failedAttempts = new Map<string, { count: number; lockedUntilMs: number }>();

function pruneAuthTrackingMaps(now: number): void {
  if (failedAttempts.size > MAX_TRACKED_AUTH_KEYS) {
    for (const [k, v] of failedAttempts.entries()) {
      if (v.lockedUntilMs > 0 && v.lockedUntilMs <= now) {
        failedAttempts.delete(k);
      }
      if (failedAttempts.size <= MAX_TRACKED_AUTH_KEYS) break;
    }
    while (failedAttempts.size > MAX_TRACKED_AUTH_KEYS) {
      const oldestKey = failedAttempts.keys().next().value;
      if (oldestKey === undefined) break;
      failedAttempts.delete(oldestKey);
    }
  }
  if (ipAuthWindow.size > MAX_TRACKED_AUTH_KEYS) {
    for (const [k, timestamps] of ipAuthWindow.entries()) {
      if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] >= 120_000) {
        ipAuthWindow.delete(k);
      }
      if (ipAuthWindow.size <= MAX_TRACKED_AUTH_KEYS) break;
    }
    while (ipAuthWindow.size > MAX_TRACKED_AUTH_KEYS) {
      const oldestKey = ipAuthWindow.keys().next().value;
      if (oldestKey === undefined) break;
      ipAuthWindow.delete(oldestKey);
    }
  }
}

function checkLoginLock(key: string): { locked: boolean; retryAfterSec: number } {
  const rec = failedAttempts.get(key);
  if (!rec) return { locked: false, retryAfterSec: 0 };
  if (rec.lockedUntilMs > Date.now()) {
    return {
      locked: true,
      retryAfterSec: Math.ceil((rec.lockedUntilMs - Date.now()) / 1000),
    };
  }
  if (rec.lockedUntilMs > 0 && rec.lockedUntilMs <= Date.now()) {
    failedAttempts.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedAttempt(key: string): void {
  const now = Date.now();
  const prev = failedAttempts.get(key) ?? { count: 0, lockedUntilMs: 0 };
  const nextCount = prev.count + 1;
  const lockedUntilMs = nextCount >= 5 ? now + 60_000 : 0;
  failedAttempts.set(key, { count: nextCount, lockedUntilMs });
  pruneAuthTrackingMaps(now);
}

function clearFailedAttempts(key: string): void {
  failedAttempts.delete(key);
}

const ipAuthWindow = new Map<string, number[]>();
export function checkIpAuthRateLimit(
  req: express.Request,
  bucket: string,
  maxRequests: number = 30,
  windowMs: number = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  const key = `${bucket}:${clientIp}`;
  const now = Date.now();
  const recent = (ipAuthWindow.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    ipAuthWindow.set(key, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  ipAuthWindow.set(key, recent);
  pruneAuthTrackingMaps(now);
  return { allowed: true, retryAfterSec: 0 };
}

const ATLAS_SESSION_COOKIE_NAME = 'atlas_session';

function parseCookies(req: express.Request | IncomingMessage): Record<string, string> {
  const cookieHeader = req.headers?.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: express.Request): boolean {
  const xfProto = req.header('x-forwarded-proto');
  return Boolean(
    req.secure ||
      (typeof xfProto === 'string' && xfProto.split(',')[0].trim().toLowerCase() === 'https')
  );
}

function setAtlasSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${ATLAS_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearAtlasSessionCookie(req: express.Request, res: express.Response): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${ATLAS_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function isCookieMutationCsrfSafe(req: express.Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const requestedWith = req.header('x-requested-with');
  if (requestedWith && requestedWith.trim().toUpperCase() === 'ATLAS-SPA') {
    return true;
  }
  const expectedHost = (req.header('x-forwarded-host') || req.header('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = req.header('origin') || req.header('referer');
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

function hasExplicitBearerHeader(req: express.Request): boolean {
  const header = req.header('authorization') || req.header('Authorization');
  return Boolean(header && /^Bearer\s+.+$/i.test(header));
}

// --- Public Token Extraction & Identity Resolution ---
export function extractBearerToken(req: express.Request): string | null {
  const header = req.header('authorization') || req.header('Authorization');
  if (header) {
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[ATLAS_SESSION_COOKIE_NAME];
  return cookieToken && cookieToken.trim() ? cookieToken.trim() : null;
}

export function extractWsToken(req: IncomingMessage): string | null {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const tokenParam = parsed.searchParams.get('token');
    if (tokenParam && tokenParam.trim()) return tokenParam.trim();
  } catch {
    // Ignore URL parse issues
  }
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[ATLAS_SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.trim()) return cookieToken.trim();
  return null;
}

export async function resolvePrincipalFromToken(
  token: string,
  authAccessors: AuthStateAccessors
): Promise<AuthenticatedPrincipal | null> {
  if (!token || token.length < 20) return null;

  // Peek header to route RS256 (Firebase) vs HS256 (ATLAS Session)
  const firstDot = token.indexOf('.');
  if (firstDot <= 0) return null;
  try {
    const header = JSON.parse(base64UrlDecode(token.slice(0, firstDot)).toString('utf8')) as {
      alg?: string;
    };
    if (header.alg === 'RS256') {
      return await verifyFirebaseIdToken(token, authAccessors);
    }
    if (header.alg === 'HS256') {
      const payload = verifyAtlasJwt(
        token,
        authAccessors.getSigningSecret(),
        authAccessors.getRevokedJtis()
      );
      if (!payload || payload.kind !== 'session') return null;

      // Refresh live role/MFA from durable user store if user exists
      const storedUser = authAccessors.getUsers()[payload.email];
      const liveRole = storedUser?.role ?? payload.role;
      const liveMfaEnabled = storedUser?.mfaEnabled ?? payload.mfaEnabled;

      return {
        uid: payload.sub,
        orgId: storedUser?.orgId ?? payload.orgId ?? 'org-atlas-primary',
        email: payload.email,
        displayName: storedUser?.displayName ?? payload.displayName,
        role: liveRole,
        roleLabel: ROLE_DISPLAY_LABELS[liveRole],
        emailVerified: payload.emailVerified,
        mfaEnabled: liveMfaEnabled,
        mfaVerified: payload.mfaVerified,
        authProvider: 'atlas_local',
        jti: payload.jti,
        exp: payload.exp,
        permissions: PERMISSION_MATRIX[liveRole],
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function toPublicUserSummary(user: StoredAuthUser) {
  return {
    uid: user.uid,
    orgId: user.orgId ?? 'org-atlas-primary',
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    roleLabel: ROLE_DISPLAY_LABELS[user.role],
    mfaEnabled: user.mfaEnabled,
    emailVerified: user.emailVerified,
    createdAtIso: user.createdAtIso,
    lastLoginIso: user.lastLoginIso,
    permissions: PERMISSION_MATRIX[user.role],
  };
}

export function verifyStepUpMfaForPrincipal(
  req: express.Request,
  principal: AuthenticatedPrincipal,
  authAccessors: AuthStateAccessors
): { verified: boolean; method: string; reason?: string } {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const totpCode =
    typeof body.totpCode === 'string'
      ? body.totpCode.trim()
      : typeof body.mfaCode === 'string'
      ? body.mfaCode.trim()
      : '';

  if (principal.authProvider === 'firebase') {
    if (!principal.emailVerified) {
      return { verified: false, method: 'firebase', reason: 'Verified identity required for step-up action.' };
    }
    if (principal.mfaEnabled && !principal.mfaVerified) {
      return { verified: false, method: 'firebase_mfa', reason: 'MFA verification required for step-up action.' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof principal.authTime === 'number' && nowSec - principal.authTime > FIREBASE_STEP_UP_MAX_AGE_SEC) {
      return {
        verified: false,
        method: 'firebase_auth_stale',
        reason: 'Recent sign-in required (auth_time older than 15 minutes) for step-up action.',
      };
    }
    return { verified: true, method: 'firebase_verified_session' };
  }

  const storedUser = authAccessors.getUsers()[principal.email];
  if (!storedUser?.mfaEnabled || !storedUser.mfaSecret) {
    return {
      verified: false,
      method: 'mfa_not_enrolled',
      reason: 'Step-up MFA verification required: enroll and verify TOTP MFA on this account first.',
    };
  }

  if (totpCode) {
    if (verifyTotpCode(storedUser.mfaSecret, totpCode, nodeHmacSha1)) {
      return { verified: true, method: 'totp_step_up' };
    }
    return {
      verified: false,
      method: 'totp_step_up',
      reason: 'Invalid 6-digit TOTP verification code for step-up operation.',
    };
  }

  if (principal.mfaVerified) {
    return { verified: true, method: 'mfa_verified_session' };
  }

  return {
    verified: false,
    method: 'totp_step_up',
    reason: 'Account has TOTP MFA enrolled; supply valid 6-digit totpCode for step-up authorization.',
  };
}

// --- Express Middleware Factories ---
export function createAuthMiddleware(authAccessors: AuthStateAccessors) {
  async function requireAuth(
    req: express.Request & { principal?: AuthenticatedPrincipal },
    res: express.Response,
    next: express.NextFunction
  ) {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return res.status(401).json({
          success: false,
          error: 'UNAUTHENTICATED',
          reason: 'Authentication required. Sign in with ATLAS credentials or Google Auth.',
        });
      }
      if (!hasExplicitBearerHeader(req) && !isCookieMutationCsrfSafe(req)) {
        return res.status(403).json({
          success: false,
          error: 'CSRF_VALIDATION_FAILED',
          reason: 'Cookie-authenticated mutations require same-origin headers or custom SPA request header.',
        });
      }
      const principal = await resolvePrincipalFromToken(token, authAccessors);
      if (!principal) {
        return res.status(401).json({
          success: false,
          error: 'INVALID_OR_EXPIRED_TOKEN',
          reason: 'Session token is invalid, expired, or revoked. Please sign in again.',
        });
      }
      req.principal = principal;
      return next();
    } catch (err) {
      return next(err);
    }
  }

  function requirePermission(permission: AtlasPermission) {
    return async (
      req: express.Request & { principal?: AuthenticatedPrincipal },
      res: express.Response,
      next: express.NextFunction
    ) => {
      try {
        await requireAuth(req, res, (authErr?: unknown) => {
          if (authErr) {
            return next(authErr);
          }
          const principal = req.principal;
          if (!principal) {
            return res.status(401).json({
              success: false,
              error: 'UNAUTHENTICATED',
              reason: 'Authentication required.',
            });
          }
          if (!hasPermission(principal.role, permission)) {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_ROLE',
              requiredPermission: permission,
              operatorRole: principal.role,
              reason: `Role ${principal.roleLabel} (${principal.role}) lacks permission '${permission}'.`,
            });
          }
          return next();
        });
      } catch (err) {
        return next(err);
      }
    };
  }

  return { requireAuth, requirePermission };
}

// --- Auth Route Registration ---
export function registerAuthRoutes(params: {
  app: express.Express;
  authAccessors: AuthStateAccessors;
  onAudit: (input: {
    actor: string;
    action: string;
    details: string;
    plane: 'P2_CONTROL_PLANE';
  }) => unknown;
}) {
  const { app, authAccessors, onAudit } = params;
  const { requireAuth, requirePermission } = createAuthMiddleware(authAccessors);

  function issueSessionToken(user: StoredAuthUser, mfaVerified: boolean): {
    token: string;
    expiresAtIso: string;
  } {
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + SESSION_TTL_SEC;
    const token = signAtlasJwt(
      {
        kind: 'session',
        sub: user.uid,
        orgId: user.orgId ?? 'org-atlas-primary',
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        emailVerified: user.emailVerified,
        mfaEnabled: user.mfaEnabled,
        mfaVerified,
        jti: `jti-${crypto.randomBytes(12).toString('hex')}`,
        iat: nowSec,
        exp,
      },
      authAccessors.getSigningSecret()
    );
    return { token, expiresAtIso: new Date(exp * 1000).toISOString() };
  }

  // POST /api/auth/register
  app.post('/api/auth/register', (req, res) => {
    const rate = checkIpAuthRateLimit(req, 'register', 25, 60_000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        reason: `Too many registration requests. Retry in ${rate.retryAfterSec}s.`,
      });
    }
    const body = req.body ?? {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 100)
        : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const requestedRole = normalizeRoleInput(body.role);

    const emailCheck = validateEmailFormat(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, error: 'INVALID_EMAIL', reason: emailCheck.reason });
    }
    if (!displayName || displayName.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_DISPLAY_NAME',
        reason: 'Display name must be at least 2 characters.',
      });
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return res.status(400).json({
        success: false,
        error: 'WEAK_PASSWORD',
        reason: `Password requirements not met: ${pwCheck.reasons.join(', ')}.`,
        requirements: pwCheck.reasons,
      });
    }

    const users = authAccessors.getUsers();
    if (users[email]) {
      return res.status(409).json({
        success: false,
        error: 'ACCOUNT_EXISTS',
        reason: 'An account with this email already exists.',
      });
    }

    // Privilege escalation prevention: only configured ATLAS_BOOTSTRAP_OWNER_EMAIL receives OWNER on registration;
    // public sign-ups may choose TRADER or QUANT_ANALYST (Analyst). Privileged roles require OWNER promotion.
    const bootstrapOwnerEmail = getConfiguredBootstrapOwnerEmail();
    let assignedRole: OperatorRole;
    if (bootstrapOwnerEmail && email === bootstrapOwnerEmail) {
      assignedRole = 'OWNER';
    } else if (isSelfAssignableRole(requestedRole)) {
      assignedRole = requestedRole;
    } else {
      return res.status(403).json({
        success: false,
        error: 'ROLE_ESCALATION_BLOCKED',
        reason: `Self-registration cannot assign privileged role '${requestedRole}'. Choose Trader or Analyst; Owner/Developer or Risk Officer must be granted by an Owner.`,
      });
    }

    const orgIdRaw = typeof body.orgId === 'string' ? body.orgId.trim() : '';
    const orgId = /^[a-zA-Z0-9_\-]{2,64}$/.test(orgIdRaw) ? orgIdRaw : 'org-atlas-primary';
    const nowIso = new Date().toISOString();
    const uid = `usr-${crypto.randomBytes(8).toString('hex')}`;
    const newUser: StoredAuthUser = {
      uid,
      orgId,
      email,
      displayName,
      role: assignedRole,
      passwordHash: hashPassword(password),
      emailVerified: false,
      mfaEnabled: false,
      mfaSecret: null,
      mfaPendingSecret: null,
      mfaBackupCodeHashes: [],
      createdAtIso: nowIso,
      lastLoginIso: nowIso,
    };

    authAccessors.setUser(newUser);
    authAccessors.persist();

    const { token, expiresAtIso } = issueSessionToken(newUser, false);
    const auditRecord = onAudit({
      actor: `${assignedRole} (${email})`,
      action: 'AUTH_USER_REGISTERED',
      details: `Registered ${displayName} (${email}) with role ${ROLE_DISPLAY_LABELS[assignedRole]}`,
      plane: 'P2_CONTROL_PLANE',
    });

    setAtlasSessionCookie(req, res, token);
    return res.status(201).json({
      success: true,
      token,
      expiresAtIso,
      mfaRequired: false,
      user: toPublicUserSummary(newUser),
      auditRecord,
    });
  });

  // POST /api/auth/login
  app.post('/api/auth/login', (req, res) => {
    const rate = checkIpAuthRateLimit(req, 'login', 30, 60_000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        reason: `Too many login attempts from this network. Retry in ${rate.retryAfterSec}s.`,
      });
    }
    const body = req.body ?? {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const lockKey = `login:${email || 'unknown'}`;
    const lockStatus = checkLoginLock(lockKey);

    if (lockStatus.locked) {
      return res.status(429).json({
        success: false,
        error: 'ACCOUNT_LOCKED_TEMP',
        reason: `Too many failed login attempts. Retry in ${lockStatus.retryAfterSec}s.`,
        retryAfterSec: lockStatus.retryAfterSec,
      });
    }

    const users = authAccessors.getUsers();
    const user = users[email];
    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailedAttempt(lockKey);
      return res.status(401).json({
        success: false,
        error: 'INVALID_CREDENTIALS',
        reason: 'Invalid email or password.',
      });
    }

    clearFailedAttempts(lockKey);

    if (user.mfaEnabled && user.mfaSecret) {
      const nowSec = Math.floor(Date.now() / 1000);
      const challengeToken = signAtlasJwt(
        {
          kind: 'mfa_challenge',
          sub: user.uid,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          emailVerified: user.emailVerified,
          mfaEnabled: true,
          mfaVerified: false,
          jti: `mfa-${crypto.randomBytes(10).toString('hex')}`,
          iat: nowSec,
          exp: nowSec + MFA_CHALLENGE_TTL_SEC,
        },
        authAccessors.getSigningSecret()
      );
      return res.json({
        success: true,
        mfaRequired: true,
        challengeToken,
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          roleLabel: ROLE_DISPLAY_LABELS[user.role],
        },
      });
    }

    user.lastLoginIso = new Date().toISOString();
    authAccessors.setUser(user);
    authAccessors.persist();

    const { token, expiresAtIso } = issueSessionToken(user, false);
    const auditRecord = onAudit({
      actor: `${user.role} (${user.email})`,
      action: 'AUTH_LOGIN_SUCCESS',
      details: `Authenticated ${user.email} (${ROLE_DISPLAY_LABELS[user.role]}, MFA: disabled)`,
      plane: 'P2_CONTROL_PLANE',
    });

    setAtlasSessionCookie(req, res, token);
    return res.json({
      success: true,
      mfaRequired: false,
      token,
      expiresAtIso,
      user: toPublicUserSummary(user),
      auditRecord,
    });
  });

  // POST /api/auth/mfa/challenge
  app.post('/api/auth/mfa/challenge', (req, res) => {
    const rate = checkIpAuthRateLimit(req, 'mfa', 30, 60_000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        reason: `Too many MFA verification attempts. Retry in ${rate.retryAfterSec}s.`,
      });
    }
    const body = req.body ?? {};
    const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';

    const payload = verifyAtlasJwt(
      challengeToken,
      authAccessors.getSigningSecret(),
      authAccessors.getRevokedJtis()
    );
    if (!payload || payload.kind !== 'mfa_challenge') {
      return res.status(401).json({
        success: false,
        error: 'INVALID_MFA_CHALLENGE',
        reason: 'MFA challenge token expired or invalid. Sign in again.',
      });
    }

    const lockKey = `mfa:${payload.email}`;
    const lockStatus = checkLoginLock(lockKey);
    if (lockStatus.locked) {
      return res.status(429).json({
        success: false,
        error: 'MFA_LOCKED_TEMP',
        reason: `Too many invalid MFA attempts. Retry in ${lockStatus.retryAfterSec}s.`,
      });
    }

    const user = authAccessors.getUsers()[payload.email];
    if (!user || !user.mfaEnabled || !user.mfaSecret) {
      return res.status(400).json({
        success: false,
        error: 'MFA_NOT_CONFIGURED',
        reason: 'MFA is not active on this account.',
      });
    }

    let verified = verifyTotpCode(user.mfaSecret, code, nodeHmacSha1);
    let usedBackupCode = false;

    if (!verified) {
      const candidateHash = hashBackupCode(user.uid, code);
      const backupIdx = user.mfaBackupCodeHashes.indexOf(candidateHash);
      if (backupIdx !== -1) {
        verified = true;
        usedBackupCode = true;
        user.mfaBackupCodeHashes = user.mfaBackupCodeHashes.filter((_, idx) => idx !== backupIdx);
      }
    }

    if (!verified) {
      recordFailedAttempt(lockKey);
      return res.status(401).json({
        success: false,
        error: 'INVALID_MFA_CODE',
        reason: 'Invalid 6-digit authenticator code or recovery code.',
      });
    }

    clearFailedAttempts(lockKey);
    // Revoke single-use challenge token
    authAccessors.revokeJti(payload.jti, payload.exp);
    user.lastLoginIso = new Date().toISOString();
    authAccessors.setUser(user);
    authAccessors.persist();

    const { token, expiresAtIso } = issueSessionToken(user, true);
    const auditRecord = onAudit({
      actor: `${user.role} (${user.email})`,
      action: usedBackupCode ? 'AUTH_MFA_BACKUP_USED' : 'AUTH_MFA_LOGIN_VERIFIED',
      details: `Verified MFA challenge for ${user.email} (${ROLE_DISPLAY_LABELS[user.role]})`,
      plane: 'P2_CONTROL_PLANE',
    });

    setAtlasSessionCookie(req, res, token);
    return res.json({
      success: true,
      token,
      expiresAtIso,
      mfaVerified: true,
      remainingBackupCodes: user.mfaBackupCodeHashes.length,
      user: toPublicUserSummary(user),
      auditRecord,
    });
  });

  // POST /api/auth/mfa/setup (authenticated local user starts TOTP enrollment)
  app.post('/api/auth/mfa/setup', requireAuth as express.RequestHandler, (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
    const principal = req.principal!;
    if (principal.authProvider !== 'atlas_local') {
      return res.status(400).json({
        success: false,
        error: 'EXTERNAL_AUTH_MFA',
        reason: 'Google Sign-In MFA is managed in your Google Account. Sign in with ATLAS credentials to configure ATLAS TOTP MFA.',
      });
    }
    const user = authAccessors.getUsers()[principal.email];
    if (!user) {
      return res.status(404).json({ success: false, error: 'USER_NOT_FOUND' });
    }

    const secret = base32Encode(new Uint8Array(crypto.randomBytes(20)));
    user.mfaPendingSecret = secret;
    authAccessors.setUser(user);
    authAccessors.persist();

    const otpauthUri = buildOtpAuthUri({
      issuer: 'ATLAS Command Centre',
      accountEmail: user.email,
      secret,
    });

    return res.json({
      success: true,
      secret,
      otpauthUri,
    });
  });

  // POST /api/auth/mfa/verify-setup (confirm TOTP code & activate MFA + generate backup codes)
  app.post('/api/auth/mfa/verify-setup', requireAuth as express.RequestHandler, (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
    const rate = checkIpAuthRateLimit(req, 'mfa-verify-setup', 20, 60_000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        reason: `Too many MFA setup attempts. Retry in ${rate.retryAfterSec}s.`,
      });
    }
    const principal = req.principal!;
    if (principal.authProvider !== 'atlas_local') {
      return res.status(400).json({ success: false, error: 'EXTERNAL_AUTH_MFA' });
    }
    const user = authAccessors.getUsers()[principal.email];
    if (!user || !user.mfaPendingSecret) {
      return res.status(400).json({
        success: false,
        error: 'NO_PENDING_MFA',
        reason: 'Initiate MFA setup before verifying.',
      });
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!verifyTotpCode(user.mfaPendingSecret, code, nodeHmacSha1)) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_MFA_CODE',
        reason: 'Verification code did not match your authenticator secret. Check device clock and retry.',
      });
    }

    const { plaintextCodes, hashes } = generateBackupCodes(user.uid, 8);
    user.mfaSecret = user.mfaPendingSecret;
    user.mfaPendingSecret = null;
    user.mfaEnabled = true;
    user.mfaBackupCodeHashes = hashes;
    authAccessors.setUser(user);
    authAccessors.persist();

    const { token, expiresAtIso } = issueSessionToken(user, true);
    const auditRecord = onAudit({
      actor: `${user.role} (${user.email})`,
      action: 'AUTH_MFA_ENABLED',
      details: `Enrolled RFC 6238 TOTP MFA and issued 8 backup recovery codes for ${user.email}`,
      plane: 'P2_CONTROL_PLANE',
    });

    setAtlasSessionCookie(req, res, token);
    return res.json({
      success: true,
      token,
      expiresAtIso,
      mfaVerified: true,
      backupCodes: plaintextCodes,
      user: toPublicUserSummary(user),
      auditRecord,
    });
  });

  // POST /api/auth/mfa/disable
  app.post('/api/auth/mfa/disable', requireAuth as express.RequestHandler, (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
    const rate = checkIpAuthRateLimit(req, 'mfa-disable', 15, 60_000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        success: false,
        error: 'AUTH_RATE_LIMIT_EXCEEDED',
        reason: `Too many MFA disable attempts. Retry in ${rate.retryAfterSec}s.`,
      });
    }
    const principal = req.principal!;
    if (principal.authProvider !== 'atlas_local') {
      return res.status(400).json({ success: false, error: 'EXTERNAL_AUTH_MFA' });
    }
    const user = authAccessors.getUsers()[principal.email];
    if (!user || !user.mfaEnabled || !user.mfaSecret) {
      return res.status(400).json({ success: false, error: 'MFA_NOT_ENABLED' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({
        success: false,
        error: 'INVALID_PASSWORD',
        reason: 'Current password is required to disable MFA.',
      });
    }
    if (!verifyTotpCode(user.mfaSecret, code, nodeHmacSha1)) {
      return res.status(401).json({
        success: false,
        error: 'INVALID_MFA_CODE',
        reason: 'Current 6-digit TOTP code is required to disable MFA.',
      });
    }

    user.mfaEnabled = false;
    user.mfaSecret = null;
    user.mfaPendingSecret = null;
    user.mfaBackupCodeHashes = [];
    authAccessors.setUser(user);
    authAccessors.persist();

    const { token, expiresAtIso } = issueSessionToken(user, false);
    const auditRecord = onAudit({
      actor: `${user.role} (${user.email})`,
      action: 'AUTH_MFA_DISABLED',
      details: `Disabled TOTP MFA on ${user.email}`,
      plane: 'P2_CONTROL_PLANE',
    });

    setAtlasSessionCookie(req, res, token);
    return res.json({
      success: true,
      token,
      expiresAtIso,
      mfaVerified: false,
      user: toPublicUserSummary(user),
      auditRecord,
    });
  });

  // GET /api/auth/me
  app.get('/api/auth/me', requireAuth as express.RequestHandler, (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
    const principal = req.principal!;
    const stored = authAccessors.getUsers()[principal.email];
    return res.json({
      success: true,
      principal,
      remainingBackupCodes: stored ? stored.mfaBackupCodeHashes.length : 0,
    });
  });

  // POST /api/auth/logout
  app.post('/api/auth/logout', requireAuth as express.RequestHandler, (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
    const principal = req.principal!;
    if (principal.authProvider === 'atlas_local') {
      authAccessors.revokeJti(principal.jti, principal.exp);
      authAccessors.persist();
    }
    clearAtlasSessionCookie(req, res);
    return res.json({ success: true });
  });

  // GET /api/auth/users (OWNER only)
  app.get(
    '/api/auth/users',
    requirePermission('ADMIN_USER_MANAGEMENT') as express.RequestHandler,
    (_req, res) => {
      const users = Object.values(authAccessors.getUsers()).map(toPublicUserSummary);
      return res.json({
        success: true,
        users,
      });
    }
  );

  // POST /api/auth/users/:userId/role (OWNER only)
  app.post(
    '/api/auth/users/:userId/role',
    requirePermission('ADMIN_USER_MANAGEMENT') as express.RequestHandler,
    (req: express.Request & { principal?: AuthenticatedPrincipal }, res) => {
      const targetUid = req.params.userId;
      const nextRole = normalizeRoleInput(req.body?.role);
      const users = authAccessors.getUsers();
      const targetUser = Object.values(users).find((u) => u.uid === targetUid);
      if (!targetUser) {
        return res.status(404).json({ success: false, error: 'USER_NOT_FOUND' });
      }
      const ownerCount = Object.values(users).filter((u) => u.role === 'OWNER').length;
      if (targetUser.role === 'OWNER' && nextRole !== 'OWNER' && ownerCount <= 1) {
        return res.status(400).json({
          success: false,
          error: 'CANNOT_DEMOTE_LAST_OWNER',
          reason: 'At least one OWNER account must remain active.',
        });
      }

      const prevRole = targetUser.role;
      targetUser.role = nextRole;
      authAccessors.setUser(targetUser);
      authAccessors.persist();

      const auditRecord = onAudit({
        actor: `${req.principal!.role} (${req.principal!.email})`,
        action: 'RBAC_ROLE_UPDATED',
        details: `Updated ${targetUser.email} role from ${prevRole} to ${nextRole} (${ROLE_DISPLAY_LABELS[nextRole]})`,
        plane: 'P2_CONTROL_PLANE',
      });

      return res.json({
        success: true,
        user: toPublicUserSummary(targetUser),
        auditRecord,
      });
    }
  );
}

export function resolvePromotionRequester(
  principal: AuthenticatedPrincipal,
  body: Record<string, unknown>,
  authAccessors: AuthStateAccessors
): { requesterUid: string; requesterEmail: string } {
  const rawEmail =
    typeof body.requesterEmail === 'string' && body.requesterEmail.trim()
      ? body.requesterEmail.trim().toLowerCase()
      : principal.email.toLowerCase();
  const rawUid =
    typeof body.requesterUid === 'string' && body.requesterUid.trim()
      ? body.requesterUid.trim()
      : principal.uid;

  if (rawEmail === principal.email.toLowerCase() || rawUid === principal.uid) {
    return {
      requesterUid: principal.uid,
      requesterEmail: principal.email,
    };
  }

  const registeredUser = authAccessors.getUsers()[rawEmail];
  if (registeredUser) {
    return {
      requesterUid: registeredUser.uid,
      requesterEmail: registeredUser.email,
    };
  }

  return {
    requesterUid: rawUid,
    requesterEmail: rawEmail,
  };
}
