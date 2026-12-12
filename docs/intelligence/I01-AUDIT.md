# I01 — Cognitive audit (2026-12-07)
Baseline: 5fced6f32a316271b1599ef476f7f42afafa351d. Static inspection, not a penetration test or a model benchmark.

This document preserves the initial findings and their merge history. For the cognitive handoff, start with
[CLAUDE-START-HERE.md](CLAUDE-START-HERE.md) and [BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md); the updates below describe
source commit `63575ce07f8e13acdcb8da230af94e961471172c`, read on 2026-12-08, and do not claim new live execution.

## Historical findings at the initial baseline
- llm/index.ts: the initial audit observed the generic OpenAI-compatible provider with sendsEffort=false. This observation alone no longer describes xAI behavior; see the source update below. Per-user provider resolution is present; test cross-tenant access and accounting.
- agent/authorize.ts: deterministic floor, exact retry grants, grounding and consent gates exist. Verify inherited grants, external content, delegated agents, CLI paths and idempotence; do not broaden permissions.
- agent/goalcriteria.ts: evidence is free text and requires owner review; not independent machine evidence.
- agent/endcheck.ts: only partial-looking reports or URLs trigger checks; previously ambiguity defaulted to done, and a healthy URL alone could imply done. First hardening removed those defaults and reported unavailable verification as blocked. Historical merge note (07/12/2026): only the prompt hardening was initially kept; the conservative defaults were set aside after a conflict with the existing L84 test. They were restored later, as described below. Neither state represents a full V2 implementation.
- agent/livecheck.ts: at most three extracted URLs, guarded HTTP GET, not a browser or artifact validator. Preserve the guard; do not expand requests without bounds.
- Memory recall: BM25, optional semantic retrieval, four extra notes / 600 characters. Benchmark before tuning.

## Source update — 2026-12-08

- **Completion checking:** `agent/endcheck.ts` now requires an independent verdict even when deliverable URLs respond successfully. An unavailable or incomplete URL check, a failed reviewer call or an unreadable verdict produces `blocked`. The restoration is recorded in [QUALIFICATION-VALIDATION-2026-12-07.md](QUALIFICATION-VALIDATION-2026-12-07.md). Gate 3 has an implementation and regression coverage for this path; the complete gate remains subject to real tests across all execution paths. `wantsEndCheck` is still selective, and free-text claims are not typed evidence for every criterion.
- **xAI effort and cache:** `llm/xai.ts` maps supported models to `reasoning_effort` and builds a conversation cache identifier. `llm/openai-compat.ts` applies these xAI-specific settings independently of the generic `sendsEffort` flag. `server/test/xai-effort-cache.test.ts` covers the mapping, outgoing xAI request and absence of these parameters for another provider. This is code and contract coverage, not a measured improvement from a live Grok model or a comparison with Grok Bot.
- **Multilingual corrections:** the stored I02 report measures 362/368 deterministic cases. Its English score is 38/41 (92.7%), below the unchanged target of 95% for each language. The historical finding of French/English-only detectors should not be read as the current implementation state; the remaining acceptance gap must also not be hidden.
- **Naming:** I02 in [ROADMAP.md](ROADMAP.md) means multilingual guards. The original ambition “native Grok intelligence” is a separate capability to qualify; the original “Cognitive Engine Pro” ambition extends beyond building the I03 evaluation harness.

## Acceptance gates for subsequent V2 work
1. Validated evidence per criterion, typed artifact references and provenance, with verified/unverified/partial/blocked distinct from execution status.
2. All task paths (API, CLI, routines, delegated agents) evaluated without auto-running unapproved actions.
3. No false success when reviewer times out, returns malformed output, or cannot inspect a private URL. Healthy HTTP alone is insufficient.
4. Bound retries, time, costs and network; preserve approval gates. No automatic replay of ambiguous external writes.
5. Tests for success, partial, missing evidence, malformed verdict, reviewer timeout, private URL, prompt injection, exhaustion and tenant isolation.
6. Compare models on identical fixtures: 300 planned cases, no measured scores yet. Record model/version, latency, cost, tool receipts and outcome. No real API spending until explicitly enabled.

## Status and scope

The original baseline CI observations are historical. Consult CI for the exact proposed commit and keep independent
live tests separate. I01.3/I01.4 remain partial audits; I01.5 now has executable evaluation code and recorded offline
results, while representative live model qualification remains open. This source review establishes neither a main
merge nor a deployment. Native xAI intelligence and product parity remain unmeasured.

## Extension — Real Agent Evaluation

The branch now includes a restricted mission loop connected to the existing model-provider and subscription-engine transports. See [the operating guide](REAL-AGENT-EVALUATION.md) and [the offline validation record](VALIDATION-2026-12-07.md). This establishes an executable route for real-model trials; it does not certify the full application agent loop, production memory or all permission paths. No live model score is claimed.
