# CM06.2 — Game creation research, 2026-12-09
Goal: original playable games created in SKLUBOT conversations, editable engine source, actual playtesting, local-first, no unapproved spending. Research shortlist only; no engines installed and no claim of AAA production readiness. Preserve native exploration and 3D artifacts. No private SKLUBS data in shared memory or research corpus.

## Recent multi-engine agent systems
GitHub API metadata checked 2026-12-09; dates UTC, stars mutable. Repository license is not automatically the license of bundled assets, dependencies, models or weights.

| Repository | Created | Last push at check | Stars | Repo license | Proposed use |
|---|---|---|---:|---|---|
| https://github.com/OpenDCAI/GameFactory-3A | 2026-07-06 | 2026-12-08 | 1688 | Apache-2.0 | Multi-engine production workflows and agent skills; inspect actual pipeline and adapters |
| https://github.com/nexu-io/OpenGame | 2026-11-25 | 2026-12-09 | 6391 | Apache-2.0 | Agent-driven game creation, templates, playtest/export |
| https://github.com/WhiteTowerAI/ohmygame | 2026-08-11 | 2026-12-09 | 5944 | Apache-2.0 | Game design/asset workspace, agent loop |
| https://github.com/genex-games/genex-desktop | 2026-10-02 | 2026-12-09 | 936 | MIT | Local LLM and engine routing |
| https://github.com/erkamyaman/rea-games | 2026-11-25 | 2026-12-09 | 746 | MIT | Mechanics specification, input traces, cross-engine parity/replay for owned or authorized games |
| https://github.com/zombico/mojulo | 2026-04-30 | 2026-12-08 | 3 | Apache-2.0 | Experimental recipe-to-3D compiler; inspect before use |

## Godot
- https://github.com/godotengine/godot — primary free engine for native 2D and 3D, source-editable projects.
- https://github.com/hybridindie/godot-mcp — created 2026-06-01, active Dec 9, 81 stars, MIT. README: 208 tools/29 categories, stable 2026.10.20.1, beta 2026.11.04b2; live editor, runtime inspection, playtesting, export. Prefer stable release and matching addon.
- https://github.com/hi-godot/godot-ai — created 2026-04-12, active Dec 9, 3989 stars, MIT. README: 46 tools/120+ operations. Compare as alternate; disable optional telemetry as appropriate.
- https://github.com/Advik-B/ConduitMCP — native Rust GDExtension, live editor/play/debug.
- https://github.com/OREBRON/godot-mcp — created 2026-10-31, last push Nov 8, 5 stars, license unconfirmed; Go binary, loopback/token bridge, editor undo and frame stepping. Experimental.
- https://github.com/FunplayAI/funplay-godot-mcp — Godot editor and GDScript/C# workflow.
- https://github.com/satelliteoflove/godot-mcp — deterministic playtests and editor interaction.
- https://github.com/Fulviuus/godot-mcp — headless export and live play, 180+ tools claimed, includes vendored suite; inspect provenance.
- https://github.com/triforge0/godot-mcp — community protocol implementation, alternative not mandatory.
Select one primary adapter, benchmark alternatives on the same synthetic task; no overlapping installs.

## Unity / Unreal / AAA-capable engines
- https://github.com/CoplayDev/unity-mcp — created 2025-03-18, last push Nov 17 2026, 16543 stars, MIT. 50 tool entrypoints; scenes, assets, C#, test/build. Unity engine license separate.
- https://github.com/PinWright/pinwright-ue — created 2026-06-12, active Dec 9, 20 stars, MIT. README claims 1312 operations/68 namespaces and 5970 automated tests; verify actual coverage, compile and runtime. UE editor, Blueprints, UMG, materials, terrain, foliage, Niagara.
- https://github.com/Blueprint-Engine/BlueprintEngine — 48+ MCP tools claimed; UE Blueprints, sequences, audio, physics, builds. Check actual repo/Fab terms and installer side effects.
- https://github.com/chongdashu/unreal-mcp — alternative UE adapter, qualify before use.
- https://github.com/o3de/o3de — open-source AAA-oriented engine, separate component licenses; high build/resource cost, secondary candidate.
- https://github.com/bevyengine/bevy — Rust ECS.
- https://github.com/stride3d/stride — C# 2D/3D alternative.
- https://github.com/FlaxEngine/FlaxEngine — review engine-specific commercial terms.
- https://github.com/GDevelopApp/GDevelop — visual/event-based production candidate; cloud/service terms separate.
- https://github.com/blender/blender — asset creation, not the primary game runtime.
Unreal Engine and Unity are not MIT-licensed engines just because adapters are MIT. Check commercial terms and actual hardware resources.

## Blender and game asset pipeline
- https://github.com/dcc-mcp/dcc-mcp-blender — created 2026-04-12, active Dec 9, 78 stars, MIT; 200+ typed tools claimed. Prioritize for typed operations, headless qualification and visual render-reference iteration. Inspect live tool definitions and keep any scripting capability narrowly scoped.
- https://github.com/ahujasid/mcp-for-blender — community adapter, existing candidate. Inspect telemetry and arbitrary Python capabilities; no silent paid generation or network transfers.
- https://github.com/InFaNsO/AssetForge — created 2026-05-31, last push Oct 10, 6 stars, MIT. Experimental 13-stage asset pipeline, useful architecture rather than proven implementation: concept, blockout, mesh, retopology, UV, bake, texture, rig, animation, LOD, collision, export, validation.
- https://github.com/OhaoTech/niua-blender-mcp — architecture for live Blender authoring; verify shipped capabilities.
- https://github.com/microsoft/TRELLIS.2 — created Nov 2025, last push July 2026, MIT; PBR image-to-3D. Official README requires NVIDIA >=24 GB VRAM on Linux. Not suitable as default on an 8 GB GPU.
- https://github.com/VAST-AI-Research/TripoSR — lightweight image-to-3D candidate, MIT repo; qualify actual quality and memory.
- https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1 — mesh/PBR generation, check applicable model license and region/commercial terms.
- https://github.com/VAST-AI-Research/UniRig — automatic skeleton/skinning, not proof of good facial rig or animation.
- https://github.com/Tencent-Hunyuan/HY-Motion-1.0 — motion generation; README Oct 30 2026 update mentions FlowHMR video-to-motion (12+ GB VRAM). Check model terms, quality and hardware.
- https://github.com/Tencent-Hunyuan/HY-World-2.0 — world model research, repo license NOASSERTION; no reuse until component rights reviewed.

## Web and level/world authoring
- https://github.com/phaserjs/phaser — 2D games.
- https://github.com/mrdoob/three.js — existing planned 3D preview/renderer, not a full engine by itself.
- https://github.com/playcanvas/engine — MIT, WebGL2/WebGPU, scene system, animation, physics, audio; compare as full browser engine.
- https://github.com/BabylonJS/Babylon.js — Apache-2.0, complete web rendering/game stack alternative.
- https://github.com/dimforge/rapier/tree/master/typescript — physics bindings, current source after rapier.js repo migration.
- https://github.com/TokisanGames/Terrain3D — MIT, Godot terrain, foliage, LOD and heightmaps.
- https://github.com/m-w-marker/heightmap-level-generator — created 2026-09-11, last push Nov 17, MIT; procedural WebGPU terrain, roads, towns, masks, GLB and engine-specific heightmap exports. Experimental.
- https://github.com/henders23/terrain — local-first terrain recipes and multi-engine exports, review license and stability.
- https://github.com/LDtk/LDtk and https://github.com/mapeditor/tiled — 2D level editing and portable maps.
- https://github.com/SubmitGame/awesome-ai-game-dev-tools and https://github.com/GameDev-Toolkit/awesome-GameDev-tool — discovery indexes, not dependencies.

## Implementation order and acceptance
1. Inspect GameFactory-3A, OpenGame and REA Games at exact commits. Build canonical original game design spec, gameplay rules, asset manifest, scene/level representation, target adapter capabilities, revisions and deterministic input traces. Reuse compatible code only after license/provenance audit; no model training from third-party assets.
2. First vertical slice: game in chat using existing artifact sandbox, Phaser for 2D and Three.js + qualified Rapier or PlayCanvas for 3D. Include gameplay, physics, inventory, animation, sound, editable level export, replay and browser tests. Don't include multiple alternative engines just for completeness.
3. Godot as primary native open engine. Qualify one stable MCP adapter with scoped project, undoable edits, script validation, headless build, live capture, controlled playtest, editable project export, desktop/web compatibility.
4. Blender typed asset pipeline: selected reference -> actual mesh -> UV/material -> rig/morph -> animation -> LOD/collision -> GLB/engine export -> inspect actual model and compare rendered views. Prefer locally available engines; use existing subscribed Tripo API only after explicit cost/asset approval. Never present a depth relief as a full object.
5. Unity and Unreal as optional dedicated-worker targets. No automatic install, license acceptance, cloud spend or broad editor access. Test compile, gameplay, frame captures, performance and source deliverable before claiming compatibility.
6. Independent AAA-quality vertical slice before any claim of AAA production: authored art direction, unique assets with rights, lighting, animation, sound, UX, performance budgets, bug/QA tracking, deterministic gameplay tests. Compare competing engines on same synthetic project. AAA is an ambitious production scale, not a feature flag.
7. Keep CM03–CM05 live qualification gates open; continue CM06.2 development, then CM07 audio/film/VFX, CM08 MCP Apps, CM09 orchestration. No private data collection or automatic installation. Current shortlist is research, not a new working connector.
