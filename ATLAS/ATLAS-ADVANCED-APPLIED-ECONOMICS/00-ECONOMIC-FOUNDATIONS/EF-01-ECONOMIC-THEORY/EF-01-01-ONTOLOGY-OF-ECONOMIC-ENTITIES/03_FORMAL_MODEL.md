# EF-01-01-ONTOLOGY-OF-ECONOMIC-ENTITIES — Formal Model

## 1. BFO / 4D Partitioning
Every modeled economic object $e \in \mathcal{E}$ maps to tuple:
$$e = \langle \text{existence\_mode}, \text{epistemic\_status}, \tau_4, \mathcal{G}_{\text{cf}}, \mathcal{I}_{\text{inst}} \rangle$$
where $\tau_4 = (decision\_t, observation\_t, publication\_t, effective\_t)$ enforces strict ex-ante measurability:
$$observation\_t \le publication\_t \le decision\_t.$$

## 2. Non-Conflation Invariants
1. **Fact vs Hypothesis**: `OBSERVED_FACT` and `MEASURED_VINTAGE` entities are immutable under vintage IDs; `ESTIMATED_POSTERIOR` and `COUNTERFACTUAL_SYNTHETIC` entities require explicit model provenance and counterfactual SCM graph identifiers.
2. **Institutional Mapping**: Cross-venue instruments (`EXNESS`, `BINANCE`, `IBKR`, `OANDA`) normalize cashflows into double-entry AUFLCGE ledgers without altering underlying `observation_t` or `publication_t`.
3. **Capital Authority**: No ontological state transition confers capital execution authority outside Risk Guardian single-use ECDSA grants.
