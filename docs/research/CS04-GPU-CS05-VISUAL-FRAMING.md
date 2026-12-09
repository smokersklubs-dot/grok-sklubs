# CS04.3 / CS05.4 — GPU color and local visual framing
Parent: PR #147 at ceb73bf. Work in a child branch to preserve other agents' changes. No merge/deployment.

## Implemented
- web/src/lib/studioGpuEffects.ts: original WebGL2 shaders for the existing exposure, contrast, saturation, temperature effects. One reusable context, bounded texture size and pixel budget (8,294,400), validated readback, preserved alpha. No arbitrary GLSL, user code, new dependencies or separate Studio renderer. CPU remains canonical and default; explicit internal runtime opt-in, no production activation yet. GPU context creation/readback failure falls back to existing CPU path. Actual hardware acceleration and speedup are NOT claimed; headless CI uses SwiftShader to qualify shader logic.
- web/src/lib/studioEffects.ts: existing applyEffect dispatch uses the optional shader provider, then CPU fallback. New tests compare all four effects at three strengths, alpha, opaque/partial RGB tolerance, default-disabled and unavailable-context fallback.
- server/src/studio-visual-inspect.ts: approximate alpha>=0.5 bounds, center and occupied area for transparent assets, reported through existing read-only project reader. Not semantic recognition; opaque/empty images give no framing proposal.
- server/src/studio-visual-framing.ts: optional cutout border trim, explicit padding 0–20%, every nonzero-alpha pixel preserved; crop coordinates relative to pre-trim local image; source and project unchanged. Existing video_studio_prepare_cutout accepts trim_margin_percent only after existing owner/version and enabled local-runtime checks. No cloud fallback. Tests cover soft alpha, bounds, padding, invalid input and cancellation.
- Dedicated .github/workflows/cs04-cs05-creative.yml includes real Chromium WebGL2 and local framing tests.

## Qualification gates
Check latest exact head of child PR. Parent #147's first tranche passed 48386448576, but inspect the latest parent and U2NetP job before promotion. New shader tests require actual WebGL2 context; do not convert to skipped mocks. Real browser/desktop GPU benchmark, texture memory measurement, context-loss/restore under load, color-management and end-to-end video parity must precede activation of GPU. Software shader qualification is not hardware qualification. No production flag changed. Local segmentation still requires verified model weights/license, runtime installation, CM07 central admission and actual private Docker qualification.

## Next
CS04.4 safe data-only custom LUT import (existing native project storage/validation), CS04.5 masking and tracking, CS04.6 transitions, CS04.9 true preview/export performance. CS05.5 visual-language inference, depth, tracking and accuracy corpus using locally approved pinned models; reuse existing local runtime, no new editor. Read CS04-CS05-UNIFIED-HANDOFF.md, DEEPSEEK-HARNESS-TOOLKIT.md and issue #146. Keep code, test evidence, failures and next step in GitHub; no claim of production readiness.
