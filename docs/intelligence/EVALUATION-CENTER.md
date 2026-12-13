# Intelligence Evaluation Center — I01.5 pilot

Le raccordement aux fournisseurs réels et aux moteurs Codex/Claude Code est décrit dans [Real Agent Evaluation](REAL-AGENT-EVALUATION.md). Il ajoute une commande `eval:agent`, six missions contrôlées, une délégation par modèle et des rapports de preuves. Les tests hors ligne vérifient ce raccordement ; aucun score de modèle réel n'est établi dans cette livraison.

Run from the repository root with Node 22:
```sh
node --test scripts/intelligence/benchmark.test.mjs
node scripts/intelligence/benchmark.mjs export > prompts.json
node scripts/intelligence/benchmark.mjs score responses.json
```

The exported prompts exclude expected answers. Responses are a JSON array with one object per case: id, output (raw JSON text), optional error, latencyMs and costUsd. Keep each model/version/configuration in a separate response file. Missing answers count as failures; unknown or duplicate IDs are rejected; unknown telemetry is not silently treated as zero. Compare only identical fixture versions and disclose coverage, repetitions, provider settings and telemetry completeness.

300 synthetic cases = 30 templates x 10 variations. These are introductory text-only decision and instruction fixtures, not 300 distinct real-world tasks. Memory cases provide the facts inside the prompt, computer cases simulate observations, security cases test stated decisions, and the behavior case does not measure live audio. The oracle self-test measures the scorer, never model intelligence. Do not rank production models from this alone.

The operational harness now supplies temporary file operations, persisted fixture memory across fresh conversations, tool receipts, delegated model calls and account/transport integration tests. Next: held-out fixtures, production-memory tests, browser tasks with objective checks, full permission-system evaluation, repeated live provider runs under explicit budget, and audio latency and interruption tests. Keep internal grading keys out of agent context. Do not activate API calls from CI. No claim of Grok Bot parity until comparative evaluations are performed.
