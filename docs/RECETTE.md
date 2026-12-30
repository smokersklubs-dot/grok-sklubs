# Recette d'une version : vérifier avant de dire « c'est en ligne »

Cette page est la liste à suivre **à chaque mise en ligne** d'une nouvelle version de Sklubot. Elle répond à quatre
questions, dans l'ordre :

1. **Quelle version tourne vraiment ?** (le numéro et le commit affichés par le serveur)
2. **Les contrôles automatiques sont-ils verts ?** (ce que la CI vérifie toute seule)
3. **Les services réels marchent-ils ?** (ce qu'aucun robot ne peut essayer : il faut tes vrais comptes)
4. **Peut-on revenir en arrière et réparer ?** (sauvegarde, retour arrière, alertes)

Imprime-la ou copie-la : chaque tableau a une colonne « Résultat / date » vide à remplir (✅, ❌ ou une note courte,
et la date). Une ligne ❌ ne bloque pas forcément la mise en ligne, mais elle doit être écrite quelque part.

La **qualification complète** d'une version (chaque fonction annoncée dans six états séparés, défauts connus,
blocages, exercice de restauration chiffré, verdict) est dans [release/](release/RAPPORT-FINAL.md) :
[état](release/ETAT.md), [matrice de recette](release/RECETTE.md), [exploitation](release/EXPLOITATION.md),
[rapport final](release/RAPPORT-FINAL.md).

## 1. Identifier la version

Le serveur dit lui-même quelle version il est. `GET /api/health` (public, sans compte) répond par exemple :

```json
{"ok":true,"status":"ok","code":"ok","version":"0.1.0","commit":"40b4f2a239e7…","builtAt":"2026-11-30T07:24:00.000Z"}
```

- `version` : le numéro du logiciel (`package.json`) ;
- `commit` : le commit Git exact qui a été construit ;
- `builtAt` : la date de construction de l'image.

Tu retrouves la même chose dans l'application : **Réglages → Docteur → « Cette version »** (web), **Réglages → À propos**
sur le téléphone (version de l'appli, puis « Serveur 0.1.0 · 40b4f2a »), et sous la version du **Relais** sur
l'ordinateur (« Serveur Sklubot 0.1.0 · 40b4f2a »). Le résumé copié depuis le Docteur commence aussi par la version.

### La commande `release:check`

Depuis ton ordinateur, dans le dossier du code (à jour : `git fetch` d'abord) :

```bash
git fetch
npm run release:check -- https://ton-adresse-sklubot.fr                 # compare avec origin/main
npm run release:check -- https://ton-adresse-sklubot.fr --ref v1.2.0    # ou avec une étiquette, une branche, un commit
# Candidat commercial : les avertissements sont aussi bloquants ; HTTPS et SHA Git complet exigés.
npm run release:check -- https://ton-adresse-sklubot.fr --ref HEAD --strict --companions
```

Elle ne fait que **lire** (aucun compte, rien d'écrit) et affiche une ligne par point :

| Point | Ce qui est vérifié |
|---|---|
| `health` | `/api/health` répond `ok: true` (`degraded` = avertissement : lis le `code`) |
| `version` | le commit en ligne est **celui attendu** (`origin/main` par défaut) |
| `web app` | la page d'accueil de l'application se charge |
| `static files` | les fichiers de l'application (`/assets/…`), le manifeste et l'icône répondent |
| `companions` | Avec `--companions`, contrôler 177 identifiants, 2 850 boucles et quatre WebP. Pour la [réception du catalogue](COMPAGNONS.md#contrôler-le-catalogue-servi), utiliser `--companions=full` sur le commit candidat, avec environ 817 Mo de transfert. |
| `public routes` | `/api/downloads`, `/telecharger`, `/confidentialite` répondent |
| `visitor /api/me` | un visiteur est bien vu comme « pas connecté » |
| `private routes` | `/api/bots` et `/api/health/deep` refusent un visiteur (401) |
| `security headers` | les en-têtes de sécurité sont là (CSP, nosniff, referrer-policy, x-frame-options) |
| `HSTS` (https seulement) | l'en-tête HSTS ; s'il manque, simple avertissement : c'est au proxy HTTPS de l'ajouter |

Résultat attendu : **« Read-only checks passed »**. Code de sortie 0 ; 1 s'il y a un FAIL. En mode `--strict`,
un avertissement (santé dégradée, HSTS absent ou désactivé, aucun fichier d'application distribué) devient un FAIL.
Ces lectures ne remplacent pas la réception commerciale des parcours authentifiés.

**« commit unknown »** veut dire que l'image a été construite sans le commit :

- **Coolify** : dans l'application, *Advanced → Build → Source commit availability* → « Available during build », puis
  redéploie. Coolify passe alors sa variable `SOURCE_COMMIT` à la construction
  ([documentation Coolify](https://coolify.io/docs/knowledge-base/environment-variables)). Coolify ne le fait pas par
  défaut, pour garder son cache : seule la dernière petite étape de la construction est refaite à chaque commit.
- **VPS** : `deploy/update.sh` donne le commit tout seul (`git rev-parse HEAD`) ; une installation plus ancienne le
  donnera à sa prochaine mise à jour.
- **À la main** : `docker build --build-arg SOURCE_COMMIT=$(git rev-parse HEAD) -f Dockerfile.production .`

Les fichiers Compose Coolify et préproduction transmettent explicitement `SOURCE_COMMIT` au build. Hors Coolify,
exporte `SOURCE_COMMIT` depuis `git rev-parse HEAD` avant `docker compose … build`. Sans valeur fournie, l'image
reste honnêtement `unknown` et la vérification de version échoue ; aucune variable d'exécution ne certifie le code construit.

| Étape | Résultat attendu | Résultat / date |
|---|---|---|
| `npm run release:check -- https://… --ref <SHA> --strict` | Read-only checks passed, commit = celui de la version prévue | |
| Réglages → Docteur → « Cette version » | même version et même commit (7 premiers caractères) | |

## 2. Contrôles automatiques obligatoires

Ils tournent tout seuls sur GitHub à chaque envoi (`.github/workflows/ci.yml`). **Une version ne part pas si l'un est
rouge.** Vérifie sur la page *Actions* du dépôt que le dernier passage sur le commit à mettre en ligne est vert :

| Contrôle (job CI) | Ce qu'il couvre | Résultat / date |
|---|---|---|
| `ci / server` | types ; contraste, taille des fichiers, 7 langues, liens des docs ; construction web et serveur ; tests web **avec le navigateur** (envoi et réception des messages, défilement, brouillons, clavier tactile, cartes d'accord, connexion des applis) ; tests du serveur avec Docker, l'ordinateur des bots, Chromium, age, gpg, ffmpeg ; sauvegarde et restauration ; image de production construite avec son commit | |
| `ci / web-browser` | toutes les pages de la galerie à 4 largeurs d'écran (rien ne déborde, tout se fait défiler) et l'audit d'accessibilité de chaque page | |
| `ci / mobile` | types et tests de l'appli mobile, fiche des boutiques | |
| `android / emulator` | l'APK installé sur un téléphone Android virtuel, connexion, discussion, mise en arrière-plan, rotation (limites ci-dessous) | |

**Aucun test ne peut « sauter » en silence dans la CI** : quand un outil manque (Chromium, Docker, l'image de
l'ordinateur des bots, age…), le test échoue au lieu de passer pour vrai (`SKLUBOT_REQUIRE_BROWSER`,
`SKLUBOT_REQUIRE_BUILD`, `SKLUBOT_REQUIRE_DOCKER`, `SKLUBOT_REQUIRE_TOOLS`). L'essai réel de lecture d'une appli de
bureau par accessibilité (Mousepad dans l'image de l'ordinateur des bots, `server/test/app-tree.test.ts`) tourne aussi
dans `ci / server`, sur l'image construite juste avant (`SKLUBOT_A11Y_IMAGE=sklubot-desktop`). Sur ta machine, il ne
tourne que si tu donnes ce nom d'image.

Sur ta machine, les mêmes contrôles : `npm run typecheck`, `npm run check:size`, `npm run check:i18n`,
`npm run check:docs`, `npm run build -w web`, `npm test -w web`, `npm test -w server`, `cd mobile && npm run qa`,
`cd companion && npm test`.

### Limites du test Android (`.github/workflows/android.yml`)

Ce test prouve que l'appli **s'installe, s'ouvre, se connecte et discute** sans planter. Il ne prouve **pas** le reste :

- **mode démo** : le serveur de test n'a aucun modèle d'IA (`DEMO_MODE=1`), les réponses sont fausses ;
- **pas de son** : l'émulateur tourne sans audio (`-noaudio`) : ni micro, ni dictée, ni appel vocal, ni lecture des voix ;
- **signé avec la clé de débogage** : l'APK testé n'est pas celui distribué (la vraie clé ne va jamais dans la CI) ;
- **un seul téléphone virtuel** (x86_64), pas de vrai appareil, pas d'iPhone, pas de notifications distantes.

Ces points restent à vérifier à la main (section 3).

## 3. Services réels à essayer à la main

Ce qui suit dépend de comptes chez d'autres services : la CI ne l'essaie qu'avec de faux serveurs. Fais-le avec **tes
vrais comptes**, sur le serveur en ligne, avec un bot de test. Le détail de chaque fonction et ce qui est « jamais
essayé en vrai » : [COUVERTURE.md](COUVERTURE.md).

### Canaux de discussion ([CANAUX.md](CANAUX.md))

| Service | Étapes | Résultat attendu | Résultat / date |
|---|---|---|---|
| Telegram | Réglages du bot → Canaux → Telegram, relie ton compte ; écris « bonjour » au bot dans Telegram ; demande-lui une action qui demande ton accord | Réponse dans Telegram ; carte d'accord avec ✅/❌ ; le ✅ fait l'action, la discussion apparaît aussi dans Sklubot | |
| Telegram (autre personne) | Depuis un autre compte Telegram, écris au bot | Un code d'accès de 8 caractères ; rien n'arrive au bot avant que tu acceptes la demande | |
| Slack | Crée l'appli Slack (jetons `xoxb-` et `xapp-`), colle-les dans Canaux → Slack, lie ton compte par le code en message privé ; écris au bot ; envoie-lui un fichier | Réponse en message privé, 👀 pendant le travail, fichier reçu et renvoyé, boutons ✅/❌ | |
| Discord | Colle le jeton du bot Discord, invite-le par le lien, lie ton compte en message privé ; écris-lui | Réponse en message privé, « écrit… » pendant le travail, boutons ✅/❌ | |
| Boîte mail (IMAP) | Canaux → Boîte mail : serveur, port 993, mot de passe d'application ; « Tester » ; envoie un e-mail à cette boîte | Test réussi ; le message arrive au bot ; un expéditeur inconnu est retenu jusqu'à ton accord | |

### Voix et réunions ([VOIX.md](VOIX.md))

| Service | Étapes | Résultat attendu | Résultat / date |
|---|---|---|---|
| Appel vocal (web) | Sur un téléphone, en https, ouvre un bot → bouton d'appel ; parle, coupe-le au milieu d'une phrase | Le bot t'entend, répond avec sa voix, s'arrête quand tu parles ; jamais de long silence | |
| Dictée (web et appli) | Bouton micro dans la zone de message, dicte une phrase | Le texte apparaît, juste, dans la zone de message | |
| Voix du bot | Réglages du bot → Voix → écouter | Chaque bot a sa voix ; la lecture marche sur le téléphone | |
| Bot en réunion ([EXTENSIONS.md](EXTENSIONS.md)) | Crée une vraie réunion Google Meet (ou Zoom, Teams, Jitsi), envoie son lien au bot, accepte la carte | Le bot entre comme invité nommé, s'annonce dans la discussion de la réunion, part sur un refus ; notes et actions postées à la fin | |

### Images, vidéos et modèles

| Service | Étapes | Résultat attendu | Résultat / date |
|---|---|---|---|
| Création d'image ([STUDIO-VIDEO.md](STUDIO-VIDEO.md)) | Réglages → Clés → Création : ta clé ; demande une image à un bot | Carte avec le prix avant ; image créée, marquée « Généré par IA » ; coût noté dans Usage | |
| Retouche d'image | Envoie une photo au bot et demande une modification (fond, recadrage) | Image modifiée renvoyée ; une photo d'une vraie personne demande ton accord | |
| Vidéo et montage | Demande une courte vidéo ; ouvre le Studio, coupe, ajoute des sous-titres, exporte | Prix annoncé et respecté ; vidéo lisible ; export MP4 qui se lit partout | |
| « Mon service » ([DEPLOIEMENT.md](DEPLOIEMENT.md#-mon-service---ton-propre-service-dia-facultatif)) | Réglages → Modèles → Mon service : adresse, clé, modèles → « Tester la connexion » ; choisis ce modèle pour un bot, discute | « La connexion fonctionne » ; le bot répond avec ce modèle | |
| Abonnements Claude / ChatGPT | Connecte ton abonnement dans l'ordinateur du bot ([INSTALLATION-VPS.md](INSTALLATION-VPS.md#utiliser-tes-abonnements-claude-et-chatgpt-sans-clé-dapi)) ; discute | Le bot répond ; aucune clé d'API utilisée | |

### Téléphones et ordinateur

| Service | Étapes | Résultat attendu | Résultat / date |
|---|---|---|---|
| Appli Android (vrai téléphone) | Installe l'APK de `/telecharger`, connecte-toi, discute, reçois une notification, appel vocal | Version et serveur affichés dans Réglages → À propos ; notification reçue ; son et micro marchent | |
| iPhone (web installé) | Safari → Partager → Sur l'écran d'accueil ; ouvre, discute, dicte | L'appli s'ouvre plein écran ; micro et dictée marchent | |
| Live Activity iPhone ([BOUTIQUES.md](BOUTIQUES.md)) | Seulement si allumée (`SKLUBOT_LIVE_ACTIVITY=1`, `LIVE_ACTIVITY_PUSH=1` et clé APNs) : lance une tâche longue | La tâche du bot s'affiche sur l'écran verrouillé et la Dynamic Island ; « Arrêter » ouvre l'appli et demande confirmation. **Jamais encore essayé sur un iPhone** | |
| Relais sur ton ordinateur ([companion/LISEZMOI.md](../companion/LISEZMOI.md)) | Installe le Relais, relie-le, laisse un bot faire une action sur ton écran | Version du Relais et du serveur affichées ; chaque prise de main demande ton accord ; le bouton Stop arrête tout | |
| Connexion Google / Microsoft | Réglages → Connecteurs → Google : connecte-toi, demande au bot tes 3 derniers e-mails | Connexion acceptée ; le bot lit les e-mails ; un envoi demande ton accord | |

## 4. Revenir en arrière et réparer

### Exercice de restauration (une fois par mois, et avant une grosse mise à jour)

Suis [SAUVEGARDE.md](SAUVEGARDE.md#vérifier-quune-sauvegarde-se-restaure--lexercice) : l'exercice restaure la dernière
sauvegarde dans une **copie isolée** (rien ne touche le vrai serveur), vérifie la santé, les comptes et le déchiffrement.
Sans SSH, la sauvegarde automatique depuis l'application : [SAUVEGARDE.md](SAUVEGARDE.md#sauvegarde-automatique-depuis-lapplication-sans-ssh).

| Étape | Résultat attendu | Résultat / date |
|---|---|---|
| Dernière sauvegarde de moins de 26 h | `/api/health` ne dit pas `backup_old` | |
| `deploy/restore-drill.sh` sur la dernière sauvegarde | « RÉSULTAT : RESTAURATION VÉRIFIÉE » : la copie répond à `/api/health`, base intègre, nombres identiques, valeur scellée lisible | |

### Retour à la version d'avant

- **VPS** : les mises à jour automatiques reviennent seules à la version d'avant si la santé ne répond plus
  ([DEPLOIEMENT.md](DEPLOIEMENT.md#mises-à-jour-automatiques-option-éteinte-par-défaut--l168)). À la main :
  `git checkout <commit ou étiquette d'avant>` puis `deploy/update.sh` (la sauvegarde est faite d'abord).
- **Coolify** : redéploie le commit précédent depuis l'historique des déploiements de l'application.
- **Base de données** : la nouvelle version garde une copie de la base avant chaque migration ; une base plus récente
  que le code est refusée sans être touchée. Revenir en arrière après une migration = **restaurer la sauvegarde d'avant
  la mise à jour** ([SAUVEGARDE.md](SAUVEGARDE.md#restaurer-pour-de-vrai), [DEPLOIEMENT.md](DEPLOIEMENT.md#mise-à-jour-depuis-une-version-précédente-coolify)).
- Après un retour arrière, relance `npm run release:check -- https://… --ref <commit d'avant>` : il doit être vert.

| Étape | Résultat attendu | Résultat / date |
|---|---|---|
| Commit d'avant noté avant la mise à jour | écrit ici : | |
| (si besoin) retour arrière fait, `release:check` vert sur l'ancien commit | All checks passed | |

### Alertes

| Étape | Résultat attendu | Résultat / date |
|---|---|---|
| Un moniteur externe (Uptime Kuma, etc.) surveille `/api/health` ([DEPLOIEMENT.md](DEPLOIEMENT.md#1-mise-en-ligne-coolify-ou-tout-serveur-avec-docker)) | Il alerte quand `status` n'est pas `ok` ; essaie : arrête le service une minute, l'alerte arrive | |
| Page Surveillance (Réglages → Surveillance, propriétaire) | Aucune alerte critique inattendue ; les alertes t'arrivent (notification ou e-mail) | |
| Métriques (facultatif, `METRICS_TOKEN`) | `GET /api/metrics` avec le jeton répond ; sans jeton : refusé | |

---

Signature de la recette : version `____` · commit `________` · date `__/__/____` · par `________`
