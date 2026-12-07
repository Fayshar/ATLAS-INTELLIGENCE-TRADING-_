"""Automated unit & failure-injection tests for the Windows-side FxPro MT5 Read-Only Bridge."""

from __future__ import annotations

from types import SimpleNamespace
import time
import unittest

from bridge.fxpro_mt5.client import (
    ACCOUNT_TRADE_MODE_DEMO,
    ACCOUNT_TRADE_MODE_REAL,
    FxProMt5ReadOnlyBridgeClient,
    compute_hmac_signature,
)
from bridge.fxpro_mt5.config import FxProBridgeConfig
from bridge.fxpro_mt5.models import (
    DemoIdentityVerificationError,
    ReadOnlyViolationError,
    TerminalUnavailableError,
    redact_sensitive_text,
)


class FakeMt5Module:
    TIMEFRAME_M15 = 15

    def __init__(self, *, init_ok=True, last_err=(0, "OK"), trade_mode=ACCOUNT_TRADE_MODE_DEMO, server="FxPro-MT5", login=5012345, connected=True):
        self.init_ok = init_ok
        self.last_err = last_err
        self.trade_mode = trade_mode
        self.server = server
        self.login = login
        self.connected = connected

    def initialize(self, **_kwargs):
        return self.init_ok

    def last_error(self):
        return self.last_err

    def terminal_info(self):
        return SimpleNamespace(connected=self.connected, name="FxPro MetaTrader 5", build=4620)

    def account_info(self):
        return SimpleNamespace(
            login=self.login,
            server=self.server,
            company="FxPro Financial Services Ltd",
            trade_mode=self.trade_mode,
            currency="USD",
            leverage=100,
            balance=10000.0,
            equity=10045.5,
            margin=120.0,
            margin_free=9925.5,
            margin_level=8371.25,
            profit=45.5,
        )

    def symbol_select(self, _sym, _enable):
        return True

    def symbol_info(self, _sym):
        return SimpleNamespace(digits=5, point=0.00001, trade_contract_size=100000.0, volume_min=0.01, volume_max=100.0, volume_step=0.01)

    def symbol_info_tick(self, _sym):
        now = int(time.time())
        return SimpleNamespace(time=now, time_msc=now * 1000, bid=1.0842, ask=1.0844, last=1.0843, volume=10, volume_real=10.0, flags=2)

    def copy_rates_from_pos(self, _sym, _tf, _start, _count):
        now = int(time.time())
        return [
            {
                "time": now - 900,
                "open": 1.0830,
                "high": 1.0850,
                "low": 1.0825,
                "close": 1.0842,
                "tick_volume": 120,
                "real_volume": 0.0,
                "spread": 14,
            }
        ]

    def positions_get(self):
        return [
            SimpleNamespace(
                ticket=9001,
                symbol="EURUSD",
                type=0,
                volume=0.1,
                price_open=1.0810,
                price_current=1.0842,
                sl=1.0780,
                tp=1.0900,
                profit=32.0,
                swap=0.0,
                time=int(time.time()) - 3600,
                comment="demo-observation",
            )
        ]

    def orders_get(self):
        return []

    def history_deals_get(self, _from_dt, _to_dt):
        return []


def make_test_config() -> FxProBridgeConfig:
    return FxProBridgeConfig(
        bridge_id="fxpro-test-bridge",
        atlas_ingest_url="https://atlas.example.com",
        bridge_shared_secret="super_secret_bridge_hmac_key_32chars",
        mt5_login=5012345,
        mt5_password="never_expose_this_password",
        mt5_server="FxPro-MT5",
        allowed_demo_servers=["FxPro-MT5", "FxPro-MT5 Demo"],
        symbols=["EURUSD"],
    )


class TestFxProMt5Bridge(unittest.TestCase):
    def test_verified_demo_collection_redacts_secrets_and_signs_payload(self):
        cfg = make_test_config()
        self.assertNotIn("never_expose_this_password", repr(cfg))
        client = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=FakeMt5Module())
        telemetry = client.collect_read_only_telemetry()
        self.assertEqual(telemetry["identity"]["tradeModeRaw"], "DEMO")
        self.assertEqual(telemetry["identity"]["server"], "FxPro-MT5")
        self.assertFalse(telemetry["identity"]["tradeAllowed"])
        self.assertEqual(telemetry["quotes"][0]["symbol"], "EURUSD")
        self.assertNotIn("never_expose_this_password", str(telemetry))

        headers = client.build_signed_headers(telemetry)
        expected = compute_hmac_signature(
            cfg.bridge_shared_secret,
            headers["X-ATLAS-Bridge-Id"],
            headers["X-ATLAS-Bridge-Timestamp"],
            headers["X-ATLAS-Bridge-Nonce"],
            telemetry,
        )
        self.assertEqual(headers["X-ATLAS-Bridge-Signature"], expected)

    def test_rejects_real_account_and_server_mismatch(self):
        cfg = make_test_config()
        real_client = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=FakeMt5Module(trade_mode=ACCOUNT_TRADE_MODE_REAL))
        with self.assertRaises(DemoIdentityVerificationError):
            real_client.connect_and_verify_demo()

        bad_server_client = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=FakeMt5Module(server="FxPro-Live01"))
        with self.assertRaises(DemoIdentityVerificationError):
            bad_server_client.connect_and_verify_demo()

    def test_detects_unexpected_account_switch(self):
        cfg = make_test_config()
        fake = FakeMt5Module()
        client = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=fake)
        client.connect_and_verify_demo()
        fake.login = 9998887
        with self.assertRaises(DemoIdentityVerificationError):
            client.connect_and_verify_demo()

    def test_missing_terminal_and_auth_failure_and_backoff(self):
        cfg = make_test_config()
        missing = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=FakeMt5Module(init_ok=False, last_err=(-1, "Terminal missing")))
        with self.assertRaises(TerminalUnavailableError):
            missing.connect_and_verify_demo()

        auth_fail = FxProMt5ReadOnlyBridgeClient(cfg, mt5_module=FakeMt5Module(init_ok=False, last_err=(-6, "Authorization failed password=secret")))
        with self.assertRaises(PermissionError):
            auth_fail.connect_and_verify_demo()

        self.assertEqual(auth_fail.compute_backoff_seconds(1), 1.5)
        self.assertEqual(auth_fail.compute_backoff_seconds(2), 3.0)
        self.assertEqual(auth_fail.compute_backoff_seconds(10), 60.0)
        redacted = redact_sensitive_text("failed password=never_expose_this_password", (cfg.mt5_password,))
        self.assertNotIn("never_expose_this_password", redacted)

    def test_execution_methods_strictly_blocked(self):
        client = FxProMt5ReadOnlyBridgeClient(make_test_config(), mt5_module=FakeMt5Module())
        for fn in (
            client.submit_order,
            client.modify_order,
            client.cancel_order,
            client.close_position,
            client.modify_sl_tp,
            client.switch_account,
        ):
            with self.assertRaises(ReadOnlyViolationError):
                fn()


if __name__ == "__main__":
    unittest.main()
