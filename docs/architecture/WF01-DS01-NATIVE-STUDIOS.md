# WF01 + DS01 — Native Workflow & Design Studio | 2026-12-09

## Scope and evidence
Inspection of main confirmed:
- server/src/automations.ts: owner-scoped triggers, chained routines, execution modes and existing business rules.
- server/src/scheduler.ts: cron/once/watch trigger scheduling and quota/paused checks.
- server/src/flows.ts: browser replay, per-step evidence and per-run human approvals.
- server/src/brandkit.ts: persisted brand palette, fonts, contrast/accessibility.
- server/src/artifact-design.ts: existing licensed Atelier Zero / OpenDesign assets.

Existing concurrent work: #111, #113–#123, #124, #125–#127; particularly the visual editor (WD02) and Creative Studio branches. Do not copy or replace them. Rebase/cherry-pick selectively after owner review.

## Deliverables in this branch
- WF01 phase A: pure draft-only graph contract and validator in server/src/workflow-draft.ts.
- Validation tests in server/test/workflow-draft.test.ts.
- No new DB tables, HTTP routes, deployment, external integrations, agent privileges or background workers.
- Draft status cannot directly activate external actions. Caller must derive ownerId from authenticated session.

## Reuse matrix
| Capability | Existing source | Decision |
|---|---|---|
| Scheduled and event triggers | scheduler.ts, automations.ts | Extend via adapter, no rewrite |
| Recorded browser automation | flows.ts | Reuse with per-run approval |
| Jobs and mission board | workboard.ts | Integrate status later |
| Connector registry | connectors.ts, apiconnectors.ts | Existing authorization paths only |
| Brand identity | brandkit.ts | Reuse |
| Creative artifacts | artifact-design.ts | Preserve upstream notices |
| Native canvas and motion layers | WD02 PR stack | Coordinate before touching |
| Visual node editor | xyflow/xyflow MIT | Evaluate @xyflow/react, do not add dependency until integration |
| Third-party workflow engine | n8n Sustainable Use License | Reference only; commercial embedding not approved |
| Social scheduling | Postiz AGPL-3.0 | API adapter evaluation; no copying proprietary implementation |
| Open Design | nexu-io/open-design Apache-2.0 | Selective per-file audit, not bulk incorporation |

## DS01 — detailed source audit required before copying
1. Pin exact OpenDesign commit SHA; inventory DESIGN.md, components, templates, skills, imported design assets and lockfiles.
2. Build per-file provenance and SPDX matrix. Root Apache-2.0 does not automatically clear every bundled asset or dependency.
3. Compare with WD02/brandkit/artifact-design; list collisions and pick selective modules.
4. Preserve license/notice headers and original attribution. No paid models or APIs enabled without explicit approval.
5. Produce original native UI composition, editable canvas, layer controls, asset access policy and export contracts.
6. Confirm the app is tenant-isolated and does not index SKLUBS private data into the Deep Scanner or collective memory.

## WF01 next implementation gates
1. Persist drafts in owner-scoped storage (transactional CRUD, optimistic versioning, audit).
2. Extend schema validation with typed node settings, bounded loops, edge conditions, secret references and template version migration.
3. Provide a dry-run planner first. No connector write, publishing, sending, payment or filesystem mutation in preview.
4. Build a resumable execution state machine with outbox/idempotency keys, lease, retry policy and cancel handling.
5. Require explicit human approval for any externally consequential step; approval tied to exact run + node + payload hash.
6. Add trace/run history, tenancy tests, restart tests and load tests.
7. Integrate React Flow editor only after engine gates pass, then wire navigation and agent-generated drafts.

## Qualification
Tests are written but not executed by this connector. Required commands:
`cd server && npm run typecheck && npm test -- --test-name-pattern=WF01`
Check actual test runner argument handling; if pattern forwarding is unsupported, use `npx tsx --test test/workflow-draft.test.ts`.
Do not merge or deploy until CI and regression checks pass.


## WF01.2 — persistent draft store (added in this tranche)
- `server/src/workflow-draft-store.ts` defines `createWorkflowDraftStore(database)`, explicitly initialized to avoid touching production tables on import.
- SQLite persisted draft records are keyed by both `owner_id` and `id`; per-draft revision history is transactionally recorded and cascade-deleted.
- Optimistic concurrency rejects outdated revisions (409), cross-owner reads are not disclosed, draft schema refuses status `active`.
- At most 100 drafts per owner, 30 retained history versions per draft, and 64 KiB JSON per workflow.
- Public HTTP routes and real execution have NOT been connected; no automatic enablement, publishing or server deployment.
- Tests: `server/test/workflow-draft-store.test.ts` (7 new cases; persistence after restart, tenant isolation, optimistic concurrency, invalid activation and cycles, deleted history, size limit, create/list/read).
- Existing `server/test/workflow-draft.test.ts` contains 7 draft-validation tests.
- Total new tests written across WF01: 14. They are **not reported as passing** until executed.

### Execution to verify
```bash
cd server
npx tsx --test test/workflow-draft.test.ts test/workflow-draft-store.test.ts
npm run typecheck
npm test
```

### Next gate WF01.3
Add an isolated, pure dry-run planner that produces ordered steps, approval checkpoints, and a trace without running external actions. It must not import or invoke outbound connectors, shell, browser, model endpoints or automations. Only then assess controlled executor wiring behind explicit authenticated approval and per-tenant quotas.

## WF02 — Workflow Studio livré (gates 2 à 7)
- Registre typé partagé serveur/web : `server/src/clientshared/workflownodes.ts` (23 types : déclencheurs manuel,
  planification, webhook, e-mail reçu, nouveau fichier, événement ; condition, filtre, aiguillage, boucle bornée,
  attente, fusion ; demander à un agent, déléguer ; HTTP, JSON, CSV, champs ; application connectée ; validation
  humaine ; brouillon social ; création ; rapport). Graphe : `server/src/workflow-graph.ts` (les brouillons de #128
  restent valides).
- Moteur persistant : `server/src/workflow-engine.ts` + migration `039-workflow-runs.ts` (bail transactionnel, clé
  d'idempotence par étape, outbox `workflow_effects`, reprise après redémarrage, retries avec backoff, annulation,
  pause, limites d'étapes / de durée / de boucle, quotas par propriétaire, journaux masqués, coût et durée).
- Validations liées à run + nœud + étape + empreinte du contenu ; toute modification du brouillon révoque celles en
  attente ; l'activation (`workflow-service.ts`) fige une version enregistrée.
- Adaptateurs : `cron.ts` (planification), `internalevents.ts` (événements), `inbound_mail` (e-mail),
  `routinefolderwatch.ts` (fichiers), `workboard.ts` (déléguer), `connectors.ts` (applications), Social Studio
  (`social-service.ts` `createSocialDraft`, auteur « workflow:<id> », sur les comptes connectés des réseaux choisis ;
  jamais programmé ni publié ; test `server/test/workflow-social.test.ts`), Créations (`agent/creations.ts`) : `workflow-live.ts`.
- Routes : `workflow-run-routes.ts` ; outils d'agent : `workflow-agent-tools.ts` ; composeur : `workflow-composer.ts`.
- Éditeur : `web/src/components/workflow/` (@xyflow/react MIT, chunk chargé à la demande).
- Tests : `server/test/workflow-engine.test.ts`, `server/test/workflow-routes.test.ts`, `web/scripts/workflow-editor.test.mjs`.

