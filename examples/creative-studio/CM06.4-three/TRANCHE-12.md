# CM06.4 tranche 12 — End-to-End Autonomous Game Production
Baseline 84df55b, PR #103, release/product-master. CM07 deferred until CM06.4 fully qualified. No merge or deployment.
## Confirmed baseline
CI 48308966247: 35 rules + 9 physical + 23 private server/migrations + 2 browser/grid = 69 passes. A third browser test, private Rapier studio startup, timed out. Native Godot and Docker repair jobs succeeded. Independent browser combat trace matched. Web packaging succeeded and retained actual compiled game. Blender 4.0.2 passed NumPy import and saved scene.blend, then failed rendering because the Ubuntu build lacks OpenImageDenoise.
- Web game: https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48308966247/artifacts/16287637117
- Linux executable: https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48308966247/artifacts/16286942418
- Editable Godot source: https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48308966247/artifacts/16287237349
- Docker repair: https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/48308966247/artifacts/16286847163
Temporary private qualification artifacts, not production release. General CI still not qualified.
## New code
1. Artifact CSP root-cause candidate: the stricter artifact policy lacks WebAssembly compilation permission. Server-generated exact HTML is HMAC authenticated (secret from existing config); only intact private generated documents get wasm-unsafe-eval. No ordinary unsafe-eval, allow-same-origin, extra network, or generic artifact permission. Tests include signature tampering and actual CSP negative/positive controls, console diagnostics. No claim that this fixes startup until browser test proves it.
2. Blender CPU qualification disables optional denoising; preserve PNG and .blend checks, report denoising status. No video or artistic quality proof.
3. Explicit selected registered GLB avatar: scoped encrypted asset recovery, inspect actual bytes, verify project digest, embed up to 500 kB in private signed artifact, display through existing GLTF loader. Copies into retained artifact HTML, not encrypted asset-only storage; owner gate discloses. Godot editable source ZIP can include explicitly chosen GLB files with hashes and rights (max 8 files / 1.5 MB raw combined), not automatic scene instantiation. Existing standalone library preserved.
4. Additive migration 38 and bounded project-bound encrypted checkpoint. Explicit user handoff only: copy JSON from studio, request save through gated creative_game_checkpoint_save, reopen using resumeCheckpoint true. No sandbox API access. One checkpoint per revision, exact scope and map, cascade on project deletion. Server stores bounded untrusted JSON; existing studio validator checks gameplay before restore. Not anti-cheat evidence. Copies selected checkpoint into private artifact versions only on request.
5. Runtime immutable version 0.3.0. Browser test uses actual GLB from standalone browser export, plays to victory, saves, stores, and reopens new signed private artifact. Test remains to be verified on final commit.
## Remaining gates
- Verify final CI; if private Rapier fails, inspect captured startup errors; do not broaden CSP.
- Confirm actual Blender render and standalone release on exact revision; retain evidence.
- Native Windows and Android executable packaging/runtime; graphical native qualification.
- Godot asset scene instantiation, unified terrain+combat, hardware GPU measurements.
- Live authorized model selects project, creates sources, proposes and repairs unseen failure in isolated worker and delivers game. Existing Docker fixture is known bug, not general intelligence proof.
- Full application build/security (existing rich-response TypeScript errors), and explicit release approval. No CM07 transition.
No paid API added. CI uses account quota. Do not collect/index or contribute private SKLUBS data to collective memory. Synthetic fixtures only.
