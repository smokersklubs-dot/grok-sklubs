# Ollobu — native Terminal Engine · 2026-12-22

## Scope and evidence

Base: `39c440334d63fedac1ebbe4ba3c57cef6827b915` (main, PR #375). Original work against Ollobu's own code; no REX installation, source extraction, proprietary code or UI replication.

The project already provides a tmux-backed Linux PTY, SQLite operation fencing/launch binding, authorized SSH profiles, sanitized xterm snapshot rendering and WebSocket transport. Correction after deeper trace: native terminal HTTP routes were already mounted indirectly by registerComputerJobRoutes; they were not absent. Consolidate the existing registration through registerNativeTerminalRoutes, not a second registration. Developer Studio routes were not mounted at this base. The Coolify production compose also did not forward the explicit native terminal opt-in, limits or SSH allowlist.

This candidate restores:
- authenticated owner-only list/create/capture/input/close plus operator-authorized SSH launch and profile discovery; existing origin, email, ownership, hosted, shell and personal container protections remain;
- existing Developer Studio status and ZIP export route mounting;
- production compose forwarding of terminal settings with feature gate OFF by default (no automatic host access);
- per-WebSocket capture/input serialization and immediate observation after confirmed input, without command replay;
- bounded observation-only reconnection, including initial empty snapshot; rediscovery after UI reload and no additional HTTP capture after a live input. HTTP actions suspend this view’s live observations and wait on read-only status, never retry a mutation;
- one bounded existing-machine reservation for confirmed authorized sessions, independent from the viewing browser. An observation-only watcher rechecks persisted live session bindings after server restart and every 45 seconds. Explicit computer stop, observed last-session exit or expiry releases the reservation. No new computer allocation or command replay; operator can disable retention with SKLUBOT_TERMINAL_KEEP_AWAKE=0.
- explicit owner launch of installed Claude Code, Codex or OpenCode CLI, in the existing personal sandbox, fixed executable allowlist and no unattended login, installation or provider call;
- read-only owner view of the existing companion background jobs and bounded log tail, no wake, notification acknowledgement or job replay. Native job stop is unchanged.

No replacement scheduler, database or terminal daemon, no paid dependency, no edits to an active machine, no migration changes.

## Deployment prerequisites / procedure

Preprod compose intentionally has MAX_DESKTOPS=0 and no Docker proxy. Do not mount the production Docker socket/networks/desktop storage into it. Qualify on a separate disposable Docker daemon/server with its own data volumes, bot network and test account. Build the existing `sklubot-desktop` image and use the application's existing filtered Docker adapter. Do not expose a Docker socket to browsers or bots.

After full CI + true isolated end-to-end Docker validation, an authorized operator can configure `SKLUBOT_NATIVE_TERMINAL=1` on a private self-hosted installation with COMPUTER=linux, individual agent computer, shell available and hosted mode off. Optional limit/lifetime default to 4/3600. SSH remains explicit operator allowlist with scoped key and pinned host key inside that bot's sandbox, not remote admin or a public endpoint. A running container is required. Terminals can keep their existing computer awake within the configured session timeout, independent of the browser (SKLUBOT_TERMINAL_KEEP_AWAKE=1, default for an enabled private terminal). Current capacity remains enforced: when all machines are held, other computers may wait. The read-only watcher observes a voluntarily exited shell and releases the slot; if Docker or the operation fence is unavailable the bounded reservation expires without replay. On process restart the watcher reconstructs reservations only for still-running containers and valid persisted launch records; this is not yet a tested daemon-restart guarantee. No terminal survives a container stop/reboot. No automatic replay, no automatic unlock of uncertain mutating operations.

On successful redeploy check /api/health commit, sign in with a test owner, create two sessions in the same agent container, send a harmless printf and explicit Enter, verify exact output and isolation, disconnect/reopen the UI, confirm the same sessions, test another user's 404, close explicitly, verify no leftover sessions. Roll back by setting gate to 0 and redeploying the prior validated commit; do not delete data.

## Qualification

Locally executed with Node 24 (native TS stripping / transpilation of existing test sources): 24 passing tests including two new launcher tests, two new retention tests, two new stream gate tests, one new client reconnect test and existing protocol, registry, display, confirmation, inventory and wire tests. Full repo dependency install/build/typecheck and Docker tests could not run in this tool environment (Git clone blocked by TLS, no Docker/tmux). Added HTTP route regression tests and real owner API + tmux Docker integration test (including periodic voluntary-exit observation and real companion background-job log and stop) for CI. The CLI launcher tests verify allowed commands and rejection of injection; they do not invoke external providers. Do not count them as executed before seeing actual results.

## Further TERM gates

- TERM-01/02: API recovery and Linux PTY route integration as above; full Docker and CI evidence pending.
- TERM-03: Windows ConPTY from the paired/consented desktop Relay, native packaging and Windows tests remain.
- TERM-04/05: multiple tmux sessions exist; bounded reservation while the app is closed is coded and unit-tested, actual Docker evidence pending. Recovery observations after server process restart are coded; actual restart tests, machine reboot, multiplexed views and interactive full-screen input remain.
- TERM-06: allowlisted SSH path exists; live remote tests remain.
- TERM-07/08: existing approval-gated shell_run/job_output/job_stop remains the companion execution lane; owner read-only job log UI and fixed interactive CLI launcher are coded. Real CLI authentication, provider interoperability, and approved cross-lane session grants remain unqualified.
- TERM-09/10: web reconnect candidate; physical iOS/Android, desktop and server/host restart qualification remain.
- TERM-11/12: existing ownership/security gates retained; full threat/isolation/load/live tests and actual deployment still required.

Windows remains the existing consent-based Relay command path, not an interactive ConPTY; do not bypass device permissions. No real device, Docker or provider credentials were used for this candidate.

Do not claim commercial readiness from this candidate. See the repository's definition of done in AGENTS.md.
