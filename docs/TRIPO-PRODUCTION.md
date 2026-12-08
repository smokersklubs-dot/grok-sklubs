# Tripo — studio de production 3D (SKLUBOT V6)

Ce document explique le connecteur Tripo du serveur, la préparation de Boule 01 et ce qui reste à faire. Il est écrit pour le propriétaire : pas besoin d'être développeur pour le suivre.

**État au 8 décembre 2026 : aucun appel réel à Tripo n'a été fait, aucun crédit dépensé.** Tout a été testé en simulation et avec de fausses réponses Tripo (tests hors ligne).

## En deux phrases

Le serveur sait envoyer quatre vues d'un personnage à Tripo (« multiview to model »), suivre la génération, télécharger le modèle 3D et noter combien il a coûté. Par défaut il est en **simulation** : même parcours, aucun appel réseau, aucun crédit, et un modèle « factice » (un simple triangle) à la place du vrai.

> Remarque : le propriétaire dispose d'un abonnement **Tripo Studio** (sans clé développeur). La première vraie génération de Boule 01 peut donc se faire depuis Tripo Studio. Le connecteur ci-dessous sert le jour où une clé développeur (`TRIPO_API_KEY`) est disponible ; il reste en simulation sans elle.

## Réglages (variables d'environnement du serveur)

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `TRIPO_MODE` | `real` pour dépenser de vrais crédits ; toute autre valeur = simulation | simulation |
| `TRIPO_API_KEY` | La clé Tripo, lue **uniquement** par le serveur | absente → « non configuré » en mode réel |
| `TRIPO_MAX_CREDITS_PER_RUN` | Plafond d'une génération (crédits) | 75 |
| `TRIPO_MAX_CREDITS_TOTAL` | Plafond de toutes les générations réelles cumulées | 300 |
| `TRIPO_VIEWS_DIR` | Dossier des vues des personnages | `tools/character-lab/tripo` |

La clé n'est jamais envoyée au navigateur, jamais écrite dans un journal, jamais enregistrée en base, jamais versionnée. Elle part seulement vers `openapi.tripo3d.ai`, dans l'en-tête `Authorization`. Les liens de téléchargement des modèles (autre domaine) sont appelés **sans** la clé. Tout message d'erreur passe par un masquage de la clé.

## Simulation ou réel

- **Simulation (défaut)** : faux identifiants de tâche, progression 33 % → 67 % → 100 %, un GLB de remplacement (1 triangle) et une image d'un pixel. Zéro réseau, zéro crédit. Le fichier `params-result.json` porte la mention « SIMULATION ».
- **Réel** : `TRIPO_MODE=real` + `TRIPO_API_KEY`. Chaque génération confirmée dépense des crédits.

## Coûts et garde-fous

Tarif H3.5 relevé dans la [documentation H3.5](https://developers.tripo3d.ai/en/docs/h35-model) (géométrie standard / detailed) :

| Texture | Standard | Detailed |
| --- | --- | --- |
| aucune | 30 | 45 |
| standard | 40 | 55 |
| fast | 40 | 55 |
| detailed | 50 | 65 |
| extreme (8K) | 60 | 75 |

`generate_parts` ajoute 30 crédits. 1 crédit = 0,01 $ ([compte](https://developers.tripo3d.ai/en/docs/account)). **Boule 01 cible (H3.5, géométrie detailed, texture extreme, PBR) = 75 crédits = 0,75 $.** Pour les autres modèles (v3.1, v3.0, P1, P2), aucun tarif n'est relevé ici : le lancement réel est refusé plutôt que de deviner.

Avant toute dépense :

1. **Estimation** : le serveur calcule le coût, vérifie les deux plafonds et interroge le solde Tripo. Rien n'est lancé.
2. **Confirmation** : l'estimation rend un jeton valable 15 minutes. Sans ce jeton, aucun lancement. Plafonds et solde sont revérifiés au moment de confirmer.
3. **Pas de double paiement** : même vues + mêmes paramètres = même empreinte. Tant qu'une tâche identique est en cours, réussie ou incertaine (coupure pendant l'envoi), une seconde tâche payante est refusée. Pour payer une nouvelle version, demander explicitement une **nouvelle tentative** (`retry`) ; le numéro de tentative est enregistré.

Chaque refus donne un message en français et une action possible (relever le plafond, recharger le compte, consulter la tâche existante…). Toutes les tentatives sont gardées avec leurs paramètres ; rien n'est supprimé.

## Suivi, reprise et téléchargements

- Suivi automatique toutes les 5 s au plus, avec des intervalles qui s'allongent (jusqu'à 60 s). Après 45 min sans fin, le suivi automatique s'arrête **sans annuler** la tâche ; « Vérifier » le reprend.
- Après un redémarrage du serveur, les tâches en cours sont reprises. Une tâche coupée pendant l'envoi devient « interrompue » : vérifier sur le tableau Tripo avant de relancer.
- Trop de requêtes (429, codes 1007 et 2000) : nouvel essai après le délai `Retry-After`. Jamais de nouvel essai pour 1004 (paramètre), 2010 (solde), 2008 (contenu), 2015 (version retirée), 2018 (trop complexe).
- Dès la réussite, `model_url` et `rendered_image_url` sont téléchargés dans `<DATA_DIR>/tripo/<personnage>/<tâche>/` (les liens expirent vite ; Tripo supprime les sorties après 7 jours). Un lien expiré (403) est redemandé à Tripo.
- Les tâches échouées ou annulées ne sont pas facturées par Tripo.

## Utilisation

### Pages et routes du serveur (propriétaire uniquement)

Les routes `/api/tripo/*` ne répondent qu'au propriétaire du serveur (et aux opérateurs) ; pour tout autre compte elles n'existent pas (404).

| Route | Rôle |
| --- | --- |
| `GET /api/tripo/status` | mode, configuré ou non, plafonds, crédits engagés |
| `GET /api/tripo/balance` | solde Tripo (simulé en simulation) |
| `GET /api/tripo/characters` | personnages dont les vues existent |
| `GET /api/tripo/tasks` | toutes les tentatives et leurs paramètres |
| `POST /api/tripo/estimate` | `{ character, params?, maxCredits?, retry? }` → estimation + jeton |
| `POST /api/tripo/confirm` | `{ id, token }` → lancement |
| `POST /api/tripo/refresh` | `{ id }` → vérification immédiate |
| `GET /api/tripo/file?id=…&kind=model\|render` | fichier téléchargé |

Page de développement : `npm run dev`, puis `http://localhost:5173/?dev=tripo-studio`, connecté avec le compte propriétaire. Elle liste les 18 formes (Boule 01 en premier), les vues disponibles, l'état et les crédits de chaque tentative, les boutons Estimer / Confirmer / Vérifier / Nouvelle tentative, et un visualiseur 3D 360° des GLB téléchargés.

### Ligne de commande

```bash
# Simulation : estimation seule
npm run tripo -w server -- --character boule-01
# Simulation : parcours complet (GLB factice dans tools/character-lab/tripo/out/, non versionné)
npm run tripo -w server -- --character boule-01 --confirm
# RÉEL — première génération de Boule 01 (75 crédits) : la clé vient seulement de l'environnement
export TRIPO_API_KEY=...   # à taper dans le terminal, jamais dans un fichier versionné
npm run tripo -w server -- --real --character boule-01 --max-credits 75          # estimation + solde, rien n'est lancé
npm run tripo -w server -- --real --character boule-01 --max-credits 75 --confirm
# Reprendre le suivi d'une tâche
npm run tripo -w server -- --real --resume <id>
```

La ligne de commande tient son propre registre (`tools/character-lab/tripo/out/ledger-real.json`), distinct de la base du serveur : ne pas lancer la même génération par les deux chemins.

## Boule 01 : vues préparées (phase B)

- `tools/character-lab/tripo/boule-01/refs/` : les 12 portraits originaux de Boule 01 découpés sans retouche dans les planches de la collection (≈ 236 × 206 px, résolution maximale disponible), `provenance.json`, et **`boule-01-front-clean-1024.png`** : la face violette sur fond blanc uni, carrée, centrée, agrandie ×4,19 avec un rééchantillonnage classique (Lanczos, aucune IA). La fourrure reste douce : l'original est petit.
- `tools/character-lab/tripo/boule-01/views/` : `front/left/back/right.png` (1024 px, fond blanc, même échelle, pieds sur la même ligne) et `views.json`.
  - **front** = l'illustration originale.
  - **left / back / right = BROUILLONS** : silhouettes du rendu procédural Three.js de la PR #90 (`render-boule-views.mjs`), couleur ajustée sur l'illustration et élargies (×1,26) pour retrouver la proportion du dessin. Ce ne sont pas des dessins : fourrure plus « piquante », bras moins lisible, pas de bras levé vu de côté. **À valider ou remplacer** (Tripo Studio peut générer les vues à partir d'une image) avant toute génération payante.
  - Convention choisie (la documentation Tripo ne la précise pas) : *left* = caméra déplacée vers la gauche de l'observateur, côté du bras qui salue, visage tourné vers la droite de l'image. Si les résultats montrent une inversion, échanger `left.png` et `right.png`.
- Régénérer : `node tools/character-lab/tripo/render-boule-views.mjs <dossier>` puis `python3 tools/character-lab/tripo/prepare_boule_views.py <dossier> <planche.png>`.

## Faits officiels utilisés (relevés le 8 décembre 2026)

- Base `https://openapi.tripo3d.ai/v3`, en-tête `Authorization: Bearer <clé>`, réponses `{"code":0,"data":{…}}`, erreurs `{code, status:"error", message, suggestion, request_id}` — [erreurs](https://developers.tripo3d.ai/en/docs/error-handling), [limites](https://developers.tripo3d.ai/en/docs/rate-limits).
- `GET /v3/account/balance` → `balance`, `frozen`, `currency`, `balance_amount`, `frozen_amount` — [compte](https://developers.tripo3d.ai/en/docs/account).
- `POST /v3/files` (champ `file`, JPEG/PNG ≤ 20 Mo) → `file_token` — [fichiers](https://developers.tripo3d.ai/en/docs/files).
- `POST /v3/generation/multiview-to-model` → `task_id` — [multiview](https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/standard). La page indique que `inputs` est **un tableau d'objets à une clé** (`[{"front": "<file_token>"}, {"left": …}]`), face obligatoire, au moins deux vues : c'est la forme envoyée. Paramètres acceptés : `model`, `texture`, `pbr`, `texture_quality`, `texture_version`, `geometry_quality`, `texture_alignment`, `orientation`, `face_limit`, `model_seed`, `texture_seed`, `auto_size`, `delight`, `export_uv`, `export_orientation`, `compress`, `generate_parts`, `upscale`. Tout autre paramètre est refusé avant l'envoi. `generate_parts` exige `texture=false` et `pbr=false` ; `upscale` seulement avec `texture_version` v3.5-20260815 ; H3.5 sans quad ni smart_low_poly ([H3.5](https://developers.tripo3d.ai/en/docs/h35-model)).
- `GET /v3/tasks/{task_id}` → `status`, `progress`, `output.model_url`, `output.rendered_image_url`, `credits_consumed`, `cost_amount`, `files_expired` — [suivi](https://developers.tripo3d.ai/en/docs/task-query).

## Code

| Fichier | Rôle |
| --- | --- |
| `server/src/tripo/costs.ts` | paramètres documentés, contrôle, tableau des coûts, empreinte |
| `server/src/tripo/client.ts` | client réel (fetch), simulation, erreurs, nouveaux essais, masquage de la clé |
| `server/src/tripo/service.ts` | estimation, confirmation, plafonds, doublons, suivi, reprise, téléchargements |
| `server/src/tripo/store.ts` + migration `033-tripo-tasks` | registre SQLite des tâches |
| `server/src/tripo/server.ts`, `routes.ts` | réglages, boucle de suivi, routes propriétaire |
| `server/src/tripo/cli.ts` | ligne de commande |
| `server/test/tripo.test.ts` | 14 tests hors ligne (fetch simulé, aucune clé réelle) |
| `web/src/dev/tripo/` | page DEV `?dev=tripo-studio` et visualiseur GLB |

## Ce qui reste

- **Phase C — retouche texture / segmentation** : `POST /v3/models/texture` (texture_model), `POST /v3/mesh/segment` (mesh_segmentation, 0,40 $), à brancher seulement si le premier modèle le demande.
- **Phase D — rig et animation** : `POST /v3/animations/rig` (animate_rig, 0,25 $), puis raccord aux états du compagnon (repos, écoute, parole…) et à la bouche pilotée par l'amplitude.
- **Phase F — collection** : les 17 autres formes, après validation de Boule 01 ; vues à préparer pour chacune, intégration du GLB dans le chat derrière l'activation existante, avec le portrait comme repli, et contrôle de taille/performance mobile.
- Questions ouvertes : convention gauche/droite de Tripo ; `balance` inclut-il ou non les crédits gelés (le serveur compare l'estimation à `balance` et Tripo refuse de toute façon avec 2010 sans facturer) ; pose qui salue (bras levé) ou pose neutre pour un futur rig.
