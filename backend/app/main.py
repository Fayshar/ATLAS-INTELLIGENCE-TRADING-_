from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time
from typing import AsyncIterator, List
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .auth_routes import router as auth_router
from .config import get_settings
from .control_plane_routes import (
    bootstrap_control_plane_components,
    router as control_plane_router,
)
from .data_plane_routes import router as data_plane_router
from .db import check_postgres_health
from .event_bus import get_event_bus
from .gateway_routes import router as gateway_router
from .identity_access import get_identity_store
from .intelligence_routes import router as intelligence_router
from .redis_client import check_redis_health
from .saga_orchestrator import get_saga_orchestrator

STARTED_AT = time.monotonic()


def _build_allowed_cors_origins() -> List[str]:
    cfg = get_settings()
    origins = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    if cfg.app_url and cfg.app_url.strip() and cfg.app_url.strip() != "MY_APP_URL":
        try:
            origins.append(urlparse(cfg.app_url.strip()).scheme + "://" + urlparse(cfg.app_url.strip()).netloc)
        except Exception:
            pass
    if cfg.allowed_origin:
        for raw in cfg.allowed_origin.split(","):
            val = raw.strip()
            if val:
                origins.append(val)
    return list(dict.fromkeys(origins))


@asynccontextmanager
async def _control_plane_lifespan(_app: FastAPI) -> AsyncIterator[None]:
    bootstrap_control_plane_components()
    yield
    get_event_bus().persist_snapshot()


def create_app() -> FastAPI:
    settings = get_settings()
    bootstrap_control_plane_components()

    app = FastAPI(
        title="ATLAS Control Plane Gateway & Quant Sidecar API",
        version="0.4.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        lifespan=_control_plane_lifespan,
    )

    allowed_origins = _build_allowed_cors_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_origin_regex=r"^https://([a-zA-Z0-9-]+\.)*(aistudio\.google\.com|run\.app)$",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "Authorization",
            "X-Requested-With",
            "X-Atlas-MFA-Code",
            "X-Atlas-Gateway-Assertion",
            "x-idempotency-key",
        ],
    )

    @app.middleware("http")
    async def gateway_security_and_rate_limit_middleware(request: Request, call_next):
        path = request.url.path
        if not path.startswith("/health") and not path.startswith("/api/health") and not path.startswith("/ready") and not path.startswith("/api/ready"):
            store = get_identity_store()
            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                or (request.client.host if request.client else "unknown")
            )
            allowed, retry_after = store.check_rate_limit(
                f"gateway-global:{client_ip}",
                max_requests=max(30, settings.gateway_rate_limit_rpm),
                window_sec=60.0,
            )
            if not allowed:
                return JSONResponse(
                    status_code=429,
                    headers={"Retry-After": str(retry_after)},
                    content={
                        "success": False,
                        "error": "RATE_LIMIT_EXCEEDED",
                        "reason": f"FastAPI gateway rate limit reached. Retry in {retry_after}s.",
                        "path": path,
                    },
                )

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
        if path.startswith("/api/auth") or path.startswith("/api/gateway"):
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
            response.headers["Pragma"] = "no-cache"
        return response

    app.include_router(auth_router)
    app.include_router(gateway_router)
    app.include_router(control_plane_router)
    app.include_router(intelligence_router)
    app.include_router(data_plane_router)

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "success": False,
                "error": "HTTP_ERROR",
                "reason": str(exc.detail),
                "path": request.url.path,
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "success": False,
                "error": "VALIDATION_ERROR",
                "reason": "Request payload failed schema validation.",
                "details": exc.errors(),
                "path": request.url.path,
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": "INTERNAL_SERVER_ERROR",
                "reason": "Unexpected FastAPI service error.",
                "path": request.url.path,
            },
        )

    @app.get("/health")
    @app.get("/api/health")
    async def health() -> JSONResponse:
        cfg = get_settings()
        return JSONResponse(
            status_code=200,
            content={
                "status": "ok",
                "service": "atlas-fastapi",
                "runtimeEngine": "python-fastapi",
                "gatewayActive": True,
                "eventBusActive": bool(get_event_bus().get_status()["active"]),
                "sagaOrchestratorActive": bool(get_saga_orchestrator().get_status()["active"]),
                "liveOrderSubmissionEnabled": cfg.live_trading_enabled,
                "uptimeSec": int(round(time.monotonic() - STARTED_AT)),
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    @app.get("/ready")
    @app.get("/api/ready")
    async def ready() -> JSONResponse:
        cfg = get_settings()
        pg = check_postgres_health()
        rd = check_redis_health()

        checks = {
            "postgresConnected": bool(pg["connected"]),
            "redisConnected": bool(rd["connected"]),
            "alembicAtHead": bool(pg["alembicAtHead"]),
            "liveOrderSubmissionDisabled": not cfg.live_trading_enabled,
            "identityGatewayReady": True,
            "eventBusActive": bool(get_event_bus().get_status()["active"]),
            "sagaOrchestratorActive": bool(get_saga_orchestrator().get_status()["active"]),
        }
        is_ready = (
            checks["postgresConnected"]
            and checks["redisConnected"]
            and checks["alembicAtHead"]
        )

        return JSONResponse(
            status_code=200 if is_ready else 503,
            content={
                "status": "ready" if is_ready else "not_ready",
                "ready": is_ready,
                "service": "atlas-fastapi",
                "runtimeEngine": "python-fastapi",
                "liveOrderSubmissionEnabled": cfg.live_trading_enabled,
                "checks": checks,
                "details": {
                    "postgresVersion": pg["postgresVersion"],
                    "alembicRevision": pg["alembicRevision"],
                    "alembicHead": pg["alembicHead"],
                    "postgresError": pg["error"],
                    "redisVersion": rd["redisVersion"],
                    "redisError": rd["error"],
                },
                "uptimeSec": int(round(time.monotonic() - STARTED_AT)),
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    return app


app = create_app()
