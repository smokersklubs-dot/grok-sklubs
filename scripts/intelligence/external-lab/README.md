# External benchmark lab — CF02-C.4

The 15 repositories are registered at immutable Git commit IDs in registry.json. No third-party code or data is vendored; declared code licenses are metadata, not legal clearance. Dataset and dependency licenses need separate review. BrowserGym's declared license is unresolved. The curated awesome list is a reference, not a runner.

## Current deliverables
- Offline registry validator and test: node --test scripts/intelligence/external-lab/registry.test.mjs
- Model-only Promptfoo configuration with four synthetic checks: promptfooconfig.yaml. Review the pinned upstream configuration schema and install a vetted, locked version in a separate lab before running. The config requires BENCH_MODEL, BENCH_BASE_URL and BENCH_API_KEY. Never point it at production or use real customer data. Set provider budget and concurrency 1; disable sharing and telemetry per upstream documentation. No paid calls are executed by this delivery.
- Keep the existing SKLUBOT agent-evaluation.mjs runner and evidence verifier as the native agent baseline. A direct model check does not exercise SKLUBOT memory or tools.

## Claude / Codex integration queue
1. Validate Promptfoo schema and run a synthetic local-provider smoke test. Compare model-only versus native SKLUBOT with identical prompts.
2. Harbor + Terminal-Bench: create an explicit SKLUBOT adapter, isolated container per task; verify completion using external task checks.
3. LongMemEval V1/V2, MemEval, agent-memory-benchmark and mnemosyne-bench: implement scoped synthetic memory import/search/reset adapter. Check dataset license before downloading.
4. BrowserGym and OSWorld/V2: separate disposable browser/desktop environments and offline fixtures.
5. Inspect AI and tau2-bench: normalize multi-turn action traces and task checks.
6. AgentDojo: synthetic adversarial fixtures only; no live accounts, external writes or secrets.
7. Import normalized reports through the existing evaluation report contract only after provenance, costs, native receipts and comparability checks pass. Never invent missing fields.

For every campaign record source SHA, upstream SHA, dataset revision, provider/model, conditions, latency, success, failures, cost coverage and limits. Keep actual reports outside Git unless sanitized. No business data or collective-memory ingestion. Start with one task per adapter; expand after review. Do not alter production dependencies or merge this lab before validation.

## Status
Registry and initial config authored; external installers, adapters, dataset rights and live executions not yet verified.
