# WD01.1 — Immersive web design: provenance and qualification

Date: 2026-12-09. Base: 4c7efd7c846d13089e9d7aeefcf8090b4f197362. This is a text skill, not an installation of Scrollcraft. The five references below were inspected via GitHub; references identify observed upstream snapshots, not installed npm package versions.

| Project | Pinned source | Licence observed | Role |
|---|---|---|---|
| Scrollcraft | https://github.com/nateherkai/scroll-craft/tree/75d81f74e83692add18cd7a8a8e078b8a887a579/plugins/nateherk-design/skills/scroll-craft | MIT | Adapted design procedure; runtime deferred |
| Motion | https://github.com/motiondivision/motion/tree/a0edfa4242aa3571eaea010e258e702117a1be6e | MIT | Candidate animation runtime |
| Konva | https://github.com/konvajs/konva/tree/8d3668371fa3fbcfe320d15875e333befc405710 | MIT | Candidate visual layer editor |
| Sharp | https://github.com/lovell/sharp/tree/c9234b9b5c8a70b272a5468b008a2c86558039c0 | Apache-2.0 | Existing server dependency, 0.35.5 in base manifest |
| Playwright | https://github.com/microsoft/playwright/tree/01d957d00167a1b8c6f43c90299e804747facca1 | Apache-2.0 | Candidate browser qualification harness |

The Scrollcraft MIT licence is copied verbatim in the skill. No code or asset from the other four repositories is redistributed; retain package licences and notices when dependencies are introduced. Upstream Scrollcraft README says it has only been run on Windows. Linux compatibility is not established by this review. Its full engine, scripts and templates are not included. Do not treat this skill as its native plugin. No new runtime dependencies, credentials, API calls or external publication in WD01.1.

## WD02 acceptance contract (not yet implemented)
- A provider-neutral scene JSON with version, positive canvas dimensions, unique layer identifiers, asset reference, z-order, anchor and bounded travel; reject malformed and remote/untrusted asset references by default.
- One authored demo with at least three independent synthetic or supplied planes and real semantic text, normalized scroll progress, deterministic start/middle/end transforms and reduced-motion static fallback.
- Local-only preview; no API, paid asset generation, external assets or tracking. Keep customer assets in their authorized project; never use private SKLUBS data for collective learning.
- Browser tests at 390x844 and 1440x900: initial/middle/final positions; verify independent movement, no page horizontal overflow, text visible, no console/page errors, keyboard CTA and reduced motion. Save screenshots for human review; no visual-quality claim without inspection.
- Introduce Motion only if needed for the runtime, Konva only for editor work, reuse Sharp where appropriate, and pin any new package in the lockfile after verifying compatibility. Use existing browser checks where suitable.
- Report test commands and actual results separately from planned tests; no production deployment before review.

## WD01.1 verification
Run the repository's skills-library test suite, typecheck, and relevant documentation/size checks in a real checkout. A GitHub commit alone does not establish a passing test result.
