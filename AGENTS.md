# SKLUBOT — native integration rules

Owner direction (2026-12-09): all development, including competitor-inspired improvements and parallel feature branches, must become part of our own SKLUBOT code and product. This is a repository-wide engineering rule, not a separate feature.

## One product, one authority
- Inspect existing code, tests, and concurrent PRs first. Extend the existing implementation rather than creating duplicate schedulers, authentication, conversation stores, team systems, or UI shells.
- Use native SKLUBOT contracts and interfaces. Competitor products are references, not independently installed applications or mandatory runtime services. Prefer original implementations; when reuse is justified, verify provenance, license and dependencies and retain all required notices. Do not copy AGPL or incompatible proprietary sources into this project.
- Preserve the user's existing identity, companion designs, workflows and data. A third-party helper stays internal behind a native adapter; it must not become an alternative source of truth.
- Do not use private SKLUBS data for Deep Scanner collection/indexing or collective memory. A private SKLUBS space requires separate explicit authorization. Preserve tenant isolation, tool authorization, approvals and budget limits.
- Do not introduce paid dependencies or enable paid calls without authorization. Reuse shared resource controls and qualified existing deployment infrastructure.

## Integration targets (inspect latest branch before editing)
| Workstream | Existing native anchor |
| --- | --- |
| Missions, supervision, recovery | server/src/chantierrunner.ts, chantiers.ts, agent/goals.ts, agent/failures.ts |
| Code delivery and workspace | server/src/workboardpr.ts, computer.ts, workspaces.ts; use existing sandbox and authorization |
| Sessions, agent collaboration | server/src/agent/engine.ts, agent/session-rebuild.ts, remoteagents.ts, agent/team.ts |
| Teams, roles, chief of staff | server/src/workboardroles.ts, teammdimport.ts, workspaces.ts |
| Companion visuals | server/src/companions.ts, web/src/components/character/companion.tsx; coordinate current avatar PRs |
| Conversation and studios | existing server routes and web/src views; coordinate active media, creation and rich response workstreams |
| Infrastructure | current Coolify deployment, existing resource control and durable storage; do not launch a second orchestrator |

## Definition of done
A new capability is not integrated merely because its module, test or design exists. Record the native call site, authorization and data ownership, UI/API path where applicable, migrations and rollback, and tests for success, failure and isolation. Run typecheck, relevant tests and CI; distinguish written from executed tests. Report any live-provider or deployment qualification still missing. Coordinate parallel PRs before merging and never bypass failed checks. Keep incomplete changes in a draft branch. Do not treat this file as proof of integration.

## Reprise multi-agent
Pour C01–C04 / OSA04, lire [le point de reprise](docs/intelligence/SKLUBOT-AGENT-HANDOFF.md) puis le fichier STATUS référencé. Actualiser la tête Git avant chaque lot, exécuter les tests réellement et documenter les preuves. Ce guide n'est pas une certification de production.


### Réconciliation multi-chantiers et journal obligatoire
Sur la branche `integration/c01-c04-main-reconciliation` (PR #145), lire en premier [MASTER-INTEGRATION-GATES.md](docs/intelligence/MASTER-INTEGRATION-GATES.md), puis les notes REA qui y sont référencées. Le registre de consolidation est chronologique : les décisions les plus récentes remplacent les réservations de migrations provisoires antérieures. Avant chaque lot, vérifier la tête des branches sources et du candidat. Après chaque lot, ajouter les SHA source/candidat, fichiers et commits, migrations réservées, commandes réellement exécutées, résultats et blocages, puis la prochaine action concrète. Ne jamais présenter un test écrit comme exécuté ; ne jamais écraser des modifications concurrentes ni supprimer la protection de lignée SQLite. Ne pas fusionner main ni déployer avant réception. Respecter les restrictions de données privées SKLUBS déjà énoncées.
