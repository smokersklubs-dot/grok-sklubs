# WD02.3.1 — Layer and cinematic timeline editor

Standalone prototype based on WD02.3. Actual Konva and Motion dependencies, exact lockfile retrieved from successful Linux CI artifact 16278591416 (run 48292066446, git blob 115e304c6e0b045c61dcd063e006fa16a8c0d8b2). Ubuntu 24.04 CI now uses npm ci.

## Run
Node 22: npm ci --workspaces=false; npm test; npm run build; npx playwright install chromium; npm run test:browser. From this folder, generate the demo via mkdir -p artifacts && node ../timeline/demo.mjs artifacts/horizon-export, then node export-browser.test.mjs. Serve dist/ through a local HTTP server.

## Editor
Original layer editing, 50-entry scene history, drag endpoint, opacity/order and JSON import/export remain. Enable cinematic mode to lock base layer properties and create or replace keyframes for x/y, opacity, rotation and uniform scale at the scrubber position, select key markers, remove keys, rescale duration and save/load a combined scene and timeline JSON. Konva receives sampled transforms; Motion drives playback. Explicit manual scrubbing is available with reduced motion. Cinematic edits do not enter the base scene undo history. Imported assets are restricted to the three bundled original SVG files. Multi-scene editing is not yet exposed graphically; sequence export remains a separate CLI prototype. No new dependencies, external API or production integration.

## Evidence
The parent commit 43df91fa28fa457f978810da275db1bc932013cf passed 34 unit tests, installation, compilation and the original editor's Chromium browser tests at 390 and 1440 px. Both screenshots in its CI artifact were visually inspected: controls were visible and the page fit the viewport. The new timeline and export-browser assertions in this branch require a fresh CI run before declaring qualification. No merge or deployment.
