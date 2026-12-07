from datetime import datetime, timezone
import time

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .config import get_settings
from .db import check_postgres_health
from .intelligence_routes import router as intelligence_router
from .redis_client import check_redis_health

STARTED_AT = time.monotonic()


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="ATLAS Infrastructure & Quant Sidecar API",
        version="0.2.0",
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )
    app.include_router(intelligence_router)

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
