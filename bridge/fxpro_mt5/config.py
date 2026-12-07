"""Configuration schema for the Windows-side FxPro MetaTrader 5 Read-Only Bridge (Phase D2).

SECURITY:
- MT5 password is read ONLY from local OS environment variables at runtime on the Windows host.
- Password is NEVER written to telemetry, logs, disk, or __repr__ output.
- Remote ATLAS Cloud ingest endpoint MUST use https:// (TLS verified) unless
  FXPRO_ALLOW_INSECURE_LOCAL_HTTP=true for localhost testing.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import List
from urllib.parse import urlparse


@dataclass(frozen=True)
class FxProBridgeConfig:
    bridge_id: str
    atlas_ingest_url: str
    bridge_shared_secret: str = field(repr=False)
    mt5_login: int
    mt5_password: str = field(repr=False)
    mt5_server: str = "FxPro-MT5"
    allowed_demo_servers: List[str] = field(
        default_factory=lambda: ["FxPro-MT5", "FxPro-MT5 Demo", "FxPro-Demo"]
    )
    mt5_terminal_path: str = ""
    symbols: List[str] = field(
        default_factory=lambda: ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD"]
    )
    poll_interval_sec: float = 2.0
    reconnect_base_delay_sec: float = 1.5
    reconnect_max_delay_sec: float = 60.0
    max_quote_age_sec: float = 5.0
    allow_insecure_local_http: bool = False

    def validate(self) -> None:
        if not self.bridge_id.strip():
            raise ValueError("FXPRO_MT5_BRIDGE_ID must be non-empty.")
        if not self.bridge_shared_secret or len(self.bridge_shared_secret.strip()) < 16:
            raise ValueError("FXPRO_MT5_BRIDGE_SHARED_SECRET must be >= 16 characters.")
        if self.mt5_login <= 0:
            raise ValueError("FXPRO_MT5_LOGIN must be a positive MT5 demo login integer.")
        if not self.mt5_password:
            raise ValueError("FXPRO_MT5_PASSWORD must be provided locally on Windows host.")
        if not self.mt5_server.strip():
            raise ValueError("FXPRO_MT5_SERVER must be set (e.g., FxPro-MT5).")
        parsed = urlparse(self.atlas_ingest_url)
        if parsed.scheme == "https":
            pass
        elif (
            self.allow_insecure_local_http
            and parsed.scheme == "http"
            and (parsed.hostname or "").lower() in {"127.0.0.1", "localhost", "::1"}
        ):
            pass
        else:
            raise ValueError(
                "ATLAS_CLOUD_INGEST_URL must use https:// with TLS verification."
            )

    @classmethod
    def from_env(cls) -> "FxProBridgeConfig":
        raw_allowed = os.environ.get("FXPRO_MT5_ALLOWED_DEMO_SERVERS", "").strip()
        server = os.environ.get("FXPRO_MT5_SERVER", "FxPro-MT5").strip() or "FxPro-MT5"
        allowed = (
            [s.strip() for s in raw_allowed.split(",") if s.strip()]
            if raw_allowed
            else [server, "FxPro-MT5", "FxPro-MT5 Demo", "FxPro-Demo"]
        )
        raw_symbols = os.environ.get(
            "FXPRO_MT5_SYMBOLS", "EURUSD,GBPUSD,USDJPY,XAUUSD"
        ).strip()
        symbols = [s.strip().upper() for s in raw_symbols.split(",") if s.strip()]
        login_raw = os.environ.get("FXPRO_MT5_LOGIN", "0").strip()
        try:
            login_int = int(login_raw)
        except ValueError as exc:
            raise ValueError("FXPRO_MT5_LOGIN must be a numeric account login.") from exc

        cfg = cls(
            bridge_id=os.environ.get("FXPRO_MT5_BRIDGE_ID", "fxpro-mt5-win-bridge-1").strip(),
            atlas_ingest_url=os.environ.get(
                "ATLAS_CLOUD_INGEST_URL", "https://localhost:3000"
            ).strip(),
            bridge_shared_secret=os.environ.get("FXPRO_MT5_BRIDGE_SHARED_SECRET", "").strip(),
            mt5_login=login_int,
            mt5_password=os.environ.get("FXPRO_MT5_PASSWORD", ""),
            mt5_server=server,
            allowed_demo_servers=list(dict.fromkeys(allowed)),
            mt5_terminal_path=os.environ.get("FXPRO_MT5_TERMINAL_PATH", "").strip(),
            symbols=symbols or ["EURUSD"],
            poll_interval_sec=max(0.5, float(os.environ.get("FXPRO_MT5_POLL_INTERVAL_SEC", "2.0"))),
            reconnect_base_delay_sec=max(
                0.25, float(os.environ.get("FXPRO_MT5_RECONNECT_BASE_SEC", "1.5"))
            ),
            reconnect_max_delay_sec=max(
                1.0, float(os.environ.get("FXPRO_MT5_RECONNECT_MAX_SEC", "60.0"))
            ),
            max_quote_age_sec=max(0.5, float(os.environ.get("FXPRO_MT5_MAX_QUOTE_AGE_SEC", "5.0"))),
            allow_insecure_local_http=os.environ.get("FXPRO_ALLOW_INSECURE_LOCAL_HTTP", "").lower()
            == "true",
        )
        cfg.validate()
        return cfg
