# WF01–WF15 — REA salle blanche n8n / SKLUBOT Workflow Studio
Date: 2026-12-09. Owner requests independent native workflow editor inspired by observable n8n functionality, separate from the n8n connector. Existing branch feature/wf01-ds01-native-studios, inspected at f6a8db0a904f6bab3b82caac2e5933ea65073bc8. No separate workflow application, no duplicate scheduler. Coordinate PR #124 / FM07 and CM07 #118 before integration.

## Sources and clean-room boundary
Functional source: https://docs.n8n.io/build/understand-workflows.md (public docs describe connected nodes, run/publish, credentials, versions, execution debugging). Reference repository https://github.com/n8n-io/n8n ; do not clone/copy its implementation for this workstream. Commercial reuse/embedding must be checked against the current applicable license and terms for the exact version and intended use; this specification is not a legal clearance. React Flow candidate https://github.com/xyflow/xyflow (MIT per upstream README; verify version, transitive licenses and preserve notices before installation). No source from n8n, private prompts, UI text, assets, internal schemas or paid components copied. Separate analyst and implementer where practical; transmit only this behavioral spec and native SKLUBOT contracts; record source access, provenance, independent tests and reviews. No bypass of access controls. REA = independent behavior reproduction, not a guarantee of legal immunity.

## Existing native anchors
workflow-draft.ts validator (single trigger, acyclic graph), workflow-draft-store.ts persisted revisions, workflow-draft-routes.ts authenticated CRUD and safe preview, workflow-preview.ts dry-run, WorkflowStudio.tsx linear editor. Reuse scheduler.ts, routines.ts, automations.ts, flows.ts, existing connector registry, agent/Chantier and shared resource authority CM07. Separate n8n API connector for independently configured external instance, no mandatory n8n runtime or n8n code.

## Roadmap and acceptance
| ID | Behavior to implement | Acceptance proof |
|---|---|---|
| WF01 | Free graph editor, keyboard/touch, add/remove/connect nodes, pan/zoom, undo/redo, validation, versioned save | native app E2E, graph survives reload, stale revision rejected |
| WF02 | Typed registry with inputs/outputs, versioned settings and secret references | reject unknown kind/invalid settings; no plaintext credential in export |
| WF03 | Durable graph execution on native orchestration, run/node/attempt IDs, checkpoints and events | restart before/after effect; no replay of uncertain writes |
| WF04 | Agent and team nodes, fan-out/join, real parallel capacity via CM07 | two authorized agents overlap in time, join waits for outputs, no extra scheduler |
| WF05 | Manual, schedule, internal event and authenticated webhook triggers | duplicate event, timezone, disable, rate limit, replay signature tests |
| WF06 | Branch condition, merge policy, bounded loop, timeout, cancellation, retry policy | true/false paths, join semantics, bounded loop, cancelled run does not mutate |
| WF07 | Typed mapping, expressions without arbitrary eval, transform/filter, bounded payload and artifact references | deterministic fixtures, malformed input rejected, no secret leakage |
| WF08 | Native connectors via existing registry, scoped auth and approval | real authorized read/test action, expiry/revocation, denied cross-tenant |
| WF09 | Natural language -> editable draft, schema validation and human review | invalid AI graph rejected, no auto activation or scope elevation |
| WF10 | Real-event constellation visualization, avatars and model marks, animated edges, reduced motion | each packet correlates to actual event, no fake activity in idle |
| WF11 | Run history, per-node input/output redacted, logs, debug, step test, recovery | trace survives restart, error visible, no repeat uncertain side effect |
| WF12 | Versioned templates, private reuse and optional sharing with no credentials | import safely into a new account, explicit permissions |
| WF13 | Native JSON export/import with migration and limits; optional explicit n8n API bridge | round-trip native; unsupported external nodes reported, no promise of full compatibility |
| WF14 | Security, resource limits, backups, audit, performance, isolation | CI plus load and crash tests, stale fencing refused, private data excluded |
| WF15 | Consolidation, staging, rollback and authorized release | exact SHA, CI green, live smoke and restore evidence |

## Execution rules
A draft cannot run or publish. Validate structure and typed settings server-side; on activation require owner authority and exact version. All externally consequential actions use existing approval policies with run/node/payload binding; unknown state is not success and cannot be replayed automatically. Use existing authorization, quotas, sandbox and CM07; no new paid calls, no production deployment without qualification. Exclude private SKLUBS data from Deep Scanner and collective memory; private space only with explicit distinct authorization. A connector or scheduler enqueue acknowledgement is not proof of final completion. Existing recorded flows and automations retain their contracts. Keep graph editor separate from live constellation; share real activity projection and existing visual identity. Use independent behavior tests, report written vs executed and actual call sites. 

## Avancement constaté le 2026-12-16 (audit en production)
Indépendance commerciale : l'instance n8n du propriétaire (n8n.sklubs.fr, 2.41.0, licence Sustainable Use) reste un outil personnel ; aucune fonction vendue de Sklubot ne l'appelle ni ne l'embarque. Le pont WF13 vers une API n8n reste optionnel et désactivé dans l'offre commerciale.

| ID | État | Constat |
|---|---|---|
| WF01 | Partiel | Éditeur visuel en blocs et 35 modèles ; nom de brouillon tronqué, « Exporter » grisé sans raison |
| WF03 | Partiel | `workflow-runner.ts` exécute réellement (journal des 50 dernières exécutions, 50 blocs, 5 min) |
| WF04 | **Bloquant** (voir mise à jour du 2026-12-17) | Le moteur refuse tout graphe qui contient un bloc Agent ou Validation humaine ; ils passent par un « chantier » séparé. Le cas d'usage principal ne s'exécute donc pas depuis le studio. Cible : l'agent comme bloc exécuté, la validation humaine comme simple pause |
| WF05 | Fait en partie | Déclencheurs manuel, planifié, adresse web et événement interne via les routines ; à fusionner avec les déclencheurs du Tableau de travail (doublon d'interface) |
| WF08 | **Manquant** (voir mise à jour du 2026-12-17) | Aucun connecteur natif prêt ; 0 identifiant enregistré. Priorité : Gmail, Google Sheets, Notion, Slack, Shopify, construits par Sklubot sur les API officielles |
| WF11 | Partiel | Journal par bloc présent ; pas encore de test pas à pas avec données d'exemple |

## Mise à jour du 2026-12-17 — WF04 et WF08 (branche fix/workflow-wf04-wf08)
Vocabulaire : REMAINING (rien de prouvé), CODED_NOT_TESTED (codé, pas de test), PASS_LOCAL (tests hors ligne verts sur poste local, données fictives). Aucun état PASS_STAGING / PASS_PRODUCTION n'est revendiqué ici.

| ID | Partie | État | Preuve / reste à faire |
|---|---|---|---|
| WF04 | Validation humaine comme simple pause | PASS_LOCAL | `workflow-runner.ts` n'envoie plus ce bloc vers un chantier : l'exécution s'arrête en « awaiting_approval » avec une carte dans « Écritures à approuver » (même table et mêmes règles que les écritures : propriétaire seul, 24 h, une réponse, remplacement d'une carte identique plus ancienne). Valider reprend le graphe avec les données reçues par le bloc ; refuser ou laisser expirer arrête l'exécution, rien après le bloc n'est exécuté. Interdit dans un sous-workflow. Tests : `server/test/workflow-human-validation.test.ts` (7/7). Non vérifié dans un navigateur ni en staging. |
| WF04 | Bloc Agent exécuté | REMAINING (décision propriétaire) | Le bloc agent s'exécute réellement, mais par « Préparer un chantier » (moteur natif, approbation du plan, CM07) ; le moteur direct le refuse toujours. L'exécuter dans le moteur direct demanderait un appel de modèle par exécution programmée (coût) et une nouvelle voie d'exécution : hors du périmètre « stabilisation sans nouvelle fonctionnalité ». Preuve d'acceptation WF04 (deux agents autorisés qui se chevauchent, jonction qui attend) : à faire sur un chantier réel avec modèle, autorisation de dépense requise. |
| WF08 | Lecture de connecteur dans un workflow | PASS_LOCAL (déjà présent) | Bloc « Lecture de connecteur » (`workflow-connector-block.ts`) : registre existant (applications natives Gmail, Agenda, Drive, Search Console, Outlook, Slack ; connecteurs API HTTP ; outils MCP distants), contrat épinglé par empreinte, règles du propriétaire, agent d'un autre compte refusé, écriture refusée, garde SSRF. Tests existants avec faux services : `workflow-connector-block`, `workflow-native-read`, `workflow-connector-ssrf`. |
| WF08 | Lecture/test réel avec un compte autorisé, expiration et révocation réelles | REMAINING (propriétaire) | Demande un vrai compte connecté (OAuth Google/Microsoft/Slack configuré avec les identifiants d'application du propriétaire) : à faire par le propriétaire sur staging. Aucun identifiant n'a été créé ni utilisé ici. |
| WF08 | Connecteurs natifs Google Sheets, Notion, Shopify | REMAINING (nouvelle fonctionnalité) | Absents du registre natif ; accessibles seulement par un connecteur API HTTP ou MCP configuré par l'utilisateur. Les ajouter est une nouvelle fonctionnalité, hors périmètre actuel. |
