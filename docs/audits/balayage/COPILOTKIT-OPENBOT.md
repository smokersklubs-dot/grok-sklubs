# Balayage ligne par ligne : audit CopilotKit/OpenBot

Date : 29/11/2026. Source relue : `docs/audits/AUDIT-COPILOTKIT-OPENBOT.md`. Chaque ligne PARTIEL ou MANQUANT de ses tableaux a été revérifiée dans le code actuel de Sklubot (lecture seule, aucun test lancé, base de données jamais ouverte).

**Résumé.** 106 points vérifiés : les 96 lignes PARTIEL / MANQUANT des tableaux, plus 10 points des listes « Écarts » et « À faire » qui n'avaient pas de ligne de tableau. Résultat : **53 FAIT, 37 PARTIEL, 15 MANQUE, 1 ÉCARTÉ**. Les gros écarts de l'audit (tour muet, promesse non tenue, double changement, bloc « Méthode », cadre des routines, réseau par bot, file de messages, Slack) sont faits. Ce qui reste est surtout petit : des phrases de consigne, quelques écrans de confort, et des fonctions pour gros déploiements.

Repère = numéro de ligne dans le fichier d'audit. Chemins depuis `server/src/` sauf mention.

## 1. Ce qui manque encore

| Repère | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| l.50 | L'appli vérifie elle-même, après 45 s de silence, si le tour vit encore | Le serveur surveille : avis après 20 s sans premier mot, avis « semble bloqué » après 5 min, tour terminé tout de suite si le programme du bot a disparu (`agent/watch.ts`), délais sur l'appel au modèle (`llm/timeouts.ts`) | Aucune sonde côté appli (rien trouvé dans `web/src`) ; l'avis « bloqué » reste à 5 min | peu | S |
| l.55 | Consigne « texte simple par défaut, composant seulement si utile » | « lists or tables only when they make the answer easier » (`agent/prompt.ts:195`) | Rien sur les cartes d'alerte, ni « ne dessine pas deux fois la même chose » | peu | S |
| l.56 | Un graphique dit d'où viennent ses chiffres | Règle « Numbers come with where you got them » (`agent/conversationrules.ts`, règle 5) ; cartes `show_view` (`agent/viewcard.ts`) | Pas de champ « source » sur un graphique (aucun dans `viewtypes.ts`), pas de mention « de mémoire » | oui | S |
| l.59 | Raccourci clavier « nouvelle conversation » | Ctrl/Cmd+K, +B, +I, +virgule (`web/src/App.tsx:57-84`) | Aucun raccourci pour ouvrir une conversation neuve | peu | S |
| l.76 | Phrase « une demande adressée à X, c'est pour toi » | Identité « You are X » (`agent/prompt.ts:100`) | La phrase elle-même (utile dans un groupe) | peu | S |
| l.85 | Tester l'adresse d'un agent externe avant de l'enregistrer | Agents externes A2A / ACP (`remoteagents.ts`, `extroutes.ts` POST `/remote-agents`) | Pas de bouton ou de route « Tester » séparé trouvé (voir Doutes) | peu | S |
| l.86 | Un modèle n'est proposé que s'il a vraiment répondu | Vrai petit appel au choix du modèle, au démarrage du serveur et à l'accueil (`modelhealth.ts`) | Pas d'essai régulier (chaque jour), pas par moteur ; un modèle non prouvé reste proposé dans la liste | peu | M |
| l.94 | Un seul écran « Nouvelle routine » qui choisit seul routine / objectif / suivi | Écrans séparés (`RoutineEditor.tsx`, `GoalsAndJobs.tsx`, `RulesAndNudges.tsx`) | L'écran unique en 4 questions | oui | M |
| l.101 | Routine en liste : chaque partie fermée Fait / Bloqué / Sauté avant la fin | Consigne dans le tour (« Done / Blocked / Skipped », `agent/routineframe.ts:15`), outil `routine_fail`, contrôle de fin par un second modèle (`agent/endcheck.ts`) | Le serveur ne découpe pas la routine en parties et n'empêche pas le tour de finir si une partie n'est pas fermée : c'est seulement demandé au bot | oui | M |
| l.104 | Au dernier pas autorisé, outils coupés et « réponds avec ce que tu as » | Rapport final demandé quand le tour finit muet (`agent/loop.ts:1045-1049`) ; à la limite de pas : avis et suite automatique (`stepLimitReached`) | Pas de dernier pas sans outils à la limite | peu | S |
| l.108 | Le bot propose par carte de surveiller un sujet | `checkins_set`, `nudge_raise` (`agent/nudges.ts`) | Aucun outil « propose un suivi » avec carte | peu | S |
| l.111 | Choisir où arrive la réponse d'une routine | Son propre fil ou la discussion (`routineoptions.ts`), livraison vers un webhook | Pas de choix d'un fil, d'un salon ou d'un canal précis | peu | S |
| l.119 | La mémoire apprend depuis une appli connectée (agenda, contacts) | Fiches contacts saisies à la main (`vaultcontacts.ts`) | Aucun import de faits depuis une appli | oui | M |
| l.121 | Analyse de fond des conversations qui propose des compétences | Quand le bot propose une compétence, la carte montre les demandes semblables d'autres conversations (`skillevidence.ts`, test `skill-evidence`) | La proposition vient toujours du bot après une tâche : pas d'analyse de fond qui propose toute seule | peu | M |
| l.122 | Bouton « Apprendre maintenant » et approbation automatique | — | Rien trouvé | peu | M |
| l.125 | Parler pendant l'enregistrement d'une démonstration | Captures et frappes masquées (`teach.ts`, `teachmask.ts`) | Aucune voix dans `teach.ts` | peu | M |
| l.134 | Une compétence nomme un rôle d'outil, pas un fournisseur | — | Rien trouvé | non | S |
| l.141 | Descriptions maison des actions d'applis les plus utilisées | Applis intégrées avec leurs propres descriptions (`native/tools.ts`) | Rien pour les applis branchées par MCP (elles gardent leurs textes) | non | S |
| l.144 | Paramètre inconnu refusé avant de déranger la personne | Conversion des types (`agent/appenvelope.ts`) | Les clés inconnues sont gardées (« unknown keys kept », `appenvelope.ts:37`) | peu | S |
| l.146 | Consigne : contenu privé introuvable sur le web → carte « connecter l'appli », jamais « ça n'existe peut-être pas » | Outil `connector_request` (`agent/tools.ts:1031`) | La phrase de consigne | oui | S |
| l.176 | Temps borné quand un bot tient le navigateur | File d'attente entre bots sur un même ordinateur (`agent/computerqueue.ts`), délais par outil | Borne de durée du « tour de navigateur » non trouvée (voir Doutes) | peu | S |
| l.188 | La carte d'accord nomme le compte (« depuis lea@… ») | Libellés de compte dans les noms d'outils (`agent/prompt.ts:164`) | Non prouvé sur la carte elle-même (voir Doutes) | oui | S |
| l.192 | Règle écrite en mots → règle vérifiable par le serveur | Règles en mots, lues par le bot et par le relecteur (`rules.ts`, `agent/ruletools.ts`) | Toujours pas de règle compilée (montant, destinataire) vérifiée par du code | peu | M |
| l.200 | Version minimale sûre imposée aux applis | — | Rien trouvé (serveur, web, mobile, compagnon) | non | M |
| l.210 | « Demande au journal » : une question en mots | Journal avec filtres et export CSV (`routes.ts:2475`) | Pas de question en langage courant (A-FAIRE L137 la compte comme faite : seul « Pourquoi ? » existe) | peu | M |
| l.211 | « Pourquoi ? » rejoue les contrôles avec les réglages d'aujourd'hui | « Pourquoi ? » montre ce qui a autorisé l'action, tes mots, ce que le bot savait (`agent/turnknow.ts` `whyEntry`, `JournalWhy.tsx`, test `memory-l137`) | Ne dit pas si les réglages actuels décideraient autrement | peu | S |
| l.212 | Simulateur « que se passerait-il si… » | — (`policyassume.ts` est un outil interne, pas un écran) | Rien pour l'utilisateur | non | M |
| l.213 | Une ligne bloquée nomme la règle | Raison et citation dans le journal | Le nom de la règle | peu | S |
| l.214 | Export OpenTelemetry | — | Rien trouvé | non | M |
| l.221 | Guider une tâche de fond en cours depuis sa carte | Arrêt et notes des tâches (`TasksView.tsx`) | Pas de guidage trouvé (voir Doutes) | peu | S |
| l.227 | Prévenir si un résultat de tâche n'est pas lu après quelques secondes | Notification à la fin (`push.ts`) | Pas de « non lu après N s », pas de nouvel essai d'écriture pendant un jour | peu | S |
| l.229 | Consigne sur les assistants : jamais pour une simple question, les accords remontent | « self-contained side job » (`agent/prompt.ts:186`), règle finale 7 « ce que tu confies reste à toi » | Les deux phrases précises | peu | S |
| l.231 | Groupe avec plusieurs bots et plusieurs personnes | Salons d'une personne et ses bots ; groupes Slack / Discord / Telegram où d'autres parlent comme membres (`channelgroups.ts`) | Pas de salon à plusieurs personnes dans l'appli | peu | L |
| l.243 | Fin d'appel : carte résumé, nouvel essai si le résumé échoue | Transcription + résumé d'une ligne, gardés au redémarrage (`calls.ts`) | Pas de bouton ou de nouvel essai du résumé trouvé | peu | S |
| l.251 | Slack et Teams comme canaux | Slack fait, avec boutons d'accord (`slack.ts`, test `channels-slack`) | Teams absent | non | L |
| l.254 | Vraies notifications poussées sur le téléphone | Notifications locales + contrôle toutes les 15 min environ (`mobile/src/notify/index.ts`) ; Web Push sur le web | Vrai push FCM / APNs : seulement décrit dans `mobile/README.md` (il faut tes comptes Firebase / Apple) | oui | M |
| l.255 | Choisir le canal d'alerte bot par bot | Réglages par type et heures calmes (`push.ts`, `notifyrules.ts`, `NotificationsSection.tsx`) | Choix du canal par bot non trouvé (voir Doutes) | peu | S |
| l.263 | Connexion Microsoft / Okta | Google (`googlelogin.ts`), clés d'accès (`passkeys.ts`) | Microsoft et Okta | non | M |
| l.267 | Interrupteur général « réseau » | Réseau par bot tout / liste / rien, sites interdits pour le compte (`netpolicy.ts`, `accountnetroutes.ts`) | Pas un seul interrupteur pour tous les bots d'un coup | peu | S |
| l.271 | API : fichier OpenAPI, erreurs standard, clé anti-doublon sur chaque écriture | Fichier OpenAPI (`openapi.ts`, test `wave6-open`) | Clé `Idempotency-Key` seulement à quelques endroits (`thirdparty.ts`, `sendkeys.ts`, `credits.ts`…) ; erreurs `problem+json` et pagination non vérifiées | non | M |
| l.273 | Le serveur peut exiger une appli plus récente | Page de téléchargement | Aucune version minimale imposée (rien trouvé) | non | S |
| l.282 | L'installation dit ce qui manque à Docker (processeur, mémoire, disque) | Diagnostic avec le disque (`doctor.ts:89`, `disk.ts`) | Processeur et mémoire de Docker non contrôlés | peu | S |
| l.284 | Mises à jour signées de l'appli de bureau | — | Aucune mise à jour automatique dans `companion/src` | peu | M |
| l.285 | Appli mobile : tout y est ? | 10 écrans (Bots, Chat, Boîte, Tâches, Ordinateur, Tableau, Détails, Réglages, Chantiers, Accueil), file « Envoyer maintenant » | Non relu écran par écran (voir Doutes) | oui | M |
| l.305 | Consigne « lire par lots d'environ 5, changer un par un » | — | La consigne | peu | S |
| l.306 | Ne jamais inventer un identifiant ou une adresse dans un appel | « Never invent a fact, a name, a number or a link », « recherche vide ≠ rien » (bloc Méthode) | Pas dit pour les arguments d'un appel d'outil | peu | S |
| l.307 | Que faire selon le type d'échec | Refus = ne pas contourner, issue inconnue = l'utilisateur décide (`agent/prompt.ts:170-172`), note au 2e échec identique (`agent/reliability.ts`), ligne « quoi essayer » sur chaque résultat d'appli (`agent/appenvelope.ts`) | « Panne passagère : un seul nouvel essai » et « échec répété : rapport court » | peu | S |
| l.308 | « Fait » seulement avec preuve ; « tous » seulement si tout est vérifié | « Done only with a result you saw », relire le fichier produit (bloc Méthode) | « Dis "tous" seulement si tu as tout vérifié », « ne dis rien de ce que tu n'as pas regardé » | oui | S |
| l.309 | Taille de réponse adaptée ; « Peux-tu… ? » → oui/non | « Short… Lead with the outcome » ; option « Réponses courtes » par bot (`shortreplies.ts`) | Les règles précises « Peux-tu ? » et « une question-demande se fait » | peu | S |
| l.310 | Rapport de fin en 1-2 phrases avec lien | « In the final reply identify the result and where to find it » (`agent/prompt.ts:179`) | Pas de limite de longueur ni « sans refaire la liste des étapes » | peu | S |
| l.312 | Consignes tableur (formules vivantes, en-têtes figés, vérifier #REF!) | Seulement dans des compétences métier (`server/skills-library/stocks-et-reassort`) | Aucune consigne générale | oui | S |
| l.315 | Dire en une phrase ce qu'on fait au premier geste sur l'ordinateur | « say it in one line before long work » (bloc Méthode) | Pas lié au démarrage de l'ordinateur | peu | S |

## 2. Écarté exprès

| Point | Raison |
|---|---|
| l.98 — au plus 20 routines actives par personne | Décision du propriétaire du 25/11/2026 (A-FAIRE, état) : « routines au moins toutes les 15 minutes, sans plafond en auto-hébergé (L143) » ; l'offre hébergée garde son propre plafond. |

## 3. Fait

- l.44 plusieurs conversations par bot → `convs.ts`, `web/src/components/Conversations.tsx`
- l.45 renommer → `convs.ts`
- l.46 titre automatique → `convs.ts` (`autoTitle`)
- l.49 tour coupé, bouton Continuer, délai d'inactivité → `llm/timeouts.ts` (test `core-timeouts`), `agent/watch.ts`
- l.53 LaTeX → `web/src/lib/mathtex.ts`, `mathrender.ts`
- l.54 composants dans le fil (chiffres, tableau, graphique, formulaire) → `agent/viewcard.ts` (test `view-cards`), `agent/richquestion.ts`
- l.63 modèle par conversation → `convs.ts` (colonne `model`), `agent/workmodel.ts`
- l.65 « tu tournes sur le modèle X » → `agent/conversationrules.ts` (`modelLine`), `agent/prompt.ts:244`
- l.66 fuseau de l'appareil → en-tête `X-Time-Zone` (`web/src/api.ts:75`, `mobile/src/api/client.ts:93`, `agent/turnstamp.ts`)
- l.80 épingler / masquer un bot → `web/src/components/Sidebar.tsx:73-84`
- l.97 plancher 15 min → `routinefloor.ts` (test `pace-batches`)
- l.99 un seul avis d'échec, espacement → `routinepacing.ts`, `scheduler.ts` (test `wave6-loop`)
- l.103 cadre « personne ne regarde » + « Not confirmed » → `agent/routineframe.ts`
- l.109 tâche lancée depuis un suivi : tour marqué contenu extérieur, tout changement passe par un accord → `agent/nudges.ts:169`
- l.118 mémoire par le sens (option éteinte, décision n° 6) → `agent/semantic.ts`
- l.120 « la conversation passe avant la mémoire » → `agent/conversationrules.ts` règle 4
- l.124 masquage des captures → `teachmask.ts`, `teachappmask.ts` (test `teach-app-mask`)
- l.132 compétence par « /skill » → `web/src/components/Composer.tsx:54`, `ComposerSlash.tsx`
- l.140 recherche d'outils côté API → `llm/toolsearch.ts`
- l.142 ligne standard sur chaque résultat d'appli → `agent/appenvelope.ts`
- l.143 conversion des types → `agent/appenvelope.ts` (`coerceValue`)
- l.149 Slack lié par code → `slack.ts`, `channelaccess.ts`
- l.159 relire après une saisie : les outils d'éléments relisent le champ et disent ce qui a changé → `agent/tools-elements.ts:129-152`
- l.161 « appelle l'outil » pour une connexion → `agent/prompt.ts:147` (`ask_takeover`)
- l.162 case masquée pour un code → `agent/codebox.ts`, `codeboxroutes.ts` (test `code-box`)
- l.163 carte « fais-le toi-même » (mot de passe) → `agent/prompt.ts:147`
- l.168 réseau sortant par bot → `netpolicy.ts`, `web/src/components/BotEgress.tsx` (test `l169-egress`)
- l.171 gVisor documenté → `docs/INSTALLATION-VPS.md:303`, `docs/SECURITE.md:140`
- l.174 Web Bot Auth (éteint par défaut) → `webbotauth.ts`
- l.175 proxy par bot → `botroute.ts`, `proxyconnect.ts`
- l.178 commandes sur ton ordinateur seulement si tu l'as permis → `agent/mycomputer.ts:34`
- l.194 ne pas demander avant la carte → `agent/conversationrules.ts` règle 1
- l.195 « quand demander » (3 cas, nom ambigu) → `agent/conversationrules.ts` règle 1
- l.224 même changement deux fois dans un tour → `agent/sameaction.ts` (test `turn-guards`)
- l.225 note au 2e échec identique → `agent/reliability.ts` (test `core-reliability`)
- l.228 assistants en file → `agent/askrules.ts` (`helper_queue`)
- l.244 boîte d'envoi locale d'appel → `web/src/lib/calloutbox.ts`
- l.245 durée maximale d'un appel (60 min, pas 15) → `voice/session.ts:39`
- l.272 en-têtes Deprecation / Sunset → `openapi.ts` (`deprecationHeaders`)
- l.281 premier message gardé, remède si pas de cerveau → `agent/heldfirst.ts`, `modelhealth.ts` (test `loop-plus`)
- l.296 promesse sans appel → `agent/promises.ts`, `agent/loop.ts:1044` (test `turn-guards`)
- l.304 ordre des sources → `agent/conversationrules.ts` (bloc Méthode)
- l.313 provenance des chiffres → `agent/conversationrules.ts` règle 5

Points des listes « Écarts » / « À faire » sans ligne de tableau :

- Message tapé pendant une routine garde tes droits → `agent/loop.ts` (`ownTurns`, test `core-reliability`)
- « oui » / « non » tapé pendant une carte → `agent/approval-wait.ts`
- File visible, « Envoyer maintenant », « Retirer » → `web/src/components/QueuedNotes.tsx`, `agent/sendnow.ts`
- Pas de Google dans le navigateur pour chercher → `agent/conversationrules.ts` règle 3
- Lien tapé pendant le travail → `agent/linknudge.ts`
- Fichier .html / .svg jamais affiché sur l'adresse de l'appli → test `security-lot1` (L34, `Content-Disposition: attachment`)
- Appel d'essai au modèle à l'accueil → `modelhealth.ts`, `Onboarding.tsx`
- « Qui peut demander à qui » entre bots → `agent/askrules.ts`, `web/src/components/TeamAskPolicy.tsx`
- Voix temps réel en option (éteinte) → `voice/realtime.ts`, `realtimecall.ts` (test `voice-realtime`)
- Essais ratés discrets (« nouvel essai n/N ») → `modelhealth.ts`, `agent/reliability.ts`
- 29/11 chat et interface — l.210 « Demander au journal » : une question en mots, réponse tirée des lignes du journal seulement, citées par numéro, lecture seule (`server/src/journalask.ts`, `web/src/components/JournalWhy.tsx`). Test : `server/test/chat-interface.test.ts`.

## 4. Doutes

- Aucun test n'a été lancé : « FAIT » veut dire code lu (souvent l'en-tête du fichier et les lignes clés) et fichier de test présent, pas exécution.
- l.85 : je n'ai pas lu en entier `remoteagents.ts` ; l'ajout lit peut-être déjà la fiche de l'agent (ce qui vaudrait un test). Pas de route « test » vue.
- l.109 : jugé FAIT par le marquage « contenu extérieur » du tour ; pas de règle écrite « tout changement demande » lue mot pour mot.
- l.176, l.221, l.255 : rien trouvé par recherche de mots, mais le code est vaste ; à confirmer.
- l.188 : `Cards.tsx` non lu en détail ; le nom du compte sur la carte n'est ni prouvé ni exclu.
- l.245 : la durée maximale existe (60 min) ; le refus expliqué d'une 2e demande pendant le travail n'a pas été vérifié.
- l.271 : format des erreurs et pagination de l'API non vérifiés.
- l.285 : l'appli mobile n'a pas été comparée écran par écran.
- l.140 : pas de test dédié repéré pour `llm/toolsearch.ts`.
- Les numéros de ligne cités peuvent bouger de quelques lignes.

## Fait depuis ce balayage (29/11/2026, comportement et médias)

- l.56 provenance d'un graphique → `show_view` champ `source`, sinon « de mémoire » (`agent/viewcard.ts`).
- l.76 phrase « une demande adressée à X, c'est pour toi » en groupe → `agent/prompt.ts`.
- l.121–122 proposition de compétence en tâche de fond et « Apprendre maintenant » (`/apprendre`) → `agent/skillpass.ts`.
- l.146, l.308, l.309, l.312 consignes (connecter l'appli, « tous », « Peux-tu… ? », tableur) → bloc « Méthode » (`agent/conversationrules.ts`). Tests : `server/test/bot-behaviour.test.ts`.
