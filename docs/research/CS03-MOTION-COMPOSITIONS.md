# CS03.1 — Advanced native motion composition

Base: CS02.4–7 PR #138 at 43d0d6ece012967ea4fd017a025a0054f62bc01a. Development only, no production deployment.

## Upstream review, pinned references

- [HyperFrames](https://github.com/heygen-com/hyperframes/tree/35eee87eb55ce46983201612ce8ee9e079a5bc3e), Apache-2.0: existing Studio CLI integration renders an HTML timeline overlay, not arbitrary agent HTML. Review of the pinned README confirms HTML/CSS/JS and seekable animation capabilities. This lot fixes the generated overlay canvas width, height and fps to match the selected platform render, and validates the target.
- [OpenMotion](https://github.com/nexu-io/openmotion/tree/c5c812b2b9bfd41c66e6d4ac0c8b721fb47fd2ee), Apache-2.0: pinned README describes an editable shot/timing workflow and Motion.md. Adapt the idea as a bounded native sequence of preset placements; do not activate hosted MCP, external asset generation, or copy third-party gallery media. This is not a Motion.md importer.
- [Motion Canvas](https://github.com/motion-canvas/motion-canvas/tree/7b91435c301d530351dcf5ebb91dd139c002e405), MIT: pinned README describes TypeScript generator-based vector animations and real-time preview. Original process-diagram preset uses SKLUBOT's own renderer and keyframes. This is not a Motion Canvas runtime installation or project importer.

No external code, templates, example media, credentials or new dependencies copied in CS03.1. Existing source references remain in video_workflow. The three engine versions must be independently qualified before claiming full runtime interoperability.

## Implemented
- Three native original editable templates: title-cinema, list-flow, social-launch. The original catalogue contains 41 entries; this branch contains 44. Existing typed preset model, brand tokens, property keyframes and renderer retained. Seven translations added.
- video_studio_compose_motion: compile 1–20 typed preset placements at explicit times, permit overlap, preserve existing layers, reject invalid inputs/collisions/layer limits, then save as a single private version. Uses existing owner and stale-version checks; no raw HTML, script execution or media generation.
- Fix minimum-duration preset placement recursion: refuse if entrance and exit do not fit rather than repeatedly rebuilding.
- HyperFrames overlay target dimensions and fps use the actual platform spec; legacy defaults 1280x720, 720x1280, or 1280x1280 at 25 fps remain. Full alpha-overlay render still requires real HyperFrames CLI qualification.

## Qualification
Five focused TypeScript tests written; one existing native tool integration suite extended (private version, stale edit, atomic rejection); existing Chromium test includes all three new presets. Dedicated CI added. No new test result claimed until the corresponding workflow runs. The parent CS02.3 dedicated qualification had 25 passes, and CS02.4–7 dedicated CI was successful at the time of this review.

## Next
CS03.2: qualify the pinned local HyperFrames renderer with actual alpha composition, seek and exported frame inspection; study a restricted interchange format for OpenMotion and Motion Canvas, then qualify an isolated local worker only where useful. No arbitrary remote code execution. CS04: extend the existing procedural effects library with parameterized native effects and sprites. CS05: offline local image models and license/weight checks. No automatic fusion, deployment, external media transfer or API spend.
