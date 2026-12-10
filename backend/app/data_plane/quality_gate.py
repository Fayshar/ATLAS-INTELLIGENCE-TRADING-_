from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import math
from typing import Any, Dict, List, Optional, Tuple

from .schemas import (
    DataQualityQuarantineEvent,
    NormalizedMarketTick,
    NormalizedOhlcvBar,
    RawExternalBarEvent,
    RawExternalFeedEvent,
)

TIMEFRAME_MS_MAP: Dict[str, int] = {
    "1m": 60_000,
    "5m": 300_000,
    "15m": 900_000,
    "1h": 3_600_000,
    "4h": 14_400_000,
    "1d": 86_400_000,
}


def timeframe_to_ms(timeframe: str) -> int:
    key = timeframe.strip().lower()
    if key in TIMEFRAME_MS_MAP:
        return TIMEFRAME_MS_MAP[key]
    raise ValueError(f"Unsupported timeframe '{timeframe}'.")


def _parse_iso_to_ms(iso_str: Optional[str], fallback_ms: int) -> int:
    if not iso_str:
        return fallback_ms
    try:
        cleaned = iso_str.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except Exception:
        return fallback_ms


def _ms_to_utc_iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc).isoformat()


def _stable_id(prefix: str, *parts: Any) -> str:
    joined = "|".join(str(p) for p in parts)
    digest = hashlib.sha256(joined.encode("utf-8")).hexdigest()[:16].upper()
    return f"{prefix}-{digest}"


def is_weekend_market_closed(asset_class: str, dt_utc: datetime) -> bool:
    """Weekend closure check aligned with institutional market calendars."""
    ac = asset_class.strip().upper()
    if dt_utc.tzinfo is None:
        dt_utc = dt_utc.replace(tzinfo=timezone.utc)
    weekday = dt_utc.weekday()  # Mon=0 .. Sun=6
    hour = dt_utc.hour
    if ac == "CRYPTO":
        return False
    if ac == "FX":
        # FX spot closes Friday 22:00 UTC and reopens Sunday 22:00 UTC
        if weekday == 5:
            return True
        if weekday == 4 and hour >= 22:
            return True
        if weekday == 6 and hour < 22:
            return True
        return False
    # Equities / Commodities / Rates weekend closure
    if weekday in (5, 6):
        return True
    if weekday == 4 and hour >= 22:
        return True
    if weekday == 0 and hour < 1:
        return False
    return False


def classify_trading_session(asset_class: str, dt_utc: datetime) -> Tuple[str, str, str]:
    ac = asset_class.strip().upper()
    if dt_utc.tzinfo is None:
        dt_utc = dt_utc.replace(tzinfo=timezone.utc)

    if ac == "CRYPTO":
        return ("CRYPTO_CONTINUOUS", "24X7_CRYPTO", "OPEN")

    if is_weekend_market_closed(ac, dt_utc):
        cal_id = "CME_FX_24X5" if ac == "FX" else ("COMEX_GLOBEX" if ac == "COMMODITIES" else "NYSE_RTH")
        return ("WEEKEND_CLOSED", cal_id, "WEEKEND_SESSION_CLOSED")

    hour = dt_utc.hour
    if ac == "FX":
        if 7 <= hour < 13:
            return ("LONDON_FX", "CME_FX_24X5", "OPEN")
        if 13 <= hour < 21:
            return ("NY_LONDON_OVERLAP" if hour < 17 else "NY_FX", "CME_FX_24X5", "OPEN")
        return ("ASIA_TOKYO_FX", "CME_FX_24X5", "OPEN")

    if ac == "COMMODITIES":
        if 13 <= hour < 21:
            return ("NY_COMEX_ACTIVE", "COMEX_GLOBEX", "OPEN")
        return ("GLOBEX_ELECTRONIC", "COMEX_GLOBEX", "OPEN")

    # Equities / Rates
    if 14 <= hour < 21:
        return ("US_CASH_RTH", "NYSE_RTH", "OPEN")
    if 9 <= hour < 14:
        return ("US_PREMARKET", "NYSE_EXTENDED", "OPEN")
    return ("US_AFTERHOURS", "NYSE_EXTENDED", "OPEN")


class SymbologySpec:
    __slots__ = (
        "canonical_symbol",
        "instrument_id",
        "asset_class",
        "price_decimals",
        "qty_decimals",
        "tick_size",
        "contract_multiplier",
        "calendar_id",
        "aliases",
        "baseline_price_usd",
    )

    def __init__(
        self,
        canonical_symbol: str,
        instrument_id: str,
        asset_class: str,
        price_decimals: int,
        qty_decimals: int,
        tick_size: float,
        contract_multiplier: float,
        calendar_id: str,
        aliases: Tuple[str, ...],
        baseline_price_usd: Optional[float] = None,
    ) -> None:
        self.canonical_symbol = canonical_symbol
        self.instrument_id = instrument_id
        self.asset_class = asset_class
        self.price_decimals = price_decimals
        self.qty_decimals = qty_decimals
        self.tick_size = tick_size
        self.contract_multiplier = contract_multiplier
        self.calendar_id = calendar_id
        self.aliases = aliases
        self.baseline_price_usd = baseline_price_usd


DEFAULT_SYMBOLOGY_SPECS: Tuple[SymbologySpec, ...] = (
    SymbologySpec(
        "BTC/USD",
        "ATLAS-CRYPTO-BTCUSD",
        "CRYPTO",
        2,
        8,
        0.01,
        1.0,
        "24X7_CRYPTO",
        ("BTC/USD", "BTC-USD", "BTCUSDT", "XXBTZUSD", "XBTUSD", "BTCUSD"),
        68000.0,
    ),
    SymbologySpec(
        "ETH/USD",
        "ATLAS-CRYPTO-ETHUSD",
        "CRYPTO",
        2,
        6,
        0.01,
        1.0,
        "24X7_CRYPTO",
        ("ETH/USD", "ETH-USD", "ETHUSDT", "XETHZUSD", "ETHUSD"),
        3400.0,
    ),
    SymbologySpec(
        "SOL/USD",
        "ATLAS-CRYPTO-SOLUSD",
        "CRYPTO",
        3,
        4,
        0.001,
        1.0,
        "24X7_CRYPTO",
        ("SOL/USD", "SOL-USD", "SOLUSDT", "SOLUSD"),
        165.0,
    ),
    SymbologySpec(
        "EUR/USD",
        "ATLAS-FX-EURUSD",
        "FX",
        5,
        2,
        0.00001,
        100000.0,
        "CME_FX_24X5",
        ("EUR/USD", "EURUSD", "EUR-USD", "EURUSD=X"),
        1.08,
    ),
    SymbologySpec(
        "GBP/USD",
        "ATLAS-FX-GBPUSD",
        "FX",
        5,
        2,
        0.00001,
        100000.0,
        "CME_FX_24X5",
        ("GBP/USD", "GBPUSD", "GBP-USD", "GBPUSD=X"),
        1.27,
    ),
    SymbologySpec(
        "USD/JPY",
        "ATLAS-FX-USDJPY",
        "FX",
        3,
        2,
        0.001,
        100000.0,
        "CME_FX_24X5",
        ("USD/JPY", "USDJPY", "USD-JPY", "JPY=X"),
        152.0,
    ),
    SymbologySpec(
        "XAU/USD",
        "ATLAS-CMD-XAUUSD",
        "COMMODITIES",
        2,
        3,
        0.10,
        100.0,
        "COMEX_GLOBEX",
        ("XAU/USD", "XAUUSD", "GC=F", "GOLD"),
        2650.0,
    ),
    SymbologySpec(
        "CL/USD",
        "ATLAS-CMD-CLUSD",
        "COMMODITIES",
        2,
        2,
        0.01,
        1000.0,
        "NYMEX_WTI",
        ("CL/USD", "CL=F", "WTI", "USOIL"),
        72.0,
    ),
    SymbologySpec(
        "SPY",
        "ATLAS-EQ-SPY",
        "EQUITIES",
        2,
        4,
        0.01,
        1.0,
        "NYSE_RTH",
        ("SPY", "SPY.US", "SPY/USD"),
        580.0,
    ),
    SymbologySpec(
        "NVDA",
        "ATLAS-EQ-NVDA",
        "EQUITIES",
        2,
        4,
        0.01,
        1.0,
        "NASDAQ_RTH",
        ("NVDA", "NVDA.US", "NVDA/USD"),
        135.0,
    ),
)


class MarketDataNormalizerGate:
    """
    Deterministic S1-S5 market data normalizer & S4 data quality gate:
    - S1: Canonical Symbology & Exchange Precision rounding
    - S2: Calendar & Trading Session stamping
    - S3: UTC Microsecond Timestamp alignment + skew tracking
    - S4: Positive finite checks, Price Collar bps, Per-(venue, symbol) sequence monotonicity, Stale Feed watchdog
    - S5: Quote-to-USD Numeraire conversion + notional normalization
    """

    def __init__(
        self,
        *,
        collar_bps: float = 150.0,
        default_max_latency_ms: int = 5000,
        fx_rates: Optional[Dict[str, float]] = None,
        reference_prices: Optional[Dict[str, float]] = None,
        specs: Tuple[SymbologySpec, ...] = DEFAULT_SYMBOLOGY_SPECS,
    ) -> None:
        self.collar_bps = float(collar_bps)
        self.default_max_latency_ms = int(default_max_latency_ms)
        self._fx_rates: Dict[str, float] = {
            "USD": 1.0,
            "USDT": 1.0,
            "USDC": 1.0,
            "EUR": 1.085,
            "GBP": 1.27,
            "JPY": 1.0 / 152.0,
            "CHF": 1.13,
            "CAD": 0.72,
            "AUD": 0.65,
        }
        if fx_rates:
            for k, v in fx_rates.items():
                if math.isfinite(v) and v > 0:
                    self._fx_rates[k.strip().upper()] = float(v)

        self._specs_by_canonical: Dict[str, SymbologySpec] = {}
        self._alias_lookup: Dict[str, SymbologySpec] = {}
        for spec in specs:
            self.register_symbol(spec)

        self._last_sequence: Dict[Tuple[str, str], int] = {}
        self._reference_prices_usd: Dict[str, float] = {}
        if reference_prices:
            for sym, px in reference_prices.items():
                if math.isfinite(px) and px > 0:
                    self._reference_prices_usd[sym.strip().upper()] = float(px)

    def register_symbol(self, spec: SymbologySpec) -> None:
        canonical = spec.canonical_symbol.strip().upper()
        self._specs_by_canonical[canonical] = spec
        self._alias_lookup[canonical] = spec
        for alias in spec.aliases:
            self._alias_lookup[alias.strip().upper()] = spec

    def update_fx_rate(self, currency: str, usd_per_unit: float) -> None:
        ccy = currency.strip().upper()
        if ccy and math.isfinite(usd_per_unit) and usd_per_unit > 0:
            self._fx_rates[ccy] = float(usd_per_unit)

    def resolve_symbol(self, venue_symbol: str) -> SymbologySpec:
        cleaned = venue_symbol.strip().upper()
        if cleaned in self._alias_lookup:
            return self._alias_lookup[cleaned]
        normalized_slash = cleaned.replace("-", "/")
        if normalized_slash in self._alias_lookup:
            return self._alias_lookup[normalized_slash]
        return SymbologySpec(
            canonical_symbol=normalized_slash,
            instrument_id=f"ATLAS-CUSTOM-{normalized_slash.replace('/', '')}",
            asset_class="EQUITIES",
            price_decimals=4,
            qty_decimals=4,
            tick_size=0.0001,
            contract_multiplier=1.0,
            calendar_id="NYSE_RTH",
            aliases=(cleaned, normalized_slash),
            baseline_price_usd=None,
        )

    def _resolve_usd_conversion(self, canonical_symbol: str, quote_currency: str, raw_price: float) -> Tuple[float, float]:
        qccy = (quote_currency or "USD").strip().upper()
        if canonical_symbol == "USD/JPY" and qccy == "JPY":
            # Quote price is JPY per 1 USD (e.g. 152.35). Update rate & convert inverse for USD notional.
            if raw_price > 0:
                self._fx_rates["JPY"] = 1.0 / raw_price
            return (self._fx_rates["JPY"], raw_price)
        if canonical_symbol == "EUR/USD":
            if raw_price > 0:
                self._fx_rates["EUR"] = raw_price
            return (1.0, raw_price)
        if canonical_symbol == "GBP/USD":
            if raw_price > 0:
                self._fx_rates["GBP"] = raw_price
            return (1.0, raw_price)
        fx_rate = self._fx_rates.get(qccy, 1.0)
        return (fx_rate, raw_price * fx_rate)

    def _make_quarantine(
        self,
        *,
        occurred_ms: int,
        venue_id: str,
        venue_symbol: str,
        canonical_symbol: str,
        rule_violated: str,
        raw_price: float,
        reference_price: Optional[float],
        severity: str,
        action_taken: str,
        details: str,
    ) -> DataQualityQuarantineEvent:
        occurred_iso = _ms_to_utc_iso(occurred_ms)
        event_id = _stable_id(
            "DQ",
            venue_id,
            canonical_symbol,
            rule_violated,
            occurred_ms,
            round(raw_price, 8) if math.isfinite(raw_price) else "NON_FINITE",
            details[:48],
        )
        return DataQualityQuarantineEvent(
            event_id=event_id,
            occurred_at_utc=occurred_iso,
            venue_id=venue_id,
            venue_symbol=venue_symbol,
            canonical_symbol=canonical_symbol,
            rule_violated=rule_violated,
            raw_price=raw_price if math.isfinite(raw_price) else 0.0,
            reference_price=reference_price,
            severity=severity,
            action_taken=action_taken,
            details=details,
        )

    def normalize_tick(
        self,
        raw: RawExternalFeedEvent,
        *,
        now_ms: Optional[int] = None,
    ) -> Tuple[Optional[NormalizedMarketTick], Optional[DataQualityQuarantineEvent]]:
        current_ms = int(now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000)
        received_ms = _parse_iso_to_ms(raw.received_at_iso, current_ms)
        spec = self.resolve_symbol(raw.venue_symbol)
        venue_id = raw.venue_id.strip().upper()
        canonical_symbol = spec.canonical_symbol

        # S4.1 Value finiteness & positivity check
        if (
            not math.isfinite(raw.raw_price)
            or raw.raw_price <= 0
            or not math.isfinite(raw.raw_quantity)
            or raw.raw_quantity < 0
        ):
            dq = self._make_quarantine(
                occurred_ms=received_ms,
                venue_id=venue_id,
                venue_symbol=raw.venue_symbol,
                canonical_symbol=canonical_symbol,
                rule_violated="INVALID_VALUE",
                raw_price=raw.raw_price,
                reference_price=self._reference_prices_usd.get(canonical_symbol),
                severity="CRITICAL",
                action_taken="QUARANTINED",
                details=f"Non-finite or non-positive market price/quantity ({raw.raw_price}, qty={raw.raw_quantity}).",
            )
            return None, dq

        # S3 Clock & latency alignment
        observed_ms = int(raw.timestamp_exchange_us // 1000) if raw.timestamp_exchange_us else received_ms
        ingestion_skew_ms = max(0, received_ms - observed_ms)
        measured_latency_ms = int(raw.latency_ms) if raw.latency_ms is not None else ingestion_skew_ms
        max_latency = int(raw.max_latency_ms) if raw.max_latency_ms is not None else self.default_max_latency_ms

        # S4.2 Stale feed watchdog
        if measured_latency_ms > max_latency:
            dq = self._make_quarantine(
                occurred_ms=received_ms,
                venue_id=venue_id,
                venue_symbol=raw.venue_symbol,
                canonical_symbol=canonical_symbol,
                rule_violated="STALE_FEED",
                raw_price=raw.raw_price,
                reference_price=self._reference_prices_usd.get(canonical_symbol),
                severity="HIGH",
                action_taken="QUARANTINED",
                details=f"Feed latency {measured_latency_ms}ms exceeded threshold {max_latency}ms.",
            )
            return None, dq

        # S4.3 Per-(venue_id, canonical_symbol) monotonic sequence tracker
        seq = int(raw.sequence) if raw.sequence is not None else observed_ms
        seq_key = (venue_id, canonical_symbol)
        prev_seq = self._last_sequence.get(seq_key)
        if prev_seq is not None:
            if seq <= prev_seq:
                dq = self._make_quarantine(
                    occurred_ms=received_ms,
                    venue_id=venue_id,
                    venue_symbol=raw.venue_symbol,
                    canonical_symbol=canonical_symbol,
                    rule_violated="SEQUENCE_GAP",
                    raw_price=raw.raw_price,
                    reference_price=self._reference_prices_usd.get(canonical_symbol),
                    severity="HIGH",
                    action_taken="QUARANTINED",
                    details=f"Out-of-order or replayed sequence {seq} <= last {prev_seq} for {venue_id} {canonical_symbol}.",
                )
                return None, dq
            if raw.enforce_contiguous_sequence and seq > prev_seq + 1:
                dq = self._make_quarantine(
                    occurred_ms=received_ms,
                    venue_id=venue_id,
                    venue_symbol=raw.venue_symbol,
                    canonical_symbol=canonical_symbol,
                    rule_violated="SEQUENCE_GAP",
                    raw_price=raw.raw_price,
                    reference_price=self._reference_prices_usd.get(canonical_symbol),
                    severity="HIGH",
                    action_taken="QUARANTINED",
                    details=f"Sequence jump detected: expected {prev_seq + 1}, received {seq} for {venue_id} {canonical_symbol}.",
                )
                return None, dq

        # S1 & S5 Price normalization & USD conversion
        scaled_price = round(float(raw.raw_price), spec.price_decimals)
        scaled_quantity = round(float(raw.raw_quantity), spec.qty_decimals)
        quote_ccy = (raw.quote_currency or "USD").strip().upper()
        fx_rate, price_usd_raw = self._resolve_usd_conversion(canonical_symbol, quote_ccy, scaled_price)
        price_usd = round(price_usd_raw, max(spec.price_decimals, 4))

        # S4.4 Price collar vs reference
        ref_price = self._reference_prices_usd.get(canonical_symbol)
        if ref_price is not None and ref_price > 0:
            deviation_bps = abs(price_usd - ref_price) / ref_price * 10_000.0
            if deviation_bps > self.collar_bps:
                dq = self._make_quarantine(
                    occurred_ms=received_ms,
                    venue_id=venue_id,
                    venue_symbol=raw.venue_symbol,
                    canonical_symbol=canonical_symbol,
                    rule_violated="PRICE_COLLAR",
                    raw_price=price_usd,
                    reference_price=ref_price,
                    severity="CRITICAL",
                    action_taken="QUARANTINED",
                    details=(
                        f"Price ${price_usd:,.4f} deviated {deviation_bps:.1f} bps from reference "
                        f"${ref_price:,.4f} (limit {self.collar_bps:.1f} bps)."
                    ),
                )
                return None, dq

        # Advance sequence & reference price only after passing all S4 quality checks
        self._last_sequence[seq_key] = seq
        self._reference_prices_usd[canonical_symbol] = price_usd

        # Bid/ask & spread derivation
        half_tick = max(spec.tick_size * 0.5, scaled_price * 0.0001)
        bid_raw = raw.bid_price if (raw.bid_price is not None and math.isfinite(raw.bid_price) and raw.bid_price > 0) else (scaled_price - half_tick)
        ask_raw = raw.ask_price if (raw.ask_price is not None and math.isfinite(raw.ask_price) and raw.ask_price >= bid_raw) else (scaled_price + half_tick)
        _, bid_usd = self._resolve_usd_conversion(canonical_symbol, quote_ccy, bid_raw)
        _, ask_usd = self._resolve_usd_conversion(canonical_symbol, quote_ccy, ask_raw)
        mid_usd = (bid_usd + ask_usd) * 0.5
        spread_bps = round(((ask_usd - bid_usd) / mid_usd) * 10_000.0, 2) if mid_usd > 0 else 0.0

        notional_quote = round(scaled_price * scaled_quantity * spec.contract_multiplier, 4)
        notional_usd = round(price_usd * scaled_quantity * spec.contract_multiplier, 4)

        # S2 Session & calendar tagging
        dt_obs = datetime.fromtimestamp(observed_ms / 1000.0, tz=timezone.utc)
        trading_session, calendar_id, calendar_status = classify_trading_session(spec.asset_class, dt_obs)

        latency_penalty = min(0.30, (measured_latency_ms / max(1, max_latency)) * 0.25)
        quality_score = round(max(0.50, 1.0 - latency_penalty), 4)

        tick_id = _stable_id("TCK", venue_id, canonical_symbol, observed_ms, seq, price_usd)
        tick = NormalizedMarketTick(
            tick_id=tick_id,
            venue_id=venue_id,
            venue_symbol=raw.venue_symbol,
            canonical_symbol=canonical_symbol,
            instrument_id=spec.instrument_id,
            asset_class=spec.asset_class,
            timestamp_utc=_ms_to_utc_iso(observed_ms),
            observed_at_utc=_ms_to_utc_iso(observed_ms),
            received_at_utc=_ms_to_utc_iso(received_ms),
            ingestion_skew_ms=ingestion_skew_ms,
            sequence=seq,
            scaled_price=scaled_price,
            scaled_quantity=scaled_quantity,
            notional_quote=notional_quote,
            quote_currency=quote_ccy,
            fx_conversion_rate=round(fx_rate, 8),
            price_usd=price_usd,
            notional_usd=notional_usd,
            bid_usd=round(bid_usd, max(spec.price_decimals, 4)),
            ask_usd=round(ask_usd, max(spec.price_decimals, 4)),
            spread_bps=spread_bps,
            trading_session=trading_session,
            calendar_id=calendar_id,
            calendar_status=calendar_status,
            quality_score=quality_score,
            lifecycle_state="ACCEPTED",
            metadata=dict(raw.metadata),
        )
        return tick, None

    def normalize_bar(
        self,
        raw: RawExternalBarEvent,
        *,
        now_ms: Optional[int] = None,
    ) -> Tuple[Optional[NormalizedOhlcvBar], Optional[DataQualityQuarantineEvent], bool]:
        """Returns (bar_or_none, quarantine_or_none, was_dropped_open_bar)."""
        current_ms = int(now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000)
        spec = self.resolve_symbol(raw.venue_symbol)
        venue_id = raw.venue_id.strip().upper()
        canonical_symbol = spec.canonical_symbol
        tf = raw.timeframe.strip().lower()
        tf_ms = timeframe_to_ms(tf)
        bar_end_ms = int(raw.bar_start_ms) + tf_ms

        # Closed-bar anti-lookahead causality rule
        if bar_end_ms > current_ms:
            dq = self._make_quarantine(
                occurred_ms=current_ms,
                venue_id=venue_id,
                venue_symbol=raw.venue_symbol,
                canonical_symbol=canonical_symbol,
                rule_violated="OPEN_BAR_DROPPED",
                raw_price=raw.close_price if math.isfinite(raw.close_price) else 0.0,
                reference_price=self._reference_prices_usd.get(canonical_symbol),
                severity="LOW",
                action_taken="DROPPED",
                details=f"In-progress {tf} bar ending {_ms_to_utc_iso(bar_end_ms)} > now {_ms_to_utc_iso(current_ms)} rejected.",
            )
            return None, dq, True

        prices = (raw.open_price, raw.high_price, raw.low_price, raw.close_price)
        if (
            any(not math.isfinite(p) or p <= 0 for p in prices)
            or not math.isfinite(raw.volume)
            or raw.volume < 0
            or raw.high_price < max(raw.open_price, raw.close_price)
            or raw.low_price > min(raw.open_price, raw.close_price)
        ):
            dq = self._make_quarantine(
                occurred_ms=current_ms,
                venue_id=venue_id,
                venue_symbol=raw.venue_symbol,
                canonical_symbol=canonical_symbol,
                rule_violated="INVALID_VALUE",
                raw_price=raw.close_price,
                reference_price=self._reference_prices_usd.get(canonical_symbol),
                severity="HIGH",
                action_taken="QUARANTINED",
                details="Malformed OHLCV bar geometry or non-positive values.",
            )
            return None, dq, False

        qccy = (raw.quote_currency or "USD").strip().upper()
        _, o_usd = self._resolve_usd_conversion(canonical_symbol, qccy, raw.open_price)
        _, h_usd = self._resolve_usd_conversion(canonical_symbol, qccy, raw.high_price)
        _, l_usd = self._resolve_usd_conversion(canonical_symbol, qccy, raw.low_price)
        _, c_usd = self._resolve_usd_conversion(canonical_symbol, qccy, raw.close_price)

        dt_start = datetime.fromtimestamp(raw.bar_start_ms / 1000.0, tz=timezone.utc)
        session_closed = is_weekend_market_closed(spec.asset_class, dt_start)
        precision = max(spec.price_decimals, 4)

        bar_id = _stable_id("BAR", venue_id, canonical_symbol, tf, raw.bar_start_ms)
        bar = NormalizedOhlcvBar(
            bar_id=bar_id,
            venue_id=venue_id,
            canonical_symbol=canonical_symbol,
            asset_class=spec.asset_class,
            timeframe=tf,
            bar_start_utc=_ms_to_utc_iso(raw.bar_start_ms),
            bar_end_utc=_ms_to_utc_iso(bar_end_ms),
            open_usd=round(o_usd, precision),
            high_usd=round(h_usd, precision),
            low_usd=round(l_usd, precision),
            close_usd=round(c_usd, precision),
            volume=round(float(raw.volume), spec.qty_decimals),
            is_closed=True,
            session_closed=session_closed,
            feed_source=raw.feed_source.strip().upper(),
            quality_score=0.98 if not session_closed else 0.90,
            lifecycle_state="CLOSED_VERIFIED",
        )
        return bar, None, False
