# WD02.4 tranche 2 — Private temporary visual asset library

Prototype server modules, not yet mounted in the main application. Uses Sharp processor from PR #120 and no new dependencies. An authenticated parent must set the trusted user context; the route factory never accepts owner IDs supplied by request bodies or query parameters.

- Import raster, optimize and return metadata; list, retrieve, remove and clear per account.
- Private in-memory cache: 32 images and 16 MiB per account, 64 MiB total, 30-minute lazy expiration; two simultaneous native jobs globally and one per account. No original file or metadata persisted. Clear discards the result of an in-flight job; native execution is not interrupted.
- Alpha mask application creates a new PNG without modifying the source. AVIF output is export-only; use PNG/WebP for masks.
- Bounded binary request reader, no arbitrary URLs or filesystem paths, no external service. Responses private/no-store. Nine new service/route tests cover service and route contracts, including cross-account isolation and resource limits.

Limitations: no durable storage, no account-deletion wiring, no graphical upload linked to the server, no automatic segmentation. Production integration requires the existing authenticated/CSRF middleware, account lifecycle hooks, body-read deadlines, abuse/rate controls and resource budgets. No user-provided images were used in development. Native Sharp execution and route tests require CI. The eventual worker adapters must reuse the private resource guardian and explicit account authorization; no customer image is indexed or sent to collective learning.

A separate browser-only mask editor is included at prototypes/immersive-web/asset-editor/. Serve that directory over HTTP on loopback. It normalizes a selected local PNG/JPEG/WebP to at most 1024 px, supports erase/restore by mouse, touch or keyboard, and exports a normalized PNG, binary alpha mask and transparent PNG. The browser never uploads the image. Four pure mask model tests are included in Linux CI; the editor's visual behavior and the transfer to the server library are not yet qualified.

Verification: Node.js 22.16.0 Linux, 38/38 cumulative pure unit tests (34 previous and four mask tests). Both new tested module blob hashes match the local files: mask.mjs abcfeca9e607168f00f86c258bbc7c8956ca7753, mask.test.mjs 47f9d62cd1ca3281619a62e9cfaa1cb3c3376115. No native Sharp or route test result available yet.