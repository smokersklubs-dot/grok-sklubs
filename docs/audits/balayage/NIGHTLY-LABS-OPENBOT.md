# Balayage ligne par ligne : nightly-labs/openbot

Date : 29/11/2026. Source relue : `docs/audits/AUDIT-NIGHTLY-LABS-OPENBOT.md` (rien d'autre : le dépôt d'origine est sous licence non commerciale, on n'en garde que des idées). Chaque ligne PARTIEL ou MANQUANT des tableaux a été revérifiée dans le code actuel de Sklubot (pas dans les documents). Aucun test n'a été lancé.

**Résumé.** 74 lignes vérifiées (les 42 PARTIEL et 32 MANQUANT des tableaux). Aujourd'hui : **44 FAIT**, **23 PARTIEL**, **5 MANQUE**, **2 ÉCARTÉ exprès**. Les gros manques de l'audit (contrôle de fin, question à côté, file visible, « stop » tapé, webhooks sûrs, nouvel essai des routines, Slack et Discord, remplir un formulaire d'un coup) sont bien dans le code. Ce qui reste est surtout petit : quelques phrases de consigne, le confort du téléphone (vraies notifications, connexion par QR), et des finitions de canaux. Les listes « À faire » et « Écarts » de l'audit ne contiennent aucun point en plus de ceux des tableaux, sauf 2 (appel d'essai à l'accueil, réponse longue résumée à l'oral) : les deux sont faits.

Repère : « l. 40 » = ligne 40 du fichier d'audit. Chemins depuis la racine du dépôt.

## Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| l. 185 | Connecter le téléphone en scannant un QR code | L'appli mobile se connecte en tapant l'adresse du serveur et ses identifiants. Le seul QR du produit sert à la double authentification (`web/src/lib/qr.ts`, `TwoFactor.tsx`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Un QR affiché dans l'appli web, que le téléphone scanne pour se connecter sans rien taper | oui | S |
| l. 184 | Vraies notifications sur Android (même appli fermée) | Notifications locales + vérification en tâche de fond toutes les 15 min environ (`mobile/src/notify/index.ts`, `enableRemoteNotifications: false` dans `mobile/app.config.ts`) ; push web côté serveur (`server/src/push.ts`) | Le push natif (FCM) : il demande un compte Firebase du propriétaire. Aujourd'hui une alerte peut arriver avec jusqu'à 15 min de retard | oui | M |
| l. 183 | Live Activity iPhone (suivi du travail sur l'écran verrouillé) | Écrite et éteinte par défaut (`server/src/liveactivity.ts`, `mobile/src/liveActivity.ts`, `mobile/targets/sklubot-live`, test `liveactivity.test.ts`) | Jamais essayée sur un vrai iPhone (compte Apple nécessaire) ; à allumer et valider | oui | M |
| l. 67 | Contrôle de fin indépendant (un autre modèle vérifie que tout est fini, relance 3 fois au plus) | Fait pour les routines et les tâches de fond, quand le rapport a l'air partiel ou donne un lien à tester (`server/src/agent/endcheck.ts`, `livecheck.ts`, test `turn-control.test.ts`). Dans ta discussion, « je continue ? » est déjà relancé (`agent/promises.ts`) | Pas de contrôle de fin dans ta propre discussion (un « voilà les 3 premiers sur 10 » dit sans promesse passe encore). Le juge lit la demande et le rapport, pas le détail des étapes | oui | M |
| l. 180 | Le bot poste de lui-même dans un lieu connecté (« mets le résumé dans #annonces ») | Possible sur Slack en branchant l'appli Slack (MCP) du catalogue (`server/src/catalog.ts`). Les canaux Slack / Discord / Telegram ne font que répondre (`slack.ts`, `discord.ts`, `telegram.ts`) | Un outil pour que le bot écrive de lui-même dans un salon Slack, Discord ou un groupe Telegram déjà autorisé | oui | M |
| l. 179 | Petits signes d'état sur ton message dans Slack / Discord / Telegram (reçu, fini, raté, arrêté) | 👀 sur Telegram et Slack quand un message arrive pendant que le bot travaille (`telegram.ts:155`, `slack.ts`) | ✅ fini, ❌ échec, « arrêté » ; rien de tel sur Discord ; pas de « Je m'en occupe… » remplacé par la réponse | oui | S |
| l. 41 | Trouver tout seul un modèle local (Ollama, LM Studio) | On peut ajouter à la main une adresse compatible OpenAI (`server/src/providers.ts`, `apimodels.ts`) | La détection automatique (aucun code ne cherche Ollama ou LM Studio) | peu | S |
| l. 112 | Bouton « Essayer la compétence » qui met un exemple de demande dans la zone de texte | Bibliothèque et catalogue de compétences (`skillslibrary.ts`, `skillcatalog.ts`) | Un champ « exemple » par compétence et le bouton qui le met en brouillon | oui | S |
| l. 49 | Dossiers à plusieurs niveaux dans la barre latérale | Sections à un seul niveau (`server/src/sectionroutes.ts`, table `bot_sections` sans parent) | Sous-dossiers (2e et 3e niveau) | peu | S |
| l. 48 | Couleur des bulles par bot | Couleur du personnage du bot ; thèmes de l'appli proposés par un bot (`server/src/botthemes.ts`) | Une couleur de bulle par bot (les bulles ont la même couleur pour tous, `web/src/styles/chat.css`) | peu | S |
| l. 50 | Partager un modèle de bot par un lien | Export d'équipe en fichier `.md`, secrets retirés et listés (`server/src/teammd.ts`, `agent/teamexport.ts`, test `team-markdown.test.ts`), modèles d'équipe | La publication par lien public (aujourd'hui il faut envoyer le fichier) | peu | M |
| l. 76 | 15 langues, dont arabe et hébreu (lecture de droite à gauche) | 7 langues sur le web et le mobile : français, anglais, allemand, espagnol, italien, portugais, chinois (`web/src/i18n`, `mobile/src/i18n`, test `languages.test.ts`) | Les autres langues et tout l'affichage de droite à gauche | peu | L |
| l. 40 | Choisir le « cerveau » d'un bot parmi 12 outils en ligne de commande | Deux moteurs (Claude Code, Codex) + modèles par API. Un autre agent ACP ou A2A peut être branché comme « Autre agent » que le bot interroge (`server/src/remoteagents.ts`) | Un agent ACP (Gemini, OpenCode…) ne peut pas être le moteur d'un bot, seulement un outil qu'il appelle | non | L |
| l. 111 | Place de marché publique (bots, compétences, applis) | Bibliothèque fournie, import depuis GitHub, catalogue privé du compte avec versions et « Mettre à jour » (`skillcatalog.ts`, `skillsgithub.ts`) | Une place de marché publique où publier pour les autres comptes | peu | L |
| l. 126 | Workflows en graphe dessinés sur un canevas | « Chantier » : graphe de tâches, bots, contrôles, affiché en dessin (`server/src/chantiers.ts`, `web/src/components/Chantier.tsx`, test `chantier.test.ts`) ; routines enchaînées et déclencheurs (`automations.ts`) | Le graphe se lit mais ne se dessine pas à la souris ; le plan est écrit par le planificateur et corrigé en lignes | peu | L |
| l. 129 | Webhooks : filtres sur le contenu | Tout le reste est fait : signature, horodatage, dédoublonnage 7 jours, « Envoyer un exemple », format Standard Webhooks, journal des refus (`server/src/hooktrust.ts`, test `webhook-trust.test.ts`) | Un filtre « ne lance la routine que si le contenu contient… » | peu | S |
| l. 177 | Telegram : groupes, fils de réponse, forums | Groupes et super-groupes, à activer par le propriétaire (`telegram.ts:108`, `channelgroups.ts`, test `channels-groups.test.ts`) | Les sujets de forum Telegram (aucune gestion de `message_thread_id`) | peu | S |
| l. 106 | Mémoire propre à un espace de messagerie (un Slack, un serveur Discord) | Chaque groupe a son propre fil dans la discussion du bot (`channelgroups.ts`) | Des notes de mémoire rangées par espace de messagerie | peu | M |
| l. 105 | Mémoire coupée : le bot est prévenu que ses anciennes notes ne comptent plus | Mémoire coupée = plus aucune note montrée ni rappelée (`server/src/agent/recall.ts:240-243`) | La phrase dite au bot (« ne t'appuie plus sur les notes vues avant ») | peu | S |
| l. 139 | Message à un coéquipier qui se comprend tout seul | L'outil `bot_message` demande « tout le contexte dont il a besoin » (`server/src/agent/tools.ts:897-898`) | La règle complète : « il ne voit pas ta discussion : donne le but, ce qui a été essayé, ce que l'utilisateur a approuvé » | peu | S |
| l. 141 | Choisir le bon coéquipier, d'abord dans la même section | Liste de l'équipe avec le titre de chacun (`server/src/agent/prompt.ts:246-247`) | La description de chaque coéquipier et la priorité « même section d'abord » | peu | S |
| l. 163 | Prévenir que certains sites refusent une connexion venant d'un serveur | Consigne pour YouTube seulement (`prompt.ts:73`) ; `ask_takeover` pour les étapes humaines | Une consigne générale : reconnaître ce refus et le dire au lieu d'insister | oui | S |
| l. 208 | Vérifier chaque heure les mises à jour des moteurs (Claude Code, Codex) | Les moteurs sont installés dans l'image du bureau (`docker/desktop/Dockerfile:28`) ; l'ordinateur d'un bot est refait après un déploiement (test `computer-image-refresh.test.ts`) ; fraîcheur du navigateur vérifiée (`browserfreshness.ts`) | Une vérification régulière des versions des moteurs entre deux déploiements | peu | S |
| l. 200 | Déconnexion du téléphone quand le serveur ne répond pas | La déconnexion efface le jeton sur le téléphone (`mobile/src/state/store.ts:235`) | Garder le jeton de côté pour le faire annuler par le serveur dès qu'il répond | peu | S |
| l. 215 | Réponses sans phrase d'ouverture, sans excuses, sans récapitulatif | « Court, direct, le résultat d'abord » (`prompt.ts`, bloc « How you write »), mode réponses courtes (`shortreplies.ts`) | L'interdiction écrite des excuses et des récapitulatifs | peu | S |
| l. 218 | Ne rien inventer, étiqueter les exemples | « N'invente jamais un fait, un nom, un chiffre, un lien » (`conversationrules.ts`, `prompt.ts`) | « Dis clairement quand une donnée est un exemple » et « n'invente pas les menus d'une appli » | oui | S |
| l. 219 | Finir toute la demande avant de s'arrêter | Garde-fous dans le code : promesses relancées (`agent/promises.ts`), contrôle de fin des routines, « dis ce qui reste » (`prompt.ts:179`) | La phrase simple « finis toute la demande avant de terminer » | peu | S |
| l. 220 | Ne pas refuser juste parce que c'est hors de son rôle | « Passe la main à un coéquipier si ça colle mieux à son rôle », recruteur (`prompt.ts:87`, `:186`) | La phrase « ne refuse pas pour cette seule raison : fais-le ou délègue » | peu | S |

## Écarté exprès

| Élément | Raison |
|---|---|
| l. 87 — Réserve de plusieurs comptes d'**abonnement** avec bascule | Décision du propriétaire en attente (A-FAIRE § 5, n° 5 : « à vérifier contre les conditions de Claude et ChatGPT avant de le proposer »). Le code le refuse exprès : « nothing here pools, lends or rotates subscriptions » (`server/src/providerkeys.ts`). La partie permise est faite : plusieurs **clés API** nommées par fournisseur, avec bascule (test `wave6-open.test.ts`). |
| l. 132 — Répondre à une demande d'accord par l'API | Plancher de sécurité (A-FAIRE § 4 : « Affaiblirait le plancher d'accords de Sklubot »). `server/src/botapi.ts` : « an approval is only ever answered by the owner in the app ». |

## Fait

Agents
- l. 44 tour d'accueil d'un bot neuf (une question, 3 choix, sans dépenser de tour de modèle) → `web/src/components/BotWelcome.tsx`, `web/src/lib/starters.ts`
- l. 47 masquer un bot → `list_hidden` dans `server/src/store.ts`, `web/src/components/Sidebar.tsx`
- l. 55 et 56 supprimer / épingler un message → `server/src/chatcomfortroutes.ts:107`, `web/src/components/MessagePinDelete.tsx` ; tests `comfort-wave7`, `l184-chat-plus`

File, contrôle, chat
- l. 64 file visible, « Retirer », « Envoyer maintenant », « traite ça après » → `agent/steering.ts`, `agent/sendnow.ts`, `turncontrolroutes.ts`, `web/src/components/QueuedNotes.tsx` ; pause : `agent/pause.ts`
- l. 65 consigne « ça s'ajoute, réponds d'abord » → `agent/steering.ts:62`
- l. 66 question à côté `/btw` → `agent/sidequestion.ts` ; test `turn-control`
- l. 68 « je continue ? » relancé 2 fois → `agent/promises.ts` ; test `turn-guards`
- l. 69 « stop » tapé = bouton Stop, en cascade → `agent/stopcommand.ts` ; test `turn-control`
- l. 72 pièces jointes : 1 Go par fichier, 10 fichiers → `uploadlimits.ts`, `uploadparts.ts` ; test `large-attachments`

Fiabilité
- l. 84 résumé refusé s'il n'est pas plus court, pas de nouvel essai dans le même tour, pause de 10 min → `agent/memory.ts:97`, `:146`, `agent/loop.ts` (`compactFailed`)
- l. 88 usage restant : abonnements Claude et Codex (`sublimitview.ts`, `agent/quotaprobe.ts`), crédit des clés API (`providercredit.ts`)
- l. 89 pannes de fournisseur : disjoncteur et clés au repos → `agent/failures.ts`, `providerkeys.ts` ; test `failures`
- l. 90 routine non démarrée : nouvel essai à 5, 15, 30 min → `routinepacing.ts`, `scheduler.ts:186`
- l. 92 même changement jamais fait deux fois dans un tour → `agent/sameaction.ts`
- l. 93 arguments mal formés réparés → `llm/jsonrepair.ts` ; test `browser-l75`
- l. 94 arguments convertis au bon type (outils des applis) → `agent/appenvelope.ts`, `agent/loop.ts:1381`
- l. 95 diagnostic à copier, sans donnée privée → `doctor.ts`, `doctorroutes.ts`, `web/src/components/DoctorSection.tsx`

Mémoire et compétences
- l. 102 « ce que tu dis maintenant passe avant la mémoire » → `agent/conversationrules.ts:35`
- l. 103 mémoire liée à un site → `agent/memoryplaces.ts`, `memoryviewroutes.ts` ; test `memory-l88`
- l. 104 apprentissage tous les 20 messages → `agent/memory.ts:449-468`
- l. 110 une compétence ne perd pas plus d'un quart à la révision → `skillhealth.ts:40`, `:167` ; test `skill-health`

Routines et webhooks
- l. 122 outil « échec de routine : raison » → `agent/routineframe.ts` (`routine_fail`)
- l. 123 routine dans son fil ou dans la discussion → `agent/routinethread.ts`, `routineoptions.ts` (`announce`)
- l. 124 flux iCalendar → `routineical.ts` ; test `routine-params-ical`
- l. 125 routines enchaînées → `automations.ts` ; test `flows-automations`
- l. 127 routine qui poste dans un salon : le bot peut appeler `room_post` pendant sa routine → `agent/tools.ts:990` (voir Doutes)
- l. 130 journal des appels refusés → `hooktrust.ts`

Plusieurs bots
- l. 140 « ce que tu délègues reste à toi » → `agent/conversationrules.ts` (règle 7)
- l. 142 pas de remerciements ni d'accusés entre bots → `agent/teamrules.ts:13`
- l. 143 salon : responsable, Réassigner, Archiver, Restaurer → `agent/roomrouting.ts`, `agent/roomroutes.ts`, `agent/roomholds.ts` ; test `room-holds`

Navigateur
- l. 155 plusieurs actions en un seul pas : script `run_code` qui appelle les outils → `agent/toolcode.ts` ; test `tool-code` (lectures groupées : `agent/tools-steps.ts`)
- l. 156 remplir plusieurs champs d'un coup → `element_fill`, `agent/tools-elements.ts:152` ; test `browser-l75`
- l. 160 code reçu par SMS : tu le tapes toi-même sur l'écran du bot (`ask_takeover`, `agent/tools.ts:1038`) ; le modèle ne le voit pas
- l. 161 fiche « coordonnées » au coffre → `vaultcontacts.ts` ; test `l159-connectors-vault-sites`

Canaux, notifications, mobile, voix
- l. 175 Slack → `slack.ts` ; test `channels-slack`
- l. 176 Discord → `discord.ts` ; test `channels-discord`
- l. 182 téléphone prévenu seulement après 30 s sans activité sur l'ordinateur → `notifyrules.ts`
- l. 186 file visible sur mobile → `mobile/src/components/QueuedNotes.tsx`, `mobile/src/lib/queuedNotes.ts`
- l. 193 appel vocal : « D'accord, je regarde », « Je travaille encore » toutes les 30 s → `voice/callflow.ts` ; test `voice-callflow`

Consignes (prompt)
- l. 216 une phrase avant le premier outil → `agent/teamrules.ts:12`, `agent/conversationrules.ts:20`
- l. 223 recherche d'outils côté API → `llm/toolsearch.ts`, `agent/tools-steps.ts`
- l. 224 plusieurs tâches en même temps : un seul écrivain par fichier, imposé par le code → `agent/turnlocks.ts` (la phrase sur les branches git n'existe pas : public développeur)
- l. 225 routine : ne pas s'arrêter sur une question, l'écrire dans le rapport → `agent/routineframe.ts:14`

Points des listes « Écarts » hors tableaux
- Écart 10, appel d'essai du modèle à la fin de l'accueil → `web/src/components/Onboarding.tsx:211`, `modelhealth.ts`
- Écart 8, réponse longue : résumé à l'oral, « La suite est écrite dans le chat » → `voice/callflow.ts`
- Écart 13, ton message tapé pendant une routine garde tes droits → noté fait dans A-FAIRE (L6, `agent/loop.ts` `ownTurns`), non relu ici

Lignes « à vérifier » de l'audit, vues au passage
- l. 46 effort de raisonnement par bot → `store.ts:165` (low, medium, high, xhigh)
- l. 157 boîtes `alert` / `confirm` → outil `browser_dialog`, `agent/tools-browser.ts:129` ; test `browser-tabs`
- l. 205 profil seccomp → `docker/desktop/seccomp-chromium.json`, `Dockerfile.production:31`

## Doutes

- **Aucun test lancé** (consigne) : « FAIT » veut dire « le code et, souvent, un test existent », pas « je l'ai vu marcher ».
- l. 127 : aucun réglage « cette routine poste dans tel salon ». J'ai seulement vu que l'outil `room_post` n'est pas réservé aux tours de salon ; je n'ai pas vérifié qu'il est bien offert pendant un tour de routine.
- l. 155 : je n'ai pas vérifié que les outils de clic et de saisie sont bien appelables depuis un script `run_code` (seuls quelques outils d'attente sont exclus par nom).
- l. 94 : la conversion de type ne vaut que pour les outils des applis branchées ; les outils internes convertissent chacun à la main (non relu un par un).
- l. 84 : pas de délai propre de 120 s trouvé sur le résumé ; je n'ai pas cherché le délai général des appels au modèle.
- l. 175 : Slack et Discord existent, mais je n'ai pas vérifié le modèle « une seule appli commune et un orchestrateur qui choisit le bot » ; le code semble lier chaque bot à son interlocuteur.
- l. 126 : les « conditions » et « approbations » dans un Chantier n'ont pas été relues en détail.
- l. 74 (SVG montré en image mais donné au bot en texte) et l. 181 (notification « le tour n'a pas démarré ») : restent non vérifiés.
- l. 183 : la Live Activity n'a jamais tourné sur un iPhone ; A-FAIRE (L177) la compte comme faite.
- Écarts entre A-FAIRE et le code : L172 est noté « FAIT » mais un agent ACP n'est qu'un outil, pas le moteur d'un bot (l. 40) ; L177 « autres langues » est noté fait avec 7 langues et sans droite-à-gauche (l. 76) ; L20 est noté fait sans les filtres de contenu (l. 129) ; L84 est fait pour les routines et tâches de fond seulement (l. 67).

## Fait depuis ce balayage (29/11/2026, comportement et médias)

- l.112 « Essayer la compétence » (exemple + bouton) → `skillplus.ts`, `web/src/components/SkillTry.tsx`.
- l.218 étiqueter les exemples, ne jamais inventer un menu d'appli → bloc « Méthode » (`agent/conversationrules.ts`).
