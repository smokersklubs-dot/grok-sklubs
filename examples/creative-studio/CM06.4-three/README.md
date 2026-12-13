# CM06.4 — Crystal Vault 3D vertical slice (experimental)

Independent editable browser example, not wired to the server or chat. Original procedural placeholder geometry, no external assets, no paid API. Uses the same # . S C E tile vocabulary as server/src/creative-game-levels.ts; this slice additionally requires a closed boundary. No conversion of persisted projects yet.

## Run locally
Node 20.19+ or 22.12+; from this directory: npm install, npm test, npm run build, npm run dev. Use the local Vite URL. Review dependencies and generate/commit a lockfile before CI adoption. Never expose the dev server publicly.

## Implemented in source
Three.js scene, two camera modes, Rapier kinematic capsule, fixed 60 Hz simulation, gravity and jumping, movement normalization, keyboard and touch, inventory and locked exit, simple animated guide with proximity hint, procedural Web Audio, reset. The guide is not an autonomous NPC; no rigged character, editor integration, server persistence, replay parity or native engine export yet.

## Qualification
Nine pure rule assertions executed in the authoring JS runtime. The committed Node test suite, dependency install, Vite build, actual WebGL and Rapier runtime are not executed in this session. Validate collision against walls, landing, jump ceiling, mobile input, camera occlusion, frame rate, audio gesture, complete playthrough, WebGL disposal and replay before connecting to production. Physics state is not asserted deterministic across platforms.

References: https://github.com/mrdoob/three.js ; https://github.com/dimforge/rapier ; https://rapier.rs/docs/user_guides/javascript/character_controller/ . Independent implementation; no third-party source copied. Packages proposed only, not installed. Keep all existing CM06.3/CM06.4 files intact.
