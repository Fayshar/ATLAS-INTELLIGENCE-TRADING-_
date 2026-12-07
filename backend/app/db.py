from pathlib import Path
import re
from typing import Any, Dict, Optional

from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from .config import get_settings

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI_PATH = BACKEND_DIR / "alembic.ini"

_cached_engine: Optional[Engine] = None
_cached_url: Optional[str] = None


def _sanitize_error(err: Exception) -> str:
    msg = str(err)
    return re.sub(r"://([^:@/\s]+):([^@/\s]+)@", r"://\1:[REDACTED]@", msg)


def get_engine(database_url: Optional[str] = None) -> Engine:
    global _cached_engine, _cached_url
    url = database_url or get_settings().resolved_database_url()
    if database_url is not None:
        return create_engine(url, pool_pre_ping=True, future=True)
    if _cached_engine is None or _cached_url != url:
        if _cached_engine is not None:
            _cached_engine.dispose()
        _cached_engine = create_engine(url, pool_pre_ping=True, future=True)
        _cached_url = url
    return _cached_engine


def get_expected_alembic_head() -> Optional[str]:
    if not ALEMBIC_INI_PATH.exists():
        return None
    cfg = AlembicConfig(str(ALEMBIC_INI_PATH))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    script = ScriptDirectory.from_config(cfg)
    return script.get_current_head()


def check_postgres_health(database_url: Optional[str] = None) -> Dict[str, Any]:
    expected_head = get_expected_alembic_head()
    try:
        engine = get_engine(database_url)
        with engine.connect() as conn:
            row = conn.execute(text("SELECT 1 AS ok, version() AS pg_version")).first()
            pg_version = row.pg_version if row else None

            table_exists = conn.execute(
                text(
                    "SELECT EXISTS ("
                    "SELECT 1 FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_name = 'alembic_version'"
                    ")"
                )
            ).scalar()

            current_rev: Optional[str] = None
            if table_exists:
                current_rev = conn.execute(
                    text("SELECT version_num FROM alembic_version LIMIT 1")
                ).scalar()

        alembic_at_head = bool(expected_head and current_rev == expected_head)
        return {
            "connected": True,
            "postgresVersion": pg_version.split(" on ")[0] if isinstance(pg_version, str) else None,
            "alembicRevision": current_rev,
            "alembicHead": expected_head,
            "alembicAtHead": alembic_at_head,
            "error": None,
        }
    except Exception as exc:
        return {
            "connected": False,
            "postgresVersion": None,
            "alembicRevision": None,
            "alembicHead": expected_head,
            "alembicAtHead": False,
            "error": _sanitize_error(exc),
        }
