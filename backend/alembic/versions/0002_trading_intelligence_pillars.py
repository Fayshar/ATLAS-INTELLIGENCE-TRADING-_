"""Add 7-pillar ATLAS Trading Intelligence tables.

Revision ID: 0002_trading_intel_pillars
Revises: 0001_initial_atlas_schema
Create Date: 2026-11-20 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_trading_intel_pillars"
down_revision: Union[str, None] = "0001_initial_atlas_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "instrument_registry",
        sa.Column("symbol", sa.String(length=32), primary_key=True),
        sa.Column("display_name", sa.String(length=128), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("feed_symbol", sa.String(length=32), nullable=False),
        sa.Column("alias_symbols_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("is_flagship", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("feed_source", sa.String(length=32), nullable=False, server_default="CURATED_BASELINE"),
        sa.Column("tick_size", sa.Numeric(precision=18, scale=8), nullable=False, server_default="0.01"),
        sa.Column("lot_size", sa.Numeric(precision=18, scale=6), nullable=False, server_default="1.0"),
        sa.Column("metadata_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_instrument_registry_asset_class", "instrument_registry", ["asset_class"])

    op.create_table(
        "asset_class_snapshots",
        sa.Column("snapshot_id", sa.String(length=64), primary_key=True),
        sa.Column("symbol", sa.String(length=32), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("regime", sa.String(length=32), nullable=False),
        sa.Column("directional_bias", sa.String(length=16), nullable=False),
        sa.Column("conviction_score", sa.Numeric(precision=8, scale=4), nullable=False),
        sa.Column("factors_json", sa.Text(), nullable=False),
        sa.Column("not_applicable_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("epistemic_tag", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_asset_class_snapshots_symbol", "asset_class_snapshots", ["symbol"])
    op.create_index("ix_asset_class_snapshots_asset_class", "asset_class_snapshots", ["asset_class"])

    op.create_table(
        "strategy_portfolios",
        sa.Column("portfolio_id", sa.String(length=64), primary_key=True),
        sa.Column("instrument_symbol", sa.String(length=32), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("strategy_id", sa.String(length=64), nullable=False),
        sa.Column("strategy_name", sa.String(length=128), nullable=False),
        sa.Column("lifecycle_stage", sa.String(length=32), nullable=False, server_default="SHADOW"),
        sa.Column("capital_allocation_usd", sa.Numeric(precision=18, scale=2), nullable=False, server_default="0"),
        sa.Column("weight_pct", sa.Numeric(precision=6, scale=2), nullable=False, server_default="0"),
        sa.Column("expected_net_edge_bps", sa.Numeric(precision=10, scale=4), nullable=False, server_default="0"),
        sa.Column("sharpe_oos", sa.Numeric(precision=8, scale=4), nullable=False, server_default="0"),
        sa.Column("brier_score", sa.Numeric(precision=8, scale=4), nullable=False, server_default="0.25"),
        sa.Column("parameters_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_strategy_portfolios_symbol", "strategy_portfolios", ["instrument_symbol"])
    op.create_index("ix_strategy_portfolios_class", "strategy_portfolios", ["asset_class"])
    op.create_index("ix_strategy_portfolios_strategy_id", "strategy_portfolios", ["strategy_id"])

    op.create_table(
        "cross_market_relationships",
        sa.Column("relationship_id", sa.String(length=64), primary_key=True),
        sa.Column("lead_symbol", sa.String(length=32), nullable=False),
        sa.Column("lag_symbol", sa.String(length=32), nullable=False),
        sa.Column("relationship_type", sa.String(length=32), nullable=False),
        sa.Column("lag_bars", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("corr_all", sa.Numeric(precision=8, scale=4), nullable=False),
        sa.Column("corr_risk_on", sa.Numeric(precision=8, scale=4), nullable=False),
        sa.Column("corr_risk_off", sa.Numeric(precision=8, scale=4), nullable=False),
        sa.Column("corr_vol_shock", sa.Numeric(precision=8, scale=4), nullable=False),
        sa.Column("z_divergence", sa.Numeric(precision=8, scale=4), nullable=False, server_default="0"),
        sa.Column("state", sa.String(length=24), nullable=False, server_default="ALIGNED"),
        sa.Column(
            "discovered_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_cross_market_lead", "cross_market_relationships", ["lead_symbol"])
    op.create_index("ix_cross_market_lag", "cross_market_relationships", ["lag_symbol"])

    op.create_table(
        "validation_reports",
        sa.Column("report_id", sa.String(length=64), primary_key=True),
        sa.Column("strategy_id", sa.String(length=64), nullable=False),
        sa.Column("instrument_symbol", sa.String(length=32), nullable=False),
        sa.Column("sample_size", sa.Integer(), nullable=False),
        sa.Column("t_statistic", sa.Numeric(precision=10, scale=4), nullable=False),
        sa.Column("p_value", sa.Numeric(precision=10, scale=6), nullable=False),
        sa.Column("deflated_sharpe", sa.Numeric(precision=10, scale=4), nullable=False),
        sa.Column("oos_degradation_ratio", sa.Numeric(precision=10, scale=4), nullable=False),
        sa.Column("brier_score", sa.Numeric(precision=10, scale=4), nullable=False),
        sa.Column("calibration_bins_json", sa.Text(), nullable=False),
        sa.Column("passed_statistical_gate", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_validation_reports_strategy", "validation_reports", ["strategy_id"])
    op.create_index("ix_validation_reports_symbol", "validation_reports", ["instrument_symbol"])

    op.create_table(
        "shadow_promotion_proposals",
        sa.Column("proposal_id", sa.String(length=64), primary_key=True),
        sa.Column("strategy_id", sa.String(length=64), nullable=False),
        sa.Column("strategy_name", sa.String(length=128), nullable=False),
        sa.Column("instrument_symbol", sa.String(length=32), nullable=False),
        sa.Column("asset_class", sa.String(length=32), nullable=False),
        sa.Column("proposal_type", sa.String(length=32), nullable=False, server_default="NEW_DISCOVERY"),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column(
            "validation_report_id",
            sa.String(length=64),
            sa.ForeignKey("validation_reports.report_id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="PENDING_GUARDIAN_REVIEW"),
        sa.Column("proposed_by", sa.String(length=128), nullable=False),
        sa.Column("reviewed_by", sa.String(length=128), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_shadow_proposals_strategy", "shadow_promotion_proposals", ["strategy_id"])
    op.create_index("ix_shadow_proposals_symbol", "shadow_promotion_proposals", ["instrument_symbol"])
    op.create_index("ix_shadow_proposals_status", "shadow_promotion_proposals", ["status"])


def downgrade() -> None:
    op.drop_index("ix_shadow_proposals_status", table_name="shadow_promotion_proposals")
    op.drop_index("ix_shadow_proposals_symbol", table_name="shadow_promotion_proposals")
    op.drop_index("ix_shadow_proposals_strategy", table_name="shadow_promotion_proposals")
    op.drop_table("shadow_promotion_proposals")
    op.drop_index("ix_validation_reports_symbol", table_name="validation_reports")
    op.drop_index("ix_validation_reports_strategy", table_name="validation_reports")
    op.drop_table("validation_reports")
    op.drop_index("ix_cross_market_lag", table_name="cross_market_relationships")
    op.drop_index("ix_cross_market_lead", table_name="cross_market_relationships")
    op.drop_table("cross_market_relationships")
    op.drop_index("ix_strategy_portfolios_strategy_id", table_name="strategy_portfolios")
    op.drop_index("ix_strategy_portfolios_class", table_name="strategy_portfolios")
    op.drop_index("ix_strategy_portfolios_symbol", table_name="strategy_portfolios")
    op.drop_table("strategy_portfolios")
    op.drop_index("ix_asset_class_snapshots_asset_class", table_name="asset_class_snapshots")
    op.drop_index("ix_asset_class_snapshots_symbol", table_name="asset_class_snapshots")
    op.drop_table("asset_class_snapshots")
    op.drop_index("ix_instrument_registry_asset_class", table_name="instrument_registry")
    op.drop_table("instrument_registry")
