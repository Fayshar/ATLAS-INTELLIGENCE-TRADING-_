from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote_plus

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from app.config import get_settings
from app.main import create_app
from app.redis_client import get_redis_client

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _make_db_url(db_name: str) -> str:
    settings = get_settings()
    user = quote_plus(settings.postgres_user)
    if settings.postgres_password:
        pwd = quote_plus(settings.postgres_password)
        return f"postgresql+psycopg2://{user}:{pwd}@{settings.postgres_host}:{settings.postgres_port}/{db_name}"
    return f"postgresql+psycopg2://{user}@{settings.postgres_host}:{settings.postgres_port}/{db_name}"


def test_fastapi_health_and_ready_endpoints() -> None:
    app = create_app()
    client = TestClient(app)

    health_res = client.get("/api/health")
    assert health_res.status_code == 200
    health_body = health_res.json()
    assert health_body["status"] == "ok"
    assert health_body["service"] == "atlas-fastapi"
    assert health_body["runtimeEngine"] == "python-fastapi"
    assert health_body["liveOrderSubmissionEnabled"] is False

    ready_res = client.get("/api/ready")
    assert ready_res.status_code == 200
    ready_body = ready_res.json()
    assert ready_body["status"] == "ready"
    assert ready_body["ready"] is True
    assert ready_body["checks"]["postgresConnected"] is True
    assert ready_body["checks"]["redisConnected"] is True
    assert ready_body["checks"]["alembicAtHead"] is True
    assert ready_body["checks"]["liveOrderSubmissionDisabled"] is True


def test_fastapi_ready_returns_503_when_dependency_unavailable() -> None:
    app = create_app()
    client = TestClient(app)

    with patch(
        "app.main.check_redis_health",
        return_value={"connected": False, "redisVersion": None, "error": "simulated disconnect"},
    ):
        res = client.get("/api/ready")
        assert res.status_code == 503
        body = res.json()
        assert body["status"] == "not_ready"
        assert body["ready"] is False
        assert body["checks"]["redisConnected"] is False


def test_redis_live_roundtrip() -> None:
    client = get_redis_client()
    try:
        assert client.ping() is True
        client.set("atlas:phase0:test_key", "ok", ex=30)
        assert client.get("atlas:phase0:test_key") == "ok"
        client.delete("atlas:phase0:test_key")
    finally:
        client.close()


def test_alembic_clean_database_upgrade_and_downgrade() -> None:
    admin_engine = create_engine(
        _make_db_url("postgres"),
        isolation_level="AUTOCOMMIT",
        future=True,
    )
    clean_db = "atlas_clean_test"

    try:
        with admin_engine.connect() as conn:
            conn.execute(
                text(
                    f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    f"WHERE datname = '{clean_db}' AND pid <> pg_backend_pid()"
                )
            )
            conn.execute(text(f"DROP DATABASE IF EXISTS {clean_db}"))
            conn.execute(text(f"CREATE DATABASE {clean_db}"))

        clean_url = _make_db_url(clean_db)
        alembic_cfg = AlembicConfig(str(BACKEND_DIR / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", clean_url)

        # Clean empty DB -> upgrade head
        command.upgrade(alembic_cfg, "head")

        clean_engine = create_engine(clean_url, future=True)
        try:
            inspector = inspect(clean_engine)
            tables = set(inspector.get_table_names(schema="public"))
            expected_tables = {
                "alembic_version",
                "users",
                "risk_authorizations",
                "orders",
                "fills",
                "position_lots",
                "audit_ledger",
                "outbox_events",
                "concept_definitions",
                "market_ticks",
                "market_ohlcv_bars",
                "data_quality_events",
                "ingestion_watermarks",
            }
            assert expected_tables.issubset(tables)

            with clean_engine.connect() as conn:
                rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
                assert rev == "0003_timescaledb_market_data_plane"

            # Verify reversible clean downgrade -> upgrade idempotency
            command.downgrade(alembic_cfg, "base")
            inspector_after_down = inspect(clean_engine)
            assert "orders" not in set(inspector_after_down.get_table_names(schema="public"))

            command.upgrade(alembic_cfg, "head")
            inspector_after_reup = inspect(clean_engine)
            assert expected_tables.issubset(set(inspector_after_reup.get_table_names(schema="public")))
        finally:
            clean_engine.dispose()
    finally:
        with admin_engine.connect() as conn:
            conn.execute(
                text(
                    f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    f"WHERE datname = '{clean_db}' AND pid <> pg_backend_pid()"
                )
            )
            conn.execute(text(f"DROP DATABASE IF EXISTS {clean_db}"))
        admin_engine.dispose()
