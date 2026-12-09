# Creative Studio — AI continuation entry point (CS01–CS04)

Read this file first when resuming Creative Studio work with Claude Code, Codex, DeepSeek Harness, OpenCode or another coding agent. Repository: smokersklubs-dot/grok-sklubs. Scope: Creative Studio only. This is a handoff, not authority to change other branches, deploy, or spend money.

## Source of truth
Use the latest verified head of PR #144 (feature/cs03-unified-motion-production), not main or an old local checkout. Fetch current remote refs and inspect the stacked PR bases before starting. Never overwrite another agent's work or force-push. Check current status and worktree before editing. The following links are historical checkpoints, not a claim that the latest head is green.

| PR | Purpose | Evidence |
| --- | --- | --- |
| #138 | CS02 quality and highlights | 43d0d6e; run 48357742260 |
| #139 | CS03.1 native compositions | 831a5ce; run 48361308506 |
| #140 | CS03.2 motion pack | 67409b7; run 48363091506 |
| #141 | CS03.3–4 interchange and worker | 69030bb; run 48373296774 |
| #144 | CS03.5 unified production | 642e7d0; run 48381308924 all dedicated jobs succeeded |
| #118 | CM07 central compute | separate branch; do not assume production integration |

## Read in order
- [Creative Studio integration CS01](CREATIVE-STUDIO-INTEGRATION-CS01.md)
- [CS02 advanced editing](CS02-ADVANCED-EDITING.md)
- [CS02 audio finishing](CS02-AUDIO-FINISHING.md)
- [CS02 local video editing](CS02-LOCAL-VIDEO-EDITING.md)
- [CS02 quality and highlights](CS02-QUALITY-AND-HIGHLIGHTS.md)
- [CS03.1 compositions](CS03-MOTION-COMPOSITIONS.md)
- [CS03.2 interchange](CS03-MOTION-INTERCHANGE.md)
- [CS03.5 closure and CS04 plan](CS03-UNIFIED-PRODUCTION-CLOSURE.md)

## Architecture invariants
One Creative Studio interface, one editable versioned native timeline, one private project library, one export queue and MP4 pipeline. No duplicate renderer for effects, separate OpenMotion studio, extra database, duplicate Guardian or shadow project format. Use existing tools and native validators. Keep native preview and export in sync; preserve undo, ownership and existing brand colors. Motion Canvas is an optional compatible transparent-frame provider only, HyperFrames the existing typed overlay stage. OpenMotion interchange is a restricted brief/time-table adapter, not its full runtime or executable project import. Use no paid APIs or external generation unless explicitly authorized; no private SKLUBS data may enter shared memory, scanner or collective indexes.

## Code map
- server/src/studiolayers.ts, studioeffects.ts: native validation and effect registry.
- server/src/studio-motion-pack.ts, studio-motion-document.ts, studio-motion-sequence.ts: import and composition.
- server/src/studio-motion-production.ts, studio-motion-worker.ts: compatible routing and trusted worker bundle.
- server/src/studiobottools.ts: existing agent tools; extend rather than duplicate.
- server/src/studiomp4.ts and studioqueue.ts: export route and queue.
- web/src/lib/studioLayers.ts, studioEffects.ts, studioStory.ts: shared drawing and compositing.
- server/templates/motion-canvas/: local worker and qualification.
- server/templates/moneyprinter/: production rendering and native video pipeline.
- .github/workflows/cs03-motion.yml: mandatory motion qualification.
- Dockerfile.production and docker/desktop/Dockerfile: server and desktop runtime.

## First task: qualify the latest exact commit
At 10372d9, run 48381817503: motion and HyperFrames passed; Motion Canvas HD/UHD alpha and both real Full HD H.264/AAC MP4 paths passed, but parent cancellation left partial staging. Log job 148581568556. Corrective commit 6fb07b3 installs Python signal handling to unwind through cleanup; unqualified until the new run passes. Do not waive assertions. Inspect current run, logs, artifacts and current head. Test actual cancellation after frames begin, then verify no published or partial frame output. Real Docker cancellation and crash recovery remain separate checks. No full 4K MP4 claim: only UHD worker frames are proven.

Run from repository root with Node 22 and appropriate local runtime:
- npm ci --no-audit --no-fund
- cd server && npx --no-install tsx --test test/studio-motion-sequence.test.ts test/studio-motion-pack.test.ts test/studio-motion-document.test.ts test/studio-motion-production.test.ts
- cd server (from repository root) && npx --no-install tsx --test test/studio-workflows.test.ts
- use the existing CS03 workflow for real render/MP4/cancellation qualification; do not replace with mocks.
- inspect general CI, Android, Docker image build, dependency lock and host admission. Keep Motion Canvas opt-in until deployment qualifies.

## Pending cross-branch integration
CM07 PR #118's central reservation transport admits blender-cpu/godot-linux only. Extend the existing central authority and broker for explicit motion capabilities, appropriate budget, acquire/renew/release, cancellation proof and watchdog recovery. No duplicate implementation or fake lease. Reconcile actual host/Contabo wiring and qualify independently; do not activate unqualified engines. No main merge or deployment has been done in this handoff. Preserve native fallback and disable STUDIO_MOTION_CANVAS for rollback.

## CS04 execution order
CS04.1 audit current effects and implement missing typed parameterized effects in existing registry and shared renderer. CS04.2 deterministic procedural particles. CS04.3 bounded GPU shaders with CPU fallback. CS04.4 color and LUTs. CS04.5 masks/tracking. CS04.6 transitions/deformations. CS04.7 reusable presets. CS04.8 agent control through existing tools. CS04.9 actual preview/export, privacy, cancellation and resource qualification. Start a child branch from the latest qualified CS03 base; identify overlapping changes by other agents first. Do not declare CS03 production-complete while gates remain open.

## Mandatory report for each AI handoff
Record exact branch, base, commit SHA, changed files, commands actually executed, pass/fail/skip results, workflow and artifact URLs, remaining risks, next actionable task and deployment state. Distinguish coded, tested, merged, deployed and measured in production. Update this document or a linked successor and PR body. Do not publish secrets, private media or personal data. Do not promise future work outside an actual scheduled task.
