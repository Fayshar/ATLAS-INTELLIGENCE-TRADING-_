from __future__ import annotations

from datetime import datetime, timezone
import json
import sqlite3
from typing import Any, Dict, List, Optional, Protocol, Sequence

from .schemas import (
    DataQualityQuarantineEvent,
    NormalizedMarketTick,
    NormalizedOhlcvBar,
    sanitize_error_message,
)


STREAM_TICKS = "atlas:market:ticks:stream"
STREAM_BARS = "atlas:market:bars:stream"
STREAM_DQ = "atlas:market:dq:stream"
PUBSUB_DQ_CHANNEL = "atlas:market:dq"
L1_HASH_TTL_SECONDS = 300


class RedisLike(Protocol):
    def xadd(self, name: str, fields: Dict[str, Any], maxlen: Optional[int] = None, approximate: bool = True) -> Any: ...
    def hset(self, name: str, mapping: Optional[Dict[str, Any]] = None, **kwargs: Any) -> Any: ...
    def expire(self, name: str, time: int) -> Any: ...
    def publish(self, channel: str, message: str) -> Any: ...


def _parse_iso_dt(value: str) -> datetime:
    cleaned = value.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


class RedisMarketSink:
    """
    Streams normalized ticks, closed OHLCV bars, and DQ quarantine telemetry
    into Redis Streams + L1 Hashes + Pub/Sub channels.
    Supports both real redis.Redis clients (with pipelining) and lightweight test doubles.
    """

    def __init__(
        self,
        redis_client: Optional[Any] = None,
        *,
        tick_stream_maxlen: int = 50_000,
        bar_stream_maxlen: int = 25_000,
        dq_stream_maxlen: int = 10_000,
        l1_ttl_sec: int = L1_HASH_TTL_SECONDS,
    ) -> None:
        self._client = redis_client
        self.tick_stream_maxlen = tick_stream_maxlen
        self.bar_stream_maxlen = bar_stream_maxlen
        self.dq_stream_maxlen = dq_stream_maxlen
        self.l1_ttl_sec = l1_ttl_sec

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        from ..redis_client import get_redis_client

        return get_redis_client()

    def publish_batch(
        self,
        *,
        ticks: Sequence[NormalizedMarketTick] = (),
        bars: Sequence[NormalizedOhlcvBar] = (),
        quarantines: Sequence[DataQualityQuarantineEvent] = (),
    ) -> int:
        if not ticks and not bars and not quarantines:
            return 0

        client = self._get_client()
        should_close = self._client is None
        ops_count = 0

        try:
            has_pipeline = hasattr(client, "pipeline") and callable(client.pipeline)
            pipe = client.pipeline(transaction=False) if has_pipeline else client

            for tick in ticks:
                payload_json = json.dumps(tick.to_dict(), separators=(",", ":"))
                stream_fields = {
                    "tickId": tick.tick_id,
                    "venueId": tick.venue_id,
                    "symbol": tick.canonical_symbol,
                    "priceUsd": f"{tick.price_usd}",
                    "spreadBps": f"{tick.spread_bps}",
                    "sequence": str(tick.sequence),
                    "timestampUtc": tick.timestamp_utc,
                    "payload": payload_json,
                }
                pipe.xadd(STREAM_TICKS, stream_fields, maxlen=self.tick_stream_maxlen, approximate=True)

                l1_key = f"atlas:market:l1:{tick.canonical_symbol}"
                pipe.hset(
                    l1_key,
                    mapping={
                        "symbol": tick.canonical_symbol,
                        "venue": tick.venue_id,
                        "priceUsd": f"{tick.price_usd}",
                        "bidUsd": f"{tick.bid_usd}",
                        "askUsd": f"{tick.ask_usd}",
                        "spreadBps": f"{tick.spread_bps}",
                        "qualityScore": f"{tick.quality_score}",
                        "tradingSession": tick.trading_session,
                        "calendarStatus": tick.calendar_status,
                        "sequence": str(tick.sequence),
                        "timestampUtc": tick.timestamp_utc,
                    },
                )
                pipe.expire(l1_key, self.l1_ttl_sec)
                pipe.publish(f"atlas:market:ticks:{tick.canonical_symbol}", payload_json)
                ops_count += 1

            for bar in bars:
                payload_json = json.dumps(bar.to_dict(), separators=(",", ":"))
                pipe.xadd(
                    STREAM_BARS,
                    {
                        "barId": bar.bar_id,
                        "venueId": bar.venue_id,
                        "symbol": bar.canonical_symbol,
                        "timeframe": bar.timeframe,
                        "closeUsd": f"{bar.close_usd}",
                        "barStartUtc": bar.bar_start_utc,
                        "payload": payload_json,
                    },
                    maxlen=self.bar_stream_maxlen,
                    approximate=True,
                )
                pipe.publish(f"atlas:market:bars:{bar.canonical_symbol}", payload_json)
                ops_count += 1

            for dq in quarantines:
                payload_json = json.dumps(dq.to_dict(), separators=(",", ":"))
                pipe.xadd(
                    STREAM_DQ,
                    {
                        "eventId": dq.event_id,
                        "venueId": dq.venue_id,
                        "symbol": dq.canonical_symbol,
                        "rule": dq.rule_violated,
                        "severity": dq.severity,
                        "occurredAtUtc": dq.occurred_at_utc,
                        "payload": payload_json,
                    },
                    maxlen=self.dq_stream_maxlen,
                    approximate=True,
                )
                pipe.publish(PUBSUB_DQ_CHANNEL, payload_json)
                ops_count += 1

            if has_pipeline and hasattr(pipe, "execute"):
                pipe.execute()

            return ops_count
        except Exception as exc:
            raise RuntimeError(f"RedisMarketSink write failed: {sanitize_error_message(str(exc))}") from exc
        finally:
            if should_close and hasattr(client, "close"):
                try:
                    client.close()
                except Exception:
                    pass


def ensure_sqlite_data_plane_schema(conn: sqlite3.Connection) -> None:
    """Create TimescaleDB-equivalent SQLite tables for hermetic offline testing."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS market_ticks (
            timestamp_utc TEXT NOT NULL,
            tick_id TEXT NOT NULL,
            venue_id TEXT NOT NULL,
            venue_symbol TEXT NOT NULL,
            canonical_symbol TEXT NOT NULL,
            instrument_id TEXT NOT NULL,
            asset_class TEXT NOT NULL,
            observed_at_utc TEXT NOT NULL,
            received_at_utc TEXT NOT NULL,
            ingestion_skew_ms INTEGER NOT NULL,
            sequence INTEGER NOT NULL,
            scaled_price REAL NOT NULL,
            scaled_quantity REAL NOT NULL,
            notional_quote REAL NOT NULL,
            quote_currency TEXT NOT NULL,
            fx_conversion_rate REAL NOT NULL,
            price_usd REAL NOT NULL,
            notional_usd REAL NOT NULL,
            bid_usd REAL NOT NULL,
            ask_usd REAL NOT NULL,
            spread_bps REAL NOT NULL,
            trading_session TEXT NOT NULL,
            calendar_id TEXT NOT NULL,
            calendar_status TEXT NOT NULL,
            quality_score REAL NOT NULL,
            lifecycle_state TEXT NOT NULL,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            PRIMARY KEY (timestamp_utc, tick_id)
        );

        CREATE TABLE IF NOT EXISTS market_ohlcv_bars (
            bar_start_utc TEXT NOT NULL,
            bar_id TEXT NOT NULL,
            venue_id TEXT NOT NULL,
            canonical_symbol TEXT NOT NULL,
            asset_class TEXT NOT NULL,
            timeframe TEXT NOT NULL,
            bar_end_utc TEXT NOT NULL,
            open_usd REAL NOT NULL,
            high_usd REAL NOT NULL,
            low_usd REAL NOT NULL,
            close_usd REAL NOT NULL,
            volume REAL NOT NULL,
            is_closed INTEGER NOT NULL,
            session_closed INTEGER NOT NULL,
            feed_source TEXT NOT NULL,
            quality_score REAL NOT NULL,
            lifecycle_state TEXT NOT NULL,
            PRIMARY KEY (bar_start_utc, bar_id)
        );

        CREATE TABLE IF NOT EXISTS data_quality_events (
            occurred_at_utc TEXT NOT NULL,
            event_id TEXT NOT NULL,
            venue_id TEXT NOT NULL,
            venue_symbol TEXT NOT NULL,
            canonical_symbol TEXT NOT NULL,
            rule_violated TEXT NOT NULL,
            raw_price REAL NOT NULL,
            reference_price REAL,
            severity TEXT NOT NULL,
            action_taken TEXT NOT NULL,
            details TEXT NOT NULL,
            PRIMARY KEY (occurred_at_utc, event_id)
        );

        CREATE TABLE IF NOT EXISTS ingestion_watermarks (
            venue_id TEXT NOT NULL,
            canonical_symbol TEXT NOT NULL,
            stream_kind TEXT NOT NULL,
            last_sequence INTEGER NOT NULL DEFAULT 0,
            last_event_utc TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (venue_id, canonical_symbol, stream_kind)
        );
        """
    )


class TimescaleMarketSink:
    """
    Writes normalized ticks, closed bars, data quality quarantine events,
    and monotonic ingestion watermarks into PostgreSQL/TimescaleDB (via SQLAlchemy Engine)
    or SQLite (for offline unit verification).
    All writes are idempotent via ON CONFLICT DO NOTHING / watermark UPSERT.
    """

    def __init__(
        self,
        *,
        engine: Optional[Any] = None,
        sqlite_conn: Optional[sqlite3.Connection] = None,
    ) -> None:
        self._engine = engine
        self._sqlite_conn = sqlite_conn

    def _get_engine(self) -> Any:
        if self._engine is not None:
            return self._engine
        from ..db import get_engine

        return get_engine()

    def write_batch(
        self,
        *,
        ticks: Sequence[NormalizedMarketTick] = (),
        bars: Sequence[NormalizedOhlcvBar] = (),
        quarantines: Sequence[DataQualityQuarantineEvent] = (),
    ) -> Tuple[int, int]:
        """Returns (rows_written_or_attempted, watermarks_updated)."""
        if not ticks and not bars and not quarantines:
            return (0, 0)

        if self._sqlite_conn is not None:
            return self._write_sqlite(self._sqlite_conn, ticks=ticks, bars=bars, quarantines=quarantines)

        return self._write_sqlalchemy(ticks=ticks, bars=bars, quarantines=quarantines)

    def _write_sqlite(
        self,
        conn: sqlite3.Connection,
        *,
        ticks: Sequence[NormalizedMarketTick],
        bars: Sequence[NormalizedOhlcvBar],
        quarantines: Sequence[DataQualityQuarantineEvent],
    ) -> Tuple[int, int]:
        ensure_sqlite_data_plane_schema(conn)
        rows_written = 0
        watermarks = 0
        now_iso = datetime.now(timezone.utc).isoformat()

        with conn:
            for t in ticks:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO market_ticks (
                        timestamp_utc, tick_id, venue_id, venue_symbol, canonical_symbol,
                        instrument_id, asset_class, observed_at_utc, received_at_utc,
                        ingestion_skew_ms, sequence, scaled_price, scaled_quantity,
                        notional_quote, quote_currency, fx_conversion_rate, price_usd,
                        notional_usd, bid_usd, ask_usd, spread_bps, trading_session,
                        calendar_id, calendar_status, quality_score, lifecycle_state, metadata_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        t.timestamp_utc,
                        t.tick_id,
                        t.venue_id,
                        t.venue_symbol,
                        t.canonical_symbol,
                        t.instrument_id,
                        t.asset_class,
                        t.observed_at_utc,
                        t.received_at_utc,
                        t.ingestion_skew_ms,
                        t.sequence,
                        t.scaled_price,
                        t.scaled_quantity,
                        t.notional_quote,
                        t.quote_currency,
                        t.fx_conversion_rate,
                        t.price_usd,
                        t.notional_usd,
                        t.bid_usd,
                        t.ask_usd,
                        t.spread_bps,
                        t.trading_session,
                        t.calendar_id,
                        t.calendar_status,
                        t.quality_score,
                        t.lifecycle_state,
                        json.dumps(t.metadata),
                    ),
                )
                rows_written += max(0, cur.rowcount)
                conn.execute(
                    """
                    INSERT INTO ingestion_watermarks (
                        venue_id, canonical_symbol, stream_kind, last_sequence, last_event_utc, updated_at
                    ) VALUES (?, ?, 'TICK', ?, ?, ?)
                    ON CONFLICT (venue_id, canonical_symbol, stream_kind) DO UPDATE SET
                        last_sequence = MAX(ingestion_watermarks.last_sequence, excluded.last_sequence),
                        last_event_utc = CASE
                            WHEN excluded.last_event_utc > ingestion_watermarks.last_event_utc
                            THEN excluded.last_event_utc
                            ELSE ingestion_watermarks.last_event_utc
                        END,
                        updated_at = excluded.updated_at
                    """,
                    (t.venue_id, t.canonical_symbol, t.sequence, t.timestamp_utc, now_iso),
                )
                watermarks += 1

            for b in bars:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO market_ohlcv_bars (
                        bar_start_utc, bar_id, venue_id, canonical_symbol, asset_class,
                        timeframe, bar_end_utc, open_usd, high_usd, low_usd, close_usd,
                        volume, is_closed, session_closed, feed_source, quality_score, lifecycle_state
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        b.bar_start_utc,
                        b.bar_id,
                        b.venue_id,
                        b.canonical_symbol,
                        b.asset_class,
                        b.timeframe,
                        b.bar_end_utc,
                        b.open_usd,
                        b.high_usd,
                        b.low_usd,
                        b.close_usd,
                        b.volume,
                        1 if b.is_closed else 0,
                        1 if b.session_closed else 0,
                        b.feed_source,
                        b.quality_score,
                        b.lifecycle_state,
                    ),
                )
                rows_written += max(0, cur.rowcount)
                conn.execute(
                    """
                    INSERT INTO ingestion_watermarks (
                        venue_id, canonical_symbol, stream_kind, last_sequence, last_event_utc, updated_at
                    ) VALUES (?, ?, ?, 0, ?, ?)
                    ON CONFLICT (venue_id, canonical_symbol, stream_kind) DO UPDATE SET
                        last_event_utc = CASE
                            WHEN excluded.last_event_utc > ingestion_watermarks.last_event_utc
                            THEN excluded.last_event_utc
                            ELSE ingestion_watermarks.last_event_utc
                        END,
                        updated_at = excluded.updated_at
                    """,
                    (b.venue_id, b.canonical_symbol, f"BAR_{b.timeframe.upper()}", b.bar_end_utc, now_iso),
                )
                watermarks += 1

            for q in quarantines:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO data_quality_events (
                        occurred_at_utc, event_id, venue_id, venue_symbol, canonical_symbol,
                        rule_violated, raw_price, reference_price, severity, action_taken, details
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        q.occurred_at_utc,
                        q.event_id,
                        q.venue_id,
                        q.venue_symbol,
                        q.canonical_symbol,
                        q.rule_violated,
                        q.raw_price,
                        q.reference_price,
                        q.severity,
                        q.action_taken,
                        q.details,
                    ),
                )
                rows_written += max(0, cur.rowcount)

        return (rows_written, watermarks)

    def _write_sqlalchemy(
        self,
        *,
        ticks: Sequence[NormalizedMarketTick],
        bars: Sequence[NormalizedOhlcvBar],
        quarantines: Sequence[DataQualityQuarantineEvent],
    ) -> Tuple[int, int]:
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        from sqlalchemy.orm import Session
        from ..models import (
            DataQualityEventRecord,
            IngestionWatermark,
            MarketOhlcvBarRecord,
            MarketTickRecord,
        )

        engine = self._get_engine()
        rows_written = 0
        watermarks = 0
        now_dt = datetime.now(timezone.utc)
        dialect_name = engine.dialect.name

        with Session(bind=engine) as session:
            if dialect_name == "postgresql":
                if ticks:
                    tick_rows = [
                        {
                            "timestamp_utc": _parse_iso_dt(t.timestamp_utc),
                            "tick_id": t.tick_id,
                            "venue_id": t.venue_id,
                            "venue_symbol": t.venue_symbol,
                            "canonical_symbol": t.canonical_symbol,
                            "instrument_id": t.instrument_id,
                            "asset_class": t.asset_class,
                            "observed_at_utc": _parse_iso_dt(t.observed_at_utc),
                            "received_at_utc": _parse_iso_dt(t.received_at_utc),
                            "ingestion_skew_ms": t.ingestion_skew_ms,
                            "sequence": t.sequence,
                            "scaled_price": t.scaled_price,
                            "scaled_quantity": t.scaled_quantity,
                            "notional_quote": t.notional_quote,
                            "quote_currency": t.quote_currency,
                            "fx_conversion_rate": t.fx_conversion_rate,
                            "price_usd": t.price_usd,
                            "notional_usd": t.notional_usd,
                            "bid_usd": t.bid_usd,
                            "ask_usd": t.ask_usd,
                            "spread_bps": t.spread_bps,
                            "trading_session": t.trading_session,
                            "calendar_id": t.calendar_id,
                            "calendar_status": t.calendar_status,
                            "quality_score": t.quality_score,
                            "lifecycle_state": t.lifecycle_state,
                            "metadata_json": json.dumps(t.metadata),
                        }
                        for t in ticks
                    ]
                    stmt = pg_insert(MarketTickRecord).values(tick_rows).on_conflict_do_nothing(
                        index_elements=["timestamp_utc", "tick_id"]
                    )
                    res = session.execute(stmt)
                    rows_written += max(0, res.rowcount or 0)

                    for t in ticks:
                        wm_stmt = (
                            pg_insert(IngestionWatermark)
                            .values(
                                venue_id=t.venue_id,
                                canonical_symbol=t.canonical_symbol,
                                stream_kind="TICK",
                                last_sequence=t.sequence,
                                last_event_utc=_parse_iso_dt(t.timestamp_utc),
                                updated_at=now_dt,
                            )
                            .on_conflict_do_update(
                                index_elements=["venue_id", "canonical_symbol", "stream_kind"],
                                set_={
                                    "last_sequence": pg_insert(IngestionWatermark).excluded.last_sequence,
                                    "last_event_utc": pg_insert(IngestionWatermark).excluded.last_event_utc,
                                    "updated_at": now_dt,
                                },
                            )
                        )
                        session.execute(wm_stmt)
                        watermarks += 1

                if bars:
                    bar_rows = [
                        {
                            "bar_start_utc": _parse_iso_dt(b.bar_start_utc),
                            "bar_id": b.bar_id,
                            "venue_id": b.venue_id,
                            "canonical_symbol": b.canonical_symbol,
                            "asset_class": b.asset_class,
                            "timeframe": b.timeframe,
                            "bar_end_utc": _parse_iso_dt(b.bar_end_utc),
                            "open_usd": b.open_usd,
                            "high_usd": b.high_usd,
                            "low_usd": b.low_usd,
                            "close_usd": b.close_usd,
                            "volume": b.volume,
                            "is_closed": b.is_closed,
                            "session_closed": b.session_closed,
                            "feed_source": b.feed_source,
                            "quality_score": b.quality_score,
                            "lifecycle_state": b.lifecycle_state,
                        }
                        for b in bars
                    ]
                    stmt = pg_insert(MarketOhlcvBarRecord).values(bar_rows).on_conflict_do_nothing(
                        index_elements=["bar_start_utc", "bar_id"]
                    )
                    res = session.execute(stmt)
                    rows_written += max(0, res.rowcount or 0)

                    for b in bars:
                        wm_stmt = (
                            pg_insert(IngestionWatermark)
                            .values(
                                venue_id=b.venue_id,
                                canonical_symbol=b.canonical_symbol,
                                stream_kind=f"BAR_{b.timeframe.upper()}",
                                last_sequence=0,
                                last_event_utc=_parse_iso_dt(b.bar_end_utc),
                                updated_at=now_dt,
                            )
                            .on_conflict_do_update(
                                index_elements=["venue_id", "canonical_symbol", "stream_kind"],
                                set_={
                                    "last_event_utc": pg_insert(IngestionWatermark).excluded.last_event_utc,
                                    "updated_at": now_dt,
                                },
                            )
                        )
                        session.execute(wm_stmt)
                        watermarks += 1

                if quarantines:
                    dq_rows = [
                        {
                            "occurred_at_utc": _parse_iso_dt(q.occurred_at_utc),
                            "event_id": q.event_id,
                            "venue_id": q.venue_id,
                            "venue_symbol": q.venue_symbol,
                            "canonical_symbol": q.canonical_symbol,
                            "rule_violated": q.rule_violated,
                            "raw_price": q.raw_price,
                            "reference_price": q.reference_price,
                            "severity": q.severity,
                            "action_taken": q.action_taken,
                            "details": q.details,
                        }
                        for q in quarantines
                    ]
                    stmt = pg_insert(DataQualityEventRecord).values(dq_rows).on_conflict_do_nothing(
                        index_elements=["occurred_at_utc", "event_id"]
                    )
                    res = session.execute(stmt)
                    rows_written += max(0, res.rowcount or 0)
            else:
                # Generic SQLAlchemy fallback for non-PostgreSQL dialects
                for t in ticks:
                    ts = _parse_iso_dt(t.timestamp_utc)
                    if session.get(MarketTickRecord, (ts, t.tick_id)) is None:
                        session.add(
                            MarketTickRecord(
                                timestamp_utc=ts,
                                tick_id=t.tick_id,
                                venue_id=t.venue_id,
                                venue_symbol=t.venue_symbol,
                                canonical_symbol=t.canonical_symbol,
                                instrument_id=t.instrument_id,
                                asset_class=t.asset_class,
                                observed_at_utc=_parse_iso_dt(t.observed_at_utc),
                                received_at_utc=_parse_iso_dt(t.received_at_utc),
                                ingestion_skew_ms=t.ingestion_skew_ms,
                                sequence=t.sequence,
                                scaled_price=t.scaled_price,
                                scaled_quantity=t.scaled_quantity,
                                notional_quote=t.notional_quote,
                                quote_currency=t.quote_currency,
                                fx_conversion_rate=t.fx_conversion_rate,
                                price_usd=t.price_usd,
                                notional_usd=t.notional_usd,
                                bid_usd=t.bid_usd,
                                ask_usd=t.ask_usd,
                                spread_bps=t.spread_bps,
                                trading_session=t.trading_session,
                                calendar_id=t.calendar_id,
                                calendar_status=t.calendar_status,
                                quality_score=t.quality_score,
                                lifecycle_state=t.lifecycle_state,
                                metadata_json=json.dumps(t.metadata),
                            )
                        )
                        rows_written += 1

                for b in bars:
                    bs = _parse_iso_dt(b.bar_start_utc)
                    if session.get(MarketOhlcvBarRecord, (bs, b.bar_id)) is None:
                        session.add(
                            MarketOhlcvBarRecord(
                                bar_start_utc=bs,
                                bar_id=b.bar_id,
                                venue_id=b.venue_id,
                                canonical_symbol=b.canonical_symbol,
                                asset_class=b.asset_class,
                                timeframe=b.timeframe,
                                bar_end_utc=_parse_iso_dt(b.bar_end_utc),
                                open_usd=b.open_usd,
                                high_usd=b.high_usd,
                                low_usd=b.low_usd,
                                close_usd=b.close_usd,
                                volume=b.volume,
                                is_closed=b.is_closed,
                                session_closed=b.session_closed,
                                feed_source=b.feed_source,
                                quality_score=b.quality_score,
                                lifecycle_state=b.lifecycle_state,
                            )
                        )
                        rows_written += 1

                for q in quarantines:
                    occ = _parse_iso_dt(q.occurred_at_utc)
                    if session.get(DataQualityEventRecord, (occ, q.event_id)) is None:
                        session.add(
                            DataQualityEventRecord(
                                occurred_at_utc=occ,
                                event_id=q.event_id,
                                venue_id=q.venue_id,
                                venue_symbol=q.venue_symbol,
                                canonical_symbol=q.canonical_symbol,
                                rule_violated=q.rule_violated,
                                raw_price=q.raw_price,
                                reference_price=q.reference_price,
                                severity=q.severity,
                                action_taken=q.action_taken,
                                details=q.details,
                            )
                        )
                        rows_written += 1

            session.commit()
        return (rows_written, watermarks)
