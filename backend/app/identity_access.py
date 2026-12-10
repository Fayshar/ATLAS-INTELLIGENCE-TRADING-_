from __future__ import annotations

import base64
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import struct
from threading import RLock
import time
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple
from urllib.parse import quote

from fastapi import Depends, HTTPException, Request

from .config import get_settings

SESSION_TTL_SEC = 60 * 60 * 12  # 12 hours
MFA_CHALLENGE_TTL_SEC = 60 * 5  # 5 minutes
GATEWAY_ASSERTION_MAX_TTL_SEC = 180  # 3 minutes
ATLAS_SESSION_COOKIE_NAME = "atlas_session"
GATEWAY_ASSERTION_HEADER = "x-atlas-gateway-assertion"
MFA_CODE_HEADER = "x-atlas-mfa-code"

CANONICAL_SPEC_ROLES: Tuple[str, ...] = (
    "OWNER",
    "MASTER_ADMIN",
    "ADMIN",
    "TRADER",
    "RESEARCHER",
    "VIEWER",
    "SYSTEM_AGENT",
)

OPERATOR_ROLES: Tuple[str, ...] = CANONICAL_SPEC_ROLES + (
    "RISK_OFFICER",
    "QUANT_ANALYST",
)

SELF_ASSIGNABLE_ROLES = {"TRADER", "QUANT_ANALYST", "RESEARCHER", "VIEWER"}

ROLE_DISPLAY_LABELS: Dict[str, str] = {
    "OWNER": "Owner/Developer",
    "MASTER_ADMIN": "Master Admin",
    "ADMIN": "Admin",
    "TRADER": "Trader",
    "RESEARCHER": "Researcher",
    "VIEWER": "Viewer",
    "SYSTEM_AGENT": "System Agent",
    "RISK_OFFICER": "Risk Officer",
    "QUANT_ANALYST": "Analyst",
}

ALL_PERMISSIONS: Tuple[str, ...] = (
    "PORTFOLIO_READ",
    "AUDIT_READ",
    "ORDER_EXECUTE",
    "ORDER_CANCEL",
    "RISK_KILL_SWITCH_TRIGGER",
    "RISK_KILL_SWITCH_RESET",
    "RISK_LIMITS_WRITE",
    "RISK_STRESS_TEST",
    "BROKER_SANDBOX_CONTROL",
    "BROKER_LIVE_PROMOTE",
    "BROKER_RECONCILE",
    "STRATEGY_BACKTEST",
    "QUANT_CALIBRATE",
    "AI_SYNTHESIS",
    "MARKET_QUALITY_CONFIG",
    "PRODUCTION_VALIDATION_RUN",
    "ADMIN_USER_MANAGEMENT",
    "MAS_GOVERNANCE_READ",
    "MAS_POLICY_WRITE",
    "MAS_AUTONOMY_PROMOTE",
    "SMS_MONITOR_READ",
    "URA_LEDGER_EXPORT",
    "AACI_READ",
    "AACI_OPERATE",
    "AACI_APPROVE",
)

_RESEARCHER_PERMS: Tuple[str, ...] = (
    "PORTFOLIO_READ",
    "AUDIT_READ",
    "RISK_STRESS_TEST",
    "STRATEGY_BACKTEST",
    "QUANT_CALIBRATE",
    "AI_SYNTHESIS",
    "SMS_MONITOR_READ",
    "AACI_READ",
)

PERMISSION_MATRIX: Dict[str, Tuple[str, ...]] = {
    "OWNER": ALL_PERMISSIONS,
    "MASTER_ADMIN": (
        "PORTFOLIO_READ",
        "AUDIT_READ",
        "ORDER_CANCEL",
        "RISK_KILL_SWITCH_TRIGGER",
        "RISK_KILL_SWITCH_RESET",
        "RISK_LIMITS_WRITE",
        "RISK_STRESS_TEST",
        "BROKER_SANDBOX_CONTROL",
        "BROKER_LIVE_PROMOTE",
        "BROKER_RECONCILE",
        "MARKET_QUALITY_CONFIG",
        "PRODUCTION_VALIDATION_RUN",
        "ADMIN_USER_MANAGEMENT",
        "MAS_GOVERNANCE_READ",
        "MAS_POLICY_WRITE",
        "MAS_AUTONOMY_PROMOTE",
        "SMS_MONITOR_READ",
        "URA_LEDGER_EXPORT",
        "AACI_READ",
        "AACI_OPERATE",
        "AACI_APPROVE",
    ),
    "ADMIN": (
        "PORTFOLIO_READ",
        "AUDIT_READ",
        "ORDER_CANCEL",
        "RISK_KILL_SWITCH_TRIGGER",
        "RISK_KILL_SWITCH_RESET",
        "RISK_LIMITS_WRITE",
        "RISK_STRESS_TEST",
        "BROKER_SANDBOX_CONTROL",
        "BROKER_RECONCILE",
        "MARKET_QUALITY_CONFIG",
        "PRODUCTION_VALIDATION_RUN",
        "MAS_GOVERNANCE_READ",
        "SMS_MONITOR_READ",
        "URA_LEDGER_EXPORT",
        "AACI_READ",
        "AACI_OPERATE",
    ),
    "TRADER": (
        "PORTFOLIO_READ",
        "AUDIT_READ",
        "ORDER_EXECUTE",
        "ORDER_CANCEL",
        "RISK_KILL_SWITCH_TRIGGER",
        "RISK_LIMITS_WRITE",
        "RISK_STRESS_TEST",
        "BROKER_SANDBOX_CONTROL",
        "STRATEGY_BACKTEST",
        "AI_SYNTHESIS",
        "SMS_MONITOR_READ",
        "URA_LEDGER_EXPORT",
        "AACI_READ",
        "AACI_OPERATE",
    ),
    "RESEARCHER": _RESEARCHER_PERMS,
    "VIEWER": ("PORTFOLIO_READ", "AUDIT_READ", "SMS_MONITOR_READ", "AACI_READ"),
    "SYSTEM_AGENT": (
        "PORTFOLIO_READ",
        "RISK_KILL_SWITCH_TRIGGER",
        "BROKER_RECONCILE",
        "SMS_MONITOR_READ",
        "AACI_READ",
    ),
    "RISK_OFFICER": (
        "PORTFOLIO_READ",
        "AUDIT_READ",
        "RISK_KILL_SWITCH_TRIGGER",
        "RISK_KILL_SWITCH_RESET",
        "RISK_LIMITS_WRITE",
        "RISK_STRESS_TEST",
        "BROKER_SANDBOX_CONTROL",
        "BROKER_LIVE_PROMOTE",
        "BROKER_RECONCILE",
        "AI_SYNTHESIS",
        "PRODUCTION_VALIDATION_RUN",
        "MAS_GOVERNANCE_READ",
        "SMS_MONITOR_READ",
        "URA_LEDGER_EXPORT",
        "AACI_READ",
        "AACI_OPERATE",
        "AACI_APPROVE",
    ),
    "QUANT_ANALYST": _RESEARCHER_PERMS,
}

_EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
_ORG_ID_REGEX = re.compile(r"^[a-zA-Z0-9_\-]{2,64}$")
_SIX_DIGITS_REGEX = re.compile(r"^\d{6}$")


def has_permission(role: str, permission: str) -> bool:
    return permission in PERMISSION_MATRIX.get(role, ())


def normalize_role_input(raw_role: Any) -> str:
    if not isinstance(raw_role, str):
        return "TRADER"
    cleaned = re.sub(r"[\s/\-]+", "_", raw_role.strip().upper())
    if cleaned in {"OWNER", "OWNER_DEVELOPER", "DEVELOPER"}:
        return "OWNER"
    if cleaned == "MASTER_ADMIN":
        return "MASTER_ADMIN"
    if cleaned == "ADMIN":
        return "ADMIN"
    if cleaned in {"RISK_OFFICER", "RISK"}:
        return "RISK_OFFICER"
    if cleaned == "RESEARCHER":
        return "RESEARCHER"
    if cleaned in {"QUANT_ANALYST", "ANALYST", "QUANT"}:
        return "QUANT_ANALYST"
    if cleaned == "VIEWER":
        return "VIEWER"
    if cleaned in {"SYSTEM_AGENT", "SERVICE_AGENT"}:
        return "SYSTEM_AGENT"
    return "TRADER"


def validate_email_format(email: str) -> Tuple[bool, Optional[str]]:
    trimmed = email.strip().lower()
    if len(trimmed) < 5 or len(trimmed) > 254:
        return False, "Email must be between 5 and 254 characters."
    if not _EMAIL_REGEX.match(trimmed):
        return False, "Please enter a valid email address."
    return True, None


def validate_password_strength(password: str) -> Tuple[bool, List[str]]:
    reasons: List[str] = []
    if not isinstance(password, str) or len(password) < 10:
        reasons.append("At least 10 characters")
    if not isinstance(password, str) or len(password) > 128:
        reasons.append("Maximum 128 characters")
    if not re.search(r"[A-Z]", password or ""):
        reasons.append("At least 1 uppercase letter")
    if not re.search(r"[a-z]", password or ""):
        reasons.append("At least 1 lowercase letter")
    if not re.search(r"[0-9]", password or ""):
        reasons.append("At least 1 number")
    if not re.search(r"[^A-Za-z0-9]", password or ""):
        reasons.append("At least 1 special character")
    return len(reasons) == 0, reasons


def enforce_separation_of_duties(
    creator_id: str,
    approver_id: str,
    action: str,
    allow_solo_owner_override: bool = False,
    approver_role: Optional[str] = None,
) -> Tuple[bool, Optional[str]]:
    if not creator_id or not approver_id:
        return False, f"Dual-control audit requires creatorId and approverId for {action}."
    if creator_id.strip().lower() == approver_id.strip().lower():
        if allow_solo_owner_override and approver_role == "OWNER":
            return True, None
        return (
            False,
            f"SEPARATION_OF_DUTIES_VIOLATION: Principal {approver_id} cannot self-approve {action} they created.",
        )
    return True, None


def validate_tenant_scope(
    actor_org_id: Optional[str],
    resource_org_id: Optional[str],
    actor_role: str,
) -> Tuple[bool, Optional[str]]:
    if actor_role in {"OWNER", "MASTER_ADMIN"}:
        return True, None
    if not resource_org_id:
        return True, None
    if not actor_org_id or actor_org_id != resource_org_id:
        return (
            False,
            f"TENANT_ISOLATION_DENIED: Cross-organization access blocked ({actor_org_id or 'none'} != {resource_org_id}).",
        )
    return True, None


# --- Password Hashing (scrypt matching src/lib/serverAuth.ts) ---
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    n_cost, r_cost, p_cost = 16384, 8, 1
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=n_cost,
        r=r_cost,
        p=p_cost,
        dklen=64,
    ).hex()
    return f"scrypt${n_cost}${r_cost}${p_cost}${salt}${derived}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False
    try:
        n_cost = int(parts[1])
        r_cost = int(parts[2])
        p_cost = int(parts[3])
        salt = parts[4]
        expected_hex = parts[5]
        if not salt or not expected_hex:
            return False
        expected_bytes = bytes.fromhex(expected_hex)
        actual_bytes = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=n_cost,
            r=r_cost,
            p=p_cost,
            dklen=len(expected_bytes),
        )
        return hmac.compare_digest(actual_bytes, expected_bytes)
    except Exception:
        return False


# --- RFC 4648 Base32 & RFC 6238 TOTP ---
def base32_encode_raw(raw_bytes: bytes) -> str:
    return base64.b32encode(raw_bytes).decode("ascii").rstrip("=")


def base32_decode_raw(secret: str) -> bytes:
    cleaned = re.sub(r"[^A-Z2-7]", "", secret.strip().upper())
    if not cleaned:
        return b""
    pad_len = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad_len), casefold=True)


def generate_totp_secret() -> str:
    return base32_encode_raw(secrets.token_bytes(20))


def generate_totp_code(
    base32_secret: str,
    timestamp_sec: Optional[float] = None,
    step_seconds: int = 30,
    digits: int = 6,
) -> str:
    key = base32_decode_raw(base32_secret)
    if not key:
        raise ValueError("INVALID_TOTP_SECRET")
    now = time.time() if timestamp_sec is None else timestamp_sec
    counter = int(now // step_seconds)
    counter_bytes = struct.pack(">Q", counter)
    digest = hmac.new(key, counter_bytes, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(binary % (10**digits)).zfill(digits)


def verify_totp_code(
    base32_secret: str,
    candidate_code: str,
    timestamp_sec: Optional[float] = None,
    window_steps: int = 1,
    step_seconds: int = 30,
) -> bool:
    if not isinstance(candidate_code, str):
        return False
    cleaned = re.sub(r"\s+", "", candidate_code)
    if not _SIX_DIGITS_REGEX.match(cleaned):
        return False
    now = time.time() if timestamp_sec is None else timestamp_sec
    for offset in range(-window_steps, window_steps + 1):
        expected = generate_totp_code(
            base32_secret,
            timestamp_sec=now + offset * step_seconds,
            step_seconds=step_seconds,
            digits=6,
        )
        if hmac.compare_digest(expected, cleaned):
            return True
    return False


def build_otpauth_uri(issuer: str, account_email: str, secret: str) -> str:
    label = f"{quote(issuer)}:{quote(account_email)}"
    return (
        f"otpauth://totp/{label}?secret={quote(secret)}&issuer={quote(issuer)}"
        "&algorithm=SHA1&digits=6&period=30"
    )


def hash_backup_code(uid: str, code: str) -> str:
    normalized = re.sub(r"[^A-Z0-9]", "", code.strip().upper())
    return hashlib.sha256(f"{uid}::{normalized}".encode("utf-8")).hexdigest()


def generate_backup_codes(uid: str, count: int = 8) -> Tuple[List[str], List[str]]:
    plaintext: List[str] = []
    hashes: List[str] = []
    for _ in range(count):
        raw = secrets.token_hex(4).upper()
        formatted = f"{raw[:4]}-{raw[4:8]}"
        plaintext.append(formatted)
        hashes.append(hash_backup_code(uid, formatted))
    return plaintext, hashes


# --- HS256 JWT & Signed Gateway Assertions ---
def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def sign_hs256_jwt(payload: Dict[str, Any], secret: str) -> str:
    header_b64 = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header_b64}.{payload_b64}.{_b64url_encode(sig)}"


def verify_hs256_jwt(
    token: str,
    secret: str,
    is_jti_revoked: Optional[Callable[[str], bool]] = None,
) -> Optional[Dict[str, Any]]:
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        header = json.loads(_b64url_decode(parts[0]).decode("utf-8"))
        if header.get("alg") != "HS256":
            return None
        signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
        expected_sig = _b64url_encode(
            hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
        )
        if not hmac.compare_digest(parts[2], expected_sig):
            return None
        payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
        now_sec = int(time.time())
        if not payload.get("sub") or not payload.get("jti"):
            return None
        exp = payload.get("exp")
        if not isinstance(exp, (int, float)) or exp <= now_sec:
            return None
        if is_jti_revoked and is_jti_revoked(str(payload["jti"])):
            return None
        return payload
    except Exception:
        return None


def sign_gateway_assertion(
    principal: "AuthenticatedPrincipal",
    secret: str,
    route_key: Optional[str] = None,
    ttl_sec: int = 60,
) -> str:
    now_sec = int(time.time())
    bounded_ttl = max(5, min(ttl_sec, GATEWAY_ASSERTION_MAX_TTL_SEC))
    payload: Dict[str, Any] = {
        "kind": "gateway_assertion",
        "sub": principal.uid,
        "orgId": principal.org_id,
        "email": principal.email,
        "displayName": principal.display_name,
        "role": principal.role,
        "emailVerified": principal.email_verified,
        "mfaEnabled": principal.mfa_enabled,
        "mfaVerified": principal.mfa_verified,
        "authProvider": principal.auth_provider,
        "routeKey": route_key,
        "jti": f"gwa-{secrets.token_hex(8)}",
        "iat": now_sec,
        "exp": now_sec + bounded_ttl,
    }
    return sign_hs256_jwt(payload, secret)


@dataclass(frozen=True)
class AuthenticatedPrincipal:
    uid: str
    org_id: str
    email: str
    display_name: str
    role: str
    role_label: str
    email_verified: bool
    mfa_enabled: bool
    mfa_verified: bool
    auth_provider: str
    jti: str
    exp: int
    permissions: Tuple[str, ...]

    def to_public_dict(self) -> Dict[str, Any]:
        return {
            "uid": self.uid,
            "orgId": self.org_id,
            "email": self.email,
            "displayName": self.display_name,
            "role": self.role,
            "roleLabel": self.role_label,
            "emailVerified": self.email_verified,
            "mfaEnabled": self.mfa_enabled,
            "mfaVerified": self.mfa_verified,
            "authProvider": self.auth_provider,
            "jti": self.jti,
            "exp": self.exp,
            "permissions": list(self.permissions),
        }


def to_public_user_summary(user: Dict[str, Any]) -> Dict[str, Any]:
    role = str(user.get("role", "TRADER"))
    return {
        "uid": user["uid"],
        "orgId": user.get("orgId") or "org-atlas-primary",
        "email": user["email"],
        "displayName": user["displayName"],
        "role": role,
        "roleLabel": ROLE_DISPLAY_LABELS.get(role, role),
        "mfaEnabled": bool(user.get("mfaEnabled", False)),
        "emailVerified": bool(user.get("emailVerified", False)),
        "createdAtIso": user.get("createdAtIso"),
        "lastLoginIso": user.get("lastLoginIso"),
        "permissions": list(PERMISSION_MATRIX.get(role, ())),
    }


class IdentitySecurityStore:
    """Thread-safe durable identity, RBAC, MFA, revocation, and throttling store."""

    def __init__(self, store_path: Optional[Path] = None) -> None:
        self._lock = RLock()
        self._store_path = store_path
        self._users_by_email: Dict[str, Dict[str, Any]] = {}
        self._revoked_jtis: Dict[str, int] = {}
        self._failed_attempts: Dict[str, Tuple[int, float]] = {}
        self._rate_windows: Dict[str, Deque[float]] = {}
        self._audit_events: Deque[Dict[str, Any]] = deque(maxlen=500)
        self._loaded_path: Optional[Path] = None
        if store_path is not None:
            self._load_from_disk(store_path)

    def configure_path(self, store_path: Path) -> None:
        with self._lock:
            if self._loaded_path != store_path:
                self._store_path = store_path
                self._load_from_disk(store_path)

    def _load_from_disk(self, store_path: Path) -> None:
        self._loaded_path = store_path
        if not store_path.exists():
            return
        try:
            raw = json.loads(store_path.read_text(encoding="utf-8"))
            users = raw.get("users")
            if isinstance(users, dict):
                self._users_by_email = users
            revoked = raw.get("revokedJtis")
            if isinstance(revoked, dict):
                now_sec = int(time.time())
                self._revoked_jtis = {
                    str(k): int(v) for k, v in revoked.items() if isinstance(v, (int, float)) and v > now_sec
                }
        except Exception:
            pass

    def _persist(self) -> None:
        if self._store_path is None:
            return
        self._store_path.parent.mkdir(parents=True, exist_ok=True)
        now_sec = int(time.time())
        active_revoked = {k: v for k, v in self._revoked_jtis.items() if v > now_sec}
        payload = {
            "users": self._users_by_email,
            "revokedJtis": active_revoked,
            "updatedAtIso": datetime.now(timezone.utc).isoformat(),
        }
        tmp_path = self._store_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        os.replace(tmp_path, self._store_path)

    def reset_for_tests(self) -> None:
        with self._lock:
            self._users_by_email.clear()
            self._revoked_jtis.clear()
            self._failed_attempts.clear()
            self._rate_windows.clear()
            self._audit_events.clear()
            self._persist()

    def get_user_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            rec = self._users_by_email.get(email.strip().lower())
            return dict(rec) if rec else None

    def get_user_by_uid(self, uid: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            for rec in self._users_by_email.values():
                if rec.get("uid") == uid:
                    return dict(rec)
            return None

    def list_users(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [dict(u) for u in self._users_by_email.values()]

    def upsert_user(self, user: Dict[str, Any]) -> None:
        with self._lock:
            self._users_by_email[user["email"].strip().lower()] = dict(user)
            self._persist()

    def count_owners(self) -> int:
        with self._lock:
            return sum(1 for u in self._users_by_email.values() if u.get("role") == "OWNER")

    def revoke_jti(self, jti: str, exp: int) -> None:
        with self._lock:
            now_sec = int(time.time())
            self._revoked_jtis = {k: v for k, v in self._revoked_jtis.items() if v > now_sec}
            self._revoked_jtis[jti] = int(exp)
            self._persist()

    def is_jti_revoked(self, jti: str) -> bool:
        with self._lock:
            exp = self._revoked_jtis.get(jti)
            if exp is None:
                return False
            if exp <= int(time.time()):
                del self._revoked_jtis[jti]
                return False
            return True

    def check_lockout(self, key: str) -> Tuple[bool, int]:
        with self._lock:
            rec = self._failed_attempts.get(key)
            if not rec:
                return False, 0
            _, locked_until = rec
            now = time.time()
            if locked_until > now:
                return True, max(1, int(locked_until - now + 0.999))
            if locked_until > 0 and locked_until <= now:
                del self._failed_attempts[key]
            return False, 0

    def record_failed_attempt(self, key: str) -> None:
        with self._lock:
            count, _ = self._failed_attempts.get(key, (0, 0.0))
            next_count = count + 1
            locked_until = time.time() + 60.0 if next_count >= 5 else 0.0
            self._failed_attempts[key] = (next_count, locked_until)
            if len(self._failed_attempts) > 2000:
                self._failed_attempts.pop(next(iter(self._failed_attempts)))

    def clear_failed_attempts(self, key: str) -> None:
        with self._lock:
            self._failed_attempts.pop(key, None)

    def check_rate_limit(self, key: str, max_requests: int, window_sec: float = 60.0) -> Tuple[bool, int]:
        with self._lock:
            now = time.time()
            dq = self._rate_windows.setdefault(key, deque())
            while dq and now - dq[0] >= window_sec:
                dq.popleft()
            if len(dq) >= max_requests:
                retry_after = max(1, int((dq[0] + window_sec - now) + 0.999))
                return False, retry_after
            dq.append(now)
            if len(self._rate_windows) > 2000:
                self._rate_windows.pop(next(iter(self._rate_windows)))
            return True, 0

    def append_audit(self, actor: str, action: str, details: str) -> Dict[str, Any]:
        with self._lock:
            entry = {
                "id": f"AUD-{secrets.token_hex(5).upper()}",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "plane": "P2_CONTROL_PLANE",
                "actor": actor,
                "action": action,
                "details": details,
            }
            self._audit_events.appendleft(entry)
            return entry

    def recent_audits(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._audit_events)[:limit]


_IDENTITY_STORE = IdentitySecurityStore()


def get_identity_store() -> IdentitySecurityStore:
    settings = get_settings()
    if os.environ.get("ATLAS_IDENTITY_IN_MEMORY_ONLY") != "true":
        _IDENTITY_STORE.configure_path(settings.resolved_identity_store_path())
    return _IDENTITY_STORE


def resolve_org_id(raw_org_id: Any) -> str:
    if isinstance(raw_org_id, str):
        trimmed = raw_org_id.strip()
        if _ORG_ID_REGEX.match(trimmed):
            return trimmed
    return "org-atlas-primary"


def extract_bearer_or_cookie_token(request: Request) -> Optional[str]:
    auth_header = request.headers.get("authorization")
    if auth_header:
        match = re.match(r"^Bearer\s+(.+)$", auth_header, flags=re.IGNORECASE)
        if match and match.group(1).strip():
            return match.group(1).strip()
    cookie_token = request.cookies.get(ATLAS_SESSION_COOKIE_NAME)
    if cookie_token and cookie_token.strip():
        return cookie_token.strip()
    return None


def resolve_principal_from_request(request: Request) -> Optional[AuthenticatedPrincipal]:
    settings = get_settings()
    store = get_identity_store()

    # 1. Check signed gateway assertion minted by Express Control Plane
    assertion_token = request.headers.get(GATEWAY_ASSERTION_HEADER)
    if assertion_token and assertion_token.strip():
        payload = verify_hs256_jwt(
            assertion_token.strip(),
            settings.resolved_gateway_shared_secret(),
            is_jti_revoked=store.is_jti_revoked,
        )
        if payload and payload.get("kind") == "gateway_assertion":
            email = str(payload.get("email", "")).lower()
            stored = store.get_user_by_email(email) if email else None
            role = str(stored.get("role") if stored else payload.get("role", "VIEWER"))
            if role not in ROLE_DISPLAY_LABELS:
                role = "VIEWER"
            return AuthenticatedPrincipal(
                uid=str(payload["sub"]),
                org_id=str(stored.get("orgId") if stored else payload.get("orgId", "org-atlas-primary")),
                email=email,
                display_name=str(stored.get("displayName") if stored else payload.get("displayName", "Operator")),
                role=role,
                role_label=ROLE_DISPLAY_LABELS.get(role, role),
                email_verified=bool(payload.get("emailVerified", False)),
                mfa_enabled=bool(stored.get("mfaEnabled") if stored else payload.get("mfaEnabled", False)),
                mfa_verified=bool(payload.get("mfaVerified", False)),
                auth_provider=str(payload.get("authProvider", "gateway_assertion")),
                jti=str(payload["jti"]),
                exp=int(payload["exp"]),
                permissions=PERMISSION_MATRIX.get(role, ()),
            )

    # 2. Check standard HS256 Bearer / Cookie session token
    token = extract_bearer_or_cookie_token(request)
    if not token:
        return None
    payload = verify_hs256_jwt(
        token,
        settings.resolved_auth_secret(),
        is_jti_revoked=store.is_jti_revoked,
    )
    if not payload or payload.get("kind") != "session":
        return None
    email = str(payload.get("email", "")).lower()
    stored = store.get_user_by_email(email)
    role = str(stored.get("role") if stored else payload.get("role", "TRADER"))
    if role not in ROLE_DISPLAY_LABELS:
        role = "VIEWER"
    mfa_enabled = bool(stored.get("mfaEnabled") if stored else payload.get("mfaEnabled", False))
    return AuthenticatedPrincipal(
        uid=str(payload["sub"]),
        org_id=str(stored.get("orgId") if stored else payload.get("orgId", "org-atlas-primary")),
        email=email,
        display_name=str(stored.get("displayName") if stored else payload.get("displayName", "Operator")),
        role=role,
        role_label=ROLE_DISPLAY_LABELS.get(role, role),
        email_verified=bool(payload.get("emailVerified", False)),
        mfa_enabled=mfa_enabled,
        mfa_verified=bool(payload.get("mfaVerified", False)),
        auth_provider="atlas_local",
        jti=str(payload["jti"]),
        exp=int(payload["exp"]),
        permissions=PERMISSION_MATRIX.get(role, ()),
    )


async def require_auth(request: Request) -> AuthenticatedPrincipal:
    principal = resolve_principal_from_request(request)
    if not principal:
        raise HTTPException(
            status_code=401,
            detail="UNAUTHENTICATED: Valid operator JWT or signed gateway assertion required.",
        )
    return principal


def require_permission(permission: str) -> Callable[..., AuthenticatedPrincipal]:
    async def _dependency(
        principal: AuthenticatedPrincipal = Depends(require_auth),
    ) -> AuthenticatedPrincipal:
        if not has_permission(principal.role, permission):
            raise HTTPException(
                status_code=403,
                detail=(
                    f"FORBIDDEN_ROLE: Role {principal.role_label} ({principal.role}) "
                    f"lacks permission '{permission}'."
                ),
            )
        return principal

    return _dependency


def verify_step_up_mfa(
    request: Request,
    principal: AuthenticatedPrincipal,
    body_code: Optional[str] = None,
) -> Tuple[bool, str, Optional[str]]:
    store = get_identity_store()
    code = (body_code or request.headers.get(MFA_CODE_HEADER) or "").strip()

    if principal.auth_provider == "firebase":
        if not principal.email_verified:
            return False, "firebase", "Verified identity required for step-up action."
        if principal.mfa_enabled and not principal.mfa_verified:
            return False, "firebase_mfa", "MFA verification required for step-up action."
        return True, "firebase_verified_session", None

    stored = store.get_user_by_email(principal.email)

    # If the operator came strictly via a gateway assertion from Express (without local mirror),
    # honor mfa_verified only when Express marked mfaEnabled + mfaVerified=True on the signed assertion.
    if not stored and principal.auth_provider == "gateway_assertion":
        if principal.mfa_enabled and principal.mfa_verified:
            return True, "gateway_assertion_mfa_verified", None
        return (
            False,
            "mfa_not_enrolled",
            "Step-up MFA verification required: enroll and verify TOTP MFA on this account first.",
        )

    if not stored or not stored.get("mfaEnabled") or not stored.get("mfaSecret"):
        return (
            False,
            "mfa_not_enrolled",
            "Step-up MFA verification required: enroll and verify TOTP MFA on this account first.",
        )

    if code:
        if verify_totp_code(str(stored["mfaSecret"]), code):
            return True, "totp_step_up", None
        candidate_hash = hash_backup_code(str(stored["uid"]), code)
        backup_hashes = list(stored.get("mfaBackupCodeHashes") or [])
        if candidate_hash in backup_hashes:
            backup_hashes.remove(candidate_hash)
            stored["mfaBackupCodeHashes"] = backup_hashes
            store.upsert_user(stored)
            return True, "totp_backup_code_step_up", None
        return (
            False,
            "totp_step_up",
            "Invalid 6-digit TOTP verification code or backup recovery code for step-up operation.",
        )

    if principal.mfa_verified:
        return True, "mfa_verified_session", None

    return (
        False,
        "totp_step_up",
        "Account has TOTP MFA enrolled; supply valid 6-digit X-Atlas-MFA-Code or totpCode for step-up authorization.",
    )
