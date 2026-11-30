# Balayage ligne par ligne : AUDIT-DS-BOT (Fei2411/DS-Bot, Apache-2.0)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de DS-Bot n'a pas été rouvert : seulement l'audit et le code de Sklubot.

**Résumé.** J'ai relu une par une les **91 lignes** du tableau marquées PARTIEL (61) ou MANQUANT (30) dans `AUDIT-DS-BOT.md`, en cherchant le code d'aujourd'hui. Résultat : **32 FAIT, 47 PARTIEL, 12 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu les **7 lignes « non vérifié »** (1 faite, 1 en partie, 2 manquantes, 3 toujours pas vérifiables) et les points de la liste « À faire » et des « Écarts » qui ne sont pas dans le tableau (3 points : 1 fait, 1 en partie, 1 manquant). Les 12 gros chantiers du haut de la liste « À faire » (images pour modèles texte, recherche par le fournisseur du bot, marque de vérification, groupes Slack / Discord / Telegram, épingle et date de fin, mémoire de groupe, rangement quotidien, vues dans le chat, seuil de compactage, suppression en 2 temps, téléchargements, règles d'équipe) sont bien dans le code, avec la mention de licence DS-Bot dans chaque fichier repris. Ce qui reste, ce sont surtout des finitions (taille S) ; les seuls morceaux de taille M sont : bot privé, niveaux d'accès à ton ordinateur par bot, passations imbriquées, Office sans LibreOffice, fichiers modifiés vus dans un salon.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 5 | Vues riches dans le chat (graphique, chiffres, tableau, formulaire…) | Outil `show_view` : texte, chiffres clés, tableau, graphique barres / lignes, progression, petit formulaire (`server/src/agent/viewcard.ts`, `web/src/components/ViewCard.tsx`, test `view-cards.test.ts`) | Pas de calculatrice à formules, pas de bloc HTML isolé (laissés de côté exprès pour la sécurité, c'est écrit en tête de `viewcard.ts`) | peu | S |
| Ligne 6 | Les mêmes vues dans un groupe | La vue part en texte simple vers Slack / Discord / Telegram (`server/src/channelrelay.ts:150-151`) | Rien trouvé qui affiche la vue dans un salon de l'appli : la carte est posée dans la discussion du bot (voir Doutes) | peu | S |
| Ligne 7 | Discussion « à côté » pendant que le bot travaille | `/btw` : une question, une réponse, sans toucher au travail ; `/apres` (`server/src/agent/sidequestion.ts`, test `turn-control.test.ts`) | Une seule question à la fois : pas de petit fil de questions de suite dans un panneau | peu | S |
| Ligne 10 | Commande lente qui passe toute seule en arrière-plan | Fait automatiquement ; le délai est choisi par le bot à chaque commande (120 s par défaut, 290 s au plus, `server/src/jobs.ts`, `agent/tools.ts:244`) | Pas de réglage pour toi (« passer en arrière-plan après N secondes ») | non | S |
| Ligne 11 | Tâches de fond : relancer et relire | `task_start`, `task_list`, `task_stop` (`agent/bgtaskspecs.ts:17-19`) ; toi, tu peux écrire à la tâche sur sa carte (`bgtasks.ts:103`) | Le bot ne peut pas envoyer une précision à sa tâche (`task_send`) ni relire un long résultat (`task_read`) | peu | S |
| Ligne 12 | Bandeau des tâches en cours avec les accords à donner | Bandeau des tâches (`web/src/components/TaskLanes.tsx`) ; l'accord d'une tâche se donne sur sa carte dans le chat (`RulesAndNudges.tsx:88-121`) | Les accords ne sont pas réunis dans le bandeau du haut | peu | S |
| Ligne 16 | Brouillon gardé par discussion | Le texte tapé est gardé par bot tant que la page reste ouverte (`web/src/store.ts:217, 1050`) | Perdu si on recharge la page ; images et fichiers joints pas gardés | oui | S |
| Ligne 21 | Temps de réflexion d'un tour | Ligne « travail : durée + nombre d'étapes » après un tour, et compteur en direct (`web/src/components/Transcript.tsx:521, 852-870`) | Pas le temps de réflexion du modèle seul | non | S |
| Ligne 22 | Erreur expliquée avec le bon remède | Classes d'erreur, cartes avec boutons, « Réessayer maintenant » (`agent/failures.ts`, `agent/engine-failure.ts`) ; une réponse coupée par le filtre du fournisseur donne « Le modèle a refusé » (`llm/openai-compat.ts:247`, `agent/loop.ts:1036`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Un refus 403 « filtre de contenu » est encore rangé avec les clés refusées (`failures.ts:98`) : mauvais remède proposé ; « Réessayer » n'attend pas que la clé ait changé ; numéro de requête du fournisseur pas montré | oui | S |
| Ligne 23 | Réponse coupée car trop longue | Suite automatique puis avis clair (`agent/loop.ts:1019-1031`) | Pas de détection « ce modèle a une fenêtre plus petite que prévu » | non | S |
| Ligne 30 | Lien vers un fichier dans la réponse → aperçu | `file_send`, aperçus des pièces jointes ; un lien vers un fichier absent est repéré (`agent/claims.ts`, test `dsbot-claims.test.ts`) | Un lien Markdown vers un fichier du bot n'ouvre pas l'aperçu (rien dans `web/src/lib/markdown.ts`) | peu | S |
| Ligne 33 | Bot « chef » avec des droits sur les autres | Le premier membre d'un salon est le « bot principal du groupe » pour répondre (`agent/roomrouting.ts:63`) ; un bot peut créer des bots et des salons | Pas de rôle de chef qui modifie ou arrête les autres bots ; pas d'admin de groupe à part | peu | M |
| Ligne 34 | Un bot arrête le travail d'un autre en disant pourquoi | Toi, tu peux : « stop » tapé, « stop @Léa » dans un salon (`agent/stopcommand.ts`, `agent/roomholds.ts`) | Aucun outil de ce genre pour un bot (rien dans la liste des outils) | peu | S |
| Ligne 35 | Un bot change ses propres réglages | `self_update` : consignes, apparence, familles d'outils, avec « Annuler » (`agent/tools-team.ts:245`) | Nom, modèle, autonomie : volontairement réservés à toi (écrit dans l'outil) | non | S |
| Ligne 41 | Même niveau d'autonomie pour tout un groupe | Autonomie par bot (`server/src/botdefaults.ts`) | Pas de réglage « pareil pour tous les membres de ce salon » | peu | S |
| Ligne 42 | Bot privé | Chaque bot a déjà sa mémoire et son ordinateur à part ; bot caché de la liste (`listHidden`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Pas de drapeau « privé » qui met ses messages vers les autres bots sous accord et l'écarte des salons | oui | M |
| Ligne 43 | Avatars : photo et bibliothèque | Photo importée, recadrée, sans métadonnées (`server/src/botphoto.ts`, `BotPhoto.tsx`) | Pas de bibliothèque d'images réutilisables d'un bot à l'autre | peu | S |
| Ligne 45 | Autres agents (Cursor, Gemini CLI…) comme bots | Claude Code et Codex dans l'ordinateur du bot ; agents ACP v1 et A2A comme connecteurs (`server/src/remoteagents.ts`, test `wave7-extensions.test.ts`) | Pas d'agent lancé sur TON ordinateur via le Relais | non | L |
| Ligne 48 | Réglage « toujours / au catalogue / désactivé » par capacité | Existe pour les compétences (`server/src/skillhealth.ts` : `alwaysFull`, `onlyOnRequest`) ; familles d'outils coupables par bot | Pas ce réglage pour chaque serveur MCP | non | S |
| Ligne 50 | Rapport de bug préparé par le bot | « Signaler cette réponse » par toi, avec copie masquée (`server/src/reports.ts`, test `message-reports.test.ts`) | Le bot ne rédige pas lui-même le rapport (erreur, étapes, version) pour que tu l'envoies d'un clic | peu | S |
| Ligne 51 | Statistiques en direct dans le panneau du bot | Onglet Activité, incidents, historique (`web/src/components/DetailsPanel.tsx`) | Pas de compteur en direct (jetons, étapes) dans le panneau | non | S |
| Ligne 54 | Mode « tout le monde, dans l'ordre » | Règle « everyone » : tous les membres sont réveillés (`agent/team.ts:194`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Ils répondent tous en même temps, pas l'un après l'autre en lisant le précédent (tour de table) | oui | S |
| Lignes 60, 61 | Tableau des tâches et liste à cocher du groupe | « Tableau de travail » du compte, en kanban, avec le bot chargé de chaque tâche (`server/src/workboard.ts`) ; tâches des chantiers | Pas de tableau ni de liste à cocher attachés à un salon | peu | S |
| Ligne 62 | « Fichiers modifiés » par membre dans un groupe | Carte « Fichiers modifiés » avec différences et Annuler après chaque tour, dans la discussion du bot (`server/src/shared.ts:419`, `routes.ts:1724`) | Pas montrée dans le salon, membre par membre | peu | M |
| Ligne 65 | Passations imbriquées | `bot_message` avec attente de la réponse (`agent/tools.ts:897`) | La réponse ne remonte pas « seulement quand tout ce qui a été confié en dessous est revenu » | peu | M |
| Ligne 66 | Demande nommée livrée une seule fois | Même action jamais faite deux fois dans un tour (`agent/sameaction.ts`, test `turn-guards.test.ts`) | Pas de garde entre plusieurs tours ou après une réponse perdue (le fichier dit lui-même « a new turn starts empty ») | non | S |
| Ligne 70 | Accords des membres répondus depuis le salon | Cartes dans la discussion de chaque bot et dans « À toi » (`InboxView.tsx`) | Pas affichées dans le salon lui-même | peu | S |
| Ligne 83 | Annuler un changement de mémoire | Historique par note, corbeille 30 jours, « Annuler » dans le chat pendant 24 h pour un changement automatique ou un rangement (`agent/memorybook.ts`, `agent/memorymarks.ts:65`, `agent/undoable.ts:26`, `MemoryEdit.tsx`) | Pas de liste « derniers changements » avec un bouton Annuler sur chacun dans le panneau Mémoire | peu | S |
| Ligne 87 | Déplacer une note | « Ajouter à ma fiche » (`server/src/memoryviewroutes.ts:73`) | Pas de « déplacer vers un autre bot / un salon / le projet » | peu | S |
| Ligne 88 | Ligne « Mémoire mise à jour » dans le chat | Ligne avec Annuler quand une note CHANGE ou après un rangement (`agent/memorymarks.ts:65`, `agent/memorytidy.ts:127`) | Rien quand une note nouvelle est apprise ; la ligne n'ouvre pas le panneau Mémoire | oui | S |
| Ligne 95 | Le bot apprend tout seul de son travail | Compétence proposée par le bot avec preuves tirées de plusieurs conversations (`server/src/skillevidence.ts`) ; bilan de la semaine qui propose des règles (`agent/worklessons.ts`) | Pas de passe automatique, équipe au repos, qui propose d'elle-même une compétence | peu | M |
| Ligne 96 | Idée refusée qui ne revient pas | Vrai pour les règles du bilan de la semaine (`agent/worklessons.ts:61, 101`) | Pas pour une compétence proposée puis refusée | peu | S |
| Ligne 97 | Bancs d'essai avec un vrai modèle | `bench-memory-recall-fr.test.ts`, `bench-pr-review.test.ts`, `injection-bench.test.ts` | Pas de banc pour la qualité des résumés | non | S |
| Ligne 101 | Ne jamais relire un champ sensible | Mot de passe jamais renvoyé après saisie (`server/src/screen-elements.ts:272-276, 409`) | Champs carte bancaire et code à usage unique pas traités à part ; le relevé de page montre la valeur des champs (80 caractères, `screen-elements.ts:92-94`) | peu | S |
| Ligne 109 | Autorisations par site avec durée | « Toujours » par site, « pour cette conversation » qui s'éteint après 12 h sans usage (`agent/conversationgrants.ts`, `conversationgranttypes.ts:7`, `agent/scopedkeys.ts`) | Pas de durée au choix ni de liste d'actions par site | peu | S |
| Ligne 111 | Sous-agent spécialisé navigateur | Assistants généraux `helper_start` | Pas d'outil « fais cette tâche dans le navigateur et rends réponse + étapes » | non | M |
| Ligne 116 | Applis autorisées par bot sur ton ordinateur | Liste « garder à l'écart » pour tout le compte, applis dangereuses refusées (`server/src/relayguard.ts`, test `relay-guard.test.ts`) | Pas de liste blanche propre à chaque bot | oui | S |
| Ligne 125 | Cartes dans Slack / Discord / Telegram | Boutons ✅ / ❌ pour un accord ; vue envoyée en texte ; lien vers la carte dans l'appli (`discord.ts`, `slack.ts`, `telegramsend.ts`, `channelrelay.ts:150`) | Pas de question à choix ni de formulaire répondus dans la messagerie ; pas de réponse par numéro | oui | S |
| Ligne 126 | Accord donné une seule fois, partout | La première réponse gagne ; un clic tardif reçoit « déjà répondu » et les boutons s'effacent (`telegram.ts:250-251`, `slack.ts:211`, `discord.ts:236`) | Quand tu réponds dans l'appli, les boutons restent affichés dans la messagerie jusqu'à ce qu'on clique dessus | peu | S |
| Ligne 127 | Envoi raté gardé et renvoyable | Telegram : envoi vérifié, 3 essais, avis dans le chat si échec (`server/src/telegramsend.ts`, test `telegram-l76.test.ts`) ; Slack attend une fois sur 429 (`slack.ts:68`) | Pas de bouton « Renvoyer » ; pas de reprise « seulement les morceaux non livrés » ; rien de tel trouvé pour Discord | oui | S |
| Ligne 146 | Recherche web par le fournisseur du bot | DeepSeek, OpenAI / xAI, OpenRouter, en plus d'Anthropic, Brave et SearXNG (`server/src/nativesearch.ts`, test `dsbot-websearch.test.ts`) | Gemini, Kimi, Zhipu pas branchés | peu | S |
| Ligne 150 | Lire un document en texte | `office_convert` (vers txt), `office_render`, `ocr` (`server/src/office.ts:122-140`, `server/src/media.ts:317`) | Pas d'outil unique « lis ce document » | non | S |
| Ligne 151 | Office sans rien installer | LibreOffice dans l'ordinateur du bot : convertir, recalculer, voir une page (`server/src/office.ts`) | Pas de contrôle / réparation des fichiers `.docx/.pptx/.xlsx`, pas de modification ciblée (commentaires, suivi des modifications) | peu | M |
| Ligne 157 | Rappel planifié pour un groupe | Routines par bot, dans leur propre fil (`server/src/routines.ts`, `agent/routinethread.ts`) | Rien trouvé qui attache une routine à un salon pour que le rappel y arrive comme un message (voir Doutes) | peu | S |
| Ligne 165 | Clé manquante demandée sur place | Bandeau au-dessus de la zone de saisie avec la raison et un bouton qui ouvre le bon réglage (`web/src/components/ModelHealth.tsx`) ; palette de commandes | Pas de champ pour coller la clé directement là où le problème s'affiche | peu | S |
| Ligne 169 | Journal d'erreurs masqué | Incidents par bot, détails masqués (`agent/failures.ts:368, 426`, `Incidents.tsx`) ; contrôle de santé (`server/src/monitor.ts`) | Pas de fichier journal local masqué avec rotation | non | S |
| Ligne 172 | Apparence | Clair / sombre / système, thèmes de couleurs proposés par un bot (`AppSettings.tsx`, `lib/customtheme.ts`) ; le réglage système « moins d'animations » est respecté (CSS) | Pas de choix de couleur d'accent, de style des messages (bulle / plat), ni de niveau d'animation | peu | S |
| Ligne 14 | Pastille de lecture d'une longue réponse | Rien trouvé (grep `web/src`) ; il y a seulement le repli des longs blocs (`lib/blockfold.ts`) | Tout : retour au début, titre de la section, menu des titres | peu | S |
| Ligne 15 | Long collage replié en carte | Rien : `Composer.tsx` ne traite que les images collées | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Tout | peu | S |
| Ligne 19 | Joindre la discussion d'un autre bot comme contexte | Rien trouvé | Tout | peu | S |
| Ligne 67 | Chaque bot répond lui-même à l'utilisateur (`reply_to: "user"`) | Rien trouvé (`bot_message` n'a pas ce choix) | Tout | non | S |
| Ligne 85 | Résumé en prose de toute la mémoire | Rien (le « résumé » existant est celui de la conversation, `memoryviewroutes.ts:48`) | Tout | oui | S |
| Ligne 86 | « Demander ou corriger » la mémoire depuis le panneau | Rien (aucune route de ce genre dans `memoryroutes.ts`, `memoryviewroutes.ts`) | Tout | oui | S |
| Ligne 92 | Lire la mémoire d'un autre bot | Rien | Tout (faible valeur, dit par l'audit) | non | S |
| Ligne 115 | Niveaux par bot sur ton ordinateur (voir seulement / arrière-plan / premier plan) | Rien de tel : accord par bot (« tous mes bots » / « toujours ce bot »), mais pas de niveau | Tout | oui | M |
| Ligne 129 | Images citées dans le texte envoyées comme images dans la messagerie | Seules les pièces jointes partent (`channelrelay.ts` `deliver`) | Tout | peu | S |
| Ligne 135 | Réglages de boîte mail prêts par fournisseur | Rien : il faut taper le nom du serveur IMAP / SMTP (`imapwatch.ts:125`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Tout (Gmail, Outlook, Orange… pré-remplis) | oui | S |
| Ligne 138 | Import des configs MCP de Claude Desktop / Cursor / VS Code | Rien (`localimport.ts` importe des bots) | Tout | non | S |
| Ligne 20 (non vérifiée) | Choisir ce que fait la touche Entrée | Entrée envoie, Maj+Entrée va à la ligne, en dur (`Composer.tsx:435`) | Le réglage | peu | S |
| Ligne 28 (non vérifiée) | Une erreur d'affichage ne ferme que le dialogue touché | Rien trouvé : aucun garde d'erreur React dans `web/src` ni `mobile/src` | Tout : aujourd'hui une erreur d'affichage peut blanchir tout l'écran | oui | S |
| Ligne 93 (non vérifiée) | Mémoire gardée après suppression d'un bot | Corbeille des bots : notes rendues à la restauration pendant 30 jours (`server/src/bottrash.ts`) | Après 30 jours tout est oublié (pas d'archive) ; cas d'un salon supprimé non vérifié | peu | S |
| À faire n° 18 / F13 | Question sans rapport à un bot occupé | `/btw` répond tout de suite, `/apres` attend la fin (`agent/sidequestion.ts`) | Sklubot ne propose pas de lui-même de passer le travail en arrière-plan | peu | M |
| À faire n° 37 / F12 | Test : une réponse entre bots juste avant un redémarrage arrive bien | Reprise après redémarrage testée pour les tours et les notes (`turn-guards.test.ts`) | Aucun test trouvé pour ce cas précis | non | S |

## 2. Écarté exprès

Aucune des 91 lignes relues n'est écartée. Pour mémoire, ce que l'audit avait déjà écarté lui-même (tableau, lignes « NON REPRIS », et sa section 4) :

| Élément | Raison |
|---|---|
| Ligne 113 : import des cookies de tes navigateurs | `A-FAIRE.md` § 4 : « Copie des cookies d'un navigateur personnel pour passer une connexion — seulement si un jour le Chromium du bot est refusé, et à l'initiative de l'utilisateur. » |
| Ligne 147 : recherche sans clé en grattant Bing / DuckDuckGo | Audit § 4 : contraire aux conditions des moteurs. Confirmé dans le code : « DS-Bot's keyless Bing / DuckDuckGo fallback is NOT ported » (`server/src/nativesearch.ts`). |
| Ligne 132 : WeChat, QQ, Feishu, DingTalk, WeCom | Audit § 4 : marché chinois, et API WeChat non officielle (proche de `A-FAIRE.md` § 4 « API non officielle »). |
| Lignes 160, 163 : envoi de fichiers et plafond du relais téléphone | Audit § 4 : propre à son appli locale ; Sklubot est un service en HTTPS. |
| Noms, logos, 20 personnages, logos de tiers | `A-FAIRE.md` § 4 : « Noms, logos, marques : jamais dans un nom de compétence ni dans l'interface. » |
| Calculatrice à formules et HTML isolé de la ligne 5 | Pas dans `A-FAIRE.md` § 4 : choix de sécurité écrit dans `viewcard.ts` (« no HTML block… no formula evaluated »). Compté PARTIEL ci-dessus, pas ÉCARTÉ. |

## 3. Fait

- Ligne 2, 3 (règles de travail et d'équipe dans le prompt) → `server/src/agent/teamrules.ts`, branché dans `agent/prompt.ts:190` (pas de test dédié trouvé)
- Ligne 13 (citer / commenter un passage) → `web/src/components/PassageComment.tsx`, `web/src/lib/passage.ts`, test `web/scripts/remarks.test.mjs`
- Ligne 24 (notifications utiles seulement) → `server/src/notifyrules.ts`, `server/src/push.ts:149-161`, `web/src/lib/notify.ts`
- Ligne 25 (barre latérale : qui t'attend, pourquoi) → `web/src/components/Sidebar.tsx:19-31, 341, 400-407`, `SidebarStatus.tsx`
- Ligne 29 (carte réglée encore lisible avec toutes ses options) → `web/src/components/Cards.tsx:185-203`
- Ligne 39 (modèle en panne → un autre prend le relais) → `server/src/agent/backupmodels.ts`, `agent/reliability.ts`, test `loop-plus.test.ts` (fait autrement : chaîne de modèles de secours vérifiés, pas « le dernier qui marchait »)
- Ligne 44 (épingles et sections) → `web/src/components/Sidebar.tsx:73, 271`, `server/src/sectionroutes.ts`
- Ligne 49 (manuel lu par le bot) → outil `docs_read` (`server/src/agent/caretools.ts:89`)
- Ligne 58 (mémoire de groupe) → `server/src/agent/roommemory.ts`, `web/src/components/RoomNotes.tsx`, test `dsbot-memory.test.ts`
- Ligne 63 (marque de vérification) → `server/src/agent/claims.ts`, test `dsbot-claims.test.ts`
- Ligne 72, 74 (seuil de compactage plafonné, tes messages gardés mot pour mot) → `server/src/agent/compactlines.ts`, test `dsbot-compaction.test.ts`
- Ligne 77 (notes mises à jour ou retirées toutes seules) → `agent/memorymarks.ts`, `agent/memorytidy.ts`
- Ligne 78 (trois portées de mémoire) → bot (`agent/memory.ts`), salon (`agent/roommemory.ts`), projet (`server/src/teammemory.ts`, outil `project_memory_save`)
- Ligne 81, 82 (épingle, date de fin) → `agent/memorymarks.ts`, test `dsbot-memory.test.ts`
- Ligne 84 (rangement quotidien annulable) → `agent/memorytidy.ts`, test `dsbot-memory.test.ts`
- Ligne 100 (cadres d'un autre site lus) → `server/src/screen-frames.ts`, test `browser-frames.test.ts`
- Ligne 102 (limites annoncées) → « and N more not listed » (`server/src/agent/elements.ts:93, 147-158`)
- Ligne 104 (suppression en 2 temps) → `agent/deletecheck.ts`, test `browser-delete-check.test.ts`
- Ligne 106 (téléchargements sous accord) → outils `browser_download`, `browser_downloads`, test `browser-downloads.test.ts`
- Ligne 107 (retour arrière) → outil `browser_back`, test `browser-l75.test.ts`
- Ligne 118 (un seul bot à la fois sur ton ordinateur) → `agent/computerqueue.ts`, `server/src/computershare.ts`, test `computer-share.test.ts`
- Ligne 119 (bandeau visible + Stop + pause sur ton ordinateur) → `companion/src/renderer/banner.js`, `companion/src/renderer/app.js:38-40, 151`
- Ligne 124 (groupes Slack / Discord / Telegram) → `server/src/channelgroups.ts`, test `channels-groups.test.ts`
- Ligne 128 (non vérifiée → faite : reconnexion à attentes croissantes) → `server/src/channelretry.ts`
- Ligne 131 (blocs de code refermés au découpage) → `server/src/telegramplus.ts:55-71`
- Ligne 148 (ligne « moteur utilisé », ne pas deviner d'adresse) → `agent/tools.ts:628-634`, `agent/teamrules.ts`
- Ligne 149 (images lues pour les modèles texte seul) → `server/src/llm/imagetext.ts`, `agent/imageocr.ts`, test `dsbot-images.test.ts`
- Ligne 152 (PDF lu par ses pages) → consigne dans `agent/teamrules.ts`, outil `office_render`
- Ligne 156 (pas de rappel en double) → consigne dans `agent/teamrules.ts`
- Ligne 159 (« À toi » sur le téléphone) → `mobile/src/screens/Inbox.tsx`
- Écart F1 (premier message gardé puis rejoué) → `server/src/agent/heldfirst.ts`, test `loop-plus.test.ts`
- 29/11 chat et interface — Ligne 16 brouillon gardé par bot et par conversation (`web/src/lib/draftkeep.ts`) ; Ligne 20 touche Entrée réglable (`web/src/lib/enterkey.ts`, Réglages → Raccourcis) ; Ligne 28 une erreur d'affichage ne vide plus l'écran (`web/src/components/ErrorBoundary.tsx`, `mobile/src/components/ErrorBoundary.tsx`) ; Ligne 86 compteur de notes et « Demander au journal » (`web/src/components/MemoryBulk.tsx`, `server/src/journalask.ts`).

## 4. Doutes

- **Ligne 6** : l'audit note « FAIT : la vue arrive en texte dans les groupes ». J'ai trouvé le texte de repli pour Slack / Discord / Telegram, pas l'affichage dans un salon de l'appli (`show_view` pose la carte dans la discussion du bot). Compté PARTIEL ; à essayer à l'écran.
- **Ligne 20 / L58** : `A-FAIRE.md` L58 cite « Entrée / Ctrl+Entrée » comme fait. Dans `Composer.tsx`, Entrée envoie toujours et il n'y a aucun traitement de Ctrl+Entrée. Soit L58 voulait dire autre chose, soit ce petit point manque.
- **Ligne 38** (modèle par défaut pour les nouveaux bots), **ligne 52** (accueil d'un nouveau bot qui échoue), **ligne 71** (message arrivé pendant la clôture d'un tour de salon) : toujours pas vérifiables par simple lecture ; il faudrait un test.
- **Ligne 157** : je n'ai trouvé aucun lien entre une routine et un salon, mais je n'ai pas lu tout `scheduler.ts`.
- **Ligne 101** : je n'ai pas pu voir ce que le relevé de page renvoie pour un champ mot de passe (souvent des points) ; le masquage n'est écrit en clair que pour la relecture après saisie.
- **Ligne 51** : je n'ai lu que les onglets du panneau, pas tout son contenu.
- **Lignes 2, 3, 152, 156** : ce sont des consignes dans le prompt, sans test dédié ; un modèle peut ne pas les suivre.
- **Ligne 39** : fait autrement que DS-Bot ; si aucun modèle de secours n'est réglé sur le compte ni sur le serveur, rien ne prend le relais.
- Aucun test relancé, aucun essai avec de vrais comptes Slack / Discord / Telegram.
