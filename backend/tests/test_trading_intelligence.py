from pathlib import Path
from urllib.parse import quote_plus

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from app.config import get_settings
from app.main import create_app

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _make_db_url(db_name: str) -> str:
    settings = get_settings()
    user = quote_plus(settings.postgres_user)
    if settings.postgres_password:
        pwd = quote_plus(settings.postgres_password)
        return f"postgresql+psycopg2://{user}:{pwd}@{settings.postgres_host}:{settings.postgres_port}/{db_name}"
    return f"postgresql+psycopg2://{user}@{settings.postgres_host}:{settings.postgres_port}/{db_name}"


def test_alembic_0002_clean_database_tables() -> None:
    admin_engine = create_engine(
        _make_db_url("postgres"),
        isolation_level="AUTOCOMMIT",
        future=True,
    )
    clean_db = "atlas_clean_pillars_test"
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
        cfg = AlembicConfig(str(BACKEND_DIR / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
        cfg.set_main_option("sqlalchemy.url", clean_url)
        command.upgrade(cfg, "head")

        engine = create_engine(clean_url, future=True)
        try:
            tables = set(inspect(engine).get_table_names(schema="public"))
            assert {
                "instrument_registry",
                "asset_class_snapshots",
                "strategy_portfolios",
                "cross_market_relationships",
                "validation_reports",
                "shadow_promotion_proposals",
            }.issubset(tables)
        finally:
            engine.dispose()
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


def test_statistical_validation_calibration_and_shadow_promotion_gate() -> None:
    client = TestClient(create_app())

    reg_res = client.get("/api/intel/registry")
    assert reg_res.status_code == 200
    symbols = {i["symbol"] for i in reg_res.json()["instruments"]}
    assert {"XAUUSD", "EURUSD", "GBPUSD", "NASDAQ100", "BTCUSD", "USOIL"}.issubset(symbols)

    val_res = client.post(
        "/api/intel/validate",
        json={"strategy_id": "STRAT-XAU-REALYIELD", "instrument_symbol": "XAUUSD", "num_trials": 5},
    )
    assert val_res.status_code == 200
    rep = val_res.json()["report"]
    assert rep["sampleSize"] == 80
    assert len(rep["calibrationBins"]) == 5
    assert 0.0 <= rep["brierScore"] <= 1.0

    # Cross-market analytics + Redis cache hit on second fetch
    cm1 = client.get("/api/intel/cross-market?regime=RISK_OFF")
    assert cm1.status_code == 200
    assert len(cm1.json()["relationships"]) >= 5
    cm2 = client.get("/api/intel/cross-market?regime=RISK_OFF")
    assert cm2.status_code == 200
    assert cm2.json()["cacheHit"] is True

    # Shadow proposal always begins strictly PENDING_GUARDIAN_REVIEW
    prop_res = client.post(
        "/api/intel/discovery/propose",
        json={
            "strategy_id": "STRAT-SHADOW-DISCOVERY-99",
            "strategy_name": "Oil-Yield Divergence Shadow",
            "instrument_symbol": "USOIL",
            "asset_class": "ENERGY",
            "rationale": "Discovered persistent inflation-transmission spread breakdown lead-lag edge.",
            "validation_report_id": rep["reportId"],
        },
    )
    assert prop_res.status_code == 200
    prop = prop_res.json()["proposal"]
    assert prop["status"] == "PENDING_GUARDIAN_REVIEW"

    # Manual review required before transitioning to PAPER
    rev_res = client.post(
        f"/api/intel/proposals/{prop['proposalId']}/review",
        json={
            "decision": "APPROVE_PAPER",
            "reviewer_id": "RISK_OFFICER_TEST",
            "review_note": "Out-of-sample Brier and t-stat validated for Paper portfolio.",
        },
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["proposal"]["status"] == "APPROVED_PAPER"
