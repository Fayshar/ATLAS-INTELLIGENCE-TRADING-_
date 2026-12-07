# ATLAS QRL v1.0 Experiment Registry Governance

## Lifecycle States (9 States)
1. `PROPOSED`
2. `RESEARCHING`
3. `BACKTESTED`
4. `VALIDATING`
5. `OUT_OF_SAMPLE_TESTED`
6. `FORWARD_TESTING`
7. `APPROVED_FOR_SIMULATION` *(Terminal approved state for paper/sim sandbox only)*
8. `REJECTED`
9. `ARCHIVED`

## Mandatory Governance Rules
- **No Auto-Promotion**: No algorithm, statistical threshold, or Gemini brief may promote an experiment automatically to live trading.
- **Cost Survival Gate**: Experiments whose `costWaterfall.profitabilityFlippedNegative` flag is `true` are mechanically blocked from reaching `APPROVED_FOR_SIMULATION`.
- **Minimum Sample Gate**: At least 5 round-trip simulated trades and a SHA-256 manifest digest are required before simulation approval.
- **Audit Trail**: Every transition records `{ fromStatus, toStatus, actor, reason, timestampUtc }` inside the immutable ATLAS audit ledger.
