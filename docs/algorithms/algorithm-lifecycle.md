# Algorithm Lifecycle Policy (`docs/algorithms/algorithm-lifecycle.md`)

Canonical 9-stage progression (`ATLAS_Master_System_Skeleton` Sec 10 & `150-Lesson Blueprint` Sec 6):

```text
PROPOSED -> RESEARCH -> IMPLEMENTED -> VALIDATED -> CALIBRATED -> SHADOW -> APPROVED -> SUSPENDED / DEPRECATED
```

- **Enforced Constraints**:
  - Implemented & tracked in `src/domain/formulaRegistry.ts` (`FormulaLifecycleStatus`) and `src/domain/ciee/families.ts`.
  - No algorithm may skip from `PROPOSED` directly to `APPROVED`.
  - No algorithm or heuristic may approve itself (`heuristicsSelfApprovedCount === 0` in `phase3Readiness.ts`).
