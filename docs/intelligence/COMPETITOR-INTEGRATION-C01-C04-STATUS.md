# C01–C04.2 / C01–C04.4 — production-path hardening
This tranche extends the existing Chantier engine and ACP remote agent path. No second scheduler and no Timon source copied.
- Existing SQLite missions, goal lanes, dependencies, contract checks, review and owner decisions remain authoritative.
- Prevent delayed reviewer acceptance of cancelled/replaced attempts; stop downstream running goals when an owner stops a branch; block orphaned goals on restart; block failed/unfinished verification instead of treating it as success. Do not automatically replay uncertain side effects.
- Wire the previously imported OpenBot JSONL decoder into the existing ACP subprocess transport, with JSON-RPC envelope validation, fail-closed framing, immediate abort/close handling, bounded response storage and per-invocation launcher identity. No new permission granted; existing approval rules preserved.
- New offline guard/transport tests are in server/test/competitor-supervision.test.ts. Run npm run test -w server and npm run typecheck -w server. CI and full integration qualification required.
- Remaining: real multi-agent provider qualification, cross-worker durable fencing (coordinate CM07), Orca worktree/SSH/persistent terminals, OpenBot persistent collaboration, OpenMausBot team/departments delta, companion animation/fur (coordinate avatar PRs), unified UI, load/security and Coolify deployment. Do not treat this commit as completing those features. No live calls, production deployment, or paid dependency.

## Owner integration rule (2026-12-09)
See repository-root AGENTS.md. All competitor-inspired capabilities must extend native SKLUBOT engines and share their authorization, persistence, interfaces, resource controls and private-data boundaries. No competitor app or separate product is installed. This is a requirement for remaining work, not a claim that the outstanding integrations are complete.

## C01–C04.3 — native Git delivery isolation
The existing workboard delivery engine now serializes Git operations per resolved clone in one server process, uses task-specific base refs, rejects direct delivery to base/default branches and checks reservations for remote branches across tasks sharing its database. Existing owner approvals and non-forced push remain authoritative. Four unit tests written. This is not a full Git worktree, SSH or persistent terminal implementation; cross-process clone locking and full end-to-end qualification remain open.
