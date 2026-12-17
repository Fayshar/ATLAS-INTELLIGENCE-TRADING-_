# ATLAS — Advanced Applied Economics Specification (`ATLAS-ADVANCED-APPLIED-ECONOMICS`)

Living machine-checkable specification governing the Applied Economics ontology, point-in-time bitemporal data infrastructure, causal econometrics, reproducibility envelopes, multi-tenant risk governance, and execution semantics of ATLAS.

## Architecture Topology
- **16 L1 Domains (`00..15`)**: Charter (`_DOMAIN_CHARTER.yaml`), Boundary contracts (`_DOMAIN_BOUNDARIES.yaml`), and canonical L2 module manifests (`_L2_MODULES.yaml`).
- **207 L2 Modules**: Indexed in `META/MASTER_INDEX.json` and `META/MASTER_INDEX.yaml`.
- **Canonical Reference L5 Leaf Bundle**: `00-ECONOMIC-FOUNDATIONS/EF-01-ECONOMIC-THEORY/EF-01-01-ONTOLOGY-OF-ECONOMIC-ENTITIES/` (7-file bundle passing Maturity Gates `M1..M4` with independent external sign-off).
- **ADRs `001..007`**: Architectural Decision Records in `META/ADRS/`.
- **BFO / 4D Causal Ontology**: Every entity declares `existence_mode`, `epistemic_status`, quad-temporal coordinates `{ decision_t, observation_t, publication_t, effective_t }`, `counterfactual_grounding`, and `institution_interpretation`.

## CLI Validation Suite (`/bin/`)
- `./bin/atlas-lint` (`LINT-01..06`) — Structural completeness, domain charters/boundaries, L2 counts, ADRs, leaf 7-file checks.
- `./bin/atlas-xref` (`XREF-01..05`) — DAG acyclicity, domain boundary parity, ontology/glossary resolution, orphan detection.
- `./bin/atlas-schema` (`SCHM-01..06`) — BFO/4D ontology, PIT bitemporal (`08-DI-04`), Schema Registry + Semver (`08-DI-07`), Offline===Online parity (`08-DI-11`), Reproducibility (`09-MR-06`), Multi-Tenancy (`12-CC-05`/`14-SG-03`), M1–M4 gates.
- `./bin/atlas-gen` (`GEN-01..04`) — Deterministic scaffolding & manifest checksum/index generation from `META/TOOLING/templates/leaf-7file/`.
- `./bin/atlas-validate run` (`VAL-01..04`) — Unified end-to-end validation gate (`npm run validate:spec`).
