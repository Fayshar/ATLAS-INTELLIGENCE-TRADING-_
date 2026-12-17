# ATLAS Applied Economics Specification Tooling Contract (`META/TOOLING/SPEC.md`)

All 5 CLI tools live in `/bin/` as executable scripts supporting:
- `--root <path>` (defaults to `ATLAS/ATLAS-ADVANCED-APPLIED-ECONOMICS`)
- `--format text|json` (defaults to `text`)
- Deterministic exit codes:
  - `0`: All checks passed / generation completed
  - `1`: One or more specification rule checks failed
  - `2`: Invalid CLI usage, missing target root, or unexpected runtime error

## Rule Matrix
### `atlas-lint` (`LINT-01..06`)
- `LINT-01`: Root `README.md` and required `META/` artifacts exist.
- `LINT-02`: Exactly 16 L1 domain directories (`00..15`) exist with `_DOMAIN_CHARTER.yaml` and `_DOMAIN_BOUNDARIES.yaml`.
- `LINT-03`: Exactly 207 unique L2 modules exist across domain `_L2_MODULES.yaml` manifests and `META/MASTER_INDEX.json`.
- `LINT-04`: `META/ADRS/ADR-001.md..ADR-007.md`, `META/TOOLING/SPEC.md`, and 7-file template files exist.
- `LINT-05`: Every materialized L5 leaf directory contains all 7 canonical files (`01_CHARTER.yaml`..`07_MATURITY_EVIDENCE.json`).
- `LINT-06`: All YAML/JSON manifests parse cleanly and have non-empty `schema_version` / `schemaVersion`.

### `atlas-xref` (`XREF-01..05`)
- `XREF-01`: `META/DAG.json` is strictly acyclic (topological sort succeeds across all 16 domains).
- `XREF-02`: Every node and edge endpoint in `META/DAG.json` corresponds to a valid L1 domain folder.
- `XREF-03`: Each domain `_DOMAIN_BOUNDARIES.yaml` `upstream_domains` matches incoming DAG edges cleanly.
- `XREF-04`: Every leaf bundle `glossary_terms` and `ontology_class` reference resolves in `META/GLOSSARY.yaml` and `META/ONTOLOGY.yaml`.
- `XREF-05`: Zero orphan L2 module IDs outside `META/MASTER_INDEX.json`.

### `atlas-schema` (`SCHM-01..06`)
- `SCHM-01`: BFO/4D ontology (`existence_mode`, `epistemic_status`, `{decision_t, observation_t, publication_t, effective_t}`, `counterfactual_grounding`, `institution_interpretation`) validated on ontology & leaf contracts.
- `SCHM-02`: PIT bitemporal vintage (`08-DI-04`) causal invariants (`observation_t <= publication_t <= decision_t`) verified.
- `SCHM-03`: Schema Registry & Semver (`08-DI-07`) rules valid.
- `SCHM-04`: Offline===Online feature store (`08-DI-11`) parity contract valid.
- `SCHM-05`: Reproducibility Envelope (`09-MR-06`) fields valid.
- `SCHM-06`: Multi-Tenancy (`12-CC-05`/`14-SG-03`) & M1–M4 gate schema (with non-self-signed external sign-off at M4) valid.

### `atlas-gen` (`GEN-01..04`)
- `GEN-01`: Scaffolds or verifies 7-file L5 leaf bundles from `META/TOOLING/templates/leaf-7file/`.
- `GEN-02`: Verifies/generates `META/MASTER_INDEX.json` & `META/MASTER_INDEX.yaml` (16 L1, 207 L2).
- `GEN-03`: Enforces zero unresolved `{{PLACEHOLDER}}` tokens in materialized spec artifacts.
- `GEN-04`: Computes deterministic SHA-256 specification manifest digest.

### `atlas-validate` (`VAL-01..04`)
- `VAL-01`: Runs `atlas-lint` (`LINT-01..06`).
- `VAL-02`: Runs `atlas-xref` (`XREF-01..05`).
- `VAL-03`: Runs `atlas-schema` (`SCHM-01..06`).
- `VAL-04`: Evaluates M1–M4 maturity gates across all L5 leaf bundles (`M4` requires independent external sign-off) and verifies `GEN-*` template parity.
