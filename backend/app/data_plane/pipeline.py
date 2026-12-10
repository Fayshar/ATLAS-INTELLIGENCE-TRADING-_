from __future__ import annotations

import argparse
import asyncio
import signal
from typing import List, Optional, Sequence

from .connectors import fetch_external_market_feeds
from .quality_gate import MarketDataNormalizerGate
from .schemas import (
    PipelineIngestResult,
    RawExternalBarEvent,
    RawExternalFeedEvent,
    sanitize_error_message,
)
from .sinks import RedisMarketSink, TimescaleMarketSink


class DataPlaneIngestionPipeline:
    """
    Coordinates external feed consumption -> S1-S5 schema normalization & S4 quality gating
    -> dual fan-out to Redis (Streams, L1 Hashes, Pub/Sub) and PostgreSQL/TimescaleDB.
    """

    def __init__(
        self,
        *,
        gate: Optional[MarketDataNormalizerGate] = None,
        redis_sink: Optional[RedisMarketSink] = None,
        timescale_sink: Optional[TimescaleMarketSink] = None,
    ) -> None:
        self.gate = gate or MarketDataNormalizerGate()
        self.redis_sink = redis_sink or RedisMarketSink()
        self.timescale_sink = timescale_sink or TimescaleMarketSink()

    def ingest_batch(
        self,
        *,
        raw_ticks: Sequence[RawExternalFeedEvent] = (),
        raw_bars: Sequence[RawExternalBarEvent] = (),
        now_ms: Optional[int] = None,
        publish_redis: bool = True,
        persist_db: bool = True,
    ) -> PipelineIngestResult:
        result = PipelineIngestResult()

        for raw_tick in raw_ticks:
            tick, dq = self.gate.normalize_tick(raw_tick, now_ms=now_ms)
            if tick is not None:
                result.accepted_ticks.append(tick)
            if dq is not None:
                result.quarantine_events.append(dq)

        for raw_bar in raw_bars:
            bar, dq, was_open_dropped = self.gate.normalize_bar(raw_bar, now_ms=now_ms)
            if bar is not None:
                result.accepted_bars.append(bar)
            if dq is not None:
                result.quarantine_events.append(dq)
            if was_open_dropped:
                result.dropped_open_bars += 1

        if publish_redis and (
            result.accepted_ticks or result.accepted_bars or result.quarantine_events
        ):
            try:
                result.redis_published = self.redis_sink.publish_batch(
                    ticks=result.accepted_ticks,
                    bars=result.accepted_bars,
                    quarantines=result.quarantine_events,
                )
            except Exception as exc:
                result.errors.append(f"redis_sink: {sanitize_error_message(str(exc))}")

        if persist_db and (
            result.accepted_ticks or result.accepted_bars or result.quarantine_events
        ):
            try:
                rows, watermarks = self.timescale_sink.write_batch(
                    ticks=result.accepted_ticks,
                    bars=result.accepted_bars,
                    quarantines=result.quarantine_events,
                )
                result.db_rows_written = rows
                result.watermarks_updated = watermarks
            except Exception as exc:
                result.errors.append(f"timescale_sink: {sanitize_error_message(str(exc))}")

        return result

    async def poll_external_feeds(
        self,
        *,
        sources: Optional[List[str]] = None,
        timeout_sec: float = 4.0,
        publish_redis: bool = True,
        persist_db: bool = True,
    ) -> PipelineIngestResult:
        raw_ticks, raw_bars, fetch_errors = await fetch_external_market_feeds(
            sources=sources,
            timeout_sec=timeout_sec,
        )
        result = self.ingest_batch(
            raw_ticks=raw_ticks,
            raw_bars=raw_bars,
            publish_redis=publish_redis,
            persist_db=persist_db,
        )
        result.errors.extend(fetch_errors)
        return result


async def run_worker_loop(
    *,
    sources: Optional[List[str]] = None,
    interval_sec: float = 10.0,
    once: bool = False,
) -> None:
    pipeline = DataPlaneIngestionPipeline()
    stop_event = asyncio.Event()

    def _handle_signal(*_: object) -> None:
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            asyncio.get_running_loop().add_signal_handler(sig, _handle_signal)
        except NotImplementedError:
            pass

    while not stop_event.is_set():
        res = await pipeline.poll_external_feeds(sources=sources)
        print(
            f"[ATLAS Data Plane] ticks={len(res.accepted_ticks)} "
            f"bars={len(res.accepted_bars)} dq={len(res.quarantine_events)} "
            f"redis={res.redis_published} db_rows={res.db_rows_written} errors={len(res.errors)}"
        )
        if once:
            break
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_sec)
        except asyncio.TimeoutError:
            continue


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="ATLAS Market Data Plane Ingestion Pipeline")
    parser.add_argument("--once", action="store_true", help="Run one ingestion cycle and exit")
    parser.add_argument("--interval-sec", type=float, default=10.0, help="Polling cadence seconds")
    parser.add_argument(
        "--sources",
        type=str,
        default="COINBASE,KRAKEN,BINANCE,FRANKFURTER,YAHOO",
        help="Comma-separated feed sources",
    )
    args = parser.parse_args(argv)
    sources = [s.strip() for s in args.sources.split(",") if s.strip()]
    asyncio.run(run_worker_loop(sources=sources, interval_sec=args.interval_sec, once=args.once))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
