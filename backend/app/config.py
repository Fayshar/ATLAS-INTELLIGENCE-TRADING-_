from functools import lru_cache
from pathlib import Path
import secrets
from threading import Lock
from typing import Optional
from urllib.parse import quote_plus

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = REPO_ROOT / ".env"

if ENV_FILE.exists():
    load_dotenv(ENV_FILE, override=False)

_RUNTIME_SECRET_LOCK = Lock()
_EPHEMERAL_AUTH_SECRET: Optional[str] = None


def _get_or_create_ephemeral_secret() -> str:
    global _EPHEMERAL_AUTH_SECRET
    with _RUNTIME_SECRET_LOCK:
        if _EPHEMERAL_AUTH_SECRET is None:
            _EPHEMERAL_AUTH_SECRET = secrets.token_hex(32)
        return _EPHEMERAL_AUTH_SECRET


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    fastapi_host: str = "127.0.0.1"
    fastapi_port: int = 8000

    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432
    postgres_db: str = "atlas"
    postgres_user: str = "atlas"
    postgres_password: str = ""
    database_url: Optional[str] = None

    redis_host: str = "127.0.0.1"
    redis_port: int = 6379
    redis_url: Optional[str] = None

    atlas_live_trading_enabled: str = "false"

    # Control Plane Identity, RBAC & Gateway configuration
    atlas_auth_secret: Optional[str] = None
    atlas_gateway_shared_secret: Optional[str] = None
    atlas_bootstrap_owner_email: Optional[str] = None
    atlas_identity_store_path: Optional[str] = None
    atlas_control_plane_state_path: Optional[str] = None
    control_plane_base_url: str = "http://127.0.0.1:3000"
    app_url: Optional[str] = None
    allowed_origin: Optional[str] = None
    gateway_rate_limit_rpm: int = 120

    # Internal Event Bus & Workflow Orchestrator (Saga) configuration
    event_bus_max_history: int = 1000
    event_bus_max_retries: int = 3
    event_bus_retry_backoff_ms: int = 150
    event_bus_dedupe_ttl_sec: int = 300
    saga_default_timeout_sec: float = 15.0
    saga_max_history: int = 500
    saga_compensate_on_timeout: bool = True

    def resolved_database_url(self) -> str:
        if self.database_url and self.database_url.strip():
            return self.database_url.strip()
        user = quote_plus(self.postgres_user)
        host = self.postgres_host
        port = self.postgres_port
        db = self.postgres_db
        if self.postgres_password:
            pwd = quote_plus(self.postgres_password)
            return f"postgresql+psycopg2://{user}:{pwd}@{host}:{port}/{db}"
        return f"postgresql+psycopg2://{user}@{host}:{port}/{db}"

    def resolved_redis_url(self) -> str:
        if self.redis_url and self.redis_url.strip():
            return self.redis_url.strip()
        return f"redis://{self.redis_host}:{self.redis_port}/0"

    def resolved_auth_secret(self) -> str:
        if self.atlas_auth_secret and self.atlas_auth_secret.strip():
            return self.atlas_auth_secret.strip()
        return _get_or_create_ephemeral_secret()

    def resolved_gateway_shared_secret(self) -> str:
        if self.atlas_gateway_shared_secret and self.atlas_gateway_shared_secret.strip():
            return self.atlas_gateway_shared_secret.strip()
        return self.resolved_auth_secret()

    def resolved_bootstrap_owner_email(self) -> Optional[str]:
        if self.atlas_bootstrap_owner_email and "@" in self.atlas_bootstrap_owner_email:
            return self.atlas_bootstrap_owner_email.strip().lower()
        return None

    def resolved_identity_store_path(self) -> Path:
        if self.atlas_identity_store_path and self.atlas_identity_store_path.strip():
            return Path(self.atlas_identity_store_path.strip())
        return REPO_ROOT / "backend" / ".runtime" / "identity_store.json"

    def resolved_control_plane_state_path(self) -> Path:
        if self.atlas_control_plane_state_path and self.atlas_control_plane_state_path.strip():
            return Path(self.atlas_control_plane_state_path.strip())
        return REPO_ROOT / "backend" / ".runtime" / "control_plane_state.json"

    @property
    def live_trading_enabled(self) -> bool:
        return self.atlas_live_trading_enabled.strip().lower() == "true"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
