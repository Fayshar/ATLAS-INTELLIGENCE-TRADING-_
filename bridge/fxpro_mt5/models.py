"""Models, security exceptions, and secret redaction utilities for FxPro MT5 Phase D2 Bridge."""

from __future__ import annotations

import re
from typing import Any


class ReadOnlyViolationError(PermissionError):
    """Raised unconditionally if any execution, modification, or account switch method is called."""


class DemoIdentityVerificationError(RuntimeError):
    """Raised when account mode is non-DEMO, server mismatches, or account switches unexpectedly."""


class TerminalUnavailableError(RuntimeError):
    """Raised when the Windows MetaTrader 5 terminal cannot be initialized or disconnected."""


_SENSITIVE_PATTERN = re.compile(
    r"(password|mt5_password|bridge_secret|shared_secret|authorization)\s*[:=]\s*[^\s,;]+",
    re.IGNORECASE,
)


def redact_sensitive_text(text: str, extra_secrets: tuple[str, ...] = ()) -> str:
    cleaned = _SENSITIVE_PATTERN.sub(r"\1=[REDACTED]", str(text))
    for secret in extra_secrets:
        if secret and len(secret) >= 3:
            cleaned = cleaned.replace(secret, "[REDACTED]")
    return cleaned


def mask_login(login: int | str) -> str:
    s = str(login).strip()
    if len(s) <= 3:
        return "***"
    return f"{'*' * max(3, len(s) - 3)}{s[-3:]}"
