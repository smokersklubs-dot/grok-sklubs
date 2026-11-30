# Balayage ligne par ligne : AUDIT-HERMES (hermes-bot-kit + hermes-agent)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés.

**Résumé.** J'ai relu une par une les **71 lignes** du tableau marquées PARTIEL (34) ou MANQUANT (37) dans `AUDIT-HERMES.md`, en cherchant le code d'aujourd'hui. Résultat : **42 FAIT, 25 PARTIEL, 4 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu **20 points en plus** (lignes « DIFFÉRENT » ou « non vérifié » citées dans la liste « À faire », écarts du § 3, tableau « autres éléments du kit » du § 4) : 11 faits, 3 en partie, 2 manquants, 4 non vérifiés ; et 9 éléments du kit sont écartés exprès. Les gros manques de l'audit (délai sur le modèle, double envoi, modifier / régénérer, recherche d'outils, Slack, Telegram complet, curateur de compétences) sont bien dans le code. Ce qui reste est surtout du confort. Trois lignes que la liste `A-FAIRE.md` dit « faites » ne le sont pas entièrement dans le code (voir « Surprises »).

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 12 | Photo d'avatar importée ou créée par IA | Import d'une photo, recadrée en 256 px (`server/src/botphoto.ts`, `web/src/components/BotPhoto.tsx`) | Pas de création d'avatar par IA (le fichier dit que la photo ne sert jamais à fabriquer un visage : choix voulu) | peu | S |
| Ligne 20 | Garder sa place quand on charge les anciens messages | Distance en pixels depuis le bas (`web/src/components/Transcript.tsx:935-940, 964-969`) | Toujours la même méthode qu'à l'audit : pas de repère sur le message visible. Si une image change de hauteur pendant le chargement, la vue peut sauter | peu | S |
| Ligne 30 | Carte de question riche | Pourquoi, recommandé, choix multiple, images, 2 à 4 questions sur une carte, plan à approuver (`server/src/agent/richquestion.ts`, test `turn-cards.test.ts`) | La réponse revient toujours comme un nouveau message : `ask_user` termine le tour (`server/src/agent/tools.ts:1021`). Pas de Suivant / Retour / Passer | peu | M |
| Ligne 33 | Détail complet d'une étape | Bouton « Détail » : outil, tous les arguments, résultat entier, durée, ce qui l'a autorisée (`server/src/stepdetail.ts`, `web/src/components/StepDetail.tsx`, test `step-detail.test.ts`) | Pas de différences colorées (avant / après) dans ce détail ; elles restent dans la carte « Fichiers modifiés » | peu | S |
| Ligne 40 | Commandes `/` dans le chat web | `/skill` avec liste, `/objectif`, `/compact <consigne>`, « stop » tapé, commandes personnelles listées en tapant `/` (`ComposerSlash.tsx`, `personalcommands.ts`, `agent/compactplus.ts`, `agent/stopcommand.ts`) | La liste en tapant `/` ne montre que tes commandes personnelles et `/skill` : les commandes intégrées (`/compact`, `/objectif`) n'y sont pas. Pas de `/modele` ni `/reessayer` (ces actions passent par des boutons) | peu | S |
| Ligne 43 | Réglage « Vitesse » (standard / rapide) du modèle | Rien trouvé (grep `service_tier`, `priority`, `speed` dans `server/src/llm`) | Tout | non | S |
| Ligne 54 | Brouillon gardé par bot | En mémoire de la page (`web/src/store.ts:217, 1049`) | Perdu si on recharge la page (rien dans le stockage du navigateur) | oui | S |
| Ligne 56 | Liens de source en pastille avec logo | Pastilles sous le message pour les sources de recherche web (globe + nom du site, `Transcript.tsx:417-430`) ; consigne « liens courts et exacts » (`server/src/agent/conversationrules.ts:36`) | Pas de logo de service (Slack, Gmail, GitHub…) ; un lien écrit dans le texte reste une adresse ordinaire ; pas de consigne « finis la ligne par un lien de 2-3 mots » | peu | M |
| Ligne 58 | Visionneuse de tableur | xlsx en grille avec onglets, CSV entier jusqu'à 5 000 lignes, Word et PowerPoint (`server/src/officepreview.ts`, `web/src/components/OfficeView.tsx`, test `comfort-wave7.test.ts`) | Pas de `.xls` ni `.ods` ; pas de sélection de cellules dédiée (seulement la sélection de texte du navigateur) | peu | S |
| Ligne 69 | « Tester la connexion » Slack | Le jeton est vérifié au moment de brancher Slack (`server/src/slack.ts:324-330`) ; santé des connexions (`health.ts:54`) | Pas de bouton « Tester » dans la fiche du bot qui dise quelle permission Slack manque (`channelroutes.ts` n'a un test que pour la boîte mail) | oui | S |
| Ligne 74 | Messages d'erreur distincts pour l'écran en direct | Reconnexion puis « Impossible de joindre l'écran » + bouton (`ComputerViewer.tsx:107`, `i18n/fr.ts:981-984`) | Un seul message : on ne sait pas si c'est un mot de passe refusé, un écran injoignable ou une session expirée | peu | S |
| Ligne 77 | Outils de la vue d'écran | Coller, Ctrl+Alt+Suppr, Capture (`ComputerViewer.tsx:134-139, 294, 311`, `lib/reconnect.ts`, test `screen-viewer.test.mjs`) | Pas de bouton Ajuster / Taille réelle | peu | S |
| Ligne 81 | Choisir quelle machine regarder | Ordinateurs partagés (`sharedcomputers.ts`, `computershare.ts`) | Pas de sélecteur « toutes mes machines » dans la visionneuse | peu | S |
| Ligne 90 | Telegram : mise en forme propre | Découpe propre des longues réponses, « écrit… », envoi vérifié et réessayé (`telegramplus.ts`, `telegramsend.ts`, test `channels-telegram.test.ts`, `telegram-l76.test.ts`) | Aucun `parse_mode` : le gras et les titres arrivent encore avec `**` et `#` visibles. Pas de message qui se complète au fil de l'eau | oui | S |
| Ligne 94 | Autres canaux officiels | E-mail du bot, relève IMAP, Slack, Discord, Telegram (`slack.ts`, `discord.ts`, `imapwatch.ts`) | Mattermost, Matrix, Teams, Google Chat, SMS (l'audit dit « à la demande ») | peu | L |
| Ligne 103 | Dire au bot combien il a de notes | Ligne « (N anciennes notes non montrées ; memory_search les trouve) » (`server/src/agent/prompt.ts:265`) | Pas de total ni de taux (« 212 notes, 37 montrées ») : rien ne pousse le bot à fusionner | non | S |
| Ligne 109 | Demander avant d'écrire en mémoire | « Ne rien retenir » par bot, « ne pas retenir ce message », carte en cas de contradiction (`agent/memoryprefs.ts`, `agent/memorykeep.ts`) | Pas de mode « demande-moi avant chaque note » | peu | S |
| Ligne 116 | Curateur : fusion des doublons | Rapport de santé et carte « presque identique » que tu traites toi-même (`server/src/skillhealth.ts`, `SkillHealth.tsx`, test `skill-health.test.ts`) | Pas de fusion automatique par un modèle ni d'essai à blanc (choix écrit dans le fichier : « no model pass ») | non | M |
| Ligne 120 | Installer et mettre à jour des compétences | GitHub, bibliothèque fournie, catalogue privé de l'équipe, bouton « Mettre à jour » (`skillsgithub.ts`, `skillcatalog.ts:121`) | Pas de catalogue en ligne ; « Mettre à jour » ne marche que pour la bibliothèque et le catalogue d'équipe, pas pour une compétence venue de GitHub (`skillcatalog.ts:95`) | peu | M |
| Ligne 121 | Forcer plusieurs compétences d'un coup | `/skill nom` (`server/src/routes.ts:848-857`) | Une seule compétence par message | non | S |
| Ligne 123 | Compétence limitée à un canal | Portée par section ou par bot (`skillhealthtypes.ts:8`) ; seul le réglage « Réponses courtes » se choisit par canal (`shortreplies.ts`) | Aucune portée « seulement sur Telegram / seulement dans le chat » pour une compétence | non | S |
| Ligne 124 | Apprendre une compétence depuis une documentation | « Montre-moi » sur l'écran (`teach.ts`), proposition depuis plusieurs conversations (`skillevidence.ts`) | Pas de commande « apprends depuis ce dossier, cette page ou ce livre » | peu | M |
| Ligne 133 | Compétences attachées à une routine | Les compétences du bot s'appliquent | Pas de liste de compétences par routine | non | S |
| Ligne 134 | Choisir où arrive le résultat d'une routine | Choix « dans son fil » ou « dans la discussion » (`routineoptions.ts`) | Pas de destination par routine (Telegram, Slack, fichier, autre bot) | oui | S |
| Ligne 145 | Adresses autorisées pour les envois | Liste visible et modifiable pour l'adresse propre du bot (`botmailrecipients.ts`, test `security-lot1.test.ts`) ; « Autoriser pour cette conversation » (`agent/conversationgrants.ts`) | La liste est un barrage, pas un laissez-passer : pas d'« envoi sans attendre pour ces adresses », et rien d'équivalent pour Gmail / Outlook | peu | S |
| Ligne 153 | Routage OpenRouter (le moins cher, fournisseurs permis) | Choix des modèles seulement (`server/src/openrouter.ts`) | Tout | non | S |
| Ligne 161 | Résultat d'une aide au format imposé | `helper_start` ne prend que `goal` et `label` (`agent/tools.ts:936`) | Tout : l'aide rend du texte libre | non | S |
| Ligne 163 | Aide bloquée, durée maximale | Délai d'inactivité sur chaque appel au modèle (`llm/timeouts.ts`), limite de 60 min par tour (`agent/turnbudget.ts`), 3 tâches de fond au plus | Pas de durée maximale propre à une aide ni d'arrêt automatique d'une aide qui tourne sans avancer | non | S |
| Ligne 202 | Filtre « ces 5 outils seulement » par appli | Familles d'outils par bot (`disabledTools`), filtre pour les greffons (`plugins.ts:131`), recherche d'outils (`llm/toolsearch.ts`) | Pas de cases à cocher par outil pour une appli connectée | non | S |
| Ligne 142 (liste « À faire » n° 12) | Brouillon d'e-mail modifiable dans le chat | Objet et texte modifiables dans la carte d'accord avant de dire oui (`agent/draftedit.ts`, `TurnCards.tsx`, test `turn-cards.test.ts`) | Destinataires (À, Cc) non modifiables dans la carte ; pas possible pendant un tour sur abonnement (texte en lecture seule) | oui | M |
| Ligne 155 (liste « À faire » n° 25) | Résumer plus tôt que 80 % | Jauge « Contexte » au-dessus de la saisie, bouton Compacter (`ComposerMeta.tsx`, `MemoryInsight.tsx`) ; seuil réglable `COMPACT_RATIO` | Le seuil par défaut reste 80 % (`config.ts:175`) : choix, pas un oubli | non | S |
| Ligne 32 (remarque) | Réglage « toujours montrer les étapes » | Étapes repliées en « A travaillé N min » | Aucun réglage global trouvé | non | S |
| § 4, `.github/ISSUE_TEMPLATE` | Formulaire de demande d'aide guidé par le résumé du docteur | Docteur avec résumé à coller (`doctor.ts`, `DoctorSection.tsx`) | Pas de dossier `.github` ni de formulaire | non | S |
| § 4, `email-drafts/plugin.yaml` | Trois modes d'envoi par bot (autorisé / accord / coupé) | Autonomie du bot, règles en mots, liste de destinataires | Pas de réglage à trois positions propre aux e-mails (voir ligne 145) | peu | S |

## 2. Écarté exprès

Aucune des 71 lignes PARTIEL / MANQUANT n'est écartée. Les éléments ci-dessous viennent du tableau « autres éléments du kit » (§ 4 de l'audit).

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| `connect-mac.sh`, `connect-windows.ps1`, `connect-linux.sh`, flux H.264 `hiperf-*`, `remote-cua/`, `remove-orgo-computer.sh` | « VNC exposé sur le réseau ; le Relais est plus sûr ; propre à un service. » |
| Cartes `card.v1`, `avatarShapes.ts`, palette Rakazo (`colors.js`), `contract.js` | « Sklubot a ses cartes natives (plus sûres) et ses personnages. » |
| `slack-connect/`, `slack-relay/`, `slack-http/` | « L'API officielle est préférable (L162). » |
| `email-drafts/composio_sender.py` | « Services payants ou tiers : … Composio … Payant, ou envoie le contenu à un tiers. » |
| `MANIFEST.sha256`, `release.sh`, `docs/LINUX-VM.md`, `docs/COMPATIBILITY.md`, `SECURITY.md`, `senders.py` | Marqués « Non » dans l'audit lui-même (autre mode de livraison, propres à Hermes, déjà couverts). Pas de ligne dédiée dans A-FAIRE § 4. |
| Choix de l'ordre des canaux restants (ligne 94) | Décision du propriétaire n° 13 (A-FAIRE § 5), pas une exclusion. |

## 3. Fait

Lignes du tableau :
- 6 filtre d'activité → `web/src/components/BotActivityFilter.tsx`, `lib/botactivity.ts` (test `bot-activity.test.mjs`)
- 10 deux chats côte à côte → `web/src/lib/sidechat.ts`, `SideChat.tsx`, `ChatLayouts.tsx` (test `chatgrid.test.mjs`, `sidechat.test.mjs`)
- 23 ligne « NOUVEAU » → `web/src/lib/chatreading.ts` (test `wave6-comfort.test.mjs`)
- 24 jamais deux envois → `server/src/sendkeys.ts`, `mobile/shared/sendKey`, `Composer.tsx:182` (tests `core-reliability.test.ts`, `send-key.test.mjs`)
- 26 mise en forme stable pendant la frappe → `chatreading.ts` `stableMarkdown`, `Transcript.tsx:406`
- 35 Copier sur le code, repli des longs blocs → `web/src/lib/messagecopy.ts`, `lib/blockfold.ts`, `ReplyAction.tsx` (test `chat-math-fold.test.mjs`)
- 44 modifier, régénérer, brancher → `server/src/agent/editmessage.ts`, `MessageMore.tsx` (test `turn-cards.test.ts`)
- 47 jauge de contexte → `web/src/components/ComposerMeta.tsx`, `agent/promptview.ts` (test `memory-context.test.ts`)
- 59 long texte = fichier `.md` → `server/src/agent/conversationrules.ts:37`
- 72 l'écran s'ouvre tout seul → `web/src/lib/autoscreen.ts`, `autoscreenrule.ts` (test `autoscreen.test.mjs`)
- 73 reconnexion 1-2-4-8-15 s + bouton → `web/src/lib/liveReconnect.ts`, `reconnect.ts`, `ComputerViewer.tsx:278`
- 75 bail numéroté de prise en main → `web/src/lib/controlLease.ts`, `server/src/takeover.ts` (test `control-lease.test.ts`)
- 88, 89 Telegram : photos, vocaux, fichiers reçus et envoyés → `server/src/telegramplus.ts`, `telegram.ts:195-221`
- 92 Slack comme canal (mode Socket, 👀, accès par code) → `server/src/slack.ts`, `channelaccess.ts` (test `channels-slack.test.ts`)
- 97 signature HMAC des webhooks entrants → `server/src/hooktrust.ts`, `hookroutes.ts` (test `webhook-trust.test.ts`)
- 98 webhooks sortants → `server/src/outwebhooks.ts` (test `wave6-open.test.ts`)
- 115, 117, 118 curateur : compteur, peu servie / archivée, épingler, verrouiller, versions → `server/src/skillhealth.ts`, `skillhealthroutes.ts` (test `skill-health.test.ts`)
- 128 modèle par routine ; 162 modèle pour les aides et tâches de fond → `server/src/routineplus.ts`, `agent/workmodel.ts`, `agent/bgtasks.ts:72`
- 129, 130 routines sans IA, routines enchaînées → `server/src/automations.ts` (test `flows-automations.test.ts`)
- 137 tableau de tâches à colonnes, dépendances → `server/src/workboard.ts`, `WorkBoard.tsx` (test `workboard.test.ts`)
- 139 réponses courtes en réglage, règles chiffrées, par canal → `server/src/shortreplies.ts`, `ShortReplies.tsx`
- 141, 143, 144 brouillons d'e-mail : mise à jour, pièces jointes, Cci, signature → `server/src/native/tools.ts:240-265`, `native/mailextras.ts` (test `mail-extras.test.ts`) ; limite : sur Outlook, pas de pièce jointe ni de Cci sur une réponse
- 150 délai de garde sur l'appel au modèle → `server/src/llm/timeouts.ts` (test `core-timeouts.test.ts`)
- 151 recherche d'outils → `server/src/llm/toolsearch.ts`, `agent/tools-steps.ts` (test `lot2-cache-tools.test.ts`)
- 152 plusieurs clés par fournisseur avec bascule → `server/src/providerkeys.ts` (test `wave6-open.test.ts`)
- 157 cache de prompt (notes du tour hors du système) → `server/src/llm/cachelayout.ts`
- 158 `/compact` avec « garde surtout ceci » → `server/src/agent/compactplus.ts`, `turncontrolroutes.ts:39`
- 166 code qui appelle les outils → `server/src/agent/toolcode.ts` (test `tool-code.test.ts`)
- 174 vocaux Telegram transcrits (réglage, éteint par défaut) → `server/src/telegramvoice.ts`
- 175 mot de réveil → `web/src/lib/wakeword.ts`, `wakelisten.ts` (test `voice-plus.test.mjs`)
- 193 docteur avec résumé à coller → `server/src/doctor.ts`, `doctorroutes.ts`, `DoctorSection.tsx`
- 196 tests de l'interface du chat → `web/scripts/chat-ui.test.mjs`, `wave6-comfort.test.mjs`, `send-key.test.mjs`, `screen-viewer.test.mjs`
- 201 greffons → `server/src/plugins.ts` (test `wave7-extensions.test.ts`)
- 204 personnalités toutes prêtes → `server/src/botcare.ts:123`, `BotCare.tsx`
- 206 pas à pas avec vérification par étape → `server/src/stepguide.ts`, `guidechecks.ts`, `StepGuide.tsx`

Points en plus (liste « À faire », § 3, § 4) :
- Ligne 99 serveur compatible OpenAI → `server/src/botopenai.ts`
- Ligne 159 `@fichier` → `web/src/components/ComposerSlash.tsx`
- Ligne 188 et § 3.3 continuer seul après 60 pas → `server/src/agent/autocontinue.ts`
- Ligne 136 « repasse plus tard » dans la même conversation → `server/src/agent/waitlater.ts`
- Ligne 194 mise à jour automatique → `deploy/auto-update.sh` (test `auto-update.test.ts`)
- § 3.2 liens sans `http` → `server/src/agent/links.ts`
- § 3.4 carte d'accord qui n'expire plus → `server/src/agent/approval-wait.ts`
- § 3.8 garde-boucle et appels gardés en base → `server/src/agent/budgetstore.ts`, `server/src/calls.ts:21`
- § 3.12 appel d'essai au modèle pendant l'accueil → `web/src/components/Onboarding.tsx:211`
- § 4 guide pour installer avec une IA → `docs/INSTALLER-AVEC-UN-AGENT.md` ; guide des canaux → `docs/CANAUX.md`
- § 4 « Chrome meurt en root » → `docker/desktop/Dockerfile:130`, `docker/desktop/headless-chromium`
- 29/11 chat et interface — Ligne 20 garder sa place (repère sur le message lu, `web/src/lib/scrollanchor.ts`) ; Ligne 40 commandes `/` intégrées + `/modele`, `/reessayer` (`web/src/lib/slashbuiltins.ts`) ; Ligne 54 brouillon gardé (`web/src/lib/draftkeep.ts`) ; Ligne 56 pastilles de source avec icône servie par le serveur (`server/src/favicon.ts`, `web/src/components/SourcePills.tsx`) ; Ligne 74 messages d'écran distincts (`web/src/lib/screenproblem.ts`) ; Ligne 142 À / Cc modifiables sur la carte, revérifiés par le plancher (`server/src/agent/draftrecipients.ts`). Tests : `server/test/chat-interface.test.ts`, `web/scripts/chat-input.test.mjs`, `web/scripts/chat-ui.test.mjs`.

## 4. Surprises : dit « fait » dans A-FAIRE.md, mais pas entièrement dans le code

- **L147** annonce « retrouver sa place en chargeant l'historique » : le code est le même qu'à l'audit (distance en pixels, `Transcript.tsx:964-969`). Voir ligne 20.
- **L67** annonce « 212 notes, 37 montrées » : le prompt ne dit que le nombre de notes cachées, pas le total (`prompt.ts:265`). Voir ligne 103.
- **L96** annonce « résultat d'aide au format imposé » : `helper_start` n'a aucun champ de format. Voir ligne 161.
- **L147** annonce « pastilles de sources » : seules les sources de recherche web ont une pastille, sans logo. Voir ligne 56.
- **L76** annonce Telegram complet : la mise en forme (gras, titres) n'est pas traduite pour Telegram. Voir ligne 90.

## 5. Doutes

- Je n'ai lancé ni l'application ni les tests. « Fait » veut dire : le code et, quand il y en a, un test existent. Je n'ai pas vu les écrans.
- Ligne 196 : les tests du chat dans le navigateur portent une option `skip` ; je n'ai pas vérifié dans quel cas ils sont sautés. Ils sont peu nombreux (5 scénarios dans `chat-ui.test.mjs`) à côté des 163 fichiers du kit.
- Ligne 177 (action dangereuse pendant une routine sans témoin : refus net ou attente ?) : non suivie jusqu'au bout. C'est la décision n° 2 du propriétaire dans A-FAIRE § 5.
- Ligne 62 (message envoyé par une page intégrée, confirmé par l'utilisateur) et ligne 171 (bandeau « un coéquipier attend ») : rien trouvé par recherche rapide ; non tranché.
- Ligne 104 : je n'ai vu que `memory_save`, `memory_forget`, `memory_search` ; pas d'outil qui modifie un morceau d'une note. Non approfondi.
- § 3.2 (note de lien absente pour un message relayé dans un salon) et § 3.9 (cartes absentes des salons) : non revérifiés ; l'audit les présente comme voulus.
- Ligne 151 : je n'ai pas suivi tout le chemin qui branche la recherche d'outils dans chaque fournisseur ; les fichiers et le test existent.
- Ligne 152 : la bascule de clé vaut pour les fournisseurs API ajoutés par le compte, jamais pour les abonnements (voulu, écrit dans `providerkeys.ts`).
- Ligne 33 : recherche du mot « diff » dans `StepDetail.tsx` et `lib/stepview.ts` seulement.
- Ligne 32 : recherche rapide ; un réglage peut exister sous un autre nom.

## Fait depuis ce balayage (29/11/2026, comportement et médias)

- Ligne 161 résultat d'une aide au format imposé → `helper_start` `format`, rapport incomplet signalé (`agent/helperformat.ts`, test `bot-behaviour.test.ts`).
