# CM06.4 tranche 3 — Character, World & Gameplay Intelligence
2026-12-09. Experimental local editable example. No merge or deployment. No paid API.
## Run
Node 20.19+ or 22.12+: npm install (review dependencies, generate lockfile), npm test, npm run build, npm run dev. Open local URL. Vite configuration includes both game and editor.
## Modules
A procedural articulated character, B local self-contained GLB/glTF import, C imported skeletal model preservation via SkeletonUtils (not automatic skinning), D procedural locomotion and imported named clips, E/F guide follows shortest grid path to remaining objectives, G/H dialogue and quest state, I simple typed crystal inventory, J seeded maze, K decorative plants (no heightfield), L existing follow/overview camera, M existing non-spatial sound only, N localStorage checkpoint and validation (not encrypted; one slot; no physical velocity or NPC pose), O pure pose-to-rule replay API (not a physics replay), P editable tile map, JSON export and local play. No chat integration.
## Evidence
16 logic assertions executed in authoring JS harness including 100 generated maps with equivalent independent validator. Node test suite against original parseLevel, GLTFLoader, Vite build, actual WebGL/Rapier, storage UI and editor browser tests remain unexecuted. Do not mark the full operation qualified. The import is limited to 12 MiB, self-contained files and no glTF extensions; use trusted owned assets only. It is not a hardened untrusted-file sandbox. No rig creation for arbitrary meshes; no terrain physics or audio spatial yet. No multi-engine parity yet.
## References
https://threejs.org/docs/pages/GLTFLoader.html
https://threejs.org/docs/pages/module-SkeletonUtils.html
https://github.com/mrdoob/three.js
https://github.com/dimforge/rapier
No third-party source copied. Existing pinned deps unchanged; lockfile still needed.
## Next gates
Run dependency install + tests + build on authorized developer machine. Browser automate generated-world load, playthrough, save/restore, invalid map, pointer input, import approved rigged fixture, asset limits, frame-time and collisions. Add deterministic input replay and physics snapshots, real terrain and spatial audio, robust resource cleanup and camera occlusion. Then connect server project schema with revision and tenant isolation. Preserve 2D and native exporters.
