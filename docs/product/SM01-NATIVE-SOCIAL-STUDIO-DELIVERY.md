# SKLUBOT — SM01 native Social Studio : integration & acceptance | 2026-12-09

## Delivery on this branch
The branch `feature/sm01-native-social-studio` was created from the current `feature/wf01-ds01-native-studios` (PR #128) head. It is a **stacked branch**, NOT a merge into main.

New code:
- `server/src/social-draft-store.ts`: persisted owner-scoped SQLite drafts; validated content, revision history, optimistic concurrency (409) and deletion.
- `server/src/social-draft-routes.ts`: authenticated REST for drafts, history, and honest disconnected provider status.
- `server/test/social-draft-store.test.ts`: seven SQLite unit tests for persistence, multi-user isolation, conflict, validation, history and restart.
- `web/src/components/SocialStudio.tsx` + `.css`: responsive UI; create, edit, save, delete, versions, preview; draft calendar, unavailable-state tabs.
- `web/src/components/PremiumXField.tsx` + `.css`: reusable token-based ambient backdrop, no added colors/WebGL/cost.
- `server/src/routes.ts`, `web/src/App.tsx`, `web/src/store.ts`, `web/src/components/Sidebar.tsx`: integrate with the existing authenticated app shell.

## What is actually functional in the code
- Draft and edit persisted to server-side SQLite; survive reload and server restart once mounted.
- Multiple users cannot read or change one another's drafts through store owner checks.
- Every save advances a revision; stale saves are rejected; historical JSON revisions are retained.
- Real draft calendar of requested dates, explicitly NOT scheduled publications.
- Provider status always reports disconnected and publishing disabled, until the proper credential+provider adapter is built. No fake social metric or success badge.
- X-Field is decorative, pointer-events:none, token palette, light/dark compatible, reduced-motion and forced-colors aware.
- No Postiz source code, no n8n code, no paid API or external calls.

## Security / limits
100 drafts per account; max 4000 text chars, 100 title chars, 1500 alt chars, 32 KiB JSON; allowed platform list; ISO offset-aware planned date; at most 30 retained history versions. Only `draft` status may be written. Server derives owner ID from authenticated session, never user input. Don't leak external provider API keys to browser. Avoid collecting SKLUBS content into Deep Scanner/collective memory.

## Required verification (not yet run)
```bash
cd server
npx tsx --test test/social-draft-store.test.ts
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
Also manual/browser E2E: create -> edit -> save -> refresh -> select -> history -> stale revision failure -> delete, mobile width 320px, full keyboard path, reduced motion, light/dark. Two-account isolation on real logged-in sessions. No tests may be claimed passing until run.

## Next functional gates / NOT delivered yet
1. Postiz connection (per tenant, server-side secrets vault): implement Postiz OAuth/API-key integration in isolated adapter, verify GET `/public/v1/integrations` and GET `/public/v1/posts` with authorized test account. Official public API docs: https://docs.postiz.com/public-api/integrations/list and https://docs.postiz.com/public-api/posts/create.
2. Actual scheduling: `POST /public/v1/posts` ONLY after verified connector scopes, immutable content+account+schedule fingerprint, authenticated owner approval and idempotency strategy. Reconcile ambiguous timeouts instead of retrying blindly.
3. Persist provider IDs/attempt logs; verify status via provider read-back, safe reschedule and cancellation. Implement account disconnect, security audits and refusal rules.
4. Approval UX across creators/owner and agent workflow integration. Agent may draft; may not self-approve or publish.
5. Connect Design Studio media library, Video Studio, mission orchestration and social metrics only where provider API returns real values.
6. Replace disconnected placeholder tabs with real campaigns, connected accounts, calendar of actual provider posts and analytics. No numeric sample data in production UI.

## Other studio and UI roadmap
Original user-approved mockups remain the reference. Existing pages must not be redrawn wholesale. Add UI navigation for Design, Video & Motion, 3D/Game and Developer ONLY when their actual working modules can be connected. Reuse WD02/CS01/CS02 and existing app modules without duplicating editors. Add premium X-Field effects across screens incrementally with visual-regression snapshots, performance budgets and WCAG 2.2 AA.
