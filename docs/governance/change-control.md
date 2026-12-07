# Change Control (`docs/governance/change-control.md`)

- **Configuration Governance**: Immutable versioned parameter snapshots in `src/domain/masGovernance.ts` (`SystemConfigurationVersion`).
- **Structural & Code Change Rules (Skeleton Phase 4)**:
  - Never delete working files or overwrite verified implementations without an approved migration plan.
  - Run `npm run lint`, `npm run lint:domain`, `npm run lint:rules`, and `npm test` after every engineering change.
  - Never alter risk limits, weaken auth/MFA, or enable live trading outside owner-approved readiness gates.
