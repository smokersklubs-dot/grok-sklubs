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

## Boule 01 : du master HD au personnage animé (phase D, sans rig payant)

Le master approuvé (`boule-01-bras-baisses.glb`, ≈ 1,5 M triangles, textures 8K, face vers +X) reste **hors du dépôt**. Aucun service payant n'a servi : tout est calculé en local (gltf-transform 4.5.1 et meshoptimizer 1.3.0, licences MIT, installés hors du dépôt).

### Fabrication des GLB (`tools/character-lab/tripo/boule-glb/`)

1. Réorientation (rotation −90° autour de Y : face vers +Z), centrage, pieds à y = 0 (hauteur 0,91 m).
2. Carte « position 3D par texel » de l'atlas UV (`posmap.mjs`), puis retouche des textures repérée en 3D (`inpaint.py`) : les yeux et la bouche peints sont remplacés par de la fourrure voisine clonée (correction de teinte sur l'anneau voisin) ; la tache claire du bras est rapprochée de la teinte du corps.
3. Géométrie : la rainure de la bouche est lissée et les dômes des yeux sont enfoncés de 3 cm, pour que le corps ne traverse jamais les yeux 3D quand il se déforme (`smooth.mjs`).
4. La normal map de Tripo est plate (écart type ≈ 2/255) : elle est retirée (poids et un échantillonneur en moins). La fourrure vit dans l'albédo.
5. Simplification, quantification (`KHR_mesh_quantization`) et compression `EXT_meshopt_compression` (`build.mjs`).

| Niveau | Fichier | Triangles | Couleur / ORM | Poids | Dépôt |
| --- | --- | --- | --- | --- | --- |
| mobile | `web/public/companions/boule-01/boule-01-mobile.glb` | 89 228 | 2K / 1K | 2,9 Mo | versionné |
| desktop | `…/boule-01-desktop.glb` | 249 838 | 4K / 2K | 6,7 Mo | versionné |
| ultra | `…/boule-01-ultra.glb` | 599 712 | 8K / 4K | 16,3 Mo | **ignoré par git** |

Reproduire (ultra compris) : `cp -r tools/character-lab/tripo/boule-glb /tmp/bg && npm --prefix /tmp/bg install && /tmp/bg/run.sh <master.glb> /tmp/bg-work web/public/companions/boule-01`. Ne jamais lancer `npm install` dans le dépôt pour cet outil. Prévoir ≈ 2 Go de disque temporaire et ≈ 7 Go de mémoire.

Choix : JPEG + mipmaps + anisotropie maximale plutôt que KTX2. Le KTX2 demanderait le transcodeur Basis dans le bundle et un outil d'encodage supplémentaire, pour un gain de mémoire GPU réel mais pas de poids de téléchargement à qualité égale sur cette fourrure très détaillée. À reconsidérer si la mémoire GPU des téléphones pose problème.

### Animation (`web/src/components/plush3d/`)

- `boule-motion.mjs` (logique pure, testée par `web/scripts/boule-motion.test.mjs`, 8 tests) : expressions des états, clignements aléatoires mais déterministes, regard, ressorts, saut, bouche pilotée par l'amplitude, poids des bras, miroir JS de la déformation.
- `boule-glb-shaders.mjs` : la matière PBR du GLB est complétée dans le vertex shader. Respiration, écrasement/étirement à volume constant, oscillation, enfoncement au point touché, rotation des bras autour de l'épaule (longueur conservée, poids par sommet dans l'attribut `armWeight`), normales recalculées, fourrure qui traîne légèrement. Bouche procédurale (SDF) avec intérieur sombre et langue, éclairage enveloppant, coques de fourrure sur la silhouette (1 / 2 / 3 couches selon le niveau).
- Yeux 3D séparés (iris, sclérotique, reflets, paupières en fourrure qui restent dans le contour de l'œil, arc « content », trait de cils fermé), placés à chaque image par le miroir JS de la déformation : ils suivent le corps.
- États : repos, écoute (yeux grands), réflexion (regard en haut), parole (bouche selon l'amplitude), réussite (yeux plissés, saut, salut du bras), erreur (tristesse légère), interruption (surprise), attente, sommeil. Mouvement réduit respecté, pause hors écran ou onglet caché, repli 2D conservé.
- Niveaux : `auto` choisit mobile sur écran compact, sinon desktop. L'ultra n'est jamais chargé par défaut : il faut le demander, hors écran compact, avec un GPU qui accepte des textures de 8192 px et au moins 8 Go de mémoire annoncés (si le navigateur ne l'annonce pas, seul le GPU décide). Sinon, c'est le niveau desktop.
- Rendu proche du master : sRGB, tone mapping ACES Filmic, exposition 1, RoomEnvironment (PMREM), lumière principale et contre-jour doux, ombre de contact.
- Page DEV : `?dev=tripo-studio&view=anim` (états, voix, toucher, salut, saut, niveau, couleur, FPS, triangles, poids, temps de chargement). Le pilote du chat charge maintenant ce GLB (activation explicite existante, portrait en repli).

### Limites connues

- FPS mesurés seulement sous SwiftShader (rendu logiciel, sans GPU) : 1 à 4 images/s, ce qui ne dit rien d'un vrai GPU. Il faut encore mesurer sur PC et sur téléphone physique.
- Bouche pilotée par l'amplitude, pas de synchronisation phonétique.
- Coques de fourrure approximatives (pas de vraie fourrure par mèches). Une légère différence de teinte reste visible sur le bras ; la couture du dos n'a pas été retouchée spécifiquement.
- Les 17 autres formes ne sont pas traitées.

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
| `web/src/dev/tripo/` | page DEV `?dev=tripo-studio`, visualiseur GLB et `view=anim` (Boule 01 animée) |
| `web/src/components/plush3d/boule-glb-*.mjs`, `boule-motion.mjs` | Boule 01 GLB : chargement, shaders, logique d'animation |
| `tools/character-lab/tripo/boule-glb/` | fabrication des GLB optimisés à partir du master |

## Ce qui reste

- **Phase C — retouche texture / segmentation** : `POST /v3/models/texture` (texture_model), `POST /v3/mesh/segment` (mesh_segmentation, 0,40 $), à brancher seulement si le premier modèle le demande.
- **Phase D — animation** : faite sans rig payant pour Boule 01 (voir plus haut). Le rig Tripo (`POST /v3/animations/rig`, 0,25 $) ne sera utile que pour des gestes plus amples que la déformation par shader.
- **Phase F — collection** : les 17 autres formes, après validation de Boule 01 ; vues à préparer pour chacune, intégration du GLB dans le chat derrière l'activation existante, avec le portrait comme repli, et contrôle de taille/performance mobile.
- Questions ouvertes : convention gauche/droite de Tripo ; `balance` inclut-il ou non les crédits gelés (le serveur compare l'estimation à `balance` et Tripo refuse de toute façon avec 2010 sans facturer) ; pose qui salue (bras levé) ou pose neutre pour un futur rig.
