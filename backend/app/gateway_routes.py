from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import ipaddress
import re
from threading import Lock
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
import httpx
from pydantic import BaseModel, Field

from .config import get_settings
from .identity_access import (
    AuthenticatedPrincipal,
    GATEWAY_ASSERTION_HEADER,
    MFA_CODE_HEADER,
    enforce_separation_of_duties,
    get_identity_store,
    has_permission,
    require_auth,
    sign_gateway_assertion,
    validate_tenant_scope,
    verify_step_up_mfa,
)

router = APIRouter(prefix="/api/gateway", tags=["ATLAS Control Plane Gateway"])

_SAFE_ROUTE_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9\-/]{1,96}$")


@dataclass(frozen=True)
class GatewayRoutePolicy:
    route_key: str
    upstream: str  # "FASTAPI_LOCAL" | "CONTROL_PLANE"
    upstream_path: str
    allowed_methods: Tuple[str, ...]
    required_permission: str
    requires_step_up_mfa: bool
    description: str

    def to_public_dict(self) -> Dict[str, Any]:
        return {
            "routeKey": self.route_key,
            "upstream": self.upstream,
            "upstreamPath": self.upstream_path,
            "allowedMethods": list(self.allowed_methods),
            "requiredPermission": self.required_permission,
            "requiresStepUpMfa": self.requires_step_up_mfa,
            "description": self.description,
        }


GATEWAY_ROUTE_POLICIES: Dict[str, GatewayRoutePolicy] = {
    "system/telemetry": GatewayRoutePolicy(
        route_key="system/telemetry",
        upstream="CONTROL_PLANE",
        upstream_path="/api/system/telemetry",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="Read 7-plane runtime telemetry and health summary",
    ),
    "audit/ledger": GatewayRoutePolicy(
        route_key="audit/ledger",
        upstream="CONTROL_PLANE",
        upstream_path="/api/audit/ledger",
        allowed_methods=("GET",),
        required_permission="AUDIT_READ",
        requires_step_up_mfa=False,
        description="Read tamper-evident SHA-256 audit ledger",
    ),
    "risk/kill-switch": GatewayRoutePolicy(
        route_key="risk/kill-switch",
        upstream="CONTROL_PLANE",
        upstream_path="/api/risk/kill-switch",
        allowed_methods=("POST",),
        required_permission="RISK_KILL_SWITCH_TRIGGER",
        requires_step_up_mfa=False,
        description="Trigger emergency trading halt kill switch",
    ),
    "risk/kill-switch/reset": GatewayRoutePolicy(
        route_key="risk/kill-switch/reset",
        upstream="CONTROL_PLANE",
        upstream_path="/api/risk/kill-switch/reset",
        allowed_methods=("POST",),
        required_permission="RISK_KILL_SWITCH_RESET",
        requires_step_up_mfa=True,
        description="Clear kill switch halt with dual-gate TOTP MFA verification",
    ),
    "risk/limits": GatewayRoutePolicy(
        route_key="risk/limits",
        upstream="CONTROL_PLANE",
        upstream_path="/api/risk/limits",
        allowed_methods=("GET", "POST"),
        required_permission="RISK_LIMITS_WRITE",
        requires_step_up_mfa=False,
        description="Read or update pre-trade Risk Guardian limits",
    ),
    "risk/stress-test": GatewayRoutePolicy(
        route_key="risk/stress-test",
        upstream="CONTROL_PLANE",
        upstream_path="/api/risk/stress-test",
        allowed_methods=("POST",),
        required_permission="RISK_STRESS_TEST",
        requires_step_up_mfa=False,
        description="Run non-destructive pre-trade portfolio stress scenario",
    ),
    "paper/orders": GatewayRoutePolicy(
        route_key="paper/orders",
        upstream="CONTROL_PLANE",
        upstream_path="/api/paper/orders",
        allowed_methods=("GET", "POST"),
        required_permission="ORDER_EXECUTE",
        requires_step_up_mfa=False,
        description="Inspect or submit Risk Guardian validated paper orders",
    ),
    "mas/overview": GatewayRoutePolicy(
        route_key="mas/overview",
        upstream="CONTROL_PLANE",
        upstream_path="/api/mas/overview",
        allowed_methods=("GET",),
        required_permission="MAS_GOVERNANCE_READ",
        requires_step_up_mfa=False,
        description="Inspect MAS autonomy ladder and maker-checker governance queue",
    ),
    "mas/autonomy": GatewayRoutePolicy(
        route_key="mas/autonomy",
        upstream="CONTROL_PLANE",
        upstream_path="/api/mas/autonomy",
        allowed_methods=("POST",),
        required_permission="MAS_AUTONOMY_PROMOTE",
        requires_step_up_mfa=True,
        description="Update MAS autonomy tier (Paper/Shadow cap enforced)",
    ),
    "mas/actions": GatewayRoutePolicy(
        route_key="mas/actions",
        upstream="CONTROL_PLANE",
        upstream_path="/api/mas/actions",
        allowed_methods=("POST",),
        required_permission="MAS_POLICY_WRITE",
        requires_step_up_mfa=True,
        description="Propose maker-checker administrative action",
    ),
    "brokers/health": GatewayRoutePolicy(
        route_key="brokers/health",
        upstream="CONTROL_PLANE",
        upstream_path="/api/brokers/health",
        allowed_methods=("GET",),
        required_permission="BROKER_RECONCILE",
        requires_step_up_mfa=False,
        description="Read broker adapter health and reconciliation state",
    ),
    "intel/registry": GatewayRoutePolicy(
        route_key="intel/registry",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/intel/registry",
        allowed_methods=("GET", "POST"),
        required_permission="MARKET_QUALITY_CONFIG",
        requires_step_up_mfa=False,
        description="List or register instruments in quant intelligence registry",
    ),
    "intel/cross-market": GatewayRoutePolicy(
        route_key="intel/cross-market",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/intel/cross-market",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="Read regime-conditioned cross-market lead-lag analytics",
    ),
    "intel/validate": GatewayRoutePolicy(
        route_key="intel/validate",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/intel/validate",
        allowed_methods=("POST",),
        required_permission="QUANT_CALIBRATE",
        requires_step_up_mfa=False,
        description="Execute DSR/Brier out-of-sample strategy validation",
    ),
    "intel/discovery/propose": GatewayRoutePolicy(
        route_key="intel/discovery/propose",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/intel/discovery/propose",
        allowed_methods=("POST",),
        required_permission="STRATEGY_BACKTEST",
        requires_step_up_mfa=False,
        description="Propose shadow strategy candidate for Guardian review",
    ),
    "intel/proposals": GatewayRoutePolicy(
        route_key="intel/proposals",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/intel/proposals",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="List pending and reviewed shadow promotion proposals",
    ),
    "data-plane/health": GatewayRoutePolicy(
        route_key="data-plane/health",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/data-plane/health",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="Inspect Redis streams and TimescaleDB ingestion health",
    ),
    "data-plane/ingest/ticks": GatewayRoutePolicy(
        route_key="data-plane/ingest/ticks",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/data-plane/ingest/ticks",
        allowed_methods=("POST",),
        required_permission="MARKET_QUALITY_CONFIG",
        requires_step_up_mfa=False,
        description="Ingest normalized ticks through MarketDataNormalizerGate",
    ),
    "data-plane/ingest/bars": GatewayRoutePolicy(
        route_key="data-plane/ingest/bars",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/data-plane/ingest/bars",
        allowed_methods=("POST",),
        required_permission="MARKET_QUALITY_CONFIG",
        requires_step_up_mfa=False,
        description="Ingest closed OHLCV bars into Redis & TimescaleDB",
    ),
    "data-plane/poll-external": GatewayRoutePolicy(
        route_key="data-plane/poll-external",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/data-plane/poll-external",
        allowed_methods=("POST",),
        required_permission="MARKET_QUALITY_CONFIG",
        requires_step_up_mfa=False,
        description="Poll external crypto/FX/equity feeds into data plane",
    ),
    "control-plane/status": GatewayRoutePolicy(
        route_key="control-plane/status",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/control-plane/status",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="Read Control Plane Saga Orchestrator and Internal Event Bus status",
    ),
    "control-plane/sagas/execute": GatewayRoutePolicy(
        route_key="control-plane/sagas/execute",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/control-plane/sagas/execute",
        allowed_methods=("POST",),
        required_permission="AACI_OPERATE",
        requires_step_up_mfa=False,
        description="Execute registered Control Plane Saga workflow with rollback support",
    ),
    "control-plane/events": GatewayRoutePolicy(
        route_key="control-plane/events",
        upstream="FASTAPI_LOCAL",
        upstream_path="/api/control-plane/events",
        allowed_methods=("GET",),
        required_permission="PORTFOLIO_READ",
        requires_step_up_mfa=False,
        description="Inspect hash-chained Internal Event Bus envelopes",
    ),
}

_METRICS_LOCK = Lock()
_GATEWAY_METRICS = {
    "dispatchedTotal": 0,
    "deniedRbacTotal": 0,
    "deniedMfaTotal": 0,
    "blockedUnsafeRouteTotal": 0,
}


def _inc_metric(key: str) -> None:
    with _METRICS_LOCK:
        _GATEWAY_METRICS[key] = _GATEWAY_METRICS.get(key, 0) + 1


def _snapshot_metrics() -> Dict[str, int]:
    with _METRICS_LOCK:
        return dict(_GATEWAY_METRICS)


def validate_safe_route_key(raw_route_key: str) -> str:
    cleaned = raw_route_key.strip().lstrip("/")
    lower = cleaned.lower()
    if (
        ".." in cleaned
        or "\\" in cleaned
        or "//" in cleaned
        or "@" in cleaned
        or "://" in cleaned
        or "%2e" in lower
        or "%2f" in lower
        or "%5c" in lower
        or not _SAFE_ROUTE_KEY_RE.match(cleaned)
    ):
        _inc_metric("blockedUnsafeRouteTotal")
        raise HTTPException(
            status_code=403,
            detail="UNSAFE_GATEWAY_ROUTE: Path traversal, schemes, or control characters are forbidden.",
        )
    return cleaned


def validate_allowlisted_upstream_base_url(base_url: str) -> str:
    parsed = urlparse(base_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password:
        raise HTTPException(status_code=502, detail="INVALID_UPSTREAM_CONFIGURATION")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise HTTPException(status_code=502, detail="INVALID_UPSTREAM_HOST")

    # Allow loopback explicitly for local sidecar <-> Express control plane bridge;
    # block link-local / cloud metadata IPs like 169.254.169.254.
    if host not in {"localhost", "127.0.0.1", "::1"}:
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
                raise HTTPException(status_code=502, detail="BLOCKED_UPSTREAM_IP")
        except ValueError:
            if parsed.scheme != "https":
                raise HTTPException(status_code=502, detail="NON_LOCAL_UPSTREAM_REQUIRES_HTTPS")

    return base_url.rstrip("/")


class RbacEvaluateRequest(BaseModel):
    routeKey: Optional[str] = None
    permission: Optional[str] = None
    creatorId: Optional[str] = None
    resourceOrgId: Optional[str] = None
    totpCode: Optional[str] = None


@router.get("/status")
async def gateway_status(
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    settings = get_settings()
    return {
        "success": True,
        "service": "atlas-fastapi-gateway",
        "liveOrderSubmissionEnabled": settings.live_trading_enabled,
        "rateLimitRpm": settings.gateway_rate_limit_rpm,
        "principal": principal.to_public_dict(),
        "securityControls": {
            "authTokenAlgorithm": "HS256 + scrypt",
            "mfaStandard": "RFC 6238 TOTP (30s / ±1 window + 8 recovery codes)",
            "gatewayAssertion": "HMAC-SHA256 short-lived signed header (X-Atlas-Gateway-Assertion)",
            "ssrfProtection": "Strict allowlisted route registry + path traversal blocker",
            "separationOfDuties": "Dual-control creator != approver enforcement",
        },
        "metrics": _snapshot_metrics(),
        "routes": [policy.to_public_dict() for policy in GATEWAY_ROUTE_POLICIES.values()],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/rbac/evaluate")
async def evaluate_rbac_policy(
    payload: RbacEvaluateRequest,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> Dict[str, Any]:
    required_permission = payload.permission
    requires_mfa = False
    resolved_route: Optional[Dict[str, Any]] = None

    if payload.routeKey:
        safe_key = validate_safe_route_key(payload.routeKey)
        policy = GATEWAY_ROUTE_POLICIES.get(safe_key)
        if not policy:
            raise HTTPException(status_code=404, detail=f"GATEWAY_ROUTE_NOT_ALLOWLISTED: '{safe_key}'")
        required_permission = policy.required_permission
        requires_mfa = policy.requires_step_up_mfa
        resolved_route = policy.to_public_dict()

    if not required_permission:
        raise HTTPException(status_code=400, detail="Provide either 'routeKey' or 'permission'.")

    perm_ok = has_permission(principal.role, required_permission)
    tenant_ok, tenant_reason = validate_tenant_scope(
        actor_org_id=principal.org_id,
        resource_org_id=payload.resourceOrgId,
        actor_role=principal.role,
    )
    sod_ok = True
    sod_reason: Optional[str] = None
    if payload.creatorId:
        sod_ok, sod_reason = enforce_separation_of_duties(
            creator_id=payload.creatorId,
            approver_id=principal.uid,
            action=payload.routeKey or required_permission,
            allow_solo_owner_override=(principal.role == "OWNER"),
            approver_role=principal.role,
        )

    mfa_ok = True
    mfa_method = "not_required"
    mfa_reason: Optional[str] = None
    if requires_mfa:
        mfa_ok, mfa_method, mfa_reason = verify_step_up_mfa(
            request, principal, body_code=payload.totpCode
        )

    allowed = perm_ok and tenant_ok and sod_ok and mfa_ok
    return {
        "success": True,
        "allowed": allowed,
        "principal": {
            "uid": principal.uid,
            "role": principal.role,
            "orgId": principal.org_id,
            "mfaEnabled": principal.mfa_enabled,
            "mfaVerified": principal.mfa_verified,
        },
        "route": resolved_route,
        "checks": {
            "permission": {"passed": perm_ok, "required": required_permission},
            "tenantScope": {"passed": tenant_ok, "reason": tenant_reason},
            "separationOfDuties": {"passed": sod_ok, "reason": sod_reason},
            "stepUpMfa": {"passed": mfa_ok, "required": requires_mfa, "method": mfa_method, "reason": mfa_reason},
        },
    }


@router.api_route(
    "/dispatch/{route_key:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
)
async def dispatch_allowlisted_route(
    route_key: str,
    request: Request,
    principal: AuthenticatedPrincipal = Depends(require_auth),
) -> JSONResponse:
    settings = get_settings()
    store = get_identity_store()

    safe_key = validate_safe_route_key(route_key)
    policy = GATEWAY_ROUTE_POLICIES.get(safe_key)
    if not policy:
        _inc_metric("blockedUnsafeRouteTotal")
        raise HTTPException(
            status_code=403,
            detail=f"GATEWAY_ROUTE_NOT_ALLOWLISTED: Route '{safe_key}' is not in the gateway registry.",
        )

    method = request.method.upper()
    if method not in policy.allowed_methods:
        raise HTTPException(
            status_code=405,
            detail=f"METHOD_NOT_ALLOWED: {method} is not permitted for '{safe_key}'.",
        )

    if not has_permission(principal.role, policy.required_permission):
        _inc_metric("deniedRbacTotal")
        store.append_audit(
            actor=f"{principal.role} ({principal.email})",
            action="GATEWAY_RBAC_DENIED",
            details=f"Blocked {method} /api/gateway/dispatch/{safe_key} (missing {policy.required_permission})",
        )
        raise HTTPException(
            status_code=403,
            detail=(
                f"FORBIDDEN_ROLE: Role {principal.role_label} ({principal.role}) "
                f"lacks permission '{policy.required_permission}'."
            ),
        )

    raw_body = await request.body()
    body_totp: Optional[str] = None
    if raw_body:
        try:
            import json as _json
            parsed_json = _json.loads(raw_body.decode("utf-8"))
            if isinstance(parsed_json, dict):
                raw_code = parsed_json.get("totpCode") or parsed_json.get("mfaCode")
                if isinstance(raw_code, str) and raw_code.strip():
                    body_totp = raw_code.strip()
        except Exception:
            pass

    if policy.requires_step_up_mfa:
        mfa_ok, mfa_method, mfa_reason = verify_step_up_mfa(
            request, principal, body_code=body_totp
        )
        if not mfa_ok:
            _inc_metric("deniedMfaTotal")
            store.append_audit(
                actor=f"{principal.role} ({principal.email})",
                action="GATEWAY_MFA_STEP_UP_DENIED",
                details=f"Step-up MFA rejected for {method} {safe_key} ({mfa_method})",
            )
            raise HTTPException(
                status_code=403,
                detail=f"STEP_UP_MFA_REQUIRED ({mfa_method}): {mfa_reason}",
            )

    assertion_token = sign_gateway_assertion(
        principal=principal,
        secret=settings.resolved_gateway_shared_secret(),
        route_key=policy.route_key,
        ttl_sec=60,
    )

    forward_headers: Dict[str, str] = {
        GATEWAY_ASSERTION_HEADER: assertion_token,
        "x-atlas-forwarded-by": "atlas-fastapi-gateway",
        "x-requested-with": "ATLAS-SPA",
    }
    content_type = request.headers.get("content-type")
    if content_type:
        forward_headers["content-type"] = content_type
    mfa_header = body_totp or request.headers.get(MFA_CODE_HEADER)
    if mfa_header:
        forward_headers[MFA_CODE_HEADER] = mfa_header

    query_str = request.url.query
    upstream_rel = f"{policy.upstream_path}?{query_str}" if query_str else policy.upstream_path

    if policy.upstream == "FASTAPI_LOCAL":
        transport = httpx.ASGITransport(app=request.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://atlas-internal.local", timeout=5.0) as client:
            upstream_res = await client.request(
                method=method,
                url=upstream_rel,
                content=raw_body if raw_body else None,
                headers=forward_headers,
            )
    else:
        validated_base = validate_allowlisted_upstream_base_url(settings.control_plane_base_url)
        try:
            async with httpx.AsyncClient(base_url=validated_base, timeout=5.0, follow_redirects=False) as client:
                upstream_res = await client.request(
                    method=method,
                    url=upstream_rel,
                    content=raw_body if raw_body else None,
                    headers=forward_headers,
                )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail=f"CONTROL_PLANE_UNREACHABLE: Upstream dispatch failed ({type(exc).__name__}).",
            )

    _inc_metric("dispatchedTotal")
    store.append_audit(
        actor=f"{principal.role} ({principal.email})",
        action="GATEWAY_DISPATCHED",
        details=f"Authorized {method} {safe_key} -> {policy.upstream_path} (HTTP {upstream_res.status_code})",
    )

    try:
        payload = upstream_res.json()
    except Exception:
        payload = {"raw": upstream_res.text}

    return JSONResponse(
        status_code=upstream_res.status_code,
        content=payload if isinstance(payload, dict) else {"data": payload},
        headers={"X-Atlas-Gateway-Route": policy.route_key},
    )
