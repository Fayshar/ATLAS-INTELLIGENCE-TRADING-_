"""Daemon entrypoint for the Windows-side FxPro MetaTrader 5 Read-Only Bridge (Phase D2)."""

from __future__ import annotations

import json
import logging
import signal
import sys
import time
import urllib.error
import urllib.request
from typing import Any, Dict

from .client import FxProMt5ReadOnlyBridgeClient
from .config import FxProBridgeConfig
from .models import (
    DemoIdentityVerificationError,
    TerminalUnavailableError,
    redact_sensitive_text,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [FXPRO-MT5-BRIDGE] %(levelname)s %(message)s",
)
logger = logging.getLogger("fxpro_mt5_bridge")


def post_signed_json(url: str, headers: Dict[str, str], payload: Dict[str, Any], timeout: float = 10.0) -> int:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url=url, data=data, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return int(resp.status)


def run_bridge_loop(config: FxProBridgeConfig, once: bool = False) -> None:
    client = FxProMt5ReadOnlyBridgeClient(config)
    stop_requested = False

    def _handle_signal(_sig: int, _frame: Any) -> None:
        nonlocal stop_requested
        stop_requested = True

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    base = config.atlas_ingest_url.rstrip("/")
    telemetry_url = f"{base}/api/brokers/fxpro-mt5/bridge/telemetry"
    heartbeat_url = f"{base}/api/brokers/fxpro-mt5/bridge/heartbeat"

    while not stop_requested:
        try:
            payload = client.collect_read_only_telemetry()
            headers = client.build_signed_headers(payload)
            status_code = post_signed_json(telemetry_url, headers, payload)
            logger.info(
                "Published read-only FxPro telemetry HTTP %s (symbols=%s, positions=%s)",
                status_code,
                len(payload.get("quotes", [])),
                len(payload.get("openPositions", [])),
            )
            sleep_sec = config.poll_interval_sec
        except DemoIdentityVerificationError as exc:
            msg = redact_sensitive_text(str(exc), (config.mt5_password, config.bridge_shared_secret))
            logger.error("Identity verification rejected (fail-closed): %s", msg)
            hb = {
                "bridgeId": config.bridge_id,
                "status": "DISCONNECTED",
                "errorCode": "DEMO_IDENTITY_REJECTED",
                "errorMessage": msg,
            }
            try:
                post_signed_json(heartbeat_url, client.build_signed_headers(hb), hb)
            except Exception:
                pass
            break
        except PermissionError as exc:
            client.reconnect_attempts += 1
            msg = redact_sensitive_text(str(exc), (config.mt5_password, config.bridge_shared_secret))
            logger.error("MT5 authentication failed: %s", msg)
            hb = {
                "bridgeId": config.bridge_id,
                "status": "AUTH_FAILED",
                "reconnectAttempts": client.reconnect_attempts,
                "errorCode": "AUTH_FAILED",
                "errorMessage": msg,
            }
            try:
                post_signed_json(heartbeat_url, client.build_signed_headers(hb), hb)
            except Exception:
                pass
            sleep_sec = client.compute_backoff_seconds()
        except (TerminalUnavailableError, urllib.error.URLError, Exception) as exc:
            client.reconnect_attempts += 1
            msg = redact_sensitive_text(str(exc), (config.mt5_password, config.bridge_shared_secret))
            logger.warning("Bridge degraded (%s); retrying in %.1fs", msg, client.compute_backoff_seconds())
            hb = {
                "bridgeId": config.bridge_id,
                "status": "TERMINAL_MISSING" if isinstance(exc, TerminalUnavailableError) else "RECONNECTING",
                "reconnectAttempts": client.reconnect_attempts,
                "errorCode": "BRIDGE_RECONNECTING",
                "errorMessage": msg,
            }
            try:
                post_signed_json(heartbeat_url, client.build_signed_headers(hb), hb)
            except Exception:
                pass
            sleep_sec = client.compute_backoff_seconds()

        if once:
            break
        time.sleep(sleep_sec)


if __name__ == "__main__":
    try:
        cfg = FxProBridgeConfig.from_env()
        run_bridge_loop(cfg, once="--once" in sys.argv)
    except Exception as err:
        logger.error("Bridge startup failed: %s", redact_sensitive_text(str(err)))
        sys.exit(1)
