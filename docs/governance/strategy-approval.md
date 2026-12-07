# Strategy Approval Governance (`docs/governance/strategy-approval.md`)

- **Rule (`INVARIANT_07`, `INVARIANT_08`)**: Strategy discovery cannot grant strategy approval; Learning Engine cannot approve its own candidate; unapproved heuristics remain bounded (`src/domain/formulaRegistry.ts`).
- **Lifecycle Implementations**:
  - `ATLAS/divisions/strategy_intelligence/strategyLifecycle.ts` (8-state `DISCOVERED -> RETIRED`)
  - `src/domain/smsMonitor.ts` (9-state Lifecycle separated from Operational Health, Evidence Status, Risk Eligibility, Execution Authority)
  - `src/domain/ciee/families.ts` (9-state CIEE FSM)
