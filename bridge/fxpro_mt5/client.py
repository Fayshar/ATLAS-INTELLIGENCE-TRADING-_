"""FxPro MetaTrader 5 Read-Only Bridge Client (Phase D2).

Strictly read-only observation:
- Reads Demo account metadata, symbol specs, quotes, OHLCV candles, ticks, open positions,
  pending orders, historical orders, and deals.
- Enforces ACCOUNT_TRADE_MODE_DEMO == 0 and approved FxPro demo server match.
- Detects unexpected account/server switching mid-session and fails closed.
- Explicitly rejects any execution/modification/cancel/close/switch call with ReadOnlyViolationError.
- Signs outbound telemetry payloads using canonical JSON + SHA-256 + HMAC-SHA256 matching ATLAS backend.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .config import FxProBridgeConfig
from .models import (
    DemoIdentityVerificationError,
    ReadOnlyViolationError,
    TerminalUnavailableError,
    mask_login,
    redact_sensitive_text,
)

ACCOUNT_TRADE_MODE_DEMO = 0
ACCOUNT_TRADE_MODE_CONTEST = 1
ACCOUNT_TRADE_MODE_REAL = 2


def canonical_json_stringify(value: Any) -> str:
    """Deterministic canonical JSON matching src/domain/contracts.ts canonicalJsonStringify."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            return "null"
        if value.is_integer():
            return "0" if value == 0.0 else str(int(value))
        return json.dumps(value)
    if isinstance(value, str):
        return json.dumps(value)
    if isinstance(value, list):
        return "[" + ",".join(canonical_json_stringify(v) for v in value) + "]"
    if isinstance(value, dict):
        keys = sorted(k for k, v in value.items() if v is not None)
        return (
            "{"
            + ",".join(
                f"{json.dumps(str(k))}:{canonical_json_stringify(value[k])}"
                for k in keys
            )
            + "}"
        )
    return json.dumps(str(value))


def compute_hmac_signature(
    secret: str,
    bridge_id: str,
    timestamp_sec: str,
    nonce: str,
    payload: Dict[str, Any],
) -> str:
    canonical = canonical_json_stringify(payload)
    payload_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    message = f"{bridge_id}.{timestamp_sec}.{nonce}.{payload_hash}"
    return hmac.new(secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).hexdigest()


def to_utc_iso(epoch_or_iso: Any) -> str:
    if isinstance(epoch_or_iso, (int, float)):
        ts_sec = epoch_or_iso / 1000.0 if epoch_or_iso >= 1_000_000_000_000 else float(epoch_or_iso)
        return datetime.fromtimestamp(ts_sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


class FxProMt5ReadOnlyBridgeClient:
    """Windows-host MT5 read-only adapter with injectable mt5_module for offline unit tests."""

    def __init__(self, config: FxProBridgeConfig, mt5_module: Optional[Any] = None) -> None:
        self.config = config
        self._mt5 = mt5_module
        self._verified_login: Optional[int] = None
        self._verified_server: Optional[str] = None
        self.reconnect_attempts: int = 0

    def _get_mt5(self) -> Any:
        if self._mt5 is not None:
            return self._mt5
        try:
            import MetaTrader5 as mt5  # type: ignore
        except ImportError as exc:
            raise TerminalUnavailableError(
                "MetaTrader5 Python package is not installed on this host (requires Windows MT5 host)."
            ) from exc
        self._mt5 = mt5
        return mt5

    def compute_backoff_seconds(self, attempt: Optional[int] = None) -> float:
        n = attempt if attempt is not None else max(1, self.reconnect_attempts)
        delay = self.config.reconnect_base_delay_sec * (2 ** max(0, n - 1))
        return min(self.config.reconnect_max_delay_sec, delay)

    def connect_and_verify_demo(self) -> Dict[str, Any]:
        mt5 = self._get_mt5()
        init_kwargs: Dict[str, Any] = {
            "login": self.config.mt5_login,
            "password": self.config.mt5_password,
            "server": self.config.mt5_server,
        }
        if self.config.mt5_terminal_path:
            init_kwargs["path"] = self.config.mt5_terminal_path

        initialized = mt5.initialize(**init_kwargs)
        if not initialized:
            err = mt5.last_error() if hasattr(mt5, "last_error") else (-1, "MT5 initialize failed")
            err_code = err[0] if isinstance(err, tuple) and len(err) > 0 else -1
            err_msg = redact_sensitive_text(
                str(err[1] if isinstance(err, tuple) and len(err) > 1 else err),
                (self.config.mt5_password, self.config.bridge_shared_secret),
            )
            if err_code in {-6, 10004, 10015, 64}:
                raise PermissionError(f"AUTH_FAILED ({err_code}): {err_msg}")
            raise TerminalUnavailableError(f"TERMINAL_MISSING ({err_code}): {err_msg}")

        term_info = mt5.terminal_info() if hasattr(mt5, "terminal_info") else None
        if term_info is not None and not getattr(term_info, "connected", True):
            raise TerminalUnavailableError("DISCONNECTED: MT5 terminal not connected to FxPro trade server.")

        acc = mt5.account_info()
        if acc is None:
            raise TerminalUnavailableError("MISSING_ACCOUNT_INFO: MT5 account_info() returned None.")

        login = int(getattr(acc, "login", 0))
        server = str(getattr(acc, "server", "")).strip()
        company = str(getattr(acc, "company", "FxPro")).strip()
        trade_mode = int(getattr(acc, "trade_mode", -1))

        # Fail-closed checks
        if trade_mode != ACCOUNT_TRADE_MODE_DEMO:
            raise DemoIdentityVerificationError(
                f"NON_DEMO_ACCOUNT_REJECTED: Observed trade_mode={trade_mode}; Phase D2 allows DEMO (0) only."
            )

        allowed_lower = {s.strip().lower() for s in self.config.allowed_demo_servers}
        if server.lower() not in allowed_lower or "fxpro" not in server.lower():
            raise DemoIdentityVerificationError(
                f"SERVER_MISMATCH_REJECTED: Server '{server}' not in approved FxPro Demo servers."
            )

        if login != self.config.mt5_login:
            raise DemoIdentityVerificationError(
                f"ACCOUNT_LOGIN_MISMATCH: Observed login {mask_login(login)} != configured login."
            )

        if self._verified_login is not None and login != self._verified_login:
            raise DemoIdentityVerificationError(
                f"UNEXPECTED_ACCOUNT_SWITCH: Account switched from {mask_login(self._verified_login)} to {mask_login(login)}."
            )
        if self._verified_server is not None and server != self._verified_server:
            raise DemoIdentityVerificationError(
                f"UNEXPECTED_ACCOUNT_SWITCH: Server switched from {self._verified_server} to {server}."
            )

        self._verified_login = login
        self._verified_server = server
        self.reconnect_attempts = 0

        return {
            "login": login,
            "server": server,
            "company": company,
            "tradeModeRaw": "DEMO",
            "currency": str(getattr(acc, "currency", "USD")),
            "leverage": int(getattr(acc, "leverage", 100)),
            "tradeAllowed": False,  # Read-only bridge posture
            "terminalConnected": True,
            "account": {
                "balance": float(getattr(acc, "balance", 0.0)),
                "equity": float(getattr(acc, "equity", 0.0)),
                "margin": float(getattr(acc, "margin", 0.0)),
                "freeMargin": float(getattr(acc, "margin_free", 0.0)),
                "marginLevelPct": float(getattr(acc, "margin_level", 0.0))
                if getattr(acc, "margin", 0.0) > 0
                else None,
                "profit": float(getattr(acc, "profit", 0.0)),
                "currency": str(getattr(acc, "currency", "USD")),
                "leverage": int(getattr(acc, "leverage", 100)),
            },
        }

    def collect_read_only_telemetry(self) -> Dict[str, Any]:
        identity_bundle = self.connect_and_verify_demo()
        mt5 = self._get_mt5()
        now_iso = to_utc_iso(time.time())

        quotes: List[Dict[str, Any]] = []
        candles_by_symbol: Dict[str, Dict[str, Any]] = {}
        ticks: List[Dict[str, Any]] = []

        for sym in self.config.symbols:
            if hasattr(mt5, "symbol_select"):
                mt5.symbol_select(sym, True)
            info = mt5.symbol_info(sym) if hasattr(mt5, "symbol_info") else None
            tick = mt5.symbol_info_tick(sym) if hasattr(mt5, "symbol_info_tick") else None
            if info is not None and tick is not None:
                quotes.append(
                    {
                        "symbol": sym,
                        "bid": float(getattr(tick, "bid", 0.0)),
                        "ask": float(getattr(tick, "ask", 0.0)),
                        "last": float(getattr(tick, "last", 0.0)),
                        "digits": int(getattr(info, "digits", 5)),
                        "point": float(getattr(info, "point", 0.00001)),
                        "contractSize": float(getattr(info, "trade_contract_size", 100000.0)),
                        "volumeMin": float(getattr(info, "volume_min", 0.01)),
                        "volumeMax": float(getattr(info, "volume_max", 100.0)),
                        "volumeStep": float(getattr(info, "volume_step", 0.01)),
                        "timestamp": to_utc_iso(getattr(tick, "time_msc", getattr(tick, "time", time.time()))),
                    }
                )
                ticks.append(
                    {
                        "symbol": sym,
                        "time": to_utc_iso(getattr(tick, "time_msc", getattr(tick, "time", time.time()))),
                        "bid": float(getattr(tick, "bid", 0.0)),
                        "ask": float(getattr(tick, "ask", 0.0)),
                        "last": float(getattr(tick, "last", 0.0)),
                        "volume": float(getattr(tick, "volume_real", getattr(tick, "volume", 0.0))),
                        "flags": int(getattr(tick, "flags", 0)),
                    }
                )

            if hasattr(mt5, "copy_rates_from_pos"):
                tf_m15 = getattr(mt5, "TIMEFRAME_M15", 15)
                rates = mt5.copy_rates_from_pos(sym, tf_m15, 0, 50)
                if rates is not None:
                    bars = []
                    for r in rates:
                        # Support both numpy structured records / dicts / objects
                        get = (lambda k, d=0: r[k] if isinstance(r, dict) else getattr(r, k, d))
                        bars.append(
                            {
                                "time": to_utc_iso(get("time", time.time())),
                                "open": float(get("open", 0.0)),
                                "high": float(get("high", 0.0)),
                                "low": float(get("low", 0.0)),
                                "close": float(get("close", 0.0)),
                                "tickVolume": int(get("tick_volume", 0)),
                                "realVolume": float(get("real_volume", 0.0)),
                                "spread": int(get("spread", 0)),
                            }
                        )
                    if bars:
                        candles_by_symbol[sym] = {"timeframe": "M15", "bars": bars}

        raw_positions = mt5.positions_get() if hasattr(mt5, "positions_get") else ()
        open_positions = [
            {
                "ticket": str(getattr(p, "ticket", "")),
                "symbol": str(getattr(p, "symbol", "")),
                "side": "SELL" if int(getattr(p, "type", 0)) == 1 else "BUY",
                "volume": float(getattr(p, "volume", 0.0)),
                "priceOpen": float(getattr(p, "price_open", 0.0)),
                "priceCurrent": float(getattr(p, "price_current", 0.0)),
                "sl": float(getattr(p, "sl", 0.0)) or None,
                "tp": float(getattr(p, "tp", 0.0)) or None,
                "profit": float(getattr(p, "profit", 0.0)),
                "swap": float(getattr(p, "swap", 0.0)),
                "openedAtUtc": to_utc_iso(getattr(p, "time", time.time())),
                "comment": redact_sensitive_text(str(getattr(p, "comment", ""))),
            }
            for p in (raw_positions or ())
        ]

        raw_orders = mt5.orders_get() if hasattr(mt5, "orders_get") else ()
        pending_orders = [
            {
                "ticket": str(getattr(o, "ticket", "")),
                "symbol": str(getattr(o, "symbol", "")),
                "orderType": str(getattr(o, "type", "LIMIT")),
                "side": "SELL" if int(getattr(o, "type", 0)) % 2 == 1 else "BUY",
                "volumeInitial": float(getattr(o, "volume_initial", 0.0)),
                "volumeCurrent": float(getattr(o, "volume_current", 0.0)),
                "priceOpen": float(getattr(o, "price_open", 0.0)),
                "sl": float(getattr(o, "sl", 0.0)) or None,
                "tp": float(getattr(o, "tp", 0.0)) or None,
                "state": str(getattr(o, "state", "PLACED")),
                "createdAtUtc": to_utc_iso(getattr(o, "time_setup", time.time())),
            }
            for o in (raw_orders or ())
        ]

        now_dt = datetime.now(timezone.utc)
        from_dt = datetime.fromtimestamp(time.time() - 7 * 86400, tz=timezone.utc)
        raw_deals = (
            mt5.history_deals_get(from_dt, now_dt) if hasattr(mt5, "history_deals_get") else ()
        )
        deals = [
            {
                "dealId": str(getattr(d, "ticket", "")),
                "orderId": str(getattr(d, "order", "")),
                "positionId": str(getattr(d, "position_id", "")),
                "symbol": str(getattr(d, "symbol", "")),
                "entryType": "IN" if int(getattr(d, "entry", 0)) == 0 else "OUT",
                "side": "SELL" if int(getattr(d, "type", 0)) == 1 else "BUY",
                "volume": float(getattr(d, "volume", 0.0)),
                "price": float(getattr(d, "price", 0.0)),
                "profit": float(getattr(d, "profit", 0.0)),
                "commission": float(getattr(d, "commission", 0.0)),
                "swap": float(getattr(d, "swap", 0.0)),
                "fee": float(getattr(d, "fee", 0.0)),
                "executedAtUtc": to_utc_iso(getattr(d, "time", time.time())),
            }
            for d in (raw_deals or ())
        ]

        return {
            "bridgeId": self.config.bridge_id,
            "sentAtUtc": now_iso,
            "identity": {
                "login": identity_bundle["login"],
                "server": identity_bundle["server"],
                "company": identity_bundle["company"],
                "tradeModeRaw": identity_bundle["tradeModeRaw"],
                "currency": identity_bundle["currency"],
                "leverage": identity_bundle["leverage"],
                "tradeAllowed": False,
                "terminalConnected": True,
            },
            "account": identity_bundle["account"],
            "quotes": quotes,
            "candlesBySymbol": candles_by_symbol,
            "ticks": ticks,
            "openPositions": open_positions,
            "pendingOrders": pending_orders,
            "deals": deals,
        }

    def build_signed_headers(self, payload: Dict[str, Any]) -> Dict[str, str]:
        ts_sec = str(int(time.time()))
        nonce = secrets.token_hex(12)
        sig = compute_hmac_signature(
            secret=self.config.bridge_shared_secret,
            bridge_id=self.config.bridge_id,
            timestamp_sec=ts_sec,
            nonce=nonce,
            payload=payload,
        )
        return {
            "Content-Type": "application/json",
            "X-ATLAS-Bridge-Id": self.config.bridge_id,
            "X-ATLAS-Bridge-Timestamp": ts_sec,
            "X-ATLAS-Bridge-Nonce": nonce,
            "X-ATLAS-Bridge-Signature": sig,
        }

    # --- Strict Phase D2 Read-Only Execution Blockers ---
    def submit_order(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge is READ-ONLY: order submission prohibited.")

    def modify_order(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge is READ-ONLY: order modification prohibited.")

    def cancel_order(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge is READ-ONLY: order cancellation prohibited.")

    def close_position(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge is READ-ONLY: position close prohibited.")

    def modify_sl_tp(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge is READ-ONLY: SL/TP edits prohibited.")

    def switch_account(self, *args: Any, **kwargs: Any) -> None:
        raise ReadOnlyViolationError("Phase D2 FxPro MT5 bridge prohibits automatic account switching.")
