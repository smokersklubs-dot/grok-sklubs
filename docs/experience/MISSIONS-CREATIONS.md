# Missions et Créations — couche serveur et données (lot B)

Document de conception du **9 décembre 2026**. Il applique le §4 « Conversation, mission et résultat : trois objets reliés », le §6 « Référentiel d’état opérationnel », le §8 « Architecture technique progressive » et les recettes 05 à 08 de [ARCHITECTURE-ET-PARCOURS.md](ARCHITECTURE-ET-PARCOURS.md), ainsi que les « Contrats de produit » de [BRIEF-REALISATION.md](BRIEF-REALISATION.md). La marque et les personnages proposés par le dossier ne sont pas repris : le nom reste celui de `web/src/brand.ts`, les compagnons restent les peluches.

Ce lot ne livre **aucun écran**. Il fournit le modèle, les routes, les événements, les outils des bots et la migration ; les écrans Missions et Créations viendront dans le lot B-UI, après la fusion du lot A (navigation à sept destinations).

## 1. Ce qui existe déjà et comment il est réutilisé

| Objet existant | Où | Ce qu’il est | Rôle dans ce lot |
|---|---|---|---|
| Conversation | `rows` (bot, `generation`, `seq`, `thread`), `threadmeta.ts`, `convs.ts` | Les échanges d’un bot ; un fil est la suite d’un message. | Une conversation = (bot, génération, fil) ; un message exact = (bot, génération, `seq`). Référencés tels quels, rien n’est copié. |
| Tâche du tableau | `board_tasks` (`workboard.ts`, L163) | Carte durable : titre, description, bot, état, relecture, note, objectif lancé. | **Convertie** : chaque carte donne une mission (`mis_bt_<id>`), liée comme exécution. Son état reste celui du tableau (`status_source = 'board'`) tant que personne ne le change dans la mission. |
| Objectif de bot | `bot_goals` (`agent/goals.ts`) | Une exécution en tours d’un bot dans un fil. | Exécution d’une mission (`goal:<id>`) ; un tour qui travaille pour un objectif d’une carte du tableau trouve ainsi sa mission. |
| Tâche de fond, chantier | `bg_tasks`, `chantiers` | D’autres exécutions. | Liens d’exécution (`bgtask:<id>`, `chantier:<id>`). |
| Accord (décision) | `approvals` (bot, `generation`, `seq` de la carte, outil, état) | La demande d’accord et sa carte exacte dans la discussion. | **Décision** d’une mission : lien vers l’accord ; l’état est relu à chaque lecture (jamais recopié), la cible est le message exact de la carte. |
| Journal d’usage | `action_journal` (`journal.ts`) | Une ligne par appel d’outil, non modifiable. | Inchangé. L’activité de la mission garde sa propre trace (`work_events`, non modifiable aussi) : chaque appel d’outil d’un tour qui travaille pour la mission y est noté. |
| Trajectoire « Créations » | `creations`, `creation_renders` (`agent/creations.ts`, L158) | Une œuvre longue d’un bot et ses rendus successifs (copie gardée par rendu). | **Étendue** : la table `creations` devient le catalogue des Créations (type, statut, mission d’origine, version courante, révision). Chaque rendu devient une version immuable qui **référence** le rendu et sa copie existante. |
| Pages et artifacts | `pages`, `page_versions` (`pagefiles.ts`), artifacts React (`reactartifacts.ts`) | Pages publiées et leur historique. | Une version de création qui contient une page **épingle** la version de page (`pageVersion`), sans recopier le HTML. Les pages publiées pendant une mission y sont liées. |
| Fichiers | bibliothèque du bot (`computer.ts`), fichiers du tableau (`board_files`) | Les fichiers produits. | Une version référence un chemin de la bibliothèque avec son empreinte SHA-256 et sa taille, sans copie. |
| Routines | `routines`, `routine_runs` | Travail planifié. | Une mission créée pendant un tour lancé par une routine garde l’origine `routine` (routine). |
| Espaces d’équipe | `workspaces.ts` (`botAccess`) | Partage d’un bot à des membres. | Les droits d’une mission ou d’une création suivent ceux du bot responsable (voir §5). |
| Événements temps réel | `bus.ts` (`emit`), `web/src/events.ts` | Un flux SSE par compte. | Un nouvel événement `work` (hors de l’union `ServerEvent` de `shared.ts`, comme `dashboardCards`), lu par `web/src/lib/workEvents.ts`. |

Ce qui est **nouveau** : la table `missions` (aucun objet existant ne porte à la fois responsable, aides, contraintes, décisions et origine), `work_links` (liens typés d’une mission ou d’une création vers les objets existants), `work_events` (activité et révisions) et `creation_versions` (versions immuables).

## 2. Modèle de données

Types partagés : `server/src/missiontypes.ts` (importés par le web via `web/src/types.ts`).

### Mission (`missions`)

| Champ | Sens |
|---|---|
| `id` | `mis_…` stable (`mis_bt_<tâche>` pour une carte du tableau convertie). |
| `user_id` | Compte propriétaire (celui du bot responsable). Isolation : toute lecture passe par lui ou par le partage du bot. |
| `created_by` | La personne (ou le compte du bot) qui l’a créée. |
| `title`, `goal` | Titre, but et critères en mots. |
| `status` | Axe « Mission » du §6 : `draft` (à préparer), `waiting` (en attente), `running` (en cours), `decision` (décision requise), `paused` (en pause), `blocked` (bloquée), `stopped` (arrêtée), `done` (terminée), `failed` (échec), `uncertain` (résultat incertain), `cancelled` (annulée). |
| `state` (calculé) | Ce que l’écran montre : `decision` dès qu’un accord lié attend, tant que la mission est ouverte ; sinon `status`. Un état inconnu n’est jamais déduit. |
| `status_source` | `own` ou `board` (l’état suit la carte du tableau jusqu’à un changement manuel). |
| `progress`, `progress_note` | Avancement 0–100 (ou inconnu) et sa phrase. |
| `bot_id`, `helpers` | Bot responsable et bots qui aident. |
| `budget_usd`, `deadline`, `approvals` | Contraintes : plafond de la mission, échéance, politique d’accords (`default` ou `ask_first`). Le plafond et la politique sont rappelés au bot à chaque outil de mission ; les plafonds du compte et du bot restent les seuls blocages durs (non livré : arrêt automatique au plafond de mission). |
| `origin_*` | Origine : `conversation` (bot, génération, fil, message), `routine`, `board`, `manual`. |
| `rev` | Révision, +1 à chaque changement (événements et concurrence optimiste `expectedRev`). |
| `created_at`, `updated_at`, `ended_at` | Dates. |

### Création (`creations`, étendue) et versions (`creation_versions`)

Colonnes ajoutées à `creations` : `kind` (`document`, `code`, `app`, `artifact`, `page`, `image`, `video`, `audio`, `files`, `report`, `other`), `status` (`draft` brouillon, `review` en revue, `approved` validée, `published` publiée), `mission_id`, `current_version_id`, `rev`, `created_by`. Les colonnes de la trajectoire (`slug`, `stage`, `generation`, `seq`) restent.

`creation_versions` (immuable : un déclencheur refuse toute modification) : `id` (`crv_…`, `crv_r<rendu>` pour un rendu repris), `n`, `base_version_id`, auteur (`bot` ou `user`), `summary`, `files` (références, voir ci-dessous), `sources`, `mission_id`, message d’origine (bot, génération, fil, `seq`), `render_id`, `created_at`.

Une référence de fichier est l’une de :
- `library` : chemin dans la bibliothèque du bot, avec empreinte et taille relevées à l’enregistrement ;
- `page` : page publiée, avec l’identifiant de la version de page épinglée ;
- `render` : rendu de la trajectoire (sa copie existante).

À la lecture, chaque fichier dit s’il est encore `available` ; une version dont un fichier a disparu reste lisible et le dit (jamais présentée comme intacte).

**Conflits.** Une nouvelle version donne la version sur laquelle elle s’appuie (`baseVersionId`). Si ce n’est plus la version courante, rien n’est écrit : la route répond **409** avec `code: "version_conflict"` et la version la plus récente ; l’outil du bot reçoit la même information. La comparaison et l’écriture se font dans une seule transaction. Restaurer une ancienne version crée une nouvelle version (aucune version n’est effacée).

### Liens (`work_links`) et activité (`work_events`)

`work_links` : (objet `mission`|`creation`, id) → (`kind`, `ref`) avec, quand il y en a une, la position exacte dans une conversation (bot, génération, fil, `seq`). Types : `conversation`, `message`, `decision` (id d’accord), `execution` (`board:`, `goal:`, `bgtask:`, `chantier:`), `creation`, `page` (jeton), `file` (chemin), `source` (adresse), `routine`. Un même lien n’est enregistré qu’une fois.

`work_events` : une ligne par changement (création, état, avancement, lien, décision, version, outil), avec la révision de l’objet après le changement, l’auteur et la date. Non modifiable (déclencheur).

## 3. Routes (toutes derrière la session, `/api`)

| Méthode et chemin | Effet |
|---|---|
| `GET /missions?status=&botId=&open=1&conversation=<bot>:<génération>&limit=` | Missions visibles (les siennes et celles des bots partagés lisibles) ; `conversation` : celles liées à cette conversation (origine, message, décision, discussion) — la puce de mission de la conversation (lot B-UI). |
| `POST /missions` | Crée : `{ title, goal?, botId, helpers?, status?, constraints?, origin?: { botId, seq } }` (origine = un message de conversation, « Créer une mission depuis ce message »). |
| `GET /missions/:missionId` | Détail : liens, décisions (état relu), créations, 50 dernières activités, droits. |
| `PATCH /missions/:missionId` | Change titre, but, état, avancement, responsable, aides, contraintes ; `expectedRev` → **409** `revision_conflict` avec la mission à jour. |
| `POST /missions/:missionId/links` · `DELETE /missions/:missionId/links/:linkId` | Ajoute ou retire un lien. |
| `GET /missions/:missionId/activity?before=` | Activité, plus ancienne page par page. |
| `GET /creations?missionId=&botId=&kind=&status=&q=&limit=` | Catalogue Créations (titre, mission, bot, type, date ; `cover` : le fichier de la version courante montrable en vignette — image, vidéo ou page —, ou `null`). |
| `POST /creations` | Crée : `{ botId, title, kind, missionId?, status? }`. |
| `GET /creations/:creationId` | Détail : versions (récente d’abord), sources, liens, activité, droits. |
| `PATCH /creations/:creationId` | Titre, type, statut, mission ; `expectedRev` → 409. |
| `POST /creations/:creationId/versions` | Nouvelle version `{ baseVersionId, summary, files: [{ path }], sources? }` → 201, ou **409** `version_conflict` avec `latest`. |
| `GET /creations/:creationId/versions/:versionId` | Une version (fichiers avec disponibilité). |
| `POST /creations/:creationId/versions/:versionId/restore` | `{ baseVersionId }` : nouvelle version identique à l’ancienne. |
| `GET /resolve?ref=` | Résolveur de liens stables (§4). |

## 4. Liens stables et résolveur

Références : `mission:<id>`, `creation:<id>`, `version:<id>`, `decision:<id d’accord>`, `message:<bot>:<génération>:<seq>`. `GET /resolve?ref=…` répond, après contrôle des droits (sinon 404, sans confirmer l’existence) :

```json
{ "ref": "decision:apr_…", "kind": "decision", "path": "/decisions/apr_…",
  "conversation": { "botId": "…", "generation": 3, "thread": 0, "seq": 42 },
  "missionId": "mis_…", "creationId": null, "versionId": null,
  "decision": { "approvalId": "apr_…", "status": "pending" } }
```

`path` est le chemin web durable proposé au lot B-UI : `/missions/<id>`, `/creations/<id>`, `/creations/<id>/versions/<vid>`, `/decisions/<id>`, `/conversations/<bot>/<génération>/<seq>`. Le résolveur ne dépend d’aucun état local : il marche après rechargement ou reconnexion, et une décision déjà résolue est rendue avec son état courant. Pour un membre d’un espace, la cible d’un message n’est rendue que s’il peut lire ce message (discussion partagée, ou son propre fil privé) ; sinon `conversation` vaut `null`. Le serveur répond à ces chemins avec l’application (statut 200, `server/src/clientshared/workpaths.ts`), qui ouvre l’écran voulu (`web/src/lib/workRoute.ts`).

## 5. Droits

- Le propriétaire du compte voit et modifie tout ce qui est à lui.
- Un membre d’un espace voit une mission ou une création **si** il peut voir le bot responsable (`botAccess(...).canView`) **et** que les discussions de ce bot sont partagées, ou qu’il l’a créée lui-même. Il la modifie s’il a le droit de gérer le bot, ou s’il l’a créée et peut parler au bot.
- Tout le reste répond 404. Les routes sont couvertes par `server/test/isolation.test.ts` (découverte automatique des routes).
- Les outils des bots n’agissent que sur les missions de leur compte dont ils sont responsables ou aides, et sur les créations de leur bibliothèque.

## 6. Contrat d’événements

À chaque création ou modification, le serveur émet sur le flux SSE du propriétaire et des membres qui peuvent lire l’objet :

```ts
{ type: "work", object: "mission" | "creation", id: string, rev: number,
  change: "created" | "updated" | "status" | "progress" | "linked" | "decision" | "version", versionId?: string }
```

`rev` est la révision de l’objet après le changement : un client qui a déjà une révision égale ou supérieure ignore l’événement ; sinon il relit l’objet. Après une reconnexion, l’application relit ce qu’elle affiche (comportement existant de `events.ts`). Côté web : `onWorkEvent(fn)` et `useWorkRevision(object, id)` dans `web/src/lib/workEvents.ts`.

## 7. Outils des bots

Groupe d’outils `tasks` (désactivable par bot comme les autres familles).

| Outil | Effet |
|---|---|
| `mission_create` | Crée une mission dont le bot est responsable, liée à la conversation et au message en cours (origine `routine` dans un tour de routine). |
| `mission_update` | Avancement, état, note, lien (décision, exécution, page, fichier, source) ; sans changement, rend l’état et les contraintes. Mission par défaut : celle de la conversation en cours. |
| `creation_save_version` | Enregistre une version d’une création (nouvelle ou existante) avec `base_version_id` ; refusée sur une base dépassée avec la dernière version. |
| `creation_link` | Relie une création à une mission, ajoute une source, change son statut. |

Liens automatiques (`server/src/agent/missionlinks.ts`), quand le tour travaille pour une mission (lien de conversation, objectif d’une carte du tableau) :
- chaque appel d’outil est noté dans l’activité ;
- une page publiée ou modifiée, un artifact créé et un fichier enregistré sont liés ;
- une demande d’accord devient une décision de la mission (son message exact) ;
- `creation_render` crée aussi une version de la création (le rendu référencé).

Livré (lot ponts, après les routes) : les quatre outils dans `server/src/agent/missiontools.ts`, enregistrés dans la famille désactivable `tasks` ; les liens automatiques dans `agent/missionlinks.ts` — chaque appel d’outil d’un tour est noté dans l’activité de sa mission (accroche journal), une approbation demandée devient une décision de la mission (accroche `approvals.create`), et un `creation_render` rattache sa création à la mission du tour. Livrés ensuite (2026-12-13) : les liens automatiques de pages publiées ou modifiées, d'artefacts créés ou mis à jour (accroche `linkTurnObject` dans `publishPage`, `page_edit` et `artifact_update` — un même lien une seule fois) et de fichiers enregistrés par l'outil `file_save`.

## 8. Migration 038 et reprise de l’existant

`server/src/migrations/038-missions-creations.ts` :
1. crée `missions`, `work_links`, `work_events`, `creation_versions` et leurs déclencheurs ;
2. crée `creations` / `creation_renders` s’ils n’existent pas encore (base neuve), sinon ajoute les colonnes ;
3. convertit chaque carte de `board_tasks` en mission `mis_bt_<id>` (état du tableau, lien d’exécution) ;
4. donne à chaque création existante un type (d’après son dernier rendu) et un statut (`ready` → en revue, sinon brouillon), et une version `crv_r<id>` par rendu, la dernière devenant la version courante.

Tout est additif (`INSERT OR IGNORE`, identifiants déterministes) : rien n’est supprimé ni réécrit, et l’ancien code lit la base comme avant. Les cartes créées ensuite sur le tableau sont rattachées à la lecture des missions (même règle). Retour arrière : l’ancien code ignore les nouvelles tables et colonnes ; la copie de la base faite avant la migration (`*.pre-v33-to-v34-*.bak`) reste disponible.

Changement de comportement assumé : une trajectoire n’est plus effacée au-delà de 100 créations par bot si elle a une mission ou un statut autre que brouillon.

## 9. Ce dont le lot B-UI a besoin

- Client typé : `web/src/lib/workApi.ts` (`listMissions`, `getMission`, `createMission`, `updateMission`, `addMissionLink`, `removeMissionLink`, `missionActivity`, `listCreations`, `getCreation`, `createCreation`, `updateCreation`, `saveCreationVersion`, `getCreationVersion`, `restoreCreationVersion`, `resolveRef`) ; erreurs 409 lisibles par `isConflict(err)`.
- Événements : `onWorkEvent`, `useWorkRevision`.
- Types : `MissionSummary`, `MissionDetail`, `CreationSummary`, `CreationDetail`, `CreationVersion`, `ResolvedRef`, `WorkEvent`, constantes `MISSION_STATUSES`, `CREATION_KINDS`, `CREATION_STATUSES`.
- Libellés d’état dans les dix langues : à ajouter côté web avec les écrans (aucun texte web dans ce lot).

## 10. Vérification

Tests : `server/test/missions-creations.test.ts` (CRUD, isolation entre comptes et membres, conflit 409, résolveur, événements, outils, liens automatiques), `server/test/missions-migration.test.ts` (migration sur une base contenant des cartes, des créations et des rendus ; seconde exécution sans effet), `server/test/isolation.test.ts` (nouvelles routes).
