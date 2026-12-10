from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional, Tuple
from urllib.error import URLError
from urllib.request import Request, urlopen

from .schemas import RawExternalBarEvent, RawExternalFeedEvent, sanitize_error_message


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso_to_us(iso_str: Optional[str], fallback_us: int) -> int:
    if not iso_str:
        return fallback_us
    try:
        cleaned = iso_str.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1_000_000)
    except Exception:
        return fallback_us


def parse_coinbase_ticker_payload(
    payload: Dict[str, Any],
    venue_symbol: str,
    received_at_iso: Optional[str] = None,
) -> RawExternalFeedEvent:
    rx_iso = received_at_iso or _now_iso()
    rx_us = _parse_iso_to_us(rx_iso, int(datetime.now(timezone.utc).timestamp() * 1_000_000))
    ex_us = _parse_iso_to_us(payload.get("time"), rx_us)
    price = float(payload["price"])
    size = float(payload.get("size") or payload.get("volume") or 0.0)
    bid = float(payload["bid"]) if payload.get("bid") is not None else None
    ask = float(payload["ask"]) if payload.get("ask") is not None else None
    seq_val = payload.get("trade_id") or payload.get("sequence") or (ex_us // 1000)
    return RawExternalFeedEvent(
        venue_id="COINBASE",
        venue_symbol=venue_symbol.strip().upper(),
        raw_price=price,
        raw_quantity=size,
        quote_currency="USD",
        timestamp_exchange_us=ex_us,
        sequence=int(seq_val),
        bid_price=bid,
        ask_price=ask,
        latency_ms=max(0, (rx_us - ex_us) // 1000),
        received_at_iso=rx_iso,
        max_latency_ms=5000,
        metadata={"feedSource": "COINBASE_EXCHANGE_REST"},
    )


def parse_kraken_ticker_payload(
    payload: Dict[str, Any],
    venue_symbol: str,
    received_at_iso: Optional[str] = None,
    sequence: Optional[int] = None,
) -> List[RawExternalFeedEvent]:
    if payload.get("error"):
        raise ValueError(f"Kraken error response: {payload['error']}")
    result = payload.get("result") or {}
    rx_iso = received_at_iso or _now_iso()
    rx_ms = _parse_iso_to_us(rx_iso, int(datetime.now(timezone.utc).timestamp() * 1_000_000)) // 1000
    events: List[RawExternalFeedEvent] = []
    for pair_key, data in result.items():
        if not isinstance(data, dict):
            continue
        last_arr = data.get("c") or []
        bid_arr = data.get("b") or []
        ask_arr = data.get("a") or []
        if not last_arr:
            continue
        price = float(last_arr[0])
        size = float(last_arr[1]) if len(last_arr) > 1 else 0.0
        bid = float(bid_arr[0]) if bid_arr else None
        ask = float(ask_arr[0]) if ask_arr else None
        events.append(
            RawExternalFeedEvent(
                venue_id="KRAKEN",
                venue_symbol=venue_symbol.strip().upper() if pair_key else pair_key,
                raw_price=price,
                raw_quantity=size,
                quote_currency="USD",
                timestamp_exchange_us=rx_ms * 1000,
                sequence=sequence if sequence is not None else rx_ms,
                bid_price=bid,
                ask_price=ask,
                latency_ms=12,
                received_at_iso=rx_iso,
                max_latency_ms=5000,
                metadata={"feedSource": "KRAKEN_PUBLIC_REST", "krakenPair": pair_key},
            )
        )
    return events


def parse_binance_ticker_payload(
    payload: Dict[str, Any],
    received_at_iso: Optional[str] = None,
    sequence: Optional[int] = None,
) -> RawExternalFeedEvent:
    rx_iso = received_at_iso or _now_iso()
    rx_ms = _parse_iso_to_us(rx_iso, int(datetime.now(timezone.utc).timestamp() * 1_000_000)) // 1000
    close_time_ms = int(payload.get("closeTime") or payload.get("E") or rx_ms)
    venue_symbol = str(payload["symbol"]).strip().upper()
    price = float(payload.get("lastPrice") or payload.get("p") or payload["price"])
    qty = float(payload.get("lastQty") or payload.get("q") or payload.get("volume") or 0.0)
    bid = float(payload["bidPrice"]) if payload.get("bidPrice") is not None else None
    ask = float(payload["askPrice"]) if payload.get("askPrice") is not None else None
    quote_ccy = "USDT" if venue_symbol.endswith("USDT") else "USD"
    return RawExternalFeedEvent(
        venue_id="BINANCE",
        venue_symbol=venue_symbol,
        raw_price=price,
        raw_quantity=qty,
        quote_currency=quote_ccy,
        timestamp_exchange_us=close_time_ms * 1000,
        sequence=sequence if sequence is not None else int(payload.get("lastId") or close_time_ms),
        bid_price=bid,
        ask_price=ask,
        latency_ms=max(0, rx_ms - close_time_ms),
        received_at_iso=rx_iso,
        max_latency_ms=5000,
        metadata={"feedSource": "BINANCE_PUBLIC_REST"},
    )


def parse_frankfurter_fx_payload(
    payload: Dict[str, Any],
    received_at_iso: Optional[str] = None,
    sequence: Optional[int] = None,
) -> List[RawExternalFeedEvent]:
    """Parses Frankfurter ECB rates base=USD -> converts to institutional EUR/USD, GBP/USD, USD/JPY quotes."""
    rates = payload.get("rates") or {}
    date_str = str(payload.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    # Set noon UTC on ECB fixing date as exchange observation if recent, or received time for telemetry
    rx_iso = received_at_iso or _now_iso()
    rx_ms = _parse_iso_to_us(rx_iso, int(datetime.now(timezone.utc).timestamp() * 1_000_000)) // 1000
    seq_base = sequence if sequence is not None else rx_ms
    events: List[RawExternalFeedEvent] = []

    if "EUR" in rates and float(rates["EUR"]) > 0:
        eur_usd = round(1.0 / float(rates["EUR"]), 5)
        events.append(
            RawExternalFeedEvent(
                venue_id="FRANKFURTER_ECB",
                venue_symbol="EUR/USD",
                raw_price=eur_usd,
                raw_quantity=1.0,
                quote_currency="USD",
                timestamp_exchange_us=rx_ms * 1000,
                sequence=seq_base,
                latency_ms=15,
                received_at_iso=rx_iso,
                max_latency_ms=10_000,
                metadata={"feedSource": "FRANKFURTER_ECB_FX", "ecbDate": date_str},
            )
        )
    if "GBP" in rates and float(rates["GBP"]) > 0:
        gbp_usd = round(1.0 / float(rates["GBP"]), 5)
        events.append(
            RawExternalFeedEvent(
                venue_id="FRANKFURTER_ECB",
                venue_symbol="GBP/USD",
                raw_price=gbp_usd,
                raw_quantity=1.0,
                quote_currency="USD",
                timestamp_exchange_us=rx_ms * 1000,
                sequence=seq_base + 1,
                latency_ms=15,
                received_at_iso=rx_iso,
                max_latency_ms=10_000,
                metadata={"feedSource": "FRANKFURTER_ECB_FX", "ecbDate": date_str},
            )
        )
    if "JPY" in rates and float(rates["JPY"]) > 0:
        usd_jpy = round(float(rates["JPY"]), 3)
        events.append(
            RawExternalFeedEvent(
                venue_id="FRANKFURTER_ECB",
                venue_symbol="USD/JPY",
                raw_price=usd_jpy,
                raw_quantity=1.0,
                quote_currency="JPY",
                timestamp_exchange_us=rx_ms * 1000,
                sequence=seq_base + 2,
                latency_ms=15,
                received_at_iso=rx_iso,
                max_latency_ms=10_000,
                metadata={"feedSource": "FRANKFURTER_ECB_FX", "ecbDate": date_str},
            )
        )
    return events


def parse_yahoo_chart_payload(
    payload: Dict[str, Any],
    canonical_hint: Optional[str] = None,
    timeframe: str = "1h",
    received_at_iso: Optional[str] = None,
) -> Tuple[List[RawExternalFeedEvent], List[RawExternalBarEvent]]:
    rx_iso = received_at_iso or _now_iso()
    chart = payload.get("chart") or {}
    results = chart.get("result") or []
    if not results:
        return ([], [])

    node = results[0]
    meta = node.get("meta") or {}
    symbol = (canonical_hint or meta.get("symbol") or "").strip().upper()
    quote_ccy = str(meta.get("currency") or "USD").strip().upper()
    timestamps: List[int] = node.get("timestamp") or []
    indicators = (node.get("indicators") or {}).get("quote") or []
    quote_series = indicators[0] if indicators else {}

    opens = quote_series.get("open") or []
    highs = quote_series.get("high") or []
    lows = quote_series.get("low") or []
    closes = quote_series.get("close") or []
    volumes = quote_series.get("volume") or []

    bars: List[RawExternalBarEvent] = []
    for idx, ts_sec in enumerate(timestamps):
        if ts_sec is None:
            continue
        o = opens[idx] if idx < len(opens) else None
        h = highs[idx] if idx < len(highs) else None
        l = lows[idx] if idx < len(lows) else None
        c = closes[idx] if idx < len(closes) else None
        v = volumes[idx] if idx < len(volumes) else 0.0
        if o is None or h is None or l is None or c is None:
            continue
        bars.append(
            RawExternalBarEvent(
                venue_id="YAHOO_FINANCE",
                venue_symbol=symbol,
                timeframe=timeframe,
                bar_start_ms=int(ts_sec) * 1000,
                open_price=float(o),
                high_price=float(h),
                low_price=float(l),
                close_price=float(c),
                volume=float(v or 0.0),
                quote_currency=quote_ccy,
                feed_source="YAHOO_FINANCE",
            )
        )

    ticks: List[RawExternalFeedEvent] = []
    reg_price = meta.get("regularMarketPrice")
    reg_time = meta.get("regularMarketTime")
    if reg_price is not None:
        rx_ms = _parse_iso_to_us(rx_iso, int(datetime.now(timezone.utc).timestamp() * 1_000_000)) // 1000
        obs_ms = int(reg_time) * 1000 if reg_time else rx_ms
        ticks.append(
            RawExternalFeedEvent(
                venue_id="YAHOO_FINANCE",
                venue_symbol=symbol,
                raw_price=float(reg_price),
                raw_quantity=float(volumes[-1] or 0.0) if volumes else 0.0,
                quote_currency=quote_ccy,
                timestamp_exchange_us=obs_ms * 1000,
                sequence=obs_ms,
                latency_ms=25,
                received_at_iso=rx_iso,
                max_latency_ms=60_000,
                metadata={"feedSource": "YAHOO_FINANCE_META"},
            )
        )
    return ticks, bars


def _http_get_json_sync(url: str, timeout_sec: float = 4.0) -> Dict[str, Any]:
    req = Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "ATLAS-DataPlane-Ingestor/1.0",
        },
    )
    with urlopen(req, timeout=timeout_sec) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw)


async def fetch_external_market_feeds(
    sources: Optional[List[str]] = None,
    timeout_sec: float = 4.0,
) -> Tuple[List[RawExternalFeedEvent], List[RawExternalBarEvent], List[str]]:
    """
    Polls selected public market feeds asynchronously and returns raw feed ticks,
    raw OHLCV bars, and sanitized non-fatal error messages.
    """
    selected = {s.strip().upper() for s in (sources or ["COINBASE", "KRAKEN", "BINANCE", "FRANKFURTER", "YAHOO"])}
    ticks: List[RawExternalFeedEvent] = []
    bars: List[RawExternalBarEvent] = []
    errors: List[str] = []

    jobs: List[Tuple[str, str, Optional[str]]] = []
    if "COINBASE" in selected:
        for sym in ("BTC-USD", "ETH-USD", "SOL-USD"):
            jobs.append(("COINBASE", f"https://api.exchange.coinbase.com/products/{sym}/ticker", sym))
    if "KRAKEN" in selected:
        jobs.append(("KRAKEN", "https://api.kraken.com/0/public/Ticker?pair=XXBTZUSD,XETHZUSD", "BTC/USD"))
    if "BINANCE" in selected:
        for sym in ("BTCUSDT", "ETHUSDT", "SOLUSDT"):
            jobs.append(("BINANCE", f"https://api.binance.com/api/v3/ticker/24hr?symbol={sym}", sym))
    if "FRANKFURTER" in selected:
        jobs.append(("FRANKFURTER", "https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY", None))
    if "YAHOO" in selected:
        for yahoo_sym, canonical in (("SPY", "SPY"), ("GC=F", "XAU/USD"), ("CL=F", "CL/USD"), ("NVDA", "NVDA")):
            jobs.append(
                (
                    "YAHOO",
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_sym}?range=2d&interval=1h",
                    canonical,
                )
            )

    async def _run_job(source: str, url: str, hint: Optional[str]) -> Tuple[List[RawExternalFeedEvent], List[RawExternalBarEvent], Optional[str]]:
        try:
            payload = await asyncio.to_thread(_http_get_json_sync, url, timeout_sec)
            if source == "COINBASE":
                return ([parse_coinbase_ticker_payload(payload, hint or "BTC-USD")], [], None)
            if source == "KRAKEN":
                return (parse_kraken_ticker_payload(payload, hint or "BTC/USD"), [], None)
            if source == "BINANCE":
                return ([parse_binance_ticker_payload(payload)], [], None)
            if source == "FRANKFURTER":
                return (parse_frankfurter_fx_payload(payload), [], None)
            if source == "YAHOO":
                y_ticks, y_bars = parse_yahoo_chart_payload(payload, canonical_hint=hint, timeframe="1h")
                return (y_ticks, y_bars, None)
            return ([], [], None)
        except (URLError, TimeoutError, ValueError, KeyError, Exception) as exc:
            return ([], [], f"{source}({hint or 'feed'}): {sanitize_error_message(str(exc))}")

    results = await asyncio.gather(*(_run_job(s, u, h) for s, u, h in jobs))
    for job_ticks, job_bars, err in results:
        ticks.extend(job_ticks)
        bars.extend(job_bars)
        if err:
            errors.append(err)

    return ticks, bars, errors
