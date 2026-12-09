# WD02.1 — Horizon: provider-neutral layer prototype

Standalone proof of concept, not yet integrated in the Sklubot application or artifact runtime. Original SVG assets only, no network image provider, no API key or new npm dependency. The scene validator constrains dimensions, layer count, identifiers, local relative asset paths, unique z-order, opacity, anchor and travel. It is not a file-content sanitizer: imported SVGs and other untrusted assets must be independently validated before any future import feature. The demo has three independent visual planes and a semantic HTML text/CTA plane.

## Run locally
From this directory:
- `node --test scene.test.mjs` (Node 22).
- `python3 -m http.server 8000 --bind 127.0.0.1`, then open http://127.0.0.1:8000/ in a browser.
- Optional browser checks: on an isolated Linux test machine with Python Playwright and /usr/bin/chromium already installed, run `python3 browser-test.py`. The current harness is for the isolated test environment (Chromium without sandbox); do not use that mode for browsing untrusted content or deploying the application. Adapt the harness to the normal sandboxed CI browser before integration.

## Evidence (2026-12-09)
- Node v22.16.0 on Linux: 9/9 unit tests passed.
- Browser test attempted; navigation to the local test server returned ERR_BLOCKED_BY_ADMINISTRATOR. No browser assertions or screenshots were obtained.
- Seven Git blob hashes checked against the local source files after upload: identical.
- No new application dependencies, provider calls, merge or deployment.
- WD01.1 is separately reviewed in PR #111; this branch is independently based on main at 4c7efd7c846d13089e9d7aeefcf8090b4f197362.

## Next
Qualify browser render and accessibility in ordinary Linux CI, then integrate the tested core with the Sklubot artifact system. Motion can be added for richer timelines; Konva belongs in the visual editor. Reuse existing Sharp for controlled image preparation. No claim of compatibility with those libraries until installed and tested. Keep all customer assets out of the public repository and collective learning.
