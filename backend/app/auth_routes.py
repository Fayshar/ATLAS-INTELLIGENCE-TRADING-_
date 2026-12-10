from __future__ import annotations

from datetime import datetime, timezone
import secrets
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .config import get_settings
from .identity_access import (
    ATLAS_SESSION_COOKIE_NAME,
    AuthenticatedPrincipal,
    CANONICAL_SPEC_ROLES,
    MFA_CHALLENGE_TTL_SEC,
    OPERATOR_ROLES,
    PERMISSION_MATRIX,
    ROLE_DISPLAY_LABELS,
    SELF_ASSIGNABLE_ROLES,
    SESSION_TTL_SEC,
    build_otpauth_uri,
    enforce_separation_of_duties,
    generate_backup_codes,
    generate_totp_secret,
    get_identity_store,
    hash_backup_code,
    hash_password,
    normalize_role_input,
    require_auth,
    require_permission,
    resolve_org_id,
    sign_hs256_jwt,
    to_public_user_summary,
    validate_email_format,
    validate_password_strength,
    verify_hs256_jwt,
    verify_password,
    verify_step_up_mfa,
    verify_totp_code,
)

router = APIRouter(prefix="/api/auth", tags=["ATLAS Identity & Access"])


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=254)
    displayName: str = Field(..., min_length=2, max_length=100)
    password: str = Field(..., min_length=1, max_length=128)
    role: Optional[str] = None
    orgId: Optional[str] = None


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class MfaChallengeRequest(BaseModel):
    challengeToken: str = Field(..., min_length=10)
    code: str = Field(..., min_length=4, max_length=32)


class MfaVerifySetupRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=12)


class MfaDisableRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)
    code: str = Field(..., min_length=4, max_length=32)


class UpdateRoleRequest(BaseModel):
    role: str = Field(..., min_length=2, max_length=32)
    totpCode: Optional[str] = None
    mfaCode: Optional[str] = None


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _is_https_request(request: Request) -> bool:
    xf_proto = request.headers.get("x-forwarded-proto", "")
    return request.url.scheme == "https" or xf_proto.split(",")[0].strip().lower() == "https"


def _set_session_cookie(request: Request, response: Response, token: str) -> None:
    secure = _is_https_request(request)
    response.set_cookie(
        key=ATLAS_SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SEC,
        path="/",
        httponly=True,
        samesite="none" if secure else "lax",
        secure=secure,
    )


def _clear_session_cookie(request: Request, response: Response) -> None:
    secure = _is_https_request(request)
    response.delete_cookie(
        key=ATLAS_SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="none" if secure else "lax",
        secure=secure,
    )


def _issue_session_token(user: Dict[str, Any], mfa_verified: bool) -> Dict[str, str]:
    settings = get_settings()
    now_sec = int(datetime.now(timezone.utc).timestamp())
    exp = now_sec + SESSION_TTL_SEC
    token = sign_hs256_jwt(
        {
            "kind": "session",
            "sub": user["uid"],
            "orgId": user.get("orgId") or "org-atlas-primary",
            "email": user["email"],
            "displayName": user["displayName"],
            "role": user["role"],
            "emailVerified": bool(user.get("emailVerified", False)),
            "mfaEnabled": bool(user.get("mfaEnabled", False)),
            "mfaVerified": mfa_verified,
            "jti": f"jti-{secrets.token_hex(12)}",
            "iat": now_sec,
            "exp": exp,
        },
        settings.resolved_auth_secret(),
    )
    return {
        "token": token,
        "expiresAtIso": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
    }


@router.post("/register", status_code=201)
async def register_operator(
    payload: RegisterRequest, request: Request, response: Response
) -> Dict[str, Any]:
    store = get_identity_store()
    settings = get_settings()

    allowed, retry_after = store.check_rate_limit(f"register:{_client_ip(request)}", max_requests=25, window_sec=60.0)
    if not allowed:
        response.headers["Retry-After"] = str(retry_after)
        raise HTTPException(
            status_code=429,
            detail=f"AUTH_RATE_LIMIT_EXCEEDED: Too many registration requests. Retry in {retry_after}s.",
        )

    email = payload.email.strip().lower()
    email_ok, email_err = validate_email_format(email)
    if not email_ok:
        raise HTTPException(status_code=400, detail=f"INVALID_EMAIL: {email_err}")

    display_name = payload.displayName.strip()[:100]
    if len(display_name) < 2:
        raise HTTPException(status_code=400, detail="INVALID_DISPLAY_NAME: Display name must be at least 2 characters.")

    pw_ok, pw_reasons = validate_password_strength(payload.password)
    if not pw_ok:
        raise HTTPException(
            status_code=400,
            detail=f"WEAK_PASSWORD: Password requirements not met ({', '.join(pw_reasons)}).",
        )

    if store.get_user_by_email(email):
        raise HTTPException(status_code=409, detail="ACCOUNT_EXISTS: An account with this email already exists.")

    requested_role = normalize_role_input(payload.role)
    bootstrap_owner = settings.resolved_bootstrap_owner_email()
    if bootstrap_owner and email == bootstrap_owner:
        assigned_role = "OWNER"
    elif requested_role in SELF_ASSIGNABLE_ROLES:
        assigned_role = requested_role
    else:
        raise HTTPException(
            status_code=403,
            detail=(
                f"ROLE_ESCALATION_BLOCKED: Self-registration cannot assign privileged role '{requested_role}'. "
                "Choose Trader, Researcher, Viewer, or Analyst."
            ),
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    uid = f"usr-{secrets.token_hex(8)}"
    new_user: Dict[str, Any] = {
        "uid": uid,
        "orgId": resolve_org_id(payload.orgId),
        "email": email,
        "displayName": display_name,
        "role": assigned_role,
        "passwordHash": hash_password(payload.password),
        "emailVerified": False,
        "mfaEnabled": False,
        "mfaSecret": None,
        "mfaPendingSecret": None,
        "mfaBackupCodeHashes": [],
        "createdAtIso": now_iso,
        "lastLoginIso": now_iso,
    }
    store.upsert_user(new_user)

    issued = _issue_session_token(new_user, mfa_verified=False)
    audit = store.append_audit(
        actor=f"{assigned_role} ({email})",
        action="AUTH_USER_REGISTERED",
        details=f"Registered {display_name} ({email}) with role {ROLE_DISPLAY_LABELS[assigned_role]}",
    )
    _set_session_cookie(request, response, issued["token"])
    return {
        "success": True,
        "token": issued["token"],
        "expiresAtIso": issued["expiresAtIso"],
        "mfaRequired": False,
        "user": to_public_user_summary(new_user),
        "auditRecord": audit,
    }


@router.post("/login")
async def login_operator(
    payload: LoginRequest, request: Request, response: Response
) -> Dict[str, Any]:
    store = get_identity_store()
    settings = get_settings()

    allowed, retry_after = store.check_rate_limit(f"login-ip:{_client_ip(request)}", max_requests=30, window_sec=60.0)
    if not allowed:
        response.headers["Retry-After"] = str(retry_after)
        raise HTTPException(
            status_code=429,
            detail=f"AUTH_RATE_LIMIT_EXCEEDED: Too many login attempts. Retry in {retry_after}s.",
        )

    email = payload.email.strip().lower()
    lock_key = f"login:{email or 'unknown'}"
    locked, lock_retry = store.check_lockout(lock_key)
    if locked:
        raise HTTPException(
            status_code=429,
            detail=f"ACCOUNT_LOCKED_TEMP: Too many failed login attempts. Retry in {lock_retry}s.",
        )

    user = store.get_user_by_email(email)
    if not user or not verify_password(payload.password, str(user.get("passwordHash", ""))):
        store.record_failed_attempt(lock_key)
        raise HTTPException(status_code=401, detail="INVALID_CREDENTIALS: Invalid email or password.")

    store.clear_failed_attempts(lock_key)

    if user.get("mfaEnabled") and user.get("mfaSecret"):
        now_sec = int(datetime.now(timezone.utc).timestamp())
        challenge_token = sign_hs256_jwt(
            {
                "kind": "mfa_challenge",
                "sub": user["uid"],
                "orgId": user.get("orgId") or "org-atlas-primary",
                "email": user["email"],
                "displayName": user["displayName"],
                "role": user["role"],
                "emailVerified": bool(user.get("emailVerified", False)),
                "mfaEnabled": True,
                "mfaVerified": False,
                "jti": f"mfa-{secrets.token_hex(10)}",
                "iat": now_sec,
                "exp": now_sec + MFA_CHALLENGE_TTL_SEC,
            },
            settings.resolved_auth_secret(),
        )
        return {
            "success": True,
            "mfaRequired": True,
            "challengeToken": challenge_token,
            "user": {
                "uid": user["uid"],
                "email": user["email"],
                "displayName": user["displayName"],
                "role": user["role"],
                "roleLabel": ROLE_DISPLAY_LABELS.get(user["role"], user["role"]),
            },
        }

    user["lastLoginIso"] = datetime.now(timezone.utc).isoformat()
    store.upsert_user(user)

    issued = _issue_session_token(user, mfa_verified=False)
    audit = store.append_audit(
        actor=f"{user['role']} ({user['email']})",
        action="AUTH_LOGIN_SUCCESS",
        details=f"Authenticated {user['email']} ({ROLE_DISPLAY_LABELS.get(user['role'])}, MFA: disabled)",
    )
    _set_session_cookie(request, response, issued["token"])
    return {
        "success": True,
        "mfaRequired": False,
        "token": issued["token"],
        "expiresAtIso": issued["expiresAtIso"],
        "user": to_public_user_summary(user),
        "auditRecord": audit,
    }


@router.post("/mfa/challenge")
async def verify_mfa_challenge(
    payload: MfaChallengeRequest, request: Request, response: Response
) -> Dict[str, Any]:
    store = get_identity_store()
    settings = get_settings()

    allowed, retry_after = store.check_rate_limit(f"mfa:{_client_ip(request)}", max_requests=30, window_sec=60.0)
    if not allowed:
        response.headers["Retry-After"] = str(retry_after)
        raise HTTPException(
            status_code=429,
            detail=f"AUTH_RATE_LIMIT_EXCEEDED: Too many MFA attempts. Retry in {retry_after}s.",
        )

    challenge_payload = verify_hs256_jwt(
        payload.challengeToken.strip(),
        settings.resolved_auth_secret(),
        is_jti_revoked=store.is_jti_revoked,
    )
    if not challenge_payload or challenge_payload.get("kind") != "mfa_challenge":
        raise HTTPException(
            status_code=401,
            detail="INVALID_MFA_CHALLENGE: MFA challenge token expired or invalid. Sign in again.",
        )

    email = str(challenge_payload.get("email", "")).lower()
    lock_key = f"mfa:{email}"
    locked, lock_retry = store.check_lockout(lock_key)
    if locked:
        raise HTTPException(
            status_code=429,
            detail=f"MFA_LOCKED_TEMP: Too many invalid MFA attempts. Retry in {lock_retry}s.",
        )

    user = store.get_user_by_email(email)
    if not user or not user.get("mfaEnabled") or not user.get("mfaSecret"):
        raise HTTPException(status_code=400, detail="MFA_NOT_CONFIGURED: MFA is not active on this account.")

    code = payload.code.strip()
    verified = verify_totp_code(str(user["mfaSecret"]), code)
    used_backup = False
    if not verified:
        candidate_hash = hash_backup_code(str(user["uid"]), code)
        backup_hashes = list(user.get("mfaBackupCodeHashes") or [])
        if candidate_hash in backup_hashes:
            verified = True
            used_backup = True
            backup_hashes.remove(candidate_hash)
            user["mfaBackupCodeHashes"] = backup_hashes

    if not verified:
        store.record_failed_attempt(lock_key)
        raise HTTPException(
            status_code=401,
            detail="INVALID_MFA_CODE: Invalid 6-digit authenticator code or recovery code.",
        )

    store.clear_failed_attempts(lock_key)
    store.revoke_jti(str(challenge_payload["jti"]), int(challenge_payload["exp"]))
    user["lastLoginIso"] = datetime.now(timezone.utc).isoformat()
    store.upsert_user(user)

    issued = _issue_session_token(user, mfa_verified=True)
    audit = store.append_audit(
        actor=f"{user['role']} ({user['email']})",
        action="AUTH_MFA_BACKUP_USED" if used_backup else "AUTH_MFA_LOGIN_VERIFIED",
        details=f"Verified MFA challenge for {user['email']} ({ROLE_DISPLAY_LABELS.get(user['role'])})",
    )
    _set_session_cookie(request, response, issued["token"])
    return {
        "success": True,
        "token": issued["token"],
        "expiresAtIso": issued["expiresAtIso"],
        "mfaVerified": True,
        "remainingBackupCodes": len(user.get("mfaBackupCodeHashes") or []),
        "user": to_public_user_summary(user),
        "auditRecord": audit,
    }


@router.post("/mfa/setup")
async def initiate_mfa_setup(
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    store = get_identity_store()
    if principal.auth_provider != "atlas_local":
        raise HTTPException(
            status_code=400,
            detail="EXTERNAL_AUTH_MFA: Sign in with local ATLAS credentials to configure TOTP MFA.",
        )
    user = store.get_user_by_email(principal.email)
    if not user:
        raise HTTPException(status_code=404, detail="USER_NOT_FOUND")

    secret = generate_totp_secret()
    user["mfaPendingSecret"] = secret
    store.upsert_user(user)

    return {
        "success": True,
        "secret": secret,
        "otpauthUri": build_otpauth_uri("ATLAS Command Centre", user["email"], secret),
    }


@router.post("/mfa/verify-setup")
async def verify_mfa_setup(
    payload: MfaVerifySetupRequest,
    request: Request,
    response: Response,
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    store = get_identity_store()
    allowed, retry_after = store.check_rate_limit(f"mfa-setup:{_client_ip(request)}", max_requests=20, window_sec=60.0)
    if not allowed:
        response.headers["Retry-After"] = str(retry_after)
        raise HTTPException(status_code=429, detail="AUTH_RATE_LIMIT_EXCEEDED")

    if principal.auth_provider != "atlas_local":
        raise HTTPException(status_code=400, detail="EXTERNAL_AUTH_MFA")

    user = store.get_user_by_email(principal.email)
    if not user or not user.get("mfaPendingSecret"):
        raise HTTPException(status_code=400, detail="NO_PENDING_MFA: Initiate MFA setup before verifying.")

    if not verify_totp_code(str(user["mfaPendingSecret"]), payload.code.strip()):
        raise HTTPException(
            status_code=400,
            detail="INVALID_MFA_CODE: Verification code did not match your authenticator secret.",
        )

    plaintext_codes, hashes = generate_backup_codes(str(user["uid"]), count=8)
    user["mfaSecret"] = user["mfaPendingSecret"]
    user["mfaPendingSecret"] = None
    user["mfaEnabled"] = True
    user["mfaBackupCodeHashes"] = hashes
    store.upsert_user(user)

    issued = _issue_session_token(user, mfa_verified=True)
    audit = store.append_audit(
        actor=f"{user['role']} ({user['email']})",
        action="AUTH_MFA_ENABLED",
        details=f"Enrolled RFC 6238 TOTP MFA and issued 8 backup recovery codes for {user['email']}",
    )
    _set_session_cookie(request, response, issued["token"])
    return {
        "success": True,
        "token": issued["token"],
        "expiresAtIso": issued["expiresAtIso"],
        "mfaVerified": True,
        "backupCodes": plaintext_codes,
        "user": to_public_user_summary(user),
        "auditRecord": audit,
    }


@router.post("/mfa/disable")
async def disable_mfa(
    payload: MfaDisableRequest,
    request: Request,
    response: Response,
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    store = get_identity_store()
    allowed, retry_after = store.check_rate_limit(f"mfa-disable:{_client_ip(request)}", max_requests=15, window_sec=60.0)
    if not allowed:
        response.headers["Retry-After"] = str(retry_after)
        raise HTTPException(status_code=429, detail="AUTH_RATE_LIMIT_EXCEEDED")

    user = store.get_user_by_email(principal.email)
    if not user or not user.get("mfaEnabled") or not user.get("mfaSecret"):
        raise HTTPException(status_code=400, detail="MFA_NOT_ENABLED")

    if not verify_password(payload.password, str(user.get("passwordHash", ""))):
        raise HTTPException(status_code=401, detail="INVALID_PASSWORD: Current password is required to disable MFA.")

    if not verify_totp_code(str(user["mfaSecret"]), payload.code.strip()):
        raise HTTPException(status_code=401, detail="INVALID_MFA_CODE: Current 6-digit TOTP code is required.")

    user["mfaEnabled"] = False
    user["mfaSecret"] = None
    user["mfaPendingSecret"] = None
    user["mfaBackupCodeHashes"] = []
    store.upsert_user(user)

    issued = _issue_session_token(user, mfa_verified=False)
    audit = store.append_audit(
        actor=f"{user['role']} ({user['email']})",
        action="AUTH_MFA_DISABLED",
        details=f"Disabled TOTP MFA on {user['email']}",
    )
    _set_session_cookie(request, response, issued["token"])
    return {
        "success": True,
        "token": issued["token"],
        "expiresAtIso": issued["expiresAtIso"],
        "mfaVerified": False,
        "user": to_public_user_summary(user),
        "auditRecord": audit,
    }


@router.get("/me")
async def get_authenticated_me(
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    store = get_identity_store()
    stored = store.get_user_by_email(principal.email)
    return {
        "success": True,
        "principal": principal.to_public_dict(),
        "remainingBackupCodes": len(stored.get("mfaBackupCodeHashes") or []) if stored else 0,
    }


@router.post("/logout")
async def logout_operator(
    request: Request,
    response: Response,
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    store = get_identity_store()
    store.revoke_jti(principal.jti, principal.exp)
    _clear_session_cookie(request, response)
    return {"success": True}


@router.get("/users")
async def list_operators(
    _principal: AuthenticatedPrincipal = Depends(require_permission("ADMIN_USER_MANAGEMENT")),
) -> Dict[str, Any]:
    store = get_identity_store()
    return {
        "success": True,
        "users": [to_public_user_summary(u) for u in store.list_users()],
    }


@router.post("/users/{user_id}/role")
async def update_operator_role(
    user_id: str,
    payload: UpdateRoleRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(require_permission("ADMIN_USER_MANAGEMENT")),
) -> Dict[str, Any]:
    store = get_identity_store()

    # Step-up MFA required on FastAPI Control Plane for role elevation/demotion
    mfa_ok, mfa_method, mfa_reason = verify_step_up_mfa(
        request, principal, body_code=payload.totpCode or payload.mfaCode
    )
    if not mfa_ok:
        raise HTTPException(
            status_code=403,
            detail=f"STEP_UP_MFA_REQUIRED ({mfa_method}): {mfa_reason}",
        )

    target_user = store.get_user_by_uid(user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="USER_NOT_FOUND")

    next_role = normalize_role_input(payload.role)
    if target_user.get("role") == "OWNER" and next_role != "OWNER" and store.count_owners() <= 1:
        raise HTTPException(
            status_code=400,
            detail="CANNOT_DEMOTE_LAST_OWNER: At least one OWNER account must remain active.",
        )

    # Enforce dual-control separation of duties if a non-OWNER (e.g., MASTER_ADMIN) tries to alter their own role
    if principal.role != "OWNER":
        sod_ok, sod_err = enforce_separation_of_duties(
            creator_id=principal.uid,
            approver_id=target_user["uid"],
            action="ROLE_CHANGE",
            allow_solo_owner_override=False,
            approver_role=principal.role,
        )
        if not sod_ok:
            raise HTTPException(status_code=403, detail=sod_err)

    prev_role = str(target_user["role"])
    target_user["role"] = next_role
    store.upsert_user(target_user)

    audit = store.append_audit(
        actor=f"{principal.role} ({principal.email})",
        action="RBAC_ROLE_UPDATED",
        details=(
            f"Updated {target_user['email']} role from {prev_role} to {next_role} "
            f"({ROLE_DISPLAY_LABELS.get(next_role, next_role)}) via {mfa_method}"
        ),
    )
    return {
        "success": True,
        "user": to_public_user_summary(target_user),
        "auditRecord": audit,
    }


@router.get("/rbac/matrix")
async def get_rbac_matrix(
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    return {
        "success": True,
        "callerRole": principal.role,
        "callerPermissions": list(principal.permissions),
        "canonicalSpecRoles": list(CANONICAL_SPEC_ROLES),
        "operatorRoles": list(OPERATOR_ROLES),
        "roleLabels": ROLE_DISPLAY_LABELS,
        "matrix": {role: list(perms) for role, perms in PERMISSION_MATRIX.items()},
    }
