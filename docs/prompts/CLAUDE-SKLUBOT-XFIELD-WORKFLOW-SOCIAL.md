# MISSION CLAUDE CODE — SKLUBOT PREMIUM LIGHT X-FIELD + FUNCTIONAL STUDIOS

Date: 2026-12-09
Repository: https://github.com/smokersklubs-dot/grok-sklubs
Starting PR: https://github.com/smokersklubs-dot/grok-sklubs/pull/128
Canonical contract: `docs/product/PREMIUM-LIGHT-XFIELD-STUDIOS.md`
This is an implementation mission, not a UI moodboard or a documentation-only task.

## Non-negotiable artistic decision
Keep the approved, **light/friendly** SKLUBOT mockups: original sidebar, all original colors, original companions, current cards and workflows. Improve existing screens, don't replace them. The dark futuristic mockup is only a depth/motion reference. Light X-Field = restrained pastel diagonals, translucent premium layering, soft depth and tiny motion. Use **existing** design tokens from `web/src/styles/tokens.css`, do not invent brand colors or add hardcoded hex. Keep the existing dark theme as an optional user preference.

## FIRST: audit, no duplicates
1. Read `docs/product/PREMIUM-LIGHT-XFIELD-STUDIOS.md` and `docs/architecture/WF01-DS01-NATIVE-STUDIOS.md`.
2. Read current `main` and all relevant open PRs including #111, #113–#124, #125–#128; inspect changes in parallel branches for WD02, creative, UI shell and Studio.
3. Run real server/web checks; check PR #128 CI. Fix any build/typecheck/test errors on its own branch before adding more. Preserve author work from parallel branches.
4. Inventory feature vs planned: automated schedules, `automations.ts`, `flows.ts`, `scheduler.ts`, `routines.ts`, `workboard.ts`, `connectors.ts`, `brandkit.ts`, `artifact-design.ts`, `VideoStudio`, `WorkspaceDock`, design and 3D engines.
5. Produce current evidence with exact paths and commit SHAs; never infer that files in a PR are deployed.

## P0 — finish working Workflow Studio
Existing PR #128 contains graph validation, durable SQLite draft revisions, authenticated CRUD routes, dry-run planner, first functional React page and sidebar entry. Fix defects, test with a real logged-in session, check mobile, light+dark, 2-account isolation, optimistic edits, restart, invalid graphs. Build next:
- Visual node editor with `@xyflow/react` MIT if dependencies and repo-wide checks permit (keyboard + screen-reader).
- Strong schema of 6 node kinds, triggers, conditions, parallel branches, controlled loops, error branches, scoped secrets.
- Transactional workers with persisted executions / jobs, cancellation, retry, lease recovery, quotas and audit.
- Proof of idempotency, external-action approval and approval revocation after draft edits.
- Use current SKLUBOT permissions and agent infrastructure. Never enable external actions merely because an agent created the draft.
- Run a genuine authorized end-to-end workflow; capture run IDs and screenshots/log evidence.

## P0 — build Social Studio for REAL (Postiz-like)
- Build a native Social Studio view in existing app shell. All controls must invoke validated APIs, not sample/demo handlers.
- Calendar week/month, social account auth status, drafts, content composer, media library, previews, approval panel, campaigns, queue, scheduled/published/failed lists and reporting.
- Server-side Postiz adapter to a distinct user-authorized, isolated instance; use documented REST/MCP interfaces and official social OAuth. Check actual versions/endpoints instead of guessing. Encrypted credentials stored in existing vault, never frontend/localStorage. Postiz AGPL source is not to be pasted into SKLUBOT.
- Fetch real connected accounts and platform permissions; prepare/revise drafts; route to explicit owner approval for each external publish; publish only after approval; use immutable content hash, idempotency key and provider response reconciliation. Network failure must not create duplicates.
- Support disconnect/revoke, audit, rate limit, error recovery, per-user account isolation and honest status labels.
- Prove with a real permitted test social account and capture the provider post ID/verification; if credentials are unavailable, implement a fully automated adapter test harness but label live production integration as BLOCKED, never as done.
- Connect Social Studio with workflows, agents, missions, Design Studio, media and the shared calendar.
- No fake metrics; mark unavailable metrics unavailable.

## P1 — build Design Studio & creative interoperability
- Audit `https://github.com/nexu-io/open-design` exact revision, license matrix (Apache-2.0 root but per-skill exceptions) and dependencies.
- Integrate compatible skills/design systems/preview/export selectively with `artifact-design.ts`, `brandkit.ts` and existing WD02 layer engine rather than deploying a second product or duplicating editors.
- Make editable document/canvas, image/text/layer selection, guides, undo/redo, versions, brand styles, import/export and verified outputs real. Connect AI draft edits to human review.
- Preserve existing Video & Motion pipeline; no duplicate video player/exporter. Connect existing 3D/Game and Developer Studios as their functional engines become eligible.
- Higgsfield is **optional** for generating assets/effects, not an always-on premium background. No provider expense without opt-in.

## P1 — Premium X-Field UI (real CSS and lightweight effects)
- Reuse **exact existing colors** and fonts. Keep avatar size/identity, spacing, nav labels and accessibility.
- Use opt-in CSS (existing `WorkflowStudio.css` is initial reference): diagonal ambient halos, soft highlights, layered panels, elegant hover+focus, restrained scroll/state transitions, subtle connectors, selectively animated status indicators.
- Build a reusable background layer `PremiumXField` and design tokens `--xfield-*` referencing existing tokens, not arbitrary hex or brand changes.
- A/B compare every changed screen against the user-approved SKLUBOT screenshots: Accueil, Missions list/detail, Créations/Atelier, Connaissances/memory detail, Agents, Applications.
- Add navigation with PRODUCTION group (Automatisations, Social Studio, Design Studio, Video & Motion, 3D & Game, Developer Studio), but only advertise functions actually available; otherwise surface their honest setup/coming state with an actionable explanation, not fake button success.
- Mobile 320px, accessible tabs, 44px-friendly touch targets, keyboard paths, clear focus, screen readers, high-contrast forced colors, `prefers-reduced-motion`; preserve performance, dark mode and translations.

## P2 — interaction contract
From SKLUBOT chat: “Crée 7 posts pour la semaine et programme-les” -> agent draft workflow -> Design assets -> social content draft -> owner reviews exact payload and account -> schedule via connected social provider -> provider returns real ID -> calendar verifies status -> stats where authorized. On error: persistent trace and retry without duplicate. No implicit approval on behalf of user.

## Quality gates & status
Run (at minimum):
```bash
cd server
npx tsx --test test/workflow-draft.test.ts test/workflow-draft-store.test.ts test/workflow-preview.test.ts
npm run typecheck
npm test
cd ../web
npm run typecheck
npm run build
npm run check:palette
npm run check:contrast
npm run check:responsive
npm run check:a11y
```
Then add actual HTTP integration, E2E UI, concurrency, restart and external-provider mock/live tests. Fix before calling a tranche complete.
Document test command/output, GitHub Actions URL, failure evidence, proof files and screenshots. Keep separate results for implemented / tests passing / real provider tested / deployed.
Keep `main` untouched; dedicated branches and draft PRs. No new paid API, deployment or merge without explicit owner approval. Do not copy n8n code (Sustainable Use License restrictions for commercial embedding) nor Postiz AGPL code into the SKLUBOT proprietary codebase without rights review. Protect private SKLUBS data: absolutely no Deep Scanner or collective memory ingestion.

## Delivery format
Return, each work session:
- What changed (files and modules with commit SHAs / PR link).
- What now works *demonstrably*, and evidence (not only a screenshot mockup).
- What failed in CI, what's blocked by credentials/licenses, what remains.
- Which existing user-approved UI patterns/colors are preserved.
- Exact next safe implementation step with acceptance criteria.
Continue implementing until you reach a verified green branch or exhaust available tools. Never say you will work asynchronously or imply implementation is completed just because a plan exists.
