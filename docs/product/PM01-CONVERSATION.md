# PM01.5 — Conversation Master / A2 streaming

Verified GitHub metadata (2026-12-08). Reference SHAs identify research snapshots, not installed packages.

| Repository | Reference SHA | Declared license | Last push |
|---|---|---|---|
| [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui) | `d74241ac6a5d2aa628864353f42e04803993c808` | MIT | 2026-12-08 |
| [vercel/streamdown](https://github.com/vercel/streamdown) | `5b843423ab7ed7cd46b7eaab015b16a1baecd186` | NOASSERTION | 2026-12-08 |
| [remarkjs/react-markdown](https://github.com/remarkjs/react-markdown) | `f9ca66ec73d218127bff56b41a583bba1fb96125` | MIT | 2026-10-03 |
| [transloadit/uppy](https://github.com/transloadit/uppy) | `e5af57c84c3bc4da3d314332394e35a227dba9b2` | MIT | 2026-12-08 |
| [recharts/recharts](https://github.com/recharts/recharts) | `8826aae49899e1d8a5bb244460843eb88855694f` | MIT | 2026-12-08 |
| [microsoft/monaco-editor](https://github.com/microsoft/monaco-editor) | `e9e9150579fa9c3681559eb8370e8df10d9f01b3` | MIT | 2026-12-08 |
| [ueberdosis/tiptap](https://github.com/ueberdosis/tiptap) | `9d52ccb7888c0c63dcabaef69b03f29c1bf9e0e3` | MIT | 2026-12-08 |
| [TanStack/virtual](https://github.com/TanStack/virtual) | `35112b84bb857917925c47486ecc294a43f185aa` | MIT | 2026-12-07 |

## Integration decisions
- Assistant UI: prefer isolated component reuse or adapters, not its complete runtime. Verify published React 19 compatibility and licenses before pinning a package.
- Streamdown: license metadata unresolved; inspect actual package licenses, optional plugins and remote asset behavior before any import. Existing stableMarkdown + marked + DOMPurify is the baseline. Do not remove sanitization, external-image blocking, math handling or artifact sandbox.
- TanStack Virtual: benchmark first, use stable row keys, variable heights, restore anchor by sequence, preserve keyboard access, find-in-chat, selection, screen reader reading, step folding, thread jumps and earlier pagination. Keep a nonvirtual accessibility path if necessary.
- React Markdown is an alternative, not a second renderer by default. Uppy, Recharts, Monaco and Tiptap belong to later tracks; no installation yet. Tiptap commercial extensions require separate review.

## Implemented native fixes
- A1: starter drafts preserve existing text across BotWelcome, FirstTaskIdeas and Onboarding; only explicit send launches mission. Six pure tests added.
- A2: expired scroll anchors cannot move viewport; reset on bot/generation change, explicit jump to search hit or latest message; ResizeObserver respects active reading anchor. Four pure tests added. These do not prove browser behavior or faster rendering.
- Review user scrolling during anchor hold and overlapping history requests; browser behavior may reveal additional issues. Do not claim transport reconnection is fixed by viewport changes.

## Claude/Codex qualification
1. Run existing web tests and typecheck, including starter-draft and stream-scroll-anchor tests. Check CI on exact head.
2. Browser synthetic fixture: fragmented Markdown, late-loading image, prepend history, bot switch, new generation, search jump, explicit bottom jump, manual scroll during hold, network disconnect/reconnect, duplicate and reordered events. Check 390/1440 px, both themes, keyboard and screen reader behavior. Verify explicit send and no paid model calls in fixture.
3. Inspect native event transport and replay/deduplication before changing it; simulate dropped/repeated/out-of-order frames and generation changes. Record expected vs observed row count and final text.
4. Benchmark 100/500/2000 rows and fixed synthetic chunks on same device; measure render commits, p95 frame time, long tasks, DOM nodes, heap and input responsiveness. Compare native baseline with isolated Assistant UI, Streamdown (only after license approval), TanStack Virtual experiments. No claimed speedup without measurements.
5. Record package versions, lockfile, security/license review and bundle delta before production adoption. Preserve existing behavior; no paid services, SKLUBS data, production or main merge. PM04 3D office excluded.
6. Next PM01.5-B Attachment Center: audit existing uploads, failure recovery, quotas and preview isolation; evaluate Uppy only where justified.

Status: source corrections and tests committed; external reference qualification is metadata only; no dependency installed, browser benchmark or actual streaming transport qualification performed in this intervention.
