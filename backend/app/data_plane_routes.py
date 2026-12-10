from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .identity_access import AuthenticatedPrincipal, require_permission
from .data_plane import (
    DataPlaneIngestionPipeline,
    RawExternalBarEvent,
    RawExternalFeedEvent,
    STREAM_BARS,
    STREAM_DQ,
    STREAM_TICKS,
    sanitize_error_message,
)
from .db import get_engine
from .models import (
    DataQualityEventRecord,
    IngestionWatermark,
    MarketOhlcvBarRecord,
    MarketTickRecord,
)
from .redis_client import get_redis_client

router = APIRouter(prefix="/api/data-plane", tags=["ATLAS Market Data Plane"])

_pipeline = DataPlaneIngestionPipeline()


class RawTickPayload(BaseModel):
    venue_id: str = Field(..., min_length=2, max_length=32)
    venue_symbol: str = Field(..., min_length=2, max_length=48)
    raw_price: float
    raw_quantity: float = 0.0
    quote_currency: str = Field(default="USD", max_length=16)
    timestamp_exchange_us: Optional[int] = None
    sequence: Optional[int] = None
    bid_price: Optional[float] = None
    ask_price: Optional[float] = None
    latency_ms: Optional[int] = None
    received_at_iso: Optional[str] = None
    enforce_contiguous_sequence: bool = False
    max_latency_ms: Optional[int] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class RawBarPayload(BaseModel):
    venue_id: str = Field(..., min_length=2, max_length=32)
    venue_symbol: str = Field(..., min_length=2, max_length=48)
    timeframe: str = Field(default="1h", min_length=2, max_length=16)
    bar_start_ms: int
    open_price: float
    high_price: float
    low_price: float
    close_price: float
    volume: float = 0.0
    quote_currency: str = Field(default="USD", max_length=16)
    feed_source: str = Field(default="EXTERNAL_POLL", max_length=48)


class IngestTicksRequest(BaseModel):
    ticks: List[RawTickPayload] = Field(default_factory=list)
    publish_redis: bool = True
    persist_db: bool = True


class IngestBarsRequest(BaseModel):
    bars: List[RawBarPayload] = Field(default_factory=list)
    publish_redis: bool = True
    persist_db: bool = True


class PollExternalRequest(BaseModel):
    sources: Optional[List[str]] = None
    timeout_sec: float = Field(default=4.0, ge=0.5, le=20.0)
    publish_redis: bool = True
    persist_db: bool = True


@router.get("/health")
async def data_plane_health(
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    redis_streams: Dict[str, Any] = {}
    redis_err: Optional[str] = None
    rd = None
    try:
        rd = get_redis_client()
        redis_streams = {
            STREAM_TICKS: rd.xlen(STREAM_TICKS),
            STREAM_BARS: rd.xlen(STREAM_BARS),
            STREAM_DQ: rd.xlen(STREAM_DQ),
        }
    except Exception as exc:
        redis_err = sanitize_error_message(str(exc))
    finally:
        if rd is not None:
            try:
                rd.close()
            except Exception:
                pass

    watermarks_count = 0
    db_err: Optional[str] = None
    try:
        with Session(bind=get_engine()) as session:
            watermarks_count = session.query(IngestionWatermark).count()
    except Exception as exc:
        db_err = sanitize_error_message(str(exc))

    return {
        "success": redis_err is None and db_err is None,
        "status": "ok" if (redis_err is None and db_err is None) else "degraded",
        "streams": redis_streams,
        "watermarksCount": watermarks_count,
        "redisError": redis_err,
        "dbError": db_err,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.post("/ingest/ticks")
async def ingest_ticks_endpoint(
    payload: IngestTicksRequest,
    _principal: AuthenticatedPrincipal = Depends(require_permission("MARKET_QUALITY_CONFIG")),
) -> Dict[str, Any]:
    raw_ticks = [
        RawExternalFeedEvent(
            venue_id=t.venue_id,
            venue_symbol=t.venue_symbol,
            raw_price=t.raw_price,
            raw_quantity=t.raw_quantity,
            quote_currency=t.quote_currency,
            timestamp_exchange_us=t.timestamp_exchange_us,
            sequence=t.sequence,
            bid_price=t.bid_price,
            ask_price=t.ask_price,
            latency_ms=t.latency_ms,
            received_at_iso=t.received_at_iso,
            enforce_contiguous_sequence=t.enforce_contiguous_sequence,
            max_latency_ms=t.max_latency_ms,
            metadata=t.metadata,
        )
        for t in payload.ticks
    ]
    res = _pipeline.ingest_batch(
        raw_ticks=raw_ticks,
        publish_redis=payload.publish_redis,
        persist_db=payload.persist_db,
    )
    return {"success": len(res.errors) == 0, "result": res.to_dict()}


@router.post("/ingest/bars")
async def ingest_bars_endpoint(
    payload: IngestBarsRequest,
    _principal: AuthenticatedPrincipal = Depends(require_permission("MARKET_QUALITY_CONFIG")),
) -> Dict[str, Any]:
    raw_bars = [
        RawExternalBarEvent(
            venue_id=b.venue_id,
            venue_symbol=b.venue_symbol,
            timeframe=b.timeframe,
            bar_start_ms=b.bar_start_ms,
            open_price=b.open_price,
            high_price=b.high_price,
            low_price=b.low_price,
            close_price=b.close_price,
            volume=b.volume,
            quote_currency=b.quote_currency,
            feed_source=b.feed_source,
        )
        for b in payload.bars
    ]
    res = _pipeline.ingest_batch(
        raw_bars=raw_bars,
        publish_redis=payload.publish_redis,
        persist_db=payload.persist_db,
    )
    return {"success": len(res.errors) == 0, "result": res.to_dict()}


@router.post("/poll-external")
async def poll_external_feeds_endpoint(
    payload: Optional[PollExternalRequest] = None,
    _principal: AuthenticatedPrincipal = Depends(require_permission("MARKET_QUALITY_CONFIG")),
) -> Dict[str, Any]:
    req = payload or PollExternalRequest()
    res = await _pipeline.poll_external_feeds(
        sources=req.sources,
        timeout_sec=req.timeout_sec,
        publish_redis=req.publish_redis,
        persist_db=req.persist_db,
    )
    return {"success": len(res.errors) == 0, "result": res.to_dict()}


@router.get("/ticks/{canonical_symbol:path}")
async def get_recent_ticks(
    canonical_symbol: str,
    limit: int = Query(default=50, ge=1, le=500),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    norm_sym = canonical_symbol.strip().upper().replace("-", "/")
    cached_l1: Optional[Dict[str, str]] = None
    rd = None
    try:
        rd = get_redis_client()
        raw_hash = rd.hgetall(f"atlas:market:l1:{norm_sym}")
        if raw_hash:
            cached_l1 = raw_hash
    except Exception:
        pass
    finally:
        if rd is not None:
            try:
                rd.close()
            except Exception:
                pass

    rows_out: List[Dict[str, Any]] = []
    with Session(bind=get_engine()) as session:
        rows = (
            session.query(MarketTickRecord)
            .filter(MarketTickRecord.canonical_symbol == norm_sym)
            .order_by(MarketTickRecord.timestamp_utc.desc())
            .limit(limit)
            .all()
        )
        for r in rows:
            rows_out.append(
                {
                    "tickId": r.tick_id,
                    "venueId": r.venue_id,
                    "canonicalSymbol": r.canonical_symbol,
                    "timestampUtc": r.timestamp_utc.isoformat(),
                    "sequence": r.sequence,
                    "priceUsd": float(r.price_usd),
                    "bidUsd": float(r.bid_usd),
                    "askUsd": float(r.ask_usd),
                    "spreadBps": float(r.spread_bps),
                    "tradingSession": r.trading_session,
                    "calendarStatus": r.calendar_status,
                    "qualityScore": float(r.quality_score),
                }
            )

    return {
        "success": True,
        "symbol": norm_sym,
        "latestL1Cache": cached_l1,
        "ticks": rows_out,
    }


@router.get("/bars/{canonical_symbol:path}")
async def get_recent_bars(
    canonical_symbol: str,
    timeframe: str = Query(default="1h", min_length=2, max_length=16),
    limit: int = Query(default=100, ge=1, le=500),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    norm_sym = canonical_symbol.strip().upper().replace("-", "/")
    tf = timeframe.strip().lower()
    with Session(bind=get_engine()) as session:
        rows = (
            session.query(MarketOhlcvBarRecord)
            .filter(
                MarketOhlcvBarRecord.canonical_symbol == norm_sym,
                MarketOhlcvBarRecord.timeframe == tf,
            )
            .order_by(MarketOhlcvBarRecord.bar_start_utc.desc())
            .limit(limit)
            .all()
        )
        bars_out = [
            {
                "barId": r.bar_id,
                "venueId": r.venue_id,
                "canonicalSymbol": r.canonical_symbol,
                "timeframe": r.timeframe,
                "barStartUtc": r.bar_start_utc.isoformat(),
                "barEndUtc": r.bar_end_utc.isoformat(),
                "openUsd": float(r.open_usd),
                "highUsd": float(r.high_usd),
                "lowUsd": float(r.low_usd),
                "closeUsd": float(r.close_usd),
                "volume": float(r.volume),
                "isClosed": bool(r.is_closed),
                "sessionClosed": bool(r.session_closed),
            }
            for r in rows
        ]
    return {"success": True, "symbol": norm_sym, "timeframe": tf, "bars": bars_out}


@router.get("/quarantine")
async def list_quarantine_events(
    limit: int = Query(default=50, ge=1, le=500),
    _principal: AuthenticatedPrincipal = Depends(require_permission("PORTFOLIO_READ")),
) -> Dict[str, Any]:
    with Session(bind=get_engine()) as session:
        rows = (
            session.query(DataQualityEventRecord)
            .order_by(DataQualityEventRecord.occurred_at_utc.desc())
            .limit(limit)
            .all()
        )
        events_out = [
            {
                "eventId": r.event_id,
                "occurredAtUtc": r.occurred_at_utc.isoformat(),
                "venueId": r.venue_id,
                "venueSymbol": r.venue_symbol,
                "canonicalSymbol": r.canonical_symbol,
                "ruleViolated": r.rule_violated,
                "rawPrice": float(r.raw_price),
                "referencePrice": float(r.reference_price) if r.reference_price is not None else None,
                "severity": r.severity,
                "actionTaken": r.action_taken,
                "details": r.details,
            }
            for r in rows
        ]
    return {"success": True, "events": events_out}
