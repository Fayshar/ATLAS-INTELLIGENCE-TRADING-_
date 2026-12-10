"""Add TimescaleDB market data plane tables, hypertables, compression, and retention policies.

Revision ID: 0003_timescaledb_market_data_plane
Revises: 0002_trading_intel_pillars
Create Date: 2026-12-09 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_timescaledb_market_data_plane"
down_revision: Union[str, None] = "0002_trading_intel_pillars"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "market_ticks",
        sa.Column("timestamp_utc", sa.DateTime(timezone=True), primary_key=True, nullable=False),
        sa.Column("tick_id", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("venue_id", sa.String(length=32), nullable=False),
        sa.Column("venue_symbol", sa.String(length=48), nullable=False),
        sa.Column("canonical_symbol", sa.String(length=32), nullable=False),
        sa.Column("instrument_id", sa.String(length=64), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("observed_at_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ingestion_skew_ms", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("sequence", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("scaled_price", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("scaled_quantity", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("notional_quote", sa.Numeric(precision=28, scale=6), nullable=False),
        sa.Column("quote_currency", sa.String(length=16), nullable=False, server_default="USD"),
        sa.Column("fx_conversion_rate", sa.Numeric(precision=18, scale=8), nullable=False, server_default="1.0"),
        sa.Column("price_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("notional_usd", sa.Numeric(precision=28, scale=6), nullable=False),
        sa.Column("bid_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("ask_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("spread_bps", sa.Numeric(precision=12, scale=4), nullable=False, server_default="0"),
        sa.Column("trading_session", sa.String(length=32), nullable=False),
        sa.Column("calendar_id", sa.String(length=32), nullable=False),
        sa.Column("calendar_status", sa.String(length=32), nullable=False),
        sa.Column("quality_score", sa.Numeric(precision=6, scale=4), nullable=False, server_default="1.0"),
        sa.Column("lifecycle_state", sa.String(length=24), nullable=False, server_default="ACCEPTED"),
        sa.Column("metadata_json", sa.Text(), nullable=False, server_default="{}"),
    )
    op.create_index("ix_market_ticks_symbol_time", "market_ticks", ["canonical_symbol", "timestamp_utc"])
    op.create_index("ix_market_ticks_venue_symbol_seq", "market_ticks", ["venue_id", "canonical_symbol", "sequence"])

    op.create_table(
        "market_ohlcv_bars",
        sa.Column("bar_start_utc", sa.DateTime(timezone=True), primary_key=True, nullable=False),
        sa.Column("bar_id", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("venue_id", sa.String(length=32), nullable=False),
        sa.Column("canonical_symbol", sa.String(length=32), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("timeframe", sa.String(length=16), nullable=False),
        sa.Column("bar_end_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("open_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("high_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("low_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("close_usd", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("volume", sa.Numeric(precision=24, scale=8), nullable=False, server_default="0"),
        sa.Column("is_closed", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("session_closed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("feed_source", sa.String(length=48), nullable=False),
        sa.Column("quality_score", sa.Numeric(precision=6, scale=4), nullable=False, server_default="1.0"),
        sa.Column("lifecycle_state", sa.String(length=24), nullable=False, server_default="CLOSED_VERIFIED"),
    )
    op.create_index(
        "ix_market_bars_symbol_tf_start",
        "market_ohlcv_bars",
        ["canonical_symbol", "timeframe", "bar_start_utc"],
    )

    op.create_table(
        "data_quality_events",
        sa.Column("occurred_at_utc", sa.DateTime(timezone=True), primary_key=True, nullable=False),
        sa.Column("event_id", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("venue_id", sa.String(length=32), nullable=False),
        sa.Column("venue_symbol", sa.String(length=48), nullable=False),
        sa.Column("canonical_symbol", sa.String(length=32), nullable=False),
        sa.Column("rule_violated", sa.String(length=32), nullable=False),
        sa.Column("raw_price", sa.Numeric(precision=24, scale=8), nullable=False),
        sa.Column("reference_price", sa.Numeric(precision=24, scale=8), nullable=True),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("action_taken", sa.String(length=24), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
    )
    op.create_index("ix_dq_events_rule_time", "data_quality_events", ["rule_violated", "occurred_at_utc"])
    op.create_index("ix_dq_events_symbol_time", "data_quality_events", ["canonical_symbol", "occurred_at_utc"])

    op.create_table(
        "ingestion_watermarks",
        sa.Column("venue_id", sa.String(length=32), primary_key=True, nullable=False),
        sa.Column("canonical_symbol", sa.String(length=32), primary_key=True, nullable=False),
        sa.Column("stream_kind", sa.String(length=24), primary_key=True, nullable=False),
        sa.Column("last_sequence", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("last_event_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )

    # Conditionally enable TimescaleDB hypertables, columnar compression, and retention
    # when the timescaledb extension is available on the PostgreSQL server.
    op.execute(
        sa.text(
            """
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb') THEN
                    CREATE EXTENSION IF NOT EXISTS timescaledb;

                    PERFORM create_hypertable(
                        'market_ticks',
                        'timestamp_utc',
                        chunk_time_interval => INTERVAL '7 days',
                        if_not_exists => TRUE,
                        migrate_data => TRUE
                    );
                    PERFORM create_hypertable(
                        'market_ohlcv_bars',
                        'bar_start_utc',
                        chunk_time_interval => INTERVAL '30 days',
                        if_not_exists => TRUE,
                        migrate_data => TRUE
                    );
                    PERFORM create_hypertable(
                        'data_quality_events',
                        'occurred_at_utc',
                        chunk_time_interval => INTERVAL '14 days',
                        if_not_exists => TRUE,
                        migrate_data => TRUE
                    );

                    ALTER TABLE market_ticks SET (
                        timescaledb.compress,
                        timescaledb.compress_segmentby = 'canonical_symbol, venue_id'
                    );
                    PERFORM add_compression_policy('market_ticks', INTERVAL '7 days', if_not_exists => TRUE);
                    PERFORM add_retention_policy('market_ticks', INTERVAL '90 days', if_not_exists => TRUE);

                    ALTER TABLE market_ohlcv_bars SET (
                        timescaledb.compress,
                        timescaledb.compress_segmentby = 'canonical_symbol, timeframe'
                    );
                    PERFORM add_compression_policy('market_ohlcv_bars', INTERVAL '30 days', if_not_exists => TRUE);
                    PERFORM add_retention_policy('market_ohlcv_bars', INTERVAL '365 days', if_not_exists => TRUE);

                    PERFORM add_retention_policy('data_quality_events', INTERVAL '180 days', if_not_exists => TRUE);
                END IF;
            END
            $$;
            """
        )
    )


def downgrade() -> None:
    op.drop_table("ingestion_watermarks")
    op.drop_index("ix_dq_events_symbol_time", table_name="data_quality_events")
    op.drop_index("ix_dq_events_rule_time", table_name="data_quality_events")
    op.drop_table("data_quality_events")
    op.drop_index("ix_market_bars_symbol_tf_start", table_name="market_ohlcv_bars")
    op.drop_table("market_ohlcv_bars")
    op.drop_index("ix_market_ticks_venue_symbol_seq", table_name="market_ticks")
    op.drop_index("ix_market_ticks_symbol_time", table_name="market_ticks")
    op.drop_table("market_ticks")
