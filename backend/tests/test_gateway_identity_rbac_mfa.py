from __future__ import annotations

import os
from pathlib import Path
import sys

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("ATLAS_IDENTITY_IN_MEMORY_ONLY", "true")

from app.config import get_settings  # noqa: E402
from app.identity_access import (  # noqa: E402
    AuthenticatedPrincipal,
    PERMISSION_MATRIX,
    generate_totp_code,
    get_identity_store,
    sign_gateway_assertion,
)
from app.main import create_app  # noqa: E402


def _reset_identity() -> None:
    get_identity_store().reset_for_tests()


def test_registration_blocks_privilege_escalation_and_requires_strong_password() -> None:
    _reset_identity()
    client = TestClient(create_app())

    weak_res = client.post(
        "/api/auth/register",
        json={
            "email": "trader@atlas.local",
            "displayName": "Trader One",
            "password": "short",
            "role": "TRADER",
        },
    )
    assert weak_res.status_code == 400

    escalate_res = client.post(
        "/api/auth/register",
        json={
            "email": "attacker@atlas.local",
            "displayName": "Attacker",
            "password": "StrongPassword!123",
            "role": "OWNER",
        },
    )
    assert escalate_res.status_code == 403
    assert "ROLE_ESCALATION_BLOCKED" in escalate_res.json()["reason"]

    ok_res = client.post(
        "/api/auth/register",
        json={
            "email": "viewer@atlas.local",
            "displayName": "Read Only Viewer",
            "password": "StrongPassword!123",
            "role": "VIEWER",
        },
    )
    assert ok_res.status_code == 201
    assert ok_res.json()["user"]["role"] == "VIEWER"


def test_totp_mfa_enrollment_login_challenge_backup_codes_and_step_up_gateway() -> None:
    _reset_identity()
    settings = get_settings()
    settings.atlas_bootstrap_owner_email = "owner@atlas.local"
    app = create_app()
    client = TestClient(app)

    reg = client.post(
        "/api/auth/register",
        json={
            "email": "owner@atlas.local",
            "displayName": "Master Owner",
            "password": "OwnerStrongPass!2026",
            "role": "TRADER",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["user"]["role"] == "OWNER"
    token = reg.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Step-up action denied before MFA enrollment
    blocked = client.post(
        "/api/gateway/rbac/evaluate",
        headers=headers,
        json={"routeKey": "risk/kill-switch/reset"},
    )
    assert blocked.status_code == 200
    assert blocked.json()["allowed"] is False
    assert blocked.json()["checks"]["stepUpMfa"]["passed"] is False

    # Enroll RFC 6238 TOTP MFA
    setup_res = client.post("/api/auth/mfa/setup", headers=headers)
    assert setup_res.status_code == 200
    secret = setup_res.json()["secret"]
    assert "otpauth://totp/" in setup_res.json()["otpauthUri"]

    totp_now = generate_totp_code(secret)
    verify_res = client.post(
        "/api/auth/mfa/verify-setup",
        headers=headers,
        json={"code": totp_now},
    )
    assert verify_res.status_code == 200
    backup_codes = verify_res.json()["backupCodes"]
    assert len(backup_codes) == 8

    # Login now triggers MFA challenge
    login_res = client.post(
        "/api/auth/login",
        json={"email": "owner@atlas.local", "password": "OwnerStrongPass!2026"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["mfaRequired"] is True
    challenge_token = login_res.json()["challengeToken"]

    # Complete login using single-use backup code
    chal_res = client.post(
        "/api/auth/mfa/challenge",
        json={"challengeToken": challenge_token, "code": backup_codes[0]},
    )
    assert chal_res.status_code == 200
    assert chal_res.json()["mfaVerified"] is True
    assert chal_res.json()["remainingBackupCodes"] == 7
    mfa_token = chal_res.json()["token"]

    # Step-up evaluation now passes with TOTP code
    allowed_eval = client.post(
        "/api/gateway/rbac/evaluate",
        headers={"Authorization": f"Bearer {mfa_token}"},
        json={"routeKey": "risk/kill-switch/reset", "totpCode": generate_totp_code(secret)},
    )
    assert allowed_eval.status_code == 200
    assert allowed_eval.json()["allowed"] is True

    # Logout revokes jti immediately
    logout_res = client.post("/api/auth/logout", headers={"Authorization": f"Bearer {mfa_token}"})
    assert logout_res.status_code == 200
    me_after = client.get("/api/auth/me", headers={"Authorization": f"Bearer {mfa_token}"})
    assert me_after.status_code == 401


def test_gateway_ssrf_and_rbac_enforcement() -> None:
    _reset_identity()
    settings = get_settings()
    client = TestClient(create_app())

    # Unauthenticated request rejected
    assert client.get("/api/gateway/status").status_code == 401

    viewer_res = client.post(
        "/api/auth/register",
        json={
            "email": "viewer2@atlas.local",
            "displayName": "Viewer Two",
            "password": "StrongPassword!123",
            "role": "VIEWER",
        },
    )
    viewer_headers = {"Authorization": f"Bearer {viewer_res.json()['token']}"}

    # Path traversal and unallowlisted external route blocked
    assert client.get("/api/gateway/dispatch/../../etc/passwd", headers=viewer_headers).status_code == 403
    assert client.get("/api/gateway/dispatch/http://169.254.169.254/latest", headers=viewer_headers).status_code == 403
    assert client.post("/api/gateway/dispatch/unregistered/admin-hook", headers=viewer_headers).status_code == 403

    # Viewer lacks MARKET_QUALITY_CONFIG permission for ingest route
    denied = client.post(
        "/api/gateway/dispatch/data-plane/poll-external",
        headers=viewer_headers,
        json={},
    )
    assert denied.status_code == 403
    assert "FORBIDDEN_ROLE" in denied.json()["reason"]

    # Separation-of-duties check blocks self-approval
    eval_sod = client.post(
        "/api/gateway/rbac/evaluate",
        headers=viewer_headers,
        json={
            "permission": "PORTFOLIO_READ",
            "creatorId": viewer_res.json()["user"]["uid"],
        },
    )
    assert eval_sod.status_code == 200
    assert eval_sod.json()["allowed"] is False
    assert eval_sod.json()["checks"]["separationOfDuties"]["passed"] is False

    # Signed gateway assertion lets authorized RESEARCHER dispatch local intelligence validation
    researcher_assertion = sign_gateway_assertion(
        AuthenticatedPrincipal(
            uid="usr-gw-res",
            org_id="org-atlas-primary",
            email="gw-res@atlas.local",
            display_name="Gateway Researcher",
            role="RESEARCHER",
            role_label="Researcher",
            email_verified=True,
            mfa_enabled=False,
            mfa_verified=False,
            auth_provider="gateway_assertion",
            jti="gwa-test-1",
            exp=9999999999,
            permissions=PERMISSION_MATRIX["RESEARCHER"],
        ),
        secret=settings.resolved_gateway_shared_secret(),
        route_key="intel/validate",
    )
    gw_ok = client.post(
        "/api/gateway/dispatch/intel/validate",
        headers={"X-Atlas-Gateway-Assertion": researcher_assertion},
        json={"strategy_id": "STRAT-GW-TEST", "instrument_symbol": "XAUUSD", "num_trials": 3},
    )
    assert gw_ok.status_code == 200
    assert gw_ok.json()["success"] is True
