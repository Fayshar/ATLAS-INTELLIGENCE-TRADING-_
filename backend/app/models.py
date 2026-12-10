from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Index, Numeric, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class AtlasUser(Base):
    __tablename__ = "users"

    uid: Mapped[str] = mapped_column(String(64), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="TRADER")
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class RiskAuthorization(Base):
    __tablename__ = "risk_authorizations"

    auth_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    actor_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    approved: Mapped[bool] = mapped_column(Boolean, nullable=False)
    nonce: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    consumed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class OrderRecord(Base):
    __tablename__ = "orders"

    order_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_order_id: Mapped[str] = mapped_column(String(96), unique=True, nullable=False, index=True)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    order_type: Mapped[str] = mapped_column(String(16), nullable=False)
    execution_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="PAPER_SIM")
    broker_provider: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    quantity: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    limit_price: Mapped[Optional[float]] = mapped_column(Numeric(24, 8), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    risk_auth_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("risk_authorizations.auth_id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class FillRecord(Base):
    __tablename__ = "fills"

    fill_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    order_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("orders.order_id", ondelete="CASCADE"), nullable=False, index=True
    )
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    fill_price: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    fill_quantity: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    fee_usd: Mapped[float] = mapped_column(Numeric(18, 6), nullable=False, default=0)
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class PositionLot(Base):
    __tablename__ = "position_lots"

    lot_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    open_quantity: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    entry_price: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="OPEN")
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class AuditLedgerEntry(Base):
    __tablename__ = "audit_ledger"

    seq_id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    audit_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    actor_id: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    prev_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    entry_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class OutboxEvent(Base):
    __tablename__ = "outbox_events"

    outbox_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    aggregate_type: Mapped[str] = mapped_column(String(64), nullable=False)
    aggregate_id: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING", index=True)
    attempts: Mapped[int] = mapped_column(nullable=False, default=0)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    published_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (Index("ix_outbox_status_created", "status", "created_at"),)


class ConceptDefinition(Base):
    __tablename__ = "concept_definitions"

    concept_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    version: Mapped[str] = mapped_column(String(24), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    lifecycle_state: Mapped[str] = mapped_column(String(32), nullable=False, default="DISCOVERED")
    definition_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class InstrumentRegistryItem(Base):
    __tablename__ = "instrument_registry"

    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    feed_symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    alias_symbols_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    is_flagship: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    feed_source: Mapped[str] = mapped_column(String(32), nullable=False, default="CURATED_BASELINE")
    tick_size: Mapped[float] = mapped_column(Numeric(18, 8), nullable=False, default=0.01)
    lot_size: Mapped[float] = mapped_column(Numeric(18, 6), nullable=False, default=1.0)
    metadata_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class AssetClassSnapshot(Base):
    __tablename__ = "asset_class_snapshots"

    snapshot_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    regime: Mapped[str] = mapped_column(String(32), nullable=False)
    directional_bias: Mapped[str] = mapped_column(String(16), nullable=False)
    conviction_score: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False)
    factors_json: Mapped[str] = mapped_column(Text, nullable=False)
    not_applicable_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    epistemic_tag: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class StrategyPortfolioItem(Base):
    __tablename__ = "strategy_portfolios"

    portfolio_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    instrument_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    strategy_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    strategy_name: Mapped[str] = mapped_column(String(128), nullable=False)
    lifecycle_stage: Mapped[str] = mapped_column(String(32), nullable=False, default="SHADOW")
    capital_allocation_usd: Mapped[float] = mapped_column(Numeric(18, 2), nullable=False, default=0.0)
    weight_pct: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=0.0)
    expected_net_edge_bps: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False, default=0.0)
    sharpe_oos: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False, default=0.0)
    brier_score: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False, default=0.25)
    parameters_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class CrossMarketRelationship(Base):
    __tablename__ = "cross_market_relationships"

    relationship_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    lead_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    lag_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    relationship_type: Mapped[str] = mapped_column(String(32), nullable=False)
    lag_bars: Mapped[int] = mapped_column(nullable=False, default=1)
    corr_all: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False)
    corr_risk_on: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False)
    corr_risk_off: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False)
    corr_vol_shock: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False)
    z_divergence: Mapped[float] = mapped_column(Numeric(8, 4), nullable=False, default=0.0)
    state: Mapped[str] = mapped_column(String(24), nullable=False, default="ALIGNED")
    discovered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class ValidationReport(Base):
    __tablename__ = "validation_reports"

    report_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    strategy_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    instrument_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    sample_size: Mapped[int] = mapped_column(nullable=False)
    t_statistic: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    p_value: Mapped[float] = mapped_column(Numeric(10, 6), nullable=False)
    deflated_sharpe: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    oos_degradation_ratio: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    brier_score: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    calibration_bins_json: Mapped[str] = mapped_column(Text, nullable=False)
    passed_statistical_gate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class ShadowPromotionProposal(Base):
    __tablename__ = "shadow_promotion_proposals"

    proposal_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    strategy_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    strategy_name: Mapped[str] = mapped_column(String(128), nullable=False)
    instrument_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False)
    proposal_type: Mapped[str] = mapped_column(String(32), nullable=False, default="NEW_DISCOVERY")
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    validation_report_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("validation_reports.report_id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING_GUARDIAN_REVIEW", index=True)
    proposed_by: Mapped[str] = mapped_column(String(128), nullable=False)
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    review_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class MarketTickRecord(Base):
    __tablename__ = "market_ticks"

    timestamp_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    tick_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(String(32), nullable=False)
    venue_symbol: Mapped[str] = mapped_column(String(48), nullable=False)
    canonical_symbol: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    instrument_id: Mapped[str] = mapped_column(String(64), nullable=False)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False)
    observed_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ingestion_skew_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    sequence: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    scaled_price: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    scaled_quantity: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    notional_quote: Mapped[float] = mapped_column(Numeric(28, 6), nullable=False)
    quote_currency: Mapped[str] = mapped_column(String(16), nullable=False, default="USD")
    fx_conversion_rate: Mapped[float] = mapped_column(Numeric(18, 8), nullable=False, default=1.0)
    price_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    notional_usd: Mapped[float] = mapped_column(Numeric(28, 6), nullable=False)
    bid_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    ask_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    spread_bps: Mapped[float] = mapped_column(Numeric(12, 4), nullable=False, default=0.0)
    trading_session: Mapped[str] = mapped_column(String(32), nullable=False)
    calendar_id: Mapped[str] = mapped_column(String(32), nullable=False)
    calendar_status: Mapped[str] = mapped_column(String(32), nullable=False)
    quality_score: Mapped[float] = mapped_column(Numeric(6, 4), nullable=False, default=1.0)
    lifecycle_state: Mapped[str] = mapped_column(String(24), nullable=False, default="ACCEPTED")
    metadata_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")

    __table_args__ = (
        Index("ix_market_ticks_symbol_time", "canonical_symbol", "timestamp_utc"),
        Index("ix_market_ticks_venue_symbol_seq", "venue_id", "canonical_symbol", "sequence"),
    )


class MarketOhlcvBarRecord(Base):
    __tablename__ = "market_ohlcv_bars"

    bar_start_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    bar_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(String(32), nullable=False)
    canonical_symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(16), nullable=False)
    bar_end_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    open_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    high_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    low_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    close_usd: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    volume: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False, default=0.0)
    is_closed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    session_closed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    feed_source: Mapped[str] = mapped_column(String(48), nullable=False)
    quality_score: Mapped[float] = mapped_column(Numeric(6, 4), nullable=False, default=1.0)
    lifecycle_state: Mapped[str] = mapped_column(String(24), nullable=False, default="CLOSED_VERIFIED")

    __table_args__ = (
        Index("ix_market_bars_symbol_tf_start", "canonical_symbol", "timeframe", "bar_start_utc"),
    )


class DataQualityEventRecord(Base):
    __tablename__ = "data_quality_events"

    occurred_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    venue_id: Mapped[str] = mapped_column(String(32), nullable=False)
    venue_symbol: Mapped[str] = mapped_column(String(48), nullable=False)
    canonical_symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    rule_violated: Mapped[str] = mapped_column(String(32), nullable=False)
    raw_price: Mapped[float] = mapped_column(Numeric(24, 8), nullable=False)
    reference_price: Mapped[Optional[float]] = mapped_column(Numeric(24, 8), nullable=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    action_taken: Mapped[str] = mapped_column(String(24), nullable=False)
    details: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        Index("ix_dq_events_rule_time", "rule_violated", "occurred_at_utc"),
        Index("ix_dq_events_symbol_time", "canonical_symbol", "occurred_at_utc"),
    )


class IngestionWatermark(Base):
    __tablename__ = "ingestion_watermarks"

    venue_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    canonical_symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    stream_kind: Mapped[str] = mapped_column(String(24), primary_key=True)
    last_sequence: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_event_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


