# SKLUBOT Creative Studio — Chat-first C14.5+
 
## Product invariant
The conversation is the primary workspace: user requests -> assistant selects authorized native/MCP tool -> explicit approval if needed -> engine job -> verified private output -> inline preview / version / edit / export -> next conversational change. A separate advanced editor is optional, not mandatory. Do not duplicate Video Studio, Pages, Creations, connector catalog, local-tool-server approval or paid media reservation. The existing `creation_render` trajectory and `show_view` cards can already return progress/versions to chat; existing video studio and image tools return artifacts/attachments. Existing subscription MCP server exposes turn-scoped tools to Claude Code/Codex through its authorization flow. Rich-response registry remains 109/114 candidates; this creative program is separate from that count.
 
## New candidate code
- `server/src/creative-plan.ts` (2bbb13e): nine domains, ten typed planning operations, bounded ordered asset graph; no IO, execution, permissions or costs. Asset IDs are descriptive only.
- `server/src/agent/creative-plan-tools.ts` (9407cad), `server/src/agent/tools.ts` (2d1da99): `creative_plan` validates a plan, posts an existing validated inline view card in the current thread, and returns engine candidates marked not executed. Exposed through the existing built-in catalog subject to app group policy. Not a new MCP connector, job scheduler, approval or engine installer.
- `server/test/creative-plan.test.ts` (dbe6fb1): four tests, written not run. Qualify full build, tool registration, current thread, scope/disabled group, MCP round trip, and UI card before merge.
 
## External repository shortlist (not installed)
| Domain | Repository | Proposed use |
|---|---|---|
| Video | https://github.com/FFmpeg/FFmpeg | Native render/transcode; verify compiled codecs/license |
| Video | https://github.com/mltframework/mlt | Timeline/render candidate, do not replace existing renderer without parity |
| Video | https://github.com/AcademySoftwareFoundation/OpenTimelineIO | Editorial timeline interchange, Apache-2.0; media referenced externally |
| Video MCP | https://github.com/PlbKin190/video-editor-mcp | FFmpeg tool interface candidate; audit before use |
| Image | https://github.com/lovell/sharp | Existing dependency, prefer deterministic edits |
| Image/video/audio/3D MCP | https://github.com/Comfy-Org/comfy-mcp | Local workflows, inspect actual models, submit/watch/cancel, collect outputs |
| Graphics | https://github.com/konvajs/konva | Editable 2D layers; alternative Fabric.js, avoid duplicate canvases |
| UI/UX MCP | https://github.com/penpot/penpot-mcp | Official Penpot bridge; arbitrary plugin execution needs isolation |
| UI/UX | https://github.com/excalidraw/excalidraw | Diagram and whiteboard candidate |
| 3D MCP | https://github.com/ahujasid/mcp-for-blender | Community Blender bridge, not official; disable arbitrary Python and telemetry unless explicitly authorized |
| 3D preview | https://github.com/mrdoob/three.js | Interactive glTF/GLB preview in isolated artifact |
| 3D React | https://github.com/pmndrs/react-three-fiber | MIT, React renderer for Three.js; optional, avoid two simultaneous engines |
| Games | https://github.com/phaserjs/phaser | Browser 2D games in isolated artifact |
| Games | https://github.com/godotengine/godot | 2D/3D projects, headless builds and exports |
| Game MCP | https://github.com/zeegzoog/godot-mcp | Community editor bridge candidate, loopback and token controls to verify |
| Audio | https://github.com/katspaugh/wavesurfer.js | Waveform/timeline visualization |
| Audio | https://github.com/Tonejs/Tone.js | Browser audio synthesis and scheduling |
| Motion | https://github.com/motion-canvas/motion-canvas | Motion graphics candidates |
| MCP Apps | https://github.com/modelcontextprotocol/ext-apps | Official specification/SDK for in-chat tool UIs |
 
Official MCP tool docs: https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/server/tools.mdx. External repository shortlist is not a completed license or security audit. For each exact pinned revision verify LICENSE, notices, transitive licenses, commercial use, build flags, codecs, model weights, output rights, redistribution obligations, maintenance and tests. GPL components can have distribution obligations; do not assume all open source is interchangeable. Comfy local compute has hardware/electricity costs; cloud jobs may be paid.
 
## Implementation order and acceptance
1. CM01: native chat adapters — video studio creation/edit/export, image edits, React artifacts, creation version cards. Discover actual available tools per active account and permissions; return real outputs in originating thread. Prove with synthetic fixtures.
2. CM02: approved connector registry — reuse existing MCP client, local approval, tool filters and secrets. Read only available capabilities; distinguish unavailable/connected/qualified. No arbitrary remote commands or model-directed installation.
3. CM03: Comfy local image/video/audio workflows; explicit approved models, pinned nodes, local-only by default; no cloud fallback unless approved. Test generation, cancellation, preview and file ownership.
4. CM04: Penpot/Figma-style design adapter — inspect selected project, editable layers, revision conflicts, screenshot/preview and export. Use official connector when available; scope to selected file. Browser preview remains isolated.
5. CM05: Blender bridge — local worker or approved desktop, typed scene operations only, cameras/materials/animation, GLB and PNG preview in chat, preserve source .blend. No unrestricted Python/socket exposure to LAN.
6. CM06: game pipeline — Phaser web artifact first; then Godot worker, project files and headless tests; sandbox playable preview, never automatically launch untrusted scripts on host.
7. CM07: audio/motion — waveform, mix, captions, keyframes, motion render, reuse existing studio tracks. Preserve provenance and rights.
8. CM08: MCP Apps host — inspect official SDK and protocol, isolated iframe, exact resource/tool mapping, per-app capability scopes, strict message schemas, revocation, no credentials in UI. Do not relax CSP or enable arbitrary postMessage tools. Reuse existing artifact isolation. Native fallback for mobile.
9. CM09: shared project/asset references, revisioned edit proposals, cancel/retry/quotas, provenance and paid approval; owner/conversation/bot binding, no model-supplied path grants; never index SKLUBS private assets in collective memory/Deep Scanner. Add qualification matrix and end-to-end demonstrations.
 
Acceptance for every domain: a natural-language request in chat creates a real private artifact, preview is visible within the conversation, user asks a second edit, only a new version is produced, original preserved, exported output opens, failed jobs report accurately, and cross-account/unauthorized access is rejected. No claim of parity with professional editors until demonstrated. No new dependencies, installations, paid calls, merge or deployment in this phase.

## CM01 — first native conversational production tranche
- `creative-graphic.ts` (f29e6ca): strict typed rectangles/circles/lines/text, 64–2048px canvas, 100 shapes, hex colors, escaped XML, no model markup/URLs/handlers. `agent/creative-graphic-tools.ts` (e96deea): `creative_graphic_render` produces real PNG via already installed project dependency sharp plus editable JSON definition; original not overwritten. Account/bot check, recheck after render, signal check before save, 10/minute per account, at most 2 concurrent renders process-wide and 1/account, file quota check, existing AI metadata helper, attachments posted to originating thread. No paid provider. PNG and JSON saves are not transactional; partial file may remain if second save or chat posting fails. This is primitive vector design, not generative photography or a full design editor.
- `creative-game.ts` (6d32794), `agent/creative-game-tools.ts` (01666f1): `creative_memory_game` builds deterministic 3–12 pair memory game with three themes, local scoring/restart, fixed React source generator. Private artifact via existing saveReactArtifact (quota, compiler, version/export/sandbox); title escaped as a JS string, no arbitrary command or external game engine. Can be edited with existing React artifact tools. No Godot/Phaser installation. Playability must be verified in browser; no persistent score.
- Both tools registered in built-in assembly (6d78976) under existing images/pages groups, available in principle to native turns and subscription MCP through existing permission flow. Not independent external connectors, no new privileges. Video creation/edit/export and paid generative image workflows remain existing native paths, not reimplemented in this tranche.
- `server/test/creative-native.test.ts` (a627287): six repository tests written, not executed. Actual isolated Node 22.16.0 run: 4/4 passed against local `creative-graphic.ts` whose Git blob hash 3ea658cda55b7fa822f137f17a178e29848151c9 matches remote; geometry, escaping, bounds, real PNG rendered via locally installed sharp, dimensions 320×240 verified. Strict TypeScript check of that single file passed. No full checkout/runtime integration tested; local environment lacks project React/esbuild dependencies, so game not compiled or played here.
- Claude: run full server suite, typecheck/build, native chat and MCP permission tests, cross-owner/group disabled checks, thread output and file quotas; validate actual graphic PNG/JSON attachment and revision workflow, inspect provenance metadata, handle cancellation during sharp processing, atomic multi-file persistence and resource cleanup. Qualify game compiler/browser interactions and mobile keyboard/touch, replay/reset and malicious title handling. Then qualify existing video studio through create/edit/export and native image transformations with synthetic data. Next CM02 scoped connector capability registry and CM03 approved local Comfy integration; no external connector installed or connected, no paid calls, merge or deployment. Track creative delivery separately from 109/114 registry candidates.
