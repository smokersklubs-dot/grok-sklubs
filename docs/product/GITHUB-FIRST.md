# Product Master — GitHub First

Owner direction, 2026-12-08: before implementing or strengthening a feature, find the best GitHub projects for reuse. Prefer compatible existing components; otherwise produce an independent clean-room implementation or a precise Claude/Codex handoff. Do not reinvent a working component.

## Required workflow for each PM workstream
1. Inspect the existing SKLUBOT feature and tests before adding dependencies.
2. Research upstream repositories and alternatives; record exact URL, immutable commit/tag, current maintenance evidence, code license, separate asset/data/model licenses, runtime requirements, dependency risks and integration surface.
3. Choose direct reuse, isolated adaptation, independent clean-room implementation, or rejection. Explain the decision and alternatives. Do not assume publicly visible code is open source.
4. For direct reuse, review security and rights before importing; preserve notices, pin versions/lockfiles, avoid full forks when a package or narrow adapter suffices. Do not add production dependencies until qualification.
5. For clean-room work, describe public interfaces, independently observed behaviors, input/output contracts and acceptance tests. Keep restricted source away from the implementation process; document provenance and independent authorship. If source was already studied, disclose that fact and arrange separation rather than calling it clean room automatically.
6. Implement and verify on an isolated branch; do not touch production or merge main without release decision.
7. For blocked or deferred integration, write a Claude/Codex handoff with upstream references, target files, decision, test plan, prerequisites and exact blockers. A note is not an implemented feature.

## Product scope
PM01 product UX; PM02 companion 3D; PM03 voice; PM04 virtual office — deferred: no new 3D office development for now; preserve existing office functionality; PM05 workflow studio; PM06 marketplace; PM07 app builder; PM08 creative studio; PM09 knowledge center; PM10 life assistant; PM11 deep research; PM12 web/mobile/desktop coherence; PM13 end-to-end qualification.

## Non-negotiable boundaries
Preserve the existing product and its companion identity. No copying proprietary UI assets, characters, prompts or code without permission. No SKLUBS business data in shared/collective intelligence or benchmark ingestion; strictly private workspace requires separate explicit authorization. Never expose credentials or sensitive security findings in public repositories. No unapproved paid model calls, cloud spend or production deployment. Distinguish references, installed dependencies, implemented adapters, tests and live results. Do not claim Claude read a note unless confirmed.

This policy applies to Product Master and future feature development, not merely the benchmark laboratory.

## Owner scope decision — 2026-12-08
Proceed with all other Product Master workstreams. Defer the 3D virtual office until the owner explicitly reopens that scope. This does not defer the 3D companions, voice animation, or improvements to existing non-3D collaboration tools. Do not remove the existing office or introduce a 3D office dependency.
