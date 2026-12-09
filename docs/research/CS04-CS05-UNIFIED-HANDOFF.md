# CS04–CS05 — Unified PixelFX and local vision handoff
## Reference
PR #147, branch feature/cs04-cs05-unified-creative, stacked on CS03.5 PR #144 at 52e668d. CS03's run 48384904723 completed successfully (motion, HyperFrames, Motion Canvas). This includes local parent cancellation proof, not remote Docker/Guardian production admission. First CS04/05 tranche e420fed: mandatory local-vision and shared-effects jobs succeeded (run 48386448576). All claims apply to exact commits, not automatically to later heads.

## CS04 native effects
Existing registry server/src/studioeffects.ts, renderer web/src/lib/studioEffects.ts, shared native preview/export pipeline. New effects: exposure, contrast, saturation, temperature, snow, dust, grade-cinema, grade-faded, grade-cool. Total 28 effect IDs (including original 19). Existing effect strength, colors/speed where relevant, seeds, six effects per target, translations in seven languages; existing agent edit/catalog and Graphismes panel. No added application screen, project schema, duplicated renderer or third-party visual assets.
The three grades use generated 17^3 RGB lookup tables with trilinear interpolation and adjustable amount, preserve alpha via existing perPixel renderer. Original formulas, no external LUT assets. CPU only; arbitrary .cube import, GPU acceleration and measured 1080p/4K performance remain open. No claim that CS04.3 or CS04.4 is fully complete.

## CS05 offline visual analysis
Existing video_studio_read accepts an attached asset and optional asset_reference, both validated against private project and owner. Existing Sharp dependency performs bounded decoding and 192px measurements, local palette/lightness/contrast/alpha/edge/histogram, optional existing local Tesseract path (if available). Comparison reports normalized 96x96 aligned RGB difference and alpha difference for matching aspect ratio and measurement deltas. No semantic recognition or biometric matching. No mutation, external inference, index or shared memory. The two input paths must be attached to the same project. Tests include unrelated asset, wrong owner, unchanged project version, deterministic synthetic images, alpha and aspect mismatch.
Remaining: segmentation, local vision-language runtime, background removal, depth and tracking, OCR real Linux qualification, model weight hashes and licenses, offline model verification and CPU/GPU resource admission. No installed model weights claimed.

## Next operations in order
- CS04.3 GPU compute adapter, bounded shader catalogue, context-loss/CPU fallback, compare actual output and latency to canonical native pipeline.
- CS04.4 continue custom LUT data-only parser and approved per-project local file handling; preserve existing versioned schema and default colors.
- CS04.5–9 masking/tracking, advanced transitions, reusable effect presets, existing agent control, real preview/export regression and load.
- CS05.4+ local background extraction/segmentation and semantic model candidates. Read DEEPSEEK-HARNESS-TOOLKIT.md for upstream references, review source licenses and separate model-weight licenses; pin exact hashes and qualify without paid APIs. Integrate with existing private tools and CM07 admission, no second application or external media transfer.
- Keep production release gates in CS03-UNIFIED-PRODUCTION-CLOSURE.md. No merge/deployment or unqualified feature activation.

## Qualification commands
From repository root: npm ci --no-audit --no-fund; cd server && npx --no-install tsx --test test/studio-visual-inspect.test.ts test/studio-workflows.test.ts.
Use .github/workflows/cs04-cs05-creative.yml for mandatory real Chromium and local vision qualification; general CI and Android must be checked on the same head. New LUT and comparison code must pass latest CI; prior green is not proof of new commits. Keep actual evidence, logs and test limitations in PR. Do not copy test fixtures or user media into collective memory.
