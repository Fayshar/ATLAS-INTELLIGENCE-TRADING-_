# ATLAS Unified Cross-System Intelligence Optimization Architecture (`ATLAS-OPT v1.0`)

Rather than implementing **Dynamic Pruning**, **Adaptive Computation**, **Selective Attention**, and **Conditional Execution** as separate silos, ATLAS unifies all four inside a single pure-domain cross-system optimization capability (`src/domain/cnm/unifiedOptimization.ts`) integrated into CNM, Unified Intelligence Attendance, and `/api/cnm/*`.

## Unified 4-Pillar Flow
1. **Selective Attention** — Scores each target by salience, regime relevance, uncertainty-reduction value, and freshness into `PRIMARY_FOCUS`, `SECONDARY_MONITOR`, or `PERIPHERAL_CANDIDATE`.
2. **Dynamic Pruning (Cross-System)** — Applies reversible, non-destructive actions (`RETAIN_FULL`, `COMPRESS`, `ATTENUATE`, `DEFER`, `PRUNE_COMPUTE`) across features, weak relationship edges, module paths, and overlapping MSM duplicate windows. Every non-protected action carries an explicit **re-entry wake trigger**.
3. **Adaptive Computation** — Selects `MINIMAL | STANDARD | ELEVATED | EXHAUSTIVE` compute tiers and allocates per-module depth, decomposition depth, MSM `topK`, and counterfactual flags.
4. **Conditional Execution** — Emits deterministic per-path gates (`RUN_IMMEDIATELY`, `RUN_LIGHTWEIGHT`, `DEFER_NEXT_CYCLE`, `SKIP_SAFE`).

## Immutable Safety Floor
The following targets are **never** pruned, attenuated, deferred, or skipped under any compute tier or latency pressure:
- `RISK_GUARDIAN`
- `KILL_SWITCH`
- `LIVE_TRADING_HARD_LOCK` (`ATLAS_LIVE_TRADING_ENABLED=false`)
- `AUDIT_CHAIN`
- `DATA_QUALITY_AND_FRESHNESS_GATE`
- `ADVERSE_MEMORY_RECORDS`

## Escalation & Failure Isolation
- Critical liquidity stress, PSI drift quarantine (`> 0.25`), or `>= 3` concurrent structural anomalies automatically override `MINIMAL`/`STANDARD` requests and escalate to `EXHAUSTIVE`.
- If the optimizer itself fails or is unavailable, ATLAS defaults safely to `FAIL_SAFE_EXHAUSTIVE` (`RETAIN_FULL`, zero pruned evidence).
- If Unified Intelligence Attendance ever receives `protectedSafetyViolations > 0`, it fails closed and blocks new entries.

## Rollback
1. Remove the `OPTIMIZATION` tab in `src/components/intelligence/CnmIntelligenceWorkspace.tsx`.
2. Remove `/api/cnm/optimization/architecture` and `/api/cnm/optimize` in `src/server/routes/cnm.routes.ts`.
3. Optionally remove optional `optimizationContext` from `src/domain/intelligenceUtilization.ts`.
4. Delete `src/domain/cnm/unifiedOptimization.ts` and remove its export from `src/domain/cnm/index.ts`.
