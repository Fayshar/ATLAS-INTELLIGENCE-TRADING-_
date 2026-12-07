# Autonomy Governance (`docs/governance/autonomy-governance.md`)

- **Autonomy Levels**:
  - Codebase (`masGovernance.ts`): `L0_SHADOW_PAPER` -> `L1_ASSISTED_COPILOT` -> `L2_GUARDED_PAPER_AUTO` -> `L3_SUPERVISED_LIVE` -> `L4_BOUNDED_AUTO_LIVE` -> `L5_FULL_AUTONOMOUS`.
  - Blueprint Sec 10 Crosswalk: `LEVEL_0_RESEARCH`, `LEVEL_1_SIMULATION`, `LEVEL_2_SHADOW`, `LEVEL_3_PAPER`, `LEVEL_4_RESTRICTED_LIVE`, `LEVEL_5_EXPANDED_LIVE`.
- **Hard Rule (`INVARIANT_14`)**: No phase completion or backtest profit score grants higher autonomy automatically. Promotion requires Release Gates A–F (`src/domain/phase3Readiness.ts`), signed ADR record, MFA step-up, and `ATLAS_LIVE_TRADING_ENABLED="true"` for `L3+`.
