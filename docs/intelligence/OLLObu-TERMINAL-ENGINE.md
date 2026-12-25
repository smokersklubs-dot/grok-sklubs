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

## Windows and security candidate (22 December, second qualification lot)

- Desktop app's **Windows Terminal** native application-menu item opens a private local Electron window, then the owner explicitly opens PowerShell or Command Prompt. It uses pinned MIT node-pty 1.1.0 / Windows ConPTY, xterm 6.0.0 and addon-fit 0.11.0. No REX code/assets. Four windows at most; two-hour session cap, input and sizes bounded, output acknowledgement and 512 KiB backlog / 1024 message cutoff, close/renderer loss/app quit terminate the current PTY. Terminal output/input never reaches Relay, server, collective memory or an agent log. Local file main-frame scoped IPC; no web/remote IPC bridge, navigation or network access for renderer; OSC title/link/clipboard operations are ignored. The user can launch already-installed official coding CLIs by typing their commands, without automatic installation/authentication or paid calls.
- This is a true **local** owner interactive PTY; it does not grant remote agents arbitrary raw keyboard control. The existing consent-based commands lane for paired Windows machines remains separate; no bypass of keep-out or per-command rules. Remote Windows interactive PTY and mobile/remote live CLI qualification are not earned by this change.
- Locked mobile and desktop security fixes: plist 5.0.1, parse5 8.1.1 (mobile), no Expo/React Native downgrade or electron-builder downgrade. npm generated the lock files from the exact previous locks. npm ci --ignore-scripts and npm audit --package-lock-only locally passed for both; direct require('plist'), simple-plist parsing and jsdom HTML parsing succeeded on Node 24. The exact locked Electron packagers imported the former CommonJS default export; a version-checked, idempotent postinstall patch changes only their seven imports to named-export namespace imports, leaving the secure parser and the audit in place. Builder startup is tested explicitly. Added node-pty as optional dependency for Linux/macOS compatibility; real Windows CI must fail if absent.
- Local candidate tests: 4 new LocalWindowsPty tests and 1 builder/plist interop test passed; full desktop typecheck passed against the retrieved exact source files and installed desktop dependencies. Actual Chromium renderer with fake scoped bridge: local assets, keyboard and start/stop passed; this is not a native Windows PTY test; earlier 31 terminal/Relay tests from previous head (not a current full CI result). Actual Windows process tests written, **not run on Linux**. Dedicated Windows Actions job runs on Windows and requires both real command/exit code and process termination. The native Windows package also checks the unpacked ConPTY binary and the existing packaged Relay acceptance test. The browser check is retained in the Linux desktop workflow. Dedicated Linux Actions job builds a real desktop, runs focused API/tmux tests with Docker required, plus the client reconnect test. Full existing CI and packaged desktop build/Relay tests remain gating. Do not equate lock audit, unit tests or CI artifacts with deployed product.

Rollback: disable/revert the candidate branch by reverting this commit, never modify existing server data. No production service/configuration change in this lot.

CI lock follow-up: first Windows and desktop Linux jobs on 9844845 failed before tests because npm 10.9.9 reported missing semver@5.7.3 in an npm 11-generated lock. Regenerated mobile and desktop locks with the exact runner versions Node v22.23.5 / npm 10.9.9 from the original committed locks and candidate manifests. Both clean installs (ignore-scripts), full and production lock audits (zero), mobile parser compatibility, desktop postinstall, full typecheck and all 186 locally retrieved desktop unit tests passed using Node 22.23.5. No skip. The fixture executable permission/fake server were restored locally from the repo; native Windows and Docker still require CI evidence.

## Packaged Windows interactive acceptance candidate

The new Windows-only, same-repository PR test launches the built Sklubot.exe under the local Playwright Electron test harness with a disposable profile and loopback fixture. It invokes the shipped menu handler and uses the real terminal renderer and the native ConPTY backend (no fake IPC bridge). It requires independently computed CMD and PowerShell output and their native exit codes, then a fresh PowerShell session, displayed real PID, local Stop and PID disappearance. This is a new blocking CI test, not yet executed at authoring time. It does not exercise a physical device or commercial signing, or grant remote terminal access. The native OS menu itself and the installed NSIS package still need manual physical acceptance. No product-code or provider change.
