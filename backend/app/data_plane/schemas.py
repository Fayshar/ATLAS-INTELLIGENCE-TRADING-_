from __future__ import annotations

from dataclasses import asdict, dataclass, field
import re
from typing import Any, Dict, List, Optional


VALID_DQ_RULES = frozenset(
    {
        "PRICE_COLLAR",
        "SEQUENCE_GAP",
        "STALE_FEED",
        "INVALID_VALUE",
        "OPEN_BAR_DROPPED",
    }
)

VALID_CALENDAR_STATUSES = frozenset(
    {
        "OPEN",
        "WEEKEND_SESSION_CLOSED",
        "HOLIDAY_CLOSED",
        "AUCTION",
    }
)


def sanitize_error_message(message: str) -> str:
    """Redact credentials, passwords, tokens, or API keys from error text."""
    text = str(message)
    text = re.sub(r"://([^:@/\s]*):([^@/\s]+)@", r"://\1:[REDACTED]@", text)
    text = re.sub(
        r"(?i)(api[_-]?key|token|secret|password|authorization)=([^&\s]+)",
        r"\1=[REDACTED]",
        text,
    )
    return text


@dataclass(slots=True)
class RawExternalFeedEvent:
    venue_id: str
    venue_symbol: str
    raw_price: float
    raw_quantity: float
    quote_currency: str = "USD"
    timestamp_exchange_us: Optional[int] = None
    sequence: Optional[int] = None
    bid_price: Optional[float] = None
    ask_price: Optional[float] = None
    latency_ms: Optional[int] = None
    received_at_iso: Optional[str] = None
    enforce_contiguous_sequence: bool = False
    max_latency_ms: Optional[int] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class RawExternalBarEvent:
    venue_id: str
    venue_symbol: str
    timeframe: str
    bar_start_ms: int
    open_price: float
    high_price: float
    low_price: float
    close_price: float
    volume: float = 0.0
    quote_currency: str = "USD"
    feed_source: str = "EXTERNAL_POLL"


@dataclass(slots=True)
class NormalizedMarketTick:
    tick_id: str
    venue_id: str
    venue_symbol: str
    canonical_symbol: str
    instrument_id: str
    asset_class: str
    timestamp_utc: str
    observed_at_utc: str
    received_at_utc: str
    ingestion_skew_ms: int
    sequence: int
    scaled_price: float
    scaled_quantity: float
    notional_quote: float
    quote_currency: str
    fx_conversion_rate: float
    price_usd: float
    notional_usd: float
    bid_usd: float
    ask_usd: float
    spread_bps: float
    trading_session: str
    calendar_id: str
    calendar_status: str
    quality_score: float
    lifecycle_state: str = "ACCEPTED"
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class NormalizedOhlcvBar:
    bar_id: str
    venue_id: str
    canonical_symbol: str
    asset_class: str
    timeframe: str
    bar_start_utc: str
    bar_end_utc: str
    open_usd: float
    high_usd: float
    low_usd: float
    close_usd: float
    volume: float
    is_closed: bool
    session_closed: bool
    feed_source: str
    quality_score: float
    lifecycle_state: str = "CLOSED_VERIFIED"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class DataQualityQuarantineEvent:
    event_id: str
    occurred_at_utc: str
    venue_id: str
    venue_symbol: str
    canonical_symbol: str
    rule_violated: str
    raw_price: float
    reference_price: Optional[float]
    severity: str
    action_taken: str
    details: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class PipelineIngestResult:
    accepted_ticks: List[NormalizedMarketTick] = field(default_factory=list)
    accepted_bars: List[NormalizedOhlcvBar] = field(default_factory=list)
    quarantine_events: List[DataQualityQuarantineEvent] = field(default_factory=list)
    dropped_open_bars: int = 0
    redis_published: int = 0
    db_rows_written: int = 0
    watermarks_updated: int = 0
    errors: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "acceptedTicksCount": len(self.accepted_ticks),
            "acceptedBarsCount": len(self.accepted_bars),
            "quarantineEventsCount": len(self.quarantine_events),
            "droppedOpenBars": self.dropped_open_bars,
            "redisPublished": self.redis_published,
            "dbRowsWritten": self.db_rows_written,
            "watermarksUpdated": self.watermarks_updated,
            "errors": list(self.errors),
            "acceptedTicks": [t.to_dict() for t in self.accepted_ticks],
            "acceptedBars": [b.to_dict() for b in self.accepted_bars],
            "quarantineEvents": [q.to_dict() for q in self.quarantine_events],
        }
