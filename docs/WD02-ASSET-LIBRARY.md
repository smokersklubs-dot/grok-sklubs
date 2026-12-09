# WD02.4 tranche 2 — Private temporary visual asset library

Prototype server modules, not yet mounted in the main application. Uses Sharp processor from PR #120 and no new dependencies. An authenticated parent must set the trusted user context; the route factory never accepts owner IDs supplied by request bodies or query parameters.

- Import raster, optimize and return metadata; list, retrieve, remove and clear per account.
- Private in-memory cache: 32 images and 16 MiB per account, 64 MiB total, 30-minute lazy expiration; two simultaneous native jobs globally and one per account. No original file or metadata persisted. Clear discards the result of an in-flight job; native execution is not interrupted.
- Alpha mask application creates a new PNG without modifying the source. AVIF output is export-only; use PNG/WebP for masks.
- Bounded binary request reader, no arbitrary URLs or filesystem paths, no external service. Responses private/no-store. Nine new tests cover service and route contracts, including cross-account isolation and resource limits.

Limitations: no durable storage, no account-deletion wiring, no graphical upload or brush editor, no automatic segmentation. Production integration requires the existing authenticated/CSRF middleware, a limit on concurrent request body reads, account lifecycle hooks, abuse/rate controls and resource budgets. No user-provided images were used in development. Native Sharp execution and route tests require CI. The eventual worker adapters must reuse the private resource guardian and explicit account authorization; no customer image is indexed or sent to collective learning.