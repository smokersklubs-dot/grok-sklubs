# CLAUDE CODE — MISSION DE FINITION SKLUBOT / PREMIUM X-FIELD / STUDIOS
Date: 2026-12-09
Repo: https://github.com/smokersklubs-dot/grok-sklubs
Starting PRs: #128 (Workflow) and #130 (Social Studio stacked)
Mandatory reading:
- docs/product/PREMIUM-LIGHT-XFIELD-STUDIOS.md
- docs/product/SM01-NATIVE-SOCIAL-STUDIO-DELIVERY.md
- docs/architecture/WF01-DS01-NATIVE-STUDIOS.md
- docs/prompts/CLAUDE-SKLUBOT-XFIELD-WORKFLOW-SOCIAL.md

## Owner's design decision is final
Use the original owner-approved SKLUBOT mockups as truth. Keep the existing composition and every original page: Accueil, Conversations, Missions, Missions detail, Créations/Atelier, Connaissances/Mémoire detail, Agents, Applications. Keep original icons, pastel mascots, primary bleu nuit button, lilac/pink/mint accents, warm pearl/cream backgrounds, status colors and all existing tokens. Do NOT replace them with a black neo-cyberpunk dashboard, alien color palette, generic photos or unrelated features. Maintain the optional dark theme.

Signature **Premium Light X-Field**: subtle diagonal X rays in the ambient header region, atmospheric depth, tiny pastel glows, layered premium panels, soft edges and refined motion. Build progressively using existing CSS tokens, no new hardcoded color system. Create a reusable, tokenized design effect library with:
- background X-field gradients, understated light shafts and parallax only where unobtrusive;
- card elevation/rim-light, contextual hover lift <=2px and clear keyboard focus ring;
- node connector progress flow in Workflow Studio, real statuses not decorative success;
- page transitions 120–220 ms, buttons states, opt-in content reveal;
- existing companion subtle idle/working/listening animations (never replace assets);
- resizable inspector, fullscreen studio, responsive cards, stable navigation and draft preservation;
- graceful fallback on mobile/slow devices, respects prefers-reduced-motion and forced-colors.
Do not globally install WebGL or run costly animations on every page.

## REAL functionality — not buttons and screenshots
P0 complete Workflow Studio using existing PR #128: validated graph, versioned SQLite CRUD, real dry-run; next implement typed graph editor, persisted execution queue, cancel/retry/timeout, idempotency, exact run-node-payload approval and a working user-authorized end-to-end test. Reuse scheduler.ts, automations.ts, routines.ts, flows.ts, workboard.ts. No customer-facing n8n engine unless commercial license; owner-only n8n may remain isolated.

P0 complete Social Studio using PR #130: server-backed CRUD UI already exists and should be tested first. Next implement tenant-scoped **Postiz** connection, encrypted per-account OAuth/API keys using current vault, integration listing, connected account permissions, provider content validation, actual scheduling via documented API, confirmation IDs, status readback, cancellation, retry guard against double-posting, approved content hash and tamper-proof audit. API docs: https://docs.postiz.com/public-api/integrations/list and https://docs.postiz.com/public-api/posts/create. Never copy Postiz AGPL code into the SKLUBOT native commercial app without legal clearance. If no provider credentials, keep publishing disabled (do not mark delivered); test isolated adapter with mock server.

P1 integrate native Design Studio without duplication: exact Open Design commit/license matrix, existing brandkit.ts and artifact-design.ts, WD02 canvas/layers/motion and templates, working file edit/preview/version/export. Do not fork a new application; reuse current project editor. Also link Video/Motion, 3D/Game and Developer studios to THEIR EXISTING tested engines, without pretend features. For Higgsfield (Xfield provider): provider optional for creative media generation only, explicit consent and cost controls; UI X-Field background remains free/local.

## Navigation structure
Preserve existing main navigation entries. Add an accessible **Production** group using the current sidebar shell:
- Automatisations — Workflow Studio
- Social Studio
- Design Studio
- Video & Motion Studio
- 3D & Game Studio
- Developer Studio
Keep original resources and pilotage; route existing pages to existing modules. No misleading dead links; unavailable features show honest setup screen or aren't surfaced as delivered. For mobile, preserve Plus drawer and large touch targets.

## User journey acceptance
An authenticated user can ask an agent to prepare seven posts -> agent creates editable workflow + social drafts -> design assets prepared using existing creative tools -> exact user review of content/account/schedule -> owner approves -> provider receives scheduled post once -> Postiz returns ID -> verified calendar shows scheduled/published state -> analytics only if supported. Block external send if approval absent/stale; editing revokes approval. Recover from timeout without duplicates.

## Security / legal / quality gates
- Segregate all tenant data by server session and resource owner. Never leak or index SKLUBS data into global Deep Scanner/collective memory; separate explicit SKLUBS approval required for any private-space operation.
- No simulated numbers or fake 'Connected', 'Published', 'Operational' labels in production.
- No new API spend or paid service without explicit approval.
- Check every concurrent branch PR #111, #113–#130 before writing; do not overwrite work by other agents.
- Run server/web full tests and typechecks, palette/contrast/responsive/a11y, migration, two-account security, restart and HTTP/browser tests. Record exact commands, outputs and GitHub Actions links.
- WCAG 2.2 AA: keyboard and focus, label accessibility, contrast 4.5:1 for body text, ~44px mobile targets, 320px width and reduced motion.
- CI failures need fixes rather than promises. Verify real files and actual render/output.
- Work on dedicated PRs. NO merge main, NO production deploy, NO budget change until authorized.

## Report
Deliver a results table by module: code committed, tests run + passed, browser E2E verified, real external provider tested, deployed. Links to each PR/SHA and failed test are mandatory. Never claim anything 'finished' just because a document or screenshot exists. If Postiz connection unavailable, label it blocked and continue with all offline pieces and tests.
