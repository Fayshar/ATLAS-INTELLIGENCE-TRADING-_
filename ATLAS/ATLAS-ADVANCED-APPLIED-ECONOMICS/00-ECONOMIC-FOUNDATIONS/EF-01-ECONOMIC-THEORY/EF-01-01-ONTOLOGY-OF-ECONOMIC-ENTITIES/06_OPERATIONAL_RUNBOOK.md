# EF-01-01-ONTOLOGY-OF-ECONOMIC-ENTITIES — Operational Runbook

1. Run `./bin/atlas-validate run` before modifying ontology classes, timestamps, or feature digests.
2. If any vintage record reports `publication_t > decision_t`, quarantine the consuming model and emit `PIT_LOOKAHEAD_VETO`.
3. M4 status cannot be claimed without independent external reviewer sign-off (`reviewerId !== authorId`).
4. Live order execution remains hard-locked (`ATLAS_LIVE_TRADING_ENABLED=false`).
