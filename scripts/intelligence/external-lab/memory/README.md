# IM-B04 — Memory Intelligence Master

Pinned upstream references and declared code licenses are in ../registry.json. Official datasets and their licenses have not been imported or approved. This lab uses only original fictional records; never ingest SKLUBS business data, customer data or collective-memory content.

## Native smoke qualification
Run from the repository root with its locked dependencies installed:
```sh
node --import tsx --test server/test/bench-memory-external-lab.test.ts
```
This measures native rankNotes/searchNotes retrieval, not answer generation or automatic memory learning. It reports recall@4, reciprocal rank and correct empty retrieval, with independent assertions for archival exclusion, contested evidence, cross-account isolation and unchanged model usage. No scores are claimed until execution succeeds.

## V1 connector contract
Validate bounded input with question_id, question_type, question, question_date, haystack_session_ids, haystack_dates and haystack_sessions. Strip gold answer, answer_session_ids and has_answer before ingestion. Replay sessions chronologically into a fresh isolated bot using the ordinary conversation/memory lifecycle; do not inject extracted gold facts. Record hypotheses separately in JSONL with question_id and hypothesis. Grade independently after generation. Start with one licensed case and explicit budget; do not use the official paid judge automatically.

## V2 connector contract
At the pinned upstream interface implement a registered Memory backend with insert(trajectory) and query(query, query_image=None). Return bounded text/image evidence items, never question IDs, answer labels or evaluator metadata. Use a disposable per-run store, keep screenshots local and check all paths. Measure insertion and query latency separately, evidence accuracy, context size and cost coverage. A text-only backend must declare that limitation. Compare to no-retrieval and identical reader settings. Do not claim leaderboard comparability until official data, reader, judge and protocol are reproduced.

## Next acceptance gates
- Verify dataset and dependency licenses and pin dataset revisions separately.
- Exercise real memory creation, chronological updates, conflicting notes, multi-session continuity and restart persistence.
- Compare keyword versus semantic retrieval on identical held-out cases; do not weaken existing regression floors.
- Check privacy and explicit owner authorization before any shared-memory feature.
- Store sanitized provenance and reports; unknown usage/cost remains unknown.
- Run a real model only in an authorized isolated environment with approved endpoints and limits.

Harbor remains a separate outstanding qualification. No production changes or automatic live calls.
