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
