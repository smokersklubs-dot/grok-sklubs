# SKLUBOT V1.0 — Réception FINAL RELEASE, passe 1 (13 décembre 2026)

Candidat : branche `claude/peaceful-hypatia-i41yml`, consolidation locale de `main` + #205 + #203 (aucune fusion dans `main`,
aucun déploiement, aucune dépense, aucune image générée, aucune publication distante). Les captures et rapports de ce dossier
viennent d'une application réellement compilée, avec un compte **synthétique** et une base SQLite dédiée (scheduler coupé,
shell désactivé). Les chiffres ci-dessous sont ceux observés ; rien n'est simulé.

## Phase 00 — consolidation (fait)
- #205 (garde fail-closed) et #203 (18 PNG) fusionnés sans conflit dans la branche de réception.
- 18/18 PNG : SHA-256, Git blob SHA et taille conformes au manifeste (20 233 565 octets). Fichiers non modifiés.
- Tests ciblés `social-*` + `fin03-social-http` : **47/47** sous Node 22.23.5 (le brief citait 22.22.1) sur ce candidat.
- `npm run build` (web + serveur) : OK.

## Phase 01 — Docker Linux (cause identifiée, correctif déjà dans main)
- Échec CI du #203 (job server 151220089199) : `touch-screen.test.mjs:526`, `waitForFunction` expiré à **60 s** (ancien test).
  Le #203 est issu d'un `main` antérieur aux correctifs `adc2883`/`0ecf944` (attente de 120 s) et à l'attente d'une vraie
  bannière RFB (`screen-relay.sh control`) avant d'ouvrir le viewer. Ces deux éléments sont dans le candidat consolidé.
- Preuves locales, image `sklubot-desktop` construite depuis `docker/desktop` (Docker 29.9.3, Chromium Playwright) :
  test réel 4/4 réussis en 12,5–14,3 s ; sous charge CPU ×2 : 20,0 et 21,0 s ; fichier complet `touch-screen.test.mjs` 21/21.
  Démarrage à froid mesuré : X prêt 0,24 s, bannière RFB 0,32 s. Aucun timeout relevé, test non désactivé, précision inchangée.
- **Correction du diagnostic ci-dessus** : la CI du SHA `8c3a1f1` (run 49175575171) a échoué sur ce test avec le test à jour
  (120 s, bannière RFB déjà obtenue) : le blocage est donc dans la page (canvas noVNC jamais à 1280), pas dans X/x11vnc/relais, et
  ce n'était pas seulement l'ancien test du #203.
- Sur `68067c3` (seul ajout : traces de diagnostic en cas d'échec, timeouts et assertions inchangés) : run 49192507071, tentatives
  1 et 2 vertes, `android` (lancé à la main) vert. **Instabilité intermittente** ; elle a ensuite
  échoué sur `333aeb9` (run 49496538000) et les traces `[touch-diag]` ont donné la cause (ci-dessous).
- **Cause établie (`333aeb9`)** : la page n'a jamais chargé. Toutes les requêtes de Chromium échouent en `net::ERR_NETWORK_CHANGED`
  (le `docker run` du bureau crée une interface réseau pendant le chargement) ; aucun client WebSocket, 0 octet au relais ; Xvnc,
  x11vnc, géométrie et charge étaient sains. **Reproduit en local** en créant/supprimant des réseaux Docker pendant le test :
  échec à ~120 s. **Correctif** (test seulement) : reprise du chargement après `ERR_NETWORK_CHANGED` (reload débouncé, 40 max) et
  l'erreur d'import dynamique qui en résulte n'est écartée que dans ce cas. Timeouts et précision inchangés. Avec perturbation :
  échec (141 s) → réussite (19,8 s) ; sans : 21/21 et 12–13 s. Reste à confirmer sur la CI.
- Notes d'environnement (hors dépôt) : Docker Hub renvoie 429 depuis ce réseau ; `mirror.gcr.io` + sources apt en HTTPS ont
  servi à construire l'image sans modifier le Dockerfile.

## Phase 02 — préproduction (partiel)
- Aucun accès SSH Contabo dans cet environnement (pas de client ssh, pas de clé). Seule l'API Coolify répond (lecture :
  9 applications ; `sklubot-preprod` est arrêtée, liée à une autre branche et à un jeton de tunnel).
  Je n'ai rien créé ni modifié sur Coolify : le déploiement d'une préproduction attend votre feu vert explicite
  (application existante à réutiliser ou nouvelle application dédiée ?).
- Substitut local isolé, sans lien avec la production : serveur compilé, `/api/health` OK, session authentifiée, migrations
  appliquées au démarrage, Social Studio disponible. Sauvegarde/rollback Coolify : **non qualifiés** (rien déployé).
- Mise à jour (feu vert « tu as tous les droits » du propriétaire) : l'application existante `sklubot-preprod` (projet
  « Recette isolée », volume et réseau séparés de la production) a été pointée sur la branche du candidat puis déployée deux
  fois sur `a1c67da`. **Les deux déploiements ont échoué** (statut `failed`, environ 3 minutes) ; le conteneur en cours
  (ancien contenu de `main`, `running:healthy`) n'a pas été remplacé. Cause **non établie** : les journaux de déploiement
  sont refusés au jeton API (`read:sensitive`). Les étapes de `Dockerfile.production` rejouées sans Docker sur un clone
  propre (npm ci, build, prune, rendu hors ligne, fichiers copiés, démarrage + `/api/health`) passent ; le build Docker
  complet n'a pas pu être reproduit ici. Hypothèses non vérifiées : limite de téléchargement d'image, mémoire/disque du
  build, ou contrôle de santé. La branche de l'application a été remise sur `main`. Aucune preuve de préproduction à ce jour.
- Cause établie ensuite (lecture seule des journaux Coolify par une session sur le PC du propriétaire) : les deux échecs
  venaient de « Docker Compose file not found at: /docker-compose.preprod.yml ». Ce fichier existait sur `main` mais pas sur la
  branche du candidat (`a1c67da`). Correctif : `main` rapportée dans la branche (fusion `fe2aaff`, sans conflit ; rien n'est
  fusionné dans `main`). Le déploiement de `sklubot-preprod` sur `fe2aaff` a ensuite **réussi** (statut Coolify `finished`,
  application `running:healthy`). Non vérifié : le health HTTP depuis l'extérieur (la route Cloudflare n'existe pas encore),
  la réception Social Studio, les connexions OAuth et la sauvegarde/restauration de cette préproduction.
- Route publique créée par le propriétaire (tunnel Cloudflare « sklubot », commit `95d7d769` : la préproduction rejoint
  le réseau `sklubot_net` sous le nom `sklubot-preprod`, jamais `sklubot`). Après fusion de `main` et redéploiement sur
  `d00732a` (statut Coolify `finished`, `running:healthy`), `GET https://sklubot-preprod.sklubs.fr/api/health` répond
  `ok` (version 0.1.0) après un court 502 de démarrage. Le champ `commit` vaut `unknown` : la variable `SOURCE_COMMIT`
  n'est pas transmise au build (réglage Coolify « Source commit availability » à vérifier). Compte synthétique, réception
  Social Studio, OAuth, appareils et sauvegarde/restauration de la préproduction : toujours non faits.

## Phase 03 — 18 maquettes
- Outils étendus : `scripts/pixel_close.py --manifest …` (taille et SHA par référence, mêmes règles strictes : ni resize ni
  masque ni tolérance) ; `SKLU_QA_SUITE=social web/scripts/pixel-close-live-receipt.mjs` (captures du vrai Social Studio à
  1296×768 et 752×1344, plus 6 écrans à 390×844, erreurs JS/API, débordement horizontal).
- Résultat captures : 18/18 écrans atteints, 0 erreur JS, 0 appel API en échec, 0 débordement ; 390×844 : 6/6.
- Résultat Pixel Close : **échec (18/18 en « différence à examiner »)**, écart moyen 18–55 / 255. Ce n'est pas un défaut de
  capture : l'interface réelle diffère structurellement des cibles. Aucune métrique ni donnée n'a été inventée pour réduire l'écart.
- Écarts constatés (à arbitrer par le propriétaire, pas corrigés dans cette passe) :
  1. SS01 montre un tableau de bord agrégé (portée, engagement, abonnés, vues, comptes, prochains posts, agent, calendrier,
     file d'approbation) ; l'application a un en-tête, 4 compteurs et des onglets — pas de page d'accueil agrégée.
  2. SS03 montre un éditeur riche, des onglets Composer/Variantes/Aperçu, un sélecteur de réseaux, des variantes par réseau,
     des médias et un bloc de planification ; le composer réel est un formulaire plus simple.
  3. Incohérences dans les références : « 2.345 abonnés » et métriques inventées (impossibles sans compte connecté),
     date « 12 déc. 2024 » alors que nous sommes en 2026, entrée « Agents » surlignée sur un écran de composer,
     bandeau de maintenance fictif. Ce sont des cibles candidates, pas des preuves de fonctionnalité.
  4. L'étiquette « Production » du bandeau s'affichait alors que le mode local interdit toute publication distante :
     **corrigé** (« Mode local » tant que la publication distante est désactivée, 7 langues ; typecheck et i18n verts).
  5. Les écrans SS13/SS15/SS16/SS17 n'ont pas d'équivalent exact (programmation, erreurs, OAuth, approbation) sans compte
     connecté ; captures = états réels les plus proches (voir `capture-report.json`, champ `state`).

## Adaptation de l'interface aux cibles (décision du propriétaire : « adapter l'interface aux cibles »)
- **SS01/SS07 — fait** : onglet « Tableau de bord » (par défaut), `SocialDashboard.tsx` : 4 cartes (Portée, Engagement, Abonnés, Vues :
  « — » avec la raison, jamais de chiffre inventé), comptes connectés, prochains posts, agent assistant (bouton désactivé avec
  raison en mode local), semaine, file d'approbation ; 7 langues ; typecheck, i18n et 648 tests web verts ; captures 18/18 et
  390 px 6/6 sans erreur ni débordement. Pixel Close toujours **non identique** (SS01 mae 22,1/255) : le reste de la coque
  (barre latérale, bandeau, en-tête) diffère aussi des cibles et n'a pas été touché.
- **SS03/SS09 (composer) — partiel** : trois onglets d'accès rapide « Composer / Variantes / Aperçu et planification » qui font défiler
  vers les sections existantes (rien masqué, comportement inchangé ; « Variantes » désactivé sans compte choisi ; mouvement réduit
  respecté ; 44 px) ; 7 langues ; 648 tests web verts ; captures 18/18 et 390 px 6/6. L'écart Pixel Close ne bouge pas
  (SS03 mae 25,3/255). **Non fait** : éditeur de texte riche (non supporté par tous les réseaux, à cadrer), sélecteur de réseaux en
  pastilles, cartes Variantes par réseau et Médias de la cible, bloc de planification avec fuseau et bouton « Planifier ».
- Non fait : l'accès SSH Contabo n'a pas été trouvé (dossier du PC non servi aux sessions cloud) ; OAuth Facebook Pages,
  Instagram pro et LinkedIn autorisés comme comptes de test, mais aucun identifiant ni application développeur n'est disponible ici.

## CI (résumé)
| SHA | Run | Résultat |
|---|---|---|
| `8c3a1f1` | ci 49175575171 | échec : `server` (test tactile Docker, 648/649) ; autres jobs verts |
| `8c3a1f1` | android 49175575156 | échec d'infrastructure (téléchargement de l'image émulateur expiré) |
| `68067c3` | ci 49192507071, tentatives 1 et 2 | vert |
| `68067c3` | android (workflow_dispatch) | vert |
| `a1c67da` | ci 49502930422, tentatives 1 et 2 | vert (test tactile Docker passé 2 fois de suite : insuffisant pour le déclarer stable) |

## Phase 04 — fonctionnalités (qualifié via API réelle, compte synthétique)
Création campagne, création/modification de brouillon, verrou de révision (modification périmée refusée : « stale »),
persistance, validation du fuseau horaire (heure sans fuseau refusée). Approbation et outils d'agents : fermés en mode local
avec message explicite (`social_local_only`), bouton agent désactivé avec raison. Par l'interface réelle (Playwright, compte fictif, SHA `22ff596`) : création, persistance après rechargement, réouverture,
modification (révision 2), suppression, ouverture des onglets File, Statistiques, Campagnes, À valider : 10/10, 0 erreur JS/API.
Non vérifiés ici : glisser-déposer, médias, historique, statistiques non vides, file d'attente avec données, rédaction agent (désactivée en local).

## Phase 05 — audit du code des connecteurs (lecture seule ; aucune plateforme qualifiée)
Relu : `server/src/social-oauth.ts`, `social-store.ts`, `social-publisher.ts`, `social-net-postiz.ts`, `social-registry.ts`. Aucun appel externe.
- **OAuth** : code d'autorisation avec PKCE S256 lorsque la plateforme le prévoit ; état aléatoire (24 octets), stocké haché, lié au
  propriétaire connecté, valable 10 min, **supprimé à la lecture** (usage unique) ; vérificateur PKCE stocké chiffré.
- **Secrets** : clés d'application, identifiants de compte et vérificateur passent par `sealValue` / `openValue` ; si la clé de données a
  changé, le compte demande une reconnexion (message `sealed`) ; à la révocation les identifiants sont remplacés par un objet vide.
- **Expiration** : le publisher rafraîchit le jeton lorsque l'expiration est à moins de 5 min.
- **Postiz** : déjà isolé. Provider optionnel, instance séparée de l'utilisateur, appels HTTPS uniquement (https imposé), aucun code
  AGPL dans le dépôt, limiteur de débit dédié. Le retrait « fonctionnel » dans la distribution commerciale est donc une décision
  de produit (masquer le provider), pas un risque de licence constaté ici. Les données historiques ne sont pas touchées.
- **Bac à sable** : n'existe que si `SOCIAL_SANDBOX=1`.
- **Non vérifié, car exige un compte réel** : permissions effectivement accordées, identité distante, reconnexion/révocation réelles,
  quotas et coûts, isolation entre clients sur un déploiement. Les tests `social-*` couvrent les garde-fous hors ligne seulement.

## Phases 06–08 — bloquées (autorisations / accès réels requis)
Aucun compte de test OAuth, aucun connecteur activé, aucune publication réelle, aucun iPhone/Android/iPad/macOS/Windows
physique, aucune sauvegarde/restauration testée sur serveur. Les suites unitaires sociales (47) couvrent les garde-fous
hors ligne ; elles ne qualifient aucune plateforme. Le retrait de la dépendance Postiz dans la distribution commerciale n'est pas traité.

## Phase 09 — décisions et accès nécessaires
1. Préproduction Coolify : réutiliser `sklubot-preprod` (branche à changer) ou créer une application dédiée, et fournir l'accès SSH.
2. Comptes de test OAuth autorisés (ordre : Facebook Pages, Instagram pro, LinkedIn…) et leurs politiques.
3. Appareils physiques pour la réception mobile.
4. Arbitrage sur les écarts SS01/SS03 : adapter l'interface aux cibles (nouveau travail de design) ou les ajuster.
5. Lancer la CI complète sur le SHA du candidat (non exécutée ici).
