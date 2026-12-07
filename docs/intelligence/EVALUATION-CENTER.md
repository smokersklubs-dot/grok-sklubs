# Intelligence Evaluation Center — I01.5 pilot

Run from the repository root with Node 22:
```sh
node --test scripts/intelligence/benchmark.test.mjs
node scripts/intelligence/benchmark.mjs export > prompts.json
node scripts/intelligence/benchmark.mjs score responses.json
```

The exported prompts exclude expected answers. Responses are a JSON array with one object per case: id, output (raw JSON text), optional error, latencyMs and costUsd. Keep each model/version/configuration in a separate response file. Missing answers count as failures; unknown or duplicate IDs are rejected; unknown telemetry is not silently treated as zero. Compare only identical fixture versions and disclose coverage, repetitions, provider settings and telemetry completeness.

300 synthetic cases = 30 templates x 10 variations. These are introductory text-only decision and instruction fixtures, not 300 distinct real-world tasks. Memory cases provide the facts inside the prompt, computer cases simulate observations, security cases test stated decisions, and the behavior case does not measure live audio. The oracle self-test measures the scorer, never model intelligence. Do not rank production models from this alone.

Next: held-out fixtures, genuine multi-turn memory with persisted sessions, mocked tool receipts, browser tasks with objective checks, permission/tenant integration tests, repeated live provider runs under explicit budget, audio latency and interruption tests. Keep answer keys out of agent context. Do not activate API calls from CI. No claim of Grok Bot parity until comparative evaluations are performed.
