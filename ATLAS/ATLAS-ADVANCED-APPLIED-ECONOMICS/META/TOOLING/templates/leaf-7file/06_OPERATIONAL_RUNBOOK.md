# {{LEAF_ID}} — Operational Runbook & Escalation

1. Verify PIT bitemporal vintage lag prior to `decision_t`.
2. Halt model promotion if `08-DI-11` feature skew exceeds `max_allowed_skew_abs`.
3. Never bypass Risk Guardian authorization; live trading remains locked (`ATLAS_LIVE_TRADING_ENABLED=false`).
