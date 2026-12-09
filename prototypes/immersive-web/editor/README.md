# WD02.2 — Advanced Layer Editor

Standalone experimental editor stacked on WD02.1 (PR #113). Imports actual Konva and Motion packages, not CDN placeholders. Package versions 10.13.0 and 15.0.2 respectively are read from upstream commits 8d3668371fa3fbcfe320d15875e333befc405710 and a0edfa4242aa3571eaea010e258e702117a1be6e. Their MIT licence texts are kept under licenses/. Exact npm publication, transitive dependency lockfile, install, bundle and browser behavior remain to be verified. No changes to the main app dependency manifest.

## Local qualification
Use Node 22. From this folder, run npm test (no dependencies needed for model tests), then npm install, npm run build, npx playwright install chromium, npm run test:browser. Serve dist/ using a local HTTP server to explore manually. The workflow qualifies this path on Linux. Before merge, commit the generated package-lock.json and switch the workflow to npm ci after review.

## Features
Layer selection, order, opacity and normalized X/Y travel; dragging the selected layer at timeline end changes its endpoint; numeric controls, Motion playback, stop and manual scrub; reduced-motion disables autoplay; 50-step undo/redo; validated JSON import/export. Only bundled, original SVG assets are accepted. No image upload, arbitrary remote assets, external service, paid provider or persistence beyond explicit export. The editor modifies travel rather than static position; no resize, rotation, keyframe curves or integration with chat artifacts yet. Full layer images are rendered on a bounded stage; this is an implementation candidate, not an asserted visual validation.

## Qualification status
Local npm registry DNS failed (EAI_AGAIN), so installation and browser runtime are pending CI. Linux Node 22.16.0: 18/18 unit tests passed (9 scene + 9 editor), independently of Konva/Motion. Source hashes are checked after upload. No deploy or merge. Keep customer assets private and outside shared learning.
