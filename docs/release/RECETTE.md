# Recette de qualification : chaque fonction annoncée, dans quel état

Version étudiée : branche `claude/trusting-knuth-awqogb`, commit `a78dd62` (30/11/2026), comparée à `main` (`df07d43`).
Rédigé le 30/11/2026. État général et décisions : [ETAT.md](ETAT.md). Exploitation et exercice de restauration :
[EXPLOITATION.md](EXPLOITATION.md). Verdict : [RAPPORT-FINAL.md](RAPPORT-FINAL.md). Liste à suivre à chaque mise en
ligne (version, CI, essais à la main) : [../RECETTE.md](../RECETTE.md).

## Les six états (jamais déduits l'un de l'autre)

Pour chaque fonction, six questions **séparées**. Une réponse « oui » à l'une ne dit rien des autres : un code présent
n'est pas un code testé ; un test vert n'est pas un parcours observé ; un parcours en mode démonstration n'est pas un
service réel ; un service validé sur une machine de test n'est pas vérifié en production.

| N° | État | « oui » seulement si… |
|---|---|---|
| ① | Code présent | le fichier cité existe au commit `a78dd62` et fait ce qui est annoncé (lu dans le code, pas dans une doc) |
| ② | Test automatisé réussi | le fichier de test cité fait partie d'une suite **verte** dans la CI GitHub (preuve [CI]) |
| ③ | Parcours complet observé | quelqu'un a déroulé le parcours de bout en bout et le résultat est **écrit avec sa date** |
| ④ | Service réel validé | essayé avec le **vrai** service tiers (vraie clé, vrai compte, vrai téléphone), résultat écrit |
| ⑤ | Binaire distribuable | le fichier qu'un utilisateur installe existe, construit à partir de ce code (image, APK, installateur) |
| ⑥ | Vérifié après déploiement | essayé sur le serveur de production, en sachant **quelle version** y tourne |

« inconnu » = aucune preuve dans un sens ni dans l'autre. « non » = une preuve dit que ce n'est pas fait (ou la doc du
projet dit « jamais essayé »). « s.o. » = sans objet.

### Les preuves citées

| Repère | Ce que c'est |
|---|---|
| [CI] | CI GitHub **verte** sur `f06658c` le 30/11/2026 : workflow `ci` (run 46403398970 : jobs `server`, `web-browser`, `mobile`) et `android` (run 46403407132 : job `emulator`). Le job `server` lance `npm run test -w web` (navigateur exigé) puis `npm run test -w server` (Docker, Chromium, age, ffmpeg exigés : un test qui sauterait échoue, `server/test/require-env.ts`). La CI de `a78dd62` tournait encore à la rédaction. |
| [MAIN-ROUGE] | Sur `main` (`df07d43`), le job `server` de la CI est **rouge** (run 46384265346) : `not ok 1578 - password sign-in: no session until the code; a wrong code costs an attempt…` (double authentification). La branche `main` n'est pas protégée ([../DEPLOIEMENT.md](../DEPLOIEMENT.md#protection-de-la-branche-main-action-du-propriétaire)). |
| [EXERCICE] | Exercice de restauration et essai de migration faits le 30/11/2026 sur `a78dd62` (et `f06658c`) : [EXPLOITATION.md](EXPLOITATION.md#5-exercice-de-restauration-fait-le-30112026). |
| [CHARGE] | Mesures de charge du 30/11/2026, serveur local, modèle de démonstration : [../CAPACITE.md](../CAPACITE.md). |
| [R3] | [../RECETTE.md](../RECETTE.md) § 3 « Services réels à essayer à la main » : toutes les colonnes « Résultat / date » sont **vides** — aucun essai réel consigné. |
| [PROD] | `GET https://sklubot.sklubs.fr/api/health` (lu le 30/11/2026) répond `{"ok":true,"status":"ok","code":"ok"}` **sans `version` ni `commit`** : le serveur en ligne tourne avec un code antérieur à `7739621` (qui ajoute la version, présent seulement sur la branche). On ne sait donc pas quel code est en production : ⑥ ne peut être « oui » pour aucune fonction. |
| [REL] | Versions GitHub : `desktop-v1.0.1` (18/11/2026 : Windows, macOS, Linux, non signés), `desktop-v1.0.0` (16/11/2026, avec `sklubot-complet-1.1.0.apk`). APK suivi dans Git : `web/public/download/sklubot.apk` (16/11/2026, appli `android/` 1.3.0). |
| [COUV] | [../COUVERTURE.md](../COUVERTURE.md) (ce qui manque, ce qui n'a « jamais été essayé en vrai »). |

## Matrice

Colonnes ① à ⑥ : voir plus haut. « Version / date / résultat » : la dernière preuve datée.

### Comptes

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CPT-1 | Premier compte = propriétaire ; code d'installation exigé si `SETUP_CODE` ; inscriptions fermées ensuite | web, API | critique | `server/src/routes.ts` (`/auth/signup`), `server/src/auth.ts` | `server/test/app.test.ts`, `security.test.ts` | oui | oui [CI] | non (API seulement, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11, CI verte | — |
| CPT-2 | Connexion par mot de passe, mauvais mot de passe refusé (401), déconnexion, sessions | web, mobile, API | critique | `server/src/auth.ts`, `routes.ts` | `auth-async.test.ts` | oui | oui [CI] | non (API : 3 comptes reconnectés après restauration, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11, connexion OK après restauration | Défaut D-05 (vérification du mot de passe bloque le serveur ~50 ms, en cours de correction) |
| CPT-3 | Double authentification (TOTP, codes de secours), clés d'accès | web, mobile | majeur | `server/src/auth.ts`, `routes.ts` (`/auth/2fa`) | `totp.test.ts`, `passkeys.test.ts` | oui | oui [CI] sur la branche ; **non** sur `main` [MAIN-ROUGE] | non | s.o. | oui (image CI) | non [PROD] | df07d43 (main) : test 1578 rouge | Défaut D-11 (test rouge sur main) |
| CPT-4 | Inscriptions ouvertes au public : vérification d'adresse obligatoire, Turnstile, limites, suppression des comptes non confirmés | web | critique | `server/src/publicsignup.ts`, migrations 013-014 | `public-signup.test.ts`, `public-signup-off.test.ts` | oui | oui [CI] | non | inconnu (liste « À vérifier avant d'ouvrir » de [../OUVERTURE-PUBLIQUE.md](../OUVERTURE-PUBLIQUE.md) non cochée) | oui (image CI) | non [PROD] | f06658c, 30/11, CI verte | Dépendances : SMTP réel, clés Turnstile, `PUBLIC_URL` https |
| CPT-5 | Mot de passe oublié (lien 30 min, usage unique), changement d'adresse confirmé | web | majeur | `server/src/accountmail.ts` | `account-mail.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : SMTP réel |
| CPT-6 | Lien de connexion par e-mail | web | majeur | `server/src/emaillink.ts` | `email-link.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : SMTP réel |
| CPT-7 | « Continuer avec Google » | web, mobile | majeur | `server/src/googlelogin.ts` | `google-login.test.ts` (faux Google) | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : client OAuth Google du propriétaire |
| CPT-8 | Isolation entre comptes : aucun compte ne lit les données d'un autre, route par route | API | critique | `server/src/routes.ts` (contrôle de session) | `isolation.test.ts`, `isolation-hosted.test.ts` | oui | oui [CI] | s.o. | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CPT-9 | Espaces de travail, rôles, invitations, bots partagés | web | majeur | `server/src/workspaces.ts` | `wave6-workspaces.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CPT-10 | Export de toutes ses données, suppression du compte | web | majeur | `server/src/routes.ts` (`/export/data`, `DELETE /account`) | `privacy.test.ts`, `wave2.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CPT-11 | Alerte « nouvel appareil » à la connexion | web, mobile | mineur | `server/src/auth.ts` | `newdevice.test.ts` | oui | oui [CI] | oui (3 alertes écrites aux connexions de contrôle, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| CPT-12 | Connexion du téléphone par QR code | mobile | mineur | `server/src/routes.ts` | `qr-signin.test.ts`, `mobile/__tests__/qrsignin.test.ts` | oui | oui [CI] | non | non (aucun vrai téléphone consigné) | voir DIS-3 | non [PROD] | f06658c, 30/11 | — |

### Bots et mémoire

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BOT-1 | Créer, modifier, supprimer un bot ; bot principal ; personnage (forme, couleur, yeux…) | web, mobile | critique | `server/src/store.ts` (`bots`), `routes.ts` | `app.test.ts`, `botfile-character.test.ts` | oui | oui [CI] | non (API : 9 bots créés, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| BOT-2 | Export / import d'un bot ou d'une équipe (fichier, Markdown, galerie de modèles) | web | majeur | `server/src/teamfile.ts`, `teammd.ts` | `team-templates.test.ts`, `team-markdown.test.ts`, `botfile-character.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| BOT-3 | Importer ses bots depuis Grok Bot ; import d'archives ChatGPT portables | web | mineur | `server/src/grokimport.ts`, `localimport.ts` | `grok-import.test.ts`, `portable-import.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| BOT-4 | Mémoire : souvenirs, apprentissage après la conversation, rappel par mots-clés, résumé des longues conversations | web, mobile | majeur | `server/src/agent/memory.ts` | `memory-recall.test.ts`, `memory-context.test.ts`, `bench-memory-recall-fr.test.ts` | oui | oui [CI] | non | non (apprentissage jamais essayé avec un vrai modèle consigné) | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : un vrai modèle |
| BOT-5 | Compétences : écrites, apprises, bibliothèque intégrée, santé des compétences | web | majeur | `server/src/skillslibrary.ts` | `skills-library.test.ts`, `skill-health.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| BOT-6 | Niveaux d'autonomie (prudent, équilibré par défaut, confiance) ; paiement, suppression, envoi irréversible toujours demandés | web, mobile | critique | `server/src/agent/` (plancher, `floorapproval.ts`) | `floor-autonomy.test.ts`, `bot-defaults.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| BOT-7 | Corbeille des bots et des souvenirs (30 jours, restaurer) | web | mineur | `server/src/bottrash.ts` | `comfort-wave7.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |

### Conversation

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CNV-1 | Réponse en direct, arrêt, envoi pendant le travail, reprise après redémarrage du serveur | web, mobile | critique | `server/src/agent/loop.ts` | `core-engine.test.ts`, `chat-interface.test.ts`, `core-reliability.test.ts` | oui | oui [CI] | non (mesuré sous charge avec le modèle de démonstration, [CHARGE]) | non (« le fournisseur Claude n'a pas pu être essayé avec une vraie clé », [../../README.md](../../README.md#limites-connues)) | oui (image CI) | non [PROD] | 30/11 : 20-25 personnes, réponse en 2,1 s p95 (démo) | Défauts D-01, D-02 (en cours de correction) |
| CNV-2 | Cartes d'accord, de question, de connexion ; « Autoriser pour cette conversation » | web, mobile, canaux | critique | `server/src/agent/` (`executions.ts`, `authorize.ts`) | `turn-cards.test.ts`, `conversation-grant.test.ts`, `mobile/__tests__/cards.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CNV-3 | Pièces jointes jusqu'à 1 Go, envoi en morceaux qui reprend | web, mobile | majeur | `server/src/routes.ts` (`/uploads/start`) | `large-attachments.test.ts` | oui | oui [CI] | non (18 fichiers envoyés et retrouvés identiques après restauration, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| CNV-4 | Recherche dans tous les messages | web | mineur | `server/src/convsearch.ts` | `memory-context.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CNV-5 | Discussions de groupe avec @mentions, messages entre bots | web, mobile | majeur | `server/src/agent/team.ts` | `room-routing.test.ts`, `room-holds.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| CNV-6 | Modèles par API : Claude, compatibles OpenAI (OpenAI, xAI, DeepSeek…), OpenRouter ; modèle de secours | web | critique | `server/src/llm/` | `core-timeouts.test.ts`, `openrouter.test.ts`, `model-extras.test.ts` | oui | oui [CI] (faux fournisseurs) | non | non (README : jamais essayé avec une vraie clé ; [R3]) | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : clés réelles |
| CNV-7 | « Mon service » : ton propre service d'IA (adresse, clé, modèles, « Tester la connexion ») | web | majeur | `server/src/monservice.ts`, `monserviceroutes.ts` | `monservice.test.ts`, `monservice-env.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : un vrai service |
| CNV-8 | Abonnements Claude Code / Codex dans l'ordinateur du bot (sans clé d'API) | web | majeur | `server/src/agent/` (moteurs), `config.ts` | `engine-queue.test.ts`, `engine-finish.test.ts`, `codex-retry.test.ts` | oui | oui [CI] (faux moteurs) | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : abonnement réel ; non mesuré sous charge ([CHARGE]) |
| CNV-9 | Mode démonstration sans clé (`DEMO_MODE=1`) | web | mineur | `server/src/llm/demo.ts` | `demo-language.test.ts` | oui | oui [CI] | oui (réponses reçues pour 9 bots, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| CNV-10 | Interface et réponses en 7 langues | web, mobile, serveur | majeur | `server/src/i18n.ts`, `web/src/i18n/` | `languages.test.ts`, `npm run check:i18n` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | Défaut D-07 (message « plus de place » en anglais) |

### Voix

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| VOI-1 | Dictée (whisper.cpp du serveur, sinon navigateur) | web, mobile | majeur | `server/src/voice/` | `voice-transcribe.test.ts`, `mobile/__tests__/voice.test.ts` | oui | oui [CI] | non | non (CI Android sans son ; [R3]) | oui (image CI ; services `whisper` de `docker-compose.coolify.yml`) | non [PROD] | f06658c, 30/11 | L'appli `android/` (APK servi) n'a ni dictée ni appel ([../DEPLOIEMENT.md](../DEPLOIEMENT.md#3-android)) |
| VOI-2 | Appel vocal avec coupure quand on parle (barge-in) | web, mobile | majeur | `server/src/voice/`, `calls.ts` | `voice-callflow.test.ts`, `voice-realtime.test.ts`, `voice-callwatch.test.ts` | oui | oui [CI] | non | non [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : vrai téléphone en https |
| VOI-3 | Une voix par bot (Kokoro, Piper), voix Fish Audio | web, mobile | mineur | `server/src/voice/` | `voice-fish-kokoro.test.ts`, `voice-bots.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : clé Fish Audio pour l'option payante |
| VOI-4 | Bot qui rejoint une réunion (Meet, Zoom, Teams, Jitsi) | web | mineur | `server/src/meetingbot/`, `meetings.ts` | `meeting-bot.test.ts` | oui | oui [CI] | non | **non** (« jamais essayé sur une vraie réunion », [../COUVERTURE.md](../COUVERTURE.md)) | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| VOI-5 | Voix temps réel xAI et « équipe Grok » | — | s.o. | retirées (décision du propriétaire), remplacées par « Mon service » | — | non (voulu : aucun code xAI dans `server/src/voice/`) | s.o. | s.o. | s.o. | s.o. | s.o. | a78dd62, 30/11, vérifié par recherche dans le code | Reste de texte : [../../README.md](../../README.md) parle encore de « Claude Code, Codex et Grok » (défaut D-14) |

### Travail des agents

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AGT-1 | Un ordinateur Linux par bot : écran en direct, prise de main, endormi après 20 min | web | critique | `server/src/linux.ts`, `computer.ts` | `linux.test.ts`, `wave7-linux.test.ts`, `wave10-linux.test.ts` | oui | oui [CI] (vrai Docker) | non (allumage mesuré, [CHARGE]) | s.o. | oui (image `sklubot-desktop` construite en CI, non publiée) | non [PROD] | 30/11 : 4 ordinateurs, 4-6 s à froid | Défauts D-03 (aucune vérification du disque avant d'en créer un), D-04 |
| AGT-2 | Navigateur du bot : références d'éléments, onglets, téléchargements, champs secrets | web | majeur | `server/src/browser-*.ts` | `browser-tabs.test.ts`, `browser-downloads.test.ts`, `elements.test.ts`, `browser-secret-fields.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-3 | Commandes longues en arrière-plan, documents bureautiques (LibreOffice) | web | mineur | `server/src/linux.ts`, `docker/desktop/` | `wave10-linux.test.ts`, `core-reliability.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-4 | Approbations : règles, « Toujours autoriser », mode Auto avec relecteur | web, mobile | critique | `server/src/rules.ts`, `agent/authorize.ts` | `rule-words.test.ts`, `floor-autonomy.test.ts`, `turn-guards.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-5 | Routines : horaire (cron + fuseau), ponctuelles, webhook signé, dans leur propre fil, rattrapage | web, mobile | critique | `server/src/routines.ts`, `scheduler.ts`, `cron.ts` | `must-work-routines.test.ts`, `webhook-trust.test.ts`, `pace-batches.test.ts` | oui | oui [CI] | non (200 routines à la même minute parties une fois chacune, [CHARGE]) | s.o. | oui (image CI) | non [PROD] | 30/11 : 200/200 parties | **Défauts D-01, D-06, D-08 en cours de correction** (routines fréquentes bloquent le serveur) |
| AGT-6 | Plafonds d'usage, budget mensuel qui met en pause, coût par bot | web | majeur | `server/src/usage.ts`, `usagecaps.ts` | `usage-caps.test.ts`, `costs.test.ts`, `roombudget.test.ts` | oui | oui [CI] | non | non (prix réels jamais rapprochés d'une facture fournisseur) | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-7 | Jusqu'à 3 tâches en parallèle par bot, sans conflit | web, mobile | majeur | `server/src/agent/lanes.ts`, `agent/turnlocks.ts` | `lanes.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-8 | Équipe : assistants temporaires, chantier partagé entre bots, relecture entre bots | web | majeur | `server/src/chantiers.ts`, `agent/team.ts` | `chantier.test.ts`, `peer-review.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| AGT-9 | Coffre : identifiants chiffrés, le bot les saisit sans les voir ; secrets liés à un site ; codes TOTP | web, mobile | critique | `server/src/store.ts` (`vault`), `datakey.ts` | `l159-connectors-vault-sites.test.ts`, `data-key.test.ts`, `browser-secret-fields.test.ts` | oui | oui [CI] | non (6 valeurs déchiffrées après restauration, [EXERCICE] : preuve de sauvegarde, pas du parcours du coffre) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| AGT-10 | Relais : un bot pilote l'ordinateur de l'utilisateur, avec accord à chaque prise de main, bouton Stop | ordinateur | majeur | `server/src/relay.ts`, `relayguard.ts`, `companion/src/` | `relay.test.ts`, `relay-guard.test.ts`, `companion/test/` | oui | oui [CI] pour le serveur ; inconnu pour `companion/` (dernière CI `desktop` le 18/11) | non | inconnu [R3] | voir DIS-6 | non [PROD] | serveur : f06658c, 30/11 | — |
| AGT-11 | Relais téléphone (Android, accessibilité) et Android par USB | Android | mineur | `server/src/relay.ts`, `androidusb.ts`, `android/app/` | `phone.test.ts`, `android-usb.test.ts` | oui | oui [CI] (serveur) | non | non (aucun vrai téléphone consigné) | voir DIS-4 | non [PROD] | f06658c, 30/11 | — |
| AGT-12 | Mode objectif (tours enchaînés jusqu'au but, Pause/Reprendre) | web, mobile | mineur | `server/src/agent/` | `loop-plus.test.ts`, `wave10.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |

### Fichiers et artefacts

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FIC-1 | Bibliothèque du bot : voir, télécharger, fichiers envoyés par le bot | web, mobile | majeur | `server/src/fileaccess.ts`, `botfile.ts` | `wave5b-files.test.ts`, `skill-files.test.ts` | oui | oui [CI] | non (empreintes identiques après restauration, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | — |
| FIC-2 | Pages publiques ou privées, versions, révocation du lien | web | majeur | `server/src/agent/pagetools.ts`, `store.ts` (`pages`) | `pages-l157.test.ts`, `must-work-pages.test.ts`, `pagecheck.test.ts` | oui | oui [CI] | non (2 pages publiées puis rouvertes après restauration, [EXERCICE]) | s.o. | oui (image CI) | non [PROD] | a78dd62, 30/11 | **Défaut D-03** (publier une page crée un ordinateur ; a rempli un disque en charge) |
| FIC-3 | Artefacts web : prototype privé dans le chat, modifier, versions, télécharger | web | majeur | `server/src/artifacts/` | `artifacts-p0.test.ts`, `artifacts-security.test.ts`, `artifact-sandbox-browser.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| FIC-4 | Artefacts React / TypeScript modifiables ([../ARTEFACTS-REACT.md](../ARTEFACTS-REACT.md)) | web | majeur | `server/src/reactartifact-compiler.ts`, `reactartifact-routes.ts` | `react-artifacts.test.ts`, `react-artifact-compiler.test.ts`, `react-artifact-browser.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| FIC-5 | Création et retouche d'images (prix annoncé avant, marquées « Généré par IA ») | web, mobile | majeur | `server/src/images.ts`, `imageedit.ts`, `aiprovenance.ts` | `media-edit.test.ts`, `media-tools.test.ts`, `ai-video-label.test.ts` | oui | oui [CI] | non | **non** (« un essai avec un vrai compte xAI / OpenAI reste à faire », [../COUVERTURE.md](../COUVERTURE.md)) | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : clé d'images |
| FIC-6 | Vidéo et Studio (montage, sous-titres, export MP4) | web | mineur | `server/src/video.ts`, `aivideo.ts` | `studio-layers.test.ts`, `studio-workflows.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : clé vidéo |

### Applications connectées

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| APP-1 | Catalogue d'applis, connexion OAuth dans une fenêtre, renouvellement automatique | web | majeur | `server/src/connectors.ts`, `connectorcatalogroutes.ts` | `oauth.test.ts`, `apps.test.ts`, `connector-errors.test.ts` | oui | oui [CI] (faux fournisseurs) | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : comptes réels |
| APP-2 | Serveurs d'outils MCP (URL + jeton), questions du serveur | web | majeur | `server/src/botmcp.ts` | `nod-mcp.test.ts`, `team-mcp.test.ts`, `mcp-elicitation.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| APP-3 | Applis intégrées Google (Gmail, Agenda, Drive, Search Console) et Microsoft (Outlook) | web | majeur | `server/src/native/` | `native-searchconsole.test.ts`, `oauth.test.ts`, `mail-extras.test.ts` | oui | oui [CI] (faux serveurs) | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : clients OAuth du propriétaire |
| APP-4 | Telegram : écrire au bot, cartes ✅/❌, code d'accès pour une autre personne | Telegram | majeur | `server/src/channelroutes.ts`, `channelstore.ts` | `channels-telegram.test.ts`, `telegram-l76.test.ts`, `nod-telegram.test.ts` | oui | oui [CI] (faux Telegram) | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : jeton de bot Telegram |
| APP-5 | Slack (message privé, 👀, fichiers, boutons) | Slack | mineur | `server/src/channelroutes.ts` | `channels-slack.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : appli Slack |
| APP-6 | Discord (message privé, « écrit… », boutons) | Discord | mineur | `server/src/discord.ts` | `channels-discord.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : bot Discord |
| APP-7 | Boîte mail IMAP ; adresse mail par bot (réception SMTP, SPF/DKIM/DMARC, envoi signé) | e-mail | majeur | `server/src/imapclient.ts`, `botmail.ts`, `imapwatch.ts` | `channels-imap.test.ts`, `wave6-mail.test.ts`, `server-mail-from-relay.test.ts` | oui | oui [CI] | non | inconnu [R3] | oui (image CI) | non [PROD] | f06658c, 30/11 | Dépendance : domaine et DNS |
| APP-8 | GitHub : issues, PR, suivi des CI longues | web | mineur | `server/src/github*.ts` | `github-issue-workflow.test.ts`, `github-published.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| APP-9 | Santé des clés et connexions (vérif. quotidienne, alerte, routines en pause) | web | majeur | `server/src/health.ts` | `bot-behaviour.test.ts`, `finishing-l161.test.ts` | oui | oui [CI] | non | inconnu | oui (image CI) | non [PROD] | f06658c, 30/11 | — |

### Offres et paiements

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PAY-1 | Mode hébergé : offres, limites par offre, statuts, suspension en lecture seule | web | critique (si vendu) | `server/src/hosted.ts`, `hostedroutes.ts` | `hosted.test.ts`, `hosted-off.test.ts`, `sublimit.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| PAY-2 | **Abonnement payé et renouvelé automatiquement** (prélèvement récurrent) | web | critique (si vendu) | **absent** : `server/src/billing/provider.ts` n'enregistre que le fournisseur `manual` ; `POST /api/billing/webhook/paddle` ne sert qu'aux crédits | — | **non** | s.o. | s.o. | s.o. | s.o. | s.o. | a78dd62, 30/11, lu dans le code | **Promesse à ne pas faire** : il n'existe aucun abonnement automatique |
| PAY-3 | Abonnement payé **à la main** : l'opérateur note « paiement reçu », l'échéance passe en `past_due` puis `suspended` | web (admin) | majeur | `server/src/hosted.ts` (administration), `billing/provider.ts` (`manualProvider`) | `hosted.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | Tout repose sur l'opérateur |
| PAY-4 | Crédits prépayés payés par Paddle : transaction, page `/paiement`, webhook signé, remboursements | web | critique (si vendu) | `server/src/credits.ts`, `billing/paddle.ts` | `credits.test.ts` (faux Paddle) | oui | oui [CI] | non | **non** (aucun essai en bac à sable Paddle consigné) | oui (image CI ; caché sans `PADDLE_*`) | non [PROD] | f06658c, 30/11 | Blocage B-02 (compte Paddle sandbox) |
| PAY-5 | Factures PDF numérotées | web | majeur (si vendu) | absent (« pas encore de factures PDF », [../FEUILLE-DE-ROUTE.md](../FEUILLE-DE-ROUTE.md)) | — | non | s.o. | s.o. | s.o. | s.o. | s.o. | a78dd62, 30/11 | Paddle émet ses propres reçus pour les crédits |
| PAY-6 | Ordinateurs gratuits jetables pour l'offre Gratuite | web | majeur | `server/src/freecomputers.ts` | `free-computers.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| PAY-7 | CGU, mentions légales, confidentialité | web | critique (si public) | `server/src/hostedpages.ts` | `hosted.test.ts` | oui (modèles) | oui [CI] | non | non (« brouillons à faire relire par un professionnel », [../OUVERTURE-PUBLIQUE.md](../OUVERTURE-PUBLIQUE.md)) | oui (image CI) | non [PROD] | — | Relecture juridique |

### Distribution

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| DIS-1 | Application web (ordinateur) | navigateur | critique | `web/src/`, `server/src/index.ts` | job `web-browser` (galerie à 4 largeurs, accessibilité), `npm run test -w web` | oui | oui [CI] | non | s.o. | oui : image `Dockerfile.production` construite en CI avec son commit (pas publiée : Coolify reconstruit) | non [PROD] | f06658c, 30/11 | Défaut D-10 (version en production inconnue) |
| DIS-2 | Web mobile installable (iPhone, iPad, Android : « Sur l'écran d'accueil ») | navigateur mobile | majeur | `web/public/sw.js`, manifeste | job `web-browser` (largeurs téléphone) | oui | oui [CI] | non | non (aucun iPhone consigné, [R3]) | oui (image CI) | non [PROD] | f06658c, 30/11 | — |
| DIS-3 | Appli mobile `mobile/` (Expo) sur Android : installation, connexion, discussion, arrière-plan, rotation | Android | majeur | `mobile/` (version 1.1.0, `mobile/app.config.ts`) | `mobile/__tests__/`, job `android / emulator` | oui | oui [CI] (émulateur, mode démo, sans son, clé de débogage) | non | non (aucun vrai téléphone consigné) | **non** : aucune version signée (secrets de la clé absents, [../DEPLOIEMENT.md](../DEPLOIEMENT.md#publier-lappli-android-depuis-github-action-du-propriétaire)) | non [PROD] | f06658c, 30/11 | Blocage B-04 (clé Android) |
| DIS-4 | APK proposé par `/download/sklubot.apk` et `/telecharger` | Android | majeur | `web/public/download/sklubot.apk` = appli **`android/`** 1.3.0 (WebView) | aucun en CI (`android.yml` teste `mobile/`) | oui | inconnu | non | non | oui, mais **daté du 16/11/2026** et **pas l'appli testée** | non [PROD] | fichier du 16/11 | **Défaut D-09** : l'APK distribué n'est pas celui que la CI teste |
| DIS-5 | iPhone natif (Expo) et Live Activity | iOS | mineur | `mobile/` (`ios` dans `app.config.ts`), `mobile/targets/` | `mobile/__tests__/liveactivity.test.ts`, `server/test/liveactivity.test.ts` | oui | oui [CI] (logique seulement) | non | **non** (« jamais essayée sur un vrai iPhone », [../BOUTIQUES.md](../BOUTIQUES.md)) | **non** (ni compte Apple, ni Mac) | non [PROD] | — | Blocage B-03 |
| DIS-6 | Application de bureau Electron (Windows, macOS, Linux) avec le Relais intégré | ordinateur | majeur | `companion/` (version 1.0.1) | `companion/test/` (unitaires, e2e), workflow `desktop.yml` | oui | inconnu pour ce code (dernier passage vert de `desktop.yml` : 18/11/2026, `0b0d930`) | non | inconnu [R3] | oui : `desktop-v1.0.1` du 18/11 [REL], **non signée** (SmartScreen, Gatekeeper) | non [PROD] | desktop-v1.0.1, 18/11 | Binaires plus vieux que le serveur actuel ; signature de code absente |
| DIS-7 | Page `/telecharger` et `GET /api/downloads` | web | mineur | `server/src/routes.ts`, `web/src/components/DownloadPage.tsx` | `downloads.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | non [PROD] | f06658c, 30/11 | Montre l'APK de DIS-4 |
| DIS-8 | Installation sur un VPS en une commande, mise à jour automatique (éteinte par défaut) | VPS | majeur | `deploy/install.sh`, `deploy/update.sh`, `deploy/auto-update.sh` | `deploy.test.ts`, `auto-update.test.ts`, `serverupdate.test.ts`, `scripts/install-sslip.test.mjs` | oui | oui [CI] | non | inconnu | s.o. (scripts) | s.o. (production sous Coolify) | f06658c, 30/11 | — |
| DIS-9 | Mise en ligne Coolify, version affichée par `/api/health` et `npm run release:check` | Coolify | critique | `docker-compose.coolify.yml`, `server/src/buildinfo.ts`, `scripts/release-check.mjs` | `buildinfo.test.ts`, `scripts/release-check.test.mjs` | oui (branche seulement : pas sur `main`) | oui [CI] | non | s.o. | oui (image CI) | **non** [PROD] : pas de version en ligne | f06658c, 30/11 | Blocage B-06 (réglage `SOURCE_COMMIT` de Coolify) |

### Exploitation annoncée (sauvegarde, migration, surveillance)

| N° | Fonction : comportement attendu | Plateforme | Crit. | Code | Test | ① | ② | ③ | ④ | ⑤ | ⑥ | Version / date / résultat | Défaut ou dépendance ouverts |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| EXP-1 | Sauvegarde complète en marche (`deploy/backup.sh`) : base, fichiers, ordinateurs des bots, secrets chiffrés | serveur | critique | `deploy/backup.sh` | `backup-drill.test.ts` | oui | oui [CI] (image construite en CI) | **oui** [EXERCICE] | s.o. | s.o. (script) | **non** (aucune trace d'une sauvegarde en production ; `/api/health` ne le dit pas, voir D-12) | a78dd62, 30/11 : 23 Mo en 3,7 s | — |
| EXP-2 | Restauration (`deploy/restore.sh`) : empreintes vérifiées avant de toucher aux données | serveur | critique | `deploy/restore.sh` | `backup-drill.test.ts` | oui | oui [CI] | **oui** [EXERCICE] (copie aux noms de volumes changés) | s.o. | s.o. | non | a78dd62, 30/11 : 20/20 fichiers, 326 tables, 3 connexions, 6 secrets, 2 ordinateurs identiques ; 3,5 s jusqu'à `/api/health` | **Défaut D-13** (noms en dur, efface tous les volumes `sklubot-home-*` de la machine) |
| EXP-3 | Exercice isolé (`deploy/restore-drill.sh`) | serveur | majeur | `deploy/restore-drill.sh` | `backup-drill.test.ts` | oui | oui [CI] | non (pas lancé ici : demande une image du code actuel, voir [EXPLOITATION.md](EXPLOITATION.md#ce-qui-na-pas-été-essayé)) | s.o. | s.o. | non | f06658c, 30/11 | — |
| EXP-4 | Sauvegarde automatique depuis l'appli vers S3, chiffrée age, alerte après 2 échecs | serveur | majeur | `server/src/autobackup.ts`, `backupcheck.ts` | `auto-backup.test.ts` (faux S3) | oui | oui [CI] | non | inconnu (aucun vrai bucket consigné) | oui (image CI) | non | f06658c, 30/11 | Ne contient pas les ordinateurs des bots (voulu, documenté) |
| EXP-5 | Migrations versionnées : copie de la base avant, refus d'une base plus récente que le code | serveur | critique | `server/src/migrations/index.ts` | `migrations.test.ts` | oui | oui [CI] | **oui** [EXERCICE] (v28 → v29 et v0 → v29) | s.o. | oui (image CI) | non | a78dd62, 30/11 | — |
| EXP-6 | Santé publique `/api/health` (base, Docker, disque, planificateur, sauvegarde, file d'attente) et détaillée pour le propriétaire | serveur | critique | `server/src/monitor.ts`, `health.ts` | `monitor.test.ts` | oui | oui [CI] | non | s.o. | oui (image CI) | oui pour la réponse publique seulement (`ok` lu le 30/11) | 30/11 : production `ok` | Défaut D-12 (sans trace de sauvegarde, `ok` quand même) |
| EXP-7 | Surveillance, alertes (notification, e-mail), Sentinelle, métriques Prometheus | serveur | majeur | `server/src/monitor.ts`, `metrics.ts`, `server/src/sentinel/` | `monitor.test.ts`, `sentinel.test.ts` | oui | oui [CI] | non | non (aucun canal d'alerte branché, voir B-05) | oui (image CI) | non | f06658c, 30/11 | Blocage B-05 |
| EXP-8 | Tenue en charge : 20 personnes en même temps | serveur | critique | — | `npm run load` (`scripts/load/`) | s.o. | s.o. | oui [CHARGE] : **oui sans routines fréquentes, non avec** | s.o. | s.o. | non | 30/11 | Défauts D-01 à D-08 (en cours de correction) ; endurance 12 h à faire (B-07) |

## Défauts connus

Gravité : **critique** = perte de données, faille, ou fonction principale inutilisable pour l'objectif de lancement ;
**majeur** = une fonction annoncée ne marche pas comme dit, ou une preuve indispensable manque ; **mineur** = gêne.

| N° | Gravité | Défaut | Preuve | État |
|---|---|---|---|---|
| D-01 | critique | Les routines fréquentes (toutes les 15 min, toutes les heures) bloquent tout le serveur chaque minute : 20 personnes avec une telle routine → serveur à 85-92 %, blocages de 18 à 62 s, réponses en 10 à 27 s | [../CAPACITE.md](../CAPACITE.md) problème 1 ; `server/src/routines.ts`, `cron.ts`, `native/triggers.ts`, `scheduler.ts` | en cours de correction |
| D-02 | majeur | Le serveur attend le disque (fsync) sur son fil principal à chaque écriture : blocages de 2 à 5 s sous charge | [../CAPACITE.md](../CAPACITE.md) problème 2 ; `server/src/db.ts` | en cours de correction |
| D-03 | majeur | Publier une page crée un ordinateur Linux ; rien ne vérifie la place disque avant d'en créer un (un essai a rempli le disque : 33 ordinateurs, 6,5 Go en 4,5 min) | [../CAPACITE.md](../CAPACITE.md) problème 3 ; `server/src/pagecheck.ts`, `diskwatch.ts`, `linux.ts` | en cours de correction |
| D-04 | mineur | Deux `docker inspect` à chaque tour, même pour un bot sans ordinateur | [../CAPACITE.md](../CAPACITE.md) problème 4 ; `server/src/snapshots.ts` | en cours de correction |
| D-05 | majeur | Inscription et connexion bloquent le serveur ~50 ms chacune (`scryptSync`) | [../CAPACITE.md](../CAPACITE.md) problème 5 ; `server/src/auth.ts` | en cours de correction |
| D-06 | majeur | Une rafale de routines à la même minute bloque le serveur jusqu'à 16,9 s (200 routines) | [../CAPACITE.md](../CAPACITE.md) problème 6 | en cours de correction |
| D-07 | mineur | Message « plus de place » en anglais dans une réponse en français, sans bouton pour réessayer | [../CAPACITE.md](../CAPACITE.md) problème 7 | en cours de correction |
| D-08 | mineur | Routine sautée (moins de 15 min après la précédente) sans trace dans son historique | [../CAPACITE.md](../CAPACITE.md) problème 8 ; `server/src/routinefloor.ts` | en cours de correction |
| D-09 | majeur | L'APK proposé au téléchargement (`web/public/download/sklubot.apk`, appli `android/` 1.3.0, 16/11/2026) n'est **pas** l'appli que la CI teste (`mobile/`, 1.1.0) ; il n'a ni dictée ni appel vocal | `git log -- web/public/download/sklubot.apk` ; `.github/workflows/android.yml` ; [../DEPLOIEMENT.md](../DEPLOIEMENT.md#3-android) | ouvert |
| D-10 | critique (pour la recette) | On ne sait pas quelle version tourne en production : `/api/health` en ligne ne donne ni version ni commit | [PROD] ; `server/src/buildinfo.ts` absent de `main` | ouvert (B-06) |
| D-11 | majeur | CI rouge sur `main` (test de double authentification n° 1578) et `main` non protégée : du code peut y arriver sans CI verte | [MAIN-ROUGE] | ouvert |
| D-12 | majeur | `/api/health` dit `ok` quand il n'y a **aucune** trace de sauvegarde (`no_backup_record` n'est pas compté) : un serveur jamais sauvegardé paraît sain | `server/src/monitor.ts` (`checkBackup`) | ouvert |
| D-13 | majeur | `deploy/restore.sh` a ses noms en dur (`sklubot_data`, `sklubot-home-`), ignore `SKLUBOT_DATA_VOLUME` (que `backup.sh` respecte) et **efface tous** les volumes `sklubot-home-*` de la machine ; il utilise par défaut l'image `sklubot-desktop` (3,5 Go) comme outil | `deploy/restore.sh` ; [EXPLOITATION.md](EXPLOITATION.md#5-exercice-de-restauration-fait-le-30112026) | ouvert |
| D-14 | mineur | Restes de textes après la décision « xAI voix et équipe Grok retirées » : [../../README.md](../../README.md) (« Claude Code, Codex et Grok disposent de 60 procédures »), images par `XAI_API_KEY` ; xAI reste un fournisseur de modèles par API (`server/src/llm/index.ts`) | recherche dans le code | ouvert (à trancher : xAI comme simple fournisseur reste-t-il ?) |
| D-15 | mineur | Connexions réutilisées coupées (1 sur ~3 000 à 200 personnes), sans effet derrière Caddy ou Traefik | [../CAPACITE.md](../CAPACITE.md) problème 9 | accepté |
| D-16 | majeur | Binaires de bureau non signés et vieux de 12 jours (`desktop-v1.0.1`, 18/11) | [REL] | ouvert |
