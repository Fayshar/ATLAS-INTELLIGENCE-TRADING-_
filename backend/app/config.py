from functools import lru_cache
from pathlib import Path
from typing import Optional
from urllib.parse import quote_plus

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = REPO_ROOT / ".env"

if ENV_FILE.exists():
    load_dotenv(ENV_FILE, override=False)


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

    @property
    def live_trading_enabled(self) -> bool:
        return self.atlas_live_trading_enabled.strip().lower() == "true"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
