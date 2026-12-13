# CM06.4 tranche 5 — Integration and production qualification
Baseline 9d58149. Draft PR 103, release/product-master. No merge/deploy. No new paid API. GitHub Actions uses account quota; no spend guarantee for hosted runners.
## CI blocker
Run 48288291536, server job 148249701548: TypeScript rejected additionalProperties in 31 creative tool definitions. Changed ToolSpec to support the field, and enforce false in top-level input validation; regression tests added. Recheck all provider and tool tests. Android was red independently; not repaired here.
## Real physical qualification
physics.mjs shares the Rapier fixed-step capsule controller between live game and replay. Replay re-executes inputs from an initial or restored checkpoint and compares observed positions. It is not a full snapshot of all NPC/environment/economy state. Physical triangular terrain collider is separate, not wired to the playable maze. Added floor/wall/jump, terrain collider, trace divergence and full path-planned victory/replay tests. All require real installed Rapier, never stubbed.
## CI
Existing CI now includes independent cm064-game job: pure Node tests, install existing game deps, actual Rapier suite, Vite build, root Playwright install, Chromium WebGL smoke, evidence artifact. Browser test verifies startup, movement input, save/load, trace download, quality selection and editor-generated map startup. This is not a complete graphics/physical playtest; automated physical victory is separate. Generated lockfile retained as artifact for review; commit audited lockfile before stable release. Workflow runs were queued at authoring; do not claim success until checked. No local clone/npm install possible in authoring container due to DNS/network restrictions.
## Next gates
Check CI results at exact head, fix all failing game tests; verify terrain traversal rather than just collider; integrate hostile NPC and combat/equipment; timeline cameras; encrypted server project schema + tenant isolation; actual Godot adapter/exports; independent multi-engine parity and chat integration. Hardware GPU performance remains unmeasured; Chromium software rendering is not real GPU benchmarking.
## Commands for Claude Code
From repo root: npm ci; npm run typecheck; npx --no-install playwright install chromium.
From examples/creative-studio/CM06.4-three: npm test; npm install --no-audit --no-fund --workspaces=false; npm run test:physics; npm run build; npm run test:browser.
Use a clean checkout, review lockfile and logs; no credentials or private SKLUBS data in evidence.
