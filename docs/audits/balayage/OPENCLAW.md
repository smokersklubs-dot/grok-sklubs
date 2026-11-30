# Balayage ligne par ligne : AUDIT-OPENCLAW

Date : 29/11/2026. Chaque ligne PARTIEL ou MANQUANT de `docs/audits/AUDIT-OPENCLAW.md` a été revérifiée dans le code actuel de Sklubot (pas dans les docs). Aucun test n'a été lancé, aucun code n'a été modifié.

**Résumé.** 77 points vérifiés : les 65 lignes PARTIEL / MANQUANT des tableaux A à M, plus 12 points venus des « Écarts de comportement » et de la liste « À faire » qui n'avaient pas de ligne de tableau à eux. Résultat : **48 FAIT, 22 PARTIEL, 5 MANQUE, 2 ÉCARTÉ**. Le cœur signalé comme fragile par l'audit (appel modèle figé, routines dans le chat, message tapé pendant une routine, résumés, cache) est bien fait dans le code. Ce qui reste est surtout du confort (Telegram, rappel de mémoire par le sens) et des points techniques peu visibles.

Les chemins partent de `server/src/` sauf mention. « test : x » = `server/test/x.test.ts`.

## Ce qui manque encore

| Repère | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| C5 | Le bot se rappelle tout seul les bons souvenirs avant de répondre, même si les mots sont différents | Rappel avant chaque tour par mots (accents, pluriels, élisions pliés) : `agent/prompt.ts` `pickMemories`, `agent/recall.ts` ; test : memory-recall | La mémoire « par le sens » (`agent/semantic.ts`) ne sert que quand le bot appelle l'outil `memory_search`. Le rappel automatique reste par mots : « ma voiture » ne fait pas remonter « la Clio » tout seul. En plus l'option est éteinte par défaut (décision n° 6 encore ouverte). | oui | S à M |
| I14 | Mise en forme propre des réponses sur chaque canal | Découpe des longs messages, textes traduits (`telegram.ts`, `channeltext.ts`) | Telegram reçoit du texte brut : aucun `parse_mode`, donc le gras, les listes et les liens écrits en Markdown s'affichent avec leurs symboles. Pas de conversion vers le format de Slack non plus. | oui | S |
| I1 | Telegram complet | Photos, vocaux, fichiers, boutons d'accord, « écrit… », groupes avec mention, plusieurs interlocuteurs, envoi réessayé (`telegramplus.ts`, `telegramsend.ts`, `channelgroups.ts`, `channelaccess.ts` ; tests : telegram-l76, nod-telegram, channels-groups) | Les sujets des groupes « forum » (aucun `message_thread_id`) et l'aperçu qui se met à jour pendant que le bot écrit (voir A40). | peu | S |
| A40 | Aperçu de la réponse qui se met à jour en direct sur Telegram | Longue réponse coupée proprement, « écrit… » pendant le travail | Aucun `editMessageText` : la réponse arrive d'un bloc à la fin. | peu | S |
| E3 | Choisir où part le résultat d'une routine (canal, webhook, rien) | Routine dans son fil, résultat dans le chat, push, Telegram. Webhooks sortants par bot sur chaque réponse (`outwebhooks.ts`, signés, réessayés) et déclencheur « routine réussie → webhook » (`automations.ts`) | Pas de réglage par routine « envoie le résultat à tel canal / tel webhook / nulle part ». L'événement « routine réussie » envoyé au webhook ne contient pas le texte du résultat. (La ligne L143 d'A-FAIRE dit « livraison vers un webhook : fait » ; je n'ai trouvé que ce qui est décrit ici.) | peu | S |
| L2 | « Docteur » qui répare, pas seulement qui détecte | Docteur en lecture seule avec « quoi faire » pour chaque ligne (`doctor.ts`, `doctorroutes.ts`, `DoctorSection.tsx`), essai du modèle avec bouton à l'accueil (`modelhealth.ts`), cartes d'échec avec remèdes (`agent/failures.ts`) | Le Docteur ne corrige rien lui-même (« Nothing is changed by running it ») : pas de bouton « Corriger » sur ses lignes. | oui | M |
| A12 | Arrêt automatique d'un tour bloqué quand personne ne regarde | Un appel modèle muet est coupé et relancé tout seul (`llm/timeouts.ts` ; test : core-timeouts). Budget de 60 min par tour (`agent/turnbudget.ts`). Reprises automatiques d'une routine après limite de pas ou de temps (`agent/autocontinue.ts`, `agent/timeoutresume.ts`) | L'avis « semble bloqué » (`agent/watch.ts`) attend toujours un clic sur « Arrêter et reprendre », même pour une routine de nuit. Et un outil en cours compte comme « du progrès » : un outil vraiment figé n'est donc jamais signalé. | peu | S |
| E7 | Chien de garde d'une routine qui libère vraiment le bot | Les routines ont leur propre couloir (`agent/lanes.ts`) : elles ne bloquent plus le chat. Délais sur l'appel modèle, budget de 60 min vérifié entre deux pas | Le budget de temps ne coupe pas un outil en cours ; `STALE_RUN_MS` (2 h, `routines.ts:19`) ne libère toujours que le drapeau « en cours », pas le couloir. | peu | S |
| A8 | Ne pas traiter deux fois le même message reçu | Chat web et mobile (`sendkeys.ts` ; test : core-reliability), webhooks (`hooktrust.ts` ; test : webhook-trust), Telegram (offset) | L'API de bot (`botapi.ts`, `botopenai.ts`) n'a aucune clé d'envoi : un appel rejoué par un programme lance deux tours. | non | S |
| A5 | Plafond de la file d'attente et règle quand elle déborde | Notes gardées sur disque, visibles, retirables (`agent/steering.ts`) | Aucun plafond trouvé, ni sur les notes tapées pendant un tour (`steer_notes`), ni sur `bot_queue`. Une rafale de 100 messages entre telle quelle. | peu | S |
| A6 | Regrouper trois messages envoyés coup sur coup | Les messages tapés pendant un tour se fondent dans ce tour ; les webhooks ont une fenêtre de regroupement (`hookroutes.ts`, 10 s à 10 min) | Pas de petite attente pour le chat quand le bot est libre : le premier message lance le tour, les suivants arrivent comme notes. | peu | S |
| A2 | Plafond global de tours en même temps sur tout le serveur | Trois tâches par bot au plus (`agent/lanes.ts` ; test : lanes) | Aucun plafond pour le serveur entier : 50 bots peuvent lancer 150 tours en même temps. | non | S |
| A17 | Retenir les appels avant qu'un fournisseur saturé ne les refuse | Disjoncteur après coup (`agent/failures.ts`, 3 bots), clés mises au repos (`providerkeys.ts`), sonde toutes les 2 min pour les abonnements (`agent/quotaprobe.ts`) | Pas de file commune qui fait attendre les appels des autres bots dès la première limite de débit sur un modèle API. | non | M |
| A22 | Appel d'outil écrit en texte au lieu d'un vrai appel | Arguments JSON réparés (`llm/jsonrepair.ts`), arguments invalides renvoyés au modèle | Rien ne repère un appel d'outil que le modèle a écrit comme du texte dans sa réponse. | non | S |
| A43 | Régler l'effort de réflexion pour un seul message | Modes par bot « Rapide / Équilibré / Le plus fort / Gratuit / Auto » ; « Auto » choisit par message selon la difficulté (`agent/modelmodes.ts`) | Pas de commande ni de bouton pour dire « celui-ci, réfléchis fort » ou « celui-ci, vite ». | peu | S |
| D4 | Le bot apprend des compétences tout seul après un travail, et fait le ménage | Proposition pendant le tour (`skill_propose`), preuves tirées des conversations passées (`skillevidence.ts`), ménage automatique des compétences jamais utilisées, archivées et jamais supprimées (`skillhealth.ts` ; tests : skill-health, skill-evidence) | Pas de revue de fond après un travail qui propose une compétence sans que le bot y pense pendant le tour. (Le bilan de la semaine, `agent/worklessons.ts`, propose des règles, pas des compétences.) | peu | M |
| E12 | Une app connectée (MCP) qui prévient, et ça lance une automatisation | Les événements des apps sont gardés et montrés dans l'onglet Activité ; « mes outils ont changé » relit les outils (`appevents.ts`) | Ils ne lancent jamais rien, exprès (« never an instruction (no bot is started by it) »). Les déclencheurs (`automations.ts`) n'écoutent que 7 événements internes. | peu | M |
| F10 | Voir un petit serveur que le bot a lancé sur son ordinateur | Pages publiées (`agent/pagetools.ts`), écran du bot visible en direct, mesure d'une page locale (`agent/tools-pageaudit.ts`) | Pas de lien qui ouvre chez l'utilisateur un serveur de développement tournant dans l'ordinateur du bot. | peu | M |
| I11 | Garder comme contexte les messages d'un groupe qui ne s'adressent pas au bot | Salons internes : le bot reçoit le message et peut se taire (`stay_quiet`, mode « discret », `agent/team.ts:213`) | Groupes Telegram / Slack / Discord en mode « mention » : seuls les messages qui mentionnent le bot lui arrivent ; le reste n'est pas gardé comme contexte (lu dans l'en-tête de `channelgroups.ts`, voir Doutes). | peu | S |
| G14 | Outil général « décision typée par un petit modèle » | Petits modèles pour des décisions précises : accords (`agent/authorize.ts`), qui répond (`agent/roomrouting.ts`), condition de routine (`agent/routinecondition.ts`), tâches d'à-côté (`agent/sidemodel.ts`) | Pas d'outil général que le bot pourrait appeler lui-même. | non | S |
| I13 | Protocole agent à agent (A2A) | Sklubot sait appeler un agent A2A ou ACP extérieur, chaque appel sur une carte d'accord (`remoteagents.ts`, `agent/remoteagenttools.ts`) | Un bot Sklubot ne se présente pas lui-même en A2A (aucune « Agent Card » servie). De l'extérieur on passe par l'API de bot, l'API compatible OpenAI ou MCP. | non | M |
| L9 | Modèles locaux démarrés à la demande | Toute API compatible OpenAI se branche (`apimodels.ts`) | Aucune prise en charge d'Ollama ou d'un serveur local : ni détection, ni démarrage, ni liste des modèles. | peu | M |
| Flux 14 | Un seul prompt de résumé pour les deux cas | Les deux résumés ont des sections fixes ; le résumé entre tours est contrôlé puis refait une fois s'il est mauvais (`agent/memory.ts` `summaryProblems`, `agent/compactplus.ts`) ; ligne visible dans le chat | Ce sont encore deux prompts différents (6 sections entre tours dans `agent/memory.ts`, 7 dans le tour dans `agent/context.ts`), et le résumé fait dans le tour ne passe pas par le contrôle. | non | S |
| D5 | Compétence active seulement si ce dont elle a besoin est là | Portées et « seulement quand je le demande » (`skillhealth.ts`) | Rien trouvé sur des prérequis (app connectée, outil présent) qui cacheraient une compétence inutilisable. | peu | S |
| H5 | Mot de réveil (« dis Sklubot ») | Conversation vocale continue (`voice/session.ts`) | Rien trouvé, ni serveur, ni web, ni mobile, ni compagnon. | peu | M |
| C10 | Wiki mémoire, coffre de connaissances avec preuves | Notes avec extrait exact et historique (`agent/memorybook.ts`), mémoire d'équipe et de projet (`teammemory.ts`, `agent/memoryplaces.ts`) | Pas de wiki : pas de pages liées entre elles, écrites et tenues par le bot. | peu | L |
| I5 | Autres canaux (Signal, Matrix, Teams, Google Chat, Mattermost…) | Web, mobile, Telegram, Discord, Slack, e-mail, boîte IMAP | Aucun de ces canaux. L'audit disait « à la demande seulement ». | peu | L |

## Écarté exprès

| Point | Raison |
|---|---|
| G10 — création de musique | Décision du propriétaire du 25/11/2026 (A-FAIRE, « État ») : « pas de musique pour l'instant (L184) ». |
| Flux 5 (b) — sauver en mémoire ce que le bot a trouvé lui-même avant un résumé | A-FAIRE § 4 : « Lignes DIFFÉRENT où Sklubot est plus prudent (… citation obligatoire des mots de l'utilisateur …) — Choix voulus, à garder. » Le passage « note ce qui compte » avant un résumé ne lit que les mots de l'utilisateur (`agent/memory.ts:137`, `consolidate`). Ce que le bot a fait reste dans la section « What was done » du résumé. |

Rappels, déjà marqués NON REPRIS dans l'audit et non recomptés ici : SMS (F11, données personnelles), appels téléphoniques (H4, « Services payants ou tiers »), terminal texte (M3, « Public développeur »).

## Fait

**Lignes des tableaux**

- A4 modes de file → `agent/sidequestion.ts` (`/apres` = traite ça après), `agent/sendnow.ts` (« Envoyer maintenant » = arrête et prends le nouveau), fusion par défaut ; test : turn-control. Pas de commande `/queue` pour changer le réglage par défaut.
- A10 appel modèle muet coupé → `llm/timeouts.ts` ; test : core-timeouts
- A11 budget de temps d'un tour API → `agent/turnbudget.ts`, `agent/loop.ts:908` ; test : wave6-loop
- A14 budget plus long pour les limites de débit, essai affiché à côté de l'indicateur → `agent/reliability.ts` (`retryBudget`), `agent/loop.ts:981`
- A16 plusieurs clés par fournisseur avec bascule → `providerkeys.ts` ; test : wave6-open
- A26 résumé contrôlé et refait une fois → `agent/memory.ts:90`, `agent/compactplus.ts:47` ; tests : memory-l67-l80-l132, dsbot-compaction
- A27 « note ce qui compte » avant le résumé → `agent/memory.ts:137` (mots de l'utilisateur seulement, voir Écarté)
- A29 `/compact` avec consigne → `agent/compactplus.ts`, `turncontrolroutes.ts:39` ; test : memory-l67-l80-l132
- A31 plafond des résultats d'outils lié à la fenêtre → `agent/turnbudget.ts` (30 % de la fenêtre)
- A33 cache de prompt → `llm/cachelayout.ts` ; test : lot2-cache-tools
- A41 « écrit… » → `telegramplus.ts:227`, `discord.ts:121`
- A44 détail d'une étape et « pourquoi ? » → `stepdetail.ts`, `web/src/components/StepDetail.tsx`, `JournalWhy.tsx` ; test : step-detail
- B5 bifurquer une conversation → `agent/editmessage.ts` (Modifier, Réécrire, Brancher) ; test : turn-cards. Pas de vrai retour en arrière : l'historique ne se réécrit pas, exprès.
- B7 export de débogage d'un tour, secrets masqués → `web/src/lib/chatexport.ts` (`turnDebug`), `web/src/components/ChatExport.tsx`
- B9 question à côté `/btw` → `agent/sidequestion.ts` ; test : turn-control
- B12 « ce que reçoit ce bot » avec les tailles → `agent/promptview.ts`, `web/src/components/MemoryInsight.tsx` ; test : memory-context
- C4 recherche mémoire par le sens → `agent/semantic.ts` (option éteinte par défaut, dans `memory_search` seulement ; voir C5)
- C6 rangement de fond de la mémoire → `agent/memorytidy.ts` (une fois par jour, un seul « Annuler »), historique dans `agent/memorybook.ts`. Pas de tri par usage.
- C11 conditions et déclencheurs → `agent/routinecondition.ts`, `automations.ts`, `internalevents.ts` ; test : flows-automations
- E2 routine dans son propre fil → `agent/routinethread.ts`, `routineoptions.ts`, `agent/lanes.ts` ; tests : lanes, core-reliability
- E4 nouvel essai après un échec (5, 15, 30 min) → `routinepacing.ts:23`
- E8 relance si la réponse n'est qu'une promesse → `agent/promises.ts` ; test : turn-guards
- F11 appareil photo et position du téléphone → `phonerequests.ts` ; test : phone
- G2 recherche web sans clé payante → `search.ts` (Brave ou SearXNG), `nativesearch.ts` (recherche du fournisseur du bot)
- G11 catalogue d'outils compact → `llm/toolsearch.ts` (à partir de 30 outils) ; test : lot2-cache-tools
- G19 sondages → `polls.ts` ; test : l184-chat-plus
- G20 tableaux de bord épinglés → `dashboardpins.ts`
- H3 notes vocales Telegram transcrites → `telegramvoice.ts` (réglage par bot, éteint par défaut)
- H6 bot qui rejoint une réunion (Meet, Zoom, Teams, Jitsi) → `meetingbot/` ; test : meeting-bot
- J5 tableau de cartes → `workboard.ts`, `workboardroutes.ts` ; test : workboard
- J6 rapports d'équipe → `globalrecap.ts`, `today.ts`, `agent/worklessons.ts`
- K9 auto-contrôle de sécurité de l'installation → `doctor.ts` (lecture seule ; voir L2)
- L1 essai du modèle à l'accueil → `web/src/components/Onboarding.tsx:211`, `modelhealth.ts`, `agent/heldfirst.ts` ; tests : lot2-model-health, loop-plus
- L3 résumé de diagnostic à coller, sans chemin ni secret → `doctor.ts` (un texte, pas un fichier)
- L11 métriques → `metrics.ts` (format Prometheus, éteint sans `METRICS_TOKEN` ; pas d'OpenTelemetry)
- L12 import depuis Claude Code, Codex, OpenClaw, Hermes → `localimport.ts` ; test : wave6-open
- M4 API compatible OpenAI → `botopenai.ts` (`/api/v1/chat/completions` ; pas `/v1/responses`) ; test : wave6-open
- M9 commande sans écran → `scripts/sklubot.mjs`

**Points des « Écarts » et de la liste « À faire »**

- Flux 1 (deux paragraphes de prompt) → `agent/conversationrules.ts` (`METHOD_BLOCK`)
- Flux 2 (lien tapé pendant le travail, filet « lien jamais ouvert ») → `agent/steering.ts`, `agent/linknudge.ts`
- Flux 3 (c) (plus un avis par essai raté) → `agent/loop.ts:981`
- Flux 4 (message tapé pendant une carte d'accord) → `agent/approval-wait.ts` : la carte reste ouverte, le message est gardé. Un « oui » tapé ne vaut pas accord, exprès.
- Flux 5 (c) (début d'une très longue conversation coupé) → `agent/compactplus.ts` (résumé par parties)
- Flux 9 (envoi Telegram vérifié, réessayé, avis si échec) → `telegramsend.ts`
- Flux 13 (message tapé pendant une routine) → `agent/loop.ts` (`ownTurns`) ; test : core-reliability
- Flux 15 et A9 (note avant l'arrêt, outils d'attente) → `agent/reliability.ts:118`, `config.ts:218`
- Tests manquants A20, A25, C9 → wave6-loop, loop-plus, memory-l67-l80-l132, wave5
- I2 / I3 (Discord et Slack n'avaient que les messages privés) → `channelgroups.ts` ; test : channels-groups

## Doutes

- **Aucun test lancé** (consigne). « test : x » veut dire « ce fichier parle du sujet », pas « je l'ai vu passer ». Rien n'a été essayé avec un vrai compte Telegram, Slack, Discord ou une vraie réunion.
- **I11** : jugé sur l'en-tête de `channelgroups.ts`. Je n'ai pas suivi tout le chemin d'un message non mentionné dans un groupe autorisé.
- **A5** : je n'ai trouvé aucun plafond de file, mais je n'ai pas lu toutes les limites de débit des routes (`hardening.ts`). Une limite de débit par compte peut déjà freiner une rafale.
- **A8** : je n'ai pas vérifié le dédoublonnage des messages entrants de Discord et de Slack.
- **A12 / E7** : les commandes lancées dans l'ordinateur du bot ont leur propre délai (`linux.ts`), donc un outil vraiment figé pour toujours est peu probable. Je n'ai pas vérifié chaque outil (apps MCP, écran).
- **B7, L1** : les tests cités par A-FAIRE côté web (`wave6-comfort.test.mjs`, `report-export.test.mjs`) n'ont pas été ouverts.
- **C4** : la qualité du rappel par le sens n'est pas mesurable sans clé de fournisseur.
- **Écarts entre A-FAIRE et le code** : L3 annonce « un oui / non court tapé = réponse à la carte », le code fait le contraire exprès (plus sûr). L143 annonce « livraison vers un webhook » pour les routines, je n'ai trouvé que les webhooks par bot. L1 annonce « arrêt-reprise automatique » sans témoin, vrai pour un appel modèle figé, pas pour l'avis « semble bloqué ». L71 dit « mémoire par le sens : fait », vrai pour `memory_search`, pas pour le rappel automatique.

## Fait (29/11, chat et interface)

- 29/11 chat et interface — L2 « Docteur » qui répare : bouton « Corriger » pour les seules corrections sûres et réversibles (droits du dossier de données, de `sklubot.db` et de `.env`, avec « Annuler ») ; le reste reste une carte pas à pas (`server/src/doctorfix.ts`). Test : `server/test/chat-interface.test.ts`.

## Fait depuis ce balayage (29/11/2026, comportement et médias)

- A43 effort pour un seul message (« réfléchis bien » / « réponds vite ») → `agent/messageeffort.ts`.
- D4 apprentissage de compétences en tâche de fond → `agent/skillpass.ts` ; D5 prérequis d'une compétence → `skillplus.ts` (la compétence n'est pas donnée au bot tant qu'il manque quelque chose).
