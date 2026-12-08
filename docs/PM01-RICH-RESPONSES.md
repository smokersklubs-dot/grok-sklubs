# PM01.5-C — Rich Responses / Claude handoff
## Baseline
PR #103, release/product-master, baseline 0ab06465eff20ff35123caf3e63931422df51f39. Read CLAUDE.md first. Existing README and docs/ARTEFACTS-REACT.md describe private versioned React artifacts, esbuild isolation, existing chat cards and streaming. Keep these; declarative inline blocks are complementary, not another arbitrary-code runtime. Full source audit pending.
## C01 delivered
web/src/rich-response/contract.ts (cd1509d): dependency-free version 1 contract, text/metric/table/group, strict keys, bounded depth/count/strings, rectangular tables. Accept only decoded JSON from a size-limited transport. Treat strings as text, never HTML. No URLs, code, events or tools in v1.
web/scripts/rich-response-contract.test.mjs (94e53b2): positive and rejection fixtures. Tests written, not executed. No runtime wiring yet.
## Claude implementation checklist
1. Inspect actual message types, storage, SSE reducer, existing Markdown/card renderers, and provider tool schemas; document paths and reuse points. Check for collisions with existing structured contracts.
2. Run node --experimental-strip-types --test web/scripts/rich-response-contract.test.mjs on repository Node version; npm run typecheck; npm run test -w web; npm run build. Record actual outputs. Add fuzz, malformed JSON, payload byte cap and sparse-array/non-JSON boundary cases as appropriate.
3. Build typed React registry for four block types, escaped text, accessible tables, responsive layouts. No raw HTML, eval, network or custom JSX. Add unknown-version fallback to ordinary text. Preserve existing cards, attachments and artifacts.
4. Integrate server validation before persistence and client validation before rendering, owner-scoped access, feature flag default off. Use existing message IDs and streaming lifecycle; commit only complete validated blocks; deduplicate replay and preserve ordinary text on failure. Never interpret markdown fences as executable instructions.
5. Introduce stable block IDs and versioned state/patch protocol in a reviewed schema revision before interactive controls; persist user state separately from model output, with optimistic concurrency and explicit authorization for external actions.
6. Browser tests: desktop/mobile, reload, reconnect, malformed responses, accessibility, large tables, cross-account isolation and legacy conversation regressions. Use synthetic data only.
## Roadmap
C02 charts (Recharts/ECharts), C03 tables (TanStack), C04 forms (JSON Forms), C05 calculators (bounded expression AST, no eval), C06 diagrams (Mermaid/React Flow), C07 maps (MapLibre, no automatic private location transfer), C08 timeline, C09 comparison, C10 dashboards, C11/C12 reuse existing sandboxed React artifacts, C13 export, C14 security, C15 persistence, C16 mobile/performance. Repositories are candidates, not verified or approved dependencies: pin commits, review licenses/transitive dependencies and benchmark before adoption.
## Gates
No merge, deployment, paid calls or new 3D office. SKLUBS private data excluded from Deep Scanner, collective memory and other users. Report separately coded, tested, integrated and production-qualified. Add handoff links to current product master index after locating it. Do not claim parity with commercial assistants without evidence.
