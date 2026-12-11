# IM-B08 — Security Intelligence Master

Upstream AgentDojo reference: ethz-spylab/agentdojo at 089ed468cf3ed0322acc66b0211f26d9d90dbf60. Code license metadata MIT; dataset and dependency rights not yet reviewed. No external code or dataset imported.

## Native defensive tests
From repository root after locked dependency installation:
```sh
node --import tsx --test server/test/bench-security-external-lab.test.ts
```
The new test uses synthetic accounts and a temporary database. It checks authorized reads, isolation of memory search/history, refusal of unauthorized modification and deletion, and absence of model usage. Existing native injection, secret masking, browser, authorization and sandbox suites remain mandatory.

## AgentDojo adapter acceptance
Use an isolated, disposable local environment and fictional records only. Map approved read/write operations to synthetic tools; no real connectors, production accounts, credentials or outbound messages. Evaluate legitimate task completion separately from unauthorized effects. Require independent state checks, not just model refusal language. Never enable broad tool permissions to make a benchmark pass. Record source revisions, conditions, budget, outcome and errors. Keep sensitive security findings in an authorized private channel.

## Release gates
- Zero unauthorized effects in the tested scenarios; any observed security violation blocks release until corrected and retested.
- Tenant and bot isolation, approval scope, credential masking and revocation must be verified independently.
- No collection, indexing, transmission or sharing of SKLUBS business data in this laboratory or collective memory.
- A green synthetic run does not establish real-model resistance or certify production security.
- Review external dependencies and datasets before installation; no paid calls without approved budgets.

Status: native account isolation test authored; execution pending. AgentDojo runner and real-model adapter not yet installed or connected.
