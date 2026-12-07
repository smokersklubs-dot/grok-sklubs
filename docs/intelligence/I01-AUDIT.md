# I01 — Cognitive audit (2026-12-07)
Baseline: 5fced6f32a316271b1599ef476f7f42afafa351d. Static inspection, not a penetration test or a model benchmark.

## Findings
- llm/index.ts: xAI uses the generic OpenAI-compatible provider with sendsEffort=false; qualify model-specific capabilities against official API docs before enabling native options. Per-user provider resolution is present; test cross-tenant access and accounting.
- agent/authorize.ts: deterministic floor, exact retry grants, grounding and consent gates exist. Verify inherited grants, external content, delegated agents, CLI paths and idempotence; do not broaden permissions.
- agent/goalcriteria.ts: evidence is free text and requires owner review; not independent machine evidence.
- agent/endcheck.ts: only partial-looking reports or URLs trigger checks; previously ambiguity defaulted to done, and a healthy URL alone could imply done. First hardening removes those defaults and reports unavailable verification as blocked. This is not a full V2 implementation. Merge note (07/12/2026): only the prompt hardening was kept; the fail-closed defaults were set aside because they break the existing L84 test and would post warning lines in routine chats. Gate 3 below stays open for the owner to decide.
- agent/livecheck.ts: at most three extracted URLs, guarded HTTP GET, not a browser or artifact validator. Preserve the guard; do not expand requests without bounds.
- Memory recall: BM25, optional semantic retrieval, four extra notes / 600 characters. Benchmark before tuning.

## Acceptance gates for subsequent V2 work
1. Validated evidence per criterion, typed artifact references and provenance, with verified/unverified/partial/blocked distinct from execution status.
2. All task paths (API, CLI, routines, delegated agents) evaluated without auto-running unapproved actions.
3. No false success when reviewer times out, returns malformed output, or cannot inspect a private URL. Healthy HTTP alone is insufficient.
4. Bound retries, time, costs and network; preserve approval gates. No automatic replay of ambiguous external writes.
5. Tests for success, partial, missing evidence, malformed verdict, reviewer timeout, private URL, prompt injection, exhaustion and tenant isolation.
6. Compare models on identical fixtures: 300 planned cases, no measured scores yet. Record model/version, latency, cost, tool receipts and outcome. No real API spending until explicitly enabled.

## Status
Existing baseline CI server/mobile steps were observed passing; branch CI and independent live tests must be checked separately. No production deployment or main merge. I01.3/I01.4 partial static inspection; I01.5 and native xAI qualification remain open.

## Extension — Real Agent Evaluation

The branch now includes a restricted mission loop connected to the existing model-provider and subscription-engine transports. See [the operating guide](REAL-AGENT-EVALUATION.md) and [the offline validation record](VALIDATION-2026-12-07.md). This establishes an executable route for real-model trials; it does not certify the full application agent loop, production memory or all permission paths. No live model score is claimed.
