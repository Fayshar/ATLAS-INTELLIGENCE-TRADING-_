# Failure Handling & Kill Switch Protocol (`docs/risk/failure-handling.md`)

- **3-State Kill Switch FSM (`src/domain/killSwitchFsm.ts`)**: `ARMED -> TRIGGERED -> RECOVERY_REQUIRED -> ARMED`.
  - Never blindly cancels/flattens live positions; preserves working order IDs for reconciliation.
  - Immediately revokes unused risk grants and blocks new entries until reconciliation passes + step-up MFA reset completes.
- **12-State Order FSM (`src/domain/orderLifecycleFsm.ts`)**: Timeout/ambiguous ack sets `UNKNOWN` / `RECONCILIATION_REQUIRED` (`UNKNOWN_PENDING_RECONCILIATION` in Skeleton Sec 12), **blocking blind duplicate retries** until authoritative venue reconciliation finishes.
- **Runbooks**: 7 operational runbooks (`RB-01`..`RB-07`) cataloged in `src/domain/phase3Readiness.ts`.
