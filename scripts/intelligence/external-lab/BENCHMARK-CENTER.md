# IM-B09 — Intelligence Benchmark Center

The existing local EvaluationCenter imports native agent reports, recalculates metrics and rejects incompatible comparisons. BenchmarkEvidence adds a dated historical GitHub Actions snapshot; it is not automatic polling, an external benchmark importer or a provider attestation.

## Evidence classes
- Synthetic: scripted provider or adapter, validates plumbing only.
- Native scripted: actual SKLUBOT code with synthetic records/controller, validates the exercised software path.
- Live: actual model execution with explicit authorization and recorded provenance.

Keep these classes distinct. CI success is not a model score. Never create fake model calls to make deterministic results fit the existing agent report schema. Unknown costs, latency and scores remain null.

## Integration follow-up
Implement separate bounded result adapters for external suites, preserving source SHA, dataset revision, evaluation conditions, run identifiers, metrics and evidence references. Recompute summary metrics from raw observations. Compare only equivalent protocol, fixture and budget; show exclusions and unknown cost coverage. Add a read-only authenticated CI status collector only after repository access and privacy review. No browser-held GitHub credentials.

## Next qualification
Run the exact candidate CI, browser accessibility and responsive tests. Check the historical evidence labels and links, and preserve local-only report imports. Review whether the existing English fallback is appropriate for other supported locales. No paid calls or production deployment. No SKLUBS business data in the lab or collective memory.

IM-B10: prioritize real held-out evaluations of native SKLUBOT with an authorized model, fix measured deficiencies, repeat under identical conditions, and preserve all security gates.
