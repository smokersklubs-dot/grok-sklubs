# FIN03 Pixel Close — qualification candidate (not release)

> **Update 2026-12-13 (receipt completed):** the candidate screens are now the default views on `main`
> (no build flag; `destinations.test.mjs` asserts this). The live receipt script captures all six screens
> against a real authenticated account and passed 6/6 locally (Applications detail recorded as
> `skipped-empty` on a synthetic account with nothing connected; Agents profile notes the known dangling
> `GET /api/night-shift` 404 in `knownFailedRequests` instead of hiding it). Pixel comparison against the
> owner references (`scripts/pixel_close.py`) is still separate and not claimed here.
Base: main after merged PRs #159 and #161. PR #162 is a draft; no merge or deployment.
The original AppsView, KnowledgeView and AgentsView are now wired to the authenticated shell behind the build-time flag `VITE_FIN03_PIXEL_CLOSE_CANDIDATE=1`. Existing native panels are retained when the flag is off; pilotage stays on CommandView with a distinct Agents route. Historical styles are imported only for qualification. No new visual design, fake data, database or provider.
`SKLU_QA_ORIGIN=http://127.0.0.1:8080 SKLU_QA_STORAGE_STATE=/private/qa-session.json SKLU_QA_COMMIT=$(git rev-parse HEAD) SKLU_QA_SYNTHETIC_ACCOUNT=1 node web/scripts/pixel-close-live-receipt.mjs /tmp/sklu-captures`
Use only an isolated test account with synthetic records; build the actual app using the explicit flag. Four actual routes are captured, two are explicitly blocked until native mission/creation adapters are complete. No pixel pass is claimed by this script. Run scripts/pixel_close.py with the six exact owner references and real captures when all six exist. The script must return nonzero until both remaining views and comparison are complete. Separate checks are still required for all permissions, native OS/physical devices, and reference coverage. Do not copy references as candidates.
The seven owner originals were retrieved and all seven SHA-256 values matched the existing manifest, including both identical cropped Knowledge references. All six 1320x826 crop hashes match scripts/pixel_close.py. No binary upload to GitHub was performed because the connected text/Git blob interface cannot consume the recovered container files directly; no new baseline has been substituted.
