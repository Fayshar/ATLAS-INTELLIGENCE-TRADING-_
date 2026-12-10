from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from pathlib import Path
import sqlite3
import sys
import unittest
from typing import Any, Dict, List, Optional, Tuple

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.data_plane import (  # noqa: E402
    DataPlaneIngestionPipeline,
    L1_HASH_TTL_SECONDS,
    MarketDataNormalizerGate,
    PUBSUB_DQ_CHANNEL,
    RawExternalBarEvent,
    RawExternalFeedEvent,
    RedisMarketSink,
    STREAM_BARS,
    STREAM_DQ,
    STREAM_TICKS,
    TimescaleMarketSink,
    ensure_sqlite_data_plane_schema,
    parse_binance_ticker_payload,
    parse_coinbase_ticker_payload,
    parse_frankfurter_fx_payload,
    parse_kraken_ticker_payload,
    parse_yahoo_chart_payload,
    sanitize_error_message,
)


class FakeRedisPipeline:
    def __init__(self, redis: "FakeRedis") -> None:
        self._redis = redis
        self._ops: List[Tuple[str, Tuple[Any, ...], Dict[str, Any]]] = []

    def xadd(
        self,
        name: str,
        fields: Dict[str, Any],
        maxlen: Optional[int] = None,
        approximate: bool = True,
    ) -> "FakeRedisPipeline":
        self._ops.append(("xadd", (name, fields, maxlen, approximate), {}))
        return self

    def hset(
        self,
        name: str,
        mapping: Optional[Dict[str, Any]] = None,
        **kwargs: Any,
    ) -> "FakeRedisPipeline":
        self._ops.append(("hset", (name, mapping or kwargs), {}))
        return self

    def expire(self, name: str, time: int) -> "FakeRedisPipeline":
        self._ops.append(("expire", (name, time), {}))
        return self

    def publish(self, channel: str, message: str) -> "FakeRedisPipeline":
        self._ops.append(("publish", (channel, message), {}))
        return self

    def execute(self) -> List[Any]:
        results: List[Any] = []
        for op, args, _ in self._ops:
            if op == "xadd":
                results.append(self._redis.xadd(*args))
            elif op == "hset":
                results.append(self._redis.hset(args[0], mapping=args[1]))
            elif op == "expire":
                results.append(self._redis.expire(*args))
            elif op == "publish":
                results.append(self._redis.publish(*args))
        self._ops.clear()
        return results


class FakeRedis:
    def __init__(self) -> None:
        self.streams: Dict[str, List[Tuple[str, Dict[str, Any], Optional[int], bool]]] = {}
        self.hashes: Dict[str, Dict[str, Any]] = {}
        self.ttls: Dict[str, int] = {}
        self.pubsub: List[Tuple[str, str]] = []
        self._seq = 0

    def pipeline(self, transaction: bool = False) -> FakeRedisPipeline:
        return FakeRedisPipeline(self)

    def xadd(
        self,
        name: str,
        fields: Dict[str, Any],
        maxlen: Optional[int] = None,
        approximate: bool = True,
    ) -> str:
        self._seq += 1
        entry_id = f"{self._seq}-0"
        self.streams.setdefault(name, []).append((entry_id, dict(fields), maxlen, approximate))
        return entry_id

    def hset(self, name: str, mapping: Optional[Dict[str, Any]] = None, **kwargs: Any) -> int:
        bucket = self.hashes.setdefault(name, {})
        data = mapping if mapping is not None else kwargs
        for k, v in data.items():
            bucket[str(k)] = str(v)
        return len(data)

    def expire(self, name: str, time: int) -> bool:
        self.ttls[name] = time
        return True

    def publish(self, channel: str, message: str) -> int:
        self.pubsub.append((channel, message))
        return 1


class TestDataPlaneIngestionPipeline(unittest.TestCase):
    def setUp(self) -> None:
        self.now_dt = datetime(2026, 12, 8, 15, 0, 0, tzinfo=timezone.utc)  # Tuesday RTH/NY active
        self.now_ms = int(self.now_dt.timestamp() * 1000)
        self.now_iso = self.now_dt.isoformat()
        self.fake_redis = FakeRedis()
        self.sqlite_conn = sqlite3.connect(":memory:")
        ensure_sqlite_data_plane_schema(self.sqlite_conn)
        self.gate = MarketDataNormalizerGate(collar_bps=150.0, default_max_latency_ms=5000)
        self.pipeline = DataPlaneIngestionPipeline(
            gate=self.gate,
            redis_sink=RedisMarketSink(redis_client=self.fake_redis),
            timescale_sink=TimescaleMarketSink(sqlite_conn=self.sqlite_conn),
        )

    def tearDown(self) -> None:
        self.sqlite_conn.close()

    def test_parses_all_external_feed_adapters_and_normalizes_usd(self) -> None:
        cb_tick = parse_coinbase_ticker_payload(
            {
                "trade_id": 1001,
                "price": "68500.25",
                "size": "0.125",
                "bid": "68499.00",
                "ask": "68501.50",
                "time": self.now_iso,
            },
            "BTC-USD",
            received_at_iso=self.now_iso,
        )
        kr_ticks = parse_kraken_ticker_payload(
            {"error": [], "result": {"XETHZUSD": {"c": ["3420.50", "1.5"], "b": ["3420.10"], "a": ["3421.00"]}}},
            "XETHZUSD",
            received_at_iso=self.now_iso,
            sequence=2001,
        )
        bn_tick = parse_binance_ticker_payload(
            {
                "symbol": "SOLUSDT",
                "lastPrice": "168.42",
                "lastQty": "12.5",
                "bidPrice": "168.40",
                "askPrice": "168.44",
                "closeTime": self.now_ms - 40,
                "lastId": 3001,
            },
            received_at_iso=self.now_iso,
        )
        fx_ticks = parse_frankfurter_fx_payload(
            {"amount": 1.0, "base": "USD", "date": "2026-12-08", "rates": {"EUR": 0.92, "GBP": 0.785, "JPY": 152.4}},
            received_at_iso=self.now_iso,
            sequence=4000,
        )
        yahoo_ticks, yahoo_bars = parse_yahoo_chart_payload(
            {
                "chart": {
                    "result": [
                        {
                            "meta": {"symbol": "SPY", "currency": "USD", "regularMarketPrice": 584.10, "regularMarketTime": int(self.now_ms / 1000)},
                            "timestamp": [
                                int((self.now_ms - 7_200_000) / 1000),  # Closed 1h bar
                                int((self.now_ms - 600_000) / 1000),  # In-progress 1h bar (must drop!)
                            ],
                            "indicators": {
                                "quote": [
                                    {
                                        "open": [582.0, 583.5],
                                        "high": [584.2, 584.9],
                                        "low": [581.5, 583.0],
                                        "close": [583.5, 584.1],
                                        "volume": [1_200_000, 450_000],
                                    }
                                ]
                            },
                        }
                    ]
                }
            },
            canonical_hint="SPY",
            timeframe="1h",
            received_at_iso=self.now_iso,
        )

        res = self.pipeline.ingest_batch(
            raw_ticks=[cb_tick, *kr_ticks, bn_tick, *fx_ticks, *yahoo_ticks],
            raw_bars=yahoo_bars,
            now_ms=self.now_ms,
        )

        self.assertEqual(res.errors, [])
        self.assertEqual(len(res.accepted_ticks), 7)
        self.assertEqual(len(res.accepted_bars), 1)
        self.assertEqual(res.dropped_open_bars, 1)
        self.assertEqual(len(res.quarantine_events), 1)
        self.assertEqual(res.quarantine_events[0].rule_violated, "OPEN_BAR_DROPPED")

        symbols = {t.canonical_symbol: t for t in res.accepted_ticks}
        self.assertIn("BTC/USD", symbols)
        self.assertIn("ETH/USD", symbols)
        self.assertIn("SOL/USD", symbols)
        self.assertIn("EUR/USD", symbols)
        self.assertIn("GBP/USD", symbols)
        self.assertIn("USD/JPY", symbols)
        self.assertIn("SPY", symbols)
        self.assertEqual(symbols["SPY"].trading_session, "US_CASH_RTH")

        # Verify Redis streams + L1 hashes + PubSub channels
        self.assertEqual(len(self.fake_redis.streams[STREAM_TICKS]), 7)
        self.assertEqual(len(self.fake_redis.streams[STREAM_BARS]), 1)
        self.assertEqual(len(self.fake_redis.streams[STREAM_DQ]), 1)
        self.assertEqual(self.fake_redis.hashes["atlas:market:l1:BTC/USD"]["priceUsd"], "68500.25")
        self.assertEqual(self.fake_redis.ttls["atlas:market:l1:BTC/USD"], L1_HASH_TTL_SECONDS)
        self.assertEqual(self.fake_redis.pubsub[-1][0], PUBSUB_DQ_CHANNEL)

        # Verify SQLite persistence matching TimescaleDB DDL
        tick_count = self.sqlite_conn.execute("SELECT COUNT(*) FROM market_ticks").fetchone()[0]
        bar_count = self.sqlite_conn.execute("SELECT COUNT(*) FROM market_ohlcv_bars").fetchone()[0]
        dq_count = self.sqlite_conn.execute("SELECT COUNT(*) FROM data_quality_events").fetchone()[0]
        wm_count = self.sqlite_conn.execute("SELECT COUNT(*) FROM ingestion_watermarks").fetchone()[0]
        self.assertEqual(tick_count, 7)
        self.assertEqual(bar_count, 1)
        self.assertEqual(dq_count, 1)
        self.assertEqual(wm_count, 8)  # 7 tick streams + 1 BAR_1H stream

    def test_quality_gate_quarantines_collar_stale_sequence_and_invalid_values(self) -> None:
        # Seed baseline BTC/USD and ETH/USD ticks cleanly
        seed = self.pipeline.ingest_batch(
            raw_ticks=[
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=68000.0,
                    raw_quantity=0.5,
                    sequence=10,
                    latency_ms=20,
                    received_at_iso=self.now_iso,
                    enforce_contiguous_sequence=True,
                ),
                RawExternalFeedEvent(
                    venue_id="KRAKEN",
                    venue_symbol="XETHZUSD",
                    raw_price=3400.0,
                    raw_quantity=1.0,
                    sequence=10,
                    latency_ms=20,
                    received_at_iso=self.now_iso,
                ),
            ],
            now_ms=self.now_ms,
        )
        self.assertEqual(len(seed.accepted_ticks), 2)

        bad_batch = self.pipeline.ingest_batch(
            raw_ticks=[
                # 1. Price collar violation (+500 bps > 150 bps)
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=71500.0,
                    raw_quantity=0.2,
                    sequence=11,
                    latency_ms=15,
                    received_at_iso=self.now_iso,
                    enforce_contiguous_sequence=True,
                ),
                # 2. Contiguous sequence jump violation (expected 11, got 15)
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=68010.0,
                    raw_quantity=0.2,
                    sequence=15,
                    latency_ms=15,
                    received_at_iso=self.now_iso,
                    enforce_contiguous_sequence=True,
                ),
                # 3. Duplicate/stale sequence on Kraken ETH/USD (10 <= 10)
                RawExternalFeedEvent(
                    venue_id="KRAKEN",
                    venue_symbol="XETHZUSD",
                    raw_price=3401.0,
                    raw_quantity=0.5,
                    sequence=10,
                    latency_ms=15,
                    received_at_iso=self.now_iso,
                ),
                # 4. Stale latency violation
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=68010.0,
                    raw_quantity=0.1,
                    sequence=11,
                    latency_ms=9200,
                    received_at_iso=self.now_iso,
                ),
                # 5. NaN invalid price
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=math.nan,
                    raw_quantity=0.1,
                    sequence=11,
                    latency_ms=10,
                    received_at_iso=self.now_iso,
                ),
                # 6. Independent venue/symbol pair stays uncorrupted and advances cleanly
                RawExternalFeedEvent(
                    venue_id="COINBASE",
                    venue_symbol="BTC-USD",
                    raw_price=68020.0,
                    raw_quantity=0.25,
                    sequence=11,
                    latency_ms=12,
                    received_at_iso=self.now_iso,
                    enforce_contiguous_sequence=True,
                ),
            ],
            raw_bars=[
                # Malformed OHLC (high < open)
                RawExternalBarEvent(
                    venue_id="YAHOO_FINANCE",
                    venue_symbol="SPY",
                    timeframe="1h",
                    bar_start_ms=self.now_ms - 7_200_000,
                    open_price=585.0,
                    high_price=582.0,
                    low_price=581.0,
                    close_price=584.0,
                    volume=1000.0,
                )
            ],
            now_ms=self.now_ms,
        )

        self.assertEqual(len(bad_batch.accepted_ticks), 1)
        self.assertEqual(bad_batch.accepted_ticks[0].sequence, 11)
        rules = [q.rule_violated for q in bad_batch.quarantine_events]
        self.assertEqual(
            rules,
            ["PRICE_COLLAR", "SEQUENCE_GAP", "SEQUENCE_GAP", "STALE_FEED", "INVALID_VALUE", "INVALID_VALUE"],
        )

    def test_weekend_calendar_tags_and_db_idempotency(self) -> None:
        saturday_dt = datetime(2026, 12, 12, 12, 0, 0, tzinfo=timezone.utc)
        saturday_ms = int(saturday_dt.timestamp() * 1000)
        saturday_iso = saturday_dt.isoformat()

        ticks = [
            RawExternalFeedEvent(
                venue_id="FRANKFURTER_ECB",
                venue_symbol="EUR/USD",
                raw_price=1.0842,
                raw_quantity=1.0,
                sequence=100,
                latency_ms=10,
                received_at_iso=saturday_iso,
            ),
            RawExternalFeedEvent(
                venue_id="COINBASE",
                venue_symbol="BTC-USD",
                raw_price=69100.0,
                raw_quantity=0.1,
                sequence=100,
                latency_ms=10,
                received_at_iso=saturday_iso,
            ),
        ]
        res1 = self.pipeline.ingest_batch(raw_ticks=ticks, now_ms=saturday_ms)
        by_sym = {t.canonical_symbol: t for t in res1.accepted_ticks}
        self.assertEqual(by_sym["EUR/USD"].calendar_status, "WEEKEND_SESSION_CLOSED")
        self.assertEqual(by_sym["BTC/USD"].calendar_status, "OPEN")
        self.assertEqual(res1.db_rows_written, 2)

        # Replay identical normalized rows directly to TimescaleMarketSink to confirm ON CONFLICT DO NOTHING idempotency
        sink = TimescaleMarketSink(sqlite_conn=self.sqlite_conn)
        rows_again, _ = sink.write_batch(ticks=res1.accepted_ticks)
        self.assertEqual(rows_again, 0)
        total = self.sqlite_conn.execute("SELECT COUNT(*) FROM market_ticks").fetchone()[0]
        self.assertEqual(total, 2)

    def test_error_sanitizer_redacts_credentials(self) -> None:
        raw = "postgresql+psycopg2://atlas:s3cr3tPass@db.internal:5432/atlas?apiKey=abc123xyz failed"
        sanitized = sanitize_error_message(raw)
        self.assertNotIn("s3cr3tPass", sanitized)
        self.assertNotIn("abc123xyz", sanitized)
        self.assertIn("[REDACTED]", sanitized)


if __name__ == "__main__":
    unittest.main()
