# CM06.4 tranche 10 — Final Autonomous Game Studio
Baseline b738783, PR #103, release/product-master. CM07 explicitly deferred until CM06.4 is fully qualified. No merge or deployment.
## Evidence at baseline
GitHub Actions 48302561997: 35/35 rules, 8/8 Rapier, 14/14 private server, 1/1 signed chat artifact, 1/1 standalone browser, 9/9 autonomous scenarios, Vite 1.41s, native Godot grid parity 19/19. 59 passing tests, no skips in these suites. Linux export failed due to missing preset exclude_filter. Blender import failed due to missing NumPy. General CI remains blocked by unrelated DiagramView.tsx and spreadsheet-io.ts syntax errors.
## Implemented
- Correct native export preset; install and explicitly import NumPy in Blender's Python. Retain strict error checks.
- Combat replay: bounded fixed-step commands, controller state, starting checkpoint, positions and combat events; re-execute with real Rapier and compare final encounter/exploration state. Integrated into export after activation or restore. Does not cover economy purchases, cinematic playback, visual animations, arbitrary dynamic physics or terrain mode.
- Added real physical replay regression and browser export then independent Node replay in CI. Intermediate commit 7a59450 passed the physical suite, standalone build and private server suite, before cancellation by subsequent push. Final browser trace still needs verification.
- Docker isolation fixture invokes existing general candidate repair worker on a deliberately reintroduced known Godot bug, with fixed test inventory. Uses official Node 22 image fetched in qualification then frozen by local image ID. No live source changes, no model provider, no general repair success claim.
- Downloadable standalone Vite build with license notices and SHA256SUMS after successful qualification.
## Final release gate (all required before closure)
1. Both dedicated cm064-game and cm064-godot jobs pass on exact release revision. 
2. Actual Linux executable artifact starts and is independently validated; Windows/Android targets remain separate unqualified deliverables.
3. Blender renders and retains a real scene and still; validate visual quality and full animation separately.
4. Actual isolated repair job passes; then connect authorized private model to candidate proposal and test an unseen failure with independent review; no automatic production patch.
5. Full Rapier studio is available from the private chat, not just 3D grid preview; enforce scoped asset access, no external requests, resource ceilings and actual gameplay tests.
6. Persistent project-bound asset bytes and rights metadata, secure gameplay save/replay across modes, compatible exports and regression gates.
7. Actual end-to-end live model conversation creates, tests, repairs and delivers a project; retain independent evidence, no scripted success claim.
8. Hardware CPU/GPU measurements, application-wide build/security/tests, documented operator approval before deployment.
No paid API added. Release qualification uses GitHub Actions quota and downloads official engine dependencies. Only synthetic fixtures; no private SKLUBS data in collective memory, tests or reports.
