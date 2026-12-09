# WD02.3 — Advanced Animation & Cinematic Timeline Engine

This independent prototype builds on WD02.2, not on production main. No new package, paid API, remote image, or external provider. The timeline core has no Motion or DOM dependency; the existing Konva/Motion editor is not yet wired to these tracks.

## Contract
A timeline has version 1, duration 0.1–120 seconds, trigger scroll or time and up to 320 tracks. Each track targets one existing layer and one property: normalized x/y, opacity, rotation (degrees), or uniform scale. At most 128 strictly ordered keyframes per track. Easing belongs to the destination key: linear, in, out, inOut, hold. The original WD02.1 travel is the fallback where no track overrides it. Key insertion and replacement are immutable. Projects can be serialized and validated on load.

Sequences contain up to 24 clips, maximum total 600 seconds. Overlap is bounded by half of each adjacent clip's duration; zero is a hard cut. The sampler returns active clips and crossfade weights. Reduced motion samples the first frame. The standalone export currently accepts only the three bundled SVG assets and one trigger mode per sequence. It does not import untrusted image files or export arbitrary site markup. No visual editor for keyframes, trim, multiple tracks or scene transitions is connected yet.

## Run
From prototypes/immersive-web:
- node --test scene.test.mjs editor/model.test.mjs timeline/*.test.mjs
- node timeline/demo.mjs horizon-export (directory must not exist)
- python3 -m http.server 8000 --bind 127.0.0.1 --directory horizon-export
- Open http://127.0.0.1:8000/ in a browser. The generated static site uses local modules, images and project.json; it needs HTTP serving, not file://. Playback, scrub and scroll are coded; browser qualification remains pending.

## Evidence
2026-12-09: Node v22.16.0 Linux, 34/34 pure scene, editor-model, timeline and export tests passed (16 new). Demo export generated locally. Chromium visual tests not executed for this lot. WD02.2's GitHub Actions installed npm dependencies and compiled the editor, then failed at browser setup because Playwright 1.56.1 does not support ubuntu26.04-x64; its branch now pins Ubuntu 24.04. A dependency lockfile was generated as a CI artifact but has not been committed. No production merge or deployment. The next step is graphical track editing, browser qualification and integration of the timeline with the existing editor, followed by image processing.
