# État de la version : où on en est, ce qui bloque, quoi faire ensuite

Mis à jour le 30/11/2026. Recette détaillée : [RECETTE.md](RECETTE.md). Exploitation : [EXPLOITATION.md](EXPLOITATION.md).
Verdict : [RAPPORT-FINAL.md](RAPPORT-FINAL.md).

## Version

| Quoi | Valeur | Preuve |
|---|---|---|
| `main` | `df07d43` (30/11/2026 09:44 +0100, « Merge pull request #13 », fidélité des personnages) | `git log origin/main` |
| CI de `main` | **rouge** : job `server`, 1 test sur 1 977 en échec (double authentification, n° 1578) | run GitHub 46384265346 |
| Branche de travail | `claude/trusting-knuth-awqogb`, commit `a78dd62` (30/11/2026 11:11 UTC), 7 commits devant `main` | `git log origin/main..HEAD` |
| CI de la branche | **verte** sur `f06658c` (jobs `server`, `web-browser`, `mobile`, `android / emulator`) ; en cours sur `a78dd62` à la rédaction | runs 46403398970, 46403407132 |
| Production `https://sklubot.sklubs.fr` | répond `{"ok":true,"status":"ok","code":"ok"}` **sans version ni commit** (lu le 30/11/2026) : le code en ligne est **antérieur à `7739621`** (qui ajoute la version et n'existe que sur la branche). Commit exact : **inconnu** | `GET /api/health` |
| Version du logiciel | `0.1.0` (`package.json`) ; appli mobile `1.1.0` (`mobile/app.config.ts`) ; APK servi `1.3.0` (appli `android/`, 16/11 ; appli et APK retirés le 17/12/2026) ; bureau `1.0.1` (18/11) | fichiers cités |
| Schéma de la base | 29 migrations sur la branche et sur `main` ; 28 au 27/11 (`df8c5e0`) | `server/src/migrations/` |

Ce que la branche apporte par rapport à `main` : version traçable et `release:check` (`7739621`), commandes « / »
et listes de choix plus sûres, suite de charge et rapport [../CAPACITE.md](../CAPACITE.md) (`f06658c`), CI de bureau
et Android plus stricte (`a78dd62`).

## Périmètre

**Ce qui est annoncé** (README, [../COUVERTURE.md](../COUVERTURE.md), [../OUVERTURE-PUBLIQUE.md](../OUVERTURE-PUBLIQUE.md),
[../DEPLOIEMENT.md](../DEPLOIEMENT.md), [../SAUVEGARDE.md](../SAUVEGARDE.md)) : comptes, bots et mémoire,
conversation, voix, travail des agents (ordinateurs, outils, approbations, routines, plafonds), fichiers et artefacts
(dont React), applications connectées, offres et paiements, distribution (web, web mobile, Android, iOS, bureau
Electron, Relais), exploitation. Les 87 lignes de [RECETTE.md](RECETTE.md#matrice) le couvrent.

**Objectif de lancement : 20 personnes en même temps**, sur un seul serveur (décision du propriétaire).

**Hors du périmètre de cette qualification** : les essais avec de vrais services tiers (aucune clé utilisée), le
serveur de production (seul `GET /api/health` a été lu), les vrais téléphones et ordinateurs des utilisateurs.

## Décisions déjà prises par le propriétaire

| Date | Décision | Source |
|---|---|---|
| 22/11/2026 | Nouveau bot **« Équilibré » par défaut** ; paiements et suppressions demandent toujours | [../audits/A-FAIRE.md](../audits/A-FAIRE.md#décisions-prises-par-le-propriétaire-22112026) |
| 22/11/2026 | Routines **dans leur propre fil**, seul le résultat arrive dans le chat principal | idem |
| 22/11/2026 | **Jusqu'à 3 tâches en parallèle par bot**, avec garde-fous | idem |
| 22/11/2026 | Code sous MIT / Apache 2.0 réutilisable avec attribution ; non commercial, AGPL, sans licence : idées seulement ; salle blanche pour rakazo et nod | idem |
| 25/11/2026 | `WebFetch` retiré des bots sur abonnement quand leur navigateur est prêt (n° 8) | [../audits/A-FAIRE.md](../audits/A-FAIRE.md#5-décisions-pour-le-propriétaire) |
| 25/11/2026 | Tout le lot d'outils dans l'image du bot (sauf `sloplint`), télémétrie coupée (n° 10) | idem |
| 25/11/2026 | Craft Anything : en direct quand le propriétaire suit, seul sinon (n° 15) | idem |
| 25/11/2026 | Routines au moins toutes les 15 min (sans plafond en auto-hébergé) ; alerte « nouvel appareil » et clés d'accès ; réseau des bots (proxy, sortie par la maison, Web Bot Auth) ; pas de musique ; 5 langues ajoutées | [../audits/A-FAIRE.md](../audits/A-FAIRE.md) (ligne « Décisions du 25/11/2026 ») |
| 30/11/2026 | **Voix temps réel xAI et « équipe Grok » retirées**, remplacées par **« Mon service »** (ton propre service d'IA) | demande du propriétaire ; commits `fc816d9`, `c63f146` ; aucun code xAI dans `server/src/voice/` |
| 30/11/2026 | **Objectif de lancement : 20 personnes en même temps** | demande du propriétaire ; [../CAPACITE.md](../CAPACITE.md) |
| 30/11/2026 | **Lancement : comptes gratuits + OpenRouter.** Une nouvelle personne commence gratuite ; ses bots utilisent les modèles gratuits d'OpenRouter (`openrouter/free`, clé du serveur, part du jour par compte) ; elle peut se connecter avec son propre compte OpenRouter et y acheter du crédit elle-même. Jamais de modèle payant en secours. Modèles gratuits partagés, limités, pas garantis pour toujours. **Essai réel à faire** (clé à poser, 10 crédits à acheter une fois) | demande du propriétaire ; [../DEPLOIEMENT.md](../DEPLOIEMENT.md#lancement-avec-des-comptes-gratuits--modèles-gratuits-dopenrouter) ; [RECETTE.md](RECETTE.md) PAY-8, PAY-9 |
| 30/11/2026 | **Coolify : régler « Source commit availability »** pour que la version en ligne soit lisible — **décidé, pas encore fait** | [../RECETTE.md](../RECETTE.md#la-commande-releasecheck) ; production sans version |

Décisions **encore ouvertes** (A-FAIRE § 5, sans « DÉCIDÉ ») : accords sans réponse dans une routine (n° 2),
plusieurs comptes d'abonnement avec bascule (n° 5), mémoire par le sens (n° 6), second facteur avant les actions du
plancher (n° 9), voix temps réel payante (n° 11), adresses MCP locales (n° 12), ordre des canaux (n° 13), mises à
jour automatiques (n° 14, construites mais éteintes). Et trois nouvelles, nées de cette recette :

1. **Abonnements payants** : on garde le paiement **à la main** par l'opérateur (seul existant), ou on fait écrire un
   vrai abonnement Paddle (prélèvement récurrent) avant d'en vendre ? Le code n'a **aucun** abonnement automatique
   (`server/src/billing/provider.ts`).
2. **Quelle appli Android distribuer** : l'APK servi aujourd'hui (`android/`, 16/11, sans voix) ou l'appli `mobile/`
   testée en CI (il faut alors la clé de signature) ? — Tranché le 17/12/2026 : l'ancienne appli `android/` est retirée,
   seule l'appli `mobile/` reste ([PLAN-100.md](PLAN-100.md), décision 1.5).
3. **xAI comme simple fournisseur de modèles et d'images** (`server/src/llm/index.ts`, `images.ts`) : on le garde ?

## Blocages qui demandent le propriétaire

Chaque blocage : l'action exacte, puis le contrôle qui prouve qu'il est levé.

| N° | Blocage | Action exacte | Contrôle qui le lève |
|---|---|---|---|
| B-01 | Aucun service réel essayé (modèles, Telegram, Slack, Discord, e-mail, Google, images, voix) | Créer un **bot de test** sur la production et suivre [../RECETTE.md](../RECETTE.md) § 3 avec tes vrais comptes ; mettre les clés dans Coolify ou dans Réglages, **jamais** dans le dépôt ni dans une conversation | chaque ligne du § 3 a un ✅ et une date ; puis la colonne ④ de [RECETTE.md](RECETTE.md#matrice) passe à « oui » ligne par ligne |
| B-02 | Paiement Paddle jamais essayé | Ouvrir un compte **Paddle sandbox**, créer le produit et le webhook vers `https://sklubot.sklubs.fr/api/billing/paddle/webhook`, mettre les variables `PADDLE_*` de sandbox ([../MODE-HEBERGE.md](../MODE-HEBERGE.md)) | un achat de crédits en sandbox crédite le compte une seule fois ; un remboursement sandbox les retire ; la page d'administration montre l'événement |
| B-03 | Appli iOS jamais construite ni essayée | Un **compte Apple Developer** (99 $/an) et un **Mac** (ou EAS Build d'Expo avec `EXPO_TOKEN`) ; `SKLUBOT_APPLE_TEAM_ID` ([../BOUTIQUES.md](../BOUTIQUES.md)) | l'appli s'installe sur un vrai iPhone (TestFlight), se connecte, discute ; Live Activity visible sur l'écran verrouillé |
| B-04 | Aucune version Android signée | Créer les 4 secrets GitHub `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` avec la clé **existante** `sklubot-release.jks` ([../DEPLOIEMENT.md](../DEPLOIEMENT.md#publier-lappli-android-depuis-github-action-du-propriétaire)) ; puis trancher la décision 2 ci-dessus | Actions → android → Run workflow (« release ») vert ; l'empreinte dans `apksigner.txt` est celle de ta clé ; l'APK s'installe par-dessus l'ancien sur un vrai téléphone |
| B-05 | Aucune alerte ne sort du serveur | Brancher un moniteur externe (Uptime Kuma, Better Stack…) sur `https://sklubot.sklubs.fr/api/health` qui alerte si `status` ≠ `ok` (pas seulement sur le code HTTP), vers ton téléphone ou ta boîte ; régler les e-mails du serveur (SMTP) | arrêter le service une minute dans Coolify : l'alerte arrive ; la remettre : le retour est signalé |
| B-06 | Version en production illisible | 1) fusionner la branche dans `main` (CI verte d'abord) ; 2) Coolify → l'application → *Advanced → Build → Source commit availability* → « Available during build » ; 3) redéployer | `npm run release:check -- https://sklubot.sklubs.fr` affiche « All checks passed » et le bon commit |
| B-07 | Endurance de 12 h jamais faite | Une machine de test (4 vCPU, 8-16 Go, 40 Go libres), **après** la correction des défauts de charge : `npm run load -- --scenario soak --minutes 720 --routines daily` ([../CAPACITE.md](../CAPACITE.md)) | mémoire du serveur ± 10 % sur 12 h, aucune erreur, aucun blocage > 1 s, rapport ajouté à [../CAPACITE.md](../CAPACITE.md) |
| B-08 | Sauvegarde de production non prouvée | En SSH sur le serveur Coolify : régler `deploy/backup.sh` en tâche cron avec une clé age **et** une copie distante ([../SAUVEGARDE.md](../SAUVEGARDE.md#coolify)), ou la sauvegarde automatique S3 de l'appli | `/api/health/deep` montre une sauvegarde de moins de 26 h ; `deploy/restore-drill.sh` sur la dernière archive affiche « RÉSULTAT : RESTAURATION VÉRIFIÉE » |
| B-09 | `main` non protégée et CI rouge | Settings → Branches → règle sur `main` (PR obligatoire, contrôles `server`, `web-browser`, `mobile`, `emulator` obligatoires) ([../DEPLOIEMENT.md](../DEPLOIEMENT.md#protection-de-la-branche-main-action-du-propriétaire)) | `gh api repos/smokersklubs-dot/grok-sklubs/branches/main/protection` ne dit plus « Branch not protected » ; CI de `main` verte |
| B-10 | Ouverture au public pas prête | SMTP réel, clés Turnstile, CGU / mentions / confidentialité relues par un professionnel ([../OUVERTURE-PUBLIQUE.md](../OUVERTURE-PUBLIQUE.md#à-vérifier-avant-douvrir)) | la liste « À vérifier avant d'ouvrir » est entièrement cochée, avec la date |
| B-11 | Applis de bureau non signées | Certificats de signature (Windows : Authenticode ; macOS : Developer ID + notarisation) | une installation neuve ne montre plus l'avertissement SmartScreen / Gatekeeper |
| B-12 | L'APK Android est bloqué sur les téléphones Samsung (Bloqueur automatique, puis Google Play Protect), vu le 30/11/2026 ([RECETTE.md](RECETTE.md#distribution) DIS-10) | **Publier sur Google Play** : étapes ci-dessous | l'appli `fr.sklubot.app` s'installe depuis Google Play sur le Samsung du propriétaire, sans aucun avertissement ; puis `/telecharger` peut remplacer « Bientôt sur Google Play » par le lien de la fiche |

## Publier sur Google Play (action du propriétaire)

Pourquoi : l'APK installé depuis un fichier est bloqué sur Samsung (B-12). La variante **store** (`fr.sklubot.app`, sans
relais téléphone ni service d'accessibilité, [../../mobile/README.md](../../mobile/README.md)) est faite pour Google Play.
En attendant, les pages proposent d'abord l'appli web (DIS-11). Ce qui existe déjà : le job `release` de
[`.github/workflows/android.yml`](../../.github/workflows/android.yml) construit l'APK « complet » **et** l'AAB « store »
signés (artefact `android-release`) ; la fiche (textes en 7 langues, captures, sécurité des données) est prête dans
[../../mobile/STORE.md](../../mobile/STORE.md) et `mobile/store/`.

1. **Compte développeur Google Play** (25 $, une fois) : <https://play.google.com/console/signup>. Google vérifie ton
   identité (quelques jours). Un compte **personnel** récent doit faire un **test fermé avec au moins 12 testeurs pendant
   14 jours** avant de publier pour tout le monde ([../BOUTIQUES.md](../BOUTIQUES.md#ce-quil-te-faut-à-créer-une-seule-fois)).
2. **Les 4 secrets de signature** dans GitHub (Settings → Secrets and variables → Actions), avec la clé **existante**
   `sklubot-release.jks` : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
   `ANDROID_KEY_PASSWORD` — commandes exactes dans
   [../DEPLOIEMENT.md](../DEPLOIEMENT.md#publier-lappli-android-depuis-github-action-du-propriétaire) (lève aussi B-04).
3. **Construire** : Actions → android → Run workflow → cocher « release » (ou pousser un tag `android-vX.Y.Z` égal à
   `VERSION` de `mobile/app.config.ts`). Le job échoue en nommant les secrets manquants s'il en manque un.
   Télécharger l'artefact `android-release` : `sklubot-store.aab`, `SHA256SUMS.txt`, `apksigner.txt`.
4. **Créer l'appli dans la Play Console** : nom du paquet `fr.sklubot.app` ; accepter **Play App Signing** (Google
   garde la clé de diffusion, ta clé devient la clé d'importation).
5. **Remplir la fiche et le contenu de l'appli** en copiant [../../mobile/STORE.md](../../mobile/STORE.md) et
   `mobile/store/listing.json` (confidentialité `https://sklubot.sklubs.fr/confidentialite`, compte de démonstration pour
   l'examen, classification, public 18+, sécurité des données, service de premier plan « micro ») : pas à pas dans
   [../BOUTIQUES.md](../BOUTIQUES.md#google-play-console).
6. **Tests → Test fermé** : envoyer `sklubot-store.aab`, inviter 12 testeurs, attendre 14 jours (compte personnel
   récent) ; puis **Production → Créer une version → Envoyer pour examen**.
7. **Après la mise en ligne** : remplacer « Bientôt sur Google Play » (clé `ai.play`, `web/src/i18n/*.ts`) par le lien
   de la fiche, et repasser DIS-10 / D-24 de [RECETTE.md](RECETTE.md#distribution).

Contrôle : sur le Samsung du propriétaire, l'appli s'installe depuis Google Play sans « Bloqueur automatique » ni Play
Protect, se connecte à `https://sklubot.sklubs.fr` et discute avec un bot.

## Travaux en cours (30/11/2026)

| Travail | Qui | Fichiers | Ce qui le termine |
|---|---|---|---|
| Correction des 8 défauts de charge (D-01 à D-08) | autre session | `server/src/scheduler.ts`, `routines.ts`, `cron.ts`, `db.ts`, `pagecheck.ts`, `snapshots.ts`, `auth.ts`, `diskwatch.ts` ; `docs/CAPACITE.md` | tests verts en CI, puis `npm run load` refait : 20 personnes **avec** une routine toutes les 15 min, réponse p95 < 3 s |
| CI : workflows et contrôles des dépendances | autre session | `.github/workflows/` | CI verte sur la branche |
| Qualification de version (ce dossier) | cette session | `docs/release/`, `scripts/release/` | ce dossier relu ; `npm run check:docs` vert |

## Prochaine action exacte

1. Quand la correction des défauts de charge est poussée : attendre la **CI verte** de la branche, puis relancer
   `npm run load -- --scenario soak --minutes 45` (routines toutes les 15 min, le défaut de ce scénario) et vérifier que la réponse p95 reste sous 3 s
   avec 20 personnes et une routine toutes les 15 minutes.
2. Fusionner la branche dans `main`, régler Coolify (B-06), redéployer, et lancer
   `npm run release:check -- https://sklubot.sklubs.fr` : c'est la **première fois** qu'on saura quelle version tourne.
3. Le même jour : B-05 (alerte) et B-08 (sauvegarde prouvée par `restore-drill.sh` sur la vraie archive).
4. Ensuite seulement : B-01 (services réels) ligne par ligne, en remplissant la colonne ④ de [RECETTE.md](RECETTE.md#matrice).
