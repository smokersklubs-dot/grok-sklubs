# CS01 — Integration tranche: creative skills, native effects and engine access

Date: 2026-12-09. Based on research PR #126 (51 candidate repositories; stars are an approximate dated snapshot). This is an implementation tranche, not installation of every candidate.

## Native integration
The existing Studio's saved effect contract, defaults, parameter controls and common preview/export Canvas renderer now accept three original procedural effects: embers, rain and confetti. Intensity, color, speed and deterministic seed are persisted by the existing project format; confetti has two colors. The implementation uses bounded particle counts and source-atop compositing. All seven UI dictionaries include labels. Existing projects do not acquire effects unless explicitly edited. No upstream PixelFX executable or media has been copied into this renderer.

## Agent skills
Three bilingual community skills registered in the existing library and exposed via the video_workflow production phases:
- production-creative-verifiable — adapted from [Superpowers](https://github.com/obra/superpowers/tree/22f0b463e7a5e579904dd6211a520321035526f7): brainstorming, planning, isolated delegation, review and evidence before completion.
- montage-video-mesure — adapted from [video-use](https://github.com/browser-use/video-use/tree/43cfc566833548093455c9d4a46bd69913b7e552): measured edits, retention of original assets, sound/cut review.
- effets-visuels-proceduraux — adapted from [PixelFX](https://github.com/patch-gg/pixelfx/tree/5294518ce7c72e48b6100a744596e0acf57f2826): reproducible effects, visual iteration and alpha checks.
Original MIT licence texts and notices are bundled with each. Activation remains through the existing library mechanism; video_workflow can read the shared skills without installing them for a bot.

## Engine catalogue
Seven pinned entries in video_workflow:
| ID | Mode | Result |
|---|---|---|
| openmotion-source | source | Reviewed OpenMotion source checkout |
| pixelfx-source | source | Reviewed PixelFX source checkout |
| motion-canvas-source | source | Reviewed Motion Canvas source checkout |
| video-use-source | source | Reviewed video-use source checkout |
| ffmpeg-skill-source | source | Reviewed FFmpeg Skill source checkout |
| rembg-reference | reference | Local vision prerequisites; not installed |
| superpowers-reference | reference | Method and source, not a second orchestrator |

A source entry uses the existing bot-scoped pinned source checkout tool, not an installer or arbitrary command runner. No automatic upstream code execution or dependency installation is introduced. Existing HyperFrames, ShotCraft, librosa, React Three Rapier and other workflows are preserved. For actual native capabilities use existing tools; catalogue availability is not a runtime health check. No transfer of customer data to upstream providers. No paid operation.

## Verification
Tests added for saved effects, production skill discovery and pinned catalogue metadata. The existing Chromium effect test now includes the three new effects, checks same-instant pixel determinism, visible changes and seed variation; existing translation coverage covers the seven dictionaries. Full CI, security scanner, actual tool checkout and browser/MP4 rendering remain to be checked for this commit.

## Next tranche
WD03.1 offline Rembg worker + model licence and checksum, actual CPU/GPU qualification. CS02: local FFmpeg adapter with bounded typed operations and integration tests. CS03: advanced HyperFrames compositions and Motion Canvas interoperability. CS04: larger VFX collection, sprite export and measured browser performance. V002/V003 remain separate for paid operations and studio unification. Review catalogue/test edits with PRs #111 and #125 before any merge.
