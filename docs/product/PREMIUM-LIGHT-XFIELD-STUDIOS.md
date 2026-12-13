# SKLUBOT — Premium Light X-Field & Native Studios
**Product design + functional acceptance contract | 2026-12-09**
**Status:** Approved visual direction / implementation in progress. This specification is **not** a release claim.
**Source of truth:** user-approved existing SKLUBOT screenshots, current UI, `web/src/styles/tokens.css`, `web/src/components/Sidebar.tsx`, `web/src/App.tsx`.

## 1. Non-negotiables
- **Preserve** existing page composition and the currently delivered screens: Accueil, Conversations, Missions, Créations, Connaissances, Agents, Applications, memory detail, mission detail, artifactual Atelier.
- Preserve the users' friendly pastel companions/avatars (Juno, Atlas, Nova, Rio, Sage, Pixel, Orbit, Mira as available). Never replace with generic business avatars or a dark neo-cyberpunk aesthetic.
- Respect existing UI tokens rather than importing a different palette. The canonical palette is declared in `web/src/styles/tokens.css`, including `--bg`, `--surface`, `--ink`, `--ink-fg`, `--highlight`, `--halo`, `--halo-2`, `--border`, `--text`, `--ok`, `--warn`, `--danger`, `--bot-*`. Primary action is currently **bleu nuit** (`--ink` / `--accent`), not an invented plum hex; companion accent lilac/rose/sky/mint.
- Retain the current React + TypeScript + Vite + Zustand shell and native modals. The nav and contextual panels must reuse current modules rather than fork copies.
- Keep actual product values from APIs. All counts, costs, posts, successes, equipment utilization and social followers in concept mockups are **illustrations**; do not hardcode them.
- No new paid API or uncontrolled provider invocation; Higgsfield (often written Xfield by the owner) is an OPTIONAL MEDIA PROVIDER, distinct from the **X-Field UI visual signature** below.
- All SKLUBS data remains private to SKLUBS. Absolutely no indexing to Deep Scanner, collective memory or cross-tenant user sharing.

## 2. Information architecture (progressive disclosure)
Preserve existing main navigation. Add a visible PRODUCTION group, without hiding existing mission, agent, or app access:
- Automatisations — Workflow Studio (now an API-backed **draft + dry-run** page, WF01 branch).
- Social Studio — social accounts, content composer, approval inbox, publishing calendar, campaign manager, history and analytics.
- Design Studio — assets, templates, creative briefs, interactive canvas, typography, layers, revisions, brand kits, exports.
- Video & Motion — existing VideoStudio, existing WD02 timeline, existing motion / render pipeline; connect, do not duplicate.
- 3D & Game Studio — existing 3D/game engines and companions, progressive functionality.
- Developer Studio — existing native developer / remote sessions / GitHub security gates.
Retain existing RESSOURCES / PILOTAGE capabilities (Connaissances, Créations, Applications, Commandement, Surveillance, À valider, settings) in sensible nav subsections, with mobile under an accessible “Plus” drawer. Users must be able to return to a conversation without losing drafts.

## 3. Premium Light X-Field design language
**Default light-first.** No permanent black HUD, excessive neon, black gradients, or inappropriate AI-generated person/profile.
1. Background: warm off-white, subtle diagonal X-field using layered pastel halo gradients from existing tokens, light virtual depth; 2–5% perceived opacity behind content, no text overlap.
2. Surfaces: quiet translucent-light floating panels, subtle specular top rim, shadows reusing `--e-1..3`, balanced with solid surfaces for legibility.
3. Motion: hover translation <= 2px; animated transitions 120–220 ms using existing `--dur-*` and `--ease-out`; no automatic large-scale parallax over text.
4. Contextual highlights: nodes, selected media and selected agents may gain a small `--highlight` ring; focused controls keep clear `--focus` outlines.
5. Status color semantics do not change: `--ok` green success; `--warn` yellow attention; `--danger` red error; violet is an accent, **not** a generic success status.
6. “Living companions”: reuse existing avatar assets and runtime motion, avoid re-generating identities. Motion should communicate real listening/working/waiting/error states.
7. Interactive studios use optional fullscreen, minimap, resizable inspectors, and accessible keyboard controls; never render decorative controls without real actions.
8. Responsive: mobile 320px upwards, tablets, desktop; avoid fixed 1600px canvases; keyboard-operable controls and labelled inputs.
9. Respect `prefers-reduced-motion`, forced colors, screen readers; maintain WCAG 2.2 AA target including contrast >=4.5:1 for body text, focus visibility and 44px-friendly touch targets.
10. Performance budgets: avoid heavy global WebGL; degrade to static CSS at reduced motion/low power; no startup LCP regression; no layout shift/scroll-jank due to background; avoid GPU-heavy 3D unless user opens that studio.
11. Existing dark theme remains supported; do not force light mode on existing dark-theme users.
12. Feature-flag opt-in on each page, start with scoped `WorkflowStudio.css` to validate before rolling out globally.

## 4. Workflow Studio (n8n-inspired, SKLUBOT-native)
**Existing base confirmed:** `server/src/automations.ts`, `scheduler.ts`, `flows.ts`, `routines.ts`, `workboard.ts`, connectors.
**Already on PR #128:** draft validation, SQLite revisioned persistence, authenticated CRUD API, pure dry-run preview, and first React workflow editor.
**Still required before anyone can execute a workflow:**
- Typed, versioned node and edge schemas; complete schema migration; graph editor via `@xyflow/react` (MIT) only after dependency audit.
- Persistent run states `queued`, `running`, `waiting_approval`, `paused`, `retrying`, `completed`, `failed`, `cancelled`; immutable execution evidence and step result.
- Workers with transactional leasing, idempotency, backoff, limits for loops and concurrency, replay protection, cancellation and restart recovery.
- Connector credential vault references, permission checks per tenant+agent+workflow+action, no secret value in the graph or logs.
- Human approval bound to run+node+payload hash; edits after approval revoke old approvals. External sends/posts/payment/deletion always gated and separately logged.
- Live visual logs, warnings, execution timeline, detailed failure handling.
- AI composer proposes **editable draft** only; never auto-activates or self-approves.
- Internal n8n instance may remain for owner-only integrations; do not embed n8n's engine in customer-facing SKLUBOT without appropriate commercial rights.

## 5. Social Studio (Postiz-inspired, operational conditions)
- One native SKLUBOT page, not an external app iframe presented as a native product.
- First-class `social_accounts`, `social_drafts`, `social_posts`, `approval_requests`, `publish_attempts`, `campaigns`, `media_assets`, `social_metrics`, all owner-scoped, audit logged.
- Connect Postiz through an isolated server-side REST / MCP adapter and configured **separate** Postiz deployment / service, with provider-specific API auth stored encrypted. **Postiz code is AGPL-3.0; do not copy it into SKLUBOT** without legal review.
- Use only Postiz's documented supported API operations; pin API version and test a real health/identity endpoint and integration listing before exposing buttons.
- Editing: draft text, emojis, links, ALT text, previews per platform, upload media from existing SKLUBOT library; checks for dimensions, ratio, platform character limit, format and OAuth scopes.
- Calendar: time zones, queued/scheduled/published/failed status, reschedule/cancel, provider response IDs and last verified provider status.
- Approval: distinct creator/reviewer, explicit owner approval, immutable payload hash, account ID, preview and scheduled time.
- Idempotency: a retry cannot schedule or publish the same post twice. Reconcile provider acknowledgement and ambiguous network timeouts.
- Analytics only where provider actually grants authorized API scopes. Show “Unavailable” rather than pretend followers/impressions exist.
- Genuine end-to-end acceptance: connected test account; owner drafts a post; another agent revises; approval requested; owner approves exact payload; post scheduled using real API; provider post ID returned; calendar shows verified status; no duplicate on retry; revoke connection cancels future actions safely.
- If no provider/account connected, show explicit setup state and disable Publish rather than fake success.

## 6. Design Studio (Open Design-inspired)
- Audit upstream exact commit SHA + licenses per file: Open Design root Apache-2.0, bundled templates/skills may include independent MIT/other licenses and NOTICE obligations.
- Reuse `artifact-design.ts`, `brandkit.ts`, existing WD02 layer editor, video/motion and preview engine; coordinate with open PR #111/#113–#123/#124–#127; no duplicate canvas.
- Editing of text/images/layers (selection, drag/resize, keyboard, undo/redo), templates, shared style system, brand kit, live preview, version history, export to actual supported formats with file verification.
- Let agents propose edits through reviewed transactions; no blind mutation of user creations. Multi-tenant ownership, authorized access only.
- Higgsfield optional resource provider for cinematic images/video and effects; confirm pricing and explicit opt-in before calls; local/no-cost render path remains available.
- Wallpaper / backgrounds / X-field must be selectable without breaking plain light mode.

## 7. Other studios and integration
- Video & Motion: enhance **existing** Timeline and audio/video edit path, real MP4 export with playable result and reproducible render.
- 3D & Games: reuse existing engine PRs, request live 3D proof, editor history and saved scenes; no false “fully integrated” label.
- Developer Studio: isolated Git checkout/workspace, authorized SSH sessions, persistent logs and terminal policies; reuse prior competitor-integration PRs.
- Universal workflow: chat prompt -> agent plan -> workflow draft -> user review -> creative resource -> social draft -> approval -> provider schedule -> verified success and report. This must pass a live E2E test.
- Notifications, mission updates and activity feed must reflect actual backend events.

## 8. QA and delivery definition
- Unit & typechecks: `cd server && npx tsx --test test/workflow-draft.test.ts test/workflow-draft-store.test.ts test/workflow-preview.test.ts && npm run typecheck && npm test`; web `npm run typecheck`, `npm run check:palette`, `npm run check:contrast`, `npm run check:responsive`, `npm run check:a11y`.
- Integration: two users (A/B isolation), approval bypass attempt, retry/idempotency and restart recovery, connected/unconnected network states, 320px mobile, dark mode and reduced-motion.
- Live proof: login -> real saved workflow -> page reload -> version history -> dry-run -> permission checks; later user-authorized real Postiz schedule -> remote ID -> externally verifiable status, without duplicate.
- Keep distinct statuses: **code written**, **tests passed**, **integration tested**, **deployed**, **customer-usable**. Never collapse them into “finished.”
- Do NOT merge into `main`, deploy, or enable any paid API unless explicitly authorized; work on dedicated branches/PRs with proofs. Report blockers instead of claiming functionality.
