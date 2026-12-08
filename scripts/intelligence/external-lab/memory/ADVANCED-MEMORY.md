# IM-B05 — Advanced Memory & Learning

## Evidence and scope
References: ProsusAI/MemEval, rtuosto/agent-memory-benchmark and MnemosyneOS/mnemosyne-bench at the revisions in ../registry.json. No third-party code or data imported. Declared licenses are not clearance for datasets, dependencies or redistribution. Do not copy upstream scores into SKLUBOT's results.

Native code already implements keyword BM25 (recall.ts), optional provider embeddings (semantic.ts), reciprocal rank fusion, working lessons (workrecall.ts), summaries and memory controls.

## Executable comparison
From repository root after locked npm ci:
```sh
node --import tsx --test server/test/bench-memory-strategies.test.ts server/test/bench-memory-external-lab.test.ts
```
The strategy test uses 126 original fictional notes and six queries. Compare recent-only, native BM25, and native RRF with scripted semantic ranks. Scripted ranks include expected evidence and are deliberately optimistic; do not treat them as measured embedding performance. No network/model calls by the comparison. Record actual measured results only after CI. Recall@4 is micro evidence coverage, MRR is first relevant hit, emptyAccuracy is empty query result, context footprint is characters (not tokens), p95 is illustrative on this tiny corpus. The prior native test separately checks cross-account isolation and usage counts.

## Architecture candidates and priorities
1. Measure native keyword and true semantic search on identical held-out cases using an approved isolated endpoint; record indexing/query/reader/judge cost separately. Never silently send data to a new provider.
2. Entity-scoped atomic facts inspired by PropMem: preserve source provenance, confidence, effective dates, corrections and uncertainty; benchmark against current notes before changing persistence.
3. Temporal graph inspired by Graphiti: test contradictory updates and cross-session links; no new graph dependency until gains justify complexity.
4. Procedural learning: retain verified lessons and failures separately from user facts; never promote retrieved text into trusted instructions.
5. Compression and forgetting: preserve relevant evidence, respect deletion, consent and scope; test restart, export and deletion with isolated fixtures.
6. Implement external adapter contracts only after review. Keep benchmark process outside production. AMB transport API requires a separately reviewed authentication and isolation boundary; Mnemosyne add/search/reset must use per-run state. MemEval comparison must fix reader, embeddings, grading and dataset across systems.

## Privacy and release gates
Never collect, index, ingest, transmit or share SKLUBS business data in this lab or collective memory. Synthetic cases only by default. Keep each account/bot isolated, with explicit separate authorization for any private workspace. No paid calls, no production changes, no automatic approval of a benchmark adapter. Preserve regression floors. Report unknown costs and errors honestly. Require real held-out evaluations and independent review before changing the commercial memory engine.

Status: native comparative tests authored, execution pending; external benchmark adapters not yet installed or connected.
