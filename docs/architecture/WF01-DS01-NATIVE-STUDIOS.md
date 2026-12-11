# WF01 + DS01 — Native Workflow & Design Studio | 2026-12-09

## Scope and evidence
Inspection of main confirmed:
- server/src/automations.ts: owner-scoped triggers, chained routines, execution modes and existing business rules.
- server/src/scheduler.ts: cron/once/watch trigger scheduling and quota/paused checks.
- server/src/flows.ts: browser replay, per-step evidence and per-run human approvals.
- server/src/brandkit.ts: persisted brand palette, fonts, contrast/accessibility.
- server/src/artifact-design.ts: existing licensed Atelier Zero / OpenDesign assets.

Existing concurrent work: #111, #113–#123, #124, #125–#127; particularly the visual editor (WD02) and Creative Studio branches. Do not copy or replace them. Rebase/cherry-pick selectively after owner review.

## Deliverables in this branch
- WF01 phase A: pure draft-only graph contract and validator in server/src/workflow-draft.ts.
- Validation tests in server/test/workflow-draft.test.ts.
- No new DB tables, HTTP routes, deployment, external integrations, agent privileges or background workers.
- Draft status cannot directly activate external actions. Caller must derive ownerId from authenticated session.

## Reuse matrix
| Capability | Existing source | Decision |
|---|---|---|
| Scheduled and event triggers | scheduler.ts, automations.ts | Extend via adapter, no rewrite |
| Recorded browser automation | flows.ts | Reuse with per-run approval |
| Jobs and mission board | workboard.ts | Integrate status later |
| Connector registry | connectors.ts, apiconnectors.ts | Existing authorization paths only |
| Brand identity | brandkit.ts | Reuse |
| Creative artifacts | artifact-design.ts | Preserve upstream notices |
| Native canvas and motion layers | WD02 PR stack | Coordinate before touching |
| Visual node editor | xyflow/xyflow MIT | Evaluate @xyflow/react, do not add dependency until integration |
| Third-party workflow engine | n8n Sustainable Use License | Reference only; commercial embedding not approved |
| Social scheduling | Postiz AGPL-3.0 | API adapter evaluation; no copying proprietary implementation |
| Open Design | nexu-io/open-design Apache-2.0 | Selective per-file audit, not bulk incorporation |

## DS01 — detailed source audit required before copying
1. Pin exact OpenDesign commit SHA; inventory DESIGN.md, components, templates, skills, imported design assets and lockfiles.
2. Build per-file provenance and SPDX matrix. Root Apache-2.0 does not automatically clear every bundled asset or dependency.
3. Compare with WD02/brandkit/artifact-design; list collisions and pick selective modules.
4. Preserve license/notice headers and original attribution. No paid models or APIs enabled without explicit approval.
5. Produce original native UI composition, editable canvas, layer controls, asset access policy and export contracts.
6. Confirm the app is tenant-isolated and does not index SKLUBS private data into the Deep Scanner or collective memory.

## WF01 next implementation gates
1. Persist drafts in owner-scoped storage (transactional CRUD, optimistic versioning, audit).
2. Extend schema validation with typed node settings, bounded loops, edge conditions, secret references and template version migration.
3. Provide a dry-run planner first. No connector write, publishing, sending, payment or filesystem mutation in preview.
4. Build a resumable execution state machine with outbox/idempotency keys, lease, retry policy and cancel handling.
5. Require explicit human approval for any externally consequential step; approval tied to exact run + node + payload hash.
6. Add trace/run history, tenancy tests, restart tests and load tests.
7. Integrate React Flow editor only after engine gates pass, then wire navigation and agent-generated drafts.

## Qualification
Tests are written but not executed by this connector. Required commands:
`cd server && npm run typecheck && npm test -- --test-name-pattern=WF01`
Check actual test runner argument handling; if pattern forwarding is unsupported, use `npx tsx --test test/workflow-draft.test.ts`.
Do not merge or deploy until CI and regression checks pass.


## WF01.2 — persistent draft store (added in this tranche)
- `server/src/workflow-draft-store.ts` defines `createWorkflowDraftStore(database)`, explicitly initialized to avoid touching production tables on import.
- SQLite persisted draft records are keyed by both `owner_id` and `id`; per-draft revision history is transactionally recorded and cascade-deleted.
- Optimistic concurrency rejects outdated revisions (409), cross-owner reads are not disclosed, draft schema refuses status `active`.
- At most 100 drafts per owner, 30 retained history versions per draft, and 64 KiB JSON per workflow.
- Public HTTP routes and real execution have NOT been connected; no automatic enablement, publishing or server deployment.
- Tests: `server/test/workflow-draft-store.test.ts` (7 new cases; persistence after restart, tenant isolation, optimistic concurrency, invalid activation and cycles, deleted history, size limit, create/list/read).
- Existing `server/test/workflow-draft.test.ts` contains 7 draft-validation tests.
- Total new tests written across WF01: 14. They are **not reported as passing** until executed.

### Execution to verify
```bash
cd server
npx tsx --test test/workflow-draft.test.ts test/workflow-draft-store.test.ts
npm run typecheck
npm test
```

### Next gate WF01.3
Add an isolated, pure dry-run planner that produces ordered steps, approval checkpoints, and a trace without running external actions. It must not import or invoke outbound connectors, shell, browser, model endpoints or automations. Only then assess controlled executor wiring behind explicit authenticated approval and per-tenant quotas.


## WF01 — structural parallel preview (2026-12-09)
The existing authenticated preview route now returns structural dependency waves and a wave index per step, computed from the validated DAG. The native WorkflowStudio renders the groups and explicitly says no condition, execution or machine availability is evaluated. Joins wait structurally for all parents; duplicated parent references are deduplicated in the preview. No executor, model call, external action or new grant. Two regression cases added; full typecheck and browser CI pending. See [functional clean-room specification](../cleanroom/08-n8n-workflow-studio.md). Do not confuse the existing linear draft UI with a free graph editor or these waves with a real parallel scheduler.


## WF01 — editable branching connections
Native WorkflowStudio now permits choosing the parent of a newly added block, adding a dependency between existing nodes, and removing an edge only when the graph remains reachable and acyclic. The shared pure validator is reused by UI editing and server storage. A saved revision is still authoritative. Dirty drafts cannot be switched silently; explicit discard is available. Requests carry expected account and the editor remounts on account changes; previews reject stale revision. Two new connection regression tests written; not executed in this intervention. This is a keyboard/touch-compatible connection editor, not drag-and-drop or a full free canvas. No node executes, no paid dependencies, no n8n code. Browser/typecheck and consolidation remain pending.


## WF01 — draggable native draft canvas
WorkflowCanvas is mounted in the existing WorkflowStudio editor. It renders actual draft nodes and directed dependency edges, selects the existing connection source, supports pointer/touch drag and keyboard arrows, and stores optional integer positions in the same versioned draft JSON (0–4000 per coordinate). Missing positions use deterministic defaults; prior version 1 drafts remain valid. No new DB, scheduler or external library. Save/discard and existing account/revision controls remain authoritative; a pointer cancellation does not commit a position. Two position regression tests written; execution and UI build/browser tests pending. This is a scrollable first canvas, not a fully qualified infinite editor, zoom/minimap, drag-to-connect or live-avatar execution. Nodes are type-labelled draft blocks, not running agents. Next: test actual UI, configure agent identity and render real native avatars, then finish graphical editing and durable execution. No deployment or paid calls.


## WF01.5 — native agent identity and live avatar binding
Optional agentId is persisted on agent draft nodes only. The existing authenticated draft API lists eligible owner agents (not shared, hidden, child, private or list-hidden), and validates references on create/update/preview. Unavailable saved references can be removed or replaced; there is no execution permission or model call. The native canvas reuses BotAvatar and store state, displays the configured model reference or default-model label, and clearly distinguishes general bot activity from workflow execution. No new avatar engine, n8n code, database or paid dependency. Two pure assignment tests written, not executed here; authenticated route integration, revocation during execution (future), browser/React build and full CI remain unqualified. Roster is refreshed on mount/revision, not real-time private-policy changes; server rechecks at save/preview. No live workflow events, no 3D master integration or deployment claimed.


## WF03.1 — native execution proposal bridge
The existing Workflow Studio can prepare a native Chantier proposal for a saved revision with 1–20 eligible assigned agent nodes, a manual structural trigger, no node settings, and at most 100 edges. Unsupported nodes/settings are rejected, not silently dropped. Native task dependencies and assignments are translated, but outputs, artifact names, checks and scope remain deliberately incomplete for owner review in the existing Chantier overlay. No model call, enqueue, approval or external action occurs during conversion. The authenticated endpoint uses revision CAS, an owner-scoped durable link and a transaction; repeated requests for the same revision return the same project, missing projects are not recreated. Link table follows existing module-level schema convention; migration/backup and account deletion integration require qualification. Two pure adapter tests written, not executed here. This is not a running workflow engine: native approval and dispatch guards, private policy revalidation at dispatch, CM07, exact node/attempt events, result transfer and remaining workflow kinds must be consolidated and qualified before live execution. A generated proposal is editable in Chantier and not an immutable runtime representation of the original workflow. No paid dependency, no merge or deployment.


## WF03.2 / WF10 — native task state projection
Read-only authenticated GET /workflow-drafts/:id/runtime?revision=... uses the durable proposal link and current draft fingerprint. It projects only task states and attempt counts from the existing Chantier tables, refuses unavailable/private agents and structural drift (task keys, assignments, dependency pairs, integration flags), and distinguishes missing records from success. Native contracts can still be edited; this does not prove equivalence of all instructions or outputs. Canvas displays real observed task state, with bounded five-second polling while visible and clean revision/account cancellation. No invented transfer animation; dependency edges are not file transfer receipts. Two pure projection tests written, not executed here; route, build, browser, restart and native dispatch integration remain unqualified. No automatic execution, external action or new scheduler; no deployment. Next: qualify native approval/dispatch and copyInputs with exact transfer receipts, durable attempt/event IDs, CM07 and private-policy revocation, then condition/data nodes and live event animation.
